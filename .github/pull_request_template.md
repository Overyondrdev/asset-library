## What changed

## Who is affected
<!-- People browsing/downloading, contributors, Brand admins, other repos (Affects: …), or nobody yet. -->
Affects:

## Checks
- [ ] `npm run check`, `npm test` and `npm run deploy:dry` pass
- [ ] Deployed to staging (`npm run deploy:staging`) and `npm run e2e:staging` is green
- [ ] Schema changes are additive and idempotent (`IF NOT EXISTS` / `ADDED_COLUMNS`); nothing is deleted
- [ ] Sign-in on every request, roles enforced in the Worker, CSRF unchanged, or the change is explained here
- [ ] New Cloudflare Images work goes through the cached, counted, capped path (`src/render.js`)
- [ ] Person fields use the shared directory picker
- [ ] Checked at desktop width and 375 px, keyboard only
- [ ] README / CLAUDE.md updated
- [ ] No secrets or personal email addresses
