// Who can see and do what. The Worker enforces every rule; the UI only hides. Each check looks at the API (and the UI
// where there is one). Uses the sample library from global-setup (scripts/seed-staging.mjs).
import { expect, test } from '@playwright/test';
import { api, LIVE, P, pageAs, req } from './helpers.mjs';

const IN_REVIEW = 'smpreview'; // Colin's sample photo, In review
const PUBLISHED = 'smpfield';

test('viewers see published assets (and drafts open for feedback) only, and can’t change anything or open management pages', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  const r = req(page);
  const cat = (await (await r.get('/api/catalog')).json()).assets;
  expect(cat.length).toBeGreaterThan(5);
  expect(cat.every((a) => a.status === 'published' || (a.status === 'draft' && a.feedback_open))).toBeTruthy();
  expect(cat.some((a) => a.id === IN_REVIEW)).toBeFalsy();
  expect((await r.get(`/api/assets/${IN_REVIEW}`)).status()).toBe(404);
  expect((await r.get(`/files/a/${IN_REVIEW}/original`)).status()).toBe(404);
  expect((await r.get(`/files/a/${PUBLISHED}/original`)).status()).toBe(200);
  // Their "To review" list (assets they asked for, in review; owner, 31 Dec 2026): nothing else, and here nothing.
  const toReview = await r.get('/api/catalog?scope=manage');
  expect(toReview.status()).toBe(200);
  expect((await toReview.json()).assets).toEqual([]);
  expect((await r.post('/api/uploads', { name: 'x.jpg', type: 'image/jpeg', size: 10 })).status()).toBe(403);
  expect((await r.post('/api/assets', { type: 'photo', title: 'Nope' })).status()).toBe(403);
  expect((await r.patch(`/api/assets/${PUBLISHED}`, { title: 'Nope' })).status()).toBe(403);
  expect((await r.post(`/api/assets/${PUBLISHED}/status`, { action: 'archive' })).status()).toBe(403);
  expect((await r.get('/api/people')).status()).toBe(403);
  expect((await r.get('/api/insights')).status()).toBe(403);
  expect((await r.get('/api/settings')).status()).toBe(403);
  expect((await r.patch('/api/settings', { key: 'require_review', value: 1 })).status()).toBe(403);
  expect((await r.get('/api/requests?scope=all')).status()).toBe(200); // only their own, below
  const mine = (await (await r.get('/api/requests?scope=all')).json()).requests;
  expect(mine.every((x) => x.email === P.viewer)).toBeTruthy();
  await page.goto('/manage');
  await expect(page.getByRole('heading', { name: 'Nothing to review' })).toBeVisible(); // only assets they asked for, in review
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Upload/ })).toHaveCount(0);
  await page.context().close();
});

test('contributors edit only their own drafts; they can’t publish, manage people or change settings', async ({ browser }) => {
  const page = await pageAs(browser, P.contributor);
  const r = req(page);
  // Colin's own sample in review: visible to him, but he can't approve it
  expect((await r.get(`/api/assets/${IN_REVIEW}`)).status()).toBe(200);
  expect((await r.post(`/api/assets/${IN_REVIEW}/status`, { action: 'approve' })).status()).toBe(403);
  expect((await r.patch(`/api/assets/${PUBLISHED}`, { title: 'Nope' })).status()).toBe(403); // published: Brand admins and owners
  expect((await r.get('/api/people')).status()).toBe(403);
  expect((await r.get('/api/insights')).status()).toBe(403);
  expect((await r.patch('/api/settings', { key: 'require_review', value: 1 })).status()).toBe(403);
  expect((await r.patch('/api/requests/1', { status: 'done' })).status()).toBe(403);
  await page.context().close();
});

test('Brand admins manage assets, but can’t change settings, brand guidelines or admin access (owners only)', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  const r = req(page);
  expect((await r.get(`/api/manage/assets/${PUBLISHED}`)).status()).toBe(200);
  expect((await r.post(`/api/assets/${PUBLISHED}/status`, { action: 'nope' })).status()).toBe(400);
  expect((await r.post('/api/people', { email: P.viewer, role: 'admin' })).status()).toBe(403);
  expect((await r.post('/api/guidelines', { scope: 'type', scope_key: 'deck', title: 'Nope' })).status()).toBe(403);
  expect((await r.get('/api/settings')).status()).toBe(200);
  expect((await r.patch('/api/settings', { key: 'require_review', value: 1 })).status()).toBe(403);
  expect((await r.post('/api/people', { email: P.viewer, role: 'owner' })).status()).toBe(403);
  await page.goto('/settings');
  await expect(page.getByLabel('Require review before publishing')).toBeDisabled();
  await page.context().close();
});

test('signed out: pages go to the Yondr sign-in, the API answers 401, staging tools need a key', async () => {
  const anon = await api();
  const page = await anon.get('/', { maxRedirects: 0 });
  expect(page.status()).toBe(302);
  expect(page.headers().location).toMatch(/^https:\/\/auth\.overyondrdev\.com\/login\?return=/);
  expect((await anon.get(`/files/a/${PUBLISHED}/original`, { maxRedirects: 0 })).status()).toBe(302);
  expect((await anon.get('/api/me')).status()).toBe(401);
  expect((await anon.get('/api/catalog')).status()).toBe(401);
  expect((await anon.post('/__staging/reset')).status()).toBe(403);
  expect((await anon.post('/__staging/fixture')).status()).toBe(403);
  expect((await anon.post('/__staging/run-daily')).status()).toBe(403);
  expect((await anon.post('/__staging/test-login', { data: { as: P.admin } })).status()).toBe(403);
  expect((await anon.get('/__staging/outbox.json')).status()).toBe(401);
  await anon.dispose();
});

test('a staging test sign-in is refused by the live library', async ({ browser }) => {
  const context = (await pageAs(browser, P.owner)).context();
  const cookie = (await context.cookies()).find((c) => c.name === 'yondr_test_session');
  expect(cookie, 'test session cookie').toBeTruthy();
  const live = await api();
  for (const name of ['yondr_test_session', 'yondr_session']) {
    const res = await live.get(`${LIVE}/api/me`, { headers: { cookie: `${name}=${cookie.value}` } });
    expect(res.status(), `live library with the test token as ${name}`).toBe(401);
  }
  expect([401, 403, 404]).toContain((await live.post(`${LIVE}/__staging/test-login`, { data: { as: P.owner } })).status());
  await live.dispose();
  await context.close();
});
