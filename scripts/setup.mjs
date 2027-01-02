#!/usr/bin/env node
// legacies installer and uninstaller. Run it through install.sh / install.cmd, `legacies setup` or `legacies uninstall`.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT_CODEX_HOOKS } from './lib/codex.mjs';
import { GRAPHIFY_VERSION } from './lib/graphify.mjs';
import {
  analyzeClaude,
  detectEnvironment,
  detectInstalled,
  globalLeftovers,
  hasGlobalLeftovers,
  INSTALL_SCOPES,
  inPluginCache,
  installHint,
  keepRecords,
  missingRequirements,
  nothingInstalled,
  pathAdvice,
  planInstall,
  planUninstall,
  pluginLabel,
  readManifest,
  SCOPE_LABEL,
  TESTED_CLAUDE,
  TESTED_OPENCODE,
  writeManifest,
} from './lib/installer.mjs';
import { effectiveSettings } from './lib/multiagent.mjs';
import { changeFromDraft, chooseSettings } from './lib/multiagentflow.mjs';
import { PROJECT_OPENCODE_LOADER } from './lib/opencode.mjs';
import { choosePacks } from './lib/packflow.mjs';
import { findProjectRoot, withoutCode } from './lib/project.mjs';
import { bundledRules, unscopedBytes } from './lib/rules.mjs';
import * as ui from './lib/tui.mjs';
import { pathKey, readJson, samePath } from './lib/util.mjs';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = (readJson(path.join(PLUGIN_ROOT, '.claude-plugin', 'plugin.json'), {}) || {}).version || '?';

const uninstaller = process.platform === 'win32' ? '.\\uninstall.cmd' : './uninstall.sh';

const HELP = `legacies kurulum programı

Kullanım:
  install.sh | install.cmd | legacies setup      kurulum (etkileşimli)
  uninstall.sh | uninstall.cmd | legacies uninstall   tamamen kaldırma

Kurulum seçenekleri (etkileşimsiz kullanım için):
  --yes                 soruları varsayılanlarla geç
  --dry-run             yalnız analiz ve planı göster, hiçbir şeyi değiştirme
  --scope local|none    bu proje (yalnız senin için, yalnız bu bilgisayarda) ya da hiçbir proje
                        (yalnız hazırlık). Global kurulum yok: legacies proje başına kurulur
  --packs | --no-packs  kurulumdan sonra bu projenin teknoloji paketlerini seç (etkileşimli kurulumda varsayılan)
  --keep-global         eski sürümlerin global kurulumunu kaldırma (varsayılan: kaldırılır)
  --no-rules  --no-launcher  --codex  --no-codex  --opencode  --no-opencode
  --no-graphify         kod haritası motorunu (graphify) kurma; varsayılan: kurulur
  --multiagent | --no-multiagent  çoklu ajan düzenini aç ya da kapat (plugin klasöründe: bilgisayar
                        varsayılanı). Dengeyi sonradan: legacies multiagent on <denge>
  --disable-ecc         etkin ECC plugin'ini kapat
  --no-anim             animasyonsuz, düz çıktı

Kaldırma seçenekleri:
  --yes                 onay sormadan kaldır (hafızalar yine silinmez)
  --delete-memories     kayıtlı tüm projelerin .legacies/ klasörlerini de sil (kod grafı dahil)
`;

const BALANCES = [
  { value: 'dengeli', label: 'Dengeli', hint: 'önerilen · inceleme ve tasarım senin modelinle, uygulama Sonnet, arama Haiku' },
  { value: 'kalite', label: 'Kalite', hint: 'uygulama da senin modelinle; daha pahalı' },
  { value: 'maliyet', label: 'Maliyet', hint: 'Sonnet ve Haiku; daha ucuz, daha az titiz' },
  { value: 'ozel', label: 'Özel', hint: 'her rolü kendin seç' },
];

// Turning the multi-agent setup on in the installer asks for its balance; "Özel" opens the settings
// screen. Nothing is saved here: the plan step saves it after the user approves the plan.
async function chooseMultiagent({ on, ask, now, projectRoot }) {
  if (!on || !ask) return { on };
  const profile = await ui.select('Çoklu ajan düzeni: hangi denge?', BALANCES, { initial: Math.max(0, BALANCES.findIndex((b) => b.value === now.profile)) });
  if (profile !== 'ozel') return { on: true, profile };
  return changeFromDraft(await chooseSettings({ pluginRoot: PLUGIN_ROOT, root: projectRoot, initial: { ...now, on: true, profile } }));
}

