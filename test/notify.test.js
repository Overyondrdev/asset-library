// Notifications (src/notify.js, src/daily.js), the "Require review before publishing" setting, and "Can't find it?" →
// Marketing Requests. Staging envs are used to read what would be sent (the Outbox); one test checks real sending.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runDaily } from '../src/daily.js';
import worker from '../src/index.js';
import { ADMIN, call, CONTRIB, makeEnv, makeStagingEnv, OWNER, outbox, publishedPhoto, STAFF, STAGING_BASE, upload } from './helpers.js';

const at = (env, path, opts = {}) => call(env, worker, path, { base: env.STAGING ? STAGING_BASE : undefined, ...opts });
async function team(env) {
  await at(env, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } });
  await at(env, '/api/people', { method: 'POST', as: OWNER, body: { email: CONTRIB, role: 'contributor' } });
}
async function draft(env, as = CONTRIB, extra = {}) {
  const original = await upload(env, worker, as, new Uint8Array(400).fill(5));
  const r = await at(env, '/api/assets', { method: 'POST', as, body: { type: 'photo', title: 'Concert crowd', original, width: 1200, height: 800, ...extra } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
}

test('submitted for review → Brand admins and owners (at most once per submitter every 15 minutes); approved / returned → the uploader', async () => {
  const env = await makeStagingEnv();
  await team(env);
  const a = await draft(env);
  const b = await draft(env);
  assert.equal((await at(env, `/api/assets/${a.id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } })).status, 200);
  let box = outbox(env);
  assert.deepEqual(box.map((m) => [m.kind, m.to_email]).sort(), [['submitted', ADMIN], ['submitted', OWNER]].sort());
  assert.match(box[0].subject, /For review: Concert crowd/);
  assert.equal(box[0].reply_to, CONTRIB);
  assert.match(box[0].text, /https:\/\/staging-assets\.overyondrdev\.com\/manage\?status=review/);
  // a second submission straight after: no second email (the first one says more may follow)
  await at(env, `/api/assets/${b.id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } });
  assert.equal(outbox(env).length, 2);

  // bulk approve of both → ONE email to the uploader listing them
  const bulk = await at(env, '/api/assets/bulk', { method: 'POST', as: ADMIN, body: { ids: [a.id, b.id], action: 'approve' } });
  assert.equal(bulk.data.done.length, 2);
  box = outbox(env).filter((m) => m.kind === 'approved');
  assert.equal(box.length, 1);
  assert.equal(box[0].to_email, CONTRIB);
  assert.match(box[0].subject, /Published: 2 of your assets/);

  // returned with a note → the uploader, with the note
  const c = await draft(env, CONTRIB, { status: 'review' });
  await at(env, `/api/assets/${c.id}/status`, { method: 'POST', as: ADMIN, body: { action: 'return', note: 'Please add the photographer credit.' } });
  const ret = outbox(env).filter((m) => m.kind === 'returned');
  assert.equal(ret.length, 1);
  assert.equal(ret[0].to_email, CONTRIB);
  assert.match(ret[0].text, /Please add the photographer credit\./);
  // nobody is told about their own action
  const own = await draft(env, ADMIN);
  await at(env, `/api/assets/${own.id}/status`, { method: 'POST', as: ADMIN, body: { action: 'approve' } });
  assert.equal(outbox(env).filter((m) => m.to_email === ADMIN && m.kind === 'approved').length, 0);
});

test('"Can\'t find it?": a new request → Brand admins; an answer or closing it → the requester; with a Marketing Requests link', async () => {
  const env = await makeStagingEnv({ REQUESTS_URL: 'https://staging-requests.overyondrdev.com' });
  await team(env);
  const r = await at(env, '/api/requests', { method: 'POST', as: STAFF, body: { what: 'Photo of a phone-free concert', asset_type: 'photo', details: 'For a LinkedIn post' } });
  assert.equal(r.status, 201);
  assert.equal(r.data.marketing_request_url, 'https://staging-requests.overyondrdev.com/new/photography?title=Photo%20of%20a%20phone-free%20concert');
  assert.deepEqual(outbox(env).filter((m) => m.kind === 'request_new').map((m) => m.to_email).sort(), [ADMIN, OWNER].sort());
  // saving without a change sends nothing; a reply does; closing does; the same reply again doesn't
  await at(env, `/api/requests/${r.data.id}`, { method: 'PATCH', as: ADMIN, body: { status: 'open', response: '' } });
  assert.equal(outbox(env).filter((m) => m.kind === 'request_answer').length, 0);
  await at(env, `/api/requests/${r.data.id}`, { method: 'PATCH', as: ADMIN, body: { status: 'in_progress', response: 'We will shoot it next week.' } });
  await at(env, `/api/requests/${r.data.id}`, { method: 'PATCH', as: ADMIN, body: { status: 'in_progress', response: 'We will shoot it next week.' } });
  await at(env, `/api/requests/${r.data.id}`, { method: 'PATCH', as: ADMIN, body: { status: 'done', response: 'We will shoot it next week.' } });
  const answers = outbox(env).filter((m) => m.kind === 'request_answer');
  assert.equal(answers.length, 2);
  assert.ok(answers.every((m) => m.to_email === STAFF));
  assert.match(answers[0].text, /We will shoot it next week\./);
  // a Brand admin notes where it went in Marketing Requests
  assert.equal((await at(env, `/api/requests/${r.data.id}`, { method: 'PATCH', as: ADMIN, body: { forwarded_ref: 'nope' } })).status, 400);
  assert.equal((await at(env, `/api/requests/${r.data.id}`, { method: 'PATCH', as: ADMIN, body: { forwarded_ref: 'mr-1042' } })).status, 200);
  const mine = await at(env, '/api/requests', { as: STAFF });
  assert.equal(mine.data.requests[0].forwarded_ref, 'MR-1042');
  assert.equal(mine.data.requests[0].forwarded_to, 'marketing-requests');
  assert.match(mine.data.requests[0].marketing_request_url, /\/new\/photography\?title=/);
  const logo = await at(env, '/api/requests', { method: 'POST', as: STAFF, body: { what: 'Logo with a school crest', asset_type: 'logo' } });
  assert.match(logo.data.marketing_request_url, /\/new\/brand_assets\?title=Logo%20with%20a%20school%20crest$/);
});

test('rights ending within 14 days: the uploader, Brand admins and owners are told once per asset and date (daily job)', async () => {
  const env = await makeStagingEnv();
  await team(env);
  const soon = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const later = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10);
  const a = await draft(env, CONTRIB, { rights_expires: soon });
  await draft(env, CONTRIB, { rights_expires: later, status: 'review' });
  await at(env, '/api/assets/bulk', { method: 'POST', as: ADMIN, body: { ids: [a.id], action: 'approve' } });
  const before = outbox(env).length;
  const r1 = await runDaily(env);
  assert.equal(r1.expiring.assets, 1);
  const sent = outbox(env).slice(before).filter((m) => m.kind === 'expiring');
  assert.deepEqual(sent.map((m) => m.to_email).sort(), [ADMIN, OWNER, CONTRIB].sort());
  assert.match(sent[0].subject, new RegExp(`Rights end ${soon}: Concert crowd`));
  const r2 = await runDaily(env);
  assert.equal(r2.expiring.emails, 0, 'not repeated');
  // A changed expiry date is a new reminder.
  env.DB.sqlite.prepare('UPDATE assets SET rights_expires = ? WHERE id = ?').run(new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10), a.id);
  assert.equal((await runDaily(env)).expiring.emails, 3);
});

test('the daily job runs once a day on the first API request', async () => {
  const env = await makeStagingEnv();
  await team(env);
  const a = await draft(env, ADMIN, { rights_expires: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10), status: 'published' });
  assert.ok(a.id);
  env.DB.sqlite.prepare("DELETE FROM settings WHERE key = 'job:daily'").run();
  const { resetDailyCache } = await import('../src/daily.js');
  resetDailyCache();
  await at(env, '/api/me', { as: STAFF });
  assert.equal(env.DB.sqlite.prepare("SELECT value FROM settings WHERE key = 'job:daily'").get().value, new Date().toISOString().slice(0, 10));
  assert.ok(outbox(env).some((m) => m.kind === 'expiring' && m.to_email === OWNER));
  const n = outbox(env).length;
  resetDailyCache(); // another isolate, same day: the database says it already ran
  await at(env, '/api/me', { as: STAFF });
  assert.equal(outbox(env).length, n);
});

