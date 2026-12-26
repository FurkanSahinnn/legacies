import path from 'node:path';
import { patchedFiles } from './patch.mjs';
import { shellCommands } from './shell.mjs';
import { exists, readText } from './util.mjs';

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
  const exported = /^(export|set|declare)$/i.test(words[0]) || words.every((w) => /^\w+=/.test(w));
  return exported && words.some(turnsHuskyOff);
}

// The script a shell is given on its command line, as in bash -lc "..." or cmd /c ..., or on standard input.
function inlineScript(shell, args, stdin = '') {
  const posix = POSIX_SHELLS.has(shell);
  const flag = posix ? /^-[a-z]*c$/ : POWERSHELLS.has(shell) ? /^-(c|command)$/i : /^\/{1,2}[ck]$/i;
  const at = args.findIndex((a) => flag.test(a));
  if (at === -1) return args.every((a) => a.startsWith('-')) ? stdin : '';
  if (posix) return args[at + 1] || '';
  // One argument is the script itself; several are its words, whose quotes the scanner has removed.
  const words = args.slice(at + 1);
  const quote = (word) => `'${word.replaceAll("'", POWERSHELLS.has(shell) ? "''" : "'\\''")}'`;
  return words.length === 1 ? words[0] : words.map((word) => (/\s/.test(word) ? quote(word) : word)).join(' ');
}

