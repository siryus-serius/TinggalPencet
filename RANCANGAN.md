# Rancangan v2 — Rekap Penjualan Teh (Akun PIN, Multi-HP, Sinkron)

> **Catatan (Nov 2026):** hosting tetap di **Vercel** untuk sementara; konfigurasi **Netlify** (gratis & boleh komersial) sudah disiapkan untuk pindah nanti (`netlify.toml`, `netlify/adapter.js`). Toko kini dibuat dari halaman **/admin** (bukan sekali lewat SETUP_CODE). Bagian di bawah yang menyebut Vercel adalah rancangan awal. **Jam ganti hari dagang dihapus**: tanggal catatan = tanggal kalender (ganti jam 00.00).

> Status: **sudah diimplementasi** (lihat README). Perbedaan dari rancangan di bawah:
> - HP dicek per perangkat di Security Rules (token berisi `did`), jadi **satu HP bisa dikeluarkan sendiri** — tidak perlu `sessionsValidAfter`.
> - Satu deployment = satu toko (`/api/auth` action `setup` hanya bisa sekali).
> - Endpoint digabung jadi 2 fungsi (`/api/auth`, `/api/admin`) karena batas jumlah fungsi Vercel Hobby.
> - PIN awal berlaku 24 jam **atau sampai PIN diganti** (bukan sekali pakai), supaya tidak hangus kalau aplikasi tertutup sebelum PIN baru dibuat.
>
> Revisi 3: login **tanpa email** — **Kode Akun + PIN 4/6 digit**, diverifikasi di server. 1 akun bisa dipakai di beberapa HP. Banyak nomor WA per akun.

Menutup celah **1–9** dan **13** dari review spec awal. Nomor 10–12 (cara bayar, diskon/ukuran, modal) sengaja **tidak** dimasukkan.

---

## 0. Ringkasan keputusan

| Kebutuhan | Solusi |
|---|---|
| Login tanpa email | **Kode Akun** (mis. `bapak.7QK3`) + **PIN 4 atau 6 digit** dengan papan angka raksasa |
| PIN pendek tapi aman | PIN dicek **di server** (bukan di HP), disimpan sebagai hash, **dikunci setelah beberapa kali salah**, PIN lemah ditolak (§1) |
| 1 akun di beberapa HP | Data akun di cloud; login di HP mana pun dengan Kode Akun + PIN |
| Siapa boleh punya akun | Akun dibuat oleh **Pemilik** untuk anggota keluarga (tidak ada pendaftaran bebas) |
| Banyak nomor WA | Maks. 10 nomor per akun, **pribadi** — hanya akun itu yang bisa membaca |
| 1. Data hilang | Cloud + cache offline di HP + backup/pulihkan JSON |
| 2. Harga tidak tersimpan | Setiap catatan menyimpan **harga & nama saat itu** |
| 3. Koreksi hari lain | Pencatat: **3 hari terakhir**. Pemilik: tanggal mana pun |
| 4. Menu tertanam di kode | **Atur Menu** (hanya Pemilik) |
| 6. Dropdown kecil | Tombol **◀ ▶** + kisi tanggal |
| 7. Layar mati sendiri | **Wake Lock** |
| 8. Jualan lewat tengah malam | **Jam ganti hari dagang** (default 04:00) |
| 9. Rekap tanpa rincian hari | Tampilan **per hari** + CSV bertanggal |
| 13. Sinkron antar user tertentu | **Toko** + anggota yang dibuat Pemilik |

**Stack:** Vite + JavaScript biasa + Tailwind + `vite-plugin-pwa` · **Vercel Serverless Functions** (verifikasi PIN) · **Firebase** Authentication (custom token) + Firestore + App Check.
Semua di paket gratis (Vercel Hobby + Firebase Spark), tanpa kartu kredit.

---

## 1. Akun & PIN

### Kenapa PIN harus dicek di server
PIN HP aman walau hanya 4–6 digit karena **HP-nya sendiri** membatasi percobaan (setelah beberapa kali salah, HP terkunci). Di aplikasi web, kalau hash PIN tersimpan di database yang bisa dibaca aplikasi, semua 1.000.000 kombinasi PIN 6 digit bisa dicoba di laptop **dalam hitungan detik**. Jadi:

- Hash PIN disimpan di koleksi yang **tidak bisa dibaca aplikasi sama sekali** (rules: tolak semua).
- Hanya **server** (Vercel Function dengan Firebase Admin SDK) yang memeriksa PIN dan **menghitung percobaan salah**.
- Kalau PIN benar, server memberi **token login Firebase** → setelah itu semua akses data tetap dijaga Security Rules seperti biasa.

