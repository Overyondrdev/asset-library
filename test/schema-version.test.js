// The cheap schema check (9 Dec 2026): an isolate reads one row (schema_meta) and runs the DDL and the guideline seed
// only when the database is older than the code. Before, every cold start ran ~6 sequential D1 round trips, and Ops'
// deep check (GET /api/ops/usage) took 1–4 s against its 5 s limit. Same pattern as the feedback tool.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../src/index.js';
import { RETIRED_GUIDELINES, REWORDED_GUIDELINES, SEED_AT, SEEDED_GUIDELINES } from '../src/guidelines-seed.js';
import { ADDED_COLUMNS, SCHEMA, SCHEMA_VERSION, applySchema, ensureSchema, resetSchemaCache, storedVersion, upgradeIfNeeded } from '../src/schema.js';
import { fakeD1 } from './helpers.js';

const noWait = { wait: async () => {} };

/** Counts what reaches the database: statements run one by one, and batches. */
function counting(db) {
  const n = { single: 0, batch: 0, sql: [] };
  let inBatch = false;
  const wrap = (st, sql) => new Proxy(st, { get(t, k) {
    if (k === 'bind') return (...a) => wrap(t.bind(...a), sql);
    if (k === 'first' || k === 'run' || k === 'all') return async (...a) => { if (!inBatch) { n.single++; n.sql.push(sql); } return t[k](...a); };
    const v = t[k]; return typeof v === 'function' ? v.bind(t) : v;
  } });
  const batch = async (s) => { n.batch++; inBatch = true; try { return await db.batch(s); } finally { inBatch = false; } };
  return { sqlite: db.sqlite, n, prepare: (sql) => wrap(db.prepare(sql), sql), batch };
}

/** Like D1: each statement and each batch runs on its own, one after the other, whoever sends them. */
function serialized(db) {
  let chain = Promise.resolve();
  const turn = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
  const wrap = (st) => ({
    bind: (...a) => wrap(st.bind(...a)), _st: st,
    first: () => turn(() => st.first()), all: () => turn(() => st.all()), run: () => turn(() => st.run()),
  });
  return { sqlite: db.sqlite, prepare: (sql) => wrap(db.prepare(sql)), batch: (s) => turn(() => db.batch(s.map((x) => x._st))) };
}
const reset = (db) => { db.n.single = 0; db.n.batch = 0; db.n.sql = []; };

/** Production as it is before this change: every table and added column, the seeded guidelines, no schema_meta. */
function productionDb({ without = [] } = {}) {
  const db = fakeD1();
  for (const s of SCHEMA) if (!/schema_meta/.test(s)) db.sqlite.exec(s);
  for (const [t, c, type] of ADDED_COLUMNS) if (!without.includes(c)) db.sqlite.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
  const g = db.sqlite.prepare(`INSERT INTO guidelines (id, scope, scope_key, title, body, created_by, created_at, updated_at, archived_at)
    VALUES (?, ?, ?, ?, ?, 'system (seed)', 't', 't', ?)`);
  // An owner edited the first seeded guideline and archived the second: both must stay as they are.
  g.run(SEEDED_GUIDELINES[0].id, SEEDED_GUIDELINES[0].scope, SEEDED_GUIDELINES[0].scope_key, 'Edited by an owner', 'Owner text', null);
  g.run(SEEDED_GUIDELINES[1].id, SEEDED_GUIDELINES[1].scope, SEEDED_GUIDELINES[1].scope_key, SEEDED_GUIDELINES[1].title, '', '2026-12-05T00:00:00Z');
  db.sqlite.exec(`INSERT INTO assets (id, type, title, status, created_by, created_at, updated_at)
    VALUES ('a1', 'logo', 'Wordmark', 'published', 'cy.staff@overyondr.com', 't', 't'), ('a2', 'photo', 'Team', 'draft', 'cy.staff@overyondr.com', 't', 't')`);
  return db;
}
const rows = (db, sql) => db.sqlite.prepare(sql).all().map((r) => ({ ...r }));

