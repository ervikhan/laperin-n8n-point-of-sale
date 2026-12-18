// ===== LIB DATA / ANALITIK (read-only) =====
const BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const HR3 = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const ymdJkt = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const ymdParts = s => s.split('-').map(Number);
const ymdUTC = s => { const [y, m, d] = ymdParts(s); return new Date(Date.UTC(y, m - 1, d)); };
const fromUTC = t => t.toISOString().slice(0, 10);
const addHari = (s, n) => { const t = ymdUTC(s); t.setUTCDate(t.getUTCDate() + n); return fromUTC(t); };
const awalBulan = s => s.slice(0, 8) + '01';
const akhirBulan = s => { const [y, m] = ymdParts(s); return fromUTC(new Date(Date.UTC(y, m, 0))); };
const geserBulan = (s, n) => { const [y, m] = ymdParts(s); return fromUTC(new Date(Date.UTC(y, m - 1 + n, 1))); };
const validYmd = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUTC(ymdUTC(s)) === s;
const jumlahHari = (a, b) => Math.round((ymdUTC(b) - ymdUTC(a)) / 86400e3) + 1;
const tglPendek = s => { const t = ymdUTC(s); return `${HR3[t.getUTCDay()]}, ${t.getUTCDate()} ${BULAN[t.getUTCMonth()]}`; };
const angka = n => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(Number(n) || 0);

function labelRentang(r) {
  if (r.semua) return 'semua waktu';
  if (r.dari === r.sampai) return tglIndo(r.dari);
  const [y1, m1, d1] = ymdParts(r.dari), [y2, m2, d2] = ymdParts(r.sampai);
  if (d1 === 1 && r.sampai === akhirBulan(r.dari)) return `${BLN[m1 - 1]} ${y1}`;
  if (r.dari.slice(5) === '01-01' && r.sampai.slice(5) === '12-31' && y1 === y2) return `tahun ${y1}`;
  if (y1 === y2) return `${d1} ${BULAN[m1 - 1]} – ${d2} ${BULAN[m2 - 1]} ${y2}`;
  return `${d1} ${BULAN[m1 - 1]} ${y1} – ${d2} ${BULAN[m2 - 1]} ${y2}`;
}

/** Hitung rentang tanggal dari kode periode (zona WIB). */
function rentang(kode, dari, sampai, today) {
  const t = today;
  const senin = addHari(t, -((ymdUTC(t).getUTCDay() + 6) % 7));
  let r, nama = null;
  switch (kode) {
    case 'hari_ini': r = { dari: t, sampai: t }; nama = 'hari ini'; break;
    case 'kemarin': r = { dari: addHari(t, -1), sampai: addHari(t, -1) }; nama = 'kemarin'; break;
    case 'minggu_ini': r = { dari: senin, sampai: t }; nama = 'minggu ini'; break;
    case 'minggu_lalu': r = { dari: addHari(senin, -7), sampai: addHari(senin, -1) }; nama = 'minggu lalu'; break;
    case 'bulan_ini': r = { dari: awalBulan(t), sampai: t }; nama = 'bulan ini'; break;
    case 'bulan_lalu': { const a = geserBulan(t, -1); r = { dari: a, sampai: akhirBulan(a) }; nama = 'bulan lalu'; break; }
    case 'tahun_ini': r = { dari: t.slice(0, 4) + '-01-01', sampai: t }; nama = 'tahun ini'; break;
    case 'tahun_lalu': { const y = Number(t.slice(0, 4)) - 1; r = { dari: y + '-01-01', sampai: y + '-12-31' }; nama = 'tahun lalu'; break; }
    case '7_hari': r = { dari: addHari(t, -6), sampai: t }; nama = '7 hari terakhir'; break;
    case '30_hari': r = { dari: addHari(t, -29), sampai: t }; nama = '30 hari terakhir'; break;
    case 'semua': r = { dari: '2000-01-01', sampai: '2099-12-31', semua: true }; break;
    case 'custom': {
      if (!validYmd(dari)) return null;
      const s2 = validYmd(sampai) ? sampai : dari;
      r = dari <= s2 ? { dari, sampai: s2 } : { dari: s2, sampai: dari };
      break;
    }
    default: return null;
  }
  const lbl = labelRentang(r);
  r.label = nama ? `${nama} (${lbl})` : lbl;
  r.pendek = nama || lbl;
  return r;
}

