// Management pages: the review grid (bulk edit + bulk approve), the edit dialog, collections, Insights,
// People & roles (with the shared people picker) and Settings & usage. The server enforces every role rule.
import {
  $, $$, api, BACKGROUNDS, can, closeX, confirmDialog, fmtAgo, fmtBytes, fmtDate, fmtLabel, fmtNum, hooks, html, ICON,
  invalidate, openDialog, plural, render, ROLE_LABEL, search, showError, state, STATUS_LABEL, thumbUrl, toast, typeLabel,
  TYPES, debounce, badges,
} from './core.js';
import { UNIVERSAL_TYPES, VERTICAL_KEYS, VERTICALS } from './verticals.js';

const BG_KEYS = Object.keys(BACKGROUNDS);

// ---------- review & manage ----------
export async function manageView(main) {
  if (!can('contributor')) { render(main, html`<div class="wrap"><div class="empty section"><h1>Contributors only</h1><p>Ask a Brand admin to make you a Contributor to upload and manage assets.</p></div></div>`); return; }
  const [{ assets, collections }] = await Promise.all([api('catalog?scope=manage')]);
  state.collections = collections;
  const p = new URLSearchParams(location.search);
  const ids = (p.get('ids') || '').split(',').filter(Boolean);
  const f = { status: p.get('status') || (ids.length ? 'all' : can('admin') ? 'review' : 'all'), q: '', ids };
  const sel = new Set();
  const edits = new Map(); // id -> { title, tags }
  const admin = can('admin');
  render(main, html`<div class="wrap" data-view-root>
    <div class="page-head"><div><h1>${admin ? 'Review & manage' : 'My uploads'}</h1><p>${admin ? 'Check new uploads, fix titles, tags and rights in one go, then approve them. Only published assets are visible to everyone.' : 'Your drafts and submissions. Submit them for review when they\'re ready; a Brand admin approves them.'}</p></div>
      <a class="btn primary" href="/upload" data-link>${ICON.upload} Upload</a></div>
    ${hooks.usageBanner ? hooks.usageBanner() : ''}
    <div data-batch></div>
    <div class="toolbar">
      <div class="seg" role="radiogroup" aria-label="Status" data-statuses></div>
      <div class="search-in grow">${ICON.search}<label class="sr" for="mq">Search</label><input id="mq" type="search" placeholder="Search titles, tags, folders…" /></div>
    </div>
    <div data-table></div>
    <div class="bulkbar" data-bulk hidden></div>
  </div>`);
  const root = $('[data-view-root]', main);
  const counts = () => ({ all: assets.filter((a) => a.status !== 'archived').length, draft: assets.filter((a) => a.status === 'draft').length, review: assets.filter((a) => a.status === 'review').length, published: assets.filter((a) => a.status === 'published').length, archived: assets.filter((a) => a.status === 'archived').length });
  const colName = (id) => (collections.find((c) => c.id === id) || {}).name || '';
  const shown = () => {
    let list = assets;
    if (f.ids.length) list = list.filter((a) => f.ids.includes(a.id));
    if (f.status !== 'all') list = list.filter((a) => a.status === f.status); else list = list.filter((a) => a.status !== 'archived' || f.ids.length);
    if (f.q) list = search(list, f.q);
    return list;
  };
  const draw = () => {
    const c = counts();
    render($('[data-statuses]', root), html`${[['all', 'All'], ['draft', 'Drafts'], ['review', 'In review'], ['published', 'Published'], ...(admin ? [['archived', 'Archived']] : [])].map(([k, l]) => html`<button type="button" role="radio" aria-checked="${f.status === k}" data-status="${k}">${l} <span class="count">${c[k]}</span></button>`)}`);
    render($('[data-batch]', root), f.ids.length ? html`<div class="banner green">${ICON.info}<p>Showing the <b>${plural(f.ids.length, 'asset')}</b> you just uploaded. Fix titles and tags, set rights for all of them, then ${admin ? 'approve' : 'submit'} them. <a href="/manage" data-link>Show everything</a></p></div>` : '');
    const list = shown();
    render($('[data-table]', root), list.length ? html`<div class="tablewrap" tabindex="0" role="region" aria-label="Assets to manage"><table><caption class="sr">Assets to manage</caption><thead><tr>
        <th scope="col"><label class="check"><input type="checkbox" data-all aria-label="Select all shown" ${list.length && list.every((a) => sel.has(a.id)) ? 'checked' : ''} /></label></th>
        <th scope="col"><span class="sr">Preview</span></th><th scope="col">Title</th><th scope="col">Tags</th><th scope="col">Collections &amp; rights</th><th scope="col">Status</th></tr></thead><tbody>
      ${list.map((a) => { const e = edits.get(a.id) || {}; return html`<tr data-row="${a.id}">
        <td><input type="checkbox" data-sel="${a.id}" aria-label="Select ${a.title}" ${sel.has(a.id) ? 'checked' : ''} /></td>
        <td>${a.type === 'font' ? html`<span class="pill">Font</span>` : a.has_thumb ? html`<a href="/a/${a.id}" data-link><img class="th ${a.is_vector ? 'contain' : ''}" src="${thumbUrl(a)}" alt="Open ${a.title}" loading="lazy" /></a>` : html`<a href="/a/${a.id}" data-link class="pill warn">Open</a>`}</td>
        <td><label class="sr" for="t-${a.id}">Title</label><input id="t-${a.id}" class="input" data-title="${a.id}" value="${e.title ?? a.title}" ${a.mine || admin ? '' : 'disabled'} /><span class="small muted">${typeLabel(a.type)} · ${fmtLabel(a.format)}${a.width ? ` · ${a.width}×${a.height}` : ''}${a.folder_path ? ` · ${a.folder_path}` : ''}</span></td>
        <td><label class="sr" for="g-${a.id}">Tags, separated by commas</label><input id="g-${a.id}" class="input" data-tags="${a.id}" value="${e.tags ?? (a.tags || []).join(', ')}" ${a.mine || admin ? '' : 'disabled'} /></td>
        <td class="small">${(a.collections || []).map(colName).filter(Boolean).join(', ') || html`<span class="muted">No collection</span>`}${a.contains_minors ? html`<br /><span class="pill warn">Students</span>` : ''}${a.expired ? html` <span class="pill danger">Expired</span>` : ''}</td>
        <td>${badges({ ...a, expired: false }, { showStatus: true })}${admin && a.created_by ? html`<br /><span class="small muted">${a.created_by}</span>` : ''}</td>
      </tr>`; })}
    </tbody></table></div>` : html`<div class="empty"><h2>Nothing here</h2><p>${f.status === 'review' ? 'No assets are waiting for review.' : 'No assets match.'}</p></div>`);
    drawBulk();
  };
  const drawBulk = () => {
    const bar = $('[data-bulk]', root);
    const n = sel.size; const dirty = edits.size;
    bar.hidden = !n && !dirty;
    render(bar, html`<span><b>${n ? plural(n, 'selected', 'selected') : ''}</b>${dirty ? ` ${n ? '· ' : ''}${plural(dirty, 'unsaved change')}` : ''}</span>
      <span class="chips">${dirty ? html`<button type="button" class="btn lichen" data-save>Save changes</button>` : ''}
      ${n ? html`<button type="button" class="btn" data-bulkedit>Edit details…</button>
        ${!admin || (state.me.settings && state.me.settings.require_review && f.status !== 'review') ? html`<button type="button" class="btn lichen" data-bulkact="submit">Submit for review</button>` : ''}
        ${admin ? html`<button type="button" class="btn lichen" data-bulkact="approve">Approve &amp; publish</button><button type="button" class="btn" data-bulkact="return">Return to draft</button><button type="button" class="btn" data-bulkact="archive">Archive</button>` : ''}
        ${admin && f.status === 'archived' ? html`<button type="button" class="btn" data-bulkact="restore">Restore</button>` : ''}
        <button type="button" class="btn" data-clearsel>Clear</button>` : ''}</span>`);
  };
  const refresh = async () => {
    const d = await api('catalog?scope=manage');
    assets.splice(0, assets.length, ...d.assets);
    invalidate();
    draw();
    if (hooks.refreshHeader) hooks.refreshHeader();
  };
  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.sel) { if (t.checked) sel.add(t.dataset.sel); else sel.delete(t.dataset.sel); t.closest('tr').classList.toggle('selected', t.checked); drawBulk(); const all = $('[data-all]', root); if (all) all.checked = shown().every((a) => sel.has(a.id)); }
    if (t.hasAttribute('data-all')) { for (const a of shown()) if (t.checked) sel.add(a.id); else sel.delete(a.id); draw(); }
  });
  root.addEventListener('input', (e) => {
    const t = e.target;
    const id = t.dataset.title || t.dataset.tags;
    if (!id) return;
    const cur = edits.get(id) || {};
    if (t.dataset.title) cur.title = t.value; else cur.tags = t.value;
    edits.set(id, cur);
    drawBulk();
  });
  $('#mq', root).addEventListener('input', debounce((e) => { f.q = e.target.value.trim(); draw(); }, 120));
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if (b.dataset.status) { f.status = b.dataset.status; f.ids = []; history.replaceState(null, '', `/manage?status=${f.status}`); sel.clear(); draw(); }
      if (b.hasAttribute('data-clearsel')) { sel.clear(); draw(); }
      if (b.hasAttribute('data-save')) {
        let ok = 0;
        for (const [id, ch] of edits) {
          const body = {};
          if (ch.title != null) body.title = ch.title;
          if (ch.tags != null) body.tags = ch.tags.split(',').map((x) => x.trim()).filter(Boolean);
          await api(`assets/${id}`, { method: 'PATCH', body });
          ok++;
        }
        edits.clear();
        toast(`Saved ${plural(ok, 'asset')}.`);
        await refresh();
      }
      if (b.dataset.bulkact) {
        const action = b.dataset.bulkact;
        if (edits.size) { toast('Save or undo your changes first.', { error: true }); return; }
        if (action === 'archive' && !(await confirmDialog(`Archive ${plural(sel.size, 'asset')}?`, 'They disappear for everyone but Brand admins. Nothing is deleted; you can restore them.', { ok: 'Archive', danger: true }))) return;
        const r = await api('assets/bulk', { method: 'POST', body: { ids: [...sel], action } });
        toast(`${{ approve: 'Published', submit: 'Submitted', archive: 'Archived', return: 'Returned', restore: 'Restored' }[action]} ${plural(r.done.length, 'asset')}.${r.skipped.length ? ` Skipped ${r.skipped.length}: ${r.skipped[0].reason}` : ''}`, { ms: 7000 });
        sel.clear();
        await refresh();
      }
      if (b.hasAttribute('data-bulkedit')) bulkEditDialog([...sel], collections, async () => { await refresh(); });
    } catch (err) { showError(err); }
  });
  draw();
}

