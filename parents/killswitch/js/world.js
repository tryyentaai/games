// KILLSWITCH world — level geometry, collision, pathing, doors, pickups, markers, sky & lighting.
// WORLD-agent owned. See CONTRACT.md "world".
import { THREE, G, bus, T, worldToCell, clamp, lerp } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

// ───────────────────────────── small math / noise ─────────────────────────────
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function ihash(x, y, z = 0) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function strHash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function vnoise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const n = (a, b, c) => ihash(xi + a, yi + b, zi + c);
  return lerp(lerp(lerp(n(0, 0, 0), n(1, 0, 0), u), lerp(n(0, 1, 0), n(1, 1, 0), u), v),
              lerp(lerp(n(0, 0, 1), n(1, 0, 1), u), lerp(n(0, 1, 1), n(1, 1, 1), u), v), w);
}
function fbm3(x, y, z, o = 3) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise3(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return s; }
const col3 = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };

// ───────────────────────────── THEMES ─────────────────────────────
// All palette + style decisions per theme live here.
const THEMES = {
  arctic: {
    sky: 'night', fog: ['#142238', 16, 95], aurora: 1,
    hemi: ['#a9c3ea', '#2a3442', 1.35], sun: ['#c4d6ff', 1.2, [0.45, 0.55, -0.5]], env: 0.6,
    accent: '#4fd8ff', accent2: '#ff7a2f', lamp: '#e6f3ff',
    wallA: { fn: 'panels', base: '#d0d7de', dark: '#3f4b57', stripe: '#1d8fd6' }, wallB: { fn: 'corrugated', base: '#8d9aa7' }, wallSurf: 'metal',
    floor: { fn: 'concrete', base: '#7e868e', frost: 0.55 }, alt: { fn: 'snow', base: '#e9f1f8' }, floorSurf: 'wall', altSurf: 'snow',
    ceil: { fn: 'ceilPanels', base: '#b9c2ca' },
    perim: 'cliff', rock: { fn: 'rock', base: '#5d6874' }, snowCap: true,
    crate: { fn: 'crateMetal', base: '#4c6c80', text: 'VDX-CS7' }, crateSurf: 'metal',
    desk: '#5a6672', veh: 'snowcat', vehColor: '#d9532a',
    water: 'ice', particles: 'snow', backdrop: 'mountains', bd: ['#1c2a40', '#6d84a3'], ground: 'alt',
    signs: ['COLD STORAGE 7', 'VD ARCTIC · SVALBARD', 'KEEP DOOR CLOSED'],
  },
  neon: {
    sky: 'night', fog: ['#1a1030', 12, 80],
    hemi: ['#7a5cc0', '#1c1222', 1.0], sun: ['#8fa0ff', 0.45, [-0.3, 0.6, 0.4]], env: 0.8,
    accent: '#ff2fb4', accent2: '#22e6ff', lamp: '#ffd2a0',
    wallA: { fn: 'concrete', base: '#5a5d66', ties: true, joints: 2, wet: true }, wallB: { fn: 'tiles', base: '#2a6c78' }, wallSurf: 'wall',
    floor: { fn: 'asphalt', base: '#2a2c33' }, alt: { fn: 'checker', base: '#3b3742', base2: '#9c96a3' }, floorSurf: 'wall', altSurf: 'wall',
    floorRough: 0.55,
    ceil: { fn: 'ceilPanels', base: '#2c2d33' },
    perim: 'city', crate: { fn: 'crateMetal', base: '#3c4654', text: 'LUMEN CARGO' }, crateSurf: 'metal',
    desk: '#33363d', veh: 'car', vehColor: '#b8183f',
    water: 'canal', particles: 'rain', backdrop: 'skyline', bd: ['#120a22', '#3a1d55'], ground: 'floor',
    litSigns: true,
    signs: ['DISTRICT 9 · KOWLOON-EAST', 'VARGA MOBILITY', 'NO LOITERING'],
  },
  rig: {
    sky: 'storm', fog: ['#3e4954', 12, 85],
    hemi: ['#8fa0b0', '#252b30', 1.25], sun: ['#d0dae4', 0.9, [-0.5, 0.6, 0.3]], env: 0.7,
    accent: '#ffb020', accent2: '#ff4d2a', lamp: '#ffe3b5',
    wallA: { fn: 'plates', base: '#6d7a82' }, wallB: { fn: 'corrugated', base: '#9a6338' }, wallSurf: 'metal',
    floor: { fn: 'diamond', base: '#6e7378' }, alt: { fn: 'grating', base: '#3d4246' }, floorSurf: 'metal', altSurf: 'metal',
    ceil: { fn: 'ceilIndustrial', base: '#4c5257' },
    perim: 'rail', crate: { fn: 'crateMetal', base: '#2c5c88', text: 'VD OFFSHORE' }, crateSurf: 'metal',
    desk: '#4b5258', veh: 'crane', vehColor: '#e3ad12',
    water: 'sea', particles: 'rain', backdrop: null, ground: null, ocean: true,
    signs: ['DECK 3 · MODULE C', 'MUSTER STATION', 'HARD HATS REQUIRED'],
  },
  desert: {
    sky: 'day', fog: ['#d8c4a4', 25, 140],
    hemi: ['#cfe0f4', '#8a6a48', 1.6], sun: ['#fff1d8', 3.2, [0.45, 0.8, 0.35]], env: 0.7,
    accent: '#ff8a2a', accent2: '#ffd34d', lamp: '#fff0d0',
    wallA: { fn: 'stucco', base: '#cfb38d' }, wallB: { fn: 'blocks', base: '#b98f5f', mortar: '#8d6a46' }, wallSurf: 'wall',
    floor: { fn: 'concrete', base: '#a9967c', joints: 2 }, alt: { fn: 'sand', base: '#d3b27e' }, floorSurf: 'wall', altSurf: 'snow',
    ceil: { fn: 'ceilPanels', base: '#a88f72' },
    perim: 'cliff', rock: { fn: 'rock', base: '#8f6a50' }, snowCap: false,
    crate: { fn: 'crateWood', base: '#9b6a3a', text: 'VDX ORDNANCE' }, crateSurf: 'wall',
    desk: '#7a5a3a', veh: 'truck', vehColor: '#8a845e',
    water: 'oasis', particles: 'dust', backdrop: 'mesas', bd: ['#b58a64', '#e8cfae'], ground: 'alt',
    signs: ['TEST RANGE · SITE K', 'VARGA DYNAMICS · FIELD OPS', 'LIVE FIRE AREA'],
  },
  tower: {
    sky: 'night', fog: ['#0e1426', 18, 110],
    hemi: ['#c8d2ee', '#3a332c', 1.15], sun: ['#9fb3ff', 0.5, [0.3, 0.5, -0.6]], env: 0.9,
    accent: '#ffc864', accent2: '#5ad2ff', lamp: '#fff4e2',
    wallA: { fn: 'stone', base: '#d6d1c8' }, wallB: { fn: 'slats', base: '#6b4a32' }, wallSurf: 'wall',
    floor: { fn: 'marble', base: '#d2cdc4' }, alt: { fn: 'carpet', base: '#262b38', base2: '#3a4256' }, floorSurf: 'wall', altSurf: 'wall',
    floorRough: 0.22,
    ceil: { fn: 'ceilPanels', base: '#e2e2df' },
    perim: 'rail', perimIndoor: 'glass', crate: { fn: 'crateMetal', base: '#50565f', text: 'VARGA HQ' }, crateSurf: 'metal',
    desk: '#2a2420', veh: 'generator', vehColor: '#9aa3ad',
    water: 'abyss', particles: 'dust', backdrop: 'skyline', bdLow: true, bd: ['#0b1022', '#2a3358'], ground: null,
    signs: ['VARGA TOWER · LEVEL 62', 'VARGA DYNAMICS', 'EXECUTIVE FLOOR'],
  },
  prison: {
    sky: 'dusk', fog: ['#3a3236', 14, 90],
    hemi: ['#a8a4b0', '#2a2622', 1.15], sun: ['#ffc890', 1.4, [-0.6, 0.35, 0.4]], env: 0.55,
    accent: '#ff5a2a', accent2: '#ffd040', lamp: '#ffcf8a',
    wallA: { fn: 'blocks', base: '#a5aaa2', lower: '#3c5848', mortar: '#7f847c' }, wallB: { fn: 'concrete', base: '#77797a', ties: true, joints: 2 }, wallSurf: 'wall',
    floor: { fn: 'concrete', base: '#6a6c6a', lines: '#d8b020', joints: 2 }, alt: { fn: 'grating', base: '#3a3c3c' }, floorSurf: 'wall', altSurf: 'metal',
    ceil: { fn: 'ceilIndustrial', base: '#5d6061' },
    perim: 'prisonwall', crate: { fn: 'crateWood', base: '#6d6a4c', text: 'BLOCK C SUPPLY' }, crateSurf: 'wall',
    desk: '#55595c', veh: 'truck', vehColor: '#d4d0c4',
    water: 'sewer', particles: 'dust', backdrop: 'hills', bd: ['#1c1a1e', '#4d4450'], ground: 'dirt',
    signs: ['CELL BLOCK C', 'BLACKWATER POINT · VDX', 'INMATES KEEP LEFT'],
  },
  andes: {
    sky: 'dusk', fog: ['#7a6a78', 20, 130],
    hemi: ['#b3c0dd', '#3a3032', 1.3], sun: ['#ffb070', 2.4, [-0.6, 0.22, -0.45]], env: 0.8,
    accent: '#ff6a1a', accent2: '#38e1ff', lamp: '#e8f4ff',
    wallA: { fn: 'tech', base: '#30353c', glow: '#ff6a1a' }, wallB: { fn: 'hexWall', base: '#3b4048' }, wallSurf: 'metal',
    floor: { fn: 'hexplate', base: '#4b5057' }, alt: { fn: 'snow', base: '#eef2f8' }, floorSurf: 'metal', altSurf: 'snow',
    ceil: { fn: 'ceilIndustrial', base: '#2a2d32' },
    perim: 'cliff', rock: { fn: 'rock', base: '#5a5552' }, snowCap: true,
    crate: { fn: 'crateMetal', base: '#2b2f35', text: 'PARALLAX', stripe: '#ff6a1a' }, crateSurf: 'metal',
    desk: '#2d3036', veh: 'uplink', vehColor: '#3a3f46',
    water: 'abyss', particles: 'snow', backdrop: 'mountains', bd: ['#3c3850', '#b38f98'], ground: 'alt',
    signs: ['PARALLAX UPLINK · ANDES-1', 'VARGA DYNAMICS', 'ELEVATION 5,120 M'],
  },
};

const SKIES = {
  night: { top: '#02040b', bot: '#05070c', stars: 1, moon: 1, sunSize: 0.0016, haze: 0.5, clouds: 0.15, cloudCol: '#1c2333' },
  dusk: { top: '#1d2b5a', bot: '#1a1418', stars: 0.25, moon: 0, sunSize: 0.0035, haze: 1.6, clouds: 0.45, cloudCol: '#6b4a5a' },
  day: { top: '#2a6cc4', bot: '#a38e74', stars: 0, moon: 0, sunSize: 0.0025, haze: 1.3, clouds: 0.35, cloudCol: '#ffffff' },
  storm: { top: '#151a21', bot: '#0d1014', stars: 0, moon: 0, sunSize: 0.0, haze: 0.2, clouds: 1, cloudCol: '#3b444f', storm: 1 },
  indoor: { top: '#06080d', bot: '#06080d', stars: 0.4, moon: 0, sunSize: 0.0, haze: 0.2, clouds: 0, cloudCol: '#222' },
};

