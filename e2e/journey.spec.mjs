// The main journeys, through the real UI, one person at a time:
// viewer searches and downloads a photo in a custom size → contributor uploads a photo and submits it for review →
// Brand admin approves it (the ask emailed to Brand admins, "published" in the uploader's Notifications only) → viewers can see it → expired rights hide an asset, and the daily job
// warns before → "Can't find it?" request and its answer → the owner switches "Require review before publishing" on.
import { expect, test } from '@playwright/test';
import { gradientPng } from '../scripts/seed-staging.mjs';
import { CSRF, outbox, outboxWhen, P, pageAs, req, runDaily } from './helpers.mjs';

test.describe.configure({ mode: 'serial' });

const UPLOAD = `e2e-upload-${Date.now()}.png`;
let uploadedId = '';
const catalog = async (page) => (await (await req(page).get('/api/catalog')).json()).assets;

test('viewer searches, opens a photo and downloads it in a custom size', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  await page.goto('/');
  // Home: the header's search filters Browse assets below (as you type; Search scrolls to the results)
  const browse = page.locator('[data-home-browse]');
  await page.getByRole('combobox', { name: 'Search the library' }).fill('lichen field');
  await expect(page).toHaveURL(/[?&]q=lichen/);
  await page.locator('[data-hero-form]').getByRole('button', { name: 'Search', exact: true }).click();
  await browse.getByRole('link', { name: /Sample photo: Lichen field/ }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sample photo: Lichen field' })).toBeVisible();
  const panel = page.locator('[data-dl]');
  // What's it for? first (owner, 31 Dec 2026): nothing downloads until you say; then the details are under Change the file.
  await expect(panel.locator('[data-download]')).toBeDisabled();
  await panel.getByRole('radio', { name: /^Website/ }).click();
  await panel.getByText('Change the file').click();
  await expect(panel.getByRole('radio', { name: 'JPG' })).toHaveAttribute('aria-checked', 'true'); // the right file for a website
  await panel.getByRole('radio', { name: /Custom size/ }).click();
  await panel.getByLabel('Width (px)').fill('800');
  await panel.getByRole('radio', { name: 'JPG' }).click();
  await expect(panel.getByLabel('Height (px)')).toHaveValue('500'); // proportions kept (1600 × 1000)
  const [download] = await Promise.all([page.waitForEvent('download'), panel.locator('[data-download]').click()]);
  expect(download.suggestedFilename()).toMatch(/^sample-photo-lichen-field-800x500\.jpg$/);
  await expect(page.getByText(/Downloaded\. It's in My downloads too\./)).toBeVisible();
  const mine = await (await req(page).get('/api/downloads/mine')).json();
  expect(mine.downloads[0]).toMatchObject({ kind: 'custom', format: 'jpeg', width: 800, height: 500 });
  await page.context().close();
});

test('contributor uploads a photo and submits it for review; viewers can’t see it; Brand admins are emailed', async ({ browser }) => {
  const page = await pageAs(browser, P.contributor);
  await page.goto('/upload');
  await page.locator('input[data-pick]').setInputFiles({ name: UPLOAD, mimeType: 'image/png', buffer: gradientPng(900, 600, [40, 90, 30], [230, 240, 200]) });
  const start = page.getByRole('button', { name: 'Upload 1 file' });
  await expect(start).toBeEnabled();
  await start.click();
  await expect(page.getByText('1 asset uploaded.')).toBeVisible({ timeout: 60_000 });
  const mine = (await (await req(page).get('/api/catalog?scope=manage')).json()).assets;
  const up = mine.find((a) => a.status === 'draft' && a.mine);
  expect(up, 'the upload is a draft of mine').toBeTruthy();
  uploadedId = up.id;
  await page.goto(`/a/${uploadedId}`);
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page.getByText('Submitted for review.')).toBeVisible();
  const sent = await outboxWhen(page, (m) => m.kind === 'submitted', 2);
  expect(sent.map((m) => m.to_email)).toEqual(expect.arrayContaining([P.admin, P.owner]));
  expect(sent[0].reply_to).toBe(P.contributor);
  await page.context().close();

  const viewer = await pageAs(browser, P.viewer);
  expect((await catalog(viewer)).some((a) => a.id === uploadedId)).toBeFalsy();
  expect((await req(viewer).get(`/api/assets/${uploadedId}`)).status()).toBe(404);
  expect((await req(viewer).get(`/files/a/${uploadedId}/original`)).status()).toBe(404);
  await viewer.context().close();
});

test('Brand admin approves it from Review & manage; the uploader is told in Notifications (not emailed); viewers see it', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  await page.goto('/manage');
  await expect(page.getByRole('heading', { name: 'Review & manage' })).toBeVisible();
  const row = page.locator(`tr[data-row="${uploadedId}"]`);
  await expect(row).toBeVisible();
  await row.locator(`input[data-sel="${uploadedId}"]`).check();
  await page.getByRole('button', { name: 'Approve & publish' }).click();
  await expect(page.getByText(/Published 1 asset\./)).toBeVisible();
  // The email rule (handbook 06): "published" asks nothing of the uploader, so it is the bell only.
  expect((await outbox(page)).filter((m) => m.kind === 'approved')).toEqual([]);
  await page.context().close();
  const uploader = await pageAs(browser, P.contributor);
  await uploader.goto('/notifications');
  await expect(uploader.getByRole('heading', { level: 1, name: 'Notifications' })).toBeVisible();
  await expect(uploader.getByRole('link', { name: /is published/ }).first()).toBeVisible();
  await uploader.context().close();

  const viewer = await pageAs(browser, P.viewer);
  expect((await catalog(viewer)).some((a) => a.id === uploadedId)).toBeTruthy();
  await viewer.goto(`/a/${uploadedId}`);
  await expect(viewer.locator('[data-dl]')).toBeVisible();
  await viewer.context().close();
});

