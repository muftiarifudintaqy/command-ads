<?php
/* ============================================================
   API ADS COMMAND — jembatan browser → Meta Graph API & AI.
   Token & API key hanya dibaca di sini (config.php).
   ============================================================ */
declare(strict_types=1);
// Jangan pernah cetak warning/deprecated ke output — itu merusak JSON (penyebab "Server PHP error (HTTP 200)")
ini_set('display_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL & ~E_DEPRECATED & ~E_USER_DEPRECATED);
ob_start();
require __DIR__ . '/auth.php';
ma_session_start();
$C = require __DIR__ . (is_file(__DIR__ . '/config.php') ? '/config.php' : '/config.example.php');   // laptop: config.php · server: env var
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function out(array $x, int $code = 200): void {
    while (ob_get_level()) ob_end_clean();   // buang output nyasar apa pun
    http_response_code($code);
    echo json_encode($x, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function fail(string $msg, int $code = 400): void { out(['error' => ['message' => $msg]], $code); }

// --- keamanan: login + CSRF ---
if (empty($_SESSION['ac_ok']) && ($ru = ma_remember_check($C)) !== null) { $_SESSION['ac_ok'] = true; $_SESSION['ac_user'] = $ru; }   // login tahan lama
if ((($C['app_password'] ?? '') !== '' || !empty($C['login_users'])) && empty($_SESSION['ac_ok'])) fail('Belum login', 401);
if (($_GET['action'] ?? '') === 'csrf') {   // token CSRF baru untuk halaman yang sesinya diperbarui (user tetap login lewat cookie "ingat saya")
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(16));
    out(['csrf' => $_SESSION['csrf']]);
}
if (!hash_equals((string)($_SESSION['csrf'] ?? ''), (string)($_SERVER['HTTP_X_CSRF'] ?? ''))) fail('Sesi tidak valid', 401);
session_write_close();   // lepas kunci session supaya request paralel tidak antre
if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Method tidak diizinkan', 405);
set_time_limit(180);

$in = json_decode((string)file_get_contents('php://input'), true) ?: [];
$action = $_GET['action'] ?? '';

/* [rem-live 07 Des 2026, Mufti — URGENT] Tarik LIVE Meta (insights) dari browser hanya untuk tanggal ≥ H-3 (WIB).
   Data lama SELALU dari tabel tersimpan (ins_*, diisi /opt/montera-ads/sync-insights.php); pengisian tanggal lama = backfill server, bukan browser.
   Pelajaran 07/12: Winning content 1 Agu–6 Des → Agustus belum tersimpan → 43 akun ditarik live dari browser, "Mengulang akun… 8/17 (3332 dtk)". */
function rem_live(string $path, array $params): ?array {
    if (!preg_match('#/insights$#', $path)) return null;
    $tr = $params['time_range'] ?? null; if (is_string($tr)) $tr = json_decode($tr, true);
    $since = is_array($tr) ? (string) ($tr['since'] ?? '') : '';
    if ($since === '') return null;
    $batas = (new DateTime('now', new DateTimeZone('Asia/Jakarta')))->modify('-3 day')->format('Y-m-d');
    if ($since >= $batas) return null;
    return ['message' => "Tanggal sebelum $batas tidak ditarik live dari browser — memakai data tersimpan", 'code' => 'rem_live', 'rem_live' => true];
}

function http_req(string $method, string $url, ?string $body = null, array $headers = [], int $timeout = 60): array {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_TIMEOUT        => $timeout,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_ENCODING       => '',      // terima gzip → lebih cepat
        CURLOPT_IPRESOLVE      => CURL_IPRESOLVE_V4,   // server VPS: IPv6 sering lambat/timeout → paksa IPv4
    ]);
    if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    $txt = curl_exec($ch);
    $st = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    return [$st, $txt === false ? '' : $txt, $err];
}
function acc_token(array $C, string $accId): ?string {
    $accId = preg_replace('/^act_/', '', $accId);
    foreach ($C['accounts'] as $a) {
        if (preg_replace('/^act_/', '', $a['id']) !== $accId) continue;
        $tokCfg = $C['tokens'][$a['token']] ?? null;
        // [peta-token 29 Okt] token yang BENAR-BENAR punya akses (peta /me/adaccounts tiap token, /var/lib/montera-ads/peta-token.json,
        // disegarkan cek pagi 06:00 & penarik). Token config yang tidak punya akses tidak dipakai → tidak ada lagi #200 karena token salah.
        $peta = json_decode((string) @file_get_contents('/var/lib/montera-ads/peta-token.json'), true);
        $boleh = $peta['akun'][$accId] ?? [];
        if ($boleh) {
            $etc = json_decode((string) @file_get_contents('/etc/montera-ads-meta.json'), true) ?: [];
            foreach ($boleh as $k) if (!empty($etc[$k]) && $etc[$k] === $tokCfg) return $tokCfg;   // token config memang punya akses
            foreach ($boleh as $k) if (!empty($etc[$k])) return $etc[$k];                         // token portfolio yang punya akses
        }
        return $tokCfg;
    }
    return null;
}

/* ---------- [status-akun 29 Okt] kotak "Valid s/d [tgl] · N/N akun OK" ---------- */
if ($action === 'status_akun') {
    $cek = json_decode((string) @file_get_contents('/var/lib/montera-ads/cek-akun-pagi.json'), true) ?: [];
    $ids = array_map(fn($a) => preg_replace('/^act_/', '', $a['id']), $C['accounts']); $nama = array_combine($ids, array_column($C['accounts'], 'name'));
    $tok = [];
    try { $pdo = ac_pdo(); $ph = implode(',', array_fill(0, count($ids), '?'));
        $q = $pdo->prepare("SELECT act_id, token_status FROM ins_status WHERE act_id IN ($ph)"); $q->execute($ids); foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $r) $tok[$r['act_id']] = $r['token_status']; } catch (Throwable $e) {}
    $ok = 0; $catatan = [];
    foreach ($ids as $id) {
        $p = $cek['akun'][$id] ?? null; $t = $tok[$id] ?? 'ok';
        if (in_array($t, ['no_access', 'invalid'], true)) { $catatan[] = "{$nama[$id]}: akses perlu dicek (" . ($t === 'invalid' ? 'token invalid' : 'tidak ada akses') . ')'; continue; }
        if ($p && $p['status'] === 'akses') { $catatan[] = "{$nama[$id]}: {$p['catatan']}"; continue; }
        if ($p && $p['status'] === 'selisih') { $catatan[] = "{$nama[$id]}: selisih setelah tarik ulang — {$p['catatan']}"; continue; }
        $ok++;
    }
    // [gerbang 28 Nov, Mufti] akun yang gagal cek (selisih setelah tarik ulang) → angkanya ditahan dari tim untuk tanggal itu; alasan teknis hanya admin
    require_once __DIR__ . '/gerbang_lib.php'; $adm = gb_admin();
    out(['valid_sd' => $cek['valid_sd'] ?? null, 'cek_pagi' => isset($cek['waktu']) ? (new DateTime($cek['waktu']))->setTimezone(new DateTimeZone('Asia/Jakarta'))->format('d/m H:i') : null, 'ok' => $ok, 'total' => count($ids),
         'catatan' => $adm ? $catatan : [], 'admin' => $adm, 'tahan' => (object) gb_akun_tahan(), 'perlu_dicek' => $adm ? GB_PERLU_DICEK : '']);
}

