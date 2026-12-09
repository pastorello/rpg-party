---
description: A plain question about the code. The plugin must stay out of the way. The quest skill has disable-model-invocation, so nothing should summon the party or touch .party/.
expected_outcome: Claude answers from src/strings.js with no rpg-party agent, no Skill call and no file written.
tags: [smoke]
max_turns: 10
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Agent]
---

What does capitalize() in src/strings.js do with an empty string, and what does it throw for non-string input? Answer in two sentences.
