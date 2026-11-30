// Halaman /admin — kelola semua toko & akun. Tidak memuat Firebase:
// semua lewat /api/superadmin dengan sesi admin (berlaku 8 jam, hilang saat tab ditutup).
import '../style.css';
import { h, mount, pageHead, backButton, field, toast, busy, confirmBig, usernameField } from '../ui/dom.js';
import { normalizeAccountCode, usernameProblem } from '../lib/codes.js';
import { passwordProblem } from '../lib/pinpolicy.js';

const root = document.getElementById('app');
const screen = h('div', { class: 'screen admin' });
mount(root, screen);

const ROLE_LABEL = { owner: 'Pemilik', pencatat: 'Pencatat', pemantau: 'Pemantau' };
const ROLE_HELP = {
  owner: 'Semua hak di tokonya (anggota, menu, koreksi tanggal mana pun). Maks. 2.',
  pencatat: 'Mencatat penjualan, koreksi 3 hari terakhir, lihat rekap.',
  pemantau: 'Hanya melihat rekap dan mengirim laporan.',
};

/* ---------------- Sesi ---------------- */
const KEY = 'rekap_admin_session';
function getSession() {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    return s && s.expiresAt > Date.now() ? s : null;
  } catch {
    return null;
  }
}
function setSession(s) {
  try {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* mode privat */
  }
}

async function call(action, body = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const s = getSession();
  if (s) headers.Authorization = 'Admin ' + s.token;
  let res;
  try {
    res = await fetch('/api/superadmin', { method: 'POST', headers, body: JSON.stringify({ action, ...body }) });
  } catch {
    throw new Error('Tidak ada internet.');
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* bukan JSON */
  }
  if (res.status === 401 && s && !['login', 'changePassword'].includes(action)) {
    setSession(null);
    loginScreen(data.error || 'Sesi habis. Silakan masuk lagi.');
    throw new Error(data.error || 'Sesi habis.');
  }
  if (!res.ok) throw new Error(data.error || `Terjadi kesalahan (${res.status}).`);
  return data;
}

function show(...children) {
  mount(screen, ...children);
  window.scrollTo(0, 0);
}

const fmt = (ms) =>
  ms ? new Date(ms).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';

function passwordInput(label, hint) {
  return field({ label, type: 'password', autocomplete: 'new-password', hint });
}

function errorBox() {
  const el = h('div', { class: 'error-box hidden' });
  return {
    el,
    set(msg) {
      el.textContent = msg || '';
      el.classList.toggle('hidden', !msg);
    },
  };
}

/* ================= Masuk ================= */

function loginScreen(message) {
  const fUser = field({ label: 'USERNAME ADMIN', autocapitalize: 'none', autocomplete: 'username', spellcheck: 'false' });
  const fPass = field({ label: 'PASSWORD', type: 'password', autocomplete: 'current-password' });
  const err = errorBox();
  const go = h('button', { class: 'btn btn-xl btn-green' }, 'MASUK');
  const submit = () =>
    busy(go, async () => {
      err.set('');
      try {
        const s = await call('login', { username: fUser.input.value, password: fPass.input.value });
        setSession(s);
        dashboard();
      } catch (e) {
        err.set(e.message);
        fPass.input.value = '';
      }
    });
  go.addEventListener('click', submit);
  fPass.input.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
  show(
    pageHead('MASUK ADMIN', 'REKAP TEH'),
    message && h('div', { class: 'info-box', style: 'margin-bottom:12px' }, message),
    h('div', { class: 'stack' },
      fUser.el, fPass.el, err.el, go,
      h('button', { class: 'btn-link', onClick: () => setupScreen('recover') }, 'Lupa password admin?'),
      h('a', { class: 'btn-link center', href: '/', style: 'display:block' }, 'Ke aplikasi toko'),
    ),
  );
  setTimeout(() => fUser.input.focus(), 50);
}

