// Run with: node --test tests/split.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { balances, shares, linesOf, settle, bags, parseAmount, money, rateOf, dustOf, CUR } from '../split.js';
import { missing, pick } from '../rates.js';
import { kittyFor } from '../kitty.js';
import { TABLE } from '../currencies.js';

const rates = { USD: 300, GBP: 400, CAD: 200, KWD: 1000 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);
const after = (b, pays) => { const r = { ...b }; for (const p of pays) { r[p.from] += p.amt; r[p.to] -= p.amt; } return r; };

test('equal split across currencies', () => {
  const b = balances([{ amount: 40, cur: 'USD', payer: 'a', among: ['a', 'b', 'c', 'd'] }, { amount: 8000, cur: 'LKR', payer: 'b', among: ['a', 'b'] }], rates, 'LKR');
  near(b.a, 5000); near(b.b, 1000); near(b.c, -3000); near(b.d, -3000);
});
test('payer who is not sharing gets it all back', () => {
  const b = balances([{ amount: 3, cur: 'KWD', payer: 'a', among: ['b'] }], rates, 'LKR');
  near(b.a, 3000); near(b.b, -3000);
});
test('exact amounts', () => {
  const b = balances([{ amount: 30, cur: 'GBP', payer: 'a', split: { a: 10, b: 20 } }], rates, 'LKR');
  near(b.a, 8000); near(b.b, -8000);
});
test('a restaurant bill split by item', () => {
  const lines = { z: { what: 'Espresso', amount: 7, n: 0, by: { a: true } }, y: { what: 'Brunch', amount: 30, n: 1, by: { a: true, b: true, c: true } }, x: { what: 'Fries', amount: 3, n: 2, by: {} } };
  const e = { amount: 48, cur: 'USD', payer: 'a', among: ['a', 'b', 'c'], lines };
  // Before tax and tip: a had 7 + 10 + 1 = 18, the others 10 + 1 = 11. The other 8 on top of 40 makes everything a fifth more.
  const s = shares(e);
  near(s.a, 21.6); near(s.b, 13.2); near(s.c, 13.2);
  assert.deepEqual(linesOf(e).map(l => l.what), ['Espresso', 'Brunch', 'Fries']);
  // A tap on an item that another phone removed leaves a line with no price.
  near(shares({ ...e, lines: { ...lines, w: { by: { c: true } } } }).c, 13.2);
  const d = shares({ ...e, amount: 20 }); near(d.a + d.b + d.c, 20); near(d.a, 9);
});
test('recording a payment clears the debt', () => {
  const it = [{ amount: 100, cur: 'USD', payer: 'a', among: ['a', 'b', 'c'] }];
  for (const p of settle(balances(it, rates, 'LKR'))) it.push({ kind: 'pay', amount: p.amt, cur: 'LKR', payer: p.from, among: [p.to] });
  assert.deepEqual(settle(balances(it, rates, 'LKR')), []);
});
test('fewest payments where largest-first would need more', () => {
  // {a,b,c} and {d,e} cancel separately: 3 payments, not 4.
  const b = { a: 600, b: -400, c: -200, d: 500, e: -500 };
  assert.equal(settle(b).length, 3);
});
test('random trips always clear, in at most n - 1 payments', () => {
  let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let t = 0; t < 200; t++) {
    const ids = [...'abcdefghijklmnop'].slice(0, 2 + Math.floor(rnd() * 14)), items = [];
    for (let i = 0; i < 20; i++) { const among = ids.filter(() => rnd() > .4); items.push({ amount: Math.round(rnd() * 1e4) / 100 + 1, cur: ['LKR', 'USD', 'GBP', 'KWD', 'CAD'][i % 5], payer: ids[Math.floor(rnd() * ids.length)], among: among.length ? among : ids }); }
    const b = balances(items, rates, 'LKR'), p = settle(b);
    assert.ok(p.length <= ids.length - 1);
    for (const v of Object.values(after(b, p))) assert.ok(Math.abs(v) < 5, 'left over ' + v);
  }
});
test('amounts people type', () => {
  assert.equal(parseAmount('1,250.50'), 1250.5); assert.equal(parseAmount('12,50'), 12.5);
  assert.equal(parseAmount('1,250'), 1250); assert.equal(parseAmount('1,25,000'), 125000);
  assert.ok(Number.isNaN(parseAmount('abc'))); assert.ok(Number.isNaN(parseAmount('')));
});
test('money', () => {
  assert.equal(money(12.5, 'KWD'), 'KD 12.500'); assert.equal(money(-3, 'USD'), '−US$3.00'); assert.equal(money(12900.4, 'LKR'), 'Rs 12,900');
});
test('each expense uses the rate for its day, unless the group set its own', () => {
  const items = [{ amount: 10, cur: 'USD', payer: 'a', among: ['b'], date: '2026-12-29' }, { amount: 10, cur: 'USD', payer: 'a', among: ['b'], date: '2026-12-30' }];
  const r = { USD: 400, days: { '2026-12-29': { USD: 300 } } };
  near(balances(items, r, 'LKR').a, 7000);
  near(balances(items, { ...r, fixed: true }, 'LKR').a, 8000);
});
test('cash bags, loans and paying back from a bag', () => {
  const items = [
    { kind: 'bag-in', amount: 20000, cur: 'LKR', payer: 'a', among: [] },
    { kind: 'spend-cash', amount: 6000, cur: 'LKR', payer: 'a', among: ['a', 'b'] },
    { kind: 'lend-cash', amount: 10, cur: 'USD', payer: 'a', among: ['b'] },
    { kind: 'spend', amount: 999, cur: 'LKR', payer: 'b', among: ['b'] },
  ];
  assert.deepEqual(bags(items, rates), { a: 11000, b: 3000 });
  near(balances(items, rates, 'LKR').a, 6000); near(balances(items, rates, 'LKR').b, -6000);
  items.push({ kind: 'pay-cash', amount: 3000, cur: 'LKR', payer: 'b', among: ['a'] });
  assert.deepEqual(bags(items, rates), { a: 14000, b: 0 });
  near(balances(items, rates, 'LKR').b, -3000);
});
test('a dollar debt stays the same in dollars when the rupee moves', () => {
  const items = [{ amount: 100, cur: 'USD', payer: 'a', among: ['a', 'b', 'c', 'd'], date: '2026-12-28' }, { amount: 3000, cur: 'LKR', payer: 'a', among: ['b'], date: '2026-12-28' }];
  const day = { '2026-12-28': { USD: 300, GBP: 400 } };
  for (const now of [300, 350]) near(balances(items, { USD: now, GBP: 400, days: day }).b, -35);
});
test('a paid debt from a home-money expense stays paid when rates move', () => {
  const day = '2026-12-28', who = { home: 'LKR', base: 'USD', people: ['USD', 'GBP'], now: '2026-12-31' };
  const items = [{ amount: 30000, cur: 'LKR', payer: 'a', among: ['a', 'b'], date: day }];
  // The app has to look that day up even though the expense is in home money.
  assert.deepEqual(missing(items, { USD: 300 }, who), { [day]: ['USD', 'GBP'] });
  const at = now => ({ USD: now, GBP: 400, days: { [day]: { USD: 300, GBP: 400 } } });
  assert.deepEqual(missing(items, at(300), who), {});
  const [p] = settle(balances(items, at(300)));
  near(p.amt, 50);
  items.push({ kind: 'pay', amount: p.amt, cur: 'USD', payer: p.from, among: [p.to], date: day });
  assert.deepEqual(settle(balances(items, at(310))), []);
});
test('a trip with its own two currencies', () => {
  const rates = { home: 'THB', base: 'EUR', EUR: 36, USD: 34 };
  const items = [{ amount: 3600, cur: 'THB', payer: 'a', among: ['a', 'b'] }, { amount: 36, cur: 'USD', payer: 'b', among: ['a'] }];
  near(balances(items, rates).a, 50 - 34);
  assert.deepEqual(bags([{ kind: 'bag-in', amount: 10, cur: 'USD', payer: 'a', among: [] }], rates), { a: 340 });
});
test('every currency has a usable rough rate in every home currency', () => {
  for (const home of Object.keys(TABLE)) for (const c of ['USD', 'IDR', 'KWD']) assert.ok(rateOf({ home }, c) > 0, `${c} in ${home}`);
  near(rateOf({}, 'USD'), 334.2); assert.equal(rateOf({ home: 'JPY' }, 'JPY'), 1);
});
test('a day keeps its rate for the currencies it has, and uses the latest for the rest', () => {
  const r = { home: 'EUR', base: 'EUR', USD: 0.9, GBP: 1.2, days: { '2027-01-01': { USD: 0.95 } } };
  assert.equal(rateOf(r, 'USD', '2027-01-01'), 0.95); assert.equal(rateOf(r, 'GBP', '2027-01-01'), 1.2);
  assert.equal(rateOf({ ...r, fixed: true }, 'USD', '2027-01-01'), 0.9);
});
test('downloaded rates are turned round, keep small numbers, and drop nonsense', () => {
  const r = pick({ idr: 18490, eur: 0.9443, gbp: 50, xyz: 1 }, 'USD');
  near(r.EUR, 1.059); assert.ok(Math.abs(r.IDR * 18490 - 1) < 1e-5); assert.equal(r.GBP, undefined); assert.equal(r.XYZ, undefined);
});
test('what counts as settled depends on the currency', () => {
  assert.equal(dustOf('USD'), 0.005); assert.equal(dustOf('JPY'), 0.5);
  assert.deepEqual(settle({ a: 0.4, b: -0.4 }, dustOf('JPY')), []); assert.equal(settle({ a: 0.4, b: -0.4 }, dustOf('USD')).length, 1);
  assert.equal(money(1234.5, 'JPY'), '¥1,235'); assert.equal(CUR.EUR.sign, '€');
});
test('the kitty is thin while you are owed money, and fatter with every payment', () => {
  const on = { started: true }, k = v => kittyFor(v, 'USD', on);
  const fat = [2000, 400, 200, 80, 20, 1].map(v => k(v).fat);
  assert.deepEqual(fat, [...fat].sort((a, b) => a - b)); assert.equal(new Set(fat).size, 6);
  assert.equal(k(2000).mood, 'starving'); assert.equal(k(1).mood, 'happy');
  assert.deepEqual(kittyFor(0, 'USD', { settled: true, started: true }), { mood: 'full', fat: 1 });
  assert.equal(k(-50).mood, 'sorry'); assert.equal(kittyFor(0, 'USD', { settled: true, started: false }).mood, 'new');
  assert.equal(kittyFor(2000 * TABLE.JPY[3], 'JPY', on).mood, 'starving'); assert.equal(kittyFor(200, 'JPY', on).mood, 'happy');
});
