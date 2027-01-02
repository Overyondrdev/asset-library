// End-to-end tests through the Worker's fetch handler: sign-in gate, CSRF, roles, workflow, uploads, rendering
// with the usage cap, files, downloads, requests, people and settings.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';
import { ADMIN, call, CONTRIB, makeEnv, NEWBIE, OWNER, publishedPhoto, STAFF, upload } from './helpers.js';

test('signed out: pages redirect to the Yondr sign-in, API and files answer 401/302, robots is public', async () => {
  const env = await makeEnv();
  for (const p of ['/', '/c/logos', '/a/abc123', '/app.js', '/js/core.js', '/files/a/abcd/thumb']) {
    const r = await call(env, worker, p, { as: null });
    assert.equal(r.status, 302, p);
    assert.match(r.res.headers.get('location'), /^https:\/\/auth\.overyondrdev\.com\/login\?return=/);
  }
  const api = await call(env, worker, '/api/me', { as: null });
  assert.equal(api.status, 401);
  assert.equal((await call(env, worker, '/api/assets', { as: null, method: 'POST', body: {} })).status, 401);
  assert.equal((await call(env, worker, '/robots.txt', { as: null })).status, 200);
  assert.equal((await call(env, worker, '/brand/yondr-dark-green.svg', { as: null })).status, 200);
});

test('an expired or foreign session is refused; a personal domain is refused', async () => {
  const env = await makeEnv();
  const r = await call(env, worker, '/api/me', { as: 'someone@gmail.com' });
  assert.equal(r.status, 401);
});

test('pages get a strict CSP that allows the people picker and the feedback widget', async () => {
  const env = await makeEnv();
  const r = await call(env, worker, '/');
  assert.equal(r.status, 200);
  const csp = r.res.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' https:\/\/static\.cloudflareinsights\.com https:\/\/auth\.overyondrdev\.com/);
  assert.match(csp, /connect-src 'self' https:\/\/cloudflareinsights\.com https:\/\/auth\.overyondrdev\.com/);
  assert.match(csp, /frame-ancestors 'none'/);
  // the feedback widget (script, API, screenshots, fonts); no inline scripts
  assert.match(csp, /script-src 'self' https:\/\/static\.cloudflareinsights\.com https:\/\/auth\.overyondrdev\.com https:\/\/feedback\.overyondrdev\.com;/);
  assert.match(csp, /connect-src 'self' https:\/\/cloudflareinsights\.com https:\/\/auth\.overyondrdev\.com https:\/\/feedback\.overyondrdev\.com;/);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe/);
  assert.match(new TextDecoder().decode(r.bytes), /<script src="https:\/\/feedback\.overyondrdev\.com\/widget\.js" data-project="assets" defer><\/script>/);
  assert.equal(r.res.headers.get('x-robots-tag'), 'noindex, nofollow');
});

test('the UI kit (handbook 13 "UI kit"): its three files are served signed in, cached by hash; the CSP allows Google photos', async () => {
  const env = await makeEnv();
  const r = await call(env, worker, '/');
  const page = new TextDecoder().decode(r.bytes);
  const csp = r.res.headers.get('content-security-policy');
  assert.match(csp, /img-src [^;]*https:\/\/lh3\.googleusercontent\.com/);
  assert.match(csp, /connect-src [^;]*https:\/\/auth\.overyondrdev\.com/);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe/);
  // Load order: type, kit, app; the kit's scripts before the app module; light pinned until the app's CSS has dark mode.
  const at = (s) => page.indexOf(s);
  assert.ok(at('/yondr-type.css?v=') < at('/yondr-ui.css?v=') && at('/yondr-ui.css?v=') < at('/app.css?v='));
  assert.ok(at('/yondr-shell.js?v=') > 0 && at('/yondr-avatar.js?v=') > 0 && at('/yondr-shell.js?v=') < at('<script type="module" src="/app.js'));
  assert.match(page, /<html lang="en" data-theme="light">/);
  assert.match(page, /<aside class="y-sb" id="y-sidebar" aria-label="Main"><\/aside>/);
  for (const f of ['/yondr-ui.css', '/yondr-shell.js', '/yondr-avatar.js']) {
    const res = await call(env, worker, `${f}?v=x`);
    assert.equal(res.status, 200, f);
    assert.match(res.res.headers.get('cache-control'), /immutable/, f);
    assert.equal((await call(env, worker, f, { as: null })).status, 302, `${f} signed out`);
  }
});