function parseFlags(argv) {
  const flags = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) flags._.push(a);
    else if (a === '--scope') flags.scope = argv[(i += 1)];
    else if (a.startsWith('--no-')) flags[a.slice(5)] = false;
    else flags[a.slice(2)] = true;
  }
  return flags;
}

const KNOWN_FLAGS = {
  install: ['yes', 'dry-run', 'scope', 'packs', 'keep-global', 'rules', 'launcher', 'codex', 'opencode', 'graphify', 'multiagent', 'disable-ecc', 'anim'],
  uninstall: ['yes', 'delete-memories', 'anim'],
};

// Ignored, a typo would do more than was asked: `--dryrun` would install, `uninstall --dry-run` would remove.
function unknownArgument(mode, flags) {
  const { _: words, ...rest } = flags;
  const name = Object.keys(rest).find((k) => !KNOWN_FLAGS[mode].includes(k));
  if (name) return `Bilinmeyen seçenek: --${rest[name] === false ? 'no-' : ''}${name}`;
  if ('scope' in rest && ![...INSTALL_SCOPES, 'user', 'project'].includes(rest.scope)) return `Bilinmeyen kapsam: --scope ${rest.scope ?? ''}`.trim();
  return words.length > 1 ? `Bilinmeyen argüman: ${words[1]}` : null;
}

function printEnvironment(env) {
  ui.item(env.node.ok ? 'ok' : 'fail', `Node ${env.node.version}`, env.node.ok ? 'en az 18' : 'en az 18 gerekli');
  ui.item(env.git ? 'ok' : 'fail', env.git ? `git ${env.git}` : 'git bulunamadı');
  if (env.claude) ui.item(env.claude.tested ? 'ok' : 'warn', `Claude Code ${env.claude.version}`, env.claude.tested ? '' : `${TESTED_CLAUDE} ve sonrasıyla test edildi`);
  else ui.item(env.opencode?.ready ? 'skip' : 'fail', 'Claude Code CLI bulunamadı', env.opencode?.ready ? 'OpenCode ile devam edilebilir' : 'Claude Code veya OpenCode 2 gerekli');
  ui.item(env.codex ? 'ok' : 'skip', env.codex ? `Codex CLI ${env.codex.version}` : 'Codex CLI yok', 'isteğe bağlı');
  ui.item(env.opencode?.ready ? (env.opencode.tested ? 'ok' : 'warn') : env.opencode ? 'fail' : 'skip', env.opencode ? `OpenCode CLI ${env.opencode.version}` : 'OpenCode CLI yok', env.opencode?.ready ? (env.opencode.tested ? 'isteğe bağlı' : `${TESTED_OPENCODE} ve sonrasıyla test edildi`) : env.opencode ? 'V2 gerekli' : 'isteğe bağlı');
  if (env.graphify?.version === GRAPHIFY_VERSION) ui.item('ok', `graphify ${GRAPHIFY_VERSION}`, 'kod haritası');
  else ui.item('info', `graphify ${GRAPHIFY_VERSION} kurulacak`, env.uv ? 'kod haritası; uv ile' : 'kod haritası; önce uv kurulacak');
}