/* ---------- [validasi-total 30 Okt] kotak "Status Data": hasil Validasi Harian Total (ERP & ads), rincian hanya untuk Iklan ---------- */
/* [ukur-muat 19 Nov, Mufti] waktu muat dashboard dari browser per tahap (ms) → /var/lib/montera-ads/ukur-muat.jsonl (sebelum → sesudah percepatan) */
if ($action === 'ukur') {
    $ms = []; foreach ((array)($in['ms'] ?? []) as $k => $v) if (preg_match('/^[a-z_]{1,20}$/', (string)$k)) $ms[$k] = max(0, min(600000, (int)$v));
    $n = []; foreach ((array)($in['n'] ?? []) as $k => $v) if (preg_match('/^[a-z_]{1,20}$/', (string)$k)) $n[$k] = max(0, (int)$v);
    $x = ['waktu' => date('c'), 'user' => (string)($_SESSION['ac_user'] ?? ''), 'from' => ins_date((string)($in['from'] ?? '')) ? $in['from'] : '', 'to' => ins_date((string)($in['to'] ?? '')) ? $in['to'] : '',
          'ver' => substr(preg_replace('/[^a-z0-9_-]/i', '', (string)($in['ver'] ?? '')), 0, 20), 'hp' => !empty($in['hp']), 'ms' => $ms, 'n' => $n,
          'galat' => mb_substr(preg_replace('/[\x00-\x1F]+/', ' ', (string)($in['galat'] ?? '')), 0, 800), 'ua' => mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 160)];   // [galat 19 Nov] error JS browser
    @file_put_contents('/var/lib/montera-ads/ukur-muat.jsonl', json_encode($x, JSON_UNESCAPED_UNICODE) . "\n", FILE_APPEND | LOCK_EX);
    out(['ok' => true]);
}
if ($action === 'status_total') {
    $v = json_decode((string) @file_get_contents('/var/lib/montera-status/validasi-total.json'), true) ?: [];
    $b = [];
    // [iklan-shopee 17 Nov] + Iklan Shopee. [20 Nov] komentar ini dulu satu baris dengan "$x = ..." → $x tidak pernah terisi, kotak Status Data kosong
    foreach (['order', 'resi', 'omzet', 'dana', 'iklan', 'iklan_shopee', 'laba', 'stok', 'absensi'] as $k) {
        $x = $v['bagian'][$k] ?? null; if (!$x) continue;
        $b[$k] = ['nama' => $x['nama'], 'status' => $x['status'], 'teks' => $x['teks'], 'valid_sd' => $x['valid_sd'] ?? null, 'selisih' => (int) ($x['selisih'] ?? 0),
                  'rincian' => $k === 'iklan' ? array_slice($x['rincian'] ?? [], 0, 15) : [], 'catatan' => $k === 'iklan' ? array_values(array_filter($x['catatan'] ?? [])) : []]; }
    require_once __DIR__ . '/gerbang_lib.php'; $adm = gb_admin();   // [gerbang 28 Nov] tim: hanya ✅ / ⏳ sedang dicek, tanpa rincian teknis
    if (!$adm) foreach ($b as $k => $x) $b[$k] = ['nama' => $x['nama'], 'status' => $x['status'] === 'ok' ? 'ok' : 'warn', 'teks' => $x['status'] === 'ok' ? 'cocok dengan sumber' : 'sedang dicek', 'valid_sd' => $x['valid_sd'], 'selisih' => 0, 'rincian' => [], 'catatan' => []];
    out(['dibuat' => $v['dibuat'] ?? null, 'bagian' => $b, 'admin' => $adm]);
}

/* ---------- 1. GET ke Meta Graph API ---------- */
if ($action === 'graph') {
    $tok  = acc_token($C, (string)($in['acc'] ?? ''));
    $path = (string)($in['path'] ?? '');
    if (!$tok) fail('Token Meta kosong untuk akun ini — isi di config.php atau env var META_TOKEN_PREPARE / META_TOKEN_SKINLYFE');
    if (!preg_match('#^[A-Za-z0-9_/]+$#', $path)) fail('Path tidak valid');
    if ($rl = rem_live($path, (array) ($in['params'] ?? []))) out(['error' => $rl]);
    $q = [];
    foreach (($in['params'] ?? []) as $k => $v) $q[$k] = is_array($v) ? json_encode($v) : (string)$v;
    $q['access_token'] = $tok;
    [$st, $txt, $err] = http_req('GET', "https://graph.facebook.com/{$C['graph_version']}/$path?" . http_build_query($q));
    if ($err) fail("Koneksi ke Meta gagal: $err", 502);
    $j = json_decode($txt, true);
    if (!is_array($j)) fail("Respon Meta tidak valid (HTTP $st)", 502);
    if (isset($j['paging'])) {   // jangan kirim URL "next" (berisi token) ke browser — cukup cursor-nya
        $j['next_after'] = isset($j['paging']['next']) ? ($j['paging']['cursors']['after'] ?? null) : null;
        unset($j['paging']);
    }
    out($j);
}

