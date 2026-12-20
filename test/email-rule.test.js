// The platform's email rule (handbook 06 "Emails to people: one rule for every portal", 20 Dec 2026): one test per
// rule. src/mailrules.js (pure), src/notify.js and src/daily.js. The staging Outbox shows what would be sent.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runDaily } from '../src/daily.js';
import worker from '../src/index.js';
import { addWorkingDays, eastern, inWorkingHours, reminderDue, signOff, summaryDue, verifyOff } from '../src/mailrules.js';
import { flushEmails, linkKey } from '../src/notify.js';
import { clock } from '../src/util.js';
import { ADMIN, call, CONTRIB, makeEnv, makeStagingEnv, OWNER, outbox, STAFF, STAGING_BASE, upload } from './helpers.js';

const at = (env, path, opts = {}) => call(env, worker, path, { base: env.STAGING ? STAGING_BASE : undefined, ...opts });
// New York times (December: UTC-5).
const NY = (ymd, hh, mm = 0) => Date.parse(`${ymd}T${String(hh + 5).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`);
function useClock(t, ms) {
  const real = clock.now;
  let now = ms;
  clock.now = () => now;
  t.after(() => { clock.now = real; });
  return { move: (minutes) => { now += minutes * 60000; }, set: (v) => { now = v; } };
}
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
const status = (env, id, as, action, note) => at(env, `/api/assets/${id}/status`, { method: 'POST', as, body: { action, ...(note ? { note } : {}) } });
const sentTo = (env, kind, who) => outbox(env).filter((m) => m.kind === kind && m.to_email === who);

test('rules: working days and hours in New York, reminders after 2 and 5 working days, summary times', () => {
  assert.deepEqual(eastern(NY('2026-12-21', 9, 30)), { ymd: '2026-12-21', hour: 9, minute: 30, weekday: 1 });
  assert.equal(inWorkingHours(NY('2026-12-21', 8)), true);
  assert.equal(inWorkingHours(NY('2026-12-21', 7, 59)), false);
  assert.equal(inWorkingHours(NY('2026-12-21', 18)), false);
  assert.equal(inWorkingHours(NY('2026-12-19', 10)), false, 'Saturday');
  assert.equal(addWorkingDays(NY('2026-12-18', 10), 2), '2026-12-22', 'Friday + 2 working days = Tuesday');
  assert.equal(addWorkingDays(NY('2026-12-21', 10), 5), '2026-12-28');
  const first = NY('2026-12-21', 10);
  assert.equal(reminderDue(first, 0, NY('2026-12-22', 10)), false);
  assert.equal(reminderDue(first, 0, NY('2026-12-23', 10)), true);
  assert.equal(reminderDue(first, 0, NY('2026-12-23', 19)), false, 'outside working hours');
  assert.equal(reminderDue(first, 1, NY('2026-12-25', 10)), false);
  assert.equal(reminderDue(first, 1, NY('2026-12-28', 10)), true);
  assert.equal(reminderDue(first, 2, NY('2027-01-11', 10)), false, 'never a third');
  assert.equal(summaryDue('09:00', null, NY('2026-12-21', 8, 59)), false);
  assert.equal(summaryDue('09:00', null, NY('2026-12-21', 9)), true);
  assert.equal(summaryDue('09:00', '2026-12-21', NY('2026-12-21', 15)), false, 'once a day');
  assert.equal(summaryDue('09:00', '2026-12-18', NY('2026-12-19', 10)), false, 'not at weekends');
  assert.equal(summaryDue('20:00', null, NY('2026-12-21', 10)), false, 'only times inside working hours');
});

