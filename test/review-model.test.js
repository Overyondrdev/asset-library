// Asset review (README "Asset review"): the viewer's pure rules (public/js/review-model.js) and which versions and pages
// the asset page offers it (src/assets.js reviewVersions).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as M from '../public/js/review-model.js';
import { isCurrentPage, pageVersionOf, reviewVersions } from '../src/assets.js';

const it = (id, o = {}) => ({ id, status: 'new', author_name: 'Val V.', created_at: `2026-12-0${id}T10:00:00Z`, mine: false, ...o });

test('filters: open by default, mine, questions, resolved, all; and a person', () => {
  const items = [it(1), it(2, { status: 'done' }), it(3, { mine: true }), it(4, { awaiting_author: true, author_name: 'Bea B.' }), it(5, { type: 'question' })];
  assert.deepEqual(M.filterItems(items).map((x) => x.id), [1, 3, 4, 5]);
  assert.deepEqual(M.filterItems(items, 'mine').map((x) => x.id), [3]);
  assert.deepEqual(M.filterItems(items, 'questions').map((x) => x.id), [4, 5]);
  assert.deepEqual(M.filterItems(items, 'resolved').map((x) => x.id), [2]);
  assert.equal(M.filterItems(items, 'all').length, 5);
  assert.deepEqual(M.filterItems(items, 'all', 'Bea B.').map((x) => x.id), [4]);
});

test('sort by position (page, top to bottom, left to right; general last) or newest; stable numbers', () => {
  const a = (page, x, y) => ({ surface: 's', page, x, y });
  const items = [it(1, { anchor: a(2, 0.1, 0.1) }), it(2, { anchor: a(1, 0.9, 0.5) }), it(3), it(4, { anchor: a(1, 0.1, 0.5) }), it(5, { anchor: a(1, 0.5, 0.1) })];
  assert.deepEqual(M.sortItems(items).map((x) => x.id), [5, 4, 2, 1, 3]);
  assert.deepEqual(M.sortItems(items, 'newest').map((x) => x.id), [5, 4, 3, 2, 1]);
  // By number (the panel's default): page first, then the order people left them; general comments last.
  assert.deepEqual(M.sortItems(items, 'number').map((x) => x.id), [2, 4, 5, 1, 3]);
  assert.deepEqual([...M.numberItems(items).entries()], [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]);
});

test('versions: a thread shows on the version it was left on, versions it was carried to; older open ones are listed apart', () => {
  const v1 = 'v1'; const v2 = 'v2';
  const left1 = it(1, { anchor: { page: 1, x: 0.1, y: 0.1, version: v1 } });
  const carried = it(2, { anchor: { page: 1, x: 0.1, y: 0.1, version: v1 }, carried: [v2] });
  const left2 = it(3, { anchor: { page: 2, x: 0.1, y: 0.1, version: v2 } });
  const noVersion = it(4, { anchor: { page: 1, x: 0.2, y: 0.2 } });
  const general = it(5);
  const doneOld = it(6, { status: 'done', anchor: { page: 1, x: 0.3, y: 0.3, version: v1 } });
  assert.equal(M.onVersion(left1, v2, v2), false);
  assert.equal(M.onVersion(carried, v2, v2), true);
  assert.equal(M.onVersion(noVersion, v2, v2), true);
  assert.equal(M.fromEarlier(left1, v2), true);
  assert.equal(M.fromEarlier(carried, v2), false);
  assert.equal(M.fromEarlier(doneOld, v2), false);
  const g = M.groupItems([left1, carried, left2, noVersion, general, doneOld], v2, v2, ['Front', 'Back']);
  assert.deepEqual(g.map((x) => [x.title, x.items.map((i) => i.id)]), [['Front', [2, 4]], ['Back', [3]], ['From earlier versions', [1]], ['Other versions', [6]], ['General (no exact spot)', [5]]]);
  assert.deepEqual(M.groupItems([left1, left2], v1, v2).map((x) => x.title), ['Page 1', 'Other versions']);
});

