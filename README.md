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
| Everyone (Viewer) | **Verticals** (below): pick Education, Entertainment or Commercial first; **quick types** under the search (Logos, Decks, Flyers, Videos, Photography, Social, Fonts, Colours, with counts); **links to one asset** with *Copy link* (below); home with hero search and instant suggestions; category pages (Logos, Typography, Photography live; Icons & graphics, Templates, Video, Product shots, Documents appear as soon as assets of that type exist); filters (works on light/dark, colour, orientation, collection, tags, format, "no students"), sort, grid/list, keyboard-navigable grid; collections; search across names, tags, descriptions, colours and collections |
| | Asset pages: big preview on Paper / Dark Green / Off-White / Black / White / Lichen / checkerboard; **Use this when… / Don't use it for…**; **Best on**; clear space and minimum size (logos; links to the Logo guidelines); colour codes with copy buttons; credit, rights holder, allowed uses, rights expiry, students/consent note; details; other colours of the logo / same collection |
| | **Download panel**: presets (Web, Social square 1080×1080, Story 1080×1920, LinkedIn 1200×627, Slide 1920×1080, Email header 600 wide, Print/original); custom size in px, %, inches or mm at a chosen dpi, with locked proportions; fit (fit inside / fill & crop around the focal point / pad with a colour); format (SVG, PNG, JPG, WebP, AVIF); transparent or brand-colour background; quality; shows the output size and estimated file size first; **Download original** always |
| | Typography: live type tester (your text, size, weights, italic, dark background, all weights), characters, guidance, licence, family ZIP (desktop variable TTFs + web WOFF2s + OFL), web embed snippets (Google Fonts, self-host, CSS) |
| | My downloads; "Can't find it?" requests (and My requests, with a link to create a Marketing Request when something has to be made); the Feedback tab |
| Contributor | Bulk import (files and whole folders), edit own drafts, submit for review, new versions, extra files (EPS/PDF/AI/PNG lockups) |
| Brand admin | Review & approve (bulk edit titles, tags, rights; bulk approve), return to draft with a note, edit any asset, archive/restore, collections, requests inbox, **Insights**, People & roles, usage |
| Owner | Everything, plus Settings (the monthly transformation cap, **Require review before publishing**) and owners |

## Verticals, quick types and links to one asset

- **Verticals**: Education, Entertainment, Commercial (`public/js/verticals.js`, shared by the page and the Worker).
  Each asset has zero or more (`assets.verticals`, a JSON array, NULL = none). An asset with **no vertical** is
  **universal** (shown in every vertical), and so are all **logos, fonts and colours**, whatever is stored.
- **Picking one**: on the first visit the home page asks (three cards, plus *Browse everything*). The choice is kept in
  the browser (`localStorage`) and in the address of browse pages (`?v=education`, `?v=all`), and shown in the header
  as a switcher. Home, search, categories, collections (counts; empty ones hidden) and the quick types show that
  vertical plus everything universal. API: `GET /api/catalog?vertical=education`.
- **Setting them** (editors: the uploader on their own drafts, Brand admins on anything; roles unchanged): on the asset
  page (*Manage this asset* → Verticals, saved at once), in *Edit details*, in bulk edit (Review & manage), and on
  upload (defaults to the vertical being browsed). None ticked = every vertical.
- **Quick types** under the search, in this order: Logos (`logo`), Decks (`deck`), Flyers (`flyer`), Videos (`video`),
  Photography (`photo`), Social (`social`), Fonts (`font`), Colours. Each shows its count in the current vertical; a
  type with nothing yet is dimmed and opens a "nothing here yet" page with *Request*. **Colours** (`/c/colours`) is the
  brand palette (Dark Green `#1C300B`, Lichen `#DAFF6B`, Off-White `#F4F9D1`, Off-Black `#1E1E1E`) with HEX and RGB
  copy buttons, plus any uploaded `colour` assets. CMYK and Pantone values aren't recorded in the codebase, so they are
  not shown until the brand team supplies them.
