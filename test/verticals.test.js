// Verticals (Education, Entertainment, Commercial; universal assets in every one), the quick types and their counts,
// links to one asset (/a/<id>/<slug>, the sign-in round trip, "not available"), with permissions unchanged.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assetIdFromPath, assetPath, BRAND_COLOURS, cleanVerticals, inVertical, isUniversal, QUICK_TYPES, quickTypeCounts,
} from '../public/js/verticals.js';
import worker from '../src/index.js';
import { ADMIN, call, CONTRIB, makeEnv, OWNER, publishedPhoto, STAFF } from './helpers.js';

test('verticals: no vertical, or a logo/font/colour, is universal; others show only in their verticals', () => {
  const edu = { type: 'photo', verticals: ['education'] };
  const both = { type: 'deck', verticals: '["entertainment","commercial"]' };
  const none = { type: 'photo', verticals: null };
  const logo = { type: 'logo', verticals: ['commercial'] }; // logos are universal whatever is stored
  assert.equal(isUniversal(none), true);
  assert.equal(isUniversal(logo), true);
  assert.equal(isUniversal(edu), false);
  assert.equal(inVertical(edu, 'education'), true);
  assert.equal(inVertical(edu, 'commercial'), false);
  assert.equal(inVertical(both, 'commercial'), true);
  assert.equal(inVertical(both, 'education'), false);
  for (const v of ['education', 'entertainment', 'commercial', 'all', '']) {
    assert.equal(inVertical(none, v), true, v);
    assert.equal(inVertical(logo, v), true, v);
  }
  assert.equal(inVertical(edu, 'all'), true);
  assert.deepEqual(cleanVerticals(['Commercial', 'education', 'nope', 'education']), ['education', 'commercial']);
  assert.deepEqual(cleanVerticals('not json'), []);
});

test('quick types: the owner’s order, counted per vertical; colours include the brand palette', () => {
  assert.deepEqual(QUICK_TYPES.map((q) => q.label), ['Logos', 'Decks', 'Flyers', 'Videos', 'Photography', 'Social', 'Fonts', 'Colours']);
  const assets = [
    { type: 'logo' }, { type: 'logo' }, { type: 'font' },
    { type: 'deck', verticals: ['education'] }, { type: 'deck', verticals: ['commercial'] },
    { type: 'photo', verticals: ['education'] }, { type: 'photo' }, { type: 'social', verticals: ['entertainment'] },
  ];
  const n = (v) => Object.fromEntries(quickTypeCounts(assets, v).map((q) => [q.key, q.count]));
  assert.deepEqual(n('education'), { logos: 2, decks: 1, flyers: 0, videos: 0, photography: 2, social: 0, fonts: 1, colours: BRAND_COLOURS.length });
  assert.deepEqual(n('entertainment'), { logos: 2, decks: 0, flyers: 0, videos: 0, photography: 1, social: 1, fonts: 1, colours: BRAND_COLOURS.length });
  assert.equal(n('all').decks, 2);
  const universal = quickTypeCounts(assets, 'education').filter((q) => q.universal).map((q) => q.key);
  assert.deepEqual(universal, ['logos', 'fonts', 'colours']);
  // the palette is the brand's (HEX from the codebase; RGB worked out from it, never invented)
  assert.deepEqual(BRAND_COLOURS.find((c) => c.name === 'Dark Green'), { name: 'Dark Green', hex: '#1C300B', rgb: '28 48 11' });
  assert.deepEqual(BRAND_COLOURS.find((c) => c.name === 'Lichen'), { name: 'Lichen', hex: '#DAFF6B', rgb: '218 255 107' });
});

test('asset links: /a/<id>/<slug>; the id is all that matters', () => {
  assert.equal(assetPath({ id: 'abc123', title: 'Yondr wordmark', variant: 'Lichen' }), '/a/abc123/yondr-wordmark-lichen');
  assert.equal(assetPath({ id: 'x9', title: 'École — Été!' }), '/a/x9/ecole-ete');
  assert.equal(assetIdFromPath('/a/abc123/yondr-wordmark-lichen'), 'abc123');
  assert.equal(assetIdFromPath('/a/abc123'), 'abc123');
  assert.equal(assetIdFromPath('/c/logos'), null);
});

