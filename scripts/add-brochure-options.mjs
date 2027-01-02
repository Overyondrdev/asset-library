#!/usr/bin/env node
// One-off (owner's requests, 17 Dec 2026): adds design options of the "Phone free schools brochure" to the library as
// **drafts open for feedback** (README "Drafts open for feedback"), so staff can review them (Booklet, All pages, Page by
// page) and comment. Option 6 (Mix) first, then Option 7 (Playful) and Option 8 (School newspaper), all in the curated
// collection "Phone free schools brochure: design options" (which opens as the compare view). Same approach as
// scripts/add-flyer-options.mjs.
//
// The page images and PDFs are Yondr internal design files: they are NOT in this repository. Pass the folder that holds
// page-1.jpg … page-8.jpg (1056 × 1632 px, 2× of a 5.5 × 8.5 in page) and the package's PDF.
//
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/add-brochure-options.mjs --option 7 --dir <pages> --pdf <pdf> --staging
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/add-brochure-options.mjs --option 7 --dir <pages> --pdf <pdf> --remote
//   node scripts/add-brochure-options.mjs --option 7 --dir <pages> [--pdf <pdf>] --dry-run | --local
// Without --pdf, a PDF is made from the page images (one page each, 5.5 × 8.5 in).
//
// It writes what an upload in the app writes, with the seed's identity ("system (seed)", as scripts/seed.mjs):
//   - R2: the PDF, a 640 px thumbnail and each page as WebP (page 1 is the preview), under u/<2>/<upload id>/<role>-<name>;
//   - D1: `uploads`, `assets` (type flyer, vertical Education, status draft, feedback_open 1), `asset_versions` (v1),
//     `asset_files` (kind page: Page 1 … Page 8), tags, the collection and its links (Option 6 included), and the audit.
// The handoffs' open review items go in "Don't use it for…" so nobody sends or prints a draft before they're cleared.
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
const OPTION = opt('--option') || '6';
const PDF = opt('--pdf'); // the designer's PDF from the package; without it, one is made from the page images
const STAGING = args.includes('--staging');
const LOCAL = args.includes('--local'); // the local dev copy (npm run dev)
const REMOTE = args.includes('--remote') || STAGING || LOCAL;
const WHERE = LOCAL ? '--local' : '--remote';
const DRY = args.includes('--dry-run') || !REMOTE;
const NAME = STAGING ? 'yondr-asset-library-staging' : 'yondr-asset-library';
const ENV = STAGING ? ['--env', 'staging'] : [];

const BY = 'system (seed)';
const NOW = new Date().toISOString();
const PAGES = 8;
if (!DIR) { console.error('Give --dir <folder with page-1.jpg … page-8.jpg>'); process.exit(1); }
for (let p = 1; p <= PAGES; p++) if (!existsSync(join(DIR, `page-${p}.jpg`))) { console.error(`Missing ${join(DIR, `page-${p}.jpg`)}`); process.exit(1); }

