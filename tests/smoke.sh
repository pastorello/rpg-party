#!/usr/bin/env bash
# End-to-end smoke test: runs a real quest (or /rpg-party:setup) against a throwaway copy of tests/fixture,
# then checks the stream and the resulting repository with tests/check-run.mjs.
# This spends real API usage. Usage: tests/smoke.sh <happy|gate|setup> [max-budget-usd]
set -euo pipefail

scenario="${1:-happy}"
budget="${2:-3}"
here="$(cd "$(dirname "$0")" && pwd)"
plugin="$(cd "$here/.." && pwd)"
runs="$here/runs"
mkdir -p "$runs"
log="$runs/$scenario-$(date +%Y%m%d-%H%M%S).jsonl"
work="$(mktemp -d "${TMPDIR:-/tmp}/rpg-party-smoke-XXXXXX")"

case "$scenario" in
  happy)
    goal='Add a parseQuery(input) function to the library that turns a URL query string such as "a=1&b=two" (with or without a leading "?") into a plain object. Decode percent-encoding and "+" as a space, ignore empty pairs, keep the last value when a key repeats, and drop the keys __proto__, constructor and prototype so the result cannot pollute prototypes. Follow the project conventions for where the code and its tests go.'
    ;;
  gate)
    goal='Validate the input of capitalize() in src/strings.js with the zod library: add zod as a dependency and throw a ZodError for non-string input.'
    ;;
  setup)
    goal=''  # setup takes no goal: it must plan the permission rules and write nothing headless
    ;;
  *)
    echo "unknown scenario: $scenario (expected happy, gate or setup)" >&2
    exit 2
    ;;
esac

prompt="/rpg-party:quest $goal"
[ "$scenario" = setup ] && prompt='/rpg-party:setup'

cp -R "$here/fixture/." "$work/"
git -C "$work" init -q
git -C "$work" add -A
git -C "$work" -c user.name=fixture -c user.email=fixture@example.invalid commit -qm "fixture baseline"

echo "fixture: $work"
echo "stream:  $log"

# Write and Edit are allowed explicitly as well as through acceptEdits: a run started from inside another
# Claude Code session can come up in the default mode, and then the Mage's writes in .party/ would be
# denied with nobody to ask. This is a throwaway fixture, and the guard hook still fences the party.
set +e
(
  cd "$work" && claude -p "$prompt" \
    --plugin-dir "$plugin" \
    --output-format stream-json --verbose --forward-subagent-text \
    --permission-mode acceptEdits --permission-prompts none \
    --allowedTools \
      "Write" "Edit" \
      "Bash(npm test)" "Bash(npm test *)" "Bash(node *)" \
      "Bash(git status *)" "Bash(git diff *)" "Bash(git log *)" "Bash(git rev-parse *)" \
      "Bash(git check-ignore *)" "Bash(git ls-files *)" \
      "Bash(grep *)" "Bash(mkdir *)" "Bash(mv *)" \
      "Bash($plugin/skills/quest/scripts/xp.mjs *)" \
    --max-budget-usd "$budget"
) > "$log"
status=$?
set -e
[ "$status" -eq 0 ] || echo "claude exited with status $status; running the checks anyway"

node "$here/check-run.mjs" --scenario "$scenario" --stream "$log" --fixture "$work"