/** Periode sebelumnya yang setara (bulan berjalan -> tanggal yang sama bulan lalu; lainnya -> geser sepanjang durasi). */
function periodeSebelumnya(r) {
  if (r.semua) return null;
  let x;
  if (r.dari === awalBulan(r.dari) && r.dari.slice(0, 7) === r.sampai.slice(0, 7)) {
    const a = geserBulan(r.dari, -1), akhir = akhirBulan(a);
    const tgl = r.sampai === akhirBulan(r.dari) ? Number(akhir.slice(8)) : Math.min(Number(r.sampai.slice(8)), Number(akhir.slice(8)));
    x = { dari: a, sampai: a.slice(0, 8) + String(tgl).padStart(2, '0') };
  } else {
    const n = jumlahHari(r.dari, r.sampai);
    x = { dari: addHari(r.dari, -n), sampai: addHari(r.dari, -1) };
  }
  x.label = labelRentang(x);
  x.pendek = 'periode sebelumnya';
  return x;
}

const METRIK_SQL = [
  ['omset', 'omset_penjualan'], ['dana_masuk', 'dana_masuk'], ['cash', 'cash'], ['qris', 'qris'], ['sf', 'sf'],
  ['selisih', 'selisih_pembayaran'], ['modal_awal', 'modal_awal'], ['modal_harian', 'modal_harian'],
  ['untung_kotor', 'untung_kotor'], ['gaji', 'gaji_karyawan'], ['untung_bersih', 'untung_bersih'], ['dana_keluar', 'dana_keluar'],
];
const whereSales = (r, shiftIds, a = 's') => `${a}.tanggal BETWEEN ${sDate(r.dari)} AND ${sDate(r.sampai)}` + (shiftIds.length ? ` AND ${a}.shift_id IN (${shiftIds.map(sInt).join(', ')})` : '');

