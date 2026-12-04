#!/usr/bin/env node
// One-off (owner's request, 4 Dec 2026): adds the three "US Education flyer (new design)" options to the library as
// **drafts open for feedback** (README "Drafts open for feedback"), so staff can comment on them with the Feedback
// button, grouped in the curated collection "US Education flyer: new design options".
//
// The PDFs are Yondr internal design files: they are NOT in this repository. Pass the folder that holds them.
//
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/add-flyer-options.mjs --dir <folder> --remote    (live)
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/add-flyer-options.mjs --dir <folder> --staging   (staging)
//   node scripts/add-flyer-options.mjs --dir <folder> --dry-run                                                   (SQL only)
//
// It writes what an upload in the app writes, with the seed's identity ("system (seed)", as scripts/seed.mjs):
//   - R2: the original PDF, a 640 px thumbnail and a 2,048 px preview (WebP, as the upload page makes them in the
//     browser), and an image of page 2, under the upload key scheme u/<2>/<upload id>/<role>-<name> (src/uploads.js);
//   - D1: `uploads` (status used), `assets` (type flyer, vertical Education, status draft, feedback_open 1),
//     `asset_versions` (v1), `asset_files` (kind page: Page 1 = the preview, Page 2), tags, the collection and its
//     links, and the audit ("asset.create": added as a draft for review; "asset.feedback_open").
// Insert-only: INSERT OR IGNORE with fixed ids, so a second run changes nothing; it never updates or deletes a row or
// an object. No Cloudflare Images: the page images are rendered here with pdftoppm (poppler) and Pillow.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const DIR = opt('--dir');
const STAGING = args.includes('--staging');
const REMOTE = args.includes('--remote') || STAGING;
const DRY = args.includes('--dry-run') || !REMOTE;
const NAME = STAGING ? 'yondr-asset-library-staging' : 'yondr-asset-library';
const ENV = STAGING ? ['--env', 'staging'] : [];
const OUT = join(ROOT, '.seed', 'flyers');
const BY = 'system (seed)';
const NOW = new Date().toISOString();
if (!DIR) { console.error('Give --dir <folder with Vertical_Flyer_US_EDU_Var01.pdf … Var03.pdf>'); process.exit(1); }
mkdirSync(OUT, { recursive: true });

const COLLECTION = {
  id: 'coledunewflyer', slug: 'us-education-flyer-new-design-options', name: 'US Education flyer: new design options',
  description: 'Three design options for the new US Education vertical flyer, shared as drafts for feedback.',
};
const DESCRIPTION = 'Vertical flyer for US schools. Design option for review; share your comments with the feedback button.';
const FLYERS = [1, 2, 3].map((n) => ({ id: `usedufly${n}`, n, file: `Vertical_Flyer_US_EDU_Var0${n}.pdf`, title: `US Education flyer: option ${n} (new design)` }));
const TAGS = ['flyer', 'education', 'us', 'new design', 'design option'];

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
// Upload ids like src/uploads.js (16 characters of its alphabet), fixed per asset and role so reruns match.
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const uploadId = (seed) => Array.from(createHash('sha256').update(`add-flyer-options|${seed}`).digest().subarray(0, 16), (b) => ALPHABET[b % ALPHABET.length]).join('');
const keyOf = (id, role, name) => `u/${id.slice(0, 2)}/${id}/${role}-${name}`;

const sql = [];
const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const insert = (table, row) => sql.push(`INSERT OR IGNORE INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`);
// The audit log has no natural key: add each entry once.
const auditOnce = (action, target, detail) => sql.push(`INSERT INTO audit (at, actor, action, target, detail) SELECT ${q(NOW)}, ${q(BY)}, ${q(action)}, ${q(target)}, ${q(JSON.stringify(detail))} WHERE NOT EXISTS (SELECT 1 FROM audit WHERE action = ${q(action)} AND target = ${q(target)});`);
const objects = []; // [key, path, type]

/** Render page `page` of a PDF to WebP, longest side `max` (like the upload page's encode()). → { path, width, height, size } */
function renderPage(pdf, page, max, quality, out) {
  const base = join(OUT, `${out}-${page}-${max}`);
  execFileSync('pdftoppm', ['-png', '-r', '300', '-f', String(page), '-l', String(page), '-singlefile', '-scale-to', String(max), pdf, base]);
  const webp = `${base}.webp`;
  const dims = execFileSync('python3', ['-I', '-c', 'import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert("RGB")\nim.save(sys.argv[2],"WEBP",quality=int(sys.argv[3]),method=6)\nprint(im.width,im.height)', `${base}.png`, webp, String(quality)], { encoding: 'utf8' }).trim().split(' ').map(Number);
  return { path: webp, width: dims[0], height: dims[1], size: readFileSync(webp).length };
}

insert('collections', { ...COLLECTION, type_hint: 'flyer', featured: 0, folder_match: '[]', rights_default: '', people_note_default: '', minors_default: 0, sort: 40, created_by: BY, created_at: NOW, updated_at: NOW });
auditOnce('collection.create', COLLECTION.id, { name: COLLECTION.name });

