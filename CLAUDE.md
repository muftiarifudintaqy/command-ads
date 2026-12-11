# ATURAN TETAP (Mufti, 27 Nov 2026) — berlaku SELAMANYA untuk semua halaman, laporan, dan fitur baru

## Data & validasi
1. Angka diambil dari sumber asli (Meta Graph/Ads API, TikTok, Shopee/TikTok Shop API, DB). Dilarang angka tebakan; yang tidak bisa diambil ditulis alasannya, bukan 0.
2. Satu sumber data: angka yang sama harus identik di semua halaman, PDF, Excel, dan WA.
3. Validasi sebelum terbit: jumlah = platform asli, caption/tanggal/akun cocok, tidak dobel (collab/repost dihitung 1x), label sendiri/collab & kerkun/no kerkun benar, video dihapus/privat dikeluarkan dari total.
4. Gerbang valid: laporan/report yang belum lolos validasi ditahan; daftar barisnya + link dikirim WA ke Mufti saja.
5. Views live di web (update berkala + jam "diperbarui"); PDF/Excel = snapshot dengan jam pengambilan data.
6. Sumber angka ditandai: Insights resmi / Publik (collab) / Dibulatkan TikTok / Input manual (siapa & kapan).
7. Data lama dari file tim selalu dicocokkan ulang ke platform; selisih ditampilkan di tab Perbandingan, bukan disembunyikan.
8. Cek otomatis harian: selisih antar halaman, link mati, sinkron gagal > 24 jam → WA ke Mufti saja.

## Tampilan & kerja
9. Semua halaman: ikon/logo di header + favicon, responsive HP/tablet/laptop, ≤ 4 detik, filter baru berubah setelah klik "Terapkan" + tombol Reset.
10. Tampilan tim bersih: banner teknis/kuota/error hanya untuk admin.
11. Deploy: uji di DB/server uji dulu, backup + rollback, di luar jam ramai (packing/absen), jangan print token/password.
12. Pelajaran yang sudah terjadi (jangan terulang) — setiap kasus baru DITAMBAHKAN ke daftar ini:
    - baris performa tertukar di file tim (views/GMV dipasangkan ke video lain → selalu cocokkan per ID video ke platform);
    - Lidya (clipper) masuk daftar CC (pilihan pembuat hanya anak konten; clipper hanya di bagian/file Clipper);
    - label resi diskala ulang jadi patah-patah (label marketplace dipakai ukuran asli, tanpa dither/rasterize);
    - notif "terlambat" terkirim sebelum jadwal khusus berlaku;
    - scan packing nyasar ke satu orang;
    - absen pulang terisi palsu;
    - views IG salah metrik (27/11): post collab @roykios.official tampil 1,2 JT di app tapi web 605,3rb; @prepare_idn "semantep ini kita yakan?" 160rb di app tapi web 64,5rb.
      Graph "views" = IG saja → yang benar `total_views` (IG + Facebook + audiens kolaborator, = angka grid/app); like/komen = `total_likes`/`total_comments`.
      Apify videoPlayCount = angka publik IG saja (BUKAN angka app untuk collab/crosspost). Views IG = angka yang tampil di app, bukan view count lama.

## Angka = yang dilihat tim di app (WAJIB, semua platform, selamanya)
13. Setiap metrik (views, likes, komen, share, save) harus SAMA dengan angka yang tampil di app asli (grid/halaman post IG, TikTok, YouTube).
14. Sebelum metrik/sumber baru dipakai: uji dulu ke angka app, minimal 5 sampel per platform/sumber (termasuk collab). Beda > 5% → jangan dipakai, WA ke Mufti.
    Sumber baru atau API berubah → uji ulang otomatis.
15. Views diperbarui otomatis selamanya (IG Graph tiap 3 jam, collab via Apify/ekstensi sesuai kuota, TikTok tiap 6 jam); PDF & Excel dibuat ulang tiap angka berubah, dengan jam "data per ...".
16. Cek otomatis harian: 10 post acak dibandingkan dengan angka sumber/app; beda > 5% → perbaiki sendiri + WA ke Mufti saja.

