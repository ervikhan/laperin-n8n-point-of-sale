// Test lokal: jalankan hitung() lalu eksekusi SQL di MySQL lokal (salinan data), cek hasil.
const fs = require('fs');
const { execFileSync } = require('child_process');
eval(fs.readFileSync(__dirname + '/../src/lib.js', 'utf8').replace(/^const /gm, 'var ').replace(/^function /gm, 'function '));
const MASTER = fs.readFileSync(__dirname + '/../master.sql', 'utf8');
const my = (sql, json = false) => execFileSync('mysql', ['-S', '/tmp/lpmysql/s.sock', '-uroot', 'laperin_pos', '-N', '-B', '--raw'], { input: sql }).toString();
function loadDb() {
  const out = my(MASTER).trim().split('\t');
  return bacaDb({ products: out[0], shifts: out[1], employees: out[2], admin_id: out[3], laporan: out[4] });
}
function runTx(sqls) {
  const body = 'START TRANSACTION;\n' + sqls.join(';\n') + ';\nCOMMIT;';
  return my(body);
}
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('  ❌', m); } else console.log('  ✅', m); };
const stok = id => Number(my(`SELECT stok FROM products WHERE id=${id}`).trim());
const base = { tanggal: null, shift_id: null, employee_id: null, tanpa_karyawan: null, is_karyawan_hadir: null, modal_harian: null, dana_keluar: null, catatan_dana_keluar: null, cash: null, qris: null, sf: null, laporan_id: null, items: [], tidak_dikenali: [] };
const P = o => JSON.parse(JSON.stringify({ ...base, ...o }));

// 0. Rumus untung harus sama dengan Sale #170 (laporan #190) dari aplikasi
console.log('TEST 0: rumus sama dengan aplikasi (laporan #189)');
{
  const db = loadDb();
  const lap = db.laporan.find(l => l.id === 189);
  const plan = P({ aksi: 'koreksi', laporan_id: 189, modal_harian: 32000, items: [] });
  // paksa koreksi tanpa perubahan -> tanya; jadi ubah dana keluar 0->1 lalu bandingkan angka sales
  plan.dana_keluar = 1;
  const r = hitung(plan, db);
  ok(r.status === 'ok', 'status ok');
  const s = r.sql.find(x => x.startsWith('UPDATE sales'));
  ok(/omset_penjualan = 746910/.test(s), 'omset 746910');
  ok(/modal_awal = 207340/.test(s), 'modal produk 207340');
  ok(/untung_kotor = 507570/.test(s), 'untung kotor 507570');
  ok(/untung_bersih = 516517/.test(s), 'untung bersih 516517');
  ok(/selisih_pembayaran = 8947/.test(s), 'selisih 8947');
  ok(r.sql.filter(x => x.startsWith('UPDATE products')).length === 0, 'tidak ada perubahan stok saat koreksi non-qty');
}

console.log('TEST 1: berangkat (data kurang -> tanya)');
{
  const db = loadDb();
  const r = hitung(P({ aksi: 'berangkat', items: [{ product_id: 4, qty_bawa: 100 }] }), db);
  ok(r.status === 'tanya' && /Tanggal/.test(r.pesan) && /shift/i.test(r.pesan) && /Modal/.test(r.pesan), 'menanyakan tanggal, shift, modal');
}

let newId;
console.log('TEST 2: berangkat lengkap -> simpan');
{
  const db = loadDb();
  const s4 = stok(4), s1 = stok(1);
  const r = hitung(P({ aksi: 'berangkat', tanggal: '2026-11-29', shift_id: 2, modal_harian: 32000, items: [{ product_id: 4, qty_bawa: 200 }, { product_id: 1, qty_bawa: 100 }, { product_id: 3, qty_bawa: 20.5 }] }), db);
  ok(r.status === 'ok', 'status ok');
  console.log(plain(r.preview).split('\n').map(l => '     ' + l).join('\n'));
  const out = runTx(r.sql);
  newId = Number(out.trim().split('\n').pop());
  ok(newId > 189, 'laporan baru id ' + newId);
  ok(stok(4) === s4 - 200 && stok(1) === s1 - 100, 'stok berkurang sesuai bawa');
  ok(my(`SELECT status FROM laporan_pulang WHERE id=${newId}`).trim() === 'submitted_by_admin', 'status submitted_by_admin');
}

console.log('TEST 3: pulang tanpa pembayaran -> tanya');
{
  const db = loadDb();
  const r = hitung(P({ aksi: 'pulang', laporan_id: newId, items: [{ product_id: 4, qty_sisa: 10 }] }), db);
  ok(r.status === 'tanya' && /Bakso Sapi/.test(r.pesan) && /Cash/.test(r.pesan), 'tanya sisa produk lain & pembayaran');
}