// ───────────────────────────── canvas painting kit ─────────────────────────────
const mkCanvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d', { willReadFrequently: true }); return c; };
let NOISE = null;
// smooth, tileable fbm noise tile (128px, periodic) used for low-frequency variation
function noiseTile() {
  if (NOISE) return NOISE;
  const N = 128, f = new Float32Array(N * N), R = mulberry32(99);
  for (const [cells, amp] of [[4, 1], [8, 0.55], [16, 0.3], [32, 0.15]]) {
    const g = new Float32Array(cells * cells); for (let i = 0; i < g.length; i++) g[i] = R();
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = x / N * cells, fy = y / N * cells, x0 = Math.floor(fx), y0 = Math.floor(fy); let u = fx - x0, v = fy - y0; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const a = g[y0 * cells + x0], b = g[y0 * cells + (x0 + 1) % cells], c = g[((y0 + 1) % cells) * cells + x0], d = g[((y0 + 1) % cells) * cells + (x0 + 1) % cells];
      f[y * N + x] += amp * lerp(lerp(a, b, u), lerp(c, d, u), v);
    }
  }
  let mn = 1e9, mx = -1e9; for (const v of f) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
  const c = mkCanvas(N), x = c.getContext('2d'), id = x.createImageData(N, N);
  for (let i = 0; i < N * N; i++) { const v = (f[i] - mn) / (mx - mn) * 255; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
  x.putImageData(id, 0, 0); return (NOISE = c);
}
// low-frequency blotches: tile the periodic noise at ~`scale` px feature size (seamless on the canvas)
function blotch(x, S, a, scale, op = 'overlay', seed = 0) {
  x.save(); x.globalAlpha = a; x.globalCompositeOperation = op; x.imageSmoothingEnabled = true;
  const k = Math.max(1, Math.round(S / scale)), sz = S / k, off = ((seed * 37) % 97) / 97 * sz, offy = ((seed * 53) % 89) / 89 * sz, n = noiseTile();
  for (let j = -1; j <= k; j++) for (let i = -1; i <= k; i++) x.drawImage(n, i * sz + off, j * sz + offy, sz, sz);
  x.restore();
}
function grain(x, S, amt, seed = 1, H = S) {
  const id = x.getImageData(0, 0, S, H), d = id.data, R = mulberry32(seed);
  for (let i = 0; i < d.length; i += 4) { const n = (R() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  x.putImageData(id, 0, 0);
}
function line(x, a, b, c, d) { x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke(); }
function seam(x, x0, y0, x1, y1, w) {
  x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = w; line(x, x0, y0, x1, y1);
  const h = y0 === y1; x.strokeStyle = 'rgba(255,255,255,0.17)'; x.lineWidth = w * 0.5;
  line(x, x0 + (h ? 0 : w * 0.9), y0 + (h ? w * 0.9 : 0), x1 + (h ? 0 : w * 0.9), y1 + (h ? w * 0.9 : 0));
}
function rivet(x, cx, cy, r) {
  const g = x.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
  g.addColorStop(0, 'rgba(255,255,255,0.75)'); g.addColorStop(0.55, 'rgba(140,140,140,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill();
}
function streaks(x, S, R, n, rgb, a, fromBottom = false) {
  for (let i = 0; i < n; i++) {
    const sx = R() * S, len = S * (0.08 + R() * 0.45), w = 1 + R() * S / 90, y0 = fromBottom ? S - len : 0;
    const g = x.createLinearGradient(0, fromBottom ? S : 0, 0, fromBottom ? S - len : len);
    g.addColorStop(0, `rgba(${rgb},${a * (0.4 + R() * 0.6)})`); g.addColorStop(1, `rgba(${rgb},0)`);
    x.fillStyle = g; x.fillRect(sx, y0, w, len);
  }
}
function cracks(x, R, S, n, a = 0.45) {
  const u = S / 512; x.lineWidth = 1.1 * u;
  for (let i = 0; i < n; i++) {
    let px = R() * S, py = R() * S, ang = R() * TAU; x.strokeStyle = `rgba(0,0,0,${a})`; x.beginPath(); x.moveTo(px, py);
    for (let k = 0; k < 8 + R() * 8; k++) { ang += (R() - 0.5) * 1.3; px += Math.cos(ang) * (5 + R() * 16) * u; py += Math.sin(ang) * (5 + R() * 16) * u; x.lineTo(px, py); }
    x.stroke();
  }
}
function stains(x, R, S, n, rgb, a) {
  for (let i = 0; i < n; i++) {
    const cx = R() * S, cy = R() * S, r = S * (0.04 + R() * 0.16), g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(${rgb},${a * R()})`); g.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
}
const FONT = (px, w = 900) => `${w} ${px}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
function stencil(x, text, cx, cy, px, color, a = 1, w = 900) { x.save(); x.globalAlpha = a; x.fillStyle = color; x.font = FONT(px, w); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, cx, cy); x.restore(); }
function hazard(x, x0, y0, w, h, s, c1 = '#f2b705', c2 = '#161616') {
  x.save(); x.beginPath(); x.rect(x0, y0, w, h); x.clip(); x.fillStyle = c1; x.fillRect(x0, y0, w, h); x.fillStyle = c2;
  for (let k = -h; k < w + h; k += s * 2) { x.beginPath(); x.moveTo(x0 + k, y0 + h); x.lineTo(x0 + k + s, y0 + h); x.lineTo(x0 + k + s + h, y0); x.lineTo(x0 + k + h, y0); x.fill(); }
  x.restore();
}
function vgrad(x, S, y0, y1, c0, c1) { const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, c0); g.addColorStop(1, c1); x.fillStyle = g; x.fillRect(0, y0, S, y1 - y0); }
function rgbOf(hex) { const c = new THREE.Color(hex); return `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`; } // note: hex parsed as sRGB→linear; ok for subtle tints

// normal map from luminance (tileable)
function normalMap(src, strength) {
  const w = src.width, h = src.height, sd = src.getContext('2d').getImageData(0, 0, w, h).data;
  const out = mkCanvas(w, h), ox = out.getContext('2d'), od = ox.createImageData(w, h), o = od.data, L = new Float32Array(w * h);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) L[i] = (sd[j] * 0.3 + sd[j + 1] * 0.59 + sd[j + 2] * 0.11) / 255;
  for (let y = 0; y < h; y++) {
    const yu = ((y - 1 + h) % h) * w, yd = ((y + 1) % h) * w, yr = y * w;
    for (let x = 0; x < w; x++) {
      const xl = (x - 1 + w) % w, xr = (x + 1) % w;
      const dx = (L[yr + xl] - L[yr + xr]) * strength, dy = (L[yd + x] - L[yu + x]) * strength, inv = 1 / Math.sqrt(dx * dx + dy * dy + 1), k = (yr + x) * 4;
      o[k] = (dx * inv * 0.5 + 0.5) * 255; o[k + 1] = (dy * inv * 0.5 + 0.5) * 255; o[k + 2] = (inv * 0.5 + 0.5) * 255; o[k + 3] = 255;
    }
  }
  ox.putImageData(od, 0, 0); return out;
}

// ───────────────────────────── painters (each returns {map, emi?, rough?, n}) ─────────────────────────────
const PAINT = {
  panels(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.22, S, 'overlay', seed); blotch(x, S, 0.12, S / 3, 'soft-light', seed + 3);
    x.fillStyle = p.dark || '#333'; x.fillRect(0, S * 0.9, S, S * 0.1);
    if (p.stripe) { x.fillStyle = p.stripe; x.fillRect(0, S * 0.555, S, S * 0.04); x.fillStyle = 'rgba(255,255,255,0.25)'; x.fillRect(0, S * 0.555, S, 2 * u); }
    const cols = 2, rows = 3;
    for (let i = 0; i <= cols; i++) seam(x, i * S / cols, 0, i * S / cols, S * 0.9, 4 * u);
    for (let j = 0; j <= rows; j++) seam(x, 0, j * S * 0.9 / rows, S, j * S * 0.9 / rows, 4 * u);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const X = i * S / cols, Y = j * S * 0.9 / rows, w = S / cols, h = S * 0.9 / rows;
      for (const [a, b] of [[12, 12], [w - 12, 12], [12, h - 12], [w - 12, h - 12]]) rivet(x, X + a * u, Y + b * u, 3.2 * u);
    }
    stencil(x, 'VD-' + (10 + Math.floor(R() * 89)), S * 0.25, S * 0.48, 18 * u, 'rgba(0,0,0,0.45)');
    vgrad(x, S, S * 0.6, S, 'rgba(25,20,15,0)', 'rgba(25,20,15,0.35)');
    streaks(x, S, R, 26, '40,34,28', 0.12);
    grain(x, S, 12, seed); return { map: c, n: 2.4 };
  },
  corrugated(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), R = mulberry32(seed), ribs = 20;
    x.fillStyle = p.base; x.fillRect(0, 0, S, S);
    for (let i = 0; i < ribs; i++) {
      const g = x.createLinearGradient(i * S / ribs, 0, (i + 1) * S / ribs, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.35)'); g.addColorStop(0.35, 'rgba(255,255,255,0.18)'); g.addColorStop(0.6, 'rgba(255,255,255,0.05)'); g.addColorStop(1, 'rgba(0,0,0,0.35)');
      x.fillStyle = g; x.fillRect(i * S / ribs, 0, S / ribs, S);
    }
    blotch(x, S, 0.3, S, 'overlay', seed); stains(x, R, S, 10, '90,50,20', 0.35);
    streaks(x, S, R, 30, '70,40,20', 0.25); vgrad(x, S, S * 0.75, S, 'rgba(20,15,10,0)', 'rgba(20,15,10,0.45)');
    grain(x, S, 14, seed); return { map: c, n: 3.2 };
  },
  concrete(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = p.base; x.fillRect(0, 0, S, S);
    blotch(x, S, 0.4, S, 'overlay', seed); blotch(x, S, 0.25, S / 4, 'soft-light', seed + 1);
    stains(x, R, S, 14, '20,20,22', 0.25);
    const n = p.joints || 2; x.strokeStyle = 'rgba(0,0,0,0.38)'; x.lineWidth = 2.5 * u;
    for (let i = 0; i <= n; i++) { line(x, i * S / n, 0, i * S / n, S); line(x, 0, i * S / n, S, i * S / n); }
    if (p.ties) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (const [a, b] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const cx = (i + a) * S / n, cy = (j + b) * S / n; x.fillStyle = 'rgba(0,0,0,0.45)'; x.beginPath(); x.arc(cx, cy, 4 * u, 0, TAU); x.fill();
      x.fillStyle = 'rgba(255,255,255,0.12)'; x.beginPath(); x.arc(cx + u, cy + u, 4 * u, 0, Math.PI); x.fill();
    }
    cracks(x, R, S, 5);
    if (p.lines) { x.fillStyle = p.lines; x.globalAlpha = 0.8; x.fillRect(0, S * 0.06, S, 10 * u); x.globalAlpha = 1; blotch(x, S, 0.3, S / 2, 'multiply', seed + 7); }
    if (p.wet) { streaks(x, S, R, 40, '10,10,14', 0.3); }
    if (p.frost) { x.save(); x.globalAlpha = p.frost; for (let i = 0; i < 18; i++) { const cx = R() * S, cy = R() * S, r = S * (0.05 + R() * 0.14), g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, 'rgba(235,245,255,0.8)'); g.addColorStop(1, 'rgba(235,245,255,0)'); x.fillStyle = g; x.fillRect(cx - r, cy - r, 2 * r, 2 * r); } x.restore(); }
    grain(x, S, 22, seed); return { map: c, n: 2.2 };
  },
  plates(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.3, S, 'overlay', seed);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
      const X = i * S / 2, Y = j * S * 0.88 / 3, w = S / 2, h = S * 0.88 / 3; seam(x, X, Y, X + w, Y, 5 * u); seam(x, X, Y, X, Y + h, 5 * u);
      for (let k = 1; k < 8; k++) { rivet(x, X + k * w / 8, Y + 9 * u, 3 * u); }
    }
    hazard(x, 0, S * 0.88, S, S * 0.12, 26 * u);
    stains(x, R, S, 16, '120,60,20', 0.45); streaks(x, S, R, 50, '130,65,25', 0.35);
    for (let i = 0; i < 80; i++) { x.fillStyle = `rgba(${R() < 0.5 ? '200,200,200' : '60,40,30'},${0.3 * R()})`; x.fillRect(R() * S, R() * S, (2 + R() * 6) * u, (1 + R() * 4) * u); }
    stencil(x, 'D3-' + Math.floor(R() * 90 + 10), S * 0.75, S * 0.5, 22 * u, 'rgba(255,255,255,0.5)');
    grain(x, S, 14, seed); return { map: c, n: 2.8 };
  },
  stucco(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), R = mulberry32(seed);
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.45, S, 'overlay', seed); blotch(x, S, 0.3, S / 5, 'soft-light', seed + 2);
    stains(x, R, S, 12, '120,90,60', 0.3); cracks(x, R, S, 7, 0.35);
    vgrad(x, S, S * 0.7, S, 'rgba(110,80,50,0)', 'rgba(110,80,50,0.55)');
    x.fillStyle = 'rgba(60,40,25,0.5)'; x.fillRect(0, S * 0.94, S, S * 0.06);
    grain(x, S, 26, seed); return { map: c, n: 3 };
  },
  blocks(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed), rows = 10, cols = 4;
    x.fillStyle = p.mortar || '#777'; x.fillRect(0, 0, S, S);
    for (let j = 0; j < rows; j++) for (let i = -1; i < cols; i++) {
      const off = (j % 2) * S / cols / 2, X = i * S / cols + off, Y = j * S / rows;
      const low = p.lower && Y > S * 0.55; x.fillStyle = low ? p.lower : p.base; x.fillRect(X + 2.5 * u, Y + 2.5 * u, S / cols - 5 * u, S / rows - 5 * u);
      x.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,255,255'},${R() * 0.08})`; x.fillRect(X + 2.5 * u, Y + 2.5 * u, S / cols - 5 * u, S / rows - 5 * u);
    }
    if (p.lower) { x.fillStyle = 'rgba(255,255,255,0.2)'; x.fillRect(0, S * 0.6 - 2 * u, S, 3 * u); }
    blotch(x, S, 0.3, S, 'overlay', seed); stains(x, R, S, 8, '30,25,20', 0.3);
    vgrad(x, S, S * 0.8, S, 'rgba(20,18,15,0)', 'rgba(20,18,15,0.4)');
    grain(x, S, 18, seed); return { map: c, n: 3 };
  },
  slats(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed), n = 12;
    x.fillStyle = '#120c08'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < n; i++) {
      const X = i * S / n; x.fillStyle = p.base; x.fillRect(X + 3 * u, 0, S / n - 6 * u, S);
      x.globalAlpha = 0.35; for (let k = 0; k < 14; k++) { x.strokeStyle = R() < 0.5 ? '#2a1a10' : '#9a6a44'; x.lineWidth = u * (0.5 + R()); const gx = X + 3 * u + R() * (S / n - 6 * u); line(x, gx, 0, gx + (R() - 0.5) * 6 * u, S); } x.globalAlpha = 1;
      const g = x.createLinearGradient(X, 0, X + S / n, 0); g.addColorStop(0, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0.25)'); x.fillStyle = g; x.fillRect(X + 3 * u, 0, S / n - 6 * u, S);
    }
    x.fillStyle = '#1a1410'; x.fillRect(0, S * 0.94, S, S * 0.06);
    grain(x, S, 10, seed); return { map: c, n: 2 };
  },
  stone(S, p, seed) { // polished stone wall panels with gold reveal + emissive cove line
    const c = mkCanvas(S), x = c.getContext('2d'), e = mkCanvas(S), ex = e.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.25, S, 'overlay', seed);
    x.globalAlpha = 0.25; for (let i = 0; i < 9; i++) { x.strokeStyle = R() < 0.5 ? '#8a8378' : '#fff'; x.lineWidth = (0.8 + R() * 2) * u; x.beginPath(); let px = R() * S, py = R() * S; x.moveTo(px, py); for (let k = 0; k < 6; k++) { px += (R() - 0.3) * 90 * u; py += (R() - 0.5) * 60 * u; x.lineTo(px, py); } x.stroke(); } x.globalAlpha = 1;
    for (const yy of [0.32, 0.64]) seam(x, 0, S * yy, S, S * yy, 3 * u);
    seam(x, S / 2, 0, S / 2, S * 0.92, 3 * u); seam(x, 0, 0, 0, S * 0.92, 3 * u);
    x.fillStyle = '#20232a'; x.fillRect(0, S * 0.92, S, S * 0.08); x.fillStyle = '#c9a25a'; x.fillRect(0, S * 0.915, S, 3 * u);
    ex.fillStyle = '#000'; ex.fillRect(0, 0, S, S); ex.fillStyle = '#fff'; ex.fillRect(0, S * 0.915, S, 3 * u);
    grain(x, S, 6, seed); return { map: c, emi: e, n: 1.2 };
  },
  tiles(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed), n = 16;
    x.fillStyle = '#c8c8c0'; x.fillRect(0, 0, S, S);
    const base = new THREE.Color(p.base);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const k = 0.85 + R() * 0.3, cc = base.clone().multiplyScalar(k); x.fillStyle = '#' + cc.getHexString(THREE.LinearSRGBColorSpace);
      x.fillRect(i * S / n + 1.5 * u, j * S / n + 1.5 * u, S / n - 3 * u, S / n - 3 * u);
      x.fillStyle = 'rgba(255,255,255,0.15)'; x.fillRect(i * S / n + 2 * u, j * S / n + 2 * u, S / n - 8 * u, 3 * u);
    }
    x.fillStyle = 'rgba(20,20,20,0.85)'; x.fillRect(0, S * 0.9, S, S * 0.1);
    blotch(x, S, 0.3, S, 'overlay', seed); streaks(x, S, R, 30, '10,10,10', 0.3);
    grain(x, S, 10, seed); return { map: c, n: 2.2 };
  },
  tech(S, p, seed) { // dark graphite tech panels with glowing seams (emissive)
    const c = mkCanvas(S), x = c.getContext('2d'), e = mkCanvas(S), ex = e.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.2, S, 'overlay', seed);
    ex.fillStyle = '#000'; ex.fillRect(0, 0, S, S);
    const rects = [[0, 0, 0.5, 0.36], [0.5, 0, 0.5, 0.36], [0, 0.36, 0.34, 0.52], [0.34, 0.36, 0.66, 0.24], [0.34, 0.6, 0.66, 0.28], [0, 0.88, 1, 0.12]];
    for (const [a, b, w, h] of rects) {
      x.strokeStyle = 'rgba(0,0,0,0.7)'; x.lineWidth = 5 * u; x.strokeRect(a * S, b * S, w * S, h * S);
      x.strokeStyle = 'rgba(255,255,255,0.08)'; x.lineWidth = 1.5 * u; x.strokeRect(a * S + 4 * u, b * S + 4 * u, w * S - 8 * u, h * S - 8 * u);
      const g = x.createLinearGradient(0, b * S, 0, (b + h) * S); g.addColorStop(0, 'rgba(255,255,255,0.06)'); g.addColorStop(1, 'rgba(0,0,0,0.12)'); x.fillStyle = g; x.fillRect(a * S, b * S, w * S, h * S);
    }
    ex.fillStyle = '#fff'; x.fillStyle = p.glow;
    for (const [a, b, w] of [[0.06, 0.33, 0.3], [0.62, 0.33, 0.32], [0.4, 0.86, 0.5]]) { ex.fillRect(a * S, b * S, w * S, 4 * u); x.fillRect(a * S, b * S, w * S, 4 * u); }
    ex.fillRect(0.31 * S, 0.45 * S, 4 * u, 0.3 * S); x.fillRect(0.31 * S, 0.45 * S, 4 * u, 0.3 * S);
    stencil(x, 'PX-' + Math.floor(R() * 9 + 1), S * 0.17, S * 0.62, 20 * u, 'rgba(255,255,255,0.22)');
    grain(x, S, 8, seed); return { map: c, emi: e, n: 2.5 };
  },
  hexWall(S, p, seed) { const r = PAINT.hexplate(S, p, seed); const x = r.map.getContext('2d'); x.fillStyle = 'rgba(0,0,0,0.6)'; x.fillRect(0, S * 0.9, S, S * 0.1); return r; },
  // floors
  asphalt(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), rg = mkCanvas(S), rx = rg.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.35, S, 'overlay', seed);
    rx.fillStyle = '#d0d0d0'; rx.fillRect(0, 0, S, S);
    for (let i = 0; i < 6; i++) { // puddles: darker & glossy
      const cx = R() * S, cy = R() * S, rr = S * (0.06 + R() * 0.12);
      for (const [ctx, col] of [[x, 'rgba(8,8,16,0.32)'], [rx, 'rgba(30,30,30,1)']]) { const g = ctx.createRadialGradient(cx, cy, rr * 0.3, cx, cy, rr); g.addColorStop(0, col); g.addColorStop(1, col.replace(/[\d.]+\)$/, '0)')); ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, cy, rr * 1.4, rr, R() * 3, 0, TAU); ctx.fill(); }
    }
    x.fillStyle = 'rgba(230,220,180,0.55)'; for (let k = 0; k < 3; k++) x.fillRect(S * 0.49, k * S / 3 + 10 * u, 8 * u, S / 6);
    cracks(x, R, S, 4, 0.5); grain(x, S, 30, seed);
    return { map: c, rough: rg, n: 0.9 };
  },
  checker(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed), n = 8;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { x.fillStyle = (i + j) % 2 ? p.base : p.base2; x.fillRect(i * S / n, j * S / n, S / n, S / n); }
    x.strokeStyle = 'rgba(0,0,0,0.35)'; x.lineWidth = 1.5 * u; for (let i = 0; i <= n; i++) { line(x, i * S / n, 0, i * S / n, S); line(x, 0, i * S / n, S, i * S / n); }
    blotch(x, S, 0.35, S, 'overlay', seed); stains(x, R, S, 10, '10,10,10', 0.3); grain(x, S, 14, seed); return { map: c, n: 1.5 };
  },
  snow(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), R = mulberry32(seed);
    x.fillStyle = p.base || '#eef3f8'; x.fillRect(0, 0, S, S);
    blotch(x, S, 0.5, S, 'multiply', seed); x.fillStyle = 'rgba(235,242,250,0.45)'; x.fillRect(0, 0, S, S);
    blotch(x, S, 0.25, S / 4, 'soft-light', seed + 5);
    for (let i = 0; i < 400; i++) { x.fillStyle = `rgba(255,255,255,${R()})`; x.fillRect(R() * S, R() * S, 1.5, 1.5); }
    x.globalAlpha = 0.1; for (let i = 0; i < 10; i++) { x.fillStyle = '#7d93b0'; x.beginPath(); x.ellipse(R() * S, R() * S, S * 0.03, S * 0.012, R() * 3, 0, TAU); x.fill(); } x.globalAlpha = 1;
    grain(x, S, 10, seed); return { map: c, n: 1.6 };
  },
  sand(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.4, S, 'overlay', seed);
    x.globalAlpha = 0.18; x.lineWidth = 3 * u;
    for (let k = 0; k < 26; k++) { x.strokeStyle = k % 2 ? '#7a5a30' : '#fff2d0'; x.beginPath(); const y0 = k * S / 26; for (let xx = 0; xx <= S; xx += 8 * u) x.lineTo(xx, y0 + Math.sin(xx / S * TAU * 2 + k) * 6 * u); x.stroke(); }
    x.globalAlpha = 1; grain(x, S, 34, seed); return { map: c, n: 2 };
  },
  dirt(S, p, seed) { const r = PAINT.sand(S, { base: '#4e4a3c' }, seed); stains(r.map.getContext('2d'), mulberry32(seed), S, 14, '20,18,12', 0.4); return r; },
  carpet(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512;
    x.fillStyle = p.base; x.fillRect(0, 0, S, S);
    x.strokeStyle = p.base2; x.lineWidth = 3 * u; const n = 4;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const cx = (i + 0.5) * S / n, cy = (j + 0.5) * S / n, r = S / n * 0.36; x.beginPath(); x.moveTo(cx, cy - r); x.lineTo(cx + r, cy); x.lineTo(cx, cy + r); x.lineTo(cx - r, cy); x.closePath(); x.stroke(); }
    blotch(x, S, 0.2, S, 'overlay', seed); grain(x, S, 40, seed); return { map: c, n: 0.8 };
  },
  marble(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.3, S, 'overlay', seed);
    x.globalAlpha = 0.3; for (let i = 0; i < 14; i++) { x.strokeStyle = R() < 0.6 ? '#8b8478' : '#ffffff'; x.lineWidth = (0.6 + R() * 2.4) * u; x.beginPath(); let px = R() * S, py = R() * S; x.moveTo(px, py); for (let k = 0; k < 7; k++) { px += (R() - 0.2) * 70 * u; py += (R() - 0.5) * 70 * u; x.lineTo(px, py); } x.stroke(); } x.globalAlpha = 1;
    x.strokeStyle = 'rgba(60,50,40,0.5)'; x.lineWidth = 2 * u; line(x, S / 2, 0, S / 2, S); line(x, 0, S / 2, S, S / 2); line(x, 0, 0, S, 0); line(x, 0, 0, 0, S);
    grain(x, S, 6, seed); return { map: c, n: 0.8 };
  },
  diamond(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed), n = 22;
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.35, S, 'overlay', seed);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const cx = (i + 0.5 + (j % 2) * 0.5) * S / n, cy = (j + 0.5) * S / n; x.save(); x.translate(cx, cy); x.rotate((j % 2 ? 1 : -1) * 0.785);
      x.fillStyle = 'rgba(255,255,255,0.28)'; x.fillRect(-7 * u, -2 * u, 14 * u, 2 * u); x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(-7 * u, 0, 14 * u, 2 * u); x.restore();
    }
    seam(x, 0, 0, S, 0, 4 * u); seam(x, 0, 0, 0, S, 4 * u); seam(x, S / 2, 0, S / 2, S, 3 * u);
    stains(x, R, S, 10, '100,55,20', 0.35); hazard(x, 0, S - 18 * u, S, 18 * u, 18 * u);
    grain(x, S, 14, seed); return { map: c, n: 3.5 };
  },
  grating(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed), n = 26;
    x.fillStyle = '#07090a'; x.fillRect(0, 0, S, S);
    x.fillStyle = p.base; for (let i = 0; i < n; i++) { x.fillRect(i * S / n, 0, 4 * u, S); }
    for (let j = 0; j < n * 2; j++) { x.fillRect(0, j * S / n / 2, S, 2 * u); }
    x.fillStyle = 'rgba(255,255,255,0.18)'; for (let i = 0; i < n; i++) x.fillRect(i * S / n, 0, 1.3 * u, S);
    x.fillStyle = '#2a2d30'; x.fillRect(0, 0, S, 10 * u); x.fillRect(0, 0, 10 * u, S);
    stains(x, R, S, 10, '120,60,20', 0.3); grain(x, S, 10, seed); return { map: c, n: 4 };
  },
  hexplate(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed), r = S / 8;
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.25, S, 'overlay', seed);
    const hw = Math.sqrt(3) * r;
    for (let j = -1; j < S / (1.5 * r) + 1; j++) for (let i = -1; i < S / hw + 1; i++) {
      const cx = i * hw + (j % 2 ? hw / 2 : 0), cy = j * 1.5 * r; x.beginPath();
      for (let k = 0; k < 6; k++) { const a = k / 6 * TAU + Math.PI / 6; x.lineTo(cx + Math.cos(a) * (r - 2 * u), cy + Math.sin(a) * (r - 2 * u)); }
      x.closePath(); x.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '0,0,0'},${R() * 0.07})`; x.fill();
      x.strokeStyle = 'rgba(0,0,0,0.55)'; x.lineWidth = 3 * u; x.stroke();
    }
    grain(x, S, 12, seed); return { map: c, n: 2.6 };
  },
  ceilPanels(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed), n = 4;
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.2, S, 'overlay', seed);
    for (let i = 0; i < 260; i++) { x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(R() * S, R() * S, 2 * u, 2 * u); }
    x.strokeStyle = 'rgba(40,40,40,0.6)'; x.lineWidth = 5 * u; for (let i = 0; i <= n; i++) { line(x, i * S / n, 0, i * S / n, S); line(x, 0, i * S / n, S, i * S / n); }
    stains(x, R, S, 4, '90,70,40', 0.2); grain(x, S, 8, seed); return { map: c, n: 1.5 };
  },
  ceilIndustrial(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.3, S, 'overlay', seed);
    for (let i = 0; i < 2; i++) { x.fillStyle = 'rgba(0,0,0,0.45)'; x.fillRect(i * S / 2, 0, 26 * u, S); x.fillStyle = 'rgba(255,255,255,0.1)'; x.fillRect(i * S / 2, 0, 4 * u, S); }
    x.strokeStyle = 'rgba(0,0,0,0.3)'; x.lineWidth = 10 * u; line(x, 0, S * 0.3, S, S * 0.3); line(x, 0, S * 0.75, S, S * 0.75);
    stains(x, R, S, 8, '30,20,10', 0.3); grain(x, S, 12, seed); return { map: c, n: 2.5 };
  },
  // perimeter / misc
  rock(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.35, S, 'overlay', seed); blotch(x, S, 0.3, S / 3, 'overlay', seed + 4); blotch(x, S, 0.35, S / 8, 'soft-light', seed + 9);
    x.globalAlpha = 0.1; for (let k = 0; k < 14; k++) { x.strokeStyle = k % 2 ? '#000' : '#fff'; x.lineWidth = (1 + R() * 3) * u; x.beginPath(); const y0 = R() * S; for (let xx = 0; xx <= S; xx += 16 * u) x.lineTo(xx, y0 + (R() - 0.5) * 10 * u); x.stroke(); }
    x.globalAlpha = 1; cracks(x, R, S, 14, 0.6); grain(x, S, 30, seed); return { map: c, n: 4 };
  },
  facade(S, p, seed) { // city building facade (2 floors per tile) with lit windows → emissive
    const c = mkCanvas(S), x = c.getContext('2d'), e = mkCanvas(S), ex = e.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = '#16171d'; x.fillRect(0, 0, S, S); blotch(x, S, 0.3, S, 'overlay', seed); ex.fillStyle = '#000'; ex.fillRect(0, 0, S, S);
    const cols = 4, rows = 4;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const X = i * S / cols + 10 * u, Y = j * S / rows + 14 * u, w = S / cols - 20 * u, h = S / rows - 30 * u, lit = R() < 0.45;
      const warm = R() < 0.7, col = lit ? (warm ? `rgb(255,${190 + R() * 40 | 0},${110 + R() * 50 | 0})` : `rgb(${150 + R() * 60 | 0},210,255)`) : '#0a0c12';
      x.fillStyle = col; x.fillRect(X, Y, w, h); if (lit) { ex.fillStyle = col; ex.globalAlpha = 0.5 + R() * 0.5; ex.fillRect(X, Y, w, h); ex.globalAlpha = 1; x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(X + w * R(), Y, 3 * u, h); }
      x.fillStyle = 'rgba(255,255,255,0.08)'; x.fillRect(X, Y + h, w, 4 * u);
    }
    grain(x, S, 10, seed); return { map: c, emi: e, n: 1.2 };
  },
  chainlink(S) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, n = 16; x.clearRect(0, 0, S, S);
    x.strokeStyle = 'rgba(190,195,200,1)'; x.lineWidth = 2.2 * u;
    for (let i = -n; i < 2 * n; i++) { line(x, i * S / n, 0, i * S / n + S, S); line(x, i * S / n, S, i * S / n + S, 0); }
    x.fillStyle = '#9aa0a6'; x.fillRect(0, 0, S, 7 * u); x.fillRect(0, S - 7 * u, S, 7 * u);
    return { map: c, n: 0 };
  },
  crateWood(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed), n = 6;
    x.fillStyle = p.base; x.fillRect(0, 0, S, S);
    for (let i = 0; i < n; i++) { x.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,230,200'},${R() * 0.12})`; x.fillRect(0, i * S / n, S, S / n); x.strokeStyle = 'rgba(30,15,5,0.7)'; x.lineWidth = 3 * u; line(x, 0, i * S / n, S, i * S / n); }
    x.globalAlpha = 0.2; for (let k = 0; k < 60; k++) { x.strokeStyle = '#3a2010'; x.lineWidth = u; const y = R() * S; line(x, 0, y, S, y + (R() - 0.5) * 8 * u); } x.globalAlpha = 1;
    x.fillStyle = 'rgba(60,35,15,1)'; const b = 38 * u; x.fillRect(0, 0, S, b); x.fillRect(0, S - b, S, b); x.fillRect(0, 0, b, S); x.fillRect(S - b, 0, b, S);
    x.save(); x.translate(S / 2, S / 2); x.rotate(Math.atan2(S - 2 * b, S - 2 * b)); x.fillRect(-S * 0.7, -b / 2, S * 1.4, b); x.restore();
    stencil(x, p.text || 'VDX', S / 2, S * 0.3, 40 * u, 'rgba(20,10,5,0.75)');
    for (const [a, bb] of [[b / 2, b / 2], [S - b / 2, b / 2], [b / 2, S - b / 2], [S - b / 2, S - b / 2]]) rivet(x, a, bb, 6 * u);
    blotch(x, S, 0.25, S, 'overlay', seed); grain(x, S, 20, seed); return { map: c, n: 3 };
  },
  crateMetal(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = p.base; x.fillRect(0, 0, S, S); blotch(x, S, 0.3, S, 'overlay', seed);
    for (let i = 0; i < 9; i++) { const X = (i + 0.5) * S / 9; const g = x.createLinearGradient(X - 14 * u, 0, X + 14 * u, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.4, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0.3)'); x.fillStyle = g; x.fillRect(X - 14 * u, 30 * u, 28 * u, S - 60 * u); }
    x.fillStyle = '#23272b'; const b = 28 * u; x.fillRect(0, 0, S, b); x.fillRect(0, S - b, S, b); x.fillRect(0, 0, b, S); x.fillRect(S - b, 0, b, S);
    hazard(x, b, S - b - 22 * u, 90 * u, 22 * u, 12 * u, p.stripe || '#f2b705');
    x.fillStyle = 'rgba(240,240,235,0.85)'; x.fillRect(S * 0.2, S * 0.38, S * 0.6, S * 0.2);
    stencil(x, p.text || 'VDX', S / 2, S * 0.48, 40 * u, '#1d1f22');
    stencil(x, 'NET 1240 KG · ' + (100 + Math.floor(R() * 899)), S / 2, S * 0.68, 18 * u, 'rgba(255,255,255,0.6)', 1, 700);
    for (const [a, bb] of [[b / 2, b / 2], [S - b / 2, b / 2], [b / 2, S - b / 2], [S - b / 2, S - b / 2]]) rivet(x, a, bb, 7 * u);
    stains(x, R, S, 6, '20,15,10', 0.4); streaks(x, S, R, 14, '30,20,10', 0.2); grain(x, S, 14, seed); return { map: c, n: 2.5 };
  },
  metal(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), R = mulberry32(seed);
    x.fillStyle = '#b8bcc0'; x.fillRect(0, 0, S, S);
    x.globalAlpha = 0.07; for (let i = 0; i < 700; i++) { x.fillStyle = R() < 0.5 ? '#000' : '#fff'; x.fillRect(0, R() * S, S, 1); } x.globalAlpha = 1;
    blotch(x, S, 0.35, S, 'overlay', seed); stains(x, R, S, 8, '20,20,20', 0.25); grain(x, S, 10, seed); return { map: c, n: 1.2 };
  },
  door(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), u = S / 512;
    x.fillStyle = '#d8dcdf'; x.fillRect(0, 0, S, S); blotch(x, S, 0.25, S, 'overlay', seed);
    x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(40 * u, 60 * u, S - 80 * u, 150 * u);
    x.fillStyle = '#1c2228'; x.fillRect(60 * u, 80 * u, S - 120 * u, 110 * u);
    x.fillStyle = 'rgba(150,200,230,0.35)'; x.fillRect(66 * u, 86 * u, S - 132 * u, 30 * u);
    for (let i = 0; i < 5; i++) seam(x, 40 * u, (260 + i * 34) * u, S - 40 * u, (260 + i * 34) * u, 3 * u);
    hazard(x, 0, S - 48 * u, S, 48 * u, 24 * u);
    x.strokeStyle = 'rgba(0,0,0,0.6)'; x.lineWidth = 8 * u; x.strokeRect(4 * u, 4 * u, S - 8 * u, S - 8 * u);
    stencil(x, 'VDX', S / 2, 230 * u, 22 * u, 'rgba(0,0,0,0.5)');
    grain(x, S, 10, seed); return { map: c, n: 2 };
  },
  screen(S, p, seed) {
    const c = mkCanvas(S, S / 2), x = c.getContext('2d'), u = S / 512, R = mulberry32(seed), H = S / 2, ac = p.accent;
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#061a2c'); g.addColorStop(1, '#020812'); x.fillStyle = g; x.fillRect(0, 0, S, H);
    x.fillStyle = ac; x.font = FONT(20 * u); x.textBaseline = 'top'; x.fillText('VARGA//PARALLAX', 14 * u, 10 * u);
    x.font = `600 ${11 * u}px monospace`; x.fillStyle = 'rgba(140,220,255,0.85)';
    for (let i = 0; i < 12; i++) x.fillText(['> sync node ', '> uplink ', '> handshake ', '> GPS-spoof ', '> drone mesh '][i % 5] + (R() * 99999 | 0).toString(16) + (R() < 0.3 ? '  OK' : '  ...'), 14 * u, (40 + i * 15) * u);
    x.strokeStyle = ac; x.lineWidth = 2 * u; x.beginPath(); for (let i = 0; i < 40; i++) x.lineTo(S * 0.55 + i * 5.5 * u, H * 0.55 - Math.abs(Math.sin(i * 0.5 + R())) * 50 * u); x.stroke();
    x.strokeStyle = 'rgba(120,220,255,0.6)'; x.beginPath(); x.arc(S * 0.75, H * 0.75, 30 * u, 0, TAU * 0.78); x.stroke();
    stencil(x, '78%', S * 0.75, H * 0.75, 14 * u, '#bff');
    for (let y = 0; y < H; y += 3) { x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(0, y, S, 1); }
    return { map: c, emi: c, n: 0 };
  },
  rack(S, p, seed) {
    const c = mkCanvas(S), x = c.getContext('2d'), e = mkCanvas(S), ex = e.getContext('2d'), u = S / 512, R = mulberry32(seed);
    x.fillStyle = '#15181c'; x.fillRect(0, 0, S, S); ex.fillStyle = '#000'; ex.fillRect(0, 0, S, S);
    for (let j = 0; j < 16; j++) {
      const Y = 20 * u + j * 30 * u; x.fillStyle = '#23272d'; x.fillRect(16 * u, Y, S - 32 * u, 26 * u);
      x.fillStyle = '#0c0e10'; for (let k = 0; k < 18; k++) x.fillRect((150 + k * 16) * u, Y + 6 * u, 10 * u, 14 * u);
      for (let k = 0; k < 6; k++) { const col = ['#3cff7a', '#2fb8ff', '#ffb020', '#3cff7a', '#3cff7a', '#ff3b3b'][(R() * 6) | 0]; if (R() < 0.7) { for (const ctx of [x, ex]) { ctx.fillStyle = col; ctx.fillRect((30 + k * 18) * u, Y + 9 * u, 8 * u, 6 * u); } } }
    }
    return { map: c, emi: e, n: 1.5 };
  },
};

