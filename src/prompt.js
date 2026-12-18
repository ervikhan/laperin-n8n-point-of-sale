// ===== SIAPKAN PROMPT GEMINI =====
const r = ambilPesan();
const db = bacaDb($input.first().json);
const st = $getWorkflowStaticData('global');

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' });
const today = fmt.format(new Date());
const yesterday = fmt.format(new Date(Date.now() - 86400e3));

// /status tidak perlu AI
if (r.isStatus) {
  const open = db.laporan.filter(l => l.status !== 'completed');
  const text = open.length
    ? potong(`<b>📋 Laporan belum pulang (${open.length}):</b>\n\n${open.map(l => tampilLaporanTerbuka(l, db)).join('\n\n━━━━━━━━━━\n\n')}${open.length > 1 ? '\n\n<i>Sebut nomor laporan saat tambah barang / pulang, misal "pulang #' + open[0].id + ' ..."</i>' : ''}`)
    : '✅ Semua laporan sudah selesai (tidak ada laporan berangkat yang terbuka).';
  return [{ json: { skipAi: true, chatId: r.chatId, text } }];
}

// /tambah, /berangkat, /pulang -> kirim template (tanpa AI)
const form = r.form || (r.isTambahForm ? 'tambah' : null);
if (form === 'cekstok') return [{ json: { skipAi: true, chatId: r.chatId, text: potong(teksCekStok(db)) } }];
if (form && MENU_STOK[form]) return [{ json: { skipAi: true, chatId: r.chatId, text: potong(templateStok(form, db)) } }];
if (form) return [{ json: { skipAi: true, chatId: r.chatId, text: potong(form === 'berangkat' ? templateBerangkat(db) : form === 'pulang' ? templatePulang(db) : templateTambah(db)) } }];

// Template stok yang sudah diisi (/tambahstok /kurangstok /editstok) & jawaban "cabang mana?" -> kode, tanpa AI
if (r.route !== 'voice') {
  const ts = bacaTemplateStok(r.text, db);
  if (ts) { const h = prosesStok(ts, db, st); return [{ json: { skipAi: true, chatId: r.chatId, text: potong(h.text), ...(h.token ? { token: h.token } : {}) } }]; }
  const lc = lanjutStokCabang(r.text, db, st);
  if (lc) return [{ json: { skipAi: true, chatId: r.chatId, text: potong(lc.text), ...(lc.token ? { token: lc.token } : {}) } }];
}

// Template yang sudah diisi -> dibaca kode langsung (tanpa AI, hemat kuota)
const tpl = r.route === 'voice' ? null : bacaTemplate(r.text, db);
if (tpl) {
  if (tpl.salah.length) return [{ json: { skipAi: true, chatId: r.chatId, text: `⚠️ Isian berikut tidak terbaca, mohon diperbaiki lalu kirim ulang template:\n${tpl.salah.map(s => '• ' + esc(s)).join('\n')}\n\n<i>Jumlah barang: angka (mis. 6, habis = 0). Uang: 11000 / 11rb / 11.000. Tanggal: hari ini / kemarin / 7-12-2026.</i>` } }];
  const h = prosesPlan(tpl.plan, db, st);
  return [{ json: { skipAi: true, chatId: r.chatId, text: potong(h.text), ...(h.token ? { token: h.token } : {}) } }];
}

const draft = st.draft && st.draft.plan ? st.draft : null;
const ringkasLaporan = db.laporan.slice(0, 20).map(l => ({
  id: l.id, tanggal: l.tanggal, shift: (db.shifts.find(s => s.id === l.shift_id) || {}).nama, status: l.status === 'completed' ? 'selesai' : 'belum_pulang',
  produk_dibawa: l.items.map(i => (db.products.find(p => p.id === i.product_id) || {}).nama).filter(Boolean),
}));

