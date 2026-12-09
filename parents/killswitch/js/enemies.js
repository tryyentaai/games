// KILLSWITCH — enemies.js (ENEMY AI agent)
// VDX Security humanoids, drones, cameras, turrets, mission targets and Lucien Varga's exo-rig.
// Every rig is ONE rigid-skinned SkinnedMesh (primitives merged per bone, vertex colours + per-vertex emissive),
// so a soldier costs a single draw call while still animating 15 bones procedurally.
import { THREE, G, bus, T, EYE, CROUCH_EYE, clamp, lerp, rand, dist2D, angleDiff, yawFromDir, DIFF } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI, TAU = PI * 2, D2R = PI / 180;
const DOWN = new THREE.Vector3(0, -1, 0), XAX = new THREE.Vector3(1, 0, 0);
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _v5 = new THREE.Vector3(), _v6 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _e1 = new THREE.Euler();
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const pick = (a) => a[(Math.random() * a.length) | 0];
const randi = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const dirXZ = (yaw, out = new THREE.Vector3()) => out.set(-Math.sin(yaw), 0, -Math.cos(yaw));

// ───────────────────────────────────────────── type & weapon tables
const TYPES = {
  guard:    { kind: 'human',  hp: 100, hostile: true,  radius: 0.4,  height: 1.85 },
  heavy:    { kind: 'human',  hp: 220, hostile: true,  radius: 0.45, height: 1.9 },
  sniper:   { kind: 'human',  hp: 80,  hostile: true,  radius: 0.4,  height: 1.85 },
  civilian: { kind: 'civ',    hp: 40,  hostile: false, radius: 0.38, height: 1.8 },
  ally:     { kind: 'ally',   hp: 120, hostile: false, radius: 0.4,  height: 1.82 },
  drone:    { kind: 'drone',  hp: 40,  hostile: true,  radius: 0.5,  height: 0.4 },
  camera:   { kind: 'camera', hp: 30,  hostile: true,  radius: 0.3,  height: 0.3 },
  turret:   { kind: 'turret', hp: 120, hostile: true,  radius: 0.6,  height: 1.3 },
  boss:     { kind: 'boss',   hp: 1800, hostile: true, radius: 0.95, height: 2.6 },
  target:   { kind: 'target', hp: 60,  hostile: false, radius: 0.8,  height: 2 },
};
const DEF_WEAPON = { guard: 'vespa', heavy: 'hammer', sniper: 'kestrel', ally: 'whisper', drone: 'drone', turret: 'turret', boss: 'minigun', civilian: null, camera: null, target: null };
const EW = {
  whisper:  { dmg: 11, burst: [1, 2], iv: 0.4,   pause: [0.7, 1.3], pref: 9,  range: 28, acc: 0.55, silenced: true, drop: 12, cls: 'pistol', tracer: 0xffd29a },
  vespa:    { dmg: 6,  burst: [3, 6], iv: 0.085, pause: [0.7, 1.3], pref: 9,  range: 28, acc: 0.42, drop: 24, cls: 'smg', tracer: 0xffc070 },
  sentinel: { dmg: 9,  burst: [2, 4], iv: 0.12,  pause: [0.8, 1.4], pref: 14, range: 38, acc: 0.5,  drop: 20, cls: 'rifle', tracer: 0xffb050 },
  mauler:   { dmg: 26, burst: [1, 1], iv: 0.9,   pause: [0.8, 1.2], pref: 5,  range: 16, acc: 0.65, drop: 6,  cls: 'shotgun', close: true, tracer: 0xffd090 },
  kestrel:  { dmg: 45, burst: [1, 1], iv: 2.4,   pause: [1.8, 2.6], pref: 26, range: 80, acc: 0.85, drop: 5,  cls: 'sniper', tracer: 0xff5040 },
  hammer:   { dmg: 7,  burst: [6, 11], iv: 0.075, pause: [1.0, 1.6], pref: 13, range: 38, acc: 0.38, drop: 40, cls: 'lmg', tracer: 0xffa040 },
  drone:    { dmg: 4,  burst: [3, 5], iv: 0.11,  pause: [0.9, 1.6], pref: 10, range: 26, acc: 0.42, cls: 'none', tracer: 0xff4030 },
  turret:   { dmg: 5,  burst: [6, 10], iv: 0.085, pause: [0.6, 1.1], pref: 0, range: 26, acc: 0.45, cls: 'none', tracer: 0xffb040 },
  minigun:  { dmg: 4,  burst: [1, 1], iv: 0.065, pause: [0, 0],    pref: 14, range: 44, acc: 0.7, cls: 'none', tracer: 0xff9a30 },
};
// gun poses per class (spine space): aim pos, low-ready pos+rot, relaxed pos+rot, grips & muzzle (gun-bone space)
const GP = {
  smg:     { aim: [0.09, 0.47, -0.22], low: [0.03, 0.17, -0.22, -0.55, 0.55, 0.25], relax: [0.2, 0.08, -0.06, -1.2, 0.1, 0.1], gR: [0, -0.07, 0.05], gL: [0, -0.05, -0.2], mz: [0, 0.0, -0.42] },
  rifle:   { aim: [0.09, 0.47, -0.13], low: [0.03, 0.17, -0.2, -0.55, 0.55, 0.25], relax: [0.21, 0.06, -0.04, -1.2, 0.1, 0.1], gR: [0, -0.07, 0.06], gL: [0, -0.05, -0.28], mz: [0, 0.01, -0.64] },
  shotgun: { aim: [0.09, 0.47, -0.14], low: [0.03, 0.17, -0.2, -0.55, 0.55, 0.25], relax: [0.21, 0.06, -0.04, -1.2, 0.1, 0.1], gR: [0, -0.07, 0.07], gL: [0, -0.06, -0.28], mz: [0, 0.02, -0.6] },
  sniper:  { aim: [0.09, 0.48, -0.08], low: [0.04, 0.16, -0.2, -0.5, 0.5, 0.25], relax: [0.21, 0.06, -0.02, -1.25, 0.1, 0.1], gR: [0, -0.07, 0.08], gL: [0, -0.05, -0.32], mz: [0, 0.02, -0.86] },
  lmg:     { aim: [0.14, 0.27, -0.14], low: [0.06, 0.13, -0.2, -0.35, 0.5, 0.2], relax: [0.14, 0.12, -0.16, -0.5, 0.45, 0.2], gR: [0, -0.08, 0.07], gL: [0, -0.07, -0.3], mz: [0, 0.02, -0.74] },
  pistol:  { aim: [0.04, 0.4, -0.44], low: [0.07, 0.12, -0.28, -0.9, 0.1, 0], relax: [0.24, 0.02, -0.02, -1.45, 0, 0], gR: [0, -0.06, 0.01], gL: [-0.025, -0.075, 0.02], mz: [0, 0.03, -0.17] },
  none:    null,
};
const COVER = new Set(['c', 'C', 'P', 'k', 'T', 'r']);
const LOWCOVER = new Set(['c', 'k', 'T']);
const WALKCH = new Set(['.', ',', 'S', 'E', 'D']);
const AWARE_RATE = [1.25, 1.85, 2.6];

// ───────────────────────────────────────────── module state
const list = [];
let root = null, theme = 'neon', walkCells = [];
let alarmOn = false, lastSighting = -1e9, reinfT = 0, extraSpawned = 0, selfEmit = false;
let pathBudget = 2, coverBudget = 1, frame = 0, uid = 0, errCount = 0;
const projectiles = [];
const rigCache = new Map();
let ICON = null, projMat = null, laserGeo = null, laserMat = null, dotMat = null, sharedProjGeo = {};

// ───────────────────────────────────────────── access to other modules (stub-safe)
function W() { const w = G.world; return (w && typeof w.__ksProbe === 'undefined') ? w : null; }
function PL() { const p = G.player; return (p && typeof p.__ksProbe === 'undefined' && p.pos && p.pos.isVector3) ? p : null; }
function FX() { const f = G.fx; return f || null; }
function playerEye(P, out) {
  let e = null; try { e = P.eye; } catch (err) { e = null; }
  if (e && e.isVector3) return out.copy(e);
  return out.set(P.pos.x, P.pos.y + (P.crouching ? CROUCH_EYE : EYE), P.pos.z);
}
function playerChest(P, out) { return out.set(P.pos.x, P.pos.y + (P.crouching ? 0.72 : 1.2), P.pos.z); }
const playerAlive = (P) => P && P.alive !== false && G.state !== 'dead';

function cellChar(c, r) {
  const m = G.mission && G.mission.map; if (!m) return ' ';
  const row = m[r]; if (!row || c < 0 || c >= row.length) return ' ';
  return row[c];
}
function walkable(c, r) {
  const w = W();
  if (w && w.isWalkable) { try { const v = w.isWalkable(c, r); if (v !== undefined) return !!v; } catch (e) { /* fallthrough */ } }
  return WALKCH.has(cellChar(c, r));
}
const cellOf = (x, z) => [Math.floor(x / T), Math.floor(z / T)];
const cellCenter = (c, r, out = new THREE.Vector3()) => out.set(c * T + T / 2, 0, r * T + T / 2);
const worldFromAt = (at, y = 0) => new THREE.Vector3(at[0] * T + T / 2, y, at[1] * T + T / 2);

function solidAt(ch, y) {
  switch (ch) {
    case '#': case 'W': case ' ': case 'P': case 'R': case 'B': case 'X': return true;
    case 'C': return y < 2.6; case 'r': return y < 2.2; case 'v': return y < 2.0;
    case 'c': return y < 1.1; case 'k': case 'T': return y < 0.9;
    case undefined: return true;
    default: return false;
  }
}
// grid fallbacks (used when world is a stub / mid-edit)
function gridRay(o, d, max) {
  let c = Math.floor(o.x / T), r = Math.floor(o.z / T);
  const sc = d.x > 0 ? 1 : -1, sr = d.z > 0 ? 1 : -1;
  const adx = Math.abs(d.x), adz = Math.abs(d.z);
  const tdc = adx > 1e-9 ? T / adx : Infinity, tdr = adz > 1e-9 ? T / adz : Infinity;
  let tc = adx > 1e-9 ? (d.x > 0 ? (c + 1) * T - o.x : o.x - c * T) / adx : Infinity;
  let tr = adz > 1e-9 ? (d.z > 0 ? (r + 1) * T - o.z : o.z - r * T) / adz : Infinity;
  const tFloor = d.y < -1e-6 ? -o.y / d.y : Infinity;
  const wh = (G.mission && G.mission.wallHeight) || 4.5;
  const tCeil = (G.mission && G.mission.ceiling && d.y > 1e-6) ? (wh - o.y) / d.y : Infinity;
  let t = 0, nx = 0, nz = 0;
  for (let i = 0; i < 300 && t <= max; i++) {
    const tExit = Math.min(tc, tr);
    const ch = cellChar(c, r);
    if (i > 0 && (solidAt(ch, o.y + d.y * t) || solidAt(ch, o.y + d.y * Math.min(tExit, max)))) {
      if (t > max) return null;
      return { dist: t, point: o.clone().addScaledVector(d, t), normal: new THREE.Vector3(nx, 0, nz), surface: 'wall' };
    }
    const tp = Math.min(tFloor, tCeil);
    if (tp >= t && tp <= tExit && tp <= max) return { dist: tp, point: o.clone().addScaledVector(d, tp), normal: new THREE.Vector3(0, tp === tFloor ? 1 : -1, 0), surface: 'wall' };
    if (tc < tr) { t = tc; tc += tdc; c += sc; nx = -sc; nz = 0; } else { t = tr; tr += tdr; r += sr; nx = 0; nz = -sr; }
  }
  return null;
}
function gridMoveBlocked(x, z, rad) {
  const c0 = Math.floor((x - rad) / T), c1 = Math.floor((x + rad) / T), r0 = Math.floor((z - rad) / T), r1 = Math.floor((z + rad) / T);
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    if (WALKCH.has(cellChar(c, r))) continue;
    const nx = clamp(x, c * T, c * T + T), nz = clamp(z, r * T, r * T + T);
    if ((x - nx) ** 2 + (z - nz) ** 2 < rad * rad) return true;
  }
  return false;
}
function gridMove(pos, rad, dx, dz) {
  if (!gridMoveBlocked(pos.x + dx, pos.z, rad)) pos.x += dx;
  if (!gridMoveBlocked(pos.x, pos.z + dz, rad)) pos.z += dz;
}
function gridPath(a, b) {
  const m = G.mission && G.mission.map; if (!m) return [];
  const H = m.length, Wd = m[0].length, N = Wd * H;
  const [sc, sr] = cellOf(a.x, a.z), [ec, er] = cellOf(b.x, b.z);
  if (ec < 0 || er < 0 || ec >= Wd || er >= H || !walkable(ec, er)) return [];
  const gs = new Float32Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const heap = []; const push = (n, f) => { heap.push([f, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let s = i; if (l < heap.length && heap[l][0] < heap[s][0]) s = l; if (r < heap.length && heap[r][0] < heap[s][0]) s = r; if (s === i) break; [heap[s], heap[i]] = [heap[i], heap[s]]; i = s; } } return top; };
  const s0 = clamp(sr, 0, H - 1) * Wd + clamp(sc, 0, Wd - 1), goal = er * Wd + ec;
  gs[s0] = 0; push(s0, 0);
  let it = 0;
  while (heap.length && it++ < 6000) {
    const [, n] = pop(); if (closed[n]) continue; closed[n] = 1;
    if (n === goal) break;
    const c = n % Wd, r = (n / Wd) | 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dc && !dr) continue;
      const nc = c + dc, nr = r + dr; if (nc < 0 || nr < 0 || nc >= Wd || nr >= H) continue;
      if (!walkable(nc, nr)) continue;
      if (dc && dr && (!walkable(c + dc, r) || !walkable(c, r + dr))) continue;
      const nn = nr * Wd + nc; if (closed[nn]) continue;
      const g = gs[n] + (dc && dr ? 1.414 : 1);
      if (g < gs[nn]) { gs[nn] = g; came[nn] = n; push(nn, g + Math.hypot(ec - nc, er - nr)); }
    }
  }
  if (came[goal] === -1 && goal !== s0) return [];
  const out = []; let n = goal;
  while (n !== -1 && n !== s0) { out.push(cellCenter(n % Wd, (n / Wd) | 0)); n = came[n]; }
  out.reverse();
  if (out.length) out[out.length - 1] = b.clone().setY(0); else out.push(b.clone().setY(0));
  return out;
}
function los(a, b) {
  const w = W();
  if (w && w.lineOfSight) { try { const r = w.lineOfSight(a, b); if (r !== undefined) return !!r; } catch (e) { /* fallthrough */ } }
  const d = _v6.subVectors(b, a); const len = d.length(); if (len < 1e-4) return true;
  return !gridRay(a, d.clone().divideScalar(len), len - 0.05);
}
function wray(o, d, max) {
  const w = W();
  if (w && w.raycast) { try { const r = w.raycast(o, d, max); if (r !== undefined) return r; } catch (e) { /* fallthrough */ } }
  return gridRay(o, d, max);
}
function moveC(pos, rad, dx, dz) {
  const w = W();
  if (w && w.moveCircle) { try { w.moveCircle(pos, rad, dx, dz); return; } catch (e) { /* fallthrough */ } }
  gridMove(pos, rad, dx, dz);
}
function pathRaw(a, b) {
  const w = W(); let p;
  if (w && w.findPath) { try { p = w.findPath(a, b); } catch (e) { p = undefined; } }
  if (!Array.isArray(p)) p = gridPath(a, b);
  return p;
}

// ───────────────────────────────────────────── materials & geometry
function makeMat(opts = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: opts.rough ?? 0.6, metalness: opts.metal ?? 0.22 });
  m.userData.u = { uEmit: { value: 1 }, uFlash: { value: new THREE.Color(0, 0, 0) } };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uEmit = m.userData.u.uEmit; sh.uniforms.uFlash = m.userData.u.uFlash;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float emit;\nattribute float pat;\nvarying float vEmit;\nvarying float vPat;\nvarying vec3 vPP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmit = emit; vPat = pat; vPP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uEmit;\nuniform vec3 uFlash;\nvarying float vEmit;\nvarying float vPat;\nvarying vec3 vPP;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vPat > 0.5) {
          vec3 p = vPP * 5.0;
          float n = sin(p.x * 1.7 + sin(p.y * 2.3 + p.z * 1.1) * 1.6) * sin(p.y * 1.9 + sin(p.z * 2.1 + p.x * 0.7) * 1.5) + 0.35 * sin(p.z * 3.7 + p.x * 2.9);
          diffuseColor.rgb *= (n > 0.18 ? 0.7 : (n < -0.5 ? 0.84 : 1.0));
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor * vEmit * uEmit + uFlash;');
  };
  m.customProgramCacheKey = () => 'ks-enemy-v2';
  return m;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, s = 10, open = false, ts = 0, tl = TAU) => new THREE.CylinderGeometry(rt, rb, h, s, 1, open, ts, tl);
const sph = (r, ws = 10, hs = 8, ps = 0, pl = TAU, ts = 0, tl = PI) => new THREE.SphereGeometry(r, ws, hs, ps, pl, ts, tl);
const capg = (r, len, rs = 8) => new THREE.CapsuleGeometry(r, len, 3, rs);
const torus = (r, t, arc = TAU) => new THREE.TorusGeometry(r, t, 6, 14, arc);

// part: geometry in bone-local space + transform
function buildGeo(bones, parts) {
  const idx = {}; bones.forEach((b, i) => { idx[b[0]] = i; });
  const bw = {};
  for (const [name, parent, x, y, z] of bones) { const m = new THREE.Matrix4().makeTranslation(x, y, z); if (parent) m.premultiply(bw[parent]); bw[name] = m; }
  const geos = []; const col = new THREE.Color(), tm = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (const pt of parts) {
    let g = pt.geo; if (!g.index) { g = g.toNonIndexed(); }
    g.deleteAttribute('uv');
    p.fromArray(pt.at || [0, 0, 0]); e.set(...(pt.r || [0, 0, 0])); q.setFromEuler(e); s.fromArray(pt.s || [1, 1, 1]);
    tm.compose(p, q, s); g.applyMatrix4(tm); g.applyMatrix4(bw[pt.bone]);
    const n = g.attributes.position.count;
    col.set(pt.color);
    const ca = new Float32Array(n * 3); for (let i = 0; i < n; i++) { ca[i * 3] = col.r; ca[i * 3 + 1] = col.g; ca[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(ca, 3));
    g.setAttribute('emit', new THREE.BufferAttribute(new Float32Array(n).fill(pt.e || 0), 1));
    g.setAttribute('pat', new THREE.BufferAttribute(new Float32Array(n).fill(pt.p || 0), 1));
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), bi = idx[pt.bone] || 0;
    for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}
function makeRig(def, mat) {
  const bones = {}, arr = [];
  for (const [name, parent, x, y, z] of def.bones) {
    const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); b.userData.p0 = b.position.clone();
    bones[name] = b; arr.push(b); if (parent) bones[parent].add(b);
  }
  const mesh = new THREE.SkinnedMesh(def.geo, mat);
  mesh.add(arr[0]);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(arr));
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, def.bsY ?? 1, 0), def.bsR ?? 2.4);
  mesh.castShadow = G.settings && G.settings.quality === 'high';
  return { mesh, bones };
}

// ───────────────────────────────────────────── palettes
const SKINS = [0xd2a07e, 0x8a5a3c, 0xeac3a2, 0x5a3a28, 0xb07a56];
function palette(th, type, variant) {
  const p = {
    skin: SKINS[variant % SKINS.length], visor: 0xff6a10, pat: 0, hair: [0x1c1410, 0x3a2615, 0x0e0e0e, 0x6b4a2a][variant % 4],
    uni: 0x2c3036, uni2: 0x1e2125, vest: 0x1b1d21, gear: 0x3b4047, boot: 0x0f1012, glove: 0x16181b, helm: 0x1a1c20, mask: 0x15171a, gunc: 0x1c1d20, gun2: 0x34363b,
  };
  if (type === 'guard' || type === 'heavy' || type === 'sniper') {
    if (th === 'arctic') Object.assign(p, { uni: 0xdfe4e9, uni2: 0xb5bdc5, vest: 0xc6cdd3, gear: 0x8d969e, helm: 0xe9edf0, mask: 0xcfd5da, boot: 0x3a3f45, glove: 0x4d545b, pat: 1 });
    else if (th === 'desert') Object.assign(p, { uni: 0xbba274, uni2: 0x9c845a, vest: 0x8f7a54, gear: 0x6d5e44, helm: 0xae966a, mask: 0x7d6b4c, boot: 0x4a3c2a, glove: 0x5a4a34, pat: 1 });
    else if (th === 'prison') Object.assign(p, { uni: 0x1f2b4a, uni2: 0x18213a, vest: 0x121a2e, gear: 0x2a3658, helm: 0x141c34, glove: 0x0e1220, prison: type === 'guard' });
    else if (th === 'tower' && type === 'guard') Object.assign(p, { suit: true, uni: 0x131417, uni2: 0x0d0e10, shirt: 0xe9e9e6, tie: 0x0b0b0c, boot: 0x060607 });
    else if (th === 'rig') Object.assign(p, { uni: 0x283039, uni2: 0x1b2128, gear: 0x39424c });
    else if (th === 'andes') Object.assign(p, { uni: 0x34362f, uni2: 0x24261f, gear: 0x474a3e, vest: 0x1d1f1a });
  } else if (type === 'civilian') {
    if (variant % 2 === 0) Object.assign(p, { coat: 0xeef1f4, shirt: 0x86a9cf, pants: 0x4a4e57, boot: 0x3b2a1e, lab: true });
    else Object.assign(p, { coat: 0x3d434c, shirt: 0xf0f0ee, tie: 0x7a1f1f, pants: 0x30343b, boot: 0x16120e, lab: false });
  } else if (type === 'ally') {
    Object.assign(p, { jacket: 0x2d6be0, jacket2: 0x1f4fa8, pants: 0x272c35, boot: 0x2a2118, lantern: 0x6fb8ff });
  }
  return p;
}

