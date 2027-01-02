// Notifications: the bell (Notifications page) and email, under the platform's email rule (handbook 06 "Emails to
// people: one rule for every portal", owner's decision 20 Dec 2026; the pure rules are in src/mailrules.js).
//   - Asked to act (review an asset, answer a request, make requested changes, renew or archive an asset whose rights
//     end): emailed right away, can't be switched off, at most two reminders (after 2 and 5 working days), then shown
//     as overdue in the app and the person who asked gets one bell note.
//   - Everything else (your asset is published, your request was answered): the bell only, plus a daily or weekly
//     roundup for those who choose one.
//   - Each person chooses in Email settings (handbook 06 "each person chooses"): asks right away or twice a day (9:00
//     and 14:00 Eastern, working days, one email); everything else off, daily or weekly roundup (hour, day, working days).
//   - Never an email about your own action; the same ask is never sent twice; reminders only on working days,
//     8:00–18:00 Eastern; roundups 8:00–18:00 on the person's days. Asks are never held by the "one email per item per person per hour" limit (handbook
//     06, PR #148): that limit is for mentions and updates, which the library doesn't email (updates are the bell).
//     Mentions in asset review comments are emailed by the feedback tool, not here.
// Email goes through Resend (overyondr-website-v1 docs/PLATFORM.md §6), only when EMAIL_ENABLED is "on" AND the
// RESEND_API_KEY secret is set; until then everything is still decided and logged (no backlog when it is turned on),
// and the bell shows it all. From MAIL_FROM ("Yondr Asset Library" <assets@overyondrdev.com>), one message per person,
// Reply-To the person who acted. Staging twin (STAGING = "1"): nothing is sent; every email goes to the Outbox.
// Sending never blocks or fails the action that caused it: it runs in ctx.waitUntil and errors are only logged.
import { ASK_MODES, effectivePrefs, KINDS, isAsk, eastern, inWorkingHours, nextAskSlot, reminderDue, ROUNDUP_HOURS, roundupDue, signOff, UPDATE_MODES, verifyOff, WEEKDAYS, WORK_END, WORK_START } from './mailrules.js';
import { captureEmails, isStaging } from './staging.js';
import { audit, clock, nowIso, parseJson, quietly, retry, trimSlashes } from './util.js';

export const RESEND_API = 'https://api.resend.com/emails/batch';
export const emailEnabled = (env) => env.EMAIL_ENABLED === 'on' && !!env.RESEND_API_KEY;
const DEFAULT_URL = 'https://assets.overyondrdev.com';
export const appUrl = (env, path = '/') => `${trimSlashes(env.APP_URL || DEFAULT_URL)}${path}`;
export const SETTINGS_PATH = '/me#email'; // the profile's Email settings (/email-settings still opens them)

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
function allowed(env, email) {
  const domains = String(env.ALLOWED_EMAIL_DOMAINS || 'overyondr.com').split(',').map((d) => d.trim().toLowerCase());
  return EMAIL.test(email) && domains.includes(email.split('@')[1]);
}

/** A readable name from an email address ("cora.contrib@…" → "Cora Contrib"). */
export function nameFromEmail(email) {
  return String(email || '').split('@')[0].split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || 'Someone';
}
export const displayName = (user) => (user && user.name) || nameFromEmail(user && user.email);

