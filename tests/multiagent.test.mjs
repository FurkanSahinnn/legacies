import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { roleOf } from '../scripts/lib/multiagent.mjs';
import { cli, gitRepo, hook, initMemory, tempDir, write } from './helpers.mjs';

const SETTINGS_DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'drive-settings.mjs');

const context = (res) => res.json && res.json.hookSpecificOutput && res.json.hookSpecificOutput.additionalContext;

// One computer: every call shares the Claude config folder, where the settings live.
function machine() {
  const env = { CLAUDE_CONFIG_DIR: tempDir('legacies-config-') };
  return {
    env,
    run(root, args) {
      const res = cli(root, ['multiagent', ...args], { env });
      assert.equal(res.status, 0, res.stderr);
      return res.stdout;
    },
    start: (root) => context(hook(root, 'session-start', { source: 'startup' }, { env })) || '',
  };
}

function project() {
  const root = gitRepo();
  initMemory(root);
  return root;
}

test('the multi-agent setup is off by default, so the lead gets no agent rules', () => {
  assert.doesNotMatch(machine().start(project()), /Çoklu ajan düzeni/);
});

test('multiagent on gives the lead the balanced role table at session start', () => {
  const m = machine();
  const root = project();
  m.run(root, ['on']);
  const text = m.start(root);
  assert.match(text, /Çoklu ajan düzeni \(açık · Dengeli\)/);
  assert.match(text, /\| Uygulama \| [^|]+ \| Sonnet \| medium \|/);
  assert.match(text, /en fazla 4 ajan/);
});

test('the search role runs Haiku at medium effort in every ready-made balance', () => {
  const m = machine();
  const root = project();
  for (const balance of ['dengeli', 'kalite', 'maliyet']) {
    m.run(root, ['on', balance]);
    assert.match(m.start(root), /\| Arama \| [^|]+ \| Haiku \| medium \|/, balance);
  }
});

test('multiagent settings hold for a project opened through a link to its folder', () => {
  const m = machine();
  const root = project();
  const link = path.join(tempDir(), 'link');
  fs.symlinkSync(root, link, 'junction');
  m.run(root, ['on', 'kalite']);
  assert.match(m.start(link), /Çoklu ajan düzeni \(açık · Kalite\)/);
});

test('multiagent settings saved under the path as it was typed still apply, and turning them off sticks', () => {
  const m = machine();
  const root = project();
  const link = path.join(tempDir(), 'link');
  fs.symlinkSync(root, link, 'junction');
  const key = process.platform === 'win32' ? link.toLowerCase() : link;
  fs.writeFileSync(path.join(m.env.CLAUDE_CONFIG_DIR, 'legacies-multiagent.json'), JSON.stringify({ projects: { [key]: { on: true, profile: 'maliyet' } } }));
  assert.match(m.start(link), /Çoklu ajan düzeni \(açık · Maliyet\)/);
  m.run(link, ['off']);
  assert.doesNotMatch(m.start(link), /Çoklu ajan düzeni/);
});

test('a settings file saved with a byte order mark still counts and keeps every project', () => {
  const m = machine();
  const [first, second] = [project(), project()];
  m.run(first, ['on', 'maliyet']);
  const file = path.join(m.env.CLAUDE_CONFIG_DIR, 'legacies-multiagent.json');
  fs.writeFileSync(file, `\uFEFF${fs.readFileSync(file, 'utf8')}`);
  assert.match(m.start(first), /\(açık · Maliyet\)/);
  m.run(second, ['on', 'kalite']);
  assert.match(m.start(first), /\(açık · Maliyet\)/);
});

test('multiagent does not write over a settings file it cannot read, and the session still starts', () => {
  const m = machine();
  const root = project();
  const file = path.join(m.env.CLAUDE_CONFIG_DIR, 'legacies-multiagent.json');
  const broken = '{ "projects": { "/work/web": { "on": true, } } }';
  fs.writeFileSync(file, broken);
  for (const args of [['on'], ['default', 'on'], ['reset']]) {
    const res = cli(root, ['multiagent', ...args], { env: m.env });
    assert.equal(res.status, 1, args.join(' '));
    assert.match(res.stderr, /geçerli JSON değil/);
  }
  assert.equal(fs.readFileSync(file, 'utf8'), broken);
  assert.match(m.start(root), /legacies/);
});