// ───────────────────────────────────────────── humanoid rig
function weaponParts(add, cls, pal) {
  const gc = pal.gunc, g2 = pal.gun2, vis = pal.visor;
  const X = (a) => [PI / 2, 0, 0];
  switch (cls) {
    case 'pistol':
      add(box(0.035, 0.05, 0.19), 'gun', gc, { at: [0, 0.01, -0.07] });
      add(box(0.032, 0.11, 0.05), 'gun', g2, { at: [0, -0.05, 0.0], r: [0.25, 0, 0] });
      add(cyl(0.02, 0.02, 0.09, 8), 'gun', gc, { at: [0, 0.015, -0.2], r: X() });
      add(box(0.006, 0.01, 0.05), 'gun', vis, { at: [0.019, 0.01, -0.06], e: 2 });
      break;
    case 'sniper':
      add(box(0.06, 0.09, 0.42), 'gun', gc, { at: [0, 0, -0.1] });
      add(cyl(0.016, 0.02, 0.5, 8), 'gun', gc, { at: [0, 0.015, -0.56], r: X() });
      add(box(0.05, 0.1, 0.24), 'gun', g2, { at: [0, -0.02, 0.2] });
      add(cyl(0.032, 0.032, 0.3, 10), 'gun', 0x0b0b0c, { at: [0, 0.09, -0.08], r: X() });
      add(cyl(0.036, 0.036, 0.02, 10), 'gun', vis, { at: [0, 0.09, -0.235], r: X(), e: 1.2 });
      add(box(0.035, 0.1, 0.06), 'gun', g2, { at: [0, -0.08, -0.04] });
      break;
    case 'lmg':
      add(box(0.09, 0.13, 0.46), 'gun', gc, { at: [0, 0, -0.12] });
      add(cyl(0.022, 0.026, 0.36, 8), 'gun', gc, { at: [0, 0.02, -0.55], r: X() });
      add(box(0.13, 0.14, 0.16), 'gun', g2, { at: [0, -0.1, -0.1] });
      add(box(0.06, 0.1, 0.22), 'gun', gc, { at: [0, -0.02, 0.2] });
      add(box(0.1, 0.05, 0.2), 'gun', 0x0c0c0d, { at: [0, 0.09, -0.12] });
      add(box(0.006, 0.02, 0.18), 'gun', vis, { at: [0.047, 0.02, -0.15], e: 2 });
      break;
    case 'shotgun':
      add(box(0.06, 0.09, 0.4), 'gun', gc, { at: [0, 0, -0.1] });
      add(cyl(0.022, 0.022, 0.36, 8), 'gun', gc, { at: [0, 0.02, -0.42], r: X() });
      add(cyl(0.028, 0.028, 0.18, 8), 'gun', 0x3a2c22, { at: [0, -0.035, -0.32], r: X() });
      add(box(0.05, 0.1, 0.22), 'gun', g2, { at: [0, -0.02, 0.2] });
      break;
    default: { // smg / rifle
      const long = cls === 'rifle';
      add(box(0.06, 0.1, long ? 0.42 : 0.32), 'gun', gc, { at: [0, 0, long ? -0.12 : -0.08] });
      add(cyl(0.016, 0.018, long ? 0.26 : 0.14, 8), 'gun', gc, { at: [0, 0.01, long ? -0.5 : -0.31], r: X() });
      add(box(0.07, 0.075, 0.18), 'gun', g2, { at: [0, 0.0, long ? -0.32 : -0.2] });
      add(box(0.045, 0.085, 0.2), 'gun', g2, { at: [0, -0.02, long ? 0.18 : 0.14] });
      add(box(0.038, 0.15, 0.06), 'gun', 0x111214, { at: [0, -0.1, -0.08], r: [0.2, 0, 0] });
      add(box(0.035, 0.09, 0.045), 'gun', g2, { at: [0, -0.07, 0.04], r: [0.3, 0, 0] });
      add(box(0.04, 0.05, 0.1), 'gun', 0x0c0c0d, { at: [0, 0.075, -0.06] });
      add(box(0.006, 0.014, 0.12), 'gun', vis, { at: [0.032, 0.02, -0.12], e: 2 });
    }
  }
}
function humanDef(type, th, weapon, variant) {
  const pal = palette(th, type, variant);
  const cls = type === 'civilian' ? 'none' : ((EW[weapon] && EW[weapon].cls) || 'smg');
  const key = `h|${type}|${pal.suit ? 'suit' : pal.prison ? 'prison' : th}|${cls}|${variant}`;
  if (rigCache.has(key)) return rigCache.get(key);
  const heavy = type === 'heavy', sniper = type === 'sniper';
  const vdx = type === 'guard' || heavy || sniper;
  const sw = heavy ? 0.26 : 0.21, bulk = heavy ? 1.25 : 1;
  const bones = [
    ['root', null, 0, 0, 0], ['hips', 'root', 0, 0.95, 0], ['spine', 'hips', 0, 0.08, 0], ['head', 'spine', 0, 0.52, 0],
    ['shL', 'spine', -sw, 0.44, 0], ['elL', 'shL', 0, -0.29, 0], ['shR', 'spine', sw, 0.44, 0], ['elR', 'shR', 0, -0.29, 0],
    ['gun', 'spine', 0.14, 0.3, -0.25],
    ['thL', 'hips', -0.11, -0.04, 0], ['knL', 'thL', 0, -0.44, 0], ['anL', 'knL', 0, -0.43, 0],
    ['thR', 'hips', 0.11, -0.04, 0], ['knR', 'thR', 0, -0.44, 0], ['anR', 'knR', 0, -0.43, 0],
  ];
  const parts = [];
  const add = (geo, bone, color, o = {}) => parts.push({ geo, bone, color, ...o });
  const pt = pal.pat;
  // colours by role
  const top = pal.suit ? pal.uni : type === 'civilian' ? pal.coat : type === 'ally' ? pal.jacket : pal.uni;
  const sleeve = top, pants = type === 'civilian' ? pal.pants : type === 'ally' ? pal.pants : pal.uni2;
  const hand = (vdx && !pal.suit && !pal.prison) ? pal.glove : pal.skin;
  const boot = pal.boot;
  // legs
  for (const s of ['L', 'R']) {
    const sx = s === 'L' ? -1 : 1;
    add(capg(0.08 * bulk, 0.26), 'th' + s, pants, { at: [0, -0.21, 0], p: pt });
    add(capg(0.066 * bulk, 0.28), 'kn' + s, pants, { at: [0, -0.2, 0], p: pt });
    add(cyl(0.072 * bulk, 0.078 * bulk, 0.15, 8), 'kn' + s, boot, { at: [0, -0.36, 0] });
    add(box(0.115 * bulk, 0.1, 0.26), 'an' + s, boot, { at: [0, 0.005, -0.05] });
    if (vdx && !pal.suit && !pal.prison) add(box(0.11 * bulk, 0.11, 0.06), 'kn' + s, pal.gear, { at: [0, -0.01, -0.07] });
    if (heavy) add(box(0.16, 0.22, 0.05), 'th' + s, pal.gear, { at: [0.0, -0.18, -0.09] });
    if (type === 'ally' && s === 'L') add(box(0.12, 0.08, 0.06), 'th' + s, pal.gear, { at: [sx * 0.06, -0.2, 0.02] });
  }
  // pelvis / torso
  add(box(0.34 * bulk, 0.2, 0.22 * bulk), 'hips', pants, { at: [0, -0.02, 0], p: pt });
  add(box(0.36 * bulk, 0.06, 0.24 * bulk), 'hips', pal.suit ? 0x050506 : 0x111214, { at: [0, 0.07, 0] });
  add(box(0.32 * bulk, 0.2, 0.2 * bulk), 'spine', type === 'civilian' || pal.suit ? pal.shirt : top, { at: [0, 0.06, 0], p: pt });
  add(box(0.38 * bulk, 0.3, 0.23 * bulk), 'spine', top, { at: [0, 0.3, 0], p: pt });
  add(cyl(0.055, 0.062, 0.1, 8), 'head', vdx && !pal.suit && !pal.prison ? pal.mask : pal.skin, { at: [0, 0.04, 0] });
  // upper limbs
  for (const s of ['L', 'R']) {
    const sx = s === 'L' ? -1 : 1;
    add(capg(0.06 * bulk, 0.17), 'sh' + s, sleeve, { at: [0, -0.13, 0], p: pt });
    add(capg(0.051 * bulk, 0.16), 'el' + s, sleeve, { at: [0, -0.12, 0], p: pt });
    add(box(0.075, 0.095, 0.085), 'el' + s, hand, { at: [0, -0.27, -0.01] });
    if (vdx && !pal.suit && !pal.prison) add(box(0.1 * bulk, 0.06, 0.12 * bulk), 'sh' + s, pal.gear, { at: [sx * 0.015, 0.0, 0] });
    if (heavy) { add(box(0.2, 0.13, 0.25), 'sh' + s, pal.gear, { at: [sx * 0.04, 0.02, 0], r: [0, 0, sx * -0.25] }); add(box(0.11, 0.16, 0.11), 'el' + s, pal.gear, { at: [0, -0.12, 0] }); }
    if (type === 'ally' && s === 'L') add(cyl(0.064, 0.064, 0.035, 10), 'sh' + s, pal.lantern, { at: [0, -0.12, 0], e: 1.8 });
  }
  // type-specific torso + head
  if (vdx && !pal.suit && !pal.prison) {
    add(box(0.42 * bulk, 0.32, 0.28 * bulk), 'spine', pal.vest, { at: [0, 0.29, 0] });
    for (let i = -1; i <= 1; i++) add(box(0.09, 0.1, 0.06), 'spine', pal.gear, { at: [i * 0.11 * bulk, 0.17, -0.15 * bulk] });
    add(box(0.25 * bulk, 0.27, 0.09), 'spine', pal.gear, { at: [0, 0.3, 0.16 * bulk] });
    add(box(0.13, 0.016, 0.01), 'spine', pal.visor, { at: [0.08, 0.4, -0.141 * bulk - 0.002], e: 1.6 });
    add(cyl(0.012, 0.012, 0.16, 5), 'spine', 0x0a0a0b, { at: [-0.08, 0.5, 0.18 * bulk], r: [0.2, 0, 0] }); // antenna
    if (heavy) {
      add(box(0.5, 0.36, 0.34), 'spine', pal.gear, { at: [0, 0.3, 0] });
      add(cyl(0.15, 0.17, 0.09, 10), 'head', pal.gear, { at: [0, 0.02, 0] });
      add(sph(0.16, 12, 9), 'head', pal.helm, { at: [0, 0.17, 0], s: [1, 1.05, 1.08] });
      add(box(0.21, 0.13, 0.06), 'head', pal.mask, { at: [0, 0.13, -0.135] });
      add(box(0.17, 0.026, 0.02), 'head', pal.visor, { at: [0, 0.175, -0.168], e: 3.5 });
      add(box(0.06, 0.07, 0.03), 'head', pal.gear, { at: [0, 0.08, -0.17] });
    } else if (sniper) {
      add(sph(0.11, 10, 8), 'head', pal.mask, { at: [0, 0.16, 0], s: [1, 1.12, 1.05] });
      add(sph(0.15, 10, 8, 0, TAU, 0, PI * 0.62), 'head', pal.uni2, { at: [0, 0.16, 0.012], s: [1, 1.1, 1.1], p: pt });
      add(box(0.27, 0.24, 0.06), 'spine', pal.uni2, { at: [0, 0.46, 0.13], r: [0.35, 0, 0], p: pt });
      for (const sx of [-1, 1]) add(cyl(0.028, 0.028, 0.03, 8), 'head', pal.visor, { at: [sx * 0.045, 0.17, -0.105], r: [PI / 2, 0, 0], e: 2.6 });
      for (let i = 0; i < 7; i++) {
        const a = i / 7 * TAU;
        add(box(0.03, 0.18, 0.012), i % 2 ? 'shL' : 'shR', i % 3 ? pal.uni2 : pal.uni, { at: [Math.cos(a) * 0.06, -0.02, Math.sin(a) * 0.06], r: [0.3 * Math.sin(a * 3), a, 0.2], p: 1 });
        add(box(0.035, 0.2, 0.012), 'spine', i % 2 ? pal.uni2 : pal.gear, { at: [Math.cos(a) * 0.2, 0.36, 0.1 + Math.sin(a) * 0.04], r: [0.25, a, 0.15 * Math.cos(a)], p: 1 });
      }
    } else {
      add(sph(0.11, 10, 8), 'head', pal.mask, { at: [0, 0.16, 0], s: [1, 1.12, 1.05] });
      add(sph(0.138, 12, 8, 0, TAU, 0, PI * 0.56), 'head', pal.helm, { at: [0, 0.175, 0.005], s: [1, 0.95, 1.08], p: pt });
      add(box(0.3, 0.02, 0.32), 'head', pal.helm, { at: [0, 0.17, 0.005], s: [0.9, 1, 0.92] });
      for (const sx of [-1, 1]) add(cyl(0.045, 0.045, 0.04, 10), 'head', pal.gear, { at: [sx * 0.125, 0.14, 0.0], r: [0, 0, PI / 2] });
      add(cyl(0.119, 0.119, 0.036, 14, true, PI - 0.95, 1.9), 'head', pal.visor, { at: [0, 0.165, 0.0], e: 3.2 });
      add(box(0.06, 0.05, 0.05), 'head', pal.gear, { at: [0, 0.27, -0.12] });
    }
  } else if (pal.prison) {
    add(box(0.4, 0.12, 0.25), 'spine', pal.uni2, { at: [0, 0.38, 0] });
    add(box(0.05, 0.05, 0.01), 'spine', 0xc9a54a, { at: [-0.1, 0.36, -0.12], e: 0.3 });
    add(box(0.22, 0.012, 0.01), 'spine', pal.visor, { at: [0, 0.16, -0.12], e: 1.2 });
    add(sph(0.108, 10, 8), 'head', pal.skin, { at: [0, 0.16, 0], s: [1, 1.12, 1.05] });
    add(cyl(0.118, 0.112, 0.08, 12), 'head', pal.helm, { at: [0, 0.255, 0] });
    add(cyl(0.135, 0.128, 0.035, 12), 'head', pal.helm, { at: [0, 0.305, -0.01], s: [1, 1, 1.1] });
    add(box(0.19, 0.014, 0.1), 'head', 0x080808, { at: [0, 0.23, -0.12], r: [-0.15, 0, 0] });
    add(cyl(0.1195, 0.1195, 0.014, 14, true), 'head', pal.visor, { at: [0, 0.235, 0], e: 1.6 });
    add(box(0.17, 0.028, 0.02), 'head', 0x0a0a0a, { at: [0, 0.175, -0.103] });
    add(box(0.15, 0.008, 0.005), 'head', pal.visor, { at: [0, 0.188, -0.114], e: 2.2 });
  } else if (pal.suit) {
    add(box(0.09, 0.2, 0.01), 'spine', pal.shirt, { at: [0, 0.34, -0.118] });
    add(box(0.035, 0.18, 0.01), 'spine', pal.tie, { at: [0, 0.32, -0.124] });
    add(box(0.38, 0.17, 0.24), 'hips', pal.uni, { at: [0, -0.03, 0] });
    for (const sx of [-1, 1]) add(box(0.07, 0.22, 0.012), 'spine', pal.uni2, { at: [sx * 0.07, 0.33, -0.122], r: [0, 0, sx * 0.3] });
    add(sph(0.108, 10, 8), 'head', pal.skin, { at: [0, 0.16, 0], s: [1, 1.12, 1.05] });
    add(sph(0.115, 10, 8, 0, TAU, 0, PI * 0.5), 'head', pal.hair, { at: [0, 0.18, 0.01], s: [1, 0.9, 1.05] });
    add(box(0.17, 0.03, 0.02), 'head', 0x050505, { at: [0, 0.175, -0.103] });
    add(box(0.15, 0.006, 0.005), 'head', pal.visor, { at: [0, 0.19, -0.114], e: 2 });
    add(cyl(0.018, 0.018, 0.03, 6), 'head', 0x0b0b0b, { at: [0.11, 0.15, 0], r: [0, 0, PI / 2] });
    add(cyl(0.005, 0.005, 0.14, 4), 'head', 0xd8d8d8, { at: [0.1, 0.07, 0.02], r: [0.2, 0, 0] });
  } else if (type === 'civilian') {
    add(box(0.4, 0.46, 0.26), 'hips', pal.coat, { at: [0, -0.18, 0.005] });
    add(box(0.1, 0.18, 0.01), 'spine', pal.shirt, { at: [0, 0.36, -0.118] });
    if (pal.tie) add(box(0.035, 0.18, 0.01), 'spine', pal.tie, { at: [0, 0.32, -0.124] });
    if (pal.lab) add(box(0.05, 0.07, 0.01), 'spine', 0xdfe8f5, { at: [-0.11, 0.32, -0.12], e: 0.5 });
    add(sph(0.108, 10, 8), 'head', pal.skin, { at: [0, 0.16, 0], s: [1, 1.12, 1.05] });
    add(sph(0.116, 10, 8, 0, TAU, 0, PI * 0.55), 'head', [0x2a1a10, 0x8a8a88, 0x111111, 0x5a3a1a][variant % 4], { at: [0, 0.18, 0.012], s: [1, 0.95, 1.07] });
    if (pal.lab) add(box(0.16, 0.025, 0.012), 'head', 0x1a1a1a, { at: [0, 0.175, -0.103] });
  } else if (type === 'ally') {
    add(box(0.4, 0.12, 0.25), 'spine', pal.jacket2, { at: [0, 0.43, 0.0] });
    add(box(0.38, 0.12, 0.24), 'hips', pal.jacket, { at: [0, 0.05, 0] });
    add(box(0.012, 0.32, 0.012), 'spine', 0xc8ccd2, { at: [0, 0.22, -0.118] });
    add(sph(0.108, 10, 8), 'head', pal.skin, { at: [0, 0.16, 0], s: [1, 1.12, 1.05] });
    add(sph(0.115, 10, 8, 0, TAU, 0, PI * 0.5), 'head', pal.hair, { at: [0, 0.185, 0.01], s: [1, 0.85, 1.05] });
    add(box(0.15, 0.06, 0.05), 'head', 0x2a2018, { at: [0, 0.085, -0.075] });
  }
  if (cls !== 'none') weaponParts(add, cls, pal);
  else add(box(0.01, 0.01, 0.01), 'gun', 0x000000, {});
  const geo = buildGeo(bones, parts);
  const g = GP[cls];
  const def = {
    bones, geo, bsY: 0.9, bsR: 2.3,
    info: { cls, heavy, L1: 0.29, L2: 0.28, leg1: 0.44, leg2: 0.43, hipY: 0.95, jointY: -0.04, footY: 0.04, sw,
      gR: g ? new THREE.Vector3(...g.gR) : null, gL: g ? new THREE.Vector3(...g.gL) : null, mz: g ? new THREE.Vector3(...g.mz) : new THREE.Vector3(0, 0, -0.3), gp: g },
  };
  rigCache.set(key, def);
  return def;
}

