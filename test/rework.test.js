// The asset page rework (Dec 2026): management by Brand admins and owners (off the asset page), admin access by owners, brand guidelines, personal collections, Featured assets and
// the "Recently added" filter. Through the Worker's fetch handler, as fictional people (scripts/check.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';
import { featuredAssets, isRecent, sortAssets } from '../public/js/rules.js';
import { ADMIN, call, CONTRIB, makeEnv, NEWBIE, OWNER, publishedPhoto, STAFF, upload } from './helpers.js';

async function roles(env) {
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } });
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: CONTRIB, role: 'contributor' } });
}
async function contribDraft(env, title = 'Open day flyer') {
  const original = await upload(env, worker, CONTRIB, new Uint8Array(100).fill(4));
  const r = await call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'flyer', title, original, width: 900, height: 1270 } });
  assert.equal(r.status, 201);
  return r.data.id;
}

test('managing assets: Brand admins and owners (versions, extra files, Manage asset, editing published assets, archive); 403 for everyone else', async () => {
  const env = await makeEnv();
  await roles(env);
  const id = await publishedPhoto(env, worker);
  const vid = (await call(env, worker, `/api/manage/assets/${id}`, { as: OWNER })).data.version.id;
  for (const who of [CONTRIB, STAFF]) {
    const v2 = await upload(env, worker, OWNER, new Uint8Array(20).fill(9), { name: 'v2.jpg' });
    assert.equal((await call(env, worker, `/api/manage/assets/${id}`, { as: who })).status, 403, `manage page data: ${who}`);
    assert.equal((await call(env, worker, `/api/assets/${id}/versions`, { method: 'POST', as: who, body: { original: v2 } })).status, 403, `new version: ${who}`);
    assert.equal((await call(env, worker, `/api/assets/${id}/versions/${vid}/restore`, { method: 'POST', as: who })).status, 403, `restore version: ${who}`);
    assert.equal((await call(env, worker, `/api/assets/${id}/files`, { method: 'POST', as: who, body: { upload: v2, label: 'EPS' } })).status, 403, `extra file: ${who}`);
    assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: who, body: { title: 'Nope' } })).status, 403, `edit published: ${who}`);
    for (const action of ['unpublish', 'archive']) assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: who, body: { action } })).status, 403, `${action}: ${who}`);
    assert.deepEqual((await call(env, worker, '/api/assets/bulk', { method: 'POST', as: who, body: { ids: [id], action: 'archive' } })).data?.done || [], [], `bulk archive: ${who}`);
  }
  // the asset page carries no management section (no versions, no guidelines list); only the small Manage link flag
  const page = await call(env, worker, `/api/assets/${id}`, { as: ADMIN });
  assert.equal(page.data.versions, undefined);
  assert.equal(page.data.guidelines, undefined);
  assert.deepEqual([page.data.can.manage, page.data.can.edit, page.data.can.feature, page.data.can.archive], [true, true, true, true]);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: CONTRIB })).data.can.manage, false);
  // a Brand admin does all of it through Manage asset
  const m = await call(env, worker, `/api/manage/assets/${id}`, { as: ADMIN });
  assert.equal(m.status, 200);
  assert.equal(m.data.versions.length, 1);
  const eps = await upload(env, worker, ADMIN, new Uint8Array(30), { name: 'logo.eps', type: 'application/postscript', role: 'file' });
  const f = await call(env, worker, `/api/assets/${id}/files`, { method: 'POST', as: ADMIN, body: { upload: eps, label: 'EPS (print)' } });
  assert.equal(f.status, 201);
  assert.equal((await call(env, worker, `/api/assets/${id}/files/${f.data.id}/archive`, { method: 'POST', as: CONTRIB })).status, 403);
  assert.equal((await call(env, worker, `/api/assets/${id}/files/${f.data.id}/archive`, { method: 'POST', as: ADMIN })).status, 200);
  const v3 = await upload(env, worker, ADMIN, new Uint8Array(40).fill(1), { name: 'v3.jpg' });
  assert.equal((await call(env, worker, `/api/assets/${id}/versions`, { method: 'POST', as: ADMIN, body: { original: v3, width: 400, height: 300 } })).data.version, 2);
  assert.equal((await call(env, worker, `/api/assets/${id}/versions/${vid}/restore`, { method: 'POST', as: ADMIN })).status, 200);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { title: 'Classroom, retouched', verticals: ['education'] } })).status, 200);
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'unpublish' } })).data.status, 'draft');
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'approve' } })).data.status, 'published');
  assert.deepEqual((await call(env, worker, '/api/assets/bulk', { method: 'POST', as: ADMIN, body: { ids: [id], action: 'archive' } })).data.done, [id]);
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'restore' } })).status, 404, 'archived: contributors don\'t even see it');
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { credit: 'Yondr' } })).status, 200, 'archived: admins edit');
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'restore' } })).data.status, 'draft');
  // owners too
  assert.equal((await call(env, worker, `/api/manage/assets/${id}`, { as: OWNER })).status, 200);
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: OWNER, body: { action: 'archive' } })).data.status, 'archived');
  // brand guidelines stay owners only, also from Manage asset
  assert.equal((await call(env, worker, '/api/guidelines', { method: 'POST', as: ADMIN, body: { scope: 'asset', scope_key: id, title: 'x' } })).status, 403);
  const audit = env.DB.sqlite.prepare('SELECT action, actor FROM audit').all();
  for (const action of ['asset.version', 'asset.file_add', 'asset.restore', 'asset.unpublish']) assert.ok(audit.some((r) => r.action === action && r.actor === ADMIN), action);
});

