---
name: verification-loop
description: Six-phase check of the current work (build, type check, lint, tests with coverage, a secret and debug-output scan, diff review) ending in a PASS/FAIL report. Use after finishing a feature or refactor, before a PR, or when the user says "verify" or "run all checks". Not a code review.
---
<!-- Adapted from ECC (MIT, Copyright (c) 2026 Affaan Mustafa): skills/verification-loop/SKILL.md -->

# Verification Loop

A full verification pass over the work done in a Claude Code session.

## When to Use

Invoke this skill:
- After completing a feature or significant code change
- Before creating a PR
- When you want to ensure quality gates pass
- After refactoring

## Before You Start

- **Use the project's real commands.** Take them from the project's own `CLAUDE.md` or `AGENTS.md`, then from the commands section (Komutlar) of `.legacies/PROJECT.md`, which may only point to those files. Otherwise read the build files and checked-in wrappers (`package.json` scripts, `./gradlew`, `./mvnw`, `Makefile`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `*.csproj`) and the CI config, which shows what gates a merge. Never assume `npm`; in JavaScript projects the lockfile names the package manager.
- **Never truncate output.** Do not pipe a phase through `head`, `tail` or `sed -n`: a cut-off log can hide the one line that failed. Each phase below tees its full output to a log file outside the repo. When the output is long, or the tool result is truncated, read the full log file (the Read tool; in Git Bash, `cygpath -w <path>` prints the Windows path) and search it for the failures instead of guessing.
- **Don't repeat a run that passed.** When the full suite, the build or another phase already passed in this session and nothing changed since, report that run instead of starting it again.
- **One Bash call per phase.** Shell variables do not survive between Bash tool calls, so every snippet sets its variables again. If your environment gives you a session scratchpad directory, use it as `LOG_DIR` instead of the temp dir.

## Verification Phases

### Phases 1 to 4: build, types, lint, tests

Run each phase in its own call, with the project's command in place of `<command>` and the phase's name in the log file:

```bash
set -o pipefail  # report the command's exit status, not tee's
LOG_DIR="${TMPDIR:-/tmp}/verification-loop"; mkdir -p "$LOG_DIR"
<command> 2>&1 | tee "$LOG_DIR/build.log"
```

| Phase | What runs | For example |
|---|---|---|
| 1. Build | the build a release or CI uses | `npm run build`, `./gradlew assemble`, `cargo build`, `go build ./...`, `dotnet build` |
| 2. Types | the type checker, when the build doesn't already check types | `npx --no-install tsc --noEmit`, `pyright`, `mypy .` |
| 3. Lint | the configured linter | `npm run lint`, `ruff check .`, `cargo clippy`, `golangci-lint run` |
| 4. Tests | the full suite, with coverage when the project measures it | `npm test`, `pytest --cov`, `go test -cover ./...`, `dotnet test` |

- **Build:** if it fails, stop and fix it before continuing. For a stubborn build or type error, the project's build resolver subagent can make the minimal fix when the active host and a language pack provide one (`legacies-typescript:build-error-resolver`, `legacies-go:go-build-resolver` and the like).
- **Types:** report all errors. Fix critical ones before continuing.
- **Tests:** report total, passed, failed and coverage, and hold the project's own threshold (its test config or CI) when it has one. The summary is at the end of a long log, but the failures can be anywhere: search the whole log for them. When the repository's instructions leave the full suite to CI, run the tests around the change, and report which ran and that the full suite is left to CI.
- A phase the project has no tool for is `n/a` in the report, not a PASS.

### The base for phases 5 and 6

Find the commit this work started from: where the branch left the default branch or, on the default branch, the last pushed commit.

```bash
BASE=HEAD; FROM="no default branch found: only uncommitted work is compared"
for ref in origin/HEAD origin/main origin/master main master; do
  if git rev-parse --verify --quiet "$ref" >/dev/null; then BASE=$(git merge-base HEAD "$ref"); FROM=$ref; break; fi
done
echo "base: $(git rev-parse --short "${BASE:-HEAD}") ($FROM)"
```

