// Asset pages: the large preview on brand backgrounds, "how to use it" guidance, rights, details, related assets,
// the download panel (presets, custom size, fit, format, background, quality; original always available) and the
// management tools (workflow, versions, extra files, focal point). Typography gets its own page with a type tester.
import {
  $, $$, api, ApiError, BACKGROUNDS, can, closeX, copyText, debounce, devAs, DOWNLOAD_BGS, fmtBytes, fmtDate, fmtLabel,
  hooks, html, ICON, invalidate, MAX_SIDE, openDialog, PRESETS, render, saveBlob, showError, STAGE_BGS, startDownload,
  STATUS_LABEL, thumbUrl, toast, typeLabel, TYPES, confirmDialog, bgClass, keyboardGrid, feedbackAsset,
} from './core.js';
import { assetPath, UNIVERSAL_TYPES, VERTICAL_KEYS, VERTICALS } from './verticals.js';

const lines = (s) => String(s || '').split(/\n+/).map((x) => x.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);
const fileUrl = (a, which, v, dl) => `/files/a/${a.id}/${which}?v=${v || a.current_version_id || ''}${dl ? '&dl=1' : ''}`;
const STAGE_LABEL = { checker: 'Transparent (checkerboard)' };

export async function assetView(main, id) {
  let d;
  try { d = await api(`assets/${id}`); } catch (e) {
    if (e instanceof ApiError && e.status === 404) return notAvailableView(main);
    throw e;
  }
  // The shareable address (/a/<id>/<slug>), whichever form of the link was opened; old links keep working.
  if (location.pathname !== d.share_path) history.replaceState(null, '', d.share_path + location.hash);
  // The feedback widget: feedback from this page is about this asset (cleared again by the router on other pages).
  feedbackAsset(d.asset.id, `${d.asset.title}${d.asset.variant ? ` · ${d.asset.variant}` : ''}`);
  if (d.asset.type === 'font') return typeView(main, d);
  const a = d.asset;
  const t = TYPES[a.type];
  const isLogo = a.type === 'logo' || a.is_vector;
  const bestStage = (a.best_on || []).map((b) => (b === 'off-black' ? 'black' : b)).find((b) => STAGE_BGS.includes(b));
  const view = { bg: isLogo ? bestStage || 'paper' : 'paper', focal: false };
  const sameFamily = d.related.filter((r) => r.same_family);
  const others = d.related.filter((r) => !r.same_family);
  const hasRights = a.credit || a.rights_holder || a.allowed_uses || a.rights_expires || a.people_note || a.contains_minors;

  render(main, html`<div class="wrap" data-view-root>
    <ol class="crumbs" aria-label="Breadcrumb"><li><a href="/" data-link>Library</a></li>${t ? html`<li><a href="/c/${t.path}" data-link>${t.label}</a></li>` : ''}<li>${a.title}</li></ol>
    ${a.expired ? html`<div class="banner red" role="alert">${ICON.warn}<p><b>The usage rights for this asset expired on ${fmtDate(a.rights_expires)}.</b> Only Brand admins can see it. Don't use it until the rights are renewed.</p></div>` : ''}
    ${a.status !== 'published' ? html`<div class="banner" role="status">${ICON.info}<p>This asset is <b>${STATUS_LABEL[a.status]}</b>${a.status === 'archived' ? ' and hidden from everyone but Brand admins.' : ': only you and Brand admins can see it until it is approved.'}</p></div>` : ''}
    <div class="detail">
      <div>
        <div class="title-row"><h1>${a.title}</h1>${a.variant ? html`<span class="pill lichen">${a.variant}</span>` : ''}${a.featured ? html`<span class="pill dark">Featured</span>` : ''}</div>
        <div class="title-actions">${copyLinkButton(d)}</div>
        ${a.description ? html`<p class="lead">${a.description}</p>` : ''}
        <figure class="stage ${isLogo ? 'vector' : ''}" data-stage aria-label="Preview">
          ${d.version && (d.version.has_preview || isLogo)
            ? html`<span class="stage-img-wrap" data-imgwrap><img src="${isLogo ? fileUrl(a, 'original') : fileUrl(a, 'preview')}" alt="${a.title}${a.variant ? `, ${a.variant}` : ''}" data-stage-img />${!isLogo ? html`<span class="focal" data-focal hidden></span>` : ''}</span>`
            : html`<p class="muted">No preview yet. ${d.can.edit ? 'Add a web version below.' : 'The original can still be downloaded.'}</p>`}
        </figure>
        <div class="stage-bar">
          <div class="swatches" role="radiogroup" aria-label="Preview background">
            ${STAGE_BGS.map((k) => html`<button type="button" class="swatch ${k === 'checker' ? 'bg-checker' : ''}" role="radio" aria-checked="${view.bg === k}" data-stagebg="${k}" ${k !== 'checker' ? html`data-bg="${BACKGROUNDS[k].hex}"` : ''} aria-label="${STAGE_LABEL[k] || BACKGROUNDS[k].label}" title="${STAGE_LABEL[k] || BACKGROUNDS[k].label}"></button>`)}
          </div>
          <span class="swatch-label" data-bglabel></span>
          ${d.can.edit && !isLogo && d.version && d.version.has_preview ? html`<button type="button" class="btn sm" data-focal-toggle aria-pressed="false">Set focal point</button>` : ''}
        </div>
        <a class="btn primary block jump-dl" href="#dl-panel" data-jump>${ICON.download} Download options</a>

        <div class="guide">
          ${a.use_when || a.dont_use ? html`
            <div class="card do"><h3>${ICON.check} Use this when…</h3>${lines(a.use_when).length ? html`<ul>${lines(a.use_when).map((l) => html`<li>${ICON.check}<span>${l}</span></li>`)}</ul>` : html`<p class="muted">No guidance yet.</p>`}</div>
            <div class="card dont"><h3>${ICON.x} Don't use it for…</h3>${lines(a.dont_use).length ? html`<ul>${lines(a.dont_use).map((l) => html`<li>${ICON.x}<span>${l}</span></li>`)}</ul>` : html`<p class="muted">No guidance yet.</p>`}</div>` : ''}
        </div>

        ${(a.best_on || []).length ? html`<section class="card section" aria-labelledby="bo-h"><h2 id="bo-h" class="h3">Best on</h2>
          <div class="best-on">${a.best_on.map((b) => html`<span class="b"><span class="dot" data-bg="${BACKGROUNDS[b].hex}"></span>${BACKGROUNDS[b].label}</span>`)}</div></section>` : ''}

        ${isLogo ? html`<section class="card" aria-labelledby="cs-h"><h2 id="cs-h" class="h3">Clear space and minimum size</h2>
          <dl class="kv"><dt>Clear space</dt><dd>${a.clear_space && !/^see /i.test(a.clear_space) ? a.clear_space : guideLink(a)}</dd>
          <dt>Minimum size</dt><dd>${a.min_size && !/^see /i.test(a.min_size) ? a.min_size : guideLink(a)}</dd></dl></section>` : ''}

        ${(a.colors || []).length ? html`<section class="card" aria-labelledby="col-h"><h2 id="col-h" class="h3">Colour codes</h2><div class="colors">
          ${a.colors.map((c) => html`<div class="color"><span class="sw" data-bg="${c.hex || '#fff'}" aria-hidden="true"></span><div><b>${c.name}</b><div class="codes">
            ${[['HEX', c.hex], ['RGB', c.rgb], ['CMYK', c.cmyk], ['Pantone', c.pantone]].filter((x) => x[1]).map(([k, v]) => html`<button type="button" class="code-btn" data-copy="${v}" aria-label="Copy ${k} ${v}">${k} ${v}</button>`)}
            ${!c.cmyk && !c.pantone ? html`<span class="small muted">CMYK and Pantone: see the guidelines</span>` : ''}</div></div></div>`)}
        </div></section>` : ''}

        ${hasRights ? html`<section class="card rights ${a.contains_minors ? 'minors' : ''}" aria-labelledby="r-h"><h2 id="r-h" class="h3">Credit and usage rights</h2>
          <dl class="kv">
            ${a.credit ? html`<dt>Credit</dt><dd>${a.credit}</dd>` : ''}
            ${a.rights_holder ? html`<dt>Rights holder</dt><dd>${a.rights_holder}</dd>` : ''}
            ${a.allowed_uses ? html`<dt>Allowed uses</dt><dd>${a.allowed_uses}</dd>` : ''}
            <dt>Rights expire</dt><dd>${a.rights_expires ? html`${fmtDate(a.rights_expires)} ${a.expired ? html`<span class="pill danger">Expired</span>` : ''}` : 'No expiry recorded'}</dd>
          </dl>
          ${a.contains_minors ? html`<div class="note">${ICON.warn}<span><b>Contains students.</b> ${a.people_note || 'Check consent before any external use.'}</span></div>` : a.people_note ? html`<div class="note">${ICON.info}<span>${a.people_note}</span></div>` : ''}
        </section>` : ''}

        <section class="card" aria-labelledby="det-h"><h2 id="det-h" class="h3">Details</h2>
          <dl class="kv">
            <dt>Type</dt><dd>${typeLabel(a.type)}</dd>
            <dt>Verticals</dt><dd>${verticalsText(a)}</dd>
            ${d.version ? html`<dt>Original</dt><dd>${fmtLabel(d.version.original_type)} · ${fmtBytes(d.version.original_size)}${d.version.width ? ` · ${d.version.width} × ${d.version.height} px` : ''}</dd>` : ''}
            ${d.version ? html`<dt>Version</dt><dd>${d.version.version}${d.version.note ? ` · ${d.version.note}` : ''} · ${fmtDate(d.version.created_at)}</dd>` : ''}
            ${a.published_at ? html`<dt>Published</dt><dd>${fmtDate(a.published_at)}</dd>` : ''}
            ${d.collections.length ? html`<dt>Collections</dt><dd>${d.collections.map((c, i) => html`${i ? ', ' : ''}<a href="/collections/${c.slug}" data-link>${c.name}</a>`)}</dd>` : ''}
            ${d.tags.length ? html`<dt>Tags</dt><dd class="chips">${d.tags.map((tg) => html`<a class="chip" href="/search?tag=${encodeURIComponent(tg)}" data-link>${tg}</a>`)}</dd>` : ''}
            ${a.meta && a.meta.camera ? html`<dt>Camera</dt><dd>${a.meta.camera}</dd>` : ''}
            ${a.meta && a.meta.taken ? html`<dt>Taken</dt><dd>${fmtDate(a.meta.taken)}</dd>` : ''}
            ${a.guidelines_url ? html`<dt>Guidelines</dt><dd><a href="${a.guidelines_url}" target="_blank" rel="noopener">Open the brand guidelines ${ICON.ext}</a></dd>` : ''}
          </dl>
        </section>
        <div data-manage></div>
      </div>
      <aside class="dl" aria-label="Download" id="dl-panel" tabindex="-1" data-dl></aside>
    </div>
    ${sameFamily.length ? html`<section class="section" aria-labelledby="fam-h"><div class="section-head"><h2 id="fam-h">${isLogo ? 'Other colours of this logo' : 'Other versions'}</h2></div>${relatedGrid(sameFamily)}</section>` : ''}
    ${others.length ? html`<section class="section" aria-labelledby="rel-h"><div class="section-head"><h2 id="rel-h">${a.type === 'photo' ? 'From the same shoot and collection' : 'Related'}</h2></div>${relatedGrid(others)}</section>` : ''}
  </div>`);
  const root = $('[data-view-root]', main);
  keyboardGrid(root);

  // Stage background
  const stage = $('[data-stage]', root);
  const setBg = (k) => {
    view.bg = k;
    stage.className = `stage ${isLogo ? 'vector' : ''} ${k === 'checker' ? 'bg-checker' : `bg-${k}`}`;
    $$('[data-stagebg]', root).forEach((b) => b.setAttribute('aria-checked', String(b.dataset.stagebg === k)));
    const fit = (a.best_on || []).includes(k) || (k === 'black' && (a.best_on || []).includes('off-black'));
    $('[data-bglabel]', root).textContent = `${STAGE_LABEL[k] || BACKGROUNDS[k].label}${isLogo && (a.best_on || []).length ? (fit ? ' · recommended' : ' · not recommended for this colourway') : ''}`;
  };
  setBg(view.bg);
  const sw = $('[role=radiogroup]', root);
  sw.addEventListener('click', (e) => { const b = e.target.closest('[data-stagebg]'); if (b) setBg(b.dataset.stagebg); });
  sw.addEventListener('keydown', (e) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const i = STAGE_BGS.indexOf(view.bg);
    const k = STAGE_BGS[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + STAGE_BGS.length) % STAGE_BGS.length];
    setBg(k); $(`[data-stagebg="${k}"]`, root).focus();
  });
  $$('[data-copy]', root).forEach((b) => b.addEventListener('click', () => copyText(b.dataset.copy, `${b.dataset.copy} copied`)));
  $('[data-jump]', root).addEventListener('click', (e) => {
    e.preventDefault();
    const panel = $('#dl-panel', root);
    panel.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    panel.focus({ preventScroll: true });
  });

  // Focal point (photos; editors)
  const focal = $('[data-focal]', root);
  const img = $('[data-stage-img]', root);
  const placeFocal = () => { if (focal) { focal.hidden = false; focal.style.left = `${a.focal_x * 100}%`; focal.style.top = `${a.focal_y * 100}%`; } };
  const ft = $('[data-focal-toggle]', root);
  if (ft && img) {
    ft.addEventListener('click', () => {
      view.focal = !view.focal;
      ft.setAttribute('aria-pressed', String(view.focal));
      ft.textContent = view.focal ? 'Click the photo to set the focal point' : 'Set focal point';
      if (view.focal) placeFocal(); else focal.hidden = true;
      img.style.cursor = view.focal ? 'crosshair' : '';
    });
    img.addEventListener('click', async (e) => {
      if (!view.focal) return;
      const r = img.getBoundingClientRect();
      a.focal_x = Math.round(((e.clientX - r.left) / r.width) * 1000) / 1000;
      a.focal_y = Math.round(((e.clientY - r.top) / r.height) * 1000) / 1000;
      placeFocal();
      try { await api(`assets/${a.id}`, { method: 'PATCH', body: { focal_x: a.focal_x, focal_y: a.focal_y } }); toast('Focal point saved. "Fill & crop" downloads keep this point in view.'); dl.refresh(); }
      catch (err) { showError(err); }
    });
  }

  const dl = downloadPanel($('[data-dl]', root), d);
  if (d.can.edit || d.can.publish) managePanel($('[data-manage]', root), d);
}

// ---------- links, verticals, "not available" ----------
function copyLinkButton(d) {
  return html`<button type="button" class="btn" data-copylink="${d.share_path || assetPath(d.asset)}">${ICON.link} Copy link</button>`;
}
function verticalsText(a) {
  return a.universal ? 'Every vertical' : a.verticals.map((k) => VERTICALS[k].label).join(', ');
}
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

function guideLink(a) {
  return a.guidelines_url ? html`<a href="${a.guidelines_url}" target="_blank" rel="noopener">See the Logo guidelines ${ICON.ext}</a>` : 'See the Logo guidelines';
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
const UNITS = { px: 'Pixels', pct: 'Percent', in: 'Inches', mm: 'Millimetres' };

function downloadPanel(el, d) {
  const a = d.asset; const v = d.version;
  const vector = !!a.is_vector;
  const server = d.render.server && !vector;
  const srcW = a.width || (v && v.width) || 0; const srcH = a.height || (v && v.height) || 0;
  const formats = vector ? ['svg', 'png', 'jpeg', 'webp'] : server ? ['jpeg', 'png', 'webp', 'avif'] : [];
  const bestHex = ((a.best_on || []).map((b) => BACKGROUNDS[b]).find(Boolean) || BACKGROUNDS.white).hex;
  const s = { preset: vector ? 'web' : server ? 'web' : 'original', unit: 'px', w: '', h: '', lock: true, fit: 'cover', fmt: vector ? 'png' : 'jpeg', bg: 'transparent', q: 85, pad: 0, dpi: 300, info: null, busy: false };
  const canResize = vector || server;

  const applyPreset = (id) => {
    s.preset = id;
    const p = PRESETS.find((x) => x.id === id);
    if (!p || id === 'custom' || id === 'original') return;
    const o = vector ? { ...p.photo, ...p.vector } : p.photo;
    let w = (vector && p.vector.w) || p.w;
    if (!vector && !p.h && srcW && w > srcW) w = srcW; // don't upscale "Web"/"Email" beyond the original
    s.w = w; s.h = p.h || ''; s.unit = 'px'; s.fit = o.fit || (p.h ? 'cover' : 'contain'); s.fmt = o.fmt; s.pad = o.pad || 0;
    s.bg = vector ? (o.fit === 'pad' ? bestHex : 'transparent') : o.fmt === 'jpeg' ? '#ffffff' : 'transparent';
  };
  applyPreset(s.preset);

  // Pixels the person asked for (custom units converted).
  const target = () => {
    if (s.preset !== 'custom') return { w: Number(s.w) || null, h: Number(s.h) || null };
    const n = (x) => (x === '' || x == null ? null : Number(x));
    let w = n(s.w); let h = n(s.h);
    if (s.unit === 'pct') { w = w ? Math.round((srcW * w) / 100) : null; h = h ? Math.round((srcH * h) / 100) : null; }
    if (s.unit === 'in') { w = w ? Math.round(w * s.dpi) : null; h = h ? Math.round(h * s.dpi) : null; }
    if (s.unit === 'mm') { w = w ? Math.round((w / 25.4) * s.dpi) : null; h = h ? Math.round((h / 25.4) * s.dpi) : null; }
    return { w: w && w > 0 ? w : null, h: h && h > 0 ? h : null };
  };
  const params = () => {
    const t = target();
    const fit = t.w && t.h ? s.fit : 'contain';
    return { w: t.w, h: t.h, fit, fmt: s.fmt, q: s.q, bg: s.bg, pad: s.pad };
  };

  const fetchInfo = debounce(async () => {
    if (!server || s.preset === 'original') return;
    const p = params();
    if (!p.w && !p.h) return;
    try {
      const info = await api(`assets/${a.id}/render?${qs(p, a)}&info=1`);
      s.info = { ...info, key: JSON.stringify(p) };
      renderSummary();
    } catch { /* the summary shows the estimate */ }
  }, 300);

  const renderPanel = () => {
    const p = PRESETS.filter((x) => (x.id === 'original') || canResize);
    const showSize = canResize && s.preset !== 'original' && s.fmt !== 'svg';
    const t = target();
    const both = t.w && t.h;
    const showBg = s.preset !== 'original' && s.fmt !== 'svg' && (vector || (both && s.fit === 'pad') || (a.has_alpha && s.fmt === 'jpeg'));
    render(el, html`<div class="card">
      <h2>Download</h2>
      <p class="small muted">${canResize ? 'Pick a ready-made size, or set your own. The original is always available.' : 'This file is downloaded as it is.'}</p>
      ${canResize ? html`<div class="presets" role="radiogroup" aria-label="Size">${p.map((x) => {
        const sub = vector && x.vector && x.vector.sub ? x.vector.sub : x.sub;
        return html`<button type="button" class="preset" role="radio" aria-checked="${s.preset === x.id}" data-preset="${x.id}" tabindex="${s.preset === x.id ? '0' : '-1'}"><b>${x.label}</b><span>${sub}</span></button>`;
      })}</div>` : ''}
      ${showSize && s.preset === 'custom' ? html`<fieldset><legend class="label">Custom size</legend>
        <div class="field"><label for="dl-unit" class="sr">Units</label><div class="seg" role="radiogroup" aria-label="Units">${Object.entries(UNITS).map(([k, l]) => html`<button type="button" role="radio" aria-checked="${s.unit === k}" data-unit="${k}">${l}</button>`)}</div></div>
        <div class="dims">
          <div class="field"><label for="dl-w">Width${s.unit === 'pct' ? ' (%)' : s.unit === 'px' ? ' (px)' : ` (${s.unit})`}</label><input id="dl-w" class="input" type="number" inputmode="decimal" min="1" step="${s.unit === 'px' ? 1 : 0.01}" value="${s.w}" data-dim="w" /></div>
          <button type="button" class="lock" data-lock aria-pressed="${s.lock}" aria-label="Keep the original proportions" title="Keep the original proportions">${s.lock ? ICON.lock : ICON.unlock}</button>
          <div class="field"><label for="dl-h">Height${s.unit === 'pct' ? ' (%)' : s.unit === 'px' ? ' (px)' : ` (${s.unit})`}</label><input id="dl-h" class="input" type="number" inputmode="decimal" min="1" step="${s.unit === 'px' ? 1 : 0.01}" value="${s.h}" data-dim="h" /></div>
        </div>
        ${s.unit === 'in' || s.unit === 'mm' ? html`<div class="field"><label for="dl-dpi">Print resolution (dpi)</label><input id="dl-dpi" class="input" type="number" min="72" max="1200" value="${s.dpi}" data-dpi /><p class="hint">300 dpi is standard for print. ${t.w ? `That's ${t.w}${t.h ? ` × ${t.h}` : ''} pixels.` : ''}</p></div>` : ''}
        <p class="hint small muted">Leave one side empty to keep the proportions. Up to ${MAX_SIDE.toLocaleString('en-US')} px a side.</p>
      </fieldset>` : ''}
      ${showSize && both ? html`<div class="field"><span class="label" id="fit-l">Fit</span><div class="seg" role="radiogroup" aria-labelledby="fit-l">
        ${[['contain', 'Fit inside'], ['cover', 'Fill & crop'], ['pad', 'Pad with colour']].map(([k, l]) => html`<button type="button" role="radio" aria-checked="${s.fit === k}" data-fit="${k}">${l}</button>`)}</div>
        <p class="hint">${s.fit === 'cover' ? (vector ? 'Fills the whole size; edges may be cut off.' : 'Fills the whole size, cropping around the focal point.') : s.fit === 'pad' ? 'Exactly this size, with the background colour around it.' : 'Keeps the whole image; one side may come out smaller.'}</p></div>` : ''}
      ${canResize && s.preset !== 'original' ? html`<div class="field"><span class="label" id="fmt-l">Format</span><div class="seg" role="radiogroup" aria-labelledby="fmt-l">
        ${formats.map((f) => html`<button type="button" role="radio" aria-checked="${s.fmt === f}" data-fmt="${f}">${FMT_LABEL[f]}</button>`)}</div>
        <p class="hint">${{ svg: 'Vector: sharp at any size. Best for print, design tools and the web.', png: 'Keeps transparency. Best for slides, documents and graphics.', jpeg: 'Smallest for photos. No transparency.', webp: 'Small and sharp for websites. Keeps transparency.', avif: 'Smallest for modern websites. Not every app opens it.' }[s.fmt]}</p></div>` : ''}
      ${showBg ? html`<div class="field"><span class="label" id="bg-l">Background</span><div class="swatches" role="radiogroup" aria-labelledby="bg-l">
        ${DOWNLOAD_BGS.filter((k) => k !== 'transparent' || ALPHA.has(s.fmt)).map((k) => html`<button type="button" class="swatch ${k === 'transparent' ? 'bg-checker' : ''}" role="radio" aria-checked="${s.bg === (k === 'transparent' ? 'transparent' : BACKGROUNDS[k].hex.toLowerCase())}" data-dlbg="${k === 'transparent' ? 'transparent' : BACKGROUNDS[k].hex.toLowerCase()}" ${k !== 'transparent' ? html`data-bg="${BACKGROUNDS[k].hex}"` : ''} aria-label="${k === 'transparent' ? 'Transparent' : BACKGROUNDS[k].label}" title="${k === 'transparent' ? 'Transparent' : BACKGROUNDS[k].label}"></button>`)}
        <label class="sr" for="dl-bgc">Custom colour</label><input id="dl-bgc" class="color-input" type="color" value="${/^#/.test(s.bg) ? s.bg : '#ffffff'}" data-bgcustom title="Custom colour" /></div></div>` : ''}
      ${vector && showSize && s.fmt !== 'svg' && (s.fit === 'pad' || !both) ? html`<div class="field"><label for="dl-pad">Clear space around the logo</label><div class="range"><input id="dl-pad" type="range" min="0" max="35" value="${s.pad}" data-pad /><output for="dl-pad">${s.pad}%</output></div></div>` : ''}
      ${canResize && s.preset !== 'original' && ['jpeg', 'webp', 'avif'].includes(s.fmt) ? html`<div class="field"><label for="dl-q">Quality</label><div class="range"><input id="dl-q" type="range" min="40" max="100" value="${s.q}" data-q /><output for="dl-q">${s.q}</output></div></div>` : ''}
      <div class="summary" data-summary aria-live="polite"></div>
      <div class="dl-actions">
        <button type="button" class="btn primary block" data-download>${ICON.download} <span data-dllabel>Download</span></button>
        ${v ? html`<a class="btn block" href="${fileUrl(a, 'original', null, true)}" data-original download>${ICON.download} Download original (${fmtLabel(v.original_type)}, ${fmtBytes(v.original_size)})</a>` : ''}
      </div>
      ${d.files.length ? html`<div class="more-files"><h3>Other formats</h3><ul>${d.files.map((f) => html`<li class="file-row"><span><a href="/files/f/${f.id}?dl=1" download>${f.label}</a><br /><span class="s">${f.name} · ${fmtBytes(f.size)}</span></span><a class="btn sm" href="/files/f/${f.id}?dl=1" download aria-label="Download ${f.label}">${ICON.download}</a></li>`)}</ul></div>` : ''}
      ${!server && !vector && d.render.reason ? html`<p class="small muted section">${d.render.reason}</p>` : ''}
    </div>`);
    renderSummary();
    fetchInfo();
  };

  const renderSummary = () => {
    const box = $('[data-summary]', el);
    if (!box) return;
    const btn = $('[data-download]', el);
    const label = $('[data-dllabel]', el);
    if (s.preset === 'original' || !canResize) {
      render(box, html`<b>Original file</b><br />${v ? html`${fmtLabel(v.original_type)} · ${fmtBytes(v.original_size)}${v.width ? ` · ${v.width} × ${v.height} px` : ''}` : ''}`);
      label.textContent = 'Download original'; btn.disabled = !v; return;
    }
    if (s.fmt === 'svg') { render(box, html`<b>SVG vector</b> · ${v ? fmtBytes(v.original_size) : ''}<br />Scales to any size without losing quality.`); label.textContent = 'Download SVG'; btn.disabled = false; return; }
    const p = params();
    if (!p.w && !p.h) { render(box, html`Enter a width or a height.`); btn.disabled = true; return; }
    const o = outputSize(srcW, srcH, p);
    const tooBig = o.width > MAX_SIDE || o.height > MAX_SIDE;
    const up = !vector && srcW && (o.width > srcW || o.height > srcH);
    const info = s.info && s.info.key === JSON.stringify(p) ? s.info : null;
    const bytes = info && info.cached ? info.bytes : estimate(o.width, o.height, s.fmt, s.q, vector);
    render(box, html`<b>${o.width.toLocaleString('en-US')} × ${o.height.toLocaleString('en-US')} px</b> · ${FMT_LABEL[s.fmt]} · ${info && info.cached ? fmtBytes(bytes) : `≈ ${fmtBytes(bytes)}`}
      ${info && info.cached ? html`<span class="small"> · ready instantly</span>` : ''}
      ${tooBig ? html`<span class="warn">Too large: keep each side at ${MAX_SIDE.toLocaleString('en-US')} px or less.</span>` : ''}
      ${up ? html`<span class="warn">Larger than the original (${srcW} × ${srcH}); it may look soft.</span>` : ''}
      ${info && info.capped ? html`<span class="warn">New sizes are paused this month (usage cap). Choose a size made before, or download the original.</span>` : ''}`);
    btn.disabled = tooBig || !!(info && info.capped) || s.busy;
    label.textContent = s.busy ? 'Preparing…' : `Download ${FMT_LABEL[s.fmt]}`;
  };

  const doDownload = async () => {
    if (s.preset === 'original' || !canResize || s.fmt === 'svg') { startDownload(fileUrl(a, 'original', null, true)); return; }
    const p = params();
    const o = outputSize(srcW, srcH, p);
    const presetLabel = s.preset === 'custom' ? null : (PRESETS.find((x) => x.id === s.preset) || {}).label;
    s.busy = true; renderSummary();
    try {
      if (vector) {
        const blob = await rasterize(fileUrl(a, 'original'), srcW || 1000, srcH || 250, p, o, a);
        const ext = blob.type === 'image/png' && s.fmt !== 'png' ? 'png' : { png: 'png', jpeg: 'jpg', webp: 'webp' }[s.fmt];
        if (blob.type === 'image/png' && s.fmt !== 'png') toast('Your browser can\'t make that format here, so you got a PNG.');
        saveBlob(blob, `${slug(a.title)}-${o.width}x${o.height}.${ext}`);
        api('downloads', { method: 'POST', body: { asset_id: a.id, kind: presetLabel ? 'preset' : 'custom', preset: presetLabel, format: s.fmt, width: o.width, height: o.height, bytes: blob.size } }).catch(() => {});
      } else {
        const h = {};
        if (devAs()) h['x-dev-email'] = devAs();
        const res = await fetch(`/api/assets/${a.id}/render?${qs(p, a)}${presetLabel ? `&preset=${encodeURIComponent(presetLabel)}` : ''}`, { headers: h, credentials: 'same-origin' });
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

  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.preset) { applyPreset(b.dataset.preset); if (b.dataset.preset === 'custom') { const t = outputSize(srcW, srcH, { w: Math.min(srcW || 1200, 1200), h: null }); s.w = t.width; s.h = t.height; s.unit = 'px'; s.fit = 'contain'; } renderPanel(); $(`[data-preset="${s.preset}"]`, el).focus(); }
    if (b.dataset.unit) { s.unit = b.dataset.unit; s.w = ''; s.h = ''; renderPanel(); $('#dl-w', el).focus(); }
    if (b.hasAttribute('data-lock')) { s.lock = !s.lock; renderPanel(); $('[data-lock]', el).focus(); }
    if (b.dataset.fit) { s.fit = b.dataset.fit; if (s.fit === 'pad' && s.bg === 'transparent' && !ALPHA.has(s.fmt)) s.bg = '#ffffff'; renderPanel(); $(`[data-fit="${s.fit}"]`, el).focus(); }
    if (b.dataset.fmt) { s.fmt = b.dataset.fmt; if (!ALPHA.has(s.fmt) && s.bg === 'transparent') s.bg = vector ? bestHex.toLowerCase() : '#ffffff'; renderPanel(); $(`[data-fmt="${s.fmt}"]`, el).focus(); }
    if (b.dataset.dlbg) { s.bg = b.dataset.dlbg; renderPanel(); $(`[data-dlbg="${s.bg}"]`, el).focus(); }
    if (b.hasAttribute('data-download')) doDownload();
  });
  el.addEventListener('keydown', (e) => {
    const b = e.target.closest('[data-preset]');
    if (!b || !['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const all = $$('[data-preset]', el); const i = all.indexOf(b);
    const n = all[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length];
    n.click();
  });
  el.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.dim) {
      s[t.dataset.dim] = t.value;
      if (s.lock && srcW && srcH && t.value !== '') {
        const other = t.dataset.dim === 'w' ? 'h' : 'w';
        const val = Number(t.value);
        if (s.unit === 'pct') s[other] = t.value;
        else s[other] = other === 'h' ? round(val * srcH / srcW, s.unit) : round(val * srcW / srcH, s.unit);
        const oi = $(`#dl-${other}`, el); if (oi) oi.value = s[other];
      }
      renderSummary(); fetchInfo();
    }
    if (t.hasAttribute('data-dpi')) { s.dpi = Math.min(1200, Math.max(72, Number(t.value) || 300)); renderSummary(); fetchInfo(); }
    if (t.hasAttribute('data-q')) { s.q = Number(t.value); t.nextElementSibling.textContent = s.q; renderSummary(); fetchInfo(); }
    if (t.hasAttribute('data-pad')) { s.pad = Number(t.value); t.nextElementSibling.textContent = `${s.pad}%`; }
    if (t.hasAttribute('data-bgcustom')) { s.bg = t.value.toLowerCase(); $$('[data-dlbg]', el).forEach((x) => x.setAttribute('aria-checked', 'false')); renderSummary(); fetchInfo(); }
  });
  renderPanel();
  return { refresh: () => { s.info = null; renderPanel(); } };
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

