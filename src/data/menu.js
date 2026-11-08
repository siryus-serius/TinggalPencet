import { doc, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase.js';

export async function saveMenuItem(storeId, item) {
  const { id, ...rest } = item;
  await setDoc(doc(db, 'stores', storeId, 'menu', id), rest, { merge: true });
}

export function newMenuId() {
  return 'M' + Date.now().toString(36).toUpperCase();
}

/** Tukar urutan dua menu. */
export async function swapOrder(storeId, a, b) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'stores', storeId, 'menu', a.id), { order: b.order });
  batch.update(doc(db, 'stores', storeId, 'menu', b.id), { order: a.order });
  await batch.commit();
}

/** Rapikan nomor urut supaya unik (1, 2, 3, …). */
export async function normalizeOrder(storeId, menu) {
  const sorted = [...menu].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
  const batch = writeBatch(db);
  let changed = false;
  sorted.forEach((m, i) => {
    if (m.order !== i + 1) {
      batch.update(doc(db, 'stores', storeId, 'menu', m.id), { order: i + 1 });
      changed = true;
    }
  });
  if (changed) await batch.commit();
}