```
HP                         Vercel Function /api/login                Firebase
──                         ──────────────────────────                ────────
Kode Akun + PIN  ───────►  1. Cek App Check, batas per IP
                           2. Akun terkunci?  → tolak
                           3. scrypt(PIN + salt + pepper) == hash?
                              salah → tambah hitungan, tunda, tolak
                              benar → reset hitungan
                           4. createCustomToken(uid)  ──────────────►
signInWithCustomToken ◄─── token
Akses Firestore (dijaga Security Rules) ◄──────────────────────────────►
```

### Kode Akun
- Dibuat sistem saat Pemilik membuat akun: nama panggilan + 4 karakter acak, mis. **`bapak.7QK3`**. Bagian acak membuat Kode Akun **tidak mudah ditebak** orang luar.
- Diketik **sekali per HP** (biasanya oleh anak), lalu **diingat oleh HP**. Login berikutnya di HP itu cukup **PIN saja**.
- Pemilik bisa mencetak / menyimpan "kartu akun" berisi Kode Akun (tanpa PIN).

### Aturan PIN
- Panjang **4 atau 6 digit**. Disarankan **6 digit** (100× lebih banyak kemungkinan).
- **PIN lemah ditolak**: angka sama (`0000`, `111111`), urut (`1234`, `123456`, `654321`), pola populer (`1212`, `2580`, `0852`…), dan daftar ±100 PIN paling umum.
- PIN dimasukkan **2 kali** saat dibuat. Dimasukkan dengan **papan angka raksasa** di aplikasi (bukan keyboard HP), titik-titik besar ●●●●○○ sebagai penanda jumlah digit.
- Disimpan sebagai **scrypt(PIN, salt per akun, pepper rahasia server)**. PIN asli tidak pernah disimpan dan tidak pernah dicatat di log.

### Batas percobaan (pengganti "HP terkunci")

| Kejadian | Tindakan server |
|---|---|
| Setiap PIN salah | Tunda jawaban ±1 detik |
| 5× salah berturut-turut | Akun **dikunci 15 menit** untuk login baru |
| 10× salah tanpa ada login benar | Akun **dikunci sampai dibuka Pemilik** |
| 20× salah dari satu alamat IP dalam 1 jam (akun mana pun) | IP itu diblokir 1 jam |
| Ada PIN salah | HP yang sudah login dengan akun itu menampilkan: **"Ada 3 kali PIN salah di HP lain"** |

Peluang orang luar menebak (anggap ia sudah tahu Kode Akun, punya 10 kesempatan sebelum terkunci permanen):
- PIN **4 digit**: ±0,1% (10 dari ±9.900 PIN yang diizinkan)
- PIN **6 digit**: ±0,001% (10 dari ±999.900)

**Penting:** penguncian hanya berlaku untuk **login baru**. HP Bapak yang sudah login **tetap bisa dipakai** walau ada orang iseng yang sengaja salah PIN sampai akun terkunci.

### Login di HP baru (opsional, disarankan untuk PIN 4 digit)
Pengaturan toko **"HP baru perlu disetujui"**: setelah PIN benar di HP yang belum dikenal, HP itu menunggu sampai Pemilik (atau HP lain milik akun yang sama) menekan **✅ Izinkan**. Ini membuat PIN 4 digit setara "PIN + HP yang dipercaya".

### Sesi & HP aktif
- Setelah login, sesi disimpan di HP → Bapak **tidak perlu memasukkan PIN setiap hari**. Keamanan HP sehari-hari mengandalkan **kunci layar HP**.
- **⚙️ Akun Saya → HP yang sedang login**: daftar HP (jenis, pertama login, terakhir aktif).
- **Keluar dari semua HP**: server menolak semua sesi lama (lewat `sessionsValidAfter`, §7). HP yang dipercaya login ulang dengan PIN.
- **Ganti PIN**: perlu PIN lama. Setelah ganti PIN, otomatis "keluar dari semua HP" lain.

### Lupa PIN / akun terkunci
- **Anggota** (mis. Bapak): Pemilik menekan **Reset PIN** → server membuat **PIN sementara 6 digit** (berlaku 24 jam, sekali pakai) → Bapak login dengannya dan **wajib** membuat PIN baru.
- **Pemilik**: direset oleh **Pemilik kedua**. Kalau tidak ada / dua-duanya lupa: memakai **Kode Pemulihan** 12 karakter yang ditampilkan **sekali** saat akun Pemilik dibuat (disarankan dicatat di kertas dan disimpan).

