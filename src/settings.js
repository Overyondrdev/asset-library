// Settings stored in the `settings` table. Owners change them in Settings (audited); Brand admins can read them.
import { audit, nowIso } from './util.js';

export const SETTINGS = {
  transform_monthly_cap: { type: 'int', min: 0, max: 1000000, label: 'Monthly cap: new image transformations',
    help: 'Cloudflare Images includes 5,000 unique transformations a month; after that about $0.50 per 1,000. At the cap, new sizes/formats stop being made (cached ones and originals still download) until an owner raises it.' },
  transform_warn_pct: { type: 'int', min: 10, max: 99, default: 80, label: 'Warn Brand admins at (% of cap)',
    help: 'Brand admins see a warning banner once this month\'s new transformations reach this share of the cap.' },
  // Off by default (the behaviour before the setting existed): Brand admins may publish straight from Draft or upload
  // straight to Published. On: every asset goes through In review first (src/assets.js `transition`, `createAsset`).
  require_review: { type: 'bool', min: 0, max: 1, default: 0, label: 'Require review before publishing',
    help: 'On: every asset is submitted for review (In review) before a Brand admin can publish it, and nothing is uploaded straight to Published. Off: Brand admins can also publish drafts directly.' },
  // Who manages assets (src/assets.js canManage): Manage asset, versions, extra files, editing published or archived
  // assets, unpublish, archive and restore. Owner's decision (Dec 2026): Brand admins and owners (0, the default), off
  // the asset page; owners can narrow it to owners only (1). Replaces "Only owners manage assets"
  // (owner_only_management), which is no longer read: a stored row of it is ignored, never deleted.
  asset_managers: { type: 'choice', min: 0, max: 1, default: 0, label: 'Who manages assets',
    options: [[0, 'Brand admins and owners'], [1, 'Owners only']],
    help: 'Who can use Manage asset: edit published or archived assets, upload new versions, add or remove extra files, unpublish, archive and restore. Brand admins still review, publish and feature uploads either way; uploaders edit their own drafts. Who is a Brand admin is decided by owners (People & roles).' },
};

export function defaults(env) {
  return { transform_monthly_cap: Number.parseInt(env.TRANSFORM_MONTHLY_CAP || '5000', 10) || 5000, transform_warn_pct: 80, require_review: 0, asset_managers: 0 };
}

export async function getSettings(env) {
  const out = defaults(env);
  const rows = (await env.DB.prepare('SELECT key, value FROM settings').all()).results;
  for (const r of rows) if (SETTINGS[r.key]) out[r.key] = Number.parseInt(r.value, 10);
  return out;
}

export function validateSetting(key, value) {
  const def = SETTINGS[key];
  if (!def) return { error: `Unknown setting ${key}.` };
  const n = Number(value); // booleans become 1 / 0
  if (def.type === 'bool' && n !== 0 && n !== 1) return { error: `${def.label}: on (1) or off (0).` };
  if (def.type === 'choice' && !def.options.some(([o]) => o === n)) return { error: `${def.label}: one of ${def.options.map(([o, l]) => `${o} (${l})`).join(', ')}.` };
  if (!Number.isInteger(n) || n < def.min || n > def.max) return { error: `${def.label}: a whole number from ${def.min} to ${def.max}.` };
  return { value: n };
}

export async function setSetting(env, user, key, value) {
  const v = validateSetting(key, value);
  if (v.error) return v;
  const before = (await getSettings(env))[key];
  await env.DB.prepare('INSERT INTO settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at')
    .bind(key, String(v.value), user.email, nowIso()).run();
  await audit(env.DB, user.email, 'setting.change', key, { before, after: v.value });
  return { value: v.value };
}
