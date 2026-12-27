import path from 'node:path';
import { readJsonStrict } from './codex.mjs';
import { claudeConfigDir, pathKey, writeAtomic, writtenPathKey } from './util.mjs';

// The multi-agent setup: when it is on, the lead (the main session) is told which model and effort to
// give each subagent by its role, how many may run at once and when to retry a stronger way. Users pick
// a balance or set each role themselves, per project or as this computer's default for every project.
export const ROLES = ['inceleme', 'tasarim', 'uygulama', 'arama'];
export const ROLE_LABEL = { inceleme: 'İnceleme', tasarim: 'Tasarım ve teşhis', uygulama: 'Uygulama', arama: 'Arama' };
export const MODELS = ['inherit', 'fable', 'opus', 'sonnet', 'haiku'];
export const MODEL_LABEL = { inherit: 'senin modelin', fable: 'Fable', opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
export const PROFILE_LABEL = { dengeli: 'Dengeli', kalite: 'Kalite', maliyet: 'Maliyet', ozel: 'Özel' };
export const PROFILES = {
  dengeli: { inceleme: ['inherit', 'high'], tasarim: ['inherit', 'high'], uygulama: ['sonnet', 'medium'], arama: ['haiku', 'medium'] },
  kalite: { inceleme: ['inherit', 'high'], tasarim: ['inherit', 'high'], uygulama: ['inherit', 'high'], arama: ['haiku', 'medium'] },
  maliyet: { inceleme: ['sonnet', 'high'], tasarim: ['sonnet', 'high'], uygulama: ['sonnet', 'low'], arama: ['haiku', 'medium'] },
};
export const MAX_PARALLEL = 8;
const BUILTIN = { on: false, profile: 'dengeli', roles: {}, agents: {}, maxParallel: 4, escalate: true };

// Which role an agent has when the user has not given it one. Claude Code's own agents by name, the
// agents legacies ships by the shape of their names.
const ROLE_BY_NAME = { Explore: 'arama', Plan: 'tasarim', 'general-purpose': 'uygulama', 'type-design-analyzer': 'tasarim', 'network-troubleshooter': 'tasarim', 'spec-miner': 'tasarim', 'performance-optimizer': 'tasarim' };
const ROLE_PATTERNS = [
  [/architect$/, 'tasarim'],
  [/-lookup$/, 'arama'],
  [/-reviewer$|-analyzer$|^silent-failure-hunter$/, 'inceleme'],
];
// The same defaults in words, for the lead.
const ROLE_MEMBERS = {
  inceleme: 'adı -reviewer ya da -analyzer ile bitenler, silent-failure-hunter',
  tasarim: 'Plan, adı architect ile bitenler, type-design-analyzer, network-troubleshooter, spec-miner, performance-optimizer',
  uygulama: 'general-purpose ve tabloda adı geçmeyen diğer ajanlar',
  arama: 'Explore, adı -lookup ile bitenler',
};

// One file for this computer: the default every project follows, and what each project changed.
export const settingsFile = () => path.join(claudeConfigDir(), 'legacies-multiagent.json');

// Settings are kept per folder. Versions up to 0.6.5 kept them under the path as it was typed.
const ownSettings = (store, root) => store.projects[pathKey(root)] || store.projects[writtenPathKey(root)] || {};

function setOwnSettings(store, root, settings) {
  delete store.projects[writtenPathKey(root)];
  delete store.projects[pathKey(root)];
  if (settings) store.projects[pathKey(root)] = settings;
}

// Throws when the file is not valid JSON: writing over it would lose the settings of every project.
function readStore() {
  const data = readJsonStrict(settingsFile()) || {};
  return { default: data.default || {}, projects: data.projects || {} };
}

// The settings in force for a project (or, without one, for the computer), and which keys the project
// itself set. `problem` says why the settings file could not be read; the settings are the built-in ones then.
export function effectiveSettings(root = null) {
  let store = { default: {}, projects: {} };
  let problem = null;
  try {
    store = readStore();
  } catch (err) {
    problem = err.message;
    // Session start reads this too, and a broken settings file must not cost it the rest of its context.
  }
  const own = root ? ownSettings(store, root) : {};
  return { settings: { ...BUILTIN, ...store.default, ...own }, fromProject: new Set(Object.keys(own)), problem };
}

// `target` is 'project' (needs a root) or 'default'. `change` holds only the keys to set.
export function updateSettings({ root = null, target, change }) {
  const store = readStore();
  if (target === 'default') store.default = { ...store.default, ...change };
  else setOwnSettings(store, root, { ...ownSettings(store, root), ...change });
  writeAtomic(settingsFile(), JSON.stringify(store, null, 2));
}

export function resetSettings({ root = null, target }) {
  const store = readStore();
  if (target === 'default') store.default = {};
  else setOwnSettings(store, root, null);
  writeAtomic(settingsFile(), JSON.stringify(store, null, 2));
}

// Model and effort per role: a named balance, or the user's own table on top of the balanced one.
export function roleTable(settings) {
  const base = PROFILES[settings.profile] || PROFILES.dengeli;
  const table = {};
  for (const role of ROLES) {
    const own = settings.profile === 'ozel' ? settings.roles?.[role] : null;
    const [model, effort] = own ? [own.model, own.effort] : base[role];
    table[role] = { model, effort };
  }
  return table;
}

// Plugin agents are named `plugin:agent`; only the agent part says what it does.
export function roleOf(agent, assignments = {}) {
  const name = String(agent).split(':').pop();
  if (assignments[name]) return assignments[name];
  if (ROLE_BY_NAME[name]) return ROLE_BY_NAME[name];
  const hit = ROLE_PATTERNS.find(([pattern]) => pattern.test(name));
  return hit ? hit[1] : 'uygulama';
}

export const describeRole = ({ model, effort }) => `${MODEL_LABEL[model] || model} · ${effort}`;

// What the lead reads at session start while the setup is on.
export function policyText(settings, harness = 'claude') {
  const lines = [];
  if (harness === 'claude') {
    const table = roleTable(settings);
    lines.push(
      `## Çoklu ajan düzeni (açık · ${PROFILE_LABEL[settings.profile] || settings.profile})`,
      'Ajanı Agent aracıyla başlatırken rolüne göre model ve effort seç. Model "senin modelin" ise model alanını boş bırak. Rol seçiminde önce özel atamaya, sonra ajan adının tam eşleşmesine, ardından adın son ekine bak. `paket:ad` biçimindeki ajanlarda `ad` kısmını kullan.',
      '| Rol | Ajanlar | Model | Effort |',
      '|---|---|---|---|',
      ...ROLES.map((role) => `| ${ROLE_LABEL[role]} | ${ROLE_MEMBERS[role]} | ${MODEL_LABEL[table[role].model] || table[role].model} | ${table[role].effort} |`),
    );
    const assigned = Object.entries(settings.agents || {});
    if (assigned.length) lines.push(`Kullanıcının atamaları tablodan önce gelir: ${assigned.map(([agent, role]) => `${agent} → ${ROLE_LABEL[role] || role}`).join(', ')}.`);
  } else {
    lines.push('## Çoklu ajan düzeni (açık)', 'Alt ajanlara görev verirken Codex oturumunda kullanılabilen yerel rolleri ve ayarları kullan. Oturumun yetki ve eşzamanlılık sınırlarına uy.');
  }
  // When not to fan out, how writers stay apart and what counts as done: the parts of the orchestration rules
  // around that cost almost nothing and save the most tokens, broken merges and unproven results.
  lines.push(
    '- Tek dosyalık ya da birkaç satırlık değişiklik, belge ya da ayar düzenlemesi ve kısa sorular için ajan açma; kendin yap.',
    `- Aynı anda en fazla ${settings.maxParallel} ajan çalıştır. Her ajana farklı ve bağımsız bir soru ver. Bir adım diğerinin sonucuna bağlıysa sırayla ilerle.`,
    '- Her göreve hedefi, bakılacak alanı, dokunulmayacak yeri, yazma yetkisini, beklenen çıktıyı ve işin ne zaman bitmiş sayılacağını ekle. İş bir plana ya da spec\'e dayanıyorsa dosyasının yolunu ver. İnceleme çıktısında bulgu, dosya:satır kanıtı ve doğrulanamayan noktalar iste.',
    '- Yalnız okuyan ajanlar aynı çalışma kopyasını paylaşabilir. Aynı anda tek ajan yazsın; ikincisini ancak işleri birbirinden bağımsızsa aç. Yazan her ajanın dosyaları ayrı olsun. Çakışma riski varsa ayrı worktree ver. Paket tanımı ve kilit dosyalarını (package.json, pyproject.toml, go.mod, *.lock) ve ortak ayarları yalnız sen değiştir.',
  );
  lines.push(
    '- Yazan ajandan çalıştırdığı komutları ve sonuçlarını iste. "Bitti" ya da "testler geçti" sözü kanıt değildir: diff\'i kendin oku, bitiş ölçütünü gösteren kontrolü kendin çalıştır. Çalıştırılmayanı kullanıcıya söyle.',
    '- İnceleme gerekiyorsa kodu yazan ajana değil, yeni bir ajana yaptır; ona kabul ölçütlerini, diff\'i ve test sonucunu ver, yazanın gerekçelerini ya da kendi kanaatini verme.',
  );
  if (settings.escalate) lines.push('- Sonuç yetersizse önce görev kapsamını ve eldeki kanıtı kontrol et. Sorun muhakeme derinliğiyse bir kez daha bir üst effort ile dene. Eksik dosya veya yetki sorununu doğrudan ele al.');
  lines.push(`- ${settings.escalate ? 'O da' : 'Sonuç'} yetmezse yeni ajan ekleme: dur, neyin denendiğini ve neyin eksik kaldığını kullanıcıya bildir.`);
  lines.push('- Çelişen bulguların kaynağını aç ve sonucu kendin doğrula. Kullanıcıya tek bir sonuç sun. Sorarsa hangi işi hangi ajan yaptı, nasıl doğrulandı açıkla.');
  return lines.join('\n');
}
