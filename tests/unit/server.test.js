import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POLICY, IP_POLICY, checkLock, reserveAttempt, remainingAttempts, RESET_FIELDS, checkIp, reserveIp } from '../../api/_lib/lockout.js';
import { hashSecret, verifySecret, randomCode, randomTempPin, getPepper, safeEqual } from '../../api/_lib/crypto.js';
import { pinProblem } from '../../src/lib/pinpolicy.js';
import { CODE_ALPHABET } from '../../src/lib/codes.js';

const PEPPER = 'test-pepper-xxxxxxxxxxxxxxxx';

/** Simulasikan n kali PIN salah berturut-turut. */
function fail(acc, now, n) {
  for (let i = 0; i < n; i++) {
    const lock = checkLock(acc, now);
    if (lock.locked) return { acc, lock };
    acc = { ...acc, ...reserveAttempt(acc, now) };
  }
  return { acc, lock: checkLock(acc, now) };
}

test('5x salah → kunci sementara 15 menit', () => {
  const t0 = 1_000_000;
  const { acc, lock } = fail({}, t0, 5);
  assert.equal(acc.windowCount, 5);
  assert.equal(lock.locked, true);
  assert.equal(lock.reason, 'temp');
  assert.equal(lock.retryAt, t0 + POLICY.windowMs);
  // setelah 15 menit boleh mencoba lagi
  assert.equal(checkLock(acc, t0 + POLICY.windowMs).locked, false);
});

test('10x salah tanpa login benar → kunci sampai dibuka Pemilik', () => {
  let t = 1_000_000;
  let r = fail({}, t, 5);
  t += POLICY.windowMs;
  r = fail(r.acc, t, 5);
  assert.equal(r.acc.failedCount, 10);
  assert.equal(r.acc.lockedByOwner, true);
  assert.equal(r.lock.reason, 'owner');
  // waktu berlalu tidak membuka kunci ini
  assert.equal(checkLock(r.acc, t + 365 * 864e5).reason, 'owner');
  // Pemilik membuka kunci
  assert.equal(checkLock({ ...r.acc, ...RESET_FIELDS }, t).locked, false);
});

test('percobaan dihitung sebelum diperiksa (tahan serangan serentak)', () => {
  // 50 permintaan masuk bersamaan: masing-masing memesan di transaksi berurutan.
  let acc = {};
  let allowed = 0;
  for (let i = 0; i < 50; i++) {
    if (checkLock(acc, 5000).locked) continue;
    acc = { ...acc, ...reserveAttempt(acc, 5000) };
    allowed++;
  }
  assert.equal(allowed, POLICY.windowMax);
});

test('sisa kesempatan', () => {
  const r1 = reserveAttempt({}, 0);
  assert.equal(remainingAttempts(r1), 4);
  const near = reserveAttempt({ failedCount: 8, windowCount: 0, windowStart: 0 }, POLICY.windowMs * 2);
  assert.equal(remainingAttempts(near), 1);
});

test('batas per IP: 20 per jam', () => {
  let rec = {};
  for (let i = 0; i < IP_POLICY.max; i++) {
    assert.equal(checkIp(rec, 0).blocked, false);
    rec = reserveIp(rec, 0);
  }
  assert.equal(checkIp(rec, 0).blocked, true);
  assert.equal(checkIp(rec, IP_POLICY.windowMs).blocked, false);
});

test('hash PIN: benar/salah, salt berbeda, pepper berpengaruh', async () => {
  const a = await hashSecret('482913', PEPPER);
  const b = await hashSecret('482913', PEPPER);
  assert.notEqual(a.hash, b.hash); // salt acak
  assert.equal(await verifySecret('482913', PEPPER, a.hash, a.salt), true);
  assert.equal(await verifySecret('482914', PEPPER, a.hash, a.salt), false);
  assert.equal(await verifySecret('482913', PEPPER + 'x', a.hash, a.salt), false);
  assert.equal(await verifySecret('482913', PEPPER, undefined, a.salt), false);
});

test('pepper wajib diisi & cukup panjang', () => {
  assert.throws(() => getPepper({}), /PIN_PEPPER/);
  assert.throws(() => getPepper({ PIN_PEPPER: 'pendek' }), /PIN_PEPPER/);
  assert.equal(getPepper({ PIN_PEPPER: PEPPER }), PEPPER);
});

test('kode acak & PIN sementara', () => {
  const c = randomCode(12);
  assert.equal(c.length, 12);
  assert.ok([...c].every((ch) => CODE_ALPHABET.includes(ch)));
  for (let i = 0; i < 200; i++) {
    const p = randomTempPin();
    assert.match(p, /^\d{6}$/);
    assert.equal(pinProblem(p), null);
  }
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
});
