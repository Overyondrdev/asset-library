// Request rules for the API. The app is same-origin only: there is no CORS (no Access-Control-Allow-Origin is ever
// sent), so other sites can't read anything.
//   CSRF  every state-changing request (anything but GET/HEAD/OPTIONS) must carry X-Yondr-Assets: 1 (a custom header,
//         which a cross-site form can't send) AND an Origin header equal to this site's own origin
//         (http://localhost / 127.0.0.1 also allowed while running locally with DEV_EMAIL).
export const CSRF_HEADER = 'x-yondr-assets';
export const OPS_ORIGIN = 'https://ops.overyondrdev.com';
// Marketing Requests' library check (./library-match.js): its Worker asks as the person, over its service binding, with
// Origin = the Marketing Requests site (REQUESTS_URL: requests.overyondrdev.com; its staging twin on staging).
export const LIBRARY_MATCH_PATH = '/api/library-match';
export const requestsOrigin = (env = {}) => { try { return new URL(env.REQUESTS_URL || 'https://requests.overyondrdev.com').origin; } catch { return null; } };
export const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const LOCAL_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

export function isAllowedOrigin(origin, request, env = {}) {
  if (!origin || typeof origin !== 'string') return false;
  if (origin === new URL(request.url).origin && origin.startsWith('https://')) return true;
  return !!env.DEV_EMAIL && LOCAL_ORIGIN_RE.test(origin);
}

/** null if the request may change state, otherwise the reason it may not. */
export function csrfProblem(request, env) {
  if (SAFE_METHODS.has(request.method)) return null;
  if (request.headers.get(CSRF_HEADER) !== '1') return 'Missing X-Yondr-Assets header.';
  // Yondr Ops' role changes (./ops-roles.js): from Ops itself, with the person's own session, on this one path only.
  // No CORS is ever sent, so a browser page on Ops can't make this call; only the Ops Worker can.
  if (request.headers.get('origin') === OPS_ORIGIN && new URL(request.url).pathname === '/api/ops/roles') return null;
  // Marketing Requests' library check: from its Worker, with the person's own session, on this one (read-only) path only.
  if (request.headers.get('origin') === requestsOrigin(env) && new URL(request.url).pathname === LIBRARY_MATCH_PATH) return null;
  if (!isAllowedOrigin(request.headers.get('origin'), request, env)) return 'Origin not allowed.';
  return null;
}

export const COMMON = {
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status, headers: { ...COMMON, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}

/** An error the API turns into a JSON answer with this status. */
export class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
export const bad = (msg, extra) => new HttpError(400, msg, extra);
export const forbidden = (msg = 'You don\'t have permission to do that.') => new HttpError(403, msg);
export const notFound = (msg = 'Not found.') => new HttpError(404, msg);

export async function readJson(request) {
  const b = await request.json().catch(() => null);
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw bad('Send a JSON object.');
  return b;
}

/**
 * Does the browser's If-None-Match name this ETag? Cloudflare turns a strong ETag into a weak one (W/"…") when it
 * compresses a response, and the browser sends that back, so compare without the W/ (RFC 9110 weak comparison; a list
 * or * allowed). An exact string match never matched a compressed file: every revalidation downloaded it again.
 */
export function etagMatches(header, etag) {
  if (!header || !etag) return false;
  const bare = (t) => t.trim().replace(/^W\//, '');
  return header.split(',').some((t) => t.trim() === '*' || bare(t) === bare(etag));
}
