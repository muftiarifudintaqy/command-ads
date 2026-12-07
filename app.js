/* =========================================================
   ADS COMMAND v0.5 — LIVE Meta Marketing API
   Token & akun: config.js
   Logika angka = script sheet CPAS:
     - Purchase/value/ATC: catalog_segment_* ("with shared items"), fallback actions
     - Atribusi 7d_click + 1d_view
     - Total per akun: spend dari level campaign (ACTIVE+PAUSED),
       konversi dari level akun (sudah di-dedup Meta → sama dengan Ads Manager)
   ========================================================= */

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const CFG = window.ADS_CONFIG;
let TARGET = Object.assign({ roas: 1.5, cpa: 45000, ctr: 1.2 }, store.get("ac_target", {}));

// ---------- TANGGAL ----------
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseD = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
const daysIn = (a, b) => { const o = []; for (let s = a; s <= b; s = addDays(s, 1)) o.push(s); return o; };
const fmtD = s => parseD(s).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
const fmtNum = s => { const d = parseD(s); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
const fmtDay = s => parseD(s).toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" });
const WIB = "Asia/Jakarta";   // [jam-wib 16 Nov] semua tampilan jam = WIB, tidak ikut zona waktu browser
const hhmm = d => d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: WIB });
const tglWIB = d => d.toLocaleDateString("id-ID", { timeZone: WIB });
const ymdWIB = d => new Intl.DateTimeFormat("en-CA", { timeZone: WIB, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);   // [tanggal-wib 16 Nov] "hari ini" = tanggal WIB, tidak ikut browser
const NOW = new Date();
let TODAY = ymdWIB(NOW);
const PRESET = {
  today: ["Hari Ini", () => [TODAY, TODAY]],
  yesterday: ["Kemarin", () => { const y = addDays(TODAY, -1); return [y, y]; }],
  last7: ["7 Hari Terakhir", () => [addDays(TODAY, -6), TODAY]],
  last30: ["30 Hari Terakhir", () => [addDays(TODAY, -29), TODAY]],
  month: ["Bulan Ini", () => [TODAY.slice(0, 8) + "01", TODAY]],
  lastmonth: ["Bulan Lalu", () => { const t = parseD(TODAY); return [ymd(new Date(t.getFullYear(), t.getMonth() - 1, 1)), ymd(new Date(t.getFullYear(), t.getMonth(), 0))]; }]
};

// ---------- STATE ----------
const S = {
  preset: "today", from: TODAY, to: TODAY,
  level: "campaign", view: "all", brand: "all", pf: "all", acc: null, q: "", accQ: "",
  aiFilter: null, sort: { k: "spend", dir: -1, n: 0 }, sel: new Set(), lastSync: null,   // [urut 02 Des] n: 0 awal, 1 klik ▼, 2 klik ▲ (TIDAK disimpan → refresh = awal)
  panel: null, loading: "", busy: false,
  multi: new Set()   // akun yang dicentang (bisa lebih dari 1) → data, total & download ikut akun-akun ini
};
let RANGE = [TODAY];

// ---------- DATA ----------
const ACCOUNTS = CFG.accounts.map(a => ({
  id: a.id.replace(/^act_/, ""), act: a.id.startsWith("act_") ? a.id : "act_" + a.id, name: a.name, pf: a.group, tokenKey: a.token,
  prodDefault: a.product || "",   // [19 Nov] TIDAK dipakai lagi untuk produk iklan (produk per iklan dari nama campaign/ad set/iklan, lihat productOf)
  // [30 Okt] brand dari config 'brand' (Prepare/Skinlyfe); token portfolio (glowingCantik, glowyGlow, marketBeauty, selowSkinlyfe) BUKAN brand
  brand: a.brand || (a.token.charAt(0).toUpperCase() + a.token.slice(1)),
  currency: "IDR", campaigns: [], ads: [], days: {}, daysAll: {}, daysCamp: {}, err: null, loaded: false, maps: null, raw: null, structAt: 0,
  spendSrc: (CFG.spendSource || { prepare: "account", skinlyfe: "campaign" })[String(a.brand || a.token).toLowerCase()] || "account"
}));
let CAMPAIGNS = [], ADSETS = [], ADS = [], BY_ID = new Map();
// PRODUK: ditentukan otomatis dari link Shopee iklan, lalu kode di nama campaign/ad set/iklan (mis. "- LS -", "- LF -").
// Daftar & kata kuncinya bisa diubah di config.php → 'products'.
const PRODUCTS = (CFG.products && CFG.products.length ? CFG.products : [
  { label: "LS", match: ["ls", "lipseed", "lip seed", "lip serum", "lipserum", "lip oil"] },
  { label: "Leafit", match: ["lf", "leafit"] },
  { label: "NS", match: ["ns"] },
  { label: "UA", match: ["ua"] },
  { label: "Eyecream", match: ["eyecream", "eye cream"] },
  { label: "Footspray", match: ["footspray", "foot spray", "fs", "footdeo", "footdeodorant", "foot deodorant", "deodorant", "foot care", "bau kaki"] },
  { label: "Mouth Spray", match: ["mouth spray", "mouthspray", "ms"] }
]).map(p => ({ label: p.label, brand: p.brand || "", keys: (p.match || []).map(k => " " + String(k).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " "),
  cap: (p.caption || []).map(k => " " + String(k).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ") }));
// [bundle 28 Nov, Mufti] segmen naming 2+ kode produk ("MS & TU") = bundle: dibagi RATA per produk (ERP tidak punya aturan proporsi harga), ditandai "(bundle)"
const BUNDLE_SFX = " (bundle)", bundleIsi = p => p && p.endsWith(BUNDLE_SFX) ? p.slice(0, -BUNDLE_SFX.length).split(" + ") : null;
const prodTampil = x => x.prod + (x.bundle ? BUNDLE_SFX : "");
function productOfText(t) { return kodeOfText(t) || bebasOfText(t); }   /* = produk_lib.php pl_teks */
function kodeOfText(t) {   /* [segmen-kode 28 Nov] = pl_kode: segmen naming yang seluruhnya kode produk (2+ = bundle); "" kalau tidak ada */
  if (!t) return "";
  for (const seg of String(t).split(/\s+-\s+|\s*\|\s*/)) {
    const s = seg.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); if (!s) continue;
    const hit = new Set(); PRODUCTS.forEach(p => p.keys.forEach(k => { if (k.trim() === s) hit.add(p.label); }));
    if (!hit.size) { let ok = true; for (const w of s.split(" ")) { let f = false; PRODUCTS.forEach(p => p.keys.forEach(k => { if (k.trim() === w) { hit.add(p.label); f = true; } })); if (!f) { ok = false; break; } } if (!ok) hit.clear(); }
    if (hit.size === 1) return [...hit][0];
    if (hit.size > 1) return PRODUCTS.filter(p => hit.has(p.label)).map(p => p.label).join(" + ") + BUNDLE_SFX;   /* [bundle 28 Nov] = produk_lib.php */
  }
  return "";
}
function bebasOfText(t) {   /* = pl_bebas: kata pertama yang cocok menurut urutan config */
  if (!t) return "";
  const x = " " + String(t).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  for (const p of PRODUCTS) if (p.keys.some(k => k.trim() && x.includes(k))) return p.label;
  return "";
}
const PRODC = new Map();
// [naming-produk 19 Nov, Mufti] PRODUK PER IKLAN: [28 Nov] KODE di nama IKLAN → AD SET → CAMPAIGN, lalu kata bebas urutan sama; tidak ketemu = "Belum ada kode produk".
// TIDAK memakai produk mayoritas / spend terbesar / default akun / link (sama dengan produk_lib.php pl_produk di server).
const PROD_BELUM = "Belum ada kode produk", PROD_KATALOG = "Katalog (multi produk)", PROD_UMUM = "Umum (multi produk)", PROD_KATALOG_SISA = "Katalog (produk tidak dirinci Meta)";
// [19 Nov, Mufti] jenis campaign (bukan produk): tanpa kode produk di ad set/iklan = "Umum (multi produk)" (= produk_lib.php PL_JENIS)
const JENIS_CAMPAIGN = /(^|[^a-z0-9])(ofc|official|all|all app|lva|live ads|appweb|winning ads|int jawa|smt)([^a-z0-9]|$)/i;
function productOf(ad) {   // produk 1 iklan ("" = belum diketahui); tanpa kode tapi adset promosi product set katalog = "Katalog (multi produk)"
  if (PRODC.has(ad.id)) return PRODC.get(ad.id);
  /* [urutan 28 Nov, Mufti] = pl_produk: KODE di nama iklan menang (iklan → ad set → campaign), lalu kata bebas dengan urutan sama */
  const r = kodeOfText(ad.name) || kodeOfText(ad.adset?.name) || kodeOfText(ad.camp?.name) || bebasOfText(ad.name) || bebasOfText(ad.adset?.name) || bebasOfText(ad.camp?.name)
    || (JENIS_CAMPAIGN.test(ad.camp?.name || "") ? PROD_UMUM : "") || (ad.adset?.ps ? PROD_KATALOG : "");
  PRODC.set(ad.id, r); return r;
}
const prodOfAd = ad => productOf(ad) || PROD_BELUM;
// [katalog-produk 19 Nov, Mufti] iklan "Katalog (multi produk)" dengan breakdown produk Meta → potongan per produk; sisa tetap Katalog; total sama
// (spend/purchase/value dari breakdown, kolom lain menurut porsi spend; breakdown > total → diskalakan ke total)
function potongIklan(a) {
  const full = AM.get(a.id) || derive(zero()), prod = prodOfAd(a);
  const bi = bundleIsi(prod);
  if (bi) return bi.map((p, i) => { const z = zero(); Object.keys(z).forEach(k => z[k] = (full[k] || 0) / bi.length); z.n = i === 0 ? 1 : 0; return { prod: p, m: derive(z), bundle: true }; });   // [bundle 28 Nov] bagi rata
  if (prod !== PROD_KATALOG || !a.pp?.length) return [{ prod, m: full }];
  const K = [["spend", 1], ["purch", 2], ["value", 3]], jml = { spend: 0, purch: 0, value: 0 };
  a.pp.forEach(x => K.forEach(([k, i]) => jml[k] += x[i]));
  const sk = {}; K.forEach(([k]) => sk[k] = jml[k] > full[k] && jml[k] > 0 ? full[k] / jml[k] : 1);
  const IKUT = ["impr", "clicks", "atc", "vc", "v3", "thru", "fImpr"], out = new Map(), pakai = { spend: 0, purch: 0, value: 0 };
  a.pp.forEach(x => {
    const m = out.get(x[0]) || zero(); const porsi = full.spend ? x[1] * sk.spend / full.spend : 0;
    K.forEach(([k, i]) => { m[k] += x[i] * sk[k]; pakai[k] += x[i] * sk[k]; });
    IKUT.forEach(k => m[k] += (full[k] || 0) * porsi); out.set(x[0], m);
  });
  const r = zero(); K.forEach(([k]) => r[k] = full[k] - pakai[k]);
  const porsiR = full.spend ? r.spend / full.spend : (a.pp.length ? 0 : 1); IKUT.forEach(k => r[k] = (full[k] || 0) * porsiR);
  if (Math.abs(r.spend) >= 0.5 || Math.abs(r.purch) >= 0.5 || Math.abs(r.value) >= 0.5) { const k0 = out.get(PROD_KATALOG_SISA); if (k0) Object.keys(r).forEach(k => k0[k] += r[k]); else out.set(PROD_KATALOG_SISA, r); }   // sisa yang tidak dirinci Meta
  return [...out].map(([p, m], i) => { m.n = i === 0 ? 1 : 0; return { prod: p, m: derive(m) }; });
}
const productsOfEnt = e => [...new Set((e.level === "ad" ? [e] : adsIn(e)).flatMap(a => a.pp?.length && prodOfAd(a) === PROD_KATALOG ? [PROD_KATALOG_SISA, ...a.pp.map(x => x[0])] : (bundleIsi(productOf(a)) || [productOf(a)])).filter(Boolean))];   // [bundle 28 Nov] bundle → produk-produknya
const prodLabel = e => productsOfEnt(e).join(", ") || PROD_BELUM;
const sameContent = (a, b) => a.ck === b.ck && productOf(a) === productOf(b);   // konten sama = nama iklan sama DAN produk sama

// [naming-produk 19 Nov] PRODUK per NAMING dihapus: produk ditentukan per iklan (productOf) dan kunci gabung = naming + produk (namingGroups).
const adSpend = a => AM.get(a.id)?.spend || 0;
function rebuild() {
  PRODC.clear();
  CAMPAIGNS = ACCOUNTS.flatMap(a => a.campaigns.filter(c => c.ads.length));
  ADSETS = CAMPAIGNS.flatMap(c => c.adsets.filter(s => s.ads.length));
  ADS = ACCOUNTS.flatMap(a => a.ads);
  BY_ID = new Map([...CAMPAIGNS, ...ADSETS, ...ADS].map(e => [e.id, e]));
}

// =========================================================
// META API
// =========================================================
const ZERO_DEC = ["IDR", "JPY", "KRW", "VND", "CLP", "COP", "CRC", "HUF", "ISK", "PYG", "TWD", "UGX"];
const AD_ST = ["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "PENDING_REVIEW", "DISAPPROVED", "WITH_ISSUES", "IN_PROCESS", "PREAPPROVED"];
const LIVE_AD_ST = ["ACTIVE", "PENDING_REVIEW", "DISAPPROVED", "WITH_ISSUES", "IN_PROCESS", "PREAPPROVED"];
const CONV_FIELDS = "actions,action_values,catalog_segment_actions,catalog_segment_value,video_thruplay_watched_actions";
const CAMP_FILTER = [{ field: "campaign.effective_status", operator: "IN", value: ["ACTIVE", "PAUSED"] }];
// level iklan: SEMUA iklan yang sempat jalan di periode itu (kecuali yang dihapus), termasuk yang campaign/ad set-nya sudah off atau diarsipkan — sama seperti Ads Manager tab "Ads"
const AD_FILTER = [{ field: "ad.effective_status", operator: "IN", value: ["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "ARCHIVED", "PENDING_REVIEW", "DISAPPROVED", "PREAPPROVED", "PENDING_BILLING_INFO", "IN_PROCESS", "WITH_ISSUES"] }];

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function refreshCsrf() {   // sesi server diperbarui (mis. setelah update) → ambil token baru tanpa reload halaman
  try { const r = await fetch(`${CFG.api || "api.php"}?action=csrf`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); if (!r.ok) return false; const j = await r.json(); if (j.csrf) { CFG.csrf = j.csrf; return true; } } catch {}
  return false;
}
async function api(action, body, _retry) {   // semua request ke Meta & AI lewat api.php — token/API key tidak pernah sampai ke browser
  const r = await fetch(`${CFG.api || "api.php"}?action=${action}`, { method: "POST", headers: { "content-type": "application/json", "x-csrf": CFG.csrf || "" }, body: JSON.stringify(body) });
  if (r.status === 401) {
    if (!_retry && await refreshCsrf()) return api(action, body, true);
    setTimeout(() => location.reload(), 1500);
    throw new Error("Sesi login berakhir — halaman dimuat ulang…");
  }
  const txt = await r.text();
  try { return JSON.parse(txt); } catch {}
  const i = txt.indexOf('{"'); if (i > 0) { try { return JSON.parse(txt.slice(i)); } catch {} }
  throw new Error(`Server PHP error (HTTP ${r.status}): ${txt.replace(/<[^>]+>/g, " ").trim().slice(0, 160)}`);
}
async function gget(path, params, acc) {
  let limit = params.limit || 100, lastMsg = "";
  for (let attempt = 0; attempt < 6; attempt++) {
    let out = [], after = null, err = null, guard = 0;
    do {
      const j = await api("graph", { acc: acc.id, path, params: { ...params, ...(params.limit ? { limit } : {}), ...(after ? { after } : {}) } });
      if (j.error) { err = j.error; break; }
      if (!Array.isArray(j.data)) return j;
      out.push(...j.data); after = j.next_after || null;
    } while (after && guard++ < 100);
    if (!err) return out;
    lastMsg = err.message || "";
    if (/reduce the amount of data/i.test(lastMsg) || err.code === 1) { limit = Math.max(10, Math.floor(limit / 2)); continue; }
    if ([4, 17, 32, 613, 80000, 80003, 80004].includes(err.code) || /limit reached|too many calls/i.test(lastMsg)) { await sleep(3000 * (attempt + 1)); continue; }
    throw new Error(lastMsg);
  }
  throw new Error(`Meta API menolak setelah 6× percobaan: ${lastMsg}`);
}
const getAct = (arr, types) => { for (const t of types) { const f = (arr || []).find(a => a.action_type === t); if (f) return parseFloat(f.value) || 0; } return 0; };
function convOf(r) {  // sama persis dengan script sheet CPAS
  return {
    // PERSIS kolom Ads Manager "… with shared items" (catalog segment). Tidak lagi ditambah dari "actions",
    // karena itu membuat purchase/value sedikit lebih besar dari Ads Manager di campaign yang tidak punya catalog segment.
    purch: getAct(r.catalog_segment_actions, ["omni_purchase", "purchase"]),
    value: getAct(r.catalog_segment_value, ["omni_purchase", "purchase"]),
    atc: getAct(r.catalog_segment_actions, ["omni_add_to_cart", "add_to_cart"]),
    vc: getAct(r.catalog_segment_actions, ["omni_view_content", "view_content"])
  };
}
// [0 spend, 1 impr, 2 link clicks, 3 ATC, 4 purchase, 5 value, 6 freq(iklan), 7 content view, 8 video 3 detik, 9 thruplay]
const rowArr = r => { const c = convOf(r); return [+r.spend || 0, +r.impressions || 0, +r.inline_link_clicks || 0, c.atc, c.purch, c.value, 0, c.vc, getAct(r.actions, ["video_view"]), getAct(r.video_thruplay_watched_actions, ["video_view"])]; };
const normName = s => String(s || "").replace(/\s*-\s*(copy|salinan)(\s*\d+)?$/i, "").trim().toLowerCase();

// creative + link tujuan (link Shopee) → dipakai untuk mendeteksi PRODUK iklan
const AD_FIELDS_BASIC = "id,name,status,effective_status,adset_id,campaign_id,created_time";
const AD_FIELDS_MID = AD_FIELDS_BASIC + ",creative{body,title,thumbnail_url}";
const AD_FIELDS_FULL = AD_FIELDS_BASIC + ",creative{body,title,thumbnail_url,link_url,object_story_spec{link_data{link},video_data{call_to_action{value{link}}}},asset_feed_spec{link_urls{website_url}}}";
const structReqs = acc => [
  { path: acc.act, params: { fields: "name,currency" } },
  { path: `${acc.act}/campaigns`, params: { fields: "id,name,status,effective_status,daily_budget,lifetime_budget,start_time", effective_status: ["ACTIVE", "IN_PROCESS", "WITH_ISSUES"], limit: 500 } },
  { path: `${acc.act}/adsets`, params: { fields: "id,name,campaign_id,status,daily_budget,lifetime_budget,start_time,promoted_object", effective_status: ["ACTIVE", "IN_PROCESS", "WITH_ISSUES"], limit: 500 } },
  { path: `${acc.act}/ads`, params: { fields: AD_FIELDS_MID, effective_status: LIVE_AD_ST, limit: 200 } }   // tanpa link creative: field itu berat & bikin akun besar gagal/lemot (produk cukup dari nama campaign)
];
function applyStructure(acc, [info, camps, sets, ads]) {
  ads.forEach(o => {
    const c = o.creative; if (!c) return;
    if (c.body) c.body = c.body.slice(0, 400);
    c.link = c.link || c.link_url || c.object_story_spec?.link_data?.link || c.object_story_spec?.video_data?.call_to_action?.value?.link || c.asset_feed_spec?.link_urls?.[0]?.website_url || "";
    delete c.object_story_spec; delete c.asset_feed_spec; delete c.link_url;
  });
  acc.raw = { info, camps, sets, ads }; acc.structAt = Date.now();
  buildStructure(acc);
}
async function loadStructure(acc) {   // jalur cadangan per akun (dengan retry & limit dikecilkan)
  const r = structReqs(acc);
  const res = await Promise.all(r.map((x, i) => i === 3
    ? gget(x.path, x.params, acc).catch(() => gget(x.path, { ...x.params, fields: AD_FIELDS_MID }, acc)).catch(() => gget(x.path, { ...x.params, fields: AD_FIELDS_BASIC }, acc))
    : gget(x.path, x.params, acc)));
  applyStructure(acc, res);
}
function buildStructure(acc) {
  const { info, camps, sets, ads } = acc.raw;
  acc.currency = info.currency || "IDR";
  const off = ZERO_DEC.includes(acc.currency) ? 1 : 100; acc.off = off;
  const bud = o => o?.daily_budget ? [+o.daily_budget / off, "Daily"] : o?.lifetime_budget ? [+o.lifetime_budget / off, "Lifetime"] : [null, null];
  const cMap = new Map(), sMap = new Map(), aMap = new Map();
  const campObj = new Map(camps.map(o => [o.id, o])), setObj = new Map(sets.map(o => [o.id, o])), adObj = new Map(ads.map(o => [o.id, o]));
  acc.campaigns = []; acc.ads = [];
  const mkCamp = (id, name) => {
    if (cMap.has(id)) { const c = cMap.get(id); if (c.name === id && name) c.name = name; return c; }   // nama sempat berupa ID → ganti dgn nama asli dari insights
    const o = campObj.get(id), [b, bt] = bud(o);
    const c = { id, level: "campaign", acc, name: o?.name || name || id, budget: b, budgetType: bt, start: (o?.start_time || "").slice(0, 10) || null, on: o?.status === "ACTIVE", eff: o?.effective_status, adsets: [], ads: [], days: {} };
    cMap.set(id, c); acc.campaigns.push(c); return c;
  };
  const mkSet = (id, name, campId, campName) => {
    if (sMap.has(id)) { const st = sMap.get(id); if (st.name === id && name) st.name = name; if (campName) mkCamp(st.camp.id, campName); return st; }
    const o = setObj.get(id), camp = mkCamp(o?.campaign_id || campId, campName), [b, bt] = bud(o);
    const s = { id, level: "adset", acc, camp, name: o?.name || name || id, budget: b, budgetType: bt, start: (o?.start_time || "").slice(0, 10) || camp.start, on: o?.status === "ACTIVE", ads: [],
      ps: o?.promoted_object?.product_set_id || "" };   // product set CPAS (langkah 3 kolom Produk)
    camp.adsets.push(s); sMap.set(id, s); return s;
  };
  const mkAd = (id, name, setId, setName, campId, campName) => {
    if (aMap.has(id)) { const ad = aMap.get(id); if (ad.name === id && name) { ad.name = name; ad.ck = normName(name); } if (setName || campName) mkSet(ad.adset.id, setName, ad.camp.id, campName); return ad; }
    const o = adObj.get(id), adset = mkSet(o?.adset_id || setId, setName, o?.campaign_id || campId, campName);
    const cr = o?.creative || {};
    const text = cr.body || cr.title || "";
    const ad = { id, level: "ad", acc, camp: adset.camp, adset, name: o?.name || name || id, ck: normName(o?.name || name),
      desc: text ? text.replace(/\s+/g, " ").slice(0, 400) : "(Tidak ada primary text)", thumb: cr.thumbnail_url || null,
      link: cr.link || "", start: (o?.created_time || "").slice(0, 10) || adset.start, on: o?.status === "ACTIVE", eff: o?.effective_status || null, days: {}, freqR: null };
    adset.ads.push(ad); adset.camp.ads.push(ad); aMap.set(id, ad); acc.ads.push(ad); return ad;
  };
  ads.forEach(o => mkAd(o.id, o.name));
  acc.maps = { mkAd, cMap };
}

// [spend-terpisah 21 Okt] Meta menjawab spend 0 kalau spend diminta BERSAMA field turunan action (actions, catalog_segment_*, inline_link_clicks).
// Tiap level jadi 2 permintaan (spend + metrik tayangan | klik + konversi), digabung lagi per tanggal + id (gabungInsight) → 6 permintaan per akun.
const insightReqs = acc => {
  const base = { time_range: { since: S.from, until: S.to }, action_attribution_windows: CFG.attribution, limit: 500 };
  const IDS = "ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name";
  return [
    { path: `${acc.act}/insights`, params: { ...base, level: "ad", time_increment: 1, filtering: AD_FILTER, fields: `${IDS},spend,impressions,frequency` } },
    { path: `${acc.act}/insights`, params: { ...base, level: "ad", time_increment: 1, filtering: AD_FILTER, fields: `${IDS},inline_link_clicks,${CONV_FIELDS}` } },
    { path: `${acc.act}/insights`, params: { ...base, level: "campaign", time_increment: 1, filtering: CAMP_FILTER, fields: "campaign_id,spend,impressions" } },
    { path: `${acc.act}/insights`, params: { ...base, level: "campaign", time_increment: 1, filtering: CAMP_FILTER, fields: `campaign_id,inline_link_clicks,${CONV_FIELDS}` } },
    { path: `${acc.act}/insights`, params: { ...base, level: "account", time_increment: 1, fields: "spend,impressions" } },
    { path: `${acc.act}/insights`, params: { ...base, level: "account", time_increment: 1, fields: `inline_link_clicks,${CONV_FIELDS}` } }
  ];
};
function gabungInsight(sp, kv, id) {   // baris spend + baris konversi → 1 baris per tanggal (+ id)
  const k = r => r.date_start + "|" + (id ? r[id] : ""), m = new Map();
  (sp || []).forEach(r => m.set(k(r), { ...r }));
  (kv || []).forEach(r => { const x = m.get(k(r)); if (x) Object.assign(x, r, { spend: x.spend, impressions: x.impressions, frequency: x.frequency }); else m.set(k(r), { spend: 0, impressions: 0, ...r }); });
  return [...m.values()];
}
const gabung6 = r => [gabungInsight(r[0], r[1], "ad_id"), gabungInsight(r[2], r[3], "campaign_id"), gabungInsight(r[4], r[5], "")];
const daysBetween = (a, b) => { const out = []; for (let d = new Date(a + "T00:00:00Z"); d <= new Date(b + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10)); return out; };
async function ggetRetry(x, acc, tries = 3) {   // "Service temporarily unavailable" dari Meta → tunggu sebentar lalu ulang
  for (let i = 0; ; i++) { try { return await gget(x.path, x.params, acc); } catch (e) { if (i >= tries - 1) throw e; await sleep(1500 * (i + 1)); } }
}
async function getAdInsights(acc, x) {   // akun besar (HK 1, Skinlyfe HK 1): kalau sekaligus gagal → ambil PER HARI dengan halaman kecil
  try { return await ggetRetry(x, acc, 2); }
  catch {
    const out = [];
    for (const d of daysBetween(S.from, S.to)) out.push(...await ggetRetry({ path: x.path, params: { ...x.params, time_range: { since: d, until: d }, limit: 150 } }, acc, 4));
    return out;
  }
}
async function loadInsights(acc) {
  const q = insightReqs(acc);
  applyInsights(acc, gabung6(await Promise.all([getAdInsights(acc, q[0]), getAdInsights(acc, q[1]), ggetRetry(q[2], acc), ggetRetry(q[3], acc), ggetRetry(q[4], acc), ggetRetry(q[5], acc)])));
}
function applyInsights(acc, [adI, campI, accI, campDay]) {
  acc.ads.forEach(a => { a.days = {}; a.freqR = null; a.hariPenuh = false; });
  acc.campaigns.forEach(c => { c.days = {}; c.hariPenuh = false; });
  acc.ringkas = false;
  // r.x = angka siap pakai dari tabel lokal (localRows); tanpa r.x = baris mentah Meta
  adI.forEach(r => { const ad = acc.maps.mkAd(r.ad_id, r.ad_name, r.adset_id, r.adset_name, r.campaign_id, r.campaign_name); const x = r.x || rowArr(r); if (!r.x) x[6] = +r.frequency || 0; ad.days[r.date_start] = x; });
  campI.forEach(r => { const c = acc.maps.cMap.get(r.campaign_id); if (c) c.days[r.date_start] = r.x || rowArr(r); });
  // total akun: konversi SELALU level akun (dedup Meta). Spend: sesuai spendSource di config.js
  //   "account"  = spend level akun (semua campaign, termasuk yang sudah dihapus) → sama dengan script sheet Prepare
  //   "campaign" = jumlah campaign ACTIVE+PAUSED                                → sama dengan script sheet Skinlyfe
  acc.daysAll = {}; acc.daysCamp = {}; acc.days = {};
  accI.forEach(r => { acc.daysAll[r.date_start] = r.x || rowArr(r); });
  (campDay && campDay.length ? campDay : campI).forEach(r => { const d = acc.daysCamp[r.date_start] ||= [0, 0, 0, 0, 0, 0]; d[0] += +r.spend || 0; d[1] += +r.impressions || 0; d[2] += +r.inline_link_clicks || 0; });
  const src = acc.spendSrc === "campaign" ? acc.daysCamp : acc.daysAll;
  new Set([...Object.keys(acc.daysAll), ...Object.keys(acc.daysCamp)]).forEach(d => {
    const sp = src[d] || [0, 0, 0], cv = acc.daysAll[d] || [0, 0, 0, 0, 0, 0];
    acc.days[d] = [sp[0], sp[1], sp[2], cv[3], cv[4], cv[5], 0, cv[7] || 0, cv[8] || 0, cv[9] || 0];
  });
  acc.range = `${S.from}|${S.to}`;
}


// ---------- CACHE: dashboard langsung tampil saat dibuka, lalu diperbarui dari Meta ----------
function saveCache() {
  try {
    const accs = {};
    ACCOUNTS.filter(a => a.loaded && a.raw).forEach(a => {
      const adDays = {}, campDays = {};
      a.ads.forEach(x => { if (Object.keys(x.days).length) adDays[x.id] = x.days; });
      a.campaigns.forEach(c => { if (Object.keys(c.days).length) campDays[c.id] = c.days; });
      accs[a.id] = { raw: a.raw, structAt: a.structAt, adDays, campDays, days: a.days, daysAll: a.daysAll, daysCamp: a.daysCamp };
    });
    localStorage.setItem("ac_cache", JSON.stringify({ v: 2, from: S.from, to: S.to, t: Date.now(), accs }));
  } catch { try { localStorage.removeItem("ac_cache"); } catch {} }
}
function hydrateCache() {
  let c; try { c = JSON.parse(localStorage.getItem("ac_cache")); } catch { return false; }
  if (!c || c.v !== 2) return false;
  const same = c.from === S.from && c.to === S.to;
  let n = 0;
  ACCOUNTS.forEach(acc => {
    const x = c.accs[acc.id]; if (!x) return;
    acc.raw = x.raw; acc.structAt = x.structAt; buildStructure(acc); n++;
    if (!same) return;
    acc.days = x.days; acc.daysAll = x.daysAll || {}; acc.daysCamp = x.daysCamp || {};
    acc.ads.forEach(a => a.days = x.adDays[a.id] || {});
    acc.campaigns.forEach(k => k.days = x.campDays[k.id] || {});
    acc.loaded = true;
  });
  if (!n) return false;
  rebuild();
  if (same) { S.lastSync = new Date(c.t); S.fromCache = true; }
  return same;
}

async function pool(items, n, fn) { const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }

async function gmulti(reqs, batas) {   // server (api.php) menjalankan request ke Meta + ambil semua halaman (batas = jam habis, sisa → error 'sementara')
  // [29 Okt] dikirim bertahap, maks 24 request (≈ 4 akun) per panggilan & berurutan, supaya tidak menembak semua akun sekaligus
  // (limit Meta code 17). Potongan yang gagal hanya menandai request-nya sendiri sebagai error → akun di potongan lain tetap tampil.
  const out = [], POT = 24;
  for (let i = 0; i < reqs.length; i += POT) {
    const pot = reqs.slice(i, i + POT);
    if (batas && Date.now() > batas) { pot.forEach(() => out.push({ error: { message: "lewat 60 dtk — dicoba ulang di belakang" } })); continue; }
    try {
      const j = await api("multi", { requests: pot });
      if (j.error || !Array.isArray(j.results)) throw new Error(j.error?.message || "multi gagal");
      out.push(...j.results);
    } catch (e) { pot.forEach(() => out.push({ error: { message: e.message } })); }
  }
  return out;
}
const unwrap = x => x.data ?? x.obj;
// ---------- DATA LOKAL: tabel montera_ads.ins_* diisi cron /opt/montera-ads/sync-insights.php (hari ini tiap 10 mnt, 3 hari tiap 30 mnt) ----------
function localRows(L, x) {   // baris ringkas api.php?action=local → bentuk applyInsights (x = urutan rowArr, siap pakai)
  const N = L.names;
  return [
    x.ad.map(r => ({ date_start: r[0], ad_id: r[1], adset_id: r[2], campaign_id: r[3], ad_name: N[r[4]], adset_name: N[r[5]], campaign_name: N[r[6]], x: r.slice(7, 17) })),
    x.camp.map(r => ({ date_start: r[0], campaign_id: r[1], spend: r[2], impressions: r[3], inline_link_clicks: r[4], x: [r[2], r[3], r[4], r[5], r[6], r[7], 0, r[8], r[9], r[10]] })),
    x.acc.map(r => ({ date_start: r[0], spend: r[1], impressions: r[2], inline_link_clicks: r[3], x: [r[1], r[2], r[3], r[4], r[5], r[6], 0, r[7], r[8], r[9]] })),
    (x.campday || []).map(r => ({ date_start: r[0], spend: r[1], impressions: r[2], inline_link_clicks: r[3] }))   // [cepat] mode ringkas: campaign per akun per hari
  ];
}
const parseDT = s => s ? new Date(s.replace(" ", "T") + "+07:00") : null;   // jam DB (DATETIME) = WIB tanpa offset
// [akses-kuning 29 Okt] kegagalan tarik dibedakan: "akses" (#200/10/294/190, token) → badge kuning "akses perlu dicek";
// selain itu (limit 17, code 100, timeout, server) = "sementara" → dicoba ulang otomatis, tidak ditampilkan sebagai gagal.
const jenisGagal = (msg, acc) => /#\s?(10|200|294)\b|code (10|200|294|190)\b|\(#(10|200|294)\)|ads_read|ads_management|permission|grant|token|session has expired|OAuth|190/i.test(String(msg))
  || ["no_access", "invalid"].includes(acc?.localStatus?.token_status) ? "akses" : "sementara";
function tandaiGagal(acc, msg) {   // data lama (tersimpan / tarikan sebelumnya) TIDAK dihapus
  const j = jenisGagal(msg, acc);
  acc.warn = { jenis: j, pesan: String(msg || "").slice(0, 200) };
  acc.err = acc.loaded ? null : (j === "akses" ? "akses perlu dicek" : "belum termuat, dicoba ulang otomatis");
}
const TOKEN_MSG = { invalid: "Token invalid (code 190) — ganti token di /etc/montera-ads-meta.json", no_access: "Token tidak punya akses ke akun ini — assign System User di Business Manager" };
// [tersimpan-dulu 07 Des 2026, Mufti] jawaban data tersimpan per rentang (memori tab, maks 4) → ganti periode langsung tampil, lalu diperbarui di belakang
const LCACHE = new Map(), LCACHE_MAKS = 4;
const tglMundur = n => { const d = new Date(TODAY + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const kosongkanAkun = (a, err) => { a.ads.forEach(x => { x.days = {}; x.pp = null; }); a.campaigns.forEach(c => { c.days = {}; }); a.days = {}; a.daysAll = {}; a.daysCamp = {}; a.loaded = false; a.err = err; };   // angka periode lain tidak boleh tertinggal
const ringkasTgl = L => { if (!L || !L.length) return ""; const f = d => new Date(d + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  return L.length === 1 ? f(L[0]) : `${f(L[0])}–${f(L[L.length - 1])}`; };
async function loadLocal(Lsiap) {   // akun yang tanggalnya tersimpan (semua / sebagian) → langsung dari tabel lokal
  // [cepat 19 Nov, Mufti] rentang ≥ 3 hari = mode RINGKAS (1 baris jumlah per iklan/campaign; rincian harian diambil saat perlu, siapkanHarian);
  // struktur akun dari IndexedDB, server hanya mengirim struktur yang berubah (sv = versi struktur di browser)
  const done = new Set();
  const tA = performance.now();
  await strukturDariIDB();
  const sv = {}; ACCOUNTS.forEach(a => { if (a.raw && a.rawVer) sv[a.id] = a.rawVer; });
  const ringkas = RANGE.length >= 3;
  const L = Lsiap || await api("local", { from: S.from, to: S.to, ringkas, sv, sebagian: true });   // [tersimpan-dulu] sebagian: akun belum lengkap tetap tampil + tanda
  if (!Lsiap) {
    UKUR.ambil = performance.now() - tA;   // [ukur-muat] ambil + parse data tersimpan
    UKUR.cache = L.cache ? 1 : 0;
    if (L && !L.error && L.accounts) { const k = `${S.from}|${S.to}`; LCACHE.delete(k); LCACHE.set(k, { t: Date.now(), L }); while (LCACHE.size > LCACHE_MAKS) LCACHE.delete(LCACHE.keys().next().value); }
  }
  const baru = {};
  ACCOUNTS.forEach(a => {
    const x = L.accounts?.[a.id]; if (!x) return;
    a.localStatus = x.status; a.localAt = parseDT(x.updated);
    if (!x.covered) return;
    if (x.raw) { a.raw = x.raw; a.rawVer = x.sv || ""; baru[a.id] = { sv: a.rawVer, raw: a.raw }; }
    else if (!(x.raw_sama && a.raw)) a.raw = { info: { currency: "IDR" }, camps: [], sets: [], ads: [] };
    a.structAt = Date.now(); buildStructure(a);
    applyInsights(a, localRows(L, L.data?.[a.id] || x)); a.ringkas = !!L.ringkas; a.err = null; a.loaded = true; done.add(a);
    // [katalog-produk 19 Nov] potongan produk katalog per iklan (breakdown Meta, jumlah periode) → pengelompokan per produk
    const byId = new Map(a.ads.map(z => [z.id, z])); a.ads.forEach(z => { z.pp = null; });
    (L.data?.[a.id]?.pp || []).forEach(r => { const ad = byId.get(String(r[0])); if (ad) (ad.pp ||= []).push([L.names[r[1]], r[2], r[3], r[4]]); });
    a.warn = ["no_access", "invalid"].includes(x.status?.token_status) ? { jenis: "akses", pesan: TOKEN_MSG[x.status.token_status] } : null;
    // [tersimpan-dulu 07 Des] tanggal belum tersimpan semua → angka tanggal yang ada + tanda "belum diperbarui" (tidak ditarik live dari browser)
    if (x.lengkap === false && !a.warn) a.warn = { jenis: "belum", pesan: `${x.missing} hari belum tersimpan (${ringkasTgl(x.kurang)}) — angka akun ini belum termasuk tanggal itu` };
  });
  if (Object.keys(baru).length) strukturKeIDB(baru);
  return done;
}
// [cepat 19 Nov] struktur akun (± 4 MB, terlalu besar untuk localStorage) disimpan di IndexedDB per akun dengan versinya
let IDB_SUDAH = false;
function idb() { return new Promise((ok, no) => { try { const r = indexedDB.open("montera_ads", 1); r.onupgradeneeded = () => r.result.createObjectStore("struktur"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); } catch (e) { no(e); } }); }
async function strukturDariIDB() {
  if (IDB_SUDAH) return; IDB_SUDAH = true;
  try {
    const db = await idb(); const st = db.transaction("struktur").objectStore("struktur");
    await Promise.all(ACCOUNTS.filter(a => !a.raw || !a.rawVer).map(a => new Promise(ok => { const r = st.get(a.id); r.onsuccess = () => { const v = r.result; if (v && v.raw && v.sv) { a.raw = v.raw; a.rawVer = v.sv; } ok(); }; r.onerror = () => ok(); })));
  } catch (e) { /* tanpa IndexedDB: struktur diambil dari server seperti biasa */ }
}
async function strukturKeIDB(baru) {
  try { const db = await idb(); const st = db.transaction("struktur", "readwrite").objectStore("struktur"); Object.entries(baru).forEach(([id, v]) => st.put(v, id)); } catch (e) { }
}
// [cepat 19 Nov] mode ringkas: rincian HARIAN per iklan/campaign diambil saat perlu (panel tren, rekap harian dengan pencarian, Montera AI, export rekap harian)
async function siapkanHarian(ents) {
  const ads = new Map(), camps = new Map();
  ents.forEach(e => {
    if (!e || !e.acc?.ringkas) return;
    (e.level === "ad" ? [e] : adsIn(e)).forEach(a => { if (!a.hariPenuh) ads.set(a.id, a); });
    if (e.level === "campaign" && !e.hariPenuh) camps.set(e.id, e);
    if (e.level !== "campaign" && e.camp && !e.camp.hariPenuh) camps.set(e.camp.id, e.camp);
  });
  if (!ads.size && !camps.size) return;
  const j = await api("local_hari", { from: S.from, to: S.to, ad: [...ads.keys()], camp: [...camps.keys()] });
  if (!j || j.error) return;
  ads.forEach(a => { a.days = {}; a.hariPenuh = true; }); camps.forEach(c => { c.days = {}; c.hariPenuh = true; });
  (j.ad || []).forEach(r => { const a = ads.get(String(r[0])); if (a) a.days[r[1]] = [r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9], r[10], r[11]]; });
  (j.camp || []).forEach(r => { const c = camps.get(String(r[0])); if (c) c.days[r[1]] = [r[2], r[3], r[4], r[5], r[6], r[7], 0, r[8], r[9], r[10]]; });
}
const perluHarian = e => !!e?.acc?.ringkas && ((e.level === "ad" ? [e] : adsIn(e)).some(a => !a.hariPenuh) || (e.level === "campaign" && !e.hariPenuh));
// [status-akun 29 Okt] kotak status di atas dari cek pagi 06:00 (Meta = tersimpan = sheet = ERP) + status token terkini
let VALID_SD = null;   // [mode-ketat 20 Nov, Mufti] data iklan sudah dicocokkan ke Meta (selisih 0) s/d tanggal ini
// [gerbang 28 Nov, Mufti] GERBANG VALID: akun yang GAGAL cek pagi (selisih setelah tarik ulang) → angkanya tidak tampil ke tim ("sedang dicek") untuk periode
// yang memuat tanggal itu; alasan teknis hanya admin (admin@montera.id). Angka yang belum dicek (hari ini/kemarin) tetap tampil abu-abu "sedang dicek".
let GB_ADMIN = false, GB_TAHAN = {};
const gbTahanAkun = id => !GB_ADMIN && !!GB_TAHAN[id] && S.from <= GB_TAHAN[id] && GB_TAHAN[id] <= S.to;
const gbTahanScope = accs => (accs || ACCOUNTS).some(a => gbTahanAkun(a.id));
const GB_TEKS = "Sedang dicek — angka ditahan sampai lolos pengecekan";
const gbSel = n => Array.from({ length: n }, () => `<td class="num gb-tahan" title="${GB_TEKS}">sedang dicek</td>`).join("");
function gbMask() {   // tampilan selain tabel utama: kalau cakupan memuat akun yang ditahan → semua angka disamarkan
  if (GB_ADMIN || !Object.keys(GB_TAHAN).length) return;
  if (!gbTahanScope(scopedAccounts())) return;
  document.querySelectorAll("#tfoot td.num" + (S.view === "all" ? "" : ", #tbody td.num")).forEach(td => { td.className = "num gb-tahan"; td.title = GB_TEKS; td.textContent = "sedang dicek"; });
}
async function muatStatusAkun() {
  try {
    const j = await api("status_akun", {}); const el = $("#statusAkun"); if (!el || !j || j.error) return;
    const tgl = j.valid_sd ? new Date(j.valid_sd + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" }) : "—";
    VALID_SD = j.valid_sd || null; GB_ADMIN = !!j.admin; const tahanLama = JSON.stringify(GB_TAHAN); GB_TAHAN = j.tahan || {};
    try { renderHeader(); if (JSON.stringify(GB_TAHAN) !== tahanLama && S.lastSync) { renderAccounts(); renderFunnels(); renderQSummary(); renderTable(); } } catch (x) { }
    const ok = j.ok === j.total;
    el.className = "status-akun " + (ok ? "ok" : "cek");
    el.textContent = `Valid s/d ${tgl} · ${j.ok}/${j.total} akun OK`;
    el.title = GB_ADMIN ? (j.cek_pagi ? `Cek pagi ${j.cek_pagi}: Meta = data tersimpan = sheet = ERP` : "Cek pagi belum jalan") + (j.catatan?.length ? "\n" + j.catatan.join("\n") : "")
      : (ok ? "Angka sudah dicocokkan ke Meta" : "Sebagian akun sedang dicek");   // [gerbang 28 Nov] tim tanpa alasan teknis
  } catch (e) { /* kotak status tidak boleh mengganggu halaman */ }
}
// [validasi-total 30 Okt] kotak "Status Data": bagian ✅/⚠️ (ERP & ads = sumber asli); klik = rincian (detail baris hanya Iklan)
// [status-data 19 Nov, Mufti] + semua peringatan data dari dashboard (template #stExtra: akun Meta/ERP, saldo Shopee, naming & produk,
// total akun ≠ Ads Manager, validasi harian). Tombol: "Status Data · N" KUNING kalau ada yang perlu dicek, hijau kalau 0. Tidak ada merah.
async function muatStatusTotal() {
  const el = $("#statusTotal"); if (!el) return;
  let j = null; try { j = await api("status_total", {}); } catch (e) { /* tetap tampilkan peringatan dashboard */ }
  try {
    const ik = { ok: "✅", warn: j?.admin ? "⚠️" : "⏳", err: "⚠️" }, B = j && !j.error && j.bagian ? Object.values(j.bagian) : [];   // [gerbang 28 Nov] tim: ⏳ sedang dicek
    const tg = d => d ? new Date(d + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" }) : "belum valid";
    const ex = document.getElementById("stExtra"), extra = ex ? [...ex.content.children] : [];
    const n = B.filter(b => b.status !== "ok").length + extra.filter(x => !x.classList.contains("ok")).length;
    el.className = "status-total " + (n ? "cek" : "ok");
    el.innerHTML = `<button type="button" class="st-tombol">${n ? `Status Data · ${n}` : "Status Data ✓"}</button><div class="st-panel" hidden>
      ${extra.length ? `<div class="st-judul">Perlu dicek</div><div class="st-extra"></div>` : ""}
      <div class="st-judul">Validasi harian total · dicek ${j?.dibuat ? new Date(j.dibuat).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: WIB }) : "—"}</div>
      ${B.map(b => `<div class="st-baris st-${b.status === "err" ? "warn" : b.status}"><span>${ik[b.status]}</span><b>${esc(b.nama)}</b><span>${esc(b.teks)}${b.selisih ? ` · <b>${b.selisih} selisih</b>` : ""}</span><small>${b.valid_sd ? "valid s/d " + tg(b.valid_sd) : "belum valid"}</small></div>
        ${b.rincian.length ? `<table class="st-tabel">${b.rincian.map(r => `<tr><td>${esc(r.id)}</td><td>${esc(r.toko)}</td><td>${esc(String(r.erp))}</td><td>${esc(String(r.sumber))}</td><td>${esc(r.penyebab)}</td></tr>`).join("")}</table>` : ""}
        ${b.catatan.length ? `<ul class="st-cat">${b.catatan.map(c => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}`).join("")}
      <div class="st-kaki">${j?.admin ? "Rincian semua bagian: dashboard ERP → Status Data." : "⏳ = sedang dicek otomatis; angka tampil lagi setelah lolos pengecekan."}</div></div>`;
    const box = el.querySelector(".st-extra"); if (box) extra.forEach(x => box.appendChild(x.cloneNode(true)));
    el.querySelector(".st-tombol").onclick = () => { const p = el.querySelector(".st-panel"); p.hidden = !p.hidden; };
  } catch (e) { /* kotak status tidak boleh mengganggu halaman */ }
}
// [cocok-meta 07 Des 2026, Mufti — PENGAMAN PERMANEN] status ANGKA = META untuk rentang yang tampil (tools/cocok-meta.php → api cocok):
// "✅ cocok Meta, dicek HH:MM" · "⏳ data belum lengkap (akun X, tanggal Y)" · "⚠ belum cocok Meta (akun X, tanggal Y)". Dipakai juga di Excel & Cek data.
let COCOK = null;
const tglPendek = d => new Date(d + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" });
const daftarTgl = L => L.length > 3 ? `${tglPendek(L[0])}–${tglPendek(L[L.length - 1])} (${L.length} hari)` : L.map(tglPendek).join(", ");
function cocokRingkas(accs) {   // → {jenis: ok|belum|beda|galat|tanpa, teks}
  if (!COCOK || COCOK.dari !== S.from) return { jenis: "tanpa", teks: "⏳ status cocok Meta dimuat…" };
  const A = (accs || scopedAccounts()).map(a => COCOK.akun?.[a.id]).filter(Boolean);
  const pilih = k => A.filter(x => x[k]?.length).map(x => `${x.nama} (${daftarTgl(x[k])})`);
  const jam = COCOK.dicek ? new Date(COCOK.dicek.replace(" ", "T") + "+07:00").toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: WIB }) : "";
  const hi = COCOK.hari_ini ? " · hari ini angka sementara" : "";
  const beda = pilih("beda"), galat = pilih("galat"), belum = pilih("belum"), tanpa = pilih("belum_dicek");
  if (beda.length) return { jenis: "beda", teks: `⚠ belum cocok Meta: ${beda.slice(0, 3).join("; ")}${beda.length > 3 ? ` +${beda.length - 3} akun` : ""}` };
  if (belum.length) return { jenis: "belum", teks: `⏳ data belum lengkap: ${belum.slice(0, 3).join("; ")}${belum.length > 3 ? ` +${belum.length - 3} akun` : ""}` };
  if (galat.length) return { jenis: "galat", teks: `⚠ Meta tidak bisa dibaca: ${galat.slice(0, 3).join("; ")}` };
  if (!COCOK.hari) return { jenis: "ok", teks: `⏳ hari ini: angka sementara (dicek tiap malam)` };
  if (tanpa.length) return { jenis: "tanpa", teks: `✅ cocok Meta${jam ? `, dicek ${jam}` : ""} · ${tanpa.length} akun ada tanggal belum dicek otomatis${hi}` };
  return { jenis: "ok", teks: `✅ cocok Meta, dicek ${jam}${hi}` };
}
async function muatCocok() {
  try { const j = await api("cocok", { from: S.from, to: S.to, matriks: S.view === "check" }); if (!j || j.error) return; COCOK = j; COCOK._mx = !!(S.view === "check"); } catch (e) { return; }
  try { renderCocok(); renderAccounts(); if (S.view === "check") renderTable(); } catch (e) { }
}
function renderCocok() {
  let el = $("#cocokMeta");
  if (!el) { const sa = $("#statusAkun"); if (!sa) return; sa.insertAdjacentHTML("afterend", '<span class="status-akun" id="cocokMeta"></span>'); el = $("#cocokMeta"); }
  const r = cocokRingkas(); el.className = "status-akun " + (r.jenis === "ok" ? "ok" : "cek") + (r.jenis === "beda" ? " beda" : ""); el.textContent = r.teks; el.title = r.teks + "\nRincian per akun per hari: tab 🔍 Cek data";
}
let ulangKe = 0, ulangTimer = null;
function jadwalUlang() {   // [akses-kuning 29 Okt] akun "sementara" dicoba ulang diam-diam tiap 60 dtk, maks 3x per muat
  clearTimeout(ulangTimer);
  const sisa = ACCOUNTS.filter(a => a.warn?.jenis === "sementara");
  if (!sisa.length || ulangKe >= 3) return;
  ulangTimer = setTimeout(async () => {
    if (S.busy) { jadwalUlang(); return; }
    ulangKe++;
    await pool(sisa, 2, async acc => {
      try { if (!acc.raw) await loadStructure(acc); else if (!acc.maps) buildStructure(acc); await loadInsights(acc); acc.err = null; acc.warn = null; acc.loaded = true; }
      catch (e) { tandaiGagal(acc, e.message); }
    });
    rebuild(); render(); jadwalUlang();
  }, 60000);
}
async function loadAll(withStructure) {   // withStructure=true (Shift+klik sync) = paksa live Meta untuk semua akun
  if (S.busy) { if (!withStructure) S.antre = true; return; }   // [cepat 19 Nov] ganti periode saat masih memuat → diantre, tidak hilang
  ulangKe = 0;
  S.busy = true;
  const t0 = Date.now(), sec = () => Math.round((Date.now() - t0) / 1000);
  const failed = new Set();
  let local = new Set();
  if (!withStructure) { try { setLoading("Memuat data tersimpan…"); local = await loadLocal(); } catch (e) { local = new Set(); } }
  const stale = a => withStructure || !a.raw || Date.now() - a.structAt > 30 * 60000;
  // [tersimpan-dulu 07 Des 2026, Mufti] akun tanpa data tersimpan: live dari Meta HANYA kalau rentang ≥ H-3 (data baru). Data lama TIDAK ditarik live dari browser
  // (dulu 1 Agu–6 Des = 43 akun live, "Mengulang akun… 8/17 (3332 dtk)") → akun ditandai "belum diperbarui", angkanya tidak dihitung, tabel tetap tampil.
  const liveBoleh = withStructure || S.from >= tglMundur(3), batas = t0 + 60000;   // batas tarik live 60 dtk; sisanya dicoba ulang di belakang (jadwalUlang)
  const tanpaData = ACCOUNTS.filter(a => !local.has(a));
  if (!liveBoleh) tanpaData.forEach(a => { kosongkanAkun(a, "belum diperbarui (data tanggal ini belum tersimpan)"); a.warn = { jenis: "belum", pesan: "Tanggal ini belum tersimpan untuk akun ini — tidak ditarik live" }; });
  const rest = liveBoleh ? tanpaData : [];   // tanggal belum tersimpan & rentang baru → ambil live dari Meta
  failedLive = rest.length;   // [ukur-muat] jumlah akun yang diambil live
  try {
    const needS = rest.filter(stale);
    rest.filter(a => !stale(a) && !a.maps).forEach(buildStructure);
    if (needS.length) {
      setLoading(`Sync Meta API… struktur ${needS.length} akun sekaligus`);
      const res = await gmulti(needS.flatMap(a => structReqs(a).map(r => ({ acc: a.id, ...r }))));
      needS.forEach((a, i) => { const r = res.slice(i * 4, i * 4 + 4); if (r.some(x => !x || x.error)) failed.add(a); else applyStructure(a, r.map(unwrap)); });
    }
    const ok = rest.filter(a => a.raw && !failed.has(a));
    if (ok.length) {
      setLoading(`Sync Meta API… angka ${ok.length} akun sekaligus (${sec()} dtk)`);
      const res = await gmulti(ok.flatMap(a => insightReqs(a).map(r => ({ acc: a.id, ...r }))), batas);
      ok.forEach((a, i) => {
        const r = res.slice(i * 6, i * 6 + 6);   // [spend-terpisah] 6 permintaan per akun
        if (r.some(x => !x || x.error)) { failed.add(a); return; }
        try { applyInsights(a, gabung6(r.map(unwrap))); a.err = null; a.loaded = true; } catch (e) { failed.add(a); }
      });
    }
  } catch (e) { rest.forEach(a => failed.add(a)); }   // api.php lama / server error → semua lewat jalur cadangan
  S.local = local.size;
  S.localAt = local.size ? new Date(Math.min(...[...local].map(a => +(a.localAt || 0)))) : null;   // akun paling lama diperbarui
  if (failed.size) {
    let done = 0;
    rebuild(); S.lastSync ||= new Date(); render();
    setLoading(`Mengulang ${failed.size} akun yang besar/gagal… (${sec()} dtk)`);
    await pool([...failed], 2, async acc => {   // [29 Okt] jalur cadangan 2 akun sekaligus (dulu 4) supaya limit Meta tidak terpicu
      if (Date.now() > batas) { tandaiGagal(acc, "lewat 60 dtk — dicoba ulang di belakang"); setLoading(`Mengulang akun… ${++done}/${failed.size} (${sec()} dtk)`); return; }   // [tersimpan-dulu] batas 60 dtk
      try {
        if (stale(acc) || !acc.raw) await loadStructure(acc); else if (!acc.maps) buildStructure(acc);
        await loadInsights(acc); acc.err = null; acc.warn = null; acc.loaded = true;
      } catch (e) { tandaiGagal(acc, TOKEN_MSG[acc.localStatus?.token_status] || e.message); }
      setLoading(`Mengulang akun… ${++done}/${failed.size} (${sec()} dtk)`);
    });
  }
  const tP = performance.now(); rebuild(); UKUR.proses = performance.now() - tP;
  S.lastSync = new Date(); S.busy = false; S.fromCache = false; S.syncSec = sec();
  S.memuatPeriode = false; document.body.classList.remove("memuat");
  const tR = performance.now(); setLoading(""); render(); UKUR.render = performance.now() - tR;
  kirimUkur(t0); saveCache(); jadwalUlang(); muatStatusAkun(); muatStatusTotal(); muatCocok();   // [cocok-meta 07 Des]
  if (S.antre) { S.antre = false; S.memuatPeriode = true; document.body.classList.add("memuat"); render(); loadAll(false); }
}
// [galat 19 Nov, Mufti] error JavaScript di browser dicatat ke server (ukur-muat.jsonl, ver "galat") — sumber error yang sebenarnya, bukan tebakan
let galatN = 0;
function laporGalat(e, tempat) {
  try { if (++galatN > 20) return; const t = (tempat ? tempat + ": " : "") + (e && (e.stack || e.message) || String(e));
    api("ukur", { ver: "galat", from: S.from, to: S.to, galat: t.slice(0, 800), ms: {}, n: {} }).catch(() => {}); } catch (x) { }
}
window.addEventListener("error", ev => laporGalat(ev.error || ev.message, "error"));
window.addEventListener("unhandledrejection", ev => laporGalat(ev.reason, "promise"));
// [ukur-muat 19 Nov, Mufti] waktu muat per tahap dikirim ke server (ukur-muat.jsonl) untuk laporan sebelum → sesudah percepatan
const UKUR = {}; let ukurPertama = true;
function kirimUkur(t0) {
  const ms = { total: Date.now() - t0, ambil: UKUR.ambil || 0, proses: UKUR.proses || 0, render: UKUR.render || 0, live: failedLive || 0 };
  if (ukurPertama) { ms.halaman = Math.round(performance.now()); ukurPertama = false; }
  Object.keys(ms).forEach(k => ms[k] = Math.round(ms[k]));
  const n = { iklan: ADS.length, campaign: CAMPAIGNS.length, baris: document.querySelectorAll("#tbody tr").length, live_akun: failedLive || 0 };
  n.cache = UKUR.cache || 0;
  api("ukur", { from: S.from, to: S.to, ver: "sesudah", hp: matchMedia("(max-width: 760px)").matches, ms, n }).catch(() => {});
  UKUR.ambil = UKUR.proses = UKUR.render = 0; failedLive = 0;
}
let failedLive = 0;

async function setStatusLive(e, on) {
  const j = await api("post", { acc: e.acc.id, id: e.id, status: on ? "ACTIVE" : "PAUSED" });
  if (j.error) throw new Error(j.error.message || "Gagal");
}

// =========================================================
// METRIK
// =========================================================
const rp = n => n == null || !isFinite(n) ? "—" : "Rp" + Math.round(n).toLocaleString("id-ID");
const rpS = n => n == null || !isFinite(n) ? "—" : n >= 1e6 ? "Rp" + (n / 1e6).toFixed(1).replace(".", ",") + " jt" : n >= 1e3 ? "Rp" + Math.round(n / 1e3) + " rb" : rp(n);
const num = n => Math.round(n).toLocaleString("id-ID");
const f2 = n => n == null || !isFinite(n) ? "—" : n.toFixed(2);
const esc = s => String(s ?? "").replace(/[&<>"]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const LVL = { campaign: ["campaign", "campaigns", "Campaign"], adset: ["ad set", "ad sets", "Ad set"], ad: ["iklan", "ads", "Ad"] };

const zero = () => ({ spend: 0, impr: 0, clicks: 0, atc: 0, purch: 0, value: 0, vc: 0, v3: 0, thru: 0, fImpr: 0, n: 0 });
const addX = (m, x) => { m.spend += x[0]; m.impr += x[1]; m.clicks += x[2]; m.atc += x[3]; m.purch += x[4]; m.value += x[5]; m.vc += x[7] || 0; m.v3 += x[8] || 0; m.thru += x[9] || 0; };
function derive(m) {
  m.roas = m.spend ? m.value / m.spend : 0;
  m.cpa = m.purch ? m.spend / m.purch : null;
  m.cpatc = m.atc ? m.spend / m.atc : null;
  m.ctr = m.impr ? m.clicks / m.impr * 100 : 0;
  m.cvr = m.clicks ? m.purch / m.clicks * 100 : 0;
  m.freq = m.impr && m.fImpr ? m.fImpr / m.impr : 0;
  m.cpvc = m.vc ? m.spend / m.vc : null;
  m.cpc = m.clicks ? m.spend / m.clicks : null;
  m.hook = m.impr ? m.v3 / m.impr * 100 : 0;      // hook rate = video 3 detik / impressions
  m.hold = m.impr ? m.thru / m.impr * 100 : 0;    // hold rate = ThruPlay / impressions
  return m;
}
function daysM(days) { const m = zero(); RANGE.forEach(d => { const x = days[d]; if (x) addX(m, x); }); return m; }
function adMetrics(ad) {  // frequency = rata-rata harian tertimbang impression (perkiraan untuk rentang > 1 hari)
  const m = daysM(ad.days); RANGE.forEach(d => { const x = ad.days[d]; if (x && x[6]) m.fImpr += x[1] * x[6]; }); m.n = 1; return derive(m);
}
function sumM(list) { const m = zero(); list.forEach(x => { for (const k of ["spend", "impr", "clicks", "atc", "purch", "value", "vc", "v3", "thru", "fImpr", "n"]) m[k] += x[k] || 0; }); return derive(m); }

const adsOf = e => e.level === "ad" ? [e] : e.ads;
const pfOk = acc => (S.brand === "all" || acc.brand === S.brand) && (S.pf === "all" || acc.pf === S.pf);
const adHay = a => [a.name, a.desc, a.camp.name, a.adset.name, a.acc.name, a.acc.id, a.id, a.camp.id, a.adset.id].join(" ").toLowerCase();
let QSET = null;
const qOk = a => !QSET || QSET.has(a.id);
const multiOk = acc => !S.multi.size || S.multi.has(acc.id);
const scopeOk = a => pfOk(a.acc) && multiOk(a.acc) && (!S.acc || a.acc.id === S.acc);
const adsIn = e => adsOf(e).filter(a => scopeOk(a) && qOk(a));
let M = new Map(), AM = new Map();

function compute() {
  TODAY = ymdWIB(new Date());
  RANGE = daysIn(S.from, S.to);
  QSET = S.q ? new Set(ADS.filter(a => adHay(a).includes(S.q)).map(a => a.id)) : null;
  AM = new Map(ADS.map(a => [a.id, adMetrics(a)]));
  M = new Map();
  ADS.forEach(a => M.set(a.id, scopeOk(a) && qOk(a) ? AM.get(a.id) : zero()));
  ADSETS.forEach(s => M.set(s.id, sumM(adsIn(s).map(a => AM.get(a.id)))));
  CAMPAIGNS.forEach(c => {
    const ads = adsIn(c), sum = sumM(ads.map(a => AM.get(a.id)));
    if (!QSET && ads.length && Object.keys(c.days).length) {   // tanpa pencarian → angka level campaign (dedup Meta)
      const m = daysM(c.days); m.fImpr = sum.fImpr * (sum.impr ? m.impr / sum.impr : 0); m.n = ads.length; M.set(c.id, derive(m));
    } else M.set(c.id, sum);
  });
  computeAI();
}
// total akun = level akun (dedup) kalau tanpa pencarian; kalau ada pencarian = jumlah iklan yang cocok
const accMetrics = acc => QSET ? sumM(acc.ads.filter(qOk).map(a => AM.get(a.id))) : derive(Object.assign(daysM(acc.days), { n: acc.ads.length }));
const scopedAccounts = () => ACCOUNTS.filter(a => pfOk(a) && multiOk(a) && (!S.acc || a.id === S.acc));

// status
const isOn = e => e.level === "campaign" ? e.on : e.level === "adset" ? e.camp.on && e.on : e.camp.on && e.adset.on && e.on;
function delivery(e) {
  if (e.level === "ad" && ["DISAPPROVED", "WITH_ISSUES"].includes(e.eff)) return { t: e.eff === "DISAPPROVED" ? "Rejected" : "Error", c: "err" };
  if (e.level === "ad" && ["PENDING_REVIEW", "IN_PROCESS"].includes(e.eff)) return { t: "In review", c: "learn" };
  if (e.level === "ad" && e.eff === "ARCHIVED") return { t: "Archived", c: "off" };
  const live = e.level === "ad" ? isOn(e) : isOn(e) && adsOf(e).some(isOn);
  if (!live) return { t: "Off", c: "off" };
  if (e.start && e.start >= addDays(TODAY, -2)) return { t: "Learning", c: "learn" };
  return { t: "Active", c: "on" };
}

// =========================================================
// AI ANALYST — pakai angka yang sama dengan yang tampil
// =========================================================
const V = {
  scale: { label: "Naikkan budget", icon: "▲", cls: "v-scale" },
  potential: { label: "Potensi winning", icon: "↗", cls: "v-pot" },
  optimize: { label: "Optimasi", icon: "◐", cls: "v-opt" },
  kill: { label: "Matikan", icon: "■", cls: "v-kill" },
  watch: { label: "Pantau", icon: "●", cls: "v-watch" }
};
let AI = new Map();
const minSpend = () => TARGET.cpa * 1.5;
function bestAlt(e) {
  const own = new Set(adsOf(e).map(a => a.id));
  return ADS.filter(a => !own.has(a.id) && isOn(a) && a.acc.pf === e.acc.pf && AM.get(a.id).purch >= 2 && AM.get(a.id).roas >= TARGET.roas)
    .sort((x, y) => AM.get(y.id).roas - AM.get(x.id).roas)[0];
}
function analyze(e) {
  const m = M.get(e.id), T = TARGET, r = [], act = [], word = LVL[e.level][0], minS = minSpend();
  const enough = m.spend >= minS, lowCtr = m.impr > 0 && m.ctr < T.ctr, hiFreq = m.freq >= 3.2, hiCpa = m.cpa == null || m.cpa > T.cpa, off = !isOn(e);
  const isToday = S.from === TODAY && S.to === TODAY;
  let v;
  if (m.spend === 0) {
    v = "watch"; r.push(off ? `${cap(word)} ini Off, tidak ada spend di tanggal ini.` : `Belum ada spend di tanggal ini.`);
    act.push(off ? "Tidak perlu tindakan." : "Cek budget, jadwal, atau status review iklan.");
  } else if (enough && (m.purch === 0 || m.roas < T.roas * 0.5 || (m.roas < T.roas * 0.7 && (hiFreq || lowCtr)))) {
    v = "kill";
    r.push(m.purch === 0 ? `Spend ${rp(m.spend)} (≥ 1,5× batas CPA ${rp(T.cpa)}) tapi 0 purchase.` : `ROAS ${f2(m.roas)} jauh di bawah target ${T.roas} — spend ${rp(m.spend)} cuma jadi ${rp(m.value)}.`);
    if (m.cpa) r.push(`Cost per purchase ${rp(m.cpa)} = ${(m.cpa / T.cpa).toFixed(1)}× batas ${rp(T.cpa)}.`);
    if (lowCtr) r.push(`CTR ${f2(m.ctr)}% di bawah ${T.ctr}% — hook nggak bikin orang berhenti scroll.`);
    else if (m.clicks >= 20 && m.cvr < 1) r.push(`CTR oke (${f2(m.ctr)}%) tapi ${num(m.clicks)} klik cuma jadi ${num(m.purch)} purchase.`);
    if (hiFreq) r.push(`Frequency ${m.freq.toFixed(2)} — audience mulai jenuh.`);
    act.push(off ? "Sudah Off — biarkan mati." : `Matikan ${word} ini.`);
    const b = bestAlt(e); if (b) act.push(`Pindahkan budget ke "${b.name}" di ${b.acc.name} (ROAS ${f2(AM.get(b.id).roas)} di tanggal yang sama).`);
  } else if (m.purch >= 3 && m.roas >= T.roas * 1.25 && !hiCpa && !hiFreq) {
    v = "scale";
    r.push(`ROAS ${f2(m.roas)} (${Math.round((m.roas / T.roas - 1) * 100)}% di atas target ${T.roas}) dari ${num(m.purch)} purchase senilai ${rp(m.value)}.`);
    r.push(`Cost per purchase ${rp(m.cpa)} di bawah batas ${rp(T.cpa)}${m.freq ? `, frequency ${m.freq.toFixed(2)} masih aman` : ""}.`);
    act.push(off ? `${cap(word)} ini Off padahal winning — nyalakan lagi.` : "Naikkan budget 20–30% tiap 48 jam (jangan langsung 2× biar learning nggak reset).");
    if (e.level === "ad") {
      const used = new Set(ADS.filter(a => sameContent(a, e)).map(a => a.acc.id));
      const unused = ACCOUNTS.filter(x => x.pf === e.acc.pf && !used.has(x.id)).map(x => x.name);
      if (unused.length) act.push(`Duplikat iklan ini ke ${unused.slice(0, 3).join(", ")} yang belum pakai konten ini.`);
    }
  } else if (m.purch >= 1 && m.roas >= T.roas && !lowCtr) {
    v = "potential";
    r.push(`ROAS ${f2(m.roas)} sudah di atas target ${T.roas} (${num(m.purch)} purchase, value ${rp(m.value)}), tapi datanya belum cukup untuk scale (butuh ≥ 3 purchase & ROAS ≥ ${f2(T.roas * 1.25)}).`);
    r.push(`CTR ${f2(m.ctr)}%, cost per purchase ${rp(m.cpa)}.`);
    if (off) act.push("Lagi Off — nyalakan lagi untuk dites.");
    act.push("Naikkan budget 15–20%, cek lagi setelah tambah 2–3 purchase.");
  } else if (enough) {
    v = "optimize";
    r.push(`ROAS ${f2(m.roas)} ${m.roas >= T.roas ? "masuk target tapi belum kuat untuk di-scale" : `di bawah target ${T.roas}, belum separah itu untuk dimatikan`} (${num(m.purch)} purchase, spend ${rp(m.spend)}).`);
    if (lowCtr) { r.push(`CTR ${f2(m.ctr)}% di bawah ${T.ctr}% → masalah di 3 detik pertama / thumbnail.`); act.push("Ganti hook & thumbnail, tes 3 opening baru dengan body video yang sama."); }
    else if (m.cvr < 2) { r.push(`CTR bagus (${f2(m.ctr)}%) tapi CVR cuma ${f2(m.cvr)}% → orang klik tapi nggak checkout.`); act.push("Cek harga, voucher & halaman produk Shopee — tes bundling / gratis ongkir."); }
    if (hiFreq) { r.push(`Frequency ${m.freq.toFixed(2)} → audience mulai jenuh.`); act.push("Refresh creative atau perluas audience."); }
    if (!act.length) act.push("Tahan budget, tes variasi angle & CTA baru.");
  } else {
    v = "watch";
    r.push(`Data belum cukup: spend ${rp(m.spend)} dari minimal ${rp(minS)}${m.purch ? `, ROAS ${f2(m.roas)}` : ", belum ada purchase"}.`);
    if (m.atc >= 2) r.push(`Sudah ${num(m.atc)} add to cart (cost per ATC ${rp(m.cpatc)}) — sinyal minat ada.`);
    act.push(isToday ? `Data hari ini baru sampai ${hhmm(new Date())}. Untuk keputusan matikan/scale, pakai 7 Hari Terakhir.` : "Biarkan jalan, cek lagi setelah spend mencapai batas minimal.");
  }
  return { v, r, act, score: m.roas * 10 + Math.log10(m.purch + 1) * 8 + m.ctr * 2 };
}
function computeAI() { AI = new Map(); [...CAMPAIGNS, ...ADSETS, ...ADS].forEach(e => AI.set(e.id, analyze(e))); }
const badge = v => `<span class="vb ${V[v].cls}">${V[v].icon} ${V[v].label}</span>`;


// =========================================================
// CLAUDE AI — analisis mendalam (API key di config.js)
// =========================================================
const CL = new Map();                                   // hasil per entity + tanggal + pencarian
const clKey = id => `${id}|${S.from}|${S.to}|${S.q}`;
const clGet = id => CL.get(clKey(id));
const CL_RULES = `Kamu media buyer senior Meta Ads untuk brand skincare Indonesia yang jualan lewat CPAS (Collaborative Ads ke Shopee).
Cara menilai:
- Pakai HANYA angka di data. Jangan mengarang angka atau asumsi yang tidak ada di data.
- Timbang: ROAS vs target, cost per purchase vs batas, VOLUME purchase (1-2 purchase belum signifikan), tren harian (naik/turun/stabil), CTR (kualitas hook/thumbnail), cost per ATC dan rasio ATC→purchase (masalah harga/voucher/checkout), frequency (kejenuhan), umur campaign (masih learning atau tidak), dan perbandingan dengan konten yang sama di akun lain kalau ada.
- Data "hari ini" belum lengkap (baru sampai jam tertentu) — jangan menyuruh matikan hanya karena data jam pagi.
- Kalau datanya terlalu sedikit untuk yakin, bilang jujur: verdict "watch" dan confidence rendah.
- Bahasa Indonesia santai tapi tajam, selalu sebut angka spesifik.
- Pakai juga hook rate (video 3 detik/impressions), hold rate (ThruPlay/impressions), cost per VC, CPC, cost per ATC untuk menentukan MASALAHNYA DI MANA (creative, Shopee, atau audience).
- Jangan pernah menyebut nama model/AI di belakangmu; kamu adalah Montera AI.
Verdict: "scale" (naikkan budget), "potential" (berpotensi winning, tes naikkan pelan), "optimize" (perbaiki creative/offer), "kill" (matikan, bikin rugi), "watch" (pantau, data belum cukup).`;
const CL_ONE = CL_RULES + `
Balas HANYA JSON valid tanpa teks lain:
{"verdict":"scale|potential|optimize|kill|watch","confidence":0-100,"summary":"1-2 kalimat","reasons":["alasan + angka"],"actions":["langkah konkret"],"budget_change_pct":angka (negatif=turunkan, 0=tetap, -100=matikan),"risk":"apa yang bisa bikin penilaian ini salah"}`;
const CL_BULK = CL_RULES + `
Kamu menerima daftar banyak campaign/ad set/iklan. Nilai SETIAP item. Balas HANYA JSON array valid tanpa teks lain, urut dari yang paling mendesak (kill dulu, lalu scale, potential, optimize, watch):
[{"id":"id item","verdict":"...","confidence":0-100,"summary":"1 kalimat + angka","action":"1 langkah konkret","budget_change_pct":angka}]`;

const mObj = m => ({ spend: Math.round(m.spend), purchases: m.purch, conversion_value: Math.round(m.value), roas: +m.roas.toFixed(2), cost_per_purchase: m.cpa ? Math.round(m.cpa) : null,
  content_views: m.vc, cost_per_vc: m.cpvc ? Math.round(m.cpvc) : null, cpc_link: m.cpc ? Math.round(m.cpc) : null, hook_rate_pct: +m.hook.toFixed(2), hold_rate_pct: +m.hold.toFixed(2),
  adds_to_cart: m.atc, cost_per_atc: m.cpatc ? Math.round(m.cpatc) : null, impressions: m.impr, link_clicks: m.clicks, ctr_pct: +m.ctr.toFixed(2), frequency: m.freq ? +m.freq.toFixed(2) : null });
const periodInfo = () => `${S.from} s/d ${S.to}${S.to === TODAY ? ` (data hari ini baru sampai jam ${hhmm(new Date())})` : ""}`;
const targetInfo = () => ({ roas_min: TARGET.roas, cost_per_purchase_max: TARGET.cpa, ctr_min_pct: TARGET.ctr });
const panelDays = e => e.level === "campaign" && !QSET && Object.keys(e.days).length ? [e.days] : adsIn(e).map(a => a.days);

function entityPayload(e) {
  const p = { level: e.level, nama: e.name, akun: e.acc.name, delivery: delivery(e).t, budget: e.budget ? `Rp${Math.round(e.budget)} ${e.budgetType}` : "pakai budget level lain",
    mulai: e.start, periode: periodInfo(), target: targetInfo(), total: mObj(M.get(e.id)),
    harian: dailyFrom(panelDays(e)).filter(r => r.m.spend > 0).reverse().map(r => ({ tanggal: r.d, ...mObj(r.m) })),
    penilaian_rule_engine: { verdict: AI.get(e.id).v, alasan: AI.get(e.id).r } };
  if (e.level === "ad") {
    p.primary_text = e.desc;
    p.konten_sama_di_akun_lain = ADS.filter(a => sameContent(a, e) && a !== e).slice(0, 10).map(a => ({ akun: a.acc.name, delivery: delivery(a).t, ...mObj(AM.get(a.id)) }));
  } else {
    p.iklan_di_dalamnya = adsIn(e).sort((x, y) => AM.get(y.id).spend - AM.get(x.id).spend).slice(0, 15)
      .map(a => ({ nama: a.name, delivery: delivery(a).t, primary_text: a.desc.slice(0, 160), ...mObj(AM.get(a.id)) }));
  }
  return p;
}
// Logo Montera (pengganti ikon bintang)
const MLOGO = `<img class="mlogo" src="assets/montera-icon.png" alt="" width="18" height="15">`;
const AI_CFG = CFG.ai || { provider: "gemini" };
const AI_NAME = "Montera AI";
function parseJSONText(text) {
  text = String(text || "").replace(/<think>[\s\S]*?<\/think>/g, "").replace(/```json|```/g, "").trim();
  try { return JSON.parse(text); }
  catch { const a = Math.min(...["{", "["].map(ch => text.indexOf(ch)).filter(i => i >= 0)), b = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]")); return JSON.parse(text.slice(a, b + 1)); }
}
async function askClaude(system, payload) { return askAI(system, [{ role: "user", content: "Data (JSON):\n" + JSON.stringify(payload) }]); }
async function askAI(system, msgs) {   // provider & API key diatur di config.php (server)
  const last = String(msgs[msgs.length - 1]?.content || "").replace(/^\[Filter[^\]]*\]\s*/, "");
  const smalltalk = /^(halo|hallo|hai|hi|hello|hey|p|ping|tes|test|pagi|siang|sore|malam|selamat \w+|makasih|terima ?kasih|thanks|thank you|ok(e|ay)?|sip|mantap)\b[\s\w!.?,]{0,25}$/i.test(last.trim());
  const j = await api("ai", { system, messages: msgs, mode: smalltalk ? "fast" : store.get("ac_ai_mode", "deep") });   // sapaan → jawab cepat
  if (j.error) throw new Error(j.error.message || j.error);
  const out = parseJSONText(j.text);
  if (out && typeof out === "object") out._model = j.model;
  return out;
}
function claudeHTML(e) {
  const r = clGet(e.id);
  if (!r) return `<button class="btn claude full" data-claude="${e.id}">${MLOGO} Analisis mendalam dengan ${AI_NAME}</button>`;
  if (r.loading) return `<div class="cl-card thinking"><div class="th-h">${MLOGO}<b>${AI_NAME} sedang membedah ${esc(LVL[e.level][0])} ini…</b></div><div class="muted sm">Membaca tren harian, hook & hold rate, CPP, cost per ATC, dan perbandingan konten di akun lain.</div></div>`;
  if (r.error) return `<div class="cl-card errc">${AI_NAME} gagal: ${esc(r.error)} <button class="btn sm-btn" data-claude="${e.id}">Coba lagi</button></div>`;
  const x = r.data, v = V[x.verdict] ? x.verdict : "watch";
  return `<div class="cl-card ${V[v].cls}">
    <div class="cl-h"><b>${MLOGO} Analisis ${AI_NAME}</b>${badge(v)}<span class="chip">Keyakinan ${x.confidence ?? "?"}%</span>${x.budget_change_pct != null ? `<span class="chip">Budget ${x.budget_change_pct > 0 ? "+" : ""}${x.budget_change_pct}%</span>` : ""}</div>
    <p class="cl-sum">${esc(x.summary || "")}</p>
    ${x.reasons?.length ? `<h5>Kenapa</h5><ul>${x.reasons.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
    ${x.actions?.length ? `<h5>Yang harus dilakukan</h5><ol>${x.actions.map(t => `<li>${esc(t)}</li>`).join("")}</ol>` : ""}
    ${x.risk ? `<p class="muted sm">⚠ ${esc(x.risk)}</p>` : ""}
    <button class="btn sm-btn" data-claude="${e.id}">Analisis ulang</button>
  </div>`;
}
function refreshClaudeUI() { if (S.panel) { const el = $("#clBox"); if (el) el.innerHTML = claudeHTML(BY_ID.get(S.panel)); } renderAIBox(); renderTable(); }
async function runClaude(id) {
  const e = BY_ID.get(id); if (!e) return;
  const k = clKey(id); CL.set(k, { loading: true }); refreshClaudeUI();
  try { await siapkanHarian([e]); CL.set(k, { data: await askClaude(CL_ONE, entityPayload(e)) }); }
  catch (err) { CL.set(k, { error: err.message }); }
  refreshClaudeUI();
}
S.clBulk = null;
async function runClaudeBulk() {
  const rows = baseRows().filter(e => M.get(e.id).spend > 0).sort((x, y) => M.get(y.id).spend - M.get(x.id).spend).slice(0, 40);
  if (!rows.length) return;
  S.clBulk = { loading: true, n: rows.length }; renderAIBox();
  try { await siapkanHarian(rows); } catch (e) { }   // [cepat] tren harian untuk Montera AI
  const payload = { periode: periodInfo(), target: targetInfo(), level: S.level,
    items: rows.map(e => ({ id: e.id, nama: e.name, akun: e.acc.name, delivery: delivery(e).t, mulai: e.start, budget: e.budget ? Math.round(e.budget) : null, ...mObj(M.get(e.id)),
      harian: RANGE.length > 1 ? dailyFrom(panelDays(e)).filter(r => r.m.spend > 0).reverse().map(r => [r.d, Math.round(r.m.spend), r.m.purch, Math.round(r.m.value), r.m.atc]) : undefined,
      iklan_teratas: e.level === "ad" ? undefined : adsIn(e).sort((x, y) => AM.get(y.id).spend - AM.get(x.id).spend).slice(0, 5).map(a => ({ nama: a.name, ...mObj(AM.get(a.id)) })),
      primary_text: e.level === "ad" ? e.desc.slice(0, 200) : undefined })),
    format_harian: "[tanggal, spend, purchases, conversion_value, adds_to_cart]" };
  try {
    const list = await askClaude(CL_BULK, payload);
    (Array.isArray(list) ? list : []).forEach(x => { if (BY_ID.has(String(x.id))) CL.set(clKey(String(x.id)), { data: { ...x, reasons: [x.summary], actions: [x.action] } }); });
    S.clBulk = { list: (Array.isArray(list) ? list : []).filter(x => BY_ID.has(String(x.id))) };
  } catch (err) { S.clBulk = { error: err.message }; }
  renderAIBox(); renderTable();
}
function clBulkHTML() {
  const b = S.clBulk;
  const btn = `<button class="btn claude" id="clBulkBtn">${MLOGO} Minta ${AI_NAME} nilai ${Math.min(40, baseRows().filter(e => M.get(e.id).spend > 0).length)} ${LVL[S.level][1]} teratas</button>`;
  if (!b) return `<div class="cl-bulk">${btn}<span class="muted sm">${AI_NAME} membaca semua angka + tren lalu menentukan mana yang dinaikkan, diturunkan, atau dimatikan.</span></div>`;
  if (b.loading) return `<div class="cl-bulk thinking"><div class="th-h">${MLOGO}<b>${AI_NAME} sedang menilai ${b.n} ${LVL[S.level][1]}…</b></div><div class="muted sm">Menghitung boncos vs winning dan menyusun prioritas.</div></div>`;
  if (b.error) return `<div class="cl-bulk errc">${AI_NAME} gagal: ${esc(b.error)} ${btn}</div>`;
  return `<div class="cl-bulk"><div class="cl-h"><b>${MLOGO} Prioritas dari ${AI_NAME}</b><span class="muted sm">${periodLabel()} · ${rangeText()}</span>${btn}</div>
    ${b.list.map(x => { const e = BY_ID.get(String(x.id)), v = V[x.verdict] ? x.verdict : "watch"; return `<button class="prow" data-open="${e.id}">${badge(v)}<div><b>${esc(e.name)}</b><small>${esc(e.acc.name)} · ${esc(x.summary)}</small><small class="cl-act">→ ${esc(x.action)}</small></div><span class="pv"><b>${x.budget_change_pct != null ? (x.budget_change_pct > 0 ? "+" : "") + x.budget_change_pct + "%" : ""}</b><small>${x.confidence ?? "?"}% yakin</small></span></button>`; }).join("")}</div>`;
}

// =========================================================
// ROWS
// =========================================================
const levelList = () => S.level === "campaign" ? CAMPAIGNS : S.level === "adset" ? ADSETS : ADS;
const F0 = () => ({ funnel: "all", prod: "all", deliv: "all", verdict: "all", spendMin: "", roasMin: "", roasMax: "", purchMin: "", hasSpend: false, hideReject: false });
S.f = F0();
const escRe = x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const FUNNELS = (CFG.funnels || [{ label: "TOFU", match: ["tofu"] }, { label: "MOFU", match: ["mofu"] }, { label: "BOFU", match: ["bofu"] }, { label: "SHOPEE", match: ["shopee"] }])
  .map(f => ({ ...f, re: new RegExp(`(^|[^a-z0-9])(${f.match.map(escRe).join("|")})`, "i") }));
const campName = e => e.level === "campaign" ? e.name : e.camp.name;
const inFunnel = (e, label) => label === "Lainnya" ? !FUNNELS.some(f => f.re.test(campName(e))) : FUNNELS.find(f => f.label === label)?.re.test(campName(e));
function filterOk(e) {
  const f = S.f, m = M.get(e.id), d = delivery(e).t;
  if (f.funnel !== "all" && !inFunnel(e, f.funnel)) return false;
  if (f.prod !== "all") { const ps = productsOfEnt(e); if (f.prod === "none" ? ps.length : !ps.includes(f.prod)) return false; }
  if (f.deliv !== "all" && (f.deliv === "Active" ? !["Active", "Learning"].includes(d) : d !== f.deliv)) return false;
  if (f.verdict !== "all") { const c = clGet(e.id)?.data; if ((c && V[c.verdict] ? c.verdict : AI.get(e.id).v) !== f.verdict) return false; }
  if (f.hasSpend && !(m.spend > 0)) return false;
  if (f.spendMin !== "" && m.spend < +f.spendMin) return false;
  if (f.purchMin !== "" && m.purch < +f.purchMin) return false;
  if (f.roasMin !== "" && (!m.purch || m.roas < +f.roasMin)) return false;
  if (f.roasMax !== "" && m.purch && m.roas > +f.roasMax) return false;
  if (f.hideReject && /reject/i.test(e.name + " " + (e.camp?.name || ""))) return false;
  return true;
}
const filterCount = () => Object.entries(S.f).filter(([k, v]) => v !== "" && v !== false && v !== "all").length;
// baris tampil: ada spend, ATAU masih aktif, ATAU ada purchase/value di periode itu walau spend Rp0
// (iklan yang sudah off tapi purchase-nya baru tercatat — atribusi 7 hari klik — tetap dihitung seperti Ads Manager)
const baseRows = () => levelList().filter(e => { const m = M.get(e.id); return adsIn(e).length > 0 && (m.spend > 0 || m.purch > 0 || m.value > 0 || isOn(e)) && filterOk(e); });
function visibleRows() {
  let rows = baseRows();
  if (S.view === "ai" && S.aiFilter) rows = rows.filter(e => AI.get(e.id).v === S.aiFilter);
  // [urut-winning 04 Des 2026, Mufti] Winning ads juga bisa diurut per kolom; urutan awal (klik ke-3) = skor Montera AI tertinggi
  if (S.view === "winning") { rows = rows.filter(e => ["scale", "potential"].includes(AI.get(e.id).v)).sort((x, y) => AI.get(y.id).score - AI.get(x.id).score); if (!S.sort.n) return rows; }
  // [urut 02 Des 2026, Mufti] seperti Ads Manager: komponen bersama tabel-urut.js — kosong ("—") SELALU di bawah, stabil (nilai sama = urutan awal → baris tidak loncat saat data diperbarui)
  const { k, dir } = S.sort, col = MCOLS.find(c => c.k === k);
  const kosongSel = html => /^\s*(—|–|-)?\s*$/.test(String(html).replace(/<[^>]*>/g, ""));
  const val = e => { if (k === "name") return e.name; if (k === "ai") return AI.get(e.id).score; if (k === "budget") return e.budget || null;
    const m = M.get(e.id); if (!m) return null; if (col) { if (kosongSel(col.c(m))) return null; const x = col.x(m); return x === null || x === undefined ? null : +x; } return m[k] ?? null; };
  return TabelUrut.urut(rows, val, dir);
}

// =========================================================
// RENDER
// =========================================================
const LOGO = `<span class="plogo"><img src="assets/montera-icon.png" alt="" width="16" height="14"></span>`;
const rangeText = () => S.from === S.to ? (S.from === TODAY ? `${fmtD(S.from)}, 00:00–${hhmm(new Date())}` : fmtD(S.from)) : `${fmtD(S.from)} – ${fmtD(S.to)}`;
const periodLabel = () => S.preset === "custom" ? "Custom" : PRESET[S.preset][0];

function renderHeader() {
  const acc = ACCOUNTS.find(a => a.id === S.acc);
  if (!acc && S.multi.size) { $("#scopeLabel").innerHTML = `${LOGO}<b>${S.multi.size} akun dipilih</b><span class="muted">${ACCOUNTS.filter(x => S.multi.has(x.id)).map(x => esc(x.name)).join(", ")}</span>`; }
  else $("#scopeLabel").innerHTML = acc ? `${LOGO}<b>${esc(acc.name)}</b><span class="muted">ID ${acc.id}</span>` : `${LOGO}<b>Semua akun</b><span class="muted">${ACCOUNTS.filter(pfOk).length} ad accounts${S.brand !== "all" ? " · " + esc(S.brand) : ""}${S.pf !== "all" ? " · " + esc(S.pf) : ""}</span>`;
  const errs = ACCOUNTS.filter(a => a.warn?.jenis === "akses");   // [akses-kuning 29 Okt] hanya akses yang perlu dicek; sementara dicoba ulang diam-diam
  $("#srcBadge").className = "src " + (errs.length ? "warn" : "live");
  const src = S.local ? (S.local === ACCOUNTS.length ? "DATA LOKAL" : `LOKAL ${S.local}/${ACCOUNTS.length}`) : "LIVE";
  const belum = ACCOUNTS.filter(a => a.warn?.jenis === "belum" && pfOk(a));   // [tersimpan-dulu 07 Des] akun yang tanggalnya belum tersimpan semua
  $("#srcBadge").innerHTML = `<span class="flame">🔥</span><b>${src}</b>${errs.length ? ` · ${errs.length} akun akses perlu dicek` : S.local ? " · sinkron Meta" : " · Meta API"}${belum.length ? ` · ${belum.length} akun belum diperbarui` : ""}`;
  if (belum.length) $("#srcBadge").title = "Belum diperbarui: " + belum.map(a => a.name + (a.err ? " (tanpa data)" : "")).join(", ");
  if (!belum.length) $("#srcBadge").title = "Klik untuk lihat log sync per akun";
  const when = d => tglWIB(d) === tglWIB(new Date()) ? hhmm(d) : `${d.toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: WIB })} ${hhmm(d)}`;
  $("#updated").textContent = S.localAt
    ? `Data terakhir diperbarui ${when(S.localAt)}${S.refreshing ? " · memperbarui di background…" : S.busy ? " · memuat…" : ""}`
    : S.lastSync ? `${S.fromCache ? "Data tersimpan" : "Updated"} ${hhmm(S.lastSync)}${S.syncSec != null && !S.fromCache ? ` (${S.syncSec} dtk)` : ""}${S.busy ? " · memperbarui…" : S.to === TODAY ? ` · auto ${CFG.autoRefreshMinutes} mnt` : ""}` : "Menghubungkan…";
  $("#dpLabel").textContent = periodLabel();
  $("#periodRange").textContent = rangeText() + (S.to >= TODAY ? " · Hari ini (sementara, belum masuk laporan)" : "");   // [h1-sheet 22 Okt] laporan resmi = s/d kemarin
  // [mode-ketat 20 Nov, Mufti] angka ⏳ belum valid (periode melewati tanggal yang sudah dicocokkan ke Meta) tampil abu-abu + alasan
  const belumValid = !VALID_SD || S.to > VALID_SD;
  document.body.classList.toggle("angka-belum", belumValid);
  if (belumValid && !GB_ADMIN) $("#periodRange").textContent += " · ⏳ sedang dicek (angka abu-abu masih sementara)";   // [gerbang 28 Nov] tim tanpa istilah teknis
  else if (belumValid) $("#periodRange").textContent += VALID_SD ? ` · ⏳ belum valid: data setelah ${new Date(VALID_SD + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" })} belum dicocokkan ke Meta (abu-abu)` : " · ⏳ belum valid: status validasi belum terbaca";
  else $("#periodRange").textContent += " · ✅ valid (sudah dicocokkan ke Meta)";
  if (gbTahanScope()) $("#periodRange").textContent += GB_ADMIN ? "" : " · sebagian akun sedang dicek";
  const kills = ADS.filter(a => isOn(a) && pfOk(a.acc) && AI.get(a.id)?.v === "kill").length;
  $("#railBadge").textContent = kills; $("#railBadge").hidden = !kills;
}

// [kartu-akun 25 Nov 2026, Mufti] keterangan kartu: tidak dicentang (tidak ikut Total) / sedang dibuka / angka sementara (belum dicocokkan ke Meta) + jam data terakhir
function accNote(a) {
  if (a.err) return "";
  const luar = S.multi.size > 0 && !S.multi.has(a.id);
  const jam = a.localAt ? (tglWIB(a.localAt) === tglWIB(new Date()) ? hhmm(a.localAt) : a.localAt.toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: WIB }) + " " + hhmm(a.localAt)) : (S.lastSync ? hhmm(S.lastSync) : "");
  const sementara = !VALID_SD || S.to > VALID_SD;
  return [luar ? `<b>☐ Tidak dicentang</b> — tidak ikut Total` : "", S.acc === a.id && !luar ? `<b>Sedang dibuka</b> (bingkai biru)` : "",
    gbTahanAkun(a.id) ? `⏳ Sedang dicek` : sementara ? `⏳ ${GB_ADMIN ? "Angka sementara" : "Sedang dicek (angka sementara)"}${jam ? ` · data terakhir ${jam}` : ""}${GB_ADMIN ? " — belum dicocokkan ke Meta" : ""}` : (jam ? `✅ Valid · data terakhir ${jam}` : ""),
    (x => x?.beda?.length ? `<b style="color:#b91c1c">⚠ belum cocok Meta: ${daftarTgl(x.beda)}</b>` : x?.belum?.length ? `⏳ data belum lengkap: ${daftarTgl(x.belum)}` : "")(COCOK && COCOK.dari === S.from ? COCOK.akun?.[a.id] : null),   // [cocok-meta 07 Des]
    GB_ADMIN && GB_TAHAN[a.id] && S.from <= GB_TAHAN[a.id] && GB_TAHAN[a.id] <= S.to ? `<b style="color:#b91c1c">❌ Gagal cek ${GB_TAHAN[a.id].split("-").reverse().join("/")} (tim melihat "sedang dicek")</b>` : ""].filter(Boolean).join("<br>");
}
function accCard(sum, sub, m, extra, sel, attr, live, err, warn, catatan, luar) {
  const id = sum ? "" : (attr.match(/data-acc="([^"]*)"/) || [])[1];
  const picked = id && S.multi.has(id);
  const pick = sum || err ? "" : `<span class="acc-pick ${picked ? "on" : ""}" role="checkbox" aria-checked="${picked}" tabindex="0" data-pick="${id}" title="${picked ? "Dicentang: akun ini ikut digabung ke kartu Total. Klik untuk melepas." : "Kosong = tidak dicentang. Centang untuk menggabungkan beberapa akun ke kartu Total (klik nama kartu = buka 1 akun saja)."}">${picked ? "✓" : ""}</span>`;
  const badge = warn?.jenis === "akses" ? `<span class="acc-warn" title="${esc(warn.pesan || "")}">⚠ akses perlu dicek</span>`
    : warn?.jenis === "belum" && !err ? `<span class="acc-warn" title="${esc(warn.pesan || "")}">⏳ belum diperbarui: ${esc(warn.pesan || "")}</span>` : "";   // [tersimpan-dulu 07 Des]
  const gbT = !err && (sum ? gbTahanScope(S.multi.size ? ACCOUNTS.filter(a => S.multi.has(a.id)) : accsInFilter()) : gbTahanAkun(id));   // [gerbang 28 Nov]
  return `<button class="acc ${sel || picked ? "sel" : ""} ${err || badge ? "warnc" : ""} ${luar ? "luar" : ""}" ${attr}${luar ? ` title="Tidak dicentang — angka akun ini tidak ikut kartu Total"` : sel && !sum ? ` title="Sedang dibuka (bingkai biru): tabel di bawah hanya akun ini"` : ""}>
    <div class="acc-h">${pick}${sum ? `<span class="plogo all">Σ</span>` : LOGO}<div><b>${esc(sub[0])}</b><small>${esc(sub[1])}</small></div>${live != null ? `<i class="ddot ${live ? "on" : "off"}" title="${live} iklan aktif"></i>` : ""}</div>
    ${badge}${err ? `<p class="acc-wp">${esc(err)}${warn?.pesan ? `<br><small>${esc(warn.pesan)}</small>` : ""}</p>` : gbT ? `<p class="acc-wp gb-tahan">⏳ ${GB_TEKS}</p>` : `<div class="acc-m">
      <div><small>Amount spent</small><b>${rp(m.spend)}</b></div>
      <div><small>Conversion value</small><b>${rp(m.value)}</b></div>
      <div><small>Purchase ROAS</small><b class="${!m.spend ? "" : m.roas >= TARGET.roas ? "good" : "bad"}">${m.purch ? f2(m.roas) : "—"}</b></div>
      <div><small>Purchases</small><b>${num(m.purch)}</b></div>
      <div><small>Cost per purchase</small><b>${rp(m.cpa)}</b></div>
      <div><small>Adds to cart</small><b>${num(m.atc)}</b></div>
    </div>`}
    ${catatan ? `<div class="acc-note">${catatan}</div>` : ""}
    <div class="acc-f">${extra}${err ? "" : `<span class="acc-dl" role="button" tabindex="0" title="Download Excel ${esc(sub[0])}" data-export="${sum ? "all" : attr.match(/data-acc="([^"]*)"/)[1]}" data-mode="xlsx"><svg viewBox="0 0 24 24"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14"/></svg>Excel</span>`}</div>
  </button>`;
}
// [centang-akun 19 Nov, Mufti] akun yang tampil sesuai tab brand/grup & pencarian akun (urutan tetap = config)
function accsInFilter() {
  let accs = ACCOUNTS.filter(a => pfOk(a) && (a.name + " " + a.id + " " + a.pf).toLowerCase().includes(S.accQ));
  if (S.q) accs = accs.filter(a => a.ads.some(qOk));
  return accs;
}
function accTotalGroup(accs) {   // kartu Total (ikut berubah saat centang) — satu-satunya bagian daftar akun yang digambar ulang saat centang
  const totAccs = S.multi.size ? accs.filter(a => S.multi.has(a.id)) : accs;
  const tot = sumM(totAccs.filter(a => !a.err).map(accMetrics));
  const allAds = totAccs.flatMap(a => a.ads.filter(qOk));
  const qInfo = ads => S.q ? `<span class="qtag">"${esc(S.q)}": ${ads.length} iklan · ${new Set(ads.map(a => a.camp.id)).size} campaign</span>` : "";
  return `<div class="acc-group"><div class="acc-group-label">${S.q ? `Total "${esc(S.q)}"` : "Total"} · ${periodLabel()}</div><div class="acc-row">${accCard(true, S.multi.size ? [`${S.multi.size} akun dipilih`, totAccs.map(a => a.name.replace(/PREPARE CPAS - |CPAS - SKINLYFE /i, "")).join(", ")] : [S.q ? `${accs.length} akun cocok` : "Semua akun", `${accs.length} ad accounts`], tot, qInfo(allAds) + (S.multi.size ? `<span class="acc-clear" role="button" tabindex="0" data-pickclear="1">✕ Hapus pilihan</span>` : ""), !S.acc, `data-acc=""`, null)}</div></div>`;
}
function renderAccounts() {
  const pfs = [...new Set(ACCOUNTS.map(a => a.pf))];
  const brands = [...new Set(ACCOUNTS.map(a => a.brand))];
  const inBrand = ACCOUNTS.filter(a => S.brand === "all" || a.brand === S.brand);
  const groups2 = [...new Set(inBrand.map(a => a.pf))];
  $("#pfPills").innerHTML =
    [["all", "Semua brand", ACCOUNTS.length], ...brands.map(b => [b, b, ACCOUNTS.filter(a => a.brand === b).length])]
      .map(([k, t, n]) => `<button class="pill brand ${S.brand === k ? "on" : ""}" data-brand="${esc(k)}">${esc(t)}<span>${n}</span></button>`).join("") +
    (S.brand !== "all" && groups2.length > 1 ? `<span class="pill-sep"></span>` + [["all", `Semua ${S.brand}`, inBrand.length], ...groups2.map(p => [p, p, inBrand.filter(a => a.pf === p).length])]
      .map(([k, t, n]) => `<button class="pill ${S.pf === k ? "on" : ""}" data-pf="${esc(k)}">${esc(t)}<span>${n}</span></button>`).join("") : "");
  $("#pfPills").innerHTML += `<span class="pill-sep"></span><button class="pill" data-pickall="1" title="Centang semua akun yang tampil (sesuai tab brand & pencarian)">☑ Pilih semua (sesuai filter)</button><button class="pill" data-pickclear="1" title="Kosongkan semua centang akun">Kosongkan</button>`;
  const accs = accsInFilter();
  let html = accTotalGroup(accs);
  const qInfo = ads => S.q ? `<span class="qtag">"${esc(S.q)}": ${ads.length} iklan · ${new Set(ads.map(a => a.camp.id)).size} campaign</span>` : "";
  const groups = {};
  accs.forEach(a => (groups[a.pf] ||= []).push(a));
  Object.entries(groups).forEach(([pf, list]) => {
    html += `<div class="acc-group"><div class="acc-group-label">${esc(list[0].brand !== pf ? list[0].brand + " · " + pf : pf)} · ${list.length}</div><div class="acc-row">` + list.map(a => {
      const ads = a.ads.filter(qOk), live = ads.filter(isOn).length;
      const s = ads.filter(x => AI.get(x.id)?.v === "scale").length, k = ads.filter(x => isOn(x) && AI.get(x.id)?.v === "kill").length;
      // [kartu-akun 25 Nov 2026, Mufti] ▲/■ = rekomendasi Montera AI per iklan; tooltip + klik = buka daftar iklannya (akun ini + filter Rekomendasi)
      const extra = qInfo(ads) + (s ? `<span class="vb v-scale" role="button" tabindex="0" data-vlist="scale" data-vacc="${a.id}" title="▲ ${s} = ${s} iklan yang direkomendasikan ${AI_NAME} untuk DINAIKKAN budget (scale): ROAS & purchase kuat. Klik untuk lihat daftar iklannya.">▲ ${s}</span>` : "")
        + (k ? `<span class="vb v-kill" role="button" tabindex="0" data-vlist="kill" data-vacc="${a.id}" title="■ ${k} matikan = ${k} iklan yang MASIH AKTIF tapi direkomendasikan ${AI_NAME} untuk dimatikan (spend tanpa hasil / rugi). Klik untuk lihat daftar iklannya.">■ ${k} matikan</span>` : "")
        + (!S.q && !s && !k ? `<span class="muted">${live} iklan aktif</span>` : "");
      const luar = S.multi.size > 0 && !S.multi.has(a.id);
      return accCard(false, [a.name, `ID: ${a.id}`], a.err ? null : accMetrics(a), a.err ? "" : extra, S.acc === a.id, `data-acc="${a.id}"`, a.err ? null : live, a.err, a.warn, accNote(a), luar);
    }).join("") + `</div></div>`;
  });
  $("#accStrip").innerHTML = accs.length ? html : `<p class="muted pad">${S.busy && !S.lastSync ? "Mengambil data akun…" : `Tidak ada akun yang cocok${S.q ? ` dengan "${esc(S.q)}"` : ""}.`}</p>`;
}


function renderFilters() {
  const f = S.f, n = filterCount();
  $("#filters").innerHTML = `
    <label>Funnel <select data-f="funnel">${["all", ...FUNNELS.map(x => x.label), "Lainnya"].map(v => `<option value="${v}" ${f.funnel === v ? "selected" : ""}>${v === "all" ? "Semua" : v}</option>`).join("")}</select></label>
    <label>Produk <select data-f="prod"><option value="all">Semua</option>${PRODUCTS.map(p => `<option value="${esc(p.label)}" ${f.prod === p.label ? "selected" : ""}>${esc(p.label)}</option>`).join("")}<option value="${PROD_KATALOG}" ${f.prod === PROD_KATALOG ? "selected" : ""}>${PROD_KATALOG}</option><option value="${PROD_UMUM}" ${f.prod === PROD_UMUM ? "selected" : ""}>${PROD_UMUM}</option><option value="${PROD_KATALOG_SISA}" ${f.prod === PROD_KATALOG_SISA ? "selected" : ""}>${PROD_KATALOG_SISA}</option><option value="none" ${f.prod === "none" ? "selected" : ""}>${PROD_BELUM}</option></select></label>
    <label>Delivery <select data-f="deliv">${["all", "Active", "Off", "Rejected", "In review", "Error"].map(v => `<option value="${v}" ${f.deliv === v ? "selected" : ""}>${v === "all" ? "Semua" : v}</option>`).join("")}</select></label>
    <label>Rekomendasi <select data-f="verdict"><option value="all">Semua</option>${Object.keys(V).map(k => `<option value="${k}" ${f.verdict === k ? "selected" : ""}>${V[k].label}</option>`).join("")}</select></label>
    <label>Spend ≥ <input type="number" min="0" step="1000" data-f="spendMin" value="${f.spendMin}" placeholder="Rp"></label>
    <label>ROAS <input type="number" min="0" step="0.1" data-f="roasMin" value="${f.roasMin}" placeholder="min"> – <input type="number" min="0" step="0.1" data-f="roasMax" value="${f.roasMax}" placeholder="max"></label>
    <label>Purchases ≥ <input type="number" min="0" step="1" data-f="purchMin" value="${f.purchMin}"></label>
    <label class="ck"><input type="checkbox" data-f="hasSpend" ${f.hasSpend ? "checked" : ""}> Hanya yang ada spend</label>
    <label class="ck"><input type="checkbox" data-f="hideReject" ${f.hideReject ? "checked" : ""}> Sembunyikan "REJECT"</label>
    ${n ? `<button class="btn sm-btn" id="fReset">Reset filter (${n})</button>` : ""}`;
}


function renderFunnels() {
  const camps = CAMPAIGNS.filter(c => adsIn(c).length && M.get(c.id).spend > 0);
  const groups = [...FUNNELS.map(f => ({ label: f.label, hint: f.match.join(", "), list: camps.filter(c => f.re.test(c.name)) })),
    { label: "Lainnya", hint: "tidak mengandung kata funnel", list: camps.filter(c => !FUNNELS.some(f => f.re.test(c.name))) }];
  // pembagi = TOTAL spend seluruh iklan di akun yang sedang dilihat (bukan cuma campaign yang cocok)
  const total = QSET ? sumM(ADS.filter(a => scopeOk(a) && qOk(a)).map(a => AM.get(a.id))) : sumM(scopedAccounts().filter(a => !a.err && a.loaded).map(accMetrics));
  $("#funnels").innerHTML = `<div class="fn-h"><b>Per funnel</b><span class="muted sm">dari nama campaign · total spend ${rp(total.spend)} · ${periodLabel()}${S.q ? ` · "${esc(S.q)}"` : ""} · klik untuk filter</span></div><div class="fn-row">` +
    groups.map(g => {
      const m = sumM(g.list.map(c => M.get(c.id))), share = total.spend ? m.spend / total.spend * 100 : 0;
      return `<button class="fn ${S.f.funnel === g.label ? "on" : ""} ${!g.list.length ? "empty" : ""}" data-funnel="${g.label}" title="Kata kunci: ${esc(g.hint)}">
        <div class="fn-t"><b>${g.label}</b><span>${g.list.length} campaign · <b class="fn-pct">${share.toFixed(1)}%</b> dari total</span></div>
        <div class="fn-m"><div><small>Spend</small><b>${rpS(m.spend)}</b></div><div><small>Value</small><b>${rpS(m.value)}</b></div><div><small>ROAS</small><b class="${!m.purch ? "" : m.roas >= TARGET.roas ? "good" : "bad"}">${m.purch ? f2(m.roas) : "—"}</b></div><div><small>Purch.</small><b>${num(m.purch)}</b></div><div><small>CPA</small><b>${rpS(m.cpa)}</b></div><div><small>ATC</small><b>${num(m.atc)}</b></div></div>
        <div class="fn-bar"><i style="width:${share}%"></i></div></button>`;
    }).join("") + `</div>`;
  if (gbTahanScope(QSET ? [...new Set(ADS.filter(a => scopeOk(a) && qOk(a)).map(a => a.acc))] : scopedAccounts())) {   // [gerbang 28 Nov] cakupan memuat akun gagal cek → angka funnel ditahan dari tim
    const sm = $("#funnels .fn-h .muted"); if (sm) sm.textContent = `dari nama campaign · ⏳ sedang dicek · ${periodLabel()} · klik untuk filter`;
    document.querySelectorAll("#funnels .fn-m").forEach(x => { x.innerHTML = `<div class="gb-tahan">⏳ sedang dicek</div>`; });
    document.querySelectorAll("#funnels .fn-pct").forEach(x => { x.textContent = "–"; });
    document.querySelectorAll("#funnels .fn-bar i").forEach(x => { x.style.width = "0"; });
  }
}

function renderViews() {
  const views = [["all", "All ads"], ["ai", `${MLOGO} Montera AI`], ["winning", "🏆 Winning ads"], ["content", "▶ Winning content"], ["daily", "📅 Rekap harian"], ["check", "🔍 Cek data"]];
  $("#views").innerHTML = views.map(([k, t]) => `<button class="view ${S.view === k ? "on" : ""}" data-view="${k}">${t}</button>`).join("");
  $$("#levelTabs button").forEach(b => { b.classList.toggle("on", b.dataset.level === S.level); b.disabled = ["content", "daily", "check"].includes(S.view); });
}

function renderQSummary() {
  const box = $("#qSummary");
  if (!S.q) { box.innerHTML = ""; return; }
  const ads = ADS.filter(a => scopeOk(a) && qOk(a)), m = sumM(ads.map(a => AM.get(a.id)));
  const accs = [...new Set(ads.map(a => a.acc))], cnt = k => ads.filter(a => AI.get(a.id).v === k).length;
  if (gbTahanScope(accs)) { box.innerHTML = `<div class="qbox"><div class="qbox-h"><b>"${esc(S.q)}"</b> ditemukan di <b>${ads.length} iklan</b> · ${accs.length} akun</div><div class="qbox-m"><span class="gb-tahan">⏳ ${GB_TEKS}</span></div></div>`; return; }   // [gerbang 28 Nov]
  box.innerHTML = `<div class="qbox">
    <div class="qbox-h"><b>"${esc(S.q)}"</b> ditemukan di <b>${ads.length} iklan</b> · ${new Set(ads.map(a => a.camp.id)).size} campaign · ${accs.length} akun · <span class="muted">${periodLabel()} (${rangeText()})</span></div>
    <div class="qbox-m"><span>Amount spent <b>${rp(m.spend)}</b></span><span>Purchases <b>${num(m.purch)}</b></span><span>Conversion value <b>${rp(m.value)}</b></span><span>Purchase ROAS <b class="${m.roas >= TARGET.roas ? "good" : "bad"}">${m.purch ? f2(m.roas) : "—"}</b></span><span>Cost per purchase <b>${rp(m.cpa)}</b></span><span>Adds to cart <b>${num(m.atc)}</b></span><span>Iklan aktif <b>${ads.filter(isOn).length}</b></span></div>
    <div class="chips">${Object.keys(V).filter(cnt).map(k => `<span class="vb ${V[k].cls}">${V[k].icon} ${V[k].label} ${cnt(k)}</span>`).join("")}</div>
    <p class="muted sm note">Angka pencarian = jumlah per iklan. Bisa sedikit di atas Ads Manager karena Meta men-dedup purchase yang sama dari beberapa iklan.</p>
  </div>`;
}

function renderAIBox() {
  const box = $("#aiBox");
  if (S.view !== "ai") { box.innerHTML = ""; return; }
  const rows = baseRows(), g = k => rows.filter(e => AI.get(e.id).v === k);
  const sub = {
    scale: l => `Value ${rpS(sumM(l.map(e => M.get(e.id))).value)}`,
    potential: l => `Spend ${rpS(sumM(l.map(e => M.get(e.id))).spend)}`,
    optimize: l => `Spend ${rpS(sumM(l.map(e => M.get(e.id))).spend)}`,
    kill: l => { const m = sumM(l.map(e => M.get(e.id))); return `Boncos ±${rpS(Math.max(0, m.spend - m.value))}`; },
    watch: () => "Data belum cukup"
  };
  const killLive = g("kill").filter(isOn);
  box.innerHTML = `<div class="ai-tiles">${Object.keys(V).map(k => `<button class="tile ${V[k].cls} ${S.aiFilter === k ? "on" : ""}" data-ai="${k}"><span class="tl">${V[k].icon} ${V[k].label}</span><b>${g(k).length}</b><small>${sub[k](g(k))}</small></button>`).join("")}</div>
    <div class="ai-bar">
      <span class="muted">Dinilai dari ${periodLabel()} (${rangeText()}). Target:</span>
      <label>ROAS ≥ <input type="number" step="0.1" min="0" id="tRoas" value="${TARGET.roas}"></label>
      <label>Cost/purchase ≤ Rp <input type="number" step="1000" min="0" id="tCpa" value="${TARGET.cpa}"></label>
      <label>CTR ≥ <input type="number" step="0.1" min="0" id="tCtr" value="${TARGET.ctr}">%</label>
      <button class="btn sm-btn" id="tSave">Terapkan</button>
      <span class="muted sm">Minimal spend untuk keputusan: ${rp(minSpend())}</span>
      <div class="spacer"></div>
      ${S.aiFilter === "kill" && killLive.length ? `<button class="btn danger" id="killAll">Matikan semua (${killLive.length})</button>` : ""}
    </div>${clBulkHTML()}`;
}

// ---------- TABLE ----------
const COLS = [
  { k: "name", t: () => LVL[S.level][2], cls: "c-name" },
  { k: "delivery", t: () => "Delivery", nosort: 1 },
  { k: "ai", t: () => "Rekomendasi AI" },
  { k: "budget", t: () => "Budget", n: 1 }
];
const SORT_AWAL = { k: "spend", dir: -1 };   // [urut 02 Des] urutan awal halaman (klik ke-3 kembali ke sini)
const ROAS_KECIL = 50000;   // [urut 02 Des] spend < Rp50.000 → ROAS belum bisa jadi patokan (angka TIDAK diubah, hanya keterangan)
const pct = v => v ? f2(v) + "%" : "—";
const MCOLS = [   // urutan sama dengan view "Columns: CPAS" di Ads Manager
  { k: "spend", t: "Amount spent", c: m => rp(m.spend), f: t => [rp(t.spend), "Total spent"], x: m => Math.round(m.spend) },
  { k: "purch", t: "Purchases with shared items", c: m => m.purch ? num(m.purch) : "—", f: t => [num(t.purch), "Total"], x: m => m.purch },
  { k: "value", t: "Purchases conversion value", c: m => rp(m.value), f: t => [rp(t.value), "Total"], x: m => Math.round(m.value) },
  { k: "roas", t: "Purchase ROAS", c: m => `<b class="${!m.purch ? "" : m.roas >= TARGET.roas ? "good" : "bad"}"${m.purch && m.spend < ROAS_KECIL ? ` title="Spend masih kecil (${rp(m.spend)}), ROAS belum bisa jadi patokan"` : ""}>${m.purch ? f2(m.roas) : "—"}${m.purch && m.spend < ROAS_KECIL ? ' <small class="roas-kecil" aria-label="spend masih kecil">ⓘ</small>' : ""}</b>`, f: t => [t.purch ? f2(t.roas) : "—", "Average"], x: m => m.spend ? +m.roas.toFixed(2) : null },
  { k: "cpatc", t: "Cost per ATC", c: m => rp(m.cpatc), f: t => [rp(t.cpatc), "Per action"], x: m => m.cpatc ? Math.round(m.cpatc) : null },
  { k: "cpvc", t: "Cost per VC", c: m => rp(m.cpvc), f: t => [rp(t.cpvc), "Per action"], x: m => m.cpvc ? Math.round(m.cpvc) : null },
  { k: "cpc", t: "CPC (link)", c: m => rp(m.cpc), f: t => [rp(t.cpc), "Per action"], x: m => m.cpc ? Math.round(m.cpc) : null },
  { k: "cpa", t: "CPP", c: m => rp(m.cpa), f: t => [rp(t.cpa), "Per purchase"], x: m => m.cpa ? Math.round(m.cpa) : null },
  { k: "hook", t: "Hook rate", c: m => pct(m.hook), f: t => [pct(t.hook), "3 dtk / impr."], x: m => +m.hook.toFixed(2) },
  { k: "hold", t: "Hold rate", c: m => pct(m.hold), f: t => [pct(t.hold), "ThruPlay / impr."], x: m => +m.hold.toFixed(2) },
  { k: "freq", t: "Frequency", c: m => m.freq ? f2(m.freq) : "—", f: t => [t.freq ? f2(t.freq) : "—", "Rata-rata"], x: m => m.freq ? +m.freq.toFixed(2) : null },
  { k: "atc", t: "Adds to cart", c: m => m.atc ? num(m.atc) : "—", f: t => [num(t.atc), "Total"], x: m => m.atc },
  { k: "vc", t: "Content views", c: m => m.vc ? num(m.vc) : "—", f: t => [num(t.vc), "Total"], x: m => m.vc },
  { k: "ctr", t: "CTR (link)", c: m => m.impr ? f2(m.ctr) + "%" : "—", f: t => [t.impr ? f2(t.ctr) + "%" : "—", "Per impr."], x: m => +m.ctr.toFixed(2) },
  { k: "impr", t: "Impressions", c: m => num(m.impr), f: t => [num(t.impr), "Total"], x: m => m.impr }
];
const ikonUrut = k => `<span class="tu-i${S.sort.n && S.sort.k === k ? " on" : ""}" aria-hidden="true">${TabelUrut.ikon(S.sort, k)}</span>`;   // [urut 02 Des] ▼ ▲ aktif, ⇅ samar
const ariaUrut = k => `aria-sort="${TabelUrut.judulAria(S.sort, k)}" tabindex="0"`;
const mhead = sortable => MCOLS.map(c => `<th class="num" ${sortable ? `data-sort="${c.k}" ${ariaUrut(c.k)}` : ""}>${c.t}${sortable ? ikonUrut(c.k) : ""}</th>`).join("");
function thumb(ad) {
  if (ad.thumb) return `<img class="thumb" src="${esc(ad.thumb)}" alt="" loading="lazy">`;
  const hue = [...(ad.ck || ad.name)].reduce((h, c) => h + c.charCodeAt(0), 0) % 360;
  return `<span class="thumb" style="--h:${hue}">▶</span>`;
}
function budgetCell(e) {
  if (e.budget) return `${rp(e.budget)}<small>${e.budgetType}</small>`;
  if (e.level === "campaign") return `<span class="muted sm">Using ad set budget</span>`;
  if (e.level === "adset") return `<span class="muted sm">Using campaign budget</span>`;
  return `<span class="muted sm">${e.adset.budget ? "Using ad set budget" : "Using campaign budget"}</span>`;
}
const mcells = m => MCOLS.map(c => `<td class="num">${c.c(m)}</td>`).join("");
const mfoot = t => MCOLS.map(c => { const [v, sm] = c.f(t); return `<td class="num"><b>${v}</b><small>${sm}</small></td>`; }).join("");

// [cepat 19 Nov, Mufti] selama memuat: skeleton abu (bukan baris Rp0 / "Belum ada spend"); tabel 50 baris dulu, sisanya saat di-scroll
function skeletonRows(n) { return Array.from({ length: n }, () => `<tr class="skel"><td class="c-chk"></td><td class="c-tog"></td><td class="c-name"><i class="sk" style="width:${40 + Math.round(Math.random() * 40)}%"></i><i class="sk sm"></i></td>${"<td><i class=\"sk\"></i></td>".repeat(6)}</tr>`).join(""); }
const BARIS_AWAL = 50, BARIS_TAMBAH = 100;
let tabelSisa = null, tabelObs = null;
function tambahBaris() {
  if (!tabelSisa || !tabelSisa.list.length) return;
  const pot = tabelSisa.list.splice(0, BARIS_TAMBAH), tb = $("#tbody"), sen = tb.querySelector("tr.lanjut");
  sen?.insertAdjacentHTML("beforebegin", pot.map(tabelSisa.html).join(""));
  if (!tabelSisa.list.length) sen?.remove(); else sen.querySelector("td").textContent = `Memuat ${tabelSisa.list.length} baris lagi saat di-scroll…`;
}
function renderTable() {
  { const mx = $("#cocokMatriks"); if (mx && S.view !== "check") mx.hidden = true; }   // [cocok-meta 07 Des]
  if (!S.lastSync || S.memuatPeriode) { if (!$("#tbody tr.skel")) { $("#thead").innerHTML = ""; $("#tbody").innerHTML = skeletonRows(8); $("#tfoot").innerHTML = ""; } return; }
  if (S.view === "content") { renderContent(); return gbMask(); }   // [gerbang 28 Nov]
  if (S.view === "daily") { renderDaily(); return gbMask(); }
  if (S.view === "check") return renderCheck();
  const rows = visibleRows(), allSel = rows.length && rows.every(e => S.sel.has(e.id));
  $("#thead").innerHTML = `<tr><th class="c-chk"><input type="checkbox" id="chkAll" ${allSel ? "checked" : ""} aria-label="Pilih semua"></th><th class="c-tog">Off / On</th>${COLS.map(c =>
    `<th class="${c.cls || ""} ${c.n ? "num" : ""}" ${c.nosort ? "" : `data-sort="${c.k}" ${ariaUrut(c.k)}`}>${c.t()}${c.nosort ? "" : ikonUrut(c.k)}</th>`).join("")}${mhead(true)}</tr>`;
  const barisHTML = (e, i) => {
    const m = M.get(e.id), ai = AI.get(e.id), d = delivery(e), n = adsIn(e).length, part = S.q && e.level !== "ad" && n < e.ads.length;
    const sub = e.level === "ad"
      ? `<div class="sub">${esc(e.acc.name)} · ${esc(e.camp.name)}</div><div class="desc">${esc(e.desc)}</div>`
      : `<div class="sub">${esc(e.acc.name)}${e.level === "adset" ? " · " + esc(e.camp.name) : ""} · ${part ? `<b>${n} dari ${e.ads.length} iklan cocok</b>` : `${e.ads.length} iklan`}</div>`;
    return `<tr data-id="${e.id}" class="${S.sel.has(e.id) ? "sel" : ""}">
      <td class="c-chk"><input type="checkbox" data-chk="${e.id}" ${S.sel.has(e.id) ? "checked" : ""} aria-label="Pilih"></td>
      <td class="c-tog"><button class="tog ${e.on ? "on" : ""}" data-tog="${e.id}" role="switch" aria-checked="${e.on}" aria-label="On/Off"></button></td>
      <td class="c-name"><div class="nm">${e.level === "ad" ? thumb(e) : ""}<div><span class="rank" title="Urutan">#${i + 1}</span><a data-open="${e.id}">${esc(e.name)}</a>${sub}</div></div></td>
      <td><span class="dl ${d.c}"><i></i>${d.t}</span></td>
      <td class="c-ai">${(() => { const c = clGet(e.id)?.data; return c ? `<span class="clv">${MLOGO} ${AI_NAME}</span>${badge(V[c.verdict] ? c.verdict : "watch")}<div class="why">${esc(c.summary || "")}</div>` : `${badge(ai.v)}<div class="why">${esc(ai.r[0])}</div>`; })()}</td>
      <td class="num">${budgetCell(e)}</td>${gbTahanAkun(e.acc?.id) ? gbSel(MCOLS.length) : mcells(m)}</tr>`;   // [gerbang 28 Nov] akun gagal cek → tim "sedang dicek"
  };
  const awal = rows.slice(0, BARIS_AWAL), sisa = rows.slice(BARIS_AWAL);
  let i0 = BARIS_AWAL; tabelSisa = { list: sisa.map(e => e), html: e => barisHTML(e, i0++) };
  $("#tbody").innerHTML = rows.length ? awal.map(barisHTML).join("") + (sisa.length ? `<tr class="lanjut"><td colspan="${COLS.length + MCOLS.length + 2}" class="empty">Memuat ${sisa.length} baris lagi saat di-scroll…</td></tr>` : "")
    : `<tr><td colspan="${COLS.length + MCOLS.length + 2}" class="empty">Tidak ada ${LVL[S.level][1]} dengan delivery untuk filter & tanggal ini.</td></tr>`;
  tabelObs?.disconnect();
  const sen = $("#tbody tr.lanjut");
  if (sen) { tabelObs = new IntersectionObserver(en => { if (en.some(x => x.isIntersecting)) { tambahBaris(); const n = $("#tbody tr.lanjut"); if (n) { tabelObs.disconnect(); tabelObs.observe(n); } } }, { root: $(".table-wrap"), rootMargin: "400px" }); tabelObs.observe(sen); }
  // footer = total akun (dedup Meta, sama dengan Ads Manager) kalau tanpa pencarian/filter AI
  const accLevel = !QSET && S.view === "all";
  const t = accLevel ? sumM(scopedAccounts().filter(a => !a.err).map(accMetrics)) : sumM(rows.map(e => M.get(e.id)));
  $("#tfoot").innerHTML = `<tr><td class="c-chk"></td><td class="c-tog"></td><td class="c-name"><b>Results from ${rows.length} ${LVL[S.level][1]}</b><div class="sub">${accLevel ? "Total akun (sama dengan Ads Manager)" : "Jumlah baris"} · ${rangeText()}</div></td><td></td><td></td><td></td>${mfoot(t)}</tr>`;
  gbMask();   // [gerbang 28 Nov] total ikut ditahan kalau cakupan memuat akun yang gagal cek
  renderSel();
}

// [konten-meta 07 Des 2026, Mufti] cara pengelompokan Winning content (tampil di kaki tabel & sheet "Cara baca" Excel) — setara filter Ads Manager
const KONTEN_CARA = "Winning content: 1 baris = NAMA IKLAN yang sama persis (huruf besar/kecil & akhiran '- Copy' diabaikan) dari SEMUA akun yang tercentang, per PRODUK. "
  + "Bukan per creative ID, bukan 'mengandung': 'stitch 01D', 'stitch 01D B2' dan 'stitch 01D - tofu' = 3 baris berbeda. "
  + "Setara di Ads Manager: pilih semua akun yang sama, tab Ads, filter Nama iklan = nama itu (sama persis), rentang tanggal sama, atribusi 7-day click / 1-day view, kolom Purchases with shared items. "
  + "Iklan katalog tanpa kode produk dipecah per produk dari breakdown Meta (spend/purchase/value), sisanya baris 'Katalog (produk tidak dirinci Meta)'; iklan bundle dibagi rata. "
  + "Jumlah semua baris dengan nama yang sama = angka Ads Manager.";
function renderContent() {
  const ads = ADS.filter(a => scopeOk(a) && qOk(a)), groups = {};
  ads.forEach(a => potongIklan(a).forEach(({ prod, m }) => { const x = (groups[a.ck + "|" + prod] ||= { name: a.name, prod, ads: [], ms: [] }); x.ads.push(a); x.ms.push(m); }));   // [naming-produk] konten + produk (katalog dipecah)
  const rows = Object.values(groups).map(g => ({ ...g, m: sumM(g.ms), accs: [...new Set(g.ads.map(a => a.acc))] }))
    .filter(g => g.m.spend > 0 || g.m.purch > 0 || g.m.value > 0).sort((x, y) => (y.m.purch ? y.m.roas : -1) - (x.m.purch ? x.m.roas : -1) || y.m.spend - x.m.spend);
  // [urut-konten 04 Des 2026, Mufti] Winning content bisa diurut per kolom (1× tertinggi, 2× terendah, 3× urutan awal = ROAS terbaik); baris total di tfoot tidak ikut
  if (S.sort.n) { const { k, dir } = S.sort, col = MCOLS.find(c => c.k === k), kosong = h => /^\s*(—|–|-)?\s*$/.test(String(h).replace(/<[^>]*>/g, ""));
    const val = g => k === "name" ? g.name : k === "akun" ? g.accs.length : (col ? (kosong(col.c(g.m)) ? null : (x => x === null || x === undefined ? null : +x)(col.x(g.m))) : (g.m[k] ?? null));
    rows.splice(0, rows.length, ...TabelUrut.urut(rows, val, dir)); }
  $("#thead").innerHTML = `<tr><th class="c-chk"></th><th class="c-tog">#</th><th class="c-name" data-sort="name" ${ariaUrut("name")}>Konten (nama iklan)${ikonUrut("name")}</th><th data-sort="akun" ${ariaUrut("akun")}>Dipakai di${ikonUrut("akun")}</th><th>Rekomendasi per iklan</th>${mhead(true)}</tr>`;
  const kontenHTML = (g, i) => {
    const cnt = k => g.ads.filter(a => AI.get(a.id).v === k).length;
    return `<tr data-content="${esc(g.ads[0].ck)}">
      <td class="c-chk"></td><td class="c-tog"><span class="rank">${i + 1}</span></td>
      <td class="c-name"><div class="nm">${thumb(g.ads[0])}<div><a>${esc(g.name)}</a> <span class="chip">${esc(g.prod)}</span><div class="desc">${esc(g.ads[0].desc)}</div></div></div></td>
      <td><b>${g.accs.length} akun</b> · ${g.ads.length} iklan<div class="chips sm">${g.accs.slice(0, 4).map(a => `<span class="chip">${esc(a.name)}</span>`).join("")}${g.accs.length > 4 ? `<span class="chip">+${g.accs.length - 4}</span>` : ""}</div></td>
      <td><div class="chips sm">${Object.keys(V).filter(cnt).map(k => `<span class="vb ${V[k].cls}">${V[k].icon} ${cnt(k)}</span>`).join("")}</div></td>${mcells(g.m)}</tr>`;
  };
  // [tersimpan-dulu 07 Des 2026] 50 baris dulu, sisanya saat di-scroll (1 Agu–6 Des = ±3.000 konten → dulu semua dirender sekaligus)
  const awalK = rows.slice(0, BARIS_AWAL), sisaK = rows.slice(BARIS_AWAL); let iK = BARIS_AWAL; tabelSisa = { list: sisaK.slice(), html: g => kontenHTML(g, iK++) };
  $("#tbody").innerHTML = rows.length ? awalK.map(kontenHTML).join("") + (sisaK.length ? `<tr class="lanjut"><td colspan="${MCOLS.length + 5}" class="empty">Memuat ${sisaK.length} baris lagi saat di-scroll…</td></tr>` : "")
    : `<tr><td colspan="${MCOLS.length + 5}" class="empty">Belum ada konten dengan spend di tanggal ini.</td></tr>`;
  tabelObs?.disconnect();
  const senK = $("#tbody tr.lanjut");
  if (senK) { tabelObs = new IntersectionObserver(en => { if (en.some(x => x.isIntersecting)) { tambahBaris(); const n = $("#tbody tr.lanjut"); if (n) { tabelObs.disconnect(); tabelObs.observe(n); } } }, { root: $(".table-wrap"), rootMargin: "400px" }); tabelObs.observe(senK); }
  $("#tfoot").innerHTML = `<tr><td class="c-chk"></td><td class="c-tog"></td><td class="c-name"><b>${rows.length} konten</b><div class="sub" title="${esc(KONTEN_CARA)}">1 baris = nama iklan PERSIS sama (semua akun) + produk · ⓘ cara cocokkan ke Ads Manager</div></td><td></td><td></td>${mfoot(sumM(rows.map(g => g.m)))}</tr>`;
  renderSel();
}

function dailyFrom(daysList) {
  return RANGE.slice().reverse().map(d => {
    const m = zero(); daysList.forEach(days => { const x = days[d]; if (x) addX(m, x); });
    return { d, m: derive(m) };
  });
}
const dailySource = () => QSET ? ADS.filter(a => scopeOk(a) && qOk(a)).map(a => a.days) : scopedAccounts().filter(a => !a.err).map(a => a.days);
function renderDaily() {
  if (QSET) { const ents = ADS.filter(a => scopeOk(a) && qOk(a)); if (ents.some(perluHarian)) { $("#tbody").innerHTML = skeletonRows(6); siapkanHarian(ents).then(() => { if (S.view === "daily") renderTable(); }).catch(() => {}); return; } }
  let rows = dailyFrom(dailySource());
  // [urut-harian 04 Des 2026, Mufti] Rekap harian bisa diurut per kolom (3× = urutan tanggal awal); Total di tfoot tidak ikut
  if (S.sort.n) { const { k, dir } = S.sort, col = MCOLS.find(c => c.k === k), kosong = h => /^\s*(—|–|-)?\s*$/.test(String(h).replace(/<[^>]*>/g, ""));
    rows = TabelUrut.urut(rows, ({ d, m }) => k === "name" ? d : col ? (kosong(col.c(m)) ? null : (x => x === null || x === undefined ? null : +x)(col.x(m))) : (m[k] ?? null), dir); }
  $("#thead").innerHTML = `<tr><th class="c-chk"></th><th class="c-tog"></th><th class="c-name" data-sort="name" ${ariaUrut("name")}>Tanggal${ikonUrut("name")}</th><th></th>${mhead(true)}</tr>`;
  $("#tbody").innerHTML = rows.map(({ d, m }) => `<tr class="norow"><td class="c-chk"></td><td class="c-tog"></td><td class="c-name"><b>${fmtDay(d)}</b>${d === TODAY ? `<div class="sub">s.d. ${hhmm(S.lastSync || new Date())}</div>` : ""}</td><td></td>${mcells(m)}</tr>`).join("");
  $("#tfoot").innerHTML = `<tr><td class="c-chk"></td><td class="c-tog"></td><td class="c-name"><b>Total ${rows.length} hari</b><div class="sub">${S.q ? `"${esc(S.q)}" · ` : ""}${S.acc ? esc(ACCOUNTS.find(a => a.id === S.acc).name) : "semua akun"}${QSET ? "" : " · sama dengan sheet CPAS"}</div></td><td></td>${mfoot(sumM(rows.map(r => r.m)))}</tr>`;
  renderSel();
}

// [cocok-meta 07 Des 2026, Mufti] Cek data: kecocokan DB vs Meta per akun per hari (hijau ok · merah beda · abu belum tersimpan · oranye galat · putih belum dicek)
function renderMatriks(accs) {
  let box = $("#cocokMatriks");
  if (!box) { $("#tableWrap").insertAdjacentHTML("afterend", '<div id="cocokMatriks" class="cocok-matriks"></div>'); box = $("#cocokMatriks"); }
  box.hidden = false;
  if (!COCOK || COCOK.dari !== S.from || !Object.values(COCOK.akun || {}).some(x => x.hari)) {
    box.innerHTML = !COCOK ? '<p class="sub">Memuat tabel kecocokan per hari…</p>' : COCOK.hari > 62 ? '<p class="sub">Tabel kecocokan per hari: pilih rentang ≤ 62 hari.</p>'
      : !COCOK.hari ? '<p class="sub">Hari ini: angka sementara, dicek otomatis tiap malam 02:00.</p>' : '<p class="sub">Memuat tabel kecocokan per hari…</p>';
    if (COCOK && COCOK.dari === S.from && COCOK.hari > 0 && COCOK.hari <= 62 && !COCOK._mx) muatCocok();   // sekali minta matriks (tanpa loop)
    return; }
  const hari = Object.keys(Object.values(COCOK.akun).find(x => x.hari)?.hari || {}).sort();
  const W = { ok: ["#1e8e3e", "cocok Meta"], beda: ["#d01c39", "BEDA dengan Meta sesudah tarik ulang"], belum: ["#9aa0a6", "belum tersimpan"], galat: ["#e37400", "Meta tidak bisa dibaca"], tanpa: ["#ffffff", "belum dicek"] };
  const jam = COCOK.dicek ? `dicek terakhir ${COCOK.dicek.slice(0, 16)} WIB` : "belum pernah dicek";
  box.innerHTML = `<div class="cm-judul"><b>Kecocokan dengan Meta per akun per hari</b> <span class="sub">(spend · purchase · purchase value, 7-day click / 1-day view; level akun & jumlah level iklan) · ${jam} · cron tiap malam 02:00</span></div>
    <div class="cm-leg">${Object.entries(W).map(([k, [w, t]]) => `<span><i style="background:${w}"></i>${t}</span>`).join("")}</div>
    <div class="cm-scroll"><table class="cm"><thead><tr><th>Akun</th>${hari.map(d => `<th title="${d}">${+d.slice(8)}</th>`).join("")}<th></th></tr></thead><tbody>${accs.map(a => { const x = COCOK.akun[a.id]; if (!x) return "";
      return `<tr><td class="cm-nm">${esc(a.name)}</td>${hari.map(d => { const st = x.hari?.[d] || "tanpa"; return `<td class="cm-c" style="background:${W[st][0]}" title="${esc(a.name)} · ${d}: ${W[st][1]}${st !== "ok" ? " — klik untuk tarik ulang" : ""}" data-tarik="${a.id}" data-tgl="${d}"></td>`; }).join("")}
        <td><button class="cm-btn" data-tarik="${a.id}" data-tgl="semua" title="Tarik ulang ${esc(a.name)} ${rangeText()} dari Meta (di server, maks 31 hari) lalu cek ulang">⟳ Tarik ulang</button></td></tr>`; }).join("")}</tbody></table></div>`;
}
document.addEventListener("click", async e => {   // [cocok-meta 07 Des] tarik ulang dari tabel kecocokan
  const b = e.target.closest?.("[data-tarik]"); if (!b || !b.closest("#cocokMatriks")) return;
  const semua = b.dataset.tgl === "semua", dari = semua ? S.from : b.dataset.tgl, ke = semua ? (S.to >= TODAY ? addDays(TODAY, -1) : S.to) : b.dataset.tgl;
  const nm = ACCOUNTS.find(a => a.id === b.dataset.tarik)?.name || b.dataset.tarik;
  if (!confirm(`Tarik ulang ${nm} ${fmtD(dari)} – ${fmtD(ke)} dari Meta lalu cek ulang?\n(jalan di server ±1–5 menit; halaman tetap bisa dipakai)`)) return;
  try { const j = await api("tarik_ulang", { act: b.dataset.tarik, from: dari, to: ke }); if (j.error) throw new Error(j.error.message);
    setLoading(j.running ? `Tarik ulang ${nm} masih berjalan…` : `Tarik ulang ${nm} berjalan di server — tabel diperbarui otomatis`); setTimeout(() => setLoading(""), 6000);
    setTimeout(() => { loadAll(false); }, 90000); } catch (x) { alert("Tarik ulang gagal: " + x.message); }
});
function renderCheck() {   // bandingkan 3 sumber spend dari Meta API supaya bisa dicocokkan dengan Ads Manager / sheet
  const sumD = days => RANGE.reduce((t, d) => t + (days[d]?.[0] || 0), 0);
  const accs = scopedAccounts();
  $("#thead").innerHTML = `<tr><th class="c-chk"></th><th class="c-tog"></th><th class="c-name" data-sort="name" ${ariaUrut("name")}>Akun${ikonUrut("name")}</th><th class="num" data-sort="s1" ${ariaUrut("s1")}>Spend level akun${ikonUrut("s1")}<small>semua campaign, termasuk yg dihapus</small></th><th class="num" data-sort="s2" ${ariaUrut("s2")}>Spend campaign Active+Paused${ikonUrut("s2")}</th><th class="num" data-sort="s3" ${ariaUrut("s3")}>Spend jumlah per iklan${ikonUrut("s3")}</th><th class="num" data-sort="selisih" ${ariaUrut("selisih")}>Selisih akun vs campaign${ikonUrut("selisih")}</th><th>Dipakai dashboard</th><th class="num" data-sort="purch" ${ariaUrut("purch")}>Purchases (akun)${ikonUrut("purch")}</th><th class="num" data-sort="value" ${ariaUrut("value")}>Conversion value (akun)${ikonUrut("value")}</th></tr>`;
  let T = [0, 0, 0, 0, 0];
  // [urut-cek 04 Des 2026, Mufti] Cek data bisa diurut per kolom (akun error selalu di bawah); Total di tfoot tidak ikut
  let accsU = accs;
  if (S.sort.n) { const { k, dir } = S.sort, sumX = a => ({ s1: sumD(a.daysAll), s2: sumD(a.daysCamp), s3: a.ads.reduce((t, x) => t + sumD(x.days), 0) });
    accsU = TabelUrut.urut(accs, a => { if (a.err) return null; if (k === "name") return a.name; const x = sumX(a), m = daysM(a.days);
      return { s1: x.s1, s2: x.s2, s3: x.s3, selisih: x.s1 - x.s2, purch: m.purch, value: m.value }[k] ?? null; }, dir); }
  $("#tbody").innerHTML = accsU.map(a => {
    if (a.err) return `<tr class="norow"><td class="c-chk"></td><td class="c-tog"></td><td class="c-name"><b>${esc(a.name)}</b></td><td colspan="7" class="warnt">⚠ ${esc(a.err)}</td></tr>`;   // [akses-kuning 29 Okt]
    const s1 = sumD(a.daysAll), s2 = sumD(a.daysCamp), s3 = a.ads.reduce((t, x) => t + sumD(x.days), 0), m = daysM(a.days);
    T[0] += s1; T[1] += s2; T[2] += s3; T[3] += m.purch; T[4] += m.value;
    const diff = s1 - s2;
    return `<tr class="norow"><td class="c-chk"></td><td class="c-tog"></td><td class="c-name"><b>${esc(a.name)}</b><div class="sub">ID ${a.id}</div></td>
      <td class="num">${rp(s1)}</td><td class="num">${rp(s2)}</td><td class="num">${rp(s3)}</td>
      <td class="num ${Math.abs(diff) >= 1 ? "bad" : "good"}">${Math.abs(diff) >= 1 ? rp(diff) : "cocok"}</td>
      <td>${a.spendSrc === "campaign" ? "Campaign Active+Paused" : "Level akun"}</td><td class="num">${num(m.purch)}</td><td class="num">${rp(m.value)}</td></tr>`;
  }).join("");
  renderMatriks(accs);   // [cocok-meta 07 Des]
  $("#tfoot").innerHTML = `<tr><td class="c-chk"></td><td class="c-tog"></td><td class="c-name"><b>Total ${accs.length} akun</b><div class="sub">${rangeText()}</div></td><td class="num"><b>${rp(T[0])}</b></td><td class="num"><b>${rp(T[1])}</b></td><td class="num"><b>${rp(T[2])}</b></td><td class="num"><b>${rp(T[0] - T[1])}</b></td><td></td><td class="num"><b>${num(T[3])}</b></td><td class="num"><b>${rp(T[4])}</b></td></tr>`;
  renderSel();
}

// [centang-akun 19 Nov, Mufti] centang akun: ubah checkbox itu + kartu Total + data di bawahnya; daftar akun TIDAK digambar ulang,
// posisi scroll (halaman, strip akun, tabel) & fokus dijaga. Pilihan tetap tersimpan saat ganti tab brand / cari akun.
function keepScroll(fn, hanya) {   // hanya = selector → hanya scroll elemen itu yang dijaga (tanpa scroll halaman & fokus)
  const pos = [...document.querySelectorAll(hanya || ".acc-strip, .table-wrap, .xp-list, .mini-wrap")].map(e => [e, e.scrollLeft, e.scrollTop]);
  const wx = window.scrollX, wy = window.scrollY, act = hanya ? null : document.activeElement;
  const key = act?.dataset?.pick ? `[data-pick="${act.dataset.pick}"]` : act?.dataset?.chk ? `[data-chk="${act.dataset.chk}"]` : null;
  fn();
  const back = () => { pos.forEach(([e, l, tp]) => { if (e.isConnected && (e.scrollLeft !== l || e.scrollTop !== tp)) { e.scrollLeft = l; e.scrollTop = tp; } }); if (!hanya && (window.scrollX !== wx || window.scrollY !== wy)) window.scrollTo(wx, wy); };
  back();
  if (key) { const n = document.querySelector(key); if (n && n !== document.activeElement) n.focus({ preventScroll: true }); }
  if (!hanya) requestAnimationFrame(back);
}
function syncPicks() {
  document.querySelectorAll("#accStrip [data-pick]").forEach(p => {
    const id = p.dataset.pick, on = S.multi.has(id);
    p.classList.toggle("on", on); p.setAttribute("aria-checked", on); p.textContent = on ? "✓" : "";
    const kartu = p.closest(".acc"); if (!kartu) return;
    kartu.classList.toggle("sel", on || S.acc === id);
    const luar = S.multi.size > 0 && !on; kartu.classList.toggle("luar", luar);   // [kartu-akun 25 Nov] keterangan ikut berubah saat centang
    kartu.title = luar ? "Tidak dicentang — angka akun ini tidak ikut kartu Total" : (S.acc === id ? "Sedang dibuka (bingkai biru): tabel di bawah hanya akun ini" : "");
    p.title = on ? "Dicentang: akun ini ikut digabung ke kartu Total. Klik untuk melepas." : "Kosong = tidak dicentang. Centang untuk menggabungkan beberapa akun ke kartu Total (klik nama kartu = buka 1 akun saja).";
    const a = ACCOUNTS.find(x => x.id === id), n = accNote(a || {});
    let el = kartu.querySelector(".acc-note");
    if (n && !el) { el = document.createElement("div"); el.className = "acc-note"; kartu.querySelector(".acc-f")?.before(el); }
    if (el) { if (n) el.innerHTML = n; else el.remove(); }
  });
  const g = $("#accStrip .acc-group"); if (g && g.querySelector('[data-acc=""]')) g.outerHTML = accTotalGroup(accsInFilter());
}
function pickChanged() {
  S.acc = null; S.sel.clear();
  keepScroll(() => { compute(); renderHeader(); syncPicks(); renderViews(); renderFunnels(); renderFilters(); renderQSummary(); renderAIBox(); renderTable(); if (S.panel) openPanel(S.panel); });
}
function syncChkAll() { const a = $("#chkAll"); if (!a) return; const r = visibleRows(); a.checked = !!r.length && r.every(e => S.sel.has(e.id)); }
function renderSel() { const n = S.sel.size; $("#btnOff").disabled = $("#btnOn").disabled = !n; $("#selInfo").textContent = n ? `${n} dipilih` : ""; }

// ---------- PANEL ----------
function trendSvg(daysList) {
  const data = dailyFrom(daysList).reverse().slice(-31);
  if (data.length < 2) return `<p class="muted sm">Pilih rentang ≥ 2 hari untuk melihat tren.</p>`;
  const max = Math.max(1, ...data.map(x => Math.max(x.m.spend, x.m.value))), W = 440, H = 120, bw = W / data.length;
  const bars = data.map((x, i) => {
    const hs = x.m.spend / max * (H - 10), hv = x.m.value / max * (H - 10);
    return `<rect x="${i * bw + 1}" y="${H - hs}" width="${Math.max(1, bw / 2 - 1)}" height="${hs}" class="bs"><title>${fmtD(x.d)} · Spend ${rp(x.m.spend)}</title></rect><rect x="${i * bw + bw / 2}" y="${H - hv}" width="${Math.max(1, bw / 2 - 1)}" height="${hv}" class="bv"><title>${fmtD(x.d)} · Value ${rp(x.m.value)}</title></rect>`;
  }).join("");
  const step = Math.ceil(data.length / 6);
  const lbl = data.map((x, i) => i % step === 0 || i === data.length - 1 ? `<text x="${i * bw + bw / 2}" y="${H + 13}" text-anchor="middle">${parseD(x.d).getDate()}/${parseD(x.d).getMonth() + 1}</text>` : "").join("");
  return `<svg class="trend" viewBox="0 0 ${W} ${H + 16}" role="img" aria-label="Tren harian">${bars}${lbl}</svg><div class="legend"><span><i class="bs"></i>Amount spent</span><span><i class="bv"></i>Conversion value</span></div>`;
}
function dailyTable(daysList) {
  const rows = dailyFrom(daysList).filter(r => r.m.spend > 0 || r.m.purch > 0);
  if (!rows.length) return `<p class="muted sm">Tidak ada delivery di rentang ini.</p>`;
  return `<div class="mini-wrap"><table class="mini-t"><thead><tr><th>Tanggal</th><th>Spend</th><th>ATC</th><th>Purch.</th><th>Value</th><th>ROAS</th></tr></thead><tbody>${rows.map(({ d, m }) =>
    `<tr><td>${fmtDay(d)}</td><td>${rp(m.spend)}</td><td>${num(m.atc)}</td><td>${num(m.purch)}</td><td>${rp(m.value)}</td><td class="${m.purch ? (m.roas >= TARGET.roas ? "good" : "bad") : ""}">${m.purch ? f2(m.roas) : "—"}</td></tr>`).join("")}</tbody></table></div>`;
}
function openPanel(id) {
  const e = BY_ID.get(id); if (!e) return;
  if (perluHarian(e)) siapkanHarian([e]).then(() => { if (S.panel === id) openPanel(id); }).catch(() => {});   // [cepat] tren harian dimuat saat panel dibuka
  const m = M.get(e.id), ai = AI.get(e.id), d = delivery(e), ads = adsIn(e);
  const daysList = panelDays(e);
  let extra;
  if (e.level === "ad") {
    const same = ADS.filter(a => sameContent(a, e) && a !== e).sort((x, y) => AM.get(y.id).roas - AM.get(x.id).roas);
    extra = `<h4>Konten yang sama di iklan lain (${same.length})</h4>` + (same.map(a => {
      const am = AM.get(a.id);
      return `<button class="prow" data-open="${a.id}">${thumb(a)}<div><b>${esc(a.acc.name)}</b><small>${esc(a.camp.name)} · spend ${rpS(am.spend)} · ${num(am.purch)} purchase</small></div><span class="pv"><b>${am.purch ? f2(am.roas) : "—"}</b>${badge(AI.get(a.id).v)}</span></button>`;
    }).join("") || `<p class="muted sm">Konten ini cuma dipakai di iklan ini.</p>`);
  } else {
    extra = `<h4>Iklan di dalamnya (${ads.length}${ads.length < e.ads.length ? ` dari ${e.ads.length}, sesuai pencarian` : ""})</h4>` + ads.map(a => {
      const am = AM.get(a.id);
      return `<button class="prow" data-open="${a.id}">${thumb(a)}<div><b>${esc(a.name)}</b><small>spend ${rpS(am.spend)} · ${num(am.purch)} purchase · value ${rpS(am.value)}</small></div><span class="pv"><b>${am.purch ? f2(am.roas) : "—"}</b>${badge(AI.get(a.id).v)}</span></button>`;
    }).join("");
  }
  $("#panelBody").innerHTML = `
    <div class="p-head">${e.level === "ad" ? thumb(e) : LOGO}<div><small>${esc(e.acc.name)} · ${LVL[e.level][2]} · ID ${e.id}</small><h3>${esc(e.name)}</h3></div></div>
    <div class="p-status"><button class="tog ${e.on ? "on" : ""}" data-tog="${e.id}" role="switch" aria-checked="${e.on}" aria-label="On/Off"></button><span class="dl ${d.c}"><i></i>${d.t}</span>${badge(ai.v)}</div>
    <p class="muted sm">${periodLabel()} · ${rangeText()}</p>
    ${e.level === "ad" ? `<h4>Primary text</h4><p class="p-desc">${esc(e.desc)}</p><div class="chips sm"><span class="chip">${esc(e.camp.name)}</span><span class="chip">Ad set: ${esc(e.adset.name)}</span></div>` : ""}
    <div class="p-grid">
      <div><small>Amount spent</small><b>${rp(m.spend)}</b></div><div><small>Conversion value</small><b>${rp(m.value)}</b></div><div><small>Purchase ROAS</small><b class="${!m.purch ? "" : m.roas >= TARGET.roas ? "good" : "bad"}">${m.purch ? f2(m.roas) : "—"}</b></div>
      <div><small>Purchases</small><b>${num(m.purch)}</b></div><div><small>Cost per purchase</small><b>${rp(m.cpa)}</b></div><div><small>Adds to cart</small><b>${num(m.atc)}</b></div>
      <div><small>Impressions</small><b>${num(m.impr)}</b></div><div><small>CTR (link)</small><b>${m.impr ? f2(m.ctr) + "%" : "—"}</b></div><div><small>Frequency</small><b>${m.freq ? m.freq.toFixed(2) : "—"}</b></div>
    </div>
    <div id="clBox">${claudeHTML(e)}</div>
    <div class="p-ai ${V[ai.v].cls}">
      <h4>Analisis cepat (rule) — ${V[ai.v].label.toLowerCase()}</h4><ul>${ai.r.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      <h4>Yang harus dilakukan</h4><ol>${ai.act.map(x => `<li>${esc(x)}</li>`).join("")}</ol>
    </div>
    <h4>Tren harian</h4>${trendSvg(daysList)}
    <h4>Rekap per tanggal</h4>${dailyTable(daysList)}
    ${extra}`;
  $("#panel").classList.add("show"); $("#overlay").classList.add("show"); $("#panel").setAttribute("aria-hidden", "false");
  $("#panel").scrollTop = 0; S.panel = id;
  if (e.level === "ad" && !e._crTried && /Tidak ada primary text/.test(e.desc)) {   // iklan paused tidak ikut ditarik → ambil creative-nya saat dibuka
    e._crTried = true;
    gget(e.id, { fields: "creative{body,title,thumbnail_url}" }, e.acc).then(j => {
      const cr = j.creative || {}; if (cr.body || cr.title) e.desc = (cr.body || cr.title).replace(/\s+/g, " ").slice(0, 400);
      if (cr.thumbnail_url) e.thumb = cr.thumbnail_url; if (S.panel === e.id) openPanel(e.id);
    }).catch(() => {});
  }
}
function closePanel() { $("#panel").classList.remove("show"); $("#overlay").classList.remove("show"); $("#panel").setAttribute("aria-hidden", "true"); S.panel = null; }

function setLoading(t) { S.loading = t; $("#loading").hidden = !t; $("#loading").textContent = t; }

function render() {   // [centang-akun 19 Nov] posisi geser strip akun dijaga juga saat render penuh (refresh otomatis, ganti tab); scroll halaman tidak disentuh
  keepScroll(() => {
    compute();
    renderHeader(); renderAccounts(); renderViews(); renderFunnels(); renderFilters(); renderQSummary(); renderAIBox(); renderTable();
    if (S.panel) openPanel(S.panel);
  }, ".acc-strip");
}
async function setRange(from, to, preset) {
  if (from > to) [from, to] = [to, from];
  if (to > TODAY) to = TODAY;
  S.from = from; S.to = to; S.preset = preset;
  const kc = LCACHE.get(`${from}|${to}`);
  if (kc && !S.busy) {   // [tersimpan-dulu 07 Des] rentang ini pernah dimuat → langsung tampil (tanpa skeleton), diperbarui di belakang
    try { RANGE = daysIn(S.from, S.to); const done = await loadLocal(kc.L); ACCOUNTS.filter(a => !done.has(a)).forEach(a => kosongkanAkun(a, "memuat…")); rebuild(); S.lastSync = new Date(kc.t); S.fromCache = true; S.memuatPeriode = false; document.body.classList.remove("memuat");
      S.local = done.size; render(); } catch (e) { laporGalat(e, "setRange tersimpan"); S.memuatPeriode = true; document.body.classList.add("memuat"); }
  } else { S.memuatPeriode = true; document.body.classList.add("memuat"); }   // [cepat] skeleton, bukan angka Rp0 periode lama
  try { render(); } catch (e) { laporGalat(e, "setRange render"); }   // [galat 19 Nov] render gagal → data tetap dimuat
  await loadAll(false);   // tarik insight untuk tanggal baru
  if (S.memuatPeriode && !S.busy && !S.antre) { S.memuatPeriode = false; document.body.classList.remove("memuat"); render(); }
}

// =========================================================
// DATE PICKER (kalender 2 bulan, seperti ERP)
// =========================================================
const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const DP = { from: null, to: null, preset: null, y: 0, m: 0 };
function openDP() {
  DP.from = S.from; DP.to = S.to; DP.preset = S.preset;
  const t = parseD(S.to); const l = new Date(t.getFullYear(), t.getMonth() - 1, 1); DP.y = l.getFullYear(); DP.m = l.getMonth();
  renderDP(); $("#dpPop").hidden = false;
}
function closeDP() { $("#dpPop").hidden = true; }
function calHTML(y, m, side) {
  const first = new Date(y, m, 1), off = (first.getDay() + 6) % 7;
  const years = []; for (let yy = NOW.getFullYear() - 3; yy <= NOW.getFullYear(); yy++) years.push(yy);
  let cells = "";
  for (let i = 0; i < 42; i++) {
    const d = new Date(y, m, 1 - off + i), s = ymd(d), out = d.getMonth() !== m, fut = s > TODAY;
    const end = DP.to || DP.from, inr = DP.from && end && s >= DP.from && s <= end;
    const cls = [out && "out", fut && "dis", inr && "inr", s === DP.from && "st", s === end && "en", s === TODAY && "td"].filter(Boolean).join(" ");
    cells += `<button class="dpd ${cls}" ${fut ? "disabled" : `data-dpday="${s}"`}>${d.getDate()}</button>`;
  }
  return `<div class="dpc"><div class="dpc-h">
      ${side === 0 ? `<button class="dpn" data-dpnav="-1" aria-label="Bulan sebelumnya">‹</button>` : `<span class="dpn-sp"></span>`}
      <select data-dpm="${side}">${BULAN.map((b, i) => `<option value="${i}" ${i === m ? "selected" : ""}>${b}</option>`).join("")}</select>
      <select data-dpy="${side}">${years.map(v => `<option ${v === y ? "selected" : ""}>${v}</option>`).join("")}</select>
      ${side === 1 ? `<button class="dpn" data-dpnav="1" aria-label="Bulan berikutnya">›</button>` : `<span class="dpn-sp"></span>`}
    </div><div class="dpw">${["Sn", "Sl", "Rb", "Km", "Jm", "Sb", "Mg"].map(x => `<span>${x}</span>`).join("")}</div><div class="dpg">${cells}</div></div>`;
}
function renderDP() {
  $("#dpPresets").innerHTML = Object.entries(PRESET).map(([k, [t]]) => `<button class="btn sm-btn ${DP.preset === k ? "on" : ""}" data-dppreset="${k}">${t}</button>`).join("");
  const r = new Date(DP.y, DP.m + 1, 1);
  $("#dpCals").innerHTML = calHTML(DP.y, DP.m, 0) + calHTML(r.getFullYear(), r.getMonth(), 1);
  $("#dpSel").textContent = DP.from ? `${fmtNum(DP.from)} - ${fmtNum(DP.to || DP.from)}` : "";
}
$("#dpBtn").addEventListener("click", e => { e.stopPropagation(); $("#dpPop").hidden ? openDP() : closeDP(); });
$("#dpPop").addEventListener("click", e => {
  e.stopPropagation();
  const t = e.target;
  if (t.dataset.dpday) {
    const s = t.dataset.dpday;
    if (!DP.from || DP.to) { DP.from = s; DP.to = null; }
    else if (s < DP.from) { DP.to = DP.from; DP.from = s; } else DP.to = s;
    DP.preset = "custom"; renderDP(); return;
  }
  if (t.dataset.dppreset) { const [f, to] = PRESET[t.dataset.dppreset][1](); DP.from = f; DP.to = to; DP.preset = t.dataset.dppreset; const l = new Date(parseD(to).getFullYear(), parseD(to).getMonth() - 1, 1); DP.y = l.getFullYear(); DP.m = l.getMonth(); renderDP(); return; }
  if (t.dataset.dpnav) { const d = new Date(DP.y, DP.m + +t.dataset.dpnav, 1); DP.y = d.getFullYear(); DP.m = d.getMonth(); renderDP(); return; }
  if (t.id === "dpCancel") { closeDP(); return; }
  if (t.id === "dpApply") {
    const to = DP.to || DP.from;
    const match = Object.entries(PRESET).find(([, [, fn]]) => { const [a, b] = fn(); return a === DP.from && b === to; });
    closeDP(); setRange(DP.from, to, match ? match[0] : "custom");
  }
});
$("#dpPop").addEventListener("change", e => {
  const t = e.target;
  if (t.dataset.dpm != null || t.dataset.dpy != null) {
    const side = +(t.dataset.dpm ?? t.dataset.dpy);
    const m = +$(`[data-dpm="${side}"]`).value, y = +$(`[data-dpy="${side}"]`).value;
    const d = new Date(y, m - side, 1); DP.y = d.getFullYear(); DP.m = d.getMonth(); renderDP();
  }
});
document.addEventListener("click", () => { if (!$("#dpPop").hidden) closeDP(); });

// =========================================================
// EVENTS
// =========================================================
function setQ(q) { S.q = q.trim().toLowerCase(); $("#q").value = q; $("#qClear").hidden = !S.q; }
async function applyStatus(ids, on) {
  const ents = ids.map(id => BY_ID.get(id)).filter(Boolean);
  if (!ents.length || !confirm(`${on ? "Nyalakan" : "Matikan"} ${ents.length} item langsung di Meta Ads Manager?`)) return;
  const fail = [];
  for (const e of ents) { try { await setStatusLive(e, on); e.on = on; } catch (err) { fail.push(`${e.name}: ${err.message}`); } }
  if (fail.length) alert("Sebagian gagal (token butuh izin ads_management):\n" + fail.join("\n"));
  S.sel.clear(); render();
}
document.addEventListener("click", ev => {
  const t = ev.target;
  // tombol Excel di kartu akun harus dicek PALING AWAL — kalau tidak, klik ikut dianggap "pilih akun" dan download tidak jalan
  const ex = t.closest("[data-export]"); if (ex) { ev.preventDefault(); ev.stopPropagation(); doExport(ex.dataset.export, ex, ex.dataset.mode); return; }
  const cl = t.closest("[data-claude]"); if (cl) { runClaude(cl.dataset.claude); return; }
  if (t.closest("#clBulkBtn")) { runClaudeBulk(); return; }
  const tog = t.closest("[data-tog]"); if (tog) { const e = BY_ID.get(tog.dataset.tog); applyStatus([e.id], !e.on); return; }
  if (t.closest("[data-chk]") || t.id === "chkAll") return;
  const op = t.closest("[data-open]"); if (op) { openPanel(op.dataset.open); return; }
  const ct = t.closest("[data-content]"); if (ct) { setQ(ct.dataset.content); S.view = "all"; S.level = "ad"; closePanel(); render(); return; }
  const pk = t.closest("[data-pick]"); if (pk) { ev.preventDefault(); ev.stopPropagation(); const id = pk.dataset.pick; S.multi.has(id) ? S.multi.delete(id) : S.multi.add(id); pickChanged(); return; }
  if (t.closest("[data-pickclear]")) { ev.preventDefault(); ev.stopPropagation(); S.multi.clear(); pickChanged(); return; }
  if (t.closest("[data-pickall]")) { ev.preventDefault(); ev.stopPropagation(); accsInFilter().filter(a => !a.err).forEach(a => S.multi.add(a.id)); pickChanged(); return; }
  const vl = t.closest("[data-vlist]"); if (vl) {   // [kartu-akun 25 Nov] ▲ / ■ di kartu akun → daftar iklan akun itu dengan rekomendasi tsb
    ev.preventDefault(); ev.stopPropagation(); S.acc = vl.dataset.vacc; S.multi.clear(); S.sel.clear(); S.view = "all"; S.level = "ad";
    S.f = F0(); S.f.verdict = vl.dataset.vlist; if (vl.dataset.vlist === "kill") S.f.deliv = "Active"; render();
    const tb = document.querySelector(".table-wrap"); if (tb) tb.scrollIntoView({ behavior: "smooth", block: "start" }); return;
  }
  const acc = t.closest("[data-acc]"); if (acc) { S.acc = acc.dataset.acc || null; if (!acc.dataset.acc) S.multi.clear(); else S.multi.clear(); S.sel.clear(); render(); return; }
  const fn = t.closest("[data-funnel]"); if (fn) { S.f.funnel = S.f.funnel === fn.dataset.funnel ? "all" : fn.dataset.funnel; render(); return; }
  const br = t.closest("[data-brand]"); if (br) { S.brand = br.dataset.brand; S.pf = "all"; S.acc = null; render(); return; }
  const pf = t.closest("[data-pf]"); if (pf) { S.pf = pf.dataset.pf; S.acc = null; render(); return; }
  const vw = t.closest("[data-view]"); if (vw) { S.view = vw.dataset.view; if (S.view !== "ai") S.aiFilter = null; if (S.view === "winning" && S.level === "campaign") S.level = "ad"; render(); return; }
  const go = t.closest("[data-goto]"); if (go) { const g = go.dataset.goto; S.view = g === "kill" ? "ai" : g; S.aiFilter = g === "kill" ? "kill" : null; if (g === "kill") S.level = "ad"; render(); return; }
  const lv = t.closest("[data-level]"); if (lv && !lv.disabled) { S.level = lv.dataset.level; S.sel.clear(); render(); return; }
  const ai = t.closest("[data-ai]"); if (ai) { S.aiFilter = S.aiFilter === ai.dataset.ai ? null : ai.dataset.ai; render(); return; }
  const so = t.closest("[data-sort]"); if (so) { S.sort = TabelUrut.siklus(S.sort, so.dataset.sort, so.dataset.sort === "name", SORT_AWAL); renderTable(); return; }   // [urut 02 Des] ▼ → ▲ → awal
  if (t.id === "tSave") { TARGET = { roas: +$("#tRoas").value || TARGET.roas, cpa: +$("#tCpa").value || TARGET.cpa, ctr: +$("#tCtr").value || TARGET.ctr }; store.set("ac_target", TARGET); render(); return; }
  if (t.id === "killAll") { applyStatus(baseRows().filter(e => isOn(e) && AI.get(e.id).v === "kill").map(e => e.id), false); return; }
  if (t.closest("#srcBadge")) {   // log sync per akun: waktu, jumlah baris, error
    const errs = ACCOUNTS.filter(a => a.err);
    api("sync_status", {}).then(st => {
      const lines = (st.accounts || []).map(r => `${r.nama}: ${r.status === "ok" ? "OK" : r.status === "jalan" ? "berjalan" : "GAGAL"} ${r.mulai || "-"} (${r.since}..${r.until})`
        + (r.status === "ok" ? ` · ad ${r.baris_ad} · campaign ${r.baris_campaign} · akun ${r.baris_account} · ${r.token_key}` : "")
        + (r.error ? `\n   ${r.error}` : "") + (r.token_status && r.token_status !== "ok" ? `\n   ${TOKEN_MSG[r.token_status] || r.error_terakhir}` : ""));
      alert((errs.length ? `${errs.length} akun gagal sync:\n${errs.map(a => `• ${a.name}: ${a.err}`).join("\n")}\n\n` : "")
        + `Log sync terakhir per akun${st.running ? ` (${st.running} sedang berjalan)` : ""}:\n${lines.join("\n") || "belum ada"}`);
    }).catch(() => { if (errs.length) alert(errs.map(a => `${a.name}: ${a.err}`).join("\n")); });
    return;
  }
  const row = t.closest("tr[data-id]"); if (row && !t.closest("a,button,input")) openPanel(row.dataset.id);
});
document.addEventListener("change", ev => {
  const t = ev.target;
  if (t.dataset.chk) { t.checked ? S.sel.add(t.dataset.chk) : S.sel.delete(t.dataset.chk); t.closest("tr").classList.toggle("sel", t.checked); syncChkAll(); renderSel(); }
  if (t.id === "chkAll") {   // [centang 19 Nov] hanya checkbox & warna baris yang berubah, tabel tidak digambar ulang (scroll tetap)
    visibleRows().forEach(e => t.checked ? S.sel.add(e.id) : S.sel.delete(e.id));
    document.querySelectorAll("#tbody [data-chk]").forEach(c => { c.checked = S.sel.has(c.dataset.chk); c.closest("tr").classList.toggle("sel", c.checked); });
    renderSel();
  }
});
// ---------- SEARCH ala Ads Manager: saran + riwayat (bisa dihapus) ----------
const QH = { list: store.get("ac_qhist", []), sel: -1, items: [] };
function saveHist(q, kind) {
  q = String(q || "").trim(); if (!q) return;
  QH.list = [{ q, kind: kind || "Teks", t: Date.now() }, ...QH.list.filter(h => h.q.toLowerCase() !== q.toLowerCase())].slice(0, 20);
  store.set("ac_qhist", QH.list);
}
const TYPE_LABEL = { hist: "🕘", text: "⌕", acc: "Akun", campaign: "Campaign", adset: "Ad set", ad: "Ad" };
const hl = (s, t) => { t = t.trim(); const i = t ? s.toLowerCase().indexOf(t.toLowerCase()) : -1; return i < 0 ? esc(s) : esc(s.slice(0, i)) + "<mark>" + esc(s.slice(i, i + t.length)) + "</mark>" + esc(s.slice(i + t.length)); };
function suggest(text) {
  const t = text.trim().toLowerCase();
  if (!t) return QH.list.map(h => ({ type: "hist", q: h.q, label: h.q, sub: `${h.kind} · ${new Date(h.t).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}` }));
  const sp = e => M.get(e.id)?.spend || 0;
  const pick = (list, n, type) => list.filter(e => pfOk(e.acc) && (e.name.toLowerCase().includes(t) || e.id === t)).sort((a, b) => sp(b) - sp(a)).slice(0, n)
    .map(e => ({ type, id: e.id, q: e.name, label: e.name, sub: `${e.acc.name} · spend ${rp(sp(e))} · ${delivery(e).t}` }));
  return [{ type: "text", q: text.trim(), label: `Cari "${text.trim()}"`, sub: "di semua campaign, ad set & iklan" },
    ...QH.list.filter(h => h.q.toLowerCase().includes(t) && h.q.toLowerCase() !== t).slice(0, 3).map(h => ({ type: "hist", q: h.q, label: h.q, sub: h.kind })),
    ...ACCOUNTS.filter(a => pfOk(a) && (a.name + " " + a.id).toLowerCase().includes(t)).slice(0, 3).map(a => ({ type: "acc", id: a.id, q: a.name, label: a.name, sub: `Ad account · ${a.pf}` })),
    ...pick(CAMPAIGNS, 6, "campaign"), ...pick(ADSETS, 3, "adset"), ...pick(ADS, 5, "ad")];
}
function renderDrop() {
  const box = $("#qDrop"), text = $("#q").value;
  QH.items = suggest(text);
  if (!QH.items.length) { box.hidden = true; return; }
  box.innerHTML = (!text.trim() ? `<div class="qd-h"><b>Pencarian terakhir</b><button class="lnk" data-qclear>Hapus semua</button></div>` : "") +
    QH.items.map((it, i) => `<div class="qd-it ${i === QH.sel ? "on" : ""}" data-qi="${i}"><span class="qd-t ${it.type}">${TYPE_LABEL[it.type]}</span><div class="qd-b"><b>${hl(it.label, text)}</b><small>${esc(it.sub || "")}</small></div>${it.type === "hist" ? `<button class="qd-x" data-qdel="${esc(it.q)}" title="Hapus dari riwayat">✕</button>` : ""}</div>`).join("");
  box.hidden = false;
}
function hideDrop() { $("#qDrop").hidden = true; QH.sel = -1; }
function chooseSuggestion(it) {
  hideDrop();
  if (it.type === "acc") { S.acc = it.id; setQ(""); saveHist(it.q, "Akun"); render(); return; }
  if (["campaign", "adset", "ad"].includes(it.type)) { S.level = it.type; if (["content", "daily", "check"].includes(S.view)) S.view = "all"; setQ(it.q); saveHist(it.q, LVL[it.type][2]); render(); return; }
  setQ(it.q); saveHist(it.q, it.type === "hist" ? it.sub.split(" · ")[0] : "Teks"); render();
}
$("#q").addEventListener("input", e => { QH.sel = -1; if (!e.target.value.trim() && S.q) { setQ(""); render(); } renderDrop(); });
$("#q").addEventListener("focus", renderDrop);
$("#q").addEventListener("keydown", e => {
  const n = QH.items.length;
  if (e.key === "ArrowDown" && n) { e.preventDefault(); QH.sel = (QH.sel + 1) % n; renderDrop(); }
  else if (e.key === "ArrowUp" && n) { e.preventDefault(); QH.sel = (QH.sel - 1 + n) % n; renderDrop(); }
  else if (e.key === "Enter") { e.preventDefault(); const v = e.target.value.trim(); chooseSuggestion(QH.sel >= 0 ? QH.items[QH.sel] : { type: "text", q: v }); if (!v && QH.sel < 0) { setQ(""); render(); } e.target.blur(); }
  else if (e.key === "Escape") hideDrop();
});
$("#qDrop").addEventListener("mousedown", e => {
  e.preventDefault();   // jangan tutup dropdown sebelum klik diproses
  const del = e.target.closest("[data-qdel]"); if (del) { QH.list = QH.list.filter(h => h.q !== del.dataset.qdel); store.set("ac_qhist", QH.list); renderDrop(); return; }
  if (e.target.closest("[data-qclear]")) { QH.list = []; store.set("ac_qhist", []); renderDrop(); return; }
  const it = e.target.closest("[data-qi]"); if (it) chooseSuggestion(QH.items[+it.dataset.qi]);
});
$("#q").addEventListener("blur", () => setTimeout(hideDrop, 120));
$("#filters").addEventListener("change", e => { const k = e.target.dataset.f; if (!k) return; S.f[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value; render(); });
$("#filters").addEventListener("click", e => { if (e.target.id === "fReset") { S.f = F0(); render(); } });
$("#qClear").addEventListener("click", ev => { ev.preventDefault(); setQ(""); hideDrop(); render(); });
$("#accSearch").addEventListener("input", e => { S.accQ = e.target.value.toLowerCase(); renderAccounts(); });
$("#btnOff").addEventListener("click", () => applyStatus([...S.sel], false));
$("#btnOn").addEventListener("click", () => applyStatus([...S.sel], true));
async function refreshBg(btn) {   // tarik ulang dari Meta DI SERVER (background) → dashboard tetap bisa dipakai, lalu muat ulang data lokal
  if (S.refreshing) return;
  S.refreshing = true; btn?.classList.add("spin"); renderHeader();
  try {
    const j = await api("refresh", { from: S.from, to: S.to, cek: S.view === "check" });   // [tersimpan-dulu 07 Des] biasa: hari ini + kemarin; tab Cek data: tarik ulang rentang (≤ 62 hari)
    if (j.error) throw new Error(j.error.message);
    if (j.lama) { setLoading("Rentang ini sudah tersimpan. Tarik ulang data lama: buka tab 🔍 Cek data lalu klik refresh."); await sleep(4000); }
    const t0 = Date.now();
    await sleep(3000);
    while (Date.now() - t0 < 6 * 60000) {   // tunggu sampai semua akun selesai (maks 6 menit)
      const st = await api("sync_status", {});
      if (!st.running) break;
      setLoading(`Memperbarui dari Meta di background… ${st.running} akun berjalan`);
      await sleep(4000);
    }
  } catch (e) { alert("Refresh gagal: " + e.message); }
  S.refreshing = false; btn?.classList.remove("spin"); setLoading("");
  await loadAll(false);
}
const manualSync = (btn, ev) => {   // klik = refresh background · Shift+klik = paksa ambil live dari Meta (jalur lama)
  if (ev?.shiftKey) { btn.classList.add("spin"); setTimeout(() => btn.classList.remove("spin"), 700); loadAll(true); return; }
  refreshBg(btn);
};
$("#syncBtn").addEventListener("click", e => manualSync(e.currentTarget, e));
$("#railSync").addEventListener("click", e => manualSync(e.currentTarget, e));
$("#syncBtn").title = "Refresh data dari Meta (background) · Shift+klik = ambil live";
$("#overlay").addEventListener("click", closePanel);
$("#panelClose").addEventListener("click", closePanel);
document.addEventListener("keydown", e => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("th[data-sort]")) { e.preventDefault(); e.target.click(); return; }   // [urut 02 Des] keyboard
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("[data-export]")) { e.preventDefault(); doExport(e.target.dataset.export, e.target, e.target.dataset.mode); return; }
  if (e.key === "Escape") { closePanel(); closeDP(); toggleChat(false); }
  if (e.key === "/" && !["INPUT", "SELECT"].includes(document.activeElement.tagName)) { e.preventDefault(); $("#q").focus(); }
});
function loadXLSX() {   // xlsx-js-style = SheetJS + dukungan warna/border/format (dimuat saat tombol Export diklik)
  if (window.XLSX?.__styled) return Promise.resolve(window.XLSX);
  const load = src => new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = src; sc.onload = () => ok(window.XLSX); sc.onerror = no; document.head.appendChild(sc); });
  return load("https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js").then(X => { X.__styled = true; return X; })
    .catch(() => window.XLSX ? window.XLSX : load("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"))
    .catch(() => { throw new Error("Gagal memuat library Excel (cek internet)."); });
}

// ---------- isi Excel ----------
const MKIND = { spend: "rp", value: "rp", cpatc: "rp", cpvc: "rp", cpc: "rp", cpa: "rp", roas: "dec", freq: "dec", hook: "pct", hold: "pct", ctr: "pct", purch: "int", atc: "int", vc: "int", impr: "int" };
// naming = segmen terakhir nama campaign/iklan ("8 SEP - BOFU IE - LF - LF 002D" → "LF 002D"); "- Copy 2" diabaikan. "selvia 01" ≠ "selvia 02".
// skor "seberapa winning": yang punya purchase diurutkan dari ROAS & volume tertinggi; tanpa purchase selalu di bawah
const winScore = m => m.purch ? m.roas * 10 + Math.log10(m.purch + 1) * 8 + m.ctr * 2 : -1e6 - m.spend / 1e6;
const VRANK = { scale: 0, potential: 1, optimize: 2, watch: 3, kill: 4 };
// NAMING = nama konten asli. Digabung walau beda versi: B2/B3, SQ_/[SQUARE], Shopee/VATC, "- Copy", (1), dan segmen ID angka diabaikan.
// "selvia 01" ≠ "selvia 02" (angka konten tetap dibedakan).
const NAMING_JUNK = /^(copy(\s*\d+)?|salin(\s*\d+)?|salinan(\s*\d+)?|\d{5,}|b\d{1,2}|sq|square|\[square\]|\(\d+\)|done\b.*|ori\s*copy.*)$/i;
function namingOf(n, whole) {   // whole=true → nama IKLAN: seluruh nama (tanpa akhiran sampah); false → nama CAMPAIGN: segmen terakhir
  const segs = String(n || "").split(/\s+-\s+/).map(x => x.trim()).filter(Boolean);
  // buang segmen akhir yang bukan nama konten: Copy, ID angka, B2, (1), done…, dan kode kecil seperti "- nt" (huruf kecil ≤3)
  // segmen akhir yang BUKAN nama konten dibuang: funnel/placement (tofu, mofu, bofu, shopee, vatc, ig, fb, reels, story, feed, sq),
  // kode huruf kecil pendek ("nt", "new"), Copy, ID angka, B2, (1), done…
  const TAIL_JUNK = /^(tofu|mofu|bofu|shopee|vatc|cpas|catalog(ue)?|ig|fb|reels?|story|stories|feed|sq|square|new|baru|rev(isi)?|test|tes)$/i;
  while (segs.length > 1 && (NAMING_JUNK.test(segs[segs.length - 1]) || TAIL_JUNK.test(segs[segs.length - 1]) || /^[a-z]{1,4}$/.test(segs[segs.length - 1]))) segs.pop();
  let x = (whole ? segs.join(" - ") : segs[segs.length - 1]) || "";
  // "Salin"/"Salinan" = akhiran duplikat Meta versi Indonesia (sama dengan "Copy")
  for (let k = 0; k < 3; k++) x = x
    .replace(/^sq[_\s-]+/i, "").replace(/\[\s*square\s*\]/ig, "").replace(/\(\s*\d+\s*\)/g, "")
    .replace(/\b(shopee|vatc|catalog(ue)?|cpas)\b/ig, "")
    .replace(/[\s_-]+copy(\s*\d+)?$/i, "").replace(/[\s_-]+salin(an)?(\s*\d+)?$/i, "").replace(/[\s_-]+b\d{1,2}$/i, "").replace(/[\s_-]+ori$/i, "")
    .replace(/\s+/g, " ").trim();
  return x || "(tanpa naming)";
}
const namingKey = n => namingOf(n).toLowerCase().replace(/[\s_.]+/g, "");
const badNaming = x => x === "(tanpa naming)" || /^[\d\s]{6,}$/.test(x);
const kodeSaja = x => /^\d+[A-Z]?$/i.test(x);   // naming iklan cuma nomor/kode pendek ("23", "15B") → tidak bermakna tanpa nama campaign
function namingOfEnt(e) {   // naming untuk campaign / ad set / iklan
  let x = namingOf(e.name, e.level === "ad");
  if (e.level === "ad" && kodeSaja(x) && e.camp) {   // "23 - Salin" di campaign "… - ADS 23" → "ADS 23"
    const y = namingOf(e.camp.name);   // dipakai hanya kalau segmen itu memuat kode ini & bukan daftar ("279A, 274A, 273A" / "275, 276, 278" → tetap "279A")
    if (!badNaming(y) && !kodeSaja(y) && !y.includes(",") && new RegExp("(^|[^0-9A-Za-z])" + x + "$", "i").test(y)) return y;
  }
  if (!badNaming(x)) return x;
  if (e.level !== "ad") {   // nama campaign berupa ID → ambil dari nama iklan dengan spend terbesar di dalamnya
    const ads = adsIn(e).slice().sort((a, b) => (AM.get(b.id)?.spend || 0) - (AM.get(a.id)?.spend || 0));
    for (const a of ads) { const y = namingOf(a.name, true); if (!badNaming(y)) return y; }
  } else if (e.camp) { const y = namingOf(e.camp.name); if (!badNaming(y)) return y; }
  return x;
}
const namingKeyEnt = e => namingOfEnt(e).toLowerCase().replace(/[\s_.]+/g, "");
const accIdx = acc => ACCOUNTS.indexOf(acc);
function winAds(ents) {
  // SEMUA iklan ikut dijumlah (termasuk yang purchase 0) → spend/purchase/value sama dengan Ads Manager "Ad name contains …".
  // Naming yang total purchase-nya 0 tetap dibuang (bukan winning) — lihat filter m.purch > 0 di namingSummary/namingFix.
  const seen = new Set(), ads = [];
  ents.forEach(e => (e.level === "ad" ? [e] : adsIn(e)).forEach(a => { if (!seen.has(a.id) && scopeOk(a) && qOk(a)) { seen.add(a.id); ads.push(a); } }));
  return ads;
}
function namingGroups(ads, perAcc) {   // (naming + PRODUK) → iklan-iklannya. perAcc: per akun (sheet Naming) / gabungan semua akun (sheet Fix)
  // [naming-produk 19 Nov] naming sama tapi produk beda = baris terpisah (dulu digabung + 1 produk mayoritas → purchase Eye Cream masuk Tone Up)
  const g = new Map();
  ads.forEach(a => {
    const label = namingOfEnt(a);
    potongIklan(a).forEach(({ prod, m, bundle }) => {   // [katalog-produk] iklan katalog ber-breakdown ikut ke beberapa baris produk; [bundle 28 Nov] bundle dibagi rata
      const k = (perAcc ? a.acc.id + "|" : "") + label.toLowerCase().replace(/[\s_.]+/g, "") + "|" + prod + (bundle ? "|bundle" : "");
      if (!g.has(k)) g.set(k, { label, prod, bundle: !!bundle, acc: a.acc, list: [], ms: [] });
      const x = g.get(k); if (!x.list.includes(a)) x.list.push(a); x.ms.push(m);
    });
  });
  return [...g.values()];
}
const produkInvalid = rows => rows.filter(p => !p || String(p).includes(",")).length;   // validasi kolom Produk: 0 kosong, 0 gabungan
const namaAsli = list => [...list.reduce((m, a) => m.set(a.name, (m.get(a.name) || 0) + adSpend(a)), new Map())].sort((a, b) => b[1] - a[1]).map(x => x[0]).join("  |  ");   // nama iklan asli, spend terbesar dulu
function namingFix(ents, brand) {
  // sheet "Fix": TANPA akun — naming yang sama dari semua akun dijumlah jadi 1 baris, dikelompokkan per produk
  // [21 Okt] per brand (Fix Prepare / Fix Skinlyfe): naming yang sama di akun Prepare & Skinlyfe tidak lagi digabung (produk beda)
  const ads = winAds(ents).filter(a => !brand || String(a.acc.brand).toLowerCase() === String(brand).toLowerCase());
  const pOrder = p => { const i = PRODUCTS.findIndex(x => x.label === p); return i < 0 ? 999 : i; };
  const groups = namingGroups(ads, false).map(x => {
    const run = x.list.filter(a => (AM.get(a.id)?.spend || 0) > 0);
    return { ...x, m: sumM(x.ms), run,
      camps: [...new Set(run.map(a => a.camp))], accs: [...new Set(x.list.map(a => a.acc.id))] };
  }).filter(x => x.m.purch > 0)
    .sort((a, b) => pOrder(a.prod) - pOrder(b.prod) || winScore(b.m) - winScore(a.m));
  const rk = new Map();   // peringkat dihitung per produk
  return {
    title: `Gabungan semua akun per naming · semua iklan dijumlah (sama dengan Ads Manager) · hanya naming yang ada purchase · ${groups.length} konten · naming sama dari akun berbeda dijumlah jadi 1 · dikelompokkan per produk`,
    head: ["Peringkat", "Naming", "Produk", "Jumlah akun", "Iklan yang jalan (ada spend)", "Campaign yang jalan", ...MCOLS.map(c => c.t), "Nama iklan asli"],
    kinds: ["int", "txt", "txt", "int", "int", "int", ...MCOLS.map(c => MKIND[c.k]), "txt"],
    rows: groups.map(x => [rk.set(x.prod, (rk.get(x.prod) || 0) + 1).get(x.prod), x.label, prodTampil(x), x.accs.length, x.run.length, x.camps.length, ...MCOLS.map(c => c.x(x.m)), namaAsli(x.list)]),
    total: ["", "TOTAL", "", "", groups.reduce((t, x) => t + x.run.length, 0), groups.reduce((t, x) => t + x.camps.length, 0), ...MCOLS.map(c => c.x(sumM(groups.map(x => x.m)))), ""],
    dup: groups.map(x => x.accs.length > 1), dupCol: 1,
    raws: groups.map(x => x.m), sumCols: [4, 5], countCol: 1, countWord: "naming",
    produkInvalid: produkInvalid(groups.map(x => x.prod))
  };
}
function namingSummary(ents) {
  // dihitung SELALU dari level iklan (nama konten) — export dari Campaigns, Ad sets, atau Ads menghasilkan sheet Naming yang SAMA
  const ads = winAds(ents);
  const all = namingGroups(ads, true);
  const groups = all.map(x => ({ ...x, m: sumM(x.ms),
      run: x.list.filter(a => (AM.get(a.id)?.spend || 0) > 0),
      camps: [...new Set(x.list.filter(a => (AM.get(a.id)?.spend || 0) > 0).map(a => a.camp))], accs: [...new Set(x.list.map(a => a.acc.name))] }))
    .filter(x => x.m.purch > 0)   // naming tanpa purchase = tidak winning → tidak masuk
    .sort((a, b) => accIdx(a.acc) - accIdx(b.acc) || winScore(b.m) - winScore(a.m));
  const rk = new Map();   // peringkat dihitung per akun
  return {
    title: `Summary per naming (nama konten iklan) · semua iklan dijumlah (sama dengan Ads Manager) · hanya naming yang ada purchase · ${groups.length} konten · B2/B3/SQ/Shopee/VATC/Copy digabung · sama untuk export Campaigns/Ad sets/Ads`,
    head: ["Peringkat", "Akun", "Naming", "Produk", "Iklan yang jalan (ada spend)", "Campaign yang jalan", ...MCOLS.map(c => c.t), "Campaign", "Nama iklan asli"],
    kinds: ["int", "txt", "txt", "txt", "int", "int", ...MCOLS.map(c => MKIND[c.k]), "txt", "txt"],
    rows: groups.map(x => [rk.set(x.acc.id, (rk.get(x.acc.id) || 0) + 1).get(x.acc.id), x.acc.name, x.label, prodTampil(x), x.run.length, x.camps.length, ...MCOLS.map(c => c.x(x.m)), [...new Set(x.list.map(a => a.camp))].map(c => c.name).join("  |  "), namaAsli(x.list)]),
    total: ["", "TOTAL", `${groups.length} naming`, "", groups.reduce((t, x) => t + x.run.length, 0), groups.reduce((t, x) => t + x.camps.length, 0), ...MCOLS.map(c => c.x(sumM(groups.map(x => x.m)))), "", ""],
    dup: groups.map(x => x.list.length > 1), dupCol: 2,
    raws: groups.map(x => x.m), sumCols: [4, 5], countCol: 2, countWord: "naming",
    produkInvalid: produkInvalid(groups.map(x => x.prod))
  };
}
function exportData() {
  const mh = MCOLS.map(c => c.t), mk = MCOLS.map(c => MKIND[c.k]), mv = m => MCOLS.map(c => c.x(m));
  const viewName = { all: "All ads", ai: "Montera AI", winning: "Winning ads", content: "Winning content", daily: "Rekap harian", check: "Cek data" }[S.view];
  if (S.view === "daily") {
    const rows = dailyFrom(dailySource());
    return { title: `Rekap harian · ${rangeText()}`, head: ["Tanggal", ...mh], kinds: ["txt", ...mk], rows: rows.map(({ d, m }) => [fmtDay(d), ...mv(m)]), total: ["TOTAL", ...mv(sumM(rows.map(r => r.m)))] };
  }
  if (S.view === "check") {
    const sumD = days => RANGE.reduce((t, d) => t + (days[d]?.[0] || 0), 0);
    const rows = scopedAccounts().filter(a => !a.err).map(a => { const m = daysM(a.days); return [a.name, a.id, Math.round(sumD(a.daysAll)), Math.round(sumD(a.daysCamp)), Math.round(a.ads.reduce((t, x) => t + sumD(x.days), 0)), m.purch, Math.round(m.value)]; });
    return { title: `Cek data · ${rangeText()}`, head: ["Akun", "ID", "Spend level akun", "Spend campaign Active+Paused", "Spend per iklan", "Purchases", "Conversion value"], kinds: ["txt", "txt", "rp", "rp", "rp", "int", "rp"], rows };
  }
  if (S.view === "content") {
    const g = {}; ADS.filter(a => scopeOk(a) && qOk(a)).forEach(a => potongIklan(a).forEach(({ prod, m, bundle }) => { const x = (g[a.ck + "|" + prod + (bundle ? "|b" : "")] ||= { name: a.name, prod, bundle: !!bundle, ads: [], ms: [] }); x.ads.push(a); x.ms.push(m); }));   // [naming-produk] konten + produk (katalog & bundle dipecah)
    const list = Object.values(g).map(x => ({ ...x, m: sumM(x.ms) })).filter(x => x.m.spend > 0 || x.m.purch > 0 || x.m.value > 0).sort((a, b) => winScore(b.m) - winScore(a.m));   // [konten-meta 07 Des] sisa katalog berpurchase tanpa spend ikut (= Meta)
    return { title: `Winning content · ${rangeText()}`, head: ["Konten", "Produk", "Jumlah akun", "Jumlah iklan", ...mh], kinds: ["txt", "txt", "int", "int", ...mk],
      rows: list.map(x => [x.name, prodTampil(x), new Set(x.ads.map(a => a.acc.id)).size, x.ads.length, ...mv(x.m)]), total: ["TOTAL", "", "", list.reduce((t, x) => t + x.ads.length, 0), ...mv(sumM(list.map(x => x.m)))] };
  }
  const mOf = e => M.get(e.id);
  const ikutTabel = !!S.sort.n && S.view !== "winning";   // [urut 02 Des] pengguna mengurutkan kolom → Excel IKUT urutan & filter yang tampil
  const ents = ikutTabel ? visibleRows() : visibleRows().slice().sort((a, b) => {   // dikelompokkan: Naikkan budget → Potensi → Optimasi → Pantau → Matikan, di dalamnya yang paling winning dulu
    const va = clGet(a.id)?.data?.verdict, vb = clGet(b.id)?.data?.verdict;
    const ra = VRANK[V[va] ? va : AI.get(a.id).v], rb = VRANK[V[vb] ? vb : AI.get(b.id).v];
    return accIdx(a.acc) - accIdx(b.acc) || ra - rb || winScore(mOf(b)) - winScore(mOf(a));
  });
  const verdict = e => { const c = clGet(e.id)?.data; return { v: c && V[c.verdict] ? c.verdict : AI.get(e.id).v, why: c?.summary || AI.get(e.id).r[0] }; };
  const summary = namingSummary(ents);
  const fixes = [...new Set(winAds(ents).map(a => a.acc.brand))].sort().map(b => ({ brand: b, d: namingFix(ents, b) }));   // [21 Okt] Fix per brand
  const fix = { produkInvalid: fixes.reduce((t, x) => t + (x.d.produkInvalid || 0), 0) };
  if (summary.produkInvalid || fix.produkInvalid)   // seharusnya selalu 0 (produk per iklan, kosong = "Belum diketahui"); kalau tidak, jangan diam-diam
    alert(`Peringatan: kolom Produk tidak valid (kosong/gabungan) — sheet Naming ${summary.produkInvalid}, sheet Fix ${fix.produkInvalid}. Tambahkan kata kunci produk di config.php → 'products'.`);
  return {
    title: `${viewName} · ${LVL[S.level][2]}s · ${rangeText()}`,
    head: ["Peringkat", "Akun", LVL[S.level][2] === "Ad" ? "Iklan" : LVL[S.level][2], "Naming", "Produk", "Delivery", "Rekomendasi", "Budget harian", ...mh, "Alasan rekomendasi", "Campaign", "ID"],
    kinds: ["int", "txt", "txt", "txt", "txt", "txt", "verdict", "rp", ...mk, "txt", "txt", "id"],
    rows: (rk => ents.map((e, ix) => { const vd = verdict(e); rk.set(e.acc.id, (rk.get(e.acc.id) || 0) + 1); return [ikutTabel ? ix + 1 : rk.get(e.acc.id), e.acc.name, e.name, namingOfEnt(e), prodLabel(e), delivery(e).t, V[vd.v].label, e.budget ? Math.round(e.budget) : null, ...mv(mOf(e)), vd.why, e.level === "campaign" ? "" : e.camp.name, e.id]; }))(new Map()),
    raws: ents.map(mOf), sumCols: [7], countCol: 2, countWord: LVL[S.level][1],
    total: ["", "TOTAL", `${ents.length} ${LVL[S.level][1]}`, "", "", "", "", ents.reduce((t, e) => t + (e.budget || 0), 0) || null, ...mv(sumM(ents.map(mOf))), "", "", ""],
    summary,
    fixes
  };
}
function exportFor(accId) {   // hitung ulang khusus 1 akun (atau semua), lalu kembalikan tampilan seperti semula
  const prev = S.acc; S.acc = accId; compute();
  const d = exportData();
  S.acc = prev; compute();
  return d;
}

// ---------- desain sheet ----------
const XS = (() => {
  const line = { style: "thin", color: { rgb: "DADDE1" } }, border = { top: line, bottom: line, left: line, right: line };
  const FMT = { rp: '"Rp"#,##0', int: "#,##0", dec: "0.00", pct: '0.00"%"' };
  const VCOL = { "Naikkan budget": "1E8E3E", "Potensi winning": "7E3FF2", "Optimasi": "B06000", "Matikan": "D01C39", "Pantau": "606770" };
  return {
    title: { font: { bold: true, sz: 14, color: { rgb: "FFFFFF" } }, fill: { patternType: "solid", fgColor: { rgb: "4B2CC9" } }, alignment: { vertical: "center", horizontal: "left", indent: 1 } },
    sub: { font: { italic: true, sz: 10, color: { rgb: "65676B" } }, alignment: { vertical: "center", horizontal: "left", indent: 1 } },
    head: { font: { bold: true, sz: 11, color: { rgb: "FFFFFF" } }, fill: { patternType: "solid", fgColor: { rgb: "6A4DFF" } }, alignment: { vertical: "center", horizontal: "center", wrapText: true }, border },
    cell: (kind, zebra, extra = {}) => ({ border, font: { sz: 11, ...(extra.font || {}) }, fill: extra.fill || (zebra ? { patternType: "solid", fgColor: { rgb: "F6F4FF" } } : undefined),
      alignment: { vertical: "center", horizontal: ["rp", "int", "dec", "pct"].includes(kind) ? "right" : kind === "verdict" ? "center" : "left", wrapText: false }, numFmt: FMT[kind] }),
    total: kind => ({ border: { ...border, top: { style: "medium", color: { rgb: "4B2CC9" } } }, font: { bold: true, sz: 11, color: { rgb: "1C2B33" } }, fill: { patternType: "solid", fgColor: { rgb: "E5DEFF" } },
      alignment: { vertical: "center", horizontal: ["rp", "int", "dec", "pct"].includes(kind) ? "right" : "left" }, numFmt: FMT[kind] }),
    vcol: VCOL
  };
})();
function buildSheet(XLSX, d, title) {
  // kolom bantu tersembunyi (klik, video 3 dtk, ThruPlay, impr×freq) → baris TOTAL bisa dihitung ulang saat difilter
  const mStart = d.head.indexOf(MCOLS[0].t), HELP = !!(d.raws && mStart >= 0), nVis = d.head.length;
  if (HELP) {
    const raws = d.raws;
    d = { ...d, head: [...d.head, "_klik", "_video3dtk", "_thruplay", "_imprxfreq"], kinds: [...(d.kinds || d.head.map(() => "txt")), "int", "int", "int", "int"],
      rows: d.rows.map((r, i) => { const m = raws[i] || {}; return [...r, m.clicks || 0, m.v3 || 0, m.thru || 0, Math.round(m.fImpr || 0)]; }),
      total: d.total ? [...d.total, 0, 0, 0, 0] : d.total };
  }
  const kinds = d.kinds || d.head.map(() => "txt"), n = d.head.length;
  // [mode-ketat laporan 20 Nov, Mufti] status ✅/⏳ ikut di baris ke-2 setiap sheet Excel (aturan sama dengan periodRange)
  const stV = (!VALID_SD || S.to > VALID_SD) && !GB_ADMIN ? " · ⏳ SEDANG DICEK — angka sementara, bisa berubah"   // [gerbang 28 Nov] tim tanpa istilah teknis
    : (!VALID_SD || S.to > VALID_SD)
    ? ` · ⏳ BELUM VALID: ${VALID_SD ? "data setelah " + VALID_SD.split("-").reverse().join("/") + " belum lolos cek akun Meta" : "status validasi belum terbaca"}`
    : ` · ✅ valid: cek akun Meta OK s/d ${VALID_SD.split("-").reverse().join("/")} (H-1 toleransi ≤ 0,1%)`;   // [21 Nov] dulu ditulis "selisih 0", padahal cek pagi bertoleransi
  const ck = cocokRingkas(), jamX = new Date().toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: WIB });   // [cocok-meta 07 Des]
  const aoa = [[title], [(d.title || "") + stV + ` · ${ck.teks} · diexport ${jamX} WIB`], d.head, ...d.rows, ...(d.total ? [d.total] : [])];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const enc = (r, c) => XLSX.utils.encode_cell({ r, c });
  const set = (r, c, s) => { const a = enc(r, c); if (!ws[a]) ws[a] = { t: "s", v: "" }; ws[a].s = s; if (s.numFmt && ws[a].t === "n") ws[a].z = s.numFmt; };
  for (let c = 0; c < n; c++) { set(0, c, XS.title); set(1, c, XS.sub); set(2, c, XS.head); }
  const roasCol = d.head.indexOf("Purchase ROAS");
  d.rows.forEach((row, i) => {
    const r = i + 3, zebra = i % 2 === 1;
    for (let c = 0; c < n; c++) {
      let extra = {};
      if (kinds[c] === "verdict" && XS.vcol[row[c]]) extra.font = { bold: true, color: { rgb: XS.vcol[row[c]] } };
      if (c === roasCol && typeof row[c] === "number" && row[d.head.indexOf("Purchases with shared items")] > 0) extra.font = { bold: true, color: { rgb: row[c] >= TARGET.roas ? "1E8E3E" : "D01C39" } };
      if (d.dup?.[i] && c === (d.dupCol ?? 0)) extra = { font: { bold: true, color: { rgb: "4B2CC9" } }, fill: { patternType: "solid", fgColor: { rgb: "FFF4D6" } } };   // naming yang muncul > 1x ditandai
      if (kinds[c] === "id") { const a = enc(r, c); if (ws[a]) { ws[a].t = "s"; ws[a].v = String(row[c]); } }
      set(r, c, XS.cell(kinds[c], zebra, extra));
    }
  });
  if (d.total) { const r = d.rows.length + 3; for (let c = 0; c < n; c++) set(r, c, XS.total(kinds[c])); }
  // baris TOTAL = rumus SUBTOTAL → ikut berubah kalau sheet difilter (akun, produk, naming, dll.)
  if (d.total && d.rows.length) {
    const r = d.rows.length + 3, R1 = 4, R2 = d.rows.length + 3, col = c => XLSX.utils.encode_col(c);
    const SUM = c => `SUBTOTAL(109,${col(c)}${R1}:${col(c)}${R2})`;
    const putF = (c, f, str) => { const a = enc(r, c), o = ws[a] || {}; ws[a] = { ...o, t: str ? "s" : "n", f, v: str ? (o.v ?? "") : (typeof o.v === "number" ? o.v : 0) }; if (!str && o.s?.numFmt) ws[a].z = o.s.numFmt; };
    (d.sumCols || []).forEach(c => putF(c, SUM(c)));
    if (d.countCol != null) putF(d.countCol, `SUBTOTAL(103,${col(d.countCol)}${R1}:${col(d.countCol)}${R2})&" ${d.countWord || "baris"}"`, true);
    if (HELP) {
      const mc = k => mStart + MCOLS.findIndex(x => x.k === k), H = { clicks: nVis, v3: nVis + 1, thru: nVis + 2, fImpr: nVis + 3 };
      const Sk = k => SUM(H[k] ?? mc(k)), div = (a, b, x = "") => `IFERROR(${Sk(a)}/${Sk(b)}${x},"")`;
      const F = { spend: SUM(mc("spend")), purch: SUM(mc("purch")), value: SUM(mc("value")), atc: SUM(mc("atc")), vc: SUM(mc("vc")), impr: SUM(mc("impr")),
        roas: div("value", "spend"), cpatc: div("spend", "atc"), cpvc: div("spend", "vc"), cpc: div("spend", "clicks"), cpa: div("spend", "purch"),
        hook: div("v3", "impr", "*100"), hold: div("thru", "impr", "*100"), freq: div("fImpr", "impr"), ctr: div("clicks", "impr", "*100") };
      MCOLS.forEach(x => F[x.k] && putF(mc(x.k), F[x.k]));
      Object.values(H).forEach(c => putF(c, SUM(c)));
    }
  }
  ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: nVis - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: nVis - 1 } }];
  ws["!rows"] = [{ hpt: 28 }, { hpt: 18 }, { hpt: 36 }];
  ws["!cols"] = d.head.map((h, i) => {
    const longest = Math.max(...d.rows.slice(0, 400).map(r => { const v = r[i]; return typeof v === "number" ? (kinds[i] === "rp" ? String(Math.round(v)).length + 6 : String(v).length + 2) : String(v ?? "").length; }), 0);
    const max = ["Alasan rekomendasi", "Akun", `Daftar ${LVL[S.level][0]}`].includes(h) ? 48 : 46;
    return i >= nVis ? { wch: 10, hidden: true } : { wch: Math.min(max, Math.max(10, Math.min(String(h).length, 18), longest + 2)) };
  });
  ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 2, c: 0 }, e: { r: d.rows.length + 2, c: nVis - 1 } }) };
  return ws;
}

