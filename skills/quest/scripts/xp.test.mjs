import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  CLASSES,
  applyAwards,
  computeAwards,
  emptyRoster,
  langName,
  levelFor,
  loadRoster,
  main,
  normalizeLang,
  parseLedger,
  renderSheet,
  repoKey,
  resolveDataDir,
  titleFor,
} from './xp.mjs';

const SCRIPT = fileURLToPath(new URL('./xp.mjs', import.meta.url));

function questLog(ledger) {
  return `# Quest Log\n\nSome narration.\n\n\`\`\`json party-ledger\n${JSON.stringify(ledger, null, 2)}\n\`\`\`\n\n## 1. Quest Brief\n`;
}

const completeLedger = {
  quest_id: 'Q-20261127-parse-query',
  title: 'Parse query strings safely',
  phase: 'COMPLETE',
  outcome: 'COMPLETE',
  scouted: true,
  chronicled: true,
  stages: [
    { id: 1, status: 'APPROVED', rogue: true, rounds: 1, tests_added: 7, blocking_fixed: { cleric: 1, rogue: 1 } },
    { id: 2, status: 'ACCEPTED_WITH_ISSUES', rogue: false, rounds: 2, tests_added: 2, blocking_fixed: { cleric: 0 } },
  ],
  gates: [
    { id: 'G1', what: 'new dependency', decision: 'rejected' },
    { id: 'G2', what: 'schema', decision: 'pending' },
  ],
};

function tempRoot() {
  return mkdtempSync(join(tmpdir(), 'rpg-party-xp-'));
}

test('parseLedger reads the fenced party-ledger block', () => {
  const ledger = parseLedger(questLog(completeLedger));
  assert.equal(ledger.quest_id, 'Q-20261127-parse-query');
});

