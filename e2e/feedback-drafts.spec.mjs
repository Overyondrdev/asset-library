// "Draft: open for feedback" (README "Drafts open for feedback"), through the real UI on staging: a viewer finds the
// sample draft flyer under Flyers in Education with a Draft badge, opens it, sees the banner, both pages and the Feedback
// button, and no downloads (the Worker refuses the files too); an admin still downloads it and can close it for feedback.
import { expect, test } from '@playwright/test';
import { BASE, P, pageAs, req } from './helpers.mjs';
import { expectCleanLayout } from './layout.mjs';
import { layoutOpts } from './helpers.mjs';

test.describe.configure({ mode: 'serial' });
const DRAFT = { id: 'smpflyerdraft', title: 'Sample flyer: Draft for feedback' };

/** The feedback tab is the feedback tool's staging twin; answer its API here so these tests stay independent of it. */
async function quietFeedback(page) {
  const cors = { 'access-control-allow-origin': BASE, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type, x-yondr-feedback', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS', 'content-type': 'application/json' };
  await page.route('https://*feedback.overyondrdev.com/api/**', (route) => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: cors })
    : route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ email: P.viewer, name: 'Val Viewer', admin: false, items: [], enabled: false }) }));
}

for (const width of [1280, 375]) {
  test(`a viewer sees the draft in Flyers, with the banner, both pages and no download (${width}px)`, async ({ browser }) => {
    const page = await pageAs(browser, P.viewer, { vertical: 'education', viewport: { width, height: 900 } });
    await quietFeedback(page);
    await page.goto('/c/flyers?v=education');
    const tile = page.locator(`a.tile[data-id="${DRAFT.id}"]`);
    await expect(tile).toBeVisible();
    await expect(tile.locator('.badges')).toContainText('Draft');
    await expectCleanLayout(page, `Flyers at ${width}px`);
    await tile.click();
    await expect(page.getByRole('heading', { level: 1, name: DRAFT.title })).toBeVisible();
    // The stage line of the asset page by stage (#56): In review, comment on the spot, downloads once published.
    await expect(page.locator('[data-feedback-draft]')).toContainText('In review');
    await expect(page.locator('[data-feedback-draft]')).toContainText('Click the spot on the design your comment is about.');
    // Both pages, one at a time in the review viewer (README "Asset review").
    await expect(page.locator('[data-review] .rv-img')).toHaveCount(1);
    await expect(page.locator('[data-review] .rv-pg')).toHaveText('Page 1 / 2');
    await expect(page.getByRole('heading', { name: /Not available to download until it.s published/ })).toBeVisible();
    await expect(page.locator('[data-download]')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Download options' })).toHaveCount(0);
    await expect(page.locator('[data-rv-start]').first()).toBeVisible();
    await page.evaluate(() => Promise.all([...document.images].map((i) => (i.loading = 'eager', i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))));
    await expectCleanLayout(page, `draft asset page at ${width}px`, await layoutOpts(page));
    const r = req(page);
    expect((await r.get(`/files/a/${DRAFT.id}/original?dl=1`)).status()).toBe(404);
    expect((await r.get(`/files/a/${DRAFT.id}/preview`)).status()).toBe(200);
    await page.context().close();
  });
}

test('nobody downloads it before it is published, admins included (owner, 8 Dec 2026); admins close it for feedback from Manage', async ({ browser }) => {
  const page = await pageAs(browser, P.admin);
  const r = req(page);
  const d = await (await r.get(`/api/assets/${DRAFT.id}`)).json();
  expect(d.can.download).toBe(false);
  expect((await r.get(`/files/a/${DRAFT.id}/original?dl=1`)).status()).toBe(404);
  await page.goto(`/manage/asset/${DRAFT.id}`);
  await page.getByRole('button', { name: 'Close for feedback' }).click();
  await expect(page.getByRole('button', { name: 'Open for feedback' })).toBeVisible();
  const viewer = await pageAs(browser, P.viewer);
  expect((await req(viewer).get(`/api/assets/${DRAFT.id}`)).status()).toBe(404);
  await page.getByRole('button', { name: 'Open for feedback' }).click();
  await expect(page.getByRole('button', { name: 'Close for feedback' })).toBeVisible();
  expect((await req(viewer).get(`/api/assets/${DRAFT.id}`)).status()).toBe(200);
  await viewer.context().close();
  await page.context().close();
});
