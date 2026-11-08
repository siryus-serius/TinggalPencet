export const MAX_CONTACTS = 10;

/**
 * Ubah nomor Indonesia ke format WA: 62xxxxxxxxx.
 * Menerima 08…, 8…, +62…, 62…, dengan spasi/strip/titik/kurung.
 * Mengembalikan null kalau tidak valid.
 */
export function normalizePhone(input) {
  let s = String(input ?? '').replace(/[\s\-().]/g, '');
  if (s.startsWith('+')) s = s.slice(1);
  if (!/^\d+$/.test(s)) return null;
  if (s.startsWith('0')) s = '62' + s.slice(1);
  else if (s.startsWith('8')) s = '62' + s;
  if (!s.startsWith('62')) return null;
  const rest = s.slice(2);
  if (rest.length < 9 || rest.length > 13 || rest[0] === '0') return null;
  return s;
}

/** +62 812-3456-7890 */
export function formatPhone(n) {
  const rest = n.slice(2);
  const parts = [rest.slice(0, 3), rest.slice(3, 7), rest.slice(7)].filter(Boolean);
  return '+62 ' + parts.join('-');
}

/** +62 812-****-7890 */
export function maskPhone(n) {
  const rest = n.slice(2);
  return `+62 ${rest.slice(0, 3)}-****-${rest.slice(-4)}`;
}

/**
 * Tempel banyak nomor, satu per baris. Contoh baris:
 *   Budi 0812 3456 7890
 *   Sari: +62 813-1111-2222
 *   081299998888
 */
export function parseManyContacts(text) {
  const ok = [];
  const bad = [];
  String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((line) => {
      const m = line.match(/(\+?[\d][\d\s\-().]{7,})\s*$/);
      const number = m ? normalizePhone(m[1]) : null;
      if (!number) {
        bad.push(line);
        return;
      }
      const label = line.slice(0, m.index).replace(/[:=\-–,]+\s*$/, '').trim();
      ok.push({ label, number });
    });
  return { ok, bad };
}

/**
 * Validasi daftar kontak sebelum disimpan.
 * @returns {{contacts: Array, errors: string[]}}
 */
export function validateContacts(list) {
  const errors = [];
  const seen = new Set();
  const contacts = [];
  list.forEach((c, i) => {
    const label = String(c.label || '').trim().slice(0, 40);
    const number = normalizePhone(c.number);
    const row = `Baris ${i + 1}`;
    if (!label) errors.push(`${row}: nama belum diisi.`);
    if (!number) errors.push(`${row}: nomor tidak valid.`);
    else if (seen.has(number)) errors.push(`${row}: nomor ${maskPhone(number)} dobel.`);
    if (number) seen.add(number);
    contacts.push({ ...c, label, number });
  });
  if (contacts.length > MAX_CONTACTS) errors.push(`Maksimal ${MAX_CONTACTS} nomor.`);
  return { contacts, errors };
}
