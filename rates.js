// Daily exchange rates from the free, keyless currency-api, one published version per day.
// https://github.com/fawazahmed0/exchange-api
import { CUR, RATES } from './split.js';

const url = v => `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${v}/v1/currencies/lkr.min.json`;

// Rupees per unit of each currency on one day (YYYY-MM-DD), or for 'latest'.
// Rejects when there are no rates for that day (yet) or the numbers look wrong.
export async function fetchRates(date) {
  const latest = date === 'latest', v = latest ? date : date.split('-').map(Number).join('.');
  const res = await fetch(url(v), { cache: latest ? 'no-cache' : 'default', signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`No rates for ${v} (${res.status})`);
  const j = await res.json(), rates = {};
  for (const c of Object.keys(CUR)) if (c !== 'LKR') {
    const r = Math.round(100 / j.lkr[c.toLowerCase()]) / 100;
    if (!(r > RATES[c] / 3 && r < RATES[c] * 3)) throw new Error(`Odd ${c} rate: ${r}`);
    rates[c] = r;
  }
  return { date: String(j.date), rates };
}

// The newest rates. 'latest' can lag a day or more behind in caches, so ask for recent days by name first.
export async function newestRates(today) {
  const d = new Date(today + 'T12:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  for (const day of [today, d.toISOString().slice(0, 10)]) try { return await fetchRates(day); } catch { }
  return fetchRates('latest');
}
