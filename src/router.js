// ===== ROUTER: filter pengirim, perintah, dan arah alur =====
const ADMIN_TELEGRAM_ID = 123456789;
// ==== MODEL GEMINI — ubah di sini bila Google mengganti/menghapus model ====
// utama: obrolan & transkripsi suara (cadangan untuk pembaca pesan)
// lite : pembaca pesan/laporan (cadangan untuk obrolan & suara)
const MODELS = { utama: 'gemini-2.5-flash', lite: 'gemini-3.5-flash-lite' };
const st = $getWorkflowStaticData('global');
st.pending = st.pending || {};
const now = Date.now();
for (const [k, v] of Object.entries(st.pending)) if (now - v.ts > 6 * 3600e3) delete st.pending[k];
if (st.draft && now - st.draft.ts > 60 * 60e3) delete st.draft;

const u = $input.first().json;
const BANTUAN = [
  '<b>🤖 Laperin POS Bot</b>',
  '',
  'Kirim laporan dengan bahasa bebas, contoh:',
  '',
  '<b>🚚 Berangkat</b>',
  '<i>Berangkat hari ini Pleburan, modal 32rb. Bawa bakso ayam 200, bakso sapi 100, dimsum 20, pangsit 45, bowl besar 15</i>',
  '',
  '<b>🏠 Pulang</b>',
  '<i>Pulang. Sisa bakso ayam 10, dimsum 2, lainnya habis. Cash 150rb, qris 100rb, SF 200rb</i>',
  '',
  '<b>➕ Tambah barang / orderan masuk</b>: <i>laporan hari ini tambah bakso sapi 6 shopeefood 11rb</i> (SF dijumlahkan saat pulang)',
  '<b>✏️ Koreksi</b>: <i>Koreksi #191 qris jadi 120rb, sisa bakso ayam 4</i>',
  '<b>🗑️ Hapus</b>: <i>Hapus laporan #191</i>',
  '',
  'Setiap laporan akan ditampilkan PREVIEW dulu → tekan ✅ Simpan untuk masuk ke POS.',
  '',
  '<b>📊 Tanya data</b> (angka langsung dari database POS):',
  '<i>untung bersih pleburan bulan ini</i>',
  '<i>omset minggu ini vs minggu lalu</i>',
  '<i>bandingkan pleburan dan indraprasta bulan ini</i>',
  '<i>omset per hari minggu ini</i> · <i>produk terlaris bulan lalu</i>',
  '<i>stok bakso ayam</i> · <i>gaji karyawan bulan ini</i>',
  '<i>laporan apa saja minggu ini</i> · <i>isi laporan #191</i>',
  '',
  '<b>🎙️ Pesan suara</b>: semua laporan & pertanyaan di atas juga bisa dikirim lewat voice note. Bot menampilkan transkripnya dulu.',
  '',
  '<b>💬 Ngobrol</b>: tanya apa saja seperti ke Gemini biasa, contoh <i>ini hari apa?</i>, <i>siapa presiden Indonesia?</i>, <i>cara edit laporan berangkat gimana?</i>',
  '',
  '<b>📦 Kelola Stok Barang</b>:',
  '/cekstok — lihat stok semua produk (yang menipis ditandai ⚠️)',
  '/tambahstok — template tambah stok (stok + jumlah)',
  '/kurangstok — template kurang stok (stok − jumlah)',
  '/editstok — template ubah stok ke angka baru',
  'Bot memberi peringatan 🚨 bila stok di bawah batas: bakso sapi 100, bakso ayam 200, dimsum 15, tahu 15, pangsit 20, bowl besar 30, bowl kecil 30.',
  '',
  '/batal — batalkan laporan yang sedang berjalan',
  '/berangkat — template laporan berangkat (tap untuk salin, isi, kirim)',
  '/tambah — template tambah barang / orderan masuk',
  '/pulang — template laporan pulang (sisa barang + pembayaran)',
  '/status — lihat laporan yang belum pulang',
  '/reset — hapus riwayat obrolan',
].join('\n');

