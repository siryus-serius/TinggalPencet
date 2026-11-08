import { h, mount, pageHead, field, toast, confirmBig } from './dom.js';
import { pinPad, newPinFlow } from './pinpad.js';
import { api, deviceInfo } from '../api.js';
import { signInWithToken, S } from '../session.js';
import { getSavedAccountCode, saveAccountCode } from '../device.js';
import { normalizeAccountCode, isValidAccountCode, displayAccountCode } from '../lib/codes.js';

/** Layar masuk & semua turunannya (buat toko, lupa PIN, pemulihan). */
export function mountLogin(root) {
  const screen = h('div', { class: 'screen' });
  mount(root, screen);

  function show(...children) {
    mount(screen, ...children);
    window.scrollTo(0, 0);
  }

  function start() {
    const code = getSavedAccountCode();
    if (code) pinStep(code);
    else codeStep();
  }

  /* ---------- 1. Kode Akun ---------- */
  function codeStep(errorText) {
    const f = field({
      label: 'KODE AKUN',
      placeholder: 'contoh: bapak.7QK3',
      autocapitalize: 'none',
      autocomplete: 'username',
      spellcheck: 'false',
      hint: 'Ada di kartu akun dari Pemilik. Cukup diketik sekali di HP ini.',
    });
    const err = h('div', { class: 'error-box' + (errorText ? '' : ' hidden') }, errorText || '');
    const next = () => {
      const code = normalizeAccountCode(f.input.value);
      if (!isValidAccountCode(code)) {
        err.textContent = 'Kode Akun tidak sesuai. Contoh: bapak.7QK3 (ada titiknya).';
        err.classList.remove('hidden');
        return;
      }
      pinStep(code);
    };
    f.input.addEventListener('keydown', (e) => e.key === 'Enter' && next());
    show(
      pageHead('MASUK', 'REKAP PENJUALAN TEH'),
      S.message && h('div', { class: 'info-box', style: 'margin-bottom:12px' }, S.message),
      h('div', { class: 'stack' },
        f.el,
        err,
        h('button', { class: 'btn btn-xl btn-green', onClick: next }, 'LANJUT ➜'),
        h('button', { class: 'btn-link mt', onClick: forgotInfo }, 'Lupa PIN / akun terkunci?'),
        h('button', { class: 'btn-link', onClick: setupStep }, 'Buat toko baru (sekali saja)'),
      ),
    );
    setTimeout(() => f.input.focus(), 50);
  }

  /* ---------- 2. PIN ---------- */
  function pinStep(code) {
    const pad = pinPad({
      title: 'MASUKKAN PIN',
      onSubmit: async (pin) => {
        pad.setBusy(true);
        try {
          const r = await api('auth', 'login', { accountCode: code, pin, ...deviceInfo() });
          saveAccountCode(code);
          await signInWithToken(r.token);
        } catch (e) {
          pad.setBusy(false);
          pad.setError(e.message);
        }
      },
    });
    show(
      pageHead('MASUK'),
      S.message && h('div', { class: 'info-box', style: 'margin-bottom:12px' }, S.message),
      h('div', { class: 'code-box', style: 'margin-bottom:14px' },
        h('div', { class: 'lbl' }, 'AKUN'),
        h('div', { class: 'val', style: 'font-size:28px' }, displayAccountCode(code)),
      ),
      pad.el,
      h('div', { class: 'stack mt' },
        h('button', { class: 'btn btn-sm btn-gray', onClick: () => (saveAccountCode(null), codeStep()) }, 'GANTI AKUN'),
        h('button', { class: 'btn-link', onClick: forgotInfo }, 'Lupa PIN?'),
      ),
    );
  }

  /* ---------- Lupa PIN ---------- */
  function forgotInfo() {
    show(
      pageHead('LUPA PIN'),
      h('div', { class: 'stack' },
        h('div', { class: 'info-box' },
          h('b', {}, 'Untuk anggota (mis. Bapak): '),
          'minta Pemilik membuka aplikasi → LAINNYA → ANGGOTA → pilih nama → RESET PIN. ',
          'Pemilik akan memberi PIN awal baru.',
        ),
        h('div', { class: 'info-box' },
          h('b', {}, 'Untuk Pemilik: '),
          'minta Pemilik kedua mereset PIN Anda, atau pakai Kode Pemulihan yang dicatat saat toko dibuat.',
        ),
        h('button', { class: 'btn btn-xl', onClick: recoverStep }, '🔑 PAKAI KODE PEMULIHAN'),
        h('button', { class: 'btn btn-yellow', onClick: start }, '⬅️ KEMBALI'),
      ),
    );
  }

  function recoverStep() {
    const fCode = field({ label: 'KODE AKUN', autocapitalize: 'none', spellcheck: 'false', value: getSavedAccountCode() ? displayAccountCode(getSavedAccountCode()) : '' });
    const fRec = field({ label: 'KODE PEMULIHAN', placeholder: 'XXXX-XXXX-XXXX', autocapitalize: 'characters', spellcheck: 'false' });
    const err = h('div', { class: 'error-box hidden' });
    const next = () => {
      const code = normalizeAccountCode(fCode.input.value);
      if (!isValidAccountCode(code)) {
        err.textContent = 'Kode Akun tidak sesuai.';
        err.classList.remove('hidden');
        return;
      }
      if (fRec.input.value.replace(/[^A-Za-z0-9]/g, '').length !== 12) {
        err.textContent = 'Kode Pemulihan harus 12 huruf/angka.';
        err.classList.remove('hidden');
        return;
      }
      const rec = fRec.input.value;
      show(
        newPinFlow({
          heading: 'PIN BARU',
          onCancel: start,
          onDone: async (pin) => {
            show(h('div', { class: 'loading' }, 'Memeriksa…'));
            try {
              const r = await api('auth', 'recover', { accountCode: code, recoveryCode: rec, newPin: pin, ...deviceInfo() });
              saveAccountCode(code);
              showCodes({
                title: 'PIN SUDAH DIGANTI',
                note: 'Semua HP lain sudah dikeluarkan. Kode Pemulihan LAMA tidak berlaku lagi. Catat yang BARU di bawah ini.',
                accountCode: r.accountCode,
                recoveryCode: r.recoveryCode,
                token: r.token,
              });
            } catch (e) {
              recoverStep();
              toast(e.message, 'err', 6000);
            }
          },
        }),
      );
    };
    show(
      pageHead('KODE PEMULIHAN'),
      h('div', { class: 'stack' }, fCode.el, fRec.el, err,
        h('button', { class: 'btn btn-xl btn-green', onClick: next }, 'LANJUT ➜'),
        h('button', { class: 'btn btn-yellow', onClick: start }, '⬅️ KEMBALI'),
      ),
    );
  }

  /* ---------- Buat toko (sekali) ---------- */
  function setupStep() {
    const fSetup = field({ label: 'KODE PENYIAPAN', autocapitalize: 'none', spellcheck: 'false', hint: 'Kode rahasia SETUP_CODE dari pengaturan server.' });
    const fStore = field({ label: 'NAMA TOKO', value: 'Teh Bapak' });
    const fNick = field({ label: 'NAMA PANGGILAN ANDA', placeholder: 'mis. Budi', hint: 'Dipakai untuk membuat Kode Akun Anda.' });
    const err = h('div', { class: 'error-box hidden' });
    const next = () => {
      if (!fSetup.input.value.trim() || !fNick.input.value.trim()) {
        err.textContent = 'Kode Penyiapan dan nama panggilan wajib diisi.';
        err.classList.remove('hidden');
        return;
      }
      const payload = { setupCode: fSetup.input.value.trim(), storeName: fStore.input.value.trim(), nickname: fNick.input.value.trim() };
      show(
        newPinFlow({
          heading: 'PIN PEMILIK',
          onCancel: setupStep,
          onDone: async (pin) => {
            show(h('div', { class: 'loading' }, 'Membuat toko…'));
            try {
              const r = await api('auth', 'setup', { ...payload, pin, ...deviceInfo() });
              saveAccountCode(normalizeAccountCode(r.accountCode));
              showCodes({
                title: 'TOKO SUDAH DIBUAT',
                note: 'Catat kedua kode ini di kertas dan simpan baik-baik. Kode Pemulihan HANYA tampil sekali ini.',
                accountCode: r.accountCode,
                recoveryCode: r.recoveryCode,
                token: r.token,
              });
            } catch (e) {
              setupStep();
              toast(e.message, 'err', 6000);
            }
          },
        }),
      );
    };
    show(
      pageHead('BUAT TOKO BARU'),
      h('div', { class: 'stack' },
        h('div', { class: 'info-box' }, 'Hanya untuk Pemilik, sekali saja. Anggota lain (mis. Bapak) dibuatkan akun oleh Pemilik dari dalam aplikasi.'),
        fSetup.el, fStore.el, fNick.el, err,
        h('button', { class: 'btn btn-xl btn-green', onClick: next }, 'LANJUT ➜'),
        h('button', { class: 'btn btn-yellow', onClick: start }, '⬅️ KEMBALI'),
      ),
    );
  }

  function showCodes({ title, note, accountCode, recoveryCode, token }) {
    const go = h('button', { class: 'btn btn-xl btn-green', disabled: true }, 'SAYA SUDAH MENCATAT ➜');
    const check = h('input', { type: 'checkbox', style: 'width:32px;height:32px' });
    check.addEventListener('change', () => (go.disabled = !check.checked));
    go.addEventListener('click', async () => {
      const ok = await confirmBig({ title: 'Sudah dicatat?', message: `Kode Pemulihan:\n${recoveryCode}\n\nTidak bisa ditampilkan lagi.`, yes: 'SUDAH, LANJUT' });
      if (ok) await signInWithToken(token);
    });
    show(
      pageHead(title),
      h('div', { class: 'stack' },
        h('div', { class: 'code-box' }, h('div', { class: 'lbl' }, 'KODE AKUN'), h('div', { class: 'val' }, accountCode)),
        h('div', { class: 'code-box' }, h('div', { class: 'lbl' }, 'KODE PEMULIHAN (rahasia)'), h('div', { class: 'val' }, recoveryCode)),
        h('div', { class: 'info-box' }, note),
        h('label', { class: 'row lead', style: 'gap:12px' }, check, h('span', {}, 'Saya sudah mencatat kedua kode')),
        go,
      ),
    );
  }

  start();
}
