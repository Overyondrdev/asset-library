// Who sees what follows the asset's status (owner, 31 Dec 2026): Reviewers and Contributors see assets in review (to
// review them, never to download them); Viewers only see approved assets; moving an asset between published and review
// changes that at once, everywhere (asset page, files, resized copies, catalogue, collections, linked items). Plus the
// "not live" reason, the versions list and the full history for Brand admins.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';
import { ADMIN, call, CONTRIB, makeEnv, NEWBIE, OWNER, STAFF, publishedPhoto, upload } from './helpers.js';

const REVIEWER = NEWBIE;

async function setup() {
  const env = await makeEnv();
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } });
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: CONTRIB, role: 'contributor' } });
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: ADMIN, body: { email: REVIEWER, role: 'reviewer' } })).status, 200, 'Brand admins give Reviewer');
  const id = await publishedPhoto(env, worker);
  return { env, id };
}
const sees = async (env, who, id) => (await call(env, worker, `/api/assets/${id}`, { as: who })).status === 200;
const inCatalog = async (env, who, id, scope = 'browse') => {
  const r = await call(env, worker, `/api/catalog?scope=${scope}`, { as: who });
  return r.status === 200 && r.data.assets.some((a) => a.id === id);
};

test('published → back to review (unpublish + submit): viewers lose it at once; reviewers and contributors see it; nobody downloads it', async () => {
  const { env, id } = await setup();
  assert.equal(await sees(env, STAFF, id), true);
  assert.equal((await call(env, worker, `/files/a/${id}/original?dl=1`, { as: STAFF })).status, 200, 'published: downloads');
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'unpublish', note: 'Logo clear space is wrong' } })).status, 200);
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'submit' } })).status, 200);
  // Viewers: gone from the page, the files, resized copies and the catalogue.
  assert.equal(await sees(env, STAFF, id), false);
  assert.equal((await call(env, worker, `/files/a/${id}/original?dl=1`, { as: STAFF })).status, 404);
  assert.equal((await call(env, worker, `/files/a/${id}/thumb`, { as: STAFF })).status, 404);
  assert.equal((await call(env, worker, `/api/assets/${id}/render?w=500&fmt=jpeg`, { as: STAFF })).status, 404);
  assert.equal(await inCatalog(env, STAFF, id), false);
  // Reviewers and contributors see it to review it, in their review list; nobody downloads it.
  for (const who of [REVIEWER, CONTRIB]) {
    assert.equal(await sees(env, who, id), true, `${who} sees the asset in review`);
    assert.equal(await inCatalog(env, who, id, 'manage'), true, `${who} has it in their review list`);
    assert.equal((await call(env, worker, `/files/a/${id}/original?dl=1`, { as: who })).status, 404, 'never downloadable in review');
  }
  const page = (await call(env, worker, `/api/assets/${id}`, { as: REVIEWER })).data;
  assert.equal(page.can.download, false);
  assert.equal(page.can.edit, false, 'reviewers don’t edit');
  assert.equal(page.status_change.action, 'submit', 'why it isn’t live');
  // Approved again: everyone sees it and downloads it.
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'approve' } })).status, 200);
  assert.equal(await sees(env, STAFF, id), true);
  assert.equal((await call(env, worker, `/files/a/${id}/original?dl=1`, { as: STAFF })).status, 200);
});

test('drafts stay with their uploader and Brand admins; reviewers only see what is submitted', async () => {
  const { env } = await setup();
  const original = await upload(env, worker, CONTRIB, new Uint8Array(100).fill(3), { name: 'f.pdf', type: 'application/pdf' });
  const id = (await call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'flyer', title: 'A draft', original } })).data.id;
  assert.equal(await sees(env, REVIEWER, id), false, 'a draft isn’t submitted yet');
  assert.equal(await sees(env, STAFF, id), false);
  assert.equal(await sees(env, ADMIN, id), true);
  await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } });
  assert.equal(await sees(env, REVIEWER, id), true, 'submitted: reviewers see it');
  await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'return', note: 'Add the photo credit' } });
  assert.equal(await sees(env, REVIEWER, id), false, 'returned to draft: back with its uploader');
  const mine = (await call(env, worker, `/api/assets/${id}`, { as: CONTRIB })).data;
  assert.equal(mine.status_change.action, 'return');
  assert.equal(mine.status_change.note, 'Add the photo credit');
  assert.equal((await call(env, worker, '/api/people', { method: 'POST', as: REVIEWER, body: { email: STAFF, role: 'reviewer' } })).status, 403, 'reviewers don’t give roles');
});