// ───────────────────────────────────────────── drone / camera / turret / boss / target rigs
function droneDef() {
  if (rigCache.has('drone')) return rigCache.get('drone');
  const bones = [['root', null, 0, 0, 0], ['body', 'root', 0, 0, 0],
    ['r0', 'body', 0.36, 0.07, 0.36], ['r1', 'body', -0.36, 0.07, 0.36], ['r2', 'body', 0.36, 0.07, -0.36], ['r3', 'body', -0.36, 0.07, -0.36], ['gun', 'body', 0, -0.13, -0.08]];
  const parts = []; const add = (geo, bone, color, o = {}) => parts.push({ geo, bone, color, ...o });
  add(box(0.3, 0.1, 0.42), 'body', 0x1d2024);
  add(sph(0.16, 12, 6, 0, TAU, 0, PI / 2), 'body', 0x2c3036, { at: [0, 0.04, 0.02], s: [1, 0.6, 1.25] });
  add(box(0.62, 0.035, 0.05), 'body', 0x15171a, { at: [0, 0.03, 0], r: [0, PI / 4, 0] });
  add(box(0.62, 0.035, 0.05), 'body', 0x15171a, { at: [0, 0.03, 0], r: [0, -PI / 4, 0] });
  for (const [x, z] of [[0.36, 0.36], [-0.36, 0.36], [0.36, -0.36], [-0.36, -0.36]]) {
    add(cyl(0.045, 0.05, 0.07, 10), 'body', 0x2a2d31, { at: [x, 0.04, z] });
    add(torus(0.17, 0.012), 'body', 0x3a3e44, { at: [x, 0.07, z], r: [PI / 2, 0, 0] });
  }
  for (let i = 0; i < 4; i++) {
    add(box(0.3, 0.008, 0.035), 'r' + i, 0x0d0e10, {});
    add(box(0.035, 0.008, 0.3), 'r' + i, 0x0d0e10, {});
    add(cyl(0.02, 0.02, 0.02, 6), 'r' + i, 0xff6a10, { e: 1.5 });
  }
  add(sph(0.055, 10, 8), 'body', 0xff2020, { at: [0, -0.01, -0.21], e: 3.5 });
  add(cyl(0.07, 0.07, 0.03, 12), 'body', 0x0b0b0c, { at: [0, -0.01, -0.205], r: [PI / 2, 0, 0] });
  add(box(0.28, 0.014, 0.01), 'body', 0xff6a10, { at: [0, 0.035, -0.212], e: 2.2 });
  for (const sx of [-1, 1]) add(box(0.025, 0.025, 0.38), 'body', 0x15171a, { at: [sx * 0.12, -0.12, 0] });
  add(cyl(0.02, 0.02, 0.22, 8), 'gun', 0x111214, { at: [0, 0, -0.1], r: [PI / 2, 0, 0] });
  add(box(0.06, 0.06, 0.1), 'gun', 0x2a2d31, { at: [0, 0, 0.02] });
  const def = { bones, geo: buildGeo(bones, parts), bsY: 0, bsR: 1.2 };
  rigCache.set('drone', def); return def;
}
function cameraDef() {
  if (rigCache.has('camera')) return rigCache.get('camera');
  const bones = [['root', null, 0, 0, 0], ['pan', 'root', 0, -0.1, -0.24], ['tilt', 'pan', 0, -0.1, 0]];
  const parts = []; const add = (geo, bone, color, o = {}) => parts.push({ geo, bone, color, ...o });
  add(box(0.24, 0.3, 0.04), 'root', 0x1a1c20, { at: [0, 0, 0.0] });
  add(box(0.05, 0.05, 0.26), 'root', 0x2a2d31, { at: [0, -0.04, -0.13] });
  add(cyl(0.04, 0.04, 0.12, 8), 'pan', 0x2a2d31, { at: [0, -0.04, 0] });
  add(box(0.17, 0.15, 0.36), 'tilt', 0xd8dade, { at: [0, 0, -0.06] });
  add(box(0.2, 0.02, 0.4), 'tilt', 0x2a2d31, { at: [0, 0.085, -0.08] });
  add(cyl(0.055, 0.06, 0.05, 12), 'tilt', 0x0b0b0c, { at: [0, 0, -0.25], r: [PI / 2, 0, 0] });
  add(cyl(0.035, 0.035, 0.01, 12), 'tilt', 0xff3020, { at: [0, 0, -0.276], r: [PI / 2, 0, 0], e: 3 });
  add(box(0.005, 0.02, 0.2), 'tilt', 0xff6a10, { at: [0.086, -0.02, -0.06], e: 2 });
  const def = { bones, geo: buildGeo(bones, parts), bsY: 0, bsR: 1 };
  rigCache.set('camera', def); return def;
}
function turretDef(ceiling) {
  const key = ceiling ? 'turretC' : 'turret';
  if (rigCache.has(key)) return rigCache.get(key);
  const bones = [['root', null, 0, 0, 0], ['yaw', 'root', 0, ceiling ? -1.1 : 0.95, 0], ['pitch', 'yaw', 0, 0.12, 0], ['spin', 'pitch', 0, 0.0, -0.32]];
  const parts = []; const add = (geo, bone, color, o = {}) => parts.push({ geo, bone, color, ...o });
  if (ceiling) {
    add(box(0.5, 0.06, 0.5), 'root', 0x1a1c20, { at: [0, -0.03, 0] });
    add(cyl(0.06, 0.08, 1.0, 8), 'root', 0x2a2d31, { at: [0, -0.55, 0] });
  } else {
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * TAU;
      add(cyl(0.025, 0.03, 1.05, 6), 'root', 0x1a1c20, { at: [Math.sin(a) * 0.3, 0.46, Math.cos(a) * 0.3], r: [Math.cos(a) * 0.33, 0, -Math.sin(a) * 0.33] });
      add(box(0.08, 0.03, 0.12), 'root', 0x111214, { at: [Math.sin(a) * 0.58, 0.015, Math.cos(a) * 0.58], r: [0, a, 0] });
    }
    add(cyl(0.07, 0.09, 0.3, 10), 'root', 0x2a2d31, { at: [0, 0.82, 0] });
    add(box(0.22, 0.18, 0.3), 'root', 0x3b4047, { at: [0.0, 0.6, 0.12] });
  }
  add(cyl(0.12, 0.14, 0.12, 12), 'yaw', 0x23262b, { at: [0, 0.03, 0] });
  add(box(0.3, 0.24, 0.42), 'pitch', 0x2a2d31, { at: [0, 0.02, -0.02] });
  add(box(0.46, 0.34, 0.03), 'pitch', 0x1a1c20, { at: [0, 0.04, -0.26] });
  add(box(0.32, 0.03, 0.01), 'pitch', 0xff6a10, { at: [0, 0.15, -0.277], e: 2.2 });
  add(sph(0.045, 8, 6), 'pitch', 0xff2020, { at: [0.12, 0.1, -0.29], e: 3.5 });
  add(box(0.16, 0.2, 0.2), 'pitch', 0x3b4047, { at: [0.2, -0.04, 0.05] });
  for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; add(cyl(0.022, 0.022, 0.55, 8), 'spin', 0x111214, { at: [Math.cos(a) * 0.04, Math.sin(a) * 0.04, -0.2], r: [PI / 2, 0, 0] }); }
  add(cyl(0.07, 0.07, 0.05, 10), 'spin', 0x23262b, { at: [0, 0, -0.42], r: [PI / 2, 0, 0] });
  const def = { bones, geo: buildGeo(bones, parts), bsY: ceiling ? -1 : 0.8, bsR: 1.5 };
  rigCache.set(key, def); return def;
}
function bossDef() {
  if (rigCache.has('boss')) return rigCache.get('boss');
  const bones = [
    ['root', null, 0, 0, 0], ['hips', 'root', 0, 1.35, 0], ['spine', 'hips', 0, 0.12, 0], ['head', 'spine', 0, 0.92, -0.08],
    ['shL', 'spine', -0.66, 0.74, 0], ['elL', 'shL', 0, -0.5, 0], ['pod', 'elL', 0, -0.46, 0],
    ['shR', 'spine', 0.66, 0.74, 0], ['elR', 'shR', 0, -0.5, 0], ['gun', 'elR', 0, -0.42, 0], ['spin', 'gun', 0, -0.3, 0],
    ['thL', 'hips', -0.32, -0.06, 0], ['knL', 'thL', 0, -0.62, 0], ['anL', 'knL', 0, -0.61, 0],
    ['thR', 'hips', 0.32, -0.06, 0], ['knR', 'thR', 0, -0.62, 0], ['anR', 'knR', 0, -0.61, 0],
  ];
  const parts = []; const add = (geo, bone, color, o = {}) => parts.push({ geo, bone, color, ...o });
  const g1 = 0x24272c, g2 = 0x34383f, blk = 0x111214, org = 0xff6a10;
  add(box(0.78, 0.36, 0.58), 'hips', g1, { at: [0, 0, 0] });
  for (const sx of [-1, 1]) add(box(0.32, 0.4, 0.06), 'hips', g2, { at: [sx * 0.3, -0.15, -0.3], r: [0.15, 0, sx * 0.1] });
  add(box(1.15, 0.82, 0.8), 'spine', g1, { at: [0, 0.45, 0] });
  add(box(1.0, 0.56, 0.1), 'spine', g2, { at: [0, 0.48, -0.43] });
  for (const sx of [-1, 1]) add(box(0.04, 0.42, 0.012), 'spine', org, { at: [sx * 0.42, 0.48, -0.485], e: 2.4 });
  add(box(0.5, 0.03, 0.012), 'spine', org, { at: [0, 0.26, -0.485], e: 2.4 });
  add(box(0.9, 0.12, 0.7), 'spine', g2, { at: [0, 0.88, 0.02] });
  // cockpit roll-cage + Varga
  for (const sx of [-1, 1]) add(box(0.06, 0.62, 0.06), 'spine', blk, { at: [sx * 0.34, 1.18, -0.1], r: [0, 0, sx * -0.12] });
  add(torus(0.34, 0.03, PI), 'spine', blk, { at: [0, 1.42, -0.1] });
  add(box(0.5, 0.18, 0.02), 'spine', 0xffa040, { at: [0, 1.05, -0.4], r: [-0.4, 0, 0], e: 0.7 });
  add(box(0.44, 0.2, 0.28), 'head', 0x0d0d10, { at: [0, -0.0, 0.02] });
  add(box(0.1, 0.12, 0.01), 'head', 0xeeeeee, { at: [0, 0.03, -0.125] });
  add(cyl(0.05, 0.055, 0.08, 8), 'head', 0xd9b096, { at: [0, 0.12, 0] });
  add(sph(0.115, 12, 10), 'head', 0xd9b096, { at: [0, 0.23, 0], s: [1, 1.12, 1.05] });
  add(sph(0.122, 12, 8, 0, TAU, 0, PI * 0.5), 'head', 0xbfc3c8, { at: [0, 0.255, 0.02], s: [1, 0.8, 1.12] });
  add(box(0.06, 0.06, 0.03), 'head', 0x8a8a8e, { at: [0, 0.14, -0.1] });
  add(box(0.16, 0.022, 0.01), 'head', org, { at: [0, 0.245, -0.112], e: 1.4 });
  // power core (weak point) on the back
  add(cyl(0.25, 0.25, 0.46, 16), 'spine', 0xff7a1a, { at: [0, 0.45, 0.46], e: 3.6 });
  add(torus(0.27, 0.035), 'spine', blk, { at: [0, 0.62, 0.46], r: [PI / 2, 0, 0] });
  add(torus(0.27, 0.035), 'spine', blk, { at: [0, 0.28, 0.46], r: [PI / 2, 0, 0] });
  for (let i = 0; i < 4; i++) add(box(0.04, 0.5, 0.04), 'spine', blk, { at: [Math.cos(i * PI / 2) * 0.27, 0.45, 0.46 + Math.sin(i * PI / 2) * 0.27] });
  for (const sx of [-1, 1]) add(cyl(0.07, 0.09, 0.4, 8), 'spine', g2, { at: [sx * 0.42, 0.8, 0.38] });
  // arms
  for (const s of ['L', 'R']) {
    const sx = s === 'L' ? -1 : 1;
    add(box(0.5, 0.3, 0.62), 'sh' + s, g2, { at: [sx * 0.05, 0.08, 0], r: [0, 0, sx * -0.15] });
    add(box(0.5, 0.02, 0.02), 'sh' + s, org, { at: [sx * 0.05, -0.07, -0.31], e: 2 });
    add(capg(0.15, 0.3), 'sh' + s, g1, { at: [0, -0.25, 0] });
    add(cyl(0.035, 0.035, 0.42, 6), 'sh' + s, 0x8a9099, { at: [sx * 0.14, -0.25, 0.08], r: [0.15, 0, 0] });
    add(sph(0.16, 10, 8), 'el' + s, blk, {});
    add(box(0.32, 0.45, 0.34), 'el' + s, g2, { at: [0, -0.22, 0] });
  }
  add(cyl(0.15, 0.15, 0.3, 12), 'gun', blk, { at: [0, -0.06, 0] });
  add(box(0.22, 0.2, 0.2), 'gun', g1, { at: [0.12, 0.02, 0.06] });
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; add(cyl(0.028, 0.028, 0.62, 6), 'spin', 0x1a1b1d, { at: [Math.cos(a) * 0.085, -0.1, Math.sin(a) * 0.085] }); }
  add(cyl(0.13, 0.13, 0.05, 12), 'spin', blk, { at: [0, -0.38, 0] });
  add(cyl(0.12, 0.12, 0.04, 12), 'spin', blk, { at: [0, 0.12, 0] });
  add(box(0.4, 0.5, 0.4), 'pod', g1, { at: [0, -0.12, 0] });
  for (let i = 0; i < 6; i++) add(cyl(0.05, 0.05, 0.03, 8), 'pod', 0xff8030, { at: [(i % 3 - 1) * 0.12, -0.38, (i < 3 ? -1 : 1) * 0.08], e: 1.2 });
  add(box(0.42, 0.03, 0.02), 'pod', org, { at: [0, 0.05, -0.205], e: 2 });
  // legs
  for (const s of ['L', 'R']) {
    add(sph(0.2, 10, 8), 'th' + s, blk, {});
    add(capg(0.18, 0.36), 'th' + s, g1, { at: [0, -0.31, 0] });
    add(box(0.3, 0.4, 0.08), 'th' + s, g2, { at: [0, -0.3, -0.18] });
    add(sph(0.19, 10, 8), 'kn' + s, g2, { at: [0, 0, -0.04] });
    add(box(0.3, 0.56, 0.32), 'kn' + s, g1, { at: [0, -0.3, 0] });
    add(box(0.2, 0.02, 0.02), 'kn' + s, org, { at: [0, -0.12, -0.17], e: 2 });
    add(box(0.44, 0.15, 0.66), 'an' + s, g2, { at: [0, 0.01, -0.1] });
    add(box(0.46, 0.1, 0.16), 'an' + s, blk, { at: [0, -0.02, -0.42] });
  }
  const def = { bones, geo: buildGeo(bones, parts), bsY: 1.4, bsR: 3.2,
    info: { boss: true, L1: 0.5, L2: 0.5, leg1: 0.62, leg2: 0.61, hipY: 1.35, jointY: -0.06, footY: 0.06, mz: new THREE.Vector3(0, -0.42, 0) } };
  rigCache.set('boss', def); return def;
}
const TARGET_HP = { server: 80, antenna: 120, drone_rack: 100, fuel: 50, uplink: 250, generic: 60 };
function targetDef(model) {
  const key = 't|' + model; if (rigCache.has(key)) return rigCache.get(key);
  const bones = [['root', null, 0, 0, 0]];
  const parts = []; const add = (geo, color, o = {}) => parts.push({ geo, bone: 'root', color, ...o });
  let half = [0.6, 1, 0.6], cy = 1, vols = null;
  switch (model) {
    case 'server':
      add(box(0.8, 2.1, 0.9), 0x15171b, { at: [0, 1.05, 0] });
      add(box(0.7, 1.9, 0.02), 0x0a0b0d, { at: [0, 1.05, -0.455] });
      for (let i = 0; i < 12; i++) {
        add(box(0.62, 0.012, 0.01), 0x2a2e34, { at: [0, 0.22 + i * 0.15, -0.468] });
        add(box(0.03, 0.02, 0.01), i % 3 === 0 ? 0xff6a10 : (i % 2 ? 0x30ff90 : 0x40a0ff), { at: [-0.25 + (i % 4) * 0.06, 0.27 + i * 0.15, -0.468], e: 3 });
      }
      half = [0.42, 1.06, 0.47]; cy = 1.05; break;
    case 'antenna':
      add(box(1.1, 0.4, 1.1), 0x23262b, { at: [0, 0.2, 0] });
      add(cyl(0.07, 0.11, 4, 8), 0x8a9099, { at: [0, 2.4, 0] });
      for (let i = 0; i < 4; i++) add(box(0.5 - i * 0.1, 0.03, 0.03), 0x8a9099, { at: [0, 1.4 + i * 0.8, 0] });
      add(sph(0.75, 14, 8, 0, TAU, 0, PI * 0.3), 0xd8dade, { at: [0, 3.0, -0.2], r: [-1.2, 0, 0] });
      add(sph(0.08, 8, 6), 0xff2020, { at: [0, 4.45, 0], e: 4 });
      add(box(0.3, 0.02, 0.01), 0xff6a10, { at: [0, 0.32, -0.556], e: 2 });
      vols = [{ c: [0, 0.2, 0], h: [0.56, 0.21, 0.56] }, { c: [0, 2.6, 0], h: [0.35, 2.0, 0.35] }];
      half = [0.56, 2.25, 0.56]; cy = 2.25; break;
    case 'drone_rack':
      add(box(1.6, 0.06, 0.8), 0x2a2d31, { at: [0, 0.03, 0] });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(box(0.06, 1.9, 0.06), 0x1a1c20, { at: [sx * 0.77, 0.95, sz * 0.37] });
      for (let i = 0; i < 3; i++) {
        add(box(1.6, 0.04, 0.8), 0x2a2d31, { at: [0, 0.45 + i * 0.6, 0] });
        for (const sx of [-0.45, 0.45]) {
          add(box(0.42, 0.1, 0.42), 0x1d2024, { at: [sx, 0.53 + i * 0.6, 0] });
          add(sph(0.04, 6, 4), 0xff2020, { at: [sx, 0.53 + i * 0.6, -0.22], e: 2.5 });
          add(box(0.05, 0.02, 0.01), 0x40ff90, { at: [sx + 0.15, 0.47 + i * 0.6, -0.41], e: 3 });
        }
      }
      add(box(1.5, 0.02, 0.01), 0xff6a10, { at: [0, 1.92, -0.41], e: 2 });
      half = [0.82, 0.98, 0.42]; cy = 0.98; break;
    case 'fuel':
      add(cyl(0.8, 0.8, 2.2, 18), 0xb8341e, { at: [0, 1.2, 0] });
      add(sph(0.8, 18, 6, 0, TAU, 0, PI / 2), 0xb8341e, { at: [0, 2.3, 0], s: [1, 0.35, 1] });
      for (let i = 0; i < 2; i++) add(cyl(0.81, 0.81, 0.14, 18), i ? 0x111111 : 0xf2c21a, { at: [0, 0.55 + i * 0.14, 0] });
      for (let i = 0; i < 4; i++) add(box(0.08, 0.1, 0.08), 0x2a2d31, { at: [Math.cos(i * 1.57) * 0.62, 0.05, Math.sin(i * 1.57) * 0.62] });
      add(cyl(0.06, 0.06, 0.4, 8), 0x8a9099, { at: [0.5, 2.4, 0] });
      add(box(0.4, 0.3, 0.01), 0xf2c21a, { at: [0, 1.5, -0.805], e: 0.4 });
      half = [0.8, 1.25, 0.8]; cy = 1.25; break;
    case 'uplink':
      add(cyl(0.9, 1.1, 0.6, 16), 0x23262b, { at: [0, 0.3, 0] });
      add(cyl(0.25, 0.35, 1.4, 10), 0x34383f, { at: [0, 1.3, 0] });
      add(cyl(0.3, 0.3, 0.6, 14), 0xff7a1a, { at: [0, 0.95, 0], e: 3.2 });
      add(sph(1.5, 20, 8, 0, TAU, 0, PI * 0.28), 0xdfe2e6, { at: [0, 2.1, 0], r: [-0.7, 0, 0] });
      add(cyl(0.04, 0.04, 1.3, 6), 0x8a9099, { at: [0, 2.7, -0.3], r: [-0.7, 0, 0] });
      add(sph(0.1, 8, 6), 0x40c0ff, { at: [0, 3.2, -0.75], e: 4 });
      for (let i = 0; i < 6; i++) add(box(0.25, 0.04, 0.02), 0xff6a10, { at: [Math.sin(i) * 0.98, 0.45, Math.cos(i) * 0.98], r: [0, i, 0], e: 2 });
      vols = [{ c: [0, 0.6, 0], h: [1.0, 0.6, 1.0] }, { c: [0, 2.2, 0], h: [1.2, 0.9, 1.0] }];
      half = [1.2, 1.7, 1.2]; cy = 1.6; break;
    default:
      add(box(1.2, 1.1, 0.8), 0x2a2d31, { at: [0, 0.55, 0] });
      add(box(0.9, 0.5, 0.02), 0x0a0b0d, { at: [0, 0.75, -0.41] });
      add(box(0.8, 0.4, 0.01), 0xff7a1a, { at: [0, 0.75, -0.425], e: 1.6 });
      for (let i = 0; i < 3; i++) add(box(0.08, 0.04, 0.01), 0x40ff90, { at: [-0.3 + i * 0.12, 0.28, -0.41], e: 3 });
      half = [0.62, 0.57, 0.42]; cy = 0.55;
  }
  const def = { bones, geo: buildGeo(bones, parts), half, cy, vols, bsR: Math.hypot(...half) + 0.2 };
  rigCache.set(key, def); return def;
}

