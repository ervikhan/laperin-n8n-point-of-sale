# Panduan — Laperin POS Bot (Telegram + n8n)

File import: **`laperin-pos-telegram.json`**
Bot: **@laperin_pos_bot** — hanya melayani akun Telegram ID **123456789**.

> **Catatan repo publik:** ID `123456789`, alamat server, dan nama user DB di sini hanya contoh. Ganti `ADMIN_TELEGRAM_ID` di `src/router.js` dan `src/lib.js` dengan ID Telegram Anda sendiri, lalu jalankan `node build.js` sebelum import ke n8n. Credential (token bot, API key Gemini, password DB) dibuat di n8n dan tidak pernah disimpan di repo ini.

---

## BAGIAN A — Pemasangan di n8n

### 1. Import
1. n8n (`https://n8n.example.com`) → **Unpublish** lalu hapus/arsipkan workflow Laperin versi lama (agar tidak berebut webhook bot).
2. **Create Workflow** → **⋯** → **Import from File** → pilih `laperin-pos-telegram.json`.

### 2. Pasang credential (pilih ulang di SEMUA node berikut)
| Credential | Tipe | Node |
|---|---|---|
| Telegram laperin_pos_bot | Telegram API | `Telegram Trigger`, `Kirim Preview`, `Kirim Pesan`, `Tutup Loading Tombol`, `Unduh Suara` |
| MySQL POS | MySQL — Host `<IP-DB>`, Port `<PORT-DB>`, DB `laperin_pos`, User `<user-db>` | `Ambil Data Master`, `Simpan ke POS`, `Ambil Data Penjualan` |
| Gemini API Key | Header Auth — Name `x-goog-api-key`, Value = API key | `Gemini`, `Gemini Cadangan`, `Gemini Chat`, `Gemini Chat Cadangan`, `Gemini Suara`, `Gemini Suara Cadangan` (6 node, credential sama) |

> ⚠️ Jangan sampai memilih credential bot lain (mis. ErvikCashFlowBot) — balasan akan terkirim dari bot yang salah.

### 3. Menu perintah bot (opsional, sekali saja)
@BotFather → `/setcommands` → pilih @laperin_pos_bot → kirim:
```
berangkat - Template laporan berangkat
tambah - Template tambah barang / orderan masuk
pulang - Template laporan pulang
cekstok - Lihat stok semua produk
tambahstok - Template tambah stok
kurangstok - Template kurang stok
editstok - Template ubah stok ke angka baru
status - Laporan yang belum pulang
batal - Batalkan preview / pertanyaan
reset - Hapus riwayat obrolan
help - Contoh format
```

### 4. Aktifkan
**Save** → **Publish**. Jangan klik *Execute workflow* saat sudah publish (mengambil alih webhook; bila terlanjur, publish ulang).

---

## BAGIAN B — Cara Pakai Bot

Tulis dengan bahasa bebas; salah ketik nama produk tidak masalah (*baso ayam* → **Bakso Ayam**). Bila data kurang, bot akan **bertanya** — cukup balas.

### 1. Laporan Berangkat
```
Berangkat hari ini Pleburan, modal 32rb. Bawa bakso ayam 200, bakso sapi 100, dimsum 20, pangsit 45
```
→ Preview → **✅ Simpan** → bot memberi **nomor laporan** (mis. `#191`).

Setiap preview menampilkan **📊 Ringkasan**: nilai jual, modal produk, total pembayaran, dan selisih pembayaran (laporan berangkat: selisih dihitung saat pulang; laporan pulang: selisih = total pembayaran − omset terjual). Stok produk berkurang sesuai barang yang dibawa.

### 2. Edit Laporan Berangkat / Tambah Barang *(wajib sebut nomor laporan)*
| Kebutuhan | Contoh |
|---|---|
| Tambah jumlah barang | `laporan #191 tambah bakso ayam 20` (100 + 20 = 120) |
| Tambah barang baru | `laporan #191 tambah dimsum 15` |
| Ganti jumlah | `koreksi #191 bawa bakso sapi jadi 40` |
| Ubah modal | `koreksi #191 modal jadi 40rb` |

"**tambah**" = ditambahkan ke jumlah lama · "**jadi**" = diganti. Stok hanya berubah sebesar selisihnya.

### 2a. Template Manual `/berangkat` & `/pulang` 📋
Tanpa AI, dibaca langsung oleh kode (hemat kuota Gemini). Tap kotak template → salin → tempel → isi → kirim → preview → ✅ Simpan.

