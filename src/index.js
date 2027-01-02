// yondr-asset-library: the Yondr Asset Library on https://assets.overyondrdev.com.
//   /, /c/*, /a/*, ...   the app (one page, app.js); every path needs the Yondr sign-in
//   /api/*               the JSON API (./api.js; CSRF rule in ./http.js; roles in ./assets.js and ./library.js)
//   /files/*             stored files of assets the person may see (./files.js)
//   POST /api/library-match  Marketing Requests' "already in the library?" check, as the person (./library-match.js)
//   GET /api/ops/usage   transformation usage for Yondr Ops (no personal data), with the X-Ops-Token header
//   /email/unsubscribe   one-click "turn this email off" from an optional email (List-Unsubscribe-Post), signed link only
//   /robots.txt, /brand/*  public static files (wordmarks, and the OFL fonts the type assets' staging seed uses)
//   /fonts/*             the licensed brand fonts (Exposure, Milling) from R2, signed in only (./yondr-fonts.js)
//   /vendor/pdfjs/*      pdf.js (the browser turns uploaded PDFs into page images), signed in only (./vendor.js)
//   /__staging/*         the staging twin's tools (src/staging.js); a plain 404 in production
// Static files are bundled into the script (src/static.generated.js, from public/), so the sign-in check runs first.
import { handleApi } from './api.js';
import { currentUser, roleOf } from './auth.js';
import { maybeRunDaily, runDaily } from './daily.js';
import { oneClickOff, SETTINGS_PATH } from './notify.js';
import { serveFiles } from './files.js';
import { COMMON, csrfProblem, etagMatches, json } from './http.js';
import { ensureSchema, ensureSchemaSoft } from './schema.js';
import { isStaging, stagingRoute, withRibbon } from './staging.js';
import { FILES } from './static.generated.js';
import { serveFont } from './yondr-fonts.js';
import { serveVendor } from './vendor.js';
import { opsUsage } from './usage.js';
import { retry, safeEqual } from './util.js';
import { loginUrl } from './yondr-session.js';
import { HUB_PREFIX } from './hub.js';


// The Yondr home's hub API (src/hub.js) lives on the binding-only entrypoint `Hub`: a Worker needs a service binding with
// { entrypoint: "Hub" } to reach it; on the public host /api/hub/* is a plain 404.
export { Hub } from './hub.js';

