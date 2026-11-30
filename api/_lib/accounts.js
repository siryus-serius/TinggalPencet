import { firebase, FieldValue } from './firebase.js';
import { HttpError, clientIp } from './http.js';
import { hashSecret, verifySecret, randomCode, randomTempPin, getPepper, dummyHash, ipKey, ghostKey, sleep } from './crypto.js';
import { audit } from './audit.js';
import { DEFAULT_MENU } from '../../src/lib/catalog.js';
import { checkLock, reserveAttempt, remainingAttempts, RESET_FIELDS, checkIp, reserveIp, lockMessage } from './lockout.js';
import { normalizeAccountCode, isValidAccountCode, usernameProblem, suggestUsername } from '../../src/lib/codes.js';

export const ROLES = ['owner', 'pencatat', 'pemantau'];
export const MAX_OWNERS = 2;
export const TEMP_PIN_MS = 24 * 60 * 60 * 1000;
const FAIL_DELAY_MS = 800;

/* ------------------------------------------------------------------ */
/* Batas percobaan per IP                                              */
/* ------------------------------------------------------------------ */

export async function reserveIpAttempt(req) {
  const { db } = firebase();
  const ref = db.doc(`rateLimits/${ipKey(clientIp(req), getPepper())}`);
  const now = Date.now();
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const rec = snap.exists ? snap.data() : {};
    const c = checkIp(rec, now);
    if (c.blocked) {
      const min = Math.max(1, Math.ceil((c.retryAt - now) / 60000));
      throw new HttpError(429, `Terlalu banyak percobaan dari jaringan ini. Coba lagi dalam ${min} menit.`);
    }
    tx.set(ref, reserveIp(rec, now));
  });
  return ref;
}

