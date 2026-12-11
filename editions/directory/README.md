# rpg-party (directory edition)

An RPG-style adventuring party of Claude Code subagents for software work. Your main session plays the **Mage**: it takes the quest, scouts with a **Ranger**, sends a **Warrior** to build one stage at a time, has a **Cleric** (and a **Rogue**, when the ground is dangerous) review every stage, and lets a **Bard** write the chronicle. Every step lands in a shared quest log, every review loop has a hard cap, every irreversible decision stops for you, and the party earns XP, levels and titles along the way.

This folder is generated from the main repository, https://github.com/pastorello/rpg-party, by `scripts/build-directory-edition.mjs`. Do not edit it by hand.

## How it differs from the full plugin

This edition is made only of Markdown and JSON, so it carries no hooks and no scripts:

- **No guard hook.** The party's rules (only the Warrior edits, only inside the stage perimeter; nobody commits, pushes, deletes files or installs packages; the Cleric and the Rogue end with a `VERDICT:` line) are instructions the agents follow and the Mage checks against `git status` after each stage. They are not enforced. Claude Code's own permission prompts still apply, so keep the default permission mode unless you watch the diff.
- **XP computed by the Mage.** The Mage applies the XP table in `skills/quest/references/xp-rules.md` to the quest log's ledger and writes `.party/roster.json` itself, showing its arithmetic.
- **No `/rpg-party:setup`.** Read-only git commands and the test command ask for your permission the first time, as usual; you can allow them in your own settings.

The full plugin, with the guard hook, the deterministic XP script and the setup command, installs from the repository's own marketplace: see its README.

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
| `/rpg-party:roster lang <code>` | always talk to you in this language in this repository; `lang auto` goes back to the default |

Both skills are user-invoked only, so they cost nothing in sessions where you do not call them.

## What it writes in your repository

| Path | Purpose |
|---|---|
| `.party/HANDOFF.md` | the active quest log, with a JSON ledger holding the state |
| `.party/stage.json` | the open stage's perimeter |
| `.party/archive/` | finished and abandoned quest logs |
| `.party/roster.json` | XP, levels, titles, and the flavor and language settings |

On the first quest the Mage asks whether to add `.party/` to `.gitignore`. Run the party in a repository under version control, and review the diff before you commit.

## License

MIT, see `LICENSE`.
