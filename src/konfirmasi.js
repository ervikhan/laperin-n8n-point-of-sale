// ===== PROSES TOMBOL ✅ / ❌ =====
const r = $input.first().json;
const st = $getWorkflowStaticData('global');
st.pending = st.pending || {};
const p = st.pending[r.token];
const base = { chatId: r.chatId, callbackId: r.callbackId || null };

if (!p) return [{ json: { ...base, exec: false, text: '⌛ Preview ini sudah tidak berlaku (sudah disimpan, dibatalkan, atau kedaluwarsa). Kirim ulang laporannya bila perlu.' } }];

// hapus dulu agar tombol tidak bisa diproses dua kali
delete st.pending[r.token];

if (r.aksi !== 'ok') return [{ json: { ...base, exec: false, text: '❎ Dibatalkan. Tidak ada data yang disimpan ke POS.' } }];

return [{ json: { ...base, exec: true, sql: p.sql.join(';\n') + ';', final: p.final, aksi: p.aksi } }];
