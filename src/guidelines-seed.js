// The brand guidelines the library starts with: ONLY text that already exists in the brand material and this
// repository (the logo pages' guidance from the Yondr Brand Hub seed, the home page's "Using Yondr assets well" tips,
// the typefaces' guidance and licence, the brand palette). Never invented rules. Applied once by src/schema.js
// (INSERT OR IGNORE: an owner's later edits, or archiving one, are kept) and loaded into staging by
// scripts/seed-staging.mjs. Owners add more in Manage → Brand guidelines.
// Body format (src/guidelines.js): plain text, "## " starts a heading, "- " a bullet; rendered escaped, never as HTML.
import { BRAND_COLOURS } from '../public/js/verticals.js';

export const SEED_AT = '2026-12-03T00:00:00.000Z';
export const LOGO_GUIDE = 'https://drive.google.com/file/d/1um0iD7Xb15Z3caI0hH_Kn5oba7IWQ7IP/view';

// Seeded guidelines that a newer seed replaces: archived once (never deleted), and only while no owner has edited
// them since seeding (an owner's edit wins). gltypefont named Fraunces and Inter Tight; replaced by gltypefont205.
export const RETIRED_GUIDELINES = ['gltypefont'];


export const SEEDED_GUIDELINES = [
  {
    id: 'gltypelogo', scope: 'type', scope_key: 'logo', title: 'Using the Yondr wordmark', sort: 0,
    source: 'Yondr Brand Hub (02 Logos + Approved Lockups) and the Logo guidelines, as on the logo pages',
    body: [
      '## Pick the right colourway',
      'Every logo page says which backgrounds it\'s made for. Preview it on Paper, Dark Green or a photo before you download.',
      '- On light backgrounds: the Dark Green, Off-Black or Black wordmark',
      '- On dark backgrounds: the Lichen, Off-White or White wordmark',
      '- On photography only where the area behind the logo is calm and even; not on busy photos where it is hard to read',
      '## Clear space and minimum size',
      'See the Logo guidelines.',
    ].join('\n'),
    links: [{ label: 'Logo guidelines', url: LOGO_GUIDE }],
  },
  {
    // 11 Dec 2026: the brand typefaces are Exposure and Milling (205TF). Replaces gltypefont (RETIRED_GUIDELINES).
    id: 'gltypefont205', scope: 'type', scope_key: 'font', title: 'Yondr typefaces', sort: 0,
    source: 'Yondr Brand Guidelines, Typography (Typefaces; Type Hierarchy; Headlines)',
    body: [
      'Our typography pairs Exposure and Milling from 205TF to balance expression with clarity.',
      '## Type hierarchy',
      '- 00 Logo: always the official logo files, never typeset',
      '- 01 H1: Exposure [-20]',
      '- 02 H2: Milling, Triplex 1.5mm',
      '- 03 Sub head, eyebrow: Exposure [-50]',
      '- 04 Body copy: Milling, Triplex 1mm',
      '- Buttons: Exposure',
      '## Headlines',
      'H1 is set in Exposure, for impact in short, high-visibility moments: main messaging, in bold 3-6 word headlines.',
      '## Licence',
      'Exposure and Milling are licensed from 205TF, so their font files are not offered for download here. Fraunces and Inter Tight are open-licence fonts (SIL Open Font License 1.1): you may download and use them freely, including commercially, in print, on the web and embedded in documents and apps; they may not be sold on their own.',
    ].join('\n'),
    links: [],
  },
  {
    id: 'gltypecolour', scope: 'type', scope_key: 'colour', title: 'Yondr brand colours', sort: 0,
    source: 'Yondr Brand Guidelines v1.0 palette, as on the Colours page',
    body: [
      'The Yondr brand colours.',
      ...BRAND_COLOURS.map((c) => `- ${c.name}: HEX ${c.hex}, RGB ${c.rgb}`),
      'CMYK and Pantone values aren\'t in the library yet: ask the brand team.',
    ].join('\n'),
    links: [],
  },
  {
    id: 'gltypephoto', scope: 'type', scope_key: 'photo', title: 'Using Yondr photography', sort: 0,
    source: 'The library\'s "Using Yondr assets well" tips',
    body: [
      '## Check photo rights',
      'Each photo shows who owns it and where it may be used. Photos with students need consent checked before any external use.',
      '## Download the size you need',
      'Choose a preset (social, slide, email) or type your own size. You get the right pixels and format, no resizing afterwards.',
    ].join('\n'),
    links: [],
  },
];

// Seeded guidelines whose seed text was corrected: the stored body becomes today's seed body once, and only while it
// is still exactly the old seed text and no owner has edited it since seeding (an owner's edit wins).
// gltypefont205 (11 Dec 2026): "-20" and "-50" name the Exposure styles, not tracking (overyondr-website-v1 #126).
const typefaces = SEEDED_GUIDELINES.find((g) => g.id === 'gltypefont205').body;
export const REWORDED_GUIDELINES = [
  {
    id: 'gltypefont205',
    from: typefaces
      .replace('- 01 H1: Exposure [-20]\n', '- 01 H1: Exposure [-20], tracking -20\n')
      .replace('- 03 Sub head, eyebrow: Exposure [-50]\n', '- 03 Sub head, eyebrow: Exposure [-50], tracking -50\n'),
  },
];
