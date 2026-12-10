// Assets linked to tasks in Yondr Tasks (tasks.overyondrdev.com; README "Yondr Tasks: linked assets"). Read-only.
//
//   GET /api/linked/assets/<id>          one asset as a task shows it: thumbnail, version, review state, comment count
//   GET /api/linked/assets?q=&limit=     recent assets this person can see (the task's "Link an asset" picker)
//
// Who: the signed-in person's OWN Yondr session. Yondr Tasks forwards only the yondr_session cookie (on staging also its
// test session) over its ASSETS service binding, the pattern Marketing Requests uses for /api/library-match; reads need
// no CSRF header. Every answer follows the library's usual rules for THAT person (canSee / canDownload in ./assets.js):
// an asset they may not see is a 404, exactly as its page would be, and nothing unpublished ever carries a download URL.
// Nothing is written, not even a view count.
//
// The review state comes from where the review lives:
//   1. the asset review in the feedback tool (README "Asset review": In review / Changes requested / Approved, then
//      Published), read AS THE SAME PERSON over the FEEDBACK service binding with the feedback tool's existing
//      `GET /api/reviews` and `GET /api/annotations/counts` (nothing new there); and, when it has no review for the asset
//      or can't be reached,
//   2. this library's own workflow: In review (submitted), Changes requested (returned to the uploader after it was
//      submitted), Approved (published).
// `review.version_id` is the version the state is about; `review.current` says whether that is the asset's current
// version (an approval of v2 is not an approval of v3).
import { canDownload, canSee, isExpired, openForFeedback } from './assets.js';
import { notFound } from './http.js';
import { assetPath } from '../public/js/verticals.js';
import { trimSlashes } from './util.js';
import { isStaging } from './staging.js';

const ID_RE = /^[a-z0-9]{1,40}$/;
const FEEDBACK_ORIGIN = 'https://feedback.overyondrdev.com'; // the host is not used for routing over a binding
const TIMEOUT_MS = 2500;
export const REVIEW_LABEL = { in_review: 'In review', changes_requested: 'Changes requested', approved: 'Approved' };

/** The Cookie header to forward: only the Yondr session (and, on staging, the staging test session). Pure. */
export function forwardCookie(cookieHeader, staging = false) {
  const names = staging ? ['yondr_session', 'yondr_test_session'] : ['yondr_session'];
  return String(cookieHeader || '').split(/;\s*/).filter((c) => names.includes(c.split('=')[0].trim())).join('; ');
}

