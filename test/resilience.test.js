// Staying up through brief hiccups, beyond the schema check (test/schema-retry.test.js): reads are retried (the role
// lookup, every GET on /api and /files), answers (404, 403) and changes are not, and what follows a saved change
// (audit, notifications, the download count, the daily job) never fails it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';
import { maybeRunDaily, resetDailyCache } from '../src/daily.js';
import { notFound } from '../src/http.js';
import { clock, quietly, retry } from '../src/util.js';
import { call, CONTRIB, makeEnv, OWNER, publishedPhoto, STAFF, upload } from './helpers.js';

const noWait = async () => {};
const silence = async (fn) => {
  const w = console.warn, e = console.error;
  console.warn = console.error = () => {};
  try { return await fn(); } finally { console.warn = w; console.error = e; }
};

/** Wrap env.DB so the first `n` statements whose SQL matches `re` fail like D1's passing "internal error". */
function flakyReads(env, re, n) {
  const db = env.DB;
  let left = n;
  const wrap = (stmt) => new Proxy(stmt, {
    get(t, k) {
      if (k === 'bind') return (...a) => wrap(t.bind(...a));
      if ((k === 'first' || k === 'all') && re.test(t.sql)) return async (...a) => { if (left > 0) { left--; throw new Error('D1_ERROR: internal error'); } return t[k](...a); };
      const v = t[k]; return typeof v === 'function' ? v.bind(t) : v;
    },
  });
  env.DB = new Proxy(db, { get(t, k) { if (k === 'prepare') return (sql) => wrap(t.prepare(sql)); const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; } });
  return () => left;
}
const failWrites = (env, table) => env.DB.sqlite.exec(`CREATE TRIGGER fail_${table} BEFORE INSERT ON ${table} BEGIN SELECT RAISE(FAIL, 'simulated D1 failure'); END`);

test('retry: passing failures are retried, three in a row passed on, answers never retried', async () => {
  await silence(async () => {
    let n = 0;
    assert.equal(await retry(async () => { if (++n < 3) throw new Error('internal error'); return 'ok'; }, { wait: noWait }), 'ok');
    n = 0;
    await assert.rejects(retry(async () => { n++; throw new Error('down'); }, { wait: noWait }), /down/);
    assert.equal(n, 3);
    n = 0;
    await assert.rejects(retry(async () => { n++; throw notFound('gone'); }, { wait: noWait }), /gone/);
    assert.equal(n, 1, 'a 404 is an answer');
    assert.deepEqual(await quietly('x', async () => { throw new Error('boom'); }, []), []);
  });
});

test('the role lookup on every request retries a passing D1 hiccup', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/me'); // schema in place
  const left = flakyReads(env, /FROM roles WHERE email/, 2);
  const r = await silence(() => call(env, worker, '/api/me', { as: STAFF }));
  assert.equal(r.status, 200);
  assert.equal(r.data.role, 'viewer');
  assert.equal(left(), 0);
});

test('reads (GET /api/assets/:id) retry a passing hiccup; a 404 is not retried', async () => {
  const env = await makeEnv();
  const id = await publishedPhoto(env, worker);
  flakyReads(env, /FROM asset_tags/, 2);
  const r = await silence(() => call(env, worker, `/api/assets/${id}`));
  assert.equal(r.status, 200);
  assert.equal(r.data.asset.id, id);
  assert.equal((await call(env, worker, '/api/assets/nope1234')).status, 404);
});

test('a file read retries a passing R2 hiccup, and the download is counted once', async () => {
  const env = await makeEnv();
  const id = await publishedPhoto(env, worker);
  const get = env.FILES.get.bind(env.FILES);
  let fails = 1;
  env.FILES.get = async (...a) => { if (fails-- > 0) throw new Error('R2 internal error'); return get(...a); };
  const r = await silence(() => call(env, worker, `/files/a/${id}/original?dl=1`));
  assert.equal(r.status, 200);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM downloads WHERE asset_id = ?').get(id).n, 1);
});

test('changes are not retried: a failing write is answered once, as an error', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/me');
  failWrites(env, 'collections');
  let calls = 0;
  const orig = env.DB.prepare;
  env.DB.prepare = (sql) => { if (/INSERT INTO collections/.test(sql)) calls++; return orig(sql); };
  const r = await silence(() => call(env, worker, '/api/collections', { method: 'POST', as: OWNER, body: { name: 'Shoot' } }));
  assert.equal(r.status, 500);
  assert.equal(calls, 1);
});

test('audit failing: the change still saves and is answered normally', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: CONTRIB, role: 'contributor' } });
  failWrites(env, 'audit');
  const original = await upload(env, worker, CONTRIB, new Uint8Array(500).fill(3));
  const r = await silence(() => call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'photo', title: 'Hallway', original, width: 800, height: 600 } }));
  assert.equal(r.status, 201);
  assert.ok(env.DB.sqlite.prepare('SELECT 1 FROM assets WHERE id = ?').get(r.data.id));
});

test('notifications failing: submitting for review still works', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: CONTRIB, role: 'contributor' } });
  const original = await upload(env, worker, CONTRIB, new Uint8Array(500).fill(4));
  const id = (await call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'photo', title: 'Gym', original, width: 800, height: 600 } })).data.id;
  failWrites(env, 'notify_log');
  const r = await silence(() => call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } }));
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'review');
});

test('daily job: if claiming the day fails, a later request in the same isolate tries again', async (t) => {
  const real = clock.now;
  clock.now = () => Date.parse('2026-12-21T15:00:00Z'); // a Monday, 10:00 in New York (working hours)
  t.after(() => { clock.now = real; });
  const env = await makeEnv();
  await call(env, worker, '/api/me');
  resetDailyCache();
  env.DB.sqlite.exec("DELETE FROM settings WHERE key IN ('job:daily', 'job:tick')");
  env.DB.sqlite.exec("CREATE TRIGGER fail_claim BEFORE INSERT ON settings BEGIN SELECT RAISE(FAIL, 'simulated D1 failure'); END");
  const waits = [];
  await silence(async () => { maybeRunDaily(env, { waitUntil: (p) => waits.push(p) }); await Promise.all(waits.splice(0)); });
  env.DB.sqlite.exec('DROP TRIGGER fail_claim');
  maybeRunDaily(env, { waitUntil: (p) => waits.push(p) });
  assert.equal(waits.length, 1, 'the second request ran the check again');
  await Promise.all(waits);
  assert.ok(env.DB.sqlite.prepare("SELECT 1 FROM settings WHERE key = 'job:daily'").get());
});
