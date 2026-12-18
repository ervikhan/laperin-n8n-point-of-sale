// Test fitur stok: /tambahstok /kurangstok /editstok /cekstok + peringatan stok menipis (tanpa database)
// Jalankan: node test/stok.js
const fs = require('fs');
eval(fs.readFileSync(__dirname + '/../src/lib.js', 'utf8').replace(/^const /gm, 'var '));
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('  ❌', m); } else console.log('  ✅', m); };
const show = t => console.log(plain(t).split('\n').map(l => '     ' + l).join('\n'));

const PR = [
  [1, 'Bakso Ayam', 'Dapur A', 250], [2, 'Bakso Sapi', 'Dapur A', 120], [3, 'Dimsum', 'Dapur A', 20], [4, 'Tahu Basah', 'Dapur A', 16],
  [5, 'Pangsit Ayam', 'Dapur A', 25], [6, 'Bowl Besar', 'Dapur A', 40], [7, 'Bowl Kecil', 'Dapur A', 35], [8, 'Es Teh', 'Dapur A', 5],
];
const mk = (prods, laporan = []) => bacaDb({
  products: JSON.stringify(prods.map(([id, nama, cabang, stok]) => ({ id, nama, kategori: 'x', cabang, harga: 1000, harga_beli: 500, stok }))),
  shifts: JSON.stringify([{ id: 1, nama: 'Pleburan', cabang: 'Dapur A' }]), employees: '[]', admin_id: 1, laporan: JSON.stringify(laporan),
});
const db1 = mk(PR);
const dbM = mk([...PR, [11, 'Bakso Ayam', 'Dapur B', 300], [12, 'Dimsum', 'Dapur B', 50]]); // 2 cabang

console.log('TEST A: batas minimum per produk');
{
  const b = n => batasStok({ nama: n });
  ok(b('Bakso Sapi') === 100 && b('Bakso Ayam') === 200, 'bakso sapi 100, bakso ayam 200');
  ok(b('Dimsum') === 15 && b('Tahu Basah') === 15 && b('Pangsit Ayam') === 20, 'dimsum 15, tahu 15, pangsit 20');
  ok(b('Bowl Besar') === 30 && b('Bowl Kecil') === 30, 'bowl besar 30, bowl kecil 30');
  ok(b('Es Teh') === null, 'es teh tanpa batas');
}

console.log('TEST B: /cekstok');
{
  const t = teksCekStok(mk([[1, 'Bakso Ayam', 'Dapur A', 150], [2, 'Bakso Sapi', 'Dapur A', 100], [3, 'Dimsum', 'Dapur A', 14]]));
  show(t);
  ok(/2 produk/.test(t), '2 produk menipis (ayam 150<200, dimsum 14<15; sapi 100 = batas → aman)');
  ok(teksCekStok(db1).includes('✅ Semua stok di atas'), 'semua aman → pesan aman');
}

console.log('TEST C: template tiap perintah');
{
  for (const a of ['tambahstok', 'kurangstok', 'editstok']) {
    const t = templateStok(a, db1);
    ok(t.includes('<pre>' + JUDUL_STOK[a]) && t.includes('Bakso Ayam (stok 250) :') && !/Cabang :/.test(t), a + ': judul + semua produk, tanpa baris Cabang (1 cabang)');
  }
  const t = templateStok('tambahstok', dbM);
  ok(/Cabang :/.test(t), '2 cabang → ada baris Cabang');
  ok(t.indexOf('Bakso Ayam') < t.indexOf('Bakso Sapi') && t.indexOf('Bakso Sapi') < t.indexOf('Pangsit'), 'urutan mengikuti URUTAN_TAMBAH');
}

