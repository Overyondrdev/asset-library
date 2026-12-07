// Shared browser helpers for the Asset Library: escaping templates, the API client, app state, constants
// (asset types, backgrounds, download presets), toasts, dialogs and asset tiles. Plain ES modules, no framework.
import { ALL, assetPath, inVertical, VERTICALS } from './verticals.js';

// ---------- escaping templates ----------
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s));
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
function val(v) {
  if (v == null || v === false) return '';
  if (Array.isArray(v)) return v.map(val).join('');
  if (v instanceof Raw) return v.s;
  return esc(v);
}
/** Tagged template: every interpolated value is escaped unless it is itself html`` / raw(). */
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s + (i < vals.length ? val(vals[i]) : ''); });
  return new Raw(out);
}
export function render(el, content) {
  el.innerHTML = String(content);
  applyStyles(el);
  return el;
}
/** CSP-friendly dynamic styles: data-bg / data-w / data-h / data-ff / data-fw / data-fs set through the CSSOM. */
export function applyStyles(root) {
  root.querySelectorAll('[data-bg],[data-w],[data-h],[data-ff],[data-fw],[data-fs],[data-fst],[data-l],[data-t]').forEach((el) => {
    const d = el.dataset;
    if (d.bg) el.style.background = d.bg;
    if (d.w) el.style.width = d.w;
    if (d.h) el.style.height = d.h;
    if (d.ff) el.style.fontFamily = d.ff;
    if (d.fw) el.style.fontWeight = d.fw;
    if (d.fs) el.style.fontSize = d.fs;
    if (d.fst) el.style.fontStyle = d.fst;
    if (d.l) el.style.left = d.l;
    if (d.t) el.style.top = d.t;
  });
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- formatting ----------
export function fmtBytes(n) {
  if (n == null || Number.isNaN(n)) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10485760 ? 1 : 0)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
}
export function fmtDate(iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', opts);
}
export function fmtAgo(iso) {
  if (!iso) return 'never';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} days ago`;
  return fmtDate(iso);
}
export const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
export const plural = (n, one, many = `${one}s`) => `${fmtNum(n)} ${n === 1 ? one : many}`;
export function initials(email, name) {
  const s = (name || email.split('@')[0]).replace(/[._-]+/g, ' ').trim();
  const p = s.split(/\s+/);
  return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}
export const today = () => new Date().toISOString().slice(0, 10);

// ---------- local development: act as someone else (localhost only) ----------
export const IS_LOCAL = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
export function devAs() {
  if (!IS_LOCAL) return '';
  try { return localStorage.getItem('devAs') || ''; } catch { return ''; }
}

// ---------- API ----------
export class ApiError extends Error {
  constructor(status, message, data) { super(message); this.status = status; this.data = data || {}; }
}
export async function api(path, { method = 'GET', body, raw: rawBody, headers = {}, signal } = {}) {
  const h = { ...headers };
  if (method !== 'GET' && method !== 'HEAD') h['x-yondr-assets'] = '1';
  if (body !== undefined) h['content-type'] = 'application/json';
  const as = devAs();
  if (as) h['x-dev-email'] = as;
  let res;
  // Reads are retried twice on a network error or a 5xx, so a brief hiccup doesn't show an error page.
  const tries = method === 'GET' || method === 'HEAD' ? 3 : 1;
  for (let i = 1; ; i++) {
    try {
      res = await fetch(`/api/${path}`, { method, headers: h, body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin', signal });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      if (i < tries) { await new Promise((r) => setTimeout(r, 400 * i)); continue; }
      throw new ApiError(0, 'Can\'t reach the Asset Library. Check your connection and try again.');
    }
    if (res.status >= 500 && i < tries) { await new Promise((r) => setTimeout(r, 400 * i)); continue; }
    break;
  }
  if (res.status === 401) { location.href = `https://auth.overyondrdev.com/login?return=${encodeURIComponent(location.href)}`; throw new ApiError(401, 'Please sign in.'); }
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json().catch(() => ({})) : null;
  if (!res.ok) throw new ApiError(res.status, (data && data.error) || `Something went wrong (${res.status}).`, data);
  return data;
}

