// Resizing and format conversion for downloads, with Cloudflare Images (the IMAGES binding).
// - Inputs: the version's web master if it has one, else its original; JPEG, PNG, WebP, GIF, TIFF or HEIC, at most
//   20 MB (the binding's input limit). Vector originals (SVG) are rasterised in the browser instead (Cloudflare does
//   not resize SVG), and originals are always downloadable as they are.
// - Every derivative is cached in R2 under renditions/<asset>/<version>/<hash>, keyed by the normalised parameters,
//   so each unique transformation is made (and paid for) once. New ones are counted and capped (./usage.js).
import { bad, HttpError } from './http.js';
import { canTransform, countTransform } from './usage.js';
import { nowIso, sha256Hex, slugify } from './util.js';

export const MAX_SIDE = 8000;
export const BINDING_INPUT_LIMIT = 20 * 1024 * 1024;
export const FORMATS = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' };
export const EXT = { jpeg: 'jpg', png: 'png', webp: 'webp', avif: 'avif' };
export const FITS = ['contain', 'cover', 'pad', 'scale-down'];
export const TRANSFORMABLE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/tiff', 'image/heic', 'image/heif']);

function int(v, name, min, max) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${name} must be a whole number from ${min} to ${max}.`);
  return n;
}
function num01(v, fallback) {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw bad('Focal point must be between 0 and 1.');
  return Math.round(n * 1000) / 1000;
}

/** Validate and normalise render parameters from a query string. Throws 400 with a plain message. */
export function normalizeParams(q, asset) {
  const w = int(q.get('w'), 'Width', 1, MAX_SIDE);
  const h = int(q.get('h'), 'Height', 1, MAX_SIDE);
  if (!w && !h) throw bad('Give a width, a height or both.');
  const fmt = (q.get('fmt') || 'jpeg').toLowerCase().replace('jpg', 'jpeg');
  if (!FORMATS[fmt]) throw bad('Format must be jpeg, png, webp or avif.');
  let fit = (q.get('fit') || (w && h ? 'cover' : 'contain')).toLowerCase();
  if (!FITS.includes(fit)) throw bad('Fit must be contain, cover, pad or scale-down.');
  if (!(w && h)) fit = 'contain'; // one side given: keep the aspect ratio
  const quality = fmt === 'png' ? null : (int(q.get('q'), 'Quality', 30, 100) ?? 85);
  let bg = (q.get('bg') || '').toLowerCase();
  if (bg && bg !== 'transparent' && !/^#[0-9a-f]{6}$/.test(bg)) throw bad('Background must be a colour like #1c300b, or transparent.');
  if (fmt === 'jpeg' && (!bg || bg === 'transparent')) bg = fit === 'pad' ? '#ffffff' : '';
  if (fit !== 'pad' && fmt !== 'jpeg') bg = bg === 'transparent' ? '' : bg;
  const p = { w, h, fit, fmt, q: quality, bg: bg || null };
  if (fit === 'cover') { p.fx = num01(q.get('fx'), asset.focal_x ?? 0.5); p.fy = num01(q.get('fy'), asset.focal_y ?? 0.5); }
  return p;
}

/** Output dimensions for a source size and parameters (what the download will be). */
export function outputSize(srcW, srcH, p) {
  if (!srcW || !srcH) return { width: p.w || null, height: p.h || null };
  if (p.w && !p.h) return { width: p.w, height: Math.max(1, Math.round((srcH * p.w) / srcW)) };
  if (p.h && !p.w) return { width: Math.max(1, Math.round((srcW * p.h) / srcH)), height: p.h };
  if (p.fit === 'cover' || p.fit === 'pad') return { width: p.w, height: p.h };
  let s = Math.min(p.w / srcW, p.h / srcH);
  if (p.fit === 'scale-down') s = Math.min(1, s);
  return { width: Math.max(1, Math.round(srcW * s)), height: Math.max(1, Math.round(srcH * s)) };
}

export function renditionName(asset, p, size) {
  return `${slugify(asset.title)}-${size.width}x${size.height}.${EXT[p.fmt]}`;
}

/** The input for transformations: { key, type, size } or a reason it can't be transformed. */
export function transformInput(version) {
  if (version.master_key) return { key: version.master_key, type: version.master_type || 'image/jpeg', size: version.master_size || 0 };
  if (!TRANSFORMABLE.has(version.original_type)) return { problem: 'This file type can\'t be resized here. Download the original instead.' };
  if (version.original_size > BINDING_INPUT_LIMIT) return { problem: 'This original is larger than 20 MB and has no web master yet, so it can\'t be resized. Download the original, or ask a Brand admin to add a web master.' };
  return { key: version.original_key, type: version.original_type, size: version.original_size };
}

export async function cacheKeyFor(versionId, p) {
  return sha256Hex(`${versionId}|${JSON.stringify(p)}`);
}

/** Cached rendition row, if any. */
export async function findRendition(env, versionId, p) {
  const key = await cacheKeyFor(versionId, p);
  const row = await env.DB.prepare('SELECT * FROM renditions WHERE cache_key = ?').bind(key).first();
  return { key, row };
}

/** Run the transformation through the Images binding. Returns { bytes: Uint8Array, type }. */
export async function transform(env, inputStream, p) {
  if (!env.IMAGES) throw new HttpError(503, 'Image resizing isn\'t available right now. Download the original instead.');
  const t = { width: p.w || undefined, height: p.h || undefined, fit: p.fit };
  if (p.fit === 'cover') t.gravity = { x: p.fx, y: p.fy };
  if (p.bg) t.background = p.bg;
  const out = { format: FORMATS[p.fmt] };
  if (p.q != null) out.quality = p.q;
  let res;
  try {
    res = (await env.IMAGES.input(inputStream).transform(t).output(out)).response();
  } catch (e) {
    const msg = String((e && e.message) || e);
    console.error('images transform failed', msg);
    if (/9422/.test(msg)) throw new HttpError(429, 'Cloudflare\'s monthly image-transformation limit has been reached. Download the original instead, and tell a Brand admin.', { capped: true });
    throw new HttpError(502, 'This size couldn\'t be made. Try another format or size, or download the original.');
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { bytes, type: res.headers.get('content-type') || FORMATS[p.fmt] };
}

/**
 * Get or create a rendition. Returns { row, created, object? } where object is the R2 body to stream.
 * Throws HttpError(429, capped) when a new derivative would pass the monthly cap.
 */
export async function getOrCreateRendition(env, user, asset, version, p) {
  const { key, row } = await findRendition(env, version.id, p);
  if (row) {
    const obj = await env.FILES.get(row.r2_key);
    if (obj) {
      await env.DB.prepare('UPDATE renditions SET hits = hits + 1, last_used_at = ? WHERE cache_key = ?').bind(nowIso(), key).run();
      return { row, created: false, object: obj };
    }
  }
  const input = transformInput(version);
  if (input.problem) throw bad(input.problem);
  const u = await canTransform(env);
  if (u.capped) {
    throw new HttpError(429, `This month's limit of ${u.cap.toLocaleString('en-US')} new image sizes has been reached, so new sizes can't be made until an owner raises it. Sizes made before, and the original, still download.`, { capped: true });
  }
  const src = await env.FILES.get(input.key);
  if (!src) throw new HttpError(404, 'The source file is missing.');
  const { bytes, type } = await transform(env, src.body, p);
  const size = outputSize(version.width, version.height, p);
  const r2Key = `renditions/${asset.id}/${version.id}/${key}.${EXT[p.fmt]}`;
  await env.FILES.put(r2Key, bytes, { httpMetadata: { contentType: type } });
  const rec = { cache_key: key, asset_id: asset.id, version_id: version.id, params: JSON.stringify(p), r2_key: r2Key, content_type: type, size: bytes.byteLength, width: size.width, height: size.height };
  await env.DB.prepare('INSERT OR REPLACE INTO renditions (cache_key, asset_id, version_id, params, r2_key, content_type, size, width, height, created_by, created_at, hits, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)')
    .bind(key, asset.id, version.id, rec.params, r2Key, type, bytes.byteLength, size.width, size.height, user.email, nowIso(), nowIso()).run();
  await countTransform(env);
  return { row: rec, created: true, bytes };
}

/** Make a web master (JPEG, longest side ≤ 6000 px) for an original Cloudflare can read but browsers can't (TIFF/HEIC ≤ 20 MB). */
export async function makeMaster(env, version) {
  if (!TRANSFORMABLE.has(version.original_type) || version.original_size > BINDING_INPUT_LIMIT) {
    throw bad('Cloudflare can\'t read this original (it must be JPEG, PNG, WebP, GIF, TIFF or HEIC and at most 20 MB). Upload a JPEG web master instead.');
  }
  const u = await canTransform(env);
  if (u.capped) throw new HttpError(429, 'This month\'s image-transformation cap has been reached. Upload a JPEG web master instead, or ask an owner to raise the cap.', { capped: true });
  const src = await env.FILES.get(version.original_key);
  if (!src) throw new HttpError(404, 'The original file is missing.');
  const { bytes } = await transform(env, src.body, { w: 6000, h: 6000, fit: 'scale-down', fmt: 'jpeg', q: 90, bg: null });
  await countTransform(env);
  return bytes;
}
