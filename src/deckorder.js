// Slide order during a deck's review (owner, 23 Dec 2026: "when people are viewing and commenting on decks they can see
// the slides in their order and adjust the order. The system needs to keep a log of the changes people make while they
// are reviewing so that we know what changed. This log needs to be exportable with any feedback").
//
// One proposed order per deck version (deck_orders: the slides' original numbers in their new order; no row = as
// uploaded) and an append-only log of every change (deck_order_log: who, when, what). Slides keep their original
// numbers everywhere, so comments stay attached to the right slide. The order never changes the stored files.
//
//   GET  /api/assets/:id/order?version=<id>   → { version, slides, order, changed, log, can_edit }
//   POST /api/assets/:id/order                 { version, action: 'move', slide, to, expect } | { version, action: 'reset', expect }
//
// Who: anyone who can see the deck reads it; while it is in review (not published, not archived) anyone who can see it
// may change the order (reviewers comment on drafts open for feedback); once published, Brand admins and owners only.
// `expect` is the order the person was looking at: a change made meanwhile by someone else answers 409 with the latest.
import { atLeast } from './auth.js';
import { pageVersionOf, loadVisible } from './assets.js';
import { bad, forbidden, HttpError } from './http.js';
import { audit, nowIso, parseJson, str } from './util.js';

// Tables: deck_orders and deck_order_log in src/schema.js (SCHEMA_VERSION 8).

/** A readable name when the directory has none (the log goes into exported reports: no email addresses). */
export const nameFromEmail = (e) => String(e || '').split('@')[0].split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || 'Someone';
const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

/** Move original slide `slide` to position `to` (1-based) in `order`. Pure. */
export function moveSlide(order, slide, to) {
  const from = order.indexOf(slide);
  if (from < 0) throw bad('That slide isn\'t in this deck.');
  const t = Math.max(1, Math.min(order.length, to)) - 1;
  const next = order.slice();
  next.splice(from, 1);
  next.splice(t, 0, slide);
  return { order: next, from: from + 1, to: t + 1 };
}

/** A stored order that no longer fits the slides (a different count) falls back to the original order. */
export function validOrder(order, n) {
  return Array.isArray(order) && order.length === n && same([...order].sort((x, y) => x - y), range(n)) ? order : range(n);
}

async function deckVersion(env, user, id, versionId) {
  const a = await loadVisible(env, user, id);
  if (a.type !== 'deck') throw bad('Slide order is for decks.');
  const vid = str(versionId, 80) || a.current_version_id;
  const v = vid ? await env.DB.prepare('SELECT id, version FROM asset_versions WHERE id = ? AND asset_id = ?').bind(vid, a.id).first() : null;
  if (!v) throw bad('That version isn\'t part of this deck.');
  const pages = (await env.DB.prepare("SELECT meta FROM asset_files WHERE asset_id = ? AND kind = 'page' AND archived_at IS NULL").bind(a.id).all()).results;
  const slides = pages.filter((f) => pageVersionOf(parseJson(f.meta, {}), a.current_version_id) === v.id).length;
  if (slides < 2) throw bad('This version has no slides to order.');
  return { a, v, slides };
}

export const canReorder = (user, a) => a.status !== 'archived' && (a.status !== 'published' || atLeast(user, 'admin'));

async function state(env, user, a, v, slides) {
  const row = await env.DB.prepare('SELECT slide_order FROM deck_orders WHERE asset_id = ? AND version_id = ?').bind(a.id, v.id).first();
  const order = validOrder(parseJson(row && row.slide_order, null), slides);
  const rows = (await env.DB.prepare(`SELECT l.id, l.at, l.actor, l.action, l.detail, p.name FROM deck_order_log l LEFT JOIN people_seen p ON p.email = l.actor
    WHERE l.asset_id = ? AND l.version_id = ? ORDER BY l.id LIMIT 1000`).bind(a.id, v.id).all()).results;
  const log = rows.map((r) => ({ id: r.id, at: r.at, by: r.name || nameFromEmail(r.actor), action: r.action, ...parseJson(r.detail, {}) }));
  return { version: v.id, version_number: v.version, slides, order, changed: !same(order, range(slides)), log, can_edit: canReorder(user, a) };
}

export async function getOrder(env, user, id, versionId) {
  const { a, v, slides } = await deckVersion(env, user, id, versionId);
  return state(env, user, a, v, slides);
}

export async function changeOrder(env, user, id, b = {}) {
  const { a, v, slides } = await deckVersion(env, user, id, b.version);
  if (!canReorder(user, a)) throw forbidden(a.status === 'published' ? 'The order of a published deck is changed by Brand admins.' : 'This deck can\'t be changed.');
  const cur = await state(env, user, a, v, slides);
  if (Array.isArray(b.expect) && !same(b.expect.map(Number), cur.order)) throw new HttpError(409, 'Someone changed the order meanwhile: here is the latest.', cur);
  let next; let detail;
  if (b.action === 'move') {
    const slide = Number(b.slide); const to = Number(b.to);
    if (!Number.isInteger(slide) || !Number.isInteger(to)) throw bad('Which slide, and where to?');
    const m = moveSlide(cur.order, slide, to);
    if (m.from === m.to) return cur;
    next = m.order; detail = { slide, from: m.from, to: m.to, order: next };
  } else if (b.action === 'reset') {
    if (!cur.changed) return cur;
    next = range(slides); detail = { previous: cur.order, order: next };
  } else throw bad('Unknown action.');
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO deck_orders (asset_id, version_id, slide_order, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(asset_id, version_id) DO UPDATE SET slide_order = excluded.slide_order, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(a.id, v.id, JSON.stringify(next), user.email, now),
    env.DB.prepare('INSERT INTO deck_order_log (asset_id, version_id, at, actor, action, detail) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(a.id, v.id, now, user.email, b.action, JSON.stringify(detail)),
  ]);
  await audit(env.DB, user.email, 'asset.slide_order', a.id, { version: v.id, action: b.action, ...detail });
  return state(env, user, a, v, slides);
}