// ───────────────────────────────────────────── icons & misc visuals
function initVisualShared() {
  if (ICON || typeof document === 'undefined') return;
  const mk = (ch, col) => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.fillStyle = 'rgba(8,9,11,0.6)'; g.beginPath(); g.arc(32, 32, 27, 0, TAU); g.fill();
    g.strokeStyle = col; g.lineWidth = 4; g.stroke();
    g.fillStyle = col; g.font = 'bold 40px system-ui, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, 32, 34);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false });
  };
  ICON = { '?': mk('?', '#ffb020'), '!': mk('!', '#ff3a2a'), 'z': mk('z', '#9cc8ff') };
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,60,40,0.9)'); gr.addColorStop(1, 'rgba(255,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  const dt = new THREE.CanvasTexture(c); dt.colorSpace = THREE.SRGBColorSpace;
  dotMat = new THREE.SpriteMaterial({ map: dt, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  laserGeo = new THREE.BoxGeometry(1, 1, 1); laserGeo.translate(0, 0, -0.5);
  laserMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  projMat = makeMat({ rough: 0.5, metal: 0.4 });
  const one = [['root', null, 0, 0, 0]];
  sharedProjGeo.grenade = buildGeo(one, [
    { geo: sph(0.07, 10, 8), bone: 'root', color: 0x2a2d22 }, { geo: cyl(0.025, 0.025, 0.05, 6), bone: 'root', color: 0x8a9099, at: [0, 0.07, 0] },
    { geo: sph(0.022, 6, 4), bone: 'root', color: 0xff2010, at: [0, 0.04, -0.06], e: 4 }]);
  sharedProjGeo.rocket = buildGeo(one, [
    { geo: cyl(0.06, 0.06, 0.5, 8), bone: 'root', color: 0x34383f, r: [PI / 2, 0, 0] }, { geo: new THREE.ConeGeometry(0.06, 0.16, 8), bone: 'root', color: 0xff6a10, at: [0, 0, -0.33], r: [-PI / 2, 0, 0], e: 1 },
    { geo: cyl(0.05, 0.08, 0.14, 8), bone: 'root', color: 0xffc070, at: [0, 0, 0.3], r: [PI / 2, 0, 0], e: 5 }]);
}
function makeIcon(e, y) {
  if (!ICON) return;
  const s = new THREE.Sprite(ICON['?']); s.scale.setScalar(0.34); s.position.set(0, y, 0); s.visible = false; s.renderOrder = 5;
  e.obj.add(s); e.icon = s; e.iconT = 0; e.iconCh = '';
}
function showIcon(e, ch, dur = 1.5) {
  if (!e.icon || !ICON) return;
  e.icon.material = ICON[ch]; e.iconCh = ch; e.icon.visible = true; e.iconT = dur;
}

// ───────────────────────────────────────────── spawning
function ensureRoot() {
  if (root) return;
  initVisualShared();
  root = new THREE.Group(); root.name = 'enemies';
  if (G.scene) G.scene.add(root);
}
function makeEnemy(type, def) {
  const TD = TYPES[type];
  const e = {
    uid: ++uid, id: def.id ?? `${type}_${uid}`, type, def, kind: TD.kind, hostile: TD.hostile,
    alive: true, hp: 0, maxHp: 0, state: 'idle', yaw: (def.facing ?? 0) * D2R, weapon: def.weapon || DEF_WEAPON[type],
    radius: TD.radius, height: TD.height, obj: new THREE.Group(), pos: null,
    aware: 0, lastKnown: new THREE.Vector3(), lastSeen: -1e9, canSee: false, wary: false,
    stationary: !!def.stationary, asleep: !!def.asleep, following: !!def.following,
    chest: new THREE.Vector3(), head: new THREE.Vector3(), vol: [], bsC: new THREE.Vector3(), bsR: 1.4,
    path: null, pathI: 0, pathTarget: new THREE.Vector3(), needPath: false, stuckT: 0,
    speedNow: 0, moveYaw: 0, mvAcc: 0, tick: Math.random() * 0.1, tickAcc: 0,
    tactic: null, tacticT: 0, fireCd: 0, burstLeft: 0, reactT: 0, radioT: 0, recoil: 0,
    suspPos: new THREE.Vector3(), suspT: 0, stunT: 0, flash: 0,
  };
  e.pos = e.obj.position;
  if (def.pos && def.pos.isVector3) e.pos.copy(def.pos); else if (Array.isArray(def.at)) e.pos.copy(worldFromAt(def.at)); else e.pos.set(T / 2, 0, T / 2);
  e.home = e.pos.clone(); e.homeYaw = e.yaw;
  e.wstat = EW[e.weapon] || { ...EW.vespa };
  let hp = def.hp ?? TD.hp;
  if (type === 'boss' && def.hp == null) hp = Math.round(1800 * [0.75, 1, 1.3][G.difficulty ?? 1]);
  if (type === 'target' && def.hp == null) hp = TARGET_HP[def.model] ?? 60;
  e.hp = e.maxHp = hp;
  root.add(e.obj);
  const quality = G.settings && G.settings.quality;
  switch (TD.kind) {
    case 'human': case 'civ': case 'ally': {
      const variant = def.variant ?? randi(0, 7);
      const hd = humanDef(type, theme, e.weapon, variant);
      e.mat = makeMat(); const rig = makeRig(hd, e.mat);
      e.mesh = rig.mesh; e.bones = rig.bones; e.ri = hd.info; e.obj.add(e.mesh);
      for (const b of Object.values(e.bones)) b.rotation.order = b.name === 'gun' ? 'YXZ' : 'XYZ';
      e.an = { ph: Math.random() * TAU, t: Math.random() * 10, crouch: 0, aim: 0, relax: 0, hands: 0, radio: 0, doze: 0, kneel: 0, type: 0,
        wCrouch: 0, wAim: 0, wRelax: 0, wHands: 0, wRadio: 0, wDoze: 0, wKneel: 0, wType: 0, handsMode: 'up',
        headYaw: 0, headPitch: 0, wHeadYaw: 0, wHeadPitch: 0, aimPitch: 0, wAimPitch: 0, aimYaw: 0, wAimYaw: 0, recoil: 0, flinch: 0, flX: 0, flZ: 0, lookT: 0 };
      makeIcon(e, type === 'heavy' ? 2.3 : 2.2);
      if (type === 'sniper' && laserGeo) {
        e.laser = new THREE.Mesh(laserGeo, laserMat); e.laser.frustumCulled = false; e.laser.renderOrder = 4;
        e.dot = new THREE.Sprite(dotMat); e.dot.scale.setScalar(0.22);
        root.add(e.laser, e.dot); e.laserAim = new THREE.Vector3(); e.laserLock = 0; e.laserInit = false;
      }
      if (TD.kind === 'human') {
        if (e.asleep) e.state = 'asleep';
        else if (Array.isArray(def.patrol) && def.patrol.length && !e.stationary) {
          e.route = [e.pos.clone(), ...def.patrol.map((p) => worldFromAt(p))]; e.routeI = 1; e.state = 'patrol'; e.waitT = 0;
        }
      } else if (TD.kind === 'civ') { e.state = 'idle'; e.work = def.work ?? nearCell(e.pos, 'T'); }
      else if (TD.kind === 'ally') { e.state = e.following ? 'follow' : 'captive'; e.captive = def.captive !== false; }
      break;
    }
    case 'drone': {
      const d = droneDef(); e.mat = makeMat({ metal: 0.5, rough: 0.4 }); const rig = makeRig(d, e.mat);
      e.mesh = rig.mesh; e.bones = rig.bones; e.obj.add(e.mesh);
      e.hoverY = def.hover ?? rand(2.5, 4); if (e.pos.y < 0.5) e.pos.y = e.hoverY; e.vel = new THREE.Vector3(); e.strafeSign = 1;
      if (Array.isArray(def.patrol) && def.patrol.length) { e.route = [e.pos.clone(), ...def.patrol.map((p) => worldFromAt(p, e.hoverY))]; e.routeI = 1; e.state = 'patrol'; }
      break;
    }
    case 'camera': {
      const d = cameraDef(); e.mat = makeMat({ metal: 0.3, rough: 0.5 }); const rig = makeRig(d, e.mat);
      e.mesh = rig.mesh; e.bones = rig.bones; e.obj.add(e.mesh);
      mountCamera(e, def);
      const len = 12, rad = Math.tan(22 * D2R) * len;
      const cg = new THREE.ConeGeometry(rad, len, 22, 1, true); cg.translate(0, -len / 2, 0); cg.rotateX(PI / 2);
      e.coneMat = new THREE.MeshBasicMaterial({ color: 0xffa630, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      e.cone = new THREE.Mesh(cg, e.coneMat); e.cone.position.set(0, 0, -0.28); e.cone.renderOrder = 3;
      e.bones.tilt.add(e.cone);
      e.spot = 0; e.sweepPh = Math.random() * TAU; e.state = 'sweep';
      break;
    }
    case 'turret': {
      const d = turretDef(!!def.ceiling); e.mat = makeMat({ metal: 0.45, rough: 0.45 }); const rig = makeRig(d, e.mat);
      e.mesh = rig.mesh; e.bones = rig.bones; e.obj.add(e.mesh);
      if (def.ceiling) e.pos.y = (G.mission && G.mission.wallHeight) || 4.5;
      e.aimYaw = 0; e.aimPitch = 0; e.spinV = 0; e.spinUp = 0; e.sweepPh = Math.random() * TAU; e.state = 'sweep';
      break;
    }
    case 'boss': {
      const d = bossDef(); e.mat = makeMat({ metal: 0.45, rough: 0.45 }); const rig = makeRig(d, e.mat);
      e.mesh = rig.mesh; e.bones = rig.bones; e.ri = d.info; e.obj.add(e.mesh);
      e.an = { ph: 0, t: 0, flinch: 0, aimPitch: 0, gunAim: 0, podAim: 0, spin: 0, stagger: 0, recoil: 0 };
      e.boss = { phase: 1, atk: 'walk', atkT: 2.5, sub: 0, shots: 0, sweep: 0, sweepDir: 1, baseYaw: 0, engaged: false };
      e.state = 'idle'; e.radius = 0.95;
      break;
    }
    case 'target': {
      const model = TARGET_HP[def.model] != null ? def.model : 'generic';
      e.model = model; const d = targetDef(model);
      e.mat = makeMat({ metal: 0.35, rough: 0.5 });
      e.mesh = new THREE.Mesh(d.geo, e.mat); e.mesh.castShadow = quality === 'high'; e.obj.add(e.mesh);
      e.tdef = d; e.state = 'idle';
      break;
    }
  }
  e.obj.rotation.y = e.yaw;
  if (e.kind !== 'camera' && e.kind !== 'target' && e.kind !== 'turret') e.obj.rotation.order = 'YXZ';
  try { animate(e, 0.016); } catch (err) { /* first pose best effort */ }
  if (def.alert) { const P = PL(); becomeAlert(e, P ? P.pos : e.pos, { seen: false }); }
  return e;
}
function nearCell(pos, ch) {
  const [c, r] = cellOf(pos.x, pos.z);
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (cellChar(c + dc, r + dr) === ch) return yawFromDir(dc, dr);
  return null;
}
function mountCamera(e, def) {
  const [c, r] = cellOf(e.pos.x, e.pos.z);
  const wh = (G.mission && G.mission.wallHeight) || 4.5;
  const h = def.mountY ?? Math.min(wh - 0.5, 3.1);
  const facing = (def.facing ?? 0) * D2R;
  const dirs = [[0, -1], [-1, 0], [0, 1], [1, 0]];
  const solid = (ch) => !WALKCH.has(ch) && ch !== '~' && ch !== 'c' && ch !== 'k' && ch !== 'T';
  if (solid(cellChar(c, r))) {
    // camera placed on a wall cell: mount on the face toward `facing`
    const d = dirXZ(facing, _v1);
    e.pos.set(c * T + T / 2 + d.x * (T / 2 + 0.02), h, r * T + T / 2 + d.z * (T / 2 + 0.02));
    e.yaw = facing;
  } else {
    let best = null, bestScore = -9;
    const fd = dirXZ(facing, _v1);
    for (const [dc, dr] of dirs) {
      if (!solid(cellChar(c + dc, r + dr))) continue;
      const score = -(dc * fd.x + dr * fd.z); // wall opposite facing preferred
      if (score > bestScore) { bestScore = score; best = [dc, dr]; }
    }
    if (best) {
      const fx = Array.isArray(def.at) ? (def.at[0] % 1 !== 0) : false;
      const px = best[0] ? c * T + T / 2 + best[0] * (T / 2 - 0.03) : (fx ? e.pos.x : c * T + T / 2);
      const pz = best[1] ? r * T + T / 2 + best[1] * (T / 2 - 0.03) : (Array.isArray(def.at) && def.at[1] % 1 !== 0 ? e.pos.z : r * T + T / 2);
      e.pos.set(px, h, pz);
      if (def.facing == null) e.yaw = yawFromDir(-best[0], -best[1]);
      else e.yaw = facing;
      e.wallYaw = yawFromDir(-best[0], -best[1]);
    } else { e.pos.y = h; e.yaw = facing; }
  }
  e.baseYaw = e.yaw;
  // the rig's root faces away from the wall; pan handles the sweep relative to that
  e.obj.rotation.y = e.wallYaw ?? e.yaw;
  e.mountYaw = e.wallYaw ?? e.yaw;
}

// ───────────────────────────────────────────── perception helpers
function eyePos(e, out) {
  if (e.kind === 'drone') return out.copy(e.pos);
  if (e.kind === 'camera') return e.bones.tilt.localToWorld(out.set(0, 0, -0.3));
  if (e.kind === 'turret') return e.bones.pitch.localToWorld(out.set(0, 0.1, -0.3));
  if (e.kind === 'boss') return out.set(e.pos.x, e.pos.y + 2.35, e.pos.z);
  const cr = e.an ? e.an.crouch : 0;
  return out.set(e.pos.x, e.pos.y + lerp(1.65, 1.15, cr), e.pos.z);
}
const isNight = () => { const s = G.mission && G.mission.sky; return s === 'night' || s === 'storm'; };
// returns 0 when unseen, >0 visibility strength, 2 = point blank
function visibility(e, P, opts = {}) {
  const eye = eyePos(e, _v1), pe = playerEye(P, _v2), pc = playerChest(P, _v3);
  const d = eye.distanceTo(pe);
  let range = (isNight() ? 20 : 28) * (opts.rangeMul || 1);
  if (e.state === 'alert') range *= 1.25;
  if (e.wary) range *= 1.1;
  if (P.crouching) range *= 0.7;
  if (d > range) return 0;
  const yawTo = yawFromDir(pe.x - eye.x, pe.z - eye.z);
  const look = e.yaw + (e.an ? e.an.headYaw : 0);
  const ad = Math.abs(angleDiff(look, yawTo));
  const half = (opts.half || (e.state === 'alert' ? 70 : 50)) * D2R;
  const periph = d < (P.crouching ? 3.5 : 6) && ad < 80 * D2R;
  if (ad > half && !periph) return 0;
  if (!los(eye, pe) && !los(eye, pc)) return 0;
  if (d < 3.2 && ad < half) return 2;
  let s = 0.25 + 0.75 * (1 - d / range);
  s *= ad > half ? 0.45 : (1 - 0.4 * ad / half);
  if (P.moving) s *= 1.35;
  if (P.crouching) s *= 0.55;
  return s;
}

// ───────────────────────────────────────────── state transitions
function becomeAlert(e, pos, opts = {}) {
  if (!e.alive || e.kind === 'civ' || e.kind === 'ally' || e.kind === 'target') return;
  const was = e.state;
  if (pos) e.lastKnown.copy(pos);
  if (opts.seen !== false) { e.lastSeen = G.time; lastSighting = G.time; }
  else if (e.lastSeen < G.time - 3) e.lastSeen = G.time - 3;
  if (e.kind === 'camera') return;
  e.aware = 1.5;
  if (was === 'alert') return;
  e.state = 'alert'; e.tacticT = 0; e.tactic = null; e.path = null; e.needPath = false; e.radioT = 0;
  e.reactT = rand(0.4, 0.9) * (DIFF.reaction[G.difficulty ?? 1] / 0.7);
  e.firstBurst = true; e.burstLeft = 0; e.fireCd = 0;
  showIcon(e, '!', 1.6);
  if (!e.barked) { e.barked = true; bus.emit('enemy:alert', { enemy: e }); }
  e.propT = 0.35;
  if (e.kind === 'boss') engageBoss(e);
}
function becomeSuspicious(e, pos, why = 'noise') {
  if (!e.alive || e.state === 'alert' || e.kind !== 'human' && e.kind !== 'drone') return;
  if (e.state === 'asleep') e.state = 'idle';
  if (e.state !== 'suspicious') { showIcon(e, '?', 99); e.suspT = 0; e.suspPhase = 'turn'; e.path = null; e.needPath = false; bus.emit('enemy:suspicious', { enemy: e, why }); }
  e.suspPos.copy(pos); e.suspPos.y = 0; e.why = why; e.aware = Math.max(e.aware, 0.35);
  e.state = 'suspicious';
  if (e.suspPhase === 'look') { e.suspPhase = 'turn'; e.suspT = 0; }
}
function enterSearch(e, pos) {
  if (!e.alive) return;
  if (pos) e.lastKnown.copy(pos);
  e.state = 'search'; e.searchT = 0; e.searchI = 0; e.lookT = 0; e.path = null; e.needPath = false;
  const pts = [e.lastKnown.clone().setY(0)];
  const [c, r] = cellOf(e.lastKnown.x, e.lastKnown.z);
  for (let i = 0; i < 12 && pts.length < 4; i++) {
    const nc = c + randi(-2, 2), nr = r + randi(-2, 2);
    if (walkable(nc, nr)) pts.push(cellCenter(nc, nr).add(new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1))));
  }
  e.searchPts = pts;
  showIcon(e, '?', 99);
}
function enterReturn(e) {
  e.state = 'return'; e.path = null; e.needPath = false; e.aware = Math.min(e.aware, 0.2); e.wary = true;
  if (e.icon) e.icon.visible = false;
  goTo(e, e.home);
}
function alertNearby(src) {
  const eyeA = eyePos(src, new THREE.Vector3());
  for (const o of list) {
    if (o === src || !o.alive || !o.hostile || o.state === 'alert' || o.kind === 'camera' || o.kind === 'turret' || o.pendingAlert) continue;
    const d = o.pos.distanceTo(src.pos);
    if (d > 18) continue;
    if (d < 10 || los(eyeA, eyePos(o, _v4))) o.pendingAlert = { t: rand(0.2, 0.7), pos: src.lastKnown.clone() };
  }
}
function raiseAlarm(src) {
  lastSighting = Math.max(lastSighting, G.time);
  if (alarmOn) return;
  alarmOn = true; reinfT = 12;
  if (G.stats) G.stats.alarms = (G.stats.alarms || 0) + 1;
  selfEmit = true; try { bus.emit('alarm', { on: true, by: src || null }); } finally { selfEmit = false; }
  const P = PL();
  const at = src && src.lastKnown ? src.lastKnown : P ? P.pos : null;
  if (!at) return;
  for (const e of list) {
    if (!e.alive || e.kind !== 'human' || e.state === 'alert' || e.state === 'search') continue;
    if (e.pos.distanceTo(at) > 45) continue;
    if (e.state === 'asleep') e.state = 'idle';
    if (e.stationary) { e.state = 'suspicious'; e.suspPos.copy(at); e.suspPhase = 'turn'; e.suspT = 0; showIcon(e, '?', 99); continue; }
    enterSearch(e, at.clone().add(new THREE.Vector3(rand(-4, 4), 0, rand(-4, 4))));
  }
}
function endAlarm() {
  if (!alarmOn) return;
  alarmOn = false;
  selfEmit = true; try { bus.emit('alarm', { on: false }); } finally { selfEmit = false; }
}

// ───────────────────────────────────────────── movement
function turnTo(e, yaw, rate, dt) { const d = angleDiff(e.yaw, yaw); e.yaw += clamp(d, -rate * dt, rate * dt); }
function stepMove(e, dx, dz, dist) {
  const ox = e.pos.x, oz = e.pos.z;
  moveC(e.pos, e.radius, dx * dist, dz * dist);
  const mx = e.pos.x - ox, mz = e.pos.z - oz, m = Math.hypot(mx, mz);
  e.mvAcc += m;
  if (m > 1e-4) e.moveYaw = yawFromDir(mx, mz);
  return m;
}
function goTo(e, target) {
  if (e.path && e.pathTarget.distanceTo(target) < 0.8 && e.pathI < e.path.length) return;
  e.pathTarget.copy(target); e.pathTarget.y = 0; e.needPath = true; e.path = null; e.pathFail = false;
}
function computePath(e) {
  pathBudget--;
  const [sc, sr] = cellOf(e.pos.x, e.pos.z), [tc, tr] = cellOf(e.pathTarget.x, e.pathTarget.z);
  let p;
  if (sc === tc && sr === tr) p = [e.pathTarget.clone()];
  else p = pathRaw(new THREE.Vector3(e.pos.x, 0, e.pos.z), e.pathTarget.clone());
  e.needPath = false;
  if (!p || !p.length) { e.path = null; e.pathFail = true; return; }
  let i = 0; while (i < p.length - 1 && Math.hypot(p[i].x - e.pos.x, p[i].z - e.pos.z) < 0.7) i++;
  e.path = p; e.pathI = i; e.stuckT = 0;
}
// returns true when arrived (or no path)
function followPath(e, speed, dt, faceMove = true) {
  if (e.needPath) { if (pathBudget > 0) computePath(e); else return false; }
  const p = e.path; if (!p || e.pathI >= p.length) return true;
  const wp = p[e.pathI]; const dx = wp.x - e.pos.x, dz = wp.z - e.pos.z, d = Math.hypot(dx, dz);
  const last = e.pathI === p.length - 1;
  if (d < (last ? 0.3 : 0.6)) { e.pathI++; return e.pathI >= p.length; }
  const want = Math.min(speed * dt, d);
  const m = stepMove(e, dx / d, dz / d, want);
  if (faceMove) turnTo(e, yawFromDir(dx, dz), 7, dt);
  if (m < want * 0.25) { e.stuckT += dt; if (e.stuckT > 0.9) { e.stuckT = 0; e.pathI++; if (e.pathI >= p.length) return true; } } else e.stuckT = Math.max(0, e.stuckT - dt);
  return false;
}

// ───────────────────────────────────────────── cover
function findCover(e, threat) {
  const [ec, er] = cellOf(e.pos.x, e.pos.z);
  const pref = e.wstat.pref || 10;
  const cands = [];
  for (let dr = -3; dr <= 3; dr++) for (let dc = -3; dc <= 3; dc++) {
    const c = ec + dc, r = er + dr;
    if (!walkable(c, r)) continue;
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ch = cellChar(c + nx, r + nz);
      if (!COVER.has(ch)) continue;
      const p = cellCenter(c, r); p.x += nx * (T / 2 - 0.65); p.z += nz * (T / 2 - 0.65);
      const tx = threat.x - p.x, tz = threat.z - p.z, td = Math.hypot(tx, tz);
      if (td < 4.5) continue;
      if ((tx * nx + tz * nz) / td < 0.35) continue; // cover must face the threat
      const key = `${c},${r},${nx},${nz}`;
      if (list.some((o) => o !== e && o.alive && o.coverKey === key)) continue;
      const score = Math.hypot(p.x - e.pos.x, p.z - e.pos.z) + Math.abs(td - pref) * 0.5;
      cands.push({ p, score, low: LOWCOVER.has(ch), key, nx, nz });
    }
  }
  cands.sort((a, b) => a.score - b.score);
  const P = PL(); const te = P ? playerEye(P, new THREE.Vector3()) : threat.clone().setY(1.6);
  for (const c of cands.slice(0, 4)) {
    const hideY = c.low ? 0.95 : 1.5;
    if (los(te, _v4.set(c.p.x, hideY, c.p.z))) continue;
    // peek position: low cover = stand up; tall cover = step out sideways
    let peek = null;
    if (c.low) peek = c.p.clone();
    else {
      for (const side of [1, -1]) {
        const q = c.p.clone(); q.x += -c.nz * side * 1.3; q.z += c.nx * side * 1.3;
        const [qc, qr] = cellOf(q.x, q.z); if (!walkable(qc, qr)) continue;
        if (los(te, _v4.set(q.x, 1.4, q.z))) { peek = q; break; }
      }
      if (!peek) continue;
    }
    return { pos: c.p, peek, low: c.low, key: c.key };
  }
  return null;
}

// ───────────────────────────────────────────── shooting
function muzzleWorld(e, out) {
  if (e.kind === 'human' || e.kind === 'ally') return e.bones.gun.localToWorld(out.copy(e.ri.mz));
  if (e.kind === 'drone') return e.bones.gun.localToWorld(out.set(0, 0, -0.22));
  if (e.kind === 'turret') return e.bones.spin.localToWorld(out.set(0, 0, -0.48));
  if (e.kind === 'boss') return e.bones.spin.localToWorld(out.set(0, -0.42, 0));
  return out.copy(e.pos);
}
function tgtInfo(e) {
  const t = e.tgtEnt;
  if (t && t.alive && t.kind === 'ally') return { pos: t.pos, eye: _v5.set(t.pos.x, 1.6, t.pos.z), chest: new THREE.Vector3(t.pos.x, 1.15, t.pos.z), moving: t.speedNow > 0.6, crouch: false, ent: t };
  const P = PL(); if (!playerAlive(P)) return null;
  return { pos: P.pos, eye: playerEye(P, _v5), chest: playerChest(P, new THREE.Vector3()), moving: !!P.moving, crouch: !!P.crouching, ent: null };
}
function shootAt(e, tg, opts = {}) {
  const Wd = e.wstat;
  const mz = muzzleWorld(e, new THREE.Vector3());
  const aim = tg.chest.clone();
  const d = mz.distanceTo(aim);
  let acc = (opts.acc ?? Wd.acc) * DIFF.enemyAcc[G.difficulty ?? 1] * clamp(1.15 - d / Wd.range, 0.12, 1);
  if (tg.moving) acc *= 0.65;
  if (tg.crouch) acc *= 0.85;
  if (e.speedNow > 0.8) acc *= 0.75;
  if (e.firstBurst) acc *= 0.2;
  if (opts.accMul) acc *= opts.accMul;
  const hit = Math.random() < acc;
  if (!hit) {
    const side = new THREE.Vector3().subVectors(aim, mz).cross(new THREE.Vector3(0, 1, 0)).normalize();
    aim.addScaledVector(side, rand(0.5, 1.4) * (Math.random() < 0.5 ? -1 : 1)).add(new THREE.Vector3(0, rand(-0.6, 0.8), 0));
  } else aim.add(new THREE.Vector3(rand(-0.15, 0.15), rand(-0.2, 0.25), rand(-0.15, 0.15)));
  const dir = aim.clone().sub(mz); const len = dir.length(); dir.divideScalar(len || 1);
  const wh = wray(mz, dir, hit ? len : 60);
  let end;
  if (wh && (!hit || wh.dist < len - 0.3)) {
    end = wh.point.clone ? wh.point.clone() : new THREE.Vector3().copy(wh.point);
    bus.emit('hit', { point: end, normal: wh.normal || new THREE.Vector3(0, 1, 0), surface: wh.surface || 'wall', by: 'enemy' });
  } else if (hit) {
    end = aim;
    let dmg = Wd.dmg * (opts.dmgMul || 1);
    if (Wd.close) dmg *= clamp(1.4 - d / 10, 0.25, 1.2);
    if (tg.ent) damage(tg.ent, dmg, 'body', dir, { by: 'enemy', src: e });
    else { const P = PL(); try { P && P.damage && P.damage(dmg, e.pos.clone()); } catch (err) { console.error('[enemies] player.damage', err); } }
  } else end = mz.clone().addScaledVector(dir, 60);
  if (!opts.noTracer) { try { G.fx && G.fx.tracer && G.fx.tracer(mz, end, Wd.tracer || 0xffb050); } catch (err) { /* fx optional */ } }
  try { G.fx && G.fx.muzzle && G.fx.muzzle(mz, dir); } catch (err) { /* optional */ }
  if (!opts.quiet) bus.emit('shot', { pos: mz, weapon: e.weapon, silenced: !!Wd.silenced, by: e.kind === 'ally' ? 'ally' : 'enemy', enemy: e });
  e.recoil = 1; if (e.an) e.an.recoil = 1;
  return hit;
}
function tryFire(e, dt, tg) {
  e.fireCd -= dt;
  if (e.fireCd > 0) return;
  const Wd = e.wstat;
  if (e.burstLeft <= 0) e.burstLeft = randi(Wd.burst[0], Wd.burst[1]);
  shootAt(e, tg);
  e.burstLeft--;
  if (e.burstLeft > 0) e.fireCd = Wd.iv;
  else { e.fireCd = rand(Wd.pause[0], Wd.pause[1]) * (G.difficulty === 0 ? 1.3 : G.difficulty === 2 ? 0.8 : 1); e.firstBurst = false; }
}

// ───────────────────────────────────────────── projectiles (grenades, rockets)
function throwGrenade(e, target) {
  if (!sharedProjGeo.grenade) return;
  const from = e.bones ? e.bones.shL.localToWorld(new THREE.Vector3(0, -0.3, 0)) : e.pos.clone().setY(1.6);
  from.y = Math.max(from.y, 1.4);
  const err = [2.2, 1.4, 0.8][G.difficulty ?? 1];
  const to = target.clone().add(new THREE.Vector3(rand(-err, err), 0, rand(-err, err))); to.y = 0.1;
  const d = Math.hypot(to.x - from.x, to.z - from.z);
  const tt = clamp(d / 11, 0.7, 1.6);
  const vel = new THREE.Vector3((to.x - from.x) / tt, (to.y - from.y + 0.5 * 9.8 * tt * tt) / tt, (to.z - from.z) / tt);
  const mesh = new THREE.Mesh(sharedProjGeo.grenade, projMat); mesh.position.copy(from); root.add(mesh);
  projectiles.push({ kind: 'grenade', mesh, pos: mesh.position, vel, fuse: tt + rand(0.6, 0.9), src: e });
  if (e.an) { e.an.throwT = 0.5; }
  bus.emit('enemy:grenade', { enemy: e, pos: from.clone() });
}
function fireRocket(e, target) {
  if (!sharedProjGeo.rocket) return;
  const from = e.bones.pod.localToWorld(new THREE.Vector3(rand(-0.12, 0.12), -0.45, rand(-0.08, 0.08)));
  const aimAt = target.clone().add(new THREE.Vector3(rand(-2.2, 2.2), rand(0.2, 1.0), rand(-2.2, 2.2)));
  const dir = aimAt.clone().sub(from).normalize();
  dir.y += 0.35; dir.normalize();
  const mesh = new THREE.Mesh(sharedProjGeo.rocket, projMat); mesh.position.copy(from); root.add(mesh);
  projectiles.push({ kind: 'rocket', mesh, pos: mesh.position, vel: dir.multiplyScalar(13), target: aimAt, life: 0, src: e });
  bus.emit('shot', { pos: from.clone(), weapon: 'rocket', silenced: false, by: 'enemy', enemy: e });
}
function explodeProj(p, pos, radius, dmg) {
  bus.emit('explosion', { pos: pos.clone(), radius, damage: dmg, by: 'enemy', source: p.src || null });
  bus.emit('noise', { pos: pos.clone(), radius: 30, by: 'enemy' });
}
function updateProjectiles(dt) {
  const P = PL();
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    let dead = false;
    try {
      if (p.kind === 'grenade') {
        p.vel.y -= 9.8 * dt;
        const step = p.vel.clone().multiplyScalar(dt); const sl = step.length();
        if (sl > 1e-5) {
          const h = wray(p.pos, step.clone().divideScalar(sl), sl + 0.07);
          if (h && h.normal) {
            p.pos.copy(h.point).addScaledVector(h.normal, 0.08);
            const n = _v1.copy(h.normal); p.vel.addScaledVector(n, -2 * p.vel.dot(n)).multiplyScalar(0.4);
          } else p.pos.add(step);
        }
        if (p.pos.y < 0.07) { p.pos.y = 0.07; if (p.vel.y < 0) p.vel.y = -p.vel.y * 0.35; p.vel.x *= 0.6; p.vel.z *= 0.6; }
        p.mesh.rotation.x += dt * 9; p.mesh.rotation.z += dt * 5;
        p.fuse -= dt;
        if (p.fuse <= 0) { explodeProj(p, p.pos, 5, 85); dead = true; }
      } else if (p.kind === 'rocket') {
        p.life += dt;
        // gentle homing toward its aim point
        const want = _v1.subVectors(p.target, p.pos).normalize().multiplyScalar(13);
        p.vel.lerp(want, clamp(dt * 1.4, 0, 1)).normalize().multiplyScalar(13 + p.life * 3);
        const step = p.vel.clone().multiplyScalar(dt); const sl = step.length();
        const h = wray(p.pos, step.clone().divideScalar(sl), sl);
        const nearP = P && playerAlive(P) && playerChest(P, _v2).distanceTo(p.pos) < 1.1;
        if (h || nearP || p.pos.y < 0.05 || p.life > 6) { explodeProj(p, h ? h.point : p.pos, 4.5, 60); dead = true; }
        else { p.pos.add(step); p.mesh.lookAt(_v3.copy(p.pos).add(p.vel)); p.mesh.rotateY(PI); }
        if (!dead && Math.random() < 0.5) { try { G.fx && G.fx.smoke && G.fx.smoke(p.pos.clone()); } catch (err) { /* optional */ } }
      }
    } catch (err) { dead = true; }
    if (dead) { root && root.remove(p.mesh); projectiles.splice(i, 1); }
  }
}