## Tampilan laporan untuk tim (WAJIB, semua laporan/halaman/PDF/Excel, semua brand & bulan)
17. Tampilan tim hanya angka bersih. Label sumber/teknis ("Insights resmi", "via ekstensi", "dibulatkan", "input manual", dll) hanya di sheet Validasi / halaman admin.
18. "Produk" hanya produk asli dari Master (Prepare: Lip Serum/Lipseed, Tone Up, Leafit, Collagen Mask, Eye Cream, Foot Spray, Nail Serum; Skinlyfe: Mouthspray, Bodycream, Underarm).
    Jenis konten (Prepare News, Trend/Viral, V to L, dll) dipisah ke "Jenis konten", tidak boleh dicampur dengan produk.
19. "CC" hanya nama CC dari Master. Kombinasi seperti "Junita, Collab Endorse" digabung ke CC-nya (collab dihitung ke CC yang pegang); Team Editor / Collab Talent / Collab Endorse masuk grup "Lainnya".
20. Kolom kosong diisi otomatis dulu (caption/hashtag, PIC/Talent di Pendataan); sisanya "Belum diisi" di urutan PALING BAWAH, tidak boleh jadi peringkat teratas.
21. Generator rekap bulanan (tgl 25) & "Buat ulang" wajib menjalankan aturan 17–20 sebelum terbit; dilanggar → rekap DITAHAN + WA ke Mufti.
    Pelajaran 27/11: slide Per Produk berisi "Prepare News/Trend/Viral/V to L/Tanpa produk" & Per CC berisi "Junita, Collab Endorse / Team Editor / Tanpa nama CC", label sumber tampil di kartu Top 10.

22. Promo hadiah (Free Masker dll): syarat (min. belanja, min. qty, produk utama, periode, hadiah) disimpan di PENGATURAN (ERP tabel promo_hadiah_aturan, halaman Menu Label → Aturan promo), tidak di kode.
    Deteksi siapa yang dapat hadiah SELALU dari API marketplace (item hadiah Rp0 / is_gift → pesanan_hadiah), tidak dihitung sendiri. Label/scan/rekap: 1 pesanan = 1 masker.
    Validasi syarat hanya melapor (WA Mufti), tidak mengubah pesanan.

## Angka 0, angka tersalin & GERBANG VALID (WAJIB semua sistem: creator, ERP, ads; semua tabel, kartu, rekap, PDF, Excel, WA)
23. 0 hanya kalau platform benar-benar bilang 0. Data tidak ada / tidak diukur = "–" + alasan, tidak masuk rata-rata/ER/total.
    Tanda 0 palsu: views 0 tapi reach/likes > 0, HPP Rp0 karena belum diisi, kolom yang tidak diisi sumber.
24. Cek angka sama persis berulang antar baris (tanda tersalin): verifikasi per ID ke sumber sebelum dipakai.
25. GERBANG VALID: sebelum tampil ke tim/rekap/PDF/Excel/WA, data wajib lolos cek otomatis: cocok sumber ≤ 5% (sampel harian 10/platform), tidak ada 0 palsu,
    tidak tersalin, tidak dobel, total antar halaman sama, tanggal/akun/caption/produk/CC sesuai Master. Gagal → tidak ditampilkan ke tim, masuk daftar
    "Perlu dicek" admin + WA Mufti, perbaiki otomatis kalau bisa.
26. Semua modul (pesanan & omzet, resi & rekap packing, stok & HPP, free masker & sample, absensi & jadwal, iklan Meta/CPAS & dashboard ads,
    konten/kreator/clipper, rekap bulanan) punya cek otomatis vs sumber asli + masuk laporan harian 07:00 ke Mufti (/opt/montera-status/laporan-0700.php).
    Pelajaran 27/11: Pendataan IG Prepare 82 foto 2023–2024 tampil views 0 (Meta tidak mengukur views foto lama, reach > 0) → sekarang "–";
    likes 76 di 19 post 30/11/23 ternyata ASLI dari Meta (like_count & insights per media id sama-sama 76), bukan tersalin — tetap dicek per ID.
