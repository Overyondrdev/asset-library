// The compare view (owner's request, Dec 2026: "better previews of the flyers on the page where you pick from one of
// the three drafts"): a curated collection that holds only flyers and documents (e.g. the US Education flyer design
// options) shows them side by side, large and uncropped at their true page ratio, instead of small tiles. Each option
// has its name, the Draft badge, "Show page 2", Open (the asset page) and Give feedback (about that option, so
// comments stay per option). Selecting a page enlarges it in an accessible lightbox (native <dialog>: focus trapped
// and returned, Escape closes; arrow keys or the buttons move between pages). README "Compare view".
import { $, $$, closeX, feedbackWidget, html, ICON, isDocument, openDialog, plural, render, STATUS_LABEL, thumbUrl } from './core.js';
import { countLabel } from './annotate.js';
import { assetPath as assetPathOf } from './verticals.js';

/** Does this list of assets get the compare view? Two to twelve flyers or documents, each with a preview. */
export const compareFits = (list) => list.length >= 2 && list.length <= 12 && list.every((a) => isDocument(a) && a.has_thumb);

/** The pages to show for an asset: its page images (kind 'page'), or its preview as page 1. */
function pagesOf(a) {
  if (a.pages && a.pages.length) return a.pages.map((p, i) => ({ src: `/files/f/${p.id}`, width: p.width || a.width, height: p.height || a.height, label: p.label || `Page ${i + 1}` }));
  return [{ src: `/files/a/${a.id}/preview?v=${a.v || ''}`, width: a.width, height: a.height, label: 'Page 1' }];
}
const optionLabel = (a) => `${a.title}${a.variant ? ` (${a.variant})` : ''}`;
const feedbackAttrs = (a) => html`data-yfb-open data-yfb-asset="${a.id}" data-yfb-asset-label="${a.title}${a.variant ? ` · ${a.variant}` : ''}"`;
// Thumbnails are 640 px on their longest side (the upload page's encode()): their width, for srcset (1x: the thumbnail
// is enough; 2x and the lightbox: the 2,048 px page image).
const thumbWidth = (p) => Math.round((640 * p.width) / Math.max(p.width, p.height || p.width));
const dims = (p) => (p.width && p.height ? html`width="${p.width}" height="${p.height}"` : '');

/** The compare grid for these assets (already sorted). */
export function compareHtml(list) {
  return html`<section class="compare" data-compare aria-labelledby="cmp-h">
    <div class="compare-head"><h2 id="cmp-h">Compare the ${plural(list.length, 'option')}</h2>
      <p class="muted">Select a page to see it full size. Open an option for its details, or give feedback on it.</p></div>
    <ol class="compare-grid" aria-label="Options">${list.map((a, i) => {
      const pages = pagesOf(a); const n = pages.length; const name = optionLabel(a);
      return html`<li class="cmp-card" data-card data-option="${a.id}">
        <div class="cmp-pages" data-preview>${pages.map((p, k) => html`<button type="button" class="cmp-page" data-zoom="${i}:${k}" ${k ? 'hidden' : ''} aria-label="Enlarge ${name}, page ${k + 1} of ${n}">
          <img src="${p.src}" ${k || !p.width ? '' : html`srcset="${thumbUrl(a)} ${thumbWidth(p)}w, ${p.src} ${p.width}w" sizes="(max-width: 700px) 92vw, 34vw"`} alt="${name}, page ${k + 1} of ${n}" ${dims(p)} loading="${k ? 'lazy' : 'eager'}" decoding="async" /></button>`)}</div>
        <div class="cmp-meta">
          <h3 class="cmp-title"><a href="${assetPathOf(a)}" data-link>${name}</a></h3>
          <p class="cmp-sub">${a.status !== 'published' ? html`<span class="pill warn">${STATUS_LABEL[a.status] || a.status}</span>` : ''}<span class="small muted">${plural(n, 'page')}</span><a class="cmp-comments" href="${assetPathOf(a)}" data-link data-cmp-comments hidden></a></p>
          <div class="cmp-actions">
            ${n > 1 ? html`<button type="button" class="btn sm" data-both aria-pressed="false">Show page 2</button>` : ''}
            <a class="btn sm primary" href="${assetPathOf(a)}" data-link aria-label="Open ${name}">Open</a>
            ${a.feedback_open ? html`<button type="button" class="btn sm" ${feedbackAttrs(a)} aria-label="Give feedback on ${name}">${ICON.chat} Give feedback</button>` : ''}
          </div>
        </div>
      </li>`;
    })}</ol>
  </section>`;
}

