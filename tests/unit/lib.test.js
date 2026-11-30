import { test } from 'node:test';
import assert from 'node:assert/strict';
import { todayKey, canEditDate, daysBetween, shiftMonth, daysInMonth } from '../../src/lib/dates.js';
import { normalizePhone, maskPhone, formatPhone, parseManyContacts, validateContacts } from '../../src/lib/phone.js';
import { pinProblem } from '../../src/lib/pinpolicy.js';
import { normalizeAccountCode, isValidAccountCode, displayAccountCode, slugNickname, normalizeRecoveryCode, usernameProblem, suggestUsername } from '../../src/lib/codes.js';
import { aggregateByMenu, aggregateByDay, totals, buildCsv, waText, qtyByMenu, itemsOfDay, csvCell, csvFileName, fileSlug } from '../../src/lib/report.js';
import { groupTiers, DEFAULT_MENU } from '../../src/lib/catalog.js';

test('tanggal catatan = tanggal kalender (ganti hari jam 00.00)', () => {
  assert.equal(todayKey(new Date(2026, 10, 9, 23, 59)), '2026-11-09');
  assert.equal(todayKey(new Date(2026, 10, 10, 0, 0)), '2026-11-10');
  assert.equal(todayKey(new Date(2026, 10, 10, 1, 30)), '2026-11-10');
  assert.equal(todayKey(new Date(2026, 0, 1, 0, 5)), '2026-01-01');
});

test('hak koreksi tanggal', () => {
  assert.equal(canEditDate('owner', '2020-01-01', '2026-11-09'), true);
  assert.equal(canEditDate('pencatat', '2026-11-06', '2026-11-09'), true);
  assert.equal(canEditDate('pencatat', '2026-11-05', '2026-11-09'), false);
  assert.equal(canEditDate('pencatat', '2026-11-10', '2026-11-09'), false);
  assert.equal(canEditDate('pemantau', '2026-11-09', '2026-11-09'), false);
  assert.equal(daysBetween('2026-10-31', '2026-11-01'), 1);
});

test('bulan', () => {
  assert.deepEqual(shiftMonth(2026, 1, -1), [2025, 12]);
  assert.deepEqual(shiftMonth(2026, 12, 1), [2027, 1]);
  assert.equal(daysInMonth(2028, 2), 29);
});

test('nomor HP dinormalisasi & divalidasi', () => {
  assert.equal(normalizePhone('0812-3456-7890'), '6281234567890');
  assert.equal(normalizePhone('+62 812 3456 7890'), '6281234567890');
  assert.equal(normalizePhone('62812 3456 7890'), '6281234567890');
  assert.equal(normalizePhone('812 3456 7890'), '6281234567890');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(normalizePhone('+1 415 555 0100'), null);
  assert.equal(normalizePhone('abc'), null);
  assert.equal(maskPhone('6281234567890'), '+62 812-****-7890');
  assert.equal(formatPhone('6281234567890'), '+62 812-3456-7890');
});

test('tempel banyak nomor', () => {
  const { ok, bad } = parseManyContacts('Budi 0812 3456 7890\nSari: +62 813-1111-2222\n081299998888\nngawur');
  assert.equal(ok.length, 3);
  assert.deepEqual(ok[0], { label: 'Budi', number: '6281234567890' });
  assert.deepEqual(ok[1], { label: 'Sari', number: '6281311112222' });
  assert.equal(ok[2].label, '');
  assert.deepEqual(bad, ['ngawur']);
});

test('validasi daftar kontak: nama wajib, nomor dobel ditolak, maks 10', () => {
  assert.equal(validateContacts([{ label: 'A', number: '081234567890' }]).errors.length, 0);
  assert.equal(validateContacts([{ label: '', number: '081234567890' }]).errors.length, 1);
  const dup = validateContacts([
    { label: 'A', number: '081234567890' },
    { label: 'B', number: '+6281234567890' },
  ]);
  assert.match(dup.errors.join(), /dobel/);
  const many = Array.from({ length: 11 }, (_, i) => ({ label: 'x' + i, number: '08123456' + String(1000 + i) }));
  assert.match(validateContacts(many).errors.join(), /Maksimal/);
});

