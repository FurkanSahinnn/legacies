import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ensureDir, exists, readJson, readText, samePath, toPosix } from './util.mjs';

export const MEMORY_DIRNAME = '.legacies';

// Walks up to the nearest folder that holds .legacies or .git.
// It spawns no git process, so it stays cheap enough for every hook call.
export function findProjectRoot(start) {
  let dir = path.resolve(start || process.cwd());
  for (;;) {
    if (exists(path.join(dir, MEMORY_DIRNAME)) || isCheckout(dir)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

// A project that is still an idea: nothing at its top level but notes, a license and hidden files. Only that
// one folder is read, so hooks can ask at every start.
export function withoutCode(root) {
  try {
    return fs.readdirSync(root).every((name) => /^\.|\.(?:md|txt|rst|adoc|pdf)$|^(?:licen[cs]e|readme|docs)$/i.test(name));
  } catch {
    return false;
  }
}

// Git's own folder for this checkout: <root>/.git, or the folder a linked worktree's or submodule's .git file names.
export function gitDir(root) {
  const dotGit = path.join(root, '.git');
  try {
    if (!fs.statSync(dotGit).isFile()) return dotGit;
  } catch {
    return null;
  }
  const m = /^gitdir:\s*(.+)/.exec(readText(dotGit, ''));
  return m ? path.resolve(root, m[1].trim()) : null;
}

// Sandboxes can create empty .git mount points. Check the Git metadata, including the
// shared object store of a linked worktree, without starting a process on every hook.
export function isCheckout(root) {
  const dir = gitDir(root);
  if (!dir || !exists(path.join(dir, 'HEAD'))) return false;
  const shared = readText(path.join(dir, 'commondir'))?.trim();
  const common = shared ? path.resolve(dir, shared) : dir;
  return exists(path.join(common, 'objects')) && exists(path.join(common, 'refs'));
}

// The main checkout of a linked worktree (`git worktree add`), or null for any other folder. Only a worktree's
// git folder has a commondir file, so a submodule stays a project of its own. The worktrees of a bare
// repository have no main checkout.
function mainCheckout(root) {
  const dir = gitDir(root);
  if (!dir || dir === path.join(root, '.git')) return null;
  const common = readText(path.join(dir, 'commondir'));
  if (!common) return null;
  const shared = path.resolve(dir, common.trim());
  return path.basename(shared) === '.git' && exists(shared) ? path.dirname(shared) : null;
}

// Where the project of this checkout lives: the main checkout for a linked worktree, the folder itself otherwise.
export function projectHome(root) {
  return (root && mainCheckout(root)) || root;
}

// `root` is the checkout the code is read from, `home` the one whose folder holds the memory. They differ in a
// linked worktree without a memory of its own: git ignores .legacies, so `git worktree add` never copies it,
// and what a session records must outlive the worktree. `shown` is how messages write the memory folder, so
// that the paths open from `root`. What is computed from the checkout's files goes to `cache`, one per checkout.
export function memoryPaths(root) {
  const home = exists(path.join(root, MEMORY_DIRNAME)) ? root : projectHome(root);
  const base = path.join(home, MEMORY_DIRNAME);
  const runtime = path.join(base, 'state');
  const linked = home !== root;
  return {
    root,
    home,
    base,
    shown: linked ? toPosix(base) : MEMORY_DIRNAME,
    project: path.join(base, 'PROJECT.md'),
    state: path.join(base, 'STATE.md'),
    memory: path.join(base, 'memory'),
    index: path.join(base, 'memory', 'INDEX.md'),
    sessions: path.join(base, 'sessions'),
    archive: path.join(base, 'sessions', 'archive'),
    runtime,
    cache: linked ? path.join(runtime, 'worktrees', path.basename(gitDir(root))) : runtime,
    config: path.join(base, 'config.json'),
  };
}

export function hasMemory(root) {
  return root != null && exists(memoryPaths(root).base);
}

// Two checkouts of one repository can share a memory; it must then be read and written once.
export function sameMemory(a, b) {
  return Boolean(a && b) && samePath(memoryPaths(a).base, memoryPaths(b).base);
}

// The top folder of the git checkout `root` is in, or null. A memory can sit below it: a package of a monorepo
// that had its own before it became part of the repository around it.
export function gitTop(root) {
  if (root == null) return null;
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    if (isCheckout(dir)) return dir;
    if (path.dirname(dir) === dir) return null;
  }
}

export function isGitRepo(root) {
  return gitTop(root) != null;
}

// An empty result means the path is untracked. A failed lookup must never allow a write.
export function trackedPaths(root, rel) {
  if (!isGitRepo(root)) return [];
  const out = git(root, ['ls-files', '-z', '--', rel], { timeout: 15000, trim: false });
  return out === null ? null : out.split('\0').filter(Boolean);
}

export function fileTracked(root, rel) {
  const files = trackedPaths(root, rel);
  if (files === null) throw new Error(`${rel}: git durumu okunamadı, dosyaya dokunulmadı.`);
  return files.length > 0;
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
// file is listed under its old name too, and names come as they are, not quoted and escaped. They are relative
// to `root`, and files outside it are left out. Returns null when git itself fails.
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
    const out = git(root, ['diff-tree', '--stdin', '-r', '-z', '--name-only', '--no-renames', '--relative'], { input: `${pairs.join('\n')}\n`, trim: false });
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

// `.` leaves out what lies outside `root` when it is a folder below the top of the checkout.
export function statusShort(root, limit = 20) {
  const out = git(root, ['-c', 'core.quotepath=off', 'status', '--short', '--untracked-files=normal', '--', '.'], { trim: false });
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

// git reads the patterns in info/exclude from the top of the checkout. legacies writes them for its project
// folder (`/.legacies/`), so in a project below the top they get that folder in front.
function anchored(root, pattern) {
  const prefix = (git(root, ['rev-parse', '--show-prefix'], { trim: false }) || '').replace(/\r?\n$/, '');
  return `/${prefix.replace(/[\\*?[\]]/g, '\\$&')}${pattern.slice(1)}`;
}

// Hides paths through .git/info/exclude, which is local to this clone, so no tracked file changes.
// `probe` is a path in `root` the pattern must cover; when git already ignores it, nothing is written.
export function excludePattern(root, pattern, probe) {
  if (git(root, ['check-ignore', '-q', '--no-index', probe]) !== null) return 'zaten git tarafından yok sayılıyor';
  const file = excludeFile(root);
  if (!file) return 'exclude dosyası bulunamadı';
  const text = readText(file, '');
  ensureDir(path.dirname(file));
  fs.appendFileSync(file, `${text && !text.endsWith('\n') ? '\n' : ''}${anchored(root, pattern)}\n`, 'utf8');
  return `.git/info/exclude dosyasına eklendi (commit'lenen hiçbir dosya değişmedi)`;
}

// Removes only the exact line legacies added; the user's own exclude rules stay.
export function removeExcludePattern(root, pattern) {
  const file = excludeFile(root);
  if (!file || !exists(file)) return false;
  const ours = anchored(root, pattern);
  const lines = readText(file, '').split('\n');
  const kept = lines.filter((line) => line.trim() !== ours);
  if (kept.length === lines.length) return false;
  fs.writeFileSync(file, kept.join('\n'), 'utf8');
  return true;
}
