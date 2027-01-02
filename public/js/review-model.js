// Asset review: the pure rules behind the viewer (js/review.js), kept free of the DOM so test/review-model.test.js can
// check them. README "Asset review". Coordinates are 0..1 of a page image; screen positions are pixels.

export const CLOSED = ['done', 'wont_do', 'later', 'rejected', 'already_fixed'];
export const STATUS = { new: 'Open', reviewing: 'Open', agreed: 'Agreed', planned: 'Planned', in_progress: 'In progress', done: 'Resolved', wont_do: 'Won’t change', later: 'Later',
  implementing: 'Being built', rejected: 'Closed', already_fixed: 'Already fixed' };
// What a comment is about. Stored as the feedback tool's types (design, content, question, praise, idea).
export const KINDS = [
  ['design', 'Design'], ['content', 'Wording'], ['question', 'Question'], ['idea', 'Idea'], ['praise', 'Praise'],
];
export const KIND_LABEL = { ...Object.fromEntries(KINDS), bug: 'Problem', other: 'Other' };
// The panel's segmented control (one row). "Mine" is in the Person filter; `questions` stays for links and tests.
export const FILTERS = [['open', 'Open'], ['assigned', 'For me'], ['waiting', 'Waiting'], ['resolved', 'Resolved'], ['all', 'All']];
export const GROUPS = [['page', 'Page'], ['person', 'Person'], ['status', 'Status']];
export const REVIEW_STATES = [['in_review', 'In review'], ['changes_requested', 'Changes requested'], ['approved', 'Approved']];
/** What Publish means (shown in the confirmation and as help; README "Asset review"). */
export const PUBLISH_MEANS = 'Publishing makes the approved version the official asset: everyone can see it and download it by the normal rules, and feedback on it closes (comments stay as read-only history).';
/** The comments Publish asks about: still open or in progress. Pure. */
export const stillOpen = (items) => items.filter((it) => isOpen(it));
export const isOpen = (it) => !CLOSED.includes(it.status);

/** Twelve avatar colours on the brand's palette, all readable with white initials (WCAG AA for 13 px bold). */
export const HUES = ['#1C300B', '#4F6B35', '#2E5E4E', '#6B4E16', '#7A3B2E', '#3D4F7A', '#5B3F6E', '#22566E', '#5E5A1E', '#80402B', '#35602A', '#4A4A4A'];
export const hueColor = (h) => HUES[((Number(h) || 0) % 12 + 12) % 12];

/** Does this thread belong on this version's view? Left on it, carried forward to it, or (no version) the current one. */
export function onVersion(it, versionId, currentId) {
  const a = it.anchor;
  if (!a) return false;
  const v = a.version || currentId;
  return v === versionId || (Array.isArray(it.carried) && it.carried.includes(versionId));
}
/** An open thread left on an older version and not carried to the current one: "From earlier versions". */
export const fromEarlier = (it, currentId) => !!it.anchor && isOpen(it) && !!it.anchor.version && it.anchor.version !== currentId && !(it.carried || []).includes(currentId);

/** The threads shown for a filter (and an optional person, by name). Pure. */
export function filterItems(items, filter = 'open', person = '') {
  return items.filter((it) => {
    if (person === '@me' ? !it.mine : person && it.author_name !== person) return false;
    if (filter === 'open') return isOpen(it);
    if (filter === 'mine') return it.mine;
    if (filter === 'assigned') return !!it.assigned_to_me && isOpen(it);
    if (filter === 'questions') return isOpen(it) && (it.awaiting_author || it.type === 'question');
    if (filter === 'waiting') return isOpen(it) && !!it.awaiting_author;
    if (filter === 'resolved') return !isOpen(it);
    return true;
  });
}

/**
 * By position (page, then top to bottom, left to right; general comments last), by number (page, then the comment's
 * number: oldest first, the panel's default) or newest first. Pure.
 */
export function sortItems(items, mode = 'position') {
  const list = [...items];
  if (mode === 'number') {
    const page = (it) => (it.anchor ? it.anchor.page || 1 : 9999);
    return list.sort((a, b) => page(a) - page(b) || String(a.created_at).localeCompare(String(b.created_at)) || a.id - b.id);
  }
  if (mode === 'newest') return list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || b.id - a.id);
  const key = (it) => (it.anchor ? [it.anchor.page || 1, Math.round(it.anchor.y * 20), it.anchor.x] : [9999, 0, 0]);
  return list.sort((a, b) => { const ka = key(a); const kb = key(b); return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2] || a.id - b.id; });
}

/** Stable thread numbers (#1, #2…): oldest first, as people left them. Pure. */
export function numberItems(items) {
  const ids = [...items].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || a.id - b.id).map((it) => it.id);
  return new Map(ids.map((id, i) => [id, i + 1]));
}