console.log('TEST 4: pulang lengkap + tambah barang -> simpan');
{
  const db = loadDb();
  const s4 = stok(4), s1 = stok(1), s3 = stok(3), s2 = stok(2);
  const r = hitung(P({ aksi: 'pulang', laporan_id: newId, cash: 150000, qris: 100000, sf: 200000, items: [{ product_id: 4, qty_sisa: 10 }, { product_id: 1, qty_sisa: 0 }, { product_id: 3, qty_sisa: 2.5 }, { product_id: 2, tambah_bawa: 10, qty_sisa: 1 }] }), db);
  ok(r.status === 'ok' && r.aksi === 'pulang', 'status ok aksi pulang');
  console.log(plain(r.preview).split('\n').map(l => '     ' + l).join('\n'));
  runTx(r.sql);
  ok(stok(4) === s4 + 10 && stok(1) === s1 && stok(3) === s3 + 2.5 && stok(2) === s2 - 9, 'stok: sisa kembali, barang tambahan berkurang (bawa-sisa)');
  const sale = my(`SELECT omset_penjualan, untung_bersih, gaji_karyawan FROM sales WHERE laporan_pulang_id=${newId}`).trim().split('\t').map(Number);
  // omset = 190*750 + 100*1500 + 18*3500 + 9*3500 = 142500+150000+63000+31500 = 387000
  ok(sale[0] === 387000, 'omset 387000 (dapat ' + sale[0] + ')');
  // modal produk = 190*140+100*480+18*1200+9*630 = 26600+48000+21600+5670=101870; kotor=387000-101870-32000=253130; selisih=450000-387000=63000; bersih=316130
  ok(sale[1] === 316130, 'untung bersih 316130 (dapat ' + sale[1] + ')');
  ok(Number(my(`SELECT COUNT(*) FROM sale_items WHERE sale_id=(SELECT id FROM sales WHERE laporan_pulang_id=${newId})`)) === 4, '4 sale_items');
}

console.log('TEST 5: koreksi sisa (stok tidak dobel) + QRIS');
{
  const db = loadDb();
  const s4 = stok(4);
  const r = hitung(P({ aksi: 'koreksi', laporan_id: newId, qris: 120000, items: [{ product_id: 4, qty_sisa: 4 }] }), db);
  ok(r.status === 'ok' && r.aksi === 'koreksi', 'status ok koreksi');
  console.log(plain(r.preview).split('\n').slice(0, 12).map(l => '     ' + l).join('\n'));
  runTx(r.sql);
  ok(stok(4) === s4 - 6, 'stok bakso ayam hanya berubah -6 (delta), tidak dobel');
  ok(Number(my(`SELECT COUNT(*) FROM sales WHERE laporan_pulang_id=${newId}`)) === 1, 'sale tetap 1 (update, bukan baru)');
  const s = my(`SELECT qris, omset_penjualan FROM sales WHERE laporan_pulang_id=${newId}`).trim().split('\t').map(Number);
  ok(s[0] === 120000 && s[1] === 391500, 'qris & omset terupdate');
}

console.log('TEST 6: guard - preview basi ditolak');
{
  const db = loadDb();
  const r = hitung(P({ aksi: 'koreksi', laporan_id: newId, cash: 1 }), db);
  my(`UPDATE laporan_pulang SET updated_at = UTC_TIMESTAMP() + INTERVAL 5 SECOND WHERE id=${newId}`);
  let err = null; try { runTx(r.sql); } catch (e) { err = e; }
  ok(err && /more than 1 row/.test(String(err.stderr)), 'transaksi dibatalkan oleh guard');
  ok(Number(my(`SELECT cash FROM sales WHERE laporan_pulang_id=${newId}`)) === 150000, 'data tidak berubah');
}

console.log('TEST 7: hapus -> stok kembali penuh');
{
  const db = loadDb();
  const r = hitung(P({ aksi: 'hapus', laporan_id: newId }), db);
  const s4 = stok(4), s2 = stok(2);
  runTx(r.sql);
  ok(stok(4) === s4 + 196 && stok(2) === s2 + 9, 'stok terjual dikembalikan');
  ok(Number(my(`SELECT COUNT(*) FROM laporan_pulang WHERE id=${newId}`)) === 0 && Number(my(`SELECT COUNT(*) FROM sales WHERE laporan_pulang_id=${newId}`)) === 0, 'laporan & sale terhapus');
}

console.log('TEST 8: injeksi teks catatan aman');
{
  const db = loadDb();
  const r1 = hitung(P({ aksi: 'berangkat', tanggal: '2026-11-30', shift_id: 3, modal_harian: 0, items: [{ product_id: 5, qty_bawa: 1 }] }), db);
  const id = Number(runTx(r1.sql).trim().split('\n').pop());
  const db2 = loadDb();
  const r = hitung(P({ aksi: 'koreksi', laporan_id: id, dana_keluar: 5000, catatan_dana_keluar: "beli es'); DROP TABLE products; -- $1 ?" }), db2);
  runTx(r.sql);
  ok(Number(my('SELECT COUNT(*) FROM products')) === 19, 'tabel products aman');
  console.log('     catatan tersimpan:', my(`SELECT catatan_dana_keluar FROM laporan_pulang WHERE id=${id}`).trim());
  runTx(hitung(P({ aksi: 'hapus', laporan_id: id }), loadDb()).sql);
}

console.log(fail ? `\n${fail} TEST GAGAL` : '\nSEMUA TEST LULUS');
process.exit(fail ? 1 : 0);
