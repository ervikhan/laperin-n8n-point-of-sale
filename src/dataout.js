// ===== FORMAT JAWABAN DATA (angka dari database, bukan dari AI) =====
const k = $('Proses Jawaban AI').first().json;
const spec = k.spec;
const row = $input.first().json;

if (row.error || (row.message !== undefined && row.itemIndex !== undefined)) {
  const msg = String(row.error?.message || row.message || JSON.stringify(row.error));
  return [{ json: { chatId: k.chatId, text: (k.pre || '') + `⚠️ Gagal mengambil data dari POS.\n<code>${esc(msg).slice(0, 500)}</code>` } }];
}

const J = n => parseJsonCol(row[n]);
const shiftNama = id => (spec.shifts.find(s => s.id === Number(id)) || {}).nama || `shift ${id}`;
const prodNama = id => (spec.produk[id] || {}).nama || `produk ${id}`;
const num = v => Number(v) || 0;
const persen = (a, b) => {
  a = num(a); b = num(b);
  if (b === 0) return a === 0 ? '±0%' : 'baru';
  const p = Math.round(((a - b) / Math.abs(b)) * 1000) / 10;
  return (p > 0 ? '▲ ' : p < 0 ? '▼ ' : '±') + angka(Math.abs(p)) + '%';
};
const LABEL = { n: 'Jumlah laporan', omset: 'Omset', dana_masuk: 'Total pembayaran', cash: 'Cash', qris: 'QRIS', sf: 'ShopeeFood', selisih: 'Selisih pembayaran', modal_awal: 'Modal produk', modal_harian: 'Modal harian', untung_kotor: 'Untung kotor', gaji: 'Gaji karyawan', untung_bersih: 'Untung bersih', dana_keluar: 'Dana keluar' };
const fmt = (key, v) => key === 'n' ? angka(v) : rp(v);
const banding = (key, a, b) => b ? ` <i>(${spec.B.pendek}: ${fmt(key, b[key])}, ${persen(a[key], b[key])})</i>` : '';

const L = [];
if (k.pre) L.push(k.pre.trim(), '');
L.push('<b>📊 DATA LAPER.IN</b>');
L.push(`🏪 ${spec.shiftIds.length ? spec.shiftIds.map(id => esc(shiftNama(id))).join(', ') : 'Semua cabang'}`);
const pakaiPeriode = spec.jenis.some(j => ['ringkasan', 'produk', 'gaji', 'daftar_laporan'].includes(j));
if (pakaiPeriode) {
  L.push(`📅 ${esc(spec.A.label)}${spec.periodeDefault ? ' <i>(periode tidak disebut)</i>' : ''}`);
  if (spec.B && spec.jenis.some(j => ['ringkasan', 'produk'].includes(j))) L.push(`🔁 Dibanding: ${esc(spec.B.label)}`);
}

