SELECT
 (SELECT JSON_ARRAYAGG(JSON_OBJECT('id',p.id,'nama',p.nama_produk,'kategori',COALESCE(c.nama_kategori,p.kategori),'cabang',c.cabang,'harga',p.harga,'harga_beli',p.harga_beli,'stok',p.stok)) FROM products p LEFT JOIN categories c ON c.id=p.category_id) AS products,
 (SELECT JSON_ARRAYAGG(JSON_OBJECT('id',id,'nama',nama_shift,'cabang',cabang)) FROM shifts) AS shifts,
 (SELECT JSON_ARRAYAGG(JSON_OBJECT('id',id,'nama',nama)) FROM employees) AS employees,
 (SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1) AS admin_id,
 (SELECT JSON_ARRAYAGG(JSON_OBJECT('id',l.id,'tanggal',DATE_FORMAT(l.tanggal,'%Y-%m-%d'),'shift_id',l.shift_id,'employee_id',l.employee_id,'is_karyawan_hadir',l.is_karyawan_hadir,'status',l.status,'cash',l.cash,'qris',l.qris,'sf',l.sf,'modal_harian',l.modal_harian,'dana_keluar',l.dana_keluar,'updated_at',DATE_FORMAT(l.updated_at,'%Y-%m-%d %H:%i:%s'),'sale_id',(SELECT s.id FROM sales s WHERE s.laporan_pulang_id=l.id ORDER BY s.id LIMIT 1),'items',(SELECT JSON_ARRAYAGG(JSON_OBJECT('id',i.id,'product_id',i.product_id,'qty_bawa',i.qty_bawa,'qty_sisa',i.qty_sisa)) FROM laporan_pulang_items i WHERE i.laporan_pulang_id=l.id)))
   FROM (SELECT * FROM laporan_pulang WHERE status <> 'completed' OR id IN (SELECT id FROM (SELECT id FROM laporan_pulang ORDER BY id DESC LIMIT 15) t)) l) AS laporan