for (const f of FLYERS) {
  const pdfPath = join(DIR, f.file);
  const pdf = readFileSync(pdfPath);
  const pages = Number((execFileSync('pdfinfo', [pdfPath], { encoding: 'utf8' }).match(/^Pages:\s+(\d+)/m) || [])[1] || 1);
  const thumb = renderPage(pdfPath, 1, 640, 84, f.id);
  const previews = Array.from({ length: pages }, (_, i) => renderPage(pdfPath, i + 1, 2048, 86, f.id));
  const stem = f.file.replace(/\.pdf$/i, '');
  const up = {
    original: { id: uploadId(`${f.id}|original`), name: f.file, type: 'application/pdf', size: pdf.length, path: pdfPath },
    thumb: { id: uploadId(`${f.id}|thumb`), name: `${stem}-thumb.webp`, type: 'image/webp', size: thumb.size, path: thumb.path },
    preview: { id: uploadId(`${f.id}|preview`), name: `${stem}-preview.webp`, type: 'image/webp', size: previews[0].size, path: previews[0].path },
  };
  previews.slice(1).forEach((p, i) => { up[`page${i + 2}`] = { id: uploadId(`${f.id}|page${i + 2}`), name: `${stem}-page-${i + 2}.webp`, type: 'image/webp', size: p.size, path: p.path, role: 'file' }; });
  for (const [role, u] of Object.entries(up)) {
    u.key = keyOf(u.id, u.role || role, u.name);
    objects.push([u.key, u.path, u.type]);
    insert('uploads', { id: u.id, key: u.key, r2_upload_id: null, name: u.name, type: u.type, size: u.size, parts: '[]', status: 'used', created_by: BY, created_at: NOW, completed_at: NOW });
  }
  const { width, height } = previews[0];
  const vid = `v${f.id}`;
  insert('assets', {
    id: f.id, type: 'flyer', title: f.title, description: DESCRIPTION, status: 'draft', feedback_open: 1,
    current_version_id: vid, use_when: '', dont_use: '', best_on: '[]', colors: '[]', color_names: '', meta: '{}',
    verticals: JSON.stringify(['education']), orientation: height > width ? 'portrait' : 'landscape', width, height,
    format: 'application/pdf', is_vector: 0, has_alpha: 0, sha256: sha(pdf), featured: 0, sort: f.n,
    created_by: BY, created_at: NOW, updated_by: BY, updated_at: NOW,
  });
  insert('asset_versions', {
    id: vid, asset_id: f.id, version: 1, original_key: up.original.key, original_name: up.original.name, original_type: 'application/pdf',
    original_size: pdf.length, preview_key: up.preview.key, thumb_key: up.thumb.key, width, height, sha256: sha(pdf),
    note: `Design option ${f.n} (new design), for review`, created_by: BY, created_at: NOW,
  });
  previews.forEach((p, i) => {
    const u = i === 0 ? up.preview : up[`page${i + 1}`];
    insert('asset_files', { id: `${f.id}p${i + 1}`, asset_id: f.id, kind: 'page', label: `Page ${i + 1}`, key: u.key, name: u.name, type: 'image/webp', size: u.size, meta: JSON.stringify({ page: i + 1, width: p.width, height: p.height }), sort: i + 1, created_by: BY, created_at: NOW });
  });
  for (const t of TAGS) insert('asset_tags', { asset_id: f.id, tag: t });
  insert('asset_collections', { asset_id: f.id, collection_id: COLLECTION.id, added_at: NOW });
  auditOnce('asset.create', f.id, { title: f.title, type: 'flyer', status: 'draft', note: 'added as draft for review' });
  auditOnce('asset.feedback_open', f.id, {});
  console.log(`${f.id}: ${f.title} · ${pages} pages · preview ${width}×${height} · ${(pdf.length / 1048576).toFixed(2)} MB`);
}

const file = join(OUT, `add-flyer-options${STAGING ? '-staging' : ''}.sql`);
writeFileSync(file, `${sql.join('\n')}\n`);
console.log(`${sql.length} statements, ${objects.length} files → ${file}`);
if (DRY) { console.log('dry run: nothing written'); process.exit(0); }

const wr = (...a) => execFileSync('npx', ['wrangler', ...a], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
// The schema (incl. assets.feedback_open) must already be there: the deployed Worker adds it on its first request.
const cols = wr('d1', 'execute', NAME, '--remote', ...ENV, '--json', '--command', 'PRAGMA table_info(assets)');
if (!/"feedback_open"/.test(cols)) { console.error('assets.feedback_open is missing: deploy the Worker and open the library once first.'); process.exit(1); }
for (const [key, p, type] of objects) { wr('r2', 'object', 'put', `${NAME}/${key}`, '--file', p, '--content-type', type, '--remote', ...ENV); process.stdout.write('.'); }
console.log(`\nuploaded ${objects.length} files to ${NAME}`);
console.log(wr('d1', 'execute', NAME, '--remote', ...ENV, '--file', file, '--yes').split('\n').slice(-6).join('\n'));
console.log('done');
