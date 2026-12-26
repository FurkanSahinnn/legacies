// A linked git worktree is a second checkout of the same project, so it shares the main one's memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cli, commit, gitRepo, hook, initMemory, run, tempDir, write } from './helpers.mjs';

function linkedWorktree(main, { dir = path.join(tempDir('legacies-wt-'), 'feature-x'), branch = 'feature-x' } = {}) {
  run(main, 'git', ['worktree', 'add', '-q', '-b', branch, dir]);
  return dir;
}

function withMemory() {
  const main = gitRepo();
  const base = initMemory(main);
  cli(main, ['add', '--type', 'gotcha', '--title', 'getUserSession needs the server client', '--paths', 'src/auth/**', '--text', 'The browser client loses the session.']);
  return { main, base, posix: base.split(path.sep).join('/') };
}

const context = (res) => res.json?.hookSpecificOutput?.additionalContext || '';
const ledger = (base) => {
  const file = path.join(base, 'state', 'sessions', 'test-session-0001.jsonl');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
};

test('a session in a linked worktree starts with the project memory, with paths that open from there', () => {
  const { main, posix } = withMemory();
  for (const dir of [linkedWorktree(main), linkedWorktree(main, { dir: path.join(main, '.claude', 'worktrees', 'inner'), branch: 'inner' })]) {
    const text = context(hook(dir, 'session-start', { source: 'startup' }));
    assert.match(text, /getUserSession needs the server client/);
    assert.ok(text.includes(`(${posix}/memory/gotcha/`), text);
    assert.doesNotMatch(text, /henüz yerel hafıza yok/);
    assert.ok(!fs.existsSync(path.join(dir, '.legacies')));
    const prompt = context(hook(dir, 'user-prompt-submit', { prompt: 'why does getUserSession lose the session in the client' }));
    if (prompt.includes('needs the server client')) assert.ok(prompt.includes(`${posix}/memory/gotcha/`), prompt);
  }
});

test('the prompt context of a worktree finds the note and code only that worktree has', () => {
  const { main, posix } = withMemory();
  const dir = linkedWorktree(main);
  write(dir, 'src/billing/invoiceTotals.ts', 'export function invoiceTotals() { return 0; }\n');
  commit(dir, 'billing');
  const ask = (cwd, prompt) => context(hook(cwd, 'user-prompt-submit', { prompt, session_id: `s-${Math.random()}` }));
  assert.ok(ask(dir, 'getUserSession server client session').includes(`${posix}/memory/gotcha/`));
  assert.match(ask(dir, 'where are the billing invoice totals'), /src\/billing\/invoiceTotals\.ts/);
  assert.doesNotMatch(ask(main, 'where are the billing invoice totals'), /invoiceTotals\.ts/);
  assert.match(ask(dir, 'where are the billing invoice totals'), /src\/billing\/invoiceTotals\.ts/);
});

test('commands run in a worktree read and write the shared memory', () => {
  const { main, base, posix } = withMemory();
  const dir = linkedWorktree(main);
  const add = cli(dir, ['add', '--type', 'decision', '--title', 'Sessions live in Redis', '--paths', 'src/auth/**', '--text', 'x']);
  assert.equal(add.status, 0, add.stderr);
  const note = path.join(base, 'memory', 'decision', 'sessions-live-in-redis.md');
  assert.ok(fs.existsSync(note));
  assert.ok(add.stdout.includes(`${posix}/memory/decision/sessions-live-in-redis.md`), add.stdout);
  const search = cli(dir, ['search', 'Redis', 'sessions']).stdout;
  assert.ok(search.includes(`${posix}/memory/decision/sessions-live-in-redis.md`), search);
  assert.equal(cli(dir, ['handoff', '--text', 'done']).status, 0);
  assert.equal(fs.readdirSync(path.join(base, 'sessions')).filter((f) => f.endsWith('.md')).length, 1);
  // Verified and checked against the worktree's own commits, not the main checkout's.
  write(dir, 'src/auth/session.ts', 'export function getUserSession() { return 1; }\n');
  commit(dir, 'change');
  const stale = cli(dir, ['stale']).stdout;
  assert.ok(stale.includes(`${posix}/memory/decision/sessions-live-in-redis.md`), stale);
  assert.match(cli(main, ['stale']).stdout, /Bayat not yok/);
  assert.equal(cli(dir, ['verify', '.legacies/memory/decision/sessions-live-in-redis.md']).status, 0);
  assert.ok(fs.readFileSync(note, 'utf8').includes(run(dir, 'git', ['rev-parse', '--short=8', 'HEAD'])));
});

