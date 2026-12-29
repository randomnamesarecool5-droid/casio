import test from 'node:test';
import assert from 'node:assert/strict';
import { newIdentity, seal, open, text } from './envelope.mjs';
const [a, b, x] = await Promise.all([1, 2, 3].map(newIdentity));
const meta = { id: 'm1', groupId: 'g1', senderId: 'a', expiresAt: Date.now() + 86400000 };
const to = { a: a.box.publicKey, b: b.box.publicKey };
const m = await seal(meta, new TextEncoder().encode('hello'), a, to);
const pk = a.sig.publicKey;
test('members can decrypt', async () => {
  assert.equal(text(await open(m, 'b', b, pk)), 'hello');
  assert.deepEqual(Object.keys(m.keys), ['a', 'b']);
});
test('outsider and wrong key are rejected', async () => {
  await assert.rejects(open(m, 'x', x, pk));
  await assert.rejects(open(m, 'b', x, pk));
});
test('tampering is rejected', async () => {
  await assert.rejects(open({ ...m, expiresAt: m.expiresAt + 1 }, 'b', b, pk));
  await assert.rejects(open({ ...m, ct: 'AAAA' + m.ct.slice(4) + 'AA' }, 'b', b, pk));
});
test('expired messages are rejected', async () => {
  await assert.rejects(open(m, 'b', b, pk, meta.expiresAt), /expired/);
});