function aggSql(r, shiftIds, grup) {
  const g = grup === 'cabang' ? 's.shift_id' : grup === 'hari' ? 's.tanggal' : null;
  const sel = [g ? `${g} AS g` : null, 'COUNT(*) AS n', 'COUNT(DISTINCT s.tanggal) AS hari', ...METRIK_SQL.map(([k, c]) => `COALESCE(SUM(s.${c}), 0) AS ${k}`)].filter(Boolean).join(', ');
  const inner = `SELECT ${sel} FROM sales s WHERE ${whereSales(r, shiftIds)}${g ? ' GROUP BY ' + g : ''}`;
  const obj = [g ? `'g', ${grup === 'hari' ? "DATE_FORMAT(t.g, '%Y-%m-%d')" : 't.g'}` : null, "'n', t.n", "'hari', t.hari", ...METRIK_SQL.map(([k]) => `'${k}', t.${k}`)].filter(Boolean).join(', ');
  return `(SELECT JSON_ARRAYAGG(JSON_OBJECT(${obj})) FROM (${inner}) t)`;
}
function produkSql(r, shiftIds, productIds) {
  const f = productIds.length ? ` AND si.product_id IN (${productIds.map(sInt).join(', ')})` : '';
  return `(SELECT JSON_ARRAYAGG(JSON_OBJECT('id', t.product_id, 'qty', t.qty, 'nilai', t.nilai)) FROM (SELECT si.product_id, SUM(si.qty) AS qty, SUM(si.subtotal) AS nilai FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE ${whereSales(r, shiftIds)}${f} GROUP BY si.product_id ORDER BY qty DESC LIMIT 20) t)`;
}
const terbukaSql = (r, shiftIds) => `(SELECT COUNT(*) FROM laporan_pulang l WHERE l.status <> 'completed' AND ${whereSales(r, shiftIds, 'l')})`;
const gajiSql = (r, shiftIds) => `(SELECT JSON_ARRAYAGG(JSON_OBJECT('employee_id', t.employee_id, 'hari', t.hari, 'gaji', t.gaji, 'omset', t.omset)) FROM (SELECT s.employee_id, COUNT(*) AS hari, COALESCE(SUM(s.gaji_karyawan), 0) AS gaji, COALESCE(SUM(s.omset_penjualan), 0) AS omset FROM sales s WHERE ${whereSales(r, shiftIds)} AND s.employee_id IS NOT NULL AND s.is_karyawan_hadir = 1 GROUP BY s.employee_id) t)`;
const daftarSql = (r, shiftIds) => `(SELECT JSON_ARRAYAGG(JSON_OBJECT('id', t.id, 'tanggal', t.tgl, 'shift_id', t.shift_id, 'status', t.status, 'omset', t.omset, 'untung', t.untung)) FROM (SELECT l.id, DATE_FORMAT(l.tanggal, '%Y-%m-%d') AS tgl, l.shift_id, l.status, (SELECT s.omset_penjualan FROM sales s WHERE s.laporan_pulang_id = l.id ORDER BY s.id LIMIT 1) AS omset, (SELECT s.untung_bersih FROM sales s WHERE s.laporan_pulang_id = l.id ORDER BY s.id LIMIT 1) AS untung FROM laporan_pulang l WHERE ${whereSales(r, shiftIds, 'l')} ORDER BY l.tanggal DESC, l.id DESC LIMIT 40) t)`;
const daftarNSql = (r, shiftIds) => `(SELECT COUNT(*) FROM laporan_pulang l WHERE ${whereSales(r, shiftIds, 'l')})`;
const detailSql = id => `(SELECT JSON_OBJECT('id', l.id, 'tanggal', DATE_FORMAT(l.tanggal, '%Y-%m-%d'), 'shift_id', l.shift_id, 'status', l.status, 'employee_id', l.employee_id, 'hadir', l.is_karyawan_hadir, 'cash', l.cash, 'qris', l.qris, 'sf', l.sf, 'modal_harian', l.modal_harian, 'dana_keluar', l.dana_keluar, 'catatan_dana_keluar', l.catatan_dana_keluar, 'items', (SELECT JSON_ARRAYAGG(JSON_OBJECT('product_id', i.product_id, 'bawa', i.qty_bawa, 'sisa', i.qty_sisa)) FROM laporan_pulang_items i WHERE i.laporan_pulang_id = l.id), 'sale', (SELECT JSON_OBJECT('omset', s.omset_penjualan, 'modal_awal', s.modal_awal, 'untung_kotor', s.untung_kotor, 'untung_bersih', s.untung_bersih, 'gaji', s.gaji_karyawan, 'selisih', s.selisih_pembayaran) FROM sales s WHERE s.laporan_pulang_id = l.id ORDER BY s.id LIMIT 1)) FROM laporan_pulang l WHERE l.id = ${sInt(id)})`;

const FOKUS = { omset: 'omset', untung_bersih: 'untung_bersih', untung_kotor: 'untung_kotor', pembayaran: 'dana_masuk', cash: 'cash', qris: 'qris', sf: 'sf', modal: 'modal_awal', modal_harian: 'modal_harian', gaji: 'gaji', selisih: 'selisih', jumlah_laporan: 'n' };

