import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { initializeAppCheck, ReCaptchaV3Provider } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js';
import { getAuth, signInAnonymously, signInWithCustomToken } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { getFirestore, collection, doc, getDoc, setDoc, onSnapshot, query, where, orderBy, Timestamp, Bytes } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js';
import * as cfg from './config.js';
import { toMono, lockImage, unlockImage, MARK } from './image.mjs';
import { keypad } from './keypad.mjs';
import { start, press } from './calc.mjs';
import { newIdentity, seal, open, text, b64 } from './envelope.mjs';

const $ = id => document.getElementById(id);
const show = id => { for (const s of document.querySelectorAll('section')) s.hidden = s.id !== id; };
const guard = fn => async () => { $('err').textContent = ''; try { await fn(); } catch (e) { $('err').textContent = e.message; } };

let calc = start(), typed = '', entry = cfg.accessCode, off = false, taps = 0, tapTimer;
$('logo').onclick = () => { // seven taps: light or dark
  taps++; clearTimeout(tapTimer);
  tapTimer = setTimeout(() => { if (taps === 7) document.body.classList.toggle('light'); taps = 0; }, 700);
};
function door() {
  const d = Object.assign(document.createElement('div'), { id: 'door', innerHTML: '<i></i><i></i>' });
  document.body.append(d); setTimeout(() => d.remove(), 1700);
}
function key(k) {
  typed = (typed + k).slice(-24);
  if (!off && typed.endsWith(entry)) { door(); typed = ''; calc = start(); $('lcd').textContent = '0'; return show('gate'); }
  calc = press(calc, k); $('lcd').textContent = calc.shown;
}
for (const k of ['C','⌫','%','/','7','8','9','*','4','5','6','-','1','2','3','+','0','.','=']) {
  const b = document.createElement('button'); b.textContent = k; b.onclick = () => key(k); $('keys').append(b);
}
addEventListener('keydown', e => {
  if ($('calc').hidden) return;
  const k = { Enter: '=', Backspace: '⌫', Escape: 'C' }[e.key] ?? e.key;
  if (/^[0-9.+\-*\/%=C⌫]$/.test(k)) { e.preventDefault(); key(k); }
});

