---
name: roster
description: Show the rpg-party roster for this repository (levels, titles and XP of the Mage, Ranger, Warrior, Cleric, Rogue and Bard), print the XP rules, turn flavor text on or off, or set the language the party talks to you in.
disable-model-invocation: true
argument-hint: "[rules | flavor on | flavor off | lang <code> | lang auto]"
allowed-tools:
  - Read
  - Grep
  - Glob
---

# Roster

Arguments: `$ARGUMENTS`

The roster is `.party/roster.json` at the repository root. Its format, the XP numbers, levels and titles, and how to render the party sheet are in `${CLAUDE_PLUGIN_ROOT}/skills/quest/references/xp-rules.md`. Read that file first.

| Arguments | What to do |
|---|---|
| (none) | Render the party sheet from the roster. |
| `rules` | Print the block under "The numbers" in `xp-rules.md`, unchanged. |
| `flavor on` / `flavor off` | Set `settings.flavor` to `true` / `false`, then say "Flavor text is now on." / "… off." |
| `lang <code>` | Set `settings.lang` to the code, then say the party now talks in that language, and that code, commits, changelog and pull requests stay in English. |
| `lang auto` | Set `settings.lang` to `"auto"`: the party answers in the language the user writes in. |
| `lang` | Say the current `settings.lang`. |

`<code>` is a language code such as `it`, `fr`, `es`, `sv` or `pt-BR`. If the user names a language instead (`lang italiano`), use its code. If it is neither a language code nor `auto`, change nothing and say so.

- **Changing a setting:** if the roster does not exist, create it from the empty roster in `xp-rules.md`. Change only that key and keep the file valid JSON. Never touch `members`, `quests`, `awarded` or `history`: only a quest's Spoils change those.
- **No roster yet** (for the sheet): say the party has not completed a quest in this repository and suggest `/rpg-party:quest <goal>`.
- **The roster is not valid JSON:** say so, and change nothing.

Show the sheet or the rules in a code block. Write your own words in the roster's language (`settings.lang`; with `auto`, the language the user writes in), but keep class names, titles and the sheet's labels as they are. After the sheet, add one line of narration in the party's voice (see `${CLAUDE_PLUGIN_ROOT}/skills/quest/references/lore.md`), unless flavor is off.
