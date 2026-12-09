// KILLSWITCH fx — pooled particles, decals, muzzle flashes, tracers, shells, explosions, ambient weather, camera shake.
// WORLD-agent owned. See CONTRACT.md "fx".
import { THREE, G, bus, clamp, rand } from './core.js';

const TAU = Math.PI * 2;
const mkCanvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const texOf = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };

// ───────────────────────────── textures ─────────────────────────────
function atlasTex() { // 2x2: 0 soft glow, 1 smoke puff, 2 spark star, 3 flame blob
  const S = 256, h = S / 2, c = mkCanvas(S), x = c.getContext('2d');
  const rg = (cx, cy, r, stops) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); for (const [o, col] of stops) g.addColorStop(o, col); return g; };
  x.fillStyle = rg(h / 2, h / 2, h / 2, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, h, h);
  // smoke: clustered soft blobs
  let seed = 7; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) { const a = R() * TAU, d = R() * h * 0.22, cx = h + h / 2 + Math.cos(a) * d, cy = h / 2 + Math.sin(a) * d, r = h * (0.16 + R() * 0.2); x.fillStyle = rg(cx, cy, r, [[0, `rgba(255,255,255,${0.22 + R() * 0.2})`], [1, 'rgba(255,255,255,0)']]); x.fillRect(h, 0, h, h); }
  // spark star
  x.save(); x.translate(h / 2, h + h / 2); x.fillStyle = rg(0, 0, h / 2, [[0, 'rgba(255,255,255,1)'], [0.12, 'rgba(255,255,255,0.9)'], [0.3, 'rgba(255,255,255,0.15)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(-h / 2, -h / 2, h, h);
  for (let k = 0; k < 4; k++) { x.rotate(Math.PI / 4 * (k ? 2 : 1)); const g = x.createLinearGradient(-h / 2, 0, h / 2, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(-h / 2, -1.5, h, 3); }
  x.restore();
  // flame blob
  for (let i = 0; i < 18; i++) { const a = R() * TAU, d = R() * h * 0.18, cx = h + h / 2 + Math.cos(a) * d, cy = h + h / 2 + Math.sin(a) * d, r = h * (0.14 + R() * 0.22); x.fillStyle = rg(cx, cy, r, [[0, 'rgba(255,255,255,0.55)'], [0.5, 'rgba(255,255,255,0.25)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(h, h, h, h); }
  return texOf(c);
}
function flashTex() {
  const S = 128, c = mkCanvas(S), x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(0.18, 'rgba(255,220,140,0.95)'); g.addColorStop(0.45, 'rgba(255,140,40,0.35)'); g.addColorStop(1, 'rgba(255,100,20,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  x.translate(64, 64); for (let k = 0; k < 7; k++) { x.rotate(TAU / 7 + Math.random() * 0.3); x.fillStyle = 'rgba(255,230,170,0.85)'; x.beginPath(); x.moveTo(0, -5); x.lineTo(58, 0); x.lineTo(0, 5); x.fill(); }
  return texOf(c);
}
function holeTex(kind) {
  const S = 64, c = mkCanvas(S), x = c.getContext('2d');
  if (kind === 'glass') {
    x.strokeStyle = 'rgba(235,245,255,0.85)'; x.lineWidth = 1.2;
    for (let k = 0; k < 9; k++) { const a = k / 9 * TAU + Math.random() * 0.4; x.beginPath(); x.moveTo(32, 32); let px = 32, py = 32; for (let s = 0; s < 4; s++) { px += Math.cos(a + (Math.random() - 0.5) * 0.6) * 7; py += Math.sin(a + (Math.random() - 0.5) * 0.6) * 7; x.lineTo(px, py); } x.stroke(); }
    x.beginPath(); x.arc(32, 32, 9, 0, TAU); x.stroke(); x.fillStyle = 'rgba(20,25,30,0.9)'; x.beginPath(); x.arc(32, 32, 3, 0, TAU); x.fill();
  } else if (kind === 'scorch') {
    for (let i = 0; i < 14; i++) { const a = Math.random() * TAU, d = Math.random() * 10, g = x.createRadialGradient(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, 0, 32, 32, 30); g.addColorStop(0, 'rgba(8,6,5,0.35)'); g.addColorStop(1, 'rgba(8,6,5,0)'); x.fillStyle = g; x.fillRect(0, 0, S, S); }
  } else {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 30); g.addColorStop(0, 'rgba(0,0,0,0.95)'); g.addColorStop(0.18, 'rgba(10,10,10,0.9)'); g.addColorStop(0.3, 'rgba(40,36,32,0.55)'); g.addColorStop(1, 'rgba(40,36,32,0)');
    x.fillStyle = g; x.fillRect(0, 0, S, S); x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 1;
    for (let k = 0; k < 5; k++) { const a = Math.random() * TAU; x.beginPath(); x.moveTo(32 + Math.cos(a) * 5, 32 + Math.sin(a) * 5); x.lineTo(32 + Math.cos(a) * (12 + Math.random() * 8), 32 + Math.sin(a) * (12 + Math.random() * 8)); x.stroke(); }
    x.fillStyle = 'rgba(255,255,255,0.18)'; x.beginPath(); x.arc(31, 31, 5, Math.PI, TAU * 0.9); x.fill();
  }
  return texOf(c);
}
function tracerTex() {
  const c = mkCanvas(16, 128), x = c.getContext('2d');
  for (let i = 0; i < 16; i++) { const d = Math.abs(i - 7.5) / 8, a = Math.pow(1 - d, 2); const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(i, 0, 1, 128); }
  return texOf(c);
}
function ringTex() {
  const c = mkCanvas(128), x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 30, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.75, 'rgba(255,255,255,0.9)'); g.addColorStop(0.85, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return texOf(c);
}
function weatherTex(kind) {
  const c = mkCanvas(32), x = c.getContext('2d');
  if (kind === 'rain') { const g = x.createLinearGradient(0, 0, 0, 32); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,0.9)'); x.fillStyle = g; x.fillRect(15, 0, 2, 32); }
  else { const g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); }
  return texOf(c);
}

// ───────────────────────────── particle system (Points + atlas) ─────────────────────────────
const P_VS = `
attribute vec4 aCol; attribute float aSize; attribute float aTile; attribute float aRot;
uniform float uScale; uniform float uFogNear; uniform float uFogFar;
varying vec4 vCol; varying float vTile; varying float vRot; varying float vFog;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / max(0.05, -mv.z), 0.0, 900.0);
  vCol = aCol; vTile = aTile; vRot = aRot; vFog = smoothstep(uFogNear, uFogFar, -mv.z);
}`;
const P_FS = `
uniform sampler2D uMap; uniform vec3 uFogColor; uniform float uAdd;
varying vec4 vCol; varying float vTile; varying float vRot; varying float vFog;
void main(){
  vec2 p = gl_PointCoord - 0.5; float c = cos(vRot), s = sin(vRot); p = mat2(c, -s, s, c) * p * 1.38 + 0.5;
  if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) discard;
  float tx = mod(vTile, 2.0), ty = floor(vTile / 2.0);
  vec4 t = texture2D(uMap, vec2((tx + p.x) * 0.5, 1.0 - (ty + p.y) * 0.5));
  vec4 col = vCol * t;
  if (uAdd > 0.5) { col.rgb *= (1.0 - vFog * 0.85); }
  else { col.rgb = mix(col.rgb, uFogColor, vFog); }
  if (col.a < 0.003) discard;
  gl_FragColor = col;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
class PSys {
  constructor(max, additive, map) {
    this.max = max; this.n = 0; this.add = additive;
    const F = (k) => new Float32Array(max * k);
    Object.assign(this, { P: F(3), V: F(3), life: F(1), maxl: F(1), s0: F(1), s1: F(1), c0: F(3), c1: F(3), a0: F(1), tile: F(1), rot: F(1), vrot: F(1), drag: F(1), grav: F(1), bounce: F(1), fin: F(1) });
    const g = new THREE.BufferGeometry();
    const attr = (name, k) => { const a = new THREE.BufferAttribute(new Float32Array(max * k), k); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.aPos = attr('position', 3); this.aCol = attr('aCol', 4); this.aSize = attr('aSize', 1); this.aTile = attr('aTile', 1); this.aRot = attr('aRot', 1);
    g.setDrawRange(0, 0); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.uni = { uMap: { value: map }, uScale: { value: 500 }, uFogNear: { value: 50 }, uFogFar: { value: 200 }, uFogColor: { value: new THREE.Color(0) }, uAdd: { value: additive ? 1 : 0 } };
    this.mat = new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: P_VS, fragmentShader: P_FS, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = additive ? 12 : 11; this.points.name = additive ? 'fx_add' : 'fx_alpha';
    this.geo = g;
  }
  // o: {p:[x,y,z], v:[x,y,z], life, s0, s1, c0:[r,g,b], c1, a, tile, drag, grav, bounce, rot, vrot, fin}
  spawn(px, py, pz, vx, vy, vz, life, s0, s1, c0, c1, a, tile, drag = 0, grav = 0, bounce = 0, vrot = 0, fin = 0) {
    let i = this.n; if (i >= this.max) i = (Math.random() * this.max) | 0; else this.n++;
    const i3 = i * 3;
    this.P[i3] = px; this.P[i3 + 1] = py; this.P[i3 + 2] = pz; this.V[i3] = vx; this.V[i3 + 1] = vy; this.V[i3 + 2] = vz;
    this.life[i] = life; this.maxl[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a; this.tile[i] = tile;
    this.c0[i3] = c0[0]; this.c0[i3 + 1] = c0[1]; this.c0[i3 + 2] = c0[2]; c1 = c1 || c0; this.c1[i3] = c1[0]; this.c1[i3 + 1] = c1[1]; this.c1[i3 + 2] = c1[2];
    this.drag[i] = drag; this.grav[i] = grav; this.bounce[i] = bounce; this.rot[i] = Math.random() * TAU; this.vrot[i] = vrot; this.fin[i] = fin;
  }
  kill(i) {
    const j = --this.n; if (i === j) return;
    for (const k of ['life', 'maxl', 's0', 's1', 'a0', 'tile', 'drag', 'grav', 'bounce', 'rot', 'vrot', 'fin']) this[k][i] = this[k][j];
    for (const k of ['P', 'V', 'c0', 'c1']) { this[k][i * 3] = this[k][j * 3]; this[k][i * 3 + 1] = this[k][j * 3 + 1]; this[k][i * 3 + 2] = this[k][j * 3 + 2]; }
  }
  update(dt) {
    const pa = this.aPos.array, ca = this.aCol.array, sa = this.aSize.array, ta = this.aTile.array, ra = this.aRot.array;
    for (let i = 0; i < this.n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.kill(i); i--; continue; }
      const i3 = i * 3, d = Math.max(0, 1 - this.drag[i] * dt);
      this.V[i3] *= d; this.V[i3 + 1] = this.V[i3 + 1] * d - this.grav[i] * dt; this.V[i3 + 2] *= d;
      this.P[i3] += this.V[i3] * dt; this.P[i3 + 1] += this.V[i3 + 1] * dt; this.P[i3 + 2] += this.V[i3 + 2] * dt;
      if (this.bounce[i] > 0 && this.P[i3 + 1] < 0.03) { this.P[i3 + 1] = 0.03; this.V[i3 + 1] = Math.abs(this.V[i3 + 1]) * this.bounce[i]; this.V[i3] *= 0.6; this.V[i3 + 2] *= 0.6; }
      this.rot[i] += this.vrot[i] * dt;
      const t = 1 - this.life[i] / this.maxl[i]; // 0→1
      const fade = (this.fin[i] > 0 ? Math.min(1, t / this.fin[i]) : 1) * (t > 0.6 ? (1 - t) / 0.4 : 1);
      pa[i3] = this.P[i3]; pa[i3 + 1] = this.P[i3 + 1]; pa[i3 + 2] = this.P[i3 + 2];
      const i4 = i * 4; ca[i4] = this.c0[i3] + (this.c1[i3] - this.c0[i3]) * t; ca[i4 + 1] = this.c0[i3 + 1] + (this.c1[i3 + 1] - this.c0[i3 + 1]) * t; ca[i4 + 2] = this.c0[i3 + 2] + (this.c1[i3 + 2] - this.c0[i3 + 2]) * t; ca[i4 + 3] = this.a0[i] * fade;
      sa[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(t); ta[i] = this.tile[i]; ra[i] = this.rot[i];
    }
    this.geo.setDrawRange(0, this.n);
    for (const a of [this.aPos, this.aCol, this.aSize, this.aTile, this.aRot]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, this.n) * a.itemSize); a.needsUpdate = true; }
  }
}

// ───────────────────────────── decals (instanced ring buffers) ─────────────────────────────
class DecalPool {
  constructor(max, map, size, opts = {}) {
    this.max = max; this.next = 0; this.used = 0;
    const g = new THREE.PlaneGeometry(size, size);
    this.mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...opts });
    this.mesh = new THREE.InstancedMesh(g, this.mat, max); this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.name = 'fx_decals';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  add(point, normal, scale = 1) {
    const i = this.next; this.next = (this.next + 1) % this.max; this.used = Math.min(this.max, this.used + 1);
    _q.setFromUnitVectors(_z, normal); _q2.setFromAxisAngle(_z, Math.random() * TAU); _q.multiply(_q2);
    _p.copy(point).addScaledVector(normal, 0.012); _s.setScalar(scale * (0.8 + Math.random() * 0.4));
    _m.compose(_p, _q, _s); this.mesh.setMatrixAt(i, _m); this.mesh.count = this.used; this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { this.next = 0; this.used = 0; this.mesh.count = 0; }
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _z = new THREE.Vector3(0, 0, 1), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();

// ───────────────────────────── ambient weather ─────────────────────────────
const W_VS = `
attribute float aSeed;
uniform float uTime, uSpeed, uScale, uSize, uWobble; uniform vec3 uCam, uBox, uDrift;
varying float vA;
void main(){
  vec3 p = position;
  float k = 0.7 + 0.6 * fract(aSeed * 13.17);
  p.y -= uTime * uSpeed * k;
  p += uDrift * uTime * (0.6 + 0.4 * fract(aSeed * 7.31)) + vec3(sin(uTime * 0.9 + aSeed * 20.0), 0.0, cos(uTime * 0.7 + aSeed * 11.0)) * uWobble;
  vec3 base = uCam - uBox * 0.5;
  p = base + mod(p - base, uBox);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize * uScale / max(0.1, -mv.z), 0.0, 64.0);
  float d = length(p.xz - uCam.xz);
  vA = smoothstep(uBox.x * 0.5, uBox.x * 0.25, d) * smoothstep(0.2, 1.2, -mv.z) * (0.55 + 0.45 * fract(aSeed * 3.7));
}`;
const W_FS = `
uniform sampler2D uMap; uniform vec3 uColor; uniform float uOpacity; varying float vA;
void main(){ vec4 t = texture2D(uMap, gl_PointCoord); float a = t.a * vA * uOpacity; if (a < 0.01) discard; gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const WEATHER = {
  snow: { n: 1600, speed: 1.3, size: 0.09, wobble: 0.6, drift: [0.4, 0, 0.2], color: '#eef4ff', op: 0.9, box: [36, 18, 36] },
  rain: { n: 2200, speed: 17, size: 0.55, wobble: 0.0, drift: [1.2, 0, 0.5], color: '#a9bfd6', op: 0.5, box: [30, 16, 30], tex: 'rain' },
  dust: { n: 500, speed: 0.12, size: 0.05, wobble: 0.5, drift: [1.6, 0, 0.6], color: '#f0d8b0', op: 0.45, box: [30, 10, 30] },
  motes: { n: 260, speed: 0.04, size: 0.035, wobble: 0.35, drift: [0.1, 0, 0.05], color: '#fff2d8', op: 0.4, box: [24, 6, 24] },
  embers: { n: 220, speed: -0.8, size: 0.06, wobble: 0.5, drift: [0.5, 0, 0.2], color: '#ff9a40', op: 0.9, box: [30, 12, 30], add: true },
};

// ───────────────────────────── module state ─────────────────────────────
let root = null, add = null, alpha = null, holes = null, cracks = null, scorch = null;
let flashes = [], flashMat = [], muzzleLight = null, boomLight = null, tracers = null, tracerList = [], shells = null, shellList = [], rings = [];
let weather = null, weatherFor = null, lastMuzzle = { t: -1, x: 0, y: 0, z: 0 };
let trauma = 0, shakeApplied = null;
let boomT = 0, boomI = 0, muzzleT = 0;
const MAX_TRACERS = 48, MAX_SHELLS = 40;
const C = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
const DUST_COL = { arctic: '#c9d2dc', neon: '#77737f', rig: '#8a8f94', desert: '#c9ab84', tower: '#cfc9bf', prison: '#8d8f8a', andes: '#8d8f96' };

export const fx = {
  init() {
    G.fx = this;
    try { build(); } catch (e) { console.error('[fx.init]', e); }
    bus.on('hit', (d) => { try { if (d?.point) this.impact(d.point, d.normal, d.surface); } catch (e) { console.error('[fx hit]', e); } });
    bus.on('blood', (d) => { try { if (d?.point) this.blood(d.point, d.dir); } catch (e) { console.error('[fx blood]', e); } });
    bus.on('explosion', (d) => { try { if (d?.pos) this.explosion(d.pos, d.radius || 5); } catch (e) { console.error('[fx explosion]', e); } });
    bus.on('shot', (d) => {
      try {
        if (!d?.pos || d.by !== 'enemy' || d.silenced) return;
        const t = performance.now() / 1000; if (t - lastMuzzle.t < 0.06 && Math.hypot(lastMuzzle.x - d.pos.x, lastMuzzle.z - d.pos.z) < 2.5) return;
        const p = _v3.copy(d.pos); if (p.y < 0.6) p.y += 1.35; this.muzzle(p, d.dir || null, { small: true, light: false });
      } catch (e) { console.error('[fx shot]', e); }
    });
  },

  // ─── public API ───
  muzzle(pos, dir, o = {}) {
    if (!root || !pos) return;
    lastMuzzle = { t: performance.now() / 1000, x: pos.x, y: pos.y, z: pos.z };
    const f = flashes.find((s) => s.userData.life <= 0) || flashes[0];
    f.position.copy(pos); if (dir) f.position.addScaledVector(dir, 0.08);
    const sc = (o.small ? 0.45 : o.scale || 0.6) * (0.8 + Math.random() * 0.4); f.scale.set(sc, sc, sc);
    f.material.rotation = Math.random() * TAU; f.userData.life = 0.055; f.userData.max = 0.055; f.visible = true;
    if (o.light !== false) { muzzleLight.position.copy(pos); muzzleLight.intensity = o.small ? 6 : 14; muzzleT = 0.06; }
    // wisp of smoke + a couple of sparks
    const d = dir || _v.set(0, 0, 0);
    alpha.spawn(pos.x, pos.y, pos.z, d.x * 1.2 + rand(-0.2, 0.2), 0.4 + rand(0, 0.3), d.z * 1.2 + rand(-0.2, 0.2), rand(0.4, 0.8), 0.06, 0.35, [0.75, 0.75, 0.75], null, 0.16, 1, 2.5, -0.3, 0, rand(-1, 1));
    for (let i = 0; i < 2; i++) add.spawn(pos.x, pos.y, pos.z, d.x * 6 + rand(-1.5, 1.5), d.y * 6 + rand(-1, 1.5), d.z * 6 + rand(-1.5, 1.5), rand(0.06, 0.14), 0.04, 0.02, [3, 2, 0.8], [2, 0.6, 0.1], 1, 2, 1, 4);
  },
  tracer(a, b, color = '#ffd27a') {
    if (!root || !a || !b) return;
    const len = a.distanceTo(b); if (len < 0.5) return;
    let t = tracerList.find((q) => !q.alive); if (!t) t = tracerList[(Math.random() * MAX_TRACERS) | 0];
    t.a.copy(a); t.b.copy(b); t.dir.subVectors(b, a).normalize(); t.len = len; t.age = 0; t.alive = true;
    t.speed = 260; t.streak = Math.min(5, Math.max(1.2, len * 0.25)); t.col.set(color).multiplyScalar(2.2);
  },
  shell(pos, dir) {
    if (!root || !pos) return;
    let s = shellList.find((q) => !q.alive); if (!s) s = shellList[(Math.random() * MAX_SHELLS) | 0];
    const d = dir || _v.set(1, 0, 0);
    s.p.copy(pos); s.v.set(d.x * rand(1.6, 2.6) + rand(-0.3, 0.3), rand(1.6, 2.6), d.z * rand(1.6, 2.6) + rand(-0.3, 0.3));
    s.q.setFromEuler(new THREE.Euler(rand(0, TAU), rand(0, TAU), 0)); s.w.set(rand(-20, 20), rand(-20, 20), rand(-20, 20)); s.life = 2.5; s.alive = true; s.rest = false;
  },
  shake(amt = 0.3) { trauma = clamp(trauma + amt, 0, 1); },

  impact(point, normal, surface = 'wall') {
    if (!root) return;
    const n = normal || _v2.set(0, 1, 0), px = point.x + n.x * 0.03, py = point.y + n.y * 0.03, pz = point.z + n.z * 0.03;
    const sp = (k) => [n.x * k + rand(-k, k) * 0.6, n.y * k + rand(-k, k) * 0.6 + k * 0.2, n.z * k + rand(-k, k) * 0.6];
    const dust = C(DUST_COL[G.mission?.theme] || '#9a9894');
    const onDoor = (() => { const ch = G.world?.cellAt?.(point.x - n.x * 0.1, point.z - n.z * 0.1); return ch === 'D' || ch === 'R' || ch === 'B' || ch === 'X'; })();
    if (surface === 'flesh') { this.blood(point, n); return; }
    if (surface === 'metal') {
      for (let i = 0; i < 9; i++) { const v = sp(rand(3, 8)); add.spawn(px, py, pz, v[0], v[1], v[2], rand(0.18, 0.45), 0.05, 0.03, [3, 2.2, 1], [2.2, 0.7, 0.1], 1, 2, 1.5, 9, 0.3); }
      add.spawn(px, py, pz, 0, 0, 0, 0.06, 0.5, 0.7, [2.5, 1.8, 1], null, 0.9, 0);
      alpha.spawn(px, py, pz, n.x * 0.5, 0.3 + n.y * 0.3, n.z * 0.5, rand(0.5, 0.9), 0.15, 0.6, [0.5, 0.5, 0.52], null, 0.25, 1, 2, -0.2, 0, rand(-1, 1));
      if (!onDoor) holes.add(point, n, 0.85);
    } else if (surface === 'glass') {
      for (let i = 0; i < 12; i++) { const v = sp(rand(1.5, 4)); add.spawn(px, py, pz, v[0], v[1], v[2], rand(0.4, 0.9), 0.04, 0.03, [1.6, 1.9, 2.2], [0.6, 0.8, 1], 1, 2, 0.5, 9.8, 0.25, rand(-10, 10)); }
      cracks.add(point, n, 1);
    } else if (surface === 'snow') {
      for (let i = 0; i < 7; i++) { const v = sp(rand(0.6, 2.2)); alpha.spawn(px, py, pz, v[0], v[1], v[2], rand(0.5, 1.1), 0.12, 0.7, [0.95, 0.97, 1], null, 0.55, 1, 3, 1.2, 0, rand(-1, 1)); }
    } else if (surface === 'water') {
      for (let i = 0; i < 10; i++) alpha.spawn(px, py, pz, rand(-1, 1), rand(2, 4), rand(-1, 1), rand(0.4, 0.7), 0.06, 0.04, [0.8, 0.9, 1], null, 0.7, 0, 0.5, 9.8);
    } else { // concrete / generic wall
      for (let i = 0; i < 4; i++) { const v = sp(rand(0.4, 1.4)); alpha.spawn(px, py, pz, v[0], v[1], v[2], rand(0.5, 1.0), 0.1, 0.55, dust, null, 0.5, 1, 2.5, -0.1, 0, rand(-1.5, 1.5)); }
      for (let i = 0; i < 6; i++) { const v = sp(rand(2, 5)); alpha.spawn(px, py, pz, v[0], v[1], v[2], rand(0.4, 0.8), 0.035, 0.03, [0.2, 0.19, 0.18], null, 1, 0, 0.5, 9.8, 0.3); }
      for (let i = 0; i < 2; i++) { const v = sp(rand(3, 6)); add.spawn(px, py, pz, v[0], v[1], v[2], rand(0.08, 0.16), 0.04, 0.02, [2.5, 1.8, 0.9], null, 1, 2, 1, 6); }
      if (!onDoor) holes.add(point, n, 1);
    }
  },
  blood(point, dir) {
    if (!root || !point) return;
    const d = dir || _v.set(0, 0, 0);
    for (let i = 0; i < 7; i++) alpha.spawn(point.x, point.y, point.z, d.x * rand(0.5, 2) + rand(-0.6, 0.6), d.y * 1 + rand(-0.2, 0.9), d.z * rand(0.5, 2) + rand(-0.6, 0.6), rand(0.35, 0.7), 0.12, rand(0.4, 0.75), [0.45, 0.03, 0.04], [0.22, 0.02, 0.02], 0.55, 1, 3, 0.8, 0, rand(-2, 2));
    for (let i = 0; i < 6; i++) alpha.spawn(point.x, point.y, point.z, d.x * rand(1, 3) + rand(-1, 1), rand(0, 2), d.z * rand(1, 3) + rand(-1, 1), rand(0.3, 0.6), 0.04, 0.03, [0.5, 0.03, 0.03], null, 0.9, 0, 0.5, 9.8);
  },
  explosion(pos, radius = 5) {
    if (!root || !pos) return;
    const R = Math.max(2, radius), x = pos.x, y = Math.max(0.2, pos.y), z = pos.z, k = R / 5;
    // flash core
    add.spawn(x, y + 0.3, z, 0, 0, 0, 0.18, R * 0.9, R * 1.6, [3, 2.6, 2], [2.5, 1.2, 0.4], 1, 0);
    // fireballs
    for (let i = 0; i < 16; i++) {
      const a = rand(0, TAU), e = rand(-0.2, 1), sp = rand(2, 6) * k;
      add.spawn(x + rand(-0.3, 0.3), y + rand(0, 0.5), z + rand(-0.3, 0.3), Math.cos(a) * sp, Math.abs(e) * sp + 1.5, Math.sin(a) * sp, rand(0.45, 0.85), 0.8 * k, rand(2.2, 3.4) * k, [3, 2.2, 1.1], [1.6, 0.35, 0.05], 0.95, 3, 3.2, -1.5, 0, rand(-2, 2), 0.05);
    }
    // smoke
    for (let i = 0; i < 16; i++) {
      const a = rand(0, TAU), sp = rand(0.8, 2.5) * k;
      alpha.spawn(x + rand(-1, 1) * k, y + rand(0, 1) * k, z + rand(-1, 1) * k, Math.cos(a) * sp, rand(0.8, 2.2), Math.sin(a) * sp, rand(2.2, 3.8), 1.4 * k, rand(4.5, 7) * k, [0.16, 0.15, 0.15], [0.32, 0.31, 0.31], 0.7, 1, 0.9, -0.25, 0, rand(-0.6, 0.6), 0.15);
    }
    // sparks / embers
    for (let i = 0; i < 34; i++) { const a = rand(0, TAU), e = rand(0.1, 1), sp = rand(6, 16) * Math.sqrt(k); add.spawn(x, y + 0.2, z, Math.cos(a) * sp * (1 - e * 0.5), e * sp, Math.sin(a) * sp * (1 - e * 0.5), rand(0.5, 1.4), 0.08, 0.05, [3, 2.2, 1], [2.4, 0.5, 0.05], 1, 2, 0.8, 9.8, 0.35); }
    // debris chunks
    for (let i = 0; i < 16; i++) { const a = rand(0, TAU), sp = rand(3, 9) * Math.sqrt(k); alpha.spawn(x, y + 0.2, z, Math.cos(a) * sp, rand(3, 9), Math.sin(a) * sp, rand(1, 2), rand(0.06, 0.14), 0.08, [0.1, 0.09, 0.08], null, 1, 0, 0.3, 14, 0.35); }
    // shockwave ring
    const ring = rings.find((r) => r.userData.life <= 0) || rings[0];
    ring.position.set(x, Math.min(y, 0.2) + 0.06, z); ring.userData.life = 0.5; ring.userData.max = 0.5; ring.userData.R = R * 2.6; ring.visible = true;
    // light + scorch + shake
    boomLight.position.set(x, y + 1, z); boomI = 60 * k; boomLight.intensity = boomI; boomT = 0.45;
    if (y < 1.5) scorch.add(_v.set(x, 0.01, z), _v2.set(0, 1, 0), R * 0.55);
    const pp = G.player?.pos; const dist = pp ? Math.hypot(pp.x - x, pp.z - z) : 10;
    this.shake(clamp(1.1 - dist / (R * 4.5), 0, 0.9));
  },

  update(dt) {
    if (!root) return;
    try {
      const cam = G.camera;
      // undo last frame's shake if nobody re-set the camera (e.g. paused/dead states)
      if (shakeApplied) {
        const s = shakeApplied;
        if (cam.rotation.x === s.rx && cam.rotation.y === s.ry && cam.rotation.z === s.rz) { cam.rotation.x -= s.dx; cam.rotation.y -= s.dy; cam.rotation.z -= s.dz; }
        if (cam.position.x === s.px && cam.position.y === s.py && cam.position.z === s.pz) { cam.position.x -= s.ox; cam.position.y -= s.oy; cam.position.z -= s.oz; }
        shakeApplied = null;
      }
      ensureWeather();
      // uniforms
      const h = G.renderer.getDrawingBufferSize(_v).y, scale = h * cam.projectionMatrix.elements[5] / 2, fog = G.scene.fog;
      for (const s of [add, alpha]) { s.uni.uScale.value = scale; if (fog) { s.uni.uFogNear.value = fog.near; s.uni.uFogFar.value = fog.far; s.uni.uFogColor.value.copy(fog.color); } else { s.uni.uFogNear.value = 1e4; s.uni.uFogFar.value = 2e4; } }
      add.update(dt); alpha.update(dt);
      if (weather) { const u = weather.material.uniforms; u.uTime.value += dt; u.uCam.value.copy(cam.position); u.uScale.value = scale; }
      // flashes / lights
      for (const f of flashes) { if (f.userData.life > 0) { f.userData.life -= dt; f.material.opacity = Math.max(0, f.userData.life / f.userData.max); if (f.userData.life <= 0) f.visible = false; } }
      if (muzzleT > 0) { muzzleT -= dt; if (muzzleT <= 0) muzzleLight.intensity = 0; else muzzleLight.intensity *= 0.6; }
      if (boomT > 0) { boomT -= dt; boomLight.intensity = Math.max(0, boomI * (boomT / 0.45) ** 2); if (boomT <= 0) boomLight.intensity = 0; }
      for (const r of rings) { if (r.userData.life > 0) { r.userData.life -= dt; const t = 1 - r.userData.life / r.userData.max, s = 0.3 + r.userData.R * Math.sqrt(t); r.scale.set(s, s, s); r.material.opacity = (1 - t) * 0.8; if (r.userData.life <= 0) r.visible = false; } }
      updateTracers(dt, cam); updateShells(dt);
      // camera shake (after player set the camera this frame)
      trauma = Math.max(0, trauma - dt * 1.35);
      const s = trauma * trauma;
      if (s > 0.0004 && G.state !== 'paused') {
        const t = performance.now() / 1000;
        const n1 = Math.sin(t * 37.1) * 0.6 + Math.sin(t * 23.3 + 1.3) * 0.4, n2 = Math.sin(t * 31.7 + 2.1) * 0.6 + Math.sin(t * 19.9) * 0.4, n3 = Math.sin(t * 27.3 + 4.2) * 0.6 + Math.sin(t * 41.1) * 0.4;
        const sa = { dx: n1 * 0.045 * s, dy: n2 * 0.045 * s, dz: n3 * 0.06 * s, ox: n2 * 0.09 * s, oy: n3 * 0.07 * s, oz: n1 * 0.09 * s };
        cam.rotation.x += sa.dx; cam.rotation.y += sa.dy; cam.rotation.z += sa.dz; cam.position.x += sa.ox; cam.position.y += sa.oy; cam.position.z += sa.oz;
        shakeApplied = { ...sa, rx: cam.rotation.x, ry: cam.rotation.y, rz: cam.rotation.z, px: cam.position.x, py: cam.position.y, pz: cam.position.z };
      }
    } catch (e) { console.error('[fx.update]', e); }
  },

  clear() {
    if (!root) return;
    add.n = 0; alpha.n = 0; add.geo.setDrawRange(0, 0); alpha.geo.setDrawRange(0, 0);
    holes.clear(); cracks.clear(); scorch.clear();
    for (const f of flashes) { f.userData.life = 0; f.visible = false; }
    for (const r of rings) { r.userData.life = 0; r.visible = false; }
    for (const t of tracerList) t.alive = false; tracers.count = 0;
    for (const s of shellList) s.alive = false; shells.count = 0;
    muzzleLight.intensity = 0; boomLight.intensity = 0; muzzleT = boomT = 0; trauma = 0; shakeApplied = null;
    dropWeather();
  },
  get liveParticles() { return add ? add.n + alpha.n : 0; },
};

function build() {
  root = new THREE.Group(); root.name = 'fx'; G.scene.add(root);
  const hi = G.settings.quality === 'high', atlas = atlasTex();
  add = new PSys(hi ? 900 : 450, true, atlas); alpha = new PSys(hi ? 700 : 350, false, atlas);
  root.add(alpha.points, add.points);
  holes = new DecalPool(80, holeTex('hole'), 0.16); cracks = new DecalPool(24, holeTex('glass'), 0.32); scorch = new DecalPool(16, holeTex('scorch'), 2, {});
  root.add(holes.mesh, cracks.mesh, scorch.mesh);
  const ft = flashTex();
  for (let i = 0; i < 6; i++) { const m = new THREE.SpriteMaterial({ map: ft, color: new THREE.Color(2.2, 1.9, 1.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }); const s = new THREE.Sprite(m); s.visible = false; s.userData.life = 0; s.renderOrder = 13; flashes.push(s); flashMat.push(m); root.add(s); }
  muzzleLight = new THREE.PointLight('#ffc070', 0, 9, 2); boomLight = new THREE.PointLight('#ff8a3a', 0, 30, 1.6); root.add(muzzleLight, boomLight);
  // tracers
  const tg = new THREE.PlaneGeometry(1, 1);
  tracers = new THREE.InstancedMesh(tg, new THREE.MeshBasicMaterial({ map: tracerTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }), MAX_TRACERS);
  tracers.count = 0; tracers.frustumCulled = false; tracers.renderOrder = 14; tracers.instanceMatrix.setUsage(THREE.DynamicDrawUsage); tracers.name = 'fx_tracers';
  for (let i = 0; i < MAX_TRACERS; i++) { tracers.setColorAt(i, new THREE.Color(1, 1, 1)); tracerList.push({ alive: false, a: new THREE.Vector3(), b: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0, age: 0, speed: 260, streak: 3, col: new THREE.Color() }); }
  root.add(tracers);
  // shells
  const sg = new THREE.CylinderGeometry(0.0055, 0.0055, 0.028, 6); sg.rotateZ(Math.PI / 2);
  shells = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({ color: '#c9a04a', metalness: 0.9, roughness: 0.3 }), MAX_SHELLS);
  shells.count = 0; shells.frustumCulled = false; shells.instanceMatrix.setUsage(THREE.DynamicDrawUsage); shells.name = 'fx_shells';
  for (let i = 0; i < MAX_SHELLS; i++) shellList.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), life: 0, rest: false });
  root.add(shells);
  // shockwave rings
  const rt = ringTex(), rg = new THREE.PlaneGeometry(1, 1); rg.rotateX(-Math.PI / 2);
  for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ map: rt, color: new THREE.Color(2, 1.4, 0.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); m.visible = false; m.userData.life = 0; m.renderOrder = 12; rings.push(m); root.add(m); }
}

const _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3(), _mid = new THREE.Vector3(), _tc = new THREE.Color();
function updateTracers(dt, cam) {
  let n = 0;
  for (let i = 0; i < MAX_TRACERS; i++) {
    const t = tracerList[i]; if (!t.alive) continue;
    t.age += dt; const head = Math.min(t.len, t.age * t.speed), tail = Math.max(0, head - t.streak);
    if (tail >= t.len - 0.01) { t.alive = false; continue; }
    const hl = head - tail; if (hl < 0.01) continue;
    _mid.copy(t.a).addScaledVector(t.dir, (head + tail) / 2);
    _Y.copy(t.dir).multiplyScalar(hl);
    _Z.subVectors(cam.position, _mid); _X.crossVectors(t.dir, _Z).normalize().multiplyScalar(0.035 + Math.min(0.05, _Z.length() * 0.002));
    _Z.crossVectors(_X, _Y).normalize();
    _m.makeBasis(_X, _Y, _Z); _m.setPosition(_mid);
    tracers.setMatrixAt(n, _m); _tc.copy(t.col).multiplyScalar(head >= t.len ? 0.6 : 1); tracers.setColorAt(n, _tc); n++;
  }
  tracers.count = n; if (n) { tracers.instanceMatrix.needsUpdate = true; tracers.instanceColor.needsUpdate = true; }
}
const _sq = new THREE.Quaternion(), _sw = new THREE.Vector3(), _ss = new THREE.Vector3(1, 1, 1);
function updateShells(dt) {
  let n = 0;
  for (const s of shellList) {
    if (!s.alive) continue;
    s.life -= dt; if (s.life <= 0) { s.alive = false; continue; }
    if (!s.rest) {
      s.v.y -= 9.8 * dt; s.p.addScaledVector(s.v, dt);
      const ang = s.w.length(); if (ang > 0) { _sq.setFromAxisAngle(_sw.copy(s.w).normalize(), ang * dt); s.q.premultiply(_sq); }
      if (s.p.y < 0.012) { s.p.y = 0.012; s.v.y = Math.abs(s.v.y) * 0.35; s.v.x *= 0.55; s.v.z *= 0.55; s.w.multiplyScalar(0.5); if (s.v.y < 0.4) { s.rest = true; s.q.setFromEuler(new THREE.Euler(0, Math.random() * TAU, 0)); } }
    }
    _m.compose(s.p, s.q, _ss); shells.setMatrixAt(n++, _m);
  }
  shells.count = n; if (n) shells.instanceMatrix.needsUpdate = true;
}

function weatherKind() {
  const m = G.mission; if (!m) return null;
  if (m.ceiling) return 'motes';
  if (m.sky === 'storm' || m.theme === 'rig' || m.theme === 'neon') return 'rain';
  return { arctic: 'snow', andes: 'snow', desert: 'dust', prison: 'dust', tower: 'motes' }[m.theme] || null;
}
function ensureWeather() {
  if (weatherFor === G.mission) return;
  dropWeather(); weatherFor = G.mission;
  const kind = weatherKind(); if (!kind) return;
  const w = WEATHER[kind], hi = G.settings.quality === 'high', n = Math.floor(w.n * (hi ? 1 : 0.45));
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos[i * 3] = Math.random() * w.box[0]; pos[i * 3 + 1] = Math.random() * w.box[1]; pos[i * 3 + 2] = Math.random() * w.box[2]; seed[i] = Math.random(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const col = kind === 'dust' && G.mission?.theme === 'prison' ? '#b8b0a0' : w.color;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSpeed: { value: w.speed }, uScale: { value: 500 }, uSize: { value: w.size }, uWobble: { value: w.wobble }, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(...w.box) }, uDrift: { value: new THREE.Vector3(...w.drift) }, uMap: { value: weatherTex(w.tex) }, uColor: { value: new THREE.Color(col) }, uOpacity: { value: w.op } },
    vertexShader: W_VS, fragmentShader: W_FS, transparent: true, depthWrite: false, blending: w.add ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  weather = new THREE.Points(g, mat); weather.frustumCulled = false; weather.renderOrder = 10; weather.name = 'fx_weather_' + kind; root.add(weather);
}
function dropWeather() {
  if (weather) { root.remove(weather); weather.geometry.dispose(); weather.material.uniforms.uMap.value.dispose(); weather.material.dispose(); weather = null; }
  weatherFor = null;
}

export default fx;
