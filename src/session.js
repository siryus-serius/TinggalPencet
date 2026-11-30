// Status sesi: siapa yang login, HP-nya aktif atau tidak, toko, peran, menu.
import { onAuthStateChanged, signInWithCustomToken, signOut } from 'firebase/auth';
import { doc, collection, onSnapshot, updateDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from './firebase.js';
import { getDeviceId, deviceLabel, getSavedAccountCode, saveAccountCode } from './device.js';

export const S = {
  phase: 'boot', // boot | login | loading | pending | changePin | app
  uid: null,
  did: null,
  user: null, // users/{uid}
  storeId: null,
  store: null,
  member: null,
  role: null,
  menu: [],
  menuLoaded: false,
  message: null, // pesan untuk layar masuk (mis. "HP ini dikeluarkan")
};

const subs = new Set();
export function subscribe(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}
function emit() {
  subs.forEach((fn) => {
    try {
      fn(S);
    } catch (e) {
      console.error(e);
    }
  });
}

let unsubs = [];
let storeUnsubs = [];
function stopAll() {
  [...unsubs, ...storeUnsubs].forEach((u) => u());
  unsubs = [];
  storeUnsubs = [];
}

function computePhase() {
  if (S.phase === 'login' || S.phase === 'pending') return;
  if (!S.user) S.phase = 'loading';
  else if (S.user.mustChangePin) S.phase = 'changePin';
  else if (S.store && S.member && S.menuLoaded) S.phase = 'app';
  else S.phase = 'loading';
}

async function tokenDid(user) {
  try {
    const r = await Promise.race([user.getIdTokenResult(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))]);
    if (typeof r.claims.did === 'string') return r.claims.did;
  } catch {
    /* offline: pakai ID yang tersimpan */
  }
  return getDeviceId();
}

export function startSession() {
  onAuthStateChanged(auth, async (user) => {
    stopAll();
    Object.assign(S, { uid: null, did: null, user: null, storeId: null, store: null, member: null, role: null, menu: [], menuLoaded: false });
    if (!user) {
      S.phase = 'login';
      emit();
      return;
    }
    S.uid = user.uid;
    S.phase = 'loading';
    emit();
    S.did = await tokenDid(user);
    watchDevice();
  });
}

function watchDevice() {
  let started = false;
  const ref = doc(db, 'users', S.uid, 'devices', S.did);
  unsubs.push(
    onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          if (snap.metadata.fromCache) return; // belum ada cache & offline: tunggu
          forceLogout('HP ini belum terdaftar. Silakan masuk lagi.');
          return;
        }
        const status = snap.data().status;
        if (status === 'revoked') {
          forceLogout('HP ini sudah dikeluarkan dari akun. Silakan masuk lagi.');
          return;
        }
        if (status === 'pending') {
          S.phase = 'pending';
          emit();
          return;
        }
        if (status === 'active') {
          if (S.phase === 'pending') S.phase = 'loading';
          if (!started) {
            started = true;
            watchUser();
            touchDevice();
          }
          computePhase();
          emit();
        }
      },
      (err) => console.warn('device', err.code),
    ),
  );
}

function watchUser() {
  unsubs.push(
    onSnapshot(
      doc(db, 'users', S.uid),
      (snap) => {
        if (!snap.exists()) {
          if (!snap.metadata.fromCache) forceLogout('Akun tidak ditemukan.');
          return;
        }
        S.user = snap.data();
        // Username diganti Pemilik → perbarui username yang diingat HP ini.
        if (S.user.accountCode && getSavedAccountCode() !== S.user.accountCode) saveAccountCode(S.user.accountCode);
        if (S.user.storeId && S.user.storeId !== S.storeId) {
          S.storeId = S.user.storeId;
          watchStore();
        }
        computePhase();
        emit();
      },
      (err) => console.warn('user', err.code),
    ),
  );
}

function watchStore() {
  storeUnsubs.forEach((u) => u());
  storeUnsubs = [];
  const sid = S.storeId;
  storeUnsubs.push(
    onSnapshot(doc(db, 'stores', sid), (snap) => {
      S.store = snap.exists() ? { id: sid, ...snap.data() } : null;
      computePhase();
      emit();
    }, (err) => console.warn('store', err.code)),
    onSnapshot(doc(db, 'stores', sid, 'members', S.uid), (snap) => {
      if (!snap.exists()) {
        if (!snap.metadata.fromCache) forceLogout('Akun ini sudah dikeluarkan dari toko.');
        return;
      }
      S.member = snap.data();
      S.role = S.member.role;
      computePhase();
      emit();
    }, (err) => console.warn('member', err.code)),
    onSnapshot(collection(db, 'stores', sid, 'menu'), (snap) => {
      S.menu = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      S.menuLoaded = true;
      computePhase();
      emit();
    }, (err) => console.warn('menu', err.code)),
  );
}

function touchDevice() {
  updateDoc(doc(db, 'users', S.uid, 'devices', S.did), { lastSeenAt: serverTimestamp(), label: deviceLabel() }).catch(() => {});
}

export async function signInWithToken(token) {
  S.message = null;
  await signInWithCustomToken(auth, token);
}

export async function forceLogout(message) {
  S.message = message || null;
  stopAll();
  await signOut(auth).catch(() => {});
}

export async function logout() {
  await forceLogout(null);
}

/** Paksa render ulang (mis. setelah data lokal berubah). */
export const refresh = emit;
