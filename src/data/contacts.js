// Nomor WA pribadi milik akun yang sedang login.
// Mode 'cloud': users/{uid}/private/settings (hanya akun ini yang bisa baca, ikut ke semua HP akun ini).
// Mode 'local': hanya di HP ini (tidak dikirim ke cloud).
import { doc, onSnapshot, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase.js';
import { lsGet, lsSet, lsJson } from '../device.js';

const modeKey = (uid) => `rekap_wa_mode_${uid}`;
const localKey = (uid) => `rekap_wa_local_${uid}`;
const privRef = (uid) => doc(db, 'users', uid, 'private', 'settings');

export const getMode = (uid) => (lsGet(modeKey(uid)) === 'local' ? 'local' : 'cloud');

const localSubs = new Set();

/** cb(contacts[]) — urut sesuai `order`. */
export function watchContacts(uid, cb) {
  const sort = (list) => [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (getMode(uid) === 'local') {
    const fire = () => cb(sort(lsJson(localKey(uid), [])));
    localSubs.add(fire);
    fire();
    return () => localSubs.delete(fire);
  }
  return onSnapshot(
    privRef(uid),
    (snap) => cb(sort((snap.data() && snap.data().waContacts) || [])),
    (err) => {
      console.warn('contacts', err.code);
      cb([]);
    },
  );
}

export async function saveContacts(uid, contacts) {
  const clean = contacts.map((c, i) => ({
    id: c.id || Math.random().toString(36).slice(2, 10),
    label: c.label,
    number: c.number,
    primary: !!c.primary,
    order: i + 1,
  }));
  if (getMode(uid) === 'local') {
    lsSet(localKey(uid), JSON.stringify(clean));
    localSubs.forEach((f) => f());
    return;
  }
  await setDoc(privRef(uid), { waContacts: clean, updatedAt: serverTimestamp() });
}

/** Pindah tempat simpan. Data dipindah, salinan di tempat lama dihapus. */
export async function switchMode(uid, mode, currentContacts) {
  if (mode === getMode(uid)) return;
  if (mode === 'local') {
    lsSet(localKey(uid), JSON.stringify(currentContacts));
    await deleteDoc(privRef(uid)).catch(() => {});
    lsSet(modeKey(uid), 'local');
  } else {
    lsSet(modeKey(uid), 'cloud');
    await setDoc(privRef(uid), { waContacts: currentContacts, updatedAt: serverTimestamp() });
    lsSet(localKey(uid), null);
  }
}

export async function deleteAllContacts(uid) {
  lsSet(localKey(uid), null);
  localSubs.forEach((f) => f());
  await deleteDoc(privRef(uid)).catch(() => {});
}
