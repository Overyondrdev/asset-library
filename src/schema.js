import { RETIRED_GUIDELINES, REWORDED_GUIDELINES, SEED_AT, SEEDED_GUIDELINES } from './guidelines-seed.js';
import { sleep } from './util.js';
import { TOUR_TABLE } from './tour.js';

// D1 schema for the Yondr Asset Library (its OWN database `yondr-asset-library`, binding DB). Applied idempotently when
// the database is older than this code (SCHEMA_VERSION), so a fresh database needs no manual migration (scripts/seed.mjs
// also writes SCHEMA). The first request of each isolate reads one row (schema_meta) instead of running the whole DDL
// and the guideline seed: on 9 Dec 2026 that per-isolate work (~6 sequential D1 round trips) made Ops' deep check
// (GET /api/ops/usage) take 1–4 s against a 5 s limit, the same pattern that tripped the feedback tool's check.
// Every change must be ADDITIVE and IDEMPOTENT (`IF NOT EXISTS`; new nullable columns via ADDED_COLUMNS).
// Never drop, rename or rewrite. Assets are never hard-deleted: they are archived.

// Bump SCHEMA_VERSION whenever SCHEMA, ADDED_COLUMNS or the seeded guidelines (src/guidelines-seed.js) change
// (test/schema-version.test.js fails until you do): the stored version decides whether an isolate runs the DDL and
// the seed. It only ever goes up (a rollback never lowers it).
export const SCHEMA_VERSION = 9; // 9: assets.reviewers (31 Dec 2026: the requester reviews the asset); // 8: slide order during a deck's review and its log (23 Dec 2026); 7: each person's email choices (email_prefs columns); 6: the email rule's tables (20 Dec 2026); 5: tour_progress (13 Dec 2026); 3: the Exposure and Milling typeface guideline; 4: its wording, "-20"/"-50" name styles (11 Dec 2026)

