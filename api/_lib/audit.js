// Catatan audit: siapa melakukan apa, kapan. Hanya server yang menulis & membaca
// (koleksi auditLogs ditolak semua oleh firestore.rules). Ditampilkan di /admin → RIWAYAT.
//
// Tidak pernah menyimpan PIN, password, kode, atau nomor WA. Alamat IP disimpan
// sebagai sidik (hash) pendek: cukup untuk melihat "dari jaringan yang sama", tidak bisa dibalik.
import { firebase, FieldValue } from './firebase.js';
import { clientIp } from './http.js';
import { ipKey, getPepper } from './crypto.js';

/**
 * @param req  permintaan HTTP (untuk sidik IP), boleh null
 * @param {{
 *   actor: {type:'admin'|'owner'|'user'|'anon', id?:string, name?:string},
 *   action: string,
 *   ok?: boolean,
 *   store?: {id:string, name?:string},
 *   target?: {uid?:string, username?:string, name?:string},
 *   detail?: string,
 * }} entry
 */
export async function audit(req, entry) {
  try {
    let ip = null;
    try {
      ip = req ? ipKey(clientIp(req), getPepper()).slice(0, 10) : null;
    } catch {
      /* tanpa IP */
    }
    await firebase().db.collection('auditLogs').add({
      at: FieldValue.serverTimestamp(),
      atMs: Date.now(),
      ip,
      ok: entry.ok !== false,
      action: entry.action,
      actor: compact(entry.actor),
      store: compact(entry.store),
      target: compact(entry.target),
      detail: entry.detail ? String(entry.detail).slice(0, 200) : null,
    });
  } catch (e) {
    // Gagal mencatat tidak boleh menggagalkan tindakannya.
    console.error('[audit]', e && e.message);
  }
}

function compact(o) {
  if (!o) return null;
  const out = {};
  for (const [k, v] of Object.entries(o)) if (v != null && v !== '') out[k] = String(v).slice(0, 80);
  return Object.keys(out).length ? out : null;
}

/** Data anggota untuk dicatat (diambil SEBELUM tindakan, supaya tetap ada walau akunnya dihapus). */
export async function memberInfo(storeId, uid) {
  const { db } = firebase();
  const [m, s] = await Promise.all([db.doc(`stores/${storeId}/members/${uid}`).get(), db.doc(`stores/${storeId}`).get()]);
  return {
    store: { id: storeId, name: s.exists ? s.data().name : '' },
    target: m.exists ? { uid, username: m.data().accountCode, name: m.data().displayName } : { uid },
  };
}