test('the review queue stays: uploaders edit and submit their own drafts, Brand admins edit, approve and return; uploads still finish', async () => {
  const env = await makeEnv();
  await roles(env);
  const id = await contribDraft(env);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: CONTRIB, body: { title: 'Open day flyer 2027' } })).status, 200);
  // the uploader finishes their upload (preview / web master), but adds no versions or extra files
  const thumb = await upload(env, worker, CONTRIB, new Uint8Array(10), { name: 't.webp', type: 'image/webp', role: 'thumb' });
  const vid = (await call(env, worker, `/api/assets/${id}`, { as: CONTRIB })).data.version.id;
  assert.equal((await call(env, worker, `/api/assets/${id}/versions/${vid}/derivatives`, { method: 'POST', as: CONTRIB, body: { thumb } })).status, 200);
  const v2 = await upload(env, worker, CONTRIB, new Uint8Array(10).fill(3), { name: 'v2.png', type: 'image/png' });
  assert.equal((await call(env, worker, `/api/assets/${id}/versions`, { method: 'POST', as: CONTRIB, body: { original: v2 } })).status, 403);
  assert.equal((await call(env, worker, `/api/assets/${id}/files`, { method: 'POST', as: CONTRIB, body: { upload: v2 } })).status, 403);
  const page = await call(env, worker, `/api/assets/${id}`, { as: CONTRIB });
  assert.deepEqual([page.data.can.edit, page.data.can.submit, page.data.can.manage], [true, true, false]);
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } })).data.status, 'review');
  // in review: the uploader can withdraw but not edit; a Brand admin edits and returns or approves
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: CONTRIB, body: { title: 'x' } })).status, 403);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: CONTRIB })).data.can.withdraw, true);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { credit: 'Yondr' } })).status, 200);
  const bulk = await call(env, worker, '/api/assets/bulk', { method: 'POST', as: ADMIN, body: { ids: [id], patch: { add_tags: ['open day'] }, action: 'approve' } });
  assert.deepEqual(bulk.data.done, [id]);
  // published: the uploader can't change or archive it any more
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: CONTRIB, body: { credit: 'x' } })).status, 403);
  const arch = await call(env, worker, '/api/assets/bulk', { method: 'POST', as: CONTRIB, body: { ids: [id], action: 'archive' } });
  assert.deepEqual(arch.data.done, []);
});

test('the setting "Who manages assets" (owners only to change): Owners only narrows management to owners; the old setting is ignored', async () => {
  const env = await makeEnv();
  await roles(env);
  const id = await publishedPhoto(env, worker);
  assert.equal((await call(env, worker, '/api/me', { as: ADMIN })).data.settings.asset_managers, 'admins');
  assert.equal((await call(env, worker, '/api/settings', { method: 'PATCH', as: ADMIN, body: { key: 'asset_managers', value: 1 } })).status, 403);
  assert.equal((await call(env, worker, '/api/settings', { method: 'PATCH', as: OWNER, body: { key: 'asset_managers', value: 2 } })).status, 400);
  // a stored row of the old setting is harmless: never read, and it can't be changed any more
  env.DB.sqlite.prepare("INSERT INTO settings (key, value, updated_by, updated_at) VALUES ('owner_only_management', '1', 'x', 'x')").run();
  assert.equal((await call(env, worker, '/api/settings', { method: 'PATCH', as: OWNER, body: { key: 'owner_only_management', value: 0 } })).status, 400);
  assert.equal((await call(env, worker, `/api/manage/assets/${id}`, { as: ADMIN })).status, 200);
  assert.equal((await call(env, worker, '/api/settings', { method: 'PATCH', as: OWNER, body: { key: 'asset_managers', value: 1 } })).status, 200);
  const me = (await call(env, worker, '/api/me', { as: ADMIN })).data.settings;
  assert.deepEqual([me.asset_managers, me.owner_only_management], ['owners', true]);
  assert.equal((await call(env, worker, `/api/manage/assets/${id}`, { as: ADMIN })).status, 403);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { title: 'Nope' } })).status, 403);
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'archive' } })).status, 403);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: ADMIN })).data.can.manage, false);
  assert.equal((await call(env, worker, `/api/manage/assets/${id}`, { as: OWNER })).status, 200);
  assert.equal((await call(env, worker, '/api/settings', { method: 'PATCH', as: OWNER, body: { key: 'asset_managers', value: 0 } })).status, 200);
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'archive' } })).data.status, 'archived');
  assert.equal((await call(env, worker, `/api/manage/assets/${id}`, { as: CONTRIB })).status, 403);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM audit WHERE action = 'setting.change' AND target = 'asset_managers'").get().n, 2);
});