/**
 * The panel's groups for the version being viewed: one per page, "From earlier versions", "General (no exact spot)".
 * Pure. Returns [{ key, title, items }] without empty groups.
 */
export function groupItems(items, versionId, currentId, pageLabels = []) {
  const pages = new Map();
  const earlier = []; const general = []; const other = [];
  for (const it of items) {
    if (!it.anchor) general.push(it);
    else if (onVersion(it, versionId, currentId)) {
      const p = it.anchor.page || 1;
      if (!pages.has(p)) pages.set(p, []);
      pages.get(p).push(it);
    } else if (versionId === currentId && fromEarlier(it, currentId)) earlier.push(it);
    else other.push(it);
  }
  const out = [...pages.keys()].sort((a, b) => a - b).map((p) => ({ key: `p${p}`, page: p, title: pageLabels[p - 1] || `Page ${p}`, items: pages.get(p) }));
  if (earlier.length) out.push({ key: 'earlier', title: 'From earlier versions', items: earlier });
  if (other.length) out.push({ key: 'other', title: 'Other versions', items: other });
  if (general.length) out.push({ key: 'general', title: 'General (no exact spot)', items: general });
  return out;
}

/** Distance between two spots on a page, in page widths (aspect-corrected: ar = width / height). Pure. */
export function spotDistance(a, b, ar = 1) {
  const dx = a.x - b.x;
  const dy = (a.y - b.y) / (ar || 1);
  return Math.hypot(dx, dy);
}
/** Open threads near a spot on this page and version (default: within 6% of the page width), nearest first. Pure. */
export function nearby(items, spot, { page = 1, versionId, currentId, ar = 1, radius = 0.06 } = {}) {
  return items
    .filter((it) => it.anchor && isOpen(it) && (it.anchor.page || 1) === page && onVersion(it, versionId, currentId))
    .map((it) => ({ it, d: spotDistance(it.anchor, spot, ar) }))
    .filter((x) => x.d <= radius)
    .sort((a, b) => a.d - b.d)
    .map((x) => x.it);
}

/**
 * Merge markers closer than `px` on screen into stacks (single linkage, in reading order). points: [{ id, sx, sy }].
 * Returns [{ ids, sx, sy }] where sx/sy is the first marker's position. Pure.
 */
export function clusterMarkers(points, px = 30) {
  const sorted = [...points].sort((a, b) => a.sy - b.sy || a.sx - b.sx);
  const out = [];
  for (const p of sorted) {
    // Near ANY marker already in a group (so a chain of close markers is one stack, never overlapping bubbles).
    const hits = out.filter((g) => g.pts.some((q) => Math.hypot(q.sx - p.sx, q.sy - p.sy) < px));
    if (!hits.length) { out.push({ ids: [p.id], sx: p.sx, sy: p.sy, pts: [p] }); continue; }
    const [first, ...rest] = hits;
    first.ids.push(p.id); first.pts.push(p);
    for (const g of rest) { first.ids.push(...g.ids); first.pts.push(...g.pts); out.splice(out.indexOf(g), 1); }
  }
  return out.map(({ ids, sx, sy }) => ({ ids, sx, sy }));
}

/** Fit a w × h image in a box with padding: { s, tx, ty }. Pure. */
export function fitView(cw, ch, iw, ih, pad = 24) {
  const s = Math.max(0.01, Math.min((cw - pad * 2) / iw, (ch - pad * 2) / ih));
  return { s, tx: (cw - iw * s) / 2, ty: (ch - ih * s) / 2 };
}
/** Zoom by `factor` around the screen point (cx, cy), within [min, max] times the fit scale. Pure. */
export function zoomAt(view, factor, cx, cy, fitS, { min = 0.5, max = 8 } = {}) {
  const s = Math.min(fitS * max, Math.max(fitS * min, view.s * factor));
  const k = s / view.s;
  return { s, tx: cx - (cx - view.tx) * k, ty: cy - (cy - view.ty) * k };
}
/** Keep at least `keep` px of the image inside the canvas while panning. Pure. */
export function clampPan(view, cw, ch, iw, ih, keep = 80) {
  const w = iw * view.s; const h = ih * view.s;
  return { ...view, tx: Math.min(cw - keep, Math.max(keep - w, view.tx)), ty: Math.min(ch - keep, Math.max(keep - h, view.ty)) };
}