console.log('TEST D: /tambahstok isi 2 produk (1 cabang)');
{
  const tpl = bacaTemplateStok('Tambah Stok Barang\nBakso Ayam (stok 250) : 50\nDimsum (stok 20) : 10\nBakso Sapi (stok 120) :\nBowl Besar :', db1);
  ok(tpl.aksi === 'tambahstok' && tpl.items.length === 2 && !tpl.salah.length, 'baca 2 isian, kosong diabaikan');
  const h = prosesStok(tpl, db1, {});
  show(h.text);
  ok(!!h.token, 'ada token (tombol)');
  const st = {}; const h2 = prosesStok(tpl, db1, st); const p = st.pending[h2.token];
  ok(p.sql.some(s => /^UPDATE products SET stok = stok \+ 50, updated_at = UTC_TIMESTAMP\(\) WHERE id = 1$/.test(s)), 'SQL ayam +50');
  ok(p.sql.some(s => /stok \+ 10, .*WHERE id = 3$/.test(s)), 'SQL dimsum +10');
  ok(!p.sql.some(s => /WHERE id = 2$/.test(s)), 'sapi tidak disentuh');
  ok(!/PERINGATAN/.test(h.text), 'tidak ada peringatan (stok tetap di atas batas)');
}

console.log('TEST E: /kurangstok → peringatan bila di bawah batas');
{
  const tpl = bacaTemplateStok('Kurang Stok Barang\nBakso Ayam : 100\nDimsum : 20\nTahu Basah : 5', db1);
  const st = {}; const h = prosesStok(tpl, db1, st); show(h.text);
  const p = st.pending[h.token];
  ok(p.sql.some(s => /stok \+ -100, .*WHERE id = 1$/.test(s)), 'ayam 250 → 150');
  ok(/PERINGATAN: STOK AKAN HABIS/.test(h.text), 'ada peringatan');
  ok(/Bakso Ayam<\/b>: sisa 150/.test(h.text) && /Dimsum<\/b>: HABIS/.test(h.text), 'ayam 150 <200 dan dimsum 0 ditandai');
  ok(/Tahu Basah<\/b>: sisa 11/.test(h.text), 'tahu 16-5=11 <15 ditandai');
}

console.log('TEST F: /editstok');
{
  const tpl = bacaTemplateStok('Edit Stok Barang\nBakso Sapi : 90\nDimsum : 20\nPangsit : 10', db1);
  const st = {}; const h = prosesStok(tpl, db1, st); show(h.text);
  const p = st.pending[h.token];
  ok(p.sql.some(s => /^UPDATE products SET stok = 90, .*WHERE id = 2$/.test(s)), 'sapi diganti jadi 90 (absolut)');
  ok(/Tidak berubah.*Dimsum/.test(h.text), 'dimsum sama dengan stok → dilewati');
  ok(/Bakso Sapi<\/b>: sisa 90/.test(h.text) && /Pangsit Ayam<\/b>: sisa 10/.test(h.text), 'peringatan sapi 90<100 & pangsit 10<20');
  ok(p.final.includes('PERINGATAN'), 'peringatan juga ada di pesan hasil simpan');
}

console.log('TEST G: salah input');
{
  let h = prosesStok(bacaTemplateStok('Tambah Stok Barang\nBakso Ayam : banyak', db1), db1, {});
  ok(/tidak terbaca/.test(h.text) && !h.token, 'angka salah → dilaporkan');
  h = prosesStok(bacaTemplateStok('Tambah Stok Barang\nSate : 5', db1), db1, {});
  ok(/tidak dikenali/.test(h.text) && !h.token, 'produk asing → dilaporkan');
  h = prosesStok(bacaTemplateStok('Tambah Stok Barang\nDimsum :', db1), db1, {});
  ok(/Belum ada isian/.test(h.text), 'semua kosong → info');
  h = prosesStok(bacaTemplateStok('Tambah Stok Barang\nDimsum : 0', db1), db1, {});
  ok(/Tidak ada perubahan/.test(h.text), 'tambah 0 → tidak ada perubahan');
  ok(bacaTemplateStok('Laporan Pulang\nCash : 1', db1) === null, 'template lain bukan stok');
  const hm = prosesStok(bacaTemplateStok('Kurang Stok Barang\nEs Teh : 9', db1), db1, {});
  ok(/akan minus/.test(hm.text), 'stok minus → peringatan minus');
}

