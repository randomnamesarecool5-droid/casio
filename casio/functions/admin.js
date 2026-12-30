import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret, defineString } from 'firebase-functions/params';
import { leave } from './groups.js';
import nodemailer from 'nodemailer';
import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { isAdmin, validCode, deviceOk } from './admin-policy.js';
const email = defineString('ADMIN_EMAIL'), deleteCode = defineSecret('ADMIN_DELETE_CODE'), mailPassword = defineSecret('ADMIN_MAIL_PASSWORD');
const db = () => getFirestore();
const post = text => db().doc('config/alert').set({ text, expiresAt: Timestamp.fromMillis(Date.now() + 86400000) });
const fail = (c, m) => { throw new HttpsError(c, m); };
const gate = (fn, extra) => onCall({ region: 'us-central1', enforceAppCheck: true, ...extra }, async req => {
  if (!isAdmin(req.auth, email.value())) fail('permission-denied', 'Not allowed');
  return fn(req.data ?? {}, req.auth);
});
// Every control call also needs a fresh email code, bound phone and the same password sign-in.
const admin = (fn, extra = {}) => gate(async (data, auth) => {
  const s = (await db().doc('adminAuth/session').get()).data();
  if (!s || s.authTime !== auth.token.auth_time || s.until < Date.now()) fail('permission-denied', 'Verify again');
  const result = await fn(data);
  await db().collection('audit').add({ action: data.action ?? 'call', target: data.uid ?? null, at: FieldValue.serverTimestamp() });
  return result;
}, extra);
const otpHash = (otp, salt) => createHmac('sha256', salt).update(otp).digest('hex');
export const adminStart = gate(async () => {
  const ref = db().doc('adminAuth/otp'), old = (await ref.get()).data();
  if (old && Date.now() - old.sent < 60000) fail('resource-exhausted', 'Wait one minute');
  const otp = String(randomInt(0, 1e6)).padStart(6, '0'), salt = randomBytes(16).toString('hex');
  await ref.set({ hash: otpHash(otp, salt), salt, sent: Date.now(), tries: 0 });
  await nodemailer.createTransport({ service: 'gmail', auth: { user: email.value(), pass: mailPassword.value() } })
    .sendMail({ from: email.value(), to: email.value(), subject: 'CASIO code', text: `Your code is ${otp}. It lasts 5 minutes.` });
  return {};
}, { secrets: [mailPassword] });
export const adminVerify = gate(async ({ otp, publicKey, signature }, auth) => {
  const code = String(otp ?? ''), otpRef = db().doc('adminAuth/otp'), phone = db().doc('adminAuth/phone');
  const ok = await db().runTransaction(async t => {
    const o = (await t.get(otpRef)).data(), bound = (await t.get(phone)).data();
    if (!o || o.tries >= 5 || Date.now() - o.sent > 300000) return false;
    const good = o.hash === otpHash(code, o.salt) && (!bound || bound.publicKey === publicKey)
      && deviceOk(publicKey, signature, `casio-admin:${code}`);
    if (!good) { t.update(otpRef, { tries: o.tries + 1 }); return false; }
    if (!bound) t.set(phone, { publicKey }); // the first verified phone becomes the only one
    t.delete(otpRef);
    t.set(db().doc('adminAuth/session'), { authTime: auth.token.auth_time, until: Date.now() + 900000 });
    return true;
  });
  if (!ok) fail('permission-denied', 'Wrong code or phone');
  return {};
});
export const adminList = admin(async () => {
  const accounts = (await db().collection('accounts').limit(100).get()).docs;
  if (!accounts.length) return { users: [] };
  const seen = new Map((await getAuth().getUsers(accounts.map(d => ({ uid: d.id })))).users
    .map(u => [u.uid, u.metadata.lastRefreshTime ?? u.metadata.lastSignInTime]));
  return { users: await Promise.all(accounts.map(async d => ({ uid: d.id, username: d.data().username,
    groupId: (await Promise.all(((await db().doc(`users/${d.id}`).get()).data()?.groups ?? []).map(async id => (await db().doc(`groups/${id}`).get()).data()?.name))).join(', '), lastActive: seen.get(d.id) ?? null }))) };
});
export const adminAlert = admin(async ({ text }) => {
  if (typeof text !== 'string' || !text.trim() || text.length > 500) fail('invalid-argument', '1-500 characters');
  await post(text.trim());
  return {};
});
export const adminSet = admin(async ({ off, code, maxMembers }) => {
  const change = {};
  if (typeof off === 'boolean') change.off = off;
  if (code !== undefined) change.code = validCode(code) ? code : fail('invalid-argument', 'Use calculator keys, ending in =');
  if (maxMembers !== undefined)
    change.maxMembers = Number.isInteger(maxMembers) && maxMembers >= 2 && maxMembers <= 17 ? maxMembers : fail('invalid-argument', '2 to 17');
  await db().doc('config/app').set(change, { merge: true });
  if (change.code) await post('The entry code is now ' + change.code);
  return {};
});
export const adminDelete = admin(async ({ uid, confirm }) => {
  if (confirm !== deleteCode.value()) fail('permission-denied', 'Wrong deletion code');
  if (typeof uid !== 'string' || !uid || uid.includes('/')) fail('invalid-argument', 'Bad account');
  for (const name of ['messages', 'imageChunks'])
    for (const d of (await db().collection(name).where('senderId', '==', uid).get()).docs) await d.ref.delete();
  for (const id of (await db().doc(`users/${uid}`).get()).data()?.groups ?? []) await leave(uid, id, uid);
  await db().runTransaction(async t => {
    const acc = (await t.get(db().doc(`accounts/${uid}`))).data();
    const user = (await t.get(db().doc(`users/${uid}`))).data();
    if (acc) t.delete(db().doc(`usernames/${acc.username}`));
    if (user?.recoveryHash) t.delete(db().doc(`recovery/${user.recoveryHash}`));
    t.delete(db().doc(`accounts/${uid}`));
    t.delete(db().doc(`users/${uid}`));
  });
  await getAuth().deleteUser(uid).catch(e => { if (e.code !== 'auth/user-not-found') throw e; });
  return {};
}, { secrets: [deleteCode] });
