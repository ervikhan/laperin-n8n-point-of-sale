# Laperin POS Bot (Telegram + n8n)

Bot Telegram untuk mengelola laporan harian usaha kuliner **Laper.in** langsung dari chat: laporan berangkat/pulang, tambah barang atau orderan masuk, kelola stok, tanya data penjualan, sampai pesan suara. Berjalan sebagai **satu workflow n8n** dan menulis ke database aplikasi POS (Laravel + MySQL).

> Repo ini berisi workflow siap import dan sumber kodenya. Data pribadi (Telegram ID, alamat server, user DB) sudah diganti contoh. Lihat [Sesuaikan sebelum dipakai](#sesuaikan-sebelum-dipakai).

## Fitur
| Fitur | Cara pakai |
|---|---|
| Laporan berangkat / pulang | Bahasa bebas (`Berangkat hari ini Pleburan, modal 32rb. Bawa bakso ayam 200...`) atau template `/berangkat`, `/pulang` |
| Tambah barang / orderan masuk (mis. ShopeeFood) | `/tambah` atau kalimat bebas |
| Edit, koreksi, hapus laporan | `koreksi #191 qris jadi 120rb`, `hapus laporan #191` |
| Kelola stok + peringatan stok menipis | `/cekstok`, `/tambahstok`, `/kurangstok`, `/editstok` |
| Tanya data penjualan | `untung bersih pleburan bulan ini`, `produk terlaris minggu ini` |
| Pesan suara | Semua fitur di atas lewat voice note (transkripsi Gemini) |
| Ngobrol bebas | Gemini + Google Search; tidak mengubah data POS |

Panduan lengkap pemakaian, contoh kalimat, dan troubleshooting: **[PANDUAN.md](PANDUAN.md)**.

## Cara kerja
```
Telegram ──► n8n (Telegram Trigger)
              │
              ├─ Router ── perintah/template/tombol ──► kode (tanpa AI)
              │
              ├─ Gemini membaca pesan bebas ──► rencana terstruktur (JSON)
              │
              ├─ kode menghitung angka & menyusun SQL ──► preview + tombol ✅ / ❌
              │
              └─ ✅ Simpan ──► 1 transaksi MySQL ke database POS
```
Prinsip desain:
- **AI hanya membaca maksud pesan.** Semua hitungan (omset, selisih, gaji, untung) dan semua SQL disusun oleh kode, bukan oleh AI.
- **Setiap penulisan ke POS lewat preview + ✅ Simpan**, dalam satu transaksi (gagal = rollback total). Bila data berubah dari aplikasi setelah preview dibuat, penyimpanan ditolak.
- **Hemat kuota Gemini:** perintah, template, dan tombol dibaca langsung oleh kode. Tanpa retry berulang; bila kena batas, bot mencoba model cadangan satu kali.
- **Hanya melayani satu akun Telegram** (`ADMIN_TELEGRAM_ID`).

## Kebutuhan
- **n8n** (self-hosted atau cloud) dengan node Telegram, MySQL, HTTP Request, dan Code.
- **Bot Telegram** dari [@BotFather](https://t.me/BotFather) (simpan token-nya, jangan masuk repo).
- **API key Gemini** dari [Google AI Studio](https://aistudio.google.com/) (ada paket gratis dengan batas kuota; lihat bagian kuota di PANDUAN.md).
- **Database POS (MySQL)** yang bisa dijangkau dari n8n, dengan tabel: `products`, `categories`, `shifts`, `employees`, `users`, `laporan_pulang`, `laporan_pulang_items`, `sales`, `sale_items`. Struktur kolom mengikuti query di [`master.sql`](master.sql) dan `src/`. Bila skema Anda berbeda, SQL di `src/lib.js` dan `src/datalib.js` perlu disesuaikan.
- **Node.js** hanya untuk build dan tes (diuji di v25; tanpa dependensi npm).

## Mulai cepat
```bash
git clone https://github.com/ervikhan/laperin-n8n-point-of-sale.git
cd laperin-n8n-point-of-sale
```

### Sesuaikan sebelum dipakai
1. **Telegram ID:** ganti `ADMIN_TELEGRAM_ID` (nilai contoh `123456789`) dengan ID Telegram Anda di **dua file**: `src/router.js` dan `src/lib.js`. Cek ID Anda lewat [@userinfobot](https://t.me/userinfobot).
2. **Daftar produk dan batas stok** (opsional, sesuai usaha Anda), di `src/lib.js`:
   - `URUTAN_TAMBAH`: urutan produk di template.
   - `STOK_MINIMUM`: batas peringatan stok menipis per produk.
3. **Model Gemini** (opsional): konstanta `MODELS` di `src/router.js`.
4. Build ulang:
   ```bash
   node build.js
   ```
   Hasilnya menimpa `laperin-pos-telegram.json`. `build.js` akan gagal bila ada pola token bot yang ikut masuk ke file.

> Kalau hanya mencoba dan tidak mengubah apa pun, `laperin-pos-telegram.json` bawaan repo bisa langsung diimport, tapi bot hanya akan melayani ID contoh sehingga tidak akan membalas Anda.

### Pasang di n8n
1. Import `laperin-pos-telegram.json` (**Create Workflow → ⋯ → Import from File**).
2. Buat tiga credential, lalu pilih ulang di node yang memakainya (di file, semuanya `CHANGE_ME`):

   | Credential | Tipe | Isi |
   |---|---|---|
   | Telegram | Telegram API | Token bot dari @BotFather |
   | MySQL POS | MySQL | Host, port, database, user, password DB POS |
   | Gemini API Key | Header Auth | Name `x-goog-api-key`, Value = API key |

   Daftar node per credential ada di [PANDUAN.md, Bagian A](PANDUAN.md).
3. **Save**, lalu **Publish**. Jangan klik *Execute workflow* saat sudah publish.
4. (Opsional) Isi menu perintah di @BotFather → `/setcommands`; teksnya ada di PANDUAN.md.
5. Kirim `/help` ke bot untuk mencoba.

Pastikan n8n boleh mengakses database POS (firewall, whitelist IP). Disarankan memakai user DB khusus dengan hak akses secukupnya.

## Struktur repo
| Path | Isi |
|---|---|
| `laperin-pos-telegram.json` | Workflow n8n siap import (39 node), hasil `node build.js` |
| `build.js` | Generator: menggabungkan `src/*.js` + `master.sql` menjadi workflow JSON |
| `src/` | Kode node Code n8n: `router.js`, `prompt.js`, `lib.js` (hitung, SQL, template, stok), `datalib.js` + `dataout.js` (tanya data), `gemlib.js`, `chat*.js`, `transkrip*.js`, `proses.js`, `konfirmasi.js`, `hasil.js` |
| `master.sql` | Query pengambil master data (produk, cabang, karyawan, laporan terbaru) |
| `test/` | Tes lokal |
| `PANDUAN.md` | Panduan pasang, cara pakai, rumus, troubleshooting |

Alur kerja saat mengubah kode: edit `src/*.js` → `node build.js` → import ulang JSON di n8n (nonaktifkan versi lama dulu). Karena satu perubahan bisa menyentuh beberapa node, import ulang lebih aman daripada mengedit lewat GUI.

## Tes
```bash
node test/tambah.js   # tambah barang, template /berangkat /tambah /pulang
node test/stok.js     # kelola stok & peringatan stok menipis
node test/voice.js    # pesan suara, rate limit, memastikan token tidak ada di file
node test/chat.js     # mode obrolan
```
Keempatnya berjalan mandiri (tanpa database). `test/run.js`, `test/data.js`, dan `test/sim.js` membutuhkan MySQL lokal berisi salinan skema POS (socket diatur di bagian atas file) dan tidak wajib dijalankan.

## Rumus
Identik dengan aplikasi POS:
- Omset = Σ harga × terjual
- Selisih = (Cash + QRIS + SF) − Omset
- Gaji = 20% × total pembayaran + Rp5.000 per Rp100.000 (hanya bila karyawan hadir)
- Untung kotor = Omset − modal produk − modal harian
- Untung bersih = Untung kotor − gaji + selisih

Angka-angka ini (dan nama produk, cabang, batas stok) disesuaikan dengan usaha Laper.in. Ubah di `src/lib.js` bila aturan Anda berbeda.

## Keamanan
- Token bot, API key Gemini, dan password DB **hanya** ada di credential n8n, tidak pernah di repo. `build.js` menolak menghasilkan file bila ada pola token Telegram di dalamnya.
- Bot mengabaikan semua pesan dan tombol dari akun selain `ADMIN_TELEGRAM_ID`.
- Tanya data hanya menjalankan `SELECT`; mode obrolan tidak menyebut angka penjualan dan tidak bisa mengubah data POS.
- Bila Anda pernah menempelkan token bot ke tempat yang tidak aman, rotasi lewat @BotFather (`/revoke`).