test('near here: open threads close to the spot on the same page and version, nearest first', () => {
  const items = [
    it(1, { anchor: { page: 1, x: 0.3, y: 0.2, version: 'v2' } }),
    it(2, { anchor: { page: 1, x: 0.33, y: 0.21, version: 'v2' } }),
    it(3, { anchor: { page: 2, x: 0.3, y: 0.2, version: 'v2' } }),
    it(4, { anchor: { page: 1, x: 0.31, y: 0.2, version: 'v2' }, status: 'done' }),
    it(5, { anchor: { page: 1, x: 0.8, y: 0.8, version: 'v2' } }),
    it(6, { anchor: { page: 1, x: 0.3, y: 0.2, version: 'v1' } }),
  ];
  assert.deepEqual(M.nearby(items, { x: 0.325, y: 0.205 }, { page: 1, versionId: 'v2', currentId: 'v2', ar: 0.77 }).map((x) => x.id), [2, 1]);
  assert.deepEqual(M.nearby(items, { x: 0.6, y: 0.6 }, { page: 1, versionId: 'v2', currentId: 'v2' }), []);
});

test('markers closer than 30 px merge into stacks', () => {
  const c = M.clusterMarkers([{ id: 1, sx: 100, sy: 100 }, { id: 2, sx: 110, sy: 112 }, { id: 3, sx: 300, sy: 100 }, { id: 4, sx: 120, sy: 90 }]);
  assert.deepEqual(c.map((g) => g.ids.sort()), [[1, 2, 4], [3]]);
  // A chain: each close to the next, so one stack (bubbles would otherwise overlap).
  assert.deepEqual(M.clusterMarkers([{ id: 1, sx: 0, sy: 0 }, { id: 2, sx: 25, sy: 0 }, { id: 3, sx: 50, sy: 0 }], 30).map((g) => g.ids), [[1, 2, 3]]);
});

test('view maths: fit, zoom around a point, keep the asset in view', () => {
  const f = M.fitView(1000, 800, 1236, 1600, 20);
  assert.ok(Math.abs(f.s - 760 / 1600) < 1e-9);
  assert.ok(Math.abs(f.tx - (1000 - 1236 * f.s) / 2) < 1e-9);
  const z = M.zoomAt(f, 2, 500, 400, f.s);
  // The point under the cursor stays put.
  assert.ok(Math.abs((500 - f.tx) / f.s - (500 - z.tx) / z.s) < 1e-9);
  assert.equal(M.zoomAt(f, 100, 0, 0, f.s).s, f.s * 8);
  const c = M.clampPan({ s: 1, tx: 5000, ty: -5000 }, 1000, 800, 1236, 1600);
  assert.deepEqual([c.tx, c.ty], [920, 80 - 1600]);
});

test('gestures become anchors: a spot, an area, an arrow (tip = the spot), a simplified highlight', () => {
  const ctx = { asset: 'smprevdemo', page: 2, version: 'v2', ar: 0.7725, label: 'Page 2' };
  assert.deepEqual(M.anchorFor({ kind: 'point', x: 0.123456, y: 0.5 }, ctx), { surface: 'smprevdemo', page: 2, version: 'v2', ar: 0.773, label: 'Page 2', x: 0.1235, y: 0.5 });
  const area = M.anchorFor({ kind: 'area', x0: 0.6, y0: 0.5, x1: 0.2, y1: 0.4 }, ctx);
  assert.deepEqual([area.x, area.y, area.w, area.h], [0.2, 0.4, 0.4, 0.1]);
  const arrow = M.anchorFor({ kind: 'arrow', x0: 0.5, y0: 0.7, x1: 0.3, y1: 0.8 }, ctx);
  assert.deepEqual([arrow.shape, arrow.x, arrow.y, arrow.x2, arrow.y2], ['arrow', 0.3, 0.8, 0.5, 0.7]);
  const pts = Array.from({ length: 400 }, (_, i) => [0.5 + 0.2 * Math.cos(i / 20), 0.5 + 0.2 * Math.sin(i / 20)]);
  const pen = M.anchorFor({ kind: 'pen', points: pts }, ctx);
  assert.equal(pen.shape, 'pen');
  assert.ok(pen.points.length <= 80 && pen.points.length > 8);
  assert.deepEqual([pen.x, pen.y], pen.points[0]);
});

test('labels for markers name the person, page, state and reactions; avatar colours are readable with white text', () => {
  const x = it(3, { anchor: { page: 1, x: 0.1, y: 0.1 }, message: 'The headline sits too close to the logo; give it more room please, it feels cramped right now.', reactions: { agree: 2 } });
  assert.equal(M.markerLabel(x, 3), 'Comment 3 by Val V., page 1, open, 2 agree: “The headline sits too close to the logo; give it more room …”');
  assert.match(M.markerLabel({ ...x, mine: true, awaiting_author: true }, 3), /question for you/);
  const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  for (const h of M.HUES) assert.ok(1.05 / (lum(h) + 0.05) >= 4.5, `${h} with white text`);
  assert.equal(M.hueColor(13), M.HUES[1]);
});

