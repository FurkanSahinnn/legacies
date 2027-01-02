// Installer core: environment checks, an analysis of the existing Claude Code setup, and install/uninstall plans.
// Claude Code's own settings are only ever changed through the `claude plugin ...` commands.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { findExecutable } from './codeindex.mjs';
import { GRAPHIFY_SPEC, GRAPHIFY_VERSION, graphifyCommand, graphifyHome, graphifyToolEnv } from './graphify.mjs';
import {
  codexFileTracked,
  codexStatus,
  hasProjectCodex,
  installProjectCodex,
  launcherDir,
  launcherFiles,
  onPath,
  PROJECT_CODEX_HOOKS,
  removeGlobalCodex,
  removeLaunchers,
  uninstallProjectCodex,
  writeLaunchers,
} from './codex.mjs';
import { effectiveSettings, PROFILE_LABEL, settingsFile, updateSettings } from './multiagent.mjs';
import { hasProjectOpenCode, installProjectOpenCode, PROJECT_OPENCODE_LOADER, uninstallProjectOpenCode } from './opencode.mjs';
import { MEMORY_DIRNAME, removeExcludePattern } from './project.mjs';
import { bundledRules, installedRules, installRules, ownRules, packRuleFiles, projectRulesDir, removedRules, syncPackRules, uninstallRules, unscopedBytes, userRulesDir } from './rules.mjs';
import { pluginDataDir, registeredProjects } from './runtime.mjs';
import { claudeConfigDir, exists, readJson, samePath, writeAtomic } from './util.mjs';

export const PLUGIN_ID = 'legacies@legacies';
export const MARKETPLACE = 'legacies';
// uv installs graphify (and, when the machine has none, the Python it needs). Pinned like every other tool.
export const UV_VERSION = '0.11.28';
export const MIN_NODE = 18;
export const TESTED_CLAUDE = '2.1.308';
export const TESTED_OPENCODE = '2.2.5';
const CONTEXT_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreCompact', 'PostCompact'];

export const SCOPE_LABEL = { user: 'global', local: 'bu proje, yalnız bu bilgisayar', project: 'projenin ortak .claude/settings.json dosyası', none: 'hiçbir proje (yalnız hazırlık)' };
// legacies is installed per project and only for this user; `user` and `project` only name what earlier versions
// installed for every project or for a whole team.
export const INSTALL_SCOPES = ['local', 'none'];

export const manifestFile = () => path.join(claudeConfigDir(), 'legacies-install.json');
export const readManifest = () => readJson(manifestFile(), {}) || {};
export function writeManifest(data) {
  writeAtomic(manifestFile(), JSON.stringify({ ...readManifest(), ...data, updatedAt: new Date().toISOString() }, null, 2));
}

function resolveCommand(name, override) {
  if (override === '__none__') return null;
  if (override) return { cmd: process.execPath, pre: [override], shell: false };
  const exe = findExecutable(name);
  if (!exe) return null;
  return { cmd: exe, pre: [], shell: /\.(cmd|bat)$/i.test(exe) };
}

export const claudeCommand = () => resolveCommand('claude', process.env.LEGACIES_CLAUDE_BIN);
export const codexCommand = () => resolveCommand('codex', process.env.LEGACIES_CODEX_BIN);
export const openCodeCommand = () => resolveCommand('opencode', process.env.LEGACIES_OPENCODE_BIN);

// uv's installer puts it in ~/.local/bin (or XDG_BIN_HOME); a shell started before the install may not
// have that folder on PATH yet.
function toolBinExecutable(name) {
  const dirs = [process.env.UV_TOOL_BIN_DIR, process.env.XDG_BIN_HOME, path.join(os.homedir(), '.local', 'bin')].filter(Boolean);
  const exts = process.platform === 'win32' ? ['.exe', ''] : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, name + ext);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        // Not here.
      }
    }
  }
  return null;
}

// uv may have just been installed by this run, before its folder reached PATH.
export function uvCommand() {
  const override = process.env.LEGACIES_UV_BIN;
  if (override) return resolveCommand('uv', override);
  const exe = findExecutable('uv') || toolBinExecutable('uv');
  return exe ? { cmd: exe, pre: [], shell: /\.(cmd|bat)$/i.test(exe) } : null;
}

// The version of legacies' own graphify, or null when it has none.
function installedGraphify() {
  const command = graphifyCommand();
  if (!command) return null;
  const res = spawnSync(command.cmd, [...command.pre, '--version'], { encoding: 'utf8', timeout: 30000, windowsHide: true });
  const m = /graphify\s+v?(\S+)/.exec(res.stdout || '');
  return { version: m ? m[1] : null };
}