export async function releaseIpAttempt(ref) {
  await ref.update({ count: FieldValue.increment(-1) }).catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Verifikasi PIN / Kode Pemulihan dengan penguncian                   */
/* ------------------------------------------------------------------ */

/**
 * Pesan (hitung) satu percobaan SEBELUM rahasia diperiksa, dalam transaksi.
 *
 * Kalau akunnya tidak ada, percobaan dihitung di dokumen "bayangan"
 * (rateLimits/ghost_…) dengan aturan yang sama. Dengan begitu jawaban untuk
 * username yang tidak ada (pesan, "Sisa N kali", penguncian) sama persis dengan
 * akun asli → orang luar tidak bisa mengecek username mana yang benar-benar ada.
 *
 * @returns {{exists:boolean, acc:object|null, reserved:object}}
 */
export async function reserveLockAttempt({ accRef, scope, name, lockMsg }) {
  const { db } = firebase();
  const ghost = db.doc(`rateLimits/${ghostKey(scope, name, getPepper())}`);
  const now = Date.now();
  return db.runTransaction(async (tx) => {
    const snap = accRef ? await tx.get(accRef) : null;
    const exists = !!(snap && snap.exists);
    const rec = exists ? snap.data() : (await tx.get(ghost)).data() || {};
    const lock = checkLock(rec, now);
    if (lock.locked) throw new HttpError(423, lockMsg(lock), { locked: lock.reason });
    const reserved = reserveAttempt(rec, now);
    if (exists) tx.update(accRef, reserved);
    else tx.set(ghost, reserved, { merge: true });
    return { exists, acc: exists ? rec : null, reserved };
  });
}

/** Pesan seragam setelah rahasia salah (akun asli maupun bayangan). */
export function wrongAttemptError(wrongMsg, reserved, lockMsg) {
  const remaining = remainingAttempts(reserved);
  const extra = remaining === 0 ? lockMsg(checkLock(reserved, Date.now())) : `Sisa ${remaining} kali sebelum dikunci.`;
  return new HttpError(401, `${wrongMsg} ${extra}`, { remaining });
}

async function onFailure(acc, reserved, req) {
  const { db } = firebase();
  const writes = [
    db.doc(`users/${acc.uid}`).set(
      { failedLoginNotice: { count: FieldValue.increment(1), lastAt: FieldValue.serverTimestamp() } },
      { merge: true },
    ),
  ];
  if (reserved.lockedByOwner) {
    writes.push(db.doc(`stores/${acc.storeId}/members/${acc.uid}`).update({ locked: true }).catch(() => {}));
  }
  await Promise.all(writes);
  if (remainingAttempts(reserved) === 0) {
    await audit(req, {
      actor: { type: 'anon' },
      action: reserved.lockedByOwner ? 'akun.terkunci' : 'akun.terkunci_sementara',
      ok: false,
      store: { id: acc.storeId },
      target: { uid: acc.uid, username: acc.accountCode, name: acc.nickname },
      detail: `${reserved.failedCount}× PIN salah`,
    });
  }
}

/**
 * Periksa PIN (kind 'pin') atau Kode Pemulihan (kind 'recovery').
 * Percobaan dihitung SEBELUM diperiksa; kalau benar, hitungan dikosongkan.
 */
export async function verifyAccountSecret({ accountCode, secret, kind, req }) {
  const { db } = firebase();
  const pepper = getPepper();
  const code = normalizeAccountCode(accountCode);
  const wrongMsg = kind === 'pin' ? 'Username atau PIN salah.' : 'Username atau Kode Pemulihan salah.';

  const ipRef = await reserveIpAttempt(req);
  const accRef = isValidAccountCode(code) ? db.doc(`authAccounts/${code}`) : null;
  const { exists, acc, reserved } = await reserveLockAttempt({ accRef, scope: 'akun', name: code.slice(0, 64), lockMsg: lockMessage });

  if (!exists) {
    await dummyHash(pepper);
    await sleep(FAIL_DELAY_MS);
    throw wrongAttemptError(wrongMsg, reserved, lockMessage);
  }

  let ok = false;
  let usedTemp = false;
  if (kind === 'pin') {
    ok = await verifySecret(secret, pepper, acc.pinHash, acc.pinSalt);
    if (!ok && acc.tempPinHash && (acc.tempPinExpiresAt || 0) > Date.now()) {
      usedTemp = await verifySecret(secret, pepper, acc.tempPinHash, acc.tempPinSalt);
      ok = usedTemp;
    }
  } else {
    ok = await verifySecret(secret, pepper, acc.recoveryHash, acc.recoverySalt);
  }

  if (!ok) {
    await onFailure({ ...acc, accountCode: code }, reserved, req);
    await sleep(FAIL_DELAY_MS);
    throw wrongAttemptError(wrongMsg, reserved, lockMessage);
  }

  await accRef.update({ ...RESET_FIELDS, lastLoginAt: FieldValue.serverTimestamp() });
  await releaseIpAttempt(ipRef);
  if (acc.storeId) {
    await db.doc(`stores/${acc.storeId}/members/${acc.uid}`).update({ locked: false }).catch(() => {});
  }
  return { code, acc, accRef, usedTemp };
}

/* ------------------------------------------------------------------ */
/* Akun                                                                */
/* ------------------------------------------------------------------ */

export async function pinFields(pin) {
  const { hash, salt } = await hashSecret(pin, getPepper());
  return {
    pinHash: hash,
    pinSalt: salt,
    pinLength: pin.length,
    mustChangePin: false,
    tempPinHash: FieldValue.delete(),
    tempPinSalt: FieldValue.delete(),
    tempPinExpiresAt: FieldValue.delete(),
  };
}

export async function tempPinFields(tempPin) {
  const { hash, salt } = await hashSecret(tempPin, getPepper());
  return { tempPinHash: hash, tempPinSalt: salt, tempPinExpiresAt: Date.now() + TEMP_PIN_MS, mustChangePin: true };
}

export async function recoveryFields() {
  const recoveryCode = randomCode(12);
  const { hash, salt } = await hashSecret(recoveryCode, getPepper());
  return { recoveryCode, fields: { recoveryHash: hash, recoverySalt: salt } };
}

/**
 * Buat akun baru: authAccounts/{kode}, users/{uid}, stores/{sid}/members/{uid}.
 * secretFields: hasil pinFields() atau tempPinFields().
 */
export function requireUsername(input) {
  const code = normalizeAccountCode(input);
  const p = usernameProblem(code);
  if (p) throw new HttpError(400, p);
  return code;
}

const takenMsg = (code) => `Username "${code}" sudah dipakai. Pilih yang lain.`;

/**
 * username: wajib dipilih (mis. "bapak"). Tanpa username (klien lama), dibuat otomatis
 * dari nama panggilan: "bapak", lalu "bapak2", "bapak3", …
 */
export async function createAccount({ storeId, nickname, username, role, secretFields, extraFields = {} }) {
  const { db } = firebase();
  const uid = db.collection('users').doc().id;
  const now = FieldValue.serverTimestamp();

  const base = suggestUsername(nickname);
  const candidates = username ? [requireUsername(username)] : [base, ...Array.from({ length: 8 }, (_, i) => `${base.slice(0, 18)}${i + 2}`)];

  let code;
  for (const candidate of candidates) {
    if (code) break;
    try {
      // create() gagal kalau kode sudah dipakai → coba kode lain.
      await db.doc(`authAccounts/${candidate}`).create({
        uid,
        storeId,
        nickname,
        role,
        createdAt: now,
        ...RESET_FIELDS,
        ...stripDeletes(secretFields),
        ...extraFields,
      });
      code = candidate;
    } catch (e) {
      if (e.code !== 6 /* ALREADY_EXISTS */) throw e;
    }
  }
  if (!code) {
    if (username) throw new HttpError(409, takenMsg(candidates[0]));
    throw new Error('Gagal membuat username unik.');
  }

  const batch = db.batch();
  batch.set(db.doc(`users/${uid}`), {
    displayName: nickname,
    storeId,
    accountCode: code,
    mustChangePin: !!secretFields.mustChangePin,
    createdAt: now,
  });
  batch.set(db.doc(`stores/${storeId}/members/${uid}`), {
    role,
    displayName: nickname,
    accountCode: code,
    locked: false,
    createdAt: now,
  });
  await batch.commit();
  return { uid, code };
}

function stripDeletes(obj) {
  // FieldValue.delete() tidak boleh dipakai di create().
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => !(v instanceof FieldValue)));
}

