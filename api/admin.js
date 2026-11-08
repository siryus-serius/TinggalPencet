// POST /api/admin  — tindakan Pemilik (dan persetujuan HP oleh akun sendiri).
import { route, HttpError, requireAppCheck, requireUser, requireDeviceId, str } from './_lib/http.js';
import { firebase, FieldValue } from './_lib/firebase.js';
import { randomTempPin } from './_lib/crypto.js';
import { RESET_FIELDS } from './_lib/lockout.js';
import {
  ROLES,
  MAX_OWNERS,
  TEMP_PIN_MS,
  createAccount,
  tempPinFields,
  accountRefByUid,
  revokeDevices,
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

async function ownerCount(storeId) {
  const snap = await firebase().db.collection(`stores/${storeId}/members`).where('role', '==', 'owner').get();
  return snap.size;
}

export default route({
  /** Buat akun anggota baru + PIN awal (24 jam). */
  async createMember(body, req) {
    const c = await context(req);
    requireOwner(c);
    const nickname = str(body.nickname, 30);
    const role = body.role;
    if (!nickname) throw new HttpError(400, 'Nama panggilan belum diisi.');
    if (!ROLES.includes(role)) throw new HttpError(400, 'Peran tidak valid.');
    if (role === 'owner' && (await ownerCount(c.storeId)) >= MAX_OWNERS) {
      throw new HttpError(400, `Pemilik maksimal ${MAX_OWNERS} orang.`);
    }
    const tempPin = randomTempPin();
    const { uid, code } = await createAccount({
      storeId: c.storeId,
      nickname,
      role,
      secretFields: await tempPinFields(tempPin),
    });
    return { uid, accountCode: displayAccountCode(code), tempPin, expiresAt: Date.now() + TEMP_PIN_MS };
  },

  /** Lupa PIN: buat PIN sementara 24 jam + buka kunci. */
  async resetPin(body, req) {
    const c = await context(req);
    requireOwner(c);
    const uid = targetUid(body);
    const { db } = firebase();
    const { accRef, member } = await accountRefByUid(c.storeId, uid);
    const tempPin = randomTempPin();
    await accRef.update({ ...(await tempPinFields(tempPin)), ...RESET_FIELDS });
    await db.doc(`users/${uid}`).update({ mustChangePin: true });
    await member.ref.update({ locked: false });
    return { tempPin, accountCode: displayAccountCode(member.data().accountCode), expiresAt: Date.now() + TEMP_PIN_MS };
  },

  /** Buka kunci tanpa mengganti PIN. */
  async unlock(body, req) {
    const c = await context(req);
    requireOwner(c);
    const { accRef, member } = await accountRefByUid(c.storeId, targetUid(body));
    await accRef.update(RESET_FIELDS);
    await member.ref.update({ locked: false });
    return { ok: true };
  },

  async setRole(body, req) {
    const c = await context(req);
    requireOwner(c);
    const uid = targetUid(body);
    const role = body.role;
    if (!ROLES.includes(role)) throw new HttpError(400, 'Peran tidak valid.');
    const { accRef, member } = await accountRefByUid(c.storeId, uid);
    const current = member.data().role;
    if (current === role) return { ok: true };
    const owners = await ownerCount(c.storeId);
    if (current === 'owner' && owners <= 1) throw new HttpError(400, 'Harus ada minimal satu Pemilik.');
    if (role === 'owner' && owners >= MAX_OWNERS) throw new HttpError(400, `Pemilik maksimal ${MAX_OWNERS} orang.`);
    await member.ref.update({ role });
    await accRef.update({ role });
    return { ok: true };
  },

  /** Hapus anggota beserta akun, HP, dan data pribadinya (nomor WA). */
  async removeMember(body, req) {
    const c = await context(req);
    requireOwner(c);
    const uid = targetUid(body);
    const { db, auth } = firebase();
    const { accRef, member } = await accountRefByUid(c.storeId, uid);
    if (member.data().role === 'owner' && (await ownerCount(c.storeId)) <= 1) {
      throw new HttpError(400, 'Pemilik terakhir tidak bisa dihapus.');
    }
    await revokeDevices(uid, { storeId: c.storeId });
    await db.recursiveDelete(db.doc(`users/${uid}`));
    await accRef.delete();
    await member.ref.delete();
    await auth.revokeRefreshTokens(uid).catch(() => {});
    await auth.deleteUser(uid).catch(() => {});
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