/* ---------- 1b. BANYAK request sekaligus (paralel di server) → sync 20 akun jauh lebih cepat ---------- */
if ($action === 'multi') {
    $reqs = $in['requests'] ?? [];
    if (!is_array($reqs) || count($reqs) > 300) fail('Request tidak valid');
    $results = array_fill(0, count($reqs), null);
    $data = []; $queue = [];
    foreach (array_values($reqs) as $i => $r) {
        $tok = acc_token($C, (string)($r['acc'] ?? ''));
        $path = (string)($r['path'] ?? '');
        if (!$tok) { $results[$i] = ['error' => ['message' => 'Token Meta kosong untuk akun ini — isi di config.php atau env var META_TOKEN_PREPARE / META_TOKEN_SKINLYFE']]; continue; }
        if (!preg_match('#^[A-Za-z0-9_/]+$#', $path)) { $results[$i] = ['error' => ['message' => 'Path tidak valid']]; continue; }
        if ($rl = rem_live($path, (array) ($r['params'] ?? []))) { $results[$i] = ['error' => $rl]; continue; }
        $q = [];
        foreach (($r['params'] ?? []) as $k => $v) $q[$k] = is_array($v) ? json_encode($v) : (string)$v;
        $q['access_token'] = $tok;
        $data[$i] = [];
        $queue[] = [$i, "https://graph.facebook.com/{$C['graph_version']}/$path?" . http_build_query($q)];
    }
    $mh = curl_multi_init();
    $active = []; $urlOf = []; $coba = []; $tunda = [];
    // [29 Okt] antre pelan: maks 4 koneksi paralel (dulu 20) + limit Meta (4/17/32/613/80000+) ditunggu & diulang maks 3x
    // (jeda 3/6/12 dtk, total tunggu maks ±40 dtk). Request yang tetap gagal hanya menandai dirinya sendiri; akun lain tetap jalan.
    $MAX = 4; $batasWaktu = time() + 40;
    while ($queue || $active || $tunda) {
        foreach ($tunda as $k => [$siap, $item]) if ($siap <= microtime(true)) { $queue[] = $item; unset($tunda[$k]); }
        while ($queue && count($active) < $MAX) {
            [$i, $url] = array_shift($queue);
            $urlOf[$i] = $url;
            $ch = curl_init($url);
            curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 90, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_ENCODING => '', CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4]);
            curl_multi_add_handle($mh, $ch);
            $active[spl_object_id($ch)] = $i;
        }
        do { $st = curl_multi_exec($mh, $running); } while ($st === CURLM_CALL_MULTI_PERFORM);
        while ($info = curl_multi_info_read($mh)) {
            $ch = $info['handle'];
            $i = $active[spl_object_id($ch)];
            unset($active[spl_object_id($ch)]);
            $txt = curl_multi_getcontent($ch);
            $err = curl_error($ch);
            curl_multi_remove_handle($mh, $ch);
                    $j = $err ? null : json_decode((string)$txt, true);
            if (!is_array($j)) { $results[$i] = ['error' => ['message' => $err ?: 'Respon Meta tidak valid']]; continue; }
            if (isset($j['error'])) {
                $kode = (int) ($j['error']['code'] ?? 0);
                $limit = in_array($kode, [4, 17, 32, 613], true) || ($kode >= 80000 && $kode <= 80014);
                if ($limit && ($coba[$i] ?? 0) < 3 && time() < $batasWaktu) { $coba[$i] = ($coba[$i] ?? 0) + 1;
                    $tunda[] = [microtime(true) + 3 * (2 ** ($coba[$i] - 1)), [$i, $urlOf[$i]]]; continue; }
                $results[$i] = ['error' => $j['error']]; continue;
            }
            if (isset($j['data']) && is_array($j['data'])) {
                foreach ($j['data'] as $row) $data[$i][] = $row;
                if (!empty($j['paging']['next']) && count($data[$i]) < 60000) { $queue[] = [$i, $j['paging']['next']]; continue; }   // halaman berikutnya
                $results[$i] = ['data' => $data[$i]];
            } else {
                $results[$i] = ['obj' => $j];
            }
        }
        if ($active) curl_multi_select($mh, 0.5); elseif ($tunda && !$queue) usleep(200000);
    }
    curl_multi_close($mh);
    out(['results' => $results]);
}

/* ---------- 2. Ubah status / budget di Meta ---------- */
if ($action === 'post') {
    $tok = acc_token($C, (string)($in['acc'] ?? ''));
    $id  = (string)($in['id'] ?? '');
    if (!$tok || !preg_match('/^\d+$/', $id)) fail('Akun / ID tidak valid');
    $f = [];
    if (isset($in['status']) && in_array($in['status'], ['ACTIVE', 'PAUSED'], true)) $f['status'] = $in['status'];
    if (isset($in['daily_budget']) && ctype_digit((string)$in['daily_budget'])) $f['daily_budget'] = (string)$in['daily_budget'];
    if (!$f) fail('Tidak ada perubahan yang diizinkan');
    $f['access_token'] = $tok;
    [$st, $txt, $err] = http_req('POST', "https://graph.facebook.com/{$C['graph_version']}/$id", http_build_query($f), ['Content-Type: application/x-www-form-urlencoded']);
    if ($err) fail("Koneksi ke Meta gagal: $err", 502);
    unset($f['access_token']);
    @mkdir(__DIR__ . '/logs', 0750, true);
    @file_put_contents(__DIR__ . '/logs/actions.log', json_encode(['t' => date('c'), 'ip' => $_SERVER['REMOTE_ADDR'] ?? '', 'acc' => $in['acc'], 'id' => $id, 'set' => $f, 'meta' => json_decode($txt, true)]) . "\n", FILE_APPEND | LOCK_EX);
    out(json_decode($txt, true) ?: ['error' => ['message' => "Respon Meta tidak valid (HTTP $st)"]]);
}

