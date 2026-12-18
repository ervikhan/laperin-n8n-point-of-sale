// Uji jalur TANYA DATA dari file workflow hasil build, di salinan DB lokal.
// Angka hasil bot dibandingkan dengan query manual independen.
const fs = require('fs');
const { execFileSync } = require('child_process');
const wf = JSON.parse(fs.readFileSync(__dirname + '/../laperin-pos-telegram.json', 'utf8'));
const node = n => wf.nodes.find(x => x.name === n);
const my = sql => execFileSync('mysql', ['-S', '/tmp/lpmysql/s.sock', '-uroot', 'laperin_pos', '-N', '-B', '--raw'], { input: sql }).toString();
const myCols = sql => { const o = execFileSync('mysql', ['-S', '/tmp/lpmysql/s.sock', '-uroot', 'laperin_pos', '-B', '--raw'], { input: sql }).toString().trim().split('\n'); const h = o[0].split('\t'), v = (o[1] || '').split('\t'); return Object.fromEntries(h.map((k, i) => [k, v[i] === 'NULL' ? null : v[i]])); };
const st = {}, out = {};
const run = (name, input) => {
  const fn = new Function('$input', '$', '$getWorkflowStaticData', '"use strict";' + node(name).parameters.jsCode);
  return (out[name] = fn({ first: () => input[0], all: () => input }, n => ({ first: () => out[n][0] }), () => st));
};
let fail = 0;
const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fail++; };
const strip = t => t.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const rpTxt = n => (n < 0 ? '-Rp ' : 'Rp ') + Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

function tanya(label, plan, tampil = true) {
  const master = my(node('Ambil Data Master').parameters.query).trim().split('\t');
  out['Ambil Data Master'] = [{ json: { products: master[0], shifts: master[1], employees: master[2], admin_id: master[3], laporan: master[4] } }];
  out['Router'] = [{ json: { route: 'ai', chatId: 1, text: label } }];
  run('Siapkan Prompt AI', out['Ambil Data Master']);
  const full = { aksi: 'tanya_data', items: [], tidak_dikenali: [], data_jenis: [], shift_ids: [], product_ids: [], ...plan };
  const p = run('Proses Jawaban AI', [{ json: { statusCode: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(full) }] } }] } } }]);
  if (p[0].json.mode !== 'data') return { pesan: p[0].json.text, p };
  const sql = p[0].json.sql;
  if (!/^SELECT /.test(sql) || /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|GRANT|TRUNCATE)\b/i.test(sql)) throw new Error('SQL BUKAN read-only: ' + sql.slice(0, 200));
  const row = myCols(sql);
  const r = run('Format Data', [{ json: row }]);
  const text = r.map(x => strip(x.json.text)).join('\n---\n');
  if (tampil) console.log(`\n👤 ${label}\n` + text.split('\n').map(l => '   ' + l).join('\n'));
  return { text, row, sql, spec: p[0].json.spec };
}

// referensi periode dari data: bulan dengan data terbanyak
const ref = my("SELECT DATE_FORMAT(tanggal,'%Y-%m') m FROM sales GROUP BY m ORDER BY COUNT(*) DESC LIMIT 1").trim();
const [Y, M] = ref.split('-').map(Number);
const akhir = new Date(Date.UTC(Y, M, 0)).toISOString().slice(0, 10);
const prev = new Date(Date.UTC(Y, M - 2, 1)).toISOString().slice(0, 10);
const prevAkhir = new Date(Date.UTC(Y, M - 1, 0)).toISOString().slice(0, 10);
console.log(`Bulan uji: ${ref}`);

console.log('\nTEST 1: untung bersih Pleburan (shift 2) satu bulan');
{
  const r = tanya(`untung bersih pleburan ${ref}`, { data_jenis: ['ringkasan'], fokus: 'untung_bersih', periode_kode: 'custom', periode_dari: `${ref}-01`, periode_sampai: akhir, shift_ids: [2] });
  const m = my(`SELECT COALESCE(SUM(untung_bersih),0), COALESCE(SUM(omset_penjualan),0), COUNT(*), COALESCE(SUM(cash),0), COALESCE(SUM(qris),0), COALESCE(SUM(sf),0) FROM sales WHERE shift_id=2 AND tanggal BETWEEN '${ref}-01' AND '${akhir}'`).trim().split('\t').map(Number);
  ok(r.text.includes('Untung bersih: ' + rpTxt(m[0])), `untung bersih = ${rpTxt(m[0])} (cocok query manual)`);
  ok(r.text.includes('Omset: ' + rpTxt(m[1])), `omset = ${rpTxt(m[1])}`);
  ok(r.text.includes(`${m[2]} laporan`), `${m[2]} laporan`);
  ok(r.text.includes('Cash: ' + rpTxt(m[3])) && r.text.includes('QRIS: ' + rpTxt(m[4])) && r.text.includes('ShopeeFood: ' + rpTxt(m[5])), 'cash/qris/sf cocok');
}

