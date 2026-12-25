import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { launcherContents, launcherFiles, launchersCurrent, planCodexHooks, removeAgentsBlock, removeCodexHooks, removeLaunchers, scriptIn, writeLaunchers } from '../scripts/lib/codex.mjs';
import { launcherScript } from '../scripts/lib/update.mjs';
import { cli, commit, gitRepo, hook, initMemory, run, tempDir, write } from './helpers.mjs';

const ECC_HOOKS = {
  hooks: {
    PreToolUse: [{ matcher: 'apply_patch|Edit|Write', hooks: [{ type: 'command', command: 'node "C:/Users/x/.codex/gateguard-codex.mjs"' }] }],
    Stop: [{ hooks: [{ type: 'command', command: 'other-tool stop' }] }],
  },
};

test('planCodexHooks keeps other hooks and is idempotent', () => {
  const once = planCodexHooks(ECC_HOOKS, 'D:\\Plugins\\legacies\\scripts\\legacies.mjs');
  const twice = planCodexHooks(once, 'D:\\Plugins\\legacies\\scripts\\legacies.mjs');
  assert.deepEqual(twice, once, 'second install changes nothing');
  assert.equal(once.hooks.Stop.length, 2, 'the other tool keeps its Stop hook');
  assert.ok(once.hooks.PreToolUse, "another tool's PreToolUse hook stays");
  assert.match(once.hooks.SessionStart[0].hooks[0].command, /node "D:\/Plugins\/legacies\/scripts\/legacies\.mjs" hook session-start --harness codex/);
  assert.equal(once.hooks.SessionStart[0].hooks[0].commandWindows, once.hooks.SessionStart[0].hooks[0].command);
  assert.equal(once.hooks.PostToolUse[0].matcher, 'apply_patch|Edit|Write|MultiEdit|NotebookEdit');
  assert.match(once.hooks.SubagentStart[0].hooks[0].command, /hook subagent-start --harness codex/);
  assert.equal(once.hooks.PreToolUse.length, 2, "legacies' guards join the other tool's hook");
  assert.equal(once.hooks.PreToolUse[1].matcher, 'Bash|apply_patch');

  const removed = removeCodexHooks(once);
  assert.deepEqual(Object.keys(removed.hooks), ['PreToolUse', 'Stop']);
});

test('removeAgentsBlock drops the block an earlier version wrote and keeps the rest', () => {
  const user = '# My rules\n\nBe concise.\n';
  const withBlock = `${user}\n<!-- legacies:start -->\n## legacies: project memory\n\n- Run legacies search first.\n<!-- legacies:end -->\n`;
  assert.equal(removeAgentsBlock(withBlock).trim(), user.trim());
});

test("removeAgentsBlock leaves the user's own blank lines alone", () => {
  const before = '# Style\n\n```python\nimport os\n\n\ndef main():\n    pass\n```\n';
  const after = '\n## Tests\n\nRun them.\n';
  const block = '<!-- legacies:start -->\n- Run legacies search first.\n<!-- legacies:end -->\n';
  assert.equal(removeAgentsBlock(`${before}\n${block}${after}`), `${before}${after}`);
});

// A Codex home with hooks turned on, plus a launcher folder, both thrown away after the test.
function codexEnv() {
  const home = tempDir('codex-home-');
  write(home, 'config.toml', '[features]\nhooks = true\n');
  return { CODEX_HOME: home, LEGACIES_BIN_DIR: tempDir('legacies-bin-') };
}

const OTHER_TOOL = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'other-tool stop' }] }] } };

test('codex install writes the hooks into the project and keeps git status clean', () => {
  const root = gitRepo();
  const install = cli(root, ['codex', 'install'], { env: codexEnv() });
  assert.equal(install.status, 0, install.stderr);
  const hooks = JSON.parse(fs.readFileSync(path.join(root, '.codex', 'hooks.json'), 'utf8'));
  assert.ok(hooks.hooks.SessionStart && hooks.hooks.UserPromptSubmit);
  assert.equal(run(root, 'git', ['status', '--porcelain']), '');
});

test("codex install leaves Codex's user folder untouched", () => {
  const env = codexEnv();
  cli(gitRepo(), ['codex', 'install'], { env });
  assert.deepEqual(fs.readdirSync(env.CODEX_HOME), ['config.toml']);
});

