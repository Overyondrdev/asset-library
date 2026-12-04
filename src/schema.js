import { SEED_AT, SEEDED_GUIDELINES } from './guidelines-seed.js';

// D1 schema for the Yondr Asset Library (its OWN database `yondr-asset-library`, binding DB). Applied idempotently on
// the first API request of each isolate (and by scripts/seed.mjs), so a fresh database needs no manual migration.
// Every change must be ADDITIVE and IDEMPOTENT (`IF NOT EXISTS`; new nullable columns via ADDED_COLUMNS).
// Never drop, rename or rewrite. Assets are never hard-deleted: they are archived.
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_by TEXT,
    updated_at TEXT NOT NULL
  )`,
  // Roles beyond Viewer (every signed-in member of staff is a Viewer). Owners also come from the OWNER_EMAILS secret.
  `CREATE TABLE IF NOT EXISTS roles (
    email TEXT PRIMARY KEY,
    role TEXT NOT NULL,                -- contributor | admin | owner
    name TEXT,
    added_by TEXT NOT NULL,
    added_at TEXT NOT NULL
  )`,
  // Everyone who has used the library (for "last seen" on People; no other personal data).
  `CREATE TABLE IF NOT EXISTS people_seen (
    email TEXT PRIMARY KEY,
    name TEXT,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL
  )`,
  // One row per asset. `type` is open-ended (logo, font, photo, deck, flyer, social, icon, template, video, product,
  // document, colour, ...);
  // per-type extras live in `meta` (JSON). Guidance and rights are first-class columns because people filter on them.
  `CREATE TABLE IF NOT EXISTS assets (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft', -- draft | review | published | archived
    family TEXT,                        -- groups variants (e.g. the colourways of one logo)
    variant TEXT,                       -- e.g. "Lichen"
    current_version_id TEXT,
    use_when TEXT NOT NULL DEFAULT '',
    dont_use TEXT NOT NULL DEFAULT '',
    best_on TEXT NOT NULL DEFAULT '[]', -- JSON array of background keys (paper, dark-green, off-white, black, white, lichen, photo-dark, photo-light)
    clear_space TEXT NOT NULL DEFAULT '',
    min_size TEXT NOT NULL DEFAULT '',
    colors TEXT NOT NULL DEFAULT '[]',  -- JSON [{ name, hex, rgb, cmyk, pantone }]
    color_names TEXT NOT NULL DEFAULT '', -- searchable words (e.g. "lichen green light")
    guidelines_url TEXT NOT NULL DEFAULT '',
    credit TEXT NOT NULL DEFAULT '',
    rights_holder TEXT NOT NULL DEFAULT '',
    allowed_uses TEXT NOT NULL DEFAULT '',
    rights_expires TEXT,                -- YYYY-MM-DD; expired assets are hidden from everyone but Brand admins
    people_note TEXT NOT NULL DEFAULT '',
    contains_minors INTEGER NOT NULL DEFAULT 0,
    orientation TEXT,                   -- landscape | portrait | square
    width INTEGER,
    height INTEGER,
    format TEXT,                        -- MIME type of the current original
    is_vector INTEGER NOT NULL DEFAULT 0,
    has_alpha INTEGER NOT NULL DEFAULT 0,
    focal_x REAL NOT NULL DEFAULT 0.5,
    focal_y REAL NOT NULL DEFAULT 0.5,
    meta TEXT NOT NULL DEFAULT '{}',
    folder_path TEXT NOT NULL DEFAULT '',
    sha256 TEXT,
    featured INTEGER NOT NULL DEFAULT 0,
    sort INTEGER NOT NULL DEFAULT 0,
    download_count INTEGER NOT NULL DEFAULT 0,
    view_count INTEGER NOT NULL DEFAULT 0,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_by TEXT,
    updated_at TEXT NOT NULL,
    submitted_at TEXT,
    published_by TEXT,
    published_at TEXT,
    archived_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS assets_status ON assets(status, type)`,
  `CREATE INDEX IF NOT EXISTS assets_family ON assets(family)`,
  `CREATE INDEX IF NOT EXISTS assets_sha ON assets(sha256)`,
  // Every uploaded version of an asset's main file. Restoring = pointing current_version_id at an older row.
  `CREATE TABLE IF NOT EXISTS asset_versions (
    id TEXT PRIMARY KEY,
    asset_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    original_key TEXT NOT NULL,
    original_name TEXT NOT NULL,
    original_type TEXT NOT NULL,
    original_size INTEGER NOT NULL,
    master_key TEXT,                    -- web master (JPEG) when the original can't be transformed (TIFF > 20 MB, ...)
    master_type TEXT,
    master_size INTEGER,
    preview_key TEXT,
    thumb_key TEXT,
    width INTEGER,
    height INTEGER,
    sha256 TEXT,
    note TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS asset_versions_asset ON asset_versions(asset_id, version)`,
  // Extra files on an asset: other formats (EPS, PDF, AI, PNG lockups), font weights, font ZIPs.
  `CREATE TABLE IF NOT EXISTS asset_files (
    id TEXT PRIMARY KEY,
    asset_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'format', -- format | font | zip | other | page (an image of one page, shown on the asset page)
    label TEXT NOT NULL,
    key TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    size INTEGER NOT NULL,
    meta TEXT NOT NULL DEFAULT '{}',
    sort INTEGER NOT NULL DEFAULT 0,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    archived_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS asset_files_asset ON asset_files(asset_id)`,
  // Cached derivatives (src/render.js): one per (version, parameters). Each is created, and paid for, once.
  `CREATE TABLE IF NOT EXISTS renditions (
    cache_key TEXT PRIMARY KEY,
    asset_id TEXT NOT NULL,
    version_id TEXT NOT NULL,
    params TEXT NOT NULL,
    r2_key TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    width INTEGER,
    height INTEGER,
    created_by TEXT,
    created_at TEXT NOT NULL,
    hits INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS renditions_asset ON renditions(asset_id)`,
  `CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    type_hint TEXT,                     -- the asset type it mostly holds (for the tile icon)
    cover_asset_id TEXT,
    featured INTEGER NOT NULL DEFAULT 0,
    folder_match TEXT NOT NULL DEFAULT '[]', -- JSON array of imported folder paths that map onto this collection
    rights_default TEXT NOT NULL DEFAULT '',
    people_note_default TEXT NOT NULL DEFAULT '',
    minors_default INTEGER NOT NULL DEFAULT 0,
    sort INTEGER NOT NULL DEFAULT 0,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    archived_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS asset_collections (
    asset_id TEXT NOT NULL,
    collection_id TEXT NOT NULL,
    added_at TEXT NOT NULL,
    PRIMARY KEY (asset_id, collection_id)
  )`,
  `CREATE INDEX IF NOT EXISTS asset_collections_collection ON asset_collections(collection_id)`,
  `CREATE TABLE IF NOT EXISTS asset_tags (
    asset_id TEXT NOT NULL,
    tag TEXT NOT NULL,
    PRIMARY KEY (asset_id, tag)
  )`,
  `CREATE INDEX IF NOT EXISTS asset_tags_tag ON asset_tags(tag)`,
  `CREATE TABLE IF NOT EXISTS downloads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id TEXT NOT NULL,
    version_id TEXT,
    email TEXT NOT NULL,
    kind TEXT NOT NULL,                 -- original | preset | custom | file | zip
    preset TEXT,
    format TEXT,
    width INTEGER,
    height INTEGER,
    bytes INTEGER,
    at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS downloads_email ON downloads(email, at)`,
  `CREATE INDEX IF NOT EXISTS downloads_asset ON downloads(asset_id, at)`,
  // Searches people ran (no names: only the words and how many results), so the brand team sees gaps.
  `CREATE TABLE IF NOT EXISTS searches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    q TEXT NOT NULL,
    results INTEGER NOT NULL,
    at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS searches_at ON searches(at)`,
  // "Can't find it?" requests. forwarded_to / forwarded_ref: set when a Brand admin notes the Marketing Requests ref it went to.
  `CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    what TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    asset_type TEXT,
    needed_by TEXT,
    search_q TEXT,
    email TEXT NOT NULL,
    name TEXT,
    status TEXT NOT NULL DEFAULT 'open', -- open | in_progress | done | declined
    response TEXT NOT NULL DEFAULT '',
    asset_id TEXT,
    handled_by TEXT,
    forwarded_to TEXT,
    forwarded_ref TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS requests_status ON requests(status, created_at)`,
  // Multipart/single uploads in progress (src/uploads.js). Completed ones are referenced by asset versions/files.
  `CREATE TABLE IF NOT EXISTS uploads (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL,
    r2_upload_id TEXT,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    parts TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'open', -- open | complete | used | aborted
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    completed_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT,
    detail TEXT NOT NULL DEFAULT '{}'
  )`,
  `CREATE INDEX IF NOT EXISTS audit_at ON audit(at)`,
  // Unique Cloudflare Images transformations created per calendar month (UTC), for the usage guard.
  `CREATE TABLE IF NOT EXISTS transform_usage (
    month TEXT PRIMARY KEY,             -- YYYY-MM
    count INTEGER NOT NULL DEFAULT 0,
    refused INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  )`,
  // Emails the library decided to send (src/notify.js, src/daily.js): for "at most once" rules (expiry reminders once
  // per asset and date; review emails at most every 15 minutes per submitter). Written whether or not email is on.
  `CREATE TABLE IF NOT EXISTS notify_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,                 -- submitted | approved | returned | request_new | request_answer | expiring
    recipient TEXT NOT NULL,
    ref TEXT,                           -- what it was about, when it must not repeat (e.g. <asset>:<expiry date>)
    actor TEXT,
    at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS notify_log_ref ON notify_log(kind, recipient, ref, at)`,
  // Brand guidelines shown in the "Brand guidelines" modal on asset pages (src/guidelines.js). The modal shows the most
  // specific level that has any: the asset's own (scope 'asset', scope_key = asset id), else its collections'
  // ('collection', collection id), else its type's ('type', e.g. logo). Owners edit them; never deleted (archived_at).
  // body: plain text with "## " headings and "- " bullets, rendered escaped (no HTML). links: JSON [{ label, url }]
  // (https only). images: JSON [{ asset_id, caption }] (library assets, shown only to people who can see them).
  `CREATE TABLE IF NOT EXISTS guidelines (
    id TEXT PRIMARY KEY,
    scope TEXT NOT NULL,                -- asset | collection | type
    scope_key TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    links TEXT NOT NULL DEFAULT '[]',
    images TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL DEFAULT '',    -- where the content comes from (e.g. the Logo guidelines PDF)
    sort INTEGER NOT NULL DEFAULT 0,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_by TEXT,
    updated_at TEXT NOT NULL,
    archived_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS guidelines_scope ON guidelines(scope, scope_key)`,
  // Personal collections ("Add to my collection"): each person's own, private (every query is keyed by email).
  // A collection is archived, never deleted; items are a link table (removing an item deletes only the link).
  `CREATE TABLE IF NOT EXISTS user_collections (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    archived_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS user_collections_email ON user_collections(email)`,
  `CREATE TABLE IF NOT EXISTS user_collection_items (
    collection_id TEXT NOT NULL,
    asset_id TEXT NOT NULL,
    email TEXT NOT NULL,
    added_at TEXT NOT NULL,
    PRIMARY KEY (collection_id, asset_id)
  )`,
  `CREATE INDEX IF NOT EXISTS user_collection_items_email ON user_collection_items(email)`,
];

// New nullable columns on existing tables: [table, column, type]. Added once, skipped when present.
export const ADDED_COLUMNS = [
  // Verticals (Education, Entertainment, Commercial) as a JSON array, e.g. ["education"]. NULL = universal: shown in
  // every vertical (public/js/verticals.js). Logos, fonts and colours are universal whatever is stored here.
  ['assets', 'verticals', 'TEXT'],
  // Who featured an asset on the home page (Featured assets) and when; `featured` itself is the older column.
  ['assets', 'featured_at', 'TEXT'],
  ['assets', 'featured_by', 'TEXT'],
  // "Draft: open for feedback" (Dec 2026): 1 on a draft that every signed-in member of staff may see and comment on
  // with the Feedback button, but only Brand admins, owners and its uploader may download (src/assets.js canDownload).
  // NULL = an ordinary draft (or any other status). Cleared when the asset leaves draft.
  ['assets', 'feedback_open', 'INTEGER'],
];

let ready = null;
async function apply(db) {
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  for (const [table, col, type] of ADDED_COLUMNS) {
    const cols = (await db.prepare(`PRAGMA table_info(${table})`).all()).results.map((r) => r.name);
    if (!cols.includes(col)) await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`).run();
  }
  // Guidelines that already exist in the brand material (src/guidelines.js SEEDED): added once, never overwritten, so
  // an owner's edits (or archiving one) stay.
  await db.batch(SEEDED_GUIDELINES.map((g) => db.prepare('INSERT OR IGNORE INTO guidelines (id, scope, scope_key, title, body, links, images, source, sort, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(g.id, g.scope, g.scope_key, g.title, g.body, JSON.stringify(g.links || []), '[]', g.source || '', g.sort || 0, 'system (seed)', SEED_AT, 'system (seed)', SEED_AT)));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** apply(), retried: D1 now and then answers "internal error" for a moment (seen 4 Dec 2026). */
export async function applyWithRetry(db, { tries = 3, wait = sleep } = {}) {
  for (let i = 1; ; i++) {
    try { return await apply(db); } catch (e) {
      if (i >= tries) throw e;
      await wait(150 * i * i);
    }
  }
}
/** Create missing tables/columns once per isolate. */
export function ensureSchema(db) {
  if (!ready) ready = applyWithRetry(db).catch((e) => { ready = null; throw e; });
  return ready;
}
/**
 * For ordinary requests: the schema already exists in production, so a failed check must not take the site down.
 * Logs and carries on; the next request tries again. (Staging tools and the Ops token still await ensureSchema.)
 */
export async function ensureSchemaSoft(db) {
  try { await ensureSchema(db); } catch (e) { console.error('schema check failed; serving anyway', e); }
}
/** For tests: forget that the schema was applied (each test uses a fresh database). */
export function resetSchemaCache() { ready = null; }
