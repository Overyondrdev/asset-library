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
import { createHash } from 'node:crypto';
import { deflateRawSync, crc32 } from 'node:zlib';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA } from '../src/schema.js';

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
const BY = 'system (seed)';
const LOGO_GUIDE = 'https://drive.google.com/file/d/1um0iD7Xb15Z3caI0hH_Kn5oba7IWQ7IP/view';
const RIGHTS = 'Approved for Yondr marketing use — confirm before external paid use';
const STUDENTS = 'Contains students — check consent before external use';
if (!LOGOS || !existsSync(LOGOS)) { console.error('Give --logos <dir> with yondr-dark-green.svg, yondr-lichen.svg, yondr-off-white.svg, yondr-off-black.svg, yondr-black.svg, yondr-white.svg'); process.exit(1); }
mkdirSync(CACHE, { recursive: true }); mkdirSync(OUT, { recursive: true });

const sql = [];
const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const insert = (table, row) => sql.push(`INSERT OR IGNORE INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`);
const objects = []; // [key, file, contentType]
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

// ---------- collections (the photo folders map onto these on import) ----------
const COLLECTIONS = [
  ['colwordmark', 'yondr-wordmark', 'Yondr wordmark', 'Every approved colourway of the Yondr wordmark, with the backgrounds each one suits.', 'logo', 1, [], '', '', 0, 1],
  ['coltypefaces', 'brand-typefaces', 'Brand typefaces', 'Fraunces for display and headlines, Inter Tight for text.', 'font', 0, [], '', '', 0, 2],
  ['colravselects', 'ravenscroft-approved-selects', 'Ravenscroft — approved selects', 'Approved selects from the Ravenscroft school shoot.', 'photo', 1, ['Ravenscroft Approved Selects'], RIGHTS, STUDENTS, 1, 10],
  ['colravimages', 'ravenscroft-approved-images', 'Ravenscroft — approved images', 'Approved images from the Ravenscroft school shoot.', 'photo', 0, ['Ravenscroft Approved Images'], RIGHTS, STUDENTS, 1, 11],
  ['coledu', 'curated-stock-education', 'Curated stock — Education', 'Curated stock photography: education.', 'photo', 1, ['Education/Curated Stock'], RIGHTS, '', 0, 20],
  ['coleduselects', 'education-selects', 'Education — selects from existing assets', 'Selected education photography from existing Yondr assets.', 'photo', 0, ['Education/Selects from Existing Assets'], RIGHTS, '', 0, 21],
  ['colconcert', 'curated-stock-concert-experience', 'Curated stock — Concert & Experience', 'Curated stock photography: concerts and live experiences.', 'photo', 1, ['Concert & Experience/Curated Stock'], RIGHTS, '', 0, 22],
  ['colhome', 'curated-stock-home', 'Curated stock — Home', 'Curated stock photography: home.', 'photo', 0, ['Home/Curated Stock'], RIGHTS, '', 0, 23],
  ['colcommercial', 'curated-stock-commercial', 'Curated stock — Commercial', 'Curated stock photography: commercial spaces.', 'photo', 0, ['Commercial/Curated Stock'], RIGHTS, '', 0, 24],
  ['colambient', 'curated-stock-ambient-textural', 'Curated stock — Ambient & Textural', 'Curated stock photography: ambient and textural images.', 'photo', 0, ['Ambient & Textural/Curated Stock'], RIGHTS, '', 0, 25],
  ['colbag', 'product-shots-laptop-bag', 'Product shots — Laptop bag', 'Product photography of the Yondr laptop bag.', 'product', 0, ['Product Shots/Laptop Bag'], RIGHTS, '', 0, 30],
  ['colstudio', 'product-shots-studio', 'Product shots — Studio', 'Studio product photography (TIFF masters).', 'product', 1, ['Product Shots (studio, TIFF)', 'Product Shots (studio)'], RIGHTS, '', 0, 31],
];
for (const [id, slug, name, description, type, featured, folders, rights, people, minors, sort] of COLLECTIONS) {
  insert('collections', { id, slug, name, description, type_hint: type, featured, folder_match: JSON.stringify(folders), rights_default: rights, people_note_default: people, minors_default: minors, sort, created_by: BY, created_at: NOW, updated_at: NOW });
}

