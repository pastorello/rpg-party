#!/usr/bin/env node
// rpg-party guard hook.
//
// PreToolUse: enforces role boundaries for party subagents.
//   - only the Warrior edits files, only inside the open stage perimeter,
//     never in .party/, and never manifests, lockfiles or migrations without an approved gate;
//   - no party member commits, pushes, resets, deletes, installs packages or awards XP;
//   - read-only classes (Ranger, Cleric, Rogue, Bard) get a best-effort shell write filter.
// SubagentStop: the Cleric and the Rogue must end their report with a VERDICT line.
//
// Tool calls that do not come from an rpg-party subagent are left alone. Any internal
// error lets the call through (hooks fail open), so this is a guardrail, not a sandbox.

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const PREFIX = 'rpg-party:';
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const VERDICT_ROLES = new Set(['cleric', 'rogue']);

const MANIFEST_FILES = new Set([
  'package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  'yarn.lock', 'bun.lock', 'bun.lockb', 'pyproject.toml', 'poetry.lock', 'Pipfile', 'Pipfile.lock',
  'uv.lock', 'setup.py', 'setup.cfg', 'Gemfile', 'Gemfile.lock', 'go.mod', 'go.sum', 'Cargo.toml',
  'Cargo.lock', 'composer.json', 'composer.lock', 'pom.xml', 'build.gradle', 'build.gradle.kts',
  'Package.swift', 'Package.resolved', 'pubspec.yaml', 'pubspec.lock', 'mix.exs', 'mix.lock',
]);
const MANIFEST_PATTERN = /^requirements[^/]*\.txt$|\.csproj$/;
const MIGRATION_PATTERN = /(^|\/)(migrations?|migrate)\/|(^|\/)schema\.prisma$|(^|\/)db\/schema\.(rb|sql)$/;

const GIT_MUTATING =
  /\bgit\b(?:\s+-[cC]\s+\S+)*\s+(commit|push|pull|merge|rebase|reset|checkout|switch|restore|clean|stash|tag|cherry-pick|revert|am|apply|rm|mv|worktree|config|branch\s+-[dDmM])\b/;

const ALWAYS_DENY = [
  [GIT_MUTATING, 'git commands that change history, branches, the index or config belong to the Mage and the Guildmaster'],
  [/(^|[\s;&|(`])(rm|rmdir|unlink)\s|\s-delete\b/, 'deleting files is a gate for the Guildmaster'],
  [/\b(npm|pnpm|yarn|bun)\s+(i|install|add|remove|rm|uninstall|un|update|up|upgrade|link|ci)\b/, 'installing or changing packages is a gate for the Guildmaster'],
  [/\bpip3?\s+(install|uninstall)\b|\bpython3?\s+-m\s+pip\s+(install|uninstall)\b|\buv\s+(add|remove|sync|pip\s+install)\b|\bpoetry\s+(add|remove|install|update)\b/, 'installing or changing packages is a gate for the Guildmaster'],
  [/\b(cargo\s+(add|remove|install)|go\s+(get|install)|gem\s+install|bundle\s+(add|install|update)|composer\s+(require|remove|install|update)|brew\s+(install|uninstall|upgrade))\b/, 'installing or changing packages is a gate for the Guildmaster'],
  [/xp\.mjs/, 'only the Mage awards XP'],
  [/(^|[\s'"=/<>])\.party(\/|\s|$|['"])/, '.party/ belongs to the Mage; everything you need is in your packet'],
];

const READ_ONLY_DENY = [
  [/(^|[\s;&|(`])(mv|cp|touch|mkdir|truncate|dd|ln|chmod|chown|install|patch)\s/, 'this class is read-only: no file changes'],
  [/\bsed\s+(-[a-zA-Z]*i|--in-place)|\bperl\s+-[a-zA-Z]*i/, 'this class is read-only: no in-place edits'],
  [/\btee\b/, 'this class is read-only: no writing files with tee'],
];

const NAMES = { ranger: 'Ranger', warrior: 'Warrior', cleric: 'Cleric', rogue: 'Rogue', bard: 'Bard' };
const nameOf = (role) => NAMES[role] ?? role;

export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') {
        i++;
        re += '(?:.*/)?';
      } else re += '.*';
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

export function matchesPerimeter(rel, perimeter) {
  return perimeter.some((raw) => {
    const glob = String(raw).replace(/^\.\//, '');
    if (glob.endsWith('/')) return rel.startsWith(glob);
    return globToRegExp(glob).test(rel);
  });
}

// realpath for paths that may not exist yet: resolve the nearest existing ancestor.
function realish(p) {
  let current = p;
  const rest = [];
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) return p;
    rest.unshift(basename(current));
    current = parent;
  }
  return join(realpathSync(current), ...rest);
}

export function toProjectPath(projectDir, filePath) {
  const root = realish(resolve(projectDir));
  const abs = realish(isAbsolute(filePath) ? resolve(filePath) : resolve(root, filePath));
  const rel = relative(root, abs);
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
  return rel.split(sep).join('/');
}

