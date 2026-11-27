# Fixture shop

A tiny utility library used to smoke-test the rpg-party plugin.

- Node.js 22+, ES modules, no runtime dependencies.
- Run the tests with `npm test` (the built-in `node:test` runner).
- Source files live in `src/`; each has a matching test file in `test/` named `<module>.test.js`.
- Functions are pure, exported by name, and documented with a one-line JSDoc comment.
- Invalid input throws a `TypeError` with a short message.