27. Tampilan GERBANG (semua halaman tim, PDF, Excel, WA): tiap angka punya tingkat ✅ valid / ⏳ tunggu (belum dicek, angka sementara) / ❌ gagal (beda dengan sumber setelah ditarik ulang, 0 palsu seperti HPP kosong).
    Tim: ❌ gagal → angka DISEMBUNYIKAN di server (bukan cuma CSS), tampil "⏳ sedang dicek"; ⏳ tunggu → angka abu-abu + "sedang dicek"; tanpa alasan teknis. Total/ringkasan yang memuat data gagal ikut ditahan; Excel ditahan.
    Admin (ERP role developer/super_admin; ads login admin@montera.id) melihat angka + alasan + tautan "Perlu dicek" (erp.skinlyfe.id/validasi_data/kesehatan).
    Satu logika: ERP application/models/Data_valid.php (tingkat, tahan(), untuk(), tanggal_gagal(), admin()); ads memakai gerbang_lib.php yang membaca model yang sama.
    Halaman operasional (Menu Label/rekap packing, Stok Keluar, toggle iklan) hanya DITANDAI, tidak disembunyikan, supaya kerja harian tidak berhenti.
    Pengecualian sadar: dashboard iklan ads (index.php/app.js) menyamarkan akun ❌ di browser (data per iklan tetap dikirim karena dipakai untuk on/off iklan); kartu ERP, Laba, CPAS, data.php, kreator.php ditahan di server.
    Data yang ditahan masuk laporan 07:00 (bagian "Gerbang — ditahan dari tim").
28. Produk iklan SELALU dari kode di naming — KODE di nama IKLAN menang (iklan → ad set → campaign; tanpa kode sama sekali → kata bebas urutan sama, keputusan Mufti 28/11) — TIDAK PERNAH dari akun iklan (akun bisa berisi campuran produk, mis. Prepare Selow 1129: LS, CM, TP, OFC/LVA).
    Segmen naming yang seluruhnya kode 1 produk (" - CM - ") menang atas kata bebas di keterangan ("pembelian 1 produk lipserum"); tanpa kode = "Belum ada kode produk"
    (daftar admin + saran, tidak pernah default LS); campaign jenis OFC/ALL/LVA/APPWEB tanpa kode = "Umum (multi produk)"; adset product set = Katalog (dipecah dari breakdown Meta).
    Satu logika: montera-ads produk_lib.php pl_teks/pl_produk = app.js productOfText/productOf (uji kesamaan JS=PHP). Total per akun tetap = Meta; hanya pembagian per produk.
    Pelajaran 28/11: "6 NOV - BOFU LVA - CM - OFC - pembelian 1 produk lipserum" (1129, Rp637.583) masuk LS karena LS urutan pertama config → sekarang CM.
    Bundle naming (1 segmen berisi 2+ kode, mis. "MS & TU", "LS+TP"): spend/omset/purchase dibagi RATA per produk (ERP tidak punya aturan proporsi harga untuk omzet bundle;
    bundle ERP = SKU sendiri), tampil di Excel Naming/Fix/Winning content sebagai beberapa baris "<produk> (bundle)"; total per naming & per akun tetap sama.
    Contoh: iklan "BC - 6.6 - B" di campaign "30 MEI - SHOPEE 6.6 - MS & TU" = Body Cream (bukan bundle); iklan "6.6 - image C" (tanpa kode) ikut bundle campaign.

## Khusus Ads Command Center (ads.prepareofficial.com)
- Angka harus SAMA dengan Ads Manager (Meta API); naming 1 produk per konten; uji tidak menarik Meta berulang (kuota & GET_LOCK berbagi dengan produksi).