test('the review offers each version with its own pages; pages without a version belong to the current one', () => {
  const a = { id: 'f', type: 'flyer', current_version_id: 'v2', is_vector: 0 };
  const versions = [{ id: 'v2', version: 2, preview_key: 'p2' }, { id: 'v1', version: 1, preview_key: 'p1', width: 10, height: 20 }];
  const files = [
    { id: 'a1', label: 'Page 1', meta: { version: 'v1', width: 10, height: 20 } }, { id: 'a2', label: 'Page 2', meta: { version: 'v1' } },
    { id: 'b1', label: 'Page 1', meta: { version: 'v2' } }, { id: 'old', label: 'Page 1', meta: {} },
  ];
  const r = reviewVersions(a, versions, files, false);
  assert.deepEqual(r.map((v) => [v.id, v.current, v.pages.map((p) => p.id)]), [['v2', true, ['b1', 'old']], ['v1', false, ['a1', 'a2']]]);
  assert.equal(r[1].pages[0].src, '/files/f/a1');
  assert.equal(pageVersionOf({}, 'v2'), 'v2');
  assert.equal(isCurrentPage({ version: 'v1' }, 'v2'), false);
  // An older version without page images: its preview, only for people who may see older versions.
  const photo = { id: 'p', type: 'photo', current_version_id: 'v2' };
  assert.deepEqual(reviewVersions(photo, versions, [], false).map((v) => v.id), ['v2']);
  assert.deepEqual(reviewVersions(photo, versions, [], true).map((v) => [v.id, v.pages[0].src]), [['v2', '/files/a/p/preview?v=v2'], ['v1', '/files/a/p/preview?v=v1']]);
});

test('one vocabulary and a calm panel: five segments (Mine is a person filter), Resolved for done, the shortcuts list the tools', () => {
  assert.deepEqual(M.FILTERS.map(([, l]) => l), ['Open', 'For me', 'Waiting', 'Resolved', 'All']);
  assert.equal(M.STATUS.done, 'Resolved');
  assert.equal(M.STATUS.wont_do, 'Won’t change');
  assert.deepEqual(M.TOOL_KEYS, { c: 'comment', a: 'area', l: 'arrow', p: 'pen', h: 'hand' });
  for (const k of ['C', 'A', 'H', 'Esc']) assert.ok(M.SHORTCUTS.some(([key]) => key === k), k);
});

test('scale (v4): search, filters by round, page, person, type and waiting; groups; zoom levels; fine lines', () => {
  const r1 = { number: 1, version: 'v1', current: false }; const r2 = { number: 2, version: 'v2', current: true };
  const items = [
    it(1, { anchor: { page: 1, x: 0.1, y: 0.1, version: 'v1' }, status: 'done', message: 'Kerning is loose', type: 'design' }),
    it(2, { anchor: { page: 2, x: 0.1, y: 0.1, version: 'v2' }, message: 'Date too small', type: 'content', awaiting_author: true, author_name: 'Bea B.' }),
    it(3, { anchor: { page: 1, x: 0.5, y: 0.5, version: 'v2' }, message: 'Logo space', mine: true }),
    it(4, { anchor: null, message: 'Overall calmer', type: 'idea' }),
  ];
  const ids = (l) => l.map((x) => x.id);
  const ctx = { rounds: [r1, r2] };
  assert.deepEqual(ids(M.applyFilters(items, { seg: 'all', round: '1' }, ctx)), [1]);
  assert.deepEqual(ids(M.applyFilters(items, { seg: 'all', round: 'here' }, ctx)), [2, 3, 4]);
  assert.deepEqual(ids(M.applyFilters(items, { seg: 'all', round: 'all' }, ctx)), [1, 2, 3, 4]);
  assert.deepEqual(ids(M.applyFilters(items, { seg: 'waiting' }, ctx)), [2]);
  assert.deepEqual(ids(M.applyFilters(items, { seg: 'all', q: 'date small' }, ctx)), [2]);
  assert.deepEqual(ids(M.applyFilters(items, { seg: 'all', q: 'bea' }, ctx)), [2]);
  assert.deepEqual(ids(M.applyFilters(items, { seg: 'all', page: '1' }, ctx)), [1, 3]);
  assert.deepEqual(ids(M.applyFilters(items, { seg: 'all', type: 'idea' }, ctx)), [4]);
  assert.deepEqual(ids(M.applyFilters(items, { seg: 'all', person: '@me' }, ctx)), [3]);
  assert.deepEqual(M.groupBy(items, 'status').map((g) => [g.title, g.items.length]), [['Open', 3], ['Resolved', 1]]);
  assert.deepEqual(M.groupBy(items, 'person').map((g) => g.title), ['Val V.', 'Bea B.']);
  // Zoom: + and − step through 50/100/200/400 % and the two fits; lines stay fine.
  assert.equal(M.nextZoom(0.4, 1, [0.4, 0.62]), 0.5);
  assert.equal(M.nextZoom(0.5, 1, [0.4, 0.62]), 0.62);
  assert.equal(M.nextZoom(1, -1, [0.4, 0.62]), 0.62);
  assert.equal(M.nextZoom(4, 1, [0.4]), 4);
  assert.equal(M.strokeFor(1), 2);
  assert.equal(M.strokeFor(0.3), 1.25);
  assert.equal(M.strokeFor(2), 4);
});

