# legacies

**English** · [Türkçe](README.tr.md)

legacies is a memory and workflow plugin for Claude Code, Codex CLI and OpenCode. The memory is per project and stays on this computer. It solves three problems:

- Repeating the "inspect the project first" step in every new session.
- Losing information after compaction in long sessions.
- A session closing without leaving a "where we left off" note behind.

Alongside the memory come **per-project technology packs**. Setup detects the project's languages, frameworks and data layer from its files and suggests the matching packs pre-selected. The other packs in the catalog, suitable official plugins and the skills you add yourself sit in the same list; all of them can be turned on and off later (see [Technology packs](#technology-packs)).

Projects that belong together (for example web and mobile) are gathered in a **workspace**: `legacies open <name>` opens all of them in one session with their shared memory (see [Multiple projects](#multiple-projects)).

<p align="center">
  <img src="docs/images/calisma-alani-sema.png" width="760" alt="Two projects and a shared memory, joined in one Claude Code session by legacies open">
</p>

It calls no model, makes no network connection while in use (only setup downloads uv and graphify), and has no npm dependencies. It runs on Windows, macOS and Linux. MIT licensed.

> **Language:** the CLI, the setup program and the context legacies adds to a session are in Turkish. Commands, file names and settings are as shown here; where a command takes a Turkish word (for example `dengeli`), this README gives its meaning.

**How to use it:** for a step-by-step walkthrough from setup to daily use and troubleshooting, see the [User guide](docs/KULLANIM.md) (in Turkish). This README is the reference document.

## Requirements

| | Required? | What for | Installation |
|---|---|---|---|
| **Node.js 18+** | Required | Hooks, the CLI and the setup program | macOS: `brew install node` · Linux: [nvm](https://github.com/nvm-sh/nvm) · Windows: `winget install OpenJS.NodeJS.LTS` |
| **git** | Required | Staleness detection, `.git/info/exclude` | macOS: `xcode-select --install` · Linux: `sudo apt install git` · Windows: `winget install Git.Git` |
| **Claude Code** | If you use Claude | The main plugin, technology packs and Claude hooks. Tested with 2.1.308 and later | macOS/Linux: `curl -fsSL https://claude.ai/install.sh \| bash` · Windows: `irm https://claude.ai/install.ps1 \| iex` |
| **OpenCode 2** | If you use OpenCode | The V2 server plugin adapter and the 16 core skills. Tested with 2.2.5 and later | [opencode.ai/docs](https://opencode.ai/docs/) |
| **uv** | Installed by setup | Installs graphify (the code map) and, if needed, its Python | Nothing to do by hand; if it is missing, setup installs the pinned version (0.11.28) with the official installer |
| **graphify** | Installed by setup | The code map engine | Nothing to do by hand; the pinned version (0.9.93) is installed once per computer into legacies' data folder (~140 MB). A graphify you installed yourself is left alone |
| **Codex CLI** | Optional | The Codex adapter | If Codex is installed, setup offers the adapter |

At least one of Claude Code and OpenCode is needed; both can be used together. The setup program checks the requirements: if something is missing it stops without changing anything and shows the install command for your platform. After setup, `legacies doctor` also shows the project adapters.

## Setup program

Get the plugin into a permanent folder with `git clone`, then prepare the computer from that folder (the marketplace entry and the `legacies` command; nothing is installed into any project):

```sh
# macOS / Linux
git clone https://github.com/FurkanSahinnn/legacies.git ~/legacies
cd ~/legacies && sh install.sh

# Windows (PowerShell)
git clone https://github.com/FurkanSahinnn/legacies.git $HOME\legacies
cd $HOME\legacies; .\install.cmd
```

Then run `legacies setup` in each project's folder: the core is installed into that project, the project is scanned and the pack selection screen opens.

`sh install.sh` works even if the executable bit was lost when the folder was copied. The setup program fixes the permissions itself; after that `./install.sh` and `./uninstall.sh` work too.

The setup program runs in an animated, interactive terminal interface, in this order:

1. **System check:** Node, git, Claude Code, OpenCode and the optional Codex. It also shows the state of graphify and uv.
2. **Analysis of the existing setup:**
   - It looks at which hooks the enabled plugins use. If there is a second memory system that adds context at session start (for example ECC), it shows the conflict and the suggested command.
   - It checks for skills with the same name, your own hooks in `settings.json`, and broken JSON.
3. **Options:**
   - **Scope:** only this project, only for you, on this computer; [there is no global install](#scope-per-project). When run in the plugin folder the default is "install into no project": only the preparation is done.
   - **Extra components:** rules, the `legacies` command in every terminal, this project's Codex and OpenCode adapters, the [multi-agent setup](#multi-agent-setup) (if turned on, the balance is asked). Enter toggles an item; when you are done, press Enter on the **[ Onaylıyorum ]** ("I confirm") line at the bottom. Nothing changes right away: the plan is shown first and you are asked to confirm. The code map engine graphify is not an option; it comes with every install (skip it with `--no-graphify`).
   - **Old global install:** if a global install from an earlier version is found, removing it is suggested.
4. **Plan:** the full list of what will be done and what **will not be touched**. Nothing changes until you confirm.
5. **Install:** each step runs with its own indicator. On an error the install stops; when you run it again, completed steps are not repeated.
6. **Pack selection:** in a per-project install the project is scanned and the [selection screen](#technology-packs) opens.
7. **Verification and summary:** shows the next steps in a box. If the folder of the `legacies` command is not on PATH, it prints the command for your shell (zsh, bash, fish, PowerShell) as a single line below the box, so you can copy and paste it.

Claude Code's settings are changed **only through the official `claude plugin ...` commands**; the setup program never edits `settings.json` itself. Do not delete or move the plugin folder after setup, because the plugin is loaded from there. To update, run `legacies update` (see [Updating](#updating)).

Non-interactive use:

```sh
./install.sh --dry-run                     # analysis and plan only; nothing changes
./install.sh --yes                         # in the plugin folder: preparation only
legacies setup --yes --scope local --packs # in a project: the core + the detected packs
legacies setup --yes --scope local --multiagent  # multi-agent setup on
./install.sh --help
```

If the plugin is already installed, `legacies setup` opens the same program; it is also how you add or remove components. Running it again is safe: completed steps are skipped, rules are rewritten with the current version, the memory is not touched. On the pack screen, packs detected in the project but turned off come pre-selected as suggestions; if you turned a pack off on purpose, clear its mark.

## Updating

```sh
legacies update             # shows the plan, asks for confirmation
legacies update --dry-run   # plan only; nothing changes
legacies update --yes       # without asking
```

`legacies update` does the two manual steps in one command: it updates the plugin folder, then refreshes what was copied into the projects with the new version. It works from any folder. If the copy is already current and nothing in the projects differs, it says so and asks nothing.

**Coming from a version older than 0.6.4:** those versions do not have the `update` command yet, so the first time the new version has to be pulled by hand. After that, `legacies update` alone is enough.

```sh
cd <the folder legacies was cloned into>
git pull
legacies update --yes
```

- **Which copy:** the folder Claude Code loads legacies from, that is, the folder the marketplace is registered from, is updated. If the command runs from another copy (for example a second clone for development), it says so and leaves that copy alone. `legacies doctor` also shows which folder Claude Code loads and how many commits that folder is behind this copy. Without Claude Code (OpenCode or Codex only), the copy the command runs from is updated. If Claude Code loads legacies from a git address, it manages that copy itself, and `legacies update` leaves it alone; see [Installed from a git address](#installed-from-a-git-address).
- **Pulling:** only a fast-forward is done (`git pull --ff-only`). If there are uncommitted changes, a detached HEAD, a branch without an upstream or a diverged history, the reason is shown and nothing changes. legacies does not stash, reset or force anything.
- **Refreshing:** the pulled code runs in a separate process and renews only what is already there: the rules copied into the projects (`.claude/rules/legacies-*.md`, pack rules included), the project's Codex hooks and OpenCode adapter, the `legacies` command, and legacies' own graphify (if the pinned version changed).
- **Codex:** Codex loads skills from a copy of its own, which a pull does not change. The core and the packs that are on in Codex are copied again with `codex plugin add` when their files differ. A plugin that is off in Codex is left alone, because adding it would turn it on. If Codex got legacies from another folder or a git address, the summary names the commands that renew it.
- **What is not touched:** a component a project does not have is not added. The memory (`.legacies/`), whether plugins and packs are on or off, and files tracked in git are not touched. Hooks that run another copy and tracked rules are listed in the summary under "Elle bakılacaklar" ("to check by hand"), together with what to do.
- **Errors:** a project whose folder was deleted is skipped with a note. If one project fails, the others are still refreshed; the summary says which one failed.
- **Refresh only:** `--no-pull` only refreshes, without pulling (for example if you ran `git pull` by hand).

When it finishes, run `/reload-plugins` in open sessions; new sessions load it on their own.

### Installed from a git address

If the marketplace was added with a GitHub address instead of a cloned folder, Claude Code keeps its own copy. Run the first command once, and the other two in the folder of each project that uses legacies:

```sh
claude plugin marketplace update legacies                      # refreshes the listing only
claude plugin update legacies@legacies --scope local           # updates the plugin
legacies setup                                                 # refreshes the project's rules and adapters
```

Packs are updated the same way: `claude plugin update legacies-<pack>@legacies --scope local`. Then run `/reload-plugins`. Automatic updates are off by default for such a marketplace; they can be turned on in `/plugin` → Marketplaces.

## Uninstalling

```sh
legacies uninstall        # or in the plugin folder: sh uninstall.sh  /  .\uninstall.cmd
```

The uninstall program first finds and lists every part of legacies on the computer:
- the plugin (in every project),
- the marketplace entry,
- project rules,
- the `legacies` command,
- Codex hooks in projects,
- OpenCode adapters in projects,
- global rules and the Codex adapter left over from older versions,
- the data folder (including legacies' copy of graphify; a graphify you installed yourself stays),
- multi-agent settings.

Once you confirm, it removes them all. Its defaults are on the safe side:

- **Project memories (`.legacies/`) are not deleted.** The memories are your data; you pick the ones you want to delete one by one, or use `--delete-memories`. When one is deleted, the lines legacies added to `.git/info/exclude` are removed too.
- **The source folder is not deleted.** You can delete it by hand if you want.
- **ECC can be turned back on.** If setup turned ECC off, uninstall offers to turn it on again.
- **The confirmation question defaults to "no".** For non-interactive use: `--yes`.

## What it does

| When | What happens |
|---|---|
| At session start | The project card, current state, last handoff card, note index and freshness information are added to the context within a budget (≤8,000 characters). If the budget is tight, the note index is fitted in full first and the end of the project card is cut. |
| On every message | Code locations and notes related to the message are added, as many as fit the budget (2,500 characters by default). Code locations come first. Stale notes are marked as needing verification. Only the locations and notes actually shown are written to the session record. If a bug in the code's behavior is being fixed, a reminder asks for a test that shows the bug first; for a request to simplify or refactor, one asks to keep the behavior and to name every input that now answers differently. |
| When a file is edited | The changed file is written to the session record. |
| When a subagent starts | A short summary of the memory is added to the subagent (≤4,000 characters): the note index (title, summary, file) and the project card. It is not added to Claude Code's own helper agents (`claude-code-guide`, `statusline-setup`). The guards and the edit record also run on subagents' tool calls. |
| Before compaction | A checkpoint is saved: the user's latest requests (verbatim), the to-dos, changed files, commits and git status. |
| After compaction | The memory and the checkpoint are added to the context again (≤9,000 characters). Claude's compaction summary is also written to disk. |
| At the end of a turn | If ≥3 files changed (or 45 minutes passed) and there is no current handoff card, the model is stopped **once** and asked to write the card. Then a 30-minute cooldown starts. |
| At session end | If no card was written, a mechanical card is left. Old cards are not deleted; they are moved to the archive as they are. |

In projects without a `.legacies/` folder the hooks do nothing. The one exception: in git repositories a one-line setup hint is shown, at most once a week.

## Technology packs

Each pack is a separate plugin (`legacies-<pack>@legacies`) and depends on the core. Because Claude Code cannot turn off a plugin's skills one by one, the unit of selection is the pack: language, framework, data layer, cloud, testing, architecture, process and industry. The catalog holds 75 packs, 223 official plugin suggestions and whatever you add yourself; the pack list is in `catalog/registry.json`. The packs' content comes from two sources:
- 59 packs are built from content selected from ECC and cleaned up.
- 16 packs and 7 extra skills were written for legacies on topics ECC does not cover (`catalog/original/`): design patterns, DDD, CQRS/event sourcing, microservices, Svelte, Astro, React Router 8 (Remix), Electron, Tauri, Flask, SQLAlchemy, Symfony, SQLite, Elixir/Phoenix, Scala, Haskell, R, shell, Godot, Cypress, Go and Rust web services, EF Core. These skills were verified against the official documentation for the versions current in October 2026; the Go, Rust and Cypress examples were compiled and tried.

```sh
legacies packs                      # detection + selection screen (in the project's folder)
legacies packs suggest              # only the detection results and their evidence
legacies packs list                 # the whole catalog; enabled ones are [x]
legacies packs on go vercel         # turn on a pack or an official plugin
legacies packs off go               # turn off: stays installed, turning it back on is instant
legacies packs remove go            # delete: uninstalls it and removes its rules; asks "Are you sure?" first
legacies catalog add <folder|git-url>   # your own skills (one skill, a folder of skills, or a plugin)
```

- **Detection:** these files are read: `package.json`, `requirements*.txt`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `pom.xml`/Gradle, `*.csproj`, `composer.json`, `Gemfile`, `pubspec.yaml` and docker-compose files. Marker files (`next.config.*`, `angular.json`…) are also found in monorepo subfolders. Every suggestion comes with its evidence (`package.json: next`). Weak matches that rest on only a few file extensions are suggested unselected. Nothing is guessed from names: a MySQL project is not offered the Supabase pack.
- **Selection screen:** detected packs come at the top, selected, except ones you turned off in this project. Other packs, your own additions and official plugins sit below in groups. The `a` key selects or clears the whole group the cursor is in.
- **Official plugins:** only the ones that bring no surprises are pre-selected. Those that bring hooks or an MCP server, and those whose content could not be verified locally, come unselected with a note. Language server plugins are selected if their server is on PATH.
- **Scope:** packs are turned on only for you, only in this project (`.claude/settings.local.json`). legacies never writes to the project's shared `.claude/settings.json`.
- **Rules:** because plugins cannot carry rules, the packs' rules are copied into the project's `.claude/rules/` folder under `legacies-*.md` names. These files are hidden from git. When a pack is turned off, its rules are deleted too. A rule file that the project commits is neither changed nor deleted.
- **Your own skills:** `legacies catalog add` puts them in the personal catalog on this computer (`~/.claude/legacies-catalog`, marketplace name `legacies-personal`). Git sources are pinned to the commit they were added at. After that they are turned on per project, like packs. `legacies uninstall` does not touch the personal catalog.
- **Inside Claude Code:** `/legacies:packs` shows the suggestions, asks you for the selection and applies it. The `/plugin` screen lists the packs too. To load the change into an open session, run `/reload-plugins`.

## Multiple projects

There are three levels for looking at another repository from one terminal, or for carrying one project over to another (for example from a web client to a mobile app).

**1. Adding a project to the session (`/add-dir`):**
- **Summary of the added project:** when you run `/add-dir <folder>` in Claude Code, that project's card, current state and note index are added briefly to the next turn.
- **Related notes:** in later messages that project's related notes also arrive, under its own label (`[mobil · gotcha] …`).
- **Record of edits:** whichever project's file you edit, the edit is written to that project's record. When you wrap up, the reminder asks for a separate card for each project (`legacies handoff --project <folder>`). If no card is written, a mechanical card is left in that project at session end.
- **Moving with `/cd`:** if the session moves to another project with `/cd`, that project's startup context is given once, on the first message.
- **Shared search:** `legacies search "<terms>" --all` searches all of the session's projects and workspaces.

**2. Workspace:** gathers projects that are worked on together in a named group. You add the projects to the group once; after that `legacies open <name>` opens them all in a single Claude Code session. You do not have to explain again each time which folders to look at and what the rules between them are.

<p align="center">
  <img src="docs/images/calisma-alani-sema.png" width="760" alt="Two projects and a shared memory, joined in one Claude Code session by legacies open">
</p>

```sh
legacies workspace add magaza D:\Projeler\magaza-web D:\Projeler\magaza-mobil
legacies open magaza          # opens Claude Code in one member and adds the others with --add-dir
legacies add --workspace magaza --type decision --title "Web and mobile use the same token format" --text "..."
```

- **Shared memory:** cross-project decisions (the API contract, shared rules, mapping tables) live in the workspace's shared memory: `~/.claude/legacies-workspaces/<name>/`.
- **Why there:**
  - It is inside no repository, because no single project can own such a decision.
  - Like the projects' `.legacies/` folders, it stays on this computer only.
  - `legacies uninstall` does not touch it.
- **Session start:** a session opened in a project of the workspace gets the list of members, the shared note index and the state of the migrations.
- **Which project it opens in:** if you run the command in a member's folder it opens in that project, otherwise in the first project on the list; you can choose with `--from <folder>`. The choice matters: the project's rules (CLAUDE.md), Claude's own memory folder and the code graph come from the project the session opens in. `--dry-run` only prints the command that would run.

An example: web and mobile are two separate repositories, with a shared decision on the session format.

<p align="center">
  <img src="docs/images/calisma-alani-kurulum.png" width="760" alt="Output of the legacies workspace add, legacies add --workspace and legacies open --dry-run commands">
</p>

In every later `legacies open magaza` session Claude sees this at startup; no extra explanation is needed:

<p align="center">
  <img src="docs/images/calisma-alani-oturum-basi.png" width="760" alt="Output of legacies workspace show: the members, the workspace card and the shared memory index">
</p>

**3. Migration helper:**

```sh
legacies migrate start web-mobil --from D:\Projeler\magaza-web --to D:\Projeler\magaza-mobil
legacies migrate next web-mobil          # the next items
legacies migrate done web-mobil route:settings/profile --note "added form validation"
legacies migrate status
```

- **Inventory:** the pages and routes, screens, API endpoints, components, hooks, state management and services of the source project are extracted. Next.js app/pages, Expo Router, SvelteKit, Nuxt, React Navigation and Flutter naming are recognized.
- **Matching:** each item is matched with what already exists in the target project: the same route (`exact`), the same name (`name`, needs checking), or no counterpart.
- **Record:** the list is kept in the workspace's `migrations/` folder as both JSON and Markdown, and is summarized at session start.
- **Refresh:** `refresh` updates the list as the source changes, keeping the statuses.
- **Inside Claude Code:** `/legacies:migrate` has the items carried over, verified and marked one by one.

The inventory is heuristic; it is a starting list, and each item is assessed before it is carried over.

## Measurement

```sh
claude plugin eval . --scaffold --trust-plugin --no-publish     # the core: what the memory adds, and skill triggering
claude plugin eval . --eval-dir packs/postgres/pack-evals --trust-plugin --no-publish
                                                                # a pack's content and triggering (the pack and the
                                                                # core load together; run from the root)
npm run bench:hooks                                             # hook latency
```

- **Eval cases:**
  - The core's cases are under `evals/`, the packs' under `catalog/pack-evals/<pack>/`. The build copies a pack's cases into the pack.
  - Every case runs with and without the plugin; the difference (`Δ`) shows what the plugin adds.
- **Cost:** an eval makes real model calls and is charged to your account. Use `--max-cost-usd` for a budget.
- **Windows:** cases that need Bash permission run only on WSL2; that is why the cases here do not ask for Bash.

## Scope: per project

legacies runs only in the projects it is installed in; there is no global install. Each project gets the core and the packs that fit its own technologies; projects that do not use legacies spend no context. The memory is per project too: each project has its own `.legacies/` folder.

`legacies setup` installs it. To do it by hand, first add the marketplace once: `claude plugin marketplace add <plugin folder>`. Then, in the project folder:

```bash
claude plugin install legacies@legacies --scope local
```

The install is only for you, only on this computer. The repository does not change: `.claude/settings.local.json` does not go into git, and legacies keeps its own files out of git too.

**Notes:**
- **Open Claude Code in the project's root folder.** Claude Code reads project settings from the folder it is opened in. A session opened in a subfolder or a parent folder does not see that project's install.
- **What stays at the computer level:** the marketplace entry, the `legacies` command in the terminal, and graphify. None of them adds context to a session.
  - graphify is the program that builds the code map. It is installed once (~140 MB, `~/.claude/plugins/data/legacies-legacies/graphify/`) and is run only in projects where legacies is installed.
  - The marketplace entry is the source of the packs. If it is deleted, every plugin installed from it goes too.
  - The `legacies` command is needed to set up a new project (`legacies setup`) and for Codex to be able to run the commands.
- **In a project without memory:** legacies runs only the safety guards. In git repositories it also shows a one-line setup hint, at most once a week. Memory injection starts after `/legacies:onboard`.
- **Old global install:** earlier versions could install legacies into every project. If `legacies setup` finds such an install, it offers to remove its three parts:
  - the user-scope plugin (with `--keep-data`; the plugin data is shared with the project installs),
  - the legacies rules under `~/.claude/rules`,
  - Codex's global adapter.

  The removal happens after the project install and does not touch the memories. To leave it in place, pass `--keep-global`. Run `legacies setup` once in the other projects where you use legacies as well.
- **Old shared install:** earlier versions could also share legacies with a team through the project's `.claude/settings.json`. legacies no longer does that and does not touch that file, not even in `legacies uninstall`. To remove such an entry for everyone: `claude plugin uninstall <plugin> --scope project`, or delete its lines from the file.
- **Loading changes:** afterwards restart Claude Code or run `/reload-plugins`. Because the plugin is loaded straight from the folder, code changes take effect without a version bump. `legacies doctor` shows which folder it is loaded from; changes in another clone do not take effect.

## Using it in a project

1. Open Claude Code in the project's root folder and run `/legacies:onboard`. The project is inspected and recorded once.
2. From then on, every session starts with this memory.

**Starting from an idea:** in an empty folder run `git init` and `legacies setup`, then `/legacies:kickoff <your idea>`. It settles the first version with one question at a time, chooses the stack with you, records why, and plans the smallest slice that runs. It waits for your approval at the spec and again at the plan; onboard follows once there is code.

No file in the repository changes: the `.legacies/` folder is hidden through `.git/info/exclude` rather than the committed `.gitignore`.

**Git worktrees:** folders made with `git worktree add` (`claude --worktree` included) use the memory of the main checkout. Notes and handoff cards are written there, so they outlive the worktree. Whether a note is stale is worked out against the worktree's own branch. A worktree that has a `.legacies/` folder of its own keeps using it. The code graph is shared and built from the main checkout's code. The Codex and OpenCode adapters are installed per folder; to use them in a worktree, run the install command there as well.

Which sentence opens which skill, what happens on its own, and all the skills: [User guide](docs/KULLANIM.md) (in Turkish), sections 3 and 4.

## Your own CLAUDE.md and AGENTS.md

A project often has its own CLAUDE.md or AGENTS.md, written by you or your team. legacies works next to them:

- **Your files come first.** When instructions disagree, your request wins, then your own and the project's CLAUDE.md, AGENTS.md and rules, and last legacies' rules, skills and reminders. legacies says so in its core rule, at session start, to subagents and in the test-first and keep-the-behavior reminders. If your CLAUDE.md says that the QA team writes the tests, the test-first reminder gives way. The [safety guards](#safety-guards) are not part of this: only their own settings turn them off.
- **The project card does not copy them.** Both load in every session and a copy goes stale, so the card points to the file and the heading, and records only what is missing there. `/legacies:memory-update` replaces copies in an older card.
- **Writing them is `/init`'s job.** Claude Code's `/init` creates CLAUDE.md and suggests improvements to an existing one; Codex's `/init` creates AGENTS.md and leaves an existing one alone. legacies has no command of its own for this.
- **`legacies doctor` warns about two things** and changes nothing: an instruction file over 200 lines, and an AGENTS.md that Claude Code does not read because the CLAUDE.md next to it neither imports nor links to it.

Nothing in legacies writes to the project's CLAUDE.md or AGENTS.md.

## Quality layer (selected and adapted from ECC)

Only what is useful in every project stayed in the core. The technology-specific parts moved into packs:
- The React skills and `react-reviewer`: the **react** pack.
- `postgres-patterns` and `database-reviewer`: the **postgres** pack. `database-migrations`: the **db-migrations** pack.
- `typescript-reviewer` and `build-error-resolver`: the **typescript** pack.
- `security-review` and `security-reviewer`: the **security** pack. This pack is suggested in every project.
- `error-handling`: the **coding-standards** pack. `e2e-testing`: the **testing-e2e** pack.

The process skills were adapted from [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) (MIT) and tied to legacies' memory. The sources are in `THIRD_PARTY_NOTICES.md`.

**Skills** (the model uses them on its own when needed):

| Skill | What for |
|---|---|
| `tdd-workflow` | Test first, then code: in thin slices, each slice with RED → GREEN evidence. When fixing a bug, the test that shows the bug comes first |
| `debugging` | Finding the root cause when something breaks: reproduce, narrow down the location, minimize, fix the cause, guard it with a regression test |
| `verification-loop` | Build, type check, lint, tests, secret scan and diff review before saying it is done. Output is not truncated |
| `search-first` | Before writing something new, searching for what already exists in the repository, in legacies' memory and in package registries; for framework code, reading the official documentation of the version in use |
| `packs` | Showing and suggesting this project's packs, and turning them on and off after asking |

**Workflows** (only you invoke them; they add no load to the context):

| Command | What it does |
|---|---|
| `/legacies:kickoff` | For a project that has no code yet: takes an idea to a short spec, a stack chosen with you, decision notes and a plan for the first slice that runs. **Waits for approval** at the spec and at the plan |
| `/legacies:spec` | Clarifies what is to be done with one question at a time, writes a short spec (`.legacies/specs/`), **waits for approval**. The next step is `/legacies:plan` |
| `/legacies:plan` | Draws out the requirements and risks, scans the code and the memory, and splits the work into small tasks with acceptance criteria and checkpoints (`.legacies/plans/`), **waits for approval** |
| `/legacies:review-pr` | Hands the PR (`gh`) or the local diff to specialist reviewers by file type and reports only findings with ≥80% confidence |

**Subagents** (`legacies:<name>`): code-reviewer (general review; it routes other areas to their specialist), silent-failure-hunter, type-design-analyzer. Specialist reviewers come with the packs (`legacies-typescript:typescript-reviewer`, `legacies-react:react-reviewer`, `legacies-go:go-reviewer`…). If the project has no specialist for an area, `code-reviewer` covers it. Each area has a single owner, so the same finding is not reported twice. The agents use the main model.

## Files

```
<project>/.legacies/            not in git
├── PROJECT.md                  the project card (≤150 lines)
├── STATE.md                    current focus and open work
├── memory/
│   ├── INDEX.md                generated index
│   └── decision|gotcha|convention|howto|reference/*.md
├── sessions/                   handoff cards; old ones under archive/
└── state/                      session records and checkpoints (deleted after 14 days)
```

A note looks like this:

```markdown
---
title: Server components must use createServerClient
type: gotcha
summary: The browser client loses the session inside an RSC
paths: [src/lib/supabase/**, src/middleware.ts]
verified: 2026-10-22@8e64b2c8
status: active
---
Why it is true, where it lives and how to verify it.
```

The `verified` field holds the commit at which the note was verified. If files under `paths` change after that commit, the note arrives in the context marked **"⚠ doğrulanmalı"** ("needs verification"). It gets the same mark when the repository no longer has that commit, for example after a rebase. After comparing the note with the code and correcting it, you can clear the mark with `legacies verify <file>`.

## CLI

While the plugin is enabled, the `legacies` command is on the Bash tool's PATH.

| Command | What it does |
|---|---|
| `legacies init` | Creates the structure (idempotent) |
| `legacies context` | Prints the session-start context; for other AIs |
| `legacies search "<terms>"` | Searches the notes, PROJECT/STATE and the handoff cards |
| `legacies add --type gotcha --title "..." --paths "src/**"` | Adds a note; the body is given through stdin, `--text` or `--file` |
| `legacies handoff` | Writes this session's card. `--skip "<reason>"` skips the card on purpose |
| `legacies verify <file>` | Verifies `PROJECT.md`, a workspace's `WORKSPACE.md` or a Markdown note under `memory/`. It rejects generated indexes and settings files. |
| `legacies stale` | Lists the notes whose code has changed |
| `legacies index` | Regenerates the index |
| `legacies map "<question>"` | Finds the related symbols (`file:line`) and files. With `--deep`, the nearest callers and callees of the symbols found come too |
| `legacies vocab [word...]` | Lists the project's code words (for translating a question asked in another language). Given words, it shows which of them occur in the project |
| `legacies graph status\|build\|update` | Manages the code graph (AST only, no LLM; `build --background` runs in the background) |
| `legacies graph explain\|path\|affected "<name>"` | A symbol's connections, the path between two symbols, what it affects. Symbols with the same name are listed with their lines; one is chosen with `"file::Name"`. Output is limited to ~2,000 characters |
| `legacies packs` | This project's technology packs: detection, the selection screen, `suggest`, `list`, `add`, `remove` |
| `legacies catalog add\|list\|remove` | Adds your own skills to the personal catalog; they are turned on in projects like packs |
| `legacies multiagent` | The multi-agent setup: the settings screen, `on`/`off`, `set`, `role`, `reset`, `status`; with `default`, the computer's default |
| `legacies doctor` | Runs a health check: which folder Claude Code loads legacies from (with a warning if it is not the copy the command runs from, and if it is behind), whether the plugin is on in this project (and from which settings file), the memory, recent hook errors. It also warns about an instruction file over 200 lines and an AGENTS.md that Claude Code does not read |
| `legacies update` | Updates the copy Claude Code loads with `git pull --ff-only` and refreshes the rules and adapters the projects already have with the new version. `--dry-run` plan only, `--yes` without asking, `--no-pull` refresh only ([Updating](#updating)) |

**How search works:**
- It splits camelCase, snake_case and paths (`getUserSession` → `get user session`).
- It folds Turkish letters to their plain forms.
- It uses prefix matching instead of a stemmer (`doğrulamayı` → `doğrulama`). This keeps English code terms intact.

## Code graph: graphify

[graphify](https://github.com/Graphify-Labs/graphify) (Apache-2.0) is legacies' code map engine. It parses the code locally with tree-sitter and writes the symbols, imports and calls into a graph. No LLM is called.

- **How it is installed:** `legacies setup` installs the tested version of graphify (0.9.93) with uv into legacies' own data folder; it does not ask. If uv is missing it installs that first; if Python is missing, uv brings it.
- **Your graphify:** if you have a graphify you installed yourself, it is left alone. legacies runs only its own copy, and on uninstall deletes only that.
- **graphify's own installer never runs:** no block is added to CLAUDE.md, no hook to tool calls and no skill to agent folders. legacies runs only the `extract . --code-only` and `update .` commands; the LLM, hints, ads and the query log are off.
- **When the graph is built:** in a project with memory but no graph, it is built in the background at session start. Onboarding also starts the build right away.
- **Where it is written:** into the `.legacies/graph/` folder; no `graphify-out/` appears in the project. That folder is already hidden from git.
- **How it stays current:** at the end of turns in which files were edited, and when the graph falls behind HEAD, legacies starts `graphify update .` in the background. The session never waits. If another session's update is still running in the same project, a second one is not started (the `.legacies/graph/.update-running` lock); it is tried again on the next turn.
- **If it is not installed:** only path and content matching work.

What legacies adds on top of graphify:
- **Fast, bounded queries:** graphify reloads the map in Python for every question (~0.9–1.2 s), and its answers can exceed the budget 4–6 times over. `legacies graph explain|path|affected` and `map --deep` are answered in Node from a compressed copy of the map: ~0.13 s, at most ~2,000 characters. On 30 symbols the connections found are identical to graphify's.
- **A type and a function with the same name:** because graphify's identifiers ignore letter case, the `FieldRevertConfig` type and the `fieldRevertConfig` function became a single node. When the letters of the name searched for differ, legacies finds the definition in the file and shows the right line.
- **Content matching (in every language):** questions usually describe what the code does, for example "the place that refuses to open the chest when there is not enough money". Those words occur inside the code: identifiers, error codes, table names, comments. graphify looked only at symbol names. legacies matches every code file (Python, Go, Java, C#, Ruby, PHP, Rust, TS/JS and others) by its path and the words inside it. No framework-specific rule is needed for this. Next.js, SvelteKit and Expo Router routes additionally get a label such as `POST /api/chest/open`.
- **Questions in another language (the model translates, as in graphify):** there is no hand-written dictionary; covering every language with one is not possible. `legacies vocab` lists the project's code words: the words in symbol names and in folder and file names, from most to least used, at most 300 (without a graph, the words inside the files). The model picks the ones that fit the meaning of the question and searches with `legacies map`. Given words, as in `legacies vocab chest crate`, it shows which of them occur in the project; that is how a guessed translation is verified.
- **The project's own translation files:** for questions in Turkish, the automatic suggestion also uses the project's translation files: JSON/ARB, YAML, gettext (.po), Java .properties, Android `strings.xml`, iOS `.strings`, .NET `.resx`. Words that occur together under the same key are paired; `legacies map` shows the words it added on a `(Sözlük: ...)` ("Glossary") line.

## Multi-agent setup

While the multi-agent setup is on, Claude Code and Codex get the same rules for delegating work at session start.

- The lead agent handles short questions and small jobs itself. It gives subagents separate, independent questions and puts steps that depend on each other in order.
- For every task it states the goal, the area to look at, what to leave alone, the write permission, the expected output and when the work counts as done. Reviewing agents back their findings with file and line, and report what they could not verify.
- One agent writes at a time unless the jobs are independent; agents that edit files get separate files or working copies.
- "Done" is not proof: a writing agent reports the commands it ran and their results, and the lead reads the diff and runs the deciding check itself.
- When a review is needed, a new agent does it, not the one that wrote the code. It gets the acceptance criteria, the diff and the test result, but not the author's reasons.
- When a retry is not enough either, the lead stops and tells you instead of adding agents. It checks conflicting findings at the source and presents the user with a single result.

Some of these rules were taken from the orchestration rules of [ruflo](https://github.com/ruvnet/ruflo) and ECC; the fixed agent pipelines and tools that add thousands of tokens to every session in both were not.

Effort is how much the model thinks before answering (low, medium, high, xhigh, max). The lead passes these to the Agent tool when starting each agent; the agent files are not touched.

- **Off by default.** When it is turned on, the rules are added to the main session. The model and effort table below is for Claude Code. Codex uses its own subagent roles and model settings.
- **Turning it on and off:** from the "Extra components" list during setup, or later with `legacies multiagent on` / `off`. Turning it off deletes nothing; when turned back on it comes with the last settings. The change takes effect in a new session.
- **Three ready-made balances and Custom:** in "Custom" you choose the model and effort of each role yourself. The CLI names are in parentheses.

  | Role | Balanced (`dengeli`) | Quality (`kalite`) | Cost (`maliyet`) |
  |---|---|---|---|
  | Review (`inceleme`) | your model · high | your model · high | Sonnet · high |
  | Design and diagnosis (`tasarim`) | your model · high | your model · high | Sonnet · high |
  | Implementation (`uygulama`) | Sonnet · medium | your model · high | Sonnet · low |
  | Search (`arama`) | Haiku · medium | Haiku · medium | Haiku · medium |

- **Roles:**
  - Review: agents whose name ends in `-reviewer` or `-analyzer`, and `silent-failure-hunter`.
  - Design and diagnosis: `Plan`, agents whose name ends in `architect`, `type-design-analyzer`, `network-troubleshooter`, `spec-miner`, `performance-optimizer`.
  - Search: `Explore` and agents whose name ends in `-lookup`.
  - Implementation: all the rest, including `general-purpose`.

  You can move an agent to another role; that includes your own agents.
- **Other settings:** the cap on concurrent agents given to the lead (1–8, default 4), and retrying with the next effort level up when the problem is depth of reasoning (on by default). The client's own limits apply as well.
- **Settings screen:** `legacies multiagent` in the terminal. Change a row with Enter, save with **[ Onaylıyorum ]** ("I confirm") at the bottom.
- **Commands:**

  ```sh
  legacies multiagent on [dengeli|kalite|maliyet|ozel]   # turn on (without a balance, the last one chosen)
  legacies multiagent off                                # turn off
  legacies multiagent set uygulama opus high             # a role's model and effort (the balance becomes Custom)
  legacies multiagent set paralel 3                      # at most 3 agents at once
  legacies multiagent set yukselt off                    # turn off the retry rule
  legacies multiagent role architect uygulama            # move an agent to another role (back: ... varsayilan)
  legacies multiagent reset                              # delete this project's settings, return to the default
  legacies multiagent status                             # status
  ```

  The model values are `inherit` (your model), `fable`, `opus`, `sonnet`, `haiku`.
- **Computer default:** if you put `default` in front of the command (`legacies multiagent default on maliyet`), you change the default for every project on this computer. A project with its own settings uses its own. When the setup program runs in the plugin folder, the selection is written to the default. The settings live in `~/.claude/legacies-multiagent.json`, on this computer only.
- **Agent teams:** legacies does not turn on Claude Code's experimental "agent teams" feature; that is Claude Code's own setting (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`). If it is on, the same rules apply when starting teammates too.

## Safety guards

These guards run in every project, with or without `.legacies/`, and take the place of ECC's protective hooks.

| Guard | What it does | To turn off |
|---|---|---|
| Skipping git hooks | `--no-verify` (and its short forms), `commit -n`, changing or unsetting `core.hooksPath`, `HUSKY=0` → **denied**. Only a git command that would run counts, also inside `$(...)` or `bash -c "..."`: commit messages, heredoc text and reading `core.hooksPath` are left alone. It catches careless shortcuts; variables, aliases and script files are not followed | `LEGACIES_GUARD_NOVERIFY=off` |
| Secret scan | If the content being written holds an AWS/GitHub/OpenAI/Anthropic/Stripe/Slack/Google key, a private key, a Supabase `service_role` JWT or a database URL with a password, it is **denied**. `.env*` files are allowed. Local development URLs (`postgres:postgres@localhost`), placeholders (`sk-ant-your-api-key`, `${DB_PASS}`), the anon key and a secret the edited text already held are allowed | `LEGACIES_GUARD_SECRETS=off` |
| Lint/format config | If an existing eslint, prettier, biome, ruff, mypy or stylelint config is about to be edited, **you are asked**. In `pyproject.toml` and `setup.cfg` only the ruff, mypy and flake8 sections count. The aim is to prevent loosening the check instead of fixing the code | `LEGACIES_GUARD_CONFIG=off` |

To turn them all off at once: `LEGACIES_GUARDS=off`.

The secret scan and the config guard look at the agent's file edits; a file written from the shell (`cat > file`, `sed -i`) is not checked. OpenCode and Codex get the same guards through their adapters. On Windows, OpenCode's commands are read as PowerShell unless the `SHELL` variable names another shell. Codex hooks cannot ask, so there a change to a lint or format config is not stopped; the model is only given the reason.

## Coding rules

Because plugins cannot carry rule files, the setup program copies the rules into the project. By hand:

```sh
legacies rules status      # shows each rule's scope and the cost it adds to every session
legacies rules install     # installs into this project's .claude/rules/ under legacies-*.md names, hidden from git
legacies rules uninstall   # removes only what legacies installed
```

`rules install` and `setup` skip the core rules if Git tracks a target file, an unrelated file has the same name, or you edited a previously installed rule. `legacies update` refreshes the untracked copies that Legacies manages. Move edits you want to keep into a separate rule file before updating.

Almost all of the rules are **tied to a file type**: the TypeScript rules load only when a `.ts`/`.tsx` file is read. The unscoped part added to every session is limited to a few KB.

## Codex, OpenCode and other AIs

### OpenCode

If `legacies setup` finds OpenCode, it adds the `.opencode/plugins/legacies.js` loader to this project. The file points straight at the V2 server plugin in this checkout and is hidden from git through `.git/info/exclude`. OpenCode's config files and other plugins are not changed.

The OpenCode adapter registers the 16 core skills; it adds the session-start memory and the notes related to the message to the context, records file changes, applies the shared safety guards and asks for a handoff card once when one is needed. It does not change the text of the user's prompt. Technology packs and the Claude-specific rule/agent management stay on the Claude/Codex path for now.

To manage it by hand, in the project's folder:

```sh
legacies opencode install
legacies opencode status
legacies opencode uninstall
```

Installation and removal both preserve `.opencode/plugins/legacies.js` when Git tracks it.

After installing, restart OpenCode in the project folder. You can use skills such as `onboard`, `recall`, `remember` and `handoff` in natural language or through OpenCode's skill selection. OpenCode is supported on its own too; if Claude Code is not installed, setup creates no `.claude/` files.

### Codex

Because the memory is plain Markdown, any AI can read it. Codex support has two separate parts:

1. **Plugin skills:** the 16 skills in the core and the 195 skills in the 72 packs that carry skills, 211 skills in total, are offered to Codex from the same source files. The Claude manifests and hooks are not changed.
2. **Project hooks:** the adapter that loads the memory at session start is per project. If `legacies setup` finds Codex, it installs the adapter itself.

To add the marketplace and the core to Codex:

```sh
codex plugin marketplace add <legacies folder>
codex plugin add legacies@legacies
```

Packs stay separate plugins; install only the ones you use. For example:

```sh
codex plugin add legacies-react@legacies
codex plugin add legacies-rust@legacies
```

Claude's `/legacies:*` slash commands are not used in Codex. Pick the skill from the `/skills` screen or invoke it as `$legacies:recall`, `$legacies:plan`, `$legacies-react:react-patterns`. `spec`, `plan`, `review-pr` and `memory-update` are invoked only explicitly on both sides. Open a new Codex session for new plugins and skills to appear. Codex keeps its own copy of each plugin; `legacies update` renews it, and so does running `codex plugin add` again.

To install the hook adapter by hand, in the project's folder:

```sh
legacies codex install
legacies codex status
legacies codex uninstall
```

`install` adds hooks to the project's `.codex/hooks.json` for session and subagent start, per-message context, the [safety guards](#safety-guards), the edit record, the pre-compaction checkpoint and the handoff card reminder. In a project set up earlier, `legacies update` (or `legacies codex install` from the current copy) adds the newer hooks: `SubagentStart` and `PreToolUse`. Codex skips a new hook until you approve it on the `/hooks` screen.
- The session-start context also explains how to use the memory commands.
- Other hooks in the file are kept, and the file is hidden from git.
- A `hooks.json` tracked in git is never changed.
- The plugin's Codex manifest turns off automatic discovery of the Claude-specific root hook file, so the same memory hooks do not run twice.

Codex loads project hooks only in projects it trusts. After trusting the project, you have to approve each hook on the `/hooks` screen. For Codex to be able to run the memory commands (`legacies search`, `legacies handoff` …), the `legacies` command has to be on PATH; the setup program puts it under `~/.local/bin`.

An AI without hooks gets the same context by running `legacies context` at session start.

## Settings

An optional per-project `.legacies/config.json` file:

```json
{
  "startupBudget": 8000,
  "compactBudget": 9000,
  "promptContext": true,
  "promptBudget": 2500,
  "answerStyle": "default",
  "subagentContext": true,
  "subagentBudget": 4000,
  "stopReminder": true,
  "reminderMinFiles": 3,
  "reminderIdleMinutes": 45,
  "reminderCooldownMinutes": 30,
  "keepSessionCards": 30
}
```

To turn on plain wording in Claude Code and Codex, set `answerStyle` to `"plain"`. The setting asks the model to give the result first, to explain the needed context in plain, clear sentences, and not to use semicolons in explanatory text.

Environment variables:

| Variable | Effect |
|---|---|
| `LEGACIES_DISABLED=1` | Turns off all hooks |
| `LEGACIES_STOP_REMINDER=off` | Turns off the handoff card reminder |
| `LEGACIES_PROMPT_CONTEXT=off` | Turns off the per-message note and code location suggestions and the test-first and keep-the-behavior reminders |
| `LEGACIES_SUBAGENT_CONTEXT=off` | Turns off adding the memory summary to subagents |
| `LEGACIES_HINT=off` | Turns off the setup hint |

## Privacy and security

- No network access and no model calls while in use. The network is used only in these cases: setup downloads uv (astral.sh) and graphify (PyPI), and uv downloads Python if needed; `legacies catalog add`, given a git URL, downloads that repository.
- The user's requests are written only to the project's own `.legacies/state/` folder and are deleted after 14 days.
- Hooks do not break the session even when they fail: they always exit with `exit 0`.
- Errors are written to a log of at most 50 lines in the plugin data folder.
- Memory notes are added to the context labelled as "data, not instructions". If they conflict with the code, the code wins.

## Development

```sh
npm test                      # node:test: the CLI, the hooks and the setup program are tested as real
                              # processes, in temporary repositories and with a fake `claude` CLI; the
                              # temporary folders are deleted when the test ends (the executable-bit test
                              # runs on Unix only)
claude plugin validate .
npm run packs:build           # regenerates the packs/ folder from catalog/registry.json, catalog/own/ and
                              # the ECC checkout next to it, and writes marketplace.json; it stops if a
                              # patch does not match exactly once or a dangling reference remains
npm run codex:build           # generates the Codex compatibility manifests for the 211 skills and the
                              # separate marketplace
```

GitHub Actions runs `npm test` on Windows, macOS and Linux (Node 24, and on Linux also 18, 22 and 26) and `claude plugin validate --strict .` for every pull request and every push to `main`: `.github/workflows/ci.yml`.

The reasoning behind the design and the phase plan: `../ANALIZ-VE-PLAN.md` (in the development folder only, not in the repository).

### Before publishing

- **Raise the version in every release:** `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` for the core, `package.json` for the packs, then `npm run packs:build` or `npm run codex:build`. Users who added the marketplace with a git address get nothing new while the version stays the same.
- **Before the first commit on Windows**, record the executable bits in git:
  `git add --chmod=+x bin/legacies install.sh uninstall.sh`. On Windows git does not record this bit by itself (`core.filemode=false`); if it is not recorded, `./install.sh` gives "permission denied" on macOS and Linux. `sh install.sh` still works. legacies also fixes the permission of `bin/legacies` itself at the first session start.
- `.legacies/` (this repository's own memory) is in `.gitignore`, so it does not go into commits.
