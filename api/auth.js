// POST /api/auth  { action: 'login' | 'changePin' | 'recover' | 'logoutAll' | 'revokeDevice', ... }
import { route, HttpError, requireAppCheck, requireUser, requireDeviceId, str } from './_lib/http.js';
import { firebase, FieldValue } from './_lib/firebase.js';
import {
  verifyAccountSecret,
  pinFields,
  recoveryFields,
  registerDevice,
  revokeDevices,
} from './_lib/accounts.js';
import { pinProblem } from '../src/lib/pinpolicy.js';
import { audit } from './_lib/audit.js';
import { displayAccountCode, displayRecoveryCode, normalizeRecoveryCode } from '../src/lib/codes.js';

function requireGoodPin(pin) {
  const p = pinProblem(String(pin || ''));
  if (p) throw new HttpError(400, p);
  return String(pin);
}

async function tokenFor(uid, did) {
  return firebase().auth.createCustomToken(uid, { did });
}

export default route({
  /** Masuk: username + PIN. */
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

  /** Pemilik lupa PIN: username + Kode Pemulihan → PIN baru. */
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
    await audit(req, { actor: { type: 'user', id: code, name: acc.nickname }, action: 'akun.pulihkan_pin', store: { id: acc.storeId }, target: { uid: acc.uid, username: code, name: acc.nickname }, detail: 'pakai Kode Pemulihan' });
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