/**
 * Ganti username: pindahkan authAccounts/{lama} → authAccounts/{baru} dalam satu transaksi.
 * PIN, hitungan salah PIN, dan kunci ikut pindah. HP yang sudah masuk tetap masuk.
 */
export async function renameAccount(storeId, uid, newUsername) {
  const { db } = firebase();
  const code = requireUsername(newUsername);
  const memberRef = db.doc(`stores/${storeId}/members/${uid}`);
  await db.runTransaction(async (tx) => {
    const member = await tx.get(memberRef);
    if (!member.exists) throw new HttpError(404, 'Anggota tidak ditemukan.');
    const old = member.data().accountCode;
    if (old === code) return;
    const oldRef = db.doc(`authAccounts/${old}`);
    const newRef = db.doc(`authAccounts/${code}`);
    const [oldSnap, newSnap] = await Promise.all([tx.get(oldRef), tx.get(newRef)]);
    if (newSnap.exists) throw new HttpError(409, takenMsg(code));
    if (!oldSnap.exists) throw new HttpError(404, 'Akun tidak ditemukan.');
    tx.create(newRef, { ...oldSnap.data(), renamedFrom: old, renamedAt: FieldValue.serverTimestamp() });
    tx.delete(oldRef);
    tx.update(db.doc(`users/${uid}`), { accountCode: code });
    tx.update(memberRef, { accountCode: code });
  });
  return code;
}