test('init in a worktree sets the memory up in the main checkout, where it outlives the worktree', () => {
  const main = gitRepo();
  const dir = linkedWorktree(main);
  const data = tempDir('legacies-data-');
  const res = cli(dir, ['init'], { pluginData: data });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(fs.existsSync(path.join(main, '.legacies', 'PROJECT.md')));
  assert.ok(!fs.existsSync(path.join(dir, '.legacies')));
  assert.ok(res.stdout.includes(path.join(main, '.legacies')), res.stdout);
  assert.match(fs.readFileSync(path.join(main, '.legacies', 'PROJECT.md'), 'utf8'), new RegExp(`^# ${path.basename(main)}$`, 'm'));
  assert.equal(run(main, 'git', ['status', '--porcelain']), '');
  // The uninstaller offers the memories in this registry for deletion.
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(data, 'projects.json'), 'utf8')).projects), [main]);
  assert.match(cli(dir, ['doctor']).stdout, /Git'ten gizli: evet/);
});

test('the setup hint comes once per repository, not once per worktree', () => {
  const main = gitRepo();
  const pluginData = tempDir('legacies-data-');
  const start = (cwd) => context(hook(cwd, 'session-start', { source: 'startup' }, { pluginData }));
  assert.match(start(main), /henüz yerel hafıza yok/);
  assert.equal(start(linkedWorktree(main)), '');
});

test('a worktree that has its own memory keeps it', () => {
  const { main } = withMemory();
  const dir = linkedWorktree(main);
  fs.mkdirSync(path.join(dir, '.legacies', 'memory'), { recursive: true });
  cli(dir, ['add', '--type', 'howto', '--title', 'Only here', '--text', 'x']);
  assert.ok(fs.existsSync(path.join(dir, '.legacies', 'memory', 'howto', 'only-here.md')));
  assert.match(cli(dir, ['search', 'getUserSession']).stdout, /eşleşme yok/);
});

test('a submodule is a project of its own, not a worktree of its parent', () => {
  const { main } = withMemory();
  const other = gitRepo();
  run(main, 'git', ['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', other, 'vendor/other']);
  const res = cli(path.join(main, 'vendor', 'other'), ['search', 'getUserSession']);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /\.legacies\/ yok/);
});

test('edits in a worktree and in the main checkout count once, in the one shared memory', () => {
  const { main, base } = withMemory();
  const dir = linkedWorktree(main);
  const pluginData = tempDir('legacies-data-');
  const edit = (file) => hook(dir, 'post-tool-use', { tool_name: 'Edit', tool_input: { file_path: file } }, { pluginData });
  hook(dir, 'session-start', { source: 'startup' }, { pluginData });
  for (const f of ['a.ts', 'b.ts', 'c.ts']) edit(path.join(dir, 'src', f));
  edit(path.join(main, 'src', 'main-only.ts'));
  edit(path.join(base, 'STATE.md'));
  const events = ledger(base);
  assert.deepEqual(
    events.filter((e) => e.kind.startsWith('edit')).map((e) => [e.kind, e.file]),
    [['edit', 'src/a.ts'], ['edit', 'src/b.ts'], ['edit', 'src/c.ts'], ['edit', path.join(main, 'src', 'main-only.ts').split(path.sep).join('/')]],
  );
  const stop = hook(dir, 'stop', { harness: 'claude' }, { pluginData });
  const reason = context(stop) || stop.json?.reason || '';
  assert.match(reason, /4 dosya değişti/);
  assert.doesNotMatch(reason, /başka projelerde/);
  assert.equal(ledger(base).filter((e) => e.kind === 'reminder').length, 1);
  hook(dir, 'session-end', {}, { pluginData });
  assert.equal(fs.readdirSync(path.join(base, 'sessions')).filter((f) => f.endsWith('.md')).length, 1);
});

