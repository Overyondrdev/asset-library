#!/usr/bin/env node
// Builds the slide images of a deck version that was uploaded in the app (owner, 1 Jan 2027: version 6 of the
// education pitch deck, uploaded with "Upload a new version"). Unlike scripts/add-deck-version.mjs it adds NO version:
// it renders the version's own PDF (from R2) and attaches the pages to that version.
//
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/add-deck-pages.mjs --asset deckedupitch --version <id> --remote
//   Options: --staging | --local | --dry-run; --notes <json> ({ "<slide>": "notes" }, optional); --work <dir> (scratch).
//
// Needs pdftoppm (poppler) and Python with Pillow. Writes: R2, new objects only (the slides as WebP, a 640 px thumbnail);
// D1: `uploads`, `asset_files` kind page "Slide n" with `meta.version`, the version's preview/thumbnail/size (only while
// it has none), the asset's size when this version is current, and the audit ("asset.pages"). Insert-only otherwise;
// a rerun changes nothing. Never deletes anything.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const ASSET = opt('--asset');
const VID = opt('--version');
const NOTES = opt('--notes');
const STAGING = args.includes('--staging');
const LOCAL = args.includes('--local');
const REMOTE = args.includes('--remote') || STAGING || LOCAL;
const WHERE = LOCAL ? '--local' : '--remote';
const DRY = args.includes('--dry-run') || !REMOTE;
const NAME = STAGING ? 'yondr-asset-library-staging' : 'yondr-asset-library';
const ENV = STAGING ? ['--env', 'staging'] : [];
const WORK = opt('--work') || join(tmpdir(), `deck-pages-${VID}`);
const BY = 'system (pages)';
const NOW = new Date().toISOString();
if (!ASSET || !VID) { console.error('Give --asset <id> --version <version id>'); process.exit(1); }

const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const wr = (...a) => execFileSync('npx', ['wrangler', ...a], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 1 << 26 });
const select = (sql) => JSON.parse(wr('d1', 'execute', NAME, WHERE, ...ENV, '--json', '--command', sql))[0].results;
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const uploadId = (seed) => Array.from(createHash('sha256').update(`add-deck-pages|${seed}`).digest().subarray(0, 16), (b) => ALPHABET[b % ALPHABET.length]).join('');
const keyOf = (id, role, name) => `u/${id.slice(0, 2)}/${id}/${role}-${name}`;

const [v] = select(`SELECT v.id, v.version, v.original_key, v.original_type, v.thumb_key, a.type, a.current_version_id FROM asset_versions v JOIN assets a ON a.id = v.asset_id WHERE v.asset_id = ${q(ASSET)} AND v.id = ${q(VID)}`);
if (!v) { console.error(`${VID} is not a version of ${ASSET} in ${NAME}.`); process.exit(2); }
if (v.original_type !== 'application/pdf') { console.error(`${VID} is ${v.original_type}, not a PDF.`); process.exit(2); }
const [{ n: have }] = select(`SELECT COUNT(*) AS n FROM asset_files WHERE asset_id = ${q(ASSET)} AND kind = 'page' AND archived_at IS NULL AND json_extract(meta, '$.version') = ${q(VID)}`);
if (have) { console.log(`${VID} already has ${have} slides: nothing to do.`); process.exit(0); }

