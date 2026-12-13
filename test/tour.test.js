// The tour (handbook 13 "Tours"): GET/POST /api/tour by login, CSRF on POST, the version only goes up, bad input
// refused, signed out 401; the kit's tour files are served signed in. Fictional people only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';
import { ADMIN, call, makeEnv, STAFF } from './helpers.js';

test('tour progress: never seen, then seen once; per person; only goes up; done sets completed_at', async () => {
  const env = await makeEnv();
  let r = await call(env, worker, '/api/tour?tour=assets');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { tour: 'assets', seen_version: null, completed_at: null });
  assert.equal((await call(env, worker, '/api/tour', { method: 'POST', body: { tour: 'assets', seen_version: 2 } })).status, 200);
  assert.equal((await call(env, worker, '/api/tour', { method: 'POST', body: { tour: 'assets', seen_version: 1, done: true } })).status, 200);
  r = await call(env, worker, '/api/tour?tour=assets');
  assert.equal(r.data.seen_version, 2);
  assert.ok(r.data.completed_at);
  assert.equal((await call(env, worker, '/api/tour?tour=assets', { as: ADMIN })).data.seen_version, null, 'someone else has not seen it');
});

test('tour progress: CSRF on POST, bad input refused, signed out 401', async () => {
  const env = await makeEnv();
  assert.equal((await call(env, worker, '/api/tour', { method: 'POST', body: { tour: 'assets', seen_version: 1 }, csrf: false })).status, 403);
  assert.equal((await call(env, worker, '/api/tour', { method: 'POST', body: { tour: 'assets', seen_version: 1 }, headers: { origin: 'https://evil.example' } })).status, 403);
  for (const body of [{ tour: 'Assets!', seen_version: 1 }, { tour: 'assets', seen_version: -1 }, { tour: 'assets', seen_version: '1' }, {}])
    assert.equal((await call(env, worker, '/api/tour', { method: 'POST', body })).status, 400, JSON.stringify(body));
  assert.equal((await call(env, worker, '/api/tour?tour=../x')).status, 400);
  assert.equal((await call(env, worker, '/api/tour?tour=assets', { as: null })).status, 401);
});

test('the tour and icon files are served signed in, cached by hash', async () => {
  const env = await makeEnv();
  const page = new TextDecoder().decode((await call(env, worker, '/', { as: STAFF })).bytes);
  assert.ok(page.includes('/yondr-tour.js?v=') && page.includes('/yondr-tour.css?v='));
  for (const f of ['/yondr-tour.js', '/yondr-tour.css', '/yondr-icons.js', '/yondr-icons.css']) {
    const res = await call(env, worker, `${f}?v=x`);
    assert.equal(res.status, 200, f);
    assert.match(res.res.headers.get('cache-control'), /immutable/, f);
  }
});
