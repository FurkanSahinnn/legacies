import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cli, commit, gitRepo, initMemory, run, write } from './helpers.mjs';

test('help names the usage guide, which exists', () => {
  const res = cli(gitRepo(), ['help']);
  const guide = /Kullanım rehberi: (.+[\\/]docs[\\/]KULLANIM\.md)/.exec(res.stdout);
  assert.ok(guide, res.stdout);
  assert.ok(fs.existsSync(guide[1]), guide[1]);
});

test('-h and --help show the help and succeed, like help', () => {
  for (const flag of ['-h', '--help']) {
    const res = cli(gitRepo(), [flag]);
    assert.equal(res.status, 0, `${flag}: ${res.stderr}`);
    assert.match(res.stdout, /Kullanım rehberi:/);
  }
});

test('a command given --help or -h shows the help instead of running', () => {
  for (const flag of ['--help', '-h']) {
    // init would create .legacies/: the help must leave the project untouched.
    const root = gitRepo();
    const res = cli(root, ['init', flag]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /Kullanım rehberi:/);
    assert.ok(!fs.existsSync(path.join(root, '.legacies')), `init ran with ${flag}`);
  }
});

test('an unknown command still shows the help and fails', () => {
  const res = cli(gitRepo(), ['no-such-command']);
  assert.equal(res.status, 2);
  assert.match(res.stdout, /Kullanım rehberi:/);
});

