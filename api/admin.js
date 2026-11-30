// POST /api/admin  — tindakan Pemilik (dan persetujuan HP oleh akun sendiri).
import { route, HttpError, requireAppCheck, requireUser, requireDeviceId, str } from './_lib/http.js';
import { firebase, FieldValue } from './_lib/firebase.js';
import {
  accountRefByUid,
  revokeDevices,
  renameAccount,
  addMember,
  resetMemberPin,
  unlockMember,
  setMemberRole,
  removeMember,
} from './_lib/accounts.js';
import { displayAccountCode } from '../src/lib/codes.js';

async function context(req) {
  await requireAppCheck(req);
  const me = await requireUser(req);
  const storeId = me.user.storeId;
  const m = await firebase().db.doc(`stores/${storeId}/members/${me.uid}`).get();
  if (!m.exists) throw new HttpError(403, 'Akun ini bukan anggota toko.');
  return { ...me, storeId, role: m.data().role };
}

function requireOwner(c) {
  if (c.role !== 'owner') throw new HttpError(403, 'Hanya Pemilik yang boleh melakukan ini.');
}

function targetUid(body) {
  const uid = str(body.uid, 128);
  if (!/^[A-Za-z0-9]{10,128}$/.test(uid)) throw new HttpError(400, 'Anggota tidak valid.');
  return uid;
}

export default route({
  /** Buat akun anggota baru + PIN awal (24 jam). */
  async createMember(body, req) {
    const c = await context(req);
    requireOwner(c);
    const r = await addMember({ storeId: c.storeId, nickname: str(body.nickname, 30), username: body.username, role: body.role });
    return { ...r, accountCode: displayAccountCode(r.accountCode) };
  },

  /** Ganti username anggota (termasuk diri sendiri). */
  async renameMember(body, req) {
    const c = await context(req);
    requireOwner(c);
    const code = await renameAccount(c.storeId, targetUid(body), body.username);
    return { accountCode: displayAccountCode(code) };
  },

  /** Lupa PIN: buat PIN sementara 24 jam + buka kunci. */
  async resetPin(body, req) {
    const c = await context(req);
    requireOwner(c);
    const r = await resetMemberPin(c.storeId, targetUid(body));
    return { ...r, accountCode: displayAccountCode(r.accountCode) };
  },

  /** Buka kunci tanpa mengganti PIN. */
  async unlock(body, req) {
    const c = await context(req);
    requireOwner(c);
    await unlockMember(c.storeId, targetUid(body));
    return { ok: true };
  },

  async setRole(body, req) {
    const c = await context(req);
    requireOwner(c);
    await setMemberRole(c.storeId, targetUid(body), body.role);
    return { ok: true };
  },

  /** Hapus anggota beserta akun, HP, dan data pribadinya (nomor WA). */
  async removeMember(body, req) {
    const c = await context(req);
    requireOwner(c);
    await removeMember(c.storeId, targetUid(body));
    return { ok: true };
  },

  /** Keluarkan semua HP milik anggota (mis. HP dicuri). */
  async revokeMemberDevices(body, req) {
    const c = await context(req);
    requireOwner(c);
    const uid = targetUid(body);
    await accountRefByUid(c.storeId, uid);
    await revokeDevices(uid, { storeId: c.storeId });
    return { ok: true };
  },

  /** Izinkan / tolak HP baru. Boleh oleh Pemilik, atau oleh akun yang sama dari HP aktif. */
  async approveDevice(body, req) {
    return decideDevice(body, req, 'active');
  },
  async rejectDevice(body, req) {
    return decideDevice(body, req, 'revoked');
  },
});

async function decideDevice(body, req, status) {
  const c = await context(req);
  const uid = targetUid(body);
  const did = requireDeviceId(body.deviceId);
  if (c.role !== 'owner' && c.uid !== uid) throw new HttpError(403, 'Tidak boleh.');
  const { db } = firebase();
  await accountRefByUid(c.storeId, uid);
  const devRef = db.doc(`users/${uid}/devices/${did}`);
  const dev = await devRef.get();
  if (!dev.exists || dev.data().status !== 'pending') throw new HttpError(404, 'Permintaan sudah tidak ada.');
  await devRef.update({ status, decidedAt: FieldValue.serverTimestamp(), decidedBy: c.uid });
  await db.doc(`stores/${c.storeId}/deviceRequests/${uid}_${did}`).delete().catch(() => {});
  return { ok: true };
}
