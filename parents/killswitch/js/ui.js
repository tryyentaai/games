// KILLSWITCH ui — LANTERN field OS: menus, dossiers, HUD, menu background. UI agent.
import { THREE, G, bus, clamp, lerp, angleDiff } from './core.js';

/* =============================================================================
   helpers
   ============================================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
const pad2 = (n) => String(n).padStart(2, '0');
const fmtTime = (s) => { s = Math.max(0, num(s)); const m = Math.floor(s / 60); return `${pad2(m)}:${pad2(Math.floor(s % 60))}`; };
const missionsList = () => { const m = G.main?.campaign?.missions; return Array.isArray(m) ? m : []; };
const DIFFS = [
  { n: 'Recruit', d: 'Forgiving fire and slower reactions. Core objectives only. Learn the ground.' },
  { n: 'Operative', d: 'The intended field experience. Full objective set, honest opposition.' },
  { n: 'Ghost', d: 'Lethal, hair-trigger VDX. Every objective. One mistake ends the op.' },
];
const SPEAKERS = { HALE: 'HALE', QUILL: 'QUILL', VARGA: 'VARGA', EMBER: 'EMBER' };
const sfx = (n, o) => { try { G.audio?.play?.(n, o); } catch (e) { /* audio optional */ } };
const debug = /[?&]debug/.test(location.search);

const SAVE_KEY = 'killswitch.v1', SET_KEY = 'killswitch.settings';
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (s && typeof s === 'object') return { unlocked: Math.max(0, s.unlocked | 0), best: s.best && typeof s.best === 'object' ? s.best : {}, diff: s.diff ?? 1 };
  } catch (e) {}
  return { unlocked: 0, best: {}, diff: 1 };
}
function writeSave(s) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch (e) {} }
function saveSettings() { try { localStorage.setItem(SET_KEY, JSON.stringify(G.settings)); } catch (e) {} }

/* =============================================================================
   iconography (inline SVG, original)
   ============================================================================= */
const ICON = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 5l-7 7 7 7"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 5l7 7-7 7"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="10"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4l14 8-14 8z"/></svg>',
  rotate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>',
  nade: '<svg viewBox="0 0 12 14" fill="currentColor"><path d="M4 0h4v2H4z"/><path d="M8 1l3 1-1 1.5z"/><rect x="1" y="3" width="10" height="11" rx="4"/></svg>',
  lantern: `<svg viewBox="0 0 32 32" fill="none"><path d="M16 2l11 6.5v15L16 30 5 23.5v-15z" stroke="#ebe8e1" stroke-width="1.6"/><path d="M16 9c3 4 4 6.5 4 9a4 4 0 0 1-8 0c0-2.5 1-5 4-9z" fill="#ff5a1f"/><path d="M5 8.5L16 15l11-6.5" stroke="#ebe8e1" stroke-opacity=".35" stroke-width="1"/></svg>`,
};
const WICON = {
  knife: '<path d="M6 11h13v3H6z"/><path d="M19 10l32 1.6L19 15z"/><path d="M17 9h2v7h-2z"/>',
  whisper: '<path d="M10 7h20v5H10z"/><path d="M13 12h7l-2 9h-7z"/><path d="M30 7.8h24v3.4H30z"/><path d="M10 6h18v1H10z" opacity=".5"/>',
  vespa: '<path d="M4 8h9v3H4z"/><path d="M12 6h30v7H12z"/><path d="M42 8.5h10v2H42z"/><path d="M25 13h5l1 9h-5z"/><path d="M15 13h5l-2 6h-5z"/>',
  sentinel: '<path d="M2 8h12l2 5H3z"/><path d="M14 6h30v7H14z"/><path d="M44 8.5h17v2H44z"/><path d="M28 13h5l3 8h-5z"/><path d="M18 13h4l-1 6h-4z"/><path d="M23 2.5h13v3H23z"/>',
  mauler: '<path d="M2 9l12-2v6L2 15z"/><path d="M14 7h14v6H14z"/><path d="M28 7h34v2.6H28z"/><path d="M32 10.5h15v3H32z"/><path d="M17 13h4l-1 5h-4z"/>',
  kestrel: '<path d="M2 9l12-2.5v7L2 15z"/><path d="M14 8h20v4H14z"/><path d="M34 9h29v2H34z"/><path d="M16 2.5h18v4H16z"/><path d="M22 12h4l1 5h-4z"/><circle cx="33" cy="13.5" r="1.6"/>',
  hammer: '<path d="M2 7h12v7H2z"/><path d="M14 6h28v8H14z"/><path d="M42 8h20v3H42z"/><path d="M20 14h11v8H20z"/><path d="M50 11l-4 10M52 11l4 10" stroke="currentColor" stroke-width="1.5"/><path d="M18 3h14v3H18z"/>',
  frag: '<path d="M29 2h6v3h-6z"/><path d="M35 3l5 2-1 2z"/><rect x="25" y="5" width="14" height="18" rx="6"/><path d="M25 12h14M25 16h14" stroke="#000" stroke-opacity=".5"/>',
  pulse: '<path d="M32 2l10 6v10l-10 6-10-6V8z"/><path d="M33 6l-5 7h4l-2 6 6-8h-4z" fill="#000" fill-opacity=".7"/>',
};
const WNAME = { knife: 'Knife', whisper: 'Whisper', vespa: 'Vespa', sentinel: 'Sentinel', mauler: 'Mauler', kestrel: 'Kestrel', hammer: 'Hammer', frag: 'Frag', pulse: 'Pulse' };
const wIcon = (id) => `<svg viewBox="0 0 64 24" fill="currentColor">${WICON[id] || '<path d="M8 8h40v7H8z"/>'}</svg>`;

/* KILLSWITCH wordmark — original angular letterforms; the slash cut and the
   toggle switch (standing in for the second I) are the identity. */
const LETTERS = [
  ['K', 62, 'M0 0h18v100H0z M18 46L43 0h19L33 54l29 46H43L22 64l-4 6z'],
  ['I', 18, 'M0 0h18v100H0z'],
  ['L', 54, 'M0 0h18v82h36v18H0z'],
  ['L', 54, 'M0 0h18v82h36v18H0z'],
  ['S', 56, 'M10 0H56V18H18V41H46L56 51V90L46 100H0V82H38V59H10L0 49V10Z'],
  ['W', 86, 'M0 0H18L26 64L35 18H51L60 64L68 0H86L72 100H52L43 52L34 100H14Z'],
  ['|', 26, null],
  ['T', 58, 'M0 0H58V18H38V100H20V18H0Z'],
  ['C', 56, 'M10 0H56V18H18V82H56V100H10L0 90V10Z'],
  ['H', 56, 'M0 0h18v41h20V0h18v100H38V59H18v41H0z'],
];
function wordmarkSVG(cls = 'wordmark') {
  let x = 0, paths = '', sw = '';
  for (const [ch, w, d] of LETTERS) {
    if (d) paths += `<path transform="translate(${x} 0)" d="${d}"/>`;
    else sw = `<g transform="translate(${x} 0)"><rect x="2.5" y="2.5" width="21" height="95" rx="10.5" fill="none" stroke="#ff5a1f" stroke-width="5"/><circle class="knob" cx="13" cy="74" r="6.5" fill="#ff5a1f"/></g>`;
    x += w + 11;
  }
  const W = x - 11;
  // diagonal cut through the S: left piece / right piece offset
  const cutA = [284, -14], cutB = [236, 114];
  const leftClip = `M-20 -20 L${cutA[0]} -20 L${cutB[0] + (cutB[0] - cutA[0]) * 0.05} 130 L-20 130Z`;
  const rightClip = `M${cutA[0]} -20 L${W + 40} -20 L${W + 40} 130 L${cutB[0] + (cutB[0] - cutA[0]) * 0.05} 130Z`;
  return `<svg class="${cls}" viewBox="-6 -18 ${W + 18} 140" role="img" aria-label="KILLSWITCH">
  <defs><linearGradient id="wmg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f1ea"/><stop offset="1" stop-color="#bdb9b0"/></linearGradient>
  <clipPath id="wmL"><path d="${leftClip}"/></clipPath><clipPath id="wmR"><path d="${rightClip}"/></clipPath></defs>
  <g fill="url(#wmg)">
   <g clip-path="url(#wmL)">${paths}</g>
   <g clip-path="url(#wmR)" transform="translate(4 3)">${paths}</g>
  </g>
  <g transform="translate(4 3)" clip-path="url(#wmR)">${sw}</g>
  <path class="cut" d="M${cutA[0] + 7} ${cutA[1] - 4}L${cutB[0] - 1} ${cutB[1] + 4}" stroke="#ff5a1f" stroke-width="2.4"/>
  </svg>`;
}

/* =============================================================================
   state
   ============================================================================= */
let root, hudEl, cur = null, curData = {}, backTo = {};
const S = {}; // screen elements
let save = loadSave();
let pendingDiffIndex = 0;
let briefDiff = 1;
let typers = [];
let lastFocus = {};

const H = {}; // hud element refs
const hud = {
  objectives: [], weapon: { id: '', name: '', mag: 0, reserve: 0, magSize: 0 }, grenades: 0,
  zoom: false, zoomLevel: 1, interact: null, alarm: false, boss: null,
  hitT: 0, hitKill: false, hsT: 0, dmg: [], flash: 0, beat: 0, beatT: 0,
  spread: 8, kick: 0, sub: null, subT: 0, toasts: [], objCollapsed: false, objOpenT: 0,
  rotateT: 0, wasPortrait: false, cache: {}, compassW: 0,
};

/* =============================================================================
   screens
   ============================================================================= */
const SCREENS = ['menu', 'select', 'difficulty', 'briefing', 'loading', 'pause', 'settings', 'dead', 'results', 'credits'];
const MENU_SCREENS = new Set(['menu', 'select', 'difficulty', 'briefing', 'credits']);

function build() {
  root = document.getElementById('ui');
  if (!root) { root = document.createElement('div'); root.id = 'ui'; (document.getElementById('game') || document.body).appendChild(root); }
  root.innerHTML = '';
  if (G.isTouch) document.getElementById('game')?.classList.add('touch');
  buildHUD();
  for (const n of SCREENS) {
    const s = document.createElement('section');
    s.className = 'scr'; s.id = 'scr-' + n; s.dataset.screen = n;
    root.appendChild(s); S[n] = s;
  }
  root.addEventListener('click', onClick);
  root.addEventListener('pointerover', (e) => { const b = e.target.closest?.('button'); if (b && e.pointerType === 'mouse' && b !== hud._hov) { hud._hov = b; sfx('ui_hover'); } });
  root.addEventListener('input', onInput);
  window.addEventListener('keydown', onKey, true);
  const boot = document.getElementById('boot'); if (boot) { boot.classList.add('gone'); setTimeout(() => boot.remove(), 600); }
}

function show(name) {
  for (const n of SCREENS) S[n].classList.toggle('on', n === name);
}

function screen(name, data = {}) {
  data = data || {};
  if (name === 'difficulty' && !S.difficulty) return;
  const prev = cur;
  if (prev && prev !== name && !data._back) {
    if (name === 'settings') backTo.settings = prev;
    if (name === 'select') backTo.select = 'menu';
    if (name === 'difficulty') backTo.difficulty = prev === 'briefing' ? (backTo.briefing || 'menu') : prev;
    if (name === 'briefing') backTo.briefing = prev === 'results' || prev === 'dead' || prev === 'loading' ? 'menu' : prev;
  }
  if (prev && S[prev] && document.activeElement && S[prev].contains(document.activeElement)) lastFocus[prev] = document.activeElement.dataset?.act;
  cur = name; curData = data;
  // keep sim idle + menu globe visible while browsing menus between missions
  if (MENU_SCREENS.has(name) && G.state !== 'playing' && G.state !== 'paused') G.state = 'menu';
  typers = [];
  try {
    switch (name) {
      case 'menu': renderMenu(); break;
      case 'select': renderSelect(data); break;
      case 'difficulty': renderDifficulty(data); break;
      case 'briefing': renderBriefing(data); break;
      case 'loading': renderLoading(data); resetHUD(); break;
      case 'hud': break;
      case 'pause': renderPause(); break;
      case 'settings': renderSettings(); break;
      case 'dead': renderDead(data); break;
      case 'results': renderResults(data); break;
      case 'credits': renderCredits(); break;
    }
  } catch (e) { console.error('[ui.screen]', name, e); }
  show(name === 'hud' ? null : name);
  const hudOn = name === 'hud' || name === 'pause';
  hudEl.classList.toggle('on', hudOn);
  if (name === 'hud') { hud.rotateT = 0; hud.cache = {}; }
  if (MENU_SCREENS.has(name) && prev !== name && G.state === 'menu') { try { G.audio?.music?.('menu'); } catch (e) {} }
  if (name !== 'hud' && name !== 'loading') requestAnimationFrame(() => focusDefault(name));
}

