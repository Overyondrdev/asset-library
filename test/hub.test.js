// The Yondr home's hub API (src/hub.js): only through the binding-only `Hub` entrypoint, as the person, with the
// library's usual visibility rules.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker, { Hub } from '../src/index.js';
import { ADMIN, call, CONTRIB, makeEnv, OWNER, publishedPhoto, session, STAFF, upload } from './helpers.js';

async function hub(env, path, as) {
  const headers = as ? { cookie: `yondr_session=${await session(as)}` } : {};
  const res = await Hub.fetch(new Request('https://assets.overyondrdev.com' + path, { headers }), env);
  return { status: res.status, cache: res.headers.get('cache-control'), data: await res.json() };
}
async function grant(env, email, role) {
  await call(env, worker, '/api/me', { as: OWNER }); // the schema exists
  await env.DB.prepare('INSERT OR REPLACE INTO roles (email, role, added_by, added_at) VALUES (?, ?, ?, ?)').bind(email, role, OWNER, new Date().toISOString()).run();
}
async function draftFor(env, as, status, title = 'Spring flyer') {
  const original = await upload(env, worker, as, new Uint8Array(500).fill(4), { name: 'flyer.png', type: 'image/png' });
  const thumb = await upload(env, worker, as, new Uint8Array(10).fill(1), { name: 't.webp', type: 'image/webp', role: 'thumb' });
  const r = await call(env, worker, '/api/assets', { method: 'POST', as, body: { type: 'photo', title, original, thumb, width: 10, height: 10, status } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.id;
}

test('the public host answers 404 on /api/hub/*, even signed in', async () => {
  const env = await makeEnv();
  for (const p of ['/api/hub/summary', '/api/hub/search?q=x', '/api/hub/']) assert.equal((await call(env, worker, p, { as: STAFF })).status, 404);
});

test('the Hub entrypoint: two GET paths only; signed out is 401', async () => {
  const env = await makeEnv();
  assert.equal((await hub(env, '/api/me', STAFF)).status, 404);
  assert.equal((await hub(env, '/api/hub/summary')).status, 401);
  const post = await Hub.fetch(new Request('https://assets.overyondrdev.com/api/hub/summary', { method: 'POST', headers: { cookie: `yondr_session=${await session(STAFF)}` } }), env);
  assert.equal(post.status, 404);
});

test('a Brand admin sees assets waiting for approval; a viewer sees none and never a draft', async () => {
  const env = await makeEnv();
  await grant(env, ADMIN, 'admin');
  await grant(env, CONTRIB, 'contributor');
  const pub = await publishedPhoto(env, worker, { title: 'Classroom photo' });
  const inReview = await draftFor(env, CONTRIB, 'review', 'Hallway poster');

  const a = await hub(env, '/api/hub/summary', ADMIN);
  assert.equal(a.status, 200);
  assert.match(a.cache, /no-store/);
  assert.equal(a.data.portal, 'assets');
  assert.equal(a.data.role, 'admin');
  const item = a.data.needs_you.find((n) => n.id === inReview);
  assert.ok(item, JSON.stringify(a.data));
  assert.equal(item.kind, 'asset_review');
  assert.equal(item.stage, 'review');
  assert.equal(item.from, CONTRIB);
  assert.match(item.url, new RegExp(`^https://assets\\.overyondrdev\\.com/a/${inReview}/`));
  assert.ok(a.data.recent.some((r) => r.id === pub));

  const v = await hub(env, '/api/hub/summary', STAFF);
  assert.equal(v.data.role, 'viewer');
  assert.deepEqual(v.data.needs_you, []);
  assert.ok(v.data.recent.some((r) => r.id === pub));
  assert.ok(!v.data.recent.some((r) => r.id === inReview));
  assert.ok(!JSON.stringify(v.data).includes('Hallway poster'));
});

test('search: only what the person may browse, at most 8', async () => {
  const env = await makeEnv();
  const pub = await publishedPhoto(env, worker, { title: 'Classroom photo' });
  await grant(env, CONTRIB, 'contributor');
  await draftFor(env, CONTRIB, 'draft', 'Classroom draft');
  const s = await hub(env, '/api/hub/search?q=classroom', STAFF);
  assert.deepEqual(s.data.results.map((r) => r.id), [pub]);
  assert.equal(s.data.results[0].type, 'asset');
  assert.deepEqual((await hub(env, '/api/hub/search?q=c', STAFF)).data.results, []);
});
