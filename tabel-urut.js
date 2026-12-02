/* [tabel-urut 02 Des 2026, Mufti] KOMPONEN URUT TABEL BERSAMA — ads.prepareofficial.com, ERP (erp.skinlyfe.id), creator.skinlyfe.id. SATU file, isi SAMA di 3 proyek
   (sumber: /root/tabel-urut/tabel-urut.js; tes: /root/tabel-urut/tes-tabel-urut.js). Aturan seperti Meta Ads Manager:
   - klik 1× kolom angka → ▼ tertinggi ke terendah; klik 2× → ▲ terendah ke tertinggi; klik 3× → kembali urutan awal. Kolom teks: A–Z, Z–A, awal.
   - nilai kosong ("–", "—", "-", "", "belum diisi") SELALU paling bawah (naik maupun turun), tidak dianggap 0.
   - urutan stabil (nilai sama → urutan awal), jadi saat data diperbarui baris tidak loncat acak.
   - ikon ▼/▲ di kolom aktif, ⇅ samar di kolom lain; nomor "#" (sel [data-urut-no]) mengikuti hasil urutan.
   - refresh halaman = urutan awal (TIDAK disimpan di localStorage / URL).
   Pakai di tabel HTML biasa: <table data-urut> … <th data-urut-jenis="angka|teks|tanggal|tanpa"> (opsional; tanpa = otomatis dari isi sel).
   Tabel yang dibangun ulang oleh JS halaman (tbody diganti) otomatis diurutkan lagi sesuai kolom aktif. */
