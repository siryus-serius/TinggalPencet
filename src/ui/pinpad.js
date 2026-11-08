import { h } from './dom.js';
import { pinProblem } from '../lib/pinpolicy.js';

/**
 * Papan angka raksasa.
 * - length: 4 atau 6 → otomatis lanjut saat penuh.
 * - length null (login) → boleh 4 atau 6; otomatis lanjut di 6, tombol ✓ untuk 4.
 * Mengembalikan { el, reset(), setError(msg), setBusy(bool) }.
 */
export function pinPad({ title, subtitle, length = null, onSubmit }) {
  let digits = '';
  let busyFlag = false;
  const max = length || 6;

  const dots = h('div', { class: 'pin-dots', 'aria-hidden': 'true' });
  const msg = h('div', { class: 'pin-msg', role: 'alert' });
  const okKey = h('button', { class: 'pin-key ok', type: 'button', 'aria-label': 'Selesai', onClick: () => submit() }, '✓');

  function renderDots() {
    dots.replaceChildren(...Array.from({ length: max }, (_, i) => h('div', { class: 'pin-dot' + (i < digits.length ? ' on' : '') })));
    const canSubmit = length ? digits.length === length : digits.length === 4 || digits.length === 6;
    okKey.disabled = busyFlag || !canSubmit;
  }

  function press(d) {
    if (busyFlag || digits.length >= max) return;
    digits += d;
    msg.textContent = '';
    renderDots();
    if (digits.length === max) setTimeout(submit, 120);
  }
  function del() {
    if (busyFlag) return;
    digits = digits.slice(0, -1);
    renderDots();
  }
  function submit() {
    if (busyFlag) return;
    const ok = length ? digits.length === length : digits.length === 4 || digits.length === 6;
    if (!ok) return;
    onSubmit(digits);
  }

  const key = (d) => h('button', { class: 'pin-key', type: 'button', onClick: () => press(d) }, d);
  const grid = h(
    'div',
    { class: 'pin-grid' },
    ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(key),
    h('button', { class: 'pin-key del', type: 'button', 'aria-label': 'Hapus', onClick: del }, '⌫'),
    key('0'),
    okKey,
  );

  const el = h(
    'div',
    { class: 'pin-wrap' },
    title && h('div', { class: 'pin-title' }, title),
    subtitle && h('div', { class: 'pin-sub' }, subtitle),
    dots,
    grid,
    msg,
  );

  // Keyboard fisik (laptop) juga bisa dipakai.
  const onKey = (e) => {
    if (!el.isConnected) {
      window.removeEventListener('keydown', onKey);
      return;
    }
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') del();
    else if (e.key === 'Enter') submit();
  };
  window.addEventListener('keydown', onKey);

  renderDots();
  return {
    el,
    reset() {
      digits = '';
      renderDots();
    },
    setError(text) {
      digits = '';
      msg.textContent = text || '';
      renderDots();
    },
    setBusy(v) {
      busyFlag = v;
      msg.textContent = v ? 'Memeriksa…' : msg.textContent === 'Memeriksa…' ? '' : msg.textContent;
      grid.querySelectorAll('button').forEach((b) => (b.disabled = v));
      renderDots();
    },
  };
}

/**
 * Alur membuat PIN baru: pilih 4/6 angka → masukkan → ulangi.
 * onDone(pin) dipanggil setelah dua isian sama dan PIN lolos aturan.
 */
export function newPinFlow({ heading, onDone, onCancel }) {
  const box = h('div', { class: 'stack' });

  function chooseLength() {
    box.replaceChildren(
      h('div', { class: 'pin-title' }, heading || 'BUAT PIN BARU'),
      h('div', { class: 'pin-sub' }, 'Pilih panjang PIN'),
      h('button', { class: 'btn btn-xl btn-green mt', onClick: () => enter(6) }, '6 ANGKA (disarankan)'),
      h('button', { class: 'btn btn-xl', onClick: () => enter(4) }, '4 ANGKA'),
      onCancel && h('button', { class: 'btn btn-gray', onClick: onCancel }, 'BATAL'),
    );
  }

  function enter(len) {
    const pad = pinPad({
      title: heading || 'BUAT PIN BARU',
      subtitle: `Ketik ${len} angka. Hindari tanggal lahir & angka berurutan.`,
      length: len,
      onSubmit: (pin) => {
        const p = pinProblem(pin);
        if (p) return pad.setError(p);
        confirm(len, pin);
      },
    });
    box.replaceChildren(pad.el, h('button', { class: 'btn btn-gray mt', onClick: chooseLength }, 'ULANGI DARI AWAL'));
  }

  function confirm(len, first) {
    const pad = pinPad({
      title: 'ULANGI PIN',
      subtitle: 'Ketik sekali lagi PIN yang sama',
      length: len,
      onSubmit: (pin) => {
        if (pin !== first) {
          enter(len);
          setTimeout(() => {
            const msg = box.querySelector('.pin-msg');
            if (msg) msg.textContent = 'PIN tidak sama. Ulangi.';
          });
          return;
        }
        onDone(pin);
      },
    });
    box.replaceChildren(pad.el, h('button', { class: 'btn btn-gray mt', onClick: () => enter(len) }, 'ULANGI'));
  }

  chooseLength();
  return box;
}
