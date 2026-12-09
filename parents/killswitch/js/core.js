// KILLSWITCH core — shared state, event bus, helpers. ARCHITECT-OWNED.
import * as THREE from 'three';
export { THREE };

export const T = 4;          // tile size (m)
export const EYE = 1.65;     // standing eye height
export const CROUCH_EYE = 1.0;

export const G = {
  renderer: null, scene: null, camera: null, clock: null,
  time: 0, dt: 0, mission: null, missionIndex: 0, difficulty: 1,
  paused: false, state: 'menu',
  settings: { quality: 'high', sens: 1.0, invertY: false, volume: 0.8, music: 0.5, aimAssist: true, subtitles: true, fov: 72 },
  isTouch: false,
  stats: null,
  // module slots (set by each module's init)
  main: null, world: null, fx: null, input: null, player: null, weapons: null,
  enemies: null, missions: null, ui: null, audio: null,
};
if (typeof window !== 'undefined') window.G = G; // debugging / tests

const handlers = new Map();
export const bus = {
  on(name, fn) { if (!handlers.has(name)) handlers.set(name, new Set()); handlers.get(name).add(fn); return () => bus.off(name, fn); },
  off(name, fn) { handlers.get(name)?.delete(fn); },
  emit(name, data) {
    const set = handlers.get(name); if (!set) return;
    for (const fn of [...set]) { try { fn(data); } catch (e) { console.error(`[bus:${name}]`, e); } }
  },
};

export function newStats() {
  return { kills: 0, headshots: 0, shotsFired: 0, shotsHit: 0, alarms: 0, timeStart: 0, damageTaken: 0, intel: 0, intelTotal: 0, stealth: true, civilians: 0 };
}

export const cellToWorld = (c, r, y = 0) => new THREE.Vector3(c * T + T / 2, y, r * T + T / 2);
export const worldToCell = (x, z) => [Math.floor(x / T), Math.floor(z / T)];
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const dist2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const angleDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
// yaw (radians, three.js convention: 0 → −Z, + turns left) from a direction on XZ
export const yawFromDir = (dx, dz) => Math.atan2(-dx, -dz);
export const dirFromYaw = (yaw) => new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
export const DIFF = { names: ['Recruit', 'Operative', 'Ghost'], playerDmg: [0.6, 1, 1.6], enemyAcc: [0.55, 0.8, 1.05], reaction: [1.0, 0.7, 0.45] };
