import { h, mount, flash, pageHead, backButton, confirmBig } from './dom.js';
import { groupTiers } from '../lib/catalog.js';
import { todayKey, longDate } from '../lib/dates.js';
import { angka, rupiah } from '../lib/format.js';
import { itemsOfDay, qtyByMenu } from '../lib/report.js';
import { watchDay, changeQty, itemKey, getRejected, clearRejected, onRejectedChange } from '../data/sales.js';

/**
 * Tab CATAT. ctx: { S, editDate?, onExitEdit? }
 * editDate: mode koreksi tanggal lain (pita merah).
 */
export function mountCatat(container, ctx) {
  let S = ctx.S;
  const editDate = ctx.editDate || null;
  let date = editDate || currentBusinessDate();
  let dayData = {};
  let pending = false;
  let tierPrice = null; // null = layar pilih harga
  let cardRefs = new Map(); // menuId -> {box, minus}
  let unsubDay = null;
  let lastMenu = S.menu;

  const syncBar = h('div', { class: 'sync-bar sync-ok' });
  const body = h('div');
  mount(container, h('div', { class: 'screen with-nav' }, syncBar, body));

  function currentBusinessDate() {
    return todayKey();
  }

  function listenDay() {
    unsubDay?.();
    unsubDay = watchDay(S.storeId, date, (r) => {
      const before = qtyByMenu(dayData);
      dayData = r.data;
      pending = r.pending;
      renderSync();
      if (tierPrice == null) renderTiers();
      else updateCounts(before);
    });
  }

  /* ---------- Status sinkron ---------- */
  // Satu baris, tinggi tetap (lihat .sync-bar di CSS) → tombol di bawahnya tidak bergeser.
  // Saat online, "menunggu server" biasanya hanya sepersekian detik setiap ketuk;
  // status oranye baru ditampilkan kalau tertunda lebih dari WAIT_MS, supaya tidak berkedip.
  const WAIT_MS = 1500;
  let waitTimer = null;
  let showWait = false;

  function setSync(cls, text) {
    if (syncBar.className === 'sync-bar ' + cls && syncBar.textContent === text) return;
    syncBar.className = 'sync-bar ' + cls;
    syncBar.textContent = text;
  }

  function renderSync() {
    const rejected = getRejected();
    const offline = !navigator.onLine;
    if (!pending) {
      clearTimeout(waitTimer);
      waitTimer = null;
      showWait = false;
    } else if (!showWait && !waitTimer && !offline) {
      waitTimer = setTimeout(() => {
        waitTimer = null;
        showWait = true;
        renderSync();
      }, WAIT_MS);
    }

    if (rejected.length) {
      syncBar.className = 'sync-bar sync-bad';
      mount(
        syncBar,
        `🔴 ${rejected.length} catatan ditolak `,
        h('button', {
          class: 'badge',
          onClick: async () => {
            const list = rejected.map((r) => `• ${r.date}: ${r.name} (${r.delta > 0 ? '+' : ''}${r.delta})`).join('\n');
            const ok = await confirmBig({ title: 'Catatan ditolak', message: `${list}\n\nAngka di atas TIDAK tersimpan. Catat ulang bila perlu, lalu hapus peringatan ini.`, yes: 'HAPUS PERINGATAN', no: 'TUTUP' });
            if (ok) clearRejected();
          },
        }, 'LIHAT'),
      );
    } else if (offline) {
      setSync('sync-wait', pending ? '🟠 Offline · aman di HP' : '🟠 Offline');
    } else if (pending && showWait) {
      setSync('sync-wait', '🟠 Mengirim…');
    } else {
      setSync('sync-ok', '🟢 Tersimpan');
    }
  }

  /* ---------- Layar 1A: pilih harga ---------- */
  function editRibbon() {
    if (!editDate) return null;
    return h('div', { class: 'edit-ribbon' },
      `MENGUBAH DATA: ${longDate(date)}`,
      h('button', { class: 'btn btn-sm mt', style: 'color:var(--ink)', onClick: ctx.onExitEdit }, '✅ SELESAI MENGUBAH'),
    );
  }

  function renderTiers() {
    tierPrice = null;
    cardRefs = new Map();
    const tiers = groupTiers(S.menu);
    const qty = qtyByMenu(dayData);
    const total = itemsOfDay(dayData).reduce((s, it) => s + it.qty, 0);

    mount(
      body,
      editRibbon(),
      !editDate && pageHead(longDate(date), 'HARI INI'),
      tiers.length === 0
        ? h('div', { class: 'info-box' }, 'Belum ada menu aktif. Minta Pemilik mengatur menu di LAINNYA → ATUR MENU.')
        : h('div', { class: 'tier-list' },
            tiers.map((t) => {
              const sold = t.items.reduce((s, m) => s + (qty[m.id] || 0), 0);
              const card = h('button', { class: 'tier-card', type: 'button' },
                h('span', { class: 'dot' }, t.icon),
                h('span', { class: 'txt' },
                  h('span', { class: 'price' }, rupiah(t.price)),
                  h('span', { class: 'sold' }, `Terjual: ${angka(sold)} Cup`),
                ),
                h('span', { class: 'arrow' }, '›'),
              );
              card.addEventListener('click', () => {
                flash(card);
                setTimeout(() => openTier(t.price), 120);
              });
              return card;
            }),
          ),
      h('div', { class: 'total-bar' },
        h('div', { class: 'lbl' }, editDate ? 'TOTAL' : 'TOTAL', h('br'), editDate ? 'TANGGAL INI' : 'HARI INI'),
        h('div', {}, h('span', { class: 'num' }, angka(total)), ' ', h('span', { class: 'unit' }, 'CUP')),
      ),
    );
  }

  /* ---------- Layar 1B: daftar menu ---------- */
  function openTier(price) {
    tierPrice = price;
    renderMenu();
    window.scrollTo(0, 0);
  }

  function tierTitle(tier, qty) {
    const sold = tier.items.reduce((s, m) => s + (qty[m.id] || 0), 0);
    return h('div', { class: 'tier-title' }, `${tier.icon} HARGA ${rupiah(tier.price)}`, h('small', {}, `Terjual: ${angka(sold)} Cup`));
  }

  let titleEl = null;
  function renderMenu() {
    const tier = groupTiers(S.menu).find((t) => t.price === tierPrice);
    if (!tier) return renderTiers();
    const qty = qtyByMenu(dayData);
    cardRefs = new Map();
    titleEl = tierTitle(tier, qty);

    mount(
      body,
      editRibbon(),
      backButton('KEMBALI PILIH HARGA', () => {
        renderTiers();
        window.scrollTo(0, 0);
      }),
      titleEl,
      h('div', { class: 'menu-list' }, tier.items.map((m) => menuCard(m, qty[m.id] || 0))),
    );
  }

  function menuCard(m, count) {
    const box = h('div', { class: 'count-box' }, angka(count));
    const minus = h('button', { class: 'btn-minus', type: 'button', 'aria-label': `Kurangi satu ${m.name}` }, '−');
    minus.disabled = count === 0;
    const card = h('div', { class: 'menu-card', role: 'button', tabindex: '0', 'aria-label': `Tambah satu ${m.name}` },
      h('div', { class: 'name' }, m.name, h('span', { class: 'hint' }, 'Ketuk = tambah 1')),
      box,
      minus,
    );
    card.addEventListener('click', () => {
      changeQty({ storeId: S.storeId, date, item: m, delta: 1, uid: S.uid });
      flash(card);
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        card.click();
      }
    });
    minus.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = decrementTarget(m);
      if (!target) return;
      changeQty({ storeId: S.storeId, date, item: target, delta: -1, uid: S.uid });
      flash(card, 'flash-minus');
    });
    cardRefs.set(m.id, { box, minus });
    return card;
  }

  /** Kurangi dari harga sekarang dulu; kalau 0, dari harga lama menu yang sama. */
  function decrementTarget(m) {
    const items = itemsOfDay(dayData).filter((it) => it.menuId === m.id);
    const cur = items.find((it) => it.key === itemKey(m.id, m.price));
    const pick = cur || items[0];
    return pick ? { id: m.id, name: pick.name, price: pick.price } : null;
  }

  function updateCounts(before) {
    const qty = qtyByMenu(dayData);
    cardRefs.forEach((ref, id) => {
      const c = qty[id] || 0;
      ref.box.textContent = angka(c);
      ref.minus.disabled = c === 0;
      if (c !== (before[id] || 0)) {
        ref.box.classList.remove('pop');
        void ref.box.offsetWidth;
        ref.box.classList.add('pop');
      }
    });
    const tier = groupTiers(S.menu).find((t) => t.price === tierPrice);
    if (tier && titleEl) {
      const fresh = tierTitle(tier, qty);
      titleEl.replaceWith(fresh);
      titleEl = fresh;
    }
  }

  /* ---------- Layar tetap menyala ---------- */
  let wakeLock = null;
  async function requestWake() {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch {
      /* tidak didukung / ditolak: abaikan */
    }
  }

  /* ---------- Ganti hari otomatis ---------- */
  function checkNewDay() {
    if (editDate) return;
    const d = currentBusinessDate();
    if (d !== date) {
      date = d;
      dayData = {};
      listenDay();
      renderTiers();
    }
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible') {
      requestWake();
      checkNewDay();
    }
  };
  const onNet = () => renderSync();
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onNet);
  window.addEventListener('offline', onNet);
  const timer = setInterval(checkNewDay, 60000);
  const offRejected = onRejectedChange(renderSync);

  requestWake();
  listenDay();
  renderTiers();
  renderSync();

  return {
    update(nextS) {
      const menuChanged = nextS.menu !== lastMenu;
      S = nextS;
      lastMenu = S.menu;
      checkNewDay(); // sudah lewat tengah malam?
      if (!menuChanged) return;
      if (tierPrice == null) renderTiers();
      else renderMenu();
    },
    destroy() {
      clearTimeout(waitTimer);
      unsubDay?.();
      clearInterval(timer);
      offRejected();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onNet);
      window.removeEventListener('offline', onNet);
      wakeLock?.release().catch(() => {});
    },
  };
}
