import { CUR, homeOf, baseOf, unit, rateOf, money, parseAmount, shares, linesOf, sumOf, MAX_LINES, balances, settle, bags, kindOf, isCash, dustOf } from './split.js';
import { shared, newId, openTrip } from './store.js';
import { fetchRates, newestRates, missing } from './rates.js';
import { canScan, scan } from './scan.js';
import { native, canShare, share, buzz, onLink } from './native.js';
import { kittyFor, drawKitty, SAYS } from './kitty.js';
import config from './config.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const mem = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { } } };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayName = s => { const d = new Date(s + 'T12:00'); return s === today() ? 'Today' : isNaN(d) ? 'No date' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };
// Every currency, with the ones this trip already uses first.
function curList(sel, label) {
  const opt = c => `<option value="${c}"${c === sel ? ' selected' : ''}>${esc(label(c))}</option>`, mine = data ? inUse() : [];
  const rest = Object.keys(CUR).filter(c => !mine.includes(c)).sort((a, b) => label(a).localeCompare(label(b))).map(opt).join('');
  return mine.length ? `<optgroup label="This trip">${mine.map(opt).join('')}</optgroup><optgroup label="All currencies">${rest}</optgroup>` : rest;
}
const curOptions = sel => curList(sel, c => c);
const curNames = sel => curList(sel, c => `${CUR[c].name} (${c})`);
// A first guess from the phone's region, for the person starting a trip.
const REGION = { AU: 'AUD', BR: 'BRL', CA: 'CAD', CH: 'CHF', CN: 'CNY', GB: 'GBP', HK: 'HKD', ID: 'IDR', IN: 'INR', JP: 'JPY', KR: 'KRW', KW: 'KWD', LK: 'LKR', MX: 'MXN', MY: 'MYR', NZ: 'NZD', PK: 'PKR', SA: 'SAR', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', SG: 'SGD', TH: 'THB', TR: 'TRY', AE: 'AED', ZA: 'ZAR' };
function guessCur() {
  let r = '';
  try { r = new Intl.Locale(navigator.language).region || ''; } catch { }
  return REGION[r] || ('AT BE HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES'.split(' ').includes(r) ? 'EUR' : 'USD');
}

let tripId = new URLSearchParams(location.search).get('t') || '';
let data = null, store = null, tab = 'items', naming = false;
// Other people need a web address. Inside the iPhone app the page itself doesn't have one.
const tripLink = () => { const u = new URL(native ? config.site : location.href); u.search = '?t=' + tripId; u.hash = ''; return u.href; };
const showUrl = () => history.replaceState(null, '', location.pathname + (tripId ? '?t=' + tripId : ''));

const person = id => data.people.find(p => p.id === id);
const name = id => person(id)?.name || 'Someone who left';
const me = () => person(mem.get('me:' + tripId));
const rates = () => data.trip.rates;
const people = () => [...data.people].sort((a, b) => a.at - b.at || a.name.localeCompare(b.name));
const home = () => homeOf(rates()), base = () => baseOf(rates());
const inUse = () => [...new Set([home(), base(), ...people().map(p => p.cur), ...data.items.map(i => i.cur)])].filter(c => CUR[c]);
// Turns an amount from one currency into another, at a day's rates or the latest.
const convert = (v, from, to, day) => from === to ? v : v * rateOf(rates(), from, day) / rateOf(rates(), to, day);
const conv = (v, cur) => convert(v, base(), cur); // a balance, which is kept in the base currency
const owed = () => balances(data.items, rates());
const payments = () => settle(owed(), dustOf(base()));
const inOwn = (v, p) => money(conv(v, p?.cur || base()), p?.cur || base());
const itemOwn = (v, i, p) => money(convert(v, i.cur, p?.cur || base(), i.date), p?.cur || base());
const alsoBase = (v, p) => p?.cur === base() ? '' : money(v, base());

// ---------- daily rates ----------
const tried = {}; // when each day was last asked for, so a day with no rates isn't asked for again and again
async function updateRates() {
  const id = tripId, r = data?.trip?.rates;
  if (!r || r.fixed || !navigator.onLine) return;
  const now = today(), h = home(), want = missing(data.items, r, { home: h, base: base(), people: people().map(p => p.cur), now });
  if (r.asOf !== now) want[''] = [];
  await Promise.all(Object.entries(want).map(async ([day, curs]) => {
    const key = id + h + day + curs;
    if (Date.now() - (tried[key] || 0) < 30 * 60e3) return;
    tried[key] = Date.now();
    try {
      const got = await (day ? fetchRates(day, h) : newestRates(now, h));
      if (tripId !== id || !data?.trip || rates().fixed || home() !== h) return;
      if (day) keepRates(day, curs, got.rates);
      else if (got.date > (rates().asOf || '')) store.mergeRates({ ...got.rates, asOf: got.date });
    } catch (e) { console.info(e.message); }
  }));
}
// Writes down a day's rates once. What is already there stays, or amounts people have paid would move.
function keepRates(day, curs, from) {
  const add = Object.fromEntries(curs.filter(c => from[c] > 0 && !(rates().days?.[day]?.[c] > 0)).map(c => [c, from[c]]));
  if (Object.keys(add).length) store.mergeRates({ days: { [day]: add } });
}
// Today's rates may not be published yet. Keep the ones on screen when something is saved, as long as they are fresh.
function lockToday(item) {
  const r = rates(), now = today(), d = new Date(now + 'T12:00Z');
  d.setUTCDate(d.getUTCDate() - 2);
  if (item.date !== now || r.fixed || !(r.asOf >= d.toISOString().slice(0, 10))) return;
  keepRates(now, missing([item], r, { home: home(), base: base(), people: people().map(p => p.cur), now })[now] || [], r);
}
addEventListener('online', updateRates);
document.addEventListener('visibilitychange', () => document.hidden || updateRates());

// ---------- small messages ----------
let toastTimer;
function toast(text, label, act) {
  const t = $('toast');
  t.innerHTML = `<span>${esc(text)}</span>${label ? `<button>${esc(label)}</button>` : ''}`;
  if (label) t.querySelector('button').onclick = () => { t.hidden = true; act(); };
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.hidden = true, label ? 8000 : 4000);
}
function note(text) { $('note').textContent = text; $('note').hidden = !text; }

// ---------- sheets ----------
const sheet = $('sheet');
let refresh; // redraws a sheet that shows live data, when that data changes
function openSheet(title, body, submit) {
  refresh = null;
  sheet.innerHTML = `<form novalidate><div class="head"><h2>${esc(title)}</h2><button type="button" class="link" data-close>Cancel</button></div>${body}</form>`;
  const form = sheet.querySelector('form');
  form.querySelector('[data-close]').onclick = () => sheet.close();
  form.onsubmit = e => { e.preventDefault(); if (submit(form) !== false) sheet.close(); };
  form.addEventListener('input', () => fail(form, ''));
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  return form;
}
const fail = (form, text) => { const e = form.querySelector('.err'); if (e) e.textContent = text; return false; };

