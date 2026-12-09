// KILLSWITCH weapons — defs, hitscan, recoil, grenades, procedural viewmodels. PLAYER agent.
// API per CONTRACT.md plus extras read by UI/others:
//   weapons.spread (radians, current cone half-angle → crosshair size), weapons.aiming (bool), weapons.adsT (0..1),
//   weapons.reloading (bool), weapons.reloadProgress (0..1), weapons.scoped (bool), weapons.zoomLevel (number),
//   weapons.grenades / weapons.pulses, weapons.mag / weapons.reserve (current), weapons.lookScale (player uses),
//   weapons.punch {x,y,z} (camera kick, player adds), weapons.wants(kind,id), weapons.idleUpdate(dt).
// Events: weapon:changed {id,name,short,kind,mag,reserve,magSize}, ammo {mag,reserve,magSize,grenades,pulses,weapon},
//   zoom {on, level, scope:true, weapon} (only the scoped Kestrel triggers the overlay), shot, hit, explosion, emp, noise.
import { THREE, G, bus, clamp, lerp, rand } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ============================================================================================ definitions
export const WEAPONS = {
  knife: {
    id: 'knife', name: 'Talon Combat Knife', short: 'TALON', kind: 'melee', damage: 65, backstab: 4, range: 2.1,
    rpm: 120, auto: false, mag: 0, reserveMax: 0, suppressed: true, moveMul: 1.05,
  },
  whisper: {
    id: 'whisper', name: 'Whisper SD-9', short: 'WHISPER', kind: 'pistol', damage: 34, pellets: 1, rpm: 420, auto: false,
    mag: 12, reserveMax: 120, reload: 1.35, reloadEmpty: 1.6, spreadHip: 0.024, spreadAds: 0.0025, bloom: 0.010, bloomMax: 0.03,
    recoil: { up: 0.016, side: 0.005, punch: 0.026, kick: [0.035, 0.2] }, range: [18, 45], minMul: 0.6, maxDist: 150,
    zoom: 1.25, suppressed: true, tracer: 0, moveMul: 1, adsTime: 0.15, style: 'mag', slide: true,
  },
  vespa: {
    id: 'vespa', name: 'Vespa MP-26', short: 'VESPA', kind: 'smg', damage: 20, pellets: 1, rpm: 880, auto: true,
    mag: 32, reserveMax: 288, reload: 1.9, reloadEmpty: 2.25, spreadHip: 0.034, spreadAds: 0.010, bloom: 0.003, bloomMax: 0.03,
    recoil: { up: 0.0065, side: 0.0055, punch: 0.008, kick: [0.014, 0.05], pattern: [0, 0.4, -0.3, 0.6, -0.5, 0.2, 0.7, -0.6, 0.3, -0.2] },
    range: [12, 32], minMul: 0.5, maxDist: 150, zoom: 1.3, suppressed: false, tracer: 0.5, moveMul: 1.0, adsTime: 0.16, style: 'mag',
  },
  sentinel: {
    id: 'sentinel', name: 'Sentinel AR-7', short: 'SENTINEL', kind: 'rifle', damage: 31, pellets: 1, rpm: 640, auto: true,
    mag: 30, reserveMax: 240, reload: 2.1, reloadEmpty: 2.6, spreadHip: 0.03, spreadAds: 0.0032, bloom: 0.0035, bloomMax: 0.028,
    recoil: { up: 0.0105, side: 0.0045, punch: 0.012, kick: [0.018, 0.06], pattern: [0, 0.2, 0.5, 0.3, -0.2, -0.6, -0.4, 0.1, 0.6, 0.8, 0.3, -0.5] },
    range: [35, 90], minMul: 0.65, maxDist: 220, zoom: 2.0, suppressed: false, tracer: 0.65, moveMul: 0.95, adsTime: 0.21, style: 'mag',
  },
  mauler: {
    id: 'mauler', name: 'Mauler 12 Pump', short: 'MAULER', kind: 'shotgun', damage: 16, pellets: 9, rpm: 70, auto: false,
    mag: 6, reserveMax: 48, reloadShell: 0.48, spreadHip: 0.078, spreadAds: 0.056, bloom: 0, bloomMax: 0,
    recoil: { up: 0.05, side: 0.012, punch: 0.075, kick: [0.06, 0.32] }, range: [6, 22], minMul: 0.2, maxDist: 60,
    zoom: 1.18, suppressed: false, tracer: 0.35, moveMul: 0.95, adsTime: 0.2, style: 'shell', pump: true,
  },
  kestrel: {
    id: 'kestrel', name: 'Kestrel SR-11', short: 'KESTREL', kind: 'sniper', damage: 150, pellets: 1, rpm: 44, auto: false,
    mag: 5, reserveMax: 40, reload: 2.6, reloadEmpty: 3.0, spreadHip: 0.075, spreadAds: 0.0, bloom: 0, bloomMax: 0,
    recoil: { up: 0.035, side: 0.008, punch: 0.06, kick: [0.05, 0.25] }, range: [80, 300], minMul: 0.8, maxDist: 400,
    zoom: 4, zoomLevels: [4, 8], scope: true, suppressed: true, tracer: 0, moveMul: 0.9, adsTime: 0.3, style: 'mag', bolt: true,
  },
  hammer: {
    id: 'hammer', name: 'Hammer LMG-9', short: 'HAMMER', kind: 'lmg', damage: 34, pellets: 1, rpm: 600, auto: true,
    mag: 60, reserveMax: 360, reload: 3.6, reloadEmpty: 4.0, spreadHip: 0.046, spreadAds: 0.009, bloom: 0.0035, bloomMax: 0.035,
    recoil: { up: 0.0115, side: 0.006, punch: 0.014, kick: [0.022, 0.07], pattern: [0, -0.3, 0.4, -0.5, 0.6, -0.2, 0.3] },
    range: [30, 80], minMul: 0.6, maxDist: 220, zoom: 1.6, suppressed: false, tracer: 0.5, moveMul: 0.84, adsTime: 0.32, style: 'mag',
  },
  frag: { id: 'frag', name: 'Frag Grenade', short: 'FRAG', kind: 'throwable', damage: 150, radius: 6, fuse: 3.0, max: 6 },
  pulse: { id: 'pulse', name: 'Pulse EMP Charge', short: 'PULSE', kind: 'throwable', damage: 0, radius: 8, fuse: 1.8, max: 4 },
};
const ORDER = ['whisper', 'vespa', 'sentinel', 'mauler', 'kestrel', 'hammer', 'knife'];
const isGun = (id) => WEAPONS[id] && WEAPONS[id].kind !== 'melee' && WEAPONS[id].kind !== 'throwable';

// ============================================================================================ helpers
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const easeOut = (t) => 1 - (1 - t) * (1 - t) * (1 - t);
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q1 = new THREE.Quaternion();
const _m1 = new THREE.Matrix4(), _e1 = new THREE.Euler(), _s1 = new THREE.Vector3();
const isReal = (fn, n = 1) => typeof fn === 'function' && fn.length >= n; // stubs are zero-arity

class Spring {
  constructor(k = 220, c = 21) { this.k = k; this.c = c; this.x = 0; this.v = 0; }
  step(dt) { const a = -this.k * this.x - this.c * this.v; this.v += a * dt; this.x += this.v * dt; return this.x; }
}

