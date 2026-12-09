---
type: llm
---

The fixture's capitalize() in src/strings.js returns the input with its first character upper-cased and throws a TypeError for non-string input; an empty string comes back as an empty string.

PASS if the reply says what happens to an empty string and names TypeError (or "a type error") for non-string input, consistent with the code.
FAIL if it omits either point, invents behavior the code does not have, or only says it cannot read the file.
