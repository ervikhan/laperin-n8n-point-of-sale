// ===== SIAPKAN TRANSKRIPSI PESAN SUARA =====
const r = $('Router').first().json;
const item = $input.first();
const gagal = text => [{ json: { chatId: r.chatId, gagal: true, text } }];

if (item.json && item.json.error) return gagal('⚠️ Gagal mengunduh pesan suara dari Telegram. Coba kirim ulang ya.');
if (!item.binary || !item.binary.data) return gagal('⚠️ File suara tidak ditemukan. Coba kirim ulang ya.');

const buf = await this.helpers.getBinaryDataBuffer(0, 'data');
if (!buf || !buf.length) return gagal('⚠️ File suara kosong. Coba rekam ulang ya.');
if (buf.length > 15 * 1024 * 1024) return gagal('⚠️ Pesan suara terlalu besar. Kirim yang lebih pendek ya.');

let mime = String(r.mime || item.binary.data.mimeType || 'audio/ogg').split(';')[0].trim().toLowerCase();
if (!/^audio\//.test(mime)) mime = 'audio/ogg';

const instruksi = `Transkripsikan pesan suara ini menjadi teks apa adanya (umumnya Bahasa Indonesia, bisa bercampur bahasa Jawa/Inggris).
Aturan:
- Tulis HANYA isi ucapan, tanpa penjelasan, tanpa tanda kutip, tanpa label pembicara.
- Tulis angka dengan digit: "dua ratus" → 200, "tiga puluh dua ribu" → 32rb, "seratus lima puluh ribu" → 150rb, "satu koma lima juta" → 1,5jt, "setengah" → 0,5.
- Pertahankan istilah: cash, QRIS, SF/ShopeeFood, modal, sisa, bawa, berangkat, pulang, koreksi, hapus, laporan, nomor laporan ("laporan seratus sembilan puluh satu" → laporan #191).
- Nama produk tulis sejelas mungkin (contoh: bakso ayam, bakso sapi, dimsum, pangsit, tahu basah, bowl besar, es teh, nasi ayam katsu, nugget).
- Jika tidak ada ucapan yang jelas, balas persis: [TIDAK_TERDENGAR]`;

return [{
  json: {
    chatId: r.chatId,
    gagal: false,
    geminiBody: {
      contents: [{ role: 'user', parts: [{ text: instruksi }, { inline_data: { mime_type: mime, data: buf.toString('base64') } }] }],
      generationConfig: { temperature: 0 },
    },
  },
}];
