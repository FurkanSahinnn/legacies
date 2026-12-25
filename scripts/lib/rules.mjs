import fs from 'node:fs';
import path from 'node:path';
import { listMarkdown } from './notes.mjs';
import { anchored, excludeFile, excludePattern, git, isGitRepo } from './project.mjs';
import { claudeConfigDir, ensureDir, exists, readJson, readText, toPosix, writeAtomic } from './util.mjs';

export const RULES_EXCLUDE = '/.claude/rules/*legacies*';
// Starts the lines that bring single files back into git's view, one per file. The star, as in the line above,
// tells them from a line a user wrote for the same file.
const RULES_SHOWN = '/.claude/rules/*legacies-';
const MANIFEST = '.legacies-rules.json';
export const PACK_RULES_MANIFEST = '.legacies-pack-rules.json';
const LOCAL_PACK_RULES_MANIFEST = '.legacies-pack-rules.local.json';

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

// Basenames of the files the project commits under .claude/rules, or null when git cannot say.
export function trackedRules(root) {
  if (!isGitRepo(root)) return new Set();
  const out = git(root, ['ls-files', '-z', '--', '.claude/rules'], { timeout: 15000 });
  return out === null ? null : new Set(out.split('\0').filter(Boolean).map((f) => path.posix.basename(f)));
}

const manifestPacks = (root, name) => Object.fromEntries(Object.entries(readJson(path.join(projectRulesDir(root), name), null)?.packs || {}).filter(([id]) => /^[\w-]+$/.test(id)).map(([id, names]) => [id, ourNames(names)]));

// Pack id -> its rule files, from both manifests. A pack in the committed one can have no file here: it is off
// for this user, or an earlier version recorded a pack that only a teammate has.
export function packRules(root) {
  const here = (name) => exists(path.join(projectRulesDir(root), name));
  const shared = Object.entries(manifestPacks(root, PACK_RULES_MANIFEST)).filter(([, names]) => names.some(here));
  return { ...Object.fromEntries(shared), ...manifestPacks(root, LOCAL_PACK_RULES_MANIFEST) };
}

const packOf = (pluginId) => /^legacies-(.+)@legacies$/.exec(pluginId)?.[1];

// The packs that are on for everyone who opens the project. Claude Code keeps them in the shared settings file;
// reading it also answers for a project an earlier version set up, and in `legacies update`, which makes no
// `claude` call.
export function teamPacks(root) {
  const enabled = readJson(path.join(root, '.claude', 'settings.json'), null)?.enabledPlugins || {};
  return new Set(Object.keys(enabled).filter((id) => enabled[id] === true).map(packOf));
}

// Which rule files git sees. RULES_EXCLUDE hides them all, and the files of team packs are named right below it,
// so that they can be committed; a line the user adds later still wins. Their manifest is among them, because a
// teammate's legacies removes the files it names, unless it is one of an earlier version that also names a pack
// that is on only here. When no file is left to hide, no line stays. Says whether the exclude file already was like this.
function syncShownRules(root, { write = true } = {}) {
  const file = isGitRepo(root) ? excludeFile(root) : null;
  const text = file && readText(file);
  if (!text) return true;
  const team = teamPacks(root);
  const packs = Object.entries(packRules(root));
  const tracked = trackedRules(root) || new Set();
  // A manifest that came with a clone must not write a pattern or a second line through a file name.
  const shown = packs.filter(([id]) => team.has(id)).flatMap(([, names]) => names).filter((name) => /^[\w.-]+$/.test(name));
  if (Object.keys(manifestPacks(root, PACK_RULES_MANIFEST)).every((id) => team.has(id))) shown.push(PACK_RULES_MANIFEST);
  // Git shows a committed file whatever is written here, so it needs no line.
  const personal = packs.some(([id, names]) => !team.has(id) && names.some((name) => !tracked.has(name)));
  const hides = personal || installedRules(projectRulesDir(root)).length > 0;
  const [all, one] = [anchored(root, RULES_EXCLUDE), `!${anchored(root, RULES_SHOWN)}`];
  const lines = text.split('\n').filter((line) => !line.startsWith(one) && (hides || line.trim() !== all));
  const at = lines.map((line) => line.trim()).lastIndexOf(all);
  if (at !== -1 && shown.length > 1) lines.splice(at + 1, 0, ...shown.map((name) => one + name.replace(/^\.?legacies-/, '')));
  const next = lines.join('\n');
  if (next !== text && write) fs.writeFileSync(file, next, 'utf8');
  return next === text;
}

export const shownRulesCurrent = (root) => syncShownRules(root, { write: false });

// `probe` is a rule file that must be hidden. A line that showed it is gone before git is asked about it.
function hideRules(root, probe) {
  if (!isGitRepo(root)) return null;
  syncShownRules(root);
  const said = excludePattern(root, RULES_EXCLUDE, `.claude/rules/${probe}`);
  syncShownRules(root);
  return said;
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
  return { count: rules.length, unscoped: unscopedBytes(rules), git: projectRoot ? hideRules(projectRoot, 'legacies-common-core.md') : null };
}

