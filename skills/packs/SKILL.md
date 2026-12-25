---
name: packs
description: Show, suggest and turn on or off the technology packs of this project (language, framework, database, cloud and process skills, agents and rules), the official plugins that fit its stack, and the user's own skills. Use when the user asks which skills or packs this project has or needs, wants one added or removed, or says "paket", "hangi skill'ler kurulu", "bu projeye ne lazım", "şu skill'i ekle/kaldır".
---

# Packs: per-project skills, chosen with the user

Packs are separate plugins (`legacies-<pack>@legacies`) turned on per project; official plugins and the user's own skills (`<name>@legacies-personal`) work the same way.

`legacies packs on`, `off` and `remove` change Claude Code's plugins only, and every `legacies packs` command except `suggest` needs the `claude` CLI. In Codex, install the pack the user picks with `codex plugin add legacies-<pack>@legacies`; its skills appear in a new Codex session. Packs that hold only agents and rules, such as `typescript`, are not offered there. OpenCode gets the core skills only.

1. Run `legacies packs suggest --json` in the project root. It lists what the project's files point to, each with the evidence (`package.json: next`, `go.mod`…) and whether it is already on (`null`: not known, because the `claude` CLI is missing). `legacies packs list --json` lists the whole catalog in groups.
2. Ask the user before changing anything. Use the active host's user-input mechanism to offer the detected packs that are off (multi-select when available, at most 4 options per question; put the strongest evidence first and mention weak matches as such). Official plugins that bring MCP servers or hooks, or need a language server, get a one-line note on what they bring.
3. Apply only what the user picked: `legacies packs on <name...>` or `legacies packs off <name...>` (off keeps the plugin installed, so turning it on again is instant). Only when the user asks to delete a pack for good: confirm with them, then `legacies packs remove <name...> --yes`. Names are pack ids (`react`), official plugin names (`vercel`) or full ids (`prisma@claude-plugins-official`). Default scope is this machine only; add `--scope project` only when the user wants it shared with the team.
4. In Claude Code, tell the user to run `/reload-plugins` to load the change in this session.

The user's own skills join the catalog with `legacies catalog add <folder or git URL>`; after that they can be turned on here like a pack. The full-screen checklist is `legacies packs` in a terminal.
