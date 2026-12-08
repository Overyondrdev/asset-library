// Asset review (README "Asset review"), across the two staging twins: this library (staging-assets) draws the review
// viewer, the feedback tool's twin (staging-feedback) keeps the comments. Fictional people and comments only: the demo
// flyer `smprevdemo` (two pages, v1 and v2) and its comments (yondr-feedback REVIEW_DEMO, POST /__staging/seed-review).
//   avatars and a stack → hover preview → click near existing comments: "Comments near here" with Agree → click to
//   comment elsewhere (it is at that spot after a reload) → everyone sees everyone's comments (the default visibility);
//   "own" still filters → reply and a question, answered by the author → resolve → filters → versions: v1, carry
//   forward, compare → Assign to…, In progress, Done, Won't change → the keyboard path → phones → Publish (owners, only
//   when Approved, the open-comment check; then read-only) and Reopen review → the second demo in Changes requested →
//   the feedback tool unreachable → the layout check at 375, 768, 1280.
// Needs a CI key on BOTH twins: STAGING_TEST_SESSION_KEY (this library) and FEEDBACK_STAGING_TEST_SESSION_KEY (the
// feedback tool; defaults to the same key). Skipped when the feedback twin doesn't accept it.
// REVIEW_SHOTS=<dir> saves screenshots of each state (deviceScaleFactor 2).
import { mkdirSync } from 'node:fs';
import { expect, request as pwRequest, test } from '@playwright/test';
import { BASE, KEY, P, proxy } from './helpers.mjs';
import { expectCleanLayout } from './layout.mjs';

const FEEDBACK = BASE.replace('staging-assets', 'staging-feedback');
const FKEY = process.env.FEEDBACK_STAGING_TEST_SESSION_KEY || KEY;
const SHOTS = process.env.REVIEW_SHOTS || '';
const DEMO = { id: 'smprevdemo', title: 'Sample flyer: Review demo', v1: 'vsmprevdemo1', v2: 'vsmprevdemo2' };
const NO_TAB = { tabStrip: { wide: 0, narrow: 0 } }; // asset pages hide the feedback tab
test.describe.configure({ mode: 'serial' });

let ids = {};
test.beforeAll(async () => {
  const ctx = await pwRequest.newContext({ ...proxy });
  const r = await ctx.post(`${FEEDBACK}/__staging/reset`, { headers: { 'x-staging-key': FKEY }, data: { seed: false } });
  if (r.ok()) {
    const s = await ctx.post(`${FEEDBACK}/__staging/seed-review`, { headers: { 'x-staging-key': FKEY }, data: { assets_base: BASE } });
    expect(s.status(), 'seed the review demo').toBe(200);
    ids = (await s.json()).ids;
  }
  await ctx.dispose();
});

