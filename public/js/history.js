// An asset's history and its versions (owner, 31 Dec 2026).
//   History (Brand admins and owners): "see the full history on an asset and understand the changes, comments,
//   feedback, etc. on how the final asset got to where it was finally approved". One timeline from GET
//   /api/assets/<id>/history (uploads, versions, edits with before and after, submitted, returned with the note,
//   approved…) and the review comments from the feedback tool (review-api.js, as the person).
//   Versions (Reviewers and up): every version, which one is live, and for earlier ones when and by whom they were
//   replaced. They're not live and can't be downloaded from here; the review viewer shows them.
import { api, closeX, fmtDate, html, openDialog, render, showError } from './core.js';
import { review } from './review-api.js';

const FIELD = { title: 'Title', description: 'Description', type: 'Type', variant: 'Variant', family: 'Family', verticals: 'Verticals', meta: 'Details', rights_expires: 'Rights expire', credit: 'Credit', colors: 'Colours', best_on: 'Best on', feedback_open: 'Open for feedback', focal: 'Focal point' };
const when = (iso) => (iso ? `${fmtDate(iso)} ${new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : '');
const short = (s, n = 140) => { const t = String(s == null ? '' : s); return t.length > n ? `${t.slice(0, n)}…` : t; };

/** Versions: live, current but not live (in review / draft), or previous (replaced when, by whom). */
export function openVersions(d) {
  const a = d.asset;
  const list = [...(d.version_list || [])].reverse();
  const state = (v) => (v.live ? html`<span class="pill green">Live</span>`
    : v.current ? html`<span class="pill">Current, not live</span> <span class="small muted">(${a.status === 'review' ? 'in review: waiting for approval' : a.status === 'draft' ? 'a draft' : a.status})</span>`
      : html`<span class="pill dark">Previous, not live</span> <span class="small muted">replaced ${v.replaced_at ? fmtDate(v.replaced_at) : ''}${v.replaced_by ? ` by ${v.replaced_by}` : ''}</span>`);
  const { dlg, close } = openDialog(html`<div class="dlg wide" data-versions>
    <div class="dlg-head"><div><p class="eyebrow">Versions</p><h2>${a.title}</h2></div>${closeX}</div>
    <p class="small muted">Only the live version is what people see and download. Earlier versions are kept for the record: open them in the review to compare. Nothing here can be downloaded.</p>
    <ol class="hist-versions">${list.map((v) => html`<li><b>Version ${v.version}</b> ${state(v)}<br /><span class="small muted">${v.original_name || ''} · uploaded ${when(v.created_at)}${v.created_by ? ` by ${v.created_by}` : ''}</span></li>`)}</ol>
    <div class="dlg-foot"><button type="button" class="btn" data-close>Close</button><button type="button" class="btn primary" data-rv-open>Open in the review</button></div>
  </div>`, { label: 'Versions', wide: true });
  dlg.querySelector('[data-rv-open]').addEventListener('click', () => { close(); const b = document.querySelector('[data-rv-start]'); if (b) b.click(); });
}

/** The full history (Brand admins and owners). */
export async function openHistory(d) {
  const a = d.asset;
  const { dlg } = openDialog(html`<div class="dlg wide" data-history>
    <div class="dlg-head"><div><p class="eyebrow">History</p><h2>${a.title}</h2></div>${closeX}</div>
    <div data-hist><p class="muted">Loading the history…</p></div>
  </div>`, { label: 'History', wide: true });
  try {
    const [h, notes] = await Promise.all([api(`assets/${a.id}/history`), review.load(a.id).catch(() => null)]);
    const comments = ((notes && (notes.items || notes.annotations || notes)) || []).filter((c) => c && c.created_at);
    const rows = [
      ...h.events.map((e) => ({ at: e.at, kind: e.kind, html: eventRow(e) })),
      ...comments.map((c) => ({ at: c.created_at, kind: 'comment', html: commentRow(c) })),
    ].sort((x, y) => String(x.at).localeCompare(String(y.at)));
    const approved = h.events.filter((e) => e.kind === 'approve' || e.kind === 'publish_review').pop();
    render(dlg.querySelector('[data-hist]'), html`
      <p class="small muted">From the first upload to ${approved ? `approval on ${fmtDate(approved.at)}${approved.who ? ` by ${approved.who}` : ''}` : 'now (not approved yet)'}: ${h.versions.length} ${h.versions.length === 1 ? 'version' : 'versions'}, ${comments.length} review ${comments.length === 1 ? 'comment' : 'comments'}, ${h.events.length} changes. Oldest first.</p>
      ${rows.length ? html`<ol class="hist">${rows.map((r) => html`<li class="hist-${r.kind}">${r.html}</li>`)}</ol>` : html`<p>No history recorded yet.</p>`}
      ${notes === null ? html`<p class="small muted">The review comments couldn’t be loaded just now; the rest is complete.</p>` : ''}`);
  } catch (e) { showError(e); }
}

function eventRow(e) {
  const changes = (e.changes || []).filter((c) => c.field !== 'updated_at');
  return html`<p class="hist-h"><b>${e.label}</b>${e.version ? ` (version ${e.version})` : ''}${e.file ? html` <span class="small muted">${short(e.file, 60)}</span>` : ''}</p>
    <p class="small muted">${when(e.at)}${e.who ? ` · ${e.who}` : ''}${e.from && e.to && e.from !== e.to ? ` · ${e.from} → ${e.to}` : ''}</p>
    ${e.note ? html`<p class="hist-note">“${e.note}”</p>` : ''}
    ${changes.length ? html`<ul class="hist-changes">${changes.map((c) => html`<li><b>${FIELD[c.field] || c.field}:</b> <s>${short(c.from) || 'empty'}</s> → ${short(c.to) || 'empty'}</li>`)}</ul>`
      : e.fields && e.fields.length && e.kind === 'edit' ? html`<p class="small muted">Changed: ${e.fields.map((f) => FIELD[f] || f).join(', ')}</p>` : ''}`;
}

function commentRow(c) {
  const resolved = c.status === 'resolved' || c.status === 'done' || c.resolved_at;
  return html`<p class="hist-h"><b>Review comment</b>${c.version ? ` on version ${c.version}` : ''}${c.anchor && c.anchor.page ? `, page ${c.anchor.page}` : ''} <span class="pill ${resolved ? 'green' : ''}">${resolved ? 'Resolved' : c.status || 'Open'}</span></p>
    <p class="small muted">${when(c.created_at)} · ${c.author_name || 'a colleague'}${c.replies || c.comment_count ? ` · ${(c.replies || c.comment_count)} ${(c.replies || c.comment_count) === 1 ? 'reply' : 'replies'}` : ''}</p>
    <p class="hist-note">${short(c.message, 400)}</p>`;
}