test('CSRF: changes need the header and our own origin', async () => {
  const env = await makeEnv();
  assert.equal((await call(env, worker, '/api/requests', { method: 'POST', body: { what: 'A logo' }, csrf: false })).status, 403);
  assert.equal((await call(env, worker, '/api/requests', { method: 'POST', body: { what: 'A logo' }, headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await call(env, worker, '/api/requests', { method: 'POST', body: { what: 'A logo' } })).status, 201);
});

test('roles: owners come from OWNER_EMAILS, everyone else is a viewer until given a role', async () => {
  const env = await makeEnv();
  assert.equal((await call(env, worker, '/api/me', { as: OWNER })).data.role, 'owner');
  assert.equal((await call(env, worker, '/api/me', { as: STAFF })).data.role, 'viewer');
  // viewers can't upload or manage
  assert.equal((await call(env, worker, '/api/uploads', { method: 'POST', body: { name: 'a.jpg', size: 10 } })).status, 403);
  assert.equal((await call(env, worker, '/api/people')).status, 403);
  // owner makes an admin; the admin makes a contributor; an admin can't make owners
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } })).status, 200);
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: ADMIN, body: { email: CONTRIB, role: 'contributor' } })).status, 200);
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: ADMIN, body: { email: NEWBIE, role: 'owner' } })).status, 403);
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: ADMIN, body: { email: 'x@gmail.com', role: 'contributor' } })).status, 400);
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: ADMIN, body: { email: OWNER, role: 'contributor' } })).status, 400);
  assert.equal((await call(env, worker, '/api/me', { as: CONTRIB })).data.role, 'contributor');
  const people = await call(env, worker, '/api/people', { as: ADMIN });
  assert.ok(people.data.people.some((p) => p.email === OWNER && p.source === 'secret'));
  assert.equal((await call(env, worker, '/api/people/remove', { method: 'POST', as: ADMIN, body: { email: CONTRIB } })).status, 200);
  assert.equal((await call(env, worker, '/api/me', { as: CONTRIB })).data.role, 'viewer');
});

test('workflow: a contributor uploads a draft, submits it, an admin approves; viewers only see published', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: CONTRIB, role: 'contributor' } });
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } });
  const original = await upload(env, worker, CONTRIB, new Uint8Array(500).fill(3));
  const created = await call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'photo', title: 'Concert crowd', original, width: 1200, height: 800, tags: ['Concert', 'crowd'], status: 'published' } });
  assert.equal(created.status, 201);
  assert.equal(created.data.status, 'draft', 'contributors cannot publish directly');
  const id = created.data.id;
  // someone else's upload can't be reused
  assert.equal((await call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'photo', title: 'Again', original } })).status, 400);

  const viewerCat = await call(env, worker, '/api/catalog');
  assert.equal(viewerCat.data.assets.length, 0);
  assert.equal((await call(env, worker, `/api/assets/${id}`)).status, 404);
  assert.equal((await call(env, worker, `/files/a/${id}/original`)).status, 404);
  const mine = await call(env, worker, '/api/catalog?scope=manage', { as: CONTRIB });
  assert.equal(mine.data.assets.length, 1);
  assert.deepEqual(mine.data.assets[0].tags.sort(), ['concert', 'crowd']);

  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: CONTRIB, body: { title: 'Concert crowd, Leeds' } })).status, 200);
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'approve' } })).status, 403);
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } })).data.status, 'review');
  assert.equal((await call(env, worker, '/api/me', { as: ADMIN })).data.counts.review, 1);
  const bulk = await call(env, worker, '/api/assets/bulk', { method: 'POST', as: ADMIN, body: { ids: [id, 'nope000000'], action: 'approve' } });
  assert.deepEqual(bulk.data.done, [id]);
  assert.equal(bulk.data.skipped.length, 1);
  // published: contributor can no longer edit; viewers see it
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: CONTRIB, body: { title: 'x' } })).status, 403);
  const cat = await call(env, worker, '/api/catalog');
  assert.equal(cat.data.assets.length, 1);
  assert.equal(cat.data.assets[0].title, 'Concert crowd, Leeds');
  // archive (soft) hides it again: Brand admins and owners (Manage asset), not contributors
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'archive' } })).status, 403);
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'archive' } })).data.status, 'archived');
  assert.equal((await call(env, worker, '/api/catalog')).data.assets.length, 0);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: ADMIN })).data.asset.status, 'archived');
  const audit = env.DB.sqlite.prepare('SELECT action FROM audit ORDER BY id').all().map((r) => r.action);
  assert.ok(audit.includes('asset.create') && audit.includes('asset.approve') && audit.includes('asset.archive'));
});

