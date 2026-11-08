import { auth, appCheckToken } from './firebase.js';
import { getDeviceId, deviceLabel } from './device.js';

/**
 * Panggil fungsi server.
 * @param {'auth'|'admin'} path
 * @param {string} action
 */
export async function api(path, action, body = {}, { withUser = false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const ac = await appCheckToken();
  if (ac) headers['X-Firebase-AppCheck'] = ac;
  if (withUser) {
    if (!auth.currentUser) throw new Error('Silakan masuk dulu.');
    headers.Authorization = 'Bearer ' + (await auth.currentUser.getIdToken());
  }
  if (!navigator.onLine) throw new Error('Tidak ada internet. Coba lagi saat ada sinyal.');
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action, ...body }),
    });
  } catch {
    throw new Error('Tidak ada internet. Coba lagi saat ada sinyal.');
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* bukan JSON */
  }
  if (!res.ok) {
    const e = new Error(data.error || `Terjadi kesalahan (${res.status}).`);
    Object.assign(e, data, { status: res.status });
    throw e;
  }
  return data;
}

export const deviceInfo = () => ({ deviceId: getDeviceId(), deviceLabel: deviceLabel() });
