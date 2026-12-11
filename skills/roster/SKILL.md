---
name: roster
description: Show the rpg-party roster for this repository (levels, titles and XP of the Mage, Ranger, Warrior, Cleric, Rogue and Bard), print the XP rules, turn flavor text on or off, set the language the party talks to you in, or share one roster across all your repositories.
disable-model-invocation: true
argument-hint: "[rules | flavor on | flavor off | lang <code> | lang auto | shared on | shared off]"
allowed-tools:
  - Bash(${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs *)
  - Bash(node ${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs *)
---

# Roster

Arguments: `$ARGUMENTS`

The XP script is at `${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs`. Run it from the repository root, so it finds `.party/roster.json`.

| Arguments | Command |
|---|---|
| (none) | `${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs show --data-dir "${CLAUDE_PLUGIN_DATA}"` |
| `rules` | `${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs rules` |
| `flavor on` / `flavor off` | `${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs flavor on` / `… flavor off` |
| `lang <code>` / `lang auto` / `lang` | `${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs lang <code>` / `… lang auto` / `… lang` |
| `shared on` / `shared off` / `shared` | `${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs shared on --data-dir "${CLAUDE_PLUGIN_DATA}"` / `… shared off …` / `… shared …` (always with the same `--data-dir`) |

With `shared on`, XP, levels and recent quests come from one roster in the plugin's data directory, shared by every repository where shared is on; flavor and language stay per repository. XP already earned in this repository is not moved.

`<code>` is a language code such as `it`, `fr`, `es`, `sv` or `pt-BR`. If the user names a language instead (`lang italiano`), pass its code. The script validates it.

Run the matching command once.

- **It succeeds:** your final reply must repeat the script's full output inside a code block, unchanged: the user does not see tool output, so do not summarize, shorten or reformat it, and do not split it across messages. Write your own words in the roster's language (the `Settings:` line of the sheet, or the one just set; with `auto`, the language the user writes in), and never translate the script's output. After a `show`, add one line of narration in the party's voice (see `${CLAUDE_PLUGIN_ROOT}/skills/quest/references/lore.md`), unless flavor is off in `.party/roster.json`. If there is no roster yet, say the party has not completed a quest in this repository and suggest `/rpg-party:quest <goal>`.
- **It fails:** relay its stderr verbatim.

Never edit `.party/roster.json` by hand.
