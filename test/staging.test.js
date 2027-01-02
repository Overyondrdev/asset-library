// The staging twin (src/staging.js): off in production, the test sign-in, CI keys, reset, the sample library, the
// ribbon, the Outbox, and the config guard rails (scripts/staging-rules.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { experimental_readRawConfig } from 'wrangler';
import { stagingProblems } from '../scripts/staging-rules.mjs';
import worker from '../src/index.js';
import { TEST_PEOPLE } from '../src/test-people.js';
import { call, ciKey, makeEnv, makeStagingEnv, OWNER, STAFF, STAGING_BASE, STAGING_TEST_JWK } from './helpers.js';

const st = (env, path, opts = {}) => call(env, worker, path, { base: STAGING_BASE, ...opts });

async function testLogin(env, as, key) {
  const r = await st(env, '/__staging/test-login', { method: 'POST', as: null, body: { as }, headers: { 'x-staging-key': key } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const cookie = r.res.headers.get('set-cookie');
  assert.match(cookie, /^yondr_test_session=[^;]+; Path=\/; Secure; HttpOnly; SameSite=Lax/);
  return cookie.split(';')[0];
}

test('production: every /__staging/ path is a 404, signed in or not; a test session is never accepted', async () => {
  const env = await makeEnv();
  for (const [path, method] of [['/__staging/', 'GET'], ['/__staging/outbox', 'GET'], ['/__staging/reset', 'POST'], ['/__staging/test-login', 'POST'], ['/__staging/staging.css', 'GET']]) {
    assert.equal((await call(env, worker, path, { method, as: null })).status, 404, path);
    assert.equal((await call(env, worker, path, { method, as: OWNER })).status, 404, path);
  }
  // Even if production somehow had the public test key, without STAGING = "1" a test token is ignored.
  const stagingEnv = await makeStagingEnv();
  const key = await ciKey(stagingEnv);
  const cookie = await testLogin(stagingEnv, TEST_PEOPLE.admin.email, key);
  const prod = await makeEnv({ STAGING_TEST_JWK });
  const r = await call(prod, worker, '/api/me', { as: null, headers: { cookie } });
  assert.equal(r.status, 401);
  // ...and as the real cookie name it fails the real key check.
  const r2 = await call(prod, worker, '/api/me', { as: null, headers: { cookie: cookie.replace('yondr_test_session', 'yondr_session') } });
  assert.equal(r2.status, 401);
  // No ribbon in production.
  const page = await call(prod, worker, '/', { as: STAFF });
  assert.ok(!new TextDecoder().decode(page.bytes).includes('stg-ribbon'));
});

test('staging: the test sign-in needs a CI key (or a real owner) and only accepts the fictional people', async () => {
  const env = await makeStagingEnv();
  assert.equal((await st(env, '/__staging/test-login', { method: 'POST', as: null, body: { as: TEST_PEOPLE.viewer.email } })).status, 403);
  assert.equal((await st(env, '/__staging/test-login', { method: 'POST', as: null, body: { as: TEST_PEOPLE.viewer.email }, headers: { 'x-staging-key': 'stgkey_' + 'x'.repeat(40) } })).status, 403);
  const key = await ciKey(env);
  assert.equal((await st(env, '/__staging/test-login', { method: 'POST', as: null, body: { as: STAFF }, headers: { 'x-staging-key': key } })).status, 400);
  await st(env, '/__staging/reset', { method: 'POST', as: null, headers: { 'x-staging-key': key } });
  const cookie = await testLogin(env, TEST_PEOPLE.contributor.email, key);
  const me = await st(env, '/api/me', { as: null, headers: { cookie } });
  assert.equal(me.status, 200);
  assert.equal(me.data.email, TEST_PEOPLE.contributor.email);
  assert.equal(me.data.role, 'contributor');
  assert.equal(me.data.staging, true);
  // A real owner (OWNER_EMAILS, real session) may act as a test person from the Staging tools page (same origin only).
  const ownerForm = await st(env, '/__staging/test-login', { method: 'POST', as: OWNER, raw: new URLSearchParams({ as: TEST_PEOPLE.viewer.email }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: STAGING_BASE } });
  assert.equal(ownerForm.status, 303);
  // A test person can't use the owner tools (they need a REAL owner session), even the test owner.
  const testOwner = await testLogin(env, TEST_PEOPLE.owner.email, key);
  const keys = await st(env, '/__staging/keys', { method: 'POST', as: null, raw: 'label=x', headers: { cookie: testOwner, 'content-type': 'application/x-www-form-urlencoded', origin: STAGING_BASE } });
  assert.equal(keys.status, 403);
  // A real owner creates a key; it is shown once and only its hash is stored.
  const made = await st(env, '/__staging/keys', { method: 'POST', as: OWNER, raw: 'label=CI', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: STAGING_BASE } });
  assert.equal(made.status, 200);
  const shown = new TextDecoder().decode(made.bytes).match(/stgkey_[\w-]+/)[0];
  assert.ok(!env.DB.sqlite.prepare('SELECT * FROM staging_test_keys').all().some((r) => JSON.stringify(r).includes(shown)));
  assert.equal((await st(env, '/__staging/test-login', { method: 'POST', as: null, body: { as: TEST_PEOPLE.viewer.email }, headers: { 'x-staging-key': shown } })).status, 200);
});

test('staging: reset empties the database and bucket (not the CI keys) and recreates the roles; the sample library loads', async () => {
  const env = await makeStagingEnv();
  const key = await ciKey(env);
  await call(env, worker, '/api/requests', { base: STAGING_BASE, method: 'POST', as: STAFF, body: { what: 'A logo lockup' } });
  await env.FILES.put('u/xx/leftover.jpg', new Uint8Array(3));
  await env.FILES.put('vendor/pdfjs/6.5.438/build/pdf.min.mjs', 'export {}'); // app code (src/vendor.js): kept
  assert.equal((await st(env, '/__staging/reset', { method: 'POST', as: null })).status, 403);
  const r = await st(env, '/__staging/reset', { method: 'POST', as: null, headers: { 'x-staging-key': key } });
  assert.equal(r.status, 200);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM requests').get().n, 0);
  assert.deepEqual([...env.FILES.map.keys()], ['vendor/pdfjs/6.5.438/build/pdf.min.mjs'], 'test files gone, pdf.js kept');
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM staging_test_keys').get().n, 1);
  assert.deepEqual(env.DB.sqlite.prepare('SELECT email, role FROM roles ORDER BY email').all().map((x) => [x.email, x.role]),
    [[TEST_PEOPLE.admin.email, 'admin'], [TEST_PEOPLE.contributor.email, 'contributor'], [TEST_PEOPLE.libOwner.email, 'owner'], [TEST_PEOPLE.owner.email, 'owner'], [TEST_PEOPLE.reviewer.email, 'reviewer']]);

  const { buildFixture } = await import('../scripts/seed-staging.mjs');
  const { data, blobs } = buildFixture();
  const form = new FormData();
  form.append('data', JSON.stringify(data));
  for (const b of blobs) form.append(b.key, new Blob([b.bytes], { type: b.type }), b.key.split('/').pop());
  const fx = await call(env, worker, '/__staging/fixture', { base: STAGING_BASE, method: 'POST', as: null, raw: form, headers: { 'x-staging-key': key } });
  assert.equal(fx.status, 200, JSON.stringify(fx.data));
  assert.equal(fx.data.files, blobs.length);
  const viewer = await testLogin(env, TEST_PEOPLE.viewer.email, key);
  const cat = await st(env, '/api/catalog', { as: null, headers: { cookie: viewer } });
  const titles = cat.data.assets.map((a) => a.title);
  assert.ok(titles.includes('Sample photo: Lichen field') && titles.includes('Fraunces') && titles.includes('Yondr wordmark'));
  assert.ok(!titles.includes('Sample photo: Waiting for review'), 'viewers never see assets in review');
  // a bad file key is refused
  const bad = new FormData();
  bad.append('data', '{}');
  bad.append('../u/x', new Blob([new Uint8Array(2)]), 'x');
  assert.equal((await call(env, worker, '/__staging/fixture', { base: STAGING_BASE, method: 'POST', as: null, raw: bad, headers: { 'x-staging-key': key } })).status, 400);
});

test('staging: the ribbon and [STAGING] title on pages; tools and Outbox need a sign-in', async () => {
  const env = await makeStagingEnv();
  const page = await st(env, '/', { as: STAFF });
  const html = new TextDecoder().decode(page.bytes);
  assert.match(html, /<title>\[STAGING\] /);
  assert.match(html, /class="stg-ribbon"/);
  assert.match(html, /href="\/__staging\/staging\.css"/);
  assert.match(page.res.headers.get('content-security-policy'), /style-src 'self'/);
  assert.equal((await st(env, '/__staging/staging.css', { as: null })).status, 200);
  assert.equal((await st(env, '/__staging/', { as: null })).status, 302);
  assert.equal((await st(env, '/__staging/outbox.json', { as: null })).status, 401);
  const tools = await st(env, '/__staging/', { as: OWNER });
  assert.equal(tools.status, 200);
  assert.match(new TextDecoder().decode(tools.bytes), /Create a CI key/);
  const viewerTools = await st(env, '/__staging/', { as: STAFF });
  assert.doesNotMatch(new TextDecoder().decode(viewerTools.bytes), /Create a CI key/);
});

test('config guard rails: the real wrangler.jsonc passes; staging settings in production, shared resources or a high cap fail', () => {
  const { rawConfig } = experimental_readRawConfig({ config: new URL('../wrangler.jsonc', import.meta.url).pathname });
  assert.deepEqual(stagingProblems(rawConfig), []);
  const clone = () => JSON.parse(JSON.stringify(rawConfig));
  let c = clone(); c.vars.STAGING = '1';
  assert.ok(stagingProblems(c).some((p) => /production vars must not contain STAGING/.test(p)));
  c = clone(); c.vars.STAGING_TEST_JWK = '{}';
  assert.ok(stagingProblems(c).some((p) => /STAGING_TEST_JWK/.test(p)));
  c = clone(); c.env.staging.d1_databases[0].database_id = rawConfig.d1_databases[0].database_id;
  assert.ok(stagingProblems(c).some((p) => /production database/.test(p)));
  c = clone(); c.env.staging.r2_buckets[0].bucket_name = 'yondr-asset-library';
  assert.ok(stagingProblems(c).some((p) => /production bucket/.test(p)));
  c = clone(); c.env.staging.vars.TRANSFORM_MONTHLY_CAP = '5000';
  assert.ok(stagingProblems(c).some((p) => /TRANSFORM_MONTHLY_CAP/.test(p)));
  c = clone(); c.env.staging.vars.EMAIL_ENABLED = 'on';
  assert.ok(stagingProblems(c).some((p) => /must not send email/.test(p)));
  c = clone(); c.env.staging.routes = [{ pattern: 'assets.overyondrdev.com', custom_domain: true }];
  assert.ok(stagingProblems(c).some((p) => /production host/.test(p)));
});