`/berangkat`:
```
Laporan Berangkat
Tanggal : hari ini        (hari ini / kemarin / 7-12-2026)
Cabang : Pleburan         (nama shift/cabang)
Karyawan : Budi           (atau "tanpa"; baris ini hanya muncul bila ada master karyawan)
Hadir : ya                (ya / tidak)
Modal : 32rb
Bakso Ayam : 200
Bakso Sapi :              (kosong = tidak dibawa)
```
`/pulang` (satu kotak per laporan terbuka, hanya barang yang dibawa):
```
Laporan Pulang
Laporan : #224
Bakso Ayam (bawa 200) : 10     (sisa; "habis" = 0)
Bakso Sapi (bawa 100) : habis
Cash : 150rb
Qris : 0
SF : 200rb                     (dijumlahkan dengan SF yang sudah tercatat dari /tambah)
Dana Keluar : 5rb
Ket Dana Keluar : parkir
```
- Isian yang wajib tapi kosong (tanggal, cabang, modal, sisa, pembayaran) akan **ditanyakan** bot; balas pesannya untuk melengkapi.
- Isian yang tidak terbaca (mis. `Modal : banyak`) dilaporkan, perbaiki lalu kirim ulang.
- Urutan produk mengikuti `URUTAN_TAMBAH` di node Code (sama dengan `/tambah`).

### 2b. Tambah Barang / Orderan Masuk di Tengah Jualan ➕
Misal ada pesanan ShopeeFood saat lapak masih buka:
```
laporan hari ini tambah bakso sapi 6 shopeefood 11 ribu
```
→ Preview **➕ TAMBAH BARANG** → **✅ Simpan**.
- Jumlah bawa ditambah (bakso sapi 10 + 6 = **16**), stok berkurang 6. Saat pulang, terjual = bawa − sisa (mis. sisa 5 → terjual 11).
- Uang yang disebut (SF / QRIS / cash) **dicatat dulu** dan **dijumlahkan** saat pulang: pulang dengan `sf 4rb` → SF total = 11rb + 4rb = 15rb (preview menampilkan rinciannya).
- Nomor laporan tidak wajib bila hanya ada **satu** laporan terbuka; bila lebih, bot bertanya atau sebut cabang/nomornya (`laporan #191 tambah ...`).
- Kalimat bebas, mis. `ada orderan sf bakso ayam 10, 15rb`, `tambah dimsum 5 sf 25rb`.

**Cara cepat: `/tambah`** → bot mengirim template dalam kotak (tap untuk salin):
```
Tambah Barang Dibawa
Laporan : #200
Bakso Ayam :
Bakso Sapi :
...
Cash :
Qris :
SF :
```
Tempel di kolom chat, isi angkanya (yang kosong diabaikan), kirim → preview → ✅ Simpan. Template dibaca langsung oleh kode (tidak memakai kuota Gemini). Daftar produk otomatis: barang di laporan + produk lain di cabang yang sama. Bila ada beberapa laporan terbuka, bot mengirim satu template per laporan.

### 3. Laporan Pulang
```
Pulang. Sisa bakso ayam 10, dimsum 2, lainnya habis. Cash 150rb, qris 100rb, sf 200rb
```
- Bila ada lebih dari satu laporan belum pulang, sebut nomornya: `pulang #191 ...`
- Bila sebelumnya ada orderan tambahan (➕), pembayaran yang disebut saat pulang **ditambahkan** ke yang sudah tercatat. Bila ingin menulis total akhir, gunakan koreksi: `koreksi #191 sf jadi 200rb`.
- Tambah barang sekaligus: `pulang #191, tadi tambah dimsum 15 sisa 2, ...`
- Hasil: terjual, omset, selisih pembayaran, modal, gaji, untung kotor/bersih — otomatis masuk menu **Summary** & **Dashboard** POS.

### 4. Koreksi Laporan yang Sudah Pulang
```
koreksi #191 qris jadi 120rb, sisa bakso ayam 4
```
Omset, untung, dan data Summary dihitung ulang otomatis.

### 5. Hapus Laporan
```
hapus laporan #191
```
Stok dikembalikan; data Summary terkait ikut terhapus.

### 6. Tanya Data 📊
Angka **diambil langsung dari database POS** (bukan tebakan AI) — sumbernya sama dengan menu Summary.