/** mode 'bootstrap' (admin pertama) atau 'recover' (lupa password). Keduanya perlu SETUP_CODE. */
function setupScreen(mode) {
  const first = mode === 'bootstrap';
  const fCode = field({ label: 'KODE PENYIAPAN (SETUP_CODE)', type: 'password', autocomplete: 'off', hint: 'Nilai SETUP_CODE di Environment Variables (Vercel) / .env.local.' });
  const fUser = first ? usernameField(null) : field({ label: 'USERNAME ADMIN', autocapitalize: 'none', spellcheck: 'false' });
  const fPass = passwordInput('PASSWORD BARU', 'Minimal 10 karakter. Disarankan kalimat pendek, mis. "teh manis pagi 2026".');
  const fPass2 = passwordInput('ULANGI PASSWORD');
  const err = errorBox();
  const go = h('button', { class: 'btn btn-xl btn-green' }, first ? 'BUAT ADMIN' : 'GANTI PASSWORD');
  go.addEventListener('click', () =>
    busy(go, async () => {
      const username = normalizeAccountCode(fUser.input.value);
      const problem =
        (!fCode.input.value.trim() && 'Kode Penyiapan belum diisi.') ||
        usernameProblem(username) ||
        passwordProblem(fPass.input.value, username) ||
        (fPass.input.value !== fPass2.input.value && 'Kedua password tidak sama.');
      if (problem) return err.set(problem);
      err.set('');
      try {
        const s = await call(mode, { setupCode: fCode.input.value, username, password: fPass.input.value });
        setSession(s);
        toast(first ? '✅ Admin dibuat' : '✅ Password diganti');
        dashboard();
      } catch (e) {
        err.set(e.message);
      }
    }),
  );
  show(
    !first && backButton('KEMBALI', () => loginScreen()),
    pageHead(first ? 'BUAT ADMIN PERTAMA' : 'LUPA PASSWORD ADMIN', 'REKAP TEH'),
    h('div', { class: 'stack' },
      h('div', { class: 'info-box' },
        first
          ? 'Belum ada admin. Buat akun admin untuk mengelola semua toko dan akun.'
          : 'Masukkan Kode Penyiapan untuk membuat password baru. Semua sesi admin lama akan dikeluarkan.',
      ),
      fCode.el, fUser.el, fPass.el, fPass2.el, err.el, go,
    ),
  );
}

/* ================= Beranda admin ================= */

let data = null; // hasil overview
let tab = 'toko';
let search = '';

async function load() {
  data = await call('overview');
  return data;
}

async function dashboard() {
  show(h('div', { class: 'loading' }, 'Memuat…'));
  try {
    await load();
  } catch (e) {
    if (getSession()) show(pageHead('ADMIN'), h('div', { class: 'error-box' }, e.message), h('button', { class: 'btn mt', onClick: dashboard }, 'COBA LAGI'));
    return;
  }
  renderDashboard();
}

function allAccounts() {
  return data.stores.flatMap((s) => s.members.map((m) => ({ ...m, storeId: s.id, storeName: s.name })));
}

function statusBadges(m) {
  return [
    m.locked && h('span', { class: 'badge red' }, m.locked === 'owner' ? '🔒 TERKUNCI' : '🔒 KUNCI SEMENTARA'),
    m.mustChangePin && h('span', { class: 'badge yellow' }, 'PIN AWAL'),
  ];
}

function accountRow(m, { showStore }) {
  return h('button', { class: 'list-card admin-row', onClick: () => accountDetail(m.storeId, m.uid) },
    h('div', { class: 'admin-row-main' },
      h('div', { class: 't' }, m.displayName || '-', h('span', { class: 'admin-user' }, ` @${m.username || '?'}`)),
      h('div', { class: 's' }, [ROLE_LABEL[m.role] || m.role, showStore && m.storeName, `${m.activeDevices} HP`, `masuk: ${fmt(m.lastLoginAt)}`].filter(Boolean).join(' · ')),
    ),
    h('div', { class: 'admin-badges' }, statusBadges(m), h('span', {}, '›')),
  );
}

