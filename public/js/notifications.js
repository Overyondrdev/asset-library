// Notifications (the bell) and Email settings: the platform's email rule (handbook 06 "Emails to people", 20 Dec
// 2026). Everything the library tells you is here; only asks (review an asset, answer a request, make requested
// changes, renew or archive) are also emailed. The server enforces every rule (src/notify.js).
import { $, $$, api, fmtAgo, fmtDate, hooks, html, render, toast } from './core.js';

const showError = (e) => toast(e.message || 'Something went wrong.', { error: true });

export async function notificationsView(main) {
  const d = await api('notifications');
  const unread = d.items.filter((i) => !i.read).map((i) => i.id);
  render(main, html`<div class="wrap" data-view-root>
    <div class="page-head"><div><h1>Notifications</h1><p>Everything the library tells you. Only what asks you to act is also emailed: <a href="/email-settings" data-link>Email settings</a>.</p></div>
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

export async function emailSettingsView(main) {
  const s = await api('email-settings');
  const sending = s.sending === 'staging' ? html`<p class="small muted">Staging: nothing is emailed; every email goes to the <a href="/__staging/outbox">Outbox</a>.</p>`
    : s.sending === 'off' ? html`<p class="small muted">Email isn't switched on for the library yet: until it is, everything shows in <a href="/notifications" data-link>Notifications</a> only.</p>` : '';
  render(main, html`<div class="wrap" data-view-root>
    <div class="page-head"><div><h1>Email settings</h1><p>The library emails you only when it needs you. Everything else is in <a href="/notifications" data-link>Notifications</a>.</p></div></div>
    ${sending}
    <form class="card" data-email-form>
      <fieldset class="field"><legend class="h3">Asked to act</legend>
        <label class="check" for="es-asks"><input id="es-asks" type="checkbox" checked disabled aria-describedby="es-asks-why" /> Always on</label>
        <p class="hint" id="es-asks-why">${s.asks.reason} At most two reminders (after 2 and 5 working days).</p></fieldset>
      <fieldset class="field"><legend class="h3">Mentions</legend>
        <p class="hint">${s.mentions.note}</p></fieldset>
      <div class="field"><label class="h3" for="es-summary">Daily summary</label>
        <select id="es-summary" class="input" name="summary_time" aria-describedby="es-summary-why">
          <option value="" ${s.summary.time ? '' : 'selected'}>Off</option>
          ${s.summary.options.map((t) => html`<option value="${t}" ${s.summary.time === t ? 'selected' : ''}>${t} Eastern</option>`)}
        </select>
        <p class="hint" id="es-summary-why">${s.summary.note}</p></div>
      <button class="btn primary" type="submit">Save</button>
    </form></div>`);
  if (new URLSearchParams(location.search).get('off') === 'summary') $('#es-summary', main).focus();
  $('[data-email-form]', main).addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = e.target.summary_time.value || null;
    try {
      await api('email-settings', { method: 'PATCH', body: { summary_time: v } });
      toast(v ? `Daily summary at ${v} Eastern, on working days.` : 'Daily summary off.');
    } catch (err) { showError(err); }
  });
}
