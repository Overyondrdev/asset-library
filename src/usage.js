// Usage guard for Cloudflare Images transformations. Every NEW derivative (one not already cached in R2) counts once
// in transform_usage for the calendar month (UTC). At the cap no new derivatives are made until an owner raises it;
// cached derivatives and originals keep downloading. Admins see a warning from transform_warn_pct (80 %) upwards.
import { getSettings } from './settings.js';
import { monthKey, nowIso } from './util.js';

export async function usageNow(env, settings) {
  const s = settings || (await getSettings(env));
  const month = monthKey();
  const row = await env.DB.prepare('SELECT count, refused FROM transform_usage WHERE month = ?').bind(month).first();
  const count = row ? row.count : 0;
  const cap = s.transform_monthly_cap;
  const pct = cap > 0 ? Math.round((count / cap) * 1000) / 10 : 100;
  return {
    month, count, cap, pct, refused: row ? row.refused : 0, warn_pct: s.transform_warn_pct,
    warning: count >= (cap * s.transform_warn_pct) / 100, capped: count >= cap,
    free_allowance: 5000,
  };
}

/** Throws a 429-style marker when the cap is reached; otherwise resolves. */
export async function canTransform(env) {
  const u = await usageNow(env);
  if (u.capped) {
    await env.DB.prepare('INSERT INTO transform_usage (month, count, refused, updated_at) VALUES (?, 0, 1, ?) ON CONFLICT(month) DO UPDATE SET refused = refused + 1, updated_at = excluded.updated_at')
      .bind(u.month, nowIso()).run();
  }
  return u;
}

export async function countTransform(env) {
  await env.DB.prepare('INSERT INTO transform_usage (month, count, refused, updated_at) VALUES (?, 1, 0, ?) ON CONFLICT(month) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at')
    .bind(monthKey(), nowIso()).run();
}

/** No personal data: for Yondr Ops (GET /api/ops/usage with X-Ops-Token) and the Settings page. */
export async function opsUsage(env) {
  const u = await usageNow(env);
  const r = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM renditions').first();
  return {
    service: 'yondr-asset-library', month: u.month, transformations: u.count, cap: u.cap, pct: u.pct,
    warning: u.warning, capped: u.capped, refused: u.refused, cached_renditions: r.n, cached_bytes: r.bytes,
    generated_at: nowIso(),
  };
}
