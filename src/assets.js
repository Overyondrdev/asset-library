// Assets: who can see and change what, the catalogue, details, creating and editing, the workflow, versions and
// extra files. Roles are enforced here (server-side); the browser only hides what people can't do.
//   Workflow: draft → review → published → archived (soft; nothing is ever hard-deleted). With the owner setting
//   "Require review before publishing" (require_review) on, Brand admins can only publish assets that are In review.
//   Viewers see published assets whose rights haven't expired. Reviewers and Contributors also see every asset in
//   review (to review it; never to download it); Contributors their own drafts too. Access is worked out on every
//   request from the asset's status now, so moving an asset between published and review changes who sees it at once.
//   Brand admins and owners see everything (expired and archived assets flagged).
//   "Draft: open for feedback" (assets.feedback_open = 1 on a draft; owner's request, Dec 2026): a draft that a Brand
//   admin or owner shares with every signed-in member of staff for comments with the Feedback button. Everyone can see
//   it (with a Draft badge), but only Brand admins, owners and its uploader can download it (canDownload): the files
//   people may open are its thumbnail, preview and page images. It is never featured. Ordinary drafts stay hidden.
// Managing an asset (Manage asset, /manage/asset/<id>, never on the asset page): editing a published or archived
// asset, new versions, extra files, unpublish, archive and restore. Brand admins and owners (owner's decision, Dec
// 2026); the owner setting "Who manages assets" (asset_managers) can narrow it to owners only. Brand admins always keep
// the review queue (edit, approve and return drafts and items in review) and the Featured flag; uploaders edit their
// own drafts. Owners decide who is a Brand admin (src/library.js setRole).
import { atLeast } from './auth.js';
import { bad, forbidden, HttpError, notFound } from './http.js';
import { notifyTransitions } from './notify.js';
import { BINDING_INPUT_LIMIT, makeMaster, transformInput, TRANSFORMABLE } from './render.js';
import { getSettings } from './settings.js';
import { claimUpload } from './uploads.js';
import { audit, newId, nowIso, parseJson, str, today } from './util.js';
// Verticals and asset links: the same rules as the page (public/js/verticals.js is bundled into the Worker too).
import { allKnown, assetPath, cleanVerticals, inVertical, isUniversal } from '../public/js/verticals.js';

export const STATUSES = ['draft', 'review', 'published', 'archived'];
export const BACKGROUNDS = ['paper', 'white', 'off-white', 'lichen', 'dark-green', 'off-black', 'black', 'photo-light', 'photo-dark'];
const TYPE_RE = /^[a-z][a-z0-9-]{1,23}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isExpired = (a) => !!(a.rights_expires && a.rights_expires < today());
/** A draft shared with all staff for comments ("Draft: open for feedback"). */
export const openForFeedback = (a) => !!a && a.status === 'draft' && Number(a.feedback_open) === 1;
/** SQL for "what browsing shows": published, plus drafts open for feedback. */
const BROWSABLE = "(a.status = 'published' OR (a.status = 'draft' AND a.feedback_open = 1))";

/** The people asked to review this asset (its requester first; Brand admins add others). */
export const reviewersOf = (a) => (a ? parseJson(a.reviewers, []).filter((e) => typeof e === 'string') : []);

export function canSee(user, a) {
  if (!a) return false;
  if (atLeast(user, 'admin')) return true;
  if ((a.status === 'published' || openForFeedback(a)) && !isExpired(a)) return true;
  // Assets in review: everyone who reviews or edits (Reviewers, Contributors; owner, 31 Dec 2026). Never downloadable
  // (canDownload). Drafts stay with their uploader until submitted (or opened for feedback).
  if (a.status === 'review' && atLeast(user, 'reviewer')) return true;
  // The person who asked for it (and anyone else named as its reviewer) reviews it while it's in review.
  if (a.status === 'review' && reviewersOf(a).includes(user.email)) return true;
  return atLeast(user, 'contributor') && a.created_by === user.email && (a.status === 'draft' || a.status === 'review');
}
/** May this person download the asset's files (original, web master, extra files, resized copies)? Only once it is
 *  published (owner's second review of the asset review, 8 Dec 2026: "Draft assets shouldn't be available for download.
 *  We want to have feedback be within the system, not give people the ability to download assets that aren't
 *  complete"): nothing in draft or in review downloads, for ANYONE, Brand admins, owners and the uploader included.
 *  (Thumbnail, preview and page images stay viewable, inline: they are what people comment on.) Archived assets keep
 *  the rule they had when published. */
export function canDownload(user, a) {
  if (!canSee(user, a)) return false;
  return a.status !== 'draft' && a.status !== 'review';
}
/** The app's own processing of a not-yet-published file (e.g. bulk import making previews; Manage): an inline,
 *  same-origin fetch that carries the app's header (an <img>, a link or "Save image as" never does), by someone who may
 *  edit it. Never a download. */
export function canProcess(user, a, request, ownerOnly = false) {
  return !!request && request.headers.get('x-yondr-assets') === '1' && canEdit(user, a, ownerOnly);
}
/** Manage: versions, extra files, editing a published asset, unpublish, archive, restore, Manage asset page.
 *  Brand admins and owners; owners only when the setting "Who manages assets" says so (`ownerOnly`). */
export function canManage(user, a, ownerOnly = false) {
  if (user.role === 'owner') return true;
  return !ownerOnly && atLeast(user, 'admin');
}
/** Edit details: managers; Brand admins on drafts and items in review (the review queue); uploaders their own drafts. */
export function canEdit(user, a, ownerOnly = false) {
  if (canManage(user, a, ownerOnly)) return true;
  if (atLeast(user, 'admin')) return a.status === 'draft' || a.status === 'review';
  return atLeast(user, 'contributor') && a.created_by === user.email && a.status === 'draft';
}
/** Attach a preview or web master to the current version: editors, managers, and the uploader finishing an upload. */
function canFinishUpload(user, a, ownerOnly) {
  return canEdit(user, a, ownerOnly) || (atLeast(user, 'contributor') && a.created_by === user.email && a.status !== 'archived');
}

/** The owner settings that decide the rules: { ownerOnly, requireReview }. */
export async function policy(env) {
  const s = await getSettings(env);
  return { ownerOnly: s.asset_managers === 1, requireReview: s.require_review === 1 };
}

/** Is "Require review before publishing" on? (Owner setting; off by default.) */
export async function reviewRequired(env) {
  return (await getSettings(env)).require_review === 1;
}