const clean = ({ id, ...rest }) => rest;
const chips = (key, list, sel) => `<div class="chips">${list.map(([v, l]) => `<label><input type="radio" name="${key}" value="${esc(v)}"${v === sel ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
const amountRow = (old, cur) => `<label for="amount">How much?</label><div class="two"><input id="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="${old ? +old.amount.toFixed(3) : ''}"><select id="cur" aria-label="Currency">${curOptions(cur)}</select></div>`;
const HOW = [['cash', 'Cash bag'], ['other', 'Card or other']];
// What is in someone's bag, leaving out the entry being edited.
const inBag = (id, but) => bags(data.items.filter(i => i.id !== but?.id), rates())[id] || 0;
function bagNote(form, id, old) {
  const has = inBag(id, old), a = parseAmount(form.amount.value) || 0, need = a * rateOf(rates(), form.cur.value, form.date.value);
  return `${name(id)}'s bag has ${money(has, home())}${need - has >= unit(home()) ? `, so this is ${money(need - has, home())} more than it holds. You can still save it.` : '.'}`;
}
const putItem = (id, item) => { lockToday(item); store.put('items', id, item); buzz(); };

// Everyone an expense touches. On a bill split by item that includes people who were there but haven't picked anything.
const involved = i => [...new Set([...(i.lines ? i.among : []), ...Object.keys(shares(i))])];

function itemSheet(old) {
  const ps = people();
  const cur = old?.cur || mem.get('cur:' + tripId) || home();
  const payer = old?.payer || me()?.id || ps[0].id;
  const on = old ? involved(old) : ps.map(p => p.id);
  // Keep anyone on this expense who has since been removed, so editing doesn't change who shares it.
  const ids = [...new Set([...ps.map(p => p.id), payer, ...on])];
  const form = openSheet(old ? 'Edit expense' : 'Add expense', `
    ${canScan ? `<button type="button" class="plain wide" id="scan">Scan a receipt</button><input type="file" id="photo" accept="image/*" hidden><p class="soft" id="scanNote" role="status">The photo goes to Google's Gemini AI to be read. It isn't saved here.</p><p class="btns" id="ask" hidden><button type="button" class="plain" id="scanYes">Agree and choose a photo</button><button type="button" class="link" id="scanNo">Not now</button></p>` : ''}
    ${amountRow(old, cur)}
    <p class="soft" id="about"></p>
    <label for="what">What for?</label><input id="what" maxlength="80" autocomplete="off" placeholder="Dinner" value="${esc(old?.what)}">
    <fieldset><legend>Who paid?</legend><div class="chips">${ids.map(i => `<label><input type="radio" name="payer" value="${esc(i)}"${i === payer ? ' checked' : ''}><span>${esc(name(i))}</span></label>`).join('')}</div></fieldset>
    <fieldset><legend>Paid with?</legend>${chips('how', HOW, (old ? isCash(old) : mem.get('how') === 'cash') ? 'cash' : 'other')}</fieldset><p class="soft" id="bagNote"></p>
    <fieldset><legend id="sharers">Who shares it?</legend><div class="chips">${ids.map(i => `<label><input type="checkbox" name="among" value="${esc(i)}"${on.includes(i) ? ' checked' : ''}><span>${esc(name(i))}</span></label>`).join('')}</div></fieldset>
    <fieldset><legend>How to split it?</legend>${chips('way', [['equal', 'Equally'], ['items', 'By item'], ['exact', 'Exact amounts']], old?.lines ? 'items' : old?.split ? 'exact' : 'equal')}</fieldset>
    <p class="soft" id="each"></p>
    <div id="exact"></div>
    <label for="date">When?</label><input id="date" type="date" value="${esc(old?.date || today())}">
    <p class="err" role="alert"></p>
    <button class="main" id="save"></button>
    ${old ? '<button type="button" class="link danger wide" id="del">Delete expense</button>' : ''}`, f => {
    const amount = parseAmount(f.amount.value), among = picked(), what = f.what.value.trim();
    if (!(amount > 0)) { f.amount.focus(); return fail(f, 'Enter an amount, such as 45.'); }
    if (!among.length) return fail(f, 'Pick at least one person to share it.');
    if (!what) { f.what.focus(); return fail(f, 'Say what it was for.'); }
    const item = { kind: f.how.value === 'cash' ? 'spend-cash' : 'spend', what, amount, cur: f.cur.value, payer: f.payer.value, date: f.date.value || today(), at: old?.at || Date.now() };
    if (way() === 'items') {
      const used = lines.filter(l => l.what.trim() || l.amount.trim()), bad = used.find(l => !(parseAmount(l.amount) > 0));
      if (!used.length) return fail(f, 'Add at least one item from the bill.');
      if (bad) { lineInput(bad.id, 'amount').focus(); return fail(f, `Enter a price for ${bad.what.trim() || 'each item'}.`); }
      // Others may have picked items while this was open, so take who had what from the latest copy.
      const now = data.items.find(i => i.id === old?.id)?.lines || old?.lines || {};
      item.among = among;
      item.lines = Object.fromEntries(used.map((l, n) => [l.id, { what: l.what.trim() || `Item ${n + 1}`, amount: parseAmount(l.amount), n, by: Object.fromEntries(Object.keys(now[l.id]?.by || {}).filter(i => among.includes(i)).map(i => [i, true])) }]));
    } else if (way() === 'exact') {
      const vals = among.map(i => [i, parts[i]?.trim() ? parseAmount(parts[i]) : 0]);
      if (vals.some(([, v]) => Number.isNaN(v))) return fail(f, "One of the amounts isn't a number.");
      if (Math.abs(left()) > tol()) return fail(f, 'The amounts need to add up to the total.');
      const got = vals.filter(([, v]) => v > 0), sum = got.reduce((s, [, v]) => s + v, 0);
      item.split = Object.fromEntries(got.map(([i, v]) => [i, v * amount / sum]));
    } else item.among = among;
    mem.set('cur:' + tripId, item.cur); mem.set('how', f.how.value);
    const id = old?.id || newId(16);
    putItem(id, item);
    if (item.lines) { billSheet({ ...item, id }); return false; }
    toast(old ? 'Changes saved' : `Added ${money(amount, item.cur)} for ${what}`);
  });
  const way = () => form.way.value;
  const newLine = (what = '', amount = '') => ({ id: newId(8), what, amount: String(amount) });
  let lines = old?.lines ? linesOf(old).map(l => ({ id: l.id, what: l.what, amount: String(+l.amount.toFixed(3)) })) : [];
  const lineSum = () => lines.reduce((s, l) => s + (parseAmount(l.amount) || 0), 0);
  const lineInput = (id, key) => form.querySelector(`[data-line="${id}"][data-key=${key}]`);
  // Until someone types a total, it follows the items.
  let follow = old ? Math.abs(lineSum() - old.amount) < 0.001 : true;
  const addUp = () => { if (follow && way() === 'items') form.amount.value = +lineSum().toFixed(3) || ''; };
  const parts = old?.split ? Object.fromEntries(Object.entries(old.split).map(([i, v]) => [i, String(+v.toFixed(3))])) : {};
  const picked = () => [...form.querySelectorAll('[name=among]:checked')].map(x => x.value);
  const tol = () => 0.6 * 10 ** -Math.max(CUR[form.cur.value].dec, 2) * Math.max(1, picked().length);
  const left = () => (parseAmount(form.amount.value) || 0) - picked().reduce((s, i) => s + (parseAmount(parts[i]) || 0), 0);
  const words = () => {
    const a = parseAmount(form.amount.value), c = form.cur.value, n = picked().length, own = me()?.cur || base();
    const other = c !== own ? own : c !== home() ? home() : base();
    $('bagNote').textContent = form.how.value === 'cash' ? bagNote(form, form.payer.value, old) : '';
    $('about').textContent = a > 0 && other !== c ? `About ${money(convert(a, c, other, form.date.value), other)}` : '';
    if (way() === 'items') {
      const s = lineSum(), d = (a || 0) - s, near = Math.abs(d) < 0.6 * 10 ** -CUR[c].dec;
      $('each').textContent = !(s > 0) ? 'Good for restaurants and cafés. Add what is on the bill, then everyone taps what they had.'
        : `Items come to ${money(s, c)}.` + (!(a > 0) || near ? ' If the bill has tax or a tip, change the total at the top to what was paid.' : d > 0 ? ` The other ${money(d, c)} is tax, service and tip, shared in proportion to what each person had.` : ` That is ${money(-d, c)} more than the total, so it counts as a discount for everyone.`);
    } else if (way() === 'exact') { const l = left(); $('each').textContent = !(a > 0) ? 'Enter the total first.' : Math.abs(l) <= tol() ? 'Adds up to the total.' : l > 0 ? `${money(l, c)} left to share out` : `${money(-l, c)} too much`; }
    else $('each').textContent = a > 0 && n ? `${money(a / n, c)} each, split equally` : '';
  };
  const draw = () => {
    const items = way() === 'items';
    if (items && !lines.length) lines = [newLine(), newLine()];
    $('sharers').textContent = items ? 'Who was there?' : 'Who shares it?';
    $('save').textContent = items ? 'Save and pick who had what' : old ? 'Save changes' : 'Add expense';
    $('exact').innerHTML = items ? lines.map((l, k) => `<div class="line"><input data-line="${l.id}" data-key="what" aria-label="Item ${k + 1}" maxlength="60" autocomplete="off" placeholder="Item ${k + 1}" value="${esc(l.what)}"><input data-line="${l.id}" data-key="amount" aria-label="Price of item ${k + 1}" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(l.amount)}"><button type="button" class="link" data-drop="${l.id}" aria-label="Remove item ${k + 1}">✕</button></div>`).join('') + (lines.length < MAX_LINES ? '<button type="button" class="plain wide" id="more">Add another item</button>' : '')
      : way() === 'exact' ? picked().map((i, k) => `<div class="exact"><label for="part${k}">${esc(name(i))}</label><input id="part${k}" data-i="${esc(i)}" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(parts[i])}"></div>`).join('') : '';
    words();
  };
  form.oninput = e => {
    const t = e.target, d = t.dataset;
    if (d.i) parts[d.i] = t.value;
    if (d.line) { lines.find(l => l.id === d.line)[d.key] = t.value; if (d.key === 'amount') addUp(); }
    if (t.id === 'amount') follow = !t.value.trim();
    if (t.name === 'among' || t.name === 'way') { addUp(); draw(); } else words();
  };
  $('exact').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'more') { const l = newLine(); lines.push(l); draw(); lineInput(l.id, 'what').focus(); }
    else { lines = lines.filter(l => l.id !== b.dataset.drop); addUp(); draw(); $('more')?.focus(); }
  };
  if (old) $('del').onclick = () => { sheet.close(); removeItem(old); };
  if (canScan) {
    const before = $('scanNote').textContent;
    const ask = on => { $('ask').hidden = !on; $('scan').hidden = on; $('scanNote').textContent = on ? "To fill this in, PayMeow sends your photo to Google's Gemini AI. Google may keep it and use it to improve its products. Don't scan anything private. You can stop this at any time under About." : before; };
    $('scan').onclick = () => mem.get('scanOk') ? $('photo').click() : ask(true);
    $('scanYes').onclick = () => { mem.set('scanOk', '1'); ask(false); $('photo').click(); };
    $('scanNo').onclick = () => ask(false);
    $('photo').onchange = async () => {
      const file = $('photo').files[0], say = $('scanNote'), btn = $('scan');
      if (!file) return;
      btn.disabled = true; say.textContent = 'Reading the receipt…';
      try {
        const r = await scan(file, { home: home(), known: inUse() });
        if (!form.isConnected) return;
        if (!r.amount) say.textContent = "Couldn't read a total. Try a flatter, brighter photo, or type it in.";
        else {
          form.amount.value = r.amount; form.cur.value = r.cur;
          if (r.what) form.what.value = r.what;
          if (r.date) form.date.value = r.date;
          // A restaurant receipt comes with its items. Leave any that were already typed in.
          if (r.items.length && !lines.some(l => l.what.trim() || l.amount.trim())) {
            lines = r.items.map(i => newLine(i.what, i.amount));
            form.way.value = 'items';
          }
          follow = false; draw();
          say.textContent = r.date ? 'Filled in from your receipt. Check the amount and date before you save.' : "Filled in from your receipt, but the date wasn't clear. Check the amount and set the date.";
        }
      } catch (e) {
        console.error(e);
        if (form.isConnected) say.textContent = navigator.onLine ? "Couldn't read the receipt just now. Type it in, or try again in a minute." : 'Scanning needs a connection. You can still type it in.';
      } finally { btn.disabled = false; if (form.isConnected) $('photo').value = ''; }
    };
  }
  draw();
  if (!old && matchMedia('(pointer:fine)').matches) form.amount.focus();
}

