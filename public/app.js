// Yondr Asset Library: the app shell (header, menu, router) and the browse pages (home, categories, search,
// collections, my downloads, requests). Asset pages: js/detail.js. Management: js/manage.js. Upload: js/import.js.
import {
  $, $$, api, applyStyles, can, closeX, debounce, devAs, esc, fmtAgo, fmtBytes, fmtDate, fmtLabel, fmtNum, grid, html,
  ICON, raw, person, invalidate, IS_LOCAL, keyboardGrid, loadCatalog, loadMe, logSearch, logSearchNow, openDialog, plural, render,
  ROLE_LABEL, search, showError, state, STATUS_LABEL, thumbUrl, toast, typeByPath, typeLabel, TYPES, BACKGROUNDS, hooks, bgClass,
  copyText, feedbackAsset, siteFeedbackTab, openSiteFeedback, inView, setVertical, shareUrl, loadMine, addToMyCollection, thumbHtml, confirmDialog, isDocument,
} from './js/core.js';
import { bindCompare, compareFits, compareHtml } from './js/compare.js';
import { featuredAssets, isRecent, RECENT_DAYS, sortAssets as sortBy, SORTS } from './js/rules.js';
import { ALL, assetIdFromPath, assetPath, BRAND_COLOURS, inVertical, QUICK_TYPES, quickTypeCounts, VERTICAL_KEYS, VERTICALS, verticalLabel } from './js/verticals.js';

const main = $('#main');
const LOGO_GUIDE = 'https://drive.google.com/file/d/1um0iD7Xb15Z3caI0hH_Kn5oba7IWQ7IP/view';

// ---------- router ----------
const ROUTES = [
  [/^\/$/, () => homeView()],
  [/^\/c\/([a-z-]+)$/, (m) => categoryView(m[1])],
  [/^\/search$/, () => searchView()],
  [/^\/collections$/, () => collectionsView()],
  [/^\/collections\/([a-z0-9-]+)$/, (m) => collectionView(m[1])],
  // Personal collections (each person's own; "Add to my collection")
  [/^\/my-collections$/, () => myCollectionsView()],
  [/^\/my-collections\/([a-z0-9]+)$/, (m) => myCollectionView(m[1])],
  // One asset: /a/<id>/<slug> (the shareable link) or the older /a/<id>; only the id matters.
  [/^\/a\/([a-z0-9]+)(?:\/[a-z0-9-]*)?$/, async (m) => (await import('./js/detail.js')).assetView(main, m[1])],
  [/^\/downloads$/, () => downloadsView()],
  [/^\/me$/, () => meView()],
  [/^\/requests$/, () => requestsView()],
  [/^\/upload$/, async () => (await import('./js/import.js')).importView(main)],
  [/^\/manage$/, async () => (await import('./js/manage.js')).manageView(main)],
  // Manage asset: Brand admins and owners; Brand guidelines: owners (the Worker enforces both)
  [/^\/manage\/asset\/([a-z0-9]+)$/, async (m) => (await import('./js/manage.js')).manageAssetView(main, m[1])],
  [/^\/manage\/guidelines$/, async () => (await import('./js/manage.js')).guidelinesView(main)],
  [/^\/insights$/, async () => (await import('./js/manage.js')).insightsView(main)],
  [/^\/people$/, async () => (await import('./js/manage.js')).peopleView(main)],
  [/^\/settings$/, async () => (await import('./js/manage.js')).settingsView(main)],
  // The bell and Email settings (the platform's email rule, handbook 06): everyone signed in.
  [/^\/notifications$/, async () => (await import('./js/notifications.js')).notificationsView(main)],
  // Email settings live on the profile (owner, 20 Dec 2026): the old address still opens them there.
  [/^\/email-settings$/, () => { history.replaceState(null, '', '/me#email'); return meView(); }],
];
// Browse pages carry the vertical in the address (?v=education), so a link someone shares opens the same view.
const BROWSE = /^\/($|c\/|search$|collections|my-collections)/;
let routeSeq = 0;
async function route() {
  const seq = ++routeSeq;
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const v = new URLSearchParams(location.search).get('v');
  if (v && v !== state.vertical && (v === ALL || VERTICALS[v])) setVertical(v);
  // Asset pages have their own review tools (js/review.js): the feedback tab is about the site and stays out of the way there.
  if (!assetIdFromPath(path)) { feedbackAsset(null); siteFeedbackTab(true); }
  // The review viewer is a wide canvas: the sidebar stays the rail there, even when pinned (UI kit, handbook 13).
  if (assetIdFromPath(path)) document.body.setAttribute('data-sidebar', 'rail'); else document.body.removeAttribute('data-sidebar');
  if (shell) { shell.closeDrawer(); shell.setActive(activeFor(path)); }
  const hit = ROUTES.find(([re]) => re.test(path));
  try {
    if (!hit) return notFoundView();
    await hit[1](path.match(hit[0]));
  } catch (e) {
    if (seq !== routeSeq) return;
    showError(e);
    render(main, html`<div class="wrap"><div class="empty section"><h1>That didn't work</h1><p>${e.message || 'Something went wrong.'}</p><button class="btn primary" type="button" data-retry>Try again</button> <a class="btn" href="/" data-link>Back to the library</a></div></div>`);
    $('[data-retry]', main).addEventListener('click', () => route());
  }
  if (seq === routeSeq) { keepVertical(path); focusMain(); }
}
function keepVertical(path) {
  if (!state.vertical || !BROWSE.test(path)) return;
  const p = new URLSearchParams(location.search);
  if (p.get('v') === state.vertical) return;
  p.set('v', state.vertical);
  history.replaceState(null, '', `${location.pathname}?${p}`);
}
function focusMain() {
  const h = $('h1', main);
  if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
}
function go(path, { replace = false } = {}) {
  if (replace) history.replaceState(null, '', path); else history.pushState(null, '', path);
  window.scrollTo(0, 0);
  route();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (a.target || a.hasAttribute('download')) return;
  const href = a.getAttribute('href');
  if (!href || !href.startsWith('/') || href.startsWith('//') || href.startsWith('/files/') || href.startsWith('/api/')) return;
  e.preventDefault();
  go(href);
});
window.addEventListener('popstate', route);
// "Copy link" on asset pages and in the tile menu, and anywhere else with data-copylink="/a/<id>/<slug>".
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-copylink]');
  if (b && b.dataset.copylink.startsWith('/a/')) { e.preventDefault(); closeTileMenu(); copyText(shareUrl(b.dataset.copylink), 'Link copied'); }
});
// The tile menu (core.js tile(): the "⋯" button on each asset tile): Copy link, Add to my collection.
let tileMenu = null;
function closeTileMenu(focusBack = false) {
  if (!tileMenu) return;
  const { menu, btn } = tileMenu;
  tileMenu = null;
  menu.remove(); btn.setAttribute('aria-expanded', 'false');
  if (focusBack) btn.focus();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tilemenu]');
  if (!b) { if (tileMenu && !e.target.closest('.tile-pop')) closeTileMenu(); return; }
  e.preventDefault();
  const open = tileMenu && tileMenu.btn === b;
  closeTileMenu();
  if (open) return;
  const menu = document.createElement('div');
  menu.className = 'tile-pop menu-pop';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', b.getAttribute('aria-label'));
  render(menu, html`<button type="button" role="menuitem" data-copylink="${b.dataset.path}">${ICON.link} Copy link</button>
    <button type="button" role="menuitem" data-tile-add="${b.dataset.tilemenu}">${ICON.bookmark} Add to my collection</button>`);
  b.after(menu);
  b.setAttribute('aria-expanded', 'true');
  tileMenu = { menu, btn: b };
  $('button', menu).focus();
  menu.addEventListener('keydown', (ev) => {
    const items = $$('button', menu); const i = items.indexOf(document.activeElement);
    if (ev.key === 'Escape' || ev.key === 'Tab') { ev.preventDefault(); closeTileMenu(true); }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); items[(i + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
  });
  menu.addEventListener('click', async (ev) => {
    const add = ev.target.closest('[data-tile-add]');
    if (!add) return;
    const id = add.dataset.tileAdd;
    closeTileMenu();
    const a = (state.catalog || []).find((x) => x.id === id) || { id, title: b.dataset.title };
    addToMyCollection(a).then((dlg) => dlg.addEventListener('close', () => { if (location.pathname === '/' || location.pathname.startsWith('/my-collections')) route(); })).catch(showError);
  });
});

