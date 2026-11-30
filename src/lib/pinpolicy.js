// Aturan PIN — dipakai di aplikasi (pesan cepat) DAN di server (penegakan sebenarnya).

const COMMON = new Set([
  // 4 digit populer
  '1212', '1313', '1122', '2580', '0852', '1004', '2000', '2001', '4321', '6969', '1357', '2468',
  '7777', '1110', '1112', '1001', '1010', '2020', '2121', '2323', '1234', '0123', '9876', '5683',
  '0007', '1066', '2525', '1998', '1999', '0101', '0202', '1230', '1471', '7410', '3698', '9632',
  '1590', '7531', '0909', '1414', '4444', '5555', '6666', '8888', '9999', '0000', '1111', '2222', '3333',
  // 6 digit populer
  '123123', '121212', '112233', '123321', '147258', '159753', '246810', '520520', '696969', '789456',
  '111222', '654321', '123654', '102030', '000000', '112211', '131313', '147147', '159357', '252525',
  '456789', '987654', '010203', '100200', '123456', '147852', '258369', '741852', '963852', '789789',
  '456456', '321321', '777777', '666666', '888888', '999999', '555555', '101010', '202020', '212121',
  '232323', '242424', '200000', '199999', '135790', '098765', '123789', '369369', '159159', '753951',
]);

function isSequential(pin) {
  const d = pin.split('').map(Number);
  const up = d.every((v, i) => i === 0 || v === (d[i - 1] + 1) % 10);
  const down = d.every((v, i) => i === 0 || v === (d[i - 1] + 9) % 10);
  return up || down;
}

/** Mengembalikan pesan masalah, atau null kalau PIN boleh dipakai. */
export function pinProblem(pin) {
  if (!/^(\d{4}|\d{6})$/.test(String(pin))) return 'PIN harus 4 atau 6 angka.';
  if (/^(\d)\1+$/.test(pin)) return 'PIN tidak boleh angka yang sama semua.';
  if (isSequential(pin)) return 'PIN tidak boleh angka berurutan.';
  if (/^(\d\d)\1+$/.test(pin)) return 'PIN tidak boleh pola berulang.';
  if (pin.length === 6 && /^(\d{3})\1$/.test(pin)) return 'PIN tidak boleh pola berulang.';
  if (pin.length === 4 && /^(19[4-9]\d|20[0-2]\d)$/.test(pin)) return 'PIN tidak boleh berupa tahun.';
  if (COMMON.has(pin)) return 'PIN ini terlalu mudah ditebak.';
  return null;
}

/* ---------------- Password admin aplikasi ---------------- */
const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', 'passw0rd', '1234567890', '0123456789', '12345678910',
  'qwertyuiop', 'qwerty12345', 'admin12345', 'administrator', 'iloveyou12', 'abcdefghij', 'abc1234567',
]);

/** Pesan kesalahan password admin, atau null kalau boleh. */
export function passwordProblem(pw, username = '') {
  const s = String(pw ?? '');
  if (s.length < 10) return 'Password minimal 10 karakter.';
  if (s.length > 128) return 'Password maksimal 128 karakter.';
  if (/^(.)\1+$/.test(s)) return 'Password tidak boleh satu karakter berulang.';
  if (COMMON_PASSWORDS.has(s.toLowerCase())) return 'Password terlalu umum. Pilih yang lain.';
  if (username && s.toLowerCase().includes(String(username).toLowerCase())) return 'Password tidak boleh memuat username.';
  return null;
}