// ───────────────────────────── geometry batching ─────────────────────────────
class Batch {
  constructor(colors = false) { this.p = []; this.n = []; this.u = []; this.c = colors ? [] : null; this.i = []; }
  get vc() { return this.p.length / 3; }
  v(x, y, z, nx, ny, nz, u, w, col) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, w); if (this.c) { if (col) this.c.push(col[0], col[1], col[2]); else this.c.push(1, 1, 1); } }
  quad(a, b, c, d, n, uv, col) {
    const k = this.vc; uv = uv || [0, 0, 1, 0, 1, 1, 0, 1];
    this.v(a[0], a[1], a[2], n[0], n[1], n[2], uv[0], uv[1], col); this.v(b[0], b[1], b[2], n[0], n[1], n[2], uv[2], uv[3], col);
    this.v(c[0], c[1], c[2], n[0], n[1], n[2], uv[4], uv[5], col); this.v(d[0], d[1], d[2], n[0], n[1], n[2], uv[6], uv[7], col);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  // oriented box; o.ry rotation (rad), o.uv: 0 = fit (0..1 per face) | number = metres per uv | [su,sv]; o.skip 'px nx py ny pz nz'
  box(cx, cy, cz, sx, sy, sz, o = {}) {
    const ry = o.ry || 0, cs = Math.cos(ry), sn = Math.sin(ry), col = o.col, skip = o.skip || '';
    const su = Array.isArray(o.uv) ? o.uv[0] : o.uv || 0, sv = Array.isArray(o.uv) ? o.uv[1] : o.uv || 0;
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const P = (x, y, z) => [cx + x * cs + z * sn, cy + y, cz - x * sn + z * cs], N = (x, y, z) => [x * cs + z * sn, y, -x * sn + z * cs];
    const F = (name, q, n, w, h) => { if (skip.includes(name)) return; const uw = su ? w / su : 1, vh = sv ? h / sv : 1; this.quad(P(...q[0]), P(...q[1]), P(...q[2]), P(...q[3]), N(...n), [0, 0, uw, 0, uw, vh, 0, vh], col); };
    F('px', [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]], [1, 0, 0], sz, sy);
    F('nx', [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]], [-1, 0, 0], sz, sy);
    F('pz', [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]], [0, 0, 1], sx, sy);
    F('nz', [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]], [0, 0, -1], sx, sy);
    F('py', [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]], [0, 1, 0], sx, sz);
    F('ny', [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]], [0, -1, 0], sx, sz);
  }
  // append any BufferGeometry transformed by a Matrix4
  geo(g, m, col) {
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, k = this.vc, nm = new THREE.Matrix3().getNormalMatrix(m);
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m); if (nor) n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); else n.set(0, 1, 0);
      this.v(v.x, v.y, v.z, n.x, n.y, n.z, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0, col);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.i.push(k + g.index.getX(i)); else for (let i = 0; i < pos.count; i++) this.i.push(k + i);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); if (this.c) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.vc > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _s1 = new THREE.Vector3();
const M4 = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(_v1.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s1.set(sx, sy, sz));
const GEO = {}; // shared unit primitives for Batch.geo
function prim(name) {
  if (GEO[name]) return GEO[name];
  const g = { cyl: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 12), cyl6: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1), cone: () => new THREE.CylinderGeometry(0.1, 0.5, 1, 16, 1, true), sph: () => new THREE.SphereGeometry(0.5, 12, 8), ico: () => new THREE.IcosahedronGeometry(0.5, 1), torus: () => new THREE.TorusGeometry(0.5, 0.08, 6, 16), plane: () => new THREE.PlaneGeometry(1, 1) }[name]();
  return (GEO[name] = g);
}

// ───────────────────────────── world state ─────────────────────────────
const K_FLOOR = 0, K_WALL = 1, K_WATER = 2, K_DOOR = 3, K_PROP = 4;
const FLOORISH = new Set(['.', ',', 'S', 'E']);
const DOORS = new Set(['D', 'R', 'B', 'X']);
const PROPS = new Set(['c', 'C', 'P', 'k', 'T', 'r', 'v', 'W']);
const WNAMES = { whisper: 'Whisper', vespa: 'Vespa', sentinel: 'Sentinel', mauler: 'Mauler', kestrel: 'Kestrel', hammer: 'Hammer', frag: 'Frag', pulse: 'Pulse', knife: 'Knife' };
const WFULL = { whisper: 'Whisper pistol', vespa: 'Vespa SMG', sentinel: 'Sentinel rifle', mauler: 'Mauler shotgun', kestrel: 'Kestrel sniper rifle', hammer: 'Hammer LMG', pulse: 'Pulse EMP', knife: 'Combat knife' };
const AMMO_DEF = { whisper: 24, vespa: 64, sentinel: 60, mauler: 12, kestrel: 10, hammer: 100, pulse: 2 };

let S = null;        // current level state (null when cleared)
let RES = null;      // disposables

function newRes() { return { geos: new Set(), mats: new Set(), texs: new Set() }; }
const trackT = (t) => { RES.texs.add(t); return t; };
const trackM = (m) => { RES.mats.add(m); return m; };
const trackG = (g) => { RES.geos.add(g); return g; };

function canvasTex(cnv, srgb = true, rep = true) {
  const t = new THREE.CanvasTexture(cnv); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = Math.min(G.settings.quality === 'high' ? 8 : 2, G.renderer?.capabilities?.getMaxAnisotropy?.() || 1);
  return trackT(t);
}

// cached painted canvases per theme+quality (CPU side); GPU textures are rebuilt & disposed per mission
const PAINT_CACHE = new Map();
function painted(key, fn, size, p, seed, withNormal = true) {
  const k = key + '|' + size;
  let e = PAINT_CACHE.get(k);
  if (!e) { e = PAINT[fn](size, p, seed); if (withNormal && e.n) e.nrm = normalMap(e.map, e.n); PAINT_CACHE.set(k, e); }
  return { map: canvasTex(e.map), nrm: e.nrm ? canvasTex(e.nrm, false) : null, emi: e.emi ? canvasTex(e.emi) : null, rough: e.rough ? canvasTex(e.rough, false) : null };
}

// ───────────────────────────── utility textures (sprites / pools / beams / signs) ─────────────────────────────
function radialTex(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128, mid = null) {
  const c = mkCanvas(size), x = c.getContext('2d'), g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner); if (mid) g.addColorStop(0.35, mid); g.addColorStop(1, outer); x.fillStyle = g; x.fillRect(0, 0, size, size); return canvasTex(c, true, false);
}
function beamTex() {
  const c = mkCanvas(64, 256), x = c.getContext('2d');
  for (let i = 0; i < 64; i++) { const d = Math.abs(i - 31.5) / 32, a = Math.pow(1 - d, 2.2); const g = x.createLinearGradient(0, 256, 0, 0); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.6, `rgba(255,255,255,${a * 0.35})`); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(i, 0, 1, 256); }
  return canvasTex(c, true, false);
}
function coneTex() {
  const c = mkCanvas(32, 128), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 128); return canvasTex(c, true, false);
}
function waterNormalTex() {
  const k = 'waterN';
  let cnv = PAINT_CACHE.get(k);
  if (!cnv) {
    const Sz = 256, src = mkCanvas(Sz), x = src.getContext('2d'), id = x.createImageData(Sz, Sz);
    for (let y = 0; y < Sz; y++) for (let xx = 0; xx < Sz; xx++) {
      const a = xx / Sz * TAU, b = y / Sz * TAU; // periodic sum of waves
      const h = Math.sin(a * 3 + Math.sin(b * 2) * 1.5) * 0.35 + Math.sin(b * 5 + a * 2) * 0.25 + Math.sin((a + b) * 7) * 0.12 + Math.sin(a * 11 - b * 9) * 0.06;
      const v = (h * 0.5 + 0.5) * 255, i = (y * Sz + xx) * 4; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255;
    }
    x.putImageData(id, 0, 0); cnv = normalMap(src, 3); PAINT_CACHE.set(k, cnv);
  }
  return canvasTex(cnv, false, true);
}
// signage atlas: 2 cols x 8 rows of 512x128 tiles
function signAtlas(th, lit) {
  const key = 'signs|' + (lit ? 'lit|' : '') + th.signs.join('|') + G.settings.quality;
  let cnv = PAINT_CACHE.get(key);
  if (!cnv) {
    const W = G.settings.quality === 'high' ? 1024 : 512, u = W / 1024, tw = W / 2, tH = W / 8;
    cnv = mkCanvas(W, W); const x = cnv.getContext('2d');
    const tile = (i, fn) => { x.save(); x.translate((i % 2) * tw, Math.floor(i / 2) * tH); x.beginPath(); x.rect(0, 0, tw, tH); x.clip(); fn(); x.restore(); };
    const panel = (bg, fg, text, sub, px = 54) => {
      x.fillStyle = bg; x.fillRect(6 * u, 10 * u, tw - 12 * u, tH - 20 * u);
      x.strokeStyle = fg; x.lineWidth = 4 * u; x.strokeRect(14 * u, 18 * u, tw - 28 * u, tH - 36 * u);
      stencil(x, text, tw / 2, sub ? tH * 0.42 : tH / 2, px * u, fg); if (sub) stencil(x, sub, tw / 2, tH * 0.74, 20 * u, fg, 0.85, 700);
    };
    if (lit) {
      const neon = (text, col, px = 64) => { x.fillStyle = 'rgba(0,0,0,0)'; x.shadowColor = col; x.shadowBlur = 18 * u; x.font = FONT(px * u, 800); x.textAlign = 'center'; x.textBaseline = 'middle'; x.strokeStyle = col; x.lineWidth = 6 * u; x.strokeText(text, tw / 2, tH / 2); x.fillStyle = '#fff'; x.shadowBlur = 8 * u; x.fillText(text, tw / 2, tH / 2); x.shadowBlur = 0; };
      const L = [['VARGA', '#ff2fb4'], ['HOTEL LUMEN', '#22e6ff', 52], ['24H', '#ffd040'], ['NOODLE BAR', '#ff5a2a', 52], ['PARALLAX', '#9d6bff', 56], ['OPEN', '#3cff7a'], ['KARAOKE', '#ff2fb4', 56], ['VDX', '#22e6ff'], ['LUCKY 8', '#ffd040'], ['SECTOR 4', '#ff2fb4', 56], ['CYBER CAFE', '#22e6ff', 52], ['NIGHT MARKET', '#ff7a2f', 48], ['BAR', '#ff2fb4'], ['PACHINKO', '#ffd040', 54], ['MOTEL', '#3cff7a'], ['ARCADE', '#9d6bff']];
      L.forEach((s, i) => tile(i, () => neon(s[0], s[1], s[2] || 64)));
    } else {
      tile(0, () => { panel('#141619', '#f2f2f2', 'VARGA', null, 60); x.fillStyle = th.accent; x.beginPath(); x.moveTo(40 * u, 30 * u); x.lineTo(62 * u, 30 * u); x.lineTo(76 * u, 78 * u); x.lineTo(90 * u, 30 * u); x.lineTo(112 * u, 30 * u); x.lineTo(86 * u, 100 * u); x.lineTo(66 * u, 100 * u); x.fill(); stencil(x, 'DYNAMICS', tw * 0.5, tH * 0.82, 16 * u, th.accent, 1, 700); });
      tile(1, () => panel('#f2b705', '#151515', 'VDX SECURITY', 'RESTRICTED AREA · ARMED RESPONSE', 44));
      tile(2, () => { x.fillStyle = 'rgba(0,0,0,0)'; stencil(x, 'SECTOR 4', tw / 2, tH / 2, 74 * u, 'rgba(235,235,235,0.9)'); });
      tile(3, () => hazard(x, 0, 16 * u, tw, tH - 32 * u, 30 * u));
      tile(4, () => { panel('#0b1020', '#7fdcff', 'PARALLAX', 'ORBITAL SYSTEMS DIVISION', 52); x.strokeStyle = '#7fdcff'; x.lineWidth = 3 * u; x.beginPath(); x.ellipse(52 * u, tH / 2, 30 * u, 12 * u, -0.4, 0, TAU); x.stroke(); x.fillStyle = '#7fdcff'; x.beginPath(); x.arc(52 * u, tH / 2, 7 * u, 0, TAU); x.fill(); });
      tile(5, () => panel('#e9ecef', '#1b2a3a', th.signs[0], null, 40));
      tile(6, () => panel('#1b2a3a', '#e9ecef', th.signs[1], null, 34));
      tile(7, () => { panel('#f2b705', '#151515', '⚡ HIGH VOLTAGE', null, 46); });
      tile(8, () => { panel('#0f7a3a', '#ffffff', 'EXIT ▶', null, 60); });
      tile(9, () => panel('#b3261e', '#ffffff', 'AUTHORIZED', 'PERSONNEL ONLY', 52));
      tile(10, () => panel('#e9ecef', '#b3261e', 'CAMERAS IN USE', '24H MONITORING · VDX', 40));
      tile(11, () => panel('#1a1c1f', '#f2b705', th.signs[2], null, 38));
      tile(12, () => { x.fillStyle = 'rgba(0,0,0,0)'; stencil(x, 'B-' + (2 + (strHash(th.signs[0]) % 7)), tw * 0.3, tH / 2, 84 * u, 'rgba(230,230,230,0.85)'); stencil(x, '◀ ▶', tw * 0.72, tH / 2, 60 * u, 'rgba(230,230,230,0.6)'); });
      tile(13, () => { for (let k = 0; k < 6; k++) { x.fillStyle = '#f2b705'; x.beginPath(); const X = 30 * u + k * 78 * u; x.moveTo(X, 20 * u); x.lineTo(X + 34 * u, 20 * u); x.lineTo(X + 64 * u, tH / 2); x.lineTo(X + 34 * u, tH - 20 * u); x.lineTo(X, tH - 20 * u); x.lineTo(X + 30 * u, tH / 2); x.fill(); } });
      tile(14, () => panel('#141619', th.accent, 'VDX', 'VARGA DEFENSE EXECUTIVE', 66));
      tile(15, () => panel('#e9ecef', '#141619', 'NO SMOKING', 'FLAMMABLE MATERIALS', 50));
    }
    PAINT_CACHE.set(key, cnv);
  }
  const t = canvasTex(cnv, true, false); return t;
}
const SIGN_UV = (i) => { const c = i % 2, r = Math.floor(i / 2); return [c * 0.5, 1 - (r + 1) / 8, (c + 1) * 0.5, 1 - r / 8]; };

function extractTex() {
  const c = mkCanvas(256), x = c.getContext('2d');
  x.strokeStyle = '#f2b705'; x.lineWidth = 10; x.beginPath(); x.arc(128, 128, 110, 0, TAU); x.stroke();
  x.setLineDash([18, 14]); x.lineWidth = 5; x.beginPath(); x.arc(128, 128, 92, 0, TAU); x.stroke(); x.setLineDash([]);
  stencil(x, 'H', 128, 120, 120, '#f2b705'); stencil(x, 'EXTRACT', 128, 200, 22, '#f2b705', 1, 800);
  return canvasTex(c, true, false);
}

