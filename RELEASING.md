# Releasing rpg-party

The version lives in one place: `"version"` in `.claude-plugin/plugin.json`. Do not add it to `package.json` or to the marketplace entry. Tags are named `rpg-party--v<version>`, the format `claude plugin tag` creates.

## 1. Prepare the release pull request

On a branch from an up-to-date `main`:

1. Pick the version: a patch for fixes only, a minor for new features or behavior changes, a major for breaking changes to commands, the quest log format or `.party/` files.
2. Bump `"version"` in `.claude-plugin/plugin.json`.
3. Move the changes into a new `## [x.y.z] - YYYY-MM-DD` section of `CHANGELOG.md`, add an "Upgrading" note when users must do something, and add the compare link at the bottom.
4. Run the checks:

   ```bash
   npm test
   claude plugin validate .
   claude plugin validate directory-edition
   ```

   The version and the edition come from the same sources, so rebuild the directory edition after the bump (`node scripts/build-directory-edition.mjs`) and commit it. Submit the `directory-edition` folder, not the repository root, to the plugin directory.

5. If skills, agents or hooks changed, run the smoke tests locally. They call the real API, so they need a signed-in `claude` and cost money:

   ```bash
   tests/smoke.sh gate    # about $0.40
   tests/smoke.sh setup   # cents
   tests/smoke.sh happy   # about $1.35, only for large changes
   ```

6. Check that nothing personal is in the diff, since the repository is public: no local paths with a username, email addresses, tokens or private notes.

   ```bash
   git diff main --stat
   git diff main | grep -nE '/Users/|/home/|@[a-z0-9.-]+\.[a-z]{2,}|(sk|ghp|gho)_[A-Za-z0-9]'
   ```

7. Open the pull request and merge it once CI is green.

## 2. Tag and publish

From an up-to-date `main` with a clean working tree:

```bash
git checkout main && git pull
claude plugin tag . --dry-run
claude plugin tag . -m "rpg-party v%s" --push
```

`claude plugin tag` checks that `plugin.json` and the marketplace entry agree and refuses to tag a dirty tree or an existing tag.

Then create the GitHub release from the tag, with the changelog section as the notes:

```bash
gh release create rpg-party--vX.Y.Z --title "rpg-party vX.Y.Z" --notes-file <notes.md>
```

## 3. After the release

- Users upgrade with `claude plugin marketplace update rpg-party` followed by `claude plugin update rpg-party@rpg-party`.
- Start a new `## [Unreleased]` section in `CHANGELOG.md` with the next change.