test('live anchors from the feedback widget (usedufly1, ids 104 and 105) read as pins on v2, page 2, without rewriting', () => {
  const rows = [
    { id: 104, status: 'new', created_at: '2026-12-08T18:00:00Z', anchor: JSON.parse('{"surface":"usedufly1","page":2,"x":0.3506,"y":0.1189,"version":"vusedufly1v2","ar":0.773,"label":"Page 2"}') },
    { id: 105, status: 'new', created_at: '2026-12-08T18:01:00Z', anchor: JSON.parse('{"surface":"usedufly1","page":2,"x":0.2724,"y":0.8342,"version":"vusedufly1v2","ar":0.773,"label":"Page 2"}') },
    ...Array.from({ length: 10 }, (_, i) => ({ id: 94 + i, status: 'new', created_at: `2026-12-07T1${i}:00:00Z`, anchor: null })),
  ];
  const before = JSON.stringify(rows);
  const v1 = 'vusedufly1'; const v2 = 'vusedufly1v2';
  // On v2 (current), page 2: both pins, at their exact spots; nothing on v1.
  const onV2 = rows.filter((it) => it.anchor && (it.anchor.page || 1) === 2 && M.onVersion(it, v2, v2));
  assert.deepEqual(onV2.map((it) => [it.id, it.anchor.x, it.anchor.y]), [[104, 0.3506, 0.1189], [105, 0.2724, 0.8342]]);
  assert.equal(rows.filter((it) => M.onVersion(it, v1, v2)).length, 0);
  // The panel: page 2's group holds 104 and 105; the 10 older ones are "General (no exact spot)", all visible.
  const groups = M.groupItems(M.filterItems(rows, 'all'), v2, v2, ['Page 1', 'Page 2']);
  assert.deepEqual(groups.map((g) => [g.title, g.items.length]), [['Page 2', 2], ['General (no exact spot)', 10]]);
  assert.equal(M.applyFilters(rows, { seg: 'open', round: 'here' }, { rounds: [] }).length, 12);
  assert.equal(JSON.stringify(rows), before, 'read only: nothing rewritten');
});

test('the running conversation: recognised, kept out of comments, messages in order without internal notes', async () => {
  const { isConversation, conversationMessages, CONVERSATION_TITLE } = await import('../public/js/review-model.js');
  const root = { id: 7, title: CONVERSATION_TITLE, anchor: null, message: 'First', author_name: 'Bea', created_at: '2026-12-23T10:00:00Z' };
  assert.equal(isConversation(root), true);
  assert.equal(isConversation({ ...root, anchor: { page: 1, x: 0.1, y: 0.1 } }), false, 'a pinned comment is never the conversation');
  assert.equal(isConversation({ ...root, title: null }), false, 'a general comment stays a comment');
  const msgs = conversationMessages([root], new Map([[7, { comments: [
    { id: 2, body: 'Second', author_name: 'Cy', created_at: '2026-12-23T11:00:00Z' },
    { id: 3, body: 'Team only', author_name: 'Ada', internal: 1, created_at: '2026-12-23T11:30:00Z' },
  ] }]]));
  assert.deepEqual(msgs.map((m) => m.body), ['First', 'Second']);
});
