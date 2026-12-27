// Asset review (README "Asset review"), across the two staging twins: this library (staging-assets) draws the review
// viewer, the feedback tool's twin (staging-feedback) keeps the comments and the review rounds. Fictional people and
// comments only: the demo flyer `smprevdemo` (two pages, v1–v3, three review rounds, 60 comments, six reviewers) and
// `smprevdemob` (yondr-feedback REVIEW_DEMO, POST /__staging/seed-review).
//
// REAL USE (owner's reviews, 8 Dec 2026). Every control is clicked with the mouse or pressed with the keyboard, and
// must have its effect: the composer, Back, cards and markers, Reply / Ask a question, Resolve, Reopen, the status
// menu, Won't change, Assign, More, Copy link, every toolbar button, the zoom levels (the visible scale must change),
// the site dropdowns, the Tutorial menu item (the portal tour), the round header and drawer, reviewer decisions, bulk actions, search and filters.
// Replies to someone else's comment are sent as every persona, including Lee (an owner of this library who is NOT an
// owner of the feedback tool, like the real owners). No CSS animation may run forever. Layout at 375, 768 and 1280; a
// keyboard-only path; phones. Draft downloads are refused for every role.
//
// Needs a CI key on BOTH twins: STAGING_TEST_SESSION_KEY (this library) and FEEDBACK_STAGING_TEST_SESSION_KEY (the
// feedback tool; defaults to the same key). Skipped when the feedback twin doesn't accept it. The demo is re-seeded
// before and after. REVIEW_SHOTS=<dir> saves screenshots.
import { mkdirSync } from 'node:fs';
import { expect, request as pwRequest, test } from '@playwright/test';
import { BASE, KEY, P, proxy } from './helpers.mjs';
import { expectCleanLayout } from './layout.mjs';

const FEEDBACK = BASE.replace('staging-assets', 'staging-feedback');
const FKEY = process.env.FEEDBACK_STAGING_TEST_SESSION_KEY || KEY;
const SHOTS = process.env.REVIEW_SHOTS || '';
const DEMO = { id: 'smprevdemo', title: 'Sample flyer: Review demo', w: 1236 };
const NO_TAB = { tabStrip: { wide: 0, narrow: 0 } }; // asset pages hide the feedback tab
const LAPTOP = { width: 1440, height: 800 };
test.describe.configure({ mode: 'serial' });

let ids = {};
async function seed() {
  const ctx = await pwRequest.newContext({ ...proxy });
  const s = await ctx.post(`${FEEDBACK}/__staging/seed-review`, { headers: { 'x-staging-key': FKEY }, data: { assets_base: BASE } });
  const ok = s.ok();
  if (ok) ids = (await s.json()).ids;
  await ctx.dispose();
  return ok;
}
test.beforeAll(async () => { await seed(); });
// Leave the demos as the owner expects to find them: smprevdemo in round 3 (In review), smprevdemob Changes requested.
test.afterAll(async () => { await seed(); });

/** A browser signed in as this person on both twins (two host-only test cookies). */
async function pageAs(browser, email, { width = 1280, height, ...opts } = {}) {
  test.skip(!ids.headline, 'the feedback staging twin did not accept FEEDBACK_STAGING_TEST_SESSION_KEY');
  const context = await browser.newContext({ baseURL: BASE, viewport: { width, height: height || (width < 700 ? 812 : 900) }, deviceScaleFactor: SHOTS ? 2 : 1, ...proxy, ...opts });
  await context.addInitScript((t) => { try { if (!localStorage.getItem('vertical')) localStorage.setItem('vertical', 'all'); localStorage.setItem('yondr-tour.off', '1'); } catch { /* ignore */ } });
  for (const [base, key] of [[BASE, KEY], [FEEDBACK, FKEY]]) {
    const res = await context.request.post(`${base}/__staging/test-login`, { headers: { 'x-staging-key': key }, data: { as: email } });
    expect(res.status(), `test sign-in as ${email} on ${base}`).toBe(200);
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.errors = errors;
  return page;
}
async function shot(page, name, el = null) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(300);
  await (el || page).screenshot({ path: `${SHOTS}/${name}.png` });
}
const viewer = (page) => page.locator('[data-review]');
const panel = (page) => page.locator('[data-rv-panel]');
const compose = (page) => page.locator('[data-rv-compose]');
const round = (page) => page.locator('[data-rv-strip]');
const marker = (page, id) => page.locator(`[data-mk="${id}"]`);
const card = (page, id) => panel(page).locator(`[data-card="${id}"]`);
const heading = (page) => panel(page).locator('#rv-tv-h');
const ddPick = async (page, key, value, scope = page) => {
  // Comment filters (fpage, ftype, fround, …) sit behind the Filter button since the calmer panel (#61).
  if (/^f/.test(key) && await page.locator('[data-rv-panel] #rv-fbar').count() && await page.locator('[data-rv-panel] #rv-fbar').isHidden()) await page.locator('[data-rv-panel] [data-filters-toggle]').click();
  await scope.locator(`[data-dd-btn="${key}"]`).click(); await scope.locator(`[data-dd-item="${key}"][data-v="${value}"]`).click(); };