// ---------- the sidebar (UI kit shell: public/yondr-shell.js; handbook 13 "UI kit") ----------
// Every destination of the old top bar and its menus, with the same role rules (the Worker still enforces them; the
// sidebar only hides). Verticals are coloured squares; Upload is the one Dark Green button (Contributors and up).
let shell = null;
const SIGN_OUT = () => `https://auth.overyondrdev.com/logout?return=${encodeURIComponent(location.origin + '/')}`;
function shellGroups() {
  const me = state.me; const c = me.counts || {};
  const admin = can('admin');
  const library = [
    { id: 'collections', label: 'Collections', icon: 'bookmark', href: '/my-collections' },
    // Owners edit the guidelines (/manage/guidelines); everyone else sees them on each asset, and the logo guidelines here.
    me.role === 'owner' ? { id: 'guidelines', label: 'Brand guidelines', icon: 'book', href: '/manage/guidelines' }
      : { id: 'guidelines', label: 'Brand guidelines', icon: 'book', href: LOGO_GUIDE, onClick: (e) => { e.preventDefault(); window.open(LOGO_GUIDE, '_blank', 'noopener'); } },
    { id: 'requests', label: 'Requests', icon: 'chat', href: admin ? '/requests?all=1' : '/requests', count: admin ? c.open_requests || 0 : 0, countLabel: `${c.open_requests || 0} open` },
  ];
  if (can('contributor') && !admin) library.push({ id: 'manage', label: 'My uploads', icon: 'file', href: '/manage', count: c.my_drafts || 0, countLabel: `${c.my_drafts || 0} drafts` });
  // Reviewers (owner, 31 Dec 2026): everything waiting for review, to look at and comment on.
  // Someone asked to review an asset (the person who requested it): it's waiting here.
  if (!can('reviewer') && c.to_review) library.push({ id: 'manage', label: 'To review', icon: 'file', href: '/manage', count: c.to_review, countLabel: `${c.to_review} to review` });
  if (can('reviewer') && !can('contributor')) library.push({ id: 'manage', label: 'In review', icon: 'file', href: '/manage', count: c.in_review || 0, countLabel: `${c.in_review || 0} in review` });
  const groups = [
    { items: [{ id: 'browse', label: 'Browse', icon: 'image', href: '/' },
      { id: 'notifications', label: 'Notifications', icon: 'bell', href: '/notifications', count: c.notifications || 0, countLabel: `${c.notifications || 0} unread` }] },
    { label: 'Verticals', items: VERTICAL_KEYS.map((k) => ({ id: `v-${k}`, label: VERTICALS[k].label, color: VERTICALS[k].color, href: `/?v=${k}` })) },
    { label: 'Library', items: library },
  ];
  if (admin) groups.push({ label: 'Brand admin', items: [
    { id: 'insights', label: 'Insights', icon: 'chart', href: '/insights' },
    { id: 'manage', label: 'Manage', icon: 'sliders', href: '/manage', count: c.review || 0, countLabel: `${c.review || 0} to review` },
    { id: 'people', label: 'People & roles', icon: 'users', href: '/people' },
    { id: 'settings', label: 'Settings', icon: 'gear', href: '/settings' },
  ] });
  return groups;
}
/** The sidebar item for a page: a vertical's square on browse and asset pages (when one is chosen), else its section. */
function activeFor(path) {
  if (/^\/($|c\/|search$|a\/)/.test(path)) return VERTICALS[state.vertical] ? `v-${state.vertical}` : 'browse';
  if (/^\/(my-)?collections/.test(path)) return 'collections';
  if (path === '/manage/guidelines') return 'guidelines';
  if (path.startsWith('/manage')) return 'manage';
  if (path === '/me' || path === '/downloads' || path === '/email-settings') return 'me';
  if (path === '/notifications') return 'notifications';
  const m = path.match(/^\/(requests|insights|people|settings)$/);
  return m ? m[1] : null;
}
/** Search: the home page's big search, or the search page's own box. "/" opens it from anywhere. */
async function openSearch() {
  const home = $('#hero-q');
  if (home) { home.focus(); return; }
  if (location.pathname !== '/search') { history.pushState(null, '', '/search'); window.scrollTo(0, 0); await route(); }
  const box = $('#in-q'); if (box) box.focus();
}
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) || document.querySelector('dialog[open]')) return;
  e.preventDefault(); openSearch();
});
function renderShell() {
  const me = state.me;
  if (shell) shell.destroy();
  shell = window.YondrShell.mount({
    tool: 'Assets', toolIcon: 'library', home: '/', user: me.email,
    logo: { light: '/brand/yondr-dark-green.svg', dark: '/brand/yondr-off-white.svg' },
    search: { label: 'Search', kbd: '/', onClick: (e) => { e.preventDefault(); openSearch(); } },
    action: can('contributor') ? { label: 'Upload', icon: 'upload', href: '/upload' } : null,
    groups: shellGroups(),
    foot: [{ id: 'tour', label: 'Tour', icon: 'help', onClick: () => startTour() }],
    // You: your downloads, requests and collections, and Sign out (/me).
    me: { email: me.email, name: displayName(me), role: ROLE_LABEL[me.role], href: '/me' },
    active: activeFor(location.pathname),
  });
  // Phones: the signed-in person at the end of the slim top bar.
  const end = $('.y-mbar-end');
  if (end && window.YondrAvatar) end.innerHTML = `<a class="al-mbar-me" href="/me" data-link title="${esc(displayName(me))}">${window.YondrAvatar.html(me.email, { name: displayName(me), size: 'md' })}<span class="sr">You: ${esc(displayName(me))}</span></a>`;
  if (window.YondrAvatar) window.YondrAvatar.load().catch(() => {});
  renderFoot();
}
/** A person's name: the one the sign-in gave, else their email's name part ("sam.rivers" → "Sam Rivers"). */
const displayName = (p) => p.name || String(p.email || '').split('@')[0].split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
/** After the counts change (approve, submit, answer a request): repaint them without rebuilding the sidebar. */
function refreshShell() {
  if (!shell) return;
  const c = state.me.counts || {};
  shell.setCount('notifications', c.notifications || 0);
  if (can('admin')) { shell.setCount('manage', c.review || 0); shell.setCount('requests', c.open_requests || 0); }
  else if (can('contributor')) shell.setCount('manage', c.my_drafts || 0);
}
function renderFoot() {
  render($('[data-foot]'), html`
    <button type="button" class="link" data-request>Can't find it?</button>
    <a href="${LOGO_GUIDE}" target="_blank" rel="noopener">Logo guidelines ${ICON.ext}</a>
    <a href="mailto:marketing@overyondr.com">marketing@overyondr.com</a>
    <button type="button" class="link" data-site-feedback>Feedback about this site</button>
    ${IS_LOCAL ? html`<label class="small">Act as (local only) <select data-devas>
      ${['', 'cy.staff@overyondr.com', 'cora.contrib@overyondr.com', 'ben.admin@overyondr.com', 'ada.owner@overyondr.com', 'val.viewer@overyondr.com', 'colin.contrib@overyondr.com', 'bea.brand@overyondr.com', 'oscar.owner@overyondr.com'].map((e) => html`<option value="${e}" ${devAs() === e ? 'selected' : ''}>${e || 'DEV_EMAIL'}</option>`)}
    </select></label>` : ''}`);
  $('[data-site-feedback]').addEventListener('click', openSiteFeedback);
  $('[data-foot] [data-request]').addEventListener('click', () => openRequestDialog({}));
  const sel = $('[data-devas]');
  if (sel) sel.addEventListener('change', () => {
    try { localStorage.setItem('devAs', sel.value); } catch { /* ignore */ }
    document.cookie = `dev_as=${encodeURIComponent(sel.value)}; path=/; SameSite=Lax`;
    location.reload();
  });
}
function chooseVertical(v) {
  setVertical(v);
  const path = location.pathname.replace(/\/+$/, '') || '/';
  if (BROWSE.test(path)) { const p = new URLSearchParams(location.search); p.set('v', v); history.replaceState(null, '', `${location.pathname}?${p}`); }
  route();
}

// ---------- the tour (yondr-tour.js, handbook 13 "Tours"): shown once on a first visit, tracked by login (/api/tour);
// "Tour" in the sidebar (and Tutorial in the review toolbar's ⋯ menu) replays it. It opens an asset page for two steps
// and comes back where it started. A new step: add it with since: TOUR_VERSION + 1, then bump TOUR_VERSION (existing
// people get a mini tour of the new steps once); major: false keeps it out of the full tour (put its text in the README).
const TOUR_VERSION = 2; // 2: comments and conversation, file details, views, deck order (23 Dec 2026)
let tourStart = null;
/** Wait until the page has stopped moving under `sel` (fonts, "Read more", thumbnails and comments arrive after the
 *  first draw), so the tour's highlight lines up with its target (owner, 23 Dec 2026: "this isn't lined up"). */
