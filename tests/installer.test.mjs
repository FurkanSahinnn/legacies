import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GRAPHIFY_SPEC, GRAPHIFY_VERSION } from '../scripts/lib/graphify.mjs';
import { pathAdvice } from '../scripts/lib/installer.mjs';
import { importToPersonal, removePersonal } from '../scripts/lib/personal.mjs';
import { installRules, projectRulesDir, syncPackRules, uninstallRules } from '../scripts/lib/rules.mjs';
import { commit, gitRepo, run, tempDir, write } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SETUP = path.join(ROOT, 'scripts', 'setup.mjs');
const CLI = path.join(ROOT, 'scripts', 'legacies.mjs');
const FAKE = path.join(ROOT, 'tests', 'fixtures', 'fake-claude.mjs');
const FAKE_CODEX = path.join(ROOT, 'tests', 'fixtures', 'fake-codex.mjs');
const FAKE_OPENCODE = path.join(ROOT, 'tests', 'fixtures', 'fake-opencode.mjs');
const FAKE_UV = path.join(ROOT, 'tests', 'fixtures', 'fake-uv.mjs');
const FAKE_GRAPHIFY = path.join(ROOT, 'tests', 'fixtures', 'fake-graphify.mjs');
const CORE_RULE = '.claude/rules/legacies-common-core.md';

// A throwaway home: Claude config, Codex home, launcher folder and a fake `claude` that records every call.
function sandbox(initial = {}) {
  const home = tempDir('legacies-home-');
  const config = path.join(home, '.claude');
  fs.mkdirSync(config, { recursive: true });
  const stateFile = path.join(home, 'fake-claude.json');
  fs.writeFileSync(stateFile, JSON.stringify({ plugins: [], marketplaces: [], calls: [], ...initial }));
  const env = {
    ...process.env,
    CLAUDE_CONFIG_DIR: config,
    CLAUDE_PLUGIN_DATA: path.join(config, 'plugins', 'data', 'legacies-legacies'),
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
  return {
    home,
    config,
    env,
    setup: (args, cwd = home) => spawnSync(process.execPath, [SETUP, ...args, '--no-anim'], { cwd, env, encoding: 'utf8' }),
    cli: (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, env, encoding: 'utf8' }),
    state: () => JSON.parse(fs.readFileSync(stateFile, 'utf8')),
    uvCalls: () => (fs.existsSync(env.FAKE_UV_LOG) ? fs.readFileSync(env.FAKE_UV_LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []),
  };
}

const installLocal = (s, project, extra = []) => s.setup(['install', '--yes', '--scope', 'local', '--no-codex', '--no-graphify', ...extra], project);

test('install registers the marketplace, writes the launcher and records the project in a manifest', () => {
  const s = sandbox();
  const project = gitRepo();
  const r = installLocal(s, project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /kuruldu/);
  assert.ok(s.state().marketplaces.some((m) => m.name === 'legacies' && path.resolve(m.path) === ROOT));
  assert.ok(fs.existsSync(path.join(s.home, 'bin', 'legacies')));
  const manifest = JSON.parse(fs.readFileSync(path.join(s.config, 'legacies-install.json'), 'utf8'));
  assert.deepEqual(manifest.scopes.map((x) => [x.scope, path.resolve(x.projectRoot)]), [['local', path.resolve(project)]]);
});

test('install ends by pointing to the usage guide', () => {
  const s = sandbox();
  const r = installLocal(s, gitRepo());
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // The summary box wraps a long path anywhere.
  assert.match(r.stdout.replace(/[│|\s]+/g, ''), /Kullanımrehberi:.*docs[\\/]KULLANIM\.md/);
  assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'KULLANIM.md')));
});

test('install refuses the global scope and changes nothing', () => {
  const s = sandbox();
  const r = s.setup(['install', '--yes', '--scope', 'user'], gitRepo());
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /proje başına kurulur/);
  assert.deepEqual(s.state().calls, []);
});