function bulkEditDialog(ids, collections, done) {
  const { dlg, close } = openDialog(html`<form class="dlg" data-form>
    <div class="dlg-head"><div><p class="eyebrow">Bulk edit</p><h2>Edit ${plural(ids.length, 'asset')}</h2></div>${closeX}</div>
    <p class="small muted">Only the fields you fill in are changed. Everything else stays as it is.</p>
    <div class="row2">
      <div class="field"><label for="be-addt">Add tags</label><input id="be-addt" class="input" name="add_tags" placeholder="e.g. classroom, students" /></div>
      <div class="field"><label for="be-rmt">Remove tags</label><input id="be-rmt" class="input" name="remove_tags" /></div>
    </div>
    <div class="row2">
      <div class="field"><label for="be-col">Add to collection</label><select id="be-col" class="input" name="add_collection"><option value="">No change</option>${collections.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select></div>
      <div class="field"><label for="be-vt">Verticals</label><select id="be-vt" class="input" name="verticals"><option value="">No change</option><option value="[]">Every vertical (universal)</option>
        ${VERTICAL_KEYS.map((k) => html`<option value="${JSON.stringify([k])}">${VERTICALS[k].label} only</option>`)}
        ${VERTICAL_KEYS.flatMap((k, i) => VERTICAL_KEYS.slice(i + 1).map((k2) => html`<option value="${JSON.stringify([k, k2])}">${VERTICALS[k].label} + ${VERTICALS[k2].label}</option>`))}
      </select><p class="hint">Logos, fonts and colours stay in every vertical.</p></div>
    </div>
    <fieldset><legend class="label">Credit and rights</legend>
      <div class="row2"><div class="field"><label for="be-credit">Credit</label><input id="be-credit" class="input" name="credit" /></div>
      <div class="field"><label for="be-holder">Rights holder</label><input id="be-holder" class="input" name="rights_holder" /></div></div>
      <div class="field"><label for="be-uses">Allowed uses</label><textarea id="be-uses" class="input" name="allowed_uses"></textarea></div>
      <div class="row2"><div class="field"><label for="be-exp">Rights expire</label><input id="be-exp" class="input" type="date" name="rights_expires" /></div>
      <div class="field"><label for="be-min">Contains students</label><select id="be-min" class="input" name="contains_minors"><option value="">No change</option><option value="1">Yes: check consent before external use</option><option value="0">No</option></select></div></div>
      <div class="field"><label for="be-people">People / consent note</label><input id="be-people" class="input" name="people_note" /></div>
    </fieldset>
    <div class="dlg-foot"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Apply to ${plural(ids.length, 'asset')}</button></div>
  </form>`, { label: 'Bulk edit' });
  dlg.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const patch = {};
    const tags = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (tags(fd.add_tags).length) patch.add_tags = tags(fd.add_tags);
    if (tags(fd.remove_tags).length) patch.remove_tags = tags(fd.remove_tags);
    if (fd.add_collection) patch.add_collections = [fd.add_collection];
    for (const k of ['credit', 'rights_holder', 'allowed_uses', 'rights_expires', 'people_note']) if (fd[k]) patch[k] = fd[k];
    if (fd.contains_minors !== '') patch.contains_minors = fd.contains_minors === '1';
    if (fd.verticals) patch.verticals = JSON.parse(fd.verticals);
    if (!Object.keys(patch).length) { close(); return; }
    try {
      const r = await api('assets/bulk', { method: 'POST', body: { ids, patch } });
      close();
      toast(`Updated ${plural(r.done.length, 'asset')}.${r.skipped.length ? ` Skipped ${r.skipped.length}.` : ''}`);
      done();
    } catch (err) { showError(err); }
  });
}

