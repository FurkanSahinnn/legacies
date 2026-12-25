import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkboxKey } from '../scripts/lib/tui.mjs';
import { tempDir } from './helpers.mjs';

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

// Runs `body` with the terminal UI on a pretend 80-column colour terminal and returns what it wrote.
const TUI = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'lib', 'tui.mjs')).href;
function onTerminal(body, exitCode = 0) {
  const script = `
    Object.assign(process.stdin, { isTTY: true, setRawMode() { return this; } });
    Object.assign(process.stdout, { isTTY: true, columns: 80 });
    const tui = await import(${JSON.stringify(TUI)});
    const keys = async (list) => { for (const key of list) { await new Promise((r) => setImmediate(r)); process.stdin.emit('keypress', '', typeof key === 'string' ? { name: key } : key); } };
    ${body}
    process.exit(0);`;
  const { NO_COLOR, ...env } = process.env;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...env, TERM: 'xterm', LEGACIES_UNICODE: '1' }, timeout: 10000 });
  assert.equal(res.status, exitCode, res.stderr);
  return res.stdout;
}

// The rows an 80-column terminal ends up showing: wrapping, line feeds and the cursor moves tui.mjs uses.
function screenOf(output) {
  const rows = [''];
  let [y, x] = [0, 0];
  for (const [part] of output.matchAll(/\x1b\[[0-9;?]*[A-Za-z]|[^]/gu)) {
    const up = /^\x1b\[(\d+)A$/.exec(part);
    if (up) y = Math.max(0, y - Number(up[1]));
    else if (part === '\x1b[0J') rows.splice(y, Infinity, rows[y].slice(0, x));
    else if (part === '\x1b[K') rows[y] = rows[y].slice(0, x);
    else if (part === '\r') x = 0;
    else if (part === '\n') [y, x] = [y + 1, 0];
    else if (!part.startsWith('\x1b')) {
      if (x === 80) [y, x] = [y + 1, 0];
      rows[y] = `${(rows[y] || '').slice(0, x)}${part}${(rows[y] || '').slice(x + 1)}`;
      x += 1;
    }
    rows[y] ??= '';
  }
  return rows;
}

const LONG_LIST = `
  const done = tui.multiselect('Silinecek proje hafızaları (hafızalar senin verindir; varsayılan: hiçbiri)', [
    { value: 'a', label: 'Kodlama kuralları', hint: 'x'.repeat(100) },
    { value: 'b', label: 'B' },
  ]);`;

test('a list whose question wraps is redrawn in place, not once more for every key', () => {
  const rows = screenOf(onTerminal(`${LONG_LIST} await keys(['down', 'down', 'up', 'down', 'return']); await done;`));
  assert.equal(rows.filter((row) => row.includes('Silinecek')).length, 1, rows.join('\n'));
});

test('an option cut to the terminal width fills the row and leaves no style open', () => {
  const out = onTerminal(`${LONG_LIST} await keys(['up', 'return']); await done;`);
  const row = out.split('\n').find((line) => line.includes('…'));
  assert.equal([...row.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')].length, 78, JSON.stringify(row));
  // Bold (1) and dim (2) both end with 22.
  assert.equal(row.match(/\x1b\[[12]m/g).length, row.match(/\x1b\[22m/g).length, JSON.stringify(row));
});

test('a step whose title is wider than the terminal spins on one row', () => {
  const rows = screenOf(onTerminal("await tui.task('/home/user/' + 'p'.repeat(100), () => new Promise((r) => setTimeout(r, 400)));"));
  assert.equal(rows.filter((row) => row.includes('/home/user/')).length, 1, rows.join('\n'));
});

test('Ctrl+C during a step gives the cursor back', { skip: process.platform === 'win32' && 'a signal sent there ends the process at once' }, async () => {
  const script = `
    process.stdin.isTTY = true;
    process.stdout.isTTY = true;
    const tui = await import(${JSON.stringify(TUI)});
    await tui.task('uzun adım', () => new Promise((r) => setTimeout(r, 20000)));`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script]);
  let out = '';
  child.stdout.setEncoding('utf8').on('data', (d) => {
    if (!out.includes('uzun') && (out + d).includes('uzun')) child.kill('SIGINT');
    out += d;
  });
  await new Promise((resolve) => child.on('close', resolve));
  assert.match(out, /\x1b\[\?25h$/);
});

// Setup opens the pack list after it has installed the core: "nothing was changed" would be untrue there.
test('Ctrl+C in a list says that this choice was not applied, not that nothing changed', () => {
  const out = onTerminal(`${LONG_LIST} await keys([{ ctrl: true, name: 'c' }]);`, 130);
  assert.match(out, /İptal edildi; bu seçim uygulanmadı/);
});

// `legacies packs off react | head`: the reader goes away, the work goes on.
test('a step still runs to its end after the reader of a pipe has gone', { skip: process.platform === 'win32' && 'needs sh' }, () => {
  const done = path.join(tempDir(), 'done');
  const script = `
    import fs from 'node:fs';
    const tui = await import(${JSON.stringify(TUI)});
    for (let i = 0; i < 5; i += 1) await tui.task('adım', () => new Promise((r) => setTimeout(r, 60)));
    fs.writeFileSync(process.env.DONE, String(process.exitCode ?? 0));`;
  const res = spawnSync('sh', ['-c', '"$NODE" --input-type=module -e "$SCRIPT" | head -n 1'], { encoding: 'utf8', env: { ...process.env, NODE: process.execPath, SCRIPT: script, DONE: done } });
  assert.equal(res.stderr, '');
  assert.ok(fs.existsSync(done));
});
