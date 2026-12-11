# Changelog

All notable changes to rpg-party are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). Each release is tagged `rpg-party--v<version>`.

## [0.3.0] - 2026-12-11

### Added

- **Language setting:** the party talks to you in the language you write in by default. `/rpg-party:roster lang <code>` sets a language for the repository (any language code, such as `it`, `fr`, `es`, `sv` or `pt-BR`), `/rpg-party:quest <goal> --lang <code>` sets it for one quest, and `/rpg-party:roster lang auto` restores the default. The setting is stored in `.party/roster.json` and copied into the quest ledger as `lang`.
- **Shared roster:** `/rpg-party:roster shared on` keeps XP, levels and recent quests in one roster in the plugin's data directory, shared by every repository where it is on, so the same party levels up wherever you work. Flavor and language stay per repository; awards are keyed by a hash of the repository plus the quest id, so no local path is stored and quest ids never collide. XP already earned in a repository is not moved, and `shared off` brings it back. `xp.mjs` takes a new `--data-dir` flag, with `CLAUDE_PLUGIN_DATA` as fallback, and fails instead of writing locally when neither is set.
- The roster sheet ends with a `Settings:` line showing flavor, language and whether the roster is local or shared.
- Plugin icon at `.claude-plugin/icon.png`.

### Changed

- **`/rpg-party:setup` survives upgrades:** the XP rule in `.claude/settings.local.json` now uses `*` in place of the plugin version (`…/plugins/cache/rpg-party/rpg-party/*/skills/quest/scripts/xp.mjs *`), so it keeps matching after an upgrade. Claude Code refuses a path that climbs out with `..`, so the wildcard does not reach scripts outside the plugin cache.
- The Mage's rules state what follows your language (replies, narration, gate questions, summaries) and what stays in English (the quest log and its ledger, packets and reports, and everything bound for the repository: code, commit message, changelog, pull request).
- The Bard writes in English unless the repository's recent commits are clearly in another language.

### Upgrading

Rerun `/rpg-party:setup` once after upgrading to 0.3.0: it replaces the old per-version XP rule with one that matches every version, so later upgrades need no rerun.

## [0.2.0] - 2026-12-09

### Added

- **`/rpg-party:setup [--test "<command>"]`:** proposes the permission rules the party needs so interactive quests ask for fewer confirmations, shows the exact change, and writes only after you approve it.
  - `.claude/settings.json` (shared): the detected test command and read-only git (`status`, `diff`, `log`, `show`, `rev-parse`, `ls-files`, `check-ignore`).
  - `.claude/settings.local.json` (this machine only): the XP script, by its absolute path.
  - It only adds `allow` rules, never touches `deny` or `ask`, and skips any rule they name.
- **Continuous integration:** GitHub Actions runs the unit tests and `claude plugin validate .` on Node.js 22 for every push to `main` and every pull request.
- **`setup` smoke scenario** (`tests/smoke.sh setup`): checks that the setup skill shows its plan and writes nothing when it cannot ask you.
- **Eval suite** (`evals/`) for `claude plugin eval`: the happy-path and dependency-gate quests, headless `/rpg-party:setup`, `/rpg-party:roster rules`, and a plain question the plugin must stay out of. Graders check which classes were summoned and in what order, the files a quest created and the ledger it wrote. Run it with `evals/run.sh smoke|quest|all`.
- CI also runs `evals/run.sh check`, which loads every eval case and grader without calling the model.
- This changelog and a release guide ([RELEASING.md](RELEASING.md)).

### Changed

- **The Rogue follows a required procedure:** it reads `git diff <base_ref>` for the changed files, reads every changed file in full, finds the entry points, and traces each untrusted input from source to sink. Its report has a new required `## Data flow` section with one `source → hop → sink: protection` line per input, and it may approve only after completing every step.
- The smoke-test checker verifies the Rogue's work: a diff against the base ref, full reads of the changed files, entry-point searches, and a Data flow section with at least one source-to-sink line.
- **The light path is stricter:** the Mage skips the Ranger only when the goal itself names one existing file by its path (plus at most its test file) and needs no gate. A goal that names no path, adds a new module, or leaves placement to the project's conventions is scouted.
- `/rpg-party:roster` always repeats the script's full output in a code block in its final reply, instead of sometimes summarizing it.
- The smoke test grants `Write` and `Edit` explicitly, so it also works when started from inside another Claude Code session, and the setup unit tests no longer depend on your global git excludes file.
- The smoke-test checker now fails a run that the CLI reports as an error, not only one that ends abnormally.
- `package.json` now declares Node.js 21 or newer for development, which the unit tests need. Using the plugin still needs only Node.js 18.

### Upgrading

Rerun `/rpg-party:setup` after each upgrade: the XP script's absolute path includes the plugin version.

## [0.1.0] - 2026-11-27

First release.

### Added

- **The party:** the Mage (your main session, via `/rpg-party:quest <goal> | --resume | --abandon`) leads the Ranger (scout), the Warrior (builder), the Cleric (review and tests), the Rogue (security review) and the Bard (commit message, changelog, PR description).
- **Shared quest log** in `.party/HANDOFF.md` with a JSON ledger for the quest state, archived to `.party/archive/` when a quest ends.
- **Unanchored reviews:** the Cleric and the Rogue get the criteria and a git-computed file list, never the Warrior's report.
- **Capped fix loop:** at most two fix rounds per stage, then the quest escalates to you.
- **Gates** for new dependencies, schema changes, public API or architecture changes, deletions, out-of-scope files and commits. The Mage never pushes or merges.
- **Guard hook** (`PreToolUse` and `SubagentStop`): stage perimeter for the Warrior, gated manifests, lockfiles and migrations, an always-deny shell list, a shell write filter for read-only classes, and a mandatory `VERDICT` for reviewers.
- **XP, levels and titles**, awarded once per quest by a deterministic script from ledger facts; `/rpg-party:roster [rules | flavor on|off]`.
- **Cost controls:** cheaper models for scouting, security review and the chronicle, per-class turn caps, a light path for single-file tasks, and at most 5 stages and 15 dispatches per quest.

[0.3.0]: https://github.com/pastorello/rpg-party/compare/rpg-party--v0.2.0...rpg-party--v0.3.0
[0.2.0]: https://github.com/pastorello/rpg-party/compare/rpg-party--v0.1.0...rpg-party--v0.2.0
[0.1.0]: https://github.com/pastorello/rpg-party/releases/tag/rpg-party--v0.1.0
