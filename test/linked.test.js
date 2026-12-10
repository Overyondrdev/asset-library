// Yondr Tasks' linked assets (src/linked.js): read as the person over Tasks' service binding, the library's usual
// visibility rules, never a download URL for anything unpublished, the review state from the feedback tool (asked as the
// same person) or, without it, from the library's own workflow.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';
import { reviewState } from '../src/linked.js';
import { stagingProblems } from '../scripts/staging-rules.mjs';
import { ADMIN, call, CONTRIB, makeEnv, OWNER, publishedPhoto, STAFF, upload } from './helpers.js';
import { readFileSync } from 'node:fs';

/** A fake feedback tool: records what it was asked (path and cookie) and answers per path. */
function fakeFeedback(answers = {}) {
  const calls = [];
  return {
    calls,
    async fetch(req) {
      const u = new URL(req.url);
      calls.push({ path: u.pathname + u.search, cookie: req.headers.get('cookie'), method: req.method });
      const key = Object.keys(answers).find((k) => u.pathname.endsWith(k));
      if (!key) return new Response('{}', { status: 404 });
      const a = answers[key];
      return typeof a === 'number' ? new Response('{}', { status: a }) : Response.json(a);
    },
  };
}
const draft = async (env, as, extra = {}) => {
  const original = await upload(env, worker, as, new Uint8Array(500).fill(4), { name: 'flyer.png', type: 'image/png' });
  const thumb = await upload(env, worker, as, new Uint8Array(10).fill(1), { name: 't.webp', type: 'image/webp', role: 'thumb' });
  const r = await call(env, worker, '/api/assets', { method: 'POST', as, body: { type: 'photo', title: 'Spring flyer', original, thumb, width: 10, height: 10, ...extra } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.id;
};
const linked = (env, id, as = STAFF) => call(env, worker, `/api/linked/assets/${id}`, { as });

test('a published asset: thumbnail, version, the library state Approved (published), a download URL', async () => {
  const env = await makeEnv();
  const id = await publishedPhoto(env, worker);
  const r = await linked(env, id);
  assert.equal(r.status, 200);
  const a = r.data.asset;
  assert.equal(a.title, 'Classroom');
  assert.equal(a.url, `https://assets.overyondrdev.com/a/${id}/classroom`);
  assert.equal(a.review_url, `https://assets.overyondrdev.com/a/${id}/classroom#review`);
  assert.match(a.thumb_url, new RegExp(`/files/a/${id}/thumb\\?v=`));
  assert.deepEqual([a.version.number, a.version.count], [1, 1]);
  assert.equal(a.review.state, 'approved');
  assert.equal(a.review.source, 'library');
  assert.equal(a.comments, null, 'no feedback binding: no count');
  assert.equal(a.download_url, `https://assets.overyondrdev.com/files/a/${id}/original?dl=1`);
  assert.equal(r.data.review_reachable, false);
});

test('a draft only its uploader and Brand admins see: 404 for a Viewer; never a download URL for anyone', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/me', { as: OWNER });
  env.DB.sqlite.prepare('INSERT INTO roles (email, role, added_by, added_at) VALUES (?, ?, ?, ?)').run(CONTRIB, 'contributor', OWNER, 'x');
  const id = await draft(env, CONTRIB);
  assert.equal((await linked(env, id, STAFF)).status, 404);
  for (const who of [CONTRIB, ADMIN, OWNER]) {
    if (who === ADMIN) env.DB.sqlite.prepare('INSERT OR REPLACE INTO roles (email, role, added_by, added_at) VALUES (?, ?, ?, ?)').run(ADMIN, 'admin', OWNER, 'x');
    const r = await linked(env, id, who);
    assert.equal(r.status, 200, who);
    assert.equal(r.data.asset.download_url, null, who);
    assert.equal(r.data.asset.review, null, 'a plain draft has no review state');
  }
  assert.equal((await linked(env, 'NOT-AN-ID')).status, 404);
  assert.equal((await linked(env, 'zzzzzzzz')).status, 404);
  // Signed out: 401, like every API route.
  assert.equal((await call(env, worker, `/api/linked/assets/${id}`, { as: null })).status, 401);
});

test('the library workflow: submitted = In review, returned = Changes requested, published = Approved', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/me', { as: OWNER });
  env.DB.sqlite.prepare('INSERT INTO roles (email, role, added_by, added_at) VALUES (?, ?, ?, ?)').run(CONTRIB, 'contributor', OWNER, 'x');
  const id = await draft(env, CONTRIB);
  const act = async (as, action, note) => assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as, body: { action, note } })).status, 200, action);
  await act(CONTRIB, 'submit');
  assert.equal((await linked(env, id, CONTRIB)).data.asset.review.state, 'in_review');
  await act(OWNER, 'return', 'Bigger logo');
  assert.equal((await linked(env, id, CONTRIB)).data.asset.review.state, 'changes_requested');
  await act(CONTRIB, 'submit');
  assert.equal((await linked(env, id, CONTRIB)).data.asset.review.state, 'in_review', 'resubmitted after the return');
  await act(OWNER, 'approve');
  const r = await linked(env, id, STAFF);
  assert.equal(r.data.asset.review.state, 'approved');
  assert.equal(r.data.asset.review.current, true);
});

