import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { listMarkdown } from './notes.mjs';
import { excludePattern, isGitRepo, removeExcludePattern, trackedPaths } from './project.mjs';
import { claudeConfigDir, ensureDir, exists, readJson, readText, toPosix, writeAtomic } from './util.mjs';

export const RULES_EXCLUDE = '/.claude/rules/*legacies*';
const MANIFEST = '.legacies-rules.json';
const PACK_RULES_MANIFEST = '.legacies-pack-rules.json';
// Used instead in a project that commits the file above, as earlier versions let a team do.
const OWN_PACK_RULES_MANIFEST = '.legacies-pack-rules.local.json';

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
  const files = trackedPaths(root, '.claude/rules');
  return files === null ? null : new Set(files.map((f) => path.posix.basename(f)));
}

function checkedRules(root) {
  const tracked = trackedRules(root);
  if (!tracked) throw new Error(`${root}: git durumu okunamadı, kurallara dokunulmadı.`);
  return tracked;
}

const manifestPacks = (root, name) => Object.fromEntries(Object.entries(readJson(path.join(projectRulesDir(root), name), null)?.packs || {}).filter(([id]) => /^[\w-]+$/.test(id)).map(([id, names]) => [id, ourNames(names)]));

// Pack id -> its rule files. A committed manifest can name a pack that has no file here.
export function packRules(root) {
  const here = (name) => exists(path.join(projectRulesDir(root), name));
  const listed = Object.entries(manifestPacks(root, PACK_RULES_MANIFEST)).filter(([, names]) => names.some(here));
  return { ...Object.fromEntries(listed), ...manifestPacks(root, OWN_PACK_RULES_MANIFEST) };
}

const digest = (text) => createHash('sha256').update(text).digest('hex');

export function installRules(pluginRoot, dir, { projectRoot = null, refresh = false } = {}) {
  const rules = bundledRules(pluginRoot);
  const manifest = readJson(path.join(dir, MANIFEST));
  const previous = ourNames(manifest?.files);
  const names = rules.map((r) => installedRuleName(r.rel));
  // Check every write and removal before changing even the first file.
  const tracked = checkedRules(projectRoot);
  const shared = [...previous, ...names, MANIFEST].find((name) => tracked.has(name));
  if (shared) return { skipped: `.claude/rules/${shared} git'te takip ediliyor, kurallara dokunulmadı.` };
  const conflict = names.find((name) => !previous.includes(name) && exists(path.join(dir, name)));
  if (conflict) return { skipped: `${conflict} legacies tarafından kurulmamış, kurallara dokunulmadı.` };
  const hashes = Object.fromEntries(rules.map((r, i) => [names[i], digest(r.text)]));
  // Setup may be repeated for an unrelated component. Only an explicit update
  // refreshes manually edited copies. Older manifests have no content hashes.
  if (!refresh) {
    for (const name of previous) {
      const file = path.join(dir, name);
      if (!exists(file)) continue;
      const expected = manifest.hashes?.[name] ?? hashes[name];
      if (digest(fs.readFileSync(file)) !== expected) {
        return { skipped: `${name} içeriği farklı, kurallara dokunulmadı. Yerel değişiklikleri yedekledikten sonra yenilemek için legacies update --no-pull çalıştır.` };
      }
    }
  }
  ensureDir(dir);
  rules.forEach((r, i) => writeAtomic(path.join(dir, names[i]), r.text));
  for (const name of previous) if (!names.includes(name)) fs.rmSync(path.join(dir, name), { force: true });
  // Not a .md file, so Claude Code never loads it as a rule.
  writeAtomic(path.join(dir, MANIFEST), JSON.stringify({ files: names, hashes, installedAt: new Date().toISOString() }, null, 2));
  const git = projectRoot && isGitRepo(projectRoot) ? excludePattern(projectRoot, RULES_EXCLUDE, '.claude/rules/legacies-common-core.md') : null;
  return { count: rules.length, unscoped: unscopedBytes(rules), git };
}

