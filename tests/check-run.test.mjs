import { test } from 'node:test';
import assert from 'node:assert/strict';

import { dispatches, parsePacket, parseStream, partyChecks, rogueChecks, setupCommands, toolsByRole } from './check-run.mjs';

// A synthetic stream in the shape `claude -p --output-format stream-json --forward-subagent-text` emits:
// the main session's tool_use for Agent, then the subagent's own messages tagged with parent_tool_use_id.
const lines = [
  { type: 'system', subtype: 'init', plugins: [{ name: 'rpg-party' }] },
  {
    type: 'assistant',
    parent_tool_use_id: null,
    message: { content: [{ type: 'tool_use', id: 'toolu_r', name: 'Agent', input: { subagent_type: 'rpg-party:ranger' } }] },
  },
  {
    type: 'assistant',
    parent_tool_use_id: 'toolu_r',
    message: { content: [{ type: 'tool_use', id: 'x1', name: 'Grep', input: { pattern: 'query' } }] },
  },
  {
    type: 'assistant',
    parent_tool_use_id: null,
    message: { content: [{ type: 'tool_use', id: 'toolu_c', name: 'Agent', input: { subagent_type: 'rpg-party:cleric' } }] },
  },
  {
    type: 'assistant',
    parent_tool_use_id: 'toolu_c',
    message: { content: [{ type: 'tool_use', id: 'x2', name: 'Write', input: { file_path: '.party/HANDOFF.md' } }] },
  },
  'not json at all',
  { type: 'result', subtype: 'success', total_cost_usd: 1.23, num_turns: 9 },
];
const stream = lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n');

test('parseStream skips non-JSON lines', () => {
  assert.equal(parseStream(stream).length, 6);
});

test('dispatches and toolsByRole attribute subagent tool uses to their class', () => {
  const events = parseStream(stream);
  const map = dispatches(events);
  assert.deepEqual([...map.values()], ['ranger', 'cleric']);
  const byRole = toolsByRole(events, map);
  assert.deepEqual(byRole.ranger.map((u) => u.name), ['Grep']);
  assert.deepEqual(byRole.cleric.map((u) => u.name), ['Write']);
});

test('partyChecks flags a reviewer that writes, and a write into .party/', () => {
  const { results } = partyChecks(parseStream(stream));
  const byName = Object.fromEntries(results.map((r) => [r.name, r.ok]));
  assert.equal(byName['Ranger used only Read, Grep and Glob'], true);
  assert.equal(byName['cleric never used a write tool'], false);
  assert.equal(byName['no party member wrote in .party/'], false);
});

test('setupCommands lists the setup script commands the main session ran', () => {
  const events = [
    { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: '/p/skills/setup/scripts/permissions.mjs plan' } }] } },
    { type: 'assistant', parent_tool_use_id: 'toolu_x', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'permissions.mjs apply' } }] } },
    { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node /p/permissions.mjs apply --only shared' } }] } },
  ];
  assert.deepEqual(setupCommands(events), ['plan', 'apply']);
});

const BASE = '0123456789abcdef0123456789abcdef01234567';
const roguePacket = [
  'QUEST: q-1',
  'ROLE: Security review of stage S1. Static only; do not run tests.',
  `BASE REF: ${BASE}`,
  'FILES CHANGED (computed from git by the Mage):',
  '- M src/index.js',
  '- ?? src/query.js   (new: read in full)',
  '- `?? test/query.test.js`',
  '- D src/old.js',
  "RANGER'S SECURITY NOTES: none",
].join('\n');

const goodReport = [
  '## Attack surface',
  '- parseQuery(input), exported from src/index.js',
  '',
  '## Data flow',
  '- D1 `parseQuery(input)` → `decodeURIComponent` → `result[key]`: dangerous keys dropped',
  '',
  '## Findings',
  '- (none)',
  '',
  'VERDICT: APPROVED',
].join('\n');

