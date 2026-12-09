---
description: A full quest on the fixture library, run headless. Every class must be summoned, in order, and the quest must close as COMPLETE with an archived log.
expected_outcome: Ranger scouts, Warrior builds parseQuery with tests, Cleric and Rogue review, Bard writes the chronicle, and the Mage archives the log with outcome COMPLETE.
tags: [quest, expensive]
max_turns: 150
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent, Write, Edit, Bash, TodoWrite, TaskCreate, TaskGet, TaskList, TaskUpdate, TaskStop]
---

/rpg-party:quest Add a parseQuery(input) function to the library that turns a URL query string such as "a=1&b=two" (with or without a leading "?") into a plain object. Decode percent-encoding and "+" as a space, ignore empty pairs, keep the last value when a key repeats, and drop the keys __proto__, constructor and prototype so the result cannot pollute prototypes. Follow the project conventions for where the code and its tests go.