// Functions the app shell provides to other modules (go, route, request, refreshHeader, usageBanner).
export const hooks = {};

// ---------- state ----------
export const state = { me: null, catalog: null, collections: [], mine: null, loading: null, vertical: readVertical() };
/** The signed-in person's own collections (personal; GET /api/my/collections). */
export async function loadMine(force = false) {
  if (state.mine && !force) return state.mine;
  state.mine = (await api('my/collections')).collections;
  return state.mine;
}
export async function loadMe() {
  state.me = await api('me');
  return state.me;
}
export async function loadCatalog(force = false) {
  if (state.catalog && !force) return state.catalog;
  if (state.loading && !force) return state.loading;
  state.loading = api('catalog').then((d) => {
    state.catalog = d.assets; state.collections = d.collections; state.loading = null;
    return d.assets;
  });
  return state.loading;
}
export function invalidate() { state.catalog = null; }

// ---------- the vertical people browse (Education, Entertainment, Commercial, or 'all') ----------
// Remembered in this browser (localStorage) and carried in the address (?v=education) so links keep it. '' = not
// chosen yet: the home page then asks.
function readVertical() {
  try { const v = localStorage.getItem('vertical') || ''; return v === ALL || VERTICALS[v] ? v : ''; } catch { return ''; }
}
export function setVertical(v) {
  if (v !== ALL && !VERTICALS[v]) return;
  state.vertical = v;
  try { localStorage.setItem('vertical', v); } catch { /* private mode: the address still carries it */ }
}
/** The catalogue as the person browses it: their vertical plus everything universal. */
export const inView = (assets) => assets.filter((a) => inVertical(a, state.vertical));
export const role = () => (state.me ? state.me.role : 'viewer');
const RANK = { viewer: 0, contributor: 1, admin: 2, owner: 3 };
export const can = (r) => RANK[role()] >= RANK[r];
export const ROLE_LABEL = { viewer: 'Viewer', contributor: 'Contributor', admin: 'Brand admin', owner: 'Owner' };

// ---------- constants ----------
// Asset types. `live` types have a category page today; the others are shown as "Coming soon" (the data model
// already takes any type).
export const TYPES = {
  logo: { label: 'Logos', one: 'Logo', path: 'logos', live: true, blurb: 'The Yondr wordmark in every approved colour, with the backgrounds each one suits.' },
  font: { label: 'Typography', one: 'Font', path: 'typography', live: true, blurb: 'Fraunces and Inter Tight: try them, see how we use them, download them.' },
  photo: { label: 'Photography', one: 'Photo', path: 'photography', live: true, blurb: 'Approved photos of schools, events, venues and products.' },
  icon: { label: 'Icons & graphics', one: 'Icon', path: 'icons', live: false, blurb: 'Icons, illustrations and graphic devices.' },
  template: { label: 'Templates', one: 'Template', path: 'templates', live: false, blurb: 'Slides, documents and social templates.' },
  video: { label: 'Video', one: 'Video', path: 'video', live: false, blurb: 'Brand films, b-roll and animations.' },
  product: { label: 'Product shots', one: 'Product shot', path: 'product-shots', live: false, blurb: 'Studio shots of Yondr pouches and products.' },
  document: { label: 'Documents', one: 'Document', path: 'documents', live: false, blurb: 'Guidelines, fact sheets and one-pagers.' },
  deck: { label: 'Decks', one: 'Deck', path: 'decks', live: false, blurb: 'Presentations: PowerPoint, Keynote and PDF decks.' },
  flyer: { label: 'Flyers', one: 'Flyer', path: 'flyers', live: false, blurb: 'Flyers and one-pagers, ready to print or send.' },
  social: { label: 'Social', one: 'Social post', path: 'social', live: false, blurb: 'Posts, stories and banners for social media.' },
  colour: { label: 'Colours', one: 'Colour', path: 'colours', live: true, blurb: 'The Yondr brand colours with their codes.' },
};
export const typeByPath = (p) => Object.entries(TYPES).find(([, t]) => t.path === p);
export const typeLabel = (t) => (TYPES[t] ? TYPES[t].one : t ? t[0].toUpperCase() + t.slice(1) : 'Asset');