/** A browser signed in as this person on both twins (two host-only test cookies). */
async function pageAs(browser, email, { width = 1280, height } = {}) {
  test.skip(!ids.headline, 'the feedback staging twin did not accept FEEDBACK_STAGING_TEST_SESSION_KEY');
  const context = await browser.newContext({ baseURL: BASE, viewport: { width, height: height || (width < 700 ? 812 : 900) }, deviceScaleFactor: SHOTS ? 2 : 1, ...proxy });
  await context.addInitScript(() => { try { if (!localStorage.getItem('vertical')) localStorage.setItem('vertical', 'all'); } catch { /* ignore */ } });
  for (const [base, key] of [[BASE, KEY], [FEEDBACK, FKEY]]) {
    const res = await context.request.post(`${base}/__staging/test-login`, { headers: { 'x-staging-key': key }, data: { as: email } });
    expect(res.status(), `test sign-in as ${email} on ${base}`).toBe(200);
  }
  return context.newPage();
}
async function shot(page, name, el = null) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(350);
  await (el || page).screenshot({ path: `${SHOTS}/${name}.png` });
}
const viewer = (page) => page.locator('[data-review]');
const canvas = (page, i = 0) => page.locator('[data-canvas]').nth(i);
const pop = (page) => page.locator('[data-rv-pop]');
const panel = (page) => page.locator('[data-rv-panel]');
const marker = (page, id) => page.locator(`[data-mk="${id}"]`);
async function open(page, query = '') {
  await page.goto(`/a/${DEMO.id}${query}`);
  await expect(page.getByRole('heading', { level: 1, name: DEMO.title })).toBeVisible();
  await expect(page.locator('[data-review] .rv-img')).toBeVisible();
  await expect(panel(page).locator('[data-rv-loading]')).toHaveCount(0);
  await page.evaluate(() => Promise.all([...document.querySelectorAll('.rv-img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))));
  await viewer(page).locator('.rv-body').scrollIntoViewIfNeeded();
}
/** Click (or drag) on the page image at relative coordinates. */
async function onAsset(page, x, y, { to = null, pane = 0 } = {}) {
  const img = await page.locator('.rv-img').nth(pane).boundingBox();
  await page.mouse.move(img.x + img.width * x, img.y + img.height * y);
  await page.mouse.down();
  if (to) await page.mouse.move(img.x + img.width * to.x, img.y + img.height * to.y, { steps: 8 });
  await page.mouse.up();
}

test('a Brand admin sees avatars on the asset, a stack where comments are close, the review state and digest', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await open(page);
  // The site's feedback tab steps aside on asset pages; "Feedback about this site" is in the toolbar's More menu.
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('no-fb-tab'))).toBe(true);
  await expect(page.locator('[data-rv-strip]')).toContainText('Approved');
  await expect(page.locator('[data-rv-strip]')).toContainText('Approved by Bea B.');
  // Brand admins approve; only owners publish.
  await expect(page.locator('[data-publish]')).toHaveCount(0);
  await expect(page.locator('[data-rv-strip] .rv-digest')).toContainText(/\d+ open: /);
  // Page 1 of v2: the three headline comments form a stack (or two), the date block and the school logo (carried from v1).
  await expect(page.locator('[data-stack]')).toHaveCount(1);
  await expect(page.locator('[data-stack]')).toContainText('2');
  await expect(page.locator('[data-stack]')).toHaveAttribute('aria-label', /comments here, by /);
  await expect(marker(page, ids.date)).toHaveAttribute('aria-label', /Comment \d+ by Colin C\., page 1, open/);
  await expect(marker(page, ids.school)).toBeVisible();
  await expect(marker(page, ids.school)).toHaveClass(/is-carried/);
  await expect(marker(page, ids.date).locator('.rv-av')).toHaveText('CC');
  // The resolved comment is hidden by default; Show markup off hides everything for a clean view.
  await expect(marker(page, ids.typo)).toHaveCount(0);
  await shot(page, '02-markers-avatars-and-stack', viewer(page));
  await page.keyboard.press('m');
  await expect(page.locator('[data-mk], [data-stack]')).toHaveCount(0);
  await shot(page, '01-clean-view', viewer(page));
  await page.keyboard.press('m');
  await expect(page.locator('[data-mk], [data-stack]').first()).toBeVisible();
  // Hover: a quiet preview (name, first line, status).
  await marker(page, ids.date).hover();
  await expect(page.locator('[data-rv-peek]')).toBeVisible();
  await expect(page.locator('[data-rv-peek]')).toContainText('The date and time block reads small on phones');
  await shot(page, '03-hover-preview', viewer(page));
  // The toolbar.
  const tb = page.getByRole('toolbar', { name: 'Review tools' });
  for (const name of ['Comment (C)', 'Arrow (L)', 'Draw (P)', 'Hand (H)', 'Zoom in (+)', 'Zoom out (−)', 'Next page (])', 'Hide markup (M)', 'Compare versions side by side', 'More']) {
    await expect(tb.getByRole('button', { name })).toBeVisible();
  }
  await tb.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('menuitem', { name: /Feedback about this site/ })).toBeVisible();
  await shot(page, '06-toolbar', page.locator('[data-rv-toolbar]'));
  await page.keyboard.press('Escape');
  await page.context().close();
});

