// "All slides" for decks (owner, 21 Dec 2026: "a slide by slide view and a see all slides view which can be clicked on
// and then commented on"): a dialog with every slide in order, its number and how many open comments it has. Choosing
// a slide closes the dialog and shows it in the review viewer (one slide at a time, zoom, click to comment).
// Also brochures' All pages (owner, 23 Dec 2026: "view all pages and then clicking on a page should show the individual
// page"): unit 'Page', and onClose when the dialog closes without a choice.
// Slide order (owner, 23 Dec 2026: "see the slides in their order and adjust the order … keep a log of the changes"):
// with `order` (the review's order from src/deckorder.js), the slides show in that order, "Change order" lets people
// drag them or move them with buttons (keyboard too), "Reset" goes back to the original, and "Change log" lists every
// change. Slides keep their original numbers. Images only. CSP-clean: no style attributes.
import { $, $$, closeX, fmtDate, html, openDialog, render, toast } from './core.js';

/** A deck with slides to page through: a deck-type asset with at least two page images. */
export const isDeck = (asset, pages) => !!asset && asset.type === 'deck' && Array.isArray(pages) && pages.length >= 2;

/** One log entry in words: "Bea moved slide 12 from position 12 to 4". Pure (also used by the reports). */
export function logLine(e, unit = 'slide') {
  if (e.action === 'reset') return `${e.by || 'Someone'} reset the order to the original`;
  return `${e.by || 'Someone'} moved ${unit} ${e.slide} from position ${e.from} to ${e.to}`;
}
const when = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : `${fmtDate(iso)} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`; };

/**
 * Open All slides. `slides`: [{ src, alt }] in original order; `counts`: Map slide → open comments; `current`: the slide
 * shown in the viewer; `onPick(n)` gets the chosen slide (1-based, original number). `order`: { state, change(body) }
 * for decks (state: { order, changed, log, can_edit }; change resolves to the new state). Returns { dlg, close }.
 */