test('rights: the daily job warns before they end; once they have ended the asset is hidden from viewers', async ({ browser }) => {
  const admin = await pageAs(browser, P.admin);
  const daily = await runDaily(admin);
  expect(daily.expiring.assets).toBe(1); // "Sample photo: Rights end soon" (7 days)
  const warned = (await outbox(admin)).filter((m) => m.kind === 'expiring');
  expect(warned.map((m) => m.to_email)).toEqual(expect.arrayContaining([P.contributor, P.admin, P.owner]));
  expect(warned[0].subject).toMatch(/^Renew or archive by \d{4}-\d{2}-\d{2}: Sample photo: Rights end soon$/);
  // Published assets are managed by Brand admins and owners (Manage asset): both can change the rights.
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  expect((await req(admin).patch(`/api/assets/${uploadedId}`, { rights_expires: yesterday })).status()).toBe(200);
  await admin.context().close();
  const owner = await pageAs(browser, P.owner);
  expect((await req(owner).patch(`/api/assets/${uploadedId}`, { rights_expires: yesterday })).status()).toBe(200);
  expect((await (await req(owner).get(`/api/assets/${uploadedId}`)).json()).asset.expired).toBe(true);
  await owner.context().close();

  const viewer = await pageAs(browser, P.viewer);
  expect((await catalog(viewer)).some((a) => a.id === uploadedId)).toBeFalsy();
  expect((await req(viewer).get(`/api/assets/${uploadedId}`)).status()).toBe(404);
  await viewer.context().close();
});

