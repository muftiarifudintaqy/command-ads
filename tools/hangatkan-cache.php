<?php
/* ============================================================
   [30 Nov 2026, keputusan Mufti] PEMANAS CACHE dashboard ads (jalur CLI terpisah, api.php TIDAK diubah).
   Tiap 2 menit (cron, flock): untuk preset app.js (hari ini, kemarin, 7 hari, 30 hari, bulan ini, bulan lalu) bangun file cache
   /var/lib/montera-ads/cache-local/<kunci>.json yang SAMA PERSIS dengan buatan api.php?action=local (kunci memuat jam sync terakhir:
   sync baru = kunci baru = dibangun ulang). Buka pertama "bulan lalu" langsung dari cache.
   Blok penyusun data = salinan VERBATIM api.php (action local). Ubah api.php = salin ulang blok ini; --uji membandingkan hasil
   dengan file cache yang sudah dibuat api.php (permintaan browser asli), beda = jangan dipasang.
   Pakai: php tools/hangatkan-cache.php [--uji] [--paksa]
   ============================================================ */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
date_default_timezone_set('Asia/Jakarta');
$C = require dirname(__DIR__) . '/config.php';
function ac_pdo(): PDO {
    static $p = null; if ($p) return $p;
    $e = []; foreach (@file('/etc/montera-ads-db.env', FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $l) if (strpos($l, '=') !== false) { [$k, $v] = explode('=', $l, 2); $e[trim($k)] = trim(trim($v), "\"'"); }
    return $p = new PDO('mysql:host=' . ($e['DB_HOST'] ?? 'localhost') . ';dbname=' . ($e['DB_NAME'] ?? 'montera_ads') . ';charset=utf8mb4', $e['DB_USER'] ?? '', $e['DB_PASS'] ?? '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
}
/* [ringkas-bulan 07 Des 2026, Mufti] mode ringkas: bulan PENUH di dalam rentang diambil dari ringkasan bulanan (ins_ad_bulan / ins_campaign_bulan,
   cron tools/ringkas-bulan.php tiap 15 mnt) — HANYA akun-bulan yang versinya = versi ins_cover saat ini; sisanya (tepi rentang, bulan berjalan,
   ringkasan belum diperbarui) dari tabel harian. Hasil = SUM tabel harian persis (decimal, sif = SUM(impr × freq)). Tabel ringkasan belum ada → harian. */
function ins_sumber_ringkas(PDO $pdo, string $from, string $to, array $acts): array {
    $harian = [[$from, $to, $acts]]; $bulan = [];
    if (!$acts) return [$harian, $bulan];
    $b1 = date('Y-m-01', strtotime($from)); if ($b1 < $from) $b1 = date('Y-m-01', strtotime($b1 . ' +1 month'));
    $penuh = []; for ($b = $b1; date('Y-m-t', strtotime($b)) <= $to; $b = date('Y-m-01', strtotime($b . ' +1 month'))) $penuh[] = $b;
    if (!$penuh) return [$harian, $bulan];
    try {
        $ph = implode(',', array_fill(0, count($acts), '?')); $akhir = date('Y-m-t', strtotime(end($penuh)));
        $q = $pdo->prepare("SELECT c.act_id, c.b FROM (SELECT act_id, DATE_FORMAT(tanggal, '%Y-%m-01') b, CONCAT(COUNT(*), '|', MAX(ditarik_at)) v FROM ins_cover
            WHERE tanggal BETWEEN ? AND ? AND act_id IN ($ph) GROUP BY act_id, b) c JOIN ins_bulan_versi r ON r.act_id = c.act_id AND r.bulan = c.b AND r.versi = c.v");
        $q->execute(array_merge([$penuh[0], $akhir], $acts));
    } catch (Throwable $e) { return [$harian, $bulan]; }   // tabel ringkasan belum dibuat
    $sah = []; foreach ($q->fetchAll(PDO::FETCH_NUM) as [$a, $b]) $sah[$b][] = (string) $a;
    $harian = [];
    if ($from < $penuh[0]) $harian[] = [$from, date('Y-m-d', strtotime($penuh[0] . ' -1 day')), $acts];
    foreach ($penuh as $b) {
        $pakai = array_values(array_intersect($acts, $sah[$b] ?? [])); $sisa = array_values(array_diff($acts, $pakai));
        if ($pakai) $bulan[] = [$b, $pakai];
        if ($sisa) $harian[] = [$b, date('Y-m-t', strtotime($b)), $sisa];
    }
    if ($akhir < $to) $harian[] = [date('Y-m-d', strtotime($akhir . ' +1 day')), $to, $acts];
    return [$harian, $bulan];
}
function ins_union(array $harian, array $bulan, string $kolomHarian, string $tbHarian, string $kolomBulan, string $tbBulan): array {
    $sql = []; $bind = [];
    foreach ($harian as [$a, $b, $acts]) { $sql[] = "SELECT $kolomHarian FROM $tbHarian WHERE tanggal BETWEEN ? AND ? AND act_id IN (" . implode(',', array_fill(0, count($acts), '?')) . ")"; array_push($bind, $a, $b, ...$acts); }
    foreach ($bulan as [$b, $acts]) { $sql[] = "SELECT $kolomBulan FROM $tbBulan WHERE bulan = ? AND act_id IN (" . implode(',', array_fill(0, count($acts), '?')) . ")"; array_push($bind, $b, ...$acts); }
    return [implode(' UNION ALL ', $sql), $bind];
}
function ins_ids(array $C): array { return array_map(fn($a) => preg_replace('/^act_/', '', $a['id']), $C['accounts']); }
$UJI = in_array('--uji', $argv, true); $PAKSA = in_array('--paksa', $argv, true);
$hari = date('Y-m-d'); $t = strtotime($hari);
$PRESET = ['hari ini' => [$hari, $hari], 'kemarin' => [date('Y-m-d', $t - 86400), date('Y-m-d', $t - 86400)], '7 hari' => [date('Y-m-d', strtotime('-6 day', $t)), $hari],
           '30 hari' => [date('Y-m-d', strtotime('-29 day', $t)), $hari], 'bulan ini' => [date('Y-m-01', $t), $hari],
           'bulan lalu' => [date('Y-m-01', strtotime('first day of last month', $t)), date('Y-m-t', strtotime('first day of last month', $t))]];
$hasil = [];
foreach ($PRESET as $nmP => [$from, $to]) {
    $nDays = (int) round((strtotime($to) - strtotime($from)) / 86400) + 1;
    $in = ['ringkas' => $nDays >= 3, 'sebagian' => true]; $ringkas = $in['ringkas'];   // [tersimpan-dulu 07 Des] sebagian = app.js baru
    $t0 = microtime(true);
    $bangun = function () use ($C, $from, $to, $nDays, $ringkas, $in, $UJI, $PAKSA) {
        $pdo = ac_pdo();
        $ids = ins_ids($C); $ph = implode(',', array_fill(0, count($ids), '?'));
        $q = $pdo->prepare("SELECT act_id, COUNT(*) n, MAX(ditarik_at) baru FROM ins_cover WHERE tanggal BETWEEN ? AND ? AND act_id IN ($ph) GROUP BY act_id");
        $q->execute(array_merge([$from, $to], $ids));
        $cov = []; foreach ($q->fetchAll() as $r) $cov[$r['act_id']] = $r;
        $q = $pdo->prepare("SELECT act_id, token_key, token_status, terakhir_ok_at, terakhir_coba_at, error_terakhir FROM ins_status WHERE act_id IN ($ph)");
        $q->execute($ids); $stat = []; foreach ($q->fetchAll() as $r) $stat[$r['act_id']] = $r;
        // [tersimpan-dulu 07 Des 2026, Mufti] sebagian=1 (app.js baru): akun yang tanggalnya tersimpan SEBAGIAN tetap dikirim (angka tanggal yang ada) +
        // 'lengkap' false + 'kurang' (tanggal yang belum tersimpan) → browser menandai "belum diperbarui", TIDAK menarik live data lama dari Meta.
        $sebagian = !empty($in['sebagian']);
        $ok = array_values(array_filter($ids, fn($id) => (int) ($cov[$id]['n'] ?? 0) === $nDays || ($sebagian && (int) ($cov[$id]['n'] ?? 0) > 0)));
        $kurangTgl = [];
        if ($sebagian && ($kr = array_filter($ids, fn($id) => in_array($id, $ok, true) && (int) $cov[$id]['n'] < $nDays))) {
            $q = $pdo->prepare("SELECT act_id, tanggal FROM ins_cover WHERE tanggal BETWEEN ? AND ? AND act_id IN (" . implode(',', array_fill(0, count($kr), '?')) . ")");
            $q->execute(array_merge([$from, $to], array_values($kr))); $punya = []; foreach ($q->fetchAll(PDO::FETCH_NUM) as [$a, $t]) $punya[$a][$t] = 1;
            foreach ($kr as $id) { $L = []; for ($d = $from; $d <= $to; $d = date('Y-m-d', strtotime($d . ' +1 day'))) if (!isset($punya[$id][$d])) $L[] = $d; $kurangTgl[$id] = $L; }
        }
        $res = [];
        foreach ($ids as $id) $res[$id] = ['covered' => in_array($id, $ok, true), 'missing' => $nDays - (int) ($cov[$id]['n'] ?? 0),
            'updated' => $cov[$id]['baru'] ?? null, 'status' => $stat[$id] ?? null]
            + (isset($kurangTgl[$id]) ? ['lengkap' => false, 'kurang' => array_slice($kurangTgl[$id], 0, 400)] : []);
        if ($ok) {
            $q = $pdo->prepare("SELECT act_id, diambil_at, raw FROM ins_struct WHERE act_id IN (" . implode(',', array_fill(0, count($ok), '?')) . ")"); $q->execute($ok);
            foreach ($q->fetchAll() as $r) {
                $res[$r['act_id']]['sv'] = (string) $r['diambil_at'];
                if ((string) ($sv[$r['act_id']] ?? '') === (string) $r['diambil_at']) $res[$r['act_id']]['raw_sama'] = true;
                else $res[$r['act_id']]['raw'] = json_decode($r['raw'], true);
            }
        }
        // data angka (tanpa struktur): dari cache kalau periode, mode & akun sama dan belum ada tarikan baru
        $ver = $ok ? max(array_map(fn($id) => (string) ($cov[$id]['baru'] ?? ''), $ok)) : '';
        $q = $pdo->prepare("SELECT MAX(diambil_at) FROM ins_ad_produk WHERE tanggal BETWEEN ? AND ?"); $q->execute([$from, $to]); $verP = (string) $q->fetchColumn();   // [katalog-produk] breakdown terbaru
        $kunci = md5(json_encode([$from, $to, $ringkas, $ok, $ver, $verP, 4]));
        $dir = '/var/lib/montera-ads/cache-local'; $f = "$dir/$kunci.json";
        $data = is_file($f) ? @file_get_contents($f) : false; $ada = $data; if ($UJI || $PAKSA) $data = false;   /* [hangatkan] uji/paksa: bangun ulang (uji = bandingkan dengan file api.php) */
        $dariCache = $data !== false;
        if (!$dariCache) {
            $names = []; $ix = []; $nm = function (string $s) use (&$names, &$ix) { if (!isset($ix[$s])) { $ix[$s] = count($names); $names[] = $s; } return $ix[$s]; };
            $D = [];
            if ($ok) {
                $ph2 = implode(',', array_fill(0, count($ok), '?')); $bind = array_merge([$from, $to], $ok);
                foreach ($ok as $id) $D[$id] = ['ad' => [], 'camp' => [], 'acc' => [], 'campday' => [], 'pp' => []];
                // [katalog-produk 19 Nov] breakdown produk katalog per iklan (jumlah periode): [ad_id, produk(idx nama), spend, purch, value]
                $q = $pdo->prepare("SELECT act_id, ad_id, produk, SUM(spend), SUM(purch), SUM(value) FROM ins_ad_produk WHERE tanggal BETWEEN ? AND ? AND act_id IN ($ph2) GROUP BY act_id, ad_id, produk");
                $q->execute($bind);
                while ($r = $q->fetch(PDO::FETCH_NUM)) $D[$r[0]]['pp'][] = [$r[1], $nm((string) $r[2]), (float) $r[3], (int) $r[4], (float) $r[5]];
                if ($ringkas) { [$SH, $SB] = ins_sumber_ringkas($pdo, $from, $to, $ok);
                    [$uAd, $bAd] = ins_union($SH, $SB, 'act_id, ad_id, adset_id, campaign_id, ad_name, adset_name, campaign_name, spend, impr, clicks, atc, purch, value, impr * freq sif, vc, v3s, thru', 'ins_ad',
                        'act_id, ad_id, adset_id, campaign_id, ad_name, adset_name, campaign_name, spend, impr, clicks, atc, purch, value, sif, vc, v3s, thru', 'ins_ad_bulan');
                    [$uCp, $bCp] = ins_union($SH, $SB, 'act_id, campaign_id, spend, impr, clicks, atc, purch, value, vc, v3s, thru', 'ins_campaign',
                        'act_id, campaign_id, spend, impr, clicks, atc, purch, value, vc, v3s, thru', 'ins_campaign_bulan'); }
                $q = $pdo->prepare($ringkas
                    ? "SELECT act_id, ? tgl, ad_id, MAX(adset_id), MAX(campaign_id), MAX(ad_name), MAX(adset_name), MAX(campaign_name), SUM(spend), SUM(impr), SUM(clicks), SUM(atc), SUM(purch), SUM(value),
                              SUM(sif) / NULLIF(SUM(impr), 0), SUM(vc), SUM(v3s), SUM(thru) FROM ($uAd) u GROUP BY act_id, ad_id ORDER BY act_id, ad_id"
                    : "SELECT act_id, tanggal, ad_id, adset_id, campaign_id, ad_name, adset_name, campaign_name, spend, impr, clicks, atc, purch, value, freq, vc, v3s, thru
                       FROM ins_ad WHERE tanggal BETWEEN ? AND ? AND act_id IN ($ph2)");
                $q->execute($ringkas ? array_merge([$from], $bAd) : $bind);
                while ($r = $q->fetch(PDO::FETCH_NUM)) $D[$r[0]]['ad'][] = [$r[1], $r[2], $r[3], $r[4], $nm((string) $r[5]), $nm((string) $r[6]), $nm((string) $r[7]),
                    (float) $r[8], (int) $r[9], (int) $r[10], (int) $r[11], (int) $r[12], (float) $r[13], round((float) $r[14], 4), (int) $r[15], (int) $r[16], (int) $r[17]];
                $q = $pdo->prepare($ringkas
                    ? "SELECT act_id, ? tgl, campaign_id, SUM(spend), SUM(impr), SUM(clicks), SUM(atc), SUM(purch), SUM(value), SUM(vc), SUM(v3s), SUM(thru) FROM ($uCp) u GROUP BY act_id, campaign_id ORDER BY act_id, campaign_id"
                    : "SELECT act_id, tanggal, campaign_id, spend, impr, clicks, atc, purch, value, vc, v3s, thru FROM ins_campaign WHERE tanggal BETWEEN ? AND ? AND act_id IN ($ph2)");
                $q->execute($ringkas ? array_merge([$from], $bCp) : $bind);
                while ($r = $q->fetch(PDO::FETCH_NUM)) $D[$r[0]]['camp'][] = [$r[1], $r[2], (float) $r[3], (int) $r[4], (int) $r[5], (int) $r[6], (int) $r[7], (float) $r[8], (int) $r[9], (int) $r[10], (int) $r[11]];
                if ($ringkas) {
                    $q = $pdo->prepare("SELECT act_id, tanggal, SUM(spend), SUM(impr), SUM(clicks) FROM ins_campaign WHERE tanggal BETWEEN ? AND ? AND act_id IN ($ph2) GROUP BY act_id, tanggal");
                    $q->execute($bind);
                    while ($r = $q->fetch(PDO::FETCH_NUM)) $D[$r[0]]['campday'][] = [$r[1], (float) $r[2], (int) $r[3], (int) $r[4]];
                }
                $q = $pdo->prepare("SELECT act_id, tanggal, spend, impr, clicks, atc, purch, value, vc, v3s, thru FROM ins_account WHERE tanggal BETWEEN ? AND ? AND act_id IN ($ph2)");
                $q->execute($bind);
                while ($r = $q->fetch(PDO::FETCH_NUM)) $D[$r[0]]['acc'][] = [$r[1], (float) $r[2], (int) $r[3], (int) $r[4], (int) $r[5], (int) $r[6], (float) $r[7], (int) $r[8], (int) $r[9], (int) $r[10]];
            }
            $data = json_encode(['data' => (object) $D, 'names' => $names, 'ringkas' => $ringkas], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if (!is_dir($dir)) @mkdir($dir, 0775, true);
            if ($UJI) { if ($ada !== false) echo "  paritas $from..$to: " . ($ada === $data ? "SAMA PERSIS dengan cache api.php" : "BEDA (" . strlen($ada) . " vs " . strlen($data) . " B)") . "\n"; }
            elseif (@file_put_contents("$f.tmp", $data) !== false) { @rename("$f.tmp", $f); @chmod($f, 0664); }
        }
        return [$f, $data, $dariCache];
    };
    [$f, $data, $dariCache] = $bangun();
    $hasil[] = sprintf('%s %s..%s %s %s %.0f ms %d KB', $nmP, $from, $to, $ringkas ? 'ringkas' : 'harian', $dariCache ? 'sudah ada' : ($UJI ? 'dibangun (uji, tidak ditulis)' : 'dibangun'), (microtime(true) - $t0) * 1000, strlen((string) $data) / 1024);
}
echo date('[Y-m-d H:i:s] ') . implode(' | ', $hasil) . "\n";
