// `legacies update`: brings the copy of legacies that Claude Code loads up to date with a fast-forward
// pull, then refreshes, with the pulled code, what earlier setups copied onto this machine and into its
// projects. It never installs or enables anything a project does not already have.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { codexFileTracked, hasProjectCodex, installProjectCodex, launcherDir, launchersCurrent, planCodexHooks, projectCodexFile, writeLaunchers } from './codex.mjs';
import { GRAPHIFY_SPEC, GRAPHIFY_VERSION, graphifyCommand, graphifyToolEnv } from './graphify.mjs';
import { claudeCommand, MARKETPLACE, readManifest, run, uvCommand } from './installer.mjs';
import { hasProjectOpenCode, installProjectOpenCode, openCodeFileTracked, openCodeLoaderCurrent, openCodeLoaderFile, PROJECT_OPENCODE_LOADER } from './opencode.mjs';
import { isGitRepo, MEMORY_DIRNAME } from './project.mjs';
import { bundledRules, installedRuleName, installedRules, installRules, PACK_RULES_MANIFEST, packRules, projectRulesDir, shownRulesCurrent, syncPackRules, teamPacks, trackedRules } from './rules.mjs';
import { registeredProjects } from './runtime.mjs';
import * as ui from './tui.mjs';
import { claudeConfigDir, exists, oneLine, readJson, readText, samePath } from './util.mjs';

// The manifest rules.mjs keeps next to the core rules it copies; a refresh rewrites it too.
const RULES_MANIFEST = '.legacies-rules.json';
const LAUNCHER_NAMES = ['legacies.cmd', 'legacies'];

// Never prompts: a fetch that needs credentials fails instead of waiting for input nobody sees (Git
// Credential Manager on Windows asks in a window, so it is told not to as well).
function gitRun(root, args, timeout = 15000) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  const res = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout, windowsHide: true, env });
  const ok = !res.error && res.status === 0;
  return { ok, out: String(res.stdout || '').trim(), err: String(res.stderr || res.error?.message || '').trim() };
}

// A copy without a .git of its own may lie inside another repository, whose commits are not legacies' and
// which must never be pulled.
const isCheckout = (root) => exists(path.join(root, '.git'));

const short = (sha) => (sha ? sha.slice(0, 8) : '?');
const lastLine = (text) => String(text || '').split('\n').filter(Boolean).slice(-1)[0] || '';