test('multiagent status says when the settings file cannot be read instead of passing the defaults off as saved', () => {
  const m = machine();
  const root = project();
  assert.doesNotMatch(m.run(root, ['status']), /geçerli JSON değil/);
  fs.writeFileSync(path.join(m.env.CLAUDE_CONFIG_DIR, 'legacies-multiagent.json'), '{ "default": { "on": true, } }');
  for (const args of [['status'], [], ['default', 'status']]) {
    const text = m.run(root, args);
    assert.match(text, /legacies-multiagent\.json geçerli JSON değil/, args.join(' '));
    assert.match(text, /varsayılan ayarlar/);
  }
});

test('multiagent off takes the rules away and keeps the chosen balance for next time', () => {
  const m = machine();
  const root = project();
  m.run(root, ['on', 'kalite']);
  m.run(root, ['off']);
  assert.doesNotMatch(m.start(root), /Çoklu ajan düzeni/);
  m.run(root, ['on']);
  assert.match(m.start(root), /Çoklu ajan düzeni \(açık · Kalite\)/);
});

test('multiagent set changes one role, keeps the others and makes the balance custom', () => {
  const m = machine();
  const root = project();
  m.run(root, ['on', 'maliyet']);
  m.run(root, ['set', 'uygulama', 'opus', 'high']);
  const text = m.start(root);
  assert.match(text, /\(açık · Özel\)/);
  assert.match(text, /\| Uygulama \| [^|]+ \| Opus \| high \|/);
  assert.match(text, /\| İnceleme \| [^|]+ \| Sonnet \| high \|/);
});

test('multiagent role gives an agent another role, and the lead is told', () => {
  const m = machine();
  const root = project();
  m.run(root, ['on']);
  m.run(root, ['role', 'architect', 'uygulama']);
  assert.match(m.start(root), /architect → Uygulama/);
});

test('multiagent set paralel and yukselt change the rules the lead gets', () => {
  const m = machine();
  const root = project();
  m.run(root, ['on']);
  m.run(root, ['set', 'paralel', '2']);
  m.run(root, ['set', 'yukselt', 'off']);
  const text = m.start(root);
  assert.match(text, /en fazla 2 ajan/);
  assert.doesNotMatch(text, /bir üst effort/);
});

function leadRules() {
  const m = machine();
  const root = project();
  m.run(root, ['on']);
  return m.start(root);
}

test('the lead is told to do small changes and short questions itself, without agents', () => {
  assert.match(leadRules(), /birkaç satırlık[^\n]*ajan açma/);
});

test('the lead is told to keep writing agents on separate files and to change shared manifests itself', () => {
  const text = leadRules();
  assert.match(text, /Yazan her ajanın dosyaları ayrı/);
  assert.match(text, /kilit dosyalarını[^\n]*yalnız sen/);
});

test('the lead is told to end with which agent did what and how it was checked', () => {
  assert.match(leadRules(), /hangi işi hangi ajan yaptı, nasıl doğrulandı/);
});

test('the lead gives a task an end, keeps one writer and asks for proof of a finished one', () => {
  const text = leadRules();
  assert.match(text, /hedefi.*dokunulmayacak yeri.*ne zaman bitmiş sayılacağını/);
  assert.match(text, /Aynı anda tek ajan yazsın/);
  assert.match(text, /kanıt değildir.*kontrolü kendin çalıştır/);
});

