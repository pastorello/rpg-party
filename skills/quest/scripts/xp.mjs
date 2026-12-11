#!/usr/bin/env node
// rpg-party XP ledger.
// Reads the `json party-ledger` block of a quest log, awards XP deterministically,
// and renders the party sheet. The roster lives in <root>/.party/roster.json.
// With `shared on`, XP, levels and history live instead in <data-dir>/roster.json, the
// plugin's persistent data directory, so the party grows across repositories. Per-repo
// settings (flavor, lang, shared) always stay in <root>/.party/roster.json.
//
// Usage:
//   xp.mjs award --from <handoff.md> [--root <dir>] [--data-dir <dir>] [--dry-run] [--date YYYY-MM-DD]
//   xp.mjs show [--root <dir>] [--data-dir <dir>]
//   xp.mjs flavor <on|off> [--root <dir>]
//   xp.mjs lang [<code>|auto] [--root <dir>]
//   xp.mjs shared [on|off] [--root <dir>] [--data-dir <dir>]
//   xp.mjs rules
//
// --data-dir falls back to the CLAUDE_PLUGIN_DATA environment variable.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLASSES = ['mage', 'ranger', 'warrior', 'cleric', 'rogue', 'bard'];

export const ICONS = {
  mage: '🧙',
  ranger: '🏹',
  warrior: '⚔️',
  cleric: '✨',
  rogue: '🗡️',
  bard: '🎻',
};

// Total XP needed to reach level 1..10.
export const LEVELS = [0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200];

// One title per two levels (1-2, 3-4, 5-6, 7-8, 9-10).
export const TITLES = {
  mage: ['Apprentice', 'Adept', 'Magus', 'Archmage', 'Arch-Sage'],
  ranger: ['Wanderer', 'Tracker', 'Pathfinder', 'Cartographer', 'Warden of the Wilds'],
  warrior: ['Squire', 'Soldier', 'Veteran', 'Champion', 'Warlord'],
  cleric: ['Acolyte', 'Curate', 'Healer', 'Hierophant', 'Exalted'],
  rogue: ['Cutpurse', 'Footpad', 'Shadow', 'Nightblade', 'Master of Locks'],
  bard: ['Minstrel', 'Troubadour', 'Skald', 'Loremaster', 'Legend-Singer'],
};

// XP is awarded only for facts recorded in the ledger, and only when a quest is COMPLETE.
// Deliberately absent: bonuses for first-pass approval (would push the Mage to soften
// criteria), anything tied to the number of stages, and penalties for escalating to the human.
export const XP = {
  questComplete: 50, // every member who took part
  mageGateDecided: 10, // per gate the human decided, capped below
  mageGateCap: 3,
  rangerScouting: 25,
  warriorStageApproved: 30,
  warriorStageAccepted: 15, // accepted with known issues
  warriorTestAdded: 5, // per test case added, capped below per stage
  warriorTestCap: 5,
  clericStageReviewed: 10,
  clericBlockingFixed: 20,
  rogueStageReviewed: 10,
  rogueFindingFixed: 30,
  fixedCapPerStage: 10,
  bardChronicle: 20,
};

const DONE_STATUSES = new Set(['APPROVED', 'ACCEPTED_WITH_ISSUES']);
const OUTCOMES = new Set(['COMPLETE', 'ABANDONED']);
const HISTORY_LIMIT = 20;

export function levelFor(xp) {
  let level = 1;
  for (let i = 0; i < LEVELS.length; i++) {
    if (xp >= LEVELS[i]) level = i + 1;
  }
  return level;
}

export function titleFor(cls, level) {
  return TITLES[cls][Math.min(4, Math.floor((level - 1) / 2))];
}

function count(value, cap = Infinity) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, cap);
}

export function parseLedger(markdown) {
  const match = markdown.match(/```json party-ledger[^\n]*\n([\s\S]*?)\n```/);
  if (!match) throw new Error('No ```json party-ledger block found in the quest log.');
  let ledger;
  try {
    ledger = JSON.parse(match[1]);
  } catch (err) {
    throw new Error(`The party-ledger block is not valid JSON: ${err.message}`);
  }
  if (typeof ledger.quest_id !== 'string' || ledger.quest_id.trim() === '') {
    throw new Error('The party-ledger has no quest_id.');
  }
  return ledger;
}

