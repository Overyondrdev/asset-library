// The fictional people who exist on STAGING only: the staging reset (src/staging.js) gives them these roles, the test
// sign-in accepts only them, and scripts/seed-staging.mjs and the end-to-end tests (e2e/) act as them. They are not
// real people and have no Google accounts, so they can never sign in to the live Asset Library.
// Plain JS so the Node scripts can import it too.

/** @type {Record<string, { email: string, name: string, role: 'viewer' | 'reviewer' | 'contributor' | 'admin' | 'owner' }>} */
export const TEST_PEOPLE = {
  viewer: { email: 'val.viewer@overyondr.com', name: 'Val Viewer', role: 'viewer' },
  reviewer: { email: 'rae.reviewer@overyondr.com', name: 'Rae Reviewer', role: 'reviewer' },
  contributor: { email: 'colin.contrib@overyondr.com', name: 'Colin Contributor', role: 'contributor' },
  admin: { email: 'bea.brand@overyondr.com', name: 'Bea Brand-admin', role: 'admin' },
  owner: { email: 'oscar.owner@overyondr.com', name: 'Oscar Owner', role: 'owner' },
  // An owner of this library who is NOT an owner or admin of the feedback tool: the way the real owners sign in, so the
  // asset review is tested across the two tools as they use it (owner's review, 8 Dec 2026).
  libOwner: { email: 'lee.libowner@overyondr.com', name: 'Lee Library-owner', role: 'owner' },
};

export const TEST_EMAILS = Object.values(TEST_PEOPLE).map((p) => p.email);

// Marketing Requests' staging twin's fictional people (its src/lib/test-people.js). Its library check asks here as the
// person, forwarding ITS test session (signed with its staging key, STAGING_REQUESTS_TEST_JWK), so the staging twin
// accepts that session for these people only. They have no role here: Viewers. Staging only.
export const REQUESTS_TEST_EMAILS = [
  'alex.owner@overyondr.com', 'lee.lead@overyondr.com', 'dana.designer@overyondr.com', 'casey.copy@overyondr.com',
  'morgan.manager@overyondr.com', 'riley.director@overyondr.com', 'sam.requester@overyondr.com', 'jo.sales@overyondr.com',
  'kai.partnerships@overyondr.com',
];

// Yondr Tasks' staging twin's fictional people (its src/test-people.js). Its linked assets (src/linked.js) ask here as
// the person, forwarding ITS test session (signed with its staging key, STAGING_TASKS_TEST_JWK), so the staging twin
// accepts that session for these people only. They have no role here: Viewers. Staging only.
export const TASKS_TEST_EMAILS = [
  'olive.owner@overyondr.com', 'ari.admin@overyondr.com', 'mo.member@overyondr.com', 'mae.maker@overyondr.com', 'gil.guest@overyondr.com',
];