mkdirSync(join(WORK, 'slides'), { recursive: true });
const PDF = join(WORK, 'original.pdf');
if (!existsSync(PDF)) wr('r2', 'object', 'get', `${NAME}/${v.original_key}`, '--file', PDF, WHERE, ...ENV);
if (!readdirSync(join(WORK, 'slides')).length) {
  execFileSync('pdftoppm', ['-r', '144', '-jpeg', '-jpegopt', 'quality=92', PDF, join(WORK, 'slides', 'p')]);
  for (const f of readdirSync(join(WORK, 'slides'))) renameSync(join(WORK, 'slides', f), join(WORK, 'slides', `slide-${Number(f.split('-')[1].split('.')[0])}.jpg`));
}
const SLIDES = readdirSync(join(WORK, 'slides')).filter((f) => /^slide-\d+\.jpg$/.test(f)).length;
const notes = NOTES ? JSON.parse(readFileSync(NOTES, 'utf8')) : {};
const PY = `import sys, json
from PIL import Image
src, n = sys.argv[1], int(sys.argv[2])
res = []
for i in range(1, n + 1):
    im = Image.open(f"{src}/slide-{i}.jpg").convert("RGB")
    im.save(f"{src}/slide-{i}.webp", "WEBP", quality=88, method=6)
    res.append([im.width, im.height])
    if i == 1:
        t = im.copy(); t.thumbnail((640, 640), Image.LANCZOS); t.save(f"{src}/thumb.webp", "WEBP", quality=84, method=6)
print(json.dumps(res))`;
const dims = JSON.parse(execFileSync('python3', ['-I', '-c', PY, join(WORK, 'slides'), String(SLIDES)], { encoding: 'utf8' }));
const stem = `${ASSET}-v${v.version}`;
const file = (role, name, path) => ({ id: uploadId(`${VID}|${role}|${name}`), role, name, type: 'image/webp', path, size: readFileSync(path).length });
const thumb = file('thumb', `${stem}-thumb.webp`, join(WORK, 'slides', 'thumb.webp'));
const pages = Array.from({ length: SLIDES }, (_, i) => file(i ? 'file' : 'preview', `${stem}-slide-${i + 1}.webp`, join(WORK, 'slides', `slide-${i + 1}.webp`)));

const sql = [];
const insert = (table, row) => sql.push(`INSERT OR IGNORE INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`);
for (const u of [thumb, ...pages]) {
  u.key = keyOf(u.id, u.role, u.name);
  insert('uploads', { id: u.id, key: u.key, r2_upload_id: null, name: u.name, type: u.type, size: u.size, parts: '[]', status: 'used', created_by: BY, created_at: NOW, completed_at: NOW });
}
pages.forEach((u, i) => {
  const [w, h] = dims[i];
  const meta = { page: i + 1, width: w, height: h, version: VID, ...(notes[String(i + 1)] ? { notes: notes[String(i + 1)] } : {}) };
  insert('asset_files', { id: `${VID}p${i + 1}`, asset_id: ASSET, kind: 'page', label: `Slide ${i + 1}`, key: u.key, name: u.name, type: 'image/webp', size: u.size, meta: JSON.stringify(meta), sort: i + 1, created_by: BY, created_at: NOW });
});
const [width, height] = dims[0];
sql.push(`UPDATE asset_versions SET preview_key = ${q(pages[0].key)}, thumb_key = ${q(thumb.key)}, width = ${width}, height = ${height} WHERE id = ${q(VID)} AND thumb_key IS NULL;`);
sql.push(`UPDATE assets SET width = ${width}, height = ${height}, orientation = 'landscape' WHERE id = ${q(ASSET)} AND current_version_id = ${q(VID)};`);
sql.push(`INSERT INTO audit (at, actor, action, target, detail) VALUES (${q(NOW)}, ${q(BY)}, 'asset.pages', ${q(ASSET)}, ${q(JSON.stringify({ version: v.version, slides: SLIDES, notes: Object.keys(notes).length }))});`);
const sqlFile = join(WORK, 'pages.sql');
writeFileSync(sqlFile, `${sql.join('\n')}\n`);
console.log(`${VID} (version ${v.version}): ${SLIDES} slides · ${width}×${height} · notes on ${Object.keys(notes).length} · ${sql.length} statements → ${sqlFile}`);
if (DRY) { console.log('dry run: nothing written'); process.exit(0); }
for (const u of [thumb, ...pages]) { wr('r2', 'object', 'put', `${NAME}/${u.key}`, '--file', u.path, '--content-type', u.type, WHERE, ...ENV); process.stdout.write('.'); }
console.log(`\nR2: ${pages.length + 1} files`);
console.log(wr('d1', 'execute', NAME, WHERE, ...ENV, '--file', sqlFile, '--yes').split('\n').slice(-6).join('\n'));
console.log('done');
