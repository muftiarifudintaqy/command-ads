<?php
/* [unduh-sementara 07 Des 2026, Mufti] Tautan unduh file laporan (mis. Excel Winning content) — HANYA user login, kedaluwarsa (default 24 jam).
   File & daftar tautan di /var/lib/montera-ads/unduh/ (di luar web root): <kode>.json = {"file": nama di folder itu, "nama": nama unduhan, "habis": unix}.
   Dibuat oleh tools/buat-tautan-unduh.php. Kode acak 32 hex, tidak bisa ditebak; kedaluwarsa → 410. */
declare(strict_types=1);
require __DIR__ . '/auth.php';
ma_session_start();
$C = require __DIR__ . (is_file(__DIR__ . '/config.php') ? '/config.php' : '/config.example.php');
if (empty($_SESSION['ac_ok']) && ($ru = ma_remember_check($C)) !== null) { $_SESSION['ac_ok'] = true; $_SESSION['ac_user'] = $ru; }
$loginOn = ($C['app_password'] ?? '') !== '' || !empty($C['login_users']);
$kode = (string) ($_GET['k'] ?? '');
if ($loginOn && empty($_SESSION['ac_ok'])) { header('Location: index.php'); exit; }   // belum login → halaman login ads
$user = (string) ($_SESSION['ac_user'] ?? '');
session_write_close();
header('Cache-Control: no-store');
$dir = '/var/lib/montera-ads/unduh';
if (!preg_match('/^[a-f0-9]{32}$/', $kode) || !is_file("$dir/$kode.json")) { http_response_code(404); exit('Tautan tidak ditemukan.'); }
$m = json_decode((string) file_get_contents("$dir/$kode.json"), true) ?: [];
if ((int) ($m['habis'] ?? 0) < time()) { http_response_code(410); exit('Tautan sudah kedaluwarsa (berlaku 24 jam). Minta tautan baru ke Mufti.'); }
$f = $dir . '/' . basename((string) ($m['file'] ?? ''));
if (!is_file($f)) { http_response_code(404); exit('File tidak ada.'); }
@file_put_contents("$dir/unduh.log", date('c') . "\t$kode\t$user\t" . ($_SERVER['REMOTE_ADDR'] ?? '') . "\n", FILE_APPEND | LOCK_EX);
$nama = preg_replace('/[^A-Za-z0-9._ -]/', '_', (string) ($m['nama'] ?? basename($f)));
header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
header('Content-Disposition: attachment; filename="' . $nama . '"');
header('Content-Length: ' . filesize($f));
readfile($f);
