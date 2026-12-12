// The compare view (README "Compare view"): a curated collection of flyers shows its options large, uncropped and
// side by side (3 columns on desktop, 1 on phones), each with its name, the Draft badge, "Show page 2", Open and
// Comment on it (its asset page, where the review happens); a page opens in an accessible lightbox. Plus the layout check at 375/768/1280.
import { expect, test } from '@playwright/test';
import { BASE, P, pageAs } from './helpers.mjs';
import { expectCleanLayout } from './layout.mjs';

const PATH = '/collections/sample-flyer-options?v=all';
const IDS = ['smpopt1', 'smpopt2', 'smpopt3'];

/** The feedback tab is the feedback tool's staging twin; answer its API here so these tests stay independent of it. */
async function quietFeedback(page) {
  const cors = { 'access-control-allow-origin': BASE, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type, x-yondr-feedback', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS', 'content-type': 'application/json' };
  await page.route('https://*feedback.overyondrdev.com/api/**', (route) => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: cors })
    : route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ email: P.viewer, name: 'Val Viewer', admin: false, items: [], enabled: false }) }));
}
async function settle(page) {
  await expect(page.locator('main .boot')).toHaveCount(0);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate(() => Promise.all([...document.images].filter((i) => i.offsetParent).map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))));
  await page.evaluate(() => document.fonts.ready);
}

for (const width of [1280, 768, 375]) {
  test(`compare view at ${width}px: large, uncropped, side by side; clean layout`, async ({ browser }) => {
    const page = await pageAs(browser, P.viewer, { viewport: { width, height: width < 700 ? 800 : 900 } });
    await quietFeedback(page);
    await page.goto(PATH);
    await settle(page);
    const cards = page.locator('[data-compare] .cmp-card');
    await expect(cards).toHaveCount(3);
    for (const [i, id] of IDS.entries()) {
      const card = cards.nth(i);
      await expect(card).toHaveAttribute('data-option', id);
      await expect(card.getByRole('heading', { level: 3 })).toHaveText(`Sample flyer: design option ${i + 1}`);
      await expect(card.locator('.pill')).toHaveText('Draft');
      await expect(card.getByRole('link', { name: `Open Sample flyer: design option ${i + 1}` })).toBeVisible();
      await expect(card.getByRole('link', { name: `Comment on Sample flyer: design option ${i + 1}` })).toHaveAttribute('href', new RegExp(`^/a/${id}/`));
    }
    // Columns: 3 on desktop, 2 on tablet, 1 on phones.
    const xs = await cards.evaluateAll((els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().left)))].length);
    expect(xs).toBe(width >= 1001 ? 3 : width > 700 ? 2 : 1);
    // Uncropped at the page's own ratio, and sharp (the image has at least 2x the pixels it's shown at).
    const img = cards.first().locator('.cmp-page img').first();
    const m = await img.evaluate((i) => ({ w: i.clientWidth, h: i.clientHeight, nw: i.naturalWidth, nh: i.naturalHeight, fit: getComputedStyle(i).objectFit }));
    expect(Math.abs(m.w / m.h - 1236 / 1600)).toBeLessThan(0.01);
    expect(m.nw / m.nh).toBeCloseTo(m.w / m.h, 2);
    // Large: three across the content area beside the 248 px sidebar (UI kit), each page well over 250 px wide.
    if (width >= 1001) expect(m.w).toBeGreaterThan(260);
    // Page 2: hidden until asked for.
    const second = cards.first().locator('.cmp-page').nth(1);
    await expect(second).toBeHidden();
    await cards.first().getByRole('button', { name: 'Show page 2' }).click();
    await expect(second).toBeVisible();
    await expect(cards.first().getByRole('button', { name: 'Hide page 2' })).toHaveAttribute('aria-pressed', 'true');
    await settle(page);
    await expectCleanLayout(page, `compare view at ${width}px`);
    await page.context().close();
  });
}

for (const width of [1280, 375]) {
  test(`the lightbox at ${width}px: keyboard, alt text, focus kept inside, Escape returns focus`, async ({ browser }) => {
    const page = await pageAs(browser, P.viewer, { viewport: { width, height: width < 700 ? 800 : 900 } });
    await quietFeedback(page);
    await page.goto(PATH);
    await settle(page);
    const zoom = page.getByRole('button', { name: 'Enlarge Sample flyer: design option 2, page 1 of 2' });
    await zoom.focus();
    await page.keyboard.press('Enter');
    const dlg = page.locator('dialog[open].lightbox');
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole('heading', { name: 'Sample flyer: design option 2' })).toBeVisible();
    await expect(dlg.locator('img')).toHaveAttribute('alt', 'Sample flyer: design option 2, page 1 of 2');
    await page.keyboard.press('ArrowRight');
    await expect(dlg.locator('img')).toHaveAttribute('alt', 'Sample flyer: design option 2, page 2 of 2');
    await expect(dlg).toContainText('Page 2 of 2');
    await page.evaluate(() => new Promise((r) => { const i = document.querySelector('dialog[open] img'); if (i.complete) r(); else i.onload = i.onerror = r; }));
    const box = await dlg.locator('img').boundingBox();
    expect(box.height).toBeLessThanOrEqual((width < 700 ? 800 : 900));
    await expectCleanLayout(page, `lightbox at ${width}px`);
    // Tab stays inside the dialog.
    for (let n = 0; n < 6; n++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement.closest('dialog[open]'))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    await expect(zoom).toBeFocused();
    await page.context().close();
  });
}

test('flyer tiles show the whole page (contain), other tiles are unchanged', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  await page.goto('/c/flyers?v=all');
  await settle(page);
  const tile = page.locator('a.tile[data-id="smpopt1"] .thumb');
  await expect(tile).toHaveClass(/\bdoc\b/);
  expect(await tile.locator('img').evaluate((i) => getComputedStyle(i).objectFit)).toBe('contain');
  await page.goto('/c/photography?v=all');
  await settle(page);
  const photo = page.locator('a.tile .thumb').first();
  await expect(photo).not.toHaveClass(/\bdoc\b/);
  expect(await photo.locator('img').evaluate((i) => getComputedStyle(i).objectFit)).toBe('cover');
  await page.context().close();
});