test('clicking near existing comments offers them first, with Agree; agreeing counts and names you', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await open(page);
  await onAsset(page, 0.32, 0.215);
  await expect(pop(page)).toBeVisible();
  await expect(pop(page).getByRole('heading', { name: 'Comments near here' })).toBeVisible();
  const oscar = pop(page).locator('.rv-near-it').filter({ hasText: 'The headline sits too close' });
  await expect(oscar).toBeVisible();
  const agree = oscar.getByRole('button', { name: /^Agree/ });
  await expect(agree).toHaveAttribute('aria-pressed', 'true'); // Bea already agreed (seed)
  await agree.click();
  await expect(oscar.getByRole('button', { name: /^Agree/ })).toHaveAttribute('aria-pressed', 'false');
  await oscar.getByRole('button', { name: /^Agree/ }).click();
  await expect(oscar.getByRole('button', { name: /^Agree/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(oscar).toContainText(/Agree: [^·]*You/);
  await expect(pop(page).locator('.rv-near-it').filter({ hasText: 'Try the lighter weight' })).toHaveCount(0); // closed (Won't change)
  await shot(page, '04-comments-near-here-with-agree', viewer(page));
  // Escape cancels the new comment; nothing was posted.
  await page.keyboard.press('Escape');
  await expect(pop(page)).toBeHidden();
  await page.context().close();
});

let valId;
test('a Viewer sees everyone\'s comments, clicks the asset to comment, and it is at that spot after a reload', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  await open(page);
  // Visibility "everyone" (owner's decision, 7 Dec 2026): Val sees everyone's comments, not only hers.
  await expect(marker(page, ids.date)).toBeVisible();
  await expect(page.locator('[data-stack]')).toHaveCount(1);
  await expect(panel(page)).toContainText('Everyone signed in sees all comments on this asset.');
  await expect(page.locator('[data-rv-strip]')).toContainText('Approved');
  await expect(page.locator('[data-set-state]')).toHaveCount(0); // only Brand admins and owners set the review state
  await expect(page.locator('[data-publish]')).toHaveCount(0);
  await onAsset(page, 0.62, 0.55);
  await expect(pop(page).getByRole('heading', { name: 'New comment' })).toBeVisible();
  await pop(page).getByRole('radio', { name: 'Wording' }).click();
  await pop(page).getByLabel('Your comment').fill('Val: can the button say “Book a place” instead?');
  await shot(page, '04b-composer', viewer(page));
  await pop(page).getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(pop(page)).toContainText('Val: can the button say');
  valId = Number(await pop(page).locator('[data-thread]').getAttribute('data-thread'));
  await page.reload();
  await open(page);
  const m = marker(page, valId);
  await expect(m).toBeVisible();
  const b = await m.boundingBox(); const s = await page.locator('.rv-img').boundingBox();
  // The marker's sharp corner (bottom-left) is the spot.
  expect(Math.abs((b.x - s.x) / s.width - 0.62)).toBeLessThan(0.01);
  expect(Math.abs((b.y + b.height - s.y) / s.height - 0.55)).toBeLessThan(0.01);
  expect((await page.context().request.get(`${FEEDBACK}/api/feedback/${ids.date}`)).status()).toBe(200);
  // Approving is for Brand admins and owners, enforced by the API.
  const r = await page.context().request.post(`${FEEDBACK}/api/reviews`, { headers: { origin: BASE, 'x-yondr-feedback': '1' }, data: { project: 'assets', asset: DEMO.id, state: 'approved' } });
  expect(r.status()).toBe(403);
  await page.context().close();
});

test('the "own" visibility (the later hierarchy) still filters: a regular user then sees their own, mentioned and assigned threads', async ({ browser }) => {
  const owner = await pageAs(browser, P.owner);
  const setVis = (v) => owner.context().request.fetch(`${FEEDBACK}/api/settings`, { method: 'PATCH', headers: { origin: FEEDBACK, 'x-yondr-feedback': '1' }, data: { review_visibility_assets: v } });
  expect((await setVis('own')).status()).toBe(200);
  const page = await pageAs(browser, P.contributor);
  await open(page);
  await panel(page).getByRole('radio', { name: 'All' }).click();
  const shown = (await panel(page).locator('[data-ent]').evaluateAll((els) => els.map((e) => Number(e.dataset.ent)))).sort((a, b) => a - b);
  expect(shown).toEqual([ids.date, ids.phone, ids.school].sort((a, b) => a - b));
  expect(shown).not.toContain(valId);
  expect((await setVis('everyone')).status()).toBe(200);
  await page.reload();
  await open(page);
  await panel(page).getByRole('radio', { name: 'All' }).click();
  await expect(panel(page).locator(`[data-ent="${valId}"]`)).toBeVisible();
  await page.context().close();
  await owner.context().close();
});

test('a Brand admin asks the author a question in the thread; the author sees "Question for you" and answers', async ({ browser }) => {
  let page = await pageAs(browser, P.admin);
  await open(page, `?comment=${valId}`);
  await expect(pop(page)).toContainText('Val: can the button say');
  await pop(page).getByLabel('Reply', { exact: true }).fill('Would “Save your place” work too?');
  await pop(page).getByLabel(/Ask Val V\. a question/).check();
  await pop(page).getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(pop(page).locator('.rv-replies li.is-q')).toContainText('Save your place');
  await pop(page).locator('.rv-react').getByRole('button', { name: /^Agree/ }).click();
  await expect(pop(page).locator('.rv-react')).toContainText('Agree: You');
  await shot(page, '05-thread-question-and-reactions', viewer(page));
  await page.context().close();

  page = await pageAs(browser, P.viewer);
  await open(page);
  await expect(marker(page, valId)).toHaveClass(/is-q/);
  await expect(panel(page).locator(`[data-ent="${valId}"]`)).toContainText('Question for you');
  await panel(page).locator(`[data-ent="${valId}"]`).click();
  await expect(pop(page)).toContainText('There’s a question for you');
  await pop(page).getByLabel('Your answer').fill('Yes, “Save your place” is better.');
  await pop(page).getByRole('button', { name: 'Send answer' }).click();
  await expect(pop(page).locator('.rv-replies li').last()).toContainText('Save your place” is better');
  // The author resolves their own comment: it leaves Open and shows under Resolved.
  await pop(page).getByRole('button', { name: 'Resolve' }).click();
  await expect(pop(page).locator('.rv-pop-head .rv-st')).toHaveText('Done');
  await page.keyboard.press('Escape');
  await expect(marker(page, valId)).toHaveCount(0);
  await panel(page).getByRole('radio', { name: 'Resolved' }).click();
  await expect(panel(page).locator(`[data-ent="${valId}"]`)).toBeVisible();
  await page.context().close();
});

test('filters: Open, Mine, Questions, Resolved, All, and a person; markers follow', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await open(page);
  const count = () => panel(page).locator('[data-ent]').count();
  const all = await (async () => { await panel(page).getByRole('radio', { name: 'All' }).click(); return count(); })();
  expect(all).toBe(12);
  await panel(page).getByRole('radio', { name: 'Resolved' }).click();
  expect(await count()).toBe(4); // the typo, the praise, Won't change, Val's
  await panel(page).getByRole('radio', { name: 'Mine' }).click();
  await expect(panel(page).locator('[data-ent]')).toHaveCount(1); // Bea's clear-space comment
  await panel(page).getByRole('radio', { name: 'Questions' }).click();
  await expect(panel(page).locator(`[data-ent="${ids.headline}"]`)).toBeVisible();
  await panel(page).getByRole('radio', { name: 'Open' }).click();
  await panel(page).getByLabel('Person').selectOption({ label: 'Colin C. (2)' });
  const colin = await panel(page).locator('[data-ent]').evaluateAll((els) => els.map((e) => Number(e.dataset.ent)));
  expect(colin.sort()).toEqual([ids.date, ids.school].sort());
  await expect(page.locator('[data-mk]')).toHaveCount(2);
  await panel(page).getByLabel('Person').selectOption('');
  await shot(page, '07-side-panel-with-filters', panel(page));
  await page.context().close();
});

