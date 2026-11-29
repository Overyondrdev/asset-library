// A small baseline TIFF decoder and EXIF reader for the bulk importer (no dependencies).
// Why: browsers other than Safari can't open TIFF, and Cloudflare Images only accepts inputs up to 20 MB, so studio
// TIFFs (often 30-60 MB) get a JPEG web master made here, in the browser. The original TIFF is always kept as is.
// Supports: strips and tiles; chunky and planar; 8- and 16-bit unsigned samples; RGB(A), greyscale, palette and CMYK;
// no compression, LZW, PackBits and Deflate (with horizontal predictor). Not supported (the importer then asks for a
// JPEG web version or uses Cloudflare): JPEG-in-TIFF, YCbCr, floating point, 1-bit, BigTIFF.
// Works in browsers and in Node 18+ (DecompressionStream, Blob and Response are global there too), so it is tested.

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

export class TiffError extends Error {}

export function isTiff(u8) {
  return u8.length > 8 && ((u8[0] === 0x49 && u8[1] === 0x49 && u8[2] === 42 && u8[3] === 0) || (u8[0] === 0x4d && u8[1] === 0x4d && u8[2] === 0 && u8[3] === 42));
}

/** Read one IFD at `off` (relative to `base`). Returns { tags: Map<number, number[]|string>, next }. */
function readIfd(dv, le, base, off) {
  const n = dv.getUint16(base + off, le);
  const tags = new Map();
  for (let i = 0; i < n; i++) {
    const e = base + off + 2 + i * 12;
    const tag = dv.getUint16(e, le); const type = dv.getUint16(e + 2, le); const count = dv.getUint32(e + 4, le);
    const size = (TYPE_SIZE[type] || 1) * count;
    const at = size <= 4 ? e + 8 : base + dv.getUint32(e + 8, le);
    if (at + size > dv.byteLength) continue;
    if (type === 2) {
      let s = '';
      for (let k = 0; k < count; k++) { const c = dv.getUint8(at + k); if (!c) break; s += String.fromCharCode(c); }
      tags.set(tag, s.trim());
      continue;
    }
    const vals = new Array(count);
    for (let k = 0; k < count; k++) {
      const p = at + k * (TYPE_SIZE[type] || 1);
      vals[k] = type === 3 ? dv.getUint16(p, le) : type === 4 ? dv.getUint32(p, le) : type === 8 ? dv.getInt16(p, le) : type === 9 ? dv.getInt32(p, le)
        : type === 5 ? dv.getUint32(p, le) / (dv.getUint32(p + 4, le) || 1) : type === 10 ? dv.getInt32(p, le) / (dv.getInt32(p + 4, le) || 1)
          : type === 11 ? dv.getFloat32(p, le) : type === 12 ? dv.getFloat64(p, le) : dv.getUint8(p);
    }
    tags.set(tag, vals);
  }
  return { tags, next: dv.getUint32(base + off + 2 + n * 12, le) };
}

function header(u8, base = 0) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const le = dv.getUint16(base) === 0x4949;
  const magic = dv.getUint16(base + 2, le);
  if (magic === 43) throw new TiffError('BigTIFF files aren\'t supported for previews.');
  if (magic !== 42) throw new TiffError('Not a TIFF file.');
  return { dv, le, first: dv.getUint32(base + 4, le) };
}

