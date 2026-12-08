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
import { $, $$, closeX, confirmDialog, html, openDialog, raw, render, toast } from './core.js';
import { review as API } from './review-api.js';
import * as M from './review-model.js';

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
};
// The toolbar's tools (Arrow and Highlight are in More, to keep the toolbar calm).
const TOOLS = [['comment', 'Comment', 'C', I.comment], ['area', 'Area', 'A', I.area], ['hand', 'Pan', 'H', I.hand]];
const MORE_TOOLS = [['arrow', 'Arrow', 'L', I.arrow], ['pen', 'Highlight', 'P', I.pen]];
const TOOL_NAME = Object.fromEntries([...TOOLS, ...MORE_TOOLS].map(([k, l]) => [k, l]));
const phone = () => matchMedia('(max-width: 640px)').matches;
const narrow = () => matchMedia('(max-width: 999px)').matches;
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const nameOf = (s) => s || 'A colleague';
const avatar = (p, cls = '') => html`<span class="rv-av ${cls}" data-bg="${M.hueColor(p && p.hue)}" aria-hidden="true">${(p && p.initials) || '?'}</span>`;
const snippet = (s, n = 140) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const setXY = (el, x, y) => { el.style.left = `${x}px`; el.style.top = `${y}px`; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const HINT_KEY = 'rv-hint-seen';
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

/** The one status vocabulary (chips, filters, menus, markers): Open, In progress, Resolved, Won't change. */
const stateOf = (it) => (M.isOpen(it) ? (it.status === 'in_progress' ? 'in_progress' : 'open') : it.status === 'done' || it.status === 'already_fixed' ? 'done' : it.status);
const stateLabel = (it) => (stateOf(it) === 'open' ? 'Open' : stateOf(it) === 'in_progress' ? 'In progress' : M.STATUS[it.status] || it.status);

/**
 * Mount the review viewer for an asset page. `d` is GET /api/assets/:id (with d.review.versions). Options:
 * siteFeedback() opens "Feedback about this site"; publishAsset/afterPublish/assetStatus: the library's side of Publish.
 */
export function mountReview(host, d, { siteFeedback = null, publishAsset = async () => {}, afterPublish = () => {}, assetStatus = () => d.asset.status } = {}) {
  const a = d.asset;
  const versions = (d.review && d.review.versions) || [];
  const current = versions.find((v) => v.current) || versions[0];
  if (!current) return null;
  const S = {
    version: current.id, compare: false, compareWith: (versions.find((v) => !v.current) || {}).id || null,
    page: 1, tool: 'comment', markup: true, filter: 'open', person: '', sort: 'number', items: [], numbers: new Map(),
    me: null, scope: 'own', canManage: false, isAdmin: false, canPublish: false, review: null, digest: null, frozen: false,
    loaded: false, failed: false, view: null, fitS: 1, sel: null, thread: null, only: null, draft: null, hover: null, cross: null,
    panel: !narrow(), space: false, placing: null, full: false,
  };
  const vOf = (id) => versions.find((v) => v.id === id) || current;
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
  }

  /** Size every pane's image and layer to the shared view; draw markers and shapes. `refit`: fit when no view yet. */
  function layout(refit = false) {
    const p0 = panes.find((p) => p.iw && p.ih);
    if (!p0 || !root.isConnected) return;
    const cw = p0.canvas.clientWidth; const ch = p0.canvas.clientHeight;
    if (!cw || !ch) return;
    // Keep the floating toolbar clear of the page: fit inside the canvas minus the toolbar's strip at the bottom.
    const fit = M.fitView(cw, ch - (phone() ? 44 : 56), p0.iw, p0.ih, phone() ? 12 : 24);
    S.fitS = fit.s;
    if (!S.view || (refit && S.fit !== false)) { S.view = fit; S.fit = true; }
    for (const p of panes) {
      if (!p.iw || !p.ih) continue;
      const w = p.iw * S.view.s; const h = p.ih * S.view.s;
      for (const el of [p.img, p.layer]) { if (!el) continue; el.style.width = `${w}px`; el.style.height = `${h}px`; el.style.transform = `translate(${S.view.tx}px, ${S.view.ty}px)`; }
      p.canvas.classList.toggle('is-zoomed', S.view.s > S.fitS * 1.02);
    }
    drawMarkers();
    drawToolbar();
    if (S.draft && !compose.hidden) placeComposer();
  }
  function setView(v, { fit = false } = {}) {
    const p0 = panes.find((p) => p.iw);
    if (!p0) return;
    S.view = fit ? v : M.clampPan(v, p0.canvas.clientWidth, p0.canvas.clientHeight, p0.iw, p0.ih);
    S.fit = fit;
    layout();
  }
  function zoom(factor, cx, cy) {
    const p0 = panes.find((p) => p.iw);
    if (!p0 || !S.view) return;
    const x = cx ?? p0.canvas.clientWidth / 2; const y = cy ?? p0.canvas.clientHeight / 2;
    setView(M.zoomAt(S.view, factor, x, y, S.fitS));
  }
  const fitNow = () => { S.view = null; S.fit = true; layout(true); };

  // ------------------------------------------------------------------ markers, stacks and shapes
  const shown = () => M.filterItems(S.items, S.filter, S.person);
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
          aria-label="${its.length} comments here, by ${names.join(', ')}. Show them in the list.">${its.slice(0, 3).map((it) => avatar(it.author))}<span class="rv-count">${its.length}</span></button>`;
      })}${S.sel && list.some((it) => it.id === S.sel) && !groups.some((g) => g.ids.length === 1 && g.ids[0] === S.sel)
        ? marker(byId.get(S.sel), p, byId.get(S.sel).anchor.x * w, byId.get(S.sel).anchor.y * h) : ''}${S.draft && S.draft.pane === p.i
        ? html`<span class="rv-mk is-draft" data-draft data-x="${S.draft.anchor.x * w}" data-y="${S.draft.anchor.y * h}" aria-hidden="true">${avatar(S.me || {})}</span>` : ''}`);
      $$('[data-x]', p.marks).forEach((el) => setXY(el, +el.dataset.x, +el.dataset.y));
      drawShapes(p, w, h);
      if (S.cross && S.cross.pane === p.i) { p.cross.hidden = false; setXY(p.cross, S.cross.x * w, S.cross.y * h); } else p.cross.hidden = true;
    }
  }
  function marker(it, p, sx, sy) {
    const n = S.numbers.get(it.id) || '';
    const cls = ['rv-mk', `st-${stateOf(it)}`, M.isOpen(it) ? '' : 'is-done', it.id === S.sel ? 'is-sel' : '', it.awaiting_author && it.mine ? 'is-q' : '',
      it.anchor.version && it.anchor.version !== p.vid ? 'is-carried' : ''].filter(Boolean).join(' ');
    return html`<button type="button" class="${cls}" data-mk="${it.id}" data-x="${sx}" data-y="${sy}" aria-pressed="${String(it.id === S.sel)}" aria-label="${M.markerLabel({ ...it, author_name: nameOf(it.author_name) }, n)}">${avatar(it.author)}<span class="rv-n">${n}</span></button>`;
  }
  function shapeSvg(anchor, w, h, cls = '') {
    if (!anchor) return '';
    const X = (x) => (x * w).toFixed(1); const Y = (y) => (y * h).toFixed(1);
    if (anchor.w && anchor.h) return `<rect class="rv-area ${cls}" x="${X(anchor.x)}" y="${Y(anchor.y)}" width="${(anchor.w * w).toFixed(1)}" height="${(anchor.h * h).toFixed(1)}" rx="6"/>`;
    if (anchor.shape === 'arrow') {
      const x1 = anchor.x2 * w; const y1 = anchor.y2 * h; const x2 = anchor.x * w; const y2 = anchor.y * h;
      const ang = Math.atan2(y2 - y1, x2 - x1); const L = 14;
      const p1 = [x2 - L * Math.cos(ang - 0.45), y2 - L * Math.sin(ang - 0.45)]; const p2 = [x2 - L * Math.cos(ang + 0.45), y2 - L * Math.sin(ang + 0.45)];
      return `<g class="rv-arrow ${cls}"><line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/><polyline points="${p1.map((n) => n.toFixed(1)).join(',')} ${x2.toFixed(1)},${y2.toFixed(1)} ${p2.map((n) => n.toFixed(1)).join(',')}"/></g>`;
    }
    if (anchor.shape === 'pen' && anchor.points) return `<polyline class="rv-pen ${cls}" points="${anchor.points.map((q) => `${X(q[0])},${Y(q[1])}`).join(' ')}"/>`;
    return '';
  }
  function drawShapes(p, w, h) {
    p.svg.setAttribute('width', w); p.svg.setAttribute('height', h); p.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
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
        const v = M.zoomAt(g.view, dd / g.d, g.mid.cx, g.mid.cy, S.fitS);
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
    render(peek, html`<div class="rv-peek-head">${avatar(it.author)}<b>${nameOf(it.author_name)}</b><span class="muted small">${M.ago(it.created_at)}</span></div>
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
  const qchip = (it) => (M.isOpen(it) && it.awaiting_author ? html`<span class="rv-st st-q">${it.mine ? 'Question for you' : 'Question asked'}</span>` : '');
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
    const anchor = M.anchorFor(gest, { asset: a.id, page: S.page, version: pane.vid, ar: pane.iw / pane.ih, label: pg.label || `Page ${S.page}` });
    if (S.placing) { placeGeneral(S.placing, anchor); return; }
    if (S.draft && !(await discardDraft({ ask: true }))) return;
    dismissHint();
    if (S.sel) deselect({ restore: false });
    composeReturn = pane.canvas;
    S.draft = { pane: pane.i, anchor };
    hidePeek();
    drawMarkers();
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
      <div class="rv-cform-row">${avatar(S.me || {}, 'sm')}<label class="sr" for="rv-text">Your comment</label>
        <textarea id="rv-text" class="input" name="message" rows="2" maxlength="5000" placeholder="${S.draft.anchor.w ? 'Comment on this area…' : 'Add a comment…'}" required></textarea></div>
      ${mentionField('rv-m-new')}
      <p class="rv-err small" role="alert" data-err hidden></p>
      <div class="rv-cform-foot">
        <button type="button" class="rv-icon" data-mention-toggle aria-expanded="false" aria-controls="rv-m-new-box" aria-label="Mention someone" title="Mention someone">${raw(I.at)}</button>
        <label class="sr" for="rv-kind">What is it about?</label><select id="rv-kind" class="rv-kind" data-kind>${M.KINDS.map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select>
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
        const r = await API.create({ asset: a.id, assetLabel: assetLabel(), type: $('[data-kind]', form).value, message, title: null, url: assetUrl(), path: location.pathname, pageTitle: document.title,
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
      if (sy > free - 24 || sy < 16) { S.view = { ...S.view, ty: S.view.ty + (want - sy) }; S.fit = false; layout(); }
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
    if (S.sel && itemOf(S.sel)) drawThreadView(); else drawListView();
  }
  function drawListView() {
    const people = M.peopleIn(S.items);
    const openCount = M.filterItems(S.items, 'open').length;
    render(panel, html`<div class="rv-lv">
      <div class="rv-ph"><h2 class="h3" id="rv-ph-h">Comments${S.loaded ? html` <span class="rv-ph-n">${openCount} open</span>` : ''}</h2>
        <button type="button" class="rv-icon rv-sheet-x" data-sheet-close aria-label="Close comments">${raw(I.close)}</button></div>
      <div class="rv-seg" role="radiogroup" aria-label="Show">${M.FILTERS.map(([k, l]) => html`<button type="button" role="radio" data-filter="${k}" aria-checked="${String(S.filter === k)}" tabindex="${S.filter === k ? 0 : -1}">${l}</button>`)}</div>
      <div class="rv-sortrow"><label class="small muted" for="rv-sort">Sort</label>
        <select id="rv-sort" class="rv-sel" data-sort><option value="number"${S.sort === 'number' ? ' selected' : ''}>By number</option><option value="newest"${S.sort === 'newest' ? ' selected' : ''}>Newest first</option>
          ${people.length > 1 ? html`<optgroup label="Only from">${people.map((p) => html`<option value="person:${p.name}"${S.person === p.name ? ' selected' : ''}>${nameOf(p.name)} (${p.n})</option>`)}</optgroup>` : ''}</select>
        ${S.person ? html`<button type="button" class="rv-clear small" data-clear-person>${nameOf(S.person)} ×</button>` : ''}</div>
      <div class="rv-list" data-rv-list></div>
    </div>`);
    drawListBody();
  }
  function drawListBody() {
    const box = $('[data-rv-list]', panel);
    if (!box) { if (S.sel) drawThreadHead(); return; }
    if (!S.loaded) { render(box, html`<p class="muted small" data-rv-loading>${S.failed ? '' : 'Loading comments…'}</p>`); return; }
    if (S.failed) { render(box, html`<div class="rv-empty"><p>Comments can’t be loaded right now.</p><button type="button" class="btn sm" data-rv-retry>Try again</button></div>`); return; }
    let list = M.filterItems(S.items, S.filter, S.person);
    if (S.only) list = S.only.map(itemOf).filter(Boolean);
    list = M.sortItems(list, S.sort === 'newest' ? 'newest' : 'number');
    if (!list.length) {
      const first = !S.items.length;
      render(box, html`<div class="rv-empty">${raw(SVG('<path d="M4 5h16v11H9l-5 4z"/>', 28))}<p><b>${first ? 'No comments yet' : 'Nothing here'}</b></p>
        <p class="small muted">${first ? (writable() ? 'Click anywhere on the asset to leave the first comment.' : 'Comments left on this asset show here.') : html`No comments match this filter. <button type="button" class="link" data-filter="all">Show all</button>`}</p></div>`);
      return;
    }
    const groups = S.only ? [{ key: 'here', title: `${plural(list.length, 'comment')} here`, items: list }]
      : S.sort === 'newest' ? [{ key: 'all', title: '', items: list }]
        : M.groupItems(list, S.version, current.id, vOf(S.version).pages.map((p) => p.label));
    render(box, html`${S.only ? html`<p class="rv-only small">Showing the comments in that stack. <button type="button" class="link" data-show-all>Show all</button></p>` : ''}
      ${groups.map((g) => html`<section class="rv-group" aria-label="${g.title || 'Comments'}">${g.title ? html`<h3 class="rv-gh">${g.title} · ${g.items.length}</h3>` : ''}
      <ul role="list">${g.items.map((it) => html`<li>${card(it, g.key)}</li>`)}</ul></section>`)}`);
  }
  function card(it, gkey) {
    const n = S.numbers.get(it.id);
    const ver = (id) => (versions.find((v) => v.id === id) || {}).version || '?';
    return html`<button type="button" class="rv-card${M.isOpen(it) ? '' : ' is-done'}" data-card="${it.id}" aria-label="Comment ${n} by ${nameOf(it.author_name)}: ${snippet(it.message, 80)}. ${stateLabel(it)}${it.replies ? `, ${plural(it.replies, 'reply', 'replies')}` : ''}. Open the conversation.">
      <span class="rv-card-top">${avatar(it.author)}<b class="rv-card-name">${nameOf(it.author_name)}</b><span class="muted small">${M.ago(it.created_at)}</span><span class="rv-card-n">#${n}</span></span>
      <span class="rv-card-msg">${snippet(it.message, 160)}</span>
      <span class="rv-card-meta small">${cardChip(it)}${it.assignee_person ? html`<span class="rv-card-as">${avatar(it.assignee_person, 'xs')} ${it.assigned_to_me ? 'You' : nameOf(it.assignee_person.name)}</span>` : ''}${it.reactions && it.reactions.agree ? html`<span>${raw(I.up)} ${it.reactions.agree}</span>` : ''}${it.replies ? html`<span>${plural(it.replies, 'reply', 'replies')}</span>` : ''}${gkey === 'earlier' && it.anchor.version ? html`<span>v${ver(it.anchor.version)}</span>` : ''}${(it.carried || []).includes(S.version) ? html`<span>from v${ver(it.anchor.version)}</span>` : ''}</span>
    </button>`;
  }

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
      reopen: !open && (manage || (author && it.status === 'done')),
      progress: open && it.status !== 'in_progress' && (manage || assignee),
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
    const menu = [can.progress && ['in_progress', 'Mark in progress'], can.wont && ['wont', 'Won’t change…']].filter(Boolean);
    const more = [can.carry && ['carry', `Carry forward to v${current.version}`, I.forward], can.place && ['place', 'Place on the asset', I.pin], ['copy', 'Copy link to this comment', I.link],
      S.isAdmin && ['dash', 'Open in the feedback dashboard', I.flag]].filter(Boolean);
    const st = stateOf(it);
    const keep = focusKey(head);
    render(head, html`<div class="rv-tv-top">
        <button type="button" class="rv-back" data-back aria-label="Back to all comments">${raw(I.back)}<span>Comments</span></button>
        <h2 class="rv-tv-h" id="rv-tv-h" tabindex="-1">Comment #${S.numbers.get(it.id) || ''}</h2>
        <span class="rv-grow"></span>
        <div class="rv-menuwrap"><button type="button" class="rv-icon" data-more-menu aria-haspopup="menu" aria-expanded="false" aria-label="More actions" title="More actions">${raw(I.more)}</button>
          <div class="rv-menu rv-menu-down" role="menu" data-thread-more hidden>${more.map(([k, l, ic]) => html`<button type="button" role="menuitem" data-act="${k}">${raw(ic)} ${l}</button>`)}</div></div>
        <button type="button" class="rv-icon rv-sheet-x" data-sheet-close aria-label="Close comments">${raw(I.close)}</button>
      </div>
      <div class="rv-tv-actions">
        ${menu.length ? html`<div class="rv-menuwrap"><button type="button" class="rv-status st-${st}" data-status-menu aria-haspopup="menu" aria-expanded="false" aria-label="Status: ${stateLabel(it)}. Change status">${stateLabel(it)} ${raw(I.caret)}</button>
            <div class="rv-menu rv-menu-down" role="menu" data-status-list hidden>${menu.map(([k, l]) => html`<button type="button" role="menuitem" data-set="${k}">${l}</button>`)}</div></div>`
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
        <div class="rv-msg-top">${avatar(item.author)}<b>${nameOf(item.author_name)}</b><span class="muted small">${M.ago(item.created_at)} · ${M.KIND_LABEL[item.type] || item.type}</span></div>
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
      ${mentionField('rv-m-reply')}
      <label class="sr" for="rv-reply">${q ? 'Your answer' : 'Reply'}</label>
      <textarea id="rv-reply" class="input" rows="2" maxlength="5000" placeholder="${q ? 'Your answer…' : 'Reply…'}"></textarea>
      <p class="rv-err small" role="alert" data-err hidden></p>
      <div class="rv-reply-foot">
        <button type="button" class="rv-icon" data-mention-toggle aria-expanded="false" aria-controls="rv-m-reply-box" aria-label="Mention someone" title="Mention someone">${raw(I.at)}</button>
        ${it.mine ? '' : html`<label class="rv-check small"><input type="checkbox" data-ask /> Ask ${nameOf(it.author_name)}</label>`}
        <span class="rv-grow"></span>
        <button type="submit" class="btn sm primary" data-send>${q ? 'Send answer' : 'Reply'}</button>
      </div>
    </form>`;
  }
  function bindReply(item, form) {
    const ta = $('textarea', form);
    bindMentions(form);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = ta.value.trim();
      const err = $('[data-err]', form);
      if (!body) { err.hidden = false; err.textContent = 'Write your reply first.'; ta.focus(); return; }
      err.hidden = true;
      const btn = $('[data-send]', form); btn.disabled = true; btn.textContent = 'Sending…';
      try {
        const ask = $('[data-ask]', form);
        const nt = await API.reply(item.id, { body, kind: ask && ask.checked ? 'question' : undefined, mentions: mentionsOf(form) });
        const asked = !!(ask && ask.checked);
        ta.value = ''; replyDrafts.delete(item.id); if (ask) ask.checked = false;
        form._mentions.length = 0; render($('[data-chips]', form), '');
        S.thread = nt;
        await reload({ quiet: true }).catch(() => {});
        drawThreadHead(); drawThreadBody();
        const body2 = $('[data-tv-body]', panel); if (body2) body2.scrollTop = body2.scrollHeight;
        say(asked ? 'Question sent.' : 'Reply sent.');
        ta.focus();
      } catch (ex) { err.hidden = false; err.textContent = `${ex.message} Your text is still here.`; }
      btn.disabled = false; btn.textContent = item.mine && item.awaiting_author ? 'Send answer' : 'Reply';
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
  panel.addEventListener('click', async (e) => {
    const t = e.target;
    const f = t.closest('[data-filter]');
    if (f) { S.filter = f.dataset.filter; S.only = null; drawPanel(); drawMarkers(); drawToolbar(); $(`.rv-seg [data-filter="${S.filter}"]`, panel)?.focus(); return; }
    const c = t.closest('[data-card]');
    if (c) { selectThread(+c.dataset.card, { focus: true }); return; }
    if (t.closest('[data-back]')) { deselect(); return; }
    if (t.closest('[data-sheet-close]')) { setPanel(false); return; }
    if (t.closest('[data-show-all]')) { S.only = null; drawPanel(); drawMarkers(); return; }
    if (t.closest('[data-clear-person]')) { S.person = ''; drawPanel(); drawMarkers(); return; }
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
      change(it, () => API.state(it.id, { state: set.dataset.set }), 'Marked in progress.', '[data-status-menu]');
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
    if (e.target.matches('[data-sort]')) {
      const v = e.target.value;
      if (v.startsWith('person:')) S.person = v.slice(7); else { S.sort = v; }
      drawPanel(); drawMarkers();
      $('[data-sort]', panel)?.focus();
    }
  });
  panel.addEventListener('keydown', (e) => {
    const f = e.target.closest('.rv-seg [data-filter]');
    if (f && ['ArrowRight', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault();
      const all = $$('.rv-seg [data-filter]', panel); const i = all.indexOf(f);
      all[(i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length].click();
      return;
    }
    const m = e.target.closest('[role=menu]');
    if (m && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const all = $$('[role^=menuitem]', m); const i = all.indexOf(document.activeElement);
      all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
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
  function drawToolbar() {
    const pct = S.view ? Math.round((S.view.s / (S.fitS || 1)) * 100) : 100;
    const n = maxPages();
    const openCount = M.filterItems(S.items, 'open').length;
    const toolBtn = ([k, l, key, ic]) => html`<button type="button" class="rv-tb${S.tool === k ? ' is-on' : ''}" data-tool="${k}" aria-pressed="${String(S.tool === k)}" title="${l} (${key})" aria-label="${l} (${key})" aria-keyshortcuts="${key}"${k !== 'hand' && !writable() ? ' disabled' : ''}>${raw(ic)}</button>`;
    const moreTool = MORE_TOOLS.find(([k]) => k === S.tool);
    render(toolbar, html`
      <div class="rv-tg rv-tools" role="group" aria-label="Tool">${TOOLS.map(toolBtn)}${moreTool ? toolBtn(moreTool) : ''}</div>
      <div class="rv-tg rv-zoom" role="group" aria-label="Zoom"><button type="button" class="rv-tb" data-zoom="out" aria-label="Zoom out (−)" title="Zoom out (−)">${raw(I.minus)}</button>
        <button type="button" class="rv-tb rv-pct" data-zoom="fit" aria-label="Fit (0). Zoom ${pct}%" title="Fit (0)">${pct}%</button>
        <button type="button" class="rv-tb" data-zoom="in" aria-label="Zoom in (+)" title="Zoom in (+)">${raw(I.plus)}</button></div>
      ${n > 1 ? html`<div class="rv-tg rv-pages" role="group" aria-label="Page"><button type="button" class="rv-tb" data-page="-1" aria-label="Previous page ([)" title="Previous page ([)"${S.page <= 1 ? ' disabled' : ''}>${raw(I.prev)}</button>
        <span class="rv-pg" aria-live="polite"><span class="rv-pgw">Page </span>${S.page} / ${n}</span>
        <button type="button" class="rv-tb" data-page="1" aria-label="Next page (])" title="Next page (])"${S.page >= n ? ' disabled' : ''}>${raw(I.next)}</button></div>` : ''}
      <div class="rv-tg"><button type="button" class="rv-tb" data-markup aria-pressed="${String(!S.markup)}" aria-label="${S.markup ? 'Hide comments on the asset (M)' : 'Show comments on the asset (M)'}" title="${S.markup ? 'Hide comments on the asset (M)' : 'Show comments on the asset (M)'}">${raw(S.markup ? I.eye : I.eyeOff)}</button></div>
      ${versions.length > 1 ? html`<div class="rv-tg rv-ver" role="group" aria-label="Version">
        <label class="sr" for="rv-ver">Version</label><select id="rv-ver" class="rv-sel" data-version>${versions.map((v) => html`<option value="${v.id}"${v.id === S.version ? ' selected' : ''}>v${v.version}${v.current ? ' · current' : ''}</option>`)}</select>
        <button type="button" class="rv-tb${S.compare ? ' is-on' : ''}" data-compare aria-pressed="${String(S.compare)}" aria-label="Compare versions side by side" title="Compare versions">${raw(I.compare)}</button></div>` : ''}
      <div class="rv-tg"><button type="button" class="rv-tb rv-count" data-panel-toggle aria-expanded="${String(S.panel)}" aria-controls="rv-panel" aria-label="Comments: ${openCount} open">${raw(I.chat)}<b>${S.loaded ? openCount : '–'}</b></button>
        <div class="rv-menuwrap"><button type="button" class="rv-tb" data-more aria-haspopup="menu" aria-expanded="false" aria-label="More" title="More">${raw(I.more)}</button>
        <div class="rv-menu rv-menu-up" role="menu" data-menu hidden>
          ${MORE_TOOLS.map(([k, l, key, ic]) => html`<button type="button" role="menuitemradio" aria-checked="${String(S.tool === k)}" data-tool-m="${k}"${!writable() ? ' disabled' : ''}>${raw(ic)} ${l} <kbd>${key}</kbd></button>`)}
          <button type="button" role="menuitem" data-full>${raw(I.full)} ${S.full ? 'Exit full screen' : 'Full screen'} <kbd>F</kbd></button>
          <button type="button" role="menuitem" data-keys>${raw(I.keys)} Keyboard shortcuts <kbd>?</kbd></button>
          ${versions.length > 1 ? html`<div class="rv-menu-phone" role="group" aria-label="Version">${versions.map((v) => html`<button type="button" role="menuitemradio" aria-checked="${String(v.id === S.version)}" data-setver="${v.id}">v${v.version}${v.current ? ' · current' : ''}</button>`)}
            <button type="button" role="menuitemcheckbox" aria-checked="${String(S.compare)}" data-compare-m>${raw(I.compare)} Compare versions</button></div>` : ''}
          ${siteFeedback ? html`<button type="button" role="menuitem" data-site>${raw(I.flag)} Feedback about this site</button>` : ''}
        </div></div></div>`);
  }
  toolbar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const keep = (sel) => { const x = $(sel, toolbar); if (x) x.focus(); };
    if (b.dataset.tool) { setTool(b.dataset.tool); keep(`[data-tool="${b.dataset.tool}"]`); }
    else if (b.dataset.toolM) { hideMenus(); setTool(b.dataset.toolM); keep(`[data-tool="${b.dataset.toolM}"]`); }
    else if (b.dataset.zoom) { if (b.dataset.zoom === 'in') zoom(1.25); else if (b.dataset.zoom === 'out') zoom(0.8); else fitNow(); keep(`[data-zoom="${b.dataset.zoom}"]`); }
    else if (b.dataset.page) { goPage(S.page + +b.dataset.page); keep(`[data-page="${b.dataset.page}"]`); }
    else if (b.hasAttribute('data-markup')) { setMarkup(!S.markup); keep('[data-markup]'); }
    else if (b.hasAttribute('data-compare')) { setCompare(!S.compare); keep('[data-compare]'); }
    else if (b.hasAttribute('data-panel-toggle')) setPanel(!S.panel);
    else if (b.hasAttribute('data-more')) toggleMenu($('[data-menu]', toolbar), b);
    else if (b.hasAttribute('data-full')) { hideMenus(); setFull(!S.full); }
    else if (b.hasAttribute('data-keys')) { hideMenus(); shortcuts(); }
    else if (b.hasAttribute('data-site')) { hideMenus(); siteFeedback(); }
    else if (b.dataset.setver) { hideMenus(); chooseVersion(b.dataset.setver); }
    else if (b.hasAttribute('data-compare-m')) { hideMenus(); setCompare(!S.compare); }
  });
  toolbar.addEventListener('change', (e) => {
    if (e.target.matches('[data-version]')) { chooseVersion(e.target.value); $('[data-version]', toolbar).focus(); }
  });
  toolbar.addEventListener('keydown', (e) => {
    const m = $('[data-menu]', toolbar);
    if (m && !m.hidden && e.key === 'Escape') { e.stopPropagation(); hideMenus(); $('[data-more]', toolbar).focus(); }
    if (m && !m.hidden && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const all = $$('[role^=menuitem]', m).filter((x) => x.offsetParent !== null && !x.disabled); const i = all.indexOf(document.activeElement);
      all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
    }
  });
  function chooseVersion(id) {
    S.version = id;
    if (S.compareWith === S.version) S.compareWith = (versions.find((v) => v.id !== S.version) || {}).id;
    S.page = Math.min(S.page, pagesOf(S.version).length);
    buildPanes(); drawPanel();
    say(`Showing version ${vOf(S.version).version}.`);
  }
  function setTool(t) { S.tool = t; panes.forEach((p) => { p.canvas.className = p.canvas.className.replace(/tool-\w+/, `tool-${t}`); }); drawToolbar(); say(`${TOOL_NAME[t]} tool.`); }
  function setMarkup(on) { S.markup = on; drawMarkers(); drawToolbar(); say(on ? 'Comments shown on the asset.' : 'Comments hidden: a clean view of the asset.'); }
  function goPage(n) { const max = maxPages(); if (n < 1 || n > max || n === S.page) return; S.page = n; buildPanes(); say(`Page ${n} of ${max}.`); }
  function setCompare(on) { if (!S.compareWith) return; S.compare = on; buildPanes(); drawPanel(); say(on ? `Comparing v${vOf(S.compareWith).version} with v${vOf(S.version).version}.` : 'Compare off.'); }
  function setPanel(on, { focus = true } = {}) {
    S.panel = on;
    root.classList.toggle('panel-open', on);
    scrim.hidden = !(on && narrow());
    document.documentElement.classList.toggle('rv-sheet-open', on && narrow());
    drawToolbar();
    if (on && narrow() && focus) ($('#rv-tv-h', panel) || $('.rv-seg [aria-checked="true"]', panel) || panel).focus();
    if (!on && narrow() && focus) $('[data-panel-toggle]', toolbar)?.focus();
    requestAnimationFrame(() => layout());
  }
  scrim.addEventListener('click', () => setPanel(false));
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

  // ------------------------------------------------------------------ the review strip (state + digest)
  const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  function drawStrip() {
    const r = S.review; const dg = S.digest;
    if (!r && !S.canManage) { strip.hidden = true; return; }
    strip.hidden = false;
    strip.className = `rv-strip st-${r ? r.state : 'none'}`;
    const published = r && r.state === 'published';
    const pv = published && r.published_version ? vOf(r.published_version) : null;
    const unfinished = published && S.canPublish && assetStatus() !== 'published';
    render(strip, html`<div class="rv-strip-main">
        <span class="rv-state">${r ? r.label : 'Not reviewed yet'}</span>
        ${published ? html`<span class="rv-sum">Published by ${nameOf(r.published_by_name)} on ${fmtDay(r.published_at)}${pv ? ` (version ${pv.version})` : ''}</span>`
          : r && r.summary ? html`<span class="rv-sum">${r.summary}</span>` : ''}
        ${published ? html`<span class="small rv-by">${r.approved_by_name ? `Approved by ${r.approved_by_name} · ` : ''}${r.publish_forced ? `published with ${plural(r.open_at_publish, 'comment')} still open` : 'all comments handled'}</span>`
          : r ? html`<span class="small rv-by">${r.state === 'approved' && r.approved_by_name ? `Approved by ${r.approved_by_name}` : nameOf(r.updated_by_name)} · ${M.ago(r.state === 'approved' && r.approved_at ? r.approved_at : r.updated_at)}${r.version && vOf(r.version) && versions.length > 1 ? ` · v${vOf(r.version).version}` : ''}</span>` : ''}
        <span class="rv-strip-acts">
          ${S.canManage && !published ? html`<button type="button" class="btn sm ghost" data-set-state aria-expanded="false">${r ? 'Change review state' : 'Set review state'}</button>` : ''}
          ${S.canPublish && r && r.state === 'approved' ? html`<button type="button" class="btn sm primary" data-publish>Publish…</button>` : ''}
          ${unfinished ? html`<button type="button" class="btn sm primary" data-finish>Finish publishing</button>` : ''}
          ${S.canPublish && published && !unfinished ? html`<button type="button" class="btn sm ghost" data-reopen-review>Reopen review…</button>` : ''}
        </span>
      </div>
      ${r && r.state === 'changes_requested' ? html`<p class="small rv-flow">Next: upload a new version (Manage asset → New version), then carry open comments forward.</p>` : ''}
      ${published ? html`<p class="small rv-flow">Feedback is closed; the comments stay as history.</p>` : ''}
      ${dg && !published ? html`<div class="rv-digest small"><span>${dg.text}</span>${dg.ai ? html`<span class="rv-ai">${raw(I.sparkle)} ${dg.ai}</span>` : ''}
        ${S.canManage && dg.open > 1 ? html`<button type="button" class="link small" data-digest>${dg.ai ? 'Summarise again' : 'Summarise themes'}</button>` : ''}</div>` : ''}
      <form class="rv-stateform" data-stateform hidden>
        <fieldset class="rv-states"><legend class="small">Review state (Brand admins and owners)</legend>
        ${M.REVIEW_STATES.map(([k, l]) => html`<label class="rv-radio"><input type="radio" name="state" value="${k}"${(r && r.state !== 'published' ? r.state : 'in_review') === k ? ' checked' : ''} /> ${l}</label>`)}</fieldset>
        <label class="sr" for="rv-sum">Summary</label><input id="rv-sum" class="input" name="summary" maxlength="280" placeholder="One line for the team (optional)" value="${r && r.summary && !published ? r.summary : ''}" />
        <div class="rv-inline-row rv-end"><button type="button" class="btn sm ghost" data-state-cancel>Cancel</button><button type="submit" class="btn sm primary">Save</button></div>
      </form>`);
  }
  strip.addEventListener('click', async (e) => {
    const ss = e.target.closest('[data-set-state]');
    if (ss) { const f = $('[data-stateform]', strip); f.hidden = !f.hidden; ss.setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) $('input:checked', f).focus(); }
    if (e.target.closest('[data-state-cancel]')) { $('[data-stateform]', strip).hidden = true; const b = $('[data-set-state]', strip); b.setAttribute('aria-expanded', 'false'); b.focus(); }
    if (e.target.closest('[data-publish]')) publishDialog();
    if (e.target.closest('[data-finish]')) finishPublish(e.target.closest('[data-finish]'));
    if (e.target.closest('[data-reopen-review]')) reopenDialog();
    const dgb = e.target.closest('[data-digest]');
    if (dgb) {
      dgb.disabled = true; dgb.textContent = 'Summarising…';
      try { const r = await API.digest(a.id); S.digest = r.digest; drawStrip(); say('Summary updated.'); } catch (ex) { toast(ex.message, { error: true }); dgb.disabled = false; dgb.textContent = 'Summarise themes'; }
    }
  });
  strip.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('[data-stateform]', strip)?.hidden) { e.stopPropagation(); $('[data-stateform]', strip).hidden = true; $('[data-set-state]', strip)?.focus(); }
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
  strip.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const state = (f.querySelector('input[name=state]:checked') || {}).value || 'in_review';
    try {
      const r = await API.setState(a.id, { state, summary: f.summary.value, version: current.id });
      S.review = r.review; drawStrip(); say(`Review state: ${r.review.label}.`); $('[data-set-state]', strip)?.focus();
    } catch (ex) { toast(ex.message, { error: true }); }
  });

  // ------------------------------------------------------------------ data
  async function reload({ quiet = false } = {}) {
    try {
      const r = await API.load(a.id);
      S.items = r.items || []; S.scope = r.scope; S.canManage = !!r.can_manage; S.isAdmin = !!r.is_admin;
      S.canPublish = !!r.can_publish; S.visibility = r.visibility || 'own'; S.frozen = !!r.frozen;
      S.review = r.review || null; S.digest = r.digest || null; S.me = r.me || null;
      S.numbers = M.numberItems(S.items);
      S.loaded = true; S.failed = false;
      notice.hidden = !S.frozen;
      if (S.frozen) render(notice, html`<p>${raw(I.check)} <span>Published: feedback on this asset is closed. The comments stay as history.</span></p>`);
      if (S.sel && !itemOf(S.sel)) { S.sel = null; S.thread = null; }
    } catch (ex) {
      if (quiet) throw ex;
      S.failed = true; S.loaded = false;
      render(notice, html`<p>${raw(I.chat)} <span>Comments can’t be loaded right now. The asset is fine to view; you can comment again in a moment.</span></p><button type="button" class="btn sm" data-rv-retry>Try again</button>`);
      notice.hidden = false;
      $('[data-rv-retry]', notice).addEventListener('click', () => { notice.hidden = true; reload(); });
    }
    drawStrip(); drawMarkers(); drawToolbar();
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
    if (M.TOOL_KEYS[k] && !e.shiftKey) { if (M.TOOL_KEYS[k] !== 'hand' && !writable()) return; e.preventDefault(); setTool(M.TOOL_KEYS[k]); return; }
    if (k === '+' || k === '=') { e.preventDefault(); zoom(1.25); return; }
    if (k === '-' || k === '_') { e.preventDefault(); zoom(0.8); return; }
    if (k === '0') { e.preventDefault(); fitNow(); return; }
    if (k === '[') { e.preventDefault(); goPage(S.page - 1); return; }
    if (k === ']') { e.preventDefault(); goPage(S.page + 1); return; }
    if (k === 'm') { e.preventDefault(); setMarkup(!S.markup); return; }
    if (k === 'f') { e.preventDefault(); setFull(!S.full); return; }
    if (k === '?') { e.preventDefault(); shortcuts(); return; }
    if (k === 'j' || k === 'k') {
      e.preventDefault();
      const list = M.sortItems(M.filterItems(S.items, S.filter, S.person), 'number');
      if (!list.length) return;
      const i = list.findIndex((it) => it.id === S.sel);
      selectThread(list[(i + (k === 'j' ? 1 : -1) + list.length) % list.length].id, { focus: false });
    }
  }
  function onKeyUp(e) { if (e.key === ' ' && S.space) { S.space = false; panes.forEach((p) => p.canvas.classList.remove('is-space')); } }
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', onKeyUp);
  const ro = new ResizeObserver(() => { if (!root.isConnected) { cleanup(); return; } layout(S.fit !== false); });
  const mqNarrow = matchMedia('(max-width: 999px)');
  const onMq = () => setPanel(!mqNarrow.matches, { focus: false });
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
    } else if (writable() && !store.get(HINT_KEY)) {
      hint(phone() ? 'Tap anywhere on the asset to comment.' : 'Click anywhere on the asset to comment. Drag to mark an area.', { dismiss: true });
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
  };
}
