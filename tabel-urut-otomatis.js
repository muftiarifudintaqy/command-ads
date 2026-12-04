/* [urut-semua 04 Des 2026, Mufti] PENEMPEL OTOMATIS komponen urut (tabel-urut.js) ke SEMUA tabel berangka — ERP, ADS, creator (salinan IDENTIK di tiap proyek).
   Klik 1× tertinggi, 2× terendah, 3× urutan awal; refresh = urutan awal; nilai kosong ("–") selalu di bawah.
   Dilewati: tabel DataTables, tabel yang sudah punya pengurut sendiri (th[data-sort], mis. tabel utama ADS), data-urut-tidak, tanpa thead/tbody, < 2 baris,
   tabel di dalam dialog konfirmasi. Baris TOTAL / Jumlah / Grand Total / Rata-rata di tbody tetap di bawah (data-urut-tetap), kolom header berisi
   input/tombol/kosong/colspan tidak diurut. Butuh window.TabelUrut (tabel-urut.js dimuat lebih dulu). */
(function () {
  if (typeof window === 'undefined' || window.__tuOtomatis) return; window.__tuOtomatis = true;
  var TOTAL = /^\s*(grand\s*)?(total|jumlah|sub\s*total|rata[- ]?rata|average|summary|ringkasan)\b/i;
  function cocok(t) {
    if (t.__tu || t.hasAttribute('data-urut-tidak') || !t.tHead || !t.tBodies[0] || t.tBodies[0].rows.length < 2) return false;
    if (/\bdataTable\b/.test(t.className) || t.closest('.dataTables_wrapper, .swal2-container, .modal-header')) return false;
    if (t.querySelector('thead th[data-sort], thead th[data-urut-sendiri]')) return false;
    return true;
  }
  function siapkan(t) {
    var hr = t.tHead.rows[t.tHead.rows.length - 1]; if (!hr) return;
    Array.prototype.forEach.call(hr.cells, function (th) {
      if (!th.hasAttribute('data-urut-jenis') && (th.querySelector('input,button,select') || th.colSpan > 1 || !th.textContent.trim())) th.setAttribute('data-urut-jenis', 'tanpa');
    });
    try { window.TabelUrut.pasang(t); } catch (e) {}
  }
  function tandaTotal(t) { if (!t.tBodies[0]) return; Array.prototype.forEach.call(t.tBodies[0].rows, function (tr) { var c0 = tr.cells[0] ? tr.cells[0].textContent : '', c1 = tr.cells[1] ? tr.cells[1].textContent : '';
    if (!tr.hasAttribute('data-urut-tetap') && (TOTAL.test(c0) || (/^\s*#?\d*\s*$/.test(c0) && TOTAL.test(c1)))) tr.setAttribute('data-urut-tetap', ''); }); }
  function sapu() { if (!window.TabelUrut) return; Array.prototype.forEach.call(document.querySelectorAll('table'), function (t) { if (t.__tu) tandaTotal(t); else if (cocok(t)) { tandaTotal(t); siapkan(t); } }); }
  function mulai() { sapu(); var tunda = null; if (window.MutationObserver) new MutationObserver(function () { clearTimeout(tunda); tunda = setTimeout(sapu, 350); }).observe(document.documentElement, { childList: true, subtree: true }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mulai); else mulai();
})();
