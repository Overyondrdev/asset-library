// Which assets get the review viewer (js/review.js; README "Asset review"), and the comment counts the compare view
// shows. Since Dec 2026 the Asset Library draws the review itself (avatars, threads, toolbar) and keeps the data in the
// feedback tool (js/review-api.js); the feedback widget's pins (data-yfb-annotate) are no longer used on asset pages.
// Pure (no DOM), so test/annotate.test.js can check it.

/** Which assets get the review viewer: every one (owner, 8 Dec 2026: "available for all assets all of the time"). Those
 *  without page images or a preview are reviewed on a drawn surface (js/review-surface.js). */
export const annotatable = (asset) => !!asset;

/** "3 comments · 1 open" for the compare view. */
export function countLabel(c) {
  if (!c || !c.total) return 'No comments yet';
  return `${c.total} comment${c.total === 1 ? '' : 's'}${c.open ? ` · ${c.open} open` : ' · all done'}`;
}
