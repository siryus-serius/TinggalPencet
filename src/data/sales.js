import {
  doc,
  collection,
  query,
  where,
  documentId,
  onSnapshot,
  setDoc,
  getDocs,
  writeBatch,
  runTransaction,
  increment,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase.js';
import { lsJson, lsSet } from '../device.js';
import { pad, daysInMonth, isDateKey } from '../lib/dates.js';
import { V1_CATALOG, V1_STORAGE_KEY } from '../lib/catalog.js';

const dayRef = (storeId, date) => doc(db, 'stores', storeId, 'days', date);
export const itemKey = (menuId, price) => `${menuId}_${price}`;

/* ---------------- Catatan yang ditolak server ---------------- */
const REJECT_KEY = 'rekap_rejected';
const rejectSubs = new Set();
export const getRejected = () => lsJson(REJECT_KEY, []);
export function clearRejected() {
  lsSet(REJECT_KEY, null);
  rejectSubs.forEach((f) => f());
}
export function onRejectedChange(fn) {
  rejectSubs.add(fn);
  return () => rejectSubs.delete(fn);
}
function recordRejected(entry) {
  const list = getRejected();
  list.push(entry);
  lsSet(REJECT_KEY, JSON.stringify(list.slice(-50)));
  rejectSubs.forEach((f) => f());
}

/* ---------------- Baca ---------------- */

/** Dengarkan satu hari. cb({data, pending}) */
export function watchDay(storeId, date, cb) {
  return onSnapshot(
    dayRef(storeId, date),
    { includeMetadataChanges: true },
    (snap) => cb({ data: snap.data() || {}, pending: snap.metadata.hasPendingWrites, fromCache: snap.metadata.fromCache }),
    (err) => console.warn('day', err.code),
  );
}

/** Dengarkan satu bulan. cb([{date, items}]) */
export function watchMonth(storeId, y, m, cb) {
  const first = `${y}-${pad(m)}-01`;
  const last = `${y}-${pad(m)}-${pad(daysInMonth(y, m))}`;
  const q = query(collection(db, 'stores', storeId, 'days'), where(documentId(), '>=', first), where(documentId(), '<=', last));
  return onSnapshot(
    q,
    (snap) => cb(snap.docs.map((d) => ({ date: d.id, ...d.data() }))),
    (err) => console.warn('month', err.code),
  );
}

export async function fetchAllDays(storeId) {
  const snap = await getDocs(collection(db, 'stores', storeId, 'days'));
  return snap.docs.map((d) => ({ date: d.id, ...d.data() }));
}

/* ---------------- Tulis ---------------- */

/**
 * Tambah/kurangi cup. Tidak di-await oleh UI: saat offline, catatan diantre di HP
 * dan dikirim otomatis. Kalau server menolak, dicatat supaya muncul peringatan merah.
 */
export function changeQty({ storeId, date, item, delta, uid }) {
  const key = itemKey(item.id, item.price);
  const p = setDoc(
    dayRef(storeId, date),
    {
      items: { [key]: { menuId: item.id, name: item.name, price: item.price, qty: increment(delta) } },
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    },
    { merge: true },
  );
  p.catch((e) => {
    recordRejected({ date, name: item.name, delta, at: Date.now(), code: e.code || 'error' });
  });
  return p;
}

/** Ganti seluruh isi beberapa hari (pulihkan backup). entries: [{date, items}] */
export async function replaceDays(storeId, entries, uid) {
  for (let i = 0; i < entries.length; i += 400) {
    const batch = writeBatch(db);
    entries.slice(i, i + 400).forEach((e) => {
      batch.set(dayRef(storeId, e.date), { items: e.items, updatedAt: serverTimestamp(), updatedBy: uid, restoredAt: serverTimestamp() });
    });
    await batch.commit();
  }
}

/* ---------------- Data v1 di HP ini ---------------- */

const V1_DONE_KEY = 'rekap_v1_migrated_dates';

export function readV1() {
  const data = lsJson(V1_STORAGE_KEY, {});
  const done = new Set(lsJson(V1_DONE_KEY, []));
  const pending = Object.keys(data)
    .filter((d) => isDateKey(d) && !done.has(d))
    .filter((d) => Object.values(data[d] || {}).some((q) => Number(q) > 0))
    .sort();
  return { data, pending };
}

/**
 * Kirim data v1 ke toko. Per tanggal dalam satu transaksi:
 * kalau penanda migrasi di cloud sudah ada → dilewati (tidak dobel).
 */
export async function migrateV1({ storeId, uid, onProgress }) {
  const { data, pending } = readV1();
  const done = new Set(lsJson(V1_DONE_KEY, []));
  let sent = 0;
  let skipped = 0;
  for (const date of pending) {
    const migRef = doc(db, 'stores', storeId, 'migrations', `${uid}_${date}`);
    const result = await runTransaction(db, async (tx) => {
      const mig = await tx.get(migRef);
      if (mig.exists()) return 'skip';
      const items = {};
      Object.entries(data[date]).forEach(([menuId, qty]) => {
        const q = Number(qty) || 0;
        const m = V1_CATALOG[menuId];
        if (q <= 0 || !m) return;
        items[itemKey(menuId, m.price)] = { menuId, name: m.name, price: m.price, qty: increment(q) };
      });
      tx.set(dayRef(storeId, date), { items, updatedAt: serverTimestamp(), updatedBy: uid }, { merge: true });
      tx.set(migRef, { uid, date, at: serverTimestamp() });
      return 'sent';
    });
    if (result === 'sent') sent++;
    else skipped++;
    done.add(date);
    lsSet(V1_DONE_KEY, JSON.stringify([...done]));
    onProgress?.(sent + skipped, pending.length);
  }
  return { sent, skipped };
}
