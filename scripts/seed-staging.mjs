#!/usr/bin/env node
// Fill the STAGING Asset Library (https://staging-assets.overyondrdev.com) with its sample library: EMPTIES staging
// first, then loads the seed's collections, wordmarks and typefaces (scripts/seed-data.mjs; the files come from this
// repository's public/brand) and a few small generated sample photos, one in review and one whose rights end in 7 days.
// Never production files; fictional people only (src/test-people.js).
//
//   STAGING_TEST_SESSION_KEY=... npm run seed:staging        (in a Claude cloud session: NODE_USE_ENV_PROXY=1 too)
//
// It needs a staging CI key (README "Staging") and refuses any host but a staging one, so it can never touch the live
// library. The end-to-end tests (e2e/global-setup.mjs) use the same functions.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { TEST_PEOPLE } from '../src/test-people.js';
import { SEEDED_GUIDELINES } from '../src/guidelines-seed.js';
import { collectionRows, FONTS, fontRows, LOGO, logoRows, RIGHTS, sha, woffName, zip, zipKeyOf, zipReadme } from './seed-data.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const BASE = (process.env.STAGING_URL || 'https://staging-assets.overyondrdev.com').replace(/\/+$/, '');
const COLIN = TEST_PEOPLE.contributor.email;

// The sample assets (generated gradients in the brand colours; fictional, no people). [id, title, w, h, from, to, extra]
// `extra.verticals` spreads them over the three verticals (none = universal); `extra.type` other than photo makes a
// deck, flyer or social post (decks and flyers get a one-page generated PDF as their original).
const addDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
export const PHOTOS = [
  ['smpfield', 'Sample photo: Lichen field', 1600, 1000, [218, 255, 107], [28, 48, 11], { tags: ['sample', 'green', 'landscape'], verticals: ['education'] }],
  ['smpmeadow', 'Sample photo: Off-White meadow', 1000, 1400, [244, 249, 209], [79, 107, 53], { tags: ['sample', 'light', 'portrait'] }],
  ['smpexpiring', 'Sample photo: Rights end soon', 1400, 900, [157, 174, 126], [30, 30, 30], { tags: ['sample', 'expiring'], rights_expires: addDays(7), verticals: ['commercial'] }],
  ['smpreview', 'Sample photo: Waiting for review', 1200, 800, [231, 236, 223], [28, 48, 11], { tags: ['sample', 'review'], status: 'review', verticals: ['education'] }],
  ['smpstage', 'Sample photo: Stage lights', 1600, 900, [30, 30, 30], [218, 255, 107], { tags: ['sample', 'stage', 'concert'], verticals: ['entertainment'] }],
  ['smpoffice', 'Sample photo: Quiet office', 1500, 1000, [250, 251, 247], [157, 174, 126], { tags: ['sample', 'office'], verticals: ['commercial'] }],
  ['smpdeckedu', 'Sample deck: School introduction', 1600, 900, [28, 48, 11], [244, 249, 209], { type: 'deck', tags: ['sample', 'deck', 'schools'], verticals: ['education'] }],
  ['smpdeckent', 'Sample deck: Venue partners', 1600, 900, [42, 66, 22], [218, 255, 107], { type: 'deck', tags: ['sample', 'deck', 'venues'], verticals: ['entertainment'] }],
  ['smpdeckcom', 'Sample deck: Workplace pilot', 1600, 900, [79, 107, 53], [250, 251, 247], { type: 'deck', tags: ['sample', 'deck', 'workplace'], verticals: ['commercial'] }],
  ['smpflyeredu', 'Sample flyer: Parent evening', 900, 1270, [244, 249, 209], [28, 48, 11], { type: 'flyer', tags: ['sample', 'flyer'], verticals: ['education'] }],
  ['smpflyercom', 'Sample flyer: Phone-free meetings', 900, 1270, [218, 255, 107], [42, 66, 22], { type: 'flyer', tags: ['sample', 'flyer'], verticals: ['commercial'] }],
  ['smpsocialent', 'Sample social post: Tour announcement', 1080, 1080, [28, 48, 11], [218, 255, 107], { type: 'social', tags: ['sample', 'social', 'square'], verticals: ['entertainment'] }],
  ['smpsocialedu', 'Sample social post: Back to school', 1080, 1350, [250, 251, 247], [79, 107, 53], { type: 'social', tags: ['sample', 'social'], verticals: ['education'] }],
  // A draft open for feedback (README "Drafts open for feedback"): every viewer sees it, nobody but admins downloads it.
  ['smpflyerdraft', 'Sample flyer: Draft for feedback', 900, 1165, [218, 255, 107], [28, 48, 11], { type: 'flyer', tags: ['sample', 'flyer', 'draft'], verticals: ['education'], status: 'draft', feedback_open: 1, pages: 2 }],
  // Three design options in one curated collection: its page shows the compare view (README "Compare view"). Large
  // pages (1,236 × 1,600) so the e2e test can check the previews are sharp. Commercial, so Education's counts stay.
  ...[1, 2, 3].map((n) => [`smpopt${n}`, `Sample flyer: design option ${n}`, 1236, 1600, [[244, 249, 209], [218, 255, 107], [157, 174, 126]][n - 1], [28, 48, 11], { type: 'flyer', tags: ['sample', 'flyer', 'option'], verticals: ['commercial'], status: 'draft', feedback_open: 1, pages: 2, collection: 'colsmpoptions', sort: n }]),
];

