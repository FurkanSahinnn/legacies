// The instruction files a project keeps for itself (CLAUDE.md, AGENTS.md). legacies only reads them, for
// the doctor; writing them is up to the user, with the `instructions` skill.
import path from 'node:path';
import { exists, pathKey, readText, toPosix } from './util.mjs';

const CLAUDE_FILES = ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'];
const AGENTS_FILE = 'AGENTS.md';
// Claude Code's own advice for one file.
const MAX_LINES = 200;

const lineCount = (text) => text.trimEnd().split('\n').length;

// The paths a file imports with `@path`. Claude Code skips code blocks and code spans. A full stop or
// comma after the path is dropped: missing a warning is better than a wrong one.
function importsOf(text) {
  const prose = text.replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?(?:^[ \t]*\1|(?![\s\S]))/gm, '').replace(/(`+)[^\n]*?\1/g, '');
  return [...prose.matchAll(/(?:^|\s)@(\S+)/g)].map((m) => m[1].replace(/[.,;:)]+$/, ''));
}

// Whether a file is the target through a link, or brings it in with an import, its own or that of a file
// it imports. An import is read from the folder of the file that holds it.
function leadsTo(file, target, seen = new Set()) {
  const key = pathKey(file);
  if (key === target) return true;
  if (seen.has(key)) return false;
  seen.add(key);
  return importsOf(readText(file, '')).some((name) => leadsTo(path.resolve(path.dirname(file), name), target, seen));
}

// Two names linked to one file are one long file.
function longFileLines(root, names) {
  const seen = new Set();
  const lines = [];
  for (const name of names) {
    const file = path.join(root, name);
    const count = lineCount(readText(file, ''));
    if (count <= MAX_LINES || seen.has(pathKey(file))) continue;
    seen.add(pathKey(file));
    lines.push(`⚠ ${name} ${count} satır; önerilen en fazla ${MAX_LINES}. Sadeleştirmek için /legacies:instructions (Codex'te $legacies:instructions); eskimiş ve çelişen kuralları Claude Code'da /doctor prompt-audit de bulur.`);
  }
  return lines;
}

// Claude Code reads AGENTS.md by itself only where there is no CLAUDE.md, and nothing else says that it
// was left out.
function unreadAgentsLine(root, names) {
  const agents = path.join(root, AGENTS_FILE);
  const target = pathKey(agents);
  if (!names.length || !exists(agents) || names.some((name) => leadsTo(path.join(root, name), target))) return [];
  const [name] = names;
  const line = `@${toPosix(path.relative(path.dirname(path.join(root, name)), agents))}`;
  return [`⚠ Claude Code ${AGENTS_FILE} dosyasını okumuyor: yanında ${name} var ve onu içe aktarmıyor. ${name} dosyasına \`${line}\` satırını ekle ya da /legacies:instructions çalıştır.`];
}

// What is worth telling about these files; empty when there is nothing.
export function instructionLines(root) {
  const claude = CLAUDE_FILES.filter((name) => exists(path.join(root, name)));
  return [...longFileLines(root, [...claude, AGENTS_FILE]), ...unreadAgentsLine(root, claude)];
}
