// Membangun file workflow n8n dari src/*.js
const fs = require('fs');
const rd = f => fs.readFileSync(__dirname + '/src/' + f, 'utf8');
const LIB = rd('lib.js') + '\n' + rd('datalib.js') + '\n' + rd('gemlib.js');
const GEMLIB = rd('gemlib.js');
const M_UTAMA = 'utama', M_LITE = 'lite'; // nama model asli diatur di node Router (const MODELS)
const MASTER_SQL = fs.readFileSync(__dirname + '/master.sql', 'utf8').trim().replace(/\n/g, ' ');
const crypto = require('crypto');
const uid = () => crypto.randomUUID();

const CRED = {
  telegram: { telegramApi: { id: 'CHANGE_ME', name: 'Laperin POS Bot' } },
  mysql: { mySql: { id: 'CHANGE_ME', name: 'Laperin POS DB' } },
  gemini: { httpHeaderAuth: { id: 'CHANGE_ME', name: 'Gemini API Key' } },
};

const cond = (left, op, right, type = 'string') => ({
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
  conditions: [{ id: uid(), leftValue: left, rightValue: right, operator: op ? { type, operation: op, ...(right === undefined ? { singleValue: true } : {}) } : undefined }],
  combinator: 'and',
});

const code = (name, js, pos) => ({ parameters: { jsCode: js }, id: uid(), name, type: 'n8n-nodes-base.code', typeVersion: 2, position: pos });

const sendMsg = (name, pos, extra = {}) => ({
  parameters: {
    chatId: '={{ $json.chatId }}',
    text: '={{ $json.text }}',
    ...extra,
    additionalFields: { appendAttribution: false, parse_mode: 'HTML', disable_web_page_preview: true },
  },
  id: uid(), name, type: 'n8n-nodes-base.telegram', typeVersion: 1.2, position: pos,
  credentials: CRED.telegram, webhookId: uid(), retryOnFail: true, maxTries: 3, waitBetweenTries: 2000,
});


const gem = (name, model, pos) => ({
  parameters: {
    method: 'POST',
    url: `=https://generativelanguage.googleapis.com/v1beta/models/{{ $('Router').first().json.models.${model} }}:generateContent`,
    authentication: 'genericCredentialType',
    genericAuthType: 'httpHeaderAuth',
    sendBody: true,
    specifyBody: 'json',
    jsonBody: '={{ JSON.stringify($json.geminiBody) }}',
    options: { timeout: 90000, response: { response: { fullResponse: true, neverError: true, responseFormat: 'json' } } },
  },
  id: uid(), name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: pos,
  credentials: CRED.gemini, onError: 'continueRegularOutput',
});
// IF: perlu model cadangan? (429 kuota / 5xx sibuk)
const perluCadangan = (name, pos) => ({
  parameters: { conditions: cond('={{ [404, 429, 500, 503].includes(Number($json.statusCode)) }}', 'true', undefined, 'boolean'), options: {} },
  id: uid(), name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position: pos,
});
// Set: kembalikan body permintaan untuk dicoba ulang dengan model lain
const ulangBody = (name, sumber, pos) => ({
  parameters: { jsCode: `return [{ json: { geminiBody: $('${sumber}').first().json.geminiBody } }];` },
  id: uid(), name, type: 'n8n-nodes-base.code', typeVersion: 2, position: pos,
});

