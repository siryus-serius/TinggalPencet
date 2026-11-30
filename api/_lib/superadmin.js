// Akun admin aplikasi (di atas semua toko).
//
// - Disimpan di adminAccounts/{username}: hanya server yang bisa membaca (rules: tolak semua).
// - Masuk dengan username + password (scrypt + salt + pepper), penguncian sama seperti PIN.
// - Sesi = token bertanda tangan HMAC (bukan Firebase Auth), berlaku 8 jam.
//   Ganti password / "keluar dari semua" menaikkan sessionVersion → semua token lama ditolak.
// - Akun admin pertama & pemulihan memakai SETUP_CODE.
import crypto from 'node:crypto';
import { firebase, FieldValue } from './firebase.js';
import { HttpError } from './http.js';
import { hashSecret, verifySecret, getPepper, dummyHash, safeEqual, sleep } from './crypto.js';
import { RESET_FIELDS } from './lockout.js';
import { reserveIpAttempt, releaseIpAttempt, reserveLockAttempt, wrongAttemptError } from './accounts.js';
import { audit } from './audit.js';
import { normalizeAccountCode, isValidAccountCode, usernameProblem } from '../../src/lib/codes.js';
import { passwordProblem } from '../../src/lib/pinpolicy.js';

const SESSION_MS = 8 * 60 * 60 * 1000;
const FAIL_DELAY_MS = 800;
const WRONG = 'Username atau password salah.';

const adminRef = (username) => firebase().db.doc(`adminAccounts/${username}`);

export function requireAdminUsername(input) {
  const u = normalizeAccountCode(input);
  const p = usernameProblem(u);
  if (p) throw new HttpError(400, p);
  return u;
}

export function requirePassword(pw, username) {
  const p = passwordProblem(pw, username);
  if (p) throw new HttpError(400, p);
  return String(pw);
}

export async function passwordFields(password) {
  const { hash, salt } = await hashSecret(password, getPepper());
  return { passwordHash: hash, passwordSalt: salt };
}

/* ---------------- SETUP_CODE ---------------- */

export async function requireSetupCode(input, req) {
  const setupCode = process.env.SETUP_CODE;
  if (!setupCode || setupCode.length < 8) {
    const e = new Error('SETUP_CODE belum diisi (min. 8 karakter).');
    e.config = true;
    throw e;
  }
  const ipRef = await reserveIpAttempt(req);
  if (!safeEqual(String(input || '').trim(), setupCode)) {
    await sleep(FAIL_DELAY_MS);
    await audit(req, { actor: { type: 'anon' }, action: 'kode_penyiapan.salah', ok: false });
    throw new HttpError(401, 'Kode Penyiapan salah.');
  }
  await releaseIpAttempt(ipRef);
}

export async function hasAdmin() {
  const snap = await firebase().db.collection('adminAccounts').limit(1).get();
  return !snap.empty;
}

/* ---------------- Sesi ---------------- */

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const sessionKey = () => crypto.createHmac('sha256', getPepper()).update('admin-session-v1').digest();
const sign = (payload) => b64(crypto.createHmac('sha256', sessionKey()).update(payload).digest());

export function issueSession(username, sessionVersion) {
  const exp = Date.now() + SESSION_MS;
  const payload = b64(JSON.stringify({ u: username, v: sessionVersion || 0, exp }));
  return { token: `${payload}.${sign(payload)}`, username, expiresAt: exp };
}

