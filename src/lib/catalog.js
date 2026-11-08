// Katalog awal (20 menu). Dipakai untuk mengisi menu toko saat toko dibuat,
// dan untuk membaca harga data v1 saat migrasi.
export const DEFAULT_MENU = [
  ['M5-01', 'Es Teh Original', 5000],
  ['M5-02', 'Teh Manis Panas', 5000],
  ['M5-03', 'Teh Tawar Dingin', 5000],
  ['M5-04', 'Teh Melati Panas', 5000],
  ['M5-05', 'Es Teh Kampul', 5000],
  ['M10-01', 'Es Teh Lemon', 10000],
  ['M10-02', 'Es Teh Leci', 10000],
  ['M10-03', 'Es Teh Susu (Milk Tea)', 10000],
  ['M10-04', 'Teh Jahe Panas', 10000],
  ['M10-05', 'Es Teh Mint', 10000],
  ['M15-01', 'Teh Tarik Spesial', 15000],
  ['M15-02', 'Green Tea Susu', 15000],
  ['M15-03', 'Teh Chamomile Madu', 15000],
  ['M15-04', 'Es Earl Grey Tea', 15000],
  ['M15-05', 'Teh Peach Float', 15000],
  ['M20-01', 'Royal Artisan Blend', 20000],
  ['M20-02', 'Cheese Tea Premium', 20000],
  ['M20-03', 'Bunga Telang Madu', 20000],
  ['M20-04', 'Matcha Premium Tea', 20000],
  ['M20-05', 'Teh Herbal Racikan', 20000],
].map(([id, name, price], i) => ({ id, name, price, order: i + 1, active: true }));

export const V1_CATALOG = Object.fromEntries(DEFAULT_MENU.map((m) => [m.id, m]));

// Kunci localStorage milik v1.
export const V1_STORAGE_KEY = 'rekap_penjualan_teh';

// Ikon kartu harga, dipakai bergiliran sesuai urutan harga.
export const TIER_ICONS = ['🟢', '🔵', '🟣', '🟠', '🟡', '🔴', '🟤', '⚪'];

/** Kelompokkan menu aktif per harga, urut harga naik. */
export function groupTiers(menu) {
  const byPrice = new Map();
  menu
    .filter((m) => m.active !== false)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name))
    .forEach((m) => {
      if (!byPrice.has(m.price)) byPrice.set(m.price, []);
      byPrice.get(m.price).push(m);
    });
  return [...byPrice.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([price, items], i) => ({ price, items, icon: TIER_ICONS[i % TIER_ICONS.length] }));
}