/** Ask the feedback tool (GET only) as this person; null on any problem. */
async function askFeedback(env, request, path) {
  const binding = env.FEEDBACK;
  const cookie = forwardCookie(request && request.headers.get('cookie'), isStaging(env));
  if (!binding || typeof binding.fetch !== 'function' || !cookie) return null;
  try {
    const res = await binding.fetch(new Request(FEEDBACK_ORIGIN + path, {
      headers: { cookie, accept: 'application/json', 'user-agent': 'yondr-asset-library' }, signal: AbortSignal.timeout(TIMEOUT_MS),
    }));
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch (e) {
    console.error('feedback tool unreachable; library state only', e && e.message);
    return null;
  }
}

/**
 * The review state a task shows. Pure. `fb` = the feedback tool's `review` (or null), `lib` = { status, returnedAt,
 * submittedAt, publishedAt }, `a` = the asset row. Answers { state, label, version_id, current, source, at } or null.
 */
export function reviewState(a, fb, lib = {}) {
  if (fb && typeof fb.state === 'string') {
    // A published review was Approved first: for a task it is the same result.
    const state = fb.state === 'published' ? 'approved' : fb.state;
    if (REVIEW_LABEL[state]) {
      const versionId = (fb.state === 'published' ? fb.published_version : null) || fb.version || a.current_version_id || null;
      return {
        state, label: fb.state === 'published' ? 'Approved (published)' : REVIEW_LABEL[state], version_id: versionId,
        current: !versionId || versionId === a.current_version_id, source: 'review',
        at: (state === 'approved' && fb.approved_at) || fb.updated_at || null,
      };
    }
  }
  const cur = a.current_version_id || null;
  if (a.status === 'review') return { state: 'in_review', label: 'In review', version_id: cur, current: true, source: 'library', at: lib.submittedAt || a.submitted_at || null };
  if (a.status === 'published' || (a.status === 'archived' && a.published_at)) {
    return { state: 'approved', label: 'Approved (published)', version_id: cur, current: true, source: 'library', at: a.published_at || null };
  }
  if (a.status === 'draft' && lib.returnedAt && (!a.submitted_at || lib.returnedAt >= a.submitted_at)) {
    return { state: 'changes_requested', label: 'Changes requested', version_id: cur, current: true, source: 'library', at: lib.returnedAt };
  }
  return null;
}

function base(env) { return trimSlashes(env.APP_URL || 'https://assets.overyondrdev.com'); }
function thumbOf(env, a, v) {
  const has = !!(v && (v.thumb_key || v.preview_key || v.original_type === 'image/svg+xml'));
  return has ? `${base(env)}/files/a/${a.id}/thumb?v=${encodeURIComponent(a.current_version_id || '')}` : null;
}

/** GET /api/linked/assets/<id> for this person. */
export async function linkedAsset(env, user, request, id) {
  if (!ID_RE.test(String(id || ''))) throw notFound('That asset doesn\'t exist, or isn\'t available to you.');
  const a = await env.DB.prepare('SELECT * FROM assets WHERE id = ?').bind(id).first();
  if (!a || !canSee(user, a)) throw notFound('That asset doesn\'t exist, or isn\'t available to you.');
  const [cur, count, returned] = await env.DB.batch([
    env.DB.prepare('SELECT id, version, thumb_key, preview_key, original_type, created_at FROM asset_versions WHERE id = ?').bind(a.current_version_id || ''),
    env.DB.prepare('SELECT COUNT(*) AS n FROM asset_versions WHERE asset_id = ?').bind(a.id),
    env.DB.prepare("SELECT at FROM audit WHERE target = ? AND action = 'asset.return' ORDER BY id DESC LIMIT 1").bind(a.id),
  ]);
  const v = cur.results[0] || null;
  const q = `project=assets&asset=${encodeURIComponent(a.id)}`;
  const [fb, counts] = await Promise.all([askFeedback(env, request, `/api/reviews?${q}`), askFeedback(env, request, `/api/annotations/counts?${q}`)]);
  const review = reviewState(a, fb && fb.review, { returnedAt: returned.results[0] ? returned.results[0].at : null });
  // Comment counts: only for people who see everyone's comments (the feedback tool answers scope 'all'); else null.
  const c = counts && counts.scope === 'all' && counts.counts ? counts.counts[a.id] || { total: 0, open: 0 } : null;
  const link = assetPath(a);
  return {
    asset: {
      id: a.id, title: a.title, variant: a.variant || null, type: a.type, status: a.status, published: a.status === 'published',
      feedback_open: openForFeedback(a), expired: isExpired(a),
      link, url: base(env) + link,
      // The review viewer is on the asset page, under its title.
      review_url: `${base(env)}${link}#review`,
      thumb_url: thumbOf(env, a, v),
      version: v ? { id: v.id, number: v.version, count: count.results[0] ? count.results[0].n : 1, at: v.created_at } : null,
      review,
      comments: c ? { total: Number(c.total) || 0, open: Number(c.open) || 0 } : null,
      // Never for drafts or items in review (canDownload), for anyone.
      download_url: canDownload(user, a) ? `${base(env)}/files/a/${a.id}/original?dl=1` : null,
    },
    review_reachable: !!fb,
  };
}

/** GET /api/linked/assets?q=&limit= : recently changed assets this person can see, newest first. */
export async function recentAssets(env, user, url) {
  const q = String(url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 80);
  const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '20', 10) || 20, 1), 40);
  const args = [];
  let where = "a.status IN ('published', 'draft', 'review')";
  if (q) { where += ' AND (LOWER(a.title) LIKE ? OR a.id = ?)'; args.push(`%${q.replace(/[%_]/g, '')}%`, q); }
  const { results } = await env.DB.prepare(`SELECT a.*, v.version AS vnum, v.thumb_key, v.preview_key, v.original_type FROM assets a
    LEFT JOIN asset_versions v ON v.id = a.current_version_id WHERE ${where} ORDER BY COALESCE(a.updated_at, a.created_at) DESC LIMIT 300`).bind(...args).all();
  const out = [];
  for (const a of results) {
    if (!canSee(user, a)) continue; // the same rule as everywhere else
    const link = assetPath(a);
    out.push({ id: a.id, title: a.title, variant: a.variant || null, type: a.type, status: a.status, feedback_open: openForFeedback(a),
      link, url: base(env) + link, thumb_url: thumbOf(env, a, a), version_number: a.vnum || null });
    if (out.length >= limit) break;
  }
  return { assets: out };
}
