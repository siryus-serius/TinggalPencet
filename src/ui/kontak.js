import { h, mount, pageHead, backButton, confirmBig, toast, busy, field, modal } from './dom.js';
import { watchContacts, saveContacts, getMode, switchMode } from '../data/contacts.js';
import { maskPhone, formatPhone, validateContacts, parseManyContacts, MAX_CONTACTS } from '../lib/phone.js';

/** Nomor WA pribadi (banyak nomor). */
export function mountContacts(screen, { S, back }) {
  let contacts = [];
  let reveal = new Set();
  let view = 'list';
  let unsub = null;

  function listen() {
    unsub?.();
    unsub = watchContacts(S.uid, (list) => {
      contacts = list;
      if (view === 'list') renderList();
    });
  }

  async function persist(next, msg) {
    await saveContacts(S.uid, next);
    if (msg) toast(msg);
  }

  /* ---------- Daftar ---------- */
  function renderList() {
    view = 'list';
    const mode = getMode(S.uid);
    const move = (i, d) => {
      const next = [...contacts];
      const j = i + d;
      if (j < 0 || j >= next.length) return;
      [next[i], next[j]] = [next[j], next[i]];
      persist(next);
    };

    mount(
      screen,
      backButton('KEMBALI', () => (unsub?.(), back())),
      pageHead('NOMOR WA SAYA'),
      h('div', { class: 'info-box', style: 'margin-bottom:12px' }, '🔒 Hanya akun Anda yang bisa melihat nomor-nomor ini. Anggota lain dan Pemilik toko tidak bisa.'),
      h('div', { class: 'stack' },
        contacts.length === 0 && h('div', { class: 'list-card' }, h('div', { class: 't' }, 'Belum ada nomor.')),
        contacts.map((c, i) =>
          h('div', { class: 'list-card' },
            h('div', { class: 't' }, c.label, c.primary && h('span', { class: 'badge yellow' }, '⭐ UTAMA')),
            h('div', { class: 's', style: 'font-size:22px' }, reveal.has(c.id) ? formatPhone(c.number) : maskPhone(c.number)),
            h('div', { class: 'row mt', style: 'flex-wrap:wrap' },
              h('button', { class: 'icon-btn', 'aria-label': 'Lihat nomor', onClick: () => (reveal.has(c.id) ? reveal.delete(c.id) : reveal.add(c.id), renderList()) }, '👁'),
              h('button', { class: 'icon-btn', 'aria-label': 'Naik', onClick: () => move(i, -1), disabled: i === 0 }, '▲'),
              h('button', { class: 'icon-btn', 'aria-label': 'Turun', onClick: () => move(i, 1), disabled: i === contacts.length - 1 }, '▼'),
              h('button', { class: 'icon-btn', 'aria-label': 'Jadikan utama', onClick: () => persist(contacts.map((x) => ({ ...x, primary: x.id === c.id })), '⭐ Nomor utama diganti') }, '⭐'),
              h('button', {
                class: 'icon-btn red',
                'aria-label': 'Hapus',
                onClick: async () => {
                  const ok = await confirmBig({ title: `Hapus ${c.label}?`, message: maskPhone(c.number), yes: 'YA, HAPUS', danger: true });
                  if (ok) persist(contacts.filter((x) => x.id !== c.id), 'Nomor dihapus');
                },
              }, '🗑'),
            ),
          ),
        ),
        contacts.length < MAX_CONTACTS && h('button', { class: 'btn btn-xl btn-green', onClick: renderAdd }, '+ TAMBAH NOMOR'),
        h('h2', { class: 'section' }, 'Disimpan di mana?'),
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-sm' + (mode === 'cloud' ? ' selected' : ''), onClick: () => changeMode('cloud') }, 'AKUN SAYA'),
          h('button', { class: 'btn btn-sm' + (mode === 'local' ? ' selected' : ''), onClick: () => changeMode('local') }, 'HANYA HP INI'),
        ),
        h('div', { class: 'muted' },
          mode === 'cloud'
            ? 'AKUN SAYA: tersimpan aman di cloud, ikut ke semua HP yang masuk dengan akun Anda.'
            : 'HANYA HP INI: tidak pernah dikirim ke internet. Tidak ikut ke HP lain dan hilang bila data browser dihapus.',
        ),
      ),
    );
  }

  async function changeMode(mode) {
    if (mode === getMode(S.uid)) return;
    const ok = await confirmBig({
      title: mode === 'local' ? 'Simpan hanya di HP ini?' : 'Simpan di akun?',
      message: mode === 'local' ? 'Nomor dipindah ke HP ini dan dihapus dari cloud. HP lain milik akun Anda tidak akan melihatnya.' : 'Nomor dipindah ke akun Anda (cloud) dan bisa dipakai di semua HP akun Anda.',
      yes: 'YA, PINDAHKAN',
    });
    if (!ok) return;
    try {
      await switchMode(S.uid, mode, contacts);
      listen();
      toast('✅ Tempat simpan diganti');
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  /* ---------- Tambah (bisa banyak sekaligus) ---------- */
  function renderAdd() {
    view = 'add';
    const rows = [];
    const rowsBox = h('div', { class: 'stack' });
    const err = h('div', { class: 'error-box hidden' });

    function addRow(label = '', number = '') {
      if (contacts.length + rows.length >= MAX_CONTACTS) {
        toast(`Maksimal ${MAX_CONTACTS} nomor.`, 'err');
        return;
      }
      const fl = field({ label: `NAMA ${rows.length + 1}`, value: label, placeholder: 'mis. Budi (anak)', maxlength: '40' });
      const fn = field({ label: `NOMOR WA ${rows.length + 1}`, value: number, placeholder: '0812 3456 7890', inputmode: 'tel', autocomplete: 'off' });
      const box = h('div', { class: 'list-card stack' }, fl.el, fn.el);
      rows.push({ fl, fn });
      rowsBox.appendChild(box);
    }

    function pasteMany() {
      const ta = field({ label: 'TEMPEL NOMOR (satu per baris)', multiline: true, placeholder: 'Budi 0812 3456 7890\nSari 0813 1111 2222' });
      const close = modal([
        h('div', { class: 't' }, 'Tempel banyak nomor'),
        ta.el,
        h('div', { class: 'stack mt' },
          h('button', {
            class: 'btn btn-green',
            onClick: () => {
              const { ok, bad } = parseManyContacts(ta.input.value);
              // Hapus baris kosong yang belum diisi.
              ok.forEach((c) => addRow(c.label, c.number));
              close();
              if (bad.length) toast(`${bad.length} baris tidak dikenali: ${bad.slice(0, 2).join(', ')}`, 'err', 6000);
            },
          }, 'MASUKKAN'),
          h('button', { class: 'btn btn-gray', onClick: () => close() }, 'BATAL'),
        ),
      ]);
    }

    async function saveAll(btn) {
      const fresh = rows
        .map((r) => ({ label: r.fl.input.value, number: r.fn.input.value }))
        .filter((r) => r.label.trim() || r.number.trim());
      if (fresh.length === 0) {
        err.textContent = 'Belum ada nomor yang diisi.';
        err.classList.remove('hidden');
        return;
      }
      const { contacts: checked, errors } = validateContacts([...contacts, ...fresh]);
      if (errors.length) {
        err.textContent = errors.map((e) => e.replace(/^Baris (\d+)/, (_, n) => `Nomor ${Number(n) - contacts.length}`)).join(' ');
        err.classList.remove('hidden');
        return;
      }
      const added = checked.slice(contacts.length);
      const ok = await confirmBig({
        title: 'Periksa nomor',
        message: added.map((c) => `${c.label}\n${formatPhone(c.number)}`).join('\n\n'),
        yes: '✅ BENAR, SIMPAN',
        no: 'UBAH LAGI',
      });
      if (!ok) return;
      await busy(btn, async () => {
        await persist(checked, `✅ ${added.length} nomor disimpan`);
        renderList();
        window.scrollTo(0, 0);
      });
    }

    const saveBtn = h('button', { class: 'btn btn-xl btn-green' }, '✅ SIMPAN SEMUA');
    saveBtn.addEventListener('click', () => saveAll(saveBtn));

    mount(
      screen,
      backButton('BATAL', renderList),
      pageHead('TAMBAH NOMOR WA'),
      h('div', { class: 'stack' },
        h('div', { class: 'muted' }, 'Format bebas: 0812…, +62 812…, atau 62812…'),
        rowsBox,
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-sm', onClick: () => addRow() }, '+ TAMBAH LAGI'),
          h('button', { class: 'btn btn-sm', onClick: pasteMany }, '📋 TEMPEL BANYAK'),
        ),
        err,
        saveBtn,
      ),
    );
    addRow();
  }

  listen();
  return {
    update(nextS) {
      S = nextS;
    },
    destroy() {
      unsub?.();
    },
  };
}