test('aturan PIN', () => {
  for (const bad of ['123', '12345', '1234567', 'abcd', '0000', '111111', '1234', '123456', '654321', '9876', '7890', '1212', '121212', '123123', '1995', '2580']) {
    assert.ok(pinProblem(bad), `seharusnya ditolak: ${bad}`);
  }
  for (const good of ['4829', '7351', '482913', '730264', '1867']) {
    assert.equal(pinProblem(good), null, `seharusnya boleh: ${good}`);
  }
});

test('kode akun', () => {
  assert.equal(slugNickname('Pak Budi!'), 'pakbudi');
  assert.equal(slugNickname('   '), 'akun');
  assert.equal(normalizeAccountCode(' Bapak.7QK3 '), 'bapak.7qk3');
  assert.ok(isValidAccountCode('bapak.7qk3'));
  assert.ok(isValidAccountCode('bapak7qk3')); // sekarang sah sebagai username
  assert.ok(!isValidAccountCode('../x.abcd'));
  assert.equal(displayAccountCode('bapak.7qk3'), 'bapak.7qk3');
});

test('username', () => {
  assert.equal(normalizeAccountCode(' @Bapak '), 'bapak');
  for (const ok of ['bapak', 'admin', 'pak.budi', 'budi_2', 'abc', 'admin.6xfh']) {
    assert.equal(usernameProblem(ok), null, `seharusnya boleh: ${ok}`);
    assert.ok(isValidAccountCode(ok));
  }
  for (const bad of ['ab', 'pak budi', 'budi!', '.budi', 'budi.', 'pa..k', 'a'.repeat(21), '../x', 'Bapak']) {
    assert.ok(usernameProblem(bad), `seharusnya ditolak: ${bad}`);
  }
  assert.equal(suggestUsername('Pak Budi!'), 'pakbudi');
  assert.equal(suggestUsername('Al'), 'al1');
  assert.equal(normalizeRecoveryCode('abcd-efgh jkmn'), 'ABCDEFGHJKMN');
});

const days = [
  { date: '2026-11-08', items: { 'M5-01_5000': { menuId: 'M5-01', name: 'Es Teh Original', price: 5000, qty: 3 } } },
  {
    date: '2026-11-09',
    items: {
      'M5-01_5000': { menuId: 'M5-01', name: 'Es Teh Original', price: 5000, qty: 2 },
      'M5-01_6000': { menuId: 'M5-01', name: 'Es Teh Original', price: 6000, qty: 1 },
      'M10-01_10000': { menuId: 'M10-01', name: 'Es Teh Lemon', price: 10000, qty: 4 },
      'M10-02_10000': { menuId: 'M10-02', name: 'Es Teh Leci', price: 10000, qty: -1 },
    },
  },
];

test('rekap per menu memisahkan harga lama & baru, qty negatif = 0', () => {
  const rows = aggregateByMenu(days, { 'M5-01': 1, 'M10-01': 6 });
  assert.deepEqual(rows.map((r) => [r.menuId, r.price, r.cup, r.total]), [
    ['M5-01', 5000, 5, 25000],
    ['M5-01', 6000, 1, 6000],
    ['M10-01', 10000, 4, 40000],
  ]);
  assert.deepEqual(totals(rows), { cup: 10, total: 71000 });
  assert.deepEqual(qtyByMenu(days[1]), { 'M5-01': 3, 'M10-01': 4 });
  assert.equal(itemsOfDay(null).length, 0);
});

test('rekap per hari', () => {
  assert.deepEqual(aggregateByDay(days), [
    { date: '2026-11-08', cup: 3, total: 15000 },
    { date: '2026-11-09', cup: 7, total: 56000 },
  ]);
});

test('CSV: kolom tanggal, pemisah ;, BOM, baris TOTAL', () => {
  const csv = buildCsv(days, {});
  assert.ok(csv.startsWith('﻿Tanggal;Nama Menu;Harga;Cup;Total (Rp)'));
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines[1], '2026-11-08;Es Teh Original;5000;3;15000');
  assert.equal(lines.at(-1), 'TOTAL;;;10;71000');
});