- **Links to one asset**: `https://assets.overyondrdev.com/a/<id>/<slug>` (the slug is the title, for people; only the
  id matters, so older `/a/<id>` links and renamed assets keep working, and the page switches the address to the full
  link). *Copy link* is next to the title on every asset page and on each tile. Signed out, the link goes to the Yondr
  sign-in with `return=<the full link>` and comes straight back to the asset (path URLs, no `#`). Someone who can't see
  the asset (not published, rights ended, archived, unknown) gets a clear *This asset isn't available* page.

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
7. Assets are created as **drafts** (or submitted, or published by admins unless review is required), then reviewed on
   **Review & manage**.

Seeded collections for the approved photography: Ravenscroft — approved selects / approved images (students note
**on**), Curated stock — Education / Concert & Experience / Home / Commercial / Ambient & Textural, Education —
selects from existing assets, Product shots — Laptop bag / Studio (type *Product shot*). All photo collections default
their rights to "Approved for Yondr marketing use — confirm before external paid use".

## Data

- **D1 `yondr-asset-library`** (`4737d454-1d83-49c4-b5c9-22566efa1d2e`), schema in `src/schema.js` (applied
  automatically; additive only): `assets` (open-ended `type`, guidance, rights, focal point, per-type `meta`,
  `verticals`),
  `asset_versions`, `asset_files`, `renditions`, `collections`, `asset_collections`, `asset_tags`, `downloads`,
  `searches` (words + result count, no names), `requests`, `uploads`, `roles`, `people_seen`, `audit`, `settings`,
  `transform_usage`.
- **R2 `yondr-asset-library`** (private): `u/…` uploads (originals, thumbnails, previews, masters, extra files),
  `m/…` server-made masters, `renditions/…` cached derivatives, `seed/…` seeded logos and fonts.
- Workflow: Draft → In review → Published → Archived. Nothing is hard-deleted. `notify_log` records who was emailed
  about what (for the "at most once" rules below); `settings` also holds `job:daily` (the day the daily jobs last ran).

## Review before publishing (owner setting)

**Settings & usage → Require review before publishing** (`require_review`, owners only, audited). **Off by default**,
which is how the library has always worked: a Brand admin can publish a draft directly, or upload straight to
Published. **On**: every asset goes through **In review** first. A Brand admin submits their own draft like anyone else,
"Approve & publish" only works on assets In review (the API answers 400 for a draft), and uploads marked "Publish
straight away" go to In review instead (the option is hidden). Assets already published stay published.

## Notifications (email)

Sent by `src/notify.js` through **Resend** (the platform's email service; overyondr-website-v1 docs/PLATFORM.md §6),
from **"Yondr Asset Library" <assets@overyondrdev.com>**, one email per person, replies going to the person who acted.
The library has no in-app inbox: the counts in the menu (Review & manage, Asset requests) are the in-app side.

| When | Who is told |
| --- | --- |
| An asset is submitted for review (or uploaded as "Submit for review") | Brand admins and owners (at most one email per person submitting every 15 minutes; it says more may follow) |
| Someone asks for an asset ("Can't find it?") | Brand admins and owners |
| An asset is published | Its uploader (one email for a bulk approval) |
| An asset is returned to draft | Its uploader, with the Brand admin's note |
| A request gets a new reply, or is marked done / declined | The person who asked |
| A published asset's rights end within **14 days** | Its uploader, Brand admins and owners: once per asset and expiry date, one email per person listing them |

Nobody is emailed about their own action. **Email is off until the owner adds the key**: `EMAIL_ENABLED` is `"on"` in
`wrangler.jsonc`, but nothing is sent while the `RESEND_API_KEY` secret is missing (Settings & usage → Email
notifications shows which). Turning it on later doesn't send a backlog: every notification is logged in `notify_log`
whether or not it was sent. **Owner steps**: Resend → API Keys → *Create API key*, permission **Sending access**, domain
`overyondrdev.com`, name `yondr-asset-library` → Cloudflare → Workers → yondr-asset-library → Settings → Variables and
Secrets → *Add*, type **Secret**, name `RESEND_API_KEY` (or `npx wrangler secret put RESEND_API_KEY`). If work inboxes
don't receive the emails, Google Workspace needs `overyondrdev.com` on its approved-senders list (IT: Admin console →
Gmail → Spam).