/** Fewer points for a freehand highlight (Ramer–Douglas–Peucker), at most `max`. points: [[x, y]] in 0..1. Pure. */
export function simplify(points, eps = 0.004, max = 80) {
  if (points.length <= 2) return points.map((p) => [round4(p[0]), round4(p[1])]);
  const rdp = (pts, e) => {
    if (pts.length <= 2) return pts;
    const [a, b] = [pts[0], pts[pts.length - 1]];
    let idx = 0; let dmax = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = segDist(pts[i], a, b);
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax <= e) return [a, b];
    return [...rdp(pts.slice(0, idx + 1), e).slice(0, -1), ...rdp(pts.slice(idx), e)];
  };
  let e = eps; let out = rdp(points, e);
  while (out.length > max) { e *= 1.6; out = rdp(points, e); }
  return out.map((p) => [round4(p[0]), round4(p[1])]);
}
const round4 = (n) => Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000;
function segDist(p, a, b) {
  const dx = b[0] - a[0]; const dy = b[1] - a[1];
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** The anchor for a gesture on a page: a point, an area, an arrow or a highlight. Pure. */
export function anchorFor(g, { asset, page, version, ar, label }) {
  const base = { surface: asset, page, version, ar: Math.round(ar * 1000) / 1000, label };
  const r = (n) => round4(n);
  if (g.kind === 'area') {
    const x = Math.min(g.x0, g.x1); const y = Math.min(g.y0, g.y1);
    return { ...base, x: r(x), y: r(y), w: r(Math.abs(g.x1 - g.x0)), h: r(Math.abs(g.y1 - g.y0)) };
  }
  if (g.kind === 'arrow') return { ...base, x: r(g.x1), y: r(g.y1), shape: 'arrow', x2: r(g.x0), y2: r(g.y0) };
  if (g.kind === 'pen') { const pts = simplify(g.points); return { ...base, x: pts[0][0], y: pts[0][1], shape: 'pen', points: pts }; }
  return { ...base, x: r(g.x), y: r(g.y) };
}
/** Where a thread's marker sits: the point, or an area's top-left corner. Pure. */
export const markerSpot = (a) => ({ x: a.x, y: a.y });

/** "Comment 3 by Val V., page 1, open: “The headline sits…”". Pure. */
export function markerLabel(it, n) {
  const first = String(it.message || '').replace(/\s+/g, ' ').trim();
  const short = first.length > 60 ? `${first.slice(0, 59)}…` : first;
  const state = isOpen(it) ? (it.assigned_to_me ? 'assigned to you' : it.awaiting_author && it.mine ? 'question for you' : it.status === 'in_progress' ? 'in progress' : 'open') : (STATUS[it.status] || it.status).toLowerCase();
  const r = it.reactions || {};
  const agree = r.agree ? `, ${r.agree} agree` : '';
  return `Comment ${n} by ${it.author_name || 'a colleague'}${it.anchor ? `, page ${it.anchor.page || 1}` : ''}, ${state}${agree}: “${short}”`;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", "4 Dec". Pure. */
export function ago(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} day${Math.round(s / 86400) === 1 ? '' : 's'} ago`;
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** The people in these threads (authors), for the People filter: [{ name, n }] most first. Pure. */
export function peopleIn(items) {
  const m = new Map();
  for (const it of items) if (it.author_name) m.set(it.author_name, (m.get(it.author_name) || 0) + 1);
  return [...m.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}

/** Keyboard shortcuts (the "?" sheet lists these). */
/** The tool a key chooses, or null. Pure. */
export const TOOL_KEYS = { c: 'comment', a: 'area', l: 'arrow', p: 'pen', h: 'hand' };

// ------------------------------------------------------------------ scale: rounds, search, filters, groups, zoom (v4)

/** The one status vocabulary: open | in_progress | done | wont_do | … Pure. */
export const stateOf = (it) => (isOpen(it) ? (it.status === 'in_progress' ? 'in_progress' : 'open') : it.status === 'already_fixed' ? 'done' : it.status);
export const STATE_LABEL = { open: 'Open', in_progress: 'In progress', done: 'Resolved', wont_do: 'Won’t change' };

/** Does a comment belong to a round? (its version, a version it was carried to; no version: the current round). Pure. */
export function inRound(it, round, isCurrent) {
  const v = it.anchor && it.anchor.version;
  if (!v) return !!isCurrent;
  return v === round.version || (Array.isArray(it.carried) && it.carried.includes(round.version));
}

/** Search a comment: its text, author, assignee (case-insensitive, every word must match). Pure. */
export function matches(it, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [it.message, it.author_name, it.assignee_person && it.assignee_person.name, KIND_LABEL[it.type]].filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/**
 * Every panel filter at once. Pure. f: { seg, q, person, page, type, round } where round is 'all', 'here' (the round
 * of the version being viewed, plus open comments from earlier versions and general ones) or a round number.
 * ctx: { rounds, viewRound } (viewRound: the round of the version on screen).
 */
export function applyFilters(items, f, ctx = {}) {
  const rounds = ctx.rounds || [];
  const cur = rounds.find((r) => r.current);
  return filterItems(items, f.seg || 'open', f.person || '').filter((it) => {
    if (f.page && (!it.anchor || String(it.anchor.page || 1) !== String(f.page))) return false;
    if (f.type && it.type !== f.type) return false;
    if (!matches(it, f.q)) return false;
    if (f.round && f.round !== 'all' && rounds.length) {
      if (f.round === 'here') {
        const r = ctx.viewRound || cur;
        if (r && !(inRound(it, r, r === cur) || (r === cur && it.anchor && isOpen(it)))) return false;
      } else {
        const r = rounds.find((x) => String(x.number) === String(f.round));
        if (r && !inRound(it, r, r === cur)) return false;
      }
    }
    return true;
  });
}

/** Group a list by page (see groupItems), person or status. Pure. Returns [{ key, title, items }]. */
export function groupBy(list, mode, ctx = {}) {
  if (mode === 'person') {
    const m = new Map();
    for (const it of list) { const k = it.author_name || 'A colleague'; if (!m.has(k)) m.set(k, []); m.get(k).push(it); }
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([k, items]) => ({ key: `person:${k}`, title: k, items }));
  }
  if (mode === 'status') {
    const order = ['open', 'in_progress', 'done', 'wont_do'];
    const m = new Map();
    for (const it of list) { const k = stateOf(it); if (!m.has(k)) m.set(k, []); m.get(k).push(it); }
    return [...m.entries()].sort((a, b) => (order.indexOf(a[0]) + 99) % 99 - (order.indexOf(b[0]) + 99) % 99).map(([k, items]) => ({ key: `status:${k}`, title: STATE_LABEL[k] || STATUS[k] || k, items }));
  }
  return groupItems(list, ctx.versionId, ctx.currentId, ctx.pageLabels || []);
}

/** Zoom levels besides the two fits (true scale: 1 = one image pixel per screen pixel). */
export const ZOOM_LEVELS = [0.5, 1, 2, 4];
/** The next zoom level up (+1) or down (-1) from scale s, among the fixed levels and the fits. Pure. */
export function nextZoom(s, dir, fits = []) {
  const all = [...new Set([...ZOOM_LEVELS, ...fits.filter((x) => x > 0)].map((x) => Math.round(x * 10000) / 10000))].sort((a, b) => a - b);
  if (dir > 0) return all.find((x) => x > s * 1.01) ?? all[all.length - 1];
  return [...all].reverse().find((x) => x < s * 0.99) ?? all[0];
}
/** The mark's line width on screen: about 2 px at 100 %, scaled with zoom, never thinner than 1.25 px. Pure. */
export const strokeFor = (s, base = 2) => Math.max(1.25, Math.min(base * 4, base * s));

export const SHORTCUTS = [
  ['C', 'Comment: click a spot on the asset'], ['A', 'Area: drag to mark an area'], ['L', 'Arrow: drag from the start to what it points at'],
  ['P', 'Highlight: draw freehand'], ['H', 'Pan (or hold Space and drag)'], ['+ / −', 'Zoom in / out'], ['0', 'Fit to screen'],
  ['[ / ]', 'Previous / next page'], ['M', 'Show or hide markup'], ['J / K', 'Next / previous comment'], ['R', 'Resolve the open comment'],
  ['A (with a comment open)', 'Assign it'], ['Arrows, Enter', 'Move the cross on the asset, comment there'], ['Ctrl/⌘ + Enter', 'Post or send'],
  ['F', 'Full screen'], ['Esc', 'Cancel, back or close'], ['?', 'This list'],
];

// The running conversation about an asset (owner, 23 Dec 2026: "a tab for a running conversation where people can leave
// comments without having to comment on the asset specifically"): one feedback item per asset with no spot, titled
// "Conversation" (topic "conversation"); each message after the first is a reply in it. Kept out of the comments list.
export const CONVERSATION_TITLE = 'Conversation';
export const isConversation = (it) => !!it && !it.anchor && it.title === CONVERSATION_TITLE;
/** The conversation's messages in order: each root item's own message, then its replies (internal notes left out). */
export function conversationMessages(roots, threads) {
  const out = [];
  for (const r of [...roots].sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)) || x.id - y.id)) {
    out.push({ id: `i${r.id}`, root: r.id, author: r.author, author_name: r.author_name, mine: !!r.mine, created_at: r.created_at, body: r.message });
    const t = threads.get(r.id);
    for (const c of (t && t.comments) || []) if (!c.internal) out.push({ id: `c${c.id || `${r.id}-${c.created_at}`}`, root: r.id, author: c.author, author_name: c.author_name, mine: !!c.mine, created_at: c.created_at, body: c.body });
  }
  return out.sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
}
