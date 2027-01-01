// pdf.js for the browser (public/js/pdfpages.js): a pinned copy in the library's private bucket (FILES, keys
// vendor/pdfjs/<version>/…, put there by scripts/vendor-pdfjs.mjs), served to signed-in people only, never from
// public/ (its 1 MB cap) and never from a CDN. Owner, 1 Jan 2027: "yes, add PDF.js".
export const PDFJS_VERSION = '6.5.438';
const PATH = /^\/vendor\/pdfjs\/(\d+\.\d+\.\d+)\/(build|wasm|standard_fonts)\/([\w.-]+)$/;
const TYPES = { mjs: 'text/javascript; charset=utf-8', js: 'text/javascript; charset=utf-8', wasm: 'application/wasm', pfb: 'application/octet-stream', ttf: 'font/ttf', otf: 'font/otf' };

/** The response for /vendor/pdfjs/…, or null (a 404 then). Only the pinned version, only known file types. */
export async function serveVendor(request, env, path) {
  const m = PATH.exec(path);
  if (!m || m[1] !== PDFJS_VERSION) return null;
  const ext = m[3].split('.').pop();
  if (!TYPES[ext] || m[3].startsWith('.')) return null;
  const obj = await env.FILES.get(`vendor/pdfjs/${m[1]}/${m[2]}/${m[3]}`);
  if (!obj) return null;
  return new Response(request.method === 'HEAD' ? null : obj.body, {
    headers: { 'content-type': TYPES[ext], 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
  });
}