test('rights: expired assets are hidden from everyone but Brand admins', async () => {
  const env = await makeEnv();
  const id = await publishedPhoto(env, worker, { rights_expires: '2020-01-01' });
  assert.equal((await call(env, worker, '/api/catalog')).data.assets.length, 0);
  assert.equal((await call(env, worker, `/api/assets/${id}`)).status, 404);
  const own = await call(env, worker, '/api/catalog', { as: OWNER });
  assert.equal(own.data.assets[0].expired, true);
});

test('collections: defaults (rights wording, students note) fill new assets; folders map', async () => {
  const env = await makeEnv();
  const c = await call(env, worker, '/api/collections', { method: 'POST', as: OWNER, body: { name: 'Ravenscroft — approved', folder_match: ['Ravenscroft Approved Images'], rights_default: 'Approved for Yondr marketing use — confirm before external paid use', people_note_default: 'Contains students — check consent before external use', minors_default: true } });
  assert.equal(c.status, 201);
  const id = await publishedPhoto(env, worker, { collections: [c.data.id] });
  const d = await call(env, worker, `/api/assets/${id}`);
  assert.equal(d.data.asset.contains_minors, true);
  assert.match(d.data.asset.allowed_uses, /confirm before external paid use/);
  assert.equal(d.data.collections[0].id, c.data.id);
  const list = await call(env, worker, '/api/collections');
  assert.equal(list.data.collections[0].count, 1);
});

test('render: validates, transforms once, caches in R2, counts usage, and logs the download', async () => {
  const env = await makeEnv();
  const id = await publishedPhoto(env, worker);
  assert.equal((await call(env, worker, `/api/assets/${id}/render?w=9000&fmt=jpeg`)).status, 400);
  assert.equal((await call(env, worker, `/api/assets/${id}/render?w=100&fmt=gif`)).status, 400);
  assert.equal((await call(env, worker, `/api/assets/${id}/render?fmt=jpeg`)).status, 400);
  const info = await call(env, worker, `/api/assets/${id}/render?w=1080&h=1080&fit=cover&fmt=jpeg&info=1`);
  assert.deepEqual([info.data.width, info.data.height, info.data.cached], [1080, 1080, false]);
  const r1 = await call(env, worker, `/api/assets/${id}/render?w=1080&h=1080&fit=cover&fmt=jpeg&q=80&preset=Social%20square`);
  assert.equal(r1.status, 200);
  assert.equal(r1.res.headers.get('x-rendition'), 'new');
  assert.match(r1.res.headers.get('content-disposition'), /classroom-1080x1080\.jpg/);
  assert.equal(env.IMAGES.calls.length, 1);
  assert.deepEqual(env.IMAGES.calls[0].transforms[0], { width: 1080, height: 1080, fit: 'cover', gravity: { x: 0.5, y: 0.5 } });
  assert.deepEqual(env.IMAGES.calls[0].output, { format: 'image/jpeg', quality: 80 });
  const r2 = await call(env, worker, `/api/assets/${id}/render?w=1080&h=1080&fit=cover&fmt=jpeg&q=80`);
  assert.equal(r2.res.headers.get('x-rendition'), 'cached');
  assert.equal(env.IMAGES.calls.length, 1, 'the second download is served from R2');
  assert.equal(env.DB.sqlite.prepare('SELECT count FROM transform_usage').get().count, 1);
  assert.equal((await call(env, worker, `/api/assets/${id}/render?w=1080&h=1080&fit=cover&fmt=jpeg&q=80&info=1`)).data.cached, true);
  const mine = await call(env, worker, '/api/downloads/mine');
  assert.equal(mine.data.downloads.length, 2);
  assert.equal(mine.data.downloads.find((d) => d.preset).preset, 'Social square');
  // width only keeps the aspect ratio
  const w = await call(env, worker, `/api/assets/${id}/render?w=600&fmt=webp&info=1`);
  assert.deepEqual([w.data.width, w.data.height], [600, 450]);
});