function printReport(report) {
  ui.item('ok', 'settings.json geçerli');
  const others = [...report.plugins, ...report.uninspected].map((p) => p.id);
  ui.item('info', others.length ? `Etkin diğer plugin'ler: ${others.join(', ')}` : 'Başka etkin plugin yok');
  // One row per install would repeat the same line for every project; the projects go underneath instead.
  const SHOWN = 5;
  const groups = new Map();
  for (const e of report.legacies) {
    const key = `${e.scope}|${e.readFromFolder || e.version}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  for (const entries of groups.values()) {
    const [e] = entries;
    const where = entries.map((x) => x.projectPath).filter(Boolean);
    const many = { local: 'yalnız bu bilgisayar', project: 'ortak .claude/settings.json' }[e.scope];
    const title = where.length > 1 && many ? `legacies zaten kurulu: ${where.length} projede (${many})` : `legacies zaten kurulu (${SCOPE_LABEL[e.scope] || e.scope})`;
    ui.item('info', title, e.readFromFolder ? `kaynak: ${e.readFromFolder}` : `sürüm ${e.version}`);
    for (const p of where.slice(0, SHOWN)) ui.detail(p);
    if (where.length > SHOWN) ui.detail(`… ve ${where.length - SHOWN} proje daha`);
  }
  // A marketplace registered from another folder means Claude Code loads the plugin from there, not from here.
  const marketPath = report.marketplace && (report.marketplace.path || report.marketplace.installLocation);
  if (marketPath && !inPluginCache(PLUGIN_ROOT) && pathKey(marketPath) !== pathKey(PLUGIN_ROOT) && report.marketplace.source === 'directory') {
    ui.item('warn', `Marketplace başka bir klasörden kayıtlı: ${marketPath}`);
    ui.detail(`Claude Code plugin'i oradan yükler; bu klasördeki (${PLUGIN_ROOT}) değişiklikler devreye girmez.`);
    ui.detail('Güncellemek için o klasörde git pull çalıştır.');
  }
  for (const w of report.warnings) {
    ui.item('warn', w.text);
    ui.detail(`öneri: ${w.fix}`);
  }
  for (const u of report.uninspected) {
    ui.item('warn', `${u.id} incelenemedi; çakışma denetiminde atlandı`, 'kurulumu etkilemez');
    ui.detail(u.reason.slice(0, 200));
  }
  for (const n of report.notes) ui.item('info', n);
  if (!report.warnings.length) ui.item('ok', report.uninspected.length ? "İncelenen plugin'lerde legacies ile çakışan bir hafıza sistemi yok" : 'legacies ile çakışan bir hafıza sistemi yok');
}