**Data yang bisa ditanya**
| Data | Contoh pertanyaan |
|---|---|
| Omset / untung bersih / untung kotor | `untung bersih pleburan bulan ini` |
| Pembayaran Cash / QRIS / SF | `total qris minggu ini` |
| Modal, selisih pembayaran, jumlah laporan | `modal harian bulan lalu` |
| Produk terlaris / jumlah terjual | `produk terlaris bulan ini`, `berapa bakso ayam terjual minggu ini` |
| Stok produk (saat ini) | `stok bakso ayam`, `stok semua produk dapur ayam` |
| Gaji karyawan | `gaji karyawan bulan ini` |
| Daftar laporan | `laporan apa saja minggu ini` |
| Isi satu laporan | `isi laporan #191` |

**Periode**: hari ini · kemarin · minggu ini / lalu (Senin–Minggu) · bulan ini / lalu · tahun ini / lalu · 7 / 30 hari terakhir · tanggal tertentu (`28 november`) · bulan tertentu (`oktober`) · rentang bebas (`1–15 november`). Bila periode tidak disebut → **bulan ini** (ditandai di jawaban).

**Rincian & perbandingan**
| Kebutuhan | Contoh |
|---|---|
| Per cabang | `untung per cabang bulan ini`, `cabang mana paling laku?` |
| Antar cabang | `bandingkan pleburan dan indraprasta bulan ini` |
| Per hari | `omset per hari minggu ini` |
| Antar periode | `omset minggu ini vs minggu lalu`, `untung oktober dibanding september` |
| Naik/turun | `untung bulan ini naik atau turun?` (otomatis dibanding periode sebelumnya yang setara) |

Catatan:
- Laporan yang **belum pulang** belum dihitung (bot memberi tahu jumlahnya).
- "Bulan ini" dibandingkan dengan tanggal yang sama bulan lalu (mis. 1–29 Nov vs 1–29 Okt) agar adil.
- Gaji mengikuti perhitungan laporan pulang (20% total pembayaran + Rp5.000 per Rp100rb); menu Penggajian aplikasi menghitung dari omset, jadi bisa sedikit berbeda.

### 7. Pesan Suara 🎙️
Semua hal di atas (laporan, edit, koreksi, hapus, tanya data, ngobrol) bisa dikirim lewat **voice note**.
- Bot menampilkan **transkrip** dulu (🎙️ *"berangkat hari ini pleburan…"*) agar Anda tahu apa yang didengar.
- Laporan tetap lewat **preview + ✅ Simpan** — bila ada salah dengar, tekan ❌ Batal lalu ulangi/ketik.
- Ucapkan angka dengan jelas ("dua ratus", "tiga puluh dua ribu"); sebut nomor laporan ("laporan seratus sembilan puluh satu").
- Maksimal 5 menit per pesan suara. Satu pesan suara memakai 1 kuota Gemini tambahan.

### 8. Ngobrol Bebas 💬
Tanya apa saja seperti ke Gemini biasa: `ini hari apa?`, `siapa presiden Indonesia?`, `buatkan caption promo bakso`, `cara edit laporan berangkat gimana?`
- Fakta terkini dicari lewat **Google Search** (sumber ditampilkan).
- Bot ingat 10 tanya-jawab terakhir (lupa otomatis setelah 12 jam, atau `/reset`).
- Mode obrolan **tidak pernah menyebut angka penjualan** dan **tidak bisa mengubah data POS**.

### 8b. Kelola Stok Barang & Peringatan Stok 📦
`/tambahstok`, `/kurangstok`, `/editstok` → bot mengirim template berisi semua produk (urut seperti `/tambah`). Tap untuk salin, tempel, isi angka, kirim:
```
Tambah Stok Barang
Bakso Ayam (stok 250) : 50
Bakso Sapi (stok 120) :
Dimsum (stok 20) : 10
```
- Baris yang kosong diabaikan; boleh isi banyak produk sekaligus. Teks `(stok N)` diabaikan bot.
- **Tambah** = stok + angka · **Kurang** = stok − angka · **Edit** = stok diganti angka itu.
- Bot menampilkan preview `lama → baru` + ✅ Simpan / ❌ Batal (perubahan semua produk dalam 1 transaksi).
- **Beda cabang**: bila produk ada di lebih dari satu cabang, template punya baris `Cabang :`. Kosong → bot bertanya "Cabang mana?" (balas nama atau nomor).
- **Peringatan 🚨 stok akan habis** muncul di preview & pesan hasil simpan setiap ada perubahan stok (berangkat, tambah, koreksi, hapus, tambah/kurang/edit stok) bila stok akhir di bawah batas: Bakso Sapi 100 · Bakso Ayam 200 · Dimsum 15 · Tahu 15 · Pangsit 20 · Bowl Besar 30 · Bowl Kecil 30. `/cekstok` menampilkan semua yang menipis. Batas diubah di node Code `Siapkan Prompt AI` → `const STOK_MINIMUM` (di dalam kode lib).

