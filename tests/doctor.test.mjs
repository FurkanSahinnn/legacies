import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { instructionLines } from '../scripts/lib/instructions.mjs';
import { cli, commit, gitRepo, run, tempDir, write } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE_CLAUDE = path.join(ROOT, 'tests', 'fixtures', 'fake-claude.mjs');

const enabledPlugins = (on) => JSON.stringify({ enabledPlugins: { 'legacies@legacies': on } });

test('doctor says the plugin is on in this project and which settings file turns it on', () => {
  const root = gitRepo();
  write(root, '.claude/settings.local.json', enabledPlugins(true));
  const res = cli(root, ['doctor']);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Eklenti \(bu proje\): açık — \.claude\/settings\.local\.json/);
});

test('doctor follows Claude Code: this computer\'s setting wins over the shared one', () => {
  const root = gitRepo();
  write(root, '.claude/settings.json', enabledPlugins(true));
  write(root, '.claude/settings.local.json', enabledPlugins(false));
  const res = cli(root, ['doctor']);
  assert.match(res.stdout, /Eklenti \(bu proje\): kapalı — \.claude\/settings\.local\.json/);
});

test('doctor says the plugin is not installed when no settings name it, and how to install it', () => {
  const res = cli(gitRepo(), ['doctor']);
  assert.match(res.stdout, /Eklenti \(bu proje\): kurulu değil.*legacies setup/);
});

test('doctor flags a user-wide install, since legacies is installed per project', () => {
  const config = tempDir('legacies-config-');
  write(config, 'settings.json', enabledPlugins(true));
  const res = cli(gitRepo(), ['doctor'], { env: { CLAUDE_CONFIG_DIR: config } });
  assert.match(res.stdout, /Eklenti \(bu proje\): kullanıcı genelinde açık.*⚠.*legacies setup/);
});

// A Claude config folder whose marketplace record (the file `claude plugin marketplace list` reads)
// names `entry` for legacies; no launcher, so the advice names the script itself.
function loadedFrom(entry) {
  const config = tempDir('legacies-config-');
  if (entry) write(config, 'plugins/known_marketplaces.json', JSON.stringify({ legacies: entry }));
  return { CLAUDE_CONFIG_DIR: config, LEGACIES_BIN_DIR: tempDir('legacies-bin-') };
}

const directory = (dir) => ({ source: { source: 'directory', path: dir }, installLocation: dir });

function pluginCopy(version) {
  const dir = tempDir('legacies-copy-');
  write(dir, '.claude-plugin/plugin.json', JSON.stringify({ name: 'legacies', version }));
  return dir;
}

