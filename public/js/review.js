// Asset review: the review viewer on an asset page (owner's request, 7 Dec 2026: "Users need to be able to click on a
// specific area and leave feedback … see the feedback that's been left and then comment on it … avatars on the asset
// … agree or disagree … Feedback is specific to the asset … marked up but not cluttering the view … a world class
// asset feedback system"). README "Asset review"; design: the spec in the PR.
//
// Click the asset to comment (drag = an area; L = arrow; P = highlight); avatars mark every thread (stacks when close);
// near-duplicates are offered first with Agree / Disagree; threads with replies, questions, @mentions, resolve and the
// owners' decisions; a floating toolbar (tools, zoom, pages, markup, versions and compare, comments); a side panel
// (a bottom sheet on phones); the asset's review state and digest. Data lives in the feedback tool (the master archive)
// and comes through js/review-api.js; who sees what is decided there. If it can't be reached, the asset still shows.
// CSP-clean: no inline styles in markup (positions are set through the CSSOM), no inline scripts.
import { $, $$, closeX, html, openDialog, raw, render, toast } from './core.js';
import { review as API } from './review-api.js';
import * as M from './review-model.js';

const SVG = (d, w = 18) => `<svg class="i" viewBox="0 0 24 24" width="${w}" height="${w}" aria-hidden="true">${d}</svg>`;
const I = {
  comment: SVG('<path d="M4 5h16v11H9l-5 4z"/>'),
  arrow: SVG('<path d="M5 19 19 5M10 5h9v9"/>'),
  pen: SVG('<path d="M4 20c3-1 4-4 7-7l6-6a2 2 0 0 1 3 3l-6 6c-3 3-6 4-7 7"/>'),
  hand: SVG('<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5m0-6a1.5 1.5 0 0 1 3 0v6m0-4a1.5 1.5 0 0 1 3 0v7c0 4-3 6-6 6h-1c-3 0-4-2-6-5l-1.6-2.4a1.5 1.5 0 0 1 2.5-1.6L8 15"/>'),
  minus: SVG('<path d="M5 12h14"/>'), plus: SVG('<path d="M12 5v14M5 12h14"/>'),
  fit: SVG('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  prev: SVG('<path d="m15 18-6-6 6-6"/>'), next: SVG('<path d="m9 18 6-6-6-6"/>'),
  eye: SVG('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: SVG('<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.6M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7a9.6 9.6 0 0 0 4.4-1"/>'),
  compare: SVG('<path d="M4 5h7v14H4zM13 5h7v14h-7z"/>'),
  chat: SVG('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>'),
  more: SVG('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),
  close: SVG('<path d="M6 6l12 12M18 6L6 18"/>'),
  up: SVG('<path d="M7 10v10H4V10zM7 10l4-7c1.5 0 2.5 1 2.2 2.6L12.6 9H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7"/>', 16),
  down: SVG('<path d="M17 14V4h3v10zM17 14l-4 7c-1.5 0-2.5-1-2.2-2.6l.6-3.4H5a2 2 0 0 1-2-2.3l1.2-7A2 2 0 0 1 6.2 4H17"/>', 16),
  check: SVG('<path d="m5 12 4.5 4.5L19 7"/>', 16),
  reply: SVG('<path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 6 6v4"/>', 16),
  at: SVG('<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>', 16),
  full: SVG('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  keys: SVG('<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>'),
  flag: SVG('<path d="M5 21V4h11l-2 4 2 4H5"/>'),
  sparkle: SVG('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>', 16),
};
const TOOLS = [['comment', 'Comment', 'C', I.comment], ['arrow', 'Arrow', 'L', I.arrow], ['pen', 'Draw', 'P', I.pen], ['hand', 'Hand', 'H', I.hand]];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = () => matchMedia('(max-width: 640px)').matches;
const narrow = () => matchMedia('(max-width: 999px)').matches;
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const avatar = (p, cls = '') => html`<span class="rv-av ${cls}" data-bg="${M.hueColor(p && p.hue)}" aria-hidden="true">${(p && p.initials) || '?'}</span>`;
const snippet = (s, n = 140) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const setXY = (el, x, y) => { el.style.left = `${x}px`; el.style.top = `${y}px`; };
const paint = (root) => $$('[data-bg]', root).forEach((el) => { el.style.background = el.dataset.bg; });

/**
 * Mount the review viewer for an asset page. `d` is GET /api/assets/:id (with d.review.versions). Options:
 * siteFeedback() opens "Feedback about this site"; stageBg(): the preview background class for logos.
 */
export function mountReview(host, d, { siteFeedback = null, publishAsset = async () => {}, afterPublish = () => {}, assetStatus = () => d.asset.status } = {}) {
  const a = d.asset;
  const versions = (d.review && d.review.versions) || [];
  const current = versions.find((v) => v.current) || versions[0];
  if (!current) return null;
  const S = {
    version: current.id, compare: false, compareWith: (versions.find((v) => !v.current) || {}).id || null,
    page: 1, tool: 'comment', markup: true, filter: 'open', person: '', sort: 'position', items: [], numbers: new Map(),
    me: null, scope: 'own', canManage: false, canDecide: false, isAdmin: false, review: null, digest: null,
    loaded: false, failed: false, view: null, fitS: 1, open: null, draft: null, hover: null, cross: null, panel: !narrow(),
    space: false, placing: null, full: false,
  };
  const vOf = (id) => versions.find((v) => v.id === id) || current;
  const pagesOf = (vid) => vOf(vid).pages;
  const maxPages = () => Math.max(...(S.compare ? [S.compareWith, S.version] : [S.version]).map((v) => pagesOf(v).length));
  const writable = () => S.loaded && !S.failed && !S.frozen;
  const assetUrl = () => `${location.origin}${d.share_path || `/a/${a.id}`}`;

  render(host, html`<section class="rv" data-review aria-label="Review ${a.title}">
    <div class="rv-strip" data-rv-strip hidden></div>
    <div class="rv-body">
      <div class="rv-stage" data-rv-stage>
        <div class="rv-panes" data-rv-panes></div>
        <div class="rv-hint small" data-rv-hint data-overlay aria-hidden="true"></div>
        <div class="rv-notice" data-rv-notice data-overlay role="status" hidden></div>
        <div class="rv-toolbar" role="toolbar" aria-label="Review tools" data-rv-toolbar data-overlay></div>
        <div class="rv-peek" data-rv-peek data-overlay hidden aria-hidden="true"></div>
        <div class="rv-pop" data-rv-pop data-overlay role="dialog" aria-modal="true" hidden></div>
      </div>
      <aside class="rv-panel" data-rv-panel aria-label="Comments on this asset"></aside>
    </div>
    <div class="rv-scrim" data-rv-scrim hidden></div>
    <p class="sr" aria-live="polite" data-rv-live></p>
  </section>`);
  const root = $('[data-review]', host);
  const stage = $('[data-rv-stage]', root);
  const panesEl = $('[data-rv-panes]', root);
  const toolbar = $('[data-rv-toolbar]', root);
  const panel = $('[data-rv-panel]', root);
  const pop = $('[data-rv-pop]', root);
  const peek = $('[data-rv-peek]', root);
  const strip = $('[data-rv-strip]', root);
  const notice = $('[data-rv-notice]', root);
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
    })}<p id="rv-keys-hint" class="sr">Press question mark for keyboard shortcuts.</p>`);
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
    const fit = M.fitView(cw, ch, p0.iw, p0.ih, phone() ? 12 : 28);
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
    if (S.open && !ids.has(S.open)) { const o = S.items.find((it) => it.id === S.open); if (o) list.push(o); }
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
        const its = g.ids.map((id) => byId.get(id));
        if (its.length === 1) {
          const it = its[0]; const n = S.numbers.get(it.id) || '';
          const cls = ['rv-mk', M.isOpen(it) ? '' : 'is-done', it.id === S.open ? 'is-open' : '', it.awaiting_author && it.mine ? 'is-q' : '',
            it.anchor.version && it.anchor.version !== p.vid ? 'is-carried' : '', S.pulse === it.id ? 'is-pulse' : ''].filter(Boolean).join(' ');
          return html`<button type="button" class="${cls}" data-mk="${it.id}" data-x="${g.sx}" data-y="${g.sy}" aria-label="${M.markerLabel(it, n)}">${avatar(it.author)}<span class="rv-n">${n}</span>${it.reactions && it.reactions.agree ? html`<span class="rv-agree">+${it.reactions.agree}</span>` : ''}</button>`;
        }
        const names = [...new Set(its.map((it) => it.author_name))];
        return html`<button type="button" class="rv-mk rv-stack${its.some((it) => it.id === S.open) ? ' is-open' : ''}" data-stack="${g.ids.join(',')}" data-x="${g.sx}" data-y="${g.sy}"
          aria-label="${its.length} comments here, by ${names.join(', ')}">${its.slice(0, 3).map((it) => avatar(it.author))}<span class="rv-count">${its.length}</span></button>`;
      })}${S.draft && S.draft.pane === p.i ? html`<span class="rv-mk is-draft" data-draft data-x="${S.draft.anchor.x * w}" data-y="${S.draft.anchor.y * h}" aria-hidden="true">${avatar(S.me || {})}</span>` : ''}`);
      $$('[data-x]', p.marks).forEach((el) => setXY(el, +el.dataset.x, +el.dataset.y));
      paint(p.marks);
      drawShapes(p, w, h);
      if (S.cross && S.cross.pane === p.i) { p.cross.hidden = false; setXY(p.cross, S.cross.x * w, S.cross.y * h); } else p.cross.hidden = true;
    }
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
    const ids = [S.open, S.hover].filter(Boolean);
    let out = '';
    for (const id of new Set(ids)) {
      const it = S.items.find((x) => x.id === id);
      if (it && it.anchor && (it.anchor.page || 1) === S.page && M.onVersion(it, p.vid, current.id)) out += shapeSvg(it.anchor, w, h);
    }
    if (S.draft && S.draft.pane === p.i) out += shapeSvg(S.draft.anchor, w, h, 'is-draft');
    if (S.gesture && S.gesture.pane === p.i) out += shapeSvg(S.gesture.preview, w, h, 'is-draft');
    p.svg.innerHTML = out;
  }

  // ------------------------------------------------------------------ pointer: comment, draw, pan, pinch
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
      const touchPan = e.pointerType === 'touch' && S.tool === 'comment' && S.view.s > S.fitS * 1.02;
      if (S.tool === 'hand' || S.space || e.button === 1 || touchPan) { g = { kind: 'pan', start: at, view: { ...S.view }, moved: false, tapOk: touchPan }; c.classList.add('is-panning'); return; }
      if (e.button !== 0 || !writable()) { if (S.failed) say('Comments can’t be added while the feedback tool is unreachable.'); if (S.frozen) say('Feedback on this asset is closed: it was published.'); return; }
      const q = toImg(at);
      if (!inside(q)) return;
      e.preventDefault();
      g = { kind: S.tool, start: at, q0: q, moved: false, points: [[q.x, q.y]] };
    });
    c.addEventListener('pointermove', (e) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, rel(e));
      if (!g) {
        if (e.pointerType === 'mouse' && S.tool === 'comment' && S.loaded && pane.iw && S.view) c.classList.toggle('on-asset', inside(toImg(rel(e))));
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
      const preview = g.kind === 'comment' ? { x: Math.min(g.q0.x, q.x), y: Math.min(g.q0.y, q.y), w: Math.abs(q.x - g.q0.x), h: Math.abs(q.y - g.q0.y) }
        : g.kind === 'arrow' ? { x: q.x, y: q.y, shape: 'arrow', x2: g.q0.x, y2: g.q0.y } : g.kind === 'pen' ? { x: g.points[0][0], y: g.points[0][1], shape: 'pen', points: g.points } : null;
      S.gesture = { pane: pane.i, preview };
      drawShapes(pane, pane.iw * S.view.s, pane.ih * S.view.s);
    });
    const end = (e) => {
      pointers.delete(e.pointerId);
      if (!g) return;
      const done = g; g = pointers.size === 1 && done.kind === 'pinch' ? null : g;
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
      let gest;
      if (!done.moved || (done.kind === 'comment' && Math.abs(q.x - done.q0.x) < 0.01 && Math.abs(q.y - done.q0.y) < 0.01)) gest = { kind: 'point', ...done.q0 };
      else if (done.kind === 'comment') gest = { kind: 'area', x0: done.q0.x, y0: done.q0.y, x1: q.x, y1: q.y };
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
    c.addEventListener('focus', () => { if (!S.cross || S.cross.pane !== pane.i) S.cross = null; });
    c.addEventListener('keydown', (e) => {
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey || !pane.iw) return;
      e.preventDefault();
      if (!S.cross || S.cross.pane !== pane.i) { S.cross = { pane: pane.i, x: 0.5, y: 0.5 }; say('Cross at the centre. Arrow keys move it; Enter comments there.'); if (e.key !== 'Enter') { drawMarkers(); return; } }
      if (e.key === 'Enter') { if (writable()) startComment(pane, { kind: 'point', x: S.cross.x, y: S.cross.y }); return; }
      const step = e.shiftKey ? 0.005 : 0.025;
      if (e.key === 'ArrowLeft') S.cross.x = Math.max(0, S.cross.x - step);
      if (e.key === 'ArrowRight') S.cross.x = Math.min(1, S.cross.x + step);
      if (e.key === 'ArrowUp') S.cross.y = Math.max(0, S.cross.y - step);
      if (e.key === 'ArrowDown') S.cross.y = Math.min(1, S.cross.y + step);
      drawMarkers();
    });
    c.addEventListener('blur', () => { if (S.cross && S.cross.pane === pane.i && !pop.contains(document.activeElement)) { S.cross = null; drawMarkers(); } });
    // Markers: hover / focus preview, click opens.
    let peekTimer = 0;
    c.addEventListener('click', (e) => {
      const mk = e.target.closest('[data-mk]');
      if (mk) { openThread(+mk.dataset.mk, { from: mk }); return; }
      const st = e.target.closest('[data-stack]');
      if (st) openStack(st.dataset.stack.split(',').map(Number), st);
    });
    const peekOn = (e) => {
      const mk = e.target.closest('[data-mk]');
      if (!mk) return;
      clearTimeout(peekTimer);
      peekTimer = setTimeout(() => showPeek(+mk.dataset.mk, mk), e.type === 'focusin' ? 0 : 150);
    };
    const peekOff = (e) => { if (e.target.closest('[data-mk]')) { clearTimeout(peekTimer); hidePeek(); } };
    c.addEventListener('pointerover', peekOn);
    c.addEventListener('pointerout', peekOff);
    c.addEventListener('focusin', peekOn);
    c.addEventListener('focusout', peekOff);
  }

  function showPeek(id, mk) {
    const it = S.items.find((x) => x.id === id);
    if (!it || S.open === id || !pop.hidden) return;
    S.hover = id;
    const r = it.reactions || {};
    render(peek, html`<div class="rv-peek-head">${avatar(it.author)}<b>${it.author_name}</b><span class="muted small">${M.ago(it.created_at)}</span></div>
      <p>${snippet(it.message, 120)}</p>
      <p class="rv-peek-meta small">${statusPill(it)}${r.agree ? html`<span>${raw(I.up)} ${r.agree}</span>` : ''}${r.disagree ? html`<span>${raw(I.down)} ${r.disagree}</span>` : ''}${it.replies ? html`<span>${it.replies} repl${it.replies === 1 ? 'y' : 'ies'}</span>` : ''}</p>`);
    paint(peek);
    peek.hidden = false;
    place(peek, mk.getBoundingClientRect(), 10);
    drawMarkers();
  }
  function hidePeek() { if (!S.hover) return; S.hover = null; peek.hidden = true; drawMarkers(); }

  /** Put a floating card next to a screen rect, inside the stage. */
  function place(el, r, gap = 12) {
    const sr = stage.getBoundingClientRect();
    const w = el.offsetWidth; const h = el.offsetHeight;
    let x = r.right - sr.left + gap; let y = r.top - sr.top - 8;
    if (x + w > sr.width - 8) x = r.left - sr.left - w - gap;
    if (x < 8) x = Math.max(8, Math.min(sr.width - w - 8, r.left - sr.left));
    if (y + h > sr.height - 8) y = Math.max(8, sr.height - h - 8);
    if (y < 8) y = 8;
    setXY(el, x, y);
  }
  const statusPill = (it) => html`<span class="rv-st st-${M.isOpen(it) ? (it.awaiting_author ? 'q' : it.status === 'in_progress' ? 'in_progress' : 'open') : it.status}">${M.isOpen(it) && it.awaiting_author ? (it.mine ? 'Question for you' : 'Question asked') : M.STATUS[it.status] || it.status}</span>${it.assigned_to_me && M.isOpen(it) ? html`<span class="rv-st st-me">Assigned to you</span>` : ''}`;

  // ------------------------------------------------------------------ the popover / sheet (composer, thread, stack)
  let popReturn = null;
  function openPop(content, { label, anchorRect = null, cls = '' } = {}) {
    hidePeek();
    if (pop.hidden) popReturn = document.activeElement;
    pop.className = `rv-pop ${cls}`;
    render(pop, content);
    paint(pop);
    pop.setAttribute('aria-label', label || 'Comment');
    pop.hidden = false;
    if (!phone() && anchorRect) place(pop, anchorRect, 14);
    else if (!phone()) setXY(pop, Math.max(8, stage.clientWidth - pop.offsetWidth - 16), 16);
    else { pop.style.left = ''; pop.style.top = ''; keepSpotVisible(); }
    stage.classList.add('has-pop');
  }
  function closePop({ keepDraft = false, restore = true } = {}) {
    if (pop.hidden) return;
    pop.hidden = true;
    render(pop, '');
    stage.classList.remove('has-pop');
    if (!keepDraft) S.draft = null;
    S.open = null;
    S.placing = null;
    drawMarkers();
    drawPanelList();
    if (restore && popReturn && popReturn.isConnected) popReturn.focus({ preventScroll: true });
    popReturn = null;
  }
  /** On phones, move the asset so the spot stays visible above the sheet. */
  function keepSpotVisible() {
    const spot = S.draft ? S.draft.anchor : (S.items.find((x) => x.id === S.open) || {}).anchor;
    const p = panes[S.draft ? S.draft.pane : panes.length - 1];
    if (!spot || !p || !p.iw || !S.view) return;
    const cr = p.canvas.getBoundingClientRect();
    if (cr.top < 0 || cr.top > window.innerHeight * 0.3) p.canvas.scrollIntoView({ block: 'start', behavior: 'auto' });
    requestAnimationFrame(() => {
      const r = p.canvas.getBoundingClientRect();
      const free = Math.max(80, window.innerHeight - pop.offsetHeight - r.top - 16);
      const want = Math.min(free, r.height) * 0.45;
      const sy = S.view.ty + spot.y * p.ih * S.view.s;
      if (sy > free - 24 || sy < 16) setView({ ...S.view, ty: S.view.ty + (want - sy) });
    });
  }
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closePop(); return; }
    if (e.key !== 'Tab') return;
    const f = $$(FOCUSABLE, pop).filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });

  // ---- composer
  function startComment(pane, gest) {
    if (!writable() && !S.placing) return;
    const v = vOf(pane.vid); const pg = v.pages[S.page - 1];
    const anchor = M.anchorFor(gest, { asset: a.id, page: S.page, version: pane.vid, ar: pane.iw / pane.ih, label: pg.label || `Page ${S.page}` });
    if (S.placing) { placeGeneral(S.placing, anchor); return; }
    S.draft = { pane: pane.i, anchor };
    S.open = null;
    drawMarkers();
    const near = M.nearby(S.items, anchor, { page: S.page, versionId: pane.vid, currentId: current.id, ar: pane.iw / pane.ih });
    composer(near);
  }
  function composer(near, { kind = 'design', text = '' } = {}) {
    const dm = $('[data-draft]', stage);
    openPop(html`<form class="rv-form" data-compose novalidate>
      <div class="rv-pop-head"><h2 class="h3" id="rv-pop-h">${near.length ? 'Comments near here' : 'New comment'}</h2><button type="button" class="icon-btn" data-close aria-label="Cancel">${raw(I.close)}</button></div>
      ${near.length ? html`<p class="small muted">Someone may have said it already. Agree with it, or reply, instead of writing it again.</p>
        <ul class="rv-near" role="list">${near.slice(0, 4).map((it) => html`<li class="rv-near-it">
          <div class="rv-near-top">${avatar(it.author)}<b>${it.author_name}</b><span class="muted small">${M.ago(it.created_at)}</span></div>
          <p>${snippet(it.message, 160)}</p>
          ${reactRow(it)}
          <button type="button" class="btn sm ghost" data-open-thread="${it.id}">${raw(I.reply)} Reply</button>
        </li>`)}</ul>
        <h3 class="rv-or small">Or write a new comment</h3>` : ''}
      <div class="rv-kinds" role="radiogroup" aria-label="What is it about?">${M.KINDS.map(([k, l]) => html`<button type="button" role="radio" aria-checked="${String(k === kind)}" tabindex="${k === kind ? 0 : -1}" data-kind="${k}">${l}</button>`)}</div>
      <label class="sr" for="rv-text">Your comment</label>
      <textarea id="rv-text" class="input" name="message" rows="3" maxlength="5000" placeholder="${S.draft && S.draft.anchor.w ? 'What about this area?' : 'What should change here?'}" required>${text}</textarea>
      ${mentionField('rv-m-new')}
      <p class="rv-err small" role="alert" data-err hidden></p>
      <div class="rv-pop-foot"><span class="small muted">${S.draft ? describe(S.draft.anchor) : ''}</span><button type="button" class="btn sm" data-close>Cancel</button><button type="submit" class="btn sm primary" data-post>Comment</button></div>
    </form>`, { label: near.length ? 'Comments near here' : 'New comment', anchorRect: dm ? dm.getBoundingClientRect() : null, cls: 'is-compose' });
    pop.setAttribute('aria-labelledby', 'rv-pop-h');
    const form = $('[data-compose]', pop);
    bindKinds(form);
    bindMentions(form);
    bindReacts(form);
    const ta = $('textarea', form);
    (near.length ? $('[data-react]', form) || ta : ta).focus({ preventScroll: true });
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const message = ta.value.trim();
      const err = $('[data-err]', form);
      if (!message) { err.hidden = false; err.textContent = 'Write your comment first.'; ta.focus(); return; }
      const btn = $('[data-post]', form);
      btn.disabled = true; btn.textContent = 'Posting…';
      try {
        const type = $('[aria-checked="true"]', form).dataset.kind;
        const r = await API.create({ asset: a.id, assetLabel: assetLabel(), type, message, title: null, url: assetUrl(), path: location.pathname, pageTitle: document.title,
          anchor: S.draft.anchor, mentions: mentionsOf(form), context: { viewport: { w: innerWidth, h: innerHeight } } });
        S.draft = null;
        closePop({ restore: false });
        await reload();
        say('Comment added.');
        toast('Comment added.');
        openThread(r.id);
      } catch (ex) {
        btn.disabled = false; btn.textContent = 'Comment';
        err.hidden = false; err.textContent = `${ex.message} Your text is still here.`;
      }
    });
  }
  const assetLabel = () => `${a.title}${a.variant ? ` · ${a.variant}` : ''}`;
  function describe(an) {
    if (!an) return 'General (no exact spot)';
    const what = an.w ? 'Area' : an.shape === 'arrow' ? 'Arrow' : an.shape === 'pen' ? 'Highlight' : 'Spot';
    return `${what} on ${an.label || `page ${an.page}`}`;
  }
  function bindKinds(form) {
    const group = $('[role=radiogroup]', form);
    const pick = (b) => { $$('[role=radio]', group).forEach((x) => { x.setAttribute('aria-checked', String(x === b)); x.tabIndex = x === b ? 0 : -1; }); };
    group.addEventListener('click', (e) => { const b = e.target.closest('[role=radio]'); if (b) pick(b); });
    group.addEventListener('keydown', (e) => {
      if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      const all = $$('[role=radio]', group); const i = all.indexOf(document.activeElement);
      const n = all[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length];
      pick(n); n.focus();
    });
  }
  // @mention: the shared directory picker (overyondr-website-v1 docs/PLATFORM.md §8) on an email field; chips below.
  const mentionField = (id) => html`<div class="rv-mention" data-mention>
    <button type="button" class="btn sm ghost" data-mention-toggle aria-expanded="false" aria-controls="${id}-box">${raw(I.at)} Mention someone</button>
    <div id="${id}-box" class="rv-mention-box" hidden><label class="small" for="${id}">Notify a colleague (they can then see and reply to this thread)</label>
      <input id="${id}" class="input" type="email" data-people autocomplete="off" placeholder="Start typing a name" /><ul class="rv-chips" role="list" data-chips></ul></div></div>`;
  function bindMentions(form) {
    const box = $('[data-mention]', form);
    if (!box) return;
    const tog = $('[data-mention-toggle]', box); const inner = $('.rv-mention-box', box); const input = $('input', box); const chips = $('[data-chips]', box);
    const list = [];
    const draw = () => { render(chips, html`${list.map((p) => html`<li><span class="chip">${p.name || p.email}<button type="button" class="link" data-rm="${p.email}" aria-label="Remove ${p.name || p.email}">×</button></span></li>`)}`); };
    const add = (email, name) => {
      const e = String(email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || list.some((p) => p.email === e)) return;
      list.push({ email: e, name: name || null }); input.value = ''; draw();
    };
    tog.addEventListener('click', () => { inner.hidden = !inner.hidden; tog.setAttribute('aria-expanded', String(!inner.hidden)); if (!inner.hidden) input.focus(); });
    input.addEventListener('people:select', (e) => add(e.detail && e.detail.email, e.detail && e.detail.name));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(input.value); } });
    input.addEventListener('change', () => add(input.value));
    chips.addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) { list.splice(list.findIndex((p) => p.email === b.dataset.rm), 1); draw(); } });
    form._mentions = list;
  }
  const mentionsOf = (form) => (form._mentions || []).map((p) => p.email);

  // ---- reactions
  function reactRow(it) {
    const r = it.reactions || { agree: 0, disagree: 0, mine: 0, people: [] };
    const who = (v) => r.people.filter((p) => p.value === v).map((p) => p.name).join(', ');
    return html`<div class="rv-react" role="group" aria-label="Agree or disagree">
      <button type="button" class="rv-rbtn${r.mine === 1 ? ' is-on' : ''}" data-react="${it.id}" data-v="1" aria-pressed="${String(r.mine === 1)}" title="${who(1) || 'Agree'}">${raw(I.up)} Agree${r.agree ? html` <b>${r.agree}</b>` : ''}</button>
      <button type="button" class="rv-rbtn${r.mine === -1 ? ' is-on' : ''}" data-react="${it.id}" data-v="-1" aria-pressed="${String(r.mine === -1)}" title="${who(-1) || 'Disagree'}">${raw(I.down)} Disagree${r.disagree ? html` <b>${r.disagree}</b>` : ''}</button>
      ${r.people.length ? html`<span class="rv-who small muted">${r.people.slice(0, 3).map((p) => avatar(p, 'xs'))}<span>${who(1) ? `Agree: ${who(1)}` : ''}${who(1) && who(-1) ? ' · ' : ''}${who(-1) ? `Disagree: ${who(-1)}` : ''}</span></span>` : ''}
    </div>`;
  }
  function bindReacts(scope) {
    scope.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-react]');
      if (b) {
        e.preventDefault();
        const id = +b.dataset.react; const it = S.items.find((x) => x.id === id);
        const want = +b.dataset.v; const value = it && it.reactions && it.reactions.mine === want ? 0 : want;
        b.disabled = true;
        try {
          const r = await API.react(id, value);
          if (it) it.reactions = r.reactions;
          const row = b.closest('.rv-react');
          const fresh = document.createElement('div');
          render(fresh, reactRow(it || { id, reactions: r.reactions }));
          paint(fresh);
          row.replaceWith(fresh.firstElementChild);
          $(`[data-react="${id}"][data-v="${want}"]`, scope)?.focus();
          say(value === 1 ? 'You agree.' : value === -1 ? 'You disagree.' : 'Reaction removed.');
          drawMarkers(); drawPanelList();
        } catch (ex) { toast(ex.message, { error: true }); b.disabled = false; }
        return;
      }
      const o = e.target.closest('[data-open-thread]');
      if (o) { S.draft = null; openThread(+o.dataset.openThread); }
    });
  }

  // ---- a stack of nearby threads
  function openStack(ids, el) {
    const its = ids.map((id) => S.items.find((x) => x.id === id)).filter(Boolean);
    openPop(html`<div class="rv-form"><div class="rv-pop-head"><h2 class="h3" id="rv-pop-h">${its.length} comments here</h2><button type="button" class="icon-btn" data-close aria-label="Close">${raw(I.close)}</button></div>
      <ul class="rv-near" role="list">${its.map((it) => html`<li class="rv-near-it"><button type="button" class="rv-near-open" data-open-thread="${it.id}">${avatar(it.author)}<span><b>${it.author_name}</b> · ${snippet(it.message, 90)}</span></button>${reactRow(it)}</li>`)}</ul></div>`,
    { label: `${its.length} comments here`, anchorRect: el.getBoundingClientRect() });
    bindReacts(pop);
    $('[data-open-thread]', pop).focus();
  }

  // ---- a thread
  async function openThread(id, { from = null } = {}) {
    const it = S.items.find((x) => x.id === id);
    if (!it) return;
    // Show it where it was left: its version (compare stays as it is if it is on screen), its page.
    if (it.anchor) {
      const on = panes.some((p) => M.onVersion(it, p.vid, current.id));
      if (!on) { S.version = it.anchor.version && versions.some((v) => v.id === it.anchor.version) ? it.anchor.version : current.id; S.compare = false; S.page = it.anchor.page || 1; buildPanes(); }
      else if ((it.anchor.page || 1) !== S.page) { S.page = it.anchor.page || 1; buildPanes(); }
    }
    S.open = id; S.draft = null;
    drawMarkers(); drawPanelList();
    const mk = $(`[data-mk="${id}"]`, stage) || (from && from.isConnected ? from : null);
    if (mk) ensureOnScreen(it);
    openPop(html`<div class="rv-form" aria-busy="true"><div class="rv-pop-head"><h2 class="h3" id="rv-pop-h">Comment ${S.numbers.get(id) || ''}</h2><button type="button" class="icon-btn" data-close aria-label="Close">${raw(I.close)}</button></div><p class="muted small">Loading the thread…</p></div>`,
      { label: 'Comment thread', anchorRect: ($(`[data-mk="${id}"]`, stage) || mk || stage).getBoundingClientRect(), cls: 'is-thread' });
    try {
      const t = await API.thread(id);
      if (S.open !== id) return;
      drawThread(it, t);
    } catch (ex) {
      if (S.open !== id) return;
      render(pop, html`<div class="rv-form"><div class="rv-pop-head"><h2 class="h3" id="rv-pop-h">Comment</h2><button type="button" class="icon-btn" data-close aria-label="Close">${raw(I.close)}</button></div><p role="alert">${ex.message}</p><button type="button" class="btn sm" data-retry>Try again</button></div>`);
      $('[data-retry]', pop).addEventListener('click', () => openThread(id));
    }
  }
  function ensureOnScreen(it) {
    const p = panes.find((x) => M.onVersion(it, x.vid, current.id)) || panes[0];
    if (!p || !p.iw || !S.view) return;
    const sx = S.view.tx + it.anchor.x * p.iw * S.view.s; const sy = S.view.ty + it.anchor.y * p.ih * S.view.s;
    const cw = p.canvas.clientWidth; const ch = p.canvas.clientHeight;
    if (sx < 20 || sx > cw - 20 || sy < 20 || sy > ch - 20) setView({ ...S.view, tx: S.view.tx + cw / 2 - sx, ty: S.view.ty + ch / 2 - sy });
  }
  function drawThread(it, t) {
    const item = { ...it, ...t.item, reactions: t.item.reactions || it.reactions };
    Object.assign(it, { reactions: item.reactions, status: item.status, open: M.isOpen(item) });
    const acc = t.access || {};
    // The human workflow (README "Asset review"): the brand team assigns and sets any state; the assignee marks In
    // progress or Done; the author resolves their own and reopens it. Read-only once the review is published.
    const frozen = !!acc.frozen || S.frozen;
    const manage = !frozen && !!acc.can_assign;
    const mineToDo = !frozen && item.assigned_to_me;
    const author = !frozen && item.mine;
    const open = M.isOpen(item);
    const can = {
      progress: open && item.status !== 'in_progress' && (manage || mineToDo),
      done: open && (manage || mineToDo || author),
      wont: open && manage,
      reopen: !open && (manage || (author && item.status === 'done')),
    };
    const earlier = M.fromEarlier(item, current.id);
    const ver = item.anchor && item.anchor.version ? versions.find((v) => v.id === item.anchor.version) : null;
    const canPlace = !frozen && !item.anchor && (S.canManage || S.isAdmin || item.mine);
    const canCarry = !frozen && earlier && (S.canManage || S.isAdmin || item.mine);
    const questionTo = item.mine ? null : (item.author_name || 'the author');
    render(pop, html`<div class="rv-form" data-thread="${item.id}">
      <div class="rv-pop-head"><h2 class="h3" id="rv-pop-h">Comment ${S.numbers.get(item.id) || ''}</h2>${statusPill(item)}<button type="button" class="icon-btn" data-close aria-label="Close">${raw(I.close)}</button></div>
      <div class="rv-msg">
        <div class="rv-near-top">${avatar(item.author)}<b>${item.author_name}</b><span class="muted small">${M.ago(item.created_at)}</span><span class="rv-st">${M.KIND_LABEL[item.type] || item.type}</span></div>
        <p>${item.message}</p>
        <p class="small muted">${describe(item.anchor)}${ver ? ` · left on v${ver.version}${ver.current ? '' : ''}` : ''}${(item.carried || []).length ? ' · carried forward' : ''}</p>
        ${(item.mentions || []).length ? html`<p class="small rv-mentioned">${raw(I.at)} ${item.mentions.map((m) => m.name).join(', ')}</p>` : ''}
        ${item.assignee_person ? html`<p class="small rv-assigned">${avatar(item.assignee_person, 'xs')} ${item.assigned_to_me ? html`<b>Assigned to you</b>` : html`Assigned to <b>${item.assignee_person.name}</b>`}</p>` : ''}
      </div>
      ${reactRow(item)}
      ${t.comments.length ? html`<ol class="rv-replies">${t.comments.map((c) => html`<li class="${c.kind === 'question' ? 'is-q' : ''}">
        <div class="rv-near-top">${avatar(c.author)}<b>${c.author_name}</b><span class="muted small">${M.ago(c.created_at)}</span>${c.kind === 'question' ? html`<span class="rv-st st-q">${item.mine ? 'Question for you' : `Question for ${item.author_name}`}</span>` : ''}${c.internal ? html`<span class="rv-st">Internal note</span>` : ''}</div>
        <p>${c.body}</p></li>`)}</ol>` : ''}
      ${item.mine && item.awaiting_author && !frozen ? html`<p class="rv-ask small" role="note">There’s a question for you. Answer it below.</p>` : ''}
      ${frozen ? html`<p class="small muted rv-frozen" role="note">Read-only: this asset was published, so its feedback is closed and kept as history.</p>` : html`<form class="rv-replyform" data-reply novalidate>
        <label class="sr" for="rv-reply">${item.mine && item.awaiting_author ? 'Your answer' : 'Reply'}</label>
        <textarea id="rv-reply" class="input" rows="2" maxlength="5000" placeholder="${item.mine && item.awaiting_author ? 'Your answer' : 'Reply…'}"></textarea>
        ${mentionField('rv-m-reply')}
        <p class="rv-err small" role="alert" data-err hidden></p>
        <div class="rv-pop-foot">
          ${questionTo ? html`<label class="rv-check small"><input type="checkbox" data-ask /> Ask ${questionTo} a question</label>` : html`<span></span>`}
          <button type="submit" class="btn sm primary">${item.mine && item.awaiting_author ? 'Send answer' : 'Reply'}</button>
        </div>
      </form>`}
      ${can.progress || can.done || can.wont || can.reopen ? html`<div class="rv-actions" role="group" aria-label="State">
        ${can.progress ? html`<button type="button" class="btn sm" data-state="in_progress">In progress</button>` : ''}
        ${can.done ? html`<button type="button" class="btn sm" data-state="done">${raw(I.check)} ${item.mine && !manage && !mineToDo ? 'Resolve' : 'Done'}</button>` : ''}
        ${can.wont ? html`<button type="button" class="btn sm" data-wont aria-expanded="false" aria-controls="rv-wont">Won’t change…</button>` : ''}
        ${can.reopen ? html`<button type="button" class="btn sm" data-state="open">Reopen</button>` : ''}
      </div>
      <form class="rv-dform" id="rv-wont" data-wont-form hidden><label class="small" for="rv-wont-r">Why won’t it change? The author sees this.</label>
        <textarea id="rv-wont-r" class="input" rows="2" maxlength="2000" required></textarea>
        <div class="rv-pop-foot"><button type="button" class="btn sm" data-wont-cancel>Cancel</button><button type="submit" class="btn sm primary">Won’t change</button></div></form>` : ''}
      ${manage ? html`<form class="rv-assign" data-assign novalidate><label class="small" for="rv-assign-to">${item.assignee_person ? 'Reassign to' : 'Assign to'}</label>
        <div class="rv-assign-row"><input id="rv-assign-to" class="input" type="email" data-people autocomplete="off" placeholder="Start typing a name" />
        <button type="submit" class="btn sm">Assign</button>${item.assignee_person ? html`<button type="button" class="btn sm ghost" data-unassign>Unassign</button>` : ''}</div></form>` : ''}
      <div class="rv-actions">
        ${canCarry ? html`<button type="button" class="btn sm" data-carry>Carry forward to v${current.version}</button>` : ''}
        ${canPlace ? html`<button type="button" class="btn sm" data-place>Place on the asset</button>` : ''}
        ${S.isAdmin ? html`<a class="btn sm ghost" href="${feedbackAdmin(item.id)}" target="_blank" rel="noopener">Open in dashboard</a>` : ''}
      </div>
    </div>`);
    paint(pop);
    pop.setAttribute('aria-labelledby', 'rv-pop-h');
    bindReacts(pop);
    bindWorkflow(item);
    const form = $('[data-reply]', pop);
    const ta = form ? $('textarea', form) : null;
    if (form) bindReply(item, form, ta);
    const first = ta && item.mine && item.awaiting_author ? ta : $('[data-close]', pop);
    first.focus({ preventScroll: true });
  }
  function bindReply(item, form, ta) {
    bindMentions(form);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = ta.value.trim();
      const err = $('[data-err]', form);
      if (!body) { err.hidden = false; err.textContent = 'Write your reply first.'; ta.focus(); return; }
      const btn = $('[type=submit]', form); btn.disabled = true;
      try {
        const ask = $('[data-ask]', form);
        const nt = await API.reply(item.id, { body, kind: ask && ask.checked ? 'question' : undefined, mentions: mentionsOf(form) });
        await reload({ quiet: true });
        drawThread(S.items.find((x) => x.id === item.id) || item, nt);
        say(ask && ask.checked ? 'Question sent.' : 'Reply sent.');
        $('#rv-reply', pop)?.focus();
      } catch (ex) { btn.disabled = false; err.hidden = false; err.textContent = `${ex.message} Your text is still here.`; }
    });
  }
  function bindWorkflow(item) {
    const LABEL = { in_progress: 'In progress.', done: 'Done.', open: 'Reopened.' };
    $$('[data-state]', pop).forEach((b) => b.addEventListener('click', () => change(item, () => API.state(item.id, { state: b.dataset.state }), LABEL[b.dataset.state])));
    const wf = $('[data-wont-form]', pop); const wb = $('[data-wont]', pop);
    if (wb) wb.addEventListener('click', () => { wf.hidden = !wf.hidden; wb.setAttribute('aria-expanded', String(!wf.hidden)); if (!wf.hidden) $('textarea', wf).focus(); });
    if (wf) {
      $('[data-wont-cancel]', wf).addEventListener('click', () => { wf.hidden = true; wb.setAttribute('aria-expanded', 'false'); wb.focus(); });
      wf.addEventListener('submit', (e) => { e.preventDefault(); const reason = $('textarea', wf).value.trim(); change(item, () => API.state(item.id, { state: 'wont_change', reason }), 'Won’t change: the author sees why.'); });
    }
    const af = $('[data-assign]', pop);
    if (af) {
      const input = $('input', af);
      const go = (email) => change(item, () => API.assign(item.id, email || null), email ? 'Assigned. They get an email.' : 'Unassigned.');
      input.addEventListener('people:select', (e) => { if (e.detail && e.detail.email) go(e.detail.email); });
      af.addEventListener('submit', (e) => { e.preventDefault(); if (input.value.trim()) go(input.value.trim()); });
      $('[data-unassign]', af)?.addEventListener('click', () => go(null));
    }
    $('[data-carry]', pop)?.addEventListener('click', () => change(item, () => API.patch(item.id, { carry_to: current.id }), `Carried forward to v${current.version}.`));
    $('[data-place]', pop)?.addEventListener('click', () => {
      S.placing = item.id;
      closePop({ restore: false });
      S.placing = item.id;
      hint('Click the spot on the asset this comment is about. Esc cancels.');
      panes[panes.length - 1].canvas.focus();
    });
  }
  const feedbackAdmin = (id) => `${location.hostname.startsWith('staging-') ? 'https://staging-feedback.overyondrdev.com' : 'https://feedback.overyondrdev.com'}/admin#item-${id}`;
  async function change(item, fn, done) {
    try {
      const t = await fn();
      await reload({ quiet: true });
      toast(done); say(done);
      const fresh = S.items.find((x) => x.id === item.id);
      if (fresh && t && t.item) { S.open = fresh.id; drawThread(fresh, t); drawMarkers(); } else closePop();
    } catch (ex) { toast(ex.message, { error: true }); }
  }
  async function placeGeneral(id, anchor) {
    S.placing = null; hint('');
    try { await API.patch(id, { anchor }); await reload({ quiet: true }); toast('Placed on the asset.'); openThread(id); } catch (ex) { toast(ex.message, { error: true }); }
  }
  let hintTimer = 0;
  function hint(t) {
    const h = $('[data-rv-hint]', root);
    h.textContent = t; h.classList.toggle('is-on', !!t);
    clearTimeout(hintTimer);
    if (t) hintTimer = setTimeout(() => { if (!S.placing) h.classList.remove('is-on'); }, 6000);
  }

  // ------------------------------------------------------------------ toolbar
  function drawToolbar() {
    const pct = S.view ? Math.round((S.view.s / (S.fitS || 1)) * 100) : 100;
    const n = maxPages();
    const openCount = M.filterItems(S.items, 'open').length;
    render(toolbar, html`
      <div class="rv-tg rv-tools" role="group" aria-label="Tool">${TOOLS.map(([k, l, key, ic]) => html`<button type="button" class="rv-tb${S.tool === k ? ' is-on' : ''}" data-tool="${k}" aria-pressed="${String(S.tool === k)}" title="${l} (${key})" aria-label="${l} (${key})" aria-keyshortcuts="${key}"${k !== 'hand' && !writable() ? ' disabled' : ''}>${raw(ic)}</button>`)}</div>
      <div class="rv-tg rv-zoom" role="group" aria-label="Zoom"><button type="button" class="rv-tb" data-zoom="out" aria-label="Zoom out (−)" title="Zoom out (−)">${raw(I.minus)}</button>
        <button type="button" class="rv-tb rv-pct" data-zoom="fit" aria-label="Fit (0). Zoom ${pct}%" title="Fit (0)">${pct}%</button>
        <button type="button" class="rv-tb" data-zoom="in" aria-label="Zoom in (+)" title="Zoom in (+)">${raw(I.plus)}</button></div>
      ${n > 1 ? html`<div class="rv-tg rv-pages" role="group" aria-label="Page"><button type="button" class="rv-tb" data-page="-1" aria-label="Previous page ([)" title="Previous page ([)"${S.page <= 1 ? ' disabled' : ''}>${raw(I.prev)}</button>
        <span class="rv-pg" aria-live="polite"><span class="rv-pgw">Page </span>${S.page} / ${n}</span>
        <button type="button" class="rv-tb" data-page="1" aria-label="Next page (])" title="Next page (])"${S.page >= n ? ' disabled' : ''}>${raw(I.next)}</button></div>` : ''}
      <div class="rv-tg"><button type="button" class="rv-tb" data-markup aria-pressed="${String(S.markup)}" aria-label="${S.markup ? 'Hide markup (M)' : 'Show markup (M)'}" title="${S.markup ? 'Hide markup (M)' : 'Show markup (M)'}">${raw(S.markup ? I.eye : I.eyeOff)}</button></div>
      ${versions.length > 1 ? html`<div class="rv-tg rv-ver" role="group" aria-label="Version">
        <label class="sr" for="rv-ver">Version</label><select id="rv-ver" class="rv-sel" data-version>${versions.map((v) => html`<option value="${v.id}"${v.id === S.version ? ' selected' : ''}>v${v.version}${v.current ? ' · current' : ''}</option>`)}</select>
        <button type="button" class="rv-tb${S.compare ? ' is-on' : ''}" data-compare aria-pressed="${String(S.compare)}" aria-label="Compare versions side by side" title="Compare versions">${raw(I.compare)}<span class="rv-tl">Compare</span></button></div>` : ''}
      <div class="rv-tg"><button type="button" class="rv-tb rv-count${S.panel ? ' is-on' : ''}" data-panel-toggle aria-expanded="${String(S.panel)}" aria-controls="rv-panel" aria-label="Comments: ${openCount} open">${raw(I.chat)}<b>${S.loaded ? openCount : '–'}</b></button>
        <button type="button" class="rv-tb" data-more aria-haspopup="menu" aria-expanded="false" aria-label="More">${raw(I.more)}</button></div>
      <div class="rv-menu" role="menu" data-menu hidden>
        <button type="button" role="menuitem" data-full>${raw(I.full)} ${S.full ? 'Exit full screen' : 'Full screen'} <kbd>F</kbd></button>
        <button type="button" role="menuitem" data-keys>${raw(I.keys)} Keyboard shortcuts <kbd>?</kbd></button>
        ${versions.length > 1 ? html`<div class="rv-menu-phone" role="group" aria-label="Version">${versions.map((v) => html`<button type="button" role="menuitemradio" aria-checked="${String(v.id === S.version)}" data-setver="${v.id}">v${v.version}${v.current ? ' · current' : ''}</button>`)}
          <button type="button" role="menuitemcheckbox" aria-checked="${String(S.compare)}" data-compare-m>${raw(I.compare)} Compare versions</button></div>` : ''}
        ${siteFeedback ? html`<button type="button" role="menuitem" data-site>${raw(I.flag)} Feedback about this site</button>` : ''}
      </div>`);
    panel.id = 'rv-panel';
  }
  toolbar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tool) setTool(b.dataset.tool);
    else if (b.dataset.zoom === 'in') zoom(1.25);
    else if (b.dataset.zoom === 'out') zoom(0.8);
    else if (b.dataset.zoom === 'fit') fitNow();
    else if (b.dataset.page) goPage(S.page + +b.dataset.page);
    else if (b.hasAttribute('data-markup')) setMarkup(!S.markup);
    else if (b.hasAttribute('data-compare')) setCompare(!S.compare);
    else if (b.hasAttribute('data-panel-toggle')) setPanel(!S.panel);
    else if (b.hasAttribute('data-more')) toggleMenu();
    else if (b.hasAttribute('data-full')) { toggleMenu(false); setFull(!S.full); }
    else if (b.hasAttribute('data-keys')) { toggleMenu(false); shortcuts(); }
    else if (b.hasAttribute('data-site')) { toggleMenu(false); siteFeedback(); }
    else if (b.dataset.setver) { toggleMenu(false); chooseVersion(b.dataset.setver); }
    else if (b.hasAttribute('data-compare-m')) { toggleMenu(false); setCompare(!S.compare); }
    const keep = b.dataset.tool ? `[data-tool="${b.dataset.tool}"]` : b.dataset.zoom ? `[data-zoom="${b.dataset.zoom}"]` : b.dataset.page ? `[data-page="${b.dataset.page}"]` : null;
    if (keep) $(keep, toolbar)?.focus();
    else if (b.hasAttribute('data-markup')) $('[data-markup]', toolbar).focus();
    else if (b.hasAttribute('data-compare')) $('[data-compare]', toolbar)?.focus();
    else if (b.hasAttribute('data-panel-toggle') && !narrow()) $('[data-panel-toggle]', toolbar).focus();
  });
  toolbar.addEventListener('change', (e) => {
    if (e.target.matches('[data-version]')) { chooseVersion(e.target.value); $('[data-version]', toolbar).focus(); }
  });
  function chooseVersion(id) {
    S.version = id;
    if (S.compareWith === S.version) S.compareWith = (versions.find((v) => v.id !== S.version) || {}).id;
    S.page = Math.min(S.page, pagesOf(S.version).length);
    closePop({ restore: false }); buildPanes(); drawPanel();
    say(`Showing version ${vOf(S.version).version}.`);
  }
  function toggleMenu(force) {
    const m = $('[data-menu]', toolbar); const b = $('[data-more]', toolbar);
    const open = force ?? m.hidden;
    m.hidden = !open; b.setAttribute('aria-expanded', String(open));
    if (open) $$('[role^=menuitem]', m).find((x) => x.offsetParent !== null)?.focus();
  }
  toolbar.addEventListener('keydown', (e) => {
    const m = $('[data-menu]', toolbar);
    if (m && !m.hidden && e.key === 'Escape') { e.stopPropagation(); toggleMenu(false); $('[data-more]', toolbar).focus(); }
    if (m && !m.hidden && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const all = $$('[role^=menuitem]', m).filter((x) => x.offsetParent !== null); const i = all.indexOf(document.activeElement);
      all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
    }
  });
  function setTool(t) { S.tool = t; panes.forEach((p) => { p.canvas.className = p.canvas.className.replace(/tool-\w+/, `tool-${t}`); }); drawToolbar(); say(`${TOOLS.find((x) => x[0] === t)[1]} tool.`); }
  function setMarkup(on) { S.markup = on; if (!on) closePop({ restore: false }); drawMarkers(); drawToolbar(); say(on ? 'Markup shown.' : 'Markup hidden: a clean view of the asset.'); }
  function goPage(n) { const max = maxPages(); if (n < 1 || n > max || n === S.page) return; S.page = n; closePop({ restore: false }); buildPanes(); say(`Page ${n} of ${max}.`); }
  function setCompare(on) { if (!S.compareWith) return; S.compare = on; closePop({ restore: false }); buildPanes(); drawPanel(); say(on ? `Comparing v${vOf(S.compareWith).version} with v${vOf(S.version).version}.` : 'Compare off.'); }
  function setPanel(on) {
    S.panel = on;
    root.classList.toggle('panel-open', on);
    scrim.hidden = !(on && narrow());
    drawToolbar();
    if (on && narrow()) { const f = $('[data-filter]', panel) || panel; f.focus(); }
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
    openPop(html`<div class="rv-form"><div class="rv-pop-head"><h2 class="h3" id="rv-pop-h">Keyboard shortcuts</h2><button type="button" class="icon-btn" data-close aria-label="Close">${raw(I.close)}</button></div>
      <dl class="rv-keys">${M.SHORTCUTS.map(([k, t]) => html`<dt><kbd>${k}</kbd></dt><dd>${t}</dd>`)}</dl></div>`, { label: 'Keyboard shortcuts' });
    pop.setAttribute('aria-labelledby', 'rv-pop-h');
    $('[data-close]', pop).focus();
  }

  // ------------------------------------------------------------------ the panel
  function drawPanel() {
    const people = M.peopleIn(S.items);
    render(panel, html`<div class="rv-ph"><h2 class="h3">Comments${S.loaded ? html` <span class="muted">${S.items.length}</span>` : ''}</h2>
        <button type="button" class="icon-btn rv-ph-close" data-panel-close aria-label="Close comments">${raw(I.close)}</button></div>
      <div class="rv-filters" role="radiogroup" aria-label="Show">${M.FILTERS.map(([k, l]) => html`<button type="button" role="radio" class="rv-chip" data-filter="${k}" aria-checked="${String(S.filter === k)}" tabindex="${S.filter === k ? 0 : -1}">${l}</button>`)}</div>
      <div class="rv-prow">
        ${people.length > 1 ? html`<label class="sr" for="rv-person">Person</label><select id="rv-person" class="rv-sel" data-person><option value="">Everyone</option>${people.map((p) => html`<option value="${p.name}"${S.person === p.name ? ' selected' : ''}>${p.name} (${p.n})</option>`)}</select>` : ''}
        <label class="sr" for="rv-sort">Sort</label><select id="rv-sort" class="rv-sel" data-sort><option value="position"${S.sort === 'position' ? ' selected' : ''}>By position</option><option value="newest"${S.sort === 'newest' ? ' selected' : ''}>Newest first</option></select>
      </div>
      <div class="rv-list" data-rv-list></div>
      ${S.loaded && !S.failed ? html`<p class="small muted rv-scope">${S.visibility === 'everyone' ? 'Everyone signed in sees all comments on this asset.' : S.scope === 'all' ? 'You see everyone’s comments on this asset.' : 'You see your own comments, the replies to them and threads you were mentioned in or assigned. The brand team sees everyone’s.'}</p>` : ''}`);
    drawPanelList();
  }
  function drawPanelList() {
    const box = $('[data-rv-list]', panel);
    if (!box) return;
    if (!S.loaded) { render(box, html`<p class="muted small" data-rv-loading>${S.failed ? '' : 'Loading comments…'}</p>`); return; }
    if (S.failed) { render(box, html`<p class="small">Comments can’t be loaded right now.</p><button type="button" class="btn sm" data-rv-retry>Try again</button>`); return; }
    const list = M.sortItems(M.filterItems(S.items, S.filter, S.person), S.sort);
    const groups = S.sort === 'position'
      ? M.groupItems(list, S.version, current.id, vOf(S.version).pages.map((p) => p.label))
      : [{ key: 'all', title: '', items: list }];
    if (!list.length) {
      render(box, html`<div class="rv-empty"><p><b>${S.items.length ? 'Nothing here with this filter.' : 'No comments yet.'}</b></p><p class="small muted">${S.items.length ? 'Try All.' : 'Click anywhere on the asset to leave the first one.'}</p></div>`);
      return;
    }
    render(box, html`${groups.map((g) => html`<section class="rv-group" aria-label="${g.title || 'Comments'}">${g.title ? html`<h3 class="rv-gh">${g.title} <span class="muted">${g.items.length}</span></h3>` : ''}
      <ul role="list">${g.items.map((it) => html`<li><button type="button" class="rv-ent${it.id === S.open ? ' is-open' : ''}${M.isOpen(it) ? '' : ' is-done'}" data-ent="${it.id}" aria-current="${String(it.id === S.open ? 'true' : 'false')}">
        <span class="rv-ent-n">${S.numbers.get(it.id)}</span>${avatar(it.author)}
        <span class="rv-ent-b"><span class="rv-ent-top"><b>${it.author_name}</b><span class="muted small">${M.ago(it.created_at)}</span></span>
          <span class="rv-ent-msg">${snippet(it.message, 120)}</span>
          <span class="rv-ent-meta small">${statusPill(it)}${it.assignee_person && !it.assigned_to_me ? html`<span class="rv-ent-as">${avatar(it.assignee_person, 'xs')} ${it.assignee_person.name}</span>` : ''}${it.reactions && it.reactions.agree ? html`<span>${raw(I.up)} ${it.reactions.agree}</span>` : ''}${it.reactions && it.reactions.disagree ? html`<span>${raw(I.down)} ${it.reactions.disagree}</span>` : ''}${it.replies ? html`<span>${it.replies} repl${it.replies === 1 ? 'y' : 'ies'}</span>` : ''}${g.key === 'earlier' && it.anchor.version ? html`<span>v${(versions.find((v) => v.id === it.anchor.version) || {}).version || '?'}</span>` : ''}${(it.carried || []).includes(S.version) ? html`<span>from v${(versions.find((v) => v.id === it.anchor.version) || {}).version || '?'}</span>` : ''}</span>
        </span></button></li>`)}</ul></section>`)}`);
    paint(box);
  }
  panel.addEventListener('click', (e) => {
    const f = e.target.closest('[data-filter]');
    if (f) { S.filter = f.dataset.filter; drawPanel(); drawMarkers(); drawToolbar(); $(`[data-filter="${S.filter}"]`, panel).focus(); return; }
    const ent = e.target.closest('[data-ent]');
    if (ent) { const id = +ent.dataset.ent; const it = S.items.find((x) => x.id === id); if (narrow()) setPanel(false); if (it && !it.anchor) generalThread(it); else openThread(id, { from: ent }); return; }
    if (e.target.closest('[data-panel-close]')) { setPanel(false); $('[data-panel-toggle]', toolbar).focus(); return; }
    if (e.target.closest('[data-rv-retry]')) reload();
  });
  panel.addEventListener('change', (e) => {
    if (e.target.matches('[data-person]')) { S.person = e.target.value; drawPanelList(); drawMarkers(); }
    if (e.target.matches('[data-sort]')) { S.sort = e.target.value; drawPanelList(); }
  });
  panel.addEventListener('keydown', (e) => {
    const f = e.target.closest('[data-filter]');
    if (f && ['ArrowRight', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault();
      const all = $$('[data-filter]', panel); const i = all.indexOf(f);
      all[(i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length].click();
    }
    if (e.key === 'Escape' && narrow() && S.panel) { e.stopPropagation(); setPanel(false); $('[data-panel-toggle]', toolbar).focus(); }
    if (e.key === 'Tab' && narrow() && S.panel) {
      const all = $$(FOCUSABLE, panel).filter((x) => x.offsetParent !== null);
      if (e.shiftKey && document.activeElement === all[0]) { e.preventDefault(); all[all.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === all[all.length - 1]) { e.preventDefault(); all[0].focus(); }
    }
  });
  function generalThread(it) { S.draft = null; openThread(it.id); }

  // ------------------------------------------------------------------ the review strip (state + digest)
  // The review strip: the asset's review state, who approved, Publish (owners, once Approved) and, once published, the
  // frozen record (README "Asset review"; yondr-feedback src/workflow.js).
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
        ${published ? html`<span class="rv-sum">Published by ${r.published_by_name} on ${fmtDay(r.published_at)}${pv ? ` (version ${pv.version})` : ''}</span>`
          : r && r.summary ? html`<span class="rv-sum">${r.summary}</span>` : ''}
        ${published ? html`<span class="small rv-by">${r.approved_by_name ? `Approved by ${r.approved_by_name} · ` : ''}${r.publish_forced ? `published with ${r.open_at_publish} comment${r.open_at_publish === 1 ? '' : 's'} still open` : 'all comments handled'}</span>`
          : r ? html`<span class="small rv-by">${avatar(r.updated_by, 'xs')}${r.state === 'approved' && r.approved_by_name ? `Approved by ${r.approved_by_name}` : r.updated_by_name} · ${M.ago(r.state === 'approved' && r.approved_at ? r.approved_at : r.updated_at)}${r.version && vOf(r.version) && versions.length > 1 ? ` · v${vOf(r.version).version}` : ''}</span>` : ''}
        <span class="rv-strip-acts">
          ${S.canManage && !published ? html`<button type="button" class="btn sm ghost" data-set-state aria-expanded="false">${r ? 'Change' : 'Set review state'}</button>` : ''}
          ${S.canPublish && r && r.state === 'approved' ? html`<button type="button" class="btn sm primary" data-publish>Publish</button>` : ''}
          ${unfinished ? html`<button type="button" class="btn sm primary" data-finish>Finish publishing</button>` : ''}
          ${S.canPublish && published && !unfinished ? html`<button type="button" class="btn sm ghost" data-reopen>Reopen review</button>` : ''}
        </span>
      </div>
      ${r && r.state === 'changes_requested' ? html`<p class="small rv-flow">Next: a designer uploads a new version (Manage asset → New version); open comments can be carried forward to it, then the review starts again.</p>` : ''}
      ${r && r.state === 'approved' ? html`<p class="small rv-flow">${M.PUBLISH_MEANS} Only owners publish.</p>` : ''}
      ${published ? html`<p class="small rv-flow">Feedback on this asset is closed; the comments stay below as history.${S.canPublish ? ' Reopen review starts a new round on a new version.' : ''}</p>` : ''}
      ${dg && !published ? html`<div class="rv-digest small"><span>${dg.text}</span>${dg.ai ? html`<span class="rv-ai">${raw(I.sparkle)} ${dg.ai}</span>` : ''}
        ${S.canManage && dg.open > 1 ? html`<button type="button" class="link small" data-digest>${dg.ai ? 'Summarise again' : 'Summarise themes'}</button>` : ''}</div>` : ''}
      <form class="rv-stateform" data-stateform hidden>
        <div class="rv-kinds" role="radiogroup" aria-label="Review state">${M.REVIEW_STATES.map(([k, l]) => html`<button type="button" role="radio" data-kind="${k}" aria-checked="${String((r && r.state !== 'published' ? r.state : 'in_review') === k)}" tabindex="${(r && r.state !== 'published' ? r.state : 'in_review') === k ? 0 : -1}">${l}</button>`)}</div>
        <p class="small muted">Approved: ready for an owner to publish. Only Brand admins and owners set the review state.</p>
        <label class="sr" for="rv-sum">Summary</label><input id="rv-sum" class="input" name="summary" maxlength="280" placeholder="One line for the team (optional)" value="${r && r.summary && !published ? r.summary : ''}" />
        <div class="rv-pop-foot"><button type="button" class="btn sm" data-state-cancel>Cancel</button><button type="submit" class="btn sm primary">Save</button></div>
      </form>`);
    paint(strip);
    const form = $('[data-stateform]', strip);
    if (form) bindKinds(form);
  }
  strip.addEventListener('click', async (e) => {
    if (e.target.closest('[data-set-state]')) { const f = $('[data-stateform]', strip); f.hidden = !f.hidden; e.target.closest('[data-set-state]').setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) $('[aria-checked="true"]', f).focus(); }
    if (e.target.closest('[data-state-cancel]')) { $('[data-stateform]', strip).hidden = true; $('[data-set-state]', strip).focus(); }
    if (e.target.closest('[data-publish]')) publishDialog();
    if (e.target.closest('[data-finish]')) finishPublish(e.target.closest('[data-finish]'));
    if (e.target.closest('[data-reopen]')) reopenDialog();
    const dgb = e.target.closest('[data-digest]');
    if (dgb) {
      dgb.disabled = true; dgb.textContent = 'Summarising…';
      try { const r = await API.digest(a.id); S.digest = r.digest; drawStrip(); say('Summary updated.'); } catch (ex) { toast(ex.message, { error: true }); dgb.disabled = false; dgb.textContent = 'Summarise themes'; }
    }
  });
  /** Publish, in one confirmed step: the feedback tool freezes the review (only when Approved), then the library publishes. */
  function publishDialog() {
    const open = M.stillOpen(S.items);
    const v = vOf(S.review.version || current.id);
    const { dlg, close } = openDialog(html`<form class="dlg" data-publish-form>
      <div class="dlg-head"><div><p class="eyebrow">Publish</p><h2 id="pub-h">Publish ${a.title}${versions.length > 1 ? ` (version ${v.version})` : ''}?</h2></div>${closeX}</div>
      <p>${M.PUBLISH_MEANS}</p>
      ${open.length ? html`<div class="rv-pub-open"><p><b>${open.length} comment${open.length === 1 ? ' is' : 's are'} still open or in progress:</b></p>
        <ul>${open.slice(0, 8).map((it) => html`<li>${avatar(it.author, 'xs')} <span>${snippet(it.message, 90)}</span> <span class="rv-st">${M.STATUS[it.status] || it.status}</span></li>`)}</ul>
        ${open.length > 8 ? html`<p class="small muted">…and ${open.length - 8} more.</p>` : ''}
        <label class="rv-check"><input type="checkbox" name="force" data-force /> Publish anyway (recorded in the audit)</label></div>`
        : html`<p class="small muted">Every comment is done or answered.</p>`}
      <p class="rv-err small" role="alert" data-err hidden></p>
      <div class="dlg-foot"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary" data-go>Publish</button></div>
    </form>`, { labelledBy: 'pub-h' });
    paint(dlg);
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
      try { await API.reopen(a.id, current.id); close(); toast('Review reopened.'); await reload(); } catch (ex) { toast(ex.message, { error: true }); }
    });
  }
  strip.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const state = $('[aria-checked="true"]', f).dataset.kind;
    try {
      const r = await API.setState(a.id, { state, summary: f.summary.value, version: current.id });
      S.review = r.review; drawStrip(); toast(`Review state: ${r.review.label}.`); $('[data-set-state]', strip).focus();
    } catch (ex) { toast(ex.message, { error: true }); }
  });

  // ------------------------------------------------------------------ data
  async function reload({ quiet = false } = {}) {
    try {
      const r = await API.load(a.id);
      S.items = r.items || []; S.scope = r.scope; S.canManage = !!r.can_manage; S.canDecide = !!r.can_decide; S.isAdmin = !!r.is_admin;
      S.canPublish = !!r.can_publish; S.visibility = r.visibility || 'own'; S.frozen = !!r.frozen;
      S.review = r.review || null; S.digest = r.digest || null; S.me = r.me || null;
      S.numbers = M.numberItems(S.items);
      S.loaded = true; S.failed = false;
      notice.hidden = !S.frozen;
      if (S.frozen) render(notice, html`<p>${raw(I.check)} <span>Published: feedback on this asset is closed. The comments stay as history.</span></p>`);
    } catch (ex) {
      if (quiet) throw ex;
      S.failed = true; S.loaded = false;
      render(notice, html`<p>${raw(I.chat)} <span>Comments can’t be loaded right now. The asset is fine to view; you can comment again in a moment.</span></p><button type="button" class="btn sm" data-rv-retry>Try again</button>`);
      notice.hidden = false;
      $('[data-rv-retry]', notice).addEventListener('click', () => { notice.hidden = true; reload(); });
    }
    drawStrip(); drawPanel(); drawMarkers(); drawToolbar();
  }

  // ------------------------------------------------------------------ keyboard shortcuts (anywhere on the page, not while typing)
  const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  function onKey(e) {
    if (!root.isConnected) { cleanup(); return; }
    if (e.key === 'Escape') {
      if (S.placing) { S.placing = null; hint(''); return; }
      if (!pop.hidden) { closePop(); return; }
      if (S.full) { setFull(false); return; }
      if (S.cross) { S.cross = null; drawMarkers(); }
      return;
    }
    if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    if (e.key === ' ' && root.contains(document.activeElement) && document.activeElement.matches('[data-canvas]')) { e.preventDefault(); if (!S.space) { S.space = true; panes.forEach((p) => p.canvas.classList.add('is-space')); } return; }
    const k = e.key.toLowerCase();
    const inView = root.getBoundingClientRect().bottom > 0 && root.getBoundingClientRect().top < innerHeight;
    if (!inView) return;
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
      const list = M.sortItems(M.filterItems(S.items, S.filter, S.person), 'position');
      if (!list.length) return;
      const i = list.findIndex((it) => it.id === S.open);
      const next = list[(i + (k === 'j' ? 1 : -1) + list.length) % list.length];
      openThread(next.id);
    }
  }
  function onKeyUp(e) { if (e.key === ' ' && S.space) { S.space = false; panes.forEach((p) => p.canvas.classList.remove('is-space')); } }
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', onKeyUp);
  const ro = new ResizeObserver(() => { if (!root.isConnected) { cleanup(); return; } layout(S.fit !== false); });
  const mqNarrow = matchMedia('(max-width: 999px)');
  const onMq = () => setPanel(!mqNarrow.matches);
  mqNarrow.addEventListener('change', onMq);
  function cleanup() {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('keyup', onKeyUp);
    mqNarrow.removeEventListener('change', onMq);
    document.documentElement.classList.remove('rv-noscroll');
    ro.disconnect();
  }
  document.addEventListener('click', (e) => {
    const m = $('[data-menu]', toolbar);
    if (m && !m.hidden && !e.target.closest('[data-menu],[data-more]')) toggleMenu(false);
  });

  // ------------------------------------------------------------------ start
  buildPanes();
  ro.observe(panesEl);
  root.classList.toggle('panel-open', S.panel);
  drawPanel();
  drawToolbar();
  reload().then(() => {
    // ?comment=<id> (emails, the dashboard): open that thread on the asset.
    const want = Number(new URLSearchParams(location.search).get('comment'));
    if (want && S.items.some((it) => it.id === want)) {
      const it = S.items.find((x) => x.id === want);
      if (!M.isOpen(it) && S.filter === 'open') { S.filter = 'all'; drawPanel(); }
      openThread(want);
      if (!reduced()) { S.pulse = want; drawMarkers(); setTimeout(() => { S.pulse = null; }, 4000); }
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