---

## 2. Peran dalam toko

| Peran | Contoh | Boleh |
|---|---|---|
| **Pemilik** (maks. 2) | Anak, menantu | Semua: buat akun anggota, reset PIN/buka kunci, atur menu, koreksi tanggal mana pun, pengaturan toko, pulihkan backup |
| **Pencatat** | Bapak | Catat hari ini, koreksi 3 hari terakhir, lihat rekap, kirim WA, unduh CSV & backup |
| **Pemantau** | Keluarga lain | Lihat rekap, kirim WA, unduh CSV |

- Peran melekat ke **akun**, bukan HP.
- Dua Pemilik supaya toko tidak terkunci kalau satu akun bermasalah. Pemilik terakhir tidak bisa dihapus.

---

## 3. Alur pertama kali & menambah anggota

### Membuat toko (sekali saja)
1. Anak membuka aplikasi → **Buat Toko Baru**.
2. Memasukkan **Kode Penyiapan** (`SETUP_CODE`, rahasia di Environment Variables Vercel — hanya Anda yang tahu). Tanpa kode ini **tidak ada yang bisa membuat toko**, jadi orang asing tidak bisa mendaftar.
3. Isi nama panggilan → buat PIN → sistem menampilkan **Kode Akun** dan **Kode Pemulihan** (sekali tampil).

### Menambah anggota
```
Pemilik (HP anak)                              HP Bapak
─────────────────                              ────────
1. Kelola Toko → Anggota → + Tambah
2. Nama panggilan: "Bapak", Peran: Pencatat
3. Tampil BESAR:
     Kode Akun : bapak.7QK3
     PIN awal  : 482 913   (berlaku 24 jam)
                                               4. Buka aplikasi → MASUK
                                               5. Ketik Kode Akun (sekali per HP)
                                               6. Ketik PIN awal
                                               7. Wajib buat PIN sendiri (4/6 digit)
                                               8. Masuk ke layar Catat
```
- HP Bapak yang lain: cukup **Kode Akun + PIN**, tidak perlu ditambahkan ulang.
- Tidak ada link undangan → tidak ada risiko link diteruskan; juga aman untuk iPhone.

---

## 4. Banyak nomor WA (pribadi per akun)

### Menyimpan
- **⚙️ Akun Saya → Nomor WA Saya**.
- Maks. **10 nomor**, masing-masing diberi **nama**: `Budi (anak)`, `Sari (anak)`, dst.
- **Tambah beberapa sekaligus**: isi nama + nomor → `[ + TAMBAH LAGI ]` → `[ ✅ SIMPAN SEMUA ]`. Bisa juga tempel beberapa nomor sekaligus, satu per baris.
- Validasi: `08…` / `+62…` / `62…` dinormalisasi jadi `62…`, 9–13 digit setelah 62, nomor ganda ditolak. Sebelum simpan, semua nomor ditampilkan besar untuk dicek.
- Tampilan disamarkan: `Budi (anak) — +62 812-****-7890`. Ketuk 👁 untuk melihat penuh.
- Bisa ubah, hapus, urutkan, tandai ⭐ utama.

### Siapa yang bisa membaca
- Disimpan di `users/{uid}/private/settings.waContacts`.
- **Hanya akun itu sendiri**, dari HP mana pun akun itu login. Anggota lain, termasuk Pemilik, **ditolak server**.
- Tidak pernah ada di kode, GitHub, hasil build, Environment Variables, CSV, maupun backup.
- Opsi **"Hanya di HP ini"**: daftar nomor tidak dikirim ke cloud (tidak ikut ke HP lain).

### Mengirim
WhatsApp **tidak menyediakan kirim ke banyak nomor sekaligus secara gratis** dari web (`wa.me` = satu nomor; kirim massal butuh WhatsApp Business API berbayar + verifikasi bisnis). Jadi:

```
┌─────────────────────────────────────┐
│ KIRIM LAPORAN: Senin, 9 Nov 2026     │
├─────────────────────────────────────┤
│ [ 💬 Budi (anak)          ✅ ]      │  ← sudah dikirim
│ [ 💬 Sari (anak)             ]      │  ← ketuk berikutnya
├─────────────────────────────────────┤
│ [ 👥 KIRIM KE GRUP / LAINNYA ]      │
└─────────────────────────────────────┘
```
- Ketuk nama → WA terbuka dengan pesan siap kirim → Kirim → kembali → nama bertanda ✅ → nama berikutnya.
- **Kirim ke grup** (menu Bagikan HP / `wa.me/?text=`): satu kali kirim untuk semua anggota grup.
- Kalau hanya ada satu nomor, tombol WA langsung membuka nomor itu.

