// ===== FORMAT HASIL SIMPAN =====
const k = $('Proses Konfirmasi').first().json;
const rows = $input.all().map(i => i.json);
const err = rows.find(x => x.error || (x.message !== undefined && x.itemIndex !== undefined));
if (err) {
  const msg = String(err.error?.message || err.message || JSON.stringify(err.error || err));
  const basi = /more than 1 row|cek_laporan_tidak_berubah/i.test(msg);
  return [{ json: { chatId: k.chatId, text: basi
    ? '⚠️ <b>Tidak disimpan.</b> Laporan tersebut sudah berubah/dihapus (mungkin diedit dari aplikasi POS) setelah preview dibuat. Semua perubahan dibatalkan. Silakan kirim ulang laporannya.'
    : `⚠️ <b>Gagal menyimpan ke POS.</b> Semua perubahan dibatalkan (rollback).\n<code>${msg.replace(/&/g, '&amp;').replace(/</g, '&lt;').slice(0, 600)}</code>` } }];
}
const id = rows.map(x => x.laporan_id).filter(v => v !== undefined && v !== null).pop();
let text = k.final.replace(/\{ID\}/g, id ? '#' + id : '');
if (k.aksi === 'hapus') text = text.replace('— TERSIMPAN', '— TERHAPUS');
text += `\n\n🕒 ${new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }).format(new Date())} WIB`;
return [{ json: { chatId: k.chatId, text: text.length > 4000 ? text.slice(0, 3990) + '\n…' : text } }];
