import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { groupProof, matchesGroupPassword } from './group-proof.js';
import { hashCode } from './auth.js';

const id = 'family_chat', password = 'correct horse', pepper = 'server-only-pepper';

test('callable-created group passwords match the web rules proof', () => {
  const secret = { hash: hashCode(id + password, pepper), proof: groupProof(id, password) };
  assert.equal(matchesGroupPassword(secret, id, password, pepper), true);
});

test('callable join accepts a rules-created group and rejects wrong passwords', () => {
  const secret = { proof: groupProof(id, password) };
  assert.equal(matchesGroupPassword(secret, id, password, pepper), true);
  assert.equal(matchesGroupPassword(secret, id, 'wrong password', pepper), false);
});

test('web proof uses the same SHA-256 digest as the browser client', () => {
  const webProof = createHash('sha256').update(id + password).digest('hex');
  assert.equal(groupProof(id, password), webProof);
});