// ───────────────────────────── sky ─────────────────────────────
const SKY_VS = `varying vec3 vDir; void main(){ vDir = (modelMatrix * vec4(position, 0.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SKY_FS = `
uniform vec3 uTop, uHor, uBot, uSunDir, uSunCol, uCloudCol; uniform float uSunSize, uHaze, uStars, uClouds, uTime, uAurora, uFlash, uMoon;
varying vec3 vDir;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float h31(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*n2(p); p=p*2.03+vec2(1.7,9.2); a*=0.5; } return s; }
void main(){
  vec3 d = normalize(vDir); float y = d.y;
  vec3 col = mix(uHor, uTop, pow(smoothstep(-0.02, 0.85, y), 0.6));
  col = mix(col, uBot, smoothstep(-0.02, -0.3, y));
  vec3 sd = normalize(uSunDir); float s = max(dot(d, sd), 0.0);
  col += uSunCol * uHaze * (pow(s, 5.0) * 0.22 + pow(s, 40.0) * 0.45) * (0.4 + 0.6 * smoothstep(0.5, 0.0, y));
  if (uMoon > 0.5) { float m = smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.7, s); vec3 mc = vec3(0.85, 0.9, 1.0) * (0.75 + 0.25 * n2(d.xz * 900.0)); col = mix(col, mc * 1.6, m); }
  else col += uSunCol * smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.55, s) * 5.0;
  if (uStars > 0.0 && y > -0.02) {
    vec3 p = d * 140.0; vec3 i = floor(p); float h = h31(i);
    if (h > 0.986) { vec3 f = fract(p) - 0.5 - (vec3(h31(i+3.1), h31(i+7.7), h31(i+1.3)) - 0.5) * 0.5; float st = smoothstep(0.16, 0.0, length(f)); float tw = 0.6 + 0.4 * sin(uTime * (1.0 + h * 4.0) + h * 80.0);
      col += vec3(0.9, 0.95, 1.0) * st * tw * uStars * (h - 0.986) * 70.0 * smoothstep(-0.02, 0.3, y); }
    float mw = fbm(vec2(atan(d.z, d.x) * 2.0, y * 4.0)) * smoothstep(0.35, 0.0, abs(d.x * 0.6 + y * 0.8 - 0.25));
    col += vec3(0.25, 0.3, 0.45) * mw * 0.18 * uStars;
  }
  if (uAurora > 0.0 && y > 0.03) {
    vec2 q = d.xz / (y + 0.35);
    float n = fbm(q * 1.4 + vec2(uTime * 0.03, uTime * 0.01));
    float curtain = smoothstep(0.42, 0.0, abs(sin(q.x * 0.9 + n * 3.5 + uTime * 0.04) * 0.55 + q.y * 0.18 - 0.05));
    float v = curtain * smoothstep(0.03, 0.25, y) * smoothstep(0.85, 0.3, y) * (0.35 + 0.65 * n);
    vec3 ac = mix(vec3(0.1, 1.0, 0.55), vec3(0.55, 0.25, 1.0), smoothstep(0.15, 0.6, y + n * 0.2));
    col += ac * v * uAurora * 0.55;
  }
  if (uClouds > 0.0 && y > -0.05) {
    vec2 q = d.xz / (y + 0.15) * 0.7 + uTime * vec2(0.006, 0.003);
    float c = fbm(q * 1.6);
    float cov = smoothstep(0.62 - uClouds * 0.3, 0.95 - uClouds * 0.2, c);
    vec3 cc = mix(uCloudCol * 0.55, uCloudCol, smoothstep(0.4, 0.9, c)) + uSunCol * pow(s, 3.0) * 0.25 * uHaze;
    col = mix(col, cc, cov * smoothstep(-0.05, 0.2, y) * 0.92);
  }
  col += vec3(0.65, 0.72, 1.0) * uFlash * smoothstep(-0.1, 0.6, y);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ───────────────────────────── the world API ─────────────────────────────
export const world = {
  spawn: null, theme: null, grid: null, W: 0, H: 0, wallHeight: 4.5, ready: false,

  init() {
    G.world = this;
    bus.on('door:unlock', (d) => { try { const c = d?.cell || d; if (Array.isArray(c)) this.unlockDoor(c[0], c[1], true); } catch (e) { console.error('[world] door:unlock', e); } });
  },

  // ─── build ───
  build(level) {
    this.clear();
    RES = newRes();
    const th = THEMES[level.theme] || THEMES.arctic;
    const rows = level.map || ['#####', '#S..#', '#####'];
    const W = Math.max(...rows.map((r) => r.length)), H = rows.length;
    const grid = rows.map((r) => r.padEnd(W, ' '));
    const hi = G.settings.quality === 'high';
    S = {
      level, th, W, H, grid, wallH: level.wallHeight || 4.5, ceiling: !!level.ceiling, hi,
      kind: new Uint8Array(W * H), boxes: new Array(W * H).fill(null), top: new Float32Array(W * H), surf: new Array(W * H).fill(null),
      doors: [], doorMap: new Map(), pickups: [], markers: new Map(), anim: [], seed: strHash(level.id || level.name || 'x'),
      root: new THREE.Group(), batches: {}, mats: {}, faces: [], lights: [], texSize: hi ? 512 : 256,
    };
    S.root.name = 'world';
    S.doorH = Math.min(3.0, S.wallH - 0.5);
    S.R = mulberry32(S.seed);
    G.scene.add(S.root);
    this.theme = level.theme || 'arctic'; this.grid = grid; this.W = W; this.H = H; this.wallHeight = S.wallH;

    // classify cells
    let spawn = null;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const ch = grid[r][c], k = r * W + c;
      if (ch === '#' || ch === ' ') { S.kind[k] = K_WALL; S.top[k] = ch === ' ' ? 1e6 : (S.ceiling ? 1e6 : S.wallH); S.surf[k] = th.wallSurf; }
      else if (ch === '~') S.kind[k] = K_WATER;
      else if (DOORS.has(ch)) S.kind[k] = K_DOOR;
      else if (PROPS.has(ch)) S.kind[k] = K_PROP;
      else S.kind[k] = K_FLOOR;
      if (ch === 'S') spawn = [c, r];
    }
    if (!spawn) { outer: for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (S.kind[r * W + c] === K_FLOOR) { spawn = [c, r]; break outer; } }
    spawn = spawn || [1, 1];
    this.spawn = { pos: new THREE.Vector3(spawn[0] * T + T / 2, 0, spawn[1] * T + T / 2), yaw: (level.facing || 0) * DEG };

    const steps = [
      ['materials', () => buildMaterials(th)], ['sky', () => buildSky(level, th)], ['floors', buildFloors], ['walls', buildWalls],
      ['perimeter', buildPerimeter], ['ceiling', buildCeiling], ['props', buildProps], ['doors', buildDoors], ['water', buildWater],
      ['decor', buildDecor], ['lights', buildLights], ['flush', flushBatches], ['env', buildEnv],
    ];
    for (const [n, f] of steps) { try { f(); } catch (e) { console.error('[world.build:' + n + ']', e); } }
    G.stats && (G.stats.intelTotal = 0);
    for (const p of level.pickups || []) { try { this.spawnPickup(p.kind, p.id, p.amount, p.at, true, p.label); if (p.kind === 'intel' && G.stats) G.stats.intelTotal++; } catch (e) { console.error('[world] pickup', e); } }
    this.ready = true;
    return this;
  },

  clear() {
    this.ready = false;
    if (S) {
      try { G.scene.remove(S.root); } catch {}
      S.root.traverse((o) => {
        if (o.geometry && !Object.values(GEO).includes(o.geometry)) RES?.geos.add(o.geometry);
        if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) { RES?.mats.add(m); for (const k of ['map', 'normalMap', 'emissiveMap', 'roughnessMap', 'alphaMap']) if (m[k]) RES?.texs.add(m[k]); }
        if (o.isLight && o.shadow?.map) o.shadow.map.dispose();
      });
      if (S.env) S.env.dispose();
    }
    if (RES) { for (const g of RES.geos) g.dispose?.(); for (const m of RES.mats) m.dispose?.(); for (const t of RES.texs) t.dispose?.(); }
    if (G.scene) { if (S) { G.scene.fog = null; G.scene.environment = null; G.scene.background = null; } }
    S = null; RES = null; this.spawn = null;
  },

  // ─── per frame ───
  update(dt) {
    if (!S) return;
    const t = G.time || 0, cam = G.camera, pp = G.player?.pos;
    try {
      if (S.sky && cam) { S.sky.position.copy(cam.position); S.skyU.uTime.value = t; }
      if (S.storm) { // lightning
        S.flashT -= dt; if (S.flashT < 0) { S.flash = 1; S.flashT = 5 + Math.random() * 9; S.flashBurst = Math.random() < 0.6 ? 0.18 : 0; }
        if (S.flashBurst > 0) { S.flashBurst -= dt; if (S.flashBurst <= 0) S.flash = 0.8; }
        S.flash = Math.max(0, S.flash - dt * 3.5); S.skyU.uFlash.value = S.flash * 0.9;
        if (S.hemi) S.hemi.intensity = S.hemiBase + S.flash * 2.5;
      }
      if (S.sun && S.sun.castShadow && pp) { S.sun.target.position.set(pp.x, 0, pp.z); S.sun.position.copy(S.sun.target.position).addScaledVector(S.sunDir, 60); S.sun.target.updateMatrixWorld(); }
      if (S.waterMat?.normalMap) { S.waterMat.normalMap.offset.set(t * 0.02, t * 0.013); }
      if (S.oceanMat?.normalMap) { S.oceanMat.normalMap.offset.set(t * 0.012, -t * 0.008); }
      if (S.mats.screen) S.mats.screen.emissiveIntensity = 1.6 + Math.sin(t * 7.3) * 0.08 + (Math.random() < 0.01 ? 0.5 : 0);
      if (S.mats.rack?.emissiveMap) S.mats.rack.emissiveIntensity = 1.4 + Math.sin(t * 13) * 0.4;
      if (S.flicker) { const fl = S.flicker; fl.light.intensity = fl.base * (Math.random() < 0.06 ? 0.2 : 1); }
      for (const a of S.anim) a(t, dt);
    } catch (e) { console.error('[world.update fx]', e); }
    try { updateDoors(dt); } catch (e) { console.error('[world.doors]', e); }
    try { updatePickups(dt, t); } catch (e) { console.error('[world.pickups]', e); }
    try { updateMarkers(dt, t); } catch (e) { console.error('[world.markers]', e); }
  },

  // ─── queries ───
  cellAt(x, z) { if (!S) return ' '; const c = Math.floor(x / T), r = Math.floor(z / T); if (c < 0 || r < 0 || c >= S.W || r >= S.H) return ' '; return S.grid[r][c]; },
  isWalkable(c, r) {
    if (!S || c < 0 || r < 0 || c >= S.W || r >= S.H) return false;
    const k = S.kind[r * S.W + c];
    if (k === K_FLOOR) return true;
    if (k === K_DOOR) { const d = S.doorMap.get(r * S.W + c); return !!d && !d.locked; }
    return false;
  },
  surfaceAt(x, z) { if (!S) return 'wall'; const ch = this.cellAt(x, z); return ch === ',' ? S.th.altSurf : S.th.floorSurf; },
  floorHeight() { return 0; },
  moveCircle(pos, radius = 0.35, dx = 0, dz = 0) {
    if (!S) { pos.x += dx; pos.z += dz; return pos; }
    const len = Math.hypot(dx, dz), stepLen = Math.max(0.05, Math.min(0.18, radius * 0.5)), n = Math.min(60, Math.max(1, Math.ceil(len / stepLen)));
    const sx = dx / n, sz = dz / n;
    for (let i = 0; i < n; i++) { pos.x += sx; pos.z += sz; resolveCircle(pos, radius); }
    if (!len) resolveCircle(pos, radius);
    return pos;
  },
  raycast(origin, dir, maxDist = 200) {
    if (!S) return null;
    const t = castRay(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxDist);
    if (t < 0) return null;
    return { dist: t, point: new THREE.Vector3(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t), normal: new THREE.Vector3(HIT.nx, HIT.ny, HIT.nz), surface: HIT.s, door: HIT.door || null };
  },
  lineOfSight(a, b) {
    if (!S) return true;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz); if (d < 1e-4) return true;
    return castRay(a.x, a.y, a.z, dx / d, dy / d, dz / d, d - 0.02) < 0;
  },
  findPath(from, to) { try { return findPath(from, to); } catch (e) { console.error('[world.findPath]', e); return []; } },
  nearestWalkable(v) { const [c, r] = worldToCell(v.x, v.z); const n = nearestWalk(c, r, 4); return n ? new THREE.Vector3(n[0] * T + T / 2, 0, n[1] * T + T / 2) : null; },
  walkableCells() { const out = []; if (!S) return out; for (let r = 0; r < S.H; r++) for (let c = 0; c < S.W; c++) if (S.kind[r * S.W + c] === K_FLOOR) out.push([c, r]); return out; },
  // walkable cells near the map border (for reinforcements), farthest-from-player first
  edgeCells(n = 6) {
    if (!S) return [];
    const pp = G.player?.pos, out = [];
    for (let r = 0; r < S.H; r++) for (let c = 0; c < S.W; c++) {
      if (S.kind[r * S.W + c] !== K_FLOOR) continue;
      const edge = Math.min(c, r, S.W - 1 - c, S.H - 1 - r); if (edge > 3) continue;
      const d = pp ? Math.hypot(c * T + 2 - pp.x, r * T + 2 - pp.z) : 0; if (d < 14) continue; out.push({ c, r, d });
    }
    out.sort((a, b) => b.d - a.d); return out.slice(0, n).map((o) => [o.c, o.r]);
  },

  // ─── doors ───
  doorAt(c, r) { return S ? S.doorMap.get(r * S.W + c) || null : null; },
  openDoor(c, r) { const d = this.doorAt(c, r); if (!d) return false; d.locked = false; d.hold = true; setDoorStrip(d); return true; },
  unlockDoor(c, r, fromEvent = false) {
    const d = this.doorAt(c, r); if (!d) return false;
    d.locked = false; if (d.type === 'X') d.hold = true; setDoorStrip(d); void fromEvent; return true;
  },

  addDynamic(obj) { if (S && obj) S.root.add(obj); else if (obj) G.scene?.add(obj); return obj; },

  // ─── pickups ───
  spawnPickup(kind, id, amount, pos, initial = false, label = null) {
    if (!S) return null;
    let x, z, y0 = 0;
    if (Array.isArray(pos)) { x = pos[0] * T + T / 2; z = pos[1] * T + T / 2; }
    else if (pos) { x = pos.x; z = pos.z; y0 = initial ? 0 : clamp(pos.y || 0, 0, 2.5); }
    else return null;
    // level data uses cell units (same convention as cellToWorld: c*T + T/2)
    const p = makePickup(kind, id, amount);
    if (label) p.label = label;
    p.group.position.set(x, 0.55 + (initial ? 0 : y0 + 0.6), z); p.vy = initial ? 0 : 2.2; p.landed = initial;
    S.root.add(p.group); S.pickups.push(p); return p;
  },
  get pickups() { return S ? S.pickups : []; },

  // ─── objective markers ───
  marker(id, pos, color = '#ffb020') {
    if (!S) return null;
    this.removeMarker(id);
    let x, y = 0, z;
    if (Array.isArray(pos)) { x = pos[0] * T + T / 2; z = pos[1] * T + T / 2; }
    else { x = pos.x; y = Math.max(0, (pos.y || 0) - 0.0); z = pos.z; if (y < 0.3) y = 0; }
    const m = makeMarker(color); m.group.position.set(x, y, z); S.root.add(m.group); S.markers.set(id, m); return m.group;
  },
  removeMarker(id) {
    if (!S) return; const m = S.markers.get(id); if (!m) return;
    S.root.remove(m.group); m.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); for (const mat of m.mats) mat.dispose(); S.markers.delete(id);
  },
};

// ───────────────────────────── materials ─────────────────────────────
function buildMaterials(th) {
  const M = S.mats, sz = S.texSize, seed = S.seed % 1000, key = (n) => (S.level.theme || 'arctic') + ':' + n;
  const std = (o) => trackM(new THREE.MeshStandardMaterial(o));
  const surface = (name, spec, extra = {}) => {
    const t = painted(key(name), spec.fn, sz, { ...spec, accent: th.accent }, seed + name.length * 17);
    const o = { map: t.map, roughness: extra.roughness ?? 0.85, metalness: extra.metalness ?? 0.05, ...extra };
    if (t.nrm) { o.normalMap = t.nrm; o.normalScale = new THREE.Vector2(1, 1); }
    if (t.rough) { o.roughnessMap = t.rough; }
    if (t.emi) { o.emissiveMap = t.emi; o.emissive = new THREE.Color(spec.glow || th.accent); o.emissiveIntensity = extra.emissiveIntensity ?? 1.6; }
    return std(o);
  };
  const metalWalls = th.wallSurf === 'metal';
  M.wallA = surface('wallA', th.wallA, { metalness: metalWalls ? 0.35 : 0.04, roughness: metalWalls ? 0.6 : 0.88 });
  M.wallB = surface('wallB', th.wallB, { metalness: metalWalls ? 0.4 : 0.04, roughness: 0.75 });
  M.floor = surface('floor', th.floor, { roughness: th.floorRough ?? 0.82, metalness: th.floorSurf === 'metal' ? 0.45 : 0.02 });
  M.alt = surface('alt', th.alt, { roughness: th.alt.fn === 'snow' ? 0.95 : 0.8, metalness: th.altSurf === 'metal' ? 0.5 : 0.0 });
  M.ceil = surface('ceil', th.ceil, { roughness: 0.9 });
  M.crate = surface('crate', th.crate, { roughness: 0.7, metalness: th.crateSurf === 'metal' ? 0.35 : 0.0 });
  M.metal = surface('metal', { fn: 'metal' }, { color: new THREE.Color('#5a6068'), roughness: 0.45, metalness: 0.75 });
  M.dark = std({ color: '#1b1d21', roughness: 0.65, metalness: 0.4, map: M.metal.map });
  M.desk = std({ color: th.desk, roughness: 0.5, metalness: 0.3, map: M.metal.map });
  M.paint = std({ color: th.vehColor, roughness: 0.38, metalness: 0.45, map: M.metal.map, envMapIntensity: 1.2 });
  M.trim = std({ color: '#2a2d33', roughness: 0.5, metalness: 0.6, map: M.metal.map });
  const dt = painted('door', 'door', sz, {}, 5);
  M.door = std({ map: dt.map, normalMap: dt.nrm, roughness: 0.45, metalness: 0.55 });
  const sc = painted(key('screen'), 'screen', sz, { accent: th.accent }, 3, false);
  M.screen = std({ map: sc.map, emissiveMap: sc.map, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 1.6, roughness: 0.2, metalness: 0.1 });
  const rk = painted('rack', 'rack', sz, {}, 9, true);
  M.rack = std({ map: rk.map, normalMap: rk.nrm, emissiveMap: rk.emi, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 1.5, roughness: 0.5, metalness: 0.5 });
  M.glass = std({ color: '#9fc6dc', roughness: 0.04, metalness: 0.9, transparent: true, opacity: 0.28, envMapIntensity: 2.2, depthWrite: false, side: THREE.DoubleSide });
  M.glow = trackM(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true, fog: true }));
  M.accent = trackM(new THREE.MeshBasicMaterial({ color: new THREE.Color(th.accent).multiplyScalar(2.2) }));
  M.lamp = trackM(new THREE.MeshBasicMaterial({ color: new THREE.Color(th.lamp).multiplyScalar(2.4) }));
  const pool = radialTex('rgba(255,255,255,0.9)', 'rgba(255,255,255,0)', 128, 'rgba(255,255,255,0.35)');
  M.pool = trackM(new THREE.MeshBasicMaterial({ map: pool, color: new THREE.Color(th.lamp).multiplyScalar(['snow', 'sand', 'marble'].includes(th.alt.fn) || ['snow', 'sand'].includes(th.floor.fn) ? 0.2 : 0.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  if (S.level.sky === 'day' || (!S.level.sky && th.sky === 'day')) { M.pool.color.multiplyScalar(0.35); }
  M.cone = trackM(new THREE.MeshBasicMaterial({ map: coneTex(), color: new THREE.Color(th.lamp).multiplyScalar(0.18), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const signs = signAtlas(th, false);
  M.decal = std({ map: signs, transparent: true, roughness: 0.6, metalness: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, alphaTest: 0.02 });
  if (th.litSigns) { const ls = signAtlas(th, true); M.lit = trackM(new THREE.MeshBasicMaterial({ map: ls, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(1.6, 1.6, 1.6) })); }
  M.extract = trackM(new THREE.MeshBasicMaterial({ map: extractTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, color: new THREE.Color(1.2, 1.2, 1.2) }));
  if (!S.ceiling && th.rock) {
    const rt = painted(key('rock'), 'rock', sz, th.rock, 11);
    M.rock = std({ map: rt.map, normalMap: rt.nrm, roughness: 0.95, metalness: 0, vertexColors: true });
  }
  if (th.perim === 'city' || th.perimIndoor === 'city') { const ft = painted('facade', 'facade', sz, {}, 13, false); ft.map.repeat.set(1, 1); M.facade = std({ map: ft.map, emissiveMap: ft.emi, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 1.6, roughness: 0.6, metalness: 0.3 }); }
  M.bodyV = std({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
}

// batches: name → {batch, mat, opts}
function B(name, colors = false) { if (!S.batches[name]) S.batches[name] = { b: new Batch(colors), mat: name }; return S.batches[name].b; }
function flushBatches() {
  const shadows = S.hi && G.renderer?.shadowMap?.enabled && !S.ceiling;
  const order = { decal: 2, lit: 3, pool: 4, cone: 5, glass: 6 };
  for (const [name, e] of Object.entries(S.batches)) {
    if (!e.b.vc) continue;
    const mat = S.mats[e.mat]; if (!mat) { console.warn('[world] no material', e.mat); continue; }
    const g = trackG(e.b.build()); if (name === 'rock') g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat); mesh.name = 'w_' + name; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.renderOrder = order[name] || 0;
    const caster = !['decal', 'lit', 'pool', 'cone', 'glass', 'floor', 'alt', 'ceil', 'lamp', 'accent', 'glow', 'extract', 'ground', 'water'].includes(name);
    if (shadows) { mesh.castShadow = caster; mesh.receiveShadow = !['pool', 'cone', 'lit', 'lamp', 'accent', 'glow'].includes(name); }
    S.root.add(mesh);
  }
  S.batches = {};
}

// ───────────────────────────── grid helpers ─────────────────────────────
const inB = (c, r) => c >= 0 && r >= 0 && c < S.W && r < S.H;
const chAt = (c, r) => (inB(c, r) ? S.grid[r][c] : ' ');
const kindAt = (c, r) => (inB(c, r) ? S.kind[r * S.W + c] : K_WALL);
const isSolidWall = (c, r) => kindAt(c, r) === K_WALL;
const isOpen = (c, r) => { const k = kindAt(c, r); return k !== K_WALL && k !== K_DOOR; }; // faces toward these get rendered
const cellHash = (c, r, s = 0) => ihash(c, r, S.seed + s);
function addBox(c, r, x0, y0, z0, x1, y1, z1, surf, move = true) {
  const k = r * S.W + c; (S.boxes[k] ||= []).push({ b: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)], s: surf, move });
}
function isPerimeter(c, r) {
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { if (!inB(c + dc, r + dr)) return true; if (S.grid[r + dr][c + dc] === ' ') return true; }
  return false;
}

// ───────────────────────────── floors / walls / ceiling ─────────────────────────────
function buildFloors() {
  for (let r = 0; r < S.H; r++) for (let c = 0; c < S.W; c++) {
    const k = kindAt(c, r); if (k === K_WALL || k === K_WATER) continue;
    const ch = S.grid[r][c], x0 = c * T, z0 = r * T, x1 = x0 + T, z1 = z0 + T;
    const b = B(ch === ',' ? 'alt' : 'floor');
    b.quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], [0, 1, 0], [c, -r - 1, c + 1, -r - 1, c + 1, -r, c, -r]);
    if (ch === 'E') { const e = B('extract'); const m = 0.4; e.quad([x0 + m, 0.015, z1 - m], [x1 - m, 0.015, z1 - m], [x1 - m, 0.015, z0 + m], [x0 + m, 0.015, z0 + m], [0, 1, 0]); }
  }
  // outdoor ground beyond the map (seen over fences / rails): 4 big quads around the map rect + void cells
  if (!S.ceiling && S.th.ground) {
    S.mats.ground = S.th.ground === 'alt' ? S.mats.alt : S.th.ground === 'dirt' ? groundDirt() : S.mats.floor;
    const g = B('ground'), X = S.W * T, Z = S.H * T, E = 450, y = -0.03;
    const q = (x0, z0, x1, z1) => g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], [x0 / T, -z1 / T, x1 / T, -z1 / T, x1 / T, -z0 / T, x0 / T, -z0 / T]);
    q(-E, -E, X + E, 0); q(-E, Z, X + E, Z + E); q(-E, 0, 0, Z); q(X, 0, X + E, Z);
    for (let r = 0; r < S.H; r++) for (let c = 0; c < S.W; c++) if (S.grid[r][c] === ' ') q(c * T, r * T, c * T + T, r * T + T);
  }
}
function groundDirt() { const t = painted('dirt', 'dirt', S.texSize, {}, 21); return (S.mats.dirt = trackM(new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.nrm, roughness: 0.95 }))); }