test('asked to act: emailed right away, and it can\'t be switched off (shown locked, with the reason)', async (t) => {
  useClock(t, NY('2026-12-21', 10));
  const env = await makeStagingEnv();
  await team(env);
  const s = (await at(env, '/api/email-settings', { as: ADMIN })).data;
  assert.equal(s.asks.mode, 'now', 'default: right away');
  assert.equal(s.asks.locked_on, true);
  assert.match(s.asks.reason, /Never off/);
  assert.equal(s.updates.mode, 'off', 'everything else: Notifications only by default');
  assert.equal(s.mentions.managed_by, 'feedback', 'mentions in asset review are emailed by the feedback tool');
  assert.equal(s.mentions.url, 'https://staging-feedback.overyondrdev.com/email');
  // Nothing turns asks off; a bad roundup time is refused.
  assert.equal((await at(env, '/api/email-settings', { method: 'PATCH', as: ADMIN, body: { summary_time: '07:00' } })).status, 400);
  assert.equal((await at(env, '/api/email-settings', { method: 'PATCH', as: ADMIN, body: { asks: 'off' } })).status, 400);
  assert.equal((await at(env, '/api/email-settings', { method: 'PATCH', as: ADMIN, body: { asks: false } })).status, 400);
  const a = await draft(env);
  await status(env, a.id, CONTRIB, 'submit');
  const m = sentTo(env, 'submitted', ADMIN);
  assert.equal(m.length, 1, 'sent at once');
  // Every email: the item and what is needed in the subject, one link to the item, why, Email settings.
  assert.equal(m[0].subject, 'Review: Concert crowd');
  assert.ok(m[0].text.includes(`Review it: ${STAGING_BASE}/manage/asset/${a.id}`), m[0].text);
  assert.match(m[0].text, /You're getting this because Test Person submitted it for review/);
  assert.ok(m[0].text.includes(`Email settings: ${STAGING_BASE}/email-settings`), m[0].text);
});

test('never an email (or a bell entry) about your own action', async (t) => {
  useClock(t, NY('2026-12-21', 10));
  const env = await makeStagingEnv();
  await team(env);
  const a = await draft(env, ADMIN);
  await status(env, a.id, ADMIN, 'submit');
  assert.equal(sentTo(env, 'submitted', ADMIN).length, 0);
  assert.equal(sentTo(env, 'submitted', OWNER).length, 1);
  await status(env, a.id, ADMIN, 'approve');
  assert.equal((await at(env, '/api/notifications', { as: ADMIN })).data.items.length, 0);
});

test('asks are never held by the hourly limit: a second ask about the same asset within the hour goes right away', async (t) => {
  const clk = useClock(t, NY('2026-12-21', 10));
  const env = await makeStagingEnv();
  await team(env);
  const a = await draft(env, CONTRIB, { status: 'review' });
  await status(env, a.id, ADMIN, 'return', 'Add the credit.');
  assert.equal(sentTo(env, 'returned', CONTRIB).length, 1);
  clk.move(5);
  await status(env, a.id, CONTRIB, 'submit');
  assert.equal(sentTo(env, 'submitted', ADMIN).length, 2, 'the resubmission, 5 minutes after the first ask about it: right away');
  clk.move(5);
  await status(env, a.id, ADMIN, 'return', 'And crop it square.');
  const ret = sentTo(env, 'returned', CONTRIB);
  assert.equal(ret.length, 2, 'emailed 10 minutes after the first one about the same asset: asks never wait');
  assert.match(ret[1].text, /And crop it square\./);
  // the rights-expiry ask about the same asset, a minute later: right away too
  env.DB.sqlite.prepare("UPDATE assets SET status = 'published', rights_expires = '2026-12-28' WHERE id = ?").run(a.id);
  clk.move(1);
  await runDaily(env);
  assert.equal(sentTo(env, 'expiring', CONTRIB).length, 1);
  assert.equal(await flushEmails(env), 0, 'nothing waiting');
});

test('the same ask is never sent twice (the daily expiry check asks once per asset and expiry date)', async (t) => {
  useClock(t, NY('2026-12-21', 10));
  const env = await makeStagingEnv();
  await team(env);
  const a = await draft(env);
  await status(env, a.id, CONTRIB, 'submit');
  assert.equal(sentTo(env, 'submitted', OWNER).length, 1);
  env.DB.sqlite.prepare("UPDATE assets SET status = 'published', rights_expires = '2026-12-28' WHERE id = ?").run(a.id);
  await runDaily(env);
  await runDaily(env);
  assert.equal(sentTo(env, 'expiring', OWNER).length, 1);
});

test('reminders only for asks, at most two (2 and 5 working days, working hours); then overdue + one bell note to the asker', async (t) => {
  const clk = useClock(t, NY('2026-12-21', 10)); // Monday
  const env = await makeStagingEnv();
  await team(env);
  const r = await at(env, '/api/requests', { method: 'POST', as: STAFF, body: { what: 'Stadium photo' } });
  assert.equal(sentTo(env, 'request_new', ADMIN).length, 1);
  const reminders = () => sentTo(env, 'request_new', ADMIN).filter((m) => /^Reminder: /.test(m.subject));
  clk.set(NY('2026-12-22', 10)); await runDaily(env);
  assert.equal(reminders().length, 0, 'not after one working day');
  clk.set(NY('2026-12-23', 6)); await runDaily(env);
  assert.equal(reminders().length, 0, 'not before 8:00 Eastern');
  clk.set(NY('2026-12-23', 9)); await runDaily(env);
  assert.equal(reminders().length, 1, 'after 2 working days');
  assert.match(reminders()[0].subject, /^Reminder: Answer request: Stadium photo$/);
  assert.match(reminders()[0].text, /reminder 1 of 2/);
  await runDaily(env);
  assert.equal(reminders().length, 1, 'once');
  clk.set(NY('2026-12-26', 10)); await runDaily(env); // Saturday
  assert.equal(reminders().length, 1);
  clk.set(NY('2026-12-28', 10)); await runDaily(env); // 5 working days
  assert.equal(reminders().length, 2);
  // overdue: shown in the app, and the person who asked gets one bell note
  const waiting = (await at(env, '/api/notifications', { as: ADMIN })).data.waiting;
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].overdue, true);
  const notes = () => env.DB.sqlite.prepare("SELECT recipient FROM notifications WHERE kind = 'overdue'").all().map((x) => x.recipient);
  assert.deepEqual(notes(), [STAFF], 'one note, however many Brand admins were asked');
  clk.set(NY('2027-01-11', 10)); await runDaily(env);
  assert.equal(reminders().length, 2, 'never a third');
  assert.equal(notes().length, 1);
  // Answered: no longer waiting.
  await at(env, `/api/requests/${r.data.id}`, { method: 'PATCH', as: ADMIN, body: { status: 'done', response: 'Here it is.' } });
  assert.equal((await at(env, '/api/notifications', { as: ADMIN })).data.waiting.length, 0);
});

