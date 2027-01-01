// Bulk import (Contributors and up): drag in files AND whole folders, see a queue with progress, and upload.
// For each file, in the browser: detect the real format (file names may have no extension), SHA-256 for duplicate
// detection, read dimensions and EXIF, make a thumbnail and a preview, and, when Cloudflare can't resize the original
// (TIFF/HEIC, over 20 MB, over 100 megapixels), a JPEG web master. Originals are always uploaded untouched.
// Large files upload in 10 MB parts (multipart, retried, resumable). Folder paths become collections and tags.
import { $, $$, api, ApiError, can, devAs, fmtBytes, hooks, html, ICON, invalidate, plural, render, showError, state, toast, TYPES, typeLabel } from './core.js';
import { ALL, VERTICAL_KEYS, VERTICALS } from './verticals.js';
import { decodeTiff, isTiff, readExif } from './tiff.js';

const BINDING_LIMIT = 20 * 1024 * 1024;
const MAX_FILE = 200 * 1024 * 1024;
const RASTER = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic', 'image/tiff']);
const WEB_INPUT = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const SKIP_NAMES = /^(\.|__MACOSX|Thumbs\.db$|desktop\.ini$|Icon\r?$)/i;

// ---------- formats ----------
const EXT_TYPES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heic',
  tif: 'image/tiff', tiff: 'image/tiff', svg: 'image/svg+xml', pdf: 'application/pdf', ai: 'application/illustrator', eps: 'application/postscript',
  psd: 'image/vnd.adobe.photoshop', zip: 'application/zip', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
  mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', key: 'application/vnd.apple.keynote', indd: 'application/x-indesign', txt: 'text/plain',
};
export function typeFromName(name) {
  const m = /\.([a-z0-9]{1,6})\s*$/i.exec(name || '');
  return (m && EXT_TYPES[m[1].toLowerCase()]) || 'application/octet-stream';
}
/** The real type from the file's first bytes (names like "Yondr_123-2 " have no extension). */
export function sniff(u8, name) {
  const s = (a, b) => String.fromCharCode(...u8.subarray(a, b));
  const byName = typeFromName(name);
  if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return 'image/jpeg';
  if (u8[0] === 0x89 && s(1, 4) === 'PNG') return 'image/png';
  if (s(0, 4) === 'GIF8') return 'image/gif';
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP') return 'image/webp';
  if (isTiff(u8)) return 'image/tiff';
  if (s(4, 8) === 'ftyp') {
    const brand = s(8, 12);
    if (/^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(brand)) return 'image/heic';
    if (/^avi[fs]$/.test(brand)) return 'image/avif';
    if (brand === 'qt  ') return 'video/quicktime';
    return 'video/mp4';
  }
  if (s(0, 4) === '%PDF') return byName === 'application/illustrator' ? byName : 'application/pdf';
  if (s(0, 4) === '%!PS' || (u8[0] === 0xc5 && u8[1] === 0xd0 && u8[2] === 0xd3 && u8[3] === 0xc6)) return byName === 'application/illustrator' ? byName : 'application/postscript';
  if (s(0, 4) === '8BPS') return 'image/vnd.adobe.photoshop';
  if (u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 3 && u8[3] === 4) return byName.startsWith('application/vnd') ? byName : 'application/zip';
  if (s(0, 4) === 'wOF2') return 'font/woff2';
  if (s(0, 4) === 'wOFF') return 'font/woff';
  if (s(0, 4) === 'OTTO') return 'font/otf';
  if ((u8[0] === 0 && u8[1] === 1 && u8[2] === 0 && u8[3] === 0) || s(0, 4) === 'true') return 'font/ttf';
  if (s(0, 4) === '\u001aEß£') return 'video/webm';
  const head = new TextDecoder().decode(u8.subarray(0, 1024)).trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
  return byName;
}
function svgInfo(text) {
  if (/<script[\s>]|javascript:|\son[a-z]+\s*=/i.test(text)) return { problem: 'This SVG contains scripts or event handlers, so it wasn\'t imported. Export it again as a plain SVG.' };
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
  const w = /<svg[^>]*\swidth\s*=\s*["']([\d.]+)(px)?["']/i.exec(text); const h = /<svg[^>]*\sheight\s*=\s*["']([\d.]+)(px)?["']/i.exec(text);
  const width = vb ? Number(vb[1]) : w ? Number(w[1]) : 0; const height = vb ? Number(vb[2]) : h ? Number(h[1]) : 0;
  return { width: Math.round(width) || null, height: Math.round(height) || null };
}
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

// ---------- image helpers ----------
function canvasOf(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
async function toBlob(c, type, q) {
  if (c.convertToBlob) return c.convertToBlob({ type, quality: q });
  return new Promise((r) => c.toBlob(r, type, q));
}
/** Encode a scaled copy (longest side ≤ max). Prefers WebP, falls back to JPEG (or PNG when transparent). */
async function encode(bitmap, max, { alpha = false, type = null, q = 0.84 } = {}) {
  const s = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * s)); const h = Math.max(1, Math.round(bitmap.height * s));
  const c = canvasOf(w, h);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  if (type) return toBlob(c, type, q);
  let b = await toBlob(c, 'image/webp', q);
  if (!b || b.type !== 'image/webp') b = await toBlob(c, alpha ? 'image/png' : 'image/jpeg', q);
  return b;
}
function detectAlpha(bitmap) {
  const c = canvasOf(64, 64); const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, 64, 64);
  const d = ctx.getImageData(0, 0, 64, 64).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}
