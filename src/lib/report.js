import { angka, rupiah } from './format.js';
import { BULAN, HARI, pad } from './dates.js';

/**
 * Ubah dokumen hari ({items:{key:{menuId,name,price,qty}}}) jadi daftar item.
 * qty negatif (mis. dua HP mengurangi bersamaan) dianggap 0.
 */
export function itemsOfDay(day) {
  const items = (day && day.items) || {};
  return Object.entries(items)
    .map(([key, it]) => ({
      key,
      menuId: it.menuId || key.split('_')[0],
      name: it.name || it.menuId || key,
      price: Number(it.price) || 0,
      qty: Math.max(0, Number(it.qty) || 0),
    }))
    .filter((it) => it.qty > 0);
}

/** Jumlah cup per menuId untuk satu hari (semua harga digabung). */
export function qtyByMenu(day) {
  const out = {};
  itemsOfDay(day).forEach((it) => {
    out[it.menuId] = (out[it.menuId] || 0) + it.qty;
  });
  return out;
}

/**
 * Rekap per menu (+ harga). days: [{date, items}]. menuOrder: {menuId: order}.
 * Menu yang harganya berubah muncul sebagai dua baris (harga lama & baru).
 */
export function aggregateByMenu(days, menuOrder = {}) {
  const map = new Map();
  days.forEach((d) =>
    itemsOfDay(d).forEach((it) => {
      const k = `${it.menuId}_${it.price}`;
      const row = map.get(k) || { menuId: it.menuId, name: it.name, price: it.price, cup: 0, total: 0 };
      row.cup += it.qty;
      row.total += it.qty * it.price;
      map.set(k, row);
    }),
  );
  const ord = (id) => menuOrder[id] ?? 1e9;
  return [...map.values()].sort((a, b) => a.price - b.price || ord(a.menuId) - ord(b.menuId) || a.name.localeCompare(b.name));
}

/** Rekap per hari. */
export function aggregateByDay(days) {
  return days
    .map((d) => {
      const items = itemsOfDay(d);
      return {
        date: d.date,
        cup: items.reduce((s, it) => s + it.qty, 0),
        total: items.reduce((s, it) => s + it.qty * it.price, 0),
      };
    })
    .filter((r) => r.cup > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function totals(rows) {
  return rows.reduce((t, r) => ({ cup: t.cup + r.cup, total: t.total + r.total }), { cup: 0, total: 0 });
}

/** Lebar baris di blok monospace WA (muat di layar HP tanpa terpotong). */
export const WA_WIDTH = 30;

/** "kiri" ... "kanan" rata kiri-kanan dalam lebar tertentu. */
function lr(left, right, width = WA_WIDTH) {
  const gap = width - left.length - right.length;
  return gap >= 1 ? left + ' '.repeat(gap) + right : `${left}\n${' '.repeat(Math.max(0, width - right.length))}${right}`;
}

/** Potong ke beberapa baris maks. `width` huruf, per kata. */
function wrap(text, width, indent = '') {
  const out = [];
  let line = '';
  for (const word of String(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > width && line) {
      out.push(line);
      line = indent + word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/**
 * Teks laporan WhatsApp, tanpa emoji. Rincian di blok monospace (```) supaya angka rata kanan:
 *
 *   *LAPORAN PENJUALAN*
 *   *TEH BAPAK*
 *   Selasa, 1 Desember 2026
 *   ```
 *   1. Royal Artisan Blend
 *      1 x 20.000          20.000
 *   ------------------------------
 *   Total cup                    1
 *   Total (Rp)              20.000
 *   ```
 */
export function waText({ storeName, periodLabel, rows }) {
  const t = totals(rows);
  const line = '-'.repeat(WA_WIDTH);
  const body = [];
  rows.forEach((r, i) => {
    const no = `${i + 1}. `;
    wrap(r.name, WA_WIDTH - no.length).forEach((part, k) => body.push((k === 0 ? no : ' '.repeat(no.length)) + part));
    body.push(lr(`${' '.repeat(no.length)}${angka(r.cup)} x ${angka(r.price)}`, angka(r.total)));
  });
  body.push(line);
  body.push(lr('Total cup', angka(t.cup)));
  body.push(lr('Total (Rp)', angka(t.total)));

  return [
    '*LAPORAN PENJUALAN*',
    `*${(storeName || 'Toko Teh').toUpperCase()}*`,
    periodLabel,
    '```',
    ...body,
    '```',
  ].join('\n');
}

export function csvCell(v) {
  let s = String(v);
  // Cegah "formula injection": teks yang diawali = + - @ (atau tab/CR) dijalankan
  // Excel sebagai rumus. Diberi awalan ' supaya tampil sebagai teks biasa.
  // Angka (harga, cup, total) tidak diubah.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[";\r\n,]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** "Teh Bapak!" -> "teh-bapak" (untuk nama file) */
export function fileSlug(text, fallback = 'toko') {
  const s = String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return s || fallback;
}

/**
 * Nama file CSV: toko-tanggal-bulan-tahun-hari.
 *   satu hari : teh-bapak-30-november-2026-senin.csv
 *   sebulan   : teh-bapak-november-2026-sebulan.csv
 */
export function csvFileName(storeName, period) {
  const toko = fileSlug(storeName);
  if (period.date) {
    const [y, m, d] = period.date.split('-').map(Number);
    const hari = HARI[new Date(y, m - 1, d).getDay()];
    return `${toko}-${pad(d)}-${BULAN[m - 1].toLowerCase()}-${y}-${hari.toLowerCase()}.csv`;
  }
  return `${toko}-${BULAN[period.month - 1].toLowerCase()}-${period.year}-sebulan.csv`;
}

/**
 * CSV untuk Excel (pemisah titik-koma, BOM UTF-8).
 * Kolom: Tanggal;Nama Menu;Harga;Cup;Total (Rp) — satu baris per hari per menu.
 */
export function buildCsv(days, menuOrder = {}) {
  const out = [['Tanggal', 'Nama Menu', 'Harga', 'Cup', 'Total (Rp)']];
  let cup = 0;
  let total = 0;
  [...days]
    .sort((a, b) => a.date.localeCompare(b.date))
    .forEach((d) => {
      aggregateByMenu([d], menuOrder).forEach((r) => {
        out.push([d.date, r.name, r.price, r.cup, r.total]);
        cup += r.cup;
        total += r.total;
      });
    });
  out.push(['TOTAL', '', '', cup, total]);
  return '﻿' + out.map((r) => r.map(csvCell).join(';')).join('\r\n');
}
