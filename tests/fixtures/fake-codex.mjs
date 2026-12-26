// A stand-in for the `codex` CLI: its version, and `plugin add <name>@legacies` as Codex 0.180 does it
// (copies the plugin from the marketplace folder into the cache, drops the older version and turns the
// plugin on). FAKE_CODEX_LOG gets every `plugin` call; FAKE_CODEX_FAIL names a plugin whose add fails.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args[0] !== 'plugin') {
  process.stdout.write('codex-cli 0.159.0\n');
} else {
  fs.appendFileSync(process.env.FAKE_CODEX_LOG, `${args.join(' ')}\n`);
  const name = args[2].split('@')[0];
  if (name === process.env.FAKE_CODEX_FAIL) {
    process.stderr.write(`Error: could not add ${name}\n`);
    process.exit(1);
  }
  const file = path.join(process.env.CODEX_HOME, 'config.toml');
  const config = fs.readFileSync(file, 'utf8');
  const folder = /^source = '(.*)'$/m.exec(config)[1];
  const from = name === 'legacies' ? folder : path.join(folder, 'packs', name.slice('legacies-'.length));
  const { version } = JSON.parse(fs.readFileSync(path.join(from, '.codex-plugin', 'plugin.json'), 'utf8'));
  const cache = path.join(process.env.CODEX_HOME, 'plugins', 'cache', 'legacies', name);
  fs.rmSync(cache, { recursive: true, force: true });
  for (const rel of ['.codex-plugin', 'skills']) fs.cpSync(path.join(from, rel), path.join(cache, version, rel), { recursive: true });
  const header = `[plugins."${name}@legacies"]\nenabled = `;
  fs.writeFileSync(file, config.includes(header) ? config.replace(`${header}false`, `${header}true`) : `${config}\n${header}true\n`);
}