export async function loadAsset(env, id) {
  return env.DB.prepare('SELECT * FROM assets WHERE id = ?').bind(String(id)).first();
}
export async function loadVisible(env, user, id) {
  const a = await loadAsset(env, id);
  if (!a || !canSee(user, a)) throw notFound('That asset doesn\'t exist, or isn\'t available to you.');
  return a;
}
async function loadEditable(env, user, id) {
  const a = await loadVisible(env, user, id);
  const { ownerOnly } = await policy(env);
  if (!canEdit(user, a, ownerOnly)) throw forbidden(atLeast(user, 'admin') ? 'Only owners can change published or archived assets (Manage asset).' : a.status === 'draft' ? 'You can only edit your own drafts.' : 'Only Brand admins and owners can change this asset (Manage asset).');
  return a;
}
/** Versions, extra files: Brand admins and owners (owners only if the setting says so). */
async function loadManageable(env, user, id) {
  const a = await loadVisible(env, user, id);
  const { ownerOnly } = await policy(env);
  if (!canManage(user, a, ownerOnly)) throw forbidden(ownerOnly ? 'Only owners can manage versions and extra files.' : 'Only Brand admins and owners can manage versions and extra files.');
  return a;
}
async function loadFinishable(env, user, id) {
  const a = await loadVisible(env, user, id);
  const { ownerOnly } = await policy(env);
  if (!canFinishUpload(user, a, ownerOnly)) throw forbidden(ownerOnly ? 'Only owners can change this asset\'s files.' : 'Only Brand admins and owners can change this asset\'s files.');
  return a;
}
export async function loadVersion(env, a, vid) {
  const v = await env.DB.prepare('SELECT * FROM asset_versions WHERE id = ? AND asset_id = ?').bind(String(vid || a.current_version_id), a.id).first();
  if (!v) throw notFound('Version not found.');
  return v;
}

/**
 * Asset review: which version a page image belongs to. A page file may name its version (`meta.version`, e.g. both
 * pages of a flyer's v1 and of its v2); page files without one belong to the CURRENT version, as before. Pure.
 */
export function pageVersionOf(meta, currentVersionId) {
  return (meta && typeof meta.version === 'string' && meta.version) || currentVersionId || null;
}
export const isCurrentPage = (meta, currentVersionId) => pageVersionOf(meta, currentVersionId) === (currentVersionId || null);

/**
 * The versions the review viewer can show (README "Asset review"): newest first, each with its pages (page images of
 * that version, or its preview as page 1). Older versions without their own page images are shown from their preview,
 * which only people who may see older versions get (editors, Brand admins, owners; src/files.js), otherwise left out.
 */
export function reviewVersions(a, versions, pageFiles, olderPreviews, downloadable = true) {
  const out = [];
  for (const v of versions) {
    const pages = pageFiles.filter((f) => pageVersionOf(f.meta, a.current_version_id) === v.id)
      .map((f) => ({ id: f.id, label: f.label, src: `/files/f/${f.id}`, width: f.meta.width || null, height: f.meta.height || null, ...(f.meta.notes ? { notes: String(f.meta.notes) } : {}) }));
    const current = v.id === a.current_version_id;
    if (!pages.length && (v.preview_key || v.thumb_key || v.original_type === 'image/svg+xml') && (current || olderPreviews)) {
      // Vectors show as their original only once published; before that, as their preview (never the original file).
      const which = (a.is_vector || a.type === 'logo') && downloadable ? 'original' : 'preview';
      if (which === 'original' && !current && !olderPreviews) continue;
      // Zoom stays crisp: a published photo also offers its full-resolution web master for zooming in (`hi`).
      const hi = downloadable && which === 'preview' && (v.master_key || /^image\/(jpeg|png|webp)$/.test(v.original_type || '')) ? `/files/a/${a.id}/master?v=${v.id}` : null;
      pages.push({ id: null, label: a.type === 'logo' || a.is_vector ? 'Logo' : 'Image', src: `/files/a/${a.id}/${which}?v=${v.id}`, hi, width: v.width || null, height: v.height || null });
    }
    if (pages.length) out.push({ id: v.id, version: v.version, current, created_at: v.created_at, note: v.note || '', pages });
  }
  return out;
}

// Light view of an asset for the catalogue and grids.
function light(a, tags, cols, user, pages) {
  const out = {
    id: a.id, type: a.type, title: a.title, description: a.description.slice(0, 240), status: a.status,
    family: a.family, variant: a.variant, tags: tags || [], collections: cols || [],
    orientation: a.orientation, width: a.width, height: a.height, format: a.format, is_vector: !!a.is_vector,
    has_alpha: !!a.has_alpha, best_on: parseJson(a.best_on, []), color_names: a.color_names, colors: parseJson(a.colors, []),
    featured: !!a.featured, featured_at: a.featured_at || null, sort: a.sort, downloads: a.download_count, created_at: a.created_at,
    published_at: a.published_at, updated_at: a.updated_at, rights_expires: a.rights_expires, expired: isExpired(a),
    contains_minors: !!a.contains_minors, folder_path: a.folder_path, v: a.current_version_id,
    has_thumb: !!(a.thumb_key || a.is_vector), needs_preview: !a.thumb_key && !a.is_vector && a.type !== 'font' && a.vid != null,
    mine: a.created_by === user.email, feedback_open: openForFeedback(a),
    verticals: cleanVerticals(a.verticals), universal: isUniversal(a),
  };
  // Page images (kind 'page', e.g. both pages of a flyer): the collection page's compare view shows them large.
  if (pages && pages.length) out.pages = pages;
  if (atLeast(user, 'admin')) out.created_by = a.created_by;
  return out;
}

/**
 * Everything the person may browse (scope browse) or manage (scope manage), with tags and collections. With a
 * `vertical` (education, entertainment, commercial), only that vertical's assets plus the universal ones.
 */
