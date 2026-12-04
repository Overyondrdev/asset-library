// Personal collections ("Add to my collection"): every signed-in person's own sets of assets, to find them again.
// Private: every query is keyed by the person's email, so someone else's collection id answers 404. A collection is
// archived, never deleted; removing an asset only removes the link (user_collection_items is a link table).
// Only assets the person may see are counted and listed (an asset that is later archived or expires drops out).
import { canSee, loadVisible } from './assets.js';
import { bad, notFound } from './http.js';
import { audit, newId, nowIso, str } from './util.js';

const MAX_COLLECTIONS = 100;
const MAX_ITEMS = 1000;

async function own(env, user, id) {
  const c = await env.DB.prepare('SELECT * FROM user_collections WHERE id = ? AND email = ? AND archived_at IS NULL').bind(String(id), user.email).first();
  if (!c) throw notFound('Collection not found.');
  return c;
}

/** The person's collections, each with the ids of the assets in it they may see (newest first). */
export async function listMine(env, user) {
  const cols = (await env.DB.prepare('SELECT id, name, sort, created_at, updated_at FROM user_collections WHERE email = ? AND archived_at IS NULL ORDER BY sort, created_at').bind(user.email).all()).results;
  if (!cols.length) return [];
  const items = (await env.DB.prepare('SELECT i.collection_id, i.added_at, a.id, a.status, a.feedback_open, a.created_by, a.rights_expires FROM user_collection_items i JOIN assets a ON a.id = i.asset_id WHERE i.email = ? ORDER BY i.added_at DESC').bind(user.email).all()).results;
  const by = new Map(cols.map((c) => [c.id, []]));
  for (const r of items) if (by.has(r.collection_id) && r.status !== 'archived' && canSee(user, r)) by.get(r.collection_id).push(r.id);
  return cols.map((c) => ({ ...c, asset_ids: by.get(c.id), count: by.get(c.id).length }));
}

/** { name, asset_id? }: a new collection, optionally with its first asset. */
export async function createMine(env, user, b) {
  const name = str(b.name, 80);
  if (!name) throw bad('Give the collection a name.');
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM user_collections WHERE email = ? AND archived_at IS NULL').bind(user.email).first();
  if (n.n >= MAX_COLLECTIONS) throw bad(`You can have up to ${MAX_COLLECTIONS} collections.`);
  const asset = b.asset_id ? await loadVisible(env, user, str(b.asset_id, 24)) : null;
  const id = newId(10); const now = nowIso();
  await env.DB.prepare('INSERT INTO user_collections (id, email, name, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, user.email, name, 0, now, now).run();
  if (asset) await env.DB.prepare('INSERT OR IGNORE INTO user_collection_items (collection_id, asset_id, email, added_at) VALUES (?, ?, ?, ?)').bind(id, asset.id, user.email, now).run();
  await audit(env.DB, user.email, 'my_collection.create', id, {});
  return { id, name };
}

/** { name } renames; { archive: true } archives (its links are kept, so nothing is lost). */
export async function updateMine(env, user, id, b) {
  const c = await own(env, user, id);
  const sets = {};
  if (b.name != null) { sets.name = str(b.name, 80); if (!sets.name) throw bad('Give the collection a name.'); }
  if (b.archive === true) sets.archived_at = nowIso();
  if (!Object.keys(sets).length) throw bad('Nothing to change.');
  sets.updated_at = nowIso();
  await env.DB.prepare(`UPDATE user_collections SET ${Object.keys(sets).map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND email = ?`).bind(...Object.values(sets), c.id, user.email).run();
  return { ok: true };
}

export async function addToMine(env, user, id, b) {
  const c = await own(env, user, id);
  const a = await loadVisible(env, user, str(b.asset_id, 24));
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM user_collection_items WHERE collection_id = ?').bind(c.id).first();
  if (n.n >= MAX_ITEMS) throw bad(`A collection holds up to ${MAX_ITEMS} assets.`);
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO user_collection_items (collection_id, asset_id, email, added_at) VALUES (?, ?, ?, ?)').bind(c.id, a.id, user.email, now),
    env.DB.prepare('UPDATE user_collections SET updated_at = ? WHERE id = ?').bind(now, c.id),
  ]);
  return { ok: true };
}

export async function removeFromMine(env, user, id, b) {
  const c = await own(env, user, id);
  await env.DB.prepare('DELETE FROM user_collection_items WHERE collection_id = ? AND asset_id = ? AND email = ?').bind(c.id, str(b.asset_id, 24), user.email).run();
  return { ok: true };
}
