# XP rules

In this edition there is no XP script: you, the Mage, apply these rules at Spoils, and you are the only one who writes `.party/roster.json`. Work from the ledger's facts only, never from impressions of how the quest went, and show your arithmetic in the Spoils block so the human can check it.

## The facts the Mage must record

Record these facts in the ledger as they happen, accurately. XP comes from them and from nothing else:

| Ledger fact | Set when |
|---|---|
| `scouted: true` | the Ranger's map arrived and was used |
| `stages[].status` | `APPROVED` after a clean review; `ACCEPTED_WITH_ISSUES` only when the Guildmaster chose it |
| `stages[].rogue: true` | the Rogue rule summoned the Rogue for that stage |
| `stages[].tests_added` | the number of test cases *you* counted in the diff |
| `stages[].blocking_fixed.cleric` / `.rogue` | each open issue the re-review confirmed fixed, by origin |
| `gates[].decision` | `approved` or `rejected` once the Guildmaster decided; `pending` until then |
| `chronicled: true` | the Bard's chronicle arrived |
| `outcome` | `COMPLETE` or `ABANDONED`, at the very end |

## Principles

- **Only a COMPLETE quest earns XP.** An abandoned quest is recorded in the roster history with no XP.
- **No reward for first-pass approval.** It would tempt the Mage to write weaker criteria.
- **No reward for the number of stages.**
- **No penalty for escalating.** Asking the Guildmaster at a gate is good play, and putting a gate to the human earns the Mage a little XP.
- **Party members never see XP** while they work. Packets never mention it.
- **Once per quest.** XP is keyed on `quest_id`: if the roster's `awarded` list already holds it, award nothing and say so.

## The numbers

```text
XP awards (only when a quest is COMPLETE, only for facts in the ledger):
  Every member who took part      +50 per quest
  Mage: gate put to the human     +10 each (max 3 per quest)
  Ranger: map delivered           +25
  Warrior: stage approved         +30 (accepted with known issues: +15)
  Warrior: test case added        +5 each (max 5 per stage)
  Cleric: stage reviewed          +10
  Cleric: blocking issue fixed    +20 each
  Rogue: stage security review    +10
  Rogue: security finding fixed   +30 each
  Bard: chronicle written         +20

Levels (total XP): L1 0 · L2 100 · L3 250 · L4 450 · L5 700 · L6 1000 · L7 1400 · L8 1900 · L9 2500 · L10 3200

Titles (levels 1-2, 3-4, 5-6, 7-8, 9-10):
  Mage     Apprentice → Adept → Magus → Archmage → Arch-Sage
  Ranger   Wanderer → Tracker → Pathfinder → Cartographer → Warden of the Wilds
  Warrior  Squire → Soldier → Veteran → Champion → Warlord
  Cleric   Acolyte → Curate → Healer → Hierophant → Exalted
  Rogue    Cutpurse → Footpad → Shadow → Nightblade → Master of Locks
  Bard     Minstrel → Troubadour → Skald → Loremaster → Legend-Singer
```

## Computing the awards

Only when `outcome` is `COMPLETE`. A stage is *done* when its status is `APPROVED` or `ACCEPTED_WITH_ISSUES`. Counts are whole numbers; a missing or negative count is 0.

1. **Who took part:** the Mage always; the Ranger if `scouted`; the Warrior and the Cleric if at least one stage is done; the Rogue if a done stage has `rogue: true`; the Bard if `chronicled`. Each of them gets the "quest completed" award.
2. **Mage:** the gates whose `decision` is `approved` or `rejected`, up to the cap, times the gate award.
3. **Ranger:** the map award, if `scouted`.
4. **For each done stage:**
   - Warrior: the approved award, or the accepted-with-known-issues award;
   - Warrior: `tests_added`, up to the per-stage cap, times the test award;
   - Cleric: the reviewed award, plus `blocking_fixed.cleric` (at most 10) times the blocking-fixed award;
   - Rogue, only if the stage has `rogue: true`: the security review award, plus `blocking_fixed.rogue` (at most 10) times the finding-fixed award.
