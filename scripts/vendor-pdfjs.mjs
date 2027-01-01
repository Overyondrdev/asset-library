#!/usr/bin/env node
// Puts pdf.js (Mozilla, Apache-2.0) in the library's private R2 bucket for the browser to read uploaded PDFs
// (public/js/pdfpages.js; served signed in only by src/vendor.js). Not a package dependency and not in public/: the
// exact npm release below is downloaded, checked against its published integrity hash, and its needed files put
// under vendor/pdfjs/<version>/ (build: the library and its worker; wasm: image decoders and their JS fallbacks;
// standard_fonts). Rerunning puts the same files again. To upgrade: change VERSION and INTEGRITY here and
// PDFJS_VERSION in src/vendor.js and public/js/pdfpages.js, run this for staging, test, then production.
//
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/vendor-pdfjs.mjs --staging | --remote | --local
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSION = '6.5.438';
export const INTEGRITY = 'sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const STAGING = args.includes('--staging'); const LOCAL = args.includes('--local');
if (!STAGING && !LOCAL && !args.includes('--remote')) { console.error('Say where: --staging, --remote (production) or --local'); process.exit(1); }
const NAME = STAGING ? 'yondr-asset-library-staging' : 'yondr-asset-library';
const WHERE = LOCAL ? ['--local'] : ['--remote', ...(STAGING ? ['--env', 'staging'] : [])];
const TYPES = { mjs: 'text/javascript', js: 'text/javascript', wasm: 'application/wasm', pfb: 'application/octet-stream', ttf: 'font/ttf', otf: 'font/otf' };

const url = `https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-${VERSION}.tgz`;
const res = await fetch(url);
if (!res.ok) { console.error(`Couldn't download ${url}: ${res.status}`); process.exit(1); }
const tgz = Buffer.from(await res.arrayBuffer());
const got = `sha512-${createHash('sha512').update(tgz).digest('base64')}`;
if (got !== INTEGRITY) { console.error(`Integrity check failed for pdfjs-dist ${VERSION}: ${got}`); process.exit(1); }
const dir = mkdtempSync(join(tmpdir(), 'pdfjs-'));
writeFileSync(join(dir, 'p.tgz'), tgz);
execFileSync('tar', ['xzf', join(dir, 'p.tgz'), '-C', dir]);
const pkg = join(dir, 'package');
const files = [['build', 'pdf.min.mjs'], ['build', 'pdf.worker.min.mjs']];
for (const sub of ['wasm', 'standard_fonts']) for (const f of readdirSync(join(pkg, sub))) if (TYPES[f.split('.').pop()]) files.push([sub, f]);
for (const [sub, f] of files) {
  const key = `vendor/pdfjs/${VERSION}/${sub}/${f}`;
  execFileSync('npx', ['wrangler', 'r2', 'object', 'put', `${NAME}/${key}`, '--file', join(pkg, sub, f), '--content-type', TYPES[f.split('.').pop()], ...WHERE], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
  process.stdout.write('.');
}
console.log(`\npdf.js ${VERSION} (integrity checked): ${files.length} files in ${NAME}/vendor/pdfjs/${VERSION}/`);
