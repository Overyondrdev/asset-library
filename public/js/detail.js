// Asset pages: the large preview on brand backgrounds, "how to use it" guidance, rights, details, related assets and
// ONE download panel with choices that suit the asset (logos: format, size, background, colourway; photos: format and
// size; decks, flyers, video and other files: the file and any approved alternates; fonts: family ZIP, desktop or web
// font, web embed code), one Download button and a plain summary of what you'll get. Also on the page: Copy link,
// Add to my collection and Brand guidelines (a modal). No Manage button (owner, 8 Dec 2026: "I don't think Manage as a
// button is a useful option"): Brand admins and owners reach Manage asset from Review & manage, the menu, or the review's ⋯. Versions,
// extra files and managing the asset live in Manage asset (Brand admins and owners; js/manage.js manageAssetView). Drafts and items in review keep
// their review buttons in the status banner (the review queue). A draft open for feedback (README "Drafts open for
// feedback") shows a banner with a Feedback button, all its pages, and "Not approved for use yet" instead of downloads
// for everyone but Brand admins, owners and its uploader (the Worker enforces it: src/assets.js canDownload).
import {
  $, $$, addToMyCollection, api, ApiError, BACKGROUNDS, closeX, confirmDialog, copyText, debounce, devAs, fmtBytes, fmtDate,
  fmtLabel, hooks, html, ICON, invalidate, MAX_SIDE, openDialog, openGuidelines, render, saveBlob, showError, STAGE_BGS,
  startDownload, STATUS_LABEL, thumbUrl, toast, typeLabel, TYPES, bgClass, keyboardGrid, feedbackAsset, raw, siteFeedbackTab,
} from './core.js';
import { reviewVersionsFor } from './review-surface.js';
import { mountReview } from './review.js';
import { isBooklet, openBooklet } from './booklet.js';
import { isDeck, openSlides } from './slides.js';
import { assetPath, VERTICALS } from './verticals.js';
import { openHistory, openVersions } from './history.js';

const lines = (s) => String(s || '').split(/\n+/).map((x) => x.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);
export const fileUrl = (a, which, v, dl) => `/files/a/${a.id}/${which}?v=${v || a.current_version_id || ''}${dl ? '&dl=1' : ''}`;
const STAGE_LABEL = { checker: 'Transparent (checkerboard)' };

