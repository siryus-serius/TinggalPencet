import { h, mount, pageHead, backButton, downloadFile, toast, field } from './dom.js';
import { todayKey, longDate, monthLabel, shiftMonth, daysInMonth, pad, parseKey, canEditDate, BULAN, HARI } from '../lib/dates.js';
import { angka, rupiah } from '../lib/format.js';
import { aggregateByMenu, aggregateByDay, totals, waText, buildCsv, csvFileName } from '../lib/report.js';
import { maskPhone, normalizePhone, formatPhone } from '../lib/phone.js';
import { watchMonth } from '../data/sales.js';
import { watchContacts } from '../data/contacts.js';

/** Tab REKAP. ctx: { S, onEditDate(date), onGoContacts() } */
export function mountRekap(container, ctx) {
  let S = ctx.S;
  const today = () => todayKey();
  const t = parseKey(today());
  let y = t.getFullYear();
  let m = t.getMonth() + 1;
  let selected = today(); // tanggal 'YYYY-MM-DD' atau 'all'
  let mode = 'menu'; // 'menu' | 'day' (hanya untuk 1 bulan penuh)
  let monthDays = [];
  let unsubMonth = null;
  let view = 'main';
  let lastMenu = S.menu;

  const screen = h('div', { class: 'screen with-nav' });
  mount(container, screen);

  function listenMonth() {
    unsubMonth?.();
    monthDays = [];
    unsubMonth = watchMonth(S.storeId, y, m, (days) => {
      monthDays = days;
      if (view === 'main') render();
    });
  }

  const menuOrder = () => Object.fromEntries(S.menu.map((x) => [x.id, x.order ?? 0]));
  const selectedDays = () => (selected === 'all' ? monthDays : monthDays.filter((d) => d.date === selected));
  const periodLabel = () => (selected === 'all' ? `Bulan ${monthLabel(y, m)}` : longDate(selected));
  /** Untuk tampilan: baris atas bulan/tanggal, baris bawah tahun (konsisten dengan ◀ BULAN ▶). */
  function periodLines() {
    if (selected === 'all') return [h('div', {}, `1 Bulan · ${BULAN[m - 1]}`), h('div', { class: 'year' }, String(y))];
    const d = parseKey(selected);
    return [h('div', {}, `${HARI[d.getDay()]}, ${d.getDate()} ${BULAN[d.getMonth()]}`), h('div', { class: 'year' }, String(d.getFullYear()))];
  }

  function setMonth(delta) {
    [y, m] = shiftMonth(y, m, delta);
    selected = 'all';
    listenMonth();
    render();
  }

  /* ---------- Tampilan utama ---------- */
  function render() {
    const rows = aggregateByMenu(selectedDays(), menuOrder());
    const sum = totals(rows);
    const salesDates = new Set(aggregateByDay(monthDays).map((r) => r.date));
    const n = daysInMonth(y, m);
    const todayKey = today();
    const offset = new Date(y, m - 1, 1).getDay(); // kolom pertama = Minggu
    const prevN = daysInMonth(...shiftMonth(y, m, -1));
    const trailing = (7 - ((offset + n) % 7)) % 7;
    // Tanggal bulan sebelum/sesudah: hanya pengisi supaya minggu tetap utuh (redup, tidak bisa dipencet).
    const otherDay = (d) => h('div', { class: 'day-btn other', 'aria-hidden': 'true' }, String(d));

    const dayGrid = h('div', { class: 'day-grid' },
      ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].map((d) => h('div', { class: 'center', style: 'font-size:17px;font-weight:900' }, d)),
      Array.from({ length: offset }, (_, i) => otherDay(prevN - offset + 1 + i)),
      Array.from({ length: n }, (_, i) => {
        const key = `${y}-${pad(m)}-${pad(i + 1)}`;
        const cls = ['day-btn'];
        if (salesDates.has(key)) cls.push('has-sales');
        if (key === todayKey) cls.push('today');
        if (key === selected) cls.push('selected');
        return h('button', {
          class: cls.join(' '),
          type: 'button',
          'aria-label': longDate(key),
          onClick: () => {
            selected = key;
            render();
          },
        }, String(i + 1));
      }),
      Array.from({ length: trailing }, (_, i) => otherDay(i + 1)),
    );

    let table;
    if (selected === 'all' && mode === 'day') {
      const dayRows = aggregateByDay(monthDays);
      table = sheet(['TANGGAL', 'CUP', 'TOTAL (RP)'], dayRows.map((r) => [`${parseKey(r.date).getDate()} ${BULAN[m - 1].slice(0, 3)}`, angka(r.cup), angka(r.total)]), [false, true, true]);
    } else {
      table = sheet(['NAMA MENU', 'HARGA', 'CUP', 'TOTAL (RP)'], rows.map((r) => [r.name, angka(r.price), angka(r.cup), angka(r.total)]), [false, true, true, true]);
    }

    const canEdit = selected !== 'all' && canEditDate(S.role, selected, todayKey) && selected <= nextDay(todayKey);

    mount(
      screen,
      pageHead('📊 REKAP PENJUALAN'),
      h('div', { class: 'month-nav' },
        h('button', { type: 'button', 'aria-label': 'Bulan sebelumnya', onClick: () => setMonth(-1) }, '◀'),
        h('div', { class: 'label' }, h('div', {}, BULAN[m - 1].toUpperCase()), h('div', { class: 'year' }, String(y))),
        h('button', { type: 'button', 'aria-label': 'Bulan berikutnya', onClick: () => setMonth(1) }, '▶'),
      ),
      h('div', { class: 'row mt' },
        h('button', { class: 'btn btn-sm' + (selected === 'all' ? ' selected' : ''), onClick: () => ((selected = 'all'), render()) }, '1 BULAN PENUH'),
        h('button', {
          class: 'btn btn-sm',
          onClick: () => {
            const k = today();
            const d = parseKey(k);
            if (d.getFullYear() !== y || d.getMonth() + 1 !== m) {
              y = d.getFullYear();
              m = d.getMonth() + 1;
              listenMonth();
            }
            selected = k;
            render();
          },
        }, 'HARI INI'),
      ),
      dayGrid,
      h('div', { class: 'period' }, ...periodLines()),
      selected === 'all' &&
        h('div', { class: 'row mt' },
          h('button', { class: 'btn btn-sm' + (mode === 'menu' ? ' selected' : ''), onClick: () => ((mode = 'menu'), render()) }, 'PER MENU'),
          h('button', { class: 'btn btn-sm' + (mode === 'day' ? ' selected' : ''), onClick: () => ((mode = 'day'), render()) }, 'PER HARI'),
        ),
      table,
      h('div', { class: 'stack mt' },
        h('div', { class: 'sum-box' }, h('span', { class: 'lbl' }, 'Total Cup'), h('span', { class: 'val' }, `${angka(sum.cup)} Cup`)),
        h('div', { class: 'sum-box money' }, h('span', { class: 'lbl' }, 'Total Uang'), h('span', { class: 'val' }, rupiah(sum.total))),
      ),
      h('div', { class: 'stack mt' },
        canEdit && h('button', { class: 'btn btn-red', onClick: () => ctx.onEditDate(selected) }, '✏️ UBAH DATA TANGGAL INI'),
        h('button', { class: 'btn btn-xl btn-green', disabled: rows.length === 0, onClick: () => showKirim(rows) }, '💬 KIRIM LAPORAN KE WHATSAPP'),
        h('button', { class: 'btn btn-gray', disabled: rows.length === 0, onClick: downloadCsv }, '📄 UNDUH FILE CSV (EXCEL)'),
      ),
    );
  }

  function nextDay(k) {
    const d = parseKey(k);
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function sheet(headers, data, numCols) {
    return h('div', { class: 'sheet-wrap' },
      h('table', { class: 'sheet' },
        h('thead', {}, h('tr', {}, headers.map((x, i) => h('th', { class: numCols[i] ? 'num' : '' }, x)))),
        h('tbody', {},
          data.length === 0
            ? h('tr', {}, h('td', { colspan: String(headers.length), class: 'empty' }, 'Belum ada penjualan', h('br'), 'pada waktu ini.'))
            : data.map((row) => h('tr', {}, row.map((cell, i) => h('td', { class: (numCols[i] ? 'num' : '') + (headers[i] === 'CUP' ? ' cup' : '') }, cell)))),
        ),
      ),
    );
  }

  function downloadCsv() {
    const csv = buildCsv(selectedDays(), menuOrder());
    const name = csvFileName(S.store?.name, selected === 'all' ? { year: y, month: m } : { date: selected });
    downloadFile(name, csv, 'text/csv;charset=utf-8');
    toast('📄 File CSV sedang diunduh');
  }

  /* ---------- Kirim laporan ---------- */
  const sentByPeriod = new Map();
  let unsubContacts = null;

  function showKirim(rows) {
    view = 'kirim';
    const label = periodLabel();
    const text = waText({ storeName: S.store?.name, periodLabel: label, rows });
    const sent = sentByPeriod.get(label) || new Set();
    sentByPeriod.set(label, sent);

    const list = h('div', { class: 'stack' }, h('div', { class: 'loading', style: 'min-height:120px' }, 'Memuat nomor…'));
    unsubContacts?.();
    unsubContacts = watchContacts(S.uid, (contacts) => {
      if (contacts.length === 0) {
        mount(list,
          h('div', { class: 'info-box' }, 'Belum ada nomor WA tersimpan.'),
          h('button', { class: 'btn btn-green', onClick: () => pick('manual') }, '⌨️ KETIK NOMOR SAJA'),
          h('button', { class: 'btn', onClick: () => { close(); ctx.onGoContacts(); } }, '📱 SIMPAN NOMOR TETAP'),
        );
        return;
      }
      mount(list, contacts.map((c) => {
        const done = sent.has(c.id);
        return h('button', {
          class: 'btn btn-xl' + (done ? '' : ' btn-green'),
          style: 'justify-content:space-between;text-align:left',
          onClick: (e) => {
            openWa(`https://wa.me/${c.number}?text=${encodeURIComponent(text)}`);
            sent.add(c.id);
            e.currentTarget.className = 'btn btn-xl';
            e.currentTarget.lastChild.textContent = '✅';
          },
        },
        h('span', {}, `💬 ${c.label}`, h('span', { style: 'display:block;font-size:18px;font-weight:700' }, maskPhone(c.number))),
        h('span', { style: 'font-size:32px' }, done ? '✅' : ''));
      }));
    });

    const close = () => {
      unsubContacts?.();
      unsubContacts = null;
      view = 'main';
      render();
      window.scrollTo(0, 0);
    };

    // Nomor sekali kirim: tidak disimpan di HP maupun di cloud.
    const fOnce = field({ label: 'NOMOR WA', type: 'tel', inputmode: 'tel', autocomplete: 'off', placeholder: 'mis. 0812 3456 7890', hint: 'Tidak disimpan. Hanya untuk kiriman ini.' });
    const onceErr = h('div', { class: 'error-box hidden' });
    const onceSent = h('div', { class: 'stack' });
    const sendOnce = () => {
      const number = normalizePhone(fOnce.input.value);
      if (!number) {
        onceErr.textContent = 'Nomor tidak valid. Contoh: 0812 3456 7890 atau +62 812 3456 7890.';
        onceErr.classList.remove('hidden');
        return;
      }
      onceErr.classList.add('hidden');
      openWa(`https://wa.me/${number}?text=${encodeURIComponent(text)}`);
      onceSent.appendChild(h('div', { class: 'ok-box' }, `✅ Dibuka untuk ${formatPhone(number)}`));
      fOnce.input.value = '';
    };
    fOnce.input.addEventListener('keydown', (e) => e.key === 'Enter' && sendOnce());

    // Dua pilihan: ke nomor tersimpan milik akun ini, atau ketik nomor lain (sekali kirim).
    const savedPanel = h('div', { class: 'stack' },
      h('div', { class: 'info-box' }, 'Ketuk satu nama → tekan Kirim di WhatsApp → kembali ke sini → ketuk nama berikutnya.'),
      list,
    );
    const manualPanel = h('div', { class: 'stack' },
      fOnce.el,
      onceErr,
      h('button', { class: 'btn btn-xl btn-green', onClick: sendOnce }, '💬 KIRIM KE NOMOR INI'),
      onceSent,
    );
    const choice = h('div', { class: 'row' });
    const panel = h('div', { class: 'mt' });
    let opt = 'saya';
    const optBtn = (key, icon, title, sub) =>
      h('button', { class: 'btn' + (opt === key ? ' selected' : ''), style: 'flex-direction:column;gap:2px;min-height:96px', onClick: () => pick(key) },
        h('span', { style: 'font-size:30px' }, icon),
        title,
        h('span', { style: 'font-size:16px;font-weight:700' }, sub),
      );
    function pick(key) {
      opt = key;
      mount(choice, optBtn('saya', '📱', 'NOMOR SAYA', 'yang tersimpan'), optBtn('manual', '⌨️', 'KETIK NOMOR', 'sekali kirim'));
      mount(panel, key === 'saya' ? savedPanel : manualPanel);
      if (key === 'manual') setTimeout(() => fOnce.input.focus(), 50);
    }
    pick('saya');

    mount(
      screen,
      backButton('KEMBALI KE REKAP', close),
      pageHead('KIRIM LAPORAN', label),
      h('div', { class: 'muted', style: 'margin-bottom:8px' }, 'Kirim ke mana?'),
      choice,
      panel,
      h('button', {
        class: 'btn-link mt',
        onClick: async () => {
          if (navigator.share) {
            try {
              await navigator.share({ text });
              return;
            } catch (e) {
              if (e.name === 'AbortError') return;
            }
          }
          openWa(`https://wa.me/?text=${encodeURIComponent(text)}`);
        },
      }, 'Bagikan ke grup WhatsApp'),
    );
    window.scrollTo(0, 0);
  }

  function openWa(url) {
    // Catatan: dengan opsi 'noopener' window.open selalu mengembalikan null,
    // jadi opener diputus manual.
    const w = window.open(url, '_blank');
    if (w) w.opener = null;
    else window.location.href = url;
  }

  listenMonth();
  render();

  return {
    update(nextS) {
      const changed = nextS.menu !== lastMenu;
      S = nextS;
      lastMenu = S.menu;
      if (changed && view === 'main') render();
    },
    destroy() {
      unsubMonth?.();
      unsubContacts?.();
    },
  };
}
