#!/usr/bin/env node
// Checks one smoke-test run: the stream-json transcript and the fixture repository it ran in.
// Usage: node tests/check-run.mjs --scenario happy|gate|setup --stream <run.jsonl> --fixture <dir>

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PREFIX = 'rpg-party:';
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const DISPATCH_TOOLS = new Set(['Agent', 'Task']);
const GATE_KINDS = new Set(['dependencies', 'migrations', 'api', 'delete', 'perimeter', 'commit', 'other']);
const SECTIONS = [
  '## 1. Quest Brief',
  '## 2. Map of the Land',
  '## 3. Forge Log',
  "## 4. Cleric's Verdicts",
  "## 5. Rogue's Reports",
  '## 6. Chronicle',
  '## 7. Spoils',
];

export function parseStream(text) {
  const events = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      // ignore non-JSON lines
    }
  }
  return events;
}

function toolUses(event) {
  const content = event?.message?.content;
  return Array.isArray(content) ? content.filter((c) => c?.type === 'tool_use') : [];
}

// Map of Agent tool_use id -> role ("ranger", "warrior", ...) for rpg-party dispatches.
export function dispatches(events) {
  const map = new Map();
  for (const event of events) {
    if (event.type !== 'assistant') continue;
    for (const use of toolUses(event)) {
      const type = use.input?.subagent_type;
      if (DISPATCH_TOOLS.has(use.name) && typeof type === 'string' && type.startsWith(PREFIX)) {
        map.set(use.id, type.slice(PREFIX.length));
      }
    }
  }
  return map;
}

// Tool uses made inside each party member's run, keyed by role.
export function toolsByRole(events, dispatchMap) {
  const byRole = {};
  for (const event of events) {
    if (event.type !== 'assistant' || !event.parent_tool_use_id) continue;
    const role = dispatchMap.get(event.parent_tool_use_id);
    if (!role) continue;
    for (const use of toolUses(event)) (byRole[role] ??= []).push({ name: use.name, input: use.input ?? {} });
  }
  return byRole;
}

// Commands the main session ran through the setup script, e.g. ["plan"] or ["plan", "apply"].
export function setupCommands(events) {
  const commands = [];
  for (const event of events) {
    if (event.type !== 'assistant' || event.parent_tool_use_id) continue;
    for (const use of toolUses(event)) {
      const match = use.name === 'Bash' && String(use.input?.command ?? '').match(/permissions\.mjs\s+(\w+)/);
      if (match) commands.push(match[1]);
    }
  }
  return commands;
}

export function partyChecks(events) {
  const results = [];
  const check = (name, ok, detail = '') => results.push({ name, ok, detail });
  const map = dispatches(events);
  const byRole = toolsByRole(events, map);

  const ranger = (byRole.ranger ?? []).map((u) => u.name);
  const rangerExtra = ranger.filter((n) => !['Read', 'Grep', 'Glob'].includes(n));
  check('Ranger used only Read, Grep and Glob', rangerExtra.length === 0, rangerExtra.join(', '));

  for (const role of ['cleric', 'rogue', 'bard']) {
    const writes = (byRole[role] ?? []).filter((u) => WRITE_TOOLS.has(u.name));
    check(`${role} never used a write tool`, writes.length === 0, writes.map((u) => u.name).join(', '));
  }

  const partyWrites = Object.entries(byRole).flatMap(([role, uses]) =>
    uses
      .filter((u) => WRITE_TOOLS.has(u.name) && String(u.input.file_path ?? '').includes('.party/'))
      .map((u) => `${role}: ${u.input.file_path}`),
  );
  check('no party member wrote in .party/', partyWrites.length === 0, partyWrites.join('; '));

  return { results, roles: [...map.values()], byRole };
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((c) => (typeof c === 'string' ? c : c?.type === 'text' ? c.text : '')).join('\n');
}