export const SCHEMA = [
  // One row per key; schema_version = the SCHEMA_VERSION last applied in full.
  `CREATE TABLE IF NOT EXISTS schema_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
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
  // Emails the library decided to send (src/notify.js), one row per item in the email. Written whether or not email is
  // on.
  `CREATE TABLE IF NOT EXISTS notify_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,                 -- submitted | returned | request_new | expiring | summary (emails sent)
    recipient TEXT NOT NULL,
    ref TEXT,                           -- what it was about, when it must not repeat (e.g. <asset>:<expiry date>)
    actor TEXT,
    at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS notify_log_ref ON notify_log(kind, recipient, ref, at)`,
  // The platform's email rule (handbook 06 "Emails to people", 20 Dec 2026; src/mailrules.js, src/notify.js).
  // The bell (Notifications): everything the library tells a person, emailed or not. Kept (read_at marks it read).
  `CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipient TEXT NOT NULL,
    kind TEXT NOT NULL,                 -- src/mailrules.js KINDS
    ref TEXT,                           -- the item: asset:<id> | request:<id> (overdue: <ask kind>:<item>:<round>)
    actor TEXT,
    title TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '',
    path TEXT NOT NULL DEFAULT '/',
    created_at TEXT NOT NULL,
    read_at TEXT,
    summarized_at TEXT                  -- it was in a daily summary
  )`,
  `CREATE INDEX IF NOT EXISTS notifications_recipient ON notifications(recipient, created_at)`,
  // Each person's email settings: the daily summary (off = NULL, or 'HH:00' New York time). Asks are always on.
  `CREATE TABLE IF NOT EXISTS email_prefs (
    email TEXT PRIMARY KEY,
    summary_time TEXT,
    summary_last TEXT,                  -- New York date the summary last went out (or was skipped as empty)
    updated_at TEXT NOT NULL
  )`,
  // Asks (a person is asked to act): never twice, at most two reminders, then overdue + one bell note to the asker.
  `CREATE TABLE IF NOT EXISTS email_asks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,                 -- submitted | request_new | returned | expiring
    ref TEXT NOT NULL,                  -- the item (asset:<id> | request:<id>)
    round TEXT NOT NULL,                -- which ask: the time it was made (expiring: the expiry date)
    recipient TEXT NOT NULL,
    asker TEXT,                         -- who asked (NULL for the library's own expiry check)
    label TEXT NOT NULL,
    path TEXT NOT NULL,
    created_at TEXT NOT NULL,
    reminders INTEGER NOT NULL DEFAULT 0,
    last_reminder_at TEXT,
    overdue_at TEXT,
    closed_at TEXT
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS email_asks_once ON email_asks(kind, ref, round, recipient)`,
  `CREATE INDEX IF NOT EXISTS email_asks_open ON email_asks(closed_at, recipient)`,
  // Emails to go out (asks and reminders; claimed by sent_at so two requests never send one twice). Asks are due at
  // once (never held, handbook 06). Sent rows keep sent_at (nothing is deleted).
  `CREATE TABLE IF NOT EXISTS email_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipient TEXT NOT NULL,
    kind TEXT NOT NULL,
    ref TEXT NOT NULL,
    actor TEXT,
    reminder INTEGER NOT NULL DEFAULT 0, -- 0 = the ask itself, 1 or 2 = a reminder
    payload TEXT NOT NULL DEFAULT '{}', -- { label, path, note, quote, by, date }
    due_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    sent_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS email_queue_due ON email_queue(sent_at, due_at)`,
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
  // The tour: which version each person has seen (src/tour.js, handbook 13 "Tours").
  TOUR_TABLE,
  // Slide order during a deck's review and its change log (src/deckorder.js; owner, 23 Dec 2026). Append-only log.
  `CREATE TABLE IF NOT EXISTS deck_orders (
    asset_id TEXT NOT NULL,
    version_id TEXT NOT NULL,
    slide_order TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (asset_id, version_id)
  )`,
  `CREATE TABLE IF NOT EXISTS deck_order_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id TEXT NOT NULL,
    version_id TEXT NOT NULL,
    at TEXT NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '{}'
  )`,
  `CREATE INDEX IF NOT EXISTS deck_order_log_asset ON deck_order_log(asset_id, version_id, id)`,
];

// New nullable columns on existing tables: [table, column, type]. Added once, skipped when present.
export const ADDED_COLUMNS = [
  // Who reviews this asset while it's in review, besides Reviewers and Brand admins (owner, 31 Dec 2026: "The
  // requester reviews the asset"): a JSON array of emails. The person whose request it answers is added automatically.
  ['assets', 'reviewers', 'TEXT'],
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
  // SHA-256 of a finished upload, worked out by the Worker from the stored bytes (src/uploads.js, 10 Dec 2026). A new
  // version keeps this one, never a hash the browser claims. NULL for uploads before then.
  ['uploads', 'sha256', 'TEXT'],
  // Each person's email choices (handbook 06 "Email settings: each person chooses", 20 Dec 2026; src/mailrules.js
  // effectivePrefs). NULL = the default; an older summary_time maps to "Everything else: Daily roundup at that hour".
  ['email_prefs', 'asks_mode', 'TEXT'],       // now | twice
  ['email_prefs', 'updates_mode', 'TEXT'],    // off | daily | weekly
  ['email_prefs', 'roundup_hour', 'TEXT'],    // 'HH:00' Eastern
  ['email_prefs', 'roundup_day', 'INTEGER'],  // 0 (Sunday) – 6, weekly roundups
  ['email_prefs', 'working_days', 'INTEGER'], // 1 = daily roundups only on working days
];

async function addMissingColumns(db) {
  // One PRAGMA per table (not per column), all in one round trip.
  const tables = [...new Set(ADDED_COLUMNS.map(([t]) => t))];
  const infos = await db.batch(tables.map((t) => db.prepare(`PRAGMA table_info(${t})`)));
  const have = new Map(tables.map((t, i) => [t, new Set(((infos[i] && infos[i].results) || []).map((c) => c.name))]));
  for (const [table, col, type] of ADDED_COLUMNS) {
    if (have.get(table).has(col)) continue;
    try {
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`).run();
    } catch (e) {
      // Another isolate added it at the same moment.
      if (!/duplicate column/i.test(String(e && e.message))) throw e;
    }
  }
}

// Record the version in the same batch as the guideline seed (the last step), so it is written only once everything
// before it succeeded. Never lowers it.
const RECORD_VERSION = `INSERT INTO schema_meta (key, value, updated_at) VALUES ('schema_version', ?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  WHERE CAST(schema_meta.value AS INTEGER) < CAST(excluded.value AS INTEGER)`;