// Wall faces → S.faces (used by decorations).  dir: 0=N(-z) 1=S(+z) 2=W(-x) 3=E(+x)
const DIRS = [[0, -1], [0, 1], [-1, 0], [1, 0]];
function faceGeom(c, r, d) {
  const x0 = c * T, z0 = r * T, x1 = x0 + T, z1 = z0 + T;
  if (d === 0) return { a: [x1, z0], b: [x0, z0], n: [0, -1] };
  if (d === 1) return { a: [x0, z1], b: [x1, z1], n: [0, 1] };
  if (d === 2) return { a: [x0, z0], b: [x0, z1], n: [-1, 0] };
  return { a: [x1, z1], b: [x1, z0], n: [1, 0] };
}
// quad on a face: s in metres along face from a, y range, offset along normal
function fQuad(b, f, s0, s1, y0, y1, off, uv, col) {
  const tx = (f.b[0] - f.a[0]) / T, tz = (f.b[1] - f.a[1]) / T, ox = f.n[0] * off, oz = f.n[1] * off;
  const ax = f.a[0] + tx * s0 + ox, az = f.a[1] + tz * s0 + oz, bx = f.a[0] + tx * s1 + ox, bz = f.a[1] + tz * s1 + oz;
  b.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [f.n[0], 0, f.n[1]], uv, col);
}
function fBox(b, f, s, y, w, h, d, off = 0, o = {}) {
  const tx = (f.b[0] - f.a[0]) / T, tz = (f.b[1] - f.a[1]) / T, ry = Math.atan2(-tz, tx);
  b.box(f.a[0] + tx * s + f.n[0] * (d / 2 + off), y, f.a[1] + tz * s + f.n[1] * (d / 2 + off), w, h, d, { ...o, ry });
}
function buildWalls() {
  const H = S.wallH, outdoor = !S.ceiling, perimStyle = outdoor ? S.th.perim : S.th.perimIndoor;
  for (let r = 0; r < S.H; r++) for (let c = 0; c < S.W; c++) {
    if (S.grid[r][c] !== '#') continue;
    const perim = !!perimStyle && isPerimeter(c, r);
    if (perim) { const k = r * S.W + c; S.top[k] = perimStyle === 'cliff' ? H * 2.6 : perimStyle === 'city' ? 60 : perimStyle === 'prisonwall' ? 8 : S.top[k]; }
    for (let d = 0; d < 4; d++) {
      const nc = c + DIRS[d][0], nr = r + DIRS[d][1]; if (!isOpen(nc, nr)) continue;
      const f = faceGeom(c, r, d), nch = chAt(nc, nr); f.c = c; f.r = r; f.d = d; f.perim = perim; f.nch = nch;
      S.faces.push(f);
      if (perim) { f.style = perimStyle; continue; } // perimeter geometry built in buildPerimeter
      const useB = nch === ',' || cellHash(c >> 1, r >> 1, 3) < 0.22;
      f.mat = useB ? 'wallB' : 'wallA';
      fQuad(B(f.mat), f, 0, T, 0, H, 0, [0, 0, 1, 0, 1, 1, 0, 1]);
      // baseboard + top trim
      fBox(B('trim'), f, T / 2, 0.09, T, 0.18, 0.07, 0);
      if (outdoor) fBox(B('trim'), f, T / 2, H - 0.09, T + 0.0, 0.2, 0.18, -0.06);
      else fBox(B('trim'), f, T / 2, H - 0.06, T, 0.12, 0.1, 0);
    }
  }
}
function buildCeiling() {
  if (!S.ceiling) return;
  const H = S.wallH, cb = B('ceil'), lb = B('lamp'), pb = B('pool'), fb = B('trim');
  for (let r = 0; r < S.H; r++) for (let c = 0; c < S.W; c++) {
    const k = kindAt(c, r); if (k === K_WALL) continue;
    const x0 = c * T, z0 = r * T, x1 = x0 + T, z1 = z0 + T;
    cb.quad([x0, H, z0], [x1, H, z0], [x1, H, z1], [x0, H, z1], [0, -1, 0], [c, r, c + 1, r, c + 1, r + 1, c, r + 1]);
    if (k === K_FLOOR && ((c + r * 2) % 3 === 0)) {
      const cx = x0 + T / 2, cz = z0 + T / 2, long = cellHash(c, r, 8) < 0.5;
      const w = long ? 0.35 : 1.3, d = long ? 2.6 : 1.3;
      fb.box(cx, H - 0.03, cz, w + 0.16, 0.06, d + 0.16, {});
      lb.quad([cx - w / 2, H - 0.065, cz - d / 2], [cx + w / 2, H - 0.065, cz - d / 2], [cx + w / 2, H - 0.065, cz + d / 2], [cx - w / 2, H - 0.065, cz + d / 2], [0, -1, 0]);
      const pr = 2.2; pb.quad([cx - pr, 0.02, cz + pr], [cx + pr, 0.02, cz + pr], [cx + pr, 0.02, cz - pr], [cx - pr, 0.02, cz - pr], [0, 1, 0]);
    }
  }
}

// ───────────────────────────── perimeter styling (outdoor) ─────────────────────────────
function buildPerimeter() {
  const faces = S.faces.filter((f) => f.perim); if (!faces.length) return;
  const H = S.wallH, th = S.th;
  for (const f of faces) {
    const st = f.style;
    if (st === 'cliff') cliffFace(f, H);
    else if (st === 'city') {
      const h = 14 + Math.floor(cellHash(f.c, f.r, 5) * 6) * 5;
      fQuad(B('facade'), f, 0, T, 0, h, 0, [0, 0, 1, 0, 1, h / 8, 0, h / 8]);
      fBox(B('trim'), f, T / 2, 3.6, T, 0.25, 0.6, 0); // awning ledge
      fBox(B('trim'), f, T / 2, 0.1, T, 0.2, 0.1, 0);
      if (S.mats.lit && cellHash(f.c, f.r, 6) < 0.45) { const i = Math.floor(cellHash(f.c, f.r, 7) * 16); const [u0, v0, u1, v1] = SIGN_UV(i); fQuad(B('lit'), f, 0.3, T - 0.3, 4.2, 5.1, 0.08, [u0, v0, u1, v0, u1, v1, u0, v1]); }
    } else if (st === 'prisonwall') {
      fQuad(B('wallB'), f, 0, T, 0, 8, 0, [0, 0, 1, 0, 1, 8 / H, 0, 8 / H]);
      fBox(B('trim'), f, T / 2, 7.9, T, 0.3, 0.5, -0.1);
      fBox(B('trim'), f, T / 2, 0.09, T, 0.18, 0.07, 0);
      // barbed outrigger + coil
      const g = B('dark'); fBox(g, f, T / 2, 8.25, T, 0.05, 0.05, 0.5);
      for (let s = 0.2; s < T; s += 0.5) fBox(g, f, s, 8.35, 0.04, 0.4, 0.04, 0.3);
      if (cellHash(f.c, f.r, 9) < 0.3) { fBox(B('dark'), f, T / 2, 7.2, 0.5, 0.3, 0.5, 0); fBox(B('lamp'), f, T / 2, 7.02, 0.4, 0.04, 0.4, 0.05); spotPool(f, T / 2, 6, 7); }
    } else if (st === 'rail') {
      railFace(f);
    } else if (st === 'glass') {
      fQuad(B('wallA'), f, 0, T, 0, 0.6, 0, [0, 0, 1, 0, 1, 0.13, 0, 0.13]);
      fQuad(B('glass'), f, 0, T, 0.6, H, 0.05, [0, 0, 1, 0, 1, 1, 0, 1]);
      const tb = B('trim'); fBox(tb, f, 0.05, H / 2, 0.12, H, 0.2, 0); fBox(tb, f, T / 2, 0.62, T, 0.08, 0.2, 0); fBox(tb, f, T / 2, H - 0.05, T, 0.1, 0.25, 0); fBox(tb, f, T / 2, 2.4, T, 0.05, 0.12, 0.05);
    } else {
      fQuad(B('wallA'), f, 0, T, 0, H, 0);
    }
  }
}
function cliffFace(f, H) {
  const b = B('rock', true), nu = 4, nv = 9, top = H * 2.6, snow = S.th.snowCap;
  const tx = (f.b[0] - f.a[0]) / T, tz = (f.b[1] - f.a[1]) / T, k0 = b.vc;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const s = i / nu * T, y = -0.4 + j / nv * (top + 0.4);
    let x = f.a[0] + tx * s, z = f.a[1] + tz * s;
    const n1 = fbm3(x * 0.35, y * 0.3, z * 0.35, 3), n2 = fbm3(x * 0.9 + 7, y * 0.9, z * 0.9 + 3, 2);
    const edge = (i === 0 || i === nu) ? 0 : 1;
    const inward = (0.2 + n1 * 2.4 + n2 * 0.6) * (j === 0 ? 0.3 : 1) * (edge ? 1 : 0.0);
    x -= f.n[0] * inward; z -= f.n[1] * inward;
    let yy = y; if (j === nv) yy = top + (fbm3(x * 0.25, 0, z * 0.25) - 0.5) * 5;
    const sn = snow ? clamp((yy - (top - 3.5 - n2 * 3)) / 2, 0, 1) + (n1 > 0.62 ? 0.5 : 0) : 0;
    const shade = 0.75 + n2 * 0.5, cc = [lerp(shade, 1.9, Math.min(1, sn)), lerp(shade, 1.95, Math.min(1, sn)), lerp(shade, 2.05, Math.min(1, sn))];
    b.v(x, yy, z, f.n[0], 0, f.n[1], s / 4, yy / 4, cc);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = k0 + j * (nu + 1) + i, bb = a + 1, c = a + nu + 1, d = c + 1; b.i.push(a, bb, d, a, d, c); }
  // boulders at the base
  if (cellHash(f.c, f.r, 12) < 0.45) {
    const s = 0.8 + cellHash(f.c, f.r, 13) * 2.4, sz = 0.7 + cellHash(f.c, f.r, 14) * 0.9;
    const tx2 = (f.b[0] - f.a[0]) / T, tz2 = (f.b[1] - f.a[1]) / T;
    b.geo(prim('ico'), M4(f.a[0] + tx2 * s + f.n[0] * 0.05, sz * 0.25, f.a[1] + tz2 * s + f.n[1] * 0.05, 0.3, s, 0.2, sz * 1.4, sz * 0.9, sz * 1.1), [0.8, 0.8, 0.8]);
  }
}
function railFace(f) {
  const y = 1.1, mb = B('rail'), tx = (f.b[0] - f.a[0]) / T, tz = (f.b[1] - f.a[1]) / T, ry = Math.atan2(-tz, tx);
  if (!S.mats.rail) S.mats.rail = trackM(new THREE.MeshStandardMaterial({ color: S.level.theme === 'tower' ? '#d0d4da' : '#e3ad12', roughness: 0.45, metalness: 0.5, map: S.mats.metal.map }));
  for (const s of [0.1, T / 2, T - 0.1]) mb.geo(prim('cyl'), M4(f.a[0] + tx * s + f.n[0] * 0.15, y / 2, f.a[1] + tz * s + f.n[1] * 0.15, 0, 0, 0, 0.07, y, 0.07));
  for (const yy of [y, y * 0.62, y * 0.3]) mb.geo(prim('cyl'), M4(f.a[0] + tx * T / 2 + f.n[0] * 0.15, yy, f.a[1] + tz * T / 2 + f.n[1] * 0.15, 0, ry, Math.PI / 2, 0.06, T, 0.06));
  fBox(B('dark'), f, T / 2, 0.08, T, 0.16, 0.04, 0.12);
  if (S.level.theme === 'tower') fQuad(B('glass'), f, 0, T, 0.05, y, 0.2);
  // deck edge skirt
  fQuad(B('dark'), f, 0, T, -1.6, 0, 0, [0, 0, 1, 0, 1, 0.4, 0, 0.4]);
}
function spotPool(f, s, y, len) {
  const tx = (f.b[0] - f.a[0]) / T, tz = (f.b[1] - f.a[1]) / T, x = f.a[0] + tx * s + f.n[0] * 2.2, z = f.a[1] + tz * s + f.n[1] * 2.2, pr = 3.2;
  B('pool').quad([x - pr, 0.02, z + pr], [x + pr, 0.02, z + pr], [x + pr, 0.02, z - pr], [x - pr, 0.02, z - pr], [0, 1, 0]);
}

// ───────────────────────────── props ─────────────────────────────
function propFacing(c, r) {
  // returns [ry, offsetX, offsetZ] to push the prop against a wall with its front (+Z) facing open space
  const w = [isSolidWall(c, r - 1), isSolidWall(c, r + 1), isSolidWall(c - 1, r), isSolidWall(c + 1, r)];
  if (w[0]) return [0, 0, -1]; if (w[1]) return [Math.PI, 0, 1]; if (w[2]) return [Math.PI / 2, -1, 0]; if (w[3]) return [-Math.PI / 2, 1, 0];
  return [Math.floor(cellHash(c, r, 21) * 4) * Math.PI / 2, 0, 0];
}
// add a rotated (multiple of 90°) solid box to collision for cell c,r
function solidRot(c, r, cx, cz, sx, sy, sz, ry, surf, y0 = 0) {
  const q = Math.round(ry / (Math.PI / 2)) & 1; const hx = (q ? sz : sx) / 2, hz = (q ? sx : sz) / 2;
  addBox(c, r, cx - hx, y0, cz - hz, cx + hx, y0 + sy, cz + hz, surf, y0 < 1.6);
}
function buildProps() {
  const th = S.th, H = S.wallH;
  for (let r = 0; r < S.H; r++) for (let c = 0; c < S.W; c++) {
    const ch = S.grid[r][c]; if (!PROPS.has(ch)) continue;
    const cx = c * T + T / 2, cz = r * T + T / 2, h1 = cellHash(c, r, 1), h2 = cellHash(c, r, 2);
    try {
      if (ch === 'c') {
        const ry = h1 < 0.5 ? 0 : Math.PI / 2, jx = (h2 - 0.5) * 0.6, jz = (cellHash(c, r, 3) - 0.5) * 0.6;
        B('crate').box(cx + jx, 0.55, cz + jz, 2.2, 1.1, 1.4, { ry });
        solidRot(c, r, cx + jx, cz + jz, 2.2, 1.1, 1.4, ry, th.crateSurf);
        if (h2 < 0.5) { const sx = cx + jx + (ry ? -1.05 : 0), sz = cz + jz + (ry ? 0 : 1.05); B('crate').box(sx, 0.4, sz, 0.8, 0.8, 0.75, { ry: ry + 0.25 }); solidRot(c, r, sx, sz, 0.95, 0.8, 0.95, 0, th.crateSurf); }
      } else if (ch === 'C') {
        const ry = h1 < 0.5 ? 0 : Math.PI / 2;
        B('crate').box(cx, 0.65, cz, 2.6, 1.3, 1.6, { ry });
        B('crate').box(cx + (h2 - 0.5) * 0.4, 1.95, cz + (cellHash(c, r, 4) - 0.5) * 0.2, 1.7, 1.3, 1.4, { ry: ry + (h2 - 0.5) * 0.3 });
        solidRot(c, r, cx, cz, 2.6, 2.6, 1.6, ry, th.crateSurf);
      } else if (ch === 'P') {
        const ph = S.ceiling ? H : H + 0.3, mat = th.wallSurf === 'metal' ? 'trim' : 'wallA';
        B(mat).box(cx, ph / 2, cz, 1.1, ph, 1.1, { uv: [4, H] });
        B('trim').box(cx, 0.15, cz, 1.35, 0.3, 1.35, {}); B('trim').box(cx, ph - 0.12, cz, 1.3, 0.24, 1.3, {});
        B('accent').box(cx, 2.6, cz, 1.14, 0.06, 1.14, {});
        addBox(c, r, cx - 0.62, 0, cz - 0.62, cx + 0.62, ph, cz + 0.62, th.wallSurf);
      } else if (ch === 'k' || ch === 'T') {
        const [ry, ox, oz] = propFacing(c, r), px = cx + ox * 1.0, pz = cz + oz * 1.0;
        const local = (lx, lz) => [px + lx * Math.cos(ry) + lz * Math.sin(ry), pz - lx * Math.sin(ry) + lz * Math.cos(ry)];
        B('desk').box(px, 0.76, pz, 2.2, 0.06, 1.0, { ry });
        for (const [lx, lz] of [[-1.0, -0.42], [1.0, -0.42], [-1.0, 0.42], [1.0, 0.42]]) { const [x, z] = local(lx, lz); B('dark').box(x, 0.37, z, 0.06, 0.74, 0.06, { ry }); }
        { const [x, z] = local(0, -0.45); B('dark').box(x, 0.45, z, 2.0, 0.5, 0.03, { ry }); }
        solidRot(c, r, px, pz, 2.2, 0.8, 1.0, ry, 'metal');
        if (ch === 'T') {
          for (const lx of [-0.5, 0.5]) {
            const [x, z] = local(lx, -0.25); const a = ry + (lx < 0 ? 0.2 : -0.2);
            B('dark').box(x, 1.12, z, 0.86, 0.52, 0.05, { ry: a });
            const [sx, sz] = [x + Math.sin(a) * 0.03, z + Math.cos(a) * 0.03]; B('screen').box(sx, 1.12, sz, 0.8, 0.46, 0.01, { ry: a, skip: 'px nx py ny nz' });
            const [bx, bz] = local(lx, -0.3); B('dark').box(bx, 0.85, bz, 0.08, 0.16, 0.08, { ry });
          }
          const [kx, kz] = local(0, 0.15); B('dark').box(kx, 0.8, kz, 0.6, 0.025, 0.2, { ry });
          { const [x, z] = local(0, -0.25); addBox(c, r, x - 0.6, 0.8, z - 0.6, x + 0.6, 1.4, z + 0.6, 'glass', false); }
          S.terminals = (S.terminals || 0) + 1;
        } else {
          const [lx, lz] = local(0.6, 0); B('glow', true).box(lx, 0.8, lz, 0.38, 0.02, 0.28, { ry: ry + 0.3, col: [0.9, 0.9, 0.85] });
          const [mx, mz] = local(-0.5, -0.1); B('dark').box(mx, 0.8, mz, 0.5, 0.025, 0.36, { ry: ry - 0.2 });
          B('screen').box(mx + Math.sin(ry) * -0.17, 0.95, mz + Math.cos(ry) * -0.17, 0.48, 0.3, 0.02, { ry: ry - 0.2 });
        }
      } else if (ch === 'r') {
        const [ry, ox, oz] = propFacing(c, r), px = cx + ox * 1.25, pz = cz + oz * 1.25;
        for (const lx of [-0.62, 0.62]) {
          const x = px + lx * Math.cos(ry), z = pz - lx * Math.sin(ry);
          B('dark').box(x, 1.1, z, 1.2, 2.2, 1.1, { ry, skip: 'pz' });
          B('rack').box(x + Math.sin(ry) * 0.55, 1.1, z + Math.cos(ry) * 0.55, 1.16, 2.16, 0.001, { ry, skip: 'px nx py ny nz' });
        }
        solidRot(c, r, px, pz, 2.5, 2.2, 1.15, ry, 'metal');
      } else if (ch === 'v') {
        const alongX = isOpen(c - 1, r) || isOpen(c + 1, r); const ry = alongX ? Math.PI / 2 : 0;
        buildVehicle(th.veh, cx, cz, ry + (h1 < 0.5 ? 0 : Math.PI));
        solidRot(c, r, cx, cz, 2.3, 2.3, 3.7, ry, 'metal');
      } else if (ch === 'W') {
        // glass partition: oriented along the run of walls/glass
        const ewRun = !isOpen(c - 1, r) || !isOpen(c + 1, r) || chAt(c - 1, r) === 'W' || chAt(c + 1, r) === 'W';
        const nsOpen = isOpen(c, r - 1) || isOpen(c, r + 1);
        const spanX = nsOpen || ewRun; // pane spans X (lies in the XY plane at cz)
        const ry = spanX ? 0 : Math.PI / 2, gH = S.ceiling ? H : Math.min(H, 3.4);
        B('trim').box(cx, 0.45, cz, T, 0.9, 0.45, { ry });
        B('glass').box(cx, 0.9 + (gH - 0.9) / 2, cz, T, gH - 0.9, 0.06, { ry, skip: 'px nx py ny' });
        B('trim').box(cx, gH - 0.05, cz, T, 0.1, 0.2, { ry });
        for (const s of [-1.33, 0, 1.33]) B('trim').box(cx + (spanX ? s : 0), 0.9 + (gH - 0.9) / 2, cz + (spanX ? 0 : s), 0.06, gH - 0.9, 0.12, { ry });
        if (spanX) { addBox(c, r, c * T, 0, cz - 0.24, c * T + T, 0.9, cz + 0.24, 'wall'); addBox(c, r, c * T, 0.9, cz - 0.08, c * T + T, gH, cz + 0.08, 'glass'); }
        else { addBox(c, r, cx - 0.24, 0, r * T, cx + 0.24, 0.9, r * T + T, 'wall'); addBox(c, r, cx - 0.08, 0.9, r * T, cx + 0.08, gH, r * T + T, 'glass'); }
        if (!S.ceiling && gH < H) { /* open above: fine */ }
      }
    } catch (e) { console.error('[world] prop', ch, e); }
  }
}
function buildVehicle(kind, cx, cz, ry) {
  const P = (lx, ly, lz) => [cx + lx * Math.cos(ry) + lz * Math.sin(ry), ly, cz - lx * Math.sin(ry) + lz * Math.cos(ry)];
  const bx = (mat, lx, ly, lz, sx, sy, sz, o = {}) => { const [x, y, z] = P(lx, ly, lz); B(mat, mat === 'glow').box(x, y, z, sx, sy, sz, { ...o, ry: ry + (o.ry || 0) }); };
  const wheel = (lx, lz, rad = 0.42, w = 0.3) => { const [x, y, z] = P(lx, rad, lz); B('dark').geo(prim('cyl'), M4(x, y, z, 0, ry, Math.PI / 2, rad * 2, w, rad * 2)); };
  const glowB = (lx, ly, lz, sx, sy, sz, col) => bx('glow', lx, ly, lz, sx, sy, sz, { col });
  const amber = [2.4, 1.3, 0.3], red = [2.2, 0.15, 0.1], white = [2.4, 2.3, 2.0], cyan = [0.4, 2.0, 2.6];
  if (kind === 'snowcat') {
    for (const s of [-0.85, 0.85]) bx('dark', s, 0.35, 0, 0.5, 0.7, 3.6);
    bx('paint', 0, 1.05, 0.2, 2.0, 0.75, 3.2); bx('paint', 0, 1.85, -0.5, 1.8, 0.85, 1.7); bx('glass', 0, 1.85, 0.36, 1.6, 0.6, 0.02);
    bx('glass', 0.91, 1.88, -0.5, 0.02, 0.55, 1.4); bx('glass', -0.91, 1.88, -0.5, 0.02, 0.55, 1.4);
    bx('dark', 0, 2.32, -0.5, 1.6, 0.08, 0.3); glowB(0, 2.4, -0.5, 1.2, 0.08, 0.14, amber);
    glowB(-0.65, 1.15, 1.81, 0.3, 0.16, 0.02, white); glowB(0.65, 1.15, 1.81, 0.3, 0.16, 0.02, white);
    bx('trim', 0, 0.75, 1.9, 2.2, 0.5, 0.2);
  } else if (kind === 'truck') {
    bx('dark', 0, 0.7, 0, 1.9, 0.25, 3.7);
    bx('paint', 0, 1.45, 1.15, 2.0, 1.3, 1.3); bx('glass', 0, 1.75, 1.81, 1.8, 0.55, 0.02);
    bx('crate', 0, 1.55, -0.65, 2.1, 1.5, 2.3, { uv: 0 });
    for (const lz of [1.2, -0.4, -1.2]) for (const s of [-0.9, 0.9]) wheel(s, lz, 0.45);
    glowB(-0.7, 1.05, 1.82, 0.28, 0.14, 0.02, white); glowB(0.7, 1.05, 1.82, 0.28, 0.14, 0.02, white);
    glowB(-0.8, 0.9, -1.86, 0.2, 0.1, 0.02, red); glowB(0.8, 0.9, -1.86, 0.2, 0.1, 0.02, red);
  } else if (kind === 'car') {
    bx('paint', 0, 0.62, 0, 1.75, 0.55, 3.9); bx('paint', 0, 1.1, -0.2, 1.55, 0.45, 2.0);
    bx('glass', 0, 1.12, 0.81, 1.45, 0.38, 0.02, { ry: 0 }); bx('glass', 0, 1.12, -1.21, 1.45, 0.38, 0.02);
    for (const lz of [1.2, -1.25]) for (const s of [-0.82, 0.82]) wheel(s, lz, 0.33, 0.24);
    glowB(-0.62, 0.72, 1.96, 0.36, 0.1, 0.02, white); glowB(0.62, 0.72, 1.96, 0.36, 0.1, 0.02, white);
    glowB(0, 0.75, -1.96, 1.5, 0.08, 0.02, red);
    const [x, , z] = P(0, 0, 0); const pr = 1.6, g = B('pool'); g.quad([x - pr, 0.02, z + pr * 1.4], [x + pr, 0.02, z + pr * 1.4], [x + pr, 0.02, z - pr * 1.4], [x - pr, 0.02, z - pr * 1.4], [0, 1, 0]);
  } else if (kind === 'crane') {
    bx('paint', 0, 0.9, 0, 2.2, 1.8, 3.2); bx('dark', 0, 1.95, 0.6, 1.4, 0.3, 1.4);
    { const [x, y, z] = P(0, 2.6, 0.6); B('paint').geo(prim('cyl'), M4(x, y, z, 0, 0, 0, 1.2, 1.2, 1.2)); }
    { const [x, y, z] = P(0, 3.6, -0.4); B('paint').box(x, y, z, 0.5, 0.5, 3.5, { ry: ry, uv: 1 }); }
    bx('trim', -0.7, 2.1, -1.1, 0.25, 0.6, 0.25); bx('trim', 0.7, 2.1, -1.1, 0.25, 0.6, 0.25);
    glowB(0, 3.0, 0.6, 0.2, 0.2, 0.2, amber);
  } else if (kind === 'generator') {
    bx('paint', 0, 0.95, 0, 2.2, 1.9, 3.4); bx('trim', 0, 0.08, 0, 2.3, 0.16, 3.5);
    for (const lz of [-0.8, 0.8]) { const [x, y, z] = P(0, 1.92, lz); B('dark').geo(prim('cyl'), M4(x, y, z, 0, 0, 0, 1.3, 0.06, 1.3)); B('trim').geo(prim('torus'), M4(x, y + 0.03, z, Math.PI / 2, 0, 0, 1.3, 1.3, 1.3)); }
    glowB(1.11, 1.4, 1.2, 0.02, 0.12, 0.3, [0.3, 2.4, 0.6]);
    bx('dark', 1.11, 0.9, 0, 0.02, 1.0, 1.6);
  } else if (kind === 'uplink') {
    bx('paint', 0, 0.35, 0, 2.3, 0.7, 3.6); bx('trim', 0, 0.75, 0, 1.9, 0.1, 3.0);
    for (const lz of [-0.9, 0.9]) {
      const [x, , z] = P(0, 0, lz); B('dark').geo(prim('cyl'), M4(x, 1.4, z, 0, 0, 0, 0.9, 1.3, 0.9));
      B('glow', true).geo(prim('torus'), M4(x, 1.2, z, Math.PI / 2, 0, 0, 1.15, 1.15, 1.15), cyan); B('glow', true).geo(prim('torus'), M4(x, 1.7, z, Math.PI / 2, 0, 0, 1.05, 1.05, 1.05), cyan);
      B('glow', true).geo(prim('cyl'), M4(x, 2.15, z, 0, 0, 0, 0.25, 0.3, 0.25), [2.6, 1.0, 0.2]);
    }
    glowB(1.16, 0.4, 0, 0.02, 0.1, 3.0, [2.6, 0.8, 0.2]); glowB(-1.16, 0.4, 0, 0.02, 0.1, 3.0, [2.6, 0.8, 0.2]);
  } else {
    bx('paint', 0, 1.0, 0, 2.2, 2.0, 3.4);
  }
}