// A restaurant bill, where each person taps what they had. Every tap is saved, so a group can do it together on their own phones.
function billSheet(it) {
  let who = me().id, seen = false;
  const form = openSheet(it.what, `<p class="soft" id="paid"></p>
    <fieldset><legend>Tap what each person had</legend><div id="whoHad"></div></fieldset>
    <div id="lines"></div><h2>Who pays what</h2><div id="totals"></div>
    <button class="main">Done</button><button type="button" class="link wide" id="edit">Edit bill</button>`, () => { });
  form.querySelector('[data-close]').textContent = 'Close';
  const you = i => i === me()?.id ? 'You' : name(i);
  const draw = () => {
    const ls = linesOf(it), sum = sumOf(ls), extra = it.amount - sum, s = shares(it), m = v => money(v, it.cur);
    const ids = [...new Set([me().id, ...involved(it)])];
    if (!ids.includes(who)) who = me().id;
    form.querySelector('h2').textContent = it.what;
    $('paid').textContent = `${name(it.payer)} paid ${m(it.amount)}${Math.abs(extra) < 0.6 * 10 ** -CUR[it.cur].dec ? '' : extra > 0 ? `, including ${m(extra)} tax, service and tip` : `, after a ${m(-extra)} discount`}.`;
    $('whoHad').innerHTML = chips('who', ids.map(i => [i, you(i)]), who);
    // Keep the buttons themselves, so someone else's tap arriving while a finger is down doesn't swallow this one.
    const box = $('lines');
    if ([...box.children].map(b => b.dataset.tap).join() !== ls.map(l => l.id).join()) box.innerHTML = ls.map(l => `<button type="button" class="tap" data-tap="${esc(l.id)}"></button>`).join('');
    ls.forEach((l, k) => {
      const on = l.by.includes(who), n = l.by.length, names = [...l.by].sort((a, b) => (b === me().id) - (a === me().id)).map(you).join(', ');
      const says = !n ? it.among.length > 1 ? `Not picked yet, so all ${it.among.length} share it` : 'Not picked yet' : n > 1 ? `Shared by ${names}` : l.by[0] === me().id ? 'Just you' : `${names} had this`;
      box.children[k].setAttribute('aria-pressed', on);
      box.children[k].innerHTML = `<i aria-hidden="true">${on ? '✓' : ''}</i><span><b>${esc(l.what)}</b><small>${esc(says)}</small></span><span class="amt"><b>${esc(m(on ? l.amount / n : l.amount))}</b>${on && n > 1 ? `<small>of ${esc(m(l.amount))}</small>` : ''}</span>`;
    });
    $('totals').innerHTML = ids.filter(i => s[i] > 0).map(i => `<div class="row"><span><b>${esc(you(i))}</b></span><span class="amt"><b>${esc(m(s[i]))}</b>${person(i) && person(i).cur !== it.cur ? `<small>${esc(itemOwn(s[i], it, person(i)))}</small>` : ''}</span></div>`).join('');
  };
  $('whoHad').onchange = e => { who = e.target.value; draw(); form.querySelector('[name=who]:checked').focus({ preventScroll: true }); };
  $('lines').onclick = e => {
    const b = e.target.closest('[data-tap]');
    if (b) { store.claim(it.id, b.dataset.tap, who, b.getAttribute('aria-pressed') !== 'true'); buzz(); }
  };
  $('edit').onclick = () => itemSheet(it);
  refresh = () => {
    if (!form.isConnected || !sheet.open) return refresh = null;
    const now = data.items.find(i => i.id === it.id);
    if (now?.lines && me()) { it = now; seen = true; return draw(); }
    if (seen) { sheet.close(); toast(now ? 'This expense is no longer split by item.' : 'This expense was deleted.'); }
  };
  draw();
}