export async function assetView(main, id) {
  let d;
  try { d = await api(`assets/${id}`); } catch (e) {
    if (e instanceof ApiError && e.status === 404) return notAvailableView(main);
    throw e;
  }
  // The shareable address (/a/<id>/<slug>), whichever form of the link was opened; old links keep working.
  if (location.pathname !== d.share_path) history.replaceState(null, '', d.share_path + location.search + location.hash); // keeps ?comment=<id> (pinned comments)
  // Comments on this asset happen in its review viewer (js/review.js); the feedback widget is for the site itself, so its
  // tab steps aside here and "Feedback about this site" opens it (README "Asset review").
  feedbackAsset(null);
  // Every asset page has the review (owner, 8 Dec 2026): the site's feedback tab steps aside on all of them.
  if (d.asset.type === 'font') { siteFeedbackTab(false); return typeView(main, d); }
  const a = d.asset;
  const t = TYPES[a.type];
  const isLogo = a.type === 'logo' || a.is_vector;
  const bestStage = (a.best_on || []).map((b) => (b === 'off-black' ? 'black' : b)).find((b) => STAGE_BGS.includes(b));
  const view = { bg: isLogo ? bestStage || 'paper' : 'paper' };
  const sameFamily = d.related.filter((r) => r.same_family);
  const others = d.related.filter((r) => !r.same_family);
  const hasRights = a.credit || a.rights_holder || a.allowed_uses || a.rights_expires || a.people_note || a.contains_minors;
  // Every asset type gets the review viewer: its own pages or preview, or a drawn surface (js/review-surface.js).
  d.review = { project: 'assets', ...(d.review || {}), versions: await reviewVersionsFor(a, d, { typeLabel: t && t.one }) };
  const drawn = !!(d.review.versions[0] && d.review.versions[0].drawn);
  const reviewable = true;
  siteFeedbackTab(false);
  // Two layouts, by stage (owner, 23 Dec 2026: "When an asset is in review the review and view options are the most
  // important things to highlight but once it's approved and ready to use the view, download and rules options are far
  // more important than the comments"). Ready (published and downloadable): the viewer opens clean (no comment markers, the
  // Pan tool, comments panel closed) with Download, the rules and the rights beside it. In review: the viewer with its
  // comments panel is the page; the rules and details follow, and downloads say when they open.
  const ready = a.status === 'published' && d.can.download !== false;
  const stageLine = ready
    ? html`<div class="ap-stage is-ready" data-stage-line><span class="ap-pill">${ICON.check} Ready to use</span><span>Approved${a.published_at ? ` and published ${fmtDate(a.published_at)}` : ''}. Choose the file you need and follow its rules.</span></div>`
    : a.status === 'draft' && a.feedback_open
      ? html`<div class="ap-stage is-review" data-stage-line data-workflow data-feedback-draft><span class="ap-pill">${ICON.chat} In review</span><span>Click the spot on the design your comment is about. Downloads open once it's published.</span>
          ${workflowActions(d).length ? html`<span class="ap-stage-acts">${workflowActions(d).map(([k, l]) => html`<button type="button" class="btn sm" data-act="${k}">${l}</button>`)}</span>` : ''}</div>`
      : statusBanner(d);
  // The ways to see it (owner, 23 Dec 2026: show which one is being viewed; the default first, left to right; All pages
  // then a page shows that page on its own). The default is the viewer below; the others open over the page.
  const deck = isDeck(a, d.pages); const booklet = !deck && isBooklet(d.pages);
  const defaultView = deck ? 'one' : 'pages';
  const viewOpts = deck ? [
    ['one', '<rect x="3" y="5" width="18" height="11" rx="1"/><path d="M8 20h8"/>', 'Slide by slide'],
    ['all', '<rect x="3" y="4" width="8" height="5" rx="1"/><rect x="13" y="4" width="8" height="5" rx="1"/><rect x="3" y="11" width="8" height="5" rx="1"/><rect x="13" y="11" width="8" height="5" rx="1"/>', 'All slides'],
  ] : booklet ? [
    ['pages', '<rect x="6" y="3" width="12" height="18" rx="1"/><path d="M9 8h6M9 12h6M9 16h4"/>', 'Page by page'],
    ['all', '<rect x="3" y="4" width="7" height="7" rx="1"/><rect x="14" y="4" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>', 'All pages'],
    ['book', '<path d="M12 6c-2-1.3-5-2-8-2v14c3 0 6 .7 8 2 2-1.3 5-2 8-2V4c-3 0-6 .7-8 2z"/><path d="M12 6v14"/>', 'Booklet'],
  ] : [];
  const views = viewOpts.length ? html`<div class="ap-views" role="group" aria-label="How to view it">
      ${viewOpts.map(([v, path, label]) => html`<button type="button" class="ap-view" data-view="${v}" aria-pressed="${String(v === defaultView)}"><svg class="i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">${raw(path)}</svg>${label}</button>`)}
    </div>` : '';
  const head = html`<div class="title-row"><div class="title-main"><h1>${a.title}</h1>${a.variant && !sameFamily.length ? html`<span class="pill lichen">${a.variant}</span>` : ''}${a.featured ? html`<span class="pill dark">Featured</span>` : ''}</div>
        ${titleActions(d)}</div>
        ${stageLine}
        ${keyFacts(a, d)}
        ${familySwitch(d)}
        ${a.description ? html`<div class="ap-desc" data-desc><p class="lead">${a.description}</p><button type="button" class="linkish small" data-desc-more aria-expanded="false" hidden>Read more</button></div>` : ''}`;
  const stageBar = html`<div class="stage-bar">
          <div class="swatches" role="radiogroup" aria-label="Preview background">
            ${STAGE_BGS.map((k) => html`<button type="button" class="swatch ${k === 'checker' ? 'bg-checker' : ''}" role="radio" aria-checked="${String(view.bg === k)}" data-stagebg="${k}" ${k !== 'checker' ? html`data-bg="${BACKGROUNDS[k].hex}"` : ''} aria-label="${STAGE_LABEL[k] || BACKGROUNDS[k].label}" title="${STAGE_LABEL[k] || BACKGROUNDS[k].label}"></button>`)}
          </div>
          <span class="swatch-label" data-bglabel></span>
        </div>`;
  const viewer = html`${views}${deck ? html`<div class="ap-deck"><nav class="ap-thumbs" data-thumbs aria-label="Slides"></nav><div class="rv-host" data-rv-host></div></div>` : html`<div class="rv-host" data-rv-host></div>`}
      ${isDeck(a, d.pages) && hasNotes(d) ? html`<section class="sl-notes" data-sl-notes aria-labelledby="sl-notes-h"><h2 class="sl-notes-h" id="sl-notes-h">Speaker notes</h2><div data-sl-notes-body aria-live="polite"></div></section>` : ''}
      ${(d.pages && d.pages.length) || drawn ? '' : stageBar}`;
  const rules = a.use_when || a.dont_use ? html`<section class="card ap-rules" aria-labelledby="ap-rules-h"><h2 class="h3" id="ap-rules-h">${ready ? 'The rules' : 'How it will be used'}</h2>
      <h3 class="ap-rules-h">Use it for</h3>${lines(a.use_when).length ? html`<ul class="ap-list do">${lines(a.use_when).map((l) => html`<li>${ICON.check}<span>${l}</span></li>`)}</ul>` : html`<p class="muted small">No guidance yet.</p>`}
      <h3 class="ap-rules-h">Don't use it for</h3>${lines(a.dont_use).length ? html`<ul class="ap-list dont">${lines(a.dont_use).map((l) => html`<li>${ICON.x}<span>${l}</span></li>`)}</ul>` : html`<p class="muted small">No restrictions recorded.</p>`}
    </section>` : '';
  const rights = hasRights ? html`<section class="card rights ${a.contains_minors ? 'minors' : ''}" aria-labelledby="r-h"><h2 id="r-h" class="h3">Credit and usage rights</h2>
          <dl class="kv">
            ${a.credit ? html`<dt>Credit</dt><dd>${a.credit}</dd>` : ''}
            ${a.rights_holder ? html`<dt>Rights holder</dt><dd>${a.rights_holder}</dd>` : ''}
            ${a.allowed_uses ? html`<dt>Allowed uses</dt><dd>${a.allowed_uses}</dd>` : ''}
            <dt>Rights expire</dt><dd>${a.rights_expires ? html`${fmtDate(a.rights_expires)} ${a.expired ? html`<span class="pill danger">Expired</span>` : ''}` : 'No expiry recorded'}</dd>
          </dl>
          ${a.contains_minors ? html`<div class="note">${ICON.warn}<span><b>Contains students.</b> ${a.people_note || 'Check consent before any external use.'}</span></div>` : a.people_note ? html`<div class="note">${ICON.info}<span>${a.people_note}</span></div>` : ''}
        </section>` : '';
  const brand = html`${(a.best_on || []).length ? html`<section class="card" aria-labelledby="bo-h"><h2 id="bo-h" class="h3">Best on</h2>
          <div class="best-on">${a.best_on.map((b) => html`<span class="b"><span class="dot" data-bg="${BACKGROUNDS[b].hex}"></span>${BACKGROUNDS[b].label}</span>`)}</div></section>` : ''}
        ${isLogo ? html`<section class="card" aria-labelledby="cs-h"><h2 id="cs-h" class="h3">Clear space and minimum size</h2>
          <dl class="kv"><dt>Clear space</dt><dd>${a.clear_space && !/^see /i.test(a.clear_space) ? a.clear_space : guideButton()}</dd>
          <dt>Minimum size</dt><dd>${a.min_size && !/^see /i.test(a.min_size) ? a.min_size : guideButton()}</dd></dl></section>` : ''}
        ${(a.colors || []).length ? html`<section class="card" aria-labelledby="col-h"><h2 id="col-h" class="h3">Colour codes</h2><div class="colors">
          ${a.colors.map((c) => html`<div class="color"><span class="sw" data-bg="${c.hex || '#fff'}" aria-hidden="true"></span><div><b>${c.name}</b><div class="codes">
            ${[['HEX', c.hex], ['RGB', c.rgb], ['CMYK', c.cmyk], ['Pantone', c.pantone]].filter((x) => x[1]).map(([k, v]) => html`<button type="button" class="code-btn" data-copy="${v}" aria-label="Copy ${k} ${v}">${k} ${v}</button>`)}
            ${!c.cmyk && !c.pantone ? html`<span class="small muted">CMYK and Pantone: see the guidelines</span>` : ''}</div></div></div>`)}
        </div></section>` : ''}`;
  const feedbackLine = html`<p class="ap-fb small" data-fb-line>Spotted a problem with it? <button type="button" class="linkish" data-show-comments aria-expanded="false">Show comments</button></p>`;

  render(main, html`<div class="wrap ap ${ready ? 'ap-ready' : 'ap-review'}" data-view-root data-stage="${ready ? 'ready' : 'review'}">
    <ol class="crumbs" aria-label="Breadcrumb"><li><a href="/" data-link>Library</a></li>${t ? html`<li><a href="/c/${t.path}" data-link>${t.label}</a></li>` : ''}<li>${a.title}</li></ol>
    ${a.expired ? html`<div class="banner red" role="alert">${ICON.warn}<p><b>The usage rights for this asset expired on ${fmtDate(a.rights_expires)}.</b> Only Brand admins can see it. Don't use it until the rights are renewed.</p></div>` : ''}
    <div class="detail-head">${head}</div>
    ${ready ? html`<div class="ap-top">
        <div class="ap-main">${viewer}${feedbackLine}<div class="ap-more">${rights}${brand}${detailsCard(d)}</div></div>
        <aside class="ap-side" aria-label="Download and rules">
          <div class="dl" id="dl-panel" tabindex="-1" data-dl></div>
          ${rules}
        </aside>
      </div>`
    : html`${viewer}
      <div class="ap-top ap-after">
        <div class="ap-main">${rules}<div class="ap-more">${brand}${rights}${detailsCard(d)}</div></div>
        <aside class="ap-side" aria-label="Download"><div class="dl" id="dl-panel" tabindex="-1" data-dl></div></aside>
      </div>`}
    ${sameFamily.length ? html`<section class="section" aria-labelledby="fam-h"><div class="section-head"><h2 id="fam-h">${isLogo ? 'Other colours of this logo' : 'Other versions'}</h2></div>${relatedGrid(sameFamily)}</section>` : ''}
    ${others.length ? html`<section class="section" aria-labelledby="rel-h"><div class="section-head"><h2 id="rel-h">${a.type === 'photo' ? 'From the same shoot and collection' : 'Related'}</h2></div>${relatedGrid(others)}</section>` : ''}
  </div>`);
  const root = $('[data-view-root]', main);
  keyboardGrid(root);
  // The review viewer (js/review.js): click the asset to comment; threads, toolbar, versions, review state.
  // A deck's speaker notes (owner, 22 Dec 2026): under the viewer, for the slide being shown.
  const notesBody = $('[data-sl-notes-body]', root);
  let thumbsAt = 1; let drawThumbs = () => {};
  const showNotes = ({ page, total, notes, anyNotes }) => {
    if (page !== thumbsAt) { thumbsAt = page; drawThumbs(); }
    if (!notesBody) return;
    // Only a version whose slides carry notes shows the box (a later export may have none).
    notesBody.closest('[data-sl-notes]').hidden = !anyNotes;
    render(notesBody, html`<p class="sl-notes-where small muted">Slide ${page} of ${total}</p>${notes ? html`<div class="sl-notes-text">${notes.split('\n').map((l) => html`<p>${l}</p>`)}</div>` : html`<p class="sl-notes-none small muted">No speaker notes on this slide.</p>`}`);
  };
  // A deck's review order (src/deckorder.js), shared by the thumbnails, All slides, previous / next and the export.
  const deckOrder = { st: null };
  const rv = reviewable ? mountFor($('[data-rv-host]', root), d, {
    // The export carries a deck's slide order and its change log (src/deckorder.js).
    pageOrder: deck ? () => (deckOrder.st ? deckOrder.st.order : null) : null,
    slideOrder: a.type === 'deck' ? (versionId) => api(`assets/${a.id}/order?version=${encodeURIComponent(versionId || '')}`).catch(() => null) : null, onPage: showNotes, start: ready ? { panel: false, tool: 'hand', markup: false } : {}, onPanel: (open) => { const b = $('[data-show-comments]', root); if (b) { b.textContent = open ? 'Hide comments' : 'Show comments'; b.setAttribute('aria-expanded', String(open)); } } }) : null;
  // Show comments / Hide comments: every place that opens them also closes them (owner, 23 Dec 2026).
  $('[data-show-comments]', root)?.addEventListener('click', () => rv && (rv.commentsOpen() ? rv.closeComments() : rv.openComments()));
  // "Read more" only when the two-line summary is actually cut off.
  { const more = $('[data-desc-more]', root); const lead = $('[data-desc] .lead', root); if (more && lead) requestAnimationFrame(() => { more.hidden = lead.scrollHeight <= lead.clientHeight + 1; }); }
  $('[data-desc-more]', root)?.addEventListener('click', (e) => { const open = $('[data-desc]', root).classList.toggle('is-open'); e.currentTarget.setAttribute('aria-expanded', String(open)); e.currentTarget.textContent = open ? 'Show less' : 'Read more'; });
  // #review (Yondr Tasks' "Review in Asset Library"): straight to the review viewer.
  if (rv && location.hash === '#review') requestAnimationFrame(() => rv.root.scrollIntoView({ block: 'start' }));
  // Booklets (a brochure's pages): "View the interactive brochure" turns the pages like the printed piece
  // (js/booklet.js); #brochure and #all-pages open it straight away, and the address follows the view.
  // Decks (js/slides.js): Slide by slide is the review viewer below; All slides shows every slide, and choosing one opens
  // it in the viewer to comment. #all-slides opens it straight away; #slide-<n> opens a slide.
  if ((deck || booklet) && rv) {
    const n = d.pages.length; const unit = deck ? 'slide' : 'page';
    const tiles = d.pages.map((p, i) => ({ src: `/files/f/${p.id}`, alt: `${a.title}, ${unit} ${i + 1} of ${n}`, width: p.width, height: p.height, notes: !!p.notes }));
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const setHash = (h) => { try { history.replaceState(history.state, '', `${location.pathname}${location.search}${h}`); } catch { /* ignore */ } };
    const pressed = (v) => $$('[data-view]', root).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
    const toViewer = (k) => {
      pressed(defaultView);
      if (k) rv.goPage(k);
      const host = $('[data-rv-host]', root);
      if (host) host.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      setHash(k ? `#${unit}-${k}` : '');
    };
    // ---- a deck's thumbnails beside the slide-by-slide viewer (owner, 23 Dec 2026: drag and drop to reorder there too)
    async function loadOrder() { deckOrder.st = await api(`assets/${a.id}/order?version=${encodeURIComponent(a.current_version_id || '')}`).catch(() => null); orderChanged(deckOrder.st); }
    function changeOrder(body) { return api(`assets/${a.id}/order`, { method: 'POST', body: { version: deckOrder.st && deckOrder.st.version, ...body } }); }
    function orderChanged(st) { if (st) deckOrder.st = st; drawThumbs(); rv.orderChanged(); }
    const thumbsEl = $('[data-thumbs]', root);
    let tBusy = false; let tDrag = null;
    async function tMove(k, to, focus) {
      if (tBusy || !deckOrder.st) return; tBusy = true;
      try { orderChanged(await changeOrder({ action: 'move', slide: k, to, expect: deckOrder.st.order })); }
      catch (e) { if (e && e.status === 409 && e.data && e.data.order) { orderChanged(e.data); toast('Someone changed the order meanwhile: this is the latest.'); } else showError(e); }
      finally { tBusy = false; if (focus) $(`[data-tgo="${k}"]`, thumbsEl)?.focus(); }
    }
    drawThumbs = () => {
      if (!thumbsEl) return;
      const st = deckOrder.st; const o = st && st.order && st.order.length === n ? st.order : tiles.map((_, i) => i + 1);
      const canEdit = !!(st && st.can_edit); const moved = o.filter((k, i) => k !== i + 1).length;
      render(thumbsEl, html`<p class="ap-thumbs-h"><b>Slides</b>${moved ? html`<span class="pill warn">${moved} moved</span>` : ''}</p>
        <ol class="ap-tlist">${o.map((k, i) => html`<li${canEdit ? html` draggable="true" data-tdrag="${k}"` : ''} data-tpos="${i + 1}"${k === thumbsAt ? ' class="is-here"' : ''}>
          <button type="button" class="ap-thumb" data-tgo="${k}" aria-label="Slide ${k}${k !== i + 1 ? `, now position ${i + 1}` : ''} of ${n}${canEdit ? '. Drag to move, or Alt and the arrow keys' : ''}"${k === thumbsAt ? ' aria-current="true"' : ''}>
            <img src="${tiles[k - 1].src}" alt="" loading="lazy" decoding="async" draggable="false" /><span class="ap-tn">${i + 1}${k !== i + 1 ? html`<small>Slide ${k}</small>` : ''}</span></button></li>`)}</ol>`);
      const here = $('.is-here', thumbsEl); if (here) here.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    if (thumbsEl) {
      thumbsEl.addEventListener('click', (e) => { const b = e.target.closest('[data-tgo]'); if (b) rv.goPage(+b.dataset.tgo); });
      thumbsEl.addEventListener('keydown', (e) => {
        const b = e.target.closest('[data-tgo]'); if (!b || !e.altKey || !deckOrder.st || !deckOrder.st.can_edit || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        e.preventDefault(); const k = +b.dataset.tgo; const pos = deckOrder.st.order.indexOf(k) + 1; const to = pos + (e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1);
        if (to >= 1 && to <= n) tMove(k, to, true);
      });
      thumbsEl.addEventListener('dragstart', (e) => { const li = e.target.closest('[data-tdrag]'); if (!li) return; tDrag = +li.dataset.tdrag; li.classList.add('is-dragging'); try { e.dataTransfer.setData('text/plain', String(tDrag)); e.dataTransfer.effectAllowed = 'move'; } catch { /* ignore */ } });
      thumbsEl.addEventListener('dragend', (e) => { const li = e.target.closest('[data-tdrag]'); if (li) li.classList.remove('is-dragging'); $$('.is-over', thumbsEl).forEach((x) => x.classList.remove('is-over')); tDrag = null; });
      thumbsEl.addEventListener('dragover', (e) => { const li = e.target.closest('[data-tpos]'); if (!li || tDrag == null) return; e.preventDefault(); $$('.is-over', thumbsEl).forEach((x) => x !== li && x.classList.remove('is-over')); li.classList.add('is-over'); });
      thumbsEl.addEventListener('drop', (e) => { const li = e.target.closest('[data-tpos]'); if (!li || tDrag == null) return; e.preventDefault(); const k = tDrag; tDrag = null; tMove(k, +li.dataset.tpos); });
      drawThumbs(); loadOrder();
    }
    const all = async () => {
      pressed('all'); setHash(deck ? '#all-slides' : '#all-pages');
      const portrait = !!(tiles[0].width && tiles[0].height && tiles[0].height > tiles[0].width);
      // Decks: the review's slide order and its log (src/deckorder.js); if it can't be read, the original order.
      let order = null;
      if (deck) {
        if (!deckOrder.st) await loadOrder();
        if (deckOrder.st) order = { state: deckOrder.st, change: changeOrder, onChange: orderChanged, download: (kind, st) => rv.downloadOrder(kind, st) };
      }
      openSlides({ title: a.title, slides: tiles, unit: deck ? 'Slide' : 'Page', portrait, order, counts: rv.pageCounts(), current: rv.state.page, onPick: (k) => toViewer(k), onClose: () => { pressed(defaultView); setHash(''); } });
    };
    const book = () => {
      pressed('book');
      openBooklet({ title: a.title, pages: tiles, view: 'book', onView: (v) => { if (!v) { pressed(defaultView); setHash(''); } else setHash(v === 'all' ? '#brochure-spreads' : '#brochure'); } });
    };
    $$('[data-view]', root).forEach((b) => b.addEventListener('click', () => (b.dataset.view === 'all' ? all() : b.dataset.view === 'book' ? book() : toViewer(rv.state.page))));
    const m = /^#(?:slide|page)-(\d+)$/.exec(location.hash);
    if (location.hash === '#all-slides' || location.hash === '#all-pages') requestAnimationFrame(all);
    else if (booklet && /^#brochure/.test(location.hash)) requestAnimationFrame(book);
    else if (m && +m[1] >= 1 && +m[1] <= n) requestAnimationFrame(() => toViewer(+m[1]));
  }

  // Stage background
  const stage = $('[data-stage]', root);
  const setBg = (k) => {
    if (drawn || (!stage && !(rv && !(d.pages && d.pages.length)))) return; // page images (e.g. a two-page flyer) and drawn surfaces have no preview background
    view.bg = k;
    if (rv) rv.setBackground(`${isLogo ? 'is-vector ' : ''}${k === 'checker' ? 'bg-checker' : `bg-${k}`}`);
    else stage.className = `stage ${isLogo ? 'vector' : ''} ${k === 'checker' ? 'bg-checker' : `bg-${k}`}`;
    $$('[data-stagebg]', root).forEach((b) => { b.setAttribute('aria-checked', String(b.dataset.stagebg === k)); b.tabIndex = b.dataset.stagebg === k ? 0 : -1; });
    const fit = (a.best_on || []).includes(k) || (k === 'black' && (a.best_on || []).includes('off-black'));
    const label = $('[data-bglabel]', root);
    if (label) label.textContent = `${STAGE_LABEL[k] || BACKGROUNDS[k].label}${isLogo && (a.best_on || []).length ? (fit ? ' · recommended' : ' · not recommended for this colourway') : ''}`;
  };
  setBg(view.bg);
  const sw = $('.stage-bar [role=radiogroup]', root) || { addEventListener() {} };
  sw.addEventListener('click', (e) => { const b = e.target.closest('[data-stagebg]'); if (b) setBg(b.dataset.stagebg); });
  sw.addEventListener('keydown', (e) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const i = STAGE_BGS.indexOf(view.bg);
    const k = STAGE_BGS[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + STAGE_BGS.length) % STAGE_BGS.length];
    setBg(k); $(`[data-stagebg="${k}"]`, root).focus();
  });
  $$('[data-copy]', root).forEach((b) => b.addEventListener('click', () => copyText(b.dataset.copy, `${b.dataset.copy} copied`)));
  bindJump(root);
  bindPageActions(root, d);
  downloadPanel($('[data-dl]', root), d);
  // "Comment on this design" (drafts open for feedback): straight to the asset.
  root.addEventListener('click', (e) => {
    if (!e.target.closest('[data-rv-start]') || !rv) return;
    const c = $('[data-canvas]', rv.root);
    rv.root.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    if (c) c.focus({ preventScroll: true });
    toast('Click the spot on the design your comment is about (or drag over an area).');
  });
}

