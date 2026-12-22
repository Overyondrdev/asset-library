#!/usr/bin/env node
// One-off (owner's request, 8 Dec 2026: "load this flyer into the asset library for feedback. It's version Option 1
// Version 2 as a draft"): adds a new PDF as the next version of an existing flyer (default `usedufly1`, "US Education
// flyer: option 1 (new design)"), with its own page images, and makes it current. The asset stays as it is: a draft
// open for feedback, same title, verticals, tags and collection; its feedback stays on the earlier version.
//
// The PDF is a Yondr internal design file: it is NOT in this repository. Pass its path (and the name it was uploaded
// under, if it should keep that name).
//
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/add-flyer-version.mjs --file <pdf> [--name <name.pdf>] --remote
//   node scripts/add-flyer-version.mjs --file <pdf> --dry-run          (renders and writes the SQL only)
//   Options: --asset <id> (default usedufly1), --note <text> (default "Option 1, version 2"), --label Slide (a deck's
//   pages are labelled "Slide 1" …; default "Page").
//
// It writes what Manage asset → Upload a new version writes (src/assets.js newVersion), plus page images, with the
// seed's identity ("system (seed)", as scripts/add-flyer-options.mjs):
//   - R2, new objects only, under the upload key scheme u/<2>/<upload id>/<role>-<name> (src/uploads.js): the original
//     PDF, a 640 px thumbnail, a 2,048 px preview (= page 1) and an image of every further page (WebP, rendered here
//     with pdftoppm and Pillow; no Cloudflare Images);
//   - D1: `uploads` (status used), `asset_versions` (the next version number), `asset_files` (kind page, each with
//     `meta.version` = the new version: README "Page images per version"), the audit ("asset.version").
// Two UPDATEs, both guarded so they apply once:
//   - the asset's existing page images that name no version get `meta.version` = the version that was current
//     (json_set: every other key kept), so they stay with that version;
//   - the current-version pointer, exactly as Make current does (src/assets.js restoreVersion: current_version_id,
//     width, height, format, orientation, sha256, is_vector, updated_by, updated_at).
// Nothing else is changed, and nothing is deleted or overwritten. A second run changes nothing (fixed ids,
// INSERT OR IGNORE, guarded UPDATEs; R2 objects whose upload row exists are not uploaded again).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const FILE = opt('--file');
const ASSET = opt('--asset') || 'usedufly1';
const NOTE = opt('--note') || 'Option 1, version 2';
const LABEL = opt('--label') || 'Page'; // what each page image is called: "Slide" for a deck (README "Decks")
const STAGING = args.includes('--staging');
const REMOTE = args.includes('--remote') || STAGING;
const DRY = args.includes('--dry-run') || !REMOTE;
const NAME = STAGING ? 'yondr-asset-library-staging' : 'yondr-asset-library';
const ENV = STAGING ? ['--env', 'staging'] : [];
const OUT = join(ROOT, '.seed', 'flyer-version');
const BY = 'system (seed)';
const NOW = new Date().toISOString();
if (!FILE) { console.error('Give --file <the new version\'s PDF>'); process.exit(1); }
const ORIGINAL_NAME = (opt('--name') || basename(FILE)).replace(/[^\w .()&+,-]/g, '_');
mkdirSync(OUT, { recursive: true });

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const uploadId = (seed) => Array.from(createHash('sha256').update(`add-flyer-version|${seed}`).digest().subarray(0, 16), (b) => ALPHABET[b % ALPHABET.length]).join('');
const keyOf = (id, role, name) => `u/${id.slice(0, 2)}/${id}/${role}-${name}`;
const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