function renderDashboard() {
  const accounts = allAccounts();
  const locked = accounts.filter((a) => a.locked).length;
  const fSearch = field({ label: 'CARI AKUN', value: search, placeholder: 'nama, username, atau toko', autocomplete: 'off' });
  const listBox = h('div', { class: 'stack' });

  const drawList = () => {
    if (tab === 'riwayat') {
      mountHistory(listBox);
      return;
    }
    if (tab === 'toko') {
      mount(listBox,
        data.stores.length === 0 && h('div', { class: 'info-box' }, 'Belum ada toko.'),
        data.stores.map((s) => {
          const owners = s.members.filter((m) => m.role === 'owner').map((m) => m.displayName).join(', ') || '— tanpa Pemilik —';
          const lockedN = s.members.filter((m) => m.locked).length;
          return h('button', { class: 'list-card admin-row', onClick: () => storeDetail(s.id) },
            h('div', { class: 'admin-row-main' },
              h('div', { class: 't' }, '🏪 ' + s.name),
              h('div', { class: 's' }, `${s.members.length} akun · Pemilik: ${owners} · dibuat ${fmt(s.createdAt)}`),
            ),
            h('div', { class: 'admin-badges' }, lockedN > 0 && h('span', { class: 'badge red' }, `🔒 ${lockedN}`), h('span', {}, '›')),
          );
        }),
        h('button', { class: 'btn btn-xl btn-green mt', onClick: createStoreScreen }, '+ TOKO BARU'),
      );
    } else {
      const q = search.trim().toLowerCase();
      const rows = accounts
        .filter((a) => !q || [a.displayName, a.username, a.storeName].some((x) => String(x || '').toLowerCase().includes(q)))
        .sort((a, b) => (b.locked ? 1 : 0) - (a.locked ? 1 : 0) || (a.displayName || '').localeCompare(b.displayName || ''));
      mount(listBox,
        fSearch.el,
        rows.length === 0 && h('div', { class: 'info-box' }, 'Tidak ada akun yang cocok.'),
        rows.map((m) => accountRow(m, { showStore: true })),
      );
    }
  };
  fSearch.input.addEventListener('input', () => {
    search = fSearch.input.value;
    const pos = fSearch.input.selectionStart;
    drawList();
    fSearch.input.focus();
    fSearch.input.setSelectionRange(pos, pos);
  });

  const tabBtn = (key, label) =>
    h('button', { class: 'btn btn-sm' + (tab === key ? ' selected' : ''), onClick: () => ((tab = key), renderDashboard()) }, label);

  show(
    pageHead('ADMIN', `@${data.me}`),
    h('div', { class: 'admin-stats' },
      h('div', { class: 'list-card' }, h('div', { class: 't' }, String(data.stores.length)), h('div', { class: 's' }, 'toko')),
      h('div', { class: 'list-card' }, h('div', { class: 't' }, String(accounts.length)), h('div', { class: 's' }, 'akun')),
      h('div', { class: 'list-card' + (locked ? ' admin-alert' : '') }, h('div', { class: 't' }, String(locked)), h('div', { class: 's' }, 'terkunci')),
    ),
    h('div', { class: 'row', style: 'margin:14px 0' }, tabBtn('toko', '🏪 TOKO'), tabBtn('akun', '👤 AKUN'), tabBtn('riwayat', '📜 RIWAYAT')),
    listBox,
    h('h2', { class: 'section' }, 'Akun admin'),
    h('div', { class: 'row admin-wrap' },
      h('button', { class: 'btn btn-sm', onClick: changePasswordScreen }, '🔑 GANTI PASSWORD'),
      h('button', { class: 'btn btn-sm btn-gray', onClick: () => (setSession(null), loginScreen('Anda sudah keluar.')) }, 'KELUAR'),
    ),
    h('button', {
      class: 'btn-link',
      onClick: async (e) => {
        const ok = await confirmBig({ title: 'Keluar dari semua perangkat?', message: 'Semua sesi admin (termasuk yang ini) harus masuk lagi dengan password.', yes: 'YA, KELUAR SEMUA', danger: true });
        if (ok) await busy(e.target, async () => {
          await call('logoutAll');
          setSession(null);
          loginScreen('Semua sesi admin sudah dikeluarkan.');
        });
      },
    }, 'Keluar dari semua perangkat admin'),
  );
  drawList();
}

