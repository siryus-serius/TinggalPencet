# Rekap Penjualan Teh

Aplikasi pencatat penjualan teh gerobak untuk lansia: tombol raksasa, huruf besar, tanpa mengetik saat berjualan.
Akun dengan **PIN 4/6 angka**, satu akun bisa dipakai di beberapa HP, data **sinkron** antar anggota toko, tetap jalan **offline**.

Rancangan lengkap: [RANCANGAN.md](RANCANGAN.md). Versi lama (offline, satu HP) disimpan di `legacy/v1-index.html`.

---

## Fitur

- **Catat**: pilih harga → ketuk menu = +1, tombol merah = −1. Layar tetap menyala. Status 🟢 Tersimpan / 🟠 Belum terkirim (offline) / 🔴 Ditolak.
- **Rekap**: ◀ bulan ▶, kisi tanggal, 1 bulan penuh (per menu / per hari), total cup & uang, CSV untuk Excel.
- **Kirim WA**: ke nomor tersimpan (satu per satu, bertanda ✅), ke nomor yang diketik untuk **sekali kirim** (tidak disimpan), atau ke grup.
- **Hari dagang**: jualan lewat tengah malam tetap masuk ke hari yang benar (default ganti jam 04.00).
- **Koreksi**: Pencatat bisa mengubah 3 hari terakhir; Pemilik tanggal mana pun.
- **Halaman admin** (`/admin`): username + password. Lihat semua toko & akun, buat/hapus toko, ubah nama & pengaturan toko, reset PIN, buka kunci, ganti username, ubah peran, keluarkan HP, hapus akun. Admin **tidak** bisa melihat data penjualan atau nomor WA.
- **Kelola (Pemilik)**: anggota & username, reset PIN, buka kunci, atur menu, izin HP baru, backup & pulihkan. (Jam ganti hari 04.00 dan izin HP baru = tidak wajib; diatur langsung di Firestore `stores/{id}.settings` bila perlu.)
- Harga tersimpan di setiap catatan → mengubah harga tidak mengubah rekap lama.

## 🔐 Akun & PIN

- Masuk dengan **username** (mis. `bapak`) + **PIN 4 atau 6 angka**. Tanpa email. Username dipilih saat akun dibuat; Pemilik bisa menggantinya (LAINNYA → ANGGOTA → GANTI USERNAME). Kode Akun model lama (`admin.6XFH`) tetap bisa dipakai.
- Username diketik sekali per HP lalu diingat. Setelah masuk, aplikasi tidak menanyakan PIN setiap dibuka. Aktifkan **kunci layar HP**.
- PIN diperiksa **di server**, disimpan sebagai hash (scrypt + salt + pepper), dan **tidak bisa dibaca aplikasi**.
- Salah PIN 5× → terkunci 15 menit. 10× → terkunci sampai dibuka Pemilik. 20 percobaan gagal per jaringan per jam → jaringan itu diblokir 1 jam. HP yang sudah masuk tetap bisa dipakai.
- PIN mudah ditebak (`1234`, `0000`, `123456`, tahun, pola berulang, …) ditolak.
- Setiap HP terdaftar. HP bisa dikeluarkan **satu per satu** atau **semua sekaligus**; HP yang dikeluarkan langsung ditolak server.
- Opsi toko **"HP baru perlu diizinkan"**: HP baru menunggu sampai Pemilik menekan IZINKAN.
- Lupa PIN → Pemilik menekan **Reset PIN** (PIN awal baru, berlaku 24 jam atau sampai diganti). Pemilik lupa PIN → Pemilik kedua, atau **Kode Pemulihan**.

## 🛡️ Keamanan (dicek terhadap OWASP Top 10)

- **Akses**: semua aksi dicek di server + `firestore.rules`. Data PIN, admin, dan catatan audit tidak bisa dibaca aplikasi.
- **Login**: jawaban untuk username yang tidak ada **sama persis** dengan akun asli (termasuk "Sisa N kali" & penguncian), jadi orang luar tidak bisa mengecek username mana yang ada.
- **Catatan audit**: setiap tindakan admin & Pemilik, login admin, akun terkunci, Kode Penyiapan salah → `/admin` → **RIWAYAT**. Tanpa PIN/password; IP disimpan sebagai sidik (hash).
- **Header**: Content-Security-Policy, HSTS, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy (`vercel.json`, salinannya di `public/_headers` untuk Netlify; tes memastikan keduanya sama). `npm run preview` memakai header yang sama untuk diuji lokal.
- **CSV**: teks yang diawali `= + - @` diberi awalan `'` (cegah formula Excel). Nama file: `toko-tanggal-bulan-tahun-hari.csv`.
- **Setelah deploy**: aktifkan **App Check** (Firebase → App Check → reCAPTCHA Enterprise → isi `VITE_RECAPTCHA_SITE_KEY`, lalu `APP_CHECK_REQUIRED=true`).

