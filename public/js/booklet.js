// "Flip through" for booklets (a brochure's page images, e.g. 8 pages = front cover, three spreads, back cover): a
// full-screen dialog with two views, as a reader sees the printed piece (design handoff, 17 Dec 2026):
//   Brochure   turn the pages like a booklet: ‹ / ›, a click on the left or right half, ← / →, a swipe on a phone, or
//              the spread labels (Front cover, Pages 2–3 … Back cover) under it
//   All pages  every spread at once; selecting one opens it in Brochure
// The asset page offers it for 4+ page images in an even number (isBooklet) and opens it from #brochure / #all-pages.
// Images only (the page images the app already serves): no uploaded HTML ever runs. CSP-clean: sizes go through the
// CSSOM, never a style attribute.
import { $, $$, closeX, html, openDialog } from './core.js';

/** A booklet: at least 4 pages, an even number (covers + spreads). */
export const isBooklet = (pages) => Array.isArray(pages) && pages.length >= 4 && pages.length % 2 === 0;

/** Pages → spreads: [[1], [2, 3], …, [n]] (page numbers, 1-based). */
export function spreadsOf(n) {
  const out = [[1]];
  for (let p = 2; p < n; p += 2) out.push([p, p + 1]);
  out.push([n]);
  return out;
}
/** "Front cover", "Pages 2–3", …, "Back cover". */
export const spreadLabel = (s, n) => (s[0] === 1 ? 'Front cover' : s[0] === n ? 'Back cover' : `Pages ${s[0]}–${s[1]}`);

/**
 * Open the viewer. `pages`: [{ src, alt, width, height }] in page order; `view`: 'book' | 'all'.
 * Returns { dlg, close }.
 */
