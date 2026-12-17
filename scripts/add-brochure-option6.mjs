#!/usr/bin/env node
// One-off (owner's request, 17 Dec 2026): adds the "Phone free schools brochure", design Option 6 (Mix), to the library
// as a **draft open for feedback** (README "Drafts open for feedback"), so staff can review it page by page and
// comment with the Feedback button. Same approach as scripts/add-flyer-options.mjs.
//
// The page images are Yondr internal design files: they are NOT in this repository. Pass the folder that holds
// page-1.jpg … page-8.jpg (1056 × 1632 px, 2× of a 5.5 × 8.5 in page).
//
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/add-brochure-option6.mjs --dir <folder> --staging   (staging)
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/add-brochure-option6.mjs --dir <folder> --remote    (live)
//   node scripts/add-brochure-option6.mjs --dir <folder> --dry-run                                                   (files + SQL only)
// Add --pdf <yondr-brochure-option6.pdf> to use the package's PDF as the original (checked: 8 pages, 5.5 × 8.5 in).
//
// It writes what an upload in the app writes, with the seed's identity ("system (seed)", as scripts/seed.mjs):
//   - R2: the 8-page PDF (made here from the page images: one page each, 5.5 × 8.5 in), a 640 px thumbnail, and each
//     page as WebP (page 1 is the preview), under the upload key scheme u/<2>/<upload id>/<role>-<name>;
//   - D1: `uploads`, `assets` (type flyer, vertical Education, status draft, feedback_open 1), `asset_versions` (v1),
//     `asset_files` (kind page: Page 1 … Page 8), tags and the audit.
// The open review items go in "Don't use it for…" so nobody sends or prints it before marketing clears them.
// Insert-only: INSERT OR IGNORE with fixed ids, so a second run changes nothing; it never updates or deletes a row or
// an object. No Cloudflare Images: the images are made here with Pillow.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const DIR = opt('--dir');
const PDF = opt('--pdf'); // the designer's PDF from the package; without it, one is made from the page images
const STAGING = args.includes('--staging');
const LOCAL = args.includes('--local'); // the local dev copy (npm run dev)
const REMOTE = args.includes('--remote') || STAGING || LOCAL;
const WHERE = LOCAL ? '--local' : '--remote';
const DRY = args.includes('--dry-run') || !REMOTE;
const NAME = STAGING ? 'yondr-asset-library-staging' : 'yondr-asset-library';
const ENV = STAGING ? ['--env', 'staging'] : [];
const OUT = join(ROOT, '.seed', 'brochure-option6');
const BY = 'system (seed)';
const NOW = new Date().toISOString();
const PAGES = 8;
if (!DIR) { console.error('Give --dir <folder with page-1.jpg … page-8.jpg>'); process.exit(1); }
for (let p = 1; p <= PAGES; p++) if (!existsSync(join(DIR, `page-${p}.jpg`))) { console.error(`Missing ${join(DIR, `page-${p}.jpg`)}`); process.exit(1); }
mkdirSync(OUT, { recursive: true });

const ID = 'brochurepfs6';
const TITLE = 'Phone free schools brochure';
const STEM = 'yondr-brochure-option6';
const DESCRIPTION = '8-page brochure (5.5 × 8.5 in) introducing Yondr phone free schools: what students get back, proven '
  + 'outcomes, the Harvard findings, the bell to bell routine, how our Partner Success team supports a school, and what '
  + 'every partnership includes. Option 6 (Mix), December 2026, owned by Yondr marketing. Draft for review: page through '
  + 'it below and share comments with the feedback button.';
const USE_WHEN = 'Reviewing the design and wording, and commenting with the feedback button';
// The open items from the design handoff (17 Dec 2026): it stays a draft until marketing clears each one.
const DONT_USE = [
  'Sending or printing yet: the front cover still has a "Partner logo" placeholder and the back cover the placeholder email name@overyondr.com',
  'Quoting the statistics on pages 4–5 (84% higher engagement, 72% better behavior, 1–2 weeks of instructional time regained, the Harvard Center for Education Policy Research findings) until marketing confirms each figure and its source',
  'Final sign-off without design approval of the rounded photo crops and the pill-shaped web address chip, which go beyond the BETT 2027 art direction (no rounded corners)',
  'Reusing the page 7 product photo as an untouched product photo: it is a composite (objects rearranged, a newly drawn watch band, illustrated generic smart glasses with no brand logos)',
].join('\n');
const TAGS = ['brochure', 'schools', 'phone free', 'education', 'k-12', 'sales collateral', 'print', 'be here now', 'design option'];

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const uploadId = (seed) => Array.from(createHash('sha256').update(`add-brochure-option6|${seed}`).digest().subarray(0, 16), (b) => ALPHABET[b % ALPHABET.length]).join('');
const keyOf = (id, role, name) => `u/${id.slice(0, 2)}/${id}/${role}-${name}`;

const sql = [];
const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const insert = (table, row) => sql.push(`INSERT OR IGNORE INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`);
const auditOnce = (action, target, detail) => sql.push(`INSERT INTO audit (at, actor, action, target, detail) SELECT ${q(NOW)}, ${q(BY)}, ${q(action)}, ${q(target)}, ${q(JSON.stringify(detail))} WHERE NOT EXISTS (SELECT 1 FROM audit WHERE action = ${q(action)} AND target = ${q(target)});`);
const objects = []; // [key, path, type]