export function computeAwards(ledger) {
  if (!OUTCOMES.has(ledger.outcome)) {
    throw new Error(`Ledger outcome must be COMPLETE or ABANDONED before awarding XP (got ${JSON.stringify(ledger.outcome)}).`);
  }
  const xp = Object.fromEntries(CLASSES.map((c) => [c, 0]));
  const lines = [];
  const add = (cls, amount, reason) => {
    if (amount <= 0) return;
    xp[cls] += amount;
    lines.push({ cls, xp: amount, reason });
  };

  if (ledger.outcome !== 'COMPLETE') return { xp, lines };

  const stages = Array.isArray(ledger.stages) ? ledger.stages : [];
  const done = stages.filter((s) => DONE_STATUSES.has(s.status));

  const members = new Set(['mage']);
  if (ledger.scouted) members.add('ranger');
  if (done.length > 0) {
    members.add('warrior');
    members.add('cleric');
  }
  if (done.some((s) => s.rogue)) members.add('rogue');
  if (ledger.chronicled) members.add('bard');

  for (const cls of CLASSES) {
    if (members.has(cls)) add(cls, XP.questComplete, 'quest completed');
  }

  const gates = Array.isArray(ledger.gates) ? ledger.gates : [];
  const decided = gates.filter((g) => g.decision === 'approved' || g.decision === 'rejected').length;
  add('mage', Math.min(decided, XP.mageGateCap) * XP.mageGateDecided, `${decided} gate(s) put to the human`);

  if (ledger.scouted) add('ranger', XP.rangerScouting, 'map of the land delivered');

  for (const stage of done) {
    const label = `stage ${stage.id ?? '?'}`;
    if (stage.status === 'APPROVED') add('warrior', XP.warriorStageApproved, `${label} approved`);
    else add('warrior', XP.warriorStageAccepted, `${label} accepted with known issues`);

    const tests = count(stage.tests_added, XP.warriorTestCap);
    add('warrior', tests * XP.warriorTestAdded, `${label}: ${tests} test(s) added`);

    add('cleric', XP.clericStageReviewed, `${label} reviewed`);
    const clericFixed = count(stage.blocking_fixed?.cleric, XP.fixedCapPerStage);
    add('cleric', clericFixed * XP.clericBlockingFixed, `${label}: ${clericFixed} blocking issue(s) found and fixed`);

    if (stage.rogue) {
      add('rogue', XP.rogueStageReviewed, `${label} security review`);
      const rogueFixed = count(stage.blocking_fixed?.rogue, XP.fixedCapPerStage);
      add('rogue', rogueFixed * XP.rogueFindingFixed, `${label}: ${rogueFixed} security finding(s) fixed`);
    }
  }

  if (ledger.chronicled) add('bard', XP.bardChronicle, 'chronicle written');

  return { xp, lines };
}

// Language the party talks to the human in. "auto" follows the language the human writes in.
// Anything bound for the repository (code, commits, changelog, pull requests) stays in English
// regardless, and so does every machine-read field of the quest log.
export const AUTO_LANG = 'auto';
const LANG_TAG = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i;

// Returns the canonical BCP 47 tag ("pt-br" -> "pt-BR"), "auto", or null when the value is not a language code.
export function normalizeLang(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (v.toLowerCase() === AUTO_LANG) return AUTO_LANG;
  if (!LANG_TAG.test(v)) return null;
  try {
    return Intl.getCanonicalLocales(v)[0];
  } catch {
    return null;
  }
}

export function langName(code) {
  if (code === AUTO_LANG) return 'auto';
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code);
    return name && name !== code ? `${name} (${code})` : code;
  } catch {
    return code;
  }
}

export function emptyRoster() {
  return {
    version: 1,
    settings: { flavor: true, lang: AUTO_LANG, shared: false },
    members: Object.fromEntries(CLASSES.map((c) => [c, { xp: 0, level: 1, title: titleFor(c, 1) }])),
    quests: { completed: 0, abandoned: 0 },
    awarded: [],
    history: [],
  };
}

