// ===== LIB BERSAMA (disisipkan ke node "Proses Jawaban AI" & "Bangun SQL") =====
const ADMIN_TELEGRAM_ID = 123456789;

function parseJsonCol(v) {
  if (v === null || v === undefined) return [];
  if (typeof v === 'string') { try { return JSON.parse(v) || []; } catch (e) { return []; } }
  return v;
}

function bacaDb(row) {
  const db = {
    products: parseJsonCol(row.products),
    shifts: parseJsonCol(row.shifts),
    employees: parseJsonCol(row.employees),
    admin_id: Number(row.admin_id) || 1,
    laporan: parseJsonCol(row.laporan),
  };
  db.laporan.forEach(l => { l.items = parseJsonCol(l.items); });
  db.laporan.sort((a, b) => b.id - a.id);
  db.products.forEach(p => { p.harga = Number(p.harga) || 0; p.harga_beli = Number(p.harga_beli) || 0; p.stok = Number(p.stok) || 0; });
  return db;
}

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rp = n => { const v = Math.round(Number(n) || 0); return (v < 0 ? '-Rp ' : 'Rp ') + Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
const qf = n => { const v = Math.round((Number(n) || 0) * 100) / 100; return String(v).replace('.', ','); };
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
const tglIndo = ymd => { if (!ymd) return '-'; const [y, m, d] = ymd.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, d)); return `${HARI[dt.getUTCDay()]}, ${d} ${BULAN[m - 1]} ${y}`; };
const isNum = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const toNum = v => isNum(v) ? Number(v) : null;
const r2 = n => Math.round(n * 100) / 100;

// --- SQL helpers ---
const sNum = n => { if (!Number.isFinite(Number(n))) throw new Error('Angka tidak valid: ' + n); return String(r2(Number(n))); };
const sInt = n => { if (!Number.isFinite(Number(n))) throw new Error('Angka tidak valid: ' + n); return String(Math.round(Number(n))); };
const sStr = s => (s === null || s === undefined || s === '') ? 'NULL' : "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/;/g, ',').replace(/\$/g, 'S').replace(/\?/g, '').replace(/[\r\n]+/g, ' ').replace(/\{\{|\}\}/g, '') + "'";
const sDate = d => { if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) throw new Error('Tanggal tidak valid: ' + d); return "'" + d + "'"; };
const sIdOrNull = v => (v === null || v === undefined) ? 'NULL' : sInt(v);
const NOW = 'UTC_TIMESTAMP()'; // Laravel app timezone = UTC
// Guard: batalkan transaksi bila laporan sudah berubah/dihapus sejak preview dibuat
const guardSql = lap => `SELECT IF((SELECT DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') FROM laporan_pulang WHERE id = ${sInt(lap.id)}) <=> ${lap.updated_at ? "'" + String(lap.updated_at).replace(/[^0-9: -]/g, '') + "'" : 'NULL'} AND (SELECT COUNT(*) FROM laporan_pulang WHERE id = ${sInt(lap.id)}) = 1, 1, (SELECT 1 UNION ALL SELECT 2)) AS cek_laporan_tidak_berubah`;

function hitungGaji(total, hadir) {
  if (!hadir || total <= 0) return 0;
  return Math.floor(total * 0.20) + Math.floor(total / 100000) * 5000;
}

function daftarShift(db) { return db.shifts.map(s => `• ${esc(s.nama)}`).join('\n'); }
function daftarKaryawan(db) { return db.employees.map(e => `• ${esc(e.nama)}`).join('\n'); }
function labelLaporan(l, db) {
  const sh = db.shifts.find(s => s.id === l.shift_id);
  return `#${l.id} — ${tglIndo(l.tanggal)} — ${esc(sh ? sh.nama : 'shift ' + l.shift_id)} (${l.status === 'completed' ? 'selesai' : 'belum pulang'})`;
}

// ===== TEMPLATE /tambah, /berangkat, /pulang =====
const JUDUL_TAMBAH = 'Tambah Barang Dibawa';
const normNama = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Urutan produk di template /tambah (ubah daftar ini untuk mengatur urutan).
// Produk yang tidak ada di daftar ditaruh di bawahnya.
const URUTAN_TAMBAH = ['Bakso Ayam', 'Bakso Sapi', 'Pangsit Ayam', 'Dimsum', 'Tahu Basah', 'Bowl Besar', 'Bowl Kecil', 'Es Teh'];

const urutkanProduk = list => {
  const urut = URUTAN_TAMBAH.map(normNama);
  const rank = p => { const i = urut.indexOf(normNama(p.nama)); return i < 0 ? urut.length : i; };
  return list.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map(x => x.p);
};

// Produk untuk template: barang di laporan + produk lain di cabang yang sama, diurutkan sesuai URUTAN_TAMBAH
function produkTemplate(l, db) {
  const sh = db.shifts.find(s => s.id === l.shift_id);
  const ids = l.items.map(i => i.product_id);
  for (const p of db.products) if (!ids.includes(p.id) && (!p.cabang || !sh || !sh.cabang || p.cabang === sh.cabang)) ids.push(p.id);
  return urutkanProduk(ids.map(id => db.products.find(p => p.id === id)).filter(Boolean));
}

// Bungkus template: judul, petunjuk, blok <pre> (tap untuk salin), contoh
const bungkusTemplate = (judul, petunjuk, blok, contoh) => [judul, `<i>${petunjuk}</i>`, '', blok.join('\n\n'), '', `<i>${contoh}</i>`].join('\n');
const lapLabel = (l, db, n) => { const sh = db.shifts.find(s => s.id === l.shift_id); return n > 1 ? `<b>#${l.id} — ${esc(sh ? sh.nama : '')} — ${tglIndo(l.tanggal)}</b>\n` : ''; };

// Teks balasan /tambah: satu blok <pre> per laporan terbuka (tap untuk salin)
function templateTambah(db) {
  const open = db.laporan.filter(l => l.status !== 'completed');
  if (!open.length) return '⚠️ Tidak ada laporan berangkat yang masih terbuka. Kirim laporan berangkat dulu ya (/berangkat).';
  const blok = open.slice(0, 5).map(l => {
    const t = [JUDUL_TAMBAH, `Laporan : #${l.id}`, ...produkTemplate(l, db).map(p => `${p.nama} :`), 'Cash :', 'Qris :', 'SF :'].join('\n');
    return `${lapLabel(l, db, open.length)}<pre>${esc(t)}</pre>`;
  });
  return bungkusTemplate('➕ <b>Tambah barang / orderan masuk</b>',
    `Tap template${open.length > 1 ? ' laporan yang dituju' : ''} untuk menyalin, tempel di kolom chat, isi angkanya, lalu kirim. Baris yang kosong diabaikan.`,
    blok, 'Contoh isi: Bakso Sapi : 6 · SF : 11rb');
}

// ===== TEMPLATE /berangkat & /pulang =====
const JUDUL_BERANGKAT = 'Laporan Berangkat';
const JUDUL_PULANG = 'Laporan Pulang';

// /berangkat: satu template untuk laporan berangkat baru
function templateBerangkat(db) {
  const nama = [], produk = [];
  for (const p of urutkanProduk(db.products)) if (!nama.includes(normNama(p.nama))) { nama.push(normNama(p.nama)); produk.push(p); }
  const t = [JUDUL_BERANGKAT, 'Tanggal : hari ini', `Cabang : ${db.shifts.length === 1 ? db.shifts[0].nama : ''}`.trimEnd(),
    ...(db.employees.length ? ['Karyawan :', 'Hadir : ya'] : []), 'Modal :', ...produk.map(p => `${p.nama} :`)].join('\n');
  const info = [`Pilihan cabang: ${db.shifts.map(s => esc(s.nama)).join(' · ') || '-'}`];
  if (db.employees.length) info.push(`Karyawan: ${db.employees.map(e => esc(e.nama)).join(' · ')} · <i>tanpa</i>`);
  return bungkusTemplate('🚚 <b>Laporan berangkat</b>',
    'Tap template untuk menyalin, tempel di kolom chat, isi, lalu kirim. Barang yang tidak dibawa biarkan kosong.',
    [`<pre>${esc(t)}</pre>`, info.join('\n')], 'Contoh isi: Cabang : Pleburan · Modal : 32rb · Bakso Ayam : 200 · Tanggal: hari ini / kemarin / 7-12-2026');
}

