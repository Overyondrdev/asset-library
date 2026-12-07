// Asset review (README "Asset review"), across the two staging twins: this library (staging-assets) draws the review
// viewer, the feedback tool's twin (staging-feedback) keeps the comments. Fictional people and comments only: the demo
// flyer `smprevdemo` (two pages, v1 and v2) and its comments (yondr-feedback REVIEW_DEMO, POST /__staging/seed-review).
//   avatars and a stack → hover preview → click near existing comments: "Comments near here" with Agree → click to
//   comment elsewhere (it is at that spot after a reload) → a regular user sees only their own (and a thread they were
//   mentioned in) → reply and a question, answered by the author → resolve → filters → versions: v1, carry forward,
//   compare → review state → the keyboard path → phones (panel and composer as bottom sheets) → the feedback tool
//   unreachable → the layout check at 375, 768, 1280.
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
  await expect(page.locator('[data-rv-strip]')).toContainText('Changes requested');
  await expect(page.locator('[data-rv-strip]')).toContainText('Headline spacing on page 1');
  await expect(page.locator('[data-rv-strip] .rv-digest')).toContainText(/\d+ open: /);
  // Page 1 of v2: the three headline comments form a stack (or two), the date block and the school logo (carried from v1).
  await expect(page.locator('[data-stack]')).toHaveCount(1);
  await expect(page.locator('[data-stack]')).toContainText('3');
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
  const oscar = pop(page).locator('.rv-near-it').filter({ hasText: 'Try the lighter weight' });
  await expect(oscar).toBeVisible();
  const agree = oscar.getByRole('button', { name: /^Agree/ });
  await expect(agree).toHaveAttribute('aria-pressed', 'true'); // Bea already agreed (seed)
  await agree.click();
  await expect(oscar.getByRole('button', { name: /^Agree/ })).toHaveAttribute('aria-pressed', 'false');
  await oscar.getByRole('button', { name: /^Agree/ }).click();
  await expect(oscar.getByRole('button', { name: /^Agree/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(oscar).toContainText('Agree: You');
  await shot(page, '04-comments-near-here-with-agree', viewer(page));
  // Escape cancels the new comment; nothing was posted.
  await page.keyboard.press('Escape');
  await expect(pop(page)).toBeHidden();
  await page.context().close();
});

let valId;
test('a Viewer clicks the asset to comment; it is at that spot after a reload; others\' comments stay hidden', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  await open(page);
  // Val sees her own open comment only (the resolved typo is under Resolved); no stack, no one else's markers.
  await expect(page.locator('[data-mk]')).toHaveCount(1);
  await expect(marker(page, ids.headline)).toBeVisible();
  await expect(marker(page, ids.date)).toHaveCount(0);
  await expect(page.locator('[data-rv-strip]')).toContainText('Changes requested');
  await expect(page.locator('[data-rv-strip] .rv-digest')).toHaveCount(0);
  await expect(panel(page)).toContainText('You see your own comments');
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
  // The API never sends someone else's thread.
  expect((await page.context().request.get(`${FEEDBACK}/api/feedback/${ids.date}`)).status()).toBe(404);
  await page.context().close();
});

test('a regular user sees their own threads and one they were @mentioned in, nothing else', async ({ browser }) => {
  const page = await pageAs(browser, P.contributor);
  await open(page);
  await panel(page).getByRole('radio', { name: 'All' }).click();
  const ents = panel(page).locator('[data-ent]');
  const shown = (await ents.evaluateAll((els) => els.map((e) => Number(e.dataset.ent)))).sort((a, b) => a - b);
  expect(shown).toEqual([ids.date, ids.phone, ids.school].sort((a, b) => a - b));
  expect(shown).not.toContain(valId);
  await page.context().close();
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
  await expect(pop(page)).toContainText('Resolved');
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
  expect(await count()).toBe(2);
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

test('an owner draws an arrow to comment; an owner decision is right there; the review state turns Approved for everyone', async ({ browser }) => {
  let page = await pageAs(browser, P.owner);
  await open(page);
  await page.keyboard.press('l');
  await expect(page.getByRole('button', { name: 'Arrow (L)' })).toHaveAttribute('aria-pressed', 'true');
  await onAsset(page, 0.85, 0.85, { to: { x: 0.7, y: 0.7 } });
  await expect(pop(page).getByRole('heading', { name: /New comment|Comments near here/ })).toBeVisible();
  await pop(page).getByLabel('Your comment').fill('Oscar: the intro paragraph could be shorter.');
  await pop(page).getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(pop(page)).toContainText('Arrow on Page 1');
  await expect(page.locator('.rv-arrow')).toHaveCount(1); // shapes show only while the thread is open
  await expect(pop(page).getByText('Owner decision')).toBeVisible();
  await expect(pop(page).getByRole('button', { name: 'Implement' })).toBeVisible();
  await pop(page).getByRole('button', { name: 'Later' }).click();
  await pop(page).getByRole('button', { name: 'Park for later' }).click();
  await expect(page.getByText('Parked for later.').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.rv-arrow')).toHaveCount(0);
  // The review state.
  await page.locator('[data-set-state]').click();
  await page.locator('[data-stateform]').getByRole('radio', { name: 'Approved' }).click();
  await page.locator('[data-stateform]').getByLabel('Summary').fill('Approved with the headline change; ready to publish.');
  await page.locator('[data-stateform]').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('[data-rv-strip]')).toHaveClass(/st-approved/);
  await shot(page, '09-review-state-approved', page.locator('[data-rv-strip]'));
  await page.context().close();
  page = await pageAs(browser, P.viewer);
  await open(page);
  await expect(page.locator('[data-rv-strip]')).toContainText('Approved');
  await expect(page.locator('[data-rv-strip]')).toContainText('ready to publish');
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
  await panel(page).locator(`[data-ent="${ids.date}"]`).click();
  await expect(panel(page)).toBeHidden();
  await expect(pop(page)).toBeVisible();
  const sheet = await pop(page).boundingBox();
  expect(Math.round(sheet.x)).toBe(0);
  expect(Math.round(sheet.width)).toBe(375);
  // The spot stays visible above the sheet.
  const mk = await marker(page, ids.date).boundingBox();
  expect(mk.y + mk.height).toBeLessThan(sheet.y);
  await shot(page, '12-phone-thread-sheet');
  await page.keyboard.press('Escape');
  const t = await marker(page, ids.date).boundingBox();
  expect(t.width).toBeGreaterThanOrEqual(30);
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