export function compareVersions(a, b) {
  if (!a || !b) return null;
  const [x, y] = [a, b].map((v) => String(v).split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
  return 0;
}

export const versionOf = (root) => (readJson(path.join(root, '.claude-plugin', 'plugin.json'), {}) || {}).version || null;

export function copyInfo(root) {
  const head = isCheckout(root) ? gitRun(root, ['rev-parse', 'HEAD']) : null;
  return { root, version: versionOf(root), head: head?.ok ? head.out : null };
}

// Claude Code's own record of its marketplaces, the one `claude plugin marketplace list` prints. It is
// read directly, like the settings files doctor reads, because a `claude` call costs seconds.
export const knownMarketplacesFile = () => path.join(claudeConfigDir(), 'plugins', 'known_marketplaces.json');

// Where Claude Code loads legacies from. A directory marketplace is loaded straight from its folder
// (`claude plugin list` reports readFromFolder there), so that folder is the copy that runs.
export function loadedCopy() {
  const file = knownMarketplacesFile();
  const text = readText(file);
  let all = null;
  if (text != null) {
    try {
      all = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      return { kind: 'unreadable', file };
    }
  }
  const entry = all && typeof all === 'object' ? all[MARKETPLACE] : null;
  if (!entry || typeof entry !== 'object') return { kind: 'none', claude: Boolean(claudeCommand()) };
  // The file nests the source ({ source: { source, path } }); the CLI's list prints the same fields flat.
  const source = entry.source && typeof entry.source === 'object' ? entry.source : entry;
  if (source.source === 'directory') {
    const dir = source.path || entry.installLocation;
    if (!dir) return { kind: 'unreadable', file };
    // Behind a link it is the same folder; Node names a running script by its real path too.
    return exists(dir) ? { kind: 'directory', path: fs.realpathSync(dir), exists: true } : { kind: 'directory', path: path.resolve(dir), exists: false };
  }
  return { kind: 'remote', source: source.source || '?', url: source.url || source.repo || null, location: entry.installLocation || null };
}

// How the loaded copy stands against this one, from local facts only (doctor never goes online): the
// plugin.json versions and, when both are git checkouts, their commits, counted in whichever clone has
// both. `behind` counts commits this copy has and the loaded one lacks; `ahead` the other way round.
export function compareCopies(here, loaded) {
  const a = copyInfo(here);
  const b = copyInfo(loaded);
  const result = { here: a, loaded: b, version: compareVersions(b.version, a.version), behind: null, ahead: null };
  if (!a.head || !b.head) return result;
  if (a.head === b.head) return { ...result, behind: 0, ahead: 0 };
  for (const repo of [here, loaded]) {
    const behind = gitRun(repo, ['rev-list', '--count', `${b.head}..${a.head}`]);
    const ahead = gitRun(repo, ['rev-list', '--count', `${a.head}..${b.head}`]);
    if (behind.ok && ahead.ok) return { ...result, behind: Number(behind.out), ahead: Number(ahead.out) };
  }
  return result;
}

const scriptIn = (text) => /node "([^"]+)"/.exec(String(text || ''))?.[1] || null;

// The script the `legacies` launcher runs, so advice can name a command that runs the right copy.
export function launcherScript() {
  return scriptIn(readText(path.join(launcherDir(), process.platform === 'win32' ? 'legacies.cmd' : 'legacies'), ''));
}

export function cliCommand(scriptPath, args) {
  const launched = launcherScript();
  return launched && samePath(launched, scriptPath) ? `legacies ${args}` : `node "${scriptPath}" ${args}`;
}

// Claude Code keeps its own copy of a marketplace added from a git address, and updates the plugin only when
// its version changed. The first command refreshes the listing alone; the second updates the plugin.
export const REMOTE_UPDATE = ['claude plugin marketplace update legacies', 'claude plugin update legacies@legacies --scope local'];

// The copy to update is the one Claude Code loads: pulling the copy this command happens to run from
// while Claude Code loads another would change nothing that runs, and say nothing about it. Without a
// Claude Code entry (OpenCode or Codex only) the adapters run the copy they were set up from, and
// `legacies` runs that copy too, so it is this one.
export function updateTarget(pluginRoot) {
  const loaded = loadedCopy();
  if (loaded.kind === 'directory' && !loaded.exists) {
    return { refuse: [`Claude Code legacies'i bu klasörden yüklüyor ama klasör yok: ${loaded.path}`, 'Klasörü geri getir ya da oraya yeniden git clone et, sonra tekrar dene.'] };
  }
  if (loaded.kind === 'directory') return { root: loaded.path, why: 'Claude Code buradan yüklüyor' };
  if (loaded.kind === 'remote') {
    return {
      refuse: [
        `Claude Code legacies'i ${loaded.url || loaded.source} kaynağından yüklüyor; o kopyayı kendisi yönetir.`,
        `Güncellemek için önce: ${REMOTE_UPDATE[0]}`,
        'Sonra legacies kullandığın her projenin klasöründe:',
        `- ${REMOTE_UPDATE[1]} (ekiple paylaşılan kurulumda --scope project; açık paketler için de: legacies-<paket>@legacies)`,
        '- legacies setup',
      ],
    };
  }
  if (loaded.kind === 'unreadable') return { refuse: [`Claude Code'un marketplace kaydı okunamadı: ${loaded.file}`, 'Hangi kopyanın yüklendiği bilinmeden hiçbir şey güncellenmez.'] };
  return { root: pluginRoot, why: loaded.claude ? "Claude Code'da legacies marketplace kaydı yok; bu kopya" : 'Claude Code yok; bu kopya' };
}

