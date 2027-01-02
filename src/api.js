// The JSON API under /api/* (every route needs a signed-in person; state changes also pass the CSRF rule in
// ./http.js). Roles are checked inside each module.
import * as A from './assets.js';
import * as H from './history.js';
import { changeOrder, getOrder } from './deckorder.js';
import { atLeast } from './auth.js';
import { bad, forbidden, HttpError, json, readJson } from './http.js';
import * as G from './guidelines.js';
import * as L from './library.js';
import * as M from './mine.js';
import { findRendition, getOrCreateRendition, normalizeParams, outputSize, renditionName, transformInput } from './render.js';
import { bell, emailEnabled, emailSettings, markRead, setEmailSettings, unreadCount } from './notify.js';
import { getSettings, SETTINGS, setSetting } from './settings.js';
import { abortUpload, completeUpload, putPart, putSingle, startUpload } from './uploads.js';
import { isStaging } from './staging.js';
import { opsUsage, usageNow } from './usage.js';
import { COMMON } from './http.js';
import { trimSlashes } from './util.js';
import { opsRoles } from './ops-roles.js';
import { tourGet, tourSave } from './tour.js';
import { libraryMatch } from './library-match.js';
import { linkedAsset, recentAssets } from './linked.js';
import { disposition, FILE_CSP } from './files.js';

async function me(env, user, ctx) {
  const p = L.touchSeen(env, user).catch(() => {});
  if (ctx && ctx.waitUntil) ctx.waitUntil(p); else await p;
  const settings = await getSettings(env);
  const out = {
    email: user.email, name: user.name, role: user.role, counts: { notifications: await unreadCount(env, user).catch(() => 0) },
    // owner_only_management stays for pages opened before Dec 2026; asset_managers: 'admins' | 'owners'.
    settings: { require_review: settings.require_review === 1, asset_managers: settings.asset_managers === 1 ? 'owners' : 'admins', owner_only_management: settings.asset_managers === 1 },
    links: { marketing_requests: trimSlashes(env.REQUESTS_URL || 'https://requests.overyondrdev.com') },
    staging: isStaging(env),
  };
  if (atLeast(user, 'contributor')) {
    const r = await env.DB.prepare("SELECT SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS drafts, SUM(CASE WHEN status = 'review' THEN 1 ELSE 0 END) AS review FROM assets WHERE created_by = ?").bind(user.email).first();
    out.counts.my_drafts = r.drafts || 0; out.counts.my_review = r.review || 0;
  }
  // Everything in review: Reviewers and Contributors see it too (src/assets.js canSee).
  if (atLeast(user, 'reviewer')) out.counts.in_review = (await env.DB.prepare("SELECT COUNT(*) AS n FROM assets WHERE status = 'review'").first()).n;
  // What they were asked to review (e.g. the asset they requested): everyone.
  out.counts.to_review = (await env.DB.prepare("SELECT COUNT(*) AS n FROM assets WHERE status = 'review' AND reviewers LIKE ?").bind(`%\"${user.email}\"%`).first()).n;
  if (atLeast(user, 'admin')) {
    const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM assets WHERE status = 'review'").first();
    const q = await env.DB.prepare("SELECT COUNT(*) AS n FROM requests WHERE status IN ('open', 'in_progress')").first();
    out.counts.review = r.n; out.counts.open_requests = q.n;
    out.usage = await usageNow(env, settings);
  }
  return out;
}

/** Is email on? (No secrets: only whether the key is set.) */
function emailStatus(env) {
  if (isStaging(env)) return { on: false, staging: true, from: env.MAIL_FROM || 'assets@overyondrdev.com' };
  return { on: emailEnabled(env), switched_on: env.EMAIL_ENABLED === 'on', key_set: !!env.RESEND_API_KEY, from: env.MAIL_FROM || 'assets@overyondrdev.com' };
}

