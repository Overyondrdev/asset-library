// An asset's full history (owner, 31 Dec 2026: "As an admin on the asset library I should be able to see the full
// history on an asset and understand the changes, comments, feedback, etc. on how the final asset got to where it was
// finally approved"). GET /api/assets/<id>/history: Brand admins and owners. One timeline, oldest first, from what the
// library already keeps: the audit log (created, edits with before and after, submitted, returned with the note,
// approved, unpublished, archived, opened for feedback, review published, extra files) and the versions (who uploaded
// each and when). The review comments live in the feedback tool: the page adds them (public/js/history.js), as the
// person, through its API, so nothing about them is copied here.
import { atLeast } from './auth.js';
import { forbidden } from './http.js';
import { loadVisible } from './assets.js';
import { parseJson } from './util.js';

const LABEL = {
  'asset.create': 'Uploaded',
  'asset.edit': 'Details changed',
  'asset.submit': 'Submitted for review',
  'asset.withdraw': 'Withdrawn from review',
  'asset.approve': 'Approved and published',
  'asset.return': 'Returned to draft',
  'asset.unpublish': 'Unpublished',
  'asset.archive': 'Archived',
  'asset.restore': 'Restored',
  'asset.publish_review': 'Published from the review',
  'asset.feedback_open': 'Opened for feedback',
  'asset.feedback_close': 'Closed for feedback',
  'asset.version': 'New version uploaded',
  'asset.version_restore': 'An earlier version made current',
  'asset.file_add': 'Extra file added',
  'asset.file_archive': 'Extra file removed',
  'asset.bulk': 'Changed in bulk',
};

export async function history(env, user, id) {
  if (!atLeast(user, 'admin')) throw forbidden('The full history is for Brand admins and owners.');
  const a = await loadVisible(env, user, id);
  const [log, versions] = await Promise.all([
    env.DB.prepare("SELECT at, actor, action, detail FROM audit WHERE target = ? AND action LIKE 'asset.%' ORDER BY at, id").bind(a.id).all(),
    env.DB.prepare('SELECT id, version, created_by, created_at, original_name, original_type, original_size, width, height FROM asset_versions WHERE asset_id = ? ORDER BY version').bind(a.id).all(),
  ]);
  const events = [];
  for (const r of log.results) {
    if (['asset.derivatives', 'asset.server_master'].includes(r.action)) continue; // file processing, not decisions
    const d = parseJson(r.detail, {});
    events.push({ at: r.at, who: r.actor, kind: r.action.replace('asset.', ''), label: LABEL[r.action] || r.action, note: d.note || null,
      from: d.from || null, to: d.to || null, changes: Array.isArray(d.changes) ? d.changes : null, fields: Array.isArray(d.fields) ? d.fields : null,
      version: d.version || d.version_no || null, file: d.label || d.name || null, open_comments: d.open_comments ?? null });
  }
  // Versions the log doesn't mention (the first one comes with "Uploaded"; older assets predate the log).
  const logged = new Set(events.filter((e) => e.kind === 'version').map((e) => e.at.slice(0, 16)));
  for (const v of versions.results) {
    if (v.version === 1 || logged.has(String(v.created_at).slice(0, 16))) continue;
    events.push({ at: v.created_at, who: v.created_by, kind: 'version', label: `Version ${v.version} uploaded`, version: v.version, file: v.original_name });
  }
  events.sort((x, y) => String(x.at).localeCompare(String(y.at)));
  return {
    asset: { id: a.id, title: a.title, status: a.status, current_version_id: a.current_version_id, created_by: a.created_by, created_at: a.created_at, published_at: a.published_at, published_by: a.published_by },
    versions: versions.results.map((v) => ({ ...v, current: v.id === a.current_version_id })),
    events,
  };
}
