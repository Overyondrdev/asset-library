// Comments pinned to the asset (README "Comments on the asset"): the role endpoint the feedback tool asks as the person,
// the markup that makes previews commentable, and the staging wiring (the feedback tool's staging twin, its test key).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import worker from '../src/index.js';
import { TEST_PEOPLE } from '../src/test-people.js';
import { annotatable, annotateAttrs, commentsSlot, countLabel } from '../public/js/annotate.js';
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

test('previews are marked for pinned comments: asset id, page, version, names; a Comments slot', () => {
  const a = { id: 'usedufly1', title: 'US Education flyer', variant: 'Option 1', current_version_id: 'v_9f2', type: 'document' };
  assert.equal(annotateAttrs(a, { page: 2, label: 'Back' }),
    'data-yfb-annotate="usedufly1" data-yfb-page="2" data-yfb-version="v_9f2" data-yfb-asset-label="US Education flyer · Option 1" data-yfb-surface-label="Back"');
  assert.match(annotateAttrs({ id: 'x', title: '"Quote" <b>' }), /data-yfb-asset-label="&quot;Quote&quot; &lt;b&gt;" data-yfb-surface-label="Page 1"/);
  assert.match(commentsSlot(a), /<div data-yfb-comments="usedufly1"><p class="small muted" data-comments-msg>Loading comments…<\/p><\/div>/);
  assert.equal(annotatable(a, { pages: [{}, {}] }), true);
  assert.equal(annotatable({ type: 'photo' }, { version: { has_preview: 1 } }), true);
  assert.equal(annotatable({ type: 'logo' }, { version: {} }), true);
  assert.equal(annotatable({ type: 'font' }, { version: { has_preview: 1 } }), false);
  assert.equal(annotatable({ type: 'video' }, { version: { has_preview: 0 } }), false);
  assert.equal(countLabel({ total: 3, open: 1 }), '3 comments · 1 open');
  assert.equal(countLabel({ total: 1, open: 0 }), '1 comment · all done');
  assert.equal(countLabel(undefined), 'No comments yet');
  // The asset page uses them on every page image and on the single preview, and adds the slot.
  const detail = readFileSync(new URL('../public/js/detail.js', import.meta.url), 'utf8');
  assert.match(detail, /<img src="\/files\/f\/\$\{p\.id\}"[^\n]*\$\{raw\(annotateAttrs\(a, \{ page: i \+ 1/);
  assert.match(detail, /fileUrl\(a, 'preview'\)\}"[^\n]*\$\{raw\(annotateAttrs\(a,/);
  assert.match(detail, /annotatable\(a, d\) \? raw\(commentsSlot\(a, 'inline'\)\)/);
  assert.match(detail, /raw\(commentsSlot\(a, 'side'\)\)/);
  assert.match(commentsSlot(a, 'side'), /^<div class="comments-slot comments-side"/);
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
  assert.match(csp, /script-src 'self' https:\/\/auth\.overyondrdev\.com https:\/\/staging-feedback\.overyondrdev\.com;/);
  assert.match(csp, /connect-src 'self' https:\/\/auth\.overyondrdev\.com https:\/\/staging-feedback\.overyondrdev\.com;/);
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
