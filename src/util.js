// Small shared helpers.
export const nowIso = () => new Date().toISOString();
export const today = () => new Date().toISOString().slice(0, 10);
export const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
/** Short random id (no ambiguous characters), e.g. "a7k2m9xq3p". */
export function newId(len = 12) {
  const b = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join('');
}

export async function sha256Hex(data) {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function parseJson(s, fallback) {
  try { const v = JSON.parse(s); return v == null ? fallback : v; } catch { return fallback; }
}

export function slugify(s, max = 60) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max) || 'asset';
}

/** Trimmed string, limited length; '' when not a string. */
export function str(v, max = 2000) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export async function audit(db, actor, action, target, detail = {}) {
  await db.prepare('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(nowIso(), actor, action, target == null ? null : String(target), JSON.stringify(detail)).run();
}

/** Constant-time string comparison (for tokens). */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || !a.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** The string without trailing slashes (no regex: CodeQL flags /\/+$/ on long inputs). */
export function trimSlashes(s) {
  let out = String(s || '');
  while (out.endsWith('/')) out = out.slice(0, -1);
  return out;
}
