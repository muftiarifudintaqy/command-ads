<?php
/* ============================================================
   [cocok-meta 07 Des 2026, Mufti — PENGAMAN PERMANEN ANGKA ADS = META]
   Bandingkan DB (ins_account = total akun/kartu, SUM ins_ad = dasar tabel iklan/Winning content/Excel) vs Meta API per AKUN per HARI:
   spend, purchase, purchase value (atribusi config 7d_click/1d_view, purchase "with shared items", level akun = aturan sheet metrics_akun).
   Permintaan & rumus Meta = fungsi sync-insights.php ITU SENDIRI (dimuat dari file, bukan salinan) → satu logika.
   Level iklan TANPA filter status (iklan ditolak/diarsip/dihapus ikut), semua akun config ikut (termasuk yang aksesnya bermasalah → 'galat').
   Selisih → tarik ulang hari itu (sync-insights range --acc) → cek ulang. Masih beda → status 'beda' (dashboard "⚠ belum cocok Meta") + 1 WA Mufti
   (kode gerbang-malam-gagal-YYYYMMDD-ads-meta, gerbang WA maks 1/tanggal). Tanggal belum tersimpan → 'belum'.
   Hasil: tabel ins_cocok (per akun per hari) + /var/lib/montera-ads/cocok-meta.json (ringkasan putaran terakhir).
   Pakai: php tools/cocok-meta.php malam                         (cron 02:00: 7 hari terakhir H-7..H-1 + 1 bulan acak dalam 90 hari)
          php tools/cocok-meta.php range DARI SAMPAI [--acc=ID,ID] [--tanpa-ulang] [--tanpa-wa]
   ============================================================ */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
date_default_timezone_set('Asia/Jakarta');
set_time_limit(0);
// --- muat fungsi sync-insights.php (graph, gurl, fetch_level, metrics, metrics_akun, token_candidates, db, say, MetaErr) ---
$src = file_get_contents(__DIR__ . '/sync-insights.php');
$a = strpos($src, 'const MAX_PARALEL'); $b = strpos($src, '/* ---------- main ---------- */');
if ($a === false || $b === false) { fwrite(STDERR, "struktur sync-insights.php berubah — perbarui cocok-meta.php\n"); exit(1); }
eval(substr($src, $a, $b - $a));

$arg = array_slice($argv, 1); $opt = []; $pos = [];
foreach ($arg as $x) { if (preg_match('/^--([\w-]+)(?:=(.*))?$/', $x, $m)) $opt[$m[1]] = $m[2] ?? true; else $pos[] = $x; }
$mode = $pos[0] ?? 'malam'; $hariIni = date('Y-m-d'); $kmrn = date('Y-m-d', strtotime('-1 day'));
$rentang = [];
if ($mode === 'malam') {
    $rentang[] = [date('Y-m-d', strtotime('-7 day')), $kmrn];
    $b0 = date('Y-m-01', strtotime('-90 day')); $bulan = [];
    for ($m = $b0; $m < date('Y-m-01', strtotime('-7 day')); $m = date('Y-m-01', strtotime("$m +1 month"))) $bulan[] = $m;
    if ($bulan) { $m = $bulan[array_rand($bulan)]; $rentang[] = [max($m, date('Y-m-d', strtotime('-90 day'))), min(date('Y-m-t', strtotime($m)), date('Y-m-d', strtotime('-8 day')))]; }
} elseif ($mode === 'range' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $pos[1] ?? '') && preg_match('/^\d{4}-\d{2}-\d{2}$/', $pos[2] ?? '')) {
    $rentang[] = [$pos[1], min($pos[2], $kmrn)];
} else { fwrite(STDERR, "pakai: malam | range DARI SAMPAI [--acc=..] [--tanpa-ulang] [--tanpa-wa]\n"); exit(1); }
$ACCS = $C['accounts'];
if (!empty($opt['acc'])) { $w = explode(',', (string) $opt['acc']); $ACCS = array_values(array_filter($ACCS, fn($x) => in_array(preg_replace('/^act_/', '', $x['id']), $w, true))); }
$ulangBoleh = empty($opt['tanpa-ulang']); $waBoleh = empty($opt['tanpa-wa']);
$db = db();
if ((int) $db->query("SELECT GET_LOCK('ins_cocok_meta" . (empty($opt['acc']) ? '' : '_' . md5((string) $opt['acc'])) . "', 0)")->fetchColumn() !== 1) { say('cocok-meta masih berjalan, lewati'); exit(0); }