console.log('\nTEST 2: perbandingan dengan bulan sebelumnya + per cabang');
{
  const r = tanya(`bandingkan semua cabang ${ref} vs sebelumnya`, { data_jenis: ['ringkasan'], fokus: 'omset', periode_kode: 'custom', periode_dari: `${ref}-01`, periode_sampai: akhir, pembanding_kode: 'sebelumnya', rincian: 'cabang' });
  ok(r.spec.B.dari === prev && r.spec.B.sampai === prevAkhir, `pembanding = ${prev} s/d ${prevAkhir}`);
  const a = Number(my(`SELECT COALESCE(SUM(omset_penjualan),0) FROM sales WHERE tanggal BETWEEN '${ref}-01' AND '${akhir}'`));
  const b = Number(my(`SELECT COALESCE(SUM(omset_penjualan),0) FROM sales WHERE tanggal BETWEEN '${prev}' AND '${prevAkhir}'`));
  ok(r.text.includes(`Omset: ${rpTxt(a)}`) && r.text.includes(rpTxt(b)), `omset ${rpTxt(a)} vs ${rpTxt(b)}`);
  const perCab = my(`SELECT shift_id, SUM(untung_bersih) FROM sales WHERE tanggal BETWEEN '${ref}-01' AND '${akhir}' GROUP BY shift_id`).trim().split('\n').filter(Boolean).map(l => l.split('\t').map(Number));
  ok(perCab.every(([, u]) => r.text.includes('Untung bersih ' + rpTxt(u))), 'untung per cabang cocok');
}

console.log('\nTEST 3: produk terlaris');
{
  const r = tanya(`produk terlaris ${ref}`, { data_jenis: ['produk'], periode_kode: 'custom', periode_dari: `${ref}-01`, periode_sampai: akhir });
  const top = my(`SELECT p.nama_produk, SUM(si.qty) q FROM sale_items si JOIN sales s ON s.id=si.sale_id JOIN products p ON p.id=si.product_id WHERE s.tanggal BETWEEN '${ref}-01' AND '${akhir}' GROUP BY si.product_id ORDER BY q DESC LIMIT 1`).trim().split('\t');
  ok(new RegExp('1\\. ' + top[0]).test(r.text), `terlaris #1 = ${top[0]} (${top[1]})`);
}

console.log('\nTEST 4: stok produk tertentu');
{
  const r = tanya('stok bakso ayam', { data_jenis: ['stok'], product_ids: [4] });
  const s = Number(my('SELECT stok FROM products WHERE id=4'));
  ok(r.text.includes('Bakso Ayam: ' + new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(s)), `stok = ${s}`);
}

console.log('\nTEST 5: detail laporan #189');
{
  const r = tanya('isi laporan #189', { data_jenis: ['detail_laporan'], laporan_id: 189 });
  ok(r.text.includes('Laporan #189') && r.text.includes('Untung bersih: Rp 516.517') && r.text.includes('Omset: Rp 746.910'), 'detail #189 cocok dengan data aplikasi');
}

console.log('\nTEST 6: daftar laporan + per hari + gaji (tampilan)');
{
  const r = tanya('omset per hari & daftar laporan minggu terakhir data', { data_jenis: ['ringkasan', 'daftar_laporan', 'gaji'], periode_kode: 'custom', periode_dari: '2026-11-22', periode_sampai: '2026-11-28', rincian: 'hari' });
  const n = Number(my("SELECT COUNT(*) FROM laporan_pulang WHERE tanggal BETWEEN '2026-11-22' AND '2026-11-28'"));
  ok(r.text.includes(`Daftar laporan (${n})`), `jumlah laporan = ${n}`);
  ok(/Per hari/.test(r.text) && /Gaji karyawan/.test(r.text), 'rincian per hari & gaji tampil');
}

console.log('\nTEST 7: periode relatif & kosong');
{
  const r = tanya('untung hari ini', { data_jenis: ['ringkasan'], fokus: 'untung_bersih', periode_kode: 'hari_ini' }, false);
  ok(/hari ini/.test(r.text), 'label "hari ini" tampil');
  const r2 = tanya('omset tahun 2010', { data_jenis: ['ringkasan'], periode_kode: 'custom', periode_dari: '2010-01-01', periode_sampai: '2010-12-31' }, false);
  ok(/Belum ada penjualan/.test(r2.text), 'periode tanpa data ditangani');
  const r3 = tanya('omset', { data_jenis: ['ringkasan'], fokus: 'omset' }, false);
  ok(/periode tidak disebut/.test(r3.text) && r3.spec.A.pendek === 'bulan ini', 'periode kosong -> default bulan ini + diberi tanda');
}

console.log('\nTEST 8: keamanan');
{
  const r = tanya('injeksi', { data_jenis: ['ringkasan', 'detail_laporan'], laporan_id: '189; DROP TABLE sales', shift_ids: ['2) OR (1=1', 99999], periode_kode: 'custom', periode_dari: "2026-11-01' OR '1'='1", periode_sampai: '2026-11-30' }, false);
  ok(!/DROP|1=1|OR '1'/.test(r.sql || ''), 'input aneh tidak masuk ke SQL');
  ok(Number(my('SELECT COUNT(*) FROM sales')) > 0, 'tabel sales aman');
  const d = tanya('detail tanpa nomor', { data_jenis: ['detail_laporan'] }, false);
  ok(/nomor berapa/.test(d.pesan || ''), 'detail tanpa nomor -> bot bertanya');
}

console.log('\nTEST 9: mode chat dilarang menyebut angka');
{
  const c = wf.nodes.find(n => n.name === 'Siapkan Chat').parameters.jsCode;
  ok(/JANGAN PERNAH menyebut, menebak, atau mengarang angka/.test(c) && !/harga_beli|stok: p\.stok/.test(c.split('ATURAN DATA')[1] || ''), 'aturan larangan ada & stok/harga beli tidak dikirim ke chat');
}

console.log(fail ? `\n${fail} GAGAL` : '\nSEMUA TEST DATA LULUS');
process.exit(fail ? 1 : 0);
