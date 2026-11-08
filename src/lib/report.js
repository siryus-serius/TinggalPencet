import { angka, rupiah } from './format.js';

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

export function waText({ storeName, periodLabel, rows }) {
  const t = totals(rows);
  const lines = [];
  lines.push(`*LAPORAN PENJUALAN${storeName ? ' ' + storeName.toUpperCase() : ' TEH'}*`);
  lines.push(`📅 ${periodLabel}`);
  lines.push('------------------------------');
  rows.forEach((r, i) => {
    lines.push(`${i + 1}. ${r.name}`);
    lines.push(`    ${angka(r.cup)} cup x ${rupiah(r.price)} = *${rupiah(r.total)}*`);
  });
  lines.push('------------------------------');
  lines.push(`🧋 *TOTAL CUP : ${angka(t.cup)} cup*`);
  lines.push(`💰 *TOTAL UANG : ${rupiah(t.total)}*`);
  return lines.join('\n');
}

function csvCell(v) {
  const s = String(v);
  return /[";\r\n,]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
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