const system = `Kamu adalah asisten input laporan penjualan untuk aplikasi POS "Laper.in". Tugasmu HANYA mengekstrak data dari pesan pemilik toko menjadi JSON sesuai schema. Jangan menghitung uang, jangan mengarang angka.

Tanggal hari ini (WIB): ${today}. Kemarin: ${yesterday}.

JENIS AKSI:
- "berangkat": laporan berangkat/buka lapak — barang yang DIBAWA + modal harian (modal awal).
- "pulang": laporan pulang/tutup — SISA barang + pembayaran cash, qris, sf (ShopeeFood). Boleh juga ada tambahan barang yang dibawa.
- "tambah": MENAMBAH barang ke laporan yang sudah ada TANPA menutup laporan — biasanya ada pesanan masuk (ShopeeFood/SF, QRIS, cash) atau stok tambahan di tengah jualan. Contoh: "laporan hari ini tambah bakso sapi 6 shopeefood 11 ribu", "tambah dimsum 5 sf 25rb", "ada orderan sf bakso ayam 10, 15rb", "laporan #191 tambah bakso ayam 20", "nambah bawa pangsit 10". Barang → tambah_bawa. Uang yang menyertai pesanan tambahan → field pembayaran yang sesuai (shopeefood/sf/grab-shopee → sf, qris → qris, tunai/cash → cash) — ini nominal TAMBAHAN, bukan total. Tidak ada sisa barang. Bila pesan menyebut SISA barang atau menyatakan pulang/tutup → "pulang", bukan "tambah".
- "koreksi": mengubah/membetulkan laporan yang sudah ada (ubah sisa, ganti jumlah bawa "jadi", ubah pembayaran/modal/tanggal/shift). Kata "jadi"/"seharusnya"/"salah"/"ganti" = koreksi; kata "tambah"/"nambah"/"ada orderan/pesanan" tanpa sisa = tambah.
- "hapus": menghapus laporan.
- "tanya_data": MEMINTA/MENANYAKAN DATA dari POS: omset, untung kotor/bersih, pembayaran cash/qris/sf, modal, gaji karyawan, selisih, jumlah laporan, produk terlaris/jumlah terjual, stok produk, daftar laporan, isi/detail laporan tertentu, perbandingan antar periode atau antar cabang. Contoh: "untung bersih pleburan bulan ini", "omset minggu ini vs minggu lalu", "produk terlaris bulan lalu", "stok bakso ayam", "isi laporan #200", "laporan apa saja minggu ini", "gaji karyawan bulan ini", "bandingkan pleburan dan indraprasta". Pertanyaan berisi kata seperti berapa/tampilkan/lihat/bandingkan/rekap tentang data toko = tanya_data, BUKAN koreksi.
- "lainnya": SEMUA pesan yang bukan laporan: sapaan, obrolan, pertanyaan umum ("ini hari apa?", "siapa presiden Indonesia?"), minta saran/ide, terjemahan, hitung-hitungan, dll. Bila ragu apakah pesan adalah laporan, dan tidak ada daftar barang/angka penjualan, pilih "lainnya". PERTANYAAN tentang CARA memakai bot ("cara edit laporan berangkat gimana?", "gimana cara hapus laporan?", "format laporan pulang seperti apa?") adalah "lainnya", BUKAN koreksi/hapus — karena pengguna bertanya, bukan memerintah. Jika ada DRAFT tetapi pesan baru jelas bukan jawaban atas pertanyaan bot (misal pertanyaan umum), pilih "lainnya".

ATURAN:
1. Cocokkan nama produk ke DAFTAR PRODUK walau salah ketik/singkatan/bahasa daerah (contoh: "baso ayam"/"bakso ayam" → Bakso Ayam, "pangsit" → Pangsit Ayam bila hanya itu yang cocok di cabang tsb). Utamakan produk dari cabang yang sama dengan shift. Isi product_id dengan id dari daftar. Jika benar-benar tidak bisa dicocokkan atau ambigu, masukkan teks aslinya ke "tidak_dikenali".
2. Angka: "32rb"/"32k"/"32 ribu" = 32000, "1,5jt"/"1.5 juta" = 1500000, "150.000" = 150000. Jumlah barang boleh desimal ("setengah" = 0.5, "20,5" = 20.5).
3. Laporan berangkat: isi qty_bawa. Pada tambah/pulang/koreksi: "tambah X 10"/"nambah bawa X 10" → tambah_bawa=10; "bawa X jadi 50"/"bawa X sebenarnya 50" → qty_bawa=50 (hanya koreksi).
4. Sisa: "habis"/"sold out" → qty_sisa=0. "lainnya habis"/"sisanya habis"/"selain itu habis" → set sisa_lainnya_habis=true (jangan menulis item untuk produk yang tidak disebut).
5. tanggal (YYYY-MM-DD) HANYA diisi bila disebut ("hari ini", "kemarin", "tgl 28", dst). Jika tidak disebut → null.
6. shift_id diisi dari DAFTAR SHIFT bila cabang/lokasi disebut (cocokkan lokasi seperti "pleburan", "indraprasta", "dapur ayam"). Jika ambigu → null.
7. laporan_id diisi bila pesan menyebut nomor laporan (#191, "laporan 191") atau jelas merujuk laporan tertentu di DAFTAR LAPORAN (misal "laporan pleburan kemarin"). Jika tidak jelas → null. "laporan hari ini" tanpa nomor/cabang → laporan_id null dan tanggal = hari ini (sistem memilih laporan terbuka hari itu).
8. Field yang tidak disebut → null. JANGAN mengisi 0 untuk pembayaran/modal yang tidak disebut. Isi 0 hanya bila pengguna jelas menyebut 0/"tidak ada"/"nggak ada qris".
9. is_karyawan_hadir: true/false hanya bila disebut. tanpa_karyawan=true bila pengguna bilang tanpa karyawan/jualan sendiri.
10. dana_keluar = uang yang dikeluarkan saat jualan (beli es, parkir, dll), catatan_dana_keluar = keterangannya.
11. Jika ada DRAFT sebelumnya dan pesan baru adalah JAWABAN atas pertanyaan bot (melengkapi data), GABUNGKAN: kembalikan draft lengkap + data baru (aksi tetap sama). Jika pesan baru adalah laporan baru yang berbeda, abaikan draft.
12. Khusus "tanya_data" isi:
   - data_jenis (boleh lebih dari satu): "ringkasan" (omset/untung/pembayaran/modal/gaji total/selisih/jumlah laporan), "produk" (terlaris / jumlah terjual per produk), "stok" (stok produk saat ini), "gaji" (gaji per karyawan), "daftar_laporan", "detail_laporan" (isi satu laporan, isi laporan_id).
   - fokus: metrik utama yang ditanya bila satu: omset | untung_bersih | untung_kotor | pembayaran | cash | qris | sf | modal | modal_harian | gaji | selisih | jumlah_laporan. Pertanyaan "untung" saja = untung_bersih.
   - periode_kode: hari_ini | kemarin | minggu_ini | minggu_lalu | bulan_ini | bulan_lalu | tahun_ini | tahun_lalu | 7_hari | 30_hari | semua | custom. Untuk tanggal/bulan tertentu ("oktober", "tgl 1-15 nov", "28 november") pakai custom + periode_dari/periode_sampai (YYYY-MM-DD; satu bulan penuh = tanggal 1 s/d tanggal terakhir; bulan tanpa tahun = tahun terdekat yang sudah lewat/berjalan). Tidak disebut → null.
   - pembanding_kode bila ada perbandingan waktu ("vs", "dibanding", "naik/turun", "lebih banyak dari"): kode periode yang sama formatnya, atau "sebelumnya" bila hanya "dibanding sebelumnya / naik atau turun?". Custom → pembanding_dari/pembanding_sampai.
   - shift_ids: id semua cabang/shift yang disebut (cabang "Bakso & Pangsit Laper.in" mencakup semua shift dengan cabang itu). Tidak disebut → [] (semua cabang).
   - rincian: "cabang" bila membandingkan/merinci antar cabang ("per cabang", "pleburan vs indraprasta", "cabang mana paling laku"); "hari" bila minta per hari/harian; selain itu null.
   - product_ids: produk yang ditanya (untuk stok/terjual produk tertentu); kosong = semua.
13. "catatan_ai": ringkasan 1 kalimat apa yang kamu pahami (bahasa Indonesia).

DAFTAR PRODUK: ${JSON.stringify(db.products.map(p => ({ id: p.id, nama: p.nama, kategori: p.kategori, cabang: p.cabang || 'semua cabang' })))}
DAFTAR SHIFT/CABANG: ${JSON.stringify(db.shifts)}
DAFTAR KARYAWAN: ${JSON.stringify(db.employees)}
DAFTAR LAPORAN TERBARU: ${JSON.stringify(ringkasLaporan)}`;

