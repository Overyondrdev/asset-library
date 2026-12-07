// Comments pinned to an asset (owner's request, 7 Dec 2026: "I want to see the feedback on the flyer itself … the
// exact spot … the majority of interaction needs to be done on the asset itself"). README "Comments on the asset".
// The feedback widget (feedback.overyondrdev.com/widget.js) draws the pins, the composer and the threads; this page
// only marks what can be commented on and where the list goes (its embed contract, yondr-feedback README "Comments
// pinned to an asset"):
//   data-yfb-annotate="<asset id>" + data-yfb-page, data-yfb-version, data-yfb-asset-label, data-yfb-surface-label
//   data-yfb-comments="<asset id>"  the Comments list (all comments for Brand admins and owners, own for everyone else;
//                                   the feedback tool decides, by asking this library's GET /api/ops/my-role as the person)
// Pure strings (no DOM), so test/annotate.test.js can check the markup.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The attributes that make an image a surface for pinned comments. `page` is 1-based; `label` names it ("Page 2"). */
export function annotateAttrs(asset, { page = 1, label = null } = {}) {
  const name = `${asset.title}${asset.variant ? ` · ${asset.variant}` : ''}`;
  return [
    `data-yfb-annotate="${esc(asset.id)}"`,
    `data-yfb-page="${Number(page) || 1}"`,
    asset.current_version_id ? `data-yfb-version="${esc(asset.current_version_id)}"` : '',
    `data-yfb-asset-label="${esc(name)}"`,
    `data-yfb-surface-label="${esc(label || `Page ${Number(page) || 1}`)}"`,
  ].filter(Boolean).join(' ');
}

/** Which assets get pins: anything shown as an image on its page (flyers' pages, photos, logos, previews), not fonts. */
export const annotatable = (asset, d) => asset.type !== 'font' && !!((d.pages && d.pages.length) || (d.version && (d.version.has_preview || asset.type === 'logo' || asset.is_vector)));

export const LOADING = 'Loading comments…';
export const FAILED = 'Comments couldn’t be loaded. Try again.';

/**
 * The slot the widget fills with the Comments list (a calm placeholder until it does). `where`: 'side' = beside the
 * preview on wide screens, 'inline' = under the preview on narrower ones (CSS shows one of the two).
 */
export function commentsSlot(asset, where = 'inline') {
  return `<div class="comments-slot comments-${where === 'side' ? 'side' : 'inline'}" data-comments-slot><div data-yfb-comments="${esc(asset.id)}"><p class="small muted" data-comments-msg>${LOADING}</p></div></div>`;
}

/** "3 comments · 1 open" for the compare view. */
export function countLabel(c) {
  if (!c || !c.total) return 'No comments yet';
  return `${c.total} comment${c.total === 1 ? '' : 's'}${c.open ? ` · ${c.open} open` : ' · all done'}`;
}