export function openBooklet({ title, pages, view = 'book', onView = () => {} }) {
  const n = pages.length;
  const spreads = spreadsOf(n);
  const ratio = (pages[0].width && pages[0].height) ? pages[0].width / pages[0].height : 528 / 816;
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const leaves = n / 2; // leaf i: front = page 2i+1, back = page 2i+2
  const face = (p, side) => html`<div class="bk-face ${side}"><img src="${pages[p - 1].src}" alt="${pages[p - 1].alt}" decoding="async" /></div>`;
  const { dlg, close } = openDialog(html`<div class="bk">
    <div class="dlg-head"><h2 id="bk-h">${title}</h2>${closeX}</div>
    <div class="bk-seg" role="group" aria-label="View">
      <button type="button" data-bkview="book" aria-pressed="true">Brochure</button>
      <button type="button" data-bkview="all" aria-pressed="false">All pages</button>
    </div>
    <div class="bk-bookview" data-bk-bookview>
      <div class="bk-desk" data-bk-desk>
        <div class="bk-book" data-bk-book>
          ${Array.from({ length: leaves }, (_, i) => html`<div class="bk-leaf" data-leaf="${i}">${face(2 * i + 1, 'front')}${face(2 * i + 2, 'back')}</div>`)}
          <button type="button" class="bk-hit l" data-bkgo="-1" aria-label="Previous page" tabindex="-1"></button>
          <button type="button" class="bk-hit r" data-bkgo="1" aria-label="Next page" tabindex="-1"></button>
        </div>
      </div>
      <div class="bk-bar">
        <button type="button" class="bk-nav" data-bkgo="-1" aria-label="Previous page">‹</button>
        <p class="bk-where" data-bk-where aria-live="polite"></p>
        <button type="button" class="bk-nav" data-bkgo="1" aria-label="Next page">›</button>
      </div>
      <div class="bk-dots" role="group" aria-label="Go to">${spreads.map((s, i) => html`<button type="button" data-bkspread="${i}">${spreadLabel(s, n)}</button>`)}</div>
    </div>
    <div class="bk-grid" data-bk-grid hidden>${spreads.map((s, i) => html`<div class="bk-grp">
      <button type="button" class="bk-pp" data-bkopen="${i}" aria-label="Open ${spreadLabel(s, n)}">${s.map((p) => html`<img src="${pages[p - 1].src}" alt="${pages[p - 1].alt}" loading="lazy" decoding="async" />`)}</button>
      <small>${spreadLabel(s, n)}</small></div>`)}</div>
  </div>`, { labelledBy: 'bk-h', className: 'booklet' });

  const book = $('[data-bk-book]', dlg);
  const desk = $('[data-bk-desk]', dlg);
  const leafEls = $$('[data-leaf]', dlg);
  if (reduce) book.classList.add('still');
  let at = 0; // spread index
  let mode = view === 'all' ? 'all' : 'book';
  let settle;

  function size() {
    if (mode !== 'book') return;
    const w = desk.clientWidth - 8;
    const h = Math.max(240, desk.getBoundingClientRect().height || window.innerHeight - 260);
    const pw = Math.max(80, Math.min(w / 2, h * ratio, 520));
    book.style.setProperty('--pw', `${pw}px`);
    book.style.setProperty('--ph', `${pw / ratio}px`);
    place();
  }
  function place() {
    leafEls.forEach((l, i) => { const t = i < at; l.classList.toggle('turned', t); l.style.zIndex = String(t ? 10 + i : 20 - i); });
    const pw = parseFloat(book.style.getPropertyValue('--pw')) || 0;
    book.style.transform = at === 0 ? `translateX(${-pw / 2}px)` : at === spreads.length - 1 ? `translateX(${pw / 2}px)` : 'none';
    // Only the faces showing are announced: the rest are hidden from screen readers.
    const showing = new Set(spreads[at]);
    leafEls.forEach((l, i) => {
      $('.front', l).setAttribute('aria-hidden', String(!showing.has(2 * i + 1)));
      $('.back', l).setAttribute('aria-hidden', String(!showing.has(2 * i + 2)));
    });
    $('[data-bk-where]', dlg).textContent = `${spreadLabel(spreads[at], n)} · ${at + 1} of ${spreads.length}`;
    $$('[data-bkgo="-1"]', dlg).forEach((b) => { b.disabled = at === 0; });
    $$('[data-bkgo="1"]', dlg).forEach((b) => { b.disabled = at === spreads.length - 1; });
    $$('[data-bkspread]', dlg).forEach((b, i) => b.setAttribute('aria-current', String(i === at)));
  }
  function go(k) {
    k = Math.max(0, Math.min(spreads.length - 1, k));
    if (k === at) return;
    const a = Math.min(at, k); const b = Math.max(at, k);
    at = k; place();
    // The leaves turning stay on top while they move, then settle into the stack.
    for (let i = a; i < b; i++) leafEls[i].style.zIndex = String(40 + (k > a ? i : b - i));
    clearTimeout(settle); settle = setTimeout(place, reduce ? 0 : 820);
  }
  function setView(v) {
    mode = v;
    $$('[data-bkview]', dlg).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.bkview === v)));
    $('[data-bk-bookview]', dlg).hidden = v !== 'book';
    $('[data-bk-grid]', dlg).hidden = v !== 'all';
    onView(v);
    if (v === 'book') requestAnimationFrame(size);
  }

  dlg.addEventListener('click', (e) => {
    const t = e.target.closest('[data-bkgo],[data-bkspread],[data-bkview],[data-bkopen]');
    if (!t) return;
    if (t.dataset.bkgo) go(at + Number(t.dataset.bkgo));
    else if (t.dataset.bkspread) go(Number(t.dataset.bkspread));
    else if (t.dataset.bkview) setView(t.dataset.bkview);
    else if (t.dataset.bkopen) { at = Number(t.dataset.bkopen); setView('book'); requestAnimationFrame(() => { place(); $('.bk-nav[data-bkgo="1"]', dlg).focus(); }); }
  });
  dlg.addEventListener('keydown', (e) => {
    if (mode !== 'book' || e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
  });
  let sx = null;
  desk.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
  desk.addEventListener('touchend', (e) => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx; sx = null;
    if (Math.abs(dx) > 40) go(at + (dx < 0 ? 1 : -1));
  });
  const ro = new ResizeObserver(() => size());
  ro.observe(desk);
  dlg.addEventListener('close', () => { ro.disconnect(); clearTimeout(settle); onView(''); });
  setView(mode);
  place();
  return { dlg, close };
}
