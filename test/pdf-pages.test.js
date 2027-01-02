// PDF pages made in the browser at upload (owner, 1 Jan 2027: "This needs to be automatic when uploading going
// forward"): the page images endpoint, pdf.js served signed in only, and speaker notes read from a PowerPoint file.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import worker from '../src/index.js';
import { ADMIN, call, CONTRIB, makeEnv, OWNER, STAFF, upload } from './helpers.js';
import { notesText, pptxNotes, readZip, relsOf } from '../public/js/pptx-notes.js';

async function deck(env) {
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: ADMIN, role: 'admin' } });
  await call(env, worker, '/api/people', { method: 'POST', as: OWNER, body: { email: CONTRIB, role: 'contributor' } });
  const original = await upload(env, worker, ADMIN, new TextEncoder().encode('%PDF-1.7 fake'), { name: 'deck.pdf', type: 'application/pdf' });
  const id = (await call(env, worker, '/api/assets', { method: 'POST', as: ADMIN, body: { type: 'deck', title: 'Pitch deck', original } })).data.id;
  const d = (await call(env, worker, `/api/assets/${id}`, { as: ADMIN })).data;
  return { id, vid: d.version.id };
}
const pageUpload = (env, as, n) => upload(env, worker, as, new Uint8Array(50).fill(n), { name: `page-${n}.webp`, type: 'image/webp', role: 'file' });