(function (root) {
  'use strict';
  var KOSONG = /^\s*(?:—|–|-|−|n\/a|belum diisi|tidak ada|⏳.*|sedang dicek.*)?\s*$/i;

  /** teks sel → angka (Rp 1.234.567 · 12,5% · 1,2 JT · 605,3rb · 3.4K · -8 · 1.234,56) | NULL kalau kosong/bukan angka */
  function angka(t) {
    if (t === null || t === undefined) return null;
    if (typeof t === 'number') return isFinite(t) ? t : null;
    var s = String(t).replace(/ /g, ' ').trim();
    if (KOSONG.test(s)) return null;
    var m = s.replace(/^rp\.?\s*/i, '').replace(/\s+/g, '').match(/^([+\-−]?)([\d.,]+)(%|jt|juta|rb|ribu|k|m|b|x)?$/i);
    if (!m) return null;
    var n = m[2], v;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(n)) v = parseFloat(n.replace(/\./g, '').replace(',', '.'));   // Indonesia: 1.234.567 · 1.234,56 · 11.091
    else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) v = parseFloat(n.replace(/,/g, ''));                // Inggris: 1,234,567 · 1,234.56
    else v = parseFloat(n.replace(',', '.'));                                                            // desimal: 12,5 · 2.05 · 3.4
    if (!isFinite(v)) return null;
    var sf = (m[3] || '').toLowerCase();
    if (sf === 'jt' || sf === 'juta' || sf === 'm') v *= 1e6; else if (sf === 'rb' || sf === 'ribu' || sf === 'k') v *= 1e3; else if (sf === 'b') v *= 1e9;
    return (m[1] === '-' || m[1] === '\u2212') ? -v : v;
  }
  function tanggal(t) {
    var s = String(t || '').trim(); if (KOSONG.test(s)) return null;
    var m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (m) { var y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return Date.UTC(y, +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)); }
    var d = Date.parse(s); return isNaN(d) ? null : d;
  }
  /** keadaan urut: { k: kolom | null, dir: -1 turun / 1 naik, n: 0 awal / 1 klik pertama / 2 klik kedua } */
  function siklus(st, k, teks, awal) {
    awal = awal || { k: null, dir: -1 };
    if (st && st.k === k && st.n === 1) return { k: k, dir: -st.dir, n: 2 };
    if (st && st.k === k && st.n === 2) return { k: awal.k, dir: awal.dir, n: 0 };
    return { k: k, dir: teks ? 1 : -1, n: 1 };
  }
  function kosong(v) { return v === null || v === undefined || v === '' || (typeof v === 'number' && !isFinite(v)); }
  /** pembanding: kosong selalu terakhir; nilai sama → urutan awal (ia, ib) */
  function banding(va, vb, dir, ia, ib) {
    var ka = kosong(va), kb = kosong(vb);
    if (ka || kb) return ka && kb ? ia - ib : (ka ? 1 : -1);
    var d = typeof va === 'string' || typeof vb === 'string'
      ? String(va).localeCompare(String(vb), 'id', { numeric: true, sensitivity: 'base' }) : va - vb;
    return d ? d * dir : ia - ib;
  }
  /** urutkan salinan daftar: nilai(baris) → angka/teks/null; posisi awal = indeks di daftar masukan */
  function urut(daftar, nilai, dir) {
    return daftar.map(function (b, i) { return { b: b, v: nilai(b), i: i }; })
      .sort(function (x, y) { return banding(x.v, y.v, dir, x.i, y.i); }).map(function (x) { return x.b; });
  }
  function ikon(st, k) { return st && st.n && st.k === k ? (st.dir < 0 ? '▼' : '▲') : '⇅'; }
  function judulAria(st, k) { return st && st.n && st.k === k ? (st.dir < 0 ? 'descending' : 'ascending') : 'none'; }

  /* ---------- penambah untuk <table data-urut> (HTML biasa) ---------- */
  var GAYA = 'th[data-urut-k]{cursor:pointer;user-select:none;white-space:nowrap}th[data-urut-k]:focus-visible{outline:2px solid #2563eb;outline-offset:-2px}'
    + 'th[data-urut-k] .tu-i{display:inline-block;margin-left:4px;font-size:.8em;opacity:.35}th[data-urut-k][aria-sort=ascending] .tu-i,th[data-urut-k][aria-sort=descending] .tu-i{opacity:1}';
  function gaya(doc) { if (doc.getElementById('tabelUrutGaya')) return; var s = doc.createElement('style'); s.id = 'tabelUrutGaya'; s.textContent = GAYA; (doc.head || doc.documentElement).appendChild(s); }
  function teksSel(tr, ci) { var c = tr.cells[ci]; if (!c) return ''; var x = c.getAttribute('data-urut-nilai'); return x !== null ? x : (c.textContent || '').trim(); }
  function jenisKolom(tb, ci, th) {
    var j = th.getAttribute('data-urut-jenis'); if (j) return j;
    var n = 0, a = 0, t = 0; Array.prototype.slice.call(tb.rows, 0, 30).forEach(function (tr) { var s = teksSel(tr, ci); if (KOSONG.test(s)) return; n++; if (angka(s) !== null) a++; else if (tanggal(s) !== null) t++; });
    return n && a / n >= 0.6 ? 'angka' : (n && t / n >= 0.6 ? 'tanggal' : 'teks');
  }
  function pasang(tabel) {
    if (tabel.__tu) return tabel.__tu; var doc = tabel.ownerDocument; gaya(doc);
    var thead = tabel.tHead, tb = tabel.tBodies[0]; if (!thead || !tb) return null;
    var baris = thead.rows[thead.rows.length - 1], st = { k: null, dir: -1, n: 0 }, sibuk = false;
    var tu = { tabel: tabel, keadaan: function () { return st; } };
    function tandaiAwal() { Array.prototype.forEach.call(tb.rows, function (tr, i) { if (!tr.hasAttribute('data-urut-awal')) tr.setAttribute('data-urut-awal', i); }); }
    function terapkan() {
      sibuk = true;
      var rows = Array.prototype.slice.call(tb.rows).filter(function (tr) { return !tr.hasAttribute('data-urut-tetap'); });   // baris total/kosong ditandai data-urut-tetap
      var tetap = Array.prototype.slice.call(tb.rows).filter(function (tr) { return tr.hasAttribute('data-urut-tetap'); });
      var awal = function (tr) { return +tr.getAttribute('data-urut-awal'); };
      var hasil;
      if (!st.n || st.k === null) hasil = rows.slice().sort(function (a, b) { return awal(a) - awal(b); });
      else { var th = baris.cells[st.k], j = th.__tuJenis || (th.__tuJenis = jenisKolom(tb, st.k, th));
        var nil = j === 'angka' ? function (tr) { return angka(teksSel(tr, st.k)); } : j === 'tanggal' ? function (tr) { return tanggal(teksSel(tr, st.k)); }
          : function (tr) { var s = teksSel(tr, st.k); return KOSONG.test(s) ? null : s; };
        hasil = rows.map(function (tr) { return { tr: tr, v: nil(tr), i: awal(tr) }; }).sort(function (x, y) { return banding(x.v, y.v, st.dir, x.i, y.i); }).map(function (x) { return x.tr; }); }
      hasil.concat(tetap).forEach(function (tr) { tb.appendChild(tr); });
      var no = 0; hasil.forEach(function (tr) { var c = tr.querySelector('[data-urut-no]'); if (c) c.textContent = ++no; });
      Array.prototype.forEach.call(baris.cells, function (th, ci) { if (!th.hasAttribute('data-urut-k')) return; var i = th.querySelector('.tu-i'); if (i) i.textContent = ikon(st, ci); th.setAttribute('aria-sort', judulAria(st, ci)); });
      setTimeout(function () { sibuk = false; }, 0);
    }
    Array.prototype.forEach.call(baris.cells, function (th, ci) {
      if (th.getAttribute('data-urut-jenis') === 'tanpa' || th.colSpan > 1) return;
      th.setAttribute('data-urut-k', ci); th.setAttribute('tabindex', '0'); th.setAttribute('role', 'columnheader'); th.setAttribute('aria-sort', 'none');
      var i = doc.createElement('span'); i.className = 'tu-i'; i.setAttribute('aria-hidden', 'true'); i.textContent = '⇅'; th.appendChild(i);
      var klik = function () { var j = th.__tuJenis || (th.__tuJenis = jenisKolom(tb, ci, th)); st = siklus(st, ci, j === 'teks', { k: null, dir: -1 }); terapkan(); };
      th.addEventListener('click', klik); th.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); klik(); } });
    });
    tandaiAwal();
    // tbody diganti / baris diperbarui oleh JS halaman (data real-time) → posisi awal dicatat ulang, urutan aktif dipasang lagi
    if (typeof MutationObserver !== 'undefined') new MutationObserver(function () { if (sibuk) return; Array.prototype.forEach.call(tb.rows, function (tr, i) { tr.setAttribute('data-urut-awal', i); });
      Array.prototype.forEach.call(baris.cells, function (th) { th.__tuJenis = null; }); if (st.n) terapkan(); }).observe(tb, { childList: true });
    tu.urut = function (ci, dir) { st = { k: ci, dir: dir, n: dir < 0 ? 1 : 2 }; terapkan(); }; tu.reset = function () { st = { k: null, dir: -1, n: 0 }; terapkan(); };
    tabel.__tu = tu; return tu;
  }
  function pasangSemua(akar) { akar = akar || (typeof document !== 'undefined' ? document : null); if (!akar) return; Array.prototype.forEach.call(akar.querySelectorAll('table[data-urut]'), pasang); }
  var TU = { angka: angka, tanggal: tanggal, siklus: siklus, banding: banding, urut: urut, ikon: ikon, judulAria: judulAria, kosong: kosong, pasang: pasang, pasangSemua: pasangSemua, KOSONG: KOSONG };
  if (typeof module !== 'undefined' && module.exports) module.exports = TU;
  if (root) {
    root.TabelUrut = TU;
    if (root.document) {
      var mulai = function () { pasangSemua(root.document);
        if (typeof MutationObserver !== 'undefined') new MutationObserver(function (ms) { ms.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) { if (n.nodeType !== 1) return; if (n.matches && n.matches('table[data-urut]')) pasang(n); else if (n.querySelectorAll) pasangSemua(n); }); }); })
          .observe(root.document.documentElement, { childList: true, subtree: true }); };
      if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', mulai); else mulai();
    }
  }
})(typeof window !== 'undefined' ? window : null);