// ───────────────────────────────────────────── AI: hostile humanoids
function perceiveHuman(e, tdt) {
  if (e.state === 'asleep') return;
  const P = PL();
  let vis = 0;
  if (playerAlive(P)) vis = visibility(e, P, { rangeMul: e.type === 'sniper' ? 1.6 : 1 });
  e.canSee = vis > 0;
  if (vis > 0) {
    e.seenAt = G.time;
    if (e.state === 'alert') { e.lastKnown.copy(P.pos); e.lastSeen = G.time; lastSighting = G.time; if (e.tgtEnt && e.tgtEnt.kind === 'ally' && Math.random() < 0.3) e.tgtEnt = null; }
    else {
      const rate = vis * AWARE_RATE[G.difficulty ?? 1] * ((e.state === 'suspicious' || e.state === 'search') ? 1.8 : 1) * (e.wary ? 1.3 : 1) * (alarmOn ? 1.5 : 1);
      e.aware = vis >= 2 ? 1.5 : Math.min(1.5, e.aware + rate * tdt);
      if (e.aware >= 1) becomeAlert(e, P.pos);
      else if (e.aware >= 0.3) becomeSuspicious(e, P.pos, 'glimpse');
    }
  } else {
    if (e.state !== 'alert') e.aware = Math.max(0, e.aware - tdt * 0.12);
    // allies as combat targets
    if (e.state === 'alert' && G.time - e.lastSeen > 0.6) {
      const eye = eyePos(e, _v1);
      for (const a of list) {
        if (a.kind !== 'ally' || !a.alive || !a.following) continue;
        if (a.pos.distanceTo(e.pos) > 26) continue;
        if (los(eye, _v2.set(a.pos.x, 1.4, a.pos.z))) { e.tgtEnt = a; e.canSee = true; e.lastKnown.copy(a.pos); e.lastSeen = G.time; break; }
      }
    } else if (e.tgtEnt && !e.canSee) e.tgtEnt = null;
  }
  // corpse discovery
  if (e.state !== 'alert' && e.state !== 'search' && !(e.state === 'suspicious' && e.why === 'body')) {
    const eye = eyePos(e, _v1);
    for (const c of list) {
      if (c.alive || c.discovered || (c.kind !== 'human' && c.kind !== 'civ')) continue;
      const d = c.pos.distanceTo(e.pos); if (d > 15) continue;
      const ad = Math.abs(angleDiff(e.yaw + e.an.headYaw, yawFromDir(c.pos.x - e.pos.x, c.pos.z - e.pos.z)));
      if (ad > 55 * D2R && d > 4) continue;
      if (!los(eye, _v2.set(c.pos.x, 0.4, c.pos.z))) continue;
      c.discovered = true; e.bodyFound = c;
      becomeSuspicious(e, c.pos, 'body');
      break;
    }
  }
}
function brainHuman(e, dt) {
  const A = e.an;
  A.wAim = 0; A.wCrouch = 0; A.wRelax = 0; A.wRadio = 0; A.wDoze = 0; A.wHands = 0; A.wKneel = 0; A.wType = 0;
  if (e.pendingAlert && (e.pendingAlert.t -= dt) <= 0) {
    const pa = e.pendingAlert; e.pendingAlert = null;
    if (e.state === 'asleep') e.state = 'idle';
    becomeAlert(e, pa.pos, { seen: false });
  }
  if (e.propT > 0 && (e.propT -= dt) <= 0) alertNearby(e);
  switch (e.state) {
    case 'asleep': A.wDoze = 1; A.wRelax = 1; A.wHeadYaw = 0; A.wHeadPitch = 0; break;
    case 'idle': idleLogic(e, dt); break;
    case 'patrol': patrolLogic(e, dt); break;
    case 'suspicious': suspLogic(e, dt); break;
    case 'alert': combatLogic(e, dt); break;
    case 'search': searchLogic(e, dt); break;
    case 'return': returnLogic(e, dt); break;
    default: e.state = 'idle';
  }
  // body found → radio it in unless killed first
  if (e.bodyRadio != null && e.state !== 'alert') {
    e.bodyRadio -= dt; A.wRadio = e.bodyRadio < 2.5 ? 1 : 0;
    if (e.bodyRadio <= 0) { e.bodyRadio = null; raiseAlarm(e); }
  }
}
function idleLogic(e, dt) {
  const A = e.an; A.wRelax = 1;
  if (!e.stationary && Math.hypot(e.pos.x - e.home.x, e.pos.z - e.home.z) > 1.2) { goTo(e, e.home); followPath(e, 1.4, dt); return; }
  turnTo(e, e.homeYaw, 2, dt);
  lookAround(e, dt, 0.9);
}
function lookAround(e, dt, amp) {
  const A = e.an; A.lookT -= dt;
  if (A.lookT <= 0) { A.lookT = rand(2.5, 5.5); A.wHeadYaw = Math.random() < 0.35 ? 0 : rand(-amp, amp); A.wHeadPitch = rand(-0.15, 0.1); }
}
function patrolLogic(e, dt) {
  const A = e.an; A.wRelax = 1;
  if (e.waitT > 0) { e.waitT -= dt; lookAround(e, dt, 1.0); return; }
  A.wHeadYaw = 0; A.wHeadPitch = -0.05;
  const tgt = e.route[e.routeI];
  goTo(e, tgt);
  if (followPath(e, 1.45, dt) || e.pathFail) {
    e.routeI = (e.routeI + 1) % e.route.length; e.waitT = rand(1.2, 3.2); e.path = null;
  }
}
function suspLogic(e, dt) {
  const A = e.an; e.suspT += dt; A.wAim = 0.35;
  const fy = yawFromDir(e.suspPos.x - e.pos.x, e.suspPos.z - e.pos.z);
  if (e.suspPhase === 'turn') {
    turnTo(e, fy, 3, dt); A.wHeadYaw = clamp(angleDiff(e.yaw, fy), -1, 1); A.wHeadPitch = 0;
    if (e.suspT > 1.3) {
      if (e.stationary || e.type === 'sniper') { e.suspPhase = 'look'; e.lookUntil = e.suspT + 4; }
      else { e.suspPhase = 'go'; goTo(e, e.suspPos); }
    }
  } else if (e.suspPhase === 'go') {
    A.wHeadYaw = 0;
    const arrived = followPath(e, e.why === 'body' ? 2.6 : 1.7, dt);
    if (arrived || e.pathFail || e.suspPos.distanceTo(_v1.set(e.pos.x, 0, e.pos.z)) < 1.6) {
      e.suspPhase = 'look'; e.lookUntil = e.suspT + 3.5;
      if (e.why === 'body' && e.bodyRadio == null) {
        bus.emit('enemy:bark', { enemy: e, kind: 'body' });
        const ch = [0.35, 0.6, 1][G.difficulty ?? 1];
        if (Math.random() < ch) e.bodyRadio = 4;
        for (const o of list) if (o !== e && o.alive && o.kind === 'human' && o.state !== 'alert' && o.pos.distanceTo(e.pos) < 18) becomeSuspicious(o, e.suspPos, 'callout');
      }
    }
  } else {
    lookAround(e, dt, 1.2); A.lookT = Math.min(A.lookT, 1.2);
    if (e.suspT > e.lookUntil) { if (e.why === 'body') enterSearch(e, e.suspPos); else enterReturn(e); }
  }
  if (e.suspT > 25) enterReturn(e);
}
function searchLogic(e, dt) {
  const A = e.an; e.searchT += dt; A.wAim = 0.6;
  if (e.stationary) { lookAround(e, dt, 1.3); if (e.searchT > 15) enterReturn(e); return; }
  if (e.lookT > 0) { e.lookT -= dt; lookAround(e, dt, 1.3); A.lookT = Math.min(A.lookT, 0.8); }
  else {
    A.wHeadYaw = 0;
    const pt = e.searchPts[e.searchI];
    if (!pt) { enterReturn(e); return; }
    goTo(e, pt);
    if (followPath(e, 2.6, dt) || e.pathFail) { e.searchI++; e.lookT = rand(1.4, 2.6); e.path = null; }
  }
  if (e.searchT > 24) enterReturn(e);
}
function returnLogic(e, dt) {
  const A = e.an; A.wRelax = 0.7; A.wHeadYaw = 0;
  goTo(e, e.home);
  if (followPath(e, 1.6, dt) || e.pathFail) {
    e.path = null;
    if (e.route) { e.state = 'patrol'; e.waitT = 1; } else e.state = 'idle';
    if (e.icon) e.icon.visible = false;
  }
}
function chooseTactic(e, seeing, dist) {
  const pref = e.wstat.pref || 10;
  e.coverKey = null; e.cover = null; e.atCover = false;
  if (e.stationary || e.type === 'sniper') {
    e.tactic = 'hold'; e.holdCrouch = e.type === 'sniper' ? !!nearLowCover(e) || Math.random() < 0.4 : Math.random() < 0.45; e.tacticT = rand(2, 4); return;
  }
  if (e.type === 'heavy' && G.time > (e.nadeCd || 0) && dist > 6 && dist < 24 && G.time - e.lastSeen < 3 && Math.random() < 0.5 && !e.tgtEnt) {
    throwGrenade(e, e.lastKnown); e.nadeCd = G.time + rand(9, 15);
  }
  const r = Math.random();
  if (!seeing && G.time - e.lastSeen > 2) {
    if (r < 0.3 && setFlank(e)) { e.tactic = 'flank'; e.tacticT = rand(4, 6); return; }
    e.tactic = 'advance'; goTo(e, e.lastKnown); e.tacticT = rand(3, 5); return;
  }
  if (dist < pref * 0.45) { e.tactic = r < 0.6 ? 'retreat' : 'strafe'; e.strafeSign = Math.random() < 0.5 ? -1 : 1; e.tacticT = rand(1.2, 2.2); return; }
  if (r < 0.55 && coverBudget > 0) {
    coverBudget--;
    const c = findCover(e, e.lastKnown);
    if (c) { e.tactic = 'cover'; e.cover = c; e.coverKey = c.key; goTo(e, c.pos); e.tacticT = rand(6, 10); return; }
  }
  if (dist > pref * 1.5) { e.tactic = 'advance'; goTo(e, e.lastKnown); e.tacticT = rand(2, 3.5); return; }
  e.tactic = r < 0.75 ? 'strafe' : 'hold'; e.strafeSign = Math.random() < 0.5 ? -1 : 1; e.tacticT = rand(1.5, 3); e.holdCrouch = Math.random() < 0.5;
}
function nearLowCover(e) {
  const [c, r] = cellOf(e.pos.x, e.pos.z);
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (LOWCOVER.has(cellChar(c + dc, r + dr))) return true;
  return false;
}
function setFlank(e) {
  const t = e.lastKnown; const dx = t.x - e.pos.x, dz = t.z - e.pos.z, d = Math.hypot(dx, dz) || 1;
  const side = Math.random() < 0.5 ? -1 : 1;
  for (const off of [8, 6, 10]) {
    const p = new THREE.Vector3(t.x - dz / d * off * side - dx / d * 3, 0, t.z + dx / d * off * side - dz / d * 3);
    const [c, r] = cellOf(p.x, p.z);
    if (walkable(c, r)) { e.flankPt = cellCenter(c, r); goTo(e, e.flankPt); return true; }
  }
  return false;
}
function combatLogic(e, dt) {
  const A = e.an;
  const tg = tgtInfo(e);
  if (!tg) { if (G.time - e.lastSeen > 2) enterSearch(e); return; }
  const seeing = e.canSee && (G.time - e.lastSeen < 0.35);
  const lk = e.lastKnown;
  const dist = Math.hypot(lk.x - e.pos.x, lk.z - e.pos.z);
  const faceYaw = yawFromDir(lk.x - e.pos.x, lk.z - e.pos.z);
  A.wAim = (seeing || G.time - e.lastSeen < 2.5) ? 1 : 0.55;
  const eyeY = e.pos.y + lerp(1.55, 1.05, A.crouch);
  A.wAimPitch = clamp(Math.atan2((seeing ? tg.chest.y : lk.y + 1.1) - eyeY, Math.max(dist, 0.5)), -0.9, 0.9);
  A.wHeadYaw = 0; A.wHeadPitch = A.wAimPitch * 0.6;
  e.reactT -= dt;
  e.tacticT -= dt;
  if (e.tacticT <= 0) chooseTactic(e, seeing, dist);
  let firing = seeing && e.reactT <= 0;
  const runSpeed = e.type === 'heavy' ? 3.0 : 3.9;
  switch (e.tactic) {
    case 'cover': {
      const c = e.cover;
      if (!c) { e.tacticT = 0; break; }
      if (!e.atCover) {
        const arrived = followPath(e, runSpeed, dt, !seeing);
        if (seeing) turnTo(e, faceYaw, 6, dt);
        if (arrived || e.pathFail) { if (e.pathFail) { e.tacticT = 0; break; } e.atCover = true; e.coverPhase = 'hide'; e.coverT = rand(0.7, 1.5); }
      } else {
        e.coverT -= dt; turnTo(e, faceYaw, 6, dt);
        if (e.coverPhase === 'hide') {
          firing = false;
          if (c.low) A.wCrouch = 1;
          else { const dx = c.pos.x - e.pos.x, dz = c.pos.z - e.pos.z, d = Math.hypot(dx, dz); if (d > 0.15) stepMove(e, dx / d, dz / d, Math.min(d, 2.4 * dt)); }
          if (e.coverT <= 0) { e.coverPhase = 'peek'; e.coverT = rand(1.4, 2.6); }
        } else {
          if (!c.low) { const dx = c.peek.x - e.pos.x, dz = c.peek.z - e.pos.z, d = Math.hypot(dx, dz); if (d > 0.15) stepMove(e, dx / d, dz / d, Math.min(d, 2.4 * dt)); }
          if (e.coverT <= 0) { e.coverPhase = 'hide'; e.coverT = rand(1.0, 2.2); }
        }
      }
      break;
    }
    case 'strafe': {
      turnTo(e, faceYaw, 6, dt);
      const fx = -Math.sin(faceYaw), fz = -Math.cos(faceYaw);
      const want = 2.0 * dt;
      const m = stepMove(e, -fz * e.strafeSign, fx * e.strafeSign, want);
      if (m < want * 0.3) e.strafeSign *= -1;
      break;
    }
    case 'retreat': {
      turnTo(e, faceYaw, 6, dt);
      const fx = -Math.sin(faceYaw), fz = -Math.cos(faceYaw);
      const want = 2.1 * dt;
      if (stepMove(e, -fx, -fz, want) < want * 0.3) { e.tactic = 'strafe'; e.strafeSign = 1; }
      break;
    }
    case 'advance': {
      if (seeing && dist < (e.wstat.pref || 10) * 1.1) { e.tacticT = Math.min(e.tacticT, 0.2); turnTo(e, faceYaw, 6, dt); break; }
      if (!e.path && !e.needPath) goTo(e, lk);
      const arrived = followPath(e, seeing ? 2.4 : runSpeed, dt, !seeing);
      if (seeing) turnTo(e, faceYaw, 6, dt);
      if ((arrived || e.pathFail) && !seeing && G.time - e.lastSeen > 3) { enterSearch(e); return; }
      if (arrived) e.tacticT = 0;
      break;
    }
    case 'flank': {
      const arrived = followPath(e, runSpeed, dt, !seeing);
      if (seeing) { turnTo(e, faceYaw, 6, dt); if (dist < 12) e.tacticT = Math.min(e.tacticT, 0.3); }
      if (arrived || e.pathFail) e.tacticT = 0;
      break;
    }
    default: { // hold
      A.wCrouch = e.holdCrouch ? 1 : 0;
      turnTo(e, faceYaw, 5, dt);
    }
  }
  if (firing && A.aim > 0.7 && Math.abs(angleDiff(e.yaw, faceYaw)) < 0.35) {
    if (e.type === 'sniper') sniperFire(e, dt, tg);
    else tryFire(e, dt, tg);
  } else if (e.type === 'sniper') e.laserLock = Math.max(0, (e.laserLock || 0) - dt);
  // alarm: an alerted guard who survives 4s while the player is known radios it in
  if (!alarmOn) {
    if (G.time - e.lastSeen < 4) e.radioT += dt;
    A.wRadio = e.radioT > 2 ? 1 : 0;
    if (e.radioT >= 4) { raiseAlarm(e); e.radioT = 0; }
  }
  const lostFor = G.time - e.lastSeen;
  if (lostFor > 6 && !e.stationary && e.tactic !== 'advance' && e.tactic !== 'flank') { e.tactic = 'advance'; goTo(e, lk); e.tacticT = rand(4, 6); }
  if (lostFor > (e.stationary ? 12 : 16)) enterSearch(e);
}
function sniperFire(e, dt, tg) {
  const lockNeed = [1.7, 1.3, 0.95][G.difficulty ?? 1];
  if (e.laserAim.distanceTo(tg.chest) < 0.7) e.laserLock = (e.laserLock || 0) + dt; else e.laserLock = Math.max(0, (e.laserLock || 0) - dt * 0.5);
  e.fireCd -= dt;
  if (e.laserLock >= lockNeed && e.fireCd <= 0) {
    shootAt(e, tg, { accMul: tg.moving ? 0.75 : 1.1 });
    e.fireCd = rand(e.wstat.pause[0], e.wstat.pause[1]) + 0.6; e.laserLock = 0; e.firstBurst = false;
    e.laserAim.y += 1.4; e.laserAim.x += rand(-1, 1);
  }
}
function updateLaser(e, dt) {
  if (!e.laser) return;
  const show = e.alive && e.state !== 'asleep';
  e.laser.visible = e.dot.visible = show;
  if (!show) return;
  const mz = muzzleWorld(e, _v1);
  const tg = e.state === 'alert' ? tgtInfo(e) : null;
  let want;
  if (tg && e.canSee) want = _v2.copy(tg.chest).add(_v3.set(Math.sin(G.time * 1.7) * 0.25, Math.sin(G.time * 2.3) * 0.2, Math.cos(G.time * 1.3) * 0.25));
  else {
    const d = dirXZ(e.yaw + Math.sin(G.time * 0.4 + e.uid) * 0.25, _v2).multiplyScalar(30); d.y = -2.5;
    want = d.add(mz);
  }
  if (!e.laserInit) { e.laserAim.copy(want); e.laserInit = true; }
  e.laserAim.lerp(want, 1 - Math.exp(-dt * (tg ? 2.2 : 1.5)));
  const dir = _v3.subVectors(e.laserAim, mz); let len = dir.length(); dir.divideScalar(len || 1);
  len = Math.min(len + (tg ? 0 : 40), 90);
  const h = wray(mz, dir, len);
  if (h) len = h.dist;
  else if (tg && e.canSee) len = mz.distanceTo(tg.chest);
  e.laser.position.copy(mz);
  e.laser.lookAt(_v4.copy(mz).add(dir));
  e.laser.rotateY(PI);
  e.laser.scale.set(0.012, 0.012, len);
  e.dot.position.copy(mz).addScaledVector(dir, len - 0.03);
}

// ───────────────────────────────────────────── civilians
function brainCiv(e, dt) {
  const A = e.an; A.wAim = 0; A.wRelax = 0; A.wHands = 0; A.wCrouch = 0; A.wType = 0; A.wHeadYaw = 0;
  const P = PL();
  const pd = P ? Math.hypot(P.pos.x - e.pos.x, P.pos.z - e.pos.z) : 99;
  switch (e.state) {
    case 'idle': {
      if (e.work != null) { turnTo(e, e.work, 3, dt); A.wType = 1; A.wHeadPitch = -0.3; }
      else { turnTo(e, e.homeYaw, 2, dt); lookAround(e, dt, 0.8); }
      if (P && pd < 9 && e.seePlayer) { e.state = 'handsup'; e.huT = 0; }
      break;
    }
    case 'handsup': {
      A.wHands = 1; A.handsMode = 'up';
      if (P) turnTo(e, yawFromDir(P.pos.x - e.pos.x, P.pos.z - e.pos.z), 3, dt);
      if (!e.seePlayer || pd > 12) { e.huT += dt; if (e.huT > 4) e.state = 'idle'; } else e.huT = 0;
      break;
    }
    case 'flee': {
      A.wHands = 0.25; A.handsMode = 'cower';
      const arrived = followPath(e, 3.8, dt);
      if (arrived || e.pathFail) { e.state = 'cower'; }
      break;
    }
    default: { // cower
      A.wCrouch = 1; A.wHands = 1; A.handsMode = 'cower'; A.wHeadPitch = -0.4;
      if (P) turnTo(e, yawFromDir(P.pos.x - e.pos.x, P.pos.z - e.pos.z), 2, dt);
    }
  }
}
function panicCiv(e, from) {
  if (!e.alive || e.kind !== 'civ' || e.state === 'flee' || e.state === 'cower') return;
  e.state = 'flee';
  bus.emit('noise', { pos: e.pos.clone(), radius: 14, by: 'civilian' });
  const P = PL(); const threat = from || (P ? P.pos : e.pos);
  const [c, r] = cellOf(e.pos.x, e.pos.z);
  let best = null, bestD = -1;
  for (let i = 0; i < 24; i++) {
    const nc = c + randi(-6, 6), nr = r + randi(-6, 6);
    if (!walkable(nc, nr)) continue;
    const p = cellCenter(nc, nr); const d = Math.hypot(p.x - threat.x, p.z - threat.z) - 0.3 * Math.hypot(p.x - e.pos.x, p.z - e.pos.z);
    if (d > bestD) { bestD = d; best = p; }
  }
  if (best) goTo(e, best); else e.state = 'cower';
}

// ───────────────────────────────────────────── allies
function brainAlly(e, dt) {
  const A = e.an; A.wAim = 0; A.wRelax = 0; A.wHands = 0; A.wCrouch = 0; A.wKneel = 0; A.wHeadYaw = 0;
  const P = PL();
  if (e.following && e.state === 'captive') { e.state = 'follow'; showIcon(e, '!', 0.01); }
  if (!e.following && e.state === 'follow') e.state = 'captive';
  if (e.state === 'captive') {
    if (e.captive) { A.wKneel = 1; A.wHands = 1; A.handsMode = 'captive'; A.wHeadPitch = -0.35; }
    else { A.wRelax = 1; lookAround(e, dt, 0.8); }
    if (e.bones.gun.scale.x > 0.5 && e.captive) e.bones.gun.scale.setScalar(0.001);
    if (P) { const py = yawFromDir(P.pos.x - e.pos.x, P.pos.z - e.pos.z); if (P.pos.distanceTo(e.pos) < 6) A.wHeadYaw = clamp(angleDiff(e.yaw, py), -1, 1); }
    return;
  }
  if (e.bones.gun.scale.x < 0.5) e.bones.gun.scale.setScalar(1);
  // follow
  let tgt = e.allyTgt;
  if (tgt && (!tgt.alive || tgt.pos.distanceTo(e.pos) > 28)) tgt = e.allyTgt = null;
  if (P) {
    const d = Math.hypot(P.pos.x - e.pos.x, P.pos.z - e.pos.z);
    if (d > 3.2) {
      if (!e.path || e.pathTarget.distanceTo(P.pos) > 2.5 || (e.repathT = (e.repathT || 0) - dt) < 0) { goTo(e, P.pos); e.repathT = 1.2; }
      followPath(e, d > 7 ? 4.2 : 2.6, dt, !tgt);
      if (d < 3.6) e.path = null;
    } else if (!tgt) { turnTo(e, yawFromDir(P.pos.x - e.pos.x, P.pos.z - e.pos.z), 3, dt); A.wRelax = 0.5; }
  }
  if (tgt) {
    const ty = yawFromDir(tgt.pos.x - e.pos.x, tgt.pos.z - e.pos.z);
    turnTo(e, ty, 6, dt); A.wAim = 1;
    const dist = tgt.pos.distanceTo(e.pos);
    A.wAimPitch = clamp(Math.atan2((tgt.chest.y || 1.2) - 1.55, dist), -0.8, 0.8);
    e.fireCd -= dt;
    if (e.fireCd <= 0 && A.aim > 0.7 && Math.abs(angleDiff(e.yaw, ty)) < 0.25) {
      const mz = muzzleWorld(e, new THREE.Vector3());
      const aim = tgt.chest.clone();
      const hit = Math.random() < 0.5 * clamp(1.2 - dist / 25, 0.2, 1);
      if (!hit) aim.add(new THREE.Vector3(rand(-1, 1), rand(-0.5, 0.8), rand(-1, 1)));
      try { G.fx && G.fx.tracer && G.fx.tracer(mz, aim, 0x9fd0ff); G.fx && G.fx.muzzle && G.fx.muzzle(mz, aim.clone().sub(mz).normalize()); } catch (err) { /* optional */ }
      bus.emit('shot', { pos: mz, weapon: e.weapon, silenced: !!e.wstat.silenced, by: 'ally', enemy: e });
      if (hit) damage(tgt, 16, 'body', aim.clone().sub(mz).normalize(), { by: 'ally', src: e });
      A.recoil = 1;
      e.burstLeft = (e.burstLeft || 0) - 1;
      if (e.burstLeft <= 0) { e.burstLeft = randi(2, 3); e.fireCd = rand(0.9, 1.5); } else e.fireCd = 0.3;
    }
  }
}
function perceiveAlly(e) {
  if (e.state !== 'follow') return;
  const eye = eyePos(e, _v1);
  let best = null, bd = 25;
  for (const o of list) {
    if (!o.alive || !o.hostile || o.kind === 'target') continue;
    const d = o.pos.distanceTo(e.pos); if (d > bd) continue;
    if (!los(eye, o.chest)) continue;
    best = o; bd = d;
  }
  e.allyTgt = best;
}

// ───────────────────────────────────────────── drones
function brainDrone(e, dt) {
  const P = PL();
  const t = G.time;
  e.bob = (e.bob || Math.random() * 6) + dt;
  let wantY = e.hoverY + Math.sin(e.bob * 1.3) * 0.15;
  const acc = _v1.set(0, 0, 0);
  if (e.stunT > 0) { e.stunT -= dt; wantY = 0.8; }
  else if (e.state === 'alert') {
    const tg = tgtInfo(e);
    const lk = e.lastKnown;
    const dx = lk.x - e.pos.x, dz = lk.z - e.pos.z, d = Math.hypot(dx, dz) || 1;
    turnTo(e, yawFromDir(dx, dz), 4, dt);
    const nx = dx / d, nz = dz / d;
    const pref = 10;
    let fwd = d > pref + 3 ? 1 : d < pref - 3 ? -1 : 0;
    if (!e.canSee && t - e.lastSeen > 1.5) {
      if (!e.path || e.pathI >= (e.path ? e.path.length : 0)) goTo(e, lk);
      if (e.needPath && pathBudget > 0) computePath(e);
      if (e.path && e.pathI < e.path.length) {
        const wp = e.path[e.pathI]; const wx = wp.x - e.pos.x, wz = wp.z - e.pos.z, wd = Math.hypot(wx, wz);
        if (wd < 0.8) e.pathI++; else acc.set(wx / wd * 4, 0, wz / wd * 4);
      }
    } else {
      e.strafeT = (e.strafeT || 0) - dt; if (e.strafeT <= 0) { e.strafeT = rand(1.2, 2.6); e.strafeSign = Math.random() < 0.5 ? -1 : 1; }
      acc.set(nx * fwd * 3 - nz * e.strafeSign * 2.6, 0, nz * fwd * 3 + nx * e.strafeSign * 2.6);
    }
    if (tg && e.canSee && t - e.lastSeen < 0.4) {
      e.reactT -= dt;
      if (e.reactT <= 0 && Math.abs(angleDiff(e.yaw, yawFromDir(dx, dz))) < 0.3) tryFire(e, dt, tg);
    }
    if (!alarmOn) { if (t - e.lastSeen < 4) e.radioT += dt; if (e.radioT >= 5) raiseAlarm(e); }
    if (t - e.lastSeen > 20) { e.state = 'search'; e.searchT = 0; }
  } else if (e.state === 'suspicious' || e.state === 'search') {
    const p = e.state === 'suspicious' ? e.suspPos : e.lastKnown;
    const dx = p.x - e.pos.x, dz = p.z - e.pos.z, d = Math.hypot(dx, dz);
    turnTo(e, yawFromDir(dx, dz), 2.5, dt);
    if (d > 2) acc.set(dx / d * 2.2, 0, dz / d * 2.2); else e.yaw += dt * 0.8;
    e.suspT = (e.suspT || 0) + dt;
    if (e.suspT > 14) { e.state = e.route ? 'patrol' : 'return'; e.suspT = 0; if (e.icon) e.icon.visible = false; }
  } else if (e.state === 'patrol' && e.route) {
    const p = e.route[e.routeI]; const dx = p.x - e.pos.x, dz = p.z - e.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.8) e.routeI = (e.routeI + 1) % e.route.length;
    else { acc.set(dx / d * 1.8, 0, dz / d * 1.8); turnTo(e, yawFromDir(dx, dz), 2, dt); }
  } else if (e.state === 'return') {
    const dx = e.home.x - e.pos.x, dz = e.home.z - e.pos.z, d = Math.hypot(dx, dz);
    if (d > 0.8) { acc.set(dx / d * 2, 0, dz / d * 2); turnTo(e, yawFromDir(dx, dz), 2, dt); } else e.state = 'idle';
  } else {
    e.yaw += Math.sin(t * 0.35 + e.uid) * dt * 0.5;
  }
  // integrate (velocity smoothing gives banking)
  e.vel.x += (acc.x - e.vel.x) * clamp(dt * 2.5, 0, 1);
  e.vel.z += (acc.z - e.vel.z) * clamp(dt * 2.5, 0, 1);
  const ox = e.pos.x, oz = e.pos.z;
  moveC(e.pos, 0.45, e.vel.x * dt, e.vel.z * dt);
  e.mvAcc += Math.hypot(e.pos.x - ox, e.pos.z - oz);
  e.pos.y += (wantY - e.pos.y) * clamp(dt * 2, 0, 1);
}
function perceiveDrone(e) {
  if (e.stunT > 0) { e.canSee = false; return; }
  const P = PL(); if (!playerAlive(P)) { e.canSee = false; return; }
  const v = visibility(e, P, { half: 75, rangeMul: 0.9 });
  e.canSee = v > 0;
  if (v > 0) {
    if (e.state === 'alert') { e.lastKnown.copy(P.pos); e.lastSeen = G.time; lastSighting = G.time; }
    else { e.aware += v * 0.35; if (e.aware >= 1 || v >= 2) becomeAlert(e, P.pos); else if (e.state !== 'suspicious') { e.state = 'suspicious'; e.suspPos.copy(P.pos); e.suspT = 0; } }
  } else if (e.state !== 'alert') e.aware = Math.max(0, e.aware - 0.02);
}

