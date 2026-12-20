# asset-library — instructions for Claude

**Start with the [overyondrdev.com Handbook](https://github.com/Overyondrdev/overyondr-website-v1/blob/main/docs/handbook/README.md)**:
the single source of truth for the platform. Read
[docs/PLATFORM.md](https://github.com/Overyondrdev/overyondr-website-v1/blob/main/docs/PLATFORM.md) before changing
sign-in, deploys, DNS or Cloudflare settings, and
[docs/OPERATIONS.md](https://github.com/Overyondrdev/overyondr-website-v1/blob/main/docs/OPERATIONS.md) for how
sessions work.

The Yondr Asset Library: Worker `yondr-asset-library` on **assets.overyondrdev.com**, D1 `yondr-asset-library`, private
R2 `yondr-asset-library`, Cloudflare Images binding `IMAGES`. README.md has every feature, the resizing and cost-cap
rules, data, roles, secrets and deploy.

## Where things live
| Path | What |
| --- | --- |
| `src/index.js` | Routing, sign-in gate on every request, static files, CSP (incl. the feedback widget) |
| `src/http.js` | CSRF rule (`X-Yondr-Assets: 1` + own Origin), JSON helpers |
| `src/auth.js` | Who is signed in (`DEV_EMAIL` on localhost only), roles (`OWNER_EMAILS` secret + D1 `roles`) |
| `src/assets.js` | Visibility and edit rules, catalogue, details, workflow, versions, extra files, duplicates |
| `src/library.js` | Collections, downloads, searches, requests, Insights, People & roles |
| `src/render.js`, `src/usage.js` | Cloudflare Images transformations, R2 rendition cache, monthly usage cap |
| `src/uploads.js` | Single and multipart uploads to R2 |
| `src/files.js` | Serving stored files (sandboxing CSP, attachments) |
| `src/schema.js` | D1 schema, applied automatically; additive only (`ADDED_COLUMNS`) |
| `src/notify.js`, `src/daily.js`, `src/mailrules.js` | Notifications (the bell) and email under the platform's email rule (Resend; off until `RESEND_API_KEY` is set), Email settings, the timed jobs run on requests (held emails, reminders, daily summaries, rights expiry) |
| `src/settings.js` | Owner settings: transformation cap, warning level, `require_review` |
| `src/staging.js`, `src/test-people.js` | The staging twin only (`STAGING = "1"`): test sign-in, reset, sample library, Outbox, ribbon |
| `src/yondr-session.js` | **Unchanged copy** of `overyondr-website-v1/auth/src/session.js` (CI compares) |
| `public/js/verticals.js` | Verticals (universal rule), quick types, brand palette, asset links `/a/<id>/<slug>`: pure, shared by the page and the Worker |
| `public/js/review.js`, `review-model.js`, `review-api.js` | The asset review viewer on asset pages (README "Asset review"): click to comment, avatars, threads, toolbar, versions; pure rules; the feedback tool's API (comments live there) |
| `public/app.js`, `public/js/*.js` | The app (plain ES modules): shell + browse, `detail.js` (asset pages, download panel, type tester), `manage.js`, `import.js` (bulk import), `tiff.js` (TIFF decoder + EXIF), `core.js` |
| `scripts/seed.mjs`, `scripts/seed-data.mjs` | Seeds collections, the six wordmarks and the two typefaces (via wrangler; `--local` / `--remote`); the content lives in `seed-data.mjs` |
| `scripts/seed-staging.mjs`, `scripts/check-staging.mjs`, `e2e/` | Staging sample library, staging guard rails, Playwright end-to-end tests (README "Staging") |
| `scripts/check.mjs` | Repo rules: syntax, Wrangler safety, additive SQL, CSP, no personal emails, secret scan |
| `test/` | `node --test`; fake D1/R2/Images in `test/helpers.js`; TIFF fixtures written by libtiff |

## Auto-fix
`.github/workflows/autofix.yml`, `autofix-guard.yml` and `autofix-report.yml` let Yondr Ops fix objective bugs from the
feedback tool, and build an owner's **Implement** requests, automatically (rules: overyondr-website-v1
docs/OPERATIONS.md §6.3; flow, setup and security: `Overyondrdev/yondr-ops` README "Auto-fix"). Only issues labelled
`autofix` by the ops account (variable `AUTOFIX_ACTORS`) start them, and nothing runs until the `OPS_INGEST_TOKEN`,
`ANTHROPIC_API_KEY` and `AUTOFIX_PR_TOKEN` secrets reach this repository. The builder runs `npm run check`, `npm test`
and `npm run deploy:dry`; it may never change sign-in, routing and the CSP (`src/index.js`, `src/auth.js`, the session
copy), the CSRF rule (`src/http.js`), the stored-file sandbox (`src/files.js`), the Cloudflare Images cost guard
(`src/render.js`, `src/usage.js`, `src/settings.js`), `src/ops-roles.js`, `src/schema.js`, staging and its fictional
people, `scripts/`, `e2e/`, Wrangler/CI config, dependencies and the tests of those areas (`FORBIDDEN`, checked twice).
Its pull requests go live only after an owner's **Approve and publish** in Ops, which asks the owner to try the branch
on staging first (`npm run deploy:staging`). The merge is not live until someone runs `npm run deploy`: Ops waits for
that deployment (and reminds the owners), then watches the site and reverts automatically if anything breaks (a revert
needs a deploy too). Keep `FORBIDDEN` identical in `autofix.yml` and `autofix-guard.yml`; changes to these workflows go
through the owner (CODEOWNERS `.github/`).

## Rules
- **Sign-in on everything** except `/robots.txt`, `/brand/*`, the token-only `GET /api/ops/usage` and the signed
  one-click `/email/unsubscribe` (it can only turn one person's daily summary off; its signing key is derived from
  `RESEND_API_KEY`, no new secret; README "Notifications and email"). Pages → 302 to
  `loginUrl(request)`, API → 401 JSON. No Cloudflare Access fallback. `workers_dev` and `preview_urls` stay `false`.
- **Keep `src/yondr-session.js` byte-identical** to `overyondr-website-v1/auth/src/session.js`; update it in a PR of
  its own when upstream changes.
- **Roles are enforced in the Worker**; the page only hides. Only published, unexpired assets are visible to Viewers,
  plus drafts a Brand admin opened for feedback (`openForFeedback`: viewable for comments; README "Drafts open for
  feedback"). **Nothing unpublished downloads, for anyone** (drafts, in review, open for feedback; Brand admins and
  owners included; owner, 8 Dec 2026): `canDownload` in `src/assets.js`, enforced on files, renders and the download
  log. The review shows page images and previews only; the app's own processing reads use `canProcess`, never a link.
- **Staging** (`src/staging.js`): everything staging-only is behind `STAGING = "1"`, which only `env.staging` in
  `wrangler.jsonc` may set; `npm run check:staging` fails if `STAGING`/`STAGING_TEST_JWK` reach the production config,
  or staging shares a database, bucket or host, sends email, or has an Images cap above 100. Fictional people only.
- **Email** goes through `notify()` in `src/notify.js` (Resend, `assets@overyondrdev.com`; on staging the Outbox) and
  follows the platform's email rule (handbook 06; `src/mailrules.js`): only asks are emailed (right away, never
  switched off, at most two reminders); everything else is the bell (Notifications) and the optional daily summary.
  A new notification gets a kind in `KINDS` and is listed in README "Notifications and email", with a test.
- **Person fields use the shared directory picker** (overyondr-website-v1 docs/PLATFORM.md §8): `data-people` on the
  input, `https://auth.overyondrdev.com/people-picker.js` in `public/index.html`, the auth host in the CSP's
  `script-src`/`connect-src`. No `<datalist>`s or staff dropdowns.
- **Data is additive**: new tables/nullable columns only; assets are archived, never deleted; stored files are never
  deleted (`npm run check` enforces it). Locally use `--local`; remote database commands only with the owner's say-so.
- **Cost guard**: every new Cloudflare Images derivative goes through `getOrCreateRendition`/`makeMaster` (cached,
  counted, capped). Don't call `env.IMAGES` anywhere else, and keep vector rasterising and previews in the browser.
- CSP-clean front end: no inline scripts or `style=` attributes (use `data-bg`/`data-w`… applied via the CSSOM);
  render with the escaping `html` template from `public/js/core.js`. Accessible (keyboard, focus, labels, ARIA),
  works at 375 px, `prefers-reduced-motion` respected, Yondr Brand Guidelines v1.0 (Fraunces + Inter Tight).
- Never invent brand rules, statistics or licence terms: guidance comes from the brand guidelines or the brand team.
- **Never commit secrets, personal email addresses or client data** (this repository is public). Owners are the
  `OWNER_EMAILS` secret or D1 rows. Tests and examples use the fictional people allowed in `scripts/check.mjs`.
- No runtime dependencies (ask first). Dev dependencies: `wrangler`, and `@playwright/test` for the staging end-to-end
  tests only. Keep `public/` under 1 MB.
- **Docs move with code**: README.md (and the handbook in `overyondr-website-v1`, via the hub) in the same PR.

## How to ship a change
1. Branch from `main` (`feature/<name>`, `fix/<thing>`).
2. `npm ci` (first time), `npm run check`, `npm test`, `npm run deploy:dry`. All must pass. Look at it in
   `npm run dev` at desktop width and 375 px.
   **Staging first:** `npm run deploy:staging`, then `npm run e2e:staging` (README "Staging"); the owner can try it on
   https://staging-assets.overyondrdev.com before it goes live. Never copy production data to staging.
3. Commit, push, open a PR into `main` using `.github/pull_request_template.md`. Never push or force-push `main`.
4. **When the PR is ready, merge it yourself (squash) — don't wait for the owner** (owner's standing instruction,
   OPERATIONS.md §2): ready = the **build** check green, branch up to date with `main`, docs updated, no open review
   questions. Still **ask first** for: DNS or Access changes, moving or attaching domains, deleting data or databases,
   sign-in or secret changes, new secrets or tokens, raising spend (e.g. Cloudflare Images plan), and anything the
   owner asked to approve.
5. Deploy: `npm run deploy` (README "Deploy"), then check https://assets.overyondrdev.com signed out (sign-in page)
   and signed in, and say what you checked. Then deploy `main` to staging again. Delete the merged branch.
