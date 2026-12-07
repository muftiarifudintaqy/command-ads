<?php
/* [ringkas-bulan 07 Des 2026, Mufti] isi ringkasan BULANAN per iklan & campaign (ins_ad_bulan, ins_campaign_bulan) dari tabel harian.
   Cron tiap 15 menit (/etc/cron.d/montera-ads-ringkas). Hanya akun-bulan yang versinya berubah (versi = jumlah tanggal + jam tarik terakhir di ins_cover)
   yang dibangun ulang. Sumber dibaca dari SNAPSHOT konsisten (tanpa mengunci tabel harian → sinkron Meta tidak tertahan).
   api.php hanya memakai baris ringkasan yang versinya = versi ins_cover saat itu → angka SELALU = jumlah tabel harian.
   Pakai: php tools/ringkas-bulan.php [--uji] [--semua] */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
date_default_timezone_set('Asia/Jakarta');
$uji = in_array('--uji', $argv, true); $semua = in_array('--semua', $argv, true);
if ($uji) $db = new PDO('mysql:unix_socket=/var/run/mysqld/mysqld.sock;dbname=montera_ads_uji;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
else {
    $e = []; foreach (@file('/etc/montera-ads-db.env', FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $l) if (strpos($l, '=') !== false) { [$k, $v] = explode('=', $l, 2); $e[trim($k)] = trim($v, " \t\"'"); }
    $db = new PDO('mysql:host=' . ($e['DB_HOST'] ?? 'localhost') . ';dbname=' . ($e['DB_NAME'] ?? 'montera_ads') . ';charset=utf8mb4', $e['DB_USER'] ?? '', $e['DB_PASS'] ?? '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
}
$db->exec("SET time_zone = '+07:00'");
if ((int) $db->query("SELECT GET_LOCK('ins_ringkas_bulan" . ($uji ? '_uji' : '') . "', 0)")->fetchColumn() !== 1) { echo "masih berjalan, lewati\n"; exit(0); }
$t0 = microtime(true);
$skr = []; foreach ($db->query("SELECT act_id, DATE_FORMAT(tanggal, '%Y-%m-01') b, CONCAT(COUNT(*), '|', MAX(ditarik_at)) v FROM ins_cover GROUP BY act_id, b", PDO::FETCH_NUM) as [$a, $b, $v]) $skr["$a|$b"] = $v;
$ada = []; foreach ($db->query("SELECT act_id, bulan, versi FROM ins_bulan_versi", PDO::FETCH_NUM) as [$a, $b, $v]) $ada["$a|$b"] = $v;
$n = 0; $baris = 0;
foreach ($skr as $k => $v) {
    if (!$semua && ($ada[$k] ?? '') === $v) continue;
    [$act, $b] = explode('|', $k); $akhir = date('Y-m-t', strtotime($b));
    $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'); $db->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT');
    try {
        $q = $db->prepare("SELECT CONCAT(COUNT(*), '|', MAX(ditarik_at)) FROM ins_cover WHERE act_id = ? AND tanggal BETWEEN ? AND ?"); $q->execute([$act, $b, $akhir]); $versi = (string) $q->fetchColumn();
        $q = $db->prepare("SELECT ad_id, MAX(adset_id), MAX(campaign_id), MAX(ad_name), MAX(adset_name), MAX(campaign_name), SUM(spend), SUM(impr), SUM(clicks), SUM(atc), SUM(purch), SUM(value),
                SUM(impr * freq), SUM(vc), SUM(v3s), SUM(thru) FROM ins_ad WHERE act_id = ? AND tanggal BETWEEN ? AND ? GROUP BY ad_id");
        $q->execute([$act, $b, $akhir]); $ad = $q->fetchAll(PDO::FETCH_NUM);
        $q = $db->prepare("SELECT campaign_id, SUM(spend), SUM(impr), SUM(clicks), SUM(atc), SUM(purch), SUM(value), SUM(vc), SUM(v3s), SUM(thru) FROM ins_campaign WHERE act_id = ? AND tanggal BETWEEN ? AND ? GROUP BY campaign_id");
        $q->execute([$act, $b, $akhir]); $cp = $q->fetchAll(PDO::FETCH_NUM);
        // tabel turunan milik ringkasan ini sendiri: ganti isi akun-bulan ini
        $db->prepare("DELETE FROM ins_ad_bulan WHERE act_id = ? AND bulan = ?")->execute([$act, $b]);
        $db->prepare("DELETE FROM ins_campaign_bulan WHERE act_id = ? AND bulan = ?")->execute([$act, $b]);
        foreach (array_chunk($ad, 300) as $pot) {
            $db->prepare("INSERT INTO ins_ad_bulan (act_id, bulan, ad_id, adset_id, campaign_id, ad_name, adset_name, campaign_name, spend, impr, clicks, atc, purch, value, sif, vc, v3s, thru) VALUES "
                . implode(',', array_fill(0, count($pot), '(' . implode(',', array_fill(0, 18, '?')) . ')')))->execute(array_merge(...array_map(fn($r) => array_merge([$act, $b], $r), $pot)));
        }
        foreach (array_chunk($cp, 500) as $pot) {
            $db->prepare("INSERT INTO ins_campaign_bulan (act_id, bulan, campaign_id, spend, impr, clicks, atc, purch, value, vc, v3s, thru) VALUES "
                . implode(',', array_fill(0, count($pot), '(' . implode(',', array_fill(0, 12, '?')) . ')')))->execute(array_merge(...array_map(fn($r) => array_merge([$act, $b], $r), $pot)));
        }
        $db->prepare("REPLACE INTO ins_bulan_versi (act_id, bulan, versi, dibuat_at) VALUES (?, ?, ?, NOW())")->execute([$act, $b, $versi]);
        $db->exec('COMMIT'); $n++; $baris += count($ad) + count($cp);
    } catch (Throwable $e) { $db->exec('ROLLBACK'); echo "[" . date('H:i:s') . "] GAGAL $act $b: " . $e->getMessage() . "\n"; }
}
printf("[%s] ringkas-bulan%s: %d akun-bulan dibangun ulang (%d baris), %d tetap · %.1f dtk\n", date('Y-m-d H:i:s'), $uji ? ' (UJI)' : '', $n, $baris, count($skr) - $n, microtime(true) - $t0);
