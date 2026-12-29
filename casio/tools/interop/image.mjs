// Web <-> Android image check. Usage: node tools/interop/image.mjs <command that runs image.dart>
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { lockImage, unlockImage, toMono, CHUNK } from '../../web/image.mjs';
const data = Uint8Array.from({ length: CHUNK + 99 }, (_, i) => i % 251);
const pixels = Uint8Array.from({ length: 8 * 8 * 4 }, (_, i) => (i * 37) % 256);
const b = a => Buffer.from(a).toString('base64');
const { parts, info } = await lockImage(data, 'm1');
const [cmd, ...args] = process.argv.slice(2);
const out = JSON.parse(execFileSync(cmd, args, { input: JSON.stringify({ parts: parts.map(b), info, pixels: b(pixels) }) + '\n', maxBuffer: 1e7 }));
assert.deepEqual(await unlockImage(out.parts.map(p => new Uint8Array(Buffer.from(p, 'base64'))), out.info, 'm2'), data);
assert.deepEqual(out.mono, [...toMono(pixels.slice(), 8)]);
console.log('image interop OK: both directions, same black-and-white pixels');
