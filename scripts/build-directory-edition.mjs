#!/usr/bin/env node
// Builds the plugin directory edition of rpg-party into directory-edition/.
//
// The Claude plugin directory accepts, from organizations that are not Verified, only
// Markdown, text, JSON and images, no hooks, and `allowed-tools` limited to Read, Grep,
// Glob and LS. This script derives that edition from the main sources, so the two never
// drift: agents and quest references are copied with a few exact-string edits (each must
// match exactly once, so a change in the sources breaks the build instead of slipping
// through), the XP rules are rendered from xp.mjs, and the result is linted against the
// directory's rules.
//
// Usage:
//   node scripts/build-directory-edition.mjs           write directory-edition/
//   node scripts/build-directory-edition.mjs --check   fail if directory-edition/ is stale or breaks a rule

import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyAwards,
  computeAwards,
  emptyRoster,
  renderAwards,
  renderRules,
  renderSheet,
} from '../skills/quest/scripts/xp.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const OUT_DIR = 'directory-edition';
const TEMPLATES = 'editions/directory';

export const DESCRIPTION =
  'An RPG-style party of Claude Code subagents (Ranger, Warrior, Cleric, Rogue, Bard) led by your main session as the Mage: a shared quest log, build-review-fix loops with an escalation cap, gates that stop for you, and XP. Directory edition: Markdown only, no hooks or scripts.';

const NO_HOOK = 'The Mage checks this after every stage.';

// Exact-string edits applied to copied sources: [from, to] pairs, each `from` must occur exactly once.
export const EDITS = {
  'agents/warrior.md': [
    [
      'A guard hook blocks edits outside it, and also blocks package manifests, lockfiles and migrations unless the Mage approved that gate.',
      'Package manifests, lockfiles and migrations are off limits too, unless the Mage approved that gate. The Mage checks every changed path after the stage.',
    ],
    ['install packages. The guard blocks these too.', 'install packages.'],
  ],
  'agents/cleric.md': [
    ['install anything. A guard hook blocks these.', `install anything. ${NO_HOOK}`],
    ['A hook rejects reports without it.', 'The Mage rejects reports without it.'],
  ],
  'agents/rogue.md': [
    ['install anything. A guard hook blocks these.', `install anything. ${NO_HOOK}`],
    ['A hook rejects reports without it.', 'The Mage rejects reports without it.'],
  ],
  'agents/bard.md': [['install anything. A guard hook blocks these.', `install anything. ${NO_HOOK}`]],
  'skills/quest/SKILL.md': [
    [
      `allowed-tools:
  - Read(/\${CLAUDE_SKILL_DIR}/**)
  - Bash(\${CLAUDE_SKILL_DIR}/scripts/xp.mjs *)
  - Bash(node \${CLAUDE_SKILL_DIR}/scripts/xp.mjs *)
  - Bash(git status *)
  - Bash(git diff *)
  - Bash(git log *)
  - Bash(git rev-parse *)
  - Bash(git check-ignore *)
  - Bash(git ls-files *)
`,
      `allowed-tools:
  - Read
  - Grep
  - Glob
`,
    ],
    [
      'The guard hook blocks party members from writing in `.party/`.',
      'Party members are told never to write in `.party/`; nothing enforces it, so if `.party/` changed in a way you did not make, escalate.',
    ],
    [
      '8. **Never award XP by hand.** Only `${CLAUDE_SKILL_DIR}/scripts/xp.mjs award` writes `.party/roster.json`, and only from the ledger.',
      '8. **Award XP only from the ledger.** At Spoils you apply `${CLAUDE_SKILL_DIR}/references/xp-rules.md` to the ledger\'s facts, and only then do you write `.party/roster.json`. Never award XP at any other time or for anything the ledger does not record.',
    ],
    [
      'That way each call matches the skill\'s allowed commands.',
      'That way each permission prompt shows the human exactly one command.',
    ],
    [
      '| `.party/stage.json` | Mage | the open stage\'s perimeter, read by the guard hook |',
      '| `.party/stage.json` | Mage | the open stage\'s perimeter, so a resumed quest knows it |',
    ],
    [
      '| `.party/roster.json` | `xp.mjs` only | XP, levels, titles, flavor setting |',
      '| `.party/roster.json` | Mage, at Spoils only | XP, levels, titles, flavor and language settings |',
    ],
    ['The keys `xp.mjs` reads are', 'The keys the XP rules read are'],
    [
      'means the guard was bypassed. Stop and escalate.',
      'means a party member broke the rules. Stop and escalate.',
    ],
    [
      '2. Run exactly `${CLAUDE_SKILL_DIR}/scripts/xp.mjs award --from .party/HANDOFF.md`, as one command (the script is executable, so no `node` prefix is needed). If it fails, relay its stderr verbatim and fix the ledger, never the roster. Paste the "Spoils" part of its output into section 7.',
      '2. Award XP with `${CLAUDE_SKILL_DIR}/references/xp-rules.md`: compute the awards from the ledger, update `.party/roster.json`, and write the Spoils block into section 7. If the ledger is not valid JSON or misses a key, fix the ledger first, never the roster.',
    ],
    [
      'Then show the party sheet from the script output in a code block',
      'Then show the Spoils block and the party sheet (format in `xp-rules.md`) in a code block',
    ],
    [
      '2. Run `xp.mjs award`. It records the quest and awards no XP.',
      '2. Record the quest in `.party/roster.json` as `xp-rules.md` describes. It awards no XP.',
    ],
    [
      'which ledger facts earn XP. Run `xp.mjs rules` for the numbers.',
      'which ledger facts earn XP, the numbers, levels and titles, the roster format and the party sheet.',
    ],
  ],
  'skills/quest/references/handoff-template.md': [
    ['<"Spoils of …" block printed by xp.mjs award>', '<"Spoils of …" block, see xp-rules.md>'],
    [
      'The ledger is JSON so `xp.mjs` can read it with the Node standard library.',
      'The ledger is JSON so the XP rules can be applied to it exactly.',
    ],
  ],
  'skills/quest/references/lore.md': [
    ['When `xp.mjs` prints `LEVEL UP`', 'When the Spoils show a `LEVEL UP`'],
    ['Titles and thresholds come from `xp.mjs rules`', 'Titles and thresholds come from `xp-rules.md`'],
  ],
};

