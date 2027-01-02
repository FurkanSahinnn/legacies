// A project whose .legacies sits below the top of a git checkout, as in one package of a monorepo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installProjectCodex, uninstallProjectCodex } from '../scripts/lib/codex.mjs';
import { installProjectOpenCode, openCodeFileTracked, uninstallProjectOpenCode } from '../scripts/lib/opencode.mjs';
import { excludePattern, findProjectRoot, isGitRepo, removeExcludePattern } from '../scripts/lib/project.mjs';
import { installRules, projectRulesDir, syncPackRules, uninstallRules } from '../scripts/lib/rules.mjs';
import { pullPlan } from '../scripts/lib/update.mjs';
import { cli, commit, gitRepo, hook, run, tempDir, write } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const status = (dir) => run(dir, 'git', ['status', '--porcelain', '-uall']);
const excludeText = (top) => fs.readFileSync(path.join(top, '.git', 'info', 'exclude'), 'utf8');
const context = (res) => res.json?.hookSpecificOutput?.additionalContext || '';

// A folder that had its memory before it became part of the repository around it.
function packageWithMemory(name = 'packages/web') {
  const top = gitRepo();
  const pkg = path.join(top, name);
  write(pkg, 'src/cart/totals.ts', 'export function cartTotals() { return 0; }\n');
  write(top, 'packages/api/src/server.ts', 'export const server = 1;\n');
  commit(top, 'packages');
  fs.mkdirSync(path.join(pkg, '.legacies'), { recursive: true });
  const init = cli(pkg, ['init']);
  assert.equal(init.status, 0, init.stderr);
  return { top, pkg, init };
}

