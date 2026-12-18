'use strict';
const app = document.getElementById('app');
const S = { user: null, timer: null, booted: false };
const KIND = { fact: 'fakta bersumber', estimate: 'estimasi', assumption: 'asumsi', unknown: 'belum diketahui', user_provided: 'dari pengguna' };
const STATUS = { draft: ['Draf', ''], planning: ['Menyiapkan', 'info'], running: ['Berjalan', 'info'], waiting_for_input: ['Menunggu input', 'warn'], waiting_for_approval: ['Menunggu persetujuan', 'warn'], validating: ['Memeriksa', 'info'], completed: ['Selesai', 'ok'], failed: ['Gagal', 'bad'], cancelled: ['Dibatalkan', ''] };
const RISK = { lower_risk: 'ok', caution: 'warn', high_risk: 'bad', insufficient_information: '' };
const SEV = { high: 'tinggi', medium: 'sedang', low: 'rendah' };
const MATCH = { identical: 'Identik', equivalent: 'Setara', possible: 'Mungkin cocok', rejected: 'Tidak cocok' };
const ATTR = { brand: 'merek', model: 'model', storage: 'varian/kapasitas', ram: 'RAM', condition: 'kondisi', type: 'jenis barang' };
const THEME_LABEL = { system: 'Otomatis', dark: 'Gelap', light: 'Terang' };
const DISCLAIMER = 'VENTRA melaporkan apa yang ditunjukkan bukti publik pada saat pengecekan. VENTRA tidak dapat menjamin bahwa penjual atau transaksi tertentu aman. Gunakan metode pembayaran yang terlindungi.';
const LS = { getItem: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, setItem: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };

/* ---------- helpers ---------- */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'href') el.setAttribute('href', v.startsWith('#') || (v.startsWith('/') && !v.startsWith('//')) ? v : safeUrl(v) || '#');
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) { if (kid == null || kid === false) continue; el.append(kid.nodeType ? kid : document.createTextNode(String(kid))); }
  return el;
}
function safeUrl(u) { try { const x = new URL(u); return (x.protocol === 'http:' || x.protocol === 'https:') ? x.href : null; } catch (e) { return null; } }
const rp = (v) => v == null ? '-' : 'Rp ' + Number(v).toLocaleString('id-ID');
const when = (iso) => iso ? new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-';
const chip = (text, cls) => h('span', { class: 'chip ' + (cls || '') }, text);
function toast(msg, ms = 3200) { document.querySelectorAll('.toast').forEach((t) => t.remove()); const t = h('div', { class: 'toast glass', role: 'status' }, msg); document.body.append(t); setTimeout(() => t.remove(), ms); }

