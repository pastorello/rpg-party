#!/usr/bin/env bash
# Seeds the run's empty workspace with tests/fixture as a fresh git repository.
set -euo pipefail
fixture="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../tests/fixture" && pwd)"
cp -R "$fixture/." .
git init -q
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -qm "fixture baseline"
