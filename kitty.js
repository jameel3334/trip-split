// The kitty in the header. It gets thin and hungry while friends owe you money, and fat and happy once they have paid.
import { rateOf } from './split.js';

// How a kitty is doing, from a balance kept in the base currency (see balances in split.js).
// fat goes from 0, skin and bones, to 1, as round as it gets.
const LOT = 500; // about this many US dollars owed to you is as hungry as it gets
export function kittyFor(v, base, { settled, started }) {
  if (!started) return { mood: 'new', fat: .5 };
  if (settled) return { mood: 'full', fat: 1 };
  if (v < 0) return { mood: 'sorry', fat: .5 };
  // The rough rates that come with the app, so a kitty never changes size just because today's rates did.
  const usd = v * rateOf({ home: 'USD' }, base);
  // Small debts count for more than their size, so a few dollars already show and every payment makes a difference.
  const fat = .8 * (1 - Math.min(1, Math.log1p(usd / 20) / Math.log1p(LOT / 20)));
  return { mood: fat < .15 ? 'starving' : fat < .35 ? 'hungry' : fat < .55 ? 'peckish' : 'happy', fat: Math.round(fat * 100) / 100 };
}

export const SAYS = {
  new: 'Ready for the trip!',
  full: 'All settled. I’m stuffed!',
  happy: 'Just a little snack to go',
  peckish: 'I could eat…',
  hungry: 'My tummy is rumbling',
  starving: 'So hungry… feed me?',
  sorry: 'Let’s pay our friends back',
};

const INK = '#0b4f6c', FUR = '#fff3df', SHADE = '#f0d9b5', HOT = '#e4572e', GOLD = '#ffb81c';
const line = (d, w = 2.4, c = INK) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const both = s => s + `<g transform="matrix(-1 0 0 1 140 0)">${s}</g>`; // the same thing on the other side

export function drawKitty({ mood, fat }) {
  const at = (thin, round) => +(thin + (round - thin) * fat).toFixed(1);
  const w = at(13, 50), neck = at(7, 24), head = at(23, 34), top = 32, chin = at(66, 68), low = mood === 'starving' || mood === 'hungry' || mood === 'sorry';
  const L = x => +(70 - x).toFixed(1), R = x => +(70 + x).toFixed(1);
  const tail = line(`M${R(w - 6)} 118Q${R(at(w + 24, 70))} 120 ${R(at(w + 15, 62))} ${low ? 108 : 92}`, at(5, 11), SHADE);
  const body = `<path d="M${L(neck)} 62C${L(w * 1.06)} 78 ${L(w * 1.16)} 122 ${L(w * .72)} 122H${R(w * .72)}C${R(w * 1.16)} 122 ${R(w * 1.06)} 78 ${R(neck)} 62Z" fill="${FUR}"/>`;
  const belly = fat > .4 ? `<ellipse cx="70" cy="104" rx="${(w * .6).toFixed(1)}" ry="${at(8, 18)}" fill="${SHADE}" opacity=".55"/>` : '';
  const ribs = fat < .35 ? both([84, 91, 98].map(y => line(`M66 ${y}q-4 -1 -6 2`, 1.8, '#c9a777')).join('')) : '';
  const paws = both(`<ellipse cx="${L(at(6, 17))}" cy="120" rx="${at(6, 10)}" ry="5" fill="${FUR}" stroke="${SHADE}" stroke-width="1.5"/>`);
  const ear = both(low
    ? `<path d="M${L(head - 1)} 46L${L(head + 11)} 27L${L(head - 15)} 33Z" fill="${FUR}"/><path d="M${L(head - 2)} 40L${L(head + 6)} 30L${L(head - 9)} 33Z" fill="${HOT}"/>`
    : `<path d="M${L(head - 1)} 46L${L(head - 1)} 14L${L(head - 20)} 33Z" fill="${FUR}"/><path d="M${L(head - 4)} 34L${L(head - 4)} 22L${L(head - 12)} 31Z" fill="${HOT}"/>`);
  const face = `<path d="M${L(head)} 44Q${L(head - 3)} ${top} 70 ${top}T${R(head)} 44C${R(head + at(-3, 5))} ${chin - 6} ${R(head * .6)} ${chin + 4} 70 ${chin + 4}S${L(head + at(-3, 5))} ${chin - 6} ${L(head)} 44Z" fill="${FUR}"/>`;
  const eye = mood === 'full' ? both(line('M52 48q5 -7 10 0', 2.8))
    : low ? both(`<circle cx="58" cy="48" r="5.4" fill="${INK}"/><circle cx="60" cy="46" r="2" fill="#fff"/>${line('M51 40l8 -3', 2)}`)
    : both(`<circle cx="58" cy="47" r="3.8" fill="${INK}"/>`);
  const nose = `<path d="M67 54h6l-3 3.4Z" fill="${HOT}"/>`;
  const mouth = low ? line('M65 63q5 -5 10 0') : mood === 'peckish' ? line('M66 61h8') : both(line('M70 57.5q-1 5 -7 3.5'));
  const cheeks = fat > .6 ? both(`<circle cx="46" cy="56" r="4.6" fill="${HOT}" opacity=".35"/>`) : '';
  const whiskers = both(line(`M${L(head - 5)} 53l-12 ${low ? 3 : -2}M${L(head - 5)} 58l-11 ${low ? 6 : 2}`, 1.6));
  const coin = `<circle cx="70" cy="${chin + 9}" r="6.5" fill="${GOLD}" stroke="${INK}" stroke-width="1.6"/>${line(`M70 ${chin + 6.5}v5`, 2)}`;
  return `<svg viewBox="0 0 140 128" aria-hidden="true">${tail}<g class="breath">${body}${belly}${ribs}</g>${paws}${ear}${face}${eye}${nose}${mouth}${cheeks}${whiskers}${coin}</svg>`;
}
