---
name: roster
description: Show the rpg-party roster for this repository (levels, titles and XP of the Mage, Ranger, Warrior, Cleric, Rogue and Bard), print the XP rules, or turn flavor text on or off.
disable-model-invocation: true
argument-hint: "[rules | flavor on | flavor off]"
allowed-tools:
  - Bash(${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs *)
  - Bash(node ${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs *)
---

# Roster

Arguments: `$ARGUMENTS`

The XP script is at `${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs`. Run it from the repository root, so it finds `.party/roster.json`.

| Arguments | Command |
|---|---|
| (none) | `${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs show` |
| `rules` | `${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs rules` |
| `flavor on` / `flavor off` | `${CLAUDE_PLUGIN_ROOT}/skills/quest/scripts/xp.mjs flavor on` / `… flavor off` |

Run the matching command once.

- **It succeeds:** your final reply must repeat the script's full output inside a code block, unchanged: the user does not see tool output, so do not summarize, shorten or reformat it, and do not split it across messages. After a `show`, add one line of narration in the party's voice (see `${CLAUDE_PLUGIN_ROOT}/skills/quest/references/lore.md`), unless flavor is off in `.party/roster.json`. If there is no roster yet, say the party has not completed a quest in this repository and suggest `/rpg-party:quest <goal>`.
- **It fails:** relay its stderr verbatim.

Never edit `.party/roster.json` by hand.
