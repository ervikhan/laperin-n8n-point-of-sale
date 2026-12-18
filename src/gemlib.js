// ===== LIB GEMINI: baca respons (fullResponse + neverError) & pesan error ramah =====
/**
 * j = output node HTTP Gemini. Bentuk yang mungkin:
 *  - { statusCode, body, headers }   (fullResponse, neverError)
 *  - { error: {...} }                (gagal jaringan/timeout, onError=continue)
 *  - { candidates: [...] }           (respons langsung)
 */
function bacaGemini(j) {
  if (!j) return { ok: false, status: 0, err: null };
  if (j.error && j.statusCode === undefined) return { ok: false, status: 0, err: j.error };
  let body = j.statusCode !== undefined ? j.body : j;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = { error: { message: body.slice(0, 300) } }; } }
  const status = j.statusCode !== undefined ? Number(j.statusCode) : (body && body.error ? Number(body.error.code) || 500 : 200);
  if (status >= 200 && status < 300 && body && !body.error) return { ok: true, status, data: body };
  return { ok: false, status, err: (body && body.error) || { message: 'HTTP ' + status } };
}

function pesanErrorGemini(g, pakaiCadangan) {
  const e = g.err || {};
  const raw = JSON.stringify(e);
  const msg = String(e.message || '');
  const cad = pakaiCadangan ? ' (model cadangan juga sudah dicoba)' : '';
  if (g.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    if (/PerDay/i.test(raw)) {
      return `⏳ <b>Kuota harian Gemini habis</b>${cad}.\nKuota pulih otomatis setiap hari sekitar pukul 14.00–15.00 WIB. Perintah /status, /help, dan /batal tetap bisa dipakai.`;
    }
    const m = raw.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
    const detik = m ? Math.max(5, Math.ceil(Number(m[1]))) : 60;
    return `⏳ <b>Terlalu banyak permintaan ke Gemini</b> dalam waktu singkat${cad}.\nCoba kirim ulang sekitar <b>${detik} detik</b> lagi.`;
  }
  if (g.status === 503 || g.status === 500 || /UNAVAILABLE|overloaded/i.test(raw)) return `⚠️ Server Gemini sedang sibuk${cad}. Coba lagi sebentar lagi ya.`;
  if (g.status === 400 && /API key|API_KEY/i.test(raw)) return '⚠️ <b>API key Gemini tidak valid.</b> Periksa credential "Gemini API Key" (Name harus <code>x-goog-api-key</code>).';
  if (g.status === 404 || /no longer available|is not found|not supported for generateContent/i.test(raw)) {
    const saran = (raw.match(/models\/(gemini-[\w.-]+)/g) || []).map(x => x.replace('models/', '')).filter((v, i, a) => a.indexOf(v) === i);
    return `⚠️ <b>Model Gemini sudah tidak tersedia</b>${cad}.\nGanti nama model di node <b>Router</b> (baris <code>const MODELS</code>), lalu Save & Publish.${saran.length ? '\nInfo dari Google: <code>' + saran.join(', ').replace(/</g, '&lt;') + '</code>' : ''}`;
  }
  if (g.status === 403) return '⚠️ API key Gemini tidak punya izin untuk model ini. Periksa API key di Google AI Studio.';
  if (g.status === 0) return `⚠️ Tidak bisa terhubung ke Gemini (jaringan/timeout). Coba lagi sebentar lagi.\n<code>${String(msg || raw).replace(/&/g, '&amp;').replace(/</g, '&lt;').slice(0, 200)}</code>`;
  return `⚠️ Gemini mengembalikan error ${g.status || ''}${cad}.\n<code>${msg.replace(/&/g, '&amp;').replace(/</g, '&lt;').slice(0, 300)}</code>`;
}
const cadanganDipakai = nama => { try { return !!$(nama).first(); } catch (e) { return false; } };
// ===== AKHIR LIB GEMINI =====

// Pesan masuk: teks asli, atau teks hasil transkripsi pesan suara
function ambilPesan() {
  const r = $('Router').first().json;
  if (r.route !== 'voice') return r;
  const t = $('Proses Transkrip').first().json;
  return { ...r, text: t.text, isStatus: false };
}
// Awalan balasan: tampilkan transkrip agar pengguna tahu apa yang didengar bot
function awalanSuara() {
  try { const r = $('Router').first().json; if (r.route !== 'voice') return ''; return $('Proses Transkrip').first().json.tampil + '\n\n'; } catch (e) { return ''; }
}
