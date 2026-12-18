// Uji jalur chat dari file workflow hasil build (tanpa DB, tanpa Gemini asli)
const fs = require('fs');
const wf = JSON.parse(fs.readFileSync(__dirname + '/../laperin-pos-telegram.json', 'utf8'));
const node = n => wf.nodes.find(x => x.name === n);
const st = {}, out = {};
const run = (name, input) => {
  const fn = new Function('$input', '$', '$getWorkflowStaticData', '"use strict";' + node(name).parameters.jsCode);
  return (out[name] = fn({ first: () => input[0], all: () => input }, n => ({ first: () => out[n][0] }), () => st));
};
let fail = 0;
const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fail++; };
const master = { json: { products: JSON.stringify([{ id: 4, nama: 'Bakso Ayam', harga: 750, harga_beli: 140, stok: 10, kategori: 'Makanan', cabang: 'Bakso & Pangsit Laper.in' }]), shifts: '[]', employees: '[]', admin_id: 1, laporan: '[]' } };
const geminiJawab = (text, extra = {}) => ({ json: { statusCode: 200, body: { candidates: [{ content: { parts: [{ text }] }, ...extra }] } } });

function tanya(text, jawaban, extra) {
  const r = run('Router', [{ json: { message: { from: { id: 123456789 }, chat: { id: 123456789 }, text } } }]);
  if (r[0].json.route !== 'ai') return r;
  out['Ambil Data Master'] = [master];
  // AI pembaca laporan menyatakan "lainnya"
  run('Siapkan Prompt AI', [master]);
  const p = run('Proses Jawaban AI', [geminiJawab(JSON.stringify({ aksi: 'lainnya', items: [], tidak_dikenali: [] }))]);
  if (p[0].json.mode !== 'chat') return p;
  const c = run('Siapkan Chat', p);
  out.lastBody = c[0].json.geminiBody;
  return run('Format Jawaban Chat', [jawaban.json ? jawaban : geminiJawab(jawaban, extra)]);
}

console.log('TEST chat 1: "ini hari apa?"');
let r = tanya('ini hari apa?', 'Hari ini **Minggu**, 29 November 2026. Ada yang bisa dibantu? 😊');
ok(r.length === 1 && r[0].json.text.includes('<b>Minggu</b>'), 'markdown tebal -> <b>');
ok(/Waktu sekarang: .*2026.*WIB/.test(out.lastBody.systemInstruction.parts[0].text), 'system prompt berisi waktu WIB');
ok(out.lastBody.tools[0].google_search !== undefined, 'Google Search aktif');
ok(!out.lastBody.generationConfig.responseMimeType, 'tanpa JSON mode (wajib agar search jalan)');

console.log('TEST chat 2: pertanyaan lanjutan pakai riwayat + sumber search');
r = tanya('siapa presiden indonesia?', 'Presiden Indonesia saat ini adalah *Prabowo Subianto*.\n\n- Dilantik 20 Oktober 2024\n- Wakil: Gibran', { groundingMetadata: { groundingChunks: [{ web: { uri: 'https://example.com/a?x=1&y=2', title: 'Kompas.com' } }, { web: { uri: 'https://example.com/b', title: 'Kompas.com' } }] } });
ok(out.lastBody.contents.length === 3 && out.lastBody.contents[0].role === 'user' && out.lastBody.contents[1].role === 'model', 'riwayat obrolan terkirim (user, model, user)');
ok(r[0].json.text.includes('<i>Prabowo Subianto</i>') && r[0].json.text.includes('• Dilantik'), 'miring & bullet');
ok(r[0].json.text.includes('href="https://example.com/a?x=1&amp;y=2"') && (r[0].json.text.match(/Kompas/g) || []).length === 1, 'sumber ditampilkan, duplikat dibuang, & di-escape');

console.log('TEST chat 3: karakter HTML & kode aman');
r = tanya('contoh kode', 'Gunakan `a < b && c > d`:\n```js\nif (x < 3) { y = "<b>"; }\n```\nRumus: 5 * 3 * 2 = 30');
const t = r[0].json.text;
ok(t.includes('<code>a &lt; b &amp;&amp; c &gt; d</code>') && t.includes('<pre>if (x &lt; 3)'), 'kode di-escape');
ok(t.includes('5 * 3 * 2 = 30'), 'tanda * aritmetika tidak berubah jadi miring');

console.log('TEST chat 4: jawaban panjang dipecah');
r = tanya('ceritakan panjang', ('Paragraf panjang tentang bakso. '.repeat(40) + '\n\n').repeat(8));
ok(r.length >= 2 && r.every(x => x.json.text.length <= 4096), `dipecah jadi ${r.length} pesan, semua <= 4096`);

console.log('TEST chat 5: error Gemini & diblokir');
r = tanya('halo', { json: { statusCode: 429, body: { error: { code: 429, message: 'quota exceeded', status: 'RESOURCE_EXHAUSTED' } } } });
ok(/Terlalu banyak permintaan/.test(r[0].json.text), 'pesan error ramah (429)');
r = tanya('halo', { json: { statusCode: 200, body: { candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] } } });
ok(/tidak bisa menjawab/.test(r[0].json.text), 'jawaban diblokir ditangani');

console.log('TEST chat 6: riwayat dibatasi & /reset');
ok(st.chat.length <= 20, 'riwayat maks 20 entri (sekarang ' + st.chat.length + ')');
r = run('Router', [{ json: { message: { from: { id: 123456789 }, chat: { id: 123456789 }, text: '/reset' } } }]);
ok(r[0].json.route === 'reply' && st.chat.length === 0, '/reset menghapus riwayat');

console.log('TEST chat 7: draft laporan tidak hilang saat ngobrol');
st.draft = { plan: { aksi: 'berangkat' }, pertanyaan: 'Modal berapa?', ts: Date.now() };
tanya('btw ini jam berapa?', 'Sekarang jam 19.30 WIB.');
ok(!!st.draft, 'draft laporan tetap tersimpan');
delete st.draft;

console.log('TEST chat 8: orang lain tetap diabaikan');
ok(run('Router', [{ json: { message: { from: { id: 123 }, chat: { id: 123 }, text: 'siapa presiden?' } } }]).length === 0, 'diabaikan');

console.log(fail ? `\n${fail} GAGAL` : '\nSEMUA TEST CHAT LULUS');
process.exit(fail ? 1 : 0);