// ---------- edit one asset ----------
export function editAssetDialog(d, done) {
  const a = d.asset;
  const cols = state.collections.length ? state.collections : [];
  const colorRow = (c = {}, i = 0) => html`<div class="row2" data-color-row>
    <div class="field"><label for="cn-${i}">Colour name</label><input id="cn-${i}" class="input" data-c="name" value="${c.name || ''}" /></div>
    <div class="field"><label for="ch-${i}">HEX</label><input id="ch-${i}" class="input" data-c="hex" value="${c.hex || ''}" placeholder="#1C300B" /></div>
    <div class="field"><label for="cr-${i}">RGB</label><input id="cr-${i}" class="input" data-c="rgb" value="${c.rgb || ''}" placeholder="28 48 11" /></div>
    <div class="field"><label for="cc-${i}">CMYK</label><input id="cc-${i}" class="input" data-c="cmyk" value="${c.cmyk || ''}" placeholder="from the guidelines" /></div>
    <div class="field"><label for="cp-${i}">Pantone</label><input id="cp-${i}" class="input" data-c="pantone" value="${c.pantone || ''}" placeholder="from the guidelines" /></div>
    <div class="field"><span class="label">&nbsp;</span><button type="button" class="btn sm danger" data-rmcolor>Remove colour</button></div></div>`;
  const { dlg, close } = openDialog(html`<form class="dlg" data-form novalidate>
    <div class="dlg-head"><div><p class="eyebrow">Edit</p><h2>${a.title}</h2></div>${closeX}</div>
    <div class="row2">
      <div class="field"><label for="e-title">Title</label><input id="e-title" class="input" name="title" required value="${a.title}" maxlength="160" /></div>
      <div class="field"><label for="e-type">Type</label><select id="e-type" class="input" name="type">${Object.entries(TYPES).map(([k, t]) => html`<option value="${k}" ${a.type === k ? 'selected' : ''}>${t.one}</option>`)}${TYPES[a.type] ? '' : html`<option value="${a.type}" selected>${a.type}</option>`}</select></div>
    </div>
    ${UNIVERSAL_TYPES.includes(a.type) ? '' : html`<div class="field"><span class="label" id="vt-e">Verticals <span class="muted">(none: every vertical)</span></span><div class="chips" role="group" aria-labelledby="vt-e">${VERTICAL_KEYS.map((k) => html`<label class="check"><input type="checkbox" name="verticals" value="${k}" ${(a.verticals || []).includes(k) ? 'checked' : ''} /> ${VERTICALS[k].label}</label>`)}</div></div>`}
    <div class="field"><label for="e-desc">Description</label><textarea id="e-desc" class="input" name="description" maxlength="4000">${a.description}</textarea></div>
    <div class="row2">
      <div class="field"><label for="e-fam">Family</label><input id="e-fam" class="input" name="family" value="${a.family || ''}" /><p class="hint">Assets with the same family are shown together (e.g. every colour of one logo).</p></div>
      <div class="field"><label for="e-var">Variant</label><input id="e-var" class="input" name="variant" value="${a.variant || ''}" placeholder="e.g. Lichen" /></div>
    </div>
    <fieldset><legend class="label">How to use it</legend>
      <div class="field"><label for="e-use">Use this when… <span class="muted">(one per line)</span></label><textarea id="e-use" class="input" name="use_when">${a.use_when}</textarea></div>
      <div class="field"><label for="e-dont">Don't use it for… <span class="muted">(one per line)</span></label><textarea id="e-dont" class="input" name="dont_use">${a.dont_use}</textarea></div>
      <div class="field"><span class="label" id="bo-l">Best on</span><div class="chips" role="group" aria-labelledby="bo-l">${BG_KEYS.map((k) => html`<label class="check"><input type="checkbox" name="best_on" value="${k}" ${(a.best_on || []).includes(k) ? 'checked' : ''} /> ${BACKGROUNDS[k].label}</label>`)}</div></div>
      <div class="row2">
        <div class="field"><label for="e-cs">Clear space</label><input id="e-cs" class="input" name="clear_space" value="${a.clear_space}" placeholder="From the Logo guidelines" /></div>
        <div class="field"><label for="e-ms">Minimum size</label><input id="e-ms" class="input" name="min_size" value="${a.min_size}" placeholder="From the Logo guidelines" /></div>
      </div>
      <div class="field"><label for="e-gl">Guidelines link</label><input id="e-gl" class="input" name="guidelines_url" type="url" value="${a.guidelines_url}" placeholder="https://drive.google.com/…" /></div>
    </fieldset>
    <fieldset><legend class="label">Colours</legend><div data-colors>${(a.colors || []).map((c, i) => colorRow(c, i))}</div>
      <button type="button" class="btn sm" data-addcolor>${ICON.plus} Add a colour</button>
      <div class="field section"><label for="e-cn">Colour words for search</label><input id="e-cn" class="input" name="color_names" value="${a.color_names}" placeholder="e.g. green dark" /></div>
    </fieldset>
    <fieldset><legend class="label">Credit and usage rights</legend>
      <div class="row2"><div class="field"><label for="e-credit">Credit</label><input id="e-credit" class="input" name="credit" value="${a.credit}" /></div>
      <div class="field"><label for="e-holder">Rights holder</label><input id="e-holder" class="input" name="rights_holder" value="${a.rights_holder}" /></div></div>
      <div class="field"><label for="e-uses">Allowed uses</label><textarea id="e-uses" class="input" name="allowed_uses">${a.allowed_uses}</textarea></div>
      <div class="row2"><div class="field"><label for="e-exp">Rights expire</label><input id="e-exp" class="input" type="date" name="rights_expires" value="${a.rights_expires || ''}" /><p class="hint">After this date only Brand admins see it.</p></div>
      <div class="field"><span class="label">People</span><label class="check"><input type="checkbox" name="contains_minors" ${a.contains_minors ? 'checked' : ''} /> Contains students (check consent before external use)</label></div></div>
      <div class="field"><label for="e-people">People / consent note</label><input id="e-people" class="input" name="people_note" value="${a.people_note}" /></div>
    </fieldset>
    <div class="field"><label for="e-tags">Tags <span class="muted">(separated by commas)</span></label><input id="e-tags" class="input" name="tags" value="${d.tags.join(', ')}" /></div>
    <div class="field"><span class="label" id="col-l">Collections</span><div class="chips" role="group" aria-labelledby="col-l">${cols.map((c) => html`<label class="check"><input type="checkbox" name="collections" value="${c.id}" ${d.collections.some((x) => x.id === c.id) ? 'checked' : ''} /> ${c.name}</label>`)}</div></div>
    ${can('admin') ? html`<label class="check"><input type="checkbox" name="featured" ${a.featured ? 'checked' : ''} /> Feature on the home page and first in lists</label>` : ''}
    <p class="small" role="alert" data-err></p>
    <div class="dlg-foot"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></div>
  </form>`, { wide: true, label: `Edit ${a.title}` });
  const form = dlg.querySelector('form');
  let n = (a.colors || []).length;
  form.addEventListener('click', (e) => {
    if (e.target.closest('[data-addcolor]')) { const div = document.createElement('div'); render(div, colorRow({}, n++)); $('[data-colors]', form).appendChild(div.firstElementChild); }
    if (e.target.closest('[data-rmcolor]')) e.target.closest('[data-color-row]').remove();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const body = {};
    for (const k of ['title', 'type', 'description', 'family', 'variant', 'use_when', 'dont_use', 'clear_space', 'min_size', 'guidelines_url', 'color_names', 'credit', 'rights_holder', 'allowed_uses', 'rights_expires', 'people_note']) body[k] = String(fd.get(k) || '');
    body.best_on = fd.getAll('best_on');
    body.collections = fd.getAll('collections');
    if (!UNIVERSAL_TYPES.includes(a.type)) body.verticals = fd.getAll('verticals');
    body.contains_minors = fd.get('contains_minors') === 'on';
    body.tags = String(fd.get('tags') || '').split(',').map((x) => x.trim()).filter(Boolean);
    body.colors = $$('[data-color-row]', form).map((r) => Object.fromEntries($$('[data-c]', r).map((i) => [i.dataset.c, i.value.trim()])));
    if (can('admin')) body.featured = fd.get('featured') === 'on';
    try {
      await api(`assets/${a.id}`, { method: 'PATCH', body });
      close(); toast('Saved.'); done();
    } catch (err) { $('[data-err]', form).textContent = err.message; }
  });
}

