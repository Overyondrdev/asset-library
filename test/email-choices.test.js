// Each person's email choices (handbook 06 "Email settings: each person chooses", owner 20 Dec 2026: "options in their
// profile for how they want to receive emails and how frequently"): asks right away or twice a day; everything else
// off, daily or weekly roundup (hour, day, working days); older settings map over. src/mailrules.js, src/notify.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runDaily } from '../src/daily.js';
import worker from '../src/index.js';
import { effectivePrefs, nextAskSlot, roundupDue } from '../src/mailrules.js';
import { flushEmails } from '../src/notify.js';
import { clock } from '../src/util.js';
import { ADMIN, call, CONTRIB, makeStagingEnv, OWNER, outbox, STAFF, STAGING_BASE, upload } from './helpers.js';

const at = (env, path, opts = {}) => call(env, worker, path, { base: STAGING_BASE, ...opts });
const NY = (ymd, hh, mm = 0) => Date.parse(`${ymd}T${String(hh + 5).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`);
function useClock(t, ms) {
  const real = clock.now;
  let now = ms;
  clock.now = () => now;
  t.after(() => { clock.now = real; });
  return { set: (v) => { now = v; } };
}
async function team(env) {
  await at(env, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } });
  await at(env, '/api/people', { method: 'POST', as: OWNER, body: { email: CONTRIB, role: 'contributor' } });
}
async function draft(env, title = 'Concert crowd', extra = {}) {
  const original = await upload(env, worker, CONTRIB, new Uint8Array(400).fill(5));
  const r = await at(env, '/api/assets', { method: 'POST', as: CONTRIB, body: { type: 'photo', title, original, width: 1200, height: 800, ...extra } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
}
const set = (env, as, body) => at(env, '/api/email-settings', { method: 'PATCH', as, body });
const box = (env) => { try { return outbox(env); } catch { return []; } }; // the Outbox table appears with the first email
const sentTo = (env, who, kind) => box(env).filter((m) => m.to_email === who && (!kind || m.kind === kind));
// Something for CONTRIB's bell (an asset of theirs published).
async function published(env, title) {
  const d = await draft(env, title);
  await at(env, `/api/assets/${d.id}/status`, { method: 'POST', as: ADMIN, body: { action: 'approve' } });
}

test('rules: the next "twice a day" slot, weekly and daily roundups, older settings mapped', () => {
  assert.equal(nextAskSlot(NY('2026-12-21', 8)), NY('2026-12-21', 9));
  assert.equal(nextAskSlot(NY('2026-12-21', 10)), NY('2026-12-21', 14));
  assert.equal(nextAskSlot(NY('2026-12-21', 14)), NY('2026-12-21', 14), 'on the slot: now');
  assert.equal(nextAskSlot(NY('2026-12-18', 15)), NY('2026-12-21', 9), 'Friday afternoon → Monday 9:00');
  assert.equal(new Date(nextAskSlot(Date.parse('2026-07-01T12:00:00Z'))).toISOString(), '2026-07-01T13:00:00.000Z', 'summer time: 9:00 EDT');
  const weekly = { updates: 'weekly', hour: '11:00', day: 3, working_days: true };
  assert.equal(roundupDue(weekly, null, NY('2026-12-21', 12)), false, 'Monday');
  assert.equal(roundupDue(weekly, null, NY('2026-12-23', 10, 59)), false);
  assert.equal(roundupDue(weekly, null, NY('2026-12-23', 11)), true);
  assert.equal(roundupDue(weekly, '2026-12-23', NY('2026-12-23', 15)), false, 'once');
  const daily = { updates: 'daily', hour: '09:00', day: 1, working_days: false };
  assert.equal(roundupDue(daily, null, NY('2026-12-19', 9, 30)), true, 'Saturday, with working days off');
  assert.equal(roundupDue({ ...daily, working_days: true }, null, NY('2026-12-19', 9, 30)), false);
  assert.equal(roundupDue(daily, null, NY('2026-12-19', 18)), false, 'never after 18:00');
  assert.deepEqual(effectivePrefs(null), { asks: 'now', updates: 'off', hour: '09:00', day: 1, working_days: true });
  assert.deepEqual(effectivePrefs({ summary_time: '10:00' }), { asks: 'now', updates: 'daily', hour: '10:00', day: 1, working_days: true });
  assert.deepEqual(effectivePrefs({ summary_time: '10:00', updates_mode: 'off' }).updates, 'off', 'a new choice wins');
});

test('each choice is saved and read back; bad values are refused; asks can\'t be turned off', async (t) => {
  useClock(t, NY('2026-12-21', 10));
  const env = await makeStagingEnv();
  let s = (await at(env, '/api/email-settings', { as: STAFF })).data;
  assert.deepEqual([s.asks.mode, s.updates.mode, s.updates.hour, s.updates.day, s.updates.working_days], ['now', 'off', '09:00', 1, true]);
  s = (await set(env, STAFF, { asks: 'twice', updates: 'weekly', hour: '15:00', day: 4, working_days: false })).data;
  assert.deepEqual([s.asks.mode, s.updates.mode, s.updates.hour, s.updates.day, s.updates.working_days], ['twice', 'weekly', '15:00', 4, false]);
  s = (await set(env, STAFF, { updates: 'daily' })).data; // the rest stays
  assert.deepEqual([s.asks.mode, s.updates.mode, s.updates.hour], ['twice', 'daily', '15:00']);
  for (const bad of [{ asks: 'off' }, { updates: 'hourly' }, { hour: '19:00' }, { day: 7 }, { working_days: 'yes' }]) {
    assert.equal((await set(env, STAFF, bad)).status, 400, JSON.stringify(bad));
  }
  // someone else's settings are their own
  assert.equal((await at(env, '/api/email-settings', { as: CONTRIB })).data.updates.mode, 'off');
});

test('an older "daily summary at 10:00" maps over without loss: a daily roundup at 10:00 on working days', async (t) => {
  const clk = useClock(t, NY('2026-12-21', 9));
  const env = await makeStagingEnv();
  await team(env);
  await at(env, '/api/me', { as: CONTRIB });
  env.DB.sqlite.prepare("INSERT INTO email_prefs (email, summary_time, updated_at) VALUES (?, '10:00', ?)").run(CONTRIB, new Date().toISOString());
  const s = (await at(env, '/api/email-settings', { as: CONTRIB })).data;
  assert.deepEqual([s.updates.mode, s.updates.hour, s.updates.working_days], ['daily', '10:00', true]);
  await published(env, 'Old summary');
  await runDaily(env);
  assert.equal(sentTo(env, CONTRIB, 'summary').length, 0, 'not before 10:00');
  clk.set(NY('2026-12-21', 10, 5)); await runDaily(env);
  assert.equal(sentTo(env, CONTRIB, 'summary').length, 1);
  // saving the panel writes the new columns and keeps the choice
  await set(env, CONTRIB, { asks: 'now' });
  assert.equal((await at(env, '/api/email-settings', { as: CONTRIB })).data.updates.hour, '10:00');
});

test('weekly roundup: only on the chosen day and hour, once; nothing new, no email; daily with working days off also at weekends', async (t) => {
  const clk = useClock(t, NY('2026-12-21', 9));
  const env = await makeStagingEnv();
  await team(env);
  await set(env, CONTRIB, { updates: 'weekly', day: 3, hour: '11:00' });
  await published(env, 'Week one');
  for (const [d, h] of [['2026-12-21', 12], ['2026-12-22', 12], ['2026-12-23', 10]]) { clk.set(NY(d, h)); await runDaily(env); }
  assert.equal(sentTo(env, CONTRIB, 'summary').length, 0);
  clk.set(NY('2026-12-23', 11, 5)); await runDaily(env);
  const w = sentTo(env, CONTRIB, 'summary');
  assert.equal(w.length, 1);
  assert.match(w[0].text, /Your weekly roundup/);
  assert.match(w[0].text, /a weekly roundup on Wednesdays at 11:00/);
  clk.set(NY('2026-12-23', 15)); await runDaily(env);
  clk.set(NY('2026-12-30', 11, 5)); await runDaily(env);
  assert.equal(sentTo(env, CONTRIB, 'summary').length, 1, 'once that day; next week nothing new → no email');
  // daily, working days off: Saturday too
  await set(env, CONTRIB, { updates: 'daily', hour: '09:00', working_days: false });
  await published(env, 'Saturday news');
  clk.set(NY('2027-01-02', 9, 10)); await runDaily(env);
  assert.equal(sentTo(env, CONTRIB, 'summary').length, 2);
  // a person on a roundup gets no separate email for that kind
  assert.equal(sentTo(env, CONTRIB, 'approved').length, 0);
});

test('asks twice a day: they wait for 9:00 or 14:00 Eastern and go together in one email; others still get theirs at once', async (t) => {
  const clk = useClock(t, NY('2026-12-21', 10));
  const env = await makeStagingEnv();
  await team(env);
  await set(env, ADMIN, { asks: 'twice' });
  const a = await draft(env, 'Stadium photo');
  await at(env, `/api/assets/${a.id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } });
  await at(env, '/api/requests', { method: 'POST', as: STAFF, body: { what: 'School crest lockup' } });
  assert.equal(sentTo(env, ADMIN).length, 0, 'waits for the slot');
  assert.equal(sentTo(env, OWNER, 'submitted').length, 1, 'the owner chose nothing: right away');
  clk.set(NY('2026-12-21', 13, 59)); await flushEmails(env);
  assert.equal(sentTo(env, ADMIN).length, 0);
  clk.set(NY('2026-12-21', 14, 1)); await flushEmails(env);
  const m = sentTo(env, ADMIN);
  assert.equal(m.length, 1, 'one email for both');
  assert.equal(m[0].subject, 'Asset Library: 2 things waiting for you');
  assert.match(m[0].text, /Review an asset: Stadium photo/);
  assert.match(m[0].text, /Answer an asset request: School crest lockup/);
  assert.match(m[0].text, /twice a day/);
  // an ask acted on before its slot is dropped
  const b = await draft(env, 'Gone by then');
  clk.set(NY('2026-12-21', 15));
  await at(env, `/api/assets/${b.id}/status`, { method: 'POST', as: CONTRIB, body: { action: 'submit' } });
  await at(env, `/api/assets/${b.id}/status`, { method: 'POST', as: OWNER, body: { action: 'approve' } });
  clk.set(NY('2026-12-22', 9, 1)); await flushEmails(env);
  assert.equal(sentTo(env, ADMIN).length, 1);
  // reminders (2 working days) wait for a slot too
  clk.set(NY('2026-12-23', 10)); await runDaily(env);
  assert.equal(sentTo(env, ADMIN).filter((x) => /Reminder|things waiting/.test(x.subject)).length, 1, 'held until 14:00');
  clk.set(NY('2026-12-23', 14, 2)); await flushEmails(env);
  assert.equal(sentTo(env, ADMIN).length, 2);
});