// ---------- RINGKASAN ----------
if (spec.jenis.includes('ringkasan')) {
  const a = J('a_total')[0] || {}, b = spec.B ? (J('b_total')[0] || {}) : null;
  L.push('');
  if (!num(a.n)) {
    L.push('Belum ada penjualan tercatat di periode ini.' + (b && num(b.n) ? ` (${esc(spec.B.pendek)}: omset ${rp(b.omset)}, untung bersih ${rp(b.untung_bersih)})` : ''));
  } else {
    if (spec.fokus) L.push(`👉 <b>${LABEL[spec.fokus]}: ${fmt(spec.fokus, a[spec.fokus])}</b>${banding(spec.fokus, a, b)}`, '');
    L.push(`🧾 ${angka(a.n)} laporan · ${angka(a.hari)} hari jualan${b ? ` <i>(${esc(spec.B.pendek)}: ${angka(b.n)} laporan)</i>` : ''}`);
    L.push('', '<b>💵 Pembayaran</b>');
    for (const key of ['cash', 'qris', 'sf']) L.push(`• ${LABEL[key]}: ${rp(a[key])}${banding(key, a, b)}`);
    L.push(`• <b>Total: ${rp(a.dana_masuk)}</b>${banding('dana_masuk', a, b)}`);
    L.push('', '<b>📈 Hasil</b>');
    for (const key of ['omset', 'selisih', 'modal_awal', 'modal_harian', 'untung_kotor', 'gaji']) L.push(`• ${LABEL[key]}: ${rp(a[key])}${banding(key, a, b)}`);
    L.push(`• <b>Untung bersih: ${rp(a.untung_bersih)}</b>${banding('untung_bersih', a, b)}`);
    if (num(a.dana_keluar)) L.push(`• Dana keluar: ${rp(a.dana_keluar)}`);
    if (num(a.hari) > 1) L.push(`• Rata-rata untung bersih/hari: ${rp(num(a.untung_bersih) / num(a.hari))}`);
  }

  if (spec.rincian === 'cabang') {
    const kunci = spec.fokus && spec.fokus !== 'n' ? spec.fokus : 'untung_bersih';
    const g = J('a_grup'), bg = new Map(J('b_grup').map(x => [Number(x.g), x]));
    const ids = spec.shiftIds.length ? spec.shiftIds : [...new Set([...g.map(x => Number(x.g)), ...bg.keys()])];
    const baris = ids.map(id => ({ id, a: g.find(x => Number(x.g) === id) || null, b: bg.get(id) || null }))
      .sort((x, y) => num(y.a?.[kunci]) - num(x.a?.[kunci]));
    if (baris.length) {
      L.push('', `<b>🏪 Per cabang</b> (urut ${LABEL[kunci].toLowerCase()})`);
      baris.forEach((r, i) => {
        const medal = baris.length > 1 && r.a ? ['🥇', '🥈', '🥉'][i] || '•' : '•';
        if (!r.a) { L.push(`${medal} <b>${esc(shiftNama(r.id))}</b>: belum ada penjualan${r.b ? ` <i>(${esc(spec.B.pendek)}: ${rp(r.b[kunci])})</i>` : ''}`); return; }
        L.push(`${medal} <b>${esc(shiftNama(r.id))}</b>`);
        L.push(`   Omset ${rp(r.a.omset)} · Untung bersih ${rp(r.a.untung_bersih)} · ${angka(r.a.n)} laporan`);
        if (spec.B) L.push(`   <i>${esc(spec.B.pendek)}: ${LABEL[kunci].toLowerCase()} ${fmt(kunci, r.b?.[kunci])} (${persen(r.a[kunci], r.b?.[kunci])})</i>`);
      });
    }
  }
  if (spec.rincian === 'hari') {
    const g = J('a_grup').sort((x, y) => x.g.localeCompare(y.g));
    if (g.length) {
      const tampil = g.slice(-31);
      L.push('', '<b>📆 Per hari</b>');
      if (g.length > tampil.length) L.push(`<i>(menampilkan ${tampil.length} hari terakhir dari ${g.length})</i>`);
      for (const x of tampil) L.push(`• ${tglPendek(x.g)}: omset ${rp(x.omset)} · untung ${rp(x.untung_bersih)}${num(x.n) > 1 ? ` (${x.n} lap)` : ''}`);
      const best = [...g].sort((x, y) => num(y.untung_bersih) - num(x.untung_bersih))[0];
      if (g.length > 1) L.push(`⭐ Untung tertinggi: ${tglPendek(best.g)} (${rp(best.untung_bersih)})`);
    }
  }
  const terbuka = num(row.a_terbuka);
  if (terbuka) L.push('', `ℹ️ ${terbuka} laporan masih <b>belum pulang</b> di periode ini sehingga belum dihitung.`);
}

// ---------- PRODUK ----------
if (spec.jenis.includes('produk')) {
  const a = J('a_produk').sort((x, y) => num(y.qty) - num(x.qty));
  const bm = new Map(J('b_produk').map(x => [Number(x.id), x]));
  L.push('', spec.productIds.length ? '<b>📦 Penjualan produk</b>' : '<b>🏆 Produk terlaris</b>');
  const daftar = spec.productIds.length ? spec.productIds.map(id => a.find(x => Number(x.id) === id) || { id, qty: 0, nilai: 0 }) : a.slice(0, 10);
  if (!daftar.length) L.push('Belum ada produk terjual di periode ini.');
  daftar.forEach((x, i) => {
    const b = bm.get(Number(x.id));
    L.push(`${i + 1}. ${esc(prodNama(x.id))} — <b>${angka(x.qty)}</b> terjual · ${rp(x.nilai)}${spec.B ? ` <i>(${esc(spec.B.pendek)}: ${angka(b?.qty)}, ${persen(x.qty, b?.qty)})</i>` : ''}`);
  });
  if (!spec.productIds.length && a.length) {
    const tot = a.reduce((s, x) => s + num(x.nilai), 0);
    L.push(`Total nilai produk terjual: ${rp(tot)}`);
  }
}

// ---------- STOK ----------
if (spec.jenis.includes('stok')) {
  L.push('', '<b>📦 Stok saat ini</b> <i>(stok master sekarang, tidak tergantung periode)</i>');
  if (!spec.stok || !spec.stok.length) L.push('Produk tidak ditemukan.');
  let cab = null;
  for (const p of spec.stok || []) {
    if (p.cabang !== cab && !spec.productIds.length) { cab = p.cabang; L.push(`<i>${esc(cab)}</i>`); }
    L.push(`• ${esc(p.nama)}: <b>${angka(p.stok)}</b>${num(p.stok) <= 0 ? ' ❗ habis' : num(p.stok) <= 20 ? ' ⚠️ menipis' : ''}`);
  }
}