// ───────────────────────────── doors ─────────────────────────────
function buildDoors() {
  const th = S.th, H = S.wallH, dh = S.doorH, list = [];
  for (let r = 0; r < S.H; r++) for (let c = 0; c < S.W; c++) {
    const ch = S.grid[r][c]; if (!DOORS.has(ch)) continue;
    const ns = (isOpen(c, r - 1) || kindAt(c, r - 1) === K_DOOR) || (isOpen(c, r + 1) || kindAt(c, r + 1) === K_DOOR);
    const ew = (isOpen(c - 1, r) || kindAt(c - 1, r) === K_DOOR) || (isOpen(c + 1, r) || kindAt(c + 1, r) === K_DOOR);
    const spanX = ns || !ew; // panels span X when passage runs N-S
    const cx = c * T + T / 2, cz = r * T + T / 2, x0 = c * T, z0 = r * T, x1 = x0 + T, z1 = z0 + T, jw = 0.6;
    const d = { c, r, type: ch, locked: ch !== 'D', open: 0, target: 0, hold: false, spanX, cx, cz, idle: 0, warned: false, state: false, idx: list.length };
    list.push(d); S.doorMap.set(r * S.W + c, d);
    // jambs & lintel (collision static)
    const wsurf = th.wallSurf;
    if (spanX) {
      addBox(c, r, x0, 0, z0, x0 + jw, 1e5, z1, wsurf); addBox(c, r, x1 - jw, 0, z0, x1, 1e5, z1, wsurf); addBox(c, r, x0, dh, z0, x1, S.ceiling ? 1e5 : H, z1, wsurf, false);
    } else {
      addBox(c, r, x0, 0, z0, x1, 1e5, z0 + jw, wsurf); addBox(c, r, x0, 0, z1 - jw, x1, 1e5, z1, wsurf); addBox(c, r, x0, dh, z0, x1, S.ceiling ? 1e5 : H, z1, wsurf, false);
    }
    const wb = B('wallA'), tb = B('trim');
    const sx = spanX ? jw : T, sz = spanX ? T : jw;
    // jambs (wall material) + lintel
    if (spanX) {
      wb.box(x0 + jw / 2, H / 2, cz, jw, H, T, { uv: [4, H], skip: 'nx' }); wb.box(x1 - jw / 2, H / 2, cz, jw, H, T, { uv: [4, H], skip: 'px' });
      wb.box(cx, dh + (H - dh) / 2, cz, T - 2 * jw, H - dh, T, { uv: [4, H], skip: 'px nx py' });
    } else {
      wb.box(cx, H / 2, z0 + jw / 2, T, H, jw, { uv: [4, H], skip: 'nz' }); wb.box(cx, H / 2, z1 - jw / 2, T, H, jw, { uv: [4, H], skip: 'pz' });
      wb.box(cx, dh + (H - dh) / 2, cz, T, H - dh, T - 2 * jw, { uv: [4, H], skip: 'pz nz py' });
    }
    void sx; void sz;
    // metal frame at the door plane + threshold + lintel light
    const ry = spanX ? 0 : Math.PI / 2, open = T - 2 * jw;
    const lx = (o) => [cx + (spanX ? o : 0), cz + (spanX ? 0 : o)];
    for (const s of [-1, 1]) { const [x, z] = lx(s * (open / 2 + 0.06)); tb.box(x, dh / 2, z, 0.14, dh, 0.5, { ry }); }
    { const [x, z] = lx(0); tb.box(x, dh + 0.08, z, open + 0.26, 0.16, 0.5, { ry }); B('dark').box(x, 0.01, z, open, 0.03, 0.6, { ry }); }
    const tcol = ch === 'R' ? [2.6, 0.2, 0.15] : ch === 'B' ? [0.2, 0.7, 2.8] : ch === 'X' ? [2.6, 1.6, 0.2] : col3(th.accent, 2.2);
    for (const side of [-1, 1]) {
      const off = side * 0.27; const x = cx + (spanX ? 0 : off), z = cz + (spanX ? off : 0);
      B('glow', true).box(x, dh + 0.24, z, spanX ? open * 0.5 : 0.04, 0.08, spanX ? 0.04 : open * 0.5, { col: tcol });
    }
    if (ch !== 'D') { // hazard decals on jamb fronts
      for (const side of [-1, 1]) for (const fs of [-1, 1]) {
        const db = B('decal'), [u0, v0, u1, v1] = SIGN_UV(3), y0 = 0.1, y1 = 0.5;
        if (spanX) { const zf = cz + fs * T / 2 + fs * 0.005, xa = side < 0 ? x0 : x1 - jw, xb = side < 0 ? x0 + jw : x1; db.quad([fs > 0 ? xa : xb, y0, zf], [fs > 0 ? xb : xa, y0, zf], [fs > 0 ? xb : xa, y1, zf], [fs > 0 ? xa : xb, y1, zf], [0, 0, fs], [u0, v0, u1, v0, u1, v1, u0, v1]); }
        else { const xf = cx + fs * T / 2 + fs * 0.005, za = side < 0 ? z0 : z1 - jw, zb = side < 0 ? z0 + jw : z1; db.quad([xf, y0, fs > 0 ? zb : za], [xf, y0, fs > 0 ? za : zb], [xf, y1, fs > 0 ? za : zb], [xf, y1, fs > 0 ? zb : za], [fs, 0, 0], [u0, v0, u1, v0, u1, v1, u0, v1]); }
      }
    }
  }
  S.doors = list;
  if (!list.length) return;
  const n = list.length * 2, pw = (T - 2 * 0.6) / 2 + 0.04;
  const pg = trackG(new THREE.BoxGeometry(pw, dh, 0.14));
  const panels = new THREE.InstancedMesh(pg, S.mats.door, n); panels.name = 'w_doors';
  const sg = trackG(new THREE.BoxGeometry(0.07, dh * 0.7, 0.17));
  const strips = new THREE.InstancedMesh(sg, trackM(new THREE.MeshBasicMaterial({ color: 0xffffff })), n); strips.name = 'w_doorstrips';
  const tint = { D: new THREE.Color(1, 1, 1), R: new THREE.Color(1, 0.55, 0.5), B: new THREE.Color(0.55, 0.7, 1.1), X: new THREE.Color(1, 0.85, 0.45) };
  for (const d of list) for (let i = 0; i < 2; i++) panels.setColorAt(d.idx * 2 + i, tint[d.type]);
  panels.instanceMatrix.setUsage(THREE.DynamicDrawUsage); strips.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (S.hi && G.renderer?.shadowMap?.enabled && !S.ceiling) { panels.castShadow = true; panels.receiveShadow = true; }
  S.root.add(panels, strips); S.doorPanels = panels; S.doorStrips = strips; S.panelW = pw;
  for (const d of list) { setDoorStrip(d); placeDoor(d); }
  panels.instanceColor.needsUpdate = true; panels.computeBoundingSphere(); strips.computeBoundingSphere();
  panels.frustumCulled = false; strips.frustumCulled = false;
}
function setDoorStrip(d) {
  if (!S?.doorStrips) return;
  const col = d.locked ? (d.type === 'R' ? [2.6, 0.15, 0.1] : d.type === 'B' ? [0.2, 0.6, 3] : [2.6, 1.2, 0.1]) : col3(d.type === 'D' ? S.th.accent : '#3cff7a', 2.2);
  const cc = new THREE.Color(col[0], col[1], col[2]);
  for (let i = 0; i < 2; i++) S.doorStrips.setColorAt(d.idx * 2 + i, cc);
  S.doorStrips.instanceColor.needsUpdate = true;
}
const _dm = new THREE.Matrix4(), _dq = new THREE.Quaternion(), _dp = new THREE.Vector3(), _ds = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0);
function placeDoor(d) {
  const ease = d.open * d.open * (3 - 2 * d.open), pw = S.panelW, slide = pw * 0.96 * ease;
  _dq.setFromAxisAngle(_up, d.spanX ? 0 : Math.PI / 2);
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, o = s * (pw / 2 - 0.02 + slide);
    _dp.set(d.cx + (d.spanX ? o : 0), S.doorH / 2, d.cz + (d.spanX ? 0 : o)); _dm.compose(_dp, _dq, _ds); S.doorPanels.setMatrixAt(d.idx * 2 + i, _dm);
    const so = s * (0.04 + slide) ; _dp.set(d.cx + (d.spanX ? so : 0), S.doorH * 0.5, d.cz + (d.spanX ? 0 : so)); _dm.compose(_dp, _dq, _ds); S.doorStrips.setMatrixAt(d.idx * 2 + i, _dm);
  }
  S.doorPanels.instanceMatrix.needsUpdate = true; S.doorStrips.instanceMatrix.needsUpdate = true;
}
// current panel boxes of a door (clipped to its cell): calls fn(x0,y0,z0,x1,y1,z1)
function doorPanelBoxes(d, fn) {
  const ease = d.open * d.open * (3 - 2 * d.open), pw = S.panelW, slide = pw * 0.96 * ease, half = T / 2 - 0.6, th = 0.09;
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, inner = s * (slide - 0.02), outer = s * half; // panel occupies [inner, outer] along span (clipped to opening)
    const a = Math.min(inner, outer), b = Math.max(inner, outer); if (b - a < 0.02) continue;
    if (d.spanX) fn(d.cx + a, 0, d.cz - th, d.cx + b, S.doorH, d.cz + th); else fn(d.cx - th, 0, d.cz + a, d.cx + th, S.doorH, d.cz + b);
  }
}
function updateDoors(dt) {
  if (!S.doors.length) return;
  const pp = G.player?.pos, list = G.enemies?.list;
  const keys = G.player?.keys, has = (k) => !!keys && (keys.has ? keys.has(k) : Array.isArray(keys) ? keys.includes(k) : !!keys[k]);
  for (const d of S.doors) {
    let want = d.hold;
    const pd = pp ? Math.hypot(pp.x - d.cx, pp.z - d.cz) : 99;
    if (d.locked && (d.type === 'R' || d.type === 'B')) {
      const key = d.type === 'R' ? 'red' : 'blue';
      if (pd < 3.6) {
        if (has(key)) { d.locked = false; setDoorStrip(d); bus.emit('toast', { text: (d.type === 'R' ? 'Red' : 'Blue') + ' keycard accepted' }); }
        else if (!d.warned) { d.warned = true; bus.emit('toast', { text: (d.type === 'R' ? 'Red' : 'Blue') + ' keycard required' }); }
      } else if (pd > 5) d.warned = false;
    }
    if (!d.locked && !want) {
      if (pd < 3.6 && G.player?.alive !== false) want = true;
      else if (Array.isArray(list)) for (const e of list) { if (e && e.alive && e.pos && e.type !== 'camera' && e.type !== 'turret' && Math.abs(e.pos.x - d.cx) < 3.6 && Math.abs(e.pos.z - d.cz) < 3.6) { want = true; break; } }
    }
    if (want) d.idle = 0; else d.idle += dt;
    const target = want ? 1 : (d.idle > 0.8 ? 0 : d.open > 0 ? 1 : 0);
    if (target !== d.target) { d.target = target; bus.emit('door', { open: target === 1, pos: new THREE.Vector3(d.cx, 1.5, d.cz), type: d.type }); }
    // never close onto the player
    if (d.target === 0 && pd < 1.2) { d.target = 1; }
    const prev = d.open;
    d.open = clamp(d.open + (d.target ? 2.4 : -1.6) * dt, 0, 1);
    if (d.open !== prev) placeDoor(d);
  }
}

// ───────────────────────────── water / pits ─────────────────────────────
function buildWater() {
  const th = S.th, type = th.water;
  const cells = []; for (let r = 0; r < S.H; r++) for (let c = 0; c < S.W; c++) if (S.grid[r][c] === '~') cells.push([c, r]);
  const deep = type === 'abyss' || type === 'sea';
  const level = { ice: -0.7, canal: -0.9, sea: -26, oasis: -0.6, sewer: -0.8, abyss: -40 }[type] ?? -0.7;
  const pitDepth = deep ? (type === 'sea' ? 3 : 40) : -level + 0.6;
  if (th.ocean || type === 'sea') {
    const wn = waterNormalTex(); wn.repeat.set(60, 60);
    S.oceanMat = trackM(new THREE.MeshStandardMaterial({ color: '#0e2a36', roughness: 0.12, metalness: 0.2, normalMap: wn, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 1.4 }));
    const g = trackG(new THREE.PlaneGeometry(1400, 1400)); g.rotateX(-Math.PI / 2); g.attributes.uv.array.forEach((v, i, a) => { a[i] = v; });
    const m = new THREE.Mesh(g, S.oceanMat); m.position.set(S.W * T / 2, -26, S.H * T / 2); m.name = 'w_ocean'; S.root.add(m);
    // rig legs
    for (const [c, r] of [[0, 0], [S.W, 0], [0, S.H], [S.W, S.H], [S.W / 2, -0.5], [S.W / 2, S.H + 0.5]]) B('rail').geo(prim('cyl'), M4(c * T, -14, r * T, 0, 0, 0, 3.2, 26, 3.2));
    if (!S.mats.rail) S.mats.rail = trackM(new THREE.MeshStandardMaterial({ color: '#e3ad12', roughness: 0.45, metalness: 0.5, map: S.mats.metal.map }));
    // deck underside so the drop looks solid
    const ub = B('dark'); ub.quad([0, -1.6, 0], [S.W * T, -1.6, 0], [S.W * T, -1.6, S.H * T], [0, -1.6, S.H * T], [0, -1, 0], [0, 0, S.W, 0, S.W, S.H, 0, S.H]);
  }
  if (!cells.length) return;
  const set = new Set(cells.map(([c, r]) => r * S.W + c));
  const sideMat = deep ? 'dark' : 'wallB';
  for (const [c, r] of cells) {
    const x0 = c * T, z0 = r * T, x1 = x0 + T, z1 = z0 + T;
    for (let d = 0; d < 4; d++) {
      const nc = c + DIRS[d][0], nr = r + DIRS[d][1]; if (set.has(nr * S.W + nc)) continue;
      // face of the pit wall, facing into this water cell (normal = -dir)
      const f = faceGeom(nc, nr, d ^ 1); // neighbour's face toward us
      fQuad(B(sideMat), f, 0, T, -pitDepth, 0, 0, [0, 0, 1, 0, 1, pitDepth / S.wallH, 0, pitDepth / S.wallH]);
      fBox(B('trim'), f, T / 2, -0.06, T, 0.12, 0.12, -0.02);
    }
    if (type !== 'sea' && type !== 'abyss') B('water').quad([x0, level, z1], [x1, level, z1], [x1, level, z0], [x0, level, z0], [0, 1, 0], [x0 / 8, -z1 / 8, x1 / 8, -z1 / 8, x1 / 8, -z0 / 8, x0 / 8, -z0 / 8]);
    if (type === 'abyss') { const y = -pitDepth; B('glow', true).quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], null, col3(S.th.accent2, 0.6)); }
    if (type === 'ice' && cellHash(c, r, 30) < 0.6) { const s = 0.8 + cellHash(c, r, 31) * 1.2; B('alt').box(x0 + 1 + cellHash(c, r, 32) * 2, level + 0.08, z0 + 1 + cellHash(c, r, 33) * 2, s * 1.3, 0.3, s, { ry: cellHash(c, r, 34) * 3, uv: 4 }); }
  }
  if (type !== 'sea' && type !== 'abyss') {
    const wn = waterNormalTex(); wn.repeat.set(1, 1);
    const colr = { ice: '#14303f', canal: '#0b1620', oasis: '#1d5a5a', sewer: '#2a3322' }[type] || '#123';
    S.waterMat = S.mats.water = trackM(new THREE.MeshStandardMaterial({ color: colr, roughness: 0.06, metalness: 0.3, normalMap: wn, normalScale: new THREE.Vector2(0.6, 0.6), transparent: true, opacity: 0.92, envMapIntensity: 1.6 }));
  }
}

