import path from 'node:path';
import { shellCommands } from './shell.mjs';
import { exists } from './util.mjs';

// Git subcommands whose hooks --no-verify would skip.
const HOOKED_SUBCOMMANDS = new Set(['commit', 'push', 'merge', 'rebase', 'am', 'cherry-pick', 'revert', 'pull']);
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);
const POSIX_SHELLS = new Set(['bash', 'sh', 'zsh', 'dash']);
const POWERSHELLS = new Set(['pwsh', 'powershell']);
// Commands that only print or search their arguments: a git command among those does not run.
const TEXT_COMMANDS = new Set(['echo', 'printf', 'grep', 'rg', 'write-output', 'write-host']);
const MAX_SCRIPT_DEPTH = 3;

const HUSKY_REASON = 'Git hook\'larını HUSKY ortam değişkeniyle atlamak engellendi. Hook hatasını düzelt; hook\'ları atlama.';
const HOOKS_PATH_REASON = 'core.hooksPath ayarını değiştirmek ya da geçersiz kılmak engellendi; git hook\'ları atlanmamalı.';

const programName = (word) => path.posix.basename(word.replace(/\\/g, '/')).toLowerCase().replace(/\.exe$/, '');

function isNoVerifyFlag(token) {
  return token.length >= '--no-v'.length && '--no-verify'.startsWith(token);
}

// -n means --no-verify only for commit and am. In a cluster such as -nm or -mn, letters after one that
// takes a value (or an optional attached one, such as -uno) belong to that value.
const SHORT_OPTIONS = {
  commit: { takesValue: 'mFCct', attachedValue: 'uS' },
  am: { takesValue: '', attachedValue: 'CpS' },
};

function skipsHooks(sub, args) {
  const short = SHORT_OPTIONS[sub];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--') return false;
    if (isNoVerifyFlag(arg)) return true;
    if (arg === '--message') i += 1;
    if (!short || !/^-[A-Za-z0-9]/.test(arg)) continue;
    for (let at = 1; at < arg.length; at += 1) {
      if (arg[at] === 'n') return true;
      if (short.takesValue.includes(arg[at])) {
        if (at === arg.length - 1) i += 1;
        break;
      }
      if (short.attachedValue.includes(arg[at])) break;
    }
  }
  return false;
}

// Reading the setting is fine; writing or unsetting it is not.
function changesHooksPath(args) {
  const key = args.findIndex((a) => a.toLowerCase() === 'core.hookspath');
  if (key === -1) return false;
  if (args.some((a) => /^--unset(-all)?$/.test(a)) || args.slice(0, key).includes('unset')) return true;
  if (args.slice(0, key).some((a) => /^(--get(-all|-regexp|-urlmatch)?|get)$/.test(a))) return false;
  return args.slice(key + 1).some((a) => !a.startsWith('-'));
}

function checkGit(args, huskyOff) {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) {
    if (args[i] === '-c' && /^core\.hookspath(=|$)/i.test(args[i + 1] || '')) return HOOKS_PATH_REASON;
    i += GIT_OPTIONS_WITH_VALUE.has(args[i]) ? 2 : 1;
  }
  const sub = args[i];
  const rest = args.slice(i + 1);
  if (sub === 'config') return changesHooksPath(rest) ? HOOKS_PATH_REASON : null;
  if (!HOOKED_SUBCOMMANDS.has(sub)) return null;
  if (huskyOff) return HUSKY_REASON;
  if (!skipsHooks(sub, rest)) return null;
  return `git ${sub} için --no-verify engellendi. Hook'un neden başarısız olduğunu bul ve düzelt; gerçekten atlanması gerekiyorsa kullanıcı komutu kendisi çalıştırsın.`;
}

// Husky skips its hooks for HUSKY=0; older versions read HUSKY_SKIP_HOOKS.
const turnsHuskyOff = (word) => /^HUSKY=0$/.test(word) || /^HUSKY_SKIP_HOOKS=(1|true)$/i.test(word);

// An assignment that later commands see, as opposed to one in front of a single command.
function turnsHuskyOffForLater(words) {
  const variable = /^\$env:(\w+)$/i.exec(words[0]);
  if (variable) return words[1] === '=' && turnsHuskyOff(`${variable[1].toUpperCase()}=${words[2]}`);
  const exported = /^(export|set)$/i.test(words[0]) || words.every((w) => /^\w+=/.test(w));
  return exported && words.some(turnsHuskyOff);
}

// The script a shell is given on its command line, as in bash -lc "..." or cmd /c ...
function inlineScript(shell, args) {
  const posix = POSIX_SHELLS.has(shell);
  const flag = posix ? /^-[a-z]*c$/ : POWERSHELLS.has(shell) ? /^-(c|command)$/i : /^\/{1,2}[ck]$/i;
  const at = args.findIndex((a) => flag.test(a));
  if (at === -1) return '';
  return posix ? args[at + 1] || '' : args.slice(at + 1).join(' ');
}

