<?php
/* [unduh-sementara 07 Des 2026] buat tautan unduh sementara (hanya user login ads): php tools/buat-tautan-unduh.php FILE "Nama unduhan.xlsx" [jam=24]
   File disalin ke /var/lib/montera-ads/unduh/ (di luar web root); tautan = https://ads.prepareofficial.com/unduh.php?k=<kode> */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
[$src, $nama, $jam] = [$argv[1] ?? '', $argv[2] ?? '', (int) ($argv[3] ?? 24)];
if (!is_file($src) || $nama === '' || $jam < 1 || $jam > 168) { fwrite(STDERR, "pakai: FILE NAMA [JAM 1-168]\n"); exit(1); }
$dir = '/var/lib/montera-ads/unduh'; $kode = bin2hex(random_bytes(16));
copy($src, "$dir/$kode.xlsx"); chmod("$dir/$kode.xlsx", 0640); @chown("$dir/$kode.xlsx", 'www-data');
$habis = time() + $jam * 3600;
file_put_contents("$dir/$kode.json", json_encode(['file' => "$kode.xlsx", 'nama' => $nama, 'habis' => $habis, 'dibuat' => date('c')]));
@chown("$dir/$kode.json", 'www-data');
// bersihkan tautan yang sudah lewat > 1 hari
foreach (glob("$dir/*.json") ?: [] as $j) { $m = json_decode((string) file_get_contents($j), true) ?: []; if ((int) ($m['habis'] ?? 0) < time() - 86400) { @unlink("$dir/" . basename((string) ($m['file'] ?? ''))); @unlink($j); } }
echo "https://ads.prepareofficial.com/unduh.php?k=$kode\nberlaku s/d " . date('d/m/Y H:i', $habis) . " WIB\n";
