// Uji firestore.rules dengan Firebase Emulator.
// Jalankan: npm run test:rules   (perlu firebase-tools + Java)
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, increment, collection, getDocs, query, where } from 'firebase/firestore';

let env;
const SID = 'store1';
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-rekap-teh',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
after(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const users = [
      ['owner1', 'owner', 'dO', 'active'],
      ['bapak', 'pencatat', 'dB', 'active'],
      ['lihat', 'pemantau', 'dL', 'active'],
    ];
    for (const [uid, role, did, status] of users) {
      await setDoc(doc(db, 'users', uid), { storeId: SID, displayName: uid, accountCode: uid + '.abcd' });
      await setDoc(doc(db, 'users', uid, 'devices', did), { status, label: 'HP' });
      await setDoc(doc(db, 'stores', SID, 'members', uid), { role, displayName: uid });
    }
    await setDoc(doc(db, 'users', 'bapak', 'devices', 'dStolen'), { status: 'revoked' });
    await setDoc(doc(db, 'users', 'bapak', 'devices', 'dNew'), { status: 'pending' });
    await setDoc(doc(db, 'users', 'owner1', 'private', 'settings'), { waContacts: [{ label: 'A', number: '6281234567890' }] });
    await setDoc(doc(db, 'stores', SID), { name: 'Teh', settings: { requireNewDeviceApproval: false } });
    await setDoc(doc(db, 'authAccounts', 'bapak.abcd'), { uid: 'bapak', pinHash: 'x' });
    await setDoc(doc(db, 'stranger', 'x'), { a: 1 });
  });
});

const as = (uid, did) => env.authenticatedContext(uid, { did }).firestore();
const sale = (qty = 1) => ({ items: { 'M5-01_5000': { menuId: 'M5-01', name: 'Es Teh', price: 5000, qty: increment(qty) } } });

test('data PIN tidak bisa dibaca siapa pun dari aplikasi', async () => {
  await assertFails(getDoc(doc(as('owner1', 'dO'), 'authAccounts', 'bapak.abcd')));
  await assertFails(getDoc(doc(as('bapak', 'dB'), 'authAccounts', 'bapak.abcd')));
});

test('nomor WA: hanya pemiliknya', async () => {
  await assertSucceeds(getDoc(doc(as('owner1', 'dO'), 'users', 'owner1', 'private', 'settings')));
  await assertFails(getDoc(doc(as('bapak', 'dB'), 'users', 'owner1', 'private', 'settings')));
  await assertSucceeds(setDoc(doc(as('bapak', 'dB'), 'users', 'bapak', 'private', 'settings'), { waContacts: [] }));
  await assertFails(setDoc(doc(as('bapak', 'dB'), 'users', 'bapak', 'private', 'settings'), { waContacts: [], hack: true }));
  const eleven = Array.from({ length: 11 }, () => ({ label: 'x', number: '62' }));
  await assertFails(setDoc(doc(as('bapak', 'dB'), 'users', 'bapak', 'private', 'settings'), { waContacts: eleven }));
});

test('HP dikeluarkan / menunggu izin / tanpa did ditolak', async () => {
  await assertFails(getDoc(doc(as('bapak', 'dStolen'), 'stores', SID)));
  await assertFails(getDoc(doc(as('bapak', 'dNew'), 'stores', SID)));
  await assertFails(getDoc(doc(env.authenticatedContext('bapak').firestore(), 'stores', SID)));
  // tapi boleh membaca status HP-nya sendiri
  await assertSucceeds(getDoc(doc(as('bapak', 'dNew'), 'users', 'bapak', 'devices', 'dNew')));
  await assertSucceeds(getDoc(doc(as('bapak', 'dB'), 'stores', SID)));
});

test('HP tidak bisa mengaktifkan dirinya sendiri', async () => {
  await assertFails(updateDoc(doc(as('bapak', 'dNew'), 'users', 'bapak', 'devices', 'dNew'), { status: 'active' }));
  await assertFails(updateDoc(doc(as('bapak', 'dB'), 'users', 'bapak', 'devices', 'dB'), { status: 'revoked2' }));
  await assertSucceeds(updateDoc(doc(as('bapak', 'dB'), 'users', 'bapak', 'devices', 'dB'), { label: 'HP Bapak' }));
});

test('anggota tidak bisa mengubah peran / menambah diri', async () => {
  await assertFails(updateDoc(doc(as('bapak', 'dB'), 'stores', SID, 'members', 'bapak'), { role: 'owner' }));
  await assertFails(setDoc(doc(as('owner1', 'dO'), 'stores', SID, 'members', 'x'), { role: 'owner' }));
});

test('pencatat: hari ini & 3 hari lalu boleh, 10 hari lalu ditolak; pemantau ditolak', async () => {
  await assertSucceeds(setDoc(doc(as('bapak', 'dB'), 'stores', SID, 'days', today()), sale(), { merge: true }));
  await assertSucceeds(setDoc(doc(as('bapak', 'dB'), 'stores', SID, 'days', daysAgo(3)), sale(), { merge: true }));
  await assertFails(setDoc(doc(as('bapak', 'dB'), 'stores', SID, 'days', daysAgo(10)), sale(), { merge: true }));
  await assertFails(setDoc(doc(as('lihat', 'dL'), 'stores', SID, 'days', today()), sale(), { merge: true }));
  await assertSucceeds(getDoc(doc(as('lihat', 'dL'), 'stores', SID, 'days', today())));
});

test('pemilik boleh koreksi tanggal mana pun & atur menu', async () => {
  await assertSucceeds(setDoc(doc(as('owner1', 'dO'), 'stores', SID, 'days', '2025-01-15'), sale(), { merge: true }));
  await assertSucceeds(setDoc(doc(as('owner1', 'dO'), 'stores', SID, 'menu', 'M1'), { name: 'X', price: 5000 }));
  await assertFails(setDoc(doc(as('bapak', 'dB'), 'stores', SID, 'menu', 'M1'), { name: 'X', price: 1 }));
});

test('permintaan izin HP: pemilik lihat semua, anggota hanya miliknya', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'stores', SID, 'deviceRequests', 'bapak_dNew'), { uid: 'bapak', did: 'dNew' });
  });
  await assertSucceeds(getDocs(collection(as('owner1', 'dO'), 'stores', SID, 'deviceRequests')));
  await assertFails(getDocs(collection(as('lihat', 'dL'), 'stores', SID, 'deviceRequests')));
  await assertSucceeds(getDocs(query(collection(as('bapak', 'dB'), 'stores', SID, 'deviceRequests'), where('uid', '==', 'bapak'))));
});

test('pengaturan toko: hanya pemilik, hanya name/settings', async () => {
  await assertSucceeds(updateDoc(doc(as('owner1', 'dO'), 'stores', SID), { name: 'Baru' }));
  await assertFails(updateDoc(doc(as('owner1', 'dO'), 'stores', SID), { ownerHack: true }));
  await assertFails(updateDoc(doc(as('bapak', 'dB'), 'stores', SID), { name: 'Baru' }));
});
