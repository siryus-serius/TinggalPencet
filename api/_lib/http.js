import { firebase } from './firebase.js';

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/** Bungkus handler (gaya Express; di Netlify lewat netlify/adapter.js): hanya POST JSON, error seragam, tanpa cache. */
export function route(actions) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Metode tidak diizinkan.' });
      return;
    }
    try {
      let body = req.body;
      if (typeof body === 'string') body = JSON.parse(body || '{}');
      body = body && typeof body === 'object' ? body : {};
      const fn = actions[body.action];
      if (!fn) throw new HttpError(400, 'Permintaan tidak dikenal.');
      const out = await fn(body, req);
      res.status(200).json(out || { ok: true });
    } catch (e) {
      if (e instanceof HttpError) {
        res.status(e.status).json({ error: e.message, ...e.extra });
      } else if (e && e.config) {
        console.error('[config]', e.message);
        res.status(500).json({ error: 'Server belum dikonfigurasi. Hubungi pengelola aplikasi.' });
      } else {
        console.error(e && e.stack ? e.stack : e);
        res.status(500).json({ error: 'Terjadi kesalahan di server. Coba lagi.' });
      }
    }
  };
}

export async function requireAppCheck(req) {
  if (process.env.APP_CHECK_REQUIRED !== 'true') return;
  const token = req.headers['x-firebase-appcheck'];
  if (!token) throw new HttpError(401, 'Aplikasi tidak dikenali. Muat ulang halaman.');
  try {
    await firebase().appCheck.verifyToken(String(token));
  } catch {
    throw new HttpError(401, 'Aplikasi tidak dikenali. Muat ulang halaman.');
  }
}

export function clientIp(req) {
  // Di Vercel header ini diisi Vercel sendiri; di Netlify diisi netlify/adapter.js.
  // Keduanya menimpa kiriman klien, jadi tidak bisa dipalsukan.
  const real = req.headers['x-real-ip'];
  if (real) return String(real);
  const xf = req.headers['x-forwarded-for'];
  if (xf) return String(xf).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

/**
 * Wajib login + HP aktif. Mengembalikan {uid, did, user}.
 */
export async function requireUser(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer (.+)$/);
  if (!m) throw new HttpError(401, 'Silakan masuk dulu.');
  const { auth, db } = firebase();
  let tok;
  try {
    tok = await auth.verifyIdToken(m[1]);
  } catch {
    throw new HttpError(401, 'Sesi habis. Silakan masuk lagi.');
  }
  const did = tok.did;
  if (typeof did !== 'string') throw new HttpError(401, 'Sesi tidak valid. Silakan masuk lagi.');
  const [dev, user] = await Promise.all([db.doc(`users/${tok.uid}/devices/${did}`).get(), db.doc(`users/${tok.uid}`).get()]);
  if (!dev.exists || dev.data().status !== 'active') throw new HttpError(401, 'HP ini sudah dikeluarkan. Silakan masuk lagi.');
  if (!user.exists) throw new HttpError(401, 'Akun tidak ditemukan.');
  return { uid: tok.uid, did, user: user.data() };
}

export function str(v, max = 100) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export function requireDeviceId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) throw new HttpError(400, 'ID perangkat tidak valid.');
  return id;
}
