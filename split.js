// The money maths. No page code in here, so it can be tested on its own (tests/split.test.mjs).
// A trip's rates object also holds its two currencies:
//   home  the currency used on the trip. Rates say how much home money one unit of a currency buys. Cash bags are in it.
//   base  the currency balances are kept in, so a debt from a base expense stays the same number however rates move.
import { TABLE } from './currencies.js';

export const CUR = Object.fromEntries(Object.entries(TABLE).map(([c, [sign, dec, name]]) => [c, { sign, dec, name }]));

// Trips started before the app handled every currency don't say which ones they use. They are all rupee trips kept in dollars.
export const homeOf = rates => rates?.home || 'LKR';
export const baseOf = rates => rates?.base || 'USD';
// The smallest amount worth showing in a currency, such as 0.01 for dollars and 1 for yen.
export const unit = cur => 10 ** -(CUR[cur]?.dec ?? 2);

// What one unit of a currency was worth in home money on a day, or now if no date is given. A trip keeps the rates of each
// day it has expenses on, in rates.days, so an old expense doesn't change when rates move. rates.fixed means the group
// chose its own rates for everything. With nothing better to go on, uses the rough rates that come with the app.
export function rateOf(rates, cur, date) {
  const home = homeOf(rates), now = rates?.[cur], then = rates?.days?.[date]?.[cur];
  if (cur === home) return 1;
  if (then > 0 && !(rates.fixed && now > 0)) return then;
  return now > 0 ? now : TABLE[home] && TABLE[cur] ? TABLE[home][3] / TABLE[cur][3] : 1;
}

export function money(amount, cur) {
  const c = CUR[cur] || { sign: `${cur} `, dec: 2 };
  // Show cents only when a rupee amount has them.
  const min = c.dec, max = cur === 'LKR' && Math.abs(amount % 1) > 0.004 && Math.abs(amount) < 100 ? 2 : c.dec;
  return (amount < 0 ? '−' : '') + c.sign + Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: min, maximumFractionDigits: max });
}

// Reads "1,250.50", "1250,50" and "1 250". Returns NaN for anything that isn't an amount.
export function parseAmount(text) {
  let s = String(text ?? '').trim().replace(/[\s'’]/g, '');
  if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  else if (/^\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  return /^(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}

// The items on a restaurant bill, in order, each with the people who had it in `by`. They are stored as a map, so two phones
// can each tap an item without undoing the other. A line without a price is what is left when one phone taps an item that
// another has just removed, so skip it.
export const linesOf = e => Object.entries(e.lines || {}).filter(([, l]) => l.amount > 0)
  .map(([id, l]) => ({ id, what: l.what || 'Item', amount: l.amount, n: l.n || 0, by: Object.keys(l.by || {}).sort() }))
  .sort((a, b) => a.n - b.n || a.id.localeCompare(b.id));
export const MAX_LINES = 80; // the database rules allow a few more
export const sumOf = lines => lines.reduce((s, l) => s + l.amount, 0);

// A bill split by item is shared by who had what. An item nobody has picked is shared by everyone in `among`. Tax, service
// and tip (whatever the total has beyond the items), or a discount, are spread in proportion to what each person had.
// Who owes how much of one expense, in the expense's own currency.
export function shares(e) {
  if (e.split) return { ...e.split };
  const ids = e.among || [], ls = linesOf(e), sum = sumOf(ls);
  if (sum > 0) {
    const s = {};
    for (const l of ls) {
      const who = l.by.length ? l.by : ids;
      for (const id of who) s[id] = (s[id] || 0) + l.amount / who.length * e.amount / sum;
    }
    return s;
  }
  return Object.fromEntries(ids.map(id => [id, e.amount / ids.length]));
}

// Positive: the group owes this person. Negative: this person owes the group.
export function balances(items, rates, base = baseOf(rates)) {
  const b = {};
  for (const e of items) {
    const sh = Object.entries(shares(e));
    if (!(e.amount > 0) || !sh.length) continue;
    const r = e.cur === base ? 1 : rateOf(rates, e.cur, e.date) / rateOf(rates, base, e.date);
    b[e.payer] = (b[e.payer] || 0) + e.amount * r;
    for (const [id, v] of sh) b[id] = (b[id] || 0) - v * r;
  }
  return b;
}

// What an entry is. The part after the dash says cash moved, so it also changes the cash bags:
//   spend, spend-cash   an expense        pay, pay-cash    a debt paid back
//   lend, lend-cash     a loan            bag-in, bag-out  cash someone added to or took out of their own bag
export const kindOf = e => (e.kind || 'spend').split('-')[0];
export const isCash = e => /-cash$/.test(e.kind || '');

// Home money in each person's cash bag. Loans and paybacks move cash between two bags; expenses only take it out.
export function bags(items, rates) {
  const b = {};
  const move = (id, v) => { b[id] = (b[id] || 0) + v; };
  for (const e of items) {
    const v = e.amount * rateOf(rates, e.cur, e.date);
    if (e.kind === 'bag-in') move(e.payer, v);
    else if (e.kind === 'bag-out') move(e.payer, -v);
    else if (isCash(e)) { move(e.payer, -v); if (kindOf(e) !== 'spend') move(e.among[0], v); }
  }
  return b;
}

export const dustOf = cur => unit(cur) / 2; // under half a cent counts as settled

function greedy(list, dust) {
  const out = [], owe = [], due = [];
  for (const [id, v] of list) (v < 0 ? owe : due).push({ id, v: Math.abs(v) });
  const big = (a, b) => b.v - a.v;
  while (owe.length && due.length) {
    owe.sort(big); due.sort(big);
    const v = Math.min(owe[0].v, due[0].v);
    if (v >= dust) out.push({ from: owe[0].id, to: due[0].id, amt: v });
    owe[0].v -= v; due[0].v -= v;
    if (owe[0].v < dust / 100) owe.shift();
    if (due[0].v < dust / 100) due.shift();
  }
  return out;
}

// The fewest payments that clear every balance. People whose balances cancel out among
// themselves form a group, and a group of n needs n - 1 payments, so find the most groups.
export function settle(b, dust = 0.005) {
  const list = Object.entries(b).filter(([, v]) => Math.abs(v) >= dust);
  const n = list.length;
  if (n > 14) return greedy(list, dust);
  const full = (1 << n) - 1, sum = new Float64Array(full + 1), best = new Int8Array(full + 1), via = new Int8Array(full + 1);
  for (let m = 1; m <= full; m++) {
    const low = 31 - Math.clz32(m & -m);
    sum[m] = sum[m & (m - 1)] + list[low][1];
    best[m] = -1;
    for (let i = 0; i < n; i++) if (m >> i & 1 && best[m ^ 1 << i] > best[m]) { best[m] = best[m ^ 1 << i]; via[m] = i; }
    if (Math.abs(sum[m]) < dust / 100) best[m]++;
  }
  const out = [];
  let group = [];
  for (let m = full; m; m ^= 1 << via[m]) {
    if (Math.abs(sum[m]) < dust / 100 && group.length) { out.push(...greedy(group, dust)); group = []; }
    group.push(list[via[m]]);
  }
  return [...out, ...greedy(group, dust)].sort((x, y) => y.amt - x.amt);
}