const NS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, ...kids) { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; }
const ICONS = {
  home: ['M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z'],
  shield: ['M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z', 'M8.5 12l2.5 2.5 4.5-5'],
  brief: ['M4 8h16v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z', 'M9 8V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2', 'M4 13h16'],
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7v5l3 2'],
  tag: ['M3 12V4h8l10 10-8 8z', 'M7.5 8.5h.01'],
  sliders: ['M4 7h10M18 7h2M4 17h2M10 17h10', 'M16 7a2 2 0 1 0 0 .01', 'M8 17a2 2 0 1 0 0 .01'],
  logout: ['M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4', 'M16 8l4 4-4 4', 'M20 12H9'],
  moon: ['M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z'],
  mail: ['M4 6h16v12H4z', 'M4 7l8 6 8-6'],
  lock: ['M6 11h12v9H6z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3'],
  eye: ['M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z', 'M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z'],
  eyeoff: ['M3 3l18 18', 'M10.6 5.6A10.6 10.6 0 0 1 12 5.5c6.5 0 10 6.5 10 6.5a17.6 17.6 0 0 1-3.2 4', 'M6.6 6.6C3.7 8.4 2 12 2 12s3.5 6.5 10 6.5c1.9 0 3.5-.5 4.9-1.3', 'M9.9 9.9a3 3 0 0 0 4.2 4.2'],
  key: ['M14.5 9.5a4.5 4.5 0 1 1-1.3-3.2 4.5 4.5 0 0 1 1.3 3.2z', 'M13 12.8 20 19.8M17 17l2-2M15 15l1.5-1.5'],
  server: ['M4 4h16v6H4z', 'M4 14h16v6H4z', 'M7.5 7h.01M7.5 17h.01'],
  ban: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M5.6 5.6l12.8 12.8'],
  list: ['M8 6h12M8 12h12M8 18h12', 'M4 6h.01M4 12h.01M4 18h.01'],
  refresh: ['M20 11a8 8 0 0 0-14.9-4M4 4v4h4', 'M4 13a8 8 0 0 0 14.9 4M20 20v-4h-4'],
  download: ['M12 4v12M7 11l5 5 5-5', 'M5 20h14'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  x: ['M7 7l10 10M17 7 7 17'],
  user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4.5 20a7.5 7.5 0 0 1 15 0'],
  alert: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7.5v5.5', 'M12 16.5h.01'],
  warn: ['M12 4 2.5 20h19z', 'M12 10v4.5', 'M12 17.5h.01'],
  badge: ['M12 2.8l2.3 1.7 2.8-.2.9 2.7 2.3 1.6-.9 2.7.9 2.7-2.3 1.6-.9 2.7-2.8-.2L12 21.2l-2.3-1.7-2.8.2-.9-2.7-2.3-1.6.9-2.7-.9-2.7 2.3-1.6.9-2.7 2.8.2z', 'M8.6 12.2l2.3 2.3 4.6-4.8'],
  grid: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
  external: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'],
  chevron: ['M15 6l-6 6 6 6'],
  arrow: ['M5 12h14M13 6l6 6-6 6'],
  back: ['M19 12H5M11 6l-6 6 6 6'],
  upload: ['M12 16V4M7 9l5-5 5 5', 'M5 20h14'],
  print: ['M7 9V3h10v6', 'M7 17H4v-7h16v7h-3', 'M7 14h10v7H7z'],
  spark: ['M12 3v4M12 17v4M3 12h4M17 12h4', 'M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6'],
};
function icon(name, size = 22) {
  const s = svg('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
  for (const d of ICONS[name] || []) s.append(svg('path', { d }));
  return s;
}
// VENTRA symbol: geometric base (left) + diagonal direction stroke (right), traced from the brand logo PDF.
let markSeq = 0;
function mark(cls) {
  const id = 'vmk' + (++markSeq);
  return svg('svg', { class: 'mark ' + (cls || ''), viewBox: '0 0 354 174', 'aria-hidden': 'true' },
    svg('defs', {}, svg('linearGradient', { id, x1: '0', y1: '0', x2: '1', y2: '1' },
      svg('stop', { offset: '0', 'stop-color': '#a59bff' }), svg('stop', { offset: '.55', 'stop-color': '#7668F5' }), svg('stop', { offset: '1', 'stop-color': '#68CDB5' }))),
    svg('polygon', { points: '0,0 204,0 135,84 69,84', fill: `url(#${id})` }),
    svg('polygon', { points: '244,0 353,0 212,174 66,174 115,114 189,114 260,24 224,24', fill: `url(#${id})` }));
}
const brand = (href, withWord = true) => h('a', { class: 'brand', href, 'aria-label': 'Ventra — beranda' }, mark(), withWord && h('span', { class: 'word' }, 'Ventra'));
function logo(viewBox, paths, size = 20) {
  const s = svg('svg', { viewBox, width: size, height: size, 'aria-hidden': 'true' });
  for (const [d, fill] of paths) s.append(svg('path', { d, fill }));
  return s;
}
const googleLogo = () => logo('0 0 48 48', [
  ['M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z', '#EA4335'],
  ['M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z', '#4285F4'],
  ['M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z', '#FBBC05'],
  ['M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z', '#34A853']]);
const appleLogo = () => logo('0 0 24 24', [['M16.37 1.43c0 1.14-.49 2.27-1.18 3.08-.74.9-1.99 1.57-2.99 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.57-2.27 1.21-2.98.8-.94 2.14-1.64 3.25-1.68.03.13.05.28.05.43zm4.56 15.71c-.03.07-.46 1.58-1.52 3.12-.94 1.34-1.94 2.71-3.43 2.71-1.52 0-1.9-.88-3.63-.88-1.7 0-2.3.91-3.67.91-1.38 0-2.33-1.26-3.43-2.8C3.96 18.38 2.93 15.57 2.93 12.92c0-4.28 2.8-6.55 5.55-6.55 1.45 0 2.68.95 3.6.95.87 0 2.22-1.01 3.9-1.01.61 0 2.89.06 4.37 2.19-.13.09-2.38 1.37-2.38 4.19 0 3.26 2.85 4.42 2.96 4.45z', 'currentColor']]);

async function api(path, opts = {}) {
  const o = { method: opts.method || 'GET', credentials: 'same-origin', headers: { 'X-VENTRA': '1' } };
  if (opts.json !== undefined) { o.body = JSON.stringify(opts.json); o.headers['Content-Type'] = 'application/json'; }
  if (opts.raw) { o.body = opts.raw; o.headers['Content-Type'] = opts.type; }
  let r;
  try { r = await fetch('/api/v1' + path, o); } catch (e) { throw { code: 'NETWORK', message: 'Tidak dapat terhubung ke server.', status: 0 }; }
  let data = {}; try { data = await r.json(); } catch (e) {}
  if (!r.ok) { const er = data.error || {}; throw { code: er.code || 'ERROR', message: er.message || 'Terjadi kesalahan.', details: er.details || {}, status: r.status }; }
  return data;
}
function errBox(e) {
  const box = h('div', { class: 'err', role: 'alert' }, e.message || 'Terjadi kesalahan.');
  if (e.code === 'PROVIDER_NOT_CONFIGURED') box.append(h('div', { class: 'sub' }, 'Server belum dikonfigurasi: ' + (((e.details || {}).missing || []).join('; '))));
  if (e.code === 'QUOTA_EXCEEDED') box.append(' ', h('a', { href: '#/pricing' }, 'Lihat paket'));
  if (e.code === 'GUEST_LIMIT' && S.user && S.user.is_guest) box.append(' ', guestSignup());
  return box;
}

// A guest who wants more: sign the guest out and open the free sign-up form.
const guestSignup = (text) => h('button', { type: 'button', class: 'linkbtn', onclick: async () => { try { await api('/auth/logout', { method: 'POST' }); } catch (e) {} S.user = null; location.hash = '#/register'; } }, text || 'Daftar gratis');

/* ---------- theme ---------- */
const THEMES = ['system', 'dark', 'light'];
const themeNow = () => LS.getItem('ventra_theme') || 'system';
function setTheme(t) {
  LS.setItem('ventra_theme', t); document.documentElement.setAttribute('data-theme', t);
  document.querySelectorAll('.theme-label').forEach((el) => { el.textContent = 'Tema: ' + THEME_LABEL[t]; });
  document.querySelectorAll('[data-theme-btn]').forEach((el) => el.setAttribute('aria-label', 'Ganti tema (sekarang: ' + THEME_LABEL[t] + ')'));
}
function cycleTheme() { const nx = THEMES[(THEMES.indexOf(themeNow()) + 1) % 3]; setTheme(nx); toast('Tema: ' + THEME_LABEL[nx]); }
const themeLabel = () => h('span', { class: 'theme-label' }, 'Tema: ' + THEME_LABEL[themeNow()]);

/* ---------- persistent shells ----------
   The navigation (top bar / sidebar / tab bar) is built once and kept; navigating only swaps the page inside it.
   Rebuilding it on every route made the sidebar flicker and jump. */
const SH = { kind: null, el: null, slot: null, nav: [] };
function navLink(cls, href, key, ...kids) { const a = h('a', { class: cls, href, 'data-key': key }, ...kids); SH.nav.push(a); return a; }
function buildGuestShell() {
  const tl = (href, text, key, extra) => navLink('tl tap' + (extra ? ' ' + extra : ''), href, key, text);
  const slot = h('main', { class: 'wrap', id: 'main' });
  const el = h('div', { class: 'guestshell' },
    h('nav', { class: 'topnav glass', 'aria-label': 'Navigasi utama' }, brand('#/'),
      h('div', { class: 'tlinks' }, tl('#/', 'Beranda', 'home', 'hide-xs'), tl('#/pricing', 'Harga', 'pricing'),
        h('button', { class: 'tl theme tap', onclick: cycleTheme, 'data-theme-btn': '1', 'aria-label': 'Ganti tema (sekarang: ' + THEME_LABEL[themeNow()] + ')' }, icon('moon', 18), h('span', { class: 'tt' }, themeLabel())),
        h('a', { class: 'btn sm press', href: '#/login' }, 'Masuk'))),
    slot, siteFooter());
  return { el, slot };
}
function buildUserShell() {
  const collapsed = LS.getItem('ventra_side') === '1';
  const side = h('aside', { class: 'side glass' + (collapsed ? ' collapsed' : ''), 'aria-label': 'Menu' });
  const item = (href, ic, text, short, key, extra) => navLink('nav-item tap' + (extra ? ' ' + extra : ''), href, key, icon(ic), h('span', { class: 'label' }, text), h('span', { class: 'label-s', 'aria-hidden': 'true' }, short));
  const toggle = h('button', { class: 'iconbtn side-toggle', 'aria-label': collapsed ? 'Perluas menu' : 'Ciutkan menu', 'aria-expanded': String(!collapsed), onclick: () => {
    const c = side.classList.toggle('collapsed'); LS.setItem('ventra_side', c ? '1' : '0');
    toggle.setAttribute('aria-expanded', String(!c)); toggle.setAttribute('aria-label', c ? 'Perluas menu' : 'Ciutkan menu');
  } }, icon('chevron', 18));
  side.append(h('div', { class: 'side-head' }, brand('#/dashboard'), toggle),
    h('nav', { class: 'side-nav' }, item('#/dashboard', 'home', 'Beranda', 'Beranda', 'dash'), item('#/new/smart', 'shield', 'Beli dengan cerdas', 'Belanja', 'smart'), item('#/new/business', 'brief', 'Mulai bisnis', 'Bisnis', 'biz'), item('#/history', 'clock', 'Riwayat', 'Riwayat', 'history'), item('#/pricing', 'tag', 'Harga', 'Harga', 'pricing', 'hide-m'), item('#/settings', 'sliders', 'Pengaturan', 'Akun', 'settings'), S.user && S.user.is_admin ? item('#/admin', 'grid', 'Panel admin', 'Admin', 'admin', 'hide-m') : null),
    h('div', { class: 'side-foot' },
      h('button', { class: 'nav-item tap', onclick: cycleTheme, title: 'Ganti tema', 'data-theme-btn': '1' }, icon('moon'), h('span', { class: 'label' }, themeLabel())),
      h('button', { class: 'nav-item tap', onclick: logout, title: 'Keluar' }, icon('logout'), h('span', { class: 'label' }, 'Keluar'))));
  // compact top bar for tablets and phones (the sidebar becomes a bottom tab bar there)
  const mtop = h('div', { class: 'mtop glass' }, brand('#/dashboard'),
    h('div', { class: 'row' }, S.user && S.user.is_admin ? h('a', { class: 'iconbtn', href: '#/admin', 'aria-label': 'Admin' }, icon('grid', 18)) : null, h('a', { class: 'iconbtn', href: '#/pricing', 'aria-label': 'Harga' }, icon('tag', 18)), h('button', { class: 'iconbtn', onclick: cycleTheme, 'data-theme-btn': '1', 'aria-label': 'Ganti tema (sekarang: ' + THEME_LABEL[themeNow()] + ')' }, icon('moon', 18)), h('button', { class: 'iconbtn', onclick: logout, 'aria-label': 'Keluar' }, icon('logout', 18))));
  const slot = h('div', { id: 'main' });
  return { el: h('div', { class: 'shell' }, side, h('main', { class: 'main' }, mtop, slot, siteFooter(true))), slot };
}
function siteFooter(compact) {
  const l = (href, t) => h('a', { href }, t);
  return h('footer', { class: 'sitefoot' + (compact ? ' compact' : '') },
    compact ? null : h('div', { class: 'sf-brand' }, brand('#/'), h('p', { class: 'sub' }, 'Riset bisnis dan cek penjual online dengan sumber yang bisa ditelusuri.')),
    h('nav', { class: 'sf-links', 'aria-label': 'Tautan situs' }, l('#/contoh', 'Contoh laporan'), l('#/pricing', 'Harga'), l('#/privasi', 'Kebijakan privasi'), l('#/syarat', 'Syarat penggunaan')),
    h('p', { class: 'sf-copy' }, '© ' + new Date().getFullYear() + ' Ventra · From Complexity to Clarity.'));
}
async function pageSample(which) {
  // #/contoh = Beli dengan cerdas (main feature), #/contoh/bisnis = Business Starter. Both are illustrative data.
  const biz = which === 'bisnis';
  const tabs = h('div', { class: 'row' }, h('a', { class: 'btn sm press' + (biz ? ' ghost' : ''), href: '#/contoh' }, 'Beli dengan cerdas'), h('a', { class: 'btn sm press' + (biz ? '' : ' ghost'), href: '#/contoh/bisnis' }, 'Business Starter'));
  const note = h('div', { class: 'note-ill' }, icon('alert', 18), h('span', {}, 'Ini contoh untuk menunjukkan format hasil Ventra. Nama toko, angka, tautan, dan sumber bersifat ilustrasi, bukan hasil riset nyata.'));
  if (biz) {
    const r = await fetch('/sample-report.json', { credentials: 'same-origin' }).then((x) => x.json());
    return layout('sample', h('div', { class: 'stack sm' }, tabs, h('div', { class: 'row' }, chip('Contoh laporan', 'info'), h('span', { class: 'sub' }, 'Business Starter · data ilustrasi')), h('h1', {}, r.title), note), renderReport(r, { sample: true }));
  }
  const d = await fetch('/sample-smart.json', { credentials: 'same-origin' }).then((x) => x.json());
  const acts = h('section', { class: 'glass card stack sm actions-card' }, h('div', { class: 'row sb' }, h('h2', {}, 'Usulan tindakan dari agen'), chip('Butuh persetujuan Anda', 'info')),
    h('p', { class: 'sub' }, 'Di laporan sungguhan, setiap usulan baru dijalankan setelah Anda menekan Setujui. Di contoh ini tombolnya tidak aktif.'),
    [['Kirim ringkasan laporan ke email Anda', 'Ventra mengirim ringkasan singkat dan tautan laporan lengkap ke email akun Anda.'],
     ['Tanyakan dulu ke penjual sebelum membayar', 'Agen menyiapkan draf pertanyaan (harga final, keaslian, cara bayar). Ventra tidak mengirimnya; Anda yang mengirim sendiri.'],
     ['Lihat penawaran lebih murah di Gerai Resmi Contoh', 'Ventra hanya membuka halamannya; Ventra tidak pernah membeli atas nama Anda.']].map(([t, dd]) =>
      h('div', { class: 'action-item' }, h('div', { class: 'row sb' }, h('h3', {}, t), chip('Menunggu keputusan Anda', 'warn')), h('p', {}, dd),
        h('div', { class: 'row' }, h('button', { class: 'btn sm', disabled: true }, icon('check', 16), 'Setujui'), h('button', { class: 'btn ghost sm', disabled: true }, 'Tolak')))));
  const trail = agentTrail(d.events, false); if (trail) trail.open = true;
  return layout('sample', h('div', { class: 'stack sm' }, tabs, h('div', { class: 'row' }, chip('Contoh laporan', 'info'), h('span', { class: 'sub' }, 'Beli dengan cerdas · data ilustrasi')),
    h('h1', {}, d.report.simple.product.name), note), trail, renderReport(d.report, { sample: true }), acts);
}
function legalPage(title, updated, blocks) {
  return layout('legal', h('article', { class: 'glass card legal stack sm' }, h('span', { class: 'eyebrow' }, 'Ventra'), h('h1', {}, title), h('p', { class: 'sub' }, 'Terakhir diperbarui: ' + updated),
    blocks.map(([hd, ...ps]) => [h('h2', {}, hd), ps.map((t) => Array.isArray(t) ? h('ul', {}, t.map((x) => h('li', {}, x))) : h('p', {}, t))])));
}
function pagePrivacy() {
  return legalPage('Kebijakan Privasi', '18 Desember 2026', [
    ['Ringkasan', 'Ventra hanya mengumpulkan data yang diperlukan untuk menjalankan layanan, tidak menjual data Anda, dan memberi Anda kendali untuk menghapusnya kapan saja. Kebijakan ini disusun mengacu pada UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi.'],
    ['Data yang kami kumpulkan', ['Akun: nama, alamat email, dan kata sandi (disimpan dalam bentuk hash scrypt, tidak pernah dalam teks asli).', 'Misi: deskripsi tujuan, modal, lokasi, tautan, dan screenshot yang Anda kirim.', 'Teknis: alamat IP, waktu masuk, dan catatan aktivitas untuk keamanan (mis. mencegah penyalahgunaan akun tamu).']],
    ['Untuk apa data dipakai', ['Menjalankan riset dan menyusun laporan Anda.', 'Mengirim email verifikasi dan atur ulang kata sandi.', 'Menjaga keamanan: membatasi percobaan masuk, mendeteksi penyalahgunaan, dan memblokir jaringan yang menyerang.']],
    ['Pihak ketiga', 'Untuk menyusun laporan, isi misi (tanpa email dan kata sandi Anda) dikirim ke penyedia AI (Google Gemini) dan mesin pencari (Tavily). Email dikirim melalui layanan SMTP (Gmail). Jika Anda masuk dengan Google, kami hanya menerima nama dan email terverifikasi Anda.'],
    ['Penyimpanan & keamanan', 'Data disimpan di server Ventra. Sesi login memakai cookie HttpOnly; token verifikasi dan atur ulang disimpan dalam bentuk hash dan kedaluwarsa otomatis. Screenshot dihapus otomatis setelah masa retensi.'],
    ['Hak Anda', ['Mengakses dan memperbarui nama Anda di Pengaturan.', 'Menghapus semua misi dan laporan (Pengaturan → Data Anda).', 'Menghapus akun beserta seluruh datanya (Pengaturan → Hapus akun).']],
    ['Kontak', 'Pertanyaan tentang privasi dapat dikirim dengan membalas email notifikasi dari Ventra.'],
  ]);
}
function pageTerms() {
  return legalPage('Syarat Penggunaan', '18 Desember 2026', [
    ['Layanan', 'Ventra membantu Anda meriset peluang usaha dan memeriksa penawaran belanja online berdasarkan sumber publik. Hasilnya adalah estimasi dan informasi pendukung keputusan, bukan nasihat keuangan, hukum, atau investasi.'],
    ['Akun', ['Anda bertanggung jawab menjaga kerahasiaan kata sandi.', 'Satu orang boleh memakai satu akun tamu per jaringan; akun tamu dibatasi 1 misi dan tidak bisa ekspor PDF.', 'Dilarang memakai Ventra untuk spam, penipuan, atau mengakali batas pemakaian.']],
    ['Batas pemakaian & paket', 'Kuota misi per bulan mengikuti paket Anda (Free 5, Pro 50, Tim 200). Kuota dihitung oleh server dan direset setiap bulan. Pembayaran online belum diaktifkan.'],
    ['Batasan tanggung jawab', 'Ventra melaporkan apa yang ditunjukkan bukti publik pada saat pengecekan dan tidak menjamin keamanan penjual atau transaksi tertentu, maupun keuntungan usaha. Selalu verifikasi sendiri dan gunakan metode pembayaran yang terlindungi.'],
    ['Perubahan', 'Syarat ini dapat diperbarui. Perubahan penting akan diberitahukan melalui aplikasi atau email.'],
  ]);
}
function pageNotFound() {
  return layout('', h('div', { class: 'glass card stack sm nf' }, h('div', { class: 'nf-code', 'aria-hidden': 'true' }, '404'), h('h1', {}, 'Halaman tidak ditemukan'),
    h('p', { class: 'sub' }, 'Alamat ini tidak ada atau sudah dipindahkan. Periksa lagi tautannya, atau kembali ke beranda.'),
    h('div', { class: 'row' }, h('a', { class: 'btn press', href: S.user ? '#/dashboard' : '#/' }, 'Ke beranda'), h('a', { class: 'btn ghost press', href: '#/contoh' }, 'Lihat contoh laporan'))));
}
function buildAdminShell() {
  const collapsed = LS.getItem('ventra_side') === '1';
  const side = h('aside', { class: 'side glass admin-side' + (collapsed ? ' collapsed' : ''), 'aria-label': 'Menu admin' });
  const item = (href, ic, text, short, key, extra) => navLink('nav-item tap' + (extra ? ' ' + extra : ''), href, key, icon(ic), h('span', { class: 'label' }, text), h('span', { class: 'label-s', 'aria-hidden': 'true' }, short));
  const toggle = h('button', { class: 'iconbtn side-toggle', 'aria-label': collapsed ? 'Perluas menu' : 'Ciutkan menu', 'aria-expanded': String(!collapsed), onclick: () => {
    const c = side.classList.toggle('collapsed'); LS.setItem('ventra_side', c ? '1' : '0');
    toggle.setAttribute('aria-expanded', String(!c)); toggle.setAttribute('aria-label', c ? 'Perluas menu' : 'Ciutkan menu');
  } }, icon('chevron', 18));
  side.append(h('div', { class: 'side-head' }, h('div', { class: 'admin-brand' }, brand('#/admin'), h('span', { class: 'admin-badge' }, 'Admin')), toggle),
    h('nav', { class: 'side-nav' }, ADMIN_NAV.map(([k, ic, text, short, onPhone]) => item('#/admin' + (k ? '/' + k : ''), ic, text, short, 'a:' + k, onPhone ? '' : 'hide-m'))),
    h('div', { class: 'side-foot' },
      h('a', { class: 'nav-item tap', href: '#/dashboard', title: 'Kembali ke aplikasi' }, icon('back'), h('span', { class: 'label' }, 'Kembali ke aplikasi')),
      h('button', { class: 'nav-item tap', onclick: cycleTheme, title: 'Ganti tema', 'data-theme-btn': '1' }, icon('moon'), h('span', { class: 'label' }, themeLabel())),
      h('button', { class: 'nav-item tap', onclick: logout, title: 'Keluar' }, icon('logout'), h('span', { class: 'label' }, 'Keluar'))));
  const mtop = h('div', { class: 'mtop glass' }, h('div', { class: 'admin-brand' }, brand('#/admin'), h('span', { class: 'admin-badge' }, 'Admin')),
    h('div', { class: 'row' }, h('a', { class: 'iconbtn', href: '#/dashboard', 'aria-label': 'Kembali ke aplikasi' }, icon('back', 18)), h('button', { class: 'iconbtn', onclick: cycleTheme, 'data-theme-btn': '1', 'aria-label': 'Ganti tema (sekarang: ' + THEME_LABEL[themeNow()] + ')' }, icon('moon', 18)), h('button', { class: 'iconbtn', onclick: logout, 'aria-label': 'Keluar' }, icon('logout', 18))));
  const slot = h('div', { id: 'main' });
  return { el: h('div', { class: 'shell admin' }, side, h('main', { class: 'main' }, mtop, slot)), slot };
}
function buildBareShell() { const slot = h('main', { class: 'bareshell', id: 'main' }); return { el: slot, slot }; }
const TITLES = { sample: 'Contoh laporan', legal: null, home: null, dash: 'Beranda', biz: 'Mulai bisnis', smart: 'Beli dengan cerdas', history: 'Riwayat', pricing: 'Harga', settings: 'Pengaturan', auth: 'Masuk', admin: 'Admin' };
function mount(view, enter) {
  const kind = view.bare ? 'bare' : view.admin ? 'admin' : (S.user ? 'user' : 'guest');
  if (SH.kind !== kind || !app.contains(SH.el)) {
    SH.nav = [];
    const built = kind === 'bare' ? buildBareShell() : kind === 'admin' ? buildAdminShell() : kind === 'user' ? buildUserShell() : buildGuestShell();
    Object.assign(SH, built, { kind }); app.replaceChildren(SH.el);
  }
  document.body.classList.toggle('guest', !!(S.user && S.user.is_guest));
  const tb = SH.el.querySelector('.topnav a.btn'); if (tb) tb.hidden = view.active === 'auth';
  // a short entrance only when the user really goes somewhere else; re-renders of the same page (after an action,
  // a filter, a search) swap content in place so nothing blinks
  if (enter) view.el.classList.add('enter');
  const h1 = view.el.querySelector('h1'), t = view.title || (view.active in TITLES ? TITLES[view.active] : null) || (h1 && view.active !== 'home' ? h1.textContent.trim() : null);
  document.title = t ? t.slice(0, 60) + ' · Ventra' : 'Ventra — From Complexity to Clarity.';
  for (const a of SH.nav) { const on = a.dataset.key === view.active; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  SH.slot.replaceChildren(view.el);
}
const layout = (active, ...content) => ({ active, el: h('div', { class: 'page stack' }, ...content) });
const bare = (...content) => ({ bare: true, el: h('div', { class: 'page' }, ...content) });

async function logout() { try { await api('/auth/logout', { method: 'POST' }); } catch (e) {} S.user = null; if (location.hash === '#/') render(); else location.hash = '#/'; }
// Where a signed-in account belongs: verify email first, then onboarding (new accounts), then home.
// What we call the person: the name they chose; the part before @ only when no name was ever set.
const displayName = (u) => (u && u.name) || (u && u.email ? u.email.split('@')[0] : '') || (u && u.is_guest ? 'Tamu' : '');
const homeFor = (u) => !u.email_verified ? '#/verify-email' : u.onboarded ? '#/dashboard' : '#/onboarding';
function afterAuth(user) { S.user = user; S.booted = true; const to = homeFor(user); if (location.hash === to) render(); else location.hash = to; }
const header = (eyebrowText, title, sub) => h('div', { class: 'stack sm' }, eyebrowText && h('div', {}, h('span', { class: 'eyebrow' }, eyebrowText)), h('h1', {}, title), sub && h('p', { class: 'sub' }, sub));
const tile = (href, ic, label, title, desc, green) => h('a', { class: 'glass tile press' + (green ? ' green' : ''), href }, h('span', { class: 'ic' }, icon(ic, 26)), h('div', {}, chip(label, green ? 'ok' : 'info')), h('h2', {}, title), h('p', { class: 'sub' }, desc), h('span', { class: 'go' }, 'Mulai', icon('arrow', 18)));

/* ---------- pages ---------- */
function pageHome() {
  const step = (n, t, d) => h('div', { class: 'glass card sm' }, h('div', { class: 'stepn' }, n), h('h3', {}, t), h('p', { class: 'sub' }, d));
  // One problem, one customer: online buyers in Indonesia checking a seller and a price before they pay.
  return layout(S.user ? '' : 'home',
    h('section', { class: 'hero' }, h('div', { class: 'orb', 'aria-hidden': 'true' }), h('span', { class: 'eyebrow' }, 'From Complexity to Clarity.'),
      h('h1', {}, 'Cek penjualnya sebelum ', h('span', { class: 'grad-text' }, 'membayar.')),
      h('p', { class: 'lead' }, 'Kirim tautan atau screenshot iklan. Agen AI VENTRA membaca iklan, mencari toko lain, dan memeriksa jejak penjual, lalu memberi laporan bersumber. Tindakan penting hanya dijalankan setelah Anda setujui.'),
      h('div', { class: 'row c' }, h('a', { class: 'btn press', href: '#/new/smart' }, 'Cek penawaran sekarang', icon('arrow', 18)), h('a', { class: 'btn ghost press', href: '#/contoh' }, 'Lihat contoh laporan'))),
    h('div', { class: 'grid3' }, step('1', 'Kirim iklannya', 'Tautan Tokopedia, Shopee, Lazada, Blibli, toko online lain, atau screenshot dari media sosial.'),
      step('2', 'Agen AI bekerja', 'AI memilih sendiri langkahnya: membaca iklan, mencari toko lain, memeriksa penjual. Setiap keputusan dan alasannya terlihat.'),
      step('3', 'Anda yang memutuskan', 'Laporan dengan sumber dan perbandingan harga. Usulan tindakan baru dijalankan setelah Anda menekan Setujui.')),
    h('div', { class: 'grid2' }, tile('#/new/smart', 'shield', 'Fitur utama', 'Beli dengan cerdas', 'Periksa penjual, harga pasar, dan penawaran yang sama di toko lain sebelum Anda membayar.', true),
      tile('#/new/business', 'brief', 'Fitur tambahan', 'Business Starter', 'Untuk calon penjual: riset peluang, pemasok, modal, margin, dan titik impas.')),
    h('p', { class: 'disclaimer' }, DISCLAIMER));
}

const OAUTH_ERR = {
  not_configured: 'Masuk dengan akun ini belum diaktifkan di server.',
  cancelled: 'Proses masuk dibatalkan.',
  state_mismatch: 'Sesi masuk kedaluwarsa atau tidak valid. Silakan coba lagi.',
  email_unverified: 'Email akun tersebut belum terverifikasi oleh penyedia.',
  exchange_failed: 'Gagal menghubungi penyedia login. Coba lagi sebentar lagi.',
  invalid_token: 'Respons dari penyedia login tidak valid. Silakan coba lagi.',
  busy: 'Server sedang sibuk. Coba lagi sebentar lagi.',
};
/* Show/hide password. The state lives here (not read back from the input), the icon always matches it, and the
   button never steals focus (on phones that collapsed the keyboard, moved the layout, and the next tap missed).
   A second click arriving within 250 ms of a toggle is the same tap delivered twice (tap guard + native) - ignored. */
function eyeToggle(input) {
  let shown = false, last = 0;
  const btn = h('button', { type: 'button', class: 'eye', 'aria-controls': input.id || null });
  function set(v) {
    shown = v; input.type = v ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(v)); btn.setAttribute('aria-label', v ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'); btn.title = btn.getAttribute('aria-label');
    btn.replaceChildren(icon(v ? 'eyeoff' : 'eye', 20));
  }
  btn.addEventListener('pointerdown', (e) => e.preventDefault());
  btn.addEventListener('mousedown', (e) => e.preventDefault());
  btn.addEventListener('click', (e) => {
    e.preventDefault(); const now = Date.now(); if (now - last < 250) return; last = now;
    const had = document.activeElement === input, pos = input.selectionStart;
    set(!shown);
    if (had) { input.focus({ preventScroll: true }); try { input.setSelectionRange(pos, pos); } catch (er) {} }
  });
  set(false); btn.hide = () => set(false);
  return btn;
}
// Password strength: guidance only; the server requires just 8+ characters.
const PW_RULES = [['Minimal 8 karakter', (v) => v.length >= 8], ['Minimal satu huruf besar (A–Z)', (v) => /[A-Z]/.test(v)], ['Minimal satu simbol (!@#$%)', (v) => /[^A-Za-z0-9\s]/.test(v)]];
function pwMeter(pw) {
  const mLabel = h('span', {}), mIcon = h('span', { class: 'pwm-ic' }), bars = [0, 1, 2].map(() => h('i')), ruleEls = PW_RULES.map(([t]) => h('li', {}, h('span', { class: 'ck' }), h('span', {}, t)));
  const meter = h('div', { class: 'pwm', 'aria-live': 'polite' }, h('div', { class: 'pwm-head' }, mIcon, mLabel), h('div', { class: 'pwm-bars' }, bars), h('ul', {}, ruleEls));
  function paint() {
    const v = pw.value, ok = PW_RULES.map(([, f]) => f(v)), n = ok.filter(Boolean).length;
    const [lv, cls] = n >= 3 ? ['Kuat', 'ok'] : n === 2 ? ['Sedang', 'warn'] : ['Lemah', 'bad'];
    meter.className = 'pwm ' + (v ? cls : 'empty'); mLabel.textContent = v ? 'Kekuatan: ' + lv : 'Syarat kata sandi yang disarankan';
    mIcon.replaceChildren(icon(v && n >= 3 ? 'check' : 'alert', 16));
    bars.forEach((b, i) => b.classList.toggle('on', !!v && i < Math.max(1, n)));
    ruleEls.forEach((li, i) => { li.classList.toggle('met', ok[i]); li.querySelector('.ck').replaceChildren(icon(ok[i] ? 'check' : 'x', 14)); });
  }
  pw.addEventListener('input', paint); paint();
  return meter;
}
function pageAuth(initial, oauthError) {
  let mode = initial;
  const err = h('div', { 'aria-live': 'polite' }), topErr = h('div', { 'aria-live': 'polite' });
  // Providers that are not set up are marked as such up front; tapping one shows a floating note instead of
  // inserting a message into the card (which used to push every button down under the user's finger).
  let prov = null;
  const socials = {};
  const social = (key, name, logoEl, cls) => (socials[key] = h('button', { type: 'button', class: 'btn block press social-btn ' + cls, onclick: () => {
    if (prov && !prov[key]) {
      toast('Masuk dengan ' + name + ' belum diaktifkan di server.' + (prov.dev ? (key === 'google' ? ' Isi GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET di backend/.env.' : ' Isi APPLE_CLIENT_ID dan APPLE_CLIENT_SECRET di backend/.env (butuh HTTPS).') : ''), 5000);
      return;
    }
    location.href = '/api/v1/auth/oauth/' + key + '/start';
  } }, logoEl, h('span', { class: 'lbl' }, 'Lanjutkan dengan ' + name)));
  // Providers the server has not been set up for are not shown at all (a "not active" button looks unfinished).
  const socialBox = h('div', { class: 'social', hidden: true }), orLine = h('div', { class: 'or', hidden: true }, 'atau dengan email');
  api('/auth/providers').then((p) => {
    prov = p;
    for (const [key, btn] of Object.entries(socials)) btn.hidden = !p[key];
    const any = Object.keys(socials).some((k) => p[k]); socialBox.hidden = orLine.hidden = !any;
  }).catch(() => {});
  const email = h('input', { id: 'em', type: 'email', autocomplete: 'email', inputmode: 'email', required: true, placeholder: 'nama@email.com' });
  const pw = h('input', { id: 'pw', type: 'password', autocomplete: 'current-password', required: true, minlength: 8, placeholder: 'Minimal 8 karakter' });
  const nm = h('input', { id: 'nm', type: 'text', autocomplete: 'name', maxlength: 80, placeholder: 'Nama lengkap Anda' });
  const nameField = h('div', { class: 'field' }, h('label', { for: 'nm' }, 'Nama'), h('div', { class: 'inp' }, icon('user', 20), nm));
  const meter = pwMeter(pw), eye = eyeToggle(pw);
  const forgot = h('a', { class: 'forgot', href: '#/forgot' }, 'Lupa kata sandi?');
  const head = (t, d) => h('div', {}, h('h1', { class: 'auth-h' }, t), h('p', { class: 'sub' }, d));
  const heads = { login: head('Selamat datang kembali', 'Masuk untuk melanjutkan misi dan melihat laporan Anda.'), register: head('Buat akun Anda', 'Mulai ambil keputusan yang lebih jelas hari ini. Gratis 5 misi per bulan.') };
  const go = h('button', { class: 'btn block press', type: 'submit' });
  const seg = h('div', { class: 'seg', role: 'tablist' }), tabs = {};
  function paint() {
    seg.classList.toggle('r', mode === 'register');
    for (const k of ['login', 'register']) { tabs[k].classList.toggle('on', mode === k); tabs[k].setAttribute('aria-selected', String(mode === k)); }
    for (const k of ['login', 'register']) heads[k].hidden = mode !== k;
    nameField.hidden = meter.hidden = mode !== 'register'; forgot.hidden = mode !== 'login'; nm.required = mode === 'register'; eye.hide();
    go.textContent = mode === 'login' ? 'Masuk' : 'Buat akun'; pw.setAttribute('autocomplete', mode === 'login' ? 'current-password' : 'new-password'); err.replaceChildren();
  }
  const tab = (k, text) => { tabs[k] = h('button', { type: 'button', role: 'tab', onclick: () => { mode = k; paint(); history.replaceState(null, '', '#/' + k); } }, text); return tabs[k]; };
  seg.append(h('i', { class: 'thumb' }), tab('login', 'Masuk'), tab('register', 'Daftar'));
  async function submit(ev) {
    ev.preventDefault(); err.replaceChildren(); go.disabled = true; eye.hide();
    try { const r = await api(mode === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', json: mode === 'login' ? { email: email.value, password: pw.value } : { name: nm.value, email: email.value, password: pw.value } }); if (r.verification_sent === false) S.mailFailed = true; afterAuth(r.user); }
    catch (e) { err.replaceChildren(errBox(e)); go.disabled = false; if (['EMAIL_TYPO', 'INVALID_EMAIL', 'EMAIL_UNDELIVERABLE', 'EMAIL_DISPOSABLE', 'EMAIL_TAKEN'].includes(e.code)) email.focus(); }
  }
  const gerr = h('div', { 'aria-live': 'polite' });
  async function guest() {
    gerr.replaceChildren();
    try { const r = await api('/auth/guest', { method: 'POST' }); afterAuth(r.user); }
    catch (e) {
      if (e.code === 'GUEST_LIMIT') { gerr.replaceChildren(h('div', { class: 'err', role: 'alert' }, e.message, ' ', h('button', { type: 'button', class: 'linkbtn', onclick: () => { mode = 'register'; paint(); history.replaceState(null, '', '#/register'); nm.focus(); } }, 'Daftar sekarang'))); }
      else gerr.replaceChildren(errBox(e));
    }
  }
  paint();
  if (oauthError) topErr.append(h('div', { class: 'err', role: 'alert' }, OAUTH_ERR[oauthError] || 'Gagal masuk. Silakan coba lagi.'));
  return Object.assign(layout('auth', h('div', { class: 'authwrap' }, h('div', { class: 'orb', 'aria-hidden': 'true' }),
    h('div', { class: 'glass authcard stack sm' }, seg, h('div', { class: 'swap' }, heads.login, heads.register), topErr,
      (socialBox.append(social('google', 'Google', googleLogo(), 'google'), social('apple', 'Apple', appleLogo(), 'apple')), socialBox), orLine,
      h('form', { class: 'fields', onsubmit: submit }, nameField, h('div', { class: 'field' }, h('label', { for: 'em' }, 'Email'), h('div', { class: 'inp' }, icon('mail', 20), email)),
        h('div', { class: 'field' }, h('div', { class: 'lblrow' }, h('label', { for: 'pw' }, 'Kata sandi'), forgot), h('div', { class: 'inp has-eye' }, icon('lock', 20), pw, eye)), meter, go, err),
      h('button', { class: 'btn ghost block press', type: 'button', onclick: guest }, 'Masuk sebagai tamu'), gerr,
      h('p', { class: 'sub', 'data-small': '1' }, 'Tamu bisa mencoba 1 misi tanpa email (satu akun tamu per jaringan). Ekspor PDF hanya untuk akun terdaftar.')))), { title: initial === 'register' ? 'Daftar' : 'Masuk' });
}

/* ---------- email verification ----------
   #/verify-email : "check your inbox" (signed in, not yet verified)
   #/verify/<token>: the link from the email -> success or failure */
const MAILBOX = [[/@(gmail|googlemail)\.com$/i, 'Gmail', 'https://mail.google.com/mail/u/0/#inbox'], [/@(outlook|hotmail|live|msn)\./i, 'Outlook', 'https://outlook.live.com/mail/'],
  [/@(yahoo|ymail)\./i, 'Yahoo Mail', 'https://mail.yahoo.com/'], [/@(icloud|me|mac)\.com$/i, 'iCloud Mail', 'https://www.icloud.com/mail']];
const vcard = (kind, ...content) => bare(h('div', { class: 'vwrap' }, h('div', { class: 'glass vcard' }, h('div', { class: 'vbrand' }, brand('#/')), h('div', { class: 'vic ' + kind[1] }, icon(kind[0], 26)), ...content)));

/* ---------- forgot / reset password ----------
   #/forgot        : ask for the email; the answer is the same whether or not an account exists
   #/reset/<token> : the link from the email (single use, expires) -> choose a new password -> sign in */
function pageForgot() {
  const email = h('input', { id: 'fe', type: 'email', autocomplete: 'email', inputmode: 'email', required: true, placeholder: 'nama@email.com' });
  const err = h('div', { 'aria-live': 'polite' }), go = h('button', { class: 'btn block press', type: 'submit' }, 'Kirim link atur ulang');
  const body = h('div', { class: 'stack sm' });
  async function submit(ev) {
    ev.preventDefault(); err.replaceChildren(); go.disabled = true;
    try {
      await api('/auth/forgot', { method: 'POST', json: { email: email.value } });
      const addr = email.value.trim();
      body.replaceChildren(
        h('h1', {}, 'Cek email Anda'),
        h('p', { class: 'sub' }, 'Jika ', h('strong', {}, addr), ' terdaftar di Ventra, kami sudah mengirim link untuk membuat kata sandi baru. Link berlaku 60 menit dan hanya bisa dipakai sekali.'),
        h('p', { class: 'vfoot' }, 'Tidak ada email? Cek folder spam, atau tunggu 1 menit lalu ', h('button', { type: 'button', class: 'linkbtn', onclick: () => mount(pageForgot()) }, 'coba lagi'), '.'),
        h('a', { class: 'btn ghost block press', href: '#/login' }, 'Kembali ke halaman masuk'));
    } catch (e) { err.replaceChildren(errBox(e)); go.disabled = false; }
  }
  body.append(h('h1', {}, 'Lupa kata sandi?'),
    h('p', { class: 'sub' }, 'Masukkan email akun Anda. Kami akan mengirim link untuk membuat kata sandi baru.'),
    h('form', { class: 'fields', onsubmit: submit }, h('div', { class: 'field' }, h('label', { for: 'fe' }, 'Email'), h('div', { class: 'inp' }, icon('mail', 20), email)), go, err),
    h('p', { class: 'vfoot' }, 'Ingat kata sandi Anda? ', h('a', { href: '#/login' }, 'Masuk'), '.'));
  return vcard(['key', 'info'], body);
}

async function pageReset(token) {
  history.replaceState(null, '', '#/reset/link');   // keep the secret out of the address bar / history
  let who;
  try { who = await api('/auth/reset/' + encodeURIComponent(token)); }
  catch (e) {
    const expired = e.code === 'RESET_EXPIRED';
    return vcard(['warn', 'bad'], h('h1', {}, expired ? 'Link sudah kedaluwarsa' : 'Link tidak valid'),
      h('p', { class: 'sub' }, expired ? 'Demi keamanan, link atur ulang hanya berlaku 60 menit.' : 'Link ini sudah dipakai atau tidak lengkap. Setiap link hanya bisa dipakai satu kali.'),
      h('a', { class: 'btn block press', href: '#/forgot' }, 'Minta link baru'), h('a', { class: 'btn ghost block press', href: '#/login' }, 'Kembali ke halaman masuk'));
  }
  const pw = h('input', { id: 'np', type: 'password', autocomplete: 'new-password', required: true, minlength: 8, placeholder: 'Minimal 8 karakter' });
  const pw2 = h('input', { id: 'np2', type: 'password', autocomplete: 'new-password', required: true, minlength: 8, placeholder: 'Ketik ulang kata sandi' });
  const e1 = eyeToggle(pw), e2 = eyeToggle(pw2), meter = pwMeter(pw);
  const err = h('div', { 'aria-live': 'polite' }), go = h('button', { class: 'btn block press', type: 'submit' }, 'Simpan kata sandi baru');
  const body = h('div', { class: 'stack sm' });
  async function submit(ev) {
    ev.preventDefault(); err.replaceChildren(); e1.hide(); e2.hide();
    if (pw.value !== pw2.value) { err.replaceChildren(h('div', { class: 'err', role: 'alert' }, 'Kedua kata sandi tidak sama.')); pw2.focus(); return; }
    go.disabled = true;
    try {
      await api('/auth/reset', { method: 'POST', json: { token, password: pw.value } });
      S.user = null;
      body.replaceChildren(h('h1', {}, 'Kata sandi diperbarui'),
        h('p', { class: 'sub' }, 'Kata sandi baru Anda sudah aktif dan semua sesi lama sudah dikeluarkan. Silakan masuk dengan kata sandi baru.'),
        h('a', { class: 'btn block press', href: '#/login' }, 'Masuk sekarang'));
    } catch (e) { err.replaceChildren(errBox(e)); go.disabled = false; }
  }
  body.append(h('h1', {}, 'Buat kata sandi baru'), h('p', { class: 'sub' }, 'Untuk akun ', h('strong', {}, who.email), '.'),
    h('form', { class: 'fields', onsubmit: submit },
      h('div', { class: 'field' }, h('label', { for: 'np' }, 'Kata sandi baru'), h('div', { class: 'inp has-eye' }, icon('lock', 20), pw, e1)), meter,
      h('div', { class: 'field' }, h('label', { for: 'np2' }, 'Ulangi kata sandi'), h('div', { class: 'inp has-eye' }, icon('lock', 20), pw2, e2)), go, err));
  return vcard(['key', 'info'], body);
}

function pageVerifyPending() {
  const u = S.user, box = MAILBOX.find(([re]) => re.test(u.email || ''));
  const note = h('p', { class: 'vnote', hidden: true }, 'Mode pengembangan: email belum benar-benar dikirim. Link verifikasi tercetak di Terminal tempat server Ventra berjalan.');
  api('/auth/providers').then((p) => { note.hidden = !p.mail_dev; }).catch(() => {});
  let left = 0, tick = null;
  const resend = h('button', { type: 'button', class: 'linkbtn', onclick: async () => {
    if (left > 0) return; resend.disabled = true;
    try { const r = await api('/auth/verify/resend', { method: 'POST' }); if (r.already_verified) { await refresh(); return; } toast('Link verifikasi baru sudah dikirim ke ' + u.email + '.'); count(r.cooldown || 60); }
    catch (e) { if (e.details && e.details.retry_after) count(e.details.retry_after); else { toast(e.message, 5000); resend.disabled = false; } }
  } }, 'Kirim ulang');
  function count(n) {
    left = n; clearInterval(tick); resend.disabled = true;
    const paint = () => { resend.textContent = left > 0 ? 'Kirim ulang (' + left + ' dtk)' : 'Kirim ulang'; resend.disabled = left > 0; };
    paint(); tick = setInterval(() => { left--; paint(); if (left <= 0 || !resend.isConnected) clearInterval(tick); }, 1000);
  }
  async function refresh() {
    try { const r = await api('/auth/me'); S.user = r.user; if (r.user.email_verified) { clearInterval(S.timer); mount(verifiedCard()); } } catch (e) {}
  }
  // notice verification done in another tab/device without the user having to reload
  clearInterval(S.timer); S.timer = setInterval(() => { if (!resend.isConnected) return clearInterval(S.timer); refresh(); }, 5000);
  return vcard(['mail', 'info'],
    h('h1', {}, 'Akun Anda hampir siap!', h('span', { class: 'h1b' }, 'Verifikasi email Anda untuk melanjutkan.')),
    h('p', { class: 'sub' }, 'Kami sudah mengirim link konfirmasi ke ', h('strong', {}, u.email || 'email Anda'), '. Buka email tersebut dan klik link verifikasi di dalamnya untuk mengaktifkan akun.'),
    box ? h('a', { class: 'btn ghost block press', href: box[2], target: '_blank', rel: 'noopener noreferrer' }, icon('external', 18), 'Buka ' + box[1]) : null,
    note,
    S.mailFailed ? h('div', { class: 'err', role: 'alert' }, 'Email verifikasi gagal terkirim karena masalah server email. Coba "Kirim ulang" beberapa saat lagi; jika tetap gagal, hubungi admin.') : null,
    h('p', { class: 'vfoot' }, 'Tidak menerima email? Cek folder spam, atau ', resend, '.'),
    h('p', { class: 'vfoot' }, 'Salah alamat email? ', h('button', { type: 'button', class: 'linkbtn', onclick: logout }, 'Keluar dan daftar ulang'), '.'));
}

function verifiedCard() {
  const go = () => { if (S.user) afterAuth(S.user); else location.hash = '#/login'; };
  return vcard(['badge', 'ok'], h('h1', {}, 'Email berhasil diverifikasi!'),
    h('p', { class: 'sub' }, S.user ? 'Akun Anda sudah aktif. Anda bisa mulai menjelajahi Ventra.' : 'Akun Anda sudah aktif. Masuk untuk mulai menjelajahi Ventra.'),
    h('button', { type: 'button', class: 'btn block press', onclick: go }, S.user ? 'Lanjutkan' : 'Masuk', icon('arrow', 18)));
}

async function pageVerify(token) {
  let fail = null;
  try { await api('/auth/verify', { method: 'POST', json: { token } }); } catch (e) { fail = e; }
  try { S.user = (await api('/auth/me')).user; } catch (e) { S.user = null; }
  history.replaceState(null, '', '#/verify/selesai');   // a reload must not re-submit the used link
  if (!fail || (S.user && S.user.email_verified)) return verifiedCard();
  const expired = fail.code === 'VERIFY_EXPIRED';
  const btn = h('button', { type: 'button', class: 'btn block press', onclick: async () => {
    if (!S.user) { toast('Masuk dulu, lalu kirim ulang link dari halaman verifikasi.', 4500); location.hash = '#/login'; return; }
    btn.disabled = true;
    try { await api('/auth/verify/resend', { method: 'POST' }); toast('Link verifikasi baru sudah dikirim ke ' + S.user.email + '.'); }
    catch (e) { if (!(e.details && e.details.retry_after)) { toast(e.message, 5000); btn.disabled = false; return; } }
    location.hash = '#/verify-email';
  } }, 'Kirim ulang link');
  return vcard(['warn', 'bad'], h('h1', {}, 'Verifikasi gagal'),
    h('p', { class: 'sub' }, expired ? 'Ups, link Anda sudah kedaluwarsa. Tenang, kirim saja link yang baru!' : 'Link ini tidak valid atau sudah pernah dipakai. Kirim link baru untuk mencoba lagi.'), btn);
}

/* ---------- onboarding (new accounts only) ----------
   1) welcome  2) pick a goal  3) fill in that goal's form right here and start the first mission.
   Nothing has to be re-entered on the dashboard afterwards. */
function pageOnboarding() {
  let step = 0, goal = ['business', 'smart'].includes(S.user.goal) ? S.user.goal : null, busy = false;
  const card = h('div', { class: 'glass onb' }), err = h('div', { 'aria-live': 'polite' });
  const forms = {}; // built once, so typed text and chosen screenshots survive "Kembali"
  const formFor = (g) => forms[g] || (forms[g] = g === 'business' ? businessForm() : smartForm());
  const markOnboarded = async (g) => { const r = await api('/account/onboarding', { method: 'POST', json: { goal: g || null } }); S.user = r.user; };
  async function finish(g) {
    if (busy) return; busy = true; err.replaceChildren(); draw();
    try { await markOnboarded(g); location.hash = '#/dashboard'; }
    catch (e) { busy = false; err.replaceChildren(errBox(e)); draw(); }
  }
  async function launch(btn) {
    if (busy) return; busy = true; card.querySelectorAll('.onb-skip,.onb-foot .ghost').forEach((b) => { b.disabled = true; });
    await startMission(formFor(goal), btn, err, () => markOnboarded(goal));
    busy = false; card.querySelectorAll('.onb-skip,.onb-foot .ghost').forEach((b) => { b.disabled = false; });
  }
  const choice = (key, ic, title, desc) => h('button', { type: 'button', class: 'choice' + (goal === key ? ' on' : ''), role: 'radio', 'aria-checked': String(goal === key), onclick: () => { goal = key; draw(); } },
    h('span', { class: 'ic' }, icon(ic, 24)), h('span', {}, h('strong', {}, title), h('div', { class: 'sub' }, desc)), h('span', { class: 'ck' }, goal === key && icon('check', 14)));
  const howItem = (n, t) => h('li', {}, h('span', { class: 'stepn' }, n), h('span', {}, t));
  const steps = [
    () => [h('div', { class: 'onb-hero' }, mark()), h('div', { class: 'tagline' }, 'From Complexity to Clarity.'), h('h1', {}, 'Selamat datang di Ventra'),
      h('p', { class: 'sub' }, 'Ventra mengubah informasi yang rumit menjadi keputusan yang jelas, terukur, dan bisa ditelusuri sumbernya.'),
      h('ul', { class: 'how compact' }, howItem('1', 'Ceritakan kebutuhan Anda'), howItem('2', 'Ventra meriset dan menghitung'), howItem('3', 'Terima laporan bersumber'))],
    () => [h('h1', {}, 'Apa yang ingin Anda lakukan?'), h('p', { class: 'sub' }, 'Pilih satu untuk memulai sekarang. Fitur lainnya tetap bisa dipakai kapan saja.'),
      h('div', { class: 'choices', role: 'radiogroup', 'aria-label': 'Tujuan utama' },
        choice('business', 'brief', 'Mulai bisnis baru', 'Riset peluang, pemasok, modal, dan titik impas.'),
        choice('smart', 'shield', 'Belanja online dengan aman', 'Cek penjual dan bandingkan penawaran sebelum membayar.'),
        choice('explore', 'home', 'Lihat-lihat dulu', 'Langsung ke beranda, isi nanti saja.'))],
    () => goal === 'business'
      ? [h('div', {}, chip('Business Starter', 'info')), h('h1', {}, 'Ceritakan tujuan bisnis Anda'), h('p', { class: 'sub' }, 'Kami meriset peluang, memeriksa pemasok, dan menghitung modal Anda.'), h('div', { class: 'fields' }, formFor('business').fields)]
      : [h('div', {}, chip('Beli dengan cerdas', 'ok')), h('h1', {}, 'Apa yang ingin Anda beli?'), h('p', { class: 'sub' }, 'Kirim screenshot atau tautan iklan. Kami periksa penjualnya dan cari penawaran yang sama.'), h('div', { class: 'fields' }, formFor('smart').fields)],
  ];
  function draw() {
    let next;
    if (step === 0) next = h('button', { class: 'btn press', type: 'button', onclick: () => { step = 1; draw(); } }, 'Lanjut', icon('arrow', 18));
    else if (step === 1) next = goal === 'explore'
      ? h('button', { class: 'btn press', type: 'button', disabled: busy, onclick: () => finish(null) }, 'Ke beranda', icon('arrow', 18))
      : h('button', { class: 'btn press', type: 'button', disabled: !goal || busy, onclick: () => { step = 2; draw(); } }, 'Lanjut', icon('arrow', 18));
    else next = h('button', { class: 'btn press', type: 'button', onclick: () => launch(next) }, goal === 'business' ? 'Mulai riset' : 'Periksa sekarang', icon('arrow', 18));
    card.replaceChildren(
      h('div', { class: 'onb-top' }, brand('#/onboarding'), h('div', { class: 'onb-dots', role: 'img', 'aria-label': 'Langkah ' + (step + 1) + ' dari ' + steps.length }, steps.map((_, i) => h('i', { class: i === step ? 'on' : '' }))),
        h('button', { class: 'onb-skip', type: 'button', disabled: busy, onclick: () => finish(goal === 'explore' ? null : goal) }, 'Lewati')),
      h('div', { class: 'onb-body' }, h('div', { class: 'onb-inner' }, steps[step]())),
      err,
      ...(step === 2 ? [h('p', { class: 'sub onb-note', 'data-small': '1' }, 'Memakai 1 kuota misi dari 5 misi gratis per bulan. Hasil adalah bantuan riset, bukan jaminan.')] : []),
      h('div', { class: 'onb-foot' }, step > 0 ? h('button', { class: 'btn ghost press', type: 'button', onclick: () => { step--; err.replaceChildren(); draw(); } }, icon('back', 18), 'Kembali') : h('span'), next));
  }
  draw();
  return bare(card);
}

// Accounts made before names existed (or via a provider without one) are asked once, right on the dashboard.
function nameCard() {
  const inp = h('input', { type: 'text', id: 'nmq', maxlength: 80, autocomplete: 'name', placeholder: 'Mis. Farrel Abdillah' }), err = h('div', { 'aria-live': 'polite' });
  const go = h('button', { class: 'btn sm press', type: 'submit' }, 'Simpan');
  return h('form', { class: 'glass card sm namecard', onsubmit: async (e) => {
    e.preventDefault(); err.replaceChildren(); go.disabled = true;
    try { const r = await api('/account/profile', { method: 'PATCH', json: { name: inp.value } }); S.user = r.user; toast('Nama disimpan.'); render(); }
    catch (x) { err.replaceChildren(errBox(x)); go.disabled = false; }
  } }, h('div', { class: 'stack sm grow' }, h('label', { for: 'nmq' }, h('strong', {}, 'Bagaimana kami memanggil Anda?'), h('span', { class: 'sub' }, ' Nama ini muncul di sapaan dan laporan Anda.')),
    h('div', { class: 'row nowrap' }, inp, go), err));
}
async function pageDashboard() {
  const [sub, ms] = await Promise.all([api('/subscription'), api('/missions')]);
  // The bar shows what is left, matching the big number next to it (a full quota used to look like an empty bar).
  const pct = sub.limit ? Math.max(0, Math.min(100, Math.round(sub.remaining / sub.limit * 100))) : 0, bar = h('i');
  bar.style.width = pct + '%';
  const biz = tile('#/new/business', 'brief', 'Fitur tambahan', 'Business Starter', 'Untuk calon penjual: riset peluang, pemasok, dan modal.');
  const smart = tile('#/new/smart', 'shield', 'Fitur utama', 'Cek penawaran sebelum membayar', 'Kirim tautan atau screenshot iklan; agen AI memeriksa penjual dan mencari harga yang lebih baik.', true);
  return layout('dash', header('Beranda', 'Halo, ' + displayName(S.user), 'Apa yang ingin Anda putuskan hari ini?'),
    !S.user.name && !S.user.is_guest ? nameCard() : null,
    h('div', { class: 'grid2' }, smart, biz),     // Beli dengan cerdas is the main feature; Business Starter is secondary
    h('div', { class: 'grid2' },
      h('div', { class: 'glass card stack sm' }, h('div', { class: 'row sb' }, h('h3', {}, sub.guest ? 'Kuota tamu' : 'Kuota bulan ini'), chip(PLAN_NAME[sub.plan] || sub.plan.toUpperCase(), 'info')), h('div', { class: 'big' }, sub.remaining, h('span', { class: 'sub' }, ' dari ' + sub.limit + ' misi tersisa')),
        h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Kuota tersisa', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) }, bar),
        sub.guest ? h('p', { class: 'sub', 'data-small': '1' }, 'Akun tamu: 1 misi, tanpa ekspor PDF. ', guestSignup('Daftar gratis'), ' untuk 5 misi per bulan dan laporan PDF.') : null),
      h('div', { class: 'glass card sm' }, h('div', { class: 'row sb' }, h('h3', {}, 'Misi terakhir'), ms.missions.length > 0 && h('a', { href: '#/history' }, 'Lihat semua')), missionList(ms.missions.slice(0, 4)))));
}
function missionTitle(m) {
  const i = m.input || {};
  const t = m.type === 'smart_purchase' ? i.title || (i.manual && i.manual.product) || (i.url ? 'Tautan: ' + (safeUrl(i.url) ? new URL(i.url).hostname : 'iklan') : 'Cek penawaran (screenshot)') : (i.description || 'Misi bisnis');
  return t.length > 70 ? t.slice(0, 70) + '…' : t;
}
// Example values per question field, so the cost example is not the same number as the selling price.
const Q_EXAMPLE = { selling_price: '25.000', unit_cost: '12.000', fixed_costs: '500.000', capital: '5.000.000', price: '150.000' };
function missionList(list, filtered) {
  // Empty states say what to do next; a status filter with no match must not read as "you have no missions".
  if (!list.length) return filtered ? h('p', { class: 'sub' }, 'Tidak ada misi dengan status ini.')
    : h('p', { class: 'sub' }, 'Belum ada misi. Mulai dengan ', h('a', { href: '#/new/smart' }, 'cek penawaran'), ' atau ', h('a', { href: '#/new/business' }, 'riset bisnis'), '.');
  return h('div', {}, list.map((m) => { const [l, c] = STATUS[m.status] || [m.status, '']; return h('a', { class: 'mrow tap', href: '#/mission/' + m.id }, h('span', {}, h('div', {}, missionTitle(m)), h('div', { class: 'sub' }, (m.type === 'smart_purchase' ? 'Beli dengan cerdas' : 'Business Starter') + ' · ' + when(m.created_at))), chip(l, c)); }));
}

/* Mission forms: shared by the onboarding and the "new mission" pages. Each returns its fields and a collect()
   that turns them into the API payload (uploading screenshots first for Smart Purchase). */
async function startMission(form, btn, errEl, beforeOpen) {
  btn.disabled = true; errEl.replaceChildren();
  try {
    const { type, input } = await form.collect();
    const m = await api('/missions', { method: 'POST', json: { type, input } });
    await api('/missions/' + m.id + '/run', { method: 'POST' });
    if (beforeOpen) await beforeOpen();
    location.hash = '#/mission/' + m.id;
  } catch (e) { errEl.replaceChildren(errBox(e)); btn.disabled = false; }
}

function smartForm() {
  const files = [], thumbs = h('div', { class: 'thumbs' }), fi = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: true, class: 'sr', id: 'fi', tabindex: '-1', 'aria-label': 'Pilih screenshot iklan' });
  const url = h('input', { type: 'text', id: 'url', inputmode: 'url', autocomplete: 'off', placeholder: 'https://… (halaman publik)', 'aria-describedby': 'urlinfo' }), prod = h('input', { type: 'text', id: 'pd', placeholder: 'Contoh: iPhone 13 128GB baru' }), price = moneyInput(h('input', { type: 'text', id: 'pr', inputmode: 'numeric', placeholder: '6.000.000', autocomplete: 'off' })), seller = h('input', { type: 'text', id: 'sl' });
  const srt = h('input', { type: 'text', id: 'srt', inputmode: 'decimal', placeholder: 'mis. 4,9', autocomplete: 'off' }), sold = h('input', { type: 'text', id: 'sold', placeholder: 'mis. 1RB+', autocomplete: 'off' }), rc = h('input', { type: 'text', id: 'rc', placeholder: 'mis. 250', autocomplete: 'off' }), lbl = h('input', { type: 'text', id: 'lbl', placeholder: 'mis. Mall, Official Store, Star+', autocomplete: 'off' });
  const urlInfo = h('div', { id: 'urlinfo', class: 'urlinfo', 'aria-live': 'polite' });
  const showLink = () => { const v = url.value.trim(); if (!v) return urlInfo.replaceChildren(); const c = classifyLink(v); urlInfo.replaceChildren(c.kind === 'unsupported' ? h('span', { class: 'chip bad' }, icon('alert', 14), ' ' + c.message) : h('span', { class: 'chip ' + (c.kind === 'marketplace' ? 'ok' : c.kind === 'social' ? 'warn' : 'info') }, icon(c.kind === 'marketplace' ? 'check' : 'external', 14), ' Terdeteksi: ' + c.platform), c.kind === 'social' ? h('span', { class: 'sub' }, ' Tautan media sosial biasanya butuh login; screenshot lebih andal.') : c.kind === 'marketplace' ? h('span', { class: 'sub' }, ' Kami akan membaca nama toko, rating, dan jumlah terjual.') : null); };
  url.addEventListener('input', showLink); url.addEventListener('paste', () => setTimeout(showLink, 0));
  const eq = h('input', { type: 'checkbox', id: 'eq', class: 'switch', role: 'switch' });
  function add(list) { for (const f of list) { if (files.length >= 5) { toast('Maksimal 5 gambar.'); break; } if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { toast('Hanya PNG, JPEG, atau WebP.'); continue; } files.push(f); thumbs.append(h('img', { src: URL.createObjectURL(f), alt: 'Pratinjau ' + f.name })); } }
  const drop = h('div', { class: 'drop', tabindex: '0', role: 'button', 'aria-label': 'Unggah screenshot', onclick: () => fi.click(), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } },
    ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); add(e.dataTransfer.files); } },
    h('span', { class: 'ic' }, icon('upload', 26)), h('strong', {}, 'Unggah screenshot iklan'), h('span', { class: 'sub' }, 'Seret ke sini atau ketuk. Bisa dari Facebook, Instagram, WhatsApp, atau marketplace (maks. 5 gambar).'));
  fi.addEventListener('change', () => { add(fi.files); fi.value = ''; });
  return {
    fields: [drop, fi, thumbs,
      h('div', { class: 'field' }, h('label', { for: 'url' }, 'Atau tempel tautan produk'), url, urlInfo, h('p', { class: 'sub', 'data-small': '1' }, 'Bisa dari Tokopedia, Shopee, Lazada, Blibli, dan toko online lain. Tautan yang butuh login (misalnya Facebook Marketplace) biasanya tidak bisa dibaca; gunakan screenshot.')),
      h('details', { class: 'more' }, h('summary', {}, 'Isi data manual (opsional)'), h('div', { class: 'fields' }, h('div', { class: 'field' }, h('label', { for: 'pd' }, 'Produk'), prod), h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', { for: 'pr' }, 'Harga (Rp)'), price), h('div', { class: 'field' }, h('label', { for: 'sl' }, 'Nama penjual/toko'), seller)),
        h('p', { class: 'sub', 'data-small': '1' }, 'Data toko di bawah ini opsional. Angka yang Anda isi dipakai untuk mencari tanda bahaya, tetapi tidak dihitung sebagai bukti bahwa toko bagus.'),
        h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', { for: 'srt' }, 'Rating toko'), srt), h('div', { class: 'field' }, h('label', { for: 'rc' }, 'Jumlah ulasan'), rc), h('div', { class: 'field' }, h('label', { for: 'sold' }, 'Jumlah terjual'), sold), h('div', { class: 'field' }, h('label', { for: 'lbl' }, 'Label toko'), lbl)))),
      h('div', { class: 'switch-row' }, h('label', { for: 'eq' }, 'Izinkan produk setara (bukan identik) sebagai alternatif'), eq)],
    async collect() {
      const lv = url.value.trim();
      if (lv) { const c = classifyLink(lv); if (c.kind === 'unsupported') throw { message: c.message + ' Contoh tautan yang benar: https://www.tokopedia.com/nama-toko/nama-produk' }; if (lv.length > 2000) throw { message: 'Tautan terlalu panjang.' }; }
      if (!files.length && !lv && !prod.value.trim()) throw { message: 'Unggah screenshot, tempel tautan, atau isi nama produk terlebih dahulu.' };
      const ids = []; for (const f of files) { const u = await api('/uploads', { method: 'POST', raw: f, type: f.type }); ids.push(u.upload_id); }
      const manual = {}; if (prod.value.trim()) manual.product = prod.value.trim(); if (price.value.replace(/\D/g, '')) manual.price = price.value.replace(/\D/g, ''); if (seller.value.trim()) manual.seller = seller.value.trim();
      for (const [k, el] of [['store_rating', srt], ['review_count', rc], ['sold', sold], ['store_label', lbl]]) if (el.value.trim()) manual[k] = el.value.trim();
      const input = { upload_ids: ids, allow_equivalent: eq.checked }; if (lv) input.url = /^https?:\/\//i.test(lv) ? lv : 'https://' + lv; if (Object.keys(manual).length) input.manual = manual;
      return { type: 'smart_purchase', input };
    },
  };
}

// Mirror of backend link_source.classify_link (only for the badge and early validation; the server decides).
const LINK_MARKET = [['vt.tokopedia.com', 'TikTok Shop'], ['shop.tiktok.com', 'TikTok Shop'], ['shopee.co.id', 'Shopee'], ['shope.ee', 'Shopee'], ['shp.ee', 'Shopee'], ['tokopedia.com', 'Tokopedia'], ['tokopedia.link', 'Tokopedia'], ['lazada.co.id', 'Lazada'], ['lzd.co', 'Lazada'], ['blibli.com', 'Blibli'], ['bukalapak.com', 'Bukalapak'], ['zalora.co.id', 'Zalora'], ['jd.id', 'JD.ID'], ['bhinneka.com', 'Bhinneka']];
const LINK_SOCIAL = [['facebook.com', 'Facebook'], ['fb.com', 'Facebook'], ['fb.me', 'Facebook'], ['instagram.com', 'Instagram'], ['wa.me', 'WhatsApp'], ['whatsapp.com', 'WhatsApp'], ['vt.tiktok.com', 'TikTok'], ['tiktok.com', 'TikTok'], ['twitter.com', 'X (Twitter)'], ['x.com', 'X (Twitter)'], ['t.me', 'Telegram'], ['threads.net', 'Threads'], ['line.me', 'LINE']];
function classifyLink(raw) {
  let v = String(raw || '').trim(); if (v && !/^[a-z][a-z0-9+.-]*:/i.test(v)) v = 'https://' + v;
  let u; try { u = new URL(v); } catch (e) { return { kind: 'unsupported', message: 'Format tautan tidak dikenali.' }; }
  if (!/^https?:$/.test(u.protocol)) return { kind: 'unsupported', message: 'Tautan harus diawali http:// atau https://.' };
  const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  if (/^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return { kind: 'unsupported', message: 'Tautan berupa alamat IP tidak didukung.' };
  if (host === 'localhost' || !host.includes('.') || /\.(local|internal|localhost)$/.test(host)) return { kind: 'unsupported', message: 'Tautan ini bukan halaman publik.' };
  const hit = (list) => (list.find(([d]) => host === d || host.endsWith('.' + d)) || [])[1];
  const m = hit(LINK_MARKET); if (m) return { kind: 'marketplace', platform: m };
  const so = hit(LINK_SOCIAL); if (so) return { kind: 'social', platform: so };
  return { kind: 'web_store', platform: host };
}

// Rupiah fields: dots appear while typing (5.000.000); the caret stays after the same digit.
function moneyInput(el) {
  el.addEventListener('input', () => {
    const pos = el.selectionStart || 0, digitsBefore = el.value.slice(0, pos).replace(/\D/g, '').length;
    const d = el.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 15);
    el.value = d ? Number(d).toLocaleString('id-ID') : '';
    let i = 0, seen = 0; while (i < el.value.length && seen < digitsBefore) { if (/\d/.test(el.value[i])) seen++; i++; }
    try { el.setSelectionRange(i, i); } catch (e) {}
  });
  return el;
}
function businessForm() {
  const d = h('textarea', { id: 'd', placeholder: 'Contoh: Saya ingin jualan aksesoris gadget secara online' }), cap = moneyInput(h('input', { type: 'text', id: 'c', placeholder: '5.000.000', inputmode: 'numeric', autocomplete: 'off' })), loc = h('input', { type: 'text', id: 'l', placeholder: 'Kota Anda', autocomplete: 'address-level2' }), pref = h('input', { type: 'text', id: 'p' });
  return {
    fields: [h('div', { class: 'field' }, h('label', { for: 'd' }, 'Apa yang ingin Anda capai?'), d),
      h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', { for: 'c' }, 'Modal awal (Rp)'), cap), h('div', { class: 'field' }, h('label', { for: 'l' }, 'Lokasi'), loc)),
      h('div', { class: 'field' }, h('label', { for: 'p' }, 'Preferensi (opsional)'), pref)],
    async collect() { return { type: 'business_starter', input: { description: d.value.trim(), capital: cap.value.replace(/[^\d]/g, '') || null, location: loc.value.trim() || null, preferences: pref.value.trim() || null } }; },
  };
}

function pageNewSmart() {
  const form = smartForm(), err = h('div');
  const btn = h('button', { class: 'btn press', onclick: () => startMission(form, btn, err) }, 'Periksa sekarang');
  return layout('smart', header('Beli dengan cerdas', 'Apa yang ingin Anda beli?', 'Kirim screenshot atau tautan iklan. Kami periksa penjualnya dan cari penawaran yang sama.'),
    h('div', { class: 'glass card fields' }, form.fields, err, h('div', { class: 'form-foot' }, btn, h('span', { class: 'sub' }, 'Memakai 1 kuota misi. Bisa dibatalkan kapan saja.'))),
    h('p', { class: 'disclaimer' }, DISCLAIMER));
}

function pageNewBusiness() {
  const form = businessForm(), err = h('div');
  const btn = h('button', { class: 'btn press', onclick: () => startMission(form, btn, err) }, 'Mulai riset');
  return layout('biz', header('Business Starter', 'Ceritakan tujuan Anda', 'Kami meriset peluang, memeriksa pemasok, dan menghitung modal Anda.'),
    h('div', { class: 'glass card fields' }, form.fields, err,
      h('div', { class: 'form-foot' }, btn, h('span', { class: 'sub' }, 'Memakai 1 kuota misi. Hasil berupa estimasi dengan asumsi yang dicantumkan.'))));
}

function stepsFrom(events) {
  const order = [], map = {};
  for (const e of events) {
    if (e.type === 'mission_retry') { order.length = 0; for (const k of Object.keys(map)) delete map[k]; continue; }   // a retry starts the steps over
    const t = e.payload && e.payload.task; if (!t) continue;
    if (!map[t]) { map[t] = { key: t, label: e.payload.label, state: 'run' }; order.push(t); }
    if (e.type === 'task_completed') map[t].state = 'done'; else if (e.type === 'task_failed') { map[t].state = 'fail'; map[t].error = e.payload.error; }
  }
  return order.map((k) => map[k]);
}

// Typical seconds per step, measured on real missions; used only for the "time left" estimate.
const STEP_EST = { smart_purchase: { listing: 8, reputation: 1, alternatives: 24, seller: 7, compare: 1, report: 4, validate: 1 },
  business_starter: { plan: 8, market: 40, finance: 1, suppliers: 10, report: 6, validate: 1 } };
const STEP_HELP = { listing: 'AI membaca screenshot atau tautan Anda', reputation: 'Mengecek rating, ulasan, dan label toko', alternatives: 'Mencari toko lain yang menjual produk yang sama',
  seller: 'Mencari jejak penjual di internet', alternatives_2: 'Mencari lagi dengan kata kunci pilihan AI', compare: 'Membandingkan harga dan penjual', report: 'Menulis laporan dengan bahasa sederhana', validate: 'Memeriksa ulang isi laporan',
  plan: 'Memahami tujuan Anda', market: 'Meriset pasar, pesaing, dan harga', finance: 'Menghitung modal dan keuntungan', suppliers: 'Memeriksa pemasok' };
const mmss = (sec) => Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0');
function etaCalc(mm, events) {
  const est = { ...(STEP_EST[mm.type] || {}) };
  if (mm.type === 'smart_purchase' && mm.input && mm.input.url) est.listing += 8;   // reading a marketplace page takes longer
  if (events.some((e) => e.type === 'agent_decision')) est.alternatives += 14;   // the AI agent thinks between steps
  if (events.some((e) => e.payload && e.payload.task === 'alternatives_2')) est.alternatives_2 = 20;   // the agent chose a second search
  const started = {}, finished = {}; let first = null;
  for (const e of events) {
    if (e.type === 'mission_retry' || e.type === 'status_planning') { for (const k of Object.keys(started)) delete started[k]; for (const k of Object.keys(finished)) delete finished[k]; first = null; }
    const at = Date.parse(e.at), t = e.payload && e.payload.task; if (!t) continue;
    if (e.type === 'task_started') { started[t] = at; if (first == null) first = at; } else if (e.type === 'task_completed' || e.type === 'task_failed') finished[t] = at;
  }
  const now = Date.now(), total = Object.values(est).reduce((a, b) => a + b, 0) || 60;
  let done = 0;
  for (const [k, v] of Object.entries(est)) { if (finished[k]) done += v; else if (started[k]) done += Math.min(v * 0.9, Math.max(0, (now - started[k]) / 1000)); }
  const elapsed = first ? Math.max(0, (now - first) / 1000) : 0, left = Math.max(0, total - done);
  return { pct: Math.min(97, Math.round((done / total) * 100)), elapsed, left, slow: elapsed > total * 1.6, typical: '1–2 menit' };
}
function etaBox(get) {
  const bar = h('div', { class: 'eta-fill' }), left = h('strong'), el = h('span', { class: 'sub' }), note = h('div', { class: 'sub' });
  const box = h('div', { class: 'eta', role: 'group', 'aria-label': 'Perkiraan waktu' }, h('div', { class: 'row sb' }, left, el),
    h('div', { class: 'eta-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, bar), note);
  const update = () => {
    const x = get(); if (!x) return;
    bar.style.width = x.pct + '%'; box.querySelector('.eta-bar').setAttribute('aria-valuenow', String(x.pct));
    left.textContent = x.left < 4 ? 'Hampir selesai…' : 'Perkiraan sisa ± ' + (x.left >= 60 ? Math.round(x.left / 60) + ' menit' : Math.max(5, Math.round(x.left / 5) * 5) + ' detik');
    el.textContent = 'Sudah berjalan ' + mmss(x.elapsed);
    note.textContent = x.slow ? 'Sedikit lebih lama dari biasanya. Layanan AI atau pencarian mungkin sedang sibuk; misi tetap berjalan.' : 'Biasanya selesai dalam ' + (x.typical || '30–60 detik') + '.';
  };
  update();
  return { box, update };
}

// ---- AI agent: decision trail and human-in-the-loop actions (Beli dengan cerdas) ----
const TOOL_LABEL = { baca_iklan: 'Membaca iklan', cari_toko_lain: 'Mencari produk yang sama di toko lain', periksa_penjual: 'Memeriksa penjual', selesai: 'Riset dianggap cukup' };
function agentTrail(events, live) {
  const ds = events.filter((e) => e.type === 'agent_decision');
  if (!ds.length) return null;
  const fb = events.some((e) => e.type === 'agent_fallback');
  const list = h('ol', { class: 'agent-log' }, ds.map((e) => {
    const p = e.payload || {}, arg = p.args && (p.args.nama_toko || p.args.kata_kunci);
    return h('li', {}, h('span', { class: 'ic', 'aria-hidden': 'true' }, icon(p.tool === 'selesai' ? 'check' : 'spark', 16)),
      h('div', {}, h('strong', {}, (TOOL_LABEL[p.tool] || p.tool) + (arg ? ': ' + arg : '')), p.reason ? h('div', { class: 'sub' }, 'Alasan AI: ' + p.reason) : null));
  }));
  const body = [h('p', { class: 'sub' }, 'Agen AI memilih sendiri langkah berikutnya (tool calling). Status risiko, harga, dan perbandingan tetap dihitung dengan aturan yang sama untuk setiap misi.'),
    list, fb ? h('p', { class: 'sub' }, 'Agen sempat terganggu; sisa langkah dijalankan dengan urutan standar.') : null];
  if (live) return h('div', { class: 'agent-trail stack sm' }, h('h3', {}, 'Keputusan agen AI'), body);
  return h('details', { class: 'glass card sm agent-trail' }, h('summary', {}, h('strong', {}, 'Cara agen AI mengerjakan misi ini'), h('span', { class: 'sub' }, ' · ' + ds.length + ' keputusan')), body);
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('Pesan disalin. Tempel di chat penjual.'); } catch (e) { toast('Tidak bisa menyalin otomatis; pilih teksnya lalu salin.'); }
}
function actionsCard(mid) {
  const box = h('section', { class: 'glass card stack sm actions-card', 'aria-label': 'Usulan tindakan dari agen' });
  const STATE = { proposed: ['Menunggu keputusan Anda', 'warn'], approved: ['Disetujui', 'ok'], rejected: ['Ditolak', ''], failed: ['Gagal', 'bad'] };
  const result = (a) => {
    if (a.status === 'rejected') return h('p', { class: 'sub' }, 'Tidak dijalankan.');
    if (a.status === 'failed') return h('p', { class: 'err' }, (a.result && a.result.error) || 'Gagal dijalankan.');
    if (a.kind === 'email_summary') return h('p', { class: 'sub' }, icon('mail', 16), ' Terkirim ke ' + ((a.result && a.result.sent_to) || 'email Anda') + '.');
    const url = a.result && a.result.url;
    return h('div', { class: 'row' }, a.kind === 'seller_message' ? h('button', { class: 'btn ghost sm press', onclick: () => copyText(a.preview) }, 'Salin pesan') : null,
      url ? h('a', { class: 'btn sm press', href: url, target: '_blank', rel: 'noopener noreferrer' }, a.kind === 'open_cheaper' ? 'Buka penawaran' : 'Buka halaman iklan', icon('external', 16)) : null);
  };
  const item = (a) => {
    const [label, cls] = STATE[a.status] || [a.status, ''];
    const ok = h('button', { class: 'btn sm press' }, icon('check', 16), a.status === 'failed' ? 'Coba lagi' : 'Setujui'), no = h('button', { class: 'btn ghost sm press' }, 'Tolak');
    const decide = async (decision) => {
      ok.disabled = no.disabled = true;
      try {
        const r = (await api('/missions/' + mid + '/actions/' + a.id, { method: 'POST', json: { decision } })).action;
        if (r.status === 'approved' && r.kind === 'seller_message') copyText(r.preview);
        await draw();
      } catch (e) { toast(e.message, 5000); ok.disabled = no.disabled = false; }
    };
    ok.onclick = () => decide('approve'); no.onclick = () => decide('reject');
    return h('div', { class: 'action-item' }, h('div', { class: 'row sb' }, h('h3', {}, a.title), chip(label, cls)), h('p', {}, a.detail),
      h('p', { class: 'sub' }, 'Alasan agen: ' + a.why), a.preview ? h('pre', { class: 'msg-preview' }, a.preview) : null,
      ['proposed', 'failed'].includes(a.status) ? h('div', { class: 'row' }, ok, a.status === 'proposed' ? no : null) : result(a));
  };
  async function draw() {
    let acts = [];
    try { acts = (await api('/missions/' + mid + '/actions')).actions; } catch (e) { acts = []; }
    if (!acts.length) { box.hidden = true; return; }
    box.hidden = false;
    box.replaceChildren(h('div', { class: 'row sb' }, h('h2', {}, 'Usulan tindakan dari agen'), chip('Butuh persetujuan Anda', 'info')),
      h('p', { class: 'sub' }, 'Agen hanya mengusulkan. Tidak ada yang dijalankan sebelum Anda menekan Setujui, dan Ventra tidak pernah membeli, membayar, atau menghubungi penjual atas nama Anda.'),
      ...acts.map(item));      // replaceChildren does not flatten arrays
  }
  box.hidden = true; draw();
  return box;
}

async function pageMission(id) {
  const m = await api('/missions/' + id);
  const root = h('div', { class: 'stack' });
  // Fixed slots: each one is only rebuilt when its own content changes, so polling never wipes
  // what the user is typing in the question form (or swaps a button out from under a click).
  const slots = { head: h('div', { class: 'slot' }), prog: h('div', { class: 'slot' }), ask: h('div', { class: 'slot' }), rep: h('div', { class: 'slot' }) };
  const sig = {}; let sending = false, lastMM = null, lastEv = [], eta = null;
  clearInterval(S.etaTimer);
  S.etaTimer = setInterval(() => { if (!document.body.contains(root)) return clearInterval(S.etaTimer); if (eta && document.body.contains(eta.box)) eta.update(); }, 1000);
  const printHead = h('div', { class: 'print-head print-only' }, mark(), h('div', {}, h('div', { class: 'ph-brand' }, 'Ventra'), h('div', { class: 'ph-tag' }, 'From Complexity to Clarity.')),
    h('div', { class: 'ph-meta' }, h('div', {}, 'Laporan riset'), h('div', {}, 'Dicetak ' + when(new Date().toISOString()))));
  root.append(printHead, slots.head, slots.prog, slots.ask, slots.rep);
  const put = (k, key, make) => { if (sig[k] === key) return; sig[k] = key; const n = make(); n ? slots[k].replaceChildren(n) : slots[k].replaceChildren(); };
  function askCard(mm) {
    const inputs = {}, err = h('div'), go = h('button', { class: 'btn press', type: 'submit' }, 'Lanjutkan misi');
    const form = h('form', { class: 'fields', onsubmit: async (e) => {
      e.preventDefault(); if (sending) return;
      const j = {}; for (const [k, i] of Object.entries(inputs)) if (i.value.trim()) j[k] = i.value.trim();
      sending = true; go.disabled = true; err.replaceChildren();
      try { await api('/missions/' + id + '/input', { method: 'POST', json: j }); sending = false; await draw(); }
      catch (x) { sending = false; go.disabled = false; err.replaceChildren(errBox(x)); } } },
      mm.question.fields.map((f) => { const money = /harga|biaya|rp|price|cost/i.test(f.name + ' ' + f.label); inputs[f.name] = h('input', { type: 'text', id: 'q_' + f.name, autocomplete: 'off', inputmode: money ? 'numeric' : 'text', placeholder: money ? 'mis. ' + (Q_EXAMPLE[f.name] || '60.000') : '', value: f.value || null }); if (money) moneyInput(inputs[f.name]); return h('div', { class: 'field' }, h('label', { for: 'q_' + f.name }, f.label), inputs[f.name]); }), err, h('div', {}, go));
    return h('div', { class: 'glass card stack sm' }, h('h3', {}, 'Perlu informasi tambahan'), h('p', { class: 'sub' }, mm.question.message), form);
  }
  function retryBtn() {
    const b = h('button', { class: 'btn sm press', onclick: async () => {
      b.disabled = true;
      try { await api('/missions/' + id + '/retry', { method: 'POST' }); clearInterval(S.timer); await draw(); S.timer = setInterval(() => { if (!document.body.contains(root)) return clearInterval(S.timer); draw().catch(() => {}); }, 2500); }
      catch (e) { b.disabled = false; toast(e.message, 5000); }
    } }, icon('refresh', 18), 'Coba lagi');
    return b;
  }
  async function draw() {
    if (sending) return;
    const [mm, ev] = await Promise.all([api('/missions/' + id), api('/missions/' + id + '/events')]);
    if (sending) return;
    const [label, cls] = STATUS[mm.status] || [mm.status, ''];
    const done = ['completed', 'failed', 'cancelled'].includes(mm.status);
    // a cancelled/failed/paused mission has no step 'running' any more
    const steps = stepsFrom(ev.events).map((s) => s.state === 'run' && (done || mm.status === 'waiting_for_input') ? { ...s, state: mm.status === 'waiting_for_input' ? 'wait' : 'stop' } : s);
    lastMM = mm; lastEv = ev.events;
    const active = ['planning', 'running', 'validating'].includes(mm.status);
    put('head', JSON.stringify([mm.status, missionTitle(mm)]), () => h('div', { class: 'stack sm' }, h('div', { class: 'row' }, chip(label, cls), h('span', { class: 'sub' }, (mm.type === 'smart_purchase' ? 'Beli dengan cerdas' : 'Business Starter') + ' · ' + when(mm.created_at))), h('h1', {}, missionTitle(mm))));
    const decisions = ev.events.filter((e) => e.type === 'agent_decision').length;
    const thinking = mm.status === 'running' && mm.type === 'smart_purchase' && decisions > 0 && !steps.some((x) => x.state === 'run');
    put('prog', mm.status === 'completed' ? 'none' : JSON.stringify([mm.status, mm.failure_reason, steps, decisions, thinking]), () => mm.status === 'completed' ? null : h('div', { class: 'glass card stack sm' }, h('h3', {}, 'Progres'),
      active ? (eta = etaBox(() => lastMM && ['planning', 'running', 'validating'].includes(lastMM.status) ? etaCalc(lastMM, lastEv) : null)).box : null,
      steps.length ? h('ul', { class: 'steps', 'aria-live': 'polite' }, steps.map((s) => h('li', {}, h('span', { class: 'dot ' + s.state, 'aria-hidden': 'true' }), h('div', {}, h('div', {}, s.label, h('span', { class: 'sr' }, s.state === 'done' ? ' (selesai)' : s.state === 'fail' ? ' (gagal)' : s.state === 'stop' ? ' (dihentikan)' : s.state === 'wait' ? ' (menunggu data)' : ' (sedang berjalan)'), s.state === 'stop' ? h('span', { class: 'k' }, ' · dihentikan') : null), s.state === 'run' && STEP_HELP[s.key] ? h('div', { class: 'sub' }, STEP_HELP[s.key] + '…') : null, s.error && h('div', { class: 'sub' }, s.error))))) : h('p', { class: 'sub' }, mm.status === 'draft' ? 'Misi belum dijalankan.' : 'Menyiapkan…'),
      thinking ? h('p', { class: 'sub thinking', role: 'status' }, icon('spark', 16), ' Agen AI sedang memutuskan langkah berikutnya…') : null,
      mm.type === 'smart_purchase' ? agentTrail(ev.events, true) : null,
      mm.status === 'failed' && h('div', { class: 'err' }, mm.failure_reason || 'Misi gagal.'),
      mm.status === 'cancelled' && h('div', { class: 'row' }, h('span', { class: 'sub' }, 'Misi ini dibatalkan dan tidak dilanjutkan.'),
        h('a', { class: 'btn ghost sm press', href: mm.type === 'smart_purchase' ? '#/new/smart' : '#/new/business' }, 'Mulai pemeriksaan baru')),
      mm.status === 'failed' && h('div', { class: 'row' }, retryBtn(), h('span', { class: 'sub' }, 'Tidak memakai kuota tambahan. Gangguan layanan AI biasanya hilang dalam beberapa menit.')),
      !done && h('div', { class: 'row' }, h('button', { class: 'btn ghost sm press', onclick: async () => { try { await api('/missions/' + id + '/cancel', { method: 'POST' }); draw(); } catch (e) { toast(e.message); } } }, 'Batalkan misi'), h('span', { class: 'sub' }, mm.status === 'waiting_for_input' ? 'Misi berhenti sejenak dan menunggu jawaban Anda di bawah.' : 'Anda boleh menutup halaman ini; misi tetap berjalan.'))));
    const waiting = mm.status === 'waiting_for_input' && mm.question;
    put('ask', waiting ? JSON.stringify(mm.question) : 'none', () => waiting ? askCard(mm) : null);
    if (mm.status === 'completed' && sig.rep !== 'done') {
      let n; try { const r = await api('/missions/' + id + '/report'); n = renderReport(r.report); sig.rep = 'done'; } catch (e) { n = errBox(e); }
      const extra = mm.type === 'smart_purchase' && sig.rep === 'done' ? [actionsCard(id), agentTrail(ev.events, false)] : [];
      slots.rep.replaceChildren(...[n, ...extra].filter(Boolean));
    }
    if (done) clearInterval(S.timer);
  }
  await draw(); clearInterval(S.timer);
  if (!['completed', 'failed', 'cancelled'].includes(m.status)) S.timer = setInterval(() => { if (!document.body.contains(root)) return clearInterval(S.timer); draw().catch(() => {}); }, 2500);
  return layout('history', root);
}

const SRC = { search_result: 'Hasil pencarian web', user_url: 'Tautan dari Anda', user_screenshot: 'Screenshot dari Anda' };
const TIER = { A_official: 'sumber resmi', B_reputable: 'sumber tepercaya', C_user_generated: 'dari pengguna', D_unverified: 'belum terverifikasi' };
// Report text can contain raw ISO timestamps (e.g. "Terakhir dicek: 2026-12-17T14:06:42.82+00:00"): show local time instead.
const isoToLocal = (t) => String(t).replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})/g, (m) => when(m)).replace(/\b(\d{4,}) IDR\b/g, (m, n) => rp(n));

