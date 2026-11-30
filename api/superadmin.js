// POST /api/superadmin — halaman /admin: kelola semua toko & akun.
// Admin TIDAK bisa melihat data penjualan maupun nomor WA anggota.
// Tanpa App Check (halaman admin tidak memuat Firebase); dijaga password, penguncian, dan batas per IP.
import { route, HttpError, str } from './_lib/http.js';
import { firebase } from './_lib/firebase.js';
import { checkLock } from './_lib/lockout.js';
import { audit, memberInfo } from './_lib/audit.js';
import {
  ROLES,
  addMember,
  createStore,
  deleteStore,
  renameAccount,
  resetMemberPin,
  unlockMember,
  setMemberRole,
  removeMember,
  revokeDevices,
  accountRefByUid,
  requireUsername,
} from './_lib/accounts.js';
import {
  requireAdmin,
  requireAdminUsername,
  requirePassword,
  requireSetupCode,
  hasAdmin,
  createFirstAdmin,
  verifyAdminPassword,
  setAdminPassword,
  issueSession,
  bumpSessions,
  adminRef,
} from './_lib/superadmin.js';

const toMs = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : typeof t === 'number' ? t : null);

async function requireStore(storeId) {
  const id = str(storeId, 64);
  if (!/^[A-Za-z0-9]{10,64}$/.test(id)) throw new HttpError(400, 'Toko tidak valid.');
  const snap = await firebase().db.doc(`stores/${id}`).get();
  if (!snap.exists) throw new HttpError(404, 'Toko tidak ditemukan.');
  return snap;
}

function targetUid(body) {
  const uid = str(body.uid, 128);
  if (!/^[A-Za-z0-9]{10,128}$/.test(uid)) throw new HttpError(400, 'Akun tidak valid.');
  return uid;
}

const actorOf = (me) => ({ type: 'admin', id: me.username, name: me.username });

/** Tindakan admin pada satu akun: pastikan toko ada & akun anggota toko itu, lalu catat. */
async function memberAction(body, req, action, fn, detail) {
  const me = await requireAdmin(req);
  const store = await requireStore(body.storeId);
  const uid = targetUid(body);
  await accountRefByUid(store.id, uid);
  const info = await memberInfo(store.id, uid);
  const out = (await fn(store.id, uid)) || { ok: true };
  await audit(req, { actor: actorOf(me), action, ...info, detail: typeof detail === 'function' ? detail(out) : detail });
  return out;
}