/** GET /api/assets/:id/render?…  → the image, or with info=1 → JSON (size, cached, usage). */
async function render(request, env, user, id, ctx) {
  const url = new URL(request.url);
  const a = await A.loadVisible(env, user, id);
  if (!A.canDownload(user, a)) throw forbidden('This draft isn\'t approved for use yet, so it can\'t be downloaded.');
  const v = await A.loadVersion(env, a);
  const p = normalizeParams(url.searchParams, a);
  const size = outputSize(v.width, v.height, p);
  if (url.searchParams.get('info') === '1') {
    const input = transformInput(v);
    const { row } = await findRendition(env, v.id, p);
    const u = await usageNow(env);
    return json({ width: size.width, height: size.height, cached: !!row, bytes: row ? row.size : null, available: !input.problem, reason: input.problem || null, capped: u.capped && !row, upscaled: !!(v.width && size.width > v.width) });
  }
  const r = await getOrCreateRendition(env, user, a, v, p);
  const preset = (url.searchParams.get('preset') || '').slice(0, 40) || null;
  const log = L.logDownload(env, user, a, { kind: preset ? 'preset' : 'custom', preset, version_id: v.id, format: p.fmt, width: r.row.width, height: r.row.height, bytes: r.row.size });
  if (ctx && ctx.waitUntil) ctx.waitUntil(log.catch(() => {})); else await log;
  const headers = {
    ...COMMON, 'content-type': r.row.content_type, 'content-security-policy': FILE_CSP, 'cache-control': 'private, no-store',
    'content-disposition': disposition('attachment', renditionName(a, p, { width: r.row.width, height: r.row.height })),
    'x-rendition': r.created ? 'new' : 'cached', 'content-length': String(r.row.size),
  };
  return new Response(r.created ? r.bytes : r.object.body, { headers });
}