// Search snippets arrive as raw markdown (#, |, [...], **); show them as readable plain text.
function cleanExcerpt(t) {
  // page junk that search engines copy (image captions, carousel counters, 'undefined' from broken page scripts) is not shown
  let x = String(t).replace(/!\[(?:Image \d+: )?Gambar[^\]]*(?:\]\([^)]*\)|\]|$)/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\b(?:Buka media \d+ di modal|tokopedia-logo|Image \d+:)\s*/gi, ' ').replace(/(?:^|\s)-?(?:undefined|NaN|null|Infinity)(?=\s|$|[\]\/.,])/g, ' ').replace(/\[(?:\.\.\.|…)\]/g, '…').replace(/[#*_`>|]+/g, ' ').replace(/-{3,}/g, ' ').replace(/\s+/g, ' ').trim();
  return x.length > 320 ? x.slice(0, 317).replace(/\s+\S*$/, '') + '…' : x;
}

// Bar chart (revenue vs operating profit per scenario), plain SVG so it also prints.
function scenarioChart(sc) {
  const narrow = window.innerWidth < 600, W = narrow ? 360 : 640, H = narrow ? 250 : 230, padL = 8, padB = 34, top = 26, n = sc.length, gw = (W - padL * 2) / n, bw = Math.min(narrow ? 40 : 54, gw / 3.2);
  const max = Math.max(1, ...sc.map((x) => Math.max(+x.revenue || 0, +x.operating_profit || 0)));
  const y = (v) => top + (H - padB - top) * (1 - Math.max(0, v) / max), short = (v) => v >= 1e6 ? 'Rp' + (v / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt' : 'Rp' + Math.round(v / 1e3) + ' rb';
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Grafik pendapatan dan laba operasi per skenario' });
  g.append(svg('line', { x1: padL, x2: W - padL, y1: H - padB, y2: H - padB, class: 'ch-axis' }));
  sc.forEach((x, i) => {
    const cx = padL + gw * i + gw / 2, rev = +x.revenue || 0, op = +x.operating_profit || 0;
    for (const [v, cls, dx] of [[rev, 'ch-rev', -bw - 3], [op, op < 0 ? 'ch-loss' : 'ch-op', 3]]) {
      const yy = y(Math.abs(v)), hh = Math.max(2, H - padB - yy), t = svg('text', { x: cx + dx + bw / 2, y: yy - 7, class: 'ch-val', 'text-anchor': 'middle' });
      t.textContent = (v < 0 ? '−' : '') + short(Math.abs(v));
      g.append(svg('rect', { x: cx + dx, y: yy, width: bw, height: hh, rx: 6, class: cls }), t);
    }
    const lb = svg('text', { x: cx, y: H - 12, class: 'ch-lbl', 'text-anchor': 'middle' }); lb.textContent = x.name; g.append(lb);
  });
  return h('figure', { class: 'chartbox' }, g, h('figcaption', { class: 'row' }, h('span', { class: 'lg rev' }, 'Pendapatan'), h('span', { class: 'lg op' }, 'Laba operasi')));
}
/* ---------- Smart Purchase: plain-language report (layout_version 2) ---------- */
const VERDICT_ICON = { lower_risk: 'check', caution: 'warn', high_risk: 'alert', insufficient_information: 'clock' };
const FACT_CLS = { verified: 'ok', unverified: 'warn', user_provided: 'warn', not_found: '' };
const RULES_PLAIN = [
  ['RISIKO TINGGI', 'ada laporan masalah serius (mis. barang tidak dikirim) dari minimal 2 sumber berbeda, atau 3 tanda bahaya sedang sekaligus.'],
  ['INFORMASI BELUM CUKUP', 'penjual tidak bisa dipastikan identitasnya, atau jejaknya di internet kurang dari 2 sumber.'],
  ['WASPADA', 'ada tanda bahaya, 2 atau lebih tanda kecil sekaligus, pembayaran belum jelas terlindungi, atau harga belum bisa dibandingkan.'],
  ['RISIKO LEBIH RENDAH', 'semua syarat di atas tidak berlaku: identitas jelas, ada di beberapa sumber, pembayaran terlindungi, harga wajar.'],
];
function diffText(x) { const pct = Math.abs(x.diff_pct).toLocaleString('id-ID', { maximumFractionDigits: 1 }); return x.diff_sign === '-' ? 'Hemat ' + rp(x.diff_rp) + ' (−' + pct + '%)' : '+' + rp(x.diff_rp) + ' (+' + pct + '%)'; }
function altCard(x, premium) {
  const list = (title, items, cls) => items && items.length ? h('div', { class: 'alt-list ' + cls }, h('div', { class: 'k' }, title), h('ul', {}, items.map((t) => h('li', {}, t)))) : null;
  return h('article', { class: 'alt-card' },
    h('div', { class: 'row sb' }, h('h4', {}, x.merchant), h('span', { class: 'row nowrap' }, x.platform ? chip(x.platform) : null, x.label_text ? chip(x.label_text, 'info') : null)),
    h('div', { class: 'alt-price' }, rp(x.total_cost)), h('div', { class: 'diff ' + (x.diff_sign === '-' ? 'save' : 'more') }, diffText(x)),
    x.match_class === 'equivalent' ? h('div', { class: 'sub' }, 'Produk setara, bukan sama persis') : null,
    list('Yang lebih baik', x.advantages, 'good'), premium ? list('Apa yang Anda dapat dengan selisih harga ini', x.you_get, 'good') : null, list('Kekurangan', x.drawbacks, 'bad'),
    x.reason ? h('p', { class: 'sub' }, h('strong', {}, 'Kenapa layak dipertimbangkan: '), x.reason) : null,
    (x.notes || []).length ? h('p', { class: 'sub' }, 'Catatan: ' + x.notes.join('; ')) : null,
    h('div', { class: 'row sb' }, h('span', { class: 'k' }, 'Harga tertulis di sumber; cek lagi sebelum membeli'), x.url && safeUrl(x.url) ? h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, 'Lihat di ' + (x.platform || 'toko'), h('span', { class: 'sr' }, ' (membuka situs lain)')) : null));
}
function otherCard(x) {
  const facts = [x.rating != null ? 'Rating ' + String(x.rating).replace('.', ',') + (x.rating_count ? ' dari ' + Number(x.rating_count).toLocaleString('id-ID') + ' penilaian' : '') : null,
    x.sold ? Number(x.sold).toLocaleString('id-ID') + '+ terjual' : null, x.match_class === 'equivalent' ? 'Produk setara, bukan sama persis' : null].filter(Boolean);
  return h('article', { class: 'alt-card' },
    h('div', { class: 'row sb' }, h('h4', {}, x.merchant), h('span', { class: 'row nowrap' }, x.platform ? chip(x.platform) : null, x.label_text ? chip(x.label_text, 'info') : null)),
    h('div', { class: 'alt-price' }, rp(x.total_cost)), facts.length ? h('ul', {}, facts.map((t) => h('li', {}, t))) : null,
    x.risk_status === 'caution' ? h('p', { class: 'sub' }, chip('Waspada', 'warn'), ' Ada hal yang perlu dicek pada penjual ini.') : null,
    h('div', { class: 'row sb' }, h('span', { class: 'k' }, 'Harga tertulis di sumber; cek lagi sebelum membeli'), x.url && safeUrl(x.url) ? h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, 'Lihat di ' + (x.platform || 'toko'), h('span', { class: 'sr' }, ' (membuka situs lain)')) : null));
}