// ---------- shared bits of the asset page ----------
/** Every page of a multi-page file (e.g. both sides of a flyer), as images: viewable, not a download. */
function pagesView(d) {
  const a = d.asset; const n = d.pages.length;
  return html`<div class="pages" data-pages role="group" aria-label="${n} pages">${d.pages.map((p, i) => html`<figure class="page-fig">
    <img src="/files/f/${p.id}" alt="${a.title}, page ${i + 1} of ${n}" ${p.width ? html`width="${p.width}" height="${p.height}"` : ''} loading="${i ? 'lazy' : 'eager'}" decoding="async" />
    <figcaption class="small muted">${p.label || `Page ${i + 1}`} of ${n}</figcaption></figure>`)}</div>`;
}
function titleActions(d) {
  // Round icon buttons beside the title (UI kit: little text); each keeps its name for screen readers and as a tooltip.
  return html`<div class="title-actions">
    ${d.can && d.can.manage ? html`<button type="button" class="btn sm primary" data-manage aria-haspopup="dialog">${ICON.settings} Manage</button>` : ''}
    <button type="button" class="btn icon-only" data-copylink="${d.share_path || assetPath(d.asset)}" aria-label="Copy link" title="Copy link">${ICON.link}</button>
    <button type="button" class="btn icon-only" data-addmine aria-label="Add to my collection" title="Add to my collection">${ICON.bookmark}</button>
    <button type="button" class="btn icon-only" data-guidelines aria-label="Brand guidelines" title="Brand guidelines">${ICON.book}</button>
    ${d.version_list && d.version_list.length > 1 ? html`<button type="button" class="btn sm" data-versions>Versions (${d.version_list.length})</button>` : ''}
    ${d.can && d.can.publish ? html`<button type="button" class="btn sm" data-history>History</button>` : ''}
  </div>`;
}
const guideButton = () => html`<button type="button" class="link" data-guidelines>See the brand guidelines</button>`;
function bindPageActions(root, d) {
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-addmine]')) addToMyCollection(d.asset).catch(showError);
    if (e.target.closest('[data-guidelines]')) openGuidelines(d.asset);
    if (e.target.closest('[data-versions]')) openVersions(d);
    if (e.target.closest('[data-history]')) openHistory(d);
    // Owners (and asset managers) manage it right here (owner, 1 Jan 2027).
    if (e.target.closest('[data-manage]')) import('./manage-panel.js').then((m) => m.openManagePanel(d, { runWorkflow, workflowActions })).catch(showError);
  });
  const banner = $('[data-workflow]', root);
  if (banner) banner.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'edit') { (await import('./manage.js')).editAssetDialog(d, () => { invalidate(); hooks.route(); }); return; }
    runWorkflow(d, b.dataset.act, b);
  });
}
function bindJump(root) {
  const j = $('[data-jump]', root);
  if (j) j.addEventListener('click', (e) => {
    e.preventDefault();
    const panel = $('#dl-panel', root);
    panel.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    panel.focus({ preventScroll: true });
  });
}
function detailsCard(d) {
  const a = d.asset;
  return html`<section class="card" aria-labelledby="det-h"><h2 id="det-h" class="h3">Details</h2>
    <dl class="kv">
      <dt>Type</dt><dd>${typeLabel(a.type)}</dd>
      <dt>Verticals</dt><dd>${verticalsText(a)}</dd>
      ${d.version && a.type !== 'font' ? html`<dt>Original</dt><dd>${fmtLabel(d.version.original_type)} · ${fmtBytes(d.version.original_size)}${d.version.width ? ` · ${d.version.width} × ${d.version.height} px` : ''}</dd>` : ''}
      ${a.published_at ? html`<dt>Published</dt><dd>${fmtDate(a.published_at)}</dd>` : ''}
      ${d.collections.length ? html`<dt>Collections</dt><dd>${d.collections.map((c, i) => html`${i ? ', ' : ''}<a href="/collections/${c.slug}" data-link>${c.name}</a>`)}</dd>` : ''}
      ${d.tags.length ? html`<dt>Tags</dt><dd><details class="tags-fold"><summary>${d.tags.length === 1 ? '1 tag' : `${d.tags.length} tags`}</summary><div class="chips">${d.tags.map((tg) => html`<a class="chip" href="/search?tag=${encodeURIComponent(tg)}" data-link>${tg}</a>`)}</div></details></dd>` : ''}
      ${a.meta && a.meta.camera ? html`<dt>Camera</dt><dd>${a.meta.camera}</dd>` : ''}
      ${a.meta && a.meta.taken ? html`<dt>Taken</dt><dd>${fmtDate(a.meta.taken)}</dd>` : ''}
    </dl>
  </section>`;
}
export function verticalsText(a) {
  return a.universal ? 'Every vertical' : a.verticals.map((k) => VERTICALS[k].label).join(', ');
}