test('a memory below the top of a checkout is hidden from git', () => {
  const { top, pkg, init } = packageWithMemory();
  assert.equal(findProjectRoot(path.join(pkg, 'src')), pkg);
  assert.doesNotMatch(init.stdout, /git reposu değil/);
  assert.equal(status(top), '');
  assert.match(cli(pkg, ['doctor']).stdout, /Git: evet[\s\S]*Git'ten gizli: evet/);
});

test('a folder name with glob characters is hidden by its own name only', () => {
  const { top, pkg } = packageWithMemory('apps/[id] çay');
  assert.equal(status(top), '');
  write(top, 'apps/i çay/.legacies/x.md', 'x\n');
  assert.match(status(top), /\.legacies\/x\.md/);
  removeExcludePattern(pkg, '/.legacies/');
  assert.match(status(pkg), /\.legacies\/PROJECT\.md/);
});

test('the rules, the Codex hooks and the OpenCode adapter of a package stay out of git and leave no exclude line behind', () => {
  const { top, pkg } = packageWithMemory();
  const before = excludeText(top);
  assert.equal(cli(pkg, ['rules', 'install']).status, 0);
  installProjectCodex('/x/legacies.mjs', pkg);
  installProjectOpenCode('/x/opencode/index.mjs', pkg);
  assert.equal(status(top), '');
  assert.equal(cli(pkg, ['rules', 'uninstall']).status, 0);
  uninstallProjectCodex(pkg);
  uninstallProjectOpenCode(pkg);
  assert.equal(excludeText(top), before);
});

test('the pack rules of a package stay out of git and leave no exclude line behind', () => {
  const { top, pkg } = packageWithMemory('apps/[id]');
  installRules(ROOT, projectRulesDir(pkg), { projectRoot: pkg });
  syncPackRules(ROOT, pkg, ['go', 'react']);
  assert.equal(status(top), '');
  uninstallRules(projectRulesDir(pkg), { projectRoot: pkg });
  assert.equal(status(top), '', 'the pack rules still need the line');
  syncPackRules(ROOT, pkg, []);
  assert.doesNotMatch(excludeText(top), /rules/);
});

test('adapter files that a package commits are not written over', () => {
  const { top, pkg } = packageWithMemory();
  write(pkg, '.codex/hooks.json', '{}\n');
  write(pkg, '.opencode/plugins/legacies.js', 'export default 1;\n');
  commit(top, 'team hooks');
  assert.throws(() => installProjectCodex('/x/legacies.mjs', pkg), /takip ediliyor/);
  assert.equal(openCodeFileTracked(pkg), true);
});

test('the exclude line of the project at the top survives when the one below it goes', () => {
  const { top, pkg } = packageWithMemory();
  excludePattern(top, '/.legacies/', '.legacies');
  removeExcludePattern(pkg, '/.legacies/');
  assert.deepEqual(excludeText(top).split('\n').filter((l) => l.includes('legacies')), ['/.legacies/']);
});

test('a note of a package goes stale with the code of that package, not with the code around it', () => {
  const { top, pkg } = packageWithMemory();
  cli(pkg, ['add', '--type', 'gotcha', '--title', 'Totals skip gift cards', '--paths', 'src/cart/**', '--text', 'x']);
  const note = path.join(pkg, '.legacies', 'memory', 'gotcha', 'totals-skip-gift-cards.md');
  assert.match(fs.readFileSync(note, 'utf8'), /^verified: .*@[0-9a-f]{8}/m);
  write(top, 'src/cart/totals.ts', 'elsewhere\n');
  commit(top, 'same path, other project');
  assert.match(cli(pkg, ['stale']).stdout, /Bayat not yok/);
  write(pkg, 'src/cart/totals.ts', 'export function cartTotals() { return 1; }\n');
  commit(top, 'totals');
  assert.match(cli(pkg, ['stale']).stdout, /totals-skip-gift-cards[\s\S]*değişenler: src\/cart\/totals\.ts/);
  assert.equal(cli(pkg, ['verify', 'memory/gotcha/totals-skip-gift-cards.md']).status, 0);
  assert.match(cli(pkg, ['stale']).stdout, /Bayat not yok/);
});

test('a session in a package sees its uncommitted changes and finds its files, not those of other packages', () => {
  const { top, pkg } = packageWithMemory();
  write(pkg, 'src/cart/totals.ts', 'changed\n');
  write(top, 'packages/api/src/server.ts', 'changed\n');
  const text = context(hook(pkg, 'session-start', { source: 'startup' }));
  assert.match(text, / M src\/cart\/totals\.ts/);
  assert.doesNotMatch(text, /server\.ts/);
  assert.match(context(hook(pkg, 'user-prompt-submit', { prompt: 'where are the cart totals computed' })), /src\/cart\/totals\.ts/);
});

test('words of an edit that is not staged yet are found in a package', () => {
  const { pkg } = packageWithMemory();
  const near = (word) => cli(pkg, ['vocab', word]).stdout;
  write(pkg, 'src/cart/totals.ts', 'export const voucherBalance = 1;\n');
  assert.match(near('voucher'), /voucher \(/);
  write(pkg, 'src/cart/totals.ts', 'export const parcelWeights = 1;\n');
  assert.match(near('parcel'), /parcel \(/);
});

test('a package of a linked worktree and of a submodule is hidden from git too', () => {
  const { top } = packageWithMemory();
  const linked = path.join(tempDir('legacies-wt-'), 'feature');
  run(top, 'git', ['worktree', 'add', '-q', '-b', 'feature', linked]);
  const other = gitRepo();
  write(other, 'packages/web/a.ts', 'a\n');
  commit(other, 'web');
  run(top, 'git', ['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', other, 'vendor/other']);
  for (const checkout of [linked, path.join(top, 'vendor', 'other')]) {
    const pkg = path.join(checkout, 'packages', 'web');
    fs.mkdirSync(path.join(pkg, '.legacies'));
    assert.equal(cli(pkg, ['init']).status, 0);
    assert.equal(status(checkout), '');
  }
});

test('legacies update does not pull the repository around a copy that is no checkout itself', () => {
  const top = gitRepo();
  write(top, 'vendor/legacies/README.md', 'copy\n');
  commit(top, 'vendored');
  const copy = path.join(top, 'vendor', 'legacies');
  assert.equal(isGitRepo(copy), true);
  assert.match(pullPlan(copy).refuse[0], /git deposu değil/);
});

test('an empty .git directory does not turn a parent into a checkout', () => {
  const parent = tempDir();
  const child = path.join(parent, 'child');
  fs.mkdirSync(path.join(parent, '.git'));
  fs.mkdirSync(child);
  assert.equal(findProjectRoot(child), null);
  assert.equal(isGitRepo(child), false);
  assert.equal(cli(child, ['init']).status, 0);
  assert.ok(fs.existsSync(path.join(child, '.legacies/PROJECT.md')));
  assert.ok(!fs.existsSync(path.join(parent, '.legacies')));
});
