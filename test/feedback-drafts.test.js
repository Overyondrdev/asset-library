// "Draft: open for feedback" (Dec 2026): a draft that Brand admins and owners share with every signed-in member of
// staff for comments. Viewable by everyone (catalogue, asset page, thumbnail, preview, page images); downloadable only
// by Brand admins, owners and the uploader; never featured or "Recently added"; ordinary drafts stay hidden.
// Through the Worker's fetch handler, as fictional people (scripts/check.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';
import { featuredAssets, isRecent } from '../public/js/rules.js';
import { ADMIN, call, CONTRIB, makeEnv, OWNER, STAFF, upload } from './helpers.js';

async function setup() {
  const env = await makeEnv();
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } });
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: CONTRIB, role: 'contributor' } });
  // A two-page flyer draft by a contributor, with a preview, a thumbnail and one image per page (kind 'page').
  const original = await upload(env, worker, CONTRIB, new Uint8Array(200).fill(5), { name: 'flyer.pdf', type: 'application/pdf' });
  const thumb = await upload(env, worker, CONTRIB, new Uint8Array(10).fill(1), { name: 't.webp', type: 'image/webp', role: 'thumb' });
  const preview = await upload(env, worker, CONTRIB, new Uint8Array(20).fill(2), { name: 'p.webp', type: 'image/webp', role: 'preview' });
  const r = await call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'flyer', title: 'School flyer: option 1', original, thumb, preview, verticals: ['education'], collections: [] } });
  assert.equal(r.status, 201);
  const id = r.data.id;
  const now = new Date().toISOString();
  for (const n of [1, 2]) {
    env.DB.sqlite.prepare("INSERT INTO asset_files (id, asset_id, kind, label, key, name, type, size, meta, sort, created_by, created_at) VALUES (?, ?, 'page', ?, ?, ?, 'image/webp', 3, ?, ?, ?, ?)")
      .run(`pg${n}${id}`.slice(0, 20), id, `Page ${n}`, `u/pg/${id}-${n}.webp`, `page-${n}.webp`, JSON.stringify({ page: n, width: 1583, height: 2048 }), n, CONTRIB, now);
    await env.FILES.put(`u/pg/${id}-${n}.webp`, new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: 'image/webp' } });
  }
  const other = await upload(env, worker, CONTRIB, new Uint8Array(100).fill(9), { name: 'other.pdf', type: 'application/pdf' });
  const plain = (await call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'flyer', title: 'Ordinary draft', original: other } })).data.id;
  return { env, id, plain };
}
const ids = (r) => r.data.assets.map((a) => a.id);

test('only Brand admins and owners open a draft for feedback, only drafts, and it is audited', async () => {
  const { env, id } = await setup();
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: CONTRIB, body: { feedback_open: true } })).status, 403, 'the uploader can\'t');
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: STAFF, body: { feedback_open: true } })).status, 404, 'viewers don\'t even see it');
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { feedback_open: true } })).status, 200);
  const audit = env.DB.sqlite.prepare("SELECT actor FROM audit WHERE action = 'asset.feedback_open' AND target = ?").all(id);
  assert.deepEqual(audit.map((r) => r.actor), [ADMIN]);
  // not on a published asset
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: OWNER, body: { action: 'approve' } })).data.status, 'published');
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: OWNER, body: { feedback_open: true } })).status, 400);
  // publishing ended it: unpublished again, it is an ordinary (hidden) draft
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: OWNER, body: { action: 'unpublish' } })).data.status, 'draft');
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: STAFF })).status, 404);
  // bulk edit can't open drafts (only one at a time, from Manage asset)
  await call(env, worker, '/api/assets/bulk', { method: 'POST', as: OWNER, body: { ids: [id], patch: { feedback_open: true } } });
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: STAFF })).status, 404);
});

