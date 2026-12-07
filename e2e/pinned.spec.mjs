// Comments pinned to the asset (README "Comments on the asset"), across the two staging twins: this library
// (staging-assets) with the feedback tool's twin (staging-feedback) drawing the pins. Fictional people and comments only.
//   Val (Viewer) pins a comment on page 1 of a sample flyer → it is at that spot after a reload → Colin (Contributor)
//   can't see it → Bea (Brand admin) sees both, because this library tells the feedback tool she is a Brand admin, and
//   asks Val a question → Val sees it and answers → Oscar (Owner) finds the spot in the master dashboard and its link
//   opens the asset with the pin highlighted → the compare view shows counts to Bea only → layout at 375, 768, 1280.
// Needs a CI key on BOTH twins: STAGING_TEST_SESSION_KEY (this library) and FEEDBACK_STAGING_TEST_SESSION_KEY (the
// feedback tool; defaults to the same key). Skipped when the feedback twin doesn't accept it.
// PINNED_SHOTS=<dir> saves screenshots of each state (deviceScaleFactor 2).
import { mkdirSync } from 'node:fs';
import { expect, request as pwRequest, test } from '@playwright/test';
import { BASE, KEY, P, proxy } from './helpers.mjs';
import { expectCleanLayout } from './layout.mjs';

const FEEDBACK = BASE.replace('staging-assets', 'staging-feedback');
const FKEY = process.env.FEEDBACK_STAGING_TEST_SESSION_KEY || KEY;
const SHOTS = process.env.PINNED_SHOTS || '';
const FLYER = { id: 'smpopt1', title: 'Sample flyer: design option 1' };
const SPOT = { x: 0.25, y: 0.15 };
test.describe.configure({ mode: 'serial' });

let ready = false;
test.beforeAll(async () => {
  const ctx = await pwRequest.newContext({ ...proxy });
  const r = await ctx.post(`${FEEDBACK}/__staging/reset`, { headers: { 'x-staging-key': FKEY }, data: { seed: false } });
  ready = r.ok();
  await ctx.dispose();
});

/** A browser signed in as this person on both twins (two host-only test cookies). */
async function pageAs(browser, email, { width = 1280 } = {}) {
  test.skip(!ready, 'the feedback staging twin did not accept FEEDBACK_STAGING_TEST_SESSION_KEY');
  const context = await browser.newContext({ baseURL: BASE, viewport: { width, height: width < 700 ? 800 : 900 }, deviceScaleFactor: SHOTS ? 2 : 1, ...proxy });
  await context.addInitScript(() => { try { if (!localStorage.getItem('vertical')) localStorage.setItem('vertical', 'all'); } catch { /* ignore */ } });
  for (const [base, key] of [[BASE, KEY], [FEEDBACK, FKEY]]) {
    const res = await context.request.post(`${base}/__staging/test-login`, { headers: { 'x-staging-key': key }, data: { as: email } });
    expect(res.status(), `test sign-in as ${email} on ${base}`).toBe(200);
  }
  return context.newPage();
}
const pins = (page) => page.locator('#yondr-feedback-pins .pin[data-id]');
const surface = (page, n) => page.locator(`img[data-yfb-annotate="${FLYER.id}"][data-yfb-page="${n}"]`);
const list = (page) => page.locator('[data-comments-slot]:visible [data-yfb-comments]');
async function shot(page, name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}
async function openFlyer(page, query = '') {
  await page.goto(`/a/${FLYER.id}${query}`);
  await expect(page.getByRole('heading', { level: 1, name: FLYER.title })).toBeVisible();
  await expect(list(page).locator('.list')).toBeVisible();
  await page.evaluate(() => Promise.all([...document.images].map((i) => (i.loading = 'eager', i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))));
}
async function startPin(page, n, spot) {
  await list(page).locator('[data-add]').click();
  await surface(page, n).scrollIntoViewIfNeeded();
  const box = await surface(page, n).boundingBox();
  await page.mouse.click(box.x + box.width * spot.x, box.y + box.height * spot.y);
  await expect(page.locator('#yondr-feedback-pins .pop')).toBeVisible();
}
async function pinAt(page, n, spot, text, name) {
  await startPin(page, n, spot);
  await page.getByLabel('Your comment').fill(text);
  if (name) await shot(page, name);
  await page.getByRole('button', { name: 'Post comment' }).click();
  await expect(page.getByText('Comment pinned').first()).toBeVisible();
}

let valId;
test('a Viewer pins a comment on page 1 of the flyer, and it is at that spot after a reload', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  await openFlyer(page);
  await expect(list(page)).toContainText('No comments yet');
  await pinAt(page, 1, SPOT, 'Val: the headline sits too close to the logo here.', '2-composer');
  // A general comment too (no exact spot), through the feedback tool's API as the widget sends it.
  const g = await page.context().request.post(`${FEEDBACK}/api/feedback`, { headers: { origin: BASE, 'x-yondr-feedback': '1' },
    data: { project: 'assets', asset: FLYER.id, type: 'idea', message: 'Val: overall I like this option best.', url: `${BASE}/a/${FLYER.id}`, path: `/a/${FLYER.id}` } });
  expect(g.status()).toBe(201);
  await page.reload();
  await expect(pins(page)).toHaveCount(1);
  const b = await pins(page).first().boundingBox();
  const s = await surface(page, 1).boundingBox();
  expect(Math.abs((b.x + b.width / 2 - s.x) / s.width - SPOT.x)).toBeLessThan(0.01);
  expect(Math.abs((b.y + b.height / 2 - s.y) / s.height - SPOT.y)).toBeLessThan(0.01);
  await expect(list(page)).toContainText('General (no exact spot)');
  await expect(list(page)).toContainText('Your comments on this asset');
  valId = Number(await pins(page).first().getAttribute('data-id'));
  await page.context().close();
});