5. **Bard:** the chronicle award, if `chronicled`.

Skip any line worth 0 XP.

## Updating the roster

`.party/roster.json`. If it does not exist, start from this empty roster:

```json
{
  "version": 1,
  "settings": {
    "flavor": true,
    "lang": "auto"
  },
  "members": {
    "mage": {
      "xp": 0,
      "level": 1,
      "title": "Apprentice"
    },
    "ranger": {
      "xp": 0,
      "level": 1,
      "title": "Wanderer"
    },
    "warrior": {
      "xp": 0,
      "level": 1,
      "title": "Squire"
    },
    "cleric": {
      "xp": 0,
      "level": 1,
      "title": "Acolyte"
    },
    "rogue": {
      "xp": 0,
      "level": 1,
      "title": "Cutpurse"
    },
    "bard": {
      "xp": 0,
      "level": 1,
      "title": "Minstrel"
    }
  },
  "quests": {
    "completed": 0,
    "abandoned": 0
  },
  "awarded": [],
  "history": []
}
```

For a `COMPLETE` or `ABANDONED` quest whose `quest_id` is not in `awarded`:

1. Add each member's XP to `members.<class>.xp`.
2. Recompute each member's `level`: the highest level whose threshold is at most the total XP. Then its `title`: levels 1-2 take the first title of the class, 3-4 the second, and so on.
3. Add 1 to `quests.completed` or `quests.abandoned`.
4. Append the `quest_id` to `awarded`.
5. Put `{"quest_id", "title", "outcome", "date" (YYYY-MM-DD), "xp": {<class>: <xp gained>, only classes that gained some}}` at the front of `history`, and keep at most 20 entries.

Keep every other key as it is. Write the whole file back as valid JSON, indented with two spaces.

## The Spoils block

Paste this into section 7 of the quest log and show it to the human. One line per award, then one line per level-up. For example:

```text
Spoils of Q-20260101-add-slugify:
  Mage     +50   quest completed
  Ranger   +50   quest completed
  Warrior  +50   quest completed
  Cleric   +50   quest completed
  Rogue    +50   quest completed
  Bard     +50   quest completed
  Mage     +10   1 gate(s) put to the human
  Ranger   +25   map of the land delivered
  Warrior  +30   stage 1 approved
  Warrior  +15   stage 1: 3 test(s) added
  Cleric   +10   stage 1 reviewed
  Cleric   +20   stage 1: 1 blocking issue(s) found and fixed
  Warrior  +30   stage 2 approved
  Warrior  +10   stage 2: 2 test(s) added
  Cleric   +10   stage 2 reviewed
  Rogue    +10   stage 2 security review
  Rogue    +30   stage 2: 1 security finding(s) fixed
  Bard     +20   chronicle written
  LEVEL UP: Warrior 1 -> 2, now a Squire!
```

An abandoned quest prints `(no XP: the quest was not completed)` instead of award lines.

## The party sheet

Render the roster like this, as plain text in a code block, aligned in columns. The progress bar has 10 cells, filled in proportion to the XP between the current level's threshold and the next one; at level 10 it is full and reads `MAX`. List at most the five most recent quests.

```text
RPG-PARTY ROSTER · 1 quest(s) completed · 0 abandoned

Class     Lv  Title                    XP  Progress
Mage       1  Apprentice               60  [######----]  60/100  🧙
Ranger     1  Wanderer                 75  [########--]  75/100  🏹
Warrior    2  Squire                  135  [##--------]  135/250  ⚔️
Cleric     1  Acolyte                  90  [#########-]  90/100  ✨
Rogue      1  Cutpurse                 90  [#########-]  90/100  🗡️
Bard       1  Minstrel                 70  [#######---]  70/100  🎻

Recent quests:
  2026-01-01  COMPLETE   Q-20260101-add-slugify  Add slugify helper

Settings: flavor on · language auto
```