test('versions: v1 shows what was left on v1; carry an older comment forward; compare v1 and v2 side by side', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await open(page);
  // On v2 (current), the open comment left on v1 is listed under "From earlier versions" with Carry forward.
  await expect(panel(page).locator('.rv-gh').filter({ hasText: 'From earlier versions' })).toBeVisible();
  await panel(page).locator(`[data-ent="${ids.footer}"]`).click();
  // Opening it shows v1 (where it was left), page 2.
  await expect(page.locator('#rv-ver')).toHaveValue(DEMO.v1);
  await expect(page.locator('.rv-pg')).toHaveText('Page 2 / 2');
  await expect(marker(page, ids.footer)).toBeVisible();
  await page.locator('#rv-ver').selectOption(DEMO.v2);
  await expect(page.locator('.rv-pg')).toHaveText('Page 2 / 2');
  await expect(marker(page, ids.footer)).toHaveCount(0);
  await panel(page).locator(`[data-ent="${ids.footer}"]`).click();
  await pop(page).getByRole('button', { name: 'Carry forward to v2' }).click();
  await expect(page.getByText('Carried forward to v2.').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('#rv-ver').selectOption(DEMO.v2);
  await expect(marker(page, ids.footer)).toBeVisible();
  await expect(panel(page).locator('.rv-gh').filter({ hasText: 'From earlier versions' })).toHaveCount(0);
  // Compare: two panes, v1 on the left, v2 on the right, each with its own markers.
  await page.locator('[data-rv-toolbar] [data-page="-1"]').click();
  await page.getByRole('button', { name: 'Compare versions side by side' }).click();
  await expect(page.locator('.rv-pane')).toHaveCount(2);
  await expect(page.locator('.rv-pane-label').first()).toContainText('v1');
  await expect(page.locator('.rv-pane-label').last()).toContainText('v2');
  await expect(page.locator('.rv-pane').first().locator(`[data-mk="${ids.school}"]`)).toBeVisible();
  await expect(page.locator('.rv-pane').last().locator(`[data-mk="${ids.date}"]`)).toBeVisible();
  await expect(page.locator('.rv-pane').first().locator(`[data-mk="${ids.date}"]`)).toHaveCount(0);
  await shot(page, '08-version-compare', viewer(page));
  await page.context().close();
});