/** A one-page PDF with a title (for the sample decks and flyers), made without dependencies. */
export function samplePdf(title) {
  const text = String(title).replace(/[()\\]/g, '');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const stream = `BT /F1 28 Tf 60 520 Td (${text}) Tj ET BT /F1 14 Tf 60 490 Td (A generated sample for the staging Asset Library. Not a real asset.) Tj ET`;
  objs[3] = `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`;
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A PNG (RGB, 8-bit) with a diagonal gradient, made without dependencies. */
export function gradientPng(w, h, from, to) {
  const row = 1 + w * 3;
  const raw = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    raw[y * row] = 0;
    for (let x = 0; x < w; x++) {
      const t = (x / w + y / h) / 2;
      for (let c = 0; c < 3; c++) raw[y * row + 1 + x * 3 + c] = Math.round(from[c] + (to[c] - from[c]) * t);
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// The wordmarks in this repository (public/brand) are the official Dark Green, Lichen and Off-White files; staging makes
// the other three colourways by recolouring the Dark Green one.
function logoFile(file) {
  const brand = join(ROOT, 'public/brand');
  const recolour = { 'yondr-off-black.svg': '#1e1e1e', 'yondr-black.svg': '#000000', 'yondr-white.svg': '#ffffff' }[file];
  if (!recolour) return readFileSync(join(brand, file));
  return Buffer.from(readFileSync(join(brand, 'yondr-dark-green.svg'), 'utf8').replace(/#1c300b/gi, recolour), 'utf8');
}

/** The sample library: { data: { <table>: [rows] }, blobs: [{ key, type, bytes }] }. */
export function buildFixture() {
  const NOW = new Date().toISOString();
  const data = {};
  const blobs = [];
  const add = (rows) => { for (const [table, row] of rows) (data[table] || (data[table] = [])).push(row); };
  add(collectionRows(NOW));
  add([['collections', { id: 'colsamples', slug: 'staging-samples', name: 'Staging samples', description: 'Generated sample photos for trying the library on staging. Not real assets.', type_hint: 'photo', featured: 1, folder_match: '[]', rights_default: RIGHTS, people_note_default: '', minors_default: 0, sort: 5, created_by: 'staging-seed', created_at: NOW, updated_at: NOW }]]);
  add([['collections', { id: 'colsmpoptions', slug: 'sample-flyer-options', name: 'Sample flyer: design options', description: 'Three generated flyer options shared as drafts for feedback (staging only).', type_hint: 'flyer', featured: 0, folder_match: '[]', rights_default: '', people_note_default: '', minors_default: 0, sort: 6, created_by: 'staging-seed', created_at: NOW, updated_at: NOW }]]);
  for (const entry of LOGO) {
    const bytes = logoFile(entry[1]);
    const { rows, key } = logoRows(entry, bytes, NOW);
    blobs.push({ key, type: 'image/svg+xml', bytes });
    add(rows);
  }
  // Typefaces: the web WOFF2s in public/brand/fonts and the OFL texts (no desktop TTFs on staging, to keep it small).
  for (const f of FONTS) {
    const fontsDir = join(ROOT, 'public/brand/fonts');
    const woff2 = [400, 500, 600, 700].map((w) => ({ w: String(w), style: 'normal', path: join(fontsDir, `${f.slug}-latin-${w}-normal.woff2`) }))
      .filter((x) => { try { readFileSync(x.path); return true; } catch { return false; } });
    const ofl = readFileSync(join(fontsDir, f.ofl));
    const entries = [['OFL.txt', ofl], ['README.txt', zipReadme(f)], ...woff2.map((x) => [`web/${woffName(f, x.w, x.style)}`, readFileSync(x.path)])];
    const zipBuf = zip(entries);
    blobs.push({ key: zipKeyOf(f), type: 'application/zip', bytes: zipBuf });
    for (const x of woff2) blobs.push({ key: `seed/fonts/${f.slug}/${woffName(f, x.w, x.style)}`, type: 'font/woff2', bytes: readFileSync(x.path) });
    blobs.push({ key: `seed/fonts/${f.slug}/OFL.txt`, type: 'text/plain; charset=utf-8', bytes: ofl });
    add(fontRows(f, { zipBuf, ttfs: [], woff2: woff2.map((x) => [x.w, x.style, readFileSync(x.path).length]), oflSize: ofl.length }, NOW));
  }
  for (const [id, title, w, h, from, to, extra] of PHOTOS) {
    const type = extra.type || 'photo';
    const pdf = type === 'deck' || type === 'flyer';
    const image = gradientPng(w, h, from, to);
    const bytes = pdf ? samplePdf(title) : image;
    const tw = 640; const th = Math.round((h * tw) / w);
    const thumb = gradientPng(tw, th, from, to);
    const key = `sample/photos/${id}.${pdf ? 'pdf' : 'png'}`; const thumbKey = `sample/photos/${id}-thumb.png`;
    const previewKey = pdf ? `sample/photos/${id}-preview.png` : key;
    blobs.push({ key, type: pdf ? 'application/pdf' : 'image/png', bytes }, { key: thumbKey, type: 'image/png', bytes: thumb });
    if (pdf) blobs.push({ key: previewKey, type: 'image/png', bytes: image });
    const status = extra.status || 'published';
    // Page images (kind 'page'), shown on the asset page: page 1 is the preview, the others are generated too.
    for (let n = 1; n <= (extra.pages || 0); n++) {
      const pageKey = n === 1 ? previewKey : `sample/photos/${id}-page-${n}.png`;
      if (n > 1) blobs.push({ key: pageKey, type: 'image/png', bytes: gradientPng(w, h, to, from) });
      add([['asset_files', { id: `${id}p${n}`, asset_id: id, kind: 'page', label: `Page ${n}`, key: pageKey, name: `${id}-page-${n}.png`, type: 'image/png', size: n === 1 ? image.length : 0, meta: JSON.stringify({ page: n, width: w, height: h }), sort: n, created_by: 'staging-seed', created_at: NOW }]]);
    }
    add([
      ['assets', {
        id, type, title, description: `A generated sample ${type === 'photo' ? 'image' : type === 'social' ? 'social post' : type} for the staging library (not a real asset).`, status, current_version_id: `v${id}`,
        verticals: extra.verticals ? JSON.stringify(extra.verticals) : null,
        use_when: 'Trying the library on staging', dont_use: 'Anything real: this is a generated sample', best_on: '[]', colors: '[]', color_names: '',
        credit: 'Staging sample (generated)', rights_holder: 'Yondr', allowed_uses: RIGHTS, rights_expires: extra.rights_expires || null,
        feedback_open: extra.feedback_open || null,
        sort: extra.sort || 0,
        orientation: w === h ? 'square' : w > h ? 'landscape' : 'portrait', width: w, height: h, format: pdf ? 'application/pdf' : 'image/png', is_vector: 0, has_alpha: 0, meta: '{}', sha256: sha(bytes),
        created_by: COLIN, created_at: NOW, updated_by: COLIN, updated_at: NOW,
        ...(status === 'published' ? { published_by: TEST_PEOPLE.admin.email, published_at: NOW } : status === 'review' ? { submitted_at: NOW } : {}),
      }],
      ['asset_versions', { id: `v${id}`, asset_id: id, version: 1, original_key: key, original_name: `${id}.${pdf ? 'pdf' : 'png'}`, original_type: pdf ? 'application/pdf' : 'image/png', original_size: bytes.length, preview_key: previewKey, thumb_key: thumbKey, width: w, height: h, sha256: sha(bytes), note: 'Generated sample', created_by: COLIN, created_at: NOW }],
      ['asset_collections', { asset_id: id, collection_id: 'colsamples', added_at: NOW }],
      ...(extra.collection ? [['asset_collections', { asset_id: id, collection_id: extra.collection, added_at: NOW }]] : []),
      ...extra.tags.map((t) => ['asset_tags', { asset_id: id, tag: t }]),
    ]);
  }
  // The brand guidelines the live library starts with (src/guidelines-seed.js), so the modal shows the same content.
  add(SEEDED_GUIDELINES.map((g) => ['guidelines', { id: g.id, scope: g.scope, scope_key: g.scope_key, title: g.title, body: g.body, links: JSON.stringify(g.links || []), images: '[]', source: g.source || '', sort: g.sort || 0, created_by: 'staging-seed', created_at: NOW, updated_by: 'staging-seed', updated_at: NOW }]));
  // An approved alternate file on one wordmark (a generated sample PDF), so the download panel shows such a choice.
  const altPdf = samplePdf('Yondr wordmark: Dark Green (sample PDF)');
  blobs.push({ key: 'sample/files/yondr-dark-green.pdf', type: 'application/pdf', bytes: altPdf });
  add([['asset_files', { id: 'wmdarkgreenpdf', asset_id: 'wmdarkgreen', kind: 'format', label: 'PDF (print)', key: 'sample/files/yondr-dark-green.pdf', name: 'yondr-dark-green.pdf', type: 'application/pdf', size: altPdf.length, meta: '{}', sort: 1, created_by: 'staging-seed', created_at: NOW }]]);
  return { data, blobs };
}

function guard(key) {
  if (!/^https:\/\/staging-[\w-]+\.overyondrdev\.com$/.test(BASE)) throw new Error(`seed: ${BASE} is not a staging host`);
  if (!key) throw new Error('seed: set STAGING_TEST_SESSION_KEY (a staging CI key; README "Staging")');
}
async function post(path, key, body) {
  guard(key);
  const res = await fetch(BASE + path, { method: 'POST', headers: { 'x-staging-key': key }, body });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

/** POST /__staging/reset: empty staging and give the test people their roles. */
export const resetStaging = (key = process.env.STAGING_TEST_SESSION_KEY) => post('/__staging/reset', key);
/** POST /__staging/run-daily: run the daily jobs (rights-expiry reminders) now. */
export const runDaily = (key = process.env.STAGING_TEST_SESSION_KEY) => post('/__staging/run-daily', key);

/** POST /__staging/fixture: load the sample library. */
export async function loadFixture(key = process.env.STAGING_TEST_SESSION_KEY) {
  const { data, blobs } = buildFixture();
  const form = new FormData();
  form.append('data', JSON.stringify(data));
  for (const b of blobs) form.append(b.key, new Blob([b.bytes], { type: b.type }), b.key.split('/').pop());
  return post('/__staging/fixture', key, form);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log('reset:', JSON.stringify(await resetStaging()));
    console.log('sample library:', JSON.stringify(await loadFixture()));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
