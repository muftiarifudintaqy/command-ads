-- [ringkas-bulan 07 Des 2026, Mufti] ringkasan BULANAN per iklan / campaign dari tabel harian ins_ad / ins_campaign (turunan, bisa dibangun ulang kapan saja).
-- Dipakai api.php action=local (mode ringkas) HANYA untuk bulan penuh di dalam rentang & HANYA kalau versi = versi ins_cover saat ini; selain itu tabel harian.
CREATE TABLE IF NOT EXISTS ins_ad_bulan (
  act_id varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  bulan date NOT NULL,
  ad_id varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  adset_id varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  campaign_id varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  ad_name varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  adset_name varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  campaign_name varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  spend decimal(20,2) NOT NULL DEFAULT 0, impr bigint NOT NULL DEFAULT 0, clicks bigint NOT NULL DEFAULT 0, atc bigint NOT NULL DEFAULT 0,
  purch bigint NOT NULL DEFAULT 0, value decimal(22,2) NOT NULL DEFAULT 0, sif decimal(30,4) NOT NULL DEFAULT 0,
  vc bigint NOT NULL DEFAULT 0, v3s bigint NOT NULL DEFAULT 0, thru bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (act_id, bulan, ad_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS ins_campaign_bulan (
  act_id varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  bulan date NOT NULL,
  campaign_id varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  spend decimal(20,2) NOT NULL DEFAULT 0, impr bigint NOT NULL DEFAULT 0, clicks bigint NOT NULL DEFAULT 0, atc bigint NOT NULL DEFAULT 0,
  purch bigint NOT NULL DEFAULT 0, value decimal(22,2) NOT NULL DEFAULT 0, vc bigint NOT NULL DEFAULT 0, v3s bigint NOT NULL DEFAULT 0, thru bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (act_id, bulan, campaign_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS ins_bulan_versi (
  act_id varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  bulan date NOT NULL,
  versi varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  dibuat_at datetime NOT NULL,
  PRIMARY KEY (act_id, bulan)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
