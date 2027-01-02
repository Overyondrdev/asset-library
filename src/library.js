// Collections, download history, searches, "Can't find it?" requests, Insights and People & roles.
import { atLeast, ownerList, RANK } from './auth.js';
import { canDownload, canSee, loadAsset, openForFeedback } from './assets.js';
import { bad, forbidden, notFound } from './http.js';
import { notifyNewRequest, notifyRequestAnswered } from './notify.js';
import { audit, EMAIL_RE, newId, nowIso, parseJson, slugify, str, trimSlashes } from './util.js';

// ---------- collections ----------
export async function listCollections(env, user) {
  const rows = (await env.DB.prepare('SELECT * FROM collections WHERE archived_at IS NULL ORDER BY featured DESC, sort, name').all()).results;
  const counts = new Map();
  const visible = (await env.DB.prepare('SELECT ac.collection_id, a.id, a.status, a.feedback_open, a.created_by, a.rights_expires, a.current_version_id, a.is_vector, a.type, a.best_on, v.thumb_key FROM asset_collections ac JOIN assets a ON a.id = ac.asset_id LEFT JOIN asset_versions v ON v.id = a.current_version_id ORDER BY a.featured DESC, a.sort, a.download_count DESC').all()).results;
  const covers = new Map();
  for (const r of visible) {
    if ((r.status !== 'published' && !openForFeedback(r)) || !canSee(user, r)) continue;
    counts.set(r.collection_id, (counts.get(r.collection_id) || 0) + 1);
    if (!covers.has(r.collection_id) && r.thumb_key) covers.set(r.collection_id, { id: r.id, v: r.current_version_id, type: r.type, vector: !!r.is_vector, best_on: parseJson(r.best_on, []) });
  }
  return rows.map((c) => ({
    id: c.id, slug: c.slug, name: c.name, description: c.description, type_hint: c.type_hint, featured: !!c.featured,
    folder_match: parseJson(c.folder_match, []), rights_default: c.rights_default, people_note_default: c.people_note_default,
    minors_default: !!c.minors_default, sort: c.sort, count: counts.get(c.id) || 0,
    cover: c.cover_asset_id ? { id: c.cover_asset_id } : covers.get(c.id) || null,
  }));
}

function collectionFields(b) {
  const f = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  if (has('name')) { f.name = str(b.name, 100); if (!f.name) throw bad('Give the collection a name.'); }
  if (has('description')) f.description = str(b.description, 1000);
  if (has('type_hint')) f.type_hint = str(b.type_hint, 24) || null;
  if (has('featured')) f.featured = b.featured ? 1 : 0;
  if (has('sort')) f.sort = Number.isInteger(b.sort) ? b.sort : 0;
  if (has('folder_match')) f.folder_match = JSON.stringify((Array.isArray(b.folder_match) ? b.folder_match : []).map((x) => str(x, 200)).filter(Boolean).slice(0, 20));
  if (has('rights_default')) f.rights_default = str(b.rights_default, 1000);
  if (has('people_note_default')) f.people_note_default = str(b.people_note_default, 500);
  if (has('minors_default')) f.minors_default = b.minors_default ? 1 : 0;
  if (has('cover_asset_id')) f.cover_asset_id = str(b.cover_asset_id, 20) || null;
  return f;
}

export async function createCollection(env, user, b) {
  if (!atLeast(user, 'contributor')) throw forbidden('Contributors and Brand admins can create collections.');
  const f = collectionFields({ ...b, name: b.name ?? '' });
  let slug = slugify(b.slug || f.name, 60);
  if (await env.DB.prepare('SELECT 1 FROM collections WHERE slug = ?').bind(slug).first()) slug = `${slug}-${newId(4)}`;
  const id = newId(10); const now = nowIso();
  const row = { description: '', folder_match: '[]', ...f, id, slug, created_by: user.email, created_at: now, updated_at: now };
  await env.DB.prepare(`INSERT INTO collections (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
  await audit(env.DB, user.email, 'collection.create', id, { name: row.name });
  return { id, slug };
}

export async function updateCollection(env, user, id, b) {
  if (!atLeast(user, 'admin')) throw forbidden('Only Brand admins can change collections.');
  const c = await env.DB.prepare('SELECT * FROM collections WHERE id = ?').bind(String(id)).first();
  if (!c) throw notFound('Collection not found.');
  const f = collectionFields(b);
  if (b.archive === true) f.archived_at = nowIso();
  if (!Object.keys(f).length) throw bad('Nothing to change.');
  f.updated_at = nowIso();
  await env.DB.prepare(`UPDATE collections SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(f), c.id).run();
  await audit(env.DB, user.email, b.archive ? 'collection.archive' : 'collection.edit', c.id, { fields: Object.keys(f) });
  return { ok: true };
}