// Pillow does the image work: WebP pages, the thumbnail, and the PDF (each page at 192 dpi = 5.5 × 8.5 in).
const PY = `import sys, json
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
pages = [Image.open(f"{src}/page-{p}.jpg").convert("RGB") for p in range(1, 9)]
res = {"pages": []}
for i, im in enumerate(pages, 1):
    im.save(f"{out}/page-{i}.webp", "WEBP", quality=88, method=6)
    res["pages"].append([im.width, im.height])
t = pages[0].copy(); t.thumbnail((640, 640), Image.LANCZOS); t.save(f"{out}/thumb.webp", "WEBP", quality=84, method=6)
res["thumb"] = [t.width, t.height]
pages[0].save(f"{out}/${STEM}.pdf", "PDF", save_all=True, append_images=pages[1:], resolution=192.0)
print(json.dumps(res))`;
const made = JSON.parse(execFileSync('python3', ['-I', '-c', PY, DIR, OUT], { encoding: 'utf8' }));
const pdfPath = PDF || join(OUT, `${STEM}.pdf`);
const pdf = readFileSync(pdfPath);
const info = execFileSync('pdfinfo', [pdfPath], { encoding: 'utf8' });
if (!/^Pages:\s+8$/m.test(info) || !/396 x 612 pts/.test(info)) { console.error(`The PDF is not 8 pages of 5.5 × 8.5 in:\n${info}`); process.exit(1); }

const file = (role, name, type, path) => ({ id: uploadId(`${role}|${name}`), role, name, type, path, size: readFileSync(path).length });
const up = {
  original: file('original', `${STEM}.pdf`, 'application/pdf', pdfPath),
  thumb: file('thumb', `${STEM}-thumb.webp`, 'image/webp', join(OUT, 'thumb.webp')),
  preview: file('preview', `${STEM}-page-1.webp`, 'image/webp', join(OUT, 'page-1.webp')),
};
for (let p = 2; p <= PAGES; p++) up[`page${p}`] = file('file', `${STEM}-page-${p}.webp`, 'image/webp', join(OUT, `page-${p}.webp`));
for (const u of Object.values(up)) {
  u.key = keyOf(u.id, u.role, u.name);
  objects.push([u.key, u.path, u.type]);
  insert('uploads', { id: u.id, key: u.key, r2_upload_id: null, name: u.name, type: u.type, size: u.size, parts: '[]', status: 'used', created_by: BY, created_at: NOW, completed_at: NOW });
}
const [width, height] = made.pages[0];
const vid = `v${ID}`;
insert('assets', {
  id: ID, type: 'flyer', title: TITLE, description: DESCRIPTION, status: 'draft', feedback_open: 1,
  current_version_id: vid, use_when: USE_WHEN, dont_use: DONT_USE, best_on: '[]', colors: '[]', color_names: '',
  meta: JSON.stringify({ pages: PAGES, format: 'Half letter, 5.5 × 8.5 in, 8 pages', version: 'Option 6 (Mix), December 2026', owner: 'Yondr marketing' }),
  verticals: JSON.stringify(['education']), orientation: 'portrait', width, height,
  format: 'application/pdf', is_vector: 0, has_alpha: 0, sha256: sha(pdf), featured: 0, sort: 1,
  created_by: BY, created_at: NOW, updated_by: BY, updated_at: NOW,
});
insert('asset_versions', {
  id: vid, asset_id: ID, version: 1, original_key: up.original.key, original_name: up.original.name, original_type: 'application/pdf',
  original_size: pdf.length, preview_key: up.preview.key, thumb_key: up.thumb.key, width, height, sha256: sha(pdf),
  note: 'Option 6 (Mix), December 2026, for review', created_by: BY, created_at: NOW,
});
for (let p = 1; p <= PAGES; p++) {
  const u = p === 1 ? up.preview : up[`page${p}`];
  const [w, h] = made.pages[p - 1];
  insert('asset_files', { id: `${ID}p${p}`, asset_id: ID, kind: 'page', label: `Page ${p}`, key: u.key, name: u.name, type: 'image/webp', size: u.size, meta: JSON.stringify({ page: p, width: w, height: h, version: vid }), sort: p, created_by: BY, created_at: NOW });
}
for (const t of TAGS) insert('asset_tags', { asset_id: ID, tag: t });
auditOnce('asset.create', ID, { title: TITLE, type: 'flyer', status: 'draft', note: 'added as draft for review' });
auditOnce('asset.feedback_open', ID, {});
console.log(`${ID}: ${TITLE} · ${PAGES} pages · ${width}×${height} · PDF ${(pdf.length / 1048576).toFixed(2)} MB`);

const sqlFile = join(OUT, `add-brochure-option6${STAGING ? '-staging' : ''}.sql`);
writeFileSync(sqlFile, `${sql.join('\n')}\n`);
console.log(`${sql.length} statements, ${objects.length} files → ${sqlFile}`);
if (DRY) { console.log('dry run: nothing written'); process.exit(0); }

const wr = (...a) => execFileSync('npx', ['wrangler', ...a], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
const cols = wr('d1', 'execute', NAME, WHERE, ...ENV, '--json', '--command', 'PRAGMA table_info(assets)');
if (!/"feedback_open"/.test(cols)) { console.error('assets.feedback_open is missing: deploy the Worker and open the library once first.'); process.exit(1); }
for (const [key, p, type] of objects) { wr('r2', 'object', 'put', `${NAME}/${key}`, '--file', p, '--content-type', type, WHERE, ...ENV); process.stdout.write('.'); }
console.log(`\nuploaded ${objects.length} files to ${NAME}`);
console.log(wr('d1', 'execute', NAME, WHERE, ...ENV, '--file', sqlFile, '--yes').split('\n').slice(-6).join('\n'));
console.log('done');
