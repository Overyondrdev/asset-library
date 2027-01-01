// Manage an asset from its own page (owner, 1 Jan 2027: "I should be able to manage the asset right from the asset view
// in the library if I am an owner"; replaces the 8 Dec 2026 "no Manage button on the asset page"). For whoever may
// manage it (d.can.manage: owners, and Brand admins unless the owner setting says owners only). The Worker decides
// every action; this only offers what it would allow. The full page (extra files, verticals, guidelines) stays at
// /manage/asset/<id>.
import { api, closeX, hooks, html, ICON, invalidate, openDialog, showError, STATUS_LABEL, toast } from './core.js';
import { openVersions } from './history.js';

export function openManagePanel(d, { runWorkflow, workflowActions }) {
  const a = d.asset; const c = d.can;
  const acts = workflowActions(d, { manage: true });
  const live = a.status === 'published';
  const refresh = () => { invalidate(); if (hooks.refreshHeader) hooks.refreshHeader(); hooks.route(); };
  const { dlg, close } = openDialog(html`<div class="dlg manage-panel">
    <div class="dlg-head"><div><p class="eyebrow">Manage</p><h2 id="mp-h">${a.title}</h2></div>${closeX}</div>
    <section class="mp-sec" aria-labelledby="mp-status">
      <h3 class="h4" id="mp-status">Status</h3>
      <p>${live ? html`<span class="pill ok">Live</span> Everyone at Yondr can find and download it.` : html`<span class="pill warn">Not live: ${STATUS_LABEL[a.status].toLowerCase()}</span>${a.feedback_open ? ' Open for feedback: every member of staff can see and comment on it.' : ''}`}</p>
      <p class="chips">${acts.map(([k, l]) => html`<button type="button" class="btn sm ${k === 'approve' ? 'primary' : k === 'archive' ? 'danger' : ''}" data-mp-act="${k}">${l}</button>`)}
        ${c.feedback ? html`<button type="button" class="btn sm" data-mp-feedback="${a.feedback_open ? '0' : '1'}">${a.feedback_open ? 'Close for feedback' : 'Open for feedback'}</button>` : ''}
        ${c.feature ? html`<button type="button" class="btn sm" data-mp-feature="${a.featured ? '0' : '1'}">${a.featured ? 'Stop featuring on home' : 'Feature on home'}</button>` : ''}</p>
    </section>
    <section class="mp-sec" aria-labelledby="mp-files">
      <h3 class="h4" id="mp-files">File</h3>
      <p class="chips"><label class="btn sm">${ICON.upload} Upload a new version<input type="file" class="sr" multiple data-mp-version /></label>
        ${d.version_list && d.version_list.length > 1 ? html`<button type="button" class="btn sm" data-mp-versions>Versions (${d.version_list.length})</button>` : ''}</p>
      <p class="small muted" role="status" data-mp-prog></p>
      <p class="hint">A PDF becomes ${a.type === 'deck' ? 'slides' : 'page images'} automatically. For a deck, select its PowerPoint file too: the speaker notes go on the matching slides.</p>
    </section>
    <section class="mp-sec" aria-labelledby="mp-details">
      <h3 class="h4" id="mp-details">Details</h3>
      <p class="chips"><button type="button" class="btn sm" data-mp-edit>Edit details &amp; guidance</button>
        <a class="btn sm" href="/manage/asset/${a.id}" data-link data-mp-more>Extra files, verticals and guidelines</a></p>
    </section>
  </div>`, { labelledBy: 'mp-h' });
  dlg.addEventListener('click', async (e) => {
    const b = e.target.closest('button, a');
    if (!b) return;
    try {
      if (b.dataset.mpAct) { close(); await runWorkflow(d, b.dataset.mpAct, null); return; }
      if (b.hasAttribute('data-mp-edit')) { close(); (await import('./manage.js')).editAssetDialog(d, refresh); return; }
      if (b.hasAttribute('data-mp-versions')) { close(); openVersions(d); return; }
      if (b.hasAttribute('data-mp-more')) { close(); return; } // the link routes
      if (b.dataset.mpFeedback) {
        const on = b.dataset.mpFeedback === '1';
        b.disabled = true;
        await api(`assets/${a.id}`, { method: 'PATCH', body: { feedback_open: on } });
        toast(on ? 'Open for feedback: every member of staff can see it and comment.' : 'Closed for feedback: only Brand admins and its uploader see it.');
        close(); refresh(); return;
      }
      if (b.dataset.mpFeature) {
        const on = b.dataset.mpFeature === '1';
        b.disabled = true;
        await api(`assets/${a.id}`, { method: 'PATCH', body: { featured: on } });
        toast(on ? 'Featured on the home page.' : 'No longer featured.');
        close(); refresh();
      }
    } catch (err) { showError(err); b.disabled = false; }
  });
  dlg.addEventListener('change', async (e) => {
    const t = e.target;
    if (!t.hasAttribute('data-mp-version') || !t.files[0]) return;
    const prog = dlg.querySelector('[data-mp-prog]');
    t.disabled = true;
    try {
      const { uploadNewVersion } = await import('./manage.js');
      const msg = await uploadNewVersion(a, [...t.files], (txt) => { prog.textContent = txt; });
      if (msg) { toast(msg); close(); refresh(); }
    } catch (err) { showError(err); } finally { t.disabled = false; t.value = ''; }
  });
}
