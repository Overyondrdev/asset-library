// The Yondr home's hub (overyondrdev.com, handbook 02 "Hub API"): what the Asset Library tells the Dev Portal about one
// person.
//
//   GET /api/hub/summary   { portal, role, unread, counts, needs_you: [item] (≤ 10), recent: [item] (≤ 6) }
//   GET /api/hub/search?q= { results: [{ type, id, title, subtitle, url }] (≤ 8) }
//   item = { id, kind, title, url, stage, label, at, from?, action? }
//
// Reachable ONLY through the named entrypoint `Hub` (src/index.js exports it): Cloudflare routes the public hostname to
// the default export, so only a Worker with a service binding { entrypoint: "Hub" } can call it; the public /api/hub/*
// answers 404. The Dev Portal forwards the person's own yondr_session and nothing else, so this answers as that person
// with the library's usual rules (canSee; Viewers never see drafts unless open for feedback). Read only.
import { atLeast, currentUser, roleOf } from './auth.js';
import { canSee, catalog } from './assets.js';
import { COMMON } from './http.js';
import { ensureSchemaSoft } from './schema.js';
import { assetPath } from '../public/js/verticals.js';

export const HUB_PREFIX = '/api/hub/';
/** The URL without trailing slashes (a loop, not a regex: no slow backtracking on odd input). */
const noSlash = (u) => { let s = String(u); while (s.endsWith('/')) s = s.slice(0, -1); return s; };
const MAX = 10;
const base = (env) => noSlash(env.APP_URL || 'https://assets.overyondrdev.com');
const TYPE_WORDS = { photo: 'Photo', logo: 'Logo', icon: 'Icon', font: 'Font', template: 'Template', document: 'Document', video: 'Video', graphic: 'Graphic', product: 'Product' };
const typeWord = (t) => TYPE_WORDS[t] || (t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Asset');
const titleOf = (a) => [a.title, a.variant].filter(Boolean).join(' · ');

/** What needs this person, what is new for them, and their counts. */
export async function hubSummary(env, user) {
  const needs = [];
  const counts = {};
  if (atLeast(user, 'admin')) {
    // Brand admins and owners: assets submitted for review, oldest first (they approve or return them).
    const { results } = await env.DB.prepare("SELECT id, title, variant, type, created_by, submitted_at, updated_at FROM assets WHERE status = 'review' ORDER BY COALESCE(submitted_at, updated_at) LIMIT 50").all();
    counts.review = results.length;
    for (const a of results) needs.push({ id: a.id, kind: 'asset_review', title: titleOf(a), url: base(env) + assetPath(a), stage: 'review', label: `${typeWord(a.type)} waiting for approval`, action: 'Review', at: a.submitted_at || a.updated_at, from: a.created_by });
    const { results: reqs } = await env.DB.prepare("SELECT id, what, email, needed_by, created_at FROM requests WHERE status = 'open' ORDER BY created_at LIMIT 20").all();
    counts.open_requests = reqs.length;
    for (const r of reqs) needs.push({ id: `request-${r.id}`, kind: 'library_request', title: r.what, url: `${base(env)}/requests`, stage: 'request', label: 'Asked for in the library', action: 'Open', at: r.created_at, due: r.needed_by || null, from: r.email });
  }
  if (atLeast(user, 'contributor')) {
    const r = await env.DB.prepare("SELECT SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS drafts, SUM(CASE WHEN status = 'review' THEN 1 ELSE 0 END) AS review FROM assets WHERE created_by = ?").bind(user.email).first();
    counts.my_drafts = (r && r.drafts) || 0;
    counts.my_review = (r && r.review) || 0;
  }
  // New in the library for this person: published (or open for feedback) in the last 21 days, that they may see.
  const since = new Date(Date.now() - 21 * 864e5).toISOString();
  const { results: fresh } = await env.DB.prepare(`SELECT id, title, variant, type, status, feedback_open, created_by, rights_expires, published_at, updated_at FROM assets
    WHERE (status = 'published' AND published_at >= ?) OR (status = 'draft' AND feedback_open = 1 AND updated_at >= ?) ORDER BY COALESCE(published_at, updated_at) DESC LIMIT 40`).bind(since, since).all();
  const recent = fresh.filter((a) => canSee(user, a)).slice(0, 6).map((a) => ({
    id: a.id, kind: a.status === 'published' ? 'published' : 'open_for_feedback', title: titleOf(a), url: base(env) + assetPath(a),
    stage: a.status === 'published' ? 'library' : 'review', label: a.status === 'published' ? `${typeWord(a.type)} · published` : 'Open for your feedback', at: a.published_at || a.updated_at,
  }));
  counts.needs_you = needs.length;
  counts.recent = recent.length;
  return { portal: 'assets', role: user.role, unread: 0, counts, needs_you: needs.slice(0, MAX), recent };
}

/** Assets this person may browse whose title, variant, tags or family match. ≤ 8, featured first. */
export async function hubSearch(env, user, q) {
  const text = String(q || '').trim().toLowerCase().slice(0, 100);
  if (text.length < 2) return { results: [] };
  const words = text.split(/\s+/).filter(Boolean);
  const all = await catalog(env, user, 'browse');
  const hay = (a) => [a.title, a.variant, a.family, a.type, a.description, ...(a.tags || [])].filter(Boolean).join(' ').toLowerCase();
  return {
    results: all.filter((a) => { const h = hay(a); return words.every((w) => h.includes(w)); }).slice(0, 8).map((a) => ({
      type: 'asset', id: a.id, title: titleOf(a), url: base(env) + assetPath(a),
      subtitle: `${typeWord(a.type)}${a.feedback_open ? ' · open for feedback' : ''}`,
    })),
  };
}

const answer = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...COMMON, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store' } });

/** The `Hub` entrypoint: sign-in from the forwarded cookie, GET on two paths only, everything else 404. */
export async function hubFetch(request, env) {
  const url = new URL(request.url);
  if (request.method !== 'GET' || !['/api/hub/summary', '/api/hub/search'].includes(url.pathname)) return answer({ error: 'Not found.' }, 404);
  try {
    const user = await currentUser(request, env).catch(() => null);
    if (!user) return answer({ error: 'Please sign in with your Yondr Google account.' }, 401);
    await ensureSchemaSoft(env.DB);
    user.role = await roleOf(env, user.email);
    if (url.pathname === '/api/hub/summary') return answer(await hubSummary(env, user));
    return answer(await hubSearch(env, user, url.searchParams.get('q') || ''));
  } catch (e) {
    console.error('hub failed', url.pathname, e && e.stack);
    return answer({ error: 'Something went wrong.' }, 500);
  }
}

export const Hub = { fetch: (request, env) => hubFetch(request, env) };