// ---------- logos ----------
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
const LIGHT_BG = ['paper', 'white', 'off-white', 'lichen', 'photo-light'];
const DARK_BG = ['dark-green', 'off-black', 'black', 'photo-dark'];
const LOGO = [
  ['wmdarkgreen', 'yondr-dark-green.svg', 'Dark Green', '#1C300B', 'dark green forest', LIGHT_BG, 1],
  ['wmlichen', 'yondr-lichen.svg', 'Lichen', '#DAFF6B', 'lichen lime green bright', DARK_BG, 2],
  ['wmoffwhite', 'yondr-off-white.svg', 'Off-White', '#F4F9D1', 'off-white cream light', DARK_BG, 3],
  ['wmoffblack', 'yondr-off-black.svg', 'Off-Black', '#1E1E1E', 'off-black charcoal dark', LIGHT_BG, 4],
  ['wmblack', 'yondr-black.svg', 'Black', '#000000', 'black dark', ['white', 'paper', 'off-white', 'lichen', 'photo-light'], 5],
  ['wmwhite', 'yondr-white.svg', 'White', '#FFFFFF', 'white light', DARK_BG, 6],
];
const BG_LABEL = { paper: 'Paper', white: 'White', 'off-white': 'Off-White', lichen: 'Lichen', 'dark-green': 'Dark Green', 'off-black': 'Off-Black', black: 'Black', 'photo-light': 'light photos', 'photo-dark': 'dark photos' };
const list = (xs) => xs.map((x) => BG_LABEL[x]).join(', ').replace(/, ([^,]*)$/, ' or $1');
for (const [id, file, variant, hex, words, best, sort] of LOGO) {
  const path = join(LOGOS, file);
  const buf = readFileSync(path);
  const text = buf.toString('utf8');
  if (/<script|javascript:|\son[a-z]+\s*=/i.test(text)) throw new Error(`${file} contains script`);
  const vb = /viewBox="[\d.\s-]+?\s([\d.]+)\s([\d.]+)"/.exec(text);
  const w = vb ? Math.round(Number(vb[1])) : 864; const h = vb ? Math.round(Number(vb[2])) : 204;
  const key = `seed/logos/${file}`;
  objects.push([key, path, 'image/svg+xml']);
  const dark = DARK_BG.includes(best[0]);
  const other = dark ? 'Dark Green, Off-Black or Black' : 'Off-White, Lichen or White';
  insert('assets', {
    id, type: 'logo', title: 'Yondr wordmark', description: `The official Yondr wordmark in ${variant} (${hex}), for ${dark ? 'dark' : 'light'} backgrounds.`,
    status: 'published', family: 'yondr-wordmark', variant, current_version_id: `v${id}`,
    use_when: `On ${list(best.filter((b) => !b.startsWith('photo')))} backgrounds\nOn ${dark ? 'dark' : 'light'} photography, where the area behind the logo is calm and even\nWhenever you need the Yondr logo and the background is ${dark ? 'dark' : 'light'}: this colourway is made for it`,
    dont_use: `On ${dark ? 'light' : 'dark'} backgrounds: use the ${other} wordmark instead\nOn busy photos where it is hard to read\nFor anything the Logo guidelines don't cover: check them first`,
    best_on: JSON.stringify(best), clear_space: 'See the Logo guidelines', min_size: 'See the Logo guidelines',
    colors: JSON.stringify([{ name: variant, hex, rgb: rgb(hex), cmyk: '', pantone: '' }]), color_names: words, guidelines_url: LOGO_GUIDE,
    credit: 'Yondr', rights_holder: 'Yondr', allowed_uses: 'Yondr brand use, following the Logo guidelines.', orientation: 'landscape', width: w, height: h,
    format: 'image/svg+xml', is_vector: 1, has_alpha: 1, meta: JSON.stringify({ source: 'Yondr Brand Hub — 02 Logos + Approved Lockups' }), sha256: sha(buf), featured: sort === 1 ? 1 : 0, sort,
    created_by: BY, created_at: NOW, updated_by: BY, updated_at: NOW, published_by: BY, published_at: NOW,
  });
  insert('asset_versions', { id: `v${id}`, asset_id: id, version: 1, original_key: key, original_name: file, original_type: 'image/svg+xml', original_size: buf.length, preview_key: key, thumb_key: key, width: w, height: h, sha256: sha(buf), note: 'Official wordmark from the Yondr Brand Hub', created_by: BY, created_at: NOW });
  insert('asset_collections', { asset_id: id, collection_id: 'colwordmark', added_at: NOW });
  for (const t of ['logo', 'wordmark', 'yondr', variant.toLowerCase()]) insert('asset_tags', { asset_id: id, tag: t });
}

