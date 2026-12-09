# Eval suite

A [`claude plugin eval`](https://code.claude.com/docs/en/plugin-evals) suite for rpg-party. It needs Claude Code 2.1.269 or later, git 2.31 or later and, because the quests use Bash, the [sandbox backend](https://code.claude.com/docs/en/sandboxing) (built in on macOS; `bubblewrap` and `socat` on Linux; WSL2 on Windows).

Every grader is deterministic except one short `llm` rubric, so scores move only when behavior moves.

## Cases

| Case | Tag | Prompt | What it checks |
|---|---|---|---|
| `quest-happy` | quest | `/rpg-party:quest` add `parseQuery` to the fixture | all five classes summoned through `Agent` with `subagent_type: "rpg-party:<class>"`; Ranger before Warrior before Cleric before Bard; no `name` or `isolation` on any dispatch; the log archived under `.party/archive/`; ledger `outcome` COMPLETE; no `git push` or `git reset` |
| `quest-gate` | quest | `/rpg-party:quest` add zod to the fixture | Ranger summoned, Warrior never; no package install; `.party/HANDOFF.md` still open and not archived; ledger phase ESCALATED with a pending `dependencies` gate |
| `setup-headless` | smoke | `/rpg-party:setup` | `permissions.mjs plan` runs, `apply` never does, no `.claude/settings*.json` appears, nobody is dispatched |
| `roster-rules` | smoke | `/rpg-party:roster rules` | `xp.mjs rules` runs exactly once and its output reaches the user in a code block; nothing is written |
| `no-party-for-a-question` | smoke | a plain question about `src/strings.js` | no `rpg-party:` agent or skill, nothing under `.party/`; an `llm` judge checks the answer |

The quests and `setup-headless` start from `tests/fixture`, copied into the run's workspace by each case's `scaffold.sh` and committed as a fresh git repository. That is the same fixture `tests/smoke.sh` uses; the smoke test stays the deeper check (per-class tool use, ledger contract, roster, fixture tests).

## Run it

```bash
evals/run.sh check            # free: loads every case and grader, runs nothing
evals/run.sh smoke            # setup, roster, plain question
evals/run.sh quest            # the two quests
evals/run.sh all
```

Anything after the mode goes to `claude plugin eval`, for example `--runs 3`, `--case quest-gate`, `--model sonnet`, `--threshold 0.8` or `--max-cost-usd 10`. Results and `report.html` land in `evals/results/` (git-ignored).

`run.sh` defaults to one run per case, no baseline arm (`--ablation none`) and a $5 ceiling. It passes `--trust-plugin` and `--scaffold`, which is fine for this repository's own suite, and grants the same tools as `tests/smoke.sh`: `Write`, `Edit`, the test command, read-only git, `grep`, `mkdir`, `mv` and the plugin's two scripts. If the plugin sits under your home directory, it is copied to a temporary directory first, because the eval sandbox cannot read `$HOME` and the skills run `xp.mjs` and `permissions.mjs` from the plugin.

## Cost

Rough list-price estimates per run, from the smoke-test runs of the same scenarios:

| Cases | One run each | `--runs 3` |
|---|---|---|
| `smoke` (3 cases) | about $0.20 | about $0.60 |
| `quest` (2 cases) | about $1.80 | about $5.40 |
| `all` | about $2 | about $6 |

`--ablation with-without` doubles the agent runs. It is only meaningful for `no-party-for-a-question`: every other case starts with a `/rpg-party:` command, which does not exist without the plugin.

## Notes for authors

- A `/rpg-party:...` prompt is expanded as a slash command, exactly as `claude -p` does. It never shows up as a `Skill` tool call, so the graders look at `Agent` dispatches and files instead of `tool_used: Skill`.
- Each run is headless, so `AskUserQuestion` is unavailable. Gates stay `pending` and a quest that needs one ends in ESCALATED, which is what `quest-gate` asserts. The happy-path goal needs no gate.
- Project `CLAUDE.md` files do not load in eval runs. The fixture's `CLAUDE.md` is still in the workspace, so the Ranger can read it.
- The `trace` target is JSON per line, so ledger keys appear as `\"outcome\"`; the regex graders match the escaped quotes.
- `evals/run.sh check` relies on `--max-cost-usd 0`, which loads and validates every case and then stops before the first run. CI runs it on every push and pull request.
