import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { checkFileWrite, checkShellCommand, findSecret } from '../scripts/lib/guards.mjs';
import { gitRepo, hook, tempDir, write } from './helpers.mjs';

// Fake secrets are assembled at runtime so this file never contains a complete token.
const fake = {
  aws: 'AKIA' + 'IOSFODNN7EXAMPLE',
  github: 'ghp_' + 'a'.repeat(36),
  anthropic: 'sk-ant-' + 'b'.repeat(40),
  privateKey: '-----BEGIN ' + 'PRIVATE KEY-----',
  jwt: (role) => {
    const part = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    return `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ iss: 'supabase', role, exp: 9999999999 })}.${'c'.repeat(30)}`;
  },
};

test('shell guard blocks hook bypasses and allows look-alikes', () => {
  for (const cmd of [
    'git commit --no-verify -m "x"',
    'git commit -nm "x"',
    'git -C repo push --no-verify',
    'git commit --no-veri -m x',
    'npm run lint && git commit -n -m x',
    'HUSKY=0 git commit -m x',
    'git -c core.hooksPath=/dev/null commit -m x',
    'git config core.hooksPath .nohooks',
  ]) {
    assert.ok(checkShellCommand(cmd), `should block: ${cmd}`);
  }
  for (const cmd of [
    'git commit -m "docs: explain --no-verify"',
    'git commit -mn',
    'git push -n origin main',
    'git status',
    'npm test',
    'echo no-verify',
  ]) {
    assert.equal(checkShellCommand(cmd), null, `should allow: ${cmd}`);
  }
});

const lines = (...parts) => parts.join('\n');

test('shell guard finds a hook bypass wherever the command puts it', () => {
  for (const cmd of [
    lines('git add -A', 'git commit --no-verify -m "x"'),
    'git add -A\r\ngit commit --no-verify -m "x"',
    'git add -A & git commit --no-verify -m x',
    'git commit -m "fix: a; b" --no-verify',
    'git commit -m "a | b" -n',
    'git commit -m "a && b" --no-verify',
    lines('git commit -m "$(cat <<\'EOF\'', 'fix: a; "b"', 'EOF', ')" --no-verify'),
    lines('git commit --no-verify -F - <<EOF', 'fix: a', 'EOF'),
    '(git commit --no-verify -m x)',
    '{ git commit --no-verify -m x; }',
    'out=$(git commit --no-verify -m x 2>&1)',
    'echo "$(git commit --no-verify -m x)"',
    'git commit -m x --no-verify>out.txt',
    'if git commit -n -m x; then echo ok; fi',
    lines('git \\', '  commit --no-verify -m x'),
    'bash -c "git commit --no-verify -m x"',
    "bash -lc 'cd app && git push --no-verify'",
    'cmd /c "git commit --no-verify -m x"',
    'pwsh -NoProfile -Command "git commit --no-verify -m x"',
    'git am -n fix.patch',
    'timeout 60 git push --no-verify',
  ]) {
    assert.ok(checkShellCommand(cmd), `should block: ${cmd}`);
  }
});

test('shell guard reads only the flags of the git command itself', () => {
  for (const cmd of [
    lines('git commit -m "x"', 'git log -n 1'),
    lines("git commit -F - <<'EOF'", 'tail -n 5 works, no need for --no-verify', 'EOF'),
    lines('git commit -m "$(cat <<\'EOF\'', 'say "hi" -n --no-verify', 'EOF', ')"'),
    lines("cat > README.md <<'EOF'", 'git commit --no-verify', 'EOF'),
    'git commit -m "a; git commit --no-verify b"',
    "git commit -m $'it\\'s; git commit -n'",
    'git commit -m "--no-verify"',
    'git commit -uno -m x',
    'git commit -m x -- -n',
    'git commit -m x # not --no-verify',
    'echo git commit --no-verify',
    'grep -rn "git commit --no-verify" docs',
    lines('echo $((1 << 2))', 'git commit -m x'),
    'git merge -n topic',
    'git cherry-pick -n abc123',
  ]) {
    assert.equal(checkShellCommand(cmd), null, `should allow: ${cmd}`);
  }
});