---

## 5. Kenapa Vercel Functions + Firebase

| Kebutuhan | Pilihan |
|---|---|
| Verifikasi PIN & batas percobaan di server | **Vercel Serverless Functions** — gratis di Hobby, satu tempat dengan situs. (Firebase Cloud Functions butuh paket Blaze + kartu kredit) |
| Login multi-HP | Firebase Auth **custom token** dari server |
| Offline-first + sinkron real-time | Firestore (cache di HP, `onSnapshot`) |
| Dua HP menambah menu sama bersamaan | `increment()` |
| Pembatasan akses data | Firestore Security Rules |
| Kuota | Firestore: 20.000 tulis/hari, 50.000 baca/hari — jauh di atas kebutuhan |

---

## 6. Struktur data (Firestore)

```
authAccounts/{uid}                    // RAHASIA — hanya server (Admin SDK). Rules: tolak semua.
  accountCode: "bapak.7QK3"
  pinHash, pinSalt, pinLength: 4 | 6
  mustChangePin: bool                 // true setelah PIN awal / reset
  tempPinExpiresAt
  failedCount, lockedUntil, lockedByOwner: bool
  recoveryHash                        // hanya untuk Pemilik

rateLimits/{ipHash}                   // RAHASIA — hanya server
  failures, windowStart

users/{uid}
  displayName
  sessionsValidAfter: timestamp       // "Keluar dari semua HP"
  failedLoginNotice: { count, lastAt }   // pemberitahuan PIN salah

users/{uid}/devices/{deviceId}
  label, firstSeenAt, lastSeenAt, approved: bool

users/{uid}/private/settings          // PRIBADI — hanya uid ini
  waContacts: [ { id, label, number: "62…", primary, order } ]

stores/{storeId}
  name, ownerUids: [uid, uid?]
  settings: { dayCutoffHour: 4, requireNewDeviceApproval: bool }

stores/{storeId}/members/{uid}
  role: "owner" | "pencatat" | "pemantau"
  displayName, accountCode, createdBy, createdAt

stores/{storeId}/menu/{menuId}
  name, price, tier, order, active

stores/{storeId}/days/{YYYY-MM-DD}
  items: { "M5-01_5000": { menuId, name, price, qty } }
  updatedAt, updatedBy

stores/{storeId}/migrations/{uid_YYYY-MM-DD}    // penanda impor v1
```

- Kunci item `menuId_harga` → rekap lama tidak berubah walau harga diubah.
- Satu dokumen per hari → 1 tap = 1 tulis; rekap sebulan ≈ 30 baca.

### Endpoint server (`/api/*`, Vercel Functions)

| Endpoint | Siapa | Fungsi |
|---|---|---|
| `POST /api/setup` | Siapa pun + `SETUP_CODE` | Buat toko + akun Pemilik pertama (sekali; dinonaktifkan setelah ada toko) |
| `POST /api/login` | Siapa pun | Kode Akun + PIN → custom token. Batas percobaan & IP |
| `POST /api/change-pin` | Akun login | PIN lama + PIN baru (cek PIN lemah) → reset sesi lain |
| `POST /api/members` | Pemilik | Buat akun anggota + PIN awal |
| `POST /api/reset-pin` | Pemilik | PIN sementara 24 jam + buka kunci |
| `POST /api/recover` | Siapa pun + Kode Pemulihan | Pemilik lupa PIN |
| `POST /api/approve-device` | Pemilik / akun yang sama | Izinkan HP baru |

Semua endpoint: wajib **App Check token**, **HTTPS**, membandingkan hash dengan waktu konstan, pesan error seragam (**"Kode Akun atau PIN salah"** — tidak membocorkan mana yang salah).

---

## 7. Aturan keamanan (sketsa)