export function uninstallRules(dir, { projectRoot = null } = {}) {
  const names = installedRules(dir);
  for (const name of names) fs.rmSync(path.join(dir, name), { force: true });
  fs.rmSync(path.join(dir, MANIFEST), { force: true });
  if (projectRoot) syncShownRules(projectRoot);
  return names.length;
}

function writePackManifest(root, name, packs) {
  const file = path.join(projectRulesDir(root), name);
  const sorted = (map) => JSON.stringify(Object.entries(map).sort(([a], [b]) => (a < b ? -1 : 1)));
  if (!Object.keys(packs).length) fs.rmSync(file, { force: true });
  // The same packs again must not show up as a change in a committed manifest.
  else if (sorted(packs) !== sorted(manifestPacks(root, name))) writeAtomic(file, `${JSON.stringify({ packs, updatedAt: new Date().toISOString() }, null, 2)}\n`);
}

// Plugins cannot carry rules, so each enabled pack's rules are copied into <project>/.claude/rules/ and named in a
// manifest: PACK_RULES_MANIFEST for the packs of the team, LOCAL_PACK_RULES_MANIFEST for those on only here. What
// the project commits is the team's: such a file is neither rewritten nor deleted, and its manifest entry stays,
// unless its pack left the team with this command (`teamWide`: the plugin ids changed at project scope).
// `untouched` packs are left alone altogether. With `exclude: false` no line that hides rules is added.
// `left`, there only when needed, counts per pack the committed files that would otherwise have gone with it.
export function syncPackRules(pluginRoot, root, packIds, { exclude = true, teamWide = [], untouched = [] } = {}) {
  const dir = projectRulesDir(root);
  const tracked = trackedRules(root) || new Set();
  const team = teamPacks(root);
  const shared = manifestPacks(root, PACK_RULES_MANIFEST);
  const local = manifestPacks(root, LOCAL_PACK_RULES_MANIFEST);
  const previous = { ...shared, ...local };
  const gone = new Set(teamWide.map(packOf).filter((id) => !team.has(id)));
  const packs = {};
  for (const id of packIds) {
    const src = path.join(pluginRoot, 'packs', id, 'rules');
    const bundled = fs.existsSync(src) ? fs.readdirSync(src).filter((f) => f.endsWith('.md')).sort().map((f) => `legacies-${f}`) : [];
    const committed = previous[id]?.some((name) => tracked.has(name)) && !gone.has(id);
    const names = committed ? previous[id] : bundled;
    if (!names.length) continue;
    packs[id] = names;
    for (const name of names) {
      const file = path.join(dir, name);
      if (bundled.includes(name) && !(tracked.has(name) && exists(file))) writeAtomic(file, fs.readFileSync(path.join(src, name.slice('legacies-'.length)), 'utf8'));
    }
  }
  const kept = new Set([...Object.values(packs).flat(), ...untouched.flatMap((id) => previous[id] || [])]);
  const left = {};
  let removed = 0;
  for (const [id, names] of Object.entries(previous)) {
    for (const name of names.filter((n) => !kept.has(n) && exists(path.join(dir, n)))) {
      if (tracked.has(name) && !gone.has(id)) left[id] = (left[id] || 0) + 1;
      else {
        fs.rmSync(path.join(dir, name), { force: true });
        removed += 1;
      }
    }
  }
  const stays = (id) => !gone.has(id) && (left[id] || untouched.includes(id));
  const pick = (map, test) => Object.fromEntries(Object.entries(map).filter(([id]) => test(id)));
  const manifestTracked = tracked.has(PACK_RULES_MANIFEST);
  writePackManifest(root, PACK_RULES_MANIFEST, { ...pick(shared, (id) => stays(id) || (manifestTracked && !gone.has(id))), ...pick(packs, (id) => team.has(id)) });
  writePackManifest(root, LOCAL_PACK_RULES_MANIFEST, { ...pick(local, stays), ...pick(packs, (id) => !team.has(id)) });
  const personal = Object.keys(packs).find((id) => !team.has(id));
  if (exclude && personal) hideRules(root, packs[personal][0]);
  else if (Object.keys(previous).length || kept.size) syncShownRules(root);
  return { count: Object.values(packs).flat().length, removed, ...(Object.keys(left).length ? { left } : {}) };
}

// How a step says that committed files stayed, or '' when none did.
export function leftRules(left = {}) {
  const ids = Object.keys(left);
  return ids.length ? `git'te takip edilen ${ids.reduce((n, id) => n + left[id], 0)} kural dosyası yerinde bırakıldı (${ids.join(', ')})` : '';
}

export function packRuleFiles(root) {
  return [PACK_RULES_MANIFEST, LOCAL_PACK_RULES_MANIFEST].flatMap((name) => Object.values(manifestPacks(root, name)).flat());
}
