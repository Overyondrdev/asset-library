// Notifications (src/notify.js, src/daily.js), the "Require review before publishing" setting, and "Can't find it?" →
// Marketing Requests. Staging envs are used to read what would be sent (the Outbox); one test checks real sending.
// The email rule itself (each limit, reminders, summaries, one-click links) is tested in test/email-rule.test.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flushEmails } from '../src/notify.js';
import { runDaily } from '../src/daily.js';
import worker from '../src/index.js';
import { clock } from '../src/util.js';
import { ADMIN, call, CONTRIB, makeEnv, makeStagingEnv, OWNER, outbox, publishedPhoto, STAFF, STAGING_BASE, upload } from './helpers.js';

const at = (env, path, opts = {}) => call(env, worker, path, { base: env.STAGING ? STAGING_BASE : undefined, ...opts });
// Monday 21 Dec 2026, 10:00 in New York: a working day, inside working hours.
const MONDAY_10 = Date.parse('2026-12-21T15:00:00Z');
function useClock(t, ms = MONDAY_10) {
  const real = clock.now;
  let now = ms;
  clock.now = () => now;
  t.after(() => { clock.now = real; });
  return { move: (minutes) => { now += minutes * 60000; } };
}
const ymdIn = (days) => new Date(clock.now() + days * 86400000).toISOString().slice(0, 10);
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

