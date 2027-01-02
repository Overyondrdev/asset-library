// Roles from Yondr Ops (src/ops-roles.js) on staging: the requests Ops sends (the person's own session, the CSRF header,
// Origin https://ops.overyondrdev.com). Ops has no staging twin, so this plays Ops.
import { test, expect } from '@playwright/test';
import { P, api, pageAs } from './helpers.mjs';

const OPS = 'https://ops.overyondrdev.com';
const ops = (page, method, data) => page.context().request.fetch('/api/ops/roles', {
  method, headers: { origin: OPS, 'x-yondr-assets': '1', 'content-type': 'application/json' }, data: data === undefined ? undefined : JSON.stringify(data) });

test('signed out: 401', async () => {
  const ctx = await api();
  expect((await ctx.get('/api/ops/roles')).status()).toBe(401);
  await ctx.dispose();
});

test('a Brand admin (not an owner) gets 403 through the Ops path', async ({ browser }) => {
  const bea = await pageAs(browser, P.admin);
  expect((await ops(bea, 'GET')).status()).toBe(403);
  expect((await ops(bea, 'PUT', { email: P.viewer, role: 'contributor' })).status()).toBe(403);
  await bea.context().close();
});

test('an owner sets and removes a role; can’t change their own', async ({ browser }) => {
  const oscar = await pageAs(browser, P.owner);
  const list = await (await ops(oscar, 'GET')).json();
  expect(list.roles.map((r) => r.id)).toEqual(['reviewer', 'contributor', 'admin', 'owner']);
  const set = await ops(oscar, 'PUT', { email: P.viewer, role: 'contributor' });
  expect(set.status()).toBe(200);
  expect((await set.json()).people.find((p) => p.email === P.viewer).role).toBe('contributor');
  // The change is in the library's own audit log, "via ops" (Settings shows the last 60 entries).
  const settings = await (await oscar.context().request.get('/api/settings')).json();
  const entry = settings.audit.find((a) => a.action === 'role.set' && a.target === P.viewer);
  expect(JSON.parse(entry.detail).via).toBe('ops');
  expect((await ops(oscar, 'PUT', { email: P.owner, role: 'admin' })).status()).toBe(403);
  const off = await ops(oscar, 'PUT', { email: P.viewer, role: null });
  expect(off.status()).toBe(200);
  expect((await off.json()).people.some((p) => p.email === P.viewer)).toBe(false);
  await oscar.context().close();
});