// ---------- downloads ----------
export async function logDownload(env, user, a, d) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO downloads (asset_id, version_id, email, kind, preset, format, width, height, bytes, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(a.id, d.version_id || a.current_version_id || null, user.email, d.kind, d.preset || null, d.format || null, d.width || null, d.height || null, d.bytes || null, nowIso()),
    env.DB.prepare('UPDATE assets SET download_count = download_count + 1 WHERE id = ?').bind(a.id),
  ]);
}

/** Downloads made in the browser (vector rasterising): logged by the page afterwards. */
export async function recordClientDownload(env, user, b) {
  const a = await loadAsset(env, str(b.asset_id, 20));
  if (!a || !canDownload(user, a)) throw notFound('Asset not found.');
  const kind = ['preset', 'custom', 'original', 'file', 'zip'].includes(b.kind) ? b.kind : 'custom';
  const n = (v) => (Number.isInteger(v) && v > 0 && v < 100000 ? v : null);
  await logDownload(env, user, a, { kind, preset: str(b.preset, 40) || null, format: str(b.format, 20) || null, width: n(b.width), height: n(b.height), bytes: Number.isInteger(b.bytes) ? b.bytes : null });
  return { ok: true };
}

export async function myDownloads(env, user) {
  const rows = (await env.DB.prepare('SELECT d.id, d.asset_id, d.kind, d.preset, d.format, d.width, d.height, d.bytes, d.at, a.title, a.type, a.status, a.created_by, a.rights_expires, a.current_version_id, a.is_vector, v.thumb_key FROM downloads d LEFT JOIN assets a ON a.id = d.asset_id LEFT JOIN asset_versions v ON v.id = a.current_version_id WHERE d.email = ? ORDER BY d.at DESC LIMIT 300').bind(user.email).all()).results;
  return rows.map((r) => ({
    id: r.id, asset_id: r.asset_id, kind: r.kind, preset: r.preset, format: r.format, width: r.width, height: r.height, bytes: r.bytes, at: r.at,
    title: r.title || 'Removed asset', type: r.type, v: r.current_version_id, is_vector: !!r.is_vector, has_thumb: !!r.thumb_key,
    available: !!(r.title && canSee(user, r)),
  }));
}

// ---------- searches ----------
export async function recordSearch(env, b) {
  const q = str(b.q, 120).toLowerCase().replace(/\s+/g, ' ');
  const n = Number(b.results);
  if (q.length < 2 || !Number.isInteger(n) || n < 0) return { ok: false };
  await env.DB.prepare('INSERT INTO searches (q, results, at) VALUES (?, ?, ?)').bind(q, Math.min(n, 100000), nowIso()).run();
  return { ok: true };
}

