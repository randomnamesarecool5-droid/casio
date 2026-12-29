import test from 'node:test';
import assert from 'node:assert/strict';
import { canJoin, canRemove } from './policy.js';
const n = k => Array.from({ length: k }, (_, i) => 'u' + i);
test('17 members allowed, 18th rejected, three chats only', () => {
  assert.equal(canJoin(n(16), 0), null);
  assert.equal(canJoin(n(17), 2), 'Group is full');
  assert.equal(canJoin(n(1), 3), 'Chat limit reached');
  assert.equal(canJoin(n(5), null, 5), 'Group is full');
  assert.equal(canJoin(n(17), null, 99), 'Group is full');
});
test('only the owner removes others', () => {
  const g = { owner: 'u0', members: n(3) };
  assert.ok(canRemove(g, 'u0', 'u1') && canRemove(g, 'u1', 'u1'));
  assert.ok(!canRemove(g, 'u1', 'u2') && !canRemove(g, 'x', 'x'));
});