test('admin access: only owners give or take away Brand admin (and Owner); Brand admins still manage Contributors; audited', async () => {
  const env = await makeEnv();
  await roles(env);
  const people = await call(env, worker, '/api/people', { as: ADMIN });
  assert.equal(people.data.can_change_admin, false);
  assert.equal((await call(env, worker, '/api/people', { as: OWNER })).data.can_change_admin, true);
  // a Brand admin can't make anyone an admin or owner, demote an admin, or remove an admin's role (403)
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: ADMIN, body: { email: NEWBIE, role: 'admin' } })).status, 403);
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: ADMIN, body: { email: CONTRIB, role: 'admin' } })).status, 403);
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: ADMIN, body: { email: NEWBIE, role: 'owner' } })).status, 403);
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: ADMIN, body: { email: ADMIN, role: 'contributor' } })).status, 403);
  assert.equal((await call(env, worker, '/api/people/remove', { method: 'POST', as: ADMIN, body: { email: ADMIN } })).status, 403);
  assert.equal((await call(env, worker, '/api/me', { as: NEWBIE })).data.role, 'viewer');
  assert.equal((await call(env, worker, '/api/me', { as: ADMIN })).data.role, 'admin');
  // contributors and viewers can't change roles at all
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: CONTRIB, body: { email: NEWBIE, role: 'contributor' } })).status, 403);
  // a Brand admin still adds and removes Contributors (as before)
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: ADMIN, body: { email: NEWBIE, role: 'contributor' } })).status, 200);
  assert.equal((await call(env, worker, '/api/people/remove', { method: 'POST', as: ADMIN, body: { email: NEWBIE } })).status, 200);
  // owners grant and revoke admin access
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: NEWBIE, role: 'admin' } })).status, 200);
  assert.equal((await call(env, worker, '/api/me', { as: NEWBIE })).data.role, 'admin');
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: NEWBIE, role: 'contributor' } })).status, 200);
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: NEWBIE, role: 'admin' } })).status, 200);
  assert.equal((await call(env, worker, '/api/people/remove', { method: 'POST', as: OWNER, body: { email: NEWBIE } })).status, 200);
  assert.equal((await call(env, worker, '/api/me', { as: NEWBIE })).data.role, 'viewer');
  const audit = env.DB.sqlite.prepare("SELECT action, actor, target, detail FROM audit WHERE action LIKE 'role.%' AND target = ?").all(NEWBIE);
  assert.deepEqual(audit.map((r) => [r.action, r.actor === OWNER ? 'owner' : 'admin']), [
    ['role.set', 'admin'], ['role.remove', 'admin'], ['role.set', 'owner'], ['role.set', 'owner'], ['role.set', 'owner'], ['role.remove', 'owner']]);
});

