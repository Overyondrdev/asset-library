// Email notifications (Resend, the platform's email service: overyondr-website-v1 docs/PLATFORM.md §6).
//   - Sent only when EMAIL_ENABLED is "on" AND the RESEND_API_KEY secret is set; until then nothing is sent (the
//     library works as before; people see the same things in the app: Review & manage, Asset requests, My requests).
//   - From MAIL_FROM ("Yondr Asset Library" <assets@overyondrdev.com>), one message per person (nobody sees who else
//     was told); replies go to the person who acted.
//   - Staging twin (STAGING = "1"): nothing is sent; every email is kept in the staging Outbox (src/staging.js).
// Sending never blocks or fails the action that caused it: it runs in ctx.waitUntil and errors are only logged.
// There is no in-app inbox in the library; the counts in the menu (Review & manage, Asset requests) are the in-app side.
//
// Who is told (README "Notifications"):
//   submitted       asset submitted for review         → Brand admins and owners (at most one per submitter per 15 min)
//   request_new     new "Can't find it?" request        → Brand admins and owners
//   approved        asset published                     → its uploader
//   returned        asset returned to draft (+ note)    → its uploader
//   request_answer  request answered / closed           → the requester
//   expiring        rights expire within 14 days (daily) → the uploader, Brand admins and owners (once per asset and date)
import { captureEmails, isStaging } from './staging.js';
import { nowIso, quietly, retry, trimSlashes } from './util.js';

export const RESEND_API = 'https://api.resend.com/emails/batch';
export const emailEnabled = (env) => env.EMAIL_ENABLED === 'on' && !!env.RESEND_API_KEY;
const DEFAULT_URL = 'https://assets.overyondrdev.com';
export const appUrl = (env, path = '/') => `${trimSlashes(env.APP_URL || DEFAULT_URL)}${path}`;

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

/** Was `kind` sent to `recipient` about `ref` (since `sinceIso`, if given)? */
async function alreadySent(env, kind, recipient, ref, sinceIso) {
  const row = await env.DB.prepare(`SELECT 1 FROM notify_log WHERE kind = ? AND recipient = ? AND ref = ?${sinceIso ? ' AND at >= ?' : ''} LIMIT 1`)
    .bind(...[kind, recipient, ref, ...(sinceIso ? [sinceIso] : [])]).first();
  return !!row;
}

/** Never throws: it follows a change that is already saved, so a failure is logged and the change stands. */
export async function notify(env, ctx, to, n) {
  return quietly('notify', () => notifyUnsafe(env, ctx, to, n), []);
}
/**
 * Tell people about something. `n` = { kind, actor (email or null), subject, title, text, path, cta, actionNeeded,
 * items?: [{ label, path, note? }], quote?, why, once?: { ref, minutes? } }. With `once`, each person gets it at most
 * once per ref (within `minutes`, if given). Returns the recipients (after dropping the actor and unknown addresses).
 */
async function notifyUnsafe(env, ctx, to, n) {
  let people = [...new Set(to.map((e) => String(e || '').trim().toLowerCase()))].filter((e) => e && e !== n.actor && allowed(env, e));
  if (n.once) {
    const since = n.once.minutes ? new Date(Date.now() - n.once.minutes * 60000).toISOString() : null;
    const keep = [];
    for (const p of people) if (!(await alreadySent(env, n.kind, p, n.once.ref, since))) keep.push(p);
    people = keep;
  }
  if (!people.length) return [];
  // Logged whether or not email is on, so turning email on later doesn't send a backlog of old reminders.
  const ts = nowIso();
  await env.DB.batch(people.map((p) => env.DB.prepare('INSERT INTO notify_log (kind, recipient, ref, actor, at) VALUES (?, ?, ?, ?, ?)')
    .bind(n.kind, p, n.once ? n.once.ref : null, n.actor || null, ts)));
  if (!emailEnabled(env) && !isStaging(env)) return people;
  const work = sendEmails(env, people, n).catch((e) => console.error('notify', n.kind, e && e.message));
  if (ctx && ctx.waitUntil) ctx.waitUntil(work); else await work;
  return people;
}

