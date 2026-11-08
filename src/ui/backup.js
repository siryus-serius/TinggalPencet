import { h, mount, pageHead, backButton, confirmBig, toast, busy, downloadFile } from './dom.js';
import { fetchAllDays, replaceDays } from '../data/sales.js';
import { itemsOfDay } from '../lib/report.js';
import { isDateKey, dateKey } from '../lib/dates.js';
import { angka } from '../lib/format.js';

/** Unduh backup (semua) + pulihkan (Pemilik). Backup TIDAK berisi akun, PIN, atau nomor WA. */
export function mountBackup(screen, { S, back }) {
  const isOwner = S.role === 'owner';

  async function download(btn) {
    await busy(btn, async () => {
      const days = await fetchAllDays(S.storeId);
      const data = {
        app: 'rekap-teh',
        version: 2,
        exportedAt: new Date().toISOString(),
        store: { name: S.store?.name, settings: S.store?.settings || {} },
        menu: S.menu.map(({ id, name, price, order, active }) => ({ id, name, price, order, active })),
        days: Object.fromEntries(days.map((d) => [d.date, { items: d.items || {} }])),
      };
      downloadFile(`backup-rekap-teh-${dateKey(new Date())}.json`, JSON.stringify(data, null, 1), 'application/json');
      toast(`💾 Backup ${days.length} hari diunduh`);
    });
  }

  function home() {
    const dl = h('button', { class: 'btn btn-xl btn-green' }, '💾 UNDUH BACKUP');
    dl.addEventListener('click', () => download(dl));
    const file = h('input', { type: 'file', accept: '.json,application/json', class: 'hidden' });
    file.addEventListener('change', () => file.files[0] && readFile(file.files[0]));
    mount(
      screen,
      backButton('KEMBALI', back),
      pageHead(isOwner ? 'BACKUP & PULIHKAN' : 'UNDUH BACKUP'),
      h('div', { class: 'stack' },
        h('div', { class: 'info-box' }, 'Backup berisi semua catatan penjualan dan menu. TIDAK berisi akun, PIN, atau nomor WA. Simpan di tempat aman (mis. Google Drive pribadi).'),
        dl,
        isOwner && h('h2', { class: 'section' }, 'Pulihkan dari file backup'),
        isOwner && h('div', { class: 'muted' }, 'Angka di cloud untuk tanggal yang dipilih akan DIGANTI dengan isi file (tidak ditambah, jadi tidak dobel).'),
        isOwner && file,
        isOwner && h('button', { class: 'btn', onClick: () => file.click() }, '📂 PILIH FILE BACKUP'),
      ),
    );
  }

  async function readFile(f) {
    let data;
    try {
      data = JSON.parse(await f.text());
    } catch {
      return toast('File bukan backup yang valid.', 'err');
    }
    if (!data || data.app !== 'rekap-teh' || typeof data.days !== 'object') return toast('File bukan backup Rekap Teh.', 'err');
    const fileDays = Object.entries(data.days)
      .filter(([k, v]) => isDateKey(k) && v && typeof v.items === 'object')
      .map(([date, v]) => ({ date, items: sanitizeItems(v.items) }));
    const cloud = Object.fromEntries((await fetchAllDays(S.storeId)).map((d) => [d.date, d]));
    const diffs = fileDays
      .map((d) => ({ date: d.date, items: d.items, fileCup: cupOf(d), cloudCup: cupOf(cloud[d.date]), same: sameItems(d, cloud[d.date]) }))
      .filter((d) => !d.same)
      .sort((a, b) => a.date.localeCompare(b.date));
    showDiff(diffs);
  }

  function showDiff(diffs) {
    if (diffs.length === 0) {
      mount(screen, backButton('KEMBALI', home), pageHead('PULIHKAN'), h('div', { class: 'ok-box' }, '✅ Isi file sama dengan data di cloud. Tidak ada yang perlu dipulihkan.'));
      return;
    }
    const checks = new Map();
    const go = h('button', { class: 'btn btn-xl btn-red' }, 'GANTI YANG DICENTANG');
    go.addEventListener('click', async () => {
      const picked = diffs.filter((d) => checks.get(d.date).checked);
      if (!picked.length) return toast('Belum ada tanggal yang dicentang.', 'err');
      const ok = await confirmBig({ title: `Ganti ${picked.length} tanggal?`, message: 'Angka di cloud untuk tanggal-tanggal ini akan diganti dengan isi file.', yes: 'YA, GANTI', danger: true });
      if (!ok) return;
      await busy(go, async () => {
        await replaceDays(S.storeId, picked, S.uid);
        toast(`✅ ${picked.length} tanggal dipulihkan`);
        home();
      });
    });
    mount(
      screen,
      backButton('BATAL', home),
      pageHead('PULIHKAN', `${diffs.length} tanggal berbeda`),
      h('div', { class: 'stack' },
        diffs.map((d) => {
          const cb = h('input', { type: 'checkbox', checked: true, style: 'width:32px;height:32px' });
          cb.checked = true;
          checks.set(d.date, cb);
          return h('label', { class: 'list-card row', style: 'gap:12px' },
            cb,
            h('span', { style: 'flex:1' },
              h('div', { class: 't' }, d.date),
              h('div', { class: 's' }, `Cloud: ${angka(d.cloudCup)} cup → File: ${angka(d.fileCup)} cup`),
            ),
          );
        }),
        go,
      ),
    );
  }

  home();
}

function sanitizeItems(items) {
  const out = {};
  Object.entries(items || {}).forEach(([k, it]) => {
    if (!it || typeof it !== 'object') return;
    const qty = Math.max(0, Math.floor(Number(it.qty) || 0));
    const price = Math.max(0, Math.floor(Number(it.price) || 0));
    if (!qty) return;
    out[String(k).slice(0, 80)] = { menuId: String(it.menuId || k.split('_')[0]).slice(0, 40), name: String(it.name || '').slice(0, 60), price, qty };
  });
  return out;
}

const cupOf = (d) => itemsOfDay(d).reduce((s, it) => s + it.qty, 0);

function sameItems(a, b) {
  const norm = (d) =>
    JSON.stringify(
      itemsOfDay(d)
        .map((it) => [it.key, it.qty, it.price])
        .sort(),
    );
  return norm(a) === norm(b);
}
