import { createPublicKey, verify } from 'node:crypto';
export const isAdmin = (auth, email) =>
  !!email && auth?.token?.email_verified === true && auth.token.email?.toLowerCase() === email.toLowerCase();
export const validCode = c => /^[0-9+\-*\/.%]{3,20}=$/.test(c);
/** Ed25519 check: raw public key and signature, both base64. */
export function deviceOk(publicKey, signature, message) {
  try {
    const key = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(publicKey, 'base64').toString('base64url') } });
    return verify(null, Buffer.from(message), key, Buffer.from(signature, 'base64'));
  } catch { return false; }
}