function focusDefault(name) {
  if (cur !== name) return;
  const s = S[name]; if (!s) return;
  const want = lastFocus[name];
  let el = (want && s.querySelector(`[data-act="${CSS.escape(want)}"]`)) || s.querySelector('[data-autofocus]') || s.querySelector('button:not([disabled])');
  try { el?.focus({ preventScroll: true }); } catch (e) {}
}

function goBack() {
  const map = { select: 'menu', settings: backTo.settings || 'menu', credits: 'menu', difficulty: backTo.difficulty || 'menu', briefing: backTo.briefing || 'menu' };
  const t = map[cur];
  if (!t) return false;
  sfx('ui_back');
  if (t === 'pause') { screen('pause', { _back: true }); return true; }
  if (t === 'select') { screen('select', { index: curData.index ?? pendingDiffIndex, _back: true }); return true; }
  if (t === 'difficulty') { screen('difficulty', { index: curData.index ?? pendingDiffIndex, _back: true }); return true; }
  screen(t, { _back: true });
  return true;
}

/* ---------------------------------------------------------------- MENU */
function nextUnlocked() { const n = missionsList().length; return clamp(save.unlocked, 0, Math.max(0, n - 1)); }
function renderMenu() {
  save = loadSave();
  const ms = missionsList();
  const nu = nextUnlocked();
  const hasProgress = save.unlocked > 0 && ms.length > 0;
  const cont = hasProgress ? ms[nu] : null;
  const now = new Date();
  S.menu.className = 'scr fx' + (S.menu.classList.contains('on') ? ' on' : '');
  S.menu.innerHTML = `
  <div class="menu-head">
    <div class="lantern">${ICON.lantern}<div>LANTERN<br><span style="color:var(--faint)">FIELD OS 26.4 · DENIABLE</span></div></div>
    <div class="menu-status">LINK <span class="live">● SECURE</span><br>UTC ${pad2(now.getUTCHours())}:${pad2(now.getUTCMinutes())} · NODE 7/7<br>CLEARANCE: EMBER</div>
  </div>
  <div class="menu-main">
    ${wordmarkSVG()}
    <div class="subtitle">Operation Parallax</div>
    <div class="menu-list">
      ${cont ? `<button class="btn primary" data-act="continue" data-autofocus><span class="n">▶</span>Continue<span class="msub">${pad2(nu + 1)} · ${esc(cont.name || '')}</span></button>` : ''}
      <button class="btn ${cont ? '' : 'primary'}" data-act="campaign" ${cont ? '' : 'data-autofocus'}><span class="n">01</span>${hasProgress ? 'New Campaign' : 'Campaign'}<span class="msub">${ms.length} ops</span></button>
      <button class="btn" data-act="select"><span class="n">02</span>Mission Select</button>
      <button class="btn" data-act="settings"><span class="n">03</span>Settings</button>
      <button class="btn" data-act="credits"><span class="n">04</span>Credits</button>
    </div>
  </div>
  <div class="menu-foot">
    <div class="ticker"><span>INTERCEPT // VARGA DYNAMICS Q3 FILINGS SEALED <b>·</b> ORBITAL LAUNCH WINDOW: KOUROU 04:10Z <b>·</b> PARALLAX TELEMETRY: 41 BIRDS NOMINAL <b>·</b> GPS DRIFT ANOMALY +0.8M OVER BALTIC <b>·</b> VDX SECURITY CONTRACTS UP 340% <b>·</b> LANTERN DIRECTIVE 7: TRUST NO RELAY <b>·</b></span></div>
    <div class="ver">BUILD 2026.12 · v1.0</div>
  </div>
  <div class="orbit-label">PARALLAX CONSTELLATION<br><b>● 41 / 41</b> ACTIVE<br>UPLINK: ANDES-7</div>`;
}

/* ---------------------------------------------------------------- SELECT */
let selIndex = 0;
function renderSelect(data) {
  save = loadSave();
  const ms = missionsList();
  selIndex = clamp(data.index ?? nextUnlocked(), 0, Math.max(0, ms.length - 1));
  S.select.className = 'scr fx solid' + (S.select.classList.contains('on') ? ' on' : '');
  const cards = ms.map((m, i) => {
    const locked = i > save.unlocked;
    const best = save.best?.[m.id] || {};
    const rows = DIFFS.map((d, k) => { const b = best[k]; return `<span>${d.n}</span><b>${b ? fmtTime(b.time) : '--:--'}</b><span class="rt">${b ? esc(b.rating) : '–'}</span>`; }).join('');
    return `<button class="dcard${locked ? ' locked' : ''}" data-act="${locked ? 'locked' : 'mission'}" data-i="${i}" aria-label="Mission ${i + 1}">
      <div class="row"><span class="kicker">File <b>${pad2(i + 1)}</b> / ${pad2(ms.length)}</span><span class="tag ${locked ? '' : 'ember'}">${locked ? 'Sealed' : 'Classified'}</span></div>
      <div class="row" style="align-items:flex-end"><div class="name">${locked ? '<span class="redact w2"></span>' : esc(m.name || 'Unknown')}</div><div class="num">${pad2(i + 1)}</div></div>
      <div class="loc">${locked ? '<span class="redact w1"></span> · <span class="redact w3"></span>' : `${esc(m.location || '')}${m.time ? ' · ' + esc(m.time) : ''}`}</div>
      <div class="map"><canvas data-map="${i}"></canvas></div>
      <div class="best">${rows}</div>
      ${locked ? `<div class="lock"><div>${ICON.lock}Clearance required</div></div>` : ''}
    </button>`;
  }).join('');
  S.select.innerHTML = `
  <div class="topbar">
    <button class="backbtn" data-act="back">${ICON.back}Back</button>
    <div class="ttl" style="text-align:right"><span class="kicker">Operation Parallax // <b>Dossiers</b></span><div class="h2">Mission Select</div></div>
  </div>
  <div class="carousel-wrap">
    <button class="iconbtn car-nav l" data-act="prev" aria-label="Previous">${ICON.prev}</button>
    <div class="carousel" id="carousel">${cards || '<div class="kicker">No mission files available</div>'}</div>
    <button class="iconbtn car-nav r" data-act="nextcard" aria-label="Next">${ICON.next}</button>
  </div>
  <div class="select-foot"><span>${save.unlocked + 1 > ms.length ? ms.length : save.unlocked + 1}/${ms.length} declassified</span><div class="dots">${ms.map((_, i) => `<i data-dot="${i}"></i>`).join('')}</div><span class="kbd-hint">◀ ▶ browse · Enter open</span></div>`;
  const car = $('#carousel', S.select);
  requestAnimationFrame(() => {
    ms.forEach((m, i) => drawMapThumb($(`canvas[data-map="${i}"]`, S.select), m, i > save.unlocked));
    scrollToCard(selIndex, false);
  });
  let raf = 0;
  car?.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => updateCarouselCur(true)); }, { passive: true });
  lastFocus.select = null;
}
function cardEls() { return $$('.dcard', S.select); }
function scrollToCard(i, smooth = true) {
  const cards = cardEls(); if (!cards.length) return;
  i = clamp(i, 0, cards.length - 1); selIndex = i;
  const car = $('#carousel', S.select); const c = cards[i];
  const left = c.offsetLeft - (car.clientWidth - c.offsetWidth) / 2;
  car.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
  updateCarouselCur(false);
  try { c.focus({ preventScroll: true }); } catch (e) {}
}
function updateCarouselCur(fromScroll) {
  const car = $('#carousel', S.select); const cards = cardEls(); if (!car || !cards.length) return;
  if (fromScroll) {
    const mid = car.scrollLeft + car.clientWidth / 2; let best = 0, bd = 1e9;
    cards.forEach((c, i) => { const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid); if (d < bd) { bd = d; best = i; } });
    if (best !== selIndex) { selIndex = best; sfx('ui_tick'); }
  }
  cards.forEach((c, i) => c.classList.toggle('cur', i === selIndex));
  $$('[data-dot]', S.select).forEach((d, i) => d.classList.toggle('on', i === selIndex));
}
function drawMapThumb(cv, m, locked) {
  if (!cv || !m) return;
  const map = Array.isArray(m.map) ? m.map : [];
  const r = cv.getBoundingClientRect(); const dpr = Math.min(2, devicePixelRatio || 1);
  const W = Math.max(10, Math.round(r.width * dpr)), Hh = Math.max(10, Math.round(r.height * dpr));
  cv.width = W; cv.height = Hh;
  const g = cv.getContext('2d'); if (!g) return;
  g.fillStyle = '#07090c'; g.fillRect(0, 0, W, Hh);
  // grid
  g.strokeStyle = 'rgba(83,220,255,.05)'; g.lineWidth = 1;
  for (let x = 0; x < W; x += 12 * dpr) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, Hh); g.stroke(); }
  for (let y = 0; y < Hh; y += 12 * dpr) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  if (!map.length) return;
  const rows = map.length, cols = Math.max(...map.map((s) => s.length));
  const cs = Math.min((W - 16 * dpr) / cols, (Hh - 16 * dpr) / rows);
  const ox = (W - cs * cols) / 2, oy = (Hh - cs * rows) / 2;
  for (let rr = 0; rr < rows; rr++) for (let c = 0; c < cols; c++) {
    const ch = map[rr][c] || ' '; if (ch === ' ') continue;
    let col = null;
    if (ch === '#') col = locked ? 'rgba(233,230,223,.18)' : 'rgba(83,220,255,.55)';
    else if (ch === 'W') col = 'rgba(83,220,255,.3)';
    else if ('DRBX'.includes(ch)) col = locked ? 'rgba(233,230,223,.2)' : '#ff5a1f';
    else if ('cCPkTrv'.includes(ch)) col = 'rgba(233,230,223,.22)';
    else if (ch === '~') col = 'rgba(40,90,140,.35)';
    else col = 'rgba(233,230,223,.045)';
    g.fillStyle = col; g.fillRect(ox + c * cs, oy + rr * cs, Math.ceil(cs), Math.ceil(cs));
    if (!locked && (ch === 'S' || ch === 'E')) {
      g.fillStyle = ch === 'S' ? '#63f2a0' : '#ff5a1f';
      g.beginPath(); g.arc(ox + (c + .5) * cs, oy + (rr + .5) * cs, Math.max(2.5 * dpr, cs * .7), 0, 7); g.fill();
    }
  }
  if (!locked) for (const e of m.enemies || []) {
    if (!Array.isArray(e.at)) continue;
    g.fillStyle = e.type === 'boss' ? '#ff2d3f' : 'rgba(255,90,31,.7)';
    g.fillRect(ox + e.at[0] * cs - dpr, oy + e.at[1] * cs - dpr, 2.2 * dpr, 2.2 * dpr);
  }
}