**Daily jobs** (`src/daily.js`): the library has no cron trigger (the account's cron triggers are kept for other tools),
so the rights-expiry check runs once per UTC day on the first API request of the day, in the background. A row in
`settings` (`job:daily`) makes sure only one request a day runs it.

## "Can't find it?" and Marketing Requests

Requests stay in the library's own queue: Brand admins answer them on **Asset requests** (status, reply, the asset that
answers it). When something has to be **made** (a shoot, a design), people continue in Marketing Requests
(requests.overyondrdev.com): the request dialog links to it, and each open request has **Create a marketing request**,
a link that starts a new request of the closest type (`/new/<type>?title=…`; Marketing Requests starts the draft with
that title, at most 160 characters; photo and product shots →
Photography, video → Video, icons → Graphic design, everything else → Brand files or templates; `marketingRequestUrl`
in `src/library.js`). A Brand admin can note the Marketing Requests ref (`MR-1042`) on the library request
(`forwarded_to` / `forwarded_ref`); the requester then sees the link. There is no server-to-server forwarding: Marketing
Requests has no service binding or internal API, and its API accepts only the person's own session with its CSRF rule.

## Feedback

The **Feedback** tab is the Yondr feedback tool (`<script src="https://feedback.overyondrdev.com/widget.js"
data-project="assets">` in `public/index.html`), with the library's own feedback types and "Which part?" list (in
`Overyondrdev/yondr-feedback`). **On an asset page the widget knows the asset**: `YondrFeedback.setAsset(<id>, <title ·
variant>)` (`feedbackAsset` in `public/js/core.js`), so feedback carries `asset`, `asset_label` and the asset's link as
its page address; the router clears it on every other page. The feedback admin shows the asset and links to it. The page's CSP allows `https://feedback.overyondrdev.com` for scripts, connections,
images and fonts, and inline styles (the widget styles its Shadow DOM); this app's own markup still has no inline
scripts or styles. Ops' auto-fix triage maps the project `assets` to this repository.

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
- CSP: `script-src 'self' https://auth.overyondrdev.com https://feedback.overyondrdev.com`, `connect-src` likewise,
  `style-src 'self' 'unsafe-inline'` (for the feedback widget only); no inline scripts, and no inline styles in this
  app's markup (`npm run check`).
  Stored files are served with a sandboxing CSP and `nosniff`; anything not an image/PDF/video/audio/font is an
  attachment; SVGs with scripts are refused at import; HTML/XML uploads are stored as `application/octet-stream`.
- `workers_dev` and `preview_urls` are `false`. `DEV_EMAIL` is honoured on localhost only.

## Secrets

| Secret | What | Format |
| --- | --- | --- |
| `OWNER_EMAILS` | Owners (bootstrap; more can be added in People & roles) | comma-separated addresses, e.g. `name@overyondr.com,you@overyondr.com` |
| `OPS_READ_TOKEN` | Optional: lets Yondr Ops read `GET /api/ops/usage` | a long random string |
| `RESEND_API_KEY` | Email notifications (README "Notifications"); until it is set, nothing is sent | a Resend API key with **Sending access** to `overyondrdev.com` |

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

Checks: `npm run check` (bundle, syntax, Wrangler safety, additive SQL, CSP rules, no personal emails, secret scan,
staging guard rails), `npm test` (Worker end-to-end, render rules, TIFF decoder against libtiff-written files, importer
helpers, notifications and the review setting, the staging twin), `npm run deploy:dry`.

## Staging

**https://staging-assets.overyondrdev.com** is the staging twin: Worker `yondr-asset-library-staging` (`env.staging` in
`wrangler.jsonc`), its own D1 `yondr-asset-library-staging` and R2 `yondr-asset-library-staging`, fictional people
only, a red **STAGING · test data** ribbon on every page. **Every change goes there first** (`npm run deploy:staging`),
then the end-to-end tests run, then it goes live. Everything staging-only is in `src/staging.js`, behind
`STAGING = "1"` (only `env.staging` sets it; `npm run check:staging` fails the build if production ever gets it).

- **Sample library**: the seed's collections, the six wordmark colourways and the two typefaces (`scripts/seed-data.mjs`,
  shared with `scripts/seed.mjs`; files from `public/brand`), plus small generated samples across the three verticals (photos, decks and flyers as one-page PDFs, social posts; one In review,
  one whose rights end in 7 days). Never production files. `npm run seed:staging` (needs a CI key) empties staging and
  loads it again.