function removeItem(it) {
  store.del('items', it.id);
  toast({ pay: 'Payment removed', lend: 'Loan removed', bag: 'Cash entry removed' }[kindOf(it)] || 'Expense deleted', 'Undo', () => putItem(it.id, clean(it)));
}

function paySheet(it) {
  const f = openSheet('Payment', `<p>${esc(name(it.payer))} paid ${esc(name(it.among[0]))} ${esc(itemOwn(it.amount, it, person(it.payer)))} on ${esc(dayName(it.date))}${isCash(it) ? ', from their cash bag' : ''}.</p><button type="button" class="link danger" id="del">Remove payment</button>`, () => { });
  f.querySelector('#del').onclick = () => { sheet.close(); removeItem(it); };
}

function lendSheet(old) {
  const ps = people().map(p => [p.id, p.name]), from = old?.payer || me()?.id || ps[0][0];
  const f = openSheet(old ? 'Edit loan' : 'Lend money', `
    ${amountRow(old, old?.cur || home())}
    <fieldset><legend>Who is lending?</legend>${chips('from', ps, from)}</fieldset>
    <fieldset><legend>Who to?</legend>${chips('to', ps, old?.among[0])}</fieldset>
    <fieldset><legend>Taken from?</legend>${chips('how', HOW, old && !isCash(old) ? 'other' : 'cash')}</fieldset><p class="soft" id="bagNote"></p>
    <label for="date">When?</label><input id="date" type="date" value="${esc(old?.date || today())}">
    <p class="err" role="alert"></p><button class="main">${old ? 'Save changes' : 'Lend'}</button>
    ${old ? '<button type="button" class="link danger wide" id="del">Delete loan</button>' : ''}`, f => {
    const amount = parseAmount(f.amount.value);
    if (!(amount > 0)) { f.amount.focus(); return fail(f, 'Enter an amount, such as 45.'); }
    if (!f.to.value) return fail(f, 'Pick who is borrowing.');
    if (f.to.value === f.from.value) return fail(f, 'Pick two different people.');
    putItem(old?.id || newId(16), { kind: f.how.value === 'cash' ? 'lend-cash' : 'lend', what: 'Loan', amount, cur: f.cur.value, payer: f.from.value, among: [f.to.value], date: f.date.value || today(), at: old?.at || Date.now() });
    toast(old ? 'Changes saved' : `${name(f.to.value)} owes ${name(f.from.value)} ${money(amount, f.cur.value)}`);
  });
  const say = () => { $('bagNote').textContent = f.how.value === 'cash' ? bagNote(f, f.from.value, old) : ''; };
  f.addEventListener('input', say); say();
  if (old) $('del').onclick = () => { sheet.close(); removeItem(old); };
}

function bagSheet(who, old) {
  const f = openSheet(old ? 'Edit cash entry' : 'Cash bag', `
    <fieldset><legend>Whose bag?</legend>${chips('from', people().map(p => [p.id, p.name]), old?.payer || who)}</fieldset>
    <fieldset><legend>What happened?</legend>${chips('kind', [['bag-in', 'Put cash in'], ['bag-out', 'Took cash out']], old?.kind || 'bag-in')}</fieldset>
    ${amountRow(old, old?.cur || home())}<p class="soft" id="bagNote"></p>
    <label for="date">When?</label><input id="date" type="date" value="${esc(old?.date || today())}">
    <p class="err" role="alert"></p><button class="main">Save</button>
    ${old ? '<button type="button" class="link danger wide" id="del">Delete entry</button>' : ''}`, f => {
    const amount = parseAmount(f.amount.value);
    if (!(amount > 0)) { f.amount.focus(); return fail(f, 'Enter an amount, such as 200.'); }
    putItem(old?.id || newId(16), { kind: f.kind.value, what: 'Cash', amount, cur: f.cur.value, payer: f.from.value, among: [], date: f.date.value || today(), at: old?.at || Date.now() });
    toast(`${name(f.from.value)}'s cash bag updated`);
  });
  const say = () => {
    const a = parseAmount(f.amount.value) || 0, v = a * rateOf(rates(), f.cur.value, f.date.value), has = inBag(f.from.value, old);
    $('bagNote').textContent = `${name(f.from.value)}'s bag has ${money(has, home())}${a ? `, then ${money(has + (f.kind.value === 'bag-in' ? v : -v), home())}` : ''}.`;
  };
  f.addEventListener('input', say); say();
  if (old) $('del').onclick = () => { sheet.close(); removeItem(old); };
}

