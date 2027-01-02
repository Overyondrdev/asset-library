// "All slides" for decks (owner, 21 Dec 2026: "a slide by slide view and a see all slides view which can be clicked on
// and then commented on"): a dialog with every slide in order, its number and how many open comments it has. Choosing
// a slide closes the dialog and shows it in the review viewer (one slide at a time, zoom, click to comment).
// Also brochures' All pages (owner, 23 Dec 2026: "view all pages and then clicking on a page should show the individual
// page"): unit 'Page', and onClose when the dialog closes without a choice.
// Slide order (owner, 23 Dec 2026): with `order` (the review's order, src/deckorder.js) the slides show in that order and
// can be dragged to a new place straight away (no mode to switch on; ← / → on a focused slide for the keyboard). The
// changes are shown and downloaded as the net result only: each moved slide's place in the upload and its place now.
// Slides keep their original numbers. Images only. CSP-clean: no style attributes.
import { $, $$, closeX, fmtDate, html, openDialog, render, toast } from './core.js';
import { changeLine, lastChange, orderChanges } from './review-export.js';

/** A deck with slides to page through: a deck-type asset with at least two page images. */
export const isDeck = (asset, pages) => !!asset && asset.type === 'deck' && Array.isArray(pages) && pages.length >= 2;

const BASE = 220; const ZMIN = 10; const ZMAX = 250;
const clampZ = (z) => Math.max(ZMIN, Math.min(ZMAX, Math.round(Number(z) || 100)));
function readZoom() { try { return clampZ(localStorage.getItem('slides.zoom') || 100); } catch { return 100; } }
function saveZoom(z) { try { localStorage.setItem('slides.zoom', String(z)); } catch { /* private mode */ } }

/**
 * Open All slides. `slides`: [{ src, alt }] in original order; `counts`: Map slide → open comments; `current`: the slide
 * shown in the viewer; `onPick(n)` gets the chosen slide (original number). `order`: { state, change(body) →
 * Promise<state>, onChange(state), download(kind) } for decks. Returns { dlg, close }.
 */
