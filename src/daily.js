// Daily jobs. The library has no cron trigger (the account's cron triggers are kept for other tools), so the jobs run
// once per UTC day on the first API request of the day, in ctx.waitUntil (never slowing the request down). A row in
// `settings` (key `job:daily`) makes sure only one request a day runs them, whichever isolate it lands on.
//   - Rights expiring within 14 days: one email per person (the uploader, Brand admins and owners) listing the
//     published assets whose rights end in the next 14 days, once per asset and expiry date (src/notify.js).
import { brandAdmins, notify } from './notify.js';
import { nowIso, quietly, today } from './util.js';

export const EXPIRY_WARN_DAYS = 14;
let checkedDay = null; // per isolate: today's check already happened here

const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Claim today's run (true once per UTC day across all isolates). */
async function claimToday(env, day) {
  const r = await env.DB.prepare("INSERT INTO settings (key, value, updated_by, updated_at) VALUES ('job:daily', ?, 'system', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at WHERE settings.value < excluded.value")
    .bind(day, nowIso()).run();
  return !!(r.meta && r.meta.changes);
}

/** Called on API requests: runs the daily jobs if they haven't run today. */
export function maybeRunDaily(env, ctx) {
  const day = today();
  if (checkedDay === day) return;
  checkedDay = day;
  // If the claim itself fails (a D1 hiccup), this isolate checks again on a later request instead of skipping the day.
  const p = claimToday(env, day).catch((e) => { if (checkedDay === day) checkedDay = null; throw e; })
    .then((mine) => (mine ? runDaily(env, ctx) : null)).catch((e) => console.error('daily jobs', e && e.stack));
  if (ctx && ctx.waitUntil) ctx.waitUntil(p);
}
/** For tests and the staging reset: forget that this isolate checked today. */
export function resetDailyCache() { checkedDay = null; }

/** The daily jobs. Returns what they did. */
export async function runDaily(env, ctx) {
  return { expiring: await expiryReminders(env) };
}

/** Published assets whose rights end within EXPIRY_WARN_DAYS: tell their uploader and the Brand admins, once. */
export async function expiryReminders(env) {
  const from = today();
  const to = addDays(from, EXPIRY_WARN_DAYS);
  const assets = (await env.DB.prepare("SELECT id, title, created_by, rights_expires FROM assets WHERE status = 'published' AND rights_expires IS NOT NULL AND rights_expires >= ? AND rights_expires <= ? ORDER BY rights_expires, title LIMIT 500")
    .bind(from, to).all()).results;
  if (!assets.length) return { assets: 0, emails: 0 };
  const admins = await brandAdmins(env);
  // Per person: the assets they should hear about, not already reminded for this expiry date.
  const per = new Map();
  for (const a of assets) for (const p of new Set([a.created_by, ...admins])) {
    if (!per.has(p)) per.set(p, []);
    per.get(p).push(a);
  }
  let emails = 0;
  for (const [person, list] of per) {
    const fresh = [];
    for (const a of list) {
      const seen = await env.DB.prepare("SELECT 1 FROM notify_log WHERE kind = 'expiring' AND recipient = ? AND ref = ? LIMIT 1").bind(person, `${a.id}:${a.rights_expires}`).first();
      if (!seen) fresh.push(a);
    }
    if (!fresh.length) continue;
    const one = fresh.length === 1 ? fresh[0] : null;
    const sent = await notify(env, null, [person], { // awaited: this job already runs in the background
      kind: 'expiring', actor: null, actionNeeded: true,
      subject: one ? `Rights end ${one.rights_expires}: ${one.title}` : `Rights end soon for ${fresh.length} assets`,
      title: one ? `The rights for “${one.title}” end on ${one.rights_expires}` : `The rights for ${fresh.length} assets end in the next ${EXPIRY_WARN_DAYS} days`,
      text: `When the rights end, the asset disappears for everyone but Brand admins. Renew the rights and update the expiry date, or replace the asset${one ? '' : 's'} before then.`,
      items: fresh.slice(0, 30).map((a) => ({ label: a.title, path: `/a/${a.id}`, note: `rights end ${a.rights_expires}` })),
      path: one ? `/a/${one.id}` : '/manage?status=published', cta: one ? 'Open the asset' : 'Review & manage',
      why: 'You get this because you uploaded these assets or are a Brand admin or owner of the Yondr Asset Library.',
    });
    if (!sent.length) continue;
    emails++;
    // One log row per asset, so tomorrow's run skips them (notify() logged the email itself without a ref).
    // A failure here is logged and the next person still gets theirs.
    await quietly('expiry log', () => env.DB.batch(fresh.map((a) => env.DB.prepare("INSERT INTO notify_log (kind, recipient, ref, actor, at) VALUES ('expiring', ?, ?, NULL, ?)").bind(person, `${a.id}:${a.rights_expires}`, nowIso()))));
  }
  return { assets: assets.length, emails };
}