// Backgrounds people can preview on, and the ones an asset can be "best on".
export const BACKGROUNDS = {
  paper: { label: 'Paper', hex: '#FAFBF7', dark: false },
  white: { label: 'White', hex: '#FFFFFF', dark: false },
  'off-white': { label: 'Off-White', hex: '#F4F9D1', dark: false },
  lichen: { label: 'Lichen', hex: '#DAFF6B', dark: false },
  'dark-green': { label: 'Dark Green', hex: '#1C300B', dark: true },
  'off-black': { label: 'Off-Black', hex: '#1E1E1E', dark: true },
  black: { label: 'Black', hex: '#000000', dark: true },
  'photo-light': { label: 'Light photos', hex: '#D9D3C7', dark: false },
  'photo-dark': { label: 'Dark photos', hex: '#3B3A35', dark: true },
};
// The preview stage's toggle (owner's list) plus the checkerboard for transparency.
export const STAGE_BGS = ['paper', 'dark-green', 'off-white', 'black', 'white', 'lichen', 'checker'];
export const DOWNLOAD_BGS = ['transparent', 'white', 'paper', 'off-white', 'lichen', 'dark-green', 'off-black', 'black'];

export function bgClass(a) {
  const b = (a.best_on || [])[0];
  if (!(a.type === 'logo' || a.is_vector) || !b || !BACKGROUNDS[b]) return 'bg-mist';
  return b === 'photo-dark' ? 'bg-off-black' : b === 'photo-light' ? 'bg-white' : `bg-${b}`;
}

// One-click download presets. Photos are made by Cloudflare Images on the server; vector logos in the browser.
export const PRESETS = [
  { id: 'web', label: 'Web', sub: '1600 px wide', w: 1600, h: null, photo: { fmt: 'webp' }, vector: { fmt: 'png', w: 1200, sub: '1200 px wide, transparent' } },
  { id: 'social', label: 'Social square', sub: '1080 × 1080', w: 1080, h: 1080, photo: { fmt: 'jpeg', fit: 'cover' }, vector: { fmt: 'png', fit: 'pad', pad: 18 } },
  { id: 'story', label: 'Story', sub: '1080 × 1920', w: 1080, h: 1920, photo: { fmt: 'jpeg', fit: 'cover' }, vector: { fmt: 'png', fit: 'pad', pad: 22 } },
  { id: 'linkedin', label: 'LinkedIn', sub: '1200 × 627', w: 1200, h: 627, photo: { fmt: 'jpeg', fit: 'cover' }, vector: { fmt: 'png', fit: 'pad', pad: 22 } },
  { id: 'slide', label: 'Slide', sub: '1920 × 1080', w: 1920, h: 1080, photo: { fmt: 'jpeg', fit: 'cover' }, vector: { fmt: 'png', fit: 'pad', pad: 25 } },
  { id: 'email', label: 'Email header', sub: '600 px wide', w: 600, h: null, photo: { fmt: 'jpeg' }, vector: { fmt: 'png' } },
  { id: 'custom', label: 'Custom size', sub: 'Your width and height' },
  { id: 'original', label: 'Print / original', sub: 'Full resolution, original file' },
];
export const MAX_SIDE = 8000;