async function settle(sel, { max = 2500, step = 80 } = {}) {
  if (document.fonts && document.fonts.ready) await document.fonts.ready.catch(() => {});
  let last = ''; let same = 0;
  for (let t = 0; t < max; t += step) {
    const el = document.querySelector(sel); const r = el && el.getBoundingClientRect();
    const key = r ? `${Math.round(r.top + window.scrollY)}:${Math.round(r.left)}:${Math.round(r.width)}:${Math.round(r.height)}:${document.documentElement.scrollHeight}` : '';
    same = key && key === last ? same + 1 : 0; last = key;
    if (same >= 3) return true;
    await new Promise((res) => setTimeout(res, step));
  }
  return true;
}
const settled = (sel, before) => async () => { const ok = await before(); if (ok === false) return false; await settle(sel); return ok; };
/** Open the first published asset for the asset-page steps (its download panel and review toolbar). */
async function tourAsset() {
  if (assetIdFromPath(location.pathname)) return true;
  const all = await loadCatalog().catch(() => []);
  const a = (all || []).find((x) => x.status === 'published') || (all || [])[0];
  if (!a) return false;
  history.pushState(null, '', assetPath(a)); window.scrollTo(0, 0);
  await route();
  for (let i = 0; i < 40 && !$('[data-dl]'); i++) await new Promise((r) => setTimeout(r, 50)); // the page draws after its data
  return true;
}
/** Open a deck with slides for the deck steps (views, reordering); false skips the step when there is none. */
async function tourDeck() {
  const cur = assetIdFromPath(location.pathname);
  const all = await loadCatalog().catch(() => []);
  const isDeckish = (x) => x && x.type === 'deck' && Array.isArray(x.pages) && x.pages.length >= 2;
  if (cur && isDeckish((all || []).find((x) => x.id === cur))) return true;
  const a = (all || []).find((x) => isDeckish(x) && x.status === 'published') || (all || []).find(isDeckish);
  if (!a) return false;
  history.pushState(null, '', assetPath(a)); window.scrollTo(0, 0);
  await route();
  for (let i = 0; i < 60 && !$('[data-thumbs] [data-tgo]'); i++) await new Promise((r) => setTimeout(r, 50));
  return true;
}
const TOUR_STEPS = [
  { id: 'find', target: '.y-sb-search', title: 'Find any asset', body: 'Search by name, or pick your vertical in the sidebar. Press / anywhere.', since: 1 },
  { id: 'download', target: '[data-dl]', before: settled('[data-dl]', tourAsset), title: 'Download the right file', body: 'Choose the file or size you need; the ⓘ beside a file shows its details. Drafts never download.', since: 1 },
  { id: 'views', target: '.ap-views', before: settled('.ap-views', tourDeck), title: 'See it your way', body: 'Slide by slide, or every slide at once (brochures also turn like a booklet). The view you are in is filled.', since: 2, major: false },
  { id: 'review', target: '[data-rv-toolbar], [data-rv-host]', before: settled('[data-rv-host]', tourAsset), title: 'Comment on the spot', body: 'Click the asset to comment on that spot. Reply, agree, or @mention a colleague.', since: 1 },
  { id: 'comments', target: '.rv-tab, .rv-ptabs', before: settled('[data-rv-host]', tourAsset), title: 'Comments and conversation', body: 'Comments open from the tab on the right. The Conversation tab is for anything about the whole asset; export both, with any slide order changes, from the ⋯ menu.', since: 2 },
  { id: 'order', target: '[data-thumbs]', before: settled('[data-thumbs]', tourDeck), title: 'Reorder a deck', body: 'Drag the slide thumbnails, or the slides in All slides, to change the order. The changes go with the feedback.', since: 2, major: false },
  { id: 'collections', target: '[data-y-id="collections"]', title: 'Keep your favourites', body: 'Save the assets you use most in a collection.', since: 1 },
  { id: 'upload', target: '.y-sb-action', roles: ['contributor'], title: 'Add new assets', body: 'Upload here. A Brand admin approves them before anyone sees them.', since: 1 },
  { id: 'manage', target: '[data-y-id="manage"]', roles: ['admin'], title: 'Approve uploads', body: 'New uploads and review rounds wait here for your approval.', since: 1 },
];
let tour = null;
function makeTour() {
  const r = state.me.role;
  tour = window.YondrTour ? window.YondrTour.create({
    id: 'assets', version: TOUR_VERSION, steps: TOUR_STEPS, user: state.me.email,
    roles: r === 'owner' ? ['owner', 'admin'] : [r], api: '/api/tour', headers: { 'X-Yondr-Assets': '1' },
    onOpen: () => { tourStart = location.pathname + location.search; },
    onClose: () => { if (tourStart && location.pathname + location.search !== tourStart) go(tourStart); tourStart = null; },
  }) : null;
}
function startTour() {
  if (!tour) return;
  if (shell) shell.closeDrawer();
  tour.start();
}