// Past expenses this person could be added to: equal splits they aren't on yet. Exact amounts were agreed by hand, so leave those.
function pastFor(id, which) {
  const others = data.people.filter(x => x.id !== id);
  return data.items.filter(i => kindOf(i) === 'spend' && !i.split && !i.lines && !i.among.includes(id) && (which === 'all' || which === 'everyone' && others.every(x => i.among.includes(x.id))));
}
function addToPast(id, who, which) {
  const old = pastFor(id, which);
  if (!old.length) return;
  for (const i of old) putItem(i.id, { ...clean(i), among: [...i.among, id] });
  toast(`${who} now shares ${old.length} past expense${old.length > 1 ? 's' : ''}`, 'Undo', () => { for (const i of old) putItem(i.id, clean(i)); });
}

function personSheet(p, done) {
  const past = pastFor(p?.id, 'all').length, exact = data.items.filter(i => (i.split || i.lines) && !involved(i).includes(p?.id)).length;
  // Only someone adding a person starts on "all", so nobody changes old expenses just by joining or by fixing a name.
  const start = p || done ? 'none' : 'all';
  const used = p && data.items.some(i => i.payer === p.id || involved(i).includes(p.id));
  const f = openSheet(p ? 'Edit person' : 'Add a person', `
    <label for="pname">Name</label><input id="pname" maxlength="40" autocomplete="off" value="${esc(p?.name)}">
    <label for="pcur">Their currency</label><select id="pcur">${curNames(p?.cur || me()?.cur || base())}</select>
    ${past ? `<fieldset><legend>Add to past expenses?</legend><div class="chips">${[['all', 'All of them'], ['everyone', 'Ones everyone shared'], ['none', 'No, only new ones']].map(([v, l]) => `<label><input type="radio" name="past" value="${v}"${v === start ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div></fieldset><p class="soft" id="pastNote" role="status"></p>` : ''}
    <p class="err" role="alert"></p><button class="main">${p ? 'Save' : 'Add'}</button>
    ${p ? `<button type="button" class="link danger wide" id="del">Remove from trip</button>` : ''}`, f => {
    const n = f.pname.value.trim();
    if (!n) return fail(f, 'Enter a name.');
    if (data.people.some(x => x.id !== p?.id && x.name.toLowerCase() === n.toLowerCase())) return fail(f, `There's already someone called ${n}. Add an initial to tell them apart.`);
    const id = p?.id || newId(12);
    if (done) done(id);
    store.put('people', id, { name: n, cur: f.pcur.value, at: p?.at || Date.now() });
    if (past) addToPast(id, n, f.past.value);
  });
  if (past) {
    const say = () => {
      const n = pastFor(p?.id, f.past.value).length;
      f.querySelector('#pastNote').textContent = f.past.value === 'none' ? 'Past expenses stay as they are.'
        : `${n ? `${n} expense${n > 1 ? 's' : ''} will be split again, and everyone's balance updates.` : 'No past expenses match.'}${exact ? ` ${exact} split by item or exact amounts will stay as ${exact > 1 ? 'they are' : 'it is'}.` : ''}`;
    };
    f.addEventListener('change', say); say();
  }
  if (p) f.querySelector('#del').onclick = () => {
    if (used) return fail(f, `${p.name} is part of some expenses. Take them off those first.`);
    sheet.close(); store.del('people', p.id);
    toast(`Removed ${p.name}`, 'Undo', () => store.put('people', p.id, clean(p)));
  };
  f.pname.focus();
}

// One line of an exchange rate, written the way round that gives a readable number: 1 USD = Rs 334, but 1 USD = IDR 18,490.
const pair = c => { const r = rateOf(rates(), c); return r >= 0.1 ? [c, home(), r] : [home(), c, 1 / r]; };
const rateText = v => v.toLocaleString('en-US', v < 100 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 2 });
function ratesSheet() {
  const list = inUse().filter(c => c !== home()).map(c => [c, ...pair(c)]);
  if (!list.length) return toast('Everyone uses the same currency, so there are no rates to set.');
  openSheet('Your own rates', `<p class="soft">Your rates replace the daily ones for every expense in this trip.</p>
    ${list.map(([c, one, to, v]) => `<label for="r${c}">1 ${one} in ${to}</label><input id="r${c}" inputmode="decimal" autocomplete="off" value="${+v.toPrecision(6)}">`).join('')}
    <p class="err" role="alert"></p><button class="main">Save rates</button>`, f => {
    const r = {};
    for (const [c, one, to, was] of list) {
      const v = parseAmount(f['r' + c].value);
      if (!(v > 0)) return fail(f, `Enter a rate for ${c}.`);
      r[c] = v === +was.toPrecision(6) ? rateOf(rates(), c) : one === c ? v : 1 / v;
    }
    store.put('trip', null, { ...data.trip, rates: { ...rates(), ...r, fixed: true } });
  });
}

// The trip's two currencies can change until something is recorded. After that, every balance would change meaning.
function currencySheet() {
  openSheet('Trip currencies', `<label for="thome">Currency used on the trip</label><select id="thome">${curNames(home())}</select>
    <label for="tbase">Keep what people owe in</label><select id="tbase">${curNames(base())}</select>
    <p class="soft">A debt stays the same number in this currency when exchange rates move.</p>
    <p class="err" role="alert"></p><button class="main">Save</button>`, f => {
    if (data.items.length) return fail(f, 'Something has been recorded since you opened this, so the currencies are now set.');
    store.put('trip', null, { ...data.trip, rates: { home: f.thome.value, base: f.tbase.value } });
  });
}

function nameSheet() {
  openSheet('Trip name', `<label for="tname">Name</label><input id="tname" maxlength="60" value="${esc(data.trip.name)}"><p class="err" role="alert"></p><button class="main">Save</button>`, f => {
    const n = f.tname.value.trim();
    if (!n) return fail(f, 'Enter a name.');
    store.put('trip', null, { ...data.trip, name: n });
  });
}

function deleteSheet() {
  const id = tripId, called = data.trip.name;
  openSheet('Delete this trip?', `<p>This deletes ${esc(called)} and everything in it, for everyone. It can't be undone.</p><p class="err" role="alert"></p><button class="main stop">Delete for everyone</button>`, f => {
    if (shared && !navigator.onLine) return fail(f, 'You need to be online to delete a trip.');
    const btn = f.querySelector('.main');
    btn.disabled = true;
    store.deleteTrip(data).then(() => { sheet.close(); forgetTrip(id); if (tripId === id) welcome(); toast(`Deleted ${called}`); },
      e => { console.error(e); btn.disabled = false; fail(f, "That didn't work. Check your connection and try again."); });
    return false;
  });
}