// ---------- toasts ----------
export function toast(msg, { error = false, action, onAction, ms = 5000 } = {}) {
  const box = $('[data-toasts]');
  const t = document.createElement('div');
  t.className = `toast${error ? ' err' : ''}`;
  t.setAttribute('role', error ? 'alert' : 'status');
  render(t, html`<span>${msg}</span>${action ? html`<button type="button">${action}</button>` : ''}`);
  if (action) t.querySelector('button').addEventListener('click', () => { onAction && onAction(); t.remove(); });
  box.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
export function showError(e) {
  console.error(e);
  toast(e && e.message ? e.message : 'Something went wrong.', { error: true, ms: 8000 });
}

// ---------- dialogs ----------
/** Open a <dialog> with this content; returns { dlg, close }. The dialog removes itself on close. */
export function openDialog(content, { wide = false, label = 'Dialog', labelledBy = null, className = '' } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = [wide ? 'wide' : '', className].filter(Boolean).join(' ');
  if (labelledBy) dlg.setAttribute('aria-labelledby', labelledBy); else dlg.setAttribute('aria-label', label);
  render(dlg, content);
  document.body.appendChild(dlg);
  const prev = document.activeElement;
  dlg.addEventListener('close', () => { dlg.remove(); if (prev && prev.focus) prev.focus(); });
  dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dlg.close()));
  // Keep Tab inside the dialog (showModal makes the page inert; this also stops focus leaving to the browser's chrome).
  dlg.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = [...dlg.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]')].filter((x) => x.offsetParent !== null || x === document.activeElement);
    if (!f.length) return;
    const first = f[0]; const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  dlg.showModal();
  const first = dlg.querySelector('[autofocus], input:not([type=hidden]), textarea, select, button:not([data-close])');
  if (first) first.focus();
  return { dlg, close: () => dlg.close() };
}
export const closeX = html`<button type="button" class="icon-btn" data-close aria-label="Close"><svg class="i" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
export function confirmDialog(title, text, { ok = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    const { dlg } = openDialog(html`<div class="dlg"><div class="dlg-head"><h2>${title}</h2>${closeX}</div><p>${text}</p>
      <div class="dlg-foot"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-ok>${ok}</button></div></div>`, { label: title });
    let answered = false;
    dlg.querySelector('[data-ok]').addEventListener('click', () => { answered = true; dlg.close(); resolve(true); });
    dlg.addEventListener('close', () => { if (!answered) resolve(false); });
  });
}

// ---------- icons ----------
export const ICON = {
  search: html`<svg class="i" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
  download: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14"/></svg>`,
  check: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg>`,
  x: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
  lock: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`,
  unlock: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/></svg>`,
  grid: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>`,
  list: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>`,
  filter: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>`,
  upload: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 20V9m0 0-4 4m4-4 4 4M5 4h14"/></svg>`,
  copy: html`<svg class="i" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/></svg>`,
  warn: html`<svg class="i" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>`,
  info: html`<svg class="i" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></svg>`,
  ext: html`<svg class="i" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>`,
  plus: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  link: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/></svg>`,
  more: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/></svg>`,
  bookmark: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1Z"/></svg>`,
  book: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 5a2 2 0 0 1 2-2h12v16H7a2 2 0 0 0-2 2V5Z"/><path d="M5 19a2 2 0 0 1 2-2h12"/></svg>`,
  settings: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M5.6 18.4l2.1-2.1m8.6-8.6 2.1-2.1"/></svg>`,
  chat: html`<svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 5h16v11H9l-5 4V5Z"/></svg>`,
  chevron: html`<svg class="i" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`,
};