export async function accountRefByUid(storeId, uid) {
  const { db } = firebase();
  const m = await db.doc(`stores/${storeId}/members/${uid}`).get();
  if (!m.exists) throw new HttpError(404, 'Anggota tidak ditemukan.');
  return { member: m, accRef: db.doc(`authAccounts/${m.data().accountCode}`) };
}

/* ------------------------------------------------------------------ */
/* Perangkat (HP)                                                      */
/* ------------------------------------------------------------------ */

async function approverExists({ uid, did, storeId, role }) {
  if (role !== 'owner') return true; // selalu ada Pemilik yang bisa menyetujui
  const { db } = firebase();
  const [owners, devices] = await Promise.all([
    db.collection(`stores/${storeId}/members`).where('role', '==', 'owner').get(),
    db.collection(`users/${uid}/devices`).where('status', '==', 'active').get(),
  ]);
  return owners.docs.some((d) => d.id !== uid) || devices.docs.some((d) => d.id !== did);
}

/**
 * Daftarkan HP saat login. Mengembalikan status: 'active' | 'pending'.
 * skipApproval: login dengan PIN sementara / kode pemulihan / pembuatan toko.
 */
export async function registerDevice({ uid, storeId, role, displayName, did, label, skipApproval }) {
  const { db } = firebase();
  const devRef = db.doc(`users/${uid}/devices/${did}`);
  const reqRef = db.doc(`stores/${storeId}/deviceRequests/${uid}_${did}`);
  const [devSnap, storeSnap] = await Promise.all([devRef.get(), db.doc(`stores/${storeId}`).get()]);
  const settings = (storeSnap.exists && storeSnap.data().settings) || {};
  const alreadyActive = devSnap.exists && devSnap.data().status === 'active';

  let status = 'active';
  if (!alreadyActive && settings.requireNewDeviceApproval && !skipApproval) {
    if (await approverExists({ uid, did, storeId, role })) status = 'pending';
  }

  const now = FieldValue.serverTimestamp();
  await devRef.set(
    { label, status, lastLoginAt: now, lastSeenAt: now, ...(devSnap.exists ? {} : { firstSeenAt: now }) },
    { merge: true },
  );
  if (status === 'pending') {
    await reqRef.set({ uid, did, label, displayName: displayName || '', createdAt: now });
  } else {
    await reqRef.delete().catch(() => {});
  }
  return status;
}

/** Keluarkan HP: semua HP akun (atau kecuali satu). */
export async function revokeDevices(uid, { exceptDid, storeId } = {}) {
  const { db } = firebase();
  const snap = await db.collection(`users/${uid}/devices`).where('status', 'in', ['active', 'pending']).get();
  const batch = db.batch();
  snap.docs.forEach((d) => {
    if (d.id !== exceptDid) batch.update(d.ref, { status: 'revoked', revokedAt: FieldValue.serverTimestamp() });
  });
  if (storeId) {
    const reqs = await db.collection(`stores/${storeId}/deviceRequests`).where('uid', '==', uid).get();
    reqs.docs.forEach((d) => {
      if (d.data().did !== exceptDid) batch.delete(d.ref);
    });
  }
  await batch.commit();
}

/* ------------------------------------------------------------------ */
/* Operasi toko & anggota — dipakai Pemilik (/api/admin) dan admin     */
/* aplikasi (/api/superadmin).                                         */
/* ------------------------------------------------------------------ */

export const DEFAULT_SETTINGS = { dayCutoffHour: 4, requireNewDeviceApproval: false };

/** Buat toko baru berisi menu awal. */
export async function createStore({ name, createdBy }) {
  const { db } = firebase();
  const storeRef = db.collection('stores').doc();
  const batch = db.batch();
  batch.set(storeRef, { name, settings: DEFAULT_SETTINGS, createdAt: FieldValue.serverTimestamp(), createdBy: createdBy || null });
  DEFAULT_MENU.forEach((m) => batch.set(storeRef.collection('menu').doc(m.id), m));
  await batch.commit();
  return storeRef.id;
}