## Audit 30 Nov 2026 (read-only, /root/audit-20261130/ads_validasi.php)
- 3 akun acak × (kemarin, 7 hari, bulan lalu) × level akun/campaign/iklan: bulan lalu identik dengan Meta (spend, impresi, klik, CTR, CPC, purchase, omset, ROAS); H-1 beda Rp14–88 & impresi 1–4 karena Meta masih menambah angka hari kemarin (purchase/omset sama) → H-1/H-2 bukan alarm, H-3 ketat.
- Waktu muat nyata (ukur-muat.jsonl, 28–30 Nov): p50 0,69 dtk, p90 1,68 dtk. Server tanpa cache: hari ini 31 ms, 7 hari 0,2 dtk, bulan lalu 0,66–1,65 dtk, 90 hari 1,7 dtk; dengan cache ±0.
- Produk iklan 7 hari: 2.026 iklan, 1 tanpa kode (jo&claire ORI, Selow 0984), 4 nomor konten iklan ≠ campaign, 8 naming dipakai 2 produk.

## TABEL WAJIB PAKAI KOMPONEN URUT BERSAMA (Mufti 02/12/2026, berlaku SELAMANYA, semua dashboard ERP / ads / creator)
- Satu komponen: tabel-urut.js (sumber /root/tabel-urut/tabel-urut.js, salinan IDENTIK di tiap proyek; tes /root/tabel-urut/tes-tabel-urut.js + tes browser malam).
- Header kolom bisa diklik seperti Meta Ads Manager: angka 1× ▼ tertinggi, 2× ▲ terendah, 3× kembali urutan awal; teks A–Z, Z–A, awal. Ikon ▼/▲ di kolom aktif, ⇅ samar di lainnya.
- Nilai kosong ("–", "—", belum diisi) SELALU paling bawah (naik & turun), tidak dianggap 0. Urutan stabil (data real-time tidak membuat baris loncat). Nomor "#" ikut urutan.
- Urut diterapkan SETELAH filter; export mengikuti urutan & filter yang tampil. Refresh halaman = urutan, filter & tanggal awal (tidak disimpan di localStorage/URL).
- Tabel HTML biasa: <table data-urut> (+ th data-urut-jenis="angka|teks|tanggal|tanpa", sel nomor data-urut-no, baris total data-urut-tetap). Tabel yang dibangun JS: TabelUrut.siklus/urut/ikon.
- Tabel BARU tanpa komponen ini = tidak boleh dipasang.

## HALAMAN ADS SELALU TAMPIL DARI DATA TERSIMPAN DULU, TARIK META DI BELAKANG (Mufti 07/12/2026, WAJIB SELAMANYA)
- Semua view (All ads, Winning ads, Winning content, Rekap harian, Montera AI, Cek data) membaca tabel tersimpan ins_* (api.php action=local, sebagian=1).
  Browser TIDAK PERNAH menarik live dari Meta untuk tanggal < H-3 (api.php rem_live: graph/multi /insights ditolak). Live dari browser hanya akun tanpa data
  tersimpan di rentang ≥ H-3, dibatasi 60 dtk (sisanya dicoba ulang di belakang, jadwalUlang).
- Akun yang tanggalnya belum tersimpan semua → angka tanggal yang ada + tanda "⏳ belum diperbarui" (kartu akun + header), tabel TIDAK ditahan;
  akun tanpa data sama sekali → kartu "belum diperbarui", tidak masuk total. Tanggal lama diisi lewat backfill server
  (php /opt/montera-ads/sync-insights.php range DARI SAMPAI [--acc=ID]), bukan browser.
- Rentang yang pernah dibuka di tab itu langsung tampil dari simpanan (tanpa skeleton), lalu diperbarui di tempat ("Data terakhir diperbarui HH:MM").
- Tombol refresh = hanya hari ini + kemarin (atribusi 7 hari diperbarui cron recent/pekan). Tarik ulang data lama hanya dari tab 🔍 Cek data (maks 62 hari, di server).
- Rentang panjang: ringkasan BULANAN ins_ad_bulan / ins_campaign_bulan (tools/ringkas-bulan.php, cron montera-ads-ringkas tiap 15 mnt) dipakai HANYA untuk bulan
  penuh yang versinya = versi ins_cover saat itu (jumlah tanggal + jam tarik); selain itu tabel harian → angka SELALU = SUM harian (diuji 0 selisih).
  Server cache per rentang (kunci = jam tarik terakhir, v4); pemanas cache tools/hangatkan-cache.php = salinan blok local api.php (ubah api.php = salin ulang).