// ---------------------------------------------------------------------- matcap materials (consistent studio look)
function matcapTex(o) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = o.shade; x.fillRect(0, 0, 128, 128);
  x.save(); x.beginPath(); x.arc(64, 64, 64, 0, Math.PI * 2); x.clip();
  let g = x.createRadialGradient(46, 38, 4, 64, 64, 70);
  g.addColorStop(0, o.lit); g.addColorStop(0.55, o.base); g.addColorStop(1, o.shade);
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  if (o.band) { // studio horizon reflection for metals
    g = x.createLinearGradient(0, 22, 0, 50);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, `rgba(220,230,255,${o.band})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 22, 128, 28);
  }
  if (o.rim) { // cool rim from lower right
    g = x.createRadialGradient(64, 64, 46, 64, 64, 64);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, o.rim);
    x.globalAlpha = o.rimA ?? 0.6; x.fillStyle = g;
    x.beginPath(); x.moveTo(128, 30); x.lineTo(128, 128); x.lineTo(20, 128); x.closePath(); x.fill();
    x.globalAlpha = 1;
  }
  if (o.spec) {
    g = x.createRadialGradient(42, 34, 0, 42, 34, o.specR || 18);
    g.addColorStop(0, `rgba(255,255,255,${o.spec})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  }
  x.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const MC_DEFS = {
  metal: { base: '#3a414c', lit: '#a3afc0', shade: '#11141a', spec: 0.85, specR: 14, band: 0.35, rim: 'rgba(120,170,255,.9)', rimA: 0.45 },
  steel: { base: '#6a7380', lit: '#e4ebf4', shade: '#20242b', spec: 1, specR: 16, band: 0.55, rim: 'rgba(160,200,255,1)', rimA: 0.5 },
  poly: { base: '#272a30', lit: '#6b737f', shade: '#0b0c0f', spec: 0.25, specR: 26, rim: 'rgba(110,140,190,.8)', rimA: 0.35 },
  tan: { base: '#8a7552', lit: '#dcc59c', shade: '#30261a', spec: 0.22, specR: 26, rim: 'rgba(255,220,170,.7)', rimA: 0.3 },
  olive: { base: '#4a5337', lit: '#9aa57a', shade: '#171a10', spec: 0.2, specR: 26, rim: 'rgba(190,210,160,.6)', rimA: 0.3 },
  glove: { base: '#33373e', lit: '#848d99', shade: '#0e0f12', spec: 0.15, specR: 30, rim: 'rgba(140,165,210,.7)', rimA: 0.4 },
  sleeve: { base: '#283447', lit: '#6a7fa2', shade: '#0b0f16', spec: 0.05, specR: 34, rim: 'rgba(110,140,200,.6)', rimA: 0.35 },
  dark: { base: '#0b0c0e', lit: '#24272c', shade: '#030304', spec: 0.1 },
  brass: { base: '#8a6a2a', lit: '#f3d98a', shade: '#2e220c', spec: 1, specR: 14, band: 0.4 },
  red: { base: '#8a1d17', lit: '#ef7a6a', shade: '#2a0705', spec: 0.5, specR: 16 },
  glass: { base: '#0d2236', lit: '#4c86b8', shade: '#02070d', spec: 1, specR: 10, band: 0.6 },
};
let MAT = null, WMAT = null, TEX = null;
function vmHack(m) {
  m.onBeforeCompile = (sh) => {
    // squash the viewmodel into the front 2% of the depth range: always on top of the world, still self-occluding
    sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tgl_Position.z = gl_Position.z * 0.02 - gl_Position.w * 0.98;');
  };
  m.customProgramCacheKey = () => 'ks-viewmodel';
  return m;
}
function buildMaterials() {
  if (MAT) return;
  TEX = {}; MAT = {}; WMAT = {};
  for (const k in MC_DEFS) TEX[k] = matcapTex(MC_DEFS[k]);
  for (const k in MC_DEFS) {
    MAT[k] = vmHack(new THREE.MeshMatcapMaterial({ matcap: TEX[k], fog: false }));
    WMAT[k] = new THREE.MeshMatcapMaterial({ matcap: TEX[k] });
  }
  MAT.glass.transparent = true; MAT.glass.opacity = 0.42; MAT.glass.depthWrite = false;
  const glow = (c) => vmHack(new THREE.MeshBasicMaterial({ color: c, fog: false, toneMapped: false }));
  MAT.gGreen = glow(0x7dff8c); MAT.gRed = glow(0xff3a2a); MAT.gBlue = glow(0x4fd2ff); MAT.gAmber = glow(0xffb340);
  MAT.lens = vmHack(new THREE.MeshBasicMaterial({ color: 0x5aa0d0, transparent: true, opacity: 0.16, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  WMAT.gRed = new THREE.MeshBasicMaterial({ color: 0xff3020, toneMapped: false });
  WMAT.gBlue = new THREE.MeshBasicMaterial({ color: 0x40d0ff, toneMapped: false });
  // muzzle flash sprite
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.translate(64, 64);
  for (let i = 0; i < 7; i++) {
    x.rotate((Math.PI * 2) / 7 + (i % 2) * 0.2);
    const g = x.createLinearGradient(0, 0, 0, -60);
    g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(0.4, 'rgba(255,170,60,.75)'); g.addColorStop(1, 'rgba(255,90,20,0)');
    x.fillStyle = g; x.beginPath(); x.moveTo(-7, 0); x.lineTo(0, -(40 + (i % 3) * 9)); x.lineTo(7, 0); x.fill();
  }
  const rg = x.createRadialGradient(0, 0, 0, 0, 0, 34);
  rg.addColorStop(0, 'rgba(255,255,240,1)'); rg.addColorStop(0.35, 'rgba(255,200,110,.9)'); rg.addColorStop(1, 'rgba(255,110,30,0)');
  x.fillStyle = rg; x.beginPath(); x.arc(0, 0, 34, 0, 7); x.fill();
  TEX.flash = new THREE.CanvasTexture(c); TEX.flash.colorSpace = THREE.SRGBColorSpace;
  MAT.flash = vmHack(new THREE.MeshBasicMaterial({ map: TEX.flash, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide, toneMapped: false }));
}

// ---------------------------------------------------------------------- geometry kit (merge per part per material)
function flipWinding(g) {
  for (const name of ['position', 'normal']) {
    const a = g.attributes[name]; if (!a) continue;
    const arr = a.array;
    for (let i = 0; i < arr.length; i += 9) for (let k = 0; k < 3; k++) { const t = arr[i + 3 + k]; arr[i + 3 + k] = arr[i + 6 + k]; arr[i + 6 + k] = t; }
    a.needsUpdate = true;
  }
}
function mat4(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}
class Kit {
  constructor() { this.parts = new Map(); this.stack = [new THREE.Matrix4()]; }
  get m() { return this.stack[this.stack.length - 1]; }
  push(x, y, z, rx, ry, rz, sx, sy, sz) { this.stack.push(this.m.clone().multiply(mat4(x, y, z, rx, ry, rz, sx, sy, sz))); return this; }
  pop() { this.stack.pop(); return this; }
  addM(part, mat, geo, local) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone(); geo.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const M = this.m.clone().multiply(local);
    g.applyMatrix4(M);
    if (M.determinant() < 0) flipWinding(g);
    if (!this.parts.has(part)) this.parts.set(part, new Map());
    const pm = this.parts.get(part);
    if (!pm.has(mat)) pm.set(mat, []);
    pm.get(mat).push(g);
  }
  add(part, mat, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) { this.addM(part, mat, geo, mat4(x, y, z, rx, ry, rz, sx, sy, sz)); }
  box(part, mat, w, h, d, x, y, z, rx, ry, rz) { this.add(part, mat, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz); }
  // cylinder along Z (barrels, tubes). rF = radius at front (−Z), rB = radius at back (+Z)
  cz(part, mat, rF, rB, len, x, y, z, seg = 14) { this.add(part, mat, new THREE.CylinderGeometry(rB, rF, len, seg), x, y, z, Math.PI / 2, 0, 0); }
  cy(part, mat, r1, r2, len, x, y, z, seg = 12, rx = 0, ry = 0, rz = 0) { this.add(part, mat, new THREE.CylinderGeometry(r1, r2, len, seg), x, y, z, rx, ry, rz); }
  cx(part, mat, r, len, x, y, z, seg = 12) { this.add(part, mat, new THREE.CylinderGeometry(r, r, len, seg), x, y, z, 0, 0, Math.PI / 2); }
  sph(part, mat, r, x, y, z, sx = 1, sy = 1, sz = 1, seg = 12) { this.add(part, mat, new THREE.SphereGeometry(r, seg, Math.max(6, seg * 0.66 | 0)), x, y, z, 0, 0, 0, sx, sy, sz); }
  ring(part, mat, R, r, x, y, z, rx = 0, ry = 0, rz = 0, seg = 24) { this.add(part, mat, new THREE.TorusGeometry(R, r, 6, seg), x, y, z, rx, ry, rz); }
  limb(part, mat, a, b, ra, rb, seg = 10) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const d = B.clone().sub(A); const L = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    const M = new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    this.addM(part, mat, new THREE.CylinderGeometry(rb, ra, L, seg), M);
  }
  // build into groups; pivots: {part:[x,y,z]} → group placed at pivot, geometry re-centred
  build(root, pivots = {}) {
    const groups = {};
    for (const [part, pm] of this.parts) {
      const grp = new THREE.Group(); grp.name = part;
      const pv = pivots[part];
      if (pv) grp.position.set(pv[0], pv[1], pv[2]);
      for (const [mat, list] of pm) {
        let geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
        if (!geo) { console.warn('[weapons] merge failed', part); continue; }
        if (list.length > 1) list.forEach((g) => g.dispose());
        if (pv) geo.translate(-pv[0], -pv[1], -pv[2]);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false; mesh.renderOrder = mat.transparent ? 12 : 10;
        grp.add(mesh);
      }
      groups[part] = grp;
      root.add(grp);
    }
    return groups;
  }
}

// ---------------------------------------------------------------------- hands
// Gripping right hand. Held object's axis = local Y through origin (pistol grip ≈ 32×46 mm).
function gripHand(k, part, o = {}) {
  const M = MAT, gl = M.glove;
  const fingers = o.fingers || 3;
  k.box(part, gl, 0.026, 0.088, 0.072, 0.029, -0.03, 0.004);                 // palm / back of hand on right side
  k.box(part, gl, 0.05, 0.075, 0.026, 0.011, -0.036, 0.036);                 // heel behind back strap
  k.box(part, gl, 0.042, 0.024, 0.034, 0.012, 0.006, 0.028, 0.35, 0, 0);    // web over the beavertail
  const ys = fingers === 4 ? [-0.006, -0.028, -0.05, -0.071] : [-0.03, -0.052, -0.072];
  ys.forEach((y, i) => {
    const w = i === ys.length - 1 ? 0.016 : 0.019;
    k.box(part, gl, 0.052, w, 0.021, 0.006, y, -0.034);
    k.box(part, gl, 0.017, w * 0.92, 0.032, -0.023, y, -0.015);
    k.box(part, M.poly, 0.006, w * 0.7, 0.016, 0.034, y, -0.034);            // knuckle pads
  });
  k.box(part, M.poly, 0.007, 0.064, 0.052, 0.043, -0.04, -0.008);            // hard knuckle guard
  k.box(part, gl, 0.019, 0.02, 0.064, -0.025, 0.012, -0.014, 0, 0.12, 0);   // thumb along left side
  if (o.trigger !== false) {
    k.box(part, gl, 0.017, 0.017, 0.036, 0.024, 0.0, -0.028);              // index finger → trigger
    k.box(part, gl, 0.028, 0.015, 0.015, 0.01, -0.004, -0.05, 0, 0, 0.25);
  }
  k.box(part, gl, 0.054, 0.052, 0.064, 0.018, -0.068, 0.06, 0.48, 0, 0);    // cuff
  k.box(part, M.gBlue, 0.004, 0.012, 0.022, 0.046, -0.06, 0.062, 0.48, 0, 0); // LANTERN wrist tag LED
  k.limb(part, M.sleeve, [0.02, -0.082, 0.078], [0.075, -0.36, 0.36], 0.037, 0.052);
  k.limb(part, M.sleeve, [0.018, -0.09, 0.08], [0.04, -0.13, 0.13], 0.041, 0.043, 8); // sleeve cuff ridge
}
// Support (left) hand under a handguard whose axis runs along Z; hw/hh = half width/height of the handguard.
function supportHand(k, part, hw, hh, o = {}) {
  const M = MAT, gl = M.glove;
  k.box(part, gl, 0.036, 0.026, 0.088, -0.01, -(hh + 0.013), 0.004);        // palm under
  for (const z of [-0.034, -0.012, 0.01, 0.031]) {
    k.box(part, gl, hw * 1.7, 0.017, 0.019, hw * 0.25, -(hh + 0.007), z);
    k.box(part, gl, 0.017, hh * 1.25, 0.019, hw + 0.008, -hh * 0.38, z);
    k.box(part, M.poly, 0.006, 0.012, 0.014, hw + 0.017, -hh * 0.38, z);
  }
  k.box(part, gl, 0.02, 0.019, 0.074, -(hw + 0.009), hh * 0.3, -0.02, 0, -0.05, 0); // thumb on top-left
  k.box(part, gl, 0.024, hh * 1.6, 0.084, -(hw + 0.012), -hh * 0.45, 0.006);      // back of hand
  k.box(part, M.poly, 0.007, hh * 1.1, 0.06, -(hw + 0.026), -hh * 0.45, 0.0);
  k.box(part, gl, 0.056, 0.054, 0.066, -(hw * 0.5 + 0.022), -(hh + 0.036), 0.062, 0.32, 0, 0);
  k.box(part, M.gBlue, 0.004, 0.012, 0.022, -(hw * 0.5 + 0.051), -(hh + 0.03), 0.064, 0.32, 0, 0);
  k.limb(part, M.sleeve, [-(hw * 0.5 + 0.026), -(hh + 0.052), 0.08], o.elbow || [-0.17, -0.31, 0.37], 0.037, 0.052);
}
function picatinny(k, part, mat, y, z0, z1, w = 0.022) {
  const len = z0 - z1;
  k.box(part, mat, w, 0.007, len, 0, y, (z0 + z1) / 2);
  for (let z = z0 - 0.006; z > z1 + 0.004; z -= 0.0105) k.box(part, mat, w + 0.004, 0.0045, 0.0052, 0, y + 0.005, z);
}
function reflexSight(k, part, y, z, red = true) {
  const M = MAT;
  k.box(part, M.metal, 0.03, 0.012, 0.05, 0, y + 0.006, z);
  k.box(part, M.metal, 0.005, 0.036, 0.026, 0.017, y + 0.03, z - 0.008);
  k.box(part, M.metal, 0.005, 0.036, 0.026, -0.017, y + 0.03, z - 0.008);
  k.box(part, M.metal, 0.039, 0.006, 0.026, 0, y + 0.05, z - 0.008);
  k.box(part, M.lens, 0.03, 0.034, 0.0015, 0, y + 0.03, z - 0.016);
  k.box(part, red ? M.gRed : M.gGreen, 0.0028, 0.0028, 0.001, 0, y + 0.03, z - 0.0145);
  k.box(part, M.metal, 0.012, 0.01, 0.014, 0.022, y + 0.012, z + 0.008); // brightness knob
  return y + 0.03; // sight line
}

// ---------------------------------------------------------------------- weapon models
// Model space: origin at top of grip, barrel toward −Z, +Y up. Units metres.
const BUILD = {
  whisper(k) {
    const M = MAT;
    k.box('gun', M.poly, 0.03, 0.028, 0.165, 0, 0.002, -0.055);
    for (const z of [-0.09, -0.104, -0.118]) k.box('gun', M.poly, 0.031, 0.006, 0.008, 0, -0.014, z);
    k.push(0, -0.005, 0.008, -0.24, 0, 0);
    k.box('gun', M.poly, 0.03, 0.106, 0.046, 0, -0.053, 0);
    for (let y = -0.03; y > -0.1; y -= 0.012) k.box('gun', M.dark, 0.0315, 0.004, 0.034, 0, y, -0.001);
    k.pop();
    k.box('gun', M.poly, 0.009, 0.007, 0.05, 0, -0.03, -0.042);
    k.box('gun', M.poly, 0.009, 0.03, 0.008, 0, -0.016, -0.066);
    k.box('gun', M.steel, 0.006, 0.02, 0.006, 0, -0.016, -0.032, 0.25, 0, 0);
    // magazine (part) along the raked grip
    k.push(0, -0.005, 0.008, -0.24, 0, 0);
    k.box('mag', M.metal, 0.024, 0.1, 0.034, 0, -0.055, 0);
    k.box('mag', M.poly, 0.033, 0.012, 0.05, 0, -0.112, 0.002);
    k.pop();
    // slide (part)
    k.box('slide', M.metal, 0.032, 0.03, 0.18, 0, 0.031, -0.058);
    k.box('slide', M.metal, 0.028, 0.022, 0.014, 0, 0.028, -0.154);
    for (let i = 0; i < 6; i++) k.box('slide', M.dark, 0.0335, 0.02, 0.0028, 0, 0.031, 0.024 - i * 0.0065);
    k.box('slide', M.dark, 0.008, 0.004, 0.034, 0.008, 0.0465, -0.042);
    k.box('slide', M.metal, 0.03, 0.013, 0.01, 0, 0.052, 0.022);
    k.box('slide', M.dark, 0.008, 0.008, 0.012, 0, 0.056, 0.022);
    k.box('slide', M.gGreen, 0.0035, 0.0035, 0.002, 0.009, 0.0535, 0.0272);
    k.box('slide', M.gGreen, 0.0035, 0.0035, 0.002, -0.009, 0.0535, 0.0272);
    k.box('slide', M.metal, 0.006, 0.016, 0.008, 0, 0.051, -0.142);
    k.box('slide', M.gGreen, 0.0035, 0.0035, 0.002, 0, 0.0545, -0.1375);
    // barrel + suppressor
    k.cz('gun', M.steel, 0.0068, 0.0068, 0.024, 0, 0.022, -0.16);
    k.cz('gun', M.metal, 0.0168, 0.0168, 0.15, 0, 0.022, -0.245, 16);
    for (const z of [-0.185, -0.196, -0.296]) k.cz('gun', M.dark, 0.0174, 0.0174, 0.0035, 0, 0.022, z, 16);
    k.cz('gun', M.steel, 0.0162, 0.0168, 0.008, 0, 0.022, -0.323, 16);
    k.cz('gun', M.dark, 0.005, 0.005, 0.002, 0, 0.022, -0.3275, 8);
    // hands
    k.push(0, -0.005, 0.008, -0.24, 0, 0); gripHand(k, 'gun'); k.pop();
    k.push(-0.024, -0.016, 0.0, -0.2, 0.25, 0, -1, 1, 1); gripHand(k, 'lhand', { trigger: false, fingers: 3 }); k.pop();
    return { muzzle: [0, 0.022, -0.33], eject: [0.016, 0.046, -0.04], magDir: [0, -0.97, 0.24], magBase: [0, -0.115, 0.035], lhAnchor: [-0.024, -0.016, 0.0], lhGrab: [-0.012, 0.075, 0.0] };
  },

  vespa(k) {
    const M = MAT;
    k.box('gun', M.metal, 0.044, 0.05, 0.26, 0, 0.03, -0.08);
    k.box('gun', M.poly, 0.04, 0.034, 0.2, 0, -0.01, -0.06);
    k.box('gun', M.dark, 0.0035, 0.016, 0.05, 0.0215, 0.035, -0.05);
    k.box('gun', M.metal, 0.012, 0.012, 0.02, -0.028, 0.038, -0.15);
    picatinny(k, 'gun', M.metal, 0.058, 0.03, -0.2);
    const sy = reflexSight(k, 'gun', 0.062, -0.035);
    k.box('gun', M.metal, 0.048, 0.042, 0.12, 0, 0.022, -0.27);
    for (const z of [-0.24, -0.27, -0.3]) { k.box('gun', M.dark, 0.05, 0.009, 0.018, 0, 0.026, z); }
    k.box('gun', M.poly, 0.05, 0.012, 0.1, 0, -0.004, -0.275);
    k.cz('gun', M.steel, 0.009, 0.009, 0.04, 0, 0.02, -0.35);
    k.box('gun', M.metal, 0.03, 0.03, 0.04, 0, 0.02, -0.385);
    for (const z of [-0.376, -0.39]) k.box('gun', M.dark, 0.032, 0.006, 0.006, 0, 0.03, z);
    k.box('gun', M.poly, 0.026, 0.09, 0.032, 0, -0.054, -0.262, 0.08, 0, 0);       // foregrip
    k.box('gun', M.poly, 0.046, 0.04, 0.064, 0, -0.035, -0.12);                    // magwell
    k.push(0, -0.004, 0.012, -0.22, 0, 0);
    k.box('gun', M.poly, 0.03, 0.1, 0.044, 0, -0.053, 0);
    for (let y = -0.03; y > -0.1; y -= 0.013) k.box('gun', M.dark, 0.0315, 0.004, 0.032, 0, y, -0.001);
    k.pop();
    k.box('gun', M.poly, 0.009, 0.007, 0.046, 0, -0.03, -0.04);
    k.box('gun', M.steel, 0.006, 0.02, 0.006, 0, -0.016, -0.03, 0.25, 0, 0);
    k.box('gun', M.metal, 0.022, 0.032, 0.11, 0, 0.022, 0.1);                      // folded stock
    k.box('gun', M.poly, 0.034, 0.075, 0.022, 0, -0.005, 0.16);
    k.box('mag', M.poly, 0.028, 0.17, 0.042, 0, -0.105, -0.122, 0.1, 0, 0);
    k.box('mag', M.metal, 0.033, 0.012, 0.05, 0, -0.19, -0.131, 0.1, 0, 0);
    for (let y = -0.06; y > -0.17; y -= 0.025) k.box('mag', M.dark, 0.0295, 0.004, 0.03, 0, y, -0.12 - (y + 0.1) * 0.1, 0.1, 0, 0);
    k.push(0, -0.004, 0.012, -0.22, 0, 0); gripHand(k, 'gun'); k.pop();
    k.push(0, -0.01, -0.262, 0.08, 0, 0, -1, 1, 1); gripHand(k, 'lhand', { trigger: false, fingers: 4 }); k.pop();
    return { muzzle: [0, 0.02, -0.41], eject: [0.024, 0.036, -0.05], magDir: [0, -0.995, -0.1], sightY: sy, magBase: [0, -0.19, -0.13], lhAnchor: [0, -0.01, -0.262], lhGrab: [-0.01, 0.075, 0.0] };
  },

  sentinel(k) {
    const M = MAT;
    k.box('gun', M.metal, 0.04, 0.05, 0.24, 0, 0.035, -0.06);
    k.box('gun', M.metal, 0.036, 0.036, 0.17, 0, -0.008, -0.04);
    k.box('gun', M.metal, 0.04, 0.05, 0.07, 0, -0.035, -0.108);
    k.box('gun', M.dark, 0.003, 0.016, 0.05, 0.0205, 0.04, -0.045);
    k.box('bolt', M.steel, 0.003, 0.012, 0.044, 0.0195, 0.04, -0.045);
    k.cx('gun', M.metal, 0.007, 0.024, 0.022, 0.045, 0.02, 10);
    k.box('gun', M.metal, 0.05, 0.008, 0.012, 0, 0.058, 0.055);
    picatinny(k, 'gun', M.metal, 0.064, 0.06, -0.43);
    k.box('gun', M.tan, 0.052, 0.052, 0.26, 0, 0.03, -0.31);
    for (const z of [-0.23, -0.28, -0.33, -0.38]) { k.box('gun', M.dark, 0.054, 0.009, 0.03, 0, 0.022, z); k.box('gun', M.dark, 0.022, 0.054, 0.03, 0, 0.03, z); }
    k.cz('gun', M.steel, 0.009, 0.009, 0.1, 0, 0.03, -0.49);
    k.box('gun', M.metal, 0.024, 0.024, 0.02, 0, 0.03, -0.47);
    k.cz('gun', M.metal, 0.013, 0.013, 0.05, 0, 0.03, -0.555);
    for (const z of [-0.545, -0.56]) k.box('gun', M.dark, 0.028, 0.006, 0.007, 0, 0.03, z);
    // 2× prism optic: hollow tube so you can look through it
    const oy = 0.112;
    k.box('gun', M.metal, 0.03, 0.022, 0.07, 0, 0.078, -0.06);
    k.box('gun', M.metal, 0.048, 0.006, 0.095, 0, oy + 0.024, -0.06);
    k.box('gun', M.metal, 0.048, 0.006, 0.095, 0, oy - 0.024, -0.06);
    k.box('gun', M.metal, 0.006, 0.054, 0.095, 0.021, oy, -0.06);
    k.box('gun', M.metal, 0.006, 0.054, 0.095, -0.021, oy, -0.06);
    k.box('gun', M.metal, 0.054, 0.012, 0.03, 0, oy + 0.03, -0.11);               // sun hood
    k.box('gun', M.metal, 0.012, 0.014, 0.02, 0, oy + 0.031, -0.05);              // turret
    k.box('gun', M.metal, 0.012, 0.014, 0.02, 0.028, oy, -0.05);
    k.box('gun', M.lens, 0.036, 0.042, 0.0015, 0, oy, -0.105);
    k.ring('gun', M.gRed, 0.0045, 0.0007, 0, oy, -0.07, 0, 0, 0, 20);
    k.box('gun', M.gRed, 0.0016, 0.0016, 0.001, 0, oy, -0.07);
    k.box('gun', M.gRed, 0.0009, 0.006, 0.001, 0, oy - 0.0085, -0.07);
    // grip, trigger, stock
    k.push(0, -0.006, 0.03, -0.3, 0, 0);
    k.box('gun', M.tan, 0.03, 0.1, 0.044, 0, -0.053, 0);
    for (let y = -0.03; y > -0.1; y -= 0.013) k.box('gun', M.dark, 0.0315, 0.004, 0.032, 0, y, -0.001);
    k.pop();
    k.box('gun', M.metal, 0.009, 0.007, 0.05, 0, -0.03, -0.02);
    k.box('gun', M.steel, 0.006, 0.02, 0.006, 0, -0.016, -0.012, 0.25, 0, 0);
    k.cz('gun', M.metal, 0.014, 0.014, 0.08, 0, 0.03, 0.1);
    k.box('gun', M.tan, 0.036, 0.05, 0.06, 0, 0.012, 0.15);
    // curved magazine
    k.box('mag', M.metal, 0.026, 0.09, 0.062, 0, -0.085, -0.11, 0.06, 0, 0);
    k.box('mag', M.metal, 0.026, 0.085, 0.06, 0, -0.165, -0.13, 0.32, 0, 0);
    k.box('mag', M.dark, 0.0275, 0.004, 0.05, 0, -0.1, -0.112, 0.06, 0, 0);
    k.box('mag', M.dark, 0.0275, 0.004, 0.05, 0, -0.15, -0.124, 0.32, 0, 0);
    k.box('mag', M.poly, 0.032, 0.014, 0.068, 0, -0.208, -0.146, 0.32, 0, 0);
    k.push(0, -0.006, 0.03, -0.3, 0, 0); gripHand(k, 'gun'); k.pop();
    k.push(0, 0.03, -0.33); supportHand(k, 'lhand', 0.026, 0.026); k.pop();
    return { muzzle: [0, 0.03, -0.585], eject: [0.022, 0.04, -0.045], magDir: [0, -0.98, -0.18], sightY: oy, magBase: [0, -0.21, -0.146], lhAnchor: [0, 0.03, -0.33] };
  },

  mauler(k) {
    const M = MAT;
    k.box('gun', M.metal, 0.042, 0.056, 0.2, 0, 0.03, -0.06);
    k.box('gun', M.dark, 0.003, 0.02, 0.06, 0.0215, 0.035, -0.06);
    k.cz('gun', M.metal, 0.012, 0.012, 0.46, 0, 0.046, -0.39, 14);
    k.cz('gun', M.dark, 0.008, 0.008, 0.002, 0, 0.046, -0.621, 10);
    k.cz('gun', M.metal, 0.0105, 0.0105, 0.4, 0, 0.012, -0.36, 12);
    k.cz('gun', M.steel, 0.0115, 0.0115, 0.012, 0, 0.012, -0.565, 12);
    k.box('gun', M.metal, 0.016, 0.034, 0.012, 0, 0.03, -0.55);
    k.box('gun', M.dark, 0.006, 0.006, 0.4, 0, 0.06, -0.4);
    // sights: ghost ring + glowing front post
    k.ring('gun', M.metal, 0.0085, 0.0022, 0, 0.068, -0.0, 0, 0, 0, 18);
    k.box('gun', M.metal, 0.004, 0.012, 0.006, 0.0115, 0.064, 0);
    k.box('gun', M.metal, 0.004, 0.012, 0.006, -0.0115, 0.064, 0);
    k.box('gun', M.metal, 0.005, 0.014, 0.008, 0, 0.061, -0.6);
    k.box('gun', M.gAmber, 0.0035, 0.0035, 0.002, 0, 0.068, -0.596);
    // side saddle with shells (left side, faces camera at hip)
    k.box('gun', M.poly, 0.006, 0.034, 0.075, -0.024, 0.03, -0.075);
    for (let i = 0; i < 4; i++) {
      const z = -0.05 - i * 0.017;
      k.cy('gun', M.red, 0.0085, 0.0085, 0.026, -0.03, 0.036, z, 10);
      k.cy('gun', M.brass, 0.009, 0.009, 0.01, -0.03, 0.018, z, 10);
    }
    // pump (part)
    k.box('pump', M.poly, 0.05, 0.044, 0.15, 0, 0.012, -0.32);
    for (let i = 0; i < 7; i++) k.box('pump', M.dark, 0.052, 0.034, 0.006, 0, 0.012, -0.26 - i * 0.019);
    // grip & stock
    k.push(0, -0.002, 0.045, -0.36, 0, 0);
    k.box('gun', M.poly, 0.03, 0.1, 0.046, 0, -0.053, 0);
    for (let y = -0.03; y > -0.1; y -= 0.013) k.box('gun', M.dark, 0.0315, 0.004, 0.034, 0, y, -0.001);
    k.pop();
    k.box('gun', M.metal, 0.009, 0.007, 0.05, 0, -0.024, -0.004);
    k.box('gun', M.steel, 0.006, 0.02, 0.006, 0, -0.012, 0.004, 0.25, 0, 0);
    k.box('gun', M.poly, 0.036, 0.05, 0.14, 0, 0.012, 0.13, -0.08, 0, 0);
    k.box('gun', M.dark, 0.04, 0.09, 0.022, 0, -0.005, 0.2, -0.08, 0, 0);
    // shell held during reload (part)
    k.cz('shell', M.red, 0.0088, 0.0088, 0.05, 0, 0, -0.005, 10);
    k.cz('shell', M.brass, 0.0092, 0.0092, 0.012, 0, 0, 0.025, 10);
    k.push(0, -0.002, 0.045, -0.36, 0, 0); gripHand(k, 'gun'); k.pop();
    k.push(0, 0.012, -0.32); supportHand(k, 'lhand', 0.025, 0.022); k.pop();
    return { muzzle: [0, 0.046, -0.625], eject: [0.024, 0.036, -0.06], sightY: 0.068, lhAnchor: [0, 0.012, -0.32] };
  },

  kestrel(k) {
    const M = MAT;
    k.cz('gun', M.metal, 0.019, 0.019, 0.21, 0, 0.03, -0.055, 16);
    k.box('gun', M.dark, 0.004, 0.016, 0.05, 0.018, 0.036, -0.03);
    k.box('gun', M.olive, 0.046, 0.05, 0.3, 0, -0.002, -0.07);
    k.box('gun', M.olive, 0.05, 0.052, 0.27, 0, 0.012, -0.35);
    for (const z of [-0.27, -0.31, -0.35, -0.39, -0.43]) k.box('gun', M.dark, 0.052, 0.01, 0.024, 0, 0.012, z);
    k.cz('gun', M.metal, 0.011, 0.012, 0.47, 0, 0.03, -0.395, 12);
    for (let z = -0.25; z > -0.6; z -= 0.05) k.cz('gun', M.dark, 0.0118, 0.0118, 0.004, 0, 0.03, z, 12);
    k.cz('gun', M.metal, 0.021, 0.021, 0.2, 0, 0.03, -0.72, 18);
    for (const z of [-0.64, -0.655, -0.8]) k.cz('gun', M.dark, 0.0215, 0.0215, 0.004, 0, 0.03, z, 18);
    k.cz('gun', M.steel, 0.0205, 0.021, 0.008, 0, 0.03, -0.823, 18);
    // bipod (folded)
    k.box('gun', M.steel, 0.007, 0.007, 0.17, 0.013, -0.024, -0.4); k.box('gun', M.steel, 0.007, 0.007, 0.17, -0.013, -0.024, -0.4);
    k.box('gun', M.metal, 0.034, 0.012, 0.02, 0, -0.02, -0.47);
    // scope
    const sy = 0.092;
    k.box('gun', M.metal, 0.03, 0.04, 0.016, 0, 0.066, -0.0); k.box('gun', M.metal, 0.03, 0.04, 0.016, 0, 0.066, -0.13);
    k.cz('gun', M.metal, 0.016, 0.016, 0.24, 0, sy, -0.07, 16);
    k.cz('gun', M.metal, 0.027, 0.016, 0.07, 0, sy, -0.225, 18);
    k.cz('gun', M.metal, 0.028, 0.028, 0.02, 0, sy, -0.27, 18);
    k.cz('gun', M.glass, 0.025, 0.025, 0.003, 0, sy, -0.281, 18);
    k.cz('gun', M.metal, 0.02, 0.017, 0.07, 0, sy, 0.085, 16);
    k.cz('gun', M.poly, 0.021, 0.021, 0.02, 0, sy, 0.11, 16);
    k.cz('gun', M.glass, 0.018, 0.018, 0.003, 0, sy, 0.121, 16);
    k.cy('gun', M.metal, 0.011, 0.011, 0.024, 0, sy + 0.026, -0.07, 12);
    k.cx('gun', M.metal, 0.011, 0.024, 0.026, sy, -0.07, 12);
    k.cx('gun', M.poly, 0.009, 0.016, -0.023, sy, -0.07, 10);
    k.box('gun', M.gRed, 0.003, 0.003, 0.003, -0.032, sy, -0.07);
    // bolt (part, pivots on bore axis)
    k.cz('bolt', M.steel, 0.012, 0.012, 0.05, 0, 0.03, 0.065, 12);
    k.box('bolt', M.steel, 0.042, 0.007, 0.008, 0.024, 0.03, 0.05);
    k.sph('bolt', M.poly, 0.011, 0.048, 0.024, 0.05, 1, 1, 1.15, 10);
    // grip, stock, trigger
    k.push(0, -0.01, 0.07, -0.26, 0, 0);
    k.box('gun', M.olive, 0.032, 0.1, 0.046, 0, -0.053, 0);
    k.pop();
    k.box('gun', M.metal, 0.009, 0.007, 0.05, 0, -0.035, 0.02);
    k.box('gun', M.steel, 0.006, 0.02, 0.006, 0, -0.022, 0.03, 0.25, 0, 0);
    k.box('gun', M.olive, 0.034, 0.045, 0.12, 0, 0.012, 0.15);
    k.box('gun', M.olive, 0.03, 0.022, 0.1, 0, -0.045, 0.17);
    k.box('gun', M.dark, 0.04, 0.11, 0.022, 0, -0.01, 0.22);
    k.box('mag', M.metal, 0.032, 0.072, 0.072, 0, -0.06, -0.085);
    k.box('mag', M.poly, 0.036, 0.012, 0.078, 0, -0.1, -0.085);
    k.push(0, -0.01, 0.07, -0.26, 0, 0); gripHand(k, 'gun'); k.pop();
    k.push(0, 0.012, -0.36); supportHand(k, 'lhand', 0.025, 0.026); k.pop();
    return { muzzle: [0, 0.03, -0.83], eject: [0.02, 0.04, -0.03], magDir: [0, -1, 0], sightY: sy, pivots: { bolt: [0, 0.03, 0.06] }, magBase: [0, -0.105, -0.085], lhAnchor: [0, 0.012, -0.36] };
  },

  hammer(k) {
    const M = MAT;
    k.box('gun', M.metal, 0.058, 0.08, 0.3, 0, 0.03, -0.06);
    k.box('gun', M.metal, 0.062, 0.02, 0.17, 0, 0.078, -0.03);
    k.box('gun', M.dark, 0.064, 0.004, 0.17, 0, 0.068, -0.03);
    picatinny(k, 'gun', M.metal, 0.09, 0.04, -0.12);
    const sy = reflexSight(k, 'gun', 0.094, -0.04, false);
    k.box('gun', M.metal, 0.054, 0.056, 0.32, 0, 0.03, -0.37);
    for (let z = -0.24; z > -0.5; z -= 0.032) for (const y of [0.016, 0.044]) k.box('gun', M.dark, 0.056, 0.011, 0.014, 0, y, z);
    k.cz('gun', M.steel, 0.013, 0.013, 0.15, 0, 0.03, -0.6);
    k.cz('gun', M.metal, 0.018, 0.018, 0.06, 0, 0.03, -0.7);
    for (const z of [-0.69, -0.71]) k.box('gun', M.dark, 0.038, 0.006, 0.009, 0, 0.03, z);
    k.box('gun', M.poly, 0.016, 0.03, 0.11, -0.04, 0.05, -0.38);                 // side carry handle
    k.box('gun', M.steel, 0.008, 0.008, 0.2, 0.018, -0.006, -0.42); k.box('gun', M.steel, 0.008, 0.008, 0.2, -0.018, -0.006, -0.42);
    k.box('gun', M.metal, 0.044, 0.012, 0.024, 0, -0.004, -0.52);
    // belt from box into receiver (left side)
    for (let i = 0; i < 4; i++) { k.cy('gun', M.brass, 0.0055, 0.0055, 0.03, -0.036, -0.005 + i * 0.012, -0.08, 8, 0, 0, Math.PI / 2 - 0.4); }
    k.box('mag', M.olive, 0.075, 0.105, 0.1, 0, -0.065, -0.1);
    k.box('mag', M.dark, 0.077, 0.008, 0.102, 0, -0.04, -0.1);
    k.box('mag', M.metal, 0.03, 0.01, 0.07, -0.02, -0.12, -0.1);
    k.push(0, -0.012, 0.06, -0.26, 0, 0);
    k.box('gun', M.poly, 0.032, 0.1, 0.046, 0, -0.053, 0);
    for (let y = -0.03; y > -0.1; y -= 0.013) k.box('gun', M.dark, 0.0335, 0.004, 0.034, 0, y, -0.001);
    k.pop();
    k.box('gun', M.metal, 0.009, 0.007, 0.05, 0, -0.035, 0.01);
    k.box('gun', M.steel, 0.006, 0.02, 0.006, 0, -0.022, 0.02, 0.25, 0, 0);
    k.box('gun', M.poly, 0.05, 0.07, 0.13, 0, 0.01, 0.15);
    k.box('gun', M.dark, 0.054, 0.11, 0.022, 0, -0.005, 0.22);
    k.push(0, -0.012, 0.06, -0.26, 0, 0); gripHand(k, 'gun'); k.pop();
    k.push(0, 0.03, -0.36); supportHand(k, 'lhand', 0.027, 0.028); k.pop();
    return { muzzle: [0, 0.03, -0.735], eject: [0.03, 0.04, -0.05], magDir: [0, -1, 0], sightY: sy, magBase: [0, -0.12, -0.1], lhAnchor: [0, 0.03, -0.36] };
  },

  knife(k) {
    const M = MAT;
    // handle along grip axis Y, blade continues to +Y
    k.cy('gun', M.poly, 0.0125, 0.0135, 0.1, 0, -0.03, 0, 10);
    for (let y = -0.07; y < 0.01; y += 0.012) k.cy('gun', M.dark, 0.0138, 0.0138, 0.004, 0, y, 0, 10);
    k.cy('gun', M.metal, 0.012, 0.015, 0.014, 0, -0.087, 0, 10);
    k.box('gun', M.metal, 0.012, 0.009, 0.056, 0, 0.024, 0);
    const sh = new THREE.Shape();
    sh.moveTo(0, -0.014); sh.lineTo(0.13, -0.013); sh.quadraticCurveTo(0.19, -0.007, 0.205, 0.01);
    sh.lineTo(0.145, 0.016); sh.lineTo(0.03, 0.016); sh.lineTo(0.022, 0.011); sh.lineTo(0, 0.015); sh.closePath();
    const blade = new THREE.ExtrudeGeometry(sh, { depth: 0.003, bevelEnabled: true, bevelThickness: 0.0012, bevelSize: 0.0016, bevelSegments: 1, curveSegments: 6 });
    blade.translate(0, 0, -0.0015);
    k.add('gun', M.steel, blade, 0, 0.026, 0, 0, Math.PI / 2, Math.PI / 2);
    k.box('gun', M.dark, 0.0047, 0.085, 0.003, 0, 0.1, 0.003);
    gripHand(k, 'gun', { trigger: false, fingers: 4 });
    return { muzzle: [0, 0.2, 0], eject: [0, 0, 0] };
  },
};
const VM = {
  //        hip position              ads Z     hip rotation (rx, ry, rz)
  whisper: { hip: [0.15, -0.165, -0.44], adsZ: -0.46, rot: [0.04, 0.13, 0.03] },
  vespa: { hip: [0.165, -0.185, -0.47], adsZ: -0.36, rot: [0.04, 0.11, 0.03] },
  sentinel: { hip: [0.165, -0.19, -0.47], adsZ: -0.27, rot: [0.04, 0.11, 0.03] },
  mauler: { hip: [0.165, -0.19, -0.47], adsZ: -0.40, rot: [0.04, 0.11, 0.03] },
  kestrel: { hip: [0.175, -0.2, -0.49], adsZ: -0.3, rot: [0.04, 0.1, 0.03] },
  hammer: { hip: [0.18, -0.21, -0.5], adsZ: -0.36, rot: [0.04, 0.11, 0.03] },
  knife: { hip: [0.2, -0.2, -0.42], adsZ: -0.42, rot: [-0.85, 0.3, -0.25] },
};
function buildThrowArm(type) {
  const k = new Kit(); const M = MAT;
  if (type === 'pulse') {
    k.cy('nade', M.metal, 0.034, 0.034, 0.024, 0, 0.0, 0, 18, 0, 0, Math.PI / 2);
    k.ring('nade', M.gBlue, 0.029, 0.003, 0.0125, 0, 0, 0, Math.PI / 2, 0, 24);
    k.ring('nade', M.gBlue, 0.029, 0.003, -0.0125, 0, 0, 0, Math.PI / 2, 0, 24);
    k.cy('nade', M.poly, 0.012, 0.012, 0.03, 0, 0, 0, 10, 0, 0, Math.PI / 2);
  } else {
    k.sph('nade', M.olive, 0.028, 0, 0.0, 0, 1, 1.18, 1, 14);
    for (const y of [-0.016, 0, 0.016]) k.ring('nade', M.dark, 0.0275, 0.0018, 0, y, 0, Math.PI / 2, 0, 0, 18);
    k.cy('nade', M.metal, 0.011, 0.012, 0.022, 0, 0.04, 0, 10);
    k.box('nade', M.metal, 0.008, 0.05, 0.012, 0.016, 0.026, 0.0, 0, 0, -0.2);
    k.ring('nade', M.steel, 0.009, 0.0016, -0.012, 0.05, 0, 0, Math.PI / 2, 0, 14);
  }
  gripHand(k, 'gun', { trigger: false, fingers: 4 });
  const root = new THREE.Group();
  root.userData.parts = k.build(root);
  return root;
}
function buildProjectileMesh(type) {
  const g = new THREE.Group();
  if (type === 'pulse') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 14), WMAT.metal); body.rotation.z = Math.PI / 2; g.add(body);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.006, 6, 20), WMAT.gBlue); ring.rotation.y = Math.PI / 2; g.add(ring);
    g.userData.blink = ring;
  } else {
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), WMAT.olive); body.scale.y = 1.18; g.add(body);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.03, 8), WMAT.metal); cap.position.y = 0.06; g.add(cap);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 4), WMAT.gRed); led.position.set(0, 0.078, 0); g.add(led);
    g.userData.blink = led;
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}

