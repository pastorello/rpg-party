# XP rules

XP is computed by `xp.mjs award` from the ledger, never by hand. Run `${CLAUDE_SKILL_DIR}/scripts/xp.mjs rules` to see the current numbers, levels and titles. The script is the single source of truth.

## The facts the Mage must record

The script only knows what the ledger says, so record these facts as they happen, accurately:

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
- **Once per quest.** XP is keyed on `quest_id` (in the shared roster, on a hash of the repository plus `quest_id`); running `award` twice is harmless.
- **Shared roster.** With `shared on`, `award` writes to the roster in the plugin's data directory instead of `.party/roster.json`. Always pass `--data-dir` as the skill says; the script refuses to fall back to the local roster.
