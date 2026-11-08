// Aturan batas percobaan PIN — fungsi murni supaya mudah diuji.
//
// Percobaan "dipesan" (dihitung) SEBELUM PIN diperiksa, di dalam transaksi.
// Dengan begitu, 50 permintaan serentak tidak bisa lolos sebelum hitungan naik.
// Kalau PIN benar, hitungan dikosongkan.

export const POLICY = {
  windowMax: 5, // salah 5x ...
  windowMs: 15 * 60 * 1000, // ... dalam 15 menit → kunci sementara
  totalMax: 10, // salah 10x tanpa login benar → kunci sampai dibuka Pemilik
};

export const IP_POLICY = {
  max: 20, // 20 percobaan gagal per IP ...
  windowMs: 60 * 60 * 1000, // ... per jam
};

/** @returns {{locked:false} | {locked:true, reason:'owner'} | {locked:true, reason:'temp', retryAt:number}} */
export function checkLock(acc, now, policy = POLICY) {
  const failed = acc.failedCount || 0;
  if (acc.lockedByOwner || failed >= policy.totalMax) return { locked: true, reason: 'owner' };
  const ws = acc.windowStart || 0;
  const wc = now - ws >= policy.windowMs ? 0 : acc.windowCount || 0;
  if (wc >= policy.windowMax) return { locked: true, reason: 'temp', retryAt: ws + policy.windowMs };
  return { locked: false };
}

/** Perubahan field setelah satu percobaan dipesan. */
export function reserveAttempt(acc, now, policy = POLICY) {
  const expired = now - (acc.windowStart || 0) >= policy.windowMs;
  const windowStart = expired ? now : acc.windowStart;
  const windowCount = (expired ? 0 : acc.windowCount || 0) + 1;
  const failedCount = (acc.failedCount || 0) + 1;
  return {
    failedCount,
    windowStart,
    windowCount,
    lockedByOwner: failedCount >= policy.totalMax,
  };
}

/** Sisa kesempatan sebelum terkunci (setelah percobaan ini gagal). */
export function remainingAttempts(reserved, policy = POLICY) {
  return Math.max(0, Math.min(policy.windowMax - reserved.windowCount, policy.totalMax - reserved.failedCount));
}

export const RESET_FIELDS = { failedCount: 0, windowCount: 0, windowStart: 0, lockedByOwner: false };

export function checkIp(rec, now, policy = IP_POLICY) {
  const ws = rec.windowStart || 0;
  const count = now - ws >= policy.windowMs ? 0 : rec.count || 0;
  return count >= policy.max ? { blocked: true, retryAt: ws + policy.windowMs } : { blocked: false };
}

export function reserveIp(rec, now, policy = IP_POLICY) {
  const expired = now - (rec.windowStart || 0) >= policy.windowMs;
  return { windowStart: expired ? now : rec.windowStart, count: (expired ? 0 : rec.count || 0) + 1 };
}

export function lockMessage(lock) {
  if (lock.reason === 'owner') return 'Akun terkunci karena terlalu banyak PIN salah. Minta Pemilik membuka kunci.';
  const min = Math.max(1, Math.ceil((lock.retryAt - Date.now()) / 60000));
  return `Terlalu banyak PIN salah. Coba lagi dalam ${min} menit.`;
}
