# Quest log template

Copy everything inside the outer fence into `.party/HANDOFF.md` and fill it in. Keep the section headings exactly as written; the smoke test and the archive check look for them. Write the log in English whatever the quest's `lang`, so it can go into a pull request. Drop the narration line when flavor is off.

````markdown
# Quest Log · Q-YYYYMMDD-slug · <title>

> <one line of opening narration>

```json party-ledger
{
  "quest_id": "Q-YYYYMMDD-slug",
  "title": "<title>",
  "goal": "<one-sentence goal>",
  "phase": "BRIEFING",
  "outcome": null,
  "flavor": true,
  "lang": "auto",
  "base_ref": "<sha or null>",
  "preexisting": [],
  "scouted": false,
  "chronicled": false,
  "stage": 0,
  "fix_round": 0,
  "awaiting": [],
  "dispatches": 0,
  "stages": [],
  "open_issues": [],
  "gates": [],
  "assumptions": [],
  "known_issues": []
}
```

## 1. Quest Brief (Mage)

**Goal:** <one sentence>

**Acceptance criteria**
- [ ] C1 <objective, checkable criterion>

**Constraints**
- <from CLAUDE.md and from the human>

**Gates (decisions for the human)**
- G1 <decision> · pending | approved | rejected

**Assumptions**
- <only for non-interactive runs or explicit choices>

### Stages

| # | Title | Perimeter | Criteria | Rogue | Status |
|---|---|---|---|---|---|
| 1 | <title> | `src/x.js`, `test/x.test.js` | C1, C2 | yes (path: query) | PENDING |

## 2. Map of the Land (Ranger)

<Ranger report, trimmed to 150 lines or fewer, or "Skipped: light path">

## 3. Forge Log (facts only)

### Stage 1 · round 0
- Files: `M src/x.js`, `?? test/x.test.js`
- Diff stat: <git diff --stat output>
- Test command: `<command>`
- Tests added (counted by the Mage): <n>
- Warrior status: FORGED

## 4. Cleric's Verdicts

### Stage 1 · round 0 · VERDICT: <APPROVED | CHANGES_REQUESTED>
<Cleric report>

## 5. Rogue's Reports

### Stage 1 · round 0 · VERDICT: <APPROVED | CHANGES_REQUESTED> · trigger: <rogue_reason>
<Rogue report, or "Not summoned">

## 6. Chronicle (Bard)

<Bard report>

## 7. Spoils

<"Spoils of …" block printed by xp.mjs award>
````

## Ledger fields

The ledger is JSON so `xp.mjs` can read it with the Node standard library. Keep it valid JSON at all times.

| Field | Type | Meaning |
|---|---|---|
| `quest_id` | string | `Q-<YYYYMMDD>-<slug>`; XP is awarded once per id |
| `phase` | string | current state-machine phase |
| `outcome` | `null` \| `"COMPLETE"` \| `"ABANDONED"` | set only at the end |
| `flavor` | boolean | copied from the roster at camp |
| `lang` | string | `"auto"` or a language code such as `"it"`: the language the Mage talks to the human in; from `--lang`, else from the roster |
| `base_ref` | string \| null | `git rev-parse HEAD` at camp |
| `preexisting` | string[] | paths already changed before the quest; never attributed to a stage |
| `scouted` / `chronicled` | boolean | the Ranger mapped / the Bard wrote the chronicle |
| `stage`, `fix_round` | number | the open stage id and its fix round (0–2) |
| `awaiting` | string[] | classes whose reports have not arrived yet |
| `dispatches` | number | Agent dispatches so far (budget: 15) |
| `stages[]` | object | see below |
| `open_issues[]` | `{ "id": "B1", "from": "cleric" \| "rogue", "text": "..." }` | the current fix list |
| `gates[]` | `{ "id": "G1", "what": "...", "stage": 1, "kind": "dependencies" \| "migrations" \| "api" \| "delete" \| "perimeter" \| "commit" \| "other", "decision": "pending" \| "approved" \| "rejected" }` | human decisions |
| `assumptions[]`, `known_issues[]` | string[] | as named |

Stage object:

```json
{
  "id": 1,
  "title": "Parse query strings",
  "perimeter": ["src/query.js", "test/query.test.js"],
  "approved_gates": [],
  "criteria": ["C1", "C2"],
  "status": "PENDING",
  "rogue": false,
  "rogue_reason": "",
  "rounds": 0,
  "files": [],
  "tests_added": 0,
  "blocking_fixed": { "cleric": 0, "rogue": 0 }
}
```
