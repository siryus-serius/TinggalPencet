// Identitas HP ini (acak, disimpan di HP) + label yang mudah dikenali.

const KEY = 'rekap_device_id';
const CODE_KEY = 'rekap_account_code';

export function lsGet(key, fallback = null) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : v;
  } catch {
    return fallback;
  }
}
export function lsSet(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* penyimpanan diblokir: abaikan */
  }
}
export function lsJson(key, fallback) {
  try {
    const v = JSON.parse(lsGet(key, 'null'));
    return v == null ? fallback : v;
  } catch {
    return fallback;
  }
}

export function getDeviceId() {
  let id = lsGet(KEY);
  if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    id = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    lsSet(KEY, id);
  }
  return id;
}

export function deviceLabel() {
  const ua = navigator.userAgent || '';
  let os = 'Perangkat';
  let model = '';
  const android = ua.match(/Android [\d.]+;\s*([^;)]+)/);
  if (android) {
    os = 'Android';
    model = android[1].replace(/Build\/.*/, '').trim();
    if (/^K$/i.test(model)) model = ''; // Chrome baru menyamarkan model
  } else if (/iPhone/.test(ua)) os = 'iPhone';
  else if (/iPad/.test(ua)) os = 'iPad';
  else if (/Windows/.test(ua)) os = 'Windows';
  else if (/Mac OS X/.test(ua)) os = 'Mac';
  else if (/Linux/.test(ua)) os = 'Linux';
  let browser = 'Browser';
  if (/SamsungBrowser/.test(ua)) browser = 'Samsung Internet';
  else if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Safari\//.test(ua)) browser = 'Safari';
  return [os, model, browser].filter(Boolean).join(' · ').slice(0, 60);
}

export const getSavedAccountCode = () => lsGet(CODE_KEY);
export const saveAccountCode = (code) => lsSet(CODE_KEY, code);