test('guidelines: asset-specific first, then collection, then type; none = coming soon; owners edit, nobody else', async () => {
  const env = await makeEnv();
  await roles(env);
  const photo = await publishedPhoto(env, worker);
  const deckOriginal = await upload(env, worker, OWNER, new Uint8Array(50), { name: 'deck.pdf', type: 'application/pdf' });
  const deck = (await call(env, worker, '/api/assets', { method: 'POST', as: OWNER, body: { type: 'deck', title: 'School deck', original: deckOriginal, status: 'published' } })).data.id;
  // seeded from existing brand material: the photo type has guidelines, decks have none yet
  const seeded = await call(env, worker, `/api/assets/${photo}/guidelines`);
  assert.equal(seeded.data.level, 'type');
  assert.equal(seeded.data.items[0].title, 'Using Yondr photography');
  const none = await call(env, worker, `/api/assets/${deck}/guidelines`);
  assert.deepEqual([none.data.level, none.data.items.length], [null, 0]);
  // only owners add, change or archive guidelines
  const body = { scope: 'type', scope_key: 'deck', title: 'Deck basics', body: '## Use\n- Keep the cover slide' };
  for (const who of [ADMIN, CONTRIB, STAFF]) {
    assert.equal((await call(env, worker, '/api/guidelines', { method: 'POST', as: who, body })).status, 403, who);
    assert.equal((await call(env, worker, '/api/guidelines', { as: who })).status, 403, who);
  }
  assert.equal((await call(env, worker, '/api/guidelines', { method: 'POST', as: OWNER, body: { ...body, links: [{ label: 'x', url: 'javascript:alert(1)' }] } })).status, 400);
  const t = await call(env, worker, '/api/guidelines', { method: 'POST', as: OWNER, body });
  assert.equal(t.status, 201);
  assert.equal((await call(env, worker, `/api/assets/${deck}/guidelines`)).data.level, 'type');
  // a collection's guidelines win over the type's, the asset's own over both
  const col = await call(env, worker, '/api/collections', { method: 'POST', as: OWNER, body: { name: 'School decks' } });
  await call(env, worker, `/api/assets/${deck}`, { method: 'PATCH', as: OWNER, body: { collections: [col.data.id] } });
  await call(env, worker, '/api/guidelines', { method: 'POST', as: OWNER, body: { scope: 'collection', scope_key: col.data.id, title: 'School decks: tone' } });
  assert.equal((await call(env, worker, `/api/assets/${deck}/guidelines`)).data.items[0].title, 'School decks: tone');
  const own = await call(env, worker, '/api/guidelines', { method: 'POST', as: OWNER, body: { scope: 'asset', scope_key: deck, title: 'This deck', body: 'Use the 2027 version.', links: [{ label: 'Source', url: 'https://example.com/deck' }], images: [{ asset_id: photo, caption: 'Cover photo' }] } });
  const g = await call(env, worker, `/api/assets/${deck}/guidelines`);
  assert.equal(g.data.level, 'asset');
  assert.deepEqual(g.data.items.map((x) => x.title), ['This deck']);
  assert.deepEqual(g.data.items[0].links, [{ label: 'Source', url: 'https://example.com/deck' }]);
  assert.equal(g.data.items[0].images[0].asset_id, photo);
  // archived: back to the next level; nothing is deleted
  assert.equal((await call(env, worker, `/api/guidelines/${own.data.id}`, { method: 'PATCH', as: ADMIN, body: { archive: true } })).status, 403);
  assert.equal((await call(env, worker, `/api/guidelines/${own.data.id}`, { method: 'PATCH', as: OWNER, body: { archive: true } })).status, 200);
  assert.equal((await call(env, worker, `/api/assets/${deck}/guidelines`)).data.level, 'collection');
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM guidelines WHERE id = ?').get(own.data.id).n, 1);
  // someone who can't see the asset can't read its guidelines either
  const draft = await contribDraft(env);
  assert.equal((await call(env, worker, `/api/assets/${draft}/guidelines`)).status, 404);
  // the seed is applied once and never overwrites an owner's edit
  const logo = env.DB.sqlite.prepare("SELECT id FROM guidelines WHERE scope = 'type' AND scope_key = 'logo'").get();
  assert.equal((await call(env, worker, `/api/guidelines/${logo.id}`, { method: 'PATCH', as: OWNER, body: { title: 'Using the wordmark' } })).status, 200);
  const { resetSchemaCache } = await import('../src/schema.js');
  resetSchemaCache();
  await call(env, worker, '/api/me');
  assert.equal(env.DB.sqlite.prepare('SELECT title FROM guidelines WHERE id = ?').get(logo.id).title, 'Using the wordmark');
});