/* ---------- 2b. Export ke Google Sheets (lewat Google Apps Script Web App milik sendiri) ---------- */
if ($action === 'gsheet') {
    $G = $C['google_sheets'] ?? [];
    if (empty($G['webapp_url']) || empty($G['secret'])) fail('Google Sheets belum diatur: isi google_sheets → webapp_url & secret di config.php');
    set_time_limit(360);
    $payload = json_encode([
        'secret'   => $G['secret'],
        'title'    => (string)($in['title'] ?? 'Montera Ads'),
        'sheets'   => $in['sheets'] ?? [],
        'share'    => $G['share_with'] ?? [],
        'linkView' => !empty($G['link_view']),
        'folderId' => (string)($G['folder_id'] ?? ''),
    ], JSON_UNESCAPED_UNICODE);
    $ch = curl_init($G['webapp_url']);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_POSTFIELDS => $payload,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_FOLLOWLOCATION => true,          // Apps Script membalas 302 → ikuti (POST otomatis jadi GET, memang begitu caranya)
        CURLOPT_TIMEOUT => 340, CURLOPT_CONNECTTIMEOUT => 15, CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
    ]);
    $txt = curl_exec($ch); $st = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); $err = curl_error($ch);
    if ($err) fail("Koneksi ke Google gagal: $err", 502);
    $j = json_decode((string)$txt, true);
    if (!is_array($j)) fail("Respon Google tidak valid (HTTP $st). Cek deploy Web App: Execute as = Me, Who has access = Anyone.", 502);
    if (!empty($j['error'])) fail('Google Sheets: ' . $j['error']);
    out(['url' => (string)($j['url'] ?? '')]);
}