// ---------- decompression ----------
function lzw(input, outLen) {
  const out = new Uint8Array(outLen);
  const prefix = new Int32Array(4096); const suffix = new Uint8Array(4096); const first = new Uint8Array(4096); const length = new Int32Array(4096);
  for (let i = 0; i < 256; i++) { prefix[i] = -1; suffix[i] = i; first[i] = i; length[i] = 1; }
  let next = 258; let width = 9; let old = -1; let op = 0;
  let bitPos = 0; const totalBits = input.length * 8;
  const read = () => {
    if (bitPos + width > totalBits) return 257;
    let v = 0;
    for (let i = 0; i < width; i++) { const b = bitPos + i; v = (v << 1) | ((input[b >> 3] >> (7 - (b & 7))) & 1); }
    bitPos += width;
    return v;
  };
  const write = (code) => {
    const len = length[code];
    let p = op + len - 1;
    for (let c = code; c !== -1; c = prefix[c], p--) if (p < outLen) out[p] = suffix[c];
    op += len;
  };
  const add = (pre, byte) => {
    if (next >= 4096) return;
    prefix[next] = pre; suffix[next] = byte; first[next] = first[pre]; length[next] = length[pre] + 1; next++;
    if (next === 511) width = 10; else if (next === 1023) width = 11; else if (next === 2047) width = 12;
  };
  while (op < outLen) {
    const code = read();
    if (code === 257) break;
    if (code === 256) { next = 258; width = 9; old = -1; continue; }
    if (old === -1) { if (code > 255) throw new TiffError('Damaged LZW data.'); write(code); old = code; continue; }
    if (code < next) { write(code); add(old, first[code]); } else if (code === next) { add(old, first[old]); write(code); } else throw new TiffError('Damaged LZW data.');
    old = code;
  }
  return out;
}
function packbits(input, outLen) {
  const out = new Uint8Array(outLen);
  let ip = 0; let op = 0;
  while (ip < input.length && op < outLen) {
    const n = (input[ip++] << 24) >> 24;
    if (n >= 0) { for (let i = 0; i <= n && op < outLen; i++) out[op++] = input[ip++]; } else if (n !== -128) { const v = input[ip++]; for (let i = 0; i < 1 - n && op < outLen; i++) out[op++] = v; }
  }
  return out;
}
async function inflate(input) {
  const stream = new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Undo the horizontal-differencing predictor on one chunk (in place). */
function unpredict(buf, rowBytes, rows, spp, bytesPerSample, le) {
  for (let r = 0; r < rows; r++) {
    const o = r * rowBytes;
    if (bytesPerSample === 1) {
      for (let i = spp; i < rowBytes; i++) buf[o + i] = (buf[o + i] + buf[o + i - spp]) & 0xff;
    } else {
      const step = spp * 2;
      for (let i = step; i + 1 < rowBytes; i += 2) {
        const p = o + i; const q = p - step;
        const prev = le ? buf[q] | (buf[q + 1] << 8) : (buf[q] << 8) | buf[q + 1];
        const cur = le ? buf[p] | (buf[p + 1] << 8) : (buf[p] << 8) | buf[p + 1];
        const v = (cur + prev) & 0xffff;
        if (le) { buf[p] = v & 0xff; buf[p + 1] = v >> 8; } else { buf[p] = v >> 8; buf[p + 1] = v & 0xff; }
      }
    }
  }
}

/**
 * Decode the first image of a TIFF. Returns { width, height, data: Uint8ClampedArray (RGBA), hasAlpha }.
 * Throws TiffError with a plain message for what isn't supported.
 */
export async function decodeTiff(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  const { dv, le, first } = header(u8);
  const { tags } = readIfd(dv, le, 0, first);
  const one = (t, d) => (tags.has(t) ? tags.get(t)[0] : d);
  const width = one(256); const height = one(257);
  if (!width || !height) throw new TiffError('The TIFF has no image size.');
  if (width * height > 200e6) throw new TiffError('This TIFF is too large to preview in the browser.');
  const bps = tags.get(258) || [1];
  const bits = bps[0];
  if (!bps.every((b) => b === bits) || (bits !== 8 && bits !== 16)) throw new TiffError(`${bits}-bit TIFFs aren't supported for previews.`);
  const bs = bits / 8;
  const comp = one(259, 1); const photo = one(262, 2); const spp = one(277, 1); const planar = one(284, 1); const predictor = one(317, 1);
  if (one(339, 1) !== 1) throw new TiffError('Floating-point TIFFs aren\'t supported for previews.');
  if (![1, 5, 8, 32946, 32773].includes(comp)) throw new TiffError(comp === 7 ? 'JPEG-compressed TIFFs aren\'t supported for previews.' : `TIFF compression ${comp} isn't supported for previews.`);
  if (![0, 1, 2, 3, 5].includes(photo)) throw new TiffError('This TIFF colour model isn\'t supported for previews.');
  if (photo === 5 && spp < 4) throw new TiffError('Unusual CMYK TIFF.');
  if (predictor !== 1 && predictor !== 2) throw new TiffError('This TIFF predictor isn\'t supported for previews.');
  const extra = tags.get(338) || [];
  const tiled = tags.has(322);
  const cw = tiled ? one(322) : width;
  const ch = tiled ? one(323) : Math.min(one(278, height), height);
  const offsets = tiled ? tags.get(324) : tags.get(273);
  const counts = tiled ? tags.get(325) : tags.get(279);
  if (!offsets || !counts) throw new TiffError('The TIFF has no image data.');
  const across = Math.ceil(width / cw); const down = Math.ceil(height / ch);
  const perPlane = across * down;
  const planes = planar === 2 ? spp : 1;
  const sppChunk = planar === 2 ? 1 : spp;
  const rowBytes = cw * sppChunk * bs;
  const cmap = photo === 3 ? tags.get(320) : null;
  if (photo === 3 && (!cmap || bits !== 8)) throw new TiffError('This palette TIFF isn\'t supported for previews.');
  const hasAlpha = (photo === 2 && spp >= 4 && extra.length > 0 && extra[0] !== 0) || ((photo === 1 || photo === 0) && spp >= 2 && extra.length > 0);

  // Samples (8-bit) for the whole image, one plane per sample when planar.
  const samples = new Uint8Array(width * height * spp);
  for (let p = 0; p < planes; p++) {
    for (let i = 0; i < perPlane; i++) {
      const idx = p * perPlane + i;
      const off = offsets[idx]; const cnt = counts[idx];
      if (off == null || off + cnt > u8.length) throw new TiffError('The TIFF is damaged or incomplete.');
      const rowsHere = tiled ? ch : Math.min(ch, height - Math.floor(i / across) * ch);
      const want = rowBytes * rowsHere;
      const src = u8.subarray(off, off + cnt);
      let buf = comp === 1 ? src.slice(0, want) : comp === 5 ? lzw(src, want) : comp === 32773 ? packbits(src, want) : await inflate(src);
      if (buf.length < want) { const b = new Uint8Array(want); b.set(buf); buf = b; }
      if (predictor === 2) unpredict(buf, rowBytes, rowsHere, sppChunk, bs, le);
      const x0 = (i % across) * cw; const y0 = Math.floor(i / across) * ch;
      for (let y = 0; y < rowsHere; y++) {
        const iy = y0 + y;
        if (iy >= height) break;
        const ro = y * rowBytes;
        for (let x = 0; x < cw; x++) {
          const ix = x0 + x;
          if (ix >= width) break;
          const so = ro + x * sppChunk * bs;
          const base = (iy * width + ix) * spp;
          for (let s = 0; s < sppChunk; s++) {
            const q = so + s * bs;
            samples[base + (planar === 2 ? p : s)] = bs === 1 ? buf[q] : le ? buf[q + 1] : buf[q];
          }
        }
      }
    }
  }
  // To RGBA.
  const data = new Uint8ClampedArray(width * height * 4);
  const n = width * height;
  const N = cmap ? cmap.length / 3 : 0;
  for (let i = 0; i < n; i++) {
    const s = i * spp; const o = i * 4;
    if (photo === 2) { data[o] = samples[s]; data[o + 1] = samples[s + 1]; data[o + 2] = samples[s + 2]; data[o + 3] = hasAlpha ? samples[s + 3] : 255; }
    else if (photo === 1 || photo === 0) { const v = photo === 0 ? 255 - samples[s] : samples[s]; data[o] = v; data[o + 1] = v; data[o + 2] = v; data[o + 3] = hasAlpha ? samples[s + 1] : 255; }
    else if (photo === 5) { const k = 255 - samples[s + 3]; data[o] = ((255 - samples[s]) * k) / 255; data[o + 1] = ((255 - samples[s + 1]) * k) / 255; data[o + 2] = ((255 - samples[s + 2]) * k) / 255; data[o + 3] = 255; }
    else { const c = samples[s]; data[o] = cmap[c] >> 8; data[o + 1] = cmap[c + N] >> 8; data[o + 2] = cmap[c + 2 * N] >> 8; data[o + 3] = 255; }
  }
  return { width, height, data, hasAlpha };
}

// ---------- EXIF (JPEG APP1 or TIFF IFD0) ----------
function exifDate(s) {
  const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(s || '');
  return m && m[1] !== '0000' ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
function fromTiff(u8, base) {
  const { dv, le, first } = header(u8, base);
  const { tags } = readIfd(dv, le, base, first);
  const out = {};
  const make = tags.get(271); const model = tags.get(272);
  if (make || model) out.camera = [make, model && make && String(model).startsWith(make) ? String(model).slice(make.length).trim() : model].filter(Boolean).join(' ').trim();
  if (tags.get(274)) out.orientation = tags.get(274)[0];
  out.taken = exifDate(tags.get(306));
  if (tags.get(315)) out.artist = tags.get(315);
  if (tags.get(33432)) out.copyright = tags.get(33432);
  const exifPtr = tags.get(34665);
  if (exifPtr) {
    try {
      const { tags: ex } = readIfd(dv, le, base, exifPtr[0]);
      out.taken = exifDate(ex.get(36867)) || out.taken;
      if (ex.get(42036)) out.lens = ex.get(42036);
    } catch { /* ignore */ }
  }
  if (!out.taken) delete out.taken;
  return out;
}
/** Camera, date taken, lens, artist, copyright and orientation, where the file has them. Never throws. */
export function readExif(input) {
  try {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (isTiff(u8)) return fromTiff(u8, 0);
    if (u8[0] !== 0xff || u8[1] !== 0xd8) return {};
    let p = 2;
    while (p + 4 < u8.length) {
      if (u8[p] !== 0xff) return {};
      const marker = u8[p + 1];
      const len = (u8[p + 2] << 8) | u8[p + 3];
      if (marker === 0xe1 && u8[p + 4] === 0x45 && u8[p + 5] === 0x78 && u8[p + 6] === 0x69 && u8[p + 7] === 0x66) return fromTiff(u8, p + 10);
      if (marker === 0xda) return {};
      p += 2 + len;
    }
  } catch { /* fall through */ }
  return {};
}