// ---------- the review queue on the page: drafts and items in review ----------
/** Buttons for the workflow this person may use on this asset. `manage`: also unpublish/archive/restore (Manage asset). */
export function workflowActions(d, { manage = false } = {}) {
  const a = d.asset; const c = d.can;
  const out = [];
  if (!manage && c.edit && (a.status === 'draft' || a.status === 'review')) out.push(['edit', 'Edit details']);
  if (c.submit) out.push(['submit', 'Submit for review']);
  if (c.withdraw && !c.publish) out.push(['withdraw', 'Withdraw']);
  // With "Require review before publishing" on (owner setting), drafts are submitted first; only In review is approved.
  // Drafts open for feedback are published from the review strip (owners, once Approved; README "Asset review").
  if (c.publish && !a.feedback_open && (a.status === 'review' || (a.status === 'draft' && !d.review_required))) out.push(['approve', 'Approve & publish']);
  if (c.publish && a.status === 'review') out.push(['return', 'Return to draft']);
  if (manage && c.archive && a.status === 'published') out.push(['unpublish', 'Unpublish']);
  if (manage && c.archive && a.status === 'archived') out.push(['restore', 'Restore to draft']);
  if (manage && c.archive && a.status !== 'archived') out.push(['archive', 'Archive']);
  return out;
}
function statusBanner(d) {
  const a = d.asset;
  if (a.status === 'published') return '';
  const acts = workflowActions(d);
  if (a.feedback_open) {
    return html`<div class="banner green" role="status" data-workflow data-feedback-draft>${ICON.info}<div class="banner-body">
      <p><b>Draft for review:</b> click anywhere on the design to comment on that spot.</p>
      <p class="small">Not available to download until it's published: every member of staff can see it and comment here.</p>
      <p class="chips"><button type="button" class="btn sm primary" data-rv-start>${ICON.chat} Comment on this design</button>${acts.map(([k, l]) => html`<button type="button" class="btn sm" data-act="${k}">${l}</button>`)}</p></div></div>`;
  }
  // Not live, and why (owner, 31 Dec 2026: "It needs to be clear that they are viewing unapproved and not live assets
  // and why"): what state it's in, who can see it, what happens next, and its latest change with the note.
  const ch = d.status_change;
  const by = ch ? html` <span class="small">(${ch.action === 'return' ? 'returned' : ch.action === 'unpublish' ? 'unpublished' : ch.action === 'submit' ? 'submitted' : ch.action === 'archive' ? 'archived' : ch.action === 'withdraw' ? 'withdrawn' : ch.action === 'create' ? 'uploaded' : ch.action} ${fmtDate(ch.at)}${ch.who ? ` by ${ch.who}` : ''})</span>` : '';
  const WHO = {
    review: `${(a.reviewers || []).length ? `Waiting for ${a.reviewers.map((e) => e.split('@')[0].replace(/[._-]+/g, ' ')).join(', ')} (who asked for it) to review it, then a Brand admin to approve it.` : 'Waiting for a Brand admin to approve it.'} Reviewers, contributors and Brand admins can see it; everyone else will once it’s approved. Nobody can download it until then.`,
    draft: 'Only its uploader and Brand admins can see it. It needs to be submitted and approved before anyone else sees it or downloads it.',
    archived: `Hidden from everyone but Brand admins.${d.can.manage ? ' Restore it in Manage.' : ''}`,
  };
  return html`<div class="banner warn-banner" role="status" data-workflow>${ICON.info}<div class="banner-body"><p><b>Not live: ${STATUS_LABEL[a.status].toLowerCase()}.</b>${by} ${WHO[a.status] || ''}</p>
    ${ch && ch.note ? html`<p class="small">Note: “${ch.note}”</p>` : ''}
    ${acts.length ? html`<p class="chips">${acts.map(([k, l]) => html`<button type="button" class="btn sm ${k === 'archive' ? 'danger' : ''}" data-act="${k}">${l}</button>`)}</p>` : ''}</div></div>`;
}
/** Ask what needs changing before returning an asset to draft. Resolves to the note ('' allowed), or null if cancelled. */
function returnNoteDialog(a) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const { dlg, close } = openDialog(html`<form class="dlg" data-return-form>
      <div class="dlg-head"><div><p class="eyebrow">Return to draft</p><h2>What needs changing?</h2></div>${closeX}</div>
      <p class="small muted">${a.created_by ? `${a.created_by} gets this note by email` : 'The uploader gets this note by email'} (when email is on) and can submit it again.</p>
      <div class="field"><label for="ret-note">Note <span class="muted">(optional)</span></label><textarea id="ret-note" class="input" name="note" maxlength="500" placeholder="e.g. Please add the photographer's credit and the rights expiry date."></textarea></div>
      <div class="dlg-foot"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Return to draft</button></div>
    </form>`, { label: 'Return to draft' });
    dlg.addEventListener('close', () => finish(null));
    dlg.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); const v = String(new FormData(e.target).get('note') || '').trim(); finish(v); close(); });
  });
}
export async function runWorkflow(d, action, btn) {
  const a = d.asset;
  try {
    if (action === 'archive' && !(await confirmDialog('Archive this asset?', 'It disappears from the library for everyone but Brand admins. Nothing is deleted; you can restore it later.', { ok: 'Archive', danger: true }))) return;
    let note = '';
    if (action === 'return') { note = await returnNoteDialog(a); if (note === null) return; }
    if (btn) btn.disabled = true;
    await api(`assets/${a.id}/status`, { method: 'POST', body: { action, note } });
    toast({ submit: 'Submitted for review.', approve: 'Published: everyone can see it now.', archive: 'Archived.', restore: 'Restored to draft.', unpublish: 'Unpublished (back to draft).', return: 'Returned to draft.', withdraw: 'Withdrawn.' }[action]);
    if (hooks.refreshHeader) hooks.refreshHeader();
    invalidate(); hooks.route();
  } catch (err) { showError(err); if (btn) btn.disabled = false; }
}

/** Mount the review viewer for an asset page (any type; README "Asset review"). */
/** Does any version of this deck have speaker notes on its slides? */
function hasNotes(d) { return ((d.review && d.review.versions) || []).some((v) => (v.pages || []).some((p) => p.notes)); }

function mountFor(host, d, extra = {}) {
  const a = d.asset;
  return mountReview(host, d, {
    ...extra,
    // Publish from the review (owners, once Approved; README "Asset review"): the approved version becomes the official asset.
    publishAsset: ({ version, forced }) => api(`assets/${a.id}/status`, { method: 'POST', body: { action: 'publish_review', version, forced } }),
    afterPublish: () => { invalidate(); if (hooks.refreshHeader) hooks.refreshHeader(); hooks.route(); },
    assetStatus: () => a.status,
  });
}

// ---------- links, "not available" ----------
/** A link to an asset the person can't open (archived, rights ended, not published, or not theirs): a clear page. */
function notAvailableView(main) {
  feedbackAsset(null);
  render(main, html`<div class="wrap"><div class="empty section na" data-not-available>
    <p class="eyebrow">Asset link</p><h1>This asset isn't available</h1>
    <p>The link may be out of date. The asset may have been archived, its usage rights may have ended, or it isn't published yet.</p>
    <p class="chips"><a class="btn primary" href="/" data-link>Browse the library</a><button type="button" class="btn" data-ask>Ask the brand team</button></p>
  </div></div>`);
  $('[data-ask]', main).addEventListener('click', () => hooks.request({ q: `The asset at ${location.href}`.slice(0, 300) }));
}
function relatedGrid(items) {
  return html`<ul class="grid compact" data-grid aria-label="Related assets">${items.map((r) => html`<li><a class="tile" href="${assetPath(r)}" data-link>
    <span class="badges">${r.status !== 'published' ? html`<span class="pill warn">${STATUS_LABEL[r.status]}</span>` : ''}</span>
    <div class="thumb ${r.is_vector || r.type === 'logo' ? `contain ${bgClass(r)}` : ''}"><img src="${thumbUrl(r)}" alt="" loading="lazy" /></div>
    <span class="meta"><span class="t">${r.title}</span><span class="s">${r.variant || typeLabel(r.type)}</span></span></a></li>`)}</ul>`;
}

// ---------- the download panel ----------
function outputSize(srcW, srcH, p) {
  if (!srcW || !srcH) return { width: p.w || 0, height: p.h || 0 };
  if (p.w && !p.h) return { width: p.w, height: Math.max(1, Math.round((srcH * p.w) / srcW)) };
  if (p.h && !p.w) return { width: Math.max(1, Math.round((srcW * p.h) / srcH)), height: p.h };
  if (p.fit === 'cover' || p.fit === 'pad') return { width: p.w, height: p.h };
  const s = Math.min(p.w / srcW, p.h / srcH);
  return { width: Math.max(1, Math.round(srcW * s)), height: Math.max(1, Math.round(srcH * s)) };
}
// Rough output size before downloading (exact once a size has been made before).
function estimate(w, h, fmt, q, vector) {
  const px = w * h;
  const jq = 0.08 + (q / 100) ** 3 * 0.45;
  const bpp = vector ? { png: 0.05, jpeg: 0.09, webp: 0.03, avif: 0.03 }[fmt] : { jpeg: jq, webp: jq * 0.72, avif: jq * 0.55, png: 1.9 }[fmt];
  return Math.round(px * (bpp || 0.4)) + 600;
}
const FMT_LABEL = { svg: 'SVG', png: 'PNG', jpeg: 'JPG', webp: 'WebP', avif: 'AVIF' };
const ALPHA = new Set(['png', 'webp', 'avif']);
const UNITS = { px: 'Pixels', in: 'Inches', mm: 'Millimetres' };
// Sizes that suit the kind of asset. pad: clear space (% of the shorter side) around a logo on a fixed canvas.
const LOGO_SIZES = [
  { id: 'small', label: 'Small', sub: '500 px wide', w: 500 },
  { id: 'medium', label: 'Medium', sub: '1000 px wide', w: 1000 },
  { id: 'large', label: 'Large', sub: '2000 px wide', w: 2000 },
  { id: 'social', label: 'Social square', sub: '1080 × 1080', w: 1080, h: 1080, pad: 18 },
  { id: 'slide', label: 'Slide', sub: '1920 × 1080', w: 1920, h: 1080, pad: 25 },
  { id: 'custom', label: 'Custom size', sub: 'Your width and height' },
];
const PHOTO_SIZES = [
  { id: 'web', label: 'Web', sub: '1600 px wide', w: 1600 },
  { id: 'social', label: 'Social square', sub: '1080 × 1080', w: 1080, h: 1080 },
  { id: 'story', label: 'Story', sub: '1080 × 1920', w: 1080, h: 1920 },
  { id: 'linkedin', label: 'LinkedIn', sub: '1200 × 627', w: 1200, h: 627 },
  { id: 'slide', label: 'Slide', sub: '1920 × 1080', w: 1920, h: 1080 },
  { id: 'email', label: 'Email header', sub: '600 px wide', w: 600 },
  { id: 'custom', label: 'Custom size', sub: 'Your width and height' },
];
const FMT_HINT = {
  svg: 'Vector: sharp at any size. For design tools, print and websites.',
  png: 'Keeps transparency. For slides, documents and graphics.',
  jpeg: 'Smallest for photos. Solid background, no transparency.',
  webp: 'Small and sharp for websites.',
  original: 'The file exactly as it was uploaded, at full resolution.',
};
const BG_CHOICES = ['transparent', 'white', 'paper', 'off-white', 'lichen', 'dark-green', 'off-black', 'black'];
const bgName = (hex) => (Object.values(BACKGROUNDS).find((b) => b.hex.toLowerCase() === String(hex).toLowerCase()) || {}).label || hex;

/** The key points at a glance (owner, 23 Dec 2026: the summary was too long for the key points): format and size, the
 * edition, the version and when it was published or updated, from the asset's details. */
function keyFacts(a, d) {
  const m = a.meta || {};
  const facts = [
    m.format || (d.version && d.version.width && a.type !== 'flyer' ? `${d.version.width} × ${d.version.height} px` : ''),
    m.language || '',
    m.version || '',
    a.status === 'published' ? '' : a.updated_at ? `Updated ${fmtDate(a.updated_at)}` : '', // published: the stage line says when
  ].filter(Boolean);
  return facts.length ? html`<ul class="ap-facts" aria-label="Key facts">${facts.map((f) => html`<li>${f}</li>`)}</ul>` : '';
}
/** The other members of the family (other colours of a logo, other language editions of a brochure), in the page head so
 * each one links to the others, drafts included (owner, 23 Dec 2026). */
