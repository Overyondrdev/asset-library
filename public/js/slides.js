// "All slides" for decks (owner, 21 Dec 2026: "a slide by slide view and a see all slides view which can be clicked on
// and then commented on"): a dialog with every slide in order, its number and how many open comments it has. Choosing
// a slide closes the dialog and shows it in the review viewer (one slide at a time, zoom, click to comment).
// Images only (the page images the app already serves). CSP-clean: no style attributes.
import { $$, closeX, html, openDialog } from './core.js';

/** A deck with slides to page through: a deck-type asset with at least two page images. */
export const isDeck = (asset, pages) => !!asset && asset.type === 'deck' && Array.isArray(pages) && pages.length >= 2;

/**
 * Open All slides. `slides`: [{ src, alt }] in order; `counts`: Map slide → open comments; `current`: the slide shown in
 * the viewer; `onPick(n)` gets the chosen slide (1-based). Returns { dlg, close }.
 */
// Also brochures' All pages (owner, 23 Dec 2026: "view all pages and then clicking on a page should show the individual
// page"): unit 'Page', and onClose when the dialog closes without a choice.
export function openSlides({ title, slides, counts = new Map(), current = 1, onPick = () => {}, onClose = () => {}, unit = 'Slide', portrait = false }) {
  const n = slides.length; const u = unit.toLowerCase();
  const { dlg, close } = openDialog(html`<div class="sl">
    <div class="dlg-head"><h2 id="sl-h">${title}</h2>${closeX}</div>
    <p class="sl-help">All ${n} ${u}s. Choose one to see it on its own.</p>
    <ol class="sl-grid${portrait ? ' is-portrait' : ''}">${slides.map((s, i) => {
      const c = counts.get(i + 1) || 0;
      const label = `${unit} ${i + 1} of ${n}${c ? `, ${c} open comment${c === 1 ? '' : 's'}` : ''}${s.notes ? ', has speaker notes' : ''}. Open it`;
      return html`<li><button type="button" class="sl-tile${i + 1 === current ? ' is-current' : ''}" data-slide="${i + 1}" aria-label="${label}">
        <img src="${s.src}" alt="" loading="lazy" decoding="async" />
        <span class="sl-meta"><b>${i + 1}</b>${c ? html`<span class="sl-count" title="${c} open comment${c === 1 ? '' : 's'}">${c}</span>` : ''}${s.notes ? html`<span class="sl-has-notes">Notes</span>` : ''}</span></button></li>`;
    })}</ol>
  </div>`, { labelledBy: 'sl-h', className: 'slides-all' });
  let picked = false;
  $$('[data-slide]', dlg).forEach((b) => b.addEventListener('click', () => { const k = +b.dataset.slide; picked = true; close(); onPick(k); }));
  dlg.addEventListener('close', () => { if (!picked) onClose(); });
  const cur = dlg.querySelector('.sl-tile.is-current') || dlg.querySelector('.sl-tile');
  if (cur) requestAnimationFrame(() => { cur.scrollIntoView({ block: 'nearest' }); cur.focus({ preventScroll: true }); });
  return { dlg, close };
}
