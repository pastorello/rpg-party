#!/usr/bin/env node
// rpg-party setup: recommended permission rules for a project.
// Plans and applies `permissions.allow` rules so that interactive quests prompt less:
//   - .claude/settings.json (shared, meant to be committed): the test command and read-only git;
//   - .claude/settings.local.json (personal): the XP script, whose absolute path is machine-specific.
// It only ever adds allow rules (and replaces its own stale XP rules). It never touches deny or ask
// rules, never adds a rule that a deny or ask rule names, and never writes during `plan`.
//
// Usage:
//   permissions.mjs plan  [--test "<command>"] [--only shared|local] [--project <dir>]
//   permissions.mjs apply [--test "<command>"] [--only shared|local] [--project <dir>]

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const GIT_READ_ONLY = ['status', 'diff', 'log', 'show', 'rev-parse', 'ls-files', 'check-ignore'];
export const SHARED_FILE = '.claude/settings.json';
export const LOCAL_FILE = '.claude/settings.local.json';

const NPM_DEFAULT_TEST = /no test specified/;
const UNSAFE_COMMAND = /[;&|<>`$*\n\r\\]|^\s|\s$/;
const XP_SUFFIX = '/skills/quest/scripts/xp.mjs *)';

export function defaultXpScript() {
  const here = dirname(fileURLToPath(import.meta.url));
  const script = resolve(here, '../../quest/scripts/xp.mjs');
  try {
    return realpathSync(script);
  } catch {
    return script;
  }
}

function readJsonIfExists(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

// Works out the project's test command from its files. Returns { command, source } or null.
export function detectTestCommand(root) {
  const has = (f) => existsSync(join(root, f));
  const pkg = readJsonIfExists(join(root, 'package.json'));
  const script = pkg?.scripts?.test;
  if (typeof script === 'string' && script.trim() && !NPM_DEFAULT_TEST.test(script)) {
    const runner = has('pnpm-lock.yaml') ? 'pnpm test'
      : has('yarn.lock') ? 'yarn test'
      : has('bun.lock') || has('bun.lockb') ? 'bun run test'
      : 'npm test';
    return { command: runner, source: 'package.json scripts.test' };
  }
  if (has('Cargo.toml')) return { command: 'cargo test', source: 'Cargo.toml' };
  if (has('go.mod')) return { command: 'go test', source: 'go.mod' };
  if (has('mix.exs')) return { command: 'mix test', source: 'mix.exs' };
  if (has('gradlew')) return { command: './gradlew test', source: 'gradlew' };
  if (has('pom.xml')) return { command: 'mvn test', source: 'pom.xml' };
  const pyConfig = ['pytest.ini', 'pyproject.toml', 'setup.cfg', 'tox.ini'].find((f) => {
    if (!has(f)) return false;
    return f === 'pytest.ini' || /pytest/.test(readFileSync(join(root, f), 'utf8'));
  });
  if (pyConfig) return { command: 'pytest', source: pyConfig };
  for (const f of ['Makefile', 'makefile', 'GNUmakefile']) {
    if (has(f) && /^test\s*:/m.test(readFileSync(join(root, f), 'utf8'))) return { command: 'make test', source: f };
  }
  return null;
}

export function validateTestCommand(command) {
  if (typeof command !== 'string' || !command.trim()) throw new Error('--test needs a command, for example --test "npm test".');
  if (UNSAFE_COMMAND.test(command)) {
    throw new Error(`--test must be one plain command without shell operators, wildcards or variables: ${JSON.stringify(command)}`);
  }
  return command;
}

export function sharedRules(testCommand) {
  const rules = [];
  if (testCommand) rules.push(`Bash(${testCommand} *)`);
  for (const sub of GIT_READ_ONLY) rules.push(`Bash(git ${sub} *)`);
  return rules;
}

// An installed plugin lives in .../plugins/cache/<marketplace>/<plugin>/<version>/. The rule
// matches any version there, so it keeps working after an upgrade. Claude Code refuses a
// command whose path climbs out with "..", so the wildcard cannot reach a script elsewhere.
const CACHED_XP = /^(.*\/plugins\/cache\/[^/*]+\/[^/*]+\/)[^/*]+(\/skills\/quest\/scripts\/xp\.mjs)$/;

export function xpRulePath(xpScript) {
  const match = CACHED_XP.exec(xpScript);
  return match ? `${match[1]}*${match[2]}` : xpScript;
}

export function localRules(xpScript) {
  const path = xpRulePath(xpScript);
  return [`Bash(${path} *)`, `Bash(node ${path} *)`];
}

// An XP rule written by an earlier setup run for another copy or version of the plugin.
export function isStaleXpRule(rule, current) {
  return typeof rule === 'string' && rule.startsWith('Bash(') && rule.endsWith(XP_SUFFIX)
    && rule.includes('rpg-party') && !current.includes(rule);
}

function loadSettings(path) {
  if (!existsSync(path)) return { exists: false, settings: {} };
  const text = readFileSync(path, 'utf8');
  let settings;
  try {
    settings = text.trim() ? JSON.parse(text) : {};
  } catch (err) {
    throw new Error(`${path} is not valid JSON (${err.message}). Fix it or edit it by hand; nothing was written.`);
  }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new Error(`${path} does not hold a JSON object; nothing was written.`);
  }
  const perms = settings.permissions;
  if (perms !== undefined && (typeof perms !== 'object' || perms === null || Array.isArray(perms))) {
    throw new Error(`${path}: "permissions" is not an object; nothing was written.`);
  }
  for (const key of ['allow', 'deny', 'ask']) {
    if (perms?.[key] !== undefined && !Array.isArray(perms[key])) {
      throw new Error(`${path}: "permissions.${key}" is not an array; nothing was written.`);
    }
  }
  return { exists: true, settings };
}

// Plans the change to one settings file. Pure apart from reading the file.
export function planFile(path, wanted, { replaceStale = false } = {}) {
  const { exists, settings } = loadSettings(path);
  const allow = settings.permissions?.allow ?? [];
  const blocked = new Map();
  for (const key of ['deny', 'ask']) for (const r of settings.permissions?.[key] ?? []) blocked.set(r, key);

  const entries = [];
  const removed = replaceStale ? allow.filter((r) => isStaleXpRule(r, wanted)) : [];
  for (const r of removed) entries.push({ rule: r, status: 'remove', note: 'older rpg-party XP script path' });
  const added = [];
  for (const rule of wanted) {
    if (allow.includes(rule)) entries.push({ rule, status: 'present', note: 'already allowed' });
    else if (blocked.has(rule)) entries.push({ rule, status: 'skip', note: `listed in permissions.${blocked.get(rule)}; left alone` });
    else {
      entries.push({ rule, status: 'add' });
      added.push(rule);
    }
  }

  const newAllow = [...allow.filter((r) => !removed.includes(r)), ...added];
  const result = structuredClone(settings);
  result.permissions = { ...(result.permissions ?? {}), allow: newAllow };
  return { path, exists, entries, changed: added.length + removed.length > 0, result };
}

function gitRoot(cwd) {
  const out = spawnSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  return out.status === 0 ? out.stdout.trim() : null;
}

function isGitIgnored(root, rel) {
  return spawnSync('git', ['-C', root, 'check-ignore', '-q', rel]).status === 0;
}

export function buildPlan({ root, testCommand, only, xpScript = defaultXpScript(), inGit = true }) {
  let test = null;
  if (testCommand !== undefined) test = { command: validateTestCommand(testCommand), source: '--test' };
  else test = detectTestCommand(root);

  const files = [];
  if (only !== 'local') {
    files.push({ scope: 'shared', rel: SHARED_FILE, ...planFile(join(root, SHARED_FILE), sharedRules(test?.command)) });
  }
  if (only !== 'shared') {
    const plan = planFile(join(root, LOCAL_FILE), localRules(xpScript), { replaceStale: true });
    const warnIgnore = inGit && plan.changed && !isGitIgnored(root, LOCAL_FILE);
    files.push({ scope: 'local', rel: LOCAL_FILE, ...plan, warnIgnore });
  }
  return { root, test, files };
}

const MARK = { add: '+', remove: '-', present: '=', skip: '!' };
const SCOPE = {
  shared: 'shared with everyone who clones the repository; commit it if you want that',
  local: 'only you, on this machine',
};

export function renderPlan(plan, { applied = false } = {}) {
  const out = [];
  out.push(applied ? 'rpg-party setup: applied' : 'rpg-party setup: plan (nothing written yet)');
  out.push(`project: ${plan.root}`);
  out.push(plan.test
    ? `test command: ${plan.test.command} (from ${plan.test.source})`
    : 'test command: none detected; pass --test "<command>" to allow one');
  for (const f of plan.files) {
    const action = !f.changed ? 'no change' : f.exists ? (applied ? 'updated' : 'update') : applied ? 'created' : 'create';
    out.push('');
    out.push(`${f.rel} (${SCOPE[f.scope]}): ${action}`);
    for (const e of f.entries) out.push(`  ${MARK[e.status]} ${e.rule}${e.note ? `    ${e.note}` : ''}`);
    if (f.warnIgnore) out.push(`  warning: ${f.rel} is not ignored by git; add it to .gitignore so the machine-specific path stays out of commits`);
    if (f.changed) {
      out.push(`  resulting "permissions":`);
      for (const line of JSON.stringify(f.result.permissions, null, 2).split('\n')) out.push(`    ${line}`);
    }
  }
  if (!plan.files.some((f) => f.changed)) {
    out.push('');
    out.push('Everything recommended is already in place.');
  }
  return out.join('\n');
}

export function applyPlan(plan) {
  for (const f of plan.files) {
    if (!f.changed) continue;
    mkdirSync(dirname(f.path), { recursive: true });
    writeFileSync(f.path, `${JSON.stringify(f.result, null, 2)}\n`);
  }
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--test' || a === '--only' || a === '--project') {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value.`);
      args[a.slice(2)] = argv[++i];
    } else args._.push(a);
  }
  return args;
}

export function main(argv, { cwd = process.cwd(), stdout = console.log, xpScript } = {}) {
  const args = parseArgs(argv);
  const [command] = args._;
  if (command !== 'plan' && command !== 'apply') {
    throw new Error('Usage: permissions.mjs plan|apply [--test "<command>"] [--only shared|local] [--project <dir>]');
  }
  if (args.only !== undefined && args.only !== 'shared' && args.only !== 'local') {
    throw new Error('--only needs "shared" or "local".');
  }
  const start = resolve(cwd, args.project ?? '.');
  const git = gitRoot(start);
  const root = git ?? start;
  const plan = buildPlan({ root, testCommand: args.test, only: args.only, xpScript, inGit: Boolean(git) });
  if (command === 'apply') applyPlan(plan);
  stdout(renderPlan(plan, { applied: command === 'apply' }));
  return 0;
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error(`permissions.mjs: ${err.message}`);
    process.exitCode = 1;
  }
}