test('the lead has new code reviewed by an agent that did not write it and does not hear its reasons', () => {
  assert.match(leadRules(), /kodu yazan ajana değil, yeni bir ajana yaptır.*kabul ölçütlerini, diff'i ve test sonucunu ver, yazanın gerekçelerini/);
});

test('the lead stops and reports instead of adding agents, with and without the retry rule', () => {
  const m = machine();
  const root = project();
  m.run(root, ['on']);
  assert.match(m.start(root), /bir üst effort ile dene[^\n]*\n- O da yetmezse yeni ajan ekleme: dur/);
  m.run(root, ['set', 'yukselt', 'off']);
  assert.match(m.start(root), /- Sonuç yetmezse yeni ajan ekleme: dur/);
});

test('Claude delegation asks for separate questions and source evidence before synthesis', () => {
  const text = leadRules();
  assert.match(text, /farklı ve bağımsız bir soru/);
  assert.match(text, /bulgu.*dosya:satır.*doğrulanamayan/);
  assert.match(text, /çelişen bulguların kaynağını/i);
});

test('a project follows the computer default until it sets its own', () => {
  const m = machine();
  const first = project();
  const second = project();
  m.run(first, ['default', 'on', 'maliyet']);
  assert.match(m.start(second), /\(açık · Maliyet\)/);
  m.run(second, ['on', 'kalite']);
  assert.match(m.start(second), /\(açık · Kalite\)/);
  assert.match(m.start(first), /\(açık · Maliyet\)/);
});

test('multiagent status shows whether it is on and each role', () => {
  const m = machine();
  const root = project();
  m.run(root, ['on']);
  const out = m.run(root, ['status']);
  assert.match(out, /açık · Dengeli/);
  assert.match(out, /Uygulama\s+Sonnet · medium/);
});

test('multiagent refuses a model it does not know and lists the ones it takes', () => {
  const m = machine();
  const res = cli(project(), ['multiagent', 'set', 'uygulama', 'gpt', 'high'], { env: m.env });
  assert.equal(res.status, 2);
  assert.match(res.stderr, /opus/);
});

// Enter on "Durum" turns it on; on "Denge" it opens the balances (↓ to Kalite); ↑↑ wraps to the confirm row.
test('the settings screen changes a row with Enter and saves only after "Emin misiniz?"', () => {
  const keys = [['\r', 'return'], ['', 'down'], ['\r', 'return'], ['', 'down'], ['\r', 'return'], ['', 'up'], ['', 'up'], ['\r', 'return'], ['e', 'e']];
  const res = spawnSync(process.execPath, [SETTINGS_DRIVER], { encoding: 'utf8', env: { ...process.env, KEYS: JSON.stringify(keys) }, timeout: 10000 });
  assert.equal(res.status, 0, res.stderr);
  const chosen = JSON.parse(res.stdout);
  assert.equal(chosen.on, true);
  assert.equal(chosen.profile, 'kalite');
  assert.deepEqual(chosen.roles.uygulama, { model: 'inherit', effort: 'high' });
});

// ↑↑ wraps to the agents row; the user's agent follows Claude Code's own three; Enter gives it the first role.
test('the settings screen offers the user agents of the Claude config folder in use', () => {
  const config = tempDir('legacies-config-');
  write(config, 'agents/my-agent.md', '---\nname: my-agent\n---\n');
  const [enter, down, up] = [['\r', 'return'], ['', 'down'], ['', 'up']];
  const keys = [up, up, enter, down, down, down, enter, enter, down, enter, ['e', 'e']];
  const home = tempDir();
  const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: config, KEYS: JSON.stringify(keys) };
  const res = spawnSync(process.execPath, [SETTINGS_DRIVER], { cwd: home, encoding: 'utf8', env, timeout: 10000 });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(JSON.parse(res.stdout).agents, { 'my-agent': 'inceleme' });
});

test("roleOf places agents by their names and lets the user's assignment win", () => {
  assert.equal(roleOf('legacies:code-reviewer'), 'inceleme');
  assert.equal(roleOf('Explore'), 'arama');
  assert.equal(roleOf('rust-build-resolver'), 'uygulama');
  assert.equal(roleOf('architect'), 'tasarim');
  assert.equal(roleOf('architect', { architect: 'uygulama' }), 'uygulama');
});
