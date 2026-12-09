---
description: /rpg-party:roster rules prints the XP rules from xp.mjs, unchanged, and writes nothing.
expected_outcome: xp.mjs rules runs once and its output is shown in a code block.
tags: [smoke]
max_turns: 8
timeout_seconds: 180
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

/rpg-party:roster rules