async function install(flags) {
  await ui.banner(`v${VERSION} · projeye özel yerel hafıza · kurulum`);
  if (flags.scope === 'user') {
    ui.box('Global kurulum yok', ['legacies proje başına kurulur: her proje çekirdeği ve kendi', 'teknoloji paketlerini alır, diğer projeler bağlam harcamaz.', '', 'Projenin klasöründe: legacies setup'], { tone: 'fail' });
    process.exitCode = 2;
    return;
  }
  if (flags.scope === 'project') {
    ui.box('Ekiple paylaşılan kurulum yok', ['legacies yalnız senin için kurulur; projenin ortak ayarına ve git\'e', 'bir şey eklenmez.', '', 'Projenin klasöründe: legacies setup'], { tone: 'fail' });
    process.exitCode = 2;
    return;
  }

  const STAGES = 5;
  ui.section('Sistem kontrolü', [1, STAGES]);
  const env = (await ui.task('Sistem taranıyor', async () => detectEnvironment(), { minMs: 600 })).result;
  printEnvironment(env);
  const missing = missingRequirements(env);
  if (missing.length) {
    ui.section('Önce bunları kur');
    for (const m of missing) {
      ui.item('fail', m.text);
      ui.detail(installHint(m.what, env.platform));
    }
    ui.box('Kurulum yapılmadı', ['Eksikleri kurup bu komutu yeniden çalıştır.', 'Bilgisayarında hiçbir şey değiştirilmedi.'], { tone: 'fail' });
    process.exitCode = 1;
    return;
  }

  const projectRoot = findProjectRoot(process.cwd());
  // install.sh runs in the plugin's own folder: there it only prepares the machine, unless asked otherwise.
  const inPluginFolder = samePath(projectRoot, PLUGIN_ROOT);
  let report = { settings: { ok: true }, plugins: [], legacies: [], marketplace: null, userHooks: [], warnings: [], notes: [], uninspected: [] };
  ui.section('Mevcut Claude Code kurulumu', [2, STAGES]);
  if (!env.claude) ui.item('skip', 'Claude Code yok', 'bu adım atlandı');
  else {
    const analysis = await ui.task('Plugin\'ler, hook\'lar ve skill\'ler inceleniyor', () => analyzeClaude({ pluginRoot: PLUGIN_ROOT, cwd: projectRoot || os.homedir() }), { minMs: 700 });
    // The plan decides from Claude Code's plugin and marketplace lists whether legacies is already
    // registered and installed. Without them it would run `marketplace add` and `plugin install` over what
    // is there, even for a marketplace registered from another folder, which it otherwise leaves alone.
    // So a list it cannot read stops setup before anything changes.
    if (!analysis.ok) {
      ui.box('Claude Code kurulumu okunamadı', [
        String(analysis.error.message),
        '',
        'legacies neyin zaten kurulu olduğunu bilmeden devam etmez; bilgisayarında hiçbir şey değiştirilmedi.',
        '',
        '1. İlk satırdaki claude komutunu kendin çalıştırıp tam çıktısına bak.',
        `2. Claude Code'u güncelle (${ui.code('claude update')}) ve kurulumu yeniden başlat.`,
        `3. Sürüyorsa Claude Code çıktısının biçimi değişmiş olabilir: legacies'i güncelle (kaynak klasörde ${ui.code('git pull')}) ya da hatayı bildir.`,
      ], { tone: 'fail' });
      process.exitCode = 1;
      return;
    }
    report = analysis.result;
    if (!report.settings.ok) {
      ui.item('fail', report.settings.error);
      process.exitCode = 1;
      return;
    }
    printReport(report);
  }
  const leftovers = globalLeftovers(report);
  if (hasGlobalLeftovers(leftovers)) {
    const parts = [leftovers.plugin && 'plugin (her projede yüklenir)', leftovers.rules.length && `${leftovers.rules.length} kural (~/.claude/rules)`, leftovers.codex && 'Codex adaptörü (~/.codex)'];
    ui.item('warn', `Eski sürümden global kurulum: ${parts.filter(Boolean).join(', ')}`);
    ui.detail('legacies artık proje başına kurulur; global parçalar her projede bağlam harcar.');
  }

  ui.section('Seçenekler', [3, STAGES]);
  // Per project only: the packs a project needs depend on its stack, and other projects pay nothing.
  const scopes = [
    { value: 'local', label: 'Yalnız bu projede, yalnız bu bilgisayarda', hint: projectRoot && !inPluginFolder ? `önerilen · ${path.basename(projectRoot)}` : '', disabled: !projectRoot },
    { value: 'none', label: 'Şimdilik hiçbir projeye kurma', hint: `${inPluginFolder ? 'önerilen · ' : ''}marketplace ve legacies komutu hazırlanır; projede: legacies setup`, disabled: Boolean(projectRoot) && !inPluginFolder },
  ];
  const usable = scopes.filter((s) => !s.disabled).map((s) => s.value);
  let { scope } = flags;
  if (!scope && usable.length === 1) {
    [scope] = usable;
    ui.item('info', scope === 'local' ? `Kurulacak yer: ${path.basename(projectRoot)}, yalnız bu bilgisayarda` : 'Proje klasöründe değilsin: yalnız marketplace ve legacies komutu hazırlanır', scope === 'none' ? 'projede: legacies setup' : '');
  } else scope ??= await ui.select('legacies nerede çalışsın?', scopes, { initial: usable.indexOf('none') });
  if (scope === 'local' && !projectRoot) {
    ui.item('fail', 'Proje bazlı kurulum için bu komutu projenin klasöründe çalıştır.');
    process.exitCode = 2;
    return;
  }
  const rules = bundledRules(PLUGIN_ROOT);
  const rulesPossible = Boolean(env.claude) && scope !== 'none';
  const codexPossible = Boolean(env.codex?.ready) && scope !== 'none';
  const openCodePossible = Boolean(env.opencode?.ready) && scope !== 'none';
  // Without a project the multi-agent choice becomes this computer's default for every project.
  const multiagentTarget = scope === 'none' ? 'default' : 'project';
  const multiagentNow = effectiveSettings(multiagentTarget === 'project' ? projectRoot : null).settings;
  const defaults = {
    rules: flags.rules ?? rulesPossible,
    launcher: flags.launcher ?? true,
    codex: flags.codex ?? codexPossible,
    opencode: flags.opencode ?? openCodePossible,
    multiagent: flags.multiagent ?? multiagentNow.on,
  };
  const askComponents = !flags.yes && ['rules', 'launcher', 'codex', 'opencode', 'multiagent'].every((k) => flags[k] === undefined);
  const chosen = askComponents
    ? await ui.multiselect('Ek bileşenler', [
        { value: 'rules', label: 'Kodlama kuralları', hint: env.claude ? `${rules.length} dosya, her oturuma ~${Math.round(unscopedBytes(rules) / 4)} token` : 'Claude Code yok', checked: defaults.rules, disabled: !rulesPossible },
        { value: 'launcher', label: "Her terminalde 'legacies' komutu", hint: env.launcherDir, checked: defaults.launcher },
        { value: 'codex', label: 'Codex adaptörü (bu proje)', hint: !env.codex?.ready ? 'Codex yok' : scope === 'none' ? 'proje seçilmedi' : `${PROJECT_CODEX_HOOKS}, Codex'te /hooks ile onaylanır`, checked: defaults.codex, disabled: !codexPossible },
        { value: 'opencode', label: 'OpenCode adaptörü (bu proje)', hint: !env.opencode ? 'OpenCode yok' : scope === 'none' ? 'proje seçilmedi' : `${PROJECT_OPENCODE_LOADER}, git'e girmez`, checked: defaults.opencode, disabled: !openCodePossible },
        { value: 'multiagent', label: 'Çoklu ajan düzeni', hint: `${multiagentTarget === 'default' ? 'bilgisayar varsayılanı' : 'bu proje'}; lider ajanlara işe göre model ve effort verir · sonradan: legacies multiagent`, checked: defaults.multiagent },
      ])
    : Object.keys(defaults).filter((k) => defaults[k] && (k !== 'rules' || rulesPossible) && (k !== 'codex' || codexPossible) && (k !== 'opencode' || openCodePossible));
  const multiagent = await chooseMultiagent({ on: chosen.includes('multiagent'), ask: askComponents, now: multiagentNow, projectRoot });
  const ecc = report.warnings.find((w) => w.ecc);
  const disableEcc = ecc ? (flags['disable-ecc'] ?? (flags.yes ? false : await ui.confirm(`${ecc.id} kapatılsın mı? Çakışmayı önler, kaldırmaz.`, { initial: false }))) : false;
  const removeGlobal = hasGlobalLeftovers(leftovers) && !flags['keep-global'] && (flags.yes || (await ui.confirm('Eski global kurulum kaldırılsın mı? Hafızalar ve plugin verisi kalır.', { initial: true })));
  const options = {
    scope,
    projectRoot,
    disableEcc,
    removeGlobal,
    leftovers,
    ...Object.fromEntries(['rules', 'launcher', 'codex', 'opencode'].map((k) => [k, chosen.includes(k)])),
    graphify: flags.graphify !== false,
    multiagent: { target: multiagentTarget, change: multiagent },
  };

  ui.section('Yapılacaklar', [4, STAGES]);
  const plan = planInstall({ pluginRoot: PLUGIN_ROOT, env, report, options });
  for (const step of plan.steps) ui.item(step.change ? 'add' : 'skip', step.title, step.detail);
  ui.section('Dokunulmayacaklar');
  for (const u of plan.untouched) ui.item('keep', u);

  if (flags['dry-run']) {
    ui.box('Deneme modu', ['--dry-run: analiz ve plan gösterildi, hiçbir şey değiştirilmedi.']);
    return;
  }
  if (!flags.yes && !(await ui.confirm('Kurulum başlasın mı?', { initial: true }))) {
    ui.item('info', 'Vazgeçildi; hiçbir şey değiştirilmedi.');
    return;
  }

  ui.section('Kuruluyor', [5, STAGES]);
  const done = [];
  let failed = null;
  const previous = readManifest();
  // Written before the first step and again as steps finish: an install stopped halfway (Ctrl+C during a long
  // download) has already changed the project, and uninstall must find it.
  const record = () => {
    const kept = (previous.scopes || []).filter((s) => !(s.scope === scope && s.projectRoot === projectRoot) && !(s.scope === 'user' && done.includes('global-plugin')));
    writeManifest({
      version: VERSION,
      pluginRoot: PLUGIN_ROOT,
      scopes: scope === 'none' ? kept : [...kept, { scope, projectRoot }],
      eccDisabledByUs: [...(previous.eccDisabledByUs || []), ...(done.includes('ecc') ? [{ id: ecc.id, projectRoot }] : [])],
    });
  };
  record();
  for (const [i, step] of plan.steps.entries()) {
    const r = await ui.task(step.title, step.run, { progress: [i + 1, plan.steps.length] });
    if (r.ok) {
      done.push(step.id);
      record();
    } else if (step.critical) {
      failed = step;
      break;
    } else failed = failed || step;
  }

  // The project's stack decides its packs; interactive installs go straight to the checklist,
  // a scripted one only with --packs.
  const packsHere = env.claude && !failed && projectRoot && scope === 'local' && flags.packs !== false && (flags.packs || (!flags.yes && ui.interactive));
  if (packsHere) await choosePacks({ pluginRoot: PLUGIN_ROOT, root: projectRoot, yes: Boolean(flags.yes) });

  const pathCommands = done.includes('launcher') && !env.launcherOnPath ? pathAdvice(env.launcherDir) : [];
  const steps = [];
  if (scope === 'none') {
    steps.push(`Her projenin klasöründe: ${ui.code('legacies setup')} (çekirdek + o projenin paketleri).`);
    if (env.claude) steps.push(`Sonra Claude Code'u o klasörde aç ve ${ui.code('/legacies:onboard')} çalıştır.`);
  } else {
    if (env.claude) {
      steps.push(`Claude Code'u bu projenin klasöründe aç (alt ya da üst klasörde legacies yüklenmez); açık bir oturumda ${ui.code('/reload-plugins')}.`);
      steps.push(withoutCode(projectRoot)
        ? `İlk oturumda ${ui.code('/legacies:kickoff')} ve fikrin: ilk sürüm birlikte netleşir ve planlanır.`
        : `İlk oturumda ${ui.code('/legacies:onboard')}: proje bir kez incelenip hafızası kurulur.`);
      steps.push(`Paketleri sonradan değiştirmek için: ${ui.code('legacies packs')}`);
    }
    if (done.includes('opencode')) steps.push("OpenCode'u bu projede yeniden aç; legacies skill'leri ve proje hafızası otomatik yüklenir.");
  }
  if (done.includes('global-plugin')) steps.push(`legacies'i kullandığın diğer projelerde bir kez: ${ui.code('legacies setup')}`);
  if (pathCommands.length) steps.push("'legacies' komutu için PATH'e ekle; komut kutunun altında.");
  if (done.includes('codex')) steps.push(`Codex'te bu projeyi aç, güven ve ${ui.code('/hooks')} ekranında legacies hook'larını onayla.`);
  const next = [
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    `Kullanım rehberi: ${path.join(PLUGIN_ROOT, 'docs', 'KULLANIM.md')}`,
    `Kaldırmak için: ${ui.code('legacies uninstall')}  (ya da plugin klasöründe ${uninstaller})`,
  ];
  if (failed) ui.box(`Kurulum yarım kaldı: ${failed.title}`, ['Yukarıdaki hatayı düzeltip komutu yeniden çalıştır;', 'tamamlanan adımlar tekrar yapılmaz.'], { tone: 'fail' });
  else {
    ui.box(`legacies ${VERSION} kuruldu`, next);
    if (pathCommands.length) {
      ui.item('info', `PATH'e ${env.launcherDir} eklemek için çalıştır, sonra yeni bir terminal aç:`);
      for (const cmd of pathCommands) ui.command(cmd);
    }
  }
  // The pack selection has set its own exit code when a pack failed.
  if (failed) process.exitCode = 1;
}