/** Meta per hari untuk 1 akun: [tgl => ['akun' => [sp,pu,val], 'iklan' => [sp,pu,val]]] */
function meta_hari(string $act, string $tok, string $d1, string $d2, array $aturan): array {
    $cara = []; $o = [];
    $dua = function (string $lv, string $id) use ($act, $tok, $d1, $d2, &$cara) {   // = sync_account $dua (spend & konversi terpisah)
        $k = fn($r) => $r['date_start'] . '|' . ($id ? ($r[$id] ?? '') : '');
        $sp = []; foreach (fetch_level($act, "$lv:spend", $d1, $d2, $tok, $cara) as $r) $sp[$k($r)] = $r;
        $kv = []; foreach (fetch_level($act, "$lv:konv", $d1, $d2, $tok, $cara) as $r) $kv[$k($r)] = $r;
        $rows = [];
        foreach (array_keys($sp + $kv) as $x) {
            $r = $sp[$x] ?? ($kv[$x] + ['spend' => 0, 'impressions' => 0]);
            foreach (['inline_link_clicks', 'actions', 'action_values', 'catalog_segment_actions', 'catalog_segment_value', 'video_thruplay_watched_actions'] as $f) if (isset($kv[$x][$f])) $r[$f] = $kv[$x][$f]; else unset($r[$f]);
            $rows[] = $r;
        }
        return $rows;
    };
    foreach ($dua('account', '') as $r) { $m = metrics_akun($r, $aturan); $o[$r['date_start']]['akun'] = [(float) $m['spend'], (int) $m['purch'], (float) $m['value']]; }
    foreach ($dua('ad', 'ad_id') as $r) { $m = metrics($r); $t = $r['date_start']; $x = $o[$t]['iklan'] ?? [0.0, 0, 0.0];
        $o[$t]['iklan'] = [$x[0] + $m['spend'], $x[1] + $m['purch'], $x[2] + $m['value']]; }
    return $o;
}
function db_hari(PDO $db, string $id, string $d1, string $d2): array {
    $o = [];
    $q = $db->prepare("SELECT tanggal, spend, purch, value FROM ins_account WHERE act_id = ? AND tanggal BETWEEN ? AND ?"); $q->execute([$id, $d1, $d2]);
    foreach ($q->fetchAll(PDO::FETCH_NUM) as $r) $o[$r[0]]['akun'] = [(float) $r[1], (int) $r[2], (float) $r[3]];
    $q = $db->prepare("SELECT tanggal, SUM(spend), SUM(purch), SUM(value) FROM ins_ad WHERE act_id = ? AND tanggal BETWEEN ? AND ? GROUP BY tanggal"); $q->execute([$id, $d1, $d2]);
    foreach ($q->fetchAll(PDO::FETCH_NUM) as $r) $o[$r[0]]['iklan'] = [(float) $r[1], (int) $r[2], (float) $r[3]];
    $q = $db->prepare("SELECT tanggal FROM ins_cover WHERE act_id = ? AND tanggal BETWEEN ? AND ?"); $q->execute([$id, $d1, $d2]);
    foreach ($q->fetchAll(PDO::FETCH_COLUMN) as $t) $o[$t]['cover'] = true;
    return $o;
}
/** sama = spend & value dibulatkan rupiah sama, purchase persis (= aturan kr_validasi / banding_level) */
$sama3 = fn(array $a, array $b) => round($a[0]) == round($b[0]) && $a[1] === $b[1] && round($a[2]) == round($b[2]);
function banding(array $D, array $M, string $tgl, callable $sama3): array {   // → [status, catatan]
    if (empty($D[$tgl]['cover'])) return ['belum', 'tanggal belum tersimpan'];
    $nol = [0.0, 0, 0.0]; $c = [];
    foreach (['akun', 'iklan'] as $lv) { $d = $D[$tgl][$lv] ?? $nol; $m = $M[$tgl][$lv] ?? $nol;
        if (!$sama3($d, $m)) $c[] = sprintf('%s: DB %s/%d/%s vs Meta %s/%d/%s', $lv, round($d[0]), $d[1], round($d[2]), round($m[0]), $m[1], round($m[2])); }
    return [$c ? 'beda' : 'ok', implode(' · ', $c)];
}
$simpan = $db->prepare("REPLACE INTO ins_cocok (act_id, tanggal, status, akun_db_sp, akun_meta_sp, akun_db_pu, akun_meta_pu, akun_db_val, akun_meta_val,
    iklan_db_sp, iklan_meta_sp, iklan_db_pu, iklan_meta_pu, iklan_db_val, iklan_meta_val, ditarik_ulang, catatan, dicek_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW())");