function familySwitch(d) {
  const a = d.asset;
  const siblings = d.related.filter((r) => r.same_family && r.type === a.type);
  if (!siblings.length) return '';
  const dots = !!(a.is_vector || (a.colors || []).length);
  const dot = (hex) => (dots ? html`<span class="dot" data-bg="${hex || '#fff'}" aria-hidden="true"></span>` : '');
  // Which one you're looking at is filled and ticked (owner, 23 Dec 2026: "isn't clear which one I'm looking at").
  return html`<div class="ap-family" role="group" aria-labelledby="ap-fam-h"><span class="ap-label" id="ap-fam-h">${dots ? 'Colour' : 'Edition'}</span>
    <span class="ap-seg">
      <span class="ap-ed is-current" aria-current="page">${ICON.check}${dot((a.colors[0] || {}).hex)}${a.variant || a.title}<span class="sr"> (this one)</span></span>
      ${siblings.map((r) => html`<a class="ap-ed" href="${assetPath(r)}" data-link>${dot(r.hex)}${r.variant || r.title}</a>`)}
    </span>
  </div>`;
}
/**
 * One download panel. Kinds: 'logo' (a vector, rasterised in the browser), 'image' (resized by Cloudflare Images on the
 * server, through the cost guard), 'file' (downloaded as it is). Approved alternate files (Manage asset → Extra files)
 * are extra choices under Format.
 */
