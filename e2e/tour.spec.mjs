// The Asset Library tour (yondr-tour.js; handbook 13 "Tours"), against staging with fresh test people (global-setup
// resets staging, which empties tour_progress): the first visit shows it once and walks the real UI (it opens an asset
// page and comes back); Skip counts as seen; "Tour" replays it; a new step after a version bump comes back once as a
// mini tour; role steps (contributor: Upload; Brand admin: Manage); the phone bottom card. TOUR_SHOTS=dir saves 2x
// screenshots of the first step, a middle step, the phone card and the highlight.
import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { P, pageAs, req } from './helpers.mjs';

test.describe.configure({ mode: 'serial' });
const SHOTS = process.env.TOUR_SHOTS;
async function shot(page, name, el) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(300);
  if (el) await el.screenshot({ path: join(SHOTS, `${name}.png`) });
  else await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}
const card = (page) => page.locator('.yt-card');
const title = (page) => page.locator('.yt-title');
// The next release, simulated: tourVersion + 1 with one new minor step.
const BUMP = () => {
  let real;
  Object.defineProperty(window, 'YondrTour', {
    configurable: true,
    get() { return real; },
    set(v) {
      const create = v.create;
      real = { ...v, create: (cfg) => create({ ...cfg, version: cfg.version + 1,
        steps: [...cfg.steps, { id: 'e2e-new', target: '.y-sb-search', title: 'Something new', body: 'A new feature, shown once to people who saw the tour.', since: cfg.version + 1, major: false }] }) };
    },
  });
};
const progress = async (page) => (await (await req(page).get('/api/tour?tour=assets')).json());

test('first visit: the full tour shows once, walks the real UI and comes back; not again after a reload', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer, { tour: true, deviceScaleFactor: SHOTS ? 2 : 1 });
  await page.goto('/');
  await expect(card(page)).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Find any asset' })).toBeVisible();
  await expect(page.locator('.yt-count')).toHaveText('1 of 5'); // a viewer: no Upload or Manage step
  await expect(page.locator('[data-yt-next]')).toBeFocused();
  await expect(page.locator('.yt-ring')).toBeVisible();
  await shot(page, 'assets-step1-1280');
  // The spotlight: a 2 px Dark Green outline, never Lichen.
  const ring = await page.locator('.yt-ring').evaluate((e) => getComputedStyle(e).boxShadow);
  expect(ring).toContain('rgb(28, 48, 11)');
  expect(ring).not.toMatch(/218, 255, 107/);
  await shot(page, 'assets-highlight', page.locator('.y-sb-search'));
  await page.locator('[data-yt-next]').click();
  await expect(title(page)).toHaveText('Download the right file');
  await expect(page).toHaveURL(/\/a\//); // it opened an asset page
  await expect(page.locator('[data-dl]')).toBeVisible();
  await shot(page, 'assets-step2-1280');
  await page.keyboard.press('ArrowRight');
  await expect(title(page)).toHaveText('Comment on the spot');
  await page.keyboard.press('ArrowLeft');
  await expect(title(page)).toHaveText('Download the right file');
  await page.keyboard.press('ArrowRight');
  // Wait for the step to settle: a click while the tour is still moving to it is ignored (a flaky run, 2 Jan 2027).
  await expect(title(page)).toHaveText('Comment on the spot');
  await page.locator('[data-yt-next]').click();
  await expect(title(page)).toHaveText('Comments and conversation');
  await page.locator('[data-yt-next]').click();
  await expect(title(page)).toHaveText('Keep your favourites');
  await card(page).getByRole('button', { name: 'Done', exact: true }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/\/a\//); // back where it started
  // Saved in the background (the tour never waits for the network).
  await expect.poll(async () => (await progress(page)).completed_at, { timeout: 10_000 }).toBeTruthy();
  await expect.poll(async () => (await progress(page)).seen_version, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(card(page)).toHaveCount(0);
  await page.context().close();
});

test('Skip counts as seen; "Tour" replays the full tour; a contributor gets the Upload step', async ({ browser }) => {
  const page = await pageAs(browser, P.contributor, { tour: true });
  await page.goto('/');
  await expect(card(page)).toBeVisible();
  await expect(page.locator('.yt-count')).toHaveText('1 of 6');
  await card(page).getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(card(page)).toHaveCount(0);
  await expect.poll(async () => (await progress(page)).seen_version, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(card(page)).toHaveCount(0);
  await page.locator('[data-y-id="tour"]').click();
  await expect(page.getByRole('dialog', { name: 'Find any asset' })).toBeVisible();
  // The tour ignores keys while a step is still opening its page (yondr-tour.js `busy`), so wait for each step to
  // show before the next press: fixed 400 ms gaps dropped a press whenever staging was slow (17 Dec 2026).
  for (let k = 2; k <= 6; k++) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.yt-count')).toHaveText(`${k} of 6`, { timeout: 15_000 });
  }
  await expect(title(page)).toHaveText('Add new assets');
  await expect(card(page).getByRole('button', { name: 'Done', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await page.context().close();
});

test('a new step after a version bump comes back once, as a mini tour of that step only', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer, { tour: true });
  await page.context().addInitScript(BUMP);
  await page.goto('/');
  await expect(page.getByRole('dialog', { name: 'Something new' })).toBeVisible();
  await expect(page.locator('.yt-count')).toHaveText('New · 1 of 1');
  await card(page).getByRole('button', { name: 'Got it', exact: true }).click();
  await expect(card(page)).toHaveCount(0);
  // The bump adds one to the portal's tour version (TOUR_VERSION in public/app.js, 2 since 23 Dec 2026).
  await expect.poll(async () => (await progress(page)).seen_version, { timeout: 10_000 }).toBe(3);
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(card(page)).toHaveCount(0);
  // The full tour (Tour) leaves the minor step out.
  await page.locator('[data-y-id="tour"]').click();
  await expect(page.locator('.yt-count')).toHaveText('1 of 5');
  await page.keyboard.press('Escape');
  await page.context().close();
});

test('Brand admin: the Manage step; owner on a phone: a bottom card', async ({ browser }) => {
  const admin = await pageAs(browser, P.admin, { tour: true });
  await admin.goto('/');
  await expect(card(admin)).toBeVisible();
  await expect(admin.locator('.yt-count')).toHaveText('1 of 6');
  for (let k = 2; k <= 6; k++) { // wait for each step before the next key (see the contributor test above)
    await admin.keyboard.press('ArrowRight');
    await expect(admin.locator('.yt-count')).toHaveText(`${k} of 6`, { timeout: 15_000 });
  }
  await expect(title(admin)).toHaveText('Approve uploads');
  await admin.keyboard.press('Escape');
  await admin.context().close();

  const phone = await pageAs(browser, P.owner, { tour: true, viewport: { width: 375, height: 812 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await phone.goto('/');
  await expect(card(phone)).toBeVisible();
  const box = await card(phone).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(8);
  expect(box.x + box.width).toBeLessThanOrEqual(375 - 8);
  expect(box.y + box.height).toBeGreaterThan(812 - 60); // a bottom card
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await shot(phone, 'assets-phone-375');
  await phone.locator('[data-yt-next]').click();
  await expect(title(phone)).toHaveText('Download the right file');
  await shot(phone, 'assets-phone-375-step2');
  await card(phone).getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(card(phone)).toHaveCount(0);
  await phone.context().close();
});
