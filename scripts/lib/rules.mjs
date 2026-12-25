import fs from 'node:fs';
import path from 'node:path';
import { listMarkdown } from './notes.mjs';
import { anchored, excludeFile, excludePattern, isGitRepo } from './project.mjs';
import { claudeConfigDir, ensureDir, readJson, readText, toPosix, writeAtomic } from './util.mjs';

export const RULES_EXCLUDE = '/.claude/rules/*legacies*';
// Starts the lines that bring single files back into git's view, one per file. The star, as in the line above,
// tells them from a line a user wrote for the same file.
const RULES_SHOWN = '/.claude/rules/*legacies-';
const MANIFEST = '.legacies-rules.json';
const PACK_RULES_MANIFEST = '.legacies-pack-rules.json';

// Every file is installed flat as legacies-<group>-<name>.md next to the project's own rules.
export const installedRuleName = (rel) => `legacies-${rel.replace(/\//g, '-')}`;

// Earlier versions also installed the rules here, for every project; setup now removes them.
export function userRulesDir() {
  return path.join(claudeConfigDir(), 'rules');
}

export function projectRulesDir(root) {
  return path.join(root, '.claude', 'rules');
}

export function bundledRules(pluginRoot) {
  const dir = path.join(pluginRoot, 'rules');
  return listMarkdown(dir).map((file) => {
    const text = readText(file, '');
    const scoped = /^---\n[\s\S]*?^paths:/m.test(text.replace(/\r\n/g, '\n'));
    return { file, rel: toPosix(path.relative(dir, file)), text, scoped, bytes: Buffer.byteLength(text) };
  });
}

// Bytes paid in every session: rules without a paths: scope.
export function unscopedBytes(rules) {
  return rules.filter((r) => !r.scoped).reduce((n, r) => n + r.bytes, 0);
}

// The files a manifest names are deleted later, and a cloned project may bring its own manifest: only a plain
// legacies-* file name counts, never a path.
const ourNames = (names) => (Array.isArray(names) ? names.filter((n) => typeof n === 'string' && /^legacies-[^\\/]+$/.test(n)) : []);

export function installedRules(dir) {
  return ourNames(readJson(path.join(dir, MANIFEST), null)?.files);
}

const packRules = (root) => Object.entries(readJson(path.join(projectRulesDir(root), PACK_RULES_MANIFEST), null)?.packs || {});

// The packs that are on for everyone who opens the project. Claude Code keeps them in the shared settings file;
// reading it also answers for a project an earlier version set up, and in `legacies update`, which makes no
// `claude` call.
function teamPacks(root) {
  const enabled = readJson(path.join(root, '.claude', 'settings.json'), null)?.enabledPlugins || {};
  return new Set(Object.keys(enabled).filter((id) => enabled[id] === true).map((id) => /^legacies-(.+)@legacies$/.exec(id)?.[1]));
}

// Which rule files git sees. RULES_EXCLUDE hides them all, and the files of team packs are named right below it,
// so that they can be committed; a line the user adds later still wins. The manifest is theirs too, because a
// teammate's legacies removes the files it names, unless it also names a pack that is on only here. When no file
// is left to hide, no line stays. Says whether the exclude file already was like this.
function syncShownRules(root, { write = true } = {}) {
  const file = isGitRepo(root) ? excludeFile(root) : null;
  const text = file && readText(file);
  if (!text) return true;
  const team = teamPacks(root);
  const packs = packRules(root);
  // A manifest that came with a clone must not write a pattern or a second line through a file name.
  const shown = packs.filter(([id]) => team.has(id)).flatMap(([, names]) => ourNames(names)).filter((name) => /^[\w.-]+$/.test(name));
  const personal = packs.some(([id]) => !team.has(id));
  if (!personal) shown.push(PACK_RULES_MANIFEST);
  const hides = personal || installedRules(projectRulesDir(root)).length > 0;
  const [all, one] = [anchored(root, RULES_EXCLUDE), `!${anchored(root, RULES_SHOWN)}`];
  const lines = text.split('\n').filter((line) => !line.startsWith(one) && (hides || line.trim() !== all));
  const at = lines.map((line) => line.trim()).lastIndexOf(all);
  if (at !== -1 && packs.length) lines.splice(at + 1, 0, ...shown.map((name) => one + name.replace(/^\.?legacies-/, '')));
  const next = lines.join('\n');
  if (next !== text && write) fs.writeFileSync(file, next, 'utf8');
  return next === text;
}

