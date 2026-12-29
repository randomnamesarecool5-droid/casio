import test from 'node:test';
import assert from 'node:assert/strict';
import { toMono, lockImage, unlockImage, CHUNK } from './image.mjs';
test('pixels become black or white', () => {
  assert.deepEqual([...toMono(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]), 2)], [255, 255, 255, 255, 0, 0, 0, 255]);
});
test('chunks rebuild exactly; missing or swapped chunks fail', async () => {
  const data = Uint8Array.from({ length: CHUNK * 2 + 7 }, (_, i) => i % 251);
  const { parts, info } = await lockImage(data, 'm1');
  assert.equal(parts.length, 3);
  assert.deepEqual(await unlockImage(parts, info, 'm1'), data);
  await assert.rejects(unlockImage(parts.slice(1), info, 'm1'));
  await assert.rejects(unlockImage([parts[1], parts[0], parts[2]], info, 'm1'));
  await assert.rejects(unlockImage(parts, info, 'm2'));
});