beforeEach(() => resetSchemaCache());

test('SCHEMA_VERSION moves with the schema: changing SCHEMA, ADDED_COLUMNS or the seeded guidelines needs a bump', () => {
  const fp = createHash('sha256').update(JSON.stringify({ SCHEMA, ADDED_COLUMNS, SEEDED_GUIDELINES, RETIRED_GUIDELINES, REWORDED_GUIDELINES })).digest('hex').slice(0, 16);
  // If this fails you changed the schema or the seed: bump SCHEMA_VERSION in src/schema.js, then put the new pair here.
  assert.deepEqual({ version: SCHEMA_VERSION, fp }, { version: 5, fp: FINGERPRINT });
});
const FINGERPRINT = '8f393f62d6431128';

test('a retired seed (the Fraunces typeface guideline) is archived once, only while it is still exactly the seed', async () => {
  const db = fakeD1();
  for (const s of SCHEMA) db.sqlite.exec(s);
  const g = db.sqlite.prepare(`INSERT INTO guidelines (id, scope, scope_key, title, body, created_by, created_at, updated_by, updated_at)
    VALUES (?, 'type', 'font', 'Yondr typefaces', ?, 'system (seed)', ?, ?, ?)`);
  g.run('gltypefont', 'Fraunces for display and headlines, Inter Tight for text.', SEED_AT, 'system (seed)', SEED_AT);
  g.run('ownerkept', 'Owner text', SEED_AT, 'ada.owner@overyondr.com', '2026-12-06T00:00:00Z');
  await applySchema(db);
  const got = Object.fromEntries(rows(db, 'SELECT id, archived_at FROM guidelines').map((r) => [r.id, r.archived_at]));
  assert.ok(got.gltypefont, 'the untouched seed is archived (kept, not deleted)');
  assert.equal(got.gltypefont205, null, 'its replacement is seeded and shown');
  assert.equal(got.ownerkept, null);
  // An owner's edit wins: an edited copy of a retired seed stays.
  const db2 = fakeD1();
  for (const s of SCHEMA) db2.sqlite.exec(s);
  db2.sqlite.prepare(`INSERT INTO guidelines (id, scope, scope_key, title, body, created_by, created_at, updated_by, updated_at)
    VALUES ('gltypefont', 'type', 'font', 'Our fonts', 'Owner text', 'system (seed)', ?, 'ada.owner@overyondr.com', '2026-12-06T00:00:00Z')`).run(SEED_AT);
  await applySchema(db2);
  assert.equal(rows(db2, "SELECT archived_at FROM guidelines WHERE id = 'gltypefont'")[0].archived_at, null);
});

test('a reworded seed (the typefaces guideline: "-20"/"-50" name styles) gets the new text, only while unedited', async () => {
  const typefaces = SEEDED_GUIDELINES.find((g) => g.id === 'gltypefont205');
  const old = REWORDED_GUIDELINES.find((r) => r.id === 'gltypefont205').from;
  assert.match(old, /tracking -20/);
  assert.doesNotMatch(typefaces.body, /tracking/);
  const seeded = (updatedBy, updatedAt, body = old) => {
    const db = fakeD1();
    for (const s of SCHEMA) db.sqlite.exec(s);
    db.sqlite.prepare(`INSERT INTO guidelines (id, scope, scope_key, title, body, created_by, created_at, updated_by, updated_at)
      VALUES ('gltypefont205', 'type', 'font', 'Yondr typefaces', ?, 'system (seed)', ?, ?, ?)`).run(body, SEED_AT, updatedBy, updatedAt);
    return db;
  };
  const body = (db) => rows(db, "SELECT body FROM guidelines WHERE id = 'gltypefont205'")[0].body;
  const untouched = seeded('system (seed)', SEED_AT);
  await applySchema(untouched);
  assert.equal(body(untouched), typefaces.body);
  const edited = seeded('ada.owner@overyondr.com', '2026-12-11T09:00:00Z');
  await applySchema(edited);
  assert.equal(body(edited), old, 'an owner\'s edit wins');
  const changed = seeded('system (seed)', SEED_AT, 'Other text');
  await applySchema(changed);
  assert.equal(body(changed), 'Other text', 'only the exact old seed text is replaced');
});