async function sendEmails(env, people, n) {
  const { html, text } = renderEmail(env, n);
  const subject = String(n.subject || n.title).slice(0, 200);
  const replyTo = n.actor && allowed(env, n.actor) ? n.actor : undefined;
  if (isStaging(env)) return captureEmails(env, n.kind, people.map((to) => ({ to, reply_to: replyTo, subject, html, text })));
  const fromName = String(env.MAIL_FROM_NAME || 'Yondr Asset Library').replace(/["<>]/g, '');
  const from = `${fromName} <${env.MAIL_FROM || 'assets@overyondrdev.com'}>`;
  for (let i = 0; i < people.length; i += 100) {
    const batch = people.slice(i, i + 100).map((to) => ({
      from, to: [to], ...(replyTo ? { reply_to: [replyTo] } : {}), subject, html, text,
      tags: [{ name: 'kind', value: n.kind.replace(/[^\w-]/g, '_') }],
    }));
    const res = await fetch(RESEND_API, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json',
        // Resend ignores a repeat with the same key (e.g. a retried Worker), so nobody gets the email twice.
        'idempotency-key': `assets-${n.kind}-${(n.once && n.once.ref) || ''}-${Date.now()}-${i}`.slice(0, 256),
      },
      body: JSON.stringify(batch),
    });
    if (!res.ok) console.error('resend', res.status, (await res.text()).slice(0, 500));
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The email (HTML with inline styles, as email needs, plus plain text). */
export function renderEmail(env, n) {
  const url = appUrl(env, n.path || '/');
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
${items.length ? `<ul style="margin:0 0 24px;padding-left:20px;font-size:15px;line-height:1.6">${items.map((it) => `<li><a href="${esc(appUrl(env, it.path))}" style="color:#1C300B">${esc(it.label)}</a>${it.note ? ` <span style="color:#4F6B35">· ${esc(it.note)}</span>` : ''}</li>`).join('')}</ul>` : ''}
<a href="${esc(url)}" style="display:inline-block;background:${n.actionNeeded ? '#DAFF6B' : '#1C300B'};color:${n.actionNeeded ? '#1C300B' : '#F4F9D1'};text-decoration:none;font-weight:700;font-size:15px;padding:13px 22px;border-radius:999px">${esc(cta)}</a>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #E7ECDF;font-size:12px;color:#4F6B35">${esc(n.why || 'You get this because of your role in the Yondr Asset Library.')}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [n.title, '', n.text, ...(n.quote ? ['', String(n.quote)] : []), ...(items.length ? ['', ...items.map((it) => `- ${it.label}${it.note ? ` (${it.note})` : ''}: ${appUrl(env, it.path)}`)] : []), '', `${cta}: ${url}`, '', n.why || ''].join('\n');
  return { html, text };
}

// ------------------------------------------------------------------ the library's notifications

const quoteTitle = (t) => `“${String(t || 'Untitled').slice(0, 120)}”`;
const WHY_ADMIN = 'You get this because you are a Brand admin or owner of the Yondr Asset Library.';
const WHY_UPLOADER = 'You get this because you uploaded this asset to the Yondr Asset Library.';

/** Never throws: it follows a change that is already saved, so a failure is logged and the change stands. */
export async function notifyTransitions(env, ctx, user, done) {
  return quietly('notifyTransitions', () => notifyTransitionsUnsafe(env, ctx, user, done), undefined);
}
/**
 * After status changes: `done` = [{ asset, action, note }] (one call can be a bulk action). Submissions go to Brand
 * admins (at most one email per submitter every 15 minutes); approvals and returns to each uploader, grouped.
 */
async function notifyTransitionsUnsafe(env, ctx, user, done) {
  const by = displayName(user);
  const submitted = done.filter((d) => d.action === 'submit');
  if (submitted.length) {
    const one = submitted.length === 1 ? submitted[0].asset : null;
    await notify(env, ctx, await brandAdmins(env), {
      kind: 'submitted', actor: user.email, actionNeeded: true, once: { ref: `by:${user.email}`, minutes: 15 },
      subject: one ? `For review: ${one.title}` : `For review: ${submitted.length} assets from ${by}`,
      title: one ? `${quoteTitle(one.title)} is waiting for review` : `${submitted.length} assets are waiting for review`,
      text: `${by} submitted ${one ? quoteTitle(one.title) : `${submitted.length} assets`} for review. Check the details and rights, then approve or return ${one ? 'it' : 'them'}. More may follow: Review & manage shows everything that is waiting.`,
      items: submitted.slice(0, 20).map((d) => ({ label: d.asset.title, path: `/a/${d.asset.id}` })),
      path: '/manage?status=review', cta: 'Review & manage', why: WHY_ADMIN,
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
          subject: one ? `Published: ${one.title}` : `Published: ${list.length} of your assets`,
          title: one ? `${quoteTitle(one.title)} is published` : `${list.length} of your assets are published`,
          text: `${by} approved ${one ? `${quoteTitle(one.title)}. Everyone at Yondr can find and download it now.` : `${list.length} of your assets. Everyone at Yondr can find and download them now.`}`,
          items: one ? [] : list.slice(0, 20).map((d) => ({ label: d.asset.title, path: `/a/${d.asset.id}` })),
          path: one ? `/a/${one.id}` : '/manage?status=published', cta: one ? 'Open the asset' : 'See your uploads', why: WHY_UPLOADER,
        });
      } else {
        await notify(env, ctx, [uploader], {
          kind: 'returned', actor: user.email, actionNeeded: true, quote: note || null,
          subject: one ? `Returned to draft: ${one.title}` : `Returned to draft: ${list.length} of your assets`,
          title: one ? `${quoteTitle(one.title)} needs changes` : `${list.length} of your assets need changes`,
          text: `${by} returned ${one ? quoteTitle(one.title) : `${list.length} of your assets`} to draft${note ? ' with this note:' : '.'} Make the changes, then submit ${one ? 'it' : 'them'} for review again.`,
          items: one ? [] : list.slice(0, 20).map((d) => ({ label: d.asset.title, path: `/a/${d.asset.id}` })),
          path: one ? `/a/${one.id}` : '/manage?status=draft', cta: one ? 'Open the asset' : 'See your drafts', why: WHY_UPLOADER,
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
/** A new "Can't find it?" request → Brand admins and owners. */
async function notifyNewRequestUnsafe(env, ctx, user, r) {
  await notify(env, ctx, await brandAdmins(env), {
    kind: 'request_new', actor: user.email, actionNeeded: true, quote: r.details || null,
    subject: `Asset request: ${r.what}`, title: `${displayName(user)} is looking for an asset`,
    text: `${displayName(user)} couldn't find ${quoteTitle(r.what)} in the library${r.needed_by ? ` and needs it by ${r.needed_by}` : ''}.${r.details ? ' Details:' : ''}`,
    path: '/requests?all=1', cta: 'Answer the request', why: WHY_ADMIN,
  });
}

/** Never throws: it follows a change that is already saved, so a failure is logged and the change stands. */
export async function notifyRequestAnswered(env, ctx, user, r) {
  return quietly('notifyRequestAnswered', () => notifyRequestAnsweredUnsafe(env, ctx, user, r), undefined);
}
/** A request answered (new reply) or closed → the requester. */
async function notifyRequestAnsweredUnsafe(env, ctx, user, r) {
  const status = REQ_LABEL[r.status] || r.status;
  await notify(env, ctx, [r.email], {
    kind: 'request_answer', actor: user.email, quote: r.response || null,
    subject: `Your asset request: ${r.what} (${status})`, title: `The brand team answered your request`,
    text: `Your request ${quoteTitle(r.what)} is now ${status.toLowerCase()}.${r.response ? ' Their reply:' : ''}`,
    items: r.asset_id ? [{ label: 'The asset they linked', path: `/a/${r.asset_id}` }] : [],
    path: '/requests', cta: 'See my requests', why: 'You get this because you asked for this asset in the Yondr Asset Library.',
  });
}
