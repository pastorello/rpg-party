import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capitalize, squish } from '../src/strings.js';

test('capitalize uppercases the first character', () => {
  assert.equal(capitalize('party'), 'Party');
  assert.equal(capitalize(''), '');
  assert.throws(() => capitalize(42), TypeError);
});

test('squish collapses whitespace', () => {
  assert.equal(squish('  a   b \n c '), 'a b c');
  assert.throws(() => squish(null), TypeError);
});
