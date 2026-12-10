// Marketing Requests' "already in the library?" check (src/library-match.js), through the Worker as its Worker sends
// it: the person's own session, X-Yondr-Assets: 1 and Origin = the Marketing Requests site. Matched by the file's
// contents (SHA-256 worked out by this Worker from the stored bytes), never its name, type or size.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import worker from '../src/index.js';
import { REQUESTS_TEST_EMAILS } from '../src/test-people.js';
import { ADMIN, call, CONTRIB, makeEnv, NEWBIE, makeStagingEnv, OWNER, publishedPhoto, STAFF, STAGING_BASE, upload } from './helpers.js';

const REQ = { origin: 'https://requests.overyondrdev.com' };
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const PHOTO = new Uint8Array(1000).fill(7); // publishedPhoto's original (photo.jpg)
const check = (env, as, body, headers = REQ, extra = {}) => call(env, worker, '/api/library-match', { as, method: 'POST', body, headers, ...extra });
const ownDraft = async (env, as, bytes, name = 'draft.jpg') => {
  const original = await upload(env, worker, as, bytes, { name });
  const r = await call(env, worker, '/api/assets', { method: 'POST', as, body: { type: 'photo', title: 'Unreleased campaign photo', original, width: 10, height: 10 } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.id;
};
const setRole = (env, email, role) => env.DB.sqlite.prepare('INSERT INTO roles (email, role, added_by, added_at) VALUES (?, ?, ?, ?)').run(email, role, OWNER, 'x');

test('the server works out each upload\'s SHA-256 from the stored bytes; a hash the browser claims is ignored', async () => {
  const env = await makeEnv();
  const original = await upload(env, worker, OWNER, PHOTO);
  assert.equal(env.DB.sqlite.prepare('SELECT sha256 FROM uploads WHERE id = ?').get(original).sha256, sha(PHOTO));
  const r = await call(env, worker, '/api/assets', { method: 'POST', as: OWNER, body: { type: 'photo', title: 'Claimed', original, status: 'published', sha256: 'f'.repeat(64) } });
  assert.equal(r.status, 201);
  assert.equal(env.DB.sqlite.prepare('SELECT sha256 FROM asset_versions WHERE asset_id = ?').get(r.data.id).sha256, sha(PHOTO));
  assert.deepEqual((await check(env, STAFF, { sha256: 'f'.repeat(64) })).data, { matches: [] }, 'a false claimed hash never matches');
});

test('a published asset: the match, as a Viewer sees it (title, link, thumbnail, download)', async () => {
  const env = await makeEnv();
  const id = await publishedPhoto(env, worker);
  const r = await check(env, STAFF, { sha256: sha(PHOTO) });
  assert.equal(r.status, 200);
  assert.equal(r.data.exists_restricted, undefined);
  assert.equal(r.data.matches.length, 1);
  const m = r.data.matches[0];
  assert.equal(m.id, id);
  assert.equal(m.title, 'Classroom');
  assert.equal(m.link, `/a/${id}/classroom`);
  assert.equal(m.current, true);
  assert.equal(m.published, true);
  assert.match(m.thumb_url, new RegExp(`^https://assets\\.overyondrdev\\.com/files/a/${id}/thumb\\?v=`));
  assert.equal(m.download_url, `https://assets.overyondrdev.com/files/a/${id}/original?dl=1`);
  // Uppercase hex is the same hash.
  assert.equal((await check(env, STAFF, { sha256: sha(PHOTO).toUpperCase() })).data.matches.length, 1);
});

test('contents, not names: same name with different contents gives no match; different name, same contents matches', async () => {
  const env = await makeEnv();
  await publishedPhoto(env, worker); // photo.jpg, 1,000 bytes of 7s
  const sameNameOtherBytes = new Uint8Array(1000).fill(8); // the same name and size would be "photo.jpg", 1,000 bytes
  assert.deepEqual((await check(env, STAFF, { sha256: sha(sameNameOtherBytes), name: 'photo.jpg', size: 1000 })).data, { matches: [] });
  // A renamed copy (other name, other type): the bytes decide. The name is not even an input.
  const renamed = await check(env, STAFF, { sha256: sha(PHOTO), name: 'final-FINAL (2).png', size: 1 });
  assert.equal(renamed.data.matches.length, 1);
  // An upload with the same name but other contents is stored with its own hash: still no match for the original's.
  const other = await upload(env, worker, OWNER, sameNameOtherBytes, { name: 'photo.jpg' });
  assert.notEqual(env.DB.sqlite.prepare('SELECT sha256 FROM uploads WHERE id = ?').get(other).sha256, sha(PHOTO));
  assert.equal((await check(env, STAFF, { sha256: 'b'.repeat(64) })).status, 200);
  assert.equal((await check(env, STAFF, { sha256: 'not-a-hash' })).status, 400);
});

test('every version counts: an older version still matches (current: false)', async () => {
  const env = await makeEnv();
  const id = await publishedPhoto(env, worker);
  const next = new Uint8Array(900).fill(3);
  const original = await upload(env, worker, OWNER, next);
  assert.equal((await call(env, worker, `/api/assets/${id}/versions`, { method: 'POST', as: OWNER, body: { original, width: 10, height: 10 } })).status, 201);
  const old = (await check(env, STAFF, { sha256: sha(PHOTO) })).data.matches;
  assert.deepEqual(old.map((m) => [m.id, m.current]), [[id, false]]);
  assert.deepEqual((await check(env, STAFF, { sha256: sha(next) })).data.matches.map((m) => [m.id, m.current]), [[id, true]]);
});

test('unpublished: the uploader and Brand admins see their draft, but never a download URL', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/me', { as: OWNER }); // creates the schema
  setRole(env, CONTRIB, 'contributor');
  setRole(env, ADMIN, 'admin');
  const bytes = new Uint8Array(500).fill(9);
  const id = await ownDraft(env, CONTRIB, bytes);
  for (const as of [CONTRIB, ADMIN, OWNER]) {
    const m = (await check(env, as, { sha256: sha(bytes) })).data.matches;
    assert.equal(m.length, 1, as);
    assert.equal(m[0].id, id);
    assert.equal(m[0].status, 'draft');
    assert.equal(m[0].published, false);
    assert.equal(m[0].download_url, null, `${as}: no download URL for a draft`);
  }
  // In review: the same.
  env.DB.sqlite.prepare("UPDATE assets SET status = 'review' WHERE id = ?").run(id);
  assert.equal((await check(env, ADMIN, { sha256: sha(bytes) })).data.matches[0].download_url, null);
  // A draft open for feedback: every member of staff sees it, nobody gets a download URL.
  env.DB.sqlite.prepare("UPDATE assets SET status = 'draft', feedback_open = 1 WHERE id = ?").run(id);
  const fb = (await check(env, STAFF, { sha256: sha(bytes) })).data;
  assert.equal(fb.matches.length, 1);
  assert.equal(fb.matches[0].download_url, null);
});

test('restricted: the file exists on nothing this person may see → only { exists_restricted, id }, nothing else', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/me', { as: OWNER }); // creates the schema
  setRole(env, CONTRIB, 'contributor');
  const bytes = new Uint8Array(500).fill(9);
  const id = await ownDraft(env, CONTRIB, bytes);
  const restricted = { matches: [], exists_restricted: true, id };
  // Someone else's draft, for a Viewer and for another Contributor.
  assert.deepEqual((await check(env, STAFF, { sha256: sha(bytes) })).data, restricted);
  setRole(env, NEWBIE, 'contributor');
  assert.deepEqual((await check(env, NEWBIE, { sha256: sha(bytes) })).data, restricted);
  // Archived, or rights expired: generic too (the answer never says which).
  env.DB.sqlite.prepare("UPDATE assets SET status = 'archived' WHERE id = ?").run(id);
  assert.deepEqual((await check(env, STAFF, { sha256: sha(bytes) })).data, restricted);
  env.DB.sqlite.prepare("UPDATE assets SET status = 'published', rights_expires = '2020-01-01' WHERE id = ?").run(id);
  const r = (await check(env, STAFF, { sha256: sha(bytes) })).data;
  assert.deepEqual(r, restricted);
  assert.doesNotMatch(JSON.stringify(r), /Unreleased|draft|archived|expired|thumb|files/);
  // The id opens nothing for them.
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: STAFF })).status, 404);
  assert.equal((await call(env, worker, `/files/a/${id}/thumb`, { as: STAFF })).status, 404);
  // A visible copy wins: no restricted flag when there is a match they may see.
  await publishedPhoto(env, worker);
  env.DB.sqlite.prepare("UPDATE asset_versions SET sha256 = ? WHERE asset_id <> ?").run(sha(bytes), id);
  const both = (await check(env, STAFF, { sha256: sha(bytes) })).data;
  assert.equal(both.matches.length, 1);
  assert.equal(both.exists_restricted, undefined);
});