const nodes = [
  {
    parameters: { updates: ['message', 'callback_query'], additionalFields: {} },
    id: uid(), name: 'Telegram Trigger', type: 'n8n-nodes-base.telegramTrigger', typeVersion: 1.2, position: [0, 300],
    credentials: CRED.telegram, webhookId: uid(),
  },
  code('Router', rd('router.js'), [220, 300]),
  {
    parameters: {
      rules: {
        values: [
          { conditions: cond('={{ $json.route }}', 'equals', 'ai'), renameOutput: true, outputKey: 'Laporan (AI)' },
          { conditions: cond('={{ $json.route }}', 'equals', 'confirm'), renameOutput: true, outputKey: 'Tombol Simpan/Batal' },
          { conditions: cond('={{ $json.route }}', 'equals', 'reply'), renameOutput: true, outputKey: 'Balasan Langsung' },
          { conditions: cond('={{ $json.route }}', 'equals', 'voice'), renameOutput: true, outputKey: 'Pesan Suara' },
        ],
      },
      options: {},
    },
    id: uid(), name: 'Arah', type: 'n8n-nodes-base.switch', typeVersion: 3.2, position: [440, 300],
  },
  // ---- jalur AI ----
  {
    parameters: { operation: 'executeQuery', query: MASTER_SQL, options: {} },
    id: uid(), name: 'Ambil Data Master', type: 'n8n-nodes-base.mySql', typeVersion: 2.4, position: [680, 100],
    credentials: CRED.mysql, alwaysOutputData: false,
  },
  code('Siapkan Prompt AI', LIB + '\n' + rd('prompt.js'), [900, 100]),
  {
    parameters: { conditions: cond('={{ $json.skipAi }}', 'true', undefined, 'boolean'), options: {} },
    id: uid(), name: 'Perlu AI?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [1120, 100],
  },
  gem('Gemini', M_LITE, [1340, 180]),
  perluCadangan('Kuota Habis?', [1440, 300]),
  ulangBody('Ulang ke Cadangan', 'Siapkan Prompt AI', [1440, 420]),
  gem('Gemini Cadangan', M_UTAMA, [1560, 420]),
  code('Proses Jawaban AI', LIB + '\n' + rd('proses.js'), [1560, 180]),
  {
    parameters: { conditions: cond('={{ $json.token }}', 'exists', undefined, 'string'), options: {} },
    id: uid(), name: 'Ada Preview?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [1780, 180],
  },
  sendMsg('Kirim Preview', [2000, 60], {
    replyMarkup: 'inlineKeyboard',
    inlineKeyboard: { rows: [{ row: { buttons: [
      { text: '✅ Simpan', additionalFields: { callback_data: '=ok:{{ $json.token }}' } },
      { text: '❌ Batal', additionalFields: { callback_data: '=no:{{ $json.token }}' } },
    ] } }] },
  }),
  // ---- jalur pesan suara ----
  {
    parameters: { resource: 'file', fileId: '={{ $json.fileId }}', additionalFields: {} },
    id: uid(), name: 'Unduh Suara', type: 'n8n-nodes-base.telegram', typeVersion: 1.2, position: [680, -260],
    credentials: CRED.telegram, webhookId: uid(), onError: 'continueRegularOutput', alwaysOutputData: true,
  },
  code('Siapkan Transkripsi', rd('transkripsi.js'), [900, -260]),
  {
    parameters: { conditions: cond('={{ $json.gagal }}', 'true', undefined, 'boolean'), options: {} },
    id: uid(), name: 'Unduh Gagal?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [1120, -260],
  },
  gem('Gemini Suara', M_UTAMA, [1340, -340]),
  perluCadangan('Kuota Suara Habis?', [1560, -340]),
  ulangBody('Ulang Suara ke Cadangan', 'Siapkan Transkripsi', [1560, -200]),
  gem('Gemini Suara Cadangan', M_LITE, [1780, -200]),
  code('Proses Transkrip', GEMLIB + '\n' + rd('transkrip.js'), [2000, -340]),
  {
    parameters: { conditions: cond('={{ $json.ok }}', 'true', undefined, 'boolean'), options: {} },
    id: uid(), name: 'Transkrip OK?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [2220, -340],
  },
  // ---- jalur konfirmasi ----
  code('Proses Konfirmasi', rd('konfirmasi.js'), [680, 420]),
  {
    parameters: { resource: 'callback', queryId: '={{ $json.callbackId }}', additionalFields: {} },
    id: uid(), name: 'Tutup Loading Tombol', type: 'n8n-nodes-base.telegram', typeVersion: 1.2, position: [900, 600],
    credentials: CRED.telegram, webhookId: uid(), onError: 'continueRegularOutput',
  },
  {
    parameters: { conditions: cond('={{ $json.exec }}', 'true', undefined, 'boolean'), options: {} },
    id: uid(), name: 'Simpan?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [900, 420],
  },
  {
    parameters: { operation: 'executeQuery', query: '={{ $json.sql }}', options: { queryBatching: 'transaction' } },
    id: uid(), name: 'Simpan ke POS', type: 'n8n-nodes-base.mySql', typeVersion: 2.4, position: [1120, 360],
    credentials: CRED.mysql, onError: 'continueRegularOutput', alwaysOutputData: true,
  },
  code('Format Hasil', rd('hasil.js'), [1340, 360]),
  sendMsg('Kirim Pesan', [2660, 400]),
  // ---- jalur tanya data (read-only) ----
  {
    parameters: { conditions: cond('={{ $json.mode }}', 'equals', 'data'), options: {} },
    id: uid(), name: 'Tanya Data?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [1780, 760],
  },
  {
    parameters: { operation: 'executeQuery', query: '={{ $json.sql }}', options: {} },
    id: uid(), name: 'Ambil Data Penjualan', type: 'n8n-nodes-base.mySql', typeVersion: 2.4, position: [2000, 760],
    credentials: CRED.mysql, onError: 'continueRegularOutput', alwaysOutputData: true,
  },
  code('Format Data', LIB + '\n' + rd('dataout.js'), [2220, 760]),
  // ---- jalur obrolan (chat bebas seperti Gemini) ----
  {
    parameters: { conditions: cond('={{ $json.mode }}', 'equals', 'chat'), options: {} },
    id: uid(), name: 'Mode Chat?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [1780, 400],
  },
  code('Siapkan Chat', LIB + '\n' + rd('chat.js'), [2000, 560]),
  gem('Gemini Chat', M_UTAMA, [2220, 560]),
  perluCadangan('Kuota Chat Habis?', [2330, 680]),
  ulangBody('Ulang Chat ke Cadangan', 'Siapkan Chat', [2330, 800]),
  gem('Gemini Chat Cadangan', M_LITE, [2440, 800]),
  code('Format Jawaban Chat', GEMLIB + '\n' + rd('chatout.js'), [2440, 560]),
  {
    parameters: {
      content: '## Laperin POS — Laporan via Telegram\n1. Isi 3 credential (Telegram, MySQL, Gemini) — node Gemini & Gemini Chat pakai credential yang sama — lihat PANDUAN.md\n2. Simpan → **Activate** (toggle kanan atas)\n3. Chat bot: /help\n\nAlur: pesan → AI Gemini → **preview** → ✅ Simpan → masuk DB POS (1 transaksi, rollback bila error) → rangkuman.\nPertanyaan data (omset/untung/stok…) → **Ambil Data Penjualan** (SELECT saja, angka dari DB).\nPesan lain → **Gemini Chat** (ngobrol bebas + Google Search).\nPesan suara → **Gemini Suara** (transkripsi) → alur yang sama.\nKuota habis (429) → otomatis coba **model cadangan** 1x, tanpa retry berulang.',
      height: 220, width: 420,
    },
    id: uid(), name: 'Catatan', type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [-40, 0],
  },
];

