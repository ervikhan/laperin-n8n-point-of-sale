// ===== FORMAT JAWABAN CHAT -> HTML Telegram =====
const c = $('Siapkan Chat').first().json;
const res = $input.first().json;
const st = $getWorkflowStaticData('global');
st.chat = Array.isArray(st.chat) ? st.chat : [];

const escH = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escA = s => escH(s).replace(/"/g, '&quot;');

// Markdown (gaya Gemini) -> subset HTML yang didukung Telegram
function md2html(md) {
  const blocks = [], inl = [];
  let s = String(md).replace(/```[\w+-]*\n?([\s\S]*?)```/g, (m, code) => { blocks.push('<pre>' + escH(code.replace(/\n$/, '')) + '</pre>'); return `\u0000${blocks.length - 1}\u0000`; });
  s = s.replace(/`([^`\n]+)`/g, (m, code) => { inl.push('<code>' + escH(code) + '</code>'); return `\u0001${inl.length - 1}\u0001`; });
  s = escH(s);
  s = s.replace(/^#{1,6}\s+(.+)$/gm, (m, t) => '<b>' + t.replace(/\*\*/g, '') + '</b>');
  s = s.replace(/^(\s*)[*-]\s+/gm, '$1• ');
  s = s.replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>');
  s = s.replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?![*\w])/g, '$1<i>$2</i>');
  s = s.replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>');
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, (m, t, u) => `<a href="${u.replace(/"/g, '&quot;')}">${t}</a>`);
  s = s.replace(/\u0001(\d+)\u0001/g, (m, i) => inl[i]).replace(/\u0000(\d+)\u0000/g, (m, i) => blocks[i]);
  return s;
}
// Pastikan tag seimbang; bila tidak, kirim teks polos (lebih baik daripada pesan gagal terkirim)
function tagSeimbang(h) {
  const stack = [];
  const re = /<(\/?)(b|i|u|s|code|pre|a)(\s[^>]*)?>/g;
  let m;
  while ((m = re.exec(h))) {
    if (!m[1]) stack.push(m[2]);
    else if (stack.pop() !== m[2]) return false;
  }
  return stack.length === 0;
}
const aman = md => { const h = md2html(md); return tagSeimbang(h) ? h : escH(md); };

// Pecah teks panjang (batas Telegram 4096 karakter) di batas paragraf/baris
function pecah(t, max = 3500) {
  const out = [];
  let sisa = t;
  while (sisa.length > max) {
    let i = sisa.lastIndexOf('\n\n', max);
    if (i < max * 0.5) i = sisa.lastIndexOf('\n', max);
    if (i < max * 0.5) i = sisa.lastIndexOf(' ', max);
    if (i <= 0) i = max;
    out.push(sisa.slice(0, i).trim());
    sisa = sisa.slice(i).trim();
  }
  if (sisa) out.push(sisa);
  return out;
}

const pre = $('Proses Jawaban AI').first().json.pre || '';
const g = bacaGemini(res);
if (!g.ok) return [{ json: { chatId: c.chatId, text: pre + pesanErrorGemini(g, cadanganDipakai('Gemini Chat Cadangan')) } }];

const cand = g.data.candidates?.[0];
const teks = (cand?.content?.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join('').trim();
if (!teks) {
  const alasan = cand?.finishReason || res.promptFeedback?.blockReason || '';
  return [{ json: { chatId: c.chatId, text: pre + (/SAFETY|BLOCK|PROHIBITED/i.test(alasan) ? 'Maaf, saya tidak bisa menjawab pertanyaan itu 🙏' : 'Maaf, saya belum bisa menjawab. Coba tanyakan dengan kalimat lain ya.') } }];
}

// simpan riwayat (10 tanya-jawab terakhir)
st.chat.push({ role: 'user', text: String(c.userText).slice(0, 2000) }, { role: 'model', text: teks.slice(0, 3000) });
st.chat = st.chat.slice(-20);
st.chatTs = Date.now();

// sumber dari Google Search (maks. 3)
const seen = new Set();
const sumber = (cand?.groundingMetadata?.groundingChunks || [])
  .map(g => g.web).filter(w => w && w.uri && !seen.has(w.title || w.uri) && seen.add(w.title || w.uri)).slice(0, 3);

const potongan = pecah(teks).map(aman);
if (pre) potongan[0] = pre + potongan[0];
if (sumber.length) {
  potongan[potongan.length - 1] += '\n\n🔎 <i>Sumber:</i> ' + sumber.map(w => `<a href="${escA(w.uri)}">${escH(w.title || 'link')}</a>`).join(' · ');
}
return potongan.map(t => ({ json: { chatId: c.chatId, text: t } }));
