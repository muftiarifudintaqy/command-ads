<?php
/* [kreator 18 Nov, Mufti/Adila] Klasifikasi konten iklan per kreator (SOP Content Performance Classification).
   - Data: montera_ads.ins_ad (level iklan, per hari, ditarik tools/sync-insights.php; TIDAK ada tarikan baru).
     spend = Amount Spent Meta (tanpa pajak); omset/purchase = katalog CPAS (catalog_segment_*), atribusi config (7d_click,1d_view).
   - Kreator per iklan, urutan: manual per iklan > manual per konten > manual per campaign > kode di nama iklan > "Belum ada kode".
   - Konten = nama konten asli (sama dengan sheet Naming di app.js namingOf): varian B2/B3, Copy/Salin, Shopee/VATC, SQ, (1), ID angka
     digabung; "selvia 01" ≠ "selvia 02". Tampilan bisa per konten (bawaan) atau per iklan (ad ID, = baris Ads Manager).
     Kode = huruf yang menempel di belakang nomor konten di AKHIR nama iklan: "<seri> <nomor><KODE>[ B2][ - Copy]",
     mis. "Stitch 04R", "FS 09L", "LF 002D". Huruf di tempat lain tidak dibaca (pola ketat).
   - Kategori (spent & Purchase ROAS periode & sumber yang sama):
       spent < 1 jt : ROAS < 3 TESTING · 3 - <8 OPPORTUNITY · >= 8 HIGH POTENTIAL
       spent >= 1 jt: ROAS < 2 NOT PERFORMING · 2 - <3 PERFORMING · >= 3: spent <= 5 jt WINNING, > 5 jt TOP WINNING */