function normalizeRoster(raw) {
  const base = emptyRoster();
  const roster = { ...base, ...raw };
  roster.settings = { ...base.settings, ...(raw.settings ?? {}) };
  roster.settings.lang = normalizeLang(roster.settings.lang) ?? AUTO_LANG;
  roster.settings.shared = roster.settings.shared === true;
  roster.quests = { ...base.quests, ...(raw.quests ?? {}) };
  roster.awarded = Array.isArray(raw.awarded) ? raw.awarded : [];
  roster.history = Array.isArray(raw.history) ? raw.history : [];
  roster.members = {};
  for (const cls of CLASSES) {
    const xp = count(raw.members?.[cls]?.xp);
    const level = levelFor(xp);
    roster.members[cls] = { xp, level, title: titleFor(cls, level) };
  }
  return roster;
}

export function rosterPath(root) {
  return join(root, '.party', 'roster.json');
}

function readRosterFile(path) {
  if (!existsSync(path)) return emptyRoster();
  try {
    return normalizeRoster(JSON.parse(readFileSync(path, 'utf8')));
  } catch (err) {
    throw new Error(`Could not read ${path}: ${err.message}`);
  }
}

export function loadRoster(root) {
  return readRosterFile(rosterPath(root));
}

export function saveRoster(root, roster) {
  mkdirSync(join(root, '.party'), { recursive: true });
  writeFileSync(rosterPath(root), `${JSON.stringify(roster, null, 2)}\n`);
}

// The shared roster: XP, levels, quest counts, history and the awarded list, kept in the
// plugin's persistent data directory. It never holds settings: those belong to each repo.
export function sharedRosterPath(dataDir) {
  return join(dataDir, 'roster.json');
}

// A short, stable key for a repository, so quest ids from different repositories never collide
// in the shared roster, and no local path is stored in it.
export function repoKey(root) {
  let path = resolve(root);
  try {
    path = realpathSync(path);
  } catch {
    // keep the resolved path
  }
  return createHash('sha256').update(path).digest('hex').slice(0, 12);
}

export function resolveDataDir(dataDir, env = process.env) {
  const dir = dataDir ?? env.CLAUDE_PLUGIN_DATA;
  if (typeof dir !== 'string' || dir.trim() === '' || dir.includes('${')) return null;
  return dir;
}

function requireDataDir(dataDir) {
  if (!dataDir) {
    throw new Error('The shared roster needs the plugin data directory: pass --data-dir <dir> or set CLAUDE_PLUGIN_DATA. Nothing was written. Run "shared off" to keep the roster in this repository.');
  }
  return dataDir;
}

// The roster a repository plays with: its own settings, and its own XP or the shared XP.
export function loadParty(root, dataDir) {
  const local = loadRoster(root);
  if (!local.settings.shared) return { roster: local, shared: false, awardKey: (id) => id };
  const dir = requireDataDir(dataDir);
  const roster = readRosterFile(sharedRosterPath(dir));
  roster.settings = local.settings;
  const key = repoKey(root);
  return { roster, shared: true, awardKey: (id) => `${key}/${id}` };
}

export function saveParty(root, dataDir, party, roster) {
  if (!party.shared) {
    saveRoster(root, roster);
    return;
  }
  const dir = requireDataDir(dataDir);
  const { settings, ...progress } = roster;
  mkdirSync(dir, { recursive: true });
  writeFileSync(sharedRosterPath(dir), `${JSON.stringify(progress, null, 2)}\n`);
}

export function applyAwards(roster, ledger, awards, date, key = ledger.quest_id) {
  if (roster.awarded.includes(key)) {
    return { roster, applied: false, levelUps: [] };
  }
  const next = structuredClone(roster);
  const levelUps = [];
  for (const cls of CLASSES) {
    const member = next.members[cls];
    const before = member.level;
    member.xp += awards.xp[cls];
    member.level = levelFor(member.xp);
    member.title = titleFor(cls, member.level);
    if (member.level > before) levelUps.push({ cls, from: before, to: member.level, title: member.title });
  }
  if (ledger.outcome === 'COMPLETE') next.quests.completed += 1;
  else next.quests.abandoned += 1;
  next.awarded.push(key);
  const gained = Object.fromEntries(CLASSES.filter((c) => awards.xp[c] > 0).map((c) => [c, awards.xp[c]]));
  next.history.unshift({
    quest_id: ledger.quest_id,
    title: ledger.title ?? '',
    outcome: ledger.outcome,
    date,
    xp: gained,
  });
  next.history = next.history.slice(0, HISTORY_LIMIT);
  return { roster: next, applied: true, levelUps };
}

