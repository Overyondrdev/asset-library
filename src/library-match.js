// "Do we already have this file?" for Marketing Requests (owner's decision, 10 Dec 2026: "If we have it in the library
// we already have it and just need to know they are referencing it"). README "Marketing Requests: library matches".
//
//   POST /api/library-match   { sha256 }
//
// Matched by the file's CONTENTS, never its name, type or size (owner, 10 Dec 2026): the SHA-256 of the bytes, compared
// with the stored hash of EVERY version of every asset (not just the current one). Nothing else counts as a match.
//
// Who: the signed-in person's OWN Yondr session. Marketing Requests forwards only the yondr_session cookie (on staging
// also its test session) over its service binding, so every answer is what THIS person may see here, by the same rules
// as the rest of the library (canSee / canDownload in ./assets.js). No token, no shared secret.
// CSRF: X-Yondr-Assets: 1 and Origin = the Marketing Requests site (REQUESTS_URL), accepted on this path only
// (./http.js), or the library's own origin. No CORS is ever sent, so a browser page on Marketing Requests can't read
// the answer; only the Marketing Requests Worker can. Read-only: nothing is written, not even a view count.
//
// Answer:
//   matches: assets the person may see with a version whose SHA-256 is exactly this one: { id, title, variant, type,
//            status, published, current (the match is the asset's current version), link (/a/<id>/<slug>), url,
//            thumb_url (thumbnail, inline view only; null without one), download_url (only when canDownload: never for
//            drafts or items in review) }
//   exists_restricted: true, id: when the exact file IS in the library but on nothing this person may see (a draft,
//            something in review, archived, or with expired rights). Deliberately generic: no title, status, count or
//            thumbnail, so nothing about the asset leaks. The person already holds the file (they hashed it), so "the
//            library has it" tells them nothing about its content; the id is an opaque random string that opens
//            nothing they couldn't open anyway (every route checks canSee), and lets the colleagues working on the
//            request, who may have access, open it.
import { canDownload, canSee } from './assets.js';
import { bad } from './http.js';
import { assetPath } from '../public/js/verticals.js';
import { trimSlashes } from './util.js';

const SHA_RE = /^[0-9a-f]{64}$/;
const MAX_MATCHES = 5;

function view(env, user, a, v, current) {
  const base = trimSlashes(env.APP_URL || 'https://assets.overyondrdev.com');
  const link = assetPath(a);
  const hasThumb = !!(v && (v.thumb_key || v.preview_key || v.original_type === 'image/svg+xml'));
  return {
    id: a.id, title: a.title, variant: a.variant || null, type: a.type, status: a.status, published: a.status === 'published',
    current, link, url: base + link,
    thumb_url: hasThumb ? `${base}/files/a/${a.id}/thumb?v=${encodeURIComponent(a.current_version_id || '')}` : null,
    // Never a file URL for anything that isn't published (canDownload: drafts and items in review, for anyone).
    download_url: canDownload(user, a) ? `${base}/files/a/${a.id}/original?dl=1` : null,
  };
}

/** The answer for this person. Reads only. */
export async function libraryMatch(env, user, body) {
  const sha = String((body && body.sha256) || '').toLowerCase();
  if (!SHA_RE.test(sha)) throw bad('Send the file’s SHA-256 (64 hex characters).');
  // Every version's stored hash, not only the current one.
  const { results: hits } = await env.DB.prepare(
    'SELECT id AS vid, asset_id FROM asset_versions WHERE sha256 = ? ORDER BY created_at DESC LIMIT 50',
  ).bind(sha).all();
  const assets = await loadAssets(env, [...new Set(hits.map((h) => h.asset_id))]);
  const versions = await currentVersions(env, [...assets.values()]);
  const matches = [];
  let hidden = null;
  for (const h of hits) {
    const a = assets.get(h.asset_id);
    if (!a || matches.some((m) => m.id === a.id)) continue;
    const current = a.current_version_id === h.vid;
    if (!canSee(user, a)) { if (!hidden || (current && !hidden.current)) hidden = { id: a.id, current }; continue; }
    matches.push(view(env, user, a, versions.get(a.id), current));
  }
  // Published first, then the current version, then the order found (newest version first).
  matches.sort((x, y) => Number(y.published) - Number(x.published) || Number(y.current) - Number(x.current));
  const out = { matches: matches.slice(0, MAX_MATCHES) };
  if (!matches.length && hidden) Object.assign(out, { exists_restricted: true, id: hidden.id });
  return out;
}

async function loadAssets(env, ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const { results } = await env.DB.prepare(`SELECT * FROM assets WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all();
    for (const a of results) out.set(a.id, a);
  }
  return out;
}

async function currentVersions(env, assets) {
  const ids = assets.map((a) => a.current_version_id).filter(Boolean);
  const out = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const { results } = await env.DB.prepare(`SELECT id, asset_id, thumb_key, preview_key, original_type FROM asset_versions WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all();
    for (const v of results) out.set(v.asset_id, v);
  }
  return out;
}
