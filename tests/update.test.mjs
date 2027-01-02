import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { planCodexHooks } from '../scripts/lib/codex.mjs';
import { readCodexConfig } from '../scripts/lib/codexplugins.mjs';
import { GRAPHIFY_SPEC, GRAPHIFY_VERSION } from '../scripts/lib/graphify.mjs';
import { installRules, projectRulesDir, syncPackRules } from '../scripts/lib/rules.mjs';
import { cli, commit, gitRepo, run, tempDir, write } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'scripts', 'legacies.mjs');
const FAKE = path.join(ROOT, 'tests', 'fixtures', 'fake-claude.mjs');
const FAKE_CODEX = path.join(ROOT, 'tests', 'fixtures', 'fake-codex.mjs');
const FAKE_UV = path.join(ROOT, 'tests', 'fixtures', 'fake-uv.mjs');
const FAKE_GRAPHIFY = path.join(ROOT, 'tests', 'fixtures', 'fake-graphify.mjs');
// What a copy of legacies needs for its CLI, its rules, its skills, two packs and the OpenCode entry.
const COPIED = ['.gitattributes', '.claude-plugin', '.codex-plugin', 'scripts', 'rules', 'skills', 'opencode', 'packs/react', 'packs/redis'];
const CORE_RULE = '.claude/rules/legacies-common-core.md';

const git = (cwd, ...args) => run(cwd, 'git', args);
const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const newRule = (text) => `${text}\nNEW RULE FROM UPSTREAM\n`;

function identity(dir) {
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'Test');
}

function copyOfThisCheckout(dir) {
  for (const rel of COPIED) fs.cpSync(path.join(ROOT, rel), path.join(dir, rel), { recursive: true });
  return dir;
}

// The first published commit, made once from this checkout's files; every test clones it.
let seedRepo = null;
function seed() {
  if (seedRepo) return seedRepo;
  const dir = tempDir('legacies-seed-');
  git(dir, 'init', '-q', '-b', 'main');
  identity(dir);
  commit(copyOfThisCheckout(dir), 'v1');
  seedRepo = dir;
  return dir;
}

// A published legacies: a bare repository stands in for GitHub, one clone publishes to it, and `loaded`
// is the clone Claude Code loads. Nothing leaves this machine.
function published() {
  const base = tempDir('legacies-published-');
  const remote = path.join(base, 'remote.git');
  git(base, 'clone', '-q', '--bare', seed(), remote);
  const [publisher, loaded] = ['publisher', 'legacies'].map((name) => {
    const dir = path.join(base, name);
    git(base, 'clone', '-q', remote, dir);
    identity(dir);
    return dir;
  });
  return {
    publisher,
    loaded,
    script: path.join(loaded, 'scripts', 'legacies.mjs'),
    head: (dir = loaded) => git(dir, 'rev-parse', 'HEAD'),
    publish(rel, change, message = 'update') {
      write(publisher, rel, change(fs.readFileSync(path.join(publisher, rel), 'utf8')));
      commit(publisher, message);
      git(publisher, 'push', '-q');
    },
  };
}