test('personal collections are private to each person', async () => {
  const env = await makeEnv();
  await roles(env);
  const photo = await publishedPhoto(env, worker);
  const c = await call(env, worker, '/api/my/collections', { method: 'POST', as: STAFF, body: { name: 'Pitch deck images', asset_id: photo } });
  assert.equal(c.status, 201);
  const mine = await call(env, worker, '/api/my/collections', { as: STAFF });
  assert.deepEqual(mine.data.collections.map((x) => [x.name, x.asset_ids]), [['Pitch deck images', [photo]]]);
  // someone else (even an owner) neither sees nor changes it
  assert.deepEqual((await call(env, worker, '/api/my/collections', { as: OWNER })).data.collections, []);
  for (const who of [OWNER, NEWBIE]) {
    assert.equal((await call(env, worker, `/api/my/collections/${c.data.id}/items`, { method: 'POST', as: who, body: { asset_id: photo } })).status, 404);
    assert.equal((await call(env, worker, `/api/my/collections/${c.data.id}/items/remove`, { method: 'POST', as: who, body: { asset_id: photo } })).status, 404);
    assert.equal((await call(env, worker, `/api/my/collections/${c.data.id}`, { method: 'PATCH', as: who, body: { name: 'Mine now' } })).status, 404);
  }
  // only assets the person can see go in
  const draft = await contribDraft(env);
  assert.equal((await call(env, worker, `/api/my/collections/${c.data.id}/items`, { method: 'POST', as: STAFF, body: { asset_id: draft } })).status, 404);
  // remove, rename, archive (kept, not deleted)
  assert.equal((await call(env, worker, `/api/my/collections/${c.data.id}/items/remove`, { method: 'POST', as: STAFF, body: { asset_id: photo } })).status, 200);
  assert.equal((await call(env, worker, '/api/my/collections', { as: STAFF })).data.collections[0].count, 0);
  assert.equal((await call(env, worker, `/api/my/collections/${c.data.id}`, { method: 'PATCH', as: STAFF, body: { archive: true } })).status, 200);
  assert.deepEqual((await call(env, worker, '/api/my/collections', { as: STAFF })).data.collections, []);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM user_collections').get().n, 1);
  // an asset that is archived later drops out of the collection without anything being deleted
  const c2 = await call(env, worker, '/api/my/collections', { method: 'POST', as: STAFF, body: { name: 'Keep', asset_id: photo } });
  await call(env, worker, `/api/assets/${photo}/status`, { method: 'POST', as: OWNER, body: { action: 'archive' } });
  assert.equal((await call(env, worker, '/api/my/collections', { as: STAFF })).data.collections.find((x) => x.id === c2.data.id).count, 0);
  // the curated collections are untouched
  assert.equal((await call(env, worker, '/api/collections')).status, 200);
});

test('the Featured flag: Brand admins and owners only; the catalogue carries it', async () => {
  const env = await makeEnv();
  await roles(env);
  const id = await publishedPhoto(env, worker);
  for (const who of [STAFF, CONTRIB]) assert.equal((await call(env, worker, '/api/assets/featured', { method: 'POST', as: who, body: { ids: [id], featured: true } })).status, 403, who);
  const r = await call(env, worker, '/api/assets/featured', { method: 'POST', as: ADMIN, body: { ids: [id], featured: true } });
  assert.deepEqual(r.data.done, [id]);
  const cat = (await call(env, worker, '/api/catalog')).data.assets;
  assert.equal(cat[0].featured, true);
  assert.ok(cat[0].featured_at);
  assert.equal((await call(env, worker, '/api/assets/featured', { method: 'POST', as: OWNER, body: { ids: [id], featured: false } })).status, 200);
  assert.equal((await call(env, worker, '/api/catalog')).data.assets[0].featured, false);
  // a PATCH with featured still needs a Brand admin
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: CONTRIB, body: { featured: true } })).status, 403);
  assert.ok(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM audit WHERE action = 'asset.feature'").get().n === 1);
});

test('Recently added: a sort and a filter (last 30 days); Featured order', () => {
  const now = Date.parse('2026-12-03T12:00:00Z');
  const a = [
    { id: 'old', title: 'Old', published_at: '2026-09-01T00:00:00Z', featured: 0, downloads: 9, sort: 0 },
    { id: 'new', title: 'New', published_at: '2026-12-01T00:00:00Z', featured: 1, featured_at: '2026-12-02T00:00:00Z', downloads: 0, sort: 0 },
    { id: 'mid', title: 'Mid', published_at: '2026-11-10T00:00:00Z', featured: 1, featured_at: '2026-11-11T00:00:00Z', downloads: 2, sort: 0 },
    { id: 'draft', title: 'Draft', created_at: '2026-12-02T00:00:00Z', featured: 0, downloads: 0, sort: 0 },
  ];
  assert.deepEqual(a.filter((x) => isRecent(x, now)).map((x) => x.id), ['new', 'mid', 'draft']);
  assert.deepEqual(sortAssets(a, 'new').map((x) => x.id), ['draft', 'new', 'mid', 'old']);
  assert.deepEqual(sortAssets(a, 'az').map((x) => x.id), ['draft', 'mid', 'new', 'old']);
  assert.deepEqual(featuredAssets(a).map((x) => x.id), ['new', 'mid']);
  assert.equal(isRecent({ published_at: 'not a date' }, now), false);
});
