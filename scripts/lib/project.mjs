import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ensureDir, exists, readJson, readText } from './util.mjs';

export const MEMORY_DIRNAME = '.legacies';

// Walks up to the nearest folder that holds .legacies or .git.
// It spawns no git process, so it stays cheap enough for every hook call.
export function findProjectRoot(start) {
  let dir = path.resolve(start || process.cwd());
  for (;;) {
    if (exists(path.join(dir, MEMORY_DIRNAME)) || exists(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function memoryPaths(root) {
  const base = path.join(root, MEMORY_DIRNAME);
  return {
    root,
    base,
    project: path.join(base, 'PROJECT.md'),
    state: path.join(base, 'STATE.md'),
    memory: path.join(base, 'memory'),
    index: path.join(base, 'memory', 'INDEX.md'),
    sessions: path.join(base, 'sessions'),
    archive: path.join(base, 'sessions', 'archive'),
    runtime: path.join(base, 'state'),
    config: path.join(base, 'config.json'),
  };
}

export function hasMemory(root) {
  return root != null && exists(path.join(root, MEMORY_DIRNAME));
}

export function isGitRepo(root) {
  return root != null && exists(path.join(root, '.git'));
}

// Claude Code caps a hook's context at 10,000 characters; both budgets stay below it.
const DEFAULT_CONFIG = {
  startupBudget: 8000,
  compactBudget: 9000,
  promptContext: true,
  promptBudget: 2500,
  answerStyle: 'default',
  subagentContext: true,
  subagentBudget: 4000,
  stopReminder: true,
  reminderMinFiles: 3,
  reminderIdleMinutes: 45,
  reminderCooldownMinutes: 30,
  keepSessionCards: 30,
};

// Without a memory folder (a session that only works in other projects) the defaults apply.
export function loadConfig(paths) {
  return { ...DEFAULT_CONFIG, ...((paths && readJson(paths.config, {})) || {}) };
}

// Large repositories list more than spawnSync's default 1 MB of file names.
const MAX_OUTPUT = 64 * 1024 * 1024;

export function git(root, args, { timeout = 3000, trim = true, input } = {}) {
  const res = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout, input, maxBuffer: MAX_OUTPUT, windowsHide: true });
  if (res.error || res.status !== 0) return null;
  return trim ? res.stdout.trim() : res.stdout;
}

export function gitHead(root) {
  return git(root, ['rev-parse', '--short=8', 'HEAD']);
}

export function commitsSince(root, sha) {
  const out = git(root, ['rev-list', '--count', `${sha}..HEAD`]);
  return out == null ? null : Number(out);
}

// Maps each commit to the files that differ between it and HEAD, or to null when the repository no longer
// has the commit (a rebase and a cleanup). Two git calls, however many commits: a hook runs this. A moved
// file is listed under its old name too, and names come as they are, not quoted and escaped. Returns null
// when git itself fails.
export function changedSinceEach(root, shas) {
  const list = [...new Set(shas)];
  if (!list.length) return new Map();
  const found = git(root, ['cat-file', '--batch-check'], { input: ['HEAD', ...list].map((sha) => `${sha}^{tree}\n`).join('') });
  if (found == null) return null;
  const [head, ...trees] = found.split('\n').map((line) => /^([0-9a-f]+) tree /.exec(line)?.[1] ?? null);
  if (!head) return null;
  const pairs = [...new Set(trees)].filter((tree) => tree && tree !== head).map((tree) => `${tree} ${head}`);
  const files = new Map([[head, []]]);
  if (pairs.length) {
    const out = git(root, ['diff-tree', '--stdin', '-r', '-z', '--name-only', '--no-renames'], { input: `${pairs.join('\n')}\n`, trim: false });
    if (out == null) return null;
    // Each pair's names follow a line that repeats the pair.
    let current = null;
    for (const part of out.split('\0')) {
      const header = /^([0-9a-f]{40,64}) [0-9a-f]{40,64}\n/.exec(part);
      if (header) files.set(header[1], (current = []));
      const name = header ? part.slice(header[0].length) : part;
      if (name && current) current.push(name);
    }
  }
  return new Map(list.map((sha, i) => [sha, trees[i] ? files.get(trees[i]) ?? [] : null]));
}

export function statusShort(root, limit = 20) {
  const out = git(root, ['-c', 'core.quotepath=off', 'status', '--short', '--untracked-files=normal'], { trim: false });
  if (out == null) return [];
  return out
    .split('\n')
    .filter((line) => line && !line.slice(3).startsWith(`${MEMORY_DIRNAME}/`))
    .slice(0, limit);
}

export function logSince(root, since, limit = 15) {
  const out = git(root, ['log', `--since=${since}`, `--max-count=${limit}`, '--format=%h %s']);
  return out ? out.split('\n').filter(Boolean) : [];
}

export function excludeFile(root) {
  const rel = git(root, ['rev-parse', '--git-path', 'info/exclude']);
  return rel ? path.resolve(root, rel) : null;
}

// Hides paths through .git/info/exclude, which is local to this clone, so no tracked file changes.
// `probe` is a path the pattern must cover; when git already ignores it, nothing is written.
export function excludePattern(root, pattern, probe) {
  if (git(root, ['check-ignore', '-q', '--no-index', probe]) !== null) return 'zaten git tarafından yok sayılıyor';
  const file = excludeFile(root);
  if (!file) return 'exclude dosyası bulunamadı';
  const text = readText(file, '');
  ensureDir(path.dirname(file));
  fs.appendFileSync(file, `${text && !text.endsWith('\n') ? '\n' : ''}${pattern}\n`, 'utf8');
  return `.git/info/exclude dosyasına eklendi (commit'lenen hiçbir dosya değişmedi)`;
}

// Removes only the exact line legacies added; the user's own exclude rules stay.
export function removeExcludePattern(root, pattern) {
  const file = excludeFile(root);
  if (!file || !exists(file)) return false;
  const lines = readText(file, '').split('\n');
  const kept = lines.filter((line) => line.trim() !== pattern);
  if (kept.length === lines.length) return false;
  fs.writeFileSync(file, kept.join('\n'), 'utf8');
  return true;
}