function comboName(accs) {   // "PREPARE CPAS - HK 1 - HK 2 - HK 3, Selow 0739 - 0740"
  const g = new Map();
  accs.forEach(a => { const i = a.name.lastIndexOf(" - "); const [pre, suf] = i > 0 ? [a.name.slice(0, i), a.name.slice(i + 3)] : [a.name, ""];
    if (!g.has(pre)) g.set(pre, []); if (suf) g.get(pre).push(suf); });
  return [...g.entries()].map(([pre, sufs]) => sufs.length ? `${pre} - ${sufs.join(" - ")}` : pre).join(", ");
}
function collectExport(target) {   // target: ID akun, array ID akun, atau kosong (= akun yang dicentang / dipilih / semua yang tampil)
  let ids = Array.isArray(target) ? target : target && target !== "all" ? [target] : S.acc ? [S.acc] : S.multi.size ? [...S.multi]
    : ACCOUNTS.filter(a => !a.err && a.loaded && pfOk(a)).map(a => a.id);
  const accs = ACCOUNTS.filter(a => ids.includes(a.id) && !a.err);   // urut sesuai config: HK 1, HK 2, HK 3 …
  const prevAcc = S.acc, prevMulti = S.multi;
  S.acc = accs.length === 1 ? accs[0].id : null; S.multi = new Set(accs.map(a => a.id)); compute();
  const d = exportData();
  S.acc = prevAcc; S.multi = prevMulti; compute();
  const name = comboName(accs) || "kosong";
  const out = [{ name: "Data", title: `MONTERA ADS · ${name}`, d }];
  if (d.summary && d.summary.rows.length) out.push({ name: "Naming", title: `MONTERA ADS · ${name} · Naming (winning)`, d: d.summary });
  (d.fixes || []).forEach(f => { if (f.d.rows.length) out.push({ name: `Fix ${f.brand}`, title: `MONTERA ADS · ${name} · Fix ${f.brand} (gabungan semua akun ${f.brand})`, d: f.d }); });   // [21 Okt] Fix per brand
  const viewName = { all: "All ads", ai: "Montera AI", winning: "Winning ads", content: "Winning content", daily: "Rekap harian", check: "Cek data" }[S.view] + (["all", "ai", "winning"].includes(S.view) ? " · " + LVL[S.level][2] + "s" : "");
  const fileTag = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80)}${S.f.prod !== "all" ? "-" + String(S.f.prod).toLowerCase().replace(/[^a-z0-9]+/g, "") : ""}-${S.view === "daily" ? "rekap-harian" : S.view === "all" ? LVL[S.level][1].replace(" ", "") : S.view}-${S.from}_${S.to}`;
  return { sheets: out, tag: name, viewName, fileTag };
}
// ---- pilih akun sebelum download ----
function openExportPicker() {
  const sel = new Set(S.acc ? [S.acc] : ACCOUNTS.filter(a => !a.err && a.loaded && (S.brand === "all" || a.brand === S.brand) && (S.pf === "all" || a.pf === S.pf)).map(a => a.id));
  const groups = {}; ACCOUNTS.forEach(a => (groups[`${a.brand} · ${a.pf}`] ||= []).push(a));
  const box = document.createElement("div"); box.className = "xp-back";
  const draw = () => {
    box.innerHTML = `<div class="xp" role="dialog" aria-label="Download Excel">
      <div class="xp-h"><b>Download Excel</b><button class="xp-x" data-xp="close" aria-label="Tutup">✕</button></div>
      <p class="xp-sub">${esc(rangeText())} · ${esc(LVL[S.level][2])}s${S.f.prod !== "all" ? ` · Produk: <b>${esc(S.f.prod === "none" ? PROD_BELUM : S.f.prod)}</b>` : ""}${filterCount() ? ` · ${filterCount()} filter aktif` : ""}</p>
      <div class="xp-q"><button class="btn sm-btn" data-xp="all">Pilih semua</button><button class="btn sm-btn" data-xp="none">Kosongkan</button></div>
      <div class="xp-list">${Object.entries(groups).map(([g, list]) => `<div class="xp-g"><label class="xp-gh"><input type="checkbox" data-xpg="${esc(g)}" ${list.every(a => sel.has(a.id)) ? "checked" : ""}> ${esc(g)}</label>
        ${list.map(a => `<label class="xp-i ${a.err || !a.loaded ? "dis" : ""}"><input type="checkbox" data-xpa="${a.id}" ${sel.has(a.id) ? "checked" : ""} ${a.err || !a.loaded ? "disabled" : ""}> ${esc(a.name)}</label>`).join("")}</div>`).join("")}</div>
      <div class="xp-f"><span><b class="xp-n">${sel.size}</b> akun → <b>2 sheet</b> (Data + Naming, bisa difilter per akun & produk)</span><button class="btn primary" data-xp="go" ${sel.size ? "" : "disabled"}>⤓ Download</button></div></div>`;
  };
  box.addEventListener("click", e => {
    const t = e.target;
    if (t === box || t.closest('[data-xp="close"]')) { box.remove(); return; }
    if (t.closest('[data-xp="all"]')) { ACCOUNTS.filter(a => !a.err && a.loaded).forEach(a => sel.add(a.id)); upd(); return; }
    if (t.closest('[data-xp="none"]')) { sel.clear(); upd(); return; }
    const go = t.closest('[data-xp="go"]'); if (go) { box.remove(); doExport([...sel], $("#btnExport"), "xlsx"); return; }
  });
  box.addEventListener("change", e => {
    const t = e.target;
    if (t.dataset.xpa) { t.checked ? sel.add(t.dataset.xpa) : sel.delete(t.dataset.xpa); upd(); }
    if (t.dataset.xpg) { ACCOUNTS.filter(a => `${a.brand} · ${a.pf}` === t.dataset.xpg && !a.err && a.loaded).forEach(a => t.checked ? sel.add(a.id) : sel.delete(a.id)); upd(); }
  });
  // [centang 19 Nov] centang di dialog: hanya checkbox, centang grup & jumlah yang berubah (dialog tidak digambar ulang → daftar tidak lompat)
  function upd() {
    box.querySelectorAll("[data-xpa]").forEach(c => { c.checked = sel.has(c.dataset.xpa); });
    box.querySelectorAll("[data-xpg]").forEach(c => { c.checked = ACCOUNTS.filter(a => `${a.brand} · ${a.pf}` === c.dataset.xpg).every(a => sel.has(a.id)); });
    box.querySelector(".xp-n").textContent = sel.size; box.querySelector('[data-xp="go"]').disabled = !sel.size;
  }
  draw(); document.body.appendChild(box);
}
async function doExport(target, btn, mode) {   // mode: "xlsx" (default) atau "gsheet"
  mode = mode || btn?.dataset?.mode || "xlsx";
  const label = btn?.innerHTML;
  let win = null;
  if (mode === "gsheet") {   // buka tab dulu (sebelum await) supaya tidak diblokir popup blocker
    win = window.open("", "_blank");
    if (win) win.document.write('<p style="font:16px system-ui;padding:24px;color:#4B2CC9">⏳ Montera Ads sedang membuat Google Sheet… (bisa 10–60 detik)</p>');
  }
  const gbAkun = Array.isArray(target) ? ACCOUNTS.filter(a => target.includes(a.id)) : target && target !== "all" && ACCOUNTS.some(a => a.id === target) ? ACCOUNTS.filter(a => a.id === target) : scopedAccounts();
  if (!GB_ADMIN && gbTahanScope(gbAkun)) {   // [gerbang 28 Nov] cakupan memuat akun yang gagal cek → tim tidak menerima angkanya
    if (win) win.close(); alert("⏳ Sebagian angka sedang dicek — Excel bisa diunduh setelah lolos pengecekan."); return;
  }
  if (btn) { btn.classList.add("busy"); if (btn.id === "btnExport" || btn.id === "btnSheets") btn.textContent = mode === "gsheet" ? "Membuat Google Sheet…" : "Menyiapkan Excel…"; }
  try {
    // [h1-sheet 22 Okt] export laporan (Data/Naming/Fix) = data iklan s/d KEMARIN; rentang yang memuat hari ini dipotong ke kemarin
    if (S.to >= TODAY) {
      const kmr = addDays(TODAY, -1), dari = S.from < TODAY ? S.from : kmr;
      if (!confirm(`Export laporan hanya memuat data iklan s/d kemarin.\nRentang diganti jadi ${fmtD(dari)} – ${fmtD(kmr)}. Lanjut?`)) throw new Error("Export dibatalkan.");
      await setRange(dari, kmr, dari === kmr ? "yesterday" : "custom");
    }
    if (S.view === "daily" && QSET) await siapkanHarian(ADS.filter(a => scopeOk(a) && qOk(a)));   // [cepat] rekap harian dengan pencarian butuh rincian harian
    { await muatCocok(); const ck = cocokRingkas(gbAkun);   // [cocok-meta 07 Des 2026, Mufti] export rentang yang belum lengkap / belum cocok Meta = peringatan besar
      if (["belum", "beda", "galat"].includes(ck.jenis) && !confirm(`⚠⚠ PERINGATAN — ANGKA BELUM FINAL ⚠⚠\n\n${ck.teks}\n\nExcel akan berbeda dengan Ads Manager untuk akun/tanggal itu. Status ini ikut tertulis di baris ke-2 setiap sheet.\n\nTetap export?`)) throw new Error("Export dibatalkan."); }
    const { sheets, tag, viewName, fileTag } = collectExport(target);
    if (mode === "gsheet") {
      const payload = { title: `Montera Ads · ${tag} · ${viewName} · ${rangeText()}`, sheets: sheets.map(({ name, d }) => ({
        name, title: name === "Info" ? "MONTERA ADS · Info" : `MONTERA ADS · ${name}`, sub: d.title || "", head: d.head, rows: d.rows, total: d.total || null,
        kinds: d.kinds || d.head.map(() => "txt"), dup: d.dup || null, dupCol: d.dupCol ?? 0,
        roasCol: d.head.indexOf("Purchase ROAS"), purchCol: d.head.indexOf("Purchases with shared items"), target: TARGET.roas })) };
      const j = await api("gsheet", payload);
      if (j.error || !j.url) throw new Error(j.error?.message || "Gagal membuat Google Sheet");
      if (win) win.location.href = j.url; else window.open(j.url, "_blank");
    } else {
      const XLSX = await loadXLSX(), wb = XLSX.utils.book_new();
      sheets.forEach(({ name, title, d }) => XLSX.utils.book_append_sheet(wb, buildSheet(XLSX, d, title || `MONTERA ADS · ${name}`), name));
      XLSX.writeFile(wb, `montera-ads-${fileTag}.xlsx`, { cellStyles: true });
    }
  } catch (err) { if (win) win.close(); alert(err.message); }
  if (btn) { btn.classList.remove("busy"); btn.innerHTML = label; }
}
$("#btnSheets")?.addEventListener("click", e => doExport(undefined, e.currentTarget, "gsheet"));
$("#btnExport").addEventListener("click", e => {   // ada akun dicentang / 1 akun dipilih → langsung download; kalau belum → pilih akun dulu
  if (S.multi.size || S.acc) doExport(undefined, e.currentTarget, "xlsx"); else openExportPicker();
});


// =========================================================
// AI ASISTEN (chat) — tanya apa saja + AI bisa eksekusi tindakan ke Meta
// =========================================================
const CHAT = { open: false, busy: false, msgs: store.get("ac_chat", []) };   // {role, content, actions?}
const CHAT_SYS = () => CL_RULES + `
Kamu asisten di dashboard "Ads Command". User bertanya soal campaign & iklannya. Jawab berdasarkan DATA DASHBOARD di bawah (sudah sesuai filter akun, pencarian & tanggal yang sedang dibuka user). Kalau yang ditanya tidak ada di data, bilang jujur dan sarankan filter/tanggal yang perlu dibuka.
Kamu BISA mengusulkan tindakan yang akan dieksekusi dashboard ke Meta SETELAH user klik "Jalankan":
- {"type":"pause","id":"<id campaign/adset/iklan dari data>","reason":"alasan + angka"}
- {"type":"activate","id":"...","reason":"..."}
- {"type":"set_budget","id":"<id campaign/adset yang punya budget_harian>","value":<budget harian baru dalam Rupiah>,"reason":"..."}
Aturan tindakan: hanya pakai id yang ada di data. Naik budget maksimal +30% per tindakan, turun maksimal -50% (lebih buruk dari itu → pause). Jangan usulkan tindakan kalau datanya belum cukup — jelaskan saja kenapa. Kamu TIDAK bisa mengedit video/teks creative; untuk itu beri saran konkret (hook, angle, CTA, thumbnail) yang dikerjakan tim.
GAYA NGOBROL:
- Kalau pesan user cuma sapaan/basa-basi (halo, hai, pagi, tes, makasih, oke, dll) → balas ramah & singkat, contoh: "Halo kak! 👋 Aku Montera AI. Ada yang bisa aku bantu soal iklan hari ini?" lalu tawarkan 3 contoh pertanyaan yang relevan dengan data (mis. campaign paling boncos, yang layak di-scale, rekap per funnel). JANGAN langsung analisis, actions harus [].
- Kalau ditanya kamu siapa/pakai model apa → jawab: "Aku Montera AI, analis iklan internal Montera." Jangan menyebut nama model atau perusahaan AI apa pun.
- Kalau pertanyaannya serius soal iklan → fokus, serius, teliti. Sebelum menulis angka, cek ulang angkanya ke DATA DASHBOARD; jangan membulatkan sembarangan.
CARA MENJAWAB ANALISIS (wajib untuk pertanyaan soal iklan):
- Pakai HANYA data di DATA DASHBOARD sesuai "filter" saat ini. Kalau filter = 1 akun, JANGAN menyebut atau menyarankan campaign dari akun lain. Abaikan angka dari jawaban sebelumnya kalau filter/tanggal berubah.
- Mulai dengan **Ringkasan**: total spend, value, ROAS, purchase di filter ini + 1 kalimat kondisi.
- Lalu **Yang bikin boncos** (nama campaign + spend + ROAS/CPP + kenapa: hook/CTR rendah? ATC banyak tapi purchase sedikit? frequency tinggi?) dan **Yang layak di-scale** (nama + angka).
- Lalu **Rencana budget**: berapa rupiah dikurangi dari mana dan dipindah ke mana, total sebelum → sesudah.
- Hook rate rendah (<20%) = 3 detik awal video lemah; hold rate rendah = isi video tidak menahan; CTR bagus tapi CPP mahal = masalah di Shopee (harga/voucher/listing). Pakai angka ini untuk diagnosis.
- DILARANG saran generik yang tidak didukung angka (mis. "pastikan stok aman"). Jangan pernah menyebut nama model/AI di belakangmu; kamu adalah Montera AI.
- Jujur: kalau data hari ini masih sedikit, katakan keputusan apa yang aman sekarang dan apa yang harus menunggu.
Balas HANYA JSON valid: {"reply":"jawaban untuk user dalam Bahasa Indonesia. Boleh **tebal** dan baris diawali '- ' untuk poin","actions":[...]}
DATA DASHBOARD (JSON):
` + JSON.stringify(chatContext());

function chatContext() {
  const max = AI_CFG.provider === "ollama" ? 25 : 60, multi = RANGE.length > 1;
  const camps = CAMPAIGNS.filter(c => adsIn(c).length && (M.get(c.id).spend > 0 || isOn(c))).sort((x, y) => M.get(y.id).spend - M.get(x.id).spend).slice(0, max);
  return {
    periode: periodInfo(), target: targetInfo(),
    filter: { akun: S.acc ? ACCOUNTS.find(a => a.id === S.acc).name : "semua", portfolio: S.pf, pencarian: S.q || null },
    total_per_akun: scopedAccounts().filter(a => !a.err && a.loaded).map(a => ({ akun: a.name, ...mObj(accMetrics(a)) })),
    per_funnel: [...FUNNELS.map(f => f.label), "Lainnya"].map(l => { const cs = CAMPAIGNS.filter(c => adsIn(c).length && inFunnel(c, l)); return { funnel: l, campaign: cs.length, ...mObj(sumM(cs.map(c => M.get(c.id)))) }; }),
    campaigns: camps.map(c => ({
      id: c.id, nama: c.name, akun: c.acc.name, delivery: delivery(c).t, mulai: c.start,
      budget_harian: c.budgetType === "Daily" ? Math.round(c.budget) : null, ...mObj(M.get(c.id)), penilaian_rule: AI.get(c.id).v,
      adsets_dengan_budget: c.adsets.filter(s => s.budgetType === "Daily").map(s => ({ id: s.id, nama: s.name, budget_harian: Math.round(s.budget) })),
      iklan: adsIn(c).sort((x, y) => AM.get(y.id).spend - AM.get(x.id).spend).slice(0, 4).map(a => ({ id: a.id, nama: a.name, delivery: delivery(a).t, primary_text: a.desc.slice(0, 120), ...mObj(AM.get(a.id)) })),
      harian: multi && AI_CFG.provider !== "ollama" ? dailyFrom(panelDays(c)).filter(r => r.m.spend > 0).reverse().map(r => [r.d, Math.round(r.m.spend), r.m.purch, Math.round(r.m.value)]) : undefined
    })),
    format_harian: "[tanggal, spend, purchases, conversion_value]"
  };
}

const mdLite = t => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").split("\n").map(l => /^\s*[-•]\s+/.test(l) ? `<li>${l.replace(/^\s*[-•]\s+/, "")}</li>` : l ? `<p>${l}</p>` : "").join("").replace(/(<li>[\s\S]*?<\/li>)(?!<li>)/g, "$1</ul>").replace(/(?<!<\/li>)<li>/g, "<ul><li>");

function actionInfo(a) {
  const e = BY_ID.get(String(a.id));
  if (!e) return { e: null, label: "ID tidak dikenal", bad: "Item tidak ada di data dashboard." };
  if (a.type === "pause") return { e, label: `Matikan ${LVL[e.level][0]}` };
  if (a.type === "activate") return { e, label: `Nyalakan ${LVL[e.level][0]}` };
  if (a.type === "set_budget") {
    if (e.budgetType !== "Daily" || !e.budget) return { e, label: "Ubah budget", bad: "Item ini tidak punya budget harian sendiri." };
    const pct = (a.value / e.budget - 1) * 100;
    const bad = pct > 30.5 ? "Kenaikan > 30% sekaligus berisiko reset learning — dibatasi." : pct < -50.5 ? "Penurunan > 50% — lebih baik pause." : a.value < 10000 ? "Budget minimal Rp10.000." : null;
    return { e, label: `Budget ${rp(e.budget)} → ${rp(a.value)} (${pct > 0 ? "+" : ""}${pct.toFixed(0)}%)`, bad };
  }
  return { e, label: a.type, bad: "Jenis tindakan tidak didukung." };
}
function actionCard(a, mi, ai) {
  const inf = actionInfo(a);
  const st = a.status === "done" ? `<span class="vb v-scale">✓ Dijalankan</span>` : a.status === "skip" ? `<span class="vb v-watch">Diabaikan</span>` : a.status === "err" ? `<span class="vb v-kill">Gagal: ${esc(a.err)}</span>` : a.status === "run" ? `<span class="spin-dot"></span>` :
    inf.bad ? `<span class="vb v-opt">${esc(inf.bad)}</span><button class="btn sm-btn" data-act="skip" data-mi="${mi}" data-ai="${ai}">Abaikan</button>` :
    `<button class="btn sm-btn primary" data-act="run" data-mi="${mi}" data-ai="${ai}">Jalankan</button><button class="btn sm-btn" data-act="skip" data-mi="${mi}" data-ai="${ai}">Abaikan</button>`;
  return `<div class="act-card"><div><b>${esc(inf.label)}</b><small>${inf.e ? `${esc(inf.e.name)} · ${esc(inf.e.acc.name)}` : esc(a.id)}</small><small class="muted">${esc(a.reason || "")}</small></div><div class="act-st">${st}</div></div>`;
}
function renderChat() {
  const box = $("#chatMsgs"); if (!box) return;
  const sugg = ["Campaign mana yang harus dimatikan?", "Mana yang layak dinaikkan budget?", "Kenapa ROAS-nya turun?", "Optimasi semua campaign yang lagi tampil"];
  box.innerHTML = (CHAT.msgs.length ? "" : `<div class="chat-hello"><b>Halo! Aku analis iklan ${AI_NAME}.</b><p>Aku membaca data yang sedang tampil (filter akun, pencarian & tanggal). Tanya apa saja — kalau perlu, aku usulkan tindakan (matikan, nyalakan, ubah budget) yang bisa lu jalankan sekali klik.</p></div>`) +
    CHAT.msgs.map((m, mi) => m.role === "user" ? `<div class="msg me">${esc(m.content)}</div>` :
      `<div class="msg bot">${mdLite(m.content)}${(m.actions || []).length ? `<div class="acts">${m.actions.map((a, ai) => actionCard(a, mi, ai)).join("")}${m.actions.filter(a => !a.status && !actionInfo(a).bad).length > 1 ? `<button class="btn sm-btn primary" data-act="runall" data-mi="${mi}">Jalankan semua (${m.actions.filter(a => !a.status && !actionInfo(a).bad).length})</button>` : ""}</div>` : ""}</div>`).join("") +
    (CHAT.busy ? thinkingHTML() : "");
  $("#chatSugg").innerHTML = CHAT.msgs.length ? "" : sugg.map(t => `<button class="chip" data-sugg="${esc(t)}">${esc(t)}</button>`).join("");
  $("#chatScope").textContent = `${S.acc ? ACCOUNTS.find(a => a.id === S.acc).name : "Semua akun"}${S.q ? ` · "${S.q}"` : ""} · ${periodLabel()}`;
  box.scrollTop = box.scrollHeight;
}
const THINK_STEPS = () => [`Membaca ${scopedAccounts().filter(a => a.loaded).length} akun & ${CAMPAIGNS.filter(c => adsIn(c).length && M.get(c.id).spend > 0).length} campaign aktif`, "Menghitung ROAS, CPP, cost per ATC per funnel", "Membedah hook rate & hold rate tiap iklan", "Mencari iklan yang bikin boncos", "Mencari kandidat winning untuk di-scale", "Menyusun rencana budget"];
let thinkT0 = 0, thinkTimer = null;
function thinkingHTML() {
  if (CHAT.casual) return `<div class="msg bot thinking"><div class="th-h">${MLOGO}<b>${AI_NAME} sedang mengetik</b><span class="typing"><i></i><i></i><i></i></span></div></div>`;
  const steps = THINK_STEPS(), sec = (Date.now() - thinkT0) / 1000, cur = Math.min(steps.length - 1, Math.floor(sec / 2.5));
  return `<div class="msg bot thinking"><div class="th-h">${MLOGO}<b>${AI_NAME} sedang berpikir</b><span class="muted sm">${Math.floor(sec)} dtk</span></div>
    <ol class="th-steps">${steps.map((t, i) => `<li class="${i < cur ? "done" : i === cur ? "now" : ""}">${i < cur ? "✓" : i === cur ? "<span class='spin-dot'></span>" : "•"} ${esc(t)}</li>`).join("")}</ol></div>`;
}
let saveChat = () => store.set("ac_chat", CHAT.msgs.slice(-30));
// Analisis data hanya kalau pertanyaannya soal iklan; sapaan/obrolan biasa dijawab santai & cepat tanpa membaca data
const AD_RE = /(iklan|\bads?\b|campaign|kampanye|ad ?set|roas|\bcpp\b|\bcpa\b|\bctr\b|\bcpc\b|\bcpm\b|hook|hold rate|spend|budget|boncos|rugi|scale|winning|konten|creative|kreatif|funnel|tofu|mofu|bofu|shopee|purchase|pembelian|\batc\b|add to cart|checkout|akun|\bhk ?\d|prepare|skinlyfe|selow|glowing|matikan|nyalakan|pause|naikkan|turunkan|performa|omzet|conversion|frequency|impres|reach|audience|\bmeta\b|facebook|instagram|rekap|analis|naming|\bvc\b|content view|hari ini|kemarin|minggu ini|bulan ini)/i;
const CASUAL_SYS = () => `Kamu ${AI_NAME}, asisten AI tim iklan Montera yang santai dan ramah, seperti teman ngobrol. Jawab singkat, natural, bahasa Indonesia santai (boleh gaul sedikit), sesuai yang ditanya saja. JANGAN membahas data iklan, angka, atau analisis kecuali user menanyakannya. Kalau cuma disapa ("p", "halo"), balas sapaan singkat 1 kalimat dan tawarkan bantuan. Pertanyaan umum (bukan soal iklan) jawab seperti AI biasa.
Balas HANYA JSON valid: {"reply":"jawaban (markdown ringan boleh)","actions":[]}`;
const isAdTalk = text => {
  if (AD_RE.test(text)) return true;
  const prev = [...CHAT.msgs].reverse().find(m => m.role === "assistant");
  const words = text.trim().split(/\s+/).length;
  return !!(prev && prev._ad && words >= 3 && /(itu|yang|nya|kenapa|gimana|bagaimana|terus|lalu|kalau|yg)\b/i.test(text));   // pertanyaan lanjutan dari analisis sebelumnya
};
async function sendChat(text) {
  text = text.trim(); if (!text || CHAT.busy) return;
  const adTalk = isAdTalk(text);
  if (adTalk && !S.lastSync) { alert("Tunggu data Meta selesai dimuat dulu."); return; }
  CHAT.msgs.push({ role: "user", content: text }); CHAT.busy = true; CHAT.casual = !adTalk; thinkT0 = Date.now(); renderChat();
  clearInterval(thinkTimer); thinkTimer = setInterval(() => { const el = $("#chatMsgs .thinking"); if (el && CHAT.busy) el.outerHTML = thinkingHTML(); }, 600);
  try {
    if (!adTalk) {   // ngobrol biasa: tanpa data, model cepat
      const hist = CHAT.msgs.slice(-8).map(m => ({ role: m.role, content: m.role === "assistant" ? JSON.stringify({ reply: m.content, actions: [] }) : m.content }));
      const j = await api("ai", { system: CASUAL_SYS(), messages: hist, mode: "fast" });
      if (j.error) throw new Error(j.error.message || j.error);
      let reply; try { reply = parseJSONText(j.text).reply; } catch { reply = String(j.text || "").trim(); }
      CHAT.msgs.push({ role: "assistant", content: String(reply || "Hai! Ada yang bisa aku bantu?"), actions: [] });
      CHAT.busy = false; clearInterval(thinkTimer); saveChat(); renderChat(); return;
    }
    const scope = `[Filter sekarang: ${S.acc ? ACCOUNTS.find(a => a.id === S.acc).name : "semua akun" + (S.pf !== "all" ? " " + S.pf : "")}${S.q ? `, pencarian "${S.q}"` : ""}${S.f.funnel !== "all" ? `, funnel ${S.f.funnel}` : ""} · ${periodLabel()} ${rangeText()}]`;
    const hist = CHAT.msgs.slice(-8).map((m, i, arr) => ({ role: m.role, content: m.role === "assistant" ? JSON.stringify({ reply: m.content, actions: (m.actions || []).map(({ status, err, ...a }) => a) }) : (i === arr.length - 1 ? `${scope}\n${m.content}` : m.content) }));
    if (RANGE.length > 1) { try { await siapkanHarian(CAMPAIGNS.filter(c => adsIn(c).length && (M.get(c.id).spend > 0 || isOn(c))).sort((x, y) => M.get(y.id).spend - M.get(x.id).spend).slice(0, 60)); } catch (e) { } }
    const r = await askAI(CHAT_SYS(), hist);
    CHAT.msgs.push({ role: "assistant", _ad: true, content: String(r.reply || "(tidak ada jawaban)"), actions: Array.isArray(r.actions) ? r.actions.filter(a => a && a.id && a.type) : [] });
  } catch (err) { CHAT.msgs.push({ role: "assistant", content: `**Gagal:** ${err.message}`, actions: [] }); }
  CHAT.busy = false; clearInterval(thinkTimer); saveChat(); renderChat();
}
async function setBudgetLive(e, value) {
  const j = await api("post", { acc: e.acc.id, id: e.id, daily_budget: String(Math.round(value * (e.acc.off || 1))) });
  if (j.error) throw new Error(j.error.message || "Gagal");
}
async function runAction(a) {
  const inf = actionInfo(a); if (inf.bad || !inf.e) return;
  a.status = "run"; renderChat();
  try {
    if (a.type === "pause" || a.type === "activate") { await setStatusLive(inf.e, a.type === "activate"); inf.e.on = a.type === "activate"; }
    if (a.type === "set_budget") { await setBudgetLive(inf.e, a.value); inf.e.budget = a.value; }
    a.status = "done";
    const log = store.get("ac_log", []); log.push({ t: new Date().toISOString(), type: a.type, id: a.id, name: inf.e.name, akun: inf.e.acc.name, value: a.value ?? null, reason: a.reason }); store.set("ac_log", log.slice(-500));
  } catch (err) { a.status = "err"; a.err = err.message; }
  saveChat(); renderChat(); render();
}
function toggleChat(open) { CHAT.open = open ?? !CHAT.open; $("#chat").classList.toggle("show", CHAT.open); if (CHAT.open) { renderChat(); $("#chatInput").focus(); } }
$("#chatFab").addEventListener("click", () => toggleChat());
function renderAiMode() { const m = store.get("ac_ai_mode", "deep"); $$("[data-aimode]").forEach(b => b.classList.toggle("on", b.dataset.aimode === m)); }
$$("[data-aimode]").forEach(b => b.addEventListener("click", () => { store.set("ac_ai_mode", b.dataset.aimode); renderAiMode(); }));
renderAiMode();
$("#chatClose").addEventListener("click", () => toggleChat(false));
$("#chatReset").addEventListener("click", () => { if (confirm("Hapus riwayat chat?")) { CHAT.msgs = []; saveChat(); renderChat(); } });
$("#chatForm").addEventListener("submit", e => { e.preventDefault(); const v = $("#chatInput").value; $("#chatInput").value = ""; sendChat(v); });
$("#chatInput").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#chatForm").requestSubmit(); } });
$("#chat").addEventListener("click", async e => {
  e.stopPropagation();
  const sg = e.target.closest("[data-sugg]"); if (sg) { sendChat(sg.dataset.sugg); return; }
  const b = e.target.closest("[data-act]"); if (!b) return;
  const m = CHAT.msgs[+b.dataset.mi];
  if (b.dataset.act === "skip") { m.actions[+b.dataset.ai].status = "skip"; saveChat(); renderChat(); return; }
  if (b.dataset.act === "run") { const a = m.actions[+b.dataset.ai]; if (confirm(`${actionInfo(a).label}\n${actionInfo(a).e.name}\n\nJalankan langsung di Meta?`)) runAction(a); return; }
  if (b.dataset.act === "runall") {
    const list = m.actions.filter(a => !a.status && !actionInfo(a).bad);
    if (!confirm(`Jalankan ${list.length} tindakan langsung di Meta?\n\n` + list.map(a => `• ${actionInfo(a).label} — ${actionInfo(a).e.name}`).join("\n"))) return;
    for (const a of list) await runAction(a);
  }
});

// ---------- INIT + REAL-TIME ----------
hydrateCache();
render();
loadAll(false);
setInterval(() => { if (S.to === ymdWIB(new Date()) && !document.hidden) loadAll(false); }, CFG.autoRefreshMinutes * 60000);
setInterval(() => { if (!S.busy) renderHeader(); }, 30000);

// ---------- [riwayat-chat] percakapan tersimpan di server, bisa dibuka lagi & dihapus ----------
try { (function () {
  const HARI = 24 * 3600 * 1000;
  let simpanT = null;
  CHAT.id = store.get("ac_chat_id", null);
  const simpanLokal = saveChat;
  saveChat = function () {
    simpanLokal(); store.set("ac_chat_t", Date.now());
    clearTimeout(simpanT);
    simpanT = setTimeout(() => {
      if (!CHAT.msgs || !CHAT.msgs.length) return;
      api("chat_simpan", { id: CHAT.id, msgs: CHAT.msgs }).then(r => { if (r && r.id) { CHAT.id = r.id; store.set("ac_chat_id", r.id); } }).catch(() => {});
    }, 700);
  };
  function baru() { CHAT.msgs = []; CHAT.id = null; store.set("ac_chat_id", null); simpanLokal(); renderChat(); }
  // tidak aktif > 24 jam → percakapan baru (yang lama tetap di riwayat)
  if (CHAT.msgs && CHAT.msgs.length && Date.now() - store.get("ac_chat_t", Date.now()) > HARI) baru();

  const reset = document.getElementById("chatReset"); if (!reset) return;
  const tBaru = reset.cloneNode(true); tBaru.title = "Percakapan baru"; tBaru.textContent = "＋"; reset.replaceWith(tBaru);
  tBaru.addEventListener("click", baru);
  const tRiw = tBaru.cloneNode(true); tRiw.id = "chatRiwayat"; tRiw.title = "Riwayat percakapan"; tRiw.textContent = "🕘"; tBaru.before(tRiw);

  const st = document.createElement("style");
  st.textContent = `.rw-pop{position:fixed;z-index:9999;width:340px;max-height:62vh;display:flex;flex-direction:column;background:var(--card,#fff);color:inherit;border:1px solid rgba(127,127,127,.18);border-radius:16px;box-shadow:0 24px 60px rgba(15,23,42,.22);animation:rwIn .18s cubic-bezier(.2,.9,.3,1.1);overflow:hidden}
  @keyframes rwIn{from{opacity:0;transform:translateY(-6px) scale(.98)}to{opacity:1;transform:none}}
  .rw-h{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;font-weight:700;border-bottom:1px solid rgba(127,127,127,.14)}
  .rw-h button{border:0;border-radius:9px;padding:6px 10px;font:inherit;font-size:12px;font-weight:600;cursor:pointer;background:linear-gradient(135deg,#7c3aed,#db2777);color:#fff}
  .rw-isi{overflow:auto;padding:6px 6px 10px}.rw-g{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;opacity:.55;padding:10px 10px 4px}
  .rw-i{display:flex;align-items:center;gap:6px;padding:8px 10px;border-radius:10px;cursor:pointer}.rw-i:hover{background:rgba(124,58,237,.08)}.rw-i.on{background:rgba(124,58,237,.14)}
  .rw-i .j{flex:1;min-width:0;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rw-i small{opacity:.5;font-size:11px}
  .rw-x{border:0;background:transparent;cursor:pointer;opacity:.45;font-size:13px;padding:3px 6px;border-radius:7px}.rw-x:hover{opacity:1;background:rgba(220,38,38,.1)}
  .rw-x.yakin{opacity:1;background:#dc2626;color:#fff;font-size:11px;font-weight:700}.rw-kosong{padding:22px;text-align:center;opacity:.55;font-size:13px}`;
  document.head.appendChild(st);

  let pop = null;
  function tutup() { if (pop) { pop.remove(); pop = null; document.removeEventListener("mousedown", luar, true); } }
  function luar(e) { if (pop && !pop.contains(e.target) && e.target !== tRiw) tutup(); }
  function kelompok(t) {
    const d = new Date(String(t).replace(" ", "T")), h = new Date(); h.setHours(0, 0, 0, 0);
    const sel = (h - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / HARI;
    return sel <= 0 ? "Hari ini" : sel <= 1 ? "Kemarin" : sel <= 7 ? "7 hari terakhir" : "Lebih lama";
  }
  async function buka() {
    if (pop) return tutup();
    const r = tRiw.getBoundingClientRect();
    pop = document.createElement("div"); pop.className = "rw-pop";
    pop.style.top = (r.bottom + 8) + "px"; pop.style.left = Math.max(8, Math.min(window.innerWidth - 348, r.right - 340)) + "px";
    pop.innerHTML = `<div class="rw-h">Riwayat percakapan<button type="button" data-rwbaru>＋ Baru</button></div><div class="rw-isi"><div class="rw-kosong">memuat…</div></div>`;
    document.body.appendChild(pop); setTimeout(() => document.addEventListener("mousedown", luar, true), 0);
    pop.querySelector("[data-rwbaru]").onclick = () => { baru(); tutup(); };
    let d = []; try { d = (await api("chat_daftar", {})).daftar || []; } catch {}
    const isi = pop && pop.querySelector(".rw-isi"); if (!isi) return;
    if (!d.length) { isi.innerHTML = `<div class="rw-kosong">Belum ada percakapan tersimpan.</div>`; return; }
    let g = "", h = "";
    d.forEach(c => {
      const k = kelompok(c.diubah_at); if (k !== g) { g = k; h += `<div class="rw-g">${k}</div>`; }
      const jam = String(c.diubah_at).slice(11, 16), tgl = String(c.diubah_at).slice(8, 10) + "/" + String(c.diubah_at).slice(5, 7);
      h += `<div class="rw-i ${+c.id === +CHAT.id ? "on" : ""}" data-rwid="${c.id}"><span class="j">${esc(c.judul)}</span><small>${k === "Hari ini" || k === "Kemarin" ? jam : tgl}</small><button class="rw-x" type="button" data-rwhapus="${c.id}" title="Hapus percakapan">🗑️</button></div>`;
    });
    isi.innerHTML = h;
    isi.onclick = async e => {
      const x = e.target.closest("[data-rwhapus]");
      if (x) {
        e.stopPropagation();
        if (!x.classList.contains("yakin")) { x.classList.add("yakin"); x.textContent = "Hapus?"; return; }
        const id = +x.dataset.rwhapus; const row = x.closest(".rw-i"); row.style.transition = "opacity .2s"; row.style.opacity = 0;
        try { await api("chat_hapus", { id }); } catch {}
        setTimeout(() => row.remove(), 200); if (+CHAT.id === id) baru();
        return;
      }
      const it = e.target.closest("[data-rwid]"); if (!it) return;
      try { const r = await api("chat_buka", { id: +it.dataset.rwid }); CHAT.msgs = r.msgs || []; CHAT.id = r.id; store.set("ac_chat_id", r.id); simpanLokal(); store.set("ac_chat_t", Date.now()); renderChat(); } catch {}
      tutup();
    };
  }
  tRiw.addEventListener("click", buka);
})(); } catch (e) { console.error('[riwayat-chat]', e); }

// ---------- [ketik-jalankan] ketik "jalankan" = tekan tombol Jalankan usulan terakhir, dengan konfirmasi ----------
try { (function () {
  const POLA = /^\s*(ya[, ]*)?(ok(e|ay)?[, ]*)?(jalankan|jalanin|gas|gass+|gaskeun|eksekusi|lakukan|matiin aja|nyalain aja|run)\b[\s!.]*$/i;
  const r0 = document.getElementById("chatRiwayat") || document.getElementById("chatReset"); if (!r0) return;
  let panel = r0; while (panel && !panel.querySelector("textarea")) panel = panel.parentElement; if (!panel) return;
  const ta = panel.querySelector("textarea");
  const tombolKirim = Array.from(panel.querySelectorAll("button")).find(b => /kirim/i.test(b.textContent));
  function tertunda() {
    const semua = Array.from(panel.querySelectorAll('button[data-act="run"], button[data-act="runall"]')).filter(b => !b.disabled && b.offsetParent !== null);
    if (!semua.length) return [];
    const msgTerakhir = semua[semua.length - 1].closest(".msg") || panel;
    const grup = semua.filter(b => (b.closest(".msg") || panel) === msgTerakhir);
    const semuaSekaligus = grup.find(b => b.dataset.act === "runall");
    if (semuaSekaligus) { semuaSekaligus._daftar = grup.filter(b => b.dataset.act === "run"); return [semuaSekaligus]; }   // tekan sekali saja, tidak dobel
    return grup.filter(b => b.dataset.act === "run");
  }
  const st = document.createElement("style");
  st.textContent = `.kj-bg{position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,.35);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;animation:kjIn .18s ease}
  .kj-k{width:min(440px,92vw);background:var(--card,#fff);color:inherit;border-radius:18px;padding:20px;box-shadow:0 30px 70px rgba(15,23,42,.3);animation:kjUp .22s cubic-bezier(.2,.9,.3,1.15)}
  .kj-k h3{margin:0 0 6px;font-size:16px}.kj-k p{margin:0 0 10px;font-size:13px;opacity:.75}
  .kj-l{max-height:40vh;overflow:auto;margin:0 0 14px;padding:0;list-style:none}.kj-l li{font-size:13px;padding:8px 10px;border-radius:10px;background:rgba(124,58,237,.08);margin-bottom:6px}
  .kj-t{display:flex;gap:8px;justify-content:flex-end}.kj-t button{border:0;border-radius:10px;padding:9px 16px;font:inherit;font-weight:600;cursor:pointer}
  .kj-b{background:rgba(127,127,127,.15);color:inherit}.kj-y{background:#dc2626;color:#fff}
  @keyframes kjIn{from{opacity:0}}@keyframes kjUp{from{opacity:0;transform:translateY(10px) scale(.96)}}`;
  document.head.appendChild(st);
  function konfirmasi(daftar) {
    return new Promise(res => {
      const bg = document.createElement("div"); bg.className = "kj-bg";
      bg.innerHTML = `<div class="kj-k"><h3>Jalankan tindakan ini ke Meta?</h3><p>Perintah langsung dikirim ke Ads Manager.</p><ul class="kj-l">${daftar.map(t => `<li>${esc(t)}</li>`).join("")}</ul><div class="kj-t"><button class="kj-b" type="button">Batal</button><button class="kj-y" type="button">Ya, jalankan</button></div></div>`;
      document.body.appendChild(bg);
      const selesai = v => { document.removeEventListener("keydown", kunci, true); bg.remove(); res(v); };
      const kunci = e => { if (e.key === "Escape") { e.preventDefault(); selesai(false); } else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); selesai(true); } };
      bg.querySelector(".kj-b").onclick = () => selesai(false); bg.querySelector(".kj-y").onclick = () => selesai(true);
      bg.onclick = e => { if (e.target === bg) selesai(false); };
      document.addEventListener("keydown", kunci, true); setTimeout(() => bg.querySelector(".kj-y").focus(), 50);
    });
  }
  async function cegat(e) {
    if (!POLA.test(ta.value || "")) return;
    const tb = tertunda(); if (!tb.length) return;      // tidak ada usulan tertunda → biarkan ke AI
    e.preventDefault(); e.stopImmediatePropagation();
    const tampil = tb[0]._daftar && tb[0]._daftar.length ? tb[0]._daftar : tb;
    const daftar = tampil.map(b => { const kartu = b.closest("[class*='act'], li, .card, div") || b.parentElement; return (kartu.textContent || "").replace(/\s+/g, " ").replace(/(Jalankan|Lewati|Skip)/gi, "").trim().slice(0, 160) || b.textContent.trim(); });
    if (!(await konfirmasi(daftar))) return;
    ta.value = ""; ta.dispatchEvent(new Event("input", { bubbles: true }));
    const confirmAsli = window.confirm; window.confirm = () => true;   // sudah dikonfirmasi lewat dialog baru → tidak ditanya dua kali
    try { for (const b of tb) { b.click(); await new Promise(r => setTimeout(r, 400)); } } finally { window.confirm = confirmAsli; }
  }
  ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) cegat(e); }, true);
  if (tombolKirim) tombolKirim.addEventListener("click", cegat, true);
})(); } catch (e) { console.error("[ketik-jalankan]", e); }