function marketBox(m, price) {
  if (!m) return null;
  const ratio = price && Number(m.median) > 0 ? Number(price) / Number(m.median) : null;
  const cmp = ratio == null ? null : ratio >= 2.5 ? 'Harga yang Anda cek sekitar ' + Math.round(ratio) + ' kali harga tengah ini. Pastikan harga final ke penjual sebelum membayar.'
    : ratio <= 0.5 ? 'Harga yang Anda cek jauh di bawah harga tengah ini. Hati-hati dengan harga yang terlalu murah.'
    : 'Harga yang Anda cek masih dalam kisaran wajar untuk produk sejenis.';
  return h('div', { class: 'market stack xs' }, h('h3', {}, 'Harga umum produk sejenis'),
    h('p', {}, 'Untuk "' + m.query + '" (merek apa saja), harga di toko online Indonesia berkisar ' + rp(m.low) + ' sampai ' + rp(m.high) + ', dengan harga tengah ' + rp(m.median) + ' (dari ' + m.count + ' contoh).'),
    cmp ? h('p', { class: ratio >= 2.5 || ratio <= 0.5 ? 'warn-text' : 'sub' }, cmp) : null,
    (m.examples || []).length ? h('ul', { class: 'mex' }, m.examples.map((x) => h('li', {}, safeUrl(x.url) ? h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, x.name) : x.name, ' · ', h('strong', {}, rp(x.price)), x.platform ? h('span', { class: 'k' }, ' · ' + x.platform) : null))) : null,
    h('p', { class: 'k' }, 'Ini hanya gambaran harga pasar, bukan rekomendasi toko.'));
}