const PUBLIC_FILE = /^\/(robots\.txt|brand\/[\w./-]+)$/;
// auth.overyondrdev.com: the shared people picker (script) and the directory it reads (/api/people, with credentials).
const PEOPLE = 'https://auth.overyondrdev.com';
// Google profile photos for the UI kit's avatars (public/yondr-avatar.js; handbook 13 "UI kit"), loaded with no referrer.
const PHOTOS = 'https://lh3.googleusercontent.com';
// feedback.overyondrdev.com: the Yondr feedback widget (script, its API, screenshots and brand fonts). The widget styles
// its Shadow DOM with <style> elements, hence 'unsafe-inline' for styles only; this app's own markup has no inline
// styles or scripts (scripts/check.mjs), and scripts stay limited to this site, the picker and the widget.
const FEEDBACK = 'https://feedback.overyondrdev.com';
// The staging twin loads the feedback tool's staging twin instead (src/staging.js withRibbon), so nothing from staging
// reaches the live feedback tool.
const STAGING_FEEDBACK = 'https://staging-feedback.overyondrdev.com';
export function csp(staging = false) {
  const fb = staging ? STAGING_FEEDBACK : FEEDBACK;
  return `default-src 'none'; script-src 'self' https://static.cloudflareinsights.com ${PEOPLE} ${fb}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: ${fb} ${PHOTOS}; ` +
    `font-src 'self' ${fb}; connect-src 'self' https://cloudflareinsights.com ${PEOPLE} ${fb}; media-src 'self' blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
}
const APP_FILE = /^\/(app\.(js|css)|yondr-(type|ui|icons|tour)\.css|yondr-(shell|avatar|icons|tour)\.js|js\/[a-z-]+\.js)$/;

function cacheControl(path, versioned) {
  if (path.startsWith('/brand/')) return 'public, max-age=2592000';
  if (path === '/index.html') return 'private, no-cache';
  // app.js/app.css/yondr-type.css are referenced with ?v=<hash> (immutable); modules under /js/ are revalidated (ETag → 304).
  if (APP_FILE.test(path)) return versioned ? 'private, max-age=31536000, immutable' : 'private, no-cache';
  return 'public, max-age=86400';
}

const bytesCache = new Map();
function fileBody(path, f) {
  if (f.text != null) return f.text;
  if (!bytesCache.has(path)) bytesCache.set(path, Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0)));
  return bytesCache.get(path);
}
function serveStatic(request, path, env = {}) {
  const f = FILES[path];
  if (!f) return notFound();
  const headers = { ...COMMON, 'content-type': f.type, 'cache-control': cacheControl(path, new URL(request.url).searchParams.has('v')), etag: f.etag };
  if (path.endsWith('.html')) { headers['content-security-policy'] = csp(isStaging(env)); headers['x-frame-options'] = 'DENY'; }
  if (etagMatches(request.headers.get('if-none-match'), f.etag)) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : fileBody(path, f), { headers });
}
function notFound() {
  return new Response('Not found', { status: 404, headers: { ...COMMON, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}
// App routes (client-side): anything without a file extension outside /api and /files.
const APP_ROUTE = /^\/(?:[a-z0-9-]+(?:\/[\w%.-]*)*)?$/i;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const isApi = path.startsWith('/api/');
    try {
      if ((method === 'GET' || method === 'HEAD') && PUBLIC_FILE.test(path)) return serveStatic(request, path);
      if (path.startsWith(HUB_PREFIX)) return notFound();

      // One-click unsubscribe (RFC 8058) from an optional email's List-Unsubscribe header (the email rule, handbook 06):
      // no sign-in, because mail providers POST it without cookies. The signed token (src/mailrules.js) only ever turns
      // that optional email (the Everything else roundup) off for that one person; anything else is refused. GET only opens
      // Email settings (after the sign-in), so link scanners and prefetching change nothing.
      if (path === '/email/unsubscribe') {
        const text = (body, status) => new Response(body, { status, headers: { ...COMMON, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
        if (method === 'POST') {
          await ensureSchema(env.DB);
          const done = await oneClickOff(env, url.searchParams.get('t'));
          return done ? text('Done: the Asset Library\'s roundup emails are off. You can turn them back on in Email settings.', 200) : text('This link is not valid.', 400);
        }
        if (method === 'GET' || method === 'HEAD') return new Response(null, { status: 302, headers: { location: SETTINGS_PATH, 'cache-control': 'no-store' } });
        return text('Method not allowed', 405);
      }

      // Server-to-server, read-only, no personal data: Yondr Ops reads transformation usage with a shared token.
      if (method === 'GET' && path === '/api/ops/usage') {
        if (env.OPS_READ_TOKEN && safeEqual(request.headers.get('x-ops-token') || '', env.OPS_READ_TOKEN)) {
          await ensureSchema(env.DB);
          return json(await opsUsage(env));
        }
        return json({ error: 'Missing or wrong X-Ops-Token.' }, 401);
      }

      const user = await currentUser(request, env).catch(() => null);

      // The staging twin's tools (test sign-in, reset, sample library, Outbox). A plain 404 in production.
      if (path === '/__staging' || path.startsWith('/__staging/')) {
        if (isStaging(env)) await ensureSchema(env.DB);
        return await stagingRoute(request, env, url, user ? user.email : null, { runDaily: (e) => runDaily(e, ctx) });
      }

      if (!user) {
        if (!isApi && (method === 'GET' || method === 'HEAD')) return new Response(null, { status: 302, headers: { location: loginUrl(request), 'cache-control': 'no-store' } });
        return json({ error: 'Please sign in with your Yondr Google account.' }, 401);
      }

      if (isApi || path.startsWith('/files/')) {
        await ensureSchemaSoft(env.DB);
        user.role = await roleOf(env, user.email);
      }
      if (isApi) maybeRunDaily(env, ctx); // once a UTC day, in the background (src/daily.js)
      // Reads only read, so a passing D1 or R2 hiccup is tried again (3 tries, src/util.js) instead of an error page.
      // Not renders (they can create a counted rendition) and never changes: those run once and show the result.
      const read = (method === 'GET' || method === 'HEAD') && !/^\/api\/assets\/[^/]+\/render$/.test(path);
      const once = (fn) => (read ? retry(fn, { label: `${method} ${path}` }) : fn());
      if (isApi) {
        const problem = csrfProblem(request, env);
        if (problem) return json({ error: problem }, 403);
        return await once(() => handleApi(request, env, ctx, path.slice('/api/'.length), user));
      }
      if (method !== 'GET' && method !== 'HEAD') return json({ error: 'Method not allowed' }, 405);
      if (path.startsWith('/files/')) return await once(() => serveFiles(request, env, user, path, ctx));
      // The brand fonts: only here, after the sign-in; never public, never a download (handbook 13 "Brand type").
      if (path.startsWith('/fonts/')) return (await once(() => serveFont(request, env, { signedIn: !!user }))) || notFound();
      if (path.startsWith('/vendor/')) return (await once(() => serveVendor(request, env, path))) || notFound();
      if (APP_FILE.test(path)) return serveStatic(request, path);
      if (path === '/index.html' || APP_ROUTE.test(path)) {
        const page = serveStatic(request, '/index.html', env);
        return isStaging(env) ? await withRibbon(page) : page; // staging: the "STAGING · test data" ribbon
      }
      return notFound();
    } catch (e) {
      console.error('request failed', method, path, e && e.stack);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  },
};
