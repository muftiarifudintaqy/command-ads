-- [cocok-meta 07 Des 2026, Mufti] hasil cek DB vs Meta per akun per hari (tools/cocok-meta.php). status: ok | beda (tetap beda sesudah tarik ulang) | belum (tanggal belum tersimpan) | galat (Meta tidak bisa dibaca)
CREATE TABLE IF NOT EXISTS ins_cocok (
  act_id varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  tanggal date NOT NULL,
  status enum('ok','beda','belum','galat') COLLATE utf8mb4_unicode_ci NOT NULL,
  akun_db_sp decimal(16,2) DEFAULT NULL, akun_meta_sp decimal(16,2) DEFAULT NULL,
  akun_db_pu int DEFAULT NULL, akun_meta_pu int DEFAULT NULL,
  akun_db_val decimal(18,2) DEFAULT NULL, akun_meta_val decimal(18,2) DEFAULT NULL,
  iklan_db_sp decimal(16,2) DEFAULT NULL, iklan_meta_sp decimal(16,2) DEFAULT NULL,
  iklan_db_pu int DEFAULT NULL, iklan_meta_pu int DEFAULT NULL,
  iklan_db_val decimal(18,2) DEFAULT NULL, iklan_meta_val decimal(18,2) DEFAULT NULL,
  ditarik_ulang tinyint NOT NULL DEFAULT 0,
  catatan varchar(300) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  dicek_at datetime NOT NULL,
  PRIMARY KEY (act_id, tanggal),
  KEY k_tgl (tanggal, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