// ---------- collections ----------
export function collectionDialog(c, done) {
  const { dlg, close } = openDialog(html`<form class="dlg" data-form>
    <div class="dlg-head"><div><p class="eyebrow">Collection</p><h2>${c ? `Edit ${c.name}` : 'New collection'}</h2></div>${closeX}</div>
    <div class="field"><label for="c-name">Name</label><input id="c-name" class="input" name="name" required value="${c ? c.name : ''}" /></div>
    <div class="field"><label for="c-desc">Description</label><textarea id="c-desc" class="input" name="description">${c ? c.description : ''}</textarea></div>
    <div class="row2"><div class="field"><label for="c-type">Mostly holds</label><select id="c-type" class="input" name="type_hint"><option value="">Mixed</option>${Object.entries(TYPES).map(([k, t]) => html`<option value="${k}" ${c && c.type_hint === k ? 'selected' : ''}>${t.label}</option>`)}</select></div>
    <div class="field"><span class="label">Home page</span><label class="check"><input type="checkbox" name="featured" ${c && c.featured ? 'checked' : ''} /> Featured collection</label></div></div>
    <div class="field"><label for="c-folders">Import folders that go into this collection <span class="muted">(one per line)</span></label><textarea id="c-folders" class="input" name="folder_match" placeholder="e.g. Ravenscroft Approved Images">${c ? (c.folder_match || []).join('\n') : ''}</textarea><p class="hint">When someone imports a folder with this name (anywhere in the path), its files are added here.</p></div>
    <div class="field"><label for="c-rights">Default usage rights for new assets</label><textarea id="c-rights" class="input" name="rights_default">${c ? c.rights_default : ''}</textarea></div>
    <div class="field"><label for="c-people">Default people note</label><input id="c-people" class="input" name="people_note_default" value="${c ? c.people_note_default : ''}" /></div>
    <label class="check"><input type="checkbox" name="minors_default" ${c && c.minors_default ? 'checked' : ''} /> New photos here contain students (consent note on by default)</label>
    <p class="small" role="alert" data-err></p>
    <div class="dlg-foot">${c ? html`<button type="button" class="btn danger" data-archive>Archive collection</button>` : ''}<button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></div>
  </form>`, { label: 'Collection' });
  const form = dlg.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const body = { name: fd.get('name'), description: fd.get('description'), type_hint: fd.get('type_hint'), featured: fd.get('featured') === 'on', folder_match: String(fd.get('folder_match') || '').split('\n').map((x) => x.trim()).filter(Boolean), rights_default: fd.get('rights_default'), people_note_default: fd.get('people_note_default'), minors_default: fd.get('minors_default') === 'on' };
    try {
      if (c) await api(`collections/${c.id}`, { method: 'PATCH', body }); else await api('collections', { method: 'POST', body });
      close(); toast('Collection saved.'); done();
    } catch (err) { $('[data-err]', form).textContent = err.message; }
  });
  const ab = $('[data-archive]', form);
  if (ab) ab.addEventListener('click', async () => {
    if (!(await confirmDialog('Archive this collection?', 'It disappears from the library. Its assets stay where they are.', { ok: 'Archive', danger: true }))) return;
    try { await api(`collections/${c.id}`, { method: 'PATCH', body: { archive: true } }); close(); toast('Collection archived.'); hooks.go('/collections'); } catch (err) { showError(err); }
  });
}

