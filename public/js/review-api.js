// Asset review: talking to the feedback tool (feedback.overyondrdev.com, the master archive), as the signed-in person.
// README "Asset review". The feedback tool's API is cross-origin: credentials are included (the Yondr session cookie
// is same-site), every change carries X-Yondr-Feedback: 1 (its CSRF rule), and the API decides who sees what.
// Reads are retried (3 tries); changes never are, so nothing is posted twice (handbook 08, rule 13).

/** The feedback tool's origin: wherever this page loads the feedback widget from (staging loads the staging twin). */
export function feedbackOrigin(doc = document) {
  const s = doc.querySelector('script[src*="/widget.js"]');
  try { if (s) return new URL(s.src).origin; } catch { /* fall through */ }
  return 'https://feedback.overyondrdev.com';
}

export class FeedbackError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Call the feedback API. GETs retry on network errors and 5xx (100 ms, 400 ms). */
export async function fb(path, { method = 'GET', body, tries = 3 } = {}) {
  const url = `${feedbackOrigin()}/api/${path}`;
  const get = method === 'GET';
  for (let i = 1; ; i++) {
    let res;
    try {
      res = await fetch(url, {
        method, credentials: 'include', cache: 'no-store',
        headers: { accept: 'application/json', ...(get ? {} : { 'content-type': 'application/json', 'x-yondr-feedback': '1' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      if (get && i < tries) { await wait(100 * i * i); continue; }
      throw new FeedbackError('The feedback tool can’t be reached right now.', 0);
    }
    if (get && res.status >= 500 && i < tries) { await wait(100 * i * i); continue; }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new FeedbackError(data.error || `The feedback tool answered ${res.status}.`, res.status);
    return data;
  }
}

export const review = {
  load: (asset) => fb(`annotations?project=assets&asset=${encodeURIComponent(asset)}`),
  counts: (ids) => fb(`annotations/counts?project=assets&asset=${ids.map(encodeURIComponent).join(',')}`),
  thread: (id) => fb(`feedback/${id}`),
  create: (body) => fb('feedback', { method: 'POST', body: { project: 'assets', ...body } }),
  reply: (id, body) => fb(`feedback/${id}/comments`, { method: 'POST', body }),
  react: (id, value) => fb(`feedback/${id}/reaction`, { method: 'POST', body: { value } }),
  patch: (id, body) => fb(`feedback/${id}`, { method: 'PATCH', body }),
  decide: (id, body) => fb(`feedback/${id}/decision`, { method: 'POST', body }),
  // The human workflow for asset comments (yondr-feedback src/workflow.js).
  state: (id, body) => fb(`feedback/${id}/state`, { method: 'POST', body }),
  assign: (id, email) => fb(`feedback/${id}/assign`, { method: 'POST', body: { email } }),
  publish: (asset, body) => fb('reviews/publish', { method: 'POST', body: { project: 'assets', asset, ...body } }),
  reopen: (asset, version) => fb('reviews/reopen', { method: 'POST', body: { project: 'assets', asset, version } }),
  setState: (asset, body) => fb('reviews', { method: 'POST', body: { project: 'assets', asset, ...body } }),
  digest: (asset) => fb('reviews/digest', { method: 'POST', body: { project: 'assets', asset } }),
  // Review rounds (yondr-feedback src/rounds.js): the current round's settings and reviewers; a reviewer's decision.
  round: (asset, body) => fb('reviews/round', { method: 'POST', body: { project: 'assets', asset, ...body } }),
  decision: (asset, decision) => fb('reviews/decision', { method: 'POST', body: { project: 'assets', asset, decision } }),
  // Emails: each update, or a daily digest.
  prefs: (body) => fb('me', { method: 'PATCH', body }),
};