test('adding a worktree of the same project does not brief its memory a second time', () => {
  const { main } = withMemory();
  const dir = linkedWorktree(main);
  const pluginData = tempDir('legacies-data-');
  const res = hook(main, 'directory-added', { directory: dir }, { pluginData });
  assert.doesNotMatch(res.json.systemMessage, /başka bir proje|hafızası yok/);
  const prompt = context(hook(main, 'user-prompt-submit', { prompt: 'getUserSession server client session' }, { pluginData }));
  assert.equal(prompt.split('getUserSession needs the server client').length - 1, 1, prompt);
  const all = cli(main, ['search', 'getUserSession', '--all'], { pluginData }).stdout;
  assert.equal(all.split('getUserSession needs the server client').length - 1, 1, all);
});

test('a worktree belongs to the workspaces of its project', () => {
  const { main } = withMemory();
  const dir = linkedWorktree(main);
  const env = { CLAUDE_CONFIG_DIR: tempDir('legacies-config-') };
  const other = gitRepo();
  assert.equal(cli(main, ['workspace', 'add', 'shop', main, other], { env }).status, 0);
  const text = context(hook(dir, 'session-start', { source: 'startup' }, { env }));
  assert.match(text, /"shop" çalışma alanında/);
  assert.match(text, /\(bu oturumun projesi\)/);
});

test('the multi-agent settings of a project hold in its worktrees', () => {
  const { main } = withMemory();
  const dir = linkedWorktree(main);
  const env = { CLAUDE_CONFIG_DIR: tempDir('legacies-config-') };
  assert.equal(cli(main, ['multiagent', 'on'], { env }).status, 0);
  const rules = (cwd) => /Agent aracıyla/.test(context(hook(cwd, 'session-start', { source: 'startup', harness: 'claude' }, { env })));
  assert.equal(rules(main), true);
  assert.equal(rules(dir), true);
});

test('doctor sees the plugin that a worktree gets from the main checkout', () => {
  const { main, base } = withMemory();
  const dir = linkedWorktree(main);
  write(main, '.claude/settings.local.json', JSON.stringify({ enabledPlugins: { 'legacies@legacies': true } }));
  const text = cli(dir, ['doctor']).stdout;
  assert.match(text, /Eklenti \(bu proje\): açık/);
  assert.ok(text.includes(`Hafıza: ${base} (`), text);
});

test('caches of a removed worktree go when a later session ends', () => {
  const { main, base } = withMemory();
  const dir = linkedWorktree(main);
  hook(dir, 'user-prompt-submit', { prompt: 'where is getUserSession defined' });
  const caches = path.join(base, 'state', 'worktrees');
  assert.equal(fs.readdirSync(caches).length, 1);
  hook(main, 'session-end');
  assert.equal(fs.readdirSync(caches).length, 1);
  run(main, 'git', ['worktree', 'remove', '--force', dir]);
  hook(main, 'session-end');
  assert.equal(fs.readdirSync(caches).length, 0);
});

test('the code graph is built from the main checkout, also for a session in a worktree', async () => {
  const { main, base } = withMemory();
  const dir = linkedWorktree(main);
  const log = path.join(tempDir(), 'cwd.txt');
  const fake = write(tempDir(), 'graphify.mjs', `import fs from 'node:fs'; import path from 'node:path';
fs.appendFileSync(${JSON.stringify(log)}, process.cwd() + '\\n');
fs.mkdirSync(process.env.GRAPHIFY_OUT, { recursive: true });
fs.writeFileSync(path.join(process.env.GRAPHIFY_OUT, 'graph.json'), JSON.stringify({ nodes: [{ id: 'a', label: 'getUserSession()', file_type: 'code', source_file: 'src/auth/session.ts', source_location: 'L1' }], links: [] }));
`);
  const env = { LEGACIES_GRAPHIFY_BIN: fake };
  const res = cli(dir, ['graph', 'build'], { env });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(fs.readFileSync(log, 'utf8').trim(), main);
  assert.ok(fs.existsSync(path.join(base, 'graph', 'graph.json')));
  assert.match(cli(dir, ['map', 'getUserSession'], { env }).stdout, /src\/auth\/session\.ts:/);
  // An edit in the worktree changes nothing the graph describes.
  const pluginData = tempDir('legacies-data-');
  hook(dir, 'post-tool-use', { tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'src', 'x.ts') } }, { env, pluginData });
  hook(dir, 'stop', {}, { env, pluginData });
  assert.equal(ledger(base).some((e) => e.kind === 'graph-update'), false);
});
