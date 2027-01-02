// Owner, 20 Dec 2026: "my profile access should be through my profile picture in the bottom of the nav". The picture
// at the foot of the sidebar opens the profile (/me), which shows Email settings in place; /email-settings and every
// email's footer still get there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SETTINGS_PATH } from '../src/notify.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const panel = readFileSync(new URL('../public/js/notifications.js', import.meta.url), 'utf8');

test('the picture at the foot of the sidebar links to the profile', () => {
  assert.match(app, /me: \{ email: me\.email, name: displayName\(me\), role: ROLE_LABEL\[me\.role\], href: '\/me' \}/);
});

test('the profile shows Email settings in place, right under who you are', () => {
  const view = app.slice(app.indexOf('async function meView()'));
  assert.ok(view.indexOf('id="email"') > view.indexOf('<h1>') && view.indexOf('id="email"') < view.indexOf('class="me-links"'));
  assert.match(view, /emailSettingsPanel\(slot\)/);
  assert.match(panel, /export async function emailSettingsPanel\(slot\)/);
});

test('/email-settings and the emails open the profile’s Email settings', () => {
  assert.equal(SETTINGS_PATH, '/me#email');
  assert.ok(app.includes("[/^\\/email-settings$/, () => { history.replaceState(null, '', '/me#email'); return meView(); }],"));
});
