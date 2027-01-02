// Asset review (README "Asset review"): the role endpoint the feedback tool asks as the person, which assets get the
// review viewer, and the staging wiring (the feedback tool's staging twin, its test key).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import worker from '../src/index.js';
import { TEST_PEOPLE } from '../src/test-people.js';
import { annotatable, countLabel } from '../public/js/annotate.js';
import { ADMIN, call, makeEnv, makeStagingEnv, OWNER, STAFF, STAGING_BASE } from './helpers.js';

test('GET /api/ops/my-role answers only the role of the session that asks', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/me', { as: OWNER });
  env.DB.sqlite.prepare("INSERT INTO roles (email, role, added_by, added_at) VALUES (?, 'admin', ?, 'x')").run(ADMIN, OWNER);
  for (const [as, role] of [[STAFF, 'viewer'], [ADMIN, 'admin'], [OWNER, 'owner']]) {
    const r = await call(env, worker, '/api/ops/my-role', { as });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { portal: 'assets', role });
  }
  assert.equal((await call(env, worker, '/api/ops/my-role', { as: null })).status, 401);
  assert.equal((await call(env, worker, '/api/ops/my-role', { as: ADMIN, method: 'POST', body: {} })).status, 404);
});

test('assets with an image get the review viewer; fonts and files without a preview don\'t', () => {
  const R = { review: { versions: [{ id: 'v1', pages: [{}] }] } };
  assert.equal(annotatable({ type: 'flyer' }, { pages: [{}, {}], ...R }), true);
  assert.equal(annotatable({ type: 'photo' }, { version: { has_preview: 1 }, ...R }), true);
  assert.equal(annotatable({ type: 'logo' }, { version: {}, ...R }), true);
  // Owner, 8 Dec 2026: every asset type, all the time (no preview: a drawn surface, js/review-surface.js).
  assert.equal(annotatable({ type: 'font' }, { version: { has_preview: 1 }, ...R }), true);
  assert.equal(annotatable({ type: 'video' }, { version: { has_preview: 0 }, ...R }), true);
  assert.equal(annotatable({ type: 'colour' }, { version: null, review: { versions: [] } }), true);
  assert.equal(countLabel({ total: 3, open: 1 }), '3 comments · 1 open');
  assert.equal(countLabel({ total: 1, open: 0 }), '1 comment · all done');
  assert.equal(countLabel(undefined), 'No comments yet');
  // The asset page mounts the review viewer instead of the widget's pins.
  const detail = readFileSync(new URL('../public/js/detail.js', import.meta.url), 'utf8');
  assert.doesNotMatch(detail, /data-yfb-annotate|annotateAttrs|commentsSlot/);
  assert.match(detail, /mountReview\(/);
});

test('staging loads the feedback tool\'s staging twin (script and CSP); production the live one', async () => {
  const prod = await makeEnv();
  const p = await call(prod, worker, '/a/x');
  assert.match(new TextDecoder().decode(p.bytes), /https:\/\/feedback\.overyondrdev\.com\/widget\.js/);
  assert.doesNotMatch(p.res.headers.get('content-security-policy'), /staging-feedback/);
  const st = await makeStagingEnv();
  const s = await call(st, worker, '/a/x', { base: STAGING_BASE, as: null, headers: {} });
  // Signed out on staging: redirected; sign in for real as the owner to see the page.
  const page = await call(st, worker, '/a/x', { base: STAGING_BASE, as: OWNER });
  assert.ok(s.status === 302 || s.status === 200);
  const html = new TextDecoder().decode(page.bytes);
  assert.match(html, /<script src="https:\/\/staging-feedback\.overyondrdev\.com\/widget\.js" data-project="assets" defer>/);
  assert.doesNotMatch(html, /https:\/\/feedback\.overyondrdev\.com\/widget\.js/);
  const csp = page.res.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' https:\/\/static\.cloudflareinsights\.com https:\/\/auth\.overyondrdev\.com https:\/\/staging-feedback\.overyondrdev\.com;/);
  assert.match(csp, /connect-src 'self' https:\/\/cloudflareinsights\.com https:\/\/auth\.overyondrdev\.com https:\/\/staging-feedback\.overyondrdev\.com;/);
  assert.doesNotMatch(csp, / https:\/\/feedback\.overyondrdev\.com/);
});

// The feedback tool's staging twin asks as the test person, with ITS test session (its own staging key).
const fbKeys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const fbPub = await crypto.subtle.exportKey('jwk', fbKeys.publicKey);
const FB_JWK = JSON.stringify({ kty: fbPub.kty, crv: fbPub.crv, x: fbPub.x, y: fbPub.y, kid: 'fb-staging-test' });
const b64u = (b) => Buffer.from(b).toString('base64url');
async function fbSession(email) {
  const h = b64u(JSON.stringify({ alg: 'ES256', kid: 'fb-staging-test', typ: 'JWT' }));
  const p = b64u(JSON.stringify({ typ: 'session', iss: 'https://auth.overyondrdev.com', aud: 'overyondrdev.com', exp: Date.now() / 1000 + 600, email, staging_test: true }));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, fbKeys.privateKey, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64u(sig)}`;
}

test('staging: the feedback twin\'s test session works for my-role (fictional people only); never in production', async () => {
  const st = await makeStagingEnv({ STAGING_FEEDBACK_TEST_JWK: FB_JWK });
  await call(st, worker, '/api/me', { base: STAGING_BASE, as: OWNER });
  st.DB.sqlite.prepare("INSERT INTO roles (email, role, added_by, added_at) VALUES (?, 'admin', ?, 'x')").run(TEST_PEOPLE.admin.email, OWNER);
  const ask = async (env, email, base = STAGING_BASE) => call(env, worker, '/api/ops/my-role', { base, as: null, headers: { cookie: `yondr_test_session=${await fbSession(email)}` } });
  assert.deepEqual((await ask(st, TEST_PEOPLE.admin.email)).data, { portal: 'assets', role: 'admin' });
  assert.deepEqual((await ask(st, TEST_PEOPLE.viewer.email)).data, { portal: 'assets', role: 'viewer' });
  assert.equal((await ask(st, STAFF)).status, 401, 'not one of the fictional people');
  const noPeer = await makeStagingEnv();
  assert.equal((await ask(noPeer, TEST_PEOPLE.admin.email)).status, 401);
  const prod = await makeEnv({ STAGING_FEEDBACK_TEST_JWK: FB_JWK });
  assert.equal((await ask(prod, TEST_PEOPLE.admin.email, 'https://assets.overyondrdev.com')).status, 401);
});