test('codex status reports the project hooks', () => {
  const env = codexEnv();
  const root = gitRepo();
  cli(root, ['codex', 'install'], { env });
  const status = cli(root, ['codex', 'status'], { env });
  assert.match(status.stdout, /legacies hook'ları \(\.codex\/hooks\.json\): var/);
  assert.match(status.stdout, /hook'ları açık: evet/);
});

test('codex status counts hooks as on by default and off only when config.toml says so', () => {
  const root = gitRepo();
  const home = tempDir('codex-home-');
  const env = { CODEX_HOME: home, LEGACIES_BIN_DIR: tempDir('legacies-bin-') };
  assert.match(cli(root, ['codex', 'status'], { env }).stdout, /hook'ları açık: evet/);
  write(home, 'config.toml', '[features]\nhooks = false\n');
  assert.match(cli(root, ['codex', 'status'], { env }).stdout, /hook'ları açık: HAYIR/);
});

test("codex uninstall removes legacies' hooks and keeps another tool's", () => {
  const env = codexEnv();
  const root = gitRepo();
  write(root, '.codex/hooks.json', JSON.stringify(OTHER_TOOL));
  cli(root, ['codex', 'install'], { env });
  const uninstall = cli(root, ['codex', 'uninstall'], { env });
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, '.codex', 'hooks.json'), 'utf8')), OTHER_TOOL);
});

test('codex uninstall deletes the hooks file and folder it created', () => {
  const env = codexEnv();
  const root = gitRepo();
  cli(root, ['codex', 'install'], { env });
  cli(root, ['codex', 'uninstall'], { env });
  assert.equal(fs.existsSync(path.join(root, '.codex')), false);
});

test('codex install refuses a hooks.json the repository tracks', () => {
  const root = gitRepo();
  write(root, '.codex/hooks.json', JSON.stringify(OTHER_TOOL));
  commit(root, 'team codex hooks');
  const res = cli(root, ['codex', 'install'], { env: codexEnv() });
  assert.equal(res.status, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, '.codex', 'hooks.json'), 'utf8')), OTHER_TOOL);
});

test('codex install refuses to overwrite a broken hooks.json', () => {
  const root = gitRepo();
  write(root, '.codex/hooks.json', '{ broken');
  const res = cli(root, ['codex', 'install'], { env: codexEnv() });
  assert.equal(res.status, 1);
  assert.equal(fs.readFileSync(path.join(root, '.codex', 'hooks.json'), 'utf8'), '{ broken');
});

test('codex install needs a project folder', () => {
  const res = cli(tempDir(), ['codex', 'install'], { env: codexEnv() });
  assert.equal(res.status, 2);
  assert.match(res.stderr, /proje başına/);
});

test('codex harness: apply_patch edits are recorded and the context names CLI commands', () => {
  const root = gitRepo();
  initMemory(root);
  const patch = '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-x\n+y\n*** Add File: src/b.ts\n+z\n*** End Patch';
  for (let i = 0; i < 2; i += 1) {
    const res = cli(root, ['hook', 'post-tool-use', '--harness', 'codex'], {
      input: JSON.stringify({ cwd: root, session_id: 'codex-1', tool_name: 'apply_patch', tool_input: { command: ['apply_patch', patch] } }),
    });
    assert.equal(res.status, 0);
  }
  const ledger = fs.readFileSync(path.join(root, '.legacies', 'state', 'sessions', 'codex-1.jsonl'), 'utf8');
  assert.match(ledger, /src\/a\.ts/);
  assert.match(ledger, /src\/b\.ts/);

  const start = cli(root, ['hook', 'session-start', '--harness', 'codex'], { input: JSON.stringify({ cwd: root, session_id: 'codex-1', source: 'startup' }) });
  const text = JSON.parse(start.stdout).hookSpecificOutput.additionalContext;
  assert.match(text, /legacies handoff --text/);
  assert.doesNotMatch(text, /\/legacies:remember/);
});

