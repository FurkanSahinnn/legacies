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
  keyBody: 'MIIEvQIBADANBgkqhkiG' + '9w0BAQEFAASC',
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
  assert.match(findSecret(`${fake.privateKey}\n${fake.keyBody}`), /Özel anahtar/);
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

test('secret scan reads database addresses of every driver and shape', () => {
  const pw = 'Zx9' + 'kQ2mW7';
  for (const text of [
    `redis://:${pw}@cache.example.com:6379`,
    `postgresql+asyncpg://app:${pw}@db.example.com/app`,
    `mysql+pymysql://app:${pw}@db.example.com/app`,
    `postgres://app:ab$${pw}@db.example.com/app`,
    `postgres://app:a{b<${pw}@db.example.com/app`,
  ]) {
    assert.match(findSecret(text) || '', /DSN/, text);
  }
  for (const text of [
    'mysql://root:root@mysql:3306/app',
    'amqp://guest:guest@rabbitmq:5672',
    'postgres://%s:%s@%s/%s',
    'postgresql://postgres:[YOUR-PASSWORD]@db.example.com/postgres',
    'postgres://app:<password>@db.example.com/app',
    'postgres://app:$DB_PASS@db.example.com/app',
    'postgres://app:{password}@db.example.com/app',
    'postgres://app:{{ .Values.db.password }}@db.example.com/app',
  ]) {
    assert.equal(findSecret(text), null, text);
  }
});

test('secret scan tells real keys from placeholders and header checks', () => {
  assert.match(findSecret(`-----BEGIN PGP ${'PRIVATE KEY BLOCK-----'}\nVersion: GnuPG v2\n\n${fake.keyBody}`) || '', /Özel anahtar/);
  assert.match(findSecret(`const pem = "${fake.privateKey}\\n${fake.keyBody}";`) || '', /Özel anahtar/);
  for (const text of [
    'ANTHROPIC_API_KEY=sk-ant-' + 'your-api-key-goes-here',
    'OPENAI_API_KEY=sk-' + 'x'.repeat(40),
    `if (!pem.startsWith('${fake.privateKey}')) throw new Error('not a PEM private key');`,
  ]) {
    assert.equal(findSecret(text), null, text);
  }
  const demo = [{ alg: 'HS256', typ: 'JWT' }, { iss: 'supabase-demo', role: 'service_role', exp: 1983812996 }].map((o) => Buffer.from(JSON.stringify(o)).toString('base64url'));
  assert.equal(findSecret(`${demo.join('.')}.${'c'.repeat(30)}`), null, 'the key every local Supabase shares is public');
});

test('secret scan stays fast on long text without a match', () => {
  const text = ('-eyJ' + 'A'.repeat(8)).repeat(20000);
  const start = performance.now();
  assert.equal(findSecret(text), null);
  assert.ok(performance.now() - start < 1000, 'a 240 KB text takes well under the hook timeout');
});

test('file guard lets an edit keep a secret that was already there', () => {
  const root = tempDir();
  const file_path = path.join(root, 'src/db.ts');
  const line = `export const k = "${fake.aws}";`;
  assert.equal(checkFileWrite('Edit', { file_path, old_string: line, new_string: `// legacy\n${line}` }, root), null);
  assert.equal(checkFileWrite('Edit', { file_path, old_string: line, new_string: `${line}\nconst t = "${fake.github}";` }, root).decision, 'deny');
  assert.equal(checkFileWrite('Write', { file_path: path.join(root, '.envrc'), content: `export KEY=${fake.aws}` }, root), null);
});

test('file guard knows every file name of a linter or formatter config', () => {
  const root = tempDir();
  for (const name of ['.prettierrc.mjs', '.prettierrc.toml', '.prettierrc.json5', 'prettier.config.ts', 'stylelint.config.ts', '.stylelintrc.mjs', '.eslintignore', 'biome.jsonc', 'ruff.toml', 'mypy.ini']) {
    write(root, name, '');
    assert.equal(checkFileWrite('Write', { file_path: path.join(root, name), content: 'x' }, root)?.decision, 'ask', name);
  }
  write(root, 'src/prettier.ts', '');
  assert.equal(checkFileWrite('Write', { file_path: path.join(root, 'src/prettier.ts'), content: 'x' }, root), null);
});