// IndexedDB keeps the non-extractable CryptoKeys between visits
const idb = new Promise((ok, no) => { const r = indexedDB.open('c', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const store = async (mode, f) => { const d = await idb; return new Promise((ok, no) => { const r = f(d.transaction('s', mode).objectStore('s')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
const load = () => store('readonly', s => s.get('me'));
const save = me => store('readwrite', s => s.put(me, 'me'));
const pinHash = async (pin, salt) => b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
  await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']), 256));

const hidePad = keypad();
let stopAlert;
let fb, me, stop, timer, session = 0;
const images = new Map();
const dropImages = () => { images.forEach(u => URL.revokeObjectURL(u)); images.clear(); };
function services() {
  if (fb) return fb;
  if (cfg.firebase.apiKey === 'SET_ME') throw new Error('Set web/config.js first');
  const app = initializeApp(cfg.firebase);
  initializeAppCheck(app, { provider: new ReCaptchaV3Provider(cfg.appCheckSiteKey), isTokenAutoRefreshEnabled: true });
  return fb = { auth: getAuth(app), db: getFirestore(app), fn: getFunctions(app) };
}
const rawKey = async k => b64(await crypto.subtle.exportKey('raw', k));
const pub = (s, name) => crypto.subtle.importKey('raw', Uint8Array.from(atob(s), c => c.charCodeAt(0)), { name }, true, name === 'Ed25519' ? ['verify'] : []);

const call = async (name, data) => (await httpsCallable(services().fn, name)(data)).data;
const next = () => list();
const div = (text, cls) => Object.assign(document.createElement('div'), { textContent: text, className: cls ?? '' });
async function list() {
  halt(); show('lobby');
  const { chats } = await call('myChats');
  $('chats').replaceChildren(...chats.flatMap(c => {
    const row = div(c.name + '  (ID ' + c.id + ')', 'row');
    row.onclick = guard(async () => { me.groupId = c.id; $('title').textContent = c.name; $('log').textContent = ''; enterChat(); });
    return [row, ...c.requests.map(r => {
      const ask = div(r.username + ' wants to join ' + c.name);
      for (const [label, ok] of [['APPROVE', true], ['REJECT', false]])
        ask.append(Object.assign(document.createElement('button'), { textContent: label, onclick: guard(async () => { await call('approve', { chatId: c.id, uid: r.uid, ok }); await list(); }) }));
      return ask;
    })];
  }));
}
$('back').onclick = guard(list);
const halt = () => { session++; stop?.(); clearInterval(timer); dropImages(); };
function reveal(code) { $('recovery').textContent = code; show('saved'); }
$('ok').onclick = () => { $('recovery').textContent = ''; next(); };
const keys = async () => ({ box: await rawKey(me.id.box.publicKey), sig: await rawKey(me.id.sig.publicKey) });
function takePin() {
  const pin = $('pin').value; $('pin').value = '';
  if (pin.length < 6) throw new Error('PIN: 6+ characters');
  return pin;
}
async function ready() {
  const { auth } = services(); await auth.authStateReady();
  if (!auth.currentUser) await signInAnonymously(auth);
  return auth;
}
async function remember(auth, pin, groupId) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  me = { uid: auth.currentUser.uid, salt, pin: await pinHash(pin, salt), id: await newIdentity(), groupId };
  await save(me);
}
$('enter').onclick = guard(async () => {
  const pin = takePin(), auth = await ready();
  me = await load();
  if (!me) throw new Error('No account here. Create one or log in');
  if (await pinHash(pin, me.salt) !== me.pin) { me = null; throw new Error('Wrong PIN'); }
  if (me.uid !== auth.currentUser.uid) throw new Error('Session ended. Log in with your recovery code');
  next();
});
const take = id => { const v = $(id).value; $(id).value = ''; return v; };
$('signup').onclick = guard(async () => {
  if (await load()) throw new Error('This browser already holds an account');
  const pin = takePin(), auth = await ready();
  const { code } = await call('signup', { username: $('user').value, password: take('pass'), answer: take('pet') });
  await remember(auth, pin, null); reveal(code);
});
async function signIn(name, data) {
  const pin = takePin(), auth = await ready(), r = await call(name, data);
  await signInWithCustomToken(auth, r.token);
  await remember(auth, pin, null); await call('rekey', await keys());
  r.code ? reveal(r.code) : next();
}
$('login').onclick = guard(() => signIn('login', { username: $('user').value, password: take('pass') }));
$('restore').onclick = guard(() => signIn('recoverAccount', { username: $('user').value, password: take('pass'), answer: take('pet'), code: take('rc').trim() }));
$('regen').onclick = guard(async () => { const { code } = await call('regenerate'); halt(); reveal(code); });
$('leave').onclick = guard(async () => {
  await call('removeMember', { chatId: me.groupId, target: $('target').value.trim() });
  if (!$('target').value.trim()) { session++; stop?.(); clearInterval(timer); dropImages(); delete me.groupId; await list(); }
  $('target').value = '';
});
$('create').onclick = guard(async () => { await call('createGroup', { chatId: $('cid').value, name: $('cname').value, password: $('cpass').value, ...await keys() }); $('cpass').value = ''; await list(); });
$('join').onclick = guard(async () => {
  await call('joinGroup', { chatId: $('cid').value.trim(), password: $('cpass').value, ...await keys() }); $('cpass').value = '';
  $('err').textContent = 'Request sent. Wait for approval.';
});

function enterChat() {
  show('chat');
  $('info').textContent = '';
  const { db } = services(), run = ++session;
  let docs = [];
  const render = async () => {
    const lines = await Promise.all(docs.filter(d => d.expiresAt.toMillis() > Date.now()).map(async d => {
      try {
        const k = (await getDoc(doc(db, 'groups', me.groupId, 'members', d.senderId))).data();
        const m = { ...d, expiresAt: d.expiresAt.toMillis() };
        const body = text(await open(m, me.uid, me.id, await pub(k.sig, 'Ed25519')));
        if (!body.startsWith(MARK)) return { from: k.username, text: body, mine: d.senderId === me.uid };
        if (!images.has(d.id)) {
          const info = JSON.parse(body.slice(MARK.length));
          const parts = await Promise.all(Array.from({ length: info.n }, async (_, i) =>
            (await getDoc(doc(db, 'imageChunks', d.id + '_' + i))).data().data.toUint8Array()));
          const url = URL.createObjectURL(new Blob([await unlockImage(parts, info, d.id)], { type: 'image/png' }));
          if (run !== session) return URL.revokeObjectURL(url);
          images.set(d.id, url);
        }
        return { from: k.username, url: images.get(d.id), mine: d.senderId === me.uid };
      } catch { return '[unreadable]'; }
    }));
    if (run !== session) return; // blacked out while decrypting
    for (const [id, url] of images) if (!docs.some(d => d.id === id && d.expiresAt.toMillis() > Date.now())) { URL.revokeObjectURL(url); images.delete(id); }
    $('log').replaceChildren(...lines.map(t => {
      if (typeof t === 'string') return div(t, 'msg');
      const row = div(t.from, 'msg' + (t.mine ? ' mine' : ''));
      row.append(t.url ? Object.assign(new Image(), { src: t.url, alt: 'image' }) : div(t.text));
      return row;
    }));
  };
  stop = onSnapshot(query(collection(db, 'messages'), where('groupId', '==', me.groupId),
    where('expiresAt', '>', Timestamp.fromMillis(Date.now() + 60000)), orderBy('expiresAt')),
    s => { docs = s.docs.map(d => d.data()); render(); }, e => $('err').textContent = e.message);
  timer = setInterval(render, 15000);
  stopAlert?.();
  stopAlert = onSnapshot(doc(db, 'config', 'alert'), d => {
    const a = d.data();
    $('notice').textContent = a && a.expiresAt.toMillis() > Date.now() ? 'CASIO: ' + a.text : '';
  });
}
async function post(bytes, ref = doc(collection(services().db, 'messages')), expiresAt = Date.now() + 86100000) {
  const { db } = services(), to = {};
  for (const id of (await getDoc(doc(db, 'groups', me.groupId))).data().members)
    to[id] = await pub((await getDoc(doc(db, 'groups', me.groupId, 'members', id))).data().box, 'X25519');
  const meta = { id: ref.id, groupId: me.groupId, senderId: me.uid, expiresAt };
  const m = await seal(meta, bytes, me.id, to);
  await setDoc(ref, { ...m, expiresAt: Timestamp.fromMillis(m.expiresAt) });
}
$('send').onclick = guard(async () => {
  const body = $('msg').value.trim(); if (!body) return;
  await post(new TextEncoder().encode(body)); $('msg').value = '';
});
$('photo').onchange = guard(async () => {
  const file = $('photo').files[0]; $('photo').value = '';
  if (!file) return;
  const bmp = await createImageBitmap(file), scale = Math.min(1, 480 / Math.max(bmp.width, bmp.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bmp.width * scale)), height: Math.max(1, Math.round(bmp.height * scale)) });
  const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, c.width, c.height);
  const frame = g.getImageData(0, 0, c.width, c.height); toMono(frame.data, c.width); g.putImageData(frame, 0, 0);
  const png = new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/png'))).arrayBuffer());
  const { db } = services(), ref = doc(collection(db, 'messages')), expiresAt = Date.now() + 86100000;
  const { parts, info } = await lockImage(png, ref.id), base = { groupId: me.groupId, senderId: me.uid, messageId: ref.id };
  $('err').textContent = 'Sending image...';
  for (const [i, part] of parts.entries())
    await setDoc(doc(db, 'imageChunks', ref.id + '_' + i), { ...base, expiresAt: Timestamp.fromMillis(expiresAt), data: Bytes.fromUint8Array(part) });
  await post(new TextEncoder().encode(MARK + JSON.stringify(info)), ref, expiresAt);
  $('err').textContent = '';
});
function blackout() {
  hidePad?.(); stopAlert?.(); $('notice').textContent = '';
  session++; stop?.(); clearInterval(timer); dropImages(); me = null;
  for (const id of ['log', 'info', 'err']) $(id).textContent = '';
  for (const i of document.querySelectorAll('input')) i.value = '';
  calc = start(); typed = ''; $('lcd').textContent = '0'; show('calc');
  document.querySelector('main').hidden = true;
}
$('black').onclick = blackout;
document.onclick = e => { const m = document.querySelector('main'); if (m.hidden && e.target.id !== 'black') m.hidden = false; };
try { // shutdown switch and current entry code
  onSnapshot(doc(services().db, 'config', 'app'), d => {
    off = d.data()?.off === true; entry = d.data()?.code ?? cfg.accessCode;
    if (off) blackout(), document.querySelector('main').hidden = false;
  });
} catch {}
