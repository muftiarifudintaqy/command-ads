<?php
/*
 * [gerbang 28 Nov 2026, Mufti] GERBANG VALID ads.prepareofficial.com — data yang GAGAL cek tidak tampil ke tim ("sedang dicek"), detail hanya admin.
 * Admin = login admin@montera.id (dan 'admin' login lama tanpa nama). Tim (adila, natasya, …) tidak melihat alasan teknis.
 * Status per tanggal memakai logika yang SAMA dengan ERP (application/models/Data_valid.php: validasi-hari.json / validasi-total.json / kesehatan-data.json),
 * tingkat: valid / tunggu (belum dicek, angka sementara) / gagal (beda dengan sumber setelah ditarik ulang 3x).
 * Akun Meta: cek pagi (/var/lib/montera-ads/cek-akun-pagi.json) status 'selisih' = gagal untuk tanggal cek itu.
 */
const GB_ADMIN = ['admin@montera.id', 'admin'];
const GB_PERLU_DICEK = 'https://erp.skinlyfe.id/validasi_data/kesehatan';

function gb_admin(): bool { return in_array(strtolower(trim((string)($_SESSION['ac_user'] ?? ''))), GB_ADMIN, true); }

/** Data_valid ERP tanpa CodeIgniter (hanya fungsi baca status) */
function gb_dv() {
    static $d = null; if ($d) return $d;
    if (!defined('BASEPATH')) define('BASEPATH', __DIR__);
    if (!class_exists('CI_Model', false)) require __DIR__ . '/gerbang_ci_stub.php';
    require_once '/var/www/skinlyfe-erp/application/models/Data_valid.php';
    return $d = new Data_valid();
}

/** akun Meta yang gagal cek pagi: [act_id => tanggal] */
function gb_akun_tahan(): array {
    $cek = json_decode((string)@file_get_contents('/var/lib/montera-ads/cek-akun-pagi.json'), true) ?: [];
    $out = []; foreach ($cek['akun'] ?? [] as $id => $p) if (($p['status'] ?? '') === 'selisih' && !empty($cek['tanggal'])) $out[(string)$id] = (string)$cek['tanggal'];
    return $out;
}