// A throwaway home whose Claude Code loads legacies from `loaded`. `claude` is a fake that records every
// call, so a test can prove the update never ran one.
function sandbox(loaded) {
  const home = tempDir('legacies-home-');
  const config = path.join(home, '.claude');
  const stateFile = path.join(home, 'fake-claude.json');
  fs.mkdirSync(config, { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify({ plugins: [], marketplaces: [], calls: [] }));
  if (loaded) write(config, 'plugins/known_marketplaces.json', JSON.stringify({ legacies: { source: { source: 'directory', path: loaded }, installLocation: loaded } }));
  const env = {
    ...process.env,
    CLAUDE_CONFIG_DIR: config,
    CLAUDE_PLUGIN_DATA: path.join(config, 'plugins', 'data', 'legacies-legacies'),
    CLAUDE_CODE_SESSION_ID: 'test-session-0001',
    CODEX_HOME: path.join(home, '.codex'),
    LEGACIES_BIN_DIR: path.join(home, 'bin'),
    LEGACIES_CLAUDE_BIN: FAKE,
    LEGACIES_CODEX_BIN: '__none__',
    LEGACIES_OPENCODE_BIN: '__none__',
    LEGACIES_UV_BIN: FAKE_UV,
    LEGACIES_GRAPHIFY_BIN: '__none__',
    FAKE_UV_LOG: path.join(home, 'uv-calls.jsonl'),
    FAKE_CLAUDE_STATE: stateFile,
    NO_COLOR: '1',
  };
  const scopes = [];
  return {
    home,
    env,
    // This checkout's CLI by default: the copy the command runs from is not the copy Claude Code loads.
    update: (args, script = CLI) => spawnSync(process.execPath, [script, 'update', ...args, '--no-anim'], { cwd: home, env, encoding: 'utf8' }),
    legacies: (script, args, cwd) => {
      const res = spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: 'utf8' });
      if (res.status !== 0) throw new Error(`legacies ${args.join(' ')}: ${res.stdout}${res.stderr}`);
      return res;
    },
    // The installer's manifest, as setup leaves it for each project it installed into.
    register: (root) => {
      scopes.push({ scope: 'local', projectRoot: root });
      write(config, 'legacies-install.json', JSON.stringify({ scopes }));
    },
    claudeCalls: () => JSON.parse(fs.readFileSync(stateFile, 'utf8')).calls,
    uvCalls: () => (fs.existsSync(env.FAKE_UV_LOG) ? fs.readFileSync(env.FAKE_UV_LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []),
  };
}

// A registered project with memory and the core rules from `pluginRoot`, both hidden from git as
// legacies hides them.
function project(s, pluginRoot) {
  const root = gitRepo();
  write(root, '.legacies/PROJECT.md', '# demo\n');
  fs.appendFileSync(path.join(root, '.git', 'info', 'exclude'), '/.legacies/\n');
  if (pluginRoot) installRules(pluginRoot, projectRulesDir(root), { projectRoot: root });
  s.register(root);
  return root;
}

// Wrapping cuts a long path anywhere, so text that holds one is compared without its spaces.
const holds = (text, part) => text.replace(/\s/g, '').includes(part.replace(/\s/g, ''));

// The summary box wraps long lines; this reads its text as one paragraph.
const boxed = (stdout) =>
  stdout
    .split('\n')
    .map((line) => /^\s+[│|] (.*?)\s*[│|]$/.exec(line)?.[1])
    .filter((line) => line != null)
    .join(' ')
    .replace(/\s+/g, ' ');