- **Test people** (`src/test-people.js`): Val Viewer, Colin Contributor, Bea Brand-admin, Oscar Owner (a D1 owner).
- **Test sign-in**: a `yondr_test_session` cookie for those people only, signed with a staging-only key
  (`STAGING_TEST_JWK` / secret `STAGING_TEST_PRIVATE_JWK`) and checked with the unchanged `src/yondr-session.js`.
  `POST /__staging/test-login` hands one out to the tests (CI key) or to a real owner (**Staging tools** →
  *Try it as someone else*, 2 hours). The live library has no `STAGING`, so it never accepts one.
- **No email**: everything the library would send is kept in the **Outbox** (`/__staging/outbox`).
- **Cloudflare Images**: the same account allowance as the live library, so staging's cap is **100** new sizes a month
  (`npm run check` refuses more). The end-to-end tests make one a run.
- **Tools** (`/__staging/`): owners signed in with their own account create and revoke CI keys and act as a test person.
  `POST /__staging/reset`, `/__staging/fixture` and `/__staging/run-daily` need a CI key. In production every
  `/__staging/` path is a 404.
- Staging secrets (`npx wrangler secret put NAME --env staging`): `STAGING_TEST_PRIVATE_JWK`, `OWNER_EMAILS`. Never
  `RESEND_API_KEY`.

**End-to-end tests** (`e2e/`, Playwright): `journey.spec.mjs` (viewer search + custom-size download, contributor upload
→ submit, Brand admin approves → visible to viewers, rights expiry warning and hiding, "Can't find it?" and its answer,
the review setting) and `permissions.spec.mjs` (each role through the API and UI, signed out, the live site refusing a
test session), `verticals.spec.mjs` (first-visit vertical picker → quick types with counts → an asset → Copy link → the link signed out → sign-in → back on the asset; "not available"; the feedback widget's payload carries the asset, with its API answered by the test so nothing reaches the live feedback tool) and `layout.spec.mjs` (the layout check below). `STAGING_TEST_SESSION_KEY=… npm run e2e:staging` (in a Claude cloud session also `NODE_USE_ENV_PROXY=1`).
**Layout check** (`e2e/layout.mjs`, run by `layout.spec.mjs` on the key pages at 375, 768 and 1280 px): no
horizontal scroll; no text on an image, canvas, svg or preview area (`data-preview`) inside the same card or tile;
no heading, label, button or link clipped without an ellipsis; nothing to press or read in the strip at the right edge
where the feedback tab sits. It measures boxes, not pixels, so it is deterministic. The rule behind it (handbook 13):
previews and text never overlap, and pages leave room for the feedback tab (`--tab-room` in `public/app.css`). The
helper (`e2e/layout.mjs`) is a byte-identical copy of the canonical overyondr-website-v1 `scripts/layout.mjs` (change it there first); it also checks *spill* (nothing sticks out of its card).
The workflow `.github/workflows/e2e-staging.yml` runs them after each staging deploy, on weekday mornings and on demand;
it is skipped with a notice until the repository secret exists. **The one owner step**: open
https://staging-assets.overyondrdev.com/__staging/ signed in with your own account → **Create a CI key** → GitHub →
Settings → Secrets and variables → Actions → New repository secret `STAGING_TEST_SESSION_KEY`, paste.

## Deploy

Staging first: `CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=3fac6c19097c5692e17198cffa818085 npm run deploy:staging`,
then the end-to-end tests. Live: `CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=3fac6c19097c5692e17198cffa818085 npm run deploy` (runs the checks and
tests, then `wrangler deploy`). After merging, deploy `main` to staging again so the twin matches live. Check https://assets.overyondrdev.com signed out (→ sign-in page) and signed in.
Roll back: Ops → Deploys, or Cloudflare → Workers → yondr-asset-library → Deployments.

Seed (idempotent; this app's own database and bucket): `node scripts/seed.mjs --remote --logos <dir>`.

## Later (hooks left in place)

- Ops alert on the usage endpoint (`GET /api/ops/usage`).
- More types (icons, templates, video, documents): the data model and importer already take them (the importer guesses
  `deck` for .pptx/.key or "deck/presentation/slides" in the name, `flyer` for "flyer/one-pager").
