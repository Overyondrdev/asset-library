// Notifications (the bell) and Email settings: the platform's email rule (handbook 06 "Emails to people", 20 Dec
// 2026). Everything the library tells you is here; only asks (review an asset, answer a request, make requested
// changes, renew or archive) are also emailed. The server enforces every rule (src/notify.js).
import { $, $$, api, fmtAgo, fmtDate, hooks, html, render, toast } from './core.js';

const showError = (e) => toast(e.message || 'Something went wrong.', { error: true });

export async function notificationsView(main) {
  const d = await api('notifications');
  const unread = d.items.filter((i) => !i.read).map((i) => i.id);
  render(main, html`<div class="wrap" data-view-root>
    <div class="page-head"><div><h1>Notifications</h1><p>Everything the library tells you. Only what asks you to act is also emailed: <a href="/me#email" data-link>Email settings</a>.</p></div>
      ${unread.length ? html`<div><button type="button" class="btn" data-read-all>Mark all read</button></div>` : ''}</div>
    ${d.waiting.length ? html`<section class="card section" aria-labelledby="wf-h"><h2 id="wf-h" class="h3">Waiting for you</h2>
      <ul class="notes" role="list">${d.waiting.map((w) => html`<li class="note">
        <a href="${w.path}" data-link><b>${w.what}</b>: ${w.label}</a>
        <span class="small muted">${w.date ? `rights end ${fmtDate(w.date)} · ` : ''}asked ${fmtAgo(w.since)}${w.reminders ? ` · ${w.reminders} reminder${w.reminders === 1 ? '' : 's'}` : ''}</span>
        ${w.overdue ? html`<span class="y-chip y-chip--warn">Overdue</span>` : ''}</li>`)}</ul></section>` : ''}
    <section class="section" aria-labelledby="nt-h"><h2 id="nt-h" class="sr">All notifications</h2>
      ${d.items.length ? html`<ul class="notes" role="list">${d.items.map((n) => html`<li class="note ${n.read ? '' : 'is-unread'}">
        <a href="${n.path}" data-link data-note="${n.id}"><b>${n.title}</b></a>
        ${n.text ? html`<span class="small">${n.text}</span>` : ''}
        <span class="small muted">${n.ask ? 'Asks you to act (emailed) · ' : ''}${fmtAgo(n.at)}${n.read ? '' : html` · <span class="count">New</span>`}</span></li>`)}</ul>`
        : html`<div class="empty"><p>Nothing yet. When an upload is published, a request is answered or something is waiting for you, it shows here.</p></div>`}
    </section></div>`);
  const refresh = async () => { if (hooks.refreshHeader) await hooks.refreshHeader(); };
  const all = $('[data-read-all]', main);
  if (all) all.addEventListener('click', async () => {
    try { await api('notifications/read', { method: 'POST', body: { all: true } }); await refresh(); notificationsView(main); } catch (e) { showError(e); }
  });
  for (const a of $$('[data-note]', main)) a.addEventListener('click', () => {
    const id = Number(a.dataset.note);
    if (unread.includes(id)) api('notifications/read', { method: 'POST', body: { ids: [id] } }).then(refresh).catch(() => {});
  });
}

/** Email settings, drawn in place on the profile (*You*, /me#email: the picture at the foot of the sidebar; every email
 *  links there, and /email-settings opens it too). `slot` is the profile's #email section. */
export async function emailSettingsPanel(slot) {
  const s = await api('email-settings');
  const sending = s.sending === 'staging' ? html`<p class="small muted">Staging: nothing is emailed; every email goes to the <a href="/__staging/outbox">Outbox</a>.</p>`
    : s.sending === 'off' ? html`<p class="small muted">Email isn't switched on for the library yet: until it is, everything shows in <a href="/notifications" data-link>Notifications</a> only.</p>` : '';
  const u = s.updates;
  const opt = (v, cur, label) => html`<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${label}</option>`;
  // Three rows, one choice each (handbook 06 "Email settings: each person chooses"); the roundup's time fields show only
  // when a roundup is picked, and the day only for a weekly one.
  render(slot, html`<h2 id="email-h" class="h3">Email settings</h2>
    <p class="muted">Choose how and how often the library emails you. Everything is always in <a href="/notifications" data-link>Notifications</a>.</p>
    ${sending}
    <form class="card" data-email-form novalidate>
      <div class="field"><label for="es-asks">Asked to act</label>
        <select id="es-asks" class="input" name="asks" aria-describedby="es-asks-why">${s.asks.options.map(([v, l]) => opt(v, s.asks.mode, l))}</select>
        <p class="hint" id="es-asks-why">${s.asks.reason} Reminders after 2 and 5 working days, at most two.</p></div>
      <div class="field"><p class="label" id="es-men">Mentioned</p>
        <p class="hint">${s.mentions.note} <a href="${s.mentions.url}" target="_blank" rel="noopener">Open the review's Email settings</a></p></div>
      <div class="field"><label for="es-updates">Everything else</label>
        <select id="es-updates" class="input" name="updates" aria-describedby="es-updates-why">${u.options.map(([v, l]) => opt(v, u.mode, l))}</select>
        <p class="hint" id="es-updates-why">${u.note}</p></div>
      <fieldset class="field es-roundup" data-roundup ${u.mode === 'off' ? 'hidden' : ''}><legend class="label">Roundup time (Eastern)</legend>
        <div class="row2">
          <div class="field" data-day ${u.mode === 'weekly' ? '' : 'hidden'}><label for="es-day">Day</label>
            <select id="es-day" class="input" name="day">${u.days.map(([v, l]) => opt(v, u.day, l))}</select></div>
          <div class="field"><label for="es-hour">Time</label>
            <select id="es-hour" class="input" name="hour">${u.hours.map((h) => opt(h, u.hour, h))}</select></div>
        </div>
        <label class="check" for="es-wd" data-wd ${u.mode === 'daily' ? '' : 'hidden'}><input id="es-wd" type="checkbox" name="working_days" ${u.working_days ? 'checked' : ''} /> Only on working days</label>
      </fieldset>
      <button class="btn primary" type="submit">Save email settings</button>
    </form>`);
  const form = $('[data-email-form]', slot);
  const sync = () => {
    const m = form.updates.value;
    $('[data-roundup]', form).hidden = m === 'off';
    $('[data-day]', form).hidden = m !== 'weekly';
    $('[data-wd]', form).hidden = m !== 'daily';
  };
  form.updates.addEventListener('change', sync);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = { asks: form.asks.value, updates: form.updates.value, hour: form.hour.value, day: Number(form.day.value), working_days: form.working_days.checked };
    try {
      await api('email-settings', { method: 'PATCH', body });
      const day = (u.days.find(([v]) => v === body.day) || [0, ''])[1];
      toast(`Saved. Asks: ${body.asks === 'twice' ? 'twice a day' : 'right away'}. Everything else: ${body.updates === 'off' ? 'Notifications only' : body.updates === 'weekly' ? `weekly, ${day}s at ${body.hour}` : `daily at ${body.hour}${body.working_days ? ' on working days' : ''}`}.`);
    } catch (err) { showError(err); }
  });
}