// ---------- GAJI ----------
if (spec.jenis.includes('gaji')) {
  const g = J('a_gaji').sort((x, y) => num(y.gaji) - num(x.gaji));
  L.push('', '<b>👤 Gaji karyawan</b>');
  if (!g.length) L.push('Belum ada gaji tercatat di periode ini (tidak ada karyawan terdaftar yang hadir pada laporan).');
  for (const x of g) L.push(`• ${esc(spec.karyawan[x.employee_id] || 'karyawan #' + x.employee_id)}: ${angka(x.hari)} hari · <b>${rp(x.gaji)}</b> <i>(omset ${rp(x.omset)})</i>`);
  if (g.length > 1) L.push(`Total: <b>${rp(g.reduce((s, x) => s + num(x.gaji), 0))}</b>`);
  L.push('<i>Gaji sesuai laporan pulang: 20% total pembayaran + Rp5.000 per kelipatan Rp100rb. Menu Penggajian di aplikasi menghitung dari omset, jadi angkanya bisa sedikit berbeda.</i>');
}

// ---------- DAFTAR LAPORAN ----------
if (spec.jenis.includes('daftar_laporan')) {
  const d = J('a_laporan'), n = num(row.a_laporan_n);
  L.push('', `<b>🗂️ Daftar laporan</b> (${angka(n)})`);
  if (!d.length) L.push('Tidak ada laporan di periode ini.');
  for (const x of d) L.push(`• <b>#${x.id}</b> ${tglPendek(x.tanggal)} — ${esc(shiftNama(x.shift_id))} — ${x.status === 'completed' ? `untung ${rp(x.untung)}` : '⏳ belum pulang'}`);
  if (n > d.length) L.push(`<i>(menampilkan ${d.length} terbaru dari ${n})</i>`);
  if (d.length) L.push('<i>Ketik "isi laporan #nomor" untuk detail.</i>');
}

// ---------- DETAIL LAPORAN ----------
if (spec.jenis.includes('detail_laporan')) {
  const d = parseJsonCol(row.detail);
  L.push('');
  if (!d || !d.id) L.push(`Laporan #${spec.laporan_id} tidak ditemukan.`);
  else {
    const selesai = d.status === 'completed';
    L.push(`<b>🧾 Laporan #${d.id}</b> — ${selesai ? '✅ selesai' : '⏳ belum pulang'}`);
    L.push(`📅 ${tglIndo(d.tanggal)}`, `🏪 ${esc(shiftNama(d.shift_id))}`);
    if (d.employee_id) L.push(`👤 ${esc(spec.karyawan[d.employee_id] || 'karyawan #' + d.employee_id)}${num(d.hadir) ? ' (hadir)' : ' (tidak hadir)'}`);
    L.push(`💰 Modal harian: ${rp(d.modal_harian)}`);
    L.push('', '<b>📦 Barang</b>');
    for (const it of (d.items || [])) {
      const p = spec.produk[it.product_id] || { nama: 'produk ' + it.product_id, harga: 0 };
      const terjual = Math.max(0, num(it.bawa) - num(it.sisa));
      L.push(selesai
        ? `• ${esc(p.nama)}: bawa ${angka(it.bawa)}, sisa ${angka(it.sisa)}, <b>terjual ${angka(terjual)}</b>`
        : `• ${esc(p.nama)}: bawa <b>${angka(it.bawa)}</b>`);
    }
    if (selesai) {
      L.push('', '<b>💵 Pembayaran</b>', `• Cash: ${rp(d.cash)}`, `• QRIS: ${rp(d.qris)}`, `• ShopeeFood: ${rp(d.sf)}`, `• <b>Total: ${rp(num(d.cash) + num(d.qris) + num(d.sf))}</b>`);
      if (d.sale) {
        L.push('', '<b>📈 Hasil</b>', `• Omset: ${rp(d.sale.omset)}`, `• Selisih pembayaran: ${rp(d.sale.selisih)}`, `• Modal produk: ${rp(d.sale.modal_awal)}`, `• Untung kotor: ${rp(d.sale.untung_kotor)}`, `• Gaji: ${rp(d.sale.gaji)}`, `• <b>Untung bersih: ${rp(d.sale.untung_bersih)}</b>`);
      }
      if (num(d.dana_keluar)) L.push(`• Dana keluar: ${rp(d.dana_keluar)}${d.catatan_dana_keluar ? ' (' + esc(d.catatan_dana_keluar) + ')' : ''}`);
    }
  }
}

return pecahPesan(L.join('\n')).map(t => ({ json: { chatId: k.chatId, text: t } }));
