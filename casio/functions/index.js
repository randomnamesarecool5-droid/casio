import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { getAuth } from 'firebase-admin/auth';
import { defineSecret } from 'firebase-functions/params';
import { newCode, hashCode, cleanName, attempt } from './auth.js';
import { canJoin, canRemove } from './policy.js';
import { scryptSync, randomBytes, createHash } from 'node:crypto';
initializeApp();
export * from './admin.js';
export * from './groups.js';
const db = getFirestore();
const hash = c => createHash('sha256').update(c).digest('hex');
const fail = (code, msg) => { throw new HttpsError(code, msg); };
function check(req) {
  if (!req.auth) fail('unauthenticated', 'Sign in first');
  const { box, sig } = req.data ?? {};
  for (const k of [box, sig])
    if (typeof k !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(k)) fail('invalid-argument', 'Bad public key');
  return { uid: req.auth.uid, box, sig };
}
export const cleanup = onSchedule('every 5 minutes', async () => {
  for (const name of ['messages', 'imageChunks']) for (;;) {
    const s = await db.collection(name).where('expiresAt', '<=', Timestamp.now()).limit(20).get();
    if (s.empty) break;
    const batch = db.batch();
    s.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
});

const opts = { region: 'us-central1', enforceAppCheck: true };
const uidOf = req => req.auth?.uid ?? fail('unauthenticated', 'Sign in first');
const pepper = defineSecret('CASIO_PEPPER'), authOpts = { ...opts, secrets: [pepper] };
const slow = (value, salt) => scryptSync(value + pepper.value(), salt, 32).toString('hex');
const pet = a => String(a ?? '').trim().toLowerCase();
const goodPassword = p => typeof p === 'string' && p.length >= 8 && p.length <= 100 ? p : fail('invalid-argument', 'Password: 8+ characters');
async function assertOn() { if ((await db.doc('config/app').get()).data()?.off) fail('unavailable', 'Unavailable'); }
/** Checks one attempt with lockout. Returns the uid, or null. Failures are saved. */
async function guarded(name, matches, change = {}) {
  return db.runTransaction(async t => {
    const found = (await t.get(db.doc(`usernames/${name}`))).data();
    if (!found) return null;
    const ref = db.doc(`accounts/${found.uid}`), acc = (await t.get(ref)).data();
    if (!acc) return null;
    const r = attempt(acc, matches(acc), Date.now());
    t.update(ref, r.ok ? { ...r.state, ...change } : r.state);
    return r.ok ? found.uid : null;
  });
}
async function session(uid) {
  await getAuth().revokeRefreshTokens(uid);
  return getAuth().createCustomToken(uid);
}
export const signup = onCall(authOpts, async req => {
  await assertOn();
  const uid = uidOf(req), name = cleanName(req.data?.username) ?? fail('invalid-argument', 'Username: 3-20 letters, digits or _');
  const password = goodPassword(req.data.password), answer = pet(req.data.answer) || fail('invalid-argument', 'Enter a pet name');
  const code = newCode(), salt = randomBytes(16).toString('hex');
  await db.runTransaction(async t => {
    const taken = await t.get(db.doc(`usernames/${name}`)), mine = await t.get(db.doc(`accounts/${uid}`));
    if (taken.exists || mine.exists) fail('already-exists', 'Username taken or account exists');
    t.create(db.doc(`usernames/${name}`), { uid });
    t.create(db.doc(`accounts/${uid}`), { username: name, salt, passHash: slow(password, salt), answerHash: slow(answer, salt),
      codeHash: hashCode(code, pepper.value()), createdAt: Timestamp.now() });
  });
  return { code };
});
export const login = onCall(authOpts, async req => {
  await assertOn(); uidOf(req);
  const uid = await guarded(cleanName(req.data?.username) ?? '-', a => a.passHash === slow(String(req.data.password ?? ''), a.salt));
  if (!uid) fail('permission-denied', 'Login failed, or locked for 15 minutes');
  return { token: await session(uid) };
});
export const recoverAccount = onCall(authOpts, async req => {
  await assertOn(); uidOf(req);
  const password = goodPassword(req.data?.password), code = newCode();
  const given = hashCode(String(req.data.code ?? ''), pepper.value());
  const change = {};
  const uid = await guarded(cleanName(req.data.username) ?? '-', a => {
    Object.assign(change, { passHash: slow(password, a.salt), codeHash: hashCode(code, pepper.value()) });
    return a.codeHash === given && a.answerHash === slow(pet(req.data.answer), a.salt);
  }, change);
  if (!uid) fail('permission-denied', 'Recovery failed, or locked for 15 minutes');
  return { token: await session(uid), code };
});
export const regenerate = onCall(authOpts, async req => {
  const code = newCode();
  await db.doc(`accounts/${uidOf(req)}`).update({ codeHash: hashCode(code, pepper.value()) });
  return { code };
});
