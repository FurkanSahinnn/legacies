---
name: kickoff
description: Take a project idea to its first working version in a folder that has no code yet - settle what the first version is, choose the stack with the user, record the decisions and plan the smallest slice that runs. Use when the user wants to start a new project or app from an idea ("aklımda bir proje fikri var", "sıfırdan proje", "yeni bir uygulama yapmak istiyorum"). Not for a feature in a project that already has code.
argument-hint: "[the idea]"
---

# Kickoff: from an idea to a first version that runs

A new project has no code to learn from, so what counts is what the user wants and why. This skill settles that in a short spec, a few decision notes and one plan. Write nothing else up front: documents about code that doesn't exist go stale first.

You stop twice for the user: at the spec and at the plan. Until the plan is confirmed, write only under `.legacies/`. "No more questions" or "go with your assumptions" ends the interview, not the stops: the assumptions are what the user has yet to see, so write them into the spec and show it. Skip a stop only when the user says to build without showing it.

## 1. Look first

- **The folder already has source code:** this is not a kickoff. Suggest the Legacies onboard skill for the project's memory and the spec skill for the new work, and stop.
- **`.legacies/specs/` already has a kickoff spec:** continue from it. A draft goes back to step 2 or 4, an approved one to step 5.
- **No git repository:** propose `git init` and run it once the user agrees. Do it before `legacies init`, which hides `.legacies/` from git only inside a repository.
- Then run `legacies init`.

## 2. Settle the first version

Ask one question at a time, the one whose answer would change the first version most, and give your best guess with it so the user has something to react to. Skip what they already said. Usually these are enough:

- Who is it for, and what do they do about the problem today?
- What is the one thing the first version must do?
- What stays out of it, even if it comes later?
- What limits the choices: where it runs, budget, deadline, private data, and what the user already knows?

Stop when the remaining unknowns wouldn't change the first version; they become open questions in the spec. If the user wants to skip the questions, turn the rest into stated assumptions and go to step 3. If an existing product already does the whole job, say so once and let the user decide.

## 3. Choose the stack

- If the user has named a stack, take it. Speak up only when it cannot do what step 2 asks for.
- Otherwise offer two or three options that fit, and recommend one with the reason and its main cost. What the user already knows weighs more than what is popular, and fewer parts beat more: a second service, a queue or a separate API needs a reason in the first version.
- Check current versions and support status in the official docs or the package registry, not from memory. If you cannot reach them, say which versions are unchecked.

## 4. Write the spec, then stop

Read `../spec/SKILL.md`, relative to this file's folder, and use its path, language and file format; you have already done its interview. The spec covers the first version only. Put the stack with its versions under context and constraints, and later ideas under Out.

Write the goal and the spec path under the focus heading of `.legacies/STATE.md`: every session starts with that file, so the work can go on in a new one.

Show a short summary with the path, your assumptions and the open questions, ask the user to approve or change it, and end your turn. The status stays `draft` until they answer.

## 5. After approval

1. Set `**Status**: approved` in the spec.
2. **Record the decisions** that someone would otherwise question or reopen, usually two to five: the stack, what was left out, a limit that shaped the design. Give the reason and what was rejected:

   ```bash
   legacies add --type decision --title "SQLite, not Postgres, for the first version" \
     --summary "One user on one machine; nothing to run or pay for" --text "Rejected: Postgres (needs a server). Look again when a second user needs the same data."
   ```

   There is no code yet, so leave out `--paths`.
3. **Packs:** find the ones for the stack with `legacies packs list --json` and offer them. Turn on only what the user picks: `legacies packs on <name...>` in Claude Code (then `/reload-plugins`), `codex plugin add legacies-<pack>@legacies` in Codex.
4. **Plan the first slice.** Read `../plan/SKILL.md`, relative to this file's folder, and write the plan as it describes, for the approved spec. There are no code patterns to mirror; say so instead of inventing them.
   - Task 1 is the smallest path that runs from end to end, such as one screen that saves and shows one record. It includes the command that starts the project and one test that passes.
   - Create the project with the framework's official generator when there is one, not by hand. Many generators refuse a folder that is not empty, and `.legacies/` and `.git/` are there: check how it handles that, and never delete either to please it.
   - Every later task adds one thing a user can see.
5. **Update `.legacies/STATE.md`** before you show the plan: the plan path and what waits for the user.
6. Show the plan and wait for confirmation as the plan skill describes.

## 6. When the first slice runs

- Run it and its test yourself before you call it done.
- Follow the Legacies onboard skill (`../onboard/SKILL.md`): now there is code for the project card to describe.
- Suggest the built-in `/init` for CLAUDE.md or AGENTS.md.
- When the code shows that a decision was wrong, correct its note along with the code.