test('the feedback tool\'s review wins, asked as the same person (only the Yondr session is forwarded), with counts', async () => {
  const fb = fakeFeedback({
    '/api/reviews': { review: { state: 'changes_requested', version: null, updated_at: '2026-12-10T10:00:00Z' }, can_set: false },
    '/api/annotations/counts': { scope: 'all', counts: {} },
  });
  const env = await makeEnv({ FEEDBACK: fb });
  const id = await publishedPhoto(env, worker);
  const vid = env.DB.sqlite.prepare('SELECT current_version_id AS v FROM assets WHERE id = ?').get(id).v;
  fb.calls.length = 0;
  let r = await linked(env, id);
  assert.equal(r.data.asset.review.state, 'changes_requested');
  assert.equal(r.data.asset.review.source, 'review');
  assert.deepEqual(r.data.asset.comments, { total: 0, open: 0 });
  assert.equal(r.data.review_reachable, true);
  assert.equal(fb.calls.length, 2);
  for (const c of fb.calls) {
    assert.equal(c.method, 'GET');
    assert.match(c.path, new RegExp(`project=assets&asset=${id}$`));
    assert.match(c.cookie, /^yondr_session=[^;]+$/, 'only the session, not the other cookie');
  }
  // Approved for this version; counts for those who see everyone's comments.
  const fb2 = fakeFeedback({
    '/api/reviews': { review: { state: 'approved', version: vid, approved_at: '2026-12-10T11:00:00Z' } },
    '/api/annotations/counts': { scope: 'all', counts: { [id]: { total: 7, open: 2 } } },
  });
  env.FEEDBACK = fb2;
  r = await linked(env, id);
  assert.deepEqual([r.data.asset.review.state, r.data.asset.review.current, r.data.asset.review.at], ['approved', true, '2026-12-10T11:00:00Z']);
  assert.deepEqual(r.data.asset.comments, { total: 7, open: 2 });
  // People who see only their own comments get no count; a feedback tool that can't answer falls back to the library.
  env.FEEDBACK = fakeFeedback({ '/api/reviews': 500, '/api/annotations/counts': { scope: 'own', counts: {} } });
  r = await linked(env, id);
  assert.equal(r.data.asset.comments, null);
  assert.equal(r.data.asset.review.source, 'library');
});

test('reviewState (pure): an approval of an older version is not current; published reviews count as approved', () => {
  const a = { id: 'x', status: 'draft', current_version_id: 'v3' };
  assert.equal(reviewState(a, { state: 'approved', version: 'v2' }).current, false);
  assert.equal(reviewState(a, { state: 'approved', version: 'v3' }).current, true);
  const pub = reviewState(a, { state: 'published', published_version: 'v3', version: 'v3' });
  assert.deepEqual([pub.state, pub.label, pub.current], ['approved', 'Approved (published)', true]);
  assert.equal(reviewState(a, { state: 'weird' }), null);
  assert.equal(reviewState(a, null), null);
  assert.equal(reviewState({ ...a, submitted_at: '2026-12-10' }, null, { returnedAt: '2026-12-09' }), null, 'returned before the last submit');
});

