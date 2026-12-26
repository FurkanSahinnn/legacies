// The copies Codex keeps of legacies' plugins. Codex loads a plugin's skills from its own cache, which a
// newer marketplace folder does not change: only `codex plugin add` copies them again. What is installed
// is read from Codex's files, because `codex plugin list` fails as a whole when one plugin is broken.
import fs from 'node:fs';
import path from 'node:path';
import { codexHome, shownPath } from './codex.mjs';
import { codexCommand, lastLines, MARKETPLACE, run } from './installer.mjs';
import { compareVersions, exists, pathKey, readJson, readText } from './util.mjs';

// What Codex uses of a plugin; its hooks and commands are Claude Code's.
const USED = ['.codex-plugin', 'skills'];
const CORE = 'legacies';

// A TOML string: 'as written' (how Codex writes a Windows path) or "with escapes".
function tomlString(raw) {
  const text = /^(?:'([^']*)'|("(?:[^"\\]|\\.)*"))/.exec(raw);
  if (!text) return null;
  if (text[1] != null) return text[1];
  try {
    return JSON.parse(text[2]);
  } catch {
    return null;
  }
}

// The two kinds of tables the CLI writes for this marketplace: [marketplaces.legacies] and
// [plugins."<name>@legacies"].
export function readCodexConfig(text) {
  const config = { marketplace: null, plugins: [] };
  let table = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) {
      const plugin = /^\s*\[\s*plugins\s*\.\s*(["'])([^"'@]+)@([^"'@]+)\1\s*\]/.exec(line);
      const market = /^\s*\[\s*marketplaces\s*\.\s*(["']?)([\w-]+)\1\s*\]/.exec(line);
      table = null;
      if (plugin?.[3] === MARKETPLACE && /^legacies(-[a-z0-9]+)*$/.test(plugin[2])) config.plugins.push((table = { name: plugin[2], enabled: true }));
      else if (market?.[2] === MARKETPLACE) config.marketplace = table = {};
      continue;
    }
    const pair = table && /^\s*(\w+)\s*=\s*(.*)$/.exec(line);
    if (!pair) continue;
    if (pair[1] === 'enabled') table.enabled = !/^false\b/.test(pair[2]);
    else if (pair[1] === 'source' || pair[1] === 'source_type') table[pair[1]] = tomlString(pair[2]);
  }
  return config;
}

function filesUnder(dir) {
  const files = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = path.join(rel, e.name);
      if (e.isDirectory()) walk(child);
      else if (e.isFile()) files.push(child);
    }
  };
  if (exists(dir)) walk('');
  return files.sort();
}

function sameFiles(a, b) {
  const files = filesUnder(a);
  if (files.join('\n') !== filesUnder(b).join('\n')) return false;
  return files.every((f) => fs.readFileSync(path.join(a, f)).equals(fs.readFileSync(path.join(b, f))));
}

// The cache holds <plugin>/<version>/; a newer version replaces the older one.
function cachedCopy(name) {
  const dir = path.join(codexHome(), 'plugins', 'cache', MARKETPLACE, name);
  const versions = exists(dir) ? fs.readdirSync(dir).sort((a, b) => compareVersions(a, b) || 0) : [];
  const version = versions[versions.length - 1] || null;
  return { version, dir: version && path.join(dir, version) };
}

// One part per plugin that is on in Codex. A plugin that is off is left out: `codex plugin add` would turn
// it on again. A marketplace of another folder or a git address is the user's choice; only the way to
// bring it up to date is named.
export function codexPluginParts(pluginRoot) {
  const { marketplace, plugins } = readCodexConfig(readText(path.join(codexHome(), 'config.toml'), ''));
  if (!marketplace) return [];
  const local = marketplace.source_type !== 'git';
  const folder = local && marketplace.source ? marketplace.source.replace(/^\\\\\?\\(?!UNC\\)/, '') : null;
  const fromHere = folder && pathKey(folder) === pathKey(pluginRoot);
  const command = codexCommand();
  const parts = [];
  for (const { name } of plugins.filter((p) => p.enabled)) {
    const source = name === CORE ? pluginRoot : path.join(pluginRoot, 'packs', name.slice(CORE.length + 1));
    const part = { id: 'codex', label: `Codex plugin'i ${name}` };
    const add = `codex plugin add ${name}@${MARKETPLACE}`;
    const next = readJson(path.join(source, '.codex-plugin', 'plugin.json'), null)?.version;
    if (!next) {
      if (fromHere) parts.push({ ...part, blocked: 'bu sürümde yok', fix: `codex plugin remove ${name}@${MARKETPLACE}` });
      continue;
    }
    const cached = cachedCopy(name);
    const current = Boolean(cached.dir) && USED.every((rel) => sameFiles(path.join(source, rel), path.join(cached.dir, rel)));
    const change = cached.version === next ? next : `${cached.version || '?'} → ${next}`;
    if (fromHere && command) {
      const refresh = async () => {
        const res = await run(command, ['plugin', 'add', `${name}@${MARKETPLACE}`], { timeout: 2 * 60 * 1000 });
        if (res.code !== 0) throw new Error(lastLines(res) || `${add} başarısız (${res.code})`);
        return change;
      };
      parts.push({ ...part, hint: change, current, run: refresh });
    } else if (!current && fromHere) {
      parts.push({ ...part, blocked: `${change}; codex komutu bulunamadı`, fix: add });
    } else if (!current && local) {
      parts.push({ ...part, blocked: `başka bir klasörden kurulu: ${folder || '?'}`, fix: `codex plugin marketplace remove ${MARKETPLACE}, sonra codex plugin marketplace add ${shownPath(pluginRoot)}, sonra ${add}` });
    } else if (!current) {
      parts.push({ ...part, blocked: `bir git adresinden kurulu: ${marketplace.source || '?'}`, fix: `codex plugin marketplace upgrade ${MARKETPLACE}, sonra ${add}` });
    }
  }
  return parts;
}