test('a new database: the first check applies schema and seed and records the version; the next isolate only reads it', async () => {
  const db = counting(fakeD1());
  assert.equal(await storedVersion(db), 0, 'no schema_meta yet = version 0');
  assert.deepEqual(await upgradeIfNeeded(db, noWait), { applied: true, version: SCHEMA_VERSION });
  assert.equal(await storedVersion(db), SCHEMA_VERSION);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM guidelines').get().n, SEEDED_GUIDELINES.length);
  // A new isolate (cold start): one read, no DDL, no seed, no batch.
  resetSchemaCache();
  reset(db);
  await ensureSchema(db);
  assert.equal(db.n.batch, 0);
  assert.equal(db.n.single, 1);
  assert.match(db.n.sql[0], /FROM schema_meta/);
  // The same isolate again: nothing at all.
  await ensureSchema(db);
  assert.equal(db.n.single, 1);
});

test('a full apply is 3 batches and no single PRAGMA when every column is there', async () => {
  const db = counting(productionDb());
  await upgradeIfNeeded(db, noWait);
  assert.equal(db.n.batch, 3, 'tables, one PRAGMA per table, seed + version');
  assert.equal(db.n.single, 1, 'only the version read runs on its own');
});

test('upgrade path: today\'s production database (no schema_meta) is upgraded once, data and owners\' edits untouched', async () => {
  const db = productionDb();
  const assets = rows(db, 'SELECT * FROM assets ORDER BY id');
  const guides = rows(db, 'SELECT * FROM guidelines ORDER BY id');
  assert.equal(await storedVersion(db), 0);
  assert.equal((await upgradeIfNeeded(db, noWait)).applied, true);
  assert.deepEqual(rows(db, 'SELECT * FROM assets ORDER BY id'), assets);
  // The two existing guidelines are kept exactly (edited, archived); only the missing seeded ones are added.
  const after = rows(db, 'SELECT * FROM guidelines ORDER BY id');
  for (const g of guides) assert.deepEqual(after.find((x) => x.id === g.id), g);
  assert.equal(after.length, SEEDED_GUIDELINES.length);
  assert.equal(await storedVersion(db), SCHEMA_VERSION);
  assert.equal((await upgradeIfNeeded(db, noWait)).applied, false, 'second time: nothing to do');
});

test('an older stored version runs the DDL again (and adds a missing column); a newer one is left alone', async () => {
  const db = productionDb({ without: ['feedback_open'] });
  assert.equal((await upgradeIfNeeded(db, noWait)).applied, true);
  assert.ok(rows(db, 'PRAGMA table_info(assets)').some((c) => c.name === 'feedback_open'));
  db.sqlite.prepare("UPDATE schema_meta SET value = ? WHERE key = 'schema_version'").run(String(SCHEMA_VERSION - 1));
  assert.equal((await upgradeIfNeeded(db, noWait)).applied, true);
  assert.equal(await storedVersion(db), SCHEMA_VERSION);
  // A database already upgraded by newer code (e.g. after a rollback): skipped, and the version never goes down.
  db.sqlite.prepare("UPDATE schema_meta SET value = ? WHERE key = 'schema_version'").run(String(SCHEMA_VERSION + 5));
  assert.equal((await upgradeIfNeeded(db, noWait)).applied, false);
  await applySchema(db); // even a full apply by older code
  assert.equal(await storedVersion(db), SCHEMA_VERSION + 5);
});

