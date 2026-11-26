<?php
/*
 * [26 Nov 2026, Mufti] Validasi Konten per Kreator real-time — tarik ulang di latar + WA ❌.
 *   1. Permintaan dari halaman kreator.php (/var/lib/montera-status/validasi-minta.json: akun × tanggal yang beda/⏳ dengan snapshot > 15 menit)
 *      → sync-insights.php range <tgl> <tgl> --acc=<akun…> per tanggal (level iklan + akun 1 putaran, tarik ulang otomatis maks 3x di dalamnya).
 *   2. Sesudahnya (dan dipanggil juga di akhir sinkron recent/pekan): tanggal ≥ 2 hari lalu yang TETAP beda (❌, bukan atribusi CPAS lintas akun)
 *      → WA ke Mufti saja (wa_japri lewat ma_wa_mufti), isi sama tidak dikirim ulang, maks 3 WA/hari.
 * Cron root tiap menit: php /var/www/montera-ads/tools/validasi-ulang.php   ·   --wa-saja : hanya cek ❌ + WA   ·   --tanpa-wa
 */
if (PHP_SAPI !== 'cli') exit;
require_once dirname(__DIR__) . '/kreator_lib.php';
$wa = !in_array('--tanpa-wa', $argv, true); $waSaja = in_array('--wa-saja', $argv, true);
$say = function (string $s) { echo '[' . date('Y-m-d H:i:s') . "] $s\n"; };
if (!$waSaja && !is_file(KR_MINTA)) exit(0);   // cron tiap menit: tidak ada permintaan = selesai
$kunci = fopen('/tmp/montera-validasi-ulang.lock', 'c');
if (!$kunci || !flock($kunci, LOCK_EX | LOCK_NB)) exit;

if (!$waSaja && is_file(KR_MINTA)) {
    $m = json_decode((string)@file_get_contents(KR_MINTA), true) ?: [];
    @unlink(KR_MINTA);
    $perTgl = [];
    foreach ((array)($m['item'] ?? []) as $it)
        if (preg_match('/^\d+$/', (string)($it['act'] ?? '')) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($it['tanggal'] ?? ''))) $perTgl[$it['tanggal']][$it['act']] = true;
    $hasil = ['diminta' => $m['waktu'] ?? null, 'oleh' => $m['oleh'] ?? null, 'mulai' => date('c'), 'tanggal' => []];
    ksort($perTgl);
    foreach ($perTgl as $t => $acc) {
        $cmd = [PHP_BINARY, '/var/www/montera-ads/tools/sync-insights.php', 'range', $t, $t, '--acc=' . implode(',', array_keys($acc))];
        $say('tarik ulang ' . $t . ' · ' . count($acc) . ' akun');
        $p = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $io);
        $out = stream_get_contents($io[1]) . stream_get_contents($io[2]); fclose($io[1]); fclose($io[2]); $kode = proc_close($p);
        echo $out;
        $hasil['tanggal'][$t] = ['akun' => count($acc), 'kode' => $kode];
    }
    $hasil['selesai'] = date('c');
    @file_put_contents(KR_ULANG, json_encode($hasil)); @chmod(KR_ULANG, 0664);
}

// ❌ nyata (tanggal ≥ 2 hari lalu, tetap beda setelah tarik ulang) → WA Mufti
$dari = date('Y-m-d', strtotime('-8 day')); $sampai = date('Y-m-d', strtotime('-2 day'));
$v = kr_validasi(kr_db(), $dari, $sampai);
if (!$v['merah']) { if ($waSaja) $say("validasi $dari..$sampai: tidak ada ❌"); exit(0); }
$baris = array_map(function ($b) { return '- ' . $b['nama'] . ' ' . date('d/m', strtotime($b['tanggal'])) . ': spent ' . number_format($b['sp_i'] - $b['sp_a'], 0, ',', '.') . ', omset ' . number_format($b['om_i'] - $b['om_a'], 0, ',', '.')
    . ', purchase ' . ($b['pu_i'] - $b['pu_a']) . ($b['coba'] ? ' (snapshot #' . $b['snapshot'] . ', ditarik ' . $b['coba'] . 'x)' : ''); }, $v['merah']);
$isi = "❌ Validasi Konten per Kreator (ads.prepareofficial.com)\nLevel iklan ≠ level akun Meta setelah tarik ulang otomatis, $dari s/d $sampai:\n" . implode("\n", array_slice($baris, 0, 15))
     . (count($baris) > 15 ? "\n…dan " . (count($baris) - 15) . ' lainnya' : '') . "\n\nCek: https://ads.prepareofficial.com/kreator.php#validasi";
$say(count($v['merah']) . " akun × tanggal ❌ ($dari..$sampai)");
if (!$wa) { echo $isi, "\n"; exit(0); }
$kode = 'kr-validasi-' . date('Ymd') . '-' . substr(md5(implode('|', $baris)), 0, 10);
try {
    $sudah = (int)ma_erp()->query("SELECT COUNT(*) FROM wa_japri WHERE kode LIKE 'kr-validasi-" . date('Ymd') . "-%'")->fetchColumn();
    $sama = (int)ma_erp()->query('SELECT COUNT(*) FROM wa_japri WHERE kode = ' . ma_erp()->quote($kode))->fetchColumn();
    if ($sama) $say('WA isi sama sudah dikirim hari ini, lewati');
    elseif ($sudah >= 3) $say('WA validasi sudah 3x hari ini, lewati');
    else $say(ma_wa_mufti($kode, $isi) ? "WA ke Mufti: $kode" : 'WA gagal: nomor Mufti tidak ditemukan');
} catch (Throwable $e) { $say('WA gagal: ' . $e->getMessage()); }