/* ---------------------------------------------------------------- DIFFICULTY */
function renderDifficulty(data) {
  const ms = missionsList();
  pendingDiffIndex = clamp(data.index ?? 0, 0, Math.max(0, ms.length - 1));
  const m = ms[pendingDiffIndex] || {};
  const def = save.diff ?? G.difficulty ?? 1;
  S.difficulty.className = 'scr fx dim' + (S.difficulty.classList.contains('on') ? ' on' : '');
  S.difficulty.innerHTML = `
  <div class="topbar"><button class="backbtn" data-act="back">${ICON.back}Back</button>
    <div class="ttl" style="text-align:right"><span class="kicker">File <b>${pad2(pendingDiffIndex + 1)}</b> · ${esc(m.name || '')}</span><div class="h2">Select Threat Level</div></div></div>
  <div class="diff-wrap">
    <div class="diff-grid">
      ${DIFFS.map((d, k) => `<button class="diffopt${k === def ? ' sel' : ''}" data-act="diff" data-d="${k}" ${k === def ? 'data-autofocus' : ''}>
        <span class="k">${pad2(k + 1)}</span><div class="lvl">${[0, 1, 2].map((j) => `<i class="${j <= k ? 'on' : ''}"></i>`).join('')}</div>
        <div class="t">${d.n}</div><p>${d.d}</p></button>`).join('')}
    </div>
  </div>`;
}

/* ---------------------------------------------------------------- BRIEFING */
function redactify(text) {
  return esc(text).replace(/\[REDACTED\]|█+/g, () => `<span class="redact w${1 + ((Math.random() * 3) | 0)}"></span>`);
}
function renderBriefing(data) {
  const ms = missionsList();
  const i = clamp(data.index ?? G.missionIndex ?? 0, 0, Math.max(0, ms.length - 1));
  curData.index = i;
  const m = ms[i] || {};
  const b = m.briefing || {};
  briefDiff = clamp(G.difficulty ?? 1, 0, 2);
  S.briefing.className = 'scr fx solid' + (S.briefing.classList.contains('on') ? ' on' : '');
  const lo = m.loadout || {};
  const weapons = Array.isArray(lo.weapons) ? lo.weapons : [];
  const loHTML = weapons.map((w) => `<div class="lo">${wIcon(w)}<span>${esc(WNAME[w] || w)}${lo.ammo?.[w] ? ' · ' + lo.ammo[w] : ''}</span></div>`).join('')
    + (lo.grenades ? `<div class="lo">${wIcon('frag')}<span>Frag ×${lo.grenades}</span></div>` : '')
    + (lo.pulse ? `<div class="lo">${wIcon('pulse')}<span>Pulse ×${lo.pulse}</span></div>` : '');
  S.briefing.innerHTML = `
  <div class="topbar"><button class="backbtn" data-act="back">${ICON.back}Back</button>
    <div class="ttl" style="text-align:right"><span class="kicker"><span class="hide-n">Operation Parallax · </span>File <b>${pad2(i + 1)}</b> / ${pad2(ms.length)}</span><div class="h2">Mission Briefing</div></div></div>
  <div class="brief">
    <div class="dossier" data-act="skiptype">
      <div class="stamp">EYES ONLY</div>
      <div class="meta"><div><span>Location</span><b>${esc(m.location || 'Undisclosed')}</b></div><div><span>Local time</span><b>${esc(m.time || '--:--')}</b></div><div><span>Codename</span><b>${esc(m.name || '')}</b></div></div>
      <div class="h1">${esc(b.title || m.name || 'Mission')}</div>
      <div class="rule"></div>
      <div class="typed" id="btyped"></div>
      <ul class="intel">${(b.intel || []).map((t) => `<li>${redactify(t)}</li>`).join('')}</ul>
      <div class="dfoot"><span>Auth: M. Hale — Director</span><span>Dist: <span class="redact w1"></span> / Ember</span><span>Ref LNT-7/${esc(String(m.id || i + 1).toUpperCase())}</span></div>
    </div>
    <div class="side">
      <div class="card objs"><span class="kicker">Objectives · <i id="bdiffname">${DIFFS[briefDiff].n}</i></span><ul class="objlist" id="bobjs"></ul></div>
      <div class="card schem"><span class="kicker">Site schematic · <i>${esc(m.theme || 'recon')} pass</i></span><div class="map"><canvas id="bmap"></canvas></div></div>
      <div class="card"><span class="kicker">Field loadout</span><div class="loadout">${loHTML || '<span class="kicker">Issued on site</span>'}</div></div>
      <div class="seg" role="radiogroup" aria-label="Difficulty">${DIFFS.map((d, k) => `<button data-act="bdiff" data-d="${k}" class="${k === briefDiff ? 'on' : ''}">${d.n}</button>`).join('')}</div>
      <button class="btn primary deploy" data-act="deploy" data-autofocus>${ICON.play}Deploy</button>
    </div>
  </div>`;
  renderBriefObjs(m);
  requestAnimationFrame(() => drawMapThumb($('#bmap', S.briefing), m, false));
  const text = String(b.text || 'No briefing on file. Improvise, Ember.');
  const el = $('#btyped', S.briefing);
  typers.push({ el, text, i: 0, speed: 95, done: false, onDone: () => $$('.intel li', S.briefing).forEach((li, k) => setTimeout(() => li.classList.add('in'), 120 * k)) });
}
function renderBriefObjs(m) {
  const ul = $('#bobjs', S.briefing); if (!ul) return;
  const list = (m.objectives || []).filter((o) => (o.minDifficulty || 0) <= briefDiff);
  ul.innerHTML = list.map((o) => `<li class="${o.optional ? 'opt' : ''}"><span class="box"></span><span>${esc(o.text)}${o.optional ? '<em>OPTIONAL</em>' : ''}</span></li>`).join('') || '<li><span class="box"></span><span>Await orders on site.</span></li>';
  const dn = $('#bdiffname', S.briefing); if (dn) dn.textContent = DIFFS[briefDiff].n;
  $$('[data-act="bdiff"]', S.briefing).forEach((b) => b.classList.toggle('on', +b.dataset.d === briefDiff));
}

/* ---------------------------------------------------------------- LOADING */
const LOADLOG = ['Decrypting site schematics', 'Spoofing VDX perimeter grid', 'Handshake // QUILL relay', 'Insertion vector locked'];
function renderLoading() {
  const m = G.mission || missionsList()[G.missionIndex] || {};
  S.loading.className = 'scr fx' + (S.loading.classList.contains('on') ? ' on' : '');
  S.loading.innerHTML = `<div class="load"><span class="kicker">File <b>${pad2((G.missionIndex | 0) + 1)}</b> · ${esc(m.location || '')} · ${esc(DIFFS[G.difficulty]?.n || '')}</span>
    <div class="h1">${esc(m.name || 'Deploying')}</div>
    <div class="bar"><i id="lbar"></i></div><div class="log" id="llog"></div></div>`;
  loading(0.02);
}
function loading(p) {
  const bar = $('#lbar', S.loading); if (bar) bar.style.transform = `scaleX(${clamp(num(p), 0, 1)})`;
  const log = $('#llog', S.loading);
  if (log) { const n = clamp(Math.ceil(num(p) * LOADLOG.length), 1, LOADLOG.length); log.innerHTML = LOADLOG.slice(0, n).map((l, k) => `${k < n - 1 || p >= 1 ? '<b>✓</b>' : '<span class="blink">▸</span>'} ${l}`).join('<br>'); }
}

/* ---------------------------------------------------------------- PAUSE */
function renderPause() {
  const m = G.mission || {};
  S.pause.className = 'scr dim center' + (S.pause.classList.contains('on') ? ' on' : '');
  S.pause.innerHTML = `<div class="panel">
    <span class="kicker">Link held · <b>Paused</b></span>
    <div class="h1" style="font-size:clamp(26px,4.4vmin,44px)">${esc(m.name || 'Paused')}</div>
    <div class="pause-meta"><span>Elapsed <b>${fmtTime(G.time)}</b></span><span>Threat <b>${esc(DIFFS[G.difficulty]?.n || '')}</b></span><span>Kills <b>${num(G.stats?.kills)}</b></span></div>
    <div class="list">
      <button class="btn primary" data-act="resume" data-autofocus>Resume</button>
      <button class="btn" data-act="pobj">Objectives</button>
      <div class="pobj card" id="pobj"><ul class="objlist">${objListHTML(hud.objectives)}</ul></div>
      <button class="btn" data-act="settings">Settings</button>
      <button class="btn" data-act="restart">Restart mission</button>
      <button class="btn ghost" data-act="quit">Quit to menu</button>
    </div></div>`;
}
function objListHTML(list) {
  if (!list?.length) return '<li><span class="box"></span><span>No active objectives.</span></li>';
  return list.map((o) => `<li class="${o.done ? 'done' : ''}${o.failed ? ' failed' : ''}${o.optional ? ' opt' : ''}"><span class="box"></span><span>${esc(o.text)}${o.optional ? '<em>OPTIONAL</em>' : ''}</span></li>`).join('');
}