test('Assign to…: the brand team assigns, the assignee is emailed and sees it "For me"; In progress, Done; Won\'t change needs a reason', async ({ browser }) => {
  let page = await pageAs(browser, P.admin);
  await open(page, `?comment=${ids.date}`);
  await expect(pop(page)).toContainText('The date and time block');
  await pop(page).getByLabel('Assign to').fill(P.contributor);
  await pop(page).getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(pop(page).locator('.rv-assigned')).toContainText('Assigned to Colin C.');
  await shot(page, 'v2-assignment', viewer(page));
  const ctx = await pwRequest.newContext({ ...proxy });
  await expect.poll(async () => ((await (await ctx.get(`${FEEDBACK}/__staging/outbox.json`, { headers: { 'x-staging-key': FKEY } })).json()).emails || [])
    .filter((m) => m.to_email === P.contributor && /assigned you a comment on Sample flyer: Review demo/.test(m.subject)).length).toBe(1);
  await ctx.dispose();
  // Won't change: a reason is required, and the author sees it.
  await panel(page).getByRole('radio', { name: 'All' }).click();
  await panel(page).locator(`[data-ent="${ids.overall}"]`).click();
  await pop(page).getByRole('button', { name: 'Won’t change…' }).click();
  await pop(page).getByLabel('Why won’t it change?').fill('We are keeping this calmer layout for every option.');
  await pop(page).locator('[data-wont-form]').getByRole('button', { name: 'Won’t change' }).click();
  await expect(pop(page).locator('.rv-pop-head .rv-st')).toHaveText('Won’t change');
  await expect(pop(page).locator('.rv-replies li').last()).toContainText('Won’t change: We are keeping this calmer layout');
  await page.context().close();

  page = await pageAs(browser, P.contributor);
  await open(page);
  await panel(page).getByRole('radio', { name: 'For me' }).click();
  const mine = (await panel(page).locator('[data-ent]').evaluateAll((els) => els.map((e) => Number(e.dataset.ent)))).sort((a, b) => a - b);
  expect(mine).toEqual([ids.date, ids.phone].sort((a, b) => a - b));
  await expect(panel(page).locator(`[data-ent="${ids.date}"]`)).toContainText('Assigned to you');
  await panel(page).locator(`[data-ent="${ids.date}"]`).click();
  await expect(pop(page).locator('.rv-assigned')).toContainText('Assigned to you');
  await expect(pop(page).getByRole('button', { name: 'Won’t change…' })).toHaveCount(0); // the brand team's call
  await pop(page).getByRole('button', { name: 'In progress' }).click();
  await expect(pop(page).locator('.rv-pop-head .rv-st').first()).toHaveText('In progress');
  await shot(page, 'v2-states-in-progress', viewer(page));
  await pop(page).getByRole('button', { name: 'Done' }).click();
  await expect(pop(page).locator('.rv-pop-head .rv-st').first()).toHaveText('Done');
  await page.context().close();
});