// ---------- requests ("Can't find it?") ----------
const REQ_STATUSES = ['open', 'in_progress', 'done', 'declined'];
export async function createRequest(env, user, b, ctx) {
  const what = str(b.what, 300);
  if (what.length < 3) throw bad('Say what you need (a few words is fine).');
  const needed = str(b.needed_by, 10);
  if (needed && !/^\d{4}-\d{2}-\d{2}$/.test(needed)) throw bad('"Needed by" must be a date.');
  const now = nowIso();
  const details = str(b.details, 3000);
  const r = await env.DB.prepare('INSERT INTO requests (what, details, asset_type, needed_by, search_q, email, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(what, details, str(b.asset_type, 24) || null, needed || null, str(b.search_q, 120) || null, user.email, user.name || null, now, now).first();
  await notifyNewRequest(env, ctx, user, { id: r.id, what, details, needed_by: needed || null });
  return { id: r.id, marketing_request_url: marketingRequestUrl(env, { what, asset_type: str(b.asset_type, 24) || null }) };
}

// Marketing Requests (requests.overyondrdev.com). Requests stay in this library's own queue (Brand admins answer them
// here). When the asset has to be MADE, people continue in Marketing Requests: there is no safe server-to-server path
// (no service binding or internal API there; its API takes only the person's own session with its CSRF rule), so the
// library links to a new request of the closest type instead, with the title in the address. A Brand admin can note
// the Marketing Requests ref on the library request (forwarded_to / forwarded_ref).
export const MR_TYPES = { photo: 'photography', product: 'photography', video: 'video', icon: 'graphic_design', template: 'brand_assets', document: 'brand_assets' };
export function marketingRequestUrl(env, r) {
  const base = trimSlashes(env.REQUESTS_URL || 'https://requests.overyondrdev.com');
  const type = MR_TYPES[r.asset_type] || 'brand_assets';
  return `${base}/new/${type}?title=${encodeURIComponent(String(r.what || '').slice(0, 160))}`;
}

export async function listRequests(env, user, scope) {
  const all = scope === 'all' && atLeast(user, 'admin');
  const rows = all
    ? (await env.DB.prepare('SELECT * FROM requests ORDER BY CASE status WHEN \'open\' THEN 0 WHEN \'in_progress\' THEN 1 ELSE 2 END, created_at DESC LIMIT 500').all()).results
    : (await env.DB.prepare('SELECT * FROM requests WHERE email = ? ORDER BY created_at DESC LIMIT 200').bind(user.email).all()).results;
  return rows.map((r) => ({ ...r, marketing_request_url: marketingRequestUrl(env, r) }));
}

/** Add someone to an asset's reviewers (once), audited. */
export async function addReviewer(env, user, assetId, email) {
  const a = await loadAsset(env, assetId);
  if (!a || !email) return;
  const list = parseJson(a.reviewers, []);
  if (list.includes(email)) return;
  list.push(email);
  await env.DB.prepare('UPDATE assets SET reviewers = ? WHERE id = ?').bind(JSON.stringify(list.slice(0, 20)), a.id).run();
  await audit(env.DB, user.email, 'asset.reviewer_add', a.id, { email, why: 'requested it' });
}

export async function updateRequest(env, user, id, b, ctx) {
  if (!atLeast(user, 'admin')) throw forbidden('Only Brand admins can answer requests.');
  const r = await env.DB.prepare('SELECT * FROM requests WHERE id = ?').bind(Number(id)).first();
  if (!r) throw notFound('Request not found.');
  const sets = {};
  if (b.status != null) { if (!REQ_STATUSES.includes(b.status)) throw bad('Unknown status.'); sets.status = b.status; }
  if (b.response != null) sets.response = str(b.response, 2000);
  if (b.asset_id != null) sets.asset_id = str(b.asset_id, 20) || null;
  if (b.forwarded_ref != null) {
    sets.forwarded_ref = str(b.forwarded_ref, 40).toUpperCase() || null;
    if (sets.forwarded_ref && !/^MR-\d{1,8}$/.test(sets.forwarded_ref)) throw bad('A Marketing Requests ref looks like MR-1042.');
    sets.forwarded_to = sets.forwarded_ref ? 'marketing-requests' : null;
  }
  if (!Object.keys(sets).length) throw bad('Nothing to change.');
  sets.handled_by = user.email; sets.updated_at = nowIso();
  await env.DB.prepare(`UPDATE requests SET ${Object.keys(sets).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(sets), r.id).run();
  // The person who asked for it reviews the asset that answers their request (owner, 31 Dec 2026).
  if (sets.asset_id) await addReviewer(env, user, sets.asset_id, r.email);
  await audit(env.DB, user.email, 'request.update', r.id, { status: sets.status, forwarded_ref: sets.forwarded_ref });
  // Tell the requester when there is a new reply, or the request is closed (done / declined).
  const after = { ...r, ...sets };
  const newReply = sets.response != null && sets.response && sets.response !== r.response;
  const closed = sets.status && sets.status !== r.status && (sets.status === 'done' || sets.status === 'declined');
  if (newReply || closed) await notifyRequestAnswered(env, ctx, user, after);
  return { ok: true };
}

// ---------- insights (Brand admins; counts only, no names) ----------
export async function insights(env, user, days) {
  if (!atLeast(user, 'admin')) throw forbidden('Insights are for Brand admins.');
  const d = [7, 30, 90, 365].includes(Number(days)) ? Number(days) : 30;
  const since = new Date(Date.now() - d * 86400000).toISOString();
  const q = (sql, ...b) => env.DB.prepare(sql).bind(...b);
  const [totals, top, byType, byFormat, byKind, bySize, perDay, noResults, topSearches, reqs, library] = await env.DB.batch([
    q('SELECT COUNT(*) AS downloads, COUNT(DISTINCT email) AS people, COUNT(DISTINCT asset_id) AS assets FROM downloads WHERE at >= ?', since),
    q('SELECT d.asset_id AS id, a.title, a.type, a.current_version_id AS v, a.is_vector, (v.thumb_key IS NOT NULL) AS has_thumb, COUNT(*) AS n FROM downloads d JOIN assets a ON a.id = d.asset_id LEFT JOIN asset_versions v ON v.id = a.current_version_id WHERE d.at >= ? GROUP BY d.asset_id ORDER BY n DESC LIMIT 12', since),
    q('SELECT a.type AS k, COUNT(*) AS n FROM downloads d JOIN assets a ON a.id = d.asset_id WHERE d.at >= ? GROUP BY a.type ORDER BY n DESC', since),
    q('SELECT COALESCE(d.format, \'original\') AS k, COUNT(*) AS n FROM downloads d WHERE d.at >= ? GROUP BY k ORDER BY n DESC', since),
    q('SELECT d.kind AS k, COUNT(*) AS n FROM downloads d WHERE d.at >= ? GROUP BY d.kind ORDER BY n DESC', since),
    q(`SELECT COALESCE(d.preset, CASE WHEN d.width IS NULL THEN 'Original' WHEN d.width <= 640 THEN 'Small (≤ 640 px)' WHEN d.width <= 1280 THEN 'Medium (≤ 1280 px)' WHEN d.width <= 2400 THEN 'Large (≤ 2400 px)' ELSE 'Very large (> 2400 px)' END) AS k, COUNT(*) AS n FROM downloads d WHERE d.at >= ? GROUP BY k ORDER BY n DESC LIMIT 12`, since),
    q('SELECT substr(at, 1, 10) AS day, COUNT(*) AS n FROM downloads WHERE at >= ? GROUP BY day ORDER BY day', since),
    q('SELECT q, COUNT(*) AS n, MAX(at) AS last FROM searches WHERE at >= ? AND results = 0 GROUP BY q ORDER BY n DESC, last DESC LIMIT 30', since),
    q('SELECT q, COUNT(*) AS n, ROUND(AVG(results)) AS avg_results FROM searches WHERE at >= ? GROUP BY q ORDER BY n DESC LIMIT 20', since),
    q('SELECT status AS k, COUNT(*) AS n FROM requests GROUP BY status'),
    q('SELECT status AS k, COUNT(*) AS n FROM assets GROUP BY status'),
  ]);
  const searchTotals = await q('SELECT COUNT(*) AS n, SUM(CASE WHEN results = 0 THEN 1 ELSE 0 END) AS zero FROM searches WHERE at >= ?', since).first();
  return {
    days: d, totals: { ...totals.results[0], searches: searchTotals.n || 0, zero_searches: searchTotals.zero || 0 },
    top: top.results.map((r) => ({ ...r, is_vector: !!r.is_vector, has_thumb: !!r.has_thumb })), by_type: byType.results, by_format: byFormat.results, by_kind: byKind.results,
    by_size: bySize.results, per_day: perDay.results, no_results: noResults.results, top_searches: topSearches.results,
    requests: Object.fromEntries(reqs.results.map((r) => [r.k, r.n])), library: Object.fromEntries(library.results.map((r) => [r.k, r.n])),
  };
}

// ---------- people & roles ----------
export async function touchSeen(env, user) {
  const now = nowIso();
  await env.DB.prepare('INSERT INTO people_seen (email, name, first_seen, last_seen) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET last_seen = excluded.last_seen, name = COALESCE(excluded.name, people_seen.name)')
    .bind(user.email, user.name || null, now, now).run();
}

export async function listPeople(env, user) {
  if (!atLeast(user, 'admin')) throw forbidden('People & roles is for Brand admins.');
  const roles = (await env.DB.prepare('SELECT r.*, s.last_seen FROM roles r LEFT JOIN people_seen s ON s.email = r.email ORDER BY r.role DESC, r.email').all()).results;
  const owners = ownerList(env);
  const seen = await env.DB.prepare('SELECT COUNT(*) AS n FROM people_seen WHERE last_seen >= ?').bind(new Date(Date.now() - 30 * 86400000).toISOString()).first();
  const list = roles.filter((r) => !owners.includes(r.email)).map((r) => ({ email: r.email, name: r.name, role: r.role, source: 'library', added_by: r.added_by, added_at: r.added_at, last_seen: r.last_seen }));
  for (const e of owners) list.unshift({ email: e, name: null, role: 'owner', source: 'secret', added_by: null, added_at: null, last_seen: null });
  return { people: list, active_30d: seen.n, can_change_admin: user.role === 'owner' };
}

// Owners decide who has admin access (owner's decision, Dec 2026): only owners give or take away Brand admin and
// Owner. Brand admins still add and remove Contributors and Reviewers, never touching an admin's or owner's role.
const ADMIN_ACCESS = 'Only owners can change admin access.';
const isAdminRole = (r) => r === 'admin' || r === 'owner';

export async function setRole(env, user, b) {
  if (!atLeast(user, 'admin')) throw forbidden('Only Brand admins can change roles.');
  const email = str(b.email, 200).toLowerCase();
  const role = str(b.role, 20);
  const domains = String(env.ALLOWED_EMAIL_DOMAINS || 'overyondr.com').split(',').map((d) => d.trim().toLowerCase());
  if (!EMAIL_RE.test(email) || !domains.includes(email.split('@')[1])) throw bad('Pick a Yondr colleague (an @overyondr.com address).');
  if (!['reviewer', 'contributor', 'admin', 'owner'].includes(role)) throw bad('Role must be Reviewer, Contributor, Brand admin or Owner.');
  if (ownerList(env).includes(email)) throw bad('This person is an owner through the OWNER_EMAILS secret; change it there.');
  const current = await env.DB.prepare('SELECT role FROM roles WHERE email = ?').bind(email).first();
  if ((role === 'owner' || (current && current.role === 'owner')) && user.role !== 'owner') throw forbidden('Only owners can add or change owners.');
  if ((isAdminRole(role) || (current && isAdminRole(current.role))) && user.role !== 'owner') throw forbidden(ADMIN_ACCESS);
  await env.DB.prepare('INSERT INTO roles (email, role, name, added_by, added_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET role = excluded.role, name = COALESCE(excluded.name, roles.name), added_by = excluded.added_by, added_at = excluded.added_at')
    .bind(email, role, str(b.name, 120) || null, user.email, nowIso()).run();
  await audit(env.DB, user.email, 'role.set', email, { from: current ? current.role : 'viewer', to: role });
  return { ok: true };
}

export async function removeRole(env, user, b) {
  if (!atLeast(user, 'admin')) throw forbidden('Only Brand admins can change roles.');
  const email = str(b.email, 200).toLowerCase();
  const current = await env.DB.prepare('SELECT role FROM roles WHERE email = ?').bind(email).first();
  if (!current) throw notFound('That person has no role here (everyone is a Viewer).');
  if (RANK[current.role] >= RANK.owner && user.role !== 'owner') throw forbidden('Only owners can remove owners.');
  if (isAdminRole(current.role) && user.role !== 'owner') throw forbidden(ADMIN_ACCESS);
  await env.DB.prepare('DELETE FROM roles WHERE email = ?').bind(email).run();
  await audit(env.DB, user.email, 'role.remove', email, { from: current.role });
  return { ok: true };
}
