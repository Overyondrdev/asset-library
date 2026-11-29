import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeParams, outputSize, transformInput } from '../src/render.js';

const q = (s) => new URLSearchParams(s);
const asset = { focal_x: 0.3, focal_y: 0.7 };

test('normalizeParams: defaults, bounds and focal point', () => {
  assert.deepEqual(normalizeParams(q('w=1080&h=1080&fmt=jpg'), asset), { w: 1080, h: 1080, fit: 'cover', fmt: 'jpeg', q: 85, bg: null, fx: 0.3, fy: 0.7 });
  assert.deepEqual(normalizeParams(q('w=600&fmt=png'), asset), { w: 600, h: null, fit: 'contain', fmt: 'png', q: null, bg: null });
  assert.equal(normalizeParams(q('w=500&h=500&fit=pad&fmt=jpeg'), asset).bg, '#ffffff');
  assert.equal(normalizeParams(q('w=500&h=500&fit=pad&fmt=png&bg=transparent'), asset).bg, 'transparent');
  assert.throws(() => normalizeParams(q('w=8001'), asset), /Width/);
  assert.throws(() => normalizeParams(q('w=10&fmt=bmp'), asset), /Format/);
  assert.throws(() => normalizeParams(q('w=10&h=10&fit=squeeze'), asset), /Fit/);
  assert.throws(() => normalizeParams(q('w=10&bg=red'), asset), /Background/);
  assert.throws(() => normalizeParams(q('w=10&h=10&fx=2'), asset), /Focal/);
});

test('outputSize: contain, cover, pad and one side', () => {
  assert.deepEqual(outputSize(4000, 3000, { w: 1000, h: 1000, fit: 'contain' }), { width: 1000, height: 750 });
  assert.deepEqual(outputSize(4000, 3000, { w: 1000, h: 1000, fit: 'cover' }), { width: 1000, height: 1000 });
  assert.deepEqual(outputSize(4000, 3000, { w: 1000, h: 500, fit: 'pad' }), { width: 1000, height: 500 });
  assert.deepEqual(outputSize(4000, 3000, { w: null, h: 300, fit: 'contain' }), { width: 400, height: 300 });
  assert.deepEqual(outputSize(400, 300, { w: 1000, h: 1000, fit: 'scale-down' }), { width: 400, height: 300 });
});

test('transformInput: masters first; big or unreadable originals are refused with a reason', () => {
  assert.equal(transformInput({ master_key: 'm', master_type: 'image/jpeg', original_type: 'image/tiff', original_size: 6e7 }).key, 'm');
  assert.match(transformInput({ original_type: 'image/tiff', original_size: 6e7 }).problem, /20 MB/);
  assert.match(transformInput({ original_type: 'application/pdf', original_size: 10 }).problem, /original/);
  assert.equal(transformInput({ original_key: 'o', original_type: 'image/jpeg', original_size: 5e6 }).key, 'o');
});
