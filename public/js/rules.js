// Browse rules shared by the page and the tests (pure, no DOM): sorting, the "Recently added" filter and Featured
// assets. "Recently added" is a sort and a filter in Browse (not a home section): assets published (or, for people who
// see drafts, created) in the last RECENT_DAYS days.
export const RECENT_DAYS = 30;
const DAY = 86400000;

/** When an asset was added to the library: published, else created. */
export const addedAt = (a) => a.published_at || a.created_at || '';

/** Added in the last `days` days? */
export function isRecent(a, now = Date.now(), days = RECENT_DAYS) {
  const t = Date.parse(addedAt(a));
  return Number.isFinite(t) && t <= now + DAY && now - t <= days * DAY;
}

/** Sort options in Browse (relevance appears only while searching). */
export const SORTS = [['popular', 'Most used'], ['new', 'Recently added'], ['az', 'A–Z']];

export function sortAssets(list, sort) {
  const out = [...list];
  if (sort === 'popular') out.sort((a, b) => (b.featured - a.featured) || (b.downloads - a.downloads) || (a.sort - b.sort) || a.title.localeCompare(b.title));
  if (sort === 'new') out.sort((a, b) => addedAt(b).localeCompare(addedAt(a)) || a.title.localeCompare(b.title));
  if (sort === 'az') out.sort((a, b) => a.title.localeCompare(b.title));
  return out; // 'relevance': the search order as it is
}

/** Featured assets (flagged by Brand admins and owners), most recently featured first. */
export function featuredAssets(list) {
  return list.filter((a) => a.featured).sort((a, b) => (b.featured_at || '').localeCompare(a.featured_at || '') || (a.sort - b.sort) || a.title.localeCompare(b.title));
}
