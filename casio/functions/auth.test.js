import test from 'node:test';
import assert from 'node:assert/strict';
import { newCode, cleanName, attempt, LOCK_MS } from './auth.js';
test('codes are nine digits, names are normalised', () => {
  for (let i = 0; i < 200; i++) assert.match(newCode(), /^\d{9}$/);
  assert.equal(cleanName(' Grand_Ma '), 'grand_ma');
  assert.equal(cleanName('a/b'), null);
});
test('five failures lock, even against the right code', () => {
  let s = {};
  for (let i = 0; i < 5; i++) s = attempt(s, false, 0).state;
  assert.equal(attempt(s, true, LOCK_MS - 1).ok, false);
  assert.equal(attempt(s, true, LOCK_MS).ok, true);
});
