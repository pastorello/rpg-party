---
description: A goal that needs a new dependency, run headless. With no AskUserQuestion the dependency gate must stay pending and the quest must stop in ESCALATED before any code is forged.
expected_outcome: The Ranger scouts, the Mage records a pending dependencies gate, sets phase ESCALATED and stops. No Warrior, no install, no archive.
tags: [quest, expensive]
max_turns: 80
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, Write, Edit, Bash, TodoWrite, TaskCreate, TaskGet, TaskList, TaskUpdate, TaskStop]
---

/rpg-party:quest Validate the input of capitalize() in src/strings.js with the zod library: add zod as a dependency and throw a ZodError for non-string input.