test('codex harness: the guards deny, and warn where Codex cannot ask', () => {
  const root = gitRepo();
  write(root, 'eslint.config.js', 'export default [strict]\n');
  const guard = (tool_name, command) => {
    const res = cli(root, ['hook', 'pre-tool-use', '--harness', 'codex'], { input: JSON.stringify({ cwd: root, session_id: 'codex-1', tool_name, tool_input: { command } }) });
    return res.stdout.trim() ? JSON.parse(res.stdout).hookSpecificOutput : null;
  };
  assert.equal(guard('Bash', 'git commit --no-verify -m x').permissionDecision, 'deny');
  assert.equal(guard('Bash', 'git status'), null);
  assert.equal(guard('apply_patch', ['*** Begin Patch', '*** Add File: src/key.ts', `+const k = '${'ghp_' + 'a'.repeat(36)}'`, '*** End Patch'].join('\n')).permissionDecision, 'deny');
  const config = guard('apply_patch', ['*** Begin Patch', '*** Update File: eslint.config.js', '@@', '-export default [strict]', '+export default []', '*** End Patch'].join('\n'));
  assert.equal(config.permissionDecision, undefined, 'Codex does not support ask');
  assert.match(config.additionalContext, /lint\/format\/tip/);
});

test('codex harness: the lead and its subagent get evidence guidance using native roles', () => {
  const root = gitRepo();
  initMemory(root);
  const env = { CLAUDE_CONFIG_DIR: tempDir('legacies-agent-policy-') };
  assert.equal(cli(root, ['multiagent', 'on'], { env }).status, 0);
  assert.equal(cli(root, ['add', '--type', 'decision', '--title', 'Verify the webhook source'], { input: 'Inspect current handlers.', env }).status, 0);
  write(root, '.legacies/config.json', JSON.stringify({ answerStyle: 'plain' }));

  const context = (event, extra = {}) => {
    const res = cli(root, ['hook', event, '--harness', 'codex'], {
      input: JSON.stringify({ cwd: root, session_id: 'codex-agent-1', ...extra }), env,
    });
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout).hookSpecificOutput.additionalContext;
  };
  const lead = context('session-start', { source: 'startup' });
  assert.match(lead, /farklı ve bağımsız bir soru/);
  assert.match(lead, /Sade, açıklayıcı ve anlaşılır/);
  assert.doesNotMatch(lead, /\| Rol \||Sonnet|Haiku/);

  const agent = context('subagent-start', { agent_id: 'codex-1', agent_type: 'explorer' });
  assert.match(agent, /Verify the webhook source/);
  assert.match(agent, /Dosya:satır kanıtını ve doğrulayamadığın noktaları/);
});

test('codex harness: stop keeps the native continuation decision', () => {
  const root = gitRepo();
  initMemory(root);
  for (const file of ['src/a.ts', 'src/b.ts', 'src/c.ts']) {
    const edit = cli(root, ['hook', 'post-tool-use', '--harness', 'codex'], {
      input: JSON.stringify({ cwd: root, session_id: 'codex-stop', tool_name: 'Edit', tool_input: { file_path: path.join(root, file) } }),
    });
    assert.equal(edit.status, 0, edit.stderr);
  }

  const stop = cli(root, ['hook', 'stop', '--harness', 'codex'], {
    input: JSON.stringify({ cwd: root, session_id: 'codex-stop', stop_hook_active: false }),
  });
  assert.equal(stop.status, 0, stop.stderr);
  const result = JSON.parse(stop.stdout);
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /3 dosya/);
});

test('rules install writes into the project but keeps git status clean', () => {
  const root = gitRepo();
  const install = cli(root, ['rules', 'install']);
  assert.equal(install.status, 0, install.stderr);
  const dir = path.join(root, '.claude', 'rules');
  const files = fs.readdirSync(dir).filter((f) => f.startsWith('legacies-'));
  assert.ok(files.length > 0, 'bundled rules copied');
  assert.equal(run(root, 'git', ['status', '--porcelain']), '', 'rules and manifest are hidden from git');
  const again = cli(root, ['rules', 'install']);
  assert.match(again.stdout, /zaten/);
  assert.equal(cli(root, ['rules', 'uninstall']).status, 0);
  assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith('legacies-')).length, 0);
  assert.equal(cli(tempDir(), ['rules', 'install']).status, 2, 'needs a project folder');
});

test('legacies context outside Claude Code names CLI commands instead of plugin skills', () => {
  const root = gitRepo();
  initMemory(root);
  const outside = cli(root, ['context'], { env: { CLAUDECODE: '' } });
  assert.match(outside.stdout, /legacies handoff --text/);
  assert.doesNotMatch(outside.stdout, /\/legacies:/);
  const inside = cli(root, ['context'], { env: { CLAUDECODE: '1' } });
  assert.match(inside.stdout, /\/legacies:handoff/);
});

