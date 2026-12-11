// The brand fonts (Exposure, Milling; 205TF): served from the read-only YONDR_FONTS bucket at /fonts/*, only to a
// signed-in person, only known files, never as a download (src/yondr-fonts.js; handbook 13 "Brand type").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { YONDR_FONT_FILES } from '../src/yondr-fonts.js';
import { call, fakeR2, makeEnv } from './helpers.js';

const FONT = '/fonts/205tf-milling-triplex1mm-98ffbd27.woff2';

async function envWithFonts() {
  const fonts = fakeR2();
  for (const f of YONDR_FONT_FILES) await fonts.put(f.slice(1), new Uint8Array([119, 79, 70, 50]));
  return makeEnv({ YONDR_FONTS: fonts });
}

test('a signed-in person gets a brand font, same-origin and cached for good; never as an attachment', async () => {
  const env = await envWithFonts();
  const { res, status } = await call(env, worker, FONT);
  assert.equal(status, 200);
  assert.equal(res.headers.get('content-type'), 'font/woff2');
  assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(res.headers.get('access-control-allow-origin'), null);
  assert.match(res.headers.get('cache-control'), /^private, max-age=31536000, immutable$/);
  assert.equal(res.headers.get('content-disposition'), null);
});

test('signed out: the sign-in redirect, never the font', async () => {
  const env = await envWithFonts();
  const { res, status } = await call(env, worker, FONT, { as: null });
  assert.equal(status, 302);
  assert.match(res.headers.get('location'), /^https:\/\/auth\.overyondrdev\.com\/login/);
});

test('unknown files, other methods and a missing bucket answer 404', async () => {
  const env = await envWithFonts();
  assert.equal((await call(env, worker, '/fonts/205tf-milling-other.woff2')).status, 404);
  assert.equal((await call(env, worker, '/fonts/')).status, 404);
  assert.equal((await call(env, worker, FONT, { method: 'POST' })).status, 405);
  assert.equal((await call(await makeEnv(), worker, FONT)).status, 404);
});

test('the page loads the shared type stylesheet, and every font it names is one the Worker serves', async () => {
  const env = await envWithFonts();
  const page = new TextDecoder().decode((await call(env, worker, '/')).bytes);
  assert.match(page, /<link rel="stylesheet" href="\/yondr-type\.css\?v=[0-9a-f]{16}"/);
  const css = await call(env, worker, '/yondr-type.css');
  assert.equal(css.status, 200);
  const urls = [...new TextDecoder().decode(css.bytes).matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 10);
  for (const u of urls) assert.ok(YONDR_FONT_FILES.includes(u), u);
  // Fonts are same-origin, so the CSP's font-src 'self' covers them.
  assert.match(css.res.headers.get('content-type'), /text\/css/);
  assert.match(readFileSync(new URL('../src/index.js', import.meta.url), 'utf8'), /font-src 'self'/);
});