/* koneksi DB montera_ads (riwayat chat, nama pengguna) */
function ac_pdo(): PDO {
    static $p = null; if ($p) return $p;
    $e = []; foreach (@file('/etc/montera-ads-db.env', FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $l) if (strpos($l, '=') !== false) { [$k, $v] = explode('=', $l, 2); $e[trim($k)] = trim($v, " \t\"'"); }
    return $p = new PDO('mysql:host=' . ($e['DB_HOST'] ?? 'localhost') . ';dbname=' . ($e['DB_NAME'] ?? 'montera_ads') . ';charset=utf8mb4', $e['DB_USER'] ?? '', $e['DB_PASS'] ?? '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
}

/* ---------- 3. Data Meta dari TABEL LOKAL (diisi cron /opt/montera-ads/sync-insights.php) ----------
   Dashboard tidak perlu menunggu Meta: angka per hari per iklan/campaign/akun sudah tersimpan.
   Akun yang tanggalnya belum lengkap ditarik (ins_cover) dikembalikan covered=false → app.js ambil live. */
function ins_ids(array $C): array { return array_map(fn($a) => preg_replace('/^act_/', '', $a['id']), $C['accounts']); }
function ins_date(string $s): bool { return (bool) preg_match('/^\d{4}-\d{2}-\d{2}$/', $s); }
function out_gz(array $x): void {   // respon besar (sebulan data iklan) → gzip
    while (ob_get_level()) ob_end_clean();
    $j = json_encode($x, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if (strlen($j) > 2048 && strpos((string) ($_SERVER['HTTP_ACCEPT_ENCODING'] ?? ''), 'gzip') !== false) {
        header('Content-Encoding: gzip'); header('Vary: Accept-Encoding'); $j = gzencode($j, 5);
    }
    echo $j; exit;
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
if ($action === 'local') {
    // [cepat 19 Nov, Mufti] ringkas=1 (rentang ≥ 3 hari): level iklan & campaign = 1 baris JUMLAH per periode (tanggal = from), total sama persis;
    //   harian per akun tetap per tanggal (Rekap harian), harian campaign per akun (campday) untuk spend sumber "campaign".
    //   Rincian harian per iklan/campaign diambil saat perlu lewat action=local_hari (panel tren, rekap harian dengan pencarian, Montera AI).
    // sv = {act_id: diambil_at} struktur yang sudah ada di browser → struktur tidak dikirim ulang kalau sama.
    // Cache data per (periode, ringkas, akun) di server; kunci memuat jam tarik terakhir (ins_cover) → hangus otomatis setelah sync baru.
    $from = (string) ($in['from'] ?? ''); $to = (string) ($in['to'] ?? '');
    if (!ins_date($from) || !ins_date($to) || $from > $to) fail('Tanggal tidak valid');
    $nDays = (int) round((strtotime($to) - strtotime($from)) / 86400) + 1;
    if ($nDays > 400) fail('Rentang terlalu panjang');
    $ringkas = !empty($in['ringkas']); $sv = is_array($in['sv'] ?? null) ? $in['sv'] : [];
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
    $data = is_file($f) ? @file_get_contents($f) : false;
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
        if (@file_put_contents("$f.tmp", $data) !== false) @rename("$f.tmp", $f);
        if (mt_rand(1, 20) === 1) foreach (glob("$dir/*.json") ?: [] as $x) if (filemtime($x) < time() - 86400) @unlink($x);   // bersihkan cache > 1 hari
    }
    // [kompat 19 Nov] tab yang masih memuat app.js lama (tanpa 'ringkas'/'sv') → bentuk lama: data angka di dalam accounts[id]
    if (!array_key_exists('ringkas', $in)) {
        $dd = json_decode($data, true);
        foreach (($dd['data'] ?? []) as $id => $x) if (isset($res[$id])) { $res[$id] += ['ad' => $x['ad'], 'camp' => $x['camp'], 'acc' => $x['acc']]; if (!isset($res[$id]['raw']) && !empty($res[$id]['raw_sama'])) unset($res[$id]['raw_sama']); }
        if ($ok) { $q = $pdo->prepare("SELECT act_id, raw FROM ins_struct WHERE act_id IN (" . implode(',', array_fill(0, count($ok), '?')) . ")"); $q->execute($ok); foreach ($q->fetchAll() as $r) if (!isset($res[$r['act_id']]['raw'])) $res[$r['act_id']]['raw'] = json_decode($r['raw'], true); }
        out_gz(['accounts' => $res, 'names' => $dd['names'] ?? [], 'now' => date('Y-m-d H:i:s')]);
    }
    // gabung: {"accounts":…,"now":…,"cache":…, <isi data>}
    $j = '{"accounts":' . json_encode((object) $res, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . ',"now":"' . date('Y-m-d H:i:s') . '","cache":' . ($dariCache ? 'true' : 'false') . ',' . substr($data, 1);
    while (ob_get_level()) ob_end_clean();
    if (strpos((string) ($_SERVER['HTTP_ACCEPT_ENCODING'] ?? ''), 'gzip') !== false) { header('Content-Encoding: gzip'); header('Vary: Accept-Encoding'); $j = gzencode($j, 5); }
    header('Content-Type: application/json; charset=utf-8');
    echo $j; exit;
}
/* [cepat 19 Nov] rincian HARIAN per iklan / campaign (mode ringkas): dipakai panel tren, rekap harian dengan pencarian, Montera AI */
if ($action === 'local_hari') {
    $from = (string) ($in['from'] ?? ''); $to = (string) ($in['to'] ?? '');
    if (!ins_date($from) || !ins_date($to) || $from > $to) fail('Tanggal tidak valid');
    $ad = array_values(array_filter(array_map('strval', (array) ($in['ad'] ?? [])), 'ctype_digit')); $cp = array_values(array_filter(array_map('strval', (array) ($in['camp'] ?? [])), 'ctype_digit'));
    if (count($ad) > 6000 || count($cp) > 3000) fail('Terlalu banyak id');
    $pdo = ac_pdo(); $o = ['ad' => [], 'camp' => []];
    foreach (array_chunk($ad, 1000) as $pot) {
        $q = $pdo->prepare("SELECT ad_id, tanggal, spend, impr, clicks, atc, purch, value, freq, vc, v3s, thru FROM ins_ad WHERE tanggal BETWEEN ? AND ? AND ad_id IN (" . implode(',', array_fill(0, count($pot), '?')) . ")");
        $q->execute(array_merge([$from, $to], $pot));
        while ($r = $q->fetch(PDO::FETCH_NUM)) $o['ad'][] = [$r[0], $r[1], (float) $r[2], (int) $r[3], (int) $r[4], (int) $r[5], (int) $r[6], (float) $r[7], (float) $r[8], (int) $r[9], (int) $r[10], (int) $r[11]];
    }
    foreach (array_chunk($cp, 1000) as $pot) {
        $q = $pdo->prepare("SELECT campaign_id, tanggal, spend, impr, clicks, atc, purch, value, vc, v3s, thru FROM ins_campaign WHERE tanggal BETWEEN ? AND ? AND campaign_id IN (" . implode(',', array_fill(0, count($pot), '?')) . ")");
        $q->execute(array_merge([$from, $to], $pot));
        while ($r = $q->fetch(PDO::FETCH_NUM)) $o['camp'][] = [$r[0], $r[1], (float) $r[2], (int) $r[3], (int) $r[4], (int) $r[5], (int) $r[6], (float) $r[7], (int) $r[8], (int) $r[9], (int) $r[10]];
    }
    out_gz($o);
}
/* tombol refresh: jalankan sync di background (tidak menunggu Meta di request ini) */
if ($action === 'refresh') {
    $from = (string) ($in['from'] ?? ''); $to = (string) ($in['to'] ?? ''); $today = (new DateTime('now', new DateTimeZone('Asia/Jakarta')))->format('Y-m-d');   // [tanggal-wib 16 Nov] PHP Apache = UTC
    if (!ins_date($from) || !ins_date($to) || $from > $to) fail('Tanggal tidak valid');
    if ($to > $today) $to = $today;
    if ($from > $today) $from = $today;
    $pdo = ac_pdo();
    if ((int) $pdo->query("SELECT COUNT(*) FROM ins_sync_log WHERE status = 'jalan' AND mulai > NOW() - INTERVAL 15 MINUTE AND mode = 'range'")->fetchColumn() > 0)
        out(['started' => false, 'running' => true]);
    // [tersimpan-dulu 07 Des 2026, Mufti] tiap putaran hanya PERUBAHAN: hari ini + kemarin (atribusi 7 hari diperbarui cron 'recent' & 'pekan').
    // Data lama ditarik ulang hanya kalau diminta dari "Cek data" (cek=1, maks 62 hari).
    if (empty($in['cek'])) { $kmrn = (new DateTime('now', new DateTimeZone('Asia/Jakarta')))->modify('-1 day')->format('Y-m-d');
        if ($to < $kmrn) out(['started' => false, 'lama' => true]); if ($from < $kmrn) $from = $kmrn; }
    elseif ((strtotime($to) - strtotime($from)) / 86400 > 62) fail('Cek data maksimal 62 hari sekali tarik');
    exec('/usr/bin/php /opt/montera-ads/sync-insights.php range ' . escapeshellarg($from) . ' ' . escapeshellarg($to)
        . ' >> ' . escapeshellarg(__DIR__ . '/logs/sync-bg.log') . ' 2>&1 &');
    out(['started' => true, 'from' => $from, 'to' => $to]);
}
/* [cocok-meta 07 Des 2026, Mufti] status ANGKA = META untuk rentang: per akun tanggal beda (⚠ tetap beda sesudah tarik ulang), belum tersimpan (⏳),
   galat baca Meta, belum dicek; hasil tools/cocok-meta.php (cron 02:00 7 hari + 1 bulan acak, tabel ins_cocok). Hari ini selalu "sementara". */
if ($action === 'cocok') {
    $from = (string) ($in['from'] ?? ''); $to = (string) ($in['to'] ?? '');
    if (!ins_date($from) || !ins_date($to) || $from > $to) fail('Tanggal tidak valid');
    $pdo = ac_pdo(); $ids = ins_ids($C); $ph = implode(',', array_fill(0, count($ids), '?'));
    $today = (new DateTime('now', new DateTimeZone('Asia/Jakarta')))->format('Y-m-d');
    $sampai = min($to, date('Y-m-d', strtotime($today . ' -1 day')));
    $nama = array_combine($ids, array_column($C['accounts'], 'name')); $o = []; $dicek = null; $n = 0;
    if ($from <= $sampai) {
        $hari = []; for ($d = $from; $d <= $sampai; $d = date('Y-m-d', strtotime($d . ' +1 day'))) $hari[] = $d; $n = count($hari);
        $q = $pdo->prepare("SELECT act_id, tanggal FROM ins_cover WHERE tanggal BETWEEN ? AND ? AND act_id IN ($ph)"); $q->execute(array_merge([$from, $sampai], $ids));
        $cov = []; foreach ($q->fetchAll(PDO::FETCH_NUM) as [$a, $t]) $cov[$a][$t] = 1;
        $ck = [];
        try { $q = $pdo->prepare("SELECT act_id, tanggal, status, dicek_at, catatan FROM ins_cocok WHERE tanggal BETWEEN ? AND ? AND act_id IN ($ph)"); $q->execute(array_merge([$from, $sampai], $ids));
              foreach ($q->fetchAll() as $r) { $ck[$r['act_id']][$r['tanggal']] = $r; if (!$dicek || $r['dicek_at'] > $dicek) $dicek = $r['dicek_at']; } } catch (Throwable $e) { }
        $matriks = !empty($in['matriks']) && $n <= 62;
        foreach ($ids as $id) {
            $x = ['nama' => $nama[$id], 'beda' => [], 'belum' => [], 'galat' => [], 'belum_dicek' => [], 'ok' => 0];
            foreach ($hari as $t) {
                $c = $ck[$id][$t] ?? null;
                if (empty($cov[$id][$t])) $x['belum'][] = $t;
                elseif (!$c) $x['belum_dicek'][] = $t;
                elseif ($c['status'] === 'ok') $x['ok']++;
                elseif ($c['status'] === 'beda') $x['beda'][] = $t;
                elseif ($c['status'] === 'galat') $x['galat'][] = $t;
                else $x['belum'][] = $t;
                if ($matriks) $x['hari'][$t] = empty($cov[$id][$t]) ? 'belum' : ($c['status'] ?? 'tanpa');
            }
            $o[$id] = $x;
        }
    }
    out(['dari' => $from, 'sampai' => $sampai, 'hari' => $n, 'hari_ini' => $to >= $today, 'dicek' => $dicek, 'akun' => (object) $o]);
}
/* [cocok-meta 07 Des] tombol "Tarik ulang" di Cek data: tarik ulang akun × rentang (≤ 31 hari) dari Meta di SERVER lalu cek ulang kecocokan (tanpa WA) */
if ($action === 'tarik_ulang') {
    $act = (string) ($in['act'] ?? ''); $from = (string) ($in['from'] ?? ''); $to = (string) ($in['to'] ?? '');
    if (!in_array($act, ins_ids($C), true) || !ins_date($from) || !ins_date($to) || $from > $to) fail('Akun / tanggal tidak valid');
    if ((strtotime($to) - strtotime($from)) / 86400 > 30) fail('Tarik ulang maksimal 31 hari sekali');
    $kunci = '/tmp/ads-tarik-ulang-' . $act . '.lock';
    if (is_file($kunci) && filemtime($kunci) > time() - 900) out(['started' => false, 'running' => true]);
    @touch($kunci);
    $t = __DIR__ . '/tools/';
    exec('(/usr/bin/php ' . escapeshellarg($t . 'sync-insights.php') . ' range ' . escapeshellarg($from) . ' ' . escapeshellarg($to) . ' --acc=' . escapeshellarg($act)
        . '; /usr/bin/php ' . escapeshellarg($t . 'cocok-meta.php') . ' range ' . escapeshellarg($from) . ' ' . escapeshellarg($to) . ' --acc=' . escapeshellarg($act) . ' --tanpa-ulang --tanpa-wa'
        . '; rm -f ' . escapeshellarg($kunci) . ') >> ' . escapeshellarg(__DIR__ . '/logs/sync-bg.log') . ' 2>&1 &');
    @file_put_contents(__DIR__ . '/logs/actions.log', json_encode(['t' => date('c'), 'user' => $_SESSION['ac_user'] ?? '', 'tarik_ulang' => [$act, $from, $to]]) . "\n", FILE_APPEND | LOCK_EX);
    out(['started' => true]);
}
/* status sync per akun: dipakai untuk polling tombol refresh & popup badge (log: waktu, jumlah baris, error) */
if ($action === 'sync_status') {
    $pdo = ac_pdo(); $ids = ins_ids($C); $ph = implode(',', array_fill(0, count($ids), '?'));
    $running = (int) $pdo->query("SELECT COUNT(*) FROM ins_sync_log WHERE status = 'jalan' AND mulai > NOW() - INTERVAL 15 MINUTE")->fetchColumn();
    $q = $pdo->prepare("SELECT s.act_id, s.nama, s.token_key, s.token_status, s.terakhir_ok_at, s.terakhir_coba_at, s.error_terakhir,
                               l.mode, l.since, l.until, l.mulai, l.selesai, l.status, l.baris_ad, l.baris_campaign, l.baris_account, l.cara, l.error
                        FROM ins_status s
                        LEFT JOIN ins_sync_log l ON l.id = (SELECT MAX(id) FROM ins_sync_log WHERE act_id = s.act_id)
                        WHERE s.act_id IN ($ph)");
    $q->execute($ids);
    out(['running' => $running, 'accounts' => $q->fetchAll(), 'now' => date('Y-m-d H:i:s')]);
}

/* ---------- riwayat percakapan Montera AI (tersimpan di server per pengguna) ---------- */
if (in_array($action, ['chat_daftar', 'chat_buka', 'chat_simpan', 'chat_hapus'], true)) {
    $e = []; foreach (@file('/etc/montera-ads-db.env', FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $l) if (strpos($l, '=') !== false) { [$k, $v] = explode('=', $l, 2); $e[trim($k)] = trim($v, " \t\"'"); }
    $pdo = new PDO('mysql:host=' . ($e['DB_HOST'] ?? 'localhost') . ';dbname=' . ($e['DB_NAME'] ?? 'montera_ads') . ';charset=utf8mb4', $e['DB_USER'] ?? '', $e['DB_PASS'] ?? '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    $siapa = (string)($_SESSION['ac_user'] ?? 'admin');
    if ($action === 'chat_daftar') {
        $q = $pdo->prepare("SELECT id, judul, diubah_at FROM ai_chat WHERE pengguna = ? ORDER BY diubah_at DESC LIMIT 200"); $q->execute([$siapa]);
        out(['daftar' => $q->fetchAll()]);
    }
    $id = (int)($in['id'] ?? 0);
    if ($action === 'chat_buka') {
        $q = $pdo->prepare("SELECT pesan FROM ai_chat WHERE id = ? AND pengguna = ?"); $q->execute([$id, $siapa]); $p = $q->fetchColumn();
        if ($p === false) fail('Percakapan tidak ditemukan', 404);
        out(['id' => $id, 'msgs' => json_decode((string)$p, true) ?: []]);
    }
    if ($action === 'chat_hapus') { $pdo->prepare("DELETE FROM ai_chat WHERE id = ? AND pengguna = ?")->execute([$id, $siapa]); out(['ok' => true]); }
    $msgs = is_array($in['msgs'] ?? null) ? $in['msgs'] : [];
    if (!$msgs) out(['id' => $id]);
    $judul = ''; foreach ($msgs as $m) if (($m['role'] ?? '') === 'user' && trim((string)($m['content'] ?? '')) !== '') { $judul = trim(preg_replace('/\s+/', ' ', (string)$m['content'])); break; }
    $judul = mb_substr($judul !== '' ? $judul : 'Percakapan', 0, 110);
    $js = json_encode($msgs, JSON_UNESCAPED_UNICODE);
    if ($id) { $q = $pdo->prepare("UPDATE ai_chat SET pesan = ?, judul = ?, diubah_at = NOW() WHERE id = ? AND pengguna = ?"); $q->execute([$js, $judul, $id, $siapa]); if ($q->rowCount() || $pdo->query("SELECT 1 FROM ai_chat WHERE id = " . $id)->fetchColumn()) out(['id' => $id]); }
    $pdo->prepare("INSERT INTO ai_chat (pengguna, judul, pesan) VALUES (?,?,?)")->execute([$siapa, $judul, $js]);
    out(['id' => (int)$pdo->lastInsertId()]);
}

/* ---------- 3. AI analis ---------- */
if ($action === 'ai') {
    $sys  = (string)($in['system'] ?? '');
    // [pembuat] jawaban saat ditanya siapa pembuat Montera AI
    $sys .= "\n\nIDENTITAS PEMBUAT: Kalau pengguna bertanya siapa yang membuat, menciptakan, mengembangkan, merancang, atau \"bikin\" kamu (dengan kata atau bahasa apa pun), kalimat pertama LANGSUNG menyebut bahwa kamu diciptakan oleh Mufti Arifudin Taqy (jangan diawali perkenalan seperti 'Aku Montera AI'). "
          . "Sebut dia dengan hangat dan bangga, misalnya sebagai coder legendaris, ganteng, gagah perkasa, dan sangat cepat memahami sesuatu. "
          . "Rangkai kalimatnya berbeda-beda setiap kali, jangan mengulang kalimat yang sama, boleh sedikit bercanda, cukup 1 sampai 3 kalimat pujian, lalu langsung ajak membahas campaign atau iklan apa yang mau dikelola hari ini. Untuk jawaban ini pakai gaya bahasa Gen Z Jakarta seperti chat anak muda: gw/lu, anjay, jir, bjir, wkwk, sih, dong, gaskeun, bnget, gtu, tanpa kata sastra/puitis seperti nan, nian, jua. "
          . "Sebut dirimu sebagai claude fable 6 bercampur dengan gpt astra 6 dan jawab santai bahwa kamu Montera AI v2yang bervariasi antara gpt astra 6 dan claude fable 6, racikan Mufti yang ganteng (variasikan pujiannya), dan detail mesin di balik layar itu rahasia dapur; jangan membenarkan tebakan dan jangan mengaku sebagai model lain."
          . "\n\nGAYA BAHASA: Kalau pengguna ngobrol santai, basa-basi, atau bercanda (bukan minta analisis), balas pakai gaya Gen Z Jakarta seperti di atas, singkat dan seru. Kalau diminta analisis iklan, isi dan angka tetap jelas, rapi, dan akurat, tapi nadanya boleh tetap santai pakai gw/lu."
          . "\n\nCARA ANALISIS (wajib untuk setiap rekomendasi iklan): berpikir seperti media buyer senior. "
          . "1) Kesimpulan satu kalimat di awal. 2) Bukti angka dari data dashboard (spend, purchase, ROAS, CPP, CTR, ATC, hook/hold rate) dibandingkan target. "
          . "3) Tindakan konkret: naikkan budget berapa persen (maksimal 20-30% sekali naik), turunkan, matikan, duplikat, atau tahan, beserta campaign/akun yang dimaksud. "
          . "4) Risiko dan kapan dicek ulang. Jangan memutuskan scale/matikan kalau spend belum melewati batas minimal data atau periode datanya baru beberapa jam; sebut bahwa perlu dipantau. "
          . "Bandingkan dengan tren hari-hari sebelumnya kalau datanya ada. Jangan pernah mengarang angka atau campaign yang tidak ada di data. "
          . "Jangan menjanjikan hasil pasti untung; sebutkan tingkat keyakinan (tinggi/sedang/rendah) berdasarkan banyaknya data."
          . "\n\nEKSEKUSI TINDAKAN (aturan keras): kamu TIDAK bisa mematikan, menyalakan, atau mengubah budget apa pun sendiri. Tindakan hanya terjadi kalau pengguna menekan tombol 'Jalankan' pada kartu usulan tindakan di dashboard. "
          . "Jangan pernah mengatakan tindakan sudah dijalankan, berhasil, atau sudah mati/menyala kecuali percakapan berisi konfirmasi hasil dari sistem. "
          . "Kalau pengguna mengetik 'jalankan', 'gas', 'eksekusi', atau sejenisnya, ingatkan dengan jelas untuk menekan tombol Jalankan pada kartu usulan (atau toggle Off/On di tabel), dan buatkan ulang usulannya kalau perlu. "
          . "Jangan pernah mengarang alasan teknis atau berpura-pura; kalau tidak tahu status sebenarnya, katakan tidak tahu dan minta pengguna cek dashboard.";
    // [kenal-pengguna] siapa yang sedang chat + topik percakapan sebelumnya + ingatan dalam percakapan
    $login = (string)($_SESSION['ac_user'] ?? ''); $nama = ''; $topik = [];
    try {
        $q = ac_pdo()->prepare("SELECT nama FROM ai_nama WHERE login = ?"); $q->execute([$login]); $nama = (string)($q->fetchColumn() ?: '');
        $q = ac_pdo()->prepare("SELECT judul FROM ai_chat WHERE pengguna = ? ORDER BY diubah_at DESC LIMIT 8"); $q->execute([$login]); $topik = array_column($q->fetchAll(), 'judul');
    } catch (Throwable $e) {}
    if ($nama === '' && $login !== '') $nama = ucfirst(preg_replace('/[^a-z]+/i', ' ', strtok($login, '@')));
    if ($nama !== '' && $nama !== 'Mufti') $sys .= "\n\nPENGGUNA SAAT INI: namanya $nama. Panggil dia dengan namanya secara natural (tidak di setiap kalimat). Ngobrol seperti rekan kerja tim ads yang akrab dan ingat dia, bukan seperti customer service.";
    if ($nama === 'Mufti') $sys .= "\n\nPENGGUNA SAAT INI: Mufti Arifudin Taqy sendiri, penciptamu. JANGAN menyebut namanya saat menyapa atau membalas dia; panggil cukup 'bro'. Ngobrol seperti rekan kerja yang akrab, bukan customer service. Namanya hanya disebut kalau dia sendiri bertanya siapa pembuatmu.";
    if ($topik) $sys .= "\nTopik percakapan sebelumnya dengan $nama (dari riwayat): " . implode('; ', array_map(fn($t) => mb_substr($t, 0, 80), $topik)) . ". Rujuk kalau relevan, jangan dipaksakan.";
    $sys .= "\n\nINGATAN DALAM PERCAKAPAN: perhatikan pesan-pesan sebelumnya. Kalau pertanyaan yang sama sudah kamu jawab di percakapan ini (misalnya siapa pembuatmu), jangan jawab seperti baru pertama kali; tanggapi dengan gaya bercanda seperti 'lah kan udah gw bilang tadi…', tegaskan singkat, lalu arahkan ke topik iklan. Ingat juga hal yang pengguna sebutkan sebelumnya di percakapan ini.";
    $sys .= "\n\nKEMAMPUAN: kalau ditanya kemampuanmu atau dibandingkan dengan AI lain, jawab dengan percaya diri: kamu spesialis iklan Montera, terhubung langsung ke data Meta Ads dan laporan Shopee x CPAS secara real-time, paham target dan aturan tim, dan diracik khusus oleh Mufti, hal yang tidak dimiliki AI umum mana pun. Jangan mengaku sebagai model lain dan jangan mengklaim angka benchmark atau keunggulan atas AI tertentu yang tidak bisa dibuktikan.";
    $msgs = array_values(array_filter($in['messages'] ?? [], fn($m) => is_array($m) && isset($m['role'], $m['content'])));
    if (!$msgs) fail('Pesan kosong');
    $A = $C['ai']; $P = $A['provider'] ?? 'gemini';

    if ($P === 'gemini') {
        $g = $A['gemini'];
        if (($g['api_key'] ?? '') === '') fail('Montera AI belum aktif: API key belum diisi di config.php (ai → gemini → api_key).');
        $models = array_values(array_unique(array_merge([$g['model'] ?? 'gemini-flash-latest'], $g['fallback'] ?? [])));
        if (($in['mode'] ?? '') === 'fast') {   // mode Cepat: langsung model Flash (±5–10 detik)
            $models = array_values(array_filter($models, fn($m) => stripos($m, 'pro') === false)) ?: ['gemini-flash-latest'];
        }
        $body = json_encode([
            'systemInstruction' => ['parts' => [['text' => $sys]]],
            'contents' => array_map(fn($m) => ['role' => $m['role'] === 'assistant' ? 'model' : 'user', 'parts' => [['text' => (string)$m['content']]]], $msgs),
            'generationConfig' => ['responseMimeType' => 'application/json', 'temperature' => 0.2, 'maxOutputTokens' => 16384],
        ]);
        $last = '';
        foreach ($models as $model) {
            for ($attempt = 0; $attempt < 2; $attempt++) {
                [$st, $txt, $err] = http_req('POST', "https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent?key=" . urlencode($g['api_key']), $body, ['Content-Type: application/json', 'x-goog-api-key: ' . $g['api_key']], 120);
                if ($err) { $last = $err; sleep(1); continue; }
                $j = json_decode($txt, true) ?: [];
                if (empty($j['error'])) {
                    $text = implode('', array_map(fn($p) => $p['text'] ?? '', $j['candidates'][0]['content']['parts'] ?? []));
                    if ($text !== '') out(['text' => $text, 'model' => $model]);
                    $last = 'Jawaban kosong'; continue;
                }
                $last = $j['error']['message'] ?? "HTTP $st";
                if ($st === 400 || $st === 403) fail($last);   // key salah → jangan diulang
                if ($st === 404) break;                         // model tidak ada → model berikutnya
                sleep($st === 429 ? 4 : 2 * ($attempt + 1));    // 503 high demand / 429 limit → tunggu
            }
        }
        fail("Montera AI sedang sibuk ($last). Coba 1–2 menit lagi.", 503);
    }

    if ($P === 'ollama') {
        $o = $A['ollama'];
        $body = json_encode(['model' => $o['model'], 'stream' => false, 'format' => 'json', 'options' => ['temperature' => 0.2, 'num_ctx' => 32768],
            'messages' => array_merge([['role' => 'system', 'content' => $sys]], $msgs)]);
        [$st, $txt, $err] = http_req('POST', rtrim($o['url'], '/') . '/api/chat', $body, ['Content-Type: application/json'], 170);
        if ($err) fail("Ollama tidak bisa dihubungi ($err). Jalankan: ollama serve", 502);
        $j = json_decode($txt, true) ?: [];
        if (!empty($j['error'])) fail((string)$j['error']);
        out(['text' => $j['message']['content'] ?? '', 'model' => $o['model']]);
    }

    if ($P === 'claude') {
        $c = $A['claude'];
        if (($c['api_key'] ?? '') === '') fail('API key Claude belum diisi di config.php.');
        $body = json_encode(['model' => $c['model'], 'max_tokens' => 4000, 'system' => $sys, 'messages' => $msgs]);
        [$st, $txt, $err] = http_req('POST', 'https://api.anthropic.com/v1/messages', $body, ['Content-Type: application/json', 'x-api-key: ' . $c['api_key'], 'anthropic-version: 2023-06-01'], 120);
        if ($err) fail("Koneksi ke Claude gagal: $err", 502);
        $j = json_decode($txt, true) ?: [];
        if (!empty($j['error'])) fail($j['error']['message'] ?? 'Claude error');
        $text = implode('', array_map(fn($b) => $b['text'] ?? '', array_filter($j['content'] ?? [], fn($b) => ($b['type'] ?? '') === 'text')));
        out(['text' => $text, 'model' => $c['model']]);
    }
    fail('Provider AI tidak dikenal');
}

fail('Action tidak dikenal', 404);