# Yondr Asset Library

The Yondr digital asset management system at **https://assets.overyondrdev.com**, a portal of the
[Yondr Dev Portal](https://overyondrdev.com/). Staff find the right logo, font or photo, see how to use it, and
download it in the size and format they need; the brand team uploads, reviews and publishes assets and sees what
people use and can't find.

Platform rules (sign-in, hosts, deploys): the [overyondrdev.com Handbook](https://github.com/Overyondrdev/overyondr-website-v1/blob/main/docs/handbook/README.md)
and [docs/PLATFORM.md](https://github.com/Overyondrdev/overyondr-website-v1/blob/main/docs/PLATFORM.md) in
`overyondr-website-v1`.

## What it does

| For | Features |
| --- | --- |
| Everyone (Viewer) | Home with hero search and instant suggestions; category pages (Logos, Typography, Photography live; Icons & graphics, Templates, Video, Product shots, Documents appear as soon as assets of that type exist); filters (works on light/dark, colour, orientation, collection, tags, format, "no students"), sort, grid/list, keyboard-navigable grid; collections; search across names, tags, descriptions, colours and collections |
| | Asset pages: big preview on Paper / Dark Green / Off-White / Black / White / Lichen / checkerboard; **Use this when… / Don't use it for…**; **Best on**; clear space and minimum size (logos; links to the Logo guidelines); colour codes with copy buttons; credit, rights holder, allowed uses, rights expiry, students/consent note; details; other colours of the logo / same collection |
| | **Download panel**: presets (Web, Social square 1080×1080, Story 1080×1920, LinkedIn 1200×627, Slide 1920×1080, Email header 600 wide, Print/original); custom size in px, %, inches or mm at a chosen dpi, with locked proportions; fit (fit inside / fill & crop around the focal point / pad with a colour); format (SVG, PNG, JPG, WebP, AVIF); transparent or brand-colour background; quality; shows the output size and estimated file size first; **Download original** always |
| | Typography: live type tester (your text, size, weights, italic, dark background, all weights), characters, guidance, licence, family ZIP (desktop variable TTFs + web WOFF2s + OFL), web embed snippets (Google Fonts, self-host, CSS) |
| | My downloads; "Can't find it?" requests (and My requests) |
| Contributor | Bulk import (files and whole folders), edit own drafts, submit for review, new versions, extra files (EPS/PDF/AI/PNG lockups) |
| Brand admin | Review & approve (bulk edit titles, tags, rights; bulk approve), edit any asset, archive/restore, collections, requests inbox, **Insights**, People & roles, usage |
| Owner | Everything, plus Settings (the monthly transformation cap) and owners |

## How resizing works (Cloudflare Images)

- **Photos** are resized and converted on the server by **Cloudflare Images** through the Worker's Images binding
  (`env.IMAGES`, `src/render.js`). Input: the version's web master if it has one, else the original (JPEG, PNG, WebP,
  GIF, TIFF, HEIC; at most **20 MB**, the binding's input limit). Bounds: 8,000 px a side; formats JPEG, PNG, WebP,
  AVIF; fit contain/cover/pad; focal point for cover; quality 30–100.
- **Every derivative is cached in R2** (`renditions/<asset>/<version>/<sha256 of the parameters>`, table
  `renditions`), so each unique size is transformed (and paid for) **once**; later downloads stream from R2.
- **Logos (SVG)** are rasterised **in the browser** (canvas) at exactly the requested pixels, transparent or on a brand
  colour: Cloudflare does not resize SVG, and this costs nothing. The SVG itself and any uploaded EPS/PDF/AI masters
  download as they are (there is no vector→PDF/EPS conversion).
- **Previews and thumbnails** are made in the browser at upload time (WebP), so browsing never uses transformations.

### Usage guard (cost cap)

Cloudflare includes 5,000 unique transformations a month, then about $0.50 per 1,000. The Worker counts every **new**
derivative per calendar month (UTC) in `transform_usage`:

- Brand admins see the count on Insights and Settings, and a **warning banner from 80 %** (`transform_warn_pct`).
- At **100 % of the cap** (`TRANSFORM_MONTHLY_CAP` in `wrangler.jsonc`, default 5,000; the owner-set value in
  Settings wins) **no new derivatives are made**: people get a clear message; cached sizes and originals still
  download. An **Owner** raises the cap in Settings (audited). Refusals are counted too.
- **For Yondr Ops**: `GET /api/ops/usage` with header `X-Ops-Token: <OPS_READ_TOKEN>` returns
  `{ service, month, transformations, cap, pct, warning, capped, refused, cached_renditions, cached_bytes, generated_at }`
  (no personal data). The endpoint answers 401 until the optional `OPS_READ_TOKEN` secret is set.

## Uploading and bulk import

`/upload` (Contributors and up): drag in files **or whole folders** (or choose them). In the browser, for each file:

1. the real format is detected from the bytes (file names may have no extension);
2. **SHA-256** for duplicate detection (against the library and within the batch; "Upload anyway" is possible);
3. dimensions and EXIF (camera, date taken, lens, artist → credit) are read;
4. a thumbnail (640 px) and preview (2,048 px) are made; when Cloudflare can't resize the original (TIFF, HEIC or
   AVIF, over 20 MB, or over 100 megapixels) a **JPEG web master** (≤ 6,000 px) is made too. TIFFs are decoded by
   `public/js/tiff.js` (no dependency; uncompressed, LZW, PackBits, Deflate; 8/16-bit; RGB(A), grey, palette, CMYK).
   If a file can't be decoded, the original is still uploaded and the asset is flagged **Needs preview**: a Brand admin
   uses "Make one with Cloudflare" (TIFF/HEIC ≤ 20 MB; one transformation) or uploads a JPEG web version. Nothing is
   skipped silently.
5. Upload to R2 through the Worker: up to 20 MB in one request, larger files in **10 MB parts** (multipart, 3 at a
   time, retried, resumable; up to **200 MB** a file).
6. **Folders → collections and tags**: a folder path maps onto the collection whose "import folders" (or name) it
   contains (longest match wins); unmatched folders become new collections (you can change each mapping before
   uploading); folder names become tags. Collection defaults fill rights wording and the students/consent note.
7. Assets are created as **drafts** (or submitted, or published by admins), then reviewed on **Review & manage**.

Seeded collections for the approved photography: Ravenscroft — approved selects / approved images (students note
**on**), Curated stock — Education / Concert & Experience / Home / Commercial / Ambient & Textural, Education —
selects from existing assets, Product shots — Laptop bag / Studio (type *Product shot*). All photo collections default
their rights to "Approved for Yondr marketing use — confirm before external paid use".

## Data

- **D1 `yondr-asset-library`** (`4737d454-1d83-49c4-b5c9-22566efa1d2e`), schema in `src/schema.js` (applied
  automatically; additive only): `assets` (open-ended `type`, guidance, rights, focal point, per-type `meta`),
  `asset_versions`, `asset_files`, `renditions`, `collections`, `asset_collections`, `asset_tags`, `downloads`,
  `searches` (words + result count, no names), `requests`, `uploads`, `roles`, `people_seen`, `audit`, `settings`,
  `transform_usage`.
- **R2 `yondr-asset-library`** (private): `u/…` uploads (originals, thumbnails, previews, masters, extra files),
  `m/…` server-made masters, `renditions/…` cached derivatives, `seed/…` seeded logos and fonts.
- Workflow: Draft → In review → Published → Archived. Nothing is hard-deleted.

## Roles

| Role | Who | Can |
| --- | --- | --- |
| Viewer | every signed-in @overyondr.com person | browse, search, download, request |
| Contributor | given by a Brand admin | + upload, edit own drafts, submit, new versions, extra files |
| Brand admin | given by an Owner or Brand admin | + approve/publish, edit any, archive, collections, requests, Insights, roles |
| Owner | `OWNER_EMAILS` secret, or given by an Owner | + Settings (cap), owners |

Roles are enforced in the Worker (`src/assets.js`, `src/library.js`); the page only hides what you can't do.
People & roles uses the shared directory picker.

## Sign-in and security

- Every request (pages, files, API) checks the Yondr session (`src/yondr-session.js`, an **unchanged copy** of
  `overyondr-website-v1/auth/src/session.js`; CI compares them byte for byte). Signed out: pages 302 to
  `https://auth.overyondrdev.com/login?return=…`, API 401 JSON. Public: `/robots.txt`, `/brand/*`, and the
  token-only `GET /api/ops/usage`.
- Static files are bundled into the Worker (`scripts/build-static.mjs` → `src/static.generated.js`), so they are
  gated too, and deploys work from Claude cloud sessions.
- CSRF: every state change needs `X-Yondr-Assets: 1` and this site's `Origin`. No CORS.
- CSP: `script-src 'self' https://auth.overyondrdev.com`, `connect-src` likewise, no inline scripts or styles.
  Stored files are served with a sandboxing CSP and `nosniff`; anything not an image/PDF/video/audio/font is an
  attachment; SVGs with scripts are refused at import; HTML/XML uploads are stored as `application/octet-stream`.
- `workers_dev` and `preview_urls` are `false`. `DEV_EMAIL` is honoured on localhost only.

## Secrets

| Secret | What | Format |
| --- | --- | --- |
| `OWNER_EMAILS` | Owners (bootstrap; more can be added in People & roles) | comma-separated addresses, e.g. `name@overyondr.com,you@overyondr.com` |
| `OPS_READ_TOKEN` | Optional: lets Yondr Ops read `GET /api/ops/usage` | a long random string |

Set with `npx wrangler secret put OWNER_EMAILS` (or Cloudflare → Workers → yondr-asset-library → Settings →
Variables and Secrets, type **Secret**). Never in `wrangler.jsonc` (the check fails).

## Develop

```sh
npm ci
printf 'DEV_EMAIL="you@overyondr.com"\nOWNER_EMAILS="ada.owner@overyondr.com"\n' > .dev.vars
npm run dev                      # http://localhost:8787 (local D1, R2 and a local Images simulation)
node scripts/seed.mjs --local --logos <folder with the 6 wordmark SVGs>
```

Locally, the footer has an "Act as" switcher (localhost only) to try the roles with fictional people. The local
Images simulation supports resizing and format changes; fit/gravity/background are exact only on Cloudflare.

Checks: `npm run check` (bundle, syntax, Wrangler safety, additive SQL, CSP rules, no personal emails, secret scan),
`npm test` (Worker end-to-end, render rules, TIFF decoder against libtiff-written files, importer helpers),
`npm run deploy:dry`.

## Deploy

`CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=3fac6c19097c5692e17198cffa818085 npm run deploy` (runs the checks and
tests, then `wrangler deploy`). Check https://assets.overyondrdev.com signed out (→ sign-in page) and signed in.
Roll back: Ops → Deploys, or Cloudflare → Workers → yondr-asset-library → Deployments.

Seed (idempotent; this app's own database and bucket): `node scripts/seed.mjs --remote --logos <dir>`.

## Later (hooks left in place)

- Requests → Marketing Requests: `forwardRequest()` in `src/library.js` (`requests.forwarded_to/forwarded_ref`).
- Ops alert on the usage endpoint (`GET /api/ops/usage`).
- More types (icons, templates, video, documents): the data model and importer already take them.
