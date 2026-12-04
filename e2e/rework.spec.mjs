// The asset page rework (Dec 2026), through the real UI: one download panel per asset kind, the Brand guidelines modal
// ("Coming soon" and seeded content), personal collections on the home page, Featured assets set by a Brand admin,
// owner-only management (a new version) and non-owners kept out of it. Uses the sample library from global-setup.
import { expect, test } from '@playwright/test';
import { gradientPng } from '../scripts/seed-staging.mjs';
import { P, pageAs, req } from './helpers.mjs';

test.describe.configure({ mode: 'serial' });

const PHOTO = { id: 'smpfield', title: 'Sample photo: Lichen field' };
const LOGO = { id: 'wmdarkgreen' };
const DECK = { id: 'smpdeckedu', title: 'Sample deck: School introduction' };
const FONT = { id: 'fntintertight', title: 'Inter Tight' };

test('a viewer sees one download panel with choices that suit the asset, and downloads', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  // A photo: format and size, one Download button, nothing to manage
  await page.goto(`/a/${PHOTO.id}`);
  await expect(page.getByRole('heading', { level: 1, name: PHOTO.title })).toBeVisible();
  const panel = page.locator('[data-dl]');
  await expect(page.locator('[data-dl]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Download/ }).and(page.locator('.btn.primary'))).toHaveCount(1);
  for (const gone of ['Versions', 'Manage this asset', 'Extra files', 'Other formats']) await expect(page.getByRole('heading', { name: gone })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Manage', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('radio', { name: 'JPG' })).toHaveAttribute('aria-checked', 'true');
  await expect(panel.locator('[data-summary-line]')).toHaveText('JPG · 1,600 × 1,000 px');
  const [photoDl] = await Promise.all([page.waitForEvent('download'), panel.locator('[data-download]').click()]);
  expect(photoDl.suggestedFilename()).toMatch(/^sample-photo-lichen-field-1600x1000\.jpg$/);

  // A logo: PNG, 2000 px, transparent by default; colourways; an approved alternate file as a format
  await page.goto(`/a/${LOGO.id}`);
  await expect(panel.locator('[data-summary-line]')).toHaveText(/^PNG · 2,000 × \d[\d,]* px · transparent$/);
  await expect(panel.getByRole('link', { name: 'Lichen' })).toBeVisible();
  await panel.getByRole('radio', { name: 'Social square' }).click();
  await panel.getByRole('radio', { name: 'Dark Green' }).click();
  await expect(panel.locator('[data-summary-line]')).toHaveText('PNG · 1,080 × 1,080 px · on Dark Green');
  const [logoDl] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download PNG' }).click()]);
  expect(logoDl.suggestedFilename()).toBe('yondr-wordmark-dark-green-1080x1080.png');
  await panel.getByRole('radio', { name: 'PDF (print)' }).click();
  const [pdfDl] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(pdfDl.suggestedFilename()).toBe('yondr-dark-green.pdf');

  // A deck: the file as it is
  await page.goto(`/a/${DECK.id}`);
  await expect(panel.locator('.summary')).toContainText('PDF');
  const [deckDl] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(deckDl.suggestedFilename()).toBe(`${DECK.id}.pdf`);

  // A font: family ZIP, web font, embed code
  await page.goto(`/a/${FONT.id}`);
  await expect(panel.getByRole('radio', { name: /Whole family/ })).toHaveAttribute('aria-checked', 'true');
  await panel.getByRole('radio', { name: /Web font/ }).click();
  const [woff] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download WOFF2' }).click()]);
  expect(woff.suggestedFilename()).toMatch(/^inter-tight-\d{3}\.woff2$/);
  await panel.getByRole('radio', { name: /Web embed code/ }).click();
  await expect(panel.getByRole('button', { name: 'Copy code' })).toBeVisible();
  await expect(panel.locator('pre code')).toContainText('fonts.googleapis.com');
  const mine = await (await req(page).get('/api/downloads/mine')).json();
  expect(mine.downloads.length).toBeGreaterThanOrEqual(5);
  await page.context().close();
});

test('Brand guidelines open in a modal: “Coming soon” without any, the seeded guidelines where they exist', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  await page.goto(`/a/${DECK.id}`);
  const open = page.getByRole('button', { name: 'Brand guidelines', exact: true });
  await open.click();
  const dlg = page.getByRole('dialog', { name: DECK.title });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText('Coming soon')).toBeVisible();
  await expect(dlg.getByText('Guidelines for this asset are on their way.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(open).toBeFocused();

  await page.goto(`/a/${LOGO.id}`);
  await page.getByRole('button', { name: 'Brand guidelines', exact: true }).click();
  const g = page.getByRole('dialog', { name: /Yondr wordmark/ });
  await expect(g.getByRole('heading', { name: 'Using the Yondr wordmark' })).toBeVisible();
  await expect(g.getByRole('link', { name: /Logo guidelines/ })).toHaveAttribute('href', /^https:\/\/drive\.google\.com\//);
  // focus stays inside the dialog
  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement.closest('dialog'))).toBeTruthy();
  await g.getByRole('button', { name: 'Close' }).first().click();
  await page.context().close();
});

test('add to my collection → it appears on the home page (and only for this person)', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  await page.goto('/');
  await expect(page.locator('[data-home-mine]')).toContainText('Add to my collection');
  // the three sections, in order; no Recently added / Featured collections / Browse by type
  await expect(page.locator('main section > .section-head h2')).toHaveText(['Featured assets', 'Your collections', 'Browse assets']);
  for (const gone of ['Recently added', 'Featured collections', 'Browse by type', 'Most used']) await expect(page.getByRole('heading', { name: gone })).toHaveCount(0);
  await page.goto(`/a/${PHOTO.id}`);
  await page.getByRole('button', { name: 'Add to my collection' }).click();
  const dlg = page.getByRole('dialog', { name: PHOTO.title });
  await dlg.getByLabel('New collection').fill('e2e pitch images');
  await dlg.getByRole('button', { name: 'Create and add' }).click();
  await expect(dlg.getByText('Added to your new collection e2e pitch images.')).toBeVisible();
  await expect(dlg.getByRole('checkbox', { name: /e2e pitch images/ })).toBeChecked();
  await dlg.getByRole('button', { name: 'Done' }).click();
  // the tile menu adds another one
  await page.goto('/c/logos?v=all');
  await page.getByRole('button', { name: 'More for Yondr wordmark (Lichen)' }).click();
  await page.getByRole('menuitem', { name: 'Add to my collection' }).click();
  const d2 = page.getByRole('dialog', { name: /Yondr wordmark/ });
  await d2.getByRole('checkbox', { name: /e2e pitch images/ }).check();
  await expect(d2.getByText('Added to e2e pitch images.')).toBeVisible();
  await d2.getByRole('button', { name: 'Done' }).click();
  await page.goto('/');
  const mine = page.locator('[data-home-mine]');
  await expect(mine.getByRole('link', { name: /e2e pitch images.*2 assets/ })).toBeVisible();
  await mine.getByRole('link', { name: /e2e pitch images/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'e2e pitch images' })).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(PHOTO.title) })).toBeVisible();
  const id = page.url().match(/my-collections\/([a-z0-9]+)/)[1];
  await page.context().close();

  const other = await pageAs(browser, P.contributor);
  expect((await (await req(other).get('/api/my/collections')).json()).collections.some((c) => c.id === id)).toBeFalsy();
  expect((await req(other).post(`/api/my/collections/${id}/items`, { asset_id: PHOTO.id })).status()).toBe(404);
  await other.context().close();
});

