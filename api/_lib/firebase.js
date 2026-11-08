import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAppCheck } from 'firebase-admin/app-check';

let cached;

export function firebase() {
  if (cached) return cached;
  let app = getApps()[0];
  if (!app) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) {
      const e = new Error('FIREBASE_SERVICE_ACCOUNT belum diisi.');
      e.config = true;
      throw e;
    }
    let sa;
    try {
      sa = JSON.parse(raw);
    } catch {
      const e = new Error('FIREBASE_SERVICE_ACCOUNT bukan JSON yang valid (harus satu baris).');
      e.config = true;
      throw e;
    }
    app = initializeApp({ credential: cert(sa) });
  }
  cached = { app, auth: getAuth(app), db: getFirestore(app), appCheck: getAppCheck(app) };
  return cached;
}

export { FieldValue, Timestamp };
