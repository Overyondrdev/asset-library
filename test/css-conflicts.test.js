// One class, two layouts (scripts/css-conflicts.mjs; owner's screenshot, 25 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layoutConflicts } from '../scripts/css-conflicts.mjs';

test('a bare class given a second display is reported with both lines', () => {
  const css = `.rv-msg { display: grid; gap: 8px; }\n/* later */\n.rv-cmsg { display: flex; }\n.rv-msg { display: flex; gap: 10px; }\n`;
  const r = layoutConflicts(css);
  assert.equal(r.length, 1);
  assert.equal(r[0].cls, '.rv-msg');
  assert.deepEqual([r[0].first.line, r[0].first.display, r[0].second.line, r[0].second.display], [1, 'grid', 4, 'flex']);
});

test('scoped selectors, other @media blocks, the same value again and display: none are fine', () => {
  const css = `.note { display: flex; }\n.notes > .note { display: grid; }\n@media (max-width: 640px) { .note { display: block; } }\n.note { display: flex; color: red; }\n.x { display: grid; }\n.x { display: none !important; }`;
  assert.deepEqual(layoutConflicts(css), []);
});

test('app.css has none', () => {
  assert.deepEqual(layoutConflicts(readFileSync(new URL('../public/app.css', import.meta.url), 'utf8')), []);
});