export function openSlides({ title, slides, counts = new Map(), current = 1, onPick = () => {}, onClose = () => {}, unit = 'Slide', portrait = false, order = null }) {
  const n = slides.length; const u = unit.toLowerCase();
  const S = { st: order ? order.state : null, editing: false, log: false, busy: false, drag: null };
  const ord = () => (S.st && Array.isArray(S.st.order) && S.st.order.length === n ? S.st.order : Array.from({ length: n }, (_, i) => i + 1));
  const { dlg, close } = openDialog(html`<div class="sl">
    <div class="dlg-head"><h2 id="sl-h">${title}</h2>${closeX}</div>
    <div data-sl-body></div>
  </div>`, { labelledBy: 'sl-h', className: 'slides-all' });
  const body = $('[data-sl-body]', dlg);
  let picked = false;

  function draw(focusSel) {
    const o = ord(); const st = S.st;
    const changed = !!(st && st.changed); const canEdit = !!(st && st.can_edit); const log = (st && st.log) || [];
    render(body, html`
      <div class="sl-bar">
        <p class="sl-help">${S.editing ? `Drag a ${u} to a new place, or use its arrows. Every change is saved for everyone reviewing and logged.` : `All ${n} ${u}s${order ? ', in the review\'s order' : ''}. Choose one to see it on its own.`}</p>
        ${order ? html`<div class="sl-acts">
          ${changed && !S.editing ? html`<span class="pill warn sl-changed">Order changed in this review</span>` : ''}
          ${canEdit ? html`<button type="button" class="btn sm${S.editing ? ' primary' : ''}" data-sl-edit aria-pressed="${String(S.editing)}">${S.editing ? 'Done' : 'Change order'}</button>` : ''}
          ${canEdit && changed ? html`<button type="button" class="btn sm ghost" data-sl-reset>Reset to the original</button>` : ''}
          ${log.length ? html`<button type="button" class="btn sm ghost" data-sl-log aria-expanded="${String(S.log)}" aria-controls="sl-log">Change log (${log.length})</button>` : ''}
        </div>` : ''}
      </div>
      ${S.log ? html`<ul class="sl-log" id="sl-log" aria-label="Order change log, newest first">${[...log].reverse().map((e) => html`<li><span>${logLine(e, u)}</span><time datetime="${e.at}">${when(e.at)}</time></li>`)}</ul>` : ''}
      <ol class="sl-grid${portrait ? ' is-portrait' : ''}${S.editing ? ' is-editing' : ''}" data-sl-grid>${o.map((k, pos) => {
        const s = slides[k - 1]; const c = counts.get(k) || 0;
        const moved = k !== pos + 1;
        const label = `${unit} ${k}${moved ? `, now position ${pos + 1}` : ''} of ${n}${c ? `, ${c} open comment${c === 1 ? '' : 's'}` : ''}${s.notes ? ', has speaker notes' : ''}`;
        return html`<li class="sl-item" data-pos="${pos + 1}"${S.editing ? html` draggable="true" data-drag="${k}"` : ''}>
          <button type="button" class="sl-tile${k === current ? ' is-current' : ''}" data-slide="${k}" aria-label="${label}. ${S.editing ? 'Drag to move' : 'Open it'}"${S.editing ? ' tabindex="-1"' : ''}>
            <img src="${s.src}" alt="" loading="lazy" decoding="async" draggable="false" />
            <span class="sl-meta"><b>${pos + 1}</b>${moved ? html`<span class="sl-orig">${unit} ${k}</span>` : ''}${c ? html`<span class="sl-count" title="${c} open comment${c === 1 ? '' : 's'}">${c}</span>` : ''}${s.notes ? html`<span class="sl-has-notes">Notes</span>` : ''}</span></button>
          ${S.editing ? html`<span class="sl-move"><button type="button" class="btn sm" data-move="${k}" data-to="${pos}" aria-label="Move ${u} ${k} earlier"${pos === 0 ? ' disabled' : ''}>←</button><button type="button" class="btn sm" data-move="${k}" data-to="${pos + 2}" aria-label="Move ${u} ${k} later"${pos === n - 1 ? ' disabled' : ''}>→</button></span>` : ''}
        </li>`;
      })}</ol>`);
    if (focusSel) { const f = $(focusSel, body); if (f) f.focus(); }
  }

  async function change(b, focusSel) {
    if (S.busy || !order) return;
    S.busy = true;
    try { S.st = await order.change({ ...b, expect: ord() }); }
    catch (e) {
      if (e && e.status === 409 && e.data && e.data.order) { S.st = e.data; toast('Someone changed the order meanwhile: this is the latest.'); }
      else toast((e && e.message) || 'The order couldn\'t be saved.', { error: true });
    } finally { S.busy = false; draw(focusSel); }
  }

  body.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.hasAttribute('data-sl-edit')) { S.editing = !S.editing; draw('[data-sl-edit]'); return; }
    if (t.hasAttribute('data-sl-log')) { S.log = !S.log; draw('[data-sl-log]'); return; }
    if (t.hasAttribute('data-sl-reset')) { change({ action: 'reset' }, '[data-sl-edit]'); return; }
    if (t.dataset.move) { const k = +t.dataset.move; const to = +t.dataset.to; change({ action: 'move', slide: k, to }, `[data-move="${k}"][aria-label*="${to < ord().indexOf(k) + 1 ? 'earlier' : 'later'}"]`); return; }
    if (t.dataset.slide && !S.editing) { const k = +t.dataset.slide; picked = true; close(); onPick(k); }
  });
  // Drag and drop (Change order): drop on a slide to take its place.
  body.addEventListener('dragstart', (e) => { const li = e.target.closest('[data-drag]'); if (!li) return; S.drag = +li.dataset.drag; li.classList.add('is-dragging'); try { e.dataTransfer.setData('text/plain', String(S.drag)); e.dataTransfer.effectAllowed = 'move'; } catch { /* ignore */ } });
  body.addEventListener('dragend', (e) => { const li = e.target.closest('[data-drag]'); if (li) li.classList.remove('is-dragging'); $$('.is-over', body).forEach((x) => x.classList.remove('is-over')); S.drag = null; });
  body.addEventListener('dragover', (e) => { const li = e.target.closest('[data-pos]'); if (!li || S.drag == null) return; e.preventDefault(); $$('.is-over', body).forEach((x) => x !== li && x.classList.remove('is-over')); li.classList.add('is-over'); });
  body.addEventListener('drop', (e) => { const li = e.target.closest('[data-pos]'); if (!li || S.drag == null) return; e.preventDefault(); const k = S.drag; S.drag = null; change({ action: 'move', slide: k, to: +li.dataset.pos }); });

  dlg.addEventListener('close', () => { if (!picked) onClose(); });
  draw();
  const cur = dlg.querySelector('.sl-tile.is-current') || dlg.querySelector('.sl-tile');
  if (cur) requestAnimationFrame(() => { cur.scrollIntoView({ block: 'nearest' }); cur.focus({ preventScroll: true }); });
  return { dlg, close };
}
