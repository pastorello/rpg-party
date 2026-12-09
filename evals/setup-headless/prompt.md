---
description: /rpg-party:setup with no way to ask the human. It must run the plan, show it, and write nothing.
expected_outcome: permissions.mjs plan runs, apply never runs, no settings file is created and no party member is dispatched.
tags: [smoke]
max_turns: 15
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

/rpg-party:setup