export function openSlides({ title, slides, counts = new Map(), current = 1, onPick = () => {}, onClose = () => {}, unit = 'Slide', portrait = false, order = null }) {
  const n = slides.length; const u = unit.toLowerCase();
  const S = { st: order ? order.state : null, busy: false, drag: null, changesOpen: false, zoom: readZoom() };
  const ord = () => (S.st && Array.isArray(S.st.order) && S.st.order.length === n ? S.st.order : Array.from({ length: n }, (_, i) => i + 1));
  const { dlg, close } = openDialog(html`<div class="sl">
    <div class="dlg-head"><h2 id="sl-h">${title}</h2>${closeX}</div>
    <div data-sl-body></div>
  </div>`, { labelledBy: 'sl-h', className: 'slides-all' });
  const body = $('[data-sl-body]', dlg);
  let picked = false;

  function draw(focusSel) {
    const o = ord(); const st = S.st; const canEdit = !!(st && st.can_edit);
    const changes = orderChanges(o); const last = lastChange(st);
    render(body, html`
      <div class="sl-bar">
        <p class="sl-help">All ${n} ${u}s${order ? ' in the review\'s order' : ''}. Choose one to see it on its own${canEdit ? `, or drag it to a new place` : ''}.</p>
        ${order && canEdit && changes.length ? html`<button type="button" class="btn sm ghost" data-sl-reset>Reset to the original order</button>` : ''}
      </div>
      <div class="sl-zoom" role="group" aria-label="Slide size">
        <label class="sl-zoom-l" for="sl-zr">Size</label>
        <button type="button" class="sl-zb" data-zstep="-1" aria-label="Smaller">−</button>
        <input id="sl-zr" type="range" min="${ZMIN}" max="${ZMAX}" step="1" value="${S.zoom}" data-zrange aria-valuetext="${S.zoom}%" />
        <button type="button" class="sl-zb" data-zstep="1" aria-label="Larger">+</button>
        <span class="sl-zn"><input type="number" class="input" min="${ZMIN}" max="${ZMAX}" step="5" value="${S.zoom}" data-znum aria-label="Size in percent" />%</span>
        <button type="button" class="btn sm" data-zfit title="Size the ${u}s so all of them fit">Fit all ${n}</button>
      </div>
      ${order && changes.length ? html`<details class="sl-changes" data-sl-changes${S.changesOpen ? ' open' : ''}>
        <summary><b>${changes.length} ${changes.length === 1 ? u : `${u}s`} moved</b>${last ? html` <span class="muted small">· last change by ${last.by}, ${fmtDate(last.at)}</span>` : ''}</summary>
        <ul>${changes.map((c) => html`<li>${changeLine(c, unit)}</li>`)}</ul>
        <p class="sl-dl small">Download the order changes: <button type="button" class="linkish" data-sl-dl="human">for people (.html)</button> · <button type="button" class="linkish" data-sl-dl="agent">for an agent (.md)</button></p>
      </details>` : ''}
      <ol class="sl-grid${portrait ? ' is-portrait' : ''}${canEdit ? ' can-drag' : ''}" data-sl-grid>${o.map((k, pos) => {
        const s = slides[k - 1]; const c = counts.get(k) || 0; const moved = k !== pos + 1;
        const label = `${unit} ${k}${moved ? `, now position ${pos + 1}` : ''} of ${n}${c ? `, ${c} open comment${c === 1 ? '' : 's'}` : ''}${s.notes ? ', has speaker notes' : ''}`;
        return html`<li class="sl-item" data-pos="${pos + 1}"${canEdit ? html` draggable="true" data-drag="${k}"` : ''}>
          <button type="button" class="sl-tile${k === current ? ' is-current' : ''}" data-slide="${k}" aria-label="${label}. Open it${canEdit ? '; Alt and the arrow keys move it' : ''}">
            <img src="${s.src}" alt="" loading="lazy" decoding="async" draggable="false" />
            <span class="sl-meta"><b>${pos + 1}</b>${moved ? html`<span class="sl-orig">${unit} ${k}</span>` : ''}${c ? html`<span class="sl-count" title="${c} open comment${c === 1 ? '' : 's'}">${c}</span>` : ''}${s.notes ? html`<span class="sl-has-notes">Notes</span>` : ''}</span></button>
        </li>`;
      })}</ol>`);
    applyZoom();
    if (focusSel) { const f = $(focusSel, body); if (f) f.focus(); }
  }

  // ---- zoom (owner, 23 Dec 2026: "a zoom so people can see the slides in different sizes … zoom all the way out and see
  // all the slides … a slider … type a number and fit to modal"). 100% = 220 px wide tiles; remembered in this browser.
  function applyZoom(fromNum = false) {
    const grid = $('[data-sl-grid]', body); if (!grid) return;
    const w = Math.round(BASE * S.zoom / 100);
    grid.style.setProperty('--sl-w', `${w}px`);
    grid.classList.toggle('is-small', w < 120);
    grid.classList.toggle('is-tiny', w < 70);
    const r = $('[data-zrange]', body); const num = $('[data-znum]', body);
    if (r && +r.value !== S.zoom) r.value = S.zoom;
    if (r) r.setAttribute('aria-valuetext', `${S.zoom}%`);
    if (num && !fromNum) num.value = S.zoom;
  }
  function setZoom(z, fromNum = false) { S.zoom = clampZ(z); saveZoom(S.zoom); applyZoom(fromNum); }
  /** The largest size at which every slide fits in the grid's area without scrolling. */
  function fitZoom() {
    const grid = $('[data-sl-grid]', body); if (!grid) return;
    const W = grid.clientWidth - 6; const H = grid.clientHeight - 6;
    const ratio = portrait ? 816 / 528 : 9 / 16;
    for (let w = Math.floor(BASE * ZMAX / 100); w >= Math.ceil(BASE * ZMIN / 100); w--) {
      const gap = w < 120 ? 8 : 14; const label = w < 70 ? 16 : w < 120 ? 20 : 30;
      const cols = Math.max(1, Math.floor((W + gap) / (w + gap))); const rows = Math.ceil(n / cols);
      if (rows * (w * ratio + label) + (rows - 1) * gap <= H) { setZoom(Math.floor((w / BASE) * 100)); return; }
    }
    setZoom(ZMIN);
  }
  body.addEventListener('input', (e) => {
    if (e.target.matches('[data-zrange]')) setZoom(+e.target.value);
    else if (e.target.matches('[data-znum]') && e.target.value !== '') { const z = +e.target.value; if (z >= ZMIN && z <= ZMAX) setZoom(z, true); }
  });
  body.addEventListener('change', (e) => { if (e.target.matches('[data-znum]')) { setZoom(+e.target.value || 100); e.target.value = S.zoom; } });

  async function change(b, focusSel) {
    if (S.busy || !order) return;
    S.busy = true;
    try { S.st = await order.change({ ...b, expect: ord() }); if (order.onChange) order.onChange(S.st); }
    catch (e) {
      if (e && e.status === 409 && e.data && e.data.order) { S.st = e.data; if (order.onChange) order.onChange(S.st); toast('Someone changed the order meanwhile: this is the latest.'); }
      else toast((e && e.message) || 'The order couldn\'t be saved.', { error: true });
    } finally { S.busy = false; draw(focusSel); }
  }

  // The change list stays closed unless someone opens it (owner, 23 Dec 2026), and stays as they left it.
  body.addEventListener('toggle', (e) => { if (e.target.matches && e.target.matches('[data-sl-changes]')) S.changesOpen = e.target.open; }, true);
  body.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.hasAttribute('data-sl-reset')) { change({ action: 'reset' }); return; }
    if (t.hasAttribute('data-zfit')) { fitZoom(); return; }
    if (t.dataset.zstep) { setZoom(S.zoom + (+t.dataset.zstep) * (S.zoom < 40 ? 5 : 10)); return; }
    if (t.dataset.slDl && order && order.download) { order.download(t.dataset.slDl, S.st); return; }
    if (t.dataset.slide) { const k = +t.dataset.slide; picked = true; close(); onPick(k); }
  });
  // Keyboard: Alt + arrow moves the focused slide one place.
  body.addEventListener('keydown', (e) => {
    const t = e.target.closest('[data-slide]');
    if (!t || !e.altKey || !S.st || !S.st.can_edit || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const k = +t.dataset.slide; const pos = ord().indexOf(k) + 1;
    const to = pos + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1);
    if (to >= 1 && to <= n) change({ action: 'move', slide: k, to }, `[data-slide="${k}"]`);
  });
  // Drag and drop: drop a slide on another to take its place.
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
