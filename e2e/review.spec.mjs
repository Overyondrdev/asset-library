// Asset review (README "Asset review"), across the two staging twins: this library (staging-assets) draws the review
// viewer, the feedback tool's twin (staging-feedback) keeps the comments. Fictional people and comments only: the demo
// flyer `smprevdemo` (two pages, v1 and v2) and its comments (yondr-feedback REVIEW_DEMO, POST /__staging/seed-review).
//
// REAL USE (owner's review, 8 Dec 2026: the earlier suite passed while real use failed). Every control is clicked with
// the mouse, or pressed with the keyboard, and must have its effect: Cancel, click outside, Escape, Post, Back, the cards
// and markers, Reply, Resolve, Reopen, the status menu, Won't change, Assign, More, Copy link, the toolbar. Replies to
// someone else's comment are sent as every persona, including Lee, an owner of the library who is NOT an owner of the
// feedback tool (the way the real owners sign in), at a laptop window size, and the Reply button must be on screen and
// not covered. No CSS animation may run forever. Layout at 375, 768 and 1280; a keyboard-only path; phones.
//
// Needs a CI key on BOTH twins: STAGING_TEST_SESSION_KEY (this library) and FEEDBACK_STAGING_TEST_SESSION_KEY (the
// feedback tool; defaults to the same key). Skipped when the feedback twin doesn't accept it. The demo is re-seeded
// before and after (Approved, and the second demo in Changes requested). REVIEW_SHOTS=<dir> saves screenshots.
import { mkdirSync } from 'node:fs';
import { expect, request as pwRequest, test } from '@playwright/test';
import { BASE, KEY, P, proxy } from './helpers.mjs';
import { expectCleanLayout } from './layout.mjs';

const FEEDBACK = BASE.replace('staging-assets', 'staging-feedback');
const FKEY = process.env.FEEDBACK_STAGING_TEST_SESSION_KEY || KEY;
const SHOTS = process.env.REVIEW_SHOTS || '';
const DEMO = { id: 'smprevdemo', title: 'Sample flyer: Review demo' };
const NO_TAB = { tabStrip: { wide: 0, narrow: 0 } }; // asset pages hide the feedback tab
const LAPTOP = { width: 1440, height: 760 };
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
// Leave the demos as the owner expects to find them: smprevdemo Approved, smprevdemob Changes requested.
test.afterAll(async () => { await seed(); });