test('recent assets for the picker: only what the person may see, newest first, with search', async () => {
  const env = await makeEnv();
  const pub = await publishedPhoto(env, worker);
  env.DB.sqlite.prepare('INSERT INTO roles (email, role, added_by, added_at) VALUES (?, ?, ?, ?)').run(CONTRIB, 'contributor', OWNER, 'x');
  const hidden = await draft(env, CONTRIB);
  const open = await draft(env, OWNER, { feedback_open: true });
  const r = await call(env, worker, '/api/linked/assets', { as: STAFF });
  assert.equal(r.status, 200);
  const ids = r.data.assets.map((a) => a.id);
  assert.ok(ids.includes(pub));
  assert.ok(!ids.includes(hidden), 'someone else\'s draft is not listed');
  const openRow = r.data.assets.find((a) => a.id === open);
  if (openRow) assert.equal(openRow.feedback_open, true);
  assert.deepEqual((await call(env, worker, '/api/linked/assets?q=classr', { as: STAFF })).data.assets.map((a) => a.id), [pub]);
  assert.ok((await call(env, worker, '/api/linked/assets', { as: CONTRIB })).data.assets.some((a) => a.id === hidden), 'the uploader sees their own');
});

test('staging guard rails: the feedback binding must be the staging twin; Tasks\' test key is staging only', () => {
  const cfg = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1'));
  assert.deepEqual(stagingProblems(cfg), []);
  assert.equal(cfg.services[0].service, 'yondr-feedback');
  assert.equal(cfg.env.staging.services[0].service, 'yondr-feedback-staging');
  const bad = structuredClone(cfg);
  bad.env.staging.services = [{ binding: 'FEEDBACK', service: 'yondr-feedback' }];
  assert.ok(stagingProblems(bad).some((p) => /staging twins only/.test(p)));
  const leak = structuredClone(cfg);
  leak.vars.STAGING_TASKS_TEST_JWK = '{}';
  assert.ok(stagingProblems(leak).some((p) => /STAGING_TASKS_TEST_JWK/.test(p)));
});

// Yondr Tasks' staging twin reads with ITS test session (its own staging key), for its fictional people only.
const tkKeys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const tkPub = await crypto.subtle.exportKey('jwk', tkKeys.publicKey);
const TK_JWK = JSON.stringify({ kty: tkPub.kty, crv: tkPub.crv, x: tkPub.x, y: tkPub.y, kid: 'tk-staging-test' });
const b64u = (b) => Buffer.from(b).toString('base64url');
async function tkSession(email) {
  const h = b64u(JSON.stringify({ alg: 'ES256', kid: 'tk-staging-test', typ: 'JWT' }));
  const p = b64u(JSON.stringify({ typ: 'session', iss: 'https://auth.overyondrdev.com', aud: 'overyondrdev.com', exp: Date.now() / 1000 + 600, email, staging_test: true }));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, tkKeys.privateKey, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64u(sig)}`;
}
test('staging: Yondr Tasks\' twin reads as its fictional people (Viewers here); never in production', async () => {
  const { makeStagingEnv, STAGING_BASE } = await import('./helpers.js');
  const { TASKS_TEST_EMAILS } = await import('../src/test-people.js');
  const st = await makeStagingEnv({ STAGING_TASKS_TEST_JWK: TK_JWK });
  const id = await publishedPhoto(st, worker);
  const ask = async (env, email, base = STAGING_BASE) => call(env, worker, `/api/linked/assets/${id}`, { base, as: null, headers: { cookie: `yondr_test_session=${await tkSession(email)}` } });
  const r = await ask(st, TASKS_TEST_EMAILS[3]);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.asset.url, /^https:\/\/staging-assets\.overyondrdev\.com\/a\//);
  assert.equal((await ask(st, STAFF)).status, 401, 'not one of its fictional people');
  const prod = await makeEnv({ STAGING_TASKS_TEST_JWK: TK_JWK });
  assert.equal((await ask(prod, TASKS_TEST_EMAILS[3], 'https://assets.overyondrdev.com')).status, 401);
});
