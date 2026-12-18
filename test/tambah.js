// Test logika fitur "tambah" (pesanan masuk di tengah jualan, mis. ShopeeFood) tanpa database.
// Jalankan: node test/tambah.js
const fs = require('fs');
eval(fs.readFileSync(__dirname + '/../src/lib.js', 'utf8').replace(/^const /gm, 'var '));

let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('  ❌', m); } else console.log('  ✅', m); };
const base = { tanggal: null, shift_id: null, employee_id: null, tanpa_karyawan: null, is_karyawan_hadir: null, modal_harian: null, dana_keluar: null, catatan_dana_keluar: null, cash: null, qris: null, sf: null, laporan_id: null, items: [], tidak_dikenali: [] };
const P = o => JSON.parse(JSON.stringify({ ...base, ...o }));
const show = r => console.log(plain(r.preview || r.pesan).split('\n').map(l => '     ' + l).join('\n'));

// produk: 1 Bakso Ayam (harga 1500), 2 Bakso Sapi (harga 2000)
const mkDb = (laporan) => bacaDb({
  products: JSON.stringify([
    { id: 1, nama: 'Bakso Ayam', kategori: 'Bakso', cabang: 'Laper.in', harga: 1500, harga_beli: 500, stok: 100 },
    { id: 2, nama: 'Bakso Sapi', kategori: 'Bakso', cabang: 'Laper.in', harga: 2000, harga_beli: 800, stok: 100 },
  ]),
  shifts: JSON.stringify([{ id: 1, nama: 'Pleburan', cabang: 'Laper.in' }, { id: 2, nama: 'Indraprasta', cabang: 'Laper.in' }]),
  employees: JSON.stringify([]),
  admin_id: 1,
  laporan: JSON.stringify(laporan),
});
const lapOpen = (o = {}) => ({ id: 200, tanggal: '2026-12-05', shift_id: 1, employee_id: null, is_karyawan_hadir: 0, status: 'submitted_by_admin', cash: 0, qris: 0, sf: 0, modal_harian: 30000, dana_keluar: 0, updated_at: '2026-12-05 01:00:00', sale_id: null,
  items: [{ id: 11, product_id: 1, qty_bawa: 10, qty_sisa: 0 }, { id: 12, product_id: 2, qty_bawa: 10, qty_sisa: 0 }], ...o });

console.log('TEST A: "laporan hari ini tambah bakso sapi 6 shopeefood 11 ribu" (1 laporan terbuka → otomatis)');
let afterTambah;
{
  const db = mkDb([lapOpen()]);
  const r = hitung(P({ aksi: 'tambah', tanggal: '2026-12-05', sf: 11000, items: [{ product_id: 2, tambah_bawa: 6 }] }), db);
  ok(r.status === 'ok' && r.aksi === 'tambah', 'status ok, aksi tambah');
  show(r);
  ok(r.sql.some(s => /UPDATE laporan_pulang_items SET qty_bawa = 16, qty_sisa = 0, .*WHERE id = 12$/.test(s)), 'bakso sapi bawa 10 → 16');
  ok(r.sql.some(s => /UPDATE products SET stok = stok \+ -6, .*WHERE id = 2$/.test(s)), 'stok bakso sapi berkurang 6');
  ok(!r.sql.some(s => /WHERE id = 1$/.test(s) && /products/.test(s)), 'stok bakso ayam tidak berubah');
  ok(r.sql.some(s => /UPDATE laporan_pulang SET .*sf = 11000, total_pembayaran = 11000.*status = 'submitted_by_admin'/.test(s)), 'SF 11rb tercatat, laporan tetap belum pulang');
  ok(!r.sql.some(s => /sales/.test(s)), 'belum membuat data sales');
  afterTambah = lapOpen({ sf: 11000, items: [{ id: 11, product_id: 1, qty_bawa: 10, qty_sisa: 0 }, { id: 12, product_id: 2, qty_bawa: 16, qty_sisa: 0 }] });
}

