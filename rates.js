// Daily exchange rates from the free, keyless currency-api, one published version per day.
// https://github.com/fawazahmed0/exchange-api
import { TABLE } from './currencies.js';

const url = (v, home) => `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${v}/v1/currencies/${home.toLowerCase()}.min.json`;

// Home money per unit of each currency on one day (YYYY-MM-DD), or for 'latest'.
// Rejects when there are no rates for that day (yet). Leaves out any rate that is missing or looks badly wrong.
export async function fetchRates(date, home) {
  const latest = date === 'latest', v = latest ? date : date.split('-').map(Number).join('.');
  const res = await fetch(url(v, home), { cache: latest ? 'no-cache' : 'default', signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`No rates for ${v} (${res.status})`);
  const j = await res.json();
  return { date: String(j.date), rates: pick(j[home.toLowerCase()], home) };
}

export function pick(from, home) {
  const rates = {};
  for (const c of Object.keys(TABLE)) if (c !== home) {
    const r = Number((1 / from[c.toLowerCase()]).toPrecision(7)), about = TABLE[home][3] / TABLE[c][3];
    if (r > about / 10 && r < about * 10) rates[c] = r;
  }
  return rates;
}

// The newest rates. 'latest' can lag a day or more behind in caches, so ask for recent days by name first.
export async function newestRates(today, home) {
  const d = new Date(today + 'T12:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  for (const day of [today, d.toISOString().slice(0, 10)]) try { return await fetchRates(day, home); } catch { }
  return fetchRates('latest', home);
}

// Which days' rates a trip still has to look up, as {day: [currencies]}. Every entry counts, also one in home money,
// because balances are kept in the base currency and would otherwise move with today's rate.
export function missing(items, rates, { home, base, people, now }) {
  const want = {};
  for (const i of items) if (i.date <= now) for (const c of [i.cur, base, ...people])
    if (c !== home && TABLE[c] && !(rates.days?.[i.date]?.[c] > 0)) (want[i.date] ||= new Set()).add(c);
  return Object.fromEntries(Object.entries(want).map(([d, s]) => [d, [...s]]));
}
