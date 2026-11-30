import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase.js';
import { h, mount, pageHead, backButton, confirmBig, toast, busy, field, usernameField } from './dom.js';
import { api } from '../api.js';
import { displayAccountCode, normalizeAccountCode, usernameProblem } from '../lib/codes.js';
import { ROLE_LABEL } from './lainnya.js';

const ROLE_HELP = {
  pencatat: 'Mencatat penjualan, koreksi 3 hari terakhir, lihat rekap, kirim WA.',
  pemantau: 'Hanya melihat rekap dan mengirim laporan.',
  owner: 'Semua hak, termasuk mengatur anggota & menu. Maksimal 2 Pemilik.',
};

/** Kelola anggota (Pemilik). */
export function mountMembers(screen, { S, back }) {
  let members = [];
  let view = { name: 'list' };

  const unsub = onSnapshot(collection(db, 'stores', S.storeId, 'members'), (snap) => {
    members = snap.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
    if (view.name === 'list') renderList();
    else if (view.name === 'detail') renderDetail(view.uid);
  });

  function renderList() {
    view = { name: 'list' };
    mount(
      screen,
      backButton('KEMBALI', () => (unsub(), back())),
      pageHead('ANGGOTA'),
      h('div', { class: 'stack' },
        members.map((m) =>
          h('button', { class: 'btn', style: 'justify-content:space-between;text-align:left', onClick: () => renderDetail(m.uid) },
            h('span', {},
              m.displayName,
              m.uid === S.uid ? ' (Anda)' : '',
              h('span', { style: 'display:block;font-size:18px;font-weight:700' }, `${ROLE_LABEL[m.role]} · ${displayAccountCode(m.accountCode)}`),
            ),
            m.locked ? h('span', { class: 'badge red' }, '🔒 TERKUNCI') : h('span', {}, '›'),
          ),
        ),
        h('button', { class: 'btn btn-xl btn-green mt', onClick: renderAdd }, '+ TAMBAH ANGGOTA'),
      ),
    );
  }

  function roleButtons(current, onPick) {
    return h('div', { class: 'stack' },
      ['pencatat', 'pemantau', 'owner'].map((r) =>
        h('button', { class: 'btn btn-sm' + (current === r ? ' selected' : ''), style: 'flex-direction:column;gap:2px', onClick: () => onPick(r) },
          ROLE_LABEL[r].toUpperCase(),
          h('span', { style: 'font-size:17px;font-weight:700' }, ROLE_HELP[r]),
        ),
      ),
    );
  }

  /* ---------- Tambah ---------- */
  function renderAdd() {
    view = { name: 'add' };
    let role = 'pencatat';
    const f = field({ label: 'NAMA PANGGILAN', placeholder: 'mis. Fulan / Fulanah', maxlength: '30' });
    const fUser = usernameField(f);
    const roles = h('div');
    const draw = () => mount(roles, roleButtons(role, (r) => ((role = r), draw())));
    draw();
    const go = h('button', { class: 'btn btn-xl btn-green' }, 'BUAT AKUN');
    go.addEventListener('click', () =>
      busy(go, async () => {
        if (!f.input.value.trim()) throw new Error('Nama panggilan belum diisi.');
        const username = normalizeAccountCode(fUser.input.value);
        const p = usernameProblem(username);
        if (p) throw new Error(p);
        const r = await api('admin', 'createMember', { nickname: f.input.value.trim(), username, role }, { withUser: true });
        showPin({ title: 'AKUN DIBUAT', name: f.input.value.trim(), accountCode: r.accountCode, tempPin: r.tempPin, expiresAt: r.expiresAt });
      }),
    );
    mount(screen, backButton('BATAL', renderList), pageHead('TAMBAH ANGGOTA'), h('div', { class: 'stack' }, f.el, fUser.el, h('h2', { class: 'section' }, 'Peran'), roles, go));
  }

  function showPin({ title, name, accountCode, tempPin, expiresAt }) {
    view = { name: 'pin' };
    const until = new Date(expiresAt).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    mount(
      screen,
      pageHead(title, name),
      h('div', { class: 'stack' },
        h('div', { class: 'code-box' }, h('div', { class: 'lbl' }, 'USERNAME'), h('div', { class: 'val' }, accountCode)),
        h('div', { class: 'code-box' }, h('div', { class: 'lbl' }, `PIN AWAL (berlaku s.d. ${until})`), h('div', { class: 'val', style: 'font-size:44px;letter-spacing:8px' }, tempPin)),
        h('div', { class: 'info-box' },
          'Di HP anggota: buka aplikasi → ketik username → ketik PIN awal → buat PIN sendiri. ',
          'PIN awal ini tidak bisa ditampilkan lagi. Jangan kirim PIN lewat grup WA.',
        ),
        h('button', { class: 'btn btn-xl btn-green', onClick: renderList }, 'SELESAI'),
      ),
    );
  }

  /* ---------- Ganti username ---------- */
  function renderRename(m) {
    view = { name: 'rename', uid: m.uid };
    const fUser = usernameField(null, displayAccountCode(m.accountCode));
    const go = h('button', { class: 'btn btn-xl btn-green' }, 'SIMPAN');
    go.addEventListener('click', () =>
      busy(go, async () => {
        const username = normalizeAccountCode(fUser.input.value);
        const p = usernameProblem(username);
        if (p) throw new Error(p);
        if (username === m.accountCode) return renderDetail(m.uid);
        await api('admin', 'renameMember', { uid: m.uid, username }, { withUser: true });
        toast(`✅ Username sekarang: ${username}`);
        renderDetail(m.uid);
      }),
    );
    mount(
      screen,
      backButton('BATAL', () => renderDetail(m.uid)),
      pageHead('GANTI USERNAME', m.displayName),
      h('div', { class: 'stack' },
        fUser.el,
        h('div', { class: 'info-box' }, 'PIN tidak berubah. HP yang sudah masuk tetap masuk. Saat masuk di HP baru, pakai username yang baru.'),
        go,
      ),
    );
  }

  /* ---------- Detail ---------- */
  function renderDetail(uid) {
    const m = members.find((x) => x.uid === uid);
    if (!m) return renderList();
    view = { name: 'detail', uid };
    const isMe = uid === S.uid;
    const call = (action, extra = {}) => api('admin', action, { uid, ...extra }, { withUser: true });

    mount(
      screen,
      backButton('KEMBALI KE ANGGOTA', renderList),
      pageHead(m.displayName, displayAccountCode(m.accountCode)),
      h('div', { class: 'stack' },
        m.locked && h('div', { class: 'error-box' }, '🔒 Akun ini terkunci karena terlalu banyak PIN salah.'),
        m.locked && h('button', { class: 'btn btn-yellow', onClick: (e) => busy(e.target, () => call('unlock').then(() => toast('🔓 Kunci dibuka'))) }, '🔓 BUKA KUNCI'),
        h('button', {
          class: 'btn',
          onClick: async (e) => {
            const ok = await confirmBig({ title: `Reset PIN ${m.displayName}?`, message: 'PIN lama tidak berlaku lagi. Anda akan diberi PIN awal baru (24 jam) untuk diberikan ke orangnya.', yes: 'YA, RESET' });
            if (ok) await busy(e.target, async () => {
              const r = await call('resetPin');
              showPin({ title: 'PIN DIRESET', name: m.displayName, accountCode: r.accountCode, tempPin: r.tempPin, expiresAt: r.expiresAt });
            });
          },
        }, '🔑 RESET PIN'),
        h('button', { class: 'btn', onClick: () => renderRename(m) }, '✏️ GANTI USERNAME'),
        h('button', {
          class: 'btn',
          onClick: async (e) => {
            const ok = await confirmBig({ title: 'Keluarkan semua HP?', message: `Semua HP yang memakai akun ${m.displayName} harus masuk lagi dengan PIN. Pakai ini kalau HP hilang/dicuri.`, yes: 'YA, KELUARKAN', danger: true });
            if (ok) await busy(e.target, () => call('revokeMemberDevices').then(() => toast('HP sudah dikeluarkan')));
          },
        }, '📵 KELUARKAN SEMUA HP-NYA'),
        h('h2', { class: 'section' }, 'Peran'),
        roleButtons(m.role, async (r) => {
          if (r === m.role) return;
          const ok = await confirmBig({ title: `Jadikan ${ROLE_LABEL[r]}?`, message: ROLE_HELP[r], yes: 'YA, UBAH' });
          if (!ok) return;
          try {
            await call('setRole', { role: r });
            toast('✅ Peran diubah');
          } catch (err) {
            toast(err.message, 'err', 5000);
          }
        }),
        !isMe && h('h2', { class: 'section' }, ''),
        !isMe && h('button', {
          class: 'btn btn-red',
          onClick: async (e) => {
            const ok = await confirmBig({ title: `Hapus ${m.displayName}?`, message: 'Akun, HP, dan nomor WA pribadinya ikut dihapus. Data penjualan TIDAK terhapus.', yes: 'YA, HAPUS', danger: true });
            if (ok) await busy(e.target, async () => {
              await call('removeMember');
              toast('Anggota dihapus');
              renderList();
            });
          },
        }, '🗑 HAPUS ANGGOTA'),
      ),
    );
  }

  renderList();
  return { destroy: unsub };
}