/** A browser signed in as this person on both twins (two host-only test cookies). */
async function pageAs(browser, email, { width = 1280, height, hint = false, ...opts } = {}) {
  test.skip(!ids.headline, 'the feedback staging twin did not accept FEEDBACK_STAGING_TEST_SESSION_KEY');
  const context = await browser.newContext({ baseURL: BASE, viewport: { width, height: height || (width < 700 ? 812 : 900) }, deviceScaleFactor: SHOTS ? 2 : 1, ...proxy, ...opts });
  await context.addInitScript((h) => { try { if (!localStorage.getItem('vertical')) localStorage.setItem('vertical', 'all'); if (!h) localStorage.setItem('rv-hint-seen', '1'); } catch { /* ignore */ } }, hint);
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
const marker = (page, id) => page.locator(`[data-mk="${id}"]`);
const card = (page, id) => panel(page).locator(`[data-card="${id}"]`);
const heading = (page) => panel(page).locator('#rv-tv-h');
async function open(page, query = '') {
  await page.goto(`/a/${DEMO.id}${query}`);
  await expect(page.getByRole('heading', { level: 1, name: DEMO.title })).toBeVisible();
  await expect(page.locator('[data-review] .rv-img').first()).toBeVisible();
  await expect(panel(page).locator('[data-rv-loading]')).toHaveCount(0);
  await page.evaluate(() => Promise.all([...document.querySelectorAll('.rv-img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))));
  await toViewer(page);
}
/** Scroll the page so the viewer is at the top of the window (as a person would before working on the asset). */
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
/** No animation runs forever (the owner: "the pulsating of the comment icon is distracting"). */
async function noLoops(page, where) {
  const loops = await page.evaluate(() => document.getAnimations()
    .filter((a) => a.effect && a.effect.getTiming().iterations === Infinity)
    .map((a) => `${a.animationName || 'animation'} on ${a.effect.target && a.effect.target.className}`));
  expect(loops, `infinite animations ${where}`).toEqual([]);
}
/** Open a thread from its card in the panel (any filter). */
async function openFromCard(page, id) {
  if (await heading(page).count()) await panel(page).getByRole('button', { name: 'Back to all comments' }).click();
  if (!(await card(page, id).count())) await panel(page).getByRole('radio', { name: 'All' }).click();
  await card(page, id).click();
  await expect(heading(page)).toBeVisible();
  await expect(panel(page).locator('[data-thread-loading]')).toHaveCount(0);
}
const commentId = (page) => Number(new URL(page.url()).searchParams.get('comment'));

test('first visit: a one-line hint, a comment cursor over the asset, a calm canvas, a clear list', async ({ browser }) => {
  const page = await pageAs(browser, P.libOwner, { hint: true });
  await open(page);
  await expect(page.locator('[data-rv-hint]')).toContainText('Click anywhere on the asset to comment');
  // The cursor over the asset says "comment".
  const img = await page.locator('.rv-img').first().boundingBox();
  await page.mouse.move(img.x + img.width * 0.5, img.y + img.height * 0.55);
  await page.mouse.move(img.x + img.width * 0.52, img.y + img.height * 0.56);
  await expect(page.locator('[data-canvas]').first()).toHaveClass(/on-asset/);
  expect(await page.locator('[data-canvas]').first().evaluate((c) => getComputedStyle(c).cursor)).toContain('url(');
  // The tip goes when you dismiss it, and stays gone.
  await page.locator('[data-rv-hint]').getByRole('button', { name: 'Dismiss the tip' }).click();
  await expect(page.locator('[data-rv-hint]')).toBeHidden();
  await page.reload();
  await expect(page.locator('[data-review] .rv-img').first()).toBeVisible();
  await expect(page.locator('[data-rv-hint]')).toBeHidden();
  // The panel: one row of filters, cards by number, the open count.
  await expect(panel(page).getByRole('radiogroup', { name: 'Show' }).getByRole('radio')).toHaveText(['Open', 'Mine', 'For me', 'Resolved', 'All']);
  await expect(panel(page).locator('.rv-ph')).toContainText(/\d+ open/);
  await noLoops(page, 'at rest');
  // An empty filter invites, and "Show all" works.
  await panel(page).getByRole('radio', { name: 'Mine' }).click();
  await expect(panel(page).locator('.rv-empty')).toContainText('Nothing here');
  await panel(page).locator('.rv-empty').getByRole('button', { name: 'Show all' }).click();
  await expect(panel(page).getByRole('radio', { name: 'All' })).toHaveAttribute('aria-checked', 'true');
  await shot(page, '01-first-visit', viewer(page));
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('the composer: Cancel, Escape and a click outside all cancel it; typed text asks first; Post selects the new comment', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer, LAPTOP);
  await open(page);
  // Cancel (the button).
  await onAsset(page, 0.62, 0.48);
  await expect(compose(page)).toBeVisible();
  await expect(compose(page).getByLabel('Your comment')).toBeFocused();
  await expect(page.locator('[data-draft]')).toHaveCount(1);
  await noLoops(page, 'while composing');
  await compose(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(compose(page)).toBeHidden();
  await expect(page.locator('[data-draft]')).toHaveCount(0);
  // Escape.
  await onAsset(page, 0.62, 0.48);
  await expect(compose(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(compose(page)).toBeHidden();
  // A click outside (on the page, not the asset).
  await onAsset(page, 0.62, 0.48);
  await expect(compose(page)).toBeVisible();
  await page.getByRole('heading', { level: 1, name: DEMO.title }).click();
  await expect(compose(page)).toBeHidden();
  // With text typed, every way out asks first; "Cancel" in that question keeps the text.
  await onAsset(page, 0.62, 0.48);
  await compose(page).getByLabel('Your comment').fill('Half-written thought');
  await compose(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  const ask = page.getByRole('dialog', { name: 'Discard this comment?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(compose(page).getByLabel('Your comment')).toHaveValue('Half-written thought');
  await page.keyboard.press('Escape');
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(compose(page)).toBeHidden();
  // Post: the new comment is in the list and stays selected, its marker is selected, the URL links to it.
  await onAsset(page, 0.62, 0.48);
  await compose(page).getByLabel('Your comment').fill('The pouch photo could be a little larger.');
  await shot(page, '02-composer', viewer(page));
  await compose(page).getByRole('button', { name: 'Post' }).click();
  await expect(compose(page)).toBeHidden();
  await expect(heading(page)).toHaveText(/Comment #\d+/);
  await expect(panel(page)).toContainText('The pouch photo could be a little larger.');
  const id = commentId(page);
  expect(id).toBeGreaterThan(0);
  await expect(marker(page, id)).toHaveClass(/is-sel/);
  // Back: the list, the new card, no ?comment.
  await panel(page).getByRole('button', { name: 'Back to all comments' }).click();
  await expect(card(page, id)).toBeVisible();
  expect(commentId(page)).toBe(0);
  ids.mine = id;
  expect(page.errors).toEqual([]);
  await page.context().close();
});

// "I can't reply to someone else's comment": as every persona, at a laptop window size, with real clicks.
const REPLIERS = [
  ['libOwner', 'Lee (library owner, not a feedback owner)', 'date'],
  ['admin', 'Bea (Brand admin)', 'date'],
  ['contributor', 'Colin (contributor)', 'headline'],
  ['viewer', 'Val (viewer)', 'clear'],
  ['owner', 'Oscar (owner of both)', 'date'],
];
for (const [who, label, target] of REPLIERS) {
  test(`${label} replies to someone else's comment: the reply box is on screen and Reply works`, async ({ browser }) => {
    const page = await pageAs(browser, P[who], LAPTOP);
    await open(page);
    const id = ids[target];
    if (who === 'libOwner') {
      // From the marker on the asset (the way the owner tried).
      await marker(page, id).click();
      await expect(heading(page)).toHaveText(new RegExp(`Comment #\\d+`));
      await expect(marker(page, id)).toHaveClass(/is-sel/);
      expect(commentId(page)).toBe(id);
    } else await openFromCard(page, id);
    const box = panel(page).getByLabel(/^(Reply|Your answer)$/);
    const send = panel(page).locator('[data-send]');
    await reallyClickable(box, 'the reply box');
    await reallyClickable(send, 'the Reply button');
    const before = await panel(page).locator('.rv-replies li').count();
    const text = `Reply from ${label.split(' ')[0]} (real-use test).`;
    await box.click();
    await page.keyboard.type(text);
    await send.click();
    await expect(panel(page).locator('.rv-replies li')).toHaveCount(before + 1);
    await expect(panel(page).locator('.rv-replies')).toContainText(text);
    await expect(box).toHaveValue('');
    // Saved in the feedback tool, as this person.
    const t = await (await page.context().request.get(`${FEEDBACK}/api/feedback/${id}`)).json();
    expect(t.comments.map((c) => c.body)).toContain(text);
    if (who === 'libOwner') await shot(page, '03-reply-as-library-owner', viewer(page));
    expect(page.errors).toEqual([]);
    await page.context().close();
  });
}

test('markers: hover shows a light preview without redrawing; click selects in the panel; Back and Escape return; a stack lists its comments', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await open(page);
  const mk = marker(page, ids.date);
  const b = await mk.boundingBox();
  await page.evaluate(() => { window.__swaps = 0; document.querySelectorAll('[data-markers]').forEach((m) => new MutationObserver((l) => { window.__swaps += l.length; }).observe(m, { childList: true })); });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.locator('[data-rv-peek]')).toBeVisible();
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.__swaps), 'markers are not redrawn while hovering').toBe(0);
  await noLoops(page, 'while hovering a marker');
  await shot(page, '04-hover-preview', viewer(page));
  // Click: the thread opens in the panel (no popover over the asset).
  await mk.click();
  await expect(heading(page)).toBeVisible();
  await expect(page.locator('[data-rv-peek]')).toBeHidden();
  await expect(page.locator('.rv-pop')).toHaveCount(0);
  await expect(heading(page)).toBeFocused();
  // Back returns to the list and focus to the marker.
  await panel(page).getByRole('button', { name: 'Back to all comments' }).click();
  await expect(heading(page)).toHaveCount(0);
  await expect(mk).toBeFocused();
  // Escape does the same.
  await mk.click();
  await expect(heading(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(heading(page)).toHaveCount(0);
  // A stack: its comments at the top of the list, then Show all.
  const stack = page.locator('[data-stack]').first();
  await expect(stack).toBeVisible();
  const n = (await stack.getAttribute('data-stack')).split(',').length;
  await stack.click();
  await expect(panel(page).locator('[data-card]')).toHaveCount(n);
  await panel(page).getByRole('button', { name: 'Show all' }).click();
  expect(await panel(page).locator('[data-card]').count()).toBeGreaterThan(n);
  // Cards open threads too; J / K step through them.
  await card(page, ids.headline).click();
  await expect(heading(page)).toBeVisible();
  await page.locator('[data-canvas]').first().focus();
  await page.keyboard.press('j');
  await expect.poll(() => commentId(page)).not.toBe(ids.headline);
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('status: Resolve is the one primary action; the status menu has In progress and Won’t change (inline reason); Reopen; Assign', async ({ browser }) => {
  // Bea (Brand admin) handles Colin's comment on the date block.
  let page = await pageAs(browser, P.admin, LAPTOP);
  await open(page);
  await openFromCard(page, ids.date);
  const tv = panel(page);
  await expect(tv.locator('[data-resolve]')).toHaveText(/Resolve/);
  await expect(tv.locator('.btn.primary:not([data-send]):visible')).toHaveCount(1); // one primary action in the header
  // Status menu → In progress.
  await tv.getByRole('button', { name: /Status: Open/ }).click();
  const menu = tv.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveText(['Mark in progress', 'Won’t change…']);
  await shot(page, '05-status-menu', viewer(page));
  await menu.getByRole('menuitem', { name: 'Mark in progress' }).click();
  await expect(tv.getByRole('button', { name: /Status: In progress/ })).toBeVisible();
  await expect(card(page, ids.date)).toHaveCount(0); // (the list is hidden while the thread is open)
  // Won't change: the reason inline; Cancel closes it without a change.
  await tv.getByRole('button', { name: /Status: In progress/ }).click();
  await tv.getByRole('menuitem', { name: 'Won’t change…' }).click();
  const wont = tv.locator('[data-wont-form]');
  await expect(wont).toBeVisible();
  await expect(wont.getByRole('textbox')).toBeFocused();
  await wont.getByRole('button', { name: 'Cancel' }).click();
  await expect(wont).toBeHidden();
  await expect(tv.getByRole('button', { name: /Status: In progress/ })).toBeVisible();
  // Assign: the chip opens the directory picker; pick by email; the chip shows the person.
  await tv.getByRole('button', { name: 'Assign this comment' }).click();
  const assign = tv.locator('[data-assign-form]');
  await expect(assign.locator('input')).toBeFocused();
  await assign.getByRole('button', { name: 'Cancel' }).click();
  await expect(assign).toBeHidden();
  await tv.getByRole('button', { name: 'Assign this comment' }).click();
  await assign.locator('input').fill(P.contributor);
  await assign.locator('input').press('Enter');
  await expect(tv.getByRole('button', { name: /Assigned to Colin C\./ })).toBeVisible();
  await shot(page, '06-assigned-in-progress', viewer(page));
  // Resolve, then Reopen.
  await tv.getByRole('button', { name: 'Resolve' }).click();
  await expect(tv.locator('.rv-tv-actions')).toContainText('Resolved');
  await tv.getByRole('button', { name: 'Reopen' }).click();
  await expect(tv.getByRole('button', { name: /Status: Open/ })).toBeVisible();
  // Won't change with a reason: the author sees it as a reply.
  await tv.getByRole('button', { name: /Status: Open/ }).click();
  await tv.getByRole('menuitem', { name: 'Won’t change…' }).click();
  await wont.getByRole('textbox').fill('The date block follows the school flyer template.');
  await wont.getByRole('button', { name: 'Won’t change' }).click();
  await expect(tv.locator('.rv-tv-actions')).toContainText('Won’t change');
  await expect(tv.locator('.rv-replies')).toContainText('Won’t change: The date block follows the school flyer template.');
  await tv.getByRole('button', { name: 'Reopen' }).click();
  await expect(tv.getByRole('button', { name: /Status: Open/ })).toBeVisible();
  expect(page.errors).toEqual([]);
  await page.context().close();

  // Colin, now the assignee: In progress and Resolve, nothing else.
  page = await pageAs(browser, P.contributor, LAPTOP);
  await open(page);
  await panel(page).getByRole('radio', { name: 'For me' }).click();
  await card(page, ids.date).click();
  await expect(panel(page).getByRole('button', { name: /Status: Open/ })).toBeVisible();
  await panel(page).getByRole('button', { name: /Status: Open/ }).click();
  await expect(panel(page).getByRole('menuitem')).toHaveText(['Mark in progress']);
  await panel(page).getByRole('menuitem', { name: 'Mark in progress' }).click();
  await expect(panel(page).locator('.rv-tv-actions')).toContainText('In progress');
  await panel(page).getByRole('button', { name: 'Resolve' }).click();
  await expect(panel(page).locator('.rv-tv-actions')).toContainText('Resolved');
  await expect(panel(page).getByRole('button', { name: 'Assign this comment' })).toHaveCount(0);
  await page.context().close();

  // Val, an author: Resolve her own; on someone else's, no status controls, but she can reply.
  page = await pageAs(browser, P.viewer, LAPTOP);
  await open(page);
  await openFromCard(page, ids.headline);
  await expect(panel(page).getByRole('button', { name: 'Resolve' })).toBeVisible();
  await expect(panel(page).locator('[data-status-menu]')).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Back to all comments' }).click();
  await openFromCard(page, ids.clear);
  await expect(panel(page).getByRole('button', { name: 'Resolve' })).toHaveCount(0);
  await expect(panel(page).getByLabel('Reply', { exact: true })).toBeEditable();
  await page.context().close();
});

test('More: Copy link and the deep link (?comment=) open the comment; the version follows it; Carry forward', async ({ browser }) => {
  const page = await pageAs(browser, P.admin, { permissions: ['clipboard-read', 'clipboard-write'] });
  await open(page);
  await openFromCard(page, ids.headline);
  await panel(page).getByRole('button', { name: 'More actions' }).click();
  await panel(page).getByRole('menuitem', { name: 'Copy link to this comment' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(new RegExp(`/a/${DEMO.id}(/[a-z0-9-]+)?\\?comment=${ids.headline}$`));
  // The link, opened fresh: the thread is selected, its marker too.
  await page.goto(link);
  await expect(heading(page)).toBeVisible();
  await expect(marker(page, ids.headline)).toHaveClass(/is-sel/);
  // A comment left on v1: the viewer switches to v1 and the page it is on.
  await openFromCard(page, ids.footer);
  await expect(page.locator('[data-version]')).toHaveValue(/1$/);
  await expect(page.locator('.rv-pg')).toContainText('2 / 2');
  await expect(marker(page, ids.footer)).toHaveClass(/is-sel/);
  // Carry it forward to the current version.
  await panel(page).getByRole('button', { name: 'More actions' }).click();
  await panel(page).getByRole('menuitem', { name: /Carry forward to v2/ }).click();
  await expect(page.locator('[data-rv-live]')).toHaveText(/Carried forward to v2/);
  // Show on the asset focuses the marker.
  await panel(page).getByRole('button', { name: 'Show on the asset' }).click();
  await expect(marker(page, ids.footer)).toBeFocused();
  // The toolbar's More menu: shortcuts open and close.
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: /Keyboard shortcuts/ }).click();
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('toolbar: every button does what it says (tools, zoom, pages, markup, compare)', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await open(page);
  const tb = page.locator('[data-rv-toolbar]');
  for (const [name, tool] of [['Area (A)', 'area'], ['Pan (H)', 'hand'], ['Comment (C)', 'comment']]) {
    await tb.getByRole('button', { name }).click();
    await expect(tb.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-canvas]').first()).toHaveClass(new RegExp(`tool-${tool}`));
  }
  const pct = tb.locator('.rv-pct');
  await tb.getByRole('button', { name: 'Zoom in (+)' }).click();
  await expect(pct).toHaveText('125%');
  await tb.getByRole('button', { name: 'Zoom out (−)' }).click();
  await expect(pct).toHaveText('100%');
  await tb.getByRole('button', { name: 'Next page (])' }).click();
  await expect(tb.locator('.rv-pg')).toContainText('2 / 2');
  await tb.getByRole('button', { name: 'Previous page ([)' }).click();
  await expect(tb.locator('.rv-pg')).toContainText('1 / 2');
  await tb.getByRole('button', { name: /Hide comments on the asset/ }).click();
  await expect(page.locator('[data-mk]')).toHaveCount(0);
  await tb.getByRole('button', { name: /Show comments on the asset/ }).click();
  await expect(page.locator('[data-mk]').first()).toBeVisible();
  await tb.getByRole('button', { name: 'Compare versions side by side' }).click();
  await expect(page.locator('[data-canvas]')).toHaveCount(2);
  await tb.getByRole('button', { name: 'Compare versions side by side' }).click();
  await expect(page.locator('[data-canvas]')).toHaveCount(1);
  // Area: a drag marks an area and opens the composer.
  await tb.getByRole('button', { name: 'Area (A)' }).click();
  await onAsset(page, 0.55, 0.45, { to: { x: 0.75, y: 0.55 } });
  await expect(compose(page)).toBeVisible();
  await expect(page.locator('.rv-area.is-draft')).toHaveCount(1);
  await compose(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(compose(page)).toBeHidden();
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('keyboard only: comment with the cross, open a marker, reply, go back', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer, LAPTOP);
  await open(page);
  // Tab to the asset.
  const canvas = page.locator('[data-canvas]').first();
  for (let i = 0; i < 80 && !(await canvas.evaluate((c) => c === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(canvas).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('[data-cross]').first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(compose(page).getByLabel('Your comment')).toBeFocused();
  await page.keyboard.type('Keyboard comment: the footer text is small.');
  await page.keyboard.press('Control+Enter');
  await expect(heading(page)).toBeFocused();
  const id = commentId(page);
  expect(id).toBeGreaterThan(0);
  // Into the reply box, reply, back to the list.
  for (let i = 0; i < 20 && !(await panel(page).getByLabel('Reply', { exact: true }).evaluate((t) => t === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(panel(page).getByLabel('Reply', { exact: true })).toBeFocused();
  await page.keyboard.type('And the QR code too.');
  await page.keyboard.press('Control+Enter');
  await expect(panel(page).locator('.rv-replies')).toContainText('And the QR code too.');
  await page.keyboard.press('Escape');
  await expect(card(page, id)).toBeFocused();
  // A marker from the keyboard: Tab from the canvas reaches the markers; Enter opens the thread.
  await canvas.focus();
  await page.keyboard.press('Tab');
  const focusedMk = page.locator('[data-mk]:focus');
  await expect(focusedMk).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(heading(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(heading(page)).toHaveCount(0);
  await noLoops(page, 'after the keyboard path');
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('phones: a tapped marker opens the thread in the bottom sheet; Reply works; × and Escape close; the composer is a sheet with Post and Cancel', async ({ browser }) => {
  const page = await pageAs(browser, P.contributor, { width: 375, height: 812, hasTouch: true, isMobile: true });
  await open(page);
  await expect(panel(page)).toBeHidden();
  await page.getByRole('button', { name: /^Comments: \d+ open$/ }).tap();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByRole('radiogroup', { name: 'Show' })).toBeVisible();
  await panel(page).getByRole('button', { name: 'Close comments' }).tap();
  await expect(panel(page)).toBeHidden();
  const first = page.locator('[data-mk]').first(); // whichever single marker shows at this size (close ones stack)
  const tapped = Number(await first.getAttribute('data-mk'));
  await first.tap();
  expect(commentId(page)).toBe(tapped);
  await expect(panel(page)).toBeVisible();
  await expect(heading(page)).toBeVisible();
  await reallyClickable(panel(page).locator('[data-send]'), 'the Reply button in the sheet');
  await panel(page).getByLabel('Reply', { exact: true }).fill('Replying from my phone.');
  await panel(page).locator('[data-send]').tap();
  await expect(panel(page).locator('.rv-replies')).toContainText('Replying from my phone.');
  await shot(page, '07-phone-thread-sheet');
  await panel(page).getByRole('button', { name: 'Back to all comments' }).tap();
  await expect(panel(page).locator('[data-card]').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  // The composer as a sheet: Cancel works, Post works.
  await toViewer(page);
  const img = await page.locator('.rv-img').first().boundingBox();
  await page.touchscreen.tap(img.x + img.width * 0.5, img.y + img.height * 0.4);
  await expect(compose(page)).toBeVisible();
  await compose(page).getByRole('button', { name: 'Cancel', exact: true }).tap();
  await expect(compose(page)).toBeHidden();
  await toViewer(page);
  const img2 = await page.locator('.rv-img').first().boundingBox(); // the sheet moved the asset so the spot stayed visible
  await page.touchscreen.tap(img2.x + img2.width * 0.5, img2.y + img2.height * 0.4);
  await compose(page).getByLabel('Your comment').fill('From a phone: the photo is great.');
  await shot(page, '08-phone-composer');
  await compose(page).getByRole('button', { name: 'Post' }).tap();
  await expect(heading(page)).toBeVisible();
  await expect(panel(page)).toContainText('From a phone: the photo is great.');
  await noLoops(page, 'on a phone');
  expect(page.errors).toEqual([]);
  await page.context().close();
});

for (const width of [375, 768, 1280]) {
  test(`layout check at ${width}px: the list, a thread and the composer`, async ({ browser }) => {
    const page = await pageAs(browser, P.admin, { width });
    await open(page);
    await expectCleanLayout(page, `asset review at ${width}`, NO_TAB);
    if (width < 1000) await page.getByRole('button', { name: /^Comments: \d+ open$/ }).click();
    await openFromCard(page, ids.headline);
    await expectCleanLayout(page, `asset review with a thread at ${width}`, NO_TAB);
    await shot(page, `09-layout-thread-${width}`);
    await page.keyboard.press('Escape');
    if (width < 1000) { await page.keyboard.press('Escape'); await expect(panel(page)).toBeHidden(); }
    await page.locator('[data-canvas]').first().focus();
    await page.keyboard.press('0'); // fit: back to the whole page (the thread may have moved it)
    await onAsset(page, 0.9, 0.93); // a free spot (earlier tests left comments in the middle)
    await expect(compose(page)).toBeVisible();
    await expectCleanLayout(page, `asset review composing at ${width}`, NO_TAB);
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
    for (const sh of document.styleSheets) {
      let rules; try { rules = sh.cssRules; } catch { continue; }
      for (const r of rules) if (/\.rv-/.test(r.cssText) && /infinite/.test(r.cssText)) out.push(r.cssText.slice(0, 120));
    }
    return out;
  });
  expect(infinite).toEqual([]);
  await page.context().close();
});

test('Publish as Lee (library owner, not a feedback owner): Approved → confirm with open comments → read-only; Reopen review', async ({ browser }) => {
  let page = await pageAs(browser, P.libOwner, LAPTOP);
  await open(page);
  await expect(page.locator('[data-rv-strip] .rv-state')).toHaveText('Approved');
  await page.locator('[data-rv-strip]').getByRole('button', { name: 'Publish…' }).click();
  const dlg = page.getByRole('dialog', { name: /Publish Sample flyer: Review demo/ });
  await expect(dlg).toContainText(/still open or in progress/);
  // Cancel closes it without publishing.
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await expect(dlg).toHaveCount(0);
  await page.locator('[data-rv-strip]').getByRole('button', { name: 'Publish…' }).click();
  const go = dlg.getByRole('button', { name: 'Publish', exact: true });
  await expect(go).toBeDisabled();
  await dlg.getByLabel(/Publish anyway/).check();
  await go.click();
  await expect(page.locator('[data-rv-strip]')).toContainText(/Published by Lee L\. on/);
  await expect(page.locator('[data-rv-strip]')).toContainText('Feedback is closed; the comments stay as history.');
  await expect(page.locator('[data-rv-notice]')).toBeHidden(); // said once, in the strip; the asset stays clear
  await expect(page.getByRole('button', { name: 'Comment (C)' })).toBeDisabled();
  await openFromCard(page, ids.headline);
  await expect(panel(page)).toContainText('Read-only: this asset was published');
  await expect(panel(page).getByLabel('Reply', { exact: true })).toHaveCount(0);
  await shot(page, '10-published-read-only', viewer(page));
  await page.locator('[data-rv-strip]').getByRole('button', { name: 'Reopen review…' }).click();
  await page.getByRole('dialog', { name: 'Start a new review round?' }).getByRole('button', { name: 'Reopen review' }).click();
  await expect(page.locator('[data-rv-strip] .rv-state')).toHaveText('In review');
  await expect(page.getByRole('button', { name: 'Comment (C)' })).toBeEnabled();
  expect(page.errors).toEqual([]);
  await page.context().close();
});

test('the second demo is in Changes requested', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await page.goto('/a/smprevdemob');
  await expect(page.locator('[data-rv-strip]')).toContainText('Changes requested');
  await expect(page.locator('[data-mk], [data-stack]').first()).toBeVisible();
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