test('doctor says Claude Code loads legacies from another folder, that edits here do not run there, and how to update it', () => {
  const other = pluginCopy('0.0.1');
  const res = cli(gitRepo(), ['doctor'], { env: loadedFrom(directory(other)) });
  assert.equal(res.status, 0, res.stderr);
  const line = res.stdout.split('\n').find((l) => l.startsWith("Claude Code'un yüklediği kopya:"));
  assert.ok(line.includes(other) && line.includes(`⚠ bu komut başka bir kopyadan çalışıyor: ${ROOT}`), res.stdout);
  assert.match(res.stdout, /Bu kopyadaki değişiklikler Claude Code'da çalışmaz/);
  assert.match(res.stdout, /Sürüm: yüklenen 0\.0\.1 · bu kopya \d+\.\d+\.\d+.* · yüklenen sürüm daha eski ⚠/);
  assert.match(res.stdout, /Yüklenen kopyayı güncellemek için: node ".+legacies\.mjs" update/);
});

test('doctor says when Claude Code loads legacies from this very folder', () => {
  const res = cli(gitRepo(), ['doctor'], { env: loadedFrom(directory(ROOT)) });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(res.stdout.includes(`Claude Code'un yüklediği kopya: bu kopya (${ROOT})`), res.stdout);
  assert.doesNotMatch(res.stdout, /başka bir kopyadan/);
});

test('doctor counts the commits the loaded copy is behind, from the two clones alone', () => {
  // Two clones of one history, made from this checkout's code: the one doctor runs from is a commit ahead.
  const here = tempDir('legacies-here-');
  run(here, 'git', ['init', '-q', '-b', 'main']);
  run(here, 'git', ['config', 'user.email', 'test@example.com']);
  run(here, 'git', ['config', 'user.name', 'Test']);
  for (const rel of ['.gitattributes', '.claude-plugin', 'scripts']) fs.cpSync(path.join(ROOT, rel), path.join(here, rel), { recursive: true });
  commit(here, 'v1');
  const loaded = path.join(tempDir('legacies-loaded-'), 'legacies');
  run(path.dirname(loaded), 'git', ['clone', '-q', here, loaded]);
  write(here, 'CHANGELOG.md', 'later\n');
  commit(here, 'v2');
  const env = { ...process.env, CLAUDE_PLUGIN_DATA: tempDir('legacies-data-'), ...loadedFrom(directory(loaded)) };
  const res = spawnSync(process.execPath, [path.join(here, 'scripts', 'legacies.mjs'), 'doctor'], { cwd: gitRepo(), env, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Sürüm: yüklenen \S+ @ [0-9a-f]{8} · bu kopya \S+ @ [0-9a-f]{8} · yüklenen kopya 1 commit geride ⚠/);
});

test('doctor says when the folder Claude Code loads legacies from is gone', () => {
  const gone = path.join(tempDir(), 'legacies');
  const res = cli(gitRepo(), ['doctor'], { env: loadedFrom(directory(gone)) });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Claude Code'un yüklediği kopya: .+ ⚠ klasör yok; Claude Code legacies'i yükleyemez/);
});

test('doctor names a git source and how Claude Code updates its own copy', () => {
  const entry = { source: { source: 'git', url: 'https://example.com/legacies.git' }, installLocation: path.join(tempDir(), 'marketplaces', 'legacies') };
  const res = cli(gitRepo(), ['doctor'], { env: loadedFrom(entry) });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Claude Code'un yüklediği kopya: https:\/\/example\.com\/legacies\.git kaynağından/);
  assert.match(res.stdout, /claude plugin marketplace update legacies/);
  // The first command only refreshes the listing; the installed plugin needs the second.
  assert.match(res.stdout, /claude plugin update legacies@legacies --scope local/);
});

test('doctor says when legacies has no marketplace entry, and when Claude Code is not installed at all', () => {
  const unregistered = cli(gitRepo(), ['doctor'], { env: { ...loadedFrom(null), LEGACIES_CLAUDE_BIN: FAKE_CLAUDE } });
  assert.equal(unregistered.status, 0, unregistered.stderr);
  assert.match(unregistered.stdout, /Claude Code'un yüklediği kopya: yok; legacies marketplace'i kayıtlı değil/);
  const noClaude = cli(gitRepo(), ['doctor'], { env: { ...loadedFrom(null), LEGACIES_CLAUDE_BIN: '__none__' } });
  assert.equal(noClaude.status, 0, noClaude.stderr);
  assert.match(noClaude.stdout, /Claude Code'un yüklediği kopya: Claude Code bulunamadı/);
});

const UNREAD = /AGENTS\.md dosyasını okumuyor/;
const lines = (n) => 'Kural.\n'.repeat(n);

test('doctor names an instruction file over 200 lines and what shortens it, and leaves the file alone', () => {
  const root = gitRepo();
  const file = write(root, 'CLAUDE.md', lines(201));
  const res = cli(root, ['doctor']);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /⚠ CLAUDE\.md 201 satır.*\/legacies:instructions.*\/doctor prompt-audit/);
  assert.equal(fs.readFileSync(file, 'utf8'), lines(201));

  write(root, 'CLAUDE.md', lines(200));
  assert.deepEqual(instructionLines(root), []);
  write(root, 'AGENTS.md', lines(250));
  write(root, 'CLAUDE.md', '@AGENTS.md\n');
  assert.match(instructionLines(root).join('\n'), /^⚠ AGENTS\.md 250 satır[^\n]*$/, 'one line, for the long file only');
});

test('doctor says when Claude Code does not read the AGENTS.md beside a CLAUDE.md, and the line that fixes it', () => {
  const root = gitRepo();
  write(root, 'AGENTS.md', '# Rules\n');
  assert.deepEqual(instructionLines(root), [], 'alone, AGENTS.md is read');
  write(root, 'CLAUDE.md', '# Demo\nSee AGENTS.md, or `@AGENTS.md`.\n\n```\n@AGENTS.md\n```\n');
  assert.match(cli(root, ['doctor']).stdout, UNREAD, 'an import inside code does not count');
  assert.match(instructionLines(root).join('\n'), /CLAUDE\.md dosyasına `@AGENTS\.md` satırını ekle/);
});

test('doctor stays quiet when a CLAUDE.md brings AGENTS.md in, whichever file and form it uses', () => {
  const cases = [
    { 'CLAUDE.md': '@AGENTS.md\n' },
    { 'CLAUDE.md': '# Demo\n- Shared rules: @./AGENTS.md\n' },
    { 'CLAUDE.md': 'Read @AGENTS.md.\n' },
    { 'CLAUDE.md': '# Demo\n', 'CLAUDE.local.md': '@AGENTS.md\n' },
    { '.claude/CLAUDE.md': '@../AGENTS.md\n' },
    { 'CLAUDE.md': '@docs/ai.md\n', 'docs/ai.md': '@../AGENTS.md\n@../CLAUDE.md\n' },
  ];
  for (const files of cases) {
    const root = gitRepo();
    write(root, 'AGENTS.md', '# Rules\n');
    for (const [rel, text] of Object.entries(files)) write(root, rel, text);
    assert.deepEqual(instructionLines(root), [], JSON.stringify(files));
  }
});

test('doctor reads an import from the folder of the file that holds it, as Claude Code does', () => {
  const root = gitRepo();
  write(root, 'AGENTS.md', '# Rules\n');
  write(root, '.claude/CLAUDE.md', '@AGENTS.md\n');
  assert.match(instructionLines(root).join('\n'), /\.claude\/CLAUDE\.md dosyasına `@\.\.\/AGENTS\.md` satırını ekle/);
});

test('doctor counts a link between CLAUDE.md and AGENTS.md as one file', (t) => {
  const root = gitRepo();
  write(root, 'AGENTS.md', lines(250));
  try {
    fs.symlinkSync('AGENTS.md', path.join(root, 'CLAUDE.md'), 'file');
  } catch (err) {
    if (err.code !== 'EPERM') throw err;
    t.skip('this Windows account may not create links');
    return;
  }
  const found = instructionLines(root);
  assert.equal(found.length, 1, found.join('\n'));
  assert.match(found[0], /250 satır/);
});