console.log('TEST H: produk di 2 cabang → bot TANYA cabang');
{
  const st = {};
  const tpl = bacaTemplateStok('Tambah Stok Barang\nBakso Ayam : 10\nBakso Sapi : 5', dbM);
  const h = prosesStok(tpl, dbM, st); show(h.text);
  ok(!h.token && /Cabang mana/.test(h.text) && /Bakso Ayam — Dapur A \/ Dapur B/.test(h.text), 'ditanya cabang untuk Bakso Ayam');
  ok(!!st.stokTanya, 'pertanyaan disimpan');
  ok(lanjutStokCabang('xyz', dbM, st) === null, 'jawaban asal → bukan jawaban cabang');
  const h2 = lanjutStokCabang('2', dbM, st); show(h2.text);
  ok(!!h2.token && /Bakso Ayam<\/b> \(Dapur B\): 300 → <b>310/.test(h2.text), 'jawab "2" → ayam Dapur B 300→310');
  ok(!st.stokTanya, 'pertanyaan dihapus setelah jawab');
  const p = st.pending[h2.token];
  ok(p.sql.some(s => /stok \+ 10, .*WHERE id = 11$/.test(s)) && p.sql.some(s => /stok \+ 5, .*WHERE id = 2$/.test(s)), 'SQL: ayam id 11, sapi id 2 (hanya 1 cabang)');
  // jawab dengan nama
  const st2 = {}; prosesStok(tpl, dbM, st2);
  ok(!!lanjutStokCabang('dapur a', dbM, st2).token, 'jawab nama cabang "dapur a"');
  // baris Cabang diisi di template
  const t2 = bacaTemplateStok('Tambah Stok Barang\nCabang : Dapur B\nBakso Ayam : 10\nDimsum : 5', dbM);
  const h3 = prosesStok(t2, dbM, {});
  ok(!!h3.token && /Dimsum<\/b> \(Dapur B\): 50/.test(h3.text), 'Cabang : Dapur B → tidak ditanya');
  const h4 = prosesStok(bacaTemplateStok('Tambah Stok Barang\nCabang : Mars\nDimsum : 5', dbM), dbM, {});
  ok(/Cabang : Mars/.test(h4.text) && !h4.token, 'cabang salah → dilaporkan');
}

console.log('TEST I: peringatan ikut di laporan berangkat/tambah (hitung)');
{
  const db = mk([[1, 'Bakso Ayam', 'Dapur A', 210], [2, 'Bakso Sapi', 'Dapur A', 500]], [{ id: 200, tanggal: '2026-12-05', shift_id: 1, employee_id: null, is_karyawan_hadir: 0, status: 'submitted_by_admin', cash: 0, qris: 0, sf: 0, modal_harian: 0, dana_keluar: 0, updated_at: '2026-12-05 10:00:00', sale_id: null, items: [{ id: 11, product_id: 1, qty_bawa: 10, qty_sisa: 0 }] }]);
  const plan = { aksi: 'tambah', tanggal: null, shift_id: null, employee_id: null, tanpa_karyawan: null, is_karyawan_hadir: null, modal_harian: null, dana_keluar: null, catatan_dana_keluar: null, cash: null, qris: null, sf: null, laporan_id: 200, items: [{ product_id: 1, tambah_bawa: 20 }], tidak_dikenali: [] };
  const r = hitung(plan, db);
  ok(r.status === 'ok' && /Bakso Ayam<\/b>: sisa 190/.test(r.preview), 'stok ayam 210 − 20 = 190 <200 → peringatan di preview tambah');
  ok(/PERINGATAN/.test(r.final), 'peringatan juga di pesan hasil');
  const r2 = hitung({ ...plan, items: [{ product_id: 2, tambah_bawa: 5 }] }, db);
  ok(!/PERINGATAN/.test(r2.preview), 'stok sapi 495 aman → tanpa peringatan');
}

console.log(fail ? `\n❌ ${fail} GAGAL` : '\n✅ SEMUA LULUS');
process.exit(fail ? 1 : 0);