test('submitted → Brand admins and owners right away (an ask; more from the same person within 15 minutes go out together); returned → the uploader (an ask); published → the bell only', async (t) => {
  const clk = useClock(t);
  const env = await makeStagingEnv();
  await team(env);
  const a = await draft(env);
  const b = await draft(env);
  assert.equal((await at(env, `/api/assets/${a.id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } })).status, 200);
  let box = outbox(env);
  assert.deepEqual(box.map((m) => [m.kind, m.to_email]).sort(), [['submitted', ADMIN], ['submitted', OWNER]].sort());
  assert.match(box[0].subject, /^Review: Concert crowd$/);
  assert.equal(box[0].reply_to, CONTRIB);
  assert.match(box[0].text, new RegExp(`https://staging-assets\\.overyondrdev\\.com/manage/asset/${a.id}`));
  // a second submission straight after waits, then goes out on its own 15 minutes after the first email
  clk.move(2);
  await at(env, `/api/assets/${b.id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } });
  assert.equal(outbox(env).length, 2);
  clk.move(14);
  await flushEmails(env);
  box = outbox(env).slice(2);
  assert.deepEqual(box.map((m) => m.to_email).sort(), [ADMIN, OWNER].sort());

  // bulk approve of both → no email (the bell only): ONE bell entry for the uploader listing them
  const bulk = await at(env, '/api/assets/bulk', { method: 'POST', as: ADMIN, body: { ids: [a.id, b.id], action: 'approve' } });
  assert.equal(bulk.data.done.length, 2);
  assert.equal(outbox(env).filter((m) => m.kind === 'approved').length, 0);
  const bellC = (await at(env, '/api/notifications', { as: CONTRIB })).data;
  assert.equal(bellC.items.filter((i) => i.kind === 'approved').length, 1);
  assert.match(bellC.items.find((i) => i.kind === 'approved').title, /2 of your assets are published/);

  // returned with a note → the uploader, with the note (an ask)
  const c = await draft(env, CONTRIB, { status: 'review' });
  await at(env, `/api/assets/${c.id}/status`, { method: 'POST', as: ADMIN, body: { action: 'return', note: 'Please add the photographer credit.' } });
  const ret = outbox(env).filter((m) => m.kind === 'returned');
  assert.equal(ret.length, 1);
  assert.equal(ret[0].to_email, CONTRIB);
  assert.match(ret[0].subject, /^Changes requested: Concert crowd$/);
  assert.match(ret[0].text, /Please add the photographer credit\./);
  // nobody is told about their own action
  const own = await draft(env, ADMIN);
  await at(env, `/api/assets/${own.id}/status`, { method: 'POST', as: ADMIN, body: { action: 'approve' } });
  assert.equal((await at(env, '/api/notifications', { as: ADMIN })).data.items.filter((i) => i.kind === 'approved').length, 0);
});

test('"Can\'t find it?": a new request asks Brand admins (email); an answer or closing it → the requester\'s bell; with a Marketing Requests link', async (t) => {
  useClock(t);
  const env = await makeStagingEnv({ REQUESTS_URL: 'https://staging-requests.overyondrdev.com' });
  await team(env);
  const r = await at(env, '/api/requests', { method: 'POST', as: STAFF, body: { what: 'Photo of a phone-free concert', asset_type: 'photo', details: 'For a LinkedIn post' } });
  assert.equal(r.status, 201);
  assert.equal(r.data.marketing_request_url, 'https://staging-requests.overyondrdev.com/new/photography?title=Photo%20of%20a%20phone-free%20concert');
  const asks = outbox(env).filter((m) => m.kind === 'request_new');
  assert.deepEqual(asks.map((m) => m.to_email).sort(), [ADMIN, OWNER].sort());
  assert.match(asks[0].subject, /^Answer request: Photo of a phone-free concert$/);
  assert.match(asks[0].text, /For a LinkedIn post/);
  // saving without a change tells nobody; a reply does; closing does; the same reply again doesn't. Bell only, no email.
  await at(env, `/api/requests/${r.data.id}`, { method: 'PATCH', as: ADMIN, body: { status: 'open', response: '' } });
  await at(env, `/api/requests/${r.data.id}`, { method: 'PATCH', as: ADMIN, body: { status: 'in_progress', response: 'We will shoot it next week.' } });
  await at(env, `/api/requests/${r.data.id}`, { method: 'PATCH', as: ADMIN, body: { status: 'in_progress', response: 'We will shoot it next week.' } });
  await at(env, `/api/requests/${r.data.id}`, { method: 'PATCH', as: ADMIN, body: { status: 'done', response: 'We will shoot it next week.' } });
  assert.equal(outbox(env).filter((m) => m.kind === 'request_answer').length, 0);
  const bell = (await at(env, '/api/notifications', { as: STAFF })).data;
  const answers = bell.items.filter((i) => i.kind === 'request_answer');
  assert.equal(answers.length, 2);
  assert.match(answers[0].text, /We will shoot it next week\./);
  assert.equal(bell.unread, 2);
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

test('rights ending within 14 days: the uploader, Brand admins and owners are asked once per asset and date (daily job)', async (t) => {
  useClock(t);
  const env = await makeStagingEnv();
  await team(env);
  const soon = ymdIn(5);
  const a = await draft(env, CONTRIB, { rights_expires: soon });
  await draft(env, CONTRIB, { rights_expires: ymdIn(40), status: 'review' });
  await at(env, '/api/assets/bulk', { method: 'POST', as: ADMIN, body: { ids: [a.id], action: 'approve' } });
  const before = outbox(env).length;
  const r1 = await runDaily(env);
  assert.equal(r1.expiring.assets, 1);
  const sent = outbox(env).slice(before).filter((m) => m.kind === 'expiring');
  assert.deepEqual(sent.map((m) => m.to_email).sort(), [ADMIN, OWNER, CONTRIB].sort());
  assert.match(sent[0].subject, new RegExp(`^Renew or archive by ${soon}: Concert crowd$`));
  const r2 = await runDaily(env);
  assert.equal(r2.expiring.emails, 0, 'not repeated');
  // A changed expiry date is a new ask.
  env.DB.sqlite.prepare('UPDATE assets SET rights_expires = ? WHERE id = ?').run(ymdIn(9), a.id);
  assert.equal((await runDaily(env)).expiring.emails, 3);
});

test('the daily job runs once a working day on the first API request inside working hours', async (t) => {
  const clk = useClock(t, Date.parse('2026-12-21T12:00:00Z')); // 7:00 in New York: too early
  const env = await makeStagingEnv();
  await team(env);
  const a = await draft(env, ADMIN, { rights_expires: ymdIn(2), status: 'published' });
  assert.ok(a.id);
  env.DB.sqlite.prepare("DELETE FROM settings WHERE key IN ('job:daily', 'job:tick')").run();
  const { resetDailyCache } = await import('../src/daily.js');
  resetDailyCache();
  await at(env, '/api/me', { as: STAFF });
  assert.equal(env.DB.sqlite.prepare("SELECT value FROM settings WHERE key = 'job:daily'").get(), undefined, 'not before 8:00 Eastern');
  clk.move(3 * 60); // 10:00
  resetDailyCache();
  await at(env, '/api/me', { as: STAFF });
  assert.equal(env.DB.sqlite.prepare("SELECT value FROM settings WHERE key = 'job:daily'").get().value, '2026-12-21');
  assert.ok(outbox(env).some((m) => m.kind === 'expiring' && m.to_email === OWNER));
  const n = outbox(env).length;
  clk.move(10);
  resetDailyCache(); // another isolate, same day: the database says it already ran
  await at(env, '/api/me', { as: STAFF });
  assert.equal(outbox(env).length, n);
});

test('production: no email without the Resend key; with it, one Resend batch, from assets@overyondrdev.com, with List-Unsubscribe', async (t) => {
  useClock(t);
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), init }); return new Response('{"data":[]}', { status: 200 }); };
  t.after(() => { globalThis.fetch = realFetch; });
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
  assert.match(batch[0].text, new RegExp(`https://assets\\.overyondrdev\\.com/manage/asset/${d2.id}`));
  // An ask can't be switched off: List-Unsubscribe opens Email settings, no one-click POST.
  assert.equal(batch[0].headers['List-Unsubscribe'], '<https://assets.overyondrdev.com/email-settings>');
  assert.equal(batch[0].headers['List-Unsubscribe-Post'], undefined);
  assert.match(batch[0].text, /Email settings: https:\/\/assets\.overyondrdev\.com\/email-settings/);
  assert.match(batch[0].html, /Email settings<\/a>/);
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
