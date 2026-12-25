---
name: instructions
description: Review or create the project's own CLAUDE.md and AGENTS.md. Lists every item of the existing files with a verdict; without files, proposes rules and commands found in the project to choose from. Writes only after the user approves the draft and never commits.
disable-model-invocation: true
argument-hint: "[what to look at or change]"
---

# Instructions: the project's own CLAUDE.md and AGENTS.md

Request (empty means the whole review): $ARGUMENTS

These files go into git and steer everyone's sessions, so the user decides what they say. Change nothing until step 4 is approved.

## 1. Scan without changing anything

- **The project's files:** CLAUDE.md, .claude/CLAUDE.md, CLAUDE.local.md and AGENTS.md, also in subfolders, the files they import with `@path`, and `.claude/rules/`. The `legacies-*.md` rules there and `.legacies/PROJECT.md` belong to legacies.
- **Above the project, only to report conflicts:** the user's own files (`~/.claude/CLAUDE.md`, `~/.claude/rules/`, `~/.codex/AGENTS.md`) and the organization's managed CLAUDE.md (`/Library/Application Support/ClaudeCode/` on macOS, `/etc/claude-code/` on Linux, `C:\Program Files\ClaudeCode\` on Windows). Never edit these.
- **Who reads what:** Claude Code reads AGENTS.md by itself only when neither that folder nor one above it has a CLAUDE.md, .claude/CLAUDE.md or CLAUDE.local.md; otherwise one of those needs the line `@AGENTS.md` (`@../AGENTS.md` from `.claude/`, always with forward slashes). Codex and OpenCode read AGENTS.md. Codex does not read CLAUDE.md or `.claude/rules/`.

With files, go to step 2; without, to step 3.

## 2. Review what is there

List every item with its place (`file:line`), a verdict and the reason. First check that each command, path and tool it names still exists.

| Verdict | When |
|---|---|
| keep | It holds, and reading the code would not tell: a command, a convention, a pitfall, "ask before X" |
| shorten | Right but wordy, or a repeat of the code, the linter's config or another of these files |
| move | A procedure of several steps → a skill. A rule for one part of the code → a `.claude/rules/` file with `paths`, or, with Codex or OpenCode on the team, that folder's AGENTS.md and a CLAUDE.md that imports it. One person's preference → CLAUDE.local.md |
| outdated | What it names is gone or works differently now |
| contradicts | Another item says the opposite: quote both |

The user decides every contradiction; don't pick a side. If one side is a user-level or managed file, only the project's side can change here. A conflict with a `legacies-*.md` rule needs no fix, because the user's and the project's own rules win.

Then ask which verdicts to apply.

## 3. Propose when there are no files

Use only what the project shows or the user tells you, and note where each item comes from: test, build and lint commands (manifest, wrappers, CI config), rules and pitfalls the code does not show (README, CONTRIBUTING, `.legacies/PROJECT.md`, `legacies search`), commit and PR habits (`git log`, the PR template).

Let the user tick what goes in: commands, rules and pitfalls, what to ask before doing, how much testing to run, commit and PR rules. Use AskUserQuestion where the host has it (at most 4 questions with 2 to 4 options each, multiSelect), otherwise a numbered list in chat. Leave out generic advice such as "write clean code". Say which items come from `.legacies/`: writing them here shares them with the team.

## 4. Draft, get approval, write

1. **Pick the files** by the tools the team uses; ask if the project doesn't show it. An existing team file keeps its structure unless the user picks a new one.

   | Team uses | Files |
   |---|---|
   | Only Claude Code | CLAUDE.md |
   | Only Codex or OpenCode | AGENTS.md |
   | Both | AGENTS.md with the shared content, and a short CLAUDE.md with the line `@AGENTS.md` and what only Claude Code needs |

2. **Write it short:** under 200 lines a file, in plain sentences, with the reason where it helps and no capitals for emphasis. An existing file keeps its language; a new one takes the language of the project's docs.
3. **Show the full draft,** or the diff of an existing file, and say that these files go into git and affect the whole team. End your turn and wait for a clear yes; ticking proposals is not approval of the draft.
4. **Write** what was approved into the files as they are now, uncommitted edits included; never restore one from git. Write the new place of a moved item before you remove the old one.
5. **Check** with `legacies doctor`, which reports a file over 200 lines and an AGENTS.md that Claude Code does not read. If `.legacies/PROJECT.md` now repeats the files, suggest `/legacies:memory-update` (`$legacies:memory-update` in Codex).

Never commit; that is up to the user.