// ---------- sharing ----------
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); }
  catch { openSheet('Copy this', `<textarea readonly rows="8" style="width:100%;font:inherit">${esc(text)}</textarea>`, () => { }); }
}
const sends = (text, what) => `${canShare ? `<button class="plain" data-do="${what}">Share</button> ` : ''}<a class="plain" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">Send on WhatsApp</a>`;
const invite = () => `Join "${data.trip.name}" to split our expenses: ${tripLink()}`;
function summary() {
  const pays = payments();
  return [`${data.trip.name}: who owes what`, '', ...(pays.length ? pays.map(p => `${name(p.from)} pays ${name(p.to)} ${bothWays(p)}`) : ['Everyone is settled up.']), ...(shared ? ['', tripLink()] : [])].join('\n');
}
function bothWays(p) {
  const a = person(p.from)?.cur || base(), to = person(p.to)?.cur || base(), b = a !== to ? to : a !== base() ? base() : home();
  return money(conv(p.amt, a), a) + (a === b ? '' : ` (${money(conv(p.amt, b), b)})`);
}

// ---------- screens ----------
const screens = {
  items() {
    const shown = data.items.filter(i => kindOf(i) !== 'bag');
    if (!shown.length) return `<p class="empty">No expenses yet.<br>${data.people.length < 2 ? 'Add everyone in Group, then add the first one.' : 'Add the first one below.'}</p>`;
    const list = shown.sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at), mine = me()?.id;
    let day = null;
    return '<p class="soft">Tap an expense to change it. Everyone\'s balance updates.</p>' + list.map(i => {
      const head = i.date !== day ? `<h3>${esc(dayName(day = i.date))}</h3>` : '';
      if (kindOf(i) === 'lend') return head + `<button class="row" data-item="${esc(i.id)}"><span><b>${esc(name(i.payer))} lent ${esc(name(i.among[0]))}</b><small>Loan${isCash(i) ? ', from cash bag' : ''}</small></span><span class="amt"><b>${esc(money(i.amount, i.cur))}</b></span></button>`;
      if (kindOf(i) === 'pay') return head + `<button class="row" data-item="${esc(i.id)}"><span><b>${esc(name(i.payer))} paid ${esc(name(i.among[0]))}</b><small>Payment${isCash(i) ? ', from cash bag' : ''}</small></span><span class="amt">${esc(itemOwn(i.amount, i, person(i.payer)))}</span></button>`;
      const s = shares(i), part = s[mine] || 0, n = Object.keys(s).length, free = linesOf(i).filter(l => !l.by.length).length;
      return head + `<button class="row" data-item="${esc(i.id)}"><span><b>${esc(i.what)}</b><small>${esc(name(i.payer))} paid${isCash(i) ? ' cash' : ''}, ${i.lines ? `split by item${free ? `, ${free} not picked yet` : ''}` : 'shared by ' + (n === data.people.length && n > 2 ? 'everyone' : n === 1 ? esc(name(Object.keys(s)[0])) : n)}</small></span><span class="amt"><b>${esc(money(i.amount, i.cur))}</b><small>${part ? `Your share ${esc(itemOwn(part, i, me()))}` : 'Not yours'}</small></span></button>`;
    }).join('');
  },
  settle() {
    const b = owed(), pays = payments(), bag = bags(data.items, rates());
    if (!data.items.some(i => kindOf(i) !== 'bag')) return '<p class="empty">Once there are expenses, this shows who pays whom.</p>';
    return `<h2>${pays.length ? `${pays.length} payment${pays.length > 1 ? 's' : ''} to settle up` : 'Everyone is settled up'}</h2>
      ${pays.map((p, k) => `<div class="pay">${esc(name(p.from))} pays ${esc(name(p.to))}<strong>${esc(bothWays(p))}</strong><button class="plain" data-pay="${k}">Mark as paid</button>${bag[p.from] >= unit(home()) * .99 ? ` <button class="plain" data-pay="${k}" data-bag>Pay ${esc(money(Math.min(bag[p.from], conv(p.amt, home())), home()))} from cash bag</button>` : ''}</div>`).join('')}
      <p class="btns">${sends(summary(), 'shareSummary')} <button class="plain" data-do="copySummary">Copy summary</button></p>
      <h2>Balances</h2>${people().map(p => { const v = b[p.id] || 0, z = Math.abs(v) < dustOf(base()), usd = alsoBase(Math.abs(v), p); return `<div class="row"><span><b>${esc(p.name)}</b></span><span class="amt ${z ? '' : v > 0 ? 'good' : 'bad'}">${z ? 'Settled' : (v > 0 ? 'Gets back ' : 'Owes ') + esc(inOwn(Math.abs(v), p)) + (usd ? `<small>${esc(usd)}</small>` : '')}</span></div>`; }).join('')}`;
  },
  cash() {
    const one = unit(home()) * .99, b = bags(data.items, rates()), log = data.items.filter(i => kindOf(i) === 'bag').sort((x, y) => y.date.localeCompare(x.date) || y.at - x.at);
    return `<h2>Cash bags</h2><p class="soft">The cash each person is carrying. Cash expenses, loans and paybacks update it.</p>
      ${people().map(p => { const v = b[p.id] || 0; return `<button class="row" data-bagof="${esc(p.id)}"><span><b>${esc(p.name)}${p.id === me()?.id ? ' (you)' : ''}</b>${v <= -one ? '<small>Spent more than was put in</small>' : ''}</span><span class="amt ${v <= -one ? 'bad' : ''}"><b>${esc(money(Math.abs(v) < one ? 0 : v, home()))}</b></span></button>`; }).join('')}
      <p class="btns"><button class="plain" data-do="addCash">Add cash</button> <button class="plain" data-do="lend">Lend money</button></p>
      ${log.length ? `<h2>Cash put in and taken out</h2>${log.map(i => `<button class="row" data-item="${esc(i.id)}"><span><b>${esc(name(i.payer))} ${i.kind === 'bag-in' ? 'put in' : 'took out'}</b><small>${esc(dayName(i.date))}</small></span><span class="amt">${esc(money(i.amount, i.cur))}</span></button>`).join('')}` : ''}`;
  },
  group() {
    const link = tripLink();
    return `<h2>People</h2>${people().map(p => `<button class="row" data-person="${esc(p.id)}"><span><b>${esc(p.name)}${p.id === me()?.id ? ' (you)' : ''}</b><small>${esc(CUR[p.cur]?.name)}</small></span><span class="amt soft">Edit</span></button>`).join('')}
      <button class="plain wide" data-do="addPerson">Add a person</button>
      ${shared ? `<h2>Invite</h2><p class="soft">Everyone opens the link and taps their own name. Anyone with the link can see and change this trip, so only send it to your group.</p><p class="btns">${sends(invite(), 'shareLink')} <button class="plain" data-do="copyLink">Copy link</button></p>
      ${native ? '' : `<p class="soft">To keep it like an app: on iPhone, open the link in Safari, tap Share, then Add to Home Screen. On Android, open it in Chrome, tap the menu, then Add to Home screen.</p>`}` : ''}
      <h2>Exchange rates</h2><p class="soft">What people owe is kept in ${base()}. ${rates().fixed ? 'Your own rates, used for every expense.' : rates().asOf ? `Daily market rates, latest from ${esc(dayName(rates().asOf))}. Each expense uses the rate for its own day. Your bank or card may charge a little more.` : 'Starting rates. Daily rates load when you are online.'}</p>${inUse().filter(c => c !== home()).map(c => { const [one, to, v] = pair(c); return `<div class="row"><span>1 ${one}</span><span class="amt">${esc(CUR[to].sign)}${rateText(v)}</span></div>`; }).join('')}
      <button class="plain wide" data-do="rates">${rates().fixed ? 'Change your rates' : 'Set your own rates'}</button>${rates().fixed ? '<button class="plain wide" data-do="dailyRates">Use daily rates</button>' : ''}
      <h2>Trip</h2><button class="plain wide" data-do="tripName">Rename trip</button>${data.items.length ? '' : '<button class="plain wide" data-do="currencies">Change trip currencies</button>'}<button class="plain wide" data-do="switchMe">I'm someone else</button><button class="plain wide" data-do="home">All trips and new trip</button><button class="link danger wide" data-do="deleteTrip">Delete trip for everyone</button>
      ${about()}`;
  },
};