const NAMES = {
  mage: 'Mage',
  ranger: 'Ranger',
  warrior: 'Warrior',
  cleric: 'Cleric',
  rogue: 'Rogue',
  bard: 'Bard',
};

function bar(xp, level, width = 10) {
  if (level >= LEVELS.length) return `[${'#'.repeat(width)}]  MAX`;
  const floor = LEVELS[level - 1];
  const ceil = LEVELS[level];
  const filled = Math.round(((xp - floor) / (ceil - floor)) * width);
  return `[${'#'.repeat(filled)}${'-'.repeat(width - filled)}]  ${xp}/${ceil}`;
}

export function renderSheet(roster) {
  const out = [];
  out.push(`RPG-PARTY ROSTER · ${roster.quests.completed} quest(s) completed · ${roster.quests.abandoned} abandoned`);
  out.push('');
  out.push(`${'Class'.padEnd(9)}${'Lv'.padStart(3)}  ${'Title'.padEnd(21)}${'XP'.padStart(6)}  Progress`);
  for (const cls of CLASSES) {
    const m = roster.members[cls];
    out.push(
      `${NAMES[cls].padEnd(9)}${String(m.level).padStart(3)}  ${m.title.padEnd(21)}${String(m.xp).padStart(6)}  ${bar(m.xp, m.level)}  ${ICONS[cls]}`,
    );
  }
  if (roster.history.length > 0) {
    out.push('');
    out.push('Recent quests:');
    for (const h of roster.history.slice(0, 5)) {
      out.push(`  ${h.date}  ${h.outcome.padEnd(9)}  ${h.quest_id}  ${h.title}`);
    }
  }
  out.push('');
  out.push(
    `Settings: flavor ${roster.settings.flavor ? 'on' : 'off'} · language ${langName(roster.settings.lang)} · roster ${roster.settings.shared ? 'shared' : 'local'}`,
  );
  return out.join('\n');
}

export function renderAwards(awards, levelUps, applied, questId) {
  if (!applied) return `Quest ${questId} was already rewarded. No XP awarded twice.`;
  const out = [`Spoils of ${questId}:`];
  if (awards.lines.length === 0) out.push('  (no XP: the quest was not completed)');
  for (const line of awards.lines) {
    out.push(`  ${NAMES[line.cls].padEnd(8)} +${String(line.xp).padEnd(4)} ${line.reason}`);
  }
  for (const up of levelUps) {
    out.push(`  LEVEL UP: ${NAMES[up.cls]} ${up.from} -> ${up.to}, now a ${up.title}!`);
  }
  return out.join('\n');
}

export function renderRules() {
  const out = ['XP awards (only when a quest is COMPLETE, only for facts in the ledger):'];
  out.push(`  Every member who took part      +${XP.questComplete} per quest`);
  out.push(`  Mage: gate put to the human     +${XP.mageGateDecided} each (max ${XP.mageGateCap} per quest)`);
  out.push(`  Ranger: map delivered           +${XP.rangerScouting}`);
  out.push(`  Warrior: stage approved         +${XP.warriorStageApproved} (accepted with known issues: +${XP.warriorStageAccepted})`);
  out.push(`  Warrior: test case added        +${XP.warriorTestAdded} each (max ${XP.warriorTestCap} per stage)`);
  out.push(`  Cleric: stage reviewed          +${XP.clericStageReviewed}`);
  out.push(`  Cleric: blocking issue fixed    +${XP.clericBlockingFixed} each`);
  out.push(`  Rogue: stage security review    +${XP.rogueStageReviewed}`);
  out.push(`  Rogue: security finding fixed   +${XP.rogueFindingFixed} each`);
  out.push(`  Bard: chronicle written         +${XP.bardChronicle}`);
  out.push('');
  out.push('Levels (total XP): ' + LEVELS.map((xp, i) => `L${i + 1} ${xp}`).join(' · '));
  out.push('');
  out.push('Titles (levels 1-2, 3-4, 5-6, 7-8, 9-10):');
  for (const cls of CLASSES) out.push(`  ${NAMES[cls].padEnd(8)} ${TITLES[cls].join(' → ')}`);
  return out.join('\n');
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--from' || a === '--root' || a === '--date' || a === '--data-dir') {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value.`);
      args[a === '--data-dir' ? 'dataDir' : a.slice(2)] = argv[++i];
    } else args._.push(a);
  }
  return args;
}