export async function catalog(env, user, scope = 'browse', vertical = '') {
  let where; const binds = [];
  if (scope === 'manage') {
    if (atLeast(user, 'admin')) where = '1 = 1';
    // Viewers: the assets in review they were asked to review (e.g. the one they requested).
    else if (!atLeast(user, 'reviewer')) { where = 'a.status = \'review\' AND a.reviewers LIKE ?'; binds.push(`%"${user.email}"%`); }
    // Reviewers: everything in review. Contributors: their own (not archived) and everything in review.
    else if (!atLeast(user, 'contributor')) where = 'a.status = \'review\'';
    else { where = '((a.created_by = ? AND a.status != \'archived\') OR a.status = \'review\')'; binds.push(user.email); }
  // Brand admins and owners find everything that isn't archived, drafts and in review included, each marked with its
  // status (1 Jan 2027: a draft deck was nowhere the owner looked). Nothing unpublished downloads (canDownload).
  } else if (atLeast(user, 'admin')) where = "a.status IN ('published', 'draft', 'review')";
  else { where = `${BROWSABLE} AND (a.rights_expires IS NULL OR a.rights_expires = \'\' OR a.rights_expires >= ?)`; binds.push(today()); }
  const rows = (await env.DB.prepare(`SELECT a.*, v.id AS vid, v.thumb_key FROM assets a LEFT JOIN asset_versions v ON v.id = a.current_version_id WHERE ${where} ORDER BY a.featured DESC, a.sort ASC, a.published_at DESC, a.created_at DESC LIMIT 5000`).bind(...binds).all()).results;
  const ids = new Set(rows.map((r) => r.id));
  const tags = new Map(); const cols = new Map();
  for (const t of (await env.DB.prepare('SELECT asset_id, tag FROM asset_tags').all()).results) if (ids.has(t.asset_id)) (tags.get(t.asset_id) || tags.set(t.asset_id, []).get(t.asset_id)).push(t.tag);
  for (const c of (await env.DB.prepare('SELECT asset_id, collection_id FROM asset_collections').all()).results) if (ids.has(c.asset_id)) (cols.get(c.asset_id) || cols.set(c.asset_id, []).get(c.asset_id)).push(c.collection_id);
  const pages = new Map();
  const currentOf = new Map(rows.map((r) => [r.id, r.current_version_id]));
  for (const f of (await env.DB.prepare('SELECT id, asset_id, label, meta FROM asset_files WHERE kind = \'page\' AND archived_at IS NULL ORDER BY sort, label').all()).results) {
    if (!ids.has(f.asset_id)) continue;
    const m = parseJson(f.meta, {});
    if (!isCurrentPage(m, currentOf.get(f.asset_id))) continue; // a page of an older version (asset review)
    (pages.get(f.asset_id) || pages.set(f.asset_id, []).get(f.asset_id)).push({ id: f.id, label: f.label, width: m.width || null, height: m.height || null });
  }
  return rows.filter((a) => inVertical(a, vertical)).map((a) => light(a, tags.get(a.id), cols.get(a.id), user, pages.get(a.id)));
}

function full(a) {
  return {
    ...a, best_on: parseJson(a.best_on, []), colors: parseJson(a.colors, []), meta: parseJson(a.meta, {}),
    is_vector: !!a.is_vector, has_alpha: !!a.has_alpha, contains_minors: !!a.contains_minors, featured: !!a.featured,
    expired: isExpired(a), verticals: cleanVerticals(a.verticals), universal: isUniversal(a), feedback_open: openForFeedback(a), reviewers: reviewersOf(a),
  };
}
function versionView(v) {
  return {
    id: v.id, version: v.version, original_name: v.original_name, original_type: v.original_type, original_size: v.original_size,
    has_master: !!v.master_key, master_type: v.master_type, master_size: v.master_size, has_preview: !!v.preview_key,
    has_thumb: !!v.thumb_key, width: v.width, height: v.height, sha256: v.sha256, note: v.note, created_by: v.created_by, created_at: v.created_at,
  };
}

export async function detail(env, user, id, ctx) {
  const a = await loadVisible(env, user, id);
  const [version, tags, cols, files] = await Promise.all([
    a.current_version_id ? env.DB.prepare('SELECT * FROM asset_versions WHERE id = ?').bind(a.current_version_id).first() : null,
    env.DB.prepare('SELECT tag FROM asset_tags WHERE asset_id = ? ORDER BY tag').bind(a.id).all(),
    env.DB.prepare('SELECT c.id, c.slug, c.name FROM asset_collections ac JOIN collections c ON c.id = ac.collection_id WHERE ac.asset_id = ? ORDER BY c.name').bind(a.id).all(),
    env.DB.prepare('SELECT id, kind, label, name, type, size, meta, sort, created_at FROM asset_files WHERE asset_id = ? AND archived_at IS NULL ORDER BY sort, label').bind(a.id).all(),
  ]);
  // Page images (kind 'page', e.g. both pages of a PDF flyer) are shown on the asset page, not offered as downloads.
  const allFiles = files.results.map((f) => ({ ...f, meta: parseJson(f.meta, {}) }));
  const download = canDownload(user, a);
  const pol = await policy(env);
  const editable = canEdit(user, a, pol.ownerOnly);
  const manage = canManage(user, a, pol.ownerOnly);
  // Related: other variants of the same family first ("other colours of this logo"), then the same collections ("same shoot").
  const related = [];
  const seen = new Set([a.id]);
  const push = (rows) => { for (const r of rows) if (!seen.has(r.id) && canSee(user, r) && r.status !== 'archived') { seen.add(r.id); related.push({ id: r.id, title: r.title, type: r.type, variant: r.variant, family: r.family, v: r.current_version_id, is_vector: !!r.is_vector, best_on: parseJson(r.best_on, []), hex: (parseJson(r.colors, [])[0] || {}).hex || null, status: r.status, same_family: !!(a.family && r.family === a.family) }); } };
  if (a.family) push((await env.DB.prepare('SELECT * FROM assets WHERE family = ? ORDER BY sort, title LIMIT 24').bind(a.family).all()).results);
  const colIds = cols.results.map((c) => c.id);
  if (colIds.length && related.length < 12) {
    push((await env.DB.prepare(`SELECT a.* FROM assets a JOIN asset_collections ac ON ac.asset_id = a.id WHERE ac.collection_id IN (${colIds.map(() => '?').join(',')}) AND ${BROWSABLE} ORDER BY a.download_count DESC, a.published_at DESC LIMIT 24`).bind(...colIds).all()).results);
  }
  const inputInfo = version ? transformInput(version) : { problem: 'No file yet.' };
  if (ctx && ctx.waitUntil) ctx.waitUntil(env.DB.prepare('UPDATE assets SET view_count = view_count + 1 WHERE id = ?').bind(a.id).run().catch(() => {}));
  return {
    asset: full(a), share_path: assetPath(a), version: version ? versionView(version) : null,
    tags: tags.results.map((t) => t.tag), collections: cols.results,
    files: download ? allFiles.filter((f) => f.kind !== 'page') : [],
    pages: allFiles.filter((f) => f.kind === 'page' && isCurrentPage(f.meta, a.current_version_id)).map((f) => ({ id: f.id, label: f.label, type: f.type, width: f.meta.width || null, height: f.meta.height || null, ...(f.meta.notes ? { notes: String(f.meta.notes) } : {}) })),
    // Asset review (README "Asset review"): every version the viewer can show, with its pages; and the feedback project.
    review: {
      project: 'assets',
      versions: reviewVersions(a, (await env.DB.prepare('SELECT * FROM asset_versions WHERE asset_id = ? ORDER BY version DESC').bind(a.id).all()).results,
        allFiles.filter((f) => f.kind === 'page'), editable || atLeast(user, 'admin'), download),
    },
    related: related.slice(0, 12),
    // The asset page shows workflow buttons only on drafts and items in review (the review queue); everything else is
    // in Manage asset (Brand admins and owners; the page shows only a small "Manage" link). `mine`: the uploader (submit / withdraw).
    can: {
      edit: editable, manage, publish: atLeast(user, 'admin'), archive: pol.ownerOnly ? user.role === 'owner' : atLeast(user, 'admin'),
      submit: (editable || a.created_by === user.email) && a.status === 'draft' && atLeast(user, 'contributor'),
      withdraw: a.created_by === user.email && a.status === 'review' && atLeast(user, 'contributor'),
      feature: atLeast(user, 'admin') && !openForFeedback(a),
      download,
      // Brand admins and owners open or close a draft for feedback (src/assets.js fieldsFrom: feedback_open).
      feedback: atLeast(user, 'admin') && a.status === 'draft',
    },
    review_required: pol.requireReview,
    owner_only: pol.ownerOnly,
    // Why it isn't live (owner, 31 Dec 2026): its latest status change, with who and the note. Reviewers and up.
    status_change: a.status !== 'published' && atLeast(user, 'reviewer') ? await lastChange(env, a.id) : null,
    // Every version, labelled live or previous (replaced when, by whom), for reviewers, contributors and admins: they
    // can open earlier versions in the review viewer; nobody downloads them from here.
    version_list: atLeast(user, 'reviewer') ? versionList(a, (await env.DB.prepare('SELECT id, version, created_by, created_at, original_name, original_type FROM asset_versions WHERE asset_id = ? ORDER BY version').bind(a.id).all()).results) : null,
    render: { server: !inputInfo.problem, reason: inputInfo.problem || null, vector: !!a.is_vector },
  };
}