Put the hash it prints in place of `<base>` below. In a repository without commits, every file is new: read them all.

### Phase 5: Secrets and debug output

```bash
# Known key formats and addresses with a password, in every tracked or new text file; ignored paths such as node_modules are skipped
git grep -nI --untracked -E '(AKIA|ASIA)[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22}|sk-[A-Za-z0-9_-]{20}|(sk|rk)_live_[0-9A-Za-z]{20}|xox[abprs]-[A-Za-z0-9-]{10}|AIza[0-9A-Za-z_-]{35}|BEGIN [A-Z ]*PRIVATE KEY|://[^:/@[:space:]]*:[^@/[:space:]]+@'
# Quoted values given to a name that sounds like a secret, also with a type (apiKey: string = "...") or an arrow
git grep -nIiE --untracked '(api_?key|secret|token|passwo?r?d)[a-z_]*["'\'']?[[:space:]]*(:[[:space:]]*[a-z]+[[:space:]]*)?(=>|[:=]+)[[:space:]]*["'\''][^"'\'' ]{8,}["'\'']'
# Unquoted values in settings files
git grep -nIiE --untracked '(api_?key|secret|token|passwo?r?d)[a-z0-9_.-]*[[:space:]]*[:=][[:space:]]*[^][:space:]"'\''$<{[#][^[:space:]]{7,}' -- '*.yml' '*.yaml' '*.properties' '*.ini' '*.toml' '*.conf' '*.env' '*.env.*'
```

```bash
# Debug output left in the lines this work added, committed or not
git diff <base> | grep -nE '^\+.*(console\.(log|debug)|debugger|breakpoint\(\)|set_trace|var_dump\(|binding\.pry|dbg!\(|System\.out\.print)'
```

Look at every hit: a literal key is a FAIL, while a read from the environment, a placeholder or a test's fake value is fine. A command-line tool prints on purpose. New files that git doesn't track yet are not in `git diff`: read them. `grep` and `git grep` exit with status 1 when nothing matches. That is the good outcome, not proof: these patterns find common forms, so watch for secrets while reading the diff too.

### Phase 6: Diff Review

```bash
git log --oneline <base>..HEAD
git diff --stat <base>  # committed or not
git status --short      # also lists new files, which git diff does not
```

Read the diff of each changed file (`git diff <base> -- <file>`) for:
- Unintended changes
- Missing error handling
- Potential edge cases

For a deeper review, hand the diff to an available reviewer subagent. Claude Code installations may provide `legacies:code-reviewer` and `legacies-security:security-reviewer`; Codex currently receives the review skills, so use its available reviewer agents with the same lanes.

## Output Format

After running all phases, produce a verification report. Write it in the user's language.

```
VERIFICATION REPORT
==================

Build:     [PASS/FAIL/n/a]
Types:     [PASS/FAIL/n/a] (X errors)
Lint:      [PASS/FAIL/n/a] (X warnings)
Tests:     [PASS/FAIL] (X/Y passed, Z% coverage)
Security:  [PASS/FAIL] (X issues)
Diff:      [X files changed]

Overall:   [READY/NOT READY] for PR

Issues to Fix:
1. ...
2. ...
```

## During Long Sessions

Between full runs the cheap phases are enough: type check, lint and the affected tests, after each finished function or component and before moving to the next task. Run all six once, when the work is done and before a PR (`/legacies:verification-loop` in Claude Code, `$legacies:verification-loop` in Codex). A hard-to-reproduce bug or a risky change such as a migration may need the full suite earlier; run it when the risk asks for it.

## Integration with Hooks

This skill complements edit-time hooks (formatters, linters) but provides deeper verification. Hooks catch issues immediately; this skill provides a comprehensive review.

When the session ends or reaches a milestone, put the report's one-line result in the handoff card (`/legacies:handoff` in Claude Code, `$legacies:handoff` in Codex) so the next session knows what was verified.
