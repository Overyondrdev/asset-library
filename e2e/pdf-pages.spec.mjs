// Uploading a PDF builds its pages in the browser (pdf.js from /vendor/pdfjs, signed in only), and a PowerPoint picked
// with it gives the speaker notes (owner, 1 Jan 2027: "This needs to be automatic when uploading going forward").
import { deflateRawSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { P, pageAs, req } from './helpers.mjs';

const DECK = 'smpdeckent'; // Sample deck: Venue partners (fictional)

/** A real PDF: 16:9 pages with a line of Helvetica text each (a standard font: pdf.js loads it from /vendor). */
function pdfOf(lines) {
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pagesId = objs.length + 1 + lines.length * 2 + 0; // filled in below
  const kids = [];
  for (const text of lines) {
    const stream = `0.11 0.19 0.04 rg 0 0 960 540 re f 0.85 1 0.42 rg BT /F1 64 Tf 60 300 Td (${text}) Tj ET`;
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 960 540] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  const pages = add(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`);
  if (pages !== pagesId) throw new Error('pdf object numbering');
  const catalog = add(`<< /Type /Catalog /Pages ${pages} 0 R >>`);
  let out = '%PDF-1.7\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A minimal .pptx with speaker notes on some slides. */
function pptxOf(notes) {
  const entries = [];
  const ids = notes.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('');
  entries.push(['ppt/presentation.xml', `<p:presentation><p:sldIdLst>${ids}</p:sldIdLst></p:presentation>`]);
  entries.push(['ppt/_rels/presentation.xml.rels', `<Relationships>${notes.map((_, i) => `<Relationship Id="rId${i + 2}" Type="http://s/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}</Relationships>`]);
  notes.forEach((n, i) => {
    entries.push([`ppt/slides/slide${i + 1}.xml`, '<p:sld><p:cSld/></p:sld>']);
    if (!n) return;
    entries.push([`ppt/slides/_rels/slide${i + 1}.xml.rels`, `<Relationships><Relationship Id="rId1" Type="http://s/notesSlide" Target="../notesSlides/notesSlide${i + 1}.xml"/></Relationships>`]);
    entries.push([`ppt/notesSlides/notesSlide${i + 1}.xml`, `<p:notes><p:sp><p:nvPr><p:ph type="body" idx="1"/></p:nvPr><a:p><a:r><a:t>${n}</a:t></a:r></a:p></p:sp></p:notes>`]);
  });
  const locals = []; const central = []; let off = 0;
  for (const [name, text] of entries) {
    const raw = Buffer.from(text); const data = deflateRawSync(raw); const nm = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nm, data); central.push(ch, nm); off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('a new PDF version of a deck gets its slides and, from the PowerPoint picked with it, its speaker notes', async ({ browser }) => {
  test.setTimeout(180_000);
  const admin = await pageAs(browser, P.admin);
  const errors = [];
  admin.on('pageerror', (e) => errors.push(e.message));
  // pdf.js is there for signed-in people (and the sign-in gate covers it: src/vendor.js, test/pdf-pages.test.js).
  expect((await req(admin).get('/vendor/pdfjs/6.5.438/build/pdf.min.mjs')).status()).toBe(200);
  // From the asset page's Manage panel (owner, 1 Jan 2027); Manage asset's "Upload a new version" runs the same code.
  await admin.goto(`/a/${DECK}`);
  await admin.locator('#main').getByRole('button', { name: 'Manage', exact: true }).click();
  await admin.locator('input[data-mp-version]').setInputFiles([
    { name: 'venue-partners-v2.pdf', mimeType: 'application/pdf', buffer: pdfOf(['Venue partners', 'How it works', 'Results']) },
    { name: 'venue-partners-v2.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: pptxOf(['Welcome the venue team.', '', 'Close with the pilot offer.']) },
  ]);
  await expect(admin.getByText('New version uploaded with 3 slides and speaker notes on 2.')).toBeVisible({ timeout: 120_000 });
  const d = await (await req(admin).get(`/api/assets/${DECK}`)).json();
  expect(d.pages.length).toBe(3); // the current version's pages
  await admin.goto(`/a/${DECK}`);
  await expect(admin.getByRole('heading', { name: 'Speaker notes' })).toBeVisible();
  await expect(admin.locator('[data-sl-notes]')).toContainText('Welcome the venue team.');
  expect(errors).toEqual([]);
  await admin.context().close();
});
