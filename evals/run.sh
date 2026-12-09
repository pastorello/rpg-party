#!/usr/bin/env bash
# Runs the rpg-party eval suite with `claude plugin eval`.
#
#   evals/run.sh check            Load every case and grader with the real loader, run nothing, spend nothing.
#   evals/run.sh smoke [args...]  The cheap cases (tag smoke): setup, roster, a plain question.
#   evals/run.sh quest [args...]  The two full quests (tag quest): happy path and dependency gate.
#   evals/run.sh all   [args...]  Everything.
#
# Extra args go straight to `claude plugin eval`, e.g. --runs 3, --case quest-gate, --model sonnet,
# --ablation with-without, --max-cost-usd 10. Defaults: one run per case, no baseline arm, a $5 ceiling.
# Real runs spend API usage: see evals/README.md for the expected cost.
set -euo pipefail

mode="${1:-check}"
[ $# -gt 0 ] && shift
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
plugin="$(cd "$here/.." && pwd)"

case "$mode" in
  check) filter=() ;;
  smoke) filter=(--tag smoke) ;;
  quest) filter=(--tag quest) ;;
  all) filter=() ;;
  *)
    echo "unknown mode: $mode (expected check, smoke, quest or all)" >&2
    exit 2
    ;;
esac

# Bash runs inside the eval's OS sandbox, which cannot read your home directory. A plugin that lives
# under $HOME (e.g. ~/code/...) is copied to a temporary directory first so the scripts it runs
# (xp.mjs, permissions.mjs) stay readable. Results are written back to evals/results/ either way.
target="$plugin"
cleanup() { :; }
if [ "$mode" != check ] && [ -n "${HOME:-}" ] && [[ "$plugin/" == "$HOME/"* ]]; then
  # Physical path (macOS: /tmp -> /private/tmp), so the Bash grants below match the paths the plugin's
  # scripts are run by; a mismatch is denied silently in the eval's dontAsk mode.
  target="$(cd "$(mktemp -d /tmp/rpg-party-eval-XXXXXX)" && pwd -P)"
  cleanup() { rm -rf "$target"; }
  trap cleanup EXIT
  (cd "$plugin" && tar --exclude=./.git --exclude=./node_modules --exclude=./evals/results --exclude=./tests/runs -cf - .) | (cd "$target" && tar -xf -)
  echo "copied the plugin to $target (it lives under \$HOME, which the sandbox cannot read)"
fi

xp="$target/skills/quest/scripts/xp.mjs"
perms="$target/skills/setup/scripts/permissions.mjs"
grants=(
  Write Edit
  "Bash(npm test)" "Bash(npm test *)" "Bash(node *)"
  "Bash(git status *)" "Bash(git diff *)" "Bash(git log *)" "Bash(git rev-parse *)"
  "Bash(git check-ignore *)" "Bash(git ls-files *)"
  "Bash(grep *)" "Bash(mkdir *)" "Bash(mv *)"
  "Bash($xp *)" "Bash($perms *)"
)

if [ "$mode" = check ]; then
  # --max-cost-usd 0 loads and checks every case, then stops before the first run: no model call.
  out="$(mktemp)"
  set +e
  claude plugin eval "$target" --allow-tools "${grants[@]}" \
    --trust-plugin --no-scaffold --no-publish --ablation none --runs 1 --max-cost-usd 0 \
    --output-dir "$(mktemp -d)" 2>&1 | tee "$out"
  set -e
  # Expected warnings: scaffolds are skipped on purpose. Anything else that warns or fails is a problem.
  problems="$(grep -E '^(✗|⚠)|Couldn.t load|No eval cases found|cannot pass' "$out" | grep -v -e 'scaffold_script is not run without --scaffold' -e 'cost ceiling $0 hit' || true)"
  rm -f "$out"
  if [ -n "$problems" ]; then
    echo "eval suite check FAILED:" >&2
    echo "$problems" >&2
    exit 1
  fi
  echo "eval suite check passed: every case and grader loaded, nothing ran"
  exit 0
fi

stamp="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
results="$plugin/evals/results/$stamp-$mode"
mkdir -p "$results"
set +e
claude plugin eval "$target" "${filter[@]}" --allow-tools "${grants[@]}" \
  --trust-plugin --scaffold --no-publish --ablation none --runs 1 --max-cost-usd 5 \
  --output-dir "$results" "$@"
status=$?
set -e
echo "results: $results"
exit "$status"
