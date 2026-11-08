export const angka = (n) => Number(n || 0).toLocaleString('id-ID');
export const rupiah = (n) => 'Rp ' + angka(n);