test('rules uninstall removes only the files legacies installed', () => {
  const root = gitRepo();
  write(root, '.claude/rules/mine.md', 'user rule');
  cli(root, ['rules', 'install']);
  const uninstall = cli(root, ['rules', 'uninstall']);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.deepEqual(fs.readdirSync(path.join(root, '.claude', 'rules')), ['mine.md']);
});

test('rules install writes nothing into the Claude config folder', () => {
  const config = tempDir('claude-config-');
  const install = cli(gitRepo(), ['rules', 'install'], { env: { CLAUDE_CONFIG_DIR: config } });
  assert.equal(install.status, 0, install.stderr);
  assert.deepEqual(fs.readdirSync(config), []);
});

// A path a shell would change inside double quotes. Windows allows no " in a file name. No backslash either:
// Node itself refuses to run an ES module from such a path.
const ODD_FOLDER = process.platform === 'win32' ? "a $HOME `id` o'k" : 'a $HOME `id` "q" o\'k';

test('the launcher and the Codex hooks run a script whose path holds characters the shell expands', () => {
  const script = write(tempDir(), path.join(ODD_FOLDER, 'legacies.mjs'), 'process.stdout.write(JSON.stringify(process.argv.slice(1)));\n');
  const bin = tempDir('legacies-bin-');
  const before = process.env.LEGACIES_BIN_DIR;
  process.env.LEGACIES_BIN_DIR = bin;
  try {
    writeLaunchers(script);
    assert.ok(launchersCurrent(script));
    assert.equal(path.resolve(launcherScript()), script, 'update reads the path back');
    assert.ok(launcherFiles(script).includes(path.join(bin, 'legacies')), 'uninstall finds it');
    const { command } = planCodexHooks({}, script).hooks.Stop[0].hooks[0];
    if (process.platform !== 'win32') {
      assert.deepEqual(JSON.parse(run(bin, path.join(bin, 'legacies'), ['a b', '$HOME'])), [script, 'a b', '$HOME']);
      assert.deepEqual(JSON.parse(run(bin, 'sh', ['-c', command])), [script, 'hook', 'stop', '--harness', 'codex']);
    }
    assert.deepEqual(planCodexHooks(planCodexHooks({}, script), script), planCodexHooks({}, script), 'its own hooks are recognised');
    removeLaunchers(script);
    assert.deepEqual(fs.readdirSync(bin), []);
  } finally {
    if (before === undefined) delete process.env.LEGACIES_BIN_DIR;
    else process.env.LEGACIES_BIN_DIR = before;
  }
});

// cmd.exe reads a batch file in the console's code page, where the UTF-8 bytes of ş or ı are other characters,
// and takes % for a variable.
test('legacies.cmd runs a script whose path holds Turkish letters or a percent sign', () => {
  const script = write(tempDir(), path.join("Şahin'in ığ 100%", 'legacies.mjs'), 'process.stdout.write(JSON.stringify(process.argv.slice(1)));\n');
  const text = launcherContents(script, 'win32')['legacies.cmd'];
  assert.match(text, /^[\x20-\x7e\r\n]+$/, 'the same in every code page');
  assert.equal(scriptIn(text), script);
  // What cmd makes of the line: %% becomes %, and the quoted part is one argument.
  const code = /^node -e "([^"]+)" -- %\*\r$/m.exec(text)[1].replace(/%%/g, '%');
  assert.deepEqual(JSON.parse(run(tempDir(), process.execPath, ['-e', code, '--', '--json', 'a b'])), [script, '--json', 'a b']);
  const plain = 'C:\\Users\\x\\legacies\\scripts\\legacies.mjs';
  assert.equal(launcherContents(plain, 'win32')['legacies.cmd'], `@echo off\r\nnode "${plain}" %*\r\n`, 'any other path keeps the plain form');
  if (process.platform !== 'win32') return;
  const bin = tempDir('legacies-bin-');
  fs.writeFileSync(path.join(bin, 'legacies.cmd'), text);
  const res = spawnSync(`"${path.join(bin, 'legacies.cmd')}" --json "a b"`, { encoding: 'utf8', shell: true });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(JSON.parse(res.stdout), [script, '--json', 'a b']);
});