test('shell guard blocks turning husky or the hooks folder off, not reading or mentioning them', () => {
  for (const cmd of [
    'export HUSKY=0; git commit -m x',
    lines('export HUSKY=0', 'git push'),
    'env HUSKY=0 git push',
    'HUSKY_SKIP_HOOKS=1 git commit -m x',
    'HUSKY=0 bash -c "git commit -m x"',
    'git config --unset core.hooksPath',
    'git config set core.hooksPath /dev/null',
    'git config --global core.hookspath ""',
  ]) {
    assert.ok(checkShellCommand(cmd), `should block: ${cmd}`);
  }
  for (const cmd of [
    'git config --get core.hooksPath',
    'git config get core.hooksPath',
    'git config core.hooksPath 2>/dev/null',
    'git grep core.hooksPath',
    'git commit -m "docs: explain core.hooksPath and HUSKY=0"',
    'HUSKY=1 git commit -m x',
    'HUSKY=0 npm ci && git status',
    'HUSKY=0 npm ci && git commit -m x',
  ]) {
    assert.equal(checkShellCommand(cmd), null, `should allow: ${cmd}`);
  }
});

test('shell guard reads PowerShell quoting', () => {
  for (const cmd of [
    lines("git commit -m @'", "it's; b", "'@ --no-verify"),
    lines('git add -A `', '  .; git commit `', '  --no-verify -m x'),
    'git -C "C:\\repo\\" commit --no-verify -m x',
    '& "C:\\Program Files\\Git\\cmd\\git.exe" commit --no-verify -m x',
    '$env:HUSKY = "0"; git push',
    '$env:HUSKY=0; git push',
    '$out=git commit --no-verify -m x',
    'try{git commit -n -m x}catch{}',
    'git commit -m (Get-Content msg.txt) --no-verify',
    'git commit -m "$((Get-Date).Year)" --no-verify',
  ]) {
    assert.ok(checkShellCommand(cmd, { powershell: true }), `should block: ${cmd}`);
  }
  for (const cmd of [
    lines("git commit -m @'", "it's -n and --no-verify", "'@"),
    lines('git commit -m @"', 'say "hi"; git commit -n', '"@'),
    'if ($?) { git commit -m x } else { git log -n 1 }',
    "git commit -m 'it''s; git commit -n'",
    'git commit -m "a `"b`"; git commit" ',
    '<# git commit -n #> git status',
    'git diff HEAD@{1} -- -n',
  ]) {
    assert.equal(checkShellCommand(cmd, { powershell: true }), null, `should allow: ${cmd}`);
  }
});

test('secret scan finds real kinds of secrets and ignores local or public values', () => {
  assert.match(findSecret(`const k = "${fake.aws}"`), /AWS/);
  assert.match(findSecret(`token=${fake.github}`), /GitHub/);
  assert.match(findSecret(fake.anthropic), /Anthropic/);
  assert.match(findSecret(`${fake.privateKey}\nMIIE...`), /Özel anahtar/);
  assert.match(findSecret(`SERVICE_KEY=${fake.jwt('service_role')}`), /service_role/);
  assert.equal(findSecret(`anon=${fake.jwt('anon')}`), null, 'the anon key is public by design');
  assert.match(findSecret('postgres://admin:S3cr3tPass@db.example.com:5432/app'), /DSN/);
  assert.equal(findSecret('postgres://postgres:postgres@localhost:54322/postgres'), null);
  assert.equal(findSecret('postgresql://user:${DB_PASS}@prod.example.com/app'), null);
});

test('file guard denies secrets in code, allows .env files and asks before loosening lint config', () => {
  const root = tempDir();
  write(root, '.eslintrc.json', '{}');
  assert.equal(checkFileWrite('Write', { file_path: path.join(root, 'src/db.ts'), content: `export const k = "${fake.aws}";` }, root).decision, 'deny');
  assert.equal(checkFileWrite('Write', { file_path: path.join(root, '.env.local'), content: `KEY=${fake.aws}` }, root), null);
  assert.equal(checkFileWrite('Edit', { file_path: path.join(root, '.eslintrc.json'), old_string: '{}', new_string: '{"rules":{}}' }, root).decision, 'ask');
  assert.equal(checkFileWrite('Write', { file_path: path.join(root, 'eslint.config.js'), content: 'export default []' }, root), null, 'a new config file is fine');
  assert.equal(
    checkFileWrite('MultiEdit', { file_path: path.join(root, 'a.ts'), edits: [{ old_string: 'a', new_string: `x = "${fake.github}"` }] }, root).decision,
    'deny',
  );
});

test('pre-tool-use hook emits a permission decision in any project and can be turned off', () => {
  const plain = gitRepo();
  const res = hook(plain, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command: 'git commit --no-verify -m x' } });
  assert.equal(res.json.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(res.json.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(res.json.hookSpecificOutput.permissionDecisionReason, /\[legacies\]/);
  assert.equal(hook(plain, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command: 'git status' } }).json, null);
  const off = hook(plain, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command: 'git commit --no-verify' } }, { env: { LEGACIES_GUARDS: 'off' } });
  assert.equal(off.json, null);
});
