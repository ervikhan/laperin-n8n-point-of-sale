// ===== PROSES JAWABAN GEMINI -> preview / pertanyaan =====
const chatId = $('Siapkan Prompt AI').first().json.chatId;
const db = bacaDb($('Ambil Data Master').first().json);
const st = $getWorkflowStaticData('global');
st.pending = st.pending || {};
const res = $input.first().json;

const pre = awalanSuara();
const out = (text, extra = {}) => [{ json: { chatId, text: potong(pre + text), ...extra } }];

const g = bacaGemini(res);
if (!g.ok) return out(pesanErrorGemini(g, cadanganDipakai('Gemini Cadangan')));
let plan;
try {
  const raw = g.data.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || '').join('') || '';
  plan = JSON.parse(raw.replace(/^```(json)?|```$/g, '').trim());
} catch (e) {
  return out('⚠️ Maaf, AI tidak mengembalikan data yang bisa dibaca. Coba tulis ulang laporannya ya.');
}
if (!plan || plan.aksi === 'lainnya') {
  // bukan laporan -> serahkan ke mode obrolan (draft laporan yang sedang ditanyakan tetap disimpan)
  return [{ json: { chatId, mode: 'chat', pre } }];
}

// "lainnya habis": semua produk di laporan yang belum disebut -> sisa 0
plan.items = Array.isArray(plan.items) ? plan.items : [];
if (plan.sisa_lainnya_habis) {
  const target = db.laporan.find(l => l.id === Number(plan.laporan_id)) ||
    (db.laporan.filter(l => l.status !== 'completed').length === 1 ? db.laporan.find(l => l.status !== 'completed') : null);
  if (target) {
    for (const it of target.items) {
      const ada = plan.items.find(x => Number(x.product_id) === it.product_id && x.qty_sisa !== null && x.qty_sisa !== undefined);
      if (!ada) {
        const x = plan.items.find(y => Number(y.product_id) === it.product_id);
        if (x) x.qty_sisa = 0; else plan.items.push({ product_id: it.product_id, qty_sisa: 0 });
      }
    }
  }
}

// tanya data -> query baca (SELECT) yang dibangun dari kode, bukan oleh AI
if (plan.aksi === 'tanya_data') {
  let q;
  try { q = bangunQueryData(plan, db); } catch (e) { return out(`⚠️ Tidak bisa menyusun permintaan data: ${esc(e.message)}`); }
  if (q.tanya) return out(q.tanya);
  return [{ json: { chatId, mode: 'data', sql: q.sql, spec: q.spec, pre } }];
}

// hitung -> pertanyaan / preview (+ token tombol). Logika di lib: prosesPlan()
const h = prosesPlan(plan, db, st);
return out(h.text, h.token ? { token: h.token } : {});
