<?php
/* [winning-content-xlsx 07 Des 2026, Mufti — URGENT Kak Demmy] Excel Winning content LANGSUNG dari tabel tersimpan (ins_*), tanpa tarik Meta.
   Logika = app.js exportData() view "content": konten = nama iklan dinormalkan (normName) + produk (pl_produk = productOf; bundle dibagi rata,
   katalog dipecah breakdown ins_ad_produk = potongIklan); hanya spend > 0; urut winScore; kolom = MCOLS. Sheet: Total rentang + per bulan.
   Pakai (CLI): php tools/winning-content-xlsx.php 2026-08-01 2026-12-06 /root/out.xlsx [--json]   (--json = cetak ringkasan baris, untuk cek ke Meta) */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
date_default_timezone_set('Asia/Jakarta');
ini_set('memory_limit', '1024M');
require_once dirname(__DIR__) . '/produk_lib.php';
require_once '/var/www/skinlyfe-erp/vendor/autoload.php';

[$dari, $sampai, $out] = [$argv[1] ?? '', $argv[2] ?? '', $argv[3] ?? ''];
if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $dari) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $sampai) || $dari > $sampai || $out === '') { fwrite(STDERR, "pakai: DARI SAMPAI FILE.xlsx\n"); exit(1); }
$C = require dirname(__DIR__) . '/config.php';
$db = kr_db();
$P = pl_daftar($C);
$ids = array_map(fn($a) => preg_replace('/^act_/', '', $a['id']), $C['accounts']);
$namaAkun = array_combine($ids, array_column($C['accounts'], 'name'));

/* struktur terkini (nama sekarang + adset katalog), = buildStructure: nama struktur menang atas nama di insights */
$nmCamp = $nmSet = $nmAd = $setKatalog = [];
foreach ($db->query("SELECT raw FROM ins_struct", PDO::FETCH_NUM) as [$raw]) {
    $j = json_decode((string) $raw, true) ?: [];
    foreach ($j['camps'] ?? [] as $o) if (!empty($o['name'])) $nmCamp[(string) $o['id']] = (string) $o['name'];
    foreach ($j['sets'] ?? [] as $o) { if (!empty($o['name'])) $nmSet[(string) $o['id']] = (string) $o['name']; if (!empty($o['promoted_object']['product_set_id'])) $setKatalog[(string) $o['id']] = true; }
    foreach ($j['ads'] ?? [] as $o) if (!empty($o['name'])) $nmAd[(string) $o['id']] = (string) $o['name'];
}
$normName = fn(string $s) => strtolower(trim(preg_replace('/\s*-\s*(copy|salinan)(\s*\d+)?$/i', '', $s)));

/* cakupan: akun-tanggal yang tersimpan (ins_cover) → dilaporkan, tidak ditebak */
function cakupan(PDO $db, array $ids, string $d1, string $d2): array {
    $n = (int) round((strtotime($d2) - strtotime($d1)) / 86400) + 1;
    $q = $db->prepare("SELECT act_id, COUNT(*) n FROM ins_cover WHERE tanggal BETWEEN ? AND ? GROUP BY act_id"); $q->execute([$d1, $d2]);
    $ada = []; foreach ($q->fetchAll(PDO::FETCH_NUM) as [$a, $c]) $ada[(string) $a] = (int) $c;
    $kurang = []; foreach ($ids as $id) if (($ada[$id] ?? 0) < $n) $kurang[$id] = $n - ($ada[$id] ?? 0);
    return [$n, $kurang];
}

