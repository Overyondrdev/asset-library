import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBooklet, spreadsOf, spreadLabel } from '../public/js/booklet.js';

test('booklet: spreads and labels (front cover, inside spreads, back cover)', () => {
  assert.deepEqual(spreadsOf(8), [[1], [2, 3], [4, 5], [6, 7], [8]]);
  assert.deepEqual(spreadsOf(4), [[1], [2, 3], [4]]);
  assert.deepEqual(spreadsOf(8).map((s) => spreadLabel(s, 8)), ['Front cover', 'Pages 2–3', 'Pages 4–5', 'Pages 6–7', 'Back cover']);
  assert.equal(isBooklet(Array(8).fill({})), true);
  assert.equal(isBooklet(Array(2).fill({})), false); // a two-page flyer keeps the page list
  assert.equal(isBooklet(Array(5).fill({})), false);
  assert.equal(isBooklet(undefined), false);
});
