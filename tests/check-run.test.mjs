import { test } from 'node:test';
import assert from 'node:assert/strict';

import { dispatches, parseStream, partyChecks, setupCommands, toolsByRole } from './check-run.mjs';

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
