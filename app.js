import { CUR, RATES, rateOf, ratesOn, money, parseAmount, shares, balances, settle, bags, kindOf, isCash, BASE, DUST } from './split.js';
import { shared, newId, openTrip } from './store.js';
import { fetchRates, newestRates } from './rates.js';
import { canScan, scan } from './scan.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const mem = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { } } };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayName = s => { const d = new Date(s + 'T12:00'); return s === today() ? 'Today' : isNaN(d) ? 'No date' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };
const curOptions = sel => Object.keys(CUR).map(c => `<option value="${c}"${c === sel ? ' selected' : ''}>${c}</option>`).join('');
const curNames = sel => Object.entries(CUR).map(([c, v]) => `<option value="${c}"${c === sel ? ' selected' : ''}>${v.name} (${c})</option>`).join('');

let tripId = new URLSearchParams(location.search).get('t') || '';
let data = null, store = null, tab = 'items', naming = false;
const tripLink = () => { const u = new URL(location.href); u.search = '?t=' + tripId; u.hash = ''; return u.href; };

const person = id => data.people.find(p => p.id === id);
const name = id => person(id)?.name || 'Someone who left';
const me = () => person(mem.get('me:' + tripId));
const rates = () => data.trip.rates;
const people = () => [...data.people].sort((a, b) => a.at - b.at || a.name.localeCompare(b.name));
// Turns an amount from one currency into another, at a day's rates or the latest.
const convert = (v, from, to, day) => { const r = day ? ratesOn(rates(), day) : rates(); return from === to ? v : v * rateOf(r, from) / rateOf(r, to); };
const conv = (v, cur) => convert(v, BASE, cur); // a balance, which is kept in US dollars
const inOwn = (v, p) => money(conv(v, p?.cur || BASE), p?.cur || BASE);
const itemOwn = (v, i, p) => money(convert(v, i.cur, p?.cur || BASE, i.date), p?.cur || BASE);
const alsoBase = (v, p) => p?.cur === BASE ? '' : money(v, BASE);