// ───────────────────────────────────────────── cameras
function brainCamera(e, dt) {
  const P = PL();
  const B = e.bones;
  const base = angleDiff(e.mountYaw, e.baseYaw);
  if (e.stunT > 0) {
    e.stunT -= dt;
    B.tilt.rotation.x = lerp(B.tilt.rotation.x, -0.9, dt * 3);
    e.cone.visible = Math.random() < 0.08; e.mat.userData.u.uEmit.value = Math.random() < 0.2 ? 1 : 0.1;
    if (Math.random() < dt * 3) bus.emit('hit', { point: B.tilt.localToWorld(new THREE.Vector3(0, 0, -0.2)), normal: new THREE.Vector3(0, 1, 0), surface: 'metal' });
    return;
  }
  e.cone.visible = true; e.mat.userData.u.uEmit.value = 1;
  let seen = false;
  if (playerAlive(P)) {
    const lens = B.tilt.localToWorld(_v1.set(0, 0, -0.3));
    const pc = playerChest(P, _v2);
    const d = lens.distanceTo(pc);
    if (d < 16) {
      const fwd = B.tilt.localToWorld(_v3.set(0, 0, -1.3)).sub(lens).normalize();
      const to = _v4.subVectors(pc, lens).normalize();
      const ang = Math.acos(clamp(fwd.dot(to), -1, 1));
      if ((ang < 24 * D2R || (e.spot > 0.2 && ang < 40 * D2R)) && (los(lens, pc) || los(lens, playerEye(P, _v5)))) seen = true;
    }
  }
  const tPitch = -Math.atan2(e.pos.y - 0.2, 7.5);
  if (seen) {
    e.spot += dt * (P.crouching ? 0.8 : 1) * [0.8, 1, 1.3][G.difficulty ?? 1];
    const lens = _v1.setFromMatrixPosition(B.pan.matrixWorld);
    const wy = yawFromDir(P.pos.x - lens.x, P.pos.z - lens.z);
    const ly = angleDiff(e.mountYaw, wy);
    B.pan.rotation.y += clamp(angleDiff(B.pan.rotation.y, clamp(ly, -1.4, 1.4)), -2 * dt, 2 * dt);
    const hd = Math.hypot(P.pos.x - lens.x, P.pos.z - lens.z);
    B.tilt.rotation.x = lerp(B.tilt.rotation.x, -Math.atan2(lens.y - 1.1, hd), dt * 4);
    e.lastKnown.copy(P.pos); e.lastSeen = G.time;
    if (e.spot >= 1.5 && !e.tripped) {
      e.tripped = true; e.state = 'alarm';
      bus.emit('enemy:alert', { enemy: e });
      raiseAlarm(e);
      for (const o of list) if (o.alive && o.kind === 'human' && o.hostile && o.pos.distanceTo(P.pos) < 25 && o.state !== 'alert') o.pendingAlert = { t: rand(0.5, 1.5), pos: P.pos.clone() };
    }
    if (alarmOn) lastSighting = G.time;
  } else {
    e.spot = Math.max(0, e.spot - dt * 0.5);
    if (e.spot < 0.05) e.tripped = false;
    e.sweepPh += dt * 0.55;
    const s = Math.sin(e.sweepPh); const eased = Math.sign(s) * Math.pow(Math.abs(s), 0.6);
    const want = base + eased * ((e.def.sweep ?? 50) * D2R);
    B.pan.rotation.y += clamp(angleDiff(B.pan.rotation.y, want), -0.9 * dt, 0.9 * dt);
    B.tilt.rotation.x = lerp(B.tilt.rotation.x, tPitch, dt * 2);
  }
  const k = clamp(e.spot / 1.5, 0, 1);
  e.coneMat.color.setRGB(1, lerp(0.65, 0.1, k), lerp(0.19, 0.05, k));
  e.coneMat.opacity = lerp(0.07, 0.16, k) * (seen && Math.sin(G.time * 18) > 0 ? 1.2 : 1);
}

// ───────────────────────────────────────────── turrets
function brainTurret(e, dt) {
  const P = PL(); const B = e.bones;
  e.spinV *= Math.exp(-dt * 1.5);
  if (e.stunT > 0) {
    e.stunT -= dt; B.pitch.rotation.x = lerp(B.pitch.rotation.x, -0.6, dt * 3); e.mat.userData.u.uEmit.value = Math.random() < 0.2 ? 1 : 0.1;
    if (Math.random() < dt * 3) bus.emit('hit', { point: B.pitch.localToWorld(new THREE.Vector3(0, 0.2, 0)), normal: new THREE.Vector3(0, 1, 0), surface: 'metal' });
    B.spin.rotation.z += e.spinV * dt; return;
  }
  e.mat.userData.u.uEmit.value = 1;
  const eye = B.pitch.localToWorld(_v1.set(0, 0.1, -0.3));
  let tgtYaw = null, tgtPitch = 0;
  if (e.canSee && playerAlive(P)) {
    const pc = playerChest(P, _v2);
    tgtYaw = angleDiff(e.yaw, yawFromDir(pc.x - eye.x, pc.z - eye.z));
    tgtPitch = Math.atan2(pc.y - eye.y, Math.hypot(pc.x - eye.x, pc.z - eye.z));
  } else if (e.state === 'alert' && G.time - e.lastSeen < 3) {
    tgtYaw = angleDiff(e.yaw, yawFromDir(e.lastKnown.x - eye.x, e.lastKnown.z - eye.z));
  }
  const rate = 2.0 * [0.75, 1, 1.25][G.difficulty ?? 1];
  if (tgtYaw != null) {
    e.aimYaw += clamp(angleDiff(e.aimYaw, tgtYaw), -rate * dt, rate * dt);
    e.aimPitch += clamp(tgtPitch - e.aimPitch, -rate * dt, rate * dt);
    e.spinUp = Math.min(1, e.spinUp + dt / 0.6); e.spinV = Math.max(e.spinV, 25 * e.spinUp);
    if (e.canSee && e.spinUp >= 1 && Math.abs(angleDiff(e.aimYaw, tgtYaw)) < 0.12) { const tg = tgtInfo(e); if (tg) tryFire(e, dt, tg); }
  } else {
    e.spinUp = Math.max(0, e.spinUp - dt);
    e.sweepPh += dt * 0.5;
    e.aimYaw += clamp(angleDiff(e.aimYaw, Math.sin(e.sweepPh) * (e.def.sweep ?? 60) * D2R), -dt, dt);
    e.aimPitch = lerp(e.aimPitch, -0.08, dt * 2);
    if (e.state === 'alert' && G.time - e.lastSeen > 8) e.state = 'sweep';
  }
  B.yaw.rotation.y = e.aimYaw; B.pitch.rotation.x = e.aimPitch; B.spin.rotation.z += e.spinV * dt;
}
function perceiveTurret(e) {
  if (e.stunT > 0) { e.canSee = false; return; }
  const P = PL(); if (!playerAlive(P)) { e.canSee = false; return; }
  const eye = eyePos(e, _v1), pc = playerChest(P, _v2);
  const d = eye.distanceTo(pc);
  if (d > 26 * (P.crouching ? 0.85 : 1)) { e.canSee = false; return; }
  const ang = Math.abs(angleDiff(e.yaw + e.aimYaw, yawFromDir(pc.x - eye.x, pc.z - eye.z)));
  e.canSee = ang < 65 * D2R && (los(eye, pc) || los(eye, playerEye(P, _v3)));
  if (e.canSee) {
    if (e.state !== 'alert') { e.state = 'alert'; e.reactT = 0; e.firstBurst = true; bus.emit('enemy:alert', { enemy: e }); }
    e.lastKnown.copy(P.pos); e.lastSeen = G.time; lastSighting = G.time;
  }
}

// ───────────────────────────────────────────── boss
function engageBoss(e) {
  if (e.boss.engaged) return;
  e.boss.engaged = true; e.state = 'alert';
  bus.emit('boss', { name: 'LUCIEN VARGA', hp: e.hp, max: e.maxHp });
}
function bossSummon(e) {
  for (const s of [-1, 1]) {
    const p = e.pos.clone().add(dirXZ(e.yaw + s * 1.2, new THREE.Vector3()).multiplyScalar(2.5)); p.y = 3.2;
    const [c, r] = cellOf(p.x, p.z); if (!walkable(c, r)) { p.x = e.pos.x; p.z = e.pos.z; }
    const d = enemies.spawnOne({ type: 'drone', pos: p, id: `varga_drone_${uid}` });
    if (d) { d.summoned = true; const P = PL(); becomeAlert(d, P ? P.pos : e.pos, { seen: false }); }
  }
  bus.emit('boss:summon', { enemy: e });
}
function brainBoss(e, dt) {
  const P = PL(); const b = e.boss, A = e.an;
  const tAlive = playerAlive(P);
  if (!b.engaged) {
    if (tAlive && (e.canSee || P.pos.distanceTo(e.pos) < 30)) becomeAlert(e, P.pos);
    else return;
  }
  const lk = e.lastKnown;
  const dx = lk.x - e.pos.x, dz = lk.z - e.pos.z, dist = Math.hypot(dx, dz) || 1;
  const toYaw = yawFromDir(dx, dz);
  const fast = b.phase >= 3 ? 1.3 : 1;
  if (A.stagger > 0) { A.stagger -= dt; return; }
  b.atkT -= dt;
  let turnRate = 1.35 * fast, moveSpeed = 0;
  switch (b.atk) {
    case 'walk': {
      if (!e.canSee && G.time - e.lastSeen > 1.5) {
        if (!e.path && !e.needPath) goTo(e, lk);
        followPath(e, 1.7 * fast, dt, true);
      } else {
        e.path = null;
        if (dist > 16) moveSpeed = 1.6 * fast; else if (dist < 9) moveSpeed = -1.2;
        if (moveSpeed) stepMove(e, dx / dist * Math.sign(moveSpeed), dz / dist * Math.sign(moveSpeed), Math.abs(moveSpeed) * dt);
      }
      if (b.atkT <= 0 && tAlive) {
        const useRockets = b.phase >= 2 && (b.last === 'minigun' || Math.random() < 0.35);
        b.atk = useRockets ? 'rockets' : 'minigun'; b.last = b.atk; b.sub = 0; b.atkT = useRockets ? 0.7 : 0.9; b.shots = 0;
        if (!useRockets) { b.sweepDir = Math.random() < 0.5 ? -1 : 1; b.sweep = -0.42 * b.sweepDir; bus.emit('noise', { pos: e.pos.clone(), radius: 20, by: 'enemy' }); }
      }
      break;
    }
    case 'minigun': {
      turnRate = 0.75 * fast;
      A.spin = Math.min(1, A.spin + dt / 0.8);
      if (b.sub === 0) { if (b.atkT <= 0) { b.sub = 1; b.atkT = 2.6 * (b.phase >= 3 ? 1.2 : 1); b.fireCd = 0; } }
      else {
        b.sweep += b.sweepDir * dt * 0.34;
        b.fireCd -= dt;
        while (b.fireCd <= 0) {
          b.fireCd += 0.065 / fast;
          const aimYaw = e.yaw + b.sweep;
          const mz = muzzleWorld(e, new THREE.Vector3());
          const pc = tAlive ? playerChest(P, new THREE.Vector3()) : lk.clone().setY(1.2);
          const hd = Math.hypot(pc.x - mz.x, pc.z - mz.z);
          const pitch = Math.atan2(pc.y - mz.y, hd) + rand(-0.03, 0.03);
          const dir = new THREE.Vector3(-Math.sin(aimYaw + rand(-0.025, 0.025)) * Math.cos(pitch), Math.sin(pitch), -Math.cos(aimYaw) * Math.cos(pitch)).normalize();
          const angErr = Math.abs(angleDiff(aimYaw, yawFromDir(pc.x - mz.x, pc.z - mz.z)));
          const wh = wray(mz, dir, 60);
          let end = wh ? wh.point.clone() : mz.clone().addScaledVector(dir, 60);
          const onTarget = tAlive && angErr < Math.atan2(0.55, hd) && (!wh || wh.dist > hd - 0.5);
          if (onTarget && Math.random() < 0.6 * DIFF.enemyAcc[G.difficulty ?? 1] * (P.crouching ? 0.8 : 1)) {
            end = pc; try { P.damage && P.damage(e.wstat.dmg, e.pos.clone()); } catch (err) { /* player */ }
          } else if (wh) bus.emit('hit', { point: end, normal: wh.normal || new THREE.Vector3(0, 1, 0), surface: wh.surface || 'wall', by: 'enemy' });
          if (b.shots % 2 === 0) { try { G.fx && G.fx.tracer && G.fx.tracer(mz, end, e.wstat.tracer); G.fx && G.fx.muzzle && G.fx.muzzle(mz, dir); } catch (err) { /* optional */ } }
          if (b.shots % 3 === 0) bus.emit('shot', { pos: mz, weapon: 'minigun', silenced: false, by: 'enemy', enemy: e });
          b.shots++;
          A.recoil = 1;
        }
        if (b.atkT <= 0) { b.atk = 'walk'; b.atkT = b.phase >= 3 ? rand(1.2, 2.2) : rand(2, 3.4); }
      }
      break;
    }
    case 'rockets': {
      turnRate = 1.1 * fast;
      A.podAim = Math.min(1, A.podAim + dt / 0.5);
      if (b.atkT <= 0) {
        const n = b.phase >= 3 ? 6 : 4;
        if (b.shots < n) { fireRocket(e, tAlive ? P.pos.clone() : lk.clone()); b.shots++; b.atkT = 0.28 / fast; }
        else { b.atk = 'walk'; b.atkT = b.phase >= 3 ? rand(1.5, 2.5) : rand(2.5, 3.8); }
      }
      break;
    }
  }
  if (b.atk !== 'minigun') A.spin = Math.max(0, A.spin - dt * 0.6);
  if (b.atk !== 'rockets') A.podAim = Math.max(0, A.podAim - dt * 1.5);
  turnTo(e, toYaw, turnRate, dt);
  if (!alarmOn && b.engaged) raiseAlarm(e);
}
function perceiveBoss(e) {
  const P = PL(); if (!playerAlive(P)) { e.canSee = false; return; }
  const eye = eyePos(e, _v1);
  e.canSee = eye.distanceTo(playerEye(P, _v2)) < 45 && (los(eye, _v2) || los(eye, playerChest(P, _v3)));
  if (e.canSee) { e.lastKnown.copy(P.pos); e.lastSeen = G.time; lastSighting = G.time; }
}
function bossDamaged(e) {
  const b = e.boss; if (!b) return;
  if (!b.engaged) { const P = PL(); becomeAlert(e, P ? P.pos : e.pos, { seen: false }); }
  bus.emit('boss', { name: 'LUCIEN VARGA', hp: Math.max(0, Math.round(e.hp)), max: e.maxHp });
  const f = e.hp / e.maxHp;
  const want = f <= 0.33 ? 3 : f <= 0.66 ? 2 : 1;
  if (want > b.phase && e.alive) {
    b.phase = want; e.an.stagger = 1.3; b.atk = 'walk'; b.atkT = 1.6;
    bus.emit('boss:phase', { phase: want, enemy: e });
    bossSummon(e);
  }
}