// /pulang: satu template per laporan terbuka, hanya barang yang dibawa
function templatePulang(db) {
  const open = db.laporan.filter(l => l.status !== 'completed');
  if (!open.length) return '⚠️ Tidak ada laporan berangkat yang masih terbuka. Kirim laporan berangkat dulu ya (/berangkat).';
  const blok = open.slice(0, 5).map(l => {
    const bawa = new Map(l.items.filter(i => Number(i.qty_bawa) > 0).map(i => [i.product_id, Number(i.qty_bawa)]));
    const produk = urutkanProduk(db.products.filter(p => bawa.has(p.id)));
    const t = [JUDUL_PULANG, `Laporan : #${l.id}`, ...produk.map(p => `${p.nama} (bawa ${qf(bawa.get(p.id))}) :`), 'Cash :', 'Qris :', 'SF :', 'Dana Keluar :', 'Ket Dana Keluar :'].join('\n');
    const ada = ['cash', 'qris', 'sf'].filter(k => Number(l[k]) > 0).map(k => `${k === 'sf' ? 'SF' : k === 'qris' ? 'QRIS' : 'Cash'} ${rp(l[k])}`);
    return `${lapLabel(l, db, open.length)}<pre>${esc(t)}</pre>${ada.length ? `\n<i>Sudah tercatat: ${ada.join(' · ')} — isi pembayaran saat pulang saja, nanti dijumlahkan.</i>` : ''}`;
  });
  return bungkusTemplate('🏠 <b>Laporan pulang</b>',
    `Tap template${open.length > 1 ? ' laporan yang dituju' : ''} untuk menyalin, tempel, isi SISA barang & pembayaran, lalu kirim. Habis = 0. Pembayaran yang tidak ada = 0.`,
    blok, 'Contoh isi: Bakso Ayam (bawa 200) : 10 · Cash : 150rb · Qris : 0 · Dana Keluar : 5rb · Ket Dana Keluar : parkir');
}