// ---------- daily rates ----------
const tried = {}; // when each day was last asked for, so a day with no rates isn't asked for again and again
async function updateRates() {
  const id = tripId, r = data?.trip?.rates;
  if (!r || r.fixed || !navigator.onLine) return;
  const now = today(), want = data.items.filter(i => i.cur !== 'LKR' && i.date <= now && !r.days?.[i.date]).map(i => i.date);
  if (r.asOf !== now) want.push('');
  await Promise.all([...new Set(want)].map(async day => {
    const key = id + day;
    if (Date.now() - (tried[key] || 0) < 30 * 60e3) return;
    tried[key] = Date.now();
    try {
      const got = await (day ? fetchRates(day) : newestRates(now));
      if (tripId !== id || !data?.trip || rates().fixed) return;
      if (day) { if (!rates().days?.[day]) store.mergeRates({ days: { [day]: got.rates } }); }
      else if (got.date > (rates().asOf || '')) store.mergeRates({ ...got.rates, asOf: got.date });
    } catch (e) { console.info(e.message); }
  }));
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
function openSheet(title, body, submit) {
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
  const has = inBag(id, old), a = parseAmount(form.amount.value) || 0, need = a * rateOf(ratesOn(rates(), form.date.value), form.cur.value);
  return `${name(id)}'s bag has ${money(has, 'LKR')}${need - has >= 1 ? `, so this is ${money(need - has, 'LKR')} more than it holds. You can still save it.` : '.'}`;
}
const putItem = (id, item) => store.put('items', id, item);

function itemSheet(old) {
  const ps = people(), exact = !!old?.split;
  const cur = old?.cur || mem.get('cur') || 'LKR';
  const payer = old?.payer || me()?.id || ps[0].id;
  const on = old ? Object.keys(shares(old)) : ps.map(p => p.id);
  // Keep anyone on this expense who has since been removed, so editing doesn't change who shares it.
  const ids = [...new Set([...ps.map(p => p.id), payer, ...on])];
  const form = openSheet(old ? 'Edit expense' : 'Add expense', `
    ${canScan ? `<button type="button" class="plain wide" id="scan">Scan a receipt</button><input type="file" id="photo" accept="image/*" hidden><p class="soft" id="scanNote" role="status">The photo goes to Google to be read. It isn't saved here.</p>` : ''}
    ${amountRow(old, cur)}
    <p class="soft" id="about"></p>
    <label for="what">What for?</label><input id="what" maxlength="80" autocomplete="off" placeholder="Dinner in Galle" value="${esc(old?.what)}">
    <fieldset><legend>Who paid?</legend><div class="chips">${ids.map(i => `<label><input type="radio" name="payer" value="${esc(i)}"${i === payer ? ' checked' : ''}><span>${esc(name(i))}</span></label>`).join('')}</div></fieldset>
    <fieldset><legend>Paid with?</legend>${chips('how', HOW, (old ? isCash(old) : mem.get('how') === 'cash') ? 'cash' : 'other')}</fieldset><p class="soft" id="bagNote"></p>
    <fieldset><legend>Who shares it?</legend><div class="chips">${ids.map(i => `<label><input type="checkbox" name="among" value="${esc(i)}"${on.includes(i) ? ' checked' : ''}><span>${esc(name(i))}</span></label>`).join('')}</div></fieldset>
    <p class="soft" id="each"></p>
    <button type="button" class="link" id="mode"></button>
    <div id="exact"></div>
    <label for="date">When?</label><input id="date" type="date" value="${esc(old?.date || today())}">
    <p class="err" role="alert"></p>
    <button class="main">${old ? 'Save changes' : 'Add expense'}</button>
    ${old ? '<button type="button" class="link danger wide" id="del">Delete expense</button>' : ''}`, f => {
    const amount = parseAmount(f.amount.value), among = picked(), what = f.what.value.trim();
    if (!(amount > 0)) { f.amount.focus(); return fail(f, 'Enter an amount, such as 4500.'); }
    if (!among.length) return fail(f, 'Pick at least one person to share it.');
    if (!what) { f.what.focus(); return fail(f, 'Say what it was for.'); }
    const item = { kind: f.how.value === 'cash' ? 'spend-cash' : 'spend', what, amount, cur: f.cur.value, payer: f.payer.value, date: f.date.value || today(), at: old?.at || Date.now() };
    if (byAmount) {
      const vals = among.map(i => [i, parts[i]?.trim() ? parseAmount(parts[i]) : 0]);
      if (vals.some(([, v]) => Number.isNaN(v))) return fail(f, "One of the amounts isn't a number.");
      if (Math.abs(left()) > tol()) return fail(f, 'The amounts need to add up to the total.');
      const got = vals.filter(([, v]) => v > 0), sum = got.reduce((s, [, v]) => s + v, 0);
      item.split = Object.fromEntries(got.map(([i, v]) => [i, v * amount / sum]));
    } else item.among = among;
    mem.set('cur', item.cur); mem.set('how', f.how.value);
    putItem(old?.id || newId(16), item);
    toast(old ? 'Changes saved' : `Added ${money(amount, item.cur)} for ${what}`);
  });
  let byAmount = exact;
  const parts = exact ? Object.fromEntries(Object.entries(old.split).map(([i, v]) => [i, String(+v.toFixed(3))])) : {};
  const picked = () => [...form.querySelectorAll('[name=among]:checked')].map(x => x.value);
  const tol = () => 0.6 * 10 ** -Math.max(CUR[form.cur.value].dec, 2) * Math.max(1, picked().length);
  const left = () => (parseAmount(form.amount.value) || 0) - picked().reduce((s, i) => s + (parseAmount(parts[i]) || 0), 0);
  const words = () => {
    const a = parseAmount(form.amount.value), c = form.cur.value, n = picked().length, own = me()?.cur || 'USD';
    const other = c === 'LKR' ? (own === 'LKR' ? 'USD' : own) : c === own ? 'LKR' : own;
    $('bagNote').textContent = form.how.value === 'cash' ? bagNote(form, form.payer.value, old) : '';
    $('about').textContent = a > 0 ? `About ${money(a * rateOf(ratesOn(rates(), form.date.value), c) / rateOf(ratesOn(rates(), form.date.value), other), other)}` : '';
    if (byAmount) { const l = left(); $('each').textContent = !(a > 0) ? 'Enter the total first.' : Math.abs(l) <= tol() ? 'Adds up to the total.' : l > 0 ? `${money(l, c)} left to share out` : `${money(-l, c)} too much`; }
    else $('each').textContent = a > 0 && n ? `${money(a / n, c)} each, split equally` : '';
  };
  const draw = () => {
    $('mode').textContent = byAmount ? 'Split equally instead' : 'Enter exact amounts instead';
    $('exact').innerHTML = byAmount ? picked().map((i, k) => `<div class="exact"><label for="part${k}">${esc(name(i))}</label><input id="part${k}" data-i="${esc(i)}" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(parts[i])}"></div>`).join('') : '';
    words();
  };
  form.oninput = e => { if (e.target.dataset.i) parts[e.target.dataset.i] = e.target.value; if (e.target.name === 'among') draw(); else words(); };
  $('mode').onclick = () => { byAmount = !byAmount; draw(); };
  if (old) $('del').onclick = () => { sheet.close(); removeItem(old); };
  if (canScan) {
    $('scan').onclick = () => $('photo').click();
    $('photo').onchange = async () => {
      const file = $('photo').files[0], say = $('scanNote'), btn = $('scan');
      if (!file) return;
      btn.disabled = true; say.textContent = 'Reading the receipt…';
      try {
        const r = await scan(file);
        if (!form.isConnected) return;
        if (!r.amount) say.textContent = "Couldn't read a total. Try a flatter, brighter photo, or type it in.";
        else {
          form.amount.value = r.amount; form.cur.value = r.cur;
          if (r.what) form.what.value = r.what;
          if (r.date) form.date.value = r.date;
          say.textContent = r.date ? 'Filled in from your receipt. Check the amount and date before you save.' : "Filled in from your receipt, but the date wasn't clear. Check the amount and set the date.";
          words();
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
    ${amountRow(old, old?.cur || 'LKR')}
    <fieldset><legend>Who is lending?</legend>${chips('from', ps, from)}</fieldset>
    <fieldset><legend>Who to?</legend>${chips('to', ps, old?.among[0])}</fieldset>
    <fieldset><legend>Taken from?</legend>${chips('how', HOW, old && !isCash(old) ? 'other' : 'cash')}</fieldset><p class="soft" id="bagNote"></p>
    <label for="date">When?</label><input id="date" type="date" value="${esc(old?.date || today())}">
    <p class="err" role="alert"></p><button class="main">${old ? 'Save changes' : 'Lend'}</button>
    ${old ? '<button type="button" class="link danger wide" id="del">Delete loan</button>' : ''}`, f => {
    const amount = parseAmount(f.amount.value);
    if (!(amount > 0)) { f.amount.focus(); return fail(f, 'Enter an amount, such as 4500.'); }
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
    ${amountRow(old, old?.cur || 'LKR')}<p class="soft" id="bagNote"></p>
    <label for="date">When?</label><input id="date" type="date" value="${esc(old?.date || today())}">
    <p class="err" role="alert"></p><button class="main">Save</button>
    ${old ? '<button type="button" class="link danger wide" id="del">Delete entry</button>' : ''}`, f => {
    const amount = parseAmount(f.amount.value);
    if (!(amount > 0)) { f.amount.focus(); return fail(f, 'Enter an amount, such as 20000.'); }
    putItem(old?.id || newId(16), { kind: f.kind.value, what: 'Cash', amount, cur: f.cur.value, payer: f.from.value, among: [], date: f.date.value || today(), at: old?.at || Date.now() });
    toast(`${name(f.from.value)}'s cash bag updated`);
  });
  const say = () => {
    const a = parseAmount(f.amount.value) || 0, v = a * rateOf(ratesOn(rates(), f.date.value), f.cur.value), has = inBag(f.from.value, old);
    $('bagNote').textContent = `${name(f.from.value)}'s bag has ${money(has, 'LKR')}${a ? `, then ${money(has + (f.kind.value === 'bag-in' ? v : -v), 'LKR')}` : ''}.`;
  };
  f.addEventListener('input', say); say();
  if (old) $('del').onclick = () => { sheet.close(); removeItem(old); };
}

// Past expenses this person could be added to: equal splits they aren't on yet. Exact amounts were agreed by hand, so leave those.
function pastFor(id, which) {
  const others = data.people.filter(x => x.id !== id);
  return data.items.filter(i => kindOf(i) === 'spend' && !i.split && !i.among.includes(id) && (which === 'all' || which === 'everyone' && others.every(x => i.among.includes(x.id))));
}
function addToPast(id, who, which) {
  const old = pastFor(id, which);
  if (!old.length) return;
  for (const i of old) putItem(i.id, { ...clean(i), among: [...i.among, id] });
  toast(`${who} now shares ${old.length} past expense${old.length > 1 ? 's' : ''}`, 'Undo', () => { for (const i of old) putItem(i.id, clean(i)); });
}

function personSheet(p, done) {
  const past = pastFor(p?.id, 'all').length, exact = data.items.filter(i => i.split && !(p?.id in i.split)).length;
  // Only someone adding a friend starts on "all", so nobody changes old expenses just by joining or by fixing a name.
  const start = p || done ? 'none' : 'all';
  const used = p && data.items.some(i => i.payer === p.id || p.id in shares(i));
  const f = openSheet(p ? 'Edit person' : 'Add a friend', `
    <label for="pname">Name</label><input id="pname" maxlength="40" autocomplete="off" value="${esc(p?.name)}">
    <label for="pcur">Their currency</label><select id="pcur">${curNames(p?.cur || 'USD')}</select>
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
        : `${n ? `${n} expense${n > 1 ? 's' : ''} will be split again, and everyone's balance updates.` : 'No past expenses match.'}${exact ? ` ${exact} split by exact amounts will stay as ${exact > 1 ? 'they are' : 'it is'}.` : ''}`;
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

function ratesSheet() {
  openSheet('Your own rates', `<p class="soft">Rupees for one unit of each currency. Your rates replace the daily ones for every expense in this trip.</p>
    ${Object.keys(CUR).filter(c => c !== 'LKR').map(c => `<label for="r${c}">1 ${c} in rupees</label><input id="r${c}" inputmode="decimal" autocomplete="off" value="${rateOf(rates(), c)}">`).join('')}
    <p class="err" role="alert"></p><button class="main">Save rates</button>`, f => {
    const r = {};
    for (const c of Object.keys(CUR)) if (c !== 'LKR') { r[c] = parseAmount(f['r' + c].value); if (!(r[c] > 0)) return fail(f, `Enter a rate for ${c}.`); }
    store.put('trip', null, { ...data.trip, rates: { ...rates(), ...r, fixed: true } });
  });
}

function nameSheet() {
  openSheet('Trip name', `<label for="tname">Name</label><input id="tname" maxlength="60" value="${esc(data.trip.name)}"><p class="err" role="alert"></p><button class="main">Save</button>`, f => {
    const n = f.tname.value.trim();
    if (!n) return fail(f, 'Enter a name.');
    store.put('trip', null, { ...data.trip, name: n });
  });
}

// ---------- sharing ----------
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); }
  catch { openSheet('Copy this', `<textarea readonly rows="8" style="width:100%;font:inherit">${esc(text)}</textarea>`, () => { }); }
}
const whatsapp = text => `<a class="plain" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">Send on WhatsApp</a>`;
function summary() {
  const pays = settle(balances(data.items, rates()));
  return [`${data.trip.name}: who owes what`, '', ...(pays.length ? pays.map(p => `${name(p.from)} pays ${name(p.to)} ${bothWays(p)}`) : ['Everyone is settled up.']), ...(shared ? ['', tripLink()] : [])].join('\n');
}
function bothWays(p) {
  const a = person(p.from)?.cur || BASE, to = person(p.to)?.cur || BASE, b = a !== to ? to : a !== BASE ? BASE : 'LKR';
  return `${money(conv(p.amt, a), a)} (${money(conv(p.amt, b), b)})`;
}

// ---------- screens ----------
const screens = {
  items() {
    const shown = data.items.filter(i => kindOf(i) !== 'bag');
    if (!shown.length) return `<p class="empty">No expenses yet.<br>${data.people.length < 2 ? 'Add your friends in Group, then add the first one.' : 'Add the first one below.'}</p>`;
    const list = shown.sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at), mine = me()?.id;
    let day = null;
    return '<p class="soft">Tap an expense to change it. Everyone\'s balance updates.</p>' + list.map(i => {
      const head = i.date !== day ? `<h3>${esc(dayName(day = i.date))}</h3>` : '';
      if (kindOf(i) === 'lend') return head + `<button class="row" data-item="${esc(i.id)}"><span><b>${esc(name(i.payer))} lent ${esc(name(i.among[0]))}</b><small>Loan${isCash(i) ? ', from cash bag' : ''}</small></span><span class="amt"><b>${esc(money(i.amount, i.cur))}</b></span></button>`;
      if (kindOf(i) === 'pay') return head + `<button class="row" data-item="${esc(i.id)}"><span><b>${esc(name(i.payer))} paid ${esc(name(i.among[0]))}</b><small>Payment${isCash(i) ? ', from cash bag' : ''}</small></span><span class="amt">${esc(itemOwn(i.amount, i, person(i.payer)))}</span></button>`;
      const s = shares(i), part = s[mine] || 0, n = Object.keys(s).length;
      return head + `<button class="row" data-item="${esc(i.id)}"><span><b>${esc(i.what)}</b><small>${esc(name(i.payer))} paid${isCash(i) ? ' cash' : ''}, shared by ${n === data.people.length && n > 2 ? 'everyone' : n === 1 ? esc(name(Object.keys(s)[0])) : n}</small></span><span class="amt"><b>${esc(money(i.amount, i.cur))}</b><small>${part ? `Your share ${esc(itemOwn(part, i, me()))}` : 'Not yours'}</small></span></button>`;
    }).join('');
  },
  settle() {
    const b = balances(data.items, rates()), pays = settle(b), bag = bags(data.items, rates());
    if (!data.items.some(i => kindOf(i) !== 'bag')) return '<p class="empty">Once there are expenses, this shows who pays whom.</p>';
    return `<h2>${pays.length ? `${pays.length} payment${pays.length > 1 ? 's' : ''} to settle up` : 'Everyone is settled up'}</h2>
      ${pays.map((p, k) => `<div class="pay">${esc(name(p.from))} pays ${esc(name(p.to))}<strong>${esc(bothWays(p))}</strong><button class="plain" data-pay="${k}">Mark as paid</button>${bag[p.from] >= 1 ? ` <button class="plain" data-pay="${k}" data-bag>Pay ${esc(money(Math.min(bag[p.from], conv(p.amt, 'LKR')), 'LKR'))} from cash bag</button>` : ''}</div>`).join('')}
      <p class="btns">${whatsapp(summary())} <button class="plain" data-do="copySummary">Copy summary</button></p>
      <h2>Balances</h2>${people().map(p => { const v = b[p.id] || 0, z = Math.abs(v) < DUST, usd = alsoBase(Math.abs(v), p); return `<div class="row"><span><b>${esc(p.name)}</b></span><span class="amt ${z ? '' : v > 0 ? 'good' : 'bad'}">${z ? 'Settled' : (v > 0 ? 'Gets back ' : 'Owes ') + esc(inOwn(Math.abs(v), p)) + (usd ? `<small>${esc(usd)}</small>` : '')}</span></div>`; }).join('')}`;
  },
  cash() {
    const b = bags(data.items, rates()), log = data.items.filter(i => kindOf(i) === 'bag').sort((x, y) => y.date.localeCompare(x.date) || y.at - x.at);
    return `<h2>Cash bags</h2><p class="soft">The cash each person is carrying. Cash expenses, loans and paybacks update it.</p>
      ${people().map(p => { const v = b[p.id] || 0; return `<button class="row" data-bagof="${esc(p.id)}"><span><b>${esc(p.name)}${p.id === me()?.id ? ' (you)' : ''}</b>${v <= -1 ? '<small>Spent more than was put in</small>' : ''}</span><span class="amt ${v <= -1 ? 'bad' : ''}"><b>${esc(money(Math.abs(v) < 1 ? 0 : v, 'LKR'))}</b></span></button>`; }).join('')}
      <p class="btns"><button class="plain" data-do="addCash">Add cash</button> <button class="plain" data-do="lend">Lend money</button></p>
      ${log.length ? `<h2>Cash put in and taken out</h2>${log.map(i => `<button class="row" data-item="${esc(i.id)}"><span><b>${esc(name(i.payer))} ${i.kind === 'bag-in' ? 'put in' : 'took out'}</b><small>${esc(dayName(i.date))}</small></span><span class="amt">${esc(money(i.amount, i.cur))}</span></button>`).join('')}` : ''}`;
  },
  group() {
    const link = tripLink();
    return `<h2>Friends</h2>${people().map(p => `<button class="row" data-person="${esc(p.id)}"><span><b>${esc(p.name)}${p.id === me()?.id ? ' (you)' : ''}</b><small>${esc(CUR[p.cur]?.name)}</small></span><span class="amt soft">Edit</span></button>`).join('')}
      <button class="plain wide" data-do="addPerson">Add a friend</button>
      ${shared ? `<h2>Invite</h2><p class="soft">Friends open the link and tap their name. Anyone with the link can see and change this trip, so only send it to your group.</p><p class="btns">${whatsapp(`Join "${data.trip.name}" to split our expenses: ${link}`)} <button class="plain" data-do="copyLink">Copy link</button></p>
      <p class="soft">To keep it like an app: on iPhone, open the link in Safari, tap Share, then Add to Home Screen. On Android, open it in Chrome, tap the menu, then Add to Home screen.</p>` : ''}
      <h2>Exchange rates</h2><p class="soft">What people owe is kept in US dollars. ${rates().fixed ? 'Your own rates, used for every expense.' : rates().asOf ? `Daily market rates, latest from ${esc(dayName(rates().asOf))}. Each expense uses the rate for its own day. Your bank or card may charge a little more.` : 'Starting rates. Daily rates load when you are online.'}</p>${Object.keys(CUR).filter(c => c !== 'LKR').map(c => `<div class="row"><span>1 ${c}</span><span class="amt">Rs ${rateOf(rates(), c).toLocaleString('en-US')}</span></div>`).join('')}
      <button class="plain wide" data-do="rates">${rates().fixed ? 'Change your rates' : 'Set your own rates'}</button>${rates().fixed ? '<button class="plain wide" data-do="dailyRates">Use daily rates</button>' : ''}
      <h2>Trip</h2><button class="plain wide" data-do="tripName">Rename trip</button><button class="plain wide" data-do="switchMe">I'm someone else</button><button class="plain wide" data-do="newTrip">Start another trip</button>`;
  },
};

const top = html => { $('top').innerHTML = html; };
function chrome(on) { $('nav').hidden = !on; $('add').hidden = !on || tab !== 'items' || data.people.length < 1; }

function welcome(problem) {
  data = null; chrome(false);
  top('<h1>Trip Split</h1><p class="big">Split the trip,<br>not the friendship</p>');
  $('main').innerHTML = `${problem ? `<p class="err">${esc(problem)}</p>` : ''}<form id="start"><h2>Start a trip</h2>
    <label for="tname">Trip name</label><input id="tname" maxlength="60" value="Sri Lanka trip">
    <label for="myname">Your name</label><input id="myname" maxlength="40" autocomplete="given-name">
    <label for="mycur">Your currency</label><select id="mycur">${curNames('USD')}</select>
    <p class="err" role="alert"></p><button class="main">Start trip</button></form>
    ${shared ? '<form id="join"><h2>Joining a friend?</h2><label for="link">Paste the trip link</label><input id="link" autocomplete="off" inputmode="url"><p class="err" role="alert"></p><button class="plain wide">Open trip</button></form>' : ''}`;
  $('start').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, n = f.myname.value.trim(), t = f.tname.value.trim();
    if (!t) return fail(f, 'Enter a trip name.');
    if (!n) return fail(f, 'Enter your name.');
    f.querySelector('button').disabled = true;
    const id = newId(), mine = newId(12), cur = f.mycur.value;
    mem.set('me:' + id, mine);
    tab = 'group';
    await go(id);
    const r = { ...RATES }; delete r.LKR;
    store.put('trip', null, { name: t, rates: r, at: Date.now() });
    store.put('people', mine, { name: n, cur, at: Date.now() });
  };
  if (shared) $('join').onsubmit = e => {
    e.preventDefault();
    const id = e.target.link.value.match(/[?&]t=([a-z0-9]{20,40})/)?.[1];
    if (!id) return fail(e.target, "That doesn't look like a trip link.");
    go(id);
  };
}

function whoAreYou() {
  chrome(false);
  top(`<h1>${esc(data.trip.name)}</h1><p class="big">Who are you?</p><p>Tap your name to see your share.</p>`);
  $('main').innerHTML = people().map(p => `<button class="row" data-me="${esc(p.id)}"><span><b>${esc(p.name)}</b></span></button>`).join('') + '<button class="plain wide" data-do="joinNew">I\'m not listed</button>';
}

function render() {
  if (!data?.trip) return;
  document.title = data.trip.name;
  if (naming || !me()) return whoAreYou();
  const v = balances(data.items, rates())[me().id] || 0, z = Math.abs(v) < DUST, usd = alsoBase(Math.abs(v), me());
  top(`<h1>${esc(data.trip.name)}</h1><p class="big">${z ? 'All settled' : esc(inOwn(Math.abs(v), me()))}</p><p>${z ? `Nothing to pay, ${esc(me().name)}` : v > 0 ? `${esc(me().name)}, you get this back` : `${esc(me().name)}, you owe this`}${!z && usd ? ` (${esc(usd)})` : ''}</p>`);
  $('main').innerHTML = screens[tab]();
  chrome(true);
  for (const b of $('nav').children) b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
}

const actions = {
  addPerson: () => personSheet(),
  addCash: () => bagSheet(me().id),
  lend: () => data.people.length < 2 ? toast('Add a friend in Group first.') : lendSheet(),
  joinNew: () => personSheet(null, id => { mem.set('me:' + tripId, id); naming = false; }),
  copyLink: () => copy(tripLink()),
  copySummary: () => copy(summary()),
  rates: ratesSheet,
  dailyRates: () => { for (const k in tried) delete tried[k]; store.put('trip', null, { ...data.trip, rates: { ...rates(), fixed: false, asOf: '' } }); },
  tripName: nameSheet,
  switchMe: () => { naming = true; render(); },
  newTrip: () => { location.href = location.pathname + '?new'; },
};
$('main').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || !data) return;
  const d = b.dataset;
  if (d.do) actions[d.do]();
  else if (d.me) { mem.set('me:' + tripId, d.me); naming = false; render(); }
  else if (d.bagof) bagSheet(d.bagof);
  else if (d.person) personSheet(person(d.person));
  else if (d.item) { const i = data.items.find(x => x.id === d.item); ({ pay: paySheet, lend: lendSheet, bag: x => bagSheet(x.payer, x) }[kindOf(i)] || itemSheet)(i); }
  else if (d.pay) {
    const p = settle(balances(data.items, rates()))[d.pay], id = newId(16), cash = 'bag' in d;
    if (!p) return;
    // An emptied bag is recorded in rupees so it lands on zero; a debt paid in full is in dollars so that does.
    const part = cash && inBag(p.from) < conv(p.amt, 'LKR');
    const it = { kind: cash ? 'pay-cash' : 'pay', what: 'Payment', amount: part ? inBag(p.from) : p.amt, cur: part ? 'LKR' : BASE, payer: p.from, among: [p.to], date: today(), at: Date.now() };
    putItem(id, it);
    toast(`${name(p.from)} paid ${name(p.to)}`, 'Undo', () => store.del('items', id));
  }
});
$('nav').addEventListener('click', e => { const t = e.target.dataset.tab; if (t) { tab = t; render(); scrollTo(0, 0); } });
$('add').onclick = () => itemSheet();