// Copied as they are, besides the edits above.
const COPIED = [
  'LICENSE',
  'agents/bard.md',
  'agents/cleric.md',
  'agents/ranger.md',
  'agents/rogue.md',
  'agents/warrior.md',
  'skills/quest/SKILL.md',
  'skills/quest/references/handoff-template.md',
  'skills/quest/references/lore.md',
  'skills/quest/references/report-formats.md',
];

const BINARY = ['.claude-plugin/icon.png'];

export function applyEdits(path, text, edits = EDITS[path] ?? []) {
  let out = text;
  for (const [from, to] of edits) {
    const n = out.split(from).length - 1;
    if (n !== 1) {
      throw new Error(`${path}: expected exactly one occurrence of ${JSON.stringify(from.slice(0, 80))}, found ${n}. Update EDITS in scripts/build-directory-edition.mjs.`);
    }
    out = out.replace(from, () => to);
  }
  return out;
}

// A sample quest, used only to render examples of the Spoils block and the party sheet.
function samples() {
  const ledger = {
    quest_id: 'Q-20260101-add-slugify',
    title: 'Add slugify helper',
    outcome: 'COMPLETE',
    scouted: true,
    chronicled: true,
    gates: [{ id: 'G1', decision: 'approved' }],
    stages: [
      { id: 1, status: 'APPROVED', rogue: false, tests_added: 3, blocking_fixed: { cleric: 1, rogue: 0 } },
      { id: 2, status: 'APPROVED', rogue: true, tests_added: 2, blocking_fixed: { cleric: 0, rogue: 1 } },
    ],
  };
  const awards = computeAwards(ledger);
  const { roster, levelUps } = applyAwards(emptyRoster(), ledger, awards, '2026-01-01');
  return { spoils: renderAwards(awards, levelUps, true, ledger.quest_id), sheet: renderSheet(roster) };
}

function render(template, values) {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => {
    if (!(key in values)) throw new Error(`Unknown placeholder ${match} in a template.`);
    return values[key];
  });
}

// Returns a Map of relative path -> Buffer for the whole edition.
export function buildEdition(root = ROOT) {
  const files = new Map();
  const read = (p) => readFileSync(join(root, p), 'utf8');
  const put = (p, text) => files.set(p, Buffer.from(text, 'utf8'));

  for (const p of COPIED) put(p, applyEdits(p, read(p)));
  for (const p of Object.keys(EDITS)) {
    if (!COPIED.includes(p)) throw new Error(`EDITS names ${p}, which is not copied.`);
  }
  for (const p of BINARY) files.set(p, readFileSync(join(root, p)));

  const manifest = JSON.parse(read('.claude-plugin/plugin.json'));
  manifest.description = DESCRIPTION;
  put('.claude-plugin/plugin.json', `${JSON.stringify(manifest, null, 2)}\n`);

  const { spoils, sheet } = samples();
  put(
    'skills/quest/references/xp-rules.md',
    render(read(`${TEMPLATES}/xp-rules.md`), {
      RULES: renderRules(),
      EMPTY_ROSTER: JSON.stringify(emptyRoster(), null, 2),
      SAMPLE_SPOILS: spoils,
      SAMPLE_SHEET: sheet,
    }),
  );
  put('skills/roster/SKILL.md', read(`${TEMPLATES}/roster.md`));
  put('README.md', read(`${TEMPLATES}/README.md`));

  lintEdition(files);
  return files;
}

