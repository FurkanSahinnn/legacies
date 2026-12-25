import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  hasProjectOpenCode,
  installProjectOpenCode,
  openCodeLoaderFile,
  uninstallProjectOpenCode,
} from '../scripts/lib/opencode.mjs';
import { createOpenCodePlugin } from '../opencode/index.mjs';
import { cli, commit, gitRepo, initMemory, run, write } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = path.join(ROOT, 'opencode', 'index.mjs');

test('OpenCode install writes one machine-local loader and keeps git clean', () => {
  const root = gitRepo();
  const installed = installProjectOpenCode(ENTRY, root);

  assert.equal(installed.file, openCodeLoaderFile(root));
  assert.match(fs.readFileSync(installed.file, 'utf8'), /^\/\/ Managed by legacies;[\s\S]*export \{ default \} from "file:\/\//);
  assert.match(fs.readFileSync(installed.file, 'utf8'), /opencode\/index\.mjs";\n$/);
  assert.equal(hasProjectOpenCode(root), true);
  assert.equal(run(root, 'git', ['status', '--porcelain']), '');
});

test('OpenCode uninstall removes only the legacies loader', () => {
  const root = gitRepo();
  write(root, '.opencode/plugins/mine.js', 'export default {}\n');
  installProjectOpenCode(ENTRY, root);

  assert.equal(uninstallProjectOpenCode(root), true);
  assert.equal(fs.existsSync(openCodeLoaderFile(root)), false);
  assert.equal(fs.readFileSync(path.join(root, '.opencode', 'plugins', 'mine.js'), 'utf8'), 'export default {}\n');
});

test('OpenCode install refuses a loader tracked by the repository', () => {
  const root = gitRepo();
  write(root, '.opencode/plugins/legacies.js', 'export default {}\n');
  commit(root, 'team OpenCode plugin');

  assert.throws(() => installProjectOpenCode(ENTRY, root), /git'te takip ediliyor/);
  assert.equal(fs.readFileSync(openCodeLoaderFile(root), 'utf8'), 'export default {}\n');
});

test('OpenCode install does not claim a lookalike loader owned by someone else', () => {
  const root = gitRepo();
  const other = 'export { default } from "file:///somewhere/else/opencode/index.mjs";\n';
  write(root, '.opencode/plugins/legacies.js', other);

  assert.throws(() => installProjectOpenCode(ENTRY, root), /başka bir eklenti/);
  assert.equal(uninstallProjectOpenCode(root), false);
  assert.equal(fs.readFileSync(openCodeLoaderFile(root), 'utf8'), other);
});

test('opencode CLI installs, reports and removes the project adapter', () => {
  const root = gitRepo();
  const install = cli(root, ['opencode', 'install']);
  assert.equal(install.status, 0, install.stderr);
  assert.equal(hasProjectOpenCode(root), true);
  assert.match(cli(root, ['opencode', 'status']).stdout, /OpenCode plugin'i .*: var/);

  const uninstall = cli(root, ['opencode', 'uninstall']);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.equal(hasProjectOpenCode(root), false);
  assert.match(uninstall.stdout, /kaldırıldı/);
});

test('doctor reports the project OpenCode adapter', () => {
  const root = gitRepo();
  installProjectOpenCode(ENTRY, root);

  assert.match(cli(root, ['doctor']).stdout, /OpenCode adaptörü: var/);
});

function fakeContext(root) {
  const registered = { skills: [], session: {}, tool: {}, permission: {}, synthetic: [] };
  return {
    registered,
    ctx: {
      location: { directory: root, project: { id: 'project-1', directory: root, canonical: root } },
      skill: {
        async transform(callback) {
          callback({
            list: () => registered.skills,
            get: (id) => registered.skills.find((skill) => skill.id === id),
            add: (skill) => registered.skills.push(skill),
            update() {},
            remove() {},
          });
          return { async dispose() {} };
        },
      },
      session: {
        async hook(name, callback) {
          registered.session[name] = callback;
          return { async dispose() {} };
        },
        async synthetic(input) {
          registered.synthetic.push(input);
        },
      },
      tool: {
        async hook(name, callback) {
          registered.tool[name] = callback;
          return { async dispose() {} };
        },
      },
      permission: {
        async hook(name, callback) {
          registered.permission[name] = callback;
          return { async dispose() {} };
        },
      },
    },
  };
}

test('OpenCode plugin registers core skills and injects project memory without changing the prompt', async () => {
  const root = gitRepo();
  initMemory(root);
  cli(root, ['add', '--type', 'decision', '--title', 'Webhook imzası zorunlu', '--text', 'Ham gövde HMAC ile doğrulanır.']);
  const { ctx, registered } = fakeContext(root);

  await createOpenCodePlugin({ pluginRoot: ROOT, dataDir: path.join(root, '.test-runtime') }).setup(ctx);

  assert.equal(registered.skills.length, 15);
  assert.ok(registered.skills.some((skill) => skill.id === 'recall' && /Search/.test(skill.description)));
  assert.ok(registered.skills.some((skill) => skill.id === 'memory-update' && !skill.autoinvoke));
  const prompt = { sessionID: 'open-1', prompt: { text: 'Webhook imzasını nerede doğruluyoruz?' }, delivery: 'steer' };
  await registered.session.prompt(prompt);
  assert.equal(prompt.prompt.text, 'Webhook imzasını nerede doğruluyoruz?');

  const request = { sessionID: 'open-1', agent: 'build', system: [], messages: [], tools: {}, options: {} };
  await registered.session.context(request);
  assert.match(request.system.map((part) => part.text).join('\n'), /Webhook imzası zorunlu/);
});

test('OpenCode keeps what an earlier prompt brought, since the shared core delivers it only once', async () => {
  const root = gitRepo();
  write(root, 'src/billing/invoice.ts', 'export function renderInvoice() {}\n');
  commit(root, 'invoice');
  initMemory(root);
  const { ctx, registered } = fakeContext(root);
  await createOpenCodePlugin({ pluginRoot: ROOT, dataDir: path.join(root, '.test-runtime') }).setup(ctx);
  const systemAfter = async (text) => {
    await registered.session.prompt({ sessionID: 'open-2', prompt: { text } });
    const request = { sessionID: 'open-2', system: [] };
    await registered.session.context(request);
    return request.system.map((part) => part.text).join('\n');
  };
  await systemAfter('hello there');
  const question = 'where is the auth session handled?';
  const first = await systemAfter(`fix the auth session bug: ${question}`);
  assert.match(first, /src\/auth\/session\.ts/);
  assert.match(first, /tdd-workflow'u aç/);
  const second = await systemAfter('where is the billing invoice rendered?');
  assert.match(second, /src\/billing\/invoice\.ts/);
  assert.doesNotMatch(second, /tdd-workflow'u aç/, 'a reminder is about its own prompt');
  const again = await systemAfter(question);
  assert.equal(again.split('src/auth/session.ts').length, 2, 'there, and only once');
});

test('OpenCode tool completion records edits through the shared hook core', async () => {
  const root = gitRepo();
  initMemory(root);
  const { ctx, registered } = fakeContext(root);
  await createOpenCodePlugin({ pluginRoot: ROOT, dataDir: path.join(root, '.test-runtime') }).setup(ctx);

  await registered.tool['execute.after']({
    sessionID: 'open-edit',
    tool: 'write',
    input: { filePath: path.join(root, 'src', 'new.ts'), content: 'export const x = 1\n' },
    status: 'completed',
    result: {},
  });

  const ledger = fs.readFileSync(path.join(root, '.legacies', 'state', 'sessions', 'open-edit.jsonl'), 'utf8');
  assert.match(ledger, /src\/new\.ts/);
});

test('OpenCode permission hook applies the shared shell and config guards', async () => {
  const root = gitRepo();
  write(root, 'eslint.config.js', 'export default []\n');
  const { ctx, registered } = fakeContext(root);
  await createOpenCodePlugin({ pluginRoot: ROOT, dataDir: path.join(root, '.test-runtime') }).setup(ctx);

  const shell = { sessionID: 'open-guard', action: 'bash', resources: ['git commit --no-verify'], effect: 'allow' };
  await registered.permission.evaluate(shell);
  assert.equal(shell.effect, 'deny');
  assert.match(shell.message, /--no-verify engellendi/);

  const config = { sessionID: 'open-guard', action: 'write', resources: [path.join(root, 'eslint.config.js')], effect: 'allow' };
  await registered.permission.evaluate(config);
  assert.equal(config.effect, 'ask');
  assert.match(config.message, /lint\/format\/tip/);
});

test('OpenCode permission hook checks every resource and never softens a denial', async () => {
  const root = gitRepo();
  write(root, 'eslint.config.js', 'export default []\n');
  const { ctx, registered } = fakeContext(root);
  await createOpenCodePlugin({ pluginRoot: ROOT, dataDir: path.join(root, '.test-runtime') }).setup(ctx);
  const config = path.join(root, 'eslint.config.js');

  const denied = { sessionID: 'open-guard', action: 'write', resources: [config], effect: 'deny', message: 'host rule' };
  await registered.permission.evaluate(denied);
  assert.deepEqual([denied.effect, denied.message], ['deny', 'host rule']);

  const second = { sessionID: 'open-guard', action: 'edit', resources: [path.join(root, 'src', 'a.ts'), config], effect: 'allow' };
  await registered.permission.evaluate(second);
  assert.equal(second.effect, 'ask');
});

test('OpenCode permission hook judges the text of an edit, not a whole-file write', async () => {
  const root = gitRepo();
  const file = write(root, 'pyproject.toml', '[project]\nversion = "1.0"\n\n[tool.ruff]\nline-length = 88\n');
  const { ctx, registered } = fakeContext(root);
  await createOpenCodePlugin({ pluginRoot: ROOT, dataDir: path.join(root, '.test-runtime') }).setup(ctx);
  const effect = async (action, input) => {
    const event = { sessionID: 'open-guard', action, resources: [file], metadata: { input }, effect: 'allow' };
    await registered.permission.evaluate(event);
    return event.effect;
  };
  const patch = (...lines) => ({ patchText: ['*** Begin Patch', '*** Update File: pyproject.toml', '@@', ...lines, '*** End Patch'].join('\n') });

  assert.equal(await effect('edit', { filePath: file, oldString: '"1.0"', newString: '"1.1"' }), 'allow');
  assert.equal(await effect('edit', { filePath: file, oldString: '88', newString: '200' }), 'ask');
  assert.equal(await effect('patch', patch('-version = "1.0"', '+version = "1.1"')), 'allow');
  assert.equal(await effect('patch', patch('-line-length = 88', '+line-length = 200')), 'ask');
  assert.equal(await effect('write', {}), 'allow', 'without the new text there is nothing to compare');
});

test('OpenCode checks patches and PowerShell commands before they run', async () => {
  const root = gitRepo();
  const { ctx, registered } = fakeContext(root);
  await createOpenCodePlugin({ pluginRoot: ROOT, dataDir: path.join(root, '.test-runtime') }).setup(ctx);
  const before = (tool, input) => registered.tool['execute.before']({ sessionID: 'open-guard', tool, input });

  const patchText = ['*** Begin Patch', '*** Add File: src/key.ts', `+export const k = '${'sk-proj-' + 'a'.repeat(40)}'`, '*** End Patch'].join('\n');
  await assert.rejects(before('apply_patch', { patchText }), /OpenAI API anahtarı/);
  await assert.rejects(before('patch', { patchText }), /OpenAI API anahtarı/);
  await assert.rejects(before('powershell', { command: "git commit -m @'\nit's; b\n'@ --no-verify" }), /--no-verify engellendi/);
});

test('OpenCode guards read a list of edits and an edit of every match', async () => {
  const root = gitRepo();
  const file = write(root, 'pyproject.toml', '[tool.black]\nline-length = 88\n\n[tool.ruff]\nline-length = 88\n');
  const { ctx, registered } = fakeContext(root);
  await createOpenCodePlugin({ pluginRoot: ROOT, dataDir: path.join(root, '.test-runtime') }).setup(ctx);

  const edits = [{ oldString: 'a', newString: 'b' }, { oldString: 'KEY', newString: `'${'sk-proj-' + 'a'.repeat(40)}'` }];
  await assert.rejects(registered.tool['execute.before']({ sessionID: 'open-guard', tool: 'multiedit', input: { filePath: path.join(root, 'src', 'key.ts'), edits } }), /OpenAI API anahtarı/);

  const event = { sessionID: 'open-guard', action: 'edit', resources: [file], metadata: { input: { filePath: file, oldString: '88', newString: '200', replaceAll: true } }, effect: 'allow' };
  await registered.permission.evaluate(event);
  assert.equal(event.effect, 'ask');
});

test('OpenCode blocks a secret-bearing write before the tool executes', async () => {
  const root = gitRepo();
  const { ctx, registered } = fakeContext(root);
  await createOpenCodePlugin({ pluginRoot: ROOT, dataDir: path.join(root, '.test-runtime') }).setup(ctx);

  await assert.rejects(
    registered.tool['execute.before']({
      sessionID: 'open-secret',
      tool: 'write',
      input: { filePath: path.join(root, 'src', 'key.ts'), content: `export const key = '${'sk-proj-' + 'a'.repeat(40)}'\n` },
    }),
    /OpenAI API anahtarı/,
  );
});

test('OpenCode idle hook requests one handoff after an edit window', async () => {
  const root = gitRepo();
  initMemory(root);
  const { ctx, registered } = fakeContext(root);
  await createOpenCodePlugin({ pluginRoot: ROOT, dataDir: path.join(root, '.test-runtime') }).setup(ctx);

  for (const file of ['one.ts', 'two.ts', 'three.ts']) {
    await registered.tool['execute.after']({
      sessionID: 'open-idle',
      tool: 'write',
      input: { filePath: path.join(root, 'src', file), content: '' },
      status: 'completed',
      result: {},
    });
  }
  const idle = { sessionID: 'open-idle', background: [] };
  await registered.session['experimental.idle'](idle);
  await registered.session['experimental.idle'](idle);

  assert.equal(registered.synthetic.length, 1);
  assert.match(registered.synthetic[0].text, /devir kartı/);
});

// The permission requests as OpenCode's own tools send them: one resource per command of a shell line, and a
// unified diff per file for an edit.
test('OpenCode permission hook reads the commands of a shell line one by one', async () => {
  const root = gitRepo();
  const effect = async (resources, powershell) => {
    const { ctx, registered } = fakeContext(root);
    await createOpenCodePlugin({ pluginRoot: ROOT, dataDir: path.join(root, '.test-runtime'), powershell }).setup(ctx);
    const event = { sessionID: 'open-guard', action: 'shell', resources, effect: 'allow' };
    await registered.permission.evaluate(event);
    return event.effect;
  };
  assert.equal(await effect(['git commit -m "x"', 'git log -n 1 --oneline'], false), 'allow');
  assert.equal(await effect(['git commit -m "x"', 'tail -n 5'], false), 'allow');
  assert.equal(await effect(['git add -A', 'git commit --no-verify -m "x"'], false), 'deny');
  assert.equal(await effect(["git commit -m @'\nit's -n here\n'@"], true), 'allow');
  assert.equal(await effect(["git commit -m @'\nit's\n'@ --no-verify"], true), 'deny');
});

test('OpenCode permission hook reads the diff of an edit', async () => {
  const root = gitRepo();
  write(root, 'pyproject.toml', '[project]\nversion = "1.0"\n\n[tool.ruff]\nselect = ["E", "F"]\n');
  write(root, 'eslint.config.js', 'export default []\n');
  const { ctx, registered } = fakeContext(root);
  await createOpenCodePlugin({ pluginRoot: ROOT, dataDir: path.join(root, '.test-runtime') }).setup(ctx);
  const effect = async (file, lines, resources = [file]) => {
    const patch = [`Index: ${file}`, '='.repeat(67), `--- ${file}`, `+++ ${file}`, '@@ -1,5 +1,5 @@', ...lines, ''].join('\n');
    const event = { sessionID: 'open-guard', action: 'edit', resources, metadata: { files: [{ file, patch, status: 'modified' }] }, effect: 'allow' };
    await registered.permission.evaluate(event);
    return event.effect;
  };
  const project = [' [project]', '-version = "1.0"', '+version = "1.1"', ' ', ' [tool.ruff]', ' select = ["E", "F"]'];
  const ruff = [' [project]', ' version = "1.0"', ' ', ' [tool.ruff]', '-select = ["E", "F"]', '+select = []'];
  assert.equal(await effect('pyproject.toml', project), 'allow');
  assert.equal(await effect('pyproject.toml', ruff), 'ask');
  assert.equal(await effect('src/key.ts', [`+export const k = '${'sk-proj-' + 'a'.repeat(40)}'`]), 'deny');
  assert.equal(await effect('old/eslint.txt', ['-export default []', '+x'], ['eslint.config.js', 'old/eslint.txt']), 'ask', 'a moved config is gone');
});
