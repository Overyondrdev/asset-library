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
  // On by default (owner's request, Dec 2026): managing assets (src/assets.js canManage) is for owners only. Off: the
  // earlier rules, where Brand admins managed any asset and uploaders their own drafts and items in review.
  owner_only_management: { type: 'bool', min: 0, max: 1, default: 1, label: 'Only owners manage assets',
    help: 'On: only owners edit published assets, upload new versions, add or remove extra files, unpublish, archive and restore (in Manage asset). Brand admins still review, publish and feature uploads; uploaders edit their own drafts. Off: the earlier rules (Brand admins manage any asset; uploaders also manage their own drafts and items in review).' },
};

export function defaults(env) {
  return { transform_monthly_cap: Number.parseInt(env.TRANSFORM_MONTHLY_CAP || '5000', 10) || 5000, transform_warn_pct: 80, require_review: 0, owner_only_management: 1 };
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
