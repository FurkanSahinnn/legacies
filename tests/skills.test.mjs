import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog', 'registry.json'), 'utf8'));

function coreFiles() {
  const skills = fs.readdirSync(path.join(ROOT, 'skills')).map((name) => path.join('skills', name, 'SKILL.md'));
  const agents = fs.readdirSync(path.join(ROOT, 'agents')).map((name) => path.join('agents', name));
  const rules = fs.readdirSync(path.join(ROOT, 'rules'), { recursive: true }).filter((f) => f.endsWith('.md')).map((f) => path.join('rules', f));
  return [...skills, ...agents, ...rules].filter((rel) => fs.existsSync(path.join(ROOT, rel)));
}

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('core skills and agents keep their own files out of the project\'s tracked paths', () => {
  // Where upstream workflows write their reports, specs and task lists; legacies keeps these under .legacies/.
  const upstreamOutputs = ['docs/releases/', '.github/tdd/', '.claude/tdd/', 'tasks/plan.md', 'tasks/todo.md', 'SPEC.md', 'CONSTRAINTS.md', 'docs/superpowers/'];

  const hits = coreFiles().flatMap((rel) => upstreamOutputs.filter((p) => read(rel).includes(p)).map((p) => `${rel}: ${p}`));

  assert.deepEqual(hits, []);
});

test('every attribution in the core names a registered source with its license and copyright', () => {
  const sources = Object.values(registry.sources).filter((s) => !s.verbatim);
  const lines = coreFiles().flatMap((rel) => read(rel).split('\n').filter((l) => l.startsWith('<!-- Adapted from')).map((line) => ({ rel, line })));

  const wrong = lines
    .filter(({ line }) => {
      const m = line.match(/^<!-- Adapted from (\S+) \((\S+), (Copyright \(c\) [^)]+)\): .+ -->\s*$/);
      return !m || !sources.some((s) => s.name === m[1] && s.license === m[2] && s.copyright === m[3]);
    })
    .map(({ rel, line }) => `${rel}: ${line}`);

  assert.ok(lines.length > 0);
  assert.deepEqual(wrong, []);
});

function agentFiles() {
  const packAgents = fs.readdirSync(path.join(ROOT, 'packs'))
    .map((id) => path.join('packs', id, 'agents'))
    .filter((dir) => fs.existsSync(path.join(ROOT, dir)))
    .flatMap((dir) => fs.readdirSync(path.join(ROOT, dir)).map((name) => path.join(dir, name)));
  assert.ok(packAgents.length > 0);
  return [...fs.readdirSync(path.join(ROOT, 'agents')).map((name) => path.join('agents', name)), ...packAgents];
}

test('agent descriptions say when to use the agent without pushing it on every change', () => {
  // Descriptions sit in the context of every session, and the multi-agent rules say to do small changes without an agent.
  assert.deepEqual(agentFiles().filter((rel) => /^description:.*(MUST BE USED|PROACTIVELY)/m.test(read(rel))), []);
});

test('a reviewer that filters by confidence leaves the filter to a caller that asks for every finding', () => {
  // review-pr filters once, after it has collected the reports; an agent that filters first hides findings from it.
  const filters = agentFiles().filter((rel) => /80% (?:sure|confidence|confident)/.test(read(rel)));

  assert.ok(filters.length > 0);
  assert.deepEqual(filters.filter((rel) => !/caller asks for every finding with its confidence/.test(read(rel))), []);
});

test('a skill that sends the reader to the file of another skill names one that is there', () => {
  // spec and plan open only when the user types them, so kickoff reads their files instead of invoking them.
  const links = coreFiles()
    .filter((rel) => rel.startsWith('skills'))
    .flatMap((rel) => [...read(rel).matchAll(/`(\.\.\/[\w-]+\/SKILL\.md)`/g)].map((m) => ({ rel, target: path.join(path.dirname(rel), m[1]) })));

  assert.ok(links.some(({ rel }) => rel.includes('kickoff')));
  assert.deepEqual(links.filter(({ target }) => !fs.existsSync(path.join(ROOT, target))), []);
});
