// The review surface for EVERY asset type (owner, 8 Dec 2026: "the tool bar for commenting needs to be floating and
// available for all assets all of the time"). Assets with page images or a preview (flyers, decks, documents, photos,
// logos, a video's poster frame, social posts) are reviewed on those (src/assets.js reviewVersions). Assets without one
// get a specimen drawn in the browser, so people still comment on a spot:
//   fonts    the typeface's specimen (name, "Aa", the sample line in every weight, the characters), in the font itself;
//   colours  the swatches with their names and codes;
//   others   a card with the asset's title and type (e.g. a video with no poster frame yet).
// Drawn on a <canvas> and shown as a blob: image (CSP: img-src blob:). Comments on it anchor to the current version, as
// on any other asset. README "Asset review".

const W = 1600;
const FOREST = '#1C300B'; const LICHEN = '#DAFF6B'; const PAPER = '#FAFBF7'; const MOSS = '#4F6B35'; const INK = '#1E1E1E';
const GLYPHS = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz', '0123456789 &@#%?!.,:;’“”()-–—/€$£'];

/** Which surface an asset needs: 'pages' (it has its own images) or a drawn one. Pure. */
export function surfaceKind(asset, d) {
  if (d && d.review && d.review.versions && d.review.versions.length) return 'pages';
  if (asset.type === 'font') return 'font';
  if (asset.type === 'colour' || (asset.colors || []).length) return 'colour';
  return 'card';
}

const toUrl = (canvas) => new Promise((resolve) => canvas.toBlob((b) => resolve(b ? URL.createObjectURL(b) : canvas.toDataURL('image/png')), 'image/png'));

function canvasOf(h) {
  const c = document.createElement('canvas');
  c.width = W; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = PAPER; g.fillRect(0, 0, W, h);
  return { c, g };
}

async function fontSpecimen(asset, d, family) {
  const weights = [...new Set((d.files || []).filter((f) => f.kind === 'font' && f.meta && f.meta.weight).map((f) => f.meta.weight))].sort((a, b) => a - b);
  const ws = weights.length ? weights : [400, 700];
  const fam = `"${family}", "${(asset.meta && asset.meta.css_family) || asset.title}", Georgia, serif`;
  try { await Promise.all(ws.map((w) => document.fonts.load(`${w} 72px ${fam}`))); } catch { /* fall back to the stack */ }
  const h = 300 + ws.length * 120 + 300;
  const { c, g } = canvasOf(h);
  g.fillStyle = FOREST; g.fillRect(0, 0, W, 260);
  g.fillStyle = LICHEN; g.font = `400 180px ${fam}`; g.textBaseline = 'alphabetic'; g.fillText('Aa', 80, 210);
  g.fillStyle = '#F4F9D1'; g.font = `600 64px ${fam}`; g.fillText(asset.title, 420, 150);
  g.font = '400 28px Arial, sans-serif'; g.fillText('Typeface specimen · click anywhere to comment on a spot', 424, 205);
  let y = 360;
  for (const w of ws) {
    g.fillStyle = MOSS; g.font = '600 22px Arial, sans-serif'; g.fillText(`${w}`, 80, y - 58);
    g.fillStyle = INK; g.font = `${w} 72px ${fam}`; g.fillText('Be Here Now', 80, y + 10);
    y += 120;
  }
  y += 30;
  g.fillStyle = INK;
  for (const line of GLYPHS) { g.font = `400 40px ${fam}`; g.fillText(line, 80, y); y += 70; }
  return { url: await toUrl(c), width: W, height: h, label: 'Specimen' };
}

async function colourSheet(asset) {
  const cols = (asset.colors || []).length ? asset.colors : [{ name: asset.title, hex: '#FFFFFF' }];
  const per = Math.min(4, cols.length);
  const rows = Math.ceil(cols.length / per);
  const cw = (W - 80 * 2 - (per - 1) * 40) / per;
  const h = 200 + rows * 560;
  const { c, g } = canvasOf(h);
  g.fillStyle = FOREST; g.font = '600 56px Georgia, serif'; g.fillText(asset.title, 80, 120);
  cols.forEach((col, i) => {
    const x = 80 + (i % per) * (cw + 40); const y = 180 + Math.floor(i / per) * 560;
    g.fillStyle = col.hex || '#FFFFFF'; g.fillRect(x, y, cw, 360);
    g.strokeStyle = '#D3D6C8'; g.lineWidth = 2; g.strokeRect(x, y, cw, 360);
    g.fillStyle = INK; g.font = '700 32px Arial, sans-serif'; g.fillText(col.name || '', x, y + 410);
    g.fillStyle = MOSS; g.font = '400 26px Arial, sans-serif';
    [col.hex && `HEX ${col.hex}`, col.rgb && `RGB ${col.rgb}`, col.cmyk && `CMYK ${col.cmyk}`].filter(Boolean).forEach((t, k) => g.fillText(t, x, y + 450 + k * 34));
  });
  return { url: await toUrl(c), width: W, height: h, label: 'Colours' };
}

async function card(asset, typeLabel) {
  const h = 900;
  const { c, g } = canvasOf(h);
  g.fillStyle = '#EEF1E8'; g.fillRect(60, 60, W - 120, h - 120);
  g.fillStyle = MOSS; g.font = '700 30px Arial, sans-serif'; g.fillText(String(typeLabel || asset.type).toUpperCase(), 120, 180);
  g.fillStyle = FOREST; g.font = '600 76px Georgia, serif'; g.fillText(asset.title.slice(0, 40), 120, 290);
  g.fillStyle = INK; g.font = '400 32px Arial, sans-serif';
  g.fillText('No preview image yet. Comment on the asset here:', 120, 400);
  g.fillText('click anywhere on this card, or leave a general comment.', 120, 450);
  return { url: await toUrl(c), width: W, height: h, label: typeLabel || 'Asset' };
}

/**
 * The versions the review viewer shows: the asset's own (pages or preview), or one drawn surface on the current version.
 * opts: { family } (fonts: the FontFace family the page loaded), typeLabel.
 */
export async function reviewVersionsFor(asset, d, { family = null, typeLabel = '' } = {}) {
  const kind = surfaceKind(asset, d);
  if (kind === 'pages') return d.review.versions;
  const page = kind === 'font' ? await fontSpecimen(asset, d, family || `yal-${asset.id}`) : kind === 'colour' ? await colourSheet(asset) : await card(asset, typeLabel);
  const v = d.version || {};
  return [{ id: asset.current_version_id || v.id || `v${asset.id}`, version: v.version || 1, current: true, created_at: v.created_at || null, note: '', drawn: kind,
    pages: [{ id: null, label: page.label, src: page.url, width: page.width, height: page.height }] }];
}