if (u.callback_query) {
  const cq = u.callback_query;
  if (cq.from?.id !== ADMIN_TELEGRAM_ID) return [];
  const [aksi, token] = String(cq.data || '').split(':');
  return [{ json: { models: MODELS, route: 'confirm', chatId: cq.message?.chat?.id ?? cq.from.id, callbackId: cq.id, aksi, token } }];
}

const m = u.message || u.edited_message;
if (!m || m.from?.id !== ADMIN_TELEGRAM_ID) return [];
const chatId = m.chat.id;
const text = String(m.text || m.caption || '').trim();
const audio = m.voice || m.audio || (m.document && /^audio\//.test(m.document.mime_type || '') ? m.document : null);
if (!text && audio) {
  if ((audio.duration || 0) > 300) return [{ json: { models: MODELS, route: 'reply', chatId, text: '🎙️ Pesan suara maksimal 5 menit ya. Kirim yang lebih pendek.' } }];
  if ((audio.file_size || 0) > 15 * 1024 * 1024) return [{ json: { models: MODELS, route: 'reply', chatId, text: '🎙️ File suara terlalu besar (maks. 15 MB).' } }];
  return [{ json: { models: MODELS, route: 'voice', chatId, fileId: audio.file_id, mime: audio.mime_type || 'audio/ogg' } }];
}
if (!text) return [{ json: { models: MODELS, route: 'reply', chatId, text: 'Kirim laporan dalam bentuk teks atau pesan suara 🎙️ ya 🙏' } }];

const cmd = text.toLowerCase().split(/[\s@]/)[0];
if (cmd === '/start' || cmd === '/help' || cmd === '/bantuan') return [{ json: { models: MODELS, route: 'reply', chatId, text: BANTUAN } }];
if (cmd === '/reset') {
  st.chat = []; delete st.chatTs;
  return [{ json: { models: MODELS, route: 'reply', chatId, text: '🧹 Riwayat obrolan dihapus. Mulai obrolan baru!' } }];
}
if (cmd === '/batal') {
  const ada = !!st.draft || !!st.stokTanya || Object.keys(st.pending).length > 0;
  delete st.draft; delete st.stokTanya; st.pending = {};
  return [{ json: { models: MODELS, route: 'reply', chatId, text: ada ? '❎ Percakapan & preview yang belum disimpan dibatalkan.' : 'Tidak ada yang perlu dibatalkan.' } }];
}

// Jawaban teks "ya/simpan" untuk preview terakhir
const tokens = Object.keys(st.pending).sort((a, b) => st.pending[b].ts - st.pending[a].ts);
if (tokens.length && /^(ya|y|ok|oke|simpan|lanjut|gas|benar|betul)[.!]*$/i.test(text)) return [{ json: { models: MODELS, route: 'confirm', chatId, callbackId: null, aksi: 'ok', token: tokens[0] } }];
if (tokens.length && /^(tidak|batal|ga|gak|nggak|no|cancel)[.!]*$/i.test(text)) return [{ json: { models: MODELS, route: 'confirm', chatId, callbackId: null, aksi: 'no', token: tokens[0] } }];

// /tambah, /berangkat, /pulang, /tambahstok, /kurangstok, /editstok, /cekstok -> template (tanpa AI)
const FORM = { '/tambah': 'tambah', '/berangkat': 'berangkat', '/pulang': 'pulang', '/tambahstok': 'tambahstok', '/kurangstok': 'kurangstok', '/editstok': 'editstok', '/cekstok': 'cekstok' }[cmd] || null;
return [{ json: { models: MODELS, route: 'ai', chatId, text: cmd === '/status' ? 'tampilkan status laporan yang belum pulang' : FORM ? 'template ' + FORM : text, isStatus: cmd === '/status', isTambahForm: FORM === 'tambah', form: FORM } }];
