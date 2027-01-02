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
  expect(sent[0].text).toMatch(/Email settings: https:\/\/staging-assets\.overyondrdev\.com\/me#email/);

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

test('Email settings: three choices (asks never off), roundup fields only when a roundup is picked, kept after a reload', async ({ browser }) => {
  const page = await pageAs(browser, P.contributor, { viewport: { width: 375, height: 800 } });
  // The picture at the foot of the sidebar opens the profile, with Email settings in place.
  await page.goto('/');
  await page.waitForLoadState('networkidle'); // the library has finished loading (it settles its address, ?v=…)
  const menu = page.locator('.y-mbar-menu'); // at 375 px the sidebar is the phone drawer
  if (await menu.isVisible()) await menu.click();
  const me = page.locator('.y-sb-me');
  await expect(me).toHaveAttribute('href', '/me');
  await me.dispatchEvent('click'); // staging's ribbon sits over the foot of the phone drawer, so no pointer click
  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Email settings' })).toBeVisible();
  const asks = page.getByLabel('Asked to act');
  await expect(asks).toHaveValue('now');
  await expect(asks.locator('option')).toHaveText(['Email right away', 'Email twice a day (9:00 and 14:00 Eastern, working days)']);
  await expect(page.getByText(/Never off/)).toBeVisible();
  await expect(page.getByRole('link', { name: "Open the review's Email settings" })).toHaveAttribute('href', 'https://staging-feedback.overyondrdev.com/email');
  const updates = page.getByLabel('Everything else');
  await expect(updates).toHaveValue('off');
  await expect(page.getByLabel('Time', { exact: true })).toBeHidden();
  await updates.selectOption('weekly');
  await expect(page.getByLabel('Day', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Only on working days')).toBeHidden();
  await page.getByLabel('Day', { exact: true }).selectOption('3');
  await page.getByLabel('Time', { exact: true }).selectOption('11:00');
  await asks.selectOption('twice');
  await page.getByRole('button', { name: 'Save email settings' }).click();
  await expect(page.getByText(/Saved\. Asks: twice a day\. Everything else: weekly, Wednesdays at 11:00\./)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Everything else')).toHaveValue('weekly');
  await expect(page.getByLabel('Day', { exact: true })).toHaveValue('3');
  await expect(page.getByLabel('Asked to act')).toHaveValue('twice');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // back to the defaults, by keyboard
  await page.getByLabel('Asked to act').selectOption('now');
  await page.getByLabel('Everything else').selectOption('off');
  await page.getByRole('button', { name: 'Save email settings' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Everything else: Notifications only\./)).toBeVisible();
  // The old address (and #email from emails) opens the profile's Email settings.
  await page.goto('/email-settings');
  await expect(page).toHaveURL(/\/me#email$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Email settings' })).toBeVisible();
  await page.context().close();
});

test('one-click unsubscribe: no sign-in, a bad token is refused, GET only opens Email settings', async () => {
  const anon = await api();
  const bad = await anon.post('/email/unsubscribe?t=bm9ib2R5.summary.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', { data: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  expect(bad.status()).toBe(400);
  const get = await anon.get('/email/unsubscribe?t=x', { maxRedirects: 0 });
  expect(get.status()).toBe(302);
  expect(get.headers().location).toBe('/me#email');
  await anon.dispose();
});