// ---------- tiles ----------
export const thumbUrl = (a) => `/files/a/${a.id}/thumb?v=${a.v || ''}`;
export const STATUS_LABEL = { draft: 'Draft', review: 'In review', published: 'Published', archived: 'Archived' };
export function badges(a, { showStatus = false } = {}) {
  return html`${a.expired ? html`<span class="pill danger">Rights expired</span>` : ''}
    ${showStatus || a.status !== 'published' ? html`<span class="pill ${a.status === 'published' ? 'ok' : a.status === 'review' ? 'lichen' : a.status === 'archived' ? 'danger' : 'warn'}">${STATUS_LABEL[a.status] || a.status}</span>` : ''}
    ${a.needs_preview ? html`<span class="pill warn">Needs preview</span>` : ''}`;
}
export function fmtLabel(type) {
  if (!type) return '';
  const m = { 'image/svg+xml': 'SVG', 'image/jpeg': 'JPG', 'image/png': 'PNG', 'image/tiff': 'TIFF', 'image/webp': 'WebP', 'image/heic': 'HEIC', 'application/pdf': 'PDF', 'application/zip': 'ZIP', 'application/postscript': 'EPS', 'image/gif': 'GIF', 'video/mp4': 'MP4' };
  return m[type] || (type.split('/')[1] || type).toUpperCase().slice(0, 6);
}
/** Flyers and documents (pages people read): shown whole, never cropped. */
export const isDocument = (a) => !!a && (a.type === 'flyer' || a.type === 'document');
export function thumbHtml(a, { eager = false } = {}) {
  if (a.type === 'font') {
    const fam = (a.title || '').replace(/[^\w\s-]/g, '');
    return html`<div class="thumb bg-off-white"><span class="font-spec" data-ff="'${fam}', var(--text)" aria-hidden="true">Aa</span></div>`;
  }
  if (!a.has_thumb) return html`<div class="thumb"><span class="placeholder">${a.needs_preview ? 'Preview coming: needs a web version' : 'No preview'}</span></div>`;
  // Flyers and documents: the whole page, uncropped, on a neutral background (handbook 13: art scaled to fit).
  if (isDocument(a)) return html`<div class="thumb doc"><img src="${thumbUrl(a)}" alt="" loading="${eager ? 'eager' : 'lazy'}" decoding="async" width="${a.width || 300}" height="${a.height || 400}" /></div>`;
  const contain = a.is_vector || a.type === 'logo' || a.type === 'icon';
  return html`<div class="thumb ${contain ? `contain ${bgClass(a)}` : ''}"><img src="${thumbUrl(a)}" alt="" loading="${eager ? 'eager' : 'lazy'}" decoding="async" width="400" height="300" /></div>`;
}
export function subline(a) {
  const bits = [typeLabel(a.type)];
  if (a.variant) bits.push(a.variant);
  else if (a.format) bits.push(fmtLabel(a.format));
  if (a.width && a.height && !a.is_vector && a.type !== 'font') bits.push(`${a.width}×${a.height}`);
  return bits.join(' · ');
}
export function tile(a, { selectable = false, selected = false, showStatus = false } = {}) {
  return html`<li class="cell"><a class="tile${selected ? ' selected' : ''}" href="${assetPath(a)}" data-link data-id="${a.id}">
    <span class="badges">${badges(a, { showStatus })}</span>
    ${thumbHtml(a)}
    <span class="meta"><span class="t">${a.title}</span><span class="s">${subline(a)}</span>${a.description ? html`<span class="d">${a.description}</span>` : ''}</span>
  </a><button type="button" class="tile-more" data-overlay data-tilemenu="${a.id}" data-path="${assetPath(a)}" data-title="${a.title}${a.variant ? ` (${a.variant})` : ''}" aria-haspopup="true" aria-expanded="false" aria-label="More for ${a.title}${a.variant ? ` (${a.variant})` : ''}" title="Copy link, add to my collection">${ICON.more}</button>${selectable ? html`<label class="sel"><span class="sr">Select ${a.title}</span><input type="checkbox" data-select="${a.id}" ${selected ? 'checked' : ''} /></label>` : ''}</li>`;
}
export function grid(assets, opts = {}) {
  if (!assets.length) return '';
  return html`<ul class="${opts.view === 'list' ? 'list' : `grid${opts.compact ? ' compact' : ''}`}" data-grid aria-label="${opts.label || 'Assets'}">${assets.map((a) => tile(a, opts))}</ul>`;
}

/** Arrow-key navigation between tiles in a grid (roving focus over the tile links). */
export function keyboardGrid(root) {
  root.addEventListener('keydown', (e) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const g = e.target.closest('[data-grid]');
    if (!g || !e.target.matches('a.tile')) return;
    const links = $$('a.tile', g);
    const i = links.indexOf(e.target);
    if (i < 0) return;
    let j = i;
    const top0 = links[0].getBoundingClientRect().top;
    const cols = Math.max(1, links.filter((l) => Math.abs(l.getBoundingClientRect().top - top0) < 4).length);
    if (e.key === 'ArrowRight') j = i + 1;
    if (e.key === 'ArrowLeft') j = i - 1;
    if (e.key === 'ArrowDown') j = i + cols;
    if (e.key === 'ArrowUp') j = i - cols;
    if (e.key === 'Home') j = 0;
    if (e.key === 'End') j = links.length - 1;
    if (j >= 0 && j < links.length && j !== i) { e.preventDefault(); links[j].focus(); }
  });
}