/** Wajib sesi admin yang sah. Mengembalikan { username, ref, data }. */
export async function requireAdmin(req) {
  const m = String(req.headers.authorization || '').match(/^Admin ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
  if (!m) throw new HttpError(401, 'Silakan masuk sebagai admin.');
  const [, payload, sig] = m;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
    throw new HttpError(401, 'Sesi admin tidak valid. Silakan masuk lagi.');
  }
  let p;
  try {
    p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw new HttpError(401, 'Sesi admin tidak valid. Silakan masuk lagi.');
  }
  if (!p.exp || p.exp < Date.now()) throw new HttpError(401, 'Sesi admin habis. Silakan masuk lagi.');
  const ref = adminRef(p.u);
  const snap = await ref.get();
  if (!snap.exists || (snap.data().sessionVersion || 0) !== p.v) {
    throw new HttpError(401, 'Sesi admin sudah tidak berlaku. Silakan masuk lagi.');
  }
  return { username: p.u, ref, data: snap.data() };
}

/* ---------------- Verifikasi password (dengan penguncian) ---------------- */

function adminLockMessage(lock) {
  if (lock.reason === 'owner') return 'Akun admin terkunci karena terlalu banyak password salah. Pakai "Lupa password" dengan Kode Penyiapan.';
  const min = Math.max(1, Math.ceil((lock.retryAt - Date.now()) / 60000));
  return `Terlalu banyak password salah. Coba lagi dalam ${min} menit.`;
}

/** Periksa password admin. Username yang tidak ada dijawab sama persis (lihat reserveLockAttempt). */
export async function verifyAdminPassword(usernameInput, password, req) {
  const pepper = getPepper();
  const username = normalizeAccountCode(usernameInput);
  const ipRef = await reserveIpAttempt(req);
  const ref = isValidAccountCode(username) ? adminRef(username) : null;
  let res;
  try {
    res = await reserveLockAttempt({ accRef: ref, scope: 'admin', name: username.slice(0, 64), lockMsg: adminLockMessage });
  } catch (e) {
    await audit(req, { actor: { type: 'anon' }, action: 'admin.masuk', ok: false, target: { username }, detail: 'terkunci' });
    throw e;
  }

  const ok = res.exists && (await verifySecret(String(password || ''), pepper, res.acc.passwordHash, res.acc.passwordSalt));
  if (!res.exists) await dummyHash(pepper);
  if (!ok) {
    await sleep(FAIL_DELAY_MS);
    await audit(req, {
      actor: { type: 'anon' },
      action: 'admin.masuk',
      ok: false,
      target: { username },
      detail: res.exists ? `password salah (${res.reserved.failedCount}×)` : 'username tidak ada',
    });
    throw wrongAttemptError(WRONG, res.reserved, adminLockMessage);
  }
  await ref.update({ ...RESET_FIELDS, lastLoginAt: FieldValue.serverTimestamp() });
  await releaseIpAttempt(ipRef);
  return { username, ref, acc: res.acc };
}

/* ---------------- Buat / pulihkan ---------------- */

/** Buat admin pertama. Ditolak kalau sudah ada admin. */
export async function createFirstAdmin(username, password) {
  const { db } = firebase();
  const fields = await passwordFields(password);
  await db.runTransaction(async (tx) => {
    const any = await tx.get(db.collection('adminAccounts').limit(1));
    if (!any.empty) throw new HttpError(409, 'Admin sudah ada. Silakan masuk, atau pakai "Lupa password".');
    tx.create(adminRef(username), { ...fields, ...RESET_FIELDS, sessionVersion: 1, createdAt: FieldValue.serverTimestamp() });
  });
  return issueSession(username, 1);
}

/** Ganti password + keluarkan semua sesi lama. Mengembalikan sesi baru. */
export async function setAdminPassword(ref, username, password) {
  const fields = await passwordFields(password);
  const { db } = firebase();
  const version = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpError(404, 'Akun admin tidak ditemukan.');
    const v = (snap.data().sessionVersion || 0) + 1;
    tx.update(ref, { ...fields, ...RESET_FIELDS, sessionVersion: v, passwordChangedAt: FieldValue.serverTimestamp() });
    return v;
  });
  return issueSession(username, version);
}

export async function bumpSessions(ref) {
  await ref.update({ sessionVersion: FieldValue.increment(1) });
}

export { adminRef };
