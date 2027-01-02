#!/usr/bin/env node
// One-off (owner's request, 21 Dec 2026: "add the current deck for EDU to the asset library for review … a slide by slide
// view and a see all slides view which can be clicked on and then commented on"). Adds the Yondr Education Pitch Deck
// (the Deck Builder's published template, its current version) as a **draft open for feedback** of type deck, one page
// image per slide, so staff can review it slide by slide or from All slides and comment on any slide (README "Decks").
// Same approach as scripts/add-brochure-options.mjs.
//
// The slide images are Yondr internal files: they are NOT in this repository. Pass the folder that holds
// slide-1.jpg … slide-N.jpg (1920 × 1080 px, rendered by the Deck Builder's renderer with the brand fonts).
//
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/add-deck-review.mjs --dir <slides> --staging
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/add-deck-review.mjs --dir <slides> --remote [--deck pitch|review]
//   node scripts/add-deck-review.mjs --dir <slides> --dry-run | --local
// A PDF is made from the slide images (one 16:9 page each); like every draft, nothing of it downloads until published.
//
// It writes what an upload in the app writes, with the seed's identity ("system (seed)", as scripts/seed.mjs):
//   - R2: the PDF, a 640 px thumbnail and each slide as WebP (slide 1 is the preview), under u/<2>/<upload id>/<role>-<name>;
//   - D1: `uploads`, `assets` (type deck, vertical Education, status draft, feedback_open 1), `asset_versions` (v1),
//     `asset_files` (kind page: Slide 1 … Slide N), tags and the audit.
// Insert-only: INSERT OR IGNORE with fixed ids, so a second run changes nothing; it never updates or deletes a row or
// an object. No Cloudflare Images: the images are made here with Pillow.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const DIR = opt('--dir');
const STAGING = args.includes('--staging');
const LOCAL = args.includes('--local');
const REMOTE = args.includes('--remote') || STAGING || LOCAL;
const WHERE = LOCAL ? '--local' : '--remote';
const DRY = args.includes('--dry-run') || !REMOTE;
const NAME = STAGING ? 'yondr-asset-library-staging' : 'yondr-asset-library';
const ENV = STAGING ? ['--env', 'staging'] : [];

const BY = 'system (seed)';
const NOW = new Date().toISOString();
if (!DIR) { console.error('Give --dir <folder with slide-1.jpg … slide-N.jpg>'); process.exit(1); }
const SLIDES = readdirSync(DIR).filter((f) => /^slide-\d+\.jpg$/.test(f)).length;
if (SLIDES < 2) { console.error(`No slides in ${DIR}`); process.exit(1); }
for (let p = 1; p <= SLIDES; p++) if (!existsSync(join(DIR, `slide-${p}.jpg`))) { console.error(`Missing slide-${p}.jpg`); process.exit(1); }

// The decks this script adds (--deck, default "pitch").
const DECKS = {
  // The Education pitch deck (21 Dec 2026).
  pitch: {
    id: 'deckedupitch', seed: 'add-deck-edu-pitch', stem: 'yondr-education-pitch-deck', out: 'deck-edu-pitch',
    title: 'Yondr Education Pitch Deck',
    description: `The Education pitch deck as it stands in the Deck Builder (the published template, December 2026): ${SLIDES} slides, `
      + 'from "Be Here Now." through discovery, what a phone free school gives back, implementation and support, to "Thank you!". '
      + 'The rep-only guide slides are left out. Draft for review: see it slide by slide or all slides at once, choose a slide and '
      + 'click on it to comment.',
    useWhen: 'Reviewing the deck\'s story, design and wording, and commenting on any slide',
    dont: [
      'Presenting or sending from these images: sellers build their deck in the Deck Builder, where the audience details are filled in',
      'Reading the bracketed placeholders ([INSERT XX: …], [School], [State Name], XXXXXXXX) as final copy: the Deck Builder fills or flags them for each audience',
    ],
    tags: ['deck', 'pitch deck', 'education', 'k-12', 'schools', 'phone free', 'sales', 'be here now', 'design review'],
    version: 'Deck Builder template, version 2 (December 2026)', note: 'Deck Builder template version 2, December 2026, for review', sort: 1,
  },
  // The stakeholder feedback review of the pitch deck (owner, 22 Dec 2026: "Add this deck for separate review"): its own
  // asset, so its comments stay apart from the pitch deck's.
  review: {
    id: 'deckedureview', seed: 'add-deck-edu-review', stem: 'yondr-education-pitch-deck-feedback-review', out: 'deck-edu-review',
    title: 'Yondr Education Pitch Deck: feedback review',
    description: `Stakeholder feedback on the Education pitch deck and what changed (review of 21 December 2026): ${SLIDES} slides. `
      + 'The changes made, each with the feedback, what changed and the slide before and after; the slides waiting on more input, '
      + 'each with its comment and a question for the team; and four small fixes to confirm. Draft for review: see it slide by '
      + 'slide or all slides at once, choose a slide and click on it to comment.',
    useWhen: 'Answering the open questions and confirming the changes to the Education pitch deck',
    dont: [
      'Sharing outside Yondr: it quotes internal feedback and names colleagues',
      'Using its before and after slides as the deck: the pitch deck itself is its own asset (Yondr Education Pitch Deck)',
    ],
    tags: ['deck', 'pitch deck', 'education', 'feedback', 'review', 'internal'],
    version: 'Feedback review, 21 December 2026', note: 'Feedback review of 21 December 2026, for comments', sort: 2,
  },
};
const D = DECKS[opt('--deck') || 'pitch'];
if (!D) { console.error(`Unknown --deck (${Object.keys(DECKS).join(', ')})`); process.exit(1); }
const ID = D.id;
const SEED = D.seed;
const STEM = D.stem;
const TITLE = D.title;
const DESCRIPTION = D.description;
const USE_WHEN = D.useWhen;
const DONT_USE = D.dont.join('\n');
const TAGS = D.tags;
const OUT = join(ROOT, '.seed', D.out);
mkdirSync(OUT, { recursive: true });

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const uploadId = (seed) => Array.from(createHash('sha256').update(`${SEED}|${seed}`).digest().subarray(0, 16), (b) => ALPHABET[b % ALPHABET.length]).join('');
const keyOf = (id, role, name) => `u/${id.slice(0, 2)}/${id}/${role}-${name}`;