// ───────────────────────────── decorations (signs, lamps, light strips, clutter) ─────────────────────────────
function buildDecor() {
  const th = S.th, H = S.wallH, outdoor = !S.ceiling;
  const signW = [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15], signPick = (h) => signW[Math.floor(h * signW.length)];
  let lampCount = 0;
  for (const f of S.faces) {
    if (f.perim) continue;
    const h = cellHash(f.c, f.r, 40 + f.d), h2 = cellHash(f.c, f.r, 50 + f.d);
    // signage
    if (h < 0.16) {
      const i = signPick(h2), [u0, v0, u1, v1] = SIGN_UV(i), w = i === 2 || i === 12 ? 3.0 : 2.4, hh = w / 4, y = i === 2 || i === 12 ? 2.6 : 1.9 + h2 * 0.5;
      fQuad(B('decal'), f, (T - w) / 2, (T + w) / 2, y, y + hh, 0.02, [u0, v0, u1, v0, u1, v1, u0, v1]);
    } else if (h < 0.24 && S.mats.lit) {
      const i = Math.floor(h2 * 16), [u0, v0, u1, v1] = SIGN_UV(i); fQuad(B('lit'), f, 0.4, T - 0.4, 2.6, 3.5, 0.04, [u0, v0, u1, v0, u1, v1, u0, v1]);
    } else if (h < 0.3) { // floor hazard stripe at wall base
      const [u0, v0, u1, v1] = SIGN_UV(3); fQuad(B('decal'), f, 0.2, T - 0.2, 0.19, 0.5, 0.02, [u0, v0, u1, v0, u1, v1, u0, v1]);
    }
    // accent light strip
    if (h2 < (outdoor ? 0.18 : 0.42)) {
      const y = outdoor ? 3.0 : H - 0.45;
      fBox(B('accent'), f, T / 2, y, T - 0.5, 0.06, 0.05, 0);
      if (!outdoor) fBox(B('trim'), f, T / 2, y + 0.07, T - 0.4, 0.06, 0.12, 0);
    }
    // wall lamps (outdoor sconces with fake light cones)
    if (outdoor && cellHash(f.c, f.r, 60 + f.d) < 0.2 && lampCount < 60) {
      lampCount++;
      fBox(B('trim'), f, T / 2, 3.35, 0.5, 0.18, 0.4, 0);
      fBox(B('lamp'), f, T / 2, 3.24, 0.42, 0.04, 0.32, 0.02);
      const tx = (f.b[0] - f.a[0]) / T, tz = (f.b[1] - f.a[1]) / T, x = f.a[0] + tx * T / 2 + f.n[0] * 0.9, z = f.a[1] + tz * T / 2 + f.n[1] * 0.9;
      if ((S.level.sky || th.sky) !== 'day') B('cone').geo(prim('cone'), M4(x, 1.65, z, 0, 0, 0, 4.2, 3.3, 4.2));
      spotPool(f, T / 2, 0, 0);
    }
    // pipes / conduits on industrial themes
    if ((S.level.theme === 'rig' || S.level.theme === 'prison' || S.level.theme === 'arctic') && cellHash(f.c, f.r, 70 + f.d) < 0.25) {
      const y = 3.6 + cellHash(f.c, f.r, 71) * 0.4, tx = (f.b[0] - f.a[0]) / T, tz = (f.b[1] - f.a[1]) / T, ry = Math.atan2(-tz, tx);
      B('metal').geo(prim('cyl'), M4(f.a[0] + tx * T / 2 + f.n[0] * 0.2, y, f.a[1] + tz * T / 2 + f.n[1] * 0.2, 0, ry, Math.PI / 2, 0.22, T, 0.22));
    }
  }
  // outdoor lamp posts along open areas (decorative), plus a few bollards
  if (outdoor) {
    let n = 0;
    for (let r = 1; r < S.H - 1; r++) for (let c = 1; c < S.W - 1; c++) {
      if (S.grid[r][c] !== '.' && S.grid[r][c] !== ',') continue;
      if (cellHash(c, r, 80) > 0.06 || n > 18) continue;
      // need a wall neighbour to stand next to
      let wd = -1; for (let d = 0; d < 4; d++) if (isSolidWall(c + DIRS[d][0], r + DIRS[d][1])) { wd = d; break; } if (wd < 0) continue;
      n++; const px = c * T + T / 2 + DIRS[wd][0] * 1.55, pz = r * T + T / 2 + DIRS[wd][1] * 1.55; lampPost(px, pz, -DIRS[wd][0], -DIRS[wd][1]);
    }
  }
}
function lampPost(x, z, dx, dz) {
  const day = (S.level.sky || S.th.sky) === 'day';
  const hgt = 4.6; B('dark').geo(prim('cyl'), M4(x, hgt / 2, z, 0, 0, 0, 0.14, hgt, 0.14));
  const hx = x + dx * 0.7, hz = z + dz * 0.7;
  B('dark').box((x + hx) / 2, hgt, (z + hz) / 2, Math.abs(dx) * 0.7 + 0.08, 0.08, Math.abs(dz) * 0.7 + 0.08);
  B('trim').box(hx, hgt - 0.05, hz, 0.5, 0.14, 0.5); B('lamp').box(hx, hgt - 0.13, hz, 0.4, 0.02, 0.4);
  if (!day) B('cone').geo(prim('cone'), M4(hx, (hgt - 0.15) / 2, hz, 0, 0, 0, 4.6, hgt - 0.15, 4.6));
  const pr = 3; B('pool').quad([hx - pr, 0.025, hz + pr], [hx + pr, 0.025, hz + pr], [hx + pr, 0.025, hz - pr], [hx - pr, 0.025, hz - pr], [0, 1, 0]);
  S.lampSpots = S.lampSpots || []; S.lampSpots.push([hx, hgt - 0.4, hz]);
}

// ───────────────────────────── sky / fog / lights / env ─────────────────────────────
function buildSky(level, th) {
  const skyKey = level.sky || th.sky, pre = SKIES[skyKey] || SKIES.night;
  const fogA = level.fog || th.fog;
  const fogCol = new THREE.Color(fogA[0]);
  G.scene.fog = new THREE.Fog(fogCol, fogA[1] ?? 15, fogA[2] ?? 100);
  G.scene.background = fogCol.clone();
  const sd = new THREE.Vector3(...th.sun[2]).normalize();
  if (skyKey === 'day') sd.y = Math.max(sd.y, 0.7); if (skyKey === 'dusk') sd.y = Math.min(sd.y, 0.18);
  sd.normalize(); S.sunDir = sd;
  const sunCol = skyKey === 'dusk' ? new THREE.Color('#ff9a5a') : skyKey === 'day' ? new THREE.Color('#fff2d8') : new THREE.Color(th.sun[0]);
  const U = S.skyU = {
    uTop: { value: new THREE.Color(pre.top) }, uHor: { value: fogCol.clone().lerp(new THREE.Color(pre.top), skyKey === 'day' ? 0.15 : 0.0) }, uBot: { value: new THREE.Color(pre.bot).lerp(fogCol, 0.5) },
    uSunDir: { value: sd }, uSunCol: { value: sunCol }, uCloudCol: { value: new THREE.Color(pre.cloudCol) },
    uSunSize: { value: pre.sunSize }, uHaze: { value: pre.haze }, uStars: { value: pre.stars }, uClouds: { value: pre.clouds }, uTime: { value: 0 },
    uAurora: { value: th.aurora && skyKey === 'night' ? 1 : 0 }, uFlash: { value: 0 }, uMoon: { value: pre.moon },
  };
  const mat = trackM(new THREE.ShaderMaterial({ uniforms: U, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false }));
  const sky = new THREE.Mesh(trackG(new THREE.SphereGeometry(340, 32, 16)), mat); sky.renderOrder = -10; sky.frustumCulled = false; sky.name = 'w_sky';
  S.root.add(sky); S.sky = sky; S.skyMat = mat;
  S.storm = !!pre.storm; S.flash = 0; S.flashT = 3; S.flashBurst = 0;
  S.skyKey = skyKey;
  // distant backdrop ring
  if (th.backdrop && (!S.ceiling || th.perimIndoor === 'glass')) buildBackdrop(th, fogCol);
}
function buildBackdrop(th, fogCol) {
  const kind = th.backdrop, Wc = G.settings.quality === 'high' ? 2048 : 1024, Hc = Wc / 4;
  const key = 'bd|' + kind + '|' + th.bd.join() + Wc;
  let cnv = PAINT_CACHE.get(key);
  if (!cnv) {
    cnv = mkCanvas(Wc, Hc); const x = cnv.getContext('2d'), R = mulberry32(strHash(key)), far = new THREE.Color(th.bd[1]), near = new THREE.Color(th.bd[0]);
    const per = (xx, fr, ph) => Math.sin(xx / Wc * TAU * fr + ph);
    if (kind === 'mountains' || kind === 'mesas' || kind === 'hills') {
      const layers = kind === 'hills' ? 2 : 3;
      for (let L = 0; L < layers; L++) {
        const k = L / Math.max(1, layers - 1), col = far.clone().lerp(near, k), ph = [R() * 6, R() * 6, R() * 6, R() * 6];
        const base = Hc * (kind === 'hills' ? 0.7 : 0.62) + L * Hc * 0.07, amp = Hc * (kind === 'hills' ? 0.08 : 0.32 - L * 0.06);
        for (let xx = 0; xx < Wc; xx++) {
          let h;
          if (kind === 'mesas') { const v = per(xx, 3 + L, ph[0]) * 0.6 + per(xx, 7, ph[1]) * 0.4; h = base - (v > 0.15 ? amp * 0.8 : amp * 0.15 * (v + 1)) - per(xx, 40, ph[2]) * 3; }
          else { const v = Math.abs(per(xx, 2 + L, ph[0])) * 0.5 + Math.abs(per(xx, 5 + L * 2, ph[1])) * 0.3 + Math.abs(per(xx, 13, ph[2])) * 0.15 + per(xx, 37, ph[3]) * 0.05; h = base - v * amp; }
          if (kind === 'hills') h -= (R() < 0.5 ? 1 : 0) * 4 + Math.abs(per(xx, 160, ph[3])) * 6;
          x.fillStyle = '#' + col.getHexString(); x.fillRect(xx, h, 1, Hc - h);
          if (th.snowCap && kind === 'mountains') { const sn = Math.max(0, (base - amp * 0.55) - h); if (sn > 0) { x.fillStyle = `rgba(235,240,250,${0.55 - k * 0.25})`; x.fillRect(xx, h, 1, sn * 0.9 + 2); } }
        }
      }
      const g = x.createLinearGradient(0, Hc * 0.3, 0, Hc); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#' + fogCol.getHexString()); x.fillStyle = g; x.globalAlpha = 0.6; x.fillRect(0, 0, Wc, Hc); x.globalAlpha = 1;
      if (kind === 'hills') for (let i = 0; i < 40; i++) { x.fillStyle = R() < 0.5 ? '#ffcf8a' : '#ff5040'; x.fillRect(R() * Wc, Hc * 0.62 + R() * Hc * 0.2, 2, 2); }
    } else if (kind === 'skyline') {
      const low = th.bdLow;
      for (let L = 0; L < 3; L++) {
        const k = L / 2, col = far.clone().lerp(near, k);
        let xx = 0;
        while (xx < Wc) {
          const w = 18 + R() * 60, h = (low ? Hc * 0.25 : Hc * 0.18) + R() * Hc * (0.45 - L * 0.1), top = (low ? Hc * 0.6 : Hc * 0.75) - h + L * Hc * 0.06;
          x.fillStyle = '#' + col.getHexString(); x.fillRect(xx, top, w, Hc - top);
          for (let wy = top + 4; wy < Hc; wy += 5) for (let wx = xx + 3; wx < xx + w - 3; wx += 4) if (R() < 0.22 - L * 0.04) { x.fillStyle = R() < 0.75 ? `rgba(255,${200 + R() * 40 | 0},140,${0.5 + k * 0.4})` : `rgba(140,220,255,${0.5 + k * 0.4})`; x.fillRect(wx, wy, 2, 2); }
          if (R() < 0.15) { x.fillStyle = '#ff3030'; x.fillRect(xx + w / 2, top - 6, 2, 2); x.fillStyle = '#' + col.getHexString(); x.fillRect(xx + w / 2, top - 4, 1, 4); }
          xx += w + R() * 6;
        }
      }
      const g = x.createLinearGradient(0, Hc * 0.4, 0, Hc); g.addColorStop(0, 'rgba(255,120,200,0)'); g.addColorStop(1, 'rgba(255,140,90,0.35)'); x.fillStyle = g; x.fillRect(0, 0, Wc, Hc);
    }
    PAINT_CACHE.set(key, cnv);
  }
  const t = canvasTex(cnv, true, true);
  const low = th.bdLow, rad = 270, h = low ? 190 : 110, y = low ? -150 : -h * 0.62 + 36;
  const g = trackG(new THREE.CylinderGeometry(rad, rad, h, 64, 1, true));
  const m = new THREE.Mesh(g, trackM(new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.BackSide, fog: false, depthWrite: false, color: new THREE.Color(0.75, 0.75, 0.8) })));
  m.position.set(S.W * T / 2, y + h / 2, S.H * T / 2); m.renderOrder = -9; m.name = 'w_backdrop'; S.root.add(m);
  if (low) { // city glow carpet far below
    const pg = trackG(new THREE.PlaneGeometry(700, 700)); pg.rotateX(-Math.PI / 2);
    const pm = new THREE.Mesh(pg, trackM(new THREE.MeshBasicMaterial({ map: radialTex('rgba(255,150,90,0.55)', 'rgba(20,20,60,0)', 256, 'rgba(120,80,160,0.35)'), transparent: true, fog: false, depthWrite: false })));
    pm.position.set(S.W * T / 2, -150, S.H * T / 2); pm.renderOrder = -8; S.root.add(pm);
  }
}
function buildLights() {
  const th = S.th, lv = S.level, indoor = S.ceiling;
  const hemiI = th.hemi[2] * (indoor ? 0.75 : 1);
  const hemi = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], hemiI); S.root.add(hemi); S.hemi = hemi; S.hemiBase = hemiI;
  const sun = new THREE.DirectionalLight(S.skyKey === 'dusk' ? '#ffb27a' : th.sun[0], th.sun[1] * (indoor ? 0.35 : 1));
  sun.position.copy(S.sunDir).multiplyScalar(60).add(new THREE.Vector3(S.W * T / 2, 0, S.H * T / 2)); sun.target.position.set(S.W * T / 2, 0, S.H * T / 2);
  S.root.add(sun, sun.target); S.sun = sun;
  if (!indoor && S.hi && G.renderer?.shadowMap?.enabled) {
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    const cam = sun.shadow.camera; cam.left = -40; cam.right = 40; cam.top = 40; cam.bottom = -40; cam.near = 1; cam.far = 160; cam.updateProjectionMatrix();
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  }
  // point lights: farthest-point sampling over walkable cells (prefers terminals/doors/lamp posts)
  const max = S.hi ? 6 : 3, cand = [];
  for (let r = 0; r < S.H; r++) for (let c = 0; c < S.W; c++) { const ch = S.grid[r][c]; if (S.kind[r * S.W + c] === K_FLOOR || ch === 'T') cand.push([c, r, ch === 'T' ? 1 : 0]); }
  if (!cand.length) return;
  const sp = this_spawnCell(), chosen = [[sp[0], sp[1], 0]];
  while (chosen.length < max + 1) {
    let bq = null, bv = -1;
    for (const q of cand) { let m = 1e9; for (const p of chosen) m = Math.min(m, Math.hypot(q[0] - p[0], q[1] - p[1])); m += q[2] * 1.5; if (m > bv) { bv = m; bq = q; } }
    if (!bq || bv < 3) break; chosen.push(bq);
  }
  const lampC = new THREE.Color(th.lamp), acc = new THREE.Color(th.accent);
  chosen.shift();
  chosen.forEach((q, i) => {
    const [c, r] = q, x = c * T + T / 2, z = r * T + T / 2, y = indoor ? S.wallH - 0.6 : 3.8;
    const col = i % 3 === 2 ? acc : lampC;
    const L = new THREE.PointLight(col, indoor ? 26 : 34, indoor ? 15 : 18, 1.7); L.position.set(x, y, z); S.root.add(L); S.lights.push(L);
    if (!indoor) { // visible fixture: lamp post standing against the nearest wall
      let wd = -1; for (let d = 0; d < 4; d++) if (isSolidWall(c + DIRS[d][0], r + DIRS[d][1])) { wd = d; break; }
      const dx = wd < 0 ? 0.5 : DIRS[wd][0], dz = wd < 0 ? 0 : DIRS[wd][1], px = x + dx * (wd < 0 ? 0 : 1.55), pz = z + dz * (wd < 0 ? 0 : 1.55);
      lampPost(px, pz, -dx, -dz); L.position.set(px - dx * 0.7, 4.2, pz - dz * 0.7);
    }
  });
  if (S.lights.length > 2 && ['prison', 'rig', 'arctic'].includes(S.level.theme)) S.flicker = { light: S.lights[S.lights.length - 1], base: S.lights[S.lights.length - 1].intensity };
}
function this_spawnCell() { const p = world.spawn?.pos; return p ? [Math.floor(p.x / T), Math.floor(p.z / T)] : [1, 1]; }
function buildEnv() {
  if (!G.renderer) return;
  const pm = new THREE.PMREMGenerator(G.renderer);
  const es = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 12), S.skyMat); es.add(sky);
  const panelM = new THREE.MeshBasicMaterial({ color: new THREE.Color(S.th.lamp).multiplyScalar(S.ceiling ? 4 : 2), side: THREE.DoubleSide });
  const pg = new THREE.PlaneGeometry(8, 3);
  for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(pg, panelM); const a = i / 6 * TAU; m.position.set(Math.cos(a) * 18, 14 + (i % 2) * 6, Math.sin(a) * 18); m.lookAt(0, 0, 0); es.add(m); }
  const am = new THREE.MeshBasicMaterial({ color: new THREE.Color(S.th.accent).multiplyScalar(1.5), side: THREE.DoubleSide });
  for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(pg, am); const a = i / 3 * TAU + 0.5; m.position.set(Math.cos(a) * 20, 3, Math.sin(a) * 20); m.lookAt(0, 3, 0); es.add(m); }
  const gm = new THREE.Mesh(new THREE.CircleGeometry(50, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(S.th.hemi[1]).multiplyScalar(0.6) })); gm.rotation.x = -Math.PI / 2; gm.position.y = -2; es.add(gm);
  if (S.ceiling) { const cm = new THREE.Mesh(new THREE.CircleGeometry(50, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(S.th.ceil.base).multiplyScalar(0.25), side: THREE.DoubleSide })); cm.rotation.x = Math.PI / 2; cm.position.y = 22; es.add(cm); }
  const rt = pm.fromScene(es, 0.03);
  S.env = rt; G.scene.environment = rt.texture; if ('environmentIntensity' in G.scene) G.scene.environmentIntensity = S.th.env;
  pm.dispose(); es.traverse((o) => { if (o.geometry && o !== sky) o.geometry.dispose(); if (o.material && o.material !== S.skyMat) o.material.dispose(); }); sky.geometry.dispose();
}

// ───────────────────────────── collision: circle vs AABB ─────────────────────────────
function pushBox(p, rad, x0, z0, x1, z1) {
  const qx = p.x < x0 ? x0 : p.x > x1 ? x1 : p.x, qz = p.z < z0 ? z0 : p.z > z1 ? z1 : p.z;
  const dx = p.x - qx, dz = p.z - qz, d2 = dx * dx + dz * dz;
  if (d2 >= rad * rad) return false;
  if (d2 > 1e-12) { const d = Math.sqrt(d2), k = (rad - d) / d; p.x += dx * k; p.z += dz * k; }
  else { const l = p.x - x0, r = x1 - p.x, t = p.z - z0, b = z1 - p.z, m = Math.min(l, r, t, b); if (m === l) p.x = x0 - rad; else if (m === r) p.x = x1 + rad; else if (m === t) p.z = z0 - rad; else p.z = z1 + rad; }
  return true;
}
function resolveCircle(p, rad) {
  for (let it = 0; it < 4; it++) {
    let moved = false;
    const c0 = Math.floor((p.x - rad) / T), c1 = Math.floor((p.x + rad) / T), r0 = Math.floor((p.z - rad) / T), r1 = Math.floor((p.z + rad) / T);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const k = kindAt(c, r);
      if (k === K_WALL || k === K_WATER) { if (pushBox(p, rad, c * T, r * T, c * T + T, r * T + T)) moved = true; continue; }
      if (k === K_FLOOR) continue;
      const bx = S.boxes[r * S.W + c];
      if (bx) for (const o of bx) if (o.move && pushBox(p, rad, o.b[0], o.b[2], o.b[3], o.b[5])) moved = true;
      if (k === K_DOOR) { const d = S.doorMap.get(r * S.W + c); if (d && d.open < 0.999) doorPanelBoxes(d, (x0, y0, z0, x1, y1, z1) => { if (pushBox(p, rad, x0, z0, x1, z1)) moved = true; }); }
    }
    if (!moved) break;
  }
}