test('an owner draws an arrow to comment; the shape shows only while its thread is open', async ({ browser }) => {
  const page = await pageAs(browser, P.owner);
  await open(page);
  await page.keyboard.press('l');
  await expect(page.getByRole('button', { name: 'Arrow (L)' })).toHaveAttribute('aria-pressed', 'true');
  await onAsset(page, 0.85, 0.85, { to: { x: 0.7, y: 0.7 } });
  await expect(pop(page).getByRole('heading', { name: /New comment|Comments near here/ })).toBeVisible();
  await pop(page).getByLabel('Your comment').fill('Oscar: the intro paragraph could be shorter.');
  await pop(page).getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(pop(page)).toContainText('Arrow on Page 1');
  await expect(page.locator('.rv-arrow')).toHaveCount(1);
  await expect(pop(page).getByText('Owner decision')).toHaveCount(0); // asset comments are handled by people
  await page.keyboard.press('Escape');
  await expect(page.locator('.rv-arrow')).toHaveCount(0);
  await page.context().close();
});

test('keyboard: Tab to the asset, arrows move the cross, Enter comments there; markers are reachable and named', async ({ browser }) => {
  const page = await pageAs(browser, P.contributor);
  await open(page);
  await canvas(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-cross]:visible')).toHaveCount(1);
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(pop(page)).toBeVisible();
  await expect(pop(page).getByLabel('Your comment')).toBeFocused();
  await page.keyboard.type('Colin (keyboard): the photo could be a little brighter.');
  await page.keyboard.press('Control+Enter');
  await expect(pop(page)).toContainText('Colin (keyboard)');
  await page.keyboard.press('Escape');
  await expect(pop(page)).toBeHidden();
  // Every marker is a named button; ? lists the shortcuts.
  await expect(page.locator('[data-mk]').first()).toHaveAttribute('aria-label', /^Comment \d+ by /);
  await page.keyboard.press('Shift+?');
  await expect(pop(page).getByRole('heading', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  // J opens the next thread.
  await page.keyboard.press('j');
  await expect(pop(page).locator('[data-thread]')).toBeVisible();
  await page.context().close();
});

test('phones: the panel and the composer are bottom sheets; markers stay tappable; the layout is clean', async ({ browser }) => {
  const page = await pageAs(browser, P.admin, { width: 375 });
  await open(page);
  await expect(panel(page)).toBeHidden();
  await canvas(page).scrollIntoViewIfNeeded();
  await shot(page, '10-phone-viewer');
  await page.locator('[data-panel-toggle]').click();
  await expect(panel(page)).toBeVisible();
  await expectCleanLayout(page, 'review panel sheet at 375', NO_TAB);
  await shot(page, '11-phone-panel-sheet');
  await panel(page).locator(`[data-ent="${ids.qr}"]`).click();
  await expect(panel(page)).toBeHidden();
  await expect(pop(page)).toBeVisible();
  const sheet = await pop(page).boundingBox();
  expect(Math.round(sheet.x)).toBe(0);
  expect(Math.round(sheet.width)).toBe(375);
  // The spot stays visible above the sheet.
  const mk = await marker(page, ids.qr).boundingBox();
  expect(mk.y + mk.height).toBeLessThan(sheet.y);
  await shot(page, '12-phone-thread-sheet');
  await page.keyboard.press('Escape');
  const t = await marker(page, ids.qr).boundingBox();
  expect(t.width).toBeGreaterThanOrEqual(30);
  await page.context().close();
});

test('Publish: owners only, only when Approved; open comments need "Publish anyway"; then published and read-only; Reopen review', async ({ browser }) => {
  let page = await pageAs(browser, P.owner);
  await open(page);
  await page.locator('[data-rv-strip] [data-publish]').click();
  const dlg = page.getByRole('dialog', { name: /Publish Sample flyer: Review demo/ });
  await expect(dlg).toContainText('Publishing makes the approved version the official asset');
  await expect(dlg).toContainText(/comments? (is|are) still open or in progress/);
  const go = dlg.getByRole('button', { name: 'Publish', exact: true });
  await expect(go).toBeDisabled();
  await shot(page, 'v2-publish-confirmation');
  await dlg.getByLabel(/Publish anyway/).check();
  await go.click();
  await expect(page.locator('[data-rv-strip]')).toContainText(/Published by Oscar O\. on .* \(version 2\)/);
  await expect(page.locator('[data-rv-strip]')).toContainText(/published with \d+ comments? still open/);
  await expect(page.locator('[data-rv-notice]')).toContainText('feedback on this asset is closed');
  await expect(page.getByRole('button', { name: 'Comment (C)' })).toBeDisabled();
  const lib = await (await page.context().request.get(`/api/assets/${DEMO.id}`)).json();
  expect(lib.asset.status).toBe('published');
  expect(lib.asset.feedback_open).toBeFalsy();
  await shot(page, 'v2-published-view', viewer(page));
  await page.context().close();

  // Everyone: the official asset (downloadable), its comments as read-only history.
  page = await pageAs(browser, P.viewer);
  await open(page);
  await expect(page.locator('[data-rv-strip]')).toContainText('Published by Oscar O.');
  await expect(page.locator('[data-feedback-draft]')).toHaveCount(0);
  await expect(page.locator('[data-not-approved]')).toHaveCount(0); // downloadable by the normal rules
  await expect(page.locator('#dl-panel [data-fdl], #dl-panel button.primary').first()).toBeVisible();
  await panel(page).getByRole('radio', { name: 'All' }).click();
  await panel(page).locator(`[data-ent="${ids.headline}"]`).click();
  await expect(pop(page)).toContainText('Read-only: this asset was published');
  await expect(pop(page).getByLabel('Your answer')).toHaveCount(0);
  await shot(page, 'v2-published-thread-read-only', viewer(page));
  const late = await page.context().request.post(`${FEEDBACK}/api/feedback/${ids.headline}/comments`, { headers: { origin: BASE, 'x-yondr-feedback': '1' }, data: { body: 'late' } });
  expect(late.status()).toBe(409);
  await page.context().close();

  // Reopen review (owners): a new round; the asset stays published.
  page = await pageAs(browser, P.owner);
  await open(page);
  await page.locator('[data-reopen]').click();
  await page.getByRole('dialog', { name: 'Start a new review round?' }).getByRole('button', { name: 'Reopen review' }).click();
  await expect(page.locator('[data-rv-strip] .rv-state')).toHaveText('In review');
  await expect(page.getByRole('button', { name: 'Comment (C)' })).toBeEnabled();
  await page.context().close();
});

test('the second demo is in Changes requested: the next step is a new version from a designer', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await page.goto('/a/smprevdemob');
  await expect(page.locator('[data-rv-strip]')).toContainText('Changes requested');
  await expect(page.locator('[data-rv-strip]')).toContainText('a designer uploads a new version');
  await expect(page.locator('[data-mk], [data-stack]').first()).toBeVisible();
  await shot(page, 'v2-changes-requested', page.locator('[data-review]'));
  await page.context().close();
});

test('the feedback tool unreachable: the asset still shows, with a calm notice and Try again', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  await page.route(`${FEEDBACK}/api/**`, (route) => route.abort());
  await page.goto(`/a/${DEMO.id}`);
  await expect(page.locator('[data-review] .rv-img')).toBeVisible();
  await expect(page.locator('[data-rv-notice]')).toContainText('Comments can’t be loaded right now');
  await expect(page.getByRole('button', { name: 'Comment (C)' })).toBeDisabled();
  await page.unroute(`${FEEDBACK}/api/**`);
  await page.locator('[data-rv-notice]').getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('[data-rv-notice]')).toBeHidden();
  await expect(page.locator('[data-mk]').first()).toBeVisible();
  await page.context().close();
});

for (const width of [375, 768, 1280]) {
  test(`layout check on the review at ${width}px (viewer, thread open)`, async ({ browser }) => {
    const page = await pageAs(browser, P.admin, { width });
    await open(page);
    await expectCleanLayout(page, `asset review at ${width}`, NO_TAB);
    if (width >= 1000) {
      await panel(page).getByRole('radio', { name: 'All' }).click();
      await panel(page).locator(`[data-ent="${ids.headline}"]`).click();
      await expect(pop(page).locator('[data-thread]')).toBeVisible();
      await expectCleanLayout(page, `asset review with a thread at ${width}`, NO_TAB);
    }
    await page.context().close();
  });
}