// ---------- opening a trip ----------
let slow, waiting;
async function go(id) {
  tripId = id; mem.set('last', id);
  history.replaceState(null, '', tripLink());
  $('main').innerHTML = '<p class="empty">Opening your trip…</p>';
  slow = setTimeout(() => { if (!data?.trip) note('Still trying to reach the trip. Check your connection.'); }, 8000);
  try {
    store = await openTrip(id, {
      data(d) {
        if (tripId !== id) return;
        if (!d.trip) {
          // While a new trip is being written there is briefly no trip; only the server can say it doesn't exist.
          if (!d.offline && !d.pending && !data?.trip && mem.get('me:' + id) === null) { clearTimeout(slow); note(''); tripId = ''; history.replaceState(null, '', location.pathname); welcome("That trip link doesn't open anything. Ask your friend to send it again."); }
          return;
        }
        clearTimeout(slow);
        data = d;
        clearTimeout(waiting);
        if (!shared) note('Trying it out: this trip is only on this phone.');
        else if (!d.pending) note(navigator.onLine ? '' : "You're offline. Changes will sync later.");
        else waiting = setTimeout(() => note("Saved on this phone. It'll sync when you're online."), navigator.onLine ? 3000 : 0);
        render();
        updateRates();
      },
      error(e) { console.error(e); toast(e.code === 'permission-denied' ? "The database refused that change. Check the rules in Firebase." : "That couldn't be saved. Try again."); },
    });
  } catch (e) { console.error(e); clearTimeout(slow); note("The app couldn't load. Check your connection and open it again."); }
}
addEventListener('offline', () => data && shared && note("You're offline. Changes will sync later."));
addEventListener('online', () => data && shared && !data.pending && note(''));

const start = tripId || (location.search === '?new' ? '' : mem.get('last'));
if (/^[a-z0-9]{20,40}$/.test(start || '')) go(start); else welcome(tripId ? "That trip link isn't complete. Ask your friend to send it again." : '');
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(console.error);
