// Export an asset's feedback (owner, 22 Dec 2026: "export the feedback as a report for humans to read and a report for an
// agent to implement it. It needs to be detailed so people can easily understand all of the feedback in a big project and
// get it implemented in the way it's intended. I should have the option to export all feedback or just the feedback that
// I have agreed with"). Pure builders, shared by the review viewer (js/review.js) and the tests:
//
//   pickItems(items, { scope, status, keep })  → the comments a report covers
//   humanReport(ctx)  → a standalone HTML document: summary, contents, each page/slide with its picture and numbered
//                       markers, then every comment with its thread, votes, status and who it's assigned to
//   agentReport(ctx)  → Markdown for a coding or design agent: how to read it, the rules, one block per change with the exact
//                       spot, then all of it again as JSON
//
// ctx = { asset: { id, title, type }, url, version: { id, version, note }, items, threads: Map(id → thread),
//         numbers: Map(id → n), pages: [{ label, image? (data URL) }], scope, status, by, now }
// Nothing here talks to the network or the DOM.

import { STATUS, KIND_LABEL, isOpen } from './review-model.js';

/**
 * The comments a report covers: everyone's or only those I agreed with (my Agree vote); open only or every status; and
 * `keep(it)` for the version being reported (the viewer passes its own rule, review-model onVersion).
 */
export function pickItems(items, { scope = 'all', status = 'all', keep = () => true } = {}) {
  return (items || []).filter((it) => (scope !== 'agreed' || ((it.reactions || {}).mine || 0) > 0) && (status !== 'open' || isOpen(it)) && keep(it));
}

const pageOf = (it) => (it.anchor ? it.anchor.page || 1 : 0);
const pct = (n) => `${Math.round((Number(n) || 0) * 1000) / 10}%`;
const statusLabel = (it) => STATUS[it.status] || it.status || 'Open';
const kindLabel = (it) => KIND_LABEL[it.type] || it.type || 'Comment';
const day = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : d.toISOString().slice(0, 10); };
const unitOf = (asset) => (asset && asset.type === 'deck' ? 'Slide' : 'Page');

/** Where a comment points, in words: a point, an area, an arrow or a drawn mark, as fractions of the page. */
export function spotText(a) {
  if (!a) return 'No exact spot (a general comment on the asset)';
  if (a.shape === 'arrow') return `Arrow pointing at ${pct(a.x)} across, ${pct(a.y)} down (drawn from ${pct(a.x2)}, ${pct(a.y2)})`;
  if (a.shape === 'pen') {
    const xs = (a.points || []).map((p) => p[0]); const ys = (a.points || []).map((p) => p[1]);
    if (!xs.length) return `Drawn mark at ${pct(a.x)} across, ${pct(a.y)} down`;
    return `Drawn mark around ${pct(Math.min(...xs))}–${pct(Math.max(...xs))} across, ${pct(Math.min(...ys))}–${pct(Math.max(...ys))} down`;
  }
  if (a.w != null && a.h != null) return `Area from ${pct(a.x)} across, ${pct(a.y)} down, ${pct(a.w)} wide and ${pct(a.h)} tall`;
  return `Point at ${pct(a.x)} across, ${pct(a.y)} down`;
}