### 9. Perintah
| Perintah | Fungsi |
|---|---|
| `/help` | Contoh format |
| `/berangkat` | Template laporan berangkat (Tanggal, Cabang, Karyawan, Hadir, Modal, produk) — tap untuk salin, isi, kirim |
| `/tambah` | Template tambah barang / orderan masuk (tap untuk salin, isi, kirim) |
| `/pulang` | Template laporan pulang per laporan terbuka (sisa tiap barang dibawa, Cash, Qris, SF, Dana Keluar) |
| `/cekstok` | Stok semua produk; yang di bawah batas minimum ditandai ⚠️ |
| `/tambahstok` | Template tambah stok (stok + jumlah) — tap untuk salin, isi, kirim |
| `/kurangstok` | Template kurang stok (stok − jumlah) |
| `/editstok` | Template ubah stok ke angka baru (angka akhir, bukan selisih) |
| `/status` | Laporan yang belum pulang, tampil lengkap seperti preview (barang dibawa, modal, nilai jual, modal produk, total pembayaran tercatat) |
| `/batal` | Batalkan laporan yang sedang ditanyakan / preview |
| `/reset` | Hapus riwayat obrolan |
| `ya` / `tidak` | Sama dengan tombol ✅ Simpan / ❌ Batal |

---

## BAGIAN C — Keamanan Data
- Penulisan ke POS **hanya** lewat preview + ✅ Simpan, dalam **1 transaksi** (error → rollback total).
- Bila laporan diubah dari aplikasi setelah preview dibuat, penyimpanan otomatis **ditolak**.
- Tanya data hanya menjalankan **SELECT** yang disusun oleh kode; AI tidak menulis SQL dan tidak menghitung angka.

Rumus (identik dengan aplikasi):
- Omset = Σ harga × terjual · Selisih = (Cash+QRIS+SF) − Omset
- Gaji = 20% × total bayar + 5.000 per 100rb (hanya bila karyawan hadir)
- Untung kotor = Omset − modal produk − modal harian
- Untung bersih = Untung kotor − Gaji + Selisih

---

## BAGIAN D — Troubleshooting
| Gejala | Penyebab / solusi |
|---|---|
| Bot diam | Workflow belum Publish / credential Telegram salah → cek menu **Executions** |
| Balasan dari bot lain | Credential Telegram di node Kirim… salah pilih |
| ⏳ "Terlalu banyak permintaan ke Gemini" | Kuota per menit habis — tunggu sesuai detik yang disebut bot, lalu kirim ulang |
| ⏳ "Kuota harian Gemini habis" | Pulih otomatis tiap hari ±14.00–15.00 WIB; atau aktifkan billing di Google AI Studio |
| "API key Gemini tidak valid" | Name credential harus `x-goog-api-key` dan API key benar |
| 🎙️ "suaranya kurang jelas" | Rekam ulang di tempat tenang atau ketik pesannya |
| "Gagal mengambil data" / "Gagal menyimpan" | Credential MySQL di node terkait; firewall server-testing (whitelist IP server n8n) |
| Pertanyaan terbaca salah (data ↔ obrolan ↔ laporan) | Kirim contoh pesannya untuk perbaikan prompt |
| Kuota Google Search habis | Tunggu reset harian, atau hapus baris `tools` di node *Siapkan Chat* |
| Ganti model AI | Ubah nama model di URL node `Gemini…` |

### Tentang kuota Gemini (versi ini)
- **Tanpa retry berulang**: bila kena batas (429) / server sibuk, bot langsung mencoba **model cadangan 1×**, lalu memberi pesan yang jelas — kuota tidak terbuang.
- Pembaca pesan memakai **gemini-2.5-flash-lite** (kuota gratis lebih longgar); obrolan & transkripsi memakai **gemini-2.5-flash**; keduanya saling menjadi cadangan.
- `/status`, `/help`, `/batal`, `/reset`, dan tombol ✅/❌ **tidak memakai Gemini**.
- Pemakaian per pesan: teks = 1 panggilan (obrolan = 2); pesan suara = +1.