// Follows the text size, also when it is changed while the app is open. #em is as wide as body text is tall.
const sizes = new ResizeObserver(() => {
  const css = document.documentElement;
  css.classList.toggle('large', innerWidth < 15 * $('em').offsetWidth);
  css.style.setProperty('--nav', $('nav').offsetHeight + 'px'); // what floats above the tab bar needs to know how tall it is
});
for (const id of ['em', 'nav', 'main']) sizes.observe($(id));
const top = html => { $('top').innerHTML = html; };
function chrome(on) { $('kitty').hidden = !on; $('nav').hidden = !on; $('add').hidden = !on || tab !== 'items' || data.people.length < 1; }

// ---------- trips opened on this phone ----------
function trips() {
  let list = null;
  try { list = JSON.parse(mem.get('trips')); } catch { }
  if (Array.isArray(list)) return list;
  // The app used to remember only the last trip, but it noted who you are in each one, so those can be listed too.
  const ids = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^me:[a-z0-9]{20,40}$/.test(k)) ids.push(k.slice(3)); } } catch { }
  const last = mem.get('last');
  return ids.sort((a, b) => (b === last) - (a === last)).map(id => ({ id, name: '' }));
}
const saveTrips = list => mem.set('trips', JSON.stringify(list));
function rememberTrip(id, name) {
  const list = trips();
  if (list[0]?.id === id && list[0].name === name) return;
  saveTrips([{ id, name }, ...list.filter(t => t.id !== id)]);
}
function forgetTrip(id) {
  saveTrips(trips().filter(t => t.id !== id));
  if (mem.get('last') === id) mem.set('last', '');
}

const site = path => native ? config.site + path : path;
function about() {
  return `<h2>About</h2><p class="btns"><a class="plain" href="${site('privacy.html')}" target="_blank" rel="noopener">Privacy policy</a> <a class="plain" href="${esc(config.support)}" target="_blank" rel="noopener">Get help</a></p>
    ${canScan && mem.get('scanOk') ? '<button class="plain wide" data-do="scanOff">Stop sending receipts to Google</button>' : ''}`;
}

function leave() { store?.close(); store = data = null; tripId = ''; naming = false; tab = 'items'; clearTimeout(slow); clearTimeout(waiting); note(''); showUrl(); scrollTo(0, 0); }

function welcome(problem) {
  leave(); chrome(false);
  document.title = 'PayMeow';
  const mine = trips(), cur = guessCur();
  top('<h1>PayMeow</h1><p class="big">Pay me now</p><p>Split group trip costs</p>');
  $('main').innerHTML = `${problem ? `<p class="err" role="alert">${esc(problem)}</p>` : ''}
    ${mine.length ? `<h2>Your trips</h2>${mine.map(t => `<div class="row"><button class="open" data-trip="${esc(t.id)}"><b>${esc(t.name || 'Earlier trip')}</b></button><button class="link soft" data-forget="${esc(t.id)}" aria-label="Remove ${esc(t.name || 'earlier trip')} from this list">Remove</button></div>`).join('')}` : ''}
    <form id="start"><h2>Start a trip</h2>
    <label for="tname">Trip name</label><input id="tname" maxlength="60" autocomplete="off" placeholder="Summer in Lisbon">
    <label for="thome">Currency used on the trip</label><select id="thome"><option value="">Choose one</option>${curNames()}</select>
    <label for="myname">Your name</label><input id="myname" maxlength="40" autocomplete="given-name">
    <label for="mycur">Your own currency</label><select id="mycur">${curNames(cur)}</select>
    <p class="soft" id="keeps"></p>
    <p class="err" role="alert"></p><button class="main">Start trip</button></form>
    ${shared ? '<form id="join"><h2>Joining a trip?</h2><label for="link">Paste the trip link</label><input id="link" autocomplete="off" inputmode="url"><p class="err" role="alert"></p><button class="plain wide">Open trip</button></form>' : ''}
    ${about()}`;
  const f = $('start'), say = () => { $('keeps').textContent = `What people owe is kept in ${f.mycur.value}, so a debt doesn't change when exchange rates move. You can change this until the first expense.`; };
  f.addEventListener('change', say); say();
  f.onsubmit = async e => {
    e.preventDefault();
    const n = f.myname.value.trim(), t = f.tname.value.trim(), home = f.thome.value, cur = f.mycur.value;
    if (!t) { f.tname.focus(); return fail(f, 'Enter a trip name.'); }
    if (!home) { f.thome.focus(); return fail(f, 'Choose the currency used on the trip.'); }
    if (!n) { f.myname.focus(); return fail(f, 'Enter your name.'); }
    f.querySelector('.main').disabled = true;
    const id = newId(), mine = newId(12);
    mem.set('me:' + id, mine);
    creating = id;
    await go(id, 'group');
    if (!store) return;
    store.put('trip', null, { name: t, rates: { home, base: cur }, at: Date.now() });
    store.put('people', mine, { name: n, cur, at: Date.now() });
  };
  if (shared) $('join').onsubmit = e => {
    e.preventDefault();
    const id = linkId(e.target.link.value);
    if (!id) return fail(e.target, "That doesn't look like a trip link.");
    go(id);
  };
}

function whoAreYou() {
  chrome(false);
  top(`<h1>${esc(data.trip.name)}</h1><p class="big">Who are you?</p><p>Tap your name to see your share.</p>`);
  $('main').innerHTML = people().map(p => `<button class="row" data-me="${esc(p.id)}"><span><b>${esc(p.name)}</b></span></button>`).join('') + '<button class="plain wide" data-do="joinNew">I\'m not listed</button><button class="link wide" data-do="home">All trips</button>';
}

