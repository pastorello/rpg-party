import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { decide, formatOutput, globToRegExp, matchesPerimeter, toProjectPath, writesViaRedirect } from './guard.mjs';

const GUARD = fileURLToPath(new URL('./guard.mjs', import.meta.url));
const PROJECT = mkdtempSync(join(tmpdir(), 'rpg-party-guard-'));

const openStage = {
  open: true,
  quest_id: 'Q-1',
  stage: 1,
  perimeter: ['src/query.js', 'test/**', 'docs/'],
  approved_gates: [],
};

function pre(agent, tool, toolInput, stage = openStage) {
  return decide(
    { hook_event_name: 'PreToolUse', agent_type: agent ? `rpg-party:${agent}` : undefined, tool_name: tool, tool_input: toolInput },
    { projectDir: PROJECT, readStage: () => stage },
  );
}

const denied = (d) => d !== null && typeof d.reason === 'string';

test('calls from the main session and other agents pass untouched', () => {
  assert.equal(pre(undefined, 'Write', { file_path: '.party/HANDOFF.md' }), null);
  assert.equal(
    decide(
      { hook_event_name: 'PreToolUse', agent_type: 'Explore', tool_name: 'Bash', tool_input: { command: 'rm -rf build' } },
      { projectDir: PROJECT, readStage: () => null },
    ),
    null,
  );
});

test('the Warrior may edit inside the perimeter', () => {
  assert.equal(pre('warrior', 'Edit', { file_path: 'src/query.js' }), null);
  assert.equal(pre('warrior', 'Write', { file_path: join(PROJECT, 'test/unit/query.test.js') }), null);
  assert.equal(pre('warrior', 'Write', { file_path: 'docs/usage.md' }), null);
});

test('the Warrior is blocked outside the perimeter, in .party/, outside the project, and with no open stage', () => {
  assert.match(pre('warrior', 'Edit', { file_path: 'src/other.js' }).reason, /NEEDS_PERIMETER/);
  assert.match(pre('warrior', 'Write', { file_path: '.party/HANDOFF.md' }).reason, /belongs to the Mage/);
  assert.match(pre('warrior', 'Write', { file_path: '/etc/hosts' }).reason, /outside the project/);
  assert.match(pre('warrior', 'Edit', { file_path: 'src/query.js' }, null).reason, /No stage is open/);
  assert.match(pre('warrior', 'Edit', { file_path: 'src/query.js' }, { open: false }).reason, /No stage is open/);
});

test('manifests, lockfiles and migrations need an approved gate, even inside the perimeter', () => {
  const stage = { ...openStage, perimeter: ['**'] };
  assert.match(pre('warrior', 'Edit', { file_path: 'package.json' }, stage).reason, /NEEDS_GATE/);
  assert.match(pre('warrior', 'Edit', { file_path: 'api/requirements-dev.txt' }, stage).reason, /NEEDS_GATE/);
  assert.match(pre('warrior', 'Write', { file_path: 'db/migrations/001_init.sql' }, stage).reason, /NEEDS_GATE/);
  assert.equal(pre('warrior', 'Edit', { file_path: 'package.json' }, { ...stage, approved_gates: ['dependencies'] }), null);
  assert.equal(
    pre('warrior', 'Write', { file_path: 'prisma/schema.prisma' }, { ...stage, approved_gates: ['migrations'] }),
    null,
  );
});

test('read-only classes cannot use write tools at all', () => {
  for (const role of ['ranger', 'cleric', 'rogue', 'bard', 'paladin']) {
    assert.ok(denied(pre(role, 'Edit', { file_path: 'src/query.js' })), role);
  }
});

test('no party member commits, deletes, installs, awards XP or touches .party/ from the shell', () => {
  const commands = [
    'git commit -m "done"',
    'git -C . push origin main',
    'git reset --hard HEAD~1',
    'git checkout -- src/query.js',
    'git stash',
    'rm -rf src',
    'find . -name "*.tmp" -delete',
    'npm install zod',
    'pnpm add lodash',
    'pip install requests',
    'cargo add serde',
    'node skills/quest/scripts/xp.mjs award --from x.md',
    'cat .party/HANDOFF.md',
  ];
  for (const role of ['warrior', 'cleric', 'rogue', 'bard']) {
    for (const command of commands) {
      assert.ok(denied(pre(role, 'Bash', { command })), `${role}: ${command}`);
    }
  }
});