/** The latest status change of an asset (audit): { action, who, at, note }. */
async function lastChange(env, id) {
  const r = await env.DB.prepare("SELECT at, actor, action, detail FROM audit WHERE target = ? AND action IN ('asset.create', 'asset.submit', 'asset.withdraw', 'asset.return', 'asset.unpublish', 'asset.archive', 'asset.restore', 'asset.approve', 'asset.publish_review', 'asset.bulk') ORDER BY at DESC, id DESC LIMIT 1").bind(id).first().catch(() => null);
  if (!r) return null;
  const d = parseJson(r.detail, {});
  return { action: r.action.replace('asset.', ''), who: r.actor, at: r.at, note: d.note || null };
}
/** Versions oldest first, each with whether it is the live one and, for earlier ones, when and by whom it was replaced. */
export function versionList(a, rows) {
  return rows.map((v, i) => {
    const next = rows[i + 1] || null;
    const current = v.id === a.current_version_id;
    return { id: v.id, version: v.version, created_by: v.created_by, created_at: v.created_at, original_name: v.original_name, current,
      live: current && a.status === 'published', replaced_at: !current && next ? next.created_at : null, replaced_by: !current && next ? next.created_by : null };
  });
}

/** Manage asset (Brand admins and owners): the asset page's data plus every version and the asset's own guidelines. */
export async function manageDetail(env, user, id, ctx) {
  const a = await loadVisible(env, user, id).catch(() => null);
  const { ownerOnly } = await policy(env);
  if (!a || !canManage(user, a, ownerOnly)) throw forbidden(ownerOnly ? 'Managing assets is for owners.' : 'Managing assets is for Brand admins and owners.');
  const d = await detail(env, user, id, ctx);
  d.versions = (await env.DB.prepare('SELECT * FROM asset_versions WHERE asset_id = ? ORDER BY version DESC').bind(a.id).all()).results.map(versionView);
  d.guidelines = (await env.DB.prepare("SELECT id, scope, scope_key, title, updated_at FROM guidelines WHERE archived_at IS NULL AND ((scope = 'asset' AND scope_key = ?) OR (scope = 'type' AND scope_key = ?)) ORDER BY scope, sort, title").bind(a.id, a.type).all()).results;
  return d;
}

/** Feature (or stop featuring) assets on the home page: Brand admins and owners. { ids, featured }. */
export async function setFeatured(env, user, b) {
  if (!atLeast(user, 'admin')) throw forbidden('Only Brand admins and owners can feature assets.');
  const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(String))].slice(0, 200) : [];
  if (!ids.length) throw bad('Select at least one asset.');
  const on = b.featured ? 1 : 0;
  const done = [];
  for (const id of ids) {
    const a = await loadAsset(env, id);
    if (!a || !canSee(user, a)) continue;
    if (on && openForFeedback(a)) continue; // drafts open for feedback are never featured
    await env.DB.prepare('UPDATE assets SET featured = ?, featured_at = ?, featured_by = ? WHERE id = ?').bind(on, on ? nowIso() : null, on ? user.email : null, a.id).run();
    done.push(a.id);
  }
  await audit(env.DB, user.email, on ? 'asset.feature' : 'asset.unfeature', done.length === 1 ? done[0] : null, { count: done.length });
  return { done, featured: !!on };
}

// ---------- validation of editable fields ----------
function cleanColors(v) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 12).map((c) => ({
    name: str(c && c.name, 60), hex: /^#[0-9a-fA-F]{6}$/.test(c && c.hex) ? c.hex.toUpperCase() : '',
    rgb: str(c && c.rgb, 40), cmyk: str(c && c.cmyk, 40), pantone: str(c && c.pantone, 60),
  })).filter((c) => c.name || c.hex);
}
function cleanTags(v) {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map((t) => str(t, 40).toLowerCase().replace(/\s+/g, ' ')).filter(Boolean))].slice(0, 40);
}