// A retired seed is archived (kept, like every guideline), only if it still is exactly the seed: an owner's edit wins.
const RETIRE_GUIDELINE = `UPDATE guidelines SET archived_at = ?, updated_by = 'system (seed)', updated_at = ?
  WHERE id = ? AND archived_at IS NULL AND created_by = 'system (seed)' AND updated_by = 'system (seed)' AND updated_at = ?`;
// A reworded seed gets today's seed text, only if it still is exactly the old seed text and unedited: an owner's edit wins.
const REWORD_GUIDELINE = `UPDATE guidelines SET body = ?
  WHERE id = ? AND body = ? AND created_by = 'system (seed)' AND updated_by = 'system (seed)' AND updated_at = ?`;
const SEED_GUIDELINE = 'INSERT OR IGNORE INTO guidelines (id, scope, scope_key, title, body, links, images, source, sort, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';

/** The whole schema, every time it is called: tables, missing columns, the guideline seed, then the version. */
export async function applySchema(db, version = SCHEMA_VERSION) {
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  await addMissingColumns(db);
  // Guidelines that already exist in the brand material (src/guidelines.js SEEDED): added once, never overwritten, so
  // an owner's edits (or archiving one) stay.
  await db.batch([
    ...SEEDED_GUIDELINES.map((g) => db.prepare(SEED_GUIDELINE)
      .bind(g.id, g.scope, g.scope_key, g.title, g.body, JSON.stringify(g.links || []), '[]', g.source || '', g.sort || 0, 'system (seed)', SEED_AT, 'system (seed)', SEED_AT)),
    ...REWORDED_GUIDELINES.map((r) => db.prepare(REWORD_GUIDELINE)
      .bind(SEEDED_GUIDELINES.find((g) => g.id === r.id).body, r.id, r.from, SEED_AT)),
    ...RETIRED_GUIDELINES.map((id) => db.prepare(RETIRE_GUIDELINE).bind(new Date().toISOString(), new Date().toISOString(), id, SEED_AT)),
    db.prepare(RECORD_VERSION).bind(String(version), new Date().toISOString()),
  ]);
}

/** The schema version stored in the database; 0 when there is none yet (or no schema_meta table). */
export async function storedVersion(db) {
  try {
    const row = await db.prepare("SELECT value FROM schema_meta WHERE key = 'schema_version'").first();
    const n = row ? parseInt(row.value, 10) : 0;
    return Number.isFinite(n) ? n : 0;
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return 0;
    throw e;
  }
}

/** applySchema(), retried: D1 now and then answers "internal error" for a moment (seen 4 Dec 2026). */
export async function applyWithRetry(db, { tries = 3, wait = sleep, version = SCHEMA_VERSION } = {}) {
  for (let i = 1; ; i++) {
    try { return await applySchema(db, version); } catch (e) {
      if (i >= tries) throw e;
      await wait(150 * i * i);
    }
  }
}

/** One cheap read; the full DDL and seed only when the database is older than this code. Exported for tests. */
export async function upgradeIfNeeded(db, { version = SCHEMA_VERSION, tries = 3, wait = sleep } = {}) {
  let have;
  for (let i = 1; ; i++) {
    try { have = await storedVersion(db); break; } catch (e) {
      if (i >= tries) throw e;
      await wait(150 * i * i);
    }
  }
  if (have >= version) return { applied: false, version: have };
  await applyWithRetry(db, { tries, wait, version });
  return { applied: true, version };
}

// Remember only that the schema is done, never the promise: a promise made in one request can't be awaited by
// another once the first request ends (workerd: "This promise was created by a request that has since ended"), so
// a shared promise failed every request waiting on it whenever the first one was cancelled (17 Dec 2026).
let ready = false;
/**
 * Once per isolate: read the stored schema version and, only if it is older than SCHEMA_VERSION, create missing
 * tables/columns and seed the guidelines. Two requests or isolates upgrading at once
 * is safe (every statement is idempotent, a duplicate column is ignored, the version only goes up).
 */
export async function ensureSchema(db) {
  if (ready) return;
  await upgradeIfNeeded(db);
  ready = true;
}
/**
 * For ordinary requests: the schema already exists in production, so a failed check must not take the site down.
 * Logs and carries on; the next request tries again. (Staging tools and the Ops token still await ensureSchema.)
 */
export async function ensureSchemaSoft(db) {
  try { await ensureSchema(db); } catch (e) { console.error('schema check failed; serving anyway', e); }
}
/** For tests: forget that the schema was applied in this isolate (each test uses a fresh database). */
export function resetSchemaCache() { ready = false; }
