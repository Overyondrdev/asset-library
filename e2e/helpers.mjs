// Shared by the end-to-end tests. Test people come from src/test-people.js (fictional; staging only).
import { expect, request as pwRequest } from '@playwright/test';
import { TEST_PEOPLE } from '../src/test-people.js';

export const BASE = (process.env.STAGING_URL || 'https://staging-assets.overyondrdev.com').replace(/\/+$/, '');
// Never run against the live library: these tests empty the database they run against.
if (!/^https:\/\/staging-[\w-]+\.overyondrdev\.com$/.test(BASE)) throw new Error(`e2e: ${BASE} is not a staging host`);
export const KEY = process.env.STAGING_TEST_SESSION_KEY || '';
if (!KEY) throw new Error('e2e: set STAGING_TEST_SESSION_KEY (a staging CI key; README "Staging")');
export const LIVE = 'https://assets.overyondrdev.com';

export const P = Object.fromEntries(Object.entries(TEST_PEOPLE).map(([k, p]) => [k, p.email]));
export const proxy = process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {};
// The library's API needs this header (and its own Origin) on every change.
export const CSRF = { 'x-yondr-assets': '1', origin: BASE };

/** An API client outside any browser (setup, signed-out checks). */
export const api = () => pwRequest.newContext({ baseURL: BASE, ...proxy });

/** Sign a browser context in as a test person (sets the staging-only test session cookie). */
export async function signInAs(context, email) {
  await context.clearCookies();
  const res = await context.request.post('/__staging/test-login', { headers: { 'x-staging-key': KEY }, data: { as: email } });
  expect(res.status(), `test sign-in as ${email}`).toBe(200);
}

/**
 * A new page signed in as this person. `vertical`: the vertical already chosen in this browser ('all' by default, so
 * the home page skips the first-visit picker); null = a first visit (the picker shows). `tour`: true lets the first-visit
 * tour show (off otherwise).
 */
export async function pageAs(browser, email, { vertical = 'all', viewport = { width: 1280, height: 900 }, tour = false, ...opts } = {}) {
  // Contexts made by hand don't get the config's `use` options, so pass them here.
  const context = await browser.newContext({ baseURL: BASE, viewport, acceptDownloads: true, ...proxy, ...opts });
  // The first-visit tour (yondr-tour.js) stays away unless the test is about it (e2e/tour.spec.mjs).
  if (!tour) await context.addInitScript(() => { try { localStorage.setItem('yondr-tour.off', '1'); } catch { /* ignore */ } });
  if (vertical) await context.addInitScript((v) => { try { if (!localStorage.getItem('vertical')) localStorage.setItem('vertical', v); } catch { /* ignore */ } }, vertical);
  await signInAs(context, email);
  const page = await context.newPage();
  return page;
}

/** GET/POST/PATCH through the page's context (its cookies), with the CSRF header on changes. */
export const req = (page) => {
  const r = page.context().request;
  return {
    get: (path) => r.get(path),
    post: (path, data) => r.post(path, { data, headers: CSRF }),
    patch: (path, data) => r.patch(path, { data, headers: CSRF }),
  };
};

/**
 * The layout check's options for the page as it is now: asset pages hide the feedback tab (the asset review has its
 * own tools; README "Asset review"), so there is no tab strip to keep free there.
 */
export async function layoutOpts(page) {
  const hidden = await page.evaluate(() => document.documentElement.classList.contains('no-fb-tab'));
  return hidden ? { tabStrip: { wide: 0, narrow: 0 } } : undefined;
}

/** The staging Outbox (emails the library would have sent), newest first. */
export async function outbox(page) {
  const res = await page.context().request.get('/__staging/outbox.json');
  expect(res.status()).toBe(200);
  return (await res.json()).items;
}

/** The Outbox's emails matching `pred`, once there are at least `n` (emails go out in the background, just after the
 * response, so a test waits for them instead of reading the Outbox at once). */
export async function outboxWhen(page, pred, n = 1) {
  let found = [];
  await expect.poll(async () => { found = (await outbox(page)).filter(pred); return found.length; }, { timeout: 15_000 }).toBeGreaterThanOrEqual(n);
  return found;
}

/** POST /__staging/run-daily with the CI key (the daily rights-expiry reminders). */
export async function runDaily(page) {
  const res = await page.context().request.post('/__staging/run-daily', { headers: { 'x-staging-key': KEY } });
  expect(res.status()).toBe(200);
  return res.json();
}
