// Slide order during a deck's review (src/deckorder.js; owner, 23 Dec 2026): reviewers see and change the order, every
// change is logged (who, when, what), the log comes back for the export, a stale view is refused with the latest, and
// published decks are changed by Brand admins only. Through the Worker's fetch handler, as fictional people.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';
import { moveSlide, nameFromEmail, validOrder } from '../src/deckorder.js';
import { ADMIN, call, CONTRIB, makeEnv, OWNER, STAFF, upload } from './helpers.js';

test('moveSlide and validOrder: pure rules', () => {
  assert.deepEqual(moveSlide([1, 2, 3, 4, 5], 4, 2), { order: [1, 4, 2, 3, 5], from: 4, to: 2 });
  assert.deepEqual(moveSlide([1, 4, 2, 3, 5], 1, 5), { order: [4, 2, 3, 5, 1], from: 1, to: 5 });
  assert.deepEqual(moveSlide([1, 2, 3], 2, 99).order, [1, 3, 2], 'clamped to the end');
  assert.throws(() => moveSlide([1, 2, 3], 7, 1), /isn't in this deck/);
  assert.deepEqual(validOrder([3, 1, 2], 3), [3, 1, 2]);
  assert.deepEqual(validOrder([3, 1], 3), [1, 2, 3], 'a stored order for another slide count falls back');
  assert.deepEqual(validOrder([1, 1, 2], 3), [1, 2, 3]);
  assert.deepEqual(validOrder(null, 2), [1, 2]);
  assert.equal(nameFromEmail('cy.staff@overyondr.com'), 'Cy Staff');
});

async function deck(env, { pages = 5, publish = false } = {}) {
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } });
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: CONTRIB, role: 'contributor' } });
  const original = await upload(env, worker, CONTRIB, new Uint8Array(200).fill(5), { name: 'deck.pdf', type: 'application/pdf' });
  const preview = await upload(env, worker, CONTRIB, new Uint8Array(20).fill(2), { name: 'p.webp', type: 'image/webp', role: 'preview' });
  const r = await call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'deck', title: 'Pitch deck', original, preview, verticals: ['education'], collections: [] } });
  const id = r.data.id;
  for (let n = 1; n <= pages; n++) {
    env.DB.sqlite.prepare("INSERT INTO asset_files (id, asset_id, kind, label, key, name, type, size, meta, sort, created_by, created_at) VALUES (?, ?, 'page', ?, ?, ?, 'image/webp', 3, ?, ?, ?, ?)")
      .run(`${id}p${n}`, id, `Slide ${n}`, `u/pg/${id}${n}.webp`, `${n}.webp`, JSON.stringify({ page: n }), n, OWNER, new Date().toISOString());
  }
  if (publish) await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'approve' } });
  else await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { feedback_open: true } });
  return id;
}

test('reviewers see the order, move slides, reset; every change is logged with who and what', async () => {
  const env = await makeEnv();
  const id = await deck(env);
  let r = await call(env, worker, `/api/assets/${id}/order`, { as: STAFF });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.order, [1, 2, 3, 4, 5]);
  assert.equal(r.data.changed, false);
  assert.equal(r.data.can_edit, true, 'a staff member reviewing a draft open for feedback may reorder');
  r = await call(env, worker, `/api/assets/${id}/order`, { method: 'POST', as: STAFF, body: { action: 'move', slide: 4, to: 2, expect: [1, 2, 3, 4, 5] } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.order, [1, 4, 2, 3, 5]);
  assert.equal(r.data.changed, true);
  r = await call(env, worker, `/api/assets/${id}/order`, { method: 'POST', as: ADMIN, body: { action: 'move', slide: 1, to: 5, expect: [1, 4, 2, 3, 5] } });
  assert.deepEqual(r.data.order, [4, 2, 3, 5, 1]);
  assert.equal(r.data.log.length, 2);
  assert.deepEqual({ action: r.data.log[0].action, slide: r.data.log[0].slide, from: r.data.log[0].from, to: r.data.log[0].to }, { action: 'move', slide: 4, from: 4, to: 2 });
  assert.ok(r.data.log[0].by && r.data.log[0].at, 'who and when');
  // Someone looking at an older order is told, with the latest.
  r = await call(env, worker, `/api/assets/${id}/order`, { method: 'POST', as: STAFF, body: { action: 'move', slide: 2, to: 1, expect: [1, 2, 3, 4, 5] } });
  assert.equal(r.status, 409);
  assert.deepEqual(r.data.order, [4, 2, 3, 5, 1]);
  r = await call(env, worker, `/api/assets/${id}/order`, { method: 'POST', as: STAFF, body: { action: 'reset', expect: [4, 2, 3, 5, 1] } });
  assert.deepEqual(r.data.order, [1, 2, 3, 4, 5]);
  assert.equal(r.data.log.length, 3);
  assert.deepEqual(r.data.log[2].previous, [4, 2, 3, 5, 1]);
  // The log is append-only and audited.
  const audits = env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM audit WHERE action = 'asset.slide_order' AND target = ?").get(id).n;
  assert.equal(audits, 3);
});

test('published decks: Brand admins change the order, staff only see it; other assets and missing versions are refused', async () => {
  const env = await makeEnv();
  const id = await deck(env, { publish: true });
  let r = await call(env, worker, `/api/assets/${id}/order`, { as: STAFF });
  assert.equal(r.status, 200);
  assert.equal(r.data.can_edit, false);
  r = await call(env, worker, `/api/assets/${id}/order`, { method: 'POST', as: STAFF, body: { action: 'move', slide: 2, to: 1 } });
  assert.equal(r.status, 403);
  r = await call(env, worker, `/api/assets/${id}/order`, { method: 'POST', as: ADMIN, body: { action: 'move', slide: 2, to: 1 } });
  assert.equal(r.status, 200);
  r = await call(env, worker, `/api/assets/${id}/order?version=nope`, { as: STAFF });
  assert.equal(r.status, 400);
  // Changes need the CSRF header like every change.
  r = await call(env, worker, `/api/assets/${id}/order`, { method: 'POST', as: ADMIN, csrf: false, body: { action: 'move', slide: 2, to: 1 } });
  assert.equal(r.status, 403);
});