// ───────────────────────────────────────────── animation
function armIK(sh, el, target, L1, L2, twist) {
  const d = _v4.subVectors(target, sh.position);
  let D = d.length(); d.divideScalar(D || 1);
  D = clamp(D, 0.08, L1 + L2 - 0.002);
  const bend = PI - Math.acos(clamp((L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2), -1, 1));
  const alpha = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1));
  _q1.setFromUnitVectors(DOWN, d);
  _q2.setFromAxisAngle(XAX, -alpha);
  sh.quaternion.copy(_q1).multiply(_q2);
  _q3.setFromAxisAngle(d, twist); sh.quaternion.premultiply(_q3);
  el.quaternion.setFromAxisAngle(XAX, bend);
}
function legIK(th, kn, ty, tz, tx, L1, L2) {
  let D = Math.hypot(ty, tz);
  D = clamp(D, 0.15, L1 + L2 - 1e-3);
  const tht = Math.atan2(-tz, -ty);
  const a = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1));
  const inner = Math.acos(clamp((L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2), -1, 1));
  th.rotation.set(tht + a, 0, Math.atan2(tx, -ty));
  kn.rotation.set(-(PI - inner), 0, 0);
}
const _fk = new THREE.Quaternion();
function fkBlend(bone, x, y, z, w) { if (w <= 0.001) return; _e1.set(x, y, z); _fk.setFromEuler(_e1); bone.quaternion.slerp(_fk, clamp(w, 0, 1)); }
function animLegs(e, dt, hipY, mv, run, fwd, side, kneel) {
  const B = e.bones, A = e.an, R = e.ri;
  const stride = lerp(0.28, 0.5, run) * mv * (1 - kneel) * (R.boss ? 1.4 : 1);
  for (let s = 0; s < 2; s++) {
    const th = s ? B.thR : B.thL, kn = s ? B.knR : B.knL, an = s ? B.anR : B.anL;
    const ph = A.ph + (s ? PI : 0);
    const sn = Math.sin(ph);
    let fz = -sn * stride * fwd, fx = sn * stride * side;
    const lift = Math.max(0, Math.cos(ph)) * lerp(0.08, 0.18, run) * mv * (R.boss ? 1.6 : 1);
    fz += (A.crouch || 0) * (s ? 0.16 : -0.14) * (1 - kneel);
    fz = lerp(fz, 0.42, kneel);
    const jointY = hipY + R.jointY;
    legIK(th, kn, (R.footY + lift) - jointY, fz, fx * 0.5, R.leg1, R.leg2);
    const flat = -(th.rotation.x + kn.rotation.x) - B.hips.rotation.x;
    an.rotation.set(lerp(flat + lift * 1.5, flat - PI / 2, kneel), 0, -th.rotation.z);
  }
}
function animHuman(e, dt) {
  const B = e.bones, A = e.an, R = e.ri;
  const k = 1 - Math.exp(-dt * 7), kf = 1 - Math.exp(-dt * 14);
  A.crouch += (A.wCrouch - A.crouch) * k;
  A.aim += (A.wAim - A.aim) * kf;
  A.relax += (A.wRelax - A.relax) * k;
  A.hands += (A.wHands - A.hands) * k;
  A.radio += (A.wRadio - A.radio) * k;
  A.doze += (A.wDoze - A.doze) * k;
  A.kneel += (A.wKneel - A.kneel) * k;
  A.type += (A.wType - A.type) * k;
  A.headYaw += (clamp(A.wHeadYaw, -1.1, 1.1) - A.headYaw) * (1 - Math.exp(-dt * 4));
  A.headPitch += (A.wHeadPitch - A.headPitch) * (1 - Math.exp(-dt * 4));
  A.aimPitch += (A.wAimPitch - A.aimPitch) * kf;
  A.recoil *= Math.exp(-dt * 12); A.flinch *= Math.exp(-dt * 7);
  if (A.throwT > 0) A.throwT -= dt;
  A.t += dt;
  const sp = e.speedNow;
  const mv = clamp(sp / 1.0, 0, 1), run = clamp((sp - 2.2) / 1.6, 0, 1);
  if (sp > 0.05) A.ph = (A.ph + dt * sp / lerp(1.45, 2.4, run) * TAU) % TAU;
  let fwd = 1, side = 0;
  if (sp > 0.05) { const rel = angleDiff(e.yaw, e.moveYaw); fwd = Math.cos(rel); side = -Math.sin(rel); }
  const kneel = A.kneel;
  let hipY = R.hipY * lerp(1, 0.62, A.crouch) - 0.04 * run * mv;
  hipY = lerp(hipY, R.hipY * 0.56, kneel);
  hipY -= mv * (0.015 + 0.03 * run) * (0.5 + 0.5 * Math.cos(2 * A.ph)) + A.doze * 0.02;
  B.hips.position.y = hipY;
  B.hips.rotation.set(0, Math.sin(A.ph) * 0.1 * mv * (1 - A.crouch), Math.sin(A.ph) * 0.035 * mv);
  animLegs(e, dt, hipY, mv, run, fwd, side, kneel);
  // spine & head
  const lean = 0.05 * mv + 0.14 * run + 0.22 * A.crouch * (1 - 0.6 * A.aim) + 0.25 * A.doze + 0.06 * kneel + A.hands * 0.05 * (A.handsMode === 'cower' ? 3 : 0);
  const breathe = Math.sin(A.t * (1.5 + run * 2)) * (0.012 + 0.025 * A.doze);
  B.spine.rotation.set(-lean + breathe + A.aimPitch * 0.3 * A.aim + A.flinch * 0.35 * A.flZ, -B.hips.rotation.y, -A.flinch * 0.3 * A.flX);
  B.head.rotation.set(A.headPitch - 0.55 * A.doze + lean * 0.6 + A.flinch * 0.4 * A.flZ + A.aimPitch * 0.4 * A.aim, A.headYaw + B.hips.rotation.y * 0.5, -A.flinch * 0.3 * A.flX - A.doze * 0.15);
  // gun pose
  const gp = R.gp;
  const gun = B.gun;
  if (gp) {
    const relax = A.relax * (1 - A.aim);
    const low = gp.low, rl = gp.relax, aimP = gp.aim;
    const w1 = A.aim;
    const px = lerp(lerp(low[0], rl[0], relax), aimP[0], w1);
    const py = lerp(lerp(low[1], rl[1], relax), aimP[1], w1) + Math.sin(A.ph * 2) * 0.012 * mv;
    const pz = lerp(lerp(low[2], rl[2], relax), aimP[2], w1) + A.recoil * 0.05;
    gun.position.set(px, py, pz);
    const ax = lerp(lerp(low[3], rl[3], relax), A.aimPitch - B.spine.rotation.x, w1) + A.recoil * 0.12;
    const ay = lerp(lerp(low[4], rl[4], relax), -B.spine.rotation.y - B.hips.rotation.y, w1);
    const az = lerp(lerp(low[5], rl[5], relax), 0, w1);
    gun.rotation.set(ax, ay, az);
    gun.updateMatrix();
    const gR = _v5.copy(R.gR).applyMatrix4(gun.matrix);
    armIK(B.shR, B.elR, gR, R.L1, R.L2, -0.35);
    const gL = _v6.copy(R.gL).applyMatrix4(gun.matrix);
    if (A.radio > 0.5) gL.set(-0.13, B.head.position.y + 0.14, -0.02);
    if (A.throwT > 0) gL.set(-0.25, 0.85, 0.1);
    armIK(B.shL, B.elL, gL, R.L1, R.L2, 0.35);
    const free = clamp(relax * 0.9, 0, 1) * (1 - A.radio);
    fkBlend(B.shL, -Math.sin(A.ph) * 0.35 * mv, 0, -0.1, free);
    fkBlend(B.elL, 0.25 + 0.25 * mv, 0, 0, free);
  } else {
    // unarmed: natural arm swing / typing
    for (let s = 0; s < 2; s++) {
      const sh = s ? B.shR : B.shL, el = s ? B.elR : B.elL, sx = s ? 1 : -1;
      const sw = Math.sin(A.ph + (s ? 0 : PI)) * 0.4 * mv;
      _e1.set(sw + A.type * 0.55, 0, sx * (0.08 + A.type * 0.05)); sh.quaternion.setFromEuler(_e1);
      _e1.set(0.2 + 0.35 * mv + A.type * (1.0 + Math.sin(A.t * 9 + s * 2) * 0.12), 0, 0); el.quaternion.setFromEuler(_e1);
    }
  }
  if (A.hands > 0.01) {
    const m = A.handsMode;
    for (let s = 0; s < 2; s++) {
      const sh = s ? B.shR : B.shL, el = s ? B.elR : B.elL, sx = s ? 1 : -1;
      if (m === 'captive') { fkBlend(sh, -0.25, 0, sx * 2.5, A.hands); fkBlend(el, 2.3, 0, 0, A.hands); }
      else if (m === 'cower') { fkBlend(sh, 0.9, 0, sx * 2.1, A.hands); fkBlend(el, 2.2, 0, 0, A.hands); }
      else { fkBlend(sh, 0.25, 0, sx * 2.6 + Math.sin(A.t * 2 + s) * 0.05, A.hands); fkBlend(el, 1.1, 0, 0, A.hands); }
    }
  }
}
function startHumanDeath(e, info) {
  const B = e.bones, A = e.an;
  const dir = info.dir && info.dir.lengthSq() > 1e-6 ? new THREE.Vector3(info.dir.x, 0, info.dir.z) : dirXZ(e.yaw + PI);
  if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1); dir.normalize();
  const D = { t: 0, ang: 0.02, av: rand(0.8, 1.6), g: rand(8, 11), delay: 0, kneel: false, done: false, air: false, vel: null, spin: 0, thick: e.type === 'heavy' ? 0.19 : 0.15 };
  let fallYaw;
  if (info.explosive) {
    fallYaw = yawFromDir(dir.x, dir.z);
    const f = clamp(info.force ?? 0.6, 0.2, 1);
    D.air = true; D.vel = new THREE.Vector3(dir.x * (3 + 6 * f), 2.4 + 3 * f, dir.z * (3 + 6 * f)); D.spin = rand(-4, 4) * f; D.av = 3 + 3 * f; D.g = 12;
  } else if (info.part === 'head' && Math.random() < 0.55) {
    fallYaw = e.yaw + rand(-0.4, 0.4); D.kneel = true; D.delay = 0.42; D.av = 0.4; // slump to knees, then forward
  } else if (info.part === 'legs') {
    fallYaw = yawFromDir(-dir.x, -dir.z) + rand(-0.9, 0.9); D.delay = 0.12; D.av = 0.5;
  } else {
    fallYaw = yawFromDir(dir.x, dir.z) + rand(-0.6, 0.6); D.spin = rand(-1.2, 1.2); D.spinT = 0.5;
  }
  // never through walls: find a clear direction, else lean against the obstacle
  const need = D.kneel ? 1.3 : 1.95;
  let best = null;
  for (const off of [0, 0.6, -0.6, 1.3, -1.3, 2.2, -2.2, PI]) {
    const free = clearance(e.pos, fallYaw + off, need + 0.2);
    if (!best || free > best.free + 0.05) best = { yaw: fallYaw + off, free };
    if (free >= need) break;
  }
  D.fallYaw = best.yaw;
  D.max = best.free >= need ? (D.kneel ? PI / 2 - 0.25 : PI / 2) : Math.asin(clamp((best.free - 0.25) / (need - 0.1), 0.12, 1));
  // limb targets
  D.arm = [[rand(-1, 1.3), rand(-0.4, 0.4), -(0.4 + Math.random() * 1.3)], [rand(-1, 1.3), rand(-0.4, 0.4), 0.4 + Math.random() * 1.3]];
  D.elb = [rand(0.1, 1.5), rand(0.1, 1.5)];
  D.leg = [[rand(-0.15, 0.45), rand(-0.1, 0.25)], [rand(-0.15, 0.45), rand(-0.1, 0.25)]];
  D.kneeB = [rand(0.05, 0.9), rand(0.05, 0.9)];
  D.headZ = rand(-0.7, 0.7); D.headX = rand(-0.4, 0.4); D.spineX = rand(-0.25, 0.25);
  D.q0 = { shL: B.shL.quaternion.clone(), shR: B.shR.quaternion.clone(), elL: B.elL.quaternion.clone(), elR: B.elR.quaternion.clone() };
  D.hip0 = B.hips.position.y;
  // weapon falls away
  if (e.ri.gp && B.gun.scale.x > 0.5) {
    e.obj.updateMatrixWorld(true);
    root.attach(B.gun);
    D.gun = { vel: new THREE.Vector3(dir.x * rand(0.5, 1.5) + rand(-0.6, 0.6), rand(0.5, 1.8), dir.z * rand(0.5, 1.5) + rand(-0.6, 0.6)), rest: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand(0, TAU), PI / 2, 'YXZ')), on: false };
  }
  e.death = D;
  if (e.icon) e.icon.visible = false;
}
function clearance(pos, yaw, maxD) {
  const d = dirXZ(yaw, _v1);
  let free = maxD;
  for (const h of [0.3, 0.9]) {
    const o = _v2.set(pos.x, h, pos.z);
    const hit = wray(o, d, maxD);
    if (hit && hit.dist < free) free = hit.dist;
  }
  // water / void cells count as walls for corpses
  for (let s = 0.5; s < free; s += 0.5) {
    const ch = cellChar(Math.floor((pos.x + d.x * s) / T), Math.floor((pos.z + d.z * s) / T));
    if (ch === ' ' || ch === '#' || ch === 'W' || ch === '~') { free = Math.min(free, s - 0.25); break; }
  }
  return Math.max(0, free);
}
function animHumanDeath(e, dt) {
  const D = e.death, B = e.bones;
  D.t += dt;
  if (D.air) {
    D.vel.y -= 9.8 * dt;
    moveC(e.pos, 0.3, D.vel.x * dt, D.vel.z * dt);
    e.pos.y += D.vel.y * dt;
    e.yaw += D.spin * dt;
    if (e.pos.y <= 0) {
      e.pos.y = 0; D.air = false;
      const free = clearance(e.pos, D.fallYaw, 2.15);
      if (free < 1.95) D.max = Math.min(D.max, Math.asin(clamp((free - 0.25) / 1.85, 0.12, 1)));
    }
  } else if (D.spinT > 0) { D.spinT -= dt; e.yaw += D.spin * dt; }
  if (D.t > D.delay && !D.done) {
    D.av += D.g * Math.sin(Math.max(D.ang, 0.08)) * dt;
    D.ang += D.av * dt;
    if (D.ang >= D.max) { D.ang = D.max; if (D.av > 1.4) D.av = -D.av * 0.2; else { D.av = 0; if (!D.air) D.done = true; } }
    if (D.ang < 0.02) { D.ang = 0.02; D.av = Math.abs(D.av); }
  }
  const rel = D.fallYaw - e.yaw;
  const lx = -Math.sin(rel), lz = -Math.cos(rel);
  _v1.set(lz, 0, -lx).normalize();
  B.root.quaternion.setFromAxisAngle(_v1, D.ang);
  B.root.position.y = Math.sin(D.ang) * D.thick * (D.kneel ? 0.5 : 1);
  const f = sstep(0, 0.7, D.t);
  // legs: kneel slump or loose
  const kneel = D.kneel ? sstep(0, 0.42, D.t) : 0;
  const hipY = lerp(D.hip0, e.ri.hipY * 0.55, kneel);
  B.hips.position.y = hipY;
  B.hips.rotation.set(0, 0, 0);
  if (kneel > 0) {
    legIK(B.thL, B.knL, e.ri.footY - (hipY + e.ri.jointY), 0.42 * kneel, 0, e.ri.leg1, e.ri.leg2);
    legIK(B.thR, B.knR, e.ri.footY - (hipY + e.ri.jointY), 0.38 * kneel, 0, e.ri.leg1, e.ri.leg2);
    B.anL.rotation.x = B.anR.rotation.x = 0;
  } else {
    for (let s = 0; s < 2; s++) {
      const th = s ? B.thR : B.thL, kn = s ? B.knR : B.knL;
      th.rotation.x = lerp(th.rotation.x, D.leg[s][0], f * 0.2 + 0.02); th.rotation.z = lerp(th.rotation.z, (s ? 1 : -1) * D.leg[s][1], f * 0.2);
      kn.rotation.x = lerp(kn.rotation.x, -D.kneeB[s] * (D.ang > 1 ? 0.6 : 1), 0.08);
    }
  }
  B.spine.rotation.x = lerp(B.spine.rotation.x, D.spineX - (D.kneel ? 0.5 * kneel : 0), 0.1);
  B.spine.rotation.z = lerp(B.spine.rotation.z, 0, 0.1);
  B.head.rotation.x = lerp(B.head.rotation.x, D.headX + (D.kneel ? 0.5 : 0), 0.1);
  B.head.rotation.z = lerp(B.head.rotation.z, D.headZ, 0.08);
  for (let s = 0; s < 2; s++) {
    const sh = s ? B.shR : B.shL, el = s ? B.elR : B.elL;
    _e1.set(D.arm[s][0], D.arm[s][1], D.arm[s][2]); _q1.setFromEuler(_e1);
    sh.quaternion.copy(s ? D.q0.shR : D.q0.shL).slerp(_q1, f);
    _q2.setFromAxisAngle(XAX, D.elb[s]);
    el.quaternion.copy(s ? D.q0.elR : D.q0.elL).slerp(_q2, f);
  }
  // dropped weapon
  if (D.gun && !D.gun.on) {
    const g = B.gun, gv = D.gun.vel;
    gv.y -= 9.8 * dt;
    moveC(g.position, 0.1, gv.x * dt, gv.z * dt);
    g.position.y += gv.y * dt;
    g.rotateX(dt * 4); g.rotateZ(dt * 2);
    if (g.position.y <= 0.05) { g.position.y = 0.05; D.gun.on = true; }
  } else if (D.gun) B.gun.quaternion.slerp(D.gun.rest, 0.2);
  if (D.done && D.t > 3.2 && (!D.gun || D.gun.on)) e.settled = true;
  e.obj.rotation.y = e.yaw;
}
function animBoss(e, dt) {
  const B = e.bones, A = e.an, R = e.ri;
  A.t += dt; A.flinch *= Math.exp(-dt * 6); A.recoil *= Math.exp(-dt * 12);
  const sp = e.speedNow;
  const mv = clamp(sp / 0.8, 0, 1);
  if (sp > 0.05) A.ph = (A.ph + dt * sp / 2.6 * TAU) % TAU;
  let fwd = 1, side = 0;
  if (sp > 0.05) { const rel = angleDiff(e.yaw, e.moveYaw); fwd = Math.cos(rel); side = -Math.sin(rel); }
  const stag = A.stagger > 0 ? Math.sin(clamp(A.stagger / 1.3, 0, 1) * PI) : 0;
  const hipY = R.hipY - 0.06 * mv * (0.5 + 0.5 * Math.cos(2 * A.ph)) - stag * 0.25 - (e.alive ? 0 : 0);
  B.hips.position.y = hipY;
  B.hips.rotation.set(0, Math.sin(A.ph) * 0.08 * mv, Math.sin(A.ph) * 0.05 * mv);
  e.an.crouch = stag * 0.3;
  animLegs(e, dt, hipY, mv, 0, fwd, side, 0);
  // torso twist toward the minigun sweep
  const sweep = e.boss && e.boss.atk === 'minigun' && e.boss.sub === 1 ? e.boss.sweep : 0;
  B.spine.rotation.set(-0.06 - stag * 0.35 + Math.sin(A.t * 1.2) * 0.01 - A.flinch * 0.1, sweep * 0.9 - B.hips.rotation.y, 0);
  B.head.rotation.set(-stag * 0.3, -sweep * 0.5, 0);
  // minigun arm: forearm horizontal + aim pitch
  const lk = e.lastKnown;
  const pitch = clamp(Math.atan2(lk.y + 1.2 - 1.9, Math.max(1, Math.hypot(lk.x - e.pos.x, lk.z - e.pos.z))), -0.5, 0.4);
  const gunUp = 0.35 + 0.65 * clamp(A.spin + 0.35, 0, 1);
  B.shR.rotation.set(0.3 * gunUp, 0, 0.12);
  B.elR.rotation.set(gunUp * (PI / 2 - 0.3) + pitch * gunUp + A.recoil * 0.03, 0, -0.12);
  B.spin.rotation.y += dt * 30 * A.spin;
  const pod = A.podAim;
  B.shL.rotation.set(0.2 + 0.4 * pod, 0, -0.12 - 0.05 * pod);
  B.elL.rotation.set(0.35 + pod * (PI / 2 - 0.2) + pitch * pod + 0.3 * pod, 0, 0.1);
}
function animate(e, dt) {
  switch (e.kind) {
    case 'human': case 'civ': case 'ally':
      if (e.death) animHumanDeath(e, dt); else animHuman(e, dt);
      break;
    case 'boss':
      if (e.death) animBossDeath(e, dt); else animBoss(e, dt);
      break;
    case 'drone':
      if (e.alive) {
        const B = e.bones;
        for (let i = 0; i < 4; i++) B['r' + i].rotation.y += dt * (e.stunT > 0 ? 6 : 55) * (i % 2 ? 1 : -1);
        const sp = e.vel;
        const fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw);
        const f = sp.x * fx + sp.z * fz, s = sp.x * -fz + sp.z * fx;
        B.body.rotation.set(lerp(B.body.rotation.x, -f * 0.08, dt * 4), 0, lerp(B.body.rotation.z, -s * 0.08, dt * 4));
        B.body.position.y = Math.sin(G.time * 3 + e.uid) * 0.03;
        B.gun.rotation.x = e.canSee ? clamp(Math.atan2(1.2 - e.pos.y, Math.max(1, Math.hypot(e.lastKnown.x - e.pos.x, e.lastKnown.z - e.pos.z))), -1, 0.3) : 0;
      } else animDroneDeath(e, dt);
      break;
    default: break;
  }
  if (e.kind !== 'camera' && e.kind !== 'turret' && e.kind !== 'target') e.obj.rotation.y = e.yaw;
  if (e.flash > 0) { e.flash = Math.max(0, e.flash - dt * 6); if (e.mat) e.mat.userData.u.uFlash.value.setRGB(e.flash * 0.6, e.flash * 0.12, e.flash * 0.05); }
}
function animDroneDeath(e, dt) {
  const D = e.death; if (!D || D.done) return;
  D.vy -= 9.8 * dt;
  moveC(e.pos, 0.4, D.vx * dt, D.vz * dt);
  e.pos.y += D.vy * dt;
  e.yaw += D.spin * dt;
  const B = e.bones;
  B.body.rotation.x += dt * D.tx; B.body.rotation.z += dt * D.tz;
  for (let i = 0; i < 4; i++) B['r' + i].rotation.y += dt * 20 * Math.max(0, 1 - D.t);
  D.t += dt;
  if (e.pos.y <= 0.12) {
    e.pos.y = 0.12; D.done = true;
    B.body.rotation.x = clamp(B.body.rotation.x, -0.5, 0.5); B.body.rotation.z = rand(-0.4, 0.4);
    bus.emit('explosion', { pos: e.pos.clone(), radius: 2.5, damage: 25, by: D.by || 'player', source: e });
    e.settled = true;
  }
}
function animBossDeath(e, dt) {
  const D = e.death, B = e.bones;
  D.t += dt;
  while (D.booms.length && D.t >= D.booms[0]) {
    D.booms.shift();
    const p = e.pos.clone().add(new THREE.Vector3(rand(-0.8, 0.8), rand(1, 2.4), rand(-0.8, 0.8)));
    bus.emit('explosion', { pos: p, radius: 3, damage: 0, by: 'boss-death', source: e });
  }
  e.mat.userData.u.uEmit.value = Math.max(0.05, 1 - D.t * 0.4) * (Math.random() < 0.85 ? 1 : 0.2);
  const kneel = sstep(0.3, 1.4, D.t);
  const hipY = lerp(e.ri.hipY, e.ri.hipY * 0.56, kneel);
  B.hips.position.y = hipY;
  legIK(B.thL, B.knL, e.ri.footY - (hipY + e.ri.jointY), 0.55 * kneel, 0, e.ri.leg1, e.ri.leg2);
  legIK(B.thR, B.knR, e.ri.footY - (hipY + e.ri.jointY), 0.5 * kneel, 0, e.ri.leg1, e.ri.leg2);
  B.anL.rotation.x = B.anR.rotation.x = 0;
  if (D.t > 1.6 && !D.done) {
    D.av += 6 * Math.sin(Math.max(D.ang, 0.06)) * dt; D.ang += D.av * dt;
    if (D.ang >= D.max) { D.ang = D.max; if (D.av > 1) D.av = -D.av * 0.15; else { D.av = 0; D.done = true; } }
  }
  const rel = D.fallYaw - e.yaw; const lx = -Math.sin(rel), lz = -Math.cos(rel);
  B.root.quaternion.setFromAxisAngle(_v1.set(lz, 0, -lx).normalize(), D.ang);
  B.root.position.y = Math.sin(D.ang) * 0.35;
  B.spine.rotation.x = lerp(B.spine.rotation.x, -0.35, dt * 2);
  B.head.rotation.x = lerp(B.head.rotation.x, -0.5, dt * 2);
  B.elR.rotation.x = lerp(B.elR.rotation.x, 0.4, dt * 2); B.elL.rotation.x = lerp(B.elL.rotation.x, 0.4, dt * 2);
  B.spin.rotation.y += dt * 30 * Math.max(0, 1 - D.t);
  if (D.done && D.t > 4) { e.settled = true; e.mat.userData.u.uEmit.value = 0.05; }
}

// ───────────────────────────────────────────── hit volumes & raycast
function vol(e, i, part, kind, r) { let v = e.vol[i]; if (!v) { v = e.vol[i] = { part, kind, a: new THREE.Vector3(), b: new THREE.Vector3(), r, h: null, q: 0 }; } v.part = part; v.kind = kind; v.r = r; return v; }
function updateVolumes(e) {
  const B = e.bones;
  switch (e.kind) {
    case 'human': case 'civ': case 'ally': {
      const hv = e.type === 'heavy';
      let i = 0;
      const h = vol(e, i++, 'head', 's', hv ? 0.2 : 0.165); B.head.localToWorld(h.a.set(0, 0.16, 0));
      e.head.copy(h.a);
      const b = vol(e, i++, 'body', 'c', hv ? 0.27 : 0.215); B.hips.localToWorld(b.a.set(0, -0.02, 0)); B.spine.localToWorld(b.b.set(0, 0.4, 0));
      e.chest.copy(b.a).lerp(b.b, 0.65);
      for (const s of ['L', 'R']) {
        const ua = vol(e, i++, 'body', 'c', hv ? 0.09 : 0.075); ua.a.setFromMatrixPosition(B['sh' + s].matrixWorld); ua.b.setFromMatrixPosition(B['el' + s].matrixWorld);
        const la = vol(e, i++, 'body', 'c', 0.065); la.a.copy(ua.b); B['el' + s].localToWorld(la.b.set(0, -0.27, 0));
        const ul = vol(e, i++, 'legs', 'c', hv ? 0.13 : 0.11); ul.a.setFromMatrixPosition(B['th' + s].matrixWorld); ul.b.setFromMatrixPosition(B['kn' + s].matrixWorld);
        const ll = vol(e, i++, 'legs', 'c', hv ? 0.1 : 0.09); ll.a.copy(ul.b); ll.b.setFromMatrixPosition(B['an' + s].matrixWorld);
      }
      e.vol.length = i;
      e.bsC.setFromMatrixPosition(B.hips.matrixWorld); e.bsR = 1.35;
      break;
    }
    case 'boss': {
      let i = 0;
      const c = vol(e, i++, 'core', 's', 0.3); B.spine.localToWorld(c.a.set(0, 0.45, 0.5));
      const h = vol(e, i++, 'head', 's', 0.22); B.head.localToWorld(h.a.set(0, 0.22, 0)); e.head.copy(h.a);
      const b = vol(e, i++, 'body', 'c', 0.6); B.hips.localToWorld(b.a.set(0, 0, 0)); B.spine.localToWorld(b.b.set(0, 0.8, 0));
      e.chest.copy(b.a).lerp(b.b, 0.6);
      for (const s of ['L', 'R']) {
        const ua = vol(e, i++, 'body', 'c', 0.22); ua.a.setFromMatrixPosition(B['sh' + s].matrixWorld); ua.b.setFromMatrixPosition(B['el' + s].matrixWorld);
        const la = vol(e, i++, 'body', 'c', 0.22); la.a.copy(ua.b); B['el' + s].localToWorld(la.b.set(0, -0.7, 0));
        const ul = vol(e, i++, 'legs', 'c', 0.22); ul.a.setFromMatrixPosition(B['th' + s].matrixWorld); ul.b.setFromMatrixPosition(B['kn' + s].matrixWorld);
        const ll = vol(e, i++, 'legs', 'c', 0.2); ll.a.copy(ul.b); ll.b.setFromMatrixPosition(B['an' + s].matrixWorld);
      }
      e.vol.length = i;
      e.bsC.copy(e.pos).setY(e.pos.y + 1.3); e.bsR = 2.6;
      break;
    }
    case 'drone': {
      const v = vol(e, 0, 'body', 's', 0.42); v.a.setFromMatrixPosition(B.body.matrixWorld); e.vol.length = 1;
      e.chest.copy(v.a); e.head.copy(v.a); e.bsC.copy(v.a); e.bsR = 0.6;
      break;
    }
    case 'camera': {
      const v = vol(e, 0, 'body', 's', 0.24); B.tilt.localToWorld(v.a.set(0, 0, -0.08)); e.vol.length = 1;
      e.chest.copy(v.a); e.head.copy(v.a); e.bsC.copy(v.a); e.bsR = 0.5;
      break;
    }
    case 'turret': {
      const v = vol(e, 0, 'body', 's', 0.36); B.pitch.localToWorld(v.a.set(0, 0.02, -0.05));
      const l = vol(e, 1, 'legs', 'c', 0.18); l.a.setFromMatrixPosition(B.yaw.matrixWorld); l.b.copy(e.pos).setY(e.pos.y + (e.def.ceiling ? 0 : 0.25));
      e.vol.length = 2; e.chest.copy(v.a); e.head.copy(v.a); e.bsC.copy(v.a); e.bsR = 1.6;
      break;
    }
    case 'target': {
      const d = e.tdef; const vs = d.vols || [{ c: [0, d.cy, 0], h: d.half }];
      vs.forEach((s, i) => { const v = vol(e, i, 'body', 'b', 0); v.a.set(e.pos.x + s.c[0], e.pos.y + s.c[1], e.pos.z + s.c[2]); v.h = s.h; v.q = e.obj.rotation.y; });
      e.vol.length = vs.length;
      e.chest.set(e.pos.x, e.pos.y + d.cy, e.pos.z); e.head.copy(e.chest); e.bsC.copy(e.chest); e.bsR = d.bsR;
      break;
    }
  }
}
function raySphere(o, d, c, r) {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z, cc = ox * ox + oy * oy + oz * oz - r * r;
  const h = b * b - cc; if (h < 0) return -1;
  const s = Math.sqrt(h); const t = -b - s; return t >= 0 ? t : (-b + s >= 0 ? 0 : -1);
}
function rayCapsule(o, d, a, b, r) {
  const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z;
  const oax = o.x - a.x, oay = o.y - a.y, oaz = o.z - a.z;
  const baba = bax * bax + bay * bay + baz * baz, bard = bax * d.x + bay * d.y + baz * d.z, baoa = bax * oax + bay * oay + baz * oaz;
  const rdoa = d.x * oax + d.y * oay + d.z * oaz, oaoa = oax * oax + oay * oay + oaz * oaz;
  let best = -1;
  const A = baba - bard * bard;
  if (A > 1e-9) {
    const Bq = baba * rdoa - baoa * bard, Cq = baba * oaoa - baoa * baoa - r * r * baba;
    const h = Bq * Bq - A * Cq;
    if (h >= 0) { const t = (-Bq - Math.sqrt(h)) / A; const y = baoa + t * bard; if (t >= 0 && y > 0 && y < baba) best = t; }
  }
  const t1 = raySphere(o, d, a, r), t2 = raySphere(o, d, b, r);
  for (const t of [t1, t2]) if (t >= 0 && (best < 0 || t < best)) best = t;
  return best;
}
function rayBox(o, d, c, h, yaw) {
  const cs = Math.cos(-yaw), sn = Math.sin(-yaw);
  const px = o.x - c.x, pz = o.z - c.z;
  const lo = [px * cs + pz * sn, o.y - c.y, -px * sn + pz * cs];
  const ld = [d.x * cs + d.z * sn, d.y, -d.x * sn + d.z * cs];
  let tmin = -Infinity, tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ld[i]) < 1e-9) { if (lo[i] < -h[i] || lo[i] > h[i]) return -1; continue; }
    let t1 = (-h[i] - lo[i]) / ld[i], t2 = (h[i] - lo[i]) / ld[i];
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) return -1;
  }
  if (tmax < 0) return -1;
  return Math.max(0, tmin);
}
function raycast(origin, dir, maxDist = 1000) {
  if (!origin || !dir) return null;
  let best = null, bestT = maxDist;
  for (const e of list) {
    if (!e.vol.length) continue;
    if (!e.alive && !(e.death && !e.settled && e.death.t < 1.6 && e.kind !== 'target')) continue;
    if (raySphere(origin, dir, e.bsC, e.bsR) < 0) continue;
    for (const v of e.vol) {
      const t = v.kind === 's' ? raySphere(origin, dir, v.a, v.r) : v.kind === 'c' ? rayCapsule(origin, dir, v.a, v.b, v.r) : rayBox(origin, dir, v.a, v.h, v.q);
      if (t >= 0 && t < bestT) { bestT = t; best = { e, v }; }
    }
  }
  if (!best) return null;
  const point = origin.clone().addScaledVector(dir, bestT);
  const normal = best.v.kind === 's' ? point.clone().sub(best.v.a).normalize() : dir.clone().negate();
  return { dist: bestT, point, normal, enemy: best.e, part: best.v.part };
}

