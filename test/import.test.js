// Pure helpers of the bulk importer: real-format detection, folder → collection mapping, titles.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectionName, matchCollection, sniff, titleFrom, typeFromName } from '../public/js/import.js';

const b = (...x) => new Uint8Array([...x, ...new Array(16).fill(0)]);
const s = (str) => new TextEncoder().encode(str);

test('sniff: the real type from the bytes, even without an extension', () => {
  assert.equal(sniff(b(0xff, 0xd8, 0xff, 0xe0), 'Yondr_123-2 '), 'image/jpeg');
  assert.equal(sniff(b(0x49, 0x49, 42, 0), 'scan'), 'image/tiff');
  assert.equal(sniff(b(0x89, 0x50, 0x4e, 0x47), 'x'), 'image/png');
  assert.equal(sniff(s('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'logo'), 'image/svg+xml');
  assert.equal(sniff(s('%PDF-1.6 ...'), 'Yondr.ai'), 'application/illustrator');
  assert.equal(sniff(s('%PDF-1.6 ...'), 'guide.pdf'), 'application/pdf');
  assert.equal(sniff(s('%!PS-Adobe-3.0 EPSF'), 'logo.eps'), 'application/postscript');
  assert.equal(sniff(s('wOF2....'), 'f'), 'font/woff2');
  assert.equal(sniff(s('....ftypheic'), 'IMG_1.HEIC'), 'image/heic');
  assert.equal(typeFromName('photo.TIF'), 'image/tiff');
});

test('matchCollection: the longest matching folder wins, anywhere in the path', () => {
  const cols = [
    { id: 'edu', name: 'Curated stock — Education', folder_match: ['Education/Curated Stock'] },
    { id: 'sel', name: 'Education — selects', folder_match: ['Education/Selects from Existing Assets'] },
    { id: 'rav', name: 'Ravenscroft — approved images', folder_match: ['Ravenscroft Approved Images'] },
    { id: 'bag', name: 'Product shots — laptop bag', folder_match: ['Product Shots/Laptop Bag'] },
  ];
  assert.equal(matchCollection('Yondr Photography/Education/Curated Stock', cols).id, 'edu');
  assert.equal(matchCollection('Education/Selects from Existing Assets', cols).id, 'sel');
  assert.equal(matchCollection('Photos/ravenscroft approved images', cols).id, 'rav');
  assert.equal(matchCollection('Product Shots/Laptop Bag', cols).id, 'bag');
  assert.equal(matchCollection('Something else', cols), null);
});

test('titleFrom: tidy titles from file names', () => {
  assert.equal(titleFrom('Yondr_123-2 '), 'Yondr 123-2');
  assert.equal(titleFrom('yondr_bag_DSC_9801_studio.jpg'), 'yondr bag DSC 9801 studio');
});

test('collectionName: generic folder names keep their parent', () => {
  assert.equal(collectionName('Test Shoot/Field Day 2026/Selects'), 'Field Day 2026 — Selects');
  assert.equal(collectionName('Test Shoot/Field Day 2026'), 'Field Day 2026');
});