// The open items common to the options (design handoffs, 17 Dec 2026).
const PLACEHOLDERS = 'Sending or printing yet: the front cover still has a "Partner logo" placeholder and the back cover the placeholder email name@overyondr.com';
const STATS = 'Quoting the statistics on pages 4–5 (84% higher engagement, 72% better behavior, 1–2 weeks of instructional time regained, the Harvard Center for Education Policy Research findings) until marketing confirms each figure and its source';
const COMPOSITE = 'Reusing the page 7 product photo as an untouched product photo: it is a composite (objects rearranged, a newly drawn watch band, illustrated generic smart glasses with no brand logos)';
const BASE_TAGS = ['brochure', 'schools', 'phone free', 'education', 'k-12', 'sales collateral', 'print', 'be here now'];
const REVIEW = ' Which option, 6, 7 or 8, should we take forward, and what should change in it? Comment with the feedback button.';
const OPTIONS = {
  6: {
    id: 'brochurepfs6', seed: 'add-brochure-option6', stem: 'yondr-brochure-option6', sort: 1,
    title: 'Phone free schools brochure',
    description: '8-page brochure (5.5 × 8.5 in) introducing Yondr phone free schools: what students get back, proven '
      + 'outcomes, the Harvard findings, the bell to bell routine, how our Partner Success team supports a school, and what '
      + 'every partnership includes. Option 6 (Mix), December 2026, owned by Yondr marketing. Draft for review: page through '
      + 'it below and share comments with the feedback button.',
    version: 'Option 6 (Mix), December 2026', note: 'Option 6 (Mix), December 2026, for review',
    dont: [PLACEHOLDERS, STATS, 'Final sign-off without design approval of the rounded photo crops and the pill-shaped web address chip, which go beyond the BETT 2027 art direction (no rounded corners)', COMPOSITE],
    tags: [...BASE_TAGS, 'design option'],
  },
  7: {
    id: 'brochurepfs7', seed: 'add-brochure-option7', stem: 'yondr-brochure-option7-playful', sort: 2,
    title: 'Phone free schools brochure: Option 7, Playful (for review)',
    description: 'Design option for review. 8-page brochure (5.5 × 8.5 in) introducing Yondr phone free schools, in a playful '
      + 'style: wavy panel edges, scalloped number badges, tilted sticker labels, sparkles and squiggle underlines. Built from '
      + 'Option 6 (Mix). December 2026 draft, owned by Yondr marketing.' + REVIEW,
    version: 'Option 7 (Playful), December 2026 draft', note: 'Option 7 (Playful), December 2026 draft, for review',
    dont: [PLACEHOLDERS, STATS, COMPOSITE, 'Final sign-off without design approval of the blob, arch and circle photo crops, rounded sticker labels and the pill-shaped web address chip, which go beyond the BETT 2027 art direction (no rounded corners)'],
    tags: [...BASE_TAGS, 'design review', 'design option'],
  },
  8: {
    id: 'brochurepfs8', seed: 'add-brochure-option8', stem: 'yondr-brochure-option8-school-newspaper', sort: 3,
    title: 'Phone free schools brochure: Option 8, School newspaper (for review)',
    description: 'Design option for review. 8-page brochure (5.5 × 8.5 in) introducing Yondr phone free schools, styled as a '
      + 'school newspaper: masthead front page, section headers, newspaper columns, captioned photos, a special report on the '
      + 'Harvard findings and a classifieds back cover. Built from Option 6 (Mix). December 2026 draft, owned by Yondr marketing.' + REVIEW,
    version: 'Option 8 (School newspaper), December 2026 draft', note: 'Option 8 (School newspaper), December 2026 draft, for review',
    dont: [PLACEHOLDERS, STATS, COMPOSITE, 'Final sign-off without design approval of the thin rules, highlighter underlines and the pill-shaped web address chip, which the BETT 2027 art direction doesn\'t cover (its square photo crops are closest to the handoff)'],
    tags: [...BASE_TAGS, 'design review', 'design option'],
  },
  // The final Option 8 package (owner, 18 Dec 2026): Options 6, 7 and 8 above were archived (owners only) and this one
  // replaces them, on its own (not in the design-options collection).
  '8-final': {
    id: 'brochurepfs8f', seed: 'add-brochure-option8-final', stem: 'yondr-brochure-option8', sort: 1, collection: false,
    title: 'Phone free schools brochure',
    description: '8-page brochure (5.5 × 8.5 in) introducing Yondr phone free schools: what students get back, proven '
      + 'outcomes and the Harvard study, the bell to bell routine, how our Partner Success team supports a school, and what '
      + 'every partnership includes. The cover has a co-branding zone for a partner school or district logo. Option 8, '
      + 'December 2026, owned by Yondr marketing. Draft for review: see it as a booklet, all pages, or page by page, and '
      + 'share comments with the feedback button.',
    version: 'Option 8, December 2026', note: 'Option 8, December 2026 (final package), for review',
    dont: [
      'Sending or printing with the "Partner logo" placeholder on the cover: the zone (160 × 40 px, bottom right, beside the Yondr logo) takes any logo shape, scaled to fit without cropping and flush right; the cover is dark there, so each partner supplies a light or reversed (white) logo',
      'Sending or printing with the placeholder email name@overyondr.com on the back cover: replace it with the right contact',
      'Using page 4 until marketing confirms that 84% higher engagement, 72% better behavior, and 1–2 weeks of instructional time regained come from the Harvard study (the source flyer lists them without a source, apart from its Harvard section); if they don\'t, the page 4 headline changes',
      'Using page 5 until marketing confirms its citation and date (Harvard Center for Education Policy Research, Dartmouth, and NWEA, November 2026)',
      COMPOSITE,
      'Printing from these files: they are for review and preview. Printing needs a print master (PDF/X-4, fonts embedded, 0.125 in bleed on the edge-to-edge photos on the cover and pages 2, 4, and 6, crop marks); Lichen (#DAFF6B) prints duller in standard CMYK, so specify a Pantone spot colour or get a press proof',
    ],
    tags: [...BASE_TAGS, 'co-branded'],
  },
  // The UK English edition of Option 8.1 (owner, 19 Dec 2026): its own asset, in the same family as the US edition
  // (brochurepfs8f, variant "US English"; its version 3 is 8.1, added with scripts/add-flyer-version.mjs), so each shows
  // the other under Other versions.
  '8-uk': {
    id: 'brochurepfs8uk', seed: 'add-brochure-option8-uk', stem: 'yondr-brochure-option8-uk', sort: 2, collection: false,
    family: 'brochure-pfs-option8', variant: 'UK English',
    title: 'Phone free schools brochure (UK English)',
    description: '8-page brochure (5.5 × 8.5 in) introducing Yondr phone free schools: what students and teachers get back, '
      + 'proven outcomes and the Harvard study, the bell to bell routine, how a dedicated local team supports a school, and '
      + 'what every partnership includes. Page 5 has a QR code linking to Harvard\'s phone free schools research. UK English '
      + 'edition (British spelling and wording) of Option 8.1; the US edition is linked under Other versions. Option 8 UK '
      + 'English, December 2026, owned by Yondr marketing. Draft for review: see it as a booklet, all pages, or page by page, '
      + 'and share comments with the feedback button.',
    version: 'Option 8 UK English, December 2026', note: 'Option 8 UK English, December 2026, for review',
    dont: [
      'Printing or sending before marketing confirms the page 5 QR code link (https://cepr.harvard.edu/phone-free-schools, test-scanned from the page image) is the one they want and that it stays live: a printed QR code can\'t be updated later',
      'Sending or printing with the placeholder email name@overyondr.com on the back cover: replace it with the right contact',
      'Using page 4 until marketing confirms that 84% higher engagement, 72% better behaviour, and 1–2 weeks of teaching time regained come from the Harvard study (the source flyer lists them without a source, apart from its Harvard section); if they don\'t, the page 4 headline changes',
      'Using page 5 until marketing confirms its citation and date (Harvard Center for Education Policy Research, Dartmouth, and NWEA, November 2026)',
      'Reusing the page 7 product photo as an untouched product photo: it is a composite (objects rearranged, a newly drawn watch band, illustrated generic smart glasses with no brand logos, the background recoloured from beige to a deep cream)',
      'Printing from these files: they are for review and preview. Printing needs a print master (PDF/X-4, fonts embedded, 0.125 in bleed on the edge-to-edge photos on the cover and pages 2, 4, and 6, crop marks); Lichen (#DAFF6B) prints duller in standard CMYK, so specify a Pantone spot colour or get a press proof',
      'A native UK print run before the layout is adapted to A5: it is half US letter (5.5 × 8.5 in, 140 × 216 mm), while UK printers work in A5 (148 × 210 mm); it can go on A5 with small margins or be trimmed to half letter',
      'Sending to UK schools before marketing confirms the British wording reads naturally: behaviour, maths, programme, "50 US states", "teaching time", "at the end of the day", "where reasonable adjustments are needed" and "tote bags" ("Harvard\'s Center for Education Policy Research" keeps its US spelling as a proper name; lists keep the Oxford comma, the house style)',
    ],
    tags: ['brochure', 'schools', 'phone free', 'education', 'uk', 'british english', 'sales collateral', 'print', 'be here now', 'harvard'],
  },
  // The UK English edition with UK school photos (owner, 22 Dec 2026): its own asset, replacing `brochurepfs8uk` (archived
  // at the owner's request), in the same family as the US edition. Pages 1, 2, 3, 4 and 6 are unlicensed stock comps:
  // it stays a draft, internal only, until they are licensed and replaced.
  '8-uk-photos': {
    id: 'brochurepfs8uk2', seed: 'add-brochure-option8-uk-photos', stem: 'yondr-brochure-option8-uk', sort: 2, collection: false,
    family: 'brochure-pfs-option8', variant: 'UK English',
    title: 'Phone free schools brochure (UK English)',
    description: '8-page brochure (5.5 × 8.5 in) introducing Yondr phone free schools: what students and teachers get back, '
      + 'proven outcomes and the Harvard study, the bell to bell routine, how a dedicated local team supports a school, and '
      + 'what every partnership includes. Page 5 has a QR code linking to Harvard\'s phone free schools research. UK English '
      + 'edition with UK school photos (pages 1, 2, 3, 4 and 6, still unlicensed comps); the US edition is linked under Other '
      + 'versions. Option 8 UK English, December 2026, owned by Yondr marketing. Draft for review, internal only: see it as a '
      + 'booklet, all pages, or page by page, and share comments with the feedback button.',
    version: 'Option 8 UK English, December 2026 (UK school photos, comps)', note: 'Option 8 UK English with UK school photos (comps), December 2026, for review',
    dont: [
      'Sharing outside Yondr, posting, sending to schools or printing: the photos on pages 1, 2, 3, 4 and 6 are unlicensed stock previews (comps) that still show iStock credit overlays, "Non-AI" badges and Envato watermarks, at about 1,000 px wide. Before release, license each image, replace it with the full-size licensed file and record the licence here (iStock IDs: 1470710348 cover, 1363289824 page 2, 1047620594 page 3, 2241138018 page 4; page 6 is from Envato)',
      'Printing or sending before marketing confirms the page 5 QR code link (https://cepr.harvard.edu/phone-free-schools, test-scanned from the page image) is the one they want and that it stays live: a printed QR code can\'t be updated later',
      'Sending or printing with the placeholder email name@overyondr.com on the back cover: replace it with the right contact',
      'Using page 4 until marketing confirms that 84% higher engagement, 72% better behaviour, and 1–2 weeks of teaching time regained come from the Harvard study (the source flyer lists them without a source, apart from its Harvard section); if they don\'t, the page 4 headline changes',
      'Using page 5 until marketing confirms its citation and date (Harvard Center for Education Policy Research, Dartmouth, and NWEA, November 2026)',
      'Reusing the page 7 product photo as an untouched product photo: it is a composite (objects rearranged, a newly drawn watch band, illustrated generic smart glasses with no brand logos, the background recoloured from beige to a deep cream)',
      'Printing from these files: they are for review and preview. Printing needs a print master (PDF/X-4, fonts embedded, 0.125 in bleed on the edge-to-edge photos on the cover and pages 2, 4, and 6, crop marks); Lichen (#DAFF6B) prints duller in standard CMYK, so specify a Pantone spot colour or get a press proof',
      'A native UK print run before the layout is adapted to A5: it is half US letter (5.5 × 8.5 in, 140 × 216 mm), while UK printers work in A5 (148 × 210 mm); it can go on A5 with small margins or be trimmed to half letter',
      'Sending to UK schools before marketing confirms the British wording reads naturally: behaviour, maths, programme, "50 US states", "teaching time", "at the end of the day", "where reasonable adjustments are needed" and "tote bags" ("Harvard\'s Center for Education Policy Research" keeps its US spelling as a proper name; lists keep the Oxford comma, the house style)',
    ],
    tags: ['brochure', 'schools', 'phone free', 'education', 'uk', 'british english', 'sales collateral', 'print', 'be here now', 'harvard', 'comp photos'],
  },
};
const O = OPTIONS[OPTION];
if (!O) { console.error(`Unknown --option ${OPTION} (${Object.keys(OPTIONS).join(', ')})`); process.exit(1); }
const ID = O.id;
const TITLE = O.title;
const STEM = O.stem;
const DESCRIPTION = O.description;
const USE_WHEN = 'Reviewing the design and wording, and commenting with the feedback button';
const DONT_USE = O.dont.join('\n');
const TAGS = O.tags;
const OUT = join(ROOT, '.seed', `brochure-option${OPTION}`);
mkdirSync(OUT, { recursive: true });
// The options side by side (README "Compare view"): one collection, Option 6 linked too (it is already in the library).
const COLLECTION = {
  id: 'colbrochurepfs', slug: 'phone-free-schools-brochure-design-options', name: 'Phone free schools brochure: design options',
  description: 'Design options for the 8-page phone free schools brochure, shared as drafts for review. Which one should we take forward?',
};

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const uploadId = (seed) => Array.from(createHash('sha256').update(`${O.seed}|${seed}`).digest().subarray(0, 16), (b) => ALPHABET[b % ALPHABET.length]).join('');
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
  id: ID, type: 'flyer', title: TITLE, description: DESCRIPTION, status: 'draft', feedback_open: 1, family: O.family || null, variant: O.variant || null,
  current_version_id: vid, use_when: USE_WHEN, dont_use: DONT_USE, best_on: '[]', colors: '[]', color_names: '',
  meta: JSON.stringify({ pages: PAGES, format: 'Half letter, 5.5 × 8.5 in, 8 pages', version: O.version, owner: 'Yondr marketing' }),
  verticals: JSON.stringify(['education']), orientation: 'portrait', width, height,
  format: 'application/pdf', is_vector: 0, has_alpha: 0, sha256: sha(pdf), featured: 0, sort: O.sort,
  created_by: BY, created_at: NOW, updated_by: BY, updated_at: NOW,
});
insert('asset_versions', {
  id: vid, asset_id: ID, version: 1, original_key: up.original.key, original_name: up.original.name, original_type: 'application/pdf',
  original_size: pdf.length, preview_key: up.preview.key, thumb_key: up.thumb.key, width, height, sha256: sha(pdf),
  note: O.note, created_by: BY, created_at: NOW,
});
for (let p = 1; p <= PAGES; p++) {
  const u = p === 1 ? up.preview : up[`page${p}`];
  const [w, h] = made.pages[p - 1];
  insert('asset_files', { id: `${ID}p${p}`, asset_id: ID, kind: 'page', label: `Page ${p}`, key: u.key, name: u.name, type: 'image/webp', size: u.size, meta: JSON.stringify({ page: p, width: w, height: h, version: vid }), sort: p, created_by: BY, created_at: NOW });
}
for (const t of TAGS) insert('asset_tags', { asset_id: ID, tag: t });
auditOnce('asset.create', ID, { title: TITLE, type: 'flyer', status: 'draft', note: 'added as draft for review' });
auditOnce('asset.feedback_open', ID, {});
if (O.collection !== false) {
insert('collections', { ...COLLECTION, type_hint: 'flyer', featured: 0, folder_match: '[]', rights_default: '', people_note_default: '', minors_default: 0, sort: 41, created_by: BY, created_at: NOW, updated_at: NOW });
auditOnce('collection.create', COLLECTION.id, { name: COLLECTION.name });
// Every option in the collection, Option 6 included (only if it is in this database: the SELECT adds nothing otherwise).
for (const o of Object.values(OPTIONS).filter((x) => x.collection !== false)) sql.push(`INSERT OR IGNORE INTO asset_collections (asset_id, collection_id, added_at) SELECT ${q(o.id)}, ${q(COLLECTION.id)}, ${q(NOW)} WHERE EXISTS (SELECT 1 FROM assets WHERE id = ${q(o.id)});`);
}
console.log(`${ID}: ${TITLE} · ${PAGES} pages · ${width}×${height} · PDF ${(pdf.length / 1048576).toFixed(2)} MB`);

const sqlFile = join(OUT, `add-brochure-option${OPTION}${STAGING ? '-staging' : ''}.sql`);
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