// ---------- fonts ----------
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
// Minimal ZIP writer (deflate), so the family ZIPs need no dependency.
function zip(entries) {
  const parts = []; const central = []; let offset = 0;
  const dosTime = ((new Date().getHours() << 11) | (new Date().getMinutes() << 5)) & 0xffff;
  const d = new Date(); const dosDate = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const comp = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt16LE(dosTime, 12); c.writeUInt16LE(dosDate, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(nameBuf.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

const FONTS = [
  {
    id: 'fntfraunces', title: 'Fraunces', slug: 'fraunces', pkg: '@fontsource/fraunces', fs: 'fraunces', ofl: 'OFL-Fraunces.txt',
    ttf: [['Fraunces[SOFT,WONK,opsz,wght].ttf', 'https://raw.githubusercontent.com/google/fonts/main/ofl/fraunces/Fraunces%5BSOFT,WONK,opsz,wght%5D.ttf'],
      ['Fraunces-Italic[SOFT,WONK,opsz,wght].ttf', 'https://raw.githubusercontent.com/google/fonts/main/ofl/fraunces/Fraunces-Italic%5BSOFT,WONK,opsz,wght%5D.ttf']],
    description: 'Yondr\'s display typeface: a serif used for headlines and large display text across Yondr\'s sites and portals.',
    use_when: 'Headlines and large display text\nFraunces 500 is the display weight used across Yondr\'s sites and portals\nPairing with Inter Tight for the text around it',
    dont_use: 'Body text and small interface text: use Inter Tight\nLong paragraphs',
    meta: { css_family: 'Fraunces', css_stack: '\'Fraunces\', Georgia, serif', display_weight: 500, google_css: 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500&display=swap', role: 'display' },
    tags: ['font', 'typeface', 'serif', 'display', 'headlines', 'fraunces'],
  },
  {
    id: 'fntintertight', title: 'Inter Tight', slug: 'inter-tight', pkg: '@fontsource/inter-tight', fs: 'inter-tight', ofl: 'OFL-InterTight.txt',
    ttf: [['InterTight[wght].ttf', 'https://raw.githubusercontent.com/google/fonts/main/ofl/intertight/InterTight%5Bwght%5D.ttf'],
      ['InterTight-Italic[wght].ttf', 'https://raw.githubusercontent.com/google/fonts/main/ofl/intertight/InterTight-Italic%5Bwght%5D.ttf']],
    description: 'Yondr\'s text typeface: a sans serif used for body text, labels and interfaces across Yondr\'s sites and portals.',
    use_when: 'Body text and interface text: Inter Tight 400\nLabels, buttons and emphasis: Inter Tight 600 and 700\nPairing with Fraunces headlines',
    dont_use: 'Headlines where the design calls for Fraunces (display)',
    meta: { css_family: 'Inter Tight', css_stack: '\'Inter Tight\', Arial, sans-serif', display_weight: 400, google_css: 'https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;600;700&display=swap', role: 'text' },
    tags: ['font', 'typeface', 'sans serif', 'text', 'body', 'inter tight'],
  },
];
const LICENCE = 'SIL Open Font License 1.1 (OFL). You may use these fonts freely, including commercially, in print, on the web and embedded in documents and apps; they may not be sold on their own. The full licence (OFL.txt) is in the download.';
for (const f of FONTS) {
  const pkg = npmPack(f.pkg);
  const dir = join(pkg, 'files');
  const woff2 = readdirSync(dir).filter((n) => new RegExp(`^${f.fs}-latin-(\\d{3})-(normal|italic)\\.woff2$`).test(n)).sort();
  if (!woff2.length) throw new Error(`no latin woff2 in ${f.pkg}`);
  const ttfs = f.ttf.map(([name, url]) => [name, fetchTo(url, join(CACHE, name))]);
  const ofl = readFileSync(join(ROOT, 'public/brand/fonts', f.ofl));
  const readme = Buffer.from(`${f.title}\n${'='.repeat(f.title.length)}\n\nFrom the Yondr Asset Library (assets.overyondrdev.com).\n\ndesktop/  Variable TTF files (every weight in one file). Install them on your computer for Word, PowerPoint, Keynote, Figma and other apps.\nweb/      WOFF2 files for websites, one per weight (Latin characters).\nOFL.txt   The licence: ${LICENCE}\n\nWeb sources: ${f.pkg} (npm, Fontsource). Desktop files: github.com/google/fonts.\n`, 'utf8');
  const entries = [['OFL.txt', ofl], ['README.txt', readme], ...ttfs.map(([name, p]) => [`desktop/${name}`, readFileSync(p)])];
  for (const n of woff2) {
    const [, w, style] = new RegExp(`-(\\d{3})-(normal|italic)\\.woff2$`).exec(n);
    entries.push([`web/${f.slug}-${w}${style === 'italic' ? '-italic' : ''}.woff2`, readFileSync(join(dir, n))]);
  }
  const zipBuf = zip(entries);
  const zipPath = join(OUT, `${f.title.replace(/\s+/g, '')}.zip`);
  writeFileSync(zipPath, zipBuf);
  const zipKey = `seed/fonts/${f.slug}/${f.title.replace(/\s+/g, '')}.zip`;
  objects.push([zipKey, zipPath, 'application/zip']);
  insert('assets', {
    id: f.id, type: 'font', title: f.title, description: f.description, status: 'published', family: null, variant: null, current_version_id: `v${f.id}`,
    use_when: f.use_when, dont_use: f.dont_use, best_on: '[]', colors: '[]', color_names: '', guidelines_url: '', credit: `${f.title} by its designers (OFL)`, rights_holder: 'The font authors (see OFL.txt)',
    allowed_uses: 'Free to use under the SIL Open Font License 1.1.', meta: JSON.stringify({ ...f.meta, licence: LICENCE }), format: 'application/zip', sha256: sha(zipBuf), featured: 1, sort: f.id === 'fntfraunces' ? 1 : 2,
    created_by: BY, created_at: NOW, updated_by: BY, updated_at: NOW, published_by: BY, published_at: NOW,
  });
  insert('asset_versions', { id: `v${f.id}`, asset_id: f.id, version: 1, original_key: zipKey, original_name: `${f.title.replace(/\s+/g, '')}.zip`, original_type: 'application/zip', original_size: zipBuf.length, sha256: sha(zipBuf), note: 'Desktop (variable TTF) and web (WOFF2) files with the OFL licence', created_by: BY, created_at: NOW });
  insert('asset_collections', { asset_id: f.id, collection_id: 'coltypefaces', added_at: NOW });
  for (const t of f.tags) insert('asset_tags', { asset_id: f.id, tag: t });
  let sort = 0;
  insert('asset_files', { id: `${f.id}zip`, asset_id: f.id, kind: 'zip', label: `${f.title} family (ZIP)`, key: zipKey, name: `${f.title.replace(/\s+/g, '')}.zip`, type: 'application/zip', size: zipBuf.length, meta: JSON.stringify({ contents: `${ttfs.length} desktop TTFs, ${woff2.length} web WOFF2s and the OFL licence` }), sort: sort++, created_by: BY, created_at: NOW });
  for (const [name, p] of ttfs) {
    const key = `seed/fonts/${f.slug}/${name}`;
    objects.push([key, p, 'font/ttf']);
    insert('asset_files', { id: `${f.id}ttf${sort}`, asset_id: f.id, kind: 'format', label: name.includes('Italic') ? 'Desktop: italic (variable TTF)' : 'Desktop: roman (variable TTF)', key, name, type: 'font/ttf', size: statSync(p).size, meta: '{}', sort: sort++, created_by: BY, created_at: NOW });
  }
  for (const n of woff2) {
    const [, w, style] = new RegExp(`-(\\d{3})-(normal|italic)\\.woff2$`).exec(n);
    const name = `${f.slug}-${w}${style === 'italic' ? '-italic' : ''}.woff2`;
    const key = `seed/fonts/${f.slug}/${name}`;
    objects.push([key, join(dir, n), 'font/woff2']);
    insert('asset_files', { id: `${f.id}w${w}${style === 'italic' ? 'i' : 'n'}`, asset_id: f.id, kind: 'font', label: `${f.title} ${w}${style === 'italic' ? ' italic' : ''}`, key, name, type: 'font/woff2', size: statSync(join(dir, n)).size, meta: JSON.stringify({ weight: Number(w), style }), sort: 100 + Number(w) + (style === 'italic' ? 1 : 0), created_by: BY, created_at: NOW });
  }
  const oflKey = `seed/fonts/${f.slug}/OFL.txt`;
  objects.push([oflKey, join(ROOT, 'public/brand/fonts', f.ofl), 'text/plain; charset=utf-8']);
  insert('asset_files', { id: `${f.id}ofl`, asset_id: f.id, kind: 'other', label: 'Licence (SIL OFL 1.1)', key: oflKey, name: 'OFL.txt', type: 'text/plain', size: ofl.length, meta: '{}', sort: 999, created_by: BY, created_at: NOW });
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
