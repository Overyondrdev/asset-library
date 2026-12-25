// Asset review: the review viewer on an asset page (owner's request, 7 Dec 2026: "Users need to be able to click on a
// specific area and leave feedback … see the feedback that's been left and then comment on it … avatars on the asset
// … agree or disagree … a world class asset feedback system"; reworked after the owner's review, 8 Dec 2026: "People
// should intuitively know how to collaborate and leave feedback"). README "Asset review".
//
// One conversation place: the comments panel (a bottom sheet on phones). Clicking a marker on the asset or a card in the
// panel opens that thread IN THE PANEL, with the reply box always visible at its bottom. The asset is the canvas: a click
// opens a small composer anchored to the spot (drag, or the Area tool, marks an area); markers are calm avatars with a
// number; the status of a comment is one chip with a menu, and Resolve is the one primary action. Data lives in the
// feedback tool (the master archive), through js/review-api.js; who sees and may do what is decided there.
// CSP-clean: no inline styles in markup (positions are set through the CSSOM), no inline scripts. No animation loops.
import { $, $$, closeX, confirmDialog, hooks, html, openDialog, raw, render, state, toast } from './core.js';
import { review as API } from './review-api.js';
import * as M from './review-model.js';
import { agentReport, humanReport, orderChanges, orderReportHtml, orderReportMd, pickItems } from './review-export.js';