const C = (to, idx = 0) => ({ node: to, type: 'main', index: idx });
const connections = {
  'Telegram Trigger': { main: [[C('Router')]] },
  Router: { main: [[C('Arah')]] },
  Arah: { main: [[C('Ambil Data Master')], [C('Proses Konfirmasi')], [C('Kirim Pesan')], [C('Unduh Suara')]] },
  'Unduh Suara': { main: [[C('Siapkan Transkripsi')]] },
  'Siapkan Transkripsi': { main: [[C('Unduh Gagal?')]] },
  'Unduh Gagal?': { main: [[C('Kirim Pesan')], [C('Gemini Suara')]] },
  'Gemini Suara': { main: [[C('Kuota Suara Habis?')]] },
  'Kuota Suara Habis?': { main: [[C('Ulang Suara ke Cadangan')], [C('Proses Transkrip')]] },
  'Ulang Suara ke Cadangan': { main: [[C('Gemini Suara Cadangan')]] },
  'Gemini Suara Cadangan': { main: [[C('Proses Transkrip')]] },
  'Proses Transkrip': { main: [[C('Transkrip OK?')]] },
  'Transkrip OK?': { main: [[C('Ambil Data Master')], [C('Kirim Pesan')]] },
  'Ambil Data Master': { main: [[C('Siapkan Prompt AI')]] },
  'Siapkan Prompt AI': { main: [[C('Perlu AI?')]] },
  'Perlu AI?': { main: [[C('Ada Preview?')], [C('Gemini')]] }, // tanpa AI (status, /tambah, template terisi) -> bisa berisi preview + tombol
  Gemini: { main: [[C('Kuota Habis?')]] },
  'Kuota Habis?': { main: [[C('Ulang ke Cadangan')], [C('Proses Jawaban AI')]] },
  'Ulang ke Cadangan': { main: [[C('Gemini Cadangan')]] },
  'Gemini Cadangan': { main: [[C('Proses Jawaban AI')]] },
  'Proses Jawaban AI': { main: [[C('Ada Preview?')]] },
  'Ada Preview?': { main: [[C('Kirim Preview')], [C('Mode Chat?')]] },
  'Mode Chat?': { main: [[C('Siapkan Chat')], [C('Tanya Data?')]] },
  'Tanya Data?': { main: [[C('Ambil Data Penjualan')], [C('Kirim Pesan')]] },
  'Ambil Data Penjualan': { main: [[C('Format Data')]] },
  'Format Data': { main: [[C('Kirim Pesan')]] },
  'Siapkan Chat': { main: [[C('Gemini Chat')]] },
  'Gemini Chat': { main: [[C('Kuota Chat Habis?')]] },
  'Kuota Chat Habis?': { main: [[C('Ulang Chat ke Cadangan')], [C('Format Jawaban Chat')]] },
  'Ulang Chat ke Cadangan': { main: [[C('Gemini Chat Cadangan')]] },
  'Gemini Chat Cadangan': { main: [[C('Format Jawaban Chat')]] },
  'Format Jawaban Chat': { main: [[C('Kirim Pesan')]] },
  'Proses Konfirmasi': { main: [[C('Simpan?'), C('Tutup Loading Tombol')]] },
  'Simpan?': { main: [[C('Simpan ke POS')], [C('Kirim Pesan')]] },
  'Simpan ke POS': { main: [[C('Format Hasil')]] },
  'Format Hasil': { main: [[C('Kirim Pesan')]] },
};

const wf = { name: 'Laperin POS - Laporan Telegram', nodes, connections, pinData: {}, settings: { executionOrder: 'v1', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'all', timezone: 'Asia/Jakarta' }, active: false, meta: { templateCredsSetupCompleted: false } };
const out = __dirname + '/laperin-pos-telegram.json';
fs.writeFileSync(out, JSON.stringify(wf, null, 2));
// cek sintaks setiap Code node
for (const n of nodes.filter(n => n.type === 'n8n-nodes-base.code')) {
  try { new (Object.getPrototypeOf(async function () {}).constructor)('$input', '$', '$getWorkflowStaticData', n.parameters.jsCode); } catch (e) { console.error('SYNTAX ERROR di', n.name, e.message); process.exit(1); }
}
const s = fs.readFileSync(out, 'utf8');
if (/\d{8,10}:AA[\w-]{30,}/.test(s)) { console.error('TOKEN BOCOR KE FILE!'); process.exit(1); }
console.log('OK ->', out, (s.length / 1024).toFixed(1) + ' KB,', nodes.length, 'node');
