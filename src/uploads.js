// Uploads to the private R2 bucket, from the browser through the Worker (Contributors and up).
//   POST /api/uploads                 { name, type, size }  → { id, multipart, part_size }
//   PUT  /api/uploads/:id             body = the whole file (files ≤ SINGLE_MAX)
//   PUT  /api/uploads/:id/parts/:n    body = part n (1-based) of a multipart upload (PART_SIZE each, last smaller)
//   POST /api/uploads/:id/complete    → { id, key, size }
//   POST /api/uploads/:id/abort
// A part that fails is simply sent again (resumable within a session); completed parts are kept in D1.
// Completed uploads are then attached to an asset version or file (status 'used'); only their creator can use them.
// The Worker works out each finished upload's SHA-256 itself (uploads.sha256), from the bytes it stored: that, never a
// hash the browser claims, is what a version keeps, so duplicate checks (POST /api/uploads/check, the Marketing
// Requests library check in ./library-match.js) match by the file's contents and can't be told a false match.
import { bad, forbidden, HttpError, notFound } from './http.js';
import { newId, nowIso, parseJson, sha256Hex, str } from './util.js';

export const MAX_FILE = 200 * 1024 * 1024; // 200 MB per file
export const SINGLE_MAX = 20 * 1024 * 1024; // larger files use multipart
export const PART_SIZE = 10 * 1024 * 1024; // R2 needs ≥ 5 MiB per part (except the last); Workers accept 100 MB bodies