console.log('TEST B: tambah kedua (SF 5rb lagi) → dijumlahkan jadi 16rb');
{
  const r = hitung(P({ aksi: 'tambah', sf: 5000, items: [{ product_id: 1, tambah_bawa: 2 }] }), mkDb([afterTambah]));
  ok(r.status === 'ok', 'status ok');
  ok(r.sql.some(s => /UPDATE laporan_pulang SET .*sf = 16000/.test(s)), 'SF 11rb + 5rb = 16rb');
}

console.log('TEST C: pulang "sisa bakso sapi 5, ayam habis, cash 20rb qris 0 sf 4rb" → SF tercatat + saat pulang');
{
  const r = hitung(P({ aksi: 'pulang', cash: 20000, qris: 0, sf: 4000, items: [{ product_id: 2, qty_sisa: 5 }, { product_id: 1, qty_sisa: 0 }] }), mkDb([afterTambah]));
  ok(r.status === 'ok' && r.aksi === 'pulang', 'status ok pulang');
  show(r);
  ok(/terjual 11/.test(plain(r.preview)), 'bakso sapi terjual 16 - 5 = 11');
  ok(r.sql.some(s => /UPDATE laporan_pulang SET .*cash = 20000, qris = 0, sf = 15000, total_pembayaran = 35000.*status = 'completed'/.test(s)), 'SF = 11rb + 4rb = 15rb, total 35rb');
  // omset = 10*1500 + 11*2000 = 37000
  ok(r.sql.some(s => /INSERT INTO sales .*omset_penjualan = 37000/.test(s)), 'omset 37.000');
}

console.log('TEST D: pulang tanpa menyebut SF → ditanya, dengan info SF tercatat');
{
  const r = hitung(P({ aksi: 'pulang', cash: 20000, qris: 0, items: [{ product_id: 2, qty_sisa: 5 }, { product_id: 1, qty_sisa: 0 }] }), mkDb([afterTambah]));
  ok(r.status === 'tanya' && /sudah tercatat Rp 11\.000/.test(plain(r.pesan)), 'bertanya SF sambil info tercatat 11rb');
}

