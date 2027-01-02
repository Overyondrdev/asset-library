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
| Everyone (Viewer) | **Home** (below): exactly three sections, **Featured assets**, **Your collections**, **Browse assets** (search, quick types, filters, sort incl. **Recently added**); **verticals** (below): pick Education, Entertainment or Commercial first; **quick types** (Logos, Decks, Flyers, Videos, Photography, Social, Fonts, Colours, with counts); **links to one asset** with *Copy link* (below); category pages; filters (recently added, works on light/dark, colour, orientation, collection, tags (folded under *Show tags* until someone opens it or picks one; on an asset page they sit under *N tags*: tags are for finding, not reading, owner 19 Dec 2026), format, "no students"), sort (Most used, Recently added, A–Z), grid/list, keyboard-navigable grid; search across names, tags, descriptions, colours and collections |
| | **Asset pages** (below): big preview on Paper / Dark Green / Off-White / Black / White / Lichen / checkerboard; *Copy link*, **Add to my collection**, **Brand guidelines** (a modal); **Use this when… / Don't use it for…**; **Best on**; clear space and minimum size (logos); colour codes with copy buttons; credit, rights holder, allowed uses, rights expiry, students/consent note; details (verticals read-only); other colours of the logo / same collection |
| | **One download panel** per asset, with choices that suit it and one Download button with a plain summary (e.g. "PNG · 2,000 × 472 px · transparent"); below |
| | Typography: the **brand type hierarchy** (Exposure and Milling from 205TF: H1, H2, sub head / eyebrow, body, buttons, drawn in the fonts themselves; licensed, so never downloadable), then the open-licence fonts (Fraunces, Inter Tight) with the live type tester (your text, size, weights, italic, dark background, all weights), characters, guidance, licence; their download panel offers the family ZIP, a desktop font, a web font (WOFF2) and the web embed code |
| | **My collections** (personal, private), My downloads; "Can't find it?" requests (and My requests, with a link to create a Marketing Request when something has to be made); the Feedback tab |
| Contributor | Bulk import (files and whole folders), edit own **drafts**, submit for review / withdraw |
| Brand admin | The review queue: review & approve (bulk edit titles, tags, rights of drafts and items in review; bulk approve), return to draft with a note; **feature assets on the home page**; **Manage asset** (versions, extra files, editing published and archived assets, verticals, focal point, unpublish, archive, restore; bulk Archive); curated collections, requests inbox, **Insights**, People & roles (Contributors only; admin access is read-only), usage |
| Owner | Everything, plus **who is a Brand admin or owner**, **Brand guidelines**, Settings (the monthly transformation cap, **Require review before publishing**, **Who manages assets**) |

## Home page

**The header** (the UI kit's light Mist band since 12 Dec 2026; [Look and navigation](#look-and-navigation-the-ui-kit)):
*Find brand assets*, the search (quick matches as you type; Enter or the arrow shows the results in Browse assets, which
the same search filters, `?q=`; `/` focuses it), the verticals as chips with counts (Everything, Education,
Entertainment, Commercial) and the **quick types** with counts for the vertical (Logos, Decks, Flyers, Videos,
Photography, Social, Fonts, Colours). Then exactly three sections, in this order (owner's request, Dec 2026):

1. **Featured assets**: published assets a Brand admin or owner flagged (`assets.featured`, with `featured_at` /
   `featured_by`), most recently featured first. Set in **Review & manage** (select → *Feature on home* / *Stop
   featuring*) or in Manage asset. With none, Brand admins see a one-line empty state ("Feature assets from Manage");
   viewers don't see the section.
2. **Your collections**: the signed-in person's own collections (below), with a one-line empty state.
3. **Browse assets**: driven by the header's search (no second search or quick types here), filters (incl. **Recently added**: the last 30 days), sort (Most
   used, **Recently added**, A–Z) and grid/list, in the current vertical. `public/js/rules.js` has the sort and
   "Recently added" rules (tested in `test/rework.test.js`).

The older Browse by type cards, Featured collections, Most used, Recently added and tips sections are gone from home.

## Asset pages and the download panel

One calm **Download** panel per asset (`public/js/detail.js` `downloadPanel`, `fontPanel`), with smart defaults, one
primary **Download** button and a summary of exactly what you'll get.

**What's it for? comes first** (owner, 31 Dec 2026: "The danger here is that they download and print the wrong files
with the wrong guidelines. We want to give them the right file to make them successful."). Nothing downloads until the
person says what it's for; the answer picks the file, format and size, says why, warns against the usual mistake (a
PNG or JPG sent to a printer, a resized web copy printed large, a print file emailed) and links this asset's brand
guidelines. The choices below stay under **Change the file**.

| Asset | Uses | Recommends |
| --- | --- | --- |
| Logo | Professional printing · Office printer · Website or email · Slides or documents · Social media · Video or motion | the print alternate (or the SVG) · PNG 2,000 px on white · PNG 1,000 px transparent · PNG 2,000 px transparent · 1080 square on its best background · PNG 2,000 px transparent |
| Photo | Professional printing · Office printer · Website · Email · Slides or documents · Social media | the original (with how large it prints at 300 dpi) · JPG up to 3,000 px · JPG 1,600 px · JPG 600 px · 1920 × 1080 · 1080 square |
| Files (flyers, decks, documents) | Printing · On screen · Editing it (when there's an editable file) | the alternate whose label or purpose says print / web / editable, else the original (with "no print-ready file yet: ask the brand team" when there isn't one) |


| Asset | Choices | Default |
| --- | --- | --- |
| Logo (SVG) | **Colour** (the other colourways, as links), **Format** PNG / JPG / SVG + approved alternate files (e.g. "PDF (print)"), **Size** Small 500 / Medium 1000 / Large 2000 px wide, Social square, Slide, Custom, **Background** transparent or a brand colour | PNG · 2,000 px wide · transparent |
| Photo (and other images Cloudflare can resize) | **Format** JPG / PNG / WebP / Original + alternates, **Size** Web 1600, Social square, Story, LinkedIn, Slide, Email header, Custom (px, inches or mm at a dpi) | JPG · Web (1600 px wide, never upscaled) |
| Deck, flyer, video, social, documents | The original file + approved alternates | The original |
| Font | Whole family (ZIP), Desktop font (pick the file), Web font (pick the weight, WOFF2), Web embed code (Google Fonts / self-host / CSS, *Copy code*) | The family ZIP |

*Fine-tune* (folded away) has fit (fit inside / fill & crop around the focal point / pad), clear space around a logo
and quality. Logos are rasterised in the browser; photos through Cloudflare Images with the cost guard below
(`getOrCreateRendition`; nothing else calls `env.IMAGES`). **Approved alternates** are an asset's extra files (owners
add and remove them in Manage asset); the font weights are offered by the font panel instead.

Also on the page: *Copy link*, **Add to my collection** and **Brand guidelines**. **Manage** (owner, 1 Jan 2027: *"I
should be able to manage the asset right from the asset view in the library if I am an owner"*; replaces the 8 Dec 2026
"no Manage button"): for whoever may manage the asset (owners, and Brand admins unless the owner setting says owners
only), a panel on the asset page itself (`public/js/manage-panel.js`) with its status and the actions it allows (Approve &
publish, Return to draft, Unpublish, Archive, Restore, Open or close for feedback, Feature on home), **Upload a new
version** (a PDF builds its slides; select the PowerPoint too for speaker notes), Versions and **Edit details &
guidance**; *Extra files, verticals and guidelines* opens the full Manage asset page, also reached from **Review &
manage** and **Manage this asset** in the review toolbar's ⋯ menu. Drafts and items in review also show their review
buttons in the status banner (Edit details, Submit for review, Withdraw, Approve & publish, Return to draft).

## Manage asset (Brand admins and owners)

`/manage/asset/<id>`, reached from the asset page (*Manage*) and from Review & manage (*Manage* on each row): status
(approve, return, unpublish, archive, restore) and the Featured flag; *Edit details & guidance*; verticals; focal point
(photos); a web preview for files without one; **Versions** (history, *Make current*, *Upload a new version*);
**Extra files** (the approved alternates shown in the download panel; *Remove* archives, never deletes); this asset's
**Brand guidelines** (shown to Brand admins; only owners add or edit them). `GET /api/manage/assets/<id>` answers 403 to
anyone else. None of it is on the asset page; the review's ⋯ menu links to it for Brand admins and owners.

**Who manages assets** (owner's decision, Dec 2026: Brand admins and owners, off the asset page; `src/assets.js`
`canManage` / `canEdit`). The owner setting **Who manages assets** (`asset_managers`, Settings & usage, audited) can
narrow it: **Brand admins and owners** (default) or **Owners only**.

| | Brand admins and owners (default) | Owners only |
| --- | --- | --- |
| Versions, extra files, unpublish, archive, restore (incl. bulk Archive), Manage asset | Owners, Brand admins | Owners |
| Edit details of a published or archived asset (incl. verticals, focal point) | Owners, Brand admins | Owners |
| Edit details of a draft / item in review | Owners, Brand admins; the uploader on their own **draft** | The same |
| Submit / withdraw, approve / return, upload, review queue, feature on home | As before | As before |
| Brand guidelines | Owners | Owners |