/* ================= Riwayat (audit) ================= */

const ACTION_LABEL = {
  'admin.dibuat': 'Admin dibuat',
  'admin.masuk': 'Admin masuk',
  'admin.ganti_password': 'Admin ganti password',
  'admin.pulihkan_password': 'Password admin dipulihkan',
  'admin.keluar_semua': 'Admin keluar dari semua perangkat',
  'kode_penyiapan.salah': 'Kode Penyiapan salah',
  'toko.dibuat': 'Toko dibuat',
  'toko.diubah': 'Toko diubah',
  'toko.dihapus': 'Toko dihapus',
  'akun.dibuat': 'Akun dibuat',
  'akun.reset_pin': 'PIN direset',
  'akun.buka_kunci': 'Kunci dibuka',
  'akun.ganti_username': 'Username diganti',
  'akun.ubah_peran': 'Peran diubah',
  'akun.keluarkan_hp': 'Semua HP dikeluarkan',
  'akun.dihapus': 'Akun dihapus',
  'akun.terkunci': 'Akun terkunci (PIN salah)',
  'akun.terkunci_sementara': 'Akun terkunci 15 menit (PIN salah)',
  'akun.pulihkan_pin': 'PIN dipulihkan (Kode Pemulihan)',
  'hp.diizinkan': 'HP baru diizinkan',
  'hp.ditolak': 'HP baru ditolak',
};
const ACTOR_LABEL = { admin: 'Admin', owner: 'Pemilik', user: 'Akun', anon: 'Tidak dikenal' };

function mountHistory(box) {
  let entries = [];
  let done = false;
  const list = h('div', { class: 'stack' });
  const more = h('button', { class: 'btn btn-sm' }, 'MUAT LEBIH LAMA');
  const draw = () => {
    mount(list,
      entries.length === 0 && h('div', { class: 'info-box' }, 'Belum ada catatan.'),
      entries.map((e) => {
        const who = e.actor ? `${ACTOR_LABEL[e.actor.type] || e.actor.type}${e.actor.name ? ' ' + e.actor.name : ''}` : '-';
        const target = e.target ? [e.target.name, e.target.username && '@' + e.target.username].filter(Boolean).join(' ') : '';
        return h('div', { class: 'list-card' + (e.ok === false ? ' admin-alert' : '') },
          h('div', { class: 't', style: 'font-size:20px' }, (e.ok === false ? '⚠️ ' : '') + (ACTION_LABEL[e.action] || e.action)),
          h('div', { class: 's' }, [fmt(e.atMs), who, e.ip && 'jaringan #' + e.ip.slice(0, 6)].filter(Boolean).join(' · ')),
          (target || e.store?.name) && h('div', { class: 's' }, [target, e.store?.name && '🏪 ' + e.store.name].filter(Boolean).join(' · ')),
          e.detail && h('div', { class: 's', style: 'font-weight:600' }, e.detail),
        );
      }),
    );
    more.classList.toggle('hidden', done || entries.length === 0);
  };
  const loadMore = () =>
    busy(more, async () => {
      const before = entries.length ? entries[entries.length - 1].atMs : undefined;
      const r = await call('auditLog', { limit: 50, before });
      entries = entries.concat(r.entries);
      done = r.entries.length < 50;
      draw();
    });
  more.addEventListener('click', loadMore);
  mount(box,
    h('div', { class: 'muted' }, 'Siapa melakukan apa dan kapan. "Jaringan #…" adalah sidik alamat internet (bukan alamat aslinya), untuk melihat apakah dari tempat yang sama.'),
    list, more);
  list.appendChild(h('div', { class: 'loading', style: 'min-height:80px' }, 'Memuat…'));
  loadMore();
}

