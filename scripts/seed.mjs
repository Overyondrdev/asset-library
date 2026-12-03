#!/usr/bin/env node
// Seeds the library: the matching collections for the approved photography folders, the six official Yondr
// wordmark colourways, and the two brand typefaces (Fraunces, Inter Tight; SIL OFL 1.1) with per-family ZIPs.
// Idempotent (fixed ids, INSERT OR IGNORE; R2 objects are simply rewritten). Uses wrangler, so it needs no session
// cookie or secret: locally `--local`; production `--remote` (only with the owner's approval; it writes this app's
// own database and bucket, never anyone else's).
//
//   node scripts/seed.mjs --local  --logos <dir with the 6 wordmark SVGs> [--cache <dir>]
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/seed.mjs --remote --logos <dir>
//
// Fonts: @fontsource/fraunces and @fontsource/inter-tight (WOFF2, latin, every weight) from npm, and the official
// variable TTFs from github.com/google/fonts (ofl/fraunces, ofl/intertight); the OFL texts come from this repo.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA } from '../src/schema.js';
import { collectionRows, FONTS, fontRows, LOGO, logoRows, woffName, zip, zipKeyOf, zipName, zipReadme } from './seed-data.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const MODE = args.includes('--remote') ? '--remote' : '--local';
const LOGOS = opt('--logos');
const CACHE = resolve(opt('--cache', join(ROOT, '.seed', 'cache')));
const OUT = join(ROOT, '.seed', 'out');
const DRY = args.includes('--dry-run');
const BUCKET = 'yondr-asset-library';
const DB = 'yondr-asset-library';
const NOW = new Date().toISOString();
if (!LOGOS || !existsSync(LOGOS)) { console.error('Give --logos <dir> with yondr-dark-green.svg, yondr-lichen.svg, yondr-off-white.svg, yondr-off-black.svg, yondr-black.svg, yondr-white.svg'); process.exit(1); }
mkdirSync(CACHE, { recursive: true }); mkdirSync(OUT, { recursive: true });

const sql = [];
const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const insert = (table, row) => sql.push(`INSERT OR IGNORE INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`);
const objects = []; // [key, file, contentType]

// ---------- collections, logos and fonts (the content is in ./seed-data.mjs, shared with seed-staging.mjs) ----------
const add = (rows) => { for (const [table, row] of rows) insert(table, row); };
add(collectionRows(NOW));
for (const entry of LOGO) {
  const path = join(LOGOS, entry[1]);
  const { rows, key } = logoRows(entry, readFileSync(path), NOW);
  objects.push([key, path, 'image/svg+xml']);
  add(rows);
}

function fetchTo(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 0) return dest;
  execFileSync('curl', ['-fsSL', '--retry', '3', '-o', dest, url], { stdio: 'inherit' });
  return dest;
}
function npmPack(pkg) {
  const dir = join(CACHE, pkg.replace(/[@/]/g, '_'));
  if (existsSync(join(dir, 'package', 'package.json'))) return join(dir, 'package');
  mkdirSync(dir, { recursive: true });
  const tgz = execFileSync('npm', ['pack', pkg, '--silent', '--pack-destination', dir], { encoding: 'utf8' }).trim().split('\n').pop();
  execFileSync('tar', ['-xzf', join(dir, tgz), '-C', dir]);
  return join(dir, 'package');
}
for (const f of FONTS) {
  const pkg = npmPack(f.pkg);
  const dir = join(pkg, 'files');
  const woff2 = readdirSync(dir).filter((n) => new RegExp(`^${f.fs}-latin-(\\d{3})-(normal|italic)\\.woff2$`).test(n)).sort()
    .map((n) => { const [, w, style] = new RegExp('-(\\d{3})-(normal|italic)\\.woff2$').exec(n); return { path: join(dir, n), w, style }; });
  if (!woff2.length) throw new Error(`no latin woff2 in ${f.pkg}`);
  const ttfs = f.ttf.map(([name, url]) => [name, fetchTo(url, join(CACHE, name))]);
  const oflPath = join(ROOT, 'public/brand/fonts', f.ofl);
  const ofl = readFileSync(oflPath);
  const entries = [['OFL.txt', ofl], ['README.txt', zipReadme(f)], ...ttfs.map(([name, p]) => [`desktop/${name}`, readFileSync(p)]),
    ...woff2.map((x) => [`web/${woffName(f, x.w, x.style)}`, readFileSync(x.path)])];
  const zipBuf = zip(entries);
  const zipPath = join(OUT, zipName(f));
  writeFileSync(zipPath, zipBuf);
  objects.push([zipKeyOf(f), zipPath, 'application/zip']);
  for (const [name, p] of ttfs) objects.push([`seed/fonts/${f.slug}/${name}`, p, 'font/ttf']);
  for (const x of woff2) objects.push([`seed/fonts/${f.slug}/${woffName(f, x.w, x.style)}`, x.path, 'font/woff2']);
  objects.push([`seed/fonts/${f.slug}/OFL.txt`, oflPath, 'text/plain; charset=utf-8']);
  add(fontRows(f, { zipBuf, ttfs: ttfs.map(([name, p]) => [name, statSync(p).size]), woff2: woff2.map((x) => [x.w, x.style, statSync(x.path).size]), oflSize: ofl.length }, NOW));
}

// ---------- write and apply ----------
const file = join(OUT, 'seed.sql');
writeFileSync(file, [...SCHEMA.map((s) => `${s.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').trim()};`), ...sql].join('\n') + '\n');
console.log(`seed: ${sql.length} rows, ${objects.length} files → ${file}`);
if (DRY) process.exit(0);
const wr = (...a) => execFileSync('npx', ['wrangler', ...a], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
for (const [key, p, type] of objects) {
  wr('r2', 'object', 'put', `${BUCKET}/${key}`, '--file', p, '--content-type', type, MODE);
  process.stdout.write('.');
}
console.log(`\nseed: uploaded ${objects.length} files (${MODE})`);
console.log(wr('d1', 'execute', DB, '--file', file, MODE, '--yes').split('\n').slice(-6).join('\n'));
console.log('seed: done');