// ───────────────────────────── raycast (3D DDA over the grid) ─────────────────────────────
const HIT = { nx: 0, ny: 0, nz: 0, s: 'wall', door: null };
let _slabAx = 0;
function slab(ox, oy, oz, ix, iy, iz, b, maxT) {
  let t0 = (b[0] - ox) * ix, t1 = (b[3] - ox) * ix, tmin = Math.min(t0, t1), tmax = Math.max(t0, t1), ax = 0;
  t0 = (b[1] - oy) * iy; t1 = (b[4] - oy) * iy; let a = Math.min(t0, t1), c = Math.max(t0, t1); if (a > tmin) { tmin = a; ax = 1; } if (c < tmax) tmax = c;
  t0 = (b[2] - oz) * iz; t1 = (b[5] - oz) * iz; a = Math.min(t0, t1); c = Math.max(t0, t1); if (a > tmin) { tmin = a; ax = 2; } if (c < tmax) tmax = c;
  if (tmax < tmin || tmin < 0 || tmin > maxT || tmin !== tmin) return -1;
  _slabAx = ax; return tmin;
}
function castRay(ox, oy, oz, dx, dy, dz, maxD) {
  let best = maxD, found = false; HIT.door = null;
  const ix = 1 / (Math.abs(dx) > 1e-12 ? dx : 1e-12), iy = 1 / (Math.abs(dy) > 1e-12 ? dy : 1e-12), iz = 1 / (Math.abs(dz) > 1e-12 ? dz : 1e-12);
  if (dy < -1e-6) { const t = -oy / dy; if (t >= 0 && t < best) { const px = ox + dx * t, pz = oz + dz * t, c = Math.floor(px / T), r = Math.floor(pz / T), k = kindAt(c, r); if (k !== K_WATER && k !== K_WALL) { best = t; found = true; HIT.nx = 0; HIT.ny = 1; HIT.nz = 0; HIT.s = S.grid[r][c] === ',' ? S.th.altSurf : S.th.floorSurf; } } }
  if (S.ceiling && dy > 1e-6) { const t = (S.wallH - oy) / dy; if (t >= 0 && t < best) { best = t; found = true; HIT.nx = 0; HIT.ny = -1; HIT.nz = 0; HIT.s = 'wall'; } }
  let c = Math.floor(ox / T), r = Math.floor(oz / T);
  const sc = dx > 0 ? 1 : -1, sr = dz > 0 ? 1 : -1;
  const tdc = Math.abs(dx) > 1e-12 ? Math.abs(T / dx) : Infinity, tdr = Math.abs(dz) > 1e-12 ? Math.abs(T / dz) : Infinity;
  let tmc = Math.abs(dx) > 1e-12 ? ((dx > 0 ? (c + 1) * T - ox : ox - c * T) / Math.abs(dx)) : Infinity;
  let tmr = Math.abs(dz) > 1e-12 ? ((dz > 0 ? (r + 1) * T - oz : oz - r * T) / Math.abs(dz)) : Infinity;
  let tEnter = 0, axis = -1;
  for (let guard = 0; guard < 1024; guard++) {
    if (tEnter > best) break;
    const tExit = Math.min(tmc, tmr);
    if (!inB(c, r)) {
      const y = oy + dy * tEnter;
      if (axis >= 0 && y < 1e5) { if (tEnter < best) { best = tEnter; found = true; HIT.ny = 0; if (axis === 0) { HIT.nx = -sc; HIT.nz = 0; } else { HIT.nx = 0; HIT.nz = -sr; } HIT.s = 'wall'; } }
      break;
    }
    const k = r * S.W + c, kind = S.kind[k];
    if (kind === K_WALL) {
      const top = S.top[k] || S.wallH, yIn = oy + dy * tEnter;
      if (axis >= 0) {
        if (yIn < top) { if (tEnter < best) { best = tEnter; found = true; HIT.ny = 0; if (axis === 0) { HIT.nx = -sc; HIT.nz = 0; } else { HIT.nx = 0; HIT.nz = -sr; } HIT.s = S.surf[k] || 'wall'; } break; }
        if (dy < 0) { const tt = (top - oy) / dy; if (tt >= tEnter && tt <= tExit && tt < best) { best = tt; found = true; HIT.nx = 0; HIT.ny = 1; HIT.nz = 0; HIT.s = S.surf[k] || 'wall'; break; } }
      }
    } else if (kind !== K_FLOOR && kind !== K_WATER) {
      const bx = S.boxes[k];
      if (bx) for (const o of bx) { const t = slab(ox, oy, oz, ix, iy, iz, o.b, best); if (t >= 0 && t < best) { best = t; found = true; setBoxNormal(dx, dy, dz); HIT.s = o.s; HIT.door = null; } }
      if (kind === K_DOOR) {
        const d = S.doorMap.get(k);
        if (d && d.open < 0.999) doorPanelBoxes(d, (x0, y0, z0, x1, y1, z1) => { _bb[0] = x0; _bb[1] = y0; _bb[2] = z0; _bb[3] = x1; _bb[4] = y1; _bb[5] = z1; const t = slab(ox, oy, oz, ix, iy, iz, _bb, best); if (t >= 0 && t < best) { best = t; found = true; setBoxNormal(dx, dy, dz); HIT.s = 'metal'; HIT.door = d; } });
      }
    }
    if (tmc < tmr) { tEnter = tmc; tmc += tdc; c += sc; axis = 0; } else { tEnter = tmr; tmr += tdr; r += sr; axis = 1; }
  }
  return found ? best : -1;
}
const _bb = [0, 0, 0, 0, 0, 0];
function setBoxNormal(dx, dy, dz) { HIT.nx = HIT.ny = HIT.nz = 0; if (_slabAx === 0) HIT.nx = -Math.sign(dx); else if (_slabAx === 1) HIT.ny = -Math.sign(dy); else HIT.nz = -Math.sign(dz); }

// ───────────────────────────── A* pathfinding ─────────────────────────────
let PF = null;
function nearestWalk(c, r, maxR = 3) {
  if (world.isWalkable(c, r)) return [c, r];
  for (let rad = 1; rad <= maxR; rad++) {
    let best = null, bd = 1e9;
    for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) { if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue; if (world.isWalkable(c + dc, r + dr)) { const d = dc * dc + dr * dr; if (d < bd) { bd = d; best = [c + dc, r + dr]; } } }
    if (best) return best;
  }
  return null;
}
let WK = null; // per-call walkable snapshot
const wk = (c, r) => c >= 0 && r >= 0 && c < S.W && r < S.H && WK[r * S.W + c] === 1;
function clearWalk(ax, az, bx, bz, rad = 0.42) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz); if (len < 1e-3) return true;
  const nx = -dz / len * rad, nz = dx / len * rad, n = Math.ceil(len / 0.4);
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = ax + dx * t, z = az + dz * t;
    if (!wk(Math.floor(x / T), Math.floor(z / T)) || !wk(Math.floor((x + nx) / T), Math.floor((z + nz) / T)) || !wk(Math.floor((x - nx) / T), Math.floor((z - nz) / T))) return false;
  }
  return true;
}
function findPath(from, to) {
  if (!S || !from || !to) return [];
  const W = S.W, N = W * S.H;
  if (!PF || PF.n !== N) PF = { n: N, g: new Float32Array(N), f: new Float32Array(N), par: new Int32Array(N), st: new Uint8Array(N), heap: new Int32Array(N * 8 + 8), wk: new Uint8Array(N) };
  WK = PF.wk; for (let r = 0, i = 0; r < S.H; r++) for (let c = 0; c < W; c++, i++) WK[i] = world.isWalkable(c, r) ? 1 : 0;
  const [fc, fr] = worldToCell(from.x, from.z), [tc, tr] = worldToCell(to.x, to.z);
  const s = nearestWalk(fc, fr, 2), t = nearestWalk(tc, tr, 3); if (!s || !t) return [];
  const goalExact = world.isWalkable(tc, tr);
  const goal = goalExact ? new THREE.Vector3(to.x, 0, to.z) : new THREE.Vector3(t[0] * T + T / 2, 0, t[1] * T + T / 2);
  if (s[0] === t[0] && s[1] === t[1]) return [goal];
  const { g, f, par, st, heap } = PF; g.fill(Infinity); st.fill(0); par.fill(-1);
  const si = s[1] * W + s[0], ti = t[1] * W + t[0];
  const hfun = (i) => { const dc = Math.abs((i % W) - t[0]), dr = Math.abs(((i / W) | 0) - t[1]); return Math.max(dc, dr) + 0.41421 * Math.min(dc, dr); };
  let hn = 0;
  const push = (i) => { let k = hn++; heap[k] = i; while (k > 0) { const p = (k - 1) >> 1; if (f[heap[p]] <= f[heap[k]]) break; const tmp = heap[p]; heap[p] = heap[k]; heap[k] = tmp; k = p; } };
  const pop = () => { const top = heap[0]; heap[0] = heap[--hn]; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < hn && f[heap[l]] < f[heap[m]]) m = l; if (r < hn && f[heap[r]] < f[heap[m]]) m = r; if (m === k) break; const tmp = heap[m]; heap[m] = heap[k]; heap[k] = tmp; k = m; } return top; };
  g[si] = 0; f[si] = hfun(si); push(si);
  const D8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.41421], [1, -1, 1.41421], [-1, 1, 1.41421], [-1, -1, 1.41421]];
  let found = false, iters = 0;
  while (hn > 0 && iters++ < N * 4) {
    const cur = pop(); if (st[cur] === 2) continue; st[cur] = 2;
    if (cur === ti) { found = true; break; }
    const cc = cur % W, cr = (cur / W) | 0;
    for (const [dc, dr, cost] of D8) {
      const nc = cc + dc, nr = cr + dr; if (!wk(nc, nr)) continue;
      if (dc && dr && (!wk(cc + dc, cr) || !wk(cc, cr + dr))) continue; // no corner cutting
      const ni = nr * W + nc; if (st[ni] === 2) continue;
      const ng = g[cur] + cost; if (ng < g[ni]) { g[ni] = ng; f[ni] = ng + hfun(ni); par[ni] = cur; if (hn < heap.length) push(ni); st[ni] = 1; }
    }
  }
  if (!found) return [];
  const cells = []; for (let i = ti; i !== -1 && i !== si; i = par[i]) cells.push(i); cells.reverse();
  const pts = cells.map((i) => new THREE.Vector3((i % W) * T + T / 2, 0, ((i / W) | 0) * T + T / 2));
  pts[pts.length - 1] = goal;
  // string-pull smoothing (walkable corridor test + line of sight)
  const out = []; let ax = from.x, az = from.z, i = 0;
  if (!world.isWalkable(fc, fr)) { ax = s[0] * T + T / 2; az = s[1] * T + T / 2; out.push(new THREE.Vector3(ax, 0, az)); }
  const ok = (j) => clearWalk(ax, az, pts[j].x, pts[j].z) && world.lineOfSight(_v1.set(ax, 1.0, az), _v2.set(pts[j].x, 1.0, pts[j].z));
  while (i < pts.length) {
    let j = i; while (j + 1 < pts.length && ok(j + 1)) j++; // forward string-pull
    out.push(pts[j]); ax = pts[j].x; az = pts[j].z; i = j + 1;
  }
  return out;
}

// ───────────────────────────── pickups ─────────────────────────────
const PK_COL = { ammo: '#ffb020', armor: '#4aa8ff', health: '#3cff8a', weapon: '#ff7a2f', key: '#ff3b3b', grenade: '#c8ff4a', intel: '#ffd35a' };
function pickupLabel(kind, id, amt) {
  const nm = WNAMES[id] || (id ? id[0].toUpperCase() + id.slice(1) : '');
  switch (kind) {
    case 'ammo': return `+${amt} ${nm} ${id === 'mauler' ? 'shells' : id === 'pulse' ? 'charges' : 'rounds'}`.replace('  ', ' ');
    case 'armor': return `+${amt} Armor`;
    case 'health': return `+${amt} Health`;
    case 'weapon': return WFULL[id] || (G.weapons?.defs?.[id]?.name) || nm;
    case 'key': return (id === 'blue' ? 'Blue' : id === 'red' ? 'Red' : nm) + ' keycard';
    case 'grenade': return `+${amt} Frag grenade${amt === 1 ? '' : 's'}`;
    case 'intel': return 'Intel recovered';
    default: return kind;
  }
}
function pickupGeo(kind, id) {
  const key = kind + ':' + (id || ''); S.pkGeo ||= {};
  if (S.pkGeo[key]) return S.pkGeo[key];
  const body = new Batch(true), glow = new Batch(true);
  const C = (h, k = 1) => col3(h, k);
  if (kind === 'ammo') {
    body.box(0, 0, 0, 0.5, 0.28, 0.3, { col: C('#3d4a2c') }); body.box(0, 0.16, 0, 0.52, 0.04, 0.32, { col: C('#222') });
    glow.box(0, 0.02, 0.152, 0.5, 0.06, 0.005, { col: C('#ffb020', 2) }); glow.box(0, 0.02, -0.152, 0.5, 0.06, 0.005, { col: C('#ffb020', 2) });
    for (const x of [-0.12, 0, 0.12]) body.geo(prim('cyl'), M4(x, 0.26, 0, 0, 0, 0, 0.05, 0.16, 0.05), C('#c9a14a'));
  } else if (kind === 'armor') {
    body.box(0, 0, 0, 0.46, 0.56, 0.14, { col: C('#2a3644') }); body.box(0, 0.32, 0, 0.36, 0.1, 0.16, { col: C('#1c242e') });
    for (const x of [-0.15, 0.15]) body.box(x, 0.32, 0, 0.08, 0.14, 0.18, { col: C('#1c242e') });
    glow.box(0, 0.04, 0.075, 0.2, 0.2, 0.005, { col: C('#4aa8ff', 2.4) }); glow.box(0, 0.04, -0.075, 0.2, 0.2, 0.005, { col: C('#4aa8ff', 2.4) });
  } else if (kind === 'health') {
    body.box(0, 0, 0, 0.5, 0.32, 0.22, { col: C('#e8ecef') }); body.box(0, 0.19, 0, 0.18, 0.05, 0.06, { col: C('#333') });
    for (const z of [0.112, -0.112]) { glow.box(0, 0, z, 0.2, 0.06, 0.005, { col: C('#3cff8a', 2.2) }); glow.box(0, 0, z, 0.06, 0.2, 0.005, { col: C('#3cff8a', 2.2) }); }
  } else if (kind === 'weapon') {
    const L = { whisper: 0.42, vespa: 0.62, sentinel: 0.95, mauler: 0.95, kestrel: 1.15, hammer: 1.05, pulse: 0.4 }[id] || 0.7;
    body.box(0, 0, 0, L * 0.6, 0.12, 0.07, { col: C('#23262b') }); body.box(-L * 0.08, -0.12, 0, 0.08, 0.16, 0.06, { col: C('#191b1f') });
    body.geo(prim('cyl'), M4(L * 0.42, 0.02, 0, 0, 0, Math.PI / 2, 0.04, L * 0.42, 0.04), C('#111'));
    if (L > 0.5) { body.box(-L * 0.45, -0.02, 0, L * 0.3, 0.1, 0.06, { col: C('#2c3036') }); body.box(L * 0.05, -0.13, 0, 0.07, 0.16, 0.05, { col: C('#191b1f') }); }
    if (id === 'kestrel' || id === 'sentinel') body.geo(prim('cyl'), M4(0, 0.11, 0, 0, 0, Math.PI / 2, 0.06, L * 0.3, 0.06), C('#111'));
    glow.box(0, 0.065, 0, L * 0.5, 0.012, 0.075, { col: C('#ff7a2f', 2.2) });
  } else if (kind === 'key') {
    const kc = id === 'blue' ? '#3a8bff' : '#ff3b3b';
    body.box(0, 0, 0, 0.34, 0.22, 0.02, { col: C(kc, 0.8) });
    glow.box(0, 0.06, 0.011, 0.34, 0.04, 0.004, { col: C('#ffffff', 2) }); glow.box(-0.1, -0.04, 0.011, 0.08, 0.06, 0.004, { col: C(kc, 2.6) }); glow.box(-0.1, -0.04, -0.011, 0.08, 0.06, 0.004, { col: C(kc, 2.6) });
  } else if (kind === 'grenade') {
    for (const x of [-0.1, 0.1]) { body.geo(prim('sph'), M4(x, 0, 0, 0, 0, 0, 0.18, 0.22, 0.18), C('#4a5532')); body.geo(prim('cyl'), M4(x, 0.13, 0, 0, 0, 0, 0.07, 0.06, 0.07), C('#888')); glow.geo(prim('torus'), M4(x, 0.0, 0, Math.PI / 2, 0, 0, 0.19, 0.19, 0.4), C('#c8ff4a', 1.6)); }
  } else if (kind === 'intel') {
    body.box(0, 0, 0, 0.42, 0.05, 0.32, { col: C('#b48a4a') }); body.box(0.02, 0.03, 0.02, 0.4, 0.02, 0.3, { col: C('#f0e8d8') });
    glow.box(0, 0.045, -0.08, 0.42, 0.006, 0.05, { col: C('#ff3b3b', 1.8) }); glow.box(0.12, 0.09, 0.06, 0.12, 0.06, 0.05, { col: C('#38e1ff', 2.6) });
  } else body.box(0, 0, 0, 0.35, 0.35, 0.35, { col: C('#888') });
  const out = { body: trackG(body.build()), glow: glow.vc ? trackG(glow.build()) : null };
  return (S.pkGeo[key] = out);
}
function makePickup(kind, id, amount) {
  if (kind === 'weapon' && !id) id = 'vespa';
  if (kind === 'ammo' && !id) id = G.weapons?.current?.id || 'whisper';
  if (kind === 'key' && !id) id = 'red';
  const amt = amount ?? (kind === 'ammo' ? AMMO_DEF[id] || 20 : kind === 'armor' ? 50 : kind === 'health' ? 40 : kind === 'grenade' ? 2 : kind === 'weapon' ? AMMO_DEF[id] || 30 : 1);
  const geo = pickupGeo(kind, id), grp = new THREE.Group(); grp.name = 'pickup_' + kind;
  if (!S.mats.pkGlow) S.mats.pkGlow = trackM(new THREE.MeshBasicMaterial({ vertexColors: true }));
  const spin = new THREE.Group(); grp.add(spin);
  spin.add(new THREE.Mesh(geo.body, S.mats.bodyV)); if (geo.glow) spin.add(new THREE.Mesh(geo.glow, S.mats.pkGlow));
  const col = kind === 'key' && id === 'blue' ? '#3a8bff' : PK_COL[kind] || '#fff';
  S.pkHalo ||= {}; S.pkTex ||= radialTex('rgba(255,255,255,0.9)', 'rgba(255,255,255,0)', 64, 'rgba(255,255,255,0.25)');
  const hm = S.pkHalo[col] ||= trackM(new THREE.SpriteMaterial({ map: S.pkTex, color: new THREE.Color(col).multiplyScalar(0.9), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55 }));
  const halo = new THREE.Sprite(hm); halo.scale.setScalar(kind === 'weapon' ? 1.5 : 1.05); grp.add(halo);
  if (kind === 'weapon') spin.rotation.z = 0.25;
  return { kind, id, amount: amt, label: pickupLabel(kind, id, amt), group: grp, spin, halo, phase: Math.random() * TAU, vy: 0, landed: true, alive: true };
}
function updatePickups(dt, t) {
  const pp = G.player?.pos, alive = G.player?.alive !== false && G.state === 'playing';
  for (let i = S.pickups.length - 1; i >= 0; i--) {
    const p = S.pickups[i], g = p.group;
    if (!p.landed) { p.vy -= 9.8 * dt; g.position.y += p.vy * dt; if (g.position.y <= 0.55) { g.position.y = 0.55; p.landed = true; } }
    else g.position.y = 0.55 + Math.sin(t * 2.4 + p.phase) * 0.08;
    p.spin.rotation.y += dt * 1.7; p.halo.material.opacity = 0.45 + Math.sin(t * 4 + p.phase) * 0.12;
    if (!pp || !alive || !p.landed) continue;
    if (Math.hypot(pp.x - g.position.x, pp.z - g.position.z) < 1.2 && Math.abs((pp.y || 0) - 0) < 2.5) {
      if (p.kind === 'health' && (G.player.health ?? 0) >= (G.player.maxHealth || 100)) { if (!p.toastT || t - p.toastT > 4) { p.toastT = t; } continue; }
      if (p.kind === 'armor' && (G.player.armor ?? 0) >= 100) continue;
      S.pickups.splice(i, 1); S.root.remove(g);
      bus.emit('pickup', { kind: p.kind, id: p.id, amount: p.amount, label: p.label, pos: g.position.clone() });
    }
  }
}

// ───────────────────────────── objective markers ─────────────────────────────
function makeMarker(color) {
  const col = new THREE.Color(color), grp = new THREE.Group(); grp.name = 'marker';
  S.beamTex ||= beamTex(); S.ringTex ||= (() => { const c = mkCanvas(128), x = c.getContext('2d'); x.strokeStyle = '#fff'; x.lineWidth = 6; x.beginPath(); x.arc(64, 64, 56, 0, TAU); x.stroke(); x.lineWidth = 3; x.setLineDash([10, 8]); x.beginPath(); x.arc(64, 64, 44, 0, TAU); x.stroke(); return canvasTex(c, true, false); })();
  const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false };
  const bm = new THREE.MeshBasicMaterial({ map: S.beamTex, color: col.clone().multiplyScalar(1.2), side: THREE.DoubleSide, ...add });
  const rm = new THREE.MeshBasicMaterial({ map: S.ringTex, color: col.clone().multiplyScalar(1.6), side: THREE.DoubleSide, ...add });
  const im = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(2.2), fog: false });
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 26), bm); beam.position.y = 13; grp.add(beam);
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), rm); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; grp.add(ring);
  const icon = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), im); icon.scale.y = 1.5; icon.position.y = 2.7; grp.add(icon);
  return { group: grp, beam, ring, icon, mats: [bm, rm, im] };
}
function updateMarkers(dt, t) {
  if (!S.markers.size) return; const cam = G.camera;
  for (const m of S.markers.values()) {
    if (cam) { const p = m.group.position; m.beam.rotation.y = Math.atan2(cam.position.x - p.x, cam.position.z - p.z); }
    m.ring.rotation.z += dt * 0.8; const s = 1 + Math.sin(t * 3) * 0.08; m.ring.scale.set(s, s, s);
    m.icon.rotation.y += dt * 2; m.icon.position.y = 2.7 + Math.sin(t * 2.2) * 0.15;
  }
}

export default world;
