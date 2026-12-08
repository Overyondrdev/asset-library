// Page images per version (Dec 2026): a page file may name its version in `meta.version`; page files without one
// belong to the current version. The asset page, the catalogue and so the compare view show only the current
// version's pages, so a flyer's v1 and v2 pages never mix, and "Make current" on v1 brings its pages back.
// Same functions and meaning as the asset review (src/assets.js pageVersionOf / isCurrentPage).
// Through the Worker's fetch handler, as fictional people (scripts/check.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';
import { isCurrentPage, pageVersionOf } from '../src/assets.js';
import { ADMIN, call, CONTRIB, makeEnv, OWNER, STAFF, upload } from './helpers.js';

test('pageVersionOf / isCurrentPage: a named version, or the current one', () => {
  assert.equal(pageVersionOf({ version: 'v1' }, 'v2'), 'v1');
  assert.equal(pageVersionOf({}, 'v2'), 'v2');
  assert.equal(pageVersionOf(null, 'v2'), 'v2');
  assert.equal(pageVersionOf({ version: '' }, 'v2'), 'v2');
  assert.equal(pageVersionOf({ version: 7 }, 'v2'), 'v2', 'only a string names a version');
  assert.equal(pageVersionOf({}, null), null);
  assert.equal(isCurrentPage({ version: 'v1' }, 'v2'), false);
  assert.equal(isCurrentPage({ version: 'v2' }, 'v2'), true);
  assert.equal(isCurrentPage({ page: 1 }, 'v2'), true, 'untagged pages stay on the current version, as before');
  assert.equal(isCurrentPage({}, null), true);
});

function addPage(env, id, fid, n, version) {
  const meta = { page: n, width: 1583, height: 2048, ...(version ? { version } : {}) };
  env.DB.sqlite.prepare("INSERT INTO asset_files (id, asset_id, kind, label, key, name, type, size, meta, sort, created_by, created_at) VALUES (?, ?, 'page', ?, ?, ?, 'image/webp', 3, ?, ?, ?, ?)")
    .run(fid, id, `Page ${n}`, `u/pg/${fid}.webp`, `${fid}.webp`, JSON.stringify(meta), n, OWNER, new Date().toISOString());
}

test('a new version with its own page images: only the current version\'s pages show; Make current brings v1\'s back', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } });
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: CONTRIB, role: 'contributor' } });
  const original = await upload(env, worker, CONTRIB, new Uint8Array(200).fill(5), { name: 'flyer.pdf', type: 'application/pdf' });
  const preview = await upload(env, worker, CONTRIB, new Uint8Array(20).fill(2), { name: 'p.webp', type: 'image/webp', role: 'preview' });
  const r = await call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'flyer', title: 'School flyer: option 1', original, preview, verticals: ['education'], collections: [] } });
  assert.equal(r.status, 201);
  const id = r.data.id;
  await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { feedback_open: true } });
  const v1 = env.DB.sqlite.prepare('SELECT current_version_id AS v FROM assets WHERE id = ?').get(id).v;
  addPage(env, id, 'pgv1a', 1, null); // seeded before pages named their version
  addPage(env, id, 'pgv1b', 2, null);
  const pages = async (as = STAFF) => (await call(env, worker, `/api/assets/${id}`, { as })).data.pages.map((p) => p.id);
  const tile = async () => (await call(env, worker, '/api/catalog', { as: STAFF })).data.assets.find((a) => a.id === id).pages.map((p) => p.id);
  assert.deepEqual(await pages(), ['pgv1a', 'pgv1b']);

  // Tag v1's pages, then add v2 (as Manage asset → Upload a new version) and its own pages.
  for (const f of ['pgv1a', 'pgv1b']) {
    const m = JSON.parse(env.DB.sqlite.prepare('SELECT meta FROM asset_files WHERE id = ?').get(f).meta);
    env.DB.sqlite.prepare('UPDATE asset_files SET meta = ? WHERE id = ?').run(JSON.stringify({ ...m, version: v1 }), f);
  }
  assert.deepEqual(await pages(), ['pgv1a', 'pgv1b'], 'tagging v1\'s pages changes nothing while v1 is current');
  const o2 = await upload(env, worker, ADMIN, new Uint8Array(210).fill(6), { name: 'flyer-v2.pdf', type: 'application/pdf' });
  const nv = await call(env, worker, `/api/assets/${id}/versions`, { method: 'POST', as: ADMIN, body: { original: o2 } });
  assert.equal(nv.status, 201);
  assert.equal(nv.data.version, 2);
  addPage(env, id, 'pgv2a', 1, nv.data.version_id);
  addPage(env, id, 'pgv2b', 2, nv.data.version_id);

  for (const as of [STAFF, ADMIN, OWNER]) assert.deepEqual(await pages(as), ['pgv2a', 'pgv2b'], `v2 only, for ${as}`);
  assert.deepEqual(await tile(), ['pgv2a', 'pgv2b'], 'catalogue (and so the compare view): v2 only');
  const d = (await call(env, worker, `/api/assets/${id}`, { as: STAFF })).data;
  assert.equal(d.asset.status, 'draft');
  assert.equal(d.asset.feedback_open, true);
  assert.equal(d.can.download, false, 'still no downloads for viewers');

  // Make current on v1: its pages are back, v2's are not shown.
  assert.equal((await call(env, worker, `/api/assets/${id}/versions/${v1}/restore`, { method: 'POST', as: ADMIN })).status, 200);
  assert.deepEqual(await pages(), ['pgv1a', 'pgv1b']);
  assert.deepEqual(await tile(), ['pgv1a', 'pgv1b']);
});
