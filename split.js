// The money maths. No page code in here, so it can be tested on its own (tests/split.test.mjs).
// Balances are kept in US dollars, so a debt from a dollar expense stays the same number of dollars however rates move.
// Rates say how many rupees one unit of a currency buys. Cash bags are in rupees.

export const CUR = {
  LKR: { sign: 'Rs ', dec: 0, name: 'Sri Lankan rupee' },
  USD: { sign: 'US$', dec: 2, name: 'US dollar' },
  CAD: { sign: 'CA$', dec: 2, name: 'Canadian dollar' },
  GBP: { sign: '£', dec: 2, name: 'British pound' },
  KWD: { sign: 'KD ', dec: 3, name: 'Kuwaiti dinar' },
};

// Used only until the first daily rates arrive. About right for late December 2026.
export const RATES = { LKR: 1, USD: 334, CAD: 232, GBP: 425, KWD: 1066 };

export const BASE = 'USD';

export const rateOf = (rates, cur) => cur === 'LKR' ? 1 : (rates?.[cur] > 0 ? rates[cur] : RATES[cur] || 1);

// The rates for one day. A trip keeps the rates of each day it has expenses on, in rates.days, so an old
// expense doesn't change when the rupee moves. rates.fixed means the group chose its own rates for everything.
export const ratesOn = (rates, date) => (!rates?.fixed && rates?.days?.[date]) || rates;

export function money(amount, cur) {
  const c = CUR[cur] || CUR.LKR;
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

// Who owes how much of one expense, in the expense's own currency.
export function shares(e) {
  if (e.split) return { ...e.split };
  const ids = e.among || [];
  return Object.fromEntries(ids.map(id => [id, e.amount / ids.length]));
}

// Positive: the group owes this person. Negative: this person owes the group.
export function balances(items, rates, base = BASE) {
  const b = {};
  for (const e of items) {
    const sh = Object.entries(shares(e));
    if (!(e.amount > 0) || !sh.length) continue;
    const day = ratesOn(rates, e.date), r = e.cur === base ? 1 : rateOf(day, e.cur) / rateOf(day, base);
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

// Rupees in each person's cash bag. Loans and paybacks move cash between two bags; expenses only take it out.
export function bags(items, rates) {
  const b = {};
  const move = (id, v) => { b[id] = (b[id] || 0) + v; };
  for (const e of items) {
    const v = e.amount * rateOf(ratesOn(rates, e.date), e.cur);
    if (e.kind === 'bag-in') move(e.payer, v);
    else if (e.kind === 'bag-out') move(e.payer, -v);
    else if (isCash(e)) { move(e.payer, -v); if (kindOf(e) !== 'spend') move(e.among[0], v); }
  }
  return b;
}

export const DUST = 0.005; // under half a cent counts as settled

function greedy(list) {
  const out = [], owe = [], due = [];
  for (const [id, v] of list) (v < 0 ? owe : due).push({ id, v: Math.abs(v) });
  const big = (a, b) => b.v - a.v;
  while (owe.length && due.length) {
    owe.sort(big); due.sort(big);
    const v = Math.min(owe[0].v, due[0].v);
    if (v >= DUST) out.push({ from: owe[0].id, to: due[0].id, amt: v });
    owe[0].v -= v; due[0].v -= v;
    if (owe[0].v < DUST / 100) owe.shift();
    if (due[0].v < DUST / 100) due.shift();
  }
  return out;
}

// The fewest payments that clear every balance. People whose balances cancel out among
// themselves form a group, and a group of n needs n - 1 payments, so find the most groups.
export function settle(b) {
  const list = Object.entries(b).filter(([, v]) => Math.abs(v) >= DUST);
  const n = list.length;
  if (n > 14) return greedy(list);
  const full = (1 << n) - 1, sum = new Float64Array(full + 1), best = new Int8Array(full + 1), via = new Int8Array(full + 1);
  for (let m = 1; m <= full; m++) {
    const low = 31 - Math.clz32(m & -m);
    sum[m] = sum[m & (m - 1)] + list[low][1];
    best[m] = -1;
    for (let i = 0; i < n; i++) if (m >> i & 1 && best[m ^ 1 << i] > best[m]) { best[m] = best[m ^ 1 << i]; via[m] = i; }
    if (Math.abs(sum[m]) < DUST / 100) best[m]++;
  }
  const out = [];
  let group = [];
  for (let m = full; m; m ^= 1 << via[m]) {
    if (Math.abs(sum[m]) < DUST / 100 && group.length) { out.push(...greedy(group)); group = []; }
    group.push(list[via[m]]);
  }
  return [...out, ...greedy(group)].sort((x, y) => y.amt - x.amt);
}