- Tabel: 50 baris dulu, sisanya saat di-scroll (All ads, Winning ads, Winning content).
- Excel dari data tersimpan tanpa browser: php tools/winning-content-xlsx.php DARI SAMPAI FILE.xlsx (Total + per bulan); tautan unduh sementara
  (hanya user login, kedaluwarsa): php tools/buat-tautan-unduh.php FILE "Nama.xlsx" 24 → unduh.php?k=… (file di /var/lib/montera-ads/unduh).
- Pelajaran 07/12: Winning content 1 Agu–6 Des macet "Mengulang akun… 8/17 (3332 dtk)" (Kak Demmy 11:42) — data tersimpan baru mulai 1 Sep (0082 1 Okt) → 43 akun
  ditarik live dari browser 128 hari, 17 akun besar gagal → diulang per akun per hari. Agustus + Sep 0082 di-backfill 13:27–13:45 (0 gagal).
  Tes: /root/tes-ads/tes-ads-cepat.js (jsdom, A lama vs B baru, 19 cek). Rollback /root/rollback-ads-cepat-20261207.sh.
- WINNING CONTENT = META (Mufti 07/12/2026, lapor Natdil "stitch 01D"): 1 baris = NAMA IKLAN persis (huruf besar/kecil & "- Copy" diabaikan) dari SEMUA akun, per PRODUK
  — bukan per creative, bukan "mengandung" ("stitch 01D", "stitch 01D B2", "stitch 01D - tofu" = 3 baris). Setara Ads Manager: semua akun, tab Ads, filter nama = persis,
  7-day click/1-day view, Purchases with shared items. Penjelasan di kaki tabel Winning content (KONTEN_CARA) + sheet "Cara baca" & "Rincian per iklan" (ID iklan) di Excel.
  Baris yang spend 0 TAPI ada purchase/value (sisa katalog "Katalog (produk tidak dirinci Meta)") WAJIB ikut — dulu dibuang (filter spend > 0):
  7 hari hilang 51 purchase / Rp3,35 jt, Sep–Nov 172 / Rp11,25 jt; stitch 01D kurang 23 / Rp1.495.420 (iklan katalog 120253847930010255 Selow 0984).
  Cek 07/12: 33 iklan "stitch 01D*" di 4 akun (HK4, 0984, 0110, 0122) DB = Meta per ad_id; stitch 01D persis = Rp36.168.516 / 3.159 / Rp206.052.811 = Meta;
  5 konten teratas Excel = Meta. Angka laporan Natdil (Rp8.727.553 / 487 / Rp31.591.389) tidak cocok dengan rentang/akun mana pun di data → bukan dari Excel tools
  (belum pernah diunduh tim) — kemungkinan export dashboard saat data 1 Agu–6 Des belum lengkap (sebelum backfill 13:45). Rollback /root/rollback-ads-konten-20261207.sh.

## PENGAMAN PERMANEN ANGKA ADS = META (Mufti 07/12/2026, WAJIB SELAMANYA — semua halaman & export)
1. tools/cocok-meta.php = SATU pengecek: DB vs Meta API per AKUN per HARI untuk spend, purchase, purchase value (7-day click / 1-day view, purchase "with shared items"),
   di 2 level: total akun (ins_account, aturan sheet metrics_akun) DAN jumlah level iklan (SUM ins_ad = dasar tabel iklan/Winning content/Excel).
   Permintaan & rumus Meta = fungsi sync-insights.php itu sendiri (dimuat dari file — ubah sync = pengecek ikut). Sama = spend & value dibulatkan rupiah, purchase persis.
   Cron /etc/cron.d/montera-ads-cocok: 02:00 "malam" = 7 hari terakhir + 1 bulan acak dalam 90 hari; 06:20 tarik ulang H-3..H-1 lalu cek (tanpa WA);
   selain itu sync recent tiap 30 mnt (3 hari) & pekan 03:17 (8 hari) tetap jalan.
   Beda → tarik ulang hari itu (sync-insights range --acc) → cek ulang → masih beda = status 'beda' di ins_cocok → dashboard "⚠ belum cocok Meta" + 1 WA Mufti
   (kode gerbang-malam-gagal-YYYYMMDD-ads-meta; gerbang WA maks 1/tanggal). Tanggal belum tersimpan = 'belum', Meta tak terbaca = 'galat'.
   H-1/H-2 yang masih beda sesudah tarik ulang = 'belum' (⏳ "Meta masih menambah angka", TANPA WA) — dicek ketat lagi malam berikutnya (jendela 7 hari); H-3 ke belakang ketat.