function hitung(PDO $db, array $ids, string $d1, string $d2, array $ctx): array {
    [$P, $nmCamp, $nmSet, $nmAd, $setKatalog, $normName] = $ctx;
    $ph = implode(',', array_fill(0, count($ids), '?'));
    $q = $db->prepare("SELECT act_id, ad_id, produk, SUM(spend), SUM(purch), SUM(value) FROM ins_ad_produk WHERE tanggal BETWEEN ? AND ? AND act_id IN ($ph) GROUP BY act_id, ad_id, produk");
    $q->execute(array_merge([$d1, $d2], $ids));
    $pp = []; foreach ($q->fetchAll(PDO::FETCH_NUM) as $r) $pp[(string) $r[1]][] = [(string) $r[2], (float) $r[3], (float) $r[4], (float) $r[5]];
    // = api.php action=local ringkas (jumlah per iklan per periode)
    $q = $db->prepare("SELECT act_id, ad_id, MAX(adset_id), MAX(campaign_id), MAX(ad_name), MAX(adset_name), MAX(campaign_name), SUM(spend), SUM(impr), SUM(clicks), SUM(atc), SUM(purch), SUM(value),
            SUM(impr * freq) / NULLIF(SUM(impr), 0), SUM(vc), SUM(v3s), SUM(thru) FROM ins_ad WHERE tanggal BETWEEN ? AND ? AND act_id IN ($ph) GROUP BY act_id, ad_id");
    $q->execute(array_merge([$d1, $d2], $ids));
    $perAkun = []; foreach ($q->fetchAll(PDO::FETCH_NUM) as $r) $perAkun[(string) $r[0]][] = $r;
    $g = [];
    foreach ($ids as $acc) foreach ($perAkun[$acc] ?? [] as $r) {   // urutan akun = config (ACCOUNTS)
        $adId = (string) $r[1]; $setId = (string) $r[2]; $campId = (string) $r[3];
        $adNm = $nmAd[$adId] ?? (string) $r[4]; $setNm = $nmSet[$setId] ?? (string) $r[5]; $campNm = $nmCamp[$campId] ?? (string) $r[6];
        $impr = (int) $r[8]; $freq = round((float) $r[13], 4);
        $full = ['spend' => (float) $r[7], 'impr' => $impr, 'clicks' => (int) $r[9], 'atc' => (int) $r[10], 'purch' => (int) $r[11], 'value' => (float) $r[12],
                 'vc' => (int) $r[14], 'v3' => (int) $r[15], 'thru' => (int) $r[16], 'fImpr' => $freq ? $impr * $freq : 0.0];
        $prod = pl_produk($campNm, $setNm, $adNm, $P, isset($setKatalog[$setId])) ?: PL_BELUM;
        $pot = [];
        if ($bi = pl_bundle_isi($prod)) { foreach ($bi as $p) { $z = []; foreach ($full as $k => $v) $z[$k] = $v / count($bi); $pot[] = [$p, $z, true]; } }
        elseif ($prod === PL_KATALOG && !empty($pp[$adId])) {   // = potongIklan
            $K = ['spend' => 1, 'purch' => 2, 'value' => 3]; $jml = ['spend' => 0.0, 'purch' => 0.0, 'value' => 0.0];
            foreach ($pp[$adId] as $x) foreach ($K as $k => $i) $jml[$k] += $x[$i];
            $sk = []; foreach ($K as $k => $i) $sk[$k] = $jml[$k] > $full[$k] && $jml[$k] > 0 ? $full[$k] / $jml[$k] : 1;
            $IKUT = ['impr', 'clicks', 'atc', 'vc', 'v3', 'thru', 'fImpr']; $o = []; $pakai = ['spend' => 0.0, 'purch' => 0.0, 'value' => 0.0];
            foreach ($pp[$adId] as $x) {
                $m = $o[$x[0]] ?? array_fill_keys(array_keys($full), 0.0); $porsi = $full['spend'] ? $x[1] * $sk['spend'] / $full['spend'] : 0;
                foreach ($K as $k => $i) { $m[$k] += $x[$i] * $sk[$k]; $pakai[$k] += $x[$i] * $sk[$k]; }
                foreach ($IKUT as $k) $m[$k] += $full[$k] * $porsi; $o[$x[0]] = $m;
            }
            $sisa = array_fill_keys(array_keys($full), 0.0); foreach ($K as $k => $i) $sisa[$k] = $full[$k] - $pakai[$k];
            $porsiR = $full['spend'] ? $sisa['spend'] / $full['spend'] : 0; foreach ($IKUT as $k) $sisa[$k] = $full[$k] * $porsiR;
            if (abs($sisa['spend']) >= 0.5 || abs($sisa['purch']) >= 0.5 || abs($sisa['value']) >= 0.5) {
                if (isset($o[PL_KATALOG_SISA])) foreach ($sisa as $k => $v) $o[PL_KATALOG_SISA][$k] += $v; else $o[PL_KATALOG_SISA] = $sisa; }
            foreach ($o as $p => $m) $pot[] = [$p, $m, false];
        } else $pot[] = [$prod, $full, false];
        $GLOBALS['RINCI'][] = [$adId, $acc, $adNm, $campNm, $prod, round($full['spend']), $full['purch'], round($full['value'])];
        foreach ($pot as [$p, $m, $bundle]) {
            $key = $normName($adNm) . '|' . $p . ($bundle ? '|b' : '');
            $x = $g[$key] ?? ['name' => $adNm, 'prod' => $p . ($bundle ? PL_BUNDLE : ''), 'akun' => [], 'iklan' => 0, 'm' => array_fill_keys(array_keys($full), 0.0)];
            $x['akun'][$acc] = 1; $x['iklan']++; foreach ($m as $k => $v) $x['m'][$k] += $v; $g[$key] = $x;
        }
    }
    $list = array_values(array_filter($g, fn($x) => $x['m']['spend'] > 0 || $x['m']['purch'] > 0 || $x['m']['value'] > 0));   // [konten-meta 07 Des] sisa katalog berpurchase tanpa spend ikut (= Meta)
    foreach ($list as &$x) $x['d'] = turunan($x['m']); unset($x);
    usort($list, fn($a, $b) => winScore($b['d']) <=> winScore($a['d']));
    return $list;
}
function turunan(array $m): array {   // = app.js derive
    $m['roas'] = $m['spend'] ? $m['value'] / $m['spend'] : 0; $m['cpa'] = $m['purch'] ? $m['spend'] / $m['purch'] : null;
    $m['cpatc'] = $m['atc'] ? $m['spend'] / $m['atc'] : null; $m['ctr'] = $m['impr'] ? $m['clicks'] / $m['impr'] * 100 : 0;
    $m['freq'] = $m['impr'] && $m['fImpr'] ? $m['fImpr'] / $m['impr'] : 0; $m['cpvc'] = $m['vc'] ? $m['spend'] / $m['vc'] : null;
    $m['cpc'] = $m['clicks'] ? $m['spend'] / $m['clicks'] : null; $m['hook'] = $m['impr'] ? $m['v3'] / $m['impr'] * 100 : 0; $m['hold'] = $m['impr'] ? $m['thru'] / $m['impr'] * 100 : 0;
    return $m;
}
function winScore(array $m): float { return $m['purch'] ? $m['roas'] * 10 + log10($m['purch'] + 1) * 8 + $m['ctr'] * 2 : -1e6 - $m['spend'] / 1e6; }
const KOLOM = [   // = MCOLS (judul, x(m), format)
    ['Amount spent', 'spend', 'rp'], ['Purchases with shared items', 'purch', 'int'], ['Purchases conversion value', 'value', 'rp'], ['Purchase ROAS', 'roas', 'dec'],
    ['Cost per ATC', 'cpatc', 'rp'], ['Cost per VC', 'cpvc', 'rp'], ['CPC (link)', 'cpc', 'rp'], ['CPP', 'cpa', 'rp'], ['Hook rate', 'hook', 'pct'], ['Hold rate', 'hold', 'pct'],
    ['Frequency', 'freq', 'dec'], ['Adds to cart', 'atc', 'int'], ['Content views', 'vc', 'int'], ['CTR (link)', 'ctr', 'pct'], ['Impressions', 'impr', 'int']];
function nilai(array $d): array {   // = MCOLS[].x
    $r = fn($v) => $v === null ? null : (float) round($v);
    return [round($d['spend']), $d['purch'], round($d['value']), $d['spend'] ? round($d['roas'], 2) : null, $d['cpatc'] ? $r($d['cpatc']) : null, $d['cpvc'] ? $r($d['cpvc']) : null,
        $d['cpc'] ? $r($d['cpc']) : null, $d['cpa'] ? $r($d['cpa']) : null, round($d['hook'], 2), round($d['hold'], 2), $d['freq'] ? round($d['freq'], 2) : null, $d['atc'], $d['vc'], round($d['ctr'], 2), $d['impr']];
}
function jumlah(array $list): array { $t = []; foreach ($list as $x) foreach ($x['m'] as $k => $v) $t[$k] = ($t[$k] ?? 0) + $v; return turunan($t ?: array_fill_keys(['spend', 'impr', 'clicks', 'atc', 'purch', 'value', 'vc', 'v3', 'thru', 'fImpr'], 0.0)); }

$ctx = [$P, $nmCamp, $nmSet, $nmAd, $setKatalog, $normName];
$BLN = [1 => 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
$tg = fn($d) => (int) substr($d, 8) . ' ' . $BLN[(int) substr($d, 5, 2)] . ' ' . substr($d, 0, 4);
$bagian = [['Total ' . $tg($dari) . ' – ' . $tg($sampai), $dari, $sampai]];
for ($m = substr($dari, 0, 7); $m <= substr($sampai, 0, 7); $m = date('Y-m', strtotime($m . '-01 +1 month'))) {
    $a = max($dari, $m . '-01'); $b = min($sampai, date('Y-m-t', strtotime($m . '-01')));
    $bagian[] = [$BLN[(int) substr($m, 5)] . ' ' . substr($m, 0, 4) . ($a !== $m . '-01' || $b !== date('Y-m-t', strtotime($m . '-01')) ? ' (' . (int) substr($a, 8) . '–' . (int) substr($b, 8) . ')' : ''), $a, $b];
}

// [cocok-meta 07 Des 2026, Mufti] status angka = Meta untuk rentang (ins_cocok + ins_cover). Belum lengkap / beda → DITOLAK kecuali --paksa (peringatan besar di sheet).
$sd = min($sampai, date('Y-m-d', strtotime('-1 day'))); [$nH, $kurangT] = cakupan($db, $ids, $dari, $sd);
$ck = []; try { $q = $db->prepare("SELECT status, COUNT(*) n, MAX(dicek_at) j FROM ins_cocok WHERE tanggal BETWEEN ? AND ? GROUP BY status"); $q->execute([$dari, $sd]); foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $r) $ck[$r['status']] = $r; } catch (Throwable $e) { }
$q = $db->prepare("SELECT act_id, GROUP_CONCAT(DATE_FORMAT(tanggal, '%d/%m') ORDER BY tanggal) FROM ins_cocok WHERE tanggal BETWEEN ? AND ? AND status IN ('beda','galat') GROUP BY act_id"); $q->execute([$dari, $sd]);
$bedaT = []; foreach ($q->fetchAll(PDO::FETCH_NUM) as [$a, $t]) $bedaT[] = ($namaAkun[$a] ?? $a) . " ($t)";
$dicekN = array_sum(array_map(fn($r) => (int) $r['n'], $ck)); $harusN = $nH * count($ids);
$jamCek = max(array_map(fn($r) => (string) $r['j'], $ck ?: [['j' => '']]));
if ($kurangT) $STATUS = '⏳ DATA BELUM LENGKAP: ' . implode(', ', array_map(fn($id) => $namaAkun[$id] . " ({$kurangT[$id]} hari)", array_keys($kurangT)));
elseif ($bedaT) $STATUS = '⚠ BELUM COCOK META: ' . implode('; ', $bedaT);
elseif ($dicekN < $harusN) $STATUS = '✅ cocok Meta untuk ' . number_format($dicekN, 0, ',', '.') . ' dari ' . number_format($harusN, 0, ',', '.') . ' akun-hari yang sudah dicek otomatis' . ($jamCek ? ' (terakhir ' . date('d/m H:i', strtotime($jamCek)) . ')' : '') . ', sisanya belum dicek';
else $STATUS = '✅ cocok Meta (semua akun-hari dicek, terakhir ' . date('d/m H:i', strtotime($jamCek)) . ')';
$GAGAL = $kurangT || $bedaT;
if ($GAGAL && !in_array('--paksa', $argv, true)) { fwrite(STDERR, "DITOLAK: $STATUS\nTarik ulang dulu (Cek data / sync-insights range) atau pakai --paksa (peringatan besar ditulis di Excel).\n"); exit(3); }
$STATUS .= ' · diexport ' . date('d/m/Y H:i') . ' WIB';
$wb = new \PhpOffice\PhpSpreadsheet\Spreadsheet(); $wb->removeSheetByIndex(0);
$ringkas = []; $jamData = $db->query("SELECT MAX(ditarik_at) FROM ins_cover")->fetchColumn();
foreach ($bagian as $bi => [$judul, $a, $b]) {
    [$n, $kurang] = cakupan($db, $ids, $a, $b);
    $list = hitung($db, $ids, $a, $b, $ctx);
    $ws = $wb->createSheet(); $ws->setTitle(mb_substr(preg_replace('/[\\\\\/\?\*\[\]:]/', '-', $judul), 0, 31));
    $ws->setCellValue('A1', "Winning content · $judul"); $ws->getStyle('A1')->getFont()->setBold(true)->setSize(14);
    $ket = "Data tersimpan (Meta Ads API) per " . date('d/m/Y H:i', strtotime((string) $jamData)) . " WIB · " . count($list) . " konten · semua akun · urut paling winning";
    if ($kurang) $ket .= " · BELUM LENGKAP: " . implode(', ', array_map(fn($id) => $namaAkun[$id] . " ({$kurang[$id]} hari)", array_keys($kurang)));
    $ws->setCellValue('A2', $ket); $ws->getStyle('A2')->getFont()->setItalic(true)->setSize(10);
    $ws->setCellValue('A3', ($GAGAL ? '⚠⚠ ANGKA BELUM FINAL — ' : '') . $STATUS);   // [cocok-meta 07 Des] status angka = Meta + jam export di setiap sheet
    $ws->getStyle('A3')->getFont()->setBold(true)->setSize($GAGAL ? 14 : 10)->getColor()->setRGB($GAGAL ? 'D01C39' : '1E8E3E');
    $head = array_merge(['Konten', 'Produk', 'Jumlah akun', 'Jumlah iklan'], array_column(KOLOM, 0));
    $ws->fromArray($head, null, 'A4');
    $baris = 5; $data = [];
    foreach ($list as $x) $data[] = array_merge([$x['name'], $x['prod'], count($x['akun']), $x['iklan']], nilai($x['d']));
    if ($data) $ws->fromArray($data, null, 'A5', true);
    $baris = 5 + count($data);
    $ws->fromArray(array_merge(['TOTAL', '', '', array_sum(array_column($list, 'iklan'))], nilai(jumlah($list))), null, 'A' . $baris, true);
    $kol = \PhpOffice\PhpSpreadsheet\Cell\Coordinate::stringFromColumnIndex(count($head));
    $ws->getStyle("A4:{$kol}4")->getFont()->setBold(true)->getColor()->setRGB('FFFFFF');
    $ws->getStyle("A4:{$kol}4")->getFill()->setFillType('solid')->getStartColor()->setRGB('6A4DFF');
    $ws->getStyle("A4:{$kol}4")->getAlignment()->setWrapText(true)->setVertical('center')->setHorizontal('center');
    $ws->getStyle("A$baris:{$kol}$baris")->getFont()->setBold(true);
    $ws->getStyle("A$baris:{$kol}$baris")->getFill()->setFillType('solid')->getStartColor()->setRGB('E5DEFF');
    $FMT = ['rp' => '"Rp"#,##0', 'int' => '#,##0', 'dec' => '0.00', 'pct' => '0.00"%"'];
    foreach (KOLOM as $i => [, , $f]) { $c = \PhpOffice\PhpSpreadsheet\Cell\Coordinate::stringFromColumnIndex($i + 5); $ws->getStyle("{$c}5:{$c}$baris")->getNumberFormat()->setFormatCode($FMT[$f]); $ws->getColumnDimension($c)->setWidth(15); }
    $ws->getStyle("C5:D$baris")->getNumberFormat()->setFormatCode('#,##0');
    $ws->getColumnDimension('A')->setWidth(48); $ws->getColumnDimension('B')->setWidth(22); $ws->getColumnDimension('C')->setWidth(11); $ws->getColumnDimension('D')->setWidth(11);
    $ws->getRowDimension(4)->setRowHeight(32); $ws->freezePane('C5'); $ws->setAutoFilter("A4:{$kol}" . ($baris - 1));
    $t = jumlah($list);
    $ringkas[] = ['status' => $STATUS, 'sheet' => $judul, 'dari' => $a, 'sampai' => $b, 'konten' => count($list), 'iklan' => array_sum(array_column($list, 'iklan')), 'spend' => round($t['spend']), 'purch' => $t['purch'], 'value' => round($t['value']),
        'kurang' => array_map(fn($id) => $namaAkun[$id] . " ({$kurang[$id]})", array_keys($kurang)),
        'contoh' => $bi === 0 ? array_map(fn($x) => ['name' => $x['name'], 'prod' => $x['prod'], 'akun' => array_keys($x['akun']), 'spend' => round($x['m']['spend']), 'purch' => $x['m']['purch'], 'value' => round($x['m']['value']), 'impr' => $x['m']['impr']], $list) : []];
}
// [konten-meta 07 Des 2026] sheet Cara baca + Rincian per iklan (rentang Total) → tim bisa mencocokkan per ad_id ke Ads Manager
$GLOBALS['RINCI'] = []; hitung($db, $ids, $dari, $sampai, $ctx);
$ws = $wb->createSheet(); $ws->setTitle('Rincian per iklan');
$ws->setCellValue('A1', "Rincian per iklan · {$bagian[0][0]} · angka per iklan = Ads Manager (filter ID iklan)"); $ws->getStyle('A1')->getFont()->setBold(true);
$ws->fromArray(['ID iklan', 'Akun', 'Nama iklan', 'Campaign', 'Produk (naming)', 'Amount spent', 'Purchases', 'Purchases conversion value'], null, 'A3');
$rr = $GLOBALS['RINCI']; usort($rr, fn($a, $b) => strcasecmp($a[2], $b[2]) ?: $b[5] <=> $a[5]);
$ws->fromArray(array_map(fn($r) => [(string) $r[0], $namaAkun[$r[1]] ?? $r[1], $r[2], $r[3], $r[4], $r[5], $r[6], $r[7]], $rr), null, 'A4', true);
foreach ($rr as $i => $r) $ws->setCellValueExplicit('A' . ($i + 4), (string) $r[0], \PhpOffice\PhpSpreadsheet\Cell\DataType::TYPE_STRING);   // ID iklan = teks (tidak jadi 1,2E+17)
$ws->getStyle('A3:H3')->getFont()->setBold(true); $ws->getStyle('F4:F' . (count($rr) + 3))->getNumberFormat()->setFormatCode('"Rp"#,##0'); $ws->getStyle('H4:H' . (count($rr) + 3))->getNumberFormat()->setFormatCode('"Rp"#,##0');
foreach (['A' => 22, 'B' => 28, 'C' => 40, 'D' => 50, 'E' => 18, 'F' => 15, 'G' => 11, 'H' => 18] as $c => $w) $ws->getColumnDimension($c)->setWidth($w);
$ws->freezePane('A4'); $ws->setAutoFilter('A3:H' . (count($rr) + 3));
$ws = $wb->createSheet(); $ws->setTitle('Cara baca');
foreach ([
    'CARA BACA WINNING CONTENT',
    '1 baris = NAMA IKLAN yang sama persis (huruf besar/kecil & akhiran "- Copy" diabaikan) dari SEMUA akun, per PRODUK.',
    'Bukan per creative ID dan bukan "mengandung": "stitch 01D", "stitch 01D B2", "stitch 01D - tofu" = 3 baris berbeda.',
    'Setara di Ads Manager: pilih SEMUA akun yang sama, tab Ads, filter Nama iklan = nama itu (sama persis), rentang tanggal sama,',
    '   atribusi 7-day click / 1-day view, kolom Amount spent, Purchases with shared items, Purchases conversion value (with shared items).',
    'Produk dari kode di naming (iklan → ad set → campaign). Iklan katalog tanpa kode produk dipecah per produk dari breakdown Meta;',
    '   sisa yang tidak dirinci Meta = baris "Katalog (produk tidak dirinci Meta)" (bisa spend Rp0 tapi ada purchase). Iklan bundle dibagi rata.',
    'Jumlah semua baris dengan nama iklan yang sama = angka Ads Manager. Cocokkan per iklan: sheet "Rincian per iklan" (ID iklan).',
    'Sumber: data tersimpan Meta Ads API per ' . date('d/m/Y H:i', strtotime((string) $jamData)) . ' WIB. Tanggal ≤ 2 hari terakhir masih bisa bertambah sedikit (Meta).',
] as $i => $t) $ws->setCellValue('A' . ($i + 1), $t);
$ws->getStyle('A1')->getFont()->setBold(true)->setSize(13); $ws->getColumnDimension('A')->setWidth(140);
$wb->setActiveSheetIndex(0);
$tmp = $out . '.tmp.xlsx';
(new \PhpOffice\PhpSpreadsheet\Writer\Xlsx($wb))->save($tmp); rename($tmp, $out); @chmod($out, 0640);
if (in_array('--json', $argv, true)) echo json_encode($ringkas, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
else foreach ($ringkas as $r) echo "{$r['sheet']}: {$r['konten']} konten · {$r['iklan']} iklan · spend {$r['spend']} · purch {$r['purch']} · value {$r['value']}" . ($r['kurang'] ? ' · belum lengkap: ' . implode(', ', $r['kurang']) : '') . "\n";