async function bitmapFrom(blob, u8, type) {
  try { return { bitmap: await createImageBitmap(blob, { imageOrientation: 'from-image' }) }; } catch { /* not decodable natively */ }
  if (type === 'image/tiff') {
    try {
      const t = await decodeTiff(u8);
      const s = Math.min(1, 6000 / Math.max(t.width, t.height));
      const bitmap = await createImageBitmap(new ImageData(t.data, t.width, t.height), s < 1 ? { resizeWidth: Math.round(t.width * s), resizeHeight: Math.round(t.height * s), resizeQuality: 'high' } : {});
      return { bitmap, fullW: t.width, fullH: t.height, alpha: t.hasAlpha };
    } catch (e) { return { error: e.message || 'This TIFF couldn\'t be read in the browser.' }; }
  }
  return { error: 'Your browser can\'t open this image type.' };
}

/** Everything we can work out about a file before uploading it. */
export async function prepare(file) {
  if (file.size > MAX_FILE) return { file, name: file.name, size: file.size, problem: `Too large: files can be up to ${MAX_FILE / 1024 / 1024} MB.`, fatal: true };
  const buf = await file.arrayBuffer();
  const u8 = new Uint8Array(buf);
  const type = sniff(u8, file.name);
  const r = { file, name: file.name, size: file.size, type, sha256: hex(await crypto.subtle.digest('SHA-256', buf)), width: null, height: null, hasAlpha: false, meta: {}, thumb: null, preview: null, master: null, needsServerMaster: false, isVector: false, problem: null };
  if (type === 'image/svg+xml') {
    const info = svgInfo(new TextDecoder().decode(u8));
    if (info.problem) return { ...r, problem: info.problem, fatal: true };
    return { ...r, width: info.width, height: info.height, isVector: true, hasAlpha: true };
  }
  if (type === 'application/pdf') {
    // Page 1 is the preview and thumbnail; every page becomes an image once the asset or version exists (pdfPagesFor).
    try {
      const { pdfSummary } = await import('./pdfpages.js');
      const s = await pdfSummary(file);
      Object.assign(r, { width: s.width, height: s.height, thumb: s.thumb, preview: s.preview, pdfPages: s.pages });
    } catch (e) { r.problem = `This PDF's pages couldn't be read in the browser (${e.message || 'unknown error'}), so it is uploaded without page images.`; }
    return r;
  }
  if (!RASTER.has(type)) return r; // documents, fonts, video: stored as they are
  r.meta = readExif(u8);
  const { bitmap, fullW, fullH, alpha, error } = await bitmapFrom(new Blob([buf], { type }), u8, type);
  if (!bitmap) {
    if ((type === 'image/tiff' || type === 'image/heic') && file.size <= BINDING_LIMIT) r.needsServerMaster = true;
    else r.problem = `${error} The original will be uploaded; add a JPEG web version afterwards so it can be previewed and resized.`;
    return r;
  }
  r.width = fullW || bitmap.width; r.height = fullH || bitmap.height;
  r.hasAlpha = alpha != null ? alpha : ['image/png', 'image/webp', 'image/gif', 'image/tiff', 'image/avif'].includes(type) && detectAlpha(bitmap);
  r.thumb = await encode(bitmap, 640, { alpha: r.hasAlpha });
  r.preview = await encode(bitmap, 2048, { alpha: r.hasAlpha, q: 0.86 });
  if (!WEB_INPUT.has(type) || file.size > BINDING_LIMIT || r.width * r.height > 100e6) {
    r.master = await encode(bitmap, 6000, r.hasAlpha ? { type: 'image/png' } : { type: 'image/jpeg', q: 0.92 });
    if (r.master && r.master.size > BINDING_LIMIT) r.master = await encode(bitmap, 4000, r.hasAlpha ? { type: 'image/png' } : { type: 'image/jpeg', q: 0.9 });
  }
  bitmap.close && bitmap.close();
  return r;
}

// ---------- uploads ----------
function xhrPut(url, body, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('x-yondr-assets', '1');
    if (devAs()) x.setRequestHeader('x-dev-email', devAs());
    x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded); };
    x.onload = () => {
      let j = {};
      try { j = JSON.parse(x.responseText || '{}'); } catch { /* ignore */ }
      if (x.status >= 200 && x.status < 300) resolve(j); else reject(new ApiError(x.status, j.error || `Upload failed (${x.status}).`, j));
    };
    x.onerror = () => reject(new ApiError(0, 'The connection dropped during the upload.'));
    x.send(body);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function retry(fn, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; if (e.status && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) throw e; await sleep(800 * 2 ** i); }
  }
  throw last;
}