function downloadPanel(el, d) {
  const a = d.asset; const v = d.version;
  if (d.can.download === false) {
    // Not published yet (draft or in review): nobody downloads it, admins and owners included (owner, 8 Dec 2026). The
    // Worker refuses its files and resized copies too (src/assets.js canDownload). Feedback stays in the review.
    render(el, html`<div class="card dl-card" data-not-approved>
      <h2>Not available to download until it's published</h2>
      <p>It is still being reviewed. Leave your feedback on the design; once it is approved and published, it can be downloaded here.</p>
      <button type="button" class="btn primary block" data-rv-start>${ICON.chat} Comment on the design</button>
    </div>`);
    return;
  }
  const kind = a.is_vector ? 'logo' : d.render.server ? 'image' : 'file';
  const srcW = a.width || (v && v.width) || 0; const srcH = a.height || (v && v.height) || 0;
  const bestHex = ((a.best_on || []).map((b) => BACKGROUNDS[b]).find(Boolean) || BACKGROUNDS.white).hex.toLowerCase();
  const alts = d.files.filter((f) => f.kind !== 'font');
  const formats = [
    ...(kind === 'logo' ? [['png', 'PNG'], ['jpeg', 'JPG'], ['svg', 'SVG']] : kind === 'image' ? [['jpeg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP'], ['original', `Original ${fmtLabel(v && v.original_type)}`]] : v ? [['original', (a.meta && a.meta.original_label) || fmtLabel(v.original_type) || 'Original']] : []),
    ...alts.map((f) => [`f:${f.id}`, f.label]),
  ];
  const sizes = kind === 'logo' ? LOGO_SIZES : PHOTO_SIZES;
  const s = { use: null, more: false, pop: null, fmt: formats.length ? formats[0][0] : '', size: kind === 'logo' ? 'large' : 'web', w: '', h: '', unit: 'px', dpi: 300, lock: true, fit: 'contain', bg: 'transparent', q: 85, pad: 0, info: null, busy: false };
  const altOf = (id) => alts.find((f) => `f:${f.id}` === id);
  // Files with a stated purpose (owner, 23 Dec 2026: "explain to users which to download for what purpose and make it
  // clear so that nothing is used incorrectly"): each file says what it is for (meta.use) and what not to use it for
  // (meta.not); the main file's come from the asset (meta.original_use / original_not). Then the panel asks "Which file do
  // you need?" and lists them by purpose instead of by format.
  const purpose = (k) => {
    if (k === 'original') return { use: (a.meta && a.meta.original_use) || '', not: (a.meta && a.meta.original_not) || '' };
    const f = altOf(k);
    return { use: (f && f.meta && f.meta.use) || '', not: (f && f.meta && f.meta.not) || '' };
  };
  const guided = kind === 'file' && formats.some(([k]) => purpose(k).use);
  // A file's key details for its info popup (owner, 23 Dec 2026: "a mouse over and an info button that shows the details
  // of the file they are selecting"): what the file is (format, size, name, date) plus the specs stored with it
  // (meta.specs on an extra file, meta.original_specs on the asset for the main file: [label, value] pairs).
  const fileRows = (k) => {
    const rows = [];
    const add = (label, val) => { if (val && !rows.some((r) => r[0] === label)) rows.push([label, String(val)]); };
    const specs = (list) => (Array.isArray(list) ? list : []).forEach((r) => Array.isArray(r) && add(r[0], r[1]));
    if (k === 'original') {
      if (!v) return rows;
      add('Format', fmtLabel(v.original_type)); add('File size', fmtBytes(v.original_size));
      specs(a.meta && a.meta.original_specs);
      if ((d.pages || []).length > 1) add('Pages', d.pages.length);
      if (v.width) add((d.pages || []).length > 1 ? 'Page images' : 'Pixels', `${v.width.toLocaleString('en-US')} × ${v.height.toLocaleString('en-US')} px`);
      add('File name', v.original_name); add('Version', `v${v.version}`); add('Added', v.created_at ? fmtDate(v.created_at) : '');
    } else {
      const f = altOf(k); if (!f) return rows;
      add('Format', fmtLabel(f.type)); add('File size', fmtBytes(f.size));
      specs(f.meta && f.meta.specs); add('Details', f.meta && f.meta.note);
      add('File name', f.name); add('Added', f.created_at ? fmtDate(f.created_at) : '');
    }
    return rows;
  };
  const resizable = () => (kind === 'logo' && ['png', 'jpeg'].includes(s.fmt)) || (kind === 'image' && ['jpeg', 'png', 'webp'].includes(s.fmt));

  // What's it for? (owner, 31 Dec 2026: "When the user selects download they need to be given the options for what they
  // need to download. The danger here is that they download and print the wrong files with the wrong guidelines. We
  // want to give them the right file to make them successful.") Every download starts with the use; that picks the
  // file, format and size, says why and what not to do, and points to this asset's brand guidelines. The detailed
  // choices stay under "Change the file".
  const altMatch = (re) => alts.find((f) => re.test(`${f.label || ''} ${f.name || ''} ${(f.meta && f.meta.use) || ''}`));
  const printAlt = altMatch(/print|cmyk|press|eps|bleed|pantone/i);
  const screenAlt = altMatch(/web|screen|digital|email|rgb|online/i);
  const editAlt = altMatch(/editable|source|indesign|\.indd|illustrator|\.ai\b|figma|template|canva/i);
  const origIsPdf = !!(v && /pdf/i.test(v.original_type || ''));
  const inches = (px) => Math.round((px / 300) * 10) / 10;
  const NO_PRINT = 'Don’t send a PNG or JPG to a printer: they blur when enlarged and the colours shift.';
  const USES = kind === 'logo' ? [
    { id: 'print', label: 'Professional printing', sub: 'Printers, signs, banners, booths, merch', apply: () => applyFormat(printAlt ? `f:${printAlt.id}` : 'svg'),
      why: printAlt ? `${printAlt.label}: the brand team’s print file.` : 'SVG (vector): sharp at any size. It’s the file printers and sign makers need.', warn: `Send this file to the printer as it is. ${NO_PRINT} Use the CMYK or Pantone colours from the colour notes.` },
    { id: 'office', label: 'Office printer', sub: 'Letters and handouts printed in-house', apply: () => { applyFormat('png'); applySize('large'); s.bg = '#ffffff'; }, why: 'A large PNG on white: prints crisply on an office printer.' },
    { id: 'web', label: 'Website or email', sub: 'Web pages, newsletters, signatures', apply: () => { applyFormat('png'); applySize('medium'); s.bg = 'transparent'; }, why: 'A PNG 1,000 px wide with a transparent background: light and sharp on screens.' },
    { id: 'slides', label: 'Slides or documents', sub: 'Presentations, Word, Google Docs', apply: () => { applyFormat('png'); applySize('large'); s.bg = 'transparent'; }, why: 'A PNG 2,000 px wide with a transparent background: stays sharp on a projector.' },
    { id: 'social', label: 'Social media', sub: 'Profile pictures and posts', apply: () => { applyFormat('png'); applySize('social'); s.bg = bestHex; }, why: 'A 1080 × 1080 square on the background this logo is designed for, with clear space around it.' },
    { id: 'video', label: 'Video or motion', sub: 'Editing software, title cards', apply: () => { applyFormat('png'); applySize('large'); s.bg = 'transparent'; }, why: 'A large PNG with transparency. Motion designers may want the SVG instead (Change the file).' },
  ] : kind === 'image' ? [
    { id: 'print', label: 'Professional printing', sub: 'Brochures, posters, signs, booths', apply: () => applyFormat('original'),
      why: `The original, full-resolution file${srcW ? `: at 300 dpi it prints up to ${inches(srcW)} × ${inches(srcH)} in` : ''}.`, warn: 'Larger than that needs a higher-resolution file: ask the brand team. Don’t send a resized web copy to a printer.' },
    { id: 'office', label: 'Office printer', sub: 'Handouts printed in-house', apply: () => { applyFormat('jpeg'); applySize('custom'); s.w = Math.min(srcW || 3000, 3000); s.h = srcW && srcH ? Math.round((s.w * srcH) / srcW) : ''; }, why: 'A high-quality JPG up to 3,000 px wide: enough for a full page.' },
    { id: 'web', label: 'Website', sub: 'Web pages and blogs', apply: () => { applyFormat('jpeg'); applySize('web'); }, why: 'A JPG 1,600 px wide: sharp and quick to load.' },
    { id: 'email', label: 'Email', sub: 'Newsletters and email headers', apply: () => { applyFormat('jpeg'); applySize('email'); }, why: 'A JPG 600 px wide, the width email layouts use.' },
    { id: 'slides', label: 'Slides or documents', sub: 'Presentations and documents', apply: () => { applyFormat('jpeg'); applySize('slide'); }, why: 'A 1920 × 1080 JPG cropped around the focal point: fills a slide.' },
    { id: 'social', label: 'Social media', sub: 'Posts, stories, LinkedIn', apply: () => { applyFormat('jpeg'); applySize('social'); }, why: 'A 1080 × 1080 square cropped around the focal point. For a story or LinkedIn, pick that size under Change the file.' },
  ] : [
    { id: 'print', label: 'Printing', sub: 'Sending it to a printer or printing it out', apply: () => applyFormat(printAlt ? `f:${printAlt.id}` : 'original'),
      why: printAlt ? `${printAlt.label}: the brand team’s print-ready file.` : origIsPdf ? 'The original PDF. Ask the printer for a proof before they print.' : 'The original file.',
      warn: printAlt || origIsPdf ? 'Print it as it is: don’t resize, re-colour or edit it.' : 'There’s no print-ready file for this yet. Ask the brand team (Can’t find it?) before sending it to a printer.' },
    { id: 'screen', label: 'On screen', sub: 'Email, the web, sharing a link or a file', apply: () => applyFormat(screenAlt ? `f:${screenAlt.id}` : 'original'),
      why: screenAlt ? `${screenAlt.label}: made for screens.` : 'The original file.', warn: printAlt && !screenAlt ? 'Don’t send the print file by email: it’s large and its colours are for print.' : '' },
    ...(editAlt ? [{ id: 'edit', label: 'Editing it', sub: 'Changing the design (brand team and agencies)', apply: () => applyFormat(`f:${editAlt.id}`), why: `${editAlt.label}: the editable file.`, warn: 'Edits need the brand team’s approval before anything is used.' }] : []),
  ];
  const useOf = () => USES.find((u) => u.id === s.use) || null;

  const applySize = (id) => {
    s.size = id;
    const p = sizes.find((x) => x.id === id);
    if (id === 'custom') {
      const w = Math.min(srcW || 1200, 1200);
      s.w = w; s.h = srcW && srcH ? Math.round((w * srcH) / srcW) : ''; s.unit = 'px'; s.fit = 'contain'; s.pad = 0;
      return;
    }
    let w = p.w;
    if (kind === 'image' && !p.h && srcW && w > srcW) w = srcW; // don't upscale "Web"/"Email" beyond the original
    s.w = w; s.h = p.h || ''; s.unit = 'px';
    s.fit = p.h ? (kind === 'logo' ? 'pad' : 'cover') : 'contain';
    s.pad = kind === 'logo' ? p.pad || 0 : 0;
  };
  const applyFormat = (f) => {
    s.fmt = f;
    if (kind === 'logo') s.bg = f === 'jpeg' ? (s.bg === 'transparent' ? bestHex : s.bg) : s.bg;
    if (kind === 'image' && f === 'jpeg' && s.bg === 'transparent') s.bg = '#ffffff';
  };
  applySize(s.size);
  applyFormat(s.fmt);

  // Pixels the person asked for (inches and millimetres converted at the chosen dpi).
  const target = () => {
    const n = (x) => (x === '' || x == null ? null : Number(x));
    let w = n(s.w); let h = n(s.h);
    if (s.size === 'custom' && s.unit === 'in') { w = w ? Math.round(w * s.dpi) : null; h = h ? Math.round(h * s.dpi) : null; }
    if (s.size === 'custom' && s.unit === 'mm') { w = w ? Math.round((w / 25.4) * s.dpi) : null; h = h ? Math.round((h / 25.4) * s.dpi) : null; }
    return { w: w && w > 0 ? w : null, h: h && h > 0 ? h : null };
  };
  const params = () => {
    const t = target();
    const fit = t.w && t.h ? s.fit : 'contain';
    return { w: t.w, h: t.h, fit, fmt: s.fmt, q: s.q, bg: s.bg, pad: s.pad };
  };

  const fetchInfo = debounce(async () => {
    if (kind !== 'image' || !resizable()) return;
    const p = params();
    if (!p.w && !p.h) return;
    try {
      const info = await api(`assets/${a.id}/render?${qs(p, a)}&info=1`);
      s.info = { ...info, key: JSON.stringify(p) };
      renderSummary();
    } catch { /* the summary shows the estimate */ }
  }, 300);

  const radio = (group, value, label, sub, on, cls = 'opt') => html`<button type="button" class="${cls}" role="radio" aria-checked="${String(on)}" tabindex="${on ? '0' : '-1'}" data-${group}="${value}">${sub != null ? html`<b>${label}</b><span>${sub}</span>` : label}</button>`;

  const renderPanel = () => {
    const t = target();
    const both = t.w && t.h;
    const alt = altOf(s.fmt);
    const showBg = resizable() && (kind === 'logo' || (both && s.fit === 'pad'));
    const u = useOf();
    render(el, html`<div class="card dl-card">
      <h2>Download</h2>
      <div class="field"><span class="label" id="dl-use">What’s it for?</span><div class="presets dl-uses" role="radiogroup" aria-labelledby="dl-use">
        ${USES.map((x) => radio('use', x.id, x.label, x.sub, s.use === x.id, 'preset'))}</div></div>
      ${u ? html`<div class="dl-rec" data-rec><p><b>For ${u.label.toLowerCase()}:</b> ${u.why}</p>${u.warn ? html`<p class="warn">${u.warn}</p>` : ''}
        <p><button type="button" class="link" data-guidelines>Read the brand guidelines for using it</button></p></div>`
      : html`<p class="hint">Choose what it’s for, and you get the right file for it.</p>`}
      ${u ? html`<details class="dl-more" data-more ${s.more ? 'open' : ''}><summary>Change the file</summary>
      ${guided ? html`<div class="field"><span class="label" id="dl-fmt">Which file do you need?</span><div class="presets dl-files" role="radiogroup" aria-labelledby="dl-fmt">
        ${formats.map(([k, l], i) => html`<div class="dl-opt">${radio('fmt', k, l, purpose(k).use, s.fmt === k, 'preset')}
          <button type="button" class="dl-info" data-info="${k}" aria-expanded="${String(s.pop === k)}" aria-controls="dl-pop-${i}" aria-label="Details of ${l}" title="Details">${ICON.info}</button>
          <div class="dl-pop" id="dl-pop-${i}" role="tooltip"${s.pop === k ? ' data-open' : ''}><p class="dl-pop-h">${l}</p><dl class="kv">${fileRows(k).map(([kk, vv]) => html`<dt>${kk}</dt><dd>${vv}</dd>`)}</dl></div></div>`)}</div>
</div>` : ''}
      ${!guided && formats.length > 1 ? html`<div class="field"><span class="label" id="dl-fmt">Format</span><div class="seg" role="radiogroup" aria-labelledby="dl-fmt">
        ${formats.map(([k, l]) => radio('fmt', k, l, null, s.fmt === k, ''))}</div>
        <p class="hint">${alt ? `${fmtLabel(alt.type)} · ${fmtBytes(alt.size)}: an approved file from the brand team.` : FMT_HINT[s.fmt] || ''}</p></div>` : ''}
      ${resizable() ? html`<div class="field"><span class="label" id="dl-size">Size</span><div class="presets" role="radiogroup" aria-labelledby="dl-size">
        ${sizes.map((x) => radio('size', x.id, x.label, x.sub, s.size === x.id, 'preset'))}</div></div>` : ''}
      ${resizable() && s.size === 'custom' ? html`<fieldset class="custom"><legend class="sr">Custom size</legend>
        <div class="seg" role="radiogroup" aria-label="Units">${Object.entries(UNITS).map(([k, l]) => radio('unit', k, l, null, s.unit === k, ''))}</div>
        <div class="dims">
          <div class="field"><label for="dl-w">Width (${s.unit})</label><input id="dl-w" class="input" type="number" inputmode="decimal" min="1" step="${s.unit === 'px' ? 1 : 0.01}" value="${s.w}" data-dim="w" /></div>
          <button type="button" class="lock" data-lock aria-pressed="${String(s.lock)}" aria-label="Keep the original proportions" title="Keep the original proportions">${s.lock ? ICON.lock : ICON.unlock}</button>
          <div class="field"><label for="dl-h">Height (${s.unit})</label><input id="dl-h" class="input" type="number" inputmode="decimal" min="1" step="${s.unit === 'px' ? 1 : 0.01}" value="${s.h}" data-dim="h" /></div>
        </div>
        ${s.unit !== 'px' ? html`<div class="field"><label for="dl-dpi">Print resolution (dpi)</label><input id="dl-dpi" class="input" type="number" min="72" max="1200" value="${s.dpi}" data-dpi /><p class="hint">300 dpi is standard for print.${t.w ? ` That's ${t.w}${t.h ? ` × ${t.h}` : ''} pixels.` : ''}</p></div>` : html`<p class="hint">Leave one side empty to keep the proportions. Up to ${MAX_SIDE.toLocaleString('en-US')} px a side.</p>`}
      </fieldset>` : ''}
      ${showBg ? html`<div class="field"><span class="label" id="dl-bg">Background</span><div class="swatches" role="radiogroup" aria-labelledby="dl-bg">
        ${BG_CHOICES.filter((k) => k !== 'transparent' || ALPHA.has(s.fmt)).map((k) => {
          const val = k === 'transparent' ? 'transparent' : BACKGROUNDS[k].hex.toLowerCase();
          return html`<button type="button" class="swatch ${k === 'transparent' ? 'bg-checker' : ''}" role="radio" aria-checked="${String(s.bg === val)}" tabindex="${s.bg === val ? '0' : '-1'}" data-dlbg="${val}" ${k !== 'transparent' ? html`data-bg="${BACKGROUNDS[k].hex}"` : ''} aria-label="${k === 'transparent' ? 'Transparent' : BACKGROUNDS[k].label}" title="${k === 'transparent' ? 'Transparent' : BACKGROUNDS[k].label}"></button>`;
        })}</div></div>` : ''}
      ${resizable() ? html`<details class="finetune"><summary>Fine-tune</summary>
        ${both ? html`<div class="field"><span class="label" id="fit-l">Fit</span><div class="seg" role="radiogroup" aria-labelledby="fit-l">
          ${[['contain', 'Fit inside'], ['cover', 'Fill & crop'], ['pad', 'Pad with colour']].map(([k, l]) => radio('fit', k, l, null, s.fit === k, ''))}</div>
          <p class="hint">${s.fit === 'cover' ? (kind === 'logo' ? 'Fills the whole size; edges may be cut off.' : 'Fills the whole size, cropping around the focal point.') : s.fit === 'pad' ? 'Exactly this size, with the background colour around it.' : 'Keeps the whole image; one side may come out smaller.'}</p></div>` : ''}
        ${kind === 'logo' && (s.fit === 'pad' || !both) ? html`<div class="field"><label for="dl-pad">Clear space around the logo</label><div class="range"><input id="dl-pad" type="range" min="0" max="35" value="${s.pad}" data-pad /><output for="dl-pad">${s.pad}%</output></div></div>` : ''}
        ${['jpeg', 'webp'].includes(s.fmt) ? html`<div class="field"><label for="dl-q">Quality</label><div class="range"><input id="dl-q" type="range" min="40" max="100" value="${s.q}" data-q /><output for="dl-q">${s.q}</output></div></div>` : ''}
      </details>` : ''}
      </details>` : ''}
      <div class="summary" data-summary aria-live="polite"></div>
      <button type="button" class="btn primary block" data-download>${ICON.download} <span data-dllabel>Download</span></button>
      ${kind === 'file' && !v ? html`<p class="small muted section">No file yet.</p>` : ''}
      ${kind === 'file' && v && d.render.reason && /^image\//.test(v.original_type) ? html`<p class="small muted section">${d.render.reason}</p>` : ''}
    </div>`);
    renderSummary();
    fetchInfo();
  };

  const renderSummary = () => {
    const box = $('[data-summary]', el);
    if (!box) return;
    const btn = $('[data-download]', el); const label = $('[data-dllabel]', el);
    if (!s.use) { box.hidden = true; btn.disabled = true; label.textContent = 'Choose what it’s for'; return; }
    box.hidden = false;
    renderSummaryFor(box, btn, label);
  };
  const renderSummaryFor = (box, btn, label) => {
    const alt = altOf(s.fmt);
    // Files listed by purpose: their details are in each option's info popup, so no box here; the size is on the button.
    box.hidden = guided;
    if (alt) {
      render(box, html`<b>${alt.label}</b><br />${fmtLabel(alt.type)} · ${fmtBytes(alt.size)}`);
      label.textContent = `Download ${fmtLabel(alt.type)} · ${fmtBytes(alt.size)}`; btn.disabled = false; return;
    }
    if (s.fmt === 'original' || s.fmt === 'svg' || kind === 'file') {
      if (!v) { render(box, html`Nothing to download yet.`); btn.disabled = true; label.textContent = 'Download'; return; }
      const f = s.fmt === 'svg' ? 'SVG' : fmtLabel(v.original_type);
      render(box, html`<b>${f}</b> · ${s.fmt === 'svg' ? 'vector, any size' : v.width ? `${v.width.toLocaleString('en-US')} × ${v.height.toLocaleString('en-US')} px` : 'original file'} · ${fmtBytes(v.original_size)}`);
      label.textContent = `Download ${f} · ${fmtBytes(v.original_size)}`; btn.disabled = false; return;
    }
    const p = params();
    if (!p.w && !p.h) { render(box, html`Enter a width or a height.`); btn.disabled = true; return; }
    const o = outputSize(srcW, srcH, p);
    const tooBig = o.width > MAX_SIDE || o.height > MAX_SIDE;
    const up = kind === 'image' && srcW && (o.width > srcW || o.height > srcH);
    const info = s.info && s.info.key === JSON.stringify(p) ? s.info : null;
    const bytes = info && info.cached ? info.bytes : estimate(o.width, o.height, s.fmt, s.q, kind === 'logo');
    const bgText = kind === 'logo' ? (s.bg === 'transparent' ? 'transparent' : `on ${bgName(s.bg)}`) : p.fit === 'cover' ? 'cropped to fill' : p.fit === 'pad' ? `padded with ${bgName(s.bg)}` : '';
    render(box, html`<b data-summary-line>${[FMT_LABEL[s.fmt], `${o.width.toLocaleString('en-US')} × ${o.height.toLocaleString('en-US')} px`, bgText].filter(Boolean).join(' · ')}</b>
      <span class="small"> · ${info && info.cached ? `${fmtBytes(bytes)}, ready instantly` : `about ${fmtBytes(bytes)}`}</span>
      ${tooBig ? html`<span class="warn">Too large: keep each side at ${MAX_SIDE.toLocaleString('en-US')} px or less.</span>` : ''}
      ${up ? html`<span class="warn">Larger than the original (${srcW} × ${srcH}); it may look soft.</span>` : ''}
      ${info && info.capped ? html`<span class="warn">New sizes are paused this month (usage cap). Choose a size made before, or the original.</span>` : ''}`);
    btn.disabled = tooBig || !!(info && info.capped) || s.busy;
    label.textContent = s.busy ? 'Preparing…' : `Download ${FMT_LABEL[s.fmt]}`;
  };

  const doDownload = async () => {
    const alt = altOf(s.fmt);
    if (alt) { startDownload(`/files/f/${alt.id}?dl=1`); return; }
    if (s.fmt === 'original' || s.fmt === 'svg' || kind === 'file') { startDownload(fileUrl(a, 'original', null, true)); return; }
    const p = params();
    const o = outputSize(srcW, srcH, p);
    const preset = s.size === 'custom' ? null : (sizes.find((x) => x.id === s.size) || {}).label;
    s.busy = true; renderSummary();
    try {
      if (kind === 'logo') {
        const blob = await rasterize(fileUrl(a, 'original'), srcW || 1000, srcH || 250, p, o, a);
        const ext = blob.type === 'image/png' && s.fmt !== 'png' ? 'png' : { png: 'png', jpeg: 'jpg' }[s.fmt];
        if (blob.type === 'image/png' && s.fmt !== 'png') toast('Your browser can\'t make that format here, so you got a PNG.');
        saveBlob(blob, `${slug(a.title)}${a.variant ? `-${slug(a.variant)}` : ''}-${o.width}x${o.height}.${ext}`);
        api('downloads', { method: 'POST', body: { asset_id: a.id, kind: preset ? 'preset' : 'custom', preset, format: s.fmt, width: o.width, height: o.height, bytes: blob.size } }).catch(() => {});
      } else {
        const h = {};
        if (devAs()) h['x-dev-email'] = devAs();
        const res = await fetch(`/api/assets/${a.id}/render?${qs(p, a)}${preset ? `&preset=${encodeURIComponent(preset)}` : ''}`, { headers: h, credentials: 'same-origin' });
        if (!res.ok) { const j = await res.json().catch(() => ({})); throw new ApiError(res.status, j.error || 'This size couldn\'t be made.', j); }
        const blob = await res.blob();
        const cd = res.headers.get('content-disposition') || '';
        const m = cd.match(/filename\*=UTF-8''([^;]+)/);
        saveBlob(blob, m ? decodeURIComponent(m[1]) : `${slug(a.title)}-${o.width}x${o.height}.${s.fmt === 'jpeg' ? 'jpg' : s.fmt}`);
        s.info = { cached: true, bytes: blob.size, key: JSON.stringify(p) };
      }
      toast('Downloaded. It\'s in My downloads too.');
    } catch (e) {
      showError(e);
      if (e.data && e.data.capped) hooks.refreshHeader && hooks.refreshHeader();
    } finally { s.busy = false; renderSummary(); }
  };

  const refocus = (sel) => { const n = $(sel, el); if (n) n.focus(); };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.use) { s.use = b.dataset.use; s.pop = null; useOf().apply(); renderPanel(); refocus(`[data-use="${s.use}"]`); return; }
    if (b.dataset.info) { s.pop = s.pop === b.dataset.info ? null : b.dataset.info; renderPanel(); refocus(`[data-info="${b.dataset.info}"]`); return; }
    if (b.dataset.fmt) { s.pop = null; applyFormat(b.dataset.fmt); renderPanel(); refocus(`[data-fmt="${s.fmt}"]`); }
    if (b.dataset.size) { applySize(b.dataset.size); renderPanel(); refocus(`[data-size="${s.size}"]`); }
    if (b.dataset.unit) { s.unit = b.dataset.unit; s.w = ''; s.h = ''; renderPanel(); refocus('#dl-w'); }
    if (b.hasAttribute('data-lock')) { s.lock = !s.lock; renderPanel(); refocus('[data-lock]'); }
    if (b.dataset.fit) { s.fit = b.dataset.fit; if (s.fit === 'pad' && s.bg === 'transparent' && !ALPHA.has(s.fmt)) s.bg = '#ffffff'; renderPanel(); $('details.finetune', el).open = true; refocus(`[data-fit="${s.fit}"]`); }
    if (b.dataset.dlbg) { s.bg = b.dataset.dlbg; renderPanel(); refocus(`[data-dlbg="${s.bg}"]`); }
    if (b.hasAttribute('data-download')) doDownload();
  });
  // "Change the file" stays open across redraws once someone opens it.
  el.addEventListener('toggle', (e) => { if (e.target.matches && e.target.matches('[data-more]')) s.more = e.target.open; }, true);
  // Radio groups: arrow keys move the choice (roving tabindex). Escape closes an open file-details popup.
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (s.pop || e.target.closest('[data-info]'))) { const k = s.pop || e.target.closest('[data-info]').dataset.info; s.pop = null; renderPanel(); refocus(`[data-fmt="${k}"]`); return; }
    const b = e.target.closest('[role=radio]');
    if (!b || !['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const all = $$('[role=radio]', b.closest('[role=radiogroup]')); const i = all.indexOf(b);
    all[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].click();
  });
  el.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.dim) {
      s[t.dataset.dim] = t.value;
      if (s.lock && srcW && srcH && t.value !== '') {
        const other = t.dataset.dim === 'w' ? 'h' : 'w';
        const val = Number(t.value);
        s[other] = other === 'h' ? round(val * srcH / srcW, s.unit) : round(val * srcW / srcH, s.unit);
        const oi = $(`#dl-${other}`, el); if (oi) oi.value = s[other];
      }
      renderSummary(); fetchInfo();
    }
    if (t.hasAttribute('data-dpi')) { s.dpi = Math.min(1200, Math.max(72, Number(t.value) || 300)); renderSummary(); fetchInfo(); }
    if (t.hasAttribute('data-q')) { s.q = Number(t.value); t.nextElementSibling.textContent = s.q; renderSummary(); fetchInfo(); }
    if (t.hasAttribute('data-pad')) { s.pad = Number(t.value); t.nextElementSibling.textContent = `${s.pad}%`; }
  });
  renderPanel();
}
const round = (n, unit) => (unit === 'px' ? Math.round(n) : Math.round(n * 100) / 100);
const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').slice(0, 60) || 'asset';
function qs(p, a) {
  const o = new URLSearchParams();
  if (p.w) o.set('w', p.w);
  if (p.h) o.set('h', p.h);
  o.set('fit', p.fit); o.set('fmt', p.fmt);
  if (p.fmt !== 'png') o.set('q', p.q);
  if (p.bg && (p.fit === 'pad' || p.fmt === 'jpeg') && p.bg !== 'transparent') o.set('bg', p.bg);
  if (p.fit === 'cover') { o.set('fx', a.focal_x ?? 0.5); o.set('fy', a.focal_y ?? 0.5); }
  return o.toString();
}