2. Dashboard: status di samping kotak akun (api action=cocok): "✅ cocok Meta, dicek HH:MM" / "⏳ data belum lengkap (akun, tanggal)" / "⚠ belum cocok Meta (akun, tanggal)";
   catatan per kartu akun; hari ini selalu "angka sementara".
3. Excel: status + jam export di baris ke-2 SETIAP sheet (browser & tools/winning-content-xlsx.php). Rentang belum lengkap / belum cocok → export browser = konfirmasi PERINGATAN BESAR;
   Excel CLI DITOLAK (exit 3) kecuali --paksa (lalu "⚠⚠ ANGKA BELUM FINAL" merah besar di setiap sheet).
4. TIDAK ADA baris yang dibuang karena spend 0 / status iklan (ditolak, diarsip, dihapus) / akun bermasalah: sinkron level iklan tanpa filter status; Winning content & Excel
   menyimpan baris spend 0 yang ada purchase/value; akun tanpa akses tetap tampil dari data tersimpan. Gerbang malam: /root/tes-ads/jalankan-angka.sh (gerbang-malam.sh, F;
   gagal = WA ringkas TANPA rollback): cek statis + Excel bulan lalu = SUM ins_ad + jsdom (Winning content/Rekap harian = DB, semua iklan & akun termuat).
   Rollback otomatis ADS ke 02/12 di gerbang-malam.sh DIMATIKAN 07/12 (akan menimpa perubahan 04/12 & 07/12).
5. Tab 🔍 Cek data: tabel kecocokan per akun per hari (hijau cocok · merah beda · abu belum tersimpan · oranye galat · putih belum dicek, rentang ≤ 62 hari),
   klik sel / tombol "⟳ Tarik ulang" = api tarik_ulang (sync-insights range ≤ 31 hari --acc lalu cocok-meta --tanpa-ulang --tanpa-wa, di server).
   Rollback: /root/rollback-ads-cocok-20261207.sh.
   Cek pertama 07/12 (16:33–17:12, 8 Sep–6 Des = 90 hari × 43 akun = 3.870 akun-hari, level akun & jumlah level iklan): 3.860 cocok langsung, 10 diperbaiki otomatis
   (semua 6 Des = H-1, spend beda Rp2–109 karena Meta masih menambah; purchase & value sama), 0 tetap beda, 0 galat → 3.870/3.870 cocok Meta.

## Data.php pasca domain down (Mufti 11/12/2026)
- Baris tanggal yang ditahan gerbang WAJIB menampilkan alasan singkat (gb_alasan_tanggal); total & ringkasan bulan tetap tampil tanpa tanggal itu + catatan "tidak termasuk …".
- Cost Shopee = 1 angka = total "Biaya" dashboard Iklan Shopee SC (semua jenis iklan termasuk LIVE & Banner, bukan cuma Produk+Toko+) = isian tim; API 2036695 (Produk+Toko+ saja, berkas shopee-ads-api.json) hanya pengisi tanggal kosong. Sama dengan Laporan ERP & Run Rate. Tanpa teks "isian tim".
- validasi-harian.php: Cost Shopee isian tim ≠ API = info pembanding, BUKAN selisih (dulu membuat 08 Des "sedang dicek"). Rincian di ERP CLAUDE.md aturan 110g.
- Cost Shopee Ads = Produk + Toko+ + Banner Max + Banner Halaman Pencarian + Live (cek SC 08/12 Prepare Rp8.075.771). Input Shopee: Produk+Toko+ otomatis dari API, tim isi Biaya Live & Biaya Banner → Cost total ke sheet; unggah "Download Data" = cadangan. Validasi cek_cost_shopee.php 10:00/14:00 → lonceng kalau beda > Rp1.000.