export function main(argv, { cwd = process.cwd(), stdout = console.log, env = process.env } = {}) {
  const args = parseArgs(argv);
  const [command, value] = args._;
  const root = resolve(cwd, args.root ?? '.');
  // An empty --data-dir (an unset variable expanded by the shell) means "not given", never the cwd.
  const flagDir = typeof args.dataDir === 'string' && args.dataDir.trim() !== '' && !args.dataDir.includes('${') ? resolve(cwd, args.dataDir) : undefined;
  const dataDir = resolveDataDir(flagDir, env);

  switch (command) {
    case 'award': {
      if (!args.from) throw new Error('award needs --from <quest log>.');
      const ledger = parseLedger(readFileSync(resolve(cwd, args.from), 'utf8'));
      const awards = computeAwards(ledger);
      const party = loadParty(root, dataDir);
      const date = args.date ?? new Date().toISOString().slice(0, 10);
      const result = applyAwards(party.roster, ledger, awards, date, party.awardKey(ledger.quest_id));
      if (result.applied && !args.dryRun) saveParty(root, dataDir, party, result.roster);
      stdout(renderAwards(awards, result.levelUps, result.applied, ledger.quest_id));
      if (args.dryRun) stdout('(dry run: roster not written)');
      stdout('');
      stdout(renderSheet(result.roster));
      return 0;
    }
    case 'show':
      stdout(renderSheet(loadParty(root, dataDir).roster));
      return 0;
    case 'flavor': {
      if (value !== 'on' && value !== 'off') throw new Error('flavor needs "on" or "off".');
      const roster = loadRoster(root);
      roster.settings.flavor = value === 'on';
      saveRoster(root, roster);
      stdout(`Flavor text is now ${value}.`);
      return 0;
    }
    case 'lang': {
      const roster = loadRoster(root);
      if (value === undefined) {
        stdout(`Language: ${langName(roster.settings.lang)}.`);
        return 0;
      }
      const lang = normalizeLang(value);
      if (!lang) throw new Error(`lang needs a language code such as "it", "fr" or "pt-BR", or "auto" (got ${JSON.stringify(value)}).`);
      roster.settings.lang = lang;
      saveRoster(root, roster);
      if (lang === AUTO_LANG) stdout('Language is now auto: the party answers in the language you write in.');
      else stdout(`Language is now ${langName(lang)}. Code, commits, changelog and pull requests stay in English.`);
      return 0;
    }
    case 'shared': {
      const roster = loadRoster(root);
      if (value === undefined) {
        stdout(`Roster: ${roster.settings.shared ? 'shared across repositories' : 'local to this repository'}.`);
        return 0;
      }
      if (value !== 'on' && value !== 'off') throw new Error('shared needs "on" or "off".');
      if (value === 'on') requireDataDir(dataDir);
      roster.settings.shared = value === 'on';
      saveRoster(root, roster);
      if (value === 'on') {
        stdout('The roster is now shared: XP from this repository joins the party you lead in every repository with shared on. XP already earned here stays in this repository and is not moved.');
      } else {
        stdout('The roster is now local to this repository. The shared roster is kept, and comes back when you turn shared on again.');
      }
      return 0;
    }
    case 'rules':
      stdout(renderRules());
      return 0;
    default:
      throw new Error('Usage: xp.mjs award --from <quest log> [--root <dir>] [--data-dir <dir>] [--dry-run] | show | flavor <on|off> | lang [<code>|auto] | shared [on|off] | rules');
  }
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
    console.error(`xp.mjs: ${err.message}`);
    process.exitCode = 1;
  }
}
