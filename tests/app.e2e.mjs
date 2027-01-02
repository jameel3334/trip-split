// Drives the real app in a browser against the Firestore emulator. Needs Playwright and Java:
// Set ONLY to part of a test's name to run just that one.
//   npx firebase-tools emulators:exec --only firestore --project trip-split-b4904 "node tests/app.e2e.mjs"
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = new URL('..', import.meta.url), shots = process.env.SHOTS, types = { js: 'text/javascript', css: 'text/css', html: 'text/html', png: 'image/png', webmanifest: 'application/json' };
const server = createServer(async (q, s) => {
  const path = new URL(q.url, 'http://x').pathname.slice(1) || 'index.html';
  try {
    let body = await readFile(new URL(path, root));
    if (path === 'config.js') body = String(body).replace('export default {', `export default { emulator: ${process.env.FIRESTORE_EMULATOR_HOST?.split(':').pop() || 8080},`);
    s.writeHead(200, { 'content-type': types[path.split('.').pop()] || 'text/plain' }).end(body);
  } catch { s.writeHead(404).end(); }
}).listen(0);
const site = `http://localhost:${server.address().port}/`;

// Rates as units per US dollar. Tests change them to see what moves.
const perUsd = { usd: 1, lkr: 300, thb: 36, eur: 0.9, gbp: 0.75, cad: 1.5, kwd: 0.3 };
const browser = await chromium.launch();
async function phone(init) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, serviceWorkers: 'block' });
  await ctx.route('https://cdn.jsdelivr.net/**', r => {
    const [, v, home] = r.request().url().match(/currency-api@([^/]+)\/v1\/currencies\/(\w+)\.min/);
    const date = v === 'latest' ? new Date().toISOString().slice(0, 10) : v.split('.').map(x => x.padStart(2, '0')).join('-');
    r.fulfill({ json: { date, [home]: Object.fromEntries(Object.entries(perUsd).map(([c, x]) => [c, x / perUsd[home]])) } });
  });
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
  p.setDefaultTimeout(8000);
  return p;
}
const see = (p, text) => p.getByText(text).first().waitFor();
const shot = (p, name) => shots && p.screenshot({ path: `${shots}/${name}.png` });
const tab = (p, t) => p.click(`nav [data-tab=${t}]`);
async function start(p, trip, home, me, cur) {
  await p.fill('#tname', trip); await p.selectOption('#thome', home); await p.fill('#myname', me); await p.selectOption('#mycur', cur);
  await p.click('#start .main'); await see(p, 'Invite');
}
async function spend(p, amount, what) {
  await tab(p, 'items'); await p.click('#add'); await p.fill('#amount', amount); await p.fill('#what', what); await p.click('#sheet .main');
  await p.locator('.row', { hasText: what }).waitFor();
}
const api = `http://${process.env.FIRESTORE_EMULATOR_HOST || 'localhost:8080'}/v1/projects/trip-split-b4904/databases/(default)/documents/trips`;
const val = v => typeof v === 'string' ? { stringValue: v } : typeof v === 'number' ? { doubleValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { mapValue: { fields: fields(v) } };
const fields = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
const write = (path, o) => fetch(`${api}/${path}`, { method: 'PATCH', headers: { authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify({ fields: fields(o) }) }).then(async r => assert.ok(r.ok, await r.text()));
const read = path => fetch(`${api}/${path}`, { headers: { authorization: 'Bearer owner' } });

const tests = {
  async 'a trip anywhere, shared by two phones, stays settled when rates move'() {
    const a = await phone(), b = await phone();
    await a.goto(site); await shot(a, 'start');
    await a.click('#start .main'); await see(a, 'Enter a trip name.');
    await start(a, 'Chiang Mai', 'THB', 'Ana', 'EUR');
    assert.equal(await a.locator('[data-do=currencies]').count(), 1);
    await b.goto(a.url()); await b.click('[data-do=joinNew]'); await b.fill('#pname', 'Ben'); await b.selectOption('#pcur', 'GBP'); await b.click('#sheet .main');
    await see(b, 'All settled'); await tab(a, 'group'); await see(a, 'Ben');
    await shot(a, 'group');
    await spend(a, '800', 'Night market');
    await b.locator('.row', { hasText: 'Night market' }).waitFor();
    await shot(b, 'items');
    // 800 baht is 20 euros, so Ben owes 10 euros, shown as 8.33 pounds.
    await see(b, '£8.33'); await see(b, '(€10.00)');
    await tab(a, 'cash'); await see(a, 'THB 0.00');
    await tab(b, 'settle'); await shot(b, 'settle'); await b.click('[data-pay]'); await see(b, 'Everyone is settled up');
    await see(a, 'All settled');
    Object.assign(perUsd, { thb: 40, gbp: 0.8 });
    const c = await phone(); await c.goto(a.url()); await c.click('[data-me] >> text=Ben'); await see(c, 'All settled');
    await tab(c, 'settle'); await see(c, 'Everyone is settled up');
    Object.assign(perUsd, { thb: 36, gbp: 0.75 });
    await tab(a, 'group'); assert.equal(await a.locator('[data-do=currencies]').count(), 0);
    return [a, b, c];
  },
  async 'a trip from before this version opens in rupees and dollars, and a paid debt stays paid'() {
    const id = 'oldtripoldtripoldtrip234', day = '2026-12-28';
    await write(id, { name: 'Sri Lanka trip', rates: { USD: 310, GBP: 400, CAD: 200, KWD: 1000 }, at: 1 });
    await write(`${id}/people/aaaaaaaaaaaa`, { name: 'Jo', cur: 'USD', at: 1 }); await write(`${id}/people/bbbbbbbbbbbb`, { name: 'Kay', cur: 'KWD', at: 2 });
    await write(`${id}/items/x1`, { kind: 'spend', what: 'Hotel', amount: 30000, cur: 'LKR', payer: 'aaaaaaaaaaaa', among: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'], date: day, at: 1 });
    await write(`${id}/items/x2`, { kind: 'pay', what: 'Payment', amount: 50, cur: 'USD', payer: 'bbbbbbbbbbbb', among: ['aaaaaaaaaaaa'], date: day, at: 2 });
    const p = await phone(`localStorage.getItem('last') || (localStorage.setItem('last', '${id}'), localStorage.setItem('me:${id}', 'aaaaaaaaaaaa'), localStorage.setItem('me:earliertripearliertrip', 'z'))`);
    await p.goto(site); await see(p, 'All settled'); await see(p, 'Rs 30,000');
    await p.waitForTimeout(300);
    const days = (await (await read(id)).json()).fields.rates.mapValue.fields.days.mapValue.fields[day].mapValue.fields;
    assert.equal(Number(Object.values(days.USD)[0]), 300);
    await tab(p, 'group'); await see(p, 'kept in USD'); await see(p, 'Rs 300');
    await p.click('[data-do=home]'); await see(p, 'Your trips');
    await see(p, 'Earlier trip'); // joined once, but the old app had forgotten it
    await shot(p, 'trips');
    return [p];
  },
  async 'going between trips, taking one off the list, and deleting one for everyone'() {
    const a = await phone(), b = await phone();
    await a.goto(site); await start(a, 'Lisbon', 'EUR', 'Ana', 'EUR'); const lisbon = a.url(); await spend(a, '30', 'Tram');
    await tab(a, 'group'); await a.click('[data-do=home]'); await start(a, 'Kyoto', 'JPY', 'Ana', 'EUR');
    await a.click('[data-do=home]'); await a.click('[data-trip] >> text=Lisbon'); await see(a, 'Tram');
    await a.reload(); await see(a, 'Tram');
    await tab(a, 'group'); await a.click('[data-do=home]');
    await a.locator('.row', { hasText: 'Kyoto' }).locator('[data-forget]').click(); assert.equal(await a.locator('[data-trip]').count(), 1);
    await a.click('#toast button'); assert.equal(await a.locator('[data-trip]').count(), 2);
    await b.goto(lisbon); await b.click('[data-me]'); await see(b, 'Tram');
    await a.click('[data-trip] >> text=Lisbon'); await tab(a, 'group'); await a.click('[data-do=deleteTrip]'); await shot(a, 'delete'); await a.click('#sheet .main');
    await see(a, 'Your trips'); assert.equal(await a.locator('[data-trip]').count(), 1);
    await see(b, 'This trip was deleted.');
    const id = new URL(lisbon).searchParams.get('t');
    assert.equal((await read(id)).status, 404); assert.deepEqual(await (await read(id + '/items')).json(), {}); assert.deepEqual(await (await read(id + '/people')).json(), {});
    await b.goto(lisbon); await see(b, "That trip doesn't exist");
    return [a, b];
  },
  async 'the group can set its own rates, also for currencies worth very little'() {
    const a = await phone(); await a.goto(site); await start(a, 'Bali', 'USD', 'Ana', 'USD');
    await a.click('[data-do=addPerson]'); await a.fill('#pname', 'Ida'); await a.selectOption('#pcur', 'LKR'); await a.click('#sheet .main'); await see(a, 'Rs 300');
    await a.click('[data-do=rates]'); await see(a, '1 USD in LKR'); await a.fill('#rLKR', '250'); await a.click('#sheet .main'); await see(a, 'Rs 250');
    await spend(a, '10', 'Coffee'); await tab(a, 'settle'); await see(a, 'Rs 1,250 (US$5.00)');
    return [a];
  },
  async 'the kitty goes hungry while you are owed money, and gets fat once it is paid'() {
    const a = await phone(), says = text => see(a, text);
    await a.goto(site); assert.ok(await a.locator('#kitty').isHidden());
    await start(a, 'Galle', 'LKR', 'Ana', 'USD'); await says('Ready for the trip!');
    await a.click('[data-do=addPerson]'); await a.fill('#pname', 'Ben'); await a.selectOption('#pcur', 'USD'); await a.click('#sheet .main');
    await spend(a, '480000', 'Villa'); await says('So hungry'); await a.waitForTimeout(300); await shot(a, 'kitty-hungry');
    const part = async (usd, text, name) => {
      await tab(a, 'cash'); await a.click('[data-do=lend]'); await a.selectOption('#cur', 'USD'); await a.fill('#amount', usd);
      await a.locator('#sheet fieldset').nth(0).getByLabel('Ben').check(); await a.locator('#sheet fieldset').nth(1).getByLabel('Ana').check(); await a.click('#sheet .main');
      await says(text); await a.waitForTimeout(1000); await tab(a, 'items'); await shot(a, name);
    };
    await part('720', 'I could eat', 'kitty-peckish');
    await a.click('#kitty'); await a.click('[data-pay]'); await says('stuffed'); await see(a, 'Everyone is settled up');
    assert.equal(await a.locator('#kitty.fed').count(), 1); await a.waitForTimeout(1000); await shot(a, 'kitty-full');
    const wide = await a.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.equal(wide, 0);
    await tab(a, 'group'); await a.click('[data-do=switchMe]'); assert.ok(await a.locator('#kitty').isHidden());
    await a.click('[data-me] >> text=Ben'); await spend(a, '30000', 'Dinner'); await see(a, 'Dinner');
    await tab(a, 'group'); await a.click('[data-do=switchMe]'); await a.click('[data-me] >> text=Ana'); await says('pay everyone back'); await a.setViewportSize({ width: 320, height: 640 }); await shot(a, 'kitty-sorry');
    return [a];
  },
  async 'people tap what they had on a restaurant bill, each on their own phone'() {
    const a = await phone(), b = await phone();
    await a.goto(site); await start(a, 'New York', 'USD', 'Ana', 'USD');
    await b.goto(a.url()); await b.click('[data-do=joinNew]'); await b.fill('#pname', 'Ben'); await b.selectOption('#pcur', 'USD'); await b.click('#sheet .main');
    await tab(a, 'group'); await see(a, 'Ben'); await tab(a, 'items'); await a.click('#add');
    await a.fill('#what', 'Brunch'); await a.click('[name=way][value=items]');
    const put = async (k, what, price) => { await a.locator('[data-key=what]').nth(k).fill(what); await a.locator('[data-key=amount]').nth(k).fill(price); };
    await put(0, 'Espresso', '10'); await put(1, 'Pancakes', '30'); await a.click('#more'); await put(2, 'Fries', '');
    await a.click('#save'); await see(a, 'Enter a price for Fries.'); await put(2, 'Fries', '20');
    assert.equal(await a.inputValue('#amount'), '60');
    await a.fill('#amount', '72'); await see(a, 'The other US$12.00 is tax, service and tip'); await shot(a, 'bill-form');
    await a.click('#save'); await see(a, 'Tap what each person had');
    await b.locator('.row', { hasText: '3 not picked yet' }).click();
    // Both phones tap at the same moment, on the same item too.
    const taps = async (p, ...list) => { for (const t of list) await p.click(`[data-tap] >> text=${t}`); };
    await Promise.all([taps(a, 'Pancakes', 'Espresso'), taps(b, 'Pancakes', 'Fries')]);
    await shot(a, 'bill-tapped');
    for (const p of [a, b]) { await see(p, 'Shared by'); await p.locator('#totals .row', { hasText: 'US$30.00' }).waitFor(); await p.locator('#totals .row', { hasText: 'US$42.00' }).waitFor(); }
    await shot(a, 'bill');
    // Ana changes the bill, which keeps what was picked; then picks for Ben on her own phone.
    await a.click('#edit'); await a.locator('[data-drop]').nth(0).click(); await a.fill('#amount', '60'); await a.click('#save');
    await b.locator('#totals .row', { hasText: 'US$42.00' }).waitFor();
    await a.locator('#whoHad label', { hasText: 'Ben' }).locator('input').click(); await a.click('[data-tap] >> text=Fries'); await b.locator('.tap', { hasText: 'Not picked yet' }).waitFor();
    await b.click('#sheet .main'); await see(b, 'split by item, 1 not picked yet'); await shot(b, 'bill-list');
    await see(b, 'US$30.00');
    await b.locator('.row', { hasText: 'Brunch' }).click(); await see(b, 'Tap what each person had');
    await a.click('#edit'); await a.click('#del'); await see(b, 'This expense was deleted.');
    return [a, b];
  },
  async 'a scanned restaurant receipt fills in its items'() {
    const a = await phone();
    await a.route('**/scan.js', r => r.fulfill({ contentType: 'text/javascript', body: `export const canScan = true; export const scan = async () => ({ amount: 33, cur: 'EUR', what: 'Lunch', date: '', items: [{ what: 'Soup', amount: 10 }, { what: 'Pasta', amount: 20 }] });` }));
    await a.goto(site); await start(a, 'Bologna', 'EUR', 'Ana', 'EUR'); await tab(a, 'items'); await a.click('#add');
    await a.setInputFiles('#photo', { name: 'r.png', mimeType: 'image/png', buffer: Buffer.from('x') });
    await see(a, 'The other €3.00 is tax'); await a.click('#save'); await a.click('[data-tap] >> text=Soup'); await see(a, 'Just you');
    await a.click('#edit'); await a.click('[name=way][value=equal]'); await a.click('#save'); await see(a, 'Changes saved'); await see(a, 'shared by Ana');
    return [a];
  },
  async 'a receipt photo is only sent after the person agrees'() {
    const a = await phone(); await a.goto(site); await start(a, 'Rome', 'EUR', 'Ana', 'EUR'); await tab(a, 'items'); await a.click('#add');
    await a.click('#scan'); await see(a, 'Agree and choose a photo'); await shot(a, 'consent');
    await a.click('#scanNo'); assert.ok(await a.locator('#ask').isHidden());
    await a.click('#scan');
    const [chooser] = await Promise.all([a.waitForEvent('filechooser'), a.click('#scanYes')]); assert.ok(chooser);
    await a.click('[data-close]'); await tab(a, 'group'); await a.click('[data-do=scanOff]'); assert.equal(await a.evaluate(() => localStorage.scanOk), '');
    return [a];
  },
  async 'inside the iPhone app, links point at the website and opening one goes to its trip'() {
    const a = await phone(() => {
      const on = {}; window.sent = [];
      window.openLink = url => on.appUrlOpen({ url });
      window.Capacitor = { isNativePlatform: () => true, Plugins: { App: { addListener: (e, f) => { on[e] = f; }, getLaunchUrl: async () => undefined }, Share: { share: async o => { window.sent.push(o.text); } }, Haptics: { impact: async () => { } } } };
    });
    await a.goto(site); await start(a, 'Oslo', 'NOK', 'Ana', 'NOK');
    await a.click('[data-do=shareLink]');
    const text = (await a.evaluate(() => window.sent))[0];
    assert.match(text, /https:\/\/jameel3334\.github\.io\/trip-split\/\?t=[a-z0-9]{24}$/);
    await a.click('[data-do=home]'); await a.evaluate(t => window.openLink('paymeow://open?t=' + t.split('t=').pop()), text); await see(a, 'All settled');
    await a.click('#add'); assert.equal(await a.locator('#scan').count(), 0);
    return [a];
  },
  async 'every screen fits and works at the largest iPhone text size'() {
    const a = await phone(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '53px'; }));
    await a.setViewportSize({ width: 375, height: 667 });
    const fits = async where => {
      // The kitty's speech bubble has an arrow that sticks out on purpose.
      const out = await a.evaluate(() => [...document.querySelectorAll('body *')].filter(e => e.getClientRects().length && !e.closest('svg,option,select,#kitty span') && !['absolute'].includes(getComputedStyle(e).position))
        .filter(e => { const b = e.getBoundingClientRect(); return b.width && (b.right > innerWidth + 1 || b.left < -1) || !['INPUT', 'DIALOG'].includes(e.tagName) && getComputedStyle(e).display !== 'inline' && e.scrollWidth > e.clientWidth + 2; }).map(e => `${e.tagName} ${e.textContent.slice(0, 30)} ${Math.round(e.getBoundingClientRect().right)} ${e.scrollWidth}>${e.clientWidth}`));
      await shot(a, `large-${where}`);
      assert.deepEqual(out, [], where);
    };
    await a.goto(site); await fits('start');
    await start(a, 'Chiang Mai', 'THB', 'Ana', 'LKR'); await fits('group');
    await a.click('[data-do=addPerson]'); await a.fill('#pname', 'Bartholomew'); await fits('person'); await a.click('#sheet .main');
    await tab(a, 'items'); await a.click('#add'); await a.fill('#amount', '128000'); await a.fill('#what', 'Night market'); await a.click('[name=way][value=exact]'); await fits('expense'); await a.click('[name=way][value=equal]'); await a.click('#sheet .main');
    await a.click('#add'); await a.fill('#what', 'Brunch'); await a.click('[name=way][value=items]'); await a.locator('[data-key=what]').nth(0).fill('Mango sticky rice'); await a.locator('[data-key=amount]').nth(0).fill('128000'); await a.locator('.line').nth(1).scrollIntoViewIfNeeded(); await fits('bill-form');
    await a.fill('#amount', '140000'); await a.click('#save'); await a.click('[data-tap]'); await see(a, 'Just you'); await see(a, 'Mango sticky rice'); await a.locator('.tap').evaluate(e => e.scrollIntoView()); await fits('bill'); await a.click('#sheet .main');
    await see(a, 'Night market'); await fits('items');
    const [add, nav] = [await a.locator('#add').boundingBox(), await a.locator('nav').boundingBox()];
    assert.ok(add.y + add.height <= nav.y, 'the button covers the tabs');
    await tab(a, 'settle'); await fits('settle'); await tab(a, 'cash'); await fits('cash');
    await a.click('[data-do=addCash]'); await fits('bag');
    return [a];
  },
};
let bad = 0;
await Promise.all(Object.entries(tests).filter(([n]) => !process.env.ONLY || n.includes(process.env.ONLY)).map(async ([name, f]) => {
  try { for (const p of await f()) assert.deepEqual(p.errors, []); console.log('ok', name); } catch (e) { bad++; console.log('FAILED', name, '\n', e.message); }
}));
await browser.close(); server.close();
process.exit(bad ? 1 : 0);