// Draws the kitty only when it has changed, so its little jump isn't cut short by the next update from the server.
let kittyWas = {};
function showKitty(v, settled) {
  const k = kittyFor(v, base(), { settled, started: data.items.some(i => kindOf(i) !== 'bag') }), who = tripId + me().id, el = $('kitty');
  if (kittyWas.who === who && kittyWas.mood === k.mood && kittyWas.fat === k.fat) return;
  const fed = kittyWas.who === who && k.fat > kittyWas.fat && kittyWas.mood !== 'new';
  kittyWas = { ...k, who };
  el.className = '';
  el.innerHTML = `<span>${esc(SAYS[k.mood])}</span>${drawKitty(k)}`;
  el.setAttribute('aria-label', `${SAYS[k.mood]} Your kitty. Opens Settle up.`);
  if (fed) { void el.offsetWidth; el.className = 'fed'; }
}
$('kitty').onclick = () => { tab = 'settle'; render(); scrollTo(0, 0); };

function render() {
  if (!data?.trip) return;
  document.title = data.trip.name;
  if (naming || !me()) return whoAreYou();
  const v = balances(data.items, rates())[me().id] || 0, z = Math.abs(v) < dustOf(base()), usd = alsoBase(Math.abs(v), me());
  top(`<h1>${esc(data.trip.name)}</h1><p class="big">${z ? 'All settled' : esc(inOwn(Math.abs(v), me()))}</p><p>${z ? `Nothing to pay, ${esc(me().name)}` : v > 0 ? `${esc(me().name)}, you get this back` : `${esc(me().name)}, you owe this`}${!z && usd ? ` (${esc(usd)})` : ''}</p>`);
  showKitty(v, z);
  $('main').innerHTML = screens[tab]();
  chrome(true);
  for (const b of $('nav').children) b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
}

const actions = {
  addPerson: () => personSheet(),
  addCash: () => bagSheet(me().id),
  lend: () => data.people.length < 2 ? toast('Add a person in Group first.') : lendSheet(),
  joinNew: () => personSheet(null, id => { mem.set('me:' + tripId, id); naming = false; }),
  copyLink: () => copy(tripLink()),
  copySummary: () => copy(summary()),
  rates: ratesSheet,
  dailyRates: () => { for (const k in tried) delete tried[k]; store.put('trip', null, { ...data.trip, rates: { ...rates(), fixed: false, asOf: '' } }); },
  tripName: nameSheet,
  switchMe: () => { naming = true; render(); },
  home: () => welcome(),
  currencies: currencySheet,
  deleteTrip: deleteSheet,
  shareLink: () => share(invite()),
  shareSummary: () => share(summary()),
  scanOff: () => { mem.set('scanOk', ''); toast("Receipts won't be sent unless you agree again."); data ? render() : welcome(); },
};
$('main').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.trip) return void go(d.trip);
  if (d.forget) {
    const was = trips();
    forgetTrip(d.forget); welcome();
    return toast('Removed from this phone. The trip itself is still there.', 'Undo', () => { saveTrips(was); data || welcome(); });
  }
  if (d.do && (data || ['scanOff', 'home'].includes(d.do))) actions[d.do]();
  else if (!data) return;
  else if (d.me) { mem.set('me:' + tripId, d.me); naming = false; render(); }
  else if (d.bagof) bagSheet(d.bagof);
  else if (d.person) personSheet(person(d.person));
  else if (d.item) { const i = data.items.find(x => x.id === d.item); ({ pay: paySheet, lend: lendSheet, bag: x => bagSheet(x.payer, x) }[kindOf(i)] || (i.lines ? billSheet : itemSheet))(i); }
  else if (d.pay) {
    const p = payments()[d.pay], id = newId(16), cash = 'bag' in d;
    if (!p) return;
    // An emptied bag is recorded in home money so it lands on zero; a debt paid in full is in the base currency so that does.
    const part = cash && inBag(p.from) < conv(p.amt, home());
    const it = { kind: cash ? 'pay-cash' : 'pay', what: 'Payment', amount: part ? inBag(p.from) : p.amt, cur: part ? home() : base(), payer: p.from, among: [p.to], date: today(), at: Date.now() };
    putItem(id, it);
    toast(`${name(p.from)} paid ${name(p.to)}`, 'Undo', () => store.del('items', id));
  }
});
$('nav').addEventListener('click', e => { const t = e.target.closest('button')?.dataset.tab; if (t) { tab = t; render(); scrollTo(0, 0); } });
$('add').onclick = () => itemSheet();

// ---------- opening a trip ----------
let slow, waiting, creating;
const linkId = text => String(text).match(/[?&]t=([a-z0-9]{20,40})(?![a-z0-9])/)?.[1];
async function go(id, first = 'items') {
  leave();
  tripId = id; tab = first; mem.set('last', id);
  if (sheet.open) sheet.close();
  showUrl(); chrome(false);
  top('<h1>PayMeow</h1>');
  $('main').innerHTML = '<p class="empty">Opening your trip…</p><button class="plain wide" data-do="home">All trips</button>';
  slow = setTimeout(() => { if (!data?.trip) note('Still trying to reach the trip. Check your connection.'); }, 8000);
  try {
    const opened = await openTrip(id, {
      data(d) {
        if (tripId !== id) return;
        if (!d.trip) {
          // While a new trip is being written there is briefly no trip; only the server can say it doesn't exist.
          if (d.offline || d.pending || creating === id) return;
          const had = data?.trip;
          forgetTrip(id);
          if (sheet.open) sheet.close();
          return welcome(had ? 'This trip was deleted.' : "That trip doesn't exist, or someone deleted it. If you have a link, ask for it to be sent again.");
        }
        creating = '';
        rememberTrip(id, d.trip.name);
        clearTimeout(slow);
        data = d;
        clearTimeout(waiting);
        if (!shared) note('Trying it out: this trip is only on this phone.');
        else if (!d.pending) note(navigator.onLine ? '' : "You're offline. Changes will sync later.");
        else waiting = setTimeout(() => note("Saved on this phone. It'll sync when you're online."), navigator.onLine ? 3000 : 0);
        render();
        refresh?.();
        updateRates();
      },
      error(e) { console.error(e); toast(e.code === 'permission-denied' ? "The database refused that change. Check the rules in Firebase." : "That couldn't be saved. Try again."); },
    });
    if (tripId === id) store = opened; else opened.close();
  } catch (e) { console.error(e); clearTimeout(slow); note("The app couldn't load. Check your connection and open it again."); }
}
addEventListener('offline', () => data && shared && note("You're offline. Changes will sync later."));
addEventListener('online', () => data && shared && !data.pending && note(''));

const ok = id => /^[a-z0-9]{20,40}$/.test(id || ''), start = tripId || mem.get('last');
if (ok(start)) go(start); else welcome(tripId ? "That trip link isn't complete. Ask for it to be sent again." : '');
onLink(url => { const id = linkId(url); if (id && id !== tripId) go(id); });
if (!native && 'serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(console.error);