test('every member of staff sees it (catalogue, asset page, thumbnail, preview, pages); nobody downloads it until it is published', async () => {
  const { env, id, plain } = await setup();
  // before: an ordinary draft, hidden from viewers
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: STAFF })).status, 404);
  assert.ok(!ids(await call(env, worker, '/api/catalog', { as: STAFF })).includes(id));
  await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: OWNER, body: { feedback_open: true } });

  const cat = await call(env, worker, '/api/catalog?vertical=education', { as: STAFF });
  const tile = cat.data.assets.find((a) => a.id === id);
  assert.equal(tile.status, 'draft');
  assert.equal(tile.feedback_open, true);
  assert.ok(!ids(cat).includes(plain), 'ordinary drafts stay hidden');
  assert.ok(!ids(await call(env, worker, '/api/catalog?vertical=commercial', { as: STAFF })).includes(id), 'Education only');
  assert.ok(ids(await call(env, worker, '/api/catalog', { as: ADMIN })).includes(id), 'admins browse it too');

  const d = await call(env, worker, `/api/assets/${id}`, { as: STAFF });
  assert.equal(d.status, 200);
  assert.equal(d.data.asset.feedback_open, true);
  assert.equal(d.data.can.download, false);
  assert.equal(d.data.can.feature, false);
  assert.deepEqual(d.data.files, []);
  assert.deepEqual(d.data.pages.map((p) => [p.label, p.width, p.height]), [['Page 1', 1583, 2048], ['Page 2', 1583, 2048]]);

  // viewable: thumbnail, preview, page images (inline)
  for (const which of ['thumb', 'preview']) assert.equal((await call(env, worker, `/files/a/${id}/${which}`, { as: STAFF })).status, 200, which);
  for (const p of d.data.pages) {
    const r = await call(env, worker, `/files/f/${p.id}`, { as: STAFF });
    assert.equal(r.status, 200);
    assert.equal(r.res.headers.get('content-disposition'), null);
    assert.equal((await call(env, worker, `/files/f/${p.id}?dl=1`, { as: STAFF })).status, 404, 'no page downloads');
  }
  // not downloadable: original, web master, ?dl=1, resized copies, client-side download log
  for (const path of [`/files/a/${id}/original`, `/files/a/${id}/original?dl=1`, `/files/a/${id}/master`, `/files/a/${id}/preview?dl=1`]) {
    assert.equal((await call(env, worker, path, { as: STAFF })).status, 404, path);
  }
  assert.equal((await call(env, worker, `/api/assets/${id}/render?w=500&fmt=jpeg`, { as: STAFF })).status, 403);
  assert.equal((await call(env, worker, '/api/downloads', { method: 'POST', as: STAFF, body: { asset_id: id, kind: 'original' } })).status, 404);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM downloads').get().n, 0);

  // Owner, 8 Dec 2026: nobody downloads it before it is published, Brand admins, owners and the uploader included.
  for (const who of [ADMIN, OWNER, CONTRIB]) {
    const page = await call(env, worker, `/api/assets/${id}`, { as: who });
    assert.equal(page.data.can.download, false, who);
    assert.deepEqual(page.data.files, [], who);
    for (const path of [`/files/a/${id}/original`, `/files/a/${id}/original?dl=1`, `/files/a/${id}/master`, `/files/a/${id}/master?dl=1`, `/files/a/${id}/preview?dl=1`]) {
      assert.equal((await call(env, worker, path, { as: who })).status, 404, `${who} ${path}`);
    }
    assert.equal((await call(env, worker, `/api/assets/${id}/render?w=500&fmt=jpeg`, { as: who })).status, 403, who);
    assert.equal((await call(env, worker, '/api/downloads', { method: 'POST', as: who, body: { asset_id: id, kind: 'original' } })).status, 404, who);
  }
  // The app's own processing (bulk import, Manage) may read it inline with the app header; never as a download.
  assert.equal((await call(env, worker, `/files/a/${id}/original`, { as: ADMIN, headers: { 'x-yondr-assets': '1' } })).status, 200);
  assert.equal((await call(env, worker, `/files/a/${id}/original?dl=1`, { as: ADMIN, headers: { 'x-yondr-assets': '1' } })).status, 404);
  assert.equal((await call(env, worker, `/files/a/${id}/original`, { as: STAFF, headers: { 'x-yondr-assets': '1' } })).status, 404, 'only those who may edit it');
  // Once published, it downloads by the normal rules.
  env.DB.sqlite.prepare("UPDATE assets SET status = 'published', feedback_open = 0 WHERE id = ?").run(id);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: STAFF })).data.can.download, true);
  assert.equal((await call(env, worker, `/files/a/${id}/original?dl=1`, { as: STAFF })).status, 200);
});