const sql = [];
const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const insert = (table, row) => sql.push(`INSERT OR IGNORE INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`);
const auditOnce = (action, target, detail) => sql.push(`INSERT INTO audit (at, actor, action, target, detail) SELECT ${q(NOW)}, ${q(BY)}, ${q(action)}, ${q(target)}, ${q(JSON.stringify(detail))} WHERE NOT EXISTS (SELECT 1 FROM audit WHERE action = ${q(action)} AND target = ${q(target)});`);
const objects = [];

// Pillow: WebP slides, the thumbnail, and the PDF (each slide at 144 dpi = 13.33 × 7.5 in, 16:9).
const PY = `import sys, json
from PIL import Image
src, out, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
pages = [Image.open(f"{src}/slide-{p}.jpg").convert("RGB") for p in range(1, n + 1)]
res = {"pages": []}
for i, im in enumerate(pages, 1):
    im.save(f"{out}/slide-{i}.webp", "WEBP", quality=88, method=6)
    res["pages"].append([im.width, im.height])
t = pages[0].copy(); t.thumbnail((640, 640), Image.LANCZOS); t.save(f"{out}/thumb.webp", "WEBP", quality=84, method=6)
res["thumb"] = [t.width, t.height]
pages[0].save(f"{out}/${STEM}.pdf", "PDF", save_all=True, append_images=pages[1:], resolution=144.0)
print(json.dumps(res))`;
const made = JSON.parse(execFileSync('python3', ['-I', '-c', PY, DIR, OUT, String(SLIDES)], { encoding: 'utf8' }));
const pdfPath = join(OUT, `${STEM}.pdf`);
const pdf = readFileSync(pdfPath);

const file = (role, name, type, path) => ({ id: uploadId(`${role}|${name}`), role, name, type, path, size: readFileSync(path).length });
const up = {
  original: file('original', `${STEM}.pdf`, 'application/pdf', pdfPath),
  thumb: file('thumb', `${STEM}-thumb.webp`, 'image/webp', join(OUT, 'thumb.webp')),
  preview: file('preview', `${STEM}-slide-1.webp`, 'image/webp', join(OUT, 'slide-1.webp')),
};
for (let p = 2; p <= SLIDES; p++) up[`page${p}`] = file('file', `${STEM}-slide-${p}.webp`, 'image/webp', join(OUT, `slide-${p}.webp`));
for (const u of Object.values(up)) {
  u.key = keyOf(u.id, u.role, u.name);
  objects.push([u.key, u.path, u.type]);
  insert('uploads', { id: u.id, key: u.key, r2_upload_id: null, name: u.name, type: u.type, size: u.size, parts: '[]', status: 'used', created_by: BY, created_at: NOW, completed_at: NOW });
}
const [width, height] = made.pages[0];
const vid = `v${ID}`;
insert('assets', {
  id: ID, type: 'deck', title: TITLE, description: DESCRIPTION, status: 'draft', feedback_open: 1, family: null, variant: null,
  current_version_id: vid, use_when: USE_WHEN, dont_use: DONT_USE, best_on: '[]', colors: '[]', color_names: '',
  meta: JSON.stringify({ pages: SLIDES, format: `16:9, ${SLIDES} slides`, version: D.version, owner: 'Yondr marketing' }),
  verticals: JSON.stringify(['education']), orientation: 'landscape', width, height,
  format: 'application/pdf', is_vector: 0, has_alpha: 0, sha256: sha(pdf), featured: 0, sort: D.sort,
  created_by: BY, created_at: NOW, updated_by: BY, updated_at: NOW,
});
insert('asset_versions', {
  id: vid, asset_id: ID, version: 1, original_key: up.original.key, original_name: up.original.name, original_type: 'application/pdf',
  original_size: pdf.length, preview_key: up.preview.key, thumb_key: up.thumb.key, width, height, sha256: sha(pdf),
  note: D.note, created_by: BY, created_at: NOW,
});
for (let p = 1; p <= SLIDES; p++) {
  const u = p === 1 ? up.preview : up[`page${p}`];
  const [w, h] = made.pages[p - 1];
  insert('asset_files', { id: `${ID}p${p}`, asset_id: ID, kind: 'page', label: `Slide ${p}`, key: u.key, name: u.name, type: 'image/webp', size: u.size, meta: JSON.stringify({ page: p, width: w, height: h, version: vid }), sort: p, created_by: BY, created_at: NOW });
}
for (const t of TAGS) insert('asset_tags', { asset_id: ID, tag: t });
auditOnce('asset.create', ID, { title: TITLE, type: 'deck', status: 'draft', note: 'added as draft for review' });
auditOnce('asset.feedback_open', ID, {});
console.log(`${ID}: ${TITLE} · ${SLIDES} slides · ${width}×${height} · PDF ${(pdf.length / 1048576).toFixed(2)} MB`);

const sqlFile = join(OUT, `add-${D.out}${STAGING ? '-staging' : ''}.sql`);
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
