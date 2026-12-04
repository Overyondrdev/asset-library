// D1 sometimes answers "internal error" for a moment (4 Dec 2026): the schema check retries, and an ordinary request
// is served even when the check keeps failing, because the tables already exist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './helpers.js';
import { applyWithRetry, ensureSchemaSoft, resetSchemaCache } from '../src/schema.js';

function flaky(db, failures) {
  let left = failures;
  return new Proxy(db, {
    get(t, k) {
      if (k === 'batch') return async (...a) => { if (left > 0) { left--; throw new Error('D1_ERROR: internal error'); } return t.batch(...a); };
      const v = t[k]; return typeof v === 'function' ? v.bind(t) : v;
    },
  });
}

test('schema check retries a passing D1 hiccup', async () => {
  const db = flaky(fakeD1(), 2);
  await applyWithRetry(db, { wait: async () => {} });
  const t = await db.prepare("SELECT name FROM sqlite_master WHERE name = 'assets'").first();
  assert.equal(t.name, 'assets');
});

test('schema check gives up after three tries', async () => {
  await assert.rejects(applyWithRetry(flaky(fakeD1(), 5), { wait: async () => {} }), /internal error/);
});

test('a failing schema check does not fail the request', async () => {
  resetSchemaCache();
  const orig = console.error; console.error = () => {};
  try { await ensureSchemaSoft(flaky(fakeD1(), 99)); } finally { console.error = orig; resetSchemaCache(); }
});