test('file guard asks about pyproject.toml only when a linter section changes', () => {
  const root = tempDir();
  const text = '[project]\nname = "app"\nversion = "1.0"\n\n[tool.ruff.lint]\nselect = ["E", "F"]\n\n[tool.pytest.ini_options]\naddopts = "-q"\n';
  const file_path = write(root, 'pyproject.toml', text.replaceAll('\n', '\r\n'));
  const edit = (old_string, new_string) => checkFileWrite('Edit', { file_path, old_string, new_string }, root)?.decision ?? null;
  assert.equal(edit('version = "1.0"', 'version = "1.1"'), null);
  assert.equal(edit('addopts = "-q"', 'addopts = "-q -x"'), null);
  assert.equal(edit('select = ["E", "F"]', 'select = ["E"]'), 'ask');
  assert.equal(edit('[tool.ruff.lint]\nselect = ["E", "F"]\n\n', ''), 'ask');
  assert.equal(edit('\n\n[tool.pytest', '\n\n# how tests run\n[tool.pytest'), null, 'a comment is not a setting');
  assert.equal(edit('[project]', '[tool.mypy]\nstrict = true\n\n[project]'), null, 'adding a check is fine');
  assert.equal(checkFileWrite('Write', { file_path, content: text.replace('1.0', '2.0') }, root), null);
  assert.equal(checkFileWrite('Write', { file_path, content: '[project]\nname = "app"\n' }, root).decision, 'ask');
});

test('file guard reads the files inside a patch', () => {
  const root = tempDir();
  write(root, 'eslint.config.js', 'export default [strict]\n');
  write(root, 'pyproject.toml', '[project]\nversion = "1.0"\n\n[tool.ruff]\nline-length = 88\n');
  const patch = (...body) => checkFileWrite('apply_patch', { command: ['*** Begin Patch', ...body, '*** End Patch'].join('\n') }, root);
  const denied = patch('*** Update File: src/a.ts', '@@', '-old', '+new', '*** Add File: src/key.ts', `+export const k = "${fake.aws}";`);
  assert.equal(denied.decision, 'deny');
  assert.equal(patch('*** Update File: src/a.ts', '@@', ` export const k = "${fake.aws}";`, '-old', '+new'), null, 'an unchanged line is not new');
  assert.equal(patch('*** Add File: .env.local', `+KEY=${fake.aws}`), null);
  assert.equal(patch('*** Update File: eslint.config.js', '@@', '-export default [strict]', '+export default []').decision, 'ask');
  assert.equal(patch('*** Delete File: eslint.config.js').decision, 'ask');
  assert.equal(patch('*** Update File: pyproject.toml', '@@', '-version = "1.0"', '+version = "1.1"'), null);
  assert.equal(patch('*** Update File: pyproject.toml', '@@ [tool.ruff]', '-line-length = 88', '+line-length = 200').decision, 'ask');
});

