import { h, mount, pageHead, toast } from './dom.js';
import { pinPad, newPinFlow } from './pinpad.js';
import { api } from '../api.js';
import { logout } from '../session.js';

/**
 * Ganti PIN.
 * forced: setelah login dengan PIN awal/sementara dari Pemilik (wajib).
 */
export function mountChangePin(container, { forced = false, onDone, onCancel } = {}) {
  function oldStep(errorText) {
    const pad = pinPad({
      title: forced ? 'PIN AWAL DARI PEMILIK' : 'PIN LAMA',
      subtitle: forced ? 'Ketik sekali lagi PIN awal yang diberikan Pemilik' : 'Ketik PIN yang sekarang',
      onSubmit: (oldPin) => newStep(oldPin),
    });
    mount(
      container,
      pageHead('GANTI PIN', forced ? 'WAJIB SEBELUM MULAI' : null),
      forced && h('div', { class: 'info-box', style: 'margin-bottom:12px' }, 'Untuk keamanan, buat PIN Anda sendiri.'),
      pad.el,
      h('div', { class: 'stack mt' },
        forced
          ? h('button', { class: 'btn btn-gray', onClick: logout }, 'KELUAR')
          : h('button', { class: 'btn btn-yellow', onClick: onCancel }, '⬅️ BATAL'),
      ),
    );
    if (errorText) pad.setError(errorText);
  }

  function newStep(oldPin) {
    mount(
      container,
      newPinFlow({
        heading: 'PIN BARU',
        onCancel: () => oldStep(),
        onDone: async (newPin) => {
          mount(container, h('div', { class: 'loading' }, 'Menyimpan…'));
          try {
            await api('auth', 'changePin', { oldPin, newPin }, { withUser: true });
            toast('✅ PIN sudah diganti. HP lain sudah dikeluarkan.');
            onDone?.();
          } catch (e) {
            oldStep(e.message);
          }
        },
      }),
    );
  }

  oldStep();
}