function renderSmartSimple(r) {
  const s = r.simple, c = r.comparison || { cheaper: [], premium: [], notes: [], max_premium_pct: 30 }, st = s.status, P = s.product || {};
  const out = [];
  out.push(h('section', { class: 'glass card verdict v-' + st, 'aria-labelledby': 'vh' },
    h('div', { class: 'verdict-top' }, h('span', { class: 'vicon', 'aria-hidden': 'true' }, icon(VERDICT_ICON[st] || 'shield', 30)),
      h('div', { class: 'stack xs' }, chip(s.label, RISK[st]), h('h2', { id: 'vh' }, s.headline))),
    h('p', { class: 'lead' }, s.meaning),
    h('dl', { class: 'pmeta' }, h('div', {}, h('dt', {}, 'Produk'), h('dd', {}, P.name || '-')), h('div', {}, h('dt', {}, 'Harga'), h('dd', {}, P.price ? rp(P.price) : 'Belum diketahui')),
      h('div', {}, h('dt', {}, 'Penjual'), h('dd', {}, P.seller || 'Tidak diketahui')), h('div', {}, h('dt', {}, 'Sumber'), h('dd', {}, P.source || '-'))),
    r.summary ? h('details', { class: 'mini' }, h('summary', {}, 'Ringkasan dari AI'), h('p', {}, r.summary)) : null,
    h('details', { class: 'mini' }, h('summary', {}, 'Bagaimana kategori ini ditentukan?'), h('p', { class: 'sub' }, 'Kategori dihitung oleh aturan tetap, bukan opini AI. Aturannya dibaca dari atas:'),
      h('ol', { class: 'rules' }, RULES_PLAIN.map(([k, v]) => h('li', {}, h('strong', {}, k), ': ', v))),
      (s.reasons || []).length ? h('p', { class: 'sub' }, 'Untuk penjual ini: ' + s.reasons.join('; ') + '.') : null)));
  const ftd = (lbl, v) => h('td', { 'data-label': lbl }, v);
  out.push(h('section', { class: 'glass card stack sm', 'aria-labelledby': 'fh' }, h('h2', { id: 'fh' }, 'Data toko dan produk'),
    h('p', { class: 'sub' }, 'Hijau = terbaca langsung dari halaman toko. Kuning = dari screenshot atau isian Anda, belum dicek.'),
    P.from_search ? h('div', { class: 'note-box' }, h('p', {}, h('strong', {}, (P.platform || 'Situs ini') + ' menutup halaman produknya dari pembacaan otomatis.'),
      ' Agen AI sudah mencari data iklan ini lewat mesin pencari, tetapi rating, jumlah terjual, dan label toko biasanya hanya tampil di halaman aslinya. VENTRA tidak menembus perlindungan situs dan tidak meminta akun Anda.'),
      h('p', { class: 'sub' }, 'Opsional: kalau ingin penilaian toko yang lengkap, mulai pemeriksaan baru dengan screenshot halaman produk (yang memperlihatkan harga, rating, dan jumlah terjual).'),
      h('a', { class: 'btn ghost sm press', href: '#/new/smart' }, 'Cek ulang dengan screenshot')) : null,
    h('table', { class: 't stackable facts' }, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Data'), h('th', { scope: 'col' }, 'Nilai'), h('th', { scope: 'col' }, 'Keterangan'))),
      h('tbody', {}, s.facts.map((f) => h('tr', { class: f.status === 'not_found' ? 'nf-row' : null }, ftd('Data', f.label), ftd('Nilai', f.value), ftd('Keterangan', chip((f.status === 'verified' ? '✓ ' : f.status === 'not_found' ? '– ' : '! ') + f.status_text, FACT_CLS[f.status]))))))));
  const bullets = (items, ic, cls, empty) => items.length ? h('ul', { class: 'blist ' + cls }, items.map((t) => h('li', {}, h('span', { class: 'bi', 'aria-hidden': 'true' }, icon(ic, 16)), h('span', {}, t)))) : h('p', { class: 'sub' }, empty);
  out.push(h('div', { class: 'two' },
    h('section', { class: 'glass card stack sm', 'aria-labelledby': 'gh' }, h('h2', { id: 'gh' }, 'Sinyal positif'), bullets(s.good, 'check', 'good', 'Belum ada sinyal positif yang bisa dipastikan dari sumber.')),
    h('section', { class: 'glass card stack sm', 'aria-labelledby': 'wh' }, h('h2', { id: 'wh' }, 'Yang perlu diwaspadai'), bullets(s.watch, 'warn', 'bad', 'Tidak ditemukan hal yang perlu diwaspadai di sumber yang kami periksa.'))));
  const group = (title, sub, rows, premium, empty) => h('div', { class: 'alt-group stack sm' }, h('h3', {}, title), h('p', { class: 'sub' }, sub),
    rows.length ? h('div', { class: 'alts' }, rows.map((x) => altCard(x, premium))) : h('p', { class: 'empty-note' }, empty));
  const noteFor = (kw) => (c.notes || []).find((n) => n.includes(kw)) || 'Belum ditemukan.';
  out.push(h('section', { class: 'glass card stack', 'aria-labelledby': 'ah' }, h('h2', { id: 'ah' }, 'Pilihan lain yang bisa dipertimbangkan'),
    s.searched_for ? h('p', { class: 'sub' }, 'Kami mencari "' + s.searched_for + '" di toko online Indonesia.' + (s.ignored_results ? ' ' + s.ignored_results + ' hasil diabaikan (' + (s.ignored_reasons || []).join('; ') + ').' : '')) : null,
    marketBox(s.market, P.price),
    (c.others || []).length ? h('div', { class: 'alt-group stack sm' }, h('h3', {}, 'Toko lain yang menjual produk ini'),
      h('p', { class: 'sub' }, 'Harga penawaran yang Anda cek belum diketahui, jadi toko lain diurutkan dari harga termurah.'),
      h('div', { class: 'alts' }, c.others.map(otherCard))) : null,
    group('Lebih murah, penjual sebanding', 'Produk sama, harga total lebih rendah, dan penilaian penjualnya tidak lebih buruk.', c.cheaper || [], false, noteFor('lebih murah')),
    group('Lebih mahal, indikator kualitas lebih kuat', 'Selisih harga paling banyak ' + c.max_premium_pct + '% dan unggul pada minimal 2 hal yang terverifikasi.', c.premium || [], true, noteFor('lebih mahal')),
    h('p', { class: 'k' }, 'Batas selisih harga: ' + c.max_premium_pct + '%. Harga belum termasuk ongkir bila tidak tertulis.')));
  out.push(h('section', { class: 'glass card stack sm', 'aria-labelledby': 'th' }, h('h2', { id: 'th' }, 'Saran sebelum membayar'),
    h('ul', { class: 'checklist' }, s.tips.map((t) => h('li', {}, h('span', { class: 'bi', 'aria-hidden': 'true' }, icon('check', 16)), h('span', {}, t))))));
  return out;
}

