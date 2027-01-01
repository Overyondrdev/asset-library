// Speaker notes from a PowerPoint file (.pptx), read in the browser with no library: a .pptx is a ZIP of XML files and
// browsers (and Node) unzip with DecompressionStream. Slides come in presentation order; hidden slides are left out,
// as PDF exports leave them out, so slide n here is page n of the PDF exported from the same file (js/pdfpages.js).

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** The files of a ZIP: Map name → async () => Uint8Array. Stored and deflated entries (what Office writes). */
export function readZip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (u32(b, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This isn’t a PowerPoint (.pptx) file.');
  const count = u16(b, eocd + 10);
  let p = u32(b, eocd + 16);
  const files = new Map();
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (u32(b, p) !== 0x02014b50) throw new Error('This PowerPoint file looks damaged.');
    const method = u16(b, p + 10); const size = u32(b, p + 20);
    const nameLen = u16(b, p + 28); const extra = u16(b, p + 30); const comment = u16(b, p + 32);
    const local = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    files.set(name, async () => {
      const start = local + 30 + u16(b, local + 26) + u16(b, local + 28);
      const raw = b.subarray(start, start + size);
      if (method === 0) return raw;
      if (method !== 8) throw new Error('This PowerPoint file uses a compression we can’t read.');
      const out = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
      return new Uint8Array(out);
    });
    p += 46 + nameLen + extra + comment;
  }
  return files;
}

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
/** Relationship id → target path, resolved against `dir` (e.g. "ppt/slides"). Pure. */
export function relsOf(xml, dir) {
  const out = {};
  for (const m of xml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[1]); const target = /\bTarget="([^"]+)"/.exec(m[1]); const type = /\bType="([^"]+)"/.exec(m[1]);
    if (!id || !target) continue;
    const parts = `${dir}/${target[1]}`.split('/'); const path = [];
    for (const s of parts) { if (s === '..') path.pop(); else if (s && s !== '.') path.push(s); }
    out[id[1]] = { path: target[1].startsWith('/') ? target[1].slice(1) : path.join('/'), type: type ? type[1] : '' };
  }
  return out;
}
/** The text of a notes slide's body placeholder (not the slide image or the page number), one line per paragraph. Pure. */
export function notesText(xml) {
  const lines = [];
  for (const sp of xml.split(/<p:sp>|<p:sp\s/).slice(1)) {
    if (!/<p:ph\b[^>]*type="body"/.test(sp)) continue;
    for (const para of sp.split(/<a:p>|<a:p\s/).slice(1)) {
      const text = [...para.matchAll(/<a:t>([\s\S]*?)<\/a:t>|<a:t\s[^>]*>([\s\S]*?)<\/a:t>/g)].map((m) => unescape(m[1] ?? m[2] ?? '')).join('');
      lines.push(text);
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Speaker notes by visible slide number: { notes: { 1: '…' }, slides: n }. Slides without notes are left out.
 */
export async function pptxNotes(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());
  const zip = readZip(bytes);
  const text = async (name) => (zip.has(name) ? new TextDecoder().decode(await zip.get(name)()) : null);
  const pres = await text('ppt/presentation.xml');
  const presRels = await text('ppt/_rels/presentation.xml.rels');
  if (!pres || !presRels) throw new Error('This isn’t a PowerPoint (.pptx) file.');
  const rels = relsOf(presRels, 'ppt');
  const order = [...pres.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => rels[m[1]] && rels[m[1]].path).filter(Boolean);
  const notes = {};
  let n = 0;
  for (const slide of order) {
    const xml = await text(slide);
    if (!xml || /<p:sld\b[^>]*\bshow="0"/.test(xml)) continue; // hidden: not in the PDF
    n++;
    const dir = slide.slice(0, slide.lastIndexOf('/'));
    const sRels = await text(`${dir}/_rels/${slide.slice(dir.length + 1)}.rels`);
    const ns = sRels && Object.values(relsOf(sRels, dir)).find((r) => r.type.endsWith('/notesSlide'));
    const body = ns ? notesText((await text(ns.path)) || '') : '';
    if (body) notes[n] = body.slice(0, 5000);
  }
  return { notes, slides: n };
}
