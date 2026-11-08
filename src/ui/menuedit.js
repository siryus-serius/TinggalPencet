import { h, mount, pageHead, backButton, toast, busy, field } from './dom.js';
import { saveMenuItem, swapOrder, normalizeOrder, newMenuId } from '../data/menu.js';
import { rupiah } from '../lib/format.js';

/** Atur menu (Pemilik). Menu lama dinonaktifkan, tidak dihapus, supaya rekap lama tetap utuh. */
export function mountMenuEditor(screen, { S, back }) {
  let view = 'list';
  let menu = sorted(S.menu);

  function sorted(list) {
    return [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
  }

  function renderList() {
    view = 'list';
    mount(
      screen,
      backButton('KEMBALI', back),
      pageHead('ATUR MENU'),
      h('div', { class: 'info-box', style: 'margin-bottom:12px' }, 'Mengubah harga TIDAK mengubah rekap lama. Menu yang tidak dijual lagi cukup di-NONAKTIFKAN.'),
      h('button', { class: 'btn btn-xl btn-green', style: 'margin-bottom:12px', onClick: () => renderEdit(null) }, '+ TAMBAH MENU'),
      h('div', { class: 'stack' },
        menu.map((m, i) =>
          h('div', { class: 'list-card', style: m.active === false ? 'opacity:.6' : '' },
            h('div', { class: 't' }, m.name, m.active === false && h('span', { class: 'badge' }, 'NONAKTIF')),
            h('div', { class: 's', style: 'font-size:22px' }, rupiah(m.price)),
            h('div', { class: 'row mt', style: 'flex-wrap:wrap' },
              h('button', { class: 'icon-btn', 'aria-label': 'Naik', disabled: i === 0, onClick: (e) => move(e.target, i, -1) }, '▲'),
              h('button', { class: 'icon-btn', 'aria-label': 'Turun', disabled: i === menu.length - 1, onClick: (e) => move(e.target, i, 1) }, '▼'),
              h('button', { class: 'icon-btn', 'aria-label': 'Ubah', onClick: () => renderEdit(m) }, '✏️'),
              h('button', {
                class: 'btn btn-sm',
                style: 'flex:2',
                onClick: (e) => busy(e.target, () => saveMenuItem(S.storeId, { id: m.id, active: m.active === false })),
              }, m.active === false ? 'AKTIFKAN' : 'NONAKTIFKAN'),
            ),
          ),
        ),
      ),
    );
  }

  async function move(btn, i, d) {
    const j = i + d;
    if (j < 0 || j >= menu.length) return;
    await busy(btn, async () => {
      const orders = new Set(menu.map((x) => x.order));
      if (orders.size !== menu.length) {
        await normalizeOrder(S.storeId, menu);
        menu = menu.map((x, k) => ({ ...x, order: k + 1 }));
      }
      await swapOrder(S.storeId, menu[i], menu[j]);
    });
  }

  function renderEdit(item) {
    view = 'edit';
    const fName = field({ label: 'NAMA MENU', value: item?.name || '', maxlength: '40' });
    const fPrice = field({ label: 'HARGA (Rp)', value: item ? String(item.price) : '', inputmode: 'numeric', placeholder: 'mis. 5000', hint: 'Menu dengan harga sama dikelompokkan dalam satu kartu harga.' });
    const err = h('div', { class: 'error-box hidden' });
    const save = h('button', { class: 'btn btn-xl btn-green' }, '✅ SIMPAN');
    save.addEventListener('click', () => {
      const name = fName.input.value.trim();
      const price = Number(fPrice.input.value.replace(/[^\d]/g, ''));
      const problem = !name ? 'Nama menu belum diisi.' : !Number.isInteger(price) || price < 500 || price > 1000000 ? 'Harga harus antara 500 dan 1.000.000.' : null;
      if (problem) {
        err.textContent = problem;
        err.classList.remove('hidden');
        return;
      }
      busy(save, async () => {
        const order = item ? item.order : Math.max(0, ...menu.map((m) => m.order ?? 0)) + 1;
        await saveMenuItem(S.storeId, { id: item?.id || newMenuId(), name, price, order, active: item ? item.active !== false : true });
        toast('✅ Menu disimpan');
        renderList();
      });
    });
    mount(screen, backButton('BATAL', renderList), pageHead(item ? 'UBAH MENU' : 'MENU BARU'), h('div', { class: 'stack' }, fName.el, fPrice.el, err, save));
  }

  renderList();
  return {
    update(nextS) {
      S = nextS;
      menu = sorted(S.menu);
      if (view === 'list') renderList();
    },
  };
}