```
function signedIn()  { return request.auth != null; }
function sessionOk() {
  let u = get(/databases/$(database)/documents/users/$(request.auth.uid)).data;
  return !('sessionsValidAfter' in u)
      || request.auth.token.auth_time > u.sessionsValidAfter.toMillis() / 1000;
}
function ok()        { return signedIn() && sessionOk(); }

// Data PIN & batas percobaan: hanya server.
match /authAccounts/{d} { allow read, write: if false; }
match /rateLimits/{d}   { allow read, write: if false; }

match /users/{uid} {
  allow read:   if ok() && request.auth.uid == uid;
  allow update: if ok() && request.auth.uid == uid
                && request.resource.data.sessionsValidAfter >= resource.data.sessionsValidAfter;
  match /devices/{d} { allow read, write: if ok() && request.auth.uid == uid; }
  match /private/{d} { allow read, write: if ok() && request.auth.uid == uid; }   // Pemilik pun tidak bisa
}

match /stores/{storeId} {
  function isMember() { return ok() && exists(/databases/$(database)/documents/stores/$(storeId)/members/$(request.auth.uid)); }
  function role()     { return get(/databases/$(database)/documents/stores/$(storeId)/members/$(request.auth.uid)).data.role; }
  function owner()    { return isMember() && role() == "owner"; }
  function writer()   { return isMember() && role() in ["owner", "pencatat"]; }

  allow read:   if isMember();
  allow create: if false;                 // hanya lewat /api/setup
  allow update: if owner();

  match /members/{uid} {
    allow read:  if isMember();
    allow write: if false;                // hanya lewat /api/members (server)
  }
  match /menu/{id} { allow read: if isMember(); allow write: if owner(); }
  match /days/{date} {
    allow read:  if isMember();
    allow write: if owner() || (writer() && dateWithin(date, -3, +1));
  }
}
```

Diuji dengan **Firebase Emulator** + tes endpoint, minimal:
- aplikasi mencoba membaca `authAccounts/*` → **ditolak**
- akun B membaca `users/A/private/settings` → **ditolak**
- 5× PIN salah → terkunci 15 menit; 10× → terkunci sampai dibuka Pemilik; HP yang sudah login **tetap jalan**
- PIN `123456` / `0000` → **ditolak** saat dibuat
- sesi lama setelah "Keluar dari semua HP" / ganti PIN → **ditolak**
- `/api/setup` tanpa `SETUP_CODE` yang benar → **ditolak**
- Pencatat menulis tanggal 5 hari lalu → **ditolak**; Pemilik → **diizinkan**

---

## 8. Tampilan per celah

### Masuk
```
┌───────────────────────────┐
│  MASUK                    │
│  Akun: bapak.7QK3   [ganti]│   ← diingat HP
│                           │
│      ●  ●  ●  ○  ○  ○     │
│  [ 1 ] [ 2 ] [ 3 ]        │   ← tombol 80px+
│  [ 4 ] [ 5 ] [ 6 ]        │
│  [ 7 ] [ 8 ] [ 9 ]        │
│  [ ⌫ ] [ 0 ] [ ✓ ]        │
└───────────────────────────┘
```
- Pesan salah: besar, merah, + sisa kesempatan: **"PIN salah. Sisa 3 kali sebelum dikunci 15 menit."**

### Catat
- Seperti v1 + pita status: 🟢 **Tersimpan** · 🟠 **Belum terkirim (offline)** · 🔴 **Ada catatan ditolak — hubungi anak**
- Wake Lock, hari dagang (default ganti jam 04:00).
- Koreksi tanggal: pita merah besar **"MENGUBAH DATA: Senin, 8 November 2026"**.

### Rekap
- `◀ NOVEMBER 2026 ▶` + `[ 1 BULAN PENUH ]` + kisi tanggal (bertitik bila ada penjualan).
- Mode bulan: **PER MENU** / **PER HARI**. CSV: `Tanggal;Nama Menu;Harga;Cup;Total (Rp)`.
- Tombol WA → layar Kirim Laporan (§4).

### ⚙️ Akun Saya (semua)
- Nomor WA Saya · Ganti PIN · HP yang sedang login · Keluar dari HP ini · Keluar dari semua HP · Hapus nomor WA saya.

### ⚙️ Kelola Toko (Pemilik)
- Anggota (tambah, ubah peran, **reset PIN / buka kunci**, hapus) · Izinkan HP baru · Atur menu · Jam ganti hari · Backup/Pulihkan.

### Backup / Pulihkan
- Unduh JSON: hari + menu + pengaturan toko (tanpa akun, PIN, nomor WA).
- Pulihkan (Pemilik): perbandingan **"di cloud vs di file"** per hari → **mengganti**, bukan menambah.

---

## 9. Perpindahan dari v1

