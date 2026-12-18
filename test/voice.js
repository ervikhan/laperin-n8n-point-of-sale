// Uji jalur PESAN SUARA + penanganan RATE LIMIT dari file workflow hasil build (tanpa DB & Gemini asli).
const fs = require('fs');
const wf = JSON.parse(fs.readFileSync(__dirname + '/../laperin-pos-telegram.json', 'utf8'));
const node = n => wf.nodes.find(x => x.name === n);
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
let st = {}, out = {};
const helpers = { getBinaryDataBuffer: async () => Buffer.from('OggS-fake-audio-bytes') };
const run = async (name, input) => {
  const fn = new AsyncFn('$input', '$', '$getWorkflowStaticData', '"use strict";' + node(name).parameters.jsCode);
  const $ = n => { if (!out[n]) throw new Error(`Node '${n}' hasn't been executed`); return { first: () => out[n][0] }; };
  return (out[name] = await fn.call({ helpers }, { first: () => input[0], all: () => input }, $, () => st));
};
let fail = 0;
const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fail++; };
const master = { json: { products: JSON.stringify([{ id: 4, nama: 'Bakso Ayam', harga: 750, harga_beli: 140, stok: 500, kategori: 'Makanan', cabang: 'Bakso' }]), shifts: JSON.stringify([{ id: 2, nama: 'Pleburan', cabang: 'Bakso' }]), employees: '[]', admin_id: 1, laporan: '[]' } };
const http = (status, body) => ({ json: { statusCode: status, headers: {}, body } });
const ok200 = text => http(200, { candidates: [{ content: { parts: [{ text }] } }] });
const err429 = perDay => http(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota', details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: perDay ? 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' : 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }] }, { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' }] } });
const reset = () => { out = {}; };
const routerMsg = async m => run('Router', [{ json: { message: { from: { id: 123456789 }, chat: { id: 123456789 }, ...m } } }]);
const kondisi = (name, j) => { // evaluasi ekspresi IF cadangan
  const e = node(name).parameters.conditions.conditions[0].leftValue.replace(/^=\{\{\s*|\s*\}\}$/g, '');
  return new Function('$json', 'return ' + e)(j);
};

(async () => {
  console.log('TEST 1: Router mengenali pesan suara');
  reset();
  let r = await routerMsg({ voice: { file_id: 'F1', duration: 12, mime_type: 'audio/ogg', file_size: 30000 } });
  ok(r[0].json.route === 'voice' && r[0].json.fileId === 'F1', 'route voice + fileId');
  r = await routerMsg({ voice: { file_id: 'F2', duration: 400 } });
  ok(r[0].json.route === 'reply' && /maksimal 5 menit/.test(r[0].json.text), 'suara >5 menit ditolak dengan sopan');
  r = await routerMsg({ audio: { file_id: 'F3', duration: 20, mime_type: 'audio/mpeg' } });
  ok(r[0].json.route === 'voice' && r[0].json.mime === 'audio/mpeg', 'file audio (mp3) juga diterima');
  r = await routerMsg({ photo: [{ file_id: 'x' }] });
  ok(r[0].json.route === 'reply' && /pesan suara/.test(r[0].json.text), 'foto -> minta teks/suara');

  console.log('TEST 2: transkripsi -> laporan berangkat (preview diawali transkrip)');
  reset();
  await routerMsg({ voice: { file_id: 'F1', duration: 12, mime_type: 'audio/ogg' } });
  const unduh = { json: { ok: true, result: { file_path: 'voice/file_1.oga' } }, binary: { data: { mimeType: 'audio/ogg', fileName: 'file_1.oga' } } };
  out['Unduh Suara'] = [unduh];
  const sp = await run('Siapkan Transkripsi', [unduh]);
  const parts = sp[0].json.geminiBody.contents[0].parts;
  ok(parts[1].inline_data.mime_type === 'audio/ogg' && parts[1].inline_data.data === Buffer.from('OggS-fake-audio-bytes').toString('base64'), 'audio dikirim base64 + mime benar');
  ok(kondisi('Kuota Suara Habis?', ok200('x').json) === false, 'respons 200 tidak memicu cadangan');
  const t = await run('Proses Transkrip', [ok200('berangkat hari ini pleburan modal 32rb bawa baso ayam 200')]);
  ok(t[0].json.ok && t[0].json.tampil.includes('🎙️'), 'transkrip OK');
  out['Ambil Data Master'] = [master];
  const pr = await run('Siapkan Prompt AI', [master]);
  ok(/PESAN:\nberangkat hari ini pleburan/.test(pr[0].json.geminiBody.contents[0].parts[0].text), 'teks transkrip masuk ke pembaca laporan');
  const plan = { aksi: 'berangkat', tanggal: '2026-11-29', shift_id: 2, modal_harian: 32000, items: [{ product_id: 4, qty_bawa: 200 }], tidak_dikenali: [] };
  const pj = await run('Proses Jawaban AI', [ok200(JSON.stringify(plan))]);
  ok(pj[0].json.token && pj[0].json.text.startsWith('🎙️ <i>berangkat hari ini'), 'preview laporan diawali transkrip + ada tombol simpan');

  console.log('TEST 3: suara -> pertanyaan data / obrolan ikut menampilkan transkrip');
  out['Proses Jawaban AI'] = await run('Proses Jawaban AI', [ok200(JSON.stringify({ aksi: 'tanya_data', data_jenis: ['stok'], product_ids: [4], items: [], tidak_dikenali: [], shift_ids: [] }))]);
  ok(out['Proses Jawaban AI'][0].json.mode === 'data' && out['Proses Jawaban AI'][0].json.pre.includes('🎙️'), 'mode data membawa transkrip');
  const fd = await run('Format Data', [{ json: { ok: 1 } }]);
  ok(fd[0].json.text.startsWith('🎙️') && /Stok saat ini/.test(fd[0].json.text), 'jawaban data diawali transkrip');
  out['Proses Jawaban AI'] = await run('Proses Jawaban AI', [ok200(JSON.stringify({ aksi: 'lainnya', items: [], tidak_dikenali: [] }))]);
  await run('Siapkan Chat', out['Proses Jawaban AI']);
  const fc = await run('Format Jawaban Chat', [ok200('Hari ini **Minggu**.')]);
  ok(fc[0].json.text.startsWith('🎙️') && fc[0].json.text.includes('<b>Minggu</b>'), 'jawaban obrolan diawali transkrip');

  console.log('TEST 4: suara tidak jelas / unduh gagal');
  const tj = await run('Proses Transkrip', [ok200('[TIDAK_TERDENGAR]')]);
  ok(!tj[0].json.ok && /kurang jelas/.test(tj[0].json.text), 'tidak terdengar -> minta ulang');
  const ug = await run('Siapkan Transkripsi', [{ json: { error: { message: 'file too big' } } }]);
  ok(ug[0].json.gagal && /Gagal mengunduh/.test(ug[0].json.text), 'unduh gagal ditangani');

  console.log('TEST 5: rate limit -> cadangan -> pesan jelas');
  ok(kondisi('Kuota Habis?', err429(false).json) === true && kondisi('Kuota Habis?', http(503, {}).json) === true, '429 & 503 memicu model cadangan');
  ok(kondisi('Kuota Habis?', http(400, {}).json) === false, '400 tidak memicu cadangan');
  ok(kondisi('Kuota Habis?', http(404, {}).json) === true, '404 (model dihapus) memicu model cadangan');
  reset(); await routerMsg({ text: 'stok bakso ayam' }); out['Ambil Data Master'] = [master]; await run('Siapkan Prompt AI', [master]);
  out['Gemini Cadangan'] = [err429(false)];
  let e = await run('Proses Jawaban AI', [err429(false)]);
  ok(/Terlalu banyak permintaan/.test(e[0].json.text) && /37 detik/.test(e[0].json.text) && /cadangan juga sudah dicoba/.test(e[0].json.text), 'per-menit: sebut jeda 37 detik + info cadangan');
  e = await run('Proses Jawaban AI', [err429(true)]);
  ok(/Kuota harian Gemini habis/.test(e[0].json.text), 'per-hari: pesan kuota harian');
  delete out['Gemini Cadangan'];
  e = await run('Proses Jawaban AI', [http(400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } })]);
  ok(/API key Gemini tidak valid/.test(e[0].json.text), 'API key salah -> pesan jelas');
  e = await run('Proses Jawaban AI', [http(404, { error: { code: 404, message: 'This model models/gemini-2.5-flash-lite is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite for the latest features.' } })]);
  ok(/Model Gemini sudah tidak tersedia/.test(e[0].json.text) && /const MODELS/.test(e[0].json.text) && /gemini-3.5-flash-lite/.test(e[0].json.text), '404 -> petunjuk ganti model di Router + saran dari Google');
  e = await run('Proses Jawaban AI', [{ json: { error: { message: 'ETIMEDOUT' } } }]);
  ok(/jaringan\/timeout/.test(e[0].json.text), 'timeout jaringan ditangani');
  const ub = await run('Ulang ke Cadangan', [err429(false)]);
  ok(ub[0].json.geminiBody && ub[0].json.geminiBody.contents, 'body asli diteruskan ke model cadangan');

  console.log('TEST 6: konfigurasi node');
  const httpNodes = wf.nodes.filter(n => n.type.endsWith('httpRequest'));
  ok(httpNodes.length === 6 && httpNodes.every(n => !n.retryOnFail), '6 node Gemini, retry otomatis mati semua');
  ok(node('Gemini').parameters.url.includes('models.lite') && node('Gemini Chat').parameters.url.includes('models.utama'), 'URL model diambil dari Router (pembaca = lite, obrolan = utama)');
  const rt = await routerMsg({ text: 'halo' });
  ok(rt[0].json.models.lite === 'gemini-3.5-flash-lite' && rt[0].json.models.utama === 'gemini-2.5-flash', 'Router: lite = gemini-3.5-flash-lite, utama = gemini-2.5-flash');
  const urlEval = node('Gemini').parameters.url.replace(/^=/, '').replace(/\{\{([^}]+)\}\}/, (m, e) => new Function('$', 'return ' + e)(() => ({ first: () => rt[0] })));
  ok(urlEval === 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', 'URL hasil evaluasi benar');
  ok(!/\d{8,10}:AA[\w-]{30,}/.test(JSON.stringify(wf)), 'token tidak ada di file');

  console.log(fail ? `\n${fail} GAGAL` : '\nSEMUA TEST SUARA & RATE LIMIT LULUS');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