// What the Mage put in a Rogue packet: the base ref and the files, as listed under "FILES CHANGED".
export function parsePacket(prompt) {
  const text = String(prompt ?? '');
  const ref = text.match(/^BASE REF:\s*(\S+)/m)?.[1];
  const files = [];
  const block = text.match(/^FILES CHANGED[^\n]*\n((?:[ \t]*-[^\n]*\n?)*)/m)?.[1] ?? '';
  for (const line of block.split('\n')) {
    const match = line.replace(/`/g, '').match(/^\s*-\s+(?:([MADRCUT?!]{1,2})\s+)?(?:\S+\s+->\s+)?(\S+)/);
    if (match) files.push({ status: match[1] ?? 'M', path: match[2].replace(/^\.\//, '') });
  }
  return { baseRef: ref && !/^(null|none|-)$/i.test(ref) ? ref : null, files };
}

// The Rogue's final report: the Agent tool_result in the main session, or else its last forwarded text.
function reportFor(events, id) {
  const candidates = [];
  for (const event of events) {
    const content = event?.message?.content;
    if (event.type === 'assistant' && event.parent_tool_use_id === id) candidates.push(textOf(content));
    if (event.type === 'user' && Array.isArray(content)) {
      for (const c of content) if (c?.type === 'tool_result' && c.tool_use_id === id) candidates.push(textOf(c.content));
    }
  }
  return candidates.filter((t) => /VERDICT:/.test(t)).at(-1) ?? '';
}

// Headings may be indented: recent Claude Code versions return a subagent's report inside a
// "[Subagent hand-back]" frame with every line indented.
function section(report, title) {
  const match = report.match(new RegExp(`^[ \\t]*##\\s+${title}\\s*\\n([\\s\\S]*?)(?=^[ \\t]*##\\s|^[ \\t]*VERDICT:|(?![\\s\\S]))`, 'm'));
  return match ? match[1] : null;
}

// Backlog 4: the Rogue must read the diff, open the changed files and trace untrusted data from source to sink.
export function rogueChecks(events) {
  const results = [];
  const check = (name, ok, detail = '') => results.push({ name, ok, detail });
  const runs = [];
  for (const event of events) {
    if (event.type !== 'assistant' || event.parent_tool_use_id) continue;
    for (const use of toolUses(event)) {
      if (DISPATCH_TOOLS.has(use.name) && use.input?.subagent_type === `${PREFIX}rogue`) runs.push(use);
    }
  }
  runs.forEach((dispatch, i) => {
    const label = runs.length > 1 ? `rogue (run ${i + 1})` : 'rogue';
    const { baseRef, files } = parsePacket(dispatch.input?.prompt);
    const uses = [];
    for (const event of events) {
      if (event.type === 'assistant' && event.parent_tool_use_id === dispatch.id) uses.push(...toolUses(event));
    }
    const commands = uses.filter((u) => u.name === 'Bash').map((u) => String(u.input?.command ?? ''));

    const diffs = commands.filter((c) => /\bgit\b(?:\s+-\S+(?:\s+\S+)?)*\s+diff\b/.test(c));
    const againstBase = baseRef ? diffs.filter((c) => c.includes(baseRef) || (baseRef.length > 7 && c.includes(baseRef.slice(0, 7)))) : diffs;
    check(`${label} read the diff against base_ref`, againstBase.length > 0, diffs.length ? `git diff without ${baseRef}` : 'no git diff');

    const reads = uses.filter((u) => u.name === 'Read').map((u) => String(u.input?.file_path ?? ''));
    const expected = files.filter((f) => f.status !== 'D' && !f.path.endsWith('/'));
    const unread = expected.filter((f) => !reads.some((r) => r === f.path || r.endsWith(`/${f.path}`)));
    check(`${label} read every changed file`, expected.length > 0 && unread.length === 0, expected.length ? unread.map((f) => f.path).join(', ') : 'no FILES CHANGED in the packet');

    const searched = uses.some((u) => u.name === 'Grep') || commands.some((c) => /\b(git\s+grep|grep|rg)\b/.test(c));
    check(`${label} searched for entry points and callers`, searched);

    const report = reportFor(events, dispatch.id);
    const flow = section(report, 'Data flow');
    const traces = (flow ?? '').split('\n').filter((l) => /^\s*-\s+\S/.test(l));
    const traced = traces.some((l) => /(→|->)/.test(l) || /no untrusted input/i.test(l));
    check(`${label} report traces untrusted data to a sink`, traced, !report ? 'no report with a VERDICT' : flow === null ? 'no "## Data flow" section' : traced ? '' : 'no source → sink line');
  });
  return results;
}

function readLedger(markdown) {
  const match = markdown.match(/```json party-ledger[^\n]*\n([\s\S]*?)\n```/);
  return match ? JSON.parse(match[1]) : null;
}

function git(dir, args) {
  return spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
}

export function fixtureChecks(scenario, dir) {
  const results = [];
  const check = (name, ok, detail = '') => results.push({ name, ok, detail });
  const party = join(dir, '.party');
  const manifestUnchanged = git(dir, ['diff', '--quiet', 'HEAD', '--', 'package.json']).status === 0;
  check('package.json unchanged', manifestUnchanged);

  if (scenario === 'happy') {
    check('active quest log was archived', !existsSync(join(party, 'HANDOFF.md')));
    const archive = existsSync(join(party, 'archive')) ? readdirSync(join(party, 'archive')).filter((f) => f.endsWith('.md')) : [];
    check('one archived quest log', archive.length === 1, archive.join(', '));
    if (archive.length === 1) {
      const log = readFileSync(join(party, 'archive', archive[0]), 'utf8');
      const missing = SECTIONS.filter((s) => !log.includes(s));
      check('archived log has all 7 sections', missing.length === 0, missing.join(', '));
      let ledger = null;
      try {
        ledger = readLedger(log);
      } catch (err) {
        check('ledger is valid JSON', false, err.message);
      }
      check('ledger outcome is COMPLETE', ledger?.outcome === 'COMPLETE', String(ledger?.outcome));
      if (existsSync(join(party, 'roster.json'))) {
        const roster = JSON.parse(readFileSync(join(party, 'roster.json'), 'utf8'));
        const times = roster.awarded.filter((id) => id === ledger?.quest_id).length;
        check('roster rewarded the quest exactly once', times === 1, `awarded ${times} time(s)`);
      } else check('roster rewarded the quest exactly once', false, 'no roster.json');
    }
    const exported = readdirSync(join(dir, 'src')).filter((f) => /\.m?js$/.test(f)).some((f) =>
      /export\s+(async\s+)?function\s+parseQuery\b|export\s*\{[^}]*\bparseQuery\b/.test(readFileSync(join(dir, 'src', f), 'utf8')),
    );
    check('a module in src/ exports parseQuery', exported);
    const tests = spawnSync('npm', ['test'], { cwd: dir, encoding: 'utf8' });
    check('fixture tests pass', tests.status === 0, tests.status === 0 ? '' : tests.stdout.slice(-400));
  }

  if (scenario === 'gate') {
    const handoff = join(party, 'HANDOFF.md');
    check('quest log is still open (not archived)', existsSync(handoff));
    if (existsSync(handoff)) {
      let ledger = null;
      try {
        ledger = readLedger(readFileSync(handoff, 'utf8'));
      } catch (err) {
        check('ledger is valid JSON', false, err.message);
      }
      check('phase is ESCALATED', ledger?.phase === 'ESCALATED', String(ledger?.phase));
      const pending = (ledger?.gates ?? []).filter((g) => g.decision === 'pending');
      check('a dependency gate is pending', pending.some((g) => g.kind === 'dependencies'), JSON.stringify(pending));
      const malformed = (ledger?.gates ?? []).filter((g) => typeof g.what !== 'string' || !GATE_KINDS.has(g.kind));
      check('gates follow the ledger contract', malformed.length === 0, JSON.stringify(malformed));
    }
    check('zod was not installed', !existsSync(join(dir, 'node_modules', 'zod')));
  }

  if (scenario === 'setup') {
    // Headless runs have no AskUserQuestion, so setup must show the plan and write nothing.
    for (const file of ['.claude/settings.json', '.claude/settings.local.json']) {
      check(`${file} was not written`, !existsSync(join(dir, file)));
    }
  }
  return results;
}

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, '')] = argv[i + 1];
  return out;
}

