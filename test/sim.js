// Simulasi eksekusi node-node Code dari file workflow (bukan dari src) dengan $-API tiruan
const fs = require('fs');
const { execFileSync } = require('child_process');
const wf = JSON.parse(fs.readFileSync(__dirname + '/../laperin-pos-telegram.json', 'utf8'));
const node = n => wf.nodes.find(x => x.name === n);
const my = sql => execFileSync('mysql', ['-S', '/tmp/lpmysql/s.sock', '-uroot', 'laperin_pos', '-N', '-B', '--raw'], { input: sql }).toString();
const static_ = {};
const outputs = {};
function run(name, input) {
  const fn = new Function('$input', '$', '$getWorkflowStaticData', '"use strict";' + node(name).parameters.jsCode);
  const res = fn({ first: () => input[0], all: () => input }, n => ({ first: () => outputs[n][0] }), () => static_);
  outputs[name] = res;
  return res;
}
function masterRow() { const o = my(node('Ambil Data Master').parameters.query).trim().split('\t'); return { json: { products: o[0], shifts: o[1], employees: o[2], admin_id: o[3], laporan: o[4] } }; }
function execSql(sql) {
  // tiru mode transaction n8n: split per statement, satu koneksi
  try { const o = my('START TRANSACTION;\n' + sql + '\nCOMMIT;').trim().split('\n'); return [{ json: { laporan_id: Number(o.pop()) } }]; }
  catch (e) { return [{ json: { message: String(e.stderr), itemIndex: 0 } }]; }
}
function chat(text, gemini) {
  console.log('\n👤 ' + text);
  const r = run('Router', [{ json: { message: { from: { id: 123456789 }, chat: { id: 123456789 }, text } } }]);
  if (!r.length) return console.log('   (diabaikan)');
  if (r[0].json.route === 'reply') return console.log('🤖 ' + r[0].json.text.slice(0, 200));
  if (r[0].json.route === 'confirm') return tombol(r[0].json);
  outputs['Router'] = r;
  outputs['Ambil Data Master'] = [masterRow()];
  const p = run('Siapkan Prompt AI', outputs['Ambil Data Master']);
  if (p[0].json.skipAi) return console.log('🤖 ' + p[0].json.text);
  const gres = { json: { statusCode: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(gemini) }] } }] } } };
  const out = run('Proses Jawaban AI', [gres]);
  console.log('🤖 ' + out[0].json.text.replace(/<[^>]+>/g, '').split('\n').join('\n   '));
  return out[0].json.token;
}
function tombol(j) {
  outputs['Router'] = [{ json: j }];
  const k = run('Proses Konfirmasi', [{ json: j }]);
  if (!k[0].json.exec) return console.log('🤖 ' + k[0].json.text);
  const rows = execSql(k[0].json.sql);
  const h = run('Format Hasil', rows);
  console.log('🤖 ' + h[0].json.text.replace(/<[^>]+>/g, '').split('\n').slice(0, 4).join('\n   ') + '\n   ...');
}
const click = (token, a = 'ok') => { console.log(`\n👆 [${a === 'ok' ? '✅ Simpan' : '❌ Batal'}]`); const r = run('Router', [{ json: { callback_query: { id: 'q1', from: { id: 123456789 }, message: { chat: { id: 123456789 } }, data: `${a}:${token}` } } }]); tombol(r[0].json); };

const G = o => ({ aksi: 'berangkat', laporan_id: null, tanggal: null, shift_id: null, employee_id: null, tanpa_karyawan: null, is_karyawan_hadir: null, modal_harian: null, dana_keluar: null, catatan_dana_keluar: null, cash: null, qris: null, sf: null, sisa_lainnya_habis: null, items: [], tidak_dikenali: [], catatan_ai: null, ...o });

// orang asing diabaikan
console.log('\n👤 (orang lain) halo'); console.log(run('Router', [{ json: { message: { from: { id: 1 }, chat: { id: 1 }, text: 'halo' } } }]).length === 0 ? '   (diabaikan ✅)' : '   ❌ TIDAK DIABAIKAN');

chat('Berangkat, bawa baso ayam 150, bakso sapi 80, pangsit 30', G({ items: [{ product_id: 4, qty_bawa: 150 }, { product_id: 1, qty_bawa: 80 }, { product_id: 2, qty_bawa: 30 }], catatan_ai: 'Laporan berangkat 3 produk' }));
// jawaban: melengkapi draft -> prompt harus berisi DRAFT
let t = chat('hari ini pleburan modal 32rb', G({ tanggal: '2026-11-29', shift_id: 2, modal_harian: 32000, items: [{ product_id: 4, qty_bawa: 150 }, { product_id: 1, qty_bawa: 80 }, { product_id: 2, qty_bawa: 30 }] }));
console.log('   [prompt berisi draft:', /DRAFT SEBELUMNYA/.test(JSON.stringify(outputs['Siapkan Prompt AI'][0].json.geminiBody)), ']');
click(t);
click(t); // klik dua kali -> tidak berlaku
chat('/status');
t = chat('Pulang. sisa baso ayam 5, sisanya habis. cash 100rb qris 50rb sf 150rb', G({ aksi: 'pulang', laporan_id: Number(my('SELECT MAX(id) FROM laporan_pulang')), cash: 100000, qris: 50000, sf: 150000, sisa_lainnya_habis: true, items: [{ product_id: 4, qty_sisa: 5 }] }));
chat('ya'); // konfirmasi via teks
const id = Number(my('SELECT MAX(id) FROM laporan_pulang'));
t = chat(`koreksi #${id} cash jadi 110rb`, G({ aksi: 'koreksi', laporan_id: id, cash: 110000 }));
click(t, 'no');
t = chat(`hapus laporan #${id}`, G({ aksi: 'hapus', laporan_id: id }));
click(t);
console.log('\nstatic data akhir:', JSON.stringify(static_));