/** Upload one blob (single or multipart). `resume` keeps state between attempts. Returns the upload id. */
export async function uploadBlob(blob, { name, type, role = 'original', onProgress, resume = {} }) {
  if (!resume.id) {
    const s = await api('uploads', { method: 'POST', body: { name, type: type || blob.type || 'application/octet-stream', size: blob.size, role } });
    Object.assign(resume, { id: s.id, multipart: s.multipart, partSize: s.part_size, parts: s.parts, done: new Map() });
  }
  const sent = new Map();
  const report = () => onProgress && onProgress(Math.min(100, Math.round(([...resume.done.keys()].reduce((n, p) => n + Math.min(resume.partSize, blob.size - (p - 1) * resume.partSize), 0) + [...sent.values()].reduce((a, b) => a + b, 0)) / blob.size * 100)));
  if (!resume.multipart) {
    await retry(() => xhrPut(`/api/uploads/${resume.id}`, blob, (n) => { sent.set(1, n); report(); }));
    onProgress && onProgress(100);
    return resume.id;
  }
  const todo = [];
  for (let p = 1; p <= resume.parts; p++) if (!resume.done.has(p)) todo.push(p);
  const worker = async () => {
    while (todo.length) {
      const p = todo.shift();
      const part = blob.slice((p - 1) * resume.partSize, Math.min(blob.size, p * resume.partSize));
      const res = await retry(() => xhrPut(`/api/uploads/${resume.id}/parts/${p}`, part, (n) => { sent.set(p, n); report(); }));
      sent.delete(p); resume.done.set(p, res.etag); report();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const parts = [...resume.done.entries()].filter(([, e]) => e).map(([partNumber, etag]) => ({ partNumber, etag }));
  try {
    await api(`uploads/${resume.id}/complete`, { method: 'POST', body: { parts } });
  } catch (e) {
    if (e.status === 409 && e.data && e.data.missing) { for (const m of e.data.missing) resume.done.delete(m); return uploadBlob(blob, { name, type, role, onProgress, resume }); }
    throw e;
  }
  return resume.id;
}

/** Upload an original plus its thumbnail, preview and web master. Returns the upload ids. */
export async function uploadPrepared(prep, onProgress, state0 = {}) {
  const jobs = [['original', prep.file, prep.name, prep.type]];
  const stem = prep.name.replace(/\.[^.]+$/, '').trim() || 'image';
  if (prep.thumb) jobs.push(['thumb', prep.thumb, `${stem}-thumb.${ext(prep.thumb.type)}`, prep.thumb.type]);
  if (prep.preview) jobs.push(['preview', prep.preview, `${stem}-preview.${ext(prep.preview.type)}`, prep.preview.type]);
  if (prep.master) jobs.push(['master', prep.master, `${stem}-web.${ext(prep.master.type)}`, prep.master.type]);
  const total = jobs.reduce((n, j) => n + j[1].size, 0);
  const done = {};
  const ids = state0.ids || (state0.ids = {});
  for (const [role, blob, name, type] of jobs) {
    if (ids[role]) { done[role] = blob.size; continue; }
    const resume = state0[`r_${role}`] || (state0[`r_${role}`] = {});
    ids[role] = await uploadBlob(blob, { name, type, role, resume, onProgress: (pct) => { done[role] = (blob.size * pct) / 100; onProgress && onProgress(Math.round((Object.values(done).reduce((a, b) => a + b, 0) / total) * 100)); } });
  }
  return { ...ids };
}
const ext = (t) => ({ 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' }[t] || 'bin');

/** Thumbnail + preview (+ dimensions) from an image URL in the library (e.g. a server-made web master). */
export async function derivativesFromUrl(url) {
  // The app's header: a draft's web master is readable for processing, never downloadable (src/assets.js canProcess).
  const h = { 'x-yondr-assets': '1' };
  if (devAs()) h['x-dev-email'] = devAs();
  const res = await fetch(url, { headers: h, credentials: 'same-origin' });
  if (!res.ok) throw new Error('Couldn\'t read the web version.');
  return derivativesFromFile(await res.blob(), { keepMaster: false });
}
export async function derivativesFromFile(blob, { keepMaster = true } = {}) {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const alpha = blob.type === 'image/png' && detectAlpha(bitmap);
  const out = { thumb: await encode(bitmap, 640, { alpha }), preview: await encode(bitmap, 2048, { alpha, q: 0.86 }), width: bitmap.width, height: bitmap.height, master: keepMaster ? blob : null };
  bitmap.close && bitmap.close();
  return out;
}
/**
 * After a PDF is stored (a new asset or a new version): every page as an image for the review viewer, with the speaker
 * notes of `notesFile` (a .pptx picked with it) on the matching slides. Returns { pages, notes, warn? }.
 */
export async function pdfPagesFor(assetId, versionId, prep, { notesFile = null, onProgress } = {}) {
  const { attachPdfPages } = await import('./pdfpages.js');
  let notes = {}; let warn = '';
  if (notesFile) {
    try {
      const { pptxNotes } = await import('./pptx-notes.js');
      const r = await pptxNotes(notesFile);
      notes = r.notes;
      if (prep.pdfPages && r.slides !== prep.pdfPages) warn = `The PowerPoint has ${r.slides} visible slides and the PDF ${prep.pdfPages} pages: check the notes match.`;
    } catch (e) { warn = `Speaker notes couldn't be read: ${e.message}`; }
  }
  const upload = (blob, name) => uploadBlob(blob, { name, type: blob.type, role: 'file' });
  const out = await attachPdfPages(assetId, versionId, prep.file, { notes, upload, onProgress });
  return { ...out, warn: out.skipped || warn };
}

export async function attachDerivatives(assetId, versionId, der) {
  const body = {};
  for (const k of ['thumb', 'preview', 'master']) {
    if (!der[k]) continue;
    body[k] = await uploadBlob(der[k], { name: `${k}.${ext(der[k].type)}`, type: der[k].type, role: k });
  }
  if (der.setDims && der.width && der.height) { body.width = der.width; body.height = der.height; }
  await api(`assets/${assetId}/versions/${versionId}/derivatives`, { method: 'POST', body });
}

// ---------- folders ----------
async function readEntries(dirEntry) {
  const reader = dirEntry.createReader();
  const all = [];
  for (;;) {
    const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
    if (!batch.length) break;
    all.push(...batch);
  }
  return all;
}
async function walkEntry(entry, out) {
  if (SKIP_NAMES.test(entry.name)) return;
  if (entry.isFile) {
    const file = await new Promise((res, rej) => entry.file(res, rej));
    out.push({ file, path: entry.fullPath.replace(/^\//, '') });
  } else if (entry.isDirectory) {
    for (const e of await readEntries(entry)) await walkEntry(e, out);
  }
}
/** Files (with their folder paths) from a drop: works for files and whole folders. */
async function filesFromDrop(dt) {
  const out = [];
  const entries = [...dt.items].map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
  if (entries.length) { for (const e of entries) await walkEntry(e, out); return out; }
  return [...dt.files].map((file) => ({ file, path: file.name }));
}
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
/** The collection a folder path belongs to: the longest folder_match (or collection name) found in the path. */
export function matchCollection(folder, collections) {
  const segs = folder.split('/').map(norm).filter(Boolean);
  let best = null; let bestLen = 0;
  for (const c of collections) {
    for (const m of [...(c.folder_match || []), c.name]) {
      const ms = m.split('/').map(norm).filter(Boolean);
      if (!ms.length || ms.length > segs.length) continue;
      for (let i = 0; i + ms.length <= segs.length; i++) {
        if (ms.every((x, k) => segs[i + k] === x) && ms.length > bestLen) { best = c; bestLen = ms.length; }
      }
    }
  }
  return best;
}
function guessType(prep, folder, colType, forced) {
  if (forced && forced !== 'auto') return forced;
  const t = prep.type; const n = `${folder} ${prep.name}`.toLowerCase();
  if (t.startsWith('font/')) return 'font';
  if (t.startsWith('video/')) return 'video';
  if (t === 'image/svg+xml') return /icon/.test(n) ? 'icon' : 'logo';
  if (RASTER.has(t)) {
    if (/logo|lockup|wordmark/.test(n)) return 'logo';
    if (colType && TYPES[colType]) return colType;
    if (/product/.test(n)) return 'product';
    return 'photo';
  }
  if (/\.(pptx?|key)$/.test(n) || /\bdecks?\b|presentation|slides/.test(n)) return 'deck';
  if (/flyer|one-?pager/.test(n)) return 'flyer';
  if (/template/.test(n)) return 'template';
  return 'document';
}
// A new collection's name from its folder: the folder name, with its parent when the name alone says little.
export function collectionName(folder) {
  const segs = folder.split('/').filter(Boolean);
  const leaf = segs[segs.length - 1] || folder;
  return segs.length > 1 && /^(selects?|curated stock|images|photos|finals?|exports?|web|print|hi-?res|low-?res|originals?|jpe?gs?|tiffs?)$/i.test(leaf) ? `${segs[segs.length - 2]} — ${leaf}` : leaf;
}
export function titleFrom(name) {
  return name.replace(/\.[a-z0-9]{1,5}\s*$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim() || name.trim();
}

// ---------- the import page ----------
let itemSeq = 0;
export async function importView(main) {
  if (!can('contributor')) { render(main, html`<div class="wrap"><div class="empty section"><h1>Contributors only</h1><p>Ask a Brand admin to make you a Contributor to upload assets.</p></div></div>`); return; }
  const { collections } = await api('collections');
  const admin = can('admin');
  const items = [];
  const folders = new Map(); // folder path -> { collection: id | 'new' | '', name }
  // Smart default: the vertical the person is browsing (none ticked = every vertical; logos/fonts/colours always are).
  const opt = { type: 'auto', status: 'draft', tags: '', verticals: state.vertical && state.vertical !== ALL ? [state.vertical] : [] };
  let running = false; let paused = false; let processing = false;
  let rootDropped = new Set();

  render(main, html`<div class="wrap" data-view-root>
    <div class="page-head"><div><h1>Upload assets</h1><p>Drag in files or whole folders. We check for duplicates, read sizes and camera details, make previews, and map folders to collections. You review everything before it's published.</p></div>
      <a class="btn" href="/manage" data-link>Review &amp; manage</a></div>
    <div class="drop" data-drop tabindex="-1">
      <h2>Drag files or folders here</h2>
      <p class="muted">Photos (JPEG, PNG, WebP, TIFF, HEIC), logos (SVG, PNG, EPS, PDF, AI), fonts, documents and video. Up to 200 MB a file.</p>
      <div class="btns">
        <label class="btn primary">${ICON.upload} Choose files<input type="file" multiple class="sr" data-pick /></label>
        <label class="btn">Choose a folder<input type="file" multiple webkitdirectory class="sr" data-pickdir /></label>
      </div>
    </div>
    <div class="two section" data-options hidden>
      <div class="card"><h2 class="h3">Folders → collections</h2><p class="small muted">Each folder's files go into the matching collection, and its folder names become tags.</p><div class="mapping" data-mapping></div></div>
      <div class="card"><h2 class="h3">Options</h2>
        <div class="field"><label for="im-type">Import as</label><select id="im-type" class="input" data-opt="type"><option value="auto">Detect automatically (photos, logos, fonts…)</option>${Object.entries(TYPES).map(([k, t]) => html`<option value="${k}">${t.one}</option>`)}</select></div>
        <div class="field"><label for="im-status">After uploading</label><select id="im-status" class="input" data-opt="status"><option value="draft">Keep as drafts (review them first)</option><option value="review">Submit for review</option>${admin && !(state.me.settings && state.me.settings.require_review) ? html`<option value="published">Publish straight away</option>` : ''}</select></div>
        <div class="field"><span class="label" id="im-vt">Verticals <span class="muted">(none ticked: every vertical)</span></span><div class="chips" role="group" aria-labelledby="im-vt">${VERTICAL_KEYS.map((k) => html`<label class="check"><input type="checkbox" data-vt value="${k}" ${opt.verticals.includes(k) ? 'checked' : ''} /> ${VERTICALS[k].label}</label>`)}</div>
          <p class="hint">Logos, fonts and colours are in every vertical anyway.</p></div>
        <div class="field"><label for="im-tags">Extra tags for everything <span class="muted">(optional, separated by commas)</span></label><input id="im-tags" class="input" data-opt="tags" /></div>
      </div>
    </div>
    <div class="queue" data-queue aria-live="polite"></div>
    <div class="overall" data-overall hidden></div>
  </div>`);
  const root = $('[data-view-root]', main);
  const drop = $('[data-drop]', root);

  const colById = (id) => collections.find((c) => c.id === id);
  const folderOf = (path) => path.split('/').slice(0, -1).join('/');
  const add = (list) => {
    const fresh = list.filter((x) => !SKIP_NAMES.test(x.file.name) && x.file.size > 0);
    for (const x of list) { const top = x.path.includes('/') ? x.path.split('/')[0] : null; if (top) rootDropped.add(top); }
    for (const x of fresh) {
      const folder = folderOf(x.path);
      if (folder && !folders.has(folder)) {
        const m = matchCollection(folder, collections);
        const isRoot = !folder.includes('/') && rootDropped.has(folder) && fresh.filter((y) => folderOf(y.path).startsWith(`${folder}/`)).length > 0;
        folders.set(folder, { collection: m ? m.id : isRoot ? '' : 'new', name: collectionName(folder) });
      }
      items.push({ id: ++itemSeq, file: x.file, path: x.path, folder, status: 'queued', progress: 0, prep: null, dupe: null, include: true, error: null, up: {} });
    }
    if (!fresh.length) { toast('No files found there.', { error: true }); return; }
    toast(`${plural(fresh.length, 'file')} added.`);
    draw(); processAll();
  };

  const processAll = async () => {
    if (processing) return;
    processing = true;
    for (;;) {
      const it = items.find((x) => x.status === 'queued');
      if (!it) break;
      it.status = 'reading'; drawItem(it);
      try {
        it.prep = await prepare(it.file);
        if (it.prep.fatal) { it.status = 'problem'; it.error = it.prep.problem; it.include = false; }
        else {
          const sameBatch = items.find((y) => y !== it && y.prep && y.prep.sha256 === it.prep.sha256 && y.status !== 'problem');
          const { dupes } = await api('uploads/check', { method: 'POST', body: { hashes: [it.prep.sha256] } });
          it.dupe = dupes[it.prep.sha256] || (sameBatch ? { batch: true, title: sameBatch.file.name } : null);
          if (it.dupe) it.include = false;
          it.status = it.dupe ? 'duplicate' : 'ready';
          if (it.prep.problem) it.warn = it.prep.problem;
        }
      } catch (e) { it.status = 'problem'; it.error = e.message || 'Couldn\'t read this file.'; it.include = false; }
      drawItem(it); drawOverall();
      if (running) uploadAll();
    }
    processing = false;
    drawOverall();
  };

  const createCollections = async () => {
    for (const [folder, m] of folders) {
      if (m.collection !== 'new') continue;
      if (!items.some((i) => i.folder === folder && i.include && i.status === 'ready')) continue;
      const existing = collections.find((c) => norm(c.name) === norm(m.name));
      if (existing) { m.collection = existing.id; continue; }
      const r = await api('collections', { method: 'POST', body: { name: m.name, folder_match: [folder.split('/').slice(-2).join('/')], type_hint: null } });
      const c = { id: r.id, slug: r.slug, name: m.name, folder_match: [folder], rights_default: '', minors_default: false };
      collections.push(c); m.collection = c.id;
    }
    drawMapping();
  };

  const uploadOne = async (it) => {
    it.status = 'uploading'; it.error = null; drawItem(it);
    try {
      const prep = it.prep;
      const m = folders.get(it.folder);
      const colId = m && m.collection && m.collection !== 'new' ? m.collection : null;
      const col = colId ? colById(colId) : null;
      const segs = it.folder.split('/').filter(Boolean);
      const tags = [...segs.filter((s, i) => !(i === 0 && rootDropped.has(s) && segs.length > 1)).map((s) => s.toLowerCase()), ...opt.tags.split(',').map((x) => x.trim().toLowerCase())].filter(Boolean);
      const type = guessType(prep, it.folder, col && col.type_hint, opt.type);
      if (!it.up.ids || !it.up.ids.original || !it.up.ids.done) await uploadPrepared(prep, (pct) => { it.progress = pct; drawProgress(it); }, it.up);
      it.up.ids.done = true;
      it.status = 'saving'; drawItem(it);
      if (!it.assetId) {
        const meta = {};
        if (prep.meta.camera) meta.camera = prep.meta.camera;
        if (prep.meta.taken) meta.taken = prep.meta.taken;
        if (prep.meta.lens) meta.lens = prep.meta.lens;
        const body = {
          type, title: titleFrom(prep.name), original: it.up.ids.original, thumb: it.up.ids.thumb, preview: it.up.ids.preview, master: it.up.ids.master,
          width: prep.width, height: prep.height, sha256: prep.sha256, has_alpha: prep.hasAlpha, meta, folder_path: it.folder,
          collections: colId ? [colId] : [], tags, status: opt.status, verticals: opt.verticals,
        };
        if (prep.meta.artist && !body.credit) body.credit = prep.meta.artist;
        const r = await api('assets', { method: 'POST', body });
        it.assetId = r.id;
      }
      // A PDF: its pages as images (and the notes of a PowerPoint with the same name in this upload).
      if (prep.pdfPages && !it.pagesDone) {
        it.status = 'pages'; drawItem(it);
        try {
          const d = await api(`assets/${it.assetId}`);
          const stem = prep.name.replace(/\.pdf$/i, '').toLowerCase();
          const twin = items.find((x) => x.prep && /\.pptx$/i.test(x.prep.name) && x.prep.name.replace(/\.pptx$/i, '').toLowerCase() === stem);
          const r = await pdfPagesFor(it.assetId, d.version.id, prep, { notesFile: twin ? twin.prep.file : null, onProgress: (n, t) => { it.progress = Math.round((n / t) * 100); drawProgress(it); } });
          it.pagesDone = true;
          if (r.warn) it.warn = r.warn;
        } catch (e) { it.warn = `Uploaded, but the page images weren't made: ${e.message}`; }
      }
      if (prep.needsServerMaster && !it.serverMasterDone) {
        it.status = 'converting'; drawItem(it);
        try {
          const d = await api(`assets/${it.assetId}`);
          await api(`assets/${it.assetId}/versions/${d.version.id}/master`, { method: 'POST' });
          const der = await derivativesFromUrl(`/files/a/${it.assetId}/master?v=${d.version.id}`);
          await attachDerivatives(it.assetId, d.version.id, { ...der, master: null, setDims: true });
          it.serverMasterDone = true;
        } catch (e) { it.warn = `Uploaded, but no preview yet: ${e.message} An owner can add a JPEG web version in Manage asset.`; }
      }
      it.status = 'done'; it.progress = 100;
    } catch (e) {
      it.status = 'failed'; it.error = e.message || 'Upload failed.';
    }
    drawItem(it); drawOverall();
  };

  const uploadAll = async () => {
    if (paused) return;
    running = true;
    await createCollections().catch(showError);
    const workers = [0, 1].map(async () => {
      for (;;) {
        if (paused) return;
        const it = items.find((x) => x.include && x.status === 'ready');
        if (!it) return;
        it.status = 'starting';
        await uploadOne(it);
      }
    });
    await Promise.all(workers);
    drawOverall();
    if (!items.some((x) => ['queued', 'reading', 'ready', 'uploading', 'saving', 'converting', 'pages', 'starting'].includes(x.status) && x.include)) {
      running = false;
      invalidate();
      if (hooks.refreshHeader) hooks.refreshHeader();
      const done = items.filter((x) => x.status === 'done');
      if (done.length) toast(`${plural(done.length, 'asset')} uploaded.`, { action: 'Review them', onAction: () => hooks.go(`/manage?ids=${done.map((x) => x.assetId).join(',')}`) });
    }
  };

  // ----- drawing -----
  const STATUS = { queued: 'Waiting', reading: 'Reading & making previews…', ready: 'Ready', duplicate: 'Duplicate: skipped', problem: 'Problem', starting: 'Starting…', pages: 'Making page images…', uploading: 'Uploading', saving: 'Saving…', converting: 'Making a web version…', done: 'Uploaded', failed: 'Failed' };
  const itemHtml = (it) => {
    const p = it.prep;
    const thumb = p && p.thumb ? (it.thumbUrl || (it.thumbUrl = URL.createObjectURL(p.thumb))) : null;
    const m = folders.get(it.folder);
    const col = m && m.collection && m.collection !== 'new' ? colById(m.collection) : null;
    return html`<div class="qrow ${it.status === 'failed' || it.status === 'problem' ? 'err' : ''} ${it.status === 'done' ? 'done' : ''}" data-item="${it.id}">
      <span class="th">${thumb ? html`<img src="${thumb}" alt="" />` : p ? (p.type.split('/')[1] || 'file').slice(0, 5).toUpperCase() : '…'}</span>
      <div><div class="n">${it.file.name}</div>
        <div class="m"><span>${fmtBytes(it.file.size)}</span>${p ? html`<span>${(p.type.split('/')[1] || '').toUpperCase()}${p.width ? ` · ${p.width}×${p.height}` : ''}</span>` : ''}${it.folder ? html`<span>${it.folder}</span>` : ''}${col ? html`<span>→ ${col.name}</span>` : m && m.collection === 'new' ? html`<span>→ new collection “${m.name}”</span>` : ''}
          <span><b>${STATUS[it.status]}${it.status === 'uploading' ? ` ${it.progress}%` : ''}</b></span></div>
        ${it.dupe ? html`<div class="m">${it.dupe.batch ? `Same file as ${it.dupe.title} in this upload.` : it.dupe.hidden ? 'This exact file is already in the library.' : html`This exact file is already in the library: <a href="/a/${it.dupe.id}" data-link target="_blank">${it.dupe.title}</a> (${it.dupe.status}).`}</div>` : ''}
        ${it.error ? html`<div class="m" role="alert">${it.error}</div>` : ''}${it.warn && !it.error ? html`<div class="m">${it.warn}</div>` : ''}
        ${['uploading', 'saving', 'converting', 'pages', 'done'].includes(it.status) ? html`<div class="prog" aria-hidden="true"><span data-w="${it.progress}%"></span></div>` : ''}
      </div>
      <div class="act">
        ${it.status === 'duplicate' ? html`<label class="check small"><input type="checkbox" data-anyway="${it.id}" ${it.include ? 'checked' : ''} /> Upload anyway</label>` : ''}
        ${it.status === 'failed' ? html`<button type="button" class="btn sm" data-retry="${it.id}">Retry</button>` : ''}
        ${it.status === 'done' ? html`<a class="btn sm" href="/a/${it.assetId}" data-link>Open</a>` : ''}
        ${['queued', 'ready', 'duplicate', 'problem', 'failed'].includes(it.status) ? html`<button type="button" class="btn sm ghost" data-remove="${it.id}" aria-label="Remove ${it.file.name} from the queue">${ICON.x}</button>` : ''}
      </div></div>`;
  };
  const drawItem = (it) => {
    const el = $(`[data-item="${it.id}"]`, root);
    if (!el) return draw();
    const div = document.createElement('div');
    render(div, itemHtml(it));
    el.replaceWith(div.firstElementChild);
  };
  const drawProgress = (it) => {
    const el = $(`[data-item="${it.id}"]`, root);
    if (!el) return;
    const bar = $('.prog span', el); if (bar) bar.style.width = `${it.progress}%`;
    const b = $('.m b', el); if (b) b.textContent = `${STATUS[it.status]} ${it.progress}%`;
  };
  const drawMapping = () => {
    const box = $('[data-mapping]', root);
    if (!folders.size) { render(box, html`<p class="small muted">Files without a folder go into no collection; you can add them later.</p>`); return; }
    render(box, html`${[...folders.entries()].map(([folder, m], i) => html`<div class="mrow"><b>${folder}</b> <span class="muted">(${plural(items.filter((x) => x.folder === folder).length, 'file')})</span> →
      <label class="sr" for="map-${i}">Collection for ${folder}</label>
      <select id="map-${i}" class="input" data-map="${folder}"><option value="" ${!m.collection ? 'selected' : ''}>No collection (tags only)</option><option value="new" ${m.collection === 'new' ? 'selected' : ''}>New collection “${m.name}”</option>
        ${collections.map((c) => html`<option value="${c.id}" ${m.collection === c.id ? 'selected' : ''}>${c.name}</option>`)}</select>
      ${m.collection && m.collection !== 'new' && colById(m.collection) && colById(m.collection).minors_default ? html`<span class="pill warn">Students: consent note on</span>` : ''}</div>`)}`);
  };
  const drawOverall = () => {
    const box = $('[data-overall]', root);
    box.hidden = !items.length;
    const c = (s) => items.filter((x) => x.status === s).length;
    const toUpload = items.filter((x) => x.include && x.status === 'ready').length;
    const busy = c('reading') + c('queued');
    const done = items.filter((x) => x.status === 'done');
    const failed = c('failed');
    const pct = items.length ? Math.round((done.length / Math.max(1, items.filter((x) => x.include || x.status === 'done').length)) * 100) : 0;
    render(box, html`<span><b>${plural(items.length, 'file')}</b> · ${busy ? `${busy} being read · ` : ''}${toUpload} ready · ${done.length} uploaded${failed ? ` · ${failed} failed` : ''}${c('duplicate') ? ` · ${c('duplicate')} duplicates skipped` : ''} ${running && !paused ? `(${pct}%)` : ''}</span>
      <span class="chips">
        ${!running || paused ? html`<button type="button" class="btn primary" data-start ${toUpload ? '' : 'disabled'}>${ICON.upload} ${paused ? 'Resume' : `Upload ${plural(toUpload, 'file')}`}</button>` : html`<button type="button" class="btn" data-pause>Pause</button>`}
        ${failed ? html`<button type="button" class="btn" data-retryall>Retry failed</button>` : ''}
        ${done.length ? html`<a class="btn lichen" href="/manage?ids=${done.map((x) => x.assetId).join(',')}" data-link>Review ${plural(done.length, 'uploaded asset')} →</a>` : ''}
      </span>`);
  };
  const draw = () => {
    $('[data-options]', root).hidden = !items.length;
    render($('[data-queue]', root), html`${items.map(itemHtml)}`);
    drawMapping(); drawOverall();
  };

  // ----- events -----
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
  drop.addEventListener('drop', async (e) => { e.preventDefault(); try { add(await filesFromDrop(e.dataTransfer)); } catch (err) { showError(err); } });
  // Dropping anywhere on the page works too (instead of the browser opening the file).
  const pageDrop = async (e) => { if (!root.isConnected) { window.removeEventListener('drop', pageDrop); return; } if (e.target.closest && e.target.closest('[data-drop]')) return; e.preventDefault(); try { add(await filesFromDrop(e.dataTransfer)); } catch (err) { showError(err); } };
  const pageOver = (e) => { if (root.isConnected) e.preventDefault(); else window.removeEventListener('dragover', pageOver); };
  window.addEventListener('dragover', pageOver);
  window.addEventListener('drop', pageDrop);
  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-pick], [data-pickdir]')) { add([...t.files].map((file) => ({ file, path: file.webkitRelativePath || file.name }))); t.value = ''; }
    if (t.dataset.map != null) { folders.get(t.dataset.map).collection = t.value; drawMapping(); draw(); }
    if (t.dataset.opt) opt[t.dataset.opt] = t.value;
    if (t.hasAttribute('data-vt')) opt.verticals = [...root.querySelectorAll('[data-vt]')].filter((x) => x.checked).map((x) => x.value);
    if (t.dataset.anyway) { const it = items.find((x) => x.id === Number(t.dataset.anyway)); it.include = t.checked; if (t.checked) it.status = 'ready'; drawOverall(); if (t.checked) drawItem(it); }
  });
  root.addEventListener('input', (e) => { if (e.target.dataset.opt) opt[e.target.dataset.opt] = e.target.value; });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-start')) { paused = false; running = true; drawOverall(); uploadAll(); }
    if (b.hasAttribute('data-pause')) { paused = true; drawOverall(); toast('Pausing after the files in progress.'); }
    if (b.dataset.retry) { const it = items.find((x) => x.id === Number(b.dataset.retry)); it.status = 'ready'; it.include = true; drawItem(it); paused = false; uploadAll(); }
    if (b.hasAttribute('data-retryall')) { for (const it of items) if (it.status === 'failed') it.status = 'ready'; paused = false; draw(); uploadAll(); }
    if (b.dataset.remove) { const i = items.findIndex((x) => x.id === Number(b.dataset.remove)); if (i >= 0) items.splice(i, 1); draw(); }
  });
  void state; void typeLabel;
}
