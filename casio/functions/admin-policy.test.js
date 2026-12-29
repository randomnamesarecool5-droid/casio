import test from 'node:test';
import assert from 'node:assert/strict';
import { isAdmin, validCode, deviceOk } from './admin-policy.js';
test('only the verified admin email passes', () => {
  const t = (email, email_verified) => ({ token: { email, email_verified } });
  assert.ok(isAdmin(t('A@x.com', true), 'a@x.com'));
  assert.ok(!isAdmin(t('a@x.com', false), 'a@x.com') && !isAdmin(t('b@x.com', true), 'a@x.com'));
  assert.ok(!isAdmin(undefined, 'a@x.com') && !isAdmin({ token: {} }, ''));
});
test('entry codes must be typeable on the calculator', () => {
  assert.ok(validCode('789+789='));
  assert.ok(!validCode('hello=') && !validCode('789'));
});
test('only the bound phone key signs in', async () => {
  const { generateKeyPairSync, sign } = await import('node:crypto');
  const pair = generateKeyPairSync('ed25519');
  const pub = Buffer.from(pair.publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
  const sig = sign(null, Buffer.from('m'), pair.privateKey).toString('base64');
  assert.ok(deviceOk(pub, sig, 'm') && !deviceOk(pub, sig, 'n') && !deviceOk('bad', sig, 'm'));
});