1. Setelah login, aplikasi membaca `localStorage["rekap_penjualan_teh"]`.
2. **"Ada catatan lama di HP ini (12 hari). Kirim ke toko?"** `[ YA ]` `[ NANTI ]`
3. Per tanggal: cek `migrations/{uid_tanggal}`; sudah ada → dilewati; belum → tulis angka + penanda dalam **satu transaksi**.
4. Harga dari katalog v1. Data lama di HP tidak dihapus.

---

## 10. Struktur proyek & urutan pengerjaan

```
├── index.html
├── api/                   # Vercel Serverless Functions (Node)
│   ├── _lib/admin.js      # Firebase Admin SDK, App Check verify
│   ├── _lib/pin.js        # scrypt, daftar PIN lemah, batas percobaan
│   ├── setup.js  login.js  change-pin.js  members.js
│   └── reset-pin.js  recover.js  approve-device.js
├── src/
│   ├── main.js  firebase.js  auth.js  store.js  sales.js
│   ├── menu.js  wa.js  export.js
│   ├── ui/…               # masuk (papan PIN), catat, rekap, akun, kelola
│   └── style.css
├── firestore.rules
├── tests/                 # rules (Emulator) + endpoint
├── .env.example
└── vite.config.js
```

1. Pindah ke Vite + Tailwind + PWA (tampilan & data v1 sama).
2. Fitur offline: hari dagang, Wake Lock, pemilih tanggal, rekap per hari, CSV bertanggal.
3. **Server PIN**: `/api/setup`, `/api/login`, `/api/change-pin`, batas percobaan, PIN lemah + tes.
4. Toko, anggota (`/api/members`, reset PIN), rules + tes Emulator, keluar dari semua HP, App Check.
5. Catat & rekap via Firestore, status sinkron, migrasi v1.
6. Nomor WA pribadi (banyak nomor) + layar Kirim Laporan.
7. Kelola Toko: atur menu, koreksi tanggal, izinkan HP baru, backup/pulihkan.
8. Uji di HP asli: offline 2 hari → online; satu akun di dua HP; PIN salah sampai terkunci; HP "dicuri" → keluar dari semua HP; iPhone + Android.

---

## 11. Celah review yang ditutup

| Celah | Penyelesaian |
|---|---|
| PIN Pengelola bisa ditebak & tidak berlaku di server | PIN akun dicek **di server**, hash tak terbaca aplikasi, batas percobaan |
| Catatan offline lama ditolak | Jendela Pencatat **−3 s.d. +1 hari**; yang ditolak tampil 🔴 |
| Link undangan salah konteks di iPhone / diteruskan | Tidak ada link; **Pemilik membuat akun** + PIN awal |
| Migrasi v1 hitung dobel | Penanda per tanggal di cloud + transaksi |
| Orang asing mendaftar / menghabiskan kuota | Tidak ada pendaftaran bebas (`SETUP_CODE`), App Check, batas per IP |
| Hanya satu Pemilik | Maks. 2 Pemilik + Kode Pemulihan |
| Akun hilang saat data browser terhapus | Akun di cloud; login ulang dengan Kode Akun + PIN |
| Pulihkan backup menambah dobel | Pulihkan **mengganti** setelah perbandingan |

## 12. Batasan & tanggung jawab yang tetap ada

- **PIN 4 digit lebih lemah** dari 6 digit; kalau dipakai, aktifkan **"HP baru perlu disetujui"**.
- **Orang iseng bisa sengaja mengunci akun** dengan salah PIN berulang (kalau tahu Kode Akun). HP yang sudah login tetap jalan; Pemilik membuka kunci.
- **Kunci rahasia server** — `FIREBASE_SERVICE_ACCOUNT` (akses penuh ke database), `PIN_PEPPER`, `SETUP_CODE` — hanya di **Environment Variables Vercel** (tanpa awalan `VITE_`, jadi tidak masuk ke situs). Kalau bocor: ganti segera (lihat README).
- **Mengganti `PIN_PEPPER`** membuat semua PIN lama tidak berlaku → semua akun perlu reset PIN.
- **Tidak bisa kirim WA massal otomatis** gratis; kirim satu per satu atau lewat grup.
- **Mengeluarkan satu HP tertentu** dari server tidak bisa; yang ada "keluar dari semua HP" (otomatis juga saat ganti PIN).
- **Admin Firebase Console** bisa melihat isi database (tapi tidak bisa melihat PIN — hanya hash). Untuk nomor WA, pilih "Hanya di HP ini" bila tidak ingin ada salinan di cloud.
- **Vercel Hobby** untuk penggunaan non-komersial; alternatif: Cloudflare Pages + Workers / Netlify Functions.