$tulis = function (string $id, string $t, string $st, array $D, array $M, int $ulang, string $cat) use ($simpan) {
    $d = $D[$t] ?? []; $m = $M[$t] ?? []; $z = [null, null, null];
    [$ads, $adp, $adv] = $d['akun'] ?? $z; [$ams, $amp, $amv] = $m['akun'] ?? $z; [$ids, $idp, $idv] = $d['iklan'] ?? $z; [$ims, $imp, $imv] = $m['iklan'] ?? $z;
    $simpan->execute([$id, $t, $st, $ads, $ams, $adp, $amp, $adv, $amv, $ids, $ims, $idp, $imp, $idv, $imv, $ulang, mb_substr($cat, 0, 300)]);
};
$sync = __DIR__ . '/sync-insights.php';
$R = ['mulai' => date('c'), 'mode' => $mode, 'rentang' => $rentang, 'akun' => 0, 'hari' => 0, 'ok_awal' => 0, 'diperbaiki' => 0, 'beda' => [], 'belum' => [], 'galat' => []];
say("cocok-meta $mode: " . implode(', ', array_map(fn($r) => "$r[0]..$r[1]", $rentang)) . ' · ' . count($ACCS) . ' akun');
foreach ($ACCS as $acc) {
    $act = (string) $acc['id']; if (strpos($act, 'act_') !== 0) $act = 'act_' . $act; $id = substr($act, 4);
    $q = $db->prepare("SELECT metode, cpas_only FROM akun WHERE act_id = ? LIMIT 1"); $q->execute([$act]); $aturan = $q->fetch() ?: [];
    // token: yang terakhir berhasil (ins_status.token_key) dulu, lalu kandidat lain
    $q = $db->prepare("SELECT token_key FROM ins_status WHERE act_id = ?"); $q->execute([$id]); $kunciTok = (string) $q->fetchColumn();
    $cand = token_candidates($C, $acc); if (isset($cand[$kunciTok])) $cand = [$kunciTok => $cand[$kunciTok]] + $cand;
    $tok = null; foreach ($cand as $t) { try { graph('GET', gurl($act, ['fields' => 'name'], $t)); $tok = $t; break; } catch (Throwable $e) { } }
    $R['akun']++;
    foreach ($rentang as [$d1, $d2]) {
        $D = db_hari($db, $id, $d1, $d2);
        if (!$tok) { foreach (days_between($d1, $d2) as $t) { $tulis($id, $t, empty($D[$t]['cover']) ? 'belum' : 'galat', $D, [], 0, 'tidak ada token yang bisa membaca akun ini'); }
            $R['galat'][] = "$acc[name] $d1..$d2 (token/akses)"; continue; }
        try { $M = meta_hari($act, $tok, $d1, $d2, $aturan); }
        catch (Throwable $e) { foreach (days_between($d1, $d2) as $t) $tulis($id, $t, 'galat', $D, [], 0, 'Meta: ' . $e->getMessage()); $R['galat'][] = "$acc[name] $d1..$d2: " . mb_substr($e->getMessage(), 0, 80); continue; }
        $beda = [];
        foreach (days_between($d1, $d2) as $t) {
            $R['hari']++;
            [$st, $cat] = banding($D, $M, $t, $sama3);
            if ($st === 'ok') { $R['ok_awal']++; $tulis($id, $t, 'ok', $D, $M, 0, ''); }
            else $beda[$t] = [$st, $cat];
        }
        if (!$beda) continue;
        // tarik ulang hari yang beda / belum tersimpan (blok tanggal berurutan), lalu cek ulang
        if ($ulangBoleh) {
            $tg = array_keys($beda); sort($tg); $blok = []; foreach ($tg as $t) { $n = count($blok); if ($n && date('Y-m-d', strtotime($blok[$n - 1][1] . ' +1 day')) === $t) $blok[$n - 1][1] = $t; else $blok[] = [$t, $t]; }
            foreach ($blok as [$x1, $x2]) { say("  $acc[name]: tarik ulang $x1..$x2 (" . count($beda) . ' hari beda)'); exec(PHP_BINARY . ' ' . escapeshellarg($sync) . " range $x1 $x2 --acc=$id 2>&1", $out); }
            $D = db_hari($db, $id, $d1, $d2);
            try { $M2 = meta_hari($act, $tok, min($tg), max($tg), $aturan); $M = $M2 + $M; foreach ($M2 as $t => $v) $M[$t] = $v; } catch (Throwable $e) { }
        }
        foreach ($beda as $t => [$st0, $cat0]) {
            [$st, $cat] = banding($D, $M, $t, $sama3);
            // H-1/H-2: Meta masih menambah angka (audit 30/11) → tetap beda sesudah tarik ulang = 'belum' (⏳, tanpa WA); malam berikutnya dicek ketat lagi (jendela 7 hari)
            if ($st === 'beda' && $t >= date('Y-m-d', strtotime('-2 day'))) { $st = 'belum'; $cat = 'Meta masih menambah angka (H-1/H-2): ' . $cat; }
            $tulis($id, $t, $st, $D, $M, $ulangBoleh ? 1 : 0, $st === 'ok' ? "diperbaiki (awal: $cat0)" : $cat);
            if ($st === 'ok') $R['diperbaiki']++; elseif ($st === 'belum') $R['belum'][] = "$acc[name] $t"; else $R['beda'][] = "$acc[name] $t: $cat";
            say("  $acc[name] $t: " . ($st === 'ok' ? "DIPERBAIKI ($cat0)" : strtoupper($st) . " $cat"));
        }
    }
}
$R['selesai'] = date('c');
if (empty($opt['acc'])) @file_put_contents('/var/lib/montera-ads/cocok-meta.json', json_encode($R, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
say(sprintf('selesai: %d akun · %d akun-hari · cocok %d · diperbaiki %d · tetap beda %d · belum tersimpan %d · galat %d',
    $R['akun'], $R['hari'], $R['ok_awal'], $R['diperbaiki'], count($R['beda']), count($R['belum']), count($R['galat'])));
if ($waBoleh && ($R['beda'] || $R['galat'])) {
    require_once '/opt/montera-ads/lib.php';
    ma_wa_mufti('gerbang-malam-gagal-' . date('Ymd') . '-ads-meta', "⚠️ ADS ≠ Meta sesudah tarik ulang ($mode " . date('d/m H:i') . "): " . count($R['beda']) . " akun-hari beda, " . count($R['galat']) . " galat.\n"
        . implode("\n", array_slice(array_merge($R['beda'], $R['galat']), 0, 8)) . "\nRincian: ads.prepareofficial.com → 🔍 Cek data.");
}
exit(($R['beda'] || $R['galat']) ? 2 : 0);
