// Serving stored files (always after the sign-in check, and only files of assets the person may see).
//   GET /files/a/:assetId/(thumb|preview|original|master)[?v=<versionId>][&dl=1]
//   GET /files/f/:fileId[?dl=1]                 an extra file on an asset (EPS, PDF, font weight, ZIP, a page image, ...)
// Nothing that isn't published downloads, for anyone (src/assets.js canDownload; owner, 8 Dec 2026): a draft or an
// item in review shows its thumbnail, preview and page images (inline only); its original, web master, other files and
// any ?dl=1 answer 404. The app's own processing (bulk import, Manage) may read the original or web master inline with
// its header (canProcess), never as a download.
// Uploaded files come from staff, but are still served defensively: a sandboxing CSP (an SVG can't run script),
// nosniff, and anything that isn't an image, PDF, video, audio or font is sent as an attachment.
import { canDownload, canEdit, canProcess, canSee, loadAsset } from './assets.js';
import { logDownload } from './library.js';
import { COMMON, json } from './http.js';
import { slugify } from './util.js';

const INLINE = /^(image\/|video\/|audio\/|font\/|application\/pdf$)/;
const EXT_FOR = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/tiff': 'tif', 'image/svg+xml': 'svg',
  'image/heic': 'heic', 'image/avif': 'avif', 'application/pdf': 'pdf', 'application/zip': 'zip', 'application/postscript': 'eps',
  'font/ttf': 'ttf', 'font/otf': 'otf', 'font/woff': 'woff', 'font/woff2': 'woff2', 'video/mp4': 'mp4', 'video/quicktime': 'mov',
};
export const FILE_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox";

export function downloadName(name, type) {
  let n = String(name || 'file').trim();
  const ext = EXT_FOR[type];
  if (ext && !/\.[a-z0-9]{2,5}$/i.test(n)) n = `${n}.${ext}`;
  return n;
}
export function disposition(kind, name) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

function notFound() {
  return new Response('Not found', { status: 404, headers: { ...COMMON, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}

async function stream(request, env, key, { type, name, dl, immutable }) {
  const range = request.headers.get('range');
  const obj = await env.FILES.get(key, range ? { range: request.headers } : undefined);
  if (!obj) return notFound();
  const ct = type || (obj.httpMetadata && obj.httpMetadata.contentType) || 'application/octet-stream';
  const headers = {
    ...COMMON, 'content-type': ct, 'content-security-policy': FILE_CSP, 'accept-ranges': 'bytes',
    'cache-control': immutable ? 'private, max-age=31536000, immutable' : 'private, max-age=300',
    'cross-origin-resource-policy': 'same-origin',
  };
  if (obj.httpEtag) headers.etag = obj.httpEtag;
  if (dl || !INLINE.test(ct)) headers['content-disposition'] = disposition('attachment', downloadName(name, ct));
  let status = 200;
  if (range && obj.range && obj.range.offset != null) {
    const start = obj.range.offset; const len = obj.range.length ?? obj.size - start;
    headers['content-range'] = `bytes ${start}-${start + len - 1}/${obj.size}`;
    headers['content-length'] = String(len);
    status = 206;
  } else headers['content-length'] = String(obj.size);
  if (!range && request.headers.get('if-none-match') && request.headers.get('if-none-match') === obj.httpEtag) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : obj.body, { status, headers });
}

export async function serveFiles(request, env, user, path, ctx) {
  const url = new URL(request.url);
  const dl = url.searchParams.get('dl') === '1';
  let m = path.match(/^\/files\/a\/([a-z0-9]{4,24})\/(thumb|preview|original|master)$/);
  if (m) {
    const a = await loadAsset(env, m[1]);
    if (!a || !canSee(user, a)) return notFound();
    const vid = url.searchParams.get('v');
    // Only people who can edit see older versions; everyone else gets the current one.
    const useVid = vid && vid !== a.current_version_id && (canEdit(user, a) || user.role === 'admin' || user.role === 'owner') ? vid : a.current_version_id; // older versions: editors, Brand admins, owners
    if (!useVid) return notFound();
    const v = await env.DB.prepare('SELECT * FROM asset_versions WHERE id = ? AND asset_id = ?').bind(useVid, a.id).first();
    if (!v) return notFound();
    const which = m[2];
    // Not approved for use yet: view it (thumbnail, preview), but no original, web master or download.
    if (!canDownload(user, a) && (dl || ((which === 'original' || which === 'master') && !canProcess(user, a, request)))) return notFound();
    let key; let type = null; let name = v.original_name;
    if (which === 'original') { key = v.original_key; type = v.original_type; }
    else if (which === 'master') { key = v.master_key || v.original_key; type = v.master_key ? v.master_type : v.original_type; name = `${slugify(a.title)}-web.jpg`; }
    else if (which === 'preview') key = v.preview_key || v.thumb_key || (v.original_type === 'image/svg+xml' ? v.original_key : null);
    else key = v.thumb_key || v.preview_key || (v.original_type === 'image/svg+xml' ? v.original_key : null);
    if (!key) return notFound();
    // The file first, then the download count: a retried read (src/index.js) doesn't count a download twice.
    const res = await stream(request, env, key, { type, name, dl, immutable: vid === useVid });
    if (dl && which === 'original' && res.status < 300) {
      const p = logDownload(env, user, a, { kind: 'original', version_id: v.id, format: 'original', width: v.width, height: v.height, bytes: v.original_size });
      if (ctx && ctx.waitUntil) ctx.waitUntil(p.catch((e) => console.error('download log', e && e.message))); else await p.catch(() => {});
    }
    return res;
  }
  m = path.match(/^\/files\/f\/([a-z0-9]{4,24})$/);
  if (m) {
    const f = await env.DB.prepare('SELECT * FROM asset_files WHERE id = ?').bind(m[1]).first();
    if (!f || (f.archived_at && !(user.role === 'admin' || user.role === 'owner'))) return notFound();
    const a = await loadAsset(env, f.asset_id);
    if (!a || !canSee(user, a)) return notFound();
    if (!canDownload(user, a) && (f.kind !== 'page' || dl)) return notFound(); // page images: inline only, never a download
    const res = await stream(request, env, f.key, { type: f.type, name: f.name, dl, immutable: true });
    if (dl && res.status < 300) {
      const p = logDownload(env, user, a, { kind: f.kind === 'zip' ? 'zip' : 'file', format: (f.name.match(/\.([a-z0-9]+)$/i) || [, f.type])[1].toLowerCase(), bytes: f.size });
      if (ctx && ctx.waitUntil) ctx.waitUntil(p.catch((e) => console.error('download log', e && e.message))); else await p.catch(() => {});
    }
    return res;
  }
  return json({ error: 'Not found' }, 404);
}