test('teks WA', () => {
  const t = waText({ storeName: 'Teh Bapak', periodLabel: 'Senin, 9 November 2026', rows: aggregateByMenu([days[0]]) });
  assert.ok(t.startsWith('*LAPORAN PENJUALAN*\n*TEH BAPAK*\nSenin, 9 November 2026\n```\n'));
  assert.ok(t.endsWith('\n```'));
  assert.match(t, /Total \(Rp\) +15\.000/);
  assert.doesNotMatch(t, /\p{Extended_Pictographic}/u, 'tanpa emoji');
  // Semua baris di blok monospace maks. 30 huruf; baris berangka rata kanan (tepat 30).
  const block = t.split('```')[1].split('\n').filter(Boolean);
  block.forEach((l) => assert.ok(l.length <= 30, `terlalu panjang: "${l}"`));
  block.filter((l) => /\d$/.test(l)).forEach((l) => assert.equal(l.length, 30, `tidak rata kanan: "${l}"`));
});

test('teks WA: nama menu panjang dipotong rapi', () => {
  const rows = [{ name: 'Teh Herbal Racikan Spesial Nenek Moyang Kita', price: 20000, cup: 12, total: 240000 }];
  const t = waText({ storeName: 'Teh Bapak', periodLabel: 'Bulan November 2026', rows });
  const block = t.split('```')[1].split('\n').filter(Boolean);
  block.forEach((l) => assert.ok(l.length <= 30, `terlalu panjang: "${l}"`));
  assert.ok(block.includes('   12 x 20.000         240.000'), block.join('\n'));
});

test('kartu harga dari menu aktif', () => {
  const tiers = groupTiers([...DEFAULT_MENU, { id: 'X', name: 'Lama', price: 5000, order: 99, active: false }]);
  assert.deepEqual(tiers.map((t) => [t.price, t.items.length]), [[5000, 5], [10000, 5], [15000, 5], [20000, 5]]);
});

test('CSV: cegah formula injection', () => {
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(csvCell('+62812'), "'+62812");
  assert.equal(csvCell('-5'), "'-5");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell('Es Teh'), 'Es Teh');
  assert.equal(csvCell(-5), '-5'); // angka tidak diubah
  assert.equal(csvCell(5000), '5000');
  const csv = buildCsv([{ date: '2026-11-30', items: { x_5000: { menuId: 'x', name: '=1+1', price: 5000, qty: 1 } } }]);
  assert.match(csv, /;'=1\+1;/);
});

test('nama file CSV: toko-tanggal-bulan-tahun-hari', () => {
  assert.equal(csvFileName('Teh Bapak', { date: '2026-11-30' }), 'teh-bapak-30-november-2026-senin.csv');
  assert.equal(csvFileName('Teh Bapak', { date: '2026-01-04' }), 'teh-bapak-04-januari-2026-minggu.csv');
  assert.equal(csvFileName('Teh Bapak', { year: 2026, month: 11 }), 'teh-bapak-november-2026-sebulan.csv');
  assert.equal(csvFileName('../Toko "Bu Sri" #1!', { date: '2026-11-30' }), 'toko-bu-sri-1-30-november-2026-senin.csv');
  assert.equal(csvFileName('', { date: '2026-11-30' }), 'toko-30-november-2026-senin.csv');
  assert.equal(fileSlug('Café Ñoño'), 'cafe-nono');
});

test('header keamanan vercel.json = public/_headers (Netlify)', async () => {
  const fs = await import('node:fs');
  const vercel = JSON.parse(fs.readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
  const v = vercel.headers.find((x) => x.source === '/(.*)').headers.map((x) => `${x.key}: ${x.value}`);
  let inAll = false;
  const n = [];
  for (const line of fs.readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { inAll = line.trim() === '/*'; continue; }
    if (inAll) n.push(line.trim());
  }
  assert.deepEqual(v, n, 'Ubah keduanya bersamaan');
  assert.ok(v.some((x) => x.startsWith('Content-Security-Policy:')));
  assert.ok(vercel.rewrites.some((r) => r.source === '/admin' && r.destination === '/admin.html'));
});