/** Rasterise a vector (SVG) in the browser: exact pixels, transparent or brand-colour background. */
async function rasterize(url, srcW, srcH, p, o, a) {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  const W = o.width; const H = o.height;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const mime = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }[p.fmt];
  const bg = p.bg && p.bg !== 'transparent' ? p.bg : p.fmt === 'jpeg' ? '#ffffff' : null;
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H); }
  const padPx = p.fit === 'cover' ? 0 : (Math.min(W, H) * (p.pad || 0)) / 100;
  let s;
  if (p.fit === 'cover' && p.w && p.h) s = Math.max(W / srcW, H / srcH);
  else s = Math.min((W - 2 * padPx) / srcW, (H - 2 * padPx) / srcH);
  const dw = srcW * s; const dh = srcH * s;
  const fx = p.fit === 'cover' ? (a.focal_x ?? 0.5) : 0.5; const fy = p.fit === 'cover' ? (a.focal_y ?? 0.5) : 0.5;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (W - dw) * fx, (H - dh) * fy, dw, dh);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Your browser couldn\'t make this image. Try a smaller size.'))), mime, p.q / 100));
}

// ---------- typography ----------
const SAMPLE = 'Be Here Now';
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 &@#%?!.,:;’“”()-–—/€$£';
async function typeView(main, d) {
  const a = d.asset;
  const fam = `yal-${a.id}`;
  const cssFamily = (a.meta && a.meta.css_family) || a.title;
  const weights = d.files.filter((f) => f.kind === 'font' && f.meta && f.meta.weight).sort((x, y) => (x.meta.weight - y.meta.weight) || String(x.meta.style).localeCompare(String(y.meta.style)));
  const uniqueW = [...new Set(weights.map((f) => f.meta.weight))];
  const hasItalic = weights.some((f) => f.meta.style === 'italic');
  const t = { text: SAMPLE, size: 72, weight: uniqueW.includes(a.meta && a.meta.display_weight) ? a.meta.display_weight : uniqueW.includes(400) ? 400 : uniqueW[0] || 400, italic: false, dark: false, all: false };
  render(main, html`<div class="wrap" data-view-root>
    <ol class="crumbs" aria-label="Breadcrumb"><li><a href="/" data-link>Library</a></li><li><a href="/c/typography" data-link>Typography</a></li><li>${a.title}</li></ol>
    ${statusBanner(d)}
    <section class="type-hero" aria-labelledby="th-h">
      <span class="aa" data-ff="'${fam}', '${cssFamily}', serif" data-fw="${t.weight}" aria-hidden="true">Aa</span>
      <div><p class="eyebrow">Typeface</p><h1 id="th-h" class="name" data-ff="'${fam}', '${cssFamily}', serif">${a.title}</h1>${a.description ? html`<p class="lead">${a.description}</p>` : ''}
        ${titleActions(d)}</div>
    </section>
    <section class="section rv-font" aria-label="Comments on this typeface"><div class="rv-host" data-rv-host><p class="muted small">Loading the specimen for comments…</p></div></section>
    <a class="btn block jump-dl" href="#dl-panel" data-jump>${ICON.download} Download options</a>
    <div class="detail section">
      <div>
        <section class="card tester" aria-labelledby="tt-h"><h2 id="tt-h">Try it</h2>
          <div class="field"><label for="tt-text">Your text</label><input id="tt-text" class="input tester-input" value="${t.text}" maxlength="300" data-tt-text /></div>
          <div class="tester-controls">
            <div class="range"><label for="tt-size" class="small">Size</label><input id="tt-size" type="range" min="12" max="200" value="${t.size}" data-tt-size /><output for="tt-size">${t.size}px</output></div>
            <div class="seg" role="radiogroup" aria-label="Weight">${uniqueW.map((w) => html`<button type="button" role="radio" aria-checked="${String(t.weight === w)}" data-tt-weight="${w}">${w}</button>`)}</div>
            ${hasItalic ? html`<button type="button" class="chip" aria-pressed="false" data-tt-italic>Italic</button>` : ''}
            <button type="button" class="chip" aria-pressed="false" data-tt-dark>Dark background</button>
            <button type="button" class="chip" aria-pressed="false" data-tt-all>All weights</button>
          </div>
          <div class="tester-out" data-tt-out aria-live="polite"></div>
        </section>
        <div class="guide">
          <div class="card do"><h3>${ICON.check} Use it for…</h3>${lines(a.use_when).length ? html`<ul>${lines(a.use_when).map((l) => html`<li>${ICON.check}<span>${l}</span></li>`)}</ul>` : html`<p class="muted">No guidance yet.</p>`}</div>
          <div class="card dont"><h3>${ICON.x} Avoid…</h3>${lines(a.dont_use).length ? html`<ul>${lines(a.dont_use).map((l) => html`<li>${ICON.x}<span>${l}</span></li>`)}</ul>` : html`<p class="muted">No guidance yet.</p>`}</div>
        </div>
        <section class="card section" aria-labelledby="gl-h2"><h2 id="gl-h2" class="h3">Characters</h2><p class="glyphs" data-ff="'${fam}', '${cssFamily}', serif" data-fw="${t.weight}">${GLYPHS}</p></section>
        ${detailsCard(d)}
      </div>
      <aside class="dl" aria-label="Download" id="dl-panel" tabindex="-1" data-dl></aside>
    </div>
  </div>`);
  const root = $('[data-view-root]', main);
  const out = $('[data-tt-out]', root);
  const draw = () => {
    out.classList.toggle('dark', t.dark);
    const ws = t.all ? uniqueW : [t.weight];
    render(out, html`${ws.map((w) => html`<div class="tester-line"><small>${a.title} ${w}${t.italic ? ' italic' : ''} · ${t.size}px</small><span data-ff="'${fam}', '${cssFamily}', serif" data-fw="${w}" data-fs="${t.size}px" data-fst="${t.italic ? 'italic' : 'normal'}">${t.text || SAMPLE}</span></div>`)}`);
  };
  draw();
  root.addEventListener('input', (e) => {
    if (e.target.matches('[data-tt-text]')) { t.text = e.target.value; draw(); }
    if (e.target.matches('[data-tt-size]')) { t.size = Number(e.target.value); e.target.nextElementSibling.textContent = `${t.size}px`; draw(); }
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.ttWeight) { t.weight = Number(b.dataset.ttWeight); $$('[data-tt-weight]', root).forEach((x) => x.setAttribute('aria-checked', String(x === b))); $('.glyphs', root).style.fontWeight = t.weight; $('.aa', root).style.fontWeight = t.weight; draw(); }
    if (b.hasAttribute('data-tt-italic')) { t.italic = !t.italic; b.setAttribute('aria-pressed', String(t.italic)); draw(); }
    if (b.hasAttribute('data-tt-dark')) { t.dark = !t.dark; b.setAttribute('aria-pressed', String(t.dark)); draw(); }
    if (b.hasAttribute('data-tt-all')) { t.all = !t.all; b.setAttribute('aria-pressed', String(t.all)); draw(); }
  });
  bindJump(root);
  bindPageActions(root, d);
  fontPanel($('[data-dl]', root), d, { weights, cssFamily });
  // Load the family's weights from the library (same origin) for the tester; redraw as they arrive.
  await Promise.all(weights.map((f) => {
    const face = new FontFace(fam, `url(/files/f/${f.id})`, { weight: String(f.meta.weight), style: f.meta.style || 'normal', display: 'swap' });
    document.fonts.add(face);
    return face.load().catch(() => {});
  }));
  draw();
  // The review: comments on the typeface's specimen, drawn in the font itself (js/review-surface.js).
  d.review = { project: 'assets', ...(d.review || {}), versions: await reviewVersionsFor(a, d, { family: fam }) };
  const host = $('[data-rv-host]', root);
  if (host && host.isConnected) mountFor(host, d);
}

