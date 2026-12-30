import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { attempt, hashCode } from './auth.js';
import { canJoin, canRemove } from './policy.js';
import { groupProof, matchesGroupPassword } from './group-proof.js';
const pepper = defineSecret('CASIO_PEPPER'), db = () => getFirestore();
const fail = (c, m) => { throw new HttpsError(c, m); };
const call = fn => onCall({ region: 'us-central1', enforceAppCheck: true, secrets: [pepper] }, async req => {
  const uid = req.auth?.uid ?? fail('unauthenticated', 'Sign in first');
  if ((await db().doc('config/app').get()).data()?.off) fail('unavailable', 'Unavailable');
  return fn(uid, req.data ?? {});
});
const chatRef = id => /^[a-z0-9_]{3,20}$/.test(id) ? db().doc(`groups/${id}`) : fail('invalid-argument', 'Bad chat ID');
const userRef = uid => db().doc(`users/${uid}`);
const publicKey = value => typeof value === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(value);
async function profile(uid, { box, sig }) {
  if (!publicKey(box) || !publicKey(sig)) fail('invalid-argument', 'Bad public key');
  const username = (await db().doc(`accounts/${uid}`).get()).data()?.username ?? fail('failed-precondition', 'No account');
  return { username, box, sig };
}
export const createGroup = call(async (uid, data) => {
  const name = String(data.name ?? '').trim(), password = String(data.password ?? '');
  if (!name || name.length > 30 || password.length < 6) fail('invalid-argument', 'Name, and password of 6+ characters');
  const me = await profile(uid, data), g = chatRef(String(data.chatId ?? '').trim().toLowerCase());
  await db().runTransaction(async t => {
    if (((await t.get(userRef(uid))).data()?.groups?.length ?? 0) >= 3) fail('failed-precondition', 'Chat limit reached');
    if ((await t.get(g)).exists) fail('already-exists', 'That chat ID is taken');
    t.create(g, { name, owner: uid, members: [uid], createdAt: Timestamp.now() });
    t.create(g.collection('members').doc(uid), me);
    t.create(db().doc(`chatSecrets/${g.id}`), {
      hash: hashCode(g.id + password, pepper.value()),
      proof: groupProof(g.id, password),
    });
    t.set(userRef(uid), { groups: FieldValue.arrayUnion(g.id) }, { merge: true });
  });
  return { chatId: g.id };
});
export const joinGroup = call(async (uid, data) => { // asks to join; the owner decides
  const g = chatRef(String(data.chatId ?? '').trim().toLowerCase()), me = await profile(uid, data);
  const secret = db().doc(`chatSecrets/${g.id}`), password = String(data.password ?? '');
  const ok = await db().runTransaction(async t => { // no throw here: failures must be counted
    const snapshot = await t.get(secret), s = snapshot.data();
    if (!s) return false;
    const r = attempt(s, matchesGroupPassword(s, g.id, password, pepper.value()), Date.now());
    t.update(secret, r.state);
    if (r.ok) t.set(g.collection('requests').doc(uid), me);
    return r.ok;
  });
  if (!ok) fail('permission-denied', 'Wrong chat ID or password, or locked for 15 minutes');
  return {};
});
export const approve = call(async (uid, data) => {
  const g = chatRef(data.chatId), target = String(data.uid ?? '').replaceAll('/', '');
  await db().runTransaction(async t => {
    const group = (await t.get(g)).data();
    if (group?.owner !== uid) fail('permission-denied', 'Only the chat owner can approve');
    const ref = g.collection('requests').doc(target || '_'), asked = (await t.get(ref)).data();
    if (!asked) fail('not-found', 'No such request');
    const theirs = (await t.get(userRef(target))).data()?.groups ?? [];
    const max = (await t.get(db().doc('config/app'))).data()?.maxMembers;
    if (data.ok === true) {
      if (!asked || typeof asked.username !== 'string' || !publicKey(asked.box) || !publicKey(asked.sig))
        fail('failed-precondition', 'Invalid membership request');
      const no = canJoin(group.members, theirs.length, max);
      if (no) fail('failed-precondition', no);
      t.update(g, { members: FieldValue.arrayUnion(target) });
      t.set(g.collection('members').doc(target), {
        username: asked.username,
        box: asked.box,
        sig: asked.sig,
      });
      t.set(userRef(target), { groups: FieldValue.arrayUnion(g.id) }, { merge: true });
    }
    t.delete(ref);
  });
  return {};
});
export async function leave(actor, chatId, target) {
  const g = chatRef(chatId);
  await db().runTransaction(async t => {
    const group = (await t.get(g)).data();
    if (!canRemove(group, actor, target)) fail('permission-denied', 'Not allowed');
    const closing = target === group.owner;
    for (const m of closing ? group.members : [target]) {
      t.set(userRef(m), { groups: FieldValue.arrayRemove(g.id) }, { merge: true });
      t.delete(g.collection('members').doc(m));
    }
    if (!closing) return t.update(g, { members: FieldValue.arrayRemove(target) });
    t.delete(g);
    t.delete(db().doc(`chatSecrets/${g.id}`));
  });
}
export const removeMember = call(async (uid, data) => { await leave(uid, data.chatId, String(data.target || uid)); return {}; });
export const rekey = call(async (uid, data) => {
  const me = await profile(uid, data);
  const ids = await syncGroups(uid);
  for (const id of ids) {
    const group = (await chatRef(id).get()).data();
    if (group?.members?.includes(uid)) await db().doc(`groups/${id}/members/${uid}`).set(me);
  }
  return {};
});
async function syncGroups(uid) {
  const ref = userRef(uid), ids = (await ref.get()).data()?.groups ?? [], valid = [];
  for (const id of ids) {
    const groupRef = chatRef(id), group = (await groupRef.get()).data();
    if (group && (group.members?.includes(uid) || (await groupRef.collection('requests').doc(uid).get()).exists))
      valid.push(id);
  }
  if (valid.length !== ids.length) await ref.set({ groups: valid }, { merge: true });
  return valid;
}
export const myChats = call(async uid => {
  const ids = await syncGroups(uid);
  const chats = await Promise.all(ids.map(async id => {
    const g = chatRef(id), d = (await g.get()).data(), owner = d?.owner === uid;
    if (!d?.members?.includes(uid)) return null;
    const requests = owner ? (await g.collection('requests').limit(30).get()).docs.map(r => ({ uid: r.id, username: r.data().username })) : [];
    return d && { id, name: d.name, owner, requests };
  }));
  return { chats: chats.filter(Boolean) };
});