/** Brand admins and owners (D1 roles + the OWNER_EMAILS secret). */
export async function brandAdmins(env) {
  // Addresses notifications after a change is saved: retried, and the owners alone if D1 still fails.
  const rows = await quietly('brand admins', async () => (await retry(() => env.DB.prepare("SELECT email FROM roles WHERE role IN ('admin', 'owner')").all(), { label: 'brand admins' }))
    .results.map((r) => r.email), []);
  const owners = String(env.OWNER_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  return [...new Set([...rows, ...owners])];
}

// ------------------------------------------------------------------ asks: still standing?

const itemId = (ref) => String(ref || '').split(':')[1] || '';

/** Does the ask still stand (nobody has acted yet)? */
export async function askOpen(env, ask) {
  if (ask.closed_at) return false;
  if (ask.kind === 'request_new') {
    const r = await env.DB.prepare('SELECT status, response FROM requests WHERE id = ?').bind(Number(itemId(ask.ref))).first();
    return !!r && r.status === 'open' && !r.response;
  }
  const a = await env.DB.prepare('SELECT status, rights_expires FROM assets WHERE id = ?').bind(itemId(ask.ref)).first();
  if (!a) return false;
  if (ask.kind === 'submitted') return a.status === 'review';
  if (ask.kind === 'returned') return a.status === 'draft';
  if (ask.kind === 'expiring') return a.status === 'published' && a.rights_expires === ask.round && ask.round >= nowIso().slice(0, 10);
  return false;
}
const closeAsk = (env, id) => env.DB.prepare('UPDATE email_asks SET closed_at = ? WHERE id = ? AND closed_at IS NULL').bind(nowIso(), id).run();
/** Someone acted on the item: its open asks of `kind` are done (no reminders, not overdue). */
export async function closeAsks(env, kind, ref) {
  await env.DB.prepare('UPDATE email_asks SET closed_at = ? WHERE kind = ? AND ref = ? AND closed_at IS NULL').bind(nowIso(), kind, ref).run();
}

/** When an ask (or its reminder) for `email` goes out: now, or the next slot for "twice a day". */
async function askDue(env, email, ts) {
  const prefs = effectivePrefs(await prefsRow(env, email));
  return prefs.asks === 'twice' ? new Date(nextAskSlot(Date.parse(ts))).toISOString() : ts;
}
const prefsRow = (env, email) => env.DB.prepare('SELECT * FROM email_prefs WHERE email = ?').bind(email).first();

/** Rows of `sql` (with `?IN` standing for the refs) for many refs, in chunks (D1 binds at most 100 values a query). */
async function forRefs(env, sql, before, refs) {
  const out = [];
  for (let i = 0; i < refs.length; i += 50) {
    const part = refs.slice(i, i + 50);
    out.push(...(await env.DB.prepare(sql.replace('?IN', part.map(() => '?').join(','))).bind(...before, ...part).all()).results);
  }
  return out;
}

/**
 * Record the asks `n` makes of person `p` (one per item) and when each may be emailed. Skipped: the same ask again
 * (never sent twice) and items with an ask that still stands. A few queries per person, however many items.
 */
async function createAsks(env, n, p, items, ts) {
  const refs = items.map((it) => it.ref);
  const standing = new Set();
  for (const o of await forRefs(env, 'SELECT * FROM email_asks WHERE kind = ? AND recipient = ? AND closed_at IS NULL AND ref IN (?IN)', [n.kind, p], refs)) {
    if (await askOpen(env, o)) standing.add(o.ref); else await closeAsk(env, o.id);
  }
  const fresh = items.filter((it) => !standing.has(it.ref));
  if (!fresh.length) return [];
  const asker = n.asker === undefined ? n.actor : n.asker;
  const res = await env.DB.batch(fresh.map((it) => env.DB.prepare('INSERT OR IGNORE INTO email_asks (kind, ref, round, recipient, asker, label, path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(n.kind, it.ref, it.round || n.round || ts, p, asker || null, String(it.label || '').slice(0, 300), it.path || '/', ts)));
  const made = fresh.map((it, i) => ({ it, id: res[i] && res[i].results && res[i].results[0] ? res[i].results[0].id : null })).filter((x) => x.id);
  if (!made.length) return [];
  // Asks go right away (handbook 06, PR #148): never held by the hourly limit, which is for mentions and updates. A
  // person who chose "twice a day" gets them together at the next 9:00 or 14:00 Eastern working-day slot.
  const due = await askDue(env, p, ts);
  return made.map(({ it, id }) => ({ it, id, due }));
}

// ------------------------------------------------------------------ notify: the bell, and asks → email

/**
 * Never throws: it follows a change that is already saved, so a failure is logged and the change stands. With a ctx it
 * runs after the response (ctx.waitUntil: a bulk action of many assets never waits for its asks) and returns [].
 */
export async function notify(env, ctx, to, n) {
  const run = () => quietly('notify', () => notifyUnsafe(env, to, n), []);
  if (ctx && ctx.waitUntil) { ctx.waitUntil(run()); return []; }
  return run();
}
/**
 * Tell people. `n` = { kind (src/mailrules.js KINDS), actor (email or null), title, text, path (the bell entry),
 * items: [{ ref, label, path, note?, quote?, date? }], round?, asker? }. Everyone gets a bell entry; for an ask each
 * item is also an ask (emailed now or as soon as the limits allow). Returns the recipients (without the actor).
 */
async function notifyUnsafe(env, to, n) {
  const people = [...new Set(to.map((e) => String(e || '').trim().toLowerCase()))].filter((e) => e && e !== n.actor && allowed(env, e));
  if (!people.length) return [];
  const ts = nowIso();
  const items = n.items || [];
  const ref = items.length === 1 ? items[0].ref : null;
  const ask = isAsk(n.kind);
  const queued = [];
  const told = [];
  for (const p of people) {
    if (ask) {
      const made = await createAsks(env, n, p, items, ts);
      if (!made.length) continue; // the same ask again: no second bell entry either
      const by = n.actor ? displayName({ email: n.actor, name: n.actorName }) : null;
      for (const { it, id, due } of made) {
        const payload = { ask: id, label: it.label, path: it.path, note: it.note || null, quote: it.quote || null, date: it.date || null, by };
        queued.push(env.DB.prepare('INSERT INTO email_queue (recipient, kind, ref, actor, reminder, payload, due_at, created_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)')
          .bind(p, n.kind, it.ref, n.actor || null, JSON.stringify(payload), due, ts));
      }
    }
    told.push(p);
  }
  if (!told.length) return [];
  await env.DB.batch(told.map((p) => env.DB.prepare('INSERT INTO notifications (recipient, kind, ref, actor, title, text, path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(p, n.kind, ref, n.actor || null, String(n.title).slice(0, 300), String(n.text || '').slice(0, 1000), n.path || '/', ts)));
  if (queued.length) {
    await env.DB.batch(queued);
    await flushEmails(env, { recipients: told }).catch((e) => console.error('notify', n.kind, e && e.message));
  }
  return told;
}

// ------------------------------------------------------------------ sending what is due

/**
 * Send every queued email that is due (optionally only to `recipients`): one email per person and kind, listing its
 * items. Asks that were acted on meanwhile are dropped. Every item is logged in notify_log (the hourly limit).
 */
export async function flushEmails(env, { recipients = null } = {}) {
  const now = nowIso();
  let rows = (await env.DB.prepare('SELECT * FROM email_queue WHERE sent_at IS NULL AND due_at <= ? ORDER BY id LIMIT 500').bind(now).all()).results;
  if (recipients) rows = rows.filter((r) => recipients.includes(r.recipient));
  if (!rows.length) return 0;
  const groups = new Map();
  const twice = new Map(); // "twice a day": everything due for the person goes in one email
  for (const r of rows) {
    if (!twice.has(r.recipient)) twice.set(r.recipient, effectivePrefs(await prefsRow(env, r.recipient)).asks === 'twice');
    const k = twice.get(r.recipient) ? `${r.recipient}|all` : `${r.recipient}|${r.kind}|${r.reminder ? 'r' : 'a'}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const messages = [];
  const asks = new Map();
  for (const list of groups.values()) {
    // Claim the rows first, so two requests flushing at once never send the same email twice.
    const res = await env.DB.batch(list.map((r) => env.DB.prepare('UPDATE email_queue SET sent_at = ? WHERE id = ? AND sent_at IS NULL RETURNING id').bind(now, r.id)));
    const mine = list.filter((_, i) => res[i] && res[i].results && res[i].results.length);
    const live = [];
    for (const r of mine) {
      const p = JSON.parse(r.payload || '{}');
      if (!asks.has(p.ask)) {
        const a = await env.DB.prepare('SELECT * FROM email_asks WHERE id = ?').bind(p.ask || 0).first();
        asks.set(p.ask, !!a && (await askOpen(env, a)));
      }
      if (asks.get(p.ask)) live.push({ ...r, p });
    }
    if (!live.length) continue;
    await env.DB.batch(live.map((r) => env.DB.prepare('INSERT INTO notify_log (kind, recipient, ref, actor, at) VALUES (?, ?, ?, ?, ?)').bind(r.kind, r.recipient, r.ref, r.actor || null, now)));
    const mixed = new Set(live.map((r) => `${r.kind}|${r.reminder ? 'r' : 'a'}`)).size > 1;
    messages.push(mixed ? await composeDigest(env, live) : await composeAsk(env, live, { twice: twice.get(live[0].recipient) }));
  }
  await sendMessages(env, messages);
  return messages.length;
}

const quoteTitle = (t) => `“${String(t || 'Untitled').slice(0, 120)}”`;
const names = (list) => [...new Set(list.map((r) => r.p.by).filter(Boolean))];
const joinNames = (ns) => (ns.length <= 2 ? ns.join(' and ') : `${ns.slice(0, 2).join(', ')} and ${ns.length - 2} more`);

/** One email for a person's due items of one kind (an ask, or a reminder of it). */
async function composeAsk(env, list, { twice = false } = {}) {
  const kind = list[0].kind;
  const reminder = list[0].reminder > 0;
  const one = list.length === 1 ? list[0].p : null;
  const by = joinNames(names(list)) || 'A colleague';
  const n = { kind, to: list[0].recipient, actionNeeded: true, items: one ? [] : list.slice(0, 30).map((r) => ({ label: r.p.label, path: r.p.path, note: r.p.note || (r.p.date ? `rights end ${r.p.date}` : null) })) };
  const actors = [...new Set(list.map((r) => r.actor).filter(Boolean))];
  n.replyTo = actors.length === 1 ? actors[0] : null;
  if (kind === 'submitted') {
    Object.assign(n, one
      ? { subject: `Review: ${one.label}`, title: `${quoteTitle(one.label)} is waiting for your review`, text: `${by} submitted ${quoteTitle(one.label)} for review. Check the details and rights, then approve it or return it with a note.`, path: one.path, cta: 'Review it' }
      : { subject: `Review: ${list.length} assets from ${by}`, title: `${list.length} assets are waiting for your review`, text: `${by} submitted ${list.length} assets for review. Check the details and rights, then approve or return each one.`, path: '/manage?status=review', cta: 'Review & manage' });
    n.why = `You're getting this because ${by} submitted ${one ? 'it' : 'them'} for review and you are a Brand admin or owner of the Yondr Asset Library.`;
  } else if (kind === 'request_new') {
    Object.assign(n, one
      ? { subject: `Answer request: ${one.label}`, title: `${by} is looking for an asset`, text: `${by} couldn't find ${quoteTitle(one.label)} in the library${one.date ? ` and needs it by ${one.date}` : ''}. Reply, link an asset or decline it.${one.quote ? ' Details:' : ''}`, quote: one.quote, path: '/requests?all=1', cta: 'Answer the request' }
      : { subject: `Answer requests: ${list.length} asset requests`, title: `${list.length} asset requests are waiting for an answer`, text: `${by} couldn't find what they need in the library. Reply, link an asset or decline each request.`, path: '/requests?all=1', cta: 'Answer the requests' });
    n.why = `You're getting this because ${by} asked the brand team for an asset and you are a Brand admin or owner of the Yondr Asset Library.`;
  } else if (kind === 'returned') {
    Object.assign(n, one
      ? { subject: `Changes requested: ${one.label}`, title: `${quoteTitle(one.label)} needs changes`, text: `${by} returned ${quoteTitle(one.label)} to draft${one.quote ? ' with this note:' : '.'} Make the changes, then submit it for review again.`, quote: one.quote, path: one.path, cta: 'Open the asset' }
      : { subject: `Changes requested: ${list.length} of your assets`, title: `${list.length} of your assets need changes`, text: `${by} returned ${list.length} of your assets to draft. Make the changes, then submit them for review again.`, quote: list.map((r) => r.p.quote).find(Boolean) || null, path: '/manage?status=draft', cta: 'See your drafts' });
    n.why = `You're getting this because ${by} returned your upload${one ? '' : 's'} to draft in the Yondr Asset Library.`;
  } else if (kind === 'expiring') {
    Object.assign(n, one
      ? { subject: `Renew or archive by ${one.date}: ${one.label}`, title: `The rights for ${quoteTitle(one.label)} end on ${one.date}`, path: one.path, cta: 'Open the asset' }
      : { subject: `Renew or archive: rights end soon for ${list.length} assets`, title: `The rights for ${list.length} assets end soon`, path: '/manage?status=published', cta: 'Review & manage' });
    n.text = `When the rights end, the asset disappears for everyone but Brand admins. Renew the rights and update the expiry date, or archive or replace the asset${one ? '' : 's'} before then.`;
    n.why = "You're getting this because you uploaded these assets or are a Brand admin or owner of the Yondr Asset Library.";
  }
  if (reminder) {
    const k = Math.max(...list.map((r) => r.reminder));
    n.subject = `Reminder: ${n.subject}`;
    n.title = `Still waiting: ${n.title.replace(/^./, (c) => c.toLowerCase())}`;
    n.why += ` This is reminder ${k} of 2; after that it shows as overdue in the app.`;
  }
  if (twice) n.why += ' You chose to get these twice a day (9:00 and 14:00 Eastern) in Email settings.';
  n.idem = `q-${list.map((r) => r.id).join('-')}`;
  return message(env, n, { optional: null });
}

/** "Twice a day": one email with everything waiting for the person, of any kind. */
async function composeDigest(env, list) {
  const n = {
    kind: 'asks_digest', to: list[0].recipient, actionNeeded: true,
    subject: `Asset Library: ${list.length} things waiting for you`, title: `${list.length} things are waiting for you`,
    text: 'Since the last email, you were asked to act on these. Each one is also under Waiting for you in Notifications.',
    items: list.slice(0, 30).map((r) => ({ label: `${r.reminder ? 'Reminder · ' : ''}${KINDS[r.kind].label}: ${r.p.label}`, note: r.p.date ? `rights end ${r.p.date}` : r.p.by ? `from ${r.p.by}` : null })),
    path: '/notifications', cta: 'Open Notifications',
    why: "You're getting this because you chose to get emails that ask you to act twice a day (9:00 and 14:00 Eastern) in the Asset Library's Email settings.",
    idem: `q-${list.map((r) => r.id).join('-')}`,
  };
  return message(env, n, { optional: null });
}

/** A ready-to-send message: HTML + text, the headers every email carries (List-Unsubscribe and, for optional kinds,
 * the one-click List-Unsubscribe-Post). */
async function message(env, n, { optional }) {
  const settings = appUrl(env, SETTINGS_PATH);
  const headers = {};
  const key = optional ? await linkKey(env) : null;
  if (key) {
    const t = await signOff(key, n.to, optional);
    headers['List-Unsubscribe'] = `<${appUrl(env, `/email/unsubscribe?t=${t}`)}>`;
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  } else {
    headers['List-Unsubscribe'] = `<${settings}>`; // asks can't be switched off: it opens Email settings (so does any link without a key)
  }
  const { html, text } = renderEmail(env, n);
  return { to: n.to, kind: n.kind, subject: String(n.subject || n.title).slice(0, 200), html, text, replyTo: n.replyTo && allowed(env, n.replyTo) ? n.replyTo : null, headers, idem: n.idem };
}

async function sendMessages(env, messages) {
  if (!messages.length) return;
  if (isStaging(env)) {
    for (const kind of new Set(messages.map((m) => m.kind))) {
      await captureEmails(env, kind, messages.filter((m) => m.kind === kind).map((m) => ({ to: m.to, reply_to: m.replyTo, subject: m.subject, html: m.html, text: m.text })));
    }
    return;
  }
  if (!emailEnabled(env)) return; // decided and logged; nothing is sent until the key is set (no backlog later)
  const fromName = String(env.MAIL_FROM_NAME || 'Yondr Asset Library').replace(/["<>]/g, '');
  const from = `${fromName} <${env.MAIL_FROM || 'assets@overyondrdev.com'}>`;
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    const batch = chunk.map((m) => ({
      from, to: [m.to], ...(m.replyTo ? { reply_to: [m.replyTo] } : {}), subject: m.subject, html: m.html, text: m.text, headers: m.headers,
      tags: [{ name: 'kind', value: m.kind.replace(/[^\w-]/g, '_') }],
    }));
    const res = await fetch(RESEND_API, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json',
        // Resend ignores a repeat with the same key (e.g. a retried Worker), so nobody gets the email twice.
        'idempotency-key': `assets-${await shortHash(chunk.map((m) => m.idem || `${m.kind}-${m.to}`).join('|'))}`,
      },
      body: JSON.stringify(batch),
    });
    if (!res.ok) console.error('resend', res.status, (await res.text()).slice(0, 500));
  }
}
async function shortHash(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The email (HTML with inline styles, as email needs, plus plain text): one button, why it was sent, Email settings. */
export function renderEmail(env, n) {
  const url = appUrl(env, n.path || '/');
  const settings = appUrl(env, SETTINGS_PATH);
  const cta = n.cta || (n.actionNeeded ? 'Open the Asset Library' : 'View it');
  const items = (n.items || []).slice(0, 30);
  const html = `<!doctype html><html><body style="margin:0;background:#FAFBF7;font-family:'Inter Tight',Arial,sans-serif;color:#1E1E1E">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAFBF7;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #E7ECDF;border-radius:16px;overflow:hidden">
<tr><td style="background:#1C300B;padding:18px 28px;color:#F4F9D1;font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:600">Yondr · Asset Library</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 16px;font-family:Fraunces,Georgia,serif;font-weight:500;font-size:24px;line-height:1.25;color:#1C300B">${esc(n.title)}</h1>
<p style="margin:0 0 20px;font-size:16px;line-height:1.5">${esc(n.text)}</p>
${n.quote ? `<blockquote style="margin:0 0 20px;padding:12px 16px;background:#F4F9D1;border-left:3px solid #9DAE7E;border-radius:8px;font-size:15px;line-height:1.5;white-space:pre-wrap">${esc(String(n.quote).slice(0, 1500))}</blockquote>` : ''}
${items.length ? `<ul style="margin:0 0 24px;padding-left:20px;font-size:15px;line-height:1.6">${items.map((it) => `<li>${esc(it.label)}${it.note ? ` <span style="color:#4F6B35">· ${esc(it.note)}</span>` : ''}</li>`).join('')}</ul>` : ''}
<a href="${esc(url)}" style="display:inline-block;background:${n.actionNeeded ? '#DAFF6B' : '#1C300B'};color:${n.actionNeeded ? '#1C300B' : '#F4F9D1'};text-decoration:none;font-weight:700;font-size:15px;padding:13px 22px;border-radius:999px">${esc(cta)}</a>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #E7ECDF;font-size:12px;line-height:1.5;color:#4F6B35">${esc(n.why || 'You get this because of your role in the Yondr Asset Library.')}<br><a href="${esc(settings)}" style="color:#1C300B">Email settings</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [n.title, '', n.text, ...(n.quote ? ['', String(n.quote)] : []), ...(items.length ? ['', ...items.map((it) => `- ${it.label}${it.note ? ` (${it.note})` : ''}`)] : []), '', `${cta}: ${url}`, '', n.why || '', `Email settings: ${settings}`].join('\n');
  return { html, text };
}

// ------------------------------------------------------------------ reminders and overdue

/** Asks nobody has acted on: reminder 1 after 2 working days, reminder 2 after 5 (working hours only); with the second
 * the ask is overdue (the app shows it) and the person who asked gets one bell note. */
export async function sendReminders(env) {
  const now = clock.now();
  if (!inWorkingHours(now)) return { reminders: 0, overdue: 0 };
  const asks = (await env.DB.prepare('SELECT * FROM email_asks WHERE closed_at IS NULL AND reminders < 2 ORDER BY id LIMIT 500').all()).results;
  let reminders = 0; let overdue = 0;
  const ts = nowIso();
  for (const a of asks) {
    if (!reminderDue(a.created_at, a.reminders, now)) continue;
    // Never two reminders on the same day (e.g. after email was off for a while).
    if (a.last_reminder_at && eastern(a.last_reminder_at).ymd >= eastern(now).ymd) continue;
    if (!(await askOpen(env, a))) { await closeAsk(env, a.id); continue; }
    const k = a.reminders + 1;
    const asset = a.kind === 'expiring' ? a.round : null;
    const payload = { ask: a.id, label: a.label, path: a.path, date: asset, by: a.asker ? nameFromEmail(a.asker) : null };
    const isOverdue = k >= 2;
    const r = await env.DB.prepare('UPDATE email_asks SET reminders = ?, last_reminder_at = ?, overdue_at = COALESCE(overdue_at, ?) WHERE id = ? AND reminders = ?')
      .bind(k, ts, isOverdue ? ts : null, a.id, a.reminders).run();
    if (!(r.meta && r.meta.changes)) continue; // another request did it
    await env.DB.prepare('INSERT INTO email_queue (recipient, kind, ref, actor, reminder, payload, due_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(a.recipient, a.kind, a.ref, a.asker || null, k, JSON.stringify(payload), await askDue(env, a.recipient, ts), ts).run();
    reminders++;
    if (isOverdue && a.asker && allowed(env, a.asker)) {
      const ref = `${a.kind}:${a.ref}:${a.round}`;
      const seen = await env.DB.prepare("SELECT 1 FROM notifications WHERE recipient = ? AND kind = 'overdue' AND ref = ? LIMIT 1").bind(a.asker, ref).first();
      if (!seen) {
        overdue++;
        await env.DB.prepare("INSERT INTO notifications (recipient, kind, ref, actor, title, text, path, created_at) VALUES (?, 'overdue', ?, NULL, ?, ?, ?, ?)")
          .bind(a.asker, ref, `Still waiting: ${a.label}`.slice(0, 300), `Nobody has acted on ${quoteTitle(a.label)} (${KINDS[a.kind].label.toLowerCase()}) after two reminders. It shows as overdue in the app.`, a.path, ts).run();
      }
    }
  }
  await flushEmails(env);
  return { reminders, overdue };
}

// ------------------------------------------------------------------ the bell (Notifications page)

/** The person's notifications (newest first), what is still asked of them, and the unread count. */
export async function bell(env, user) {
  const rows = (await env.DB.prepare('SELECT id, kind, title, text, path, actor, created_at, read_at FROM notifications WHERE recipient = ? ORDER BY id DESC LIMIT 100').bind(user.email).all()).results;
  const unread = await unreadCount(env, user);
  const open = (await env.DB.prepare('SELECT * FROM email_asks WHERE recipient = ? AND closed_at IS NULL ORDER BY created_at LIMIT 200').bind(user.email).all()).results;
  const waiting = [];
  for (const a of open) {
    if (!(await askOpen(env, a))) { await closeAsk(env, a.id); continue; }
    waiting.push({ id: a.id, kind: a.kind, what: KINDS[a.kind].label, label: a.label, path: a.path, since: a.created_at, reminders: a.reminders, overdue: !!a.overdue_at, date: a.kind === 'expiring' ? a.round : null });
  }
  return {
    unread, waiting,
    items: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, text: r.text, path: r.path, by: r.actor ? nameFromEmail(r.actor) : null, at: r.created_at, read: !!r.read_at, ask: isAsk(r.kind) })),
  };
}
export async function unreadCount(env, user) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE recipient = ? AND read_at IS NULL').bind(user.email).first();
  return (r && r.n) || 0;
}
/** Mark the person's notifications read: { ids: [..] } or { all: true }. */
export async function markRead(env, user, b) {
  const ts = nowIso();
  if (b && b.all === true) await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE recipient = ? AND read_at IS NULL').bind(ts, user.email).run();
  else {
    const ids = (Array.isArray(b && b.ids) ? b.ids : []).map(Number).filter(Number.isInteger).slice(0, 200);
    if (ids.length) await env.DB.prepare(`UPDATE notifications SET read_at = ? WHERE recipient = ? AND read_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`).bind(ts, user.email, ...ids).run();
  }
  return { ok: true, unread: await unreadCount(env, user) };
}

// ------------------------------------------------------------------ Email settings (each person chooses) and roundups

const ASK_REASON = 'Never off: emails that ask you to act (review an asset, answer a request, make requested changes, renew or archive an asset whose rights end) keep work moving.';
const dayName = (d) => (WEEKDAYS.find(([n]) => n === d) || [0, 'Monday'])[1];

/** The person's choices (defaults for anyone who never changed them) and when their roundup last went out. */
export async function getPrefs(env, email) {
  const r = await prefsRow(env, email);
  return { ...effectivePrefs(r), summary_last: (r && r.summary_last) || null };
}
/** GET /api/email-settings: the platform's Email settings panel (Asked to act, Mentioned, Everything else). */
export async function emailSettings(env, user) {
  const p = await getPrefs(env, user.email);
  const feedback = isStaging(env) ? 'https://staging-feedback.overyondrdev.com' : 'https://feedback.overyondrdev.com';
  return {
    asks: { mode: p.asks, locked_on: true, reason: ASK_REASON,
      options: [['now', 'Email right away'], ['twice', 'Email twice a day (9:00 and 14:00 Eastern, working days)']] },
    mentions: { managed_by: 'feedback', url: `${feedback}/email`,
      note: 'Mentions in asset review comments are emailed by the asset review (the Yondr feedback tool), with its own Email settings.' },
    updates: { mode: p.updates, hour: p.hour, day: p.day, working_days: p.working_days,
      options: [['off', 'Off (Notifications only)'], ['daily', 'Daily roundup'], ['weekly', 'Weekly roundup']],
      hours: ROUNDUP_HOURS, days: WEEKDAYS,
      note: 'Published uploads and answered requests. A roundup is one email listing what you haven\'t seen in Notifications; nothing new, no email.' },
    zone: 'America/New_York',
    sending: isStaging(env) ? 'staging' : emailEnabled(env) ? 'on' : 'off',
    // The older shape, for pages opened before the choices (Dec 2026).
    summary: { time: p.updates === 'daily' ? p.hour : null, options: ROUNDUP_HOURS },
  };
}
/**
 * PATCH /api/email-settings { asks?, updates?, hour?, day?, working_days? } (any of them). The older
 * { summary_time: 'HH:00' | null } still works: a daily roundup at that hour, or Off.
 */
export async function setEmailSettings(env, user, b) {
  const cur = await getPrefs(env, user.email);
  const next = { asks: cur.asks, updates: cur.updates, hour: cur.hour, day: cur.day, working_days: cur.working_days };
  const body = b && typeof b === 'object' ? b : {};
  if ('summary_time' in body) {
    if (body.summary_time === null) next.updates = 'off';
    else if (ROUNDUP_HOURS.includes(body.summary_time)) { next.updates = 'daily'; next.hour = body.summary_time; }
    else return { error: `Daily roundup: off, or one of ${ROUNDUP_HOURS.join(', ')}.` };
  }
  if ('asks' in body) { if (!ASK_MODES.includes(body.asks)) return { error: 'Asked to act: "now" or "twice" (it can\'t be turned off).' }; next.asks = body.asks; }
  if ('updates' in body) { if (!UPDATE_MODES.includes(body.updates)) return { error: 'Everything else: off, daily or weekly.' }; next.updates = body.updates; }
  if ('hour' in body) { if (!ROUNDUP_HOURS.includes(body.hour)) return { error: `Roundup time: one of ${ROUNDUP_HOURS.join(', ')} (Eastern).` }; next.hour = body.hour; }
  if ('day' in body) { const d = Number(body.day); if (!Number.isInteger(d) || d < 0 || d > 6) return { error: 'Roundup day: 0 (Sunday) to 6 (Saturday).' }; next.day = d; }
  if ('working_days' in body) { if (typeof body.working_days !== 'boolean') return { error: 'Only on working days: true or false.' }; next.working_days = body.working_days; }
  await env.DB.prepare(`INSERT INTO email_prefs (email, asks_mode, updates_mode, roundup_hour, roundup_day, working_days, summary_time, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
    ON CONFLICT(email) DO UPDATE SET asks_mode = excluded.asks_mode, updates_mode = excluded.updates_mode, roundup_hour = excluded.roundup_hour,
      roundup_day = excluded.roundup_day, working_days = excluded.working_days, summary_time = NULL, updated_at = excluded.updated_at`)
    .bind(user.email, next.asks, next.updates, next.hour, next.day, next.working_days ? 1 : 0, nowIso()).run();
  await audit(env.DB, user.email, 'email.settings', user.email, next);
  return emailSettings(env, user);
}

/**
 * The key that signs one-click links, derived from an existing secret (no new one): RESEND_API_KEY, which every real
 * email needs anyway. Null without it (staging, or email off): then the roundup's List-Unsubscribe opens Email settings
 * instead. Rotating the Resend key retires the old links (they then answer "not valid"; Email settings still works).
 */
export async function linkKey(env) {
  if (!env.RESEND_API_KEY) return null;
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`yondr-asset-library/email-link/v1|${env.RESEND_API_KEY}`));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
/** POST /email/unsubscribe?t=… (List-Unsubscribe-Post, RFC 8058): sets that optional kind to Off for that person. */
export async function oneClickOff(env, token) {
  const v = await verifyOff(await linkKey(env), token);
  if (!v) return null;
  if (v.what === 'summary') { // the Everything else roundup
    await env.DB.prepare("INSERT INTO email_prefs (email, updates_mode, summary_time, updated_at) VALUES (?, 'off', NULL, ?) ON CONFLICT(email) DO UPDATE SET updates_mode = 'off', summary_time = NULL, updated_at = excluded.updated_at").bind(v.email, nowIso()).run();
    await audit(env.DB, v.email, 'email.unsubscribe', v.email, { what: v.what, via: 'one-click' });
  }
  return v;
}

/** Roundups that are due (daily or weekly, each person's time): what they haven't seen in Notifications (not asks). */
export async function sendSummaries(env) {
  const now = clock.now();
  const e = eastern(now);
  if (e.hour < WORK_START || e.hour >= WORK_END) return { sent: 0 };
  const rows = (await env.DB.prepare("SELECT * FROM email_prefs WHERE updates_mode IN ('daily', 'weekly') OR (updates_mode IS NULL AND summary_time IS NOT NULL) LIMIT 1000").all()).results;
  const info = Object.keys(KINDS).filter((k) => !isAsk(k));
  const messages = [];
  for (const row of rows) {
    const p = effectivePrefs(row);
    if (!roundupDue(p, row.summary_last, now)) continue;
    const r = await env.DB.prepare('UPDATE email_prefs SET summary_last = ? WHERE email = ? AND (summary_last IS NULL OR summary_last < ?)').bind(e.ymd, row.email, e.ymd).run();
    if (!(r.meta && r.meta.changes)) continue;
    if (!allowed(env, row.email)) continue;
    const items = (await env.DB.prepare(`SELECT id, title, path FROM notifications WHERE recipient = ? AND read_at IS NULL AND summarized_at IS NULL AND kind IN (${info.map(() => '?').join(',')}) ORDER BY id LIMIT 50`).bind(row.email, ...info).all()).results;
    if (!items.length) continue; // empty roundups are never sent
    const ts = nowIso();
    await env.DB.batch([
      env.DB.prepare(`UPDATE notifications SET summarized_at = ? WHERE id IN (${items.map(() => '?').join(',')})`).bind(ts, ...items.map((i) => i.id)),
      env.DB.prepare("INSERT INTO notify_log (kind, recipient, ref, actor, at) VALUES ('summary', ?, ?, NULL, ?)").bind(row.email, `summary:${e.ymd}`, ts),
    ]);
    const when = p.updates === 'weekly' ? `a weekly roundup on ${dayName(p.day)}s at ${p.hour}` : `a daily roundup at ${p.hour}${p.working_days ? ' on working days' : ''}`;
    messages.push(await message(env, {
      kind: 'summary', to: row.email, subject: `Asset Library: ${items.length} update${items.length === 1 ? '' : 's'} for you`,
      title: p.updates === 'weekly' ? 'Your weekly roundup' : 'Your daily roundup',
      text: `What happened in the Yondr Asset Library that you haven't seen in Notifications yet:`, items: items.map((i) => ({ label: i.title })),
      path: '/notifications', cta: 'Open Notifications', idem: `summary-${row.email}-${e.ymd}`,
      why: `You're getting this because you chose ${when} (Eastern) in the Asset Library's Email settings.`,
    }, { optional: 'summary' }));
  }
  await sendMessages(env, messages);
  return { sent: messages.length };
}

// ------------------------------------------------------------------ the library's notifications

/** Never throws: it follows a change that is already saved, so a failure is logged and the change stands. */
export async function notifyTransitions(env, ctx, user, done) {
  return quietly('notifyTransitions', () => notifyTransitionsUnsafe(env, ctx, user, done), undefined);
}
const assetItem = (a, extra = {}) => ({ ref: `asset:${a.id}`, label: a.title || 'Untitled', path: `/a/${a.id}`, ...extra });
/**
 * After status changes: `done` = [{ asset, action, note }] (one call can be a bulk action). Submissions ask Brand
 * admins to review (an ask each); returns ask the uploader for changes (an ask); approvals are the bell only.
 */
async function notifyTransitionsUnsafe(env, ctx, user, done) {
  const by = displayName(user);
  // Whatever happened, earlier asks about these assets are answered: submitted (unless just submitted again), returned.
  for (const d of done) {
    if (d.action !== 'submit') await closeAsks(env, 'submitted', `asset:${d.asset.id}`);
    if (d.action !== 'return') await closeAsks(env, 'returned', `asset:${d.asset.id}`);
    if (d.action !== 'submit') await closeAsks(env, 'review_requested', `asset:${d.asset.id}`);
  }
  // Ready for review: the people asked to review it (the person who requested it first) get an ask each.
  for (const d of done.filter((x) => x.action === 'submit')) {
    const who = parseJson(d.asset.reviewers, []).filter((e) => typeof e === 'string' && e !== user.email);
    if (!who.length) continue;
    await notify(env, ctx, who, {
      kind: 'review_requested', actor: user.email, actorName: user.name,
      title: `${quoteTitle(d.asset.title)} is ready for your review`,
      text: `You asked for it. Have a look and leave your comments on the design; a Brand admin approves it after that.`,
      path: `/a/${d.asset.id}`, items: [assetItem(d.asset)],
    });
  }
  const submitted = done.filter((d) => d.action === 'submit');
  if (submitted.length) {
    const one = submitted.length === 1 ? submitted[0].asset : null;
    await notify(env, ctx, await brandAdmins(env), {
      kind: 'submitted', actor: user.email, actorName: user.name,
      title: one ? `${quoteTitle(one.title)} is waiting for review` : `${submitted.length} assets are waiting for review`,
      text: `${by} submitted ${one ? quoteTitle(one.title) : `${submitted.length} assets`} for review.`,
      path: one ? `/manage/asset/${one.id}` : '/manage?status=review',
      items: submitted.slice(0, 100).map((d) => assetItem(d.asset, { path: `/manage/asset/${d.asset.id}` })),
    });
  }
  for (const action of ['approve', 'return']) {
    const byUploader = new Map();
    for (const d of done.filter((x) => x.action === action)) {
      const k = d.asset.created_by;
      if (!byUploader.has(k)) byUploader.set(k, []);
      byUploader.get(k).push(d);
    }
    for (const [uploader, list] of byUploader) {
      const one = list.length === 1 ? list[0].asset : null;
      const note = list.map((d) => d.note).find(Boolean);
      if (action === 'approve') {
        await notify(env, ctx, [uploader], {
          kind: 'approved', actor: user.email,
          title: one ? `${quoteTitle(one.title)} is published` : `${list.length} of your assets are published`,
          text: `${by} approved ${one ? 'it' : 'them'}. Everyone at Yondr can find and download ${one ? 'it' : 'them'} now.`,
          path: one ? `/a/${one.id}` : '/manage?status=published',
        });
      } else {
        await notify(env, ctx, [uploader], {
          kind: 'returned', actor: user.email, actorName: user.name,
          title: one ? `${quoteTitle(one.title)} needs changes` : `${list.length} of your assets need changes`,
          text: `${by} returned ${one ? 'it' : 'them'} to draft${note ? `: ${note}` : '.'}`,
          path: one ? `/a/${one.id}` : '/manage?status=draft',
          items: list.slice(0, 100).map((d) => assetItem(d.asset, { quote: d.note || null })),
        });
      }
    }
  }
}

const REQ_LABEL = { open: 'Open', in_progress: 'In progress', done: 'Done', declined: 'Declined' };

/** Never throws: it follows a change that is already saved, so a failure is logged and the change stands. */
export async function notifyNewRequest(env, ctx, user, r) {
  return quietly('notifyNewRequest', () => notifyNewRequestUnsafe(env, ctx, user, r), undefined);
}
/** A new "Can't find it?" request → asks Brand admins and owners to answer it. */
async function notifyNewRequestUnsafe(env, ctx, user, r) {
  await notify(env, ctx, await brandAdmins(env), {
    kind: 'request_new', actor: user.email, actorName: user.name,
    title: `${displayName(user)} is looking for an asset`, text: `${quoteTitle(r.what)}${r.needed_by ? `, needed by ${r.needed_by}` : ''}.`,
    path: '/requests?all=1',
    items: [{ ref: `request:${r.id}`, label: r.what, path: '/requests?all=1', quote: r.details || null, date: r.needed_by || null }],
  });
}

/** Never throws: it follows a change that is already saved, so a failure is logged and the change stands. */
export async function notifyRequestAnswered(env, ctx, user, r) {
  return quietly('notifyRequestAnswered', () => notifyRequestAnsweredUnsafe(env, ctx, user, r), undefined);
}
/** A request answered (new reply) or closed → the requester's bell (and their roundup, if they chose one). */
async function notifyRequestAnsweredUnsafe(env, ctx, user, r) {
  await closeAsks(env, 'request_new', `request:${r.id}`); // answered: no reminders to the brand team
  const status = REQ_LABEL[r.status] || r.status;
  await notify(env, ctx, [r.email], {
    kind: 'request_answer', actor: user.email,
    title: `Your request ${quoteTitle(r.what)} is ${status.toLowerCase()}`,
    text: r.response ? `The brand team replied: ${String(r.response).slice(0, 500)}` : 'The brand team updated your request.',
    path: '/requests',
  });
}
