// Verticals, quick types, links to one asset and the feedback widget's asset context, through the real UI:
// a first visit picks a vertical → the quick types under the search (with counts) → a deck → the asset page →
// Copy link → the link opened signed out goes to the sign-in and back to the same asset → feedback from that page is
// about that asset. The feedback widget is the staging twin's (staging-feedback.overyondrdev.com/widget.js), but its API is answered
// here, so nothing reaches the live feedback tool from staging; the test checks the payload the widget sends.
import { expect, test } from '@playwright/test';
import { api, BASE, KEY, P, pageAs } from './helpers.mjs';

test.describe.configure({ mode: 'serial' });

const DECK = { id: 'smpdeckedu', title: 'Sample deck: School introduction', path: '/a/smpdeckedu/sample-deck-school-introduction' };

test('first visit: pick a vertical, jump to a quick type, open an asset, copy its link', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer, { vertical: null });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Which vertical are you working on?' })).toBeVisible();
  const main = page.locator('#main');
  for (const v of ['Education', 'Entertainment', 'Commercial']) await expect(main.getByRole('link', { name: new RegExp(`^${v}`) })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse everything' })).toBeVisible();
  await main.getByRole('link', { name: /^Education/ }).click();
  await expect(page).toHaveURL(/\/\?v=education$/);
  // The sidebar shows the chosen vertical (UI kit: coloured squares under Verticals).
  const side = page.locator('.y-sb');
  await expect(side.getByRole('link', { name: 'Education' })).toHaveAttribute('aria-current', 'page');

  // Quick types: the owner's order, counts for Education + universal; empty ones dimmed but still there. Flyers: the parent
  // evening, the draft for feedback and the two asset review demos.
  const quick = page.getByRole('navigation', { name: 'Jump to a type' });
  await expect(quick.getByRole('link')).toHaveText([/^Logos\s*6$/, /^Decks\s*1$/, /^Flyers\s*4$/, /^Videos/, /^Photography\s*\d+$/, /^Social\s*1$/, /^Fonts\s*2$/, /^Colours\s*4$/]);
  await expect(quick.getByRole('link', { name: 'Videos (none yet)' })).toHaveClass(/is-empty/);

  await quick.getByRole('link', { name: /^Decks/ }).click();
  await expect(page).toHaveURL(/\/c\/decks\?v=education$/);
  await expect(page.getByRole('link', { name: new RegExp(DECK.title) })).toBeVisible();
  await expect(page.getByText('Sample deck: Venue partners')).toHaveCount(0); // Entertainment only

  await page.getByRole('link', { name: new RegExp(DECK.title) }).first().click();
  await expect(page).toHaveURL(new RegExp(`${DECK.path}$`));
  await expect(page.getByRole('heading', { level: 1, name: DECK.title })).toBeVisible();
  await page.getByRole('button', { name: 'Copy link', exact: true }).click();
  await expect(page.getByText('Link copied to the clipboard.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${BASE}${DECK.path}`);

  // The choice is remembered: the home page now shows Education, and the sidebar switches to another vertical.
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Find brand assets' })).toBeVisible();
  await expect(side.getByRole('link', { name: 'Education' })).toHaveAttribute('aria-current', 'page');
  await side.getByRole('link', { name: 'Entertainment' }).click();
  await expect(page).toHaveURL(/\?v=entertainment$/);
  await page.getByRole('navigation', { name: 'Jump to a type' }).getByRole('link', { name: /^Decks/ }).click();
  await expect(page.getByRole('link', { name: /Sample deck: Venue partners/ })).toBeVisible();
  await expect(page.getByText(DECK.title)).toHaveCount(0);
  // Logos are universal: the same six in every vertical.
  await page.goto('/c/logos?v=commercial');
  await expect(page.getByText(/^6 assets$/)).toBeVisible();
  await page.context().close();
});

test('a shared link opened signed out: sign-in, then straight back to the same asset', async ({ browser }) => {
  const anon = await api();
  const res = await anon.get(DECK.path, { maxRedirects: 0 });
  expect(res.status()).toBe(302);
  const loc = new URL(res.headers().location);
  expect(loc.origin + loc.pathname).toBe('https://auth.overyondrdev.com/login');
  expect(loc.searchParams.get('return')).toBe(`${BASE}${DECK.path}`);
  await anon.dispose();

  // The sign-in hands back to `return`; on staging the test sign-in stands in for Google.
  const page = await pageAs(browser, P.viewer, { vertical: null });
  await page.goto(loc.searchParams.get('return'));
  await expect(page.getByRole('heading', { level: 1, name: DECK.title })).toBeVisible();
  await expect(page).toHaveURL(`${BASE}${DECK.path}`);
  // the older /a/<id> form still works, and lands on the full link
  await page.goto(`/a/${DECK.id}`);
  await expect(page.getByRole('heading', { level: 1, name: DECK.title })).toBeVisible();
  await expect(page).toHaveURL(`${BASE}${DECK.path}`);
  await page.context().close();
});

test('an asset the viewer can’t see gets a clear "not available" page', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  await page.goto('/a/smpreview/sample-photo-waiting-for-review'); // In review: not for viewers
  await expect(page.getByRole('heading', { level: 1, name: 'This asset isn\'t available' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse the library' })).toBeVisible();
  await page.goto('/a/nosuchasset');
  await expect(page.getByRole('heading', { level: 1, name: 'This asset isn\'t available' })).toBeVisible();
  await page.context().close();
});

test('site feedback is about the site: on asset pages the tab steps aside for the review, "Feedback about this site" opens it', async ({ browser }) => {
  const page = await pageAs(browser, P.viewer);
  const sent = [];
  const cors = { 'access-control-allow-origin': BASE, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type, x-yondr-feedback', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS', 'content-type': 'application/json' };
  await page.route('https://*feedback.overyondrdev.com/api/**', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const path = new URL(r.url()).pathname;
    if (r.method() === 'POST' && path === '/api/feedback') { sent.push(r.postDataJSON()); return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ id: 4242 }) }); }
    if (path === '/api/me') return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ email: P.viewer, name: 'Val Viewer', admin: false, email_me: true }) });
    return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ items: [], enabled: false }) });
  });
  const tab = () => page.evaluate(() => { const r = document.querySelector('#yondr-feedback')?.shadowRoot?.querySelector('.root'); return r ? [...r.classList].find((c) => c.startsWith('pos-')) : null; });
  await page.goto(`/a/${DECK.id}`);
  await expect(page.getByRole('heading', { level: 1, name: DECK.title })).toBeVisible();
  await page.waitForFunction(() => !!window.YondrFeedback);
  // The asset has its review tools; the site's feedback tab steps aside (README "Asset review").
  await expect.poll(tab).toBe('pos-none');
  // Site feedback is not part of the review (owner, 8 Dec 2026): only the site footer offers it.
  await expect(page.locator('[data-review]').getByText('Feedback about this site')).toHaveCount(0);
  await page.locator('footer').getByRole('button', { name: 'Feedback about this site' }).click();
  const panel = page.getByRole('dialog', { name: 'Yondr feedback' });
  await expect(panel.getByRole('textbox', { name: 'Your feedback' })).toBeVisible();
  await expect(panel.getByText(DECK.title)).toHaveCount(0); // about the site, not the asset
  await panel.getByRole('textbox', { name: 'Your feedback' }).fill('e2e: the download panel could be easier to find');
  await panel.getByRole('button', { name: /Send feedback/ }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ project: 'assets', url: `${BASE}${DECK.path}`, path: DECK.path });
  expect(sent[0].asset ?? null).toBeNull();

  // Elsewhere the tab is back.
  await page.evaluate(() => window.YondrFeedback.close());
  await page.getByRole('link', { name: 'Library' }).first().click();
  await expect(page).toHaveURL(/\/\?v=all$/);
  await expect.poll(tab).toBe('pos-right');
  await expect(page.getByRole('button', { name: 'Feedback about this site' })).toBeVisible(); // the footer, everywhere
  await page.context().close();
});

void KEY;