/**
 * Comment counts per option ("3 comments · 1 open"), for Brand admins and owners only: the feedback tool answers counts
 * only to people who see everyone's comments (scope 'all'); everyone else sees nothing here. Quietly skipped when the
 * feedback tool can't be reached.
 */
export async function showCommentCounts(root, list) {
  try {
    const fb = await feedbackWidget();
    if (!fb || typeof fb.commentCounts !== 'function') return;
    const r = await fb.commentCounts(list.map((a) => a.id));
    if (!r || r.scope !== 'all') return;
    for (const a of list) {
      const slot = $(`[data-option="${a.id}"] [data-cmp-comments]`, root);
      if (slot) { render(slot, html`${ICON.chat} ${countLabel(r.counts[a.id])}`); slot.hidden = false; }
    }
  } catch { /* the counts are a convenience */ }
}

/** Wire the compare view inside `root`: page-2 toggles and the lightbox. */
export function bindCompare(root, list) {
  showCommentCounts(root, list);
  root.addEventListener('click', (e) => {
    const both = e.target.closest('[data-both]');
    if (both) {
      const on = both.getAttribute('aria-pressed') !== 'true';
      both.setAttribute('aria-pressed', String(on));
      both.textContent = on ? 'Hide page 2' : 'Show page 2';
      $$('.cmp-page', both.closest('.cmp-card')).slice(1).forEach((b) => { b.hidden = !on; });
      return;
    }
    const z = e.target.closest('[data-zoom]');
    if (z) { const [i, k] = z.dataset.zoom.split(':').map(Number); lightbox(list, i, k); }
  });
}

/** Full-size view of one page, with the option's other pages a button (or arrow key) away. */
function lightbox(list, i, k) {
  const a = list[i]; const pages = pagesOf(a); const n = pages.length; const name = optionLabel(a);
  const { dlg } = openDialog(html`<div class="lb">
    <div class="dlg-head"><div><p class="eyebrow" data-lb-count></p><h2 id="lb-h">${name}</h2></div>${closeX}</div>
    <figure class="lb-fig"><img data-lb-img alt="" /></figure>
    <div class="lb-foot">
      ${n > 1 ? html`<button type="button" class="btn" data-lb-step="-1">Previous page</button><button type="button" class="btn" data-lb-step="1">Next page</button>` : ''}
      <span class="tb-spacer"></span>
      <a class="btn primary" href="${assetPathOf(a)}" data-link data-close aria-label="Open ${name}">Open</a>
    </div></div>`, { labelledBy: 'lb-h', className: 'lightbox' });
  const img = $('[data-lb-img]', dlg);
  const show = (to) => {
    k = (to + n) % n;
    const p = pages[k];
    img.src = p.src;
    img.alt = `${name}, page ${k + 1} of ${n}`;
    if (p.width && p.height) { img.width = p.width; img.height = p.height; }
    $('[data-lb-count]', dlg).textContent = `Page ${k + 1} of ${n}`;
  };
  show(k);
  dlg.addEventListener('click', (e) => { const s = e.target.closest('[data-lb-step]'); if (s) show(k + Number(s.dataset.lbStep)); });
  dlg.addEventListener('keydown', (e) => {
    if (n < 2 || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    show(k + (e.key === 'ArrowRight' ? 1 : -1));
  });
  return dlg;
}