test('no reminder once someone has acted; "published" is never emailed or reminded', async (t) => {
  const clk = useClock(t, NY('2026-12-21', 10));
  const env = await makeStagingEnv();
  await team(env);
  const a = await draft(env);
  await status(env, a.id, CONTRIB, 'submit');
  await status(env, a.id, ADMIN, 'approve');
  clk.set(NY('2026-12-23', 10)); await runDaily(env);
  clk.set(NY('2026-12-28', 10)); await runDaily(env);
  assert.equal(outbox(env).filter((m) => /^Reminder/.test(m.subject)).length, 0);
  assert.equal(outbox(env).filter((m) => m.kind === 'approved').length, 0);
});

test('daily summary: off by default; at the chosen time on working days; never empty; only the bell items not yet seen', async (t) => {
  const clk = useClock(t, NY('2026-12-21', 8, 30));
  const env = await makeStagingEnv();
  await team(env);
  const a = await draft(env);
  await status(env, a.id, CONTRIB, 'submit');
  await status(env, a.id, ADMIN, 'approve'); // CONTRIB's bell: "is published"
  clk.set(NY('2026-12-21', 17)); await runDaily(env);
  assert.equal(sentTo(env, 'summary', CONTRIB).length, 0, 'off by default');
  clk.set(NY('2026-12-21', 8, 40));
  assert.equal((await at(env, '/api/email-settings', { method: 'PATCH', as: CONTRIB, body: { summary_time: '09:00' } })).data.summary.time, '09:00');
  await runDaily(env);
  assert.equal(sentTo(env, 'summary', CONTRIB).length, 0, 'not before 9:00');
  clk.set(NY('2026-12-21', 9, 10)); await runDaily(env);
  const s = sentTo(env, 'summary', CONTRIB);
  assert.equal(s.length, 1);
  assert.match(s[0].text, /“Concert crowd” is published/);
  assert.match(s[0].text, /a daily roundup at 09:00 on working days/);
  await runDaily(env);
  clk.set(NY('2026-12-22', 9, 10)); await runDaily(env);
  assert.equal(sentTo(env, 'summary', CONTRIB).length, 1, 'once a day, and nothing new means no email');
  // something new, read in the app before 9:00 → still nothing
  const b = await draft(env);
  await status(env, b.id, ADMIN, 'approve');
  await at(env, '/api/notifications/read', { method: 'POST', as: CONTRIB, body: { all: true } });
  clk.set(NY('2026-12-23', 9, 10)); await runDaily(env);
  assert.equal(sentTo(env, 'summary', CONTRIB).length, 1);
});