// .cmd shims (npm-installed CLIs on Windows) need a shell; they get one pre-quoted command line,
// because Node deprecates passing an argument array together with shell: true (DEP0190).
const quoteWin = (a) => (/[\s"&|<>^()]/.test(a) ? `"${String(a).replace(/"/g, '""')}"` : String(a));
export function spawnCommand(command, args, options) {
  const all = [...command.pre, ...args];
  if (command.shell) return spawn([command.cmd, ...all].map(quoteWin).join(' '), { ...options, shell: true });
  return spawn(command.cmd, all, options);
}

export function run(command, args, { cwd, env, timeout = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    const child = spawnCommand(command, args, { cwd, env, windowsHide: true });
    const timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on('data', (d) => {
      stdout += d;
    });
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(err.message) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

export const lastLines = (res) => `${res.stderr || ''}\n${res.stdout || ''}`.trim().split(/\s*\n\s*/).filter(Boolean).slice(-3).join(' · ');

export async function claude(args, opts = {}) {
  const command = claudeCommand();
  if (!command) throw new Error('Claude Code CLI (claude) bulunamadı');
  const res = await run(command, args, opts);
  if (res.code !== 0) throw new Error(lastLines(res) || `claude ${args.join(' ')} başarısız (${res.code})`);
  return res;
}

export function parseJsonOutput(text, fallback) {
  const s = String(text || '');
  const start = s.search(/[[{]/);
  if (start === -1) return fallback;
  try {
    return JSON.parse(s.slice(start));
  } catch {
    return fallback;
  }
}

function versionOf(command, args = ['--version']) {
  if (!command) return null;
  const options = { encoding: 'utf8', timeout: 20000, windowsHide: true };
  const all = [...command.pre, ...args];
  const res = command.shell
    ? spawnSync([command.cmd, ...all].map(quoteWin).join(' '), { ...options, shell: true })
    : spawnSync(command.cmd, all, options);
  if (res.status !== 0) return null;
  const m = /\d+\.\d+\.\d+/.exec(`${res.stdout} ${res.stderr}`);
  return m ? m[0] : null;
}

const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => String(v).split('.').map(Number));
  for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return true;
};

export function detectEnvironment() {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const claudeCmd = claudeCommand();
  const codexCmd = codexCommand();
  const openCodeCmd = openCodeCommand();
  const codex = codexStatus();
  // A command that is on PATH but does not run (WSL sees Windows' npm shims) counts as missing.
  const claudeVersion = versionOf(claudeCmd);
  const codexVersion = versionOf(codexCmd);
  const openCodeVersion = versionOf(openCodeCmd);
  return {
    platform: process.platform,
    node: { version: process.versions.node, ok: nodeMajor >= MIN_NODE },
    git: versionOf(resolveCommand('git')),
    claude: claudeVersion ? { version: claudeVersion, tested: newer(claudeVersion, TESTED_CLAUDE) } : null,
    codex: codexVersion ? { version: codexVersion, home: codex.home, ready: codex.exists } : null,
    opencode: openCodeVersion ? { version: openCodeVersion, ready: Number(openCodeVersion.split('.')[0]) >= 2, tested: newer(openCodeVersion, TESTED_OPENCODE) } : null,
    uv: uvCommand() ? (process.env.LEGACIES_UV_BIN || findExecutable('uv') || toolBinExecutable('uv')) : null,
    graphify: installedGraphify(),
    launcherDir: launcherDir(),
    launcherOnPath: onPath(launcherDir()),
    configDir: claudeConfigDir(),
  };
}

// Astral's official installer for the pinned uv; it also puts uv's tool folder on PATH for new shells.
function uvInstallStep(platform) {
  const win = platform === 'win32';
  const url = `https://astral.sh/uv/${UV_VERSION}/install.${win ? 'ps1' : 'sh'}`;
  return {
    id: 'uv',
    title: `uv (graphify'ın Python araç yöneticisi)`,
    detail: url,
    change: true,
    run: async () => {
      const res = win
        ? await run({ cmd: 'powershell', pre: [], shell: false }, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `irm ${url} | iex`])
        : await run({ cmd: 'sh', pre: [], shell: false }, ['-c', `curl -LsSf ${url} | sh`]);
      // `curl | sh` succeeds even when curl got nothing, so the result is checked too.
      if (res.code !== 0 || !uvCommand()) throw new Error(lastLines(res) || 'uv kurulamadı');
      return UV_VERSION;
    },
  };
}

// How to get each prerequisite, per platform.
export function installHint(what, platform = process.platform) {
  const mac = platform === 'darwin';
  const win = platform === 'win32';
  const claude = win ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash';
  const opencode = win ? 'npm install -g @opencode/cli' : 'curl -fsSL https://opencode.ai/v2/install | bash';
  const hints = {
    node: win ? 'winget install OpenJS.NodeJS.LTS' : mac ? 'brew install node  (ya da https://nodejs.org)' : 'nvm ile kur: https://github.com/nvm-sh/nvm  (dağıtım paketi eski olabilir)',
    git: win ? 'winget install Git.Git' : mac ? 'xcode-select --install  (ya da brew install git)' : 'sudo apt install git  (Fedora: sudo dnf install git)',
    claude,
    host: `Claude Code: ${claude}  ·  OpenCode: ${opencode}`,
    uv: win ? 'winget install astral-sh.uv' : 'curl -LsSf https://astral.sh/uv/install.sh | sh',
  };
  return hints[what];
}

// How to put the launcher's folder on PATH, one command per row.
// The user-level Path is read on its own: $env:Path also holds the machine Path, which must not be copied into it.
export function pathAdvice(dir, { platform = process.platform, home = os.homedir(), shell = path.basename(process.env.SHELL || 'bash') } = {}) {
  if (platform === 'win32') {
    return [`$p = [Environment]::GetEnvironmentVariable('Path', 'User'); [Environment]::SetEnvironmentVariable('Path', "$p;${dir}", 'User')`];
  }
  const shown = dir.startsWith(`${home}/`) ? `$HOME${dir.slice(home.length)}` : dir;
  // Terminal on macOS opens login shells. A login bash reads the first of these files that exists, not ~/.bashrc.
  const login = ['.bash_profile', '.bash_login', '.profile'].find((f) => exists(path.join(home, f))) || '.bash_profile';
  const rc = shell === 'zsh' ? '~/.zshrc' : platform === 'darwin' ? `~/${login}` : '~/.bashrc';
  return shell === 'fish' ? [`fish_add_path ${shown}`] : [`echo 'export PATH="${shown}:$PATH"' >> ${rc} && source ${rc}`];
}

export function missingRequirements(env) {
  const missing = [];
  if (!env.node.ok) missing.push({ what: 'node', text: `Node ${MIN_NODE}+ (bulunan: ${env.node.version})` });
  if (!env.git) missing.push({ what: 'git', text: 'git' });
  if (!env.claude && !env.opencode?.ready) missing.push({ what: 'host', text: 'Claude Code CLI (claude) veya OpenCode 2 CLI (opencode)' });
  return missing;
}

function skillNames(root) {
  try {
    return fs
      .readdirSync(path.join(root, 'skills'), { withFileTypes: true })
      .filter((e) => e.isDirectory() && exists(path.join(root, 'skills', e.name, 'SKILL.md')))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

// One of the two lists setup and uninstall plan from. Output that is not a list of entries carrying `key`
// is an error: read as an empty list it would look like nothing is installed. Setup would then register the
// marketplace and install the plugin again over whatever is there, and uninstall would delete the records
// and leave the plugin behind.
async function claudeList(args, key, opts) {
  const shown = `claude ${args.join(' ')}`;
  let res;
  try {
    res = await claude(args, opts);
  } catch (err) {
    throw new Error(`${shown} çalışmadı: ${err.message}`);
  }
  const list = parseJsonOutput(res.stdout, null);
  if (!Array.isArray(list) || !list.every((e) => typeof e?.[key] === 'string')) {
    throw new Error(`${shown} çıktısı tanıdığım biçimde değil (her girdisinde "${key}" olan bir JSON listesi bekleniyordu)`);
  }
  return list;
}

// What one enabled plugin brings that overlaps with legacies, read from its folder.
function inspectPlugin(p, root, ours) {
  const events = Object.keys((readJson(path.join(root, 'hooks', 'hooks.json'), {}) || {}).hooks || {});
  const skills = skillNames(root);
  const warnings = [];
  const notes = [];
  const contextEvents = events.filter((e) => CONTEXT_EVENTS.includes(e));
  if (/^ecc@/.test(p.id)) {
    warnings.push({
      id: p.id,
      ecc: true,
      text: `${p.id} etkin. Oturum hafızası legacies ile çakışır, GateGuard her yeni dosyada fazladan bir tur ister ve yüzlerce skill bağlamı doldurur.`,
      fix: `claude plugin disable ${p.id}`,
    });
  } else if (contextEvents.length) {
    warnings.push({
      id: p.id,
      text: `${p.id} de ${contextEvents.join(', ')} sırasında bağlam ekliyor; iki hafıza sistemi birlikte bağlamı şişirir.`,
      fix: `claude plugin disable ${p.id}`,
    });
  }
  if (events.includes('PreToolUse')) notes.push(`${p.id} da araç çağrılarını denetliyor; iki koruma yan yana çalışır, birbirini bozmaz.`);
  const same = skills.filter((s) => ours.has(s));
  if (same.length) {
    notes.push(`${p.id} aynı adlı skill'ler içeriyor (${same.slice(0, 3).join(', ')}${same.length > 3 ? '…' : ''}); ad alanları ayrı, bozulma olmaz ama model ikisini de görür.`);
  }
  return { plugin: { id: p.id, scope: p.scope, events, skills: skills.length }, warnings, notes };
}

// Reads the plugins Claude Code reports as enabled and flags what would overlap with legacies.
export async function analyzeClaude({ pluginRoot, cwd = os.homedir(), timeout }) {
  // `uninspected`, not `skipped`: ui.task shows a result with a truthy `skipped` as a skipped step.
  const report = { settings: { ok: true }, plugins: [], legacies: [], marketplace: null, userHooks: [], warnings: [], notes: [], uninspected: [] };
  const settingsFile = path.join(claudeConfigDir(), 'settings.json');
  if (exists(settingsFile)) {
    try {
      const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8').replace(/^﻿/, ''));
      report.userHooks = Object.keys(settings.hooks || {});
    } catch (err) {
      report.settings = { ok: false, error: `${settingsFile} geçerli JSON değil (${err.message}). Claude Code bu dosyadaki ayarları yok sayıyor olabilir; önce düzelt.` };
      return report;
    }
  }
  const listed = await claudeList(['plugin', 'list', '--json'], 'id', { cwd, timeout });
  const markets = await claudeList(['plugin', 'marketplace', 'list', '--json'], 'name', { cwd, timeout });
  report.marketplace = markets.find((m) => m.name === MARKETPLACE) || null;
  report.legacies = listed.filter((p) => p.id === PLUGIN_ID);
  const ours = new Set(skillNames(pluginRoot));
  const seen = new Set();
  for (const p of listed) {
    if (p.id === PLUGIN_ID || !p.enabled || seen.has(p.id)) continue;
    const root = p.readFromFolder || p.installPath;
    // Claude Code lists the plugins built into it too; they have no folder, and nothing to compare.
    if (!root) continue;
    seen.add(p.id);
    // The overlap check is advice. A plugin whose entry or folder this code cannot read is named and
    // skipped; the other plugins' findings stand and setup goes on.
    try {
      const found = inspectPlugin(p, root, ours);
      report.plugins.push(found.plugin);
      report.warnings.push(...found.warnings);
      report.notes.push(...found.notes);
    } catch (err) {
      report.uninspected.push({ id: p.id, reason: String(err?.message || err) });
    }
  }
  const userContext = report.userHooks.filter((e) => CONTEXT_EVENTS.includes(e));
  if (userContext.length) report.notes.push(`settings.json'daki kendi hook'ların da ${userContext.join(', ')} sırasında çalışıyor; legacies onlara dokunmaz.`);
  return report;
}

// What earlier versions installed for every project on this machine.
export function globalLeftovers(report) {
  const codex = codexStatus();
  return {
    plugin: report.legacies.some((e) => e.scope === 'user'),
    rules: installedRules(userRulesDir()),
    codex: codex.ourHooks || codex.agentsBlock,
  };
}

export const hasGlobalLeftovers = (found) => found.plugin || found.rules.length > 0 || found.codex;

function globalCleanupSteps(found) {
  const steps = [];
  if (found.plugin) {
    steps.push({
      id: 'global-plugin',
      title: "Eski global legacies plugin'i",
      // The plugin data folder is shared by every scope's install, so the project installs keep it.
      detail: `claude plugin uninstall ${PLUGIN_ID} --scope user --keep-data (hafızalar ve plugin verisi kalır)`,
      change: true,
      run: async () => {
        await claude(['plugin', 'uninstall', PLUGIN_ID, '--scope', 'user', '--keep-data', '-y'], { cwd: os.homedir() });
        return 'kaldırıldı';
      },
    });
  }
  if (found.rules.length) {
    steps.push({ id: 'global-rules', title: 'Eski global kurallar', detail: `${found.rules.length} dosya: ${userRulesDir()} (yalnız legacies-*.md)`, change: true, run: async () => removedRules(uninstallRules(userRulesDir())) });
  }
  if (found.codex) {
    steps.push({
      id: 'global-codex',
      title: "Codex'in eski global adaptörü",
      detail: `${codexStatus().home}: legacies hook'ları ve AGENTS.md bloğu (hooks.json önce yedeklenir)`,
      change: true,
      run: async () => (removeGlobalCodex(), 'diğer Codex ayarları korundu'),
    });
  }
  return steps;
}

// The multi-agent setup for this project (or, without one, this computer's default). A choice that
// matches the current settings changes nothing.
function multiagentStep({ target, change }, projectRoot) {
  const now = effectiveSettings(target === 'project' ? projectRoot : null).settings;
  const after = { ...now, ...change };
  const differs = Object.keys(change).some((k) => JSON.stringify(change[k]) !== JSON.stringify(now[k]));
  return {
    id: 'multiagent',
    title: `Çoklu ajan düzeni (${target === 'default' ? 'bilgisayar varsayılanı' : 'bu proje'})`,
    detail: after.on ? `açık · ${PROFILE_LABEL[after.profile] || after.profile}` : 'kapalı',
    change: differs,
    run: async () => {
      if (!differs) return { skipped: 'zaten böyle' };
      updateSettings({ root: projectRoot, target, change });
      return after.on ? 'açıldı' : 'kapatıldı';
    },
  };
}

// Whether legacies runs from a copy Claude Code made itself, of a marketplace it already knows.
export const inPluginCache = (pluginRoot) => ['cache', 'marketplaces'].some((dir) => pluginRoot.startsWith(path.join(claudeConfigDir(), 'plugins', dir) + path.sep));

// Install steps in order. `change: false` steps are shown but do nothing.
export function planInstall({ pluginRoot, env, report, options }) {
  const scriptPath = path.join(pluginRoot, 'scripts', 'legacies.mjs');
  const { scope, projectRoot } = options;
  const cwd = projectRoot || os.homedir();
  const inCache = inPluginCache(pluginRoot);
  const market = report.marketplace;
  const marketPath = market && (market.path || market.installLocation);
  const registeredHere = Boolean(market) && samePath(marketPath, pluginRoot);
  const steps = [];

  if (env.claude && (inCache || (market && !registeredHere))) {
    const where = market ? marketPath || market.repo || market.url : 'plugin önbelleği';
    steps.push({ id: 'marketplace', title: 'Marketplace kaydı', detail: `zaten kayıtlı: ${where}`, change: false, run: async () => ({ skipped: 'zaten kayıtlı' }) });
  } else if (env.claude) {
    steps.push({
      id: 'marketplace',
      title: 'Marketplace kaydı',
      detail: registeredHere ? 'zaten kayıtlı' : `claude plugin marketplace add "${pluginRoot}"`,
      change: !registeredHere,
      run: async () => {
        if (registeredHere) return { skipped: 'zaten kayıtlı' };
        await claude(['plugin', 'marketplace', 'add', pluginRoot], { cwd });
        return 'eklendi';
      },
    });
  }

  const existing = env.claude && report.legacies.find((e) => e.scope === scope && samePath(e.projectPath, projectRoot));
  const active = Boolean(existing && existing.enabled);
  // `none` only prepares the machine (marketplace, launcher, adapters); each project is set up later.
  if (env.claude && scope !== 'none') steps.push({
    id: 'plugin',
    title: `legacies plugin'i (${SCOPE_LABEL[scope]})`,
    detail: active ? 'zaten kurulu ve etkin' : existing ? 'kurulu ama kapalı: etkinleştirilecek' : `claude plugin install ${PLUGIN_ID} --scope ${scope}`,
    change: !active,
    critical: true,
    run: async () => {
      if (active) return { skipped: 'zaten kurulu ve etkin' };
      if (existing) {
        await claude(['plugin', 'enable', PLUGIN_ID, '--scope', scope], { cwd });
        return 'etkinleştirildi';
      }
      await claude(['plugin', 'install', PLUGIN_ID, '--scope', scope], { cwd });
      return 'kuruldu';
    },
  });

  for (const w of env.claude && options.disableEcc ? report.warnings.filter((x) => x.ecc) : []) {
    steps.push({
      id: 'ecc',
      title: `${w.id} devre dışı`,
      detail: `${w.fix} (kaldırılmaz; tek komutla geri açılır)`,
      change: true,
      run: async () => {
        // From the project: Claude Code reaches an ECC installed only there from nowhere else.
        await claude(['plugin', 'disable', w.id], { cwd });
        return 'kapatıldı';
      },
    });
  }

  if (env.claude && options.rules && scope !== 'none') {
    const dir = projectRulesDir(projectRoot);
    const rules = bundledRules(pluginRoot);
    steps.push({
      id: 'rules',
      title: 'Kodlama kuralları',
      detail: `${rules.length} dosya → ${dir} (legacies-*.md; her oturuma ~${Math.round(unscopedBytes(rules) / 4)} token)`,
      change: true,
      run: async () => {
        const result = installRules(pluginRoot, dir, { projectRoot });
        return result.skipped ? result : `${result.count} kural`;
      },
    });
  }

  if (options.launcher) {
    steps.push({
      id: 'launcher',
      title: "Her terminalde 'legacies' komutu",
      detail: `${launcherDir()}${env.launcherOnPath ? '' : " (PATH'te değil: sonunda nasıl ekleneceğini gösteririm)"}`,
      change: true,
      run: async () => {
        writeLaunchers(scriptPath);
        return launcherDir();
      },
    });
  }

  if (options.codex && scope !== 'none') {
    steps.push({
      id: 'codex',
      title: 'Codex adaptörü (bu proje)',
      detail: `${PROJECT_CODEX_HOOKS} (git'e girmez; Codex'te /hooks ile onaylanır)`,
      change: true,
      run: async () => {
        if (codexFileTracked(projectRoot)) return { skipped: `${PROJECT_CODEX_HOOKS} git'te takip ediliyor; dokunulmadı` };
        installProjectCodex(scriptPath, projectRoot);
        return 'kuruldu';
      },
    });
  }

  if (options.opencode && scope !== 'none') {
    steps.push({
      id: 'opencode',
      title: 'OpenCode adaptörü (bu proje)',
      detail: `${PROJECT_OPENCODE_LOADER} (git'e girmez; diğer OpenCode plugin'lerine dokunulmaz)`,
      change: true,
      run: async () => {
        installProjectOpenCode(path.join(pluginRoot, 'opencode', 'index.mjs'), projectRoot);
        return 'kuruldu';
      },
    });
  }

  if (options.multiagent) steps.push(multiagentStep(options.multiagent, projectRoot));

  // graphify is part of legacies, not an option: the pinned version goes into legacies' own folder
  // unless --no-graphify.
  if (options.graphify) {
    if (!env.uv) steps.push(uvInstallStep(env.platform));
    const current = env.graphify?.version === GRAPHIFY_VERSION;
    steps.push({
      id: 'graphify',
      title: 'graphify (kod haritası motoru)',
      detail: current ? `${GRAPHIFY_VERSION} kurulu` : `uv tool install ${GRAPHIFY_SPEC} → ${graphifyHome()}`,
      change: !current,
      run: async () => {
        if (current) return { skipped: `${GRAPHIFY_VERSION} zaten kurulu` };
        const uv = uvCommand();
        if (!uv) throw new Error('uv bulunamadı; graphify kurulamadı');
        const res = await run(uv, ['tool', 'install', '--force', GRAPHIFY_SPEC], { env: graphifyToolEnv(), timeout: 15 * 60 * 1000 });
        if (res.code !== 0) throw new Error(lastLines(res));
        return GRAPHIFY_VERSION;
      },
    });
  }

  // After the project install, so a failed install never leaves the machine without legacies.
  if (options.removeGlobal) steps.push(...globalCleanupSteps(options.leftovers));

  if (env.claude && scope !== 'none') steps.push({
    id: 'verify',
    title: 'Doğrulama',
    detail: 'Claude Code legacies\'i etkin görüyor mu?',
    change: false,
    run: async () => {
      const listed = parseJsonOutput((await claude(['plugin', 'list', '--json'], { cwd })).stdout, []);
      const ok = listed.some((p) => p.id === PLUGIN_ID && p.scope === scope && p.enabled);
      if (!ok) throw new Error('legacies plugin listesinde etkin görünmüyor');
      return 'legacies etkin';
    },
  });

  const disabled = steps.filter((s) => s.id === 'ecc').length ? report.warnings.filter((w) => w.ecc).map((w) => w.id) : [];
  const untouched = env.claude
    ? [
        `Diğer plugin'ler ve ayarları${disabled.length ? ` (${disabled.join(', ')} yalnız kapatılır, silinmez)` : ''}`,
        'settings.json\'daki kendi hook\'ların, izinlerin ve env değişkenlerin (Claude Code yalnız legacies kaydını ekler)',
        'Projelerindeki dosyalar ve CLAUDE.md\'ler (hafıza ancak sen isteyince, .legacies/ içine kurulur)',
        `Kendi kuralların (legacies yalnız legacies-*.md yazar)`,
      ]
    : ['Projelerindeki kaynak dosyalar (.legacies/ hafızası ancak sen isteyince oluşturulur)'];
  if (options.codex && scope !== 'none') untouched.push("Codex ayarların ve projedeki diğer Codex hook'ları (yalnız legacies girdileri eklenir)");
  if (options.opencode && scope !== 'none') untouched.push("OpenCode ayarların ve projedeki diğer OpenCode plugin'leri (yalnız legacies.js eklenir)");
  if (options.graphify) untouched.push('Kendi kurduğun bir graphify varsa o (legacies kendi kopyasını kendi klasöründe tutar)');
  return { steps, untouched };
}

// This user's own on and off entries for legacies plugins that are not installed at local scope: what turning off
// or on a plugin of the project's .claude/settings.json writes. A pack brings the
// core along when it is installed, so the core always comes last.
function strayLocalEntries(root, plugins) {
  const settings = readJson(path.join(root, '.claude', 'settings.local.json'), {}) || {};
  const installed = (id) => plugins.some((p) => p.id === id && p.scope === 'local' && samePath(p.projectPath, root));
  const stray = Object.keys(settings.enabledPlugins || {}).filter((id) => id.endsWith(`@${MARKETPLACE}`) && !installed(id));
  return stray.length ? [...stray.filter((id) => id !== PLUGIN_ID), PLUGIN_ID] : [];
}

// Everything legacies may have put on this machine, found before anything is removed.
export async function detectInstalled({ pluginRoot }) {
  const scriptPath = path.join(pluginRoot, 'scripts', 'legacies.mjs');
  const manifest = readManifest();
  let listed = [];
  let markets = [];
  // A command that is on PATH but does not run counts as missing, as in detectEnvironment, unless Claude
  // Code has legacies registered: then the failing list call below stops the uninstall.
  const registered = (readJson(path.join(claudeConfigDir(), 'plugins', 'known_marketplaces.json'), {}) || {})[MARKETPLACE];
  if (claudeCommand() && (registered || versionOf(claudeCommand()))) {
    listed = await claudeList(['plugin', 'list', '--json'], 'id', { cwd: os.homedir() });
    markets = await claudeList(['plugin', 'marketplace', 'list', '--json'], 'name', { cwd: os.homedir() });
  }
  const roots = new Set([...registeredProjects(), ...((manifest.scopes || []).map((s) => s.projectRoot).filter(Boolean))]);
  // The core and the packs: every plugin of this marketplace.
  const plugins = listed.filter((p) => p.id.endsWith(`@${MARKETPLACE}`));
  const shared = plugins.filter((p) => p.scope === 'project');
  for (const p of plugins) if (p.projectPath) roots.add(p.projectPath);
  const projects = [...roots]
    .map((root) => ({
      root,
      memory: exists(path.join(root, MEMORY_DIRNAME)),
      rules: ownRules(root).length > 0,
      packRules: packRuleFiles(root).length > 0,
      codex: hasProjectCodex(root),
      opencode: hasProjectOpenCode(root),
    }))
    .filter((p) => p.memory || p.rules || p.packRules || p.codex || p.opencode);
  const codex = codexStatus();
  const marketplace = markets.find((m) => m.name === MARKETPLACE) || null;
  return {
    manifest,
    plugins: plugins.filter((p) => p.scope !== 'project'),
    // In the project's own .claude/settings.json, which everyone who works on it gets: left as it is.
    shared: [...new Set(shared.map((p) => p.projectPath))].map((root) => ({ root, ids: shared.filter((p) => p.projectPath === root).map((p) => p.id) })),
    marketplace,
    // Only the marketplace's plugins can be installed, which is how the entries are taken out.
    localEntries: marketplace ? [...roots].map((root) => ({ root, ids: strayLocalEntries(root, plugins) })).filter((e) => e.ids.length) : [],
    userRules: installedRules(userRulesDir()),
    projects,
    launchers: launcherFiles(scriptPath),
    codex: codex.ourHooks || codex.agentsBlock ? codex : null,
    dataDir: exists(pluginDataDir()) ? pluginDataDir() : null,
    graphify: exists(graphifyHome()) ? graphifyHome() : null,
    // { id, projectRoot }, or only the id in a manifest of an earlier version. One uninstalled since is left out.
    eccDisabled: (manifest.eccDisabledByUs || []).map((e) => (typeof e === 'string' ? { id: e } : e)).filter((e) => listed.some((p) => p.id === e.id)),
  };
}

export function nothingInstalled(found) {
  return !found.plugins.length && !found.shared.length && !found.marketplace && !found.userRules.length && !found.projects.length && !found.launchers.length && !found.codex && !found.dataDir;
}

// After a failed step the next uninstall must still find every project. The registry may be gone by then:
// Claude Code deletes the plugin data together with the marketplace.
export function keepRecords(found) {
  const scopes = found.manifest.scopes || [];
  const missing = found.projects.filter((p) => !scopes.some((s) => samePath(s.projectRoot, p.root)));
  writeManifest({ scopes: [...scopes, ...missing.map((p) => ({ projectRoot: p.root }))] });
}

export const pluginLabel = (p) => (p.id === PLUGIN_ID ? "legacies plugin'i" : `${p.id.split('@')[0]} paketi`);

export function planUninstall({ pluginRoot, found, options }) {
  const scriptPath = path.join(pluginRoot, 'scripts', 'legacies.mjs');
  const steps = [];
  // Removing the marketplace would drop the packs too, but leave them switched on in the projects' settings,
  // where no claude command reaches them any more.
  for (const p of found.plugins) {
    steps.push({
      title: `${pluginLabel(p)} (${SCOPE_LABEL[p.scope] || p.scope}${p.projectPath ? `: ${p.projectPath}` : ''})`,
      run: async () => {
        // The CLI uninstalls a project's plugin only from that folder; removing the marketplace drops the entry.
        if (p.projectPath && !exists(p.projectPath)) return { skipped: 'proje klasörü artık yok' };
        await claude(['plugin', 'uninstall', p.id, '--scope', p.scope, '-y'], { cwd: p.projectPath || os.homedir() });
        return 'kaldırıldı';
      },
    });
  }
  // Claude Code uninstalls at local scope only what is installed there, so each one is installed first; its
  // uninstall then takes the entry out and leaves the rest of the user's settings alone.
  for (const { root, ids } of found.localEntries) {
    steps.push({
      title: `Yalnız sana ait açma/kapatma kayıtları: ${root}`,
      run: async () => {
        for (const id of ids) {
          try {
            await claude(['plugin', 'install', id, '--scope', 'local'], { cwd: root });
          } catch (err) {
            return { skipped: `Claude Code silemedi (${err.message}); istersen .claude/settings.local.json içinden ${ids.join(', ')} satırlarını sil` };
          }
          await claude(['plugin', 'uninstall', id, '--scope', 'local', '-y'], { cwd: root });
        }
        return '.claude/settings.local.json temizlendi';
      },
    });
  }
  if (found.marketplace) {
    steps.push({
      title: 'Marketplace kaydı',
      run: async () => {
        await claude(['plugin', 'marketplace', 'remove', MARKETPLACE], { cwd: os.homedir() });
        return 'kaynak klasöre dokunulmadı';
      },
    });
  }
  if (found.userRules.length) steps.push({ title: `Global kurallar (${found.userRules.length} dosya)`, run: async () => removedRules(uninstallRules(userRulesDir())) });
  for (const p of found.projects.filter((x) => x.rules)) {
    steps.push({ title: `Proje kuralları: ${p.root}`, run: async () => removedRules(uninstallRules(projectRulesDir(p.root), { projectRoot: p.root })) });
  }
  // The rule files the packs copied.
  for (const p of found.projects.filter((x) => x.packRules)) {
    steps.push({ title: `Paket kuralları: ${p.root}`, run: async () => removedRules(syncPackRules(pluginRoot, p.root, [])) });
  }
  for (const p of found.projects.filter((x) => x.codex)) {
    steps.push({ title: `Codex hook'ları: ${p.root}`, run: async () => {
      const result = uninstallProjectCodex(p.root);
      return result.skipped ? result : 'diğer hook\'lar korundu';
    } });
  }
  for (const p of found.projects.filter((x) => x.opencode)) {
    steps.push({ title: `OpenCode adaptörü: ${p.root}`, run: async () => {
      const result = uninstallProjectOpenCode(p.root);
      return result.skipped ? result : 'diğer OpenCode plugin\'leri korundu';
    } });
  }
  if (found.launchers.length) steps.push({ title: "'legacies' komutu", run: async () => (removeLaunchers(scriptPath), launcherDir()) });
  if (found.codex) steps.push({ title: "Codex'in eski global adaptörü", run: async () => (removeGlobalCodex(), 'diğer Codex ayarları korundu') });
  for (const root of options.memories || []) {
    steps.push({
      title: `Proje hafızası: ${root}`,
      run: async () => {
        fs.rmSync(path.join(root, MEMORY_DIRNAME), { recursive: true, force: true });
        removeExcludePattern(root, `/${MEMORY_DIRNAME}/`);
        return '.legacies silindi (kod grafı dahil)';
      },
    });
  }
  for (const { id, projectRoot } of options.restoreEcc ? found.eccDisabled : []) {
    steps.push({
      title: `${id} yeniden etkin`,
      restores: true,
      run: async () => {
        try {
          await claude(['plugin', 'enable', id], { cwd: projectRoot && exists(projectRoot) ? projectRoot : os.homedir() });
        } catch (err) {
          if (/already enabled/i.test(err.message)) return { skipped: 'zaten açık' };
          throw err;
        }
        return 'açıldı';
      },
    });
  }
  // legacies' own graphify lives in the plugin data, so it leaves here too; one the user installed stays.
  steps.push({
    records: true,
    title: found.graphify ? 'Kayıt ve veri dosyaları (legacies\'in graphify kopyası dahil)' : 'Kayıt ve veri dosyaları',
    run: async () => {
      fs.rmSync(pluginDataDir(), { recursive: true, force: true });
      fs.rmSync(manifestFile(), { force: true });
      fs.rmSync(settingsFile(), { force: true });
      return 'temizlendi';
    },
  });
  return { steps };
}