export async function handleApi(request, env, ctx, route, user) {
  const method = request.method;
  const seg = route.split('/').filter(Boolean);
  const body = () => readJson(request);
  const url = new URL(request.url);
  const R = (m, pattern) => method === m && pattern.test(route);
  try {
    if (R('GET', /^me$/)) return json(await me(env, user, ctx));
    // The tour: which version this person has seen (src/tour.js; CSRF is checked before handleApi).
    if (R('GET', /^tour$/)) { const r = await tourGet(env.DB, user.email, request.url); return json(r.body, r.status); }
    if (R('POST', /^tour$/)) { const r = await tourSave(env.DB, user.email, await body()); return json(r.body, r.status); }
    // Notifications (the bell) and Email settings (src/notify.js; the email rule, handbook 06).
    if (R('GET', /^notifications$/)) return json(await bell(env, user));
    if (R('POST', /^notifications\/read$/)) return json(await markRead(env, user, await body()));
    if (R('GET', /^email-settings$/)) return json(await emailSettings(env, user));
    if (R('PATCH', /^email-settings$/)) { const r = await setEmailSettings(env, user, await body()); if (r.error) throw bad(r.error); return json(r); }
    if (R('GET', /^catalog$/)) {
      const scope = url.searchParams.get('scope') === 'manage' ? 'manage' : 'browse';
      const [assets, collections] = await Promise.all([A.catalog(env, user, scope, url.searchParams.get('vertical') || ''), L.listCollections(env, user)]);
      return json({ assets, collections, scope });
    }
    // Assets
    if (R('POST', /^assets$/)) return json(await A.createAsset(env, user, await body(), ctx), 201);
    if (R('POST', /^assets\/bulk$/)) return json(await A.bulk(env, user, await body(), ctx));
    if (R('POST', /^assets\/featured$/)) return json(await A.setFeatured(env, user, await body()));
    // Manage asset (Brand admins and owners; src/assets.js canManage)
    if (method === 'GET' && seg[0] === 'manage' && seg[1] === 'assets' && seg[2] && seg.length === 3) return json(await A.manageDetail(env, user, seg[2], ctx));
    if (R('POST', /^uploads\/check$/)) { if (!atLeast(user, 'contributor')) throw forbidden(); return json(await A.checkHashes(env, user, (await body()).hashes)); }
    if (seg[0] === 'assets' && seg[1]) {
      const id = seg[1];
      if (seg.length === 2 && method === 'GET') return json(await A.detail(env, user, id, ctx));
      // The asset's full history (Brand admins and owners; src/history.js).
      if (seg.length === 3 && seg[2] === 'history' && method === 'GET') return json(await H.history(env, user, id));
      if (seg.length === 2 && method === 'PATCH') return json(await A.updateAsset(env, user, id, await body()));
      if (seg[2] === 'status' && method === 'POST') return json(await A.changeStatus(env, user, id, await body(), ctx));
      if (seg[2] === 'render' && method === 'GET') return await render(request, env, user, id, ctx);
      // Slide order during a deck's review and its log (src/deckorder.js).
      if (seg[2] === 'order' && seg.length === 3 && method === 'GET') return json(await getOrder(env, user, id, new URL(request.url).searchParams.get('version')));
      if (seg[2] === 'order' && seg.length === 3 && method === 'POST') return json(await changeOrder(env, user, id, await body()));
      if (seg[2] === 'guidelines' && seg.length === 3 && method === 'GET') return json(await G.guidelinesFor(env, user, id));
      if (seg[2] === 'versions' && seg.length === 3 && method === 'POST') return json(await A.newVersion(env, user, id, await body()), 201);
      if (seg[2] === 'versions' && seg[4] === 'restore' && method === 'POST') return json(await A.restoreVersion(env, user, id, seg[3]));
      if (seg[2] === 'versions' && seg[4] === 'derivatives' && method === 'POST') return json(await A.attachDerivatives(env, user, id, seg[3], await body()));
      if (seg[2] === 'versions' && seg[4] === 'pages' && method === 'POST') return json(await A.attachPages(env, user, id, seg[3], await body()));
      if (seg[2] === 'versions' && seg[4] === 'master' && method === 'POST') return json(await A.serverMaster(env, user, id, seg[3]));
      if (seg[2] === 'files' && seg.length === 3 && method === 'POST') return json(await A.addFile(env, user, id, await body()), 201);
      if (seg[2] === 'files' && seg[4] === 'archive' && method === 'POST') return json(await A.archiveFile(env, user, id, seg[3]));
    }
    // Uploads
    if (seg[0] === 'uploads') {
      if (!atLeast(user, 'contributor')) throw forbidden('Ask a Brand admin to make you a Contributor to upload.');
      if (seg.length === 1 && method === 'POST') return json(await startUpload(env, user, await body()), 201);
      if (seg.length === 2 && method === 'PUT') return json(await putSingle(env, user, seg[1], request));
      if (seg[2] === 'parts' && seg.length === 4 && method === 'PUT') return json(await putPart(env, user, seg[1], seg[3], request));
      if (seg[2] === 'complete' && method === 'POST') return json(await completeUpload(env, user, seg[1], await request.json().catch(() => ({}))));
      if (seg[2] === 'abort' && method === 'POST') return json(await abortUpload(env, user, seg[1]));
    }
    // Collections
    if (R('GET', /^collections$/)) return json({ collections: await L.listCollections(env, user) });
    if (R('POST', /^collections$/)) return json(await L.createCollection(env, user, await body()), 201);
    if (seg[0] === 'collections' && seg.length === 2 && method === 'PATCH') return json(await L.updateCollection(env, user, seg[1], await body()));
    // Personal collections (each person's own)
    if (R('GET', /^my\/collections$/)) return json({ collections: await M.listMine(env, user) });
    if (R('POST', /^my\/collections$/)) return json(await M.createMine(env, user, await body()), 201);
    if (seg[0] === 'my' && seg[1] === 'collections' && seg[2]) {
      if (seg.length === 3 && method === 'PATCH') return json(await M.updateMine(env, user, seg[2], await body()));
      if (seg[3] === 'items' && seg.length === 4 && method === 'POST') return json(await M.addToMine(env, user, seg[2], await body()));
      if (seg[3] === 'items' && seg[4] === 'remove' && method === 'POST') return json(await M.removeFromMine(env, user, seg[2], await body()));
    }
    // Brand guidelines (owners edit; everyone reads them per asset above)
    if (R('GET', /^guidelines$/)) return json({ guidelines: await G.listGuidelines(env, user) });
    if (R('POST', /^guidelines$/)) return json(await G.createGuideline(env, user, await body()), 201);
    if (seg[0] === 'guidelines' && seg.length === 2 && method === 'PATCH') return json(await G.updateGuideline(env, user, seg[1], await body()));
    // Downloads, searches
    if (R('GET', /^downloads\/mine$/)) return json({ downloads: await L.myDownloads(env, user) });
    if (R('POST', /^downloads$/)) return json(await L.recordClientDownload(env, user, await body()));
    if (R('POST', /^searches$/)) return json(await L.recordSearch(env, await body()));
    // Requests
    if (R('GET', /^requests$/)) return json({ requests: await L.listRequests(env, user, url.searchParams.get('scope')) });
    if (R('POST', /^requests$/)) return json(await L.createRequest(env, user, await body(), ctx), 201);
    if (seg[0] === 'requests' && seg.length === 2 && method === 'PATCH') return json(await L.updateRequest(env, user, seg[1], await body(), ctx));
    // Insights, people, settings
    if (R('GET', /^insights$/)) return json(await L.insights(env, user, url.searchParams.get('days')));
    // Roles from Yondr Ops: owners only, their own session (./ops-roles.js)
    if (seg[0] === 'ops' && seg[1] === 'roles' && seg.length === 2) return json(await opsRoles(request, env, user));
    // The feedback tool asks, as the person (their own session over its service binding; no token), which role they have
    // here, to decide whether they see everyone's comments pinned to the library's assets (Brand admins and owners).
    // Only the role of the session that asks; nothing else.
    if (seg[0] === 'ops' && seg[1] === 'my-role' && seg.length === 2 && method === 'GET') return json({ portal: 'assets', role: user.role });
    // Marketing Requests asks, as the person, whether this exact file (by its contents' SHA-256) is already in the library
    // (./library-match.js): only what they may see; read-only.
    if (R('POST', /^library-match$/)) return json(await libraryMatch(env, user, await body()));
    // Yondr Tasks shows assets linked to tasks, asked as the person over its service binding (./linked.js): only what they
    // may see here; read-only.
    if (R('GET', /^linked\/assets$/)) return json(await recentAssets(env, user, url));
    if (seg[0] === 'linked' && seg[1] === 'assets' && seg.length === 3 && method === 'GET') return json(await linkedAsset(env, user, request, seg[2]));
    if (R('GET', /^people$/)) return json(await L.listPeople(env, user));
    if (R('POST', /^people$/)) return json(await L.setRole(env, user, await body()));
    if (R('POST', /^people\/remove$/)) return json(await L.removeRole(env, user, await body()));
    if (R('GET', /^settings$/)) {
      if (!atLeast(user, 'admin')) throw forbidden('Settings are for Brand admins and owners.');
      const [values, usage, ops, audit] = await Promise.all([
        getSettings(env), usageNow(env), opsUsage(env),
        env.DB.prepare('SELECT at, actor, action, target, detail FROM audit ORDER BY id DESC LIMIT 60').all(),
      ]);
      return json({ values, defs: SETTINGS, usage, ops, audit: audit.results, can_edit: user.role === 'owner', email: emailStatus(env) });
    }
    if (R('PATCH', /^settings$/)) {
      if (user.role !== 'owner') throw forbidden('Only owners can change settings.');
      const b = await body();
      const r = await setSetting(env, user, String(b.key || ''), b.value);
      if (r.error) throw bad(r.error);
      return json({ ok: true, value: r.value });
    }
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
    throw e;
  }
}
