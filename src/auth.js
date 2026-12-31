import { stagingTestUser } from './staging.js';
import { yondrUser } from './yondr-session.js';
import { retry } from './util.js';

// Identity: the Yondr Google sign-in session (yondr_session cookie on .overyondrdev.com, issued by
// auth.overyondrdev.com and verified by ./yondr-session.js). There is no Cloudflare Access fallback.
//
// Local development only: DEV_EMAIL in .dev.vars (git-ignored) signs every request in as that person, and an
// X-Dev-Email header acts as someone else (to test roles). DEV_EMAIL must never be set on the deployed Worker;
// scripts/check.mjs fails if it appears in wrangler.jsonc, and it is only honoured on localhost.
const LOCAL_HOST = /^(localhost|127\.0\.0\.1)$/;

export function isLocal(request) {
  return LOCAL_HOST.test(new URL(request.url).hostname);
}

export async function currentUser(request, env) {
  if (env.DEV_EMAIL && isLocal(request)) {
    const as = request.headers.get('x-dev-email') || readDevCookie(request);
    return { email: String(as || env.DEV_EMAIL).trim().toLowerCase(), name: null };
  }
  // Staging only: a fictional test person's session (src/staging.js). Always null in production, which has no STAGING
  // flag and no STAGING_TEST_JWK; the real Yondr session is then the only way in.
  return (await stagingTestUser(request, env)) || yondrUser(request, env);
}
// Local only: the dev role switcher sets a dev_as cookie so plain page/file loads act as the same person.
function readDevCookie(request) {
  const m = (request.headers.get('cookie') || '').match(/(?:^|;\s*)dev_as=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

// Roles. Viewer = every signed-in member of staff. Contributor = uploads and edits own drafts. Admin (Brand admin) =
// approves/publishes, edits anything, archives, manages roles, sees Insights. Owner = everything, incl. settings and
// owners. Owners come from the OWNER_EMAILS secret (comma-separated; never committed) and from D1 `roles` rows.
// reviewer (owner, 31 Dec 2026): sees assets in review and comments on them; can't upload, edit, approve or download
// anything unpublished. Between Viewer and Contributor.
export const ROLES = ['viewer', 'reviewer', 'contributor', 'admin', 'owner'];
export const RANK = { viewer: 0, reviewer: 1, contributor: 2, admin: 3, owner: 4 };

export function ownerList(env) {
  return String(env.OWNER_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export async function roleOf(env, email) {
  if (!email) return 'viewer';
  if (ownerList(env).includes(email)) return 'owner';
  // Every API request needs this read: a passing D1 hiccup is retried (src/util.js).
  const row = await retry(() => env.DB.prepare('SELECT role FROM roles WHERE email = ?').bind(email).first(), { label: 'role' });
  return row && RANK[row.role] != null ? row.role : 'viewer';
}

export const atLeast = (user, role) => RANK[user.role] >= RANK[role];
