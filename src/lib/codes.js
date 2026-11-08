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

/** Normalisasi Kode Akun ketikan user → ID dokumen. " Bapak.7qk3 " -> "bapak.7qk3" */
export function normalizeAccountCode(input) {
  return String(input || '').trim().toLowerCase().replace(/\s+/g, '');
}

export function isValidAccountCode(code) {
  return /^[a-z0-9]{1,12}\.[a-z0-9]{4}$/.test(code);
}

/** "bapak.7qk3" -> "bapak.7QK3" untuk ditampilkan */
export function displayAccountCode(code) {
  const [name, suffix = ''] = String(code).split('.');
  return suffix ? `${name}.${suffix.toUpperCase()}` : name;
}

/** "abcd-efgh-jkmn" / "ABCD EFGH JKMN" -> "ABCDEFGHJKMN" */
export function normalizeRecoveryCode(input) {
  return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function displayRecoveryCode(code) {
  return code.match(/.{1,4}/g).join('-');
}