if (basename((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === basename(__FILE__)) { http_response_code(404); exit; }

const KR_KATEGORI = ['TESTING', 'OPPORTUNITY', 'HIGH POTENTIAL', 'NOT PERFORMING', 'PERFORMING', 'WINNING', 'TOP WINNING'];
const KR_BELUM = 'Belum ada kode';
/** [26 Nov 2026] arti + rumus + TINDAKAN tiap label SOP (legenda & tooltip ads.prepareofficial.com dan creator Video Iklan — satu sumber) */
const KR_KATEGORI_INFO = [
    'TESTING'        => ['Masih uji, data belum cukup', 'Spent < Rp1 jt dan ROAS < 3', 'Lanjutkan tes / tambah budget kecil, evaluasi lagi setelah spent ≥ Rp1 jt'],
    'OPPORTUNITY'    => ['Menjanjikan', 'Spent < Rp1 jt dan ROAS 3 sampai < 8', 'Naikkan budget bertahap'],
    'HIGH POTENTIAL' => ['Sangat bagus', 'Spent < Rp1 jt dan ROAS ≥ 8', 'Scale segera, buat variasi konten'],
    'NOT PERFORMING' => ['Rugi', 'Spent ≥ Rp1 jt dan ROAS < 2', 'Matikan iklan / ganti hook atau konten'],
    'PERFORMING'     => ['Impas sampai untung tipis', 'Spent ≥ Rp1 jt dan ROAS 2 sampai < 3', 'Optimasi: hook, audiens'],
    'WINNING'        => ['Pemenang', 'Spent Rp1–5 jt dan ROAS ≥ 3', 'Scale + jadikan acuan konten'],
    'TOP WINNING'    => ['Terbaik', 'Spent > Rp5 jt dan ROAS ≥ 3', 'Pertahankan, duplikasi ke akun lain'],
];
function kr_kategori_tip(string $k): string { $i = KR_KATEGORI_INFO[$k] ?? null; return $i ? "$k — {$i[0]}. Rumus: {$i[1]}. Tindakan: {$i[2]}." : $k; }

const KR_POLA = '/^([A-Za-z#@][A-Za-z0-9_.#@]*(?: [A-Za-z#@][A-Za-z0-9_.#@]*)*) (\d{1,3})([A-Za-z]{1,2})(?: B\d+)?(?:-\d+)?(?: - (?:Copy|Salin)(?: \d+)?)*\s*$/';

/** DB: produksi (lib.php ma_db). Uji CLI / server uji lokal (php -S): KREATOR_UJI=1 → montera_ads_uji lewat socket root. */
function kr_uji(): bool { return in_array(PHP_SAPI, ['cli', 'cli-server'], true) && getenv('KREATOR_UJI') === '1'; }
function kr_db(): PDO {
    static $p = null; if ($p) return $p;
    if (kr_uji()) {
        $p = new PDO('mysql:unix_socket=/var/run/mysqld/mysqld.sock;dbname=montera_ads_uji;charset=utf8mb4', 'root', '',
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
        $p->exec("SET time_zone = '+07:00'");
        return $p;
    }
    if (!function_exists('ma_db')) require_once '/opt/montera-ads/lib.php';
    return $p = ma_db();
}

/** Kode kreator dari nama iklan (huruf besar), NULL kalau polanya tidak ada. */
/** [21 Nov, Mufti] akhiran = kode PRODUK (SKU satuan master ERP, mis. "AURA 03BC" = Body Cream, "junita 01TP" = Tone Up), bukan kode kreator */
const KR_KODE_PRODUK = ['AO', 'BC', 'BM', 'CB', 'CM', 'DM', 'EC', 'FL', 'FS', 'GK', 'GS', 'HR', 'HT', 'IS', 'LF', 'LS', 'MS', 'NS', 'TP', 'UA'];
function kr_kode(string $nama): ?string {
    if (!preg_match(KR_POLA, trim($nama), $m)) return null;
    $k = strtoupper($m[3]);
    return in_array($k, KR_KODE_PRODUK, true) ? null : $k;
}

/** ROAS; spend 0 tapi ada omset (purchase dari atribusi belanja sebelum periode) = tak hingga (≥ 8) */
function kr_roas(float $spend, float $omset): float { return $spend > 0 ? $omset / $spend : ($omset > 0 ? INF : 0.0); }

function kr_kategori(float $spend, float $roas): string {
    if ($spend < 1000000) return $roas >= 8 ? 'HIGH POTENTIAL' : ($roas >= 3 ? 'OPPORTUNITY' : 'TESTING');
    if ($roas < 2) return 'NOT PERFORMING';
    if ($roas < 3) return 'PERFORMING';
    return $spend > 5000000 ? 'TOP WINNING' : 'WINNING';
}

/** = app.js namingOf(n, true): nama konten dari nama iklan */
function kr_naming(string $n): string {
    $segs = array_values(array_filter(array_map('trim', preg_split('/\s+-\s+/', $n)), 'strlen'));
    $JUNK = '/^(copy(\s*\d+)?|salin(\s*\d+)?|salinan(\s*\d+)?|\d{5,}|b\d{1,2}|sq|square|\[square\]|\(\d+\)|done\b.*|ori\s*copy.*)$/i';
    $TAIL = '/^(tofu|mofu|bofu|shopee|vatc|cpas|catalog(ue)?|ig|fb|reels?|story|stories|feed|sq|square|new|baru|rev(isi)?|test|tes)$/i';
    while (count($segs) > 1 && (preg_match($JUNK, end($segs)) || preg_match($TAIL, end($segs)) || preg_match('/^[a-z]{1,4}$/', end($segs)))) array_pop($segs);
    $x = implode(' - ', $segs);
    for ($k = 0; $k < 3; $k++) $x = trim(preg_replace('/\s+/', ' ', preg_replace(
        ['/^sq[_\s-]+/i', '/\[\s*square\s*\]/i', '/\(\s*\d+\s*\)/', '/\b(shopee|vatc|catalog(ue)?|cpas)\b/i', '/[\s_-]+copy(\s*\d+)?$/i', '/[\s_-]+salin(an)?(\s*\d+)?$/i', '/[\s_-]+b\d{1,2}$/i', '/[\s_-]+ori$/i'],
        '', $x)));
    return $x !== '' ? $x : '(tanpa naming)';
}

/** = app.js namingOfEnt untuk iklan: nama iklan cuma nomor/kode ("12 - Copy") → segmen terakhir nama campaign kalau berakhiran kode itu */
function kr_konten(string $ad, string $cmp): string {
    $x = kr_naming($ad);
    if (preg_match('/^\d+[A-Z]?$/i', $x)) {
        $segs = array_values(array_filter(array_map('trim', preg_split('/\s+-\s+/', kr_naming($cmp))), 'strlen'));
        $y = (string) end($segs);
        if ($y !== '' && !preg_match('/^\d+[A-Z]?$/i', $y) && strpos($y, ',') === false && preg_match('/(^|[^0-9A-Za-z])' . preg_quote($x, '/') . '$/i', $y)) return $y;
    }
    return $x;
}
function kr_konten_kunci(string $konten): string { return strtolower(preg_replace('/[\s_.]+/', '', $konten)); }

/* [kode-nama 23 Nov, Mufti] SATU SUMBER dengan creator.skinlyfe.id (Video Iklan): kreator tim konten dikenali dari NAMA di nama iklan / ad set /
   campaign — tabel creator_db.iklan_kode (kode → anggota, diubah admin di creator.skinlyfe.id/?p=iklan). Aturan sama persis dengan creator:
   kode = kata utuh (huruf besar/kecil sama) DIIKUTI nomor konten ("aura 02TP", "Junita Stitch 01"); disebut tanpa nomor ("aura si Fuji") = tidak dibaca.
   Tiap anggota itu punya baris di tabel kreator dengan kode "#<kode anggota>" (mis. #JN) supaya bisa dipilih di "Set kreator" (manual, kreator_manual).
   Kode huruf lama (D/R/L/K, akhiran nomor konten) tetap jalan. Iklan yang cocok > 1 kreator (nama + kode huruf beda orang, atau 2 nama) = "ambigu"
   → masuk "Belum ada kode" (tidak ditebak), bisa diatur manual. */
const KR_CREATOR_DB = 'creator_db';
const KR_CREATOR_DB_UJI = 'creator_uji';
function kr_cocok_nama(string $teks, string $kode): bool {
    return (bool)preg_match('/(^|[^a-z0-9])' . preg_quote($kode, '/') . '([^a-z][^0-9]{0,25})?\d/iu', $teks);
}
/** [['kode','nama','member_id','member_kode']] kode nama aktif dari creator; gagal baca (izin DB) → [] + kr_kode_nama_galat() */
function kr_kode_nama(PDO $db): array {
    static $c = null; if ($c !== null) return $c;
    $cdb = kr_uji() ? KR_CREATOR_DB_UJI : KR_CREATOR_DB;
    try {
        $c = $db->query("SELECT k.kode, m.name nama, m.id member_id, m.code member_kode FROM `$cdb`.iklan_kode k JOIN `$cdb`.members m ON m.id = k.member_id
                         WHERE k.aktif = 1 ORDER BY CHAR_LENGTH(k.kode) DESC, k.kode")->fetchAll(PDO::FETCH_ASSOC);
    } catch (Throwable $e) { $c = []; kr_kode_nama_galat('Kode nama kreator dari creator.skinlyfe.id tidak terbaca: ' . $e->getMessage()); }
    return $c;
}
function kr_kode_nama_galat(?string $set = null): ?string { static $g = null; if ($set !== null) $g = $set; return $g; }
/** kode baris kreator untuk anggota creator: "#" + kode anggota (maks 3 huruf), cadangan "#<id>" */
function kr_kode_anggota(array $k): string {
    $x = strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', (string)$k['member_kode']), 0, 3));
    return '#' . ($x !== '' ? $x : (string)$k['member_id']);
}

/** [kode => ['id','kode','nama','aktif']]; anggota creator yang punya kode nama tapi belum ada di tabel kreator → ditambahkan (INSERT saja, dicatat) */
function kr_daftar(PDO $db): array {
    static $sinkron = false;
    if (!$sinkron) {
        $sinkron = true;
        $ada = $db->query("SELECT kode FROM kreator")->fetchAll(PDO::FETCH_COLUMN);
        $ada = array_flip(array_map('strtoupper', $ada));
        $baru = [];
        foreach (kr_kode_nama($db) as $k) { $kk = kr_kode_anggota($k); if (!isset($ada[$kk]) && !isset($baru[$kk])) $baru[$kk] = $k['nama']; }
        foreach ($baru as $kk => $nm) {
            $db->prepare("INSERT IGNORE INTO kreator (kode, nama, aktif, diubah_oleh, diubah_at) VALUES (?,?,1,'creator.skinlyfe.id (kode nama)',NOW())")->execute([$kk, mb_substr($nm, 0, 60)]);
            $db->prepare("INSERT INTO kreator_log (jenis, lama, baru, oleh, waktu) VALUES ('kode','(baru)',?, 'creator.skinlyfe.id', NOW())")->execute(["$kk = $nm (kode nama dari creator.skinlyfe.id)"]);
        }
    }
    $o = [];
    foreach ($db->query("SELECT id, kode, nama, aktif FROM kreator ORDER BY nama") as $r) $o[strtoupper($r['kode'])] = $r;
    return $o;
}

/** set manual 1 iklan/konten/campaign (dipakai kreator.php & creator.skinlyfe.id); FALSE = kunci tidak valid. Panggil di dalam transaksi. */
function kr_set_manual(PDO $db, string $lv, string $kunci, string $label, ?int $kid, ?string $baru, string $user): bool {
    if (!in_array($lv, ['ad', 'konten', 'campaign'], true)) return FALSE;
    $kunci = trim($kunci); $label = mb_substr(trim($label), 0, 500); $kini = date('Y-m-d H:i:s');
    if ($lv === 'konten') $kunci = kr_konten_kunci($kunci);
    if ($kunci === '' || $kunci === kr_konten_kunci('(tanpa naming)') || ($lv !== 'konten' && !preg_match('/^\d{5,32}$/', $kunci))) return FALSE;
    $md5 = md5($kunci);
    $q = $db->prepare("SELECT k.nama FROM kreator_manual m LEFT JOIN kreator k ON k.id = m.kreator_id WHERE m.level = ? AND m.kunci_md5 = ? FOR UPDATE"); $q->execute([$lv, $md5]);
    $lama = $q->fetchColumn();
    $db->prepare("INSERT INTO kreator_manual (level, kunci, kunci_md5, label, kreator_id, oleh, waktu) VALUES (?,?,?,?,?,?,?)
                  ON DUPLICATE KEY UPDATE label = VALUES(label), kreator_id = VALUES(kreator_id), oleh = VALUES(oleh), waktu = VALUES(waktu)")
       ->execute([$lv, $kunci, $md5, $label, $kid, $user, $kini]);
    $db->prepare("INSERT INTO kreator_log (jenis, level, kunci, label, lama, baru, oleh, waktu) VALUES ('manual',?,?,?,?,?,?,?)")
       ->execute([$lv, $kunci, $label, $lama ?: '(otomatis)', $baru ?: '(otomatis)', $user, $kini]);
    return TRUE;
}

/** manual: ['ad' => [kunci => row], 'nama' => [...], 'campaign' => [...]] (kreator_id NULL = dikembalikan ke otomatis, diabaikan) */
function kr_manual(PDO $db): array {
    $o = ['ad' => [], 'konten' => [], 'campaign' => []];
    foreach ($db->query("SELECT m.level, m.kunci, m.kreator_id, m.oleh, m.waktu, k.nama, k.kode FROM kreator_manual m JOIN kreator k ON k.id = m.kreator_id WHERE m.kreator_id IS NOT NULL") as $r)
        $o[$r['level']][$r['kunci']] = $r;
    return $o;
}

/** Kreator 1 iklan: ['nama','kode','sumber' (manual-iklan|manual-konten|manual-campaign|kode|tidak-dikenal|belum),'oleh','waktu'] */
function kr_tentukan(array $ad, array $daftar, array $manual): array {
    $kk = kr_konten_kunci(kr_konten((string)$ad['ad_name'], (string)($ad['campaign_name'] ?? '')));
    foreach ([['ad', (string)$ad['ad_id'], 'manual-iklan'], ['konten', $kk, 'manual-konten'], ['campaign', (string)$ad['campaign_id'], 'manual-campaign']] as [$lv, $k, $src])
        if (isset($manual[$lv][$k])) { $m = $manual[$lv][$k]; return ['nama' => $m['nama'], 'kode' => $m['kode'], 'sumber' => $src, 'oleh' => $m['oleh'], 'waktu' => $m['waktu']]; }
    $kode = kr_kode((string)$ad['ad_name']);
    $hurufOk = $kode !== null && isset($daftar[$kode]) && (int)$daftar[$kode]['aktif'] === 1;
    // [kode-nama 23 Nov] nama kreator (kode dari creator.skinlyfe.id) di nama iklan / ad set / campaign
    $orang = [];
    foreach (kr_kode_nama(kr_db()) as $k)
        foreach ([(string)$ad['ad_name'], (string)($ad['adset_name'] ?? ''), (string)($ad['campaign_name'] ?? '')] as $t)
            if (kr_cocok_nama($t, (string)$k['kode'])) { $orang[$k['nama']] = ['kode' => kr_kode_anggota($k), 'tanda' => $k['nama'] . ' (nama "' . $k['kode'] . '")']; break; }
    if ($hurufOk && !isset($orang[$daftar[$kode]['nama']])) $orang[$daftar[$kode]['nama']] = ['kode' => $kode, 'tanda' => $daftar[$kode]['nama'] . ' (kode ' . $kode . ')', 'huruf' => true];
    if (count($orang) > 1)
        return ['nama' => KR_BELUM, 'kode' => null, 'sumber' => 'ambigu', 'oleh' => null, 'waktu' => null, 'alasan' => 'cocok lebih dari 1 kreator: ' . implode(' + ', array_column($orang, 'tanda'))];
    if ($orang && empty(reset($orang)['huruf'])) { $n = array_key_first($orang); return ['nama' => $n, 'kode' => $orang[$n]['kode'], 'sumber' => 'kode-nama', 'oleh' => null, 'waktu' => null]; }
    if ($hurufOk) return ['nama' => $daftar[$kode]['nama'], 'kode' => $kode, 'sumber' => 'kode', 'oleh' => null, 'waktu' => null];
    if ($kode !== null) return ['nama' => 'Kode tidak dikenal: ' . $kode, 'kode' => $kode, 'sumber' => 'tidak-dikenal', 'oleh' => null, 'waktu' => null];
    return ['nama' => KR_BELUM, 'kode' => null, 'sumber' => 'belum', 'oleh' => null, 'waktu' => null];
}

/** Iklan dengan spend > 0 di periode, sudah dijumlah per ad_id + kreator + kategori + produk. $merek: '' | prepare | skinlyfe */
function kr_iklan(PDO $db, string $dari, string $sampai, string $merek = ''): array {
    require_once __DIR__ . '/produk_lib.php';
    $daftar = kr_daftar($db); $manual = kr_manual($db);
    $sql = "SELECT x.ad_id, MAX(x.ad_name) ad_name, MAX(x.campaign_id) campaign_id, MAX(x.campaign_name) campaign_name, MAX(x.adset_name) adset_name, MAX(x.adset_id) adset_id,
                   MAX(k.merek) merek, MAX(k.nama) akun, MAX(x.act_id) act_id, SUM(x.spend) spend, SUM(x.value) omset, SUM(x.purch) purch, SUM(x.atc) atc
            FROM ins_ad x JOIN akun k ON k.act_id = CONCAT('act_', x.act_id)
            WHERE x.tanggal BETWEEN ? AND ?" . ($merek !== '' ? " AND k.merek = ?" : '') . "
            GROUP BY x.ad_id HAVING SUM(x.spend) > 0 OR SUM(x.value) > 0 OR SUM(x.purch) > 0";   // [validasi] iklan tanpa belanja di periode tapi dapat purchase (atribusi) ikut, total = Ads Manager
    $q = $db->prepare($sql); $q->execute($merek !== '' ? [$dari, $sampai, $merek] : [$dari, $sampai]);
    $mulai = kr_mulai($db); $status = kr_status($db); $kat = pl_set_katalog($db);
    $o = [];
    foreach ($q->fetchAll() as $r) {
        $sp = (float)$r['spend']; $om = (float)$r['omset']; $pu = (int)$r['purch'];
        $r['spend'] = $sp; $r['omset'] = $om; $r['purch'] = $pu; $r['atc'] = (int)$r['atc'];
        $r['mulai'] = $mulai[$r['ad_id']] ?? null; $r['status'] = $status[$r['ad_id']] ?? null;
        $r['roas'] = kr_roas($sp, $om);
        $r['cpa'] = $pu > 0 ? $sp / $pu : null;
        $r['kategori'] = kr_kategori($sp, $r['roas']);
        $r['kreator'] = kr_tentukan($r, $daftar, $manual);
        $r['konten'] = kr_konten((string)$r['ad_name'], (string)$r['campaign_name']);
        $r['konten_kunci'] = kr_konten_kunci($r['konten']);
        $r['produk'] = pl_produk((string)$r['campaign_name'], (string)$r['adset_name'], (string)$r['ad_name'], null, isset($kat[(string)$r['adset_id']]));   // [naming-produk 19 Nov] produk per iklan
        $o[] = $r;
    }
    // [katalog-produk 19 Nov] iklan "Katalog (multi produk)" yang punya breakdown produk dari Meta → dipecah per produk (total sama, sisa tetap Katalog)
    $pp = pl_potongan($db, $dari, $sampai);
    if ($pp) {
        $o2 = [];
        foreach ($o as $r) {
            if ($r['produk'] !== PL_KATALOG || empty($pp[(string)$r['ad_id']])) { $o2[] = $r; continue; }
            foreach (pl_pecah(['spend' => $r['spend'], 'purch' => $r['purch'], 'omset' => $r['omset'], 'atc' => $r['atc']], $pp[(string)$r['ad_id']], ['atc']) as $prod => $x) {
                $y = $r; $y['produk'] = $prod; $y['spend'] = $x['spend']; $y['omset'] = $x['omset']; $y['purch'] = $x['purch']; $y['atc'] = $x['atc'];   // desimal: total tetap persis, dibulatkan saat tampil
                $y['roas'] = kr_roas($y['spend'], $y['omset']); $y['cpa'] = $y['purch'] > 0 ? $y['spend'] / $y['purch'] : null; $y['kategori'] = kr_kategori($y['spend'], $y['roas']);
                $y['pecahan'] = TRUE; $o2[] = $y;
            }
        }
        $o = $o2;
    }
    // [bundle 28 Nov, Mufti] iklan bundle (naming "MS & TU") → dibagi rata per produk, ditandai 'bundle' (total tetap sama)
    $o2 = [];
    foreach ($o as $r) {
        $isi = pl_bundle_isi((string)$r['produk']); if (!$isi) { $o2[] = $r; continue; }
        $n = count($isi);
        foreach ($isi as $prod) {
            $y = $r; $y['produk'] = $prod; $y['bundle'] = $r['produk']; $y['pecahan'] = TRUE;
            foreach (['spend', 'omset', 'purch', 'atc'] as $k) $y[$k] = $r[$k] / $n;
            $y['roas'] = kr_roas($y['spend'], $y['omset']); $y['cpa'] = $y['purch'] > 0 ? $y['spend'] / $y['purch'] : null; $y['kategori'] = kr_kategori($y['spend'], $y['roas']);
            $o2[] = $y;
        }
    }
    $o = $o2;
    usort($o, function ($a, $b) { return $b['spend'] <=> $a['spend']; });
    return $o;
}

/** Iklan digabung per konten (+ brand + kreator: konten yang kreatornya beda per iklan tetap dipisah, tidak ditebak). Kategori dari total konten. */
function kr_per_konten(array $iklan): array {
    $g = [];
    foreach ($iklan as $a) {
        $k = $a['merek'] . '|' . $a['konten_kunci'] . '|' . $a['produk'] . '|' . $a['kreator']['nama'];   // [naming-produk 19 Nov] produk beda = baris beda
        if (!isset($g[$k])) $g[$k] = ['ad_id' => $a['ad_id'], 'ad_name' => $a['konten'], 'konten' => $a['konten'], 'konten_kunci' => $a['konten_kunci'], 'produk' => $a['produk'], 'campaign_id' => $a['campaign_id'],
            'campaign_name' => $a['campaign_name'], 'merek' => $a['merek'], 'akun' => $a['akun'], 'act_id' => $a['act_id'], 'kreator' => $a['kreator'], 'spend' => 0.0, 'omset' => 0.0, 'purch' => 0, 'atc' => 0,
            'mulai' => null, 'status' => null, 'iklan' => [], 'akun_set' => []];
        $x = &$g[$k];
        $x['spend'] += $a['spend']; $x['omset'] += $a['omset']; $x['purch'] += $a['purch']; $x['atc'] += $a['atc'];
        if ($a['mulai'] && (!$x['mulai'] || $a['mulai'] < $x['mulai'])) $x['mulai'] = $a['mulai'];
        if ($a['status'] === 'ACTIVE' || !$x['status']) $x['status'] = $a['status'] ?: $x['status'];
        $x['iklan'][] = ['ad_id' => $a['ad_id'], 'ad_name' => $a['ad_name'], 'campaign_name' => $a['campaign_name'], 'akun' => $a['akun'], 'act_id' => $a['act_id'], 'spend' => $a['spend'], 'status' => $a['status']];
        $x['akun_set'][$a['akun']] = TRUE;
        unset($x);
    }
    foreach ($g as &$x) {
        $x['roas'] = kr_roas($x['spend'], $x['omset']);
        $x['cpa'] = $x['purch'] > 0 ? $x['spend'] / $x['purch'] : null;
        $x['kategori'] = kr_kategori($x['spend'], $x['roas']);
        $x['akun'] = count($x['akun_set']) > 1 ? count($x['akun_set']) . ' akun' : $x['akun'];
    }
    unset($x);
    $o = array_values($g);
    usort($o, function ($a, $b) { return $b['spend'] <=> $a['spend']; });
    return $o;
}

/** Peringatan: iklan AKTIF BARU tanpa kode kreator (belanja kemarin/hari ini, pertama belanja <= 7 hari lalu, tanpa kode & tanpa set manual). */
function kr_tanpa_kode(PDO $db): array {
    $daftar = kr_daftar($db); $manual = kr_manual($db);
    $q = $db->query("SELECT x.ad_id, MAX(x.ad_name) ad_name, MAX(x.campaign_id) campaign_id, MAX(x.campaign_name) campaign_name, MAX(k.merek) merek, MAX(k.nama) akun,
                            MIN(x.tanggal) pertama, SUM(CASE WHEN x.tanggal >= CURDATE() - INTERVAL 1 DAY THEN x.spend ELSE 0 END) spend_baru
                     FROM ins_ad x JOIN akun k ON k.act_id = CONCAT('act_', x.act_id)
                     WHERE x.spend > 0 AND x.tanggal >= CURDATE() - INTERVAL 30 DAY
                     GROUP BY x.ad_id HAVING spend_baru > 0 AND pertama >= CURDATE() - INTERVAL 7 DAY ORDER BY pertama DESC, spend_baru DESC");
    $o = [];
    foreach ($q->fetchAll() as $r) if (in_array(kr_tentukan($r, $daftar, $manual)['sumber'], ['belum', 'ambigu'], true)) $o[] = $r;   // [kode-nama] ambigu ikut diperingatkan
    return $o;
}

/** [ad_id => tanggal pertama belanja] (data ins_ad sejak 01/09/2026) */
function kr_mulai(PDO $db): array {
    static $c = null; if ($c !== null) return $c;
    $c = [];
    foreach ($db->query("SELECT ad_id, MIN(tanggal) t FROM ins_ad WHERE spend > 0 GROUP BY ad_id", PDO::FETCH_NUM) as [$id, $t]) $c[$id] = $t;
    return $c;
}

/** [ad_id => effective_status] dari ins_struct (iklan ACTIVE/PENDING/DISAPPROVED/... yang ditarik sinkron tiap 10 menit); tidak ada = tidak aktif */
function kr_status(PDO $db): array {
    static $c = null; if ($c !== null) return $c;
    $c = [];
    foreach ($db->query("SELECT raw FROM ins_struct", PDO::FETCH_NUM) as [$raw]) {
        $j = json_decode((string)$raw, true);
        foreach ($j['ads'] ?? [] as $a) if (!empty($a['id'])) $c[(string)$a['id']] = (string)($a['effective_status'] ?? $a['status'] ?? '');
    }
    return $c;
}

function kr_status_teks(?string $s): string {
    return ['ACTIVE' => 'Aktif', 'PENDING_REVIEW' => 'Ditinjau', 'DISAPPROVED' => 'Ditolak', 'WITH_ISSUES' => 'Bermasalah', 'IN_PROCESS' => 'Diproses', 'PREAPPROVED' => 'Pra-disetujui'][$s ?? ''] ?? 'Tidak aktif';
}

/** Link Ads Manager untuk 1 iklan / konten (iklan di akun dengan spend terbesar) */
function kr_link(array $r): string {
    $ads = $r['iklan'] ?? [['ad_id' => $r['ad_id'], 'act_id' => $r['act_id'], 'spend' => $r['spend']]];
    $per = []; foreach ($ads as $a) { $per[$a['act_id']]['sp'] = ($per[$a['act_id']]['sp'] ?? 0) + $a['spend']; $per[$a['act_id']]['id'][] = $a['ad_id']; }
    uasort($per, function ($a, $b) { return $b['sp'] <=> $a['sp']; });
    $act = (string)array_key_first($per);
    return 'https://adsmanager.facebook.com/adsmanager/manage/ads?act=' . rawurlencode($act) . '&selected_ad_ids=' . rawurlencode(implode(',', array_slice($per[$act]['id'], 0, 50)));
}

/**
 * Validasi: total semua iklan (dasar klasifikasi) vs total level akun dari Meta (ins_account = angka akun di Ads Manager), periode sama.
 * @return ['brand' => [merek => row], 'akun' => [row], 'total' => row, 'beda' => [akun|tanggal rows yang tidak sama], 'ok' => bool]
 *  row: nama, merek, sp_i, sp_a, om_i, om_a, pu_i, pu_a, ok
 */
function kr_validasi(PDO $db, string $dari, string $sampai, string $merek = ''): array {
    $w = $merek !== '' ? ' AND k.merek = ?' : ''; $p = $merek !== '' ? [$dari, $sampai, $merek] : [$dari, $sampai];
    $q = $db->prepare("SELECT k.act_id, k.nama, k.merek, x.tanggal, x.sp, x.om, x.pu, 'i' src FROM akun k JOIN (SELECT act_id, tanggal, SUM(spend) sp, SUM(value) om, SUM(purch) pu FROM ins_ad WHERE tanggal BETWEEN ? AND ? GROUP BY act_id, tanggal) x ON CONCAT('act_', x.act_id) = k.act_id WHERE 1 $w");
    $q->execute($p); $rows = $q->fetchAll();
    $q = $db->prepare("SELECT k.act_id, k.nama, k.merek, x.tanggal, x.spend sp, x.value om, x.purch pu, 'a' src FROM akun k JOIN ins_account x ON CONCAT('act_', x.act_id) = k.act_id WHERE x.tanggal BETWEEN ? AND ? $w");
    $q->execute($p); $rows = array_merge($rows, $q->fetchAll());
    $kosong = ['sp_i' => 0.0, 'sp_a' => 0.0, 'om_i' => 0.0, 'om_a' => 0.0, 'pu_i' => 0, 'pu_a' => 0];
    $akun = []; $hari = []; $brand = []; $total = ['nama' => 'Total semua'] + $kosong;
    foreach ($rows as $r) {
        $s = $r['src'];
        foreach ([&$akun[$r['act_id']], &$hari[$r['act_id'] . '|' . $r['tanggal']], &$brand[$r['merek']], &$total] as &$t) {
            if (!$t) $t = ['nama' => $r['nama'], 'merek' => $r['merek'], 'tanggal' => $r['tanggal'], 'act_id' => $r['act_id']] + $kosong;
            $t["sp_$s"] += (float)$r['sp']; $t["om_$s"] += (float)$r['om']; $t["pu_$s"] += (int)$r['pu'];
        }
        unset($t);
    }
    $cek = function (array $t) { return round($t['sp_i']) == round($t['sp_a']) && round($t['om_i']) == round($t['om_a']) && $t['pu_i'] == $t['pu_a']; };
    /* [26 Nov v5] purchase/omset yang Meta catat di akun A pada level iklan tapi di akun B pada level akun (atribusi CPAS lintas akun, brand & tanggal sama)
       = 'pindah': spend sama persis, selisih purchase & omset antar-akun saling menutup → total brand = Ads Manager. Ditandai ℹ️ (bukan ❌), tetap ditampilkan. */
    $grp = [];
    foreach ($hari as $kh => $t) if (!$cek($t)) $grp[$t['merek'] . '|' . $t['tanggal']][] = $kh;
    $pindah = []; $kurang = [];   // kurang[act_id] = selisih (pu, om) yang sudah dijelaskan 'pindah'
    foreach ($grp as $ks) {
        $spSama = true; $dpu = 0; $dom = 0.0;
        foreach ($ks as $kh) { $t = $hari[$kh]; if (round($t['sp_i']) != round($t['sp_a'])) $spSama = false; $dpu += $t['pu_i'] - $t['pu_a']; $dom += $t['om_i'] - $t['om_a']; }
        if (!$spSama || $dpu !== 0 || round($dom) != 0 || count($ks) < 2) continue;
        foreach ($ks as $kh) {
            $hari[$kh]['pindah'] = true; $pindah[] = $hari[$kh];
            $act = explode('|', $kh)[0];
            $kurang[$act]['pu'] = ($kurang[$act]['pu'] ?? 0) + $hari[$kh]['pu_i'] - $hari[$kh]['pu_a'];
            $kurang[$act]['om'] = ($kurang[$act]['om'] ?? 0) + $hari[$kh]['om_i'] - $hari[$kh]['om_a'];
        }
    }
    foreach ($brand as $m => &$t) { $t['nama'] = ucfirst((string)$m); $t['ok'] = $cek($t); } unset($t);
    foreach ($akun as $act => &$t) {
        $t['ok'] = $cek($t); $t['pindah'] = false;
        if (!$t['ok'] && isset($kurang[$act]) && round($t['sp_i']) == round($t['sp_a'])
            && $t['pu_i'] - $t['pu_a'] === $kurang[$act]['pu'] && round($t['om_i'] - $t['om_a'] - $kurang[$act]['om']) == 0) { $t['ok'] = true; $t['pindah'] = true; }
    }
    unset($t);
    $total['ok'] = $cek($total);
    $beda = array_values(array_filter($hari, function ($t) use ($cek) { return !$cek($t) && empty($t['pindah']); }));
    /* [26 Nov 2026, Mufti — validasi real-time] status per baris: ✅ sama · ℹ️ pindah (atribusi CPAS lintas akun, total brand sama) ·
       ⏳ 'gerak' = tanggal hari ini/kemarin masih direvisi Meta (sudah ditarik ulang, dicek ulang otomatis) · ❌ 'merah' = tanggal ≥ 2 hari lalu tetap beda setelah tarik ulang.
       Snapshot: iklan & akun selalu dari putaran tarik yang sama (ins_snapshot.sync_id). */
    $kemarin = date('Y-m-d', strtotime('-1 day'));
    $snap = [];
    try {
        $q = $db->prepare('SELECT CONCAT("act_", act_id) act, tanggal, sync_id, ditarik_at, coba, sama FROM ins_snapshot WHERE tanggal BETWEEN ? AND ?'); $q->execute([$dari, $sampai]);
        foreach ($q->fetchAll() as $r) $snap[$r['act'] . '|' . $r['tanggal']] = $r;
    } catch (Throwable $e) { /* tabel belum ada (sebelum pasang) */ }
    $gerak = []; $merah = [];
    foreach ($beda as &$b) {
        $sn = $snap[$b['act_id'] . '|' . $b['tanggal']] ?? null;
        $b['snapshot'] = $sn ? (int)$sn['sync_id'] : null; $b['snapshot_at'] = $sn['ditarik_at'] ?? null; $b['coba'] = $sn ? (int)$sn['coba'] : null;
        $b['status'] = $b['tanggal'] >= $kemarin ? 'gerak' : 'merah';
        if ($b['status'] === 'gerak') $gerak[] = $b; else $merah[] = $b;
    }
    unset($b);
    $statusAkun = [];   // act_id → 'merah' | 'gerak'
    foreach ($beda as $b) $statusAkun[$b['act_id']] = ($statusAkun[$b['act_id']] ?? '') === 'merah' || $b['status'] === 'merah' ? 'merah' : 'gerak';
    $statusBrand = [];
    foreach ($beda as $b) $statusBrand[$b['merek']] = ($statusBrand[$b['merek']] ?? '') === 'merah' || $b['status'] === 'merah' ? 'merah' : 'gerak';
    foreach ($akun as $act => &$t) $t['status'] = $t['ok'] ? ($t['pindah'] ? 'pindah' : 'ok') : ($statusAkun[$act] ?? 'merah');
    unset($t);
    foreach ($brand as $m => &$t) $t['status'] = $t['ok'] ? 'ok' : ($statusBrand[$m] ?? 'merah');
    unset($t);
    $total['status'] = $total['ok'] ? 'ok' : ($merah ? 'merah' : 'gerak');
    $snapAt = $snap ? max(array_column($snap, 'ditarik_at')) : null;
    usort($pindah, function ($a, $b) { return [$a['tanggal'], $a['nama']] <=> [$b['tanggal'], $b['nama']]; });
    usort($beda, function ($a, $b) { return [$a['merek'], $a['nama'], $a['tanggal']] <=> [$b['merek'], $b['nama'], $b['tanggal']]; });
    $akun = array_values($akun); usort($akun, function ($a, $b) { return [$a['ok'], $a['merek'], $a['nama']] <=> [$b['ok'], $b['merek'], $b['nama']]; });
    ksort($brand);
    $ok = $total['ok'] && !$beda && !array_filter($brand, function ($t) { return !$t['ok']; });
    return ['brand' => $brand, 'akun' => $akun, 'total' => $total, 'beda' => $beda, 'pindah' => $pindah, 'ok' => $ok,
            'gerak' => $gerak, 'merah' => $merah, 'status' => $ok ? 'ok' : ($merah ? 'merah' : 'gerak'), 'snapshot_terakhir' => $snapAt];
}

/** [26 Nov] minta tarik ulang (latar, cron root tools/validasi-ulang.php tiap menit) untuk akun × tanggal yang beda/⏳ kalau snapshot-nya > 15 menit.
 *  Ditulis ke /var/lib/montera-status/validasi-minta.json (www-data boleh menulis). Hasil: validasi-ulang.json. */
const KR_MINTA = '/var/lib/montera-status/validasi-minta.json', KR_ULANG = '/var/lib/montera-status/validasi-ulang.json';
function kr_minta_ulang(array $val, string $oleh = 'halaman'): ?array {
    if (kr_uji()) return null;
    $perlu = [];
    foreach (array_merge($val['merah'] ?? [], $val['gerak'] ?? []) as $b)
        if (!$b['snapshot_at'] || strtotime((string)$b['snapshot_at']) < time() - 15 * 60) $perlu[] = ['act' => substr((string)$b['act_id'], 4), 'tanggal' => $b['tanggal']];
    $ada = json_decode((string)@file_get_contents(KR_MINTA), true);
    if (!$perlu) return $ada ?: null;
    if ($ada && strtotime((string)$ada['waktu']) > time() - 10 * 60) return $ada;   // permintaan < 10 menit masih antre/jalan
    $m = ['waktu' => date('c'), 'oleh' => $oleh, 'item' => $perlu];
    @file_put_contents(KR_MINTA . '.tmp', json_encode($m)); @chmod(KR_MINTA . '.tmp', 0664); @rename(KR_MINTA . '.tmp', KR_MINTA);
    return $m;
}

/** jam data terakhir ditarik (sinkron ok terakhir) */
function kr_jam_tarik(PDO $db): ?string {
    return $db->query("SELECT MAX(selesai) FROM ins_sync_log WHERE status = 'ok'")->fetchColumn() ?: null;
}