Contributors and viewers get 403 from all of it. The uploader can still attach a preview or web master to their own
upload (`/versions/<v>/derivatives`, `/master`), so uploads finish as before; they can't add versions or extra files.
The earlier setting **Only owners manage assets** (`owner_only_management`, from #9) is retired: it is no longer read
or offered, and a stored row of it is harmless (kept, never deleted). `/api/me` still answers `owner_only_management`
(true only with **Owners only**) for pages opened before the change, next to `asset_managers` (`admins` / `owners`).

## Brand guidelines

**Brand guidelines** on every asset page opens a modal (native `<dialog>`: focus kept inside, Esc closes, labelled by
the asset's name) with the guidelines for that asset: its **own** guidelines if it has any, else those of its curated
**collection**, else those for every asset of its **type** (`GET /api/assets/<id>/guidelines` → `{ level, items }`,
`src/guidelines.js`). None → "Coming soon · Guidelines for this asset are on their way." and *Ask the brand team*.

- **Data**: D1 `guidelines` (scope `asset` / `collection` / `type`, `scope_key`, title, body, links, example images,
  source, updated_by/at; archived, never deleted). The body is plain text ("## " heading, "- " bullet) rendered escaped:
  no HTML from the database. Links must be `https://`; example images are library assets, shown only to people who
  can see them.
- **Owners edit them**: **Brand guidelines** in the sidebar (`/manage/guidelines`, all of them; add for a type, a
  collection or one asset) and the Brand guidelines card in Manage asset. `POST /api/guidelines`,
  `PATCH /api/guidelines/<id>` (incl. `{ archive: true }`) answer 403 to anyone else.
- **Seeded only from existing material** (`src/guidelines-seed.js`, applied once by the schema code, never overwriting
  an owner's edit): logos (the colourway and photo rules on the logo pages, clear space and minimum size → the Logo
  guidelines PDF), fonts (Exposure and Milling from 205TF and the type hierarchy, from the brand guidelines' Typography
  pages, `gltypefont205`; the earlier Fraunces / Inter Tight guideline `gltypefont` is archived once, only if no owner
  edited it, `RETIRED_GUIDELINES`), colours (the palette), photos
  (the "Check photo rights" and "Download the size you need" tips). Decks, flyers, social, video and the rest show
  "Coming soon" until owners add guidelines from the brand guidelines or the brand team. Never invent rules.

## Personal collections

**Add to my collection** (asset pages and each tile's ⋯ menu) ticks the person's collections or creates one. They
are on the home page (Your collections) and in **My collections** (`/my-collections`, `/my-collections/<id>`: rename,
remove). Private: D1 `user_collections` and `user_collection_items`, every query keyed by the person's email, so
someone else's collection answers 404 (`src/mine.js`, `/api/my/collections…`). Removing a collection archives it;
removing an asset deletes only the link. Assets that are later archived or expire drop out of the list.

The brand team's **curated collections** (`collections`) are unchanged: not on home any more, still a Browse filter,
and `/collections` and `/collections/<slug>` still work (linked from My collections as "Curated collections").

## Verticals, quick types and links to one asset

- **Verticals**: Education, Entertainment, Commercial (`public/js/verticals.js`, shared by the page and the Worker).
  Each asset has zero or more (`assets.verticals`, a JSON array, NULL = none). An asset with **no vertical** is
  **universal** (shown in every vertical), and so are all **logos, fonts and colours**, whatever is stored.
- **Picking one**: on the first visit the home page asks (three cards, plus *Browse everything*). The choice is kept in
  the browser (`localStorage`) and in the address of browse pages (`?v=education`, `?v=all`), and shown in the
  sidebar (its coloured square under **Verticals** is selected; `color` in `public/js/verticals.js`: Education Moss,
  Entertainment Sage, Commercial Lichen) and in the home page's vertical chips, which also switch it. Home, search, categories, collections (counts; empty ones hidden) and the quick types show that
  vertical plus everything universal. API: `GET /api/catalog?vertical=education`.
- **Setting them**: owners in **Manage asset** (Verticals, saved at once); whoever may edit a draft or item in review
  (the uploader on their own draft, Brand admins) in *Edit details* and bulk edit (Review & manage); on upload
  (defaults to the vertical being browsed). The asset page shows them read-only. None ticked = every vertical.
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
2. **SHA-256** for duplicate detection (against the library and within the batch; "Upload anyway" is possible). Matched
   by the file's contents, not its name. The hash a version keeps is the one **the Worker works out from the stored
   bytes** (`uploads.sha256`, `src/uploads.js`; streamed back from R2 for multipart uploads), never one the browser
   claims, so nobody can make a false match;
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


### PDFs become pages automatically (owner, 1 Jan 2027)

Uploading a PDF (a new asset on *Upload*, or **Upload a new version** in Manage asset) builds its **page images** for
the review in the uploader's browser: page 1 becomes the preview and thumbnail, then every page is rendered (longest
side 1920 px, WebP or JPEG on Safari), uploaded and attached to that version (`POST
/api/assets/<id>/versions/<vid>/pages`, once per version, only for who may change the asset's files; audited
`asset.pages`). A deck's pages are "Slide n". A 48-slide, 53 MB deck takes about 12 seconds.

**Speaker notes**: pick the deck's **PowerPoint file (.pptx) with the PDF** (select both in *Upload a new version*; on
*Upload*, a .pptx with the same name as the PDF). Its notes go on the matching slides; hidden slides are skipped, as PDF
exports skip them, and a different slide count is flagged. A PDF alone has no notes.

**pdf.js** (Mozilla, Apache-2.0, owner-approved 1 Jan 2027) reads the PDFs. It is not a package dependency and not in
`public/`: `scripts/vendor-pdfjs.mjs --staging | --remote` downloads the pinned npm release (6.5.438), checks its
published integrity hash and puts the needed files in the library's bucket under `vendor/pdfjs/<version>/`; the Worker
serves them to signed-in people only (`src/vendor.js`). It runs without eval and without WebAssembly, so the CSP is
unchanged. The staging reset keeps `vendor/`. `scripts/add-deck-pages.mjs` builds the pages of a version uploaded
before this existed (used for the education deck's version 6).

## Data

- **D1 `yondr-asset-library`** (`4737d454-1d83-49c4-b5c9-22566efa1d2e`), schema in `src/schema.js` (applied
  automatically; additive only; `schema_meta` holds the `SCHEMA_VERSION` last applied, so a cold start reads one row
  and runs the DDL and the guideline seed only when the database is older: bump `SCHEMA_VERSION` with any change to
  the schema or `src/guidelines-seed.js`, `test/schema-version.test.js` pins it): `assets` (open-ended `type`, guidance, rights, focal point, per-type `meta`,
  `verticals`),
  `asset_versions`, `asset_files`, `renditions`, `collections`, `asset_collections`, `asset_tags`, `downloads`,
  `searches` (words + result count, no names), `requests`, `uploads`, `roles`, `people_seen`, `audit`, `settings`,
  `transform_usage`, `guidelines` (brand guidelines), `assets.feedback_open` (drafts open for feedback; `asset_files` kind
`page` holds page images), `user_collections` / `user_collection_items` (personal
  collections, keyed by email). `assets.featured_at` / `featured_by` record who featured an asset.
- **R2 `yondr-asset-library`** (private): `u/…` uploads (originals, thumbnails, previews, masters, extra files),
  `m/…` server-made masters, `renditions/…` cached derivatives, `seed/…` seeded logos and fonts.
- Workflow: Draft → In review → Published → Archived (a draft can be **open for feedback**: below). Nothing is hard-deleted. `notify_log` records who was emailed
  about what; `notifications` (the bell), `email_prefs`, `email_asks` and `email_queue` hold the email rule's state
  (README "Notifications and email"); `settings` also holds `job:daily` and `job:tick`.

**Brief hiccups** (`src/util.js` `retry`/`quietly`; the 4 Dec 2026 incident). A passing D1 or R2 error doesn't show an
error page:
- the schema check is retried and never fails an ordinary request (`ensureSchemaSoft`);
- the role lookup and every `GET`/`HEAD` on `/api/*` and `/files/*` are tried up to 3 times. Renders are not, because
  they can create a counted rendition. A 404 or 403 is an answer, not retried;
- the download count is written after the file is read, so a retry doesn't count it twice;
- what follows a saved change never fails it: a failure is logged and the change stands. That covers audit,
  notifications and their log, the download and view counts, and the daily job. If the daily job can't claim the
  day, a later request tries again;
- changes are never retried;
- the app retries reads twice on a network error or a 5xx, and its error pages offer **Try again**
  (`test/schema-retry.test.js`, `test/resilience.test.js`).

## Review before publishing (owner setting)

**Settings & usage → Require review before publishing** (`require_review`, owners only, audited). **Off by default**,
which is how the library has always worked: a Brand admin can publish a draft directly, or upload straight to
Published. **On**: every asset goes through **In review** first. A Brand admin submits their own draft like anyone else,
"Approve & publish" only works on assets In review (the API answers 400 for a draft), and uploads marked "Publish
straight away" go to In review instead (the option is hidden). Assets already published stay published.

## Drafts open for feedback

A Brand admin or owner can share a **draft** with every member of staff for comments (owner's request, Dec 2026: the
three US Education flyer design options): **Manage asset → Open for feedback** (and *Close for feedback*; audited
`asset.feedback_open` / `asset.feedback_close`). It is a flag on the draft (`assets.feedback_open = 1`), not a new
status, so the workflow is unchanged: publish it later with *Approve & publish* as usual, which ends the flag (so does
submitting or archiving it; an unpublished asset starts closed again).

| | Draft open for feedback | Ordinary draft |
| --- | --- | --- |
| Who sees it | Every signed-in member of staff: Browse, search, its quick type (counted), its vertical, curated collections, related assets, personal collections; always with the **Draft** badge | The uploader, Brand admins and owners |
| Asset page | Banner "**Draft for review:** click anywhere on the design to comment on that spot" with *Comment on this design* (it takes you to the review viewer); **every page** in the viewer ("Asset review") | The review buttons |
| Download panel | "**Not available to download until it's published**", for everyone, Brand admins, owners and the uploader included (owner, 8 Dec 2026: *"Draft assets shouldn't be available for download. We want to have feedback be within the system"*) | The same: nothing unpublished downloads |
| Featured / Recently added | Never (can't be featured; not in the "Recently added" filter) | Not shown in Browse |

Enforced in the Worker (`src/assets.js` `canDownload`: only published, or archived after publishing): for EVERY role,
an unpublished asset's `/files/a/<id>/original` and `/master`, any `?dl=1`, its extra files, `/api/assets/<id>/render`
and the download log answer 404/403; the thumbnail, preview and page images open inline (vectors show as their
preview until published). Manage keeps uploading new versions; its version list says "Downloads once published". The
app's own processing (bulk import making previews) may read the original or web master inline with the app header
`X-Yondr-Assets: 1` when the person may edit the asset (`canProcess`); a link, an `<img>` or "Save image as" never
carries it, and `?dl=1` is always refused. The three live flyer options (`usedufly1`–`3`) follow this once it ships. Ordinary drafts stay hidden from
viewers. **Page images** are extra files of kind `page` (`asset_files`, "Page 1", "Page 2", with `meta.width/height`),
shown on the asset page and never offered as downloads; the asset page API returns them as `pages` (the current
version's) and, per version, in `review.versions` (the review's version picker and Compare).
**Page images per version** (Dec 2026): a page image may name its version in `meta.version` (a version id); one
without it belongs to the current version. The asset page, the catalogue and the compare view show only the current
version's pages (`pageVersionOf` / `isCurrentPage` in `src/assets.js`), so a flyer's v1 and v2 pages never mix, and
*Make current* on an older version brings that version's pages back. The app's own *Upload a new version* makes no
page images; a new version's pages are added with a one-off script, tagged with their version.
**Booklets** (Dec 2026): an asset with 4 or more page images, in an even number (a brochure: front cover, spreads, back
cover), also gets **See it as: Booklet · All pages · Page by page** under its description (`public/js/booklet.js`; Page by page
scrolls to the review viewer: one page at a time, zoom and comments).
A full-screen viewer turns the pages like the printed piece (‹ / ›, a click on either half, ← / →, a swipe, or the
spread labels Front cover · Pages 2–3 … Back cover), and *All pages* shows every spread at once (select one to open it).
`#brochure` and `#all-pages` on the asset link open it straight away. It uses only the page images the app already
serves: uploaded HTML viewers are never run (stored-file sandbox). The phone free schools brochure options were added
with the one-off `scripts/add-brochure-options.mjs --option 6|7|8` (Option 6 Mix, Option 7 Playful, Option 8 School
newspaper): drafts open for feedback, with the design handoffs' open items in "Don't use it for…", together in the
curated collection "Phone free schools brochure: design options" (`/collections/phone-free-schools-brochure-design-options`,
the compare view). On 18 Dec 2026 (owner's request) Options 6, 7 and 8 were archived (owners only, audited `asset.archive`) and
replaced by the final Option 8 package, `--option 8-final` (asset `brochurepfs8f`, "Phone free schools brochure", a draft
open for feedback with its six review notes, not in the collection). Its version 2 (18 Dec 2026: page 7's new headline "A partner, not just a
pouch" and recoloured photo; the other pages unchanged) was added with `scripts/add-flyer-version.mjs --asset brochurepfs8f`,
and the page 7 composite note in "Don't use it for…" now mentions the recoloured background (audit `asset.edit`). Version 3 (19 Dec 2026) is **Option 8.1**, the requested changes
(pages 1, 2, 3, 5, 6 and 7: no partner logo zone, a QR code to Harvard's research on page 5, "students and teachers"),
added the same way, with the details from its handoff (description, review notes, tags `harvard` in and `co-branded` out;
audit `asset.edit`). The **UK English edition** is its own asset (`--option 8-uk`, `brochurepfs8uk`, with the two extra
notes on A5 printing and British wording), linked to the US edition as a language variant: both have the family
`brochure-pfs-option8`, variants *US English* and *UK English*, so each shows the other under *Other versions*.
On 22 Dec 2026 (owner's request) the UK edition was replaced by the package with **UK school photos**, its own asset
(`--option 8-uk-photos`, `brochurepfs8uk2`, same family and variant, so it pairs with the US edition), and the earlier
`brochurepfs8uk` was archived (audited `asset.archive`; Restore brings it back). Its photos on pages 1, 2, 3, 4 and 6 are
unlicensed stock comps: it stays a draft, internal only, with that blocker first in "Don't use it for…". The package's
HTML viewer was not uploaded (the library never runs uploaded HTML; the booklet viewer does the same from the page
images). Its version 2 (23 Dec 2026, the tk3 package: the official UK school photos) was added with
`scripts/add-flyer-version.mjs --asset brochurepfs8uk2`, with the package's print master attached as an extra file
"Print-ready PDF" (kind `format`; downloads once published, like every file of a draft); the comps blocker was taken
out of "Don't use it for…" and the tag `comp photos` removed (audited `asset.edit`, `asset.file_add`).

**Decks** (owner, 21 Dec 2026: *"a slide by slide view and a see all slides view which can be clicked on and then
commented on"*): a deck-type asset with 2 or more page images gets **See it as: Slide by slide · All slides** under its
description (`public/js/slides.js`). *Slide by slide* is the review viewer (one slide at a time, ‹ / ›, zoom, click to
comment); *All slides* shows every slide in order with its number and its open comment count, and choosing one opens
it in the viewer, ready to comment. `#all-slides` and `#slide-<n>` on the asset link open them straight away. For decks
the viewer says Slide instead of Page (toolbar, filter, comment labels). The **Yondr Education Pitch Deck**
(`deckedupitch`, the Deck Builder's published template, version 2, rep-only guide slides left out) was added on 21 Dec
2026 with the one-off `scripts/add-deck-review.mjs` as a draft open for feedback: its 34 slides were rendered by the
Deck Builder's own renderer with the brand fonts (the images and the licensed fonts are not in this repository). Its version 2 (22 Dec 2026, the owner's 38-slide PDF from
Drive, rep-only guide and section-divider slides included) was added with `scripts/add-flyer-version.mjs --asset
deckedupitch --label Slide` (`--label` names a deck's page images "Slide n"). Version 3 (22 Dec 2026, "with speaker notes-tk3", 42 slides) was added with
`scripts/add-deck-version.mjs`: each page of that PDF is a slide with a "Speaker notes" strip under it, so the slides
were cut out as the page images and the notes (on 5 slides) read from the strips into `asset_files.meta.notes`. Version 4
(22 Dec 2026, "tk4", 51 slides, no speaker notes) was added with `scripts/add-flyer-version.mjs --label Slide`.
The deck's **feedback review** (the stakeholder feedback and what changed, review of 21 Dec 2026, 30 slides) is its own
asset for separate review (owner, 22 Dec 2026): `deckedureview`, added with `scripts/add-deck-review.mjs --deck review`
as a draft open for feedback, internal only.
**Speaker notes** (owner, 22 Dec 2026: *"Include areas in the presentation that show the speaker notes"*): a deck
whose slides carry notes shows a **Speaker notes** box under the viewer for the slide being shown ("No speaker notes
on this slide" otherwise; hidden for a version with no notes at all; the review viewer reports the page with `onPage`), and All slides marks the slides that have
notes. The asset API returns `notes` on those pages.

The three flyer options were added with the one-off `scripts/add-flyer-options.mjs` (the PDFs are internal design
files and are not in this repository): what an upload writes (R2 under `u/…`, `uploads`, asset, version 1, thumbnail
and preview made like the upload page's WebP ones, page images, tags, the curated collection "US Education flyer: new
design options", audit), as `system (seed)`, insert-only. The staging sample library has a fictional one
(`smpflyerdraft`).

## Compare view (flyers and documents)

Owner's request (Dec 2026: "better previews of the flyers on the page where you pick from one of the three drafts").
A **curated collection that holds only flyers or documents** (2 to 12, each with a preview), such as "US Education
flyer: new design options", opens as a **compare view** instead of the tile grid (`public/js/compare.js`):

- every option's page 1 **large, uncropped, at the page's own ratio**, side by side: 3 columns on desktop, 2 on
  tablets, 1 on phones (≤ 700 px), in the collection's sort order;
- under each: the option's name (a link to its asset page), the **Draft** badge, the number of pages, **Show page 2**
  (`aria-pressed`; page 2 loads only then), **Open** and, for a draft open for feedback, **Give feedback** about that
  option (the widget's `data-yfb-asset`, so comments stay per option, as on the asset page);
- selecting a page opens it in a **lightbox** (native `<dialog>`: focus trapped and returned, Escape closes,
  ← / → or *Previous / Next page* move between pages, full screen on phones), with alt text "<option>, page n of N";
- images: the page images (`asset_files` kind `page`, which the catalogue now returns as `pages` with width and
  height) at 2,048 px tall, with the 640 px thumbnail in `srcset` for 1x screens. No Cloudflare Images.

**Tiles**: in every grid, list, personal collection and collection card, flyers and documents show the whole page
(`object-fit: contain` on a neutral mist background, class `thumb doc`) instead of a 4:3 crop. Other types are
unchanged. The staging sample library has a fictional collection "Sample flyer: design options" (`smpopt1`–`3`,
Commercial) for `e2e/compare.spec.mjs`.

## Notifications and email (the email rule)

The library follows the platform's email rule (overyondr-website-v1 handbook 06 "Emails to people: one rule for every
portal"; owner's decision, 20 Dec 2026: *"I want to ensure that people aren't receiving too many emails"*). **An email
has to need the person**; everything else goes to **Notifications** (the bell: the sidebar's *Notifications* item with
its unread count, `/notifications`). Rules in `src/mailrules.js`, applied by `src/notify.js` and `src/daily.js`; tests in
`test/email-rule.test.js`.

| When | Who | Kind | Email |
| --- | --- | --- | --- |
| An asset is submitted for review (or uploaded as "Submit for review") | Brand admins and owners | Asked to act (review it) | Right away (a bulk submission: one email listing them) |
| An asset someone asked for is submitted for review (`review_requested`) | Its reviewers (the person whose request it answers, and anyone a Brand admin added) | Asked to act (review it) | Right away; closed when it's approved or returned |
| Someone asks for an asset ("Can't find it?") | Brand admins and owners | Asked to act (answer it) | Right away |
| An asset is returned to draft | Its uploader, with the Brand admin's note | Asked to act (changes requested) | Right away |
| A published asset's rights end within **14 days** (checked once per working day) | Its uploader, Brand admins and owners | Asked to act (renew or archive) | Once per asset and expiry date, one email per person listing them |
| An asset is published | Its uploader (one entry for a bulk approval) | Everything else | No by default: Notifications; a daily or weekly roundup if the person chooses one |
| A request gets a new reply, or is marked done / declined | The person who asked | Everything else | No by default: Notifications; a daily or weekly roundup if the person chooses one |
| An ask is still open after two reminders | The person who asked (one note) | Everything else | No: Notifications |

- **Asks** can't be switched off (Email settings shows them locked, with the reason). **Reminders** only for asks, at
  most two: after 2 working days, then after 5, on working days 8:00–18:00 Eastern only; then the ask shows as
  **Overdue** under *Waiting for you* in Notifications and the person who asked gets one Notifications note. An ask
  ends as soon as someone acts (approved, returned, withdrawn, archived, answered, expiry date changed): no reminder
  after that.
- **Never** an email (or a Notifications entry) about your own action. The same ask is never sent twice. **Asks are
  never held** by the rule's "one email per item per person per hour" limit (handbook 06, PR #148): an ask goes right
  away even if another email about the same asset went out minutes before. That limit is for mentions and updates,
  and the library emails neither (updates are Notifications).
- **Mentions** in asset review comments are emailed by the review (the feedback tool), not by the library: people
  choose *Each update* or *One daily digest* in the email menu of an asset's comments panel. The library sends none.
- **Email settings: each person chooses** (handbook 06; owner, 20 Dec 2026: *"options in their profile for how they
  want to receive emails and how frequently"*). Shown in place on the profile (*You*, `/me#email`), which the
  person's picture at the foot of the sidebar opens (owner, 20 Dec 2026: *"my profile access should be through my profile
  picture in the bottom of the nav"*); every email's footer links there, and the old `/email-settings` opens it too. Three rows, one choice each; the roundup fields show only when a roundup is picked:

  | Row | Choices (default first) |
  | --- | --- |
  | Asked to act | Email right away · Email twice a day (9:00 and 14:00 Eastern, working days: everything waiting goes in one email, reminders too). Never off |
  | Mentioned | Not emailed by the library: mentions in asset review comments are the feedback tool's, with its own Email settings (`https://feedback.overyondrdev.com/email`, linked) |
  | Everything else | Off (Notifications only) · Daily roundup (hour 08:00–17:00 Eastern, default 09:00; *Only on working days*, default on) · Weekly roundup (day and hour, default Monday 09:00) |

  A roundup is one email listing what you haven't seen in Notifications since the last one; never sent empty. It goes
  out at (or with the first request after) the chosen time, as the library has no cron. **Subscribe** = picking a
  roundup here; the roundup's one-click unsubscribe sets *Everything else* back to Off. Stored per person in D1
  `email_prefs` (`asks_mode`, `updates_mode`, `roundup_hour`, `roundup_day`, `working_days`; NULL = default). An older
  *Daily summary at H* (`summary_time`) reads as *Daily roundup at H, working days* and is rewritten on the next save.
- **Every email**: a subject that names the item and what is needed (*Review: Concert crowd*, *Changes requested: …*,
  *Answer request: …*, *Renew or archive by 2026-12-30: …*, *Reminder: …*), one button to the item, a plain-text part,
  *You're getting this because …*, a footer link to Email settings, From **"Yondr Asset Library"
  <assets@overyondrdev.com>**, Reply-To the person who acted. `List-Unsubscribe`: for asks the Email settings page; for
  the *Everything else* roundup a signed one-click link (`POST /email/unsubscribe?t=…`, with `List-Unsubscribe-Post:
  List-Unsubscribe=One-Click`, RFC 8058) that sets *Everything else* to Off for that person. That endpoint is the one path
  besides the public files that needs no sign-in (mail providers POST it without cookies); its HMAC-signed token can
  only turn one person's roundup off, and a GET only redirects to Email settings. The signing key is derived
  from the existing `RESEND_API_KEY` secret (SHA-256 of a fixed label and the key; no new secret). Without that key
  (staging, or email off) the roundup's `List-Unsubscribe` just opens Email settings. Rotating the Resend key retires
  old one-click links (they answer "not valid"; Email settings still works).

Sent through **Resend** (the platform's email service; overyondr-website-v1 docs/PLATFORM.md §6). **Email is off until
the owner adds the key**: `EMAIL_ENABLED` is `"on"` in `wrangler.jsonc`, but nothing is sent while the
`RESEND_API_KEY` secret is missing (Settings & usage → Email notifications shows which). Notifications work either way.
Turning email on later doesn't send a backlog: every email decision (and reminder) is logged in `notify_log` /
`email_queue` whether or not it was sent. **Owner steps**: Resend → API Keys → *Create API key*, permission **Sending
access**, domain `overyondrdev.com`, name `yondr-asset-library` → Cloudflare → Workers → yondr-asset-library → Settings →
Variables and Secrets → *Add*, type **Secret**, name `RESEND_API_KEY` (or `npx wrangler secret put RESEND_API_KEY`). If
work inboxes don't receive the emails, Google Workspace needs `overyondrdev.com` on its approved-senders list (IT: Admin
console → Gmail → Spam).

**Timed jobs** (`src/daily.js`): the library has no cron trigger (the account's cron triggers are kept for other tools),
so they run on API requests, in the background: at most every 5 minutes (one request claims it, `settings` key
`job:tick`) anything still queued goes out and, on working days 8:00–18:00 Eastern, reminders and daily summaries; once per working
day inside those hours (`job:daily`, the New York date) the rights-expiry check. On a quiet day they run with the first
request after they are due. The staging tools' *Run daily jobs* runs them all at once (reminders and summaries still
keep to working hours).

## "Can't find it?" and Marketing Requests

Requests stay in the library's own queue: Brand admins answer them on **Asset requests** (status, reply, the asset that
answers it). When something has to be **made** (a shoot, a design), people continue in Marketing Requests
(requests.overyondrdev.com): the request dialog links to it, and each open request has **Create a marketing request**,
a link that starts a new request of the closest type (`/new/<type>?title=…`; Marketing Requests starts the draft with
that title, at most 160 characters; photo and product shots →
Photography, video → Video, icons → Graphic design, everything else → Brand files or templates; `marketingRequestUrl`
in `src/library.js`). A Brand admin can note the Marketing Requests ref (`MR-1042`) on the library request
(`forwarded_to` / `forwarded_ref`); the requester then sees the link. There is no server-to-server forwarding of
library requests: Marketing Requests' API accepts only the person's own session with its CSRF rule.

### Marketing Requests: library matches

When someone adds a file to a marketing request, Marketing Requests asks the library whether it already has **exactly
that file** (owner, 10 Dec 2026: "If we have it in the library we already have it and just need to know they are
referencing it"). If so, the request links to the library asset instead of storing a copy.

- `POST /api/library-match { sha256 }` (`src/library-match.js`). **Matched by the file's contents, not its name**: the
  SHA-256 of the bytes against the stored hash of **every version** of every asset (current and older). Never by name,
  type or size. Read-only.
- Asked **as the person**: Marketing Requests' Worker calls it over its service binding, forwarding only the
  `yondr_session` cookie (on staging, its test session). CSRF: `X-Yondr-Assets: 1` and `Origin` = the Marketing
  Requests site (`REQUESTS_URL`; on staging its twin), accepted on this path only. No CORS, no token, no new secret.
- Answer, as the person sees the library: `matches` (assets they may see: id, title, variant, type, status,
  `published`, `current` (the match is the current version), `link` `/a/<id>/<slug>`, `url`, `thumb_url`, and
  `download_url` only when `canDownload` (never for drafts or items in review, for anyone)). Visibility is exactly
  `canSee`.
- **Restricted**: when the file is in the library but only on assets the person may not see (someone's draft, in
  review, archived, expired rights): `{ matches: [], exists_restricted: true, id }` and nothing else, the same for
  every reason, with no title, status, count or thumbnail. Why that is safe: the person already holds the file (they
  hashed it), so "the library has it" tells them nothing about its contents; the id is an opaque random string that
  opens nothing (every route checks `canSee`; a stranger gets the same 404 as for a made-up id). Marketing Requests
  never shows it to the person: it stores it on the request so colleagues who do have access can open it.

### Yondr Tasks: linked assets

A task in Yondr Tasks (tasks.overyondrdev.com) can link to a library asset and show its thumbnail, version, review
state (In review / Changes requested / Approved) and comment count, with **Review in Asset Library** (the asset page at
`#review`, which scrolls to the review viewer). When the asset is approved, Tasks moves the task to Done; Changes
requested moves it back to Doing (Tasks' README "Integrations").

- `GET /api/linked/assets/<id>` (`src/linked.js`): `{ asset: { id, title, variant, type, status, published,
  feedback_open, url, review_url, thumb_url, version: { id, number, count }, review: { state, label, version_id,
  current, source, at } | null, comments: { total, open } | null, download_url }, review_reachable }`.
  `GET /api/linked/assets?q=&limit=` lists recently changed assets the person may see (the task's picker).
- Asked **as the person**: Tasks' Worker calls over its `ASSETS` service binding, forwarding only `yondr_session` (on
  staging, its test session, accepted for Tasks' fictional people with `STAGING_TASKS_TEST_JWK`, a public key). GETs
  only: no CSRF exception, no token. Visibility is exactly `canSee` (a draft they may not see is the same 404 as a
  made-up id); `download_url` only when `canDownload` (never for drafts or items in review, for anyone). Read-only.
- **Review state**: from the asset review in the feedback tool, asked as the same person over the new `FEEDBACK`
  service binding (`yondr-feedback`; staging `yondr-feedback-staging`) with its existing `GET /api/reviews` and
  `GET /api/annotations/counts` (nothing new in the feedback tool). A published review counts as Approved; `current`
  says whether the state is about the asset's current version. Without a review there (or if the feedback tool can't
  be reached within 2.5 s), the library's own workflow: submitted = In review, returned after submitting = Changes
  requested, published = Approved. The comment count is only given to people who see everyone's comments.

## Feedback

The Yondr feedback tool (`<script src="https://feedback.overyondrdev.com/widget.js" data-project="assets">` in
`public/index.html`) has two jobs here, kept apart (owner, 7 Dec 2026: *"Feedback is for assets, not the asset library.
Feedback is specific to the asset."*):
- **Feedback about this site** (bugs, ideas about the Asset Library itself): the widget's **Feedback** tab, with the
  library's own types and "Which part?" list (in `Overyondrdev/yondr-feedback`). On asset pages with the review viewer the
  tab steps aside (`YondrFeedback.setPosition('none')`, `siteFeedbackTab` in `public/js/core.js`; `html.no-fb-tab` frees
  the strip it needs) and *Feedback about this site* opens it from the viewer's **More** menu; the footer has the same
  link on every page. This feedback is about the site, never an asset.
- **Comments on an asset**: the review viewer below, which this library draws itself and keeps in the feedback tool.

The page's CSP allows `https://feedback.overyondrdev.com` for scripts, connections, images and fonts, and inline styles
(the widget styles its Shadow DOM); this app's own markup still has no inline scripts or styles. Ops' auto-fix triage maps
the project `assets` to this repository.

### Asset review

Owner's request, 7 Dec 2026: *"Users need to be able to click on a specific area and leave feedback. Users need to be
able to see the feedback that's been left and then comment on it if necessary. I should see avatars on the asset where
comments have been left so that i'm not leaving the same feedback twice and so I can agree or disagree with the
feedback. … The asset should be able to be marked up for the feedback but not cluttering the view. The tool bar needs to
be rethought for asset feedback."* Earlier (same day): the exact spot of every comment, who left it and what it is;
Brand admins and owners see everyone's, everyone else their own and the replies and questions on it; the feedback
tool's dashboard is the archive; most interaction happens on the asset itself.

Every asset, of every type, gets a **review viewer** under its title (owner, 8 Dec 2026: *"the tool bar for commenting
needs to be floating and available for all assets all of the time, not the side feedback panel we used for the
website"*): flyers' and documents' pages, photos, logos, social and deck previews, a video's poster frame, drafts and
published alike. Assets without an image get a surface drawn in the browser (`public/js/review-surface.js`): a typeface
a specimen in the font itself (in its own section on the typeface page), a colour a swatch sheet, anything else a card.
The site's feedback tab steps aside on every asset page (*Feedback about this site* in the footer still opens it).
Comments stay open on published assets unless the review published them (frozen). Code: `public/js/review.js`, pure rules in `public/js/review-model.js`, API client `public/js/review-api.js`.
The comments live in the feedback tool (master archive; yondr-feedback README "Asset review"), which decides who sees
what by asking this library `GET /api/ops/my-role` as the person.

Reworked after the owner's review (8 Dec 2026: *"The cancel and close buttons don't work … I can't reply to someone
else's comment … the in progress, won't change, and done buttons aren't laid out with good design in mind … the
pulsating of the comment icon is distracting … the open button on the comment isn't working … the comment feed on the
side doesn't make sense … People should intuitively know how to collaborate and leave feedback"*). The design is **one
conversation place**: the comments panel beside the asset (a bottom sheet on phones), modelled on Figma comments,
Frame.io and Google Docs. Second review (8 Dec 2026: *"The highlight tool is still too thick … the tool bar needs all
options visible … The dropdown boxes don't match … The 100% button doesn't do anything … Ask Cy S. is not clear … we
need a brief tutorial … Draft assets shouldn't be available for download … The messages at the top … won't scale"*):
review rounds, every tool on the toolbar, real zoom, the site's dropdowns, a tutorial, and no draft downloads.

- **Click the asset to comment** (Comment, `C`, is on by default; over the asset the cursor is a comment bubble): a
  small composer opens at the spot with **Post** and **Cancel**. A drag (or the **Area** tool, `A`) marks an area.
  **Arrow** (`L`) and **Highlight** (`P`) draw a mark. Marks are fine lines: about 2 px at 100 %, scaled with zoom,
  round caps; the highlight in a soft amber. Escape, Cancel or a click outside cancel it; if text was typed it asks
  *Discard this comment?* first. The kind (Design, Wording, …) is a dropdown. After posting, the comment is selected.
- **Tutorial** in the ⋯ menu replays the Asset Library's one tour (below, "Tour"); the review viewer no longer has a
  tour of its own (13 Dec 2026). How it works, for Help: click the asset to comment on that spot or drag to mark an
  area (Arrow and Highlight are in the toolbar); avatars and the list show every comment, and Agree saves repeating
  one; open a comment to reply, ask its author a question (they are reminded until they answer) or @mention someone;
  resolve a comment when it is done; Brand admins and owners approve each round, owners publish; the ⋯ menu has the
  versions, Compare and Keyboard shortcuts (`?`).
- **Markers are calm**: the author's avatar (the UI kit's, `public/yondr-avatar.js`: first and last initials on one of
  the six brand tints, picked from the feedback tool's stable colour; the feedback tool never sends anyone's address or
  photo, so others show initials; your own avatar and comments show your Google photo where you have one) in a bubble whose corner
  is the exact spot, with the comment's number; a hover lift and, after a short pause, a light preview; a solid ring when
  selected. Nothing animates in a loop. Markers within 40 px merge into a **stack**; clicking it lists those comments at
  the top of the panel. Resolved comments are hidden by the Open filter; the eye button (`M`) hides all markers.
- **Comments near here**: clicking close to open comments lists them at the top of the composer with **Agree** (who
  agreed, by name) and **View**, so the same point isn't made twice. Agreement is the feedback tool's vote, so the
  dashboard's "Most agreed" counts it.
- **The panel**, built for hundreds of comments: **search**; a segmented control **Open · For me · Waiting · Resolved ·
  All**; filter menus **Round** (this round, a round, all), **Page**, **Person** (incl. *Mine*), **Type**; **Group** by
  page (then *From earlier versions*, *General (no exact spot)*), person or status, or newest first; *Clear*. The list
  is paged (40, more as you scroll). Grouped by page, the list **follows the page being viewed** (owner, 19 Dec 2026):
  turning the page scrolls that page's comments to the top (the next page with comments if it has none; more of the list
  is loaded if needed) and marks its heading; never while a thread is open. **← Comments** returns to the same spot in
  the list the comment was opened from. Brand admins and owners **Select several** and **Assign**, mark **In progress** or
  **Resolve** them at once. The email menu chooses **Each update** or **One daily digest**.
  A card shows the avatar, name, time, two lines of the comment, reply and agree counts, and a chip only when the state
  is not plain Open. Clicking a card or a marker opens the **thread in the panel**: **← Comments** (back; Escape too),
  the status, Assign, **Resolve**, the comment with where it is (*Show on the asset*), Agree / Disagree, the replies, and
  the **reply box pinned to the bottom**, for everyone who can see the comment (Ctrl/⌘ + Enter sends; a two-option switch
  **Reply · Ask Val a question**, with *"Val will be notified and the comment is marked 'Waiting for answer' until they
  reply"*; the thread and the card then show **Waiting for answer from Val V.**; @ mentions a colleague). A reply started on a
  thread is kept if you go back. The URL follows the selection (`?comment=<id>`).
- **Status, one primary action**: **Resolve ✓** (the author for their own, the assignee, Brand admins and owners);
  **Reopen** once resolved (the assignee too). The status chip is a menu (*Open ▾*) with **Mark in progress**, **Back to
  Open** (from In progress) and **Won't change…** (its
  reason inline; the author sees it as a reply), only for those who may use them. **Assign** is a chip (avatar and name,
  or *Assign*) that opens the directory picker inline. **⋯** has *Carry forward to v2*, *Place on the asset* (general
  comments), *Copy link to this comment* and, for feedback admins, *Open in the feedback dashboard*. One vocabulary
  everywhere: Open, In progress, Resolved, Won't change.
- **Toolbar**, floating: sticky at the bottom of the window while the asset is on screen, never over the composer, the
  panel or a sheet (it wraps on narrow screens, two rows on phones): **Comment C · Area A · Arrow L ·
  Highlight P · Pan H** │ **− % +** │ **‹ page ›** │ **Show markup M** │ **Full screen F** │ **⋯** (owner, 8 Dec 2026:
  *"version selector, version compare, shortcuts and the tutorial should be in a triple dot sub menu"*): the versions
  (v3 (current), v2, v1), **Compare versions**, **Keyboard shortcuts** (`?` still works), **Tutorial**, and for Brand
  admins and owners **Manage this asset**. The ⋯ menu is the site's menu, keyboard operable (arrows, Escape returns to
  ⋯). Viewing an older version shows a chip *Viewing v2 · Back to current*. On narrow screens the comment count opens
  the sheet. Tooltips show the shortcuts. Feedback about the site is in the site footer only, never in the review.
- **Zoom**: true scale (100 % = one image pixel per screen pixel). The % button is a menu: **Fit to screen** (default),
  **Fit width**, 50 %, 100 %, 200 %, 400 %; + and − step through them; Ctrl/⌘ + scroll and pinch zoom around the
  pointer; Space-drag or Pan moves. Markers keep their size. Published photos switch to their full-resolution web
  master when zoomed past the preview (`review.versions[].pages[].hi`); flyer pages are vector.
- **Dropdowns** are the site's menu (the header's: `.menu` + pill `.vbtn` + `.menu-pop`, a check on the current item,
  arrow keys, Escape): version, zoom, kind, filters, group, email, status, review state, your decision. No native
  `<select>` in the review.
- **Versions in the panel**: **From earlier versions** lists open comments left on an older version, with **Carry
  forward** (the comment then also shows on the new version; its spot is never rewritten); **General (no exact spot)**
  holds older comments such as the ones on `usedufly1` (the author, Brand admins and owners can **Place on the asset**,
  which only adds a spot). Selecting a comment switches to its version and page.
- **Who sees comments** (owner, 7 Dec 2026: *"for now … allow everyone to see everyones comments and feedback. We will
  create a hierarchy later"*): everyone signed in, by default (the feedback tool's setting `review_visibility_assets`;
  `own` brings back "the brand team sees all, others their own").
- **The page follows the asset's stage** (owner, 23 Dec 2026: in review, viewing and commenting lead; once approved,
  viewing, downloading and the rules lead and comments step back). **Ready to use** (published, downloadable): a "Ready
  to use" badge; the viewer opens clean (no markers, the Pan tool, no review tools or round strip, comments panel
  closed; `mountReview(..., { start: { panel, tool, markup } })`), with Download, the rules ("Use it for" / "Don't use it
  for"), the rights and a Feedback box beside it; opening the comments (toolbar button or "Show comments") brings the
  markers and tools back and moves Download below. **In review**: an "In review" badge with the workflow buttons, the
  viewer with its comments panel, then the rules, details and the download note. Both: the viewing options as one row
  above the viewer and the Edition / Colour switch in the head. The panel no longer reopens itself when the window
  crosses the narrow breakpoint.
  Every control that shows the comments also hides them (owner, 23 Dec 2026): the toolbar's comments button (on every
  screen, "Show comments" / "Hide comments" with the open count), the panel's "Hide comments" button (desktop too), and
  the ready page's "Show comments" link, which reads "Hide comments" while they are open (`mountReview` `onPanel`,
  `closeComments()`, `commentsOpen()`).
  Comments are a right-side tab (owner, 23 Dec 2026): closed, a "Comments" tab styled like the feedback tool's "Give
  feedback" tab (fixed to the window's right edge, Dark Green with Lichen capitals, the open count; that tab steps aside on
  asset pages) opens the panel; the panel's "Hide" closes it. The panel: one header row (Comments, the open count, a ⋯
  menu with the email choice and Export feedback, Hide), search with a Filter button (page, person, type, round and
  grouping folded under it, with the number set), the status tabs, Select · Resolve all only when two or more are open,
  and plain empty states (no comments yet / no open comments / no comments match).
  Second pass (owner, 23 Dec 2026): the Edition / Colour switch fills and ticks the one you're viewing; key facts (format,
  edition, version) as tags and the description clamped to two lines with "Read more" when cut off; the viewing options
  are one switch with the default first (Page by page · All pages · Booklet; decks Slide by slide · All slides) and the
  one being viewed filled; a brochure's All pages is a grid of single pages, and choosing one shows it in the page viewer
  (`openSlides({ unit: 'Page' })`; `#all-pages`, `#page-<n>`, `#brochure`); the right column holds only Download and
  the rules, with rights and details under the viewer.
- **All slides: size** (owner, 23 Dec 2026: *"a zoom so people can see the slides in different sizes … zoom all the way out
  and see all the slides … a slider … type a number and fit to modal"*): a Size slider (10–250%, 100% = 220 px tiles),
  − / + buttons, a typed percentage, and **Fit all n**, which picks the largest size at which every slide fits in the
  dialog without scrolling. Remembered in the browser (`slides.zoom`); small sizes keep only the slide number.
- **Comments from earlier versions** (owner, 23 Dec 2026: *"the feedback that I already resolved is showing back up … any new
  feedback still needs to be shown"*): resolved comments stay resolved on every version. On a new version, comments still
  open from earlier versions fold into one line ("n open comments from earlier versions · Show") under the new version's
  comments, and are left out of the counts (tab, toolbar, right-edge tab) and out of "Resolve all"; Show lists them,
  with "resolve all n" for the ones the new version deals with.
- **Conversation** (owner, 23 Dec 2026: *"a tab for a running conversation where people can leave comments without having
  to comment on the asset specifically"*): the comments panel has two tabs, **Comments** (pinned to a spot) and
  **Conversation** (one running thread for the asset, oldest first, Ctrl + Enter sends). It lives in the feedback tool like
  every comment: the first message creates one item for the asset with no spot, titled "Conversation" (topic
  `conversation`, type `other`); every later message is a reply in it. That item is kept out of the comments list and its
  counts (`isConversation` in `review-model.js`). The same visibility rule as comments; read-only once the review is
  closed. **Export feedback** adds it to both reports as a "General conversation" section (context for an agent).
- **Slide order during a deck's review** (owner, 23 Dec 2026: *"see the slides in their order and adjust the order"*,
  then *"drag and drop from the all slides view … thumbnails on the side … drag and droppable … The log only needs to
  tell me where the slide started when the deck was first uploaded and where it moved to … an option to download with or
  separately from the feedback log"*). **All slides** shows the slides in the review's order and they drag straight to a
  new place (Alt + arrow keys on a focused slide). **Slide by slide** has the thumbnails beside the slide, in the same
  order: click to go, drag to move (Alt + arrow keys); previous / next and the position ("2 / 42 (slide 5)") follow the
  order. Slides keep their original numbers, so comments stay on the right slide. One order per version, shared by
  everyone reviewing; while in review anyone who can see the deck may change it, once published Brand admins and owners
  only; a change from an older view answers 409 with the latest. **The changes** are the net result only: each moved
  slide's place in the upload and its place now (All slides: "n slides moved", Reset to the original order, and
  **Download the order changes** for people .html or an agent .md). **Export feedback** for a deck with changes asks:
  feedback and the slide order changes, feedback only, or the slide order changes only. The stored files never change.
  Data: `deck_orders` and the append-only `deck_order_log` (every move, kept for the record; `src/deckorder.js`,
  `GET/POST /api/assets/:id/order`; audited `asset.slide_order`; SCHEMA_VERSION 8). Builders: `orderChanges`,
  `orderReportHtml`, `orderReportMd` in `public/js/review-export.js`.
- **Which file to download** (owner, 23 Dec 2026: *"explain to users which to download for what purpose and make it
  clear so that nothing is used incorrectly"*): when an asset's files carry a purpose, the download panel asks **Which
  file do you need?** and lists them by purpose, each with what it's for (the page's rules carry the don'ts; the panel's
  own "Don't use it for" box was removed, owner, 23 Dec 2026). Each option has an info button (ⓘ): hover (mouse) or tap shows the
  file's key details (format, size, name, date, plus `meta.specs` on an extra file or `meta.original_specs` on the asset
  for the main file, as [label, value] pairs); Escape or a second tap closes it. No separate summary box: the size is on
  the Download button. An extra file's purpose is `meta.use` / `meta.not` (Manage asset or a script); the main file's label and purpose
  are the asset's `meta.original_label` / `original_use` / `original_not`. Without them the panel shows Format as before.
  Used by the phone free schools brochures (US `brochurepfs8f`, UK `brochurepfs8uk2`): **Digital PDF** (the main file,
  for screens), **Digital brochure (HTML)** (the page-turning viewer as one file: header without review wording, no web
  fonts; HTML always downloads, never runs in the library), **Print-ready PDF** and **Print specifications (PDF)** (the
  printer's package, under the file names the specifications give; 23 Dec 2026). The UK's earlier copy of the same print
  PDF was archived (soft) in favour of that name.
- **Export feedback** (owner, 22 Dec 2026: *"export the feedback as a report for humans to read and a report for an
  agent to implement it … the option to export all feedback or just the feedback that I have agreed with"*): the
  comments panel's export button opens **Export feedback** for the version being viewed. Choose **All feedback** or
  **Only feedback I agreed with** (your Agree vote) and **Every status** or **Open comments only**, then
  **Report for people (.html)**: a standalone page (prints to PDF) with a summary, contents, each page or slide's
  picture with numbered markers and area boxes, and every comment with its kind, status, exact spot in words, votes and
  who cast them, assignee and full thread; or **Report for an agent (.md)**: how to use it and the rules (open comments
  to do, resolved and won't-change ones as context, unanswered questions to list, keep the brand, never invent facts,
  report back per comment), every change page by page with its exact spot and thread, then all of it as JSON
  (coordinates as fractions of the page). Only the comments you can see; one thread request per comment and one
  picture per page with comments. Builders: `public/js/review-export.js` (pure; `test/review-export.test.js`).
- **Resolve without opening, and in groups** (owner, 22 Dec 2026: *"resolve comments … without having to click on the
  specific feedback. I also need a group resolve"*): each open comment you may resolve (Brand admins and owners: any;
  others: their own and those assigned to them; the feedback tool decides) has a round ✓ on its row in the list.
  **Select to resolve several** ticks comments and resolves them together (Assign and In progress stay for Brand
  admins and owners), and **Resolve all N shown** resolves every comment the current filters show (confirmed when more
  than three). Each offers **Undo**, which reopens exactly the comments it resolved. One call per comment to the
  feedback tool's existing `POST /api/feedback/:id/state` (no change there).
- **Comments are handled by people** (the code-oriented Implement / Later / Deny / Reject stay for site feedback):
  **Assign to…** (directory picker; Brand admins and owners; the person is emailed and sees *Assigned to you* and the
  **For me** filter), states **Open → In progress → Resolved**, or **Won't change** with a reason the author sees. The
  assignee marks In progress, back to Open, or Resolved, and reopens what they resolved; the author resolves their own.
- **Review rounds** (the feedback tool's `src/rounds.js`; Ziflow / Filestage / Frame.io): one round per version. The
  **round header** is one line, *Round 3 · v3 · In review · Due Fri 11 Dec · 3 of 6 reviewers done · 24 open · 4 waiting
  for an answer*, with **Your decision** (named reviewers: Approve / Request changes), **Set state** (Brand admins and
  owners: In review / Changes requested / Approved), **Publish…** (owners, once Approved) and **Details**: the
  reviewers (directory picker; decision and comment count each), **Require these reviewers to approve** (off by default;
  with it on, Approved waits for all of them), the due date, the summary and digest (*Summarise themes*), and the
  **rounds history** (each round's version, outcome and counts; click to view it). Switching versions switches rounds;
  an older round says so with *Go to the current round*. The flow: In review → Changes requested → a designer uploads a
  new version (the next round; open comments are carried forward) → In review → Approved → **Publish**.
- **Publish** (owners, only when Approved; one confirmed step, which lists comments still open or in progress and needs
  *Publish anyway* for them, recorded): *"Publishing makes the approved version the official asset: everyone can see it
  and download it by the normal rules, and feedback on it closes (comments stay as read-only history)."* The feedback
  tool freezes the review (who approved, who published, when, which version, how many were open), then this library
  publishes the asset (`POST /api/assets/:id/status { action: 'publish_review', version, forced }`: owners only, the
  approved version must still be current, draft → published, open-for-feedback off, audited `asset.publish_review`). The
  strip shows *"Published by X on date (version n)"*; if the second step failed, owners get *Finish publishing*.
  **Reopen review** (owners) starts a new round. A draft open for feedback is no longer published with *Approve &
  publish* by Brand admins (403): its review does that.
- **Versions**: every comment keeps the version it was left on. The asset API returns `review.versions` (newest first,
  each with its pages): page files can name their version (`asset_files.meta.version`); older versions without page
  images use their preview, for people who may see older versions (editors, Brand admins, owners).
- **Keyboard**: the viewer is one stop; arrow keys move a visible cross (Shift for small steps), Enter comments there;
  Tab reaches every marker, a named button ("Comment 3 by Val V., page 1, open: …"), and Enter opens it in the panel with
  the focus on its heading; `J`/`K` next/previous comment, `R` resolves it, `A` assigns it; Escape goes back one step (menu, composer, thread, sheet) and
  returns the focus to where you were. **Phones**: tap to comment; the composer is a bottom sheet that keeps the spot
  visible above it; a tapped marker opens its thread in the comments sheet. `prefers-reduced-motion` is respected;
  CSP-clean.
- `/a/<id>/<slug>?comment=<id>` opens that comment in the panel (the dashboard, emails and *Copy link* link there).
- **Real-use tests** (`e2e/review.spec.mjs`): every control is clicked or pressed in a real browser and must have its
  effect: the tutorial (Next, Back, Skip, keys, once, replay), every toolbar button, each zoom level (the image's real
  width must be 50/100/200/400 % of the page, markers keep their size), the fine lines' width, the site dropdowns (no
  native select), search, filters and groups, the round header and drawer (decisions, due date, require approval,
  rounds history), Reply / Ask a question, the status menu, bulk actions and R/A triage, paging, replies to someone
  else's comment as every test person including **Lee** (an owner of this library who is not an owner of the feedback
  tool, as the real owners are), no infinite animations, layout at 375, 768 and 1280, keyboard only, phones, and no
  draft downloads for any role.
- **Resilience** (handbook 08, rule 13): reads are retried (3 tries); if the feedback tool can't be reached the asset
  still shows and zooms, with a calm notice and *Try again*, and the comment tools wait. Posts are never retried.
- **Compare view**: Brand admins and owners see "3 comments · 1 open" on each option (`showCommentCounts` in
  `public/js/compare.js`, from the feedback tool's `annotations/counts`); *Comment on it* opens the option's page.

## The Yondr home (hub API)

The Yondr home on overyondrdev.com shows what needs each person across the portals (overyondr-website-v1 handbook 02
"Hub API", PLATFORM.md "Hub API"). The library answers two read-only calls for it (`src/hub.js`):

- `GET /api/hub/summary`: `{ portal, role, unread, counts, needs_you, recent }`. Brand admins and owners: assets
  waiting for approval and open "Can't find it?" requests in `needs_you`. Everyone: `recent`, up to 6 assets published
  (or opened for feedback) in the last 21 days that they may see. Contributors also get their draft and in-review counts.
- `GET /api/hub/search?q=`: up to 8 assets from the person's own catalogue (title, variant, family, type, tags).

Both use the library's usual visibility rules (`canSee`, `catalog`) and are served **only** by the named entrypoint
`Hub` (exported from `src/index.js`), which the Dev Portal Worker reaches over a service binding with
`entrypoint: "Hub"`, forwarding the person's own `yondr_session` and nothing else. The public host answers 404 on
`/api/hub/*`. Nothing is written, and no download links are given.

## Roles

| Role | Who | Can |
| --- | --- | --- |
| Viewer | every signed-in @overyondr.com person | browse, search, download, request, personal collections; see and comment on drafts open for feedback (no download) |
| Reviewer | given by a Brand admin or Owner (owner, 31 Dec 2026) | + see every asset **in review** (sidebar *In review*), comment on it and see everyone's comments on it; never edit, approve or download anything unpublished |
| Contributor | given by a Brand admin or Owner | + upload, edit own drafts, submit / withdraw; see every asset in review |
| Brand admin | given by an **Owner only** | + approve/publish/return, edit drafts and items in review, open a draft for feedback, feature assets, **Manage asset** (versions, extra files, published and archived assets, unpublish/archive/restore, verticals), curated collections, requests, Insights, give/remove Contributor |
| Owner | `OWNER_EMAILS` secret, or given by an Owner | + who is a Brand admin or owner, brand guidelines, Settings (incl. **Who manages assets**) |

**Owners decide who has admin access** (owner's decision, Dec 2026; `src/library.js` `setRole` / `removeRole`): only
owners give, change or remove the Brand admin and Owner roles; a Brand admin trying it gets 403 ("Only owners can change
admin access."). Brand admins still give and remove Contributor, as before, but never touch an admin's or owner's role.
People & roles shows non-owners every role read-only with that note. Every role change is audited (`role.set`,
`role.remove`, Settings & usage → Recent changes). With **Who manages assets** set to Owners only, Brand admins lose
Manage asset (table in "Manage asset").

Roles are enforced in the Worker (`src/assets.js`, `src/library.js`); the page only hides what you can't do. **Access
follows the asset's status** (`canSee` / `canDownload`, worked out on every request from the status now): moving an
asset from published back to draft or review takes it away from Viewers at once (page, files, resized copies,
catalogue, collections, the home page and links from Marketing Requests and Yondr Tasks), and approving it gives it back
(`test/status-access.test.js`).

### The requester reviews the asset (owner, 31 Dec 2026)

Each asset has its **reviewers** (`assets.reviewers`): the person whose library request it answers is added
automatically when a Brand admin links the asset to their request (Requests → the asset; audited
`asset.reviewer_add`), and Brand admins add or remove others in *Edit details* (*Who reviews it*). While the asset is
**in review** its reviewers see it (sidebar **To review**), comment on it and are asked by email when it's submitted
(`review_requested`, an ask under the email rule, closed when it's approved or returned); they never download it before
it's published. The banner names them: "Waiting for … (who asked for it) to review it, then a Brand admin to approve it."

**Nothing unpublished is ever out of sight for Brand admins and owners** (1 Jan 2027): Browse and search show them
drafts and assets in review too, each marked with its status (still no download), and *Review & manage* opens on
**In review** only when something is waiting, otherwise on **All**; an empty tab links to the drafts.

**Sent back to draft** from review, an asset is **open for feedback again** if it was open when it was submitted (the
submit's log entry remembers it), so undoing a submission never hides a draft people were commenting on (1 Jan 2027).

### Not live, versions and history (owner, 31 Dec 2026)

- **Not live, and why**: a draft, an item in review or an archived asset shows "Not live: in review" (or draft,
  archived) with its latest change (who and when, and the note, e.g. why it was returned or unpublished), who can see it
  and what happens next. `GET /api/assets/<id>` answers `status_change` for Reviewers and up.
- **Versions** (Reviewers and up; `version_list`): every version, which one is **live**, the current one that is not
  live yet, and earlier ones marked **Previous, not live** with when and by whom they were replaced. Open them in the
  review to compare; nothing there downloads.
- **History** (Brand admins and owners; `GET /api/assets/<id>/history`, `src/history.js`, `public/js/history.js`): one
  timeline, oldest first: uploaded, every detail change with before and after (`asset.edit` now records `changes`),
  submitted, returned with the note, unpublished, approved, versions, extra files, opened for feedback, and the review
  comments from the feedback tool, so you can see how the final asset got approved.
People & roles uses the shared directory picker.

### Roles from Yondr Ops

Owners can also manage these roles in **Ops → People & roles** (owner's decision, 4 Dec 2026: one place for every
portal's roles). Ops never writes this database: it calls the library's own endpoint over its service binding, with the
owner's own `yondr_session` (nothing else of theirs), `X-Yondr-Assets: 1` and `Origin: https://ops.overyondrdev.com`
(`src/ops-roles.js`; that origin is accepted on this path only, and no CORS is sent, so only the Ops Worker can make the
call):

| Method + path | What |
| --- | --- |
| `GET /api/ops/roles` | `{ portal: 'assets', roles: [{ id, label, admin }], none_label: 'Viewer (no role)', hint, people: [{ email, name, role, locked, granted_by, granted_at }] }`; owners from `OWNER_EMAILS` have `locked: 'secret'` |
| `PUT /api/ops/roles` | `{ email, role }` (`'contributor'`, `'admin'`, `'owner'` or `null` = Viewer) → `{ ok, changed, people }` |

Only **owners** may use it (Brand admins, contributors and viewers get 403; Brand admins still manage Contributors on
People & roles here). Owners set in `OWNER_EMAILS` can't be changed (409), nobody changes their own role from Ops (403)
and the last owner stays (409). Each change is audited (`role.set` / `role.remove`) with `"via": "ops"` and the owner who
made it.

## Sign-in and security

- Every request (pages, files, API) checks the Yondr session (`src/yondr-session.js`, an **unchanged copy** of
  `overyondr-website-v1/auth/src/session.js`; CI compares them byte for byte). Signed out: pages 302 to
  `https://auth.overyondrdev.com/login?return=…`, API 401 JSON. Public: `/robots.txt`, `/brand/*`, the
  token-only `GET /api/ops/usage`, and `/email/unsubscribe` (the roundup's signed one-click link: it can only
  turn that person's roundup off; a GET redirects to Email settings; README "Notifications and email").
- Static files are bundled into the Worker (`scripts/build-static.mjs` → `src/static.generated.js`), so they are
  gated too, and deploys work from Claude cloud sessions.
- CSRF: every state change needs `X-Yondr-Assets: 1` and this site's `Origin` (or, for `PUT /api/ops/roles` only,
  `https://ops.overyondrdev.com`: "Roles from Yondr Ops"). No CORS.
- `POST /api/library-match` (signed in): Marketing Requests' "already in the library?" check, as the person, from
  `Origin` = the Marketing Requests site on this path only ("Marketing Requests: library matches").
- `GET /api/ops/my-role` (signed in, like every API route): `{ portal: 'assets', role }` for the session that asks,
  nothing else. The feedback tool calls it as the person over its service binding to decide who sees everyone's
  comments on an asset ("Asset review"). No token.
- CSP: `script-src 'self' https://auth.overyondrdev.com https://feedback.overyondrdev.com`, `connect-src` likewise
  (staging: `https://staging-feedback.overyondrdev.com` instead), `img-src 'self' data: blob:` plus the feedback tool and
  `https://lh3.googleusercontent.com` (Google photos for the UI kit's avatars, loaded with no referrer),
  `style-src 'self' 'unsafe-inline'` (for the feedback widget only); no inline scripts, and no inline styles in this
  app's markup (`npm run check`).
  Stored files are served with a sandboxing CSP and `nosniff`; anything not an image/PDF/video/audio/font is an
  attachment; SVGs with scripts are refused at import; HTML/XML uploads are stored as `application/octet-stream`.
- `workers_dev` and `preview_urls` are `false`. `DEV_EMAIL` is honoured on localhost only.

## Look and navigation (the UI kit)

The library uses the platform's **UI kit** (owner's decision, 12 Dec 2026: the warm "A" look, the light collapsible
sidebar and Google avatars; overyondr-website-v1 handbook 13 "UI kit"). `public/yondr-ui.css`, `public/yondr-shell.js`
and `public/yondr-avatar.js`, with the portal icon map `public/yondr-icons.js` and `.css`, are **unchanged copies** of
overyondr-website-v1 `scripts/shared/` (CI compares them byte for byte, `npm run check` checks their source line);
change them there first. The sidebar header shows the Asset Library tile (`toolIcon`; handbook 13 "Portal icons"). `public/app.css` maps its own names
(`--paper`, `--ink`, `--forest`…) onto the kit's tokens and restyles the app's components (cards, tiles, chips,
buttons, fields) in the kit's look: page `#FCFDF8`, sidebar `#F7F9F1`, Milling regular, Exposure [-20] for H1 only,
at most two weights (600 only for tiny counts and initials).

- **The sidebar** (`renderShell()` in `public/app.js`, `YondrShell.mount`): Search (`/`), **Upload** (the one Dark
  Green button; Contributors and up), **Browse**, **Verticals** (Education, Entertainment, Commercial as coloured
  squares), **Library** (Collections → My collections, Brand guidelines → owners' `/manage/guidelines`, everyone
  else the logo guidelines PDF in a new tab, Requests → My requests, or everyone's for Brand admins with the open count;
  Contributors also My uploads with their drafts' count), **Brand admin** (Insights, Manage with the count to review,
  People & roles, Settings). At the bottom: **Tour** (replays the tour, see "Tour" below), **you** (`/me`: your downloads, requests,
  collections, uploads and **Sign out**) and **Collapse** (`[`; a 64 px rail with tooltips and count dots, remembered
  per person, starting collapsed below 1024 px). Phones (≤ 720 px): a slim top bar with the menu, the logo and your
  avatar, and the sidebar as a drawer. The sidebar only hides; the Worker enforces every role as before.
- **Avatars**: every person is drawn by `YondrAvatar` (their Google photo, else first and last initials on a brand
  tint): you in the sidebar and the phone bar, People & roles, the uploader in Review & manage and Manage asset,
  *Everyone's* requests, and the asset review (above). The photos come from `https://auth.overyondrdev.com` (CSP
  `img-src https://lh3.googleusercontent.com`, `connect-src https://auth.overyondrdev.com`); on staging the test sign-in
  gets none, so everyone shows initials. Insights shows counts only, never people.
- **The footer** under every page: *Can't find it?*, the logo guidelines, the marketing address and *Feedback about
  this site*.
- **Dark mode**: not yet. `index.html` pins `<html data-theme="light">` until the app's own CSS is converted to the
  kit's `light-dark()` tokens (asset previews, the download panel and the review keep their own colours).

## Brand type (Exposure and Milling)

The whole app is set in the Yondr brand fonts, **Exposure and Milling from 205TF** (owner's decision, 11 Dec 2026;
overyondr-website-v1 handbook 10 and 13 "Brand type"): H1 Exposure [-20], everything else Milling Triplex 1mm regular
(the UI kit's soft type, 12 Dec 2026: `public/app.css` sets the H2, eyebrow and button tokens to Milling regular).
- `public/yondr-type.css` (the `@font-face` rules, metric-matched fallbacks, tokens `--font-display`, `--font-text`,
  `--font-h2`, `--weight-*`, `--track-*` and the `.yt-*` classes) and `src/yondr-fonts.js` (serves `/fonts/*`) are
  **unchanged copies** of overyondr-website-v1 `scripts/shared/`; CI compares them byte for byte. `public/app.css`
  maps its `--display` / `--text` to those tokens.
- The font files are licensed and this repository is public: they are **never committed** (`npm run check` fails on
  any 205TF font file). They live in the private R2 bucket `yondr-v1-licensed-fonts`, bound read only as
  `YONDR_FONTS` in production and staging (the one bucket staging may share; `scripts/staging-rules.mjs`).
- `/fonts/*` is served **only after the sign-in**, only the known files, same-origin (`font-src 'self'`,
  `Cross-Origin-Resource-Policy: same-origin`, no CORS), cached `private, immutable` (hashed names). Never a
  download, never on a public page; emails keep Fraunces / Inter Tight names with system fallbacks.
- Locally: put the woff2 files into the local bucket (`npx wrangler r2 object put yondr-v1-licensed-fonts/fonts/<name>
  --local --file …`, git-ignored `.wrangler/`); without them the metric-matched fallbacks show.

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

Locally, the footer under each page has an "Act as" switcher (localhost only) to try the roles with fictional people. The local
Images simulation supports resizing and format changes; fit/gravity/background are exact only on Cloudflare.

Checks: `npm run check` (bundle, syntax, Wrangler safety, additive SQL, CSP rules, no personal emails, secret scan,
staging guard rails), `npm test` (Worker end-to-end, render rules, TIFF decoder against libtiff-written files, importer
helpers, notifications and the review setting, the staging twin), `npm run deploy:dry`.

**One class, one layout** (owner's screenshot, 25 Dec 2026: an open comment's name, text, spot and Agree buttons were
squeezed side by side because the Conversation tab had reused the class `.rv-msg` with another layout further down
`app.css`): `npm run check` fails when a bare class selector gets two different `display` values in the same stylesheet
and @media context (`scripts/css-conflicts.mjs`, `test/css-conflicts.test.js`); give a new component its own class or
scope the rule (`.notes > .note`). The staging test *an open comment reads top to bottom* (`e2e/review.spec.mjs`, at
1000, 1440 and 375 px) checks the open comment's parts stack at full width, then runs the shared layout check.

## Staging

**https://staging-assets.overyondrdev.com** is the staging twin: Worker `yondr-asset-library-staging` (`env.staging` in
`wrangler.jsonc`), its own D1 `yondr-asset-library-staging` and R2 `yondr-asset-library-staging`, fictional people
only, a red **STAGING · test data** ribbon on every page. **Every change goes there first** (`npm run deploy:staging`),
then the end-to-end tests run, then it goes live. Everything staging-only is in `src/staging.js`, behind
`STAGING = "1"` (only `env.staging` sets it; `npm run check:staging` fails the build if production ever gets it).

- **Sample library**: the seed's collections, the six wordmark colourways and the two typefaces (`scripts/seed-data.mjs`,
  shared with `scripts/seed.mjs`; files from `public/brand`), plus small generated samples across the three verticals (photos, decks and flyers as one-page PDFs, social posts; one In review,
  one whose rights end in 7 days), and the **asset review demo** `smprevdemo` (a two-page SVG flyer with versions v1 and
  v2, **Approved**, with assigned, in-progress and won't-change comments, so an owner can try Publish) and `smprevdemob`
  (option B, **Changes requested**); their fictional comments, reactions, question, mention and review states are seeded in the feedback tool's twin by
  `POST /__staging/seed-review`, which `npm run seed:staging` calls too). Never production files. `npm run seed:staging` (needs a CI key) empties staging and
  loads it again.
- **Test people** (`src/test-people.js`): Val Viewer, Colin Contributor, Bea Brand-admin, Oscar Owner (a D1 owner), Lee Library-owner (an owner here but not in the feedback tool, as the real owners are).
- **Test sign-in**: a `yondr_test_session` cookie for those people only, signed with a staging-only key
  (`STAGING_TEST_JWK` / secret `STAGING_TEST_PRIVATE_JWK`) and checked with the unchanged `src/yondr-session.js`.
  `POST /__staging/test-login` hands one out to the tests (CI key) or to a real owner (**Staging tools** →
  *Try it as someone else*, 2 hours). That button signs in on the feedback tool's twin too (its form posts there first,
  which sends you back to `/__staging/continue`, where `/__staging/handoff.js` finishes here), so the asset review
  shows that person's comments; *Stop acting* goes the same way. The live library has no `STAGING`, so it never accepts one.
- **The feedback tool's twin**: staging pages load `https://staging-feedback.overyondrdev.com/widget.js` (the HTML is
  rewritten in `withRibbon`, and the CSP allows that host instead of the live one), so nothing from staging reaches the
  live feedback tool. The twin asks `GET /api/ops/my-role` with its own test session, signed with ITS staging key: that
  public key is `STAGING_FEEDBACK_TEST_JWK` (staging vars only; `npm run check:staging` refuses it in production) and is
  accepted for this library's fictional people only.
- **Marketing Requests' twin** (staging-requests.overyondrdev.com) asks `POST /api/library-match` with its own test
  session: its public key is `STAGING_REQUESTS_TEST_JWK` (staging vars only; refused in production), accepted for its
  fictional people only (`REQUESTS_TEST_EMAILS` in `src/test-people.js`), who are Viewers here.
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
the review setting), `email.spec.mjs` (the email rule: an ask in the Outbox and under *Waiting for you*, the answer in
Notifications only, Email settings at 375 px, the one-click link refusing a bad token) and `permissions.spec.mjs` (each role through the API and UI, signed out, the live site refusing a
test session), `rework.spec.mjs` (one download panel per kind and downloads, the guidelines modal with "Coming soon"
and seeded content, add to my collection → home, a Brand admin features an asset → Featured assets, a Brand admin uploads a
version in Manage asset, contributors and viewers kept out of management, People & roles read-only for a Brand admin
and admin roles refused), `verticals.spec.mjs` (first-visit vertical picker → quick types with counts → an asset → Copy link → the link signed out → sign-in → back on the asset; "not available"; site feedback is about the site: the tab steps aside on asset pages and *Feedback about this site* opens it, with its API answered by the test so nothing reaches the live feedback tool) `compare.spec.mjs` (the compare view of a flyer collection at 1280/768/375 incl. the layout check, its lightbox by keyboard, flyer tiles uncropped) `layout.spec.mjs` (the layout check below) and `review.spec.mjs` (the asset review on the demo flyer across both
twins: avatars and a stack, the review state and digest, Show markup, the hover preview, the toolbar → clicking near
existing comments offers them with Agree → a Viewer clicks to comment and it is at that spot after a reload → regular
users see only their own and a thread they were mentioned in → a question in the thread, answered by the author, who
resolves it → filters → v1, Carry forward, Compare → an owner's arrow comment and decision, the review state Approved
for everyone → the keyboard path → phones (bottom sheets) → the feedback tool unreachable → layout at 375, 768, 1280;
it needs a CI key on the feedback twin too, `FEEDBACK_STAGING_TEST_SESSION_KEY`, defaulting to the same key, and is
skipped without one; `REVIEW_SHOTS=<dir>` saves screenshots). `E2E_CHROME=/usr/bin/google-chrome` uses an installed Chrome. `STAGING_TEST_SESSION_KEY=… npm run e2e:staging` (in a Claude cloud session also `NODE_USE_ENV_PROXY=1`).
**Layout check** (`e2e/layout.mjs`, run by `layout.spec.mjs` on the key pages at 375, 768 and 1280 px, incl. My collections, Manage asset, Brand
guidelines, People & roles and Manage asset as a Brand admin, and the guidelines and "Add to my collection" modals): no
horizontal scroll; no text on an image, canvas, svg or preview area (`data-preview`) inside the same card or tile;
no heading, label, button or link clipped without an ellipsis; nothing to press or read in the strip at the right edge
where the feedback tab sits. It measures boxes, not pixels, so it is deterministic. The rule behind it (handbook 13):
previews and text never overlap, and pages leave room for the feedback tab (`--tab-room` in `public/app.css`). The
helper (`e2e/layout.mjs`) is a byte-identical copy of the canonical overyondr-website-v1 `scripts/layout.mjs` (change it there first); it also checks *spill* (nothing sticks out of its card).
The workflow `.github/workflows/e2e-staging.yml` runs them after each staging deploy, on weekday mornings and on demand;
it is skipped with a notice until the repository secret exists. **The one owner step**: open
https://staging-assets.overyondrdev.com/__staging/ signed in with your own account → **Create a CI key** → GitHub →
Settings → Secrets and variables → Actions → New repository secret `STAGING_TEST_SESSION_KEY`, paste.

**One end-to-end run at a time** (26 Dec 2026): the feedback tool's staging twin is shared by its own suite and the
Asset Library's review suite, and a reset by one wiped the other's data mid-run (a different test failed on each run).
Every run now claims the twin's lock first (`POST /__staging/lock` with a CI key and an `owner`; held → 423, the run
waits up to 25 minutes) and releases it at the end (`POST /__staging/unlock`; global-setup / global-teardown). A
crashed run's lock expires by itself after 30 minutes; the lock survives a reset.

## Deploy

Staging first: `CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=3fac6c19097c5692e17198cffa818085 npm run deploy:staging`,
then the end-to-end tests. Live: `CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=3fac6c19097c5692e17198cffa818085 npm run deploy` (runs the checks and
tests, then `wrangler deploy`). After merging, deploy `main` to staging again so the twin matches live. Check https://assets.overyondrdev.com signed out (→ sign-in page) and signed in.
Roll back: Ops → Deploys, or Cloudflare → Workers → yondr-asset-library → Deployments.

Seed (idempotent; this app's own database and bucket): `node scripts/seed.mjs --remote --logos <dir>`.

## Auto-fix

Yondr Ops can fix **objective bugs** reported with the feedback widget, and build what an **owner** asks for with
**Implement** in the feedback tool, automatically: Ops opens a GitHub issue labelled `autofix`, the `autofix.yml`
workflow lets Claude Code edit files and run `npm run check`, `npm test` and `npm run deploy:dry`, and a separate step
checks the change mechanically (at most 10 files and 200 lines; no binaries) before it opens a pull request.
`autofix-guard.yml` checks it again and tells Ops; `autofix-report.yml` tells Ops when it merged or its CI failed.

- **Never changed automatically:** sign-in, routing and the CSP (`src/index.js`, `src/auth.js`, the session copy), the
  CSRF rule (`src/http.js`), the stored-file sandbox (`src/files.js`), the Cloudflare Images cost guard
  (`src/render.js`, `src/usage.js`, `src/settings.js`), `src/ops-roles.js`, `src/schema.js`, staging and its fictional
  people, `scripts/`, `e2e/`, Wrangler/CI config, dependencies and the tests of those areas.
- **Nothing goes live without an owner:** each pull request waits for **Approve and publish** in Ops
  (ops.overyondrdev.com → Auto-fixes). Staging first: try the branch on staging (`npm run deploy:staging` on the
  `autofix/ops-<id>` branch) before approving; Ops asks the owner to confirm that.
- **After the merge:** the merge is not live until someone runs `npm run deploy`: Ops waits for that deployment (and
  reminds the owners), then watches the site and reverts automatically if anything breaks (a revert needs a deploy
  too).
- **Set-up (owner):** the org secrets `OPS_INGEST_TOKEN`, `ANTHROPIC_API_KEY` and `AUTOFIX_PR_TOKEN` and the org
  variable `AUTOFIX_ACTORS` must include this repository; until then the workflow does nothing. Details, security and
  the full flow: `Overyondrdev/yondr-ops` README "Auto-fix"; the owner's rules: overyondr-website-v1
  docs/OPERATIONS.md §6.3 and handbook 07.

## Later (hooks left in place)

- Ops alert on the usage endpoint (`GET /api/ops/usage`).
- More types (icons, templates, video, documents): the data model and importer already take them (the importer guesses
  `deck` for .pptx/.key or "deck/presentation/slides" in the name, `flyer` for "flyer/one-pager").

## Tour

The Asset Library's tutorial (owner, 13 Dec 2026; handbook 13 "Tours"): the UI kit's `public/yondr-tour.js` and
`yondr-tour.css` (unchanged copies of overyondr-website-v1 `scripts/shared/`, CI compares). It shows **once, on a
person's first visit**, tracked by login in D1 (`tour_progress`, `GET`/`POST /api/tour`, `src/tour.js`; CSRF on
`POST`); **Skip** and Escape count as seen; **Tour** in the sidebar and **Tutorial** in the review toolbar's ⋯ menu replay
it. Steps (`TOUR_STEPS` in `public/app.js`, `TOUR_VERSION` 2 since 23 Dec 2026; the tour opens the first published asset
for the asset-page steps, then returns). People who saw version 1 get the new steps once, as a "New" mini tour:

| # | Who | Title | Text |
| --- | --- | --- | --- |
| 1 | everyone | Find any asset | Search by name, or pick your vertical in the sidebar. Press / anywhere. |
| 2 | everyone | Download the right file | Choose the file or size you need; the ⓘ beside a file shows its details. Drafts never download. |
| 3 | everyone | Comment on the spot | Click the asset to comment on that spot. Reply, agree, or @mention a colleague. |
| 4 | everyone | Comments and conversation | Comments open from the tab on the right. The Conversation tab is for anything about the whole asset; export both, with any slide order changes, from the ⋯ menu. (v2) |
| 5 | everyone | Keep your favourites | Save the assets you use most in a collection. |
| 6 | Contributors | Add new assets | Upload here. A Brand admin approves them before anyone sees them. |
| 6 | Brand admins, owners | Approve uploads | New uploads and review rounds wait here for your approval. |

Minor steps (v2, `major: false`: in the "New" mini tour where their part of the page is there, not the full tour):
**See it your way** ("Slide by slide, or every slide at once (brochures also turn like a booklet). The view you are in is filled.") on decks and
brochures, and **Reorder a deck** ("Drag the slide thumbnails, or the slides in All slides, to change the order. The
changes go with the feedback.") on decks.
Asset-page steps wait until their target has stopped moving (`settle` in `public/app.js`: fonts, "Read more", thumbnails
and comments arrive after the first draw) so the highlight lines up (owner, 23 Dec 2026).

**A new feature:** add a step with `since: TOUR_VERSION + 1` and bump `TOUR_VERSION`: people who saw the tour get a mini
tour of only the new steps, once. `major: false` keeps a step out of the full tour (put its text in this README).
Staging resets empty `tour_progress`, so test people start fresh. `e2e/tour.spec.mjs` covers the first visit, Skip,
replay, the mini tour after a version bump, the role steps and the phone bottom card; other specs switch the tour off
(`localStorage['yondr-tour.off']`).

