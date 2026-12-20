// Layout check on the key pages at phone, tablet and desktop widths (e2e/layout.mjs): no horizontal scroll, no text
// on a preview inside a card or tile, no clipped headings/labels, nothing important under the feedback tab.
// Owner rule (handbook 13): previews and text never overlap; pages leave room for the feedback tab.
import { test, expect } from '@playwright/test';
import { BASE, pageAs, P } from './helpers.mjs';
import { expectCleanLayout } from './layout.mjs';
import { layoutOpts } from './helpers.mjs';

const WIDTHS = [375, 768, 1280];

/** Wait until the app has rendered the route (the spinner is gone) and images have loaded. */
async function settle(page) {
  await expect(page.locator('main .boot')).toHaveCount(0);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate(() => Promise.all([...document.images].map((i) => (i.loading = 'eager', i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))));
  await page.evaluate(() => document.fonts.ready);
}

/** The feedback tab is the feedback tool's staging twin; answer its API here so these tests stay independent of it. */
async function quietFeedback(page) {
  const cors = { 'access-control-allow-origin': BASE, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type, x-yondr-feedback', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS', 'content-type': 'application/json' };
  await page.route('https://*feedback.overyondrdev.com/api/**', (route) => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: cors })
    : route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ email: P.viewer, name: 'Val Viewer', admin: false, items: [], enabled: false }) }));
}

for (const width of WIDTHS) {
  test(`layout is clean at ${width}px`, async ({ browser }) => {
    const viewport = { width, height: width < 700 ? 800 : 900 };
    // Owner: sees every page, including Manage, People & roles and Insights.
    const page = await pageAs(browser, P.owner, { viewport, vertical: 'education' });
    await quietFeedback(page);
    const { assets } = await (await page.context().request.get('/api/catalog')).json();
    const one = (type) => assets.find((a) => a.type === type);
    const pages = [
      ['home (Education)', '/'],
      ['home (Everything)', '/?v=all'],
      ['search', '/search?q=sample&v=all'],
      ['Logos', '/c/logos?v=all'],
      ['Photography', '/c/photography?v=all'],
      ['Colours', '/c/colours?v=all'],
      ['collections', '/collections?v=all'],
      ...['logo', 'font', 'photo', 'deck'].filter(one).map((t) => [`a ${t}`, `/a/${one(t).id}`]),
      ['a draft open for feedback', '/a/smpflyerdraft'],
      ['the asset review demo', '/a/smprevdemo'],
      ['manage a draft open for feedback', '/manage/asset/smpflyerdraft'],
      ['not available', '/a/doesnotexist'],
      ['upload', '/upload'],
      ['manage', '/manage'],
      ['people', '/people'],
      ['insights', '/insights'],
      ['my collections', '/my-collections'],
      ['curated collections', '/collections?v=all'],
      ...['logo', 'photo'].filter(one).map((t) => [`manage a ${t}`, `/manage/asset/${one(t).id}`]),
      ['brand guidelines (owners)', '/manage/guidelines'],
      ['notifications', '/notifications'],
      ['profile and email settings', '/me#email'],
    ];
    const problems = [];
    for (const [label, path] of pages) {
      await page.goto(path);
      await settle(page);
      try { await expectCleanLayout(page, `${label} (${path}) at ${width}px`, await layoutOpts(page)); } catch (e) { problems.push(e.message.split('\n\n')[0]); }
    }
    // The modals: Brand guidelines (with content, and "Coming soon") and Add to my collection.
    for (const [label, t, button] of [['guidelines', 'logo', 'Brand guidelines'], ['guidelines coming soon', 'deck', 'Brand guidelines'], ['add to my collection', 'photo', 'Add to my collection']]) {
      if (!one(t)) continue;
      await page.goto(`/a/${one(t).id}`);
      await settle(page);
      await page.getByRole('button', { name: button, exact: true }).first().click();
      await expect(page.locator('dialog[open]')).toBeVisible();
      await expect(page.locator('dialog[open]')).not.toContainText('Loading…');
      try { await expectCleanLayout(page, `${label} modal on a ${t} at ${width}px`, await layoutOpts(page)); } catch (e) { problems.push(e.message.split('\n\n')[0]); }
      await page.keyboard.press('Escape');
    }
    expect(problems, problems.join('\n')).toEqual([]);
    // A Brand admin: People & roles read-only (only owners change admin access) and Manage asset.
    const adm = await pageAs(browser, P.admin, { viewport, vertical: 'education' });
    await quietFeedback(adm);
    for (const [label, path] of [['people (Brand admin)', '/people'], ...['photo'].filter(one).map((t) => [`manage a ${t} (Brand admin)`, `/manage/asset/${one(t).id}`])]) {
      await adm.goto(path);
      await settle(adm);
      await expectCleanLayout(adm, `${label} (${path}) at ${width}px`);
    }
    await adm.context().close();
    // The first-visit vertical picker.
    const fresh = await pageAs(browser, P.viewer, { viewport, vertical: null });
    await quietFeedback(fresh);
    await fresh.goto('/');
    await settle(fresh);
    await expectCleanLayout(fresh, `vertical picker at ${width}px`);
    await fresh.context().close();
    await page.context().close();
  });
}