test('pre-tool-use hook reads PowerShell commands as PowerShell', () => {
  const root = gitRepo();
  const decision = (command) => hook(root, 'pre-tool-use', { tool_name: 'PowerShell', tool_input: { command } }).json?.hookSpecificOutput.permissionDecision ?? null;
  assert.equal(decision("git commit -m @'\nit's; b\n'@ --no-verify"), 'deny');
  assert.equal(decision("git commit -m @'\nit's -n\n'@"), null);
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

test('shell guard reads a script given on standard input, arithmetic and variables named after a shell', () => {
  const blocked = [
    "bash <<'EOF'\ngit commit --no-verify -m x\nEOF",
    'bash -s <<EOF\ncd app\ngit commit -nm x\nEOF',
    '(( x = 1 << 2 ))\ngit commit --no-verify -m x',
    'SHELL=/bin/bash git commit --no-verify -m x',
    'cmd /c git commit --no-verify -m "a b"',
    'echo ${name%% #*}; git push --no-verify',
    'declare -x HUSKY=0; git push',
  ];
  for (const command of blocked) assert.ok(checkShellCommand(command), command);
  const allowed = [
    "bash run.sh <<'EOF'\ngit commit --no-verify\nEOF",
    "cat > notes.md <<'EOF'\ngit commit --no-verify\nEOF",
    'cmd /c git commit -m "a -n b"',
    'git commit -m "${msg:-"x -n"}"',
    'for ((i = 0; i < 3; i++)); do git commit -m "try $i"; done',
  ];
  for (const command of allowed) assert.equal(checkShellCommand(command), null, command);
});

test('shell guard finds a PowerShell here-string that touches the text before it', () => {
  const check = (command) => checkShellCommand(command, { powershell: true });
  assert.ok(check("$m+=@'\nit's\n'@\ngit commit -m $m --no-verify"));
  assert.ok(check("Invoke-Api @{Body=@'\nit's\n'@}; git commit --no-verify -m x"));
  assert.equal(check("$m+=@'\ngit commit --no-verify; it's\n'@\ngit commit -m $m"), null);
});

test('secret scan knows how each language leaves a password open in an address', () => {
  const address = (password) => `postgres://app:${password}@db.example.com/app`;
  for (const open of ['#{password}', '$env:DB_PASSWORD', '$1', '$$DB_PASS', '$cfg->password', '$config[password]']) assert.equal(findSecret(address(open)), null, open);
  assert.equal(findSecret('postgres://#{user}:#{password}@#{host}/db'), null);
  const real = 'Zx9' + 'kQ2mW7';
  assert.ok(findSecret(address(real)));
  assert.ok(findSecret(`const url = "postgres://app:${real}@" + host`));
  for (const local of ["'redis://:devpw@localhost'", '"redis://:devpw@redis"', '(postgres://app:devpw@localhost)', 'mongodb://root:devpw@localhost?authSource=admin', 'postgres://app:devpw@[::1]:5432/x']) {
    assert.equal(findSecret(local), null, local);
  }
  for (const text of ['"postgres://" + user + ":" + pw + "@" + host', '"postgres://"+user+":"+pw+"@"+host', '{"url":"redis://cache:6379","mail":"me@example.com"}']) assert.equal(findSecret(text), null, text);
  for (const open of ['your_password', 'your-password', 'mypassword', '__PASSWORD__', 'REDACTED']) assert.equal(findSecret(address(open)), null, open);
});

test('secret scan finds a private key however the code wraps it', () => {
  const [head, body] = [fake.privateKey, fake.keyBody];
  const wrapped = {
    'python bytes': `KEY = (b"${head}\\n"\n       b"${body}\\n")`,
    'joined strings': `const key = "${head}\\n" +\n${' '.repeat(24)}"${body}\\n";`,
    'json in json': `{"env": "{\\"key\\": \\"${head}\\\\n${body}\\\\n\\"}"}`,
    comment: `# ${head}\n# ${body}\n`,
  };
  for (const [name, text] of Object.entries(wrapped)) assert.ok(findSecret(text), name);
  assert.equal(findSecret(`if (!key.startsWith('${head}')) throw new Error('bad key');\nimport { load } from '../lib/authentication/private/keyLoaderFactory';`), null);
});

test('file guard follows a patch to the right lines and to the new name of a moved file', () => {
  const root = tempDir();
  write(root, 'pyproject.toml', '[tool.black]\nline-length = 88\n\n[tool.ruff]\nline-length = 88\n\nselect = ["E"]\n');
  write(root, '.env', 'A=1\n');
  write(root, 'eslint.config.js', 'export default [strict]\n');
  const patch = (...body) => checkFileWrite('apply_patch', { command: ['*** Begin Patch', ...body, '*** End Patch'].join('\n') }, root)?.decision ?? null;
  const update = (...body) => patch('*** Update File: pyproject.toml', ...body);
  assert.equal(update('@@ [tool.ruff]', '-line-length = 88', '+line-length = 200'), 'ask');
  assert.equal(update('@@ [tool.black]', '-line-length = 88', '+line-length = 200'), null);
  assert.equal(update('@@', ' line-length = 88', '', '-select = ["E"]', '+select = []'), 'ask', 'a blank context line may lack its space');
  assert.equal(update('@@', '+ignore = ["E501"]'), 'ask', 'lines without context go to the end of the file');
  write(root, 'pyproject.toml', '[tool.ruff]\nline-length = 88\n\n[project]\nname = "app"\n');
  assert.equal(update('@@ [tool.ruff]', '+ignore = ["E501"]'), 'ask');
  assert.equal(update('@@ [project]', '+version = "1.0"'), null);
  assert.equal(patch('*** Update File: .env', '*** Move to: src/config.ts', '@@', '-A=1', `+export const k = "${fake.aws}";`), 'deny');
  assert.equal(patch('*** Update File: eslint.config.js', '*** Move to: old/eslint.txt', '@@', '-export default [strict]', '+x'), 'ask');
});

test('guards stay fast on text made to be slow', () => {
  const started = process.hrtime.bigint();
  checkFileWrite('apply_patch', { command: `*** Begin Patch\n*** Add File: a${' '.repeat(300_000)}b\n+x\n*** End Patch` }, tempDir());
  checkShellCommand(`git ${'@{'.repeat(150_000)}`, { powershell: true });
  findSecret('postgres://a:{{'.repeat(20_000));
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.ok(ms < 1500, `${Math.round(ms)} ms`);
});

test('a long class name that starts with sk- is not taken for an API key', () => {
  assert.equal(findSecret('<div class="sk-fading-circle-delay-animation-container">'), null);
  assert.equal(findSecret(`const key = "sk-${'proj-'}${'aB3dE5fG7h'.repeat(4)}"`), 'OpenAI API anahtarı');
  assert.equal(findSecret('sk-' + 'q'.repeat(40)), 'OpenAI API anahtarı');

  const started = Date.now();
  for (const text of ['sk-'.repeat(50000), `sk-${'-_'.repeat(50000)}A`, `sk-${'ab-'.repeat(50000)}Z`]) findSecret(text);
  assert.ok(Date.now() - started < 2000, 'text made to be slow is still read quickly');
});