test('parseLedger rejects a missing block, invalid JSON and a missing quest_id', () => {
  assert.throws(() => parseLedger('# nothing here'), /No ```json party-ledger block/);
  assert.throws(() => parseLedger('```json party-ledger\n{ nope\n```'), /not valid JSON/);
  assert.throws(() => parseLedger('```json party-ledger\n{"title": "x"}\n```'), /no quest_id/);
});

test('computeAwards follows the XP table for a completed quest', () => {
  const { xp } = computeAwards(completeLedger);
  // mage: 50 complete + 1 decided gate * 10
  assert.equal(xp.mage, 60);
  // ranger: 50 + 25 scouting
  assert.equal(xp.ranger, 75);
  // warrior: 50 + 30 approved + 5 tests (capped) * 5 + 15 accepted + 2 tests * 5
  assert.equal(xp.warrior, 50 + 30 + 25 + 15 + 10);
  // cleric: 50 + 2 stages reviewed * 10 + 1 fixed * 20
  assert.equal(xp.cleric, 50 + 20 + 20);
  // rogue: 50 + 1 review * 10 + 1 fixed * 30
  assert.equal(xp.rogue, 90);
  // bard: 50 + 20
  assert.equal(xp.bard, 70);
});

test('computeAwards gives nothing for an abandoned quest and refuses an unfinished one', () => {
  const { xp, lines } = computeAwards({ ...completeLedger, outcome: 'ABANDONED' });
  assert.deepEqual(lines, []);
  assert.ok(CLASSES.every((c) => xp[c] === 0));
  assert.throws(() => computeAwards({ ...completeLedger, outcome: null }), /COMPLETE or ABANDONED/);
});

test('computeAwards ignores negative or junk counts and members who did not take part', () => {
  const { xp } = computeAwards({
    quest_id: 'Q-x',
    outcome: 'COMPLETE',
    stages: [{ id: 1, status: 'APPROVED', tests_added: -4, blocking_fixed: { cleric: 'lots' } }],
  });
  assert.equal(xp.ranger, 0);
  assert.equal(xp.rogue, 0);
  assert.equal(xp.bard, 0);
  assert.equal(xp.warrior, 50 + 30);
  assert.equal(xp.cleric, 50 + 10);
});

test('levels and titles follow the thresholds', () => {
  assert.equal(levelFor(0), 1);
  assert.equal(levelFor(99), 1);
  assert.equal(levelFor(100), 2);
  assert.equal(levelFor(250), 3);
  assert.equal(levelFor(99999), 10);
  assert.equal(titleFor('cleric', 1), 'Acolyte');
  assert.equal(titleFor('cleric', 3), 'Curate');
  assert.equal(titleFor('rogue', 10), 'Master of Locks');
});

test('applyAwards is idempotent on quest_id and reports level-ups', () => {
  const awards = computeAwards(completeLedger);
  const first = applyAwards(emptyRoster(), completeLedger, awards, '2026-11-27');
  assert.equal(first.applied, true);
  assert.equal(first.roster.members.warrior.xp, 130);
  assert.deepEqual(
    first.levelUps.map((u) => u.cls),
    ['warrior'],
  );
  assert.equal(first.roster.quests.completed, 1);
  assert.equal(first.roster.history[0].quest_id, completeLedger.quest_id);

  const second = applyAwards(first.roster, completeLedger, awards, '2026-11-28');
  assert.equal(second.applied, false);
  assert.equal(second.roster.members.warrior.xp, 130);
});

test('renderSheet lists every class', () => {
  const sheet = renderSheet(emptyRoster());
  for (const name of ['Mage', 'Ranger', 'Warrior', 'Cleric', 'Rogue', 'Bard']) {
    assert.match(sheet, new RegExp(name));
  }
});

test('main award writes the roster once; dry runs write nothing', () => {
  const root = tempRoot();
  writeFileSync(join(root, 'log.md'), questLog(completeLedger));
  const out = [];
  main(['award', '--from', 'log.md', '--dry-run'], { cwd: root, stdout: (s) => out.push(s) });
  assert.equal(existsSync(join(root, '.party', 'roster.json')), false);

  main(['award', '--from', 'log.md', '--date', '2026-11-27'], { cwd: root, stdout: (s) => out.push(s) });
  main(['award', '--from', 'log.md'], { cwd: root, stdout: (s) => out.push(s) });
  const roster = JSON.parse(readFileSync(join(root, '.party', 'roster.json'), 'utf8'));
  assert.equal(roster.members.mage.xp, 60);
  assert.deepEqual(roster.awarded, [completeLedger.quest_id]);
  assert.match(out.join('\n'), /already rewarded/);
});

test('main flavor toggles the setting', () => {
  const root = tempRoot();
  main(['flavor', 'off'], { cwd: root, stdout: () => {} });
  assert.equal(loadRoster(root).settings.flavor, false);
  assert.throws(() => main(['flavor', 'maybe'], { cwd: root, stdout: () => {} }), /"on" or "off"/);
});

test('normalizeLang accepts language codes and auto, and canonicalizes them', () => {
  assert.equal(normalizeLang('it'), 'it');
  assert.equal(normalizeLang(' IT '), 'it');
  assert.equal(normalizeLang('pt-br'), 'pt-BR');
  assert.equal(normalizeLang('sv'), 'sv');
  assert.equal(normalizeLang('AUTO'), 'auto');
  for (const bad of ['', 'italian', 'i', 'it_IT', 'it; rm -rf /', '../x', 42, null, undefined]) {
    assert.equal(normalizeLang(bad), null, String(bad));
  }
});

test('main lang stores a language, auto restores the default, and bad codes are refused', () => {
  const root = tempRoot();
  assert.equal(loadRoster(root).settings.lang, 'auto');
  const out = [];
  main(['lang', 'it'], { cwd: root, stdout: (s) => out.push(s) });
  assert.equal(loadRoster(root).settings.lang, 'it');
  assert.match(out.join('\n'), /Italian \(it\)/);
  main(['lang'], { cwd: root, stdout: (s) => out.push(s) });
  assert.match(out.at(-1), /Language: Italian \(it\)/);
  main(['lang', 'fr-ca'], { cwd: root, stdout: () => {} });
  assert.equal(loadRoster(root).settings.lang, 'fr-CA');
  main(['lang', 'auto'], { cwd: root, stdout: () => {} });
  assert.equal(loadRoster(root).settings.lang, 'auto');
  assert.throws(() => main(['lang', 'klingon please'], { cwd: root, stdout: () => {} }), /language code/);
  assert.equal(loadRoster(root).settings.lang, 'auto');
});

test('loadRoster keeps flavor and falls back to auto for a missing or invalid language', () => {
  const root = tempRoot();
  main(['flavor', 'off'], { cwd: root, stdout: () => {} });
  const path = join(root, '.party', 'roster.json');
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  delete raw.settings.lang;
  writeFileSync(path, JSON.stringify(raw));
  assert.deepEqual(loadRoster(root).settings, { flavor: false, lang: 'auto', shared: false });
  raw.settings.lang = '<script>';
  writeFileSync(path, JSON.stringify(raw));
  assert.equal(loadRoster(root).settings.lang, 'auto');
});

test('renderSheet shows the flavor and language settings', () => {
  const roster = emptyRoster();
  assert.match(renderSheet(roster), /Settings: flavor on · language auto · roster local/);
  roster.settings = { flavor: false, lang: 'es', shared: true };
  assert.match(renderSheet(roster), /Settings: flavor off · language Spanish \(es\) · roster shared/);
  assert.equal(langName('auto'), 'auto');
});

test('the CLI runs as an executable and reports errors on stderr', () => {
  const root = tempRoot();
  const ok = spawnSync(SCRIPT, ['show'], { cwd: root, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /RPG-PARTY ROSTER/);

  const bad = spawnSync(SCRIPT, ['award'], { cwd: root, encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /needs --from/);
});

test('shared on needs a data dir and writes nothing without one', () => {
  const root = tempRoot();
  assert.throws(() => main(['shared', 'on'], { cwd: root, stdout: () => {}, env: {} }), /--data-dir/);
  assert.equal(existsSync(join(root, '.party', 'roster.json')), false);
  assert.throws(() => main(['shared', 'on', '--data-dir', ''], { cwd: root, stdout: () => {}, env: {} }), /--data-dir/);
  assert.throws(() => main(['shared', 'maybe'], { cwd: root, stdout: () => {}, env: {} }), /"on" or "off"/);
});

test('resolveDataDir prefers the flag, falls back to CLAUDE_PLUGIN_DATA, and ignores an unsubstituted placeholder', () => {
  assert.equal(resolveDataDir('/a', { CLAUDE_PLUGIN_DATA: '/b' }), '/a');
  assert.equal(resolveDataDir(undefined, { CLAUDE_PLUGIN_DATA: '/b' }), '/b');
  assert.equal(resolveDataDir(undefined, {}), null);
  assert.equal(resolveDataDir('${CLAUDE_PLUGIN_DATA}', {}), null);
});

test('a shared roster collects XP across repositories, keyed by repository, and keeps settings per repository', () => {
  const data = tempRoot();
  const repoA = tempRoot();
  const repoB = tempRoot();
  const quiet = { stdout: () => {}, env: {} };
  for (const root of [repoA, repoB]) {
    writeFileSync(join(root, 'log.md'), questLog(completeLedger));
    main(['shared', 'on', '--data-dir', data], { cwd: root, ...quiet });
  }
  main(['lang', 'it'], { cwd: repoA, ...quiet });

  main(['award', '--from', 'log.md', '--data-dir', data], { cwd: repoA, ...quiet });
  main(['award', '--from', 'log.md', '--data-dir', data], { cwd: repoA, ...quiet });
  main(['award', '--from', 'log.md'], { cwd: repoB, stdout: () => {}, env: { CLAUDE_PLUGIN_DATA: data } });

  const shared = JSON.parse(readFileSync(join(data, 'roster.json'), 'utf8'));
  assert.equal(shared.members.mage.xp, 120, 'same quest id in two repositories counts twice, the same repository once');
  assert.deepEqual(shared.awarded, [`${repoKey(repoA)}/${completeLedger.quest_id}`, `${repoKey(repoB)}/${completeLedger.quest_id}`]);
  assert.equal(shared.settings, undefined, 'settings never go to the shared roster');
  assert.equal(JSON.stringify(shared).includes(repoA), false, 'no local path is stored');
  assert.match(repoKey(repoA), /^[0-9a-f]{12}$/);

  const localA = JSON.parse(readFileSync(join(repoA, '.party', 'roster.json'), 'utf8'));
  assert.equal(localA.members.mage.xp, 0, 'the local roster earns nothing while shared is on');
  assert.equal(localA.settings.lang, 'it');

  const out = [];
  main(['show', '--data-dir', data], { cwd: repoA, stdout: (s) => out.push(s), env: {} });
  assert.match(out.join('\n'), /2 quest\(s\) completed/);
  assert.match(out.join('\n'), /language Italian \(it\) · roster shared/);
  assert.throws(() => main(['show'], { cwd: repoA, stdout: () => {}, env: {} }), /--data-dir/);

  main(['shared', 'off'], { cwd: repoA, ...quiet });
  const back = [];
  main(['show'], { cwd: repoA, stdout: (s) => back.push(s), env: {} });
  assert.match(back.join('\n'), /0 quest\(s\) completed[\s\S]*roster local/);
});
