import { collection, doc, onSnapshot, query, where, updateDoc } from 'firebase/firestore';
import { db } from '../firebase.js';
import { h, mount, pageHead, backButton, confirmBig, toast, busy, field } from './dom.js';
import { api } from '../api.js';
import { logout, forceLogout } from '../session.js';
import { lsGet, lsSet } from '../device.js';
import { displayAccountCode } from '../lib/codes.js';
import { readV1, migrateV1 } from '../data/sales.js';
import { mountChangePin } from './changepin.js';
import { mountContacts } from './kontak.js';
import { mountMembers } from './anggota.js';
import { mountMenuEditor } from './menuedit.js';
import { mountBackup } from './backup.js';

export const ROLE_LABEL = { owner: 'Pemilik', pencatat: 'Pencatat', pemantau: 'Pemantau' };

export function fmtTime(ts) {
  if (!ts) return '-';
  const d = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
  return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Tab LAINNYA. ctx: { S, initialSub?, onRequestsCount(n) } */
export function mountLainnya(container, ctx) {
  let S = ctx.S;
  let sub = null;
  let subHandle = null;
  let requests = [];

  const screen = h('div', { class: 'screen with-nav' });
  mount(container, screen);

  // Permintaan izin HP baru: Pemilik melihat semua, anggota melihat miliknya.
  const reqQuery =
    S.role === 'owner'
      ? collection(db, 'stores', S.storeId, 'deviceRequests')
      : query(collection(db, 'stores', S.storeId, 'deviceRequests'), where('uid', '==', S.uid));
  const unsubReq = onSnapshot(
    reqQuery,
    (snap) => {
      requests = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      ctx.onRequestsCount?.(requests.length);
      if (!sub) home();
      else if (sub === 'requests') subHandle?.update?.(S);
    },
    (err) => console.warn('requests', err.code),
  );

  const SUBS = {
    contacts: (el, c) => mountContacts(el, c),
    changePin: (el, c) => {
      const wrap = h('div');
      mount(el, wrap);
      mountChangePin(wrap, { onDone: c.back, onCancel: c.back });
    },
    devices: mountDevices,
    requests: (el, c) => mountRequests(el, c, () => requests),
    members: mountMembers,
    menu: mountMenuEditor,
    settings: mountSettings,
    backup: mountBackup,
    migrate: mountMigrate,
  };

  function open(name) {
    subHandle?.destroy?.();
    sub = name;
    const back = () => {
      subHandle?.destroy?.();
      subHandle = null;
      sub = null;
      home();
      window.scrollTo(0, 0);
    };
    subHandle = SUBS[name](screen, { S, back }) || null;
    window.scrollTo(0, 0);
  }

  function failedNotice() {
    const n = S.user?.failedLoginNotice;
    if (!n || !n.count || !n.lastAt) return null;
    const at = typeof n.lastAt.toMillis === 'function' ? n.lastAt.toMillis() : 0;
    const key = `rekap_notice_seen_${S.uid}`;
    if (Number(lsGet(key, 0)) >= at) return null;
    return h('div', { class: 'error-box', style: 'margin-bottom:12px' },
      `⚠️ Ada PIN salah untuk akun ini (terakhir ${fmtTime(n.lastAt)}). Kalau bukan Anda, beri tahu Pemilik dan ganti PIN.`,
      h('button', { class: 'btn btn-sm mt', onClick: () => (lsSet(key, String(at)), home()) }, 'MENGERTI'),
    );
  }

  function home() {
    const isOwner = S.role === 'owner';
    const isWriter = isOwner || S.role === 'pencatat';
    const v1 = isWriter ? readV1().pending.length : 0;
    const item = (label, name, cls = '') => h('button', { class: 'btn ' + cls, onClick: () => open(name) }, label);

    mount(
      screen,
      pageHead(S.user?.displayName || 'Akun', 'AKUN SAYA'),
      failedNotice(),
      h('div', { class: 'list-card', style: 'margin-bottom:14px' },
        h('div', { class: 't' }, displayAccountCode(S.user?.accountCode || '')),
        h('div', { class: 's' }, `Peran: ${ROLE_LABEL[S.role] || S.role} · Toko: ${S.store?.name || '-'}`),
      ),
      h('div', { class: 'stack' },
        requests.length > 0 && item(`🔔 IZIN HP BARU (${requests.length})`, 'requests', 'btn-yellow btn-xl'),
        item('📱 NOMOR WA SAYA', 'contacts'),
        item('🔑 GANTI PIN', 'changePin'),
        item('📲 HP YANG SEDANG MASUK', 'devices'),
        v1 > 0 && item(`📦 KIRIM CATATAN LAMA HP INI (${v1} hari)`, 'migrate', 'btn-yellow'),
        isOwner && h('h2', { class: 'section' }, 'Kelola Toko (Pemilik)'),
        isOwner && item('👥 ANGGOTA', 'members'),
        isOwner && item('🍵 ATUR MENU', 'menu'),
        isOwner && item('🏪 PENGATURAN TOKO', 'settings'),
        item(isOwner ? '💾 BACKUP & PULIHKAN' : '💾 UNDUH BACKUP', 'backup'),
        h('h2', { class: 'section' }, ''),
        h('button', {
          class: 'btn btn-gray',
          onClick: async () => {
            const ok = await confirmBig({ title: 'Keluar dari HP ini?', message: 'Untuk masuk lagi perlu PIN.', yes: 'YA, KELUAR' });
            if (ok) logout();
          },
        }, '🚪 KELUAR DARI HP INI'),
      ),
    );
  }

  if (ctx.initialSub) open(ctx.initialSub);
  else home();

  return {
    update(nextS) {
      S = nextS;
      if (!sub) home();
      else subHandle?.update?.(S);
    },
    destroy() {
      unsubReq();
      subHandle?.destroy?.();
    },
  };
}

/* ================= HP yang sedang masuk ================= */
function mountDevices(screen, { S, back }) {
  const list = h('div', { class: 'stack' }, h('div', { class: 'loading', style: 'min-height:100px' }, 'Memuat…'));
  const unsub = onSnapshot(collection(db, 'users', S.uid, 'devices'), (snap) => {
    const devs = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((d) => d.status !== 'revoked')
      .sort((a, b) => (b.lastSeenAt?.toMillis?.() || 0) - (a.lastSeenAt?.toMillis?.() || 0));
    mount(list, devs.map((d) => {
      const me = d.id === S.did;
      return h('div', { class: 'list-card' },
        h('div', { class: 't' }, d.label || 'HP', me && h('span', { class: 'badge green' }, 'HP INI'), d.status === 'pending' && h('span', { class: 'badge yellow' }, 'MENUNGGU IZIN')),
        h('div', { class: 's' }, `Terakhir aktif: ${fmtTime(d.lastSeenAt)}`),
        h('div', { class: 's' }, `Pertama masuk: ${fmtTime(d.firstSeenAt)}`),
        !me && h('button', {
          class: 'btn btn-sm btn-red mt',
          onClick: async (e) => {
            const ok = await confirmBig({ title: 'Keluarkan HP ini?', message: d.label, yes: 'YA, KELUARKAN', danger: true });
            if (ok) await busy(e.target, () => api('auth', 'revokeDevice', { deviceId: d.id }, { withUser: true }).then(() => toast('HP sudah dikeluarkan')));
          },
        }, 'KELUARKAN HP INI'),
      );
    }));
  });
  mount(
    screen,
    backButton('KEMBALI', back),
    pageHead('HP YANG SEDANG MASUK'),
    list,
    h('div', { class: 'stack mt' },
      h('div', { class: 'info-box' }, 'HP hilang atau dicuri? Tekan tombol di bawah, lalu masuk lagi dengan PIN di HP ini dan GANTI PIN.'),
      h('button', {
        class: 'btn btn-xl btn-red',
        onClick: async (e) => {
          const ok = await confirmBig({ title: 'Keluar dari SEMUA HP?', message: 'Semua HP yang memakai akun ini (termasuk HP ini) akan dikeluarkan. Masuk lagi perlu PIN.', yes: 'YA, KELUARKAN SEMUA', danger: true });
          if (!ok) return;
          await busy(e.target, async () => {
            await api('auth', 'logoutAll', {}, { withUser: true });
            await forceLogout('Semua HP sudah dikeluarkan. Silakan masuk lagi, lalu ganti PIN.');
          });
        },
      }, '🚨 KELUAR DARI SEMUA HP'),
    ),
  );
  return { destroy: unsub };
}

/* ================= Izin HP baru ================= */
function mountRequests(screen, { S, back }, getRequests) {
  function render() {
    const reqs = getRequests();
    mount(
      screen,
      backButton('KEMBALI', back),
      pageHead('IZIN HP BARU'),
      reqs.length === 0
        ? h('div', { class: 'ok-box' }, 'Tidak ada permintaan.')
        : h('div', { class: 'stack' }, reqs.map((r) =>
            h('div', { class: 'list-card' },
              h('div', { class: 't' }, r.displayName || 'Akun'),
              h('div', { class: 's' }, `HP: ${r.label || '-'}`),
              h('div', { class: 's' }, `Waktu: ${fmtTime(r.createdAt)}`),
              h('div', { class: 'info-box mt' }, 'Izinkan hanya kalau Anda yakin ini HP milik orang tersebut.'),
              h('div', { class: 'row mt' },
                h('button', { class: 'btn btn-green', onClick: (e) => busy(e.target, () => api('admin', 'approveDevice', { uid: r.uid, deviceId: r.did }, { withUser: true }).then(() => toast('✅ HP diizinkan'))) }, '✅ IZINKAN'),
                h('button', { class: 'btn btn-red', onClick: (e) => busy(e.target, () => api('admin', 'rejectDevice', { uid: r.uid, deviceId: r.did }, { withUser: true }).then(() => toast('HP ditolak'))) }, '❌ TOLAK'),
              ),
            ),
          )),
    );
  }
  render();
  return { update: render };
}

/* ================= Pengaturan toko ================= */
function mountSettings(screen, { S, back }) {
  const st = S.store?.settings || {};
  let cutoff = st.dayCutoffHour ?? 4;
  let approval = !!st.requireNewDeviceApproval;
  const fName = field({ label: 'NAMA TOKO', value: S.store?.name || '', maxlength: '40' });
  const cutoffVal = h('div', { class: 'big-num center' });
  const apprBox = h('div', { class: 'row' });

  function renderCutoff() {
    cutoffVal.textContent = `${String(cutoff).padStart(2, '0')}.00`;
  }
  function renderAppr() {
    mount(apprBox,
      h('button', { class: 'btn btn-sm' + (approval ? ' selected' : ''), onClick: () => ((approval = true), renderAppr()) }, 'WAJIB IZIN'),
      h('button', { class: 'btn btn-sm' + (!approval ? ' selected' : ''), onClick: () => ((approval = false), renderAppr()) }, 'TIDAK'),
    );
  }

  mount(
    screen,
    backButton('KEMBALI', back),
    pageHead('PENGATURAN TOKO'),
    h('div', { class: 'stack' },
      fName.el,
      h('h2', { class: 'section' }, 'Jam ganti hari dagang'),
      h('div', { class: 'muted' }, 'Jualan sebelum jam ini dihitung ke hari sebelumnya. Contoh 04.00: jualan jam 01.30 tanggal 10 masuk ke tanggal 9.'),
      h('div', { class: 'month-nav' },
        h('button', { type: 'button', onClick: () => ((cutoff = Math.max(0, cutoff - 1)), renderCutoff()) }, '−'),
        cutoffVal,
        h('button', { type: 'button', onClick: () => ((cutoff = Math.min(8, cutoff + 1)), renderCutoff()) }, '+'),
      ),
      h('h2', { class: 'section' }, 'HP baru perlu diizinkan?'),
      h('div', { class: 'muted' }, 'Kalau WAJIB IZIN: setelah PIN benar di HP yang belum dikenal, HP itu menunggu sampai Pemilik menekan IZINKAN. Disarankan bila ada anggota yang memakai PIN 4 angka.'),
      apprBox,
      h('button', {
        class: 'btn btn-xl btn-green mt',
        onClick: (e) =>
          busy(e.target, async () => {
            await updateDoc(doc(db, 'stores', S.storeId), {
              name: fName.input.value.trim() || S.store.name,
              settings: { ...st, dayCutoffHour: cutoff, requireNewDeviceApproval: approval },
            });
            toast('✅ Pengaturan disimpan');
            back();
          }),
      }, '✅ SIMPAN'),
    ),
  );
  renderCutoff();
  renderAppr();
}

/* ================= Kirim data v1 ================= */
function mountMigrate(screen, { S, back }) {
  const { pending } = readV1();
  const status = h('div', { class: 'info-box' }, `Ada catatan lama di HP ini untuk ${pending.length} hari (${pending[0]} s.d. ${pending[pending.length - 1]}).`);
  const go = h('button', { class: 'btn btn-xl btn-green' }, '📦 KIRIM KE TOKO');
  go.addEventListener('click', () =>
    busy(go, async () => {
      if (!navigator.onLine) throw new Error('Perlu internet untuk mengirim catatan lama.');
      const r = await migrateV1({
        storeId: S.storeId,
        uid: S.uid,
        onProgress: (n, total) => (status.textContent = `Mengirim… ${n} dari ${total} hari`),
      });
      mount(screen,
        backButton('KEMBALI', back),
        pageHead('SELESAI'),
        h('div', { class: 'ok-box' }, `✅ ${r.sent} hari terkirim.${r.skipped ? ` ${r.skipped} hari sudah pernah dikirim (dilewati, tidak dobel).` : ''}`),
        h('div', { class: 'info-box mt' }, 'Catatan lama tetap ada di HP ini sebagai cadangan.'),
      );
    }),
  );
  mount(
    screen,
    backButton('KEMBALI', back),
    pageHead('CATATAN LAMA'),
    h('div', { class: 'stack' },
      status,
      h('div', { class: 'muted' }, 'Catatan dari aplikasi versi lama (sebelum ada akun) akan ditambahkan ke toko. Aman diulang: tanggal yang sudah dikirim tidak akan dihitung dua kali.'),
      go,
    ),
  );
}
