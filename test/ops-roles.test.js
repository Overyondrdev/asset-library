// Roles from Yondr Ops (src/ops-roles.js) through the Worker, as Ops sends them: the person's own session,
// X-Yondr-Assets: 1 and Origin https://ops.overyondrdev.com.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';
import { opsRoleProblem } from '../src/ops-roles.js';
import { ADMIN, call, CONTRIB, makeEnv, NEWBIE, OWNER, STAFF } from './helpers.js';

const OPS = { origin: 'https://ops.overyondrdev.com' };
const ops = (env, as, method = 'GET', body) => call(env, worker, '/api/ops/roles', { as, method, body, headers: method === 'GET' ? {} : OPS });
const auditRows = (env) => env.DB.sqlite.prepare("SELECT actor, action, target, detail FROM audit WHERE action LIKE 'role.%' ORDER BY id").all().map((r) => ({ ...r, detail: JSON.parse(r.detail) }));

test('signed out: 401', async () => {
  const env = await makeEnv();
  assert.equal((await ops(env, null)).status, 401);
  assert.equal((await ops(env, null, 'PUT', { email: STAFF, role: 'contributor' })).status, 401);
});

test('only owners: a Brand admin, a contributor and a viewer get 403 through the Ops path', async () => {
  const env = await makeEnv();
  await ops(env, OWNER, 'PUT', { email: ADMIN, role: 'admin' });
  await ops(env, OWNER, 'PUT', { email: CONTRIB, role: 'contributor' });
  for (const as of [ADMIN, CONTRIB, STAFF]) {
    assert.equal((await ops(env, as)).status, 403, as);
    assert.equal((await ops(env, as, 'PUT', { email: NEWBIE, role: 'contributor' })).status, 403, as);
  }
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM roles WHERE email = ?').get(NEWBIE).n, 0);
});

test('an owner sets and removes roles; audited "via ops"; the secret owner is listed, locked', async () => {
  const env = await makeEnv();
  const list = await ops(env, OWNER);
  assert.equal(list.status, 200);
  assert.deepEqual(list.data.roles.map((r) => r.id), ['reviewer', 'contributor', 'admin', 'owner']);
  assert.match(list.data.hint, /Only owners can make Brand admins/);
  assert.deepEqual(list.data.people[0], { email: OWNER, name: null, role: 'owner', locked: 'secret', granted_by: null, granted_at: null });
  let r = await ops(env, OWNER, 'PUT', { email: STAFF, role: 'admin' });
  assert.equal(r.status, 200);
  assert.equal(r.data.people.find((p) => p.email === STAFF).granted_by, OWNER);
  assert.equal((await call(env, worker, '/api/me', { as: STAFF })).data.role, 'admin');
  r = await ops(env, OWNER, 'PUT', { email: STAFF, role: null });
  assert.equal(r.status, 200);
  assert.equal((await call(env, worker, '/api/me', { as: STAFF })).data.role, 'viewer');
  assert.deepEqual(auditRows(env).map((a) => [a.actor, a.action, a.target, a.detail.via]), [[OWNER, 'role.set', STAFF, 'ops'], [OWNER, 'role.remove', STAFF, 'ops']]);
});

test('secret owners are immutable; no changing your own role; the last owner stays', async () => {
  const env = await makeEnv();
  await ops(env, OWNER, 'PUT', { email: ADMIN, role: 'owner' });
  // A D1 owner can't change the secret owner, nor themselves.
  let r = await ops(env, ADMIN, 'PUT', { email: OWNER, role: 'contributor' });
  assert.equal(r.status, 409);
  assert.match(r.data.error, /site’s settings/);
  r = await ops(env, ADMIN, 'PUT', { email: ADMIN, role: 'contributor' });
  assert.equal(r.status, 403);
  // Without secret owners, the last D1 owner stays.
  assert.deepEqual(opsRoleProblem({ actorEmail: STAFF, targetEmail: ADMIN, secretOwner: false, current: 'owner', next: 'admin', owners: 1 })[0], 409);
  assert.equal(opsRoleProblem({ actorEmail: STAFF, targetEmail: ADMIN, secretOwner: false, current: 'owner', next: 'admin', owners: 2 }), null);
  r = await ops(env, OWNER, 'PUT', { email: 'x@gmail.com', role: 'contributor' });
  assert.equal(r.status, 400);
  r = await ops(env, OWNER, 'PUT', { email: STAFF, role: 'boss' });
  assert.equal(r.status, 400);
});

test('CSRF: the header is required, and only Ops or the library itself may send the change', async () => {
  const env = await makeEnv();
  assert.equal((await call(env, worker, '/api/ops/roles', { as: OWNER, method: 'PUT', body: { email: STAFF, role: 'contributor' }, csrf: false, headers: OPS })).status, 403);
  assert.equal((await call(env, worker, '/api/ops/roles', { as: OWNER, method: 'PUT', body: { email: STAFF, role: 'contributor' }, headers: { origin: 'https://evil.example' } })).status, 403);
  // The Ops origin is accepted on this path only.
  assert.equal((await call(env, worker, '/api/people', { as: OWNER, method: 'POST', body: { email: STAFF, role: 'contributor' }, headers: OPS })).status, 403);
  // No CORS: nothing lets a browser on another origin read the answer.
  const r = await ops(env, OWNER, 'PUT', { email: STAFF, role: 'contributor' });
  assert.equal(r.res.headers.get('access-control-allow-origin'), null);
});
