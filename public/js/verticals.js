// Verticals, quick types and asset links: pure rules shared by the browser app (public/app.js, js/*.js) and the Worker
// (src/assets.js imports this file), so the page and the API always agree. No DOM, no network.
//
// Verticals: Yondr's three markets. Each asset has zero or more (`assets.verticals`, a JSON array; NULL = none).
// An asset is UNIVERSAL, and so shown in every vertical, when it has no vertical, or when its type is universal
// (logos, fonts and colours belong to the whole brand). People pick a vertical first; browsing, search, collections and
// the quick types then show that vertical plus everything universal.

// `color`: the vertical's brand colour in the UI kit (squares in the sidebar and on chips; data-c, handbook 13 "UI kit").
export const VERTICALS = {
  education: { label: 'Education', color: 'moss' },
  entertainment: { label: 'Entertainment', color: 'sage' },
  commercial: { label: 'Commercial', color: 'lichen' },
};
export const VERTICAL_KEYS = Object.keys(VERTICALS);
/** The value for "every vertical" in the address (?v=all) and in the stored choice. */
export const ALL = 'all';
export const UNIVERSAL_TYPES = ['logo', 'font', 'colour'];

/** Valid vertical keys, unique, in the canonical order. Accepts an array or its JSON text. */
export function cleanVerticals(v) {
  let list = v;
  if (typeof v === 'string') { try { list = JSON.parse(v); } catch { list = []; } }
  if (!Array.isArray(list)) return [];
  const set = new Set(list.map((x) => String(x).toLowerCase()));
  return VERTICAL_KEYS.filter((k) => set.has(k));
}
/** True when every entry is a known vertical (for validating what editors send). */
export const allKnown = (list) => Array.isArray(list) && list.every((x) => VERTICAL_KEYS.includes(String(x).toLowerCase()));

export const isUniversal = (a) => UNIVERSAL_TYPES.includes(a.type) || cleanVerticals(a.verticals).length === 0;
/** Is asset `a` shown in vertical `v`? ('' or 'all' = no filter.) */
export function inVertical(a, v) {
  if (!v || v === ALL || !VERTICALS[v]) return true;
  return isUniversal(a) || cleanVerticals(a.verticals).includes(v);
}
export const verticalLabel = (v) => (VERTICALS[v] ? VERTICALS[v].label : 'Everything');

// ---------- quick types (the buttons under the search) ----------
// The key asset types people jump to, in the owner's order. `types` are the stored asset types each one covers; `path`
// is its page. Colours also count the brand palette below (it is a page, not uploaded assets).
export const QUICK_TYPES = [
  { key: 'logos', label: 'Logos', types: ['logo'], path: '/c/logos' },
  { key: 'decks', label: 'Decks', types: ['deck'], path: '/c/decks' },
  { key: 'flyers', label: 'Flyers', types: ['flyer'], path: '/c/flyers' },
  { key: 'videos', label: 'Videos', types: ['video'], path: '/c/video' },
  { key: 'photography', label: 'Photography', types: ['photo'], path: '/c/photography' },
  { key: 'social', label: 'Social', types: ['social'], path: '/c/social' },
  { key: 'fonts', label: 'Fonts', types: ['font'], path: '/c/typography' },
  { key: 'colours', label: 'Colours', types: ['colour'], path: '/c/colours' },
];

// The brand palette, as it is already used across the platform: the Yondr Brand Guidelines' Dark Green, Lichen and
// Off-White, and Off-Black, the fourth wordmark colourway (Brand Hub, 02 Logos; scripts/seed-data.mjs). Only the HEX
// values are recorded in the codebase; RGB is worked out from them. CMYK and Pantone are not recorded anywhere here, so
// they are not shown (never guessed).
export const BRAND_COLOURS = [
  { name: 'Dark Green', hex: '#1C300B' },
  { name: 'Lichen', hex: '#DAFF6B' },
  { name: 'Off-White', hex: '#F4F9D1' },
  { name: 'Off-Black', hex: '#1E1E1E' },
].map((c) => ({ ...c, rgb: hexToRgb(c.hex) }));
export function hexToRgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
}

/** Quick types with how many assets each has in vertical `v` (published assets the person can see). */
export function quickTypeCounts(assets, v) {
  const seen = assets.filter((a) => inVertical(a, v));
  return QUICK_TYPES.map((q) => ({
    ...q,
    count: seen.filter((a) => q.types.includes(a.type)).length + (q.key === 'colours' ? BRAND_COLOURS.length : 0),
    universal: q.types.every((t) => UNIVERSAL_TYPES.includes(t)),
  }));
}

// ---------- links to one asset ----------
// Stable, shareable: /a/<id>/<slug>. Only the id matters (the slug is for people reading the link), so a renamed asset's
// old links, and the older /a/<id> form, keep working.
export function slugify(s, max = 60) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '') || 'asset';
}
export const assetSlug = (a) => slugify([a.title, a.variant].filter(Boolean).join(' '));
export const assetPath = (a) => `/a/${a.id}/${assetSlug(a)}`;
/** /a/<id> or /a/<id>/<slug> → the id; anything else → null. */
export function assetIdFromPath(path) {
  const m = /^\/a\/([a-z0-9]{1,40})(?:\/[a-z0-9-]{0,80})?\/?$/.exec(String(path || ''));
  return m ? m[1] : null;
}
