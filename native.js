// What the iPhone app adds. The same files run as a web page, where `native` is false and these do nothing or fall back.
const cap = globalThis.Capacitor;
export const native = !!cap?.isNativePlatform?.();
const plugin = name => native ? cap.Plugins?.[name] : undefined;

export const canShare = native ? !!plugin('Share') : !!navigator.share;
// Opens the share sheet. Closing it without choosing anything isn't an error.
export async function share(text) {
  try { await (native ? plugin('Share').share({ text }) : navigator.share({ text })); } catch (e) { console.info('Not shared:', e?.message); }
}

// A light tap when something is saved.
export const buzz = () => { plugin('Haptics')?.impact({ style: 'LIGHT' })?.catch(() => { }); };

// Calls back with each link that opens the app, including the one that started it.
export async function onLink(act) {
  const app = plugin('App');
  if (!app) return;
  app.addListener('appUrlOpen', e => act(e.url));
  const first = await app.getLaunchUrl();
  if (first?.url) act(first.url);
}

// Proof for Firebase App Check that a scan comes from the real iPhone app, using Apple's App Attest.
export async function attest() {
  const check = plugin('FirebaseAppCheck');
  await check.initialize({ isTokenAutoRefreshEnabled: false });
  return async () => { const t = await check.getToken({ forceRefresh: false }); return { token: t.token, expireTimeMillis: t.expireTimeMillis }; };
}