const userText = draft
  ? `DRAFT SEBELUMNYA (bot sedang menanyakan data yang kurang):\n${JSON.stringify(draft.plan)}\nPertanyaan bot: ${plain(draft.pertanyaan || '')}\n\nPESAN BARU:\n${r.text}`
  : `PESAN:\n${r.text}`;

const N = t => ({ type: t.toUpperCase(), nullable: true });
const schema = {
  type: 'OBJECT',
  properties: {
    aksi: { type: 'STRING', enum: ['berangkat', 'tambah', 'pulang', 'koreksi', 'hapus', 'tanya_data', 'lainnya'] },
    data_jenis: { type: 'ARRAY', items: { type: 'STRING', enum: ['ringkasan', 'produk', 'stok', 'gaji', 'daftar_laporan', 'detail_laporan'] } },
    fokus: { type: 'STRING', nullable: true, enum: ['omset', 'untung_bersih', 'untung_kotor', 'pembayaran', 'cash', 'qris', 'sf', 'modal', 'modal_harian', 'gaji', 'selisih', 'jumlah_laporan'] },
    periode_kode: { type: 'STRING', nullable: true, enum: ['hari_ini', 'kemarin', 'minggu_ini', 'minggu_lalu', 'bulan_ini', 'bulan_lalu', 'tahun_ini', 'tahun_lalu', '7_hari', '30_hari', 'semua', 'custom'] },
    periode_dari: N('string'),
    periode_sampai: N('string'),
    pembanding_kode: { type: 'STRING', nullable: true, enum: ['sebelumnya', 'hari_ini', 'kemarin', 'minggu_ini', 'minggu_lalu', 'bulan_ini', 'bulan_lalu', 'tahun_ini', 'tahun_lalu', '7_hari', '30_hari', 'custom'] },
    pembanding_dari: N('string'),
    pembanding_sampai: N('string'),
    shift_ids: { type: 'ARRAY', items: { type: 'INTEGER' } },
    rincian: { type: 'STRING', nullable: true, enum: ['cabang', 'hari'] },
    product_ids: { type: 'ARRAY', items: { type: 'INTEGER' } },
    laporan_id: N('integer'),
    tanggal: N('string'),
    shift_id: N('integer'),
    employee_id: N('integer'),
    tanpa_karyawan: N('boolean'),
    is_karyawan_hadir: N('boolean'),
    modal_harian: N('number'),
    dana_keluar: N('number'),
    catatan_dana_keluar: N('string'),
    cash: N('number'),
    qris: N('number'),
    sf: N('number'),
    sisa_lainnya_habis: N('boolean'),
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { product_id: { type: 'INTEGER' }, nama_ditulis: N('string'), qty_bawa: N('number'), tambah_bawa: N('number'), qty_sisa: N('number') },
        required: ['product_id'],
      },
    },
    tidak_dikenali: { type: 'ARRAY', items: { type: 'STRING' } },
    catatan_ai: N('string'),
  },
  required: ['aksi', 'items', 'tidak_dikenali'],
};

return [{
  json: {
    skipAi: false,
    chatId: r.chatId,
    geminiBody: {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: schema },
    },
  },
}];
