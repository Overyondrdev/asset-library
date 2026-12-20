// The email rule (handbook 06 "Emails to people"), through the real UI on staging: an ask (a "Can't find it?" request)
// is emailed to Brand admins (the Outbox) and waits under "Waiting for you" with the bell's count; Email settings shows
// asks locked and the daily summary off by default, and keeps a chosen time; the one-click link refuses a bad token
// without a sign-in, and a GET only opens Email settings.
import { expect, test } from '@playwright/test';
import { api, outbox, outboxWhen, P, pageAs, req } from './helpers.mjs';

test.describe.configure({ mode: 'serial' });

test('an ask: emailed to Brand admins, counted in the sidebar, listed under Waiting for you until it is answered', async ({ browser }) => {
  const viewer = await pageAs(browser, P.viewer);
  const what = `E2E email rule ${Date.now()}`;
  expect((await req(viewer).post('/api/requests', { what })).status()).toBe(201);
  const sent = await outboxWhen(viewer, (m) => m.kind === 'request_new' && m.subject === `Answer request: ${what}`, 2);
  expect(sent.map((m) => m.to_email)).toEqual(expect.arrayContaining([P.admin, P.owner]));
  expect(sent[0].text).toMatch(/You're getting this because/);
  expect(sent[0].text).toMatch(/Email settings: https:\/\/staging-assets\.overyondrdev\.com\/email-settings/);

  const admin = await pageAs(browser, P.admin);
  await admin.goto('/notifications');
  await expect(admin.getByRole('heading', { level: 1, name: 'Notifications' })).toBeVisible();
  const waiting = admin.locator('section[aria-labelledby="wf-h"]');
  await expect(waiting.getByRole('link', { name: new RegExp(`Answer an asset request: ${what}`) })).toBeVisible();
  await expect(admin.locator('[data-y-id="notifications"]').first()).toBeVisible();
  await admin.getByRole('button', { name: 'Mark all read' }).click();
  await expect(admin.getByRole('button', { name: 'Mark all read' })).toHaveCount(0);
  const rid = (await (await req(admin).get('/api/requests?scope=all')).json()).requests.find((r) => r.what === what).id;
  expect((await req(admin).patch(`/api/requests/${rid}`, { status: 'done', response: 'Found it.' })).status()).toBe(200);
  await admin.reload();
  await expect(waiting.getByText(what)).toHaveCount(0); // answered: no longer waiting
  await admin.context().close();
  // The answer: the viewer's bell, no email.
  expect((await outbox(viewer)).filter((m) => m.kind === 'request_answer')).toEqual([]);
  await viewer.goto('/notifications');
  await expect(viewer.getByRole('link', { name: new RegExp(`Your request “${what}” is done`) })).toBeVisible();
  await viewer.context().close();
});

test('Email settings: asks always on (locked), mentions are the review\'s, the daily summary off by default and kept', async ({ browser }) => {
  const page = await pageAs(browser, P.contributor, { viewport: { width: 375, height: 800 } });
  await page.goto('/email-settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Email settings' })).toBeVisible();
  const asks = page.getByRole('checkbox', { name: 'Always on' });
  await expect(asks).toBeChecked();
  await expect(asks).toBeDisabled();
  await expect(page.getByText(/without them work would stall/)).toBeVisible();
  await expect(page.getByText(/emailed by the review/)).toBeVisible();
  const summary = page.getByLabel('Daily summary');
  await expect(summary).toHaveValue('');
  await summary.selectOption('09:00');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Daily summary at 09:00 Eastern, on working days.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Daily summary')).toHaveValue('09:00');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByLabel('Daily summary').selectOption('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Daily summary off.')).toBeVisible();
  await page.context().close();
});

test('one-click unsubscribe: no sign-in, a bad token is refused, GET only opens Email settings', async () => {
  const anon = await api();
  const bad = await anon.post('/email/unsubscribe?t=bm9ib2R5.summary.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', { data: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  expect(bad.status()).toBe(400);
  const get = await anon.get('/email/unsubscribe?t=x', { maxRedirects: 0 });
  expect(get.status()).toBe(302);
  expect(get.headers().location).toBe('/email-settings');
  await anon.dispose();
});