export const shownRulesCurrent = (root) => syncShownRules(root, { write: false });

// `probe` is a rule file that must be hidden. A line that showed it is gone before git is asked about it.
function hideRules(root, probe) {
  if (!isGitRepo(root)) return null;
  syncShownRules(root);
  const git = excludePattern(root, RULES_EXCLUDE, `.claude/rules/${probe}`);
  syncShownRules(root);
  return git;
}

export function installRules(pluginRoot, dir, { projectRoot = null } = {}) {
  const rules = bundledRules(pluginRoot);
  const previous = installedRules(dir);
  const names = rules.map((r) => installedRuleName(r.rel));
  ensureDir(dir);
  rules.forEach((r, i) => writeAtomic(path.join(dir, names[i]), r.text));
  for (const name of previous) if (!names.includes(name)) fs.rmSync(path.join(dir, name), { force: true });
  // Not a .md file, so Claude Code never loads it as a rule.
  writeAtomic(path.join(dir, MANIFEST), JSON.stringify({ files: names, installedAt: new Date().toISOString() }, null, 2));
  const git = projectRoot ? hideRules(projectRoot, 'legacies-common-core.md') : null;
  return { count: rules.length, unscoped: unscopedBytes(rules), git };
}

export function uninstallRules(dir, { projectRoot = null } = {}) {
  const names = installedRules(dir);
  for (const name of names) fs.rmSync(path.join(dir, name), { force: true });
  fs.rmSync(path.join(dir, MANIFEST), { force: true });
  if (projectRoot) syncShownRules(projectRoot);
  return names.length;
}

// Plugins cannot carry rules, so each enabled pack's rules are copied into <project>/.claude/rules/
// and tracked in their own manifest; the core rules keep theirs. With `exclude: false` no line that hides rules
// is added.
export function syncPackRules(pluginRoot, root, packIds, { exclude = true } = {}) {
  const dir = projectRulesDir(root);
  const manifest = path.join(dir, PACK_RULES_MANIFEST);
  const previous = packRuleFiles(root);
  const packs = {};
  for (const id of packIds) {
    const src = path.join(pluginRoot, 'packs', id, 'rules');
    const files = fs.existsSync(src) ? fs.readdirSync(src).filter((f) => f.endsWith('.md')).sort() : [];
    if (!files.length) continue;
    packs[id] = files.map((file) => {
      writeAtomic(path.join(dir, `legacies-${file}`), fs.readFileSync(path.join(src, file), 'utf8'));
      return `legacies-${file}`;
    });
  }
  const kept = new Set(Object.values(packs).flat());
  const stale = previous.filter((name) => !kept.has(name));
  for (const name of stale) fs.rmSync(path.join(dir, name), { force: true });
  if (kept.size) writeAtomic(manifest, `${JSON.stringify({ packs, updatedAt: new Date().toISOString() }, null, 2)}\n`);
  else fs.rmSync(manifest, { force: true });
  const team = teamPacks(root);
  const personal = Object.keys(packs).find((id) => !team.has(id));
  if (exclude && personal) hideRules(root, packs[personal][0]);
  else if (previous.length || kept.size) syncShownRules(root);
  return { count: kept.size, removed: stale.length };
}

export function packRuleFiles(root) {
  return ourNames(packRules(root).flatMap(([, names]) => names));
}