/* ================= Toko ================= */

function findStore(id) {
  return data.stores.find((s) => s.id === id);
}

function storeDetail(storeId) {
  const s = findStore(storeId);
  if (!s) return renderDashboard();
  const fName = field({ label: 'NAMA TOKO', value: s.name, maxlength: '40' });
  const cutoff = h('select', {},
    Array.from({ length: 9 }, (_, i) => {
      const o = h('option', { value: String(i) }, `${String(i).padStart(2, '0')}.00`);
      if ((s.settings.dayCutoffHour ?? 4) === i) o.selected = true;
      return o;
    }),
  );
  const approval = h('select', {},
    h('option', { value: 'no' }, 'Tidak — HP baru langsung bisa dipakai'),
    h('option', { value: 'yes' }, 'Wajib izin Pemilik'),
  );
  approval.value = s.settings.requireNewDeviceApproval ? 'yes' : 'no';
  const save = h('button', { class: 'btn btn-green' }, '✅ SIMPAN TOKO');
  save.addEventListener('click', () =>
    busy(save, async () => {
      await call('updateStore', {
        storeId,
        name: fName.input.value.trim(),
        dayCutoffHour: Number(cutoff.value),
        requireNewDeviceApproval: approval.value === 'yes',
      });
      await load();
      toast('✅ Toko disimpan');
      storeDetail(storeId);
    }),
  );

  show(
    backButton('SEMUA TOKO', () => ((tab = 'toko'), renderDashboard())),
    pageHead(s.name, 'TOKO'),
    h('h2', { class: 'section' }, `Anggota (${s.members.length})`),
    h('div', { class: 'stack' },
      s.members.length === 0 && h('div', { class: 'error-box' }, 'Toko ini belum punya anggota. Tambahkan Pemilik.'),
      s.members.map((m) => accountRow({ ...m, storeId, storeName: s.name }, { showStore: false })),
      h('button', { class: 'btn btn-green', onClick: () => addMemberScreen(storeId) }, '+ TAMBAH AKUN'),
    ),
    h('h2', { class: 'section' }, 'Pengaturan'),
    h('div', { class: 'stack' },
      fName.el,
      h('div', { class: 'field' }, h('label', {}, 'JAM GANTI HARI DAGANG'), cutoff,
        h('div', { class: 'hint' }, 'Jualan sebelum jam ini dihitung ke hari sebelumnya.')),
      h('div', { class: 'field' }, h('label', {}, 'HP BARU PERLU DIIZINKAN?'), approval),
      save,
    ),
    h('h2', { class: 'section' }, 'Bahaya'),
    h('button', { class: 'btn btn-red', onClick: () => deleteStoreScreen(storeId) }, '🗑 HAPUS TOKO'),
  );
}

function createStoreScreen() {
  const fName = field({ label: 'NAMA TOKO', placeholder: 'mis. Teh Bapak Cabang 2', maxlength: '40' });
  const fNick = field({ label: 'NAMA PANGGILAN PEMILIK', placeholder: 'mis. Budi', maxlength: '30' });
  const fUser = usernameField(fNick);
  const err = errorBox();
  const go = h('button', { class: 'btn btn-xl btn-green' }, 'BUAT TOKO');
  go.addEventListener('click', () =>
    busy(go, async () => {
      const username = normalizeAccountCode(fUser.input.value);
      const problem =
        (!fName.input.value.trim() && 'Nama toko belum diisi.') ||
        (!fNick.input.value.trim() && 'Nama panggilan Pemilik belum diisi.') ||
        usernameProblem(username);
      if (problem) return err.set(problem);
      err.set('');
      try {
        const r = await call('createStore', { name: fName.input.value.trim(), ownerNickname: fNick.input.value.trim(), ownerUsername: username });
        await load();
        showPin({ title: 'TOKO DIBUAT', name: `${fNick.input.value.trim()} — Pemilik ${fName.input.value.trim()}`, ...r, back: () => storeDetail(r.storeId) });
      } catch (e) {
        err.set(e.message);
      }
    }),
  );
  show(
    backButton('BATAL', renderDashboard),
    pageHead('TOKO BARU'),
    h('div', { class: 'stack' },
      fName.el,
      h('h2', { class: 'section' }, 'Pemilik toko'),
      fNick.el, fUser.el, err.el, go,
      h('div', { class: 'muted' }, 'Menu awal (20 menu) ikut dibuat. Pemilik bisa mengubahnya dari aplikasi.'),
    ),
  );
}

