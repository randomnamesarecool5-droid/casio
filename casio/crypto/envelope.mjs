// End-to-end: each message key is wrapped only for group members.
const S = globalThis.crypto.subtle, te = new TextEncoder(), td = new TextDecoder();
export const b64 = b => { let s = ''; for (const c of new Uint8Array(b)) s += String.fromCharCode(c); return btoa(s); };
const un = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rand = n => globalThis.crypto.getRandomValues(new Uint8Array(n));

export async function newIdentity() {
  const box = await S.generateKey({ name: 'X25519' }, false, ['deriveBits']); // private keys non-extractable
  const sig = await S.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
  return { box, sig };
}
const gcm = (iv, aad) => ({ name: 'AES-GCM', iv, additionalData: te.encode(aad) });
const aes = (raw, use) => S.importKey('raw', raw, 'AES-GCM', false, [use]);

async function kek(priv, pub, ephPub, recipPub, use) {
  const bits = await S.deriveBits({ name: 'X25519', public: pub }, priv, 256);
  const base = await S.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  const salt = new Uint8Array([...new Uint8Array(ephPub), ...new Uint8Array(recipPub)]);
  return S.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('casio/wrap/v1') },
    base, { name: 'AES-GCM', length: 256 }, false, [use]);
}
const header = h => JSON.stringify([1, h.id, h.groupId, h.senderId, h.expiresAt]);
const signed = m => te.encode(JSON.stringify([header(m), m.iv, m.ct,
  Object.keys(m.keys).sort().map(k => [k, m.keys[k].eph, m.keys[k].iv, m.keys[k].dek])]));

/** recipients: { id: X25519 public CryptoKey }. plaintext: Uint8Array. */
export async function seal(meta, plaintext, sender, recipients) {
  const dek = rand(32), iv = rand(12), aad = header(meta), keys = {};
  const ct = b64(await S.encrypt(gcm(iv, aad), await aes(dek, 'encrypt'), plaintext));
  for (const [rid, pub] of Object.entries(recipients)) {
    const eph = await S.generateKey({ name: 'X25519' }, false, ['deriveBits']);
    const ephPub = await S.exportKey('raw', eph.publicKey), wiv = rand(12);
    const k = await kek(eph.privateKey, pub, ephPub, await S.exportKey('raw', pub), 'encrypt');
    keys[rid] = { eph: b64(ephPub), iv: b64(wiv), dek: b64(await S.encrypt(gcm(wiv, aad + rid), k, dek)) };
  }
  const m = { ...meta, iv: b64(iv), ct, keys };
  m.sig = b64(await S.sign('Ed25519', sender.sig.privateKey, signed(m)));
  return m;
}

/** senderPub must come from the member directory, never from the message itself. */
export async function open(m, myId, me, senderPub, now = Date.now()) {
  if (now >= m.expiresAt) throw new Error('expired');
  if (!await S.verify('Ed25519', senderPub, un(m.sig), signed(m))) throw new Error('bad signature');
  const e = m.keys[myId];
  if (!e) throw new Error('not a recipient');
  const ephPub = un(e.eph), aad = header(m);
  const pub = await S.importKey('raw', ephPub, { name: 'X25519' }, false, []);
  const k = await kek(me.box.privateKey, pub, ephPub, await S.exportKey('raw', me.box.publicKey), 'decrypt');
  const dek = await S.decrypt(gcm(un(e.iv), aad + myId), k, un(e.dek));
  return new Uint8Array(await S.decrypt(gcm(un(m.iv), aad), await aes(dek, 'decrypt'), un(m.ct)));
}
export const text = bytes => td.decode(bytes);
