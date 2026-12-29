// Web <-> Android encryption check. Usage: node tools/interop/run.mjs <command that runs interop.dart>
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { newIdentity, seal, open, text, b64 } from '../../crypto/envelope.mjs';
const S = crypto.subtle, raw = async k => b64(await S.exportKey('raw', k));
const seed = async k => b64((await S.exportKey('pkcs8', k)).slice(-32));
const box = await S.generateKey('X25519', true, ['deriveBits']), sig = await S.generateKey('Ed25519', true, ['sign', 'verify']);
const web = await newIdentity();
const message = await seal({ id: 'm1', groupId: 'g', senderId: 'web', expiresAt: Date.now() + 60000 },
  new TextEncoder().encode('from web ✓'), web, { dart: box.publicKey });
const input = JSON.stringify({ message, box: await seed(box.privateKey), sig: await seed(sig.privateKey),
  webSig: await raw(web.sig.publicKey), webBox: await raw(web.box.publicKey) });
const [cmd, ...args] = process.argv.slice(2);
const out = JSON.parse(execFileSync(cmd, args, { input: input + '\n' }).toString().trim().split('\n').pop());
assert.equal(out.got, 'from web ✓');
assert.ok(out.tamperRejected);
assert.equal(text(await open(out.reply, 'web', web, sig.publicKey)), 'from android ✓');
console.log('interop OK: web->android, android->web, tamper rejected');