test('“Can’t find it?”: a viewer asks, Brand admins are emailed (an ask), the answer reaches the viewer in Notifications', async ({ browser }) => {
  const viewer = await pageAs(browser, P.viewer);
  await viewer.goto('/');
  await viewer.getByRole('button', { name: 'Can\'t find it?' }).first().click();
  const dlg = viewer.getByRole('dialog', { name: 'Request an asset' });
  await expect(dlg.getByRole('link', { name: /Create a marketing request/ })).toHaveAttribute('href', /^https:\/\/staging-requests\.overyondrdev\.com\/new$/);
  await dlg.getByLabel('What do you need?').fill('Yondr logo with a school crest');
  await dlg.getByLabel('Type').selectOption('logo');
  await dlg.getByRole('button', { name: 'Send request' }).click();
  await expect(viewer.getByText(/Request sent to the brand team\./)).toBeVisible();
  await viewer.goto('/requests');
  const card = viewer.locator('[data-rid]').first();
  await expect(card.getByRole('heading', { name: 'Yondr logo with a school crest' })).toBeVisible();
  await expect(card.getByRole('link', { name: /Create a marketing request/ })).toHaveAttribute('href', /\/new\/brand_assets\?title=Yondr%20logo%20with%20a%20school%20crest$/);
  const asked = await outboxWhen(viewer, (m) => m.kind === 'request_new', 2);
  expect(asked.map((m) => m.to_email)).toEqual(expect.arrayContaining([P.admin, P.owner]));
  const rid = await card.getAttribute('data-rid');

  const admin = await pageAs(browser, P.admin);
  await admin.goto('/requests?all=1');
  const form = admin.locator(`form[data-answer="${rid}"]`);
  await form.getByLabel('Status').selectOption('done');
  await form.getByLabel('Marketing request ref').fill('MR-1042');
  await form.getByLabel('Reply').fill('Made it: search for “crest lockup”.');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(admin.getByText('Saved.')).toBeVisible();
  await admin.context().close();

  expect((await outbox(viewer)).filter((m) => m.kind === 'request_answer')).toEqual([]); // the bell only
  await viewer.goto('/notifications');
  await expect(viewer.getByText(/Made it: search for “crest lockup”\./)).toBeVisible();
  await viewer.goto('/requests');
  await expect(card.getByText(/Brand team:.*crest lockup/)).toBeVisible();
  await expect(card.getByRole('link', { name: /MR-1042/ })).toBeVisible();
  await viewer.context().close();
});

test('owner switches “Require review before publishing” on: Brand admins can only publish what is In review', async ({ browser }) => {
  const owner = await pageAs(browser, P.owner);
  await owner.goto('/settings');
  const box = owner.getByLabel('Require review before publishing');
  await expect(box).not.toBeChecked();
  await box.check();
  await owner.getByRole('button', { name: 'Save settings' }).click();
  await expect(owner.getByText('Settings saved.')).toBeVisible();
  await expect(owner.getByLabel('Require review before publishing')).toBeChecked();

  const admin = await pageAs(browser, P.admin);
  // An upload through the API (as the upload page does): start, send the bytes, then create the asset as "published".
  const bytes = gradientPng(300, 200, [10, 10, 10], [200, 200, 200]);
  const up = await (await req(admin).post('/api/uploads', { name: 'admin-draft.png', type: 'image/png', size: bytes.length })).json();
  expect((await admin.context().request.put(`/api/uploads/${up.id}`, { data: bytes, headers: { ...CSRF, 'content-type': 'image/png' } })).status()).toBe(200);
  const created = await req(admin).post('/api/assets', { type: 'photo', title: 'Admin draft', original: up.id, width: 300, height: 200, status: 'published' });
  expect(created.status()).toBe(201);
  const { id, status } = await created.json();
  expect(status).toBe('review'); // not straight to Published
  expect((await req(admin).post(`/api/assets/${id}/status`, { action: 'return' })).status()).toBe(200);
  await admin.goto(`/a/${id}`);
  await expect(admin.getByRole('button', { name: 'Submit for review' })).toBeVisible();
  await expect(admin.getByRole('button', { name: 'Approve & publish' })).toHaveCount(0);
  const refused = await req(admin).post(`/api/assets/${id}/status`, { action: 'approve' });
  expect(refused.status()).toBe(400);
  await admin.goto('/upload');
  await expect(admin.locator('#im-status option[value="published"]')).toHaveCount(0);
  await admin.context().close();

  // Back to the default (off), so later runs and people trying staging start from the live behaviour.
  await owner.reload();
  await owner.getByLabel('Require review before publishing').uncheck();
  await owner.getByRole('button', { name: 'Save settings' }).click();
  await expect(owner.getByText('Settings saved.')).toBeVisible();
  await owner.context().close();
});
