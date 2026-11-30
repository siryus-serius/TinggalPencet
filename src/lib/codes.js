// Format Kode Akun & Kode Pemulihan — dipakai aplikasi dan server.

// Tanpa huruf/angka yang mirip: 0 O 1 I L
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** "Pak Budi!" -> "pakbudi" */
export function slugNickname(nickname) {
  const s = String(nickname || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12);
  return s || 'akun';
}

// Username = ID akun untuk masuk. Contoh: "bapak", "budi_2".
// Kode Akun model lama ("bapak.7qk3") tetap sah, jadi akun lama tetap bisa masuk.
const USERNAME_RE = /^[a-z0-9](?:[a-z0-9._]{1,18})[a-z0-9]$/;
const LEGACY_RE = /^[a-z0-9]{1,12}\.[a-z0-9]{4}$/;

/** Normalisasi username ketikan user → ID dokumen. " Bapak " -> "bapak", "@budi" -> "budi" */
export function normalizeAccountCode(input) {
  return String(input || '').trim().toLowerCase().replace(/\s+/g, '').replace(/^@/, '');
}

export function isValidAccountCode(code) {
  return (USERNAME_RE.test(code) && !/[._]{2}/.test(code)) || LEGACY_RE.test(code);
}

/** Pesan kesalahan username baru, atau null kalau boleh. */
export function usernameProblem(code) {
  if (code.length < 3) return 'Username minimal 3 huruf.';
  if (code.length > 20) return 'Username maksimal 20 huruf.';
  if (!/^[a-z0-9._]+$/.test(code)) return 'Username hanya boleh huruf kecil, angka, titik (.) atau garis bawah (_). Tanpa spasi.';
  if (!isValidAccountCode(code)) return 'Username harus diawali dan diakhiri huruf/angka, tanpa titik/garis bawah berurutan.';
  return null;
}

/** Usulan username dari nama panggilan: "Pak Budi!" -> "pakbudi" */
export function suggestUsername(nickname) {
  const s = slugNickname(nickname);
  return s.length >= 3 ? s : (s + '123').slice(0, 3);
}

/** Ditampilkan apa adanya (huruf kecil). Masuk tidak membedakan huruf besar/kecil. */
export function displayAccountCode(code) {
  return String(code || '');
}

/** "abcd-efgh-jkmn" / "ABCD EFGH JKMN" -> "ABCDEFGHJKMN" */
export function normalizeRecoveryCode(input) {
  return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function displayRecoveryCode(code) {
  return code.match(/.{1,4}/g).join('-');
}