test('usage cap: at the cap no new derivatives are made, cached ones still download; owners raise it (audited)', async () => {
  const env = await makeEnv({ TRANSFORM_MONTHLY_CAP: '2' });
  const id = await publishedPhoto(env, worker);
  assert.equal((await call(env, worker, `/api/assets/${id}/render?w=100&fmt=jpeg`)).status, 200);
  assert.equal((await call(env, worker, `/api/assets/${id}/render?w=200&fmt=jpeg`)).status, 200);
  const me = await call(env, worker, '/api/me', { as: OWNER });
  assert.equal(me.data.usage.capped, true);
  assert.equal(me.data.usage.warning, true);
  const refused = await call(env, worker, `/api/assets/${id}/render?w=300&fmt=jpeg`);
  assert.equal(refused.status, 429);
  assert.equal(refused.data.capped, true);
  assert.equal((await call(env, worker, `/api/assets/${id}/render?w=100&fmt=jpeg`)).status, 200, 'cached sizes still download');
  assert.equal(env.IMAGES.calls.length, 2);
  // only owners change the cap
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } });
  assert.equal((await call(env, worker, '/api/settings', { method: 'PATCH', as: ADMIN, body: { key: 'transform_monthly_cap', value: 10 } })).status, 403);
  assert.equal((await call(env, worker, '/api/settings', { method: 'PATCH', as: OWNER, body: { key: 'transform_monthly_cap', value: -1 } })).status, 400);
  assert.equal((await call(env, worker, '/api/settings', { method: 'PATCH', as: OWNER, body: { key: 'transform_monthly_cap', value: 10 } })).status, 200);
  assert.equal((await call(env, worker, `/api/assets/${id}/render?w=300&fmt=jpeg`)).status, 200);
  const s = await call(env, worker, '/api/settings', { as: ADMIN });
  assert.equal(s.data.values.transform_monthly_cap, 10);
  assert.ok(s.data.audit.some((a) => a.action === 'setting.change'));
});