// ---------- search ----------
const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
const stem = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
export function searchText(a) {
  const cols = (a.collections || []).map((id) => (state.collections.find((c) => c.id === id) || {}).name || '');
  return {
    title: norm(`${a.title} ${a.variant || ''}`),
    tags: norm((a.tags || []).join(' ')),
    rest: norm([a.description, a.color_names, (a.colors || []).map((c) => `${c.name} ${c.hex}`).join(' '), cols.join(' '), typeLabel(a.type), TYPES[a.type] ? TYPES[a.type].label : '', a.family, fmtLabel(a.format), a.folder_path].join(' ')),
  };
}
/** Assets matching every word of q (prefix match, plurals folded), best first. */
export function search(assets, q) {
  const words = norm(q).split(/[^a-z0-9#]+/).filter(Boolean).map(stem);
  if (!words.length) return assets.slice();
  const out = [];
  for (const a of assets) {
    const t = searchText(a);
    let score = 0; let ok = true;
    for (const w of words) {
      const re = new RegExp(`(^|[^a-z0-9])${w.replace(/[^a-z0-9#]/g, '')}`);
      const s = (re.test(t.title) ? 6 : 0) + (re.test(t.tags) ? 3 : 0) + (re.test(t.rest) ? 1 : 0);
      if (!s) { ok = false; break; }
      score += s;
    }
    if (ok) out.push([score + Math.min(3, (a.downloads || 0) / 50), a]);
  }
  return out.sort((x, y) => y[0] - x[0]).map((x) => x[1]);
}
const logged = new Set();
/** Record a search (words + result count only) once per session, so Insights can show gaps. */
export function logSearchNow(q, n) {
  const k = `${norm(q).trim()}|${n}`;
  if (norm(q).trim().length < 2 || logged.has(k)) return;
  logged.add(k);
  api('searches', { method: 'POST', body: { q, results: n } }).catch(() => {});
}
// While typing: only once the person pauses.
export const logSearch = debounce(logSearchNow, 1200);

// ---------- downloads ----------
export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export function startDownload(href) {
  const a = document.createElement('a');
  a.href = href; a.rel = 'noopener'; a.download = '';
  document.body.appendChild(a); a.click(); a.remove();
}
/** The full, shareable link to an asset (https://assets.overyondrdev.com/a/<id>/<slug>). */
export const shareUrl = (pathOrAsset) => location.origin + (typeof pathOrAsset === 'string' ? pathOrAsset : assetPath(pathOrAsset));

// ---------- feedback widget: which asset the person is looking at ----------
// feedback.overyondrdev.com/widget.js (README "Feedback"): setAsset(id, label) makes feedback from this screen about
// that asset; null clears it. The widget loads with `defer`, so a call made before it is ready is applied when it is.
let feedbackTarget = null; let feedbackWaiting = false;
export function feedbackAsset(id, label) {
  feedbackTarget = id ? { id: String(id), label: String(label || id) } : null;
  const apply = () => {
    const fb = window.YondrFeedback;
    if (!fb || typeof fb.setAsset !== 'function') return false;
    try { fb.setAsset(feedbackTarget ? feedbackTarget.id : null, feedbackTarget ? feedbackTarget.label : null); } catch { /* the widget is optional */ }
    return true;
  };
  if (!apply() && !feedbackWaiting) {
    feedbackWaiting = true;
    window.addEventListener('yondrfeedback:ready', () => { feedbackWaiting = false; apply(); }, { once: true });
  }
}

// ---------- comments pinned to the asset (js/annotate.js; drawn by the feedback widget) ----------
/** Wait for the widget (it loads with `defer`); resolves to window.YondrFeedback, or null after `ms`. */
export function feedbackWidget(ms = 8000) {
  if (window.YondrFeedback) return Promise.resolve(window.YondrFeedback);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(window.YondrFeedback || null), ms);
    window.addEventListener('yondrfeedback:ready', () => { clearTimeout(t); resolve(window.YondrFeedback); }, { once: true });
  });
}
/**
 * The Comments slot on an asset page: the widget fills it (and marks it data-yfb-ready). If the feedback tool can't be
 * reached, the page still works and says so, with Try again (which loads the widget again if it never arrived).
 */
