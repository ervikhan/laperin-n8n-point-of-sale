// ===== PROSES HASIL TRANSKRIPSI =====
const chatId = $('Siapkan Transkripsi').first().json.chatId;
const g = bacaGemini($input.first().json);
const escT = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

if (!g.ok) return [{ json: { chatId, ok: false, text: '🎙️ Pesan suara belum bisa diproses.\n' + pesanErrorGemini(g, cadanganDipakai('Gemini Suara Cadangan')) } }];

const cand = g.data.candidates?.[0];
let teks = (cand?.content?.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join(' ').trim();
teks = teks.replace(/^["“'`]+|["”'`]+$/g, '').replace(/\s+\n/g, '\n').trim();

if (!teks || /\[TIDAK_TERDENGAR\]/i.test(teks) || teks.length < 2) {
  return [{ json: { chatId, ok: false, text: '🎙️ Maaf, suaranya kurang jelas. Coba rekam ulang di tempat yang lebih tenang, atau ketik pesannya ya.' } }];
}
teks = teks.slice(0, 2000);
return [{ json: { chatId, ok: true, text: teks, tampil: `🎙️ <i>${escT(teks)}</i>` } }];