test('production: no email without the Resend key; with it, one Resend batch per event, from assets@overyondrdev.com', async () => {
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), init }); return new Response('{"data":[]}', { status: 200 }); };
  try {
    const off = await makeEnv({ EMAIL_ENABLED: 'on' });
    await team(off);
    const d = await draft(off);
    await at(off, `/api/assets/${d.id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } });
    assert.equal(sent.length, 0, 'no key: nothing sent');
    assert.equal(off.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM notify_log WHERE kind = 'submitted'").get().n, 2, 'but logged');
    const s = await at(off, '/api/settings', { as: OWNER });
    assert.deepEqual(s.data.email, { on: false, switched_on: true, key_set: false, from: 'assets@overyondrdev.com' });

    const on = await makeEnv({ EMAIL_ENABLED: 'on', RESEND_API_KEY: 're_test_not_real', MAIL_FROM: 'assets@overyondrdev.com', MAIL_FROM_NAME: 'Yondr Asset Library' });
    await team(on);
    const d2 = await draft(on);
    await at(on, `/api/assets/${d2.id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, 'https://api.resend.com/emails/batch');
    assert.equal(sent[0].init.headers.authorization, 'Bearer re_test_not_real');
    const batch = JSON.parse(sent[0].init.body);
    assert.deepEqual(batch.map((m) => m.to[0]).sort(), [ADMIN, OWNER].sort());
    assert.equal(batch[0].from, 'Yondr Asset Library <assets@overyondrdev.com>');
    assert.deepEqual(batch[0].reply_to, [CONTRIB]);
    assert.match(batch[0].text, /https:\/\/assets\.overyondrdev\.com\/manage\?status=review/);
  } finally { globalThis.fetch = realFetch; }
});