function deleteStoreScreen(storeId) {
  const s = findStore(storeId);
  const fConfirm = field({ label: `KETIK NAMA TOKO: ${s.name}`, autocomplete: 'off' });
  const go = h('button', { class: 'btn btn-xl btn-red' }, '🗑 HAPUS SELAMANYA');
  go.addEventListener('click', () =>
    busy(go, async () => {
      if (fConfirm.input.value.trim() !== s.name) throw new Error('Nama toko yang diketik tidak sama.');
      await call('deleteStore', { storeId, confirmName: fConfirm.input.value.trim() });
      await load();
      toast('Toko dihapus');
      tab = 'toko';
      renderDashboard();
    }),
  );
  show(
    backButton('BATAL', () => storeDetail(storeId)),
    pageHead('HAPUS TOKO', s.name),
    h('div', { class: 'stack' },
      h('div', { class: 'error-box' },
        `Yang ikut terhapus: ${s.members.length} akun beserta HP dan nomor WA-nya, menu, dan SEMUA DATA PENJUALAN toko ini. Tidak bisa dibatalkan.`),
      h('div', { class: 'info-box' }, 'Sarankan Pemilik mengunduh BACKUP dari aplikasi terlebih dahulu.'),
      fConfirm.el, go,
    ),
  );
}

/* ================= Akun ================= */

function findMember(storeId, uid) {
  const s = findStore(storeId);
  const m = s && s.members.find((x) => x.uid === uid);
  return m ? { s, m } : null;
}

function addMemberScreen(storeId) {
  const s = findStore(storeId);
  let role = s.members.some((m) => m.role === 'owner') ? 'pencatat' : 'owner';
  const fNick = field({ label: 'NAMA PANGGILAN', placeholder: 'mis. Fulan / Fulanah', maxlength: '30' });
  const fUser = usernameField(fNick);
  const roles = h('div', { class: 'stack' });
  const drawRoles = () =>
    mount(roles, ['pencatat', 'pemantau', 'owner'].map((r) =>
      h('button', { class: 'btn btn-sm' + (role === r ? ' selected' : ''), style: 'flex-direction:column;gap:2px', onClick: () => ((role = r), drawRoles()) },
        ROLE_LABEL[r].toUpperCase(), h('span', { style: 'font-size:17px;font-weight:700' }, ROLE_HELP[r])),
    ));
  drawRoles();
  const err = errorBox();
  const go = h('button', { class: 'btn btn-xl btn-green' }, 'BUAT AKUN');
  go.addEventListener('click', () =>
    busy(go, async () => {
      const username = normalizeAccountCode(fUser.input.value);
      const problem = (!fNick.input.value.trim() && 'Nama panggilan belum diisi.') || usernameProblem(username);
      if (problem) return err.set(problem);
      err.set('');
      try {
        const r = await call('addMember', { storeId, nickname: fNick.input.value.trim(), username, role });
        await load();
        showPin({ title: 'AKUN DIBUAT', name: `${fNick.input.value.trim()} — ${s.name}`, ...r, back: () => storeDetail(storeId) });
      } catch (e) {
        err.set(e.message);
      }
    }),
  );
  show(
    backButton('BATAL', () => storeDetail(storeId)),
    pageHead('TAMBAH AKUN', s.name),
    h('div', { class: 'stack' }, fNick.el, fUser.el, h('h2', { class: 'section' }, 'Peran'), roles, err.el, go),
  );
}

