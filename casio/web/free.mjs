import { createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { doc, collection, getDoc, getDocs, setDoc, deleteDoc, writeBatch, query, where, arrayUnion, arrayRemove, Timestamp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
// Free-plan backend: no Cloud Functions. firestore.rules enforces every permission.
const clean = s => { const v = String(s ?? '').trim().toLowerCase(); if (!/^[a-z0-9_]{3,20}$/.test(v)) throw new Error('Use 3-20 letters, digits or _'); return v; };
const proof = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');

export async function free({ auth, db }, name, data = {}) {
  const email = () => clean(data.username) + '@casio.invalid';
  if (name === 'signup') {
    if (String(data.password).length < 8) throw new Error('Password: 8+ characters');
    const { user } = await createUserWithEmailAndPassword(auth, email(), data.password);
    await setDoc(doc(db, 'accounts', user.uid), { username: clean(data.username), createdAt: Timestamp.now() });
    return {};
  }
  if (name === 'login') { await signInWithEmailAndPassword(auth, email(), data.password); return {}; }
  const uid = auth.currentUser.uid, userDoc = doc(db, 'users', uid);
  const group = id => doc(db, 'groups', id), member = (id, who) => doc(db, 'groups', id, 'members', who);
  const me = async () => ({ username: (await getDoc(doc(db, 'accounts', uid))).data().username, box: data.box, sig: data.sig });
  const mine = async () => (await getDocs(query(collection(db, 'groups'), where('members', 'array-contains', uid)))).docs;
  const slots = async () => {
    const saved = (await getDoc(userDoc)).data()?.groups ?? [], mineNow = (await mine()).docs.map(d => d.id);
    const active = new Set(mineNow), groups = [];
    for (const id of saved) {
      if (active.has(id) || (await getDoc(doc(db, 'groups', id, 'requests', uid))).exists()) groups.push(id);
    }
    for (const id of mineNow) if (!groups.includes(id)) groups.push(id);
    if (groups.length !== saved.length || groups.some((id, i) => id !== saved[i]))
      await setDoc(userDoc, { groups });
    return groups;
  };
  const reserve = async (batch, id) => {
    const held = await slots();
    if (!held.includes(id) && held.length >= 3) throw new Error('Chat limit reached');
    batch.set(userDoc, { groups: arrayUnion(id) }, { merge: true });
  };
  if (name === 'createGroup') {
    const id = clean(data.chatId), batch = writeBatch(db);
    if (String(data.password).length < 6 || !String(data.name).trim()) throw new Error('Name, and password of 6+ characters');
    await reserve(batch, id);
    batch.set(group(id), { name: String(data.name).trim().slice(0, 30), owner: uid, members: [uid] });
    batch.set(member(id, uid), await me());
    batch.set(doc(db, 'chatSecrets', id), { proof: await proof(id + data.password) });
    await batch.commit().catch(() => { throw new Error('That chat ID may be taken'); });
  } else if (name === 'joinGroup') {
    const id = clean(data.chatId), batch = writeBatch(db);
    await reserve(batch, id);
    batch.set(doc(db, 'groups', id, 'requests', uid), { ...await me(), proof: await proof(id + data.password) });
    await batch.commit().catch(() => { throw new Error('Wrong chat ID or password'); });
  } else if (name === 'approve') {
    const request = doc(db, 'groups', data.chatId, 'requests', data.uid), batch = writeBatch(db);
    if (data.ok) {
      const { username, box, sig } = (await getDoc(request)).data();
      batch.update(group(data.chatId), { members: arrayUnion(data.uid) });
      batch.set(member(data.chatId, data.uid), { username, box, sig });
    }
    batch.delete(request); await batch.commit();
  } else if (name === 'removeMember') {
    const id = data.chatId, target = data.target || uid, g = (await getDoc(group(id))).data();
    if (target === g.owner) {
      const requests = (await getDocs(collection(db, 'groups', id, 'requests'))).docs;
      for (let i = 0; i < requests.length; i += 450) {
        const batch = writeBatch(db);
        requests.slice(i, i + 450).forEach(r => batch.delete(r.ref));
        await batch.commit();
      }
    }
    const batch = writeBatch(db);
    if (target === g.owner) {
      g.members.forEach(m => batch.delete(member(id, m)));
      batch.delete(group(id)); batch.delete(doc(db, 'chatSecrets', id));
    } else { batch.update(group(id), { members: arrayRemove(target) }); batch.delete(member(id, target)); }
    if (target === uid) batch.set(userDoc, { groups: arrayRemove(id) }, { merge: true });
    await batch.commit();
  } else if (name === 'rekey') {
    const value = await me();
    for (const g of await mine()) await setDoc(member(g.id, uid), value);
  } else if (name === 'myChats') {
    await slots();
    const chats = [];
    for (const g of await mine()) {
      const owner = g.data().owner === uid;
      const requests = owner ? (await getDocs(collection(db, 'groups', g.id, 'requests'))).docs.map(r => ({ uid: r.id, username: r.data().username })) : [];
      chats.push({ id: g.id, name: g.data().name, owner, requests });
      for (const kind of ['messages', 'imageChunks']) // remove expired data
        (await getDocs(query(collection(db, kind), where('groupId', '==', g.id), where('expiresAt', '<=', Timestamp.now())))).forEach(d => deleteDoc(d.ref).catch(() => {}));
    }
    return { chats };
  }
  return {};
}