test("a project install puts the Codex hooks into the project and leaves Codex's user folder alone", () => {
  const s = sandbox();
  fs.mkdirSync(s.env.CODEX_HOME, { recursive: true });
  s.env.LEGACIES_CODEX_BIN = FAKE_CODEX;
  const project = gitRepo();
  const r = s.setup(['install', '--yes', '--scope', 'local', '--codex', '--no-graphify'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(fs.readFileSync(path.join(project, '.codex', 'hooks.json'), 'utf8'), /hook session-start --harness codex/);
  assert.deepEqual(fs.readdirSync(s.env.CODEX_HOME), []);
});

test('a project install adds the OpenCode adapter when OpenCode is available', () => {
  const s = sandbox();
  s.env.LEGACIES_OPENCODE_BIN = FAKE_OPENCODE;
  const project = gitRepo();
  const r = s.setup(['install', '--yes', '--scope', 'local', '--opencode', '--no-codex', '--no-graphify'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(fs.readFileSync(path.join(project, '.opencode', 'plugins', 'legacies.js'), 'utf8'), /opencode\/index\.mjs/);
  assert.equal(run(project, 'git', ['status', '--porcelain']), '');
  assert.ok(s.state().plugins.some((p) => p.id === 'legacies@legacies'), 'Claude install is unchanged when both hosts exist');
});

test('--no-opencode leaves the project without an OpenCode adapter', () => {
  const s = sandbox();
  s.env.LEGACIES_OPENCODE_BIN = FAKE_OPENCODE;
  const project = gitRepo();
  const r = s.setup(['install', '--yes', '--scope', 'local', '--no-opencode', '--no-codex', '--no-graphify'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.existsSync(path.join(project, '.opencode', 'plugins', 'legacies.js')), false);
});

test('OpenCode-only setup works without Claude and does not write Claude project files', () => {
  const s = sandbox();
  Object.assign(s.env, { LEGACIES_CLAUDE_BIN: '__none__', LEGACIES_OPENCODE_BIN: FAKE_OPENCODE });
  const project = gitRepo();
  const r = s.setup(['install', '--yes', '--scope', 'local', '--opencode', '--no-codex', '--no-graphify'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(project, '.opencode', 'plugins', 'legacies.js')));
  assert.equal(fs.existsSync(path.join(project, '.claude')), false);
});

test('uninstall removes the OpenCode adapter and keeps other OpenCode plugins', () => {
  const s = sandbox();
  s.env.LEGACIES_OPENCODE_BIN = FAKE_OPENCODE;
  const project = gitRepo();
  write(project, '.opencode/plugins/mine.js', 'export default {}\n');
  s.setup(['install', '--yes', '--scope', 'local', '--opencode', '--no-codex', '--no-graphify'], project);
  const r = s.setup(['uninstall', '--yes']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.existsSync(path.join(project, '.opencode', 'plugins', 'legacies.js')), false);
  assert.ok(fs.existsSync(path.join(project, '.opencode', 'plugins', 'mine.js')));
});

const earlierGlobalInstall = () => sandbox({ plugins: [{ id: 'legacies@legacies', scope: 'user', enabled: true, installPath: 'cache' }] });

test('a project install uninstalls the global plugin of an earlier version and keeps the shared plugin data', () => {
  const s = earlierGlobalInstall();
  const r = installLocal(s, gitRepo());
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const state = s.state();
  assert.deepEqual(state.plugins.map((p) => p.scope), ['local']);
  assert.ok(state.calls.includes('plugin uninstall legacies@legacies --scope user --keep-data -y'), state.calls.join('\n'));
});

test("a project install removes the global rules of an earlier version but not the user's own", () => {
  const s = sandbox();
  const rules = path.join(s.config, 'rules');
  write(rules, 'legacies-common-core.md', 'old core rule');
  write(rules, '.legacies-rules.json', JSON.stringify({ files: ['legacies-common-core.md'] }));
  write(rules, 'mine.md', 'my own rule');
  const r = installLocal(s, gitRepo());
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(fs.readdirSync(rules), ['mine.md']);
});

test("a project install removes the global Codex adapter of an earlier version and keeps other tools' hooks", () => {
  const s = sandbox();
  const codex = s.env.CODEX_HOME;
  const other = { type: 'command', command: 'other-tool stop' };
  const ours = { type: 'command', command: 'node "D:/old/legacies/scripts/legacies.mjs" hook stop --harness codex' };
  write(codex, 'hooks.json', JSON.stringify({ hooks: { Stop: [{ hooks: [ours] }, { hooks: [other] }] } }));
  write(codex, 'AGENTS.md', '<!-- legacies:start -->\n## legacies: project memory\n<!-- legacies:end -->\n');
  const r = installLocal(s, gitRepo());
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(codex, 'hooks.json'), 'utf8')).hooks.Stop, [{ hooks: [other] }]);
  assert.equal(fs.existsSync(path.join(codex, 'AGENTS.md')), false, 'an AGENTS.md holding only the legacies block goes');
});

test('--keep-global leaves the global install of an earlier version in place', () => {
  const s = earlierGlobalInstall();
  const r = installLocal(s, gitRepo(), ['--keep-global']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(s.state().plugins.some((p) => p.scope === 'user'));
});

test('a second install changes nothing that is already in place', () => {
  const s = sandbox();
  const project = gitRepo();
  installLocal(s, project);
  const again = installLocal(s, project);
  assert.equal(again.status, 0, again.stdout);
  assert.match(again.stdout, /zaten kayıtlı/);
  assert.match(again.stdout, /zaten kurulu/);
  assert.equal(s.state().calls.filter((c) => c.startsWith('plugin install')).length, 1);
});

test('--dry-run only reads: no claude command that changes state, no files', () => {
  const s = sandbox();
  const r = s.setup(['install', '--dry-run']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Dokunulmayacaklar/);
  assert.ok(s.state().calls.every((c) => /--version|list/.test(c)), s.state().calls.join('\n'));
  assert.ok(!fs.existsSync(path.join(s.config, 'rules')));
  assert.ok(!fs.existsSync(path.join(s.config, 'legacies-install.json')));
});

test('the analysis flags ECC and same-named skills before anything is installed', () => {
  const ecc = tempDir('fake-ecc-');
  write(ecc, 'hooks/hooks.json', JSON.stringify({ hooks: { SessionStart: [], PreToolUse: [], Stop: [] } }));
  write(ecc, 'skills/tdd-workflow/SKILL.md', '---\nname: tdd-workflow\n---\n');
  const s = sandbox({ plugins: [{ id: 'ecc@ecc', scope: 'user', enabled: true, installPath: ecc }] });
  const r = s.setup(['install', '--dry-run']);
  assert.match(r.stdout, /ecc@ecc etkin/);
  assert.match(r.stdout, /öneri: claude plugin disable ecc@ecc/);
  assert.match(r.stdout, /tdd-workflow/);
  assert.match(r.stdout, /araç çağrılarını denetliyor/);
});

test("the analysis skips Claude Code's built-in plugins, which have no folder", () => {
  const s = sandbox({ plugins: [{ id: 'cc-plugin-privacy@builtin', scope: 'user', enabled: true }] });
  const r = s.setup(['install', '--dry-run']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Başka etkin plugin yok/);
});

// The box wraps long lines; its borders and line breaks go so a sentence can be matched whole.
const flat = (text) => text.replace(/[│|]/g, ' ').replace(/\s+/g, ' ');
const onlyReads = (s) => s.state().calls.every((c) => /--version|list/.test(c));

test('the analysis names and skips a plugin it cannot read, keeps the rest of the report, and setup goes on', () => {
  const ecc = tempDir('fake-ecc-');
  write(ecc, 'hooks/hooks.json', JSON.stringify({ hooks: { SessionStart: [] } }));
  // A folder field in a shape this code does not know, as a later Claude Code might print it.
  const odd = { id: 'odd@market', scope: 'user', enabled: true, installPath: { path: ecc } };
  const s = sandbox({ plugins: [odd, { id: 'ecc@ecc', scope: 'user', enabled: true, installPath: ecc }] });
  const r = installLocal(s, gitRepo());
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /odd@market incelenemedi; çakışma denetiminde atlandı/);
  assert.match(r.stdout, /Etkin diğer plugin'ler: ecc@ecc, odd@market/);
  assert.match(r.stdout, /ecc@ecc etkin/);
  assert.doesNotMatch(r.stdout, /\[object Object\]/, 'the analysis step itself shows as done, not as skipped');
  assert.ok(s.state().plugins.some((p) => p.id === 'legacies@legacies'), 'the install itself went ahead');
});

test('setup stops before any change when Claude Code cannot list its plugins, and says what failed and what to do', () => {
  const s = sandbox();
  s.env.FAKE_CLAUDE_FAIL = 'plugin list';
  const r = installLocal(s, gitRepo());
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const out = flat(r.stdout);
  assert.match(out, /Claude Code kurulumu okunamadı/);
  assert.match(out, /claude plugin list --json çalışmadı: fake claude: failing/);
  assert.match(out, /hiçbir şey değiştirilmedi/);
  assert.match(out, /claude update/);
  assert.ok(onlyReads(s), s.state().calls.join('\n'));
  assert.ok(!fs.existsSync(path.join(s.config, 'legacies-install.json')));
  assert.ok(!fs.existsSync(path.join(s.home, 'bin')));
});

// Read as empty, any of these would look like "nothing installed" and setup would register and install again.
test('setup stops before any change when a list is not in the shape it knows, instead of reading it as empty', () => {
  const cases = [
    [{ listOutput: { plugins: 'legacies@legacies  local  enabled\n' } }, 'claude plugin list --json'],
    [{ listOutput: { plugins: '{"plugins":[]}' } }, 'claude plugin list --json'],
    [{ plugins: [{ name: 'legacies@legacies', scope: 'local', enabled: true }] }, 'claude plugin list --json'],
    [{ listOutput: { marketplaces: '{"legacies":{"source":"directory"}}' } }, 'claude plugin marketplace list --json'],
  ];
  for (const [initial, command] of cases) {
    const s = sandbox(initial);
    const r = installLocal(s, gitRepo());
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.ok(flat(r.stdout).includes(`${command} çıktısı tanıdığım biçimde değil`), r.stdout);
    assert.ok(onlyReads(s), s.state().calls.join('\n'));
    assert.ok(!fs.existsSync(path.join(s.config, 'legacies-install.json')));
  }
});

test('the analysis lists the projects of repeated installs under one row and warns about a marketplace registered elsewhere', () => {
  const other = tempDir('other-checkout-');
  const entry = (projectPath) => ({ id: 'legacies@legacies', scope: 'local', enabled: false, projectEnabled: false, installPath: other, readFromFolder: other, projectPath });
  const s = sandbox({ plugins: [entry('/work/web'), entry('/work/mobil')], marketplaces: [{ name: 'legacies', source: 'directory', path: other }] });
  const r = s.setup(['install', '--dry-run']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.match(/legacies zaten kurulu/g).length, 1);
  assert.match(r.stdout, /2 projede/);
  assert.match(r.stdout, /\/work\/mobil/);
  assert.match(r.stdout, /Marketplace başka bir klasörden kayıtlı/);
});

test('--disable-ecc turns ECC off and uninstall turns it back on', () => {
  const ecc = tempDir('fake-ecc-');
  write(ecc, 'hooks/hooks.json', JSON.stringify({ hooks: { SessionStart: [] } }));
  const s = sandbox({ plugins: [{ id: 'ecc@ecc', scope: 'user', enabled: true, installPath: ecc }] });
  const r = installLocal(s, gitRepo(), ['--disable-ecc']);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /Diğer plugin'ler ve ayarları \(ecc@ecc yalnız kapatılır, silinmez\)/);
  assert.equal(s.state().plugins.find((p) => p.id === 'ecc@ecc').enabled, false);
  const u = s.setup(['uninstall', '--yes']);
  assert.equal(u.status, 0, u.stdout);
  assert.equal(s.state().plugins.find((p) => p.id === 'ecc@ecc').enabled, true);
});

test('uninstall removes every installed part but keeps project memories by default', () => {
  const s = sandbox();
  const project = gitRepo();
  installLocal(s, project);
  assert.equal(s.cli(['init'], project).status, 0);
  const u = s.setup(['uninstall', '--yes']);
  assert.equal(u.status, 0, u.stdout + u.stderr);
  const state = s.state();
  assert.equal(state.plugins.length, 0);
  assert.equal(state.marketplaces.length, 0);
  assert.ok(!fs.existsSync(path.join(project, '.claude', 'rules', 'legacies-common-core.md')));
  assert.ok(!fs.existsSync(path.join(s.home, 'bin', 'legacies')));
  assert.ok(!fs.existsSync(path.join(s.config, 'legacies-install.json')));
  assert.ok(!fs.existsSync(s.env.CLAUDE_PLUGIN_DATA));
  assert.ok(fs.existsSync(path.join(project, '.legacies')), 'project memory stays');
  assert.ok(fs.existsSync(ROOT), 'the source folder is never touched');
  assert.match(u.stdout, /Proje hafızaları korundu/);
});

test("install puts the pinned graphify in legacies' own uv tool folder, without asking", () => {
  const s = sandbox();
  const r = s.setup(['install', '--yes', '--scope', 'local', '--no-codex'], gitRepo());
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const [call] = s.uvCalls();
  assert.deepEqual(call.args, ['tool', 'install', '--force', GRAPHIFY_SPEC]);
  // A graphify the user installed with uv lives in uv's default folders, so it is never replaced.
  assert.equal(path.resolve(call.toolDir), path.join(s.env.CLAUDE_PLUGIN_DATA, 'graphify', 'tools'));
  assert.equal(path.resolve(call.binDir), path.join(s.env.CLAUDE_PLUGIN_DATA, 'graphify', 'bin'));
});

test('install leaves graphify alone when the pinned version is already there', () => {
  const s = sandbox();
  Object.assign(s.env, { LEGACIES_GRAPHIFY_BIN: FAKE_GRAPHIFY, FAKE_GRAPHIFY_VERSION: GRAPHIFY_VERSION });
  const r = s.setup(['install', '--yes', '--scope', 'local', '--no-codex'], gitRepo());
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(s.uvCalls(), []);
});

test('install replaces a graphify of another version with the pinned one', () => {
  const s = sandbox();
  Object.assign(s.env, { LEGACIES_GRAPHIFY_BIN: FAKE_GRAPHIFY, FAKE_GRAPHIFY_VERSION: '0.9.80' });
  const r = s.setup(['install', '--yes', '--scope', 'local', '--no-codex'], gitRepo());
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(s.uvCalls().map((c) => c.args), [['tool', 'install', '--force', GRAPHIFY_SPEC]]);
});

test('install plans uv before graphify when uv is missing, and --no-graphify plans neither', () => {
  const s = sandbox();
  s.env.LEGACIES_UV_BIN = '__none__';
  const project = gitRepo();
  const plan = s.setup(['install', '--yes', '--scope', 'local', '--no-codex', '--dry-run'], project).stdout;
  assert.ok(plan.indexOf('uv (') !== -1 && plan.indexOf('uv (') < plan.indexOf('graphify (kod haritası'), plan);
  const skipped = s.setup(['install', '--yes', '--scope', 'local', '--no-codex', '--no-graphify', '--dry-run'], project).stdout;
  assert.doesNotMatch(skipped, /graphify \(kod haritası|uv \(/);
});

test("uninstall removes legacies' own graphify with the plugin data and never runs uv tool uninstall", () => {
  const s = sandbox();
  const project = gitRepo();
  s.setup(['install', '--yes', '--scope', 'local', '--no-codex'], project);
  const own = path.join(s.env.CLAUDE_PLUGIN_DATA, 'graphify', 'bin');
  fs.mkdirSync(own, { recursive: true });
  const u = s.setup(['uninstall', '--yes']);
  assert.equal(u.status, 0, u.stdout + u.stderr);
  assert.ok(!fs.existsSync(own));
  assert.equal(s.uvCalls().some((c) => c.args[1] === 'uninstall'), false, JSON.stringify(s.uvCalls()));
});

test('uninstall --delete-memories removes .legacies and the exclude line it added', () => {
  const s = sandbox();
  const project = gitRepo();
  installLocal(s, project);
  s.cli(['init'], project);
  const u = s.setup(['uninstall', '--yes', '--delete-memories']);
  assert.equal(u.status, 0, u.stdout);
  assert.ok(!fs.existsSync(path.join(project, '.legacies')));
  assert.doesNotMatch(fs.readFileSync(path.join(project, '.git', 'info', 'exclude'), 'utf8'), /\.legacies/);
  assert.equal(run(project, 'git', ['status', '--porcelain']), '');
});

test('local scope installs into the current project, keeps git clean, and needs a project folder', () => {
  const s = sandbox();
  const project = gitRepo();
  const r = s.setup(['install', '--yes', '--scope', 'local', '--no-codex', '--no-graphify', '--no-launcher'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const entry = s.state().plugins.find((p) => p.id === 'legacies@legacies');
  assert.equal(entry.scope, 'local');
  assert.equal(path.resolve(entry.projectPath), path.resolve(project));
  assert.ok(fs.existsSync(path.join(project, '.claude', 'rules', 'legacies-common-core.md')));
  assert.equal(run(project, 'git', ['status', '--porcelain']), '');
  const outside = s.setup(['install', '--yes', '--scope', 'local'], tempDir());
  assert.equal(outside.status, 2);
});

test('the summary box wraps a line wider than the terminal so its right border stays aligned', () => {
  const tui = pathToFileURL(path.join(ROOT, 'scripts', 'lib', 'tui.mjs')).href;
  const long = "1. Claude Code'u yeniden başlat ya da açık oturumda /reload-plugins çalıştır, sonra bir projede /legacies:onboard komutunu çalıştır.";
  const script = `import { box } from ${JSON.stringify(tui)}; box('legacies kuruldu', [${JSON.stringify(long)}, '', 'kısa satır']);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, NO_COLOR: '1' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const rows = r.stdout.split('\n').filter(Boolean);
  assert.equal(new Set(rows.map((row) => [...row].length)).size, 1, r.stdout);
  assert.ok(rows.length >= 6, `the long line wraps onto several rows:\n${r.stdout}`);
  assert.match(r.stdout, /^ {2}[│|] {4}\S/m, 'continuation rows hang under the text after "1. "');
  assert.match(r.stdout, /legacies:onboard/);
});

test('install prints the PATH command as one copyable row below the summary box', () => {
  const s = sandbox();
  const lines = installLocal(s, gitRepo()).stdout.split('\n');
  const boxEnd = lines.findIndex((l) => /^ {2}[╰+][─-]+[╯+]$/.test(l));
  const hint = lines.findIndex((l) => l.includes('eklemek için çalıştır'));
  assert.ok(boxEnd > 0 && hint > boxEnd, lines.join('\n'));
  const command = lines[hint + 1].trim();
  assert.ok(command.includes(path.join(s.home, 'bin')), command);
  assert.doesNotMatch(command, /│|^\||\|$/);
  if (process.platform === 'win32') assert.doesNotMatch(command, /\$env:Path/, 'the machine Path is not copied into the user Path');
  else assert.match(command, /^(echo 'export PATH=|fish_add_path )/);
});

test('the PATH command for bash on macOS names the file a login shell reads there', () => {
  const home = tempDir('legacies-home-');
  const file = (platform, shell = 'bash') => / >> (\S+) && source \1$/.exec(pathAdvice(`${home}/.local/bin`, { platform, home, shell })[0])[1];
  assert.equal(file('darwin'), '~/.bash_profile');
  // bash reads only the first of its three files, so a new ~/.bash_profile would switch ~/.profile off.
  write(home, '.profile', '');
  assert.equal(file('darwin'), '~/.profile');
  write(home, '.bash_profile', '');
  assert.equal(file('darwin'), '~/.bash_profile');
  assert.equal(file('linux'), '~/.bashrc');
  assert.equal(file('darwin', 'zsh'), '~/.zshrc');
});

test('a missing Claude Code CLI stops the install before anything changes', () => {
  const s = sandbox();
  const r = spawnSync(process.execPath, [SETUP, 'install', '--yes', '--no-anim'], { cwd: s.home, env: { ...s.env, LEGACIES_CLAUDE_BIN: '__none__' }, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Claude Code CLI/);
  assert.match(r.stdout, /claude\.ai\/install/);
  assert.match(r.stdout, /OpenCode: \S.*(?:@opencode\/cli|opencode\.ai\/v2\/install)/);
  assert.deepEqual(fs.readdirSync(s.config), []);
});

const reactProject = () => {
  const project = gitRepo();
  write(project, 'package.json', JSON.stringify({ dependencies: { react: '19.0.0', next: '15.0.0' } }));
  commit(project, 'add package.json');
  return project;
};

test('packs suggest reports the packs a project\'s dependencies point to', () => {
  const s = sandbox();
  const r = s.cli(['packs', 'suggest', '--json'], reactProject());
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const react = JSON.parse(r.stdout).packs.find((p) => p.id === 'react');
  assert.ok(react.reasons.includes('package.json: react'), r.stdout);
  assert.equal(react.enabled, false);
});

test('packs suggest works without Claude Code and says that it does not know what is on', () => {
  const s = sandbox();
  s.env.LEGACIES_CLAUDE_BIN = '__none__';
  const project = reactProject();
  const json = s.cli(['packs', 'suggest', '--json'], project);
  assert.equal(json.status, 0, json.stdout + json.stderr);
  const react = JSON.parse(json.stdout).packs.find((p) => p.id === 'react');
  assert.ok(react.reasons.includes('package.json: react'), json.stdout);
  assert.equal(react.enabled, null);
  assert.match(json.stderr, /bilinmiyor.*claude/);
  assert.match(s.cli(['packs', 'suggest'], project).stdout, /react ·/);
  const list = s.cli(['packs', 'list'], project);
  assert.equal(list.status, 1, 'the list marks what is on, so it still needs Claude Code');
});

test('packs add installs a pack at local scope and copies its rules without touching git', () => {
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
  const project = reactProject();
  const r = s.cli(['packs', 'add', 'react', '--no-anim'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const entry = s.state().plugins.find((p) => p.id === 'legacies-react@legacies');
  assert.equal(entry.scope, 'local');
  assert.equal(path.resolve(entry.projectPath), path.resolve(project));
  assert.ok(fs.existsSync(path.join(project, '.claude', 'rules', 'legacies-react-react.md')));
  assert.equal(run(project, 'git', ['status', '--porcelain']), '');
});

test('packs off turns a pack off without uninstalling it and takes its rules away', () => {
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
  const project = reactProject();
  s.cli(['packs', 'on', 'react', '--no-anim'], project);
  const r = s.cli(['packs', 'off', 'react', '--no-anim'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const entry = s.state().plugins.find((p) => p.id === 'legacies-react@legacies');
  assert.ok(entry, 'the pack stays installed');
  assert.equal(entry.enabled, false);
  assert.equal(fs.existsSync(path.join(project, '.claude', 'rules', 'legacies-react-react.md')), false);
});

test('packs on turns a pack that was off back on without installing it again', () => {
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
  const project = reactProject();
  s.cli(['packs', 'on', 'react', '--no-anim'], project);
  s.cli(['packs', 'off', 'react', '--no-anim'], project);
  const r = s.cli(['packs', 'on', 'react', '--no-anim'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(s.state().calls.filter((c) => c.startsWith('plugin install legacies-react')).length, 1);
  assert.equal(s.state().plugins.find((p) => p.id === 'legacies-react@legacies').enabled, true);
  assert.ok(fs.existsSync(path.join(project, '.claude', 'rules', 'legacies-react-react.md')));
});

test('packs --yes leaves a detected pack off that was turned off in this project', () => {
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
  const project = reactProject();
  s.cli(['packs', 'on', 'react', '--no-anim'], project);
  s.cli(['packs', 'off', 'react', '--no-anim'], project);
  const r = s.cli(['packs', '--yes', '--no-anim'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(s.state().plugins.find((p) => p.id === 'legacies-react@legacies').enabled, false);
  assert.match(s.cli(['packs', 'suggest'], project).stdout, /\[ \] react ·/);
});

test('packs remove deletes a pack after a yes and takes its rules away', () => {
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
  const project = reactProject();
  s.cli(['packs', 'on', 'react', '--no-anim'], project);
  const r = s.cli(['packs', 'remove', 'react', '--yes', '--no-anim'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(s.state().plugins.some((p) => p.id === 'legacies-react@legacies'), false);
  assert.equal(fs.existsSync(path.join(project, '.claude', 'rules', 'legacies-react-react.md')), false);
});

test('packs remove without an answer deletes nothing and says how to confirm', () => {
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
  const project = reactProject();
  s.cli(['packs', 'on', 'react', '--no-anim'], project);
  const r = s.cli(['packs', 'remove', 'react', '--no-anim'], project);
  assert.equal(r.status, 1);
  assert.ok(s.state().plugins.some((p) => p.id === 'legacies-react@legacies'), 'still installed');
  assert.match(r.stdout + r.stderr, /--yes/);
});

test('packs on, off and remove with --dry-run show the plan and change nothing', () => {
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
  const project = reactProject();
  s.cli(['packs', 'on', 'react', '--no-anim'], project);
  const before = s.state().plugins;
  for (const args of [['on', 'vue'], ['off', 'react'], ['remove', 'react', '--yes']]) {
    const r = s.cli(['packs', ...args, '--dry-run', '--no-anim'], project);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /hiçbir şey değiştirilmedi/, args.join(' '));
    assert.match(r.stdout, new RegExp(`legacies-${args[1]}@legacies`));
  }
  assert.deepEqual(s.state().plugins, before);
  assert.ok(fs.existsSync(path.join(project, '.claude', 'rules', 'legacies-react-react.md')));
});

test('packs takes --scope=project like --scope project', () => {
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
  const project = reactProject();
  const r = s.cli(['packs', 'on', 'react', '--scope=project', '--no-anim'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(s.state().plugins.find((p) => p.id === 'legacies-react@legacies').scope, 'project');
});

test('packs on --scope project shares a pack with the team that is only installed on this computer, on or off', () => {
  for (const before of [['on'], ['on', 'off']]) {
    const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
    const project = reactProject();
    for (const action of before) s.cli(['packs', action, 'react', '--no-anim'], project);
    const r = s.cli(['packs', 'on', 'react', '--scope', 'project', '--no-anim'], project);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const entries = s.state().plugins.filter((p) => p.id === 'legacies-react@legacies');
    assert.deepEqual(entries.map((p) => p.scope), ['local', 'project'], before.join(' then '));
    assert.ok(entries.every((p) => p.enabled && p.projectEnabled), JSON.stringify(entries));
    assert.ok(fs.existsSync(path.join(project, '.claude', 'rules', 'legacies-react-react.md')));
    const calls = s.state().calls.length;
    assert.match(s.cli(['packs', 'on', 'react', '--scope', 'project', '--no-anim'], project).stdout, /Hepsi zaten açık/);
    assert.ok(s.state().calls.slice(calls).every((c) => c.includes(' list ')), 'a second run changes nothing');
  }
});

test('packs list marks only the packs that are on, not the ones it suggests', () => {
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
  const project = reactProject();
  assert.match(s.cli(['packs', 'list'], project).stdout, /\[ \] react ·/);
  assert.match(s.cli(['packs', 'suggest'], project).stdout, /\[x\] react ·/, 'the suggestion stays pre-checked');
  s.cli(['packs', 'on', 'react', '--no-anim'], project);
  assert.match(s.cli(['packs', 'list'], project).stdout, /\[x\] react ·/);
});

test('packs remove takes the scope it is asked for when a pack is installed at both', () => {
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
  const project = reactProject();
  const rule = path.join(project, '.claude', 'rules', 'legacies-react-react.md');
  const scopes = () => s.state().plugins.filter((p) => p.id === 'legacies-react@legacies').map((p) => p.scope);
  const installBoth = () => {
    s.cli(['packs', 'on', 'react', '--scope', 'project', '--no-anim'], project);
    spawnSync(process.execPath, [FAKE, 'plugin', 'install', 'legacies-react@legacies', '--scope', 'local'], { cwd: project, env: s.env });
  };
  installBoth();
  assert.deepEqual(scopes(), ['project', 'local']);
  const mine = s.cli(['packs', 'remove', 'react', '--yes', '--no-anim'], project);
  assert.equal(mine.status, 0, mine.stdout + mine.stderr);
  assert.deepEqual(scopes(), ['project']);
  assert.ok(fs.existsSync(rule), 'the pack is still on for the team, so its rules stay');

  spawnSync(process.execPath, [FAKE, 'plugin', 'install', 'legacies-react@legacies', '--scope', 'local'], { cwd: project, env: s.env });
  const team = s.cli(['packs', 'remove', 'react', '--scope', 'project', '--yes', '--no-anim'], project);
  assert.equal(team.status, 0, team.stdout + team.stderr);
  assert.deepEqual(scopes(), ['local']);
  assert.ok(fs.existsSync(rule));
});

test('packs refuses user scope, because packs are per project', () => {
  const s = sandbox();
  const r = s.cli(['packs', 'add', 'react', '--scope', 'user'], reactProject());
  assert.equal(r.status, 1);
  assert.match(r.stderr, /proje başına/);
  assert.equal(s.state().calls.some((c) => c.startsWith('plugin install')), false);
});

test('catalog add keeps a skill in the personal marketplace and registers it once', () => {
  const s = sandbox();
  const skill = path.join(tempDir(), 'deploy-checklist');
  write(skill, 'SKILL.md', '---\nname: deploy-checklist\ndescription: Our deploy steps.\n---\nSteps\n');
  const first = s.cli(['catalog', 'add', skill], s.home);
  const second = s.cli(['catalog', 'add', skill], s.home);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.ok(fs.existsSync(path.join(s.config, 'legacies-catalog', 'plugins', 'deploy-checklist', 'skills', 'deploy-checklist', 'SKILL.md')));
  assert.deepEqual(s.state().marketplaces.map((m) => m.name), ['legacies-personal']);
});

test('catalog remove works after a project that used the skill was deleted', () => {
  const s = sandbox();
  const skill = path.join(tempDir(), 'deploy-checklist');
  write(skill, 'SKILL.md', '---\nname: deploy-checklist\ndescription: Our deploy steps.\n---\nSteps\n');
  s.cli(['catalog', 'add', skill], s.home);
  const [kept, deleted] = [reactProject(), reactProject()];
  for (const project of [deleted, kept]) assert.equal(s.cli(['packs', 'on', 'deploy-checklist', '--no-anim'], project).status, 0);
  fs.rmSync(deleted, { recursive: true, force: true });
  const r = s.cli(['catalog', 'remove', 'deploy-checklist'], s.home);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(s.cli(['catalog', 'list'], s.home).stdout, /Kişisel katalog boş/);
  assert.equal(s.state().calls.filter((c) => c.startsWith('plugin uninstall deploy-checklist')).length, 1);
});

test('install run from the plugin folder only prepares the machine and installs into no project', () => {
  const s = sandbox();
  const r = s.setup(['install', '--yes', '--no-codex', '--no-graphify'], ROOT);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const state = s.state();
  assert.ok(state.marketplaces.some((m) => m.name === 'legacies'));
  assert.equal(state.calls.some((c) => c.startsWith('plugin install')), false);
  assert.ok(fs.existsSync(path.join(s.home, 'bin', 'legacies')));
  assert.match(r.stdout, /legacies setup/);
});

test('install with --multiagent turns the multi-agent setup on for this project', () => {
  const s = sandbox();
  const project = gitRepo();
  const r = installLocal(s, project, ['--multiagent']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(s.cli(['multiagent', 'status'], project).stdout, /: açık · Dengeli/);
});

test('install with --multiagent in the plugin folder turns it on as the default for every project', () => {
  const s = sandbox();
  const r = s.setup(['install', '--yes', '--no-codex', '--no-graphify', '--multiagent'], ROOT);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(s.cli(['multiagent', 'status'], gitRepo()).stdout, /: açık · Dengeli/);
});

test('uninstall removes the multi-agent settings', () => {
  const s = sandbox();
  installLocal(s, gitRepo(), ['--multiagent']);
  const u = s.setup(['uninstall', '--yes']);
  assert.equal(u.status, 0, u.stdout + u.stderr);
  assert.equal(fs.existsSync(path.join(s.config, 'legacies-multiagent.json')), false);
});

test('packs add copies no rules for a pack whose install failed', () => {
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
  s.env.FAKE_CLAUDE_FAIL = 'plugin install legacies-react@legacies';
  const project = reactProject();
  const r = s.cli(['packs', 'add', 'react', '--no-anim'], project);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(fs.existsSync(path.join(project, '.claude', 'rules', 'legacies-react-react.md')), false);
});

test('uninstall goes through when the folder of an installed project was deleted', () => {
  const s = sandbox();
  const project = gitRepo();
  installLocal(s, project);
  fs.rmSync(project, { recursive: true, force: true });
  const u = s.setup(['uninstall', '--yes']);
  assert.equal(u.status, 0, u.stdout + u.stderr);
  assert.match(u.stdout, /proje klasörü artık yok/);
  assert.deepEqual(s.state().plugins, [], 'removing the marketplace drops its entry');
});

test("uninstall uninstalls the packs in their projects, so no pack stays in a project's settings", () => {
  const s = sandbox();
  const project = reactProject();
  installLocal(s, project);
  assert.equal(s.cli(['packs', 'add', 'react', '--no-anim'], project).status, 0);
  const u = s.setup(['uninstall', '--yes']);
  assert.equal(u.status, 0, u.stdout + u.stderr);
  const { calls } = s.state();
  const pack = calls.indexOf('plugin uninstall legacies-react@legacies --scope local -y');
  assert.ok(pack !== -1 && pack < calls.indexOf('plugin marketplace remove legacies'), calls.join('\n'));
});

test("uninstall takes this user's own on and off entries for a team install out of settings.local.json", () => {
  const project = gitRepo();
  const s = sandbox({
    marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }],
    plugins: [offHere('legacies@legacies', project), offHere('legacies-react@legacies', project)],
  });
  const own = { permissions: { allow: ['Bash(ls)'] }, enabledPlugins: { 'other@market': false, 'legacies@legacies': true, 'legacies-react@legacies': false } };
  const file = write(project, '.claude/settings.local.json', JSON.stringify(own));
  const u = s.setup(['uninstall', '--yes'], project);
  assert.equal(u.status, 0, u.stdout + u.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { ...own, enabledPlugins: { 'other@market': false } });
  assert.deepEqual(s.state().plugins, []);
});

test('uninstall goes on and names the file when Claude Code cannot take those entries out', () => {
  const project = gitRepo();
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }], plugins: [offHere('legacies@legacies', project)] });
  write(project, '.claude/settings.local.json', JSON.stringify({ enabledPlugins: { 'legacies@legacies': false } }));
  s.env.FAKE_CLAUDE_FAIL = 'plugin install';
  const u = s.setup(['uninstall', '--yes'], project);
  assert.equal(u.status, 0, u.stdout + u.stderr);
  assert.match(u.stdout, /settings\.local\.json/);
  assert.equal(s.state().marketplaces.length, 0);
});

// Read as empty, the list would leave the plugin in place while its records are deleted.
test('uninstall stops before any change when Claude Code prints a plugin list it cannot read', () => {
  const s = sandbox();
  const project = gitRepo();
  installLocal(s, project);
  const statefile = s.env.FAKE_CLAUDE_STATE;
  fs.writeFileSync(statefile, JSON.stringify({ ...s.state(), listOutput: { plugins: 'legacies@legacies  local  enabled\n' } }));
  const u = s.setup(['uninstall', '--yes']);
  assert.equal(u.status, 1, u.stdout + u.stderr);
  assert.ok(flat(u.stdout).includes('claude plugin list --json çıktısı tanıdığım biçimde değil'), u.stdout);
  assert.ok(fs.existsSync(path.join(s.config, 'legacies-install.json')));
  assert.ok(fs.existsSync(path.join(project, CORE_RULE)));
});

test('a claude command that does not run stops neither an OpenCode install nor its uninstall', () => {
  const s = sandbox();
  Object.assign(s.env, { LEGACIES_OPENCODE_BIN: FAKE_OPENCODE, FAKE_CLAUDE_FAIL: '-' });
  const project = gitRepo();
  const r = installLocal(s, project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const u = s.setup(['uninstall', '--yes']);
  assert.equal(u.status, 0, u.stdout + u.stderr);
  assert.equal(fs.existsSync(path.join(project, '.opencode')), false);
});

test('a claude command that does not run stops the uninstall while Claude Code still has legacies registered', () => {
  const s = sandbox();
  installLocal(s, gitRepo());
  write(s.config, 'plugins/known_marketplaces.json', JSON.stringify({ legacies: { source: { source: 'directory', path: ROOT } } }));
  s.env.FAKE_CLAUDE_FAIL = '-';
  const u = s.setup(['uninstall', '--yes']);
  assert.equal(u.status, 1, u.stdout + u.stderr);
  assert.match(u.stdout, /Tarama başarısız/);
  assert.ok(fs.existsSync(path.join(s.config, 'legacies-install.json')));
});

test('an uninstall with a failed step keeps its records, so running it again finds what is left', () => {
  const s = sandbox();
  installLocal(s, gitRepo());
  // Known only from the plugin's own registry, which Claude Code deletes together with the marketplace.
  const project = gitRepo();
  fs.mkdirSync(s.env.CODEX_HOME, { recursive: true });
  assert.equal(s.cli(['codex', 'install'], project).status, 0);
  const hooks = path.join(project, '.codex', 'hooks.json');
  const dataDir = s.env.CLAUDE_PLUGIN_DATA;
  const text = fs.readFileSync(hooks, 'utf8');
  s.env.FAKE_CLAUDE_FAIL = 'plugin marketplace remove';
  const first = s.setup(['uninstall', '--yes']);
  assert.equal(first.status, 1, first.stdout + first.stderr);
  assert.ok(fs.existsSync(path.join(s.config, 'legacies-install.json')), 'the manifest stays');
  // The hooks came back (or their removal had failed) and the plugin data is gone.
  write(project, '.codex/hooks.json', text);
  fs.rmSync(dataDir, { recursive: true, force: true });
  delete s.env.FAKE_CLAUDE_FAIL;
  const second = s.setup(['uninstall', '--yes']);
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.equal(fs.existsSync(hooks), false);
  assert.ok(!fs.existsSync(path.join(s.config, 'legacies-install.json')));
});

test("--disable-ecc turns off an ECC installed only in this project, and uninstall turns it back on there", () => {
  const ecc = tempDir('fake-ecc-');
  write(ecc, 'hooks/hooks.json', JSON.stringify({ hooks: { SessionStart: [] } }));
  const project = gitRepo();
  const s = sandbox({ plugins: [{ id: 'ecc@ecc', scope: 'local', enabled: true, projectEnabled: false, installPath: ecc, projectPath: project }] });
  const r = installLocal(s, project, ['--disable-ecc']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const entry = () => s.state().plugins.find((p) => p.id === 'ecc@ecc');
  assert.equal(entry().enabled, false);
  const u = s.setup(['uninstall', '--yes']);
  assert.equal(u.status, 0, u.stdout + u.stderr);
  assert.equal(entry().enabled, true);
});

test('uninstall passes over an ECC the user turned back on or uninstalled in the meantime', () => {
  const ecc = tempDir('fake-ecc-');
  write(ecc, 'hooks/hooks.json', JSON.stringify({ hooks: { SessionStart: [] } }));
  for (const change of [(p) => [{ ...p, enabled: true }], () => []]) {
    const s = sandbox({ plugins: [{ id: 'ecc@ecc', scope: 'user', enabled: true, installPath: ecc }] });
    assert.equal(installLocal(s, gitRepo(), ['--disable-ecc']).status, 0);
    const state = s.state();
    fs.writeFileSync(s.env.FAKE_CLAUDE_STATE, JSON.stringify({ ...state, plugins: state.plugins.flatMap((p) => (p.id === 'ecc@ecc' ? change(p) : [p])) }));
    const u = s.setup(['uninstall', '--yes']);
    assert.equal(u.status, 0, u.stdout + u.stderr);
  }
});

test('an install stopped halfway has already recorded its project', () => {
  const s = sandbox();
  Object.assign(s.env, { LEGACIES_CLAUDE_BIN: '__none__', LEGACIES_OPENCODE_BIN: FAKE_OPENCODE });
  // The uv double stands for the long download: it ends the installer the way Ctrl+C or a crash does.
  s.env.LEGACIES_UV_BIN = write(s.home, 'killer.mjs', 'process.kill(process.ppid, "SIGKILL");\n');
  const project = gitRepo();
  s.setup(['install', '--yes', '--scope', 'local', '--no-codex'], project);
  assert.ok(fs.existsSync(path.join(project, '.opencode', 'plugins', 'legacies.js')), 'the adapter was written before the stop');
  const u = s.setup(['uninstall', '--yes']);
  assert.equal(u.status, 0, u.stdout + u.stderr);
  assert.equal(fs.existsSync(path.join(project, '.opencode')), false);
});

// `curl … | sh` ends with sh's exit code, and sh is happy with the empty script of a failed download.
test('a failed uv download is reported as failed', { skip: process.platform === 'win32' && 'uv comes through PowerShell there' }, () => {
  const s = sandbox();
  const bin = path.join(s.home, 'fake-bin');
  fs.chmodSync(write(bin, 'curl', '#!/bin/sh\necho "curl: (6) Could not resolve host: astral.sh" >&2\nexit 6\n'), 0o755);
  Object.assign(s.env, { LEGACIES_UV_BIN: '__none__', PATH: `${bin}${path.delimiter}${process.env.PATH}` });
  const r = s.setup(['install', '--yes', '--scope', 'local', '--no-codex'], gitRepo());
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /[✔+] \d+\/\d+ uv \(/);
  assert.match(r.stdout, /Could not resolve host: astral\.sh/);
});

// Only Claude Code's own copies (plugins/cache, plugins/marketplaces) are registered already.
test('a checkout next to or inside the Claude Code plugin folder is registered like any other', () => {
  for (const place of ['plugins-src', 'plugins/legacies']) {
    const s = sandbox();
    const copy = path.join(s.config, place);
    for (const rel of ['.claude-plugin', 'scripts', 'rules', 'skills', 'catalog', 'packs/react']) fs.cpSync(path.join(ROOT, rel), path.join(copy, rel), { recursive: true });
    const r = spawnSync(process.execPath, [path.join(copy, 'scripts', 'setup.mjs'), 'install', '--yes', '--scope', 'local', '--no-codex', '--no-graphify', '--no-anim'], { cwd: gitRepo(), env: s.env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(s.state().marketplaces.map((m) => m.path), [copy], place);
  }
});

test('a marketplace registered through a link to this folder is not called another folder', { skip: process.platform === 'win32' && 'links need extra rights there' }, () => {
  const link = path.join(tempDir(), 'legacies');
  fs.symlinkSync(ROOT, link);
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: link, installLocation: link }] });
  const r = s.setup(['install', '--dry-run']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /Marketplace başka bir klasörden kayıtlı/);
});

test('setup and uninstall refuse an argument they do not know instead of ignoring it', () => {
  const s = sandbox();
  const project = gitRepo();
  installLocal(s, project);
  const before = s.state().calls.length;
  for (const args of [['uninstall', '--yes', '--dry-run'], ['install', '--yes', '--dryrun'], ['install', '--yes', '--scope=none'], ['install', '--yes', '--scope', 'locl'], ['install', '--yes', '--scope']]) {
    const r = s.setup(args, project);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /Bilinmeyen/);
  }
  assert.equal(s.state().calls.length, before);
  assert.ok(fs.existsSync(path.join(project, CORE_RULE)));
});

test('setup --packs exits with an error when a pack could not be installed', () => {
  const s = sandbox();
  s.env.FAKE_CLAUDE_FAIL = 'plugin install legacies-react@legacies';
  const r = installLocal(s, reactProject(), ['--packs']);
  assert.match(r.stdout, /Bazı adımlar başarısız oldu/);
  assert.equal(r.status, 1, r.stdout + r.stderr);
});

test('install.sh and uninstall.sh find their folder when CDPATH is exported', { skip: process.platform === 'win32' && 'the .cmd files serve Windows' }, () => {
  const s = sandbox();
  const parent = path.dirname(ROOT);
  for (const script of ['install.sh', 'uninstall.sh']) {
    const r = spawnSync('sh', [path.join(path.basename(ROOT), script), '--help'], { cwd: parent, env: { ...s.env, CDPATH: '.' }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /legacies kurulum programı/);
  }
});

test('install.sh and install.cmd stop at a Node older than 18 and name the one they found', () => {
  const s = sandbox();
  const old = write(s.home, 'old-node.cjs', "Object.defineProperty(process, 'versions', { value: { ...process.versions, node: '16.20.2' } });\n");
  const env = { ...s.env, NODE_OPTIONS: `--require ${JSON.stringify(old)}` };
  const win = process.platform === 'win32';
  const r = win ? spawnSync(`"${path.join(ROOT, 'install.cmd')}" --help`, { cwd: s.home, env, encoding: 'utf8', shell: true }) : spawnSync('sh', [path.join(ROOT, 'install.sh'), '--help'], { cwd: s.home, env, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /Node 16(\.20\.2)? bulundu, en az 18 gerekli/);
  assert.doesNotMatch(r.stdout, /legacies kurulum programı/);
});

test('a rules manifest that came with a cloned project deletes nothing outside the rules folder', () => {
  const project = gitRepo();
  const mine = write(project, 'mine.txt', 'keep');
  const own = write(project, '.claude/rules/own.md', 'keep');
  const names = ['../../mine.txt', 'legacies-x/../../../mine.txt', 'own.md'];
  const dir = projectRulesDir(project);
  const plant = () => {
    write(dir, '.legacies-rules.json', JSON.stringify({ files: names }));
    write(dir, '.legacies-pack-rules.json', JSON.stringify({ packs: { x: names } }));
    // Makes `legacies-x/..` a path that exists on every system.
    fs.mkdirSync(path.join(dir, 'legacies-x'), { recursive: true });
  };
  for (const act of [() => installRules(ROOT, dir), () => uninstallRules(dir), () => syncPackRules(ROOT, project, [])]) {
    plant();
    act();
    assert.ok(fs.existsSync(mine) && fs.existsSync(own), String(act));
  }
});

test('taking the core rules away keeps the pack rules hidden from git, and the last rules take the exclude line along', () => {
  const project = gitRepo();
  const exclude = () => fs.readFileSync(path.join(project, '.git', 'info', 'exclude'), 'utf8');
  installRules(ROOT, projectRulesDir(project), { projectRoot: project });
  syncPackRules(ROOT, project, ['react']);
  uninstallRules(projectRulesDir(project), { projectRoot: project });
  assert.equal(run(project, 'git', ['status', '--porcelain']), '');
  syncPackRules(ROOT, project, [], { exclude: false });
  assert.doesNotMatch(exclude(), /legacies/);
});

test('catalog add of a plugin from the catalog itself, or one that cannot be copied, never loses the kept copy', () => {
  const dir = path.join(tempDir(), 'catalog');
  const skill = path.join(tempDir(), 'deploy');
  write(skill, 'SKILL.md', '---\nname: deploy\ndescription: Steps.\n---\nSteps\n');
  importToPersonal(skill, { dir });
  const kept = path.join(dir, 'plugins', 'deploy', 'skills', 'deploy', 'SKILL.md');
  // Edited in place, then added again so that the catalog takes it over.
  fs.appendFileSync(kept, 'edited\n');
  assert.deepEqual(importToPersonal(path.join(dir, 'plugins', 'deploy'), { dir }), { name: 'deploy', skills: ['deploy'] });
  assert.match(fs.readFileSync(kept, 'utf8'), /edited/);
  // Node refuses to copy a folder into itself, here in the middle of the import.
  const around = path.join(dir, '..', 'around');
  write(around, 'skills/x/SKILL.md', '---\nname: x\n---\n');
  fs.renameSync(dir, path.join(around, 'skills', 'catalog'));
  const inside = path.join(around, 'skills', 'catalog');
  assert.throws(() => importToPersonal(around, { dir: inside, name: 'deploy' }));
  assert.ok(fs.existsSync(path.join(inside, 'plugins', 'deploy', 'skills', 'deploy', 'SKILL.md')));
  assert.deepEqual(fs.readdirSync(path.join(inside, 'plugins')), ['deploy'], 'no half-made copy stays');
});

// What Claude Code 2.1.358 lists after `claude plugin disable --scope local`: projectEnabled repeats the team's
// .claude/settings.json, enabled is what holds here.
const offHere = (id, projectPath, installPath = 'cache') => ({ id, scope: 'project', enabled: false, projectEnabled: true, installPath, projectPath });

test('setup turns a team install of legacies back on that this user had turned off', () => {
  const project = gitRepo();
  const s = sandbox({ plugins: [offHere('legacies@legacies', project)] });
  const r = s.setup(['install', '--yes', '--scope', 'project', '--no-codex', '--no-graphify'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(s.state().calls.includes('plugin enable legacies@legacies --scope local'), s.state().calls.join('\n'));
  assert.equal(s.state().plugins[0].enabled, true);
});

test('the analysis does not warn about a team plugin this user turned off', () => {
  const ecc = tempDir('fake-ecc-');
  write(ecc, 'hooks/hooks.json', JSON.stringify({ hooks: { SessionStart: [] } }));
  const project = gitRepo();
  const s = sandbox({ plugins: [offHere('ecc@ecc', project, ecc)] });
  const r = s.setup(['install', '--yes', '--scope', 'local', '--dry-run'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /ecc@ecc/);
});

test('a byte order mark in a file legacies saves again costs none of its entries', () => {
  const s = sandbox();
  const first = gitRepo();
  assert.equal(s.cli(['rules', 'install'], first).status, 0);
  const files = [path.join(s.env.CLAUDE_PLUGIN_DATA, 'projects.json'), path.join(s.config, 'legacies-catalog', 'catalog.json')];
  const skill = (name) => path.dirname(write(tempDir(), `${name}/SKILL.md`, `---\nname: ${name}\n---\n`));
  assert.equal(s.cli(['catalog', 'add', skill('one')], s.home).status, 0);
  for (const file of files) fs.writeFileSync(file, `\uFEFF${fs.readFileSync(file, 'utf8')}`);
  assert.equal(s.cli(['rules', 'install'], gitRepo()).status, 0);
  assert.equal(s.cli(['catalog', 'add', skill('two')], s.home).status, 0);
  const [projects, catalog] = files.map((file) => JSON.parse(fs.readFileSync(file, 'utf8')));
  assert.ok(projects.projects[first], JSON.stringify(projects));
  assert.deepEqual(Object.keys(catalog.plugins), ['one', 'two']);
});

test('a project registry that is not valid JSON keeps its projects, and uninstall still finds them', () => {
  const s = sandbox();
  const [first, second] = [gitRepo(), gitRepo()];
  assert.equal(s.cli(['rules', 'install'], first).status, 0);
  const dir = s.env.CLAUDE_PLUGIN_DATA;
  const file = path.join(dir, 'projects.json');
  // Cut off in the middle, as an interrupted write leaves it.
  const broken = fs.readFileSync(file, 'utf8').replace(/\}\s*\}\s*\}\s*$/, '');
  assert.throws(() => JSON.parse(broken));
  fs.writeFileSync(file, broken);
  assert.equal(s.cli(['init'], second).status, 0);
  const hook = spawnSync(process.execPath, [CLI, 'hook', 'session-start'], { cwd: second, env: s.env, encoding: 'utf8', input: JSON.stringify({ cwd: second, session_id: 'x', source: 'startup' }) });
  assert.equal(hook.status, 0, hook.stderr);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).projects), [first, second]);
  const kept = fs.readdirSync(dir).filter((f) => f.startsWith('projects.json.'));
  assert.equal(kept.length, 1, 'the broken file is kept once');
  assert.equal(fs.readFileSync(path.join(dir, kept[0]), 'utf8'), broken);
  // The same when nothing registered a project since the file broke.
  fs.writeFileSync(file, broken);
  assert.equal(s.setup(['uninstall', '--yes']).status, 0);
  assert.equal(fs.existsSync(path.join(first, CORE_RULE)), false);
});

test('a project registry without a project list starts recording again', () => {
  const s = sandbox();
  const project = gitRepo();
  const file = path.join(s.env.CLAUDE_PLUGIN_DATA, 'projects.json');
  for (const text of ['{}', '', '[]', 'null']) {
    write(s.env.CLAUDE_PLUGIN_DATA, 'projects.json', text);
    assert.equal(s.cli(['rules', 'install'], project).status, 0);
    assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).projects?.[project], JSON.stringify(text));
  }
});

test('catalog add and remove stop at a personal catalog that is not valid JSON instead of saving over it', () => {
  const dir = path.join(tempDir(), 'catalog');
  const skill = (name) => path.dirname(write(tempDir(), `${name}/SKILL.md`, `---\nname: ${name}\n---\n`));
  importToPersonal(skill('one'), { dir });
  const file = path.join(dir, 'catalog.json');
  const broken = fs.readFileSync(file, 'utf8').replace(/\}\s*$/, ',}');
  fs.writeFileSync(file, broken);
  assert.throws(() => importToPersonal(skill('two'), { dir }), /geçerli JSON değil/);
  assert.throws(() => removePersonal('one', { dir }), /geçerli JSON değil/);
  assert.equal(fs.readFileSync(file, 'utf8'), broken);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'plugins')), ['one']);
});

test('a git source that cannot be cloned leaves no folder in the temp folder', () => {
  const tmp = tempDir();
  const before = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
  Object.assign(process.env, { TMPDIR: tmp, TEMP: tmp, TMP: tmp });
  try {
    assert.throws(() => importToPersonal('https://127.0.0.1:1/none.git', { dir: path.join(tmp, 'catalog') }), /git clone başarısız/);
  } finally {
    for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  assert.deepEqual(fs.readdirSync(tmp), []);
});

// Which legacies rule files git sees in a project, and what is written about them in its exclude file.
const visibleRules = (project) => run(project, 'git', ['status', '--porcelain', '-uall', '--', '.claude/rules']).split('\n').filter(Boolean).map((l) => path.posix.basename(l));
const ruleLines = (project) => fs.readFileSync(path.join(project, '.git', 'info', 'exclude'), 'utf8').split('\n').filter((l) => l.includes('.claude/rules'));
const REACT_RULES = ['legacies-react-react.md', 'legacies-react-testing.md'];
const PACK_MANIFEST = '.legacies-pack-rules.json';
const teamManifest = (project) => Object.keys(JSON.parse(fs.readFileSync(path.join(project, '.claude', 'rules', PACK_MANIFEST), 'utf8')).packs);
const rulesDirty = (project) => run(project, 'git', ['status', '--porcelain', '-uall', '--', '.claude/rules']);

function packProject() {
  const s = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }] });
  const project = reactProject();
  const packs = (...args) => {
    const r = s.cli(['packs', ...args, '--no-anim'], project);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout;
  };
  return { s, project, packs, has: (name) => fs.existsSync(path.join(project, '.claude', 'rules', name)) };
}

test('setup --scope project keeps the core rules out of git and shows git the rules of the team packs', () => {
  const s = sandbox();
  const project = reactProject();
  const r = s.setup(['install', '--yes', '--scope', 'project', '--packs', '--no-codex', '--no-graphify'], project);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const seen = visibleRules(project);
  for (const name of [...REACT_RULES, PACK_MANIFEST]) assert.ok(seen.includes(name), `${name}: ${seen}`);
  assert.ok(fs.existsSync(path.join(project, CORE_RULE)));
  assert.equal(seen.some((name) => name.startsWith('legacies-common-')), false, String(seen));
  assert.equal(seen.includes('.legacies-rules.json'), false);
});

test('core rules installed after a team pack do not hide its rules', () => {
  const { s, project, packs } = packProject();
  packs('on', 'react', '--scope', 'project');
  assert.deepEqual(ruleLines(project), [], 'nothing to hide, nothing written');
  assert.equal(s.cli(['rules', 'install'], project).status, 0);
  assert.deepEqual(visibleRules(project), [PACK_MANIFEST, ...REACT_RULES]);
  assert.equal(s.cli(['rules', 'uninstall'], project).status, 0);
  assert.deepEqual(visibleRules(project), [PACK_MANIFEST, ...REACT_RULES]);
  assert.deepEqual(ruleLines(project), []);
});

test('a team pack is visible to git next to a local pack, whichever came first', () => {
  for (const order of [['go', 'react'], ['react', 'go']]) {
    const { project, packs } = packProject();
    for (const id of order) packs('on', id, ...(id === 'react' ? ['--scope', 'project'] : []));
    // The local pack has a manifest of its own, so the team's names only what the team has.
    assert.deepEqual(visibleRules(project), [PACK_MANIFEST, ...REACT_RULES], order.join());
    assert.deepEqual(teamManifest(project), ['react']);
    packs('off', 'go');
    assert.deepEqual(visibleRules(project), [PACK_MANIFEST, ...REACT_RULES], order.join());
    packs('remove', 'react', '--scope', 'project', '--yes');
    assert.deepEqual(visibleRules(project), []);
    assert.deepEqual(ruleLines(project), [], 'the last pack takes its lines along');
  }
});

test('the rules of a pack follow the scopes it is installed at', () => {
  const { s, project, packs } = packProject();
  const install = (scope) => spawnSync(process.execPath, [FAKE, 'plugin', 'install', 'legacies-react@legacies', '--scope', scope], { cwd: project, env: s.env });
  packs('on', 'react');
  assert.deepEqual(visibleRules(project), []);
  // Local, then for the team too; the next pack command brings the rules in line.
  install('project');
  packs('on', 'vue');
  assert.deepEqual(visibleRules(project), [PACK_MANIFEST, ...REACT_RULES]);
  packs('remove', 'react', '--yes');
  assert.deepEqual(visibleRules(project), [PACK_MANIFEST, ...REACT_RULES], 'still on for the team');
  install('local');
  packs('remove', 'react', '--scope', 'project', '--yes');
  assert.ok(fs.existsSync(path.join(project, '.claude', 'rules', REACT_RULES[0])));
  assert.deepEqual(visibleRules(project), [], 'now it is on only here');
  assert.equal(ruleLines(project).length, 1, 'one line hides all of them');
});

test('a team pack that also is on locally hides again when the team turns it off', () => {
  const { s, project, packs } = packProject();
  packs('on', 'react', '--scope', 'project');
  spawnSync(process.execPath, [FAKE, 'plugin', 'install', 'legacies-react@legacies', '--scope', 'local'], { cwd: project, env: s.env });
  packs('remove', 'react', '--scope', 'project', '--yes');
  assert.ok(fs.existsSync(path.join(project, '.claude', 'rules', REACT_RULES[0])));
  assert.deepEqual(visibleRules(project), []);
});

test('lines the user wrote in the exclude file stay, also one for the same rule file', () => {
  const { s, project, packs } = packProject();
  const file = path.join(project, '.git', 'info', 'exclude');
  const mine = '*.bak\n!/.claude/rules/legacies-react-react.md\n# mine\n/.claude/rules/draft.md';
  fs.writeFileSync(file, mine);
  s.cli(['rules', 'install'], project);
  packs('on', 'react', '--scope', 'project');
  assert.deepEqual(visibleRules(project), [PACK_MANIFEST, ...REACT_RULES]);
  // A later line of the user wins over legacies' own.
  fs.appendFileSync(file, '/.claude/rules/legacies-react-testing.md\n');
  packs('on', 'vue', '--scope', 'project');
  assert.equal(visibleRules(project).includes('legacies-react-testing.md'), false);
  const u = s.setup(['uninstall', '--yes']);
  assert.equal(u.status, 0, u.stdout + u.stderr);
  assert.equal(fs.readFileSync(file, 'utf8'), `${mine}\n/.claude/rules/legacies-react-testing.md\n`);
});

test('a pack rules manifest that came with a clone writes only plain file names into the exclude file', () => {
  const project = gitRepo();
  write(project, '.claude/settings.json', JSON.stringify({ enabledPlugins: { 'legacies-x@legacies': true } }));
  write(project, '.claude/rules/.legacies-pack-rules.json', JSON.stringify({ packs: { x: ['legacies-a.md\n*', 'legacies-*', 'legacies-ok.md'] } }));
  write(project, '.claude/rules/legacies-ok.md', '# ok\n');
  installRules(ROOT, projectRulesDir(project), { projectRoot: project });
  assert.deepEqual(ruleLines(project), ['/.claude/rules/*legacies*', '!/.claude/rules/*legacies-ok.md', '!/.claude/rules/*legacies-pack-rules.json']);
  assert.doesNotMatch(fs.readFileSync(path.join(project, '.git', 'info', 'exclude'), 'utf8'), /^\*$/m);
});

test('a teammate who clones the project can take the rules of a team pack away', () => {
  const { s, project, packs } = packProject();
  s.cli(['rules', 'install'], project);
  packs('on', 'react', '--scope', 'project');
  commit(project, 'react pack for the team');
  const clone = path.join(tempDir(), 'clone');
  run(project, 'git', ['clone', '-q', project, clone]);
  const mate = sandbox({ marketplaces: [{ name: 'legacies', source: 'directory', path: ROOT }], plugins: [{ id: 'legacies-react@legacies', scope: 'project', enabled: true, projectEnabled: true, installPath: 'cache', projectPath: clone }] });
  assert.ok(fs.existsSync(path.join(clone, '.claude', 'rules', REACT_RULES[0])));
  const r = mate.cli(['packs', 'remove', 'react', '--scope', 'project', '--yes', '--no-anim'], clone);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(fs.readdirSync(path.join(clone, '.claude', 'rules')), []);
});

// A project whose team committed the rules of its react pack, by a user who also has the core rules.
function committedPack() {
  const p = packProject();
  p.s.cli(['rules', 'install'], p.project);
  p.packs('on', 'react', '--scope', 'project');
  commit(p.project, 'react pack for the team');
  return p;
}

test('turning a team pack off only for yourself leaves the committed rules in place and says so', () => {
  const { project, packs, has } = committedPack();
  assert.match(packs('off', 'react'), /git'te takip edilen 2 kural dosyası yerinde bırakıldı \(react\)/);
  assert.equal(rulesDirty(project), '');
  // Nor does a later command of this user, which has nothing to say about react.
  assert.doesNotMatch(packs('on', 'go'), /yerinde bırakıldı/);
  packs('off', 'go');
  packs('on', 'react');
  assert.equal(rulesDirty(project), '');
  packs('off', 'react');
  packs('remove', 'react', '--scope', 'project', '--yes');
  assert.ok(REACT_RULES.every((name) => !has(name)), 'taking it from the team takes the files');
  assert.equal(has(PACK_MANIFEST), false);
});

test('a team pack turned off at project scope takes its committed rules along', () => {
  const { packs, has } = committedPack();
  assert.doesNotMatch(packs('off', 'react', '--scope', 'project'), /yerinde bırakıldı/);
  assert.ok([...REACT_RULES, PACK_MANIFEST].every((name) => !has(name)));
});

test('a local pack changes nothing the team committed, not even a rule the team edited', () => {
  const { project, packs, has } = committedPack();
  fs.appendFileSync(path.join(project, '.claude', 'rules', REACT_RULES[0]), 'our own line\n');
  commit(project, 'our react rule');
  packs('on', 'go');
  assert.ok(has('legacies-golang-testing.md'));
  assert.equal(rulesDirty(project), '');
  packs('remove', 'go', '--yes');
  assert.equal(has('legacies-golang-testing.md'), false);
  assert.equal(rulesDirty(project), '');
  assert.deepEqual(fs.readdirSync(path.join(project, '.claude', 'rules')).filter((f) => f.includes('pack-rules')), [PACK_MANIFEST]);
});

test('removing a local pack leaves its rules when the project commits them', () => {
  const { project, packs, has } = packProject();
  packs('on', 'react');
  run(project, 'git', ['add', '-f', '.claude/rules']);
  commit(project, 'rules');
  assert.match(packs('remove', 'react', '--yes'), /yerinde bırakıldı \(react\)/);
  assert.ok(has(REACT_RULES[0]));
  assert.equal(rulesDirty(project), '');
});

test('the one manifest of an earlier version is split, and committed it stays as it is', () => {
  for (const committed of [false, true]) {
    const { s, project, packs, has } = packProject();
    packs('on', 'react', '--scope', 'project');
    packs('on', 'go');
    const dir = path.join(project, '.claude', 'rules');
    const go = fs.readdirSync(dir).filter((f) => f.startsWith('legacies-golang-'));
    fs.rmSync(path.join(dir, '.legacies-pack-rules.local.json'));
    fs.writeFileSync(path.join(dir, PACK_MANIFEST), JSON.stringify({ packs: { react: REACT_RULES, go } }));
    if (committed) commit(project, 'with the manifest that names both');
    packs('on', 'vue');
    assert.deepEqual(teamManifest(project), committed ? ['react', 'go'] : ['react']);
    if (committed) assert.equal(rulesDirty(project), '');
    packs('off', 'go');
    assert.equal(has(go[0]), false);
    if (committed) assert.equal(rulesDirty(project), '');
    const u = s.setup(['uninstall', '--yes']);
    assert.equal(u.status, 0, u.stdout + u.stderr);
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.md')), []);
    assert.deepEqual(ruleLines(project), []);
  }
});

test('uninstall finds a project that has only the rules of a local pack', () => {
  const { s, project, packs, has } = packProject();
  packs('on', 'go');
  assert.equal(has(PACK_MANIFEST), false);
  const u = s.setup(['uninstall', '--yes']);
  assert.match(u.stdout, /Paket kuralları/);
  assert.deepEqual(fs.readdirSync(path.join(project, '.claude', 'rules')), []);
});