export async function ownerCount(storeId) {
  const snap = await firebase().db.collection(`stores/${storeId}/members`).where('role', '==', 'owner').get();
  return snap.size;
}

/** Buat akun anggota dengan PIN awal (24 jam). */
export async function addMember({ storeId, nickname, username, role }) {
  if (!nickname) throw new HttpError(400, 'Nama panggilan belum diisi.');
  if (!ROLES.includes(role)) throw new HttpError(400, 'Peran tidak valid.');
  if (role === 'owner' && (await ownerCount(storeId)) >= MAX_OWNERS) {
    throw new HttpError(400, `Pemilik maksimal ${MAX_OWNERS} orang.`);
  }
  const tempPin = randomTempPin();
  const { uid, code } = await createAccount({ storeId, nickname, username, role, secretFields: await tempPinFields(tempPin) });
  return { uid, accountCode: code, tempPin, expiresAt: Date.now() + TEMP_PIN_MS };
}

/** Lupa PIN: PIN sementara 24 jam + buka kunci. */
export async function resetMemberPin(storeId, uid) {
  const { db } = firebase();
  const { accRef, member } = await accountRefByUid(storeId, uid);
  const tempPin = randomTempPin();
  await accRef.update({ ...(await tempPinFields(tempPin)), ...RESET_FIELDS });
  await db.doc(`users/${uid}`).update({ mustChangePin: true });
  await member.ref.update({ locked: false });
  return { tempPin, accountCode: member.data().accountCode, expiresAt: Date.now() + TEMP_PIN_MS };
}

export async function unlockMember(storeId, uid) {
  const { accRef, member } = await accountRefByUid(storeId, uid);
  await accRef.update(RESET_FIELDS);
  await member.ref.update({ locked: false });
}

export async function setMemberRole(storeId, uid, role) {
  if (!ROLES.includes(role)) throw new HttpError(400, 'Peran tidak valid.');
  const { accRef, member } = await accountRefByUid(storeId, uid);
  const current = member.data().role;
  if (current === role) return;
  const owners = await ownerCount(storeId);
  if (current === 'owner' && owners <= 1) throw new HttpError(400, 'Harus ada minimal satu Pemilik.');
  if (role === 'owner' && owners >= MAX_OWNERS) throw new HttpError(400, `Pemilik maksimal ${MAX_OWNERS} orang.`);
  await member.ref.update({ role });
  await accRef.update({ role });
}

/** Hapus anggota beserta akun, HP, dan data pribadinya (nomor WA). Data penjualan tetap. */
export async function removeMember(storeId, uid, { allowLastOwner = false } = {}) {
  const { db, auth } = firebase();
  const { accRef, member } = await accountRefByUid(storeId, uid);
  if (!allowLastOwner && member.data().role === 'owner' && (await ownerCount(storeId)) <= 1) {
    throw new HttpError(400, 'Pemilik terakhir tidak bisa dihapus.');
  }
  await revokeDevices(uid, { storeId });
  await db.recursiveDelete(db.doc(`users/${uid}`));
  await accRef.delete();
  await member.ref.delete();
  await auth.revokeRefreshTokens(uid).catch(() => {});
  await auth.deleteUser(uid).catch(() => {});
}

/** Hapus toko: semua anggota + akunnya, lalu seluruh data toko (termasuk penjualan). */
export async function deleteStore(storeId) {
  const { db } = firebase();
  const members = await db.collection(`stores/${storeId}/members`).get();
  for (const m of members.docs) await removeMember(storeId, m.id, { allowLastOwner: true });
  await db.recursiveDelete(db.doc(`stores/${storeId}`));
}