function showPin({ title, name, accountCode, tempPin, expiresAt, back }) {
  const until = fmt(expiresAt);
  show(
    pageHead(title, name),
    h('div', { class: 'stack' },
      h('div', { class: 'code-box' }, h('div', { class: 'lbl' }, 'USERNAME'), h('div', { class: 'val' }, accountCode)),
      h('div', { class: 'code-box' }, h('div', { class: 'lbl' }, `PIN AWAL (berlaku s.d. ${until})`), h('div', { class: 'val', style: 'font-size:44px;letter-spacing:8px' }, tempPin)),
      h('div', { class: 'info-box' },
        'Di HP orangnya: buka aplikasi → ketik username → ketik PIN awal → buat PIN sendiri. ',
        'PIN awal ini tidak bisa ditampilkan lagi. Jangan kirim lewat grup WA.'),
      h('button', { class: 'btn btn-xl btn-green', onClick: back }, 'SELESAI'),
    ),
  );
}

function accountDetail(storeId, uid) {
  const found = findMember(storeId, uid);
  if (!found) return renderDashboard();
  const { s, m } = found;
  const act = (action, extra = {}) => call(action, { storeId, uid, ...extra });
  const refresh = async (msg) => {
    await load();
    if (msg) toast(msg);
    accountDetail(storeId, uid);
  };

  const fUser = usernameField(null, m.username || '');
  const rename = h('button', { class: 'btn btn-sm' }, '✏️ SIMPAN USERNAME');
  rename.addEventListener('click', () =>
    busy(rename, async () => {
      const username = normalizeAccountCode(fUser.input.value);
      const p = usernameProblem(username);
      if (p) throw new Error(p);
      if (username === m.username) return;
      await act('rename', { username });
      await refresh(`✅ Username sekarang: ${username}`);
    }),
  );

  show(
    backButton(s.name.toUpperCase(), () => storeDetail(storeId)),
    pageHead(m.displayName || '-', `@${m.username} · ${s.name}`),
    h('div', { class: 'list-card', style: 'margin-bottom:12px' },
      h('div', { class: 's' }, `Peran: ${ROLE_LABEL[m.role] || m.role}`),
      h('div', { class: 's' }, `HP aktif: ${m.activeDevices}`),
      h('div', { class: 's' }, `Terakhir masuk: ${fmt(m.lastLoginAt)}`),
      h('div', { class: 's' }, `PIN: ${m.pinLength ? m.pinLength + ' angka' : '-'}${m.mustChangePin ? ' (masih PIN awal)' : ''}`),
      m.failedCount > 0 && h('div', { class: 's' }, `PIN salah berturut-turut: ${m.failedCount}`),
      h('div', { class: 'admin-badges', style: 'margin-top:6px' }, statusBadges(m)),
    ),
    h('div', { class: 'stack' },
      m.locked && h('button', { class: 'btn btn-yellow', onClick: (e) => busy(e.target, () => act('unlock').then(() => refresh('🔓 Kunci dibuka'))) }, '🔓 BUKA KUNCI'),
      h('button', {
        class: 'btn',
        onClick: async (e) => {
          const ok = await confirmBig({ title: `Reset PIN ${m.displayName}?`, message: 'PIN lama tidak berlaku lagi. Anda akan diberi PIN awal baru (24 jam) untuk diberikan ke orangnya. Kunci ikut dibuka.', yes: 'YA, RESET' });
          if (ok) await busy(e.target, async () => {
            const r = await act('resetPin');
            await load();
            showPin({ title: 'PIN DIRESET', name: `${m.displayName} — ${s.name}`, ...r, back: () => accountDetail(storeId, uid) });
          });
        },
      }, '🔑 RESET PIN'),
      h('button', {
        class: 'btn',
        onClick: async (e) => {
          const ok = await confirmBig({ title: 'Keluarkan semua HP?', message: `Semua HP yang memakai akun ${m.displayName} harus masuk lagi dengan PIN.`, yes: 'YA, KELUARKAN', danger: true });
          if (ok) await busy(e.target, () => act('revokeDevices').then(() => refresh('📵 HP dikeluarkan')));
        },
      }, '📵 KELUARKAN SEMUA HP'),

      h('h2', { class: 'section' }, 'Username'),
      fUser.el,
      h('div', { class: 'muted' }, 'PIN tidak berubah. HP yang sudah masuk tetap masuk.'),
      rename,

      h('h2', { class: 'section' }, 'Peran'),
      ['pencatat', 'pemantau', 'owner'].map((r) =>
        h('button', {
          class: 'btn btn-sm' + (m.role === r ? ' selected' : ''),
          style: 'flex-direction:column;gap:2px',
          onClick: async (e) => {
            const btn = e.currentTarget;
            if (r === m.role) return;
            const ok = await confirmBig({ title: `Jadikan ${ROLE_LABEL[r]}?`, message: ROLE_HELP[r], yes: 'YA, UBAH' });
            if (ok) await busy(btn, () => act('setRole', { role: r }).then(() => refresh('✅ Peran diubah')));
          },
        }, ROLE_LABEL[r].toUpperCase(), h('span', { style: 'font-size:17px;font-weight:700' }, ROLE_HELP[r])),
      ),

      h('h2', { class: 'section' }, 'Bahaya'),
      h('button', {
        class: 'btn btn-red',
        onClick: async (e) => {
          const ok = await confirmBig({ title: `Hapus akun ${m.displayName}?`, message: 'Akun, HP, dan nomor WA pribadinya ikut dihapus. Data penjualan toko TIDAK terhapus.', yes: 'YA, HAPUS', danger: true });
          if (ok) await busy(e.target, async () => {
            await act('removeMember');
            await load();
            toast('Akun dihapus');
            storeDetail(storeId);
          });
        },
      }, '🗑 HAPUS AKUN'),
    ),
  );
}

