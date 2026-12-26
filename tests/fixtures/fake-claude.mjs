// A stand-in for the `claude` CLI: plugin and marketplace state lives in a JSON file and every call is logged.
import fs from 'node:fs';

// Callers show the last lines of a failed call, and those of a Node stack trace do not name the error.
process.on('uncaughtException', (err) => {
  process.stderr.write(`fake claude crashed: ${err.message}`);
  process.exit(1);
});

const stateFile = process.env.FAKE_CLAUDE_STATE;
// Calls run in parallel (packflow lists plugins and marketplaces at once). A lock file keeps each
// read-modify-write of the shared state whole, so no call reads half a file or loses another's record.
const lockFile = `${stateFile}.lock`;
const giveUpAt = Date.now() + 10000;
let lock;
for (;;) {
  try {
    lock = fs.openSync(lockFile, 'wx');
    break;
  } catch (err) {
    // Windows answers EPERM, not EEXIST, while the previous holder's file is being deleted.
    if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(err.code) || Date.now() > giveUpAt) throw err;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
  }
}
process.on('exit', () => {
  fs.closeSync(lock);
  // Retries apply to a recursive removal only.
  fs.rmSync(lockFile, { force: true, recursive: true, maxRetries: 20, retryDelay: 10 });
});
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const args = process.argv.slice(2);
state.calls.push(args.join(' '));
const opt = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : args[i + 1];
};
const [a0, a1, a2, a3] = args;
let output = '';
// Like the real CLI, a local or project install is reached only from its own project's folder.
const inReach = (p) => p.scope === 'user' || !p.projectPath || p.projectPath === process.cwd();
// The real CLI keeps what is on for the whole team in the project's .claude/settings.json.
const shareEnabled = (id, on) => {
  const file = '.claude/settings.json';
  const settings = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  settings.enabledPlugins = { ...settings.enabledPlugins, [id]: on };
  fs.mkdirSync('.claude', { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
};
// The real CLI keeps on and off in the project's settings files. Only a settings.local.json the test made is kept up.
const localFile = '.claude/settings.local.json';
const setLocal = (id, value) => {
  if (!fs.existsSync(localFile)) return;
  const settings = JSON.parse(fs.readFileSync(localFile, 'utf8'));
  settings.enabledPlugins = { ...settings.enabledPlugins, [id]: value };
  fs.writeFileSync(localFile, JSON.stringify(settings));
};
const refuse = (message) => {
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  process.stderr.write(`fake claude: ${message}`);
  process.exit(1);
};

// FAKE_CLAUDE_FAIL makes every call whose argument line contains it fail, as a broken install would.
if (process.env.FAKE_CLAUDE_FAIL && args.join(' ').includes(process.env.FAKE_CLAUDE_FAIL)) {
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  process.stderr.write(`fake claude: failing ${args.join(' ')} on purpose`);
  process.exit(1);
}

if (a0 === '--version') output = '2.1.308 (Claude Code)';
// An interactive session started by `legacies open`: only the call itself is recorded.
else if (a0 === undefined || a0 === '--add-dir') output = '';
// `listOutput` in the state replaces what a list command prints, as a CLI whose output format changed would.
else if (a0 === 'plugin' && a1 === 'list') output = state.listOutput?.plugins ?? JSON.stringify(state.plugins);
else if (a0 === 'plugin' && a1 === 'marketplace' && a2 === 'list') output = state.listOutput?.marketplaces ?? JSON.stringify(state.marketplaces);
else if (a0 === 'plugin' && a1 === 'marketplace' && a2 === 'add') {
  let name = 'legacies';
  try {
    name = JSON.parse(fs.readFileSync(`${a3}/.claude-plugin/marketplace.json`, 'utf8')).name || name;
  } catch {
    // A folder without a readable marketplace.json keeps the default name.
  }
  state.marketplaces.push({ name, source: 'directory', path: a3, installLocation: a3 });
} else if (a0 === 'plugin' && a1 === 'marketplace' && a2 === 'update' && !state.marketplaces.some((m) => m.name === a3)) {
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  process.stderr.write(`fake claude: marketplace ${a3} not found`);
  process.exit(1);
} else if (a0 === 'plugin' && a1 === 'marketplace' && a2 === 'update') {
  // Re-reading a known marketplace changes nothing in the fake state.
} else if (a0 === 'plugin' && a1 === 'marketplace' && (a2 === 'remove' || a2 === 'rm')) {
  state.marketplaces = state.marketplaces.filter((m) => m.name !== a3);
  // Its plugins go too, but not the entries they left in the projects' settings files.
  state.plugins = state.plugins.filter((p) => !p.id.endsWith(`@${a3}`));
} else if (a0 === 'plugin' && a1 === 'install') {
  const scope = opt('--scope') || 'user';
  const local = scope !== 'user';
  const here = local ? state.plugins.filter((p) => p.id === a2 && p.projectPath === process.cwd()) : [];
  // Like the real CLI: a project install reaches the team's settings, but a local entry that says off still holds here.
  const enabled = scope !== 'project' || !here.some((p) => p.scope === 'local' && !p.enabled);
  const projectEnabled = scope === 'project' || here.some((p) => p.projectEnabled);
  for (const p of here) Object.assign(p, { enabled, projectEnabled });
  // A pack brings the core along at its own scope.
  if (scope === 'local') for (const id of a2.endsWith('@legacies') ? [a2, 'legacies@legacies'] : [a2]) setLocal(id, true);
  state.plugins.push({ id: a2, scope, enabled, projectEnabled, installPath: 'cache', ...(local ? { projectPath: process.cwd() } : {}) });
  if (scope === 'project') shareEnabled(a2, true);
} else if (a0 === 'plugin' && (a1 === 'uninstall' || a1 === 'remove')) {
  const scope = opt('--scope') || 'user';
  const gone = state.plugins.filter((p) => p.id === a2 && p.scope === scope && inReach(p));
  if (!gone.length) refuse(`${a2} is not installed in ${scope} scope`);
  state.plugins = state.plugins.filter((p) => !gone.includes(p));
  // Left out by JSON.stringify, as the real CLI drops the entry.
  if (scope === 'project') shareEnabled(a2, undefined);
  if (scope === 'local') setLocal(a2, undefined);
} else if (a0 === 'plugin' && (a1 === 'enable' || a1 === 'disable')) {
  // Like the real CLI: enabled is what holds in this folder, projectEnabled what the shared project settings
  // say. Without --scope it finds the scope itself, but only among the installs this folder reaches. A plugin
  // that already is as asked is an error.
  const wanted = a1 === 'enable';
  const scopeOf = (p) => opt('--scope') || p.scope || 'user';
  const stateOf = (p) => Boolean(scopeOf(p) === 'project' && opt('--scope') ? p.projectEnabled : p.enabled);
  const here = state.plugins.filter((p) => p.id === a2 && p.projectPath === process.cwd());
  if (opt('--scope') === 'project' && here.length && !here.some((p) => p.scope === 'project')) refuse(`Plugin "${a2}" is installed at local scope, not project. Use --scope local or omit --scope to auto-detect.`);
  const hits = state.plugins.filter((p) => p.id === a2 && (opt('--scope') || inReach(p)) && stateOf(p) !== wanted);
  if (!hits.length) refuse(`Plugin "${a2}" is already ${a1}d`);
  for (const p of hits) {
    p.enabled = wanted;
    if (scopeOf(p) !== 'project') continue;
    p.projectEnabled = wanted;
    shareEnabled(a2, wanted);
  }
} else {
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  process.stderr.write(`fake claude: unknown command ${args.join(' ')}`);
  process.exit(1);
}

fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
process.stdout.write(output);