// ---------- insights ----------
function bars(rows, label = (r) => r.k) {
  if (!rows.length) return html`<p class="muted">No data yet.</p>`;
  const max = Math.max(...rows.map((r) => r.n));
  return html`<div class="bars">${rows.map((r) => html`<div class="b"><span>${label(r)}</span><span class="track" aria-hidden="true"><span class="fill" data-w="${Math.max(2, (r.n / max) * 100)}%"></span></span><span class="n">${fmtNum(r.n)}</span></div>`)}</div>`;
}
export async function insightsView(main) {
  if (!can('admin')) { render(main, html`<div class="wrap"><div class="empty section"><h1>Brand admins only</h1></div></div>`); return; }
  const days = Number(new URLSearchParams(location.search).get('days')) || 30;
  const [d, s] = await Promise.all([api(`insights?days=${days}`), api('settings')]);
  const u = s.usage;
  const t = d.totals;
  render(main, html`<div class="wrap"><div class="page-head"><div><h1>Insights</h1><p>What people download and search for, and what they couldn't find. Counts only: no names.</p></div>
    <div class="seg" role="group" aria-label="Period">${[7, 30, 90, 365].map((n) => html`<a class="chip" href="/insights?days=${n}" data-link aria-pressed="${days === n}">${n === 365 ? '12 months' : `${n} days`}</a>`)}</div></div>
    <div class="kpis">
      <div class="kpi accent"><div class="v">${fmtNum(t.downloads)}</div><div class="k">Downloads</div></div>
      <div class="kpi"><div class="v">${fmtNum(t.people)}</div><div class="k">People downloading</div></div>
      <div class="kpi"><div class="v">${fmtNum(t.assets)}</div><div class="k">Assets downloaded</div></div>
      <div class="kpi"><div class="v">${fmtNum(t.searches)}</div><div class="k">Searches</div></div>
      <div class="kpi"><div class="v">${fmtNum(t.zero_searches)}</div><div class="k">Searches with no results</div></div>
      <div class="kpi"><div class="v">${fmtNum((d.requests.open || 0) + (d.requests.in_progress || 0))}</div><div class="k">Open requests</div></div>
    </div>
    <div class="card"><h2 class="h3">Downloads per day</h2>${d.per_day.length ? html`<div class="spark" role="img" aria-label="Downloads per day: ${d.per_day.map((x) => `${x.day} ${x.n}`).join(', ')}">${(() => { const max = Math.max(...d.per_day.map((x) => x.n)); return d.per_day.map((x) => html`<span data-h="${Math.max(2, (x.n / max) * 100)}%" title="${fmtDate(x.day)}: ${x.n}"></span>`); })()}</div>` : html`<p class="muted">No downloads in this period yet.</p>`}</div>
    <div class="two section">
      <div class="card"><h2 class="h3">Top assets</h2>${d.top.length ? html`<ol class="list">${d.top.map((r) => html`<li class="file-row"><span>${r.has_thumb && r.type !== 'font' ? html`<img class="th ${r.is_vector ? 'contain' : ''}" src="/files/a/${r.id}/thumb?v=${r.v || ''}" alt="" width="48" height="36" loading="lazy" />` : ''}</span><a href="/a/${r.id}" data-link>${r.title}</a><span class="pill">${fmtNum(r.n)}</span></li>`)}</ol>` : html`<p class="muted">No downloads yet.</p>`}</div>
      <div class="card"><h2 class="h3">Searches with no results</h2><p class="small muted">Gaps in the library: things people looked for and didn't find.</p>
        ${d.no_results.length ? html`<div class="tablewrap" tabindex="0" role="region" aria-label="Searches with no results"><table><thead><tr><th scope="col">Search</th><th scope="col">Times</th><th scope="col">Last</th></tr></thead><tbody>${d.no_results.map((r) => html`<tr><td><b>${r.q}</b></td><td>${r.n}</td><td class="nowrap">${fmtAgo(r.last)}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">None: every search found something.</p>`}</div>
    </div>
    <div class="two section">
      <div class="card"><h2 class="h3">Downloads by type</h2>${bars(d.by_type, (r) => typeLabel(r.k))}</div>
      <div class="card"><h2 class="h3">Downloads by format</h2>${bars(d.by_format, (r) => String(r.k).toUpperCase())}</div>
      <div class="card"><h2 class="h3">Sizes people download</h2>${bars(d.by_size)}</div>
      <div class="card"><h2 class="h3">Top searches</h2>${d.top_searches.length ? html`<div class="tablewrap" tabindex="0" role="region" aria-label="Top searches"><table><thead><tr><th scope="col">Search</th><th scope="col">Times</th><th scope="col">Avg. results</th></tr></thead><tbody>${d.top_searches.map((r) => html`<tr><td>${r.q}</td><td>${r.n}</td><td>${r.avg_results}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">No searches yet.</p>`}</div>
    </div>
    <div class="two section">
      <div class="card"><h2 class="h3">Library</h2><dl class="kv">${Object.entries(STATUS_LABEL).map(([k, l]) => html`<dt>${l}</dt><dd>${fmtNum(d.library[k] || 0)}</dd>`)}</dl></div>
      <div class="card"><h2 class="h3">Image transformations this month</h2>${usageMeter(u)}<p class="small"><a href="/settings" data-link>Settings &amp; usage</a></p></div>
    </div>
  </div>`);
}
function usageMeter(u) {
  return html`<p><b>${fmtNum(u.count)}</b> of ${fmtNum(u.cap)} new sizes made in ${u.month} (${u.pct}%)</p>
    <div class="meter ${u.capped ? 'full' : u.warning ? 'warn' : ''}" role="progressbar" aria-label="Transformations used" aria-valuemin="0" aria-valuemax="${u.cap}" aria-valuenow="${Math.min(u.count, u.cap)}"><span data-w="${Math.min(100, u.pct)}%"></span></div>
    <p class="small muted">Cloudflare includes 5,000 unique transformations a month; each size is made once and cached, so downloading it again is free.${u.refused ? ` ${plural(u.refused, 'request was', 'requests were')} refused at the cap this month.` : ''}</p>`;
}

// ---------- people & roles ----------
export async function peopleView(main) {
  if (!can('admin')) { render(main, html`<div class="wrap"><div class="empty section"><h1>Brand admins only</h1></div></div>`); return; }
  const d = await api('people');
  const owner = state.me.role === 'owner';
  render(main, html`<div class="wrap" data-view-root><div class="page-head"><div><h1>People &amp; roles</h1><p>Everyone at Yondr can browse and download (Viewer). Give colleagues more when they need it. ${plural(d.active_30d, 'person', 'people')} used the library in the last 30 days.</p></div></div>
    <div class="two">
      <form class="card" data-add autocomplete="off"><h2 class="h3">Give someone a role</h2>
        <div class="field"><label for="p-email">Colleague</label><input id="p-email" class="input" type="email" name="email" required data-people placeholder="Type a name or email" /><input type="hidden" name="name" /></div>
        <div class="field"><label for="p-role">Role</label><select id="p-role" class="input" name="role"><option value="contributor">Contributor: uploads and edits their own drafts</option><option value="admin">Brand admin: approves, edits anything, archives, roles, Insights</option>${owner ? html`<option value="owner">Owner: everything, including settings</option>` : ''}</select></div>
        <p class="small" role="alert" data-err></p>
        <button class="btn primary" type="submit">Give role</button>
      </form>
      <div class="card"><h2 class="h3">What each role can do</h2><dl class="kv">
        <dt>Viewer</dt><dd>Everyone signed in: browse, search, download, request assets.</dd>
        <dt>Contributor</dt><dd>Uploads (bulk import), edits their own drafts, submits them for review.</dd>
        <dt>Brand admin</dt><dd>Approves and publishes, edits any asset, archives, manages collections, roles and requests, sees Insights.</dd>
        <dt>Owner</dt><dd>Everything, plus settings (like the monthly transformation cap) and owners.</dd></dl></div>
    </div>
    <div class="tablewrap section" tabindex="0" role="region" aria-label="People with a role"><table><caption class="sr">People with a role</caption><thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Last seen</th><th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody>
      ${d.people.map((p) => html`<tr><td><b>${p.name || p.email}</b>${p.name ? html`<br /><span class="small muted">${p.email}</span>` : ''}</td>
        <td>${p.source === 'secret' ? html`<span class="pill dark">Owner</span> <span class="small muted">(set in the Worker secret)</span>`
          : html`<label class="sr" for="r-${p.email}">Role for ${p.email}</label><select id="r-${p.email}" class="input" data-role="${p.email}" ${p.role === 'owner' && !owner ? 'disabled' : ''}>${['contributor', 'admin', ...(owner || p.role === 'owner' ? ['owner'] : [])].map((r) => html`<option value="${r}" ${p.role === r ? 'selected' : ''}>${ROLE_LABEL[r]}</option>`)}</select>`}</td>
        <td class="nowrap">${fmtAgo(p.last_seen)}</td>
        <td>${p.source !== 'secret' && (owner || p.role !== 'owner') ? html`<button type="button" class="btn sm danger" data-remove="${p.email}">Remove role</button>` : ''}</td></tr>`)}
    </tbody></table></div></div>`);
  const root = $('[data-view-root]', main);
  const form = $('[data-add]', root);
  form.addEventListener('people:select', (e) => { form.name.value = (e.detail && e.detail.name) || ''; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('people', { method: 'POST', body: { email: form.email.value.trim(), name: form.name.value, role: form.role.value } }); toast('Role given.'); peopleView(main); }
    catch (err) { $('[data-err]', form).textContent = err.message; }
  });
  root.addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-role]');
    if (!sel) return;
    try { await api('people', { method: 'POST', body: { email: sel.dataset.role, role: sel.value } }); toast('Role changed.'); } catch (err) { showError(err); peopleView(main); }
  });
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-remove]');
    if (!b) return;
    if (!(await confirmDialog('Remove this role?', `${b.dataset.remove} becomes a Viewer (they can still browse and download).`, { ok: 'Remove role', danger: true }))) return;
    try { await api('people/remove', { method: 'POST', body: { email: b.dataset.remove } }); toast('Role removed.'); peopleView(main); } catch (err) { showError(err); }
  });
}

// ---------- settings & usage ----------
function emailCard(e) {
  if (!e) return '';
  if (e.staging) return html`<p class="small">Staging: no email is sent. Every email the library would send is kept in the <a href="/__staging/outbox">Outbox</a>.</p>`;
  return html`<p class="small">${e.on ? html`<b>On.</b> The library emails from <code>${e.from}</code> (through Resend).` : html`<b>Off.</b> ${e.key_set ? 'EMAIL_ENABLED is not "on".' : 'The Resend key (RESEND_API_KEY) isn\'t set yet.'} Until it is, nobody is emailed; everything still shows in the app.`}</p>
    <p class="small muted">Who is told: Brand admins and owners when something is submitted for review (at most one email per person submitting every 15 minutes) and when someone asks for an asset; uploaders when their asset is published or returned to draft; the person who asked when their request is answered or closed; uploaders, Brand admins and owners once when an asset's rights end within 14 days (checked daily).</p>`;
}
export async function settingsView(main) {
  if (!can('admin')) { render(main, html`<div class="wrap"><div class="empty section"><h1>Brand admins only</h1></div></div>`); return; }
  const s = await api('settings');
  render(main, html`<div class="wrap" data-view-root><div class="page-head"><div><h1>Settings &amp; usage</h1><p>${s.can_edit ? 'Owners can change these settings; every change is logged.' : 'Only owners can change these settings.'}</p></div></div>
    <div class="two">
      <div class="card"><h2 class="h3">Image transformations</h2>${usageMeter(s.usage)}
        <dl class="kv"><dt>Sizes cached</dt><dd>${fmtNum(s.ops.cached_renditions)} (${fmtBytes(s.ops.cached_bytes)})</dd><dt>Warning at</dt><dd>${s.values.transform_warn_pct}% of the cap</dd></dl></div>
      <form class="card" data-settings><h2 class="h3">Settings</h2>
        ${Object.entries(s.defs).map(([k, def]) => def.type === 'bool'
          ? html`<div class="field"><label class="check" for="s-${k}"><input id="s-${k}" type="checkbox" name="${k}" ${s.values[k] ? 'checked' : ''} ${s.can_edit ? '' : 'disabled'} /> ${def.label}</label><p class="hint">${def.help}</p><p class="small" data-state="${k}">${def.label}: <b>${s.values[k] ? 'on' : 'off'}</b></p></div>`
          : html`<div class="field"><label for="s-${k}">${def.label}</label><input id="s-${k}" class="input" type="number" name="${k}" min="${def.min}" max="${def.max}" value="${s.values[k]}" ${s.can_edit ? '' : 'disabled'} /><p class="hint">${def.help}</p></div>`)}
        ${s.can_edit ? html`<button class="btn primary" type="submit">Save settings</button>` : ''}
      </form>
    </div>
    <div class="card section"><h2 class="h3">Email notifications</h2>${emailCard(s.email)}</div>
    <div class="card section"><h2 class="h3">For Yondr Ops</h2><p class="small">Transformation usage (no personal data) is available as JSON at <code>GET /api/ops/usage</code> with the header <code>X-Ops-Token</code> (the Worker secret <code>OPS_READ_TOKEN</code>), so Ops can alert before the cap.</p></div>
    <div class="card section"><h2 class="h3">Recent changes (audit log)</h2><div class="tablewrap" tabindex="0" role="region" aria-label="Recent changes"><table><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">Item</th></tr></thead><tbody>
      ${s.audit.map((r) => html`<tr><td class="nowrap">${fmtAgo(r.at)}</td><td>${r.actor}</td><td>${r.action}</td><td class="small">${r.target && /^[a-z0-9]{10}$/.test(r.target) ? html`<a href="/a/${r.target}" data-link>${r.target}</a>` : r.target || ''}</td></tr>`)}
    </tbody></table></div></div></div>`);
  const form = $('[data-settings]', main);
  if (s.can_edit) form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      for (const [k, def] of Object.entries(s.defs)) {
        const v = def.type === 'bool' ? (form[k].checked ? 1 : 0) : Number(form[k].value);
        if (v !== s.values[k]) await api('settings', { method: 'PATCH', body: { key: k, value: v } });
      }
      toast('Settings saved.');
      if (hooks.refreshHeader) await hooks.refreshHeader();
      settingsView(main);
    } catch (err) { showError(err); }
  });
}
