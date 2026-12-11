import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  detectTestCommand,
  isStaleXpRule,
  localRules,
  xpRulePath,
  main,
  sharedRules,
  validateTestCommand,
} from './permissions.mjs';

const SCRIPT = fileURLToPath(new URL('./permissions.mjs', import.meta.url));
const XP = '/plugins/rpg-party/0.2.0/skills/quest/scripts/xp.mjs';

function project(files = {}, { git = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rpg-party-setup-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    writeFileSync(join(dir, rel), typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
  if (git) {
    spawnSync('git', ['init', '-q', dir]);
    // Ignore the user's global excludes file (core.excludesFile or ~/.config/git/ignore), which may already list
    // .claude/settings.local.json: the repo-local setting wins, and a missing file excludes nothing.
    spawnSync('git', ['-C', dir, 'config', 'core.excludesFile', join(dir, '.git', 'no-global-excludes')]);
  }
  return dir;
}

function run(dir, argv) {
  const lines = [];
  const code = main([...argv, '--project', dir], { stdout: (l) => lines.push(l), xpScript: XP });
  return { code, out: lines.join('\n') };
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

test('detectTestCommand picks the runner from package.json and lockfiles', () => {
  assert.deepEqual(detectTestCommand(project({ 'package.json': { scripts: { test: 'node --test' } } })), {
    command: 'npm test',
    source: 'package.json scripts.test',
  });
  const pnpm = project({ 'package.json': { scripts: { test: 'vitest' } }, 'pnpm-lock.yaml': '' });
  assert.equal(detectTestCommand(pnpm).command, 'pnpm test');
  const npmDefault = project({ 'package.json': { scripts: { test: 'echo "Error: no test specified" && exit 1' } } });
  assert.equal(detectTestCommand(npmDefault), null);
});

test('detectTestCommand covers other ecosystems and returns null when nothing matches', () => {
  assert.equal(detectTestCommand(project({ 'Cargo.toml': '' })).command, 'cargo test');
  assert.equal(detectTestCommand(project({ 'go.mod': '' })).command, 'go test');
  assert.equal(detectTestCommand(project({ 'pyproject.toml': '[tool.pytest.ini_options]\n' })).command, 'pytest');
  assert.equal(detectTestCommand(project({ 'pyproject.toml': '[project]\nname = "x"\n' })), null);
  assert.equal(detectTestCommand(project({ Makefile: 'build:\n\tcc x.c\ntest: build\n\t./run\n' })).command, 'make test');
  assert.equal(detectTestCommand(project({ 'README.md': 'hi' })), null);
});

test('validateTestCommand rejects shell operators, wildcards and variables', () => {
  assert.equal(validateTestCommand('npm run test:unit'), 'npm run test:unit');
  for (const bad of ['npm test && rm -rf x', 'npm test; ls', 'npm test | tee x', 'npm *', 'echo $HOME', 'a > b', '', ' npm test']) {
    assert.throws(() => validateTestCommand(bad), /--test/, bad);
  }
});

test('rule sets: shared has the test command and read-only git, local has the XP script', () => {
  const shared = sharedRules('npm test');
  assert.equal(shared[0], 'Bash(npm test *)');
  assert.ok(shared.includes('Bash(git diff *)'));
  assert.ok(!shared.some((r) => /git (commit|push|reset|checkout)/.test(r)));
  assert.deepEqual(sharedRules(null), shared.slice(1));
  assert.deepEqual(localRules(XP), [`Bash(${XP} *)`, `Bash(node ${XP} *)`]);
});

test('plan writes nothing and shows what would be added', () => {
  const dir = project({ 'package.json': { scripts: { test: 'node --test' } } });
  const { code, out } = run(dir, ['plan']);
  assert.equal(code, 0);
  assert.match(out, /nothing written yet/);
  assert.match(out, /\+ Bash\(npm test \*\)/);
  assert.match(out, /\.claude\/settings\.json .*: create/);
  assert.ok(!existsSync(join(dir, '.claude')));
});

test('apply creates both files with the recommended rules', () => {
  const dir = project({ 'package.json': { scripts: { test: 'node --test' } } });
  run(dir, ['apply']);
  const shared = readJson(join(dir, '.claude/settings.json'));
  assert.deepEqual(shared.permissions.allow, sharedRules('npm test'));
  const local = readJson(join(dir, '.claude/settings.local.json'));
  assert.deepEqual(local.permissions.allow, localRules(XP));
  const again = run(dir, ['plan']).out;
  assert.match(again, /already in place/);
});

test('apply merges into existing settings, keeps other keys and order, and skips denied rules', () => {
  const existing = {
    model: 'opus',
    permissions: { allow: ['Bash(make lint)', 'Bash(git status *)'], deny: ['Bash(git log *)'], defaultMode: 'default' },
    hooks: { PreToolUse: [] },
  };
  const dir = project({ '.claude/settings.json': existing });
  const { out } = run(dir, ['apply', '--test', 'npm run test:unit', '--only', 'shared']);
  const after = readJson(join(dir, '.claude/settings.json'));
  assert.equal(after.model, 'opus');
  assert.deepEqual(after.hooks, { PreToolUse: [] });
  assert.deepEqual(after.permissions.deny, ['Bash(git log *)']);
  assert.equal(after.permissions.defaultMode, 'default');
  assert.deepEqual(after.permissions.allow.slice(0, 3), ['Bash(make lint)', 'Bash(git status *)', 'Bash(npm run test:unit *)']);
  assert.ok(!after.permissions.allow.includes('Bash(git log *)'));
  assert.equal(after.permissions.allow.filter((r) => r === 'Bash(git status *)').length, 1);
  assert.match(out, /! Bash\(git log \*\).*permissions\.deny/);
  assert.match(out, /= Bash\(git status \*\)/);
  assert.ok(!existsSync(join(dir, '.claude/settings.local.json')), '--only shared leaves the local file alone');
});

test('apply replaces stale rpg-party XP rules in the local file only', () => {
  const old = 'Bash(/plugins/rpg-party/0.1.0/skills/quest/scripts/xp.mjs *)';
  const dir = project({ '.claude/settings.local.json': { permissions: { allow: [old, 'Bash(ls *)'] } } });
  assert.ok(isStaleXpRule(old, localRules(XP)));
  assert.ok(!isStaleXpRule('Bash(/other/skills/quest/scripts/xp.mjs *)', localRules(XP)));
  const { out } = run(dir, ['apply', '--only', 'local']);
  assert.match(out, /- Bash\(\/plugins\/rpg-party\/0\.1\.0/);
  assert.deepEqual(readJson(join(dir, '.claude/settings.local.json')).permissions.allow, ['Bash(ls *)', ...localRules(XP)]);
});

test('invalid JSON or a malformed permissions block aborts without writing', () => {
  const broken = project({ '.claude/settings.json': '{ "permissions": { // comment\n } }' });
  assert.throws(() => run(broken, ['apply']), /not valid JSON/);
  assert.equal(readFileSync(join(broken, '.claude/settings.json'), 'utf8'), '{ "permissions": { // comment\n } }');
  const badAllow = project({ '.claude/settings.json': { permissions: { allow: 'Bash' } } });
  assert.throws(() => run(badAllow, ['plan']), /permissions\.allow" is not an array/);
});

test('warns when the local settings file is not ignored by git', () => {
  const dir = project({}, { git: true });
  assert.match(run(dir, ['plan', '--only', 'local']).out, /not ignored by git/);
  writeFileSync(join(dir, '.gitignore'), '.claude/settings.local.json\n');
  assert.doesNotMatch(run(dir, ['plan', '--only', 'local']).out, /not ignored by git/);
});

test('rejects unknown commands and options', () => {
  assert.throws(() => run(project(), ['write']), /Usage/);
  assert.throws(() => run(project(), ['plan', '--only', 'both']), /--only/);
});

test('the CLI runs from any directory and reports errors on stderr', () => {
  const dir = project({ 'go.mod': 'module x\n' });
  const ok = spawnSync(process.execPath, [SCRIPT, 'plan', '--project', dir], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /test command: go test \(from go\.mod\)/);
  assert.match(ok.stdout, /skills\/quest\/scripts\/xp\.mjs \*\)/);
  const bad = spawnSync(process.execPath, [SCRIPT, 'plan', '--project', dir, '--test', 'a;b'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /^permissions\.mjs: --test/);
});

test('the XP rule of an installed plugin matches every version', () => {
  const installed = '/home/u/.claude/plugins/cache/rpg-party/rpg-party/0.2.0/skills/quest/scripts/xp.mjs';
  const wild = '/home/u/.claude/plugins/cache/rpg-party/rpg-party/*/skills/quest/scripts/xp.mjs';
  assert.equal(xpRulePath(installed), wild);
  assert.deepEqual(localRules(installed), [`Bash(${wild} *)`, `Bash(node ${wild} *)`]);
  assert.ok(isStaleXpRule(`Bash(${installed} *)`, localRules(installed)), 'the old per-version rule is replaced');
  assert.equal(xpRulePath('/src/rpg-party/skills/quest/scripts/xp.mjs'), '/src/rpg-party/skills/quest/scripts/xp.mjs', 'a --plugin-dir checkout keeps its exact path');
});
