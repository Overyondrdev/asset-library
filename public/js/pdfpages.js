// PDF pages in the browser (owner, 1 Jan 2027: "This needs to be automatic when uploading going forward"). Uploading a
// PDF (a new asset or a new version) turns every page into an image for the review viewer, with the preview and the
// thumbnail from page 1; a PowerPoint file picked with it gives the speaker notes (js/pptx-notes.js).
//
// pdf.js (Mozilla, Apache-2.0) is not in public/: a pinned copy lives in the library's private R2 bucket and the
// Worker serves it to signed-in people only at /vendor/pdfjs/<version>/ (src/vendor.js; scripts/vendor-pdfjs.mjs puts
// it there). It runs without eval and without WebAssembly, so the CSP stays as it is.
import { api } from './core.js';

export const PDFJS_VERSION = '6.5.438';
const BASE = `/vendor/pdfjs/${PDFJS_VERSION}`;
/** Longest side of a page image: 1920 px (a 16:9 slide at 1920×1080, as the earlier deck versions). */
export const PAGE_MAX = 1920;
/** More pages than this are left as the PDF alone (the review shows a preview only). */
export const MAX_PAGES = 300;

let lib = null;
async function pdfjs() {
  if (!lib) {
    lib = await import(`${BASE}/build/pdf.min.mjs`);
    lib.GlobalWorkerOptions.workerSrc = `${BASE}/build/pdf.worker.min.mjs`;
  }
  return lib;
}

/** Open a PDF (a File/Blob or bytes). The caller must `close(doc)` it (ends its worker task). */
export async function openPdf(data) {
  const { getDocument } = await pdfjs();
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());
  const task = getDocument({
    data: bytes, isEvalSupported: false, useWasm: false, enableXfa: false,
    standardFontDataUrl: `${BASE}/standard_fonts/`, wasmUrl: `${BASE}/wasm/`,
  });
  const doc = await task.promise;
  tasks.set(doc, task);
  return doc;
}
const tasks = new WeakMap();
export async function close(doc) {
  const task = tasks.get(doc);
  tasks.delete(doc);
  if (task) await task.destroy();
}

async function canvasBlob(canvas, type, q) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality: q });
  return new Promise((res) => canvas.toBlob(res, type, q));
}
/** WebP where the browser can write it (Safari can't: JPEG then). */
async function encodePage(canvas) {
  const webp = await canvasBlob(canvas, 'image/webp', 0.88);
  if (webp && webp.type === 'image/webp') return webp;
  return canvasBlob(canvas, 'image/jpeg', 0.9);
}

/** One page as an image no wider or taller than `max`: { blob, width, height }. */
export async function renderPage(doc, n, max = PAGE_MAX) {
  const page = await doc.getPage(n);
  try {
    const base = page.getViewport({ scale: 1 });
    const scale = max / Math.max(base.width, base.height);
    const vp = page.getViewport({ scale });
    const w = Math.round(vp.width); const h = Math.round(vp.height);
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); // transparent PDF backgrounds print white
    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
    return { blob: await encodePage(canvas), width: w, height: h };
  } finally { page.cleanup(); }
}

/** What an upload needs before it starts: page count, size, and page 1 as the preview (2048) and thumbnail (640). */
export async function pdfSummary(file) {
  const doc = await openPdf(file);
  try {
    const first = await renderPage(doc, 1, 2048);
    const thumb = await renderPage(doc, 1, 640);
    return { pages: doc.numPages, width: first.width, height: first.height, preview: first.blob, thumb: thumb.blob };
  } finally { await close(doc); }
}

/**
 * Every page of `file` as the version's page images, with speaker notes by slide number ({ 1: '…' }). Renders and
 * uploads one page at a time (50-slide decks stay light), then attaches them all at once. `upload(blob, name)` returns
 * an upload id (js/import.js uploadBlob). `onProgress(done, total)`.
 */
export async function attachPdfPages(assetId, versionId, file, { notes = {}, upload, onProgress } = {}) {
  const doc = await openPdf(file);
  try {
    const total = doc.numPages;
    if (total > MAX_PAGES) return { skipped: `More than ${MAX_PAGES} pages: kept as the PDF only.` };
    const pages = [];
    for (let n = 1; n <= total; n++) {
      const { blob, width, height } = await renderPage(doc, n);
      const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
      const id = await upload(blob, `page-${n}.${ext}`);
      pages.push({ upload: id, width, height, ...(notes[n] ? { notes: notes[n] } : {}) });
      onProgress && onProgress(n, total);
    }
    await api(`assets/${assetId}/versions/${versionId}/pages`, { method: 'POST', body: { pages } });
    return { pages: total, notes: pages.filter((p) => p.notes).length };
  } finally { await close(doc); }
}