test('read-only classes may inspect and run tests, but not write through the shell', () => {
  const allowed = [
    'git diff abc123 -- src/query.js',
    'git log --oneline -15',
    'git status --porcelain',
    'npm test 2>&1',
    'node --test > /dev/null',
    'grep -rn "=>" src',
    "awk '$1 > 5' data.txt",
    'npm audit --omit=dev',
  ];
  for (const command of allowed) assert.equal(pre('cleric', 'Bash', { command }), null, command);

  const blocked = [
    'echo hacked > src/query.js',
    'cat a >> b',
    'sed -i "" s/a/b/ src/query.js',
    'cp src/query.js /tmp/x',
    'mv a b',
    'touch new.js',
    'npm test | tee out.log',
  ];
  for (const command of blocked) assert.ok(denied(pre('rogue', 'Bash', { command })), command);
});

test('the Warrior may redirect output and build, within the always-deny rules', () => {
  assert.equal(pre('warrior', 'Bash', { command: 'npm test > /tmp/test-output.txt' }), null);
  assert.equal(pre('warrior', 'Bash', { command: 'mkdir -p src/utils' }), null);
});

test('SubagentStop requires a verdict from the Cleric and the Rogue only', () => {
  const stop = (agent, extra) =>
    decide({ hook_event_name: 'SubagentStop', agent_type: `rpg-party:${agent}`, ...extra }, { projectDir: PROJECT, readStage: () => null });

  assert.ok(denied(stop('cleric', { last_assistant_message: '## Criteria\n- [x] C1' })));
  assert.equal(stop('cleric', { last_assistant_message: '## Blocking\n- (none)\n\nVERDICT: APPROVED' }), null);
  assert.equal(stop('rogue', { last_assistant_message: 'VERDICT: CHANGES_REQUESTED' }), null);
  assert.equal(stop('cleric', { last_assistant_message: 'no verdict', stop_hook_active: true }), null);
  assert.equal(stop('ranger', { last_assistant_message: 'STATUS: MAPPED' }), null);
  assert.equal(stop('cleric', {}), null);
});

test('glob, path and redirect helpers', () => {
  assert.ok(globToRegExp('src/*.js').test('src/a.js'));
  assert.ok(!globToRegExp('src/*.js').test('src/sub/a.js'));
  assert.ok(globToRegExp('src/**/*.js').test('src/a.js'));
  assert.ok(globToRegExp('src/**/*.js').test('src/x/y/a.js'));
  assert.ok(globToRegExp('src/file?.ts').test('src/file1.ts'));
  assert.ok(matchesPerimeter('docs/a/b.md', ['./docs/']));
  assert.equal(toProjectPath(PROJECT, '../outside.js'), null);
  assert.equal(toProjectPath(PROJECT, 'src/../src/a.js'), 'src/a.js');
  assert.equal(writesViaRedirect('npm test 2>&1 | head'), false);
  assert.equal(writesViaRedirect('echo "a > b"'), false);
  assert.equal(writesViaRedirect('echo a &> log.txt'), true);
});

test('formatOutput produces the documented hook JSON', () => {
  assert.equal(formatOutput(null), '');
  assert.deepEqual(JSON.parse(formatOutput({ event: 'PreToolUse', reason: 'nope' })), {
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'nope' },
  });
  assert.deepEqual(JSON.parse(formatOutput({ event: 'SubagentStop', reason: 'again' })), { decision: 'block', reason: 'again' });
});

test('the hook reads stdin, finds .party/stage.json in the project and fails open on bad input', () => {
  mkdirSync(join(PROJECT, '.party'), { recursive: true });
  writeFileSync(join(PROJECT, '.party', 'stage.json'), JSON.stringify(openStage));
  const env = { ...process.env, CLAUDE_PROJECT_DIR: PROJECT };
  const run = (input) => spawnSync('node', [GUARD], { input, env, encoding: 'utf8' });

  const inside = run(JSON.stringify({ hook_event_name: 'PreToolUse', agent_type: 'rpg-party:warrior', tool_name: 'Edit', tool_input: { file_path: 'src/query.js' } }));
  assert.equal(inside.status, 0);
  assert.equal(inside.stdout, '');

  const outside = run(JSON.stringify({ hook_event_name: 'PreToolUse', agent_type: 'rpg-party:warrior', tool_name: 'Edit', tool_input: { file_path: 'src/app.js' } }));
  assert.equal(outside.status, 0);
  assert.equal(JSON.parse(outside.stdout).hookSpecificOutput.permissionDecision, 'deny');

  const garbage = run('not json');
  assert.equal(garbage.status, 0);
  assert.equal(garbage.stdout, '');
});
