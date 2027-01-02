// Roles from Yondr Ops (owner's decision, 4 Dec 2026: "ops should have control over the entire site and all portals and
// profiles"). Ops → People & roles shows everyone's role in every portal and lets OWNERS change them there; the library
// changes its OWN roles with its OWN rules. Ops never writes this database.
//
//   GET /api/ops/roles   the library's roles and who holds them (owners from OWNER_EMAILS are listed, locked)
//   PUT /api/ops/roles   { email, role }  role: 'reviewer' | 'contributor' | 'admin' | 'owner' | null (= Viewer, no role)
//
// Who: the signed-in person's own Yondr session (Ops forwards only the yondr_session cookie, over its service binding),
// and only an OWNER of the library (OWNER_EMAILS or a D1 owner). Brand admins, contributors and viewers get 403
// (Brand admins keep managing Contributors on the library's own People & roles page, as before).
// CSRF: PUT needs X-Yondr-Assets: 1 and Origin https://ops.overyondrdev.com (./http.js accepts that origin on this path only).
// Never locks out: owners from the OWNER_EMAILS secret can't be changed, nobody changes their own role from Ops, and the
// last owner stays. Every change is in the audit log with "via": "ops".
import { ownerList } from './auth.js';
import { forbidden, HttpError } from './http.js';
import { audit, EMAIL_RE, nowIso, str } from './util.js';

export const OPS_ROLES_PATH = 'ops/roles';
export const ROLES = [
  { id: 'reviewer', label: 'Reviewer', admin: false },
  { id: 'contributor', label: 'Contributor', admin: false },
  { id: 'admin', label: 'Brand admin', admin: true },
  { id: 'owner', label: 'Owner', admin: true },
];
const HINT = 'Everyone is a Viewer. Only owners can make Brand admins and Owners. Owners set in the site’s settings can’t be changed here.';

async function people(env) {
  const owners = ownerList(env);
  const { results } = await env.DB.prepare('SELECT email, role, name, added_by, added_at FROM roles ORDER BY role DESC, email').all();
  const list = results.filter((r) => !owners.includes(r.email))
    .map((r) => ({ email: r.email, name: r.name || null, role: r.role, locked: null, granted_by: r.added_by || null, granted_at: r.added_at || null }));
  return [...owners.map((e) => ({ email: e, name: null, role: 'owner', locked: 'secret', granted_by: null, granted_at: null })), ...list];
}

/** Why this change may not happen, as [status, message], or null. Pure (tests). */
export function opsRoleProblem({ actorEmail, targetEmail, secretOwner, current, next, owners }) {
  if (secretOwner) return [409, 'This owner is set in the site’s settings (OWNER_EMAILS) and can’t be changed here.'];
  if (targetEmail === actorEmail) return [403, 'You can’t change your own role from Ops. Ask another owner.'];
  if (next !== null && !ROLES.some((r) => r.id === next)) return [400, 'Choose Contributor, Brand admin, Owner or No role.'];
  if (current === 'owner' && next !== 'owner' && owners <= 1) return [409, 'This is the last owner. Make someone else an owner first.'];
  return null;
}

export async function opsRoles(request, env, user) {
  if (user.role !== 'owner') throw forbidden('Only owners of the Asset Library can manage its roles from Ops.');
  if (request.method === 'GET') return { portal: 'assets', roles: ROLES, none_label: 'Viewer (no role)', hint: HINT, people: await people(env) };
  if (request.method !== 'PUT') throw new HttpError(405, 'Method not allowed');

  const b = await request.json().catch(() => ({}));
  const email = str(b && b.email, 200).toLowerCase();
  const next = !b || b.role === null || b.role === '' || b.role === undefined ? null : str(b.role, 20);
  const domains = String(env.ALLOWED_EMAIL_DOMAINS || 'overyondr.com').split(',').map((d) => d.trim().toLowerCase());
  if (!EMAIL_RE.test(email) || !domains.includes(email.split('@')[1])) throw new HttpError(400, 'Pick a Yondr colleague (an @overyondr.com address).');
  const secret = ownerList(env);
  const row = await env.DB.prepare('SELECT role FROM roles WHERE email = ?').bind(email).first();
  const current = row ? row.role : null;
  const owners = secret.length + (await env.DB.prepare("SELECT COUNT(*) AS n FROM roles WHERE role = 'owner'").first()).n;
  const problem = opsRoleProblem({ actorEmail: user.email, targetEmail: email, secretOwner: secret.includes(email), current, next, owners });
  if (problem) throw new HttpError(problem[0], problem[1]);
  if (current === next) return { ok: true, changed: false, people: await people(env) };

  if (next) {
    await env.DB.prepare('INSERT INTO roles (email, role, name, added_by, added_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET role = excluded.role, added_by = excluded.added_by, added_at = excluded.added_at')
      .bind(email, next, null, user.email, nowIso()).run();
    await audit(env.DB, user.email, 'role.set', email, { from: current || 'viewer', to: next, via: 'ops' });
  } else {
    await env.DB.prepare('DELETE FROM roles WHERE email = ?').bind(email).run();
    await audit(env.DB, user.email, 'role.remove', email, { from: current, via: 'ops' });
  }
  return { ok: true, changed: true, people: await people(env) };
}