test('concurrent first requests each check (no shared promise); once done, later requests read nothing; two isolates upgrading at once both succeed', async () => {
  const db = counting(fakeD1());
  // No promise is shared between requests: workerd fails a request that awaits a promise from a request that has
  // ended (17 Dec 2026). Each concurrent first request does its own idempotent check, and all succeed.
  await Promise.all([ensureSchema(db), ensureSchema(db), ensureSchema(db)]);
  const reads = db.n.sql.filter((s) => /FROM schema_meta/.test(s)).length;
  assert.ok(reads >= 1 && reads <= 3, 'at most one version read per request');
  await ensureSchema(db);
  assert.equal(db.n.sql.filter((s) => /FROM schema_meta/.test(s)).length, reads, 'nothing read once the schema is done');
  assert.equal(await storedVersion(db), SCHEMA_VERSION);
  // Two isolates (separate caches) racing on the same database: both read "old", both run the DDL and seed, their
  // steps interleaved as D1 would run them. Nothing fails; one version row, no duplicate guidelines.
  const shared = serialized(productionDb({ without: ['feedback_open'] }));
  const results = await Promise.all([upgradeIfNeeded(shared, noWait), upgradeIfNeeded(shared, noWait)]);
  assert.deepEqual(results.map((r) => r.applied), [true, true], 'both saw an old database');
  assert.equal(await storedVersion(shared), SCHEMA_VERSION);
  assert.equal(shared.sqlite.prepare('SELECT COUNT(*) AS n FROM schema_meta').get().n, 1);
  assert.equal(shared.sqlite.prepare('SELECT COUNT(*) AS n FROM guidelines').get().n, SEEDED_GUIDELINES.length);
});

test('a column added by another isolate between the PRAGMA and the ALTER is not an error', async () => {
  const db = productionDb({ without: ['feedback_open'] });
  const racing = { sqlite: db.sqlite, batch: (s) => db.batch(s), prepare: (sql) => {
    if (/ALTER TABLE assets ADD COLUMN feedback_open/.test(sql)) db.sqlite.exec('ALTER TABLE assets ADD COLUMN feedback_open INTEGER');
    return db.prepare(sql);
  } };
  await applySchema(racing);
  assert.equal(await storedVersion(db), SCHEMA_VERSION);
});

test('a failed version read is retried, and a failed check is forgotten so the next request tries again', async () => {
  const db = fakeD1();
  await applySchema(db);
  let fails = 2;
  const flaky = { sqlite: db.sqlite, batch: (s) => db.batch(s), prepare: (sql) => {
    const st = db.prepare(sql);
    return /FROM schema_meta/.test(sql) ? { first: async () => { if (fails-- > 0) throw new Error('D1_ERROR: internal error'); return st.first(); } } : st;
  } };
  assert.deepEqual(await upgradeIfNeeded(flaky, noWait), { applied: false, version: SCHEMA_VERSION });
  fails = 99;
  await assert.rejects(upgradeIfNeeded(flaky, noWait), /internal error/);
  fails = 3; // ensureSchema waits for real between tries; 3 failures exhaust its retries
  await assert.rejects(ensureSchema(flaky), /internal error/);
  fails = 0;
  await ensureSchema(flaky); // not cached as failed
});

test('GET /api/ops/usage on a cold isolate of an up-to-date database: one schema read, no DDL', async () => {
  const db = counting(fakeD1());
  await applySchema(db);
  resetSchemaCache();
  reset(db);
  const TOKEN = 'test-ops-read-token-0123456789abcdef0123';
  const res = await worker.fetch(new Request('https://assets.overyondrdev.com/api/ops/usage', { headers: { 'x-ops-token': TOKEN } }),
    { DB: db, OPS_READ_TOKEN: TOKEN }, { waitUntil() {} });
  assert.equal(res.status, 200);
  assert.equal(db.n.batch, 0);
  assert.equal(db.n.sql.filter((s) => /schema_meta/.test(s)).length, 1);
  assert.equal(db.n.sql.filter((s) => /CREATE|ALTER|PRAGMA|INSERT OR IGNORE INTO guidelines/.test(s)).length, 0);
});
