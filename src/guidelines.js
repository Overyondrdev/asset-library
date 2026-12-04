// Brand guidelines for the "Brand guidelines" modal on every asset page. Stored in D1 `guidelines` (src/schema.js):
// per asset (scope 'asset'), per collection ('collection') or per asset type ('type'). For an asset, the modal shows the
// most specific level that has any: the asset's own, else its collections', else its type's; none → "Coming soon".
// Owners add and edit them (Manage → Brand guidelines, and on Manage asset); nothing is deleted (archived_at).
// Body: plain text ("## " heading, "- " bullet), rendered escaped by the page; links https only.
import { canSee, loadAsset, loadVisible } from './assets.js';
import { bad, forbidden, notFound } from './http.js';
import { audit, newId, nowIso, parseJson, str } from './util.js';

export const SCOPES = ['asset', 'collection', 'type'];
const TYPE_RE = /^[a-z][a-z0-9-]{1,23}$/;
const ownerOnly = (user) => { if (user.role !== 'owner') throw forbidden('Only owners can change brand guidelines.'); };

function cleanLinks(v) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 10).map((l) => ({ label: str(l && l.label, 120), url: str(l && l.url, 500) })).filter((l) => l.url || l.label).map((l) => {
    if (!/^https:\/\/[^\s<>"]+$/.test(l.url)) throw bad('Links must start with https://');
    return { label: l.label || l.url, url: l.url };
  });
}
function cleanImages(v) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 8).map((x) => ({ asset_id: str(x && x.asset_id, 24), caption: str(x && x.caption, 200) })).filter((x) => /^[a-z0-9]{4,24}$/.test(x.asset_id));
}

/** A guideline for people: images only of assets this person may see. */
async function view(env, user, g) {
  const images = [];
  for (const im of parseJson(g.images, [])) {
    const a = await loadAsset(env, im.asset_id);
    if (a && canSee(user, a) && a.status !== 'archived') images.push({ asset_id: a.id, v: a.current_version_id, vector: !!a.is_vector, title: a.title, caption: im.caption || '' });
  }
  return { id: g.id, scope: g.scope, scope_key: g.scope_key, title: g.title, body: g.body, links: parseJson(g.links, []), images, source: g.source, updated_at: g.updated_at };
}

/** GET /api/assets/:id/guidelines → { level: 'asset' | 'collection' | 'type' | null, items }. */
export async function guidelinesFor(env, user, id) {
  const a = await loadVisible(env, user, id);
  const q = (sql, ...b) => env.DB.prepare(sql).bind(...b).all().then((r) => r.results);
  let level = null; let rows = await q("SELECT * FROM guidelines WHERE archived_at IS NULL AND scope = 'asset' AND scope_key = ? ORDER BY sort, title", a.id);
  if (rows.length) level = 'asset';
  if (!rows.length) {
    const cols = (await q('SELECT collection_id FROM asset_collections WHERE asset_id = ?', a.id)).map((r) => r.collection_id);
    if (cols.length) rows = await q(`SELECT * FROM guidelines WHERE archived_at IS NULL AND scope = 'collection' AND scope_key IN (${cols.map(() => '?').join(',')}) ORDER BY sort, title`, ...cols);
    if (rows.length) level = 'collection';
  }
  if (!rows.length) {
    rows = await q("SELECT * FROM guidelines WHERE archived_at IS NULL AND scope = 'type' AND scope_key = ? ORDER BY sort, title", a.type);
    if (rows.length) level = 'type';
  }
  const items = [];
  for (const g of rows) items.push(await view(env, user, g));
  return { level, items, asset: { id: a.id, title: a.title, type: a.type } };
}

// ---------- owners: list, add, change, archive ----------
export async function listGuidelines(env, user) {
  ownerOnly(user);
  const rows = (await env.DB.prepare('SELECT * FROM guidelines WHERE archived_at IS NULL ORDER BY scope, scope_key, sort, title').all()).results;
  const out = [];
  for (const g of rows) out.push(await view(env, user, g));
  return out;
}

function fields(b, { creating = false } = {}) {
  const f = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  if (has('title') || creating) { f.title = str(b.title, 160); if (!f.title) throw bad('Give the guideline a title.'); }
  if (has('body')) f.body = str(b.body, 8000);
  if (has('links')) f.links = JSON.stringify(cleanLinks(b.links));
  if (has('images')) f.images = JSON.stringify(cleanImages(b.images));
  if (has('source')) f.source = str(b.source, 300);
  if (has('sort')) f.sort = Number.isInteger(b.sort) ? b.sort : 0;
  return f;
}

export async function createGuideline(env, user, b) {
  ownerOnly(user);
  const scope = str(b.scope, 20);
  const key = str(b.scope_key, 40);
  if (!SCOPES.includes(scope)) throw bad('Scope must be asset, collection or type.');
  if (scope === 'asset' && !(await loadAsset(env, key))) throw bad('That asset doesn\'t exist.');
  if (scope === 'collection' && !(await env.DB.prepare('SELECT 1 FROM collections WHERE id = ?').bind(key).first())) throw bad('That collection doesn\'t exist.');
  if (scope === 'type' && !TYPE_RE.test(key)) throw bad('Type must be a short word like logo, font or photo.');
  const f = fields(b, { creating: true });
  const now = nowIso();
  const row = { body: '', links: '[]', images: '[]', source: '', sort: 0, ...f, id: newId(10), scope, scope_key: key, created_by: user.email, created_at: now, updated_by: user.email, updated_at: now };
  await env.DB.prepare(`INSERT INTO guidelines (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
  await audit(env.DB, user.email, 'guideline.create', row.id, { scope, scope_key: key, title: row.title });
  return { id: row.id };
}

export async function updateGuideline(env, user, id, b) {
  ownerOnly(user);
  const g = await env.DB.prepare('SELECT * FROM guidelines WHERE id = ? AND archived_at IS NULL').bind(String(id)).first();
  if (!g) throw notFound('Guideline not found.');
  const f = fields(b);
  if (b.archive === true) f.archived_at = nowIso();
  if (!Object.keys(f).length) throw bad('Nothing to change.');
  f.updated_by = user.email; f.updated_at = nowIso();
  await env.DB.prepare(`UPDATE guidelines SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(f), g.id).run();
  await audit(env.DB, user.email, b.archive === true ? 'guideline.archive' : 'guideline.edit', g.id, { fields: Object.keys(f).filter((k) => !k.startsWith('updated_')) });
  return { ok: true };
}