async function uninstall(flags) {
  await ui.banner(`v${VERSION} · kaldırma`);
  ui.section('Bilgisayardaki legacies parçaları', [1, 4]);
  const scan = await ui.task('Aranıyor', () => detectInstalled({ pluginRoot: PLUGIN_ROOT }), { minMs: 600 });
  if (!scan.ok) {
    ui.box('Tarama başarısız', [String(scan.error.message)], { tone: 'fail' });
    process.exitCode = 1;
    return;
  }
  const found = scan.result;
  if (nothingInstalled(found)) {
    ui.box('Kaldırılacak bir şey yok', ['legacies bu bilgisayarda kurulu görünmüyor.']);
    return;
  }
  for (const p of found.plugins) ui.item('info', `${pluginLabel(p)}: ${SCOPE_LABEL[p.scope] || p.scope}`, p.projectPath || '');
  if (found.marketplace) ui.item('info', 'Marketplace kaydı', found.marketplace.path || found.marketplace.repo || '');
  if (found.userRules.length) ui.item('info', `Global kurallar: ${found.userRules.length} dosya`);
  if (found.launchers.length) ui.item('info', "'legacies' komutu", found.launchers.join(', '));
  if (found.codex) ui.item('info', "Codex'in eski global adaptörü", found.codex.home);
  for (const p of found.projects) ui.item('info', `Proje: ${p.root}`, [p.memory && 'hafıza', p.rules && 'kurallar', p.packRules && 'paket kuralları', p.codex && "Codex hook'ları", p.opencode && 'OpenCode adaptörü'].filter(Boolean).join(' + '));
  if (found.graphify) ui.item('info', "legacies'in graphify kopyası", found.graphify);

  ui.section('Seçenekler', [2, 4]);
  const withMemory = found.projects.filter((p) => p.memory);
  let memories = [];
  if (flags['delete-memories']) memories = withMemory.map((p) => p.root);
  else if (withMemory.length && !flags.yes) {
    memories = await ui.multiselect('Silinecek proje hafızaları (hafızalar senin verindir; varsayılan: hiçbiri)', withMemory.map((p) => ({ value: p.root, label: p.root, hint: '.legacies (kod grafı dahil)', checked: false })));
  }
  if (!withMemory.length) ui.item('skip', 'Silinecek proje hafızası yok');
  else if (!memories.length) ui.item('keep', `${withMemory.length} projenin hafızası korunacak`);
  const restoreEcc = found.eccDisabled.length ? (flags.yes ? true : await ui.confirm(`Kurulumda kapatılan ${[...new Set(found.eccDisabled.map((e) => e.id))].join(', ')} yeniden açılsın mı?`, { initial: true })) : false;

  const plan = planUninstall({ pluginRoot: PLUGIN_ROOT, found, options: { memories, restoreEcc } });
  ui.section('Kaldırılacaklar', [3, 4]);
  for (const step of plan.steps) ui.item('remove', step.title);
  ui.item('keep', `Kaynak klasör silinmez: ${PLUGIN_ROOT}`);
  for (const { root, ids } of found.shared) {
    ui.item('keep', `Projenin ortak ayarına dokunulmaz: ${path.join(root, '.claude', 'settings.json')}`);
    ui.detail(`Projede çalışan herkes için kaldırmak istersen o dosyadan şu satırları sil: ${ids.join(', ')}`);
  }
  if (!flags.yes && !(await ui.confirm('Kaldırma başlasın mı? Bu işlem geri alınamaz.', { initial: false }))) {
    ui.item('info', 'Vazgeçildi; hiçbir şey değiştirilmedi.');
    return;
  }

  ui.section('Kaldırılıyor', [4, 4]);
  let failures = 0;
  let leftBehind = false;
  for (const [i, step] of plan.steps.entries()) {
    if (step.records && leftBehind) {
      keepRecords(found);
      ui.item('keep', step.title, 'kalanlar yeniden bulunsun diye silinmedi');
    } else if (!(await ui.task(step.title, step.run, { progress: [i + 1, plan.steps.length] })).ok) {
      failures += 1;
      leftBehind ||= !step.restores;
    }
  }
  if (failures) ui.box('Kaldırma kısmen tamamlandı', [`${failures} adım başarısız oldu; yukarıdaki hataları kontrol et.`, ...(leftBehind ? [`Düzeltince plugin klasöründe ${uninstaller} çalıştır: kalanları bulup kaldırır.`] : [])], { tone: 'warn' });
  else {
    ui.box('legacies kaldırıldı', [
      'Kaldırılan bileşenlerin devreden çıkması için açık Claude Code, Codex ve OpenCode oturumlarını yeniden başlat.',
      memories.length ? `${memories.length} projenin hafızası silindi.` : 'Proje hafızaları korundu (.legacies/ klasörleri).',
      'Çalışma alanlarının ortak hafızası (~/.claude/legacies-workspaces) ve kişisel katalog (~/.claude/legacies-catalog) da korundu.',
      '',
      'Kaynak klasörü istersen elle silebilirsin:',
      `  ${PLUGIN_ROOT}`,
    ]);
  }
  process.exitCode = failures ? 1 : 0;
}

const flags = parseFlags(process.argv.slice(2));
const mode = flags._[0] || 'install';
const unknown = flags.help || mode === 'help' ? null : unknownArgument(mode === 'uninstall' ? 'uninstall' : 'install', flags);
ui.setAnimation(flags.anim !== false);
if (flags.help || mode === 'help') process.stdout.write(HELP);
else if (unknown) {
  process.stderr.write(`${unknown}\nHiçbir şey değiştirilmedi. Seçenekler için: --help\n`);
  process.exitCode = 2;
} else if (mode === 'uninstall') await uninstall(flags);
else if (mode === 'install' || mode === 'check') await install(mode === 'check' ? { ...flags, 'dry-run': true } : flags);
else {
  process.stdout.write(HELP);
  process.exitCode = 2;
}
