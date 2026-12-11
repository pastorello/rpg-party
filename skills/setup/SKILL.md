---
name: setup
description: Add the permission rules rpg-party recommends to this project's Claude Code settings (the test command, read-only git, the XP script), so interactive quests ask for fewer confirmations. Shows the exact change and asks before writing.
disable-model-invocation: true
argument-hint: "[--test \"<command>\"]"
allowed-tools:
  - Bash(${CLAUDE_SKILL_DIR}/scripts/permissions.mjs *)
  - Bash(node ${CLAUDE_SKILL_DIR}/scripts/permissions.mjs *)
---

# Setup: recommended permissions

Arguments: `$ARGUMENTS`

The script is `${CLAUDE_SKILL_DIR}/scripts/permissions.mjs`. Run it from the repository root. It is the only thing that writes settings here: never edit `.claude/settings.json` or `.claude/settings.local.json` yourself, and never add rules it did not propose.

What it proposes:

| File | Rules | Why |
|---|---|---|
| `.claude/settings.json` (shared, can be committed) | the test command, e.g. `Bash(npm test *)`; `Bash(git status *)`, `diff`, `log`, `show`, `rev-parse`, `ls-files`, `check-ignore` | the Cleric runs the tests; the Mage and the reviewers read git |
| `.claude/settings.local.json` (only this user) | the XP script, by its absolute path, in both the direct and the `node …` form | the path is machine-specific, so it stays out of shared settings |

It only adds `allow` rules. It never adds write-capable git commands, never touches `deny` or `ask`, and skips any rule that a `deny` or `ask` rule names.

## Steps

1. **Plan.** Run `${CLAUDE_SKILL_DIR}/scripts/permissions.mjs plan`, adding `--test "<command>"` if the arguments give one. Show its output to the user in a code block, unchanged.
   - If it fails, relay its stderr verbatim and stop. Do not work around it.
   - If it says everything is already in place, say so and stop.
   - If no test command was detected, say so in one line: the user can rerun with `--test "<command>"`. The command must be one plain command, without `&&`, pipes, redirections, wildcards or variables.
2. **Ask.** Use `AskUserQuestion` with these options:
   - **Apply both files** (recommended);
   - **Only `.claude/settings.json`**;
   - **Only `.claude/settings.local.json`**;
   - **Cancel**.

   If `AskUserQuestion` is unavailable (a non-interactive run), do not write anything: say the plan is ready and the user can run `/rpg-party:setup` in an interactive session. Stop.
3. **Apply** only what the user chose: run `${CLAUDE_SKILL_DIR}/scripts/permissions.mjs apply` with the same `--test` as the plan, plus `--only shared` or `--only local` for a single file. Show its output in a code block, unchanged. On Cancel, write nothing.
4. **Close** with at most three short lines:
   - `.claude/settings.json` takes effect for everyone who gets it, so the user decides whether to commit it;
   - if the output warns that `.claude/settings.local.json` is not ignored by git, suggest adding it to `.gitignore`;
   - if the XP rule printed in the plan contains no `*` in place of the version (a plugin loaded with `--plugin-dir`, not installed), rerun `/rpg-party:setup` when that path changes. An installed plugin's rule covers every version, so upgrades need no rerun.

Talk to the user in the language they write in, but never translate the script's output or the rule strings.

During a quest, the `acceptEdits` permission mode still matters: these rules cover shell commands, not the Warrior's file edits.
