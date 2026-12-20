import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkboxKey } from '../scripts/lib/tui.mjs';

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'drive-list.mjs');
const ENTER = { name: 'return' };
// Three options; the confirm row sits under them at index 3.
const list = (chosen = [], index = 0) => ({ index, values: ['rules', 'launcher', 'codex'], chosen: new Set(chosen), ask: false });

test('Enter turns the option under the cursor on, and pressed again turns it off', () => {
  const on = checkboxKey(list(), '', ENTER);
  assert.deepEqual([...on.chosen], ['rules']);
  const off = checkboxKey(on, '', ENTER);
  assert.deepEqual([...off.chosen], []);
});

test('Enter on the confirm row under the options finishes the list and keeps the choices', () => {
  const next = checkboxKey(list(['rules'], 3), '', ENTER);
  assert.equal(next.ask, true);
  assert.deepEqual([...next.chosen], ['rules']);
});

test('up on the first option jumps to the confirm row', () => {
  assert.equal(checkboxKey(list(), '', { name: 'up' }).index, 3);
});

// A starts on. Turn A off and B on, go up past the first option to the confirm row and press Enter.
test('the confirm row ends the list at once: the plan that follows is where the user is asked', () => {
  const keys = [['\r', 'return'], ['', 'down'], ['\r', 'return'], ['', 'up'], ['', 'up'], ['\r', 'return']];
  const res = spawnSync(process.execPath, [DRIVER], { encoding: 'utf8', env: { ...process.env, KEYS: JSON.stringify(keys) }, timeout: 10000 });
  assert.equal(res.status, 0, res.stderr);
  const { picked, asked } = JSON.parse(res.stdout);
  assert.deepEqual(picked, ['b']);
  assert.equal(asked, 0);
});

test('Space still turns an option on and off', () => {
  assert.deepEqual([...checkboxKey(list(), ' ', { name: 'space' }).chosen], ['rules']);
});