test('never featured or "Recently added"; collections and personal collections count it', async () => {
  const { env, id } = await setup();
  await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: OWNER, body: { feedback_open: true } });
  assert.deepEqual((await call(env, worker, '/api/assets/featured', { method: 'POST', as: OWNER, body: { ids: [id], featured: true } })).data.done, []);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: OWNER, body: { featured: true } })).status, 400);
  const tile = (await call(env, worker, '/api/catalog', { as: STAFF })).data.assets.find((a) => a.id === id);
  assert.equal(tile.featured, false);
  assert.equal(isRecent(tile), false);
  assert.deepEqual(featuredAssets([{ ...tile, featured: true }]), []);
  // a curated collection with it shows it (count 1) to viewers
  const col = await call(env, worker, '/api/collections', { method: 'POST', as: OWNER, body: { name: 'School flyer options' } });
  await call(env, worker, '/api/assets/bulk', { method: 'POST', as: OWNER, body: { ids: [id], patch: { add_collections: [col.data.id] } } });
  const cols = (await call(env, worker, '/api/collections', { as: STAFF })).data.collections;
  assert.equal(cols.find((c) => c.id === col.data.id).count, 1);
  // a viewer can keep it in a personal collection
  const mine = await call(env, worker, '/api/my/collections', { method: 'POST', as: STAFF, body: { name: 'To comment on' } });
  await call(env, worker, `/api/my/collections/${mine.data.id}/items`, { method: 'POST', as: STAFF, body: { asset_id: id } });
  const list = (await call(env, worker, '/api/my/collections', { as: STAFF })).data.collections;
  assert.deepEqual(list.find((c) => c.id === mine.data.id).asset_ids, [id]);
  // closing it hides it again
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { feedback_open: false } })).status, 200);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: STAFF })).status, 404);
});

test('the catalogue lists page images for the compare view (only of assets the person may see)', async () => {
  const { env, id, plain } = await setup();
  await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: OWNER, body: { feedback_open: true } });
  const cat = await call(env, worker, '/api/catalog', { as: STAFF });
  const a = cat.data.assets.find((x) => x.id === id);
  assert.deepEqual(a.pages.map((p) => [p.label, p.width, p.height]), [['Page 1', 1583, 2048], ['Page 2', 1583, 2048]]);
  for (const p of a.pages) assert.equal((await call(env, worker, `/files/f/${p.id}`, { as: STAFF })).status, 200);
  assert.ok(!cat.data.assets.some((x) => x.id === plain), 'ordinary drafts stay out');
  // An asset without page images has no `pages` field (the payload stays small).
  const own = (await call(env, worker, '/api/catalog', { as: CONTRIB })).data.assets.find((x) => x.id === plain);
  assert.equal(own ? own.pages : undefined, undefined);
});

test('asset review: an owner publishes the approved version from the review; Brand admins can\'t publish a draft under review', async () => {
  const { env, id } = await setup();
  await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { feedback_open: true } });
  const vid = env.DB.sqlite.prepare('SELECT current_version_id AS v FROM assets WHERE id = ?').get(id).v;
  const pub = (as, body) => call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as, body: { action: 'publish_review', ...body } });
  // Under review: Approve & publish is the owners' (through the review), not the Brand admins'.
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'approve' } })).status, 403);
  assert.equal((await pub(ADMIN, { version: vid })).status, 403);
  assert.equal((await pub(CONTRIB, { version: vid })).status, 403);
  assert.equal((await pub(OWNER, { version: 'v_other' })).status, 409, 'a newer version than the approved one');
  const r = await pub(OWNER, { version: vid, forced: true });
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'published');
  const a = env.DB.sqlite.prepare('SELECT status, feedback_open, published_by FROM assets WHERE id = ?').get(id);
  assert.deepEqual({ ...a }, { status: 'published', feedback_open: null, published_by: OWNER });
  const audit = env.DB.sqlite.prepare("SELECT detail FROM audit WHERE action = 'asset.publish_review' AND target = ?").get(id);
  assert.deepEqual(JSON.parse(audit.detail), { from: 'draft', to: 'published', version: vid, via: 'review', forced: true });
  // Viewers now see it and can download it by the normal rules.
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: STAFF })).data.can.download, true);
  // Publishing again (e.g. "Finish publishing") is harmless.
  assert.equal((await pub(OWNER, { version: vid })).data.status, 'published');
});