test('update pulls the copy Claude Code loads, not the one it runs from, and refreshes the rules with the pulled text', () => {
  const p = published();
  const s = sandbox(p.loaded);
  const root = project(s, p.loaded);
  syncPackRules(p.loaded, root, ['react']);
  const memory = read(root, '.legacies/PROJECT.md');
  // A launcher of the loaded copy in an older form: the refresh writes the current one.
  const forward = p.script.replace(/\\/g, '/');
  write(s.env.LEGACIES_BIN_DIR, 'legacies', `#!/bin/sh\nnode "${forward}" "$@"\n`);
  if (process.platform === 'win32') write(s.env.LEGACIES_BIN_DIR, 'legacies.cmd', `node "${p.script}" %*\r\n`);
  p.publish('rules/common/core.md', newRule);
  p.publish('packs/react/rules/react-react.md', newRule);

  const r = s.update(['--yes']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Bu komut başka bir kopyadan çalışıyor/);
  assert.match(r.stdout, /git pull --ff-only: main ← origin\/main · 2 commit/);
  assert.equal(p.head(), p.head(p.publisher), 'the loaded copy is fast-forwarded to the published commit');
  assert.match(read(root, CORE_RULE), /NEW RULE FROM UPSTREAM/);
  assert.match(read(root, '.claude/rules/legacies-react-react.md'), /NEW RULE FROM UPSTREAM/, 'the pack rules too');
  assert.match(read(s.env.LEGACIES_BIN_DIR, 'legacies'), /^#!\/bin\/sh\nexec node /);
  if (process.platform === 'win32') assert.match(read(s.env.LEGACIES_BIN_DIR, 'legacies.cmd'), /^@echo off/);
  assert.equal(git(root, 'status', '--porcelain'), '', 'the refreshed rules stay out of git');
  assert.equal(read(root, '.legacies/PROJECT.md'), memory, 'project memory is untouched');
  assert.deepEqual(s.claudeCalls(), [], 'no plugin is installed, enabled or disabled');
  assert.match(r.stdout.trimEnd().split('\n').slice(-3).join('\n'), /\/reload-plugins/, 'it ends with the reload reminder');
});

test('update refreshes the rules of one pack next to committed rules of another', () => {
  const p = published();
  const s = sandbox(p.loaded);
  const root = project(s, p.loaded);
  const publishNew = (rel) => {
    write(p.publisher, rel, '# New file\n');
    commit(p.publisher, rel);
    git(p.publisher, 'push', '-q');
  };
  publishNew('packs/go/rules/go.md');
  git(p.loaded, 'pull', '-q');
  syncPackRules(p.loaded, root, ['react', 'go']);
  git(root, 'add', '-f', '.claude/rules/legacies-react-react.md', '.claude/rules/legacies-react-testing.md', '.claude/rules/.legacies-pack-rules.json');
  commit(root, 'react rules');
  p.publish('packs/go/rules/go.md', newRule);
  p.publish('packs/react/rules/react-react.md', newRule);
  publishNew('packs/react/rules/react-new.md');
  const r = s.update(['--yes']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(read(root, '.claude/rules/legacies-go.md'), /NEW RULE FROM UPSTREAM/);
  assert.match(boxed(r.stdout), /paket kuralları \(react\): git'te takip ediliyor/);
  assert.equal(git(root, 'status', '--porcelain', '-uall'), '', 'nothing of the committed pack changes, and no file is added to it');
  const again = s.update([]);
  assert.doesNotMatch(again.stdout, /Her şey güncel|Güncelleme başlasın mı/);
  assert.match(boxed(again.stdout), /paket kuralları \(react\): git'te takip ediliyor/);
});

test('the refresh runs the pulled code, not the code the update started with', () => {
  const p = published();
  const s = sandbox(p.loaded);
  // legacies' own graphify is at the version this code pins; the published commit pins another one.
  Object.assign(s.env, { LEGACIES_GRAPHIFY_BIN: FAKE_GRAPHIFY, FAKE_GRAPHIFY_VERSION: GRAPHIFY_VERSION });
  p.publish('scripts/lib/graphify.mjs', (text) => text.replace(`GRAPHIFY_VERSION = '${GRAPHIFY_VERSION}'`, "GRAPHIFY_VERSION = '9.9.9'"));

  const r = s.update(['--yes']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const spec = GRAPHIFY_SPEC.replace(GRAPHIFY_VERSION, '9.9.9');
  assert.deepEqual(s.uvCalls().map((c) => c.args), [['tool', 'install', '--force', spec]]);
  assert.equal(path.resolve(s.uvCalls()[0].toolDir), path.join(s.env.CLAUDE_PLUGIN_DATA, 'graphify', 'tools'));
});

test('--dry-run, and a run without --yes and without a keyboard, show the plan and change nothing', () => {
  const p = published();
  const s = sandbox(p.loaded);
  const root = project(s, p.loaded);
  const before = p.head();
  p.publish('rules/common/core.md', newRule);

  const dry = s.update(['--dry-run']);
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /git pull --ff-only/);
  assert.ok(dry.stdout.includes(`${root} · kodlama kuralları`), dry.stdout);
  assert.match(dry.stdout, /Deneme modu/);
  const unasked = s.update([]);
  assert.equal(unasked.status, 1, unasked.stdout + unasked.stderr);
  assert.match(unasked.stdout, /Vazgeçildi; hiçbir şey değiştirilmedi\. Sormadan uygulamak için --yes ekle/);
  assert.equal(p.head(), before);
  assert.doesNotMatch(read(root, CORE_RULE), /NEW RULE FROM UPSTREAM/);
});

test('update refuses a dirty tree, a detached HEAD, a branch without upstream and a diverged branch, and changes nothing', () => {
  const p = published();
  const s = sandbox(p.loaded);
  const root = project(s, p.loaded);
  p.publish('rules/common/core.md', newRule);
  const rule = read(root, CORE_RULE);
  const cases = [
    {
      why: /commit'lenmemiş değişiklikler var: M rules\/common\/testing\.md/,
      setup: () => fs.appendFileSync(path.join(p.loaded, 'rules', 'common', 'testing.md'), 'local edit\n'),
      after: () => {
        assert.match(read(p.loaded, 'rules/common/testing.md'), /local edit/, 'the local edit is kept');
        git(p.loaded, 'checkout', '--', 'rules/common/testing.md');
      },
    },
    { why: /detached HEAD/, setup: () => git(p.loaded, 'checkout', '-q', '--detach'), after: () => git(p.loaded, 'checkout', '-q', 'main') },
    { why: /"main" dalının upstream'i yok/, setup: () => git(p.loaded, 'branch', '-q', '--unset-upstream'), after: () => git(p.loaded, 'branch', '-q', '--set-upstream-to', 'origin/main') },
    {
      why: /main ile origin\/main ayrışmış: 1 yerel, 1 uzak commit/,
      setup: () => {
        write(p.loaded, 'LOCAL.md', 'mine\n');
        commit(p.loaded, 'local work');
      },
      after: () => assert.equal(git(p.loaded, 'log', '-1', '--format=%s'), 'local work', 'the local commit stays where it was'),
    },
  ];
  for (const c of cases) {
    c.setup();
    const before = p.head();
    const r = s.update(['--yes']);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, c.why);
    assert.match(r.stdout, /Hiçbir şey değiştirilmedi/);
    assert.equal(p.head(), before);
    assert.equal(read(root, CORE_RULE), rule, 'no project is refreshed');
    c.after();
  }
  assert.equal(git(p.loaded, 'stash', 'list'), '', 'nothing is stashed');
});

test('update with nothing to pull and nothing that differs says so and asks nothing', () => {
  const p = published();
  const s = sandbox(p.loaded);
  const root = project(s, p.loaded);
  const before = fs.statSync(path.join(root, CORE_RULE)).mtimeMs;
  const r = s.update([]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Her şey güncel/);
  assert.match(r.stdout, /1 projede kurallar ve adaptörler güncel/);
  assert.doesNotMatch(r.stdout, /Güncelleme başlasın mı/);
  assert.equal(fs.statSync(path.join(root, CORE_RULE)).mtimeMs, before, 'the rule file is not rewritten');
});

test('update refreshes only what each project has, and leaves committed rules and hooks of another copy alone', () => {
  const p = published();
  const s = sandbox(p.loaded);
  fs.mkdirSync(s.env.CODEX_HOME, { recursive: true });
  const rulesOnly = project(s, p.loaded);
  const memoryOnly = project(s, null);
  // Codex hooks set up by the loaded copy's own command, then made stale: one event's hook is gone.
  const withCodex = gitRepo();
  s.legacies(p.script, ['codex', 'install'], withCodex);
  const hooksFile = path.join(withCodex, '.codex', 'hooks.json');
  const stale = JSON.parse(fs.readFileSync(hooksFile, 'utf8'));
  delete stale.hooks.SessionEnd;
  fs.writeFileSync(hooksFile, JSON.stringify(stale));
  const withOpenCode = gitRepo();
  s.legacies(p.script, ['opencode', 'install'], withOpenCode);
  const committed = project(s, p.loaded);
  git(committed, 'add', '-f', '.claude/rules');
  commit(committed, 'share the rules with the team');
  const committedRule = read(committed, CORE_RULE);
  const otherCopy = project(s, null);
  const elsewhere = path.join(tempDir(), 'other', 'scripts', 'legacies.mjs');
  const otherHooks = `${JSON.stringify(planCodexHooks({}, elsewhere), null, 2)}\n`;
  write(otherCopy, '.codex/hooks.json', otherHooks);
  const gone = path.join(tempDir(), 'deleted-project');
  s.register(gone);
  p.publish('rules/common/core.md', newRule);

  const r = s.update(['--yes']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(read(rulesOnly, CORE_RULE), /NEW RULE FROM UPSTREAM/);
  assert.ok(JSON.parse(fs.readFileSync(hooksFile, 'utf8')).hooks.SessionEnd, 'the stale Codex hooks are refreshed');
  // The OpenCode loader already matches what the pulled copy would write, so it is not a step.
  assert.match(r.stdout, /[✔+] 2\/2 /); // "+" is the sign in a plain Windows console
  assert.doesNotMatch(r.stdout, /OpenCode adaptörü · tazelendi/);
  assert.ok(!fs.existsSync(path.join(withOpenCode, '.codex')) && !fs.existsSync(path.join(withOpenCode, '.claude')), 'only its adapter');
  assert.ok(!fs.existsSync(path.join(rulesOnly, '.codex')), 'no Codex hooks where there were none');
  assert.ok(!fs.existsSync(path.join(rulesOnly, '.opencode')), 'no OpenCode adapter where there was none');
  assert.ok(!fs.existsSync(path.join(withCodex, '.claude')), 'no rules where there were none');
  assert.ok(!fs.existsSync(path.join(memoryOnly, '.claude')), 'nothing added to a project with memory only');
  assert.ok(!fs.existsSync(path.join(s.home, 'bin')), 'no launcher where there was none');
  assert.deepEqual(s.uvCalls(), [], 'no graphify where there was none');
  assert.equal(read(committed, CORE_RULE), committedRule, 'a tracked file is never written');
  assert.equal(read(otherCopy, '.codex/hooks.json'), otherHooks, 'hooks that run another copy are not moved');
  for (const root of [rulesOnly, memoryOnly, withCodex, committed]) assert.equal(git(root, 'status', '--porcelain'), '', root);
  assert.ok(r.stdout.includes(`${otherCopy} · Codex hook'ları: dokunulmaz · başka bir kopyayı çalıştırıyor: ${elsewhere}`), r.stdout);
  const summary = boxed(r.stdout);
  assert.ok(holds(summary, `Elle bakılacaklar (legacies bunlara dokunmadı): - ${committed} · kodlama kuralları: git'te takip ediliyor: .claude/rules/legacies-common`), summary);
  assert.ok(holds(summary, `- ${otherCopy} · Codex hook'ları: başka bir kopyayı çalıştırıyor:`), summary);
  assert.match(summary, /codex install/);
  assert.ok(holds(summary, `Klasörü olmayan 1 proje atlandı: ${gone}`), summary);
  assert.deepEqual(s.claudeCalls(), []);
});

test('one project failing does not stop the others, and the summary says which failed', () => {
  const p = published();
  const s = sandbox(p.loaded);
  const broken = project(s, p.loaded);
  // A folder where a rule file should be: writing that rule fails.
  fs.rmSync(path.join(broken, CORE_RULE));
  fs.mkdirSync(path.join(broken, CORE_RULE));
  const healthy = project(s, p.loaded);
  p.publish('rules/common/core.md', newRule);

  const r = s.update(['--yes']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(read(healthy, CORE_RULE), /NEW RULE FROM UPSTREAM/);
  const summary = boxed(r.stdout);
  assert.match(summary, /Güncelleme kısmen tamamlandı|1\/2 adım tamamlandı/);
  assert.ok(holds(summary, `Başarısız (diğerleri yine de yapıldı): - ${broken} · kodlama kuralları:`), summary);
  assert.match(summary, /\/reload-plugins/);
});

test('a pulled copy older than legacies update leaves the projects to legacies setup and says which', () => {
  const p = published();
  const s = sandbox(p.loaded);
  const root = project(s, p.loaded);
  fs.rmSync(path.join(p.publisher, 'scripts', 'lib', 'update.mjs'));
  p.publish('rules/common/core.md', newRule, 'an old release');

  const r = s.update(['--yes']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(p.head(), p.head(p.publisher));
  const summary = boxed(r.stdout);
  assert.ok(holds(summary, `legacies setup çalıştır: - ${root}`), summary);
  assert.match(summary, /\/reload-plugins/);
  assert.doesNotMatch(read(root, CORE_RULE), /NEW RULE FROM UPSTREAM/);
});

test('without a marketplace entry the update takes the copy it runs from, and an up-to-date copy is only refreshed', () => {
  const p = published();
  const s = sandbox(null);
  const root = project(s, p.loaded);
  fs.appendFileSync(path.join(root, CORE_RULE), 'edited by hand\n');

  const r = s.update(['--yes'], p.script);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Claude Code'da legacies marketplace kaydı yok/);
  assert.match(r.stdout, /Kopya güncel: main = origin\/main/);
  assert.equal(read(root, CORE_RULE), read(p.loaded, 'rules/common/core.md'), 'the rule is rewritten from the copy');
});

test('a copy that is not a git checkout is not pulled; --no-pull only refreshes', () => {
  const copy = copyOfThisCheckout(path.join(tempDir('legacies-plain-'), 'legacies'));
  const s = sandbox(copy);
  const root = project(s, copy);
  fs.appendFileSync(path.join(copy, 'rules', 'common', 'core.md'), 'NEW RULE FROM UPSTREAM\n');

  const refused = s.update(['--yes']);
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  assert.match(refused.stdout, /git deposu değil/);
  assert.doesNotMatch(read(root, CORE_RULE), /NEW RULE FROM UPSTREAM/);
  const r = s.update(['--yes', '--no-pull']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(read(root, CORE_RULE), /NEW RULE FROM UPSTREAM/);
});

test('a copy Claude Code loads from a git address is left to Claude Code, with both commands that update it', () => {
  const s = sandbox();
  write(s.env.CLAUDE_CONFIG_DIR, 'plugins/known_marketplaces.json', JSON.stringify({ legacies: { source: { source: 'git', url: 'https://example.com/legacies.git' } } }));
  const r = s.update(['--yes']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const summary = boxed(r.stdout);
  assert.ok(holds(summary, 'claude plugin marketplace update legacies'), summary);
  assert.ok(holds(summary, 'claude plugin update legacies@legacies --scope local'), summary);
  assert.match(summary, /Hiçbir şey değiştirilmedi/);
  assert.deepEqual(s.claudeCalls(), []);
});

test('update refuses an unknown flag instead of ignoring it', () => {
  const res = cli(gitRepo(), ['update', '--dryrun']);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /Kullanım: legacies update/);
});

test('a marketplace registered through a link to this copy is this copy', { skip: process.platform === 'win32' && 'links need extra rights there' }, () => {
  const p = published();
  const link = path.join(tempDir(), 'legacies');
  fs.symlinkSync(p.loaded, link);
  const s = sandbox(link);
  fs.mkdirSync(s.env.CODEX_HOME, { recursive: true });
  s.legacies(p.script, ['codex', 'install'], project(s, p.loaded));
  write(s.env.LEGACIES_BIN_DIR, 'legacies', `#!/bin/sh\nnode "${p.script}" "$@"\n`);
  const r = s.update(['--yes'], p.script);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /başka bir kopya/);
  assert.match(read(s.env.LEGACIES_BIN_DIR, 'legacies'), /exec node /, 'its launcher is refreshed');
});

test('a pull that an untracked file blocks names that file', () => {
  const p = published();
  const s = sandbox(p.loaded);
  write(p.publisher, 'NEW.md', 'published\n');
  commit(p.publisher, 'one more file');
  git(p.publisher, 'push', '-q');
  write(p.loaded, 'NEW.md', 'mine\n');
  const before = p.head();
  const r = s.update(['--yes']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /NEW\.md/);
  assert.equal(p.head(), before);
  assert.equal(read(p.loaded, 'NEW.md'), 'mine\n');
});

test('a copy with commits of its own is not called the same as its upstream', () => {
  const p = published();
  const s = sandbox(p.loaded);
  write(p.loaded, 'LOCAL.md', 'mine\n');
  commit(p.loaded, 'local work');
  const r = s.update([]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(boxed(r.stdout), /origin\/main'den çekilecek bir şey yok/);
  assert.doesNotMatch(r.stdout, /main = origin\/main|ile aynı/);
});

// Codex with legacies' marketplace in `folder` and these plugins added by the fake CLI; the ones in `off`
// were turned off afterwards. Returns what the tests look at.
function codexWith(s, folder, plugins, off = []) {
  Object.assign(s.env, { LEGACIES_CODEX_BIN: FAKE_CODEX, FAKE_CODEX_LOG: path.join(s.home, 'codex.log') });
  const config = path.join(s.env.CODEX_HOME, 'config.toml');
  write(s.env.CODEX_HOME, 'config.toml', `model = "gpt-6.3-astra"\n\n[marketplaces.legacies]\nsource_type = "local"\nsource = '${folder}'\n`);
  for (const name of plugins) assert.equal(spawnSync(process.execPath, [FAKE_CODEX, 'plugin', 'add', `${name}@legacies`], { env: s.env }).status, 0);
  const edit = (change) => fs.writeFileSync(config, change(fs.readFileSync(config, 'utf8')));
  for (const name of off) edit((text) => text.replace(`"${name}@legacies"]\nenabled = true`, `"${name}@legacies"]\nenabled = false`));
  fs.writeFileSync(s.env.FAKE_CODEX_LOG, '');
  return {
    edit,
    config: () => fs.readFileSync(config, 'utf8'),
    calls: () => fs.readFileSync(s.env.FAKE_CODEX_LOG, 'utf8').split('\n').filter(Boolean),
    cached(name, rel) {
      const dir = path.join(s.env.CODEX_HOME, 'plugins', 'cache', 'legacies', name);
      return read(path.join(dir, fs.readdirSync(dir)[0]), rel);
    },
  };
}
const REACT_SKILL = 'skills/react-patterns/SKILL.md';

test('update copies the pulled skills into Codex for the plugins that are on, and leaves one that is off', () => {
  const p = published();
  const s = sandbox(p.loaded);
  const codex = codexWith(s, p.loaded, ['legacies', 'legacies-react', 'legacies-redis'], ['legacies-redis']);
  p.publish('skills/recall/SKILL.md', newRule);
  // The version stays the same here: the files decide, not the number.
  p.publish(`packs/react/${REACT_SKILL}`, newRule);

  const r = s.update(['--yes']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(codex.cached('legacies', 'skills/recall/SKILL.md'), /NEW RULE FROM UPSTREAM/);
  assert.match(codex.cached('legacies-react', REACT_SKILL), /NEW RULE FROM UPSTREAM/);
  assert.deepEqual(codex.calls(), ['plugin add legacies@legacies', 'plugin add legacies-react@legacies']);
  assert.match(codex.config(), /"legacies-redis@legacies"\]\nenabled = false/, 'a plugin that is off stays off');
  assert.match(boxed(r.stdout), /Codex oturumlarını yeniden aç/);
  assert.deepEqual(s.claudeCalls(), []);

  const again = s.update(['--yes']);
  assert.match(again.stdout, /Her şey güncel/);
  assert.equal(codex.calls().length, 2, 'nothing is copied twice');
});

test('a Codex plugin that cannot be copied is reported and does not stop the next one', () => {
  const p = published();
  const s = sandbox(p.loaded);
  const codex = codexWith(s, p.loaded, ['legacies', 'legacies-react']);
  s.env.FAKE_CODEX_FAIL = 'legacies';
  p.publish('skills/recall/SKILL.md', newRule);
  p.publish(`packs/react/${REACT_SKILL}`, newRule);

  const r = s.update(['--yes']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(codex.cached('legacies-react', REACT_SKILL), /NEW RULE FROM UPSTREAM/);
  assert.ok(holds(boxed(r.stdout), "- Codex plugin'i legacies: Error: could not add legacies"), r.stdout);
});

test('a stale Codex plugin that update cannot renew comes with the commands that do', () => {
  const p = published();
  const s = sandbox(p.loaded);
  const codex = codexWith(s, p.loaded, ['legacies']);
  const original = codex.config();
  fs.appendFileSync(path.join(p.loaded, 'skills', 'recall', 'SKILL.md'), 'changed\n');
  const plan = () => s.update(['--dry-run', '--no-pull']).stdout;

  codex.edit(() => original.replace(p.loaded, p.publisher));
  assert.ok(holds(plan(), `Codex plugin'i legacies: dokunulmaz · başka bir klasörden kurulu: ${p.publisher}`), plan());
  const done = s.update(['--yes', '--no-pull']);
  assert.doesNotMatch(done.stdout, /plugin add legacies@legacies · /);
  assert.doesNotMatch(done.stdout, /Her şey güncel/);
  assert.match(boxed(done.stdout), /Elle bakılacaklar/);
  assert.ok(holds(boxed(done.stdout), 'codex plugin add legacies@legacies'), done.stdout);
  codex.edit(() => original.replace('"local"', '"git"').replace(`'${p.loaded}'`, '"https://example.com/legacies.git"'));
  assert.ok(holds(plan(), 'bir git adresinden kurulu: https://example.com/legacies.git'), plan());
  codex.edit(() => original);
  s.env.LEGACIES_CODEX_BIN = '__none__';
  assert.match(plan(), /codex komutu bulunamadı/);
  codex.edit(() => `${original}\n[plugins."legacies-gone@legacies"]\nenabled = true\n`);
  assert.match(plan(), /legacies-gone: dokunulmaz · bu sürümde yok/);
  assert.deepEqual(codex.calls(), []);

  // Up to date, it does not matter where the plugin came from.
  git(p.loaded, 'checkout', '-q', '--', 'skills');
  codex.edit(() => original.replace(p.loaded, p.publisher));
  assert.doesNotMatch(plan(), /Codex plugin'i/);
});

test('the Codex config is read as the CLI writes it on Windows, and other tables are left out', () => {
  const text = ['[marketplaces.ecc]', "source = 'C:\\other'", '', '[marketplaces.legacies]', 'source_type = "local"', "source = '\\\\?\\C:\\Users\\a b\\legacies'", '', '[plugins."ecc@ecc"]', 'enabled = true', '', '[plugins."legacies@legacies"]', 'enabled = true # on', '', '[plugins."legacies-react@legacies"]', 'enabled = false', '', '[plugins."../x@legacies"]', 'enabled = true'];
  const expected = { marketplace: { source_type: 'local', source: '\\\\?\\C:\\Users\\a b\\legacies' }, plugins: [{ name: 'legacies', enabled: true }, { name: 'legacies-react', enabled: false }] };
  assert.deepEqual(readCodexConfig(text.join('\r\n')), expected);
  assert.equal(readCodexConfig('[marketplaces.legacies]\nsource = "C:\\\\legacies"').marketplace.source, 'C:\\legacies');
  assert.deepEqual(readCodexConfig(''), { marketplace: null, plugins: [] });
});
