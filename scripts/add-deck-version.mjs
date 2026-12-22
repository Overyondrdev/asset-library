#!/usr/bin/env node
// One-off (owner's request, 22 Dec 2026: "replace the EDU deck tk2 with this version. Include areas in the presentation
// that show the speaker notes"): adds the next version of a deck (default `deckedupitch`) from its slide images and their
// speaker notes, and makes it current. The asset stays as it is (a draft open for feedback, same title, tags and
// details); earlier versions and their comments stay (Versions in the review).
//
// The files are Yondr internal: NOT in this repository. Pass
//   --dir <folder>    slide-1.jpg … slide-N.jpg, 16:9 (the slides alone, without any notes strip under them)
//   --notes <json>    { "<slide number>": "notes text, \n between lines", … } (slides without notes are left out)
//   --pdf <file>      the deck as delivered (kept as the version's file; drafts never download)
//
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/add-deck-version.mjs --dir <slides> --notes <json> --pdf <pdf> --remote
//   node scripts/add-deck-version.mjs --dir <slides> --notes <json> --pdf <pdf> --dry-run | --local
//   Options: --asset <id> (default deckedupitch), --note <text> (the version note).
//
// What scripts/add-flyer-version.mjs writes, for a deck: R2, new objects only (u/<2>/<upload id>/<role>-<name>): the PDF,
// a 640 px thumbnail and each slide as WebP (slide 1 is the preview); D1: `uploads`, `asset_versions` (the next version),
// `asset_files` kind page "Slide n" with `meta.version` and `meta.notes` (the speaker notes the asset page shows under
// the viewer, README "Decks"), the audit ("asset.version"). Two guarded UPDATEs as Make current does: earlier page images
// without a version keep theirs, and the current-version pointer moves. Insert-only otherwise; a rerun changes nothing.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const DIR = opt('--dir');
const NOTES = opt('--notes');
const PDF = opt('--pdf');
const ASSET = opt('--asset') || 'deckedupitch';
const NOTE = opt('--note') || 'Version 3, December 2026, with speaker notes';
const STAGING = args.includes('--staging');
const LOCAL = args.includes('--local'); // the local dev copy (npm run dev)
const REMOTE = args.includes('--remote') || STAGING || LOCAL;
const WHERE = LOCAL ? '--local' : '--remote';
const DRY = args.includes('--dry-run') || !REMOTE;
const NAME = STAGING ? 'yondr-asset-library-staging' : 'yondr-asset-library';
const ENV = STAGING ? ['--env', 'staging'] : [];
const OUT = join(ROOT, '.seed', 'deck-version');
const BY = 'system (seed)';
const NOW = new Date().toISOString();
if (!DIR || !PDF) { console.error('Give --dir <slides> --pdf <pdf> [--notes <json>]'); process.exit(1); }
const SLIDES = readdirSync(DIR).filter((f) => /^slide-\d+\.jpg$/.test(f)).length;
for (let n = 1; n <= SLIDES; n++) if (!existsSync(join(DIR, `slide-${n}.jpg`))) { console.error(`Missing slide-${n}.jpg`); process.exit(1); }
const notes = NOTES ? JSON.parse(readFileSync(NOTES, 'utf8')) : {};
for (const k of Object.keys(notes)) if (!(+k >= 1 && +k <= SLIDES)) { console.error(`Notes for slide ${k}, but there are ${SLIDES} slides`); process.exit(1); }
mkdirSync(OUT, { recursive: true });

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const uploadId = (seed) => Array.from(createHash('sha256').update(`add-deck-version|${seed}`).digest().subarray(0, 16), (b) => ALPHABET[b % ALPHABET.length]).join('');
const keyOf = (id, role, name) => `u/${id.slice(0, 2)}/${id}/${role}-${name}`;
const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const wr = (...a) => execFileSync('npx', ['wrangler', ...a], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
const select = (sql) => (REMOTE ? JSON.parse(wr('d1', 'execute', NAME, WHERE, ...ENV, '--json', '--command', sql))[0].results : []);

// ---- What is there now (remote).
let current = `v${ASSET}v2`; let nextNo = 3;
if (REMOTE) {
  const [a] = select(`SELECT id, type, status, current_version_id FROM assets WHERE id = ${q(ASSET)}`);
  if (!a) { console.error(`${ASSET} is not in ${NAME}: nothing to do.`); process.exit(2); }
  if (a.type !== 'deck') { console.error(`${ASSET} is a ${a.type}, not a deck.`); process.exit(2); }
  const [m] = select(`SELECT COALESCE(MAX(version), 0) AS n FROM asset_versions WHERE asset_id = ${q(ASSET)}`);
  const done = select(`SELECT version FROM asset_versions WHERE asset_id = ${q(ASSET)} AND note = ${q(NOTE)} AND created_by = ${q(BY)}`);
  current = a.current_version_id;
  nextNo = done.length ? done[0].version : m.n + 1;
  if (done.length) { console.log(`${ASSET} already has "${NOTE}" (version ${nextNo}); a rerun adds nothing new.`); current = select(`SELECT id FROM asset_versions WHERE asset_id = ${q(ASSET)} AND version = ${nextNo - 1}`)[0].id; }
  console.log(`${ASSET}: ${a.status}, current ${a.current_version_id}, next version ${nextNo}`);
}
const VID = `v${ASSET}v${nextNo}`;

// ---- Images (Pillow): WebP slides and the thumbnail.
const PY = `import sys, json
from PIL import Image
src, out, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
res = []
for i in range(1, n + 1):
    im = Image.open(f"{src}/slide-{i}.jpg").convert("RGB")
    im.save(f"{out}/slide-{i}.webp", "WEBP", quality=88, method=6)
    res.append([im.width, im.height])
    if i == 1:
        t = im.copy(); t.thumbnail((640, 640), Image.LANCZOS); t.save(f"{out}/thumb.webp", "WEBP", quality=84, method=6)
print(json.dumps(res))`;
const dims = JSON.parse(execFileSync('python3', ['-I', '-c', PY, DIR, OUT, String(SLIDES)], { encoding: 'utf8' }));
const pdf = readFileSync(PDF);
const stem = 'yondr-education-pitch-deck-v3';
const file = (role, name, type, path) => ({ id: uploadId(`${VID}|${role}|${name}`), role, name, type, path, size: readFileSync(path).length });
const up = {
  original: file('original', basename(PDF).replace(/[^\w .()&+,-]/g, '_'), 'application/pdf', PDF),
  thumb: file('thumb', `${stem}-thumb.webp`, 'image/webp', join(OUT, 'thumb.webp')),
  preview: file('preview', `${stem}-slide-1.webp`, 'image/webp', join(OUT, 'slide-1.webp')),
};
for (let n = 2; n <= SLIDES; n++) up[`s${n}`] = file('file', `${stem}-slide-${n}.webp`, 'image/webp', join(OUT, `slide-${n}.webp`));

const sql = [];
const insert = (table, row) => sql.push(`INSERT OR IGNORE INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`);
const objects = [];
for (const u of Object.values(up)) {
  u.key = keyOf(u.id, u.role, u.name);
  objects.push([u.key, u.path, u.type]);
  insert('uploads', { id: u.id, key: u.key, r2_upload_id: null, name: u.name, type: u.type, size: u.size, parts: '[]', status: 'used', created_by: BY, created_at: NOW, completed_at: NOW });
}
const [width, height] = dims[0];
sql.push(`UPDATE asset_files SET meta = json_set(meta, '$.version', ${q(current)}) WHERE asset_id = ${q(ASSET)} AND kind = 'page' AND json_extract(meta, '$.version') IS NULL AND NOT EXISTS (SELECT 1 FROM asset_versions WHERE id = ${q(VID)});`);
insert('asset_versions', {
  id: VID, asset_id: ASSET, version: nextNo, original_key: up.original.key, original_name: up.original.name, original_type: 'application/pdf',
  original_size: pdf.length, preview_key: up.preview.key, thumb_key: up.thumb.key, width, height, sha256: sha(pdf),
  note: NOTE, created_by: BY, created_at: NOW,
});
for (let n = 1; n <= SLIDES; n++) {
  const u = n === 1 ? up.preview : up[`s${n}`];
  const [w, h] = dims[n - 1];
  const meta = { page: n, width: w, height: h, version: VID, ...(notes[String(n)] ? { notes: notes[String(n)] } : {}) };
  insert('asset_files', { id: `${ASSET}v${nextNo}p${n}`, asset_id: ASSET, kind: 'page', label: `Slide ${n}`, key: u.key, name: u.name, type: 'image/webp', size: u.size, meta: JSON.stringify(meta), sort: n, created_by: BY, created_at: NOW });
}
sql.push(`UPDATE assets SET current_version_id = ${q(VID)}, width = ${width}, height = ${height}, format = 'application/pdf', orientation = 'landscape', sha256 = ${q(sha(pdf))}, is_vector = 0, updated_by = ${q(BY)}, updated_at = ${q(NOW)} WHERE id = ${q(ASSET)} AND current_version_id = ${q(current)} AND ${q(current)} != ${q(VID)};`);
sql.push(`INSERT INTO audit (at, actor, action, target, detail) SELECT ${q(NOW)}, ${q(BY)}, 'asset.version', ${q(ASSET)}, ${q(JSON.stringify({ version: nextNo, name: up.original.name, note: 'new version with speaker notes, for review' }))} WHERE NOT EXISTS (SELECT 1 FROM audit WHERE action = 'asset.version' AND target = ${q(ASSET)} AND detail LIKE ${q(`{"version":${nextNo},%`)});`);

const sqlFile = join(OUT, `add-deck-version${STAGING ? '-staging' : ''}.sql`);
writeFileSync(sqlFile, `${sql.join('\n')}\n`);
console.log(`${VID}: ${SLIDES} slides · ${width}×${height} · notes on ${Object.keys(notes).length} · ${(pdf.length / 1048576).toFixed(2)} MB · ${sql.length} statements, ${objects.length} files → ${sqlFile}`);
if (DRY) { console.log('dry run: nothing written'); process.exit(0); }

const have = new Set(select(`SELECT key FROM uploads WHERE id IN (${Object.values(up).map((u) => q(u.id)).join(', ')})`).map((r) => r.key));
for (const [key, p, type] of objects) {
  if (have.has(key)) { process.stdout.write('='); continue; }
  wr('r2', 'object', 'put', `${NAME}/${key}`, '--file', p, '--content-type', type, WHERE, ...ENV);
  process.stdout.write('.');
}
console.log(`\nR2: ${objects.length - have.size} new files in ${NAME}`);
console.log(wr('d1', 'execute', NAME, WHERE, ...ENV, '--file', sqlFile, '--yes').split('\n').slice(-6).join('\n'));
console.log('done');
