import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { CODE_ALPHABET } from '../../src/lib/codes.js';
import { pinProblem } from '../../src/lib/pinpolicy.js';

const scrypt = promisify(crypto.scrypt);

// ±50–100 ms per hash di server: cukup lambat untuk menahan tebakan massal,
// cukup cepat untuk login biasa.
const SCRYPT_OPTS = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function getPepper(env = process.env) {
  const p = env.PIN_PEPPER;
  if (!p || p.length < 16) {
    const e = new Error('PIN_PEPPER belum diisi (min. 16 karakter).');
    e.config = true;
    throw e;
  }
  return p;
}

/** Hash rahasia (PIN / kode pemulihan) = scrypt(HMAC(pepper, rahasia), salt). */
export async function hashSecret(secret, pepper, saltB64) {
  const salt = saltB64 ? Buffer.from(saltB64, 'base64') : crypto.randomBytes(16);
  const pre = crypto.createHmac('sha256', pepper).update(String(secret)).digest();
  const key = await scrypt(pre, salt, 32, SCRYPT_OPTS);
  return { hash: key.toString('base64'), salt: salt.toString('base64') };
}

export async function verifySecret(secret, pepper, hashB64, saltB64) {
  if (!hashB64 || !saltB64) return false;
  const { hash } = await hashSecret(secret, pepper, saltB64);
  const a = Buffer.from(hash, 'base64');
  const b = Buffer.from(hashB64, 'base64');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Hash palsu untuk menyamakan waktu respons saat akun tidak ada. */
export async function dummyHash(pepper) {
  await hashSecret('000000', pepper);
}

export function randomCode(len) {
  const bytes = crypto.randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return s;
}

/** PIN sementara 6 angka yang lolos aturan PIN. */
export function randomTempPin() {
  for (;;) {
    const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    if (!pinProblem(pin)) return pin;
  }
}

export function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

export function ipKey(ip, pepper) {
  return crypto.createHmac('sha256', pepper).update('ip:' + ip).digest('hex').slice(0, 40);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Kunci dokumen "bayangan" untuk username yang tidak ada (lihat reserveLockAttempt). */
export function ghostKey(scope, name, pepper) {
  return 'ghost_' + crypto.createHmac('sha256', pepper).update(`ghost:${scope}:${name}`).digest('hex').slice(0, 40);
}