test('CSRF and Origin: the header is required; Marketing Requests\' origin on this path only; no CORS; signed out 401', async () => {
  const env = await makeEnv();
  await publishedPhoto(env, worker);
  const body = { sha256: sha(PHOTO) };
  assert.equal((await check(env, STAFF, body, REQ, { csrf: false })).status, 403);
  assert.equal((await check(env, STAFF, body, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await check(env, STAFF, body, { origin: 'https://ops.overyondrdev.com' })).status, 403);
  assert.equal((await check(env, STAFF, body, { origin: 'https://staging-requests.overyondrdev.com' })).status, 403, 'production: only the live portal');
  assert.equal((await check(env, STAFF, body, { origin: 'https://assets.overyondrdev.com' })).status, 200, 'the library itself');
  const ok = await check(env, STAFF, body);
  assert.equal(ok.status, 200);
  assert.equal(ok.res.headers.get('access-control-allow-origin'), null);
  // The Marketing Requests origin is accepted on this path only.
  assert.equal((await call(env, worker, '/api/people', { as: OWNER, method: 'POST', body: { email: STAFF, role: 'contributor' }, headers: REQ })).status, 403);
  assert.equal((await call(env, worker, '/api/uploads/check', { as: OWNER, method: 'POST', body: { hashes: [sha(PHOTO)] }, headers: REQ })).status, 403);
  assert.equal((await check(env, null, body)).status, 401);
  // GET is not a way in.
  assert.equal((await call(env, worker, '/api/library-match', { as: STAFF })).status, 404);
});

// Marketing Requests' staging twin asks with ITS test session (its own staging key), for its fictional people.
const rqKeys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const rqPub = await crypto.subtle.exportKey('jwk', rqKeys.publicKey);
const RQ_JWK = JSON.stringify({ kty: rqPub.kty, crv: rqPub.crv, x: rqPub.x, y: rqPub.y, kid: 'rq-staging-test' });
const b64u = (b) => Buffer.from(b).toString('base64url');
async function rqSession(email) {
  const h = b64u(JSON.stringify({ alg: 'ES256', kid: 'rq-staging-test', typ: 'JWT' }));
  const p = b64u(JSON.stringify({ typ: 'session', iss: 'https://auth.overyondrdev.com', aud: 'overyondrdev.com', exp: Date.now() / 1000 + 600, email, staging_test: true }));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, rqKeys.privateKey, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64u(sig)}`;
}

test('staging: Marketing Requests\' twin asks as its fictional people (Viewers here); never in production', async () => {
  const st = await makeStagingEnv({ STAGING_REQUESTS_TEST_JWK: RQ_JWK, REQUESTS_URL: 'https://staging-requests.overyondrdev.com' });
  await publishedPhoto(st, worker);
  const ask = async (env, email, base = STAGING_BASE, origin = 'https://staging-requests.overyondrdev.com') => call(env, worker, '/api/library-match', {
    base, as: null, method: 'POST', body: { sha256: sha(PHOTO) }, headers: { origin, cookie: `yondr_test_session=${await rqSession(email)}` },
  });
  const r = await ask(st, REQUESTS_TEST_EMAILS[0]);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.matches.length, 1);
  assert.match(r.data.matches[0].url, /^https:\/\/staging-assets\.overyondrdev\.com\/a\//);
  assert.equal((await ask(st, STAFF)).status, 401, 'not one of its fictional people');
  assert.equal((await ask(st, REQUESTS_TEST_EMAILS[0], STAGING_BASE, 'https://requests.overyondrdev.com')).status, 403, 'staging: the staging portal only');
  const prod = await makeEnv({ STAGING_REQUESTS_TEST_JWK: RQ_JWK });
  assert.equal((await ask(prod, REQUESTS_TEST_EMAILS[0], 'https://assets.overyondrdev.com', 'https://requests.overyondrdev.com')).status, 401);
});