// ---------- banners ----------
function usageBanner() {
  const u = state.me && state.me.usage;
  if (!u || !u.warning) return '';
  return html`<div class="banner ${u.capped ? 'red' : ''}" role="status">${ICON.warn}<p>${u.capped
    ? html`<b>New image sizes are paused.</b> This month's ${fmtNum(u.cap)} new transformations have been used. Cached sizes and originals still download. ${state.me.role === 'owner' ? html`<a href="/settings" data-link>Raise the cap</a>` : 'An owner can raise the cap in Settings.'}`
    : html`<b>${u.pct}% of this month's image transformations used</b> (${fmtNum(u.count)} of ${fmtNum(u.cap)}). New sizes stop at the cap. <a href="/settings" data-link>See usage</a>`}</p></div>`;
}

// ---------- home ----------
// The vertical picker: on the first visit (nothing chosen yet), three calm cards and a quiet "Browse everything".
async function pickerView() {
  const all = await loadCatalog();
  render(main, html`<section class="y-band al-band" aria-labelledby="pick-h"><div class="y-band-in">
    <p class="y-eyebrow">Asset library</p>
    <h1 class="y-h1 y-h1--hero" id="pick-h">Which vertical are you working on?</h1>
  </div></section>
  <div class="wrap"><section class="picker">
    <ul class="vcards">${VERTICAL_KEYS.map((k) => html`<li><a class="vcard y-card y-card--link" href="/?v=${k}" data-link>
      <span class="y-sq y-sq--lg" data-c="${VERTICALS[k].color}" aria-hidden="true"></span>
      <span class="vname">${VERTICALS[k].label}</span><span class="vcount">${plural(all.filter((a) => inVertical(a, k)).length, 'asset')}</span>
      <svg class="i varrow" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg></a></li>`)}</ul>
    <p class="vall"><a href="/?v=${ALL}" data-link>Browse everything</a></p>
  </section></div>`);
}
/** Collections with their counts in the current vertical; in a vertical, only those with something in it. */
function collectionsInView() {
  if (!state.vertical || state.vertical === ALL) return state.collections;
  const seen = inView(state.catalog || []);
  return state.collections.map((c) => ({ ...c, count: seen.filter((a) => (a.collections || []).includes(c.id)).length })).filter((c) => c.count > 0);
}
function quickTypes() {
  return html`<nav class="quick" aria-label="Jump to a type">${quickTypeCounts(state.catalog || [], state.vertical).map((q) => q.count
    ? html`<a class="chip" href="${q.path}" data-link>${q.label} <span class="n">${fmtNum(q.count)}</span></a>`
    : html`<a class="chip is-empty" href="${q.path}" data-link>${q.label}<span class="sr"> (none yet)</span></a>`)}</nav>`;
}
async function homeView() {
  if (!state.vertical) return pickerView();
  const [all, mine] = await Promise.all([loadCatalog(), loadMine(true).catch(() => [])]);
  const assets = inView(all);
  const featured = featuredAssets(assets).slice(0, 12);
  const admin = can('admin');
  // The header (owner, Dec 2026: "bring the header back … with the quick buttons"): the search, which filters Browse
  // assets below, and the quick types with counts for the vertical. Then exactly three sections, in this order:
  // Featured assets, Your collections, Browse assets (no second search or quick types there).
  const q = new URLSearchParams(location.search).get('q') || '';
  const counts = Object.fromEntries(VERTICAL_KEYS.map((k) => [k, all.filter((a) => inVertical(a, k)).length]));
  render(main, html`<section class="y-band al-band" aria-labelledby="hero-h" data-home-hero><div class="y-band-in">
      <p class="y-eyebrow">Asset library</p>
      <h1 class="y-h1 y-h1--hero" id="hero-h">Find brand assets</h1>
      <div class="search-wrap" data-hero-search>
        <form class="y-search y-search--lg hero-search" role="search" data-hero-form>
          ${ICON.search}
          <label class="sr" for="hero-q">Search the library</label>
          <input id="hero-q" type="search" value="${q}" placeholder="Logos, flyers, decks, photos…" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="hero-suggest" aria-autocomplete="list" />
          <span class="y-kbd" aria-hidden="true">/</span>
          <button class="y-btn y-btn--icon y-btn--sm y-btn--quiet hero-go" type="submit" aria-label="Search" title="Search"><svg class="y-i y-i--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>
        </form>
        <div class="suggest" id="hero-suggest" role="listbox" aria-label="Suggestions" hidden></div>
      </div>
      <nav class="vchips" aria-label="Verticals">
        <a class="vchip" href="/?v=${ALL}" data-link ${state.vertical === ALL ? html`aria-current="true"` : ''}>Everything</a>
        ${VERTICAL_KEYS.map((k) => html`<a class="vchip" href="/?v=${k}" data-link data-c="${VERTICALS[k].color}" ${state.vertical === k ? html`aria-current="true"` : ''}><span class="y-sq" data-c="${VERTICALS[k].color}" aria-hidden="true"></span>${VERTICALS[k].label} <span class="n">${fmtNum(counts[k])}</span></a>`)}
      </nav>
      ${quickTypes()}
    </div></section>
    <div class="wrap home">
    ${usageBanner()}
    ${featured.length || admin ? html`<section class="section" aria-labelledby="fa-h" data-home-featured>
      <div class="section-head"><h2 id="fa-h">Featured assets</h2></div>
      ${featured.length ? grid(featured, { label: 'Featured assets', compact: true })
        : html`<div class="empty slim"><p>Nothing is featured yet. <a href="/manage?status=published" data-link>Feature assets from Manage</a>: they appear here for everyone.</p></div>`}
    </section>` : ''}
    <section class="section" aria-labelledby="yc-h" data-home-mine>
      <div class="section-head"><h2 id="yc-h">Your collections</h2>${mine.length ? html`<a href="/my-collections" data-link>All your collections</a>` : ''}</div>
      ${mine.length ? myCollectionCards(mine.slice(0, 6), all)
        : html`<div class="empty slim"><p>Keep the assets you use most: choose <b>Add to my collection</b> on any asset, and find them here again.</p></div>`}
    </section>
    <section class="section" aria-labelledby="ba-h" data-home-browse>
      <div class="section-head"><h2 id="ba-h">Browse assets</h2></div>
      <div data-browse></div>
    </section>
  </div>`);
  keyboardGrid(main.firstElementChild);
  const heroQ = $('#hero-q', main);
  await browseInto($('[data-browse]', main), { title: 'Browse assets', embedded: true, searchEl: heroQ });
  heroSearch(assets, heroQ, () => $('[data-home-browse]', main).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }));
}

/** The header search: quick matches as you type (arrow keys, Enter, Esc); Search (or "See all") shows the results in
 *  Browse assets below, which the same input already filters. */
function heroSearch(assets, input, showBrowse) {
  const box = $('#hero-suggest'); const form = $('[data-hero-form]');
  let sel = -1;
  const close = () => { box.hidden = true; input.setAttribute('aria-expanded', 'false'); sel = -1; input.removeAttribute('aria-activedescendant'); };
  const show = () => {
    const q = input.value.trim();
    if (q.length < 1) return close();
    const items = search(assets, q).slice(0, 6);
    render(box, html`${items.map((a, i) => html`<a id="sg-${i}" role="option" aria-selected="false" href="${assetPath(a)}" data-link>
      ${a.type === 'font' ? html`<span class="th" aria-hidden="true"></span>` : html`<img class="th" src="${thumbUrl(a)}" alt="" />`}
      <span><span class="t">${a.title}</span><br /><span class="m">${typeLabel(a.type)}${a.variant ? ` · ${a.variant}` : ''}</span></span></a>`)}
      <a id="sg-all" role="option" aria-selected="false" class="all" href="#ba-h" data-show-all>${items.length ? `See all results for “${q}”` : `No quick matches. Show results for “${q}”`}</a>`);
    box.hidden = false; input.setAttribute('aria-expanded', 'true');
  };
  const all = () => { close(); showBrowse(); };
  input.addEventListener('input', debounce(show, 60));
  input.addEventListener('keydown', (e) => {
    const opts = $$('[role=option]', box);
    if (box.hidden || !opts.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
      opts.forEach((o, i) => o.setAttribute('aria-selected', String(i === sel)));
      input.setAttribute('aria-activedescendant', opts[sel].id);
    } else if (e.key === 'Enter' && sel >= 0) { e.preventDefault(); if (opts[sel].hasAttribute('data-show-all')) all(); else go(opts[sel].getAttribute('href')); }
    else if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  box.addEventListener('click', (e) => { if (e.target.closest('[data-show-all]')) { e.preventDefault(); all(); } });
  form.addEventListener('submit', (e) => { e.preventDefault(); input.dispatchEvent(new Event('search-now')); all(); });
}

/** Personal collection cards (cover: the first asset in it). `all`: the catalogue, to find covers. */
function myCollectionCards(cols, all) {
  const byId = new Map(all.map((a) => [a.id, a]));
  return html`<ul class="grid" aria-label="Your collections">${cols.map((c) => {
    const cover = c.asset_ids.map((id) => byId.get(id)).find((a) => a && (a.has_thumb || a.type === 'font'));
    return html`<li><a class="tile" href="/my-collections/${c.id}" data-link>
      ${cover ? thumbHtml(cover) : html`<div class="thumb"><span class="placeholder">Empty for now</span></div>`}
      <span class="meta"><span class="t">${c.name}</span><span class="s">${plural(c.count, 'asset')}</span></span></a></li>`;
  })}</ul>`;
}

// ---------- browse (category, search, collection) ----------
const LIGHT = ['paper', 'white', 'off-white', 'lichen', 'photo-light'];
const DARK = ['dark-green', 'off-black', 'black', 'photo-dark'];
function readParams() {
  const p = new URLSearchParams(location.search);
  const list = (k) => (p.get(k) || '').split(',').filter(Boolean);
  let view = p.get('view');
  if (!view) { try { view = localStorage.getItem('view') || 'grid'; } catch { view = 'grid'; } }
  return { q: p.get('q') || '', type: list('type'), bg: p.get('bg') || '', color: list('color'), o: list('o'), col: list('col'), tag: list('tag'), fmt: list('fmt'), people: p.get('people') || '', recent: p.get('recent') === '1' ? '1' : '', sort: p.get('sort') || '', view };
}
function writeParams(f) {
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  for (const k of ['type', 'color', 'o', 'col', 'tag', 'fmt']) if (f[k].length) p.set(k, f[k].join(','));
  if (f.bg) p.set('bg', f.bg);
  if (f.people) p.set('people', f.people);
  if (f.recent) p.set('recent', '1');
  if (f.sort) p.set('sort', f.sort);
  if (state.vertical) p.set('v', state.vertical);
  const s = p.toString();
  history.replaceState(null, '', location.pathname + (s ? `?${s}` : ''));
}
function applyFilters(base, f, skip = '') {
  let out = base;
  if (f.q) out = search(out, f.q);
  if (skip !== 'type' && f.type.length) out = out.filter((a) => f.type.includes(a.type));
  if (skip !== 'bg' && f.bg) out = out.filter((a) => (a.best_on || []).some((b) => (f.bg === 'dark' ? DARK : LIGHT).includes(b)));
  if (skip !== 'color' && f.color.length) out = out.filter((a) => (a.colors || []).some((c) => f.color.includes(c.name)));
  if (skip !== 'o' && f.o.length) out = out.filter((a) => f.o.includes(a.orientation));
  if (skip !== 'col' && f.col.length) out = out.filter((a) => (a.collections || []).some((c) => f.col.includes(c)));
  if (skip !== 'tag' && f.tag.length) out = out.filter((a) => f.tag.every((t) => (a.tags || []).includes(t)));
  if (skip !== 'fmt' && f.fmt.length) out = out.filter((a) => f.fmt.includes(fmtLabel(a.format)));
  if (skip !== 'people' && f.people === 'none') out = out.filter((a) => !a.contains_minors);
  if (skip !== 'recent' && f.recent) out = out.filter((a) => isRecent(a));
  return out;
}
function facetCounts(list, key) {
  const m = new Map();
  for (const a of list) for (const v of key(a)) if (v) m.set(v, (m.get(v) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

async function browse({ fixedType = null, fixedCol = null, fixedIds = null, title, intro, crumbs, eyebrow, actions = '', lead = '' }) {
  await loadCatalog();
  render(main, html`<div class="wrap">
    ${crumbs ? html`<ol class="crumbs" aria-label="Breadcrumb">${crumbs.map(([h, l]) => html`<li>${h ? html`<a href="${h}" data-link>${l}</a>` : l}</li>`)}</ol>` : ''}
    <div class="page-head"><div>${eyebrow || state.vertical ? html`<p class="eyebrow">${eyebrow || (fixedType && ['logo', 'font', 'colour'].includes(fixedType) ? 'Every vertical' : verticalLabel(state.vertical))}</p>` : ''}<h1>${title}</h1>${intro ? html`<p>${intro}</p>` : ''}</div>${actions}</div>
    ${usageBanner()}
    ${lead}
    <div data-browse></div>
  </div>`);
  await browseInto($('[data-browse]', main), { fixedType, fixedCol, fixedIds, title });
}

/** The browse UI (search, filters, sort incl. Recently added, grid/list) inside `box`: pages and the home page. */
async function browseInto(box, { fixedType = null, fixedCol = null, fixedIds = null, title, embedded = false, searchEl = null }) {
  const all = await loadCatalog();
  const assets = fixedIds ? all.filter((a) => fixedIds.includes(a.id)) : inView(all);
  const base = assets.filter((a) => (!fixedType || a.type === fixedType) && (!fixedCol || (a.collections || []).includes(fixedCol)));
  const vNote = !fixedIds && state.vertical && state.vertical !== ALL && !(fixedType && ['logo', 'font', 'colour'].includes(fixedType));
  const f = readParams();
  const showMoreTags = { open: false };
  render(box, html`<div class="browse">
      <aside class="filters" data-filters aria-label="Filters"></aside>
      <div>
        <div class="toolbar">
          ${searchEl ? html`<span class="tb-spacer"></span>` : html`<div class="search-in grow">${ICON.search}<label class="sr" for="in-q">Search${fixedType ? ` ${TYPES[fixedType].label.toLowerCase()}` : embedded ? ' the library' : ''}</label><input id="in-q" type="search" value="${f.q}" placeholder="${fixedType === 'photo' ? 'Search photos: school, concert, bag…' : fixedType === 'logo' ? 'Search logos: lichen, dark, wordmark…' : 'Find a logo, font or photo…'}" autocomplete="off" /></div>`}
          <button type="button" class="btn filter-btn" data-open-filters aria-expanded="false">${ICON.filter} Filters</button>
          <label class="sr" for="sort">Sort</label>
          <select id="sort" class="input" data-sort>
            ${f.q ? html`<option value="relevance">Best match</option>` : ''}
            ${SORTS.map(([k, l]) => html`<option value="${k}">${l}</option>`)}
          </select>
          <div class="seg" role="group" aria-label="Layout">
            <button type="button" data-view="grid" aria-pressed="${String(f.view !== 'list')}" aria-label="Grid">${ICON.grid}</button>
            <button type="button" data-view="list" aria-pressed="${String(f.view === 'list')}" aria-label="List">${ICON.list}</button>
          </div>
        </div>
        <div class="active-filters" data-active></div>
        <p class="result-count" data-count aria-live="polite"></p>
        <div data-results></div>
      </div>
    </div>`);
  const sortSel = $('[data-sort]', box);
  const qInput = searchEl || $('#in-q', box); // on the home page, the header's search drives Browse assets
  sortSel.value = f.sort || (f.q ? 'relevance' : 'popular');

  const update = ({ keepFocus = true } = {}) => {
    const activeId = keepFocus && document.activeElement && document.activeElement.id;
    writeParams(f);
    const list = sortBy(applyFilters(base, f), f.sort || (f.q ? 'relevance' : 'popular'));
    // Facets (each counted with the other filters applied)
    const facet = (key, label, entries, { name = (v) => v, multi = true } = {}) => {
      if (!entries.length) return '';
      // Tags are for finding things, not for reading (owner, 19 Dec 2026): the list stays folded, showing only the
      // tags someone picked, until they ask for it.
      const shown = key === 'tag' && !showMoreTags.open ? entries.filter(([v]) => f.tag.includes(v)) : entries;
      return html`<div class="facet"><h3 id="fh-${key}">${label}</h3><div role="group" aria-labelledby="fh-${key}">
        ${shown.map(([v, n]) => {
          const on = multi ? f[key].includes(v) : f[key] === v;
          const id = `f-${key}-${String(v).replace(/[^\w-]/g, '_')}`;
          return html`<label for="${id}"><input id="${id}" type="${multi ? 'checkbox' : 'radio'}" name="f-${key}" data-facet="${key}" value="${v}" ${on ? 'checked' : ''} /> ${name(v)} <span class="n">${n}</span></label>`;
        })}
        ${key === 'tag' && (showMoreTags.open || entries.length > shown.length) ? html`<button type="button" class="more" data-more-tags aria-expanded="${String(showMoreTags.open)}">${showMoreTags.open ? 'Hide tags' : `Show tags (${entries.length})`}</button>` : ''}
        ${!multi && f[key] ? html`<button type="button" class="more" data-clear-facet="${key}">Any</button>` : ''}
      </div></div>`;
    };
    const ex = (k) => applyFilters(base, f, k);
    const bgEntries = [['light', ex('bg').filter((a) => (a.best_on || []).some((b) => LIGHT.includes(b))).length], ['dark', ex('bg').filter((a) => (a.best_on || []).some((b) => DARK.includes(b))).length]].filter((e) => e[1]);
    const colName = (id) => (state.collections.find((c) => c.id === id) || {}).name || 'Collection';
    const minors = ex('people').filter((a) => !a.contains_minors).length;
    const recent = ex('recent').filter((a) => isRecent(a)).length;
    render($('[data-filters]', box), html`<h2>Filters</h2>
      ${facet('recent', 'Added', recent ? [['1', recent]] : [], { multi: false, name: () => `Recently added (last ${RECENT_DAYS} days)` })}
      ${!fixedType ? facet('type', 'Type', facetCounts(ex('type'), (a) => [a.type]), { name: typeLabel }) : ''}
      ${facet('bg', 'Works on', bgEntries, { multi: false, name: (v) => (v === 'dark' ? 'Dark backgrounds' : 'Light backgrounds') })}
      ${facet('color', 'Colour', facetCounts(ex('color'), (a) => (a.colors || []).map((c) => c.name)))}
      ${facet('o', 'Orientation', facetCounts(ex('o'), (a) => [a.orientation]), { name: (v) => v[0].toUpperCase() + v.slice(1) })}
      ${!fixedCol ? facet('col', 'Collection', facetCounts(ex('col'), (a) => a.collections || []), { name: colName }) : ''}
      ${facet('tag', 'Tags', facetCounts(ex('tag'), (a) => a.tags || []))}
      ${facet('fmt', 'Format', facetCounts(ex('fmt'), (a) => [fmtLabel(a.format)]))}
      ${base.some((a) => a.contains_minors) ? facet('people', 'People', minors ? [['none', minors]] : [], { multi: false, name: () => 'No students in photo' }) : ''}
      <button type="button" class="btn primary close-filters" data-close-filters hidden>Show ${plural(list.length, 'result')}</button>`);
    const active = [];
    if (f.q) active.push(['q', f.q, `“${f.q}”`]);
    if (f.recent) active.push(['recent', f.recent, 'Recently added']);
    for (const k of ['type', 'color', 'o', 'col', 'tag', 'fmt']) for (const v of f[k]) active.push([k, v, k === 'col' ? colName(v) : k === 'type' ? typeLabel(v) : v]);
    if (f.bg) active.push(['bg', f.bg, f.bg === 'dark' ? 'Dark backgrounds' : 'Light backgrounds']);
    if (f.people) active.push(['people', f.people, 'No students']);
    render($('[data-active]', box), html`${active.map(([k, v, l]) => html`<button type="button" class="chip" data-remove="${k}" data-v="${v}" aria-label="Remove filter ${l}">${l} <span class="x" aria-hidden="true">×</span></button>`)}
      ${active.length > 1 ? html`<button type="button" class="chip" data-clear-all>Clear all</button>` : ''}`);
    render($('[data-count]', box), html`${plural(list.length, fixedType === 'font' ? 'family' : 'asset', fixedType === 'font' ? 'families' : 'assets')}${f.q ? ` for “${f.q}”` : ''}${vNote
      ? html` in ${verticalLabel(state.vertical)} · <button type="button" class="link" data-setv-all>Show every vertical</button>` : ''}`);
    render($('[data-results]', box), list.length ? grid(list, { view: f.view, label: title })
      : base.length ? html`<div class="empty"><h2>Nothing matches${f.q ? ` “${f.q}”` : ''}</h2><p>Try fewer filters or other words. Still missing? Ask the brand team for it.</p>
          <p><button type="button" class="btn" data-clear-all>Clear filters</button> <button type="button" class="btn primary" data-request-q>Request this asset</button></p></div>`
        : html`<div class="empty"><h2>${fixedIds ? 'Nothing in this collection yet' : 'The library is being filled'}</h2><p>${fixedIds ? 'Choose “Add to my collection” on any asset to add it here.' : 'Logos, fonts and photos appear here as soon as the brand team publishes them.'}</p></div>`);
    $('[data-close-filters]', box).hidden = !$('[data-filters]', box).classList.contains('open');
    if (f.q) (keepFocus ? logSearch : logSearchNow)(f.q, list.length);
    if (activeId && document.getElementById(activeId) && document.activeElement !== document.getElementById(activeId)) document.getElementById(activeId).focus();
  };

  const root = box.firstElementChild;
  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-facet]')) {
      const k = t.dataset.facet;
      if (Array.isArray(f[k])) f[k] = t.checked ? [...new Set([...f[k], t.value])] : f[k].filter((v) => v !== t.value);
      else f[k] = t.checked ? t.value : '';
      update();
    }
    if (t.matches('[data-sort]')) { f.sort = t.value; update(); }
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.remove) { const k = b.dataset.remove; if (Array.isArray(f[k])) f[k] = f[k].filter((v) => v !== b.dataset.v); else f[k] = ''; if (k === 'q') qInput.value = ''; update({ keepFocus: false }); qInput.focus(); }
    if (b.hasAttribute('data-clear-all')) { Object.assign(f, { q: '', type: [], bg: '', color: [], o: [], col: [], tag: [], fmt: [], people: '', recent: '' }); qInput.value = ''; update({ keepFocus: false }); qInput.focus(); }
    if (b.dataset.clearFacet) { f[b.dataset.clearFacet] = ''; update(); }
    if (b.hasAttribute('data-more-tags')) { showMoreTags.open = !showMoreTags.open; update(); }
    if (b.dataset.view) { f.view = b.dataset.view; try { localStorage.setItem('view', f.view); } catch { /* ignore */ } $$('[data-view]', box).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); update(); }
    if (b.hasAttribute('data-request-q')) openRequestDialog({ q: f.q, type: fixedType });
    if (b.hasAttribute('data-setv-all')) chooseVertical(ALL);
    if (b.hasAttribute('data-open-filters')) { $('[data-filters]', box).classList.add('open'); b.setAttribute('aria-expanded', 'true'); update(); const first = $('[data-filters] input', box); if (first) first.focus(); }
    if (b.hasAttribute('data-close-filters')) { $('[data-filters]', box).classList.remove('open'); $('[data-open-filters]', box).setAttribute('aria-expanded', 'false'); update(); $('[data-open-filters]', box).focus(); }
  });
  const onQ = () => { f.q = qInput.value.trim(); if (f.q && !f.sort) sortSel.value = 'relevance'; update(); };
  qInput.addEventListener('input', debounce(onQ, 120));
  qInput.addEventListener('search-now', onQ);
  keyboardGrid(root);
  update({ keepFocus: false });
}

async function categoryView(path) {
  const hit = typeByPath(path);
  if (!hit) return notFoundView();
  const [key, t] = hit;
  await loadCatalog();
  if (key === 'colour') return coloursView();
  if (!t.live && !inView(state.catalog).some((a) => a.type === key)) {
    render(main, html`<div class="wrap"><ol class="crumbs" aria-label="Breadcrumb"><li><a href="/" data-link>Library</a></li><li>${t.label}</li></ol>
      <div class="empty section"><p class="eyebrow">${state.vertical && state.vertical !== ALL ? `Nothing in ${verticalLabel(state.vertical)} yet` : 'Coming soon'}</p><h1>${t.label}</h1><p>${t.blurb} The brand team is preparing them; they'll appear here once approved.</p>
      <p><button type="button" class="btn primary" data-req>Request something specific</button> <a class="btn" href="/" data-link>Back to the library</a></p></div></div>`);
    $('[data-req]', main).addEventListener('click', () => openRequestDialog({ type: key }));
    return;
  }
  const intro = { logo: 'Every approved colourway of the Yondr wordmark. Open one to see which backgrounds it suits, its colour codes and how to use it.', font: 'Yondr\'s brand typefaces, Exposure and Milling, and how we use them. Below them, the open-licence fonts you can try and download.', photo: 'Approved photography. Each photo shows its credit, where it may be used and any consent notes. Download it at exactly the size you need.' }[key] || t.blurb;
  await browse({ fixedType: key, title: t.label, intro, crumbs: [['/', 'Library'], [null, t.label]], lead: key === 'font' ? brandType() : '' });
}

// ---------- the brand type hierarchy (Yondr Brand Guidelines, Typography: Type Hierarchy) ----------
// Drawn in the brand fonts themselves (/yondr-type.css, served after the sign-in). Exposure and Milling (205TF) are licensed:
// shown here, never offered for download (owner's decision, 11 Dec 2026; overyondr-website-v1 handbook 10 and 13).
const TYPE_LEVELS = [
  ['00', 'Logo', 'The official logo files, never typeset', null],
  ['01', 'H1', 'Exposure [-20]', ['yt-h1 bt-h1', 'Off We Go']],
  ['02', 'H2', 'Milling Triplex 1.5mm', ['yt-h2 bt-h2', 'The good stuff happens when you stop planning for it.']],
  ['03', 'Sub head, eyebrow', 'Exposure [-50]', ['yt-eyebrow bt-eyebrow', 'Turn off']],
  ['04', 'Body copy', 'Milling Triplex 1mm', ['yt-body bt-body', 'Putting your phone in a pouch is like coming-to. You tuck the digital chaos away and step into a sanctuary where nothing comes between you and everything else.']],
  ['', 'Buttons', 'Exposure [-50]', ['btn lichen bt-button', 'Learn More']],
];
function brandType() {
  return html`<section class="section brand-type" aria-labelledby="bt-h">
    <h2 id="bt-h">Brand type: Exposure and Milling</h2>
    <p class="muted">Our typography pairs Exposure and Milling from 205TF. The font files are licensed, so they aren't offered for download here.</p>
    <ol class="bt-levels">${TYPE_LEVELS.map(([n, name, spec, sample]) => html`<li class="card bt-level">
      <p class="bt-spec"><b>${n ? `${n} ` : ''}${name}</b><span>${spec}</span></p>
      ${sample && sample[0].startsWith('btn') ? html`<span class="${sample[0]}">${sample[1]}</span>` : sample ? html`<p class="${sample[0]}">${sample[1]}</p>` : html`<p class="bt-logo"><a href="/c/logos" data-link>See the logos</a></p>`}
    </li>`)}</ol>
  </section>
  <h2 class="section">Open-licence fonts to download</h2>`;
}
async function searchView() {
  const q = new URLSearchParams(location.search).get('q') || '';
  await browse({ title: q ? 'Search results' : 'All assets', crumbs: [['/', 'Library'], [null, q ? 'Search' : 'All assets']] });
}

// ---------- colours (the brand palette; universal) ----------
async function coloursView() {
  const more = inView(state.catalog || []).filter((a) => a.type === 'colour');
  render(main, html`<div class="wrap"><ol class="crumbs" aria-label="Breadcrumb"><li><a href="/" data-link>Library</a></li><li>Colours</li></ol>
    <div class="page-head"><div><p class="eyebrow">Every vertical</p><h1>Colours</h1><p>The Yondr brand colours. Select a code to copy it.</p></div></div>
    <ul class="palette" aria-label="Brand colours">${BRAND_COLOURS.map((c) => html`<li class="card swatch-card">
      <span class="sw-big" data-bg="${c.hex}" aria-hidden="true"></span>
      <h2 class="h3">${c.name}</h2>
      <div class="codes"><button type="button" class="code-btn" data-copy="${c.hex}" aria-label="Copy ${c.name} HEX ${c.hex}">HEX ${c.hex}</button><button type="button" class="code-btn" data-copy="${c.rgb}" aria-label="Copy ${c.name} RGB ${c.rgb}">RGB ${c.rgb}</button></div>
    </li>`)}</ul>
    <p class="small muted section">CMYK and Pantone values aren't in the library yet: ask the brand team (<a href="mailto:marketing@overyondr.com">marketing@overyondr.com</a>).</p>
    ${more.length ? html`<section class="section" aria-labelledby="mc-h"><h2 id="mc-h">More colour assets</h2>${grid(more, { label: 'Colour assets' })}</section>` : ''}
  </div>`);
  main.firstElementChild.addEventListener('click', (e) => { const b = e.target.closest('[data-copy]'); if (b) copyText(b.dataset.copy, `${b.dataset.copy} copied`); });
}

// ---------- collections ----------
function collectionCards(cols) {
  return html`<ul class="grid" aria-label="Collections">${cols.map((c) => html`<li><a class="tile" href="/collections/${c.slug}" data-link>
    <div class="thumb ${c.cover && c.cover.vector ? `contain ${bgClass({ type: 'logo', is_vector: true, best_on: c.cover.best_on })}` : c.cover && isDocument(c.cover) ? 'doc' : c.type_hint === 'font' ? 'bg-off-white' : ''}">${c.cover ? html`<img src="/files/a/${c.cover.id}/thumb${c.cover.v ? `?v=${c.cover.v}` : ''}" alt="" loading="lazy" />` : c.type_hint === 'font' && c.count ? html`<span class="font-spec" aria-hidden="true">Aa</span>` : html`<span class="placeholder">${c.count ? '' : 'Empty for now: assets appear here once imported'}</span>`}</div>
    <span class="meta"><span class="t">${c.name}</span><span class="s">${plural(c.count, 'asset')}${c.type_hint ? ` · ${TYPES[c.type_hint] ? TYPES[c.type_hint].label : c.type_hint}` : ''}</span></span></a></li>`)}</ul>`;
}
async function collectionsView() {
  await loadCatalog();
  const cols = collectionsInView();
  render(main, html`<div class="wrap"><ol class="crumbs" aria-label="Breadcrumb"><li><a href="/" data-link>Library</a></li><li>Curated collections</li></ol>
    <div class="page-head"><div>${state.vertical ? html`<p class="eyebrow">${verticalLabel(state.vertical)}</p>` : ''}<h1>Curated collections</h1><p>The brand team's sets: approved shoots, themes and brand essentials. Your own are in <a href="/my-collections" data-link>My collections</a>.</p></div>
    ${can('contributor') ? html`<button type="button" class="btn" data-new-col>${ICON.plus} New collection</button>` : ''}</div>
    ${cols.length ? collectionCards(cols) : html`<div class="empty"><h2>No collections yet</h2></div>`}</div>`);
  const nb = $('[data-new-col]', main);
  if (nb) nb.addEventListener('click', async () => { (await import('./js/manage.js')).collectionDialog(null, () => { invalidate(); route(); }); });
}
async function collectionView(slug) {
  await loadCatalog();
  const c = state.collections.find((x) => x.slug === slug);
  if (!c) return notFoundView();
  const crumbs = [['/', 'Library'], ['/collections', 'Curated collections'], [null, c.name]];
  // Flyers and documents only (e.g. design options to choose from): the compare view, large and side by side.
  const options = inView(state.catalog).filter((a) => (a.collections || []).includes(c.id)).sort((x, y) => (x.sort ?? 0) - (y.sort ?? 0) || x.title.localeCompare(y.title));
  if (compareFits(options)) {
    render(main, html`<div class="wrap"><ol class="crumbs" aria-label="Breadcrumb">${crumbs.map(([h, l]) => html`<li>${h ? html`<a href="${h}" data-link>${l}</a>` : l}</li>`)}</ol>
      <div class="page-head"><div><p class="eyebrow">Collection</p><h1>${c.name}</h1>${c.description ? html`<p>${c.description}</p>` : ''}</div></div>
      ${usageBanner()}
      ${compareHtml(options)}</div>`);
    bindCompare($('[data-compare]', main), options);
  } else await browse({ fixedCol: c.id, title: c.name, intro: c.description, eyebrow: 'Collection', crumbs });
  if (can('admin')) {
    const head = $('.page-head', main);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn'; b.textContent = 'Edit collection';
    b.addEventListener('click', async () => (await import('./js/manage.js')).collectionDialog(c, () => { invalidate(); route(); }));
    head.appendChild(b);
  }
  if (c.rights_default || c.people_note_default) {
    const note = document.createElement('div');
    note.className = 'banner green';
    render(note, html`${ICON.info}<p>${c.rights_default ? html`<b>Usage:</b> ${c.rights_default} ` : ''}${c.people_note_default ? html`<br /><b>People:</b> ${c.people_note_default}` : ''}</p>`);
    $('.page-head', main).after(note);
  }
}

// ---------- personal collections ----------
async function myCollectionsView() {
  const [all, mine] = await Promise.all([loadCatalog(), loadMine(true)]);
  render(main, html`<div class="wrap"><ol class="crumbs" aria-label="Breadcrumb"><li><a href="/" data-link>Library</a></li><li>My collections</li></ol>
    <div class="page-head"><div><h1>My collections</h1><p>Your own sets of assets, to find them again easily. Only you see them.</p></div>
      <button type="button" class="btn" data-new-mine>${ICON.plus} New collection</button></div>
    ${mine.length ? myCollectionCards(mine, all) : html`<div class="empty"><h2>No collections yet</h2><p>Choose <b>Add to my collection</b> on any asset (or in a tile's menu) to start one.</p><a class="btn primary" href="/" data-link>Browse the library</a></div>`}
    <p class="small muted section">Looking for the brand team's curated sets? <a href="/collections" data-link>Curated collections</a></p></div>`);
  $('[data-new-mine]', main).addEventListener('click', () => {
    const { dlg, close } = openDialog(html`<form class="dlg"><div class="dlg-head"><div><p class="eyebrow">My collections</p><h2 id="nm-h">New collection</h2></div>${closeX}</div>
      <div class="field"><label for="nm-name">Name</label><input id="nm-name" class="input" name="name" required maxlength="80" placeholder="e.g. Pitch deck images" /></div>
      <div class="dlg-foot"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Create</button></div></form>`, { labelledBy: 'nm-h' });
    $('form', dlg).addEventListener('submit', async (e) => {
      e.preventDefault();
      try { const r = await api('my/collections', { method: 'POST', body: { name: e.target.name.value } }); close(); go(`/my-collections/${r.id}`); } catch (err) { showError(err); }
    });
  });
}
async function myCollectionView(id) {
  const mine = await loadMine(true);
  const c = mine.find((x) => x.id === id);
  if (!c) return notFoundView();
  await browse({ fixedIds: c.asset_ids, title: c.name, eyebrow: 'My collection', intro: 'Only you see this collection.', crumbs: [['/', 'Library'], ['/my-collections', 'My collections'], [null, c.name]],
    actions: html`<div class="chips"><button type="button" class="btn" data-rename>Rename</button><button type="button" class="btn danger" data-archive-mine>Remove collection</button></div>` });
  $('[data-rename]', main).addEventListener('click', () => {
    const { dlg, close } = openDialog(html`<form class="dlg"><div class="dlg-head"><div><p class="eyebrow">My collection</p><h2 id="rn-h">Rename</h2></div>${closeX}</div>
      <div class="field"><label for="rn-name">Name</label><input id="rn-name" class="input" name="name" required maxlength="80" value="${c.name}" /></div>
      <div class="dlg-foot"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></div></form>`, { labelledBy: 'rn-h' });
    $('form', dlg).addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api(`my/collections/${c.id}`, { method: 'PATCH', body: { name: e.target.name.value } }); close(); toast('Renamed.'); route(); } catch (err) { showError(err); }
    });
  });
  $('[data-archive-mine]', main).addEventListener('click', async () => {
    if (!(await confirmDialog('Remove this collection?', 'It disappears from your collections. The assets stay in the library.', { ok: 'Remove', danger: true }))) return;
    try { await api(`my/collections/${c.id}`, { method: 'PATCH', body: { archive: true } }); toast('Collection removed.'); go('/my-collections'); } catch (err) { showError(err); }
  });
}