const SVG = (d, w = 18) => `<svg class="i" viewBox="0 0 24 24" width="${w}" height="${w}" aria-hidden="true">${d}</svg>`;
const I = {
  comment: SVG('<path d="M4 5h16v11H9l-5 4z"/>'),
  area: SVG('<rect x="4" y="5" width="16" height="13" rx="2" stroke-dasharray="3 2.5"/>'),
  arrow: SVG('<path d="M5 19 19 5M10 5h9v9"/>'),
  pen: SVG('<path d="M4 20c3-1 4-4 7-7l6-6a2 2 0 0 1 3 3l-6 6c-3 3-6 4-7 7"/>'),
  hand: SVG('<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5m0-6a1.5 1.5 0 0 1 3 0v6m0-4a1.5 1.5 0 0 1 3 0v7c0 4-3 6-6 6h-1c-3 0-4-2-6-5l-1.6-2.4a1.5 1.5 0 0 1 2.5-1.6L8 15"/>'),
  minus: SVG('<path d="M5 12h14"/>'), plus: SVG('<path d="M12 5v14M5 12h14"/>'),
  prev: SVG('<path d="m15 18-6-6 6-6"/>'), next: SVG('<path d="m9 18 6-6-6-6"/>'),
  back: SVG('<path d="M15 18 9 12l6-6"/>', 18),
  eye: SVG('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: SVG('<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.6M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7a9.6 9.6 0 0 0 4.4-1"/>'),
  compare: SVG('<path d="M4 5h7v14H4zM13 5h7v14h-7z"/>'),
  chat: SVG('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>'),
  more: SVG('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),
  exportIc: SVG('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/>'),
  close: SVG('<path d="M6 6l12 12M18 6L6 18"/>'),
  caret: SVG('<path d="m7 10 5 5 5-5"/>', 14),
  up: SVG('<path d="M7 10v10H4V10zM7 10l4-7c1.5 0 2.5 1 2.2 2.6L12.6 9H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7"/>', 16),
  down: SVG('<path d="M17 14V4h3v10zM17 14l-4 7c-1.5 0-2.5-1-2.2-2.6l.6-3.4H5a2 2 0 0 1-2-2.3l1.2-7A2 2 0 0 1 6.2 4H17"/>', 16),
  check: SVG('<path d="m5 12 4.5 4.5L19 7"/>', 16),
  at: SVG('<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>', 16),
  person: SVG('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>', 16),
  full: SVG('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  keys: SVG('<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>'),
  flag: SVG('<path d="M5 21V4h11l-2 4 2 4H5"/>'),
  link: SVG('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', 16),
  pin: SVG('<path d="M12 21s-6-5.3-6-11a6 6 0 0 1 12 0c0 5.7-6 11-6 11z"/><circle cx="12" cy="10" r="2"/>', 16),
  forward: SVG('<path d="M5 12h12M13 6l6 6-6 6"/>', 16),
  sparkle: SVG('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>', 16),
  tour: SVG('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01"/>'),
  search: SVG('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 16),
  select: SVG('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>', 16),
  chevron: SVG('<path d="m6 9 6 6 6-6"/>', 16),
};
// Every tool is on the toolbar (owner's second review, 8 Dec 2026: "the tool bar needs all options visible").
const TOOLS = [['comment', 'Comment', 'C', I.comment], ['area', 'Area', 'A', I.area], ['arrow', 'Arrow', 'L', I.arrow], ['pen', 'Highlight', 'P', I.pen], ['hand', 'Pan', 'H', I.hand]];
const TOOL_NAME = Object.fromEntries(TOOLS.map(([k, l]) => [k, l]));
const ZOOMS = [['screen', 'Fit to screen'], ['width', 'Fit width'], ['0.5', '50%'], ['1', '100%'], ['2', '200%'], ['4', '400%']];
const KIND_ITEMS = M.KINDS;
const PAGE_SIZE = 40;
const phone = () => matchMedia('(max-width: 640px)').matches;
const narrow = () => matchMedia('(max-width: 999px)').matches;
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const nameOf = (s) => s || 'A colleague';
// People in the review are drawn with the UI kit's avatar (public/yondr-avatar.js; handbook 13 "UI kit"): brand tints,
// first and last initials. The feedback tool never sends anyone's email address or photo (its privacy rule), so others
// show the initials and stable colour it sends (mapped onto the kit's six tints); the signed-in person (S.me, and their
// own comments) is drawn from their own address, so they see their Google photo where they have one.
const myEmail = () => (state.me && state.me.email) || '';
const kitTint = (h) => (((Number(h) || 0) % 6) + 6) % 6;
const avatar = (p, cls = '', email = '') => (email && globalThis.YondrAvatar
  ? raw(globalThis.YondrAvatar.html(email, { name: (p && p.name) || '', cls: `rv-av ${cls}`.trim() }))
  : html`<span class="y-av rv-av ${cls}" data-tint="${kitTint(p && p.hue)}" aria-hidden="true"><span class="y-av-ini">${(p && p.initials) || '?'}</span></span>`);
const snippet = (s, n = 140) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const setXY = (el, x, y) => { el.style.left = `${x}px`; el.style.top = `${y}px`; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const HINT_KEY = 'rv-hint-seen';
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

/** The one status vocabulary (chips, filters, menus, markers): Open, In progress, Resolved, Won't change. */
const stateOf = M.stateOf;
const stateLabel = (it) => M.STATE_LABEL[stateOf(it)] || M.STATUS[it.status] || it.status;
/** "Waiting for answer from Cy S." (a question asked of the author, not answered yet). */
const waitingText = (it) => (it.mine ? 'Waiting for your answer' : `Waiting for answer from ${it.author_name || 'the author'}`);

/**
 * Mount the review viewer for an asset page. `d` is GET /api/assets/:id (with d.review.versions). Options:
 * publishAsset/afterPublish/assetStatus: the library's side of Publish. (Feedback about the site itself is in the site's
 * footer, never in the review: owner, 8 Dec 2026.)
 */
// start: how the viewer opens (owner, 23 Dec 2026: in review, viewing and commenting lead; once published, viewing,
// downloading and the rules lead and comments step back). { panel, tool, markup }; a ?comment= link always opens the panel.
export function mountReview(host, d, { publishAsset = async () => {}, afterPublish = () => {}, assetStatus = () => d.asset.status, onPage = () => {}, onPanel = () => {}, start = {}, slideOrder = null, pageOrder = null } = {}) {
  const a = d.asset;
  // A deck's pages are slides (owner, 21 Dec 2026: "slide by slide"): the words follow.
  const U = a.type === 'deck' ? 'Slide' : 'Page', u = U.toLowerCase();
  const versions = (d.review && d.review.versions) || [];
  const current = versions.find((v) => v.current) || versions[0];
  if (!current) return null;
  const S = {
    version: current.id, compare: false, compareWith: (versions.find((v) => !v.current) || {}).id || null,
    page: 1, tool: start.tool || 'comment', markup: start.markup !== false, filter: 'open', person: '', sort: 'number', items: [], numbers: new Map(),
    me: null, scope: 'own', canManage: false, isAdmin: false, canPublish: false, review: null, digest: null, frozen: false,
    loaded: false, failed: false, view: null, fitS: 1, sel: null, thread: null, only: null, draft: null, hover: null, cross: null,
    panel: !narrow() && (start.panel !== false || new URLSearchParams(location.search).has('comment')), space: false, placing: null, full: false,
    // v4: zoom fit mode, panel search/filters/group, paging, bulk selection, rounds, the email preference.
    fitMode: 'screen', kind: 'design', q: '', fPage: '', fType: '', fRound: 'here', group: 'page', limit: PAGE_SIZE, bulk: false, picked: new Set(),
    rounds: [], digestMe: false, drawer: false,
    tab: 'comments', conv: [], convMsgs: null, convBusy: false,
  };
  let wideOpen = S.panel || start.panel !== false; // the panel's state on wide screens (see onMq)
  const vOf = (id) => versions.find((v) => v.id === id) || current;
  // A deck's review order (owner, 23 Dec 2026): previous / next and the position follow it on the current version.
  // pageOrder() gives the original slide numbers in order, or null; slides keep their numbers (comments stay put).
  const seq = () => { const o = pageOrder && S.version === current.id && !S.compare ? pageOrder() : null; return Array.isArray(o) && o.length === maxPages() ? o : null; };
  const posOf = (p) => { const o = seq(); return o ? o.indexOf(p) + 1 : p; };
  const step = (d) => { const o = seq(); if (!o) return goPage(S.page + d); const i = o.indexOf(S.page) + d; if (i >= 0 && i < o.length) goPage(o[i]); };
  const pagesOf = (vid) => vOf(vid).pages;
  const maxPages = () => Math.max(...(S.compare ? [S.compareWith, S.version] : [S.version]).map((v) => pagesOf(v).length));
  const writable = () => S.loaded && !S.failed && !S.frozen;
  const assetUrl = () => `${location.origin}${d.share_path || `/a/${a.id}`}`;
  const itemOf = (id) => S.items.find((x) => x.id === id);

  render(host, html`<section class="rv" data-review aria-label="Review ${a.title}">
    <div class="rv-strip" data-rv-strip hidden></div>
    <div class="rv-body">
      <div class="rv-stage" data-rv-stage>
        <div class="rv-panes" data-rv-panes></div>
        <div class="rv-hint" data-rv-hint data-overlay hidden></div>
        <div class="rv-notice" data-rv-notice data-overlay role="status" hidden></div>
        <div class="rv-toolbar" role="toolbar" aria-label="Review tools" data-rv-toolbar data-overlay></div>
        <div class="rv-peek" data-rv-peek data-overlay hidden aria-hidden="true"></div>
        <div class="rv-compose" data-rv-compose data-overlay role="dialog" aria-modal="false" aria-labelledby="rv-compose-h" hidden></div>
      </div>
      <button type="button" class="rv-tab" data-panel-toggle aria-controls="rv-panel" aria-expanded="false" aria-label="Show comments">${raw('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01" stroke-width="2.6"/></svg>')}<span class="rv-tab-l">Comments</span><span class="rv-tab-n" data-tab-n>–</span></button>
      <aside class="rv-panel" id="rv-panel" data-rv-panel aria-label="Comments on this asset"></aside>
    </div>
    <div class="rv-scrim" data-rv-scrim hidden></div>
    <p class="sr" aria-live="polite" data-rv-live></p>
  </section>`);
  const root = $('[data-review]', host);
  const stage = $('[data-rv-stage]', root);
  const panesEl = $('[data-rv-panes]', root);
  const toolbar = $('[data-rv-toolbar]', root);
  const panel = $('[data-rv-panel]', root);
  const compose = $('[data-rv-compose]', root);
  const peek = $('[data-rv-peek]', root);
  const strip = $('[data-rv-strip]', root);
  const notice = $('[data-rv-notice]', root);
  const hintEl = $('[data-rv-hint]', root);
  const scrim = $('[data-rv-scrim]', root);
  const live = $('[data-rv-live]', root);
  const say = (t) => { live.textContent = ''; setTimeout(() => { live.textContent = t; }, 30); };
  let panes = [];

  // ------------------------------------------------------------------ panes (one, or two side by side to compare)
  function buildPanes() {
    const list = S.compare && S.compareWith ? [S.compareWith, S.version] : [S.version];
    panesEl.className = `rv-panes${list.length > 1 ? ' is-compare' : ''}`;
    render(panesEl, html`${list.map((vid, i) => {
      const v = vOf(vid); const p = v.pages[S.page - 1];
      return html`<div class="rv-pane" data-pane="${i}">
        ${list.length > 1 ? html`<p class="rv-pane-label small"><b>v${v.version}</b>${v.current ? ' · current' : ''}${v.note ? html` · ${snippet(v.note, 40)}` : ''}</p>` : ''}
        <div class="rv-canvas tool-${S.tool} ${S.bg || 'bg-review'}" tabindex="0" role="application" data-canvas data-preview
          aria-label="${p ? `${a.title}, ${p.label || `page ${S.page}`}${list.length > 1 ? `, version ${v.version}` : ''}. Click to comment; arrow keys move the cross, Enter comments there.` : 'No such page in this version'}"
          aria-describedby="rv-keys-hint">
          ${p ? html`<img class="rv-img" src="${p.src}" alt="${a.title}, ${p.label || `page ${S.page}`} (version ${v.version})" draggable="false" decoding="async" />` : html`<p class="rv-missing muted">This version has no ${S.page > 1 ? `page ${S.page}` : 'preview'}.</p>`}
          <div class="rv-layer" data-layer><svg class="rv-shapes" data-shapes aria-hidden="true"></svg><div class="rv-markers" data-markers></div><span class="rv-cross" data-cross hidden></span></div>
        </div></div>`;
    })}<p id="rv-keys-hint" class="sr">Tab reaches each comment marker. Press question mark for keyboard shortcuts.</p>`);
    panes = list.map((vid, i) => {
      const el = $(`[data-pane="${i}"]`, panesEl);
      const p = vOf(vid).pages[S.page - 1];
      const pane = { i, vid, el, canvas: $('[data-canvas]', el), img: $('.rv-img', el), layer: $('[data-layer]', el), svg: $('[data-shapes]', el), marks: $('[data-markers]', el),
        cross: $('[data-cross]', el), iw: (p && p.width) || 0, ih: (p && p.height) || 0, page: p };
      if (pane.img) {
        const ready = () => {
          if (!pane.iw || !pane.ih) { pane.iw = pane.img.naturalWidth || 1000; pane.ih = pane.img.naturalHeight || 1000; }
          pane.ok = true;
          layout(true);
        };
        if (pane.img.complete && pane.img.naturalWidth) ready(); else { pane.img.addEventListener('load', ready, { once: true }); pane.img.addEventListener('error', () => { pane.el.classList.add('is-broken'); }, { once: true }); }
      }
      bindCanvas(pane);
      return pane;
    });
    S.view = null;
    layout(true);
    // The page (slide) now shown, for the page around the viewer (a deck's speaker notes, README "Decks").
    try { const v = vOf(S.version); onPage({ page: S.page, total: v.pages.length, notes: (v.pages[S.page - 1] || {}).notes || '', anyNotes: v.pages.some((x) => x.notes), current: !!v.current, version: v.version }); } catch { /* never breaks the viewer */ }
  }

  // ------------------------------------------------------------------ zoom (owner, 8 Dec 2026: "The 100% button doesn't do anything")
  // True scale: 100 % is one image pixel per screen pixel. Fit to screen (the default) and Fit width are modes that
  // follow the window; 50 / 100 / 200 / 400 % and Ctrl/⌘ + scroll or pinch are fixed scales. Markers keep their size.
  const toolbarRoom = () => (toolbar && getComputedStyle(toolbar).position === 'absolute' ? toolbar.offsetHeight + 24 : 0);
  const pad = () => (phone() ? 12 : 24);
  function fits() {
    const p0 = panes.find((p) => p.iw && p.ih);
    if (!p0) return null;
    const cw = p0.canvas.clientWidth; const ch = p0.canvas.clientHeight;
    if (!cw || !ch) return null;
    const screen = M.fitView(cw, ch - toolbarRoom(), p0.iw, p0.ih, pad());
    const ws = Math.max(0.01, (cw - pad() * 2) / p0.iw);
    return { cw, ch, p0, screen, width: { s: ws, tx: pad(), ty: pad() } };
  }
  const minScale = () => Math.min(0.25, S.fitS * 0.5);
  /** Size every pane's image and layer to the shared view; draw markers and shapes. `refit`: apply the fit mode again. */
  function layout(refit = false) {
    const f = fits();
    if (!f || !root.isConnected) return;
    S.fitS = f.screen.s;
    if (!S.view || (refit && S.fitMode)) S.view = S.fitMode === 'width' ? f.width : f.screen;
    for (const p of panes) {
      if (!p.iw || !p.ih) continue;
      const w = p.iw * S.view.s; const h = p.ih * S.view.s;
      for (const el of [p.img, p.layer]) { if (!el) continue; el.style.width = `${w}px`; el.style.height = `${h}px`; el.style.transform = `translate(${S.view.tx}px, ${S.view.ty}px)`; }
      p.canvas.classList.toggle('is-zoomed', S.view.s > S.fitS * 1.02);
      // Crisp when zoomed in: a published photo switches to its full-resolution web master once the preview runs out.
      if (p.page && p.page.hi && !p.hiOn && p.img && p.img.naturalWidth && w > p.img.naturalWidth * 1.1) { p.hiOn = true; p.img.src = p.page.hi; }
    }
    drawMarkers();
    drawToolbar();
    if (S.draft && !compose.hidden) placeComposer();
  }
  function setView(v) {
    const p0 = panes.find((p) => p.iw);
    if (!p0) return;
    S.view = M.clampPan(v, p0.canvas.clientWidth, p0.canvas.clientHeight, p0.iw, p0.ih);
    S.fitMode = null;
    layout();
  }
  /** Zoom by a factor around a point on the canvas (the pointer; else the centre). */
  function zoom(factor, cx, cy) {
    const p0 = panes.find((p) => p.iw);
    if (!p0 || !S.view) return;
    const x = cx ?? p0.canvas.clientWidth / 2; const y = cy ?? p0.canvas.clientHeight / 2;
    setView(M.zoomAt(S.view, factor, x, y, 1, { min: minScale(), max: 4 }));
  }
  /** A zoom choice from the % menu: 'screen', 'width' or a scale (0.5, 1, 2, 4). */
  function setZoom(choice) {
    if (choice === 'screen' || choice === 'width') { S.fitMode = choice; S.view = null; layout(true); }
    else if (S.view) {
      // With a comment open, zoom around its spot and keep it in view (else around the centre).
      const it = S.sel ? itemOf(S.sel) : null;
      const p0 = panes.find((p) => p.iw);
      const on = it && it.anchor && p0 && (it.anchor.page || 1) === S.page;
      if (on) { zoom(Number(choice) / S.view.s, S.view.tx + it.anchor.x * p0.iw * S.view.s, S.view.ty + it.anchor.y * p0.ih * S.view.s); ensureOnScreen(it); }
      else zoom(Number(choice) / S.view.s);
    }
    say(`Zoom: ${choice === 'screen' ? 'fit to screen' : choice === 'width' ? 'fit width' : `${Math.round(Number(choice) * 100)} percent`}.`);
  }
  /** + / −: the next level among 50, 100, 200, 400 % and the two fits. */
  function stepZoom(dir) {
    const f = fits();
    if (!f || !S.view) return;
    const next = M.nextZoom(S.view.s, dir, [f.screen.s, f.width.s]);
    if (Math.abs(next - f.screen.s) < 1e-4) setZoom('screen');
    else if (Math.abs(next - f.width.s) < 1e-4) setZoom('width');
    else setZoom(String(next));
  }
  const fitNow = () => setZoom('screen');
  const zoomValue = () => S.fitMode || String(S.view ? Math.round(S.view.s * 100) / 100 : 1);

  // ------------------------------------------------------------------ markers, stacks and shapes
  /** The panel's filters (the markers follow them too, except the round: markers are per version anyway). */
  const F = (withRound = true) => ({ seg: S.filter, q: S.q, person: S.person, page: S.fPage, type: S.fType, round: withRound ? S.fRound : 'all' });
  // The round of a version: its newest (a reopened review starts a new round on the same version).
  const roundFor = (vid) => S.rounds.filter((r) => r.version === vid).pop() || (vid === current.id ? S.rounds.find((r) => r.current) : null) || null;
  const shown = () => M.applyFilters(S.items, F(false), { rounds: S.rounds });
  function itemsOn(pane) {
    const list = S.markup ? shown() : [];
    const ids = new Set(list.map((it) => it.id));
    if (S.sel && !ids.has(S.sel)) { const o = itemOf(S.sel); if (o) list.push(o); }
    return list.filter((it) => it.anchor && (it.anchor.page || 1) === S.page && M.onVersion(it, pane.vid, current.id));
  }
  function drawMarkers() {
    for (const p of panes) {
      if (!p.iw || !S.view) continue;
      const w = p.iw * S.view.s; const h = p.ih * S.view.s;
      const list = itemsOn(p);
      const pts = list.map((it) => ({ id: it.id, sx: it.anchor.x * w, sy: it.anchor.y * h }));
      const groups = M.clusterMarkers(pts, 40); // a marker is 32 px wide: closer than 40 px they would overlap
      const byId = new Map(list.map((it) => [it.id, it]));
      render(p.marks, html`${groups.map((g) => {
        // The selected thread always has its own marker, even inside a stack.
        if (g.ids.length > 1 && g.ids.includes(S.sel)) g.ids = g.ids.filter((id) => id !== S.sel);
        const its = g.ids.map((id) => byId.get(id));
        if (its.length === 1) return marker(its[0], p, g.sx, g.sy);
        const names = [...new Set(its.map((it) => nameOf(it.author_name)))];
        return html`<button type="button" class="rv-mk rv-stack" data-stack="${g.ids.join(',')}" data-x="${g.sx}" data-y="${g.sy}"
          aria-label="${its.length} comments here, by ${names.join(', ')}. Show them in the list.">${its.slice(0, 3).map((it) => avatar(it.author, '', it.mine ? myEmail() : ''))}<span class="rv-count">${its.length}</span></button>`;
      })}${S.sel && list.some((it) => it.id === S.sel) && !groups.some((g) => g.ids.length === 1 && g.ids[0] === S.sel)
        ? marker(byId.get(S.sel), p, byId.get(S.sel).anchor.x * w, byId.get(S.sel).anchor.y * h) : ''}${S.draft && S.draft.pane === p.i
        ? html`<span class="rv-mk is-draft" data-draft data-x="${S.draft.anchor.x * w}" data-y="${S.draft.anchor.y * h}" aria-hidden="true">${avatar(S.me || {}, '', myEmail())}</span>` : ''}`);
      $$('[data-x]', p.marks).forEach((el) => setXY(el, +el.dataset.x, +el.dataset.y));
      drawShapes(p, w, h);
      if (S.cross && S.cross.pane === p.i) { p.cross.hidden = false; setXY(p.cross, S.cross.x * w, S.cross.y * h); } else p.cross.hidden = true;
    }
  }
  function marker(it, p, sx, sy) {
    const n = S.numbers.get(it.id) || '';
    const cls = ['rv-mk', `st-${stateOf(it)}`, M.isOpen(it) ? '' : 'is-done', it.id === S.sel ? 'is-sel' : '', it.awaiting_author && it.mine ? 'is-q' : '',
      it.anchor.version && it.anchor.version !== p.vid ? 'is-carried' : ''].filter(Boolean).join(' ');
    return html`<button type="button" class="${cls}" data-mk="${it.id}" data-x="${sx}" data-y="${sy}" aria-pressed="${String(it.id === S.sel)}" aria-label="${M.markerLabel({ ...it, author_name: nameOf(it.author_name) }, n)}">${avatar(it.author, '', it.mine ? myEmail() : '')}<span class="rv-n">${n}</span></button>`;
  }
  function shapeSvg(anchor, w, h, cls = '') {
    if (!anchor) return '';
    const X = (x) => (x * w).toFixed(1); const Y = (y) => (y * h).toFixed(1);
    if (anchor.w && anchor.h) return `<rect class="rv-area ${cls}" x="${X(anchor.x)}" y="${Y(anchor.y)}" width="${(anchor.w * w).toFixed(1)}" height="${(anchor.h * h).toFixed(1)}" rx="6"/>`;
    if (anchor.shape === 'arrow') {
      const x1 = anchor.x2 * w; const y1 = anchor.y2 * h; const x2 = anchor.x * w; const y2 = anchor.y * h;
      const ang = Math.atan2(y2 - y1, x2 - x1); const L = Math.max(8, M.strokeFor(S.view ? S.view.s : 1) * 5);
      const p1 = [x2 - L * Math.cos(ang - 0.45), y2 - L * Math.sin(ang - 0.45)]; const p2 = [x2 - L * Math.cos(ang + 0.45), y2 - L * Math.sin(ang + 0.45)];
      return `<g class="rv-arrow ${cls}"><line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/><polyline points="${p1.map((n) => n.toFixed(1)).join(',')} ${x2.toFixed(1)},${y2.toFixed(1)} ${p2.map((n) => n.toFixed(1)).join(',')}"/></g>`;
    }
    if (anchor.shape === 'pen' && anchor.points) return `<polyline class="rv-pen ${cls}" points="${anchor.points.map((q) => `${X(q[0])},${Y(q[1])}`).join(' ')}"/>`;
    return '';
  }
  function drawShapes(p, w, h) {
    p.svg.setAttribute('width', w); p.svg.setAttribute('height', h); p.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    // Fine lines: about 2 px at 100 %, scaled with zoom (owner, 8 Dec 2026: "The highlight tool is still too thick").
    p.svg.style.setProperty('--sw', `${M.strokeFor(S.view ? S.view.s : 1).toFixed(2)}px`);
    let out = '';
    for (const id of new Set([S.sel, S.hover].filter(Boolean))) {
      const it = itemOf(id);
      if (it && it.anchor && (it.anchor.page || 1) === S.page && M.onVersion(it, p.vid, current.id)) out += shapeSvg(it.anchor, w, h);
    }
    if (S.draft && S.draft.pane === p.i) out += shapeSvg(S.draft.anchor, w, h, 'is-draft');
    if (S.gesture && S.gesture.pane === p.i) out += shapeSvg(S.gesture.preview, w, h, 'is-draft');
    p.svg.innerHTML = out;
  }
  const redrawShapes = () => panes.forEach((p) => { if (p.iw && S.view) drawShapes(p, p.iw * S.view.s, p.ih * S.view.s); });

  // ------------------------------------------------------------------ pointer: comment, area, draw, pan, pinch
  function bindCanvas(pane) {
    const c = pane.canvas;
    const pointers = new Map();
    let g = null;
    const rel = (e) => { const r = c.getBoundingClientRect(); return { cx: e.clientX - r.left, cy: e.clientY - r.top }; };
    const toImg = ({ cx, cy }) => ({ x: (cx - S.view.tx) / (pane.iw * S.view.s), y: (cy - S.view.ty) / (pane.ih * S.view.s) });
    const inside = (q) => q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1;
    const clamp = (q) => ({ x: Math.min(1, Math.max(0, q.x)), y: Math.min(1, Math.max(0, q.y)) });
    c.addEventListener('pointerdown', (e) => {
      if (e.target.closest('[data-mk],[data-stack]') || !pane.iw || !S.view) return;
      pointers.set(e.pointerId, rel(e));
      c.setPointerCapture(e.pointerId);
      if (pointers.size === 2) { // pinch
        const [p1, p2] = [...pointers.values()];
        g = { kind: 'pinch', d: Math.hypot(p1.cx - p2.cx, p1.cy - p2.cy), view: { ...S.view }, mid: { cx: (p1.cx + p2.cx) / 2, cy: (p1.cy + p2.cy) / 2 } };
        return;
      }
      const at = rel(e);
      const touchPan = e.pointerType === 'touch' && S.tool !== 'hand' && S.view.s > S.fitS * 1.02;
      if (S.tool === 'hand' || S.space || e.button === 1 || touchPan) { g = { kind: 'pan', start: at, view: { ...S.view }, moved: false, tapOk: touchPan }; c.classList.add('is-panning'); return; }
      if (e.button !== 0) return;
      if (!writable() && !S.placing) { if (S.failed) say('Comments can’t be added while the feedback tool is unreachable.'); if (S.frozen) say('Feedback on this asset is closed: it was published.'); return; }
      const q = toImg(at);
      if (!inside(q)) return;
      e.preventDefault();
      g = { kind: S.tool, start: at, q0: q, moved: false, points: [[q.x, q.y]] };
    });
    c.addEventListener('pointermove', (e) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, rel(e));
      if (!g) {
        if (e.pointerType === 'mouse' && S.view && pane.iw) c.classList.toggle('on-asset', (writable() || !!S.placing) && S.tool !== 'hand' && inside(toImg(rel(e))));
        return;
      }
      const at = rel(e);
      if (g.kind === 'pinch' && pointers.size === 2) {
        const [p1, p2] = [...pointers.values()];
        const dd = Math.hypot(p1.cx - p2.cx, p1.cy - p2.cy);
        const mid = { cx: (p1.cx + p2.cx) / 2, cy: (p1.cy + p2.cy) / 2 };
        const v = M.zoomAt(g.view, dd / g.d, g.mid.cx, g.mid.cy, 1, { min: minScale(), max: 4 });
        setView({ ...v, tx: v.tx + mid.cx - g.mid.cx, ty: v.ty + mid.cy - g.mid.cy });
        return;
      }
      const dist = Math.hypot(at.cx - g.start.cx, at.cy - g.start.cy);
      if (dist > 6) g.moved = true;
      if (g.kind === 'pan') { setView({ ...g.view, tx: g.view.tx + at.cx - g.start.cx, ty: g.view.ty + at.cy - g.start.cy }); return; }
      if (!g.moved) return;
      const q = clamp(toImg(at));
      if (g.kind === 'pen') g.points.push([q.x, q.y]);
      const areaLike = g.kind === 'comment' || g.kind === 'area';
      const preview = areaLike ? { x: Math.min(g.q0.x, q.x), y: Math.min(g.q0.y, q.y), w: Math.abs(q.x - g.q0.x), h: Math.abs(q.y - g.q0.y) }
        : g.kind === 'arrow' ? { x: q.x, y: q.y, shape: 'arrow', x2: g.q0.x, y2: g.q0.y } : g.kind === 'pen' ? { x: g.points[0][0], y: g.points[0][1], shape: 'pen', points: g.points } : null;
      S.gesture = { pane: pane.i, preview };
      drawShapes(pane, pane.iw * S.view.s, pane.ih * S.view.s);
    });
    const end = (e) => {
      pointers.delete(e.pointerId);
      if (!g) return;
      const done = g;
      if (done.kind === 'pinch') { g = null; return; }
      g = null;
      c.classList.remove('is-panning');
      S.gesture = null;
      if (e.type === 'pointercancel') { drawMarkers(); return; }
      const at = rel(e);
      if (done.kind === 'pan') {
        if (done.tapOk && !done.moved) { const q = toImg(at); if (inside(q)) startComment(pane, { kind: 'point', ...q }); }
        return;
      }
      const q = clamp(toImg(at));
      const areaLike = done.kind === 'comment' || done.kind === 'area';
      let gest;
      if (!done.moved || (areaLike && Math.abs(q.x - done.q0.x) < 0.01 && Math.abs(q.y - done.q0.y) < 0.01)) gest = { kind: 'point', ...done.q0 };
      else if (areaLike) gest = { kind: 'area', x0: done.q0.x, y0: done.q0.y, x1: q.x, y1: q.y };
      else if (done.kind === 'arrow') gest = { kind: 'arrow', x0: done.q0.x, y0: done.q0.y, x1: q.x, y1: q.y };
      else gest = { kind: 'pen', points: done.points };
      startComment(pane, gest);
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => c.classList.remove('on-asset'));
    c.addEventListener('wheel', (e) => {
      if (!S.view) return;
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); const at = rel(e); zoom(Math.exp(-e.deltaY * 0.0022), at.cx, at.cy); return; }
      if (S.view.s > S.fitS * 1.02) { e.preventDefault(); setView({ ...S.view, tx: S.view.tx - e.deltaX, ty: S.view.ty - e.deltaY }); }
    }, { passive: false });
    c.addEventListener('dblclick', (e) => { if (S.tool === 'hand') { const at = rel(e); zoom(2, at.cx, at.cy); } });
    // Keyboard: a visible cross the arrow keys move; Enter comments there.
    c.addEventListener('keydown', (e) => {
      if (e.target !== c) return; // a marker (a button inside the canvas) handles its own keys
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey || !pane.iw) return;
      e.preventDefault();
      if (!S.cross || S.cross.pane !== pane.i) { S.cross = { pane: pane.i, x: 0.5, y: 0.5 }; say('Cross at the centre. Arrow keys move it; Enter comments there.'); if (e.key !== 'Enter') { drawMarkers(); return; } }
      if (e.key === 'Enter') { if (writable() || S.placing) startComment(pane, { kind: 'point', x: S.cross.x, y: S.cross.y }); return; }
      const step = e.shiftKey ? 0.005 : 0.025;
      if (e.key === 'ArrowLeft') S.cross.x = Math.max(0, S.cross.x - step);
      if (e.key === 'ArrowRight') S.cross.x = Math.min(1, S.cross.x + step);
      if (e.key === 'ArrowUp') S.cross.y = Math.max(0, S.cross.y - step);
      if (e.key === 'ArrowDown') S.cross.y = Math.min(1, S.cross.y + step);
      drawMarkers();
    });
    c.addEventListener('blur', () => { if (S.cross && S.cross.pane === pane.i && !compose.contains(document.activeElement)) { S.cross = null; drawMarkers(); } });
    // Markers: a click selects the thread (in the panel); a stack lists its threads at the top of the panel.
    c.addEventListener('click', (e) => {
      const mk = e.target.closest('[data-mk]');
      if (mk) { selectThread(+mk.dataset.mk, { returnTo: `[data-mk="${mk.dataset.mk}"]`, focus: true }); return; }
      const st = e.target.closest('[data-stack]');
      if (st) showOnly(st.dataset.stack.split(',').map(Number));
    });
    // A light hover preview after a short pause, never while composing. It never redraws the markers.
    let peekTimer = 0;
    const peekOn = (e) => {
      const mk = e.target.closest('[data-mk]');
      if (!mk) return;
      clearTimeout(peekTimer);
      peekTimer = setTimeout(() => showPeek(+mk.dataset.mk, mk), e.type === 'focusin' ? 0 : 300);
    };
    const peekOff = (e) => { if (e.target.closest('[data-mk]')) { clearTimeout(peekTimer); hidePeek(); } };
    c.addEventListener('pointerover', peekOn);
    c.addEventListener('pointerout', peekOff);
    c.addEventListener('focusin', peekOn);
    c.addEventListener('focusout', peekOff);
  }

  function showPeek(id, mk) {
    const it = itemOf(id);
    if (!it || S.sel === id || S.draft || !mk.isConnected) return;
    S.hover = id;
    const r = it.reactions || {};
    render(peek, html`<div class="rv-peek-head">${avatar(it.author, '', it.mine ? myEmail() : '')}<b>${nameOf(it.author_name)}</b><span class="muted small">${M.ago(it.created_at)}</span></div>
      <p>${snippet(it.message, 120)}</p>
      <p class="rv-peek-meta small">${chip(it)}${r.agree ? html`<span>${raw(I.up)} ${r.agree}</span>` : ''}${it.replies ? html`<span>${plural(it.replies, 'reply', 'replies')}</span>` : ''}<span class="muted">Click to open</span></p>`);
    peek.hidden = false;
    place(peek, mk.getBoundingClientRect(), 10);
    redrawShapes();
  }
  function hidePeek() { if (!S.hover && peek.hidden) return; S.hover = null; peek.hidden = true; redrawShapes(); }

  /** Put a floating card next to a screen rect, inside the stage. */
  function place(el, r, gap = 12) {
    const sr = stage.getBoundingClientRect();
    const w = el.offsetWidth; const h = el.offsetHeight;
    let x = r.right - sr.left + gap; let y = r.top - sr.top - 8;
    if (x + w > sr.width - 8) x = r.left - sr.left - w - gap;
    if (x < 8) x = Math.max(8, Math.min(sr.width - w - 8, r.left - sr.left));
    if (y + h > sr.height - 64) y = Math.max(8, sr.height - h - 64); // above the toolbar
    if (y < 8) y = 8;
    setXY(el, x, y);
  }
  /** The status chip (one vocabulary everywhere): a label, never a button. Buttons are in the thread header. */
  const qchip = (it) => (M.isOpen(it) && it.awaiting_author ? html`<span class="rv-st st-q" data-waiting>${waitingText(it)}</span>` : '');
  const chip = (it) => html`<span class="rv-st st-${stateOf(it)}">${stateLabel(it)}</span>${qchip(it)}`;
  /** In the list, "Open" is the default and goes without saying: only other states and questions get a chip. */
  const cardChip = (it) => html`${stateOf(it) === 'open' ? '' : html`<span class="rv-st st-${stateOf(it)}">${stateLabel(it)}</span>`}${qchip(it)}`;

  // ------------------------------------------------------------------ the composer (anchored to the spot)
  const draftText = () => { const ta = $('textarea', compose); return ta ? ta.value.trim() : ''; };
  /** Cancel the comment being written. Asks first if text was typed. Resolves true when it is gone. */
  async function discardDraft({ ask = true } = {}) {
    if (!S.draft) return true;
    if (ask && draftText() && !(await confirmDialog('Discard this comment?', 'What you typed will be lost.', { ok: 'Discard', danger: true }))) {
      $('textarea', compose)?.focus();
      return false;
    }
    S.draft = null;
    compose.hidden = true;
    render(compose, '');
    stage.classList.remove('is-composing');
    document.documentElement.classList.toggle('rv-sheet-open', S.panel && narrow());
    drawMarkers();
    if (composeReturn && composeReturn.isConnected) composeReturn.focus({ preventScroll: true });
    composeReturn = null;
    return true;
  }
  let composeReturn = null;
  async function startComment(pane, gest) {
    if (!writable() && !S.placing) return;
    const v = vOf(pane.vid); const pg = v.pages[S.page - 1];
    const anchor = M.anchorFor(gest, { asset: a.id, page: S.page, version: pane.vid, ar: pane.iw / pane.ih, label: pg.label || `${U} ${S.page}` });
    if (S.placing) { placeGeneral(S.placing, anchor); return; }
    if (S.draft && !(await discardDraft({ ask: true }))) return;
    dismissHint();
    if (S.sel) deselect({ restore: false });
    composeReturn = pane.canvas;
    S.draft = { pane: pane.i, anchor };
    hidePeek();
    drawMarkers();
    S.kind = 'design';
    openComposer(M.nearby(S.items, anchor, { page: S.page, versionId: pane.vid, currentId: current.id, ar: pane.iw / pane.ih }));
  }
  function openComposer(near) {
    const area = S.draft.anchor.w ? 'this area' : 'this spot';
    render(compose, html`<form class="rv-cform" data-compose novalidate>
      <h2 class="sr" id="rv-compose-h">New comment on ${area}</h2>
      ${near.length ? html`<div class="rv-near"><p class="rv-near-h small">${plural(near.length, 'comment')} near here · agree instead of repeating</p>
        <ul role="list">${near.slice(0, 3).map((it) => html`<li class="rv-near-it">${avatar(it.author, 'xs')}<span class="rv-near-msg"><b>${nameOf(it.author_name)}</b> ${snippet(it.message, 70)}</span>
          <button type="button" class="rv-mini${it.reactions && it.reactions.mine === 1 ? ' is-on' : ''}" data-react="${it.id}" data-v="1" aria-pressed="${String(!!(it.reactions && it.reactions.mine === 1))}" aria-label="Agree with ${nameOf(it.author_name)}: ${snippet(it.message, 40)}">${raw(I.up)}<span>${(it.reactions && it.reactions.agree) || ''}</span></button>
          <button type="button" class="rv-mini" data-view="${it.id}" aria-label="View ${nameOf(it.author_name)}’s comment">View</button></li>`)}</ul></div>` : ''}
      <div class="rv-cform-row">${avatar(S.me || {}, 'sm', myEmail())}<label class="sr" for="rv-text">Your comment</label>
        <textarea id="rv-text" class="input" name="message" rows="2" maxlength="5000" placeholder="${S.draft.anchor.w ? 'Comment on this area…' : 'Add a comment…'}" required></textarea></div>
      ${mentionField('rv-m-new')}
      <p class="rv-err small" role="alert" data-err hidden></p>
      <div class="rv-cform-foot">
        <button type="button" class="rv-icon" data-mention-toggle aria-expanded="false" aria-controls="rv-m-new-box" aria-label="Mention someone" title="Mention someone">${raw(I.at)}</button>
        ${dd('kind', { label: (M.KINDS.find(([k]) => k === S.kind) || M.KINDS[0])[1], aria: 'What is it about?', items: KIND_ITEMS, value: S.kind, onPick: (v) => { S.kind = v; const b = $('[data-dd-btn="kind"] span', compose); if (b) b.textContent = (M.KINDS.find(([k]) => k === v) || [])[1]; $$('[data-dd-item="kind"]', compose).forEach((x) => { x.setAttribute('aria-checked', String(x.dataset.v === v)); }); }, cls: 'rv-kind' })}
        <span class="rv-grow"></span>
        <button type="button" class="btn sm ghost" data-cancel>Cancel</button><button type="submit" class="btn sm primary" data-post>Post</button>
      </div>
    </form>`);
    compose.hidden = false;
    stage.classList.add('is-composing');
    document.documentElement.classList.toggle('rv-sheet-open', phone());
    placeComposer();
    const form = $('[data-compose]', compose);
    bindMentions(form);
    const ta = $('textarea', form);
    ta.focus({ preventScroll: true });
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); } });
    $('[data-cancel]', form).addEventListener('click', () => discardDraft());
    form.addEventListener('click', async (e) => {
      const r = e.target.closest('[data-react]');
      if (r) { e.preventDefault(); await react(+r.dataset.react, 1, r); return; }
      const v = e.target.closest('[data-view]');
      if (v && (await discardDraft())) selectThread(+v.dataset.view, { focus: true });
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const message = ta.value.trim();
      const err = $('[data-err]', form);
      if (!message) { err.hidden = false; err.textContent = 'Write your comment first.'; ta.focus(); return; }
      const btn = $('[data-post]', form);
      btn.disabled = true; btn.textContent = 'Posting…';
      try {
        const r = await API.create({ asset: a.id, assetLabel: assetLabel(), type: S.kind, message, title: null, url: assetUrl(), path: location.pathname, pageTitle: document.title,
          anchor: S.draft.anchor, mentions: mentionsOf(form), context: { viewport: { w: innerWidth, h: innerHeight } } });
        composeReturn = null;
        await discardDraft({ ask: false });
        store.set(HINT_KEY, '1');
        // The new comment shows in the list whatever the filter, and stays selected.
        if (!['open', 'mine', 'all'].includes(S.filter)) S.filter = 'open';
        S.only = null;
        await reload();
        say('Comment posted.');
        selectThread(r.id, { focus: true });
      } catch (ex) {
        btn.disabled = false; btn.textContent = 'Post';
        err.hidden = false; err.textContent = `${ex.message} Your text is still here.`;
      }
    });
  }
  /** Next to the spot, inside the stage (on phones: a bottom sheet that keeps the spot visible above it). */
  function placeComposer() {
    if (phone()) { compose.style.left = ''; compose.style.top = ''; keepSpotVisible(); return; }
    const dm = $('[data-draft]', stage);
    if (dm) place(compose, dm.getBoundingClientRect(), 14);
  }
  function keepSpotVisible() {
    const spot = S.draft && S.draft.anchor;
    const p = panes[S.draft ? S.draft.pane : 0];
    if (!spot || !p || !p.iw || !S.view) return;
    const cr = p.canvas.getBoundingClientRect();
    if (cr.top < 0 || cr.top > window.innerHeight * 0.3) p.canvas.scrollIntoView({ block: 'start', behavior: 'auto' });
    requestAnimationFrame(() => {
      const r = p.canvas.getBoundingClientRect();
      const free = Math.max(80, window.innerHeight - compose.offsetHeight - r.top - 16);
      const want = Math.min(free, r.height) * 0.45;
      const sy = S.view.ty + spot.y * p.ih * S.view.s;
      if (sy > free - 24 || sy < 16) { S.view = { ...S.view, ty: S.view.ty + (want - sy) }; S.fitMode = null; layout(); }
    });
  }
  compose.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); discardDraft(); return; }
    if (e.key !== 'Tab') return;
    const f = $$(FOCUSABLE, compose).filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });
  // Clicking outside the composer cancels it (asking first if text was typed). Clicks on the asset start a new spot.
  const onOutside = (e) => {
    if (!S.draft || compose.hidden) return;
    const t = e.target;
    if (compose.contains(t) || t.closest('dialog') || t.closest('[data-canvas]') || t.closest('[data-people-list], .people-picker, [role=listbox]')) return;
    discardDraft();
  };
  document.addEventListener('pointerdown', onOutside, true);
  const assetLabel = () => `${a.title}${a.variant ? ` · ${a.variant}` : ''}`;
  function describe(an) {
    if (!an) return 'General comment (no spot)';
    const what = an.w ? 'Area' : an.shape === 'arrow' ? 'Arrow' : an.shape === 'pen' ? 'Highlight' : 'Spot';
    return `${what} on ${an.label || `page ${an.page}`}`;
  }

  // @mention: the shared directory picker (overyondr-website-v1 docs/PLATFORM.md §8) on an email field; chips below.
  const mentionField = (id) => html`<div class="rv-mention" data-mention><div id="${id}-box" class="rv-mention-box" hidden>
      <label class="small" for="${id}">Mention a colleague (they get an email and can reply)</label>
      <input id="${id}" class="input" type="email" data-people autocomplete="off" placeholder="Start typing a name" /></div><ul class="rv-chips" role="list" data-chips></ul></div>`;
  function bindMentions(form) {
    const box = $('[data-mention]', form);
    const tog = $('[data-mention-toggle]', form);
    if (!box || !tog) return;
    const inner = $('.rv-mention-box', box); const input = $('input', box); const chips = $('[data-chips]', box);
    const list = [];
    const draw = () => { render(chips, html`${list.map((p) => html`<li><span class="chip">@${p.name || p.email}<button type="button" class="link" data-rm="${p.email}" aria-label="Remove ${p.name || p.email}">×</button></span></li>`)}`); };
    const add = (email, name) => {
      const e = String(email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || list.some((p) => p.email === e)) return;
      list.push({ email: e, name: name || null }); input.value = ''; draw();
      inner.hidden = true; tog.setAttribute('aria-expanded', 'false');
      $('textarea', form)?.focus();
    };
    tog.addEventListener('click', () => { inner.hidden = !inner.hidden; tog.setAttribute('aria-expanded', String(!inner.hidden)); if (!inner.hidden) input.focus(); });
    input.addEventListener('people:select', (e) => add(e.detail && e.detail.email, e.detail && e.detail.name));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); add(input.value); }
      if (e.key === 'Escape') { e.stopPropagation(); inner.hidden = true; tog.setAttribute('aria-expanded', 'false'); tog.focus(); }
    });
    input.addEventListener('change', () => add(input.value));
    chips.addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) { list.splice(list.findIndex((p) => p.email === b.dataset.rm), 1); draw(); } });
    form._mentions = list;
  }
  const mentionsOf = (form) => (form._mentions || []).map((p) => p.email);

  // ---- reactions (Agree / Disagree)
  function reactRow(it) {
    const r = it.reactions || { agree: 0, disagree: 0, mine: 0, people: [] };
    const who = (v) => r.people.filter((p) => p.value === v).map((p) => p.name).join(', ');
    const off = S.frozen;
    return html`<div class="rv-react" role="group" aria-label="Agree or disagree" data-react-row="${it.id}">
      <button type="button" class="rv-rbtn${r.mine === 1 ? ' is-on' : ''}" data-react="${it.id}" data-v="1" aria-pressed="${String(r.mine === 1)}"${off ? ' disabled' : ''}>${raw(I.up)} Agree${r.agree ? html` <b>${r.agree}</b>` : ''}</button>
      <button type="button" class="rv-rbtn${r.mine === -1 ? ' is-on' : ''}" data-react="${it.id}" data-v="-1" aria-pressed="${String(r.mine === -1)}"${off ? ' disabled' : ''}>${raw(I.down)} Disagree${r.disagree ? html` <b>${r.disagree}</b>` : ''}</button>
      ${r.people.length ? html`<span class="rv-who small muted">${who(1) ? `Agree: ${who(1)}` : ''}${who(1) && who(-1) ? ' · ' : ''}${who(-1) ? `Disagree: ${who(-1)}` : ''}</span>` : ''}
    </div>`;
  }
  async function react(id, want, btn) {
    const it = itemOf(id);
    const value = it && it.reactions && it.reactions.mine === want ? 0 : want;
    btn.disabled = true;
    try {
      const r = await API.react(id, value);
      if (it) it.reactions = r.reactions;
      if (S.thread && S.thread.item.id === id) S.thread.item.reactions = r.reactions;
      say(value === 1 ? 'You agree.' : value === -1 ? 'You disagree.' : 'Reaction removed.');
      // Redraw what shows it, and keep focus on the same button.
      const row = btn.closest('[data-react-row]');
      if (row) {
        const fresh = document.createElement('div'); render(fresh, reactRow(it || { id, reactions: r.reactions }));
        row.replaceWith(fresh.firstElementChild);
        $(`[data-react-row="${id}"] [data-v="${want}"]`, root)?.focus();
      } else {
        btn.disabled = false; btn.classList.toggle('is-on', value === 1); btn.setAttribute('aria-pressed', String(value === 1));
        const n = $('span', btn); if (n) n.textContent = r.reactions.agree || '';
      }
      drawListBody();
    } catch (ex) { toast(ex.message, { error: true }); btn.disabled = false; }
  }

  // ------------------------------------------------------------------ the panel: list view and thread view
  // One conversation place. List: filters, sort, cards. Thread: header (back, number, status menu, more), actions
  // (Assign, Resolve), the conversation, and the reply box pinned to the bottom.
  function drawPanel() {
    hideMenus();
    if (S.tab === 'conversation') drawConversation(); else if (S.sel && itemOf(S.sel)) drawThreadView(); else drawListView();
  }
  // The list scales to hundreds of comments (owner, 8 Dec 2026): search, filters (status, round, page, person, type,
  // waiting for an answer), group by page / person / status, bulk select for the brand team, a paged list.
  /** How many list filters are set beyond the defaults (the Filter button shows it). */
  function activeFilters() { return [S.person, S.fPage, S.fType, S.fRound !== 'here' && S.rounds.length ? 1 : '', S.group !== 'page' ? 1 : ''].filter(Boolean).length; }
  function filterBar() {
    const people = M.peopleIn(S.items);
    const pages = Math.max(1, ...versions.map((v) => v.pages.length));
    const rounds = S.rounds;
    const types = [...new Set(S.items.map((it) => it.type))];
    const any = S.q || S.person || S.fPage || S.fType || (S.fRound !== 'here' && rounds.length) || S.group !== 'page';
    return html`<div class="rv-fbar" role="group" aria-label="Filter and group">
      ${rounds.length ? dd('fround', { label: S.fRound === 'here' ? 'This round' : S.fRound === 'all' ? 'All rounds' : `Round ${S.fRound}`, aria: 'Round', items: [['here', 'This round'], ...[...rounds].reverse().map((r) => [String(r.number), `Round ${r.number}${r.current ? ' (current)' : ''}`]), ['all', 'All rounds']], value: S.fRound, onPick: (v) => setF('fRound', v), cls: S.fRound !== 'here' ? 'is-set' : '' }) : ''}
      ${pages > 1 ? dd('fpage', { label: S.fPage ? `${U} ${S.fPage}` : `Any ${u}`, aria: U, items: [['', `Any ${u}`], ...Array.from({ length: pages }, (_, i) => [String(i + 1), `${U} ${i + 1}`])], value: S.fPage, onPick: (v) => setF('fPage', v), cls: S.fPage ? 'is-set' : '' }) : ''}
      ${dd('fperson', { label: S.person === '@me' ? 'Mine' : S.person ? nameOf(S.person) : 'Anyone', aria: 'Person', items: [['', 'Anyone'], ['@me', 'Mine'], ...people.filter((p) => p.name !== 'You').map((p) => [p.name, `${nameOf(p.name)} (${p.n})`])], value: S.person, onPick: (v) => setF('person', v), cls: S.person ? 'is-set' : '' })}
      ${types.length > 1 ? dd('ftype', { label: S.fType ? M.KIND_LABEL[S.fType] || S.fType : 'Any type', aria: 'Type', items: [['', 'Any type'], ...types.map((t) => [t, M.KIND_LABEL[t] || t])], value: S.fType, onPick: (v) => setF('fType', v), cls: S.fType ? 'is-set' : '' }) : ''}
      ${dd('group', { label: `Group: ${(M.GROUPS.find(([k]) => k === S.group) || [])[1] || 'Page'}`, aria: 'Group by', items: [...M.GROUPS, ['newest', 'Newest first']], value: S.group, onPick: (v) => setF('group', v), cls: S.group !== 'page' ? 'is-set' : '' })}
      ${any ? html`<button type="button" class="link small" data-clear-filters>Clear</button>` : ''}
    </div>`;
  }
  function setF(k, v) { S[k] = v; S.limit = PAGE_SIZE; S.only = null; drawListBody(); drawMarkers(); $(`[data-dd-btn="${{ fRound: 'fround', fPage: 'fpage', person: 'fperson', fType: 'ftype', group: 'group' }[k]}"]`, panel)?.focus(); drawFilterBar(); }
  function drawFilterBar() { const fb = $('[data-fbar]', panel); if (fb) { const keep = focusKey(fb); render(fb, filterBar()); refocus(fb, keep); } }
  // ---- the running conversation (owner, 23 Dec 2026): a second tab in the panel, not tied to a spot on the asset.
  const convCount = () => S.conv.reduce((n, r) => n + 1 + (r.replies || 0), 0);
  // Comments still open from earlier versions (owner, 23 Dec 2026: "the feedback that I already resolved is showing back
  // up … any new feedback still needs to be shown"): folded into one line on a new version and left out of the counts,
  // so the new version's feedback leads. Resolved ones stay resolved; "Show" opens the folded ones to review or resolve.
  const earlierHidden = (it) => !S.showEarlier && S.version === current.id && M.fromEarlier(it, current.id);
  const openNow = () => M.filterItems(S.items, 'open').filter((it) => !M.fromEarlier(it, current.id)).length;
  function panelTabs(openCount) {
    return html`<div class="rv-ptabs" role="tablist" aria-label="Comments and conversation">
      <button type="button" role="tab" id="rv-tab-c" aria-selected="${String(S.tab === 'comments')}" data-ptab="comments">Comments${S.loaded ? html` <span class="rv-ph-n" title="${openCount} open">${openCount}</span><span class="sr"> open</span>` : ''}</button>
      <button type="button" role="tab" id="rv-tab-v" aria-selected="${String(S.tab === 'conversation')}" data-ptab="conversation">Conversation${S.loaded && convCount() ? html` <span class="rv-ph-n">${convCount()}</span>` : ''}</button></div>`;
  }
  async function loadConversation() {
    const threads = new Map();
    await Promise.all(S.conv.map(async (r) => { try { threads.set(r.id, await API.thread(r.id)); } catch { threads.set(r.id, { comments: [] }); } }));
    S.convMsgs = M.conversationMessages(S.conv, threads);
  }
  function drawConversation() {
    const msgs = S.convMsgs;
    render(panel, html`<div class="rv-lv rv-conv">
      <div class="rv-ph">${panelTabs(openNow())}<span class="rv-grow"></span>
        <button type="button" class="rv-hide" data-sheet-close aria-label="Hide comments" title="Hide comments"><span>Hide</span>${raw(SVG('<path d="m9 6 6 6-6 6"/>', 16))}</button></div>
      <p class="small muted rv-conv-help">A running conversation about this asset for everyone reviewing it. To comment on a spot, use Comments.</p>
      <div class="rv-conv-list" data-conv-list role="log" aria-live="polite" aria-label="Conversation">
        ${!S.loaded ? html`<p class="muted small">Loading…</p>` : !msgs ? html`<p class="muted small">Loading the conversation…</p>` : !msgs.length ? html`<div class="rv-empty">${raw(SVG('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/>', 28))}<p><b>No messages yet</b></p><p class="small muted">Start the conversation: questions, context or anything not about one spot.</p></div>`
          : msgs.map((m) => html`<div class="rv-cmsg${m.mine ? ' is-mine' : ''}">${avatar(m.author, '', m.mine ? myEmail() : '')}<div class="rv-cmsg-b"><p class="rv-cmsg-h"><b>${nameOf(m.author_name)}</b> <span class="muted small" title="${new Date(m.created_at).toLocaleString('en-GB')}">${M.ago(m.created_at)}</span></p><p class="rv-cmsg-t">${m.body}</p></div></div>`)}
      </div>
      ${writable() ? html`<form class="rv-conv-form" data-conv-form novalidate><label class="sr" for="rv-conv-in">Message everyone reviewing</label>
        <textarea id="rv-conv-in" class="input" rows="2" maxlength="5000" placeholder="Write to everyone reviewing…" data-conv-in></textarea>
        <div class="rv-conv-acts"><span class="small muted">Ctrl + Enter to send</span><button type="submit" class="btn sm primary" data-conv-send>Send</button></div></form>`
        : html`<p class="small muted">${S.frozen ? 'The review is closed: the conversation is read-only.' : ''}</p>`}
    </div>`);
    const list = $('[data-conv-list]', panel); if (list) list.scrollTop = list.scrollHeight;
    if (S.loaded && !msgs && !S.convBusy) { S.convBusy = true; loadConversation().finally(() => { S.convBusy = false; if (S.tab === 'conversation') drawConversation(); }); }
  }
  async function sendMessage(text) {
    const body = String(text || '').trim(); if (!body) return;
    try {
      const root = [...S.conv].sort((x, y) => x.id - y.id)[0];
      if (root) await API.reply(root.id, { body });
      else await API.create({ asset: a.id, assetLabel: a.title, type: 'other', title: M.CONVERSATION_TITLE, topic: 'conversation', message: body, url: location.href, path: location.pathname, pageTitle: document.title });
      await reload({ quiet: true }); S.convMsgs = null; await loadConversation(); drawPanel();
      $('[data-conv-in]', panel)?.focus();
      say('Message sent.');
    } catch (ex) { toast(ex.message || 'The message couldn\'t be sent.', { error: true }); }
  }
  function drawListView() {
    const openCount = openNow();
    render(panel, html`<div class="rv-lv">
      <div class="rv-ph">${panelTabs(openCount)}
        <span class="rv-grow"></span>
        <button type="button" class="rv-hide" data-sheet-close aria-label="Hide comments" title="Hide comments"><span>Hide</span>${raw(SVG('<path d="m9 6 6 6-6 6"/>', 16))}</button></div>
      <div class="rv-findrow"><div class="rv-search">${raw(I.search)}<label class="sr" for="rv-q">Search comments</label><input id="rv-q" class="input" type="search" data-q placeholder="Search comments" value="${S.q}" autocomplete="off" /></div>
        <button type="button" class="rv-filt${activeFilters() ? ' is-set' : ''}" data-filters-toggle aria-expanded="${String(!!S.filtersOpen)}" aria-controls="rv-fbar">${raw(SVG('<path d="M4 6h16M7 12h10M10 18h4"/>', 16))}<span>Filter${activeFilters() ? ` · ${activeFilters()}` : ''}</span></button>
        ${S.loaded && !S.failed ? dd('pmore', { label: '', aria: 'Comment options: emails and export', items: [['each', 'Email me each update'], ['digest', 'Email me one daily digest'], ...(S.items.length ? [['export', 'Export feedback…']] : [])], value: S.digestMe ? 'digest' : 'each', onPick: (v) => (v === 'export' ? exportDialog() : setDigest(v)), cls: 'rv-pmore', icon: I.more }) : ''}</div>
      <div class="rv-seg rv-tabs" role="radiogroup" aria-label="Show">${M.FILTERS.map(([k, l]) => html`<button type="button" role="radio" data-filter="${k}" aria-checked="${String(S.filter === k)}" tabindex="${S.filter === k ? 0 : -1}">${l}</button>`)}</div>
      <div data-fbar id="rv-fbar"${S.filtersOpen ? '' : ' hidden'}>${filterBar()}</div>
      ${canGroup() && (S.bulk || shownOpen().length > 1) ? html`<div class="rv-bulkrow">${S.bulk ? html`<div class="rv-bulkbar" role="group" aria-label="Bulk actions">
          <span class="small"><b data-picked-n>${S.picked.size}</b> selected</span>
          <button type="button" class="link small" data-pick-all>Select all shown</button>
          <span class="rv-grow"></span>
          ${S.canManage ? html`<div class="menu"><button type="button" class="vbtn rv-ddb" data-bulk-assign aria-expanded="false"${S.picked.size ? '' : ' disabled'}>${raw(I.person)}<span>Assign</span></button></div>
          <button type="button" class="btn sm" data-bulk="in_progress"${S.picked.size ? '' : ' disabled'}>In progress</button>` : ''}
          <button type="button" class="btn sm primary" data-bulk="done"${S.picked.size ? '' : ' disabled'}>${raw(I.check)} Resolve</button>
          <button type="button" class="btn sm ghost" data-bulk-off>Cancel</button></div>
          <form class="rv-inline" data-bulk-assign-form hidden novalidate><label class="small" for="rv-bulk-to">Assign the selected comments to</label>
            <div class="rv-inline-row"><input id="rv-bulk-to" class="input" type="email" data-people autocomplete="off" placeholder="Start typing a name" /><button type="button" class="btn sm ghost" data-bulk-assign-cancel>Cancel</button></div></form>`
        : html`<button type="button" class="link small" data-bulk-on>Select</button><span class="rv-dot" aria-hidden="true">·</span><button type="button" class="link small" data-resolve-shown>Resolve all ${shownOpen().length}</button>`}</div>` : ''}
      <div class="rv-list" data-rv-list></div>
    </div>`);
    drawListBody();
  }
  async function setDigest(v) {
    try { await API.prefs({ digest: v === 'digest' }); S.digestMe = v === 'digest'; drawPanel(); say(S.digestMe ? 'You get one daily digest of comment news.' : 'You get an email for each update.'); }
    catch (ex) { toast(ex.message, { error: true }); }
  }
  /** The comments the panel shows now (all filters), sorted. */
  function listed() {
    if (S.only) return S.only.map(itemOf).filter(Boolean);
    const list = M.applyFilters(S.items, F(true), { rounds: S.rounds, viewRound: roundFor(S.version) });
    return M.sortItems(list, S.group === 'newest' ? 'newest' : 'number');
  }
  let moreObserver = null;
  function drawListBody() {
    const box = $('[data-rv-list]', panel);
    if (!box) { if (S.sel) drawThreadHead(); return; }
    if (!S.loaded) { render(box, html`<p class="muted small" data-rv-loading>${S.failed ? '' : 'Loading comments…'}</p>`); return; }
    if (S.failed) { render(box, html`<div class="rv-empty"><p>Comments can’t be loaded right now.</p><button type="button" class="btn sm" data-rv-retry>Try again</button></div>`); return; }
    const list = listed();
    const total = list.length;
    if (!total) {
      const first = !S.items.length;
      const filtered = S.q || activeFilters();
      const title = first ? 'No comments yet' : filtered ? 'No comments match' : S.filter === 'open' ? 'No open comments' : 'None here';
      const hint = first ? (writable() ? 'Click a spot on the design to add the first one.' : 'Comments left on this asset show here.')
        : filtered ? html`<button type="button" class="link" data-clear-filters>Clear the search and filters</button>`
          : html`<button type="button" class="link" data-filter="all">See all ${plural(S.items.length, 'comment')}</button>`;
      render(box, html`<div class="rv-empty">${raw(SVG('<path d="M4 5h16v11H9l-5 4z"/>', 28))}<p><b>${title}</b></p><p class="small muted">${hint}</p></div>`);
      return;
    }
    // Paged: the first S.limit cards; more as you scroll (or with the button).
    const page = list.slice(0, S.limit);
    const groups = S.only ? [{ key: 'here', title: `${plural(total, 'comment')} here`, items: page }]
      : S.group === 'newest' ? [{ key: 'all', title: '', items: page }]
        : M.groupBy(page, S.group, { versionId: S.version, currentId: current.id, pageLabels: vOf(S.version).pages.map((p) => p.label) });
    const keep = focusKey(box);
    // The count line only while a search or filter narrows the list (the groups carry their own counts).
    render(box, html`${S.q || activeFilters() ? html`<p class="rv-count-line small muted" aria-live="polite">${total === S.items.length ? plural(total, 'comment') : `${total} of ${S.items.length} comments`}</p>` : html`<p class="sr" aria-live="polite">${plural(total, 'comment')} shown</p>`}
      ${S.only ? html`<p class="rv-only small">Showing the comments in that stack. <button type="button" class="link" data-show-all>Show all</button></p>` : ''}
      ${groups.map((g) => g.key === 'earlier' && !S.only ? html`<section class="rv-group rv-earlier" aria-label="Open comments from earlier versions">
        <button type="button" class="rv-earlier-t" data-earlier-toggle aria-expanded="${String(!!S.showEarlier)}">${raw(SVG(S.showEarlier ? '<path d="m6 15 6-6 6 6"/>' : '<path d="m6 9 6 6 6-6"/>', 16))}<span><b>${plural(g.items.length, 'open comment')} from earlier versions</b> <span class="muted small">${S.showEarlier ? 'Hide' : 'Show'}</span></span></button>
        ${S.showEarlier ? html`<p class="small muted rv-earlier-h">Left on an earlier version and not resolved. Resolve the ones the new version deals with${canGroup() ? html`, or <button type="button" class="link" data-resolve-earlier>resolve all ${g.items.length}</button>` : ''}.</p>
        <ul role="list">${g.items.map((it) => html`<li class="${!S.bulk && quickCan(it) ? 'rv-quickable' : ''}">${!S.bulk && quickCan(it) ? html`<button type="button" class="rv-quick" data-quick-resolve="${it.id}" aria-label="Resolve comment ${S.numbers.get(it.id)}" title="Resolve">${raw(I.check)}</button>` : ''}${card(it, g.key)}</li>`)}</ul>` : ''}</section>`
      : html`<section class="rv-group${g.page && g.page === S.page ? ' is-here' : ''}" aria-label="${g.title || 'Comments'}"${g.page ? html` data-gpage="${g.page}"` : ''}${g.page && g.page === S.page ? html` aria-current="page"` : ''}>${g.title ? html`<h3 class="rv-gh">${g.title} · ${g.items.length}</h3>` : ''}
      <ul role="list">${g.items.map((it) => html`<li class="${S.bulk ? 'rv-pickable' : ''}${!S.bulk && quickCan(it) ? ' rv-quickable' : ''}">${!S.bulk && quickCan(it) ? html`<button type="button" class="rv-quick" data-quick-resolve="${it.id}" aria-label="Resolve comment ${S.numbers.get(it.id)}" title="Resolve">${raw(I.check)}</button>` : ''}${S.bulk ? html`<label class="rv-pick"><input type="checkbox" data-pick="${it.id}"${S.picked.has(it.id) ? ' checked' : ''} /><span class="sr">Select comment ${S.numbers.get(it.id)}</span></label>` : ''}${card(it, g.key)}</li>`)}</ul></section>`)}
      ${total > S.limit ? html`<div class="rv-more" data-more-sentinel><button type="button" class="btn sm" data-more-list>Show ${Math.min(PAGE_SIZE, total - S.limit)} more (${total - S.limit} left)</button></div>` : ''}`);
    refocus(box, keep);
    if (moreObserver) moreObserver.disconnect();
    const sentinel = $('[data-more-sentinel]', box);
    if (sentinel && 'IntersectionObserver' in window) {
      moreObserver = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { moreObserver.disconnect(); S.limit += PAGE_SIZE; drawListBody(); } }, { root: box, rootMargin: '120px' });
      moreObserver.observe(sentinel);
    }
  }
  // The list follows the page being viewed (owner, 19 Dec 2026): grouped by page, a page change scrolls that page's
  // comments to the top of the list (the next page with comments if it has none), loading more of the list first if
  // they are past "Show more". Never while a thread is open, and only on a page change: it doesn't fight scrolling.
  const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  /** The element that actually scrolls the list: the list box, or (narrow screens) the panel or sheet around it. */
  function listScroller(box) {
    for (let el = box; el && el !== root.parentNode; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) return el;
    }
    return box;
  }
  function snapToPage() {
    if (S.sel || S.only || S.group !== 'page' || !S.loaded || S.failed) return;
    const box = $('[data-rv-list]', panel);
    if (!box) return;
    const list = listed();
    const pageOf = (it) => (it.anchor && M.onVersion(it, S.version, current.id) ? it.anchor.page || 1 : 0);
    const target = Math.min(...list.map(pageOf).filter((pg) => pg >= S.page), Infinity);
    if (target !== Infinity) {
      // Every comment of that page in the shown part of the list (it is paged in comment-number order).
      let last = -1;
      list.forEach((it, i) => { if (pageOf(it) === target) last = i; });
      if (last >= S.limit) S.limit = Math.ceil((last + 1) / PAGE_SIZE) * PAGE_SIZE;
    }
    drawListBody(); // marks the page being viewed
    const sec = target === Infinity ? null : $(`[data-gpage="${target}"]`, box);
    const sc = listScroller(box);
    const top = sec ? sc.scrollTop + sec.getBoundingClientRect().top - sc.getBoundingClientRect().top - 4 : 0;
    if (typeof sc.scrollTo === 'function') sc.scrollTo({ top: Math.max(0, top), behavior: reduceMotion() ? 'auto' : 'smooth' }); else sc.scrollTop = Math.max(0, top);
  }
  // Back from a comment returns to the same spot in the list (owner, 19 Dec 2026): the list's scroll position (and how
  // much of it was shown) is kept when a comment is opened from the list, and put back on Back.
  let listMemory = null;
  function rememberList() {
    const box = $('[data-rv-list]', panel);
    if (!box) return;
    const sc = listScroller(box);
    listMemory = { top: sc.scrollTop, inBox: sc === box, limit: S.limit };
  }
  function restoreList() {
    const m = listMemory; listMemory = null;
    if (!m) return;
    const box = $('[data-rv-list]', panel);
    if (!box) return;
    if (m.limit > S.limit) { S.limit = m.limit; drawListBody(); }
    const sc = m.inBox ? box : listScroller(box);
    sc.scrollTop = m.top;
  }
  function card(it, gkey) {
    const n = S.numbers.get(it.id);
    const ver = (id) => (versions.find((v) => v.id === id) || {}).version || '?';
    return html`<button type="button" class="rv-card${M.isOpen(it) ? '' : ' is-done'}" data-card="${it.id}" aria-label="Comment ${n} by ${nameOf(it.author_name)}: ${snippet(it.message, 80)}. ${stateLabel(it)}${M.isOpen(it) && it.awaiting_author ? `. ${waitingText(it)}` : ''}${it.replies ? `, ${plural(it.replies, 'reply', 'replies')}` : ''}. Open the conversation.">
      <span class="rv-card-top">${avatar(it.author, '', it.mine ? myEmail() : '')}<b class="rv-card-name">${nameOf(it.author_name)}</b><span class="muted small">${M.ago(it.created_at)}</span><span class="rv-card-n">#${n}</span></span>
      <span class="rv-card-msg">${snippet(it.message, 160)}</span>
      <span class="rv-card-meta small">${cardChip(it)}${it.assignee_person ? html`<span class="rv-card-as">${avatar(it.assignee_person, 'xs')} ${it.assigned_to_me ? 'You' : nameOf(it.assignee_person.name)}</span>` : ''}${it.reactions && it.reactions.agree ? html`<span>${raw(I.up)} ${it.reactions.agree}</span>` : ''}${it.replies ? html`<span>${plural(it.replies, 'reply', 'replies')}</span>` : ''}${gkey === 'earlier' && it.anchor.version ? html`<span>v${ver(it.anchor.version)}</span>` : ''}${(it.carried || []).includes(S.version) ? html`<span>from v${ver(it.anchor.version)}</span>` : ''}</span>
    </button>`;
  }
  // ---- export (owner, 22 Dec 2026): a report for people (HTML) and one for an agent (Markdown + JSON), of all feedback or
  // only what I agreed with, for the version being viewed. js/review-export.js builds them; this gathers the threads and
  // the page pictures (only pages with comments) and hands over a file.
  function exportDialog() {
    const onThis = (it) => M.onVersion(it, S.version, current.id);
    const count = (scope, status) => pickItems(S.items, { scope, status, keep: onThis }).length;
    const v = vOf(S.version);
    const { dlg, close } = openDialog(html`<div class="dlg rv-export"><div class="dlg-head"><h2 id="rv-ex-h">Export feedback</h2>${closeX}</div>
      <p class="small muted">${a.title}, v${v.version}${v.current ? ' (current)' : ''}. Two reports: one for people to read, one for an agent to implement.</p>
      <fieldset class="rv-ex-f"><legend>Which feedback</legend>
        <label><input type="radio" name="ex-scope" value="all" checked /> All feedback <span class="muted small" data-ex-n="all"></span></label>
        <label><input type="radio" name="ex-scope" value="agreed" /> Only feedback I agreed with <span class="muted small" data-ex-n="agreed"></span></label></fieldset>
      <fieldset class="rv-ex-f"><legend>Status</legend>
        <label><input type="radio" name="ex-status" value="all" checked /> Every status (resolved ones as context)</label>
        <label><input type="radio" name="ex-status" value="open" /> Open comments only</label></fieldset>
      <fieldset class="rv-ex-f" data-ex-orderf hidden><legend>Slide order changes</legend>
        <label><input type="radio" name="ex-what" value="both" checked /> Feedback and the slide order changes</label>
        <label><input type="radio" name="ex-what" value="feedback" /> Feedback only</label>
        <label><input type="radio" name="ex-what" value="order" /> Slide order changes only</label></fieldset>
      <p class="small" data-ex-sum aria-live="polite"></p>
      <div class="dlg-foot rv-ex-foot"><button type="button" class="btn" data-ex="human">${raw(I.exportIc)} Report for people (.html)</button><button type="button" class="btn primary" data-ex="agent">${raw(I.exportIc)} Report for an agent (.md)</button></div></div>`, { labelledBy: 'rv-ex-h' });
    const val = (n) => (dlg.querySelector(`[name="${n}"]:checked`) || {}).value;
    const sum = dlg.querySelector('[data-ex-sum]');
    const refresh = () => {
      const st = val('ex-status');
      dlg.querySelector('[data-ex-n="all"]').textContent = `(${count('all', st)})`;
      dlg.querySelector('[data-ex-n="agreed"]').textContent = `(${count('agreed', st)})`;
      // A deck whose order changed in the review: with the feedback, on its own, or not (owner, 23 Dec 2026).
      const moved = orderState ? orderChanges(orderState.order).length : 0;
      dlg.querySelector('[data-ex-orderf]').hidden = !moved;
      const what = moved ? val('ex-what') : 'feedback';
      const n = what === 'order' ? 0 : count(val('ex-scope'), st);
      const withOrder = moved && what !== 'feedback';
      dlg.querySelectorAll('.rv-ex-f:not([data-ex-orderf])').forEach((f) => { f.disabled = what === 'order'; });
      sum.textContent = what === 'order' ? `The ${plural(moved, 'moved slide')}, from their place in the upload to their place now.`
        : n ? `${plural(n, 'comment')}${withOrder ? ` and the ${plural(moved, 'moved slide')}` : ''}${convCount() ? `, plus the conversation (${plural(convCount(), 'message')})` : ''} will be in the report.` : withOrder ? `No comments match; the report will have the ${plural(moved, 'moved slide')}.` : 'No comments match: choose another option.';
      dlg.querySelectorAll('[data-ex]').forEach((b) => { b.disabled = !n && !withOrder; });
    };
    // A deck's slide order and its change log (fetched once for the version shown).
    let orderState = null;
    if (slideOrder) slideOrder(v.id).then((o) => { orderState = o; refresh(); });
    dlg.addEventListener('change', refresh);
    refresh();
    dlg.querySelectorAll('[data-ex]').forEach((b) => b.addEventListener('click', async () => {
      const kind = b.dataset.ex;
      const scope = val('ex-scope'); const status = val('ex-status');
      const what = orderState && orderChanges(orderState.order).length ? val('ex-what') : 'feedback';
      const list = what === 'order' ? [] : pickItems(S.items, { scope, status, keep: onThis });
      dlg.querySelectorAll('[data-ex]').forEach((x) => { x.disabled = true; });
      try {
        sum.textContent = `Gathering ${plural(list.length, 'conversation')}…`;
        const threads = new Map();
        const queue = [...list];
        const work = async () => { while (queue.length) { const it = queue.shift(); try { threads.set(it.id, await API.thread(it.id)); } catch { threads.set(it.id, { comments: [] }); } } };
        await Promise.all([work(), work(), work(), work()]);
        const pages = v.pages.map((p) => ({ label: p.label }));
        if (kind === 'human') {
          const want = [...new Set(list.filter((it) => it.anchor).map((it) => it.anchor.page || 1))];
          let done = 0;
          for (const k of want) {
            sum.textContent = `Adding the pictures (${++done} of ${want.length})…`;
            const pg = v.pages[k - 1];
            if (pg && pg.src) pages[k - 1].image = await pictureOf(pg.src).catch(() => null);
          }
        }
        // A deck's slide order and its change log go with the feedback (owner, 23 Dec 2026).
        const order = what === 'feedback' ? null : (orderState || (slideOrder ? await slideOrder(v.id) : null));
        // The general conversation goes with the feedback (owner, 23 Dec 2026), not with the order changes alone.
        if (what !== 'order' && S.conv.length && !S.convMsgs) await loadConversation();
        const conversation = what !== 'order' ? (S.convMsgs || []) : [];
        const ctx = { conversation, slideOrder: order, asset: { id: a.id, title: a.title, type: a.type }, url: `${location.origin}${location.pathname}`, version: { id: v.id, version: v.version, note: v.note || '' },
          items: list, threads, numbers: S.numbers, pages, scope, status, by: (S.me && S.me.name) || '', now: new Date().toISOString() };
        const slug = (a.title || a.id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
        const stamp = new Date().toISOString().slice(0, 10);
        if (what === 'order') {
          if (kind === 'human') saveFile(orderReportHtml(ctx), `${slug}-slide-order-${stamp}.html`, 'text/html');
          else saveFile(orderReportMd(ctx), `${slug}-slide-order-for-agent-${stamp}.md`, 'text/markdown');
          sum.textContent = 'Saved: the slide order changes.';
        } else {
          if (kind === 'human') saveFile(humanReport(ctx), `${slug}-feedback-${stamp}.html`, 'text/html');
          else saveFile(agentReport(ctx), `${slug}-feedback-for-agent-${stamp}.md`, 'text/markdown');
          sum.textContent = `Saved: ${plural(list.length, 'comment')}.`;
        }
        say(`${kind === 'human' ? 'Report for people' : 'Report for an agent'} saved.`);
      } catch (ex) { sum.textContent = ''; toast(ex.message || 'The report could not be made.', { error: true }); }
      finally { refresh(); }
    }));
    return close;
  }
  /** A page picture as a JPEG data URL (up to 1,400 px wide), for the report for people. */
  async function pictureOf(src) {
    const res = await fetch(src, { credentials: 'same-origin' });
    if (!res.ok) throw new Error('picture');
    const bmp = await createImageBitmap(await res.blob());
    const w = Math.min(1400, bmp.width); const h = Math.round((bmp.height * w) / bmp.width);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(bmp, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.82);
  }
  function saveFile(text, name, type) {
    const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
    const link = document.createElement('a');
    link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  /** Can this person resolve this comment from the list (owner, 22 Dec 2026: without opening it)? The server decides. */
  function quickCan(it) { return S.loaded && !S.frozen && M.isOpen(it) && (S.canManage || !!it.assigned_to_me || !!it.mine); }
  /** Open comments shown now that this person can resolve ("Resolve all shown"). */
  function shownOpen() { return listed().filter((it) => quickCan(it) && !earlierHidden(it)); }
  /** Group actions: managers for everything; anyone for resolving the comments they may resolve. */
  function canGroup() { return S.loaded && !S.frozen && (S.canManage || S.items.some(quickCan)); }
  /**
   * Bulk actions: one call per comment, a few at a time; the result in one line. `ids` defaults to the picked ones.
   * Resolving offers Undo (owner, 22 Dec 2026: group resolve), which reopens exactly the ones it resolved.
   */
  async function bulk(label, fn, ids = [...S.picked], { undo = null } = {}) {
    if (!ids.length) return;
    let ok = 0; let skipped = 0;
    const done = [];
    const queue = [...ids];
    const work = async () => { while (queue.length) { const id = queue.shift(); try { await fn(id); ok++; done.push(id); } catch { skipped++; } } };
    await Promise.all([work(), work(), work(), work()]);
    S.picked.clear();
    if (S.bulk && undo) S.bulk = false;
    await reload({ quiet: true }).catch(() => {});
    const msg = `${label} ${plural(ok, 'comment')}${skipped ? ` (${skipped} skipped: not allowed or already so)` : ''}.`;
    say(msg);
    toast(msg, undo && done.length ? { action: 'Undo', ms: 9000, onAction: () => bulk('Reopened', undo, done) } : {});
  }
  const resolveOne = (id) => API.state(id, { state: 'done' });
  const reopenOne = (id) => API.state(id, { state: 'open' });

  // ---- the thread view
  function drawThreadView() {
    const it = itemOf(S.sel);
    render(panel, html`<div class="rv-tv" data-thread="${it.id}">
      <div class="rv-tv-head" data-tv-head></div>
      <div class="rv-tv-body" data-tv-body tabindex="-1"></div>
      ${S.frozen ? html`<p class="rv-frozen small" role="note">Read-only: this asset was published, so its comments are kept as history.</p>` : replyForm(it)}
    </div>`);
    drawThreadHead();
    drawThreadBody();
    const form = $('[data-reply]', panel);
    if (form) {
      bindReply(it, form);
      // A reply started on this thread earlier is kept (Back, Escape, another thread): it is never lost.
      const kept = replyDrafts.get(it.id);
      if (kept) $('textarea', form).value = kept;
      $('textarea', form).addEventListener('input', (e) => { if (e.target.value.trim()) replyDrafts.set(it.id, e.target.value); else replyDrafts.delete(it.id); });
    }
  }
  const replyDrafts = new Map();
  /** What this person may do on the selected thread (README "Asset review"; enforced by the feedback tool). */
  function rights(it) {
    const acc = (S.thread && S.thread.access) || {};
    const loaded = !!S.thread;
    const frozen = !!acc.frozen || S.frozen;
    const manage = loaded && !frozen && !!acc.can_assign;
    const assignee = loaded && !frozen && !!it.assigned_to_me;
    const author = loaded && !frozen && !!it.mine;
    const open = M.isOpen(it);
    return {
      manage,
      resolve: open && (manage || assignee || author),
      // Owner, 8 Dec 2026: the assignee reopens what they resolved; In progress can go back to Open.
      reopen: !open && (manage || ((author || assignee) && it.status === 'done')),
      progress: open && it.status !== 'in_progress' && (manage || assignee),
      backToOpen: it.status === 'in_progress' && (manage || assignee),
      wont: open && manage,
      place: loaded && !frozen && !it.anchor && (S.canManage || S.isAdmin || it.mine),
      carry: loaded && !frozen && M.fromEarlier(it, current.id) && (S.canManage || S.isAdmin || it.mine),
    };
  }
  function drawThreadHead() {
    const head = $('[data-tv-head]', panel);
    const it = itemOf(S.sel);
    if (!head || !it) return;
    const can = rights(it);
    const menu = [can.progress && ['in_progress', 'Mark in progress'], can.backToOpen && ['open', 'Back to Open'], can.wont && ['wont', 'Won’t change…']].filter(Boolean);
    const more = [can.carry && ['carry', `Carry forward to v${current.version}`, I.forward], can.place && ['place', 'Place on the asset', I.pin], ['copy', 'Copy link to this comment', I.link],
      S.isAdmin && ['dash', 'Open in the feedback dashboard', I.flag]].filter(Boolean);
    const st = stateOf(it);
    const keep = focusKey(head);
    render(head, html`<div class="rv-tv-top">
        <button type="button" class="rv-back" data-back aria-label="Back to all comments">${raw(I.back)}<span>Comments</span></button>
        <h2 class="rv-tv-h" id="rv-tv-h" tabindex="-1">Comment #${S.numbers.get(it.id) || ''}</h2>
        <span class="rv-grow"></span>
        <div class="menu rv-menuwrap"><button type="button" class="rv-icon" data-more-menu aria-haspopup="menu" aria-expanded="false" aria-label="More actions" title="More actions">${raw(I.more)}</button>
          <div class="menu-pop rv-ddpop" role="menu" data-thread-more hidden>${more.map(([k, l, ic]) => html`<button type="button" role="menuitem" data-act="${k}">${raw(ic)} ${l}</button>`)}</div></div>
        <button type="button" class="rv-icon rv-sheet-x" data-sheet-close aria-label="Hide comments" title="Hide comments">${raw(I.close)}</button>
      </div>
      <div class="rv-tv-actions">
        ${menu.length ? html`<div class="menu rv-menuwrap"><button type="button" class="vbtn rv-ddb rv-status st-${st}" data-status-menu aria-haspopup="menu" aria-expanded="false" aria-label="Status: ${stateLabel(it)}. Change status"><span>${stateLabel(it)}</span>${raw(I.chevron)}</button>
            <div class="menu-pop rv-ddpop rv-left" role="menu" data-status-list hidden>${menu.map(([k, l]) => html`<button type="button" role="menuitem" data-set="${k}"><span>${l}</span></button>`)}</div></div>`
          : html`<span class="rv-st st-${st}">${stateLabel(it)}</span>`}
        ${assignChip(it, can)}
        <span class="rv-grow"></span>
        ${can.resolve ? html`<button type="button" class="btn sm primary rv-resolve" data-resolve>${raw(I.check)} Resolve</button>` : ''}
        ${can.reopen ? html`<button type="button" class="btn sm ghost" data-reopen>Reopen</button>` : ''}
      </div>
      <form class="rv-inline" data-assign-form hidden novalidate><label class="small" for="rv-assign-to">Assign to a colleague (they get an email)</label>
        <div class="rv-inline-row"><input id="rv-assign-to" class="input" type="email" data-people autocomplete="off" placeholder="Start typing a name" />
        <button type="button" class="btn sm ghost" data-assign-cancel>Cancel</button></div>
        ${it.assignee_person ? html`<button type="button" class="link small" data-unassign>Unassign ${it.assigned_to_me ? 'me' : nameOf(it.assignee_person.name)}</button>` : ''}</form>
      <form class="rv-inline" data-wont-form hidden novalidate><label class="small" for="rv-wont-r">Why won’t it change? ${nameOf(it.mine ? 'You' : it.author_name)} will see this.</label>
        <textarea id="rv-wont-r" class="input" rows="2" maxlength="2000" required></textarea>
        <p class="rv-err small" role="alert" data-err hidden></p>
        <div class="rv-inline-row rv-end"><button type="button" class="btn sm ghost" data-wont-cancel>Cancel</button><button type="submit" class="btn sm primary">Won’t change</button></div></form>`);
    refocus(head, keep);
  }
  /** Redrawing part of the panel never drops the keyboard focus: the same control (by id or data attribute) gets it back. */
  function focusKey(box) {
    const el = document.activeElement;
    if (!el || !box.contains(el) || el === box) return null;
    if (el.id) return `#${el.id}`;
    const attr = [...el.attributes].find((x) => x.name.startsWith('data-'));
    return attr ? `[${attr.name}${attr.value ? `="${attr.value}"` : ''}]` : null;
  }
  function refocus(box, sel) { if (sel) $(sel, box)?.focus({ preventScroll: true }); }
  function assignChip(it, can) {
    const p = it.assignee_person;
    const who = p ? (it.assigned_to_me ? 'You' : nameOf(p.name)) : '';
    if (can.manage) {
      return html`<button type="button" class="rv-assign-chip${p ? ' is-set' : ''}" data-assign aria-expanded="false" aria-label="${p ? `Assigned to ${who}. Change` : 'Assign this comment'}">${p ? avatar(p, 'xs') : raw(I.person)}<span>${p ? who : 'Assign'}</span></button>`;
    }
    return p ? html`<span class="rv-assign-chip is-static">${avatar(p, 'xs')}<span>${it.assigned_to_me ? 'Assigned to you' : `Assigned to ${who}`}</span></span>` : '';
  }
  function drawThreadBody() {
    const body = $('[data-tv-body]', panel);
    const it = itemOf(S.sel);
    if (!body || !it) return;
    const t = S.thread;
    const item = t ? { ...it, ...t.item, reactions: t.item.reactions || it.reactions } : it;
    const ver = item.anchor && item.anchor.version ? versions.find((v) => v.id === item.anchor.version) : null;
    const keep = focusKey(body);
    render(body, html`<article class="rv-msg">
        <div class="rv-msg-top">${avatar(item.author, '', item.mine ? myEmail() : '')}<b>${nameOf(item.author_name)}</b><span class="muted small">${M.ago(item.created_at)} · ${M.KIND_LABEL[item.type] || item.type}</span></div>
        ${M.isOpen(item) && item.awaiting_author ? html`<p class="rv-waiting small" data-waiting>${waitingText(item)}</p>` : ''}
        <p class="rv-msg-text">${item.message}</p>
        <p class="rv-where small">${describe(item.anchor)}${ver && versions.length > 1 ? ` · v${ver.version}` : ''}${(item.carried || []).length ? ' · carried forward' : ''}${item.anchor ? html` · <button type="button" class="link" data-show-spot>Show on the asset</button>` : ''}</p>
        ${(item.mentions || []).length ? html`<p class="small rv-mentioned">${raw(I.at)} ${item.mentions.map((m) => nameOf(m.name)).join(', ')}</p>` : ''}
        ${reactRow(item)}
      </article>
      ${!t ? html`<p class="muted small" data-thread-loading>Loading the conversation…</p>` : t.comments.length ? html`<ol class="rv-replies" aria-label="Replies">${t.comments.map((c) => html`<li class="${c.kind === 'question' ? 'is-q' : ''}">
        <div class="rv-msg-top">${avatar(c.author, 'sm')}<b>${nameOf(c.author_name)}</b><span class="muted small">${M.ago(c.created_at)}</span>${c.kind === 'question' ? html`<span class="rv-st st-q">${item.mine ? 'Question for you' : `Question for ${nameOf(item.author_name)}`}</span>` : ''}${c.internal ? html`<span class="rv-st">Internal note</span>` : ''}</div>
        <p>${c.body}</p></li>`)}</ol>` : html`<p class="muted small rv-noreplies">No replies yet.</p>`}
      ${S.threadError ? html`<div class="rv-empty"><p role="alert">${S.threadError}</p><button type="button" class="btn sm" data-thread-retry>Try again</button></div>` : ''}`);
    refocus(body, keep);
  }
  function replyForm(it) {
    const q = it.mine && it.awaiting_author;
    return html`<form class="rv-reply" data-reply novalidate>
      ${q ? html`<p class="rv-ask small" role="note">There’s a question for you. Answer it here.</p>` : ''}
      ${it.mine ? '' : html`<div class="rv-askseg" role="radiogroup" aria-label="Reply or ask a question">
          <button type="button" role="radio" data-mode="reply" aria-checked="true" tabindex="0">Reply</button>
          <button type="button" role="radio" data-mode="ask" aria-checked="false" tabindex="-1">Ask ${nameOf(it.author_name)} a question</button></div>
        <p class="rv-askhelp small" data-askhelp hidden>${nameOf(it.author_name)} will be notified and the comment is marked “Waiting for answer” until they reply.</p>`}
      ${mentionField('rv-m-reply')}
      <label class="sr" for="rv-reply">${q ? 'Your answer' : 'Reply'}</label>
      <textarea id="rv-reply" class="input" rows="2" maxlength="5000" placeholder="${q ? 'Your answer…' : 'Reply…'}"></textarea>
      <p class="rv-err small" role="alert" data-err hidden></p>
      <div class="rv-reply-foot">
        <button type="button" class="rv-icon" data-mention-toggle aria-expanded="false" aria-controls="rv-m-reply-box" aria-label="Mention someone" title="Mention someone">${raw(I.at)}</button>
        <span class="rv-grow"></span>
        <button type="submit" class="btn sm primary" data-send>${q ? 'Send answer' : 'Send'}</button>
      </div>
    </form>`;
  }
  function bindReply(item, form) {
    const ta = $('textarea', form);
    bindMentions(form);
    // Reply · Ask <author> a question (owner, 8 Dec 2026: "Ask Cy S. is not clear what that feature will do").
    const seg = $('.rv-askseg', form);
    const label = () => (form._ask ? 'Send question' : item.mine && item.awaiting_author ? 'Send answer' : 'Send');
    const setMode = (ask) => {
      form._ask = ask;
      if (!seg) return;
      $$('[role=radio]', seg).forEach((b) => { const on = (b.dataset.mode === 'ask') === ask; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
      $('[data-askhelp]', form).hidden = !ask;
      $('[data-send]', form).textContent = label();
      ta.placeholder = ask ? `Your question for ${nameOf(item.author_name)}…` : 'Reply…';
    };
    form._ask = false;
    if (seg) {
      seg.addEventListener('click', (e) => { const b = e.target.closest('[role=radio]'); if (b) { setMode(b.dataset.mode === 'ask'); b.focus(); } });
      seg.addEventListener('keydown', (e) => { if (['ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); setMode(!form._ask); $('[aria-checked="true"]', seg).focus(); } });
    }
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = ta.value.trim();
      const err = $('[data-err]', form);
      if (!body) { err.hidden = false; err.textContent = 'Write your reply first.'; ta.focus(); return; }
      err.hidden = true;
      const btn = $('[data-send]', form); btn.disabled = true; btn.textContent = 'Sending…';
      try {
        const asked = !!form._ask;
        const nt = await API.reply(item.id, { body, kind: asked ? 'question' : undefined, mentions: mentionsOf(form) });
        ta.value = ''; replyDrafts.delete(item.id); setMode(false);
        form._mentions.length = 0; render($('[data-chips]', form), '');
        S.thread = nt;
        await reload({ quiet: true }).catch(() => {});
        drawThreadHead(); drawThreadBody();
        const body2 = $('[data-tv-body]', panel); if (body2) body2.scrollTop = body2.scrollHeight;
        say(asked ? 'Question sent.' : 'Reply sent.');
        ta.focus();
      } catch (ex) { err.hidden = false; err.textContent = `${ex.message} Your text is still here.`; }
      btn.disabled = false; btn.textContent = label();
    });
  }

  // ---- selecting a thread
  let selReturn = null;
  /** Open a thread in the panel: its marker is highlighted, the view pans to it if needed, the URL says ?comment=. */
  async function selectThread(id, { focus = true, returnTo = null } = {}) {
    const it = itemOf(id);
    if (!it) return;
    if (S.draft && !(await discardDraft())) return;
    hidePeek();
    if (!S.placing) hint('');
    if (returnTo) selReturn = returnTo;
    // Show it where it was left: its version (compare stays if it is on screen), its page.
    if (it.anchor) {
      const on = panes.some((p) => M.onVersion(it, p.vid, current.id));
      if (!on) { S.version = it.anchor.version && versions.some((v) => v.id === it.anchor.version) ? it.anchor.version : current.id; S.compare = false; S.page = it.anchor.page || 1; buildPanes(); }
      else if ((it.anchor.page || 1) !== S.page) { S.page = it.anchor.page || 1; buildPanes(); }
    }
    const fresh = S.sel !== id;
    if (!S.sel) rememberList(); // opened from the list: Back returns to this spot
    S.sel = id;
    if (fresh) { S.thread = null; S.threadError = null; }
    setUrl(id);
    if (narrow() && !S.panel) setPanel(true, { focus: false });
    drawMarkers();
    if (it.anchor) ensureOnScreen(it);
    drawPanel();
    if (focus) $('#rv-tv-h', panel)?.focus({ preventScroll: true });
    say(`Comment ${S.numbers.get(id)} by ${nameOf(it.author_name)}.`);
    try {
      const t = await API.thread(id);
      if (S.sel !== id) return;
      S.thread = t;
      Object.assign(it, { reactions: t.item.reactions || it.reactions, status: t.item.status, assignee_person: t.item.assignee_person, assigned_to_me: t.item.assigned_to_me });
      drawThreadHead(); drawThreadBody(); drawMarkers();
    } catch (ex) {
      if (S.sel !== id) return;
      S.threadError = ex.message; drawThreadBody();
    }
  }
  /** Back to the list (the marker stays where it is; focus returns to where the person came from). */
  function deselect({ restore = true } = {}) {
    if (!S.sel) return;
    const id = S.sel;
    S.sel = null; S.thread = null; S.threadError = null;
    setUrl(null);
    drawMarkers();
    drawPanel();
    restoreList();
    if (!restore) return;
    const back = (selReturn && $(selReturn, root)) || $(`[data-card="${id}"]`, panel);
    selReturn = null;
    (back || $('[data-filter][aria-checked="true"]', panel) || panel).focus({ preventScroll: true });
  }
  function setUrl(id) {
    try {
      const u = new URL(location.href);
      if (id) u.searchParams.set('comment', String(id)); else u.searchParams.delete('comment');
      history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    } catch { /* ignore */ }
  }
  function ensureOnScreen(it) {
    const p = panes.find((x) => M.onVersion(it, x.vid, current.id)) || panes[0];
    if (!p || !p.iw || !S.view) return;
    const sx = S.view.tx + it.anchor.x * p.iw * S.view.s; const sy = S.view.ty + it.anchor.y * p.ih * S.view.s;
    const cw = p.canvas.clientWidth; const ch = p.canvas.clientHeight;
    if (sx < 24 || sx > cw - 24 || sy < 40 || sy > ch - 64) setView({ ...S.view, tx: S.view.tx + cw / 2 - sx, ty: S.view.ty + ch / 2 - sy });
  }
  function showOnly(ids) {
    if (S.draft) return;
    S.only = ids; S.sel = null; S.thread = null; setUrl(null);
    if (narrow() && !S.panel) setPanel(true, { focus: false });
    drawMarkers(); drawPanel();
    $('[data-card]', panel)?.focus();
    say(`${plural(ids.length, 'comment')} in that stack, listed in the panel.`);
  }

  // ---- panel events
  panel.addEventListener('click', (e) => {
    const tb = e.target.closest('[data-ptab]'); if (!tb) return;
    S.tab = tb.dataset.ptab; drawPanel(); $(`[data-ptab="${S.tab}"]`, panel)?.focus();
  });
  panel.addEventListener('keydown', (e) => {
    if (e.target.matches('[data-conv-in]') && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.target.closest('form').requestSubmit(); return; }
    const tb = e.target.closest('[data-ptab]');
    if (tb && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); S.tab = S.tab === 'comments' ? 'conversation' : 'comments'; drawPanel(); $(`[data-ptab="${S.tab}"]`, panel)?.focus(); }
  });
  panel.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-conv-form]'); if (!f) return;
    e.preventDefault(); e.stopPropagation();
    const ta = $('[data-conv-in]', f); const btn = $('[data-conv-send]', f);
    if (!ta.value.trim()) { ta.focus(); return; }
    btn.disabled = true; sendMessage(ta.value).finally(() => { btn.disabled = false; });
  }, true);
  panel.addEventListener('click', async (e) => {
    const t = e.target;
    const f = t.closest('[data-filter]');
    if (f) { S.filter = f.dataset.filter; S.only = null; S.limit = PAGE_SIZE; drawPanel(); drawMarkers(); drawToolbar(); $(`.rv-seg [data-filter="${S.filter}"]`, panel)?.focus(); return; }
    const c = t.closest('[data-card]');
    if (c) { selectThread(+c.dataset.card, { focus: true }); return; }
    if (t.closest('[data-back]')) { deselect(); return; }
    if (t.closest('[data-sheet-close]')) { setPanel(false); return; }
    if (t.closest('[data-show-all]')) { S.only = null; drawPanel(); drawMarkers(); return; }
    if (t.closest('[data-filters-toggle]')) { S.filtersOpen = !S.filtersOpen; drawPanel(); $('[data-filters-toggle]', panel)?.focus(); return; }
    if (t.closest('[data-clear-filters]')) { Object.assign(S, { q: '', person: '', fPage: '', fType: '', fRound: 'here', group: 'page', limit: PAGE_SIZE }); drawPanel(); drawMarkers(); $('[data-q]', panel)?.focus(); return; }
    if (t.closest('[data-more-list]')) { S.limit += PAGE_SIZE; drawListBody(); return; }
    if (t.closest('[data-export]')) { exportDialog(); return; }
    if (t.closest('[data-bulk-on]')) { S.bulk = true; S.picked.clear(); drawPanel(); $('[data-pick]', panel)?.focus(); return; }
    if (t.closest('[data-bulk-off]')) { S.bulk = false; S.picked.clear(); drawPanel(); $('[data-bulk-on]', panel)?.focus(); return; }
    if (t.closest('[data-pick-all]')) { listed().slice(0, S.limit).forEach((x) => S.picked.add(x.id)); drawPanel(); $('[data-pick-all]', panel)?.focus(); return; }
    const bk = t.closest('[data-bulk]');
    if (bk) { const st = bk.dataset.bulk; await bulk(st === 'done' ? 'Resolved' : 'Marked in progress', (id) => API.state(id, { state: st }), [...S.picked], { undo: st === 'done' ? reopenOne : null }); return; }
    const qr = t.closest('[data-quick-resolve]');
    if (qr) {
      // Resolve from the list, without opening the comment; focus moves to the next row's button (or the list).
      const id = qr.dataset.quickResolve;
      const next = qr.closest('li')?.nextElementSibling?.querySelector('[data-quick-resolve], [data-card]');
      const nextKey = next ? (next.dataset.quickResolve ? `[data-quick-resolve="${next.dataset.quickResolve}"]` : `[data-card="${next.dataset.card}"]`) : null;
      qr.disabled = true;
      await bulk('Resolved', resolveOne, [id], { undo: reopenOne });
      ($(nextKey || '[data-rv-list]', panel) || $('[data-rv-list]', panel))?.focus?.();
      return;
    }
    if (t.closest('[data-earlier-toggle]')) { S.showEarlier = !S.showEarlier; drawListBody(); $('[data-earlier-toggle]', panel)?.focus(); return; }
    if (t.closest('[data-resolve-earlier]')) {
      const ids = S.items.filter((x) => M.fromEarlier(x, current.id) && quickCan(x)).map((x) => x.id);
      if (!ids.length) return;
      if (!(await confirmDialog(`Resolve all ${ids.length} open comments from earlier versions?`, 'They were left on an earlier version. You can undo it straight after.', { ok: `Resolve ${ids.length}` }))) return;
      await bulk('Resolved', resolveOne, ids, { undo: reopenOne });
      return;
    }
    if (t.closest('[data-resolve-shown]')) {
      const ids = shownOpen().map((x) => x.id);
      if (ids.length > 3 && !(await confirmDialog(`Resolve all ${ids.length} comments shown?`, 'Only the comments that match the current filters. You can undo it straight after.', { ok: `Resolve ${ids.length}` }))) return;
      await bulk('Resolved', resolveOne, ids, { undo: reopenOne });
      return;
    }
    if (t.closest('[data-bulk-assign]')) { const f2 = $('[data-bulk-assign-form]', panel); f2.hidden = !f2.hidden; t.closest('[data-bulk-assign]').setAttribute('aria-expanded', String(!f2.hidden)); if (!f2.hidden) $('input', f2).focus(); return; }
    if (t.closest('[data-bulk-assign-cancel]')) { $('[data-bulk-assign-form]', panel).hidden = true; $('[data-bulk-assign]', panel)?.focus(); return; }
    if (t.closest('[data-rv-retry]')) { reload(); return; }
    if (t.closest('[data-thread-retry]')) { const id = S.sel; S.sel = null; selectThread(id); return; }
    if (t.closest('[data-show-spot]')) { const it = itemOf(S.sel); if (it) { ensureOnScreen(it); const mk = $(`[data-mk="${it.id}"]`, stage); if (mk) mk.focus({ preventScroll: true }); else panes[0]?.canvas.scrollIntoView({ block: 'nearest' }); if (narrow()) setPanel(false, { focus: false }); } return; }
    const r = t.closest('[data-react]');
    if (r) { await react(+r.dataset.react, +r.dataset.v, r); return; }
    // Thread header: status menu, more menu, Resolve, Reopen, Assign, Won't change.
    const it = itemOf(S.sel);
    if (!it) return;
    if (t.closest('[data-status-menu]')) { toggleMenu($('[data-status-list]', panel), t.closest('[data-status-menu]')); return; }
    if (t.closest('[data-more-menu]')) { toggleMenu($('[data-thread-more]', panel), t.closest('[data-more-menu]')); return; }
    const set = t.closest('[data-set]');
    if (set) {
      hideMenus();
      if (set.dataset.set === 'wont') { const wf = $('[data-wont-form]', panel); wf.hidden = false; $('textarea', wf).focus(); return; }
      change(it, () => API.state(it.id, { state: set.dataset.set }), set.dataset.set === 'open' ? 'Back to Open.' : 'Marked in progress.', '[data-status-menu]');
      return;
    }
    if (t.closest('[data-resolve]')) { change(it, () => API.state(it.id, { state: 'done' }), 'Resolved.', '[data-reopen]'); return; }
    if (t.closest('[data-reopen]')) { change(it, () => API.state(it.id, { state: 'open' }), 'Reopened.', '[data-resolve]'); return; }
    if (t.closest('[data-assign]')) {
      const af = $('[data-assign-form]', panel); af.hidden = !af.hidden;
      t.closest('[data-assign]').setAttribute('aria-expanded', String(!af.hidden));
      if (!af.hidden) bindAssign(it, af);
      return;
    }
    if (t.closest('[data-assign-cancel]')) { $('[data-assign-form]', panel).hidden = true; $('[data-assign]', panel)?.focus(); return; }
    if (t.closest('[data-unassign]')) { change(it, () => API.assign(it.id, null), 'Unassigned.', '[data-assign]'); return; }
    if (t.closest('[data-wont-cancel]')) { $('[data-wont-form]', panel).hidden = true; $('[data-status-menu]', panel)?.focus(); return; }
    const act = t.closest('[data-act]');
    if (act) {
      hideMenus();
      const k = act.dataset.act;
      if (k === 'carry') change(it, () => API.patch(it.id, { carry_to: current.id }), `Carried forward to v${current.version}.`, '[data-more-menu]');
      if (k === 'place') { S.placing = it.id; hint('Click the spot on the asset this comment is about. Esc cancels.', { sticky: true }); panes[panes.length - 1].canvas.focus(); if (narrow()) setPanel(false, { focus: false }); }
      if (k === 'copy') { const u = new URL(assetUrl()); u.searchParams.set('comment', String(it.id)); try { await navigator.clipboard.writeText(u.href); say('Link copied.'); toast('Link copied.'); } catch { toast(u.href); } }
      if (k === 'dash') window.open(feedbackAdmin(it.id), '_blank', 'noopener');
    }
  });
  panel.addEventListener('submit', (e) => {
    const wf = e.target.closest('[data-wont-form]');
    if (!wf) return;
    e.preventDefault();
    const it = itemOf(S.sel); const reason = $('textarea', wf).value.trim();
    const err = $('[data-err]', wf);
    if (reason.length < 3) { err.hidden = false; err.textContent = 'Say briefly why: the author sees it.'; return; }
    change(it, () => API.state(it.id, { state: 'wont_change', reason }), 'Won’t change: the author sees why.', '[data-reopen]');
  });
  panel.addEventListener('change', (e) => {
    const pk = e.target.closest('[data-pick]');
    if (pk) {
      if (pk.checked) S.picked.add(+pk.dataset.pick); else S.picked.delete(+pk.dataset.pick);
      const n = $('[data-picked-n]', panel); if (n) n.textContent = String(S.picked.size);
      $$('[data-bulk], [data-bulk-assign]', panel).forEach((b) => { b.disabled = !S.picked.size; });
    }
  });
  let qTimer = 0;
  panel.addEventListener('input', (e) => {
    if (!e.target.matches('[data-q]')) return;
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { S.q = e.target.value; S.limit = PAGE_SIZE; drawListBody(); drawMarkers(); drawFilterBar(); }, 150);
  });
  panel.addEventListener('people:select', (e) => {
    if (e.target.closest('[data-bulk-assign-form]') && e.detail && e.detail.email) { const em = e.detail.email; bulk('Assigned', (id) => API.assign(id, em)); }
  });
  panel.addEventListener('keydown', (e) => {
    const bf = e.target.closest('[data-bulk-assign-form]');
    if (bf && e.key === 'Enter') { e.preventDefault(); const v = e.target.value.trim(); if (v) bulk('Assigned', (id) => API.assign(id, v)); }
  });
  panel.addEventListener('keydown', (e) => {
    const f = e.target.closest('.rv-seg [data-filter]');
    if (f && ['ArrowRight', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault();
      const all = $$('.rv-seg [data-filter]', panel); const i = all.indexOf(f);
      all[(i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length].click();
      return;
    }
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (openMenu) { const b = openMenu.btn; hideMenus(); b.focus(); return; }
      const wf = $('[data-wont-form]:not([hidden]), [data-assign-form]:not([hidden])', panel);
      if (wf) { wf.hidden = true; ($('[data-status-menu]', panel) || $('[data-assign]', panel) || panel).focus(); return; }
      if (S.sel) { deselect(); return; }
      if (S.only) { S.only = null; drawPanel(); drawMarkers(); return; }
      if (narrow() && S.panel) setPanel(false);
      return;
    }
    if (e.key === 'Tab' && narrow() && S.panel) {
      const all = $$(FOCUSABLE, panel).filter((x) => x.offsetParent !== null);
      if (e.shiftKey && document.activeElement === all[0]) { e.preventDefault(); all[all.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === all[all.length - 1]) { e.preventDefault(); all[0].focus(); }
    }
  });
  function bindAssign(it, af) {
    if (af._bound) { $('input', af).focus(); return; }
    af._bound = true;
    const input = $('input', af);
    const go = (email) => change(it, () => API.assign(it.id, email || null), email ? 'Assigned. They get an email.' : 'Unassigned.', '[data-assign]');
    input.addEventListener('people:select', (e) => { if (e.detail && e.detail.email) go(e.detail.email); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (input.value.trim()) go(input.value.trim()); } });
    af.addEventListener('submit', (e) => { e.preventDefault(); if (input.value.trim()) go(input.value.trim()); });
    input.focus();
  }
  const feedbackAdmin = (id) => `${location.hostname.startsWith('staging-') ? 'https://staging-feedback.overyondrdev.com' : 'https://feedback.overyondrdev.com'}/admin#item-${id}`;
  /** A change on the selected thread: the API answers with the fresh thread; the list, markers and header update. */
  async function change(item, fn, done, focusSel) {
    try {
      const t = await fn();
      if (t && t.item) S.thread = t;
      await reload({ quiet: true }).catch(() => {});
      say(done);
      if (S.sel === item.id) { drawThreadHead(); drawThreadBody(); }
      const f = (focusSel && $(focusSel, panel)) || $('[data-resolve], [data-reopen], [data-status-menu]', panel) || $('#rv-tv-h', panel);
      f?.focus();
    } catch (ex) { toast(ex.message, { error: true }); }
  }
  async function placeGeneral(id, anchor) {
    S.placing = null; hint('');
    try { await API.patch(id, { anchor }); await reload({ quiet: true }); say('Placed on the asset.'); selectThread(id); } catch (ex) { toast(ex.message, { error: true }); }
  }

  // ---- menus (status, more in the thread; More in the toolbar): one open at a time
  let openMenu = null;
  function toggleMenu(m, btn, force) {
    const open = force ?? m.hidden;
    hideMenus();
    if (!open) return;
    m.hidden = false; btn.setAttribute('aria-expanded', 'true');
    openMenu = { m, btn };
    $$('[role^=menuitem]', m).find((x) => x.offsetParent !== null)?.focus();
  }
  function hideMenus() {
    if (!openMenu) return;
    openMenu.m.hidden = true; openMenu.btn.setAttribute('aria-expanded', 'false');
    openMenu = null;
  }
  document.addEventListener('pointerdown', (e) => { if (openMenu && !openMenu.m.contains(e.target) && !openMenu.btn.contains(e.target)) hideMenus(); });

  // ------------------------------------------------------------------ hint (first use) and notices
  let hintTimer = 0;
  function hint(t, { sticky = false, dismiss = false } = {}) {
    clearTimeout(hintTimer);
    if (!t) { hintEl.hidden = true; return; }
    render(hintEl, html`<span>${raw(I.comment)} ${t}</span>${dismiss ? html`<button type="button" class="rv-icon sm" data-hint-x aria-label="Dismiss the tip">${raw(I.close)}</button>` : ''}`);
    hintEl.hidden = false;
    if (!sticky && !dismiss) hintTimer = setTimeout(() => { hintEl.hidden = true; }, 6000);
  }
  function dismissHint() { if (!S.placing && !hintEl.hidden) { hintEl.hidden = true; store.set(HINT_KEY, '1'); } }
  hintEl.addEventListener('click', (e) => { if (e.target.closest('[data-hint-x]')) dismissHint(); });

  // ------------------------------------------------------------------ toolbar
  // ------------------------------------------------------------------ dropdowns: the site's menu (owner, 8 Dec 2026: "The dropdown boxes
  // don't match the overall site's dropdown styles"). The header's pattern: a pill trigger with a chevron, a white
  // `.menu-pop` list, a check on the current item, arrow keys and Escape. No native <select> in the review.
  const DD = new Map();
  /** A dropdown. items: [[value, label]]; onPick(value) runs when one is chosen. */
  function dd(key, { label, aria, items, value, onPick, cls = '', up = false, dark = false, icon = '' }) {
    DD.set(key, onPick);
    return html`<div class="menu rv-dd${cls ? ` ${cls}` : ''}" data-dd="${key}">
      <button type="button" class="vbtn rv-ddb${dark ? ' is-dark' : ''}" data-dd-btn="${key}" aria-haspopup="menu" aria-expanded="false" aria-label="${aria}" title="${aria}">${raw(icon)}<span>${label}</span>${raw(I.chevron)}</button>
      <div class="menu-pop rv-ddpop${up ? ' rv-up' : ''}" role="menu" aria-label="${aria}" data-dd-pop="${key}" hidden>${items.map(([v, l]) => {
        const on = String(v) === String(value);
        return html`<button type="button" role="menuitemradio" aria-checked="${String(on)}" data-dd-item="${key}" data-v="${v}"><span>${l}</span>${on ? raw(I.check) : ''}</button>`;
      })}</div></div>`;
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-dd-btn]');
    if (b) { toggleMenu($(`[data-dd-pop="${b.dataset.ddBtn}"]`, b.parentElement), b); return; }
    const it = e.target.closest('[data-dd-item]');
    if (it) {
      const key = it.dataset.ddItem; hideMenus();
      const fn = DD.get(key); if (fn) fn(it.dataset.v);
      $(`[data-dd-btn="${key}"]`, root)?.focus({ preventScroll: true });
    }
  });
  root.addEventListener('keydown', (e) => {
    if (!openMenu) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const btn = openMenu.btn; hideMenus(); btn.focus(); return; }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) && openMenu.m.contains(document.activeElement)) {
      e.preventDefault(); e.stopPropagation();
      const all = $$('[role^=menuitem]', openMenu.m).filter((x) => !x.disabled); const i = all.indexOf(document.activeElement);
      const n = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length;
      all[n].focus();
    }
  }, true);

  // ------------------------------------------------------------------ toolbar: every option visible, grouped, shortcuts in the tooltips
  function drawToolbar() {
    drawTab();
    const pct = S.view ? Math.round(S.view.s * 100) : 100;
    const n = maxPages();
    const openCount = openNow();
    // The toolbar redraws as the view changes (zoom, image loads): an open menu stays open, focus stays put.
    const keepMenu = openMenu && toolbar.contains(openMenu.m) ? (openMenu.m.dataset.ddPop || 'more') : null;
    const keepFocus = focusKey(toolbar);
    const tb = (attrs, label, key, ic, extra = '') => html`<button type="button" class="rv-tb${extra}" ${raw(attrs)} title="${label}${key ? ` (${key})` : ''}" aria-label="${label}${key ? ` (${key})` : ''}"${key ? raw(` aria-keyshortcuts="${key}"`) : ''}>${raw(ic)}</button>`;
    render(toolbar, html`
      <div class="rv-tg rv-tools" role="group" aria-label="Tools">${TOOLS.map(([k, l, key, ic]) => html`<button type="button" class="rv-tb${S.tool === k ? ' is-on' : ''}" data-tool="${k}" aria-pressed="${String(S.tool === k)}" title="${l} (${key})" aria-label="${l} (${key})" aria-keyshortcuts="${key}"${k !== 'hand' && !writable() ? ' disabled' : ''}>${raw(ic)}</button>`)}</div>
      <div class="rv-tg rv-zoom" role="group" aria-label="Zoom">${tb('data-zoom="out"', 'Zoom out', '−', I.minus)}
        ${dd('zoom', { label: `${pct}%`, aria: `Zoom ${pct}%: choose a zoom level`, items: ZOOMS, value: zoomValue(), onPick: setZoom, up: true, dark: true, cls: 'rv-pct' })}
        ${tb('data-zoom="in"', 'Zoom in', '+', I.plus)}</div>
      ${n > 1 ? html`<div class="rv-tg rv-pages" role="group" aria-label="${U}"><button type="button" class="rv-tb" data-page="-1" aria-label="Previous ${u} ([)" title="Previous ${u} ([)"${posOf(S.page) <= 1 ? ' disabled' : ''}>${raw(I.prev)}</button>
        <span class="rv-pg" aria-live="polite"><span class="rv-pgw">${U} </span>${posOf(S.page)} / ${n}${seq() && posOf(S.page) !== S.page ? html`<span class="rv-pgo" title="Original ${u} number"> (${u} ${S.page})</span>` : ''}</span>
        <button type="button" class="rv-tb" data-page="1" aria-label="Next ${u} (])" title="Next ${u} (])"${posOf(S.page) >= n ? ' disabled' : ''}>${raw(I.next)}</button></div>` : ''}
      <div class="rv-tg">${tb(`data-markup aria-pressed="${String(S.markup)}"`, S.markup ? 'Hide markup' : 'Show markup', 'M', S.markup ? I.eye : I.eyeOff, S.markup ? '' : ' is-on')}</div>
      ${S.version !== current.id ? html`<div class="rv-tg rv-vchip-g"><span class="rv-vchip">Viewing v${vOf(S.version).version} · <button type="button" class="rv-vchip-back" data-back-current>Back to current</button></span></div>` : ''}
      <div class="rv-tg">${tb('data-full', S.full ? 'Exit full screen' : 'Full screen', 'F', I.full, S.full ? ' is-on' : '')}</div>
      <div class="rv-tg rv-countg"><button type="button" class="rv-tb rv-count" data-panel-toggle aria-expanded="${String(S.panel)}" aria-controls="rv-panel" aria-label="${S.panel ? 'Hide' : 'Show'} comments (${openCount} open)" title="${S.panel ? 'Hide comments' : 'Show comments'}">${raw(I.chat)}<b>${S.loaded ? openCount : '–'}</b></button></div>
      <div class="rv-tg"><div class="menu rv-more">
        <button type="button" class="rv-tb" data-more aria-haspopup="menu" aria-expanded="false" aria-label="More: versions, compare, shortcuts, tutorial" title="More: versions, compare, shortcuts, tutorial">${raw(I.more)}</button>
        <div class="menu-pop rv-ddpop rv-up" role="menu" aria-label="More" data-more-pop hidden>
          ${versions.length > 1 ? html`<p class="rv-menu-h" role="presentation">Version</p>${versions.map((v) => html`<button type="button" role="menuitemradio" aria-checked="${String(v.id === S.version)}" data-setver="${v.id}"><span>v${v.version}${v.current ? ' (current)' : ''}${v.note ? html` <span class="muted small">· ${snippet(v.note, 26)}</span>` : ''}</span>${v.id === S.version ? raw(I.check) : ''}</button>`)}
            <button type="button" role="menuitemcheckbox" aria-checked="${String(S.compare)}" data-compare><span>${raw(I.compare)} Compare versions</span>${S.compare ? raw(I.check) : ''}</button><hr />` : ''}
          <button type="button" role="menuitem" data-keys aria-keyshortcuts="?"><span>${raw(I.keys)} Keyboard shortcuts</span><kbd>?</kbd></button>
          <button type="button" role="menuitem" data-tour><span>${raw(I.tour)} Tutorial</span></button>
          ${d.can && d.can.manage ? html`<hr /><a role="menuitem" href="/manage/asset/${a.id}" data-link data-manage-asset><span>${raw(SVG('<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z"/>', 16))} Manage this asset</span></a>` : ''}
        </div></div></div>`);
    if (keepMenu) {
      const m = keepMenu === 'more' ? $('[data-more-pop]', toolbar) : $(`[data-dd-pop="${keepMenu}"]`, toolbar);
      const btn = keepMenu === 'more' ? $('[data-more]', toolbar) : $(`[data-dd-btn="${keepMenu}"]`, toolbar);
      if (m && btn) { m.hidden = false; btn.setAttribute('aria-expanded', 'true'); openMenu = { m, btn }; } else openMenu = null;
    }
    refocus(toolbar, keepFocus);
  }
  toolbar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.closest('[data-dd]')) return;
    const keep = (sel) => { const x = $(sel, toolbar); if (x) x.focus(); };
    if (b.dataset.tool) { setTool(b.dataset.tool); keep(`[data-tool="${b.dataset.tool}"]`); }
    else if (b.dataset.zoom) { stepZoom(b.dataset.zoom === 'in' ? 1 : -1); keep(`[data-zoom="${b.dataset.zoom}"]`); }
    else if (b.dataset.page) { step(+b.dataset.page); keep(`[data-page="${b.dataset.page}"]`); }
    else if (b.hasAttribute('data-markup')) { setMarkup(!S.markup); keep('[data-markup]'); }
    else if (b.hasAttribute('data-more')) toggleMenu($('[data-more-pop]', toolbar), b);
    else if (b.dataset.setver) { hideMenus(); chooseVersion(b.dataset.setver); keep('[data-more]'); }
    else if (b.hasAttribute('data-back-current')) { chooseVersion(current.id); keep('[data-more]'); }
    else if (b.hasAttribute('data-compare')) { hideMenus(); setCompare(!S.compare); keep('[data-more]'); }
    else if (b.hasAttribute('data-panel-toggle')) setPanel(!S.panel);
    else if (b.hasAttribute('data-full')) { setFull(!S.full); keep('[data-full]'); }
    else if (b.hasAttribute('data-keys')) { hideMenus(); shortcuts(); }
    else if (b.hasAttribute('data-tour')) { hideMenus(); if (hooks.startTour) hooks.startTour(); } // the portal's one tour (app.js)
  });
  function chooseVersion(id) {
    S.version = id;
    S.fRound = 'here';
    if (S.compareWith === S.version) S.compareWith = (versions.find((v) => v.id !== S.version) || {}).id;
    S.page = Math.min(S.page, pagesOf(S.version).length);
    buildPanes(); drawPanel(); drawRound();
    say(`Showing version ${vOf(S.version).version}${roundFor(id) ? `, round ${roundFor(id).number}` : ''}.`);
  }
  function setTool(t) { S.tool = t; panes.forEach((p) => { p.canvas.className = p.canvas.className.replace(/tool-\w+/, `tool-${t}`); }); drawToolbar(); say(`${TOOL_NAME[t]} tool.`); }
  function setMarkup(on) { S.markup = on; drawMarkers(); drawToolbar(); say(on ? 'Comments shown on the asset.' : 'Comments hidden: a clean view of the asset.'); }
  function goPage(n) { const max = maxPages(); if (n < 1 || n > max || n === S.page) return; S.page = n; buildPanes(); snapToPage(); say(`${U} ${n} of ${max}.`); }
  function setCompare(on) { if (!S.compareWith) return; S.compare = on; buildPanes(); drawPanel(); say(on ? `Comparing v${vOf(S.compareWith).version} with v${vOf(S.version).version}.` : 'Compare off.'); }
  function setPanel(on, { focus = true } = {}) {
    S.panel = on;
    if (!narrow()) wideOpen = on;
    if (on && !S.markup) { S.markup = true; drawMarkers(); }
    // A page that opens on Pan (published: viewing first) gets the comment tool while the comments are open.
    if (start.tool === 'hand' && !narrow()) {
      const t = on ? (S.tool === 'hand' ? 'comment' : S.tool) : 'hand';
      if (t !== S.tool) { S.tool = t; panes.forEach((p) => { p.canvas.className = p.canvas.className.replace(/tool-\w+/, `tool-${t}`); }); }
    }
    root.classList.toggle('panel-open', on);
    scrim.hidden = !(on && narrow());
    document.documentElement.classList.toggle('rv-sheet-open', on && narrow());
    drawToolbar();
    drawTab();
    onPanel(on);
    if (on && narrow() && focus) ($('#rv-tv-h', panel) || $('.rv-seg [aria-checked="true"]', panel) || panel).focus();
    if (!on && narrow() && focus) $('[data-panel-toggle]', toolbar)?.focus();
    requestAnimationFrame(() => layout());
  }
  scrim.addEventListener('click', () => setPanel(false));
  // The right-edge tab (owner, 23 Dec 2026: "comments need to be a right side tab that can be open and closed").
  $('.rv-tab', root).addEventListener('click', () => setPanel(true));
  function drawTab() {
    const tab = $('.rv-tab', root); if (!tab) return;
    const n = S.loaded ? openNow() : '–';
    $('[data-tab-n]', tab).textContent = String(n);
    tab.setAttribute('aria-label', `Show comments (${n} open)`);
    tab.setAttribute('aria-expanded', String(S.panel));
  }
  function setFull(on) {
    S.full = on;
    root.classList.toggle('is-full', on);
    document.documentElement.classList.toggle('rv-noscroll', on);
    requestAnimationFrame(() => fitNow());
    say(on ? 'Full screen. Press F or Escape to leave.' : 'Left full screen.');
  }
  function shortcuts() {
    openDialog(html`<div class="dlg"><div class="dlg-head"><h2 id="rv-keys-h">Keyboard shortcuts</h2>${closeX}</div>
      <dl class="rv-keys">${M.SHORTCUTS.map(([k, t]) => html`<dt><kbd>${k}</kbd></dt><dd>${t}</dd>`)}</dl>
      <div class="dlg-foot"><button type="button" class="btn primary" data-close>Done</button></div></div>`, { labelledBy: 'rv-keys-h' });
  }

  // ------------------------------------------------------------------ the round header (replaces the messages at the top)
  // Owner, 8 Dec 2026: "The messages at the top aren't useful … won't scale for mass rounds of feedback". One line per
  // round (Ziflow / Filestage / Frame.io): Round 3 · v3 · In review · Due Fri 11 Dec · 3 of 6 reviewers done · 21 open,
  // with Details (reviewers and decisions, due date, "require approval", summary and digest, the rounds history).
  const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const fmtDue = (day) => (day ? new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
  const dueSoon = (day) => !!day && Date.parse(`${day}T23:59:59Z`) - Date.now() < 2 * 86_400_000;
  const DECIDE = [['approved', 'Approve'], ['changes_requested', 'Request changes'], ['pending', 'Not decided yet']];
  function drawRound() {
    const r = S.review; const dg = S.digest;
    const cur = S.rounds.find((x) => x.current) || null;
    const view = roundFor(S.version) || cur;
    if (!r && !S.canManage && !view) { strip.hidden = true; return; }
    strip.hidden = false;
    const published = r && r.state === 'published';
    const live = !!view && view === cur;
    const state = view ? view.state : r ? r.state : 'none';
    strip.className = `rv-round st-${state}${S.drawer ? ' is-open' : ''}`;
    const v = view && view.version ? versions.find((x) => x.id === view.version) : null;
    const me = view && view.reviewers.find((x) => x.me);
    const pv = published && r.published_version ? vOf(r.published_version) : null;
    const unfinished = published && S.canPublish && assetStatus() !== 'published';
    const bits = view ? [
      html`<b>Round ${view.number}</b>`, v ? `v${v.version}` : null,
      html`<span class="rv-state">${view.label}</span>`,
      view.due_at && !view.closed_at ? html`<span class="${dueSoon(view.due_at) ? 'rv-due is-soon' : 'rv-due'}">Due ${fmtDue(view.due_at)}</span>` : null,
      view.reviewers.length ? `${view.decided} of ${view.reviewers.length} reviewers done` : null,
      // One truth: the same count as the panel's "This round" (open comments here, including those from earlier versions).
      `${live ? M.applyFilters(S.items, { seg: 'open', round: 'here' }, { rounds: S.rounds, viewRound: view }).length : view.counts.open} open`,
      view.counts.questions ? `${view.counts.questions} waiting for an answer` : null,
    ].filter(Boolean) : [html`<span class="rv-state">${r ? r.label : 'Not reviewed yet'}</span>`];
    render(strip, html`<div class="rv-round-line">
        <button type="button" class="rv-round-toggle" data-round-toggle aria-expanded="${String(S.drawer)}" aria-controls="rv-round-drawer" title="Round details">
          ${bits.map((b, i) => html`${i ? html`<span class="rv-sep" aria-hidden="true">·</span>` : ''}<span>${b}</span>`)}${raw(I.chevron)}<span class="sr"> Details</span></button>
        <span class="rv-round-acts">
          ${live && me && !published ? dd('decide', { label: me.decision === 'pending' ? 'Your decision' : `You: ${me.label}`, aria: 'Your decision on this round', items: DECIDE, value: me.decision, onPick: decideRound, cls: `rv-mydecision is-${me.decision}` }) : ''}
          ${S.canManage && !published && (live || !view) ? dd('rstate', { label: view ? 'Set state' : 'Start the review', aria: 'Set the review state', items: M.REVIEW_STATES, value: view ? view.state : '', onPick: (k) => setReviewState(k) }) : ''}
          ${S.canPublish && r && r.state === 'approved' && live ? html`<button type="button" class="btn sm primary" data-publish>Publish…</button>` : ''}
          ${unfinished ? html`<button type="button" class="btn sm primary" data-finish>Finish publishing</button>` : ''}
          ${S.canPublish && published && !unfinished && live ? html`<button type="button" class="btn sm ghost" data-reopen-review>Reopen review…</button>` : ''}
        </span></div>
      ${view && !live ? html`<p class="small rv-flow">You are looking at round ${view.number} (closed${view.outcome ? `: ${M.REVIEW_STATES.find(([k]) => k === view.outcome)?.[1] || (view.outcome === 'published' ? 'Published' : view.outcome)}` : ''}). <button type="button" class="link" data-goto-current>Go to the current round</button></p>` : ''}
      ${published && live ? html`<p class="small rv-flow">Published by ${nameOf(r.published_by_name)} on ${fmtDay(r.published_at)}${pv ? ` (version ${pv.version})` : ''}${r.publish_forced ? `, with ${plural(r.open_at_publish, 'comment')} still open` : ''}. Feedback is closed; the comments stay as history.</p>` : ''}
      <div class="rv-round-drawer" id="rv-round-drawer" data-round-drawer${S.drawer ? '' : ' hidden'}>${S.drawer ? drawerBody(view, cur, r, dg, published) : ''}</div>`);
  }
  function drawerBody(view, cur, r, dg, published) {
    const live = !!view && view === cur;
    const edit = S.canManage && live && !published;
    return html`<div class="rv-drawer-grid">
      <section class="rv-dsec" aria-labelledby="rv-d-rev"><h3 id="rv-d-rev" class="rv-gh">Reviewers${view ? ` · ${view.decided} of ${view.reviewers.length} done` : ''}</h3>
        ${view && view.reviewers.length ? html`<ul class="rv-revs" role="list">${view.reviewers.map((x) => html`<li>${avatar(x, 'sm')}<span class="rv-rev-name">${nameOf(x.name)}</span>
            <span class="rv-st st-dec-${x.decision}">${x.label}</span><span class="small muted">${plural(x.comments, 'comment')}</span>
            ${edit ? html`<button type="button" class="rv-icon sm" data-rm-reviewer="${x.id}" aria-label="Remove ${nameOf(x.name)} from this round" title="Remove">${raw(I.close)}</button>` : ''}</li>`)}</ul>`
          : html`<p class="small muted">No named reviewers${edit ? ': add the people whose decision you need.' : '.'}</p>`}
        ${edit ? html`<div class="rv-inline-row"><label class="sr" for="rv-add-rev">Add a reviewer</label><input id="rv-add-rev" class="input" type="email" data-people data-add-reviewer autocomplete="off" placeholder="Add a reviewer: start typing a name" /></div>
          <label class="rv-switch small"><input type="checkbox" data-require${view && view.require_reviewers ? ' checked' : ''} /> Require these reviewers to approve before it can be Approved</label>
          <div class="rv-inline-row"><label class="small" for="rv-due">Due date</label><input id="rv-due" class="input rv-date" type="date" data-due value="${(view && view.due_at) || ''}" /></div>` : view && view.require_reviewers ? html`<p class="small muted">Every named reviewer must approve before this round can be Approved.</p>` : ''}
      </section>
      <section class="rv-dsec" aria-labelledby="rv-d-sum"><h3 id="rv-d-sum" class="rv-gh">Summary</h3>
        ${edit ? html`<div class="rv-inline-row"><label class="sr" for="rv-sum">Summary for the team</label><input id="rv-sum" class="input" maxlength="280" data-summary placeholder="One line for the team" value="${(r && r.summary) || ''}" /><button type="button" class="btn sm" data-save-summary>Save</button></div>`
          : html`<p class="small">${(view && view.summary) || (r && live && r.summary) || 'No summary.'}</p>`}
        ${dg && live && !published ? html`<p class="rv-digest small"><span>${dg.text}</span>${dg.ai ? html`<span class="rv-ai">${raw(I.sparkle)} ${dg.ai}</span>` : ''}
          ${S.canManage && dg.open > 1 ? html`<button type="button" class="link small" data-digest>${dg.ai ? 'Summarise again' : 'Summarise themes'}</button>` : ''}</p>` : ''}
      </section>
      <section class="rv-dsec" aria-labelledby="rv-d-hist"><h3 id="rv-d-hist" class="rv-gh">Rounds</h3>
        ${S.rounds.length ? html`<ol class="rv-rounds" role="list">${[...S.rounds].reverse().map((x) => {
          const xv = versions.find((vv) => vv.id === x.version);
          return html`<li><button type="button" class="rv-round-row${x === view ? ' is-on' : ''}" data-goto-round="${x.number}"${xv ? '' : ' disabled'} aria-current="${String(x === view)}">
            <b>Round ${x.number}</b><span>${xv ? `v${xv.version}` : 'older version'}</span><span class="rv-st st-${x.state}">${x.label}</span>
            <span class="small muted">${x.counts.total} comments · ${x.counts.resolved} resolved${x.closed_at ? ` · closed ${fmtDay(x.closed_at)}` : x.current ? ' · current' : ''}</span></button></li>`;
        })}</ol>` : html`<p class="small muted">The first round starts when a Brand admin or owner sets the review state.</p>`}
      </section></div>`;
  }
  async function decideRound(decision) {
    try { await API.decision(a.id, decision); await reload({ quiet: true }); say(decision === 'approved' ? 'You approved this round.' : decision === 'changes_requested' ? 'You requested changes.' : 'Your decision is cleared.'); }
    catch (ex) { toast(ex.message, { error: true }); }
  }
  async function setReviewState(state) {
    try {
      const r = await API.setState(a.id, { state, summary: (S.review && S.review.summary) || '', version: current.id });
      S.review = r.review; await reload({ quiet: true }).catch(() => {}); say(`Review state: ${r.review.label}.`);
    } catch (ex) { toast(ex.message, { error: true }); }
  }
  async function roundChange(body, done) {
    try { await API.round(a.id, body); await reload({ quiet: true }); if (done) say(done); }
    catch (ex) { toast(ex.message, { error: true }); }
  }
  strip.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('[data-round-toggle]')) { S.drawer = !S.drawer; drawRound(); $('[data-round-toggle]', strip)?.focus(); return; }
    if (t.closest('[data-publish]')) publishDialog();
    if (t.closest('[data-finish]')) finishPublish(t.closest('[data-finish]'));
    if (t.closest('[data-reopen-review]')) reopenDialog();
    if (t.closest('[data-goto-current]')) { chooseVersion(current.id); return; }
    const g = t.closest('[data-goto-round]');
    if (g) { const x = S.rounds.find((rr) => String(rr.number) === g.dataset.gotoRound); if (x && x.version && versions.some((vv) => vv.id === x.version)) chooseVersion(x.version); return; }
    const rm = t.closest('[data-rm-reviewer]');
    if (rm) { roundChange({ remove: [Number(rm.dataset.rmReviewer)] }, 'Reviewer removed.'); return; }
    if (t.closest('[data-save-summary]')) { const v = $('[data-summary]', strip).value; const view = S.rounds.find((x) => x.current); try { const r = await API.setState(a.id, { state: view ? view.state : 'in_review', summary: v, version: current.id }); S.review = r.review; await reload({ quiet: true }); say('Summary saved.'); } catch (ex) { toast(ex.message, { error: true }); } return; }
    const dgb = t.closest('[data-digest]');
    if (dgb) {
      dgb.disabled = true; dgb.textContent = 'Summarising…';
      try { const r = await API.digest(a.id); S.digest = r.digest; drawRound(); say('Summary updated.'); } catch (ex) { toast(ex.message, { error: true }); dgb.disabled = false; dgb.textContent = 'Summarise themes'; }
    }
  });
  strip.addEventListener('change', (e) => {
    if (e.target.matches('[data-require]')) roundChange({ require_reviewers: e.target.checked }, e.target.checked ? 'Named reviewers must approve.' : 'Approval no longer waits for every reviewer.');
    if (e.target.matches('[data-due]')) roundChange({ due_at: e.target.value || null }, e.target.value ? `Due ${fmtDue(e.target.value)}.` : 'No due date.');
  });
  strip.addEventListener('people:select', (e) => { if (e.target.matches('[data-add-reviewer]') && e.detail && e.detail.email) roundChange({ add: [e.detail.email] }, 'Reviewer added.'); });
  strip.addEventListener('keydown', (e) => {
    if (e.target.matches('[data-add-reviewer]') && e.key === 'Enter') { e.preventDefault(); const v = e.target.value.trim(); if (v) roundChange({ add: [v] }, 'Reviewer added.'); }
    if (e.key === 'Escape' && S.drawer && !openMenu) { e.stopPropagation(); S.drawer = false; drawRound(); $('[data-round-toggle]', strip)?.focus(); }
  });
  /** Publish, in one confirmed step: the feedback tool freezes the review (only when Approved), then the library publishes. */
  function publishDialog() {
    const open = M.stillOpen(S.items);
    const v = vOf(S.review.version || current.id);
    const { dlg, close } = openDialog(html`<form class="dlg" data-publish-form>
      <div class="dlg-head"><div><p class="eyebrow">Publish</p><h2 id="pub-h">Publish ${a.title}${versions.length > 1 ? ` (version ${v.version})` : ''}?</h2></div>${closeX}</div>
      <p>${M.PUBLISH_MEANS}</p>
      ${open.length ? html`<div class="rv-pub-open"><p><b>${plural(open.length, 'comment')} still open or in progress:</b></p>
        <ul>${open.slice(0, 8).map((it) => html`<li>${avatar(it.author, 'xs')} <span>${snippet(it.message, 90)}</span> <span class="rv-st st-${stateOf(it)}">${stateLabel(it)}</span></li>`)}</ul>
        ${open.length > 8 ? html`<p class="small muted">…and ${open.length - 8} more.</p>` : ''}
        <label class="rv-check"><input type="checkbox" name="force" data-force /> Publish anyway (recorded in the audit)</label></div>`
        : html`<p class="small muted">Every comment is resolved.</p>`}
      <p class="rv-err small" role="alert" data-err hidden></p>
      <div class="dlg-foot"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary" data-go>Publish</button></div>
    </form>`, { labelledBy: 'pub-h' });
    const f = $('[data-publish-form]', dlg); const go = $('[data-go]', f); const force = $('[data-force]', f);
    const sync = () => { go.disabled = !!(force && !force.checked); };
    if (force) force.addEventListener('change', sync);
    sync();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      go.disabled = true; go.textContent = 'Publishing…';
      const err = $('[data-err]', f);
      try {
        await API.publish(a.id, { version: current.id, force: !!(force && force.checked) });
        await publishAsset({ version: current.id, forced: !!(force && force.checked) });
        close();
        toast('Published: it is the official asset now.');
        afterPublish();
      } catch (ex) {
        err.hidden = false; err.textContent = ex.message;
        go.textContent = 'Publish'; sync();
        await reload({ quiet: true }).catch(() => {});
      }
    });
  }
  async function finishPublish(btn) {
    btn.disabled = true;
    try { await publishAsset({ version: S.review.published_version || current.id, forced: S.review.publish_forced }); toast('Published.'); afterPublish(); }
    catch (ex) { toast(ex.message, { error: true }); btn.disabled = false; }
  }
  function reopenDialog() {
    const { dlg, close } = openDialog(html`<form class="dlg" data-reopen-form>
      <div class="dlg-head"><div><p class="eyebrow">Reopen review</p><h2 id="reo-h">Start a new review round?</h2></div>${closeX}</div>
      <p>The asset stays published. Comments can be left again, on version ${current.version}; the last publication stays on record.</p>
      <div class="dlg-foot"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Reopen review</button></div></form>`, { labelledBy: 'reo-h' });
    $('form', dlg).addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await API.reopen(a.id, current.id); close(); say('Review reopened.'); await reload(); } catch (ex) { toast(ex.message, { error: true }); }
    });
  }
  // ------------------------------------------------------------------ data
  async function reload({ quiet = false } = {}) {
    try {
      const r = await API.load(a.id);
      S.conv = (r.items || []).filter(M.isConversation); S.items = (r.items || []).filter((it) => !M.isConversation(it)); S.scope = r.scope; S.canManage = !!r.can_manage; S.isAdmin = !!r.is_admin;
      S.canPublish = !!r.can_publish; S.visibility = r.visibility || 'own'; S.frozen = !!r.frozen;
      S.review = r.review || null; S.digest = r.digest || null; S.me = r.me || null;
      S.rounds = r.rounds || []; S.digestMe = !!r.digest_me;
      S.numbers = M.numberItems(S.items);
      S.convMsgs = null; // reloaded when the Conversation tab is shown
      S.loaded = true; S.failed = false;
      // Published: the strip above says so (once); the canvas stays clear of notices.
      notice.hidden = true;
      if (S.sel && !itemOf(S.sel)) { S.sel = null; S.thread = null; }
    } catch (ex) {
      if (quiet) throw ex;
      S.failed = true; S.loaded = false;
      render(notice, html`<p>${raw(I.chat)} <span>Comments can’t be loaded right now. The asset is fine to view; you can comment again in a moment.</span></p><button type="button" class="btn sm" data-rv-retry>Try again</button>`);
      notice.hidden = false;
      $('[data-rv-retry]', notice).addEventListener('click', () => { notice.hidden = true; reload(); });
    }
    drawRound(); drawMarkers(); drawToolbar();
    // Keep a thread's reply text: only its header and body are redrawn while it is open.
    if (S.sel && $('[data-tv-head]', panel)) { drawThreadHead(); drawThreadBody(); } else drawPanel();
  }

  // ------------------------------------------------------------------ keyboard shortcuts (anywhere on the page, not while typing)
  const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  function onKey(e) {
    if (!root.isConnected) { cleanup(); return; }
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') {
      if (openMenu) { const b = openMenu.btn; hideMenus(); b.focus(); return; }
      if (S.placing) { S.placing = null; hint(''); return; }
      if (S.draft) { discardDraft(); return; }
      if (S.sel) { deselect(); return; }
      if (S.only) { S.only = null; drawPanel(); drawMarkers(); return; }
      if (narrow() && S.panel) { setPanel(false); return; }
      if (S.full) { setFull(false); return; }
      if (S.cross) { S.cross = null; drawMarkers(); }
      return;
    }
    if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' && root.contains(document.activeElement) && document.activeElement.matches('[data-canvas]')) { e.preventDefault(); if (!S.space) { S.space = true; panes.forEach((p) => p.canvas.classList.add('is-space')); } return; }
    const k = e.key.toLowerCase();
    const r = root.getBoundingClientRect();
    if (!(r.bottom > 0 && r.top < innerHeight)) return;
    // Triage with a comment open: R resolves it, A assigns it (A is the Area tool otherwise).
    if (S.sel && k === 'r' && !e.shiftKey) { const b = $('[data-resolve]', panel); if (b) { e.preventDefault(); b.click(); } return; }
    if (S.sel && k === 'a' && !e.shiftKey && $('[data-assign]', panel)) { e.preventDefault(); $('[data-assign]', panel).click(); return; }
    if (M.TOOL_KEYS[k] && !e.shiftKey) { if (M.TOOL_KEYS[k] !== 'hand' && !writable()) return; e.preventDefault(); setTool(M.TOOL_KEYS[k]); return; }
    if (k === '+' || k === '=') { e.preventDefault(); stepZoom(1); return; }
    if (k === '-' || k === '_') { e.preventDefault(); stepZoom(-1); return; }
    if (k === '0') { e.preventDefault(); fitNow(); return; }
    if (k === '[') { e.preventDefault(); step(-1); return; }
    if (k === ']') { e.preventDefault(); step(1); return; }
    if (k === 'm') { e.preventDefault(); setMarkup(!S.markup); return; }
    if (k === 'f') { e.preventDefault(); setFull(!S.full); return; }
    if (k === '?') { e.preventDefault(); shortcuts(); return; }
    if (k === 'j' || k === 'k') {
      e.preventDefault();
      const list = listed();
      if (!list.length) return;
      const i = list.findIndex((it) => it.id === S.sel);
      selectThread(list[(i + (k === 'j' ? 1 : -1) + list.length) % list.length].id, { focus: false });
    }
  }
  function onKeyUp(e) { if (e.key === ' ' && S.space) { S.space = false; panes.forEach((p) => p.canvas.classList.remove('is-space')); } }
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', onKeyUp);
  const ro = new ResizeObserver(() => { if (!root.isConnected) { cleanup(); return; } layout(!!S.fitMode); });
  const mqNarrow = matchMedia('(max-width: 999px)');
  // Narrow → wide reopens the panel only if it was open on wide before (or the page opens with it), so a published page's
  // clean view stays clean when the window is resized.
  const onMq = () => { if (mqNarrow.matches) { wideOpen = S.panel; setPanel(false, { focus: false }); } else setPanel(wideOpen, { focus: false }); };
  mqNarrow.addEventListener('change', onMq);
  function cleanup() {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('keyup', onKeyUp);
    document.removeEventListener('pointerdown', onOutside, true);
    mqNarrow.removeEventListener('change', onMq);
    document.documentElement.classList.remove('rv-noscroll', 'rv-sheet-open');
    ro.disconnect();
  }

  // ------------------------------------------------------------------ start
  buildPanes();
  ro.observe(panesEl);
  root.classList.toggle('panel-open', S.panel);
  drawPanel();
  drawToolbar();
  reload().then(() => {
    // ?comment=<id> (emails, the dashboard, Copy link): open that thread.
    const want = Number(new URLSearchParams(location.search).get('comment'));
    if (want && itemOf(want)) {
      if (!M.isOpen(itemOf(want)) && S.filter === 'open') S.filter = 'all';
      selectThread(want, { focus: false });
    }
  });
  return {
    root,
    /** Change the canvas background (logos: the preview background picker). */
    setBackground(cls) {
      S.bg = cls;
      panes.forEach((p) => { p.canvas.className = p.canvas.className.replace(/\s?(bg-[\w-]+|is-vector)/g, ''); if (cls) p.canvas.classList.add(...cls.split(' ').filter(Boolean)); });
    },
    state: S,
    reload,
    /** Show page (slide) n, 1-based (the deck's All slides view). */
    goPage: (n) => goPage(n),
    /** Open the comments panel (the published page's "Comments" link). */
    /** Download a deck's slide order changes on their own ('human' .html | 'agent' .md), from All slides. */
    downloadOrder(kind, order) {
      const v = vOf(current.id);
      const ctx = { asset: { id: a.id, title: a.title, type: a.type }, url: `${location.origin}${location.pathname}`, version: { id: v.id, version: v.version }, slideOrder: order, now: new Date().toISOString() };
      const slug = (a.title || a.id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
      const stamp = new Date().toISOString().slice(0, 10);
      if (kind === 'human') saveFile(orderReportHtml(ctx), `${slug}-slide-order-${stamp}.html`, 'text/html');
      else saveFile(orderReportMd(ctx), `${slug}-slide-order-for-agent-${stamp}.md`, 'text/markdown');
    },
    /** The deck's order changed (thumbnails, All slides): redraw the page position. */
    orderChanged: () => drawToolbar(),
    /** Hide the comments panel. */
    closeComments: () => setPanel(false),
    /** Whether the comments panel is open. */
    commentsOpen: () => S.panel,
    openComments: () => { setPanel(true); root.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); },
    /** Open comments per page on the current version: Map page → count. */
    pageCounts() {
      const m = new Map();
      for (const it of S.items) if (it.anchor && M.onVersion(it, current.id, current.id) && M.isOpen(it)) { const p = it.anchor.page || 1; m.set(p, (m.get(p) || 0) + 1); }
      return m;
    },
  };
}