export default route({
  /* ---------------- Masuk ---------------- */

  /** Sudah ada admin? (menentukan layar: buat admin pertama / masuk) */
  async status(body, req) {
    return { hasAdmin: await hasAdmin() };
  },

  /** Admin pertama: SETUP_CODE + username + password. */
  async bootstrap(body, req) {
    const username = requireAdminUsername(body.username);
    const password = requirePassword(body.password, username);
    await requireSetupCode(body.setupCode, req);
    const s = await createFirstAdmin(username, password);
    await audit(req, { actor: { type: 'admin', id: username, name: username }, action: 'admin.dibuat' });
    return s;
  },

  /** Lupa password admin: SETUP_CODE + username + password baru. */
  async recover(body, req) {
    const username = requireAdminUsername(body.username);
    const password = requirePassword(body.password, username);
    await requireSetupCode(body.setupCode, req);
    const ref = adminRef(username);
    if (!(await ref.get()).exists) throw new HttpError(404, 'Username admin tidak ditemukan.');
    const s = await setAdminPassword(ref, username, password);
    await audit(req, { actor: { type: 'admin', id: username, name: username }, action: 'admin.pulihkan_password', detail: 'pakai Kode Penyiapan' });
    return s;
  },

  async login(body, req) {
    const { username, acc } = await verifyAdminPassword(body.username, body.password, req);
    await audit(req, { actor: { type: 'admin', id: username, name: username }, action: 'admin.masuk' });
    return issueSession(username, acc.sessionVersion || 0);
  },

  async changePassword(body, req) {
    const me = await requireAdmin(req);
    const password = requirePassword(body.newPassword, me.username);
    if (String(body.oldPassword) === password) throw new HttpError(400, 'Password baru harus berbeda.');
    const { ref } = await verifyAdminPassword(me.username, body.oldPassword, req);
    const s = await setAdminPassword(ref, me.username, password);
    await audit(req, { actor: actorOf(me), action: 'admin.ganti_password' });
    return s;
  },

  /** Keluarkan semua sesi admin (semua perangkat). */
  async logoutAll(body, req) {
    const me = await requireAdmin(req);
    await bumpSessions(me.ref);
    await audit(req, { actor: actorOf(me), action: 'admin.keluar_semua' });
    return { ok: true };
  },

  /* ---------------- Lihat ---------------- */

  /** Semua toko + anggotanya. Tanpa PIN, tanpa nomor WA, tanpa data penjualan. */
  async overview(body, req) {
    const me = await requireAdmin(req);
    const { db } = firebase();
    const now = Date.now();
    const [stores, accs] = await Promise.all([db.collection('stores').get(), db.collection('authAccounts').get()]);

    const accByUid = new Map();
    accs.docs.forEach((d) => {
      const a = d.data();
      const lock = checkLock(a, now);
      accByUid.set(a.uid, {
        username: d.id,
        locked: lock.locked ? lock.reason : null,
        failedCount: a.failedCount || 0,
        lastLoginAt: toMs(a.lastLoginAt),
        mustChangePin: !!a.mustChangePin,
        tempPinExpiresAt: a.tempPinExpiresAt || null,
        pinLength: a.pinLength || null,
      });
    });

    const out = await Promise.all(
      stores.docs.map(async (s) => {
        const members = await s.ref.collection('members').get();
        const list = await Promise.all(
          members.docs.map(async (m) => {
            const md = m.data();
            const devices = await db.collection(`users/${m.id}/devices`).where('status', '==', 'active').count().get();
            return {
              uid: m.id,
              displayName: md.displayName,
              role: md.role,
              createdAt: toMs(md.createdAt),
              activeDevices: devices.data().count,
              ...(accByUid.get(m.id) || { username: md.accountCode, locked: null }),
            };
          }),
        );
        const sd = s.data();
        return {
          id: s.id,
          name: sd.name,
          settings: sd.settings || {},
          createdAt: toMs(sd.createdAt),
          members: list.sort((a, b) => (a.displayName || '').localeCompare(b.displayName || '')),
        };
      }),
    );
    out.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    return { me: me.username, roles: ROLES, stores: out };
  },

  /* ---------------- Toko ---------------- */

  /** Toko baru + akun Pemilik pertama (PIN awal 24 jam). */
  async createStore(body, req) {
    const me = await requireAdmin(req);
    const name = str(body.name, 40);
    const nickname = str(body.ownerNickname, 30);
    if (!name) throw new HttpError(400, 'Nama toko belum diisi.');
    if (!nickname) throw new HttpError(400, 'Nama panggilan Pemilik belum diisi.');
    const username = requireUsername(body.ownerUsername);
    const { db } = firebase();
    if ((await db.doc(`authAccounts/${username}`).get()).exists) {
      throw new HttpError(409, `Username "${username}" sudah dipakai. Pilih yang lain.`);
    }
    const storeId = await createStore({ name, createdBy: `admin:${me.username}` });
    try {
      const r = await addMember({ storeId, nickname, username, role: 'owner' });
      await audit(req, { actor: actorOf(me), action: 'toko.dibuat', store: { id: storeId, name }, target: { uid: r.uid, username, name: nickname }, detail: 'Pemilik pertama' });
      return { storeId, ...r };
    } catch (e) {
      // Jangan tinggalkan toko tanpa Pemilik.
      await db.recursiveDelete(db.doc(`stores/${storeId}`)).catch(() => {});
      throw e;
    }
  },

  async updateStore(body, req) {
    const me = await requireAdmin(req);
    const store = await requireStore(body.storeId);
    const cur = store.data();
    const name = str(body.name, 40) || cur.name;
    const settings = { ...(cur.settings || {}) };
    if (body.dayCutoffHour !== undefined) {
      const h = Number(body.dayCutoffHour);
      if (!Number.isInteger(h) || h < 0 || h > 8) throw new HttpError(400, 'Jam ganti hari harus 00–08.');
      settings.dayCutoffHour = h;
    }
    if (body.requireNewDeviceApproval !== undefined) settings.requireNewDeviceApproval = !!body.requireNewDeviceApproval;
    await store.ref.update({ name, settings });
    const hh = String(settings.dayCutoffHour ?? 4).padStart(2, '0');
    await audit(req, {
      actor: actorOf(me),
      action: 'toko.diubah',
      store: { id: store.id, name },
      detail: (cur.name !== name ? 'nama: ' + cur.name + ' → ' + name + '; ' : '') + 'ganti hari ' + hh + '.00; izin HP baru: ' + (settings.requireNewDeviceApproval ? 'wajib' : 'tidak'),
    });
    return { ok: true };
  },

  /** Hapus toko beserta semua akun & data penjualannya. Wajib ketik nama toko. */
  async deleteStore(body, req) {
    const me = await requireAdmin(req);
    const store = await requireStore(body.storeId);
    if (str(body.confirmName, 40) !== store.data().name) throw new HttpError(400, 'Nama toko yang diketik tidak sama.');
    const n = (await store.ref.collection('members').get()).size;
    await deleteStore(store.id);
    await audit(req, { actor: actorOf(me), action: 'toko.dihapus', store: { id: store.id, name: store.data().name }, detail: n + ' akun ikut dihapus' });
    return { ok: true };
  },

  /* ---------------- Akun ---------------- */

  async addMember(body, req) {
    const me = await requireAdmin(req);
    const store = await requireStore(body.storeId);
    const nickname = str(body.nickname, 30);
    const r = await addMember({ storeId: store.id, nickname, username: body.username, role: body.role });
    await audit(req, { actor: actorOf(me), action: 'akun.dibuat', store: { id: store.id, name: store.data().name }, target: { uid: r.uid, username: r.accountCode, name: nickname }, detail: body.role });
    return r;
  },

  async resetPin(body, req) {
    return memberAction(body, req, 'akun.reset_pin', (sid, uid) => resetMemberPin(sid, uid));
  },
  async unlock(body, req) {
    return memberAction(body, req, 'akun.buka_kunci', (sid, uid) => unlockMember(sid, uid));
  },
  async rename(body, req) {
    return memberAction(body, req, 'akun.ganti_username', async (sid, uid) => ({ accountCode: await renameAccount(sid, uid, body.username) }), (o) => '→ ' + o.accountCode);
  },
  async setRole(body, req) {
    return memberAction(body, req, 'akun.ubah_peran', (sid, uid) => setMemberRole(sid, uid, body.role), '→ ' + str(body.role, 20));
  },
  async revokeDevices(body, req) {
    return memberAction(body, req, 'akun.keluarkan_hp', (sid, uid) => revokeDevices(uid, { storeId: sid }));
  },
  async removeMember(body, req) {
    return memberAction(body, req, 'akun.dihapus', (sid, uid) => removeMember(sid, uid, { allowLastOwner: true }));
  },

  /* ---------------- Riwayat ---------------- */

  /** Catatan audit terbaru (maks. 200). Lanjutkan dengan before = atMs entri terakhir. */
  async auditLog(body, req) {
    await requireAdmin(req);
    const limit = Math.min(200, Math.max(1, Number(body.limit) || 100));
    let q = firebase().db.collection('auditLogs').orderBy('atMs', 'desc').limit(limit);
    const before = Number(body.before);
    if (before > 0) q = q.startAfter(before);
    const snap = await q.get();
    return {
      entries: snap.docs.map((d) => {
        const e = d.data();
        return { id: d.id, atMs: e.atMs, ip: e.ip, ok: e.ok, action: e.action, actor: e.actor, store: e.store, target: e.target, detail: e.detail };
      }),
    };
  },
});