function renderReport(r, opts = {}) {
  if (r.type === 'smart_purchase' && r.simple) return renderReportV2(r, opts);
  const out = [];
  if (!opts.techOnly) out.push(h('div', { class: 'glass card stack sm' }, h('h2', {}, 'Ringkasan'), h('p', {}, r.summary)));
  if (r.type === 'smart_purchase') {
    out.push(h('div', { class: 'glass card stack sm' }, h('div', { class: 'row sb' }, h('h2', {}, 'Penawaran awal'), chip(r.risk.label, RISK[r.risk.status])), h('p', { class: 'sub' }, 'Dasar penilaian: ' + (r.risk.reasons || []).join('; ')),
      (r.risk.indicators || []).length ? h('ul', {}, r.risk.indicators.map((i) => h('li', {}, i.label + ' (tingkat ' + (SEV[i.severity] || i.severity) + ', ' + i.independent_sources + ' sumber)'))) : null));
    out.push(h('h2', {}, 'Perbandingan penawaran'));
    out.push(h('div', { class: 'offers' }, r.offers.map((o) => h('div', { class: 'glass offer' + (o.is_best ? ' best' : '') },
      h('div', { class: 'row' }, o.is_best && chip('Pilihan terbaik', 'info'), o.is_original && chip('Penawaran awal'), !o.eligible && chip('Tidak layak', 'bad')),
      h('h3', {}, o.merchant), h('div', { class: 'price' }, rp(o.total_cost)), h('div', { class: 'sub' }, o.is_minimum_estimate ? 'Estimasi minimum (ongkir/biaya belum diketahui)' : 'Harga + ongkir'),
      h('div', { class: 'row' }, chip(o.risk_label, RISK[o.risk_status]), !o.is_original && chip(MATCH[o.match_class] || o.match_class)),
      o.ineligible_reasons.length ? h('p', { class: 'sub' }, o.ineligible_reasons.join(', ')) : null, o.differing.length ? h('p', { class: 'sub' }, 'Beda: ' + o.differing.map((a) => ATTR[a] || a).join(', ')) : null,
      o.unknown.length ? h('p', { class: 'sub' }, 'Belum diketahui: ' + o.unknown.map((a) => ATTR[a] || a).join(', ')) : null, o.url && safeUrl(o.url) ? h('a', { href: o.url, target: '_blank', rel: 'noopener noreferrer' }, 'Buka sumber') : null))));
    if ((r.seller_claims || []).length) out.push(h('div', { class: 'glass card sm' }, h('strong', {}, 'Klaim penjual (tidak diverifikasi)'), h('ul', {}, r.seller_claims.map((c) => h('li', {}, '“' + c + '”')))));
  } else {
    const cols = ['Skenario', 'Harga jual', 'Terjual', 'Pendapatan', 'Margin kotor', 'Laba operasi', 'Titik impas'];
    const td = (i, v) => h('td', { 'data-label': cols[i] }, v);
    out.push(h('div', { class: 'glass card stack sm' }, h('h2', {}, 'Skenario keuangan (estimasi)'), r.scenarios.length ? h('div', { class: 'overflow' }, h('table', { class: 't stackable' }, h('thead', {}, h('tr', {}, cols.map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, r.scenarios.map((s) => h('tr', {}, td(0, s.name), td(1, rp(s.selling_price)), td(2, s.units_sold), td(3, rp(s.revenue)), td(4, s.gross_margin_pct + '%'), td(5, rp(s.operating_profit)), td(6, s.break_even_units != null ? s.break_even_units + ' unit' : s.break_even_note ? 'Belum dihitung*' : 'Tidak tercapai')))))) : h('p', { class: 'sub' }, 'Skenario tidak dapat dihitung.'),
      r.scenarios.length ? scenarioChart(r.scenarios) : null,
      r.scenarios.some((x) => x.break_even_note) ? h('p', { class: 'sub' }, '* Titik impas belum dihitung karena biaya tetap per bulan (sewa, gaji, langganan) belum diisi. Tanpa biaya tetap, setiap unit yang terjual langsung untung.') : null,
      h('p', { class: 'sub' }, 'Laba operasi bukan laba bersih (belum termasuk pajak). Lihat asumsi di bagian 11.')));
  }
  const secs = r.sections.map((s) => h('details', { class: 'sec', open: s.n <= 3 }, h('summary', {}, s.n + '. ' + s.title),
    s.claims.map((c) => h('div', { class: 'claim' }, h('div', {}, isoToLocal(c.text)), h('div', { class: 'k' }, KIND[c.kind] || c.kind, c.evidence_ids && c.evidence_ids.length ? ' · bukti: ' + c.evidence_ids.join(', ') : '')))));
  const allBtn = h('button', { type: 'button', class: 'btn ghost sm press no-print', onclick: () => { const open = !secs.every((d) => d.open); secs.forEach((d) => { d.open = open; }); allBtn.textContent = open ? 'Tutup semua' : 'Buka semua'; } }, 'Buka semua');
  out.push(h('div', { class: 'glass card' }, h('div', { class: 'row sb' }, h('h2', {}, 'Laporan lengkap'), allBtn), secs));
  out.push(h('div', { class: 'glass card stack sm' }, h('h2', {}, 'Sumber (' + r.evidence.length + ')'), r.evidence.length ? r.evidence.map((e) => h('div', { class: 'claim' }, h('div', {}, h('strong', {}, e.evidence_id + ' '), e.source_url && safeUrl(e.source_url) ? h('a', { href: e.source_url, target: '_blank', rel: 'noopener noreferrer' }, e.title || e.source_url) : (e.title || e.source_type)),
    h('div', { class: 'k' }, (SRC[e.source_type] || e.source_type) + ' · ' + (TIER[e.reliability_tier] || e.reliability_tier) + ' · dicek ' + when(e.retrieved_at)), e.excerpt ? h('div', { class: 'sub excerpt' }, cleanExcerpt(e.excerpt)) : null)) : h('p', { class: 'sub' }, 'Tidak ada sumber.')));
  if (opts.techOnly) return h('div', { class: 'stack' }, out);
  if (opts.sample) {
    out.push(h('p', { class: 'disclaimer' }, r.disclaimer), h('div', { class: 'glass card stack sm center' }, h('h2', {}, 'Siap membuat laporan Anda sendiri?'), h('p', { class: 'sub' }, 'Gratis 5 misi per bulan. Ceritakan tujuan Anda dalam beberapa kalimat.'),
      h('div', { class: 'row c' }, h('a', { class: 'btn press', href: S.user ? '#/new/business' : '#/register' }, 'Coba gratis', icon('arrow', 18)), h('a', { class: 'btn ghost press', href: '#/pricing' }, 'Lihat harga'))));
    return h('div', { class: 'stack' }, out);
  }
  out.push(h('p', { class: 'disclaimer' }, r.disclaimer), h('div', { class: 'row no-print' }, h('a', { class: 'btn press', href: '#/dashboard' }, 'Kembali ke beranda'), S.user && S.user.is_guest
    ? h('span', { class: 'sub' }, icon('lock', 16), ' Ekspor PDF hanya untuk akun terdaftar. ', guestSignup('Daftar gratis'))
    : h('button', { class: 'btn ghost press', onclick: () => window.print() }, icon('print', 18), 'Cetak / simpan PDF')));
  return h('div', { class: 'stack' }, out);
}

function renderReportV2(r, opts) {
  const tech = renderReport({ ...r, simple: null }, { ...opts, techOnly: true });
  const techBox = h('details', { class: 'glass card tech' }, h('summary', {}, h('span', {}, 'Detail teknis'), h('span', { class: 'sub' }, ' · semua penawaran, perhitungan, dan ' + r.evidence.length + ' sumber')), tech);
  const out = [...renderSmartSimple(r), techBox, h('p', { class: 'disclaimer' }, r.disclaimer)];
  if (opts.sample) return h('div', { class: 'stack' }, out);
  out.push(h('div', { class: 'row no-print' }, h('a', { class: 'btn press', href: '#/new/smart' }, icon('refresh', 18), 'Periksa tautan lain'), h('a', { class: 'btn ghost press', href: '#/dashboard' }, 'Kembali ke beranda'),
    S.user && S.user.is_guest ? h('span', { class: 'sub' }, icon('lock', 16), ' Ekspor PDF hanya untuk akun terdaftar. ', guestSignup('Daftar gratis'))
      : h('button', { class: 'btn ghost press', onclick: () => { document.querySelectorAll('details.tech, details.sec').forEach((d) => { d.open = true; }); window.print(); } }, icon('print', 18), 'Cetak / simpan PDF')));
  return h('div', { class: 'stack' }, out);
}

async function pageHistory() {
  const ms = (await api('/missions')).missions, sel = h('select', { class: 'sel', id: 'f', 'aria-label': 'Filter status' }, h('option', { value: '' }, 'Semua status'), Object.entries(STATUS).map(([k, v]) => h('option', { value: k }, v[0])));
  const box = h('div'); const draw = () => box.replaceChildren(missionList(ms.filter((m) => !sel.value || m.status === sel.value), !!sel.value && ms.length > 0));
  sel.addEventListener('change', draw); draw();
  return layout('history', header(null, 'Riwayat misi', 'Semua misi Anda, lengkap dengan statusnya.'), h('div', { class: 'field' }, sel), h('div', { class: 'glass card sm' }, box));
}

function pagePricing() {
  const ck = (soon) => h('span', { class: 'ck' + (soon ? ' soon' : '') }, icon(soon ? 'clock' : 'check', 14));
  const feats = (list) => h('ul', { class: 'feat' }, list.map((t) => { const soon = t.endsWith('*'); return h('li', { class: soon ? 'is-soon' : null }, ck(soon), soon ? [t.slice(0, -1), h('span', { class: 'soon-tag' }, 'segera')] : t); }));
  const cur = S.user && !S.user.is_guest ? S.user.plan : null;
  const cta = (plan, label, cls) => cur === plan ? h('button', { class: 'btn block ' + (cls || ''), disabled: true }, 'Paket Anda saat ini')
    : plan === 'free' ? h('a', { class: 'btn block press ' + (cls || ''), href: S.user ? '#/dashboard' : '#/register' }, label)
    : h('button', { class: 'btn block press ' + (cls || ''), onclick: () => toast('Pembayaran online segera hadir. Untuk sementara, hubungi admin Ventra untuk mengaktifkan paket ' + (plan === 'pro' ? 'Pro' : 'Tim') + '.', 5000) }, label);
  return layout('pricing', h('div', { class: 'stack sm center-h' }, h('div', {}, h('span', { class: 'eyebrow' }, 'Harga')), h('h1', {}, 'Pilih paket Anda'), h('p', { class: 'sub' }, 'Mulai gratis, upgrade kapan saja. Harga dalam Rupiah per bulan, sudah termasuk pajak.')),
    h('div', { class: 'plans' },
      h('div', { class: 'glass plan' }, h('h3', {}, 'Free'), h('div', { class: 'price' }, 'Rp0', h('span', { class: 'per' }, ' /bulan')), h('p', { class: 'sub' }, 'Untuk mencoba Ventra.'), cta('free', 'Mulai gratis', 'ghost'),
        feats(['5 misi per bulan', 'Business Starter & Smart Purchase', 'Laporan lengkap dengan sumber', 'Hitungan modal, margin & titik impas', 'Ekspor PDF ber-watermark'])),
      h('div', { class: 'glass plan pop' }, h('div', { class: 'row sb' }, h('h3', {}, 'Pro'), chip('Paling populer', 'info')), h('div', { class: 'price' }, 'Rp50.000', h('span', { class: 'per' }, ' /bulan')), h('p', { class: 'sub' }, 'Untuk pelaku usaha dan pembeli aktif.'), cta('pro', 'Pilih Pro'),
        feats(['50 misi per bulan (10× Free)', 'Semua fitur Free', 'Riset lebih dalam & lebih banyak sumber*', 'Prioritas antrean saat layanan AI sibuk*', 'Riwayat laporan tanpa batas', 'Dukungan lewat email'])),
      h('div', { class: 'glass plan team' }, h('div', { class: 'row sb' }, h('h3', {}, 'Tim'), chip('Hemat', 'ok')), h('div', { class: 'price' }, 'Rp100.000', h('span', { class: 'per' }, ' /bulan')), h('p', { class: 'sub' }, 'Untuk UMKM, komunitas & tim kecil — hingga 5 anggota.'), cta('team', 'Pilih Tim', 'ghost'),
        feats(['200 misi per bulan untuk tim (4× Pro)', 'Hingga 5 anggota, cukup Rp20.000/orang', 'Semua fitur Pro', 'Ruang kerja & laporan bersama*', 'Peran anggota: pemilik, editor, pembaca*', 'Laporan PDF dengan logo tim*', 'Ekspor data CSV', 'Dukungan prioritas (balasan < 24 jam)']))),
    h('p', { class: 'disclaimer' }, 'Fitur bertanda "segera" sedang dikembangkan dan akan otomatis aktif untuk paket terkait. Batas misi dihitung oleh server. Pembayaran online belum diaktifkan.'));
}

const PLAN_NAME = { free: 'FREE', pro: 'PRO', team: 'TIM', tamu: 'TAMU' };
async function pageSettings() {
  const sub = await api('/subscription'), u = S.user, err = h('div');
  const seg = h('div', { class: 'seg three', role: 'radiogroup', 'aria-label': 'Tema' }, h('i', { class: 'thumb' }));
  const btns = THEMES.map((t) => h('button', { type: 'button', role: 'radio', onclick: () => { setTheme(t); paintSeg(); } }, THEME_LABEL[t]));
  function paintSeg() { const i = THEMES.indexOf(themeNow()); seg.classList.toggle('p1', i === 1); seg.classList.toggle('p2', i === 2); btns.forEach((b, j) => { b.classList.toggle('on', i === j); b.setAttribute('aria-checked', String(i === j)); }); }
  seg.append(...btns); paintSeg();
  // profile
  const nm = h('input', { type: 'text', id: 'set-nm', maxlength: 80, autocomplete: 'name', value: u.name || '', placeholder: 'Nama Anda' });
  const nmErr = h('div', { 'aria-live': 'polite' }), nmGo = h('button', { class: 'btn sm press', type: 'submit' }, 'Simpan nama');
  const profile = h('form', { class: 'fields', onsubmit: async (e) => {
    e.preventDefault(); nmErr.replaceChildren(); nmGo.disabled = true;
    try { const r = await api('/account/profile', { method: 'PATCH', json: { name: nm.value } }); S.user = r.user; toast('Nama diperbarui.'); } catch (x) { nmErr.replaceChildren(errBox(x)); }
    nmGo.disabled = false;
  } }, h('div', { class: 'field' }, h('label', { for: 'set-nm' }, 'Nama tampilan'), h('div', { class: 'row nowrap' }, nm, nmGo)), nmErr);
  // password
  let pwCard = null;
  if (!u.is_guest) {
    const cur = h('input', { type: 'password', id: 'pw-cur', autocomplete: 'current-password', placeholder: 'Kata sandi saat ini' });
    const nw = h('input', { type: 'password', id: 'pw-new', autocomplete: 'new-password', minlength: 8, required: true, placeholder: 'Minimal 8 karakter' });
    const e1 = eyeToggle(cur), e2 = eyeToggle(nw), meter = pwMeter(nw), pErr = h('div', { 'aria-live': 'polite' }), pGo = h('button', { class: 'btn sm press', type: 'submit' }, 'Ganti kata sandi');
    pwCard = h('div', { class: 'glass card stack sm' }, h('h3', {}, 'Keamanan'),
      h('p', { class: 'sub' }, 'Setelah kata sandi diganti, perangkat lain otomatis dikeluarkan. Lupa kata sandi lama? ', h('button', { type: 'button', class: 'linkbtn', onclick: async () => { try { await api('/auth/forgot', { method: 'POST', json: { email: u.email } }); toast('Link atur ulang dikirim ke ' + u.email + '.', 4000); } catch (x) { toast(x.message, 4000); } } }, 'Kirim link atur ulang'), '.'),
      h('form', { class: 'fields', onsubmit: async (e) => {
        e.preventDefault(); pErr.replaceChildren(); e1.hide(); e2.hide(); pGo.disabled = true;
        try { await api('/account/password', { method: 'POST', json: { current: cur.value, new: nw.value } }); cur.value = nw.value = ''; nw.dispatchEvent(new Event('input')); toast('Kata sandi diganti. Perangkat lain sudah dikeluarkan.', 4000); }
        catch (x) { pErr.replaceChildren(errBox(x)); }
        pGo.disabled = false;
      } }, h('div', { class: 'field' }, h('label', { for: 'pw-cur' }, 'Kata sandi saat ini'), h('div', { class: 'inp has-eye' }, icon('lock', 20), cur, e1)),
        h('div', { class: 'field' }, h('label', { for: 'pw-new' }, 'Kata sandi baru'), h('div', { class: 'inp has-eye' }, icon('lock', 20), nw, e2)), meter, h('div', {}, pGo), pErr));
  }
  // delete account
  const conf = h('input', { type: 'text', id: 'del-conf', autocomplete: 'off', placeholder: u.email || '', 'aria-label': 'Ketik email Anda untuk konfirmasi' });
  const dErr = h('div', { 'aria-live': 'polite' });
  const del = h('button', { class: 'btn danger press', disabled: !u.is_guest, onclick: async () => {
    if (!confirm('Hapus akun ini selamanya? Semua misi, laporan, dan screenshot ikut terhapus.')) return;
    del.disabled = true;
    try { await api('/account', { method: 'DELETE', json: { confirm: conf.value } }); S.user = null; toast('Akun Anda sudah dihapus.', 4000); location.hash = '#/'; }
    catch (x) { dErr.replaceChildren(errBox(x)); del.disabled = false; }
  } }, 'Hapus akun saya');
  conf.addEventListener('input', () => { del.disabled = conf.value.trim().toLowerCase() !== (u.email || '').toLowerCase(); });
  const delAllowed = !u.is_admin;
  return layout('settings', header(null, 'Pengaturan', 'Profil, keamanan, tampilan, dan data Anda.'),
    h('div', { class: 'glass card stack sm' }, h('div', { class: 'row sb' }, h('h3', {}, 'Profil'), chip(PLAN_NAME[sub.plan] || sub.plan.toUpperCase(), 'info')),
      h('p', { class: 'sub' }, u.is_guest ? 'Akun tamu' : h('span', {}, 'Email: ', h('strong', {}, u.email))),
      profile,
      h('p', { class: 'sub' }, 'Misi terpakai ' + (sub.guest ? '' : 'bulan ini') + ': ' + sub.used + ' dari ' + sub.limit + '. ', h('a', { href: '#/pricing' }, 'Lihat paket')),
      h('div', {}, h('button', { class: 'btn ghost sm press', onclick: logout }, icon('logout', 16), 'Keluar'))),
    pwCard,
    h('div', { class: 'glass card stack sm' }, h('h3', {}, 'Tampilan'), h('p', { class: 'sub' }, 'Pilih tema. "Otomatis" mengikuti pengaturan perangkat Anda.'), seg),
    h('div', { class: 'glass card stack sm' }, h('h3', {}, 'Data Anda'), h('p', { class: 'sub' }, 'Screenshot yang diunggah disimpan privat di server ini dan dihapus otomatis setelah masa retensi. Anda bisa menghapus semua misi dan laporan sekarang; akun tetap ada.'), err,
      h('div', {}, h('button', { class: 'btn ghost press', onclick: async () => { if (!confirm('Hapus semua misi, laporan, dan screenshot Anda? Tindakan ini tidak bisa dibatalkan.')) return; try { await api('/account/data', { method: 'DELETE' }); toast('Data dihapus'); location.hash = '#/dashboard'; } catch (e) { err.replaceChildren(errBox(e)); } } }, 'Hapus semua data saya'))),
    h('div', { class: 'glass card stack sm adanger' }, h('h3', {}, 'Hapus akun'),
      !delAllowed ? h('p', { class: 'sub' }, 'Akun admin tidak bisa dihapus dari sini.')
        : u.is_guest ? [h('p', { class: 'sub' }, 'Menghapus akun tamu ini beserta misinya.'), h('div', {}, del), dErr]
        : [h('p', { class: 'sub' }, 'Akun, misi, laporan, dan screenshot Anda dihapus permanen. Ketik ', h('strong', {}, u.email), ' untuk konfirmasi.'), conf, h('div', {}, del), dErr]),
    h('p', { class: 'sub center' }, h('a', { href: '#/privasi' }, 'Kebijakan privasi'), ' · ', h('a', { href: '#/syarat' }, 'Syarat penggunaan')));
}

/* ---------- router ---------- */
async function boot() { if (S.booted) return; try { S.user = (await api('/auth/session')).user; } catch (e) { S.user = null; } S.booted = true; }
/* ---------- admin (only for accounts with role=admin; the server enforces this too) ---------- */
const ACT = {
  'auth.register': ['Daftar akun', ''], 'auth.login': ['Masuk', ''], 'auth.login_failed': ['Gagal masuk', 'warn'], 'auth.login_blocked': ['Diblokir: terlalu banyak percobaan', 'bad'],
  'mission.action_approved': ['Menyetujui usulan agen', 'ok'], 'mission.action_rejected': ['Menolak usulan agen', ''], 'mission.action_failed': ['Usulan agen gagal dijalankan', 'warn'],
  'auth.logout': ['Keluar', ''], 'auth.guest': ['Masuk sebagai tamu', ''], 'auth.verified': ['Verifikasi email', 'ok'], 'auth.verify_resent': ['Minta kirim ulang verifikasi', ''],
  'mission.create': ['Membuat misi', 'info'], 'mission.run': ['Menjalankan misi', 'info'], 'mission.cancel': ['Membatalkan misi', ''], 'account.data_deleted': ['Menghapus semua datanya', 'warn'],
  'admin.user_deleted': ['Admin menghapus akun', 'bad'], 'admin.plan_changed': ['Admin mengubah paket', 'info'], 'admin.user_verified': ['Admin memverifikasi manual', 'info'],
  'admin.verify_resent': ['Admin mengirim ulang verifikasi', 'info'], 'admin.sessions_revoked': ['Admin mengeluarkan dari semua sesi', 'warn'], 'admin.mission_cancelled': ['Admin membatalkan misi', 'warn'],
  'admin.role_granted': ['Dijadikan admin (terminal)', 'warn'], 'admin.role_revoked': ['Peran admin dicabut (terminal)', 'warn'], 'email.failed': ['Email gagal terkirim', 'bad'],
  'auth.reset_requested': ['Minta atur ulang sandi', ''], 'auth.password_reset': ['Mengganti kata sandi (link)', 'info'], 'auth.guest_refused': ['Tamu ditolak: sudah ada dari IP ini', 'warn'],
  'mission.retry': ['Menjalankan ulang misi', 'info'], 'admin.reset_sent': ['Admin mengirim link atur ulang sandi', 'info'], 'admin.ip_blocked': ['Admin memblokir IP', 'bad'],
  'admin.ip_unblocked': ['Admin membuka blokir IP', 'info'], 'admin.guests_deleted': ['Admin membersihkan akun tamu', 'warn'], 'admin.test_email': ['Admin mengirim email tes', ''],
  'admin.mission_retried': ['Admin menjalankan ulang misi', 'info'], 'account.name_changed': ['Mengubah nama', ''], 'account.password_changed': ['Mengganti kata sandi', 'info'],
  'account.deleted': ['Menghapus akunnya sendiri', 'bad'],
};
const REASON = { unknown_email: 'email tidak terdaftar', wrong_password: 'kata sandi salah', auth: 'login SMTP ditolak', connection: 'server email tak terjangkau', tls: 'TLS gagal', recipient: 'alamat ditolak', sender: 'pengirim ditolak', smtp: 'galat SMTP' };
const ERRSRC = { email: 'Email', provider: 'Layanan AI / pencarian', fetch: 'Ambil halaman', budget: 'Batas riset', validation: 'Validasi laporan', internal: 'Internal' };
// [route, icon, sidebar label, short label (tab bar), shown in phone tab bar, page title, page subtitle]
const ADMIN_NAV = [
  ['', 'grid', 'Ringkasan', 'Ikhtisar', true, 'Ringkasan', 'Kondisi Ventra hari ini: pengguna, misi, dan error.'],
  ['users', 'user', 'Pengguna', 'User', true, 'Pengguna', 'Cari, saring, verifikasi, ubah paket, atau hapus akun.'],
  ['missions', 'brief', 'Misi', 'Misi', true, 'Misi', 'Pantau semua misi; batalkan atau jalankan ulang yang gagal.'],
  ['logs', 'list', 'Log aktivitas', 'Log', false, 'Log aktivitas', 'Siapa melakukan apa, kapan, dan dari IP mana.'],
  ['errors', 'alert', 'Log error', 'Error', false, 'Log error', 'Kegagalan layanan AI, pencarian, dan email.'],
  ['security', 'ban', 'Keamanan & tamu', 'Aman', true, 'Keamanan & tamu', 'Blokir IP, pantau akun tamu per jaringan, dan bersihkan tamu lama.'],
  ['system', 'server', 'Sistem & email', 'Sistem', true, 'Sistem & email', 'Status layanan AI, pencarian, email (SMTP), dan batas pemakaian.'],
];

function detailText(d) {
  if (!d) return '';
  const out = [];
  if (d.method) out.push('via ' + (d.method === 'email' ? 'email' : d.method[0].toUpperCase() + d.method.slice(1)));
  if (d.reason) out.push(REASON[d.reason] || d.reason);
  if (d.old && d.new) out.push(d.old.toUpperCase() + ' → ' + d.new.toUpperCase());
  if (d.type) out.push(d.type === 'smart_purchase' ? 'Beli dengan cerdas' : 'Business Starter');
  if (d.missions_deleted != null) out.push(d.missions_deleted + ' misi ikut terhapus');
  if (d.sessions != null) out.push(d.sessions + ' sesi diakhiri');
  if (d.kind) out.push(d.kind);
  if (d.ip_address) out.push('IP ' + d.ip_address);
  if (d.count != null) out.push(d.count + ' akun');
  if (d.ok === false) out.push('gagal'); else if (d.ok === true) out.push('terkirim');
  return out.join(' · ');
}
const who = (email, id) => email ? (id ? h('a', { href: '#/admin/user/' + id }, email) : email) : h('span', { class: 'sub' }, '—');
function auditRow(e, compact) {
  const [label, cls] = ACT[e.action] || [e.action, ''];
  const missionLink = e.detail && e.detail.mission ? h('a', { href: '#/admin/mission/' + e.detail.mission }, 'lihat misi') : null;
  return h('div', { class: 'alog' + (compact ? ' compact' : '') },
    h('div', { class: 'alog-main' }, chip(label, cls), h('span', { class: 'alog-who' }, who(e.actor_email, e.actor_id)),
      e.target_email && e.target_email !== e.actor_email ? h('span', { class: 'sub' }, '→ ', who(e.target_email, e.target_id)) : null),
    h('div', { class: 'alog-meta sub' }, when(e.at), detailText(e.detail) ? ' · ' + detailText(e.detail) : '', missionLink ? ' · ' : '', missionLink, !compact && e.ip ? ' · IP ' + e.ip : ''));
}
// Admin pages live in their own shell (own sidebar). On phones the tab bar holds the main sections and this strip
// gives access to all of them.
function adminShell(tab, ...content) {
  const nav = ADMIN_NAV.find((n) => n[0] === tab) || ADMIN_NAV[0];
  const tabs = h('nav', { class: 'atabs', 'aria-label': 'Bagian admin' }, ADMIN_NAV.map(([k, , t]) => h('a', { class: 'tap' + (k === tab ? ' on' : ''), href: '#/admin' + (k ? '/' + k : ''), 'aria-current': k === tab ? 'page' : null }, t)));
  return { admin: true, active: 'a:' + tab, title: 'Admin · ' + nav[5], el: h('div', { class: 'page stack' }, header('Admin', nav[5], nav[6]), tabs, ...content) };
}
const statCard = (n, label, cls) => h('div', { class: 'glass card sm astat ' + (cls || '') }, h('div', { class: 'astat-n' }, String(n)), h('div', { class: 'sub' }, label));
function pager(total, offset, limit, go) {
  if (total <= limit) return null;
  return h('div', { class: 'row sb apager' }, h('span', { class: 'sub' }, (offset + 1) + '–' + Math.min(total, offset + limit) + ' dari ' + total),
    h('div', { class: 'row' }, h('button', { class: 'btn ghost sm press', disabled: offset === 0, onclick: () => go(Math.max(0, offset - limit)) }, 'Sebelumnya'),
      h('button', { class: 'btn ghost sm press', disabled: offset + limit >= total, onclick: () => go(offset + limit) }, 'Berikutnya')));
}
function searchBox(placeholder, value, onSearch) {
  let t = null;
  const inp = h('input', { type: 'text', class: 'asearch', placeholder, value: value || '', 'aria-label': placeholder, oninput: () => { clearTimeout(t); t = setTimeout(() => { S.refocus = '.asearch'; onSearch(inp.value.trim()); }, 350); } });
  return inp;
}

async function adminOverview() {
  const [st, logs, errs] = await Promise.all([api('/admin/stats'), api('/admin/audit'), api('/admin/errors')]);
  const bs = st.by_status || {};
  return adminShell('',
    h('div', { class: 'agrid' }, statCard(st.users, 'User terdaftar'), statCard(st.new_users_today, 'User baru hari ini'), statCard(st.unverified, 'Belum verifikasi email', st.unverified ? 'warn' : ''),
      statCard(st.missions_today, 'Misi dibuat hari ini'), statCard(st.missions_month, 'Misi dijalankan bulan ini'), statCard(st.logins_today, 'Login hari ini'),
      statCard(st.failed_logins_today, 'Login gagal hari ini', st.failed_logins_today ? 'warn' : ''), statCard(st.errors_today, 'Error hari ini', st.errors_today ? 'bad' : ''),
      statCard(st.guests_today || 0, 'Tamu baru hari ini'), statCard(st.blocked_ips || 0, 'IP diblokir', st.blocked_ips ? 'warn' : '')),
    h('div', { class: 'aquick' }, [['#/admin/users?kind=unverified', 'user', 'User belum verifikasi'], ['#/admin/missions?status=failed', 'refresh', 'Misi gagal'], ['#/admin/security', 'ban', 'Blokir IP / tamu'], ['#/admin/system', 'mail', 'Tes email (SMTP)']]
      .map(([href, ic, t]) => h('a', { class: 'glass aqk tap', href }, icon(ic, 20), h('span', {}, t), icon('arrow', 16)))),
    h('div', { class: 'grid2' },
      h('div', { class: 'glass card sm stack sm' }, h('h3', {}, 'Status misi'), h('div', { class: 'row' }, Object.keys(bs).length ? Object.entries(bs).map(([k, n]) => h('a', { href: '#/admin/missions?status=' + k, class: 'tap' }, chip((STATUS[k] || [k])[0] + ': ' + n, (STATUS[k] || [])[1]))) : h('span', { class: 'sub' }, 'Belum ada misi.')),
        h('h3', {}, 'Paket'), h('div', { class: 'row' }, Object.entries(st.plans || {}).map(([k, n]) => chip((PLAN_NAME[k] || k.toUpperCase()) + ': ' + n, 'info')), chip('Tamu: ' + st.guests), chip('Admin: ' + st.admins, 'warn'))),
      h('div', { class: 'glass card sm stack sm' }, h('div', { class: 'row sb' }, h('h3', {}, 'Error terbaru'), h('a', { href: '#/admin/errors' }, 'Semua')),
        errs.errors.length ? errs.errors.slice(0, 4).map((e) => errRow(e, true)) : h('p', { class: 'sub' }, 'Tidak ada error. 🎉'))),
    h('div', { class: 'glass card sm' }, h('div', { class: 'row sb' }, h('h3', {}, 'Aktivitas terbaru'), h('a', { href: '#/admin/logs' }, 'Semua')), logs.entries.slice(0, 10).map((e) => auditRow(e, true))));
}

const USER_KINDS = [['', 'Semua'], ['verified', 'Terverifikasi'], ['unverified', 'Belum verifikasi'], ['guest', 'Tamu'], ['pro', 'PRO'], ['team', 'TIM'], ['admin', 'Admin']];
async function adminUsers(q, offset, kind) {
  q = q || ''; offset = offset || 0; kind = kind || '';
  const r = await api('/admin/users?' + new URLSearchParams({ q, offset, limit: 25, kind }));
  const go = (nq, no, nk = kind) => { location.hash = '#/admin/users?' + new URLSearchParams({ q: nq, offset: no, kind: nk }); };
  const filt = h('div', { class: 'achips', role: 'group', 'aria-label': 'Saring user' }, USER_KINDS.map(([k, t]) => h('button', { type: 'button', class: 'tap' + (k === kind ? ' on' : ''), 'aria-pressed': String(k === kind), onclick: () => go(q, 0, k) }, t)));
  const csv = h('a', { class: 'btn ghost sm press', href: '/api/v1/admin/export/users.csv?' + new URLSearchParams({ kind }), download: 'ventra-users.csv' }, icon('download', 16), 'Ekspor CSV');
  const rows = r.users.map((u) => h('a', { class: 'urow tap', href: '#/admin/user/' + u.id },
    h('div', { class: 'urow-main' }, h('strong', {}, u.name || (u.is_guest ? 'Tamu' : (u.email || '').split('@')[0])), h('div', { class: 'sub' }, u.email || 'akun tamu')),
    h('div', { class: 'row urow-tags' }, u.role === 'admin' ? chip('Admin', 'warn') : null, u.is_guest ? chip('Tamu') : u.email_verified ? chip('Terverifikasi', 'ok') : chip('Belum verifikasi', 'warn'), chip(PLAN_NAME[u.plan] || u.plan.toUpperCase(), 'info')),
    h('div', { class: 'urow-meta sub' }, u.missions + ' misi · login ' + (u.last_login_at ? when(u.last_login_at) : '—') + ' · daftar ' + when(u.created_at) + (u.last_ip || u.created_ip ? ' · IP ' + (u.last_ip || u.created_ip) : ''))));
  const list = h('div', { class: 'glass card sm stack sm' }, h('div', { class: 'row sb' }, h('h3', {}, r.total + ' user'), h('div', { class: 'row' }, searchBox('Cari email, nama, atau IP…', q, (v) => go(v, 0)), csv)), filt,
    rows.length ? rows : h('p', { class: 'sub' }, 'Tidak ada user yang cocok.'), pager(r.total, offset, 25, (o) => go(q, o)));
  return adminShell('users', list);
}

const ipCell = (ip, blocked) => ip ? h('span', {}, h('a', { href: '#/admin/users?' + new URLSearchParams({ q: ip }) }, h('code', {}, ip)), blocked ? [' ', chip('Diblokir', 'bad')] : null) : '—';
function blockBtn(ip, why) {
  const b = h('button', { class: 'btn ghost sm press danger-t', onclick: async () => {
    if (!confirm('Blokir IP ' + ip + '? Semua orang di jaringan itu tidak bisa masuk, daftar, atau membuat akun tamu sampai blokir dibuka.')) return;
    b.disabled = true;
    try { await api('/admin/ip-blocks', { method: 'POST', json: { ip, reason: why } }); toast('IP ' + ip + ' diblokir.'); render(); } catch (e) { toast(e.message, 5000); b.disabled = false; }
  } }, icon('ban', 16), 'Blokir IP ' + ip);
  return b;
}
async function adminUser(id) {
  const d = await api('/admin/users/' + id), u = d.user, self = u.id === S.user.id;
  const msg = h('div', { 'aria-live': 'polite' });
  const act = (label, path, opts, cls) => h('button', { class: 'btn ghost sm press ' + (cls || ''), onclick: async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    try { await api('/admin/users/' + id + path, { method: 'POST', json: opts }); toast(label + ': berhasil'); render(); }
    catch (e) { toast(e.message, 5000); b.disabled = false; } } }, label);
  const plan = h('div', { class: 'seg three aplan' + (u.plan === 'pro' ? ' p1' : u.plan === 'team' ? ' p2' : ''), role: 'radiogroup', 'aria-label': 'Paket' }, h('i', { class: 'thumb' }), ['free', 'pro', 'team'].map((p) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(u.plan === p), class: u.plan === p ? 'on' : '', onclick: async () => {
    if (u.plan === p) return;
    try { await api('/admin/users/' + id + '/plan', { method: 'POST', json: { plan: p } }); toast('Paket diubah ke ' + PLAN_NAME[p]); render(); } catch (e) { toast(e.message, 5000); } } }, PLAN_NAME[p])));
  const confirm = h('input', { type: 'email', placeholder: u.email || '', 'aria-label': 'Ketik email user untuk konfirmasi', autocomplete: 'off' });
  const del = h('button', { class: 'btn danger press', disabled: true, onclick: async () => {
    del.disabled = true;
    try { await api('/admin/users/' + id, { method: 'DELETE', json: { confirm_email: confirm.value } }); toast('Akun ' + u.email + ' dihapus.'); location.hash = '#/admin/users'; }
    catch (e) { msg.replaceChildren(errBox(e)); del.disabled = false; } } }, 'Hapus akun permanen');
  confirm.addEventListener('input', () => { del.disabled = confirm.value.trim().toLowerCase() !== (u.email || '').toLowerCase(); });
  const canDelete = !self && u.role !== 'admin' && !u.is_guest;
  const info = (k, v) => h('div', { class: 'ainfo' }, h('div', { class: 'sub' }, k), h('div', {}, v));
  return adminShell('users',
    h('a', { class: 'aback', href: '#/admin/users' }, icon('back', 16), 'Semua user'),
    h('div', { class: 'glass card stack sm' },
      h('div', { class: 'row sb' }, h('div', {}, h('h2', {}, u.name || u.email || 'Akun tamu'), h('div', { class: 'sub' }, u.email || 'akun tamu')),
        h('div', { class: 'row' }, u.role === 'admin' ? chip('Admin', 'warn') : null, u.is_guest ? chip('Tamu') : u.email_verified ? chip('Terverifikasi', 'ok') : chip('Belum verifikasi', 'warn'))),
      h('div', { class: 'agrid info' }, info('Daftar', when(u.created_at)), info('Login terakhir', u.last_login_at ? when(u.last_login_at) : '—'),
        info('Kuota bulan ini', d.usage.used + ' / ' + d.usage.limit + ' misi'), info('Total misi', String(u.missions)),
        info('IP saat daftar', ipCell(u.created_ip, d.ip_blocked && d.ip_blocked.created)), info('IP terakhir', ipCell(u.last_ip, d.ip_blocked && d.ip_blocked.last)),
        info('Tujuan onboarding', u.goal === 'business' ? 'Mulai bisnis' : u.goal === 'smart' ? 'Beli dengan cerdas' : u.onboarded ? 'Lihat-lihat' : 'Belum onboarding'), info('ID', h('code', {}, u.id)))),
    h('div', { class: 'glass card stack sm' }, h('h3', {}, 'Tindakan'),
      h('div', { class: 'row' }, h('span', { class: 'sub' }, 'Paket:'), plan),
      h('div', { class: 'row' }, !u.email_verified && !u.is_guest ? act('Verifikasi manual', '/verify') : null, !u.email_verified && !u.is_guest ? act('Kirim ulang email verifikasi', '/resend') : null,
        !u.is_guest ? act('Kirim link atur ulang sandi', '/reset-link') : null,
        !self ? act('Keluarkan dari semua sesi', '/revoke') : null,
        !self && (u.last_ip || u.created_ip) && !(d.ip_blocked && (d.ip_blocked.last || d.ip_blocked.created)) ? blockBtn(u.last_ip || u.created_ip, 'akun ' + (u.email || 'tamu ' + u.id)) : null)),
    h('div', { class: 'grid2' },
      h('div', { class: 'glass card sm' }, h('h3', {}, 'Misi terbaru'), d.missions.length ? d.missions.map((m) => { const [l, c] = STATUS[m.status] || [m.status, '']; return h('a', { class: 'mrow tap', href: '#/admin/mission/' + m.id }, h('span', {}, h('div', {}, missionTitle(m)), h('div', { class: 'sub' }, when(m.created_at))), chip(l, c)); }) : h('p', { class: 'sub' }, 'Belum ada misi.')),
      h('div', { class: 'glass card sm' }, h('h3', {}, 'Aktivitas'), d.activity.length ? d.activity.map((e) => auditRow(e, true)) : h('p', { class: 'sub' }, 'Belum ada aktivitas tercatat.'))),
    h('div', { class: 'glass card stack sm adanger' }, h('h3', {}, 'Zona berbahaya'),
      canDelete ? [h('p', { class: 'sub' }, 'Menghapus akun ini beserta semua misi, laporan, dan screenshot-nya. Tidak bisa dibatalkan. Ketik ', h('strong', {}, u.email), ' untuk konfirmasi.'),
        confirm, h('div', {}, del), msg]
        : h('p', { class: 'sub' }, self ? 'Ini akun Anda sendiri, jadi tidak bisa dihapus dari sini.' : u.role === 'admin' ? 'Akun admin tidak bisa dihapus dari sini. Cabut dulu perannya lewat Terminal: python -m ventra_api remove-admin ' + u.email : 'Akun tamu tidak punya email untuk dikonfirmasi.')));
}