/** Group by page (slide) in page order; comments with no spot last. */
function byPage(items, numbers) {
  const groups = new Map();
  for (const it of [...items].sort((a, b) => (pageOf(a) || 1e9) - (pageOf(b) || 1e9) || (numbers.get(a.id) || 0) - (numbers.get(b.id) || 0))) {
    const k = pageOf(it);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  return [...groups.entries()];
}

function counts(items) {
  const by = (f) => items.reduce((m, it) => { const k = f(it); m[k] = (m[k] || 0) + 1; return m; }, {});
  return { status: by(statusLabel), kind: by(kindLabel), open: items.filter(isOpen).length, agreedByMe: items.filter((it) => (it.reactions || {}).mine > 0).length };
}

/** The slide order changes made during the review (src/deckorder.js), in words. */
export function orderLine(e, unit = 'slide') {
  if (e.action === 'reset') return `${e.by || 'Someone'} reset the order to the original`;
  return `${e.by || 'Someone'} moved ${unit} ${e.slide} from position ${e.from} to ${e.to}`;
}
const stamp = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'; };
const hasOrder = (o) => !!(o && Array.isArray(o.order) && (o.changed || (o.log && o.log.length)));

function scopeText({ scope, status }) {
  return `${scope === 'agreed' ? 'Only the feedback you agreed with' : 'All feedback'}${status === 'open' ? ', open comments only' : ', every status'}`;
}

// ---------------------------------------------------------------- the report for people (HTML)
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const para = (s) => esc(s).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');

/** Markers drawn over a page picture: numbered points and area boxes, placed by the report's own style rules. */
function markers(list, numbers) {
  return list.filter((it) => it.anchor).map((it) => {
    const a = it.anchor; const n = numbers.get(it.id) || '';
    const box = a.w != null && a.h != null && !a.shape ? `<span class="box" id="b${esc(it.id)}"></span>` : '';
    return `${box}<span class="pin${isOpen(it) ? '' : ' done'}" id="m${esc(it.id)}">${esc(n)}</span>`;
  }).join('');
}
/** Where each marker sits (one rule per marker; the report is a standalone file). */
function markerRules(items) {
  const id = (x) => String(x).replace(/[^\w-]/g, '');
  return items.filter((it) => it.anchor).map((it) => {
    const a = it.anchor;
    const box = a.w != null && a.h != null && !a.shape ? `#b${id(it.id)}{left:${pct(a.x)};top:${pct(a.y)};width:${pct(a.w)};height:${pct(a.h)}}` : '';
    return `${box}#m${id(it.id)}{left:${pct(a.x)};top:${pct(a.y)}}`;
  }).join('\n');
}

function threadHtml(t) {
  const list = (t && t.comments) || [];
  if (!list.length) return '<p class="muted">No replies.</p>';
  return `<ol class="replies">${list.map((c) => `<li${c.kind === 'question' ? ' class="q"' : ''}><b>${esc(c.author_name || c.author || 'Someone')}</b> <span class="muted">${esc(day(c.created_at))}${c.kind === 'question' ? ' · question' : ''}${c.internal ? ' · internal note' : ''}</span>${para(c.body)}</li>`).join('')}</ol>`;
}

function votesText(r = {}) {
  const people = (r.people || []);
  const agree = people.filter((p) => p.value > 0).map((p) => p.name);
  const dis = people.filter((p) => p.value < 0).map((p) => p.name);
  const parts = [];
  if (r.agree) parts.push(`${r.agree} agree${agree.length ? ` (${agree.join(', ')})` : ''}`);
  if (r.disagree) parts.push(`${r.disagree} disagree${dis.length ? ` (${dis.join(', ')})` : ''}`);
  return parts.join(' · ') || 'No votes';
}

/** The person report's Slide order section: the order proposed in the review, then every change. */
function orderHtml(o, unit) {
  const u = unit.toLowerCase();
  const moved = o.order.filter((k, i) => k !== i + 1).length;
  return `<section id="slide-order"><h2>Slide order</h2>
<p>${o.changed ? `The order was changed during the review: ${moved} of ${o.order.length} ${u}s are in a new place. Numbers in this report are the original ${u} numbers.` : `The order was changed during the review and then put back to the original.`}</p>
${o.changed ? `<ol class="order">${o.order.map((k, i) => `<li>${esc(unit)} ${k}${k !== i + 1 ? ' <b>· moved</b>' : ''}</li>`).join('')}</ol>` : ''}
<h3>Changes, in order</h3><ol class="replies">${(o.log || []).map((e) => `<li>${esc(orderLine(e, u))} <span class="muted">${esc(stamp(e.at))}</span></li>`).join('')}</ol></section>`;
}

export function humanReport(ctx) {
  const { asset, url, version, items, threads = new Map(), numbers, pages = [], by = '', now = new Date().toISOString() } = ctx;
  const unit = unitOf(asset);
  const c = counts(items);
  const groups = byPage(items, numbers);
  const label = (k) => (k ? (pages[k - 1] && pages[k - 1].label) || `${unit} ${k}` : 'General comments (no exact spot)');
  const anchorId = (k) => `p${k}`;
  const statusRows = Object.entries(c.status).map(([k, n]) => `<li>${esc(k)}: <b>${n}</b></li>`).join('');
  const kindRows = Object.entries(c.kind).map(([k, n]) => `<li>${esc(k)}: <b>${n}</b></li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(asset.title)}: feedback report</title><style>
body{font:15px/1.5 -apple-system,"Segoe UI",Inter,Arial,sans-serif;color:#1e1e1e;background:#fafaf5;margin:0}
main{max-width:980px;margin:0 auto;padding:32px 20px 64px}
h1{font-size:30px;margin:0 0 4px}h2{font-size:22px;margin:40px 0 12px;padding-top:12px;border-top:2px solid #1e1e1e}h3{font-size:16px;margin:0}
.muted{color:#5b5b52}.sum{display:flex;flex-wrap:wrap;gap:24px;margin:16px 0}.sum ul{margin:4px 0;padding-left:18px}
.toc{columns:2;padding-left:18px}.order{columns:3;padding-left:22px}.toc-h{border:0;margin-top:24px}.page{position:relative;margin:8px 0 16px;border:1px solid #d8d8cc;border-radius:8px;overflow:hidden;background:#fff}
.page img{display:block;width:100%;height:auto}.pin{position:absolute;transform:translate(-50%,-50%);min-width:24px;height:24px;padding:0 6px;border-radius:12px;background:#1e1e1e;color:#fff;font:700 12px/24px Arial,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff}
.pin.done{background:#6b7363}.box{position:absolute;border:2px solid #1e1e1e;border-radius:3px;background:rgba(218,255,107,.25)}
.c{border:1px solid #d8d8cc;border-radius:10px;padding:14px 16px;margin:12px 0;background:#fff;break-inside:avoid}
.c header{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:baseline}.n{font-weight:700}.tag{font-size:12px;padding:1px 8px;border-radius:10px;border:1px solid #c9c9bc}
.st-open{background:#daff6b;border-color:#b6d64f}.meta{font-size:13px;margin:6px 0}.replies{margin:8px 0 0;padding-left:18px}.replies li{margin:6px 0}.replies .q b::after{content:" (asks)";font-weight:400;color:#5b5b52}
blockquote{margin:8px 0;padding:8px 12px;border-left:3px solid #1e1e1e;background:#f4f6ea}
${markerRules(items)}
@media print{body{background:#fff}.c,.page{break-inside:avoid}h2{break-before:page}}
</style></head><body><main>
<p class="muted">Yondr Asset Library · feedback report</p>
<h1>${esc(asset.title)}</h1>
<p class="muted">${esc(version ? `Version ${version.version}${version.note ? `: ${version.note}` : ''}` : '')} · ${esc(scopeText(ctx))} · exported ${esc(day(now))}${by ? ` by ${esc(by)}` : ''}${url ? ` · <a href="${esc(url)}">open in the Asset Library</a>` : ''}</p>
<div class="sum"><div><b>${items.length}</b> comments, <b>${c.open}</b> open${c.agreedByMe ? `, <b>${c.agreedByMe}</b> you agreed with` : ''}</div><div>By status<ul>${statusRows}</ul></div><div>By kind<ul>${kindRows}</ul></div></div>
<p class="muted">Numbers match the comment numbers in the Asset Library. Each ${unit.toLowerCase()} shows where its comments were left; dark markers are open, grey ones resolved or closed.</p>
<h2 class="toc-h">Contents</h2><ul class="toc">${hasOrder(ctx.slideOrder) ? '<li><a href="#slide-order">Slide order</a></li>' : ''}${groups.map(([k, list]) => `<li><a href="#${anchorId(k)}">${esc(label(k))}</a> (${list.length})</li>`).join('')}</ul>
${hasOrder(ctx.slideOrder) ? orderHtml(ctx.slideOrder, unit) : ''}
${groups.map(([k, list]) => `<section id="${anchorId(k)}"><h2>${esc(label(k))}</h2>
${k && pages[k - 1] && pages[k - 1].image ? `<div class="page"><img src="${pages[k - 1].image}" alt="${esc(label(k))}">${markers(list, numbers)}</div>` : ''}
${list.map((it) => `<article class="c"><header><span class="n">#${esc(numbers.get(it.id) || '')}</span><h3>${esc(it.author_name || 'A colleague')}</h3><span class="muted">${esc(day(it.created_at))}</span>
<span class="tag">${esc(kindLabel(it))}</span><span class="tag${isOpen(it) ? ' st-open' : ''}">${esc(statusLabel(it))}</span></header>
<blockquote>${para(it.message)}</blockquote>
<p class="meta"><b>Where:</b> ${esc(spotText(it.anchor))} · <b>Votes:</b> ${esc(votesText(it.reactions))}${it.assignee_person ? ` · <b>Assigned to:</b> ${esc(it.assignee_person.name || it.assignee_person.email || '')}` : ''}</p>
${threadHtml(threads.get(it.id))}</article>`).join('')}</section>`).join('')}
</main></body></html>`;
}

// ---------------------------------------------------------------- the report for an agent (Markdown + JSON)
const md = (s) => String(s == null ? '' : s).replace(/\r/g, '');
const quote = (s) => md(s).split('\n').map((l) => `> ${l}`).join('\n');

/** The structured form of one comment (also the JSON at the end of the agent report). */
export function itemRecord(it, { numbers, threads = new Map(), pages = [], unit = 'Page' }) {
  const a = it.anchor || null;
  const k = pageOf(it);
  return {
    number: numbers.get(it.id) || null,
    id: it.id,
    [unit.toLowerCase()]: k || null,
    page_label: k ? (pages[k - 1] && pages[k - 1].label) || `${unit} ${k}` : null,
    kind: kindLabel(it),
    status: statusLabel(it),
    open: isOpen(it),
    author: it.author_name || null,
    created: day(it.created_at),
    comment: md(it.message),
    where: spotText(a),
    spot: a ? Object.fromEntries(Object.entries({ x: a.x, y: a.y, w: a.w, h: a.h, shape: a.shape || (a.w != null ? 'area' : 'point'), x2: a.x2, y2: a.y2, points: a.points }).filter(([, v]) => v != null)) : null,
    votes: { agree: (it.reactions || {}).agree || 0, disagree: (it.reactions || {}).disagree || 0, i_agreed: ((it.reactions || {}).mine || 0) > 0 },
    assigned_to: it.assignee_person ? (it.assignee_person.name || null) : null,
    replies: ((threads.get(it.id) || {}).comments || []).map((c) => ({ author: c.author_name || null, date: day(c.created_at), question: c.kind === 'question', internal: !!c.internal, text: md(c.body) })),
  };
}

export function agentReport(ctx) {
  const { asset, url, version, items, threads = new Map(), numbers, pages = [], now = new Date().toISOString() } = ctx;
  const unit = unitOf(asset);
  const u = unit.toLowerCase();
  const groups = byPage(items, numbers);
  const records = items.map((it) => itemRecord(it, { numbers, threads, pages, unit })).sort((a, b) => (a[u] || 1e9) - (b[u] || 1e9) || a.number - b.number);
  const label = (k) => (k ? (pages[k - 1] && pages[k - 1].label) || `${unit} ${k}` : 'General (no exact spot)');
  const lines = [
    `# Feedback to implement: ${md(asset.title)}`,
    '',
    `- Asset: ${md(asset.title)} (\`${asset.id}\`, ${md(asset.type || 'asset')})${url ? ` · ${url}` : ''}`,
    `- Version reviewed: ${version ? `v${version.version}${version.note ? ` (${md(version.note)})` : ''}` : 'current'}`,
    `- Scope: ${scopeText(ctx)}`,
    `- Comments: ${items.length} (${items.filter(isOpen).length} open) · exported ${day(now)} from the Yondr Asset Library`,
    '',
    '## How to use this',
    '',
    `1. Work ${u} by ${u}. Each change below says which ${u} it is on and exactly where (as fractions of the ${u}: 0% is the left or top edge, 100% the right or bottom).`,
    '2. Do what each **open** comment asks, in the spirit of its replies: a later reply from the author or a reviewer can narrow, change or withdraw the request. Questions in the thread that were never answered are open: list them rather than guessing.',
    '3. Comments marked **Resolved**, **Won’t change** or **Closed** are context only: do not undo or redo them. A “Won’t change” reply says why.',
    '4. Votes show how far people agree: weigh a request with disagreements carefully and say what you did.',
    '5. Keep the Yondr brand: its fonts, colours, layout and voice. Never invent statistics, quotes or sources; if a comment needs a fact that is not here, ask.',
    '6. When you are done, report back per comment number: done, done differently (and why), or not done (and why).',
    '',
  ];
  const o = ctx.slideOrder;
  if (hasOrder(o)) {
    lines.push('## Slide order', '');
    if (o.changed) {
      lines.push(`The reviewers changed the order. Put the ${u}s in this order (original ${u} numbers, first to last):`, '',
        o.order.map((k, i) => `${i + 1}. ${unit} ${k}${k !== i + 1 ? ' (moved)' : ''}`).join('\n'), '',
        `All ${u} numbers below, and in the comments, are the original ones.`, '');
    } else lines.push('The order was changed during the review and then reset: keep the original order.', '');
    lines.push('Changes, in order:', ...(o.log || []).map((e) => `- ${stamp(e.at)}: ${orderLine(e, u)}`), '');
  }
  lines.push(`## Changes, ${u} by ${u}`);
  for (const [k, list] of groups) {
    lines.push('', `### ${label(k)}`);
    for (const it of list) {
      const r = itemRecord(it, { numbers, threads, pages, unit });
      lines.push('', `#### #${r.number} · ${r.kind} · ${r.status}${r.open ? '' : ' (context only)'}`, '',
        `- From: ${r.author || 'a colleague'}, ${r.created}`,
        `- Where: ${r.where}`,
        `- Votes: ${r.votes.agree} agree, ${r.votes.disagree} disagree${r.votes.i_agreed ? ' (the person exporting agreed)' : ''}`,
        ...(r.assigned_to ? [`- Assigned to: ${r.assigned_to}`] : []),
        '', quote(r.comment));
      if (r.replies.length) {
        lines.push('', 'Thread:');
        for (const c of r.replies) lines.push(`- ${c.author || 'Someone'} (${c.date}${c.question ? ', question' : ''}${c.internal ? ', internal note' : ''}): ${md(c.text).replace(/\n+/g, ' ')}`);
      }
    }
  }
  lines.push('', '## The same, as JSON', '', 'Coordinates are fractions of the page (0 to 1). `open: false` means context only.', '', '```json',
    JSON.stringify({ asset: { id: asset.id, title: asset.title, type: asset.type || null, url: url || null }, version: version ? { id: version.id, number: version.version, note: version.note || null } : null, scope: { feedback: ctx.scope || 'all', status: ctx.status || 'all' }, exported: now, ...(hasOrder(o) ? { slide_order: { changed: !!o.changed, order: o.order, log: (o.log || []).map((e) => ({ at: e.at, by: e.by || null, action: e.action, slide: e.slide, from: e.from, to: e.to })) } } : {}), comments: records }, null, 2),
    '```', '');
  return lines.join('\n');
}