function checkScript(text, { powershell, huskyOff = false, depth = 0 }) {
  let off = huskyOff;
  for (const words of shellCommands(text, { powershell })) {
    if (TEXT_COMMANDS.has(programName(words[0]))) continue;
    off ||= turnsHuskyOffForLater(words);
    const at = words.findIndex((w) => {
      const name = programName(w);
      return name === 'git' || name === 'cmd' || POSIX_SHELLS.has(name) || POWERSHELLS.has(name);
    });
    if (at === -1) continue;
    const name = programName(words[at]);
    const args = words.slice(at + 1);
    const offHere = off || words.slice(0, at).some(turnsHuskyOff);
    let reason = null;
    if (name === 'git') reason = checkGit(args, offHere);
    else if (depth < MAX_SCRIPT_DEPTH) reason = checkScript(inlineScript(name, args), { powershell: POWERSHELLS.has(name), huskyOff: offHere, depth: depth + 1 });
    if (reason) return reason;
  }
  return null;
}

// Catches careless shortcuts, not deliberate evasion: variables, aliases and scripts are not followed.
export function checkShellCommand(command, { powershell = false } = {}) {
  const text = String(command || '');
  return /\bgit\b/i.test(text) ? checkScript(text, { powershell }) : null;
}

// Lint, format and type-check settings: loosening these is the classic way to make a failing check "pass".
const PROTECTED_BASENAMES = new Set([
  '.eslintrc', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.json', '.eslintrc.yml', '.eslintrc.yaml',
  'eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts', 'eslint.config.mts', 'eslint.config.cts',
  '.eslintignore', '.prettierrc', '.prettierrc.js', '.prettierrc.cjs', '.prettierrc.json', '.prettierrc.yml',
  '.prettierrc.yaml', 'prettier.config.js', 'prettier.config.cjs', 'prettier.config.mjs', '.prettierignore',
  'biome.json', 'biome.jsonc', '.biome.json', '.biome.jsonc', 'ruff.toml', '.ruff.toml', '.flake8', 'mypy.ini',
  '.mypy.ini', 'pyrightconfig.json', '.stylelintrc', '.stylelintrc.json', '.stylelintrc.yml', '.stylelintrc.yaml',
  '.stylelintrc.js', '.stylelintrc.cjs', 'stylelint.config.js', 'stylelint.config.cjs', 'stylelint.config.mjs',
  '.stylelintignore', '.shellcheckrc', '.editorconfig',
]);

export function isProtectedConfig(file) {
  return PROTECTED_BASENAMES.has(path.basename(String(file)).toLowerCase());
}

const SECRET_PATTERNS = [
  ['AWS erişim anahtarı', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/],
  ['Anthropic API anahtarı', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI API anahtarı', /\bsk-(proj-)?[A-Za-z0-9_-]{32,}/],
  ['Stripe gizli anahtarı', /\b(sk|rk)_live_[0-9A-Za-z]{20,}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Google API anahtarı', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Özel anahtar', /-----BEGIN (RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/],
];

const DSN = /\b(postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/([^:\s/@]+):([^@\s/]+)@([^/\s:]+)/gi;
const LOCAL_HOSTS = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|host\.docker\.internal|db|postgres|redis)$/i;
const PLACEHOLDER = /^(password|postgres|secret|pass|changeme|example|xxx+|\*+)$|[$<{]/i;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g;

function jwtRole(payloadPart) {
  try {
    const json = Buffer.from(payloadPart.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    return JSON.parse(json).role || null;
  } catch {
    return null;
  }
}

// Returns the kind of secret found, never the secret itself.
export function findSecret(text) {
  const s = String(text || '');
  for (const [label, re] of SECRET_PATTERNS) if (re.test(s)) return label;
  for (const m of s.matchAll(JWT)) {
    if (jwtRole(m[1]) === 'service_role') return 'Supabase service_role anahtarı (JWT)';
  }
  for (const m of s.matchAll(DSN)) {
    const [, , , password, host] = m;
    if (!LOCAL_HOSTS.test(host) && !PLACEHOLDER.test(password)) return 'şifre içeren bağlantı adresi (DSN)';
  }
  return null;
}

function isSecretsFile(file) {
  const base = path.basename(String(file)).toLowerCase();
  return base === '.env' || base.startsWith('.env.') || base.endsWith('.env') || base === '.dev.vars';
}

function writtenText(toolName, input) {
  if (toolName === 'Write') return input.content;
  if (toolName === 'Edit') return input.new_string;
  if (toolName === 'MultiEdit' && Array.isArray(input.edits)) return input.edits.map((e) => e && e.new_string).join('\n');
  if (toolName === 'NotebookEdit') return input.new_source;
  return '';
}

const deny = (reason) => ({ decision: 'deny', reason });
const ask = (reason) => ({ decision: 'ask', reason });

export function checkFileWrite(toolName, input, cwd) {
  const file = input.file_path || input.notebook_path;
  if (!file) return null;
  const off = (name) => process.env[`LEGACIES_GUARD_${name}`] === 'off';
  if (!off('SECRETS') && !isSecretsFile(file)) {
    const kind = findSecret(writtenText(toolName, input));
    if (kind) {
      return deny(`Yazılan içerikte ${kind} var. Sırları koda, notlara ya da belgelere yazma: değeri bir ortam değişkeninden (örn. process.env.X) oku ve gerçek değeri .env.local gibi git'e girmeyen bir dosyaya koy.`);
    }
  }
  if (!off('CONFIG') && isProtectedConfig(file) && exists(path.resolve(cwd || '.', file))) {
    return ask(`${path.basename(file)} bir lint/format/tip denetimi ayarı. Bir kontrolü geçmek için kuralı gevşetmek yerine kodu düzeltmek doğru yol; değişiklik gerçekten gerekiyorsa kullanıcı onaylasın.`);
  }
  return null;
}
