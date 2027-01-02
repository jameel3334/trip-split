// Added to the page only by the iPhone simulator check (.github/workflows/ios.yml). Never shipped.
// Reads a trip that doesn't exist, which shows the app can reach the real database without writing to it.
const say = o => console.log('SMOKE ' + JSON.stringify(o)), wait = ms => new Promise(r => setTimeout(r, ms));
addEventListener('error', e => say({ error: e.message }));
addEventListener('unhandledrejection', e => say({ error: String(e.reason) }));
await wait(3000);
// The size of body text, now and whenever the iPhone's text size setting changes.
new ResizeObserver(() => say({ text: Math.round(parseFloat(getComputedStyle(document.body).fontSize)), large: document.documentElement.classList.contains('large') })).observe(document.querySelector('#em'));
const P = Capacitor.Plugins;
say({ native: Capacitor.isNativePlatform(), plugins: ['App', 'Share', 'Haptics', 'FirebaseAppCheck'].filter(n => P[n]), currencies: document.querySelectorAll('#thome option').length, top: document.querySelector('#top').getBoundingClientRect().height });
await wait(45000); // long enough for the screenshot of the first screen, also when the log arrives late
document.querySelector('#link').value = 'https://x/?t=smoketestsmoketestsmoke2';
document.querySelector('#join button').click();
for (let i = 0; i < 40 && !document.querySelector('#main .err[role=alert]')?.textContent; i++) await wait(500);
say({ database: document.querySelector('#main .err[role=alert]')?.textContent || document.querySelector('#note').textContent });
say({ done: true });
