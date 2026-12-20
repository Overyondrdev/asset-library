// The platform's email rule (handbook 06 "Emails to people: one rule for every portal", owner's decision 20 Dec 2026:
// "I want to ensure that people aren't receiving too many emails. We need to follow best practices"), as pure helpers:
// which kind is which, working days and hours (America/New_York), the limits, and the signed one-click links.
// src/notify.js and src/daily.js apply them; test/email-rule.test.js checks each one.

export const ZONE = 'America/New_York';
export const WORK_START = 8; // reminders and summaries only on working days, 8:00–18:00 Eastern
export const WORK_END = 18;
// "At most one email per item per person per hour" applies to mentions and updates only; asks always go right away
// (handbook 06, PR #148). The library emails no mentions or updates (updates are the bell), so it has no hold.
export const REMINDER_DAYS = [2, 5]; // reminders only for asks, at most two: after 2 working days, then after 5

/**
 * Every notification the library makes, and its kind under the rule:
 *   ask   = the person is asked to act: emailed right away, can't be switched off, up to two reminders.
 *   info  = everything else: the bell (Notifications) only, plus the optional daily summary.
 * Mentions in asset review comments are the feedback tool's (it emails them); the library sends none.
 */
export const KINDS = {
  submitted: { cls: 'ask', label: 'Review an asset', asker: true },
  request_new: { cls: 'ask', label: 'Answer an asset request', asker: true },
  returned: { cls: 'ask', label: 'Changes requested', asker: true },
  expiring: { cls: 'ask', label: 'Renew or archive (rights ending)', asker: false },
  approved: { cls: 'info', label: 'Your asset is published' },
  request_answer: { cls: 'info', label: 'Your request was answered' },
  overdue: { cls: 'info', label: 'Still waiting after two reminders' },
};
export const isAsk = (kind) => !!(KINDS[kind] && KINDS[kind].cls === 'ask');

// ------------------------------------------------------------------ Eastern time

const FMT = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' });

/** The wall clock in New York for a moment (ms or Date): { ymd: 'YYYY-MM-DD', hour, minute, weekday: 0 (Sun)–6 }. */
export function eastern(at) {
  const parts = Object.fromEntries(FMT.formatToParts(new Date(at)).map((p) => [p.type, p.value]));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return { ymd: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) % 24, minute: Number(parts.minute), weekday };
}
const weekdayOf = (ymd) => new Date(`${ymd}T12:00:00Z`).getUTCDay();
const nextDay = (ymd) => new Date(Date.parse(`${ymd}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
export const isWorkingDate = (ymd) => { const d = weekdayOf(ymd); return d >= 1 && d <= 5; };

/** Working day and 8:00–18:00 in New York (when reminders and summaries may go out). */
export function inWorkingHours(at) {
  const e = eastern(at);
  return e.weekday >= 1 && e.weekday <= 5 && e.hour >= WORK_START && e.hour < WORK_END;
}

/** The New York date `n` working days after the date of `at` (Saturdays and Sundays don't count). */
export function addWorkingDays(at, n) {
  let ymd = eastern(at).ymd;
  let left = n;
  while (left > 0) { ymd = nextDay(ymd); if (isWorkingDate(ymd)) left--; }
  return ymd;
}

/** Is reminder number `sent + 1` due for an ask first emailed at `firstAt`? (Never after the second.) */
export function reminderDue(firstAt, sent, now) {
  if (sent >= REMINDER_DAYS.length) return false;
  if (!inWorkingHours(now)) return false;
  return eastern(now).ymd >= addWorkingDays(firstAt, REMINDER_DAYS[sent]);
}

/** Summary times people can pick: on the hour, inside working hours. */
export const SUMMARY_TIMES = Array.from({ length: WORK_END - WORK_START }, (_, i) => `${String(WORK_START + i).padStart(2, '0')}:00`);

/** Is a daily summary at `time` ('HH:MM') due now, given the New York date it last went out (or was skipped)? */
export function summaryDue(time, lastYmd, now) {
  if (!time || !SUMMARY_TIMES.includes(time) || !inWorkingHours(now)) return false;
  const e = eastern(now);
  if (lastYmd && lastYmd >= e.ymd) return false;
  return e.hour * 60 + e.minute >= Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

// ------------------------------------------------------------------ signed one-click links (List-Unsubscribe)

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(data)));
}
/** Only optional kinds can be switched off in one click; asks can't (the link opens Email settings instead). */
export const OPTIONAL = new Set(['summary']);

/** A token that turns `what` (an optional kind) off for `email`: <email b64url>.<what>.<HMAC-SHA256>. */
export async function signOff(key, email, what) {
  if (!key || !OPTIONAL.has(what)) throw new Error('not an optional kind');
  const e = b64url(new TextEncoder().encode(String(email).toLowerCase()));
  return `${e}.${what}.${await hmac(key, `off|${e}|${what}`)}`;
}
/** The email and kind a token turns off, or null when it is malformed, for another kind or wrongly signed. */
export async function verifyOff(key, token) {
  const m = /^([A-Za-z0-9_-]{4,400})\.([a-z_]{1,20})\.([A-Za-z0-9_-]{43})$/.exec(String(token || ''));
  if (!key || !m || !OPTIONAL.has(m[2])) return null;
  const want = await hmac(key, `off|${m[1]}|${m[2]}`);
  let diff = want.length ^ m[3].length;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ m[3].charCodeAt(i);
  if (diff) return null;
  let email;
  try { email = new TextDecoder().decode(Uint8Array.from(fromB64url(m[1]), (c) => c.charCodeAt(0))); } catch { return null; }
  return /^[^@\s]+@[^@\s]+$/.test(email) ? { email, what: m[2] } : null;
}