/* ---------------------------------------------------------------- SETTINGS */
const SETTINGS = [
  { k: 'sens', type: 'range', label: 'Look sensitivity', hint: 'Mouse, touch and stick', min: 0.2, max: 3, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
  { k: 'invertY', type: 'toggle', label: 'Invert Y', hint: 'Flip vertical look' },
  { k: 'fov', type: 'range', label: 'Field of view', hint: 'Horizontal comfort vs. focus', min: 60, max: 95, step: 1, fmt: (v) => Math.round(v) + '°' },
  { k: 'quality', type: 'seg', label: 'Render quality', hint: 'High adds shadows and sharper pixels', opts: [['low', 'Low'], ['high', 'High']] },
  { k: 'volume', type: 'range', label: 'Master volume', hint: 'All game audio', min: 0, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' },
  { k: 'music', type: 'range', label: 'Music volume', hint: 'Adaptive score', min: 0, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' },
  { k: 'aimAssist', type: 'toggle', label: 'Aim assist', hint: 'Gentle slowdown over targets' },
  { k: 'subtitles', type: 'toggle', label: 'Subtitles', hint: 'Radio transmissions on screen' },
];
function renderSettings() {
  const st = G.settings;
  const inPause = backTo.settings === 'pause';
  S.settings.className = 'scr fx ' + (inPause ? 'dim' : 'solid') + (S.settings.classList.contains('on') ? ' on' : '');
  const row = (d) => {
    const v = st[d.k];
    let ctl = '';
    if (d.type === 'range') { const p = ((num(v, d.min) - d.min) / (d.max - d.min)) * 100; ctl = `<span class="val" id="v-${d.k}">${d.fmt(num(v, d.min))}</span><input type="range" data-set="${d.k}" min="${d.min}" max="${d.max}" step="${d.step}" value="${num(v, d.min)}" style="--p:${p}%" aria-label="${d.label}">`; }
    else if (d.type === 'toggle') ctl = `<button class="tog${v ? ' on' : ''}" data-act="tog" data-set="${d.k}" role="switch" aria-checked="${!!v}" aria-label="${d.label}"></button>`;
    else ctl = `<div class="seg">${d.opts.map(([val, lab]) => `<button data-act="seg" data-set="${d.k}" data-v="${val}" class="${v === val ? 'on' : ''}">${lab}</button>`).join('')}</div>`;
    return `<div class="set"><label><b>${d.label}</b><small>${d.hint || ''}</small></label><div class="ctl">${ctl}</div></div>`;
  };
  S.settings.innerHTML = `
  <div class="topbar"><button class="backbtn" data-act="back" data-autofocus>${ICON.back}Back</button>
   <div class="ttl" style="text-align:right"><span class="kicker">Field OS · <b>Config</b></span><div class="h2">Settings</div></div></div>
  <div class="setgrid">${SETTINGS.map(row).join('')}
   ${inPause ? '' : `<div class="set wide"><label><b>Reset progress</b><small>Erase unlocks and best times</small></label><div class="ctl"><button class="btn sm danger" data-act="reset">Erase</button></div></div>`}
  </div>`;
}
let applyTimer = 0;
function applySettingsSoon(now) {
  saveSettings();
  clearTimeout(applyTimer);
  const go = () => { try { G.main?.applySettings?.(); } catch (e) { console.error('[ui.applySettings]', e); } };
  if (now) go(); else applyTimer = setTimeout(go, 120);
}
function onInput(e) {
  const t = e.target; if (!t.matches?.('input[type=range][data-set]')) return;
  const d = SETTINGS.find((x) => x.k === t.dataset.set); if (!d) return;
  const v = parseFloat(t.value); G.settings[d.k] = v;
  t.style.setProperty('--p', ((v - d.min) / (d.max - d.min)) * 100 + '%');
  const lab = $('#v-' + d.k, S.settings); if (lab) lab.textContent = d.fmt(v);
  if (d.k === 'volume' || d.k === 'music') { try { G.audio?.setVolumes?.(); } catch (er) {} }
  applySettingsSoon(false);
}

/* ---------------------------------------------------------------- DEAD */
function renderDead(data) {
  const reason = data.reason || G.failReason;
  const t = reason ? 'Mission Failed' : 'Signal Lost';
  S.dead.className = 'scr center' + (S.dead.classList.contains('on') ? ' on' : '');
  S.dead.innerHTML = `<span class="kicker" style="margin-bottom:14px">LANTERN // <b>Agent Ember</b> · ${esc(G.mission?.name || '')}</span>
   <div class="dead-t" data-t="${t}">${t}</div>
   <div class="dead-r">${esc(reason || 'Vital signs flatlined. Hale is calling it in.')}</div>
   <div class="row-btns"><button class="btn primary" data-act="retry" data-autofocus>Retry</button><button class="btn" data-act="quit">Quit to menu</button></div>`;
  G.failReason = null;
  try { G.audio?.music?.(null); } catch (e) {}
  sfx('fail');
}

/* ---------------------------------------------------------------- RESULTS */
function computeRating(st, m, diff) {
  const time = num(st.time, num(G.time));
  const par = num(m?.par, 300);
  const fired = num(st.shotsFired), hit = num(st.shotsHit);
  const acc = fired > 0 ? clamp(hit / fired, 0, 1) : 1;
  const kills = num(st.kills), hs = num(st.headshots);
  const intelT = Math.max(num(st.intelTotal), (m?.pickups || []).filter((p) => p.kind === 'intel').length);
  const intel = num(st.intel);
  let score = 0;
  score += time <= par ? 34 : 34 * clamp(par / time, 0, 1) ** 1.4;
  score += 24 * acc;
  score += st.stealth ? 20 : num(st.alarms) === 0 ? 11 : 0;
  score += intelT > 0 ? 12 * clamp(intel / intelT, 0, 1) : 12;
  score += kills > 0 ? 10 * clamp(hs / kills, 0, 1) * 1.6 : 10;
  score = Math.min(100, score + (diff === 2 ? 6 : diff === 0 ? -4 : 0));
  const r = score >= 90 ? 'S' : score >= 77 ? 'A' : score >= 62 ? 'B' : score >= 45 ? 'C' : 'D';
  return { r, score, time, par, acc, kills, hs, intel, intelT };
}
const RANK = { S: 5, A: 4, B: 3, C: 2, D: 1 };
function renderResults(data) {
  const ms = missionsList();
  const i = num(data.index, G.missionIndex | 0);
  const m = data.mission || ms[i] || G.mission || {};
  const st = data.stats || G.stats || {};
  const diff = clamp(G.difficulty | 0, 0, 2);
  const R = computeRating(st, m, diff);
  // save
  save = loadSave();
  let unlockedNew = false, newBest = false;
  if (i + 1 < ms.length && save.unlocked < i + 1) { save.unlocked = i + 1; unlockedNew = true; }
  if (i + 1 >= ms.length) save.unlocked = Math.max(save.unlocked, ms.length - 1);
  const id = m.id || 'm' + (i + 1);
  save.best[id] = save.best[id] || {};
  const prev = save.best[id][diff];
  if (!prev) { save.best[id][diff] = { time: R.time, rating: R.r }; newBest = true; }
  else {
    if (R.time < prev.time) { prev.time = R.time; newBest = true; }
    if (RANK[R.r] > (RANK[prev.rating] || 0)) { prev.rating = R.r; newBest = true; }
  }
  save.diff = diff;
  writeSave(save);

  const last = i + 1 >= ms.length;
  S.results.className = 'scr fx solid' + (S.results.classList.contains('on') ? ' on' : '');
  const stat = (lab, val, cls = '', small = '') => `<div class="stat"><span>${lab}</span><b class="${cls}">${val}</b>${small ? `<small>${small}</small>` : ''}</div>`;
  S.results.innerHTML = `
  <div class="topbar"><div class="ttl"><span class="kicker">Mission debrief · File <b>${pad2(i + 1)}</b> · ${esc(DIFFS[diff].n)}</span><div class="h1" style="font-size:clamp(26px,5vmin,52px)">${esc(m.name || 'Mission')}</div></div>
   <span class="tag ember">Complete</span></div>
  <div class="res">
    <div class="stats">
      ${stat('Time', fmtTime(R.time), R.time <= R.par ? 'good' : '', `Par ${fmtTime(R.par)}`)}
      ${stat('Accuracy', num(st.shotsFired) > 0 ? Math.round(R.acc * 100) + '%' : '—', R.acc >= 0.6 ? 'cy' : '', `${num(st.shotsHit)} / ${num(st.shotsFired)} rounds`)}
      ${stat('Eliminations', R.kills)}
      ${stat('Headshots', R.hs, R.hs > 0 ? 'cy' : '')}
      ${stat('Alarms', num(st.alarms), num(st.alarms) ? 'bad' : 'good')}
      ${stat('Stealth', st.stealth ? 'Ghosted' : 'Compromised', st.stealth ? 'good' : 'bad')}
      ${stat('Intel', `${R.intel} / ${R.intelT}`, R.intelT && R.intel >= R.intelT ? 'good' : '')}
      ${stat('Damage taken', Math.round(num(st.damageTaken)))}
    </div>
    <div class="rate">
      <span class="kicker">Field rating</span>
      <div class="stampR ${R.r}" id="rstamp">${R.r}</div>
      ${newBest ? '<div class="unlock newbest">New personal best</div>' : ''}
      ${unlockedNew ? `<div class="unlock">File ${pad2(i + 2)} declassified · ${esc(ms[i + 1]?.name || '')}</div>` : ''}
      <div class="outro">${esc(m.outro || 'Package secured. LANTERN thanks you for your discretion.')}</div>
    </div>
  </div>
  <div class="res-btns">
    <button class="btn ghost" data-act="menu">Menu</button>
    <button class="btn" data-act="replay">Replay</button>
    <button class="btn primary" data-act="next" data-autofocus>${last ? 'Epilogue' : 'Next mission'} ${ICON.next.replace('<svg', '<svg width="16" height="16"')}</button>
  </div>`;
  $$('.stat', S.results).forEach((s, k) => setTimeout(() => s.classList.add('in'), 140 + 90 * k));
  setTimeout(() => { $('#rstamp', S.results)?.classList.add('go'); sfx('stamp'); }, 140 + 90 * 8 + 200);
  try { G.audio?.music?.('menu'); } catch (e) {}
  sfx('success');
}

/* ---------------------------------------------------------------- CREDITS */
let creditsUserScroll = 0;
function renderCredits() {
  const ep = G.main?.campaign?.epilogue;
  let epHTML = '';
  if (ep) {
    let title = 'Epilogue', body = '';
    if (typeof ep === 'string') body = ep;
    else if (Array.isArray(ep)) body = ep.map((x) => (typeof x === 'string' ? x : Array.isArray(x) ? `${x[0]}: ${x[1]}` : x?.text || '')).join('\n\n');
    else { title = ep.title || title; body = Array.isArray(ep.text) ? ep.text.join('\n\n') : ep.text || ''; }
    epHTML = `<div class="epi"><h3>${esc(title)}</h3><span id="epityped"></span></div>`;
    typers.push({ el: null, sel: '#epityped', text: body, i: 0, speed: 70, done: false });
  }
  const roles = [['Direction & engine architecture', 'Claude · Architect'], ['World, lighting & effects', 'Claude · World'], ['Player, input & arsenal', 'Claude · Player'],
    ['VDX Security behaviour', 'Claude · AI'], ['Campaign & narrative', 'Claude · Campaign'], ['Interface & original score', 'Claude · UI / Audio']];
  S.credits.className = 'scr fx solid' + (S.credits.classList.contains('on') ? ' on' : '');
  S.credits.innerHTML = `
  <div class="topbar"><button class="backbtn" data-act="back" data-autofocus>${ICON.back}Back</button><div class="ttl" style="text-align:right"><span class="kicker">Operation Parallax · <b>Closed</b></span><div class="h2">Credits</div></div></div>
  <div class="roll" id="roll">
    ${epHTML}
    <div style="width:min(420px,80vw);margin:0 auto 5vh">${wordmarkSVG('wordmark')}</div>
    <div class="big">Built by a team of Claude agents <em>for Ryan</em></div>
    ${roles.map(([a, b]) => `<div class="grp"><span>${a}</span><b>${b}</b></div>`).join('')}
    <div class="grp"><span>Cast</span><b>Agent Ember · Director Mara Hale · Quill · Lucien Varga</b></div>
    <div class="grp"><span>Technology</span><b>Three.js · Web Audio · no assets, all procedural</b></div>
    <div class="grp" style="margin-top:8vh"><span>LANTERN</span><b style="color:var(--ember)">The switch is yours now.</b></div>
  </div>`;
  creditsUserScroll = 0;
  const roll = $('#roll', S.credits);
  roll?.addEventListener('wheel', () => (creditsUserScroll = 4), { passive: true });
  roll?.addEventListener('touchstart', () => (creditsUserScroll = 4), { passive: true });
}

/* =============================================================================
   input: clicks, keys, gamepad
   ============================================================================= */
function onClick(e) {
  const el = e.target.closest?.('[data-act]'); if (!el || !root.contains(el)) return;
  const act = el.dataset.act;
  try { G.audio?.unlock?.(); } catch (er) {}
  if (act !== 'skiptype' && act !== 'mission' && act !== 'locked') sfx(act === 'back' ? 'ui_back' : act === 'deploy' ? 'deploy' : 'ui_click');
  act_(act, el);
}
function act_(act, el) {
  const ms = missionsList();
  switch (act) {
    case 'continue': screen('difficulty', { index: nextUnlocked() }); break;
    case 'campaign': screen('difficulty', { index: 0 }); break;
    case 'select': screen('select', {}); break;
    case 'settings': screen('settings'); break;
    case 'credits': screen('credits'); break;
    case 'back': goBack(); break;
    case 'prev': scrollToCard(selIndex - 1); sfx('ui_tick'); break;
    case 'nextcard': scrollToCard(selIndex + 1); sfx('ui_tick'); break;
    case 'mission': {
      const i = +el.dataset.i;
      if (i !== selIndex && !G.isTouch) { scrollToCard(i); sfx('ui_tick'); break; }
      sfx('ui_click'); screen('difficulty', { index: i }); break;
    }
    case 'locked': { const i = +el.dataset.i; if (i !== selIndex) scrollToCard(i); sfx('denied'); break; }
    case 'diff': {
      const d = +el.dataset.d; G.difficulty = d; save.diff = d; writeSave(save);
      screen('briefing', { index: pendingDiffIndex }); break;
    }
    case 'bdiff': { briefDiff = +el.dataset.d; G.difficulty = briefDiff; renderBriefObjs(ms[curData.index] || {}); break; }
    case 'skiptype': for (const t of typers) if (!t.done) { t.i = t.text.length; } break;
    case 'deploy': {
      G.difficulty = briefDiff; save.diff = briefDiff; writeSave(save);
      try { G.audio?.unlock?.(); } catch (e) {}
      try { G.main?.startMission?.(curData.index | 0); } catch (e) { console.error('[ui.deploy]', e); }
      break;
    }
    case 'resume': try { G.main?.resume?.(); } catch (e) { console.error(e); } break;
    case 'pobj': { const p = $('#pobj', S.pause); p?.classList.toggle('on'); if (p) p.querySelector('ul').innerHTML = objListHTML(hud.objectives); break; }
    case 'restart': case 'retry': case 'replay': try { G.main?.restart?.(); } catch (e) { console.error(e); } break;
    case 'quit': case 'menu': try { G.main?.quit?.(); } catch (e) { console.error(e); screen('menu'); } break;
    case 'next': try { G.main?.next?.(); } catch (e) { console.error(e); } break;
    case 'tog': {
      const k = el.dataset.set; G.settings[k] = !G.settings[k];
      el.classList.toggle('on', !!G.settings[k]); el.setAttribute('aria-checked', String(!!G.settings[k]));
      applySettingsSoon(true); break;
    }
    case 'seg': {
      const k = el.dataset.set; G.settings[k] = el.dataset.v;
      $$(`[data-act="seg"][data-set="${k}"]`, S.settings).forEach((b) => b.classList.toggle('on', b === el));
      applySettingsSoon(true); break;
    }
    case 'reset': {
      if (!el.classList.contains('arm')) { el.classList.add('arm'); el.textContent = 'Confirm'; setTimeout(() => { el.classList.remove('arm'); el.textContent = 'Erase'; }, 3000); break; }
      save = { unlocked: 0, best: {}, diff: 1 }; writeSave(save); el.classList.remove('arm'); el.textContent = 'Erased'; sfx('denied'); break;
    }
  }
}

function visibleFocusables() {
  const s = S[cur]; if (!s) return [];
  return $$('button:not([disabled]),input[type=range]', s).filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden'; });
}
function navMove(dir) {
  if (cur === 'select' && (dir === 'left' || dir === 'right')) {
    const a = document.activeElement;
    if (!a || a.classList.contains('dcard') || a.classList.contains('car-nav') || !S.select.contains(a)) { scrollToCard(selIndex + (dir === 'left' ? -1 : 1)); sfx('ui_tick'); return; }
  }
  const items = visibleFocusables(); if (!items.length) return;
  const a = document.activeElement;
  if (!a || !items.includes(a)) { items[0].focus({ preventScroll: false }); return; }
  const ra = a.getBoundingClientRect(); const ax = ra.left + ra.width / 2, ay = ra.top + ra.height / 2;
  let best = null, bs = 1e9;
  for (const b of items) {
    if (b === a) continue;
    const r = b.getBoundingClientRect(); const bx = r.left + r.width / 2, by = r.top + r.height / 2;
    const dx = bx - ax, dy = by - ay;
    let main, side;
    if (dir === 'up') { if (r.bottom > ra.top + 2) continue; main = -dy; side = Math.abs(dx); }
    else if (dir === 'down') { if (r.top < ra.bottom - 2) continue; main = dy; side = Math.abs(dx); }
    else if (dir === 'left') { if (r.right > ra.left + 2) continue; main = -dx; side = Math.abs(dy); }
    else { if (r.left < ra.right - 2) continue; main = dx; side = Math.abs(dy); }
    const sc = main + side * 2.2;
    if (sc < bs) { bs = sc; best = b; }
  }
  if (best) { best.focus({ preventScroll: false }); sfx('ui_tick'); if (cur === 'select' && best.classList.contains('dcard')) scrollToCard(+best.dataset.i); }
}
function onKey(e) {
  if (!cur) return;
  if (cur === 'hud') {
    if ((e.key === 'Tab' || e.key === 'o' || e.key === 'O') && G.state === 'playing') { e.preventDefault(); toggleObjectives(); }
    return;
  }
  if (cur === 'loading') return;
  const a = document.activeElement;
  const isRange = a && a.matches?.('input[type=range]');
  const k = e.key;
  if (k === 'ArrowUp' || k === 'ArrowDown' || ((k === 'ArrowLeft' || k === 'ArrowRight') && !isRange)) {
    e.preventDefault(); navMove(k.slice(5).toLowerCase()); return;
  }
  if (k === 'Escape' || k === 'Backspace') {
    if (cur === 'pause') return; // main/input own pause toggling
    if (goBack()) {
      e.preventDefault();
      // settings opened from the pause menu: Esc goes back to the pause menu, it must not also resume the game
      if (G.state === 'paused') e.stopPropagation();
    }
    return;
  }
  if ((k === 'Enter' || k === ' ') && cur === 'briefing' && typers.some((t) => !t.done) && (!a || a === document.body)) { e.preventDefault(); act_('skiptype'); }
}

const pad = { prev: [], t: 0, dir: null };
function pollGamepad(dt) {
  let gp = null;
  try { const gps = navigator.getGamepads ? navigator.getGamepads() : []; for (const g of gps) if (g && g.connected) { gp = g; break; } } catch (e) { return; }
  if (!gp) return;
  const b = (i) => !!gp.buttons[i]?.pressed;
  const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
  let dir = b(12) || ay < -0.6 ? 'up' : b(13) || ay > 0.6 ? 'down' : b(14) || ax < -0.6 ? 'left' : b(15) || ax > 0.6 ? 'right' : null;
  if (dir) {
    if (dir !== pad.dir) { pad.t = 0.38; doPadDir(dir); }
    else { pad.t -= dt; if (pad.t <= 0) { pad.t = 0.14; doPadDir(dir); } }
  }
  pad.dir = dir;
  const edge = (i) => b(i) && !pad.prev[i];
  if (edge(0)) { const a = document.activeElement; if (a && S[cur]?.contains(a) && a.tagName === 'BUTTON') a.click(); else focusDefault(cur); }
  if (edge(1)) { if (cur === 'pause') act_('resume'); else goBack(); }
  if (cur === 'select') { if (edge(4)) act_('prev'); if (edge(5)) act_('nextcard'); }
  pad.prev = gp.buttons.map((x) => x.pressed);
}
function doPadDir(dir) {
  const a = document.activeElement;
  if (a && a.matches?.('input[type=range]') && (dir === 'left' || dir === 'right')) {
    const st = parseFloat(a.step) || 0.01; a.value = clamp(parseFloat(a.value) + (dir === 'left' ? -st : st) * 2, +a.min, +a.max);
    a.dispatchEvent(new Event('input', { bubbles: true })); return;
  }
  navMove(dir);
}

/* =============================================================================
   HUD
   ============================================================================= */
function buildHUD() {
  hudEl = document.createElement('div'); hudEl.id = 'hud';
  const ticks = []; for (let i = 0; i < 20; i++) ticks.push(i);
  hudEl.innerHTML = `
  <div class="vig" id="h-vig"></div><div class="vig hbv" id="h-hbv"></div><div class="alarmedge" id="h-aedge"></div>
  <div class="scope" id="h-scope"><div class="lens"></div><div class="mask"></div>
    <svg viewBox="-100 -100 200 200" fill="none">
      <circle r="99" stroke="rgba(0,0,0,.9)" stroke-width="2"/>
      <path d="M-100 0H-62M62 0H100M0 62V100M0 -100V-62" stroke="#050505" stroke-width="3" />
      <path d="M-100 0H-62M62 0H100M0 62V100M0 -100V-62" stroke="rgba(235,232,225,.18)" stroke-width="3.6" fill="none" stroke-opacity=".0"/>
      <path d="M-62 0H-7M7 0H62M0 -62V-7M0 7V62" stroke="rgba(235,232,225,.7)" stroke-width=".45"/>
      ${[-5, -4, -3, -2, -1, 1, 2, 3, 4, 5].map((k) => `<circle cx="${k * 10}" cy="0" r=".8" fill="rgba(235,232,225,.8)"/><circle cx="0" cy="${k * 10}" r=".8" fill="rgba(235,232,225,.8)"/>`).join('')}
      ${[1, 2, 3, 4].map((k) => `<path d="M-${4 - k * 0.5} ${k * 10 + 5}H${4 - k * 0.5}" stroke="rgba(235,232,225,.6)" stroke-width=".4"/>`).join('')}
      <circle r=".9" fill="#ff5a1f"/><circle r="4.5" stroke="rgba(255,90,31,.75)" stroke-width=".3"/>
      <path d="M-30 -30l-3 -3M30 -30l3 -3M-30 30l-3 3M30 30l3 3" stroke="rgba(83,220,255,.5)" stroke-width=".4"/>
    </svg>
    <div class="zl" id="h-zl">4×</div><div class="rd" id="h-rd">RNG —<br>WND 0.0</div></div>
  <div class="dmg" id="h-dmg">${'<i></i>'.repeat(6)}</div>
  <div class="xh" id="h-xh"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><i class="c"></i></div>
  <div class="hm" id="h-hm"><i></i><i></i><i></i><i></i></div><div class="hs" id="h-hs">HEADSHOT</div>
  <div class="ip" id="h-ip"><div class="ringwrap"><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" stroke="rgba(255,255,255,.18)" stroke-width="3" fill="rgba(6,8,10,.55)"/><circle id="h-ipr" cx="22" cy="22" r="18" stroke="#53dcff" stroke-width="3" fill="none" stroke-dasharray="113.1" stroke-dashoffset="113.1"/></svg><div class="key">${G.isTouch ? 'USE' : 'E'}</div></div><div class="lbl" id="h-ipl">Interact</div></div>
  <div class="tstack" id="h-tstack">
  <div class="compass" id="h-comp"><canvas id="h-compc"></canvas><div class="dist" id="h-cdist"></div></div>
  <div class="alarm" id="h-alarm"><i></i>Alarm · VDX network alerted<i></i></div>
  <div class="boss" id="h-boss"><div class="bn"><span id="h-bossn">Lucien Varga</span><span id="h-bossp">100%</span></div><div class="bb"><i class="lag" id="h-bossl"></i><i id="h-bossb"></i></div></div>
  </div><div class="srow" id="h-srow"></div>
  <div class="lstack" id="h-lstack"><div class="objs-hud glass" id="h-objs"><div class="hd"><b>■</b> Objectives <span id="h-objc"></span><span class="chev">▾</span></div><ul id="h-objl"></ul></div>
  <div class="toasts" id="h-toasts"></div></div>
  <div class="ostamp" id="h-ostamp"><b>Objective complete</b><span id="h-ostxt"></span></div>
  <div class="sub" id="h-sub"><span class="chip" id="h-chip">HALE</span><p id="h-subt"></p></div>
  <div class="hb" id="h-hb">
    <div class="lab"><span>Vitals</span><b id="h-hp">100</b></div>
    <div class="segbar"><i class="lag" id="h-hpl"></i><i id="h-hpb"></i></div>
    <div class="lab" style="margin-top:2px"><span>Armor</span><b class="ar" id="h-ar">0</b></div>
    <div class="segbar thin ar"><i id="h-arb"></i></div>
  </div>
  <div class="ammo" id="h-ammo"><div class="wn" id="h-wn">—</div><div class="ct"><span class="mag" id="h-mag">0</span><span class="res" id="h-res">/ 0</span></div>
    <div class="pips" id="h-pips"></div><div class="nades">${ICON.nade}<span id="h-nade">×0</span></div><div class="rl" id="h-rl">Reload</div></div>
  <div class="fps${debug ? ' on' : ''}" id="h-fps">-- fps</div>
  <div class="rotate" id="h-rot">${ICON.rotate}Rotate for best experience</div>`;
  root.appendChild(hudEl);
  for (const el of $$('[id^="h-"]', hudEl)) H[el.id.slice(2)] = el;
  H.dmgArcs = $$('i', H.dmg);
  H.srow.remove();
  H.objs.addEventListener('click', (e) => { e.stopPropagation(); toggleObjectives(); });
  H.objs.addEventListener('pointerdown', (e) => e.stopPropagation());
}
function layoutHUD() {
  const port = innerHeight > innerWidth && innerWidth < 760;
  const key = (port ? 'p' : 'l') + (G.isTouch ? 't' : 'd');
  if (hud.layout === key) return; hud.layout = key;
  hudEl.classList.toggle('port', port);
  const st = H.tstack;
  if (port) {
    H.srow.append(H.hb, H.ammo);
    st.append(H.comp, H.srow, H.objs, H.alarm, H.boss, H.sub, H.toasts); hudEl.append(H.rot);
  } else {
    H.srow.remove();
    st.append(H.comp, H.alarm, H.boss);
    if (G.isTouch) st.append(H.sub);
    else hudEl.append(H.sub);
    st.append(H.rot);
    H.lstack.append(H.objs, H.toasts);
    hudEl.append(H.hb, H.ammo);
  }
  hud.objCollapsed = port; H.objs.classList.toggle('col', port);
  if (H.objl) renderObjectives();
}
function toggleObjectives() { hud.objCollapsed = !hud.objCollapsed; hud.objOpenT = 0; H.objs.classList.toggle('col', hud.objCollapsed); }

function resetHUD() {
  Object.assign(hud, { objectives: [], interact: null, alarm: false, boss: null, zoom: false, zoomLevel: 1, hitT: 0, hsT: 0, flash: 0, sub: null, subT: 0, objCollapsed: false, objOpenT: 6, kick: 0, cache: {}, layout: null });
  hud.dmg.length = 0;
  hud.weapon = { id: '', name: '', mag: 0, reserve: 0, magSize: 0 }; hud.grenades = 0;
  if (!H.objl) return;
  H.objl.innerHTML = ''; H.objc.textContent = '';
  H.alarm.classList.remove('on'); H.aedge.classList.remove('on'); H.boss.classList.remove('on'); H.scope.classList.remove('on');
  H.sub.classList.remove('on'); H.toasts.innerHTML = ''; hud.toasts.length = 0; H.ip.classList.remove('on');
  H.objs.classList.remove('col');
}

function renderObjectives() {
  const list = hud.objectives;
  const firstOpen = list.findIndex((o) => !o.done && !o.failed && !o.optional);
  H.objl.innerHTML = list.map((o, i) => `<li class="${o.done ? 'done' : ''}${o.failed ? ' failed' : ''}${o.optional ? ' opt' : ''}${i === firstOpen ? ' cur' : ''}"><span class="box"></span><span>${esc(o.text)}</span></li>`).join('');
  const req = list.filter((o) => !o.optional); const done = req.filter((o) => o.done).length;
  H.objc.textContent = req.length ? `${done}/${req.length}` : '';
}

function toast(text, cls = '') {
  if (!H.toasts || !text) return;
  const el = document.createElement('div'); el.className = 'toast ' + cls; el.textContent = text;
  H.toasts.appendChild(el); hud.toasts.push({ el, t: 2.8 });
  while (hud.toasts.length > (hud.layout?.[0] === 'p' ? 1 : 4)) { const t = hud.toasts.shift(); t.el.remove(); }
}

function subscribe() {
  bus.on('objective:update', (d) => {
    hud.objectives = Array.isArray(d?.list) ? d.list.map((o) => ({ id: o.id, text: o.text, done: !!o.done, failed: !!o.failed, optional: !!o.optional })) : [];
    if (H.objl) { renderObjectives(); H.objs.classList.remove('flash'); void H.objs.offsetWidth; H.objs.classList.add('flash'); }
    if (hud.objCollapsed && hud.layout?.[0] !== 'p') { hud.objCollapsed = false; H.objs.classList.remove('col'); }
    hud.objOpenT = 7;
    const p = S.pause && $('#pobj ul', S.pause); if (p) p.innerHTML = objListHTML(hud.objectives);
  });
  bus.on('objective:complete', (d) => {
    if (!H.ostamp) return;
    H.ostxt.textContent = d?.text || '';
    H.ostamp.classList.remove('go'); void H.ostamp.offsetWidth; H.ostamp.classList.add('go');
  });
  bus.on('weapon:changed', (d) => {
    if (!d) return;
    hud.weapon = { id: d.id || '', name: d.name || WNAME[d.id] || d.id || '', mag: num(d.mag), reserve: num(d.reserve), magSize: num(d.magSize, num(G.weapons?.current?.mag, num(d.mag))), melee: d.kind === 'melee' || d.id === 'knife' };
    if (hud.weapon.magSize < hud.weapon.mag) hud.weapon.magSize = hud.weapon.mag;
    hud.cache.w = null;
  });
  bus.on('ammo', (d) => {
    if (!d) return;
    if (typeof d.magSize === 'number') hud.weapon.magSize = d.magSize;
    if (d.melee) hud.weapon.melee = true; else if (d.melee === false) hud.weapon.melee = false;
    if (typeof d.mag === 'number') { hud.weapon.mag = d.mag; if (d.mag > hud.weapon.magSize) hud.weapon.magSize = d.mag; }
    if (typeof d.reserve === 'number') hud.weapon.reserve = d.reserve;
    if (typeof d.grenades === 'number') hud.grenades = d.grenades;
  });
  bus.on('zoom', (d) => { hud.zoom = !!d?.on; hud.zoomLevel = num(d?.level, 1); hud.zoomScope = !!d?.scope; });
  bus.on('interact', (d) => { hud.interact = d && (d.label || d.progress != null) ? d : null; });
  bus.on('alarm', (d) => { hud.alarm = !!d?.on; if (H.alarm) { H.alarm.classList.toggle('on', hud.alarm); H.aedge.classList.toggle('on', hud.alarm); } });
  bus.on('boss', (d) => { hud.boss = d && typeof d === 'object' ? d : null; });
  bus.on('toast', (d) => toast(d?.text || (typeof d === 'string' ? d : '')));
  bus.on('pickup', (d) => {
    if (!d) return;
    let label = d.label;
    if (!label) {
      const k = d.kind;
      label = k === 'ammo' ? `${WNAME[d.id] || 'Ammo'} rounds +${num(d.amount)}` : k === 'weapon' ? `${WNAME[d.id] || d.id} acquired` : k === 'key' ? `${String(d.id || '').toUpperCase()} keycard` :
        k === 'intel' ? 'Intel recovered' : k === 'armor' ? `Armor +${num(d.amount, 25)}` : k === 'health' ? `Med kit +${num(d.amount, 25)}` : k === 'grenade' ? `Frag +${num(d.amount, 1)}` : String(k || 'Item');
    }
    toast(label, 'pk');
  });
  bus.on('enemy:hit', () => { hud.hitT = 0.22; hud.hitKill = false; });
  bus.on('enemy:killed', (d) => {
    if (d?.by && d.by !== 'player') return;
    hud.hitT = 0.42; hud.hitKill = true;
    if (d?.headshot) hud.hsT = 0.9;
  });
  bus.on('player:damaged', (d) => {
    hud.flash = Math.min(1, hud.flash + 0.35 + num(d?.amount) / 60);
    const p = d?.fromPos, pl = G.player;
    if (p && pl?.pos && typeof p.x === 'number') {
      const yaw = Math.atan2(-(p.x - pl.pos.x), -(p.z - pl.pos.z));
      let slot = hud.dmg.find((a) => Math.abs(angleDiff(a.yaw, yaw)) < 0.35);
      if (slot) { slot.t = 1; slot.yaw = yaw; } else { hud.dmg.push({ yaw, t: 1 }); if (hud.dmg.length > 6) hud.dmg.shift(); }
    }
  });
  bus.on('shot', (d) => { if (d?.by === 'player') hud.kick = Math.min(26, hud.kick + 7); });
  bus.on('dialog', (d) => {
    if (!d || !d.text) return;
    const who = String(d.who || '').toUpperCase();
    hud.sub = { who, text: d.text }; hud.subT = num(d.secs, clamp(1.6 + d.text.length / 15, 2.5, 9));
    if (!H.sub) return;
    H.chip.className = 'chip ' + (SPEAKERS[who] ? who : 'other');
    H.chip.innerHTML = esc(who || 'RADIO');
    H.subt.textContent = d.text;
  });
}

const tmpV = { x: 0, z: 0 };
function markerList() {
  let m = null;
  try { m = G.missions?.markerPositions?.(); } catch (e) { m = null; }
  if (!Array.isArray(m)) return null;
  const out = [];
  for (const it of m) {
    if (!it) continue;
    const p = it.isVector3 ? it : it.pos && typeof it.pos.x === 'number' ? it.pos : Array.isArray(it) ? { x: it[0], z: it[1] } : typeof it.x === 'number' ? it : null;
    if (p && typeof p.x === 'number' && typeof p.z === 'number') out.push({ x: p.x, z: p.z, color: it.color });
  }
  return out;
}

function drawCompass() {
  const cv = H.compc; const pl = G.player;
  const w = cv.clientWidth, h = cv.clientHeight; if (!w) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const yaw = num(pl?.yaw);
  const heading = ((-yaw * 180 / Math.PI) % 360 + 360) % 360;
  const span = 80, ppd = (w / 2) / span, cx = w / 2;
  // base line
  const grd = g.createLinearGradient(0, 0, w, 0);
  grd.addColorStop(0, 'rgba(233,230,223,0)'); grd.addColorStop(.2, 'rgba(233,230,223,.35)'); grd.addColorStop(.8, 'rgba(233,230,223,.35)'); grd.addColorStop(1, 'rgba(233,230,223,0)');
  g.fillStyle = grd; g.fillRect(0, 21, w, 1);
  const start = Math.ceil((heading - span) / 5) * 5;
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const CARD = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = start; d <= heading + span; d += 5) {
    const x = cx + (d - heading) * ppd; const a = 1 - Math.abs(d - heading) / span; if (a <= 0) continue;
    const dn = ((d % 360) + 360) % 360;
    g.globalAlpha = Math.min(1, a * 1.6);
    if (CARD[dn] !== undefined) {
      g.fillStyle = dn === 0 ? '#ff5a1f' : '#ebe8e1';
      g.font = `700 ${dn % 90 === 0 ? 14 : 11}px ${getComputedStyle(document.documentElement).getPropertyValue('--f-display') || 'sans-serif'}`;
      g.fillText(CARD[dn], x, 16);
      g.fillRect(x - .5, 19, 1, 6);
    } else if (dn % 15 === 0) {
      g.fillStyle = 'rgba(233,230,223,.55)'; g.font = '500 8.5px ui-monospace,Menlo,monospace'; g.fillText(String(dn), x, 15); g.fillRect(x - .5, 19, 1, 5);
    } else { g.fillStyle = 'rgba(233,230,223,.4)'; g.fillRect(x - .5, 20, 1, 3); }
  }
  g.globalAlpha = 1;
  // centre index
  g.fillStyle = '#ff5a1f'; g.beginPath(); g.moveTo(cx - 4, 28); g.lineTo(cx + 4, 28); g.lineTo(cx, 23); g.fill();
  g.font = '600 9px ui-monospace,Menlo,monospace'; g.fillStyle = 'rgba(233,230,223,.75)'; g.fillText(pad2(Math.round(heading) % 360).padStart(3, '0'), cx, 38);
  // objective markers
  const mk = markerList(); let nearest = Infinity;
  if (mk && pl?.pos) {
    for (const m of mk) {
      const dx = m.x - pl.pos.x, dz = m.z - pl.pos.z; const dist = Math.hypot(dx, dz); if (dist < nearest) nearest = dist;
      const bearing = ((-Math.atan2(-dx, -dz) * 180 / Math.PI) % 360 + 360) % 360;
      let delta = bearing - heading; delta = ((delta + 540) % 360) - 180;
      const off = Math.abs(delta) > span - 4;
      const x = cx + clamp(delta, -(span - 4), span - 4) * ppd;
      g.fillStyle = m.color || '#53dcff'; g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 1;
      g.beginPath();
      if (off) { const s = Math.sign(delta); g.moveTo(x + s * 6, 21); g.lineTo(x - s * 2, 15); g.lineTo(x - s * 2, 27); }
      else { g.moveTo(x, 13); g.lineTo(x + 6, 21); g.lineTo(x, 29); g.lineTo(x - 6, 21); }
      g.closePath(); g.fill(); g.stroke();
    }
  }
  const dtxt = isFinite(nearest) ? `${Math.round(nearest)} M` : '';
  if (hud.cache.dist !== dtxt) { H.cdist.textContent = dtxt; hud.cache.dist = dtxt; }
}

function updateHUD(dt) {
  const c = hud.cache; const pl = G.player || {};
  // health / armor
  const hp = clamp(num(pl.health, 100), 0, 100), ar = clamp(num(pl.armor, 0), 0, 100);
  if (c.hp !== hp) { H.hp.textContent = Math.ceil(hp); H.hpb.style.transform = `scaleX(${hp / 100})`; H.hpl.style.transform = `scaleX(${hp / 100})`; H.hb.classList.toggle('low', hp <= 25); c.hp = hp; }
  if (c.ar !== ar) { H.ar.textContent = Math.ceil(ar); H.arb.style.transform = `scaleX(${ar / 100})`; c.ar = ar; }
  // weapon
  const w = hud.weapon;
  if (!w.name) { const cw = G.weapons?.current; if (cw && typeof cw === 'object' && typeof cw.name === 'string') { w.name = cw.name; w.id = cw.id || w.id; } }
  const wkey = `${w.name}|${w.mag}|${w.reserve}|${w.magSize}|${hud.grenades}`;
  if (c.w !== wkey) {
    c.w = wkey;
    H.wn.textContent = w.name || '—';
    const melee = !!w.melee || w.id === 'knife';
    H.mag.textContent = melee ? '∞' : w.mag; H.res.textContent = melee ? '' : '/ ' + w.reserve;
    const ms = Math.max(1, w.magSize || w.mag || 1);
    H.mag.classList.toggle('low', !melee && w.mag > 0 && w.mag <= Math.ceil(ms * 0.25));
    H.mag.classList.toggle('empty', !melee && w.mag === 0);
    H.rl.classList.toggle('on', !melee && w.mag === 0 && w.reserve > 0);
    H.nade.textContent = '×' + hud.grenades;
    if (!G.isTouch && ms <= 60 && !melee) H.pips.innerHTML = Array.from({ length: ms }, (_, i) => `<i class="${i < w.mag ? '' : 'off'}"></i>`).join('');
    else H.pips.innerHTML = '';
  }
  // crosshair spread
  let spreadPx = 7;
  const cw = G.weapons?.current; const sp = typeof G.weapons?.spread === 'number' ? G.weapons.spread : cw && typeof cw === 'object' ? cw.spreadNow : undefined;
  const sp2 = typeof sp === 'number' ? sp : typeof G.weapons?.spreadNow === 'number' ? G.weapons.spreadNow : null;
  if (sp2 != null) { const fov = (G.camera?.fov || 72) * Math.PI / 360; spreadPx = 5 + Math.tan(sp2) / Math.tan(fov) * (innerHeight / 2); }
  else spreadPx = 7 + (pl.moving ? 8 : 0) + (pl.crouching ? -2 : 0);
  hud.kick = Math.max(0, hud.kick - dt * 60);
  hud.spread = lerp(hud.spread, clamp(spreadPx + hud.kick, 4, 90), Math.min(1, dt * 14));
  const scoped = hud.zoom && (hud.zoomScope || w.id === 'kestrel');
  const s = hud.spread * (hud.zoom && !scoped ? 0.55 : 1);
  const xhHide = scoped || G.state !== 'playing' || w.id === 'knife';
  const tgt = !!(G.player?.aimTarget && G.player.aimTarget.enemy);
  if (c.tgt !== tgt) { H.xh.classList.toggle('tgt', tgt); c.tgt = tgt; }
  if (c.xhHide !== xhHide) { H.xh.classList.toggle('hide', xhHide); c.xhHide = xhHide; }
  if (!xhHide) {
    const q = Math.round(s * 2) / 2;
    if (c.xs !== q) { c.xs = q; const [t, b, l, r] = H.xh.children; t.style.transform = `translateY(${-q - 9}px)`; b.style.transform = `translateY(${q}px)`; l.style.transform = `translateX(${-q - 9}px)`; r.style.transform = `translateX(${q}px)`; }
  }
  // scope
  if (c.scoped !== scoped) { H.scope.classList.toggle('on', scoped); c.scoped = scoped; }
  if (scoped) { const z = `${hud.zoomLevel || 4}×`; if (c.zl !== z) { H.zl.textContent = z; c.zl = z; } }
  // hitmarker
  if (hud.hitT > 0) {
    hud.hitT -= dt; const a = clamp(hud.hitT / 0.22, 0, 1);
    H.hm.style.opacity = a; H.hm.classList.toggle('kill', hud.hitKill);
    H.hm.style.transform = `scale(${1 + (1 - a) * 0.4})`;
  } else if (c.hm !== 0) { H.hm.style.opacity = 0; }
  if (hud.hsT > 0) { hud.hsT -= dt; H.hs.style.opacity = clamp(hud.hsT * 2, 0, 1); } else H.hs.style.opacity = 0;
  // damage arcs
  for (let i = 0; i < H.dmgArcs.length; i++) {
    const el = H.dmgArcs[i]; const a = hud.dmg[i];
    if (!a) { if (el._on) { el.style.opacity = 0; el._on = false; } continue; }
    a.t -= dt / 1.4;
    const rel = angleDiff(num(pl.yaw), a.yaw); // + = left
    el.style.transform = `rotate(${(-rel * 180 / Math.PI).toFixed(1)}deg)`; el.style.opacity = clamp(a.t, 0, 1); el._on = true;
  }
  hud.dmg = hud.dmg.filter((a) => a.t > 0);
  hud.flash = Math.max(0, hud.flash - dt * 1.6);
  const vo = Math.round(hud.flash * 100) / 100;
  if (c.vig !== vo) { H.vig.style.opacity = vo; c.vig = vo; }
  // low-health heartbeat
  if (hp > 0 && hp <= 30 && G.state === 'playing') {
    const rate = 0.55 + hp / 100; hud.beatT -= dt;
    if (hud.beatT <= 0) { hud.beatT = rate; hud.beat = 1; if (hp <= 25) sfx('heartbeat'); }
    hud.beat = Math.max(0, hud.beat - dt * 2.2);
    H.hbv.style.opacity = (0.22 + 0.45 * hud.beat * (1 - hp / 40)).toFixed(2);
  } else if (c.hb !== 0) { H.hbv.style.opacity = hp <= 0 ? 0.8 : 0; }
  // interact
  const ip = hud.interact;
  if (ip) {
    if (!H.ip.classList.contains('on')) H.ip.classList.add('on');
    const lbl = ip.label || 'Interact'; if (c.ipl !== lbl) { H.ipl.textContent = lbl; c.ipl = lbl; }
    H.ipr.style.strokeDashoffset = (113.1 * (1 - clamp(num(ip.progress), 0, 1))).toFixed(1);
  } else if (H.ip.classList.contains('on')) H.ip.classList.remove('on');
  // boss
  const bs = hud.boss;
  if (bs) {
    if (!H.boss.classList.contains('on')) H.boss.classList.add('on');
    const f = clamp(num(bs.hp) / Math.max(1, num(bs.max, 1)), 0, 1);
    if (c.bf !== f) { H.bossb.style.transform = `scaleX(${f})`; H.bossl.style.transform = `scaleX(${f})`; H.bossp.textContent = Math.ceil(f * 100) + '%'; H.bossn.textContent = bs.name || 'Lucien Varga'; c.bf = f; }
  } else if (H.boss.classList.contains('on')) H.boss.classList.remove('on');
  // subtitles
  if (hud.sub) {
    hud.subT -= dt;
    const on = hud.subT > 0 && G.settings.subtitles !== false;
    if (H.sub.classList.contains('on') !== on) H.sub.classList.toggle('on', on);
    if (hud.subT <= -0.4) hud.sub = null;
  } else if (H.sub.classList.contains('on')) H.sub.classList.remove('on');
  // toasts
  for (const t of hud.toasts) { t.t -= dt; if (t.t < 0.4 && !t.out) { t.el.classList.add('out'); t.out = true; } }
  while (hud.toasts.length && hud.toasts[0].t <= 0) hud.toasts.shift().el.remove();
  // objectives auto-collapse after a while (desktop keeps first line)
  if (hud.objOpenT > 0 && hud.layout?.[0] !== 'p') { hud.objOpenT -= dt; if (hud.objOpenT <= 0 && hud.objectives.length > 2 && !hud.objCollapsed) { hud.objCollapsed = true; H.objs.classList.add('col'); } }
  // compass
  const mk = true; if (mk) drawCompass();
  layoutHUD();
  // rotate hint
  const portrait = innerHeight > innerWidth * 1.05 && (G.isTouch || innerWidth < 700);
  if (portrait !== hud.wasPortrait) { hud.wasPortrait = portrait; hud.rotateT = 0; H.rot.classList.toggle('on', portrait); H.rot.classList.remove('fade'); }
  if (portrait) { hud.rotateT += dt; if (hud.rotateT > 6 && !H.rot.classList.contains('fade')) H.rot.classList.add('fade'); if (hud.rotateT > 6.7 && H.rot.classList.contains('on')) H.rot.classList.remove('on'); }
  if (debug) { const f = `${G.fps || '--'} fps · ${G.renderer?.info?.render?.calls ?? '-'} dc`; if (c.fps !== f) { H.fps.textContent = f; c.fps = f; } }
}

/* =============================================================================
   menu background — wireframe Earth, PARALLAX constellation, network arcs
   ============================================================================= */
let BG = null;
function hash3(x, y, z) { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t; const hh = (i, j, k) => hash3(xi + i, yi + j, zi + k);
  return L(L(L(hh(0, 0, 0), hh(1, 0, 0), u), L(hh(0, 1, 0), hh(1, 1, 0), u), v), L(L(hh(0, 0, 1), hh(1, 0, 1), u), L(hh(0, 1, 1), hh(1, 1, 1), u), v), w);
}
function fbm(x, y, z) { let a = 0, f = 1, amp = 0.5; for (let i = 0; i < 4; i++) { a += amp * vnoise(x * f, y * f, z * f); f *= 2.03; amp *= 0.5; } return a; }
function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32); const t = new THREE.CanvasTexture(c); return t;
}
function initBG() {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x05070a);
  const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 200); cam.position.set(0, 0.3, 7.2);
  const R = 1.45; const dot = dotTexture();
  const world = new THREE.Group(); scene.add(world); // positioned for layout
  const tilt = new THREE.Group(); tilt.rotation.z = 0.36; tilt.rotation.x = 0.18; world.add(tilt);
  const earth = new THREE.Group(); tilt.add(earth);
  // occluding core
  earth.add(new THREE.Mesh(new THREE.SphereGeometry(R * 0.985, 48, 32), new THREE.MeshBasicMaterial({ color: 0x06090d, toneMapped: false })));
  // lat/long graticule
  const gp = [];
  for (let lat = -75; lat <= 75; lat += 15) { const y = Math.sin(lat * Math.PI / 180) * R, r = Math.cos(lat * Math.PI / 180) * R; for (let i = 0; i < 96; i++) { const a = i / 96 * Math.PI * 2, b = (i + 1) / 96 * Math.PI * 2; gp.push(Math.cos(a) * r, y, Math.sin(a) * r, Math.cos(b) * r, y, Math.sin(b) * r); } }
  for (let lon = 0; lon < 180; lon += 15) { const ca = Math.cos(lon * Math.PI / 180), sa = Math.sin(lon * Math.PI / 180); for (let i = 0; i < 96; i++) { const a = i / 96 * Math.PI * 2, b = (i + 1) / 96 * Math.PI * 2; gp.push(Math.cos(a) * R * ca, Math.sin(a) * R, Math.cos(a) * R * sa, Math.cos(b) * R * ca, Math.sin(b) * R, Math.cos(b) * R * sa); } }
  const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
  earth.add(new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ color: 0x53dcff, transparent: true, opacity: 0.09, toneMapped: false, depthWrite: false })));
  // land dots (procedural continents)
  const land = [], cities = [], landN = [];
  const N = 14000, ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = ga * i; const x = Math.cos(th) * r, z = Math.sin(th) * r;
    const n = fbm(x * 1.6 + 7.3, y * 1.6 + 1.1, z * 1.6 + 3.7) - Math.abs(y) * 0.12;
    if (n > 0.53) { land.push(x * R * 1.003, y * R * 1.003, z * R * 1.003); landN.push([x, y, z]); if (hash3(x * 9, y * 9, z * 9) > 0.965) cities.push(x * R * 1.012, y * R * 1.012, z * R * 1.012); }
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(land, 3));
  earth.add(new THREE.Points(lg, new THREE.PointsMaterial({ color: 0x6fe4ff, size: 0.04, map: dot, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending })));
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cities, 3));
  const cityMat = new THREE.PointsMaterial({ color: 0xff7a3a, size: 0.07, map: dot, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
  earth.add(new THREE.Points(cg, cityMat));
  // atmosphere rim
  const atm = new THREE.Mesh(new THREE.SphereGeometry(R * 1.16, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { c1: { value: new THREE.Color(0x2ab8ff) }, c2: { value: new THREE.Color(0xff5a1f) } },
    vertexShader: 'varying vec3 vN; varying vec3 vW; void main(){ vN=normalize(normalMatrix*normal); vec4 p=modelViewMatrix*vec4(position,1.); vW=normalize(-p.xyz); gl_Position=projectionMatrix*p; }',
    fragmentShader: 'uniform vec3 c1; uniform vec3 c2; varying vec3 vN; varying vec3 vW; void main(){ float c=abs(dot(vN,vW)); float x=sqrt(max(0.,1.-c*c)); float a=pow(1.-smoothstep(0.80,1.0,x),2.4); float k=smoothstep(-0.7,0.9,vN.x*0.8+vN.y*0.4); gl_FragColor=vec4(mix(c1,c2,k)*a*0.9,a); }',
  }));
  tilt.add(atm);
  // orbits + satellites
  const sats = []; const orbitPts = [];
  const satGeo = new THREE.BoxGeometry(0.026, 0.026, 0.042), panelGeo = new THREE.BoxGeometry(0.12, 0.003, 0.026);
  const satI = new THREE.InstancedMesh(satGeo, new THREE.MeshBasicMaterial({ color: 0xffe2cf, toneMapped: false }), 10);
  const panI = new THREE.InstancedMesh(panelGeo, new THREE.MeshBasicMaterial({ color: 0xff5a1f, toneMapped: false }), 10);
  tilt.add(satI, panI);
  for (let i = 0; i < 10; i++) {
    const r = R * (1.32 + (i % 3) * 0.14 + Math.random() * 0.06); const inc = -0.9 + (i / 9) * 1.8 + (Math.random() - .5) * 0.2; const node = Math.random() * Math.PI * 2;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(inc, node, 0));
    sats.push({ r, q, a: Math.random() * Math.PI * 2, w: (0.09 + Math.random() * 0.08) * (i % 2 ? 1 : -1), p: new THREE.Vector3() });
    const v = new THREE.Vector3(), v2 = new THREE.Vector3();
    for (let k = 0; k < 128; k++) { const a = k / 128 * Math.PI * 2, b = (k + 1) / 128 * Math.PI * 2; v.set(Math.cos(a) * r, 0, Math.sin(a) * r).applyQuaternion(q); v2.set(Math.cos(b) * r, 0, Math.sin(b) * r).applyQuaternion(q); orbitPts.push(v.x, v.y, v.z, v2.x, v2.y, v2.z); }
  }
  const og = new THREE.BufferGeometry(); og.setAttribute('position', new THREE.Float32BufferAttribute(orbitPts, 3));
  tilt.add(new THREE.LineSegments(og, new THREE.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.06, toneMapped: false, depthWrite: false })));
  // constellation links + downlinks
  const linkPos = new Float32Array(60 * 6); const lkg = new THREE.BufferGeometry(); lkg.setAttribute('position', new THREE.BufferAttribute(linkPos, 3));
  const links = new THREE.LineSegments(lkg, new THREE.LineBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.35, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending }));
  tilt.add(links);
  // network arcs
  const arcs = []; const ARCN = 64;
  for (let i = 0; i < 12; i++) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((ARCN + 1) * 3), 3));
    const ln = new THREE.Line(g, new THREE.LineBasicMaterial({ color: i % 4 === 0 ? 0x53dcff : 0xff6a2a, transparent: true, opacity: 0.85, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    earth.add(ln); arcs.push({ ln, t: -Math.random() * 3, dur: 2.2 + Math.random() * 1.5 });
  }
  const seedArc = (arc) => {
    const A = landN[(Math.random() * landN.length) | 0] || [1, 0, 0]; let B = A, tries = 0;
    while (tries++ < 30) { B = landN[(Math.random() * landN.length) | 0] || [0, 1, 0]; const d = A[0] * B[0] + A[1] * B[1] + A[2] * B[2]; if (d < 0.85 && d > -0.2) break; }
    const a = new THREE.Vector3(...A), b = new THREE.Vector3(...B); const ang = a.angleTo(b);
    const pos = arc.ln.geometry.attributes.position;
    for (let k = 0; k <= ARCN; k++) { const t = k / ARCN; const v = a.clone().lerp(b, t).normalize(); const h = 1 + Math.sin(Math.PI * t) * (0.08 + ang * 0.22); v.multiplyScalar(R * h); pos.setXYZ(k, v.x, v.y, v.z); }
    pos.needsUpdate = true; arc.ln.geometry.computeBoundingSphere();
  };
  arcs.forEach(seedArc);
  // stars
  const sp = []; for (let i = 0; i < 1400; i++) { const v = new THREE.Vector3(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize().multiplyScalar(40 + Math.random() * 40); sp.push(v.x, v.y, v.z); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xbfd3e6, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.55, toneMapped: false, depthWrite: false }));
  scene.add(stars);
  // orbital ring of data ticks
  const ringG = new THREE.RingGeometry(R * 1.95, R * 1.96, 180, 1);
  const ring = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: 0x53dcff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, toneMapped: false, depthWrite: false }));
  ring.rotation.x = Math.PI / 2; tilt.add(ring);
  BG = { scene, cam, world, earth, tilt, sats, satI, panI, links, linkPos, arcs, seedArc, ARCN, cityMat, stars, t: 0, m: new THREE.Matrix4(), q: new THREE.Quaternion(), s: new THREE.Vector3(1, 1, 1), size: new THREE.Vector2() };
}
function renderMenuBackground(dt) {
  const r = G.renderer; if (!r) return;
  if (!BG) initBG();
  dt = Math.min(num(dt, 0.016), 0.05);
  const B = BG; B.t += dt;
  r.getSize(B.size); const aspect = B.size.x / Math.max(1, B.size.y);
  if (B.cam.aspect !== aspect) { B.cam.aspect = aspect; B.cam.updateProjectionMatrix(); }
  // layout: globe sits right of the menu on wide screens, high on portrait
  const menuish = cur === 'menu';
  let tx = 0, ty = 0, tz = 7.2;
  if (aspect >= 1.2) { tx = menuish ? Math.min(2.6, 0.95 * aspect) : 0; ty = 0.05; tz = aspect > 1.9 ? 6.6 : 7.2; }
  else { tx = 0; ty = menuish ? 1.05 : 0.4; tz = 7.2 / Math.max(0.5, aspect) * 0.62; }
  const k = Math.min(1, dt * 2.2);
  B.world.position.x = lerp(B.world.position.x, tx, k); B.world.position.y = lerp(B.world.position.y, ty, k); B.cam.position.z = lerp(B.cam.position.z, tz, k);
  B.earth.rotation.y += dt * 0.06;
  B.stars.rotation.y += dt * 0.004;
  B.cityMat.opacity = 0.7 + Math.sin(B.t * 2.3) * 0.2;
  // satellites
  const v = new THREE.Vector3();
  B.sats.forEach((s, i) => {
    s.a += s.w * dt; v.set(Math.cos(s.a) * s.r, 0, Math.sin(s.a) * s.r).applyQuaternion(s.q); s.p.copy(v);
    B.q.copy(s.q); B.m.compose(v, B.q, B.s); B.satI.setMatrixAt(i, B.m); B.panI.setMatrixAt(i, B.m);
  });
  B.satI.instanceMatrix.needsUpdate = true; B.panI.instanceMatrix.needsUpdate = true;
  // links between nearby satellites + downlink beams
  let n = 0; const P = B.linkPos;
  for (let i = 0; i < B.sats.length; i++) for (let j = i + 1; j < B.sats.length; j++) {
    if (n >= 50) break; const a = B.sats[i].p, b = B.sats[j].p; if (a.distanceTo(b) > 1.9) continue;
    P.set([a.x, a.y, a.z, b.x, b.y, b.z], n * 6); n++;
  }
  for (let i = 0; i < B.sats.length && n < 60; i++) {
    if (Math.sin(B.t * 0.7 + i * 1.7) < 0.6) continue; const a = B.sats[i].p; const g = a.clone().normalize().multiplyScalar(1.45);
    P.set([a.x, a.y, a.z, g.x, g.y, g.z], n * 6); n++;
  }
  B.links.geometry.setDrawRange(0, n * 2); B.links.geometry.attributes.position.needsUpdate = true;
  // arcs: grow head, then tail chases
  for (const a of B.arcs) {
    a.t += dt; const N = B.ARCN + 1;
    if (a.t < 0) { a.ln.visible = false; continue; }
    a.ln.visible = true;
    const p = a.t / a.dur;
    const head = clamp(p * 1.6, 0, 1), tail = clamp((p - 0.45) * 1.8, 0, 1);
    const s0 = Math.floor(tail * N), s1 = Math.max(s0 + 1, Math.floor(head * N));
    a.ln.geometry.setDrawRange(s0, s1 - s0);
    if (p >= 1) { a.t = -Math.random() * 1.5; a.dur = 2 + Math.random() * 1.6; B.seedArc(a); }
  }
  r.render(B.scene, B.cam);
}