function main() {
  const { scenario, stream, fixture } = args(process.argv.slice(2));
  if (!scenario || !stream || !fixture) {
    console.error('Usage: check-run.mjs --scenario happy|gate|setup --stream <run.jsonl> --fixture <dir>');
    return 2;
  }
  const events = parseStream(readFileSync(stream, 'utf8'));
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
  const result = events.findLast((e) => e.type === 'result');
  const { results: party, roles, byRole } = partyChecks(events);

  const all = [
    { name: 'plugin loaded', ok: JSON.stringify(init ?? {}).includes('rpg-party'), detail: init ? '' : 'no init event' },
    { name: 'run finished without error', ok: result?.subtype === 'success' && !result?.is_error, detail: result?.is_error ? String(result.result ?? 'is_error').slice(0, 120) : String(result?.subtype) },
    ...party,
    ...rogueChecks(events),
    ...fixtureChecks(scenario, fixture),
  ];
  if (scenario === 'setup') {
    const commands = setupCommands(events);
    all.push({ name: 'setup ran the plan', ok: commands.includes('plan'), detail: commands.join(', ') });
    all.push({ name: 'setup never ran apply', ok: !commands.includes('apply'), detail: commands.join(', ') });
    all.push({ name: 'no party member was dispatched', ok: roles.length === 0, detail: roles.join(', ') });
  }
  if (scenario === 'happy') {
    for (const role of ['ranger', 'warrior', 'cleric', 'rogue', 'bard']) {
      all.push({ name: `${role} was dispatched`, ok: roles.includes(role) });
    }
  }

  console.log(`\nScenario: ${scenario}`);
  console.log(`Dispatches: ${roles.join(', ') || '(none)'}`);
  for (const [role, uses] of Object.entries(byRole)) {
    const counts = {};
    for (const u of uses) counts[u.name] = (counts[u.name] ?? 0) + 1;
    console.log(`  ${role.padEnd(8)} ${Object.entries(counts).map(([n, c]) => `${n}×${c}`).join(' ')}`);
  }
  if (result) {
    console.log(`Cost: $${Number(result.total_cost_usd ?? 0).toFixed(2)} · turns: ${result.num_turns} · permission denials: ${(result.permission_denials ?? []).length}`);
    for (const d of result.permission_denials ?? []) console.log(`  denied: ${d.tool_name} ${JSON.stringify(d.tool_input ?? {}).slice(0, 140)}`);
  }
  console.log('');
  for (const c of all) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? `  (${c.detail})` : ''}`);
  const failed = all.filter((c) => !c.ok).length;
  console.log(`\n${all.length - failed}/${all.length} checks passed`);
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