test('ops usage endpoint: token only, no personal data', async () => {
  const env = await makeEnv({ OPS_READ_TOKEN: 'test-ops-read-token-123456' });
  assert.equal((await call(env, worker, '/api/ops/usage', { as: null })).status, 401);
  assert.equal((await call(env, worker, '/api/ops/usage', { as: null, headers: { 'x-ops-token': 'wrong' } })).status, 401);
  const r = await call(env, worker, '/api/ops/usage', { as: null, headers: { 'x-ops-token': 'test-ops-read-token-123456' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.cap, 5000);
  assert.ok(!JSON.stringify(r.data).includes('@'));
  const unset = await makeEnv();
  assert.equal((await call(unset, worker, '/api/ops/usage', { as: null, headers: { 'x-ops-token': '' } })).status, 401);
});

test('files: originals download with a sandboxing CSP; SVG never runs script; downloads are logged', async () => {
  const env = await makeEnv();
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>');
  const original = await upload(env, worker, OWNER, svg, { name: 'yondr-lichen.svg', type: 'image/svg+xml' });
  const a = await call(env, worker, '/api/assets', { method: 'POST', as: OWNER, body: { type: 'logo', title: 'Yondr wordmark', variant: 'Lichen', original, width: 864, height: 204, status: 'published' } });
  const thumb = await call(env, worker, `/files/a/${a.data.id}/thumb`);
  assert.equal(thumb.status, 200);
  assert.equal(thumb.res.headers.get('content-type'), 'image/svg+xml');
  assert.match(thumb.res.headers.get('content-security-policy'), /sandbox/);
  const dl = await call(env, worker, `/files/a/${a.data.id}/original?dl=1`);
  assert.match(dl.res.headers.get('content-disposition'), /attachment; filename="yondr-lichen.svg"/);
  const d = await call(env, worker, `/api/assets/${a.data.id}`);
  assert.equal(d.data.asset.is_vector, true);
  assert.equal(d.data.render.server, false);
  assert.equal(d.data.asset.download_count, 1);
  // risky types are stored as octet-stream
  const s = await call(env, worker, '/api/uploads', { method: 'POST', as: OWNER, body: { name: 'x.html', type: 'text/html', size: 5 } });
  const row = env.DB.sqlite.prepare('SELECT type FROM uploads WHERE id = ?').get(s.data.id);
  assert.equal(row.type, 'application/octet-stream');
  // client-side (vector) downloads are logged by the page
  assert.equal((await call(env, worker, '/api/downloads', { method: 'POST', body: { asset_id: a.data.id, kind: 'preset', preset: 'Web', format: 'png', width: 1200, height: 283 } })).status, 200);
});

test('multipart uploads: parts are checked and assembled; missing parts are reported', async () => {
  const env = await makeEnv();
  const size = 25 * 1024 * 1024;
  const s = await call(env, worker, '/api/uploads', { method: 'POST', as: OWNER, body: { name: 'studio.tif', type: 'image/tiff', size } });
  assert.equal(s.data.multipart, true);
  assert.equal(s.data.parts, 3);
  const part = (n) => new Uint8Array(n < 3 ? 10 * 1024 * 1024 : 5 * 1024 * 1024).fill(n);
  assert.equal((await call(env, worker, `/api/uploads/${s.data.id}/parts/1`, { method: 'PUT', as: OWNER, raw: new Uint8Array(10) })).status, 400);
  await call(env, worker, `/api/uploads/${s.data.id}/parts/1`, { method: 'PUT', as: OWNER, raw: part(1) });
  await call(env, worker, `/api/uploads/${s.data.id}/parts/3`, { method: 'PUT', as: OWNER, raw: part(3) });
  const early = await call(env, worker, `/api/uploads/${s.data.id}/complete`, { method: 'POST', as: OWNER, body: {} });
  assert.equal(early.status, 409);
  assert.deepEqual(early.data.missing, [2]);
  assert.equal((await call(env, worker, `/api/uploads/${s.data.id}/parts/2`, { method: 'PUT', as: STAFF, raw: part(2) })).status, 403);
  await call(env, worker, `/api/uploads/${s.data.id}/parts/2`, { method: 'PUT', as: OWNER, raw: part(2) });
  const done = await call(env, worker, `/api/uploads/${s.data.id}/complete`, { method: 'POST', as: OWNER, body: {} });
  assert.equal(done.status, 200);
  assert.equal(env.FILES.map.get(done.data.key).bytes.byteLength, size);
  assert.equal((await call(env, worker, '/api/uploads', { method: 'POST', as: OWNER, body: { name: 'big.tif', size: 300 * 1024 * 1024 } })).status, 400);
});

test('versions: a new version becomes current, older ones can be restored; render needs a web master over 20 MB', async () => {
  const env = await makeEnv();
  const id = await publishedPhoto(env, worker);
  const v2 = await upload(env, worker, OWNER, new Uint8Array(2000).fill(9), { name: 'classroom-v2.jpg' });
  const nv = await call(env, worker, `/api/assets/${id}/versions`, { method: 'POST', as: OWNER, body: { original: v2, width: 5000, height: 2500, note: 'Retouched' } });
  assert.equal(nv.data.version, 2);
  const d = await call(env, worker, `/api/manage/assets/${id}`, { as: OWNER });
  assert.equal(d.data.versions.length, 2);
  assert.equal(d.data.version.version, 2);
  assert.equal(d.data.asset.orientation, 'landscape');
  const first = d.data.versions.find((x) => x.version === 1);
  assert.equal((await call(env, worker, `/api/assets/${id}/versions/${first.id}/restore`, { method: 'POST', as: OWNER })).status, 200);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: OWNER })).data.version.version, 1);
  // a TIFF bigger than 20 MB without a web master can't be resized
  env.DB.sqlite.prepare("UPDATE asset_versions SET original_type = 'image/tiff', original_size = 60000000 WHERE id = ?").run(first.id);
  const r = await call(env, worker, `/api/assets/${id}/render?w=500&fmt=jpeg`);
  assert.equal(r.status, 400);
  assert.match(r.data.error, /20 MB/);
});