/** Validated column values from a body (only the keys present). */
export function fieldsFrom(b, user, { creating = false } = {}) {
  const f = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  if (has('title') || creating) { f.title = str(b.title, 160); if (!f.title) throw bad('Give the asset a title.'); }
  if (has('type') || creating) { f.type = str(b.type, 24).toLowerCase(); if (!TYPE_RE.test(f.type)) throw bad('Type must be a short word like logo, font or photo.'); }
  for (const k of ['description', 'use_when', 'dont_use', 'allowed_uses', 'people_note']) if (has(k)) f[k] = str(b[k], 4000);
  for (const k of ['clear_space', 'min_size', 'credit', 'rights_holder', 'color_names', 'folder_path']) if (has(k)) f[k] = str(b[k], 400);
  for (const k of ['family', 'variant']) if (has(k)) f[k] = str(b[k], 80) || null;
  if (has('guidelines_url')) {
    f.guidelines_url = str(b.guidelines_url, 500);
    if (f.guidelines_url && !/^https:\/\/[^\s<>"]+$/.test(f.guidelines_url)) throw bad('The guidelines link must start with https://');
  }
  if (has('rights_expires')) {
    f.rights_expires = str(b.rights_expires, 10) || null;
    if (f.rights_expires && !DATE_RE.test(f.rights_expires)) throw bad('Rights expiry must be a date (YYYY-MM-DD).');
  }
  if (has('contains_minors')) f.contains_minors = b.contains_minors ? 1 : 0;
  // Verticals: none = universal (every vertical). Logos, fonts and colours are universal whatever is stored.
  if (has('verticals')) {
    if (b.verticals !== null && !allKnown(b.verticals)) throw bad('Verticals must be Education, Entertainment and/or Commercial.');
    const list = cleanVerticals(b.verticals || []);
    f.verticals = list.length ? JSON.stringify(list) : null;
  }
  if (has('best_on')) f.best_on = JSON.stringify(Array.isArray(b.best_on) ? b.best_on.filter((x) => BACKGROUNDS.includes(x)) : []);
  if (has('colors')) f.colors = JSON.stringify(cleanColors(b.colors));
  if (has('meta')) f.meta = JSON.stringify(b.meta && typeof b.meta === 'object' && !Array.isArray(b.meta) ? b.meta : {}).slice(0, 8000);
  for (const k of ['focal_x', 'focal_y']) if (has(k)) { const n = Number(b[k]); if (!(n >= 0 && n <= 1)) throw bad('Focal point must be between 0 and 1.'); f[k] = n; }
  // "Draft: open for feedback": Brand admins and owners only, and only on drafts (checked in updateAsset/bulk).
  if (has('reviewers')) {
    if (!atLeast(user, 'admin')) throw forbidden('Only Brand admins and owners choose who reviews an asset.');
    const list = (Array.isArray(b.reviewers) ? b.reviewers : []).map((e) => String(e || '').trim().toLowerCase()).filter((e) => /^[^@\s]+@overyondr\.com$/.test(e));
    f.reviewers = list.length ? JSON.stringify([...new Set(list)].slice(0, 20)) : null;
  }
  if (has('feedback_open')) {
    if (!atLeast(user, 'admin')) throw forbidden('Only Brand admins and owners can open a draft for feedback.');
    f.feedback_open = b.feedback_open ? 1 : null;
  }
  if (has('featured') || has('sort')) {
    if (!atLeast(user, 'admin')) throw forbidden('Only Brand admins can feature or order assets.');
    if (has('featured')) { f.featured = b.featured ? 1 : 0; f.featured_at = f.featured ? nowIso() : null; f.featured_by = f.featured ? user.email : null; }
    if (has('sort')) f.sort = Number.isInteger(b.sort) ? b.sort : 0;
  }
  return f;
}

async function setTags(env, id, tags) {
  await env.DB.batch([env.DB.prepare('DELETE FROM asset_tags WHERE asset_id = ?').bind(id), ...tags.map((t) => env.DB.prepare('INSERT OR IGNORE INTO asset_tags (asset_id, tag) VALUES (?, ?)').bind(id, t))]);
}
async function setCollections(env, id, colIds) {
  const valid = colIds.length ? (await env.DB.prepare(`SELECT id FROM collections WHERE id IN (${colIds.map(() => '?').join(',')})`).bind(...colIds).all()).results.map((r) => r.id) : [];
  await env.DB.batch([env.DB.prepare('DELETE FROM asset_collections WHERE asset_id = ?').bind(id), ...valid.map((c) => env.DB.prepare('INSERT OR IGNORE INTO asset_collections (asset_id, collection_id, added_at) VALUES (?, ?, ?)').bind(id, c, nowIso()))]);
  return valid;
}
const orientationOf = (w, h) => (!w || !h ? null : Math.abs(w - h) / Math.max(w, h) < 0.03 ? 'square' : w > h ? 'landscape' : 'portrait');

/** Attach uploaded files as a new version of asset `a`. Returns the version row values. */
async function claimFiles(env, user, b) {
  return {
    original: await claimUpload(env, user, b.original),
    thumb: await claimUpload(env, user, b.thumb, { optional: true }),
    preview: await claimUpload(env, user, b.preview, { optional: true }),
    master: await claimUpload(env, user, b.master, { optional: true }),
  };
}
async function addVersion(env, user, a, b, versionNo, claimed) {
  const { original, thumb, preview, master } = claimed || (await claimFiles(env, user, b));
  const w = Number.isInteger(b.width) && b.width > 0 ? b.width : null;
  const h = Number.isInteger(b.height) && b.height > 0 ? b.height : null;
  const isSvg = original.type === 'image/svg+xml';
  const v = {
    id: newId(), asset_id: a.id, version: versionNo, original_key: original.key, original_name: original.name, original_type: original.type,
    original_size: original.size, master_key: master ? master.key : null, master_type: master ? master.type : null, master_size: master ? master.size : null,
    preview_key: preview ? preview.key : isSvg ? original.key : null, thumb_key: thumb ? thumb.key : isSvg ? original.key : null,
    // The hash the Worker worked out from the stored bytes (src/uploads.js), never the one the browser sends.
    width: w, height: h, sha256: /^[0-9a-f]{64}$/.test(original.sha256 || '') ? original.sha256 : null, note: str(b.note, 500), created_by: user.email, created_at: nowIso(),
  };
  await env.DB.prepare(`INSERT INTO asset_versions (${Object.keys(v).join(', ')}) VALUES (${Object.keys(v).map(() => '?').join(', ')})`).bind(...Object.values(v)).run();
  await env.DB.prepare('UPDATE assets SET current_version_id = ?, width = ?, height = ?, format = ?, orientation = ?, sha256 = ?, is_vector = ?, has_alpha = ?, updated_by = ?, updated_at = ? WHERE id = ?')
    .bind(v.id, w, h, original.type, orientationOf(w, h), v.sha256, isSvg ? 1 : 0, b.has_alpha || isSvg ? 1 : 0, user.email, nowIso(), a.id).run();
  return v;
}

export async function createAsset(env, user, b, ctx) {
  if (!atLeast(user, 'contributor')) throw forbidden('Ask a Brand admin to make you a Contributor to upload assets.');
  const f = fieldsFrom(b, user, { creating: true });
  const id = newId(10);
  const now = nowIso();
  let status = b.status === 'review' ? 'review' : b.status === 'published' && atLeast(user, 'admin') ? 'published' : 'draft';
  // With review required, nothing is uploaded straight to Published: it goes to In review instead.
  if (status === 'published' && (await reviewRequired(env))) status = 'review';
  const row = { description: '', use_when: '', dont_use: '', best_on: '[]', colors: '[]', meta: '{}', ...f, id, status, created_by: user.email, created_at: now, updated_by: user.email, updated_at: now };
  if (status === 'review') row.submitted_at = now;
  if (status === 'published') { row.published_at = now; row.published_by = user.email; }
  // Collection defaults (rights wording, people/consent note) fill fields the uploader left empty.
  const colIds = Array.isArray(b.collections) ? b.collections.map(String).slice(0, 20) : [];
  if (colIds.length) {
    const cols = (await env.DB.prepare(`SELECT * FROM collections WHERE id IN (${colIds.map(() => '?').join(',')})`).bind(...colIds).all()).results;
    for (const c of cols) {
      if (!row.allowed_uses && c.rights_default) row.allowed_uses = c.rights_default;
      if (!row.people_note && c.people_note_default) row.people_note = c.people_note_default;
      if (!('contains_minors' in f) && c.minors_default) row.contains_minors = 1;
    }
  }
  const claimed = b.original ? await claimFiles(env, user, b) : null; // before inserting: a bad upload leaves nothing behind
  await env.DB.prepare(`INSERT INTO assets (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
  if (claimed) await addVersion(env, user, row, b, 1, claimed);
  await setTags(env, id, cleanTags(b.tags));
  if (colIds.length) await setCollections(env, id, colIds);
  await audit(env.DB, user.email, 'asset.create', id, { title: row.title, type: row.type, status });
  if (status === 'review') await notifyTransitions(env, ctx, user, [{ asset: row, action: 'submit' }]);
  return { id, status };
}

export async function updateAsset(env, user, id, b) {
  const a = await loadEditable(env, user, id);
  const f = fieldsFrom(b, user);
  if (f.feedback_open && a.status !== 'draft') throw bad('Only drafts can be opened for feedback.');
  if (f.feedback_open && f.featured == null && a.featured) { f.featured = 0; f.featured_at = null; f.featured_by = null; }
  if (f.featured && (f.feedback_open || (!('feedback_open' in f) && openForFeedback(a)))) throw bad('Drafts open for feedback can\'t be featured.');
  if (Object.keys(f).length) {
    f.updated_by = user.email; f.updated_at = nowIso();
    await env.DB.prepare(`UPDATE assets SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(f), a.id).run();
  }
  if (Array.isArray(b.tags)) await setTags(env, a.id, cleanTags(b.tags));
  if (Array.isArray(b.collections)) await setCollections(env, a.id, b.collections.map(String).slice(0, 20));
  // What changed, before and after (the asset's history shows it; owner, 31 Dec 2026: "understand the changes").
  const short = (x) => (x == null ? null : String(x).slice(0, 300));
  const changes = Object.keys(f).filter((k) => !k.startsWith('updated_') && short(a[k]) !== short(f[k])).slice(0, 20).map((k) => ({ field: k, from: short(a[k]), to: short(f[k]) }));
  await audit(env.DB, user.email, 'asset.edit', a.id, { fields: Object.keys(f).filter((k) => !k.startsWith('updated_')), changes, ...(Array.isArray(b.tags) ? { tags: cleanTags(b.tags) } : {}) });
  if ('feedback_open' in f && !!f.feedback_open !== openForFeedback(a)) await audit(env.DB, user.email, f.feedback_open ? 'asset.feedback_open' : 'asset.feedback_close', a.id, {});
  return { ok: true };
}

// role 'manage': Brand admins and owners (the default), owners only with "Who manages assets" set to Owners only.
const TRANSITIONS = {
  submit: { from: ['draft'], to: 'review', role: 'contributor' },
  withdraw: { from: ['review'], to: 'draft', role: 'contributor' },
  approve: { from: ['draft', 'review'], to: 'published', role: 'admin' },
  return: { from: ['review'], to: 'draft', role: 'admin' },
  unpublish: { from: ['published'], to: 'draft', role: 'manage' },
  archive: { from: ['draft', 'review', 'published'], to: 'archived', role: 'manage' },
  restore: { from: ['archived'], to: 'draft', role: 'manage' },
};

async function transition(env, user, a, action, note, { requireReview = false, ownerOnly = false } = {}) {
  const t = TRANSITIONS[action];
  if (!t) throw bad('Unknown action.');
  const role = t.role === 'manage' ? (ownerOnly ? 'owner' : 'admin') : t.role;
  if (!atLeast(user, role)) throw forbidden(role === 'owner' ? 'Only owners can do that (Manage asset).' : role === 'admin' ? (t.role === 'manage' ? 'Only Brand admins and owners can do that (Manage asset).' : 'Only Brand admins can do that.') : 'You can\'t do that.');
  if (t.role === 'contributor' && !atLeast(user, 'admin') && a.created_by !== user.email) throw forbidden('You can only submit your own drafts.');
  if (!t.from.includes(a.status)) throw bad(`A ${a.status} asset can't be ${action === 'approve' ? 'approved' : action + 'ed'}.`);
  if (action === 'approve' && a.status === 'draft' && requireReview) throw bad('Review is required before publishing: submit it for review first.');
  if (action === 'approve' && !a.current_version_id) throw bad('Add a file before publishing.');
  const now = nowIso();
  const sets = { status: t.to, updated_by: user.email, updated_at: now };
  if (t.to === 'review') sets.submitted_at = now;
  if (t.to === 'published') { sets.published_at = now; sets.published_by = user.email; }
  if (t.to === 'archived') sets.archived_at = now;
  // Leaving draft (submitted, published, archived) ends "open for feedback". Sent back to draft from review, it opens
  // again if it was open when it was submitted (1 Jan 2027: a submit undone seconds later hid a deck everyone was
  // commenting on); the submit's log entry remembers it (`feedback_open`).
  if (a.feedback_open) sets.feedback_open = null;
  let reopened;
  if (t.to === 'draft' && a.status === 'review') {
    const sub = await env.DB.prepare("SELECT detail FROM audit WHERE target = ? AND action = 'asset.submit' ORDER BY at DESC LIMIT 1").bind(a.id).first();
    if (sub && parseJson(sub.detail, {}).feedback_open) { sets.feedback_open = 1; reopened = true; }
  }
  await env.DB.prepare(`UPDATE assets SET ${Object.keys(sets).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(sets), a.id).run();
  await audit(env.DB, user.email, `asset.${action}`, a.id, { from: a.status, to: t.to, note: str(note, 500) || undefined,
    feedback_open: (action === 'submit' && a.feedback_open) || reopened || undefined });
  return t.to;
}

/**
 * Publish from the asset review (README "Asset review"; owner's decision, 7 Dec 2026: "Only admins and owners can
 * approve. Owners can publish"). Owners only. The feedback tool has already checked that the review is Approved and
 * frozen it; here the approved version becomes the official asset: published (visible to viewers, downloadable by the
 * normal rules) and no longer open for feedback. Audited with the version and whether open comments were published anyway.
 */
async function publishReview(env, user, a, b) {
  if (user.role !== 'owner') throw forbidden('Only owners can publish.');
  const version = str(b.version, 80);
  if (!a.current_version_id || (version && version !== a.current_version_id)) throw new HttpError(409, 'A newer version was uploaded after the approval. Approve the current version first.');
  const now = nowIso();
  const detail = { from: a.status, to: 'published', version: a.current_version_id, via: 'review', forced: b.forced === true || undefined };
  if (a.status === 'published') {
    if (a.feedback_open) await env.DB.prepare('UPDATE assets SET feedback_open = NULL, updated_by = ?, updated_at = ? WHERE id = ?').bind(user.email, now, a.id).run();
    await audit(env.DB, user.email, 'asset.publish_review', a.id, detail);
    return 'published';
  }
  if (!['draft', 'review'].includes(a.status)) throw bad(`A ${a.status} asset can't be published.`);
  await env.DB.prepare('UPDATE assets SET status = ?, published_at = ?, published_by = ?, feedback_open = NULL, updated_by = ?, updated_at = ? WHERE id = ?')
    .bind('published', now, user.email, user.email, now, a.id).run();
  await audit(env.DB, user.email, 'asset.publish_review', a.id, detail);
  return 'published';
}

export async function changeStatus(env, user, id, b, ctx) {
  const a = await loadVisible(env, user, id);
  const action = str(b.action, 20);
  if (action === 'publish_review') {
    const status = await publishReview(env, user, a, b);
    if (a.status !== 'published') await notifyTransitions(env, ctx, user, [{ asset: a, action: 'approve', note: '' }]);
    return { status };
  }
  // A draft open for feedback is published from its review (owners; publish_review above), not by Approve & publish.
  if (action === 'approve' && a.feedback_open && user.role !== 'owner') throw forbidden('This draft is under review: an owner publishes it once the review is Approved.');
  const pol = await policy(env);
  const status = await transition(env, user, a, action, b.note, { requireReview: pol.requireReview, ownerOnly: pol.ownerOnly });
  await notifyTransitions(env, ctx, user, [{ asset: a, action, note: str(b.note, 500) }]);
  return { status };
}

/** Bulk: { ids, action?, patch?: { add_tags, remove_tags, add_collections, remove_collections, ...fields } }. */
export async function bulk(env, user, b, ctx) {
  if (!atLeast(user, 'contributor')) throw forbidden();
  const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(String))].slice(0, 500) : [];
  if (!ids.length) throw bad('Select at least one asset.');
  const patch = b.patch && typeof b.patch === 'object' ? b.patch : null;
  const fields = patch ? fieldsFrom(Object.fromEntries(Object.entries(patch).filter(([k]) => !['add_tags', 'remove_tags', 'add_collections', 'remove_collections', 'title', 'type', 'feedback_open'].includes(k))), user) : {};
  const done = []; const skipped = []; const moved = [];
  const pol = await policy(env);
  const requireReview = b.action ? pol.requireReview : false;
  for (const id of ids) {
    try {
      const a = await loadVisible(env, user, id);
      if (patch) {
        if (!canEdit(user, a, pol.ownerOnly)) throw forbidden(atLeast(user, 'admin') ? 'Published: only owners can change it.' : 'Not yours to edit.');
        if (fields.featured && openForFeedback(a)) throw bad('Drafts open for feedback can\'t be featured.');
        if (Object.keys(fields).length) await env.DB.prepare(`UPDATE assets SET ${Object.keys(fields).map((k) => `${k} = ?`).join(', ')}, updated_by = ?, updated_at = ? WHERE id = ?`).bind(...Object.values(fields), user.email, nowIso(), a.id).run();
        const stmts = [];
        for (const t of cleanTags(patch.add_tags)) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO asset_tags (asset_id, tag) VALUES (?, ?)').bind(a.id, t));
        for (const t of cleanTags(patch.remove_tags)) stmts.push(env.DB.prepare('DELETE FROM asset_tags WHERE asset_id = ? AND tag = ?').bind(a.id, t));
        for (const c of (patch.add_collections || []).map(String)) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO asset_collections (asset_id, collection_id, added_at) SELECT ?, id, ? FROM collections WHERE id = ?').bind(a.id, nowIso(), c));
        for (const c of (patch.remove_collections || []).map(String)) stmts.push(env.DB.prepare('DELETE FROM asset_collections WHERE asset_id = ? AND collection_id = ?').bind(a.id, c));
        if (stmts.length) await env.DB.batch(stmts);
      }
      if (b.action) {
        await transition(env, user, a, str(b.action, 20), b.note, { requireReview, ownerOnly: pol.ownerOnly });
        moved.push({ asset: a, action: str(b.action, 20), note: str(b.note, 500) });
      }
      done.push(id);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      skipped.push({ id, reason: e.message });
    }
  }
  await audit(env.DB, user.email, 'asset.bulk', null, { action: b.action || null, fields: Object.keys(fields), count: done.length });
  if (moved.length) await notifyTransitions(env, ctx, user, moved);
  return { done, skipped };
}