function checkScript(text, { powershell, huskyOff = false, depth = 0 }) {
  let off = huskyOff;
  for (const words of shellCommands(text, { powershell })) {
    if (TEXT_COMMANDS.has(programName(words[0]))) continue;
    off ||= turnsHuskyOffForLater(words);
    const at = words.findIndex((w) => {
      if (/^\w+=/.test(w)) return false; // SHELL=/bin/bash is a setting, not a program
      const name = programName(w);
      return name === 'git' || name === 'cmd' || POSIX_SHELLS.has(name) || POWERSHELLS.has(name);
    });
    if (at === -1) continue;
    const name = programName(words[at]);
    const args = words.slice(at + 1);
    const offHere = off || words.slice(0, at).some(turnsHuskyOff);
    let reason = null;
    if (name === 'git') reason = checkGit(args, offHere);
    else if (depth < MAX_SCRIPT_DEPTH) reason = checkScript(inlineScript(name, args, words.stdin), { powershell: POWERSHELLS.has(name), huskyOff: offHere, depth: depth + 1 });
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
const CHECK_CONFIG = /^(?:\.(?:eslint|prettier|stylelint)(?:rc(?:\.\w+)?|ignore)|(?:eslint|prettier|stylelint)\.config\.\w+|\.?biome\.jsonc?|\.?ruff\.toml|\.flake8|\.?mypy\.ini|pyrightconfig\.json|\.shellcheckrc|\.editorconfig)$/i;

// Files that hold such settings next to unrelated ones: only the sections of these tools count.
const CHECK_SECTIONS = {
  'pyproject.toml': /^\s*\[{1,2}\s*tool\.(ruff|mypy)\b/,
  'setup.cfg': /^\s*\[(mypy|flake8)\b/,
};

const baseName = (file) => path.basename(String(file)).toLowerCase();

// The first line of a key's body, soon after the header. Quotes, escapes, indents and comment marks may come
// between; a digit and a capital tell it from a long path or name.
const PEM_BODY = String.raw`(?:(?!-----)[\s\S]){0,200}?(?=[A-Za-z+/]{0,31}\d)(?=[a-z\d+/]{0,31}[A-Z])[A-Za-z\d+/]{32}`;
const SECRET_PATTERNS = [
  ['AWS erişim anahtarı', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g],
  ['Anthropic API anahtarı', /\bsk-ant-[A-Za-z0-9_-]{20,}/g],
  ['OpenAI API anahtarı', /\bsk-(proj-)?[A-Za-z0-9_-]{32,}/g],
  ['Stripe gizli anahtarı', /\b(sk|rk)_live_[0-9A-Za-z]{20,}\b/g],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['Google API anahtarı', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  // The header alone is what code compares a key against; a key has a body after it.
  ['Özel anahtar', new RegExp(`-----BEGIN (?:(?:RSA|EC|DSA|OPENSSH|PGP|ENCRYPTED) )?PRIVATE KEY(?: BLOCK)?-----${PEM_BODY}`, 'g')],
];
// A key has a capital, a digit or a long unbroken run; class names such as sk-fading-circle-... are short words.
const CLASS_NAME = /^sk(?:[-_][a-z]{0,19})+$/;
const PLACEHOLDER_KEY = /(?:^|[-_])(?:your|example|placeholder|dummy|sample)(?:[-_]|$)|x{6}/i;

const DSN = /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb|rediss?|amqps?)(?:\+\w+)?:\/\/[^:\s/@]*:([^@\s/"'`]+|\{\{[^}\n]{0,80}\}\})@(\[[\da-f:]+\]|[^/\s:?"'`),;]*)/gi;
const LOCAL_HOSTS = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|host\.docker\.internal|db|postgres|mysql|mongo|redis|rabbitmq)$/i;
// Well-known defaults, and the ways a template leaves the password open:
// ${X} $X $$X $x->y $x[y] $env:X #{x} {x} {{ x }} <x> [x] %s %(x)s
const PLACEHOLDER_PASSWORD = /^(?:_*(?:(?:your|my|db)[-_]?)?pass(?:word|wd)?_*|redacted|secret|changeme|example|postgres|mysql|root|guest|admin|user|x{3,}|\*+|\.{3,}|\$\$?\w+(?:->\w+|\[[^\]]*\])?|\{.*\}|<.*>|\[.*\]|%\w|%\w+%|%\(\w+\)s)$|\$\{|\$\(|\$env:|#\{/i;
// The look-behind gives each run of characters one possible start, so a long text is read once.
const JWT = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g;

function jwtPayload(part) {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) || {};
  } catch {
    return {};
  }
}

function* secretsIn(text) {
  for (const [kind, re] of SECRET_PATTERNS) {
    for (const [value] of text.matchAll(re)) if (!PLACEHOLDER_KEY.test(value) && !CLASS_NAME.test(value)) yield { kind, value };
  }
  for (const [value, part] of text.matchAll(JWT)) {
    const { role, iss } = jwtPayload(part);
    // Every local Supabase uses the same published key, issued by supabase-demo.
    if (role === 'service_role' && iss !== 'supabase-demo') yield { kind: 'Supabase service_role anahtarı (JWT)', value };
  }
  for (const [value, password, host] of text.matchAll(DSN)) {
    if (!LOCAL_HOSTS.test(host) && !PLACEHOLDER_PASSWORD.test(password)) yield { kind: 'şifre içeren bağlantı adresi (DSN)', value };
  }
}

// Returns the kind of secret found, never the secret itself. One that `known` already holds is not new.
export function findSecret(text, known = '') {
  for (const { kind, value } of secretsIn(String(text || ''))) if (!known.includes(value)) return kind;
  return null;
}

function isSecretsFile(file) {
  const base = baseName(file);
  return base === '.env' || base === '.envrc' || base.startsWith('.env.') || base.endsWith('.env') || base === '.dev.vars';
}

// What a call does to each file: the whole new content, or edits of old and new text.
function fileChanges(toolName, input) {
  if (toolName === 'apply_patch') return patchedFiles(input);
  const file = input.file_path || input.notebook_path;
  if (!file) return [];
  if (toolName === 'Write') return [{ action: 'write', file, content: input.content, edits: [] }];
  if (toolName === 'NotebookEdit') return [{ action: 'update', file, edits: [{ old_string: '', new_string: input.new_source }] }];
  return [{ action: 'update', file, edits: toolName === 'MultiEdit' ? [input.edits].flat().filter(Boolean) : [input] }];
}

// Indents and line endings say nothing about a setting, and a diff may have dropped them.
const trimmedLines = (text) => String(text ?? '').split('\n').map((line) => line.trim()).join('\n');

// The settings of each tool in the file, as text: { ruff: '[tool.ruff]\nline-length = 88' }
function checkSettings(text, section) {
  const settings = {};
  let tool = null;
  for (const line of text.split('\n')) {
    if (/^\s*\[{1,2}\s*[A-Za-z]/.test(line)) tool = section.exec(line)?.[1] ?? null;
    if (tool && line && !line.startsWith('#')) settings[tool] = `${settings[tool] ?? ''}${line}\n`;
  }
  return settings;
}

// True when a check's existing settings would change. A new file, or a new tool's section, only adds a check.
function changesCheckConfig({ action, file, content, edits }, cwd) {
  const full = path.resolve(cwd || '.', file);
  const section = CHECK_SECTIONS[baseName(file)];
  if (!section) return CHECK_CONFIG.test(baseName(file)) && exists(full);
  const before = trimmedLines(readText(full, ''));
  const old = checkSettings(before, section);
  let after = action === 'delete' ? '' : before;
  if ((action === 'write' || action === 'add') && content !== undefined) after = trimmedLines(content);
  for (const e of edits) {
    const [from, to] = [trimmedLines(e.old_string), trimmedLines(e.new_string)];
    const anchor = e.anchor ? after.indexOf(e.anchor) : -1;
    const at = after.indexOf(from, Math.max(0, anchor));
    if (!from && anchor !== -1) after = after.replace(e.anchor, (line) => `${line}\n${to}`);
    else if (!from) after += `\n${to}`;
    else if (e.replace_all) after = after.replaceAll(from, () => to);
    else if (at !== -1) after = after.slice(0, at) + to + after.slice(at + from.length);
  }
  const updated = checkSettings(after, section);
  return Object.keys(old).some((tool) => updated[tool] !== old[tool]);
}

const deny = (reason) => ({ decision: 'deny', reason });
const ask = (reason) => ({ decision: 'ask', reason });

export function checkFileWrite(toolName, input, cwd) {
  const changes = fileChanges(toolName, input);
  const off = (name) => process.env[`LEGACIES_GUARD_${name}`] === 'off';
  for (const { file, content, edits } of off('SECRETS') ? [] : changes) {
    if (isSecretsFile(file)) continue;
    const kind = findSecret(content) || edits.map((e) => findSecret(e.new_string, String(e.old_string || ''))).find(Boolean);
    if (kind) {
      return deny(`Yazılan içerikte ${kind} var. Sırları koda, notlara ya da belgelere yazma: değeri bir ortam değişkeninden (örn. process.env.X) oku ve gerçek değeri .env.local gibi git'e girmeyen bir dosyaya koy.`);
    }
  }
  const config = off('CONFIG') ? null : changes.find((change) => changesCheckConfig(change, cwd));
  if (config) {
    return ask(`${path.basename(config.file)} bir lint/format/tip denetimi ayarı. Bir kontrolü geçmek için kuralı gevşetmek yerine kodu düzeltmek doğru yol; değişiklik gerçekten gerekiyorsa kullanıcı onaylasın.`);
  }
  return null;
}