// Never stored with a type a browser would run as a page (uploads are served from this origin).
const RISKY = /(html|xml|javascript|ecmascript|x-sh|php)/i;
export function safeType(type, name) {
  const t = str(type, 100).toLowerCase();
  if (/\.svg$/i.test(name) || t === 'image/svg+xml') return 'image/svg+xml';
  if (!t || RISKY.test(t) || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(t)) return 'application/octet-stream';
  return t;
}
export function safeName(name) {
  return str(name, 200).replace(/[\\/\u0000-\u001f"<>|:*?]/g, '_').replace(/^\.+/, '') || 'file';
}

async function load(env, user, id) {
  const u = await env.DB.prepare('SELECT * FROM uploads WHERE id = ?').bind(id).first();
  if (!u) throw notFound('Upload not found.');
  if (u.created_by !== user.email) throw forbidden('That upload belongs to someone else.');
  return u;
}

export async function startUpload(env, user, body) {
  const name = safeName(body.name);
  const size = Number(body.size);
  if (!Number.isInteger(size) || size < 1) throw bad('The file is empty.');
  if (size > MAX_FILE) throw bad(`Files can be up to ${MAX_FILE / 1024 / 1024} MB. This one is ${(size / 1024 / 1024).toFixed(0)} MB.`);
  const type = safeType(body.type, name);
  const id = newId(16);
  const role = ['original', 'thumb', 'preview', 'master', 'file'].includes(body.role) ? body.role : 'original';
  const key = `u/${id.slice(0, 2)}/${id}/${role}-${name}`;
  let r2UploadId = null;
  const multipart = size > SINGLE_MAX;
  if (multipart) {
    const mp = await env.FILES.createMultipartUpload(key, { httpMetadata: { contentType: type } });
    r2UploadId = mp.uploadId;
  }
  await env.DB.prepare('INSERT INTO uploads (id, key, r2_upload_id, name, type, size, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, key, r2UploadId, name, type, size, user.email, nowIso()).run();
  return { id, multipart, part_size: PART_SIZE, parts: multipart ? Math.ceil(size / PART_SIZE) : 1 };
}

export async function putSingle(env, user, id, request) {
  const u = await load(env, user, id);
  if (u.status !== 'open' || u.r2_upload_id) throw bad('This upload expects parts, or is already finished.');
  const buf = await request.arrayBuffer();
  if (buf.byteLength !== u.size) throw bad(`Expected ${u.size} bytes, got ${buf.byteLength}. Please try again.`);
  await env.FILES.put(u.key, buf, { httpMetadata: { contentType: u.type } });
  const sha = await sha256Hex(buf);
  await env.DB.prepare("UPDATE uploads SET status = 'complete', completed_at = ?, sha256 = ? WHERE id = ?").bind(nowIso(), sha, id).run();
  return { id, key: u.key, size: u.size };
}

export async function putPart(env, user, id, n, request) {
  const u = await load(env, user, id);
  if (u.status !== 'open' || !u.r2_upload_id) throw bad('This upload isn\'t accepting parts.');
  const total = Math.ceil(u.size / PART_SIZE);
  const part = Number(n);
  if (!Number.isInteger(part) || part < 1 || part > total) throw bad(`Part must be 1 to ${total}.`);
  const expected = part < total ? PART_SIZE : u.size - PART_SIZE * (total - 1);
  const buf = await request.arrayBuffer();
  if (buf.byteLength !== expected) throw bad(`Part ${part} should be ${expected} bytes, got ${buf.byteLength}.`);
  const mp = env.FILES.resumeMultipartUpload(u.key, u.r2_upload_id);
  const done = await mp.uploadPart(part, buf);
  // Re-read just before writing so parallel parts don't overwrite each other's entries (last writer merges).
  const fresh = await env.DB.prepare('SELECT parts FROM uploads WHERE id = ?').bind(id).first();
  const parts = parseJson(fresh.parts, []).filter((p) => p.partNumber !== part);
  parts.push({ partNumber: part, etag: done.etag });
  await env.DB.prepare('UPDATE uploads SET parts = ? WHERE id = ?').bind(JSON.stringify(parts), id).run();
  return { part, etag: done.etag, done: parts.map((p) => p.partNumber).sort((a, b) => a - b) };
}

export async function completeUpload(env, user, id, body = {}) {
  const u = await load(env, user, id);
  if (u.status === 'complete') return { id, key: u.key, size: u.size };
  if (u.status !== 'open' || !u.r2_upload_id) throw bad('Nothing to complete.');
  const total = Math.ceil(u.size / PART_SIZE);
  // The browser sends the etags it got back too, in case two parts finished at the same moment.
  const fromClient = Array.isArray(body.parts) ? body.parts.filter((p) => p && Number.isInteger(p.partNumber) && typeof p.etag === 'string') : [];
  const map = new Map(parseJson(u.parts, []).map((p) => [p.partNumber, p]));
  for (const p of fromClient) if (!map.has(p.partNumber)) map.set(p.partNumber, { partNumber: p.partNumber, etag: p.etag });
  const parts = [...map.values()].sort((a, b) => a.partNumber - b.partNumber);
  if (parts.length !== total) throw new HttpError(409, `Only ${parts.length} of ${total} parts arrived. Resume the upload.`, { missing: Array.from({ length: total }, (_, i) => i + 1).filter((n) => !map.has(n)) });
  const mp = env.FILES.resumeMultipartUpload(u.key, u.r2_upload_id);
  await mp.complete(parts);
  const sha = await storedSha256(env, u.key);
  await env.DB.prepare("UPDATE uploads SET status = 'complete', parts = ?, completed_at = ?, sha256 = ? WHERE id = ?").bind(JSON.stringify(parts), nowIso(), sha, id).run();
  return { id, key: u.key, size: u.size };
}

/**
 * SHA-256 (hex) of a stored object, read back from R2 in a stream (multipart uploads: up to 200 MB, never held in
 * memory). Workers' crypto.DigestStream; where it isn't available (Node tests) or the read fails: null, which never
 * matches anything. Nothing is guessed.
 */
export async function storedSha256(env, key) {
  try {
    if (typeof crypto.DigestStream !== 'function') return null;
    const obj = await env.FILES.get(key);
    if (!obj) return null;
    const ds = new crypto.DigestStream('SHA-256');
    await obj.body.pipeTo(ds);
    return Array.from(new Uint8Array(await ds.digest), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    console.error('upload hash failed', e && e.message);
    return null;
  }
}

export async function abortUpload(env, user, id) {
  const u = await load(env, user, id);
  if (u.status === 'open' && u.r2_upload_id) {
    try { await env.FILES.resumeMultipartUpload(u.key, u.r2_upload_id).abort(); } catch { /* already gone */ }
  }
  if (u.status === 'open') await env.DB.prepare("UPDATE uploads SET status = 'aborted' WHERE id = ?").bind(id).run();
  return { ok: true };
}

/** A finished upload of this person, ready to attach. Marks it used. */
export async function claimUpload(env, user, id, { optional = false } = {}) {
  if (!id) { if (optional) return null; throw bad('A file is missing.'); }
  const u = await load(env, user, String(id));
  if (u.status !== 'complete') throw bad(`${u.name} hasn't finished uploading.`);
  await env.DB.prepare("UPDATE uploads SET status = 'used' WHERE id = ?").bind(u.id).run();
  return u;
}