test('another regular user can\'t see it, and pins their own on page 2', async ({ browser }) => {
  const page = await pageAs(browser, P.contributor);
  await openFlyer(page);
  await expect(list(page)).toContainText('No comments yet');
  await expect(pins(page)).toHaveCount(0);
  expect((await page.context().request.get(`${FEEDBACK}/api/feedback/${valId}`)).status()).toBe(404);
  await pinAt(page, 2, { x: 0.6, y: 0.8 }, 'Colin: can the footer be a bit larger?');
  await expect(pins(page)).toHaveCount(1);
  await page.context().close();
});

test('a Brand admin sees everyone\'s comments and asks a follow-up question on the pin', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await openFlyer(page);
  await expect(pins(page)).toHaveCount(2);
  await expect(list(page)).toContainText('Everyone’s comments on this asset');
  await expect(list(page).locator('.ent')).toHaveCount(3);
  await surface(page, 1).scrollIntoViewIfNeeded();
  await shot(page, '1-pins-on-the-flyer');
  await page.locator(`#yondr-feedback-pins .pin[data-id="${valId}"]`).click();
  const pop = page.locator('#yondr-feedback-pins .pop');
  await expect(pop).toContainText('Val: the headline sits too close');
  await expect(pop).toContainText('Val V.');
  await pop.getByRole('button', { name: 'Ask a question' }).click();
  await pop.locator('textarea').fill('Should the headline move down, or the logo get smaller?');
  await pop.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(pop.locator('.cm')).toContainText('Question');
  await page.context().close();
});

test('the Viewer sees the question on the flyer and answers it there', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  await openFlyer(page);
  await expect(pins(page)).toHaveCount(1);
  const entry = list(page).locator(`.ent[data-id="${valId}"]`);
  await expect(entry).toContainText('Question for you');
  await shot(page, '4-regular-user-view');
  await entry.click();
  const pop = page.locator('#yondr-feedback-pins .pop');
  await expect(pop).toContainText('Should the headline move down');
  await shot(page, '3-thread-with-follow-up-question');
  await pop.locator('textarea').fill('Move the headline down, please.');
  await pop.getByRole('button', { name: 'Send answer' }).click();
  await expect(pop.locator('.cm').last()).toContainText('Move the headline down');
  await page.context().close();
});

test('the owner sees the spot in the master dashboard; the link opens the asset with the pin highlighted', async ({ browser }) => {
  const page = await pageAs(browser, P.owner);
  await page.goto(`${FEEDBACK}/admin#item-${valId}`);
  const spot = page.locator('dd').filter({ hasText: 'Page 1, top-left (25%, 15%)' });
  await expect(spot).toBeVisible();
  await expect(spot.locator('.spot-thumb .spot-dot')).toBeVisible();
  await shot(page, '5-master-dashboard-location');
  const link = spot.getByRole('link', { name: /Open on the asset/ });
  await expect(link).toHaveAttribute('href', `${BASE}/a/${FLYER.id}?comment=${valId}`);
  await page.goto(await link.getAttribute('href'));
  await expect(page.locator(`#yondr-feedback-pins .pin[data-id="${valId}"]`)).toHaveClass(/hl/);
  await expect(page.locator('#yondr-feedback-pins .pop')).toContainText('Move the headline down');
  await page.context().close();
});

test('the compare view shows comment counts to Brand admins only', async ({ browser }) => {
  const admin = await pageAs(browser, P.admin);
  await admin.goto('/collections/sample-flyer-options?v=all');
  await expect(admin.locator(`[data-option="${FLYER.id}"] [data-cmp-comments]`)).toHaveText(/3 comments · 3 open/);
  await admin.context().close();
  const viewer = await pageAs(browser, P.viewer);
  await viewer.goto('/collections/sample-flyer-options?v=all');
  await expect(viewer.locator(`[data-option="${FLYER.id}"]`)).toBeVisible();
  await viewer.waitForTimeout(1500);
  await expect(viewer.locator(`[data-option="${FLYER.id}"] [data-cmp-comments]`)).toBeHidden();
  await viewer.context().close();
});

for (const width of [375, 768, 1280]) {
  test(`the asset page with pins and comments is clean at ${width}px`, async ({ browser }) => {
    const page = await pageAs(browser, P.admin, { width });
    await openFlyer(page);
    await expect(pins(page)).toHaveCount(2);
    await expectCleanLayout(page, `flyer with pins at ${width}px`);
    if (width === 375) {
      await surface(page, 1).scrollIntoViewIfNeeded();
      await shot(page, '6a-phone-pins');
      await startPin(page, 1, { x: 0.5, y: 0.4 });
      const pop = page.locator('#yondr-feedback-pins .pop');
      await expect(pop).toHaveClass(/sheet/);
      await shot(page, '6b-phone-composer-bottom-sheet');
      await pop.getByRole('button', { name: 'Cancel' }).first().click();
      await page.locator(`#yondr-feedback-pins .pin[data-id="${valId}"]`).click();
      await expect(pop).toContainText('Move the headline down');
      await shot(page, '6c-phone-thread');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.context().close();
  });
}