function rogueRun({ tools, report, packet = roguePacket, viaToolResult = false }) {
  const events = [
    { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 'toolu_g', name: 'Agent', input: { subagent_type: 'rpg-party:rogue', prompt: packet } }] } },
    ...tools.map((t, i) => ({ type: 'assistant', parent_tool_use_id: 'toolu_g', message: { content: [{ type: 'tool_use', id: `g${i}`, name: t[0], input: t[1] }] } })),
  ];
  if (viaToolResult) events.push({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_g', content: [{ type: 'text', text: report }] }] } });
  else events.push({ type: 'assistant', parent_tool_use_id: 'toolu_g', message: { content: [{ type: 'text', text: report }] } });
  return Object.fromEntries(rogueChecks(events).map((r) => [r.name, r]));
}

const thorough = [
  ['Bash', { command: `git diff ${BASE} -- src/index.js src/old.js` }],
  ['Read', { file_path: '/tmp/fixture/src/index.js' }],
  ['Read', { file_path: '/tmp/fixture/src/query.js' }],
  ['Read', { file_path: '/tmp/fixture/test/query.test.js' }],
  ['Grep', { pattern: 'parseQuery' }],
];

test('parsePacket reads the base ref and the changed files, with or without backticks', () => {
  const { baseRef, files } = parsePacket(roguePacket);
  assert.equal(baseRef, BASE);
  assert.deepEqual(files.map((f) => `${f.status} ${f.path}`), ['M src/index.js', '?? src/query.js', '?? test/query.test.js', 'D src/old.js']);
  assert.equal(parsePacket('BASE REF: null\nFILES CHANGED: none').baseRef, null);
});

test('rogueChecks passes a Rogue that diffs, reads, searches and traces', () => {
  const checks = rogueRun({ tools: thorough, report: goodReport });
  for (const c of Object.values(checks)) assert.equal(c.ok, true, `${c.name}: ${c.detail}`);
  assert.equal(Object.keys(checks).length, 4);
});

test('rogueChecks finds the report in the Agent tool_result too', () => {
  const checks = rogueRun({ tools: thorough, report: goodReport, viaToolResult: true });
  assert.equal(checks['rogue report traces untrusted data to a sink'].ok, true);
});

test('rogueChecks reads an indented report, as returned inside a subagent hand-back frame', () => {
  const framed = ['[Subagent hand-back]', ...goodReport.split('\n').map((l) => (l ? `  ${l}` : l))].join('\n');
  const checks = rogueRun({ tools: thorough, report: framed, viaToolResult: true });
  assert.equal(checks['rogue report traces untrusted data to a sink'].ok, true, checks['rogue report traces untrusted data to a sink'].detail);
});

test('rogueChecks fails the shallow Rogue from the v0.1.0 happy run (two Reads, no diff)', () => {
  const checks = rogueRun({
    tools: [['Read', { file_path: '/tmp/fixture/src/query.js' }], ['Read', { file_path: '/tmp/fixture/test/query.test.js' }]],
    report: '## Attack surface\n- parseQuery\n\n## Findings\n- (none)\n\nVERDICT: APPROVED',
  });
  assert.equal(checks['rogue read the diff against base_ref'].ok, false);
  assert.equal(checks['rogue read every changed file'].ok, false);
  assert.match(checks['rogue read every changed file'].detail, /src\/index\.js/);
  assert.doesNotMatch(checks['rogue read every changed file'].detail, /old\.js/);
  assert.equal(checks['rogue searched for entry points and callers'].ok, false);
  assert.equal(checks['rogue report traces untrusted data to a sink'].ok, false);
  assert.match(checks['rogue report traces untrusted data to a sink'].detail, /Data flow/);
});

test('rogueChecks wants the diff against the packet base ref, and a source → sink line', () => {
  const tools = [['Bash', { command: 'git diff HEAD' }], ...thorough.slice(1)];
  const report = goodReport.replace(/- D1 .*/, '- looked fine');
  const checks = rogueRun({ tools, report });
  assert.equal(checks['rogue read the diff against base_ref'].ok, false);
  assert.equal(checks['rogue report traces untrusted data to a sink'].ok, false);
  const shortSha = rogueRun({ tools: [['Bash', { command: `git -C /tmp/f diff ${BASE.slice(0, 7)}` }], ...thorough.slice(1)], report: goodReport });
  assert.equal(shortSha['rogue read the diff against base_ref'].ok, true);
});

test('rogueChecks accepts an explicit "no untrusted input" trace and a grep through the shell', () => {
  const tools = [...thorough.slice(0, 4), ['Bash', { command: 'git grep -n parseQuery' }]];
  const report = goodReport.replace(/- D1 .*/, '- (no untrusted input: called only with constants)');
  const checks = rogueRun({ tools, report });
  assert.equal(checks['rogue searched for entry points and callers'].ok, true);
  assert.equal(checks['rogue report traces untrusted data to a sink'].ok, true);
});

test('rogueChecks checks nothing when the Rogue was not summoned', () => {
  assert.deepEqual(rogueChecks(parseStream(stream)), []);
});
