// Fills www/ with the friends' site, which the app carries inside, so every resort works without signal.
//   node scripts/www.mjs <folder>   from a finished copy of the site's /ski/ folder (after phone/build.py)
//   node scripts/www.mjs            from the live site, each file checked against the site's own list
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';

const SITE = 'https://pds-ski-guide.lovable.app/ski/';
const from = process.argv[2];
const root = path.resolve(import.meta.dirname, '..');
const www = path.join(root, 'www');
const read = async (name) => {
  if (from) return fs.readFileSync(path.join(from, name));
  for (let i = 0; ; i++) {
    const r = await fetch(SITE + name).catch(() => null);
    if (r?.ok) return Buffer.from(await r.arrayBuffer());
    if (i === 3) throw Error(`could not read ${name}`);
    await new Promise((z) => setTimeout(z, 1000 * 2 ** i));
  }
};

const text = (await read('phone/files.js')).toString();
const { files } = JSON.parse(text.slice(text.indexOf('{')));
fs.rmSync(www, { recursive: true, force: true });
const todo = Object.keys(files).filter((f) => f !== 'manifest.webmanifest');
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let f; (f = todo.shift()); ) {
    if (f.split('/').includes('..') || path.isAbsolute(f)) throw Error(`bad name ${f}`);
    const data = await read(f);
    if (!createHash('sha256').update(data).digest('hex').startsWith(files[f][0])) throw Error(`${f} is not the listed file`);
    fs.mkdirSync(path.dirname(path.join(www, f)), { recursive: true });
    fs.writeFileSync(path.join(www, f), data);
  }
}));

// The app has no service worker or file list. It gets native.js, before Strava's script asks its first question.
const swap = (s, a, b) => {
  if (s.split(a).length !== 2) throw Error(`index.html: expected once: ${a}`);
  return s.replace(a, () => b);
};
let page = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
page = swap(page, '<link rel="manifest" href="manifest.webmanifest">', '');
page = swap(page, '<script src="phone/files.js"></script>', '');
page = swap(page, '<script src="friends/strava.js"></script>', '<script src="phone/native.js"></script><script src="friends/strava.js"></script>');
fs.writeFileSync(path.join(www, 'index.html'), page);
await build({ entryPoints: [path.join(root, 'src/native.js')], outfile: path.join(www, 'phone/native.js'), bundle: true, format: 'iife', target: ['safari15', 'chrome108'], minify: true });
console.log(`www: ${Object.keys(files).length} files`);
