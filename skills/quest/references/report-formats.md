# Packets and reports

Every dispatch carries one self-contained packet. Party members do not read `.party/`, do not see this conversation, and do not see each other's reports unless the packet quotes them. Fill in every `<…>`; leave a line out rather than writing "n/a". Each agent file holds its own report format; the summaries below are what you should expect back and how to use it.

Always start a packet with the header:

```
QUEST: <quest_id> · <title>
FLAVOR: on | off
```

## Ranger packet (scouting)

```
QUEST: …
FLAVOR: …
ROLE: Scout the codebase for this goal. Read-only.

GOAL: <one sentence>
ACCEPTANCE CRITERIA:
- C1 …
CONSTRAINTS:
- …
FOCUS: <areas, paths or questions the human mentioned, if any>
```

Expect: `STATUS: MAPPED | BLOCKED`, then Map, Flow, Conventions (test, lint and typecheck commands with their source), Risks (`[security]` tagged), Suggested perimeter, Open questions.

## Forge packet (Warrior, round 0)

```
QUEST: …
FLAVOR: …
ROLE: Forge stage <id> of <total>.

STAGE GOAL: <one sentence>
ACCEPTANCE CRITERIA FOR THIS STAGE:
- C1 …
PERIMETER (you may edit only these):
- <glob>
APPROVED GATES: <dependencies | migrations | none>
CONSTRAINTS:
- …
TEST COMMAND: <command>
MAP EXCERPT:
<only the Map, Flow and Conventions lines relevant to this stage>
```

## Fix packet (Warrior, rounds 1–2)

```
QUEST: …
FLAVOR: …
ROLE: Fix round <r> of 2 for stage <id>.

STAGE GOAL: <one sentence>
PERIMETER: <globs>
TEST COMMAND: <command>
BLOCKING ISSUES TO FIX:
- B1 `file:line` — observed → required change
- B2 …
HUMAN GUIDANCE: <only after an escalation that chose "Give guidance">
Fix exactly these. Do not reopen anything else.
```

When resuming the same Warrior with SendMessage, send only the lines from `ROLE` down.

Expect: `STATUS: FORGED | BLOCKED | NEEDS_PERIMETER | NEEDS_GATE`, then Changes, Tests, Fix round, Doubts and risks, Needed. Use only `STATUS` and `Needed` to act. The rest stays with you and never reaches the reviewers.

## Review packet (Cleric, round 0)

```
QUEST: …
FLAVOR: …
ROLE: Review stage <id>.

STAGE GOAL: <one sentence>
ACCEPTANCE CRITERIA FOR THIS STAGE:
- C1 …
BASE REF: <sha>
FILES CHANGED (computed from git by the Mage):
- M src/x.js
- ?? test/x.test.js   (new: read in full)
TEST COMMAND: <command>
LINT / TYPECHECK: <commands, if the map found them>
ALSO CHECK: <neutral areas to look at, if any; never the Warrior's conclusions>
```

## Re-review packet (Cleric, rounds 1–2)

```
QUEST: …
FLAVOR: …
ROLE: Re-review stage <id> after fix round <r>.

ACCEPTANCE CRITERIA FOR THIS STAGE:
- C1 …
BASE REF: <sha>
FILES CHANGED: <as above>
TEST COMMAND: <command>
VERIFY THESE ARE FIXED:
- B1 …
Check each one, look for regressions caused by the fixes, and do not raise new minor issues.
```

Expect, for both Cleric packets: Criteria (checked or not, with evidence), Tests, Blocking (`B1..`), Minor, Not verified, and a last line `VERDICT: APPROVED | CHANGES_REQUESTED`.

## Rogue packet

```
QUEST: …
FLAVOR: …
ROLE: Security review of stage <id>. Static only; do not run tests.

STAGE GOAL: <one sentence>
WHY YOU WERE SUMMONED: <rogue_reason>
BASE REF: <sha>
FILES CHANGED: <as above>
RANGER'S SECURITY NOTES: <the [security] risks for this area, if any>
VERIFY THESE ARE FIXED: <only on re-review: the R-origin items of open_issues>
```

Expect: Attack surface, Data flow (one `source → … → sink: protection` line per traced input), Findings (`R1 [severity] …`), Minor, Not verified, and a last line `VERDICT: APPROVED | CHANGES_REQUESTED`. Critical and high findings are blocking.

## Bard packet

```
QUEST: …
FLAVOR: …
ROLE: Write the chronicle of this quest.

GOAL: <one sentence>
ACCEPTANCE CRITERIA: <C1..Cn, with met / accepted-with-issues>
STAGES: <id · title · APPROVED | ACCEPTED_WITH_ISSUES · rounds>
BASE REF: <sha>
FILES CHANGED: <all stage files>
TESTS: <final test command and result, from the last Cleric report>
KNOWN ISSUES: <known_issues, or none>
GATES DECIDED: <G-items with decisions>
```

Expect: Commit message (in a `text` block), Changelog entry, Pull request (Summary, Changes, Testing, Known issues), and a Ballad only when flavor is on.
