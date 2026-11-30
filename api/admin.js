// POST /api/admin  — tindakan Pemilik (dan persetujuan HP oleh akun sendiri).
// Setiap tindakan dicatat di auditLogs (lihat /admin → RIWAYAT).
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
import { audit, memberInfo } from './_lib/audit.js';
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

const actorOf = (c) => ({ type: 'owner', id: c.user.accountCode, name: c.user.displayName });

/** Tindakan Pemilik pada satu anggota tokonya, lalu dicatat. */
async function ownerAction(body, req, action, fn, detail) {
  const c = await context(req);
  requireOwner(c);
  const uid = targetUid(body);
  await accountRefByUid(c.storeId, uid);
  const info = await memberInfo(c.storeId, uid);
  const out = (await fn(c, uid)) || { ok: true };
  await audit(req, { actor: actorOf(c), action, ...info, detail: typeof detail === 'function' ? detail(out) : detail });
  return out;
}

export default route({
  /** Buat akun anggota baru + PIN awal (24 jam). */
  async createMember(body, req) {
    const c = await context(req);
    requireOwner(c);
    const nickname = str(body.nickname, 30);
    const r = await addMember({ storeId: c.storeId, nickname, username: body.username, role: body.role });
    const info = await memberInfo(c.storeId, r.uid);
    await audit(req, { actor: actorOf(c), action: 'akun.dibuat', ...info, detail: body.role });
    return { ...r, accountCode: displayAccountCode(r.accountCode) };
  },

  /** Ganti username anggota (termasuk diri sendiri). */
  async renameMember(body, req) {
    return ownerAction(body, req, 'akun.ganti_username',
      async (c, uid) => ({ accountCode: displayAccountCode(await renameAccount(c.storeId, uid, body.username)) }),
      (o) => '→ ' + o.accountCode);
  },

  /** Lupa PIN: buat PIN sementara 24 jam + buka kunci. */
  async resetPin(body, req) {
    return ownerAction(body, req, 'akun.reset_pin', async (c, uid) => {
      const r = await resetMemberPin(c.storeId, uid);
      return { ...r, accountCode: displayAccountCode(r.accountCode) };
    });
  },

  /** Buka kunci tanpa mengganti PIN. */
  async unlock(body, req) {
    return ownerAction(body, req, 'akun.buka_kunci', (c, uid) => unlockMember(c.storeId, uid));
  },

  async setRole(body, req) {
    return ownerAction(body, req, 'akun.ubah_peran', (c, uid) => setMemberRole(c.storeId, uid, body.role), '→ ' + str(body.role, 20));
  },

  /** Hapus anggota beserta akun, HP, dan data pribadinya (nomor WA). */
  async removeMember(body, req) {
    return ownerAction(body, req, 'akun.dihapus', (c, uid) => removeMember(c.storeId, uid));
  },

  /** Keluarkan semua HP milik anggota (mis. HP dicuri). */
  async revokeMemberDevices(body, req) {
    return ownerAction(body, req, 'akun.keluarkan_hp', (c, uid) => revokeDevices(uid, { storeId: c.storeId }));
  },

  /** Ganti nama toko (Pemilik). */
  async renameStore(body, req) {
    const c = await context(req);
    requireOwner(c);
    const name = str(body.name, 40);
    if (!name) throw new HttpError(400, 'Nama toko belum diisi.');
    const ref = firebase().db.doc(`stores/${c.storeId}`);
    const old = (await ref.get()).data()?.name || '';
    if (old === name) return { ok: true, name };
    await ref.update({ name });
    await audit(req, { actor: actorOf(c), action: 'toko.diubah', store: { id: c.storeId, name }, detail: `nama: ${old} → ${name}` });
    return { ok: true, name };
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
  const info = await memberInfo(c.storeId, uid);
  await audit(req, {
    actor: { type: c.role === 'owner' ? 'owner' : 'user', id: c.user.accountCode, name: c.user.displayName },
    action: status === 'active' ? 'hp.diizinkan' : 'hp.ditolak',
    ...info,
    detail: dev.data().label,
  });
  return { ok: true };
}
