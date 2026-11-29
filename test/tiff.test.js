// The browser TIFF decoder, checked against files written by libtiff (via Pillow): every compression and colour
// model the importer supports, plus EXIF from a JPEG.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeTiff, readExif } from '../public/js/tiff.js';

const fx = (n) => new Uint8Array(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const W = 37; const H = 23;
const px = (x, y) => [(x * 7) % 256, (y * 11) % 256, ((x + y) * 5) % 256];
const at = (img, x, y) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

for (const name of ['rgb-none.tif', 'rgb-lzw.tif', 'rgb-deflate.tif', 'rgb-packbits.tif', 'rgb-lzw-pred.tif']) {
  test(`decodes ${name}`, async () => {
    const img = await decodeTiff(fx(name));
    assert.equal(img.width, W); assert.equal(img.height, H); assert.equal(img.hasAlpha, false);
    for (const [x, y] of [[0, 0], [5, 3], [36, 22], [20, 11]]) assert.deepEqual(at(img, x, y), [...px(x, y), 255], `${name} ${x},${y}`);
  });
}

test('RGBA keeps transparency', async () => {
  const img = await decodeTiff(fx('rgba-lzw.tif'));
  assert.equal(img.hasAlpha, true);
  assert.deepEqual(at(img, 0, 0), [1, 2, 3, 40]);
  assert.deepEqual(at(img, 5, 3), [...px(5, 3), 255]);
});

test('greyscale (8 and 16 bit) and CMYK', async () => {
  const g = await decodeTiff(fx('grey-deflate.tif'));
  const [r] = px(5, 3);
  assert.equal(at(g, 5, 3)[0], at(g, 5, 3)[1]);
  assert.ok(Math.abs(at(g, 5, 3)[0] - Math.round(0.299 * r + 0.587 * px(5, 3)[1] + 0.114 * px(5, 3)[2])) <= 1);
  const g16 = await decodeTiff(fx('grey16.tif'));
  assert.equal(at(g16, 5, 3)[0], 8400 >> 8);
  const c = await decodeTiff(fx('cmyk-lzw.tif'));
  const v = at(c, 5, 3);
  assert.ok(Math.abs(v[0] - 35) <= 2 && Math.abs(v[1] - 33) <= 2 && Math.abs(v[2] - 40) <= 2, `cmyk ${v}`);
});

test('LZW with code-width changes and clears matches the uncompressed file', async () => {
  const a = await decodeTiff(fx('noise-lzw.tif'));
  const b = await decodeTiff(fx('noise-none.tif'));
  assert.equal(a.width, 120);
  assert.deepEqual(Buffer.from(a.data), Buffer.from(b.data));
});

test('unsupported files fail with a plain message', async () => {
  await assert.rejects(decodeTiff(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])), /Not a TIFF/);
});

test('EXIF: camera and date from a JPEG; nothing from other files', () => {
  const e = readExif(fx('exif.jpg'));
  assert.equal(e.camera, 'Nikon D850');
  assert.equal(e.taken, '2025-06-14');
  assert.deepEqual(readExif(new Uint8Array([0x89, 0x50])), {});
});
