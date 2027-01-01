// Copies the web app into www/, which is what goes inside the iPhone app. Nothing is changed on the way.
import { cp, rm, mkdir, readFile } from 'node:fs/promises';
const root = new URL('..', import.meta.url), www = new URL('www/', root);
const list = (await readFile(new URL('sw.js', root), 'utf8')).match(/const FILES = \[([\s\S]*?)\]/)[1].match(/'[^']+'/g).map(s => s.slice(1, -1));
await rm(www, { recursive: true, force: true });
await mkdir(www);
for (const f of ['index.html', ...list.filter(f => f !== './')]) await cp(new URL(f, root), new URL(f, www));
console.log(`Copied ${list.length} files to www/`);
