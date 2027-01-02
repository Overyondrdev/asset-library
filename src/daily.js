// Timed jobs. The library has no cron trigger (the account's cron triggers are kept for other tools), so they run on API
// requests, in ctx.waitUntil (never slowing the request down):
//   - every 5 minutes at most (one request claims it: `settings` key `job:tick`): anything still queued goes out (a
//     safety net: asks are sent with the action), and, on working days 8:00–18:00 Eastern, reminders for asks; every day 8:00–18:00 the
//     daily or weekly roundups people chose (src/notify.js);
//   - once per working day, inside those hours (`settings` key `job:daily`, the New York date): rights expiring within
//     14 days: one email per person (the uploader, Brand admins and owners) listing the published assets whose rights
//     end in the next 14 days, asking them to renew or archive; once per asset and expiry date, then at most two
//     reminders (src/mailrules.js).
// On a quiet day a reminder or a summary goes out with the first request after it is due.
import { eastern, inWorkingHours } from './mailrules.js';
import { brandAdmins, flushEmails, notify, sendReminders, sendSummaries } from './notify.js';
import { clock, nowIso, today } from './util.js';

export const EXPIRY_WARN_DAYS = 14;
const TICK_MS = 5 * 60000;
let lastTick = null; // per isolate: when this isolate last looked

const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Claim a job for `value` (true for exactly one request across all isolates, while `value` only grows). */
async function claim(env, key, value) {
  const r = await env.DB.prepare('INSERT INTO settings (key, value, updated_by, updated_at) VALUES (?, ?, \'system\', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at WHERE settings.value < excluded.value')
    .bind(key, value, nowIso()).run();
  return !!(r.meta && r.meta.changes);
}

/** Called on API requests: runs the timed jobs when they are due (see the top of this file). */
export function maybeRunDaily(env, ctx) {
  const now = clock.now();
  if (lastTick !== null && now - lastTick < TICK_MS) return;
  lastTick = now;
  const slot = new Date(Math.floor(now / TICK_MS) * TICK_MS).toISOString();
  // If the claim itself fails (a D1 hiccup), this isolate looks again on a later request instead of skipping.
  const p = claim(env, 'job:tick', slot).catch((e) => { lastTick = null; throw e; })
    .then((mine) => (mine ? tick(env, ctx, now) : null)).catch((e) => console.error('timed jobs', e && e.stack));
  if (ctx && ctx.waitUntil) ctx.waitUntil(p);
}
/** For tests and the staging reset: forget that this isolate looked. */
export function resetDailyCache() { lastTick = null; }

async function tick(env, ctx, now) {
  const out = { flushed: await flushEmails(env) };
  // Roundups: every day 8:00–18:00 Eastern (each person's choice decides the day; src/mailrules.js roundupDue).
  out.summaries = await sendSummaries(env);
  if (!inWorkingHours(now)) return out;
  if (await claim(env, 'job:daily', eastern(now).ymd)) out.expiring = await expiryReminders(env);
  Object.assign(out, await sendReminders(env));
  return out;
}

/** Every job now (the staging tools' "Run daily jobs" and tests). Reminders and summaries still keep to working hours. */
export async function runDaily(env, ctx) {
  const expiring = await expiryReminders(env);
  const reminders = await sendReminders(env);
  const summaries = await sendSummaries(env);
  return { expiring, ...reminders, summaries, flushed: await flushEmails(env) };
}

/** Published assets whose rights end within EXPIRY_WARN_DAYS: ask their uploader and the Brand admins, once each. */
export async function expiryReminders(env) {
  const from = today();
  const to = addDays(from, EXPIRY_WARN_DAYS);
  const assets = (await env.DB.prepare("SELECT id, title, created_by, rights_expires FROM assets WHERE status = 'published' AND rights_expires IS NOT NULL AND rights_expires >= ? AND rights_expires <= ? ORDER BY rights_expires, title LIMIT 500")
    .bind(from, to).all()).results;
  if (!assets.length) return { assets: 0, emails: 0 };
  const admins = await brandAdmins(env);
  const per = new Map();
  for (const a of assets) for (const p of new Set([a.created_by, ...admins])) {
    if (!per.has(p)) per.set(p, []);
    per.get(p).push(a);
  }
  let emails = 0;
  for (const [person, list] of per) {
    const one = list.length === 1 ? list[0] : null;
    // An ask per asset and expiry date (src/notify.js never asks the same twice); one email lists the new ones.
    const told = await notify(env, null, [person], { // awaited: this job already runs in the background
      kind: 'expiring', actor: null, asker: null,
      title: one ? `The rights for “${one.title}” end on ${one.rights_expires}` : `The rights for ${list.length} assets end in the next ${EXPIRY_WARN_DAYS} days`,
      text: 'Renew the rights and update the expiry date, or archive or replace the asset before then.',
      path: one ? `/a/${one.id}` : '/manage?status=published',
      items: list.map((a) => ({ ref: `asset:${a.id}`, round: a.rights_expires, label: a.title, path: `/a/${a.id}`, date: a.rights_expires })),
    });
    if (told.length) emails++;
  }
  return { assets: assets.length, emails };
}