test('List-Unsubscribe: the summary turns off in one click (signed); asks only open Email settings', async (t) => {
  const clk = useClock(t, NY('2026-12-21', 8, 30));
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response('{"data":[]}', { status: 200 }); };
  t.after(() => { globalThis.fetch = realFetch; });
  const env = await makeEnv({ EMAIL_ENABLED: 'on', RESEND_API_KEY: 're_test_not_real' });
  await team(env);
  const a = await draft(env);
  await status(env, a.id, CONTRIB, 'submit');
  await status(env, a.id, ADMIN, 'approve');
  await at(env, '/api/email-settings', { method: 'PATCH', as: CONTRIB, body: { summary_time: '09:00' } });
  clk.set(NY('2026-12-21', 9, 5));
  await runDaily(env);
  const summary = sent.flat().find((m) => m.to[0] === CONTRIB && m.tags[0].value === 'summary');
  assert.ok(summary);
  assert.equal(summary.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  const link = /^<(https:\/\/assets\.overyondrdev\.com\/email\/unsubscribe\?t=([^>]+))>$/.exec(summary.headers['List-Unsubscribe']);
  assert.ok(link, summary.headers['List-Unsubscribe']);
  const ask = sent.flat().find((m) => m.tags[0].value === 'submitted');
  assert.equal(ask.headers['List-Unsubscribe'], '<https://assets.overyondrdev.com/email-settings>');
  assert.equal(ask.headers['List-Unsubscribe-Post'], undefined);

  // The endpoint: no sign-in (mail providers POST it without cookies); GET only opens Email settings.
  const get = await call(env, worker, `/email/unsubscribe?t=${link[2]}`, { as: null });
  assert.equal(get.status, 302);
  assert.equal(get.res.headers.get('location'), '/email-settings');
  assert.equal((await at(env, '/api/email-settings', { as: CONTRIB })).data.summary.time, '09:00', 'GET changes nothing');
  const tampered = link[2].slice(0, -2) + (link[2].endsWith('AA') ? 'BB' : 'AA');
  assert.equal((await call(env, worker, `/email/unsubscribe?t=${tampered}`, { as: null, method: 'POST', csrf: false, raw: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 400);
  const post = await call(env, worker, `/email/unsubscribe?t=${link[2]}`, { as: null, method: 'POST', csrf: false, raw: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://mail.google.com' } });
  assert.equal(post.status, 200);
  assert.equal((await at(env, '/api/email-settings', { as: CONTRIB })).data.updates.mode, 'off', 'Everything else set to Off for that person');
  assert.equal((await at(env, '/api/email-settings', { as: STAFF })).data.summary.time, null);
});

test('one-click tokens: the key comes from the Resend secret (no new secret); signed per person and kind; asks can never be signed off; forged ones fail', async () => {
  assert.equal(await linkKey(await makeEnv()), null, 'no Resend key (staging, email off): no one-click link');
  const env = await makeEnv({ RESEND_API_KEY: 're_test_not_real' });
  const key = await linkKey(env);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(await linkKey(env), key, 'stable');
  assert.notEqual(await linkKey(await makeEnv({ RESEND_API_KEY: 're_other' })), key, 'a rotated Resend key retires old links');
  const tok = await signOff(key, CONTRIB, 'summary');
  assert.deepEqual(await verifyOff(key, tok), { email: CONTRIB, what: 'summary' });
  await assert.rejects(signOff(key, CONTRIB, 'submitted'), /not an optional kind/);
  const [, what, sig] = tok.split('.');
  const other = `${Buffer.from(STAFF).toString('base64url')}.${what}.${sig}`;
  assert.equal(await verifyOff(key, other), null, 'a signature is only good for its own person');
  assert.equal(await verifyOff('another-key', tok), null);
  assert.equal(await verifyOff(key, 'garbage'), null);
  assert.equal(await verifyOff(key, tok.replace('.summary.', '.submitted.')), null);
});

test('the bell: every notification, unread count in /api/me, mark read; asks waiting for you', async (t) => {
  useClock(t, NY('2026-12-21', 10));
  const env = await makeStagingEnv();
  await team(env);
  const a = await draft(env);
  await status(env, a.id, CONTRIB, 'submit');
  let me = (await at(env, '/api/me', { as: ADMIN })).data;
  assert.equal(me.counts.notifications, 1);
  const bell = (await at(env, '/api/notifications', { as: ADMIN })).data;
  assert.equal(bell.items[0].ask, true);
  assert.equal(bell.waiting[0].label, 'Concert crowd');
  assert.equal(bell.waiting[0].what, 'Review an asset');
  await at(env, '/api/notifications/read', { method: 'POST', as: ADMIN, body: { ids: [bell.items[0].id] } });
  me = (await at(env, '/api/me', { as: ADMIN })).data;
  assert.equal(me.counts.notifications, 0);
  // someone else's notifications can't be marked read
  await at(env, '/api/notifications/read', { method: 'POST', as: STAFF, body: { all: true } });
  assert.equal((await at(env, '/api/notifications', { as: OWNER })).data.unread, 1);
});

test('a bulk submission of many assets: one email per Brand admin listing them (its queries go in chunks: D1 binds at most 100 values)', async (t) => {
  useClock(t, NY('2026-12-21', 10));
  const env = await makeStagingEnv();
  await team(env);
  const ids = [];
  for (let i = 0; i < 60; i++) ids.push((await draft(env)).id);
  const r = await at(env, '/api/assets/bulk', { method: 'POST', as: CONTRIB, body: { ids, action: 'submit' } });
  assert.equal(r.data.done.length, 60);
  const m = sentTo(env, 'submitted', ADMIN);
  assert.equal(m.length, 1);
  assert.equal(m[0].subject, 'Review: 60 assets from Test Person');
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM email_asks WHERE recipient = ?").get(ADMIN).n, 60);
});