// ---------- my downloads ----------
async function downloadsView() {
  const { downloads } = await api('downloads/mine');
  render(main, html`<div class="wrap"><div class="page-head"><div><h1>My downloads</h1><p>Everything you've downloaded, newest first. Open an asset to download it again.</p></div></div>
    ${downloads.length ? html`<div class="tablewrap" tabindex="0" role="region" aria-label="Your downloads"><table><caption class="sr">Your downloads</caption><thead><tr><th scope="col"><span class="sr">Preview</span></th><th scope="col">Asset</th><th scope="col">What</th><th scope="col">When</th><th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody>
      ${downloads.map((d) => html`<tr><td>${d.available && d.has_thumb && d.type !== 'font' ? html`<img class="th ${d.is_vector ? 'contain' : ''}" src="/files/a/${d.asset_id}/thumb?v=${d.v || ''}" alt="" loading="lazy" />` : ''}</td>
        <td>${d.available ? html`<a href="/a/${d.asset_id}" data-link><b>${d.title}</b></a>` : html`<b>${d.title}</b> <span class="pill">No longer available</span>`}<br /><span class="small muted">${typeLabel(d.type)}</span></td>
        <td>${d.kind === 'original' ? 'Original file' : d.kind === 'zip' ? 'Font family (ZIP)' : d.kind === 'file' ? `${(d.format || 'file').toUpperCase()} file` : html`${d.preset ? `${d.preset} · ` : ''}${d.width && d.height ? `${d.width}×${d.height}` : ''} ${(d.format || '').toUpperCase()}`}${d.bytes ? html`<br /><span class="small muted">${fmtBytes(d.bytes)}</span>` : ''}</td>
        <td class="nowrap">${fmtDate(d.at)}<br /><span class="small muted">${fmtAgo(d.at)}</span></td>
        <td>${d.available ? html`<a class="btn sm" href="/a/${d.asset_id}" data-link>Open</a>` : ''}</td></tr>`)}
    </tbody></table></div>` : html`<div class="empty"><h2>Nothing downloaded yet</h2><p>Find a logo, font or photo and download it: it'll be listed here.</p><a class="btn primary" href="/" data-link>Browse the library</a></div>`}</div>`);
}

// ---------- you (the picture at the foot of the sidebar): who you are, Email settings in place, your pages, Sign out ----------
async function meView() {
  const me = state.me; const c = me.counts || {};
  render(main, html`<div class="wrap"><div class="page-head me-head">
      ${raw(window.YondrAvatar ? window.YondrAvatar.html(me.email, { name: displayName(me), size: 'lg' }) : '')}
      <div><h1>${displayName(me)}</h1><p>${ROLE_LABEL[me.role]} · ${me.email}</p></div></div>
    <section class="section me-email" id="email" aria-labelledby="email-h" data-email-slot><p class="muted">Loading Email settings…</p></section>
    <h2 class="h3">Your pages</h2>
    <ul class="me-links" aria-label="Your pages">
      <li><a class="y-card y-card--link" href="/downloads" data-link>${ICON.download} My downloads</a></li>
      <li><a class="y-card y-card--link" href="/requests" data-link>${ICON.chat} My requests</a></li>
      <li><a class="y-card y-card--link" href="/my-collections" data-link>${ICON.bookmark} My collections</a></li>
      ${can('contributor') ? html`<li><a class="y-card y-card--link" href="/manage" data-link>${ICON.upload} ${can('admin') ? 'Review & manage' : 'My uploads'}${(can('admin') ? c.review : c.my_drafts) ? html` <span class="count">${can('admin') ? c.review : c.my_drafts}</span>` : ''}</a></li>` : ''}
    </ul>
    <p><a class="btn" href="${SIGN_OUT()}">Sign out</a></p></div>`);
  const slot = $('[data-email-slot]', main);
  await (await import('./js/notifications.js')).emailSettingsPanel(slot);
  if (location.hash === '#email' && slot.isConnected) slot.scrollIntoView({ block: 'start' }); // emails link here
}

// ---------- requests ----------
function openRequestDialog({ q = '', type = null } = {}) {
  const { dlg, close } = openDialog(html`<form class="dlg" data-req-form novalidate>
    <div class="dlg-head"><div><p class="eyebrow">Can't find it?</p><h2>Request an asset</h2></div>${closeX}</div>
    <p class="muted">Tell the brand team what you need. They'll see it straight away and reply here (My requests).</p>
    <p class="small muted">Need something new designed, shot or written? <a href="${mrBase()}/new" target="_blank" rel="noopener">Create a marketing request ${ICON.ext}</a> instead.</p>
    <div class="field"><label for="rq-what">What do you need?</label><input id="rq-what" class="input" name="what" required maxlength="300" value="${q ? `${q}` : ''}" placeholder="e.g. Yondr logo lockup with a school's crest" /></div>
    <div class="row2">
      <div class="field"><label for="rq-type">Type</label><select id="rq-type" class="input" name="asset_type"><option value="">Not sure</option>${Object.entries(TYPES).map(([k, t]) => html`<option value="${k}" ${type === k ? 'selected' : ''}>${t.one}</option>`)}</select></div>
      <div class="field"><label for="rq-by">Needed by <span class="muted">(optional)</span></label><input id="rq-by" class="input" type="date" name="needed_by" /></div>
    </div>
    <div class="field"><label for="rq-details">Details <span class="muted">(optional)</span></label><textarea id="rq-details" class="input" name="details" maxlength="3000" placeholder="Where will it be used? Size, format, audience…"></textarea></div>
    <p class="field-error small" role="alert" data-err></p>
    <div class="dlg-foot"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Send request</button></div>
  </form>`, { label: 'Request an asset' });
  dlg.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = Object.fromEntries(fd.entries());
    if (!body.what || body.what.trim().length < 3) { $('[data-err]', dlg).textContent = 'Say what you need (a few words is fine).'; $('#rq-what').focus(); return; }
    body.search_q = q || '';
    try {
      await api('requests', { method: 'POST', body });
      close();
      toast('Request sent to the brand team. Their answer shows in Notifications and My requests.', { action: 'See my requests', onAction: () => go('/requests') });
    } catch (err) { $('[data-err]', dlg).textContent = err.message; }
  });
}
const REQ_STATUS = { open: ['Open', 'warn'], in_progress: ['In progress', 'lichen'], done: ['Done', 'ok'], declined: ['Declined', 'danger'] };
// Marketing Requests (requests.overyondrdev.com): where new work is asked for. The library's requests stay here; the
// server gives each one a link to a new marketing request of the closest type (src/library.js marketingRequestUrl).
const mrBase = () => (state.me && state.me.links && state.me.links.marketing_requests) || 'https://requests.overyondrdev.com';
async function requestsView() {
  const all = new URLSearchParams(location.search).get('all') === '1' && can('admin');
  const { requests } = await api(`requests${all ? '?scope=all' : ''}`);
  render(main, html`<div class="wrap"><div class="page-head"><div><h1>${all ? 'Asset requests' : 'My requests'}</h1><p>${all ? 'What colleagues asked for. Answer them, mark progress, and link the asset when it\'s in the library.' : 'Assets you asked the brand team for, and their answers.'}</p></div>
    <div class="chips">${can('admin') ? html`<a class="chip" href="/requests" data-link aria-pressed="${String(!all)}">Mine</a><a class="chip" href="/requests?all=1" data-link aria-pressed="${String(all)}">Everyone's</a>` : ''}<button type="button" class="btn primary" data-new>${ICON.plus} New request</button></div></div>
    ${requests.length ? html`<div class="list" role="list">${requests.map((r) => html`<div class="card" role="listitem" data-rid="${r.id}">
      <div class="title-row"><h2 class="h3">${r.what}</h2><span class="pill ${REQ_STATUS[r.status][1]}">${REQ_STATUS[r.status][0]}</span></div>
      <p class="small muted">${all ? html`${person(r.email, r.name, { size: 'xs' })} · ` : ''}${fmtDate(r.created_at)}${r.asset_type ? ` · ${typeLabel(r.asset_type)}` : ''}${r.needed_by ? html` · <b>needed by ${fmtDate(r.needed_by)}</b>` : ''}${r.search_q ? ` · searched “${r.search_q}”` : ''}</p>
      ${r.details ? html`<p>${r.details}</p>` : ''}
      ${r.response ? html`<div class="banner green"><p><b>Brand team:</b> ${r.response}</p></div>` : ''}
      ${r.asset_id ? html`<p><a class="btn sm" href="/a/${r.asset_id}" data-link>Open the asset</a></p>` : ''}
      ${r.forwarded_ref ? html`<p class="small">In Marketing Requests as <a href="${mrBase()}/requests/${r.forwarded_ref}" target="_blank" rel="noopener">${r.forwarded_ref} ${ICON.ext}</a></p>`
        : r.status === 'open' || r.status === 'in_progress' ? html`<p class="small muted">Needs to be made? <a href="${r.marketing_request_url}" target="_blank" rel="noopener" data-mr>Create a marketing request ${ICON.ext}</a></p>` : ''}
      ${all ? html`<form class="row2" data-answer="${r.id}">
        <div class="field"><label for="st-${r.id}">Status</label><select id="st-${r.id}" class="input" name="status">${Object.entries(REQ_STATUS).map(([k, [l]]) => html`<option value="${k}" ${r.status === k ? 'selected' : ''}>${l}</option>`)}</select></div>
        <div class="field"><label for="as-${r.id}">Asset link (id) <span class="muted">(optional)</span></label><input id="as-${r.id}" class="input" name="asset_id" value="${r.asset_id || ''}" placeholder="from the asset's address /a/…" /></div>
        <div class="field"><label for="mr-${r.id}">Marketing request ref <span class="muted">(optional)</span></label><input id="mr-${r.id}" class="input" name="forwarded_ref" value="${r.forwarded_ref || ''}" maxlength="40" placeholder="e.g. MR-1042, if it went to Marketing Requests" /></div>
        <div class="field" data-span><label for="rp-${r.id}">Reply</label><textarea id="rp-${r.id}" class="input" name="response">${r.response}</textarea></div>
        <div><button class="btn primary sm" type="submit">Save</button></div></form>` : ''}
    </div>`)}</div>` : html`<div class="empty"><h2>No requests ${all ? 'yet' : 'from you yet'}</h2><p>Can't find an asset? Ask for it and the brand team will see it.</p></div>`}</div>`);
  $('[data-new]', main).addEventListener('click', () => openRequestDialog({}));
  $$('[data-answer]', main).forEach((form) => form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(form).entries());
    try { await api(`requests/${form.dataset.answer}`, { method: 'PATCH', body }); toast('Saved.'); await loadMe(); refreshShell(); route(); } catch (err) { showError(err); }
  }));
}

function notFoundView() {
  render(main, html`<div class="wrap"><div class="empty section"><h1>Page not found</h1><p>That page doesn't exist, or the link is out of date.</p><a class="btn primary" href="/" data-link>Back to the library</a></div></div>`);
}

// ---------- start ----------
Object.assign(hooks, { go, route, startTour, request: openRequestDialog, refreshHeader: async () => { await loadMe(); refreshShell(); }, usageBanner });
(async () => {
  try {
    await loadMe();
    renderShell();
    await route();
    makeTour();
    if (tour && !$('dialog[open]')) tour.auto();
  } catch (e) {
    showError(e);
    render(main, html`<div class="wrap"><div class="empty section"><h1>Can't load the Asset Library</h1><p>${e.message}</p><button class="btn primary" type="button" data-retry>Try again</button></div></div>`);
    $('[data-retry]', main).addEventListener('click', () => location.reload());
  }
})();
// Silence unused-import lint in some editors (BACKGROUNDS, applyStyles, esc, STATUS_LABEL are used by other modules).
void BACKGROUNDS; void applyStyles; void esc; void STATUS_LABEL;