test('"Require review before publishing": off by default (today\'s behaviour); on, Brand admins publish only from In review', async () => {
  const env = await makeEnv();
  await team(env);
  // default: an admin publishes a draft directly, and can upload as published
  const d1 = await draft(env, ADMIN);
  assert.equal((await at(env, `/api/assets/${d1.id}/status`, { method: 'POST', as: ADMIN, body: { action: 'approve' } })).data.status, 'published');
  assert.equal((await draft(env, ADMIN, { status: 'published' })).status, 'published');
  assert.equal((await at(env, '/api/me', { as: ADMIN })).data.settings.require_review, false);
  // only owners switch it on
  assert.equal((await at(env, '/api/settings', { method: 'PATCH', as: ADMIN, body: { key: 'require_review', value: 1 } })).status, 403);
  assert.equal((await at(env, '/api/settings', { method: 'PATCH', as: OWNER, body: { key: 'require_review', value: 2 } })).status, 400);
  assert.equal((await at(env, '/api/settings', { method: 'PATCH', as: OWNER, body: { key: 'require_review', value: true } })).status, 200);
  assert.equal((await at(env, '/api/me', { as: ADMIN })).data.settings.require_review, true);
  const d2 = await draft(env, ADMIN);
  const refused = await at(env, `/api/assets/${d2.id}/status`, { method: 'POST', as: ADMIN, body: { action: 'approve' } });
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /submit it for review first/);
  assert.equal((await at(env, `/api/assets/${d2.id}`, { as: ADMIN })).data.review_required, true);
  assert.equal((await at(env, `/api/assets/${d2.id}/status`, { method: 'POST', as: ADMIN, body: { action: 'submit' } })).data.status, 'review');
  assert.equal((await at(env, `/api/assets/${d2.id}/status`, { method: 'POST', as: ADMIN, body: { action: 'approve' } })).data.status, 'published');
  assert.equal((await draft(env, ADMIN, { status: 'published' })).status, 'review', 'uploads go to In review instead of Published');
  const d3 = await draft(env, ADMIN);
  const bulk = await at(env, '/api/assets/bulk', { method: 'POST', as: ADMIN, body: { ids: [d3.id], action: 'approve' } });
  assert.equal(bulk.data.skipped.length, 1);
  // assets published before stay published
  assert.equal((await at(env, `/api/assets/${d1.id}`)).data.asset.status, 'published');
  const p = await publishedPhoto(env, worker);
  assert.equal((await at(env, `/api/assets/${p}`, { as: OWNER })).data.asset.status, 'review', 'owners too: uploads go to In review while it is on');
  const audit = env.DB.sqlite.prepare("SELECT detail FROM audit WHERE action = 'setting.change'").all();
  assert.equal(JSON.parse(audit[0].detail).after, 1);
});
