export const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

export const pad = (n) => String(n).padStart(2, '0');

export function dateKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isDateKey(k) {
  return typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
}

/** Tanggal hari ini menurut kalender HP (ganti hari tepat jam 00.00). */
export function todayKey(now = new Date()) {
  return dateKey(now);
}

export function parseKey(k) {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function longDate(k) {
  const d = parseKey(k);
  return `${HARI[d.getDay()]}, ${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`;
}

export function shortDate(k) {
  const d = parseKey(k);
  return `${d.getDate()} ${BULAN[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
}

export function daysInMonth(y, m) {
  return new Date(y, m, 0).getDate(); // m = 1..12
}

/** Selisih hari kalender: b - a. */
export function daysBetween(aKey, bKey) {
  return Math.round((parseKey(bKey) - parseKey(aKey)) / 864e5);
}

/** Pencatat boleh mengubah hari dagang ini sampai 3 hari ke belakang. */
export const PENCATAT_EDIT_DAYS = 3;

export function canEditDate(role, key, todayKey) {
  if (role === 'owner') return true;
  if (role !== 'pencatat') return false;
  const diff = daysBetween(key, todayKey);
  return diff >= 0 && diff <= PENCATAT_EDIT_DAYS;
}

export function monthLabel(y, m) {
  return `${BULAN[m - 1]} ${y}`;
}

export function shiftMonth(y, m, delta) {
  const d = new Date(y, m - 1 + delta, 1);
  return [d.getFullYear(), d.getMonth() + 1];
}
