// Feedback reports (public/js/review-export.js): which comments a report covers, where each points in words, and the two
// reports (for people, for an agent) carrying everything needed to understand and implement the feedback.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agentReport, humanReport, itemRecord, orderChanges, orderReportHtml, orderReportMd, pickItems, spotText } from '../public/js/review-export.js';

const items = [
  { id: 11, type: 'content', status: 'new', message: 'Change the headline to "Be here now."', author_name: 'Val V.', created_at: '2026-12-21T10:00:00Z', anchor: { page: 2, x: 0.1, y: 0.2, w: 0.5, h: 0.1, version: 'v2' }, reactions: { agree: 2, disagree: 0, mine: 1, people: [{ name: 'Cy S.', value: 1 }, { name: 'Ada O.', value: 1 }] } },
  { id: 12, type: 'design', status: 'done', message: 'Logo too small', author_name: 'Cy S.', created_at: '2026-12-21T11:00:00Z', anchor: { page: 1, x: 0.8, y: 0.9, version: 'v2' }, reactions: { agree: 0, disagree: 1, mine: -1, people: [{ name: 'Ada O.', value: -1 }] } },
  { id: 13, type: 'question', status: 'in_progress', message: 'Is <this> & that right?', author_name: 'Dee N.', created_at: '2026-12-22T09:00:00Z', anchor: null, reactions: {} },
];
const numbers = new Map([[11, 2], [12, 1], [13, 3]]);
const threads = new Map([[11, { comments: [{ author_name: 'Ada O.', created_at: '2026-12-21T12:00:00Z', body: 'Only on slide 2, please.' }, { author_name: 'Val V.', created_at: '2026-12-21T13:00:00Z', kind: 'question', body: 'Keep the full stop?' }] }]]);
const ctx = (over = {}) => ({ asset: { id: 'deckedureview', title: 'Pitch deck', type: 'deck' }, url: 'https://assets.overyondrdev.com/a/deckedureview/x', version: { id: 'v2', version: 2, note: 'tk2' }, items, threads, numbers, pages: [{ label: 'Slide 1' }, { label: 'Slide 2', image: 'data:image/jpeg;base64,AAAA' }], scope: 'all', status: 'all', now: '2026-12-22T15:00:00Z', ...over });

test('pickItems: all, only what I agreed with, open only, and the version rule', () => {
  assert.deepEqual(pickItems(items).map((i) => i.id), [11, 12, 13]);
  assert.deepEqual(pickItems(items, { scope: 'agreed' }).map((i) => i.id), [11], 'my Agree vote, not my Disagree');
  assert.deepEqual(pickItems(items, { status: 'open' }).map((i) => i.id), [11, 13], 'Resolved left out');
  assert.deepEqual(pickItems(items, { keep: (it) => !!it.anchor }).map((i) => i.id), [11, 12]);
});

test('spotText: points, areas, arrows and drawn marks in words', () => {
  assert.match(spotText({ x: 0.25, y: 0.5 }), /Point at 25% across, 50% down/);
  assert.match(spotText({ x: 0.1, y: 0.2, w: 0.5, h: 0.1 }), /Area from 10% across, 20% down, 50% wide and 10% tall/);
  assert.match(spotText({ x: 0.3, y: 0.3, shape: 'arrow', x2: 0.1, y2: 0.1 }), /Arrow pointing at 30% across/);
  assert.match(spotText({ x: 0.1, y: 0.1, shape: 'pen', points: [[0.1, 0.1], [0.4, 0.3]] }), /Drawn mark around 10%–40% across, 10%–30% down/);
  assert.match(spotText(null), /general comment/);
});