// One line hides the core and the pack rules; it leaves with the last of them.
function unhideWhenEmpty(root) {
  if (isGitRepo(root) && !ownRules(root).length && !packRuleFiles(root).length) removeExcludePattern(root, RULES_EXCLUDE);
}

// Deletes rule files except those the project commits. Returns how many went and how many stayed.
function deleteRules(dir, names, tracked) {
  const there = names.filter((name) => exists(path.join(dir, name)));
  const gone = there.filter((name) => !tracked.has(name));
  for (const name of gone) fs.rmSync(path.join(dir, name), { force: true });
  return { removed: gone.length, left: there.length - gone.length };
}

export function uninstallRules(dir, { projectRoot = null } = {}) {
  const tracked = checkedRules(projectRoot);
  const result = deleteRules(dir, installedRules(dir), tracked);
  if (!tracked.has(MANIFEST)) fs.rmSync(path.join(dir, MANIFEST), { force: true });
  if (projectRoot) unhideWhenEmpty(projectRoot);
  return result;
}

// Plugins cannot carry rules, so each enabled pack's rules are copied into <project>/.claude/rules/, hidden from
// git, and named in a manifest. A file the project commits is neither rewritten nor deleted. `untouched` packs
// are left alone altogether. `left` counts the committed files that would otherwise have gone.
export function syncPackRules(pluginRoot, root, packIds, { untouched = [] } = {}) {
  const dir = projectRulesDir(root);
  const tracked = checkedRules(root);
  if (tracked.has(PACK_RULES_MANIFEST) && tracked.has(OWN_PACK_RULES_MANIFEST)) {
    throw new Error(`${OWN_PACK_RULES_MANIFEST} git'te takip ediliyor, paket kurallarına dokunulmadı.`);
  }
  const previous = packRules(root);
  const packs = Object.fromEntries(untouched.filter((id) => previous[id]).map((id) => [id, previous[id]]));
  const written = [];
  for (const id of packIds) {
    const src = path.join(pluginRoot, 'packs', id, 'rules');
    const files = fs.existsSync(src) ? fs.readdirSync(src).filter((f) => f.endsWith('.md')).sort() : [];
    if (!files.length) continue;
    packs[id] = files.map((file) => `legacies-${file}`);
    for (const file of files) {
      const target = path.join(dir, `legacies-${file}`);
      if (!tracked.has(`legacies-${file}`)) writeAtomic(target, fs.readFileSync(path.join(src, file), 'utf8'));
      written.push(`legacies-${file}`);
    }
  }
  const kept = new Set(Object.values(packs).flat());
  const { removed, left } = deleteRules(dir, Object.values(previous).flat().filter((name) => !kept.has(name)), tracked);
  const committed = tracked.has(PACK_RULES_MANIFEST) ? manifestPacks(root, PACK_RULES_MANIFEST) : null;
  const own = committed ? Object.fromEntries(Object.entries(packs).filter(([id, names]) => names.some((name) => !committed[id]?.includes(name)))) : packs;
  const manifest = path.join(dir, committed ? OWN_PACK_RULES_MANIFEST : PACK_RULES_MANIFEST);
  if (Object.keys(own).length) writeAtomic(manifest, `${JSON.stringify({ packs: own, updatedAt: new Date().toISOString() }, null, 2)}\n`);
  else fs.rmSync(manifest, { force: true });
  const hidden = written.find((name) => !tracked.has(name));
  if (hidden && isGitRepo(root)) excludePattern(root, RULES_EXCLUDE, `.claude/rules/${hidden}`);
  else unhideWhenEmpty(root);
  return { count: written.length, removed, left };
}

// What a step that deletes rules reports.
export const removedRules = ({ removed, left }) => `${removed} dosya${left ? `; git'te takip edilen ${left} kural dosyası yerinde bırakıldı` : ''}`;

// The files legacies may delete here: what the project commits is not among them.
const uncommitted = (root, names) => {
  if (!names.length) return [];
  const tracked = checkedRules(root);
  return names.filter((name) => !tracked.has(name));
};
export const ownRules = (root) => uncommitted(root, installedRules(projectRulesDir(root)));
export const packRuleFiles = (root) => uncommitted(root, Object.values(packRules(root)).flat());