// ───────────────────────────────────────────── damage & death
function damage(e, amount, part = 'body', dir = null, opts = {}) {
  if (!e || !(amount > 0)) return;
  const by = opts.by || 'player';
  if (!e.alive) {
    if (e.death && !e.settled && e.kind !== 'target') { if (dir && e.death.av != null) e.death.av += 0.4; if (e.kind === 'human' || e.kind === 'civ' || e.kind === 'ally') bus.emit('blood', { point: (opts.point || e.chest).clone(), dir: dir ? dir.clone() : new THREE.Vector3(0, 0, 1) }); }
    return;
  }
  if (e.kind === 'target' && by === 'enemy' && !opts.explosive) return;
  if (e.kind === 'boss' && opts.source === e) return;
  let mult = 1;
  if (!opts.explosive) {
    if (part === 'head') mult = e.kind === 'boss' ? 1.5 : e.type === 'heavy' ? 2 : (e.kind === 'human' || e.kind === 'civ' || e.kind === 'ally') ? 3 : 1;
    else if (part === 'legs') mult = e.kind === 'boss' ? 0.7 : 0.6;
    else if (part === 'core') mult = 2;
    else if (e.type === 'heavy') mult = 0.85;
  }
  if (e.kind === 'ally' && by === 'player') mult *= 0.5;
  const dmg = amount * mult;
  e.hp -= dmg;
  e.lastHitBy = by;
  bus.emit('enemy:hit', { enemy: e, part, damage: dmg, by });
  const pt = opts.point || (part === 'head' ? e.head : e.chest);
  const fleshy = e.kind === 'human' || e.kind === 'civ' || e.kind === 'ally';
  if (fleshy) bus.emit('blood', { point: pt.clone(), dir: dir ? dir.clone() : new THREE.Vector3(0, 0, 1) });
  else if (!opts.explosive) bus.emit('hit', { point: pt.clone(), normal: dir ? dir.clone().negate() : new THREE.Vector3(0, 1, 0), surface: 'metal', by: 'enemy-body' });
  e.flash = Math.max(e.flash, e.kind === 'boss' ? 0.6 : 0.35);
  if (e.an && dir) {
    const c = Math.cos(e.yaw), s = Math.sin(e.yaw);
    e.an.flX = dir.x * c - dir.z * s; e.an.flZ = dir.x * s + dir.z * c;
    e.an.flinch = e.type === 'heavy' ? 0.5 : e.kind === 'boss' ? 0.3 : 1;
  }
  if (e.hp <= 0) { kill(e, { part, dir, by, explosive: !!opts.explosive, force: opts.force }); return; }
  // reactions
  if (e.state === 'asleep') e.state = 'idle';
  const P = PL();
  if (e.kind === 'civ') panicCiv(e, P ? P.pos : null);
  else if (e.kind === 'human' || e.kind === 'drone' || e.kind === 'turret') {
    let from = null;
    if (by === 'ally' && opts.src) { e.tgtEnt = opts.src; from = opts.src.pos; }
    else if (by === 'player' && P) from = P.pos;
    if (from) { becomeAlert(e, from, { seen: e.canSee }); if (e.kind === 'human') { e.tacticT = Math.min(e.tacticT, 0.3); } }
    if (e.kind === 'turret') { e.state = 'alert'; e.lastSeen = G.time; if (P) e.lastKnown.copy(P.pos); }
  } else if (e.kind === 'boss') bossDamaged(e);
}
function kill(e, info) {
  e.alive = false; e.hp = 0; e.state = 'dead'; e.killedBy = info.by;
  const headshot = info.part === 'head' && !info.explosive;
  if (info.by === 'player' && G.stats) {
    if (e.hostile && e.kind !== 'camera') { G.stats.kills = (G.stats.kills || 0) + 1; if (headshot && (e.kind === 'human' || e.kind === 'boss')) G.stats.headshots = (G.stats.headshots || 0) + 1; }
    if (e.kind === 'civ') G.stats.civilians = (G.stats.civilians || 0) + 1;
  }
  if (e.coverKey) e.coverKey = null;
  if (e.icon) e.icon.visible = false;
  if (e.laser) { e.laser.visible = false; e.dot.visible = false; }
  bus.emit('enemy:killed', { enemy: e, headshot, by: info.by });
  try {
    switch (e.kind) {
      case 'human': case 'civ': case 'ally': {
        startHumanDeath(e, info);
        e.mat.userData.u.uEmit.value = 0.25;
        if (e.kind === 'human' && e.wstat.drop && !e.summoned) {
          const chance = e.type === 'heavy' ? 0.7 : 0.45;
          if (Math.random() < chance && G.world && G.world.spawnPickup) {
            const n = Math.max(1, Math.round(e.wstat.drop * rand(0.6, 1.1)));
            const r = G.world.spawnPickup('ammo', e.weapon, n, e.pos.clone().add(new THREE.Vector3(rand(-0.4, 0.4), 0, rand(-0.4, 0.4))));
            if (r !== undefined && e.death.gun) { e.bones.gun.scale.setScalar(0.001); e.death.gun.on = true; }
          }
        }
        // nearby comrades hear the body drop if they were close
        for (const o of list) if (o.alive && o.kind === 'human' && o.state !== 'alert' && o.pos.distanceTo(e.pos) < 3.5) becomeSuspicious(o, e.pos, 'noise');
        break;
      }
      case 'drone': {
        const v = e.vel || new THREE.Vector3();
        e.death = { t: 0, vx: v.x * 0.6 + (info.dir ? info.dir.x * 2 : 0), vz: v.z * 0.6 + (info.dir ? info.dir.z * 2 : 0), vy: 0.5, spin: rand(-6, 6), tx: rand(-3, 3), tz: rand(-3, 3), by: info.by };
        e.mat.userData.u.uEmit.value = 0.1;
        bus.emit('hit', { point: e.pos.clone(), normal: new THREE.Vector3(0, 1, 0), surface: 'metal' });
        break;
      }
      case 'camera': case 'turret': {
        e.mat.userData.u.uEmit.value = 0.05;
        if (e.cone) e.cone.visible = false;
        const b = e.kind === 'camera' ? e.bones.tilt : e.bones.pitch;
        b.rotation.x = -0.7; b.rotation.z = rand(-0.4, 0.4);
        for (let i = 0; i < 3; i++) bus.emit('hit', { point: e.chest.clone().add(new THREE.Vector3(rand(-0.2, 0.2), rand(-0.1, 0.2), rand(-0.2, 0.2))), normal: new THREE.Vector3(0, 1, 0), surface: 'metal' });
        if (e.kind === 'turret') bus.emit('explosion', { pos: e.chest.clone(), radius: 1.5, damage: 0, by: info.by, source: e });
        e.settled = true;
        break;
      }
      case 'target': {
        e.mat.userData.u.uEmit.value = 0.0;
        e.mat.color.setRGB(0.28, 0.26, 0.25);
        e.mesh.rotation.z = rand(-0.12, 0.12); e.mesh.rotation.x = rand(-0.08, 0.08);
        for (let i = 0; i < 4; i++) bus.emit('hit', { point: e.chest.clone().add(new THREE.Vector3(rand(-0.4, 0.4), rand(-0.6, 0.6), rand(-0.4, 0.4))), normal: new THREE.Vector3(0, 1, 0), surface: 'metal' });
        if (e.model === 'fuel' || e.model === 'uplink') {
          const big = e.model === 'uplink';
          setTimeout(() => { try { bus.emit('explosion', { pos: e.chest.clone(), radius: big ? 7 : 6, damage: big ? 140 : 120, by: info.by, source: e }); } catch (err) { /* ignore */ } }, 120);
        } else bus.emit('explosion', { pos: e.chest.clone(), radius: 1.2, damage: 0, by: info.by, source: e });
        e.settled = true;
        break;
      }
      case 'boss': {
        bus.emit('boss', null);
        const B = e.bones;
        e.death = { t: 0, booms: [0.15, 0.6, 1.1, 1.55, 2.4], ang: 0.04, av: 0.3, max: PI / 2 - 0.15, done: false, fallYaw: e.yaw + rand(-0.3, 0.3) };
        const free = clearance(e.pos, e.death.fallYaw, 3);
        if (free < 2.8) { e.death.fallYaw += PI; const f2 = clearance(e.pos, e.death.fallYaw, 3); if (f2 < 2.8) e.death.max = Math.asin(clamp((Math.max(free, f2) - 0.5) / 2.4, 0.1, 1)); }
        B.spin.rotation.y = 0;
        for (const o of list) if (o.summoned && o.alive) damage(o, 999, 'body', null, { by: info.by, explosive: true });
        break;
      }
    }
  } catch (err) { console.error('[enemies.kill]', err); }
}

// ───────────────────────────────────────────── bus listeners
function onShot(d) {
  if (!d || !d.pos || !Number.isFinite(d.pos.x) || !Number.isFinite(d.pos.z)) return;
  const fromEnemy = d.by === 'enemy';
  const radius = fromEnemy ? 25 : d.weapon === 'knife' ? 2 : d.silenced ? 6 : 30;
  for (const e of list) {
    if (!e.alive || e === d.enemy) continue;
    const dd = e.pos.distanceTo(d.pos);
    if (dd > radius) continue;
    if (e.kind === 'civ') { if (!d.silenced || dd < 4) panicCiv(e, d.pos); continue; }
    if (e.kind === 'ally') continue;
    if (e.kind !== 'human' && e.kind !== 'drone') continue;
    if (fromEnemy) { if (e.state !== 'alert') becomeSuspicious(e, d.pos, 'combat'); continue; }
    if (e.state === 'asleep') e.state = 'idle';
    if (e.state === 'alert') { if (!e.canSee && G.time - e.lastSeen > 1) { e.lastKnown.copy(d.pos).setY(0); e.lastSeen = Math.max(e.lastSeen, G.time - 2); } continue; }
    if (!d.silenced && dd < 14) becomeAlert(e, d.pos, { seen: false });
    else { becomeSuspicious(e, d.pos, 'shot'); e.aware = Math.max(e.aware, 0.65); }
  }
}
function onNoise(d) {
  if (!d || !d.pos || !(d.radius > 0) || !Number.isFinite(d.pos.x) || !Number.isFinite(d.pos.z)) return;
  for (const e of list) {
    if (!e.alive || (e.kind !== 'human' && e.kind !== 'drone') || e.state === 'asleep') continue;
    const dd = e.pos.distanceTo(d.pos); if (dd > d.radius) continue;
    if (d.by === 'enemy' && e.state === 'alert') continue;
    if (e.state === 'alert') { if (!e.canSee && d.by !== 'civilian') { e.lastKnown.copy(d.pos).setY(0); } continue; }
    becomeSuspicious(e, d.pos, d.by === 'civilian' ? 'scream' : 'noise');
  }
}
function onHitSound(d) {
  if (!d || !d.point || d.by) return; // only player bullet impacts
  for (const e of list) {
    if (!e.alive || e.kind !== 'human' || e.state === 'asleep' || e.state === 'alert') continue;
    if (e.pos.distanceTo(d.point) < 3.5) { const P = PL(); becomeSuspicious(e, P ? P.pos : d.point, 'impact'); }
  }
}
function onExplosion(d) {
  if (!d || !d.pos) return;
  const R = d.radius || 4, dmg = d.damage || 0;
  for (const e of list) {
    if (!e.alive || e === d.source) continue;
    const c = e.kind === 'target' ? e.chest : e.kind === 'drone' || e.kind === 'camera' ? e.pos : _v1.set(e.pos.x, e.pos.y + (e.kind === 'boss' ? 1.4 : 0.9), e.pos.z);
    const dd = c.distanceTo(d.pos);
    if (dmg > 0 && dd < R + (e.kind === 'boss' ? 1 : 0.3)) {
      const f = clamp(1 - dd / (R + 0.3), 0, 1);
      let amt = dmg * (0.25 + 0.75 * f);
      if (e.kind !== 'target' && !los(_v2.copy(d.pos).setY(Math.max(d.pos.y, 0.3)), c)) amt *= 0.3;
      if (e.kind === 'boss' && d.by !== 'player') continue;
      const away = new THREE.Vector3(c.x - d.pos.x, 0, c.z - d.pos.z); if (away.lengthSq() < 1e-4) away.set(rand(-1, 1), 0, rand(-1, 1)); away.normalize();
      damage(e, amt, 'body', away, { by: d.by || 'player', explosive: true, force: f, point: c.clone() });
      if (!e.alive) continue;
    }
    if (d.by === 'boss-death') continue;
    if (dd < Math.max(R * 5, 22)) {
      if (e.kind === 'civ') panicCiv(e, d.pos);
      else if (e.kind === 'human' || e.kind === 'drone') {
        if (e.state === 'asleep') e.state = 'idle';
        if (e.state !== 'alert') { if (d.by === 'player') { const P = PL(); becomeAlert(e, P ? P.pos : d.pos, { seen: false }); } else becomeSuspicious(e, d.pos, 'explosion'); }
      }
    }
  }
}
function onEmp(d) {
  if (!d || !d.pos) return;
  const R = d.radius || 8;
  for (const e of list) {
    if (!e.alive) continue;
    const dd = (e.chest.lengthSq() ? e.chest : e.pos).distanceTo(d.pos); if (dd > R) continue;
    if (e.kind === 'drone') damage(e, 9999, 'body', new THREE.Vector3(0, -1, 0), { by: d.by || 'player', explosive: true, force: 0.2 });
    else if (e.kind === 'camera' || e.kind === 'turret') { e.stunT = 6; bus.emit('hit', { point: e.chest.clone(), normal: new THREE.Vector3(0, 1, 0), surface: 'metal' }); }
    else if (e.kind === 'boss') { e.an.stagger = Math.max(e.an.stagger, 1.5); }
  }
}
function onAlarmExt(d) {
  if (selfEmit || !d) return;
  if (d.on && !alarmOn) { alarmOn = true; lastSighting = G.time; reinfT = 12; }
  else if (d.on === false && alarmOn) alarmOn = false;
}

// ───────────────────────────────────────────── reinforcements
function spawnReinforcements() {
  if (extraSpawned >= 8 || !walkCells.length) return;
  const P = PL(); if (!playerAlive(P)) return;
  const pe = playerEye(P, new THREE.Vector3());
  const cands = [];
  for (const [c, r] of walkCells) {
    const p = cellCenter(c, r);
    const d = Math.hypot(p.x - P.pos.x, p.z - P.pos.z);
    if (d < 20 || d > 60) continue;
    cands.push({ p, d });
  }
  cands.sort((a, b) => a.d - b.d);
  let made = 0;
  // prefer cells with no line of sight to the player at all; only in open arenas fall back to cells well
  // behind the player's view direction (so nobody materialises on screen)
  const pool = cands.slice(0, 40).sort(() => Math.random() - 0.5);
  for (const c of pool) {
    c.hidden = !los(pe, _v1.set(c.p.x, 1.2, c.p.z)) && !los(pe, _v1.set(c.p.x, 0.4, c.p.z));
    c.behind = Math.abs(angleDiff(P.yaw || 0, yawFromDir(c.p.x - P.pos.x, c.p.z - P.pos.z))) > 110 * D2R;
  }
  pool.sort((a, b) => (b.hidden - a.hidden));
  for (const c of pool) {
    if (made >= 2 || extraSpawned >= 8) break;
    if (!walkable(...cellOf(c.p.x, c.p.z))) continue;
    if (!c.hidden && !c.behind) continue;
    if (list.some((o) => o.alive && o.pos.distanceTo(c.p) < 1.5)) continue;
    const heavyChance = (G.missionIndex || 0) >= 3 ? 0.25 : 0.08;
    const e = enemies.spawnOne({ type: Math.random() < heavyChance ? 'heavy' : 'guard', pos: c.p.clone(), facing: yawFromDir(P.pos.x - c.p.x, P.pos.z - c.p.z) / D2R, id: `reinf_${uid + 1}` });
    if (e) { e.reinforcement = true; e.barked = true; becomeAlert(e, P.pos, { seen: false }); e.tactic = 'advance'; e.tacticT = 6; goTo(e, P.pos); made++; extraSpawned++; }
  }
  if (made) bus.emit('enemy:reinforcements', { count: made });
}

// ───────────────────────────────────────────── main update
function updateEnemy(e, dt, P) {
  if (e.settled) return;
  if (!e.alive) { animate(e, dt); e.obj.updateMatrixWorld(true); if (e.death && e.death.t < 1.7) updateVolumes(e); return; }
  const far = P ? Math.hypot(P.pos.x - e.pos.x, P.pos.z - e.pos.z) : 0;
  // staggered perception
  e.tick -= dt; e.tickAcc += dt;
  if (e.tick <= 0) {
    const tdt = e.tickAcc; e.tickAcc = 0;
    e.tick = (far > 45 && e.state !== 'alert' ? 0.4 : 0.1) + Math.random() * 0.03;
    switch (e.kind) {
      case 'human': perceiveHuman(e, tdt); break;
      case 'drone': perceiveDrone(e); break;
      case 'turret': perceiveTurret(e); break;
      case 'boss': perceiveBoss(e); break;
      case 'ally': perceiveAlly(e); break;
      case 'civ': { e.seePlayer = !!(P && playerAlive(P) && visibility(e, P, { half: 70 }) > 0); if (e.seePlayer && G.weapons && P.pos.distanceTo(e.pos) < 9 && e.state === 'idle') e.state = 'handsup'; break; }
      default: break;
    }
  }
  // far & unaware: think at a reduced rate
  if (far > 60 && e.state !== 'alert' && (frame + e.uid) % 4 !== 0) { e.skipDt = (e.skipDt || 0) + dt; return; }
  const ddt = dt + (e.skipDt || 0); e.skipDt = 0;
  e.mvAcc = 0;
  switch (e.kind) {
    case 'human': brainHuman(e, ddt); break;
    case 'civ': brainCiv(e, ddt); break;
    case 'ally': brainAlly(e, ddt); break;
    case 'drone': brainDrone(e, ddt); break;
    case 'camera': brainCamera(e, ddt); break;
    case 'turret': brainTurret(e, ddt); break;
    case 'boss': brainBoss(e, ddt); break;
    default: break;
  }
  const sp = e.mvAcc / Math.max(ddt, 1e-4);
  e.speedNow = lerp(e.speedNow, sp, clamp(ddt * 10, 0, 1));
  if (e.iconT > 0 && e.icon) {
    e.iconT -= ddt;
    if (e.iconT <= 0 || (e.iconCh === '?' && !(e.state === 'suspicious' || e.state === 'search'))) { e.icon.visible = false; e.iconT = 0; }
    else if (e.icon.visible) e.icon.position.y = (e.type === 'heavy' ? 2.3 : 2.2) - e.an.crouch * 0.45 + Math.sin(G.time * 4) * 0.03;
  }
  if (e.state === 'asleep' && e.icon && e.iconCh !== 'z') showIcon(e, 'z', 1e9);
  if (e.state !== 'asleep' && e.iconCh === 'z' && e.icon) { e.icon.visible = false; e.iconCh = ''; }
  if (e.state === 'asleep' && e.icon) { e.icon.position.y = 2.0 + Math.sin(G.time * 1.5) * 0.08; e.icon.material.opacity = 1; }
  animate(e, ddt);
  e.obj.updateMatrixWorld(true);
  updateVolumes(e);
  if (e.laser) updateLaser(e, ddt);
}
function separate(P) {
  const n = list.length;
  for (let i = 0; i < n; i++) {
    const a = list[i]; if (!a.alive || a.kind === 'camera' || a.kind === 'turret' || a.kind === 'target') continue;
    for (let j = i + 1; j < n; j++) {
      const b = list[j]; if (!b.alive || b.kind === 'camera' || b.kind === 'turret' || b.kind === 'target') continue;
      if ((a.kind === 'drone') !== (b.kind === 'drone')) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz, min = a.radius + b.radius;
      if (d2 > min * min || d2 < 1e-8) continue;
      const d = Math.sqrt(d2), push = (min - d) * 0.5;
      moveC(a.pos, a.radius, -dx / d * push, -dz / d * push);
      moveC(b.pos, b.radius, dx / d * push, dz / d * push);
    }
    if (P && a.kind !== 'drone') {
      const dx = a.pos.x - P.pos.x, dz = a.pos.z - P.pos.z, d2 = dx * dx + dz * dz, min = a.radius + 0.35;
      if (d2 < min * min && d2 > 1e-8) { const d = Math.sqrt(d2); moveC(a.pos, a.radius, dx / d * (min - d), dz / d * (min - d)); }
    }
  }
}

export const enemies = {
  list,
  get alarm() { return alarmOn; },
  init() {
    G.enemies = enemies;
    bus.on('shot', onShot); bus.on('noise', onNoise); bus.on('explosion', onExplosion); bus.on('emp', onEmp); bus.on('alarm', onAlarmExt); bus.on('hit', onHitSound);
    try { initVisualShared(); } catch (err) { console.error('[enemies.init]', err); }
  },
  spawn(level) {
    enemies.clear();
    theme = (level && level.theme) || 'neon';
    ensureRoot();
    if (root && !root.parent && G.scene) G.scene.add(root);
    walkCells = [];
    const m = level && level.map;
    if (m) for (let r = 0; r < m.length; r++) for (let c = 0; c < m[r].length; c++) if (WALKCH.has(m[r][c]) && m[r][c] !== 'D') walkCells.push([c, r]);
    for (const def of (level && level.enemies) || []) enemies.spawnOne(def);
  },
  spawnOne(def = {}) {
    try {
      ensureRoot();
      if (root && !root.parent && G.scene) G.scene.add(root);
      if (def.minDifficulty != null && def.minDifficulty > (G.difficulty ?? 1)) return null;
      const type = TYPES[def.type] ? def.type : 'guard';
      const e = makeEnemy(type, def);
      list.push(e);
      return e;
    } catch (err) { console.error('[enemies.spawnOne]', err, def); return null; }
  },
  clear() {
    if (list.some((e) => e.kind === 'boss' && e.alive && e.boss && e.boss.engaged)) bus.emit('boss', null);
    for (const e of list) {
      try { e.mat && e.mat.dispose(); e.coneMat && e.coneMat.dispose(); e.cone && e.cone.geometry.dispose(); e.mesh && e.mesh.skeleton && e.mesh.skeleton.dispose(); } catch (err) { /* ignore */ }
    }
    list.length = 0;
    projectiles.length = 0;
    if (root) { root.removeFromParent(); root = null; }
    if (alarmOn) endAlarm();
    alarmOn = false; lastSighting = -1e9; extraSpawned = 0; reinfT = 0;
  },
  update(dt) {
    if (!list.length && !projectiles.length && !alarmOn) return;
    frame++; pathBudget = 3; coverBudget = 1;
    const P = PL();
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      try { updateEnemy(e, dt, P); }
      catch (err) { if (errCount++ < 10) console.error('[enemies.update]', e.type, e.id, err); }
    }
    try { separate(P); } catch (err) { /* ignore */ }
    try { updateProjectiles(dt); } catch (err) { if (errCount++ < 10) console.error('[enemies.projectiles]', err); }
    if (alarmOn) {
      if (G.time - lastSighting > 60) endAlarm();
      else if (G.state === 'playing') { reinfT -= dt; if (reinfT <= 0) { reinfT = 18; try { spawnReinforcements(); } catch (err) { console.error('[enemies.reinforce]', err); } } }
    }
  },
  raycast,
  damage,
  raiseAlarm(src) { raiseAlarm(src); },
  endAlarm,
  aliveCount(fn) {
    let n = 0;
    for (const e of list) if (e.alive && (fn ? fn(e) : (e.hostile && e.kind !== 'camera'))) n++;
    return n;
  },
  byId(id) { return list.find((e) => e.id === id) || null; },
  alertAll(pos) { for (const e of list) if (e.alive && e.hostile) becomeAlert(e, pos || (PL() ? PL().pos : e.pos), { seen: false }); },
  nearest(pos, maxDist = 50, fn) {
    let best = null, bd = maxDist;
    for (const e of list) { if (!e.alive || (fn ? !fn(e) : !e.hostile)) continue; const d = e.pos.distanceTo(pos); if (d < bd) { bd = d; best = e; } }
    return best;
  },
  setFollowing(e, on = true) { if (e) e.following = !!on; },
  _debug() { return { reinfT, walkCells: walkCells.length, extraSpawned, lastSighting, alarmOn, projectiles: projectiles.length }; },
};