// Every reason to refuse is checked before anything changes. The fetch only updates the remote-tracking
// refs; the working tree and the branch move later, and only by a fast-forward to the commit shown.
export function pullPlan(root) {
  if (!isCheckout(root)) return { refuse: [`Bu klasör bir git deposu değil: ${root}`, 'git pull yapılamaz. Yalnız projeleri tazelemek için: legacies update --no-pull'] };
  const branch = gitRun(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  if (!branch.ok) return { refuse: ['HEAD bir dala bağlı değil (detached HEAD); hangi dalın güncelleneceği belli değil.', 'Bir dala geç (ör. git switch main), sonra tekrar dene.'] };
  const upstream = gitRun(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
  if (!upstream.ok) return { refuse: [`"${branch.out}" dalının upstream'i yok; nereden çekileceği belli değil.`, `Ayarlamak için: git branch --set-upstream-to origin/${branch.out}`] };
  const status = gitRun(root, ['status', '--porcelain', '--untracked-files=no']);
  if (!status.ok) return { refuse: [`git status çalışmadı: ${lastLine(status.err) || 'bilinmeyen hata'}`] };
  if (status.out) {
    const changed = status.out.split('\n').filter(Boolean).map((l) => l.trim());
    return { refuse: [`Kopyada commit'lenmemiş değişiklikler var: ${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ' …' : ''}.`, "Commit'le ya da geri al; legacies stash, reset ya da zorlama yapmaz."] };
  }
  const fetch = gitRun(root, ['fetch', '--quiet'], 120000);
  if (!fetch.ok) return { refuse: [`git fetch başarısız: ${lastLine(fetch.err) || 'bilinmeyen hata'}`, 'Uzak depoya ulaşılamadan neyin çekileceği bilinemez.'] };
  const from = gitRun(root, ['rev-parse', 'HEAD']).out;
  const to = gitRun(root, ['rev-parse', '@{u}']).out;
  const counts = gitRun(root, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']);
  if (!counts.ok || !from || !to) return { refuse: [`${branch.out} ile ${upstream.out} karşılaştırılamadı: ${lastLine(counts.err) || 'bilinmeyen hata'}`] };
  const [ahead, behind] = counts.out.split(/\s+/).map(Number);
  if (ahead > 0 && behind > 0) {
    return { refuse: [`${branch.out} ile ${upstream.out} ayrışmış: ${ahead} yerel, ${behind} uzak commit.`, 'Fast-forward mümkün değil; elle birleştir. legacies birleştirmez ve zorlamaz.'] };
  }
  const log = behind ? gitRun(root, ['log', '--format=%h %s', '--max-count=5', `${from}..${to}`]).out.split('\n').filter(Boolean) : [];
  return { branch: branch.out, upstream: upstream.out, from, to, ahead, behind, log };
}

// Merges exactly the commit the plan showed, even if the upstream moved since the fetch.
function fastForward(root, plan) {
  const res = gitRun(root, ['merge', '--ff-only', '--quiet', plan.to], 120000);
  // All of it: git names the files in the way above a last line that says only "Aborting".
  if (!res.ok) throw new Error(oneLine(res.err, 400) || 'git merge --ff-only başarısız');
  return `${short(plan.from)} → ${short(plan.to)}`;
}

// Projects legacies has set up or seen: the installer's manifest and the plugin's registry. Every way of
// copying something into a project records it in one of them. The registry may name a folder twice
// with a different drive-letter case.
export function knownProjects() {
  const roots = [...(readManifest().scopes || []).map((s) => s.projectRoot), ...registeredProjects()].filter(Boolean);
  const unique = [];
  for (const root of roots) if (!unique.some((u) => samePath(u, root))) unique.push(path.resolve(root));
  return unique;
}

// legacies never writes into a file the project commits; such a part is left for the user.
function guarded(part, tracked, names, runPart) {
  if (tracked === null) return { ...part, blocked: 'git durumu okunamadı' };
  const hit = names.find((n) => tracked.has(n));
  return hit ? { ...part, blocked: `git'te takip ediliyor: .claude/rules/${hit}` } : { ...part, run: runPart };
}

const packRuleNames = (pluginRoot, id) => {
  try {
    return fs.readdirSync(path.join(pluginRoot, 'packs', id, 'rules')).filter((f) => f.endsWith('.md')).map((f) => `legacies-${f}`);
  } catch {
    return [];
  }
};

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
const sameFile = (file, text) => readText(file) === text;

// Each part says whether a refresh would change anything (`current`), by comparing what it would write
// with what is there. A copy that is already up to date then has nothing to ask the user about.
function coreRulesCurrent(pluginRoot, dir, installed) {
  const rules = bundledRules(pluginRoot);
  return sameSet(installed, rules.map((r) => installedRuleName(r.rel))) && rules.every((r) => sameFile(path.join(dir, installedRuleName(r.rel)), r.text));
}

function packRulesCurrent(pluginRoot, dir, packs) {
  return Object.entries(packs).every(([id, names]) => {
    const expected = packRuleNames(pluginRoot, id);
    return expected.length > 0 && sameSet(names, expected) && expected.every((name) => sameFile(path.join(dir, name), readText(path.join(pluginRoot, 'packs', id, 'rules', name.slice('legacies-'.length)))));
  });
}

// Core rules come back only where they were installed, and pack rules only for the packs whose rules
// the project already has. Turning packs on or off stays with `legacies packs`.
function rulesParts(pluginRoot, root) {
  const dir = projectRulesDir(root);
  const core = installedRules(dir);
  const packs = packRules(root);
  const packIds = Object.keys(packs);
  if (!core.length && !packIds.length) return [];
  const tracked = trackedRules(root);
  const parts = [];
  if (core.length) {
    const names = [...core, ...bundledRules(pluginRoot).map((r) => installedRuleName(r.rel)), RULES_MANIFEST];
    parts.push(guarded({ id: 'rules', label: 'kodlama kuralları', fix: 'legacies setup', current: coreRulesCurrent(pluginRoot, dir, core) }, tracked, names, () => `${installRules(pluginRoot, dir, { projectRoot: root }).count} kural`));
  }
  // Pack by pack: the committed rules of a team pack must not keep those of a local pack from being refreshed.
  const team = teamPacks(root);
  const nameSets = packIds.map((id) => [id, [...packs[id], ...packRuleNames(pluginRoot, id), ...(team.has(id) ? [PACK_RULES_MANIFEST] : [])]]);
  const label = (ids) => ({ id: 'pack-rules', label: `paket kuralları (${ids.join(', ')})`, fix: null });
  const committed = nameSets.filter(([, names]) => !tracked || names.some((n) => tracked.has(n)));
  if (committed.length) parts.push(guarded(label(committed.map(([id]) => id)), tracked, committed.flatMap(([, names]) => names)));
  const untouched = committed.map(([id]) => id);
  const own = packIds.filter((id) => !untouched.includes(id));
  if (own.length) {
    // exclude: false adds no line that hides rules: a team that commits its pack rules keeps doing so.
    const refresh = () => {
      const r = syncPackRules(pluginRoot, root, own, { exclude: false, untouched });
      return `${r.count} kural${r.removed ? `, ${r.removed} kaldırıldı` : ''}`;
    };
    const current = packRulesCurrent(pluginRoot, dir, Object.fromEntries(own.map((id) => [id, packs[id]]))) && shownRulesCurrent(root);
    parts.push({ ...label(own), current, run: refresh });
  }
  return parts;
}

// The script each legacies Codex hook runs: node "<path>" hook <event> --harness codex.
function codexHookScripts(root) {
  const scripts = [];
  for (const groups of Object.values((readJson(projectCodexFile(root), {}) || {}).hooks || {})) {
    if (!Array.isArray(groups)) continue;
    for (const g of groups) for (const h of g.hooks || []) if (typeof h.command === 'string' && h.command.includes('--harness codex')) scripts.push(scriptIn(h.command));
  }
  return scripts.filter(Boolean);
}

// Hooks that run another copy were set up from there on purpose or by accident; either way, moving
// them to this copy is a choice the update does not make.
function codexPart(scriptPath, root) {
  if (!hasProjectCodex(root)) return null;
  const part = { id: 'codex', label: "Codex hook'ları", fix: cliCommand(scriptPath, 'codex install') };
  const other = codexHookScripts(root).find((s) => !samePath(s, scriptPath));
  if (other) return { ...part, blocked: `başka bir kopyayı çalıştırıyor: ${path.resolve(other)}` };
  if (codexFileTracked(root)) return { ...part, blocked: "git'te takip ediliyor: .codex/hooks.json", fix: null };
  const now = readJson(projectCodexFile(root), {});
  const current = JSON.stringify(planCodexHooks(now, scriptPath)) === JSON.stringify(now);
  return { ...part, current, run: () => (installProjectCodex(scriptPath, root), 'tazelendi') };
}

function openCodeEntry(root) {
  const url = /from "(file:[^"]+)"/.exec(readText(openCodeLoaderFile(root), ''))?.[1];
  try {
    return url ? fileURLToPath(url) : null;
  } catch {
    return null;
  }
}

function openCodePart(pluginRoot, scriptPath, root) {
  if (!hasProjectOpenCode(root)) return null;
  const entry = path.join(pluginRoot, 'opencode', 'index.mjs');
  const part = { id: 'opencode', label: 'OpenCode adaptörü', fix: cliCommand(scriptPath, 'opencode install') };
  const current = openCodeEntry(root);
  if (!samePath(current, entry)) return { ...part, blocked: `başka bir kopyayı çalıştırıyor: ${current || 'bilinmiyor'}` };
  if (openCodeFileTracked(root)) return { ...part, blocked: `git'te takip ediliyor: ${PROJECT_OPENCODE_LOADER}`, fix: null };
  return { ...part, current: openCodeLoaderCurrent(entry, root), run: () => (installProjectOpenCode(entry, root), 'tazelendi') };
}

export function projectPlan(pluginRoot, scriptPath, root) {
  if (!exists(root)) return { root, missing: true, parts: [] };
  const parts = [...rulesParts(pluginRoot, root), codexPart(scriptPath, root), openCodePart(pluginRoot, scriptPath, root)].filter(Boolean);
  return { root, missing: false, parts };
}

function launcherPart(scriptPath) {
  const files = LAUNCHER_NAMES.map((name) => path.join(launcherDir(), name)).filter(exists);
  if (!files.length) return null;
  const part = { id: 'launcher', label: "'legacies' komutu", hint: launcherDir() };
  const other = files.map((f) => scriptIn(readText(f, '')) || f).find((s) => !samePath(s, scriptPath));
  if (other) return { ...part, blocked: `başka bir kopyayı çalıştırıyor: ${path.resolve(other)}`, fix: `node "${scriptPath}" setup` };
  return { ...part, current: launchersCurrent(scriptPath), run: () => (writeLaunchers(scriptPath), launcherDir()) };
}

function graphifyVersion(command) {
  const res = spawnSync(command.cmd, [...command.pre, '--version'], { encoding: 'utf8', timeout: 30000, windowsHide: true });
  return /graphify\s+v?(\S+)/.exec(res.stdout || '')?.[1] || null;
}

// Only legacies' own graphify, and only when it is there: one the user installed is never looked at, and
// an install that skipped graphify stays without it. The version pinned by the running (pulled) code decides.
function graphifyPart() {
  const command = graphifyCommand();
  if (!command) return null;
  const installed = graphifyVersion(command);
  return {
    id: 'graphify',
    label: 'graphify (kod haritası motoru)',
    hint: `${installed || '?'} → ${GRAPHIFY_VERSION}`,
    current: installed === GRAPHIFY_VERSION,
    run: async () => {
      const uv = uvCommand();
      if (!uv) throw new Error(`uv bulunamadı; graphify ${GRAPHIFY_VERSION} için legacies setup çalıştır`);
      const res = await run(uv, ['tool', 'install', '--force', GRAPHIFY_SPEC], { env: graphifyToolEnv(), timeout: 15 * 60 * 1000 });
      if (res.code !== 0) throw new Error(`${res.stderr || ''}\n${res.stdout || ''}`.trim().split('\n').filter(Boolean).slice(-3).join(' · ') || 'uv başarısız');
      return `${installed || '?'} → ${GRAPHIFY_VERSION}`;
    },
  };
}

export function refreshPlan({ pluginRoot, scriptPath }) {
  return {
    machine: [launcherPart(scriptPath), graphifyPart()].filter(Boolean),
    projects: knownProjects().map((root) => projectPlan(pluginRoot, scriptPath, root)),
  };
}

// Before a pull the files of the copy are still the old ones, so what the new version will change cannot
// be told yet: `all` then counts every part. Afterwards only the parts that differ run.
const due = (all) => (p) => p.run && (all || !p.current);

const runnable = (plan, all = false) => [
  ...plan.machine.filter(due(all)).map((p) => ({ ...p, title: p.label })),
  ...plan.projects.flatMap((pr) => pr.parts.filter(due(all)).map((p) => ({ ...p, title: `${pr.root} · ${p.label}` }))),
];

const blockedParts = (plan) => [
  ...plan.machine.filter((p) => p.blocked).map((p) => ({ ...p, title: p.label })),
  ...plan.projects.flatMap((pr) => pr.parts.filter((p) => p.blocked).map((p) => ({ ...p, title: `${pr.root} · ${p.label}` }))),
];

function showRefreshPlan(plan, all) {
  for (const p of plan.machine.filter(due(all))) ui.item('add', p.label, p.hint);
  const idle = [];
  const upToDate = [];
  for (const pr of plan.projects.filter((x) => !x.missing)) {
    const parts = pr.parts.filter(due(all));
    if (parts.length) ui.item('add', pr.root, parts.map((p) => p.label).join(', '));
    else if (!pr.parts.length) idle.push(pr.root);
    else if (pr.parts.some((p) => p.run)) upToDate.push(pr.root);
  }
  for (const p of blockedParts(plan)) ui.item('warn', `${p.title}: dokunulmaz`, p.blocked);
  if (upToDate.length) {
    ui.item('ok', `${upToDate.length} projede kurallar ve adaptörler güncel`);
    for (const root of upToDate) ui.detail(root);
  }
  if (idle.length) {
    ui.item('skip', `${idle.length} projede tazelenecek bir şey yok`, 'kural ya da adaptör kurulmamış');
    for (const root of idle) ui.detail(root);
  }
  const missing = plan.projects.filter((x) => x.missing);
  if (missing.length) {
    ui.item('skip', `Klasörü olmayan ${missing.length} proje atlanır`);
    for (const p of missing) ui.detail(p.root);
  }
  if (!runnable(plan, all).length) ui.item('skip', 'Tazelenecek bir şey yok');
}

function stop(lines) {
  ui.box('Güncelleme yapılmadı', [...lines, '', 'Hiçbir şey değiştirilmedi.'], { tone: 'fail' });
  process.exitCode = 1;
}

// The child process writes to the same terminal; whatever this one has queued goes out first.
const flushed = () => new Promise((resolve) => process.stdout.write('', resolve));

// Runs in the updated copy, started by the update after the user approved the plan: the new code
// decides what each part looks like now, but it still only refreshes what is already there.
async function refresh({ pluginRoot, scriptPath }) {
  const plan = refreshPlan({ pluginRoot, scriptPath });
  const steps = runnable(plan);
  ui.section(`Tazeleniyor (legacies ${versionOf(pluginRoot) || '?'})`);
  const failed = [];
  for (const [i, step] of steps.entries()) {
    const r = await ui.task(step.title, step.run, { progress: [i + 1, steps.length] });
    if (!r.ok) failed.push({ ...step, error: r.error });
  }
  if (!steps.length) ui.item('skip', 'Tazelenecek bir şey yok');
  const lines = [steps.length ? `${steps.length - failed.length}/${steps.length} adım tamamlandı.` : 'Tazelenecek bir şey yoktu.'];
  if (failed.length) {
    lines.push('', 'Başarısız (diğerleri yine de yapıldı):');
    for (const f of failed) lines.push(`- ${f.title}: ${oneLine(f.error?.message || f.error, 160)}`);
  }
  const manual = blockedParts(plan);
  if (manual.length) {
    lines.push('', 'Elle bakılacaklar (legacies bunlara dokunmadı):');
    for (const m of manual) lines.push(`- ${m.title}: ${m.blocked}${m.fix ? ` → ${m.fix}` : ''}`);
  }
  const missing = plan.projects.filter((p) => p.missing);
  if (missing.length) lines.push('', `Klasörü olmayan ${missing.length} proje atlandı: ${missing.map((p) => p.root).join(', ')}`);
  const adapters = [['codex', 'Codex'], ['opencode', 'OpenCode']].filter(([id]) => steps.some((s) => s.id === id)).map(([, name]) => name);
  lines.push('', `Açık Claude Code oturumlarında: ${ui.code('/reload-plugins')} (yeni oturumlar kendiliğinden yükler).${adapters.length ? ` ${adapters.join(' ve ')} oturumlarını yeniden aç.` : ''}`);
  ui.box(failed.length ? 'Güncelleme kısmen tamamlandı' : 'Güncelleme tamamlandı', lines, { tone: failed.length ? 'warn' : 'ok' });
  process.exitCode = failed.length ? 1 : 0;
}

// A pulled copy that predates `legacies update` cannot refresh with its own code; its setup can.
function manualRefresh(plan) {
  const roots = plan.projects.filter((p) => p.parts.length).map((p) => p.root);
  ui.box('Projeler tazelenmedi', [
    "Yüklenen kopyanın sürümünde 'legacies update' yok; projelere kopyalananları o sürümün kurulumu tazeler.",
    ...(roots.length ? ['Şu projelerin klasöründe bir kez legacies setup çalıştır:', ...roots.map((r) => `- ${r}`)] : ['Tazelenecek proje yok.']),
    '',
    `Açık Claude Code oturumlarında: ${ui.code('/reload-plugins')}`,
  ], { tone: 'warn' });
}

export async function runUpdate({ pluginRoot, scriptPath, dryRun = false, yes = false, pull = true, approved = false, anim = true }) {
  ui.setAnimation(anim);
  if (approved) return refresh({ pluginRoot, scriptPath });
  await ui.banner(`v${versionOf(pluginRoot) || '?'} · güncelleme`);
  const STAGES = 3;
  ui.section('Güncellenecek kopya', [1, STAGES]);
  const target = updateTarget(pluginRoot);
  if (target.refuse) return stop(target.refuse);
  ui.item('info', target.root, target.why);
  const elsewhere = !samePath(target.root, pluginRoot);
  if (elsewhere) {
    ui.item('warn', `Bu komut başka bir kopyadan çalışıyor: ${pluginRoot}`);
    ui.detail('Claude Code onu değil, yukarıdakini çalıştırır: güncellenen yukarıdaki olur, bu kopyaya dokunulmaz.');
  }
  const pulling = pull ? pullPlan(target.root) : null;
  if (pulling?.refuse) return stop(pulling.refuse);

  ui.section('Yapılacaklar', [2, STAGES]);
  if (!pulling) ui.item('skip', 'git pull yapılmayacak', '--no-pull');
  else if (pulling.ahead) ui.item('ok', `Kopya güncel: ${pulling.upstream}'den çekilecek bir şey yok`, `${pulling.ahead} yerel commit henüz gönderilmemiş`);
  else if (!pulling.behind) ui.item('ok', `Kopya güncel: ${pulling.branch} = ${pulling.upstream}`, short(pulling.from));
  else {
    ui.item('add', `git pull --ff-only: ${pulling.branch} ← ${pulling.upstream}`, `${pulling.behind} commit · ${short(pulling.from)} → ${short(pulling.to)}`);
    for (const line of pulling.log) ui.detail(line);
    if (pulling.behind > pulling.log.length) ui.detail(`… ve ${pulling.behind - pulling.log.length} commit daha`);
  }
  const targetScript = path.join(target.root, 'scripts', 'legacies.mjs');
  const plan = refreshPlan({ pluginRoot: target.root, scriptPath: targetScript });
  // With commits to pull, the refresh is judged again by the pulled code; here every part counts.
  const all = Boolean(pulling?.behind);
  showRefreshPlan(plan, all);
  ui.section('Dokunulmayacaklar');
  ui.item('keep', `Proje hafızaları (${MEMORY_DIRNAME}/)`);
  ui.item('keep', "Plugin'lerin ve paketlerin açık/kapalı durumu, Claude Code ayarları (claude komutu çalıştırılmaz)");
  ui.item('keep', 'Projede olmayan bileşenler: kurulmamış kural, adaptör ya da graphify eklenmez');
  ui.item('keep', "git'te takip edilen dosyalar");
  if (elsewhere) ui.item('keep', `Bu kopya: ${pluginRoot}`);

  if (dryRun) {
    ui.box('Deneme modu', ['--dry-run: plan gösterildi, hiçbir şey değiştirilmedi.', ...(pulling ? ['Uzak depodan yalnız bilgi alındı (git fetch).'] : [])]);
    return undefined;
  }
  // Nothing to pull and nothing that differs: there is no change to ask about.
  if (!all && !runnable(plan).length) {
    const copy = pulling?.ahead ? `${pulling.upstream}'den çekilecek bir şey yok` : `Kopya ${pulling?.upstream} ile aynı`;
    ui.box('Her şey güncel', [pulling ? `${copy}; projelere kopyalananlar da güncel.` : 'Projelere kopyalananlar güncel.', 'Hiçbir şey değiştirilmedi.']);
    return undefined;
  }
  // Without a keyboard nothing changes unless --yes says so: the plan alone is no consent.
  if (!yes && !(await ui.confirm('Güncelleme başlasın mı?', { initial: ui.interactive }))) {
    ui.item('info', `Vazgeçildi; hiçbir şey değiştirilmedi.${ui.interactive ? '' : ' Sormadan uygulamak için --yes ekle.'}`);
    process.exitCode = 1;
    return undefined;
  }

  ui.section('Güncelleniyor', [3, STAGES]);
  if (pulling?.behind) {
    const pulled = await ui.task(`git pull --ff-only · ${target.root}`, async () => fastForward(target.root, pulling));
    if (!pulled.ok) return stop(['git pull başarısız oldu; kopya ve projeler olduğu gibi kaldı.']);
  }
  // This process still holds the code it started with; the refresh must run the pulled code.
  if (!exists(path.join(target.root, 'scripts', 'lib', 'update.mjs'))) return manualRefresh(plan);
  await flushed();
  const child = spawnSync(process.execPath, [targetScript, 'update', '--approved', ...(anim ? [] : ['--no-anim'])], { stdio: 'inherit', env: process.env });
  process.exitCode = child.status ?? 1;
  return undefined;
}