test('a PDF version gets its page images (with speaker notes) once; the review shows them as slides', async () => {
  const env = await makeEnv();
  const { id, vid } = await deck(env);
  const pages = [];
  for (let n = 1; n <= 3; n++) pages.push({ upload: await pageUpload(env, ADMIN, n), width: 1920, height: 1080, ...(n === 2 ? { notes: 'Pause here for questions.' } : {}) });
  const r = await call(env, worker, `/api/assets/${id}/versions/${vid}/pages`, { method: 'POST', as: ADMIN, body: { pages } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const rows = env.DB.sqlite.prepare("SELECT label, meta FROM asset_files WHERE asset_id = ? AND kind = 'page' ORDER BY sort").all(id);
  assert.deepEqual(rows.map((x) => x.label), ['Slide 1', 'Slide 2', 'Slide 3']);
  assert.equal(JSON.parse(rows[1].meta).notes, 'Pause here for questions.');
  assert.equal(JSON.parse(rows[0].meta).version, vid);
  const d = (await call(env, worker, `/api/assets/${id}`, { as: ADMIN })).data;
  assert.equal(d.pages.length, 3);
  assert.ok(env.DB.sqlite.prepare("SELECT 1 FROM audit WHERE action = 'asset.pages' AND target = ?").get(id));
  // Once per version.
  const again = await call(env, worker, `/api/assets/${id}/versions/${vid}/pages`, { method: 'POST', as: ADMIN, body: { pages: [{ upload: await pageUpload(env, ADMIN, 9), width: 10, height: 10 }] } });
  assert.equal(again.status, 409);
});

test('pages: only who may change the asset’s files; only images; only PDFs; sizes required', async () => {
  const env = await makeEnv();
  const { id, vid } = await deck(env);
  const p = async (as, n = 1, extra = {}) => ({ upload: await pageUpload(env, as, n), width: 1920, height: 1080, ...extra });
  assert.notEqual((await call(env, worker, `/api/assets/${id}/versions/${vid}/pages`, { method: 'POST', as: STAFF, body: { pages: [await p(ADMIN)] } })).status, 200, 'a viewer can’t');
  assert.equal((await call(env, worker, `/api/assets/${id}/versions/${vid}/pages`, { method: 'POST', as: ADMIN, body: { pages: [await p(ADMIN, 1, { width: 0 })] } })).status, 400);
  const notImage = await upload(env, worker, ADMIN, new Uint8Array(10), { name: 'x.pdf', type: 'application/pdf', role: 'file' });
  assert.equal((await call(env, worker, `/api/assets/${id}/versions/${vid}/pages`, { method: 'POST', as: ADMIN, body: { pages: [{ upload: notImage, width: 10, height: 10 }] } })).status, 400);
  assert.equal((await call(env, worker, `/api/assets/${id}/versions/${vid}/pages`, { method: 'POST', as: ADMIN, body: { pages: [] } })).status, 400);
  // A photo version has no pages.
  const photo = await upload(env, worker, ADMIN, new Uint8Array(100).fill(3), { name: 'p.jpg', type: 'image/jpeg' });
  const pid = (await call(env, worker, '/api/assets', { method: 'POST', as: ADMIN, body: { type: 'photo', title: 'Photo', original: photo } })).data.id;
  const pv = (await call(env, worker, `/api/assets/${pid}`, { as: ADMIN })).data.version.id;
  assert.equal((await call(env, worker, `/api/assets/${pid}/versions/${pv}/pages`, { method: 'POST', as: ADMIN, body: { pages: [await p(ADMIN, 2)] } })).status, 400);
});

test('pdf.js is served from the private bucket to signed-in people only, pinned version and known files only', async () => {
  const env = await makeEnv();
  await env.FILES.put('vendor/pdfjs/6.5.438/build/pdf.min.mjs', 'export const version = "6.5.438";');
  const ok = await call(env, worker, '/vendor/pdfjs/6.5.438/build/pdf.min.mjs', { as: STAFF });
  assert.equal(ok.status, 200);
  const out = await worker.fetch(new Request('https://assets.overyondrdev.com/vendor/pdfjs/6.5.438/build/pdf.min.mjs'), env, { waitUntil() {} });
  assert.equal(out.status, 302, 'signed out: the sign-in page');
  assert.equal((await call(env, worker, '/vendor/pdfjs/6.0.0/build/pdf.min.mjs', { as: STAFF })).status, 404, 'another version');
  assert.equal((await call(env, worker, '/vendor/pdfjs/6.5.438/build/secret.txt', { as: STAFF })).status, 404, 'unknown type');
  assert.equal((await call(env, worker, '/vendor/pdfjs/6.5.438/../u/x', { as: STAFF })).status, 404);
});

// ---- A minimal .pptx, written here (stored and deflated entries, as Office writes them).
function zip(entries) {
  const locals = []; const central = []; let off = 0;
  for (const [name, text, deflate] of entries) {
    const raw = Buffer.from(text); const data = deflate ? deflateRawSync(raw) : raw; const nm = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(deflate ? 8 : 0, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nm, data); central.push(ch, nm); off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}
const notesXml = (lines) => `<p:notes><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr></p:sp><p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:txBody>${lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp><p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>7</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>`;
const rels = (list) => `<Relationships>${list.map(([id, t, target]) => `<Relationship Id="${id}" Type="http://schemas/${t}" Target="${target}"/>`).join('')}</Relationships>`;

test('speaker notes from a PowerPoint: presentation order, hidden slides left out (as in the PDF), body text only', async () => {
  const file = zip([
    ['ppt/presentation.xml', '<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/><p:sldId id="258" r:id="rId4"/><p:sldId id="259" r:id="rId5"/></p:sldIdLst></p:presentation>', true],
    ['ppt/_rels/presentation.xml.rels', rels([['rId2', 'slide', 'slides/slide1.xml'], ['rId3', 'slide', 'slides/slide2.xml'], ['rId4', 'slide', 'slides/slide3.xml'], ['rId5', 'slide', 'slides/slide4.xml']]), false],
    ['ppt/slides/slide2.xml', '<p:sld><p:cSld/></p:sld>', true],
    ['ppt/slides/_rels/slide2.xml.rels', rels([['rId1', 'notesSlide', '../notesSlides/notesSlide9.xml']]), true],
    ['ppt/notesSlides/notesSlide9.xml', notesXml(['Open with the story &amp; the bell.', 'Then the numbers.']), true],
    ['ppt/slides/slide1.xml', '<p:sld show="0"><p:cSld/></p:sld>', false],
    ['ppt/slides/_rels/slide1.xml.rels', rels([['rId1', 'notesSlide', '../notesSlides/notesSlide1.xml']]), false],
    ['ppt/notesSlides/notesSlide1.xml', notesXml(['Hidden slide notes']), false],
    ['ppt/slides/slide3.xml', '<p:sld><p:cSld/></p:sld>', false],
    ['ppt/slides/slide4.xml', '<p:sld><p:cSld/></p:sld>', true],
    ['ppt/slides/_rels/slide4.xml.rels', rels([['rId1', 'notesSlide', '../notesSlides/notesSlide4.xml']]), false],
    ['ppt/notesSlides/notesSlide4.xml', notesXml(['Close: ask for the pilot.']), true],
  ]);
  assert.equal(readZip(file).size, 12);
  const r = await pptxNotes(file);
  assert.equal(r.slides, 3, 'the hidden slide is not counted');
  assert.deepEqual(r.notes, { 1: 'Open with the story & the bell.\nThen the numbers.', 3: 'Close: ask for the pilot.' });
  assert.deepEqual(relsOf(rels([['a', 'notesSlide', '../notesSlides/x.xml']]), 'ppt/slides').a.path, 'ppt/notesSlides/x.xml');
  assert.equal(notesText(notesXml([])), '');
  await assert.rejects(pptxNotes(new Uint8Array(40)), /PowerPoint/);
});