function isManifest(rel) {
  const file = rel.split('/').pop();
  return MANIFEST_FILES.has(file) || MANIFEST_PATTERN.test(file);
}

export function writesViaRedirect(command) {
  const unquoted = command.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''");
  for (const m of unquoted.matchAll(/(?<![-=<])>{1,2}\|?\s*(&\d+|&-|[^\s;|&()<>]*)/g)) {
    const target = m[1];
    if (target.startsWith('&')) continue;
    if (target === '/dev/null' || target === '/dev/stdout' || target === '/dev/stderr') continue;
    return true;
  }
  return false;
}

function decideWrite(role, filePath, projectDir, readStage) {
  if (role !== 'warrior') return `The ${nameOf(role)} is read-only: only the Warrior edits files.`;
  if (!filePath) return 'No file path given.';
  const rel = toProjectPath(projectDir, filePath);
  if (rel === null) return `${filePath} is outside the project.`;
  if (rel === '.party' || rel.startsWith('.party/')) return '.party/ belongs to the Mage: party members never write the quest log or the stage file.';
  const stage = readStage();
  if (!stage || stage.open !== true || !Array.isArray(stage.perimeter)) {
    return 'No stage is open. The Mage must open a stage in .party/stage.json before the Warrior forges.';
  }
  const gates = new Set(Array.isArray(stage.approved_gates) ? stage.approved_gates : []);
  if (isManifest(rel) && !gates.has('dependencies')) {
    return `${rel} is a package manifest or lockfile, and dependency changes are a gate. Stop and report STATUS: NEEDS_GATE.`;
  }
  if (MIGRATION_PATTERN.test(rel) && !gates.has('migrations')) {
    return `${rel} is a schema or migration file, and that is a gate. Stop and report STATUS: NEEDS_GATE.`;
  }
  if (!matchesPerimeter(rel, stage.perimeter)) {
    return `${rel} is outside the perimeter of stage ${stage.stage} (${stage.perimeter.join(', ')}). Stop and report STATUS: NEEDS_PERIMETER.`;
  }
  return null;
}

function decideBash(role, command) {
  for (const [re, why] of ALWAYS_DENY) {
    if (re.test(command)) return `Blocked for the ${nameOf(role)}: ${why}.`;
  }
  if (role === 'warrior') return null;
  for (const [re, why] of READ_ONLY_DENY) {
    if (re.test(command)) return `Blocked for the ${nameOf(role)}: ${why}.`;
  }
  if (writesViaRedirect(command)) return `Blocked for the ${nameOf(role)}: this class is read-only, so no output redirection into files.`;
  return null;
}

function decideStop(role, input) {
  if (!VERDICT_ROLES.has(role) || input.stop_hook_active) return null;
  const msg = input.last_assistant_message;
  if (msg == null) return null;
  const text = typeof msg === 'string' ? msg : JSON.stringify(msg);
  if (/\bVERDICT:\s*(APPROVED|CHANGES_REQUESTED)\b/.test(text)) return null;
  return 'Your report is missing its verdict. Finish the report in your required format and end it with a line `VERDICT: APPROVED` or `VERDICT: CHANGES_REQUESTED`.';
}

// Returns null to let the call through, or { event, reason } to deny/block it.
export function decide(input, { projectDir, readStage }) {
  const agentType = input?.agent_type;
  if (typeof agentType !== 'string' || !agentType.startsWith(PREFIX)) return null;
  const role = agentType.slice(PREFIX.length);
  const event = input.hook_event_name;

  if (event === 'SubagentStop') {
    const reason = decideStop(role, input);
    return reason ? { event, reason } : null;
  }
  if (event !== 'PreToolUse') return null;

  const toolInput = input.tool_input ?? {};
  let reason = null;
  if (WRITE_TOOLS.has(input.tool_name)) {
    reason = decideWrite(role, toolInput.file_path ?? toolInput.notebook_path, projectDir, readStage);
  } else if (input.tool_name === 'Bash') {
    reason = decideBash(role, String(toolInput.command ?? ''));
  }
  return reason ? { event, reason } : null;
}

export function formatOutput(decision) {
  if (!decision) return '';
  if (decision.event === 'SubagentStop') return JSON.stringify({ decision: 'block', reason: decision.reason });
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: decision.reason,
    },
  });
}

function stageReader(projectDir) {
  return () => {
    try {
      return JSON.parse(readFileSync(join(projectDir, '.party', 'stage.json'), 'utf8'));
    } catch {
      return null;
    }
  };
}

function run() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return;
  }
  const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const out = formatOutput(decide(input, { projectDir, readStage: stageReader(projectDir) }));
  if (out) process.stdout.write(`${out}\n`);
}

if (process.argv[1] && realish(resolve(process.argv[1])) === realish(fileURLToPath(import.meta.url))) {
  try {
    run();
  } catch {
    // fail open: a broken guard must never wedge the session
  }
}