async function adminMissions(status, q, offset) {
  status = status || ''; q = q || ''; offset = offset || 0;
  const r = await api('/admin/missions?' + new URLSearchParams({ status, q, offset, limit: 25 }));
  const go = (ns, nq, no) => { location.hash = '#/admin/missions?' + new URLSearchParams({ status: ns, q: nq, offset: no }); };
  const sel = h('select', { class: 'sel asel', 'aria-label': 'Filter status', onchange: () => go(sel.value, q, 0) }, h('option', { value: '' }, 'Semua status'), Object.entries(STATUS).map(([k, v]) => h('option', { value: k, selected: k === status }, v[0])));
  const rows = r.missions.map((m) => { const [l, c] = STATUS[m.status] || [m.status, '']; return h('a', { class: 'mrow tap', href: '#/admin/mission/' + m.id },
    h('span', {}, h('div', {}, missionTitle(m)), h('div', { class: 'sub' }, (m.owner_email || 'user terhapus') + ' · ' + (m.type === 'smart_purchase' ? 'Beli dengan cerdas' : 'Business Starter') + ' · ' + when(m.created_at))), chip(l, c)); });
  return adminShell('missions', h('div', { class: 'glass card sm' }, h('div', { class: 'row sb' }, h('h3', {}, r.total + ' misi'), h('div', { class: 'row' }, sel, searchBox('Cari email, isi, atau ID…', q, (v) => go(status, v, 0)))),
    rows.length ? rows : h('p', { class: 'sub' }, 'Tidak ada misi yang cocok.'), pager(r.total, offset, 25, (o) => go(status, q, o))));
}

async function adminMission(id) {
  const d = await api('/admin/missions/' + id), m = d.mission, [l, c] = STATUS[m.status] || [m.status, ''];
  const done = ['completed', 'failed', 'cancelled'].includes(m.status);
  const cancel = h('button', { class: 'btn ghost sm press', onclick: async () => { cancel.disabled = true; try { await api('/admin/missions/' + id + '/cancel', { method: 'POST' }); toast('Misi dibatalkan.'); render(); } catch (e) { toast(e.message, 5000); cancel.disabled = false; } } }, 'Batalkan misi');
  const retry = h('button', { class: 'btn sm press', onclick: async () => { retry.disabled = true; try { await api('/admin/missions/' + id + '/retry', { method: 'POST' }); toast('Misi dijalankan ulang.'); render(); } catch (e) { toast(e.message, 5000); retry.disabled = false; } } }, icon('refresh', 16), 'Jalankan ulang');
  const ev = d.events.slice().reverse().slice(0, 60).map((e) => h('div', { class: 'alog compact' }, h('div', { class: 'alog-main' }, h('code', {}, e.type), e.payload && e.payload.label ? h('span', {}, e.payload.label) : null, e.payload && e.payload.reason ? h('span', { class: 'sub' }, e.payload.reason) : null), h('div', { class: 'alog-meta sub' }, when(e.at))));
  return adminShell('missions',
    h('a', { class: 'aback', href: '#/admin/missions' }, icon('back', 16), 'Semua misi'),
    h('div', { class: 'glass card stack sm' }, h('div', { class: 'row' }, chip(l, c), h('span', { class: 'sub' }, (m.type === 'smart_purchase' ? 'Beli dengan cerdas' : 'Business Starter') + ' · ' + when(m.created_at))),
      h('h2', {}, missionTitle(m)), h('div', { class: 'sub' }, 'Pemilik: ', m.owner_email ? h('a', { href: '#/admin/user/' + m.owner }, m.owner_email) : 'user terhapus', ' · ID ', h('code', {}, m.id)),
      m.failure_reason ? h('div', { class: 'err' }, m.failure_reason) : null,
      d.validation && !d.validation.ok ? h('div', { class: 'err' }, 'Masalah validasi: ' + (d.validation.issues || []).slice(0, 5).join('; ')) : null,
      !done ? h('div', {}, cancel) : null,
      m.status === 'failed' ? h('div', {}, retry) : null),
    h('div', { class: 'glass card sm' }, h('h3', {}, 'Input'), h('pre', { class: 'apre' }, JSON.stringify(m.input, null, 2))),
    h('div', { class: 'glass card sm' }, h('h3', {}, 'Riwayat proses (' + d.events.length + ')'), ev.length ? ev : h('p', { class: 'sub' }, 'Belum ada.')),
    d.report ? renderReport(d.report) : null);
}