async function open(page, query = '', id = DEMO.id) {
  await page.goto(`/a/${id}${query}`);
  await expect(page.locator('[data-review] .rv-img').first()).toBeVisible();
  await expect(panel(page).locator('[data-rv-loading]')).toHaveCount(0);
  await page.evaluate(() => Promise.all([...document.querySelectorAll('.rv-img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))));
  await toViewer(page);
}
/** Scroll the page so the viewer is at the top of the window. */
async function toViewer(page) {
  await page.evaluate(() => { const top = document.querySelector('.rv-body').getBoundingClientRect().top; if (Math.abs(top - 8) > 4) window.scrollTo(0, top + window.scrollY - 8); });
}
/** A real mouse click (or drag) on the page image at relative coordinates. */
async function onAsset(page, x, y, { to = null, pane = 0 } = {}) {
  await toViewer(page);
  const img = await page.locator('.rv-img').nth(pane).boundingBox();
  await page.mouse.move(img.x + img.width * x, img.y + img.height * y);
  await page.mouse.down();
  if (to) await page.mouse.move(img.x + img.width * to.x, img.y + img.height * to.y, { steps: 8 });
  await page.mouse.up();
}
/** The element is on screen and nothing covers its centre: a person can really click it. */
async function reallyClickable(locator, what) {
  await expect(locator, what).toBeVisible();
  const ok = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2; const y = r.top + r.height / 2;
    if (y < 0 || y > innerHeight || x < 0 || x > innerWidth) return `off screen (y ${Math.round(y)}, window ${innerHeight})`;
    const top = document.elementFromPoint(x, y);
    return top === el || el.contains(top) ? true : `covered by ${top ? `${top.tagName.toLowerCase()}.${top.className}` : 'nothing'}`;
  });
  expect(ok, `${what} is clickable`).toBe(true);
}
/** No animation runs forever. */
async function noLoops(page, where) {
  const loops = await page.evaluate(() => document.getAnimations().filter((a) => a.effect && a.effect.getTiming().iterations === Infinity).map((a) => `${a.animationName || 'animation'}`));
  expect(loops, `infinite animations ${where}`).toEqual([]);
}
async function openFromCard(page, id) {
  // A published asset starts with its comments hidden (asset page by stage, #56): show them first.
  if (!(await panel(page).isVisible())) {
    const show = page.getByRole('button', { name: /^Show comments \(.+ open\)$/ });
    if (await show.count()) await show.first().click();
    await expect(panel(page)).toBeVisible();
  }
  if (await heading(page).count()) await panel(page).getByRole('button', { name: 'Back to all comments' }).click();
  if (!(await card(page, id).count())) { await panel(page).getByRole('radio', { name: 'All' }).click(); await ddPick(page, 'fround', 'all', panel(page)); }
  // The list redraws a moment after a filter change, so keep looking for a few seconds: open comments from earlier
  // versions are folded (#65), and the list shows 40 at a time (Show more).
  const fold = panel(page).locator('[data-earlier-toggle]');
  const more = panel(page).locator('[data-more-list]');
  for (let k = 0; k < 20 && !(await card(page, id).isVisible()); k++) {
    if (await fold.count() && (await fold.getAttribute('aria-expanded')) !== 'true') await fold.click();
    else if (await more.count()) await more.click();
    await page.waitForTimeout(250);
  }
  await card(page, id).click();
  await expect(heading(page)).toBeVisible();
  await expect(panel(page).locator('[data-thread-loading]')).toHaveCount(0);
}
/** Open the toolbar's ⋯ menu and choose an item (owner, 8 Dec 2026: versions, compare, shortcuts and the tutorial live there). */
const MORE = 'More: versions, compare, shortcuts, tutorial';
async function fromMore(page, item) {
  await page.locator('[data-rv-toolbar]').getByRole('button', { name: MORE }).click();
  await page.locator('[data-more-pop]').getByRole(item.role || 'menuitem', { name: item.name }).click();
}
const commentId = (page) => Number(new URL(page.url()).searchParams.get('comment'));
const imgWidth = async (page) => (await page.locator('.rv-img').first().boundingBox()).width;

test('Tutorial in the ⋯ menu replays the Asset Library tour (one tour per portal, handbook 13 "Tours")', async ({ browser }) => {
  const page = await pageAs(browser, P.libOwner);
  await open(page);
  await page.waitForTimeout(800);
  await expect(page.locator('.yt-card')).toHaveCount(0); // not on its own here: the first-visit tour is e2e/tour.spec.mjs
  await fromMore(page, { name: 'Tutorial' });
  await expect(page.getByRole('dialog', { name: 'Find any asset' })).toBeVisible();
  await expect(page.locator('.yt-ring')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('dialog', { name: 'Download the right file' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('dialog', { name: 'Comment on the spot' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.yt-card')).toHaveCount(0);
  await expect(page.locator('[data-review] .rv-img').first()).toBeVisible(); // still on the asset page
  await noLoops(page, 'after the tour');
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('toolbar: every option visible (no More), shortcuts in the tooltips; no site feedback in the review', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await open(page);
  const tb = page.locator('[data-rv-toolbar]');
  for (const name of ['Comment (C)', 'Area (A)', 'Arrow (L)', 'Highlight (P)', 'Pan (H)', 'Zoom out (−)', 'Zoom in (+)', 'Previous page ([)', 'Next page (])', 'Hide markup (M)',
    'Full screen (F)', MORE]) {
    await expect(tb.getByRole('button', { name, exact: true }), name).toBeVisible();
  }
  // Versions, Compare, Keyboard shortcuts and Tutorial are in the ⋯ menu: the site's menu, keyboard operable.
  for (const name of ['Compare versions side by side', 'Keyboard shortcuts (?)', 'Tutorial']) await expect(tb.getByRole('button', { name, exact: true })).toHaveCount(0);
  const more = tb.getByRole('button', { name: MORE });
  await expect(more.locator('xpath=..')).toHaveClass(/\bmenu\b/);
  await more.focus();
  await page.keyboard.press('Enter');
  const pop = page.locator('[data-more-pop]');
  await expect(pop).toBeVisible();
  await expect(pop).toHaveClass(/menu-pop/);
  await expect(pop.getByRole('menuitemradio')).toHaveText([/v3 \(current\)/, /v2/, /v1/]);
  await expect(pop.getByRole('menuitemcheckbox', { name: 'Compare versions' })).toBeVisible();
  await expect(pop.getByRole('menuitem', { name: /Keyboard shortcuts/ })).toBeVisible();
  await expect(pop.getByRole('menuitem', { name: 'Tutorial' })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  await expect(more).toBeFocused();
  await shot(page, '02-more-menu-closed');
  await expect(tb.getByRole('button', { name: 'Comment (C)' })).toHaveAttribute('title', 'Comment (C)');
  await expect(viewer(page).getByText('Feedback about this site')).toHaveCount(0);
  // Each tool button selects its tool.
  for (const [name, tool] of [['Area (A)', 'area'], ['Arrow (L)', 'arrow'], ['Highlight (P)', 'pen'], ['Pan (H)', 'hand'], ['Comment (C)', 'comment']]) {
    await tb.getByRole('button', { name }).click();
    await expect(tb.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-canvas]').first()).toHaveClass(new RegExp(`tool-${tool}`));
  }
  await tb.getByRole('button', { name: 'Next page (])' }).click();
  await expect(tb.locator('.rv-pg')).toContainText('2 / 2');
  await tb.getByRole('button', { name: 'Previous page ([)' }).click();
  await tb.getByRole('button', { name: 'Hide markup (M)' }).click();
  await expect(page.locator('[data-mk]')).toHaveCount(0);
  await tb.getByRole('button', { name: 'Show markup (M)' }).click();
  await expect(page.locator('[data-mk]').first()).toBeVisible();
  await fromMore(page, { role: 'menuitemcheckbox', name: 'Compare versions' });
  await expect(page.locator('[data-canvas]')).toHaveCount(2);
  await fromMore(page, { role: 'menuitemcheckbox', name: 'Compare versions' });
  await expect(page.locator('[data-canvas]')).toHaveCount(1);
  await tb.getByRole('button', { name: 'Full screen (F)' }).click();
  await expect(viewer(page)).toHaveClass(/is-full/);
  await tb.getByRole('button', { name: 'Exit full screen (F)' }).click();
  await expect(viewer(page)).not.toHaveClass(/is-full/);
  await fromMore(page, { name: /Keyboard shortcuts/ });
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).getByRole('button', { name: 'Done' }).click();
  // The ? key still opens it.
  await page.locator('[data-canvas]').first().focus();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).getByRole('button', { name: 'Done' }).click();
  // An older version from the menu: a chip says so, and takes you back.
  await fromMore(page, { role: 'menuitemradio', name: /^v2/ });
  await expect(tb.locator('.rv-vchip')).toContainText('Viewing v2');
  await tb.getByRole('button', { name: 'Back to current' }).click();
  await expect(tb.locator('.rv-vchip')).toHaveCount(0);
  // Area, Arrow and Highlight: a drag draws the mark and opens the composer.
  for (const tool of ['Area (A)', 'Arrow (L)', 'Highlight (P)']) {
    await tb.getByRole('button', { name: tool }).click();
    await onAsset(page, 0.55, 0.45, { to: { x: 0.72, y: 0.55 } });
    await expect(compose(page)).toBeVisible();
    await expect(page.locator('.rv-shapes .is-draft')).toHaveCount(1);
    await compose(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(compose(page)).toBeHidden();
  }
  await shot(page, '02-toolbar', page.locator('[data-rv-toolbar]'));
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('zoom that helps: the % menu (fit to screen, fit width, 50–400 %), + and −, Ctrl + scroll; the visible scale changes; markers keep their size', async ({ browser }) => {
  const page = await pageAs(browser, P.admin, LAPTOP);
  await open(page);
  const tb = page.locator('[data-rv-toolbar]');
  const pct = tb.locator('[data-dd-btn="zoom"]');
  const fitW = await imgWidth(page);
  expect(fitW).toBeLessThan(DEMO.w);
  const mk = page.locator('[data-mk]').first();
  const mkSize = (await mk.boundingBox()).width;
  for (const [v, scale] of [['0.5', 0.5], ['1', 1], ['2', 2], ['4', 4]]) {
    await ddPick(page, 'zoom', v, tb);
    await expect(pct).toContainText(`${scale * 100}%`);
    await expect.poll(() => imgWidth(page), `width at ${scale * 100}%`).toBeCloseTo(DEMO.w * scale, 0);
  }
  // Markers keep their size at 400 %.
  expect((await page.locator('[data-mk]').first().boundingBox()).width).toBeCloseTo(mkSize, 0);
  await ddPick(page, 'zoom', 'width', tb);
  const cw = await page.locator('[data-canvas]').first().evaluate((c) => c.clientWidth);
  await expect.poll(() => imgWidth(page)).toBeGreaterThan(cw - 60);
  await ddPick(page, 'zoom', 'screen', tb);
  await expect.poll(() => imgWidth(page)).toBeCloseTo(fitW, 0);
  // + and − step through the levels.
  await tb.getByRole('button', { name: 'Zoom in (+)' }).click();
  const w1 = await imgWidth(page);
  expect(w1).toBeGreaterThan(fitW);
  await tb.getByRole('button', { name: 'Zoom in (+)' }).click();
  expect(await imgWidth(page)).toBeGreaterThan(w1);
  await tb.getByRole('button', { name: 'Zoom out (−)' }).click();
  await expect.poll(() => imgWidth(page)).toBeCloseTo(w1, 0);
  // Ctrl + scroll zooms around the pointer; 0 fits again.
  await ddPick(page, 'zoom', 'screen', tb);
  const box = await page.locator('.rv-img').first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -400);
  await page.keyboard.up('Control');
  await expect.poll(() => imgWidth(page)).toBeGreaterThan(fitW * 1.2);
  await page.locator('[data-canvas]').first().focus();
  await page.keyboard.press('0');
  await expect.poll(() => imgWidth(page)).toBeCloseTo(fitW, 0);
  await shot(page, '03-zoom-menu');
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('fine marks: highlight, arrow and area are about 2 px at 100 % and scale with zoom', async ({ browser }) => {
  const page = await pageAs(browser, P.admin, LAPTOP);
  await open(page, `?comment=${ids.qr}`);
  await expect(heading(page)).toBeVisible();
  const pen = page.locator('.rv-pen').first();
  await expect(pen).toBeVisible();
  // The marks are redrawn on hover and selection, so a single read can land mid-redraw: read until there is a number.
  const read = () => pen.evaluate((el) => parseFloat(getComputedStyle(el).strokeWidth)).catch(() => NaN);
  const sw = async () => { for (let k = 0; k < 40; k++) { const v = await read(); if (Number.isFinite(v)) return v; await page.waitForTimeout(100); } return NaN; };
  const atFit = await sw();
  expect(atFit).toBeLessThanOrEqual(2);
  expect(atFit).toBeGreaterThanOrEqual(1.25);
  await ddPick(page, 'zoom', '1', page.locator('[data-rv-toolbar]'));
  await expect.poll(sw).toBeCloseTo(2, 1);
  await ddPick(page, 'zoom', '2', page.locator('[data-rv-toolbar]'));
  await expect.poll(sw).toBeCloseTo(4, 1);
  await shot(page, '04-fine-highlight', viewer(page));
  await page.context().close();
});

test('dropdowns are the site component (menu button + .menu-pop), never a native select; each one works', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await open(page);
  expect(await viewer(page).locator('select').count()).toBe(0);
  const dds = viewer(page).locator('[data-dd]');
  expect(await dds.count()).toBeGreaterThanOrEqual(7);
  for (const el of await dds.all()) {
    await expect(el).toHaveClass(/\bmenu\b/);
    await expect(el.locator('.menu-pop')).toHaveCount(1);
    await expect(el.locator('button.vbtn')).toHaveCount(1);
  }
  // Version: the asset and the round switch.
  await fromMore(page, { role: 'menuitemradio', name: /^v2/ });
  await expect(round(page)).toContainText('Round 2');
  await expect(round(page)).toContainText('Go to the current round');
  await round(page).getByRole('button', { name: 'Go to the current round' }).click();
  await expect(round(page)).toContainText('Round 3');
  // The filters are folded under the Filter button (owner, 23 Dec 2026).
  await panel(page).locator('[data-filters-toggle]').click();
  // Keyboard: open, arrow, Escape.
  await page.locator('[data-dd-btn="group"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-dd-pop="group"]')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-dd-pop="group"]')).toBeHidden();
  await expect(page.locator('[data-dd-btn="group"]')).toBeFocused();
  // Group by person and status, the filters, search.
  await ddPick(page, 'group', 'person', panel(page));
  await expect(panel(page).locator('.rv-gh').first()).not.toContainText('Page');
  await ddPick(page, 'group', 'status', panel(page));
  await expect(panel(page).locator('.rv-gh').first()).toContainText('Open');
  await ddPick(page, 'fpage', '2', panel(page));
  await ddPick(page, 'ftype', 'content', panel(page));
  await expect(panel(page).locator('.rv-count-line')).toContainText(/of 60 comments/);
  await panel(page).getByRole('button', { name: 'Clear' }).click();
  await panel(page).getByLabel('Search comments').fill('phone number');
  await expect(card(page, ids.phone)).toBeVisible();
  await expect(panel(page).locator('[data-card]')).toHaveCount(1);
  await panel(page).getByLabel('Search comments').fill('');
  await panel(page).getByRole('radio', { name: 'Waiting' }).click();
  await expect(panel(page).locator('[data-card]').first()).toContainText('Waiting for answer from');
  await shot(page, '05-panel-filters', panel(page));
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('the round header: one line, details drawer (reviewers, decisions, due date, rounds), reviewers decide, require approval', async ({ browser }) => {
  // Colin is a named reviewer, still pending: he decides from the header.
  let page = await pageAs(browser, P.contributor);
  await open(page);
  await expect(round(page)).toContainText(/Round 3.*v3.*In review.*Due .*3 of 6 reviewers done.*open/);
  await ddPick(page, 'decide', 'approved', round(page));
  await expect(round(page)).toContainText('4 of 6 reviewers done');
  await expect(round(page).locator('[data-dd-btn="decide"]')).toContainText('You: Approved');
  await page.context().close();
  // Lee (owner): the drawer; add a reviewer, set a due date, require approval → Approved is held back.
  page = await pageAs(browser, P.libOwner, LAPTOP);
  await open(page);
  await round(page).locator('[data-round-toggle]').click();
  const drawer = round(page).locator('[data-round-drawer]');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('.rv-revs li')).toHaveCount(6);
  await expect(drawer.locator('.rv-round-row')).toHaveCount(3);
  await shot(page, '06-round-drawer', round(page));
  await drawer.getByLabel('Due date').fill('2026-12-31');
  await drawer.getByLabel('Due date').dispatchEvent('change');
  await expect(round(page)).toContainText('Due Thu 31 Dec');
  await drawer.getByLabel(/Require these reviewers to approve/).check();
  // The tick saves in the background: wait for that save before deciding, or the server may not know it yet.
  await page.waitForLoadState('networkidle');
  await ddPick(page, 'rstate', 'approved', round(page));
  await expect(page.locator('.toast.err')).toContainText(/every named reviewer/);
  await expect(round(page).locator('.rv-state')).toHaveText('In review');
  await drawer.getByLabel(/Require these reviewers to approve/).uncheck();
  await expect(page.locator('[data-rv-live]')).toHaveText('Approval no longer waits for every reviewer.'); // saved
  await expect(drawer.getByLabel(/Require these reviewers to approve/)).not.toBeChecked();
  // The rounds history switches the version.
  await drawer.locator('[data-goto-round="1"]').click();
  await expect(page.locator('.rv-vchip')).toContainText('Viewing v1');
  await expect(round(page)).toContainText('Round 1');
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('the composer: Cancel, Escape and a click outside cancel it; typed text asks first; Post selects the new comment', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer, LAPTOP);
  await open(page);
  await onAsset(page, 0.9, 0.93);
  await expect(compose(page)).toBeVisible();
  await expect(compose(page).getByLabel('Your comment')).toBeFocused();
  await noLoops(page, 'while composing');
  await compose(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(compose(page)).toBeHidden();
  await onAsset(page, 0.9, 0.93);
  await page.keyboard.press('Escape');
  await expect(compose(page)).toBeHidden();
  await onAsset(page, 0.9, 0.93);
  await page.getByRole('heading', { level: 1, name: DEMO.title }).click();
  await expect(compose(page)).toBeHidden();
  await onAsset(page, 0.9, 0.93);
  await compose(page).getByLabel('Your comment').fill('Half-written thought');
  await compose(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  const ask = page.getByRole('dialog', { name: 'Discard this comment?' });
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(compose(page).getByLabel('Your comment')).toHaveValue('Half-written thought');
  await page.keyboard.press('Escape');
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(compose(page)).toBeHidden();
  // The kind is the site dropdown; Post selects the new comment.
  await onAsset(page, 0.9, 0.93);
  await ddPick(page, 'kind', 'content', compose(page));
  await expect(compose(page).locator('[data-dd-btn="kind"]')).toContainText('Wording');
  await compose(page).getByLabel('Your comment').fill('The footer note could be one size larger.');
  await shot(page, '07-composer', viewer(page));
  await compose(page).getByRole('button', { name: 'Post' }).click();
  await expect(heading(page)).toHaveText(/Comment #\d+/);
  await expect(panel(page)).toContainText('The footer note could be one size larger.');
  await expect(panel(page).locator('.rv-msg-top').first()).toContainText('Wording');
  await expect(marker(page, commentId(page))).toHaveClass(/is-sel/);
  expect(page.errors).toEqual([]);
  await page.context().close();
});

// Reply to someone else's comment, as every persona, at a laptop window; the Reply button is on screen and uncovered.
for (const [who, label, target] of [['libOwner', 'Lee (library owner, not a feedback owner)', 'date'], ['admin', 'Bea (Brand admin)', 'date'],
  ['contributor', 'Colin (contributor)', 'headline'], ['viewer', 'Val (viewer)', 'clear'], ['owner', 'Oscar (owner of both)', 'date']]) {
  test(`${label} replies to someone else's comment`, async ({ browser }) => {
    const page = await pageAs(browser, P[who], LAPTOP);
    await open(page);
    await openFromCard(page, ids[target]);
    const box = panel(page).getByLabel('Reply', { exact: true });
    const send = panel(page).locator('[data-send]');
    await reallyClickable(box, 'the reply box');
    await reallyClickable(send, 'the Reply button');
    const before = await panel(page).locator('.rv-replies li').count();
    const text = `Reply from ${label.split(' ')[0]} (real-use test).`;
    await box.click();
    await page.keyboard.type(text);
    await send.click();
    await expect(panel(page).locator('.rv-replies li')).toHaveCount(before + 1);
    await expect(box).toHaveValue('');
    const t = await (await page.context().request.get(`${FEEDBACK}/api/feedback/${ids[target]}`)).json();
    expect(t.comments.map((c) => c.body)).toContain(text);
    expect(page.errors).toEqual([]);
    await page.context().close();
  });
}

test('Reply · Ask a question: a clear choice with helper text; the comment then says "Waiting for answer from …"', async ({ browser }) => {
  const page = await pageAs(browser, P.admin, LAPTOP);
  await open(page);
  await openFromCard(page, ids.date);
  const seg = panel(page).getByRole('radiogroup', { name: 'Reply or ask a question' });
  await expect(seg.getByRole('radio', { name: 'Reply' })).toHaveAttribute('aria-checked', 'true');
  await expect(panel(page).locator('[data-askhelp]')).toBeHidden();
  await seg.getByRole('radio', { name: /Ask Colin C\. a question/ }).click();
  await expect(panel(page).locator('[data-askhelp]')).toContainText('marked “Waiting for answer” until they reply');
  await expect(panel(page).locator('[data-send]')).toHaveText('Send question');
  await shot(page, '08-ask-a-question', panel(page));
  await panel(page).getByLabel('Reply', { exact: true }).fill('Should the date be bold as well?');
  await panel(page).locator('[data-send]').click();
  await expect(panel(page).locator('.rv-waiting')).toHaveText('Waiting for answer from Colin C.');
  await expect(panel(page).locator('[data-send]')).toHaveText('Send');
  await panel(page).getByRole('button', { name: 'Back to all comments' }).click();
  await expect(card(page, ids.date)).toContainText('Waiting for answer from Colin C.');
  await page.context().close();
});

test('status: Resolve, the status menu (In progress, Back to Open, Won’t change), Assign; the assignee reopens and goes back to Open', async ({ browser }) => {
  let page = await pageAs(browser, P.admin, LAPTOP);
  await open(page);
  await openFromCard(page, ids.clear);
  const tv = panel(page);
  await tv.getByRole('button', { name: /Status: Open/ }).click();
  await expect(tv.getByRole('menu').getByRole('menuitem')).toHaveText(['Mark in progress', 'Won’t change…']);
  await tv.getByRole('menuitem', { name: 'Mark in progress' }).click();
  await tv.getByRole('button', { name: /Status: In progress/ }).click();
  await expect(tv.getByRole('menu').getByRole('menuitem')).toHaveText(['Back to Open', 'Won’t change…']);
  await tv.getByRole('menuitem', { name: 'Back to Open' }).click();
  await expect(tv.getByRole('button', { name: /Status: Open/ })).toBeVisible();
  await tv.getByRole('button', { name: 'Assign this comment' }).click();
  await tv.locator('[data-assign-form] input').fill(P.contributor);
  await tv.locator('[data-assign-form] input').press('Enter');
  await expect(tv.getByRole('button', { name: /Assigned to Colin C\./ })).toBeVisible();
  await tv.getByRole('button', { name: /Status: Open/ }).click();
  await tv.getByRole('menuitem', { name: 'Won’t change…' }).click();
  await tv.locator('[data-wont-form] textarea').fill('The clear space follows the guidelines already.');
  await tv.locator('[data-wont-form]').getByRole('button', { name: 'Won’t change' }).click();
  await expect(tv.locator('.rv-tv-actions')).toContainText('Won’t change');
  await tv.getByRole('button', { name: 'Reopen' }).click();
  await expect(tv.getByRole('button', { name: /Status: Open/ })).toBeVisible();
  await page.context().close();
  // Colin, the assignee: In progress, back to Open, Resolve, and reopen what he resolved (owner, 8 Dec 2026).
  page = await pageAs(browser, P.contributor, LAPTOP);
  await open(page);
  await openFromCard(page, ids.clear);
  await panel(page).getByRole('button', { name: /Status: Open/ }).click();
  await panel(page).getByRole('menuitem', { name: 'Mark in progress' }).click();
  await panel(page).getByRole('button', { name: /Status: In progress/ }).click();
  await panel(page).getByRole('menuitem', { name: 'Back to Open' }).click();
  await expect(panel(page).getByRole('button', { name: /Status: Open/ })).toBeVisible();
  await panel(page).getByRole('button', { name: 'Resolve' }).click();
  await expect(panel(page).locator('.rv-tv-actions')).toContainText('Resolved');
  await panel(page).getByRole('button', { name: 'Reopen' }).click();
  await expect(panel(page).getByRole('button', { name: /Status: Open/ })).toBeVisible();
  await page.context().close();
});

test('bulk and fast triage: the brand team selects several and resolves, assigns or moves them; R and A from the keyboard', async ({ browser }) => {
  const page = await pageAs(browser, P.admin, LAPTOP);
  await open(page);
  await panel(page).getByRole('button', { name: 'Select', exact: true }).click();
  const picks = panel(page).locator('[data-pick]');
  await expect(picks.first()).toBeVisible();
  for (let i = 0; i < 3; i++) await picks.nth(i).check();
  await expect(panel(page).locator('[data-picked-n]')).toHaveText('3');
  const chosen = await Promise.all([0, 1, 2].map(async (i) => Number(await picks.nth(i).getAttribute('data-pick'))));
  await shot(page, '09-bulk', panel(page));
  await panel(page).locator('[data-bulk="in_progress"]').click();
  await expect(page.locator('.toast').last()).toContainText(/Marked in progress 3 comments|Marked in progress \d/);
  await panel(page).getByRole('radio', { name: 'All' }).click();
  for (const id of chosen) await expect(card(page, id)).toContainText('In progress');
  // Assign the same three, then resolve them.
  for (const id of chosen) await panel(page).locator(`[data-pick="${id}"]`).check();
  await panel(page).locator('[data-bulk-assign]').click();
  await panel(page).locator('[data-bulk-assign-form] input').fill(P.viewer);
  await panel(page).locator('[data-bulk-assign-form] input').press('Enter');
  await expect(page.locator('.toast').last()).toContainText(/Assigned 3 comments/);
  for (const id of chosen) await panel(page).locator(`[data-pick="${id}"]`).check();
  await panel(page).locator('[data-bulk="done"]').click();
  await expect(page.locator('.toast').last()).toContainText(/Resolved 3 comments/);
  for (const id of chosen) await expect(card(page, id)).toContainText('Resolved');
  // A group resolve leaves Select by itself (it offers Undo instead); Cancel is only there if it didn't.
  const cancel = panel(page).locator('[data-bulk-off]');
  if (await cancel.count()) await cancel.click();
  // Keyboard triage: J opens the next comment, R resolves it, A opens Assign.
  await panel(page).getByRole('radio', { name: 'Open' }).click();
  await page.locator('[data-canvas]').first().focus();
  await page.keyboard.press('j');
  await expect(heading(page)).toBeVisible();
  await expect(panel(page).locator('[data-thread-loading]')).toHaveCount(0);
  const id = commentId(page);
  await page.locator('[data-canvas]').first().focus();
  await page.keyboard.press('a');
  await expect(panel(page).locator('[data-assign-form]')).toBeVisible();
  await page.locator('[data-canvas]').first().focus();
  await page.keyboard.press('r');
  await expect(panel(page).locator('.rv-tv-actions')).toContainText('Resolved');
  const t = await (await page.context().request.get(`${FEEDBACK}/api/feedback/${id}`)).json();
  expect(t.item.status).toBe('done');
  // Hundreds of comments: the list is paged.
  await panel(page).getByRole('button', { name: 'Back to all comments' }).click();
  await panel(page).getByRole('radio', { name: 'All' }).click();
  await ddPick(page, 'fround', 'all', panel(page));
  await expect(panel(page).locator('[data-card]')).toHaveCount(40);
  await panel(page).locator('[data-more-list]').click();
  expect(await panel(page).locator('[data-card]').count()).toBeGreaterThan(40);
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('markers: a light preview without redraws; click opens the thread in the panel; Back and Escape return focus', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await open(page);
  const mk = page.locator('[data-mk]').first();
  const id = Number(await mk.getAttribute('data-mk'));
  const b = await mk.boundingBox();
  await page.evaluate(() => { window.__swaps = 0; document.querySelectorAll('[data-markers]').forEach((m) => new MutationObserver((l) => { window.__swaps += l.length; }).observe(m, { childList: true })); });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.locator('[data-rv-peek]')).toBeVisible();
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.__swaps)).toBe(0);
  await mk.click();
  await expect(heading(page)).toBeFocused();
  expect(commentId(page)).toBe(id);
  await panel(page).getByRole('button', { name: 'Back to all comments' }).click();
  await expect(marker(page, id)).toBeFocused();
  await marker(page, id).click();
  await page.keyboard.press('Escape');
  await expect(heading(page)).toHaveCount(0);
  await page.context().close();
});

test('the list follows the page being viewed; Back from a comment returns to the same spot in the list', async ({ browser }) => {
  const page = await pageAs(browser, P.admin, LAPTOP);
  await open(page);
  const list = panel(page).locator('[data-rv-list]');
  await expect(list.locator('[data-gpage="1"]')).toHaveAttribute('aria-current', 'page');
  // The element that scrolls the list (the list box on a laptop).
  const scroller = () => list.evaluate((box) => { for (let el = box; el; el = el.parentElement) { if (el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) return el === box ? 'box' : 'other'; } return 'none'; });
  expect(await scroller()).toBe('box');
  const top = () => list.evaluate((box) => box.scrollTop);
  // Next page: page 2's comments come to the top of the list and are marked as the page being viewed.
  await page.getByRole('button', { name: /Next page/ }).first().click();
  const p2 = list.locator('[data-gpage="2"]');
  await expect(p2).toHaveAttribute('aria-current', 'page');
  await expect(list.locator('[data-gpage="1"]')).not.toHaveAttribute('aria-current', 'page');
  await expect.poll(async () => Math.abs((await p2.boundingBox()).y - (await list.boundingBox()).y), { timeout: 5_000 }).toBeLessThan(40);
  // Back to page 1: the list goes back to the top.
  await page.getByRole('button', { name: /Previous page/ }).first().click();
  await expect(list.locator('[data-gpage="1"]')).toHaveAttribute('aria-current', 'page');
  await expect.poll(top, { timeout: 5_000 }).toBeLessThan(40);
  // Scroll part-way down, open a comment there, come Back: the same spot.
  await list.evaluate((box) => { box.scrollTop = Math.round(box.scrollHeight / 3); });
  await page.waitForTimeout(200);
  const before = await top();
  expect(before).toBeGreaterThan(100);
  const cardThere = await list.evaluate((box) => { const r = box.getBoundingClientRect(); const c = [...box.querySelectorAll('[data-card]')].find((x) => { const b = x.getBoundingClientRect(); return b.top > r.top + 40 && b.bottom < r.bottom; }); return c && c.getAttribute('data-card'); });
  expect(cardThere).toBeTruthy();
  await list.locator(`[data-card="${cardThere}"]`).click();
  await expect(heading(page)).toBeVisible();
  await panel(page).getByRole('button', { name: 'Back to all comments' }).click();
  await expect.poll(async () => Math.abs((await top()) - before), { timeout: 5_000 }).toBeLessThan(3);
  await expect(panel(page).locator(`[data-card="${cardThere}"]`)).toBeFocused();
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('More: Copy link and the deep link; a v2 comment switches version; Carry forward to v3', async ({ browser }) => {
  const page = await pageAs(browser, P.admin, { permissions: ['clipboard-read', 'clipboard-write'] });
  await open(page);
  await openFromCard(page, ids.headline);
  await panel(page).getByRole('button', { name: 'More actions' }).click();
  await panel(page).getByRole('menuitem', { name: 'Copy link to this comment' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(new RegExp(`/a/${DEMO.id}(/[a-z0-9-]+)?\\?comment=${ids.headline}$`));
  await page.goto(link);
  await expect(heading(page)).toBeVisible();
  await expect(marker(page, ids.headline)).toHaveClass(/is-sel/);
  await openFromCard(page, ids.footer);
  await expect(page.locator('.rv-vchip')).toContainText('Viewing v2');
  await expect(page.locator('.rv-pg')).toContainText('2 / 2');
  await panel(page).getByRole('button', { name: 'More actions' }).click();
  await panel(page).getByRole('menuitem', { name: /Carry forward to v3/ }).click();
  await expect(page.locator('[data-rv-live]')).toHaveText(/Carried forward to v3/);
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('keyboard only: comment with the cross, open a marker, reply, go back', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer, LAPTOP);
  await open(page);
  const canvas = page.locator('[data-canvas]').first();
  for (let i = 0; i < 90 && !(await canvas.evaluate((c) => c === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(canvas).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(compose(page).getByLabel('Your comment')).toBeFocused();
  await page.keyboard.type('Keyboard comment: the footer text is small.');
  await page.keyboard.press('Control+Enter');
  await expect(heading(page)).toBeFocused();
  const id = commentId(page);
  for (let i = 0; i < 25 && !(await panel(page).getByLabel('Reply', { exact: true }).evaluate((t) => t === document.activeElement)); i++) await page.keyboard.press('Tab');
  await page.keyboard.type('And the QR code too.');
  await page.keyboard.press('Control+Enter');
  await expect(panel(page).locator('.rv-replies')).toContainText('And the QR code too.');
  await page.keyboard.press('Escape');
  await expect(card(page, id)).toBeFocused();
  await canvas.focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-mk]:focus, [data-stack]:focus')).toHaveCount(1);
  await noLoops(page, 'after the keyboard path');
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('phones: a two-row toolbar with every tool; a tapped marker opens the thread in the sheet; the composer is a sheet', async ({ browser }) => {
  const page = await pageAs(browser, P.contributor, { width: 375, height: 812, hasTouch: true, isMobile: true });
  await open(page);
  const tb = page.locator('[data-rv-toolbar]');
  for (const name of ['Comment (C)', 'Area (A)', 'Arrow (L)', 'Highlight (P)', 'Pan (H)', MORE]) await expect(tb.getByRole('button', { name, exact: true })).toBeVisible();
  const h = (await tb.boundingBox()).height;
  expect(h).toBeLessThan(110); // at most two rows
  await shot(page, '10-phone-toolbar');
  await page.getByRole('button', { name: /^Show comments \(\d+ open\)$/ }).first().tap();
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('button', { name: 'Hide comments' }).tap();
  await expect(panel(page)).toBeHidden();
  const first = page.locator('[data-mk]').first();
  const tapped = Number(await first.getAttribute('data-mk'));
  await first.tap();
  expect(commentId(page)).toBe(tapped);
  await expect(heading(page)).toBeVisible();
  await reallyClickable(panel(page).locator('[data-send]'), 'the Reply button in the sheet');
  await panel(page).getByLabel('Reply', { exact: true }).fill('Replying from my phone.');
  await panel(page).locator('[data-send]').tap();
  await expect(panel(page).locator('.rv-replies')).toContainText('Replying from my phone.');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await toViewer(page);
  const img = await page.locator('.rv-img').first().boundingBox();
  await page.touchscreen.tap(img.x + img.width * 0.04, img.y + img.height * 0.985); // a free spot (an earlier test commented at 0.9, 0.93)
  await expect(compose(page)).toBeVisible();
  await compose(page).getByRole('button', { name: 'Cancel', exact: true }).tap();
  await expect(compose(page)).toBeHidden();
  await noLoops(page, 'on a phone');
  expect(page.errors).toEqual([]);
  await page.context().close();
});

for (const width of [375, 768, 1280]) {
  test(`layout check at ${width}px: the list, a thread, the round drawer and the composer`, async ({ browser }) => {
    const page = await pageAs(browser, P.admin, { width });
    await open(page);
    await expectCleanLayout(page, `asset review at ${width}`, NO_TAB);
    await round(page).locator('[data-round-toggle]').click();
    await expectCleanLayout(page, `round drawer at ${width}`, NO_TAB);
    await round(page).locator('[data-round-toggle]').click();
    if (width < 1000) await page.getByRole('button', { name: /^Show comments \(\d+ open\)$/ }).first().click();
    await openFromCard(page, ids.headline);
    await expectCleanLayout(page, `thread at ${width}`, NO_TAB);
    await shot(page, `11-layout-thread-${width}`);
    await page.keyboard.press('Escape');
    if (width < 1000) { await page.keyboard.press('Escape'); await expect(panel(page)).toBeHidden(); }
    await page.locator('[data-canvas]').first().focus();
    await page.keyboard.press('0');
    await onAsset(page, 0.04, 0.985); // a free spot (the composer test commented at 0.9, 0.93)
    await expect(compose(page)).toBeVisible();
    await expectCleanLayout(page, `composing at ${width}`, NO_TAB);
    await noLoops(page, `composing at ${width}`);
    await page.context().close();
  });
}

test('no review style animates forever', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await open(page, `?comment=${ids.phone}`);
  await expect(heading(page)).toBeVisible();
  await noLoops(page, 'after a deep link');
  const infinite = await page.evaluate(() => {
    const out = [];
    for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; } for (const r of rules) if (/\.rv-/.test(r.cssText) && /infinite/.test(r.cssText)) out.push(r.cssText.slice(0, 120)); }
    return out;
  });
  expect(infinite).toEqual([]);
  await page.context().close();
});

test('no downloads before publishing, for every role: no panel, no buttons, files and renders refused', async ({ browser }) => {
  for (const who of ['viewer', 'contributor', 'admin', 'owner', 'libOwner']) {
    const page = await pageAs(browser, P[who]);
    await open(page);
    await expect(page.locator('[data-not-approved]')).toContainText('Not available to download until it');
    await expect(page.locator('#dl-panel [data-download], #dl-panel [data-fdl]')).toHaveCount(0);
    const r = page.context().request;
    const d = await (await r.get(`/api/assets/${DEMO.id}`)).json();
    expect(d.can.download, who).toBe(false);
    expect(d.files, who).toEqual([]);
    for (const path of [`/files/a/${DEMO.id}/original?dl=1`, `/files/a/${DEMO.id}/original`, `/files/a/${DEMO.id}/master`, `/files/a/${DEMO.id}/preview?dl=1`, `/files/f/${DEMO.id}v3p1?dl=1`]) {
      expect((await r.get(path)).status(), `${who} ${path}`).toBe(404);
    }
    expect((await r.get(`/api/assets/${DEMO.id}/render?w=500&fmt=jpeg`)).status(), who).toBe(403);
    expect((await r.post('/api/downloads', { data: { asset_id: DEMO.id, kind: 'original' }, headers: { 'x-yondr-assets': '1', origin: BASE } })).status(), who).toBe(404);
    // The review still shows the page images, inline.
    expect((await r.get(`/files/f/${DEMO.id}v3p1`)).status()).toBe(200);
    await page.context().close();
  }
});

test('Publish as Lee (library owner, not a feedback owner): Bea approves round 3; Lee confirms; read-only; Reopen review starts round 4', async ({ browser }) => {
  let page = await pageAs(browser, P.admin);
  await open(page);
  await ddPick(page, 'rstate', 'approved', round(page));
  await expect(round(page).locator('.rv-state')).toHaveText('Approved');
  await page.context().close();
  page = await pageAs(browser, P.libOwner, LAPTOP);
  await open(page);
  await round(page).getByRole('button', { name: 'Publish…' }).click();
  const dlg = page.getByRole('dialog', { name: /Publish Sample flyer: Review demo/ });
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await expect(dlg).toHaveCount(0);
  await round(page).getByRole('button', { name: 'Publish…' }).click();
  await expect(dlg.getByRole('button', { name: 'Publish', exact: true })).toBeDisabled();
  await dlg.getByLabel(/Publish anyway/).check();
  await dlg.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(round(page)).toContainText(/Published by Lee L\. on/);
  await expect(round(page).locator('.rv-state')).toHaveText('Published');
  // Published: the asset page shows its ready-to-use layout (#56): no commenting tools, comments hidden until shown.
  await expect(page.getByRole('button', { name: 'Comment (C)' })).toHaveCount(0);
  await openFromCard(page, ids.headline);
  await expect(panel(page)).toContainText('Read-only: this asset was published');
  await round(page).getByRole('button', { name: 'Reopen review…' }).click();
  await page.getByRole('dialog', { name: 'Start a new review round?' }).getByRole('button', { name: 'Reopen review' }).click();
  await expect(round(page)).toContainText('Round 4');
  await expect(round(page).locator('.rv-state')).toHaveText('In review');
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('the second demo is in Changes requested (its round 1)', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await open(page, '', 'smprevdemob');
  await expect(round(page)).toContainText(/Round 1.*Changes requested/);
  await page.context().close();
});

test('the feedback tool unreachable: the asset still shows, with a calm notice and Try again', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  await page.route(`${FEEDBACK}/api/**`, (route) => route.abort());
  await page.goto(`/a/${DEMO.id}`);
  await expect(page.locator('[data-review] .rv-img').first()).toBeVisible();
  await expect(page.locator('[data-rv-notice]')).toContainText('Comments can’t be loaded right now');
  // No commenting while comments can't load: the tool is disabled, or not there at all on a published asset, whose
  // comments start hidden (the test before this one publishes the demo; asset page by stage, #56).
  const tool = page.getByRole('button', { name: 'Comment (C)' });
  if (await tool.count()) await expect(tool).toBeDisabled();
  // A published asset keeps notices out of the way until comments are opened (app.css `.ap-ready`): open them first.
  const show = page.getByRole('button', { name: /^Show comments \(.+ open\)$/ });
  if (await show.count()) await show.first().click();
  await page.unroute(`${FEEDBACK}/api/**`);
  await page.locator('[data-rv-notice]').getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('[data-rv-notice]')).toBeHidden();
  await expect(page.locator('[data-mk]').first()).toBeVisible();
  await page.context().close();
});

// Owner's screenshot, 25 Dec 2026: a reused class name laid the open comment out side by side (name, text, spot and
// Agree squeezed into columns). An open comment reads top to bottom: name, text, where, reactions, each the panel's width.
for (const width of [1000, 1440, 375]) {
  test(`an open comment reads top to bottom, full width, at ${width}px`, async ({ browser }) => {
    const page = await pageAs(browser, P.admin, { width });
    await open(page);
    if (width < 700) await page.locator('[data-rv-tab], .rv-tab').first().click().catch(() => {});
    await openFromCard(page, ids.headline);
    const parts = await panel(page).locator('[data-tv-body] .rv-msg').evaluate((msg) => {
      const body = msg.getBoundingClientRect();
      return [...msg.children].filter((c) => c.getBoundingClientRect().height > 0).map((c) => { const r = c.getBoundingClientRect(); return { cls: c.className, left: r.left - body.left, top: r.top, bottom: r.bottom, width: r.width / body.width }; });
    });
    expect(parts.length).toBeGreaterThan(2);
    for (let k = 1; k < parts.length; k++) {
      expect(parts[k].top, `${parts[k].cls} starts below ${parts[k - 1].cls}`).toBeGreaterThanOrEqual(parts[k - 1].bottom - 1);
      expect(Math.abs(parts[k].left), `${parts[k].cls} starts at the left edge`).toBeLessThan(2);
    }
    const text = parts.find((p) => /rv-msg-text/.test(p.cls));
    expect(text.width, 'the comment text uses the panel width').toBeGreaterThan(0.9);
    await expectCleanLayout(page, `open comment at ${width}`, NO_TAB);
    expect(page.errors).toEqual([]);
    await page.context().close();
  });
}