const ALLOWED_EXT = /\.(md|json|png)$/;
const ALLOWED_TOOLS = new Set(['Read', 'Grep', 'Glob', 'LS']);
// Words that mean the edition still relies on code it does not ship. Checked in what Claude reads.
const CODE_WORDS = /xp\.mjs|permissions\.mjs|guard\.mjs|guard hook|\bhooks?\b|scripts\/|\bnode\s|CLAUDE_PLUGIN_DATA/i;
const FETCH_EXEC = /\b(curl|wget)\b[^\n]*\|\s*(ba|z)?sh\b|\b(npx|uvx|pipx|bunx)\s/;
const PERSONAL = /\/Users\/|\/home\/|(sk|ghp|gho)_[A-Za-z0-9]{8}/;

// Throws with every problem found, so one run shows them all.
export function lintEdition(files) {
  const problems = [];
  for (const [path, buf] of files) {
    if (path !== 'LICENSE' && !ALLOWED_EXT.test(path)) problems.push(`${path}: only Markdown, JSON and PNG files are allowed`);
    if (path.endsWith('.png')) continue;
    const text = buf.toString('utf8');
    if (text.startsWith('#!')) problems.push(`${path}: starts with #!`);
    if (FETCH_EXEC.test(text)) problems.push(`${path}: download-and-execute or package launcher pattern`);
    if (PERSONAL.test(text)) problems.push(`${path}: looks like a personal path or a token`);
    if (/^(agents|skills)\//.test(path) && CODE_WORDS.test(text)) {
      problems.push(`${path}: mentions code the edition does not ship (${text.match(CODE_WORDS)[0]})`);
    }
    if (path.endsWith('.json')) {
      try {
        const json = JSON.parse(text);
        for (const key of ['hooks', 'mcpServers', 'env', 'permissions', 'lspServers', 'monitors']) {
          if (key in json) problems.push(`${path}: has a "${key}" field`);
        }
      } catch (err) {
        problems.push(`${path}: invalid JSON (${err.message})`);
      }
    }
    for (const tool of allowedTools(text)) {
      if (!ALLOWED_TOOLS.has(tool)) problems.push(`${path}: allowed-tools entry ${JSON.stringify(tool)} is not plain Read, Grep, Glob or LS`);
    }
    if (path.startsWith('agents/') && /^(hooks|mcpServers):/m.test(frontmatter(text))) {
      problems.push(`${path}: agent declares hooks or MCP servers`);
    }
    if (/^!`/m.test(text)) problems.push(`${path}: has a ! shell line`);
  }
  if (problems.length > 0) throw new Error(`The directory edition breaks the directory's rules:\n  ${problems.join('\n  ')}`);
}

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  return m ? m[1] : '';
}

export function allowedTools(text) {
  const fm = frontmatter(text);
  const m = fm.match(/^allowed-tools:(.*)\n?((?:[ \t]+-.*\n?)*)/m);
  if (!m) return [];
  const inline = m[1].trim();
  if (inline) return inline.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim()).filter(Boolean);
  return m[2].split('\n').map((l) => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean);
}

function walk(dir, base = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    return e.isDirectory() ? walk(full, base) : [relative(base, full).split('\\').join('/')];
  });
}

// Lists the differences between a built edition and the folder on disk.
export function diffEdition(files, dir) {
  const diffs = [];
  const onDisk = new Set(walk(dir));
  for (const [path, buf] of files) {
    if (!onDisk.has(path)) diffs.push(`missing: ${path}`);
    else if (!readFileSync(join(dir, path)).equals(buf)) diffs.push(`stale: ${path}`);
    onDisk.delete(path);
  }
  for (const path of onDisk) diffs.push(`extra: ${path}`);
  return diffs.sort();
}

export function writeEdition(files, dir) {
  rmSync(dir, { recursive: true, force: true });
  for (const [path, buf] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), buf);
  }
}

function isMain() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    const files = buildEdition();
    const dir = join(ROOT, OUT_DIR);
    if (process.argv.includes('--check')) {
      const diffs = diffEdition(files, dir);
      if (diffs.length > 0) {
        console.error(`${OUT_DIR}/ is out of date. Run: node scripts/build-directory-edition.mjs\n  ${diffs.join('\n  ')}`);
        process.exitCode = 1;
      } else {
        console.log(`${OUT_DIR}/ is up to date (${files.size} files).`);
      }
    } else {
      writeEdition(files, dir);
      console.log(`Wrote ${files.size} files to ${OUT_DIR}/.`);
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