export async function newVersion(env, user, id, b) {
  const a = await loadManageable(env, user, id);
  const max = await env.DB.prepare('SELECT COALESCE(MAX(version), 0) AS n FROM asset_versions WHERE asset_id = ?').bind(a.id).first();
  const v = await addVersion(env, user, a, b, max.n + 1);
  await audit(env.DB, user.email, 'asset.version', a.id, { version: v.version, name: v.original_name });
  return { version_id: v.id, version: v.version };
}

export async function restoreVersion(env, user, id, vid) {
  const a = await loadManageable(env, user, id);
  const v = await loadVersion(env, a, vid);
  await env.DB.prepare('UPDATE assets SET current_version_id = ?, width = ?, height = ?, format = ?, orientation = ?, sha256 = ?, is_vector = ?, updated_by = ?, updated_at = ? WHERE id = ?')
    .bind(v.id, v.width, v.height, v.original_type, orientationOf(v.width, v.height), v.sha256, v.original_type === 'image/svg+xml' ? 1 : 0, user.email, nowIso(), a.id).run();
  await audit(env.DB, user.email, 'asset.version_restore', a.id, { version: v.version });
  return { ok: true, version: v.version };
}

/** Attach thumbnail/preview/web master made later (e.g. after a server-made master). */
export async function attachDerivatives(env, user, id, vid, b) {
  const a = await loadFinishable(env, user, id);
  const v = await loadVersion(env, a, vid);
  const sets = {};
  for (const k of ['thumb', 'preview', 'master']) {
    const u = await claimUpload(env, user, b[k], { optional: true });
    if (u) { sets[`${k}_key`] = u.key; if (k === 'master') { sets.master_type = u.type; sets.master_size = u.size; } }
  }
  if (Number.isInteger(b.width) && Number.isInteger(b.height)) { sets.width = b.width; sets.height = b.height; }
  if (!Object.keys(sets).length) throw bad('Nothing to attach.');
  await env.DB.prepare(`UPDATE asset_versions SET ${Object.keys(sets).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(sets), v.id).run();
  if (sets.width && v.id === a.current_version_id) await env.DB.prepare('UPDATE assets SET width = ?, height = ?, orientation = ? WHERE id = ?').bind(sets.width, sets.height, orientationOf(sets.width, sets.height), a.id).run();
  await audit(env.DB, user.email, 'asset.derivatives', a.id, { version: v.version, added: Object.keys(sets) });
  return { ok: true };
}

/**
 * The page images of a PDF version, made in the browser when it is uploaded (public/js/pdfpages.js; owner, 1 Jan 2027:
 * slides and speaker notes built automatically): body { pages: [{ upload, width, height, notes? }] }, in page order.
 * Once per version (a second call is a 409: the pages are there). Who may change the asset's files may do this.
 */
export async function attachPages(env, user, id, vid, b) {
  const a = await loadFinishable(env, user, id);
  const v = await loadVersion(env, a, vid);
  if (v.original_type !== 'application/pdf') throw bad('Only a PDF has pages.');
  const list = Array.isArray(b.pages) ? b.pages : [];
  if (!list.length || list.length > 300) throw bad('Send between 1 and 300 pages.');
  const have = await env.DB.prepare("SELECT COUNT(*) AS n FROM asset_files WHERE asset_id = ? AND kind = 'page' AND archived_at IS NULL AND json_extract(meta, '$.version') = ?").bind(a.id, v.id).first();
  if (have.n) throw new HttpError(409, 'This version already has its pages.');
  const now = nowIso();
  const rows = [];
  for (const [i, p] of list.entries()) {
    const w = Number(p.width); const h = Number(p.height);
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > 4096 || h > 4096) throw bad(`Page ${i + 1} has no size.`);
    const u = await claimUpload(env, user, p.upload);
    if (!['image/webp', 'image/jpeg', 'image/png'].includes(u.type)) throw bad(`Page ${i + 1} isn't an image.`);
    const notes = typeof p.notes === 'string' ? p.notes.trim().slice(0, 5000) : '';
    const meta = { page: i + 1, width: w, height: h, version: v.id, ...(notes ? { notes } : {}) };
    rows.push(env.DB.prepare("INSERT INTO asset_files (id, asset_id, kind, label, key, name, type, size, meta, sort, created_by, created_at) VALUES (?, ?, 'page', ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(newId(), a.id, `${a.type === 'deck' ? 'Slide' : 'Page'} ${i + 1}`, u.key, u.name, u.type, u.size, JSON.stringify(meta), i + 1, user.email, now));
  }
  await env.DB.batch(rows);
  await audit(env.DB, user.email, 'asset.pages', a.id, { version: v.version, pages: list.length, notes: list.filter((p) => p.notes).length });
  return { ok: true, pages: list.length };
}

/** Server-made web master (Cloudflare Images) for TIFF/HEIC originals up to 20 MB. Counts as one transformation. */
export async function serverMaster(env, user, id, vid) {
  const a = await loadFinishable(env, user, id);
  const v = await loadVersion(env, a, vid);
  if (v.master_key) return { ok: true, already: true };
  if (!TRANSFORMABLE.has(v.original_type) || v.original_size > BINDING_INPUT_LIMIT) throw bad('Cloudflare can\'t read this original. Upload a JPEG web master instead.');
  const bytes = await makeMaster(env, v);
  const key = `m/${v.id}.jpg`;
  await env.FILES.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
  await env.DB.prepare('UPDATE asset_versions SET master_key = ?, master_type = ?, master_size = ? WHERE id = ?').bind(key, 'image/jpeg', bytes.byteLength, v.id).run();
  await audit(env.DB, user.email, 'asset.server_master', a.id, { version: v.version });
  return { ok: true };
}

export async function addFile(env, user, id, b) {
  const a = await loadManageable(env, user, id);
  const u = await claimUpload(env, user, b.upload);
  const kind = ['format', 'font', 'zip', 'other'].includes(b.kind) ? b.kind : 'format';
  const ext = (u.name.match(/\.([a-z0-9]{1,6})$/i) || [])[1];
  const label = str(b.label, 80) || (ext ? ext.toUpperCase() : u.name);
  const fid = newId();
  const meta = b.meta && typeof b.meta === 'object' && !Array.isArray(b.meta) ? JSON.stringify(b.meta).slice(0, 2000) : '{}';
  await env.DB.prepare('INSERT INTO asset_files (id, asset_id, kind, label, key, name, type, size, meta, sort, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(fid, a.id, kind, label, u.key, u.name, u.type, u.size, meta, Number.isInteger(b.sort) ? b.sort : 0, user.email, nowIso()).run();
  await audit(env.DB, user.email, 'asset.file_add', a.id, { file: fid, label });
  return { id: fid };
}

export async function archiveFile(env, user, id, fid) {
  const a = await loadManageable(env, user, id);
  const r = await env.DB.prepare('UPDATE asset_files SET archived_at = ? WHERE id = ? AND asset_id = ? AND archived_at IS NULL').bind(nowIso(), String(fid), a.id).run();
  if (!r.meta || !r.meta.changes) throw notFound('File not found.');
  await audit(env.DB, user.email, 'asset.file_archive', a.id, { file: fid });
  return { ok: true };
}

/** Which of these SHA-256 hashes are already in the library (duplicate detection on import). */
export async function checkHashes(env, user, hashes) {
  const hs = (Array.isArray(hashes) ? hashes : []).filter((h) => /^[0-9a-f]{64}$/.test(h)).slice(0, 500);
  const out = {};
  for (let i = 0; i < hs.length; i += 80) {
    const chunk = hs.slice(i, i + 80);
    const rows = (await env.DB.prepare(`SELECT v.sha256, a.id, a.title, a.status, a.created_by, a.rights_expires FROM asset_versions v JOIN assets a ON a.id = v.asset_id WHERE v.sha256 IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all()).results;
    for (const r of rows) out[r.sha256] = canSee(user, r) ? { id: r.id, title: r.title, status: r.status } : { hidden: true };
  }
  return { dupes: out };
}