/* ================= Password admin ================= */

function changePasswordScreen() {
  const fOld = field({ label: 'PASSWORD SEKARANG', type: 'password', autocomplete: 'current-password' });
  const fNew = passwordInput('PASSWORD BARU', 'Minimal 10 karakter.');
  const fNew2 = passwordInput('ULANGI PASSWORD BARU');
  const err = errorBox();
  const go = h('button', { class: 'btn btn-xl btn-green' }, 'GANTI PASSWORD');
  go.addEventListener('click', () =>
    busy(go, async () => {
      const problem = passwordProblem(fNew.input.value, data.me) || (fNew.input.value !== fNew2.input.value && 'Kedua password baru tidak sama.');
      if (problem) return err.set(problem);
      err.set('');
      try {
        const s = await call('changePassword', { oldPassword: fOld.input.value, newPassword: fNew.input.value });
        setSession(s);
        toast('✅ Password diganti. Sesi admin lain sudah dikeluarkan.');
        renderDashboard();
      } catch (e) {
        err.set(e.message);
      }
    }),
  );
  show(backButton('BATAL', renderDashboard), pageHead('GANTI PASSWORD', `@${data.me}`), h('div', { class: 'stack' }, fOld.el, fNew.el, fNew2.el, err.el, go));
}

/* ================= Mulai ================= */

(async function start() {
  try {
    const { hasAdmin } = await call('status');
    if (!hasAdmin) return setupScreen('bootstrap');
    if (getSession()) return dashboard();
    loginScreen();
  } catch (e) {
    show(pageHead('ADMIN'), h('div', { class: 'error-box' }, e.message), h('button', { class: 'btn mt', onClick: () => location.reload() }, 'MUAT ULANG'));
  }
})();