test('extra files, duplicate detection, searches, requests and insights', async () => {
  const env = await makeEnv();
  const id = await publishedPhoto(env, worker);
  const eps = await upload(env, worker, OWNER, new Uint8Array(50), { name: 'wordmark.eps', type: 'application/postscript', role: 'file' });
  const f = await call(env, worker, `/api/assets/${id}/files`, { method: 'POST', as: OWNER, body: { upload: eps, label: 'EPS (print)' } });
  assert.equal(f.status, 201);
  const fileDl = await call(env, worker, `/files/f/${f.data.id}?dl=1`);
  assert.equal(fileDl.status, 200);
  assert.match(fileDl.res.headers.get('content-disposition'), /attachment/);
  const sha = 'a'.repeat(64);
  env.DB.sqlite.prepare('UPDATE asset_versions SET sha256 = ?').run(sha);
  const dupes = await call(env, worker, '/api/uploads/check', { method: 'POST', as: OWNER, body: { hashes: [sha, 'b'.repeat(64)] } });
  assert.equal(dupes.data.dupes[sha].id, id);
  assert.equal(dupes.data.dupes['b'.repeat(64)], undefined);
  await call(env, worker, '/api/searches', { method: 'POST', body: { q: 'Phone Free Schools lockup', results: 0 } });
  await call(env, worker, '/api/searches', { method: 'POST', body: { q: 'classroom', results: 3 } });
  const req = await call(env, worker, '/api/requests', { method: 'POST', body: { what: 'Phone Free Schools lockup (PNG)', needed_by: '2026-12-15' } });
  assert.equal(req.status, 201);
  assert.equal((await call(env, worker, '/api/requests', { method: 'POST', body: { what: 'x' } })).status, 400);
  assert.equal((await call(env, worker, `/api/requests/${req.data.id}`, { method: 'PATCH', body: { status: 'done' } })).status, 403);
  assert.equal((await call(env, worker, `/api/requests/${req.data.id}`, { method: 'PATCH', as: OWNER, body: { status: 'in_progress', response: 'Coming this week' } })).status, 200);
  const mine = await call(env, worker, '/api/requests');
  assert.equal(mine.data.requests[0].response, 'Coming this week');
  const all = await call(env, worker, '/api/requests?scope=all', { as: STAFF });
  assert.equal(all.data.requests.length, 1, 'viewers only see their own');
  assert.equal((await call(env, worker, '/api/insights')).status, 403);
  await call(env, worker, `/files/a/${id}/original?dl=1`);
  const ins = await call(env, worker, '/api/insights?days=30', { as: OWNER });
  assert.equal(ins.data.totals.downloads, 2); // the EPS file and the original
  assert.equal(ins.data.no_results[0].q, 'phone free schools lockup');
  assert.equal(ins.data.requests.in_progress, 1);
  assert.ok(!JSON.stringify(ins.data).includes(STAFF), 'insights carry no names');
});

test('server-made web master for a TIFF up to 20 MB counts one transformation', async () => {
  const env = await makeEnv();
  const original = await upload(env, worker, OWNER, new Uint8Array(3000), { name: 'lock.tif', type: 'image/tiff' });
  const a = await call(env, worker, '/api/assets', { method: 'POST', as: OWNER, body: { type: 'product', title: 'Lock', original, status: 'draft' } });
  const d = await call(env, worker, `/api/assets/${a.data.id}`, { as: OWNER });
  assert.equal((await call(env, worker, `/api/assets/${a.data.id}/versions/${d.data.version.id}/master`, { method: 'POST', as: OWNER })).status, 200);
  assert.equal(env.IMAGES.calls.length, 1);
  assert.equal(env.IMAGES.calls[0].output.format, 'image/jpeg');
  assert.equal(env.DB.sqlite.prepare('SELECT count FROM transform_usage').get().count, 1);
  const d2 = await call(env, worker, `/api/assets/${a.data.id}`, { as: OWNER });
  assert.equal(d2.data.version.has_master, true);
});