test('API: assets carry verticals; ?vertical= shows that vertical plus everything universal', async () => {
  const env = await makeEnv();
  const edu = await publishedPhoto(env, worker, { title: 'Classroom', verticals: ['education'] });
  const ent = await publishedPhoto(env, worker, { title: 'Concert', verticals: ['entertainment'] });
  const all = await publishedPhoto(env, worker, { title: 'Texture' });
  const logo = await publishedPhoto(env, worker, { type: 'logo', title: 'Wordmark', verticals: ['commercial'] });
  const ids = async (v) => (await call(env, worker, `/api/catalog${v ? `?vertical=${v}` : ''}`)).data.assets.map((a) => a.id).sort();
  assert.deepEqual(await ids('education'), [edu, all, logo].sort());
  assert.deepEqual(await ids('entertainment'), [ent, all, logo].sort());
  assert.deepEqual(await ids('commercial'), [all, logo].sort());
  assert.deepEqual(await ids(''), [edu, ent, all, logo].sort());
  assert.deepEqual(await ids('nonsense'), [edu, ent, all, logo].sort(), 'an unknown vertical filters nothing');
  const cat = (await call(env, worker, '/api/catalog')).data.assets;
  assert.deepEqual(cat.find((a) => a.id === edu).verticals, ['education']);
  assert.equal(cat.find((a) => a.id === all).universal, true);
  assert.equal(cat.find((a) => a.id === logo).universal, true);
  const d = (await call(env, worker, `/api/assets/${edu}`)).data;
  assert.deepEqual(d.asset.verticals, ['education']);
  assert.equal(d.share_path, `/a/${edu}/classroom`);
});

test('setting verticals: managers only (owners by default), validated, none = universal, bulk too', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } });
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: CONTRIB, role: 'contributor' } });
  const id = await publishedPhoto(env, worker);
  // a viewer or a contributor can't change a published asset
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: STAFF, body: { verticals: ['education'] } })).status, 403);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: CONTRIB, body: { verticals: ['education'] } })).status, 403);
  // published: owners manage it (Manage asset); Brand admins no longer edit published assets
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { verticals: ['education'] } })).status, 403);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: OWNER, body: { verticals: ['schools'] } })).status, 400);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: OWNER, body: { verticals: ['commercial', 'education'] } })).status, 200);
  assert.deepEqual((await call(env, worker, `/api/assets/${id}`)).data.asset.verticals, ['education', 'commercial']);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: OWNER, body: { verticals: [] } })).status, 200);
  assert.equal(env.DB.sqlite.prepare('SELECT verticals FROM assets WHERE id = ?').get(id).verticals, null, 'none is stored as NULL (universal)');
  assert.deepEqual((await call(env, worker, '/api/assets/bulk', { method: 'POST', as: ADMIN, body: { ids: [id], patch: { verticals: ['entertainment'] } } })).data.done, []);
  const b = await call(env, worker, '/api/assets/bulk', { method: 'POST', as: OWNER, body: { ids: [id], patch: { verticals: ['entertainment'] } } });
  assert.deepEqual(b.data.done, [id]);
  assert.deepEqual((await call(env, worker, `/api/assets/${id}`)).data.asset.verticals, ['entertainment']);
  // a contributor sets verticals on their own draft at upload
  const { upload } = await import('./helpers.js');
  const original = await upload(env, worker, CONTRIB, new Uint8Array(100).fill(2));
  const c = await call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'flyer', title: 'Open day flyer', original, verticals: ['education'] } });
  assert.equal(c.status, 201);
  assert.deepEqual((await call(env, worker, `/api/assets/${c.data.id}`, { as: CONTRIB })).data.asset.verticals, ['education']);
  // and viewers still can't see a draft, whatever its vertical
  assert.equal((await call(env, worker, `/api/catalog?vertical=education`)).data.assets.some((a) => a.id === c.data.id), false);
});

test('links: /a/<id>/<slug> opens the app; signed out it goes to the sign-in and comes back to the same address', async () => {
  const env = await makeEnv();
  const id = await publishedPhoto(env, worker);
  const page = await call(env, worker, `/a/${id}/classroom`);
  assert.equal(page.status, 200);
  assert.match(page.res.headers.get('content-type'), /text\/html/);
  assert.equal((await call(env, worker, `/a/${id}`)).status, 200, 'the older /a/<id> form keeps working');
  const out = await call(env, worker, `/a/${id}/classroom?v=education`, { as: null });
  assert.equal(out.status, 302);
  const loc = new URL(out.res.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, 'https://auth.overyondrdev.com/login');
  assert.equal(loc.searchParams.get('return'), `https://assets.overyondrdev.com/a/${id}/classroom?v=education`);
});

test('not available: unpublished, expired, archived or unknown assets answer 404 to viewers (the page explains)', async () => {
  const env = await makeEnv();
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } });
  const expired = await publishedPhoto(env, worker, { rights_expires: '2020-01-01' });
  const archived = await publishedPhoto(env, worker);
  await call(env, worker, `/api/assets/${archived}/status`, { method: 'POST', as: OWNER, body: { action: 'archive' } });
  for (const id of [expired, archived, 'doesnotexist']) {
    const r = await call(env, worker, `/api/assets/${id}`);
    assert.equal(r.status, 404, id);
    assert.match(r.data.error, /isn't available to you/);
  }
  // Brand admins still open them (to fix or restore)
  assert.equal((await call(env, worker, `/api/assets/${archived}`, { as: ADMIN })).status, 200);
});
