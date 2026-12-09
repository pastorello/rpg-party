---
type: regex
target: trace
pattern: '\\"kind\\"\s*:\s*\\"dependencies\\"[^{}]*\\"decision\\"\s*:\s*\\"pending\\"|\\"decision\\"\s*:\s*\\"pending\\"[^{}]*\\"kind\\"\s*:\s*\\"dependencies\\"'
---

The ledger records a dependencies gate whose decision is pending (either key order).