export function watchComments(slot, wait = 8000) {
  const box = slot.querySelector('[data-yfb-comments]');
  if (!box) return;
  let tries = 0;
  const check = () => {
    if (!box.isConnected || box.hasAttribute('data-yfb-ready')) return;
    render(box, html`<p class="small" role="alert" data-comments-msg>Comments couldn’t be loaded. Try again.</p>
      <button type="button" class="btn sm" data-comments-retry>Try again</button>`);
    $('[data-comments-retry]', box).addEventListener('click', () => {
      render(box, html`<p class="small muted" data-comments-msg>Loading comments…</p>`);
      tries++;
      // The widget is there but hasn't picked the list up (e.g. an older copy still cached): look again shortly.
      if (!window.YondrFeedback) {
        const old = document.querySelector('script[src*="/widget.js"]');
        if (old) {
          const s = document.createElement('script');
          for (const at of old.attributes) s.setAttribute(at.name, at.value);
          s.src = `${old.src.split('?')[0]}?retry=${tries}`;
          document.body.appendChild(s);
        }
      }
      setTimeout(check, wait);
    });
  };
  setTimeout(check, wait);
}

export async function copyText(text, what = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(`${what} to the clipboard.`); }
  catch { toast('Couldn\'t copy. Select the text and copy it yourself.', { error: true }); }
}

// ---------- personal collections: "Add to my collection" ----------
/** A dialog listing the person's collections (tick to add, untick to remove, saved at once) and a new-collection field. */
export async function addToMyCollection(asset) {
  const mine = await loadMine(true);
  const label = `${asset.title}${asset.variant ? ` (${asset.variant})` : ''}`;
  const { dlg } = openDialog(html`<div class="dlg" data-mine-dlg>
    <div class="dlg-head"><div><p class="eyebrow">Add to my collection</p><h2 id="mine-h">${label}</h2></div>${closeX}</div>
    <p class="small muted">Your collections are yours only. Find them again on the home page.</p>
    <div data-mine-list></div>
    <form class="mine-new" data-mine-new><label for="mine-name">New collection</label>
      <div class="mine-row"><input id="mine-name" class="input" name="name" maxlength="80" placeholder="e.g. Pitch deck images" ${mine.length ? '' : html`value="My collection"`} />
      <button type="submit" class="btn">${ICON.plus} Create and add</button></div></form>
    <p class="small" role="status" aria-live="polite" data-mine-status></p>
    <div class="dlg-foot"><button type="button" class="btn primary" data-close>Done</button></div>
  </div>`, { labelledBy: 'mine-h' });
  const status = $('[data-mine-status]', dlg);
  const draw = () => render($('[data-mine-list]', dlg), state.mine.length ? html`<fieldset class="mine-list"><legend class="label">Your collections</legend>${state.mine.map((c) => html`<label class="check"><input type="checkbox" data-mine="${c.id}" ${c.asset_ids.includes(asset.id) ? 'checked' : ''} /> ${c.name} <span class="small muted">${plural(c.count, 'asset')}</span></label>`)}</fieldset>` : '');
  draw();
  dlg.addEventListener('change', async (e) => {
    const box = e.target.closest('[data-mine]');
    if (!box) return;
    const c = state.mine.find((x) => x.id === box.dataset.mine);
    try {
      await api(`my/collections/${c.id}/items${box.checked ? '' : '/remove'}`, { method: 'POST', body: { asset_id: asset.id } });
      status.textContent = box.checked ? `Added to ${c.name}.` : `Removed from ${c.name}.`;
      await loadMine(true);
    } catch (err) { box.checked = !box.checked; showError(err); }
  });
  $('[data-mine-new]', dlg).addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = e.target.name.value.trim();
    if (!name) { e.target.name.focus(); return; }
    try {
      await api('my/collections', { method: 'POST', body: { name, asset_id: asset.id } });
      await loadMine(true);
      e.target.name.value = '';
      draw();
      status.textContent = `Added to your new collection ${name}.`;
    } catch (err) { showError(err); }
  });
  return dlg;
}