console.log('TEST E: 2 laporan terbuka, tidak sebut nomor → bot bertanya pilih yang mana');
{
  const r = hitung(P({ aksi: 'tambah', tanggal: '2026-12-05', sf: 11000, items: [{ product_id: 2, tambah_bawa: 6 }] }), mkDb([lapOpen(), lapOpen({ id: 201, shift_id: 2 })]));
  ok(r.status === 'tanya' && /#200/.test(r.pesan) && /#201/.test(r.pesan), 'menampilkan pilihan #200 & #201');
}

console.log('TEST F: 2 laporan terbuka, sebut cabang → langsung terpilih');
{
  const r = hitung(P({ aksi: 'tambah', shift_id: 2, items: [{ product_id: 2, tambah_bawa: 6 }] }), mkDb([lapOpen(), lapOpen({ id: 201, shift_id: 2 })]));
  ok(r.status === 'ok' && /#201/.test(r.preview), 'laporan #201 (Indraprasta) dipilih');
}

console.log('TEST G: produk baru yang belum dibawa → ditambahkan sebagai barang baru');
{
  const db = mkDb([lapOpen({ items: [{ id: 11, product_id: 1, qty_bawa: 10, qty_sisa: 0 }] })]);
  const r = hitung(P({ aksi: 'tambah', items: [{ product_id: 2, qty_bawa: 6 }] }), db);
  ok(r.status === 'ok' && r.sql.some(s => /INSERT INTO laporan_pulang_items .*\(200, 2, 6, 0,/.test(s)), 'insert item baru bakso sapi 6');
}

console.log('TEST H: tidak ada laporan terbuka → pesan jelas');
{
  const r = hitung(P({ aksi: 'tambah', items: [{ product_id: 2, tambah_bawa: 6 }] }), mkDb([lapOpen({ status: 'completed' })]));
  ok(r.status === 'error' && /tidak ada laporan berangkat yang masih terbuka/i.test(r.pesan), 'error: tidak ada laporan terbuka');
}

console.log('TEST I: koreksi laporan terbuka tidak menghapus SF tercatat');
{
  const r = hitung(P({ aksi: 'koreksi', laporan_id: 200, modal_harian: 40000 }), mkDb([afterTambah]));
  ok(r.status === 'ok' && r.sql.some(s => /UPDATE laporan_pulang SET .*sf = 11000/.test(s)), 'SF 11rb tetap');
}

console.log('TEST J: pulang laporan tanpa tambahan (regresi) → angka sama seperti sebelumnya');
{
  const r = hitung(P({ aksi: 'pulang', cash: 10000, qris: 5000, sf: 3000, items: [{ product_id: 1, qty_sisa: 0 }, { product_id: 2, qty_sisa: 0 }] }), mkDb([lapOpen()]));
  ok(r.status === 'ok' && r.sql.some(s => /cash = 10000, qris = 5000, sf = 3000, total_pembayaran = 18000/.test(s)), 'pembayaran apa adanya');
  ok(!/tercatat/.test(plain(r.preview)), 'tidak ada teks "tercatat"');
}

console.log('TEST K: preview berangkat berisi ringkasan');
{
  const r = hitung(P({ aksi: 'berangkat', tanggal: '2026-12-05', shift_id: 1, modal_harian: 30000, items: [{ product_id: 1, qty_bawa: 10 }, { product_id: 2, qty_bawa: 10 }] }), mkDb([]));
  ok(r.status === 'ok', 'status ok');
  show(r);
  const t = plain(r.preview);
  ok(/Nilai jual \(barang dibawa\): Rp 35\.000/.test(t), 'nilai jual 35.000 (10×1500 + 10×2000)');
  ok(/Modal produk \(barang dibawa\): Rp 13\.000/.test(t), 'modal produk 13.000 (10×500 + 10×800)');
  ok(/Total pembayaran: Rp 0/.test(t), 'total pembayaran 0');
  ok(/Selisih pembayaran: dihitung saat pulang/.test(t), 'selisih: dihitung saat pulang');
}

console.log('TEST L: preview tambah berisi ringkasan dengan pembayaran tercatat');
{
  const r = hitung(P({ aksi: 'tambah', sf: 11000, items: [{ product_id: 2, tambah_bawa: 6 }] }), mkDb([lapOpen()]));
  const t = plain(r.preview);
  ok(/Nilai jual \(barang dibawa\): Rp 47\.000/.test(t), 'nilai jual 47.000 (10×1500 + 16×2000)');
  ok(/Modal produk \(barang dibawa\): Rp 17\.800/.test(t), 'modal produk 17.800');
  ok(/Total pembayaran: Rp 11\.000 \(Cash Rp 0 · QRIS Rp 0 · SF Rp 11\.000\)/.test(t), 'total pembayaran 11.000 + rincian');
}

console.log('TEST M: preview pulang berisi nilai jual, total pembayaran, selisih, modal produk');
{
  const r = hitung(P({ aksi: 'pulang', cash: 20000, qris: 0, sf: 4000, items: [{ product_id: 2, qty_sisa: 5 }, { product_id: 1, qty_sisa: 0 }] }), mkDb([afterTambah]));
  const t = plain(r.preview);
  ok(/Nilai jual \(barang dibawa\): Rp 47\.000/.test(t), 'nilai jual 47.000');
  ok(/Total pembayaran: Rp 35\.000/.test(t), 'total pembayaran 35.000');
  ok(/Selisih pembayaran: -Rp 2\.000/.test(t), 'selisih -2.000');
  ok(/Modal produk \(terjual\): Rp 13\.800/.test(t), 'modal produk terjual 13.800');
}

console.log('TEST N: /status menampilkan laporan seperti preview');
{
  const db = mkDb([afterTambah, lapOpen({ id: 201, shift_id: 2, items: [{ id: 21, product_id: 1, qty_bawa: 5, qty_sisa: 0 }] }), lapOpen({ id: 199, status: 'completed' })]);
  const open = db.laporan.filter(l => l.status !== 'completed');
  const t = plain(open.map(l => tampilLaporanTerbuka(l, db)).join('\n\n━━━━━━━━━━\n\n'));
  console.log(t.split('\n').map(l => '     ' + l).join('\n'));
  ok(/LAPORAN #201/.test(t) && /LAPORAN #200/.test(t) && !/#199/.test(t), 'hanya laporan terbuka (#201, #200)');
  ok(/Bakso Sapi — 16 × Rp 2\.000 = Rp 32\.000/.test(t), 'rincian barang #200');
  ok(/Total pembayaran: Rp 11\.000/.test(t), 'pembayaran tercatat #200');
  ok((t.match(/Nilai jual/g) || []).length === 2, 'ringkasan per laporan');
}

console.log('TEST O: /tambah → template dari barang laporan + produk cabang');
{
  const db = mkDb([lapOpen({ items: [{ id: 12, product_id: 2, qty_bawa: 10, qty_sisa: 0 }] })]);
  const t = templateTambah(db);
  console.log(plain(t).split('\n').map(l => '     ' + l).join('\n'));
  ok(/<pre>Tambah Barang Dibawa\nLaporan : #200\nBakso Ayam :\nBakso Sapi :\nCash :\nQris :\nSF :<\/pre>/.test(t), 'urutan sesuai URUTAN_TAMBAH, lalu Cash/Qris/SF');
  ok(/Tidak ada laporan berangkat/.test(templateTambah(mkDb([lapOpen({ status: 'completed' })]))), 'tanpa laporan terbuka → pesan');
  const t2 = templateTambah(mkDb([lapOpen(), lapOpen({ id: 201, shift_id: 2 })]));
  ok((t2.match(/<pre>/g) || []).length === 2 && /#201 — Indraprasta/.test(t2), '2 laporan terbuka → 2 template berlabel');
}

console.log('TEST P: template terisi → plan tambah');
{
  const db = mkDb([lapOpen()]);
  const r = bacaTemplateTambah('Tambah Barang Dibawa\nLaporan : #200\nBakso Sapi : 6\nBakso Ayam :\nCash :\nQris : 0\nSF : 11rb', db);
  ok(r && r.salah.length === 0, 'terbaca tanpa error');
  ok(r.plan.laporan_id === 200 && r.plan.items.length === 1 && r.plan.items[0].product_id === 2 && r.plan.items[0].tambah_bawa === 6, 'bakso sapi +6, laporan #200');
  ok(r.plan.sf === 11000 && r.plan.cash === null && r.plan.qris === null, 'SF 11rb, cash/qris kosong diabaikan');
  const h = prosesPlan(r.plan, db, {});
  ok(h.token && /TAMBAH BARANG LAPORAN #200/.test(h.text) && /Bawa Bakso Sapi: 10 → 16/.test(plain(h.text)), 'preview tambah + token tombol');
  ok(bacaTemplateTambah('tambah bakso sapi 6', db) === null, 'kalimat biasa bukan template (tetap ke Gemini)');
  ok(parseUang('11.000') === 11000 && parseUang('1,5jt') === 1500000 && parseUang('Rp 25k') === 25000 && parseUang('12500') === 12500, 'format uang beragam');
  const bad = bacaTemplateTambah('Tambah Barang Dibawa\nBakso Sapi : enam\nSF : sebelas', db);
  ok(bad.salah.length === 2, 'isian bukan angka → dilaporkan');
  const unk = bacaTemplateTambah('Tambah Barang Dibawa\nCireng : 5', db);
  ok(unk.plan.tidak_dikenali[0] === 'Cireng', 'produk tak dikenal → ditanyakan');
}


console.log('TEST Q: /berangkat → template & isi → preview berangkat');
{
  const db = mkDb([]);
  const t = templateBerangkat(db);
  console.log(plain(t).split('\n').map(l => '     ' + l).join('\n'));
  ok(/<pre>Laporan Berangkat\nTanggal : hari ini\nCabang :\nModal :\nBakso Ayam :\nBakso Sapi :<\/pre>/.test(t), 'template berangkat (tanpa karyawan karena master kosong)');
  const r = bacaTemplate('Laporan Berangkat\nTanggal : 7-12-2026\nCabang : pleburan\nModal : 32rb\nBakso Ayam : 200\nBakso Sapi :', db);
  ok(r && r.aksi === 'berangkat' && r.salah.length === 0, 'terbaca sebagai berangkat');
  ok(r.plan.tanggal === '2026-12-07' && r.plan.shift_id === 1 && r.plan.modal_harian === 32000, 'tanggal, cabang, modal');
  ok(r.plan.items.length === 1 && r.plan.items[0].qty_bawa === 200, 'hanya bakso ayam 200');
  const h = prosesPlan(r.plan, db, {});
  ok(h.token && /LAPORAN BERANGKAT/.test(h.text), 'preview berangkat + token');
  const hi = bacaTemplate('Laporan Berangkat\nTanggal : hari ini\nCabang : Pleburan\nModal : 0\nBakso Ayam : 5', db);
  ok(/^\d{4}-\d{2}-\d{2}$/.test(hi.plan.tanggal), '"hari ini" → tanggal WIB');
  const bad = bacaTemplate('Laporan Berangkat\nTanggal : besok lusa\nCabang : Semarang\nModal : banyak\nBakso Ayam : 5', db);
  ok(bad.salah.length === 3, 'tanggal/cabang/modal salah → dilaporkan');
  const kurang = prosesPlan(bacaTemplate('Laporan Berangkat\nCabang : Pleburan\nBakso Ayam : 5', db).plan, db, {});
  ok(!kurang.token && /Tanggal/.test(kurang.text) && /Modal/.test(kurang.text), 'tanggal & modal kosong → ditanya');
  ok(bacaTemplate('laporan berangkat hari ini pleburan', db) === null, 'kalimat biasa tetap ke Gemini');
}

console.log('TEST R: /pulang → template & isi → preview pulang');
{
  const db = mkDb([lapOpen({ sf: 11000 })]);
  const t = templatePulang(db);
  console.log(plain(t).split('\n').map(l => '     ' + l).join('\n'));
  ok(/<pre>Laporan Pulang\nLaporan : #200\nBakso Ayam \(bawa 10\) :\nBakso Sapi \(bawa 10\) :\nCash :\nQris :\nSF :\nDana Keluar :\nKet Dana Keluar :<\/pre>/.test(t), 'template pulang berisi barang dibawa');
  ok(/Sudah tercatat: SF Rp 11.000/.test(t), 'info SF tercatat');
  const r = bacaTemplate('Laporan Pulang\nLaporan : #200\nBakso Ayam (bawa 10) : habis\nBakso Sapi (bawa 10) : 5\nCash : 20rb\nQris : 0\nSF : 4rb\nDana Keluar : 5rb\nKet Dana Keluar : parkir', db);
  ok(r && r.aksi === 'pulang' && r.salah.length === 0, 'terbaca sebagai pulang');
  ok(r.plan.items.find(i => i.product_id === 1).qty_sisa === 0 && r.plan.items.find(i => i.product_id === 2).qty_sisa === 5, 'sisa ayam 0 (habis), sapi 5');
  ok(r.plan.cash === 20000 && r.plan.qris === 0 && r.plan.sf === 4000 && r.plan.dana_keluar === 5000 && r.plan.catatan_dana_keluar === 'parkir', 'pembayaran & dana keluar');
  const h = prosesPlan(r.plan, db, {});
  ok(h.token && /PULANG/.test(h.text), 'preview pulang + token');
  const st = {};
  const k = prosesPlan(bacaTemplate('Laporan Pulang\nLaporan : #200\nBakso Ayam (bawa 10) : 2\nCash : 10rb', db).plan, db, st);
  ok(!k.token && /Bakso Sapi/.test(k.text) && /QRIS/.test(k.text) && st.draft, 'sisa & pembayaran kosong → ditanya (draft)');
  ok(templatePulang(mkDb([])).startsWith('⚠️'), 'tanpa laporan terbuka → pesan');
}

console.log(fail ? `\n${fail} TEST GAGAL` : '\nSEMUA TEST LULUS');
process.exit(fail ? 1 : 0);