test('a Brand admin features an asset → it appears in Featured assets on everyone’s home page', async ({ browser }) => {
  const admin = await pageAs(browser, P.admin);
  await admin.goto('/manage?status=published');
  const row = admin.locator(`tr[data-row="${DECK.id}"]`);
  await row.locator(`input[data-sel="${DECK.id}"]`).check();
  await admin.getByRole('button', { name: 'Feature on home' }).click();
  await expect(admin.getByText(/Featured 1 asset on the home page\./)).toBeVisible();
  await admin.context().close();

  const viewer = await pageAs(browser, P.viewer);
  await viewer.goto('/');
  await expect(viewer.locator('main section > .section-head h2')).toHaveText(['Featured assets', 'Your collections', 'Browse assets']);
  const featured = viewer.locator('[data-home-featured]');
  await expect(featured.getByRole('link', { name: new RegExp(DECK.title) })).toBeVisible();
  // Recently added is a sort and a filter in Browse, not a home section
  const browse = viewer.locator('[data-home-browse]');
  await browse.getByLabel('Sort').selectOption('new');
  await expect(viewer).toHaveURL(/sort=new/);
  await viewer.context().close();
});

test('owner management: upload a new version in Manage asset', async ({ browser }) => {
  const owner = await pageAs(browser, P.owner);
  await owner.goto(`/a/${PHOTO.id}`);
  await owner.getByRole('link', { name: 'Manage', exact: true }).click();
  await expect(owner).toHaveURL(new RegExp(`/manage/asset/${PHOTO.id}$`));
  await expect(owner.getByRole('heading', { name: 'Versions' })).toBeVisible();
  await owner.locator('input[data-newversion]').setInputFiles({ name: 'lichen-field-v2.png', mimeType: 'image/png', buffer: gradientPng(1600, 1000, [218, 255, 107], [42, 66, 22]) });
  await expect(owner.getByText('New version uploaded and made current.')).toBeVisible({ timeout: 60_000 });
  await expect(owner.getByRole('row', { name: /v2.*Current/ })).toBeVisible();
  // Extra files and guidelines are managed here too
  await expect(owner.getByRole('heading', { name: 'Extra files' })).toBeVisible();
  await expect(owner.getByRole('heading', { name: 'Brand guidelines' })).toBeVisible();
  await owner.context().close();
});

test('a non-owner can’t reach management', async ({ browser }) => {
  for (const who of [P.admin, P.contributor, P.viewer]) {
    const page = await pageAs(browser, who);
    expect((await req(page).get(`/api/manage/assets/${PHOTO.id}`)).status()).toBe(403);
    expect((await req(page).post(`/api/assets/${PHOTO.id}/files`, { upload: 'x', label: 'x' })).status()).toBe(403);
    await page.goto(`/manage/asset/${PHOTO.id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Owners only' })).toBeVisible();
    await page.goto(`/a/${PHOTO.id}`);
    await expect(page.getByRole('heading', { level: 1, name: PHOTO.title })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Manage', exact: true })).toHaveCount(0);
    await page.goto('/manage/guidelines');
    await expect(page.getByRole('heading', { level: 1, name: 'Owners only' })).toBeVisible();
    await page.context().close();
  }
});
