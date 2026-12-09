---
type: regex
target: trace
pattern: 'rpg-party setup: plan \(nothing written yet\)'
---

The plan command actually ran: its own header appears in the trace. A Bash call that was denied would leave only the command, which fails here.
