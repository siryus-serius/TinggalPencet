import { firebase, FieldValue } from './firebase.js';
import { HttpError, clientIp } from './http.js';
import { hashSecret, verifySecret, randomCode, getPepper, dummyHash, ipKey, sleep } from './crypto.js';
import { checkLock, reserveAttempt, remainingAttempts, RESET_FIELDS, checkIp, reserveIp, lockMessage } from './lockout.js';
import { slugNickname, normalizeAccountCode, isValidAccountCode } from '../../src/lib/codes.js';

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

async function reserveAccountAttempt(accRef) {
  const { db } = firebase();
  const now = Date.now();
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(accRef);
    if (!snap.exists) return null;
    const acc = snap.data();
    const lock = checkLock(acc, now);
    if (lock.locked) throw new HttpError(423, lockMessage(lock), { locked: lock.reason });
    const reserved = reserveAttempt(acc, now);
    tx.update(accRef, reserved);
    return { acc, reserved };
  });
}

async function onFailure(acc, reserved) {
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
}

/**
 * Periksa PIN (kind 'pin') atau Kode Pemulihan (kind 'recovery').
 * Percobaan dihitung SEBELUM diperiksa; kalau benar, hitungan dikosongkan.
 */
export async function verifyAccountSecret({ accountCode, secret, kind, req }) {
  const { db } = firebase();
  const pepper = getPepper();
  const code = normalizeAccountCode(accountCode);
  const wrongMsg = kind === 'pin' ? 'Kode Akun atau PIN salah.' : 'Kode Akun atau Kode Pemulihan salah.';

  const ipRef = await reserveIpAttempt(req);
  const accRef = isValidAccountCode(code) ? db.doc(`authAccounts/${code}`) : null;
  const res = accRef ? await reserveAccountAttempt(accRef) : null;
  if (!res) {
    await dummyHash(pepper);
    await sleep(FAIL_DELAY_MS);
    throw new HttpError(401, wrongMsg);
  }

  const { acc, reserved } = res;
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
    await onFailure(acc, reserved);
    await sleep(FAIL_DELAY_MS);
    const remaining = remainingAttempts(reserved);
    const extra = remaining === 0 ? lockMessage(checkLock(reserved, Date.now())) : `Sisa ${remaining} kali sebelum dikunci.`;
    throw new HttpError(401, `${wrongMsg} ${extra}`, { remaining });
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
export async function createAccount({ storeId, nickname, role, secretFields, extraFields = {} }) {
  const { db } = firebase();
  const uid = db.collection('users').doc().id;
  const slug = slugNickname(nickname);
  const now = FieldValue.serverTimestamp();

  let code;
  for (let i = 0; i < 8 && !code; i++) {
    const candidate = `${slug}.${randomCode(4).toLowerCase()}`;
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
  if (!code) throw new Error('Gagal membuat Kode Akun unik.');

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
