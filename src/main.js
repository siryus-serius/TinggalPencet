import './style.css';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { configured, db } from './firebase.js';
import { S, subscribe, startSession, logout } from './session.js';
import { h, mount, pageHead } from './ui/dom.js';
import { mountLogin } from './ui/login.js';
import { mountChangePin } from './ui/changepin.js';
import { mountCatat } from './ui/catat.js';
import { mountRekap } from './ui/rekap.js';
import { mountLainnya } from './ui/lainnya.js';

const root = document.getElementById('app');
let shownPhase = null;
let shell = null;

function render(state) {
  if (state.phase === shownPhase) {
    if (state.phase === 'app') shell?.update(state);
    return;
  }
  shell?.destroy();
  shell = null;
  shownPhase = state.phase;
  window.scrollTo(0, 0);

  switch (state.phase) {
    case 'login':
      mountLogin(root);
      break;
    case 'pending':
      mount(
        root,
        h('div', { class: 'screen' },
          pageHead('MENUNGGU IZIN'),
          h('div', { class: 'stack' },
            h('div', { class: 'info-box' }, 'PIN sudah benar. HP ini baru pertama kali dipakai, jadi perlu diizinkan dulu.'),
            h('div', { class: 'lead' }, 'Minta Pemilik membuka aplikasi → LAINNYA → IZIN HP BARU → IZINKAN.'),
            h('div', { class: 'muted' }, 'Layar ini akan berganti sendiri setelah diizinkan.'),
            h('button', { class: 'btn btn-gray mt', onClick: logout }, 'BATAL'),
          ),
        ),
      );
      break;
    case 'changePin': {
      const wrap = h('div', { class: 'screen' });
      mount(root, wrap);
      mountChangePin(wrap, { forced: true });
      break;
    }
    case 'app':
      shell = createShell(state);
      break;
    default:
      mount(root, h('div', { class: 'loading' }, 'Memuat…'));
  }
}

/** Kerangka aplikasi: isi tab + navigasi bawah. */
function createShell(state) {
  let st = state;
  let role = st.role;
  let current = null;
  let handle = null;
  let reqCount = 0;

  const main = h('div');
  const nav = h('nav', { class: 'bottom-nav' });
  mount(root, main, nav);

  const tabs = () =>
    role === 'pemantau'
      ? [['rekap', '📊', 'REKAP'], ['lainnya', '⚙️', 'LAINNYA']]
      : [['catat', '📝', 'CATAT'], ['rekap', '📊', 'REKAP'], ['lainnya', '⚙️', 'LAINNYA']];

  function renderNav() {
    mount(nav, tabs().map(([key, ic, label]) =>
      h('button', { type: 'button', class: current === key ? 'active' : '', onClick: () => show(key) },
        h('span', { class: 'ic' }, ic),
        label,
        key === 'lainnya' && reqCount > 0 && h('span', { class: 'dotcount' }, String(reqCount)),
      ),
    ));
  }

  function show(tab, opts = {}) {
    handle?.destroy?.();
    current = tab;
    if (tab === 'catat') {
      handle = mountCatat(main, { S: st, editDate: opts.editDate, onExitEdit: () => show('rekap') });
    } else if (tab === 'rekap') {
      handle = mountRekap(main, {
        S: st,
        onEditDate: (date) => show('catat', { editDate: date }),
        onGoContacts: () => show('lainnya', { sub: 'contacts' }),
      });
    } else {
      handle = mountLainnya(main, { S: st, initialSub: opts.sub });
    }
    renderNav();
    window.scrollTo(0, 0);
  }

  // Lencana jumlah permintaan izin HP baru di tombol LAINNYA.
  const reqQuery =
    role === 'owner'
      ? collection(db, 'stores', st.storeId, 'deviceRequests')
      : query(collection(db, 'stores', st.storeId, 'deviceRequests'), where('uid', '==', st.uid));
  const unsubReq = onSnapshot(reqQuery, (snap) => {
    reqCount = snap.size;
    renderNav();
  }, () => {});

  show(tabs()[0][0]);

  return {
    update(next) {
      st = next;
      if (next.role !== role) {
        // Peran berubah (mis. dijadikan Pemantau): susun ulang tab.
        role = next.role;
        show(tabs()[0][0]);
        return;
      }
      handle?.update?.(next);
    },
    destroy() {
      unsubReq();
      handle?.destroy?.();
    },
  };
}

if (!configured) {
  mount(
    root,
    h('div', { class: 'screen' },
      pageHead('BELUM DIATUR'),
      h('div', { class: 'info-box' },
        'Konfigurasi Firebase belum diisi. Salin .env.example menjadi .env.local, isi nilai VITE_FIREBASE_*, lalu jalankan ulang. Lihat README.md.',
      ),
    ),
  );
} else {
  subscribe(render);
  startSession();
}