## 🔒 Privasi: nomor WA

**Nomor WA tidak ditulis di kode, README, `.env`, maupun Environment Variables hosting.** Setiap akun mengisinya sendiri di **LAINNYA → NOMOR WA SAYA** (maks. 10, bisa tempel banyak sekaligus).

| | |
|---|---|
| Siapa yang bisa membaca | **Hanya akun yang mengisinya.** Pemilik toko pun ditolak server. |
| Disimpan di mana | **Akun saya** (cloud, ikut ke semua HP akun itu) atau **Hanya di HP ini** (tidak pernah dikirim ke cloud). |
| Tampilan | Disamarkan: `+62 812-****-7890`, ketuk 👁 untuk melihat. |
| Ikut ke backup / CSV? | ❌ Tidak |

**Untuk uji coba:** masuk, buka NOMOR WA SAYA, isi nomor Anda sendiri. Tidak ada file yang perlu diedit.

> WhatsApp tidak menyediakan kirim massal gratis dari web. Laporan dikirim satu per satu ke tiap nomor, atau sekali ke grup WA.

---

## Menyiapkan (sekali)

### 1. Firebase (gratis, paket Spark)

1. [console.firebase.google.com](https://console.firebase.google.com) → **Add project**.
2. **Build → Authentication → Get started.** Tidak perlu mengaktifkan provider apa pun (login memakai token dari server).
3. **Build → Firestore Database → Create database** → mode *production*, lokasi `asia-southeast2` (Jakarta).
4. **Project settings → General → Your apps → Web (</>)** → daftarkan → salin nilai config ke `VITE_FIREBASE_*`.
5. **Project settings → Service accounts → Generate new private key** → file JSON.
   - Jadikan **satu baris** dan isi ke `FIREBASE_SERVICE_ACCOUNT`:
     ```
     node -e "console.log(JSON.stringify(require('./NAMA-FILE.json')))"
     ```
   - **Hapus file JSON-nya** setelah disalin.
6. Pasang aturan keamanan:
   ```
   npm i -g firebase-tools
   firebase login
   firebase use --add          # pilih proyek Anda
   npm run deploy:rules
   ```
7. *(Opsional, disarankan)* **Build → App Check** → reCAPTCHA Enterprise → isi `VITE_RECAPTCHA_SITE_KEY`. Setelah aplikasi teruji, set `APP_CHECK_REQUIRED=true` dan *Enforce* di konsol.

### 2. File `.env.local`

```
copy .env.example .env.local
```
Isi semua nilainya. Untuk `PIN_PEPPER` dan `SETUP_CODE`, buat nilai acak:
```
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

| Awalan | Ikut ke situs? | Rahasia? |
|---|---|---|
| `VITE_…` | ✅ Ya | Tidak (normal di Firebase; data dijaga `firestore.rules`) |
| tanpa awalan (`FIREBASE_SERVICE_ACCOUNT`, `PIN_PEPPER`, `SETUP_CODE`) | ❌ Hanya server `/api` | **YA — jangan pernah diberi awalan `VITE_`** |

### 3. Jalankan

```
npm install
npm run dev        # situs + /api sekaligus; buka alamat "Network" dari HP di Wi-Fi yang sama
npm run build && npm run preview   # tiruan produksi: hasil build + /api + header keamanan (port 4173)
npm test           # uji unit (aturan PIN, penguncian, rekap, CSV, nomor HP, …)
npm run test:rules # uji firestore.rules di emulator (perlu firebase-tools + Java)
```

### 4. Pertama kali dipakai

1. **Admin:** buka `/admin` (lokal: `http://localhost:5173/admin.html`) → **Buat admin pertama** → masukkan `SETUP_CODE`, username, password (min. 10 karakter).
   Lupa password admin → `/admin` → **Lupa password admin?** → `SETUP_CODE` + password baru.
2. **+ TOKO BARU** → nama toko, nama & username Pemilik → tampil username + **PIN awal** (24 jam).
3. Di toko → **+ TAMBAH AKUN** → "Bapak", username `bapak`, **Pencatat** → username + PIN awal.
4. **HP Bapak:** buka aplikasi → ketik username → PIN awal → buat PIN sendiri. HP lain: cukup username + PIN.
5. Akun Bapak: **LAINNYA → NOMOR WA SAYA** → isi nomor tujuan laporan.
6. Kalau HP Bapak sebelumnya memakai versi lama: **LAINNYA → KIRIM CATATAN LAMA HP INI** (aman diulang, tidak dobel).

---

## Deploy ke Vercel (sekarang)

1. Push ke GitHub (pastikan `.env.local` dan file JSON service account **tidak** ikut). Vercel otomatis deploy setiap push.
2. vercel.com → proyek → **Settings → Environment Variables** → tempel isi `.env.local` (bisa sekaligus) → centang **Production** → **Save**.
3. **Deployments** → deploy terbaru → **⋯ → Redeploy** (wajib setelah mengisi variabel, karena `VITE_…` dimasukkan saat build).
4. Selalu pakai alamat utama (mis. `rekap-teh.vercel.app`), bukan alamat preview. Admin: `…/admin`.
5. Di HP: buka alamat itu di Chrome → ⋮ → **Tambahkan ke layar utama**.

Pengaturan: `vercel.json` (header keamanan + `/admin`); folder `api/` otomatis jadi fungsi server.

> ⚠️ **Vercel Hobby (gratis) hanya untuk non-komersial.** Kalau sudah dipakai berjualan untuk orang lain/berbayar, pindah ke Netlify (di bawah) — sudah disiapkan.

### Pindah ke Netlify nanti (gratis, boleh komersial, tanpa kartu kredit)

1. [app.netlify.com](https://app.netlify.com) → daftar pakai akun GitHub → **Add new project → Import an existing project → GitHub** → pilih repo → **Deploy** (pengaturan sudah ada di `netlify.toml`).
2. **Project configuration → Environment variables → Import from a .env file** → tempel isi `.env.local`.
3. **Deploys → Trigger deploy → Deploy site**. Setelah jalan, hapus proyek di Vercel.

Fungsi `netlify/functions/` membungkus `api/*.js` yang sama; header di `public/_headers`. `npm run preview` meniru Netlify.

### Kalau kunci rahasia bocor

| Yang bocor | Tindakan |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | Firebase → Service accounts → hapus kunci lama, buat baru, ganti di hosting (Vercel/Netlify), deploy ulang |
| `SETUP_CODE` | Ganti di hosting, deploy ulang. Kode ini bisa dipakai membuat admin pertama **dan mengganti password admin**. Segera ganti, lalu ganti password admin |
| `PIN_PEPPER` | Ganti di hosting, deploy ulang → **semua PIN & password admin lama tidak berlaku**: admin pakai "Lupa password", lalu Reset PIN semua akun |

---

## Struktur

```
api/                fungsi server (Vercel memakai langsung; juga npm run dev / preview)
netlify/            adapter + fungsi untuk pindah ke Netlify nanti
  auth.js           buat toko, masuk, ganti PIN, pemulihan, keluarkan HP
  admin.js          anggota, reset PIN, buka kunci, peran, izin HP (Pemilik)
  superadmin.js     halaman /admin: semua toko & akun (admin aplikasi)
  _lib/             hash PIN, penguncian, akun & perangkat, Firebase Admin
src/
  lib/              logika murni: tanggal, rekap, CSV, teks WA, nomor HP, aturan PIN, katalog
  data/             akses Firestore: penjualan, menu, nomor WA, migrasi v1
  admin/            halaman /admin (tanpa Firebase, lewat /api/superadmin)
  ui/               layar: masuk, papan PIN, catat, rekap, lainnya, anggota, menu, backup
  session.js        status login, HP, toko, peran
firestore.rules     aturan keamanan database
tests/unit/         uji unit (node --test)
tests/rules/        uji aturan (emulator)
legacy/             versi 1 (offline, satu HP)
```

## Checklist sebelum commit

- [ ] `git status` tidak menampilkan `.env.local` atau file `*.json` service account
- [ ] Tidak ada nomor HP di kode: `git grep -nE "62[0-9]{8,}|08[0-9]{8,}"` → hanya contoh di tes
- [ ] Tidak ada kunci rahasia: `git grep -nE "private_key|PIN_PEPPER=.+|SETUP_CODE=.+"` → kosong
- [ ] Tidak ada file CSV/JSON backup berisi data penjualan asli