/** The font download panel: whole family (ZIP), a desktop font, a web font (WOFF2) or the web embed code. */
function fontPanel(el, d, { weights, cssFamily }) {
  const a = d.asset;
  const zip = d.files.find((f) => f.kind === 'zip');
  const desktop = d.files.filter((f) => f.kind === 'format');
  const licence = d.files.find((f) => /licen[cs]e|ofl/i.test(`${f.label} ${f.name}`) && f.kind === 'other');
  const uniqueW = [...new Set(weights.map((f) => f.meta.weight))];
  const choices = [
    zip && ['family', 'Whole family', 'ZIP: desktop and web files with the licence'],
    desktop.length && ['desktop', 'Desktop font', 'For Word, PowerPoint, Keynote and Figma'],
    weights.length && ['web', 'Web font', 'One weight as WOFF2, for websites'],
    ['embed', 'Web embed code', 'Google Fonts link or CSS for your site'],
  ].filter(Boolean);
  const defW = weights.find((f) => f.meta.weight === ((a.meta && a.meta.display_weight) || 400) && f.meta.style !== 'italic') || weights[0];
  const s = { choice: choices[0][0], desktop: desktop[0] && desktop[0].id, web: defW && defW.id, embed: a.meta && a.meta.google_css ? 'gf' : 'css' };
  const snippets = {
    gf: a.meta && a.meta.google_css ? `<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link href="${a.meta.google_css}" rel="stylesheet">` : null,
    self: `${uniqueW.map((w) => `@font-face {\n  font-family: '${cssFamily}';\n  src: url('/fonts/${slug(a.title)}-${w}.woff2') format('woff2');\n  font-weight: ${w};\n  font-style: normal;\n  font-display: swap;\n}`).join('\n')}\n/* The WOFF2 files are in the ZIP (web/ folder). */`,
    css: `font-family: ${(a.meta && a.meta.css_stack) || `'${cssFamily}', sans-serif`};`,
  };
  const EMBED = [['gf', 'Google Fonts'], ['self', 'Self-host'], ['css', 'CSS']].filter(([k]) => snippets[k]);
  const pick = (list, id) => list.find((f) => f.id === id);
  const draw = () => {
    render(el, html`<div class="card dl-card">
      <h2>Download</h2>
      <div class="field"><span class="label" id="fc-l">What do you need?</span><div class="choices" role="radiogroup" aria-labelledby="fc-l">
        ${choices.map(([k, l, sub]) => html`<button type="button" class="preset wide" role="radio" aria-checked="${String(s.choice === k)}" tabindex="${s.choice === k ? '0' : '-1'}" data-fchoice="${k}"><b>${l}</b><span>${sub}</span></button>`)}</div></div>
      ${s.choice === 'desktop' ? html`<div class="field"><label for="fc-desk">File</label><select id="fc-desk" class="input" data-fdesk>${desktop.map((f) => html`<option value="${f.id}" ${s.desktop === f.id ? 'selected' : ''}>${f.label}</option>`)}</select></div>` : ''}
      ${s.choice === 'web' ? html`<div class="field"><label for="fc-web">Weight</label><select id="fc-web" class="input" data-fweb>${weights.map((f) => html`<option value="${f.id}" ${s.web === f.id ? 'selected' : ''}>${f.meta.weight}${f.meta.style === 'italic' ? ' italic' : ''}</option>`)}</select></div>` : ''}
      ${s.choice === 'embed' ? html`<div class="field"><span class="label" id="fe-l">Embed with</span><div class="seg" role="radiogroup" aria-labelledby="fe-l">${EMBED.map(([k, l]) => html`<button type="button" role="radio" aria-checked="${String(s.embed === k)}" tabindex="${s.embed === k ? '0' : '-1'}" data-fembed="${k}">${l}</button>`)}</div>
        <pre class="snippet-code" tabindex="0" aria-label="Embed code"><code>${snippets[s.embed]}</code></pre></div>` : ''}
      <div class="summary" aria-live="polite" data-summary>${summary()}</div>
      <button type="button" class="btn primary block" data-fdl>${s.choice === 'embed' ? html`${ICON.copy} Copy code` : html`${ICON.download} ${label()}`}</button>
      <p class="small muted section">${(a.meta && a.meta.licence) || 'See the licence file included in the download.'} ${licence ? html`<a href="/files/f/${licence.id}" target="_blank" rel="noopener">Read the licence ${ICON.ext}</a>` : ''}</p>
    </div>`);
  };
  function file() { return s.choice === 'family' ? zip : s.choice === 'desktop' ? pick(desktop, s.desktop) : s.choice === 'web' ? pick(weights, s.web) : null; }
  function label() { const f = file(); return f ? `Download ${fmtLabel(f.type) || (f.name.split('.').pop() || '').toUpperCase()}` : 'Download'; }
  function summary() {
    if (s.choice === 'embed') return html`<b>${EMBED.find((x) => x[0] === s.embed)[1]}</b> · paste it into your site's HTML or CSS`;
    const f = file();
    if (!f) return html`Nothing to download yet.`;
    return html`<b>${s.choice === 'family' ? 'ZIP' : fmtLabel(f.type)}</b> · ${s.choice === 'family' ? (f.meta && f.meta.contents) || 'desktop and web files, plus the licence' : f.label} · ${fmtBytes(f.size)}`;
  }
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.fchoice) { s.choice = b.dataset.fchoice; draw(); $(`[data-fchoice="${s.choice}"]`, el).focus(); }
    if (b.dataset.fembed) { s.embed = b.dataset.fembed; draw(); $(`[data-fembed="${s.embed}"]`, el).focus(); }
    if (b.hasAttribute('data-fdl')) {
      if (s.choice === 'embed') { copyText(snippets[s.embed], 'Code copied'); return; }
      const f = file();
      if (f) startDownload(`/files/f/${f.id}?dl=1`);
    }
  });
  el.addEventListener('change', (e) => {
    if (e.target.matches('[data-fdesk]')) { s.desktop = e.target.value; render($('[data-summary]', el), summary()); $('[data-fdl]', el).lastChild.textContent = ` ${label()}`; }
    if (e.target.matches('[data-fweb]')) { s.web = e.target.value; render($('[data-summary]', el), summary()); $('[data-fdl]', el).lastChild.textContent = ` ${label()}`; }
  });
  el.addEventListener('keydown', (e) => {
    const b = e.target.closest('[role=radio]');
    if (!b || !['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const all = $$('[role=radio]', b.closest('[role=radiogroup]')); const i = all.indexOf(b);
    all[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].click();
  });
  draw();
}