function errRow(e, compact) {
  return h('div', { class: 'alog' + (compact ? ' compact' : '') },
    h('div', { class: 'alog-main' }, chip(ERRSRC[e.source] || e.source, 'bad'), h('span', {}, e.message)),
    h('div', { class: 'alog-meta sub' }, when(e.at), e.user_email ? [' · ', h('a', { href: '#/admin/user/' + e.user_id }, e.user_email)] : '', e.mission_id ? [' · ', h('a', { href: '#/admin/mission/' + e.mission_id }, 'lihat misi')] : ''));
}

async function adminLogs(action, q) {
  action = action || ''; q = q || '';
  const box = h('div'), more = h('button', { class: 'btn ghost sm press', hidden: true }, 'Muat lebih banyak');
  let before = 0;
  async function load() {
    more.disabled = true;
    const r = await api('/admin/audit?' + new URLSearchParams({ action, q, before }));
    box.append(...r.entries.map((e) => auditRow(e)));
    if (!box.children.length) box.append(h('p', { class: 'sub' }, 'Belum ada log yang cocok.'));
    before = r.entries.length ? r.entries[r.entries.length - 1].id : before;
    more.hidden = r.entries.length < 50; more.disabled = false;
  }
  more.onclick = load;
  await load();
  const go = (na, nq) => { location.hash = '#/admin/logs?' + new URLSearchParams({ action: na, q: nq }); };
  const sel = h('select', { class: 'sel asel', 'aria-label': 'Jenis aktivitas', onchange: () => go(sel.value, q) },
    [['', 'Semua aktivitas'], ['auth.', 'Masuk & daftar'], ['auth.login_failed', 'Gagal masuk saja'], ['mission.', 'Misi'], ['auth.guest', 'Tamu'], ['auth.reset', 'Atur ulang sandi'], ['admin.', 'Tindakan admin'], ['admin.ip_', 'Blokir IP'], ['email.', 'Email'], ['account.', 'Akun']].map(([v, t]) => h('option', { value: v, selected: v === action }, t)));
  return adminShell('logs', h('div', { class: 'glass card sm' }, h('div', { class: 'row sb' }, h('h3', {}, 'Log aktivitas'), h('div', { class: 'row' }, sel, searchBox('Cari email atau IP…', q, (v) => go(action, v)),
      h('a', { class: 'btn ghost sm press', href: '/api/v1/admin/export/audit.csv?' + new URLSearchParams({ action, q }), download: 'ventra-log-aktivitas.csv' }, icon('download', 16), 'CSV'))),
    h('p', { class: 'sub' }, 'Catatan ini hanya bisa ditambah, tidak bisa diubah atau dihapus dari aplikasi. Kata sandi dan token tidak pernah dicatat.'), box, h('div', {}, more)));
}

async function adminErrors() {
  const box = h('div'), more = h('button', { class: 'btn ghost sm press', hidden: true }, 'Muat lebih banyak');
  let before = 0;
  async function load() {
    more.disabled = true;
    const r = await api('/admin/errors?' + new URLSearchParams({ before }));
    box.append(...r.errors.map((e) => errRow(e)));
    if (!box.children.length) box.append(h('p', { class: 'sub' }, 'Tidak ada error tercatat.'));
    before = r.errors.length ? r.errors[r.errors.length - 1].id : before;
    more.hidden = r.errors.length < 50; more.disabled = false;
  }
  more.onclick = load;
  await load();
  return adminShell('errors', h('div', { class: 'glass card sm' }, h('h3', {}, 'Log error'), h('p', { class: 'sub' }, 'Misi yang gagal karena layanan AI/pencarian, batas riset, validasi laporan, atau kesalahan internal. Kunci API tidak pernah ditampilkan.'), box, h('div', {}, more)));
}

async function adminSecurity() {
  const r = await api('/admin/ip-blocks');
  const ipIn = h('input', { type: 'text', class: 'asearch', placeholder: 'mis. 203.0.113.9', 'aria-label': 'Alamat IP', inputmode: 'decimal', autocomplete: 'off' });
  const why = h('input', { type: 'text', class: 'asearch', placeholder: 'Alasan (opsional)', 'aria-label': 'Alasan', maxlength: 200 });
  const msg = h('div', { 'aria-live': 'polite' });
  const add = h('form', { class: 'row ablock', onsubmit: async (e) => {
    e.preventDefault(); msg.replaceChildren();
    try { await api('/admin/ip-blocks', { method: 'POST', json: { ip: ipIn.value.trim(), reason: why.value.trim() } }); toast('IP diblokir.'); render(); } catch (x) { msg.replaceChildren(errBox(x)); }
  } }, ipIn, why, h('button', { class: 'btn sm press', type: 'submit' }, icon('ban', 16), 'Blokir'));
  const unblock = (ip) => h('button', { class: 'btn ghost sm press', onclick: async (ev) => { ev.currentTarget.disabled = true; try { await api('/admin/ip-blocks/' + encodeURIComponent(ip), { method: 'DELETE' }); toast('Blokir ' + ip + ' dibuka.'); render(); } catch (e) { toast(e.message, 5000); } } }, 'Buka blokir');
  const blocked = new Set(r.blocks.map((b) => b.ip));
  const days = h('select', { class: 'sel asel', 'aria-label': 'Umur akun tamu' }, [['', 'Semua umur'], ['1', 'Lebih dari 1 hari'], ['7', 'Lebih dari 7 hari'], ['30', 'Lebih dari 30 hari']].map(([v, t]) => h('option', { value: v, selected: v === '7' }, t)));
  const noMis = h('input', { type: 'checkbox', id: 'nomis', checked: true });
  const clean = h('button', { class: 'btn danger sm press', onclick: async () => {
    if (!confirm('Hapus akun tamu sesuai filter ini beserta misinya? Tidak bisa dibatalkan.')) return;
    clean.disabled = true;
    try { const x = await api('/admin/guests/cleanup', { method: 'POST', json: { older_days: days.value, without_missions: noMis.checked } }); toast(x.deleted + ' akun tamu dihapus.'); render(); } catch (e) { toast(e.message, 5000); clean.disabled = false; }
  } }, 'Hapus akun tamu');
  return adminShell('security',
    h('div', { class: 'glass card sm stack sm' }, h('h3', {}, 'IP diblokir (' + r.blocks.length + ')'),
      h('p', { class: 'sub' }, 'IP yang diblokir tidak bisa masuk, daftar, minta reset sandi, atau membuat akun tamu. IP Anda sekarang: ', h('code', {}, r.your_ip || '—'), ' (tidak bisa diblokir agar Anda tidak terkunci).'),
      add, msg,
      r.blocks.length ? r.blocks.map((b) => h('div', { class: 'alog' }, h('div', { class: 'alog-main' }, h('code', {}, b.ip), b.reason ? h('span', { class: 'sub' }, b.reason) : null, h('span', { class: 'grow' }), unblock(b.ip)),
        h('div', { class: 'alog-meta sub' }, 'Diblokir ' + when(b.created_at) + (b.created_by ? ' oleh ' + b.created_by : '')))) : h('p', { class: 'sub' }, 'Belum ada IP yang diblokir.')),
    h('div', { class: 'glass card sm stack sm' }, h('h3', {}, 'Akun tamu per IP'),
      h('p', { class: 'sub' }, 'Setiap jaringan (IP) hanya boleh membuat 1 akun tamu, dan tiap tamu hanya 1 misi. Banyak tamu dari satu IP biasanya berarti seseorang mencoba mengakali batas.'),
      r.guest_ips.length ? r.guest_ips.map((g) => h('div', { class: 'alog compact' }, h('div', { class: 'alog-main' }, h('a', { href: '#/admin/users?' + new URLSearchParams({ q: g.ip, kind: 'guest' }) }, h('code', {}, g.ip)),
        chip(g.guests + ' tamu', g.guests > 1 ? 'warn' : ''), chip(g.missions + ' misi'), blocked.has(g.ip) ? chip('Diblokir', 'bad') : null, h('span', { class: 'grow' }), blocked.has(g.ip) ? unblock(g.ip) : blockBtn(g.ip, 'tamu berulang')),
        h('div', { class: 'alog-meta sub' }, 'Terakhir ' + when(g.last_at)))) : h('p', { class: 'sub' }, 'Belum ada akun tamu.')),
    h('div', { class: 'glass card sm stack sm adanger' }, h('h3', {}, 'Bersihkan akun tamu'),
      h('p', { class: 'sub' }, 'Akun tamu tidak bisa dipulihkan setelah keluar, jadi akun lama biasanya hanya memenuhi daftar user.'),
      h('div', { class: 'row' }, days, h('label', { class: 'row ack', for: 'nomis' }, noMis, 'Hanya yang belum punya misi'), clean)));
}

async function adminSystem() {
  const r = await api('/admin/system');
  const ok = (b, yes, no) => chip(b ? yes || 'Aktif' : no || 'Belum diatur', b ? 'ok' : 'bad');
  const row = (k, v) => h('div', { class: 'ainfo' }, h('div', { class: 'sub' }, k), h('div', {}, v == null || v === '' ? '—' : v));
  const to = h('input', { type: 'email', class: 'asearch', placeholder: S.user.email, 'aria-label': 'Kirim email tes ke', autocomplete: 'off' });
  const out = h('div', { 'aria-live': 'polite' });
  const send = h('form', { class: 'row ablock', onsubmit: async (e) => {
    e.preventDefault(); out.replaceChildren(); sendBtn.disabled = true;
    try {
      const x = await api('/admin/test-email', { method: 'POST', json: { to: to.value.trim() || null } });
      out.replaceChildren(h('div', { class: 'okbox' }, x.dev ? 'Mode pengembangan: email tes tidak benar-benar dikirim — isinya tercetak di Terminal server.' : 'Email tes terkirim ke ' + x.to + '. Cek kotak masuk (dan folder spam).'));
    } catch (x) { out.replaceChildren(errBox(x)); }
    sendBtn.disabled = false;
  } }, to);
  const sendBtn = h('button', { class: 'btn sm press', type: 'submit' }, icon('mail', 16), 'Kirim email tes'); send.append(sendBtn);
  const e = r.email, L = r.limits;
  return adminShell('system',
    h('div', { class: 'grid2' },
      h('div', { class: 'glass card sm stack sm' }, h('div', { class: 'row sb' }, h('h3', {}, 'Email (SMTP)'), ok(e.mode === 'smtp', 'SMTP aktif', 'Mode pengembangan')),
        e.mode !== 'smtp' ? h('div', { class: 'err' }, 'Email belum benar-benar terkirim: SMTP belum diatur. Isi SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, dan MAIL_FROM di backend/.env lalu restart server.') : null,
        row('Server', e.smtp_host ? e.smtp_host + ':' + e.smtp_port : null), row('Login', e.smtp_user), row('Kata sandi', e.password_set ? 'tersimpan (disembunyikan)' : 'belum diisi'),
        row('Pengirim', e.from), row('Cek domain email (DNS)', e.dns_check ? 'aktif' : 'mati'), row('Link di email', h('code', {}, r.link_base)), send, out),
      h('div', { class: 'glass card sm stack sm' }, h('h3', {}, 'Layanan'),
        h('div', { class: 'row sb' }, h('span', {}, 'AI (' + (r.llm.provider || '—') + ')'), ok(r.llm.configured)), row('Model utama', r.llm.model), row('Model cadangan saat sibuk', r.llm.fallbacks.length ? r.llm.fallbacks.join(', ') : 'tidak ada'),
        h('div', { class: 'row sb' }, h('span', {}, 'Pencarian web (' + (r.search.provider || '—') + ')'), ok(r.search.configured)),
        h('div', { class: 'row sb' }, h('span', {}, 'Masuk dengan Google'), ok(r.oauth.google)), h('div', { class: 'row sb' }, h('span', {}, 'Masuk dengan Apple'), ok(r.oauth.apple)))),
    h('div', { class: 'glass card sm stack sm' }, h('h3', {}, 'Batas & aturan'),
      h('div', { class: 'agrid info' }, row('Misi FREE / bulan', String(L.plans.free)), row('Misi PRO / bulan', String(L.plans.pro)), row('Misi per akun tamu', String(L.guest_missions)),
        row('Akun tamu per IP', L.guest_per_ip_days > 0 ? '1 per ' + L.guest_per_ip_days + ' hari' : 'tanpa batas'), row('Link verifikasi berlaku', L.verify_hours + ' jam'), row('Link atur ulang sandi berlaku', L.reset_minutes + ' menit'),
        row('Sesi login berlaku', L.session_days + ' hari'), row('Lingkungan', r.app_env), row('IP Anda', h('code', {}, r.your_ip || '—'))),
      h('p', { class: 'sub' }, 'Nilai ini diatur lewat backend/.env (mis. GUEST_MISSIONS, GUEST_PER_IP_DAYS, PASSWORD_RESET_MINUTES). Kunci API dan kata sandi tidak pernah ditampilkan di sini.')));
}

async function pageAdmin(parts, qs) {
  if (!S.user.is_admin) return layout('', h('div', { class: 'glass card stack sm' }, h('h2', {}, 'Khusus admin'), h('p', { class: 'sub' }, 'Halaman ini hanya bisa dibuka akun admin.'), h('div', {}, h('a', { class: 'btn press', href: '#/dashboard' }, 'Kembali ke beranda'))));
  const t = parts[1] || '';
  if (t === 'users') return adminUsers(qs.get('q'), +qs.get('offset') || 0, qs.get('kind'));
  if (t === 'security') return adminSecurity();
  if (t === 'system') return adminSystem();
  if (t === 'user' && parts[2]) return adminUser(parts[2]);
  if (t === 'missions') return adminMissions(qs.get('status'), qs.get('q'), +qs.get('offset') || 0);
  if (t === 'mission' && parts[2]) return adminMission(parts[2]);
  if (t === 'logs') return adminLogs(qs.get('action'), qs.get('q'));
  if (t === 'errors') return adminErrors();
  return adminOverview();
}

const NEEDS_AUTH = (r) => ['dashboard', 'history', 'settings', 'new', 'mission', 'onboarding', 'verify-email', 'admin'].includes(r);
let renderSeq = 0;
async function render() {
  clearInterval(S.timer); const seq = ++renderSeq;
  document.body.classList.add('loading'); app.setAttribute('aria-busy', 'true');
  // the progress bar only appears when loading is actually slow (a bar flashing on every click looked like a reload)
  const slow = setTimeout(() => { if (seq === renderSeq) document.body.classList.add('loading-slow'); }, 300);
  try {
    await boot();
    const [path, query] = (location.hash.replace(/^#\/?/, '') || '').split('?'), parts = path.split('/'), r = parts[0], qs = new URLSearchParams(query || '');
    if (NEEDS_AUTH(r) && !S.user) { location.hash = '#/login'; return; }
    if (S.user && (r === 'login' || r === 'register')) { location.hash = homeFor(S.user); return; }
    if (S.user && !S.user.email_verified && NEEDS_AUTH(r) && r !== 'verify-email') { location.hash = '#/verify-email'; return; }
    if (S.user && (r === 'forgot' || r === 'reset')) { location.hash = homeFor(S.user); return; }
    if (r === 'verify-email' && S.user.email_verified) { location.hash = homeFor(S.user); return; }
    if (S.user && !S.user.onboarded && NEEDS_AUTH(r) && r !== 'onboarding' && r !== 'verify-email') { location.hash = '#/onboarding'; return; }
    if (r === 'onboarding' && S.user.onboarded) { location.hash = '#/dashboard'; return; }
    try {
      let view;
      if (r === '') view = pageHome(); else if (r === 'login' || r === 'register') view = pageAuth(r); else if (r === 'oauth-error') view = pageAuth('login', parts[1] || 'unknown');
      else if (r === 'forgot') view = pageForgot(); else if (r === 'reset' && parts[1] && parts[1] !== 'link') view = await pageReset(parts[1]); else if (r === 'reset') view = (location.hash = '#/forgot', null);
      else if (r === 'onboarding') view = pageOnboarding(); else if (r === 'verify-email') view = pageVerifyPending();
      else if (r === 'verify' && parts[1] === 'selesai') view = S.user && S.user.email_verified ? verifiedCard() : (location.hash = S.user ? homeFor(S.user) : '#/login', null);
      else if (r === 'verify' && parts[1]) view = await pageVerify(parts[1]); else if (r === 'dashboard') view = await pageDashboard();
      else if (r === 'new' && parts[1] === 'smart') view = pageNewSmart(); else if (r === 'new' && parts[1] === 'business') view = pageNewBusiness();
      else if (r === 'mission' && parts[1]) view = await pageMission(parts[1]); else if (r === 'history') view = await pageHistory(); else if (r === 'pricing') view = pagePricing(); else if (r === 'settings') view = await pageSettings(); else if (r === 'admin') view = await pageAdmin(parts, qs);
      else if (r === 'contoh') view = await pageSample(parts[1]); else if (r === 'privasi') view = pagePrivacy(); else if (r === 'syarat') view = pageTerms();
      else view = pageNotFound();
      if (seq !== renderSeq || !view) return;
      const moved = S.lastPath !== path; S.lastPath = path;
      mount(view, moved);
      if (S.refocus) { const i = document.querySelector(S.refocus); S.refocus = null; if (i) { i.focus({ preventScroll: true }); i.setSelectionRange(i.value.length, i.value.length); return; } }
      if (!moved) return;            // same page refreshed in place: keep the scroll position
    } catch (e) {
      if (e.status === 401) { S.user = null; location.hash = '#/login'; return; }
      if (seq !== renderSeq) return;
      S.lastPath = null;
      mount(layout('', h('div', { class: 'glass card stack sm' }, errBox(e), h('div', {}, h('a', { class: 'btn press', href: S.user ? '#/dashboard' : '#/' }, 'Kembali')))));
    }
    // jump (not smooth-scroll) to the top of the new page and reset the compact bar
    if (S.refocus) { const i = document.querySelector(S.refocus); S.refocus = null; if (i) { i.focus({ preventScroll: true }); i.setSelectionRange(i.value.length, i.value.length); return; } }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); document.body.classList.remove('scrolled');
  } finally {
    clearTimeout(slow);
    if (seq === renderSeq) { document.body.classList.remove('loading', 'loading-slow'); app.removeAttribute('aria-busy'); }
  }
}

/* The top bar shrinks after scrolling down a little and grows back near the top (hysteresis avoids flicker). */
let scrollRaf = 0;
function onScroll() {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    const y = window.scrollY || document.documentElement.scrollTop || 0, on = document.body.classList.contains('scrolled');
    if (!on && y > 40) document.body.classList.add('scrolled'); else if (on && y < 12) document.body.classList.remove('scrolled');
  });
}
window.addEventListener('scroll', onScroll, { passive: true });

/* Tap guard. Buttons squish while pressed, which pulls their edges inwards; a press that started near an edge could
   then be released "outside" the button and the browser would drop the click. If a press starts on a button and is
   released within that button's original area (plus a little slack), make sure the button receives the click. */
const PRESSABLE = '.press,.tap,.btn,.iconbtn,.choice,.seg button,.onb-skip,.nav-item,.linkbtn';
// Printing / "Simpan PDF": expand every report section and name the file after the mission.
let printState = null;
// Watermark lives directly in <body>: a fixed element inside an animated/transformed parent would be
// positioned against that parent instead of the paper, and would not repeat on every page.
document.body.prepend(h('button', { type: 'button', class: 'skip', onclick: () => { const m = document.getElementById('main'); if (m) { m.tabIndex = -1; m.focus(); } } }, 'Lewati ke konten utama'));
document.body.append(h('div', { class: 'print-wm print-only', 'aria-hidden': 'true' }, mark(), h('div', { class: 'wm-word' }, 'VENTRA')),
  h('div', { class: 'print-guest', 'aria-hidden': 'true' }, h('strong', {}, 'Ekspor PDF hanya untuk akun terdaftar.'), h('p', {}, 'Daftar gratis di Ventra untuk menyimpan dan mencetak laporan.')));
addEventListener('beforeprint', () => {
  const closed = [...document.querySelectorAll('details.sec:not([open])')]; closed.forEach((d) => { d.open = true; });
  const t = document.querySelector('.slot h1'); printState = { closed, title: document.title };
  if (t) document.title = 'Laporan Ventra - ' + t.textContent.trim();
});
addEventListener('afterprint', () => { if (!printState) return; printState.closed.forEach((d) => { d.open = false; }); document.title = printState.title; printState = null; });

let pressed = null;
// Pill buttons are rounded: a press in the corner of the button's box falls just outside its shape. Treat a press
// inside a button's rectangle as a press on that button.
function pressableAt(target, x, y) {
  const direct = target.closest ? target.closest(PRESSABLE) : null;
  if (direct) return direct;
  for (const [dx, dy] of [[12, 0], [-12, 0], [0, 12], [0, -12], [9, 9], [-9, 9], [9, -9], [-9, -9]]) {
    const hit = document.elementFromPoint(x + dx, y + dy), el = hit && hit.closest ? hit.closest(PRESSABLE) : null;
    if (el) { const r = el.getBoundingClientRect(); if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return el; }
  }
  return null;
}
document.addEventListener('pointerdown', (e) => {
  const el = e.button === 0 ? pressableAt(e.target, e.clientX, e.clientY) : null;
  pressed = el && !el.disabled ? { el, r: el.getBoundingClientRect(), handled: false } : null;
}, true);
document.addEventListener('pointercancel', () => { pressed = null; }, true);
document.addEventListener('click', (e) => { if (pressed && pressed.el.contains(e.target)) pressed.handled = true; }, true);
document.addEventListener('pointerup', (e) => {
  const p = pressed; if (!p) return;
  const { el, r } = p, pad = 10; // released too far away = the user dragged off on purpose
  if (e.clientX < r.left - pad || e.clientX > r.right + pad || e.clientY < r.top - pad || e.clientY > r.bottom + pad) { pressed = null; return; }
  setTimeout(() => { if (pressed === p) pressed = null; if (!p.handled && !el.disabled && el.isConnected) el.click(); }, 80);
}, true);

/* Cursor light on glass surfaces (mouse/trackpad only; one element updated per frame). */
if (window.matchMedia && matchMedia('(hover:hover) and (pointer:fine)').matches) {
  let hl = null, mx = 0, my = 0, raf = 0;
  document.addEventListener('pointermove', (e) => {
    hl = e.target.closest ? e.target.closest('.glass') : null; mx = e.clientX; my = e.clientY;
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (!hl) return; const r = hl.getBoundingClientRect(); hl.style.setProperty('--mx', (mx - r.left) + 'px'); hl.style.setProperty('--my', (my - r.top) + 'px'); });
  }, { passive: true });
}
window.addEventListener('hashchange', render);
window.addEventListener('beforeprint', () => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
render();