test('init builds the layout, hides it from git and is idempotent', () => {
  const root = gitRepo();
  const first = cli(root, ['init']);
  assert.equal(first.status, 0, first.stderr);
  for (const rel of ['PROJECT.md', 'STATE.md', 'memory/INDEX.md', 'memory/gotcha', 'memory/decision', 'sessions', 'state']) {
    assert.ok(fs.existsSync(path.join(root, '.legacies', rel)), rel);
  }
  assert.equal(run(root, 'git', ['status', '--porcelain']), '', 'no tracked or untracked change may appear');
  const second = cli(root, ['init']);
  assert.match(second.stdout, /zaten/);
  const exclude = fs.readFileSync(path.join(root, '.git', 'info', 'exclude'), 'utf8');
  assert.equal(exclude.match(/\/\.legacies\//g).length, 1);
});

test('add writes a note, refuses duplicates and search finds it by identifier and inflection', () => {
  const root = gitRepo();
  initMemory(root);
  const add = cli(root, ['add', '--type', 'gotcha', '--title', 'Oturum çerezi server client ister', '--paths', 'src/auth/**', '--summary', 'RSC içinde tarayıcı istemcisi oturumu kaybeder'], {
    input: 'getUserSession sunucu tarafında createServerClient ile çağrılmalı.\n',
  });
  assert.equal(add.status, 0, add.stderr);
  const index = fs.readFileSync(path.join(root, '.legacies', 'memory', 'INDEX.md'), 'utf8');
  assert.match(index, /Oturum çerezi server client ister/);

  const dup = cli(root, ['add', '--type', 'gotcha', '--title', 'Oturum çerezi server client ister', '--text', 'x']);
  assert.equal(dup.status, 2);

  const byIdentifier = cli(root, ['search', 'getUserSession']);
  assert.match(byIdentifier.stdout, /Oturum çerezi server client ister/);
  const byTurkish = cli(root, ['search', 'oturumunu', 'nerede', 'kaybediyor']);
  assert.match(byTurkish.stdout, /Oturum çerezi/);
  const none = cli(root, ['search', 'kubernetes']);
  assert.match(none.stdout, /eşleşme yok/);
});

test('stale flags a note after its code changes and verify clears it', () => {
  const root = gitRepo();
  initMemory(root);
  cli(root, ['add', '--type', 'convention', '--title', 'Auth logic lives in src/auth', '--paths', 'src/auth/**', '--text', 'x']);
  assert.match(cli(root, ['stale']).stdout, /Bayat not yok/);

  write(root, 'src/auth/session.ts', 'export function getUserSession() { return 1; }\n');
  commit(root, 'change auth');
  const stale = cli(root, ['stale']);
  assert.match(stale.stdout, /Auth logic lives in src\/auth/);
  assert.match(stale.stdout, /src\/auth\/session\.ts/);

  const verify = cli(root, ['verify', '.legacies/memory/convention/auth-logic-lives-in-src-auth.md']);
  assert.equal(verify.status, 0, verify.stderr);
  assert.match(cli(root, ['stale']).stdout, /Bayat not yok/);
});

test('stale follows files with non-ASCII names and files that were moved', () => {
  const root = gitRepo();
  cli(root, ['init']);
  write(root, 'src/ödeme.ts', 'export const pay = 1;\n');
  write(root, 'src/old.ts', 'export const a = 1;\nexport const b = 2;\nexport const c = 3;\n');
  commit(root, 'files');
  cli(root, ['add', '--type', 'gotcha', '--title', 'Payment note', '--paths', 'src/ödeme.ts', '--text', 'x']);
  cli(root, ['add', '--type', 'gotcha', '--title', 'Moved note', '--paths', 'src/old.ts', '--text', 'x']);
  write(root, 'src/ödeme.ts', 'export const pay = 2;\n');
  fs.renameSync(path.join(root, 'src/old.ts'), path.join(root, 'src/new.ts'));
  commit(root, 'change and move');

  const stale = cli(root, ['stale']);
  assert.match(stale.stdout, /Payment note/);
  assert.match(stale.stdout, /değişenler: src\/ödeme\.ts/);
  assert.match(stale.stdout, /Moved note/);
});

test('a note whose verification commit is gone is reported, not taken for fresh', () => {
  const root = gitRepo();
  cli(root, ['init']);
  cli(root, ['add', '--type', 'gotcha', '--title', 'Orphan note', '--paths', 'src/auth/**', '--text', 'x']);
  const note = path.join(root, '.legacies/memory/gotcha/orphan-note.md');
  fs.writeFileSync(note, fs.readFileSync(note, 'utf8').replace(/@[0-9a-f]+/, '@deadbeef'));

  assert.match(cli(root, ['stale']).stdout, /Orphan note[\s\S]*doğrulandığı commit bu repoda yok/);
  assert.match(cli(root, ['context']).stdout, /Orphan note.*⚠ doğrulanmalı \(doğrulandığı commit bu repoda yok\)/);
});

test('session context flags stale notes from every verification commit and shows paths as written', () => {
  const root = gitRepo();
  cli(root, ['init']);
  for (let i = 1; i <= 10; i += 1) {
    write(root, `src/f${i}.ts`, `export const v = ${i};\n`);
    commit(root, `add ${i}`);
    cli(root, ['add', '--type', 'gotcha', '--title', `Note ${i}`, '--paths', `src/f${i}.ts`, '--text', 'x']);
  }
  for (let i = 1; i <= 10; i += 1) write(root, `src/f${i}.ts`, 'export const v = 0;\n');
  commit(root, 'change all');
  write(root, 'README.md', '# changed\n');
  write(root, 'src/şema.ts', 'export {};\n');

  const context = cli(root, ['context']).stdout;
  assert.equal(context.match(/\[Note \d+\].*⚠ doğrulanmalı/g)?.length, 10);
  assert.match(context, /^ {5}M README\.md$/m, 'the first status line keeps its leading space');
  assert.match(context, /\?\? src\/şema\.ts/);
});

test('map finds a tracked file with a non-ASCII name', () => {
  const root = gitRepo();
  cli(root, ['init']);
  write(root, 'src/fatura-ödeme.ts', 'export const pay = 1;\n');
  commit(root, 'invoice');
  assert.match(cli(root, ['map', 'fatura ödeme']).stdout, /^- src\/fatura-ödeme\.ts$/m);
});

test('stale and index check notes from every verification commit', () => {
  const root = gitRepo();
  initMemory(root);
  for (let i = 1; i <= 9; i += 1) {
    run(root, 'git', ['commit', '--allow-empty', '-qm', `baseline ${i}`]);
    const note = cli(root, ['add', '--type', 'convention', '--title', `Auth note ${i}`, '--paths', 'src/auth/**', '--text', 'x']);
    assert.equal(note.status, 0, note.stderr);
  }

  write(root, 'src/auth/session.ts', 'export function getUserSession() { return 1; }\n');
  commit(root, 'change auth');

  const stale = cli(root, ['stale']);
  const index = cli(root, ['index']);
  assert.equal(stale.status, 0, stale.stderr);
  assert.equal(index.status, 0, index.stderr);
  assert.equal(stale.stdout.match(/^\- Auth note \d+/gm)?.length, 9);
  assert.match(index.stdout, /9 tanesi doğrulanmalı/);
});

test('handoff writes one card per session and --skip records the choice', () => {
  const root = gitRepo();
  initMemory(root);
  const a = cli(root, ['handoff'], { input: '## Hedef\nGiriş sayfası\n' });
  assert.equal(a.status, 0, a.stderr);
  const b = cli(root, ['handoff', '--text', '## Hedef\nGüncellendi']);
  assert.equal(b.status, 0, b.stderr);
  const cards = fs.readdirSync(path.join(root, '.legacies', 'sessions')).filter((f) => f.endsWith('.md'));
  assert.equal(cards.length, 1);
  assert.match(fs.readFileSync(path.join(root, '.legacies', 'sessions', cards[0]), 'utf8'), /Güncellendi/);
  assert.equal(cli(root, ['handoff', '--skip', 'typo']).status, 0);
  assert.equal(cli(root, ['handoff', '--text', '   ']).status, 2);
});

test('commands outside a memory project fail with a clear message', () => {
  const root = gitRepo();
  const res = cli(root, ['search', 'x']);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /legacies init/);
});

test('without a session id every day gets its own handoff card, and Codex sessions their own', () => {
  const root = gitRepo();
  const base = initMemory(root);
  const cards = () => fs.readdirSync(path.join(base, 'sessions')).filter((f) => f.endsWith('.md')).sort();
  const none = { CLAUDE_CODE_SESSION_ID: '', CLAUDE_SESSION_ID: '', CODEX_THREAD_ID: '' };
  assert.equal(cli(root, ['handoff', '--text', 'today'], { env: none }).status, 0);
  // Another day's card, under the name that day would have given it.
  const [today] = cards();
  const id = /-([A-Za-z0-9]+)\.md$/.exec(today)[1];
  const now = new Date();
  const digits = [now.getFullYear() % 100, now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('');
  assert.ok(id.includes(digits), `${id} names no day`);

  // Codex ids are UUIDv7: two sessions of the same minute share the first 8 digits.
  for (const [thread, text] of [['019b57a1-0001-7aaa-8bbb-1111aaaa2222', 'first'], ['019b57a1-9002-7ccc-8ddd-3333bbbb4444', 'second']]) {
    assert.equal(cli(root, ['handoff', '--text', text], { env: { ...none, CODEX_THREAD_ID: thread } }).status, 0);
  }
  assert.equal(cards().length, 3, cards().join(', '));
  assert.equal(cli(root, ['handoff', '--text', 'first again'], { env: { ...none, CODEX_THREAD_ID: '019b57a1-0001-7aaa-8bbb-1111aaaa2222' } }).status, 0);
  assert.equal(cards().length, 3);
});

test('search and the written index keep the mark of a stale note', () => {
  const root = gitRepo();
  const base = initMemory(root);
  cli(root, ['add', '--type', 'gotcha', '--title', 'Session helper', '--paths', 'src/auth/**', '--text', 'x']);
  assert.doesNotMatch(cli(root, ['search', 'session', 'helper']).stdout, /⚠/);
  write(root, 'src/auth/session.ts', 'export const changed = 1;\n');
  commit(root, 'change');
  assert.match(cli(root, ['search', 'session', 'helper']).stdout, /⚠ doğrulanmalı/);
  cli(root, ['add', '--type', 'howto', '--title', 'Unrelated', '--text', 'y']);
  const index = () => fs.readFileSync(path.join(base, 'memory', 'INDEX.md'), 'utf8');
  assert.match(index(), /Session helper.*⚠/);
  cli(root, ['verify', 'memory/gotcha/session-helper.md']);
  assert.doesNotMatch(index(), /⚠/);
});

test('verify accepts only the project card and Markdown notes in this memory', () => {
  const root = gitRepo();
  const base = initMemory(root);
  for (const name of ['config.json', 'STATE.md', 'state/log.md', 'memory/INDEX.md', 'memory/data.json', '../.legacies-old/file.md']) {
    const file = write(base, name, 'unchanged');
    const r = cli(root, ['verify', file]);
    assert.equal(r.status, 2, name);
    assert.equal(fs.readFileSync(file, 'utf8'), 'unchanged');
  }
  assert.equal(cli(root, ['verify', 'PROJECT.md']).status, 0);
  const file = write(base, 'memory/decision/one.md', 'my note');
  assert.equal(cli(root, ['verify', 'decision/one.md']).status, 0);
  assert.match(fs.readFileSync(file, 'utf8'), /verified:/);
  if (process.platform !== 'win32') {
    fs.symlinkSync(root, path.join(base, 'memory', 'link'), 'dir');
    assert.equal(cli(root, ['verify', 'memory/link/README.md']).status, 2);
    assert.equal(fs.readFileSync(path.join(root, 'README.md'), 'utf8'), '# demo\n');
  }
});