/** Ubah hasil AI (aksi tanya_data) menjadi SATU query SELECT + spesifikasi tampilan. */
function bangunQueryData(plan, db) {
  const today = ymdJkt();
  const JENIS = ['ringkasan', 'produk', 'stok', 'gaji', 'daftar_laporan', 'detail_laporan'];
  let jenis = [...new Set((Array.isArray(plan.data_jenis) ? plan.data_jenis : []).filter(j => JENIS.includes(j)))];
  if (!jenis.length) jenis = plan.laporan_id ? ['detail_laporan'] : ['ringkasan'];

  const S = new Map(db.shifts.map(s => [s.id, s]));
  const P = new Map(db.products.map(p => [p.id, p]));
  const shiftIds = [...new Set([...(plan.shift_ids || []), plan.shift_id].filter(v => v !== null && v !== undefined).map(Number).filter(id => S.has(id)))].sort((a, b) => a - b);
  const productIds = [...new Set([...(plan.product_ids || []), ...(plan.items || []).map(i => i.product_id)].map(Number).filter(id => P.has(id)))];

  let A = rentang(plan.periode_kode, plan.periode_dari, plan.periode_sampai, today), periodeDefault = false;
  if (!A) { A = rentang('bulan_ini', null, null, today); periodeDefault = true; }
  let B = null;
  if (plan.pembanding_kode === 'sebelumnya') B = periodeSebelumnya(A);
  else if (plan.pembanding_kode) B = rentang(plan.pembanding_kode, plan.pembanding_dari, plan.pembanding_sampai, today);
  if (B && B.dari === A.dari && B.sampai === A.sampai) B = null;
  let rincian = ['cabang', 'hari'].includes(plan.rincian) ? plan.rincian : null;
  if (rincian === 'hari' && jumlahHari(A.dari, A.sampai) > 62 && !A.semua) rincian = null;

  const parts = [];
  if (jenis.includes('ringkasan')) {
    parts.push(['a_total', aggSql(A, shiftIds, null)], ['a_terbuka', terbukaSql(A, shiftIds)]);
    if (rincian) parts.push(['a_grup', aggSql(A, shiftIds, rincian)]);
    if (B) { parts.push(['b_total', aggSql(B, shiftIds, null)]); if (rincian === 'cabang') parts.push(['b_grup', aggSql(B, shiftIds, 'cabang')]); }
  }
  if (jenis.includes('produk')) { parts.push(['a_produk', produkSql(A, shiftIds, productIds)]); if (B) parts.push(['b_produk', produkSql(B, shiftIds, productIds)]); }
  if (jenis.includes('gaji')) parts.push(['a_gaji', gajiSql(A, shiftIds)]);
  if (jenis.includes('daftar_laporan')) parts.push(['a_laporan', daftarSql(A, shiftIds)], ['a_laporan_n', daftarNSql(A, shiftIds)]);
  if (jenis.includes('detail_laporan')) {
    if (!plan.laporan_id || !Number.isFinite(Number(plan.laporan_id))) {
      if (jenis.length === 1) return { tanya: '🔎 Detail laporan nomor berapa? (misal: "isi laporan #200"). Ketik /status untuk melihat nomor laporan yang belum pulang, atau tanya "daftar laporan minggu ini".' };
      jenis = jenis.filter(j => j !== 'detail_laporan');
    } else parts.push(['detail', detailSql(plan.laporan_id)]);
  }

  let stok = null;
  if (jenis.includes('stok')) {
    const cabangDipilih = new Set(shiftIds.map(id => S.get(id).cabang).filter(Boolean));
    stok = db.products
      .filter(p => productIds.length ? productIds.includes(p.id) : (!cabangDipilih.size || !p.cabang || cabangDipilih.has(p.cabang)))
      .map(p => ({ nama: p.nama, stok: p.stok, cabang: p.cabang || 'Umum' }))
      .sort((a, b) => a.cabang.localeCompare(b.cabang) || a.nama.localeCompare(b.nama));
  }

  const sql = 'SELECT ' + (parts.length ? parts.map(([k, v]) => `${v} AS ${k}`).join(', ') : '1 AS ok');
  return {
    sql,
    spec: {
      jenis, A, B, rincian, shiftIds, productIds, periodeDefault, stok,
      laporan_id: plan.laporan_id ? Number(plan.laporan_id) : null,
      fokus: FOKUS[plan.fokus] || null,
      shifts: db.shifts.map(s => ({ id: s.id, nama: s.nama })),
      produk: Object.fromEntries(db.products.map(p => [p.id, { nama: p.nama, harga: p.harga }])),
      karyawan: Object.fromEntries(db.employees.map(e => [e.id, e.nama])),
    },
  };
}

function pecahPesan(t, max = 3500) {
  const out = [];
  let sisa = t;
  while (sisa.length > max) {
    let i = sisa.lastIndexOf('\n\n', max);
    if (i < max * 0.5) i = sisa.lastIndexOf('\n', max);
    if (i <= 0) i = max;
    out.push(sisa.slice(0, i).trim());
    sisa = sisa.slice(i).trim();
  }
  if (sisa) out.push(sisa);
  return out;
}
// ===== AKHIR LIB DATA =====