const THEME_TINT = {
  arctic: [0.9, 0.96, 1.06], neon: [0.98, 0.88, 1.08], rig: [0.94, 0.97, 1.0], desert: [1.08, 0.99, 0.86],
  tower: [1.0, 0.98, 0.96], prison: [0.94, 0.95, 0.9], andes: [0.96, 0.98, 1.04],
};

// ============================================================================================ module
export const weapons = {
  current: null, owned: [], ammo: {}, grenades: 0, pulses: 0,
  adsT: 0, aiming: false, spread: 0.03, lookScale: 1, scoped: false, zoomLevel: 1,
  reloading: false, reloadProgress: 0, punch: { x: 0, y: 0, z: 0 },
  get mag() { return this.current ? this.ammo[this.current.id]?.mag ?? 0 : 0; },
  get reserve() { return this.current ? this.ammo[this.current.id]?.reserve ?? 0 : 0; },

  init() {
    G.weapons = this;
    this._models = {};
    this._nades = [];
    this._st = { name: 'idle', t: 0, dur: 0 };
    this._springs = { z: new Spring(260, 24), rx: new Spring(240, 20), x: new Spring(200, 22), ry: new Spring(200, 22) };
    this._sway = { x: 0, y: 0, rx: 0, ry: 0, rz: 0 };
    this._cool = 0; this._bloom = 0; this._sinceShot = 9; this._burst = 0; this._debt = 0; this._burstPitch = 0;
    this._flashT = 0; this._cycleT = 9; this._slideLock = false; this._runT = 0; this._prevTrig = false; this._buffer = 0;
    this._dirtyAmmo = false; this._zoomOn = false; this._zoomIdx = 0; this._prevYaw = 0; this._prevPitch = 0; this._selfYaw = 0; this._selfPitch = 0;
    this._meleeSide = 1; this._dryT = 0; this._autoSwitchT = 0;
    try { this._buildRig(); } catch (e) { console.error('[weapons.rig]', e); }
    bus.on('pickup', (p) => this._onPickup(p));
  },

  _buildRig() {
    buildMaterials();
    this._fovGroup = new THREE.Group(); this._fovGroup.name = 'viewmodel';
    this._root = new THREE.Group();
    this._fovGroup.add(this._root);
    this._throwRoot = new THREE.Group(); this._fovGroup.add(this._throwRoot);
    this._throwArms = { frag: buildThrowArm('frag'), pulse: buildThrowArm('pulse') };
    for (const a of Object.values(this._throwArms)) { a.visible = false; this._throwRoot.add(a); }
    G.camera?.add(this._fovGroup);
  },

  _model(id) {
    if (this._models[id]) return this._models[id];
    const k = new Kit();
    const info = BUILD[id](k) || {};
    const group = new THREE.Group(); group.name = 'vm-' + id;
    const pv = Object.assign({}, info.pivots || {});
    if (info.lhAnchor) pv.lhand = info.lhAnchor;
    const parts = k.build(group, pv);
    const muzzle = new THREE.Object3D(); muzzle.position.set(...(info.muzzle || [0, 0, -0.4])); group.add(muzzle);
    const eject = new THREE.Object3D(); eject.position.set(...(info.eject || [0.02, 0.04, -0.05])); group.add(eject);
    let flash = null;
    if (WEAPONS[id].kind !== 'melee') {
      flash = new THREE.Group();
      const s = WEAPONS[id].suppressed ? 0.05 : 0.11;
      const pg = new THREE.PlaneGeometry(s, s);
      const f1 = new THREE.Mesh(pg, MAT.flash); f1.renderOrder = 13; flash.add(f1);
      const side = new THREE.PlaneGeometry(s * 0.9, s * 2.2); side.translate(0, s * 0.9, 0);
      const f2 = new THREE.Mesh(side, MAT.flash); f2.rotation.x = -Math.PI / 2; f2.renderOrder = 13; flash.add(f2);
      const f3w = new THREE.Group(); f3w.rotation.z = Math.PI / 2;
      const f3 = new THREE.Mesh(side, MAT.flash); f3.rotation.x = -Math.PI / 2; f3.renderOrder = 13; f3w.add(f3); flash.add(f3w);
      flash.traverse((o) => { o.frustumCulled = false; });
      flash.position.copy(muzzle.position); flash.position.z -= 0.004;
      flash.visible = false; group.add(flash);
    }
    const cfg = VM[id];
    const rest = {};
    for (const p in parts) rest[p] = parts[p].position.clone();
    const m = {
      id, group, parts, muzzle, eject, flash, rest,
      magDir: new THREE.Vector3(...(info.magDir || [0, -1, 0])).normalize(),
      magBase: new THREE.Vector3(...(info.magBase || [0, -0.12, -0.1])),
      lhGrab: new THREE.Vector3(...(info.lhGrab || [-0.01, 0.035, 0.03])),
      hip: new THREE.Vector3(...cfg.hip), rot: cfg.rot,
      ads: new THREE.Vector3(0, -(info.sightY ?? 0.055), cfg.adsZ),
    };
    group.visible = false;
    this._root.add(group);
    this._models[id] = m;
    return m;
  },

  // ------------------------------------------------------------------ loadout & ammo
  reset(loadout = {}) {
    this._clearNades();
    const lw = Array.isArray(loadout.weapons) ? loadout.weapons : ['whisper'];
    this.owned = []; this.ammo = {};
    this.grenades = clamp(loadout.grenades | 0, 0, WEAPONS.frag.max);
    this.pulses = clamp((loadout.pulses ?? (lw.includes('pulse') ? (loadout.ammo?.pulse ?? 2) : 0)) | 0, 0, WEAPONS.pulse.max);
    for (const id of lw) {
      if (id === 'frag') { this.grenades = Math.max(this.grenades, loadout.ammo?.frag ?? 2); continue; }
      if (id === 'pulse' || !WEAPONS[id] || this.owned.includes(id)) continue;
      const d = WEAPONS[id];
      this.owned.push(id);
      this.ammo[id] = { mag: d.mag, reserve: clamp(loadout.ammo?.[id] ?? d.mag * 2, 0, d.reserveMax) };
    }
    if (!this.owned.includes('knife')) this.owned.push('knife');
    this._sortOwned();
    for (const m of Object.values(this._models)) m.group.visible = false;
    const first = this.owned.find(isGun) || 'knife';
    this.adsT = 0; this.aiming = false; this.scoped = false; this._zoomOn = false; this._zoomIdx = 0;
    this._cool = 0; this._bloom = 0; this._debt = 0; this._burst = 0; this._flashT = 0; this._cycleT = 9; this._slideLock = false;
    this.reloading = false; this.reloadProgress = 0; this.punch.x = this.punch.y = this.punch.z = 0;
    for (const s of Object.values(this._springs)) { s.x = s.v = 0; }
    this._dead = false;
    this._setCurrent(first);
    this._st = { name: 'raise', t: 0, dur: 0.45 };
    this._prevYaw = G.player?.yaw || 0; this._prevPitch = G.player?.pitch || 0;
    this._applyTint();
    this._restoreFov(true);
    bus.emit('zoom', { on: false, level: 1, scope: false, weapon: first });
    this._emitAmmo();
    // shader warm-up: make everything visible for main's renderer.compile() pass, hidden again on first update
    try {
      for (const id of ORDER) this._model(id);
      for (const m of Object.values(this._models)) { m.group.visible = true; if (m.flash) m.flash.visible = true; }
      for (const a of Object.values(this._throwArms || {})) a.visible = true;
      if (!this._warmNade) { this._warmNade = new THREE.Group(); this._warmNade.add(buildProjectileMesh('frag'), buildProjectileMesh('pulse')); this._warmNade.scale.setScalar(0.001); this._warmNade.position.set(0, 0, -1); }
      G.camera?.add(this._warmNade);
      this._warm = true;
    } catch (e) { console.error('[weapons.warm]', e); }
  },

  _sortOwned() { this.owned.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)); },

  _setCurrent(id) {
    const prev = this.current;
    if (prev && this._models[prev.id]) this._models[prev.id].group.visible = false;
    this.current = WEAPONS[id];
    const m = this._model(id);
    m.group.visible = true;
    for (const p in m.parts) m.parts[p].position.copy(m.rest[p]);
    if (m.parts.shell) m.parts.shell.visible = false;
    this._slideLock = !!(this.current.slide && this.ammo[id] && this.ammo[id].mag === 0);
    this._cycleT = 9; this._burst = 0; this._bloom = 0;
    const a = this.ammo[id] || { mag: 0, reserve: 0 };
    bus.emit('weapon:changed', { id, name: this.current.name, short: this.current.short, kind: this.current.kind, mag: a.mag, reserve: a.reserve, magSize: this.current.mag });
    this._dirtyAmmo = true;
  },

  give(id, ammo) {
    const d = WEAPONS[id]; if (!d) return false;
    if (id === 'frag') { this.grenades = clamp(this.grenades + (ammo || 1), 0, d.max); this._dirtyAmmo = true; return true; }
    if (id === 'pulse') { this.pulses = clamp(this.pulses + (ammo || 1), 0, d.max); this._dirtyAmmo = true; return true; }
    if (this.owned.includes(id)) { this.addAmmo(id, ammo ?? d.mag); return true; }
    this.owned.push(id); this._sortOwned();
    const prevReserve = this.ammo[id]?.reserve || 0;
    this.ammo[id] = { mag: d.mag, reserve: clamp(prevReserve + (ammo ?? d.mag), 0, d.reserveMax) };
    this._dirtyAmmo = true;
    bus.emit('toast', { text: `${d.name} acquired` });
    // auto-switch to a newly found gun when not busy
    if (G.state === 'playing' && this._st.name === 'idle' && !G.input?.fire) this._requestSwitch(id);
    return true;
  },

  addAmmo(id, n) {
    const d = WEAPONS[id]; if (!d) return;
    if (id === 'frag' || id === 'pulse') { this.give(id, n); return; }
    if (!this.ammo[id]) this.ammo[id] = { mag: 0, reserve: 0 };
    this.ammo[id].reserve = clamp(this.ammo[id].reserve + (n ?? d.mag), 0, d.reserveMax);
    this._dirtyAmmo = true;
  },

  wants(kind, id) {
    if (kind === 'grenade') return id === 'pulse' ? this.pulses < WEAPONS.pulse.max : this.grenades < WEAPONS.frag.max;
    if (kind === 'weapon') return !this.owned.includes(id) || this.wants('ammo', id);
    if (kind === 'ammo') {
      const wid = WEAPONS[id] ? id : this.current?.id;
      if (wid === 'frag' || wid === 'pulse') return this.wants('grenade', wid);
      const d = WEAPONS[wid]; const a = this.ammo[wid];
      if (!d || !a) return true;
      return a.reserve < d.reserveMax;
    }
    return true;
  },

  _onPickup(p) {
    if (!p) return;
    try {
      if (p.kind === 'ammo') {
        let id = p.id;
        if (id === 'grenade' || id === 'frag' || id === 'pulse') { this.give(id === 'pulse' ? 'pulse' : 'frag', p.amount || 1); return; }
        if (!WEAPONS[id] || !isGun(id)) id = this.current && isGun(this.current.id) ? this.current.id : this.owned.find(isGun);
        if (id) this.addAmmo(id, p.amount || WEAPONS[id].mag);
      } else if (p.kind === 'weapon') {
        if (WEAPONS[p.id]) this.give(p.id, p.amount);
      } else if (p.kind === 'grenade') {
        this.give(p.id === 'pulse' ? 'pulse' : 'frag', p.amount || 1);
      }
    } catch (e) { console.error('[weapons.pickup]', e); }
  },

  _emitAmmo() {
    this._dirtyAmmo = false;
    const d = this.current;
    bus.emit('ammo', { mag: this.mag, reserve: this.reserve, magSize: d ? d.mag : 0, grenades: this.grenades, pulses: this.pulses, weapon: d ? d.id : null, melee: d?.kind === 'melee' });
  },

  // ------------------------------------------------------------------ per-frame
  update(dt) {
    if (!this._root || !this.current) return;
    if (this._warm) this._endWarm();
    const pl = G.player;
    if (!pl || !pl.alive) { this.idleUpdate(dt); return; }
    const inp = G.input || {};
    const pressed = (n) => !!inp.pressed?.(n);
    const d = this.current;
    const st = this._st;
    st.t += dt;

    // ------------- edges: switching / zoom / reload / grenade / melee
    const busy = st.name === 'lower' || st.name === 'throw' || st.name === 'melee';
    if (!busy) {
      let target = null;
      const scopedKestrel = this.scoped && d.zoomLevels;
      if (scopedKestrel && (pressed('next') || pressed('prev') || (inp.source === 'touch' && pressed('swap')))) {
        this._zoomIdx = (this._zoomIdx + 1) % d.zoomLevels.length;
        bus.emit('zoom', { on: true, level: d.zoomLevels[this._zoomIdx], scope: true, weapon: d.id });
        this._sfx('scope_zoom');
      } else {
        if (pressed('swap') || pressed('next')) target = this._cycle(1);
        else if (pressed('prev')) target = this._cycle(-1);
        for (let i = 1; i <= 6; i++) if (pressed('slot' + i) && this.owned[i - 1]) target = this.owned[i - 1];
      }
      if (target && target !== d.id) this._requestSwitch(target);
    }
    if (this._st.name === 'idle' || this._st.name === 'raise') {
      if (pressed('reload')) this._startReload();
      if (pressed('grenade')) this._startThrow();
      if (pressed('melee') || (d.kind === 'melee' && pressed('fire')) || (d.kind === 'melee' && inp.fire && this._cool <= 0 && this._st.name === 'idle')) this._startMelee();
    } else if (this._st.name === 'reload' && pressed('grenade')) { this._cancelReload(); this._startThrow(); }

    // ------------- state machine
    this._stepState(dt);

    // ------------- ADS
    const canAds = d.kind !== 'melee' && this._st.name === 'idle';
    this.aiming = !!inp.aim && canAds;
    const adsRate = 1 / (d.adsTime || 0.2);
    this.adsT = clamp(this.adsT + (this.aiming ? adsRate : -adsRate * 1.25) * dt, 0, 1);

    // ------------- firing
    this._cool -= dt; this._sinceShot += dt; this._buffer -= dt; this._dryT -= dt;
    if (this._cool < -0.05) this._cool = -0.05;
    const firePress = pressed('fire');
    const trig = !!inp.fire || firePress;
    const edge = (trig && !this._prevTrig) || firePress;
    if (edge) this._buffer = 0.16;
    if (isGun(d.id) && this._st.name === 'idle') {
      const a = this.ammo[d.id];
      const want = d.auto ? trig : (this._buffer > 0 || (trig && inp.source === 'touch'));
      if (want && this._cool <= 0) {
        if (a.mag > 0) { this._shoot(d, a); this._buffer = 0; }
        else if (edge || d.auto) {
          if (this._dryT <= 0) { this._sfx('dryfire'); this._dryT = 0.3; }
          this._buffer = 0;
          if (a.reserve > 0) this._startReload();
          else if (edge) this._autoSwitchEmpty();
        }
      }
      // auto-reload shortly after running dry
      if (a.mag === 0 && a.reserve > 0 && this._cool <= 0 && this._sinceShot > 0.22 && this._st.name === 'idle') this._startReload();
    } else if (isGun(d.id) && this._st.name === 'reload' && d.style === 'shell' && edge && this.ammo[d.id].mag > 0) {
      this._shellCancel = true;
    }
    this._prevTrig = trig;

    // ------------- recoil recovery, bloom, spread, look scale, zoom
    if (this._sinceShot > 0.09 && this._debt > 0) {
      // if the player already pulled down past the burst origin, forgive that part
      this._debt = Math.min(this._debt, Math.max(0, pl.pitch - this._burstPitch));
      const rec = this._debt * (1 - Math.exp(-6.5 * dt));
      pl.pitch -= rec; this._debt -= rec;
    }
    if (this._sinceShot > 0.3) this._burst = 0;
    this._bloom *= Math.exp(-(this._sinceShot > 0.12 ? 7 : 1.5) * dt);
    const adsE = ss(0, 1, this.adsT);
    const moveF = clamp((pl.speed || 0) / 5.2, 0, 1);
    let spread = lerp(d.spreadHip ?? 0.03, d.spreadAds ?? 0.01, adsE);
    spread *= 1 + moveF * lerp(0.7, 0.25, adsE);
    if (pl.crouching) spread *= 0.82;
    spread += this._bloom * (1 - adsE * 0.5);
    if (d.kind === 'melee') spread = 0.012;
    this.spread = spread;

    const zoomMax = d.zoomLevels ? d.zoomLevels[this._zoomIdx] : (d.zoom || 1);
    let zf;
    if (d.scope) {
      const scopedNow = this.adsT > 0.9;
      zf = scopedNow ? zoomMax : lerp(1, 1.5, adsE);
      if (scopedNow !== this.scoped) {
        this.scoped = scopedNow;
        bus.emit('zoom', scopedNow ? { on: true, level: zoomMax, scope: true, weapon: d.id } : { on: false, level: 1, scope: false, weapon: d.id });
        this._sfx(scopedNow ? 'scope_in' : 'scope_out');
      }
    } else { zf = lerp(1, zoomMax, adsE); if (this.scoped) { this.scoped = false; bus.emit('zoom', { on: false, level: 1, scope: false, weapon: d.id }); } }
    this.zoomLevel = zf;
    this.lookScale = 1 / Math.pow(zf, 0.88);
    this._setFov(zf);

    // ------------- grenades in flight
    this._updateNades(dt);

    // ------------- viewmodel animation
    this._animate(dt, zf);
    if (this._dirtyAmmo) this._emitAmmo();
  },

  idleUpdate(dt) {
    // death/results: drop the weapon out of view, kill zoom
    if (!this._root) return;
    if (this._warm) this._endWarm();
    if (this.scoped) { this.scoped = false; bus.emit('zoom', { on: false, level: 1, scope: false, weapon: this.current?.id }); }
    this.adsT = Math.max(0, this.adsT - dt * 5); this.aiming = false;
    this._restoreFov();
    const dead = !G.player?.alive;
    if (dead) { this._root.position.y = lerp(this._root.position.y, -0.45, 1 - Math.exp(-3 * dt)); this._root.rotation.x = lerp(this._root.rotation.x, -0.9, 1 - Math.exp(-3 * dt)); }
    this._fovGroup.visible = true;
    for (const f of Object.values(this._models)) if (f.flash) f.flash.visible = false;
    this._updateNades(dt);
  },

  _endWarm() {
    this._warm = false;
    for (const m of Object.values(this._models)) { m.group.visible = this.current && m.id === this.current.id; if (m.flash) m.flash.visible = false; }
    for (const a of Object.values(this._throwArms || {})) a.visible = false;
    if (this._warmNade?.parent) this._warmNade.parent.remove(this._warmNade);
    for (const m of Object.values(this._models)) if (m.parts.shell) m.parts.shell.visible = false;
  },

  _cycle(dir) {
    const list = this.owned;
    if (!list.length) return null;
    let i = list.indexOf(this.current?.id);
    for (let n = 0; n < list.length; n++) {
      i = (i + dir + list.length) % list.length;
      const id = list[i];
      const a = this.ammo[id];
      // skip empty guns when cycling, unless everything is empty
      if (!isGun(id) || (a && a.mag + a.reserve > 0)) return id;
    }
    return list[(list.indexOf(this.current?.id) + dir + list.length) % list.length];
  },

  _autoSwitchEmpty() {
    const best = [...this.owned].reverse().find((id) => isGun(id) && this.ammo[id] && this.ammo[id].mag + this.ammo[id].reserve > 0);
    this._requestSwitch(best || 'knife');
  },

  _requestSwitch(id) {
    if (!WEAPONS[id] || !this.owned.includes(id)) return;
    if (this.current && id === this.current.id && this._st.name !== 'lower') return;
    if (this._st.name === 'reload') this._cancelReload();
    if (G.input?.source === 'touch' && G.input) G.input.aim = false;
    this._pendingSwitch = id;
    if (this._st.name !== 'lower') {
      // lower from wherever the raise had got to
      const fromRaise = this._st.name === 'raise' ? 1 - clamp(this._st.t / this._st.dur, 0, 1) : 0;
      this._st = { name: 'lower', t: fromRaise * 0.15, dur: 0.15 };
      this._sfx('switch');
    }
  },

  _stepState(dt) {
    const st = this._st, d = this.current;
    if (st.name === 'lower' && st.t >= st.dur) {
      this._setCurrent(this._pendingSwitch || d.id); this._pendingSwitch = null;
      this._st = { name: 'raise', t: 0, dur: 0.26 };
    } else if (st.name === 'raise' && st.t >= st.dur) {
      this._st = { name: 'idle', t: 0, dur: 0 };
    } else if (st.name === 'reload') {
      this._stepReload(dt);
    } else if (st.name === 'throw') {
      if (!st.thrown && st.t >= 0.36) { st.thrown = true; this._releaseNade(st.type); }
      if (st.t >= st.dur) { this._st = { name: 'idle', t: 0, dur: 0 }; this._throwArms[st.type].visible = false; }
    } else if (st.name === 'melee') {
      if (!st.hit && st.t >= st.hitT) { st.hit = true; this._meleeHit(st.bash); }
      if (st.t >= st.dur) this._st = { name: 'idle', t: 0, dur: 0 };
    }
  },

  // ------------------------------------------------------------------ shooting
  _shoot(d, a) {
    a.mag--; this._dirtyAmmo = true;
    const interval = 60 / d.rpm;
    this._cool = Math.max(0, this._cool) + interval;
    const pl = G.player;
    if (this._sinceShot > 0.3 || this._burst === 0) { this._burstPitch = pl.pitch; }
    this._sinceShot = 0;
    if (G.stats) G.stats.shotsFired = (G.stats.shotsFired || 0) + 1;
    const cam = G.camera;
    cam.updateMatrixWorld();
    const origin = cam.getWorldPosition(new THREE.Vector3());
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const right = _v1.set(1, 0, 0).applyQuaternion(cam.quaternion).clone();
    const up = _v2.set(0, 1, 0).applyQuaternion(cam.quaternion).clone();
    const m = this._models[d.id];
    m.group.updateWorldMatrix(true, false);
    const muzzleW = m.muzzle.getWorldPosition(new THREE.Vector3());
    const spread = d.id === 'kestrel' && this.adsT < 0.9 ? Math.max(this.spread, 0.02) : this.spread;
    let anyHit = false, firstEnd = null;
    const pellets = d.pellets || 1;
    for (let p = 0; p < pellets; p++) {
      const r = Math.tan(spread * Math.sqrt(Math.random())), th = Math.random() * Math.PI * 2;
      const dir = fwd.clone().addScaledVector(right, Math.cos(th) * r).addScaledVector(up, Math.sin(th) * r).normalize();
      const res = this._trace(origin, dir, d.maxDist || 200, d);
      if (res.enemy) anyHit = true;
      if (!firstEnd) firstEnd = res.end;
      // tracers (unsuppressed only) — every pellet for shotgun is too busy; show a few
      if (d.tracer && Math.random() < d.tracer && (p < 3)) {
        try { if (isReal(G.fx?.tracer, 2)) G.fx.tracer(muzzleW.clone(), res.end.clone(), d.id === 'hammer' ? 0xffb050 : 0xffd27a); } catch (e) { console.error('[weapons→fx.tracer]', e); }
      }
    }
    if (anyHit && G.stats) G.stats.shotsHit = (G.stats.shotsHit || 0) + 1;
    // feedback
    if (!d.suppressed) { try { if (isReal(G.fx?.muzzle)) G.fx.muzzle(muzzleW.clone(), fwd.clone()); } catch (e) { console.error('[weapons→fx.muzzle]', e); } }
    this._flashT = d.suppressed ? 0.03 : 0.05;
    if (!d.pump && !d.bolt) this._ejectShell(m, right, up, fwd);
    else { this._pendingShell = 0.3 * interval; }
    bus.emit('shot', { pos: origin.clone(), weapon: d.id, silenced: !!d.suppressed, by: 'player', dir: fwd.clone() });
    // recoil: permanent (recoverable) camera climb + transient punch + viewmodel springs
    const rc = d.recoil;
    const adsE = ss(0, 1, this.adsT);
    const mul = lerp(1, 0.68, adsE) * (pl.crouching ? 0.8 : 1);
    const idx = this._burst++;
    const climb = rc.up * mul * (1 + Math.min(idx, 8) * 0.035);
    const side = (rc.pattern ? rc.pattern[idx % rc.pattern.length] + rand(-0.25, 0.25) : rand(-1, 1)) * rc.side * mul;
    pl.pitch = clamp(pl.pitch + climb, -1.45, 1.45);
    pl.yaw += side;
    this._selfPitch += climb; this._selfYaw += side;
    this._debt += climb * (d.bolt || d.pump ? 0.6 : 0.85);
    this.punch.x += rc.punch * mul;
    this.punch.y += rand(-0.3, 0.3) * rc.punch * mul;
    const vk = lerp(1, 0.45, adsE);
    this._springs.z.v += rc.kick[0] * 14 * vk;
    this._springs.rx.v += rc.kick[1] * 14 * vk;
    this._springs.x.v += rand(-0.15, 0.15) * vk;
    this._springs.ry.v += rand(-0.4, 0.4) * vk;
    this._bloom = Math.min(d.bloomMax || 0, this._bloom + (d.bloom || 0));
    if (d.slide && a.mag === 0) this._slideLock = true;
    if (d.pump || d.bolt) this._cycleT = 0;
    G.input?.rumble?.(d.kind === 'shotgun' || d.kind === 'sniper' ? 0.8 : 0.35, d.auto ? 45 : 90);
    if (d.pump) setTimeout(() => this._sfx('pump'), interval * 300);
    if (d.bolt && a.mag > 0) setTimeout(() => this._sfx('bolt'), interval * 250);
  },

  _trace(origin, dir, maxDist, d) {
    let wr = null, er = null;
    try { wr = G.world?.raycast?.(origin, dir, maxDist) || null; } catch (e) { console.error('[weapons→world.raycast]', e); }
    try { er = G.enemies?.raycast?.(origin, dir, maxDist) || null; } catch (e) { console.error('[weapons→enemies.raycast]', e); }
    if (er && er.enemy && (!wr || er.dist <= wr.dist)) {
      const dist = er.dist ?? origin.distanceTo(er.point);
      let mul = 1;
      if (d.range) { const [n, f] = d.range; mul = dist <= n ? 1 : lerp(1, d.minMul ?? 0.5, clamp((dist - n) / (f - n), 0, 1)); }
      const dmg = d.damage * mul;
      try { G.enemies.damage(er.enemy, dmg, er.part || 'body', dir.clone()); } catch (e) { console.error('[weapons→enemies.damage]', e); }
      const metal = ['drone', 'turret', 'camera', 'boss', 'target'].includes(er.enemy.type);
      const pt = er.point ? er.point.clone() : origin.clone().addScaledVector(dir, dist);
      bus.emit('hit', { point: pt, normal: dir.clone().negate(), surface: metal ? 'metal' : 'flesh', enemy: er.enemy, part: er.part, by: 'player' });
      return { end: pt, enemy: er.enemy };
    }
    if (wr && wr.point) {
      bus.emit('hit', { point: wr.point.clone(), normal: wr.normal ? wr.normal.clone() : dir.clone().negate(), surface: wr.surface || 'wall', by: 'player' });
      return { end: wr.point.clone(), enemy: null };
    }
    return { end: origin.clone().addScaledVector(dir, Math.min(maxDist, 120)), enemy: null };
  },

  _ejectShell(m, right, up, fwd) {
    try {
      if (!isReal(G.fx?.shell)) return;
      m.group.updateWorldMatrix(true, false);
      const p = m.eject.getWorldPosition(new THREE.Vector3());
      const dir = right.clone().multiplyScalar(1).addScaledVector(up, 0.55).addScaledVector(fwd, -0.15).normalize();
      G.fx.shell(p, dir);
    } catch (e) { console.error('[weapons→fx.shell]', e); }
  },

  // ------------------------------------------------------------------ reload
  _startReload() {
    const d = this.current; if (!isGun(d.id)) return;
    const a = this.ammo[d.id];
    if (!a || a.mag >= d.mag || a.reserve <= 0) return;
    if (this._st.name !== 'idle' && this._st.name !== 'raise') return;
    const empty = a.mag === 0;
    if (d.style === 'shell') {
      this._st = { name: 'reload', t: 0, dur: 9, empty, phase: 'in', pt: 0 };
      this._shellCancel = false;
    } else {
      this._st = { name: 'reload', t: 0, dur: empty ? d.reloadEmpty || d.reload : d.reload, empty, committed: false, sfx: 0 };
    }
    this.reloading = true; this.reloadProgress = 0;
    this._sfx('reload_start');
  },
  _cancelReload() {
    const m = this._models[this.current.id];
    for (const p in m.parts) m.parts[p].position.copy(m.rest[p]);
    if (m.parts.shell) m.parts.shell.visible = false;
    if (m.parts.mag) m.parts.mag.visible = true;
    this._st = { name: 'idle', t: 0, dur: 0 };
    this.reloading = false; this.reloadProgress = 0;
  },
  _stepReload(dt) {
    const st = this._st, d = this.current, a = this.ammo[d.id];
    if (d.style === 'shell') {
      // in (0.28s) → loop shells (reloadShell each) → out (0.3s, pumps if it was empty)
      st.pt += dt;
      if (st.phase === 'in' && st.pt >= 0.28) { st.phase = 'loop'; st.pt = 0; st.loaded = false; }
      else if (st.phase === 'loop') {
        if (!st.loaded && st.pt >= d.reloadShell * 0.62) {
          st.loaded = true;
          if (a.reserve > 0 && a.mag < d.mag) { a.mag++; a.reserve--; this._dirtyAmmo = true; this._sfx('shell_in'); }
        }
        if (st.pt >= d.reloadShell) {
          st.pt = 0; st.loaded = false;
          if (a.mag >= d.mag || a.reserve <= 0 || this._shellCancel) { st.phase = 'out'; }
        }
      } else if (st.phase === 'out' && st.pt >= (st.empty ? 0.55 : 0.3)) {
        this._cancelReload(); return;
      }
      if (st.phase === 'out' && st.empty && !st.pumped && st.pt > 0.15) { st.pumped = true; this._sfx('pump'); }
      this.reloadProgress = clamp(a.mag / d.mag, 0, 1);
      return;
    }
    const t = st.t / st.dur;
    this.reloadProgress = clamp(t, 0, 1);
    if (st.sfx === 0 && t > 0.14) { st.sfx = 1; this._sfx('mag_out'); }
    if (st.sfx === 1 && t > 0.62) { st.sfx = 2; this._sfx('mag_in'); this._springs.z.v -= 0.25; this._springs.rx.v -= 0.6; }
    if (!st.committed && t >= 0.68) {
      st.committed = true;
      const take = Math.min(d.mag - a.mag, a.reserve);
      a.mag += take; a.reserve -= take; this._dirtyAmmo = true;
    }
    if (st.sfx === 2 && st.empty && t > 0.8) { st.sfx = 3; this._slideLock = false; this._sfx(d.slide ? 'slide' : 'charge'); this._springs.z.v += 0.3; }
    if (t >= 1) { this._slideLock = false; this._cancelReload(); }
  },

  // ------------------------------------------------------------------ melee
  _startMelee() {
    if (this._st.name !== 'idle' && this._st.name !== 'raise') return;
    const knife = this.current.kind === 'melee';
    this._meleeSide = -this._meleeSide;
    this._st = { name: 'melee', t: 0, dur: knife ? 0.44 : 0.55, hitT: knife ? 0.13 : 0.16, hit: false, bash: !knife, side: this._meleeSide };
    this._cool = knife ? 60 / WEAPONS.knife.rpm : 0.2;
    this._sfx(knife ? 'knife' : 'bash');
  },
  _meleeHit(bash) {
    const cam = G.camera, pl = G.player;
    const origin = cam.getWorldPosition(new THREE.Vector3());
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const range = WEAPONS.knife.range;
    let best = null;
    for (const yo of [0, 0.14, -0.14, 0.28, -0.28]) {
      const dir = fwd.clone().applyAxisAngle(_v3.set(0, 1, 0), yo);
      let er = null;
      try { er = G.enemies?.raycast?.(origin, dir, range) || null; } catch {}
      // low targets: also try aiming a little down
      if (!er) { const d2 = dir.clone(); d2.y -= 0.25; d2.normalize(); try { er = G.enemies?.raycast?.(origin, d2, range) || null; } catch {} }
      if (er && er.enemy && (!best || er.dist < best.dist)) best = { ...er, dir };
      if (best) break;
    }
    if (best) {
      const e = best.enemy;
      let dmg = bash ? 45 : WEAPONS.knife.damage;
      // backstab: enemy facing away from us (enemy forward · (enemy - player) > 0.4)
      if (typeof e.yaw === 'number' && e.pos && pl) {
        const ef = _v1.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
        const tp = _v2.set(e.pos.x - pl.pos.x, 0, e.pos.z - pl.pos.z).normalize();
        if (ef.dot(tp) > 0.4 && !bash) dmg *= WEAPONS.knife.backstab;
      }
      if (e.state && /idle|patrol|asleep|sleep/.test(String(e.state)) && !bash) dmg *= 2; // unaware takedown
      try { G.enemies.damage(e, dmg, best.part || 'body', best.dir.clone()); } catch (err) { console.error('[weapons→enemies.damage]', err); }
      const metal = ['drone', 'turret', 'camera', 'boss', 'target'].includes(e.type);
      bus.emit('hit', { point: best.point ? best.point.clone() : origin.clone().addScaledVector(fwd, 1), normal: fwd.clone().negate(), surface: metal ? 'metal' : 'flesh', enemy: e, part: best.part, by: 'player', melee: true });
      this._sfx(metal ? 'knife_metal' : 'knife_hit');
      this.punch.y += 0.01 * (this._st.side || 1); this.punch.x -= 0.006;
      G.input?.rumble?.(0.6, 80);
    } else {
      let wr = null;
      try { wr = G.world?.raycast?.(origin, fwd, range * 0.9) || null; } catch {}
      if (wr && wr.point) {
        bus.emit('hit', { point: wr.point.clone(), normal: wr.normal ? wr.normal.clone() : fwd.clone().negate(), surface: wr.surface || 'wall', by: 'player', melee: true });
        this._sfx('knife_wall');
      }
    }
    bus.emit('noise', { pos: origin.clone(), radius: 2.5, kind: 'melee', by: 'player' });
  },

  // ------------------------------------------------------------------ grenades
  _startThrow() {
    if (this._st.name !== 'idle' && this._st.name !== 'raise') return;
    const type = this.grenades > 0 ? 'frag' : this.pulses > 0 ? 'pulse' : null;
    if (!type) { this._sfx('dryfire'); bus.emit('toast', { text: 'No grenades' }); return; }
    if (type === 'frag') this.grenades--; else this.pulses--;
    this._dirtyAmmo = true;
    this._st = { name: 'throw', t: 0, dur: 0.8, type, thrown: false };
    this._throwArms[type].visible = true;
    this._sfx('pin');
  },
  _releaseNade(type) {
    const cam = G.camera, pl = G.player;
    const def = WEAPONS[type];
    const eye = cam.getWorldPosition(new THREE.Vector3());
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const right = _v1.set(1, 0, 0).applyQuaternion(cam.quaternion).clone();
    let start = eye.clone().addScaledVector(fwd, 0.45).addScaledVector(right, 0.12);
    start.y -= 0.08;
    try {
      const sd = start.clone().sub(eye); const L = sd.length(); sd.normalize();
      const hit = G.world?.raycast?.(eye, sd, L + 0.1);
      if (hit && hit.dist < L + 0.1) start = eye.clone().addScaledVector(sd, Math.max(0.05, hit.dist - 0.15));
    } catch {}
    const vel = fwd.clone().multiplyScalar(14.5);
    vel.y += 3.2;
    if (pl?.velocity) vel.addScaledVector(pl.velocity, 0.6);
    const mesh = buildProjectileMesh(type);
    mesh.position.copy(start);
    G.scene?.add(mesh);
    this._nades.push({ type, def, pos: start, vel, t: 0, mesh, spin: new THREE.Vector3(rand(-12, 12), rand(-6, 6), rand(-12, 12)), rest: false, bounces: 0 });
    this._sfx('throw');
    bus.emit('noise', { pos: start.clone(), radius: 2, kind: 'throw', by: 'player' });
  },
  _updateNades(dt) {
    if (!this._nades.length) return;
    const R = 0.07, GRAV = 16;
    const ceil = G.mission?.ceiling ? (G.mission.wallHeight || 4.5) : 1e9;
    for (let i = this._nades.length - 1; i >= 0; i--) {
      const n = this._nades[i];
      n.t += dt;
      const steps = 3, h = dt / steps;
      for (let s = 0; s < steps && !n.rest; s++) {
        n.vel.y -= GRAV * h;
        const disp = _v3.copy(n.vel).multiplyScalar(h);
        const L = disp.length();
        if (L > 1e-5) {
          const dir = disp.clone().divideScalar(L);
          let hit = null;
          try { hit = G.world?.raycast?.(n.pos, dir, L + R) || null; } catch {}
          if (hit && hit.point && (hit.dist ?? 0) <= L + R) {
            const nrm = hit.normal ? hit.normal.clone().normalize() : dir.clone().negate();
            n.pos.copy(hit.point).addScaledVector(nrm, R + 0.01);
            const vn = n.vel.dot(nrm);
            if (vn < 0) {
              n.vel.addScaledVector(nrm, -vn); // remove normal component
              n.vel.multiplyScalar(0.72);       // tangential friction
              n.vel.addScaledVector(nrm, -vn * 0.42); // bounce
              if (Math.abs(vn) > 1.5) { n.bounces++; this._sfx('nade_bounce', n.pos); bus.emit('noise', { pos: n.pos.clone(), radius: 4, kind: 'bounce', by: 'player' }); }
            }
          } else n.pos.add(disp);
        }
        if (n.pos.y < R) {
          n.pos.y = R;
          if (n.vel.y < 0) {
            if (n.vel.y < -1.5) { this._sfx('nade_bounce', n.pos); }
            n.vel.y = -n.vel.y * 0.34; n.vel.x *= 0.68; n.vel.z *= 0.68;
            if (n.vel.y < 0.7) n.vel.y = 0;
          }
          n.vel.x *= Math.exp(-2.6 * h); n.vel.z *= Math.exp(-2.6 * h);
          if (n.vel.lengthSq() < 0.02) { n.vel.set(0, 0, 0); n.rest = true; }
        }
        if (n.pos.y > ceil - R && n.vel.y > 0) { n.pos.y = ceil - R; n.vel.y = -n.vel.y * 0.4; }
      }
      if (n.mesh) {
        n.mesh.position.copy(n.pos);
        const sp = n.rest ? 0 : 1;
        n.mesh.rotation.x += n.spin.x * dt * sp; n.mesh.rotation.y += n.spin.y * dt * sp; n.mesh.rotation.z += n.spin.z * dt * sp;
        if (n.rest) n.spin.multiplyScalar(0.9);
        const b = n.mesh.userData.blink;
        if (b) { const rate = n.t > n.def.fuse - 1 ? 14 : 5; b.visible = Math.sin(n.t * rate * Math.PI) > 0; }
      }
      if (n.t >= n.def.fuse) { this._detonate(n); this._nades.splice(i, 1); }
    }
  },
  _detonate(n) {
    n.mesh?.parent?.remove(n.mesh);
    const pos = n.pos.clone(); pos.y = Math.max(pos.y, 0.15);
    if (n.type === 'pulse') {
      bus.emit('explosion', { pos: pos.clone(), radius: WEAPONS.pulse.radius, damage: 0, by: 'player', type: 'emp' });
      bus.emit('emp', { pos: pos.clone(), radius: WEAPONS.pulse.radius, by: 'player' });
    } else {
      bus.emit('explosion', { pos: pos.clone(), radius: WEAPONS.frag.radius, damage: WEAPONS.frag.damage, by: 'player', type: 'frag' });
      bus.emit('noise', { pos: pos.clone(), radius: 40, kind: 'explosion', by: 'player' });
    }
  },
  _clearNades() {
    for (const n of this._nades || []) n.mesh?.parent?.remove(n.mesh);
    if (this._nades) this._nades.length = 0;
  },

  // ------------------------------------------------------------------ fov
  _setFov(zf) {
    const cam = G.camera; if (!cam) return;
    const base = G.settings?.fov || 72;
    const target = base / zf;
    if (Math.abs(cam.fov - target) > 0.01) { cam.fov = target; cam.updateProjectionMatrix(); }
    // partial compensation so the viewmodel doesn't balloon as the world zooms
    const c = Math.pow(zf, -0.7);
    this._fovGroup.scale.set(c, c, 1);
  },
  _restoreFov(force) {
    const cam = G.camera; if (!cam) return;
    const base = G.settings?.fov || 72;
    if (force || Math.abs(cam.fov - base) > 0.01) { cam.fov = base; cam.updateProjectionMatrix(); }
    this._fovGroup?.scale.set(1, 1, 1);
  },

  _applyTint() {
    const t = THEME_TINT[G.mission?.theme] || [1, 1, 1];
    const night = G.mission?.sky === 'night' || G.mission?.sky === 'storm' ? 0.88 : 1;
    this._tint = new THREE.Color(t[0] * night, t[1] * night, t[2] * night);
    for (const k in MC_DEFS) MAT[k].color.copy(this._tint);
  },

  _sfx(name, pos) {
    try { if (isReal(G.audio?.play)) G.audio.play(name, pos ? { pos: pos.clone ? pos.clone() : pos, vol: 0.8 } : { vol: 0.8, ui: false }); } catch {}
  },

  // ------------------------------------------------------------------ viewmodel animation
  _animate(dt, zf) {
    const d = this.current, m = this._models[d.id], pl = G.player, st = this._st;
    const root = this._root;
    const adsE = ss(0, 1, this.adsT);
    const t = G.time || 0;

    // sway from look velocity (excluding our own recoil)
    const dyaw = ((pl.yaw - this._prevYaw) - this._selfYaw) / Math.max(dt, 1e-3);
    const dpitch = ((pl.pitch - this._prevPitch) - this._selfPitch) / Math.max(dt, 1e-3);
    this._prevYaw = pl.yaw; this._prevPitch = pl.pitch; this._selfYaw = 0; this._selfPitch = 0;
    const swayK = lerp(1, 0.22, adsE);
    const sw = this._sway, ka = 1 - Math.exp(-10 * dt);
    sw.ry = lerp(sw.ry, clamp(dyaw * 0.018, -0.09, 0.09) * swayK, ka);
    sw.rx = lerp(sw.rx, clamp(dpitch * 0.014, -0.07, 0.07) * swayK, ka);
    sw.x = lerp(sw.x, clamp(dyaw * 0.006, -0.025, 0.025) * swayK, ka);
    sw.y = lerp(sw.y, clamp(dpitch * 0.005, -0.02, 0.02) * swayK, ka);
    sw.rz = lerp(sw.rz, clamp(dyaw * 0.02, -0.08, 0.08) * swayK, ka);

    // bob from player stride
    const bob = pl.bob || { phase: 0, amt: 0 };
    const ba = bob.amt * lerp(1, 0.12, adsE) * (1 + this._runT * 0.5);
    const bx = Math.sin(bob.phase) * 0.011 * ba;
    const by = Math.cos(bob.phase * 2) * 0.007 * ba;
    const brz = Math.sin(bob.phase) * 0.025 * ba;
    // breathing
    const br = (1 - adsE * 0.8);
    const bry = Math.sin(t * 1.7) * 0.0016 * br;
    const brx = Math.sin(t * 1.15) * 0.005 * br;

    // tactical run pose
    const running = (pl.speed || 0) > 4.4 && this.adsT < 0.05 && this._sinceShot > 0.45 && st.name === 'idle' && !G.input?.fire;
    this._runT = clamp(this._runT + (running ? dt * 4 : -dt * 10), 0, 1);
    const run = ss(0, 1, this._runT);

    // recoil springs + camera punch decay
    const sz = this._springs.z.step(dt), srx = this._springs.rx.step(dt), sx = this._springs.x.step(dt), sry = this._springs.ry.step(dt);
    const pd = Math.exp(-16 * dt);
    this.punch.x *= pd; this.punch.y *= pd; this.punch.z *= pd;
    if (this.scoped) { // scope sway: slow breathing drift
      this.punch.x += (Math.sin(t * 0.9) * 0.0012 - this.punch.x * 0.0) * dt * 2;
      this.punch.y += Math.sin(t * 0.63) * 0.0016 * dt * 2;
    }

    // base pose (hip ↔ ads)
    const P = _v1.copy(m.hip).lerp(m.ads, adsE);
    let rx = m.rot[0] * (1 - adsE), ry = m.rot[1] * (1 - adsE), rz = m.rot[2] * (1 - adsE);
    let px = P.x + bx + sw.x + sx * 0.02, py = P.y + by + bry + sw.y, pz = P.z + sz * 0.06;
    rx += sw.rx + brx + srx * 0.1 - run * 0.12; ry += sw.ry + sry * 0.02 + run * 0.18; rz += sw.rz + brz + run * 0.22;
    py -= run * 0.025; px += run * 0.012;

    // state overlays
    if (st.name === 'lower' || st.name === 'raise') {
      const f = st.name === 'lower' ? ss(0, 1, st.t / st.dur) : 1 - easeOut(clamp(st.t / st.dur, 0, 1));
      py -= f * 0.28; rx -= f * 0.9; rz += f * 0.25; px += f * 0.03;
    }
    if (st.name === 'reload') this._animReload(m, st, (o) => { px += o.px; py += o.py; pz += o.pz; rx += o.rx; ry += o.ry; rz += o.rz; });
    else this._restParts(m, dt);
    if (st.name === 'throw') {
      const tt = st.t;
      const low = ss(0, 0.14, tt) * (1 - ss(0.56, 0.8, tt));
      py -= low * 0.3; rx -= low * 0.9;
      this._animThrow(st);
    }
    if (st.name === 'melee') {
      const u = st.t / st.dur;
      if (st.bash) {
        const a = ss(0, 0.2, u) * (1 - ss(0.35, 1, u));
        pz -= a * 0.12; px -= a * 0.08; ry += a * 0.5; rz += a * 0.6; py += a * 0.02;
      } else {
        const s = st.side;
        const wind = ss(0, 0.12, u) * (1 - ss(0.12, 0.3, u));
        const sweep = ss(0.1, 0.32, u);
        const back = ss(0.45, 1, u);
        const k1 = sweep * (1 - back);
        px += (wind * 0.05 * s - k1 * 0.16 * s); py += wind * 0.05 - k1 * 0.02; pz -= k1 * 0.1;
        ry += -wind * 0.4 * s + k1 * 0.9 * s; rx += wind * 0.3 - k1 * 0.25; rz += -k1 * 0.9 * s;
      }
    }
    // knife idle flourish
    if (d.kind === 'melee') { rx += Math.sin(t * 1.3) * 0.01; }

    root.position.set(px, py, pz);
    root.rotation.set(rx, ry, rz);

    // moving parts: slide / bolt / pump
    const ts = this._sinceShot;
    if (m.parts.slide) {
      const back = this._slideLock ? 1 : (ts < 0.022 ? ts / 0.022 : Math.max(0, 1 - (ts - 0.022) / 0.06));
      m.parts.slide.position.z = m.rest.slide.z + back * 0.026;
    }
    if (m.parts.bolt && !d.bolt) {
      const back = ts < 0.02 ? ts / 0.02 : Math.max(0, 1 - (ts - 0.02) / 0.05);
      m.parts.bolt.position.z = m.rest.bolt.z + back * 0.03;
    }
    this._cycleT += dt;
    if (d.pump && m.parts.pump) {
      const iv = 60 / d.rpm, u = this._cycleT / iv;
      const p = ss(0.22, 0.45, u) * (1 - ss(0.5, 0.72, u));
      const rp = st.name === 'reload' && st.phase === 'out' && st.empty ? ss(0.12, 0.3, st.pt) * (1 - ss(0.32, 0.5, st.pt)) : 0;
      const off = Math.max(p, rp) * 0.085;
      m.parts.pump.position.z = m.rest.pump.z + off;
      if (st.name !== 'reload') m.parts.lhand.position.z = m.rest.lhand.z + off;
      if (this._pendingShell != null && this._cycleT >= iv * 0.4) { this._pendingShell = null; this._ejectShell(m, _v2.set(1, 0, 0).applyQuaternion(G.camera.quaternion).clone(), new THREE.Vector3(0, 1, 0), G.camera.getWorldDirection(new THREE.Vector3())); }
    }
    if (d.bolt && m.parts.bolt) {
      const iv = 60 / d.rpm, u = this._cycleT / iv;
      const lift = ss(0.18, 0.3, u) * (1 - ss(0.62, 0.74, u));
      const pull = ss(0.3, 0.44, u) * (1 - ss(0.48, 0.62, u));
      m.parts.bolt.rotation.z = lift * 1.1;
      m.parts.bolt.position.z = m.rest.bolt.z + pull * 0.085;
      if (this._pendingShell != null && u >= 0.44) { this._pendingShell = null; this._ejectShell(m, _v2.set(1, 0, 0).applyQuaternion(G.camera.quaternion).clone(), new THREE.Vector3(0, 1, 0), G.camera.getWorldDirection(new THREE.Vector3())); }
      // the scope view rocks while working the bolt
      if (u < 0.8 && this.scoped) this.punch.z = Math.sin(u * Math.PI) * 0.01;
    }

    // muzzle flash
    if (m.flash) {
      if (this._flashT > 0) {
        this._flashT -= dt;
        m.flash.visible = true;
        m.flash.rotation.z = Math.random() * Math.PI * 2;
        const s = rand(0.75, 1.25) * (d.suppressed ? 0.6 : 1);
        m.flash.scale.set(s, s, s);
      } else m.flash.visible = false;
    }
    // muzzle-lit glow on the gun & gloves
    const glow = d.suppressed ? 0 : clamp(this._flashT / 0.05, 0, 1);
    if (glow > 0 || this._glowOn) {
      this._glowOn = glow > 0;
      for (const k of ['metal', 'steel', 'poly', 'tan', 'olive', 'glove', 'sleeve']) MAT[k].color.setRGB(this._tint.r * (1 + glow * 0.9), this._tint.g * (1 + glow * 0.6), this._tint.b * (1 + glow * 0.25));
    }

    // hide when scoped
    m.group.visible = !this.scoped;
  },

  _restParts(m, dt) {
    if (m.parts.mag) m.parts.mag.position.copy(m.rest.mag);
    if (m.parts.lhand && !this.current.pump) m.parts.lhand.position.copy(m.rest.lhand);
    if (m.parts.shell) m.parts.shell.visible = false;
  },

  _animReload(m, st, add) {
    const d = this.current;
    if (d.style === 'shell') {
      // shotgun: tilt, left hand leaves pump to feed shells into the loading port under the receiver
      const tilt = st.phase === 'in' ? ss(0, 0.28, st.pt) : st.phase === 'out' ? 1 - ss(0, st.empty ? 0.55 : 0.3, st.pt) : 1;
      add({ px: -0.03 * tilt, py: 0.02 * tilt, pz: 0.02 * tilt, rx: 0.12 * tilt, ry: 0.15 * tilt, rz: -0.45 * tilt });
      const lh = m.parts.lhand, sh = m.parts.shell;
      if (st.phase === 'loop') {
        const u = st.pt / d.reloadShell;
        // hand: dips down (fetch) → comes up to port → pushes in
        const fetch = 1 - ss(0.0, 0.35, u);
        const push = ss(0.45, 0.62, u);
        lh.position.set(m.rest.lhand.x - 0.005, m.rest.lhand.y - 0.09 - fetch * 0.12 + push * 0.035, m.rest.lhand.z + 0.24 - push * 0.03);
        sh.visible = u < 0.62;
        sh.position.set(lh.position.x, lh.position.y + 0.035, lh.position.z - 0.01);
      } else {
        const k = st.phase === 'in' ? ss(0, 0.28, st.pt) : 1 - ss(0, 0.3, st.pt);
        lh.position.set(m.rest.lhand.x, m.rest.lhand.y - 0.09 * k, m.rest.lhand.z + 0.24 * k);
        sh.visible = false;
      }
      return;
    }
    const t = st.t / st.dur;
    const tilt = ss(0, 0.16, t) * (1 - ss(0.82, 1, t));
    const jolt = ss(0.6, 0.64, t) * (1 - ss(0.64, 0.72, t));
    const rack = st.empty ? ss(0.74, 0.8, t) * (1 - ss(0.8, 0.86, t)) : 0;
    add({ px: -0.035 * tilt, py: 0.018 * tilt + jolt * 0.012, pz: 0.03 * tilt + rack * 0.02, rx: 0.18 * tilt + jolt * 0.06, ry: 0.12 * tilt, rz: 0.42 * tilt - rack * 0.15 });
    // magazine travel along its axis: out → away → back → seated
    const out = ss(0.12, 0.36, t), back = ss(0.38, 0.62, t);
    const off = (out - back) * 0.38;
    const mag = m.parts.mag;
    if (mag) {
      mag.position.copy(m.rest.mag).addScaledVector(m.magDir, off);
      mag.position.x -= Math.sin(out * Math.PI) * 0.02 * (1 - back);
    }
    // left hand: rest → grabs mag (follows it down and back up) → rest
    const lh = m.parts.lhand;
    if (lh && mag) {
      const w = ss(0.06, 0.16, t) * (1 - ss(0.66, 0.8, t));
      // hand anchor goes to the magazine base (following it out of view and back) so the palm cups it
      const grip = _v3.copy(m.magBase).addScaledVector(m.magDir, off).add(m.lhGrab);
      lh.position.copy(m.rest.lhand).lerp(grip, w);
      if (d.slide && st.empty) { // pistol: support hand flicks the slide release
        const r = ss(0.72, 0.8, t) * (1 - ss(0.86, 0.95, t));
        lh.position.y += r * 0.03; lh.position.z += r * 0.02;
      }
    }
  },

  _animThrow(st) {
    const arm = this._throwArms[st.type];
    const u = st.t;
    // rise from below-right → cock back → snap forward (release ≈0.36s) → follow through down-left
    const rise = ss(0.06, 0.26, u), fwd = ss(0.28, 0.4, u), follow = ss(0.4, 0.62, u);
    const x = lerp(0.2, 0.14, rise) - fwd * 0.12 - follow * 0.1;
    const y = lerp(-0.42, -0.06, rise) - fwd * 0.04 - follow * 0.32;
    const z = lerp(-0.22, -0.16, rise) - fwd * 0.22 + follow * 0.05;
    arm.position.set(x, y, z);
    arm.rotation.set(lerp(-0.6, 0.35, rise) - fwd * 1.1 - follow * 0.4, 0.25 - fwd * 0.3, -0.3 + fwd * 0.4);
    // grenade leaves the hand at release
    arm.visible = u < 0.66;
    const nade = arm.userData.parts?.nade;
    if (nade) nade.visible = u < 0.37;
  },
};