// Angka uang: 11000, 11.000, 11rb, 11k, 1,5jt
function parseUang(v) {
  let s = String(v || '').toLowerCase().replace(/\s|rp\.?/g, '');
  const m = s.match(/^([\d.,]+)(rb|ribu|k|jt|juta)?$/);
  if (!m) return null;
  let n = m[1];
  if (m[2]) n = n.replace(',', '.'); // 1,5jt / 11,5rb
  else n = n.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
  let x = Number(n);
  if (!Number.isFinite(x)) return null;
  if (m[2] === 'rb' || m[2] === 'ribu' || m[2] === 'k') x *= 1000;
  if (m[2] === 'jt' || m[2] === 'juta') x *= 1e6;
  return Math.round(x);
}
const parseQty = v => {
  const s = String(v || '').trim().toLowerCase();
  if (/^(habis|abis|hbs)$/.test(s)) return 0;
  const m = s.match(/^(\d+(?:[.,]\d+)?)/); return m ? Number(m[1].replace(',', '.')) : null;
};
// Tanggal: hari ini / kemarin / 2026-12-07 / 7-12-2026 / 7/12
function parseTanggal(v) {
  const s = String(v || '').trim().toLowerCase();
  const wib = off => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() - off * 86400e3));
  if (/^(hari ini|hr ini|sekarang|today)$/.test(s)) return wib(0);
  if (/^(kemarin|kmrn|kemaren)$/.test(s)) return wib(1);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let y, mo, d;
  if (m) [y, mo, d] = [m[1], m[2], m[3]].map(Number);
  else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2,4}))?$/))) { d = +m[1]; mo = +m[2]; y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : +wib(0).slice(0, 4); }
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Pecah template jadi {judul, baris:[{label, key, val}]}; label "(bawa 10)" diabaikan
function pecahForm(text) {
  const lines = String(text || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (!lines.length) return null;
  const baris = [];
  for (const ln of lines.slice(1)) {
    const m = ln.match(/^(.+?)\s*[:=]\s*(.*)$/);
    if (!m) continue;
    const label = m[1].replace(/\(.*?\)/g, '').trim();
    baris.push({ label, key: normNama(label), val: m[2].trim() });
  }
  return { judul: normNama(lines[0]), baris };
}
const planKosong = aksi => ({ aksi, tanggal: null, shift_id: null, employee_id: null, tanpa_karyawan: null, is_karyawan_hadir: null, modal_harian: null, dana_keluar: null, catatan_dana_keluar: null, cash: null, qris: null, sf: null, laporan_id: null, items: [], tidak_dikenali: [], catatan_ai: null });
const KUNCI_BAYAR = { cash: 'cash', tunai: 'cash', qris: 'qris', sf: 'sf', shopeefood: 'sf', shopee: 'sf' };
// Cari produk dari nama; bila nama sama di beberapa cabang, utamakan cabang shift
const cariProduk = (db, key, cabang, idsLaporan) => {
  const c = db.products.filter(x => normNama(x.nama) === key);
  return c.find(p => idsLaporan && idsLaporan.includes(p.id)) || c.find(p => cabang && p.cabang === cabang) || c[0] || null;
};

/** Baca template /tambah, /berangkat, atau /pulang yang sudah diisi. null = bukan template. */
function bacaTemplate(text, db) {
  const f = pecahForm(text);
  if (!f) return null;
  let aksi;
  if (f.judul.indexOf(normNama(JUDUL_TAMBAH)) === 0) aksi = 'tambah';
  else if (f.judul === normNama(JUDUL_BERANGKAT) && f.baris.length) aksi = 'berangkat';
  else if (f.judul === normNama(JUDUL_PULANG) && f.baris.length) aksi = 'pulang';
  else return null;
  const plan = planKosong(aksi);
  const salah = [];
  const tulis = b => `${b.label} : ${b.val}`;
  let cabang = null;

  // header dulu (cabang menentukan produk bila nama produk sama di beberapa cabang)
  for (const b of f.baris) {
    if (!b.val) continue;
    if (b.key === 'laporan') { const id = b.val.match(/\d+/); if (id) plan.laporan_id = Number(id[0]); b.done = true; }
    else if (aksi === 'berangkat' && b.key === 'tanggal') { b.done = true; plan.tanggal = parseTanggal(b.val); if (!plan.tanggal) salah.push(tulis(b)); }
    else if (aksi === 'berangkat' && (b.key === 'cabang' || b.key === 'shift')) {
      b.done = true;
      const k = normNama(b.val);
      const c = db.shifts.filter(s => normNama(s.nama) === k);
      const c2 = c.length ? c : db.shifts.filter(s => normNama(s.nama).includes(k) || k.includes(normNama(s.nama)));
      if (c2.length === 1) { plan.shift_id = c2[0].id; cabang = c2[0].cabang; } else salah.push(`${tulis(b)} (pilih: ${db.shifts.map(s => esc(s.nama)).join(', ')})`);
    }
    else if (aksi === 'berangkat' && b.key === 'karyawan') {
      b.done = true;
      const k = normNama(b.val);
      if (b.val === '-' || /^(tanpa|tanpakaryawan|tidakada|gaada|sendiri|kosong)$/.test(k)) plan.tanpa_karyawan = true;
      else {
        const c = db.employees.filter(e => normNama(e.nama) === k);
        const c2 = c.length ? c : db.employees.filter(e => normNama(e.nama).includes(k));
        if (c2.length === 1) plan.employee_id = c2[0].id; else salah.push(`${tulis(b)} (pilih: ${db.employees.map(e => esc(e.nama)).join(', ')}, atau "tanpa")`);
      }
    }
    else if (aksi === 'berangkat' && b.key === 'hadir') {
      b.done = true;
      const k = normNama(b.val);
      if (/^(ya|y|iya|hadir|masuk|1)$/.test(k)) plan.is_karyawan_hadir = true;
      else if (/^(tidak|tdk|ga|gak|nggak|enggak|no|absen|libur|0)$/.test(k)) plan.is_karyawan_hadir = false;
      else salah.push(`${tulis(b)} (isi ya / tidak)`);
    }
    else if (aksi === 'berangkat' && (b.key === 'modal' || b.key === 'modalharian')) { b.done = true; const n = parseUang(b.val); if (n === null) salah.push(tulis(b)); else plan.modal_harian = n; }
    else if (aksi === 'pulang' && b.key === 'danakeluar') { b.done = true; const n = b.val === '-' ? 0 : parseUang(b.val); if (n === null) salah.push(tulis(b)); else plan.dana_keluar = n; }
    else if (aksi === 'pulang' && /^(ketdanakeluar|keterangandanakeluar|catatandanakeluar|ket|keterangan|catatan)$/.test(b.key)) { b.done = true; if (b.val !== '-') plan.catatan_dana_keluar = b.val; }
  }
  if (aksi === 'berangkat' && plan.employee_id && plan.is_karyawan_hadir === null) plan.is_karyawan_hadir = true;
  let idsLaporan = null;
  if (aksi !== 'berangkat' && plan.laporan_id) { const l = db.laporan.find(x => x.id === plan.laporan_id); const sh = l && db.shifts.find(s => s.id === l.shift_id); cabang = sh ? sh.cabang : null; idsLaporan = l ? l.items.map(i => i.product_id) : null; }

  for (const b of f.baris) {
    if (b.done || !b.val || (b.val === '-' && aksi !== 'pulang')) continue;
    const pay = KUNCI_BAYAR[b.key];
    if (pay) {
      const n = b.val === '-' ? 0 : parseUang(b.val);
      if (n === null) salah.push(tulis(b));
      else if (aksi === 'tambah') { if (n > 0) plan[pay] = (plan[pay] || 0) + n; }
      else plan[pay] = (plan[pay] || 0) + n;
      continue;
    }
    if (['laporan', 'tanggal', 'cabang', 'shift', 'karyawan', 'hadir', 'modal', 'modalharian', 'danakeluar'].includes(b.key)) continue;
    const p = cariProduk(db, b.key, cabang, idsLaporan);
    const q = b.val === '-' ? 0 : parseQty(b.val);
    if (!p) { if (q !== null && q > 0) plan.tidak_dikenali.push(b.label); continue; }
    if (q === null) { salah.push(tulis(b)); continue; }
    if (aksi === 'tambah') { if (q > 0) plan.items.push({ product_id: p.id, nama_ditulis: b.label, qty_bawa: null, tambah_bawa: q, qty_sisa: null }); }
    else if (aksi === 'berangkat') { if (q > 0) plan.items.push({ product_id: p.id, nama_ditulis: b.label, qty_bawa: q, tambah_bawa: null, qty_sisa: null }); }
    else plan.items.push({ product_id: p.id, nama_ditulis: b.label, qty_bawa: null, tambah_bawa: null, qty_sisa: q });
  }
  return { aksi, plan, salah };
}
// nama lama (kompatibel)
const bacaTemplateTambah = bacaTemplate;

/** Jalankan hitung() lalu simpan draft/pending. Dipakai node Proses Jawaban AI & jalur template. */
function prosesPlan(plan, db, st) {
  st.pending = st.pending || {};
  let r;
  try { r = hitung(JSON.parse(JSON.stringify(plan)), db); }
  catch (e) { return { text: `⚠️ Error saat memproses: ${esc(e.message)}` }; }
  if (r.status === 'error') { delete st.draft; return { text: `⚠️ ${r.pesan}` }; }
  if (r.status === 'tanya') {
    st.draft = { plan, pertanyaan: r.pesan, ts: Date.now() };
    return { text: `${plan.catatan_ai ? '🧠 <i>' + esc(plan.catatan_ai) + '</i>\n\n' : ''}Data belum lengkap:\n\n${r.pesan}\n\n<i>Balas pesan ini untuk melengkapi, atau /batal.</i>` };
  }
  delete st.draft;
  return simpanPending(r, st);
}

// Simpan preview sebagai pending (hanya 1 preview aktif) → { text, token } untuk tombol ✅/❌
function simpanPending(r, st) {
  const token = Math.random().toString(36).slice(2, 10);
  st.pending = {};
  st.pending[token] = { sql: r.sql, final: r.final, aksi: r.aksi, ts: Date.now() };
  return { text: r.preview, token };
}

// ===== MANAJEMEN STOK: /tambahstok /kurangstok /editstok /cekstok + peringatan stok menipis =====
const JUDUL_STOK = { tambahstok: 'Tambah Stok Barang', kurangstok: 'Kurang Stok Barang', editstok: 'Edit Stok Barang' };
const MENU_STOK = {
  tambahstok: { ikon: '➕', judul: 'TAMBAH STOK', isi: 'jumlah yang <b>DITAMBAH</b>', contoh: 'Bakso Ayam : 50 · Dimsum : 20' },
  kurangstok: { ikon: '➖', judul: 'KURANG STOK', isi: 'jumlah yang <b>DIKURANGI</b>', contoh: 'Bakso Ayam : 10 · Dimsum : 5' },
  editstok: { ikon: '✏️', judul: 'EDIT STOK', isi: 'stok <b>BARU</b> (angka akhir, bukan selisih)', contoh: 'Bakso Ayam : 150 · Dimsum : 30' },
};

// Batas stok minimum. Stok di bawah angka ini → bot memberi peringatan "stok akan habis".
// Nama produk dicocokkan dengan "mengandung" (mis. 'Tahu' ikut 'Tahu Basah'). Ubah angka di sini bila perlu.
const STOK_MINIMUM = [['Bakso Sapi', 100], ['Bakso Ayam', 200], ['Dimsum', 15], ['Tahu', 15], ['Pangsit', 20], ['Bowl Besar', 30], ['Bowl Kecil', 30]];
const batasStok = p => {
  const n = normNama(p.nama);
  let best = null;
  for (const [k, m] of STOK_MINIMUM) { const kk = normNama(k); if (n.includes(kk) && (!best || kk.length > best.len)) best = { len: kk.length, min: m }; }
  return best ? best.min : null;
};

const daftarCabang = db => [...new Set(db.products.map(p => p.cabang).filter(Boolean))];
const labelCab = (p, db) => (daftarCabang(db).length > 1 && p.cabang ? ` (${esc(p.cabang)})` : '');

// Peringatan dari daftar SQL: hitung stok akhir tiap produk yang diubah, beri tanda bila di bawah batas.
// Dipakai semua jenis perubahan (berangkat, tambah, koreksi, hapus, tambah/kurang/edit stok).
function blokStokMenipis(sql, db) {
  const akhir = new Map();
  for (const s of sql) {
    const m = String(s).match(/^UPDATE products SET stok = (?:(stok) ([+-]) )?(-?\d+(?:\.\d+)?), .*WHERE id = (\d+)$/);
    if (!m) continue;
    const id = Number(m[4]), p = db.products.find(x => x.id === id);
    if (!p) continue;
    const cur = akhir.has(id) ? akhir.get(id) : Number(p.stok);
    akhir.set(id, m[1] ? r2(cur + (m[2] === '-' ? -1 : 1) * Number(m[3])) : Number(m[3]));
  }
  const baris = [];
  for (const [id, v] of akhir) {
    const p = db.products.find(x => x.id === id), min = batasStok(p);
    if (min === null || v >= min) continue;
    baris.push(`• <b>${esc(p.nama)}</b>${labelCab(p, db)}: ${v < 0 ? 'MINUS ' + qf(v) : v === 0 ? 'HABIS (0)' : 'sisa ' + qf(v)} <i>(batas minimum ${qf(min)})</i>`);
  }
  if (!baris.length) return '';
  return ['<b>🚨 PERINGATAN: STOK AKAN HABIS</b>', ...baris, '<i>Segera isi stok → /tambahstok</i>'].join('\n');
}

function daftarStokTeks(db) {
  return urutkanProduk(db.products).map(p => {
    const min = batasStok(p);
    return `• ${esc(p.nama)}${labelCab(p, db)}: <b>${qf(p.stok)}</b>${min !== null && p.stok < min ? ` ⚠️ <i>(min ${qf(min)})</i>` : ''}`;
  });
}

// /cekstok
function teksCekStok(db) {
  if (!db.products.length) return '⚠️ Master produk kosong.';
  const rendah = db.products.filter(p => { const m = batasStok(p); return m !== null && p.stok < m; });
  return [
    '<b>📦 Stok saat ini</b>',
    rendah.length ? `🚨 <b>${rendah.length} produk stoknya akan habis</b> (di bawah batas minimum, ditandai ⚠️)` : '✅ Semua stok di atas batas minimum.',
    '',
    ...daftarStokTeks(db),
    '',
    '<i>/tambahstok · /kurangstok · /editstok untuk mengubah stok.</i>',
  ].join('\n');
}

// Template /tambahstok, /kurangstok, /editstok: semua produk (1 baris per nama produk)
function templateStok(aksi, db) {
  const M = MENU_STOK[aksi];
  if (!db.products.length) return '⚠️ Master produk kosong.';
  const cab = daftarCabang(db), multi = cab.length > 1;
  const seen = new Set(), uniq = [];
  for (const p of urutkanProduk(db.products)) { const k = normNama(p.nama); if (!seen.has(k)) { seen.add(k); uniq.push(p); } }
  const t = [JUDUL_STOK[aksi], ...(multi ? ['Cabang :'] : []), ...uniq.map(p => `${p.nama}${multi ? '' : ' (stok ' + qf(p.stok) + ')'} :`)].join('\n');
  return bungkusTemplate(`${M.ikon} <b>${M.judul}</b>`,
    `Tap template untuk menyalin, tempel di kolom chat, isi ${M.isi}, lalu kirim. Baris yang kosong diabaikan.${multi ? ` Isi <b>Cabang</b> (${cab.map(esc).join(' · ')}) bila semua produk di satu cabang; bila dikosongkan dan produk ada di beberapa cabang, bot akan bertanya.` : ''}`,
    [`<pre>${esc(t)}</pre>`, '<b>📦 Stok saat ini:</b>\n' + daftarStokTeks(db).join('\n')], `Contoh isi: ${M.contoh}`);
}

// Pilih cabang dari ketikan user (nama / sebagian nama / nomor)
function pilihCabang(teks, opsi) {
  const s = String(teks || '').trim();
  if (/^\d+$/.test(s)) return opsi[Number(s) - 1] || null;
  const k = normNama(s);
  if (!k) return null;
  const c = opsi.filter(o => normNama(o) === k);
  const c2 = c.length ? c : opsi.filter(o => normNama(o).includes(k));
  return c2.length === 1 ? c2[0] : null;
}

/** Baca template stok yang sudah diisi. null = bukan template stok. */
function bacaTemplateStok(text, db) {
  const f = pecahForm(text);
  if (!f) return null;
  const aksi = Object.keys(JUDUL_STOK).find(a => f.judul.indexOf(normNama(JUDUL_STOK[a])) === 0);
  if (!aksi) return null;
  const salah = [], items = [];
  let cabangTeks = null;
  for (const b of f.baris) {
    if (!b.val || b.val === '-') continue;
    if (b.key === 'cabang') { cabangTeks = b.val; continue; }
    const q = parseQty(b.val);
    if (q === null) { salah.push(`${b.label} : ${b.val}`); continue; }
    items.push({ label: b.label, key: b.key, q });
  }
  return { aksi, items, cabangTeks, salah };
}

// Cocokkan baris template ke produk. cabang = dari baris "Cabang :" (berlaku semua); pilih = jawaban user untuk produk yang ada di >1 cabang.
function selesaikanStok(items, db, cabang, pilih) {
  const rows = [], salah = [], ambigu = [];
  const names = [...new Set(db.products.map(p => normNama(p.nama)))];
  for (const it of items) {
    let c = db.products.filter(p => normNama(p.nama) === it.key);
    if (!c.length && it.key.length >= 3) { const n = names.filter(x => x.includes(it.key)); if (n.length === 1) c = db.products.filter(p => normNama(p.nama) === n[0]); }
    if (!c.length) { salah.push(`${it.label} : produk tidak dikenali`); continue; }
    if (cabang) { c = c.filter(p => p.cabang === cabang); if (!c.length) { salah.push(`${it.label} : tidak ada di cabang ${cabang}`); continue; } }
    if (c.length > 1 && pilih) c = c.filter(p => p.cabang === pilih);
    if (!c.length) { salah.push(`${it.label} : tidak ada di cabang ${pilih}`); continue; }
    if (c.length > 1) { ambigu.push({ label: it.label, opsi: c.map(p => p.cabang || '-') }); continue; }
    rows.push({ p: c[0], q: it.q });
  }
  return { rows, salah, ambigu };
}

// Susun hasil preview/final (dipakai hitung() & prosesStok()) + peringatan stok menipis
function susunHasil(aksi, title, body, warn, sql, db) {
  const w = warn.length ? '\n\n<b>⚠️ Perhatian:</b>\n' + [...new Set(warn)].map(x => '• ' + x).join('\n') : '';
  const sw = blokStokMenipis(sql, db), swT = sw ? '\n\n' + sw : '';
  return {
    status: 'ok', aksi, sql,
    preview: `<b>${title.replace(/\{ID\}/g, '(baru)')} — PREVIEW</b>\n\n${body.replace(/\{ID\}/g, 'ini')}${w}${swT}\n\nSimpan ke POS?`,
    final: `<b>✅ ${title} — TERSIMPAN</b>\n\n${body}${swT}`,
  };
}

/** Proses isian template stok → preview + token (atau pertanyaan cabang / daftar salah). */
function prosesStok(r, db, st, pilih) {
  const { aksi, items, cabangTeks } = r;
  const M = MENU_STOK[aksi];
  const salahTxt = l => ({ text: `⚠️ Isian berikut tidak terbaca, mohon diperbaiki lalu kirim ulang template:\n${l.map(s => '• ' + esc(s)).join('\n')}` });
  const sal = [...r.salah];
  const cabangs = daftarCabang(db);
  let cabang = null;
  if (cabangTeks) { cabang = pilihCabang(cabangTeks, cabangs); if (!cabang) sal.push(`Cabang : ${cabangTeks} (pilih: ${cabangs.join(', ')})`); }
  if (sal.length) return salahTxt(sal);
  if (!items.length) return { text: 'ℹ️ Belum ada isian stok. Isi angka di baris produk, lalu kirim ulang.' };

  const s = selesaikanStok(items, db, cabang, pilih);
  if (s.salah.length) return salahTxt(s.salah);
  if (s.ambigu.length) {
    const opsi = [...new Set(s.ambigu.flatMap(a => a.opsi))];
    st.stokTanya = { aksi, items, opsi, ts: Date.now() };
    return { text: [
      '❓ Produk berikut ada di lebih dari satu cabang:',
      ...s.ambigu.map(a => `• ${esc(a.label)} — ${a.opsi.map(esc).join(' / ')}`),
      '', '<b>Cabang mana?</b> Balas dengan nama cabang atau nomor:', ...opsi.map((o, i) => `${i + 1}. ${esc(o)}`),
      '', '<i>Berlaku untuk produk di atas. /batal untuk membatalkan.</i>',
    ].join('\n') };
  }

  const ids = new Set(), sql = [], baris = [], warn = [], sama = [];
  for (const { p, q } of s.rows) {
    if (ids.has(p.id)) return salahTxt([`${p.nama} diisi lebih dari sekali`]);
    ids.add(p.id);
    const lama = Number(p.stok);
    let baru;
    if (aksi === 'tambahstok') { if (q <= 0) continue; baru = r2(lama + q); }
    else if (aksi === 'kurangstok') { if (q <= 0) continue; baru = r2(lama - q); }
    else baru = q;
    const delta = r2(baru - lama);
    if (delta === 0) { sama.push(p.nama); continue; }
    sql.push(aksi === 'editstok'
      ? `UPDATE products SET stok = ${sNum(baru)}, updated_at = ${NOW} WHERE id = ${sInt(p.id)}`
      : `UPDATE products SET stok = stok + ${sNum(delta)}, updated_at = ${NOW} WHERE id = ${sInt(p.id)}`);
    baris.push(`• <b>${esc(p.nama)}</b>${labelCab(p, db)}: ${qf(lama)} → <b>${qf(baru)}</b> <i>(${delta > 0 ? '+' : ''}${qf(delta)})</i>`);
    if (baru < 0) warn.push(`Stok ${esc(p.nama)} akan minus (${qf(baru)}).`);
  }
  if (!sql.length) return { text: 'ℹ️ Tidak ada perubahan stok (isian 0 atau sama dengan stok sekarang).' };
  sql.push(`SELECT ${sql.length} AS produk_diubah`);
  delete st.stokTanya;
  const body = [`<b>📦 ${baris.length} produk diubah:</b>`, ...baris, ...(sama.length ? ['', `<i>Tidak berubah (sama dengan stok sekarang): ${sama.map(esc).join(', ')}</i>`] : [])].join('\n');
  const h = susunHasil(aksi, `${M.ikon} ${M.judul}`, body, warn, sql, db);
  return simpanPending(h, st);
}

// Balasan user berisi nama cabang setelah bot bertanya "cabang mana?" → lanjutkan. null = bukan jawaban cabang.
function lanjutStokCabang(text, db, st) {
  const q = st.stokTanya;
  if (!q) return null;
  if (Date.now() - q.ts > 3600e3) { delete st.stokTanya; return null; }
  const c = pilihCabang(text, q.opsi);
  if (!c) return null;
  return prosesStok({ aksi: q.aksi, items: q.items, cabangTeks: null, salah: [] }, db, st, c);
}

// Ringkasan angka laporan yang BELUM pulang (berangkat / tambah / status)
function blokTerbuka(baris, pay) {
  // baris: [{p, bawa}] ; pay: {cash, qris, sf}
  let nilaiJual = 0, modalBawa = 0;
  for (const b of baris) { nilaiJual += b.p.harga * b.bawa; modalBawa += b.p.harga_beli * b.bawa; }
  const cash = pay.cash || 0, qris = pay.qris || 0, sf = pay.sf || 0, total = cash + qris + sf;
  return [
    '<b>📊 Ringkasan:</b>',
    `• Nilai jual (barang dibawa): <b>${rp(nilaiJual)}</b>`,
    `• Modal produk (barang dibawa): ${rp(modalBawa)}`,
    `• Total pembayaran: <b>${rp(total)}</b>${total ? ` <i>(Cash ${rp(cash)} · QRIS ${rp(qris)} · SF ${rp(sf)})</i>` : ''}`,
    `• Selisih pembayaran: <i>dihitung saat pulang (total pembayaran − omset terjual)</i>`,
  ];
}

// Tampilan satu laporan terbuka (untuk /status), format sama dengan preview
function tampilLaporanTerbuka(l, db) {
  const P = new Map(db.products.map(p => [p.id, p]));
  const sh = db.shifts.find(s => s.id === l.shift_id);
  const emp = db.employees.find(e => e.id === l.employee_id);
  const hadir = !!Number(l.is_karyawan_hadir);
  const baris = l.items.filter(i => Number(i.qty_bawa) > 0 && P.has(i.product_id)).map(i => ({ p: P.get(i.product_id), bawa: Number(i.qty_bawa) }));
  const pay = { cash: Number(l.cash) || 0, qris: Number(l.qris) || 0, sf: Number(l.sf) || 0 };
  return [
    `<b>🚚 LAPORAN #${l.id}</b> <i>(belum pulang)</i>`,
    `📅 ${tglIndo(l.tanggal)}`,
    `🏪 ${esc(sh ? sh.nama : 'shift ' + l.shift_id)}`,
    `👤 Karyawan: ${emp ? esc(emp.nama) + (hadir ? ' (hadir)' : ' (tidak hadir)') : '-'}`,
    `💰 Modal harian: <b>${rp(l.modal_harian)}</b>`,
    '',
    `<b>📦 Barang dibawa (${baris.length} produk):</b>`,
    ...(baris.length ? baris.map(b => `• ${esc(b.p.nama)} — <b>${qf(b.bawa)}</b> × ${rp(b.p.harga)} = ${rp(b.p.harga * b.bawa)}`) : ['• (belum ada barang)']),
    '',
    ...blokTerbuka(baris, pay),
  ].join('\n');
}

/**
 * Inti logika. plan = hasil AI yang dinormalisasi. Mengembalikan:
 *  { status: 'tanya', pesan }  -> data kurang, bot bertanya
 *  { status: 'error', pesan }  -> tidak bisa diproses
 *  { status: 'ok', aksi, preview, final, sql[] }
 */
function hitung(plan, db) {
  const P = new Map(db.products.map(p => [p.id, p]));
  const S = new Map(db.shifts.map(s => [s.id, s]));
  const E = new Map(db.employees.map(e => [e.id, e]));
  const L = new Map(db.laporan.map(l => [l.id, l]));
  const ask = [], warn = [];
  let aksi = plan.aksi;

  if (Array.isArray(plan.tidak_dikenali) && plan.tidak_dikenali.length) {
    ask.push(`❓ Produk/teks tidak dikenali: <b>${esc(plan.tidak_dikenali.join(', '))}</b>. Maksudnya produk yang mana?`);
  }
  const items = (Array.isArray(plan.items) ? plan.items : []).filter(it => {
    if (!P.has(Number(it.product_id))) { ask.push(`❓ Produk dengan id ${esc(it.product_id)} tidak ada di master produk.`); return false; }
    it.product_id = Number(it.product_id);
    return true;
  });
  for (const it of items) {
    for (const k of ['qty_bawa', 'tambah_bawa', 'qty_sisa']) {
      if (it[k] !== null && it[k] !== undefined && !isNum(it[k])) it[k] = null;
      if (isNum(it[k])) it[k] = Number(it[k]);
    }
    if ((it.qty_bawa ?? 0) < 0 || (it.qty_sisa ?? 0) < 0) return { status: 'error', pesan: `Jumlah ${esc(P.get(it.product_id).nama)} tidak boleh negatif.` };
  }
  for (const k of ['modal_harian', 'dana_keluar', 'cash', 'qris', 'sf']) {
    plan[k] = toNum(plan[k]);
    if (plan[k] !== null && plan[k] < 0) return { status: 'error', pesan: `Nilai ${k} tidak boleh negatif.` };
  }
  if (plan.tanggal && !/^\d{4}-\d{2}-\d{2}$/.test(plan.tanggal)) plan.tanggal = null;

  const pilihLaporan = (judul, filterFn) => {
    const list = db.laporan.filter(filterFn).slice(0, 10);
    if (!list.length) return null;
    return `${judul}\n${list.map(l => labelLaporan(l, db)).join('\n')}\n(sebutkan nomor laporannya, misal "laporan #${list[0].id}")`;
  };

  // ================= BERANGKAT =================
  if (aksi === 'berangkat') {
    const shift = S.get(Number(plan.shift_id));
    if (!plan.tanggal) ask.push('📅 Tanggal laporan? (misal: hari ini / 29-11-2026)');
    if (!shift) ask.push(`🏪 Cabang/shift mana?\n${daftarShift(db)}`);
    let employeeId = null, hadir = false;
    if (db.employees.length) {
      if (plan.tanpa_karyawan) { employeeId = null; hadir = false; }
      else if (!E.has(Number(plan.employee_id))) ask.push(`👤 Karyawan yang bertugas siapa? (atau tulis "tanpa karyawan")\n${daftarKaryawan(db)}`);
      else {
        employeeId = Number(plan.employee_id);
        if (plan.is_karyawan_hadir === null || plan.is_karyawan_hadir === undefined) ask.push('🙋 Karyawan hadir? (ya/tidak — menentukan gaji dihitung atau tidak)');
        else hadir = !!plan.is_karyawan_hadir;
      }
    }
    if (plan.modal_harian === null) ask.push('💰 Modal harian (modal awal) berapa? (tulis 0 jika tidak ada)');
    const bawa = [];
    for (const it of items) {
      const q = it.qty_bawa ?? it.tambah_bawa;
      if (isNum(q) && q > 0) {
        const ex = bawa.find(b => b.product_id === it.product_id);
        if (ex) ex.qty += q; else bawa.push({ product_id: it.product_id, qty: r2(q) });
      }
    }
    if (!bawa.length) ask.push('📦 Barang apa saja yang dibawa dan berapa jumlahnya?');
    if (ask.length) return { status: 'tanya', pesan: ask.join('\n\n') };

    const dup = db.laporan.filter(l => l.tanggal === plan.tanggal && l.shift_id === shift.id);
    if (dup.length) warn.push(`Sudah ada laporan di tanggal & shift yang sama: ${dup.map(d => '#' + d.id).join(', ')}`);
    if (db.employees.length === 0) warn.push('Master karyawan kosong → laporan tanpa karyawan, gaji tidak dihitung.');

    let totalJual = 0, totalBeli = 0;
    const baris = bawa.map(b => {
      const p = P.get(b.product_id);
      totalJual += p.harga * b.qty; totalBeli += p.harga_beli * b.qty;
      if (p.cabang && shift.cabang && p.cabang !== shift.cabang) warn.push(`${esc(p.nama)} terdaftar di cabang "${esc(p.cabang)}", bukan "${esc(shift.cabang)}".`);
      if (Number(p.stok) < b.qty) warn.push(`Stok master ${esc(p.nama)} kurang (stok ${qf(p.stok)}, dibawa ${qf(b.qty)}).`);
      return `• ${esc(p.nama)} — <b>${qf(b.qty)}</b> × ${rp(p.harga)} = ${rp(p.harga * b.qty)}`;
    });
    const emp = employeeId ? E.get(employeeId) : null;
    const body = [
      `📅 ${tglIndo(plan.tanggal)}`,
      `🏪 ${esc(shift.nama)}`,
      `👤 Karyawan: ${emp ? esc(emp.nama) + (hadir ? ' (hadir)' : ' (tidak hadir)') : '-'}`,
      `💰 Modal harian: <b>${rp(plan.modal_harian)}</b>`,
      '',
      `<b>📦 Barang dibawa (${bawa.length} produk):</b>`,
      ...baris,
      '',
      ...blokTerbuka(bawa.map(b => ({ p: P.get(b.product_id), bawa: b.qty })), { cash: 0, qris: 0, sf: 0 }),
    ].join('\n');

    const sql = [];
    sql.push(`INSERT INTO laporan_pulang (tanggal, shift_id, user_id, admin_id, employee_id, is_karyawan_hadir, cash, qris, sf, total_pembayaran, modal_harian, dana_keluar, catatan_dana_keluar, ma_50, catatan_stok, status, stock_refill_items, created_at, updated_at) VALUES (${sDate(plan.tanggal)}, ${sInt(shift.id)}, NULL, ${sInt(db.admin_id)}, ${sIdOrNull(employeeId)}, ${hadir ? 1 : 0}, 0, 0, 0, 0, ${sInt(plan.modal_harian)}, 0, NULL, NULL, NULL, 'submitted_by_admin', '[]', ${NOW}, ${NOW})`);
    sql.push('SET @lp_id = LAST_INSERT_ID()');
    sql.push(`INSERT INTO laporan_pulang_items (laporan_pulang_id, product_id, qty_bawa, qty_sisa, created_at, updated_at) VALUES ${bawa.map(b => `(@lp_id, ${sInt(b.product_id)}, ${sNum(b.qty)}, 0, ${NOW}, ${NOW})`).join(', ')}`);
    for (const b of bawa) sql.push(`UPDATE products SET stok = stok - ${sNum(b.qty)}, updated_at = ${NOW} WHERE id = ${sInt(b.product_id)}`);
    sql.push('SELECT @lp_id AS laporan_id');
    return finish('berangkat', '🚚 LAPORAN BERANGKAT {ID}', body + '\n\n<i>Saat pulang, cukup kirim sisa barang & pembayaran (Cash/QRIS/SF). Sebut nomor laporan {ID} bila ada lebih dari satu laporan terbuka.</i>', warn, sql);
  }

  // ================= HAPUS =================
  if (aksi === 'hapus') {
    const lap = L.get(Number(plan.laporan_id));
    if (!lap) {
      const p = pilihLaporan('🗑️ Laporan mana yang mau dihapus?', () => true);
      return p ? { status: 'tanya', pesan: p } : { status: 'error', pesan: 'Tidak ada laporan yang bisa dihapus.' };
    }
    plan.laporan_id = lap.id;
    const done = lap.status === 'completed';
    const sql = [guardSql(lap)], baris = [];
    for (const it of lap.items) {
      const back = r2(Number(it.qty_bawa) - (done ? Number(it.qty_sisa) : 0));
      const p = P.get(it.product_id);
      if (back !== 0) sql.push(`UPDATE products SET stok = stok + ${sNum(back)}, updated_at = ${NOW} WHERE id = ${sInt(it.product_id)}`);
      baris.push(`• ${esc(p ? p.nama : 'produk ' + it.product_id)}: stok +${qf(back)}`);
    }
    sql.push(`DELETE FROM sale_items WHERE sale_id IN (SELECT id FROM sales WHERE laporan_pulang_id = ${sInt(lap.id)})`);
    sql.push(`DELETE FROM sales WHERE laporan_pulang_id = ${sInt(lap.id)}`);
    sql.push(`DELETE FROM laporan_pulang_items WHERE laporan_pulang_id = ${sInt(lap.id)}`);
    sql.push(`DELETE FROM laporan_pulang WHERE id = ${sInt(lap.id)}`);
    sql.push(`SELECT ${sInt(lap.id)} AS laporan_id`);
    const body = [`Laporan ${labelLaporan(lap, db)}`, done ? `Data penjualan (Summary) terkait ikut dihapus.` : '', '', '<b>Stok dikembalikan:</b>', ...baris].join('\n');
    return finish('hapus', `🗑️ HAPUS LAPORAN #${lap.id}`, body, warn, sql);
  }

  // ================= PULANG / KOREKSI / TAMBAH =================
  // tambah = menambah barang (mis. pesanan ShopeeFood) ke laporan, pembayaran yang disebut DITAMBAHKAN ke yang sudah tercatat.
  if (aksi === 'pulang' || aksi === 'koreksi' || aksi === 'tambah') {
    const aksiAwal = aksi;
    const isTambah = aksi === 'tambah';
    let lap = L.get(Number(plan.laporan_id));
    if (!lap) {
      const open = db.laporan.filter(l => l.status !== 'completed');
      let cand = open;
      if (plan.shift_id) cand = cand.filter(l => l.shift_id === Number(plan.shift_id));
      if (plan.tanggal) cand = cand.filter(l => l.tanggal === plan.tanggal);
      const autoPick = aksi === 'pulang' || isTambah;
      if (autoPick && cand.length === 1 && !plan.laporan_id) lap = cand[0];
      else if (autoPick && open.length === 0 && !plan.laporan_id) return { status: 'error', pesan: isTambah ? 'Tidak ada laporan berangkat yang masih terbuka untuk ditambah barang. Sebut nomor laporannya (misal "laporan #191 tambah ...") atau kirim laporan berangkat dulu.' : 'Tidak ada laporan berangkat yang masih terbuka. Kirim laporan berangkat dulu ya.' };
      else {
        const p = aksi === 'pulang'
          ? pilihLaporan('🏠 Ini laporan pulang untuk laporan berangkat yang mana?', l => l.status !== 'completed')
          : isTambah && !plan.laporan_id
            ? pilihLaporan('➕ Barang tambahan ini untuk laporan yang mana?', l => l.status !== 'completed')
            : pilihLaporan(plan.laporan_id ? `Laporan #${esc(plan.laporan_id)} tidak ditemukan di daftar terbaru. Pilih salah satu:` : '✏️ Laporan mana yang mau dikoreksi?', () => true);
        return { status: 'tanya', pesan: p || 'Laporan tidak ditemukan.' };
      }
    }
    const wasDone = lap.status === 'completed';
    const hasPayOrSisa = ['cash', 'qris', 'sf'].some(k => plan[k] !== null) || items.some(i => isNum(i.qty_sisa));
    if (aksi === 'pulang' && wasDone) { aksi = 'koreksi'; warn.push(`Laporan #${lap.id} sudah selesai sebelumnya → diproses sebagai KOREKSI.`); }
    if (aksi === 'koreksi' && !wasDone && hasPayOrSisa) aksi = 'pulang';
    if (isTambah) {
      // "tambah bakso sapi 6" = tambah_bawa; qty_bawa tanpa tambah_bawa juga dianggap tambahan. Sisa diabaikan.
      for (const it of items) {
        if (!isNum(it.tambah_bawa) && isNum(it.qty_bawa)) it.tambah_bawa = it.qty_bawa;
        it.qty_bawa = null;
        it.qty_sisa = null;
        if (isNum(it.tambah_bawa) && it.tambah_bawa < 0) return { status: 'error', pesan: `Jumlah tambahan ${esc(P.get(it.product_id).nama)} tidak boleh negatif.` };
      }
      if (!items.some(i => isNum(i.tambah_bawa) && i.tambah_bawa > 0) && !['cash', 'qris', 'sf'].some(k => plan[k] !== null)) {
        return { status: 'tanya', pesan: `➕ Barang apa yang mau ditambahkan ke laporan ${labelLaporan(lap, db)}, dan berapa jumlahnya?` };
      }
    }
    plan.laporan_id = lap.id;
    plan.aksi = aksi;

    // header
    // tanggal & shift hanya boleh DIUBAH lewat koreksi; pada laporan pulang dipakai untuk mencari laporan saja
    const bolehUbahHeader = aksiAwal === 'koreksi';
    const shiftId = bolehUbahHeader && plan.shift_id && S.has(Number(plan.shift_id)) ? Number(plan.shift_id) : lap.shift_id;
    const tanggal = bolehUbahHeader && plan.tanggal ? plan.tanggal : lap.tanggal;
    let employeeId = lap.employee_id, hadir = !!Number(lap.is_karyawan_hadir);
    if (plan.tanpa_karyawan) { employeeId = null; hadir = false; }
    else if (plan.employee_id && E.has(Number(plan.employee_id))) employeeId = Number(plan.employee_id);
    if (plan.is_karyawan_hadir !== null && plan.is_karyawan_hadir !== undefined) hadir = !!plan.is_karyawan_hadir;
    const modal = plan.modal_harian ?? Number(lap.modal_harian);
    const danaKeluar = plan.dana_keluar ?? Number(lap.dana_keluar);
    const catatanDK = plan.catatan_dana_keluar ?? null;
    // pembayaran yang sudah tercatat di laporan (mis. dari tambahan pesanan ShopeeFood sebelum pulang)
    const tercatat = { cash: Number(lap.cash) || 0, qris: Number(lap.qris) || 0, sf: Number(lap.sf) || 0 };
    let cash = plan.cash, qris = plan.qris, sf = plan.sf;
    if (isTambah) { cash = tercatat.cash + (cash || 0); qris = tercatat.qris + (qris || 0); sf = tercatat.sf + (sf || 0); }
    else if (wasDone) { cash = cash ?? tercatat.cash; qris = qris ?? tercatat.qris; sf = sf ?? tercatat.sf; }
    else if (aksiAwal === 'pulang') {
      // pulang: yang disebut saat pulang DITAMBAHKAN ke yang sudah tercatat
      if (cash !== null) cash += tercatat.cash;
      if (qris !== null) qris += tercatat.qris;
      if (sf !== null) sf += tercatat.sf;
    }
    else if (aksi === 'koreksi') { cash = tercatat.cash; qris = tercatat.qris; sf = tercatat.sf; }
    // koreksi -> pulang (laporan terbuka, pembayaran disebut): nilai yang disebut = total ("sf jadi 20rb"), sisanya pakai yang tercatat
    else { cash = cash ?? (tercatat.cash || null); qris = qris ?? (tercatat.qris || null); sf = sf ?? (tercatat.sf || null); }
    const final = wasDone || aksi === 'pulang';
    const adaTercatat = !wasDone && (tercatat.cash || tercatat.qris || tercatat.sf);

    // items
    const rows = new Map(lap.items.map(i => [i.product_id, { id: i.id, product_id: i.product_id, oldBawa: Number(i.qty_bawa), oldSisa: Number(i.qty_sisa), bawa: Number(i.qty_bawa), sisa: wasDone ? Number(i.qty_sisa) : null }]));
    for (const it of items) {
      let r = rows.get(it.product_id);
      if (!r) {
        r = { id: null, product_id: it.product_id, oldBawa: 0, oldSisa: 0, bawa: 0, sisa: null };
        rows.set(it.product_id, r);
      }
      if (isNum(it.qty_bawa)) r.bawa = r2(it.qty_bawa);
      else if (isNum(it.tambah_bawa)) r.bawa = r2(r.bawa + it.tambah_bawa);
      if (isNum(it.qty_sisa)) r.sisa = r2(it.qty_sisa);
      // tambah ke laporan yang sudah selesai: produk baru dianggap terjual semua (sisa 0)
      if (isTambah && wasDone && r.sisa === null) r.sisa = 0;
      if (r.id === null && r.bawa <= 0) ask.push(`📦 ${esc(P.get(it.product_id).nama)} tidak ada di laporan berangkat. Berapa jumlah yang dibawa?`);
    }
    if (final) {
      const miss = [...rows.values()].filter(r => r.bawa > 0 && r.sisa === null).map(r => esc(P.get(r.product_id)?.nama || r.product_id));
      if (miss.length) ask.push(`📦 Sisa untuk produk berikut berapa? (tulis 0 / "habis" jika habis)\n${miss.map(m => '• ' + m).join('\n')}`);
      const payMiss = [['cash', 'Cash'], ['qris', 'QRIS'], ['sf', 'ShopeeFood (SF)']].filter(([k]) => ({ cash, qris, sf })[k] === null).map(([k, n]) => tercatat[k] && !wasDone ? `${n} (sudah tercatat ${rp(tercatat[k])}, akan dijumlahkan)` : n);
      if (payMiss.length) ask.push(`💵 Pembayaran ${payMiss.join(', ')} berapa? (tulis 0 jika tidak ada${adaTercatat ? ' tambahan lagi' : ''})`);
      for (const r of rows.values()) if (r.sisa !== null && r.sisa > r.bawa) ask.push(`⚠️ Sisa ${esc(P.get(r.product_id).nama)} (${qf(r.sisa)}) lebih besar dari jumlah bawa (${qf(r.bawa)}). Mohon dicek.`);
    }
    if (ask.length) return { status: 'tanya', pesan: ask.join('\n\n') };

    // perubahan (untuk koreksi)
    const changes = [];
    const cmp = (label, a, b, f = x => x) => { if (String(a ?? '') !== String(b ?? '')) changes.push(`• ${label}: ${f(a)} → <b>${f(b)}</b>`); };
    cmp('Tanggal', lap.tanggal, tanggal, tglIndo);
    cmp('Shift', S.get(lap.shift_id)?.nama, S.get(shiftId)?.nama, esc);
    cmp('Karyawan', E.get(lap.employee_id)?.nama || '-', E.get(employeeId)?.nama || '-', esc);
    cmp('Karyawan hadir', !!Number(lap.is_karyawan_hadir) ? 'ya' : 'tidak', hadir ? 'ya' : 'tidak');
    cmp('Modal harian', Number(lap.modal_harian), modal, rp);
    cmp('Dana keluar', Number(lap.dana_keluar), danaKeluar, rp);
    if (wasDone || isTambah) { cmp(wasDone ? 'Cash' : 'Cash tercatat', Number(lap.cash), cash, rp); cmp(wasDone ? 'QRIS' : 'QRIS tercatat', Number(lap.qris), qris, rp); cmp(wasDone ? 'SF' : 'SF tercatat', Number(lap.sf), sf, rp); }
    for (const r of rows.values()) {
      const n = esc(P.get(r.product_id)?.nama || r.product_id);
      if (r.oldBawa !== r.bawa) changes.push(`• Bawa ${n}: ${qf(r.oldBawa)} → <b>${qf(r.bawa)}</b>`);
      if (wasDone && r.oldSisa !== r.sisa) changes.push(`• Sisa ${n}: ${qf(r.oldSisa)} → <b>${qf(r.sisa)}</b>`);
    }
    if (isTambah && !changes.length) return { status: 'tanya', pesan: `➕ Tidak ada perubahan untuk laporan ${labelLaporan(lap, db)}. Barang apa yang mau ditambahkan?` };
    if (aksi === 'koreksi' && !changes.length && !catatanDK) return { status: 'tanya', pesan: `✏️ Apa yang mau dikoreksi dari laporan ${labelLaporan(lap, db)}?` };

    // stok & SQL item
    const sql = [guardSql(lap)];
    let omset = 0, modalProduk = 0, nilaiJual = 0;
    const barisItem = [], saleItems = [], barisTerbuka = [];
    for (const r of rows.values()) {
      const p = P.get(r.product_id);
      const oldEff = -r.oldBawa + (wasDone ? r.oldSisa : 0);
      const newEff = r.bawa > 0 ? (-r.bawa + (final ? r.sisa : 0)) : 0;
      const delta = r2(newEff - oldEff);
      if (delta !== 0) {
        sql.push(`UPDATE products SET stok = stok + ${sNum(delta)}, updated_at = ${NOW} WHERE id = ${sInt(r.product_id)}`);
        if (Number(p.stok) + delta < 0) warn.push(`Stok master ${esc(p.nama)} akan minus (${qf(Number(p.stok) + delta)}).`);
      }
      const sisaDb = final ? r.sisa : 0;
      if (r.id && r.bawa <= 0) sql.push(`DELETE FROM laporan_pulang_items WHERE id = ${sInt(r.id)}`);
      else if (r.id) { if (r.bawa !== r.oldBawa || sisaDb !== r.oldSisa) sql.push(`UPDATE laporan_pulang_items SET qty_bawa = ${sNum(r.bawa)}, qty_sisa = ${sNum(sisaDb)}, updated_at = ${NOW} WHERE id = ${sInt(r.id)}`); }
      else if (r.bawa > 0) sql.push(`INSERT INTO laporan_pulang_items (laporan_pulang_id, product_id, qty_bawa, qty_sisa, created_at, updated_at) VALUES (${sInt(lap.id)}, ${sInt(r.product_id)}, ${sNum(r.bawa)}, ${sNum(sisaDb)}, ${NOW}, ${NOW})`);
      if (r.bawa <= 0) continue;
      nilaiJual += p.harga * r.bawa;
      barisTerbuka.push({ p, bawa: r.bawa });
      if (final) {
        const terjual = Math.max(0, r2(r.bawa - r.sisa));
        omset += p.harga * terjual;
        if (p.harga_beli > 0) modalProduk += p.harga_beli * terjual;
        if (terjual > 0) saleItems.push({ product_id: p.id, qty: terjual, harga: p.harga, subtotal: Math.round(p.harga * terjual) });
        barisItem.push(`• ${esc(p.nama)}: bawa ${qf(r.bawa)}, sisa ${qf(r.sisa)}, <b>terjual ${qf(terjual)}</b> = ${rp(p.harga * terjual)}`);
      } else {
        barisItem.push(`• ${esc(p.nama)} — <b>${qf(r.bawa)}</b> × ${rp(p.harga)} = ${rp(p.harga * r.bawa)}`);
      }
    }

    const total = (cash || 0) + (qris || 0) + (sf || 0);
    omset = Math.round(omset); modalProduk = Math.round(modalProduk);
    const selisih = total - omset;
    const gaji = hitungGaji(total, hadir);
    const untungKotor = omset - modalProduk - modal;
    const untungBersih = untungKotor - gaji + selisih;
    const untungTanpaKaryawan = untungKotor + selisih;

    sql.push(`UPDATE laporan_pulang SET tanggal = ${sDate(tanggal)}, shift_id = ${sInt(shiftId)}, employee_id = ${sIdOrNull(employeeId)}, is_karyawan_hadir = ${hadir ? 1 : 0}, cash = ${sInt(cash || 0)}, qris = ${sInt(qris || 0)}, sf = ${sInt(sf || 0)}, total_pembayaran = ${sInt(total)}, modal_harian = ${sInt(modal)}, dana_keluar = ${sInt(danaKeluar)}${catatanDK !== null ? `, catatan_dana_keluar = ${sStr(catatanDK)}` : ''}, status = '${final ? 'completed' : 'submitted_by_admin'}', updated_at = ${NOW} WHERE id = ${sInt(lap.id)}`);

    if (final) {
      const saleCols = `user_id = ${sInt(db.admin_id)}, tanggal = ${sDate(tanggal)}, shift_id = ${sInt(shiftId)}, modal_awal = ${sInt(modalProduk)}, modal_harian = ${sInt(modal)}, cash = ${sInt(cash)}, qris = ${sInt(qris)}, sf = ${sInt(sf)}, dana_keluar = ${sInt(danaKeluar)}, dana_masuk = ${sInt(total)}, selisih_dana = ${sInt(danaKeluar - total)}, omset_penjualan = ${sInt(omset)}, is_karyawan_hadir = ${hadir ? 1 : 0}, employee_id = ${hadir ? sIdOrNull(employeeId) : 'NULL'}, gaji_karyawan = ${sInt(gaji)}, untung_kotor = ${sInt(untungKotor)}, untung_bersih = ${sInt(untungBersih)}, untung_bersih_tanpa_karyawan = ${sInt(untungTanpaKaryawan)}, selisih_pembayaran = ${sInt(selisih)}, selisih_uang_penjualan = 0`;
      if (lap.sale_id) {
        sql.push(`UPDATE sales SET ${saleCols}, catatan = ${sStr('Diperbarui dari Laporan Pulang #' + lap.id + ' (Telegram)')}, updated_at = ${NOW} WHERE id = ${sInt(lap.sale_id)}`);
        sql.push(`SET @sale_id = ${sInt(lap.sale_id)}`);
        sql.push(`DELETE FROM sale_items WHERE sale_id = @sale_id`);
      } else {
        sql.push(`INSERT INTO sales SET ${saleCols}, laporan_pulang_id = ${sInt(lap.id)}, omset_bubuk = 0, omset_topping = 0, biaya_packaging = 0, catatan = ${sStr('Otomatis dibuat dari Laporan Pulang #' + lap.id + ' (Telegram)')}, created_at = ${NOW}, updated_at = ${NOW}`);
        sql.push('SET @sale_id = LAST_INSERT_ID()');
      }
      if (saleItems.length) sql.push(`INSERT INTO sale_items (sale_id, product_id, qty, harga_satuan, subtotal, created_at, updated_at) VALUES ${saleItems.map(s => `(@sale_id, ${sInt(s.product_id)}, ${sNum(s.qty)}, ${sInt(s.harga)}, ${sInt(s.subtotal)}, ${NOW}, ${NOW})`).join(', ')}`);
    }
    sql.push(`SELECT ${sInt(lap.id)} AS laporan_id`);

    const emp = employeeId ? E.get(employeeId) : null;
    const head = [`📅 ${tglIndo(tanggal)}`, `🏪 ${esc(S.get(shiftId)?.nama || '-')}`, `👤 Karyawan: ${emp ? esc(emp.nama) + (hadir ? ' (hadir)' : ' (tidak hadir)') : '-'}`];
    const parts = [...head, ''];
    if ((aksi === 'koreksi' || isTambah) && changes.length) parts.push(isTambah ? '<b>➕ Tambahan:</b>' : '<b>✏️ Perubahan:</b>', ...changes, '');
    // rincian "tercatat + saat pulang" pada laporan pulang
    const payLine = (label, k, v) => {
      const t = aksiAwal === 'pulang' && !wasDone ? tercatat[k] : 0;
      return `• ${label}: ${rp(v)}${t ? ` <i>(tercatat ${rp(t)} + ${rp(v - t)})</i>` : ''}`;
    };
    if (final) {
      parts.push('<b>📦 Penjualan:</b>', ...barisItem, '',
        '<b>💵 Pembayaran:</b>', payLine('Cash', 'cash', cash), payLine('QRIS', 'qris', qris), payLine('ShopeeFood', 'sf', sf), `• <b>Total: ${rp(total)}</b>`, '',
        '<b>📊 Hasil:</b>',
        `• Nilai jual (barang dibawa): ${rp(nilaiJual)}`,
        `• Omset (harga terjual): ${rp(omset)}`,
        `• Total pembayaran: ${rp(total)}`,
        `• Selisih pembayaran: ${selisih >= 0 ? '+' : ''}${rp(selisih)} ${selisih > 0 ? '(lebih bayar)' : selisih < 0 ? '(kurang bayar)' : ''}`,
        `• Modal produk (terjual): ${rp(modalProduk)}`,
        `• Modal harian: ${rp(modal)}`,
        `• Untung kotor: ${rp(untungKotor)}`,
        `• Gaji karyawan: ${rp(gaji)}`,
        `• <b>Untung bersih: ${rp(untungBersih)}</b>`);
      if (danaKeluar) parts.push(`• Dana keluar: ${rp(danaKeluar)}`);
    } else {
      parts.push(`💰 Modal harian: ${rp(modal)}`, '', '<b>📦 Barang dibawa:</b>', ...barisItem, '', ...blokTerbuka(barisTerbuka, { cash, qris, sf }));
      if (cash || qris || sf) parts.push('', '<i>Saat pulang, cukup sebut pembayaran sisanya — akan dijumlahkan dengan yang sudah tercatat.</i>');
    }
    const title = aksi === 'pulang' ? `🏠 LAPORAN PULANG #${lap.id}` : isTambah ? `➕ TAMBAH BARANG LAPORAN #${lap.id}` : `✏️ KOREKSI LAPORAN #${lap.id}`;
    return finish(aksi, title, parts.join('\n'), warn, sql);
  }

  return { status: 'error', pesan: 'Jenis laporan tidak dikenali.' };

  function finish(aksi, title, body, warn, sql) { return susunHasil(aksi, title, body, warn, sql, db); }
}

const potong = t => t.length > 4000 ? t.slice(0, 3990) + '\n…' : t;
const plain = t => String(t).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// ===== AKHIR LIB =====
