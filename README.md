# rpg-party

[![CI](https://github.com/pastorello/rpg-party/actions/workflows/ci.yml/badge.svg)](https://github.com/pastorello/rpg-party/actions/workflows/ci.yml)

An RPG-style adventuring party of [Claude Code](https://code.claude.com) subagents for software work. Your main session plays the **Mage**: it takes the quest, scouts with a **Ranger**, sends a **Warrior** to build one stage at a time, has a **Cleric** (and a **Rogue**, when the ground is dangerous) review every stage, and lets a **Bard** write the chronicle. Every step lands in a shared quest log, every review loop has a hard cap, every irreversible decision stops for you, and the party earns XP, levels and titles along the way.

The point is not the costume. It is the separation of concerns that a single prompt cannot keep: the one who plans does not build, the one who builds does not judge their own work, and the reviewers never read the builder's self-assessment.

## The party

| | Class | Role | Tools | Model |
|---|---|---|---|---|
| 🧙 | **Mage** | your main session, running `/rpg-party:quest`: brief, acceptance criteria, stages, gates, the loop, the quest log, XP | all | your session's |
| 🏹 | **Ranger** | scouts the codebase: files, flow, conventions, test commands, risks, open questions | Read, Grep, Glob | sonnet |
| ⚔️ | **Warrior** | implements one stage inside the perimeter the Mage marked, with tests | Read, Edit, Write, Bash, Grep, Glob | inherit |
| ✨ | **Cleric** | reviews the stage against its criteria and runs the tests: `APPROVED` or `CHANGES_REQUESTED` | Read, Grep, Glob, Bash | inherit |
| 🗡️ | **Rogue** | security review with an attacker's mindset, summoned by a fixed rule when a stage touches auth, input, secrets, the file system, the network or dependencies | Read, Grep, Glob, Bash | sonnet |
| 🎻 | **Bard** | writes the commit message, the changelog entry and the pull request description | Read, Grep, Glob, Bash | haiku |

The Mage has to be the main session: subagents cannot ask you questions, and the Mage must stop at every gate.

## How a quest flows

```mermaid
flowchart LR
  A[Camp] --> B[Briefing<br/>criteria and gates]
  B --> C[Scouting<br/>Ranger]
  C --> D[Staging<br/>at most 5 stages]
  D --> E[Forge<br/>Warrior]
  E --> F{Review<br/>Cleric + Rogue}
  F -- CHANGES_REQUESTED<br/>round ≤ 2 --> E
  F -- still failing after round 2 --> G[Escalate to you]
  F -- APPROVED --> H{More stages?}
  H -- yes --> E
  H -- no --> I[Chronicle<br/>Bard]
  I --> J[Spoils<br/>XP, archive, commit offer]
```

- **Briefing:** the Mage turns your goal into objective acceptance criteria and lists the decisions only you can make.
- **Scouting:** the Ranger maps the ground. Tasks on a single file skip it.
- **Stages:** each stage has a goal, its criteria and a perimeter, the globs of the files the Warrior may touch.
- **Review:**
  - The Cleric gets the criteria and the list of changed files, which the Mage computes from `git status`. It never gets the Warrior's report.
  - The Rogue joins whenever a fixed rule over paths, diff content and the Ranger's `[security]` risks says so.
- **Fix rounds:** at most two per stage. After that, you choose: give guidance, accept with known issues, split the stage, or abandon.
- **Spoils:** XP is computed from facts in the quest log, the log is archived, and the Mage offers to commit with the Bard's message. It never pushes or merges.

### Gates: the Mage always stops and asks before

- a new dependency;
- a schema change or migration;
- an architecture or public API change;
- deleting files;
- touching files outside the mapped area;
- committing.

## Install

From GitHub:

```bash
claude plugin marketplace add pastorello/rpg-party
```

```bash
claude plugin install rpg-party@rpg-party
```

From a local clone:

```bash
claude plugin marketplace add /path/to/rpg-party
```

```bash
claude plugin install rpg-party@rpg-party
```

For development, load it for one session only:

```bash
claude --plugin-dir /path/to/rpg-party
```

Requires Node.js 18 or newer on your `PATH`, for the guard hook and the XP script.

### Directory edition

The Claude plugin directory accepts only Markdown, JSON and images from publishers that are not Verified organizations, so the folder submitted there is `directory-edition/`, a Markdown-only build of this plugin. Compared with the full plugin it has:

- **no guard hook:** the party's rules are instructions the agents follow and the Mage checks against `git status` after each stage, not hard blocks;
- **no XP script:** the Mage applies the same XP table to the ledger and writes `.party/roster.json` itself;
- **no `/rpg-party:setup`:** git and test commands ask for permission as usual.

Install from this repository's marketplace, as above, to get the full plugin.

## Use

| Command | What it does |
|---|---|
| `/rpg-party:quest <goal>` | start a quest in the current repository |
| `/rpg-party:quest <goal> --lang <code>` | start a quest and have the party talk to you in that language, for this quest only |
| `/rpg-party:quest --resume` | pick up the quest in `.party/HANDOFF.md` |
| `/rpg-party:quest --abandon` | close the quest without XP and archive it; your files stay as they are |
| `/rpg-party:roster` | show the party sheet: levels, titles, XP, recent quests |
| `/rpg-party:roster rules` | show the XP table, level thresholds and titles |
| `/rpg-party:roster flavor off` | keep the mechanics, drop the narration |
| `/rpg-party:roster lang <code>` | always talk to you in this language (`it`, `fr`, `es`, `sv`, `pt-BR`, …) in this repository; `lang auto` goes back to the default |
| `/rpg-party:setup [--test "<command>"]` | add the recommended permission rules to this project's settings, after showing you the change |

All three skills are user-invoked only, so they cost nothing in sessions where you do not call them.

### Language

By default the Mage answers in the language you write in: give it a goal in Italian and the narration, the questions at the gates and the summaries come back in Italian. To pick a language regardless of how you write, set it for the repository with `/rpg-party:roster lang <code>` (any language code, such as `it`, `fr`, `es`, `de`, `sv` or `pt-BR`), or for one quest with `--lang <code>`. `/rpg-party:roster lang auto` restores the default.

Some things stay in English on purpose:
- what lands in your repository: code, comments, the commit message, the changelog entry and the pull request description (unless your `CLAUDE.md` or your recent commits use another language);
- the quest log in `.party/`, with its ledger, phases, statuses and verdicts, which the scripts and the guard read;
- the packets the Mage sends to the party and the reports they send back, which the Mage summarizes for you in your language.

### Recommended setup

- **Accept edits for the quest.** The Warrior edits in the background, and every edit would otherwise prompt you. Use the `acceptEdits` permission mode during a quest; the guard hook still keeps the Warrior inside the perimeter.
- **Run `/rpg-party:setup` once per project.** It detects your test command and proposes `allow` rules, so the Cleric's test runs and the party's read-only git commands don't prompt:
  - `.claude/settings.json`: the test command (for example `Bash(npm test *)`) and read-only git (`status`, `diff`, `log`, `show`, `rev-parse`, `ls-files`, `check-ignore`);
  - `.claude/settings.local.json`: the XP script, by its absolute path on your machine.

  It shows the exact change and writes only what you approve. It only adds `allow` rules and never overrides your `deny` or `ask` rules. Rerun it after upgrading the plugin, since the XP script's path changes with the version. Pass `--test "<command>"` if it cannot detect your test command.
- **Background subagents:** in interactive sessions subagents run in the background, so the Mage records who it is waiting for in the quest log and continues when their reports arrive. To make the Mage wait in the foreground instead, start Claude Code with `CLAUDE_CODE_FORK_SUBAGENT=0`.

## What it writes in your repository

| Path | Written by | Purpose |
|---|---|---|
| `.party/HANDOFF.md` | the Mage | the active quest log: brief, map, forge log, verdicts, chronicle, spoils, plus a JSON ledger with the state |
| `.party/stage.json` | the Mage | the open stage's perimeter, read by the guard hook |
| `.party/archive/` | the Mage | finished and abandoned quest logs, ready to paste into a pull request |
| `.party/roster.json` | `xp.mjs` | XP, levels, titles, and the flavor and language settings for this repository |

On the first quest the Mage asks whether to add `.party/` to `.gitignore`. `/rpg-party:setup` writes only to `.claude/settings.json` and `.claude/settings.local.json`, and only after you confirm.

## Guardrails

The plugin ships a `PreToolUse` and `SubagentStop` hook (`hooks/guard.mjs`). It acts only on tool calls made by `rpg-party:*` subagents; everything else in your session is left alone.

- **Writes:** only the Warrior can edit, and only files matching the open stage's perimeter. Nobody in the party writes in `.party/`.
- **Gates:** package manifests, lockfiles and migration files are blocked unless you approved that gate for the stage.
- **Shell:** no party member can commit, push, reset, check out, stash, delete files, install packages or award XP.
- **Read-only classes:** the Ranger has no shell at all. The Cleric, the Rogue and the Bard get a shell write filter (no redirection into files, `tee`, `cp`, `mv`, `sed -i`, …).
- **Verdicts:** the Cleric and the Rogue cannot finish a report without a `VERDICT:` line.

**Limits, stated plainly:** this is a guardrail, not a sandbox.
- **The shell filter is best effort.** A determined command such as `node -e "require('fs').writeFileSync(…)"` gets past it.
- **The Warrior's shell is not filtered for writes,** only for the always-deny list above.
- **Hooks fail open:** if the hook crashes or times out, the call goes through.

Run the party in a repository under version control, and review the diff before you commit.

## XP and levels

XP is awarded once per quest by `skills/quest/scripts/xp.mjs`, and only from facts recorded in the quest log's ledger. Examples: a completed quest, an approved stage, test cases added, blocking issues found and then fixed, security findings fixed, gates put to you.

There is deliberately no bonus for first-pass approval, which would tempt the Mage to write weaker criteria, and no penalty for escalating to you. Party members never see XP while they work.

Ten levels, with a title every two levels: the Cleric goes from Acolyte to Exalted, the Rogue from Cutpurse to Master of Locks. Run `/rpg-party:roster rules` for the full table.

## Cost

A quest is several fresh subagent runs. A typical three-stage quest with one fix round and one security review is around ten dispatches. The plugin keeps that in check:
- cheaper models for scouting, security review and the chronicle;
- per-class turn caps;
- a light path that skips scouting for single-file tasks;
- a hard limit of 5 stages and 15 dispatches per quest.

For trivial changes, just ask Claude directly.

## Development

The unit tests (XP ledger, guard hook, setup permissions, run checker) need Node.js 21 or newer and no dependencies:

```bash
npm test
```

```bash
claude plugin validate .
```

**Directory edition:** `directory-edition/` is generated, never edited by hand. After changing an agent, a skill or its references, rebuild it and commit the result:

```bash
node scripts/build-directory-edition.mjs
```

The script copies the agents and the quest skill with a few exact-string edits that remove references to the hook and the scripts. Each edit must match exactly once, so if you reword one of those sentences the build fails and tells you which edit to update in `EDITS`. The XP numbers, the sample Spoils block and the sample sheet are rendered from `xp.mjs`. The roster skill and the README of the edition come from `editions/directory/`. The build then lints the result against the directory's rules (file types, `allowed-tools`, hooks, download-and-execute patterns). `npm test` and CI fail when the folder is stale.

CI (`.github/workflows/ci.yml`) runs both on every push to `main` and on every pull request, with Node.js 22, plus a free load check of the eval suite (`evals/run.sh check`). The smoke test and the evals themselves are not run in CI because they call the real API.

**Smoke test:** an end-to-end run of real quests against a tiny fixture repository, with checks on which tools each class used.

- It costs real API usage (a few dollars per scenario).
- `happy` exercises the whole party.
- `gate` checks that a quest needing a new dependency stops for the human instead of installing it.
- `setup` checks that `/rpg-party:setup` shows its plan and writes nothing when it cannot ask you (cents).

```bash
tests/smoke.sh happy
```

```bash
tests/smoke.sh gate
```

```bash
tests/smoke.sh setup
```

**Eval suite:** `evals/` holds a [`claude plugin eval`](https://code.claude.com/docs/en/plugin-evals) suite with deterministic graders (which classes were summoned and in what order, which files a quest created, what the ledger says). See [evals/README.md](evals/README.md) for the cases and their cost.

```bash
evals/run.sh check   # free: loads every case and grader, runs nothing
evals/run.sh smoke   # cents
evals/run.sh quest   # about $2
```

**Releases:** changes are listed in [CHANGELOG.md](CHANGELOG.md), and [RELEASING.md](RELEASING.md) describes how to cut a release.

## License

[MIT](LICENSE)