test('versions: live vs previous (replaced when, by whom); the full history for Brand admins only, with before and after', async () => {
  const { env, id } = await setup();
  await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { title: 'Classroom, spring' } });
  const v2 = await upload(env, worker, ADMIN, new Uint8Array(1200).fill(8));
  assert.equal((await call(env, worker, `/api/assets/${id}/versions`, { method: 'POST', as: ADMIN, body: { original: v2, width: 4000, height: 3000 } })).status, 201);
  const page = (await call(env, worker, `/api/assets/${id}`, { as: ADMIN })).data;
  assert.equal(page.version_list.length, 2);
  const [first, second] = page.version_list;
  assert.equal(first.current, false);
  assert.equal(first.live, false);
  assert.ok(first.replaced_at && first.replaced_by === ADMIN, 'replaced when, by whom');
  assert.equal(second.live, true);
  assert.equal((await call(env, worker, `/api/assets/${id}`, { as: STAFF })).data.version_list, null, 'viewers don’t get the version list');
  assert.equal((await call(env, worker, `/api/assets/${id}/history`, { as: CONTRIB })).status, 403);
  const h = (await call(env, worker, `/api/assets/${id}/history`, { as: ADMIN })).data;
  const kinds = h.events.map((e) => e.kind);
  assert.ok(kinds.includes('create') && kinds.includes('edit') && kinds.includes('version'), kinds.join(','));
  const edit = h.events.find((e) => e.kind === 'edit');
  assert.deepEqual(edit.changes.find((c) => c.field === 'title'), { field: 'title', from: 'Classroom', to: 'Classroom, spring' });
  assert.deepEqual(h.events.map((e) => e.at), [...h.events.map((e) => e.at)].sort(), 'oldest first');
});

test('the requester reviews the asset: linked from their request, they see it in review, are asked, and never download it', async () => {
  const { env } = await setup();
  const REQ = 'cy.staff@overyondr.com';
  const r = await call(env, worker, '/api/requests', { method: 'POST', as: REQ, body: { what: 'A flyer for the spring open house', details: 'A5, both sides' } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const original = await upload(env, worker, CONTRIB, new Uint8Array(100).fill(4), { name: 'open-house.pdf', type: 'application/pdf' });
  const id = (await call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'flyer', title: 'Spring open house flyer', original } })).data.id;
  const reqId = r.data.id || r.data.request?.id;
  assert.equal((await call(env, worker, `/api/requests/${reqId}`, { method: 'PATCH', as: ADMIN, body: { asset_id: id, status: 'in_progress' } })).status, 200);
  assert.equal(await sees(env, REQ, id), false, 'a draft: not yet');
  await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } });
  assert.equal(await sees(env, REQ, id), true, 'in review: the requester reviews it');
  assert.equal(await inCatalog(env, REQ, id, 'manage'), true, 'in their To review list');
  assert.equal((await call(env, worker, `/files/a/${id}/original?dl=1`, { as: REQ })).status, 404, 'no download until it’s published');
  const me = (await call(env, worker, '/api/me', { as: REQ })).data;
  assert.equal(me.counts.to_review, 1);
  assert.ok(env.DB.sqlite.prepare("SELECT 1 FROM notifications WHERE recipient = ? AND kind = 'review_requested'").get(REQ), 'asked to review it');
  // Brand admins choose who else reviews it; nobody else can.
  assert.equal((await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: CONTRIB, body: { reviewers: [OWNER] } })).status, 403);
  await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { reviewers: [] } });
  assert.equal(await sees(env, REQ, id), false, 'removed: no longer sees it');
});

test('a draft open for feedback, submitted and sent straight back, is open for feedback again (viewers see it again)', async () => {
  const { env } = await setup();
  const original = await upload(env, worker, ADMIN, new Uint8Array(100).fill(5), { name: 'pitch.pdf', type: 'application/pdf' });
  const id = (await call(env, worker, '/api/assets', { method: 'POST', as: ADMIN, body: { type: 'deck', title: 'Pitch deck for feedback', original } })).data.id;
  await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { feedback_open: true } });
  assert.equal(await sees(env, STAFF, id), true, 'open for feedback: everyone sees it');
  await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'submit' } });
  assert.equal(await sees(env, STAFF, id), false, 'in review: not for viewers');
  assert.equal((await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'return' } })).status, 200);
  assert.equal(await sees(env, STAFF, id), true, 'sent back: open for feedback again');
  // A draft that wasn't open stays closed when it comes back.
  await call(env, worker, `/api/assets/${id}`, { method: 'PATCH', as: ADMIN, body: { feedback_open: false } });
  await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'submit' } });
  await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: ADMIN, body: { action: 'return' } });
  assert.equal(await sees(env, STAFF, id), false);
});

test('Brand admins and owners find drafts and assets in review in Browse (marked by status); viewers never do', async () => {
  const { env } = await setup();
  const original = await upload(env, worker, CONTRIB, new Uint8Array(100).fill(6), { name: 'deck.pdf', type: 'application/pdf' });
  const id = (await call(env, worker, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'deck', title: 'A draft deck', original } })).data.id;
  for (const who of [ADMIN, OWNER]) assert.equal(await inCatalog(env, who, id, 'browse'), true, `${who} finds the draft`);
  assert.equal(await inCatalog(env, STAFF, id, 'browse'), false);
  await call(env, worker, `/api/assets/${id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } });
  assert.equal(await inCatalog(env, OWNER, id, 'browse'), true, 'in review too');
  assert.equal(await inCatalog(env, STAFF, id, 'browse'), false);
  assert.equal((await call(env, worker, `/files/a/${id}/original?dl=1`, { as: OWNER })).status, 404, 'still no download');
});