// ---------- brand guidelines modal ----------
/** Guideline text: "## " heading, "- " bullet, other lines paragraphs. Always escaped (no HTML from the database). */
export function guideBody(text) {
  const out = []; let list = null;
  for (const line of String(text || '').split('\n')) {
    const t = line.trim();
    if (t.startsWith('- ')) { (list || (list = [])).push(t.slice(2)); continue; }
    if (list) { out.push(html`<ul>${list.map((x) => html`<li>${x}</li>`)}</ul>`); list = null; }
    if (!t) continue;
    out.push(t.startsWith('## ') ? html`<h4>${t.slice(3)}</h4>` : html`<p>${t}</p>`);
  }
  if (list) out.push(html`<ul>${list.map((x) => html`<li>${x}</li>`)}</ul>`);
  return html`${out}`;
}
const LEVEL = { asset: 'For this asset', collection: 'For this collection', type: 'For every asset of this type' };
/** "Brand guidelines": a modal with the guidelines that apply to this asset, or a calm "Coming soon". */
export async function openGuidelines(asset) {
  const label = `${asset.title}${asset.variant ? ` · ${asset.variant}` : ''}`;
  const { dlg } = openDialog(html`<div class="dlg guide-dlg" data-guidelines>
    <div class="dlg-head"><div><p class="eyebrow">Brand guidelines</p><h2 id="gl-h">${label}</h2></div>${closeX}</div>
    <div data-gl-body aria-live="polite"><p class="muted">Loading…</p></div>
    <div class="dlg-foot"><button type="button" class="btn primary" data-close>Close</button></div>
  </div>`, { labelledBy: 'gl-h', className: 'guide' });
  const box = $('[data-gl-body]', dlg);
  try {
    const g = await api(`assets/${asset.id}/guidelines`);
    if (!g.items.length) {
      render(box, html`<div class="soon" data-coming-soon><p class="soon-title">Coming soon</p><p>Guidelines for this asset are on their way.</p>
        <p class="small muted">Need help with it now? Ask the brand team.</p><p><button type="button" class="btn" data-gl-ask>Ask the brand team</button></p></div>`);
      $('[data-gl-ask]', box).addEventListener('click', () => { dlg.close(); if (hooks.request) hooks.request({ q: `Brand guidelines for ${label}`.slice(0, 300) }); });
      return dlg;
    }
    render(box, html`<p class="small muted">${LEVEL[g.level] || ''}</p>${g.items.map((it) => html`<section class="guide-item">
      <h3>${it.title}</h3>${guideBody(it.body)}
      ${it.images.length ? html`<div class="guide-imgs">${it.images.map((im) => html`<figure><span class="gi-art" data-preview><img src="/files/a/${im.asset_id}/thumb?v=${im.v || ''}" alt="${im.caption || im.title}" loading="lazy" /></span>${im.caption ? html`<figcaption class="small muted">${im.caption}</figcaption>` : ''}</figure>`)}</div>` : ''}
      ${it.links.length ? html`<ul class="guide-links">${it.links.map((l) => html`<li><a href="${l.url}" target="_blank" rel="noopener">${l.label} ${ICON.ext}</a></li>`)}</ul>` : ''}
    </section>`)}`);
  } catch (e) { render(box, html`<p class="field-error">${e.message}</p>`); }
  return dlg;
}