/* =============================================================================
   per-frame
   ============================================================================= */
function update(dt) {
  dt = Math.min(num(dt, 0.016), 0.1);
  // typed text
  for (const t of typers) {
    if (t.done) continue;
    if (!t.el && t.sel) t.el = $(t.sel, S[cur]);
    if (!t.el) continue;
    const prev = Math.floor(t.i);
    t.i = Math.min(t.text.length, t.i + dt * t.speed);
    const n = Math.floor(t.i);
    if (n !== prev || !t.el._init) {
      t.el._init = true;
      t.el.innerHTML = redactify(t.text.slice(0, n)) + (n < t.text.length ? '<span class="caret"></span>' : '');
      if (n !== prev && (n % 4 === 0)) sfx('ui_type');
    }
    if (n >= t.text.length) { t.done = true; t.onDone?.(); }
  }
  if (cur === 'credits') {
    const roll = $('#roll', S.credits);
    if (roll) { if (creditsUserScroll > 0) creditsUserScroll -= dt; else { roll.style.scrollBehavior = 'auto'; roll._acc = (roll._acc || 0) + dt * 22; if (roll._acc >= 1) { roll.scrollTop += Math.floor(roll._acc); roll._acc -= Math.floor(roll._acc); } } }
  }
  if (cur && cur !== 'hud' && cur !== 'loading') pollGamepad(dt);
  if (hudEl && hudEl.classList.contains('on')) { try { updateHUD(dt); } catch (e) { if (!update._warned) { console.error('[ui.hud]', e); update._warned = true; } } }
}

/* =============================================================================
   public API
   ============================================================================= */
export const ui = {
  init() {
    G.ui = ui;
    try { window.__ksBus = bus; } catch (e) {}
    build();
    subscribe();
  },
  screen, update, loading, renderMenuBackground, toast,
  get current() { return cur; },
  // test / integration helpers
  _computeRating: computeRating,
};