test('the report for people: every comment, its thread, votes, status and the slide picture with markers; safe text', () => {
  const h = humanReport(ctx());
  assert.match(h, /^<!doctype html>/);
  for (const s of ['Pitch deck', 'Version 2: tk2', 'Change the headline to &quot;Be here now.&quot;', 'Only on slide 2, please.', 'Keep the full stop?', '2 agree (Cy S., Ada O.)', 'Resolved', 'In progress', 'Slide 2', 'General comments (no exact spot)', 'data:image/jpeg;base64,AAAA', 'id="m11"', '#m11{left:10%;top:20%}', '#b11{left:10%;top:20%;width:50%;height:10%}']) assert.ok(h.includes(s), s);
  assert.ok(h.includes('Is &lt;this&gt; &amp; that right?'), 'comment text is escaped');
  assert.ok(!h.includes('<this>'));
  assert.ok(!/ style="/.test(h), 'no inline style attributes');
  assert.ok(h.indexOf('Slide 1') < h.indexOf('Slide 2'), 'in slide order');
});

test('the report for an agent: instructions, every change with its exact spot and thread, then JSON', () => {
  const md = agentReport(ctx({ scope: 'agreed' }));
  assert.match(md, /^# Feedback to implement: Pitch deck/);
  assert.match(md, /Only the feedback you agreed with/);
  assert.match(md, /## How to use this/);
  assert.match(md, /#### #2 · Wording · Open/);
  assert.match(md, /#### #1 · Design · Resolved \(context only\)/);
  assert.match(md, /Where: Area from 10% across, 20% down, 50% wide and 10% tall/);
  assert.match(md, /> Change the headline to "Be here now."/);
  assert.match(md, /Val V\. \(2026-12-21, question\): Keep the full stop\?/);
  const json = JSON.parse(md.slice(md.indexOf('```json') + 7, md.lastIndexOf('```')));
  assert.equal(json.comments.length, 3);
  assert.equal(json.asset.id, 'deckedureview');
  assert.equal(json.scope.feedback, 'agreed');
  const r = json.comments.find((c) => c.number === 2);
  assert.equal(r.slide, 2);
  assert.deepEqual(r.spot, { x: 0.1, y: 0.2, w: 0.5, h: 0.1, shape: 'area' });
  assert.equal(r.votes.i_agreed, true);
  assert.equal(r.replies.length, 2);
  assert.equal(json.comments[json.comments.length - 1].slide, null, 'general comments last');
});

test('itemRecord: page items for flyers, slides for decks', () => {
  assert.equal(itemRecord(items[0], { numbers, unit: 'Page' }).page, 2);
  assert.equal(itemRecord(items[0], { numbers, unit: 'Slide' }).slide, 2);
});

test('a deck\'s slide order: only the net changes (place in the upload → place now), in both reports and on their own', async () => {
  const slideOrder = { changed: true, order: [1, 3, 2], log: [{ at: '2026-12-23T09:00:00Z', by: 'Zed Interim', action: 'move', slide: 2, from: 2, to: 3 }, { at: '2026-12-23T10:00:00Z', by: 'Bea Brand-admin', action: 'move', slide: 3, from: 3, to: 2 }] };
  assert.deepEqual(orderChanges([1, 3, 2]), [{ slide: 3, from: 3, to: 2 }, { slide: 2, from: 2, to: 3 }]);
  assert.deepEqual(orderChanges([1, 2, 3]), []);
  const c = ctx({ slideOrder, pages: [{ label: 'Slide 1' }, { label: 'Slide 2' }, { label: 'Slide 3' }] });
  const h = humanReport(c);
  assert.ok(h.includes('id="slide-order"') && h.includes('<td>Slide 3</td><td>3</td><td>2</td>') && h.includes('last change by Bea Brand-admin'));
  assert.ok(!h.includes('Zed Interim'), 'the interim steps are not listed');
  const md = agentReport(c);
  assert.match(md, /## Slide order[\s\S]*- Slide 3: position 3 in the upload, now position 2\n- Slide 2: position 2 in the upload, now position 3/);
  assert.match(md, /The full order, first to last \(original slide numbers\): 1, 3, 2\./);
  const json = JSON.parse(md.slice(md.indexOf('```json') + 7, md.lastIndexOf('```')));
  assert.deepEqual(json.slide_order, { order: [1, 3, 2], moved: [{ slide: 3, upload_position: 3, new_position: 2 }, { slide: 2, upload_position: 2, new_position: 3 }] });
  // Changed and put back: nothing to report.
  assert.ok(!agentReport(ctx({ slideOrder: { changed: false, order: [1, 2, 3], log: slideOrder.log } })).includes('## Slide order'));
  // On their own.
  const oh = orderReportHtml(c);
  assert.ok(oh.startsWith('<!doctype html>') && oh.includes('<td>Slide 2</td><td>2</td><td>3</td>') && !oh.includes('Change the headline'));
  const om = orderReportMd(c);
  assert.match(om, /^# Slide order changes: Pitch deck/);
  assert.match(om, /- Slide 3: position 3 in the upload, now position 2/);
  assert.equal(JSON.parse(om.slice(om.indexOf('```json') + 7, om.lastIndexOf('```'))).slide_order.order.join(','), '1,3,2');
});

test('the general conversation goes into both reports as context', () => {
  const conversation = [{ author_name: 'Bea Brand-admin', created_at: '2026-12-23T10:00:00Z', body: 'Overall this feels long.\nCan we trim?' }];
  const h = humanReport(ctx({ conversation }));
  assert.ok(h.includes('id="conversation"') && h.includes('Overall this feels long.'));
  const md = agentReport(ctx({ conversation }));
  assert.match(md, /## General conversation \(context\)[\s\S]*- Bea Brand-admin \(2026-12-23\): Overall this feels long\. Can we trim\?/);
  assert.equal(JSON.parse(md.slice(md.indexOf('```json') + 7, md.lastIndexOf('```'))).conversation[0].author, 'Bea Brand-admin');
  assert.ok(!agentReport(ctx()).includes('General conversation'));
});
