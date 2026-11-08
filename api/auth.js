// POST /api/auth  { action: 'setup' | 'login' | 'changePin' | 'recover' | 'logoutAll' | 'revokeDevice', ... }
import { route, HttpError, requireAppCheck, requireUser, requireDeviceId, str } from './_lib/http.js';
import { firebase, FieldValue } from './_lib/firebase.js';
import { getPepper, safeEqual, sleep } from './_lib/crypto.js';
import {
  reserveIpAttempt,
  releaseIpAttempt,
  verifyAccountSecret,
  pinFields,
  recoveryFields,
  createAccount,
  registerDevice,
  revokeDevices,
} from './_lib/accounts.js';
import { pinProblem } from '../src/lib/pinpolicy.js';
import { displayAccountCode, displayRecoveryCode, normalizeRecoveryCode } from '../src/lib/codes.js';
import { DEFAULT_MENU } from '../src/lib/catalog.js';

function requireGoodPin(pin) {
  const p = pinProblem(String(pin || ''));
  if (p) throw new HttpError(400, p);
  return String(pin);
}

async function tokenFor(uid, did) {
  return firebase().auth.createCustomToken(uid, { did });
}

export default route({
  /** Buat toko + akun Pemilik pertama. Hanya sekali, perlu SETUP_CODE. */
  async setup(body, req) {
    await requireAppCheck(req);
    getPepper();
    const setupCode = process.env.SETUP_CODE;
    if (!setupCode || setupCode.length < 8) {
      const e = new Error('SETUP_CODE belum diisi (min. 8 karakter).');
      e.config = true;
      throw e;
    }
    const did = requireDeviceId(body.deviceId);
    const label = str(body.deviceLabel, 60) || 'HP';
    const nickname = str(body.nickname, 30);
    const storeName = str(body.storeName, 40) || 'Toko Teh';
    if (!nickname) throw new HttpError(400, 'Nama panggilan belum diisi.');
    const pin = requireGoodPin(body.pin);

    const ipRef = await reserveIpAttempt(req);
    if (!safeEqual(String(body.setupCode || '').trim(), setupCode)) {
      await sleep(800);
      throw new HttpError(401, 'Kode Penyiapan salah.');
    }
    await releaseIpAttempt(ipRef);

    const { db } = firebase();
    const metaRef = db.doc('meta/setup');
    const storeRef = db.collection('stores').doc();
    await db.runTransaction(async (tx) => {
      const m = await tx.get(metaRef);
      if (m.exists) throw new HttpError(409, 'Toko sudah pernah dibuat. Minta Pemilik membuatkan akun untuk Anda.');
      tx.set(metaRef, { storeId: storeRef.id, createdAt: FieldValue.serverTimestamp() });
      tx.set(storeRef, {
        name: storeName,
        settings: { dayCutoffHour: 4, requireNewDeviceApproval: false },
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    const batch = db.batch();
    DEFAULT_MENU.forEach((m) => batch.set(storeRef.collection('menu').doc(m.id), m));
    await batch.commit();

    const rec = await recoveryFields();
    const { uid, code } = await createAccount({
      storeId: storeRef.id,
      nickname,
      role: 'owner',
      secretFields: await pinFields(pin),
      extraFields: rec.fields,
    });
    await registerDevice({ uid, storeId: storeRef.id, role: 'owner', displayName: nickname, did, label, skipApproval: true });
    return {
      token: await tokenFor(uid, did),
      accountCode: displayAccountCode(code),
      recoveryCode: displayRecoveryCode(rec.recoveryCode),
    };
  },

  /** Masuk: Kode Akun + PIN. */
  async login(body, req) {
    await requireAppCheck(req);
    const did = requireDeviceId(body.deviceId);
    const label = str(body.deviceLabel, 60) || 'HP';
    const pin = String(body.pin || '');
    if (!/^(\d{4}|\d{6})$/.test(pin)) throw new HttpError(400, 'PIN harus 4 atau 6 angka.');

    const { acc, code, usedTemp } = await verifyAccountSecret({ accountCode: body.accountCode, secret: pin, kind: 'pin', req });
    const { db } = firebase();
    const member = await db.doc(`stores/${acc.storeId}/members/${acc.uid}`).get();
    if (!member.exists) throw new HttpError(403, 'Akun ini sudah tidak aktif.');

    const status = await registerDevice({
      uid: acc.uid,
      storeId: acc.storeId,
      role: member.data().role,
      displayName: acc.nickname,
      did,
      label,
      skipApproval: usedTemp,
    });
    return {
      token: await tokenFor(acc.uid, did),
      status,
      accountCode: displayAccountCode(code),
      mustChangePin: !!acc.mustChangePin || usedTemp,
    };
  },

  /** Ganti PIN (perlu PIN lama / PIN sementara). HP lain otomatis dikeluarkan. */
  async changePin(body, req) {
    await requireAppCheck(req);
    const me = await requireUser(req);
    const newPin = requireGoodPin(body.newPin);
    if (String(body.oldPin) === newPin) throw new HttpError(400, 'PIN baru harus berbeda dari PIN lama.');
    const { accRef } = await verifyAccountSecret({
      accountCode: me.user.accountCode,
      secret: String(body.oldPin || ''),
      kind: 'pin',
      req,
    });
    await accRef.update(await pinFields(newPin));
    await firebase().db.doc(`users/${me.uid}`).update({ mustChangePin: false });
    await revokeDevices(me.uid, { exceptDid: me.did, storeId: me.user.storeId });
    return { ok: true };
  },

  /** Pemilik lupa PIN: Kode Akun + Kode Pemulihan → PIN baru. */
  async recover(body, req) {
    await requireAppCheck(req);
    const did = requireDeviceId(body.deviceId);
    const label = str(body.deviceLabel, 60) || 'HP';
    const newPin = requireGoodPin(body.newPin);
    const { acc, accRef, code } = await verifyAccountSecret({
      accountCode: body.accountCode,
      secret: normalizeRecoveryCode(body.recoveryCode),
      kind: 'recovery',
      req,
    });
    const rec = await recoveryFields();
    await accRef.update({ ...(await pinFields(newPin)), ...rec.fields });
    await firebase().db.doc(`users/${acc.uid}`).update({ mustChangePin: false });
    await revokeDevices(acc.uid, { storeId: acc.storeId });
    await registerDevice({ uid: acc.uid, storeId: acc.storeId, role: 'owner', displayName: acc.nickname, did, label, skipApproval: true });
    return {
      token: await tokenFor(acc.uid, did),
      accountCode: displayAccountCode(code),
      recoveryCode: displayRecoveryCode(rec.recoveryCode),
    };
  },

  /** Keluar dari semua HP (termasuk HP ini). */
  async logoutAll(body, req) {
    const me = await requireUser(req);
    await revokeDevices(me.uid, { storeId: me.user.storeId });
    return { ok: true };
  },

  /** Keluarkan satu HP milik akun sendiri. */
  async revokeDevice(body, req) {
    const me = await requireUser(req);
    const did = requireDeviceId(body.deviceId);
    const ref = firebase().db.doc(`users/${me.uid}/devices/${did}`);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpError(404, 'HP tidak ditemukan.');
    await ref.update({ status: 'revoked', revokedAt: FieldValue.serverTimestamp() });
    await firebase().db.doc(`stores/${me.user.storeId}/deviceRequests/${me.uid}_${did}`).delete().catch(() => {});
    return { ok: true };
  },
});
