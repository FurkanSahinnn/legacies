// Checks that the real Claude Code CLI still prints what the installer reads from it. The installer's own
// tests drive a fake CLI, and a fake drifts from the real one unnoticed: built-in plugins without a folder
// once broke every setup while those tests passed. Strictly read-only: only `claude --version` and the two
// `list --json` commands run; nothing is installed, enabled, disabled or removed. Skipped without a real CLI.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeClaude, claude, claudeCommand, MARKETPLACE, parseJsonOutput, PLUGIN_ID, run, TESTED_CLAUDE } from '../scripts/lib/installer.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Per command, so a CLI that hangs is killed and fails the test instead of stalling the suite.
const TIMEOUT = 60 * 1000;
const opts = { cwd: os.homedir(), timeout: TIMEOUT };
const shown = (entry) => JSON.stringify(entry).slice(0, 300);

// The CLI is found the way the installer finds it (claudeCommand, which honours LEGACIES_CLAUDE_BIN), but a
// test fixture standing in for it is not the real thing.
async function findRealCli() {
  const override = process.env.LEGACIES_CLAUDE_BIN;
  if (override && override !== '__none__' && (/^fake-/i.test(path.basename(override)) || /[\\/]tests[\\/]fixtures[\\/]/i.test(path.resolve(override)))) {
    return { skip: `LEGACIES_CLAUDE_BIN points at a test fixture (${override}), not the real Claude Code CLI` };
  }
  const command = claudeCommand();
  if (!command) return { skip: override === '__none__' ? 'LEGACIES_CLAUDE_BIN=__none__ hides the Claude Code CLI' : 'no Claude Code CLI (claude) on PATH' };
  // Like detectEnvironment: a claude that is on PATH but does not run counts as missing.
  const res = await run(command, ['--version'], opts);
  if (res.code !== 0) return { skip: `${command.cmd} is on PATH but \`claude --version\` did not run (${res.code}): ${String(res.stderr).trim().slice(0, 200)}` };
  return { skip: false, versionText: `${res.stdout} ${res.stderr}` };
}

const cli = await findRealCli();
const skip = cli.skip;

test('claude --version prints the x.y.z the installer reads', { skip }, (t) => {
  const m = /\d+\.\d+\.\d+/.exec(cli.versionText);
  assert.ok(m, `no version in: ${cli.versionText.trim()}`);
  t.diagnostic(`Claude Code ${m[0]} (installer tested with ${TESTED_CLAUDE} and later)`);
});

test('claude plugin list --json gives entries in the shape the installer reads', { skip, timeout: 2 * TIMEOUT }, async (t) => {
  const listed = parseJsonOutput((await claude(['plugin', 'list', '--json'], opts)).stdout, null);
  assert.ok(Array.isArray(listed), 'a JSON array');
  for (const p of listed) {
    // Setup finds its own install as legacies@legacies and ECC by its ecc@ prefix.
    assert.equal(typeof p?.id, 'string', `a string id: ${shown(p)}`);
    assert.match(p.id, /^.+@[^@\s]+$/, `id is plugin@marketplace: ${shown(p)}`);
    // Matched against the scope setup installs at, and passed back as --scope.
    assert.equal(typeof p.scope, 'string', `a string scope: ${shown(p)}`);
    // "On" is read as enabled || projectEnabled: a missing pair reads as off, a string "false" as on.
    assert.ok(p.enabled != null || p.projectEnabled != null, `enabled or projectEnabled: ${shown(p)}`);
    for (const key of ['enabled', 'projectEnabled']) {
      if (p[key] != null) assert.equal(typeof p[key], 'boolean', `${key} is a boolean: ${shown(p)}`);
    }
    // Entries may have no folder (Claude Code's built-in plugins have none); a folder they have is a path.
    for (const key of ['installPath', 'readFromFolder', 'projectPath']) {
      if (p[key] != null) assert.equal(typeof p[key], 'string', `${key} is a string: ${shown(p)}`);
    }
    // Setup tells this project's install from another project's by projectPath.
    if (p.scope === 'local' || p.scope === 'project') assert.equal(typeof p.projectPath, 'string', `a ${p.scope} entry names its project: ${shown(p)}`);
  }
  for (const p of listed.filter((x) => x.id === PLUGIN_ID)) {
    assert.ok(['user', 'local', 'project'].includes(p.scope), `legacies is listed under a scope setup knows: ${shown(p)}`);
  }
  const folderless = listed.filter((p) => !p.installPath && !p.readFromFolder).length;
  t.diagnostic(`${listed.length} entries, ${folderless} without a folder, ${listed.filter((p) => p.id === PLUGIN_ID).length} of legacies`);
});

test('claude plugin marketplace list --json gives entries in the shape the installer reads', { skip, timeout: 2 * TIMEOUT }, async (t) => {
  const markets = parseJsonOutput((await claude(['plugin', 'marketplace', 'list', '--json'], opts)).stdout, null);
  assert.ok(Array.isArray(markets), 'a JSON array');
  for (const m of markets) {
    assert.equal(typeof m?.name, 'string', `a string name: ${shown(m)}`);
    // Setup warns about legacies registered from another folder only for source "directory".
    assert.equal(typeof m.source, 'string', `a string source: ${shown(m)}`);
    for (const key of ['path', 'installLocation', 'repo', 'url']) {
      if (m[key] != null) assert.equal(typeof m[key], 'string', `${key} is a string: ${shown(m)}`);
    }
    // Setup compares this folder with its own to tell "registered here" from "registered elsewhere".
    if (m.source === 'directory') assert.equal(typeof (m.path || m.installLocation), 'string', `a directory marketplace names its folder: ${shown(m)}`);
  }
  if (!markets.some((m) => m.source === 'directory')) t.diagnostic('no directory marketplace is registered here, so its folder field went unchecked');
  const ours = markets.find((m) => m.name === MARKETPLACE);
  t.diagnostic(ours ? `legacies marketplace: ${ours.source} · ${ours.path || ours.repo || ours.url || ours.installLocation}` : 'legacies marketplace is not registered here');
});

test('analyzeClaude reads the real setup and inspects every enabled plugin with a folder', { skip, timeout: 3 * TIMEOUT }, async (t) => {
  const report = await analyzeClaude({ pluginRoot: ROOT, cwd: os.homedir(), timeout: TIMEOUT });
  assert.equal(typeof report, 'object');
  if (!report.settings.ok) {
    // The user's own settings.json is broken; analyzeClaude stops there on purpose, before the lists.
    t.diagnostic(`stopped at settings.json: ${report.settings.error}`);
    return;
  }
  for (const key of ['plugins', 'legacies', 'warnings', 'notes', 'uninspected']) assert.ok(Array.isArray(report[key]), `${key} is a list`);
  // Setup goes on past a plugin it cannot read; with the real CLI that means an entry's format moved on.
  assert.deepEqual(report.uninspected, [], 'no plugin was skipped as unreadable');
  t.diagnostic(`${report.plugins.length} other enabled plugins inspected · legacies installs: ${report.legacies.length} · marketplace ${report.marketplace ? 'registered' : 'not registered'}`);
});