// ---------- management (editors and Brand admins) ----------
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

function managePanel(el, d) {
  const a = d.asset;
  const act = (action, label, cls = '') => html`<button type="button" class="btn sm ${cls}" data-act="${action}">${label}</button>`;
  const actions = [];
  if (d.can.edit && a.status === 'draft') actions.push(act('submit', 'Submit for review', 'lichen'));
  if (d.can.edit && a.status === 'review' && !d.can.publish) actions.push(act('withdraw', 'Withdraw'));
  // With "Require review before publishing" on (owner setting), drafts are submitted first; only In review is approved.
  if (d.can.publish && (a.status === 'review' || (a.status === 'draft' && !d.review_required))) actions.push(act('approve', 'Approve & publish', 'primary'));
  if (d.can.publish && a.status === 'review') actions.push(act('return', 'Return to draft'));
  if (d.can.publish && a.status === 'published') actions.push(act('unpublish', 'Unpublish'));
  if (d.can.publish && a.status !== 'archived') actions.push(act('archive', 'Archive', 'danger'));
  if (d.can.publish && a.status === 'archived') actions.push(act('restore', 'Restore to draft'));
  const v = d.version;
  const needsPreview = v && !v.has_preview && !a.is_vector;
  const cfOk = v && ['image/tiff', 'image/heic', 'image/heif', 'image/jpeg', 'image/png', 'image/webp'].includes(v.original_type) && v.original_size <= 20 * 1024 * 1024;
  render(el, html`<section class="card section" aria-labelledby="mg-h">
    <h2 id="mg-h" class="h3">Manage this asset</h2>
    <p class="small muted">Status: <b>${STATUS_LABEL[a.status]}</b>${a.created_by ? ` · uploaded by ${a.created_by}` : ''} · last changed ${fmtDate(a.updated_at)}</p>
    <div class="chips">${d.can.edit ? html`<button type="button" class="btn sm" data-edit>Edit details &amp; guidance</button>` : ''}${actions}</div>
    ${d.can.edit ? html`<div class="field section"><span class="label" id="vt-l">Verticals</span>
      ${UNIVERSAL_TYPES.includes(a.type) ? html`<p class="small muted">Logos, fonts and colours are in every vertical.</p>`
        : html`<div class="vchips" role="group" aria-labelledby="vt-l">${VERTICAL_KEYS.map((k) => html`<button type="button" class="chip" aria-pressed="${a.verticals.includes(k)}" data-vt="${k}">${VERTICALS[k].label}</button>`)}
          <span class="small muted" data-vt-note>${a.verticals.length ? '' : 'None picked: shown in every vertical'}</span></div>`}</div>` : ''}
    ${needsPreview ? html`<div class="note section">${ICON.warn}<span><b>This asset has no web preview yet</b>, so it can't be previewed or resized (the original still downloads).
      ${cfOk ? html` <button type="button" class="btn sm" data-cfmaster>Make one with Cloudflare</button>` : ''} <label class="btn sm">Upload a JPEG web version<input type="file" accept="image/jpeg,image/png,image/webp" class="sr" data-webmaster /></label></span></div>` : ''}
  </section>
  ${d.versions ? html`<section class="card" aria-labelledby="ver-h"><h2 id="ver-h" class="h3">Versions</h2>
    <div class="tablewrap" tabindex="0" role="region" aria-label="Versions"><table><thead><tr><th scope="col">Version</th><th scope="col">File</th><th scope="col">Added</th><th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody>
    ${d.versions.map((x) => html`<tr><td><b>v${x.version}</b>${v && x.id === v.id ? html` <span class="pill ok">Current</span>` : ''}</td><td>${x.original_name}<br /><span class="small muted">${fmtLabel(x.original_type)} · ${fmtBytes(x.original_size)}${x.width ? ` · ${x.width}×${x.height}` : ''}${x.note ? ` · ${x.note}` : ''}</span></td>
      <td class="nowrap">${fmtDate(x.created_at)}</td><td>${v && x.id !== v.id && d.can.edit ? html`<button type="button" class="btn sm" data-restore="${x.id}">Make current</button>` : ''} <a class="btn sm" href="${fileUrl(a, 'original', x.id, true)}" download>Download</a></td></tr>`)}
    </tbody></table></div>
    ${d.can.edit ? html`<div class="section"><label class="btn sm">${ICON.upload} Upload a new version<input type="file" class="sr" data-newversion /></label> <span class="small muted" data-verprog></span></div>` : ''}
  </section>` : ''}
  ${d.can.edit ? html`<section class="card" aria-labelledby="xf-h"><h2 id="xf-h" class="h3">Extra files</h2>
    <p class="small muted">Add other formats of this asset (EPS, PDF, AI, a PNG lockup…). People see them under "Other formats".</p>
    ${d.files.length ? html`<ul class="list">${d.files.map((f) => html`<li class="file-row"><span><b>${f.label}</b><br /><span class="s">${f.name} · ${fmtBytes(f.size)}</span></span><button type="button" class="btn sm danger" data-archivefile="${f.id}">Remove</button></li>`)}</ul>` : ''}
    <form class="row2 section" data-addfile>
      <div class="field"><label for="xf-label">Label</label><input id="xf-label" class="input" name="label" placeholder="e.g. EPS (print)" maxlength="80" /></div>
      <div class="field"><label for="xf-file">File</label><input id="xf-file" class="input" type="file" name="file" required /></div>
      <div><button class="btn sm primary" type="submit">Add file</button> <span class="small muted" data-fileprog></span></div>
    </form>
  </section>` : ''}`);

  const reload = () => { invalidate(); hooks.route(); };
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if (b.dataset.vt) { // verticals: saved straight away
        b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
        const list = $$('[data-vt]', el).filter((x) => x.getAttribute('aria-pressed') === 'true').map((x) => x.dataset.vt);
        await api(`assets/${a.id}`, { method: 'PATCH', body: { verticals: list } });
        a.verticals = list; a.universal = !list.length; invalidate();
        $('[data-vt-note]', el).textContent = list.length ? '' : 'None picked: shown in every vertical';
        const dd = [...document.querySelectorAll('.kv dt')].find((x) => x.textContent === 'Verticals');
        if (dd) dd.nextElementSibling.textContent = verticalsText(a);
        toast(list.length ? `Saved: ${list.map((k) => VERTICALS[k].label).join(', ')}.` : 'Saved: every vertical.');
        return;
      }
      if (b.dataset.act) {
        if (b.dataset.act === 'archive' && !(await confirmDialog('Archive this asset?', 'It disappears from the library for everyone but Brand admins. Nothing is deleted; you can restore it later.', { ok: 'Archive', danger: true }))) return;
        let note = '';
        if (b.dataset.act === 'return') {
          note = await returnNoteDialog(a);
          if (note === null) return;
        }
        await api(`assets/${a.id}/status`, { method: 'POST', body: { action: b.dataset.act, note } });
        toast({ submit: 'Submitted for review.', approve: 'Published: everyone can see it now.', archive: 'Archived.', restore: 'Restored to draft.', unpublish: 'Unpublished (back to draft).', return: 'Returned to draft.', withdraw: 'Withdrawn.' }[b.dataset.act]);
        if (hooks.refreshHeader) hooks.refreshHeader();
        reload();
      }
      if (b.hasAttribute('data-edit')) (await import('./manage.js')).editAssetDialog(d, reload);
      if (b.dataset.restore) { await api(`assets/${a.id}/versions/${b.dataset.restore}/restore`, { method: 'POST' }); toast('That version is current again.'); reload(); }
      if (b.dataset.archivefile) { await api(`assets/${a.id}/files/${b.dataset.archivefile}/archive`, { method: 'POST' }); toast('File removed (kept in the archive).'); reload(); }
      if (b.hasAttribute('data-cfmaster')) {
        b.disabled = true; b.textContent = 'Making…';
        await api(`assets/${a.id}/versions/${v.id}/master`, { method: 'POST' });
        const im = await import('./import.js');
        const der = await im.derivativesFromUrl(fileUrl(a, 'master'));
        await im.attachDerivatives(a.id, v.id, { ...der, setDims: !v.width });
        toast('Web version made.'); reload();
      }
    } catch (err) { showError(err); b.disabled = false; }
  });
  el.addEventListener('change', async (e) => {
    const t = e.target;
    try {
      if (t.hasAttribute('data-newversion') && t.files[0]) {
        const im = await import('./import.js');
        const prog = $('[data-verprog]', el);
        const prep = await im.prepare(t.files[0]);
        if (prep.problem) toast(prep.problem, { error: true });
        const ids = await im.uploadPrepared(prep, (pct) => { prog.textContent = `Uploading… ${pct}%`; });
        const note = window.prompt('A short note for this version (optional):', '') || '';
        await api(`assets/${a.id}/versions`, { method: 'POST', body: { ...ids, width: prep.width, height: prep.height, sha256: prep.sha256, has_alpha: prep.hasAlpha, note } });
        toast('New version uploaded and made current.'); reload();
      }
      if (t.hasAttribute('data-webmaster') && t.files[0]) {
        const im = await import('./import.js');
        const der = await im.derivativesFromFile(t.files[0]);
        await im.attachDerivatives(a.id, v.id, { ...der, setDims: !v.width });
        toast('Web version added.'); reload();
      }
    } catch (err) { showError(err); }
  });
  const form = $('[data-addfile]', el);
  if (form) form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = form.file.files[0];
    if (!file) return;
    try {
      const im = await import('./import.js');
      const prog = $('[data-fileprog]', el);
      const id = await im.uploadBlob(file, { name: file.name, type: file.type || im.typeFromName(file.name), role: 'file', onProgress: (p) => { prog.textContent = `${p}%`; } });
      await api(`assets/${a.id}/files`, { method: 'POST', body: { upload: id, label: form.label.value.trim() } });
      toast('File added.'); reload();
    } catch (err) { showError(err); }
  });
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
  const zip = d.files.find((f) => f.kind === 'zip');
  const licence = d.files.find((f) => /licen[cs]e|ofl/i.test(`${f.label} ${f.name}`) && f.kind === 'other');
  const t = { text: SAMPLE, size: 72, weight: uniqueW.includes(a.meta && a.meta.display_weight) ? a.meta.display_weight : uniqueW.includes(400) ? 400 : uniqueW[0] || 400, italic: false, dark: false, all: false };
  render(main, html`<div class="wrap" data-view-root>
    <ol class="crumbs" aria-label="Breadcrumb"><li><a href="/" data-link>Library</a></li><li><a href="/c/typography" data-link>Typography</a></li><li>${a.title}</li></ol>
    <section class="type-hero" aria-labelledby="th-h">
      <span class="aa" data-ff="'${fam}', '${cssFamily}', serif" data-fw="${t.weight}" aria-hidden="true">Aa</span>
      <div><p class="eyebrow">Typeface</p><h1 id="th-h" class="name" data-ff="'${fam}', '${cssFamily}', serif">${a.title}</h1>${a.description ? html`<p class="lead">${a.description}</p>` : ''}
        <div class="chips">${zip ? html`<a class="btn primary" href="/files/f/${zip.id}?dl=1" download>${ICON.download} Download the family (ZIP, ${fmtBytes(zip.size)})</a>` : ''}<a class="btn" href="#embed">Use on the web</a>${copyLinkButton(d)}</div></div>
    </section>
    <div class="detail section">
      <div>
        <section class="card tester" aria-labelledby="tt-h"><h2 id="tt-h">Try it</h2>
          <div class="field"><label for="tt-text">Your text</label><input id="tt-text" class="input tester-input" value="${t.text}" maxlength="300" data-tt-text /></div>
          <div class="tester-controls">
            <div class="range"><label for="tt-size" class="small">Size</label><input id="tt-size" type="range" min="12" max="200" value="${t.size}" data-tt-size /><output for="tt-size">${t.size}px</output></div>
            <div class="seg" role="radiogroup" aria-label="Weight">${uniqueW.map((w) => html`<button type="button" role="radio" aria-checked="${t.weight === w}" data-tt-weight="${w}">${w}</button>`)}</div>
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
        <section class="card section" aria-labelledby="gl-h"><h2 id="gl-h" class="h3">Characters</h2><p class="glyphs" data-ff="'${fam}', '${cssFamily}', serif" data-fw="${t.weight}">${GLYPHS}</p></section>
        <section class="card" id="embed" aria-labelledby="em-h"><h2 id="em-h" class="h3">Use on the web</h2>
          <div class="tabs seg" role="tablist" aria-label="Embed options">
            <button type="button" role="tab" aria-selected="true" aria-pressed="true" data-tab="gf" id="tab-gf" aria-controls="pan-gf">Google Fonts</button>
            <button type="button" role="tab" aria-selected="false" aria-pressed="false" data-tab="self" id="tab-self" aria-controls="pan-self">Self-host</button>
            <button type="button" role="tab" aria-selected="false" aria-pressed="false" data-tab="css" id="tab-css" aria-controls="pan-css">CSS</button>
          </div>
          ${snippet('gf', a.meta && a.meta.google_css ? `<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link href="${a.meta.google_css}" rel="stylesheet">` : 'Not on Google Fonts.', false)}
          ${snippet('self', uniqueW.map((w) => `@font-face {\n  font-family: '${cssFamily}';\n  src: url('/fonts/${slug(a.title)}-${w}.woff2') format('woff2');\n  font-weight: ${w};\n  font-style: normal;\n  font-display: swap;\n}`).join('\n') + '\n/* The WOFF2 files are in the ZIP (web/ folder). */', true)}
          ${snippet('css', `font-family: ${(a.meta && a.meta.css_stack) || `'${cssFamily}', sans-serif`};`, true)}
        </section>
      </div>
      <aside class="dl" aria-label="Download">
        <div class="card"><h2>Download</h2>
          ${zip ? html`<a class="btn primary block" href="/files/f/${zip.id}?dl=1" download>${ICON.download} Whole family (ZIP)</a><p class="small muted">${zip.meta && zip.meta.contents ? zip.meta.contents : 'Desktop and web files, plus the licence.'} · ${fmtBytes(zip.size)}</p>` : html`<p class="muted">No family ZIP yet.</p>`}
          ${d.files.filter((f) => f.kind === 'format').length ? html`<div class="more-files"><h3>Desktop files</h3><ul>${d.files.filter((f) => f.kind === 'format').map((f) => html`<li class="file-row"><span><a href="/files/f/${f.id}?dl=1" download>${f.label}</a><br /><span class="s">${f.name} · ${fmtBytes(f.size)}</span></span></li>`)}</ul></div>` : ''}
          ${weights.length ? html`<details class="more-files"><summary><b>Web files (${weights.length} WOFF2)</b></summary><ul>${weights.map((f) => html`<li class="file-row"><span><a href="/files/f/${f.id}?dl=1" download>${f.label}</a><br /><span class="s">${fmtBytes(f.size)}</span></span></li>`)}</ul></details>` : ''}
          <div class="more-files"><h3>Licence</h3><p class="small">${(a.meta && a.meta.licence) || 'See the licence file included in the download.'}</p>${licence ? html`<a href="/files/f/${licence.id}" target="_blank" rel="noopener">Read the licence ${ICON.ext}</a>` : ''}</div>
        </div>
      </aside>
    </div>
    <div data-manage></div>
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
    if (b.dataset.tab) {
      $$('[data-tab]', root).forEach((x) => { const on = x === b; x.setAttribute('aria-selected', String(on)); x.setAttribute('aria-pressed', String(on)); $(`#pan-${x.dataset.tab}`, root).hidden = !on; });
    }
    if (b.dataset.copySnippet) copyText($(`#pan-${b.dataset.copySnippet} code`, root).textContent, 'Snippet copied');
  });
  if (d.can.edit || d.can.publish) managePanel($('[data-manage]', root), d);
  // Load the family's weights from the library (same origin) for the tester; redraw as they arrive.
  await Promise.all(weights.map((f) => {
    const face = new FontFace(fam, `url(/files/f/${f.id})`, { weight: String(f.meta.weight), style: f.meta.style || 'normal', display: 'swap' });
    document.fonts.add(face);
    return face.load().catch(() => {});
  }));
  draw();
}
function snippet(id, code, hidden) {
  return html`<div class="snippet" id="pan-${id}" role="tabpanel" aria-labelledby="tab-${id}" ${hidden ? 'hidden' : ''}><pre><code>${code}</code></pre><button type="button" class="btn sm lichen copy" data-copy-snippet="${id}">${ICON.copy} Copy</button></div>`;
}
void closeX; void openDialog;