const wr = (...a) => execFileSync('npx', ['wrangler', ...a], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
const select = (sql) => {
  if (!REMOTE) return [];
  const out = JSON.parse(wr('d1', 'execute', NAME, '--remote', ...ENV, '--json', '--command', sql));
  return out[0].results;
};

/** Render page `page` of a PDF to WebP, longest side `max` (like the upload page's encode()). → { path, width, height, size } */
function renderPage(pdf, page, max, quality, out) {
  const base = join(OUT, `${out}-${page}-${max}`);
  execFileSync('pdftoppm', ['-png', '-r', '300', '-f', String(page), '-l', String(page), '-singlefile', '-scale-to', String(max), pdf, base]);
  const webp = `${base}.webp`;
  const dims = execFileSync('python3', ['-I', '-c', 'import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert("RGB")\nim.save(sys.argv[2],"WEBP",quality=int(sys.argv[3]),method=6)\nprint(im.width,im.height)', `${base}.png`, webp, String(quality)], { encoding: 'utf8' }).trim().split(' ').map(Number);
  return { path: webp, width: dims[0], height: dims[1], size: readFileSync(webp).length };
}

// ---- What is there now (remote): the asset, its versions and page images.
let current = `v${ASSET}`; let nextNo = 2;
if (REMOTE) {
  const [a] = select(`SELECT id, status, feedback_open, current_version_id FROM assets WHERE id = ${q(ASSET)}`);
  if (!a) { console.error(`${ASSET} is not in ${NAME}: nothing to do.`); process.exit(2); }
  const [m] = select(`SELECT COALESCE(MAX(version), 0) AS n FROM asset_versions WHERE asset_id = ${q(ASSET)}`);
  const done = select(`SELECT id, version FROM asset_versions WHERE asset_id = ${q(ASSET)} AND note = ${q(NOTE)} AND created_by = ${q(BY)}`);
  current = a.current_version_id;
  nextNo = done.length ? done[0].version : m.n + 1;
  if (done.length) { console.log(`${ASSET} already has "${NOTE}" (version ${nextNo}); rerun is a no-op for new rows.`); current = select(`SELECT id FROM asset_versions WHERE asset_id = ${q(ASSET)} AND version = ${nextNo - 1}`)[0].id; }
  console.log(`${ASSET}: ${a.status}, feedback_open ${a.feedback_open}, current ${a.current_version_id}, next version ${nextNo}`);
}
const VID = `v${ASSET}v${nextNo}`;

const pdf = readFileSync(FILE);
const pages = Number((execFileSync('pdfinfo', [FILE], { encoding: 'utf8' }).match(/^Pages:\s+(\d+)/m) || [])[1] || 1);
const thumb = renderPage(FILE, 1, 640, 84, VID);
const previews = Array.from({ length: pages }, (_, i) => renderPage(FILE, i + 1, 2048, 86, VID));
const stem = ORIGINAL_NAME.replace(/\.pdf$/i, '');
const up = {
  original: { id: uploadId(`${VID}|original`), name: ORIGINAL_NAME, type: 'application/pdf', size: pdf.length, path: FILE },
  thumb: { id: uploadId(`${VID}|thumb`), name: `${stem}-thumb.webp`, type: 'image/webp', size: thumb.size, path: thumb.path },
  preview: { id: uploadId(`${VID}|preview`), name: `${stem}-preview.webp`, type: 'image/webp', size: previews[0].size, path: previews[0].path },
};
previews.slice(1).forEach((p, i) => { up[`page${i + 2}`] = { id: uploadId(`${VID}|page${i + 2}`), name: `${stem}-page-${i + 2}.webp`, type: 'image/webp', size: p.size, path: p.path, role: 'file' }; });

const sql = [];
const insert = (table, row) => sql.push(`INSERT OR IGNORE INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`);
const objects = [];
for (const [role, u] of Object.entries(up)) {
  u.key = keyOf(u.id, u.role || role, u.name);
  objects.push([u.key, u.path, u.type]);
  insert('uploads', { id: u.id, key: u.key, r2_upload_id: null, name: u.name, type: u.type, size: u.size, parts: '[]', status: 'used', created_by: BY, created_at: NOW, completed_at: NOW });
}
const { width, height } = previews[0];
const orientation = height > width ? 'portrait' : width > height ? 'landscape' : 'square';
// 1. The earlier pages keep their version (before the pointer moves): only pages that name none, once.
sql.push(`UPDATE asset_files SET meta = json_set(meta, '$.version', ${q(current)}) WHERE asset_id = ${q(ASSET)} AND kind = 'page' AND json_extract(meta, '$.version') IS NULL AND NOT EXISTS (SELECT 1 FROM asset_versions WHERE id = ${q(VID)});`);
// 2. The new version, its pages.
insert('asset_versions', {
  id: VID, asset_id: ASSET, version: nextNo, original_key: up.original.key, original_name: up.original.name, original_type: 'application/pdf',
  original_size: pdf.length, preview_key: up.preview.key, thumb_key: up.thumb.key, width, height, sha256: sha(pdf),
  note: NOTE, created_by: BY, created_at: NOW,
});
previews.forEach((p, i) => {
  const u = i === 0 ? up.preview : up[`page${i + 1}`];
  insert('asset_files', { id: `${ASSET}v${nextNo}p${i + 1}`, asset_id: ASSET, kind: 'page', label: `${LABEL} ${i + 1}`, key: u.key, name: u.name, type: 'image/webp', size: u.size, meta: JSON.stringify({ page: i + 1, width: p.width, height: p.height, version: VID }), sort: i + 1, created_by: BY, created_at: NOW });
});
// 3. Make it current, as restoreVersion does; only while the version it replaces is still current.
sql.push(`UPDATE assets SET current_version_id = ${q(VID)}, width = ${width}, height = ${height}, format = 'application/pdf', orientation = ${q(orientation)}, sha256 = ${q(sha(pdf))}, is_vector = 0, updated_by = ${q(BY)}, updated_at = ${q(NOW)} WHERE id = ${q(ASSET)} AND current_version_id = ${q(current)} AND ${q(current)} != ${q(VID)};`);
// 4. The audit, once (what newVersion writes, plus the note).
sql.push(`INSERT INTO audit (at, actor, action, target, detail) SELECT ${q(NOW)}, ${q(BY)}, 'asset.version', ${q(ASSET)}, ${q(JSON.stringify({ version: nextNo, name: ORIGINAL_NAME, note: 'new version added for review' }))} WHERE NOT EXISTS (SELECT 1 FROM audit WHERE action = 'asset.version' AND target = ${q(ASSET)} AND detail LIKE ${q(`{"version":${nextNo},%`)});`);

const file = join(OUT, `add-flyer-version${STAGING ? '-staging' : ''}.sql`);
writeFileSync(file, `${sql.join('\n')}\n`);
console.log(`${VID}: ${pages} pages · preview ${width}×${height} · ${(pdf.length / 1048576).toFixed(2)} MB · ${sql.length} statements, ${objects.length} files → ${file}`);
if (DRY) { console.log('dry run: nothing written'); process.exit(0); }

const have = new Set(select(`SELECT key FROM uploads WHERE id IN (${Object.values(up).map((u) => q(u.id)).join(', ')})`).map((r) => r.key));
for (const [key, p, type] of objects) {
  if (have.has(key)) { process.stdout.write('='); continue; } // already stored by an earlier run: never overwrite
  wr('r2', 'object', 'put', `${NAME}/${key}`, '--file', p, '--content-type', type, '--remote', ...ENV);
  process.stdout.write('.');
}
console.log(`\nR2: ${objects.length - have.size} new files in ${NAME}`);
console.log(wr('d1', 'execute', NAME, '--remote', ...ENV, '--file', file, '--yes').split('\n').slice(-6).join('\n'));
console.log('done');
