// KILLSWITCH player — movement, camera, health/armor, aim assist, death cam. PLAYER agent.
// API per CONTRACT.md plus extras:
//   player.bob {phase, amt}       — read by weapons for viewmodel bob
//   player.speed                  — horizontal speed m/s
//   player.aimTarget              — {enemy, part} under/near the crosshair or null (UI can tint crosshair)
//   player.wants(kind, id)        — world may ask before collecting a pickup (health/armor full → false)
//   player.eyeHeight              — current (crouch-lerped) eye height
import { THREE, G, bus, EYE, CROUCH_EYE, clamp, lerp, angleDiff, DIFF } from './core.js';

const RADIUS = 0.35;
const SPEED_RUN = 5.2, SPEED_WALK = 2.4, SPEED_CROUCH = 2.0;
const LOOK_K = 0.0022; // radians per mouse pixel at sens 1
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpDir = new THREE.Vector3();
const HOSTILE_SKIP = new Set(['civilian', 'ally', 'target']);

function worldMove(pos, dx, dz) {
  const w = G.world;
  const mc = w && w.moveCircle;
  // stub modules expose zero-arity functions; only trust a real implementation
  if (typeof mc === 'function' && mc.length >= 2) {
    try { mc.call(w, pos, RADIUS, dx, dz); return; } catch (e) { console.error('[player.moveCircle]', e); }
  }
  pos.x += dx; pos.z += dz;
}

export const player = {
  pos: new THREE.Vector3(6, 0, 6),
  yaw: 0, pitch: 0, roll: 0,
  health: 100, armor: 0, alive: true,
  crouching: false, moving: false,
  velocity: new THREE.Vector3(),
  keys: new Set(),
  speed: 0,
  eyeHeight: EYE,
  bob: { phase: 0, amt: 0 },
  aimTarget: null,
  _died: false, _deathT: 0, _stepIdx: 0, _bobX: 0, _bobY: 0, _assistSlow: 1, _lastDamageT: -9,

  init() {
    G.player = this;
    bus.on('pickup', (p) => this._onPickup(p));
    bus.on('explosion', (x) => this._onExplosion(x));
  },

  get eye() { return new THREE.Vector3(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z); },

  reset(spawn, loadout) {
    const s = spawn || {};
    if (s.pos) this.pos.copy(s.pos); else this.pos.set(6, 0, 6);
    this.pos.y = 0;
    this.yaw = s.yaw || 0; this.pitch = 0; this.roll = 0;
    this.health = 100; this.armor = clamp((loadout && loadout.armor) || 0, 0, 100);
    this.alive = true; this._died = false; this._deathT = 0;
    this.crouching = false; this.moving = false; this.velocity.set(0, 0, 0); this.speed = 0;
    this.keys = new Set(); this.eyeHeight = EYE; this.bob.phase = 0; this.bob.amt = 0;
    this.aimTarget = null; this._assistSlow = 1;
    G.input?.resetState?.();
    try { G.weapons?.reset?.(loadout || {}); } catch (e) { console.error('[player→weapons.reset]', e); }
    this._applyCamera(0);
  },

  wants(kind, id) {
    if (kind === 'health') return this.health < 100;
    if (kind === 'armor') return this.armor < 100;
    if (kind === 'ammo' || kind === 'grenade' || kind === 'weapon') return G.weapons?.wants ? G.weapons.wants(kind, id) : true;
    return true;
  },

  heal(n) { if (!this.alive) return; this.health = clamp(this.health + (n || 0), 0, 100); },
  addArmor(n) { if (!this.alive) return; this.armor = clamp(this.armor + (n || 0), 0, 100); },

  damage(amount, fromPos) {
    if (!this.alive || !(amount > 0)) return;
    if (G.state !== 'playing') return;
    const mul = (DIFF && DIFF.playerDmg && DIFF.playerDmg[G.difficulty]) ?? [0.6, 1, 1.6][G.difficulty] ?? 1;
    const dmg = amount * mul;
    const absorbed = Math.min(this.armor, dmg * (2 / 3));
    this.armor = Math.max(0, this.armor - absorbed);
    this.health = Math.max(0, this.health - (dmg - absorbed));
    if (G.stats) G.stats.damageTaken = (G.stats.damageTaken || 0) + dmg;
    this._lastDamageT = G.time;
    // small view flinch away from the source
    this._flinch = Math.min(0.05, 0.012 + dmg * 0.0009);
    bus.emit('player:damaged', { amount: dmg, fromPos: fromPos ? fromPos.clone?.() || fromPos : null });
    G.input?.rumble?.(Math.min(1, 0.3 + dmg / 60), 120);
    if (this.health <= 0) this._die();
  },

  _die() {
    if (this._died) return;
    this.alive = false; this._died = true; this._deathT = 0; this.health = 0;
    this._deathRollDir = Math.random() < 0.5 ? -1 : 1;
    this._deathPitch0 = this.pitch;
    bus.emit('player:died', {});
  },

  _onPickup(p) {
    if (!p) return;
    const amt = p.amount;
    if (p.kind === 'health') this.heal(amt || 25);
    else if (p.kind === 'armor') this.addArmor(amt || 50);
    else if (p.kind === 'key' && p.id) this.keys.add(String(p.id));
  },

  _onExplosion(x) {
    if (!x || !x.pos || !this.alive || !(x.damage > 0)) return;
    const r = x.radius || 6;
    const c = tmpV.set(this.pos.x, this.pos.y + 1.0, this.pos.z);
    const d = c.distanceTo(x.pos);
    if (d >= r) return;
    let f = 1 - d / r; f = f * f * 0.65 + f * 0.35;
    // cover check: a wall between you and the blast soaks most of it
    try {
      const los = G.world?.lineOfSight?.(tmpV2.copy(x.pos).setY(Math.max(x.pos.y, 0.3)), c);
      if (los === false) f *= 0.25;
    } catch {}
    const dmg = x.damage * f * (x.by === 'player' ? 0.7 : 1);
    if (dmg > 0.5) this.damage(dmg, x.pos);
  },

  update(dt) {
    if (!dt) dt = 0.016;
    const inp = G.input || {};
    if (!this.alive) { this._deathCam(dt); return; }
    const playing = G.state === 'playing';

    // ---------- look
    const look = playing && inp.consumeLook ? inp.consumeLook() : { dx: 0, dy: 0 };
    if (!playing) inp.consumeLook?.();
    const sens = (G.settings?.sens ?? 1) * LOOK_K;
    const wScale = G.weapons?.lookScale ?? 1;
    this._aimAssist(dt, look);
    const k = sens * wScale * this._assistSlow;
    this.yaw -= look.dx * k;
    this.pitch -= look.dy * k * (G.settings?.invertY ? -1 : 1);
    this.pitch = clamp(this.pitch, -1.45, 1.45);
    if (this.yaw > Math.PI * 4 || this.yaw < -Math.PI * 4) this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));

    // ---------- crouch
    this.crouching = playing ? !!inp.crouch : this.crouching;
    const targetEye = this.crouching ? CROUCH_EYE : EYE;
    this.eyeHeight = lerp(this.eyeHeight, targetEye, 1 - Math.exp(-11 * dt));

    // ---------- move
    const mv = playing && inp.move ? inp.move : { x: 0, y: 0 };
    let mx = mv.x || 0, my = mv.y || 0;
    let mag = Math.hypot(mx, my);
    if (mag > 1) { mx /= mag; my /= mag; mag = 1; }
    let maxSpeed = this.crouching ? SPEED_CROUCH : (inp.walk ? SPEED_WALK : SPEED_RUN);
    const ads = G.weapons?.adsT || 0;
    maxSpeed *= lerp(1, 0.58, ads);
    maxSpeed *= G.weapons?.current?.moveMul ?? 1;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // forward (-sin, -cos), right (cos, -sin)
    const wx = (-sy * my + cy * mx) * maxSpeed;
    const wz = (-cy * my - sy * mx) * maxSpeed;
    const accelerating = mag > 0.01;
    const rate = accelerating ? 11 : 13;
    const a = 1 - Math.exp(-rate * dt);
    this.velocity.x += (wx - this.velocity.x) * a;
    this.velocity.z += (wz - this.velocity.z) * a;
    if (!accelerating && Math.hypot(this.velocity.x, this.velocity.z) < 0.05) this.velocity.x = this.velocity.z = 0;
    const ox = this.pos.x, oz = this.pos.z;
    const dx = this.velocity.x * dt, dz = this.velocity.z * dt;
    if (dx || dz) {
      worldMove(this.pos, dx, dz);
      // keep velocity consistent with what the world actually allowed (smooth wall slides, no sticky build-up)
      const ax = this.pos.x - ox, az = this.pos.z - oz;
      if (dt > 0) {
        if (Math.abs(ax - dx) > 1e-4) this.velocity.x = ax / dt;
        if (Math.abs(az - dz) > 1e-4) this.velocity.z = az / dt;
      }
    }
    this.speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.moving = this.speed > 0.4;

    // ---------- head bob + footsteps
    const dist = Math.hypot(this.pos.x - ox, this.pos.z - oz);
    const stride = this.crouching ? 0.62 : this.speed > 3.6 ? 0.82 : 0.7;
    this.bob.phase += (dist / stride) * Math.PI;
    const targetAmt = clamp(this.speed / SPEED_RUN, 0, 1);
    this.bob.amt = lerp(this.bob.amt, targetAmt, 1 - Math.exp(-8 * dt));
    const stepIdx = Math.floor(this.bob.phase / Math.PI);
    if (stepIdx !== this._stepIdx) {
      this._stepIdx = stepIdx;
      if (this.speed > 0.6 && playing) this._footstep();
    }

    // ---------- strafe roll
    const lateral = this.velocity.x * cy - this.velocity.z * sy; // +right
    const rollT = clamp(-lateral / SPEED_RUN, -1, 1) * 0.022 * (1 - ads * 0.7);
    this.roll = lerp(this.roll, rollT, 1 - Math.exp(-7 * dt));

    // ---------- use / interact
    if (playing && inp.use) { try { G.missions?.useHeld?.(dt); } catch (e) { console.error('[player→missions.useHeld]', e); } }

    this._applyCamera(dt);
    if (!playing) { try { G.weapons?.idleUpdate?.(dt); } catch {} }
  },

  _footstep() {
    const quiet = this.crouching ? 2.2 : this.speed < 2.8 ? 4 : 10;
    const p = this.pos.clone();
    bus.emit('noise', { pos: p, radius: quiet, kind: 'step', by: 'player' });
    bus.emit('footstep', { pos: p, volume: quiet / 10, crouch: this.crouching, surface: G.world?.surfaceAt?.(p.x, p.z) || G.mission?.theme || 'concrete', by: 'player' });
  },

  _applyCamera(dt) {
    const cam = G.camera; if (!cam) return;
    const ads = G.weapons?.adsT || 0;
    const amt = this.bob.amt * (1 - ads * 0.8) * (this.crouching ? 0.7 : 1);
    const ph = this.bob.phase;
    const bobY = (Math.cos(ph * 2) - 1) * 0.5 * 0.042 * amt;
    const bobX = Math.sin(ph) * 0.022 * amt;
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    cam.position.set(this.pos.x + cy * bobX, this.pos.y + this.eyeHeight + bobY, this.pos.z - sy * bobX);
    const punch = G.weapons?.punch;
    let fl = this._flinch || 0;
    if (fl > 0) this._flinch = Math.max(0, fl - dt * 0.25);
    cam.rotation.order = 'YXZ';
    cam.rotation.set(
      this.pitch + (punch ? punch.x : 0) + Math.sin(ph * 2) * 0.0035 * amt + fl,
      this.yaw + (punch ? punch.y : 0) + Math.sin(ph) * 0.002 * amt,
      this.roll + Math.sin(ph) * 0.004 * amt + (punch ? punch.z || 0 : 0),
    );
    cam.updateMatrixWorld();
  },

  _deathCam(dt) {
    this._deathT += dt;
    const t = clamp(this._deathT / 1.1, 0, 1);
    const e = 1 - Math.pow(1 - t, 3);
    this.eyeHeight = lerp(this.eyeHeight, 0.28, 1 - Math.exp(-4 * dt));
    this.roll = lerp(this.roll, 1.25 * (this._deathRollDir || 1), 1 - Math.exp(-3.2 * dt));
    this.pitch = lerp(this._deathPitch0 || 0, -0.35, e);
    this.velocity.multiplyScalar(Math.exp(-6 * dt));
    worldMove(this.pos, this.velocity.x * dt, this.velocity.z * dt);
    this.bob.amt = 0;
    G.input?.consumeLook?.();
    this._applyCamera(dt);
    try { G.weapons?.idleUpdate?.(dt); } catch {}
  },

  // ---------- aim assist: slowdown near targets + gentle magnetism while ADS (touch/pad by default)
  _aimAssist(dt, look) {
    this._assistSlow = lerp(this._assistSlow, 1, 1 - Math.exp(-10 * dt));
    this.aimTarget = null;
    const list = G.enemies?.list;
    if (!Array.isArray(list) || !list.length || !G.camera) return;
    const src = G.input?.source;
    const assistOn = G.settings?.aimAssist !== false && (G.isTouch || src === 'pad' || src === 'touch');
    const eye = tmpV.set(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z);
    const cp = Math.cos(this.pitch);
    tmpDir.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    let best = null, bestScore = 1e9, bestAng = 0, bestRad = 0, bestPt = null, bestPart = 'body';
    for (const e of list) {
      if (!e || !e.alive || !e.pos || HOSTILE_SKIP.has(e.type)) continue;
      const dx = e.pos.x - eye.x, dz = e.pos.z - eye.z;
      const flat = Math.hypot(dx, dz);
      if (flat > 45 || flat < 0.5) continue;
      const parts = e.type === 'drone' || e.type === 'camera' || e.type === 'turret'
        ? [['body', (e.pos.y || 0) + (e.type === 'drone' ? 0 : 0.2), 0.45]]
        : e.type === 'boss' ? [['body', (e.pos.y || 0) + 1.8, 1.1]]
        : [['head', (e.pos.y || 0) + (e.crouching ? 1.15 : 1.62), 0.22], ['body', (e.pos.y || 0) + (e.crouching ? 0.75 : 1.15), 0.4]];
      for (const [part, py, rad] of parts) {
        tmpV2.set(dx, py - eye.y, dz);
        const d = tmpV2.length();
        tmpV2.divideScalar(d);
        const ang = Math.acos(clamp(tmpV2.dot(tmpDir), -1, 1));
        const angR = Math.atan((rad + 0.35) / d) + 0.012; // assist cone: target size + margin
        if (ang > angR * 2.2) continue;
        const score = ang / angR + d * 0.004;
        if (score < bestScore) { bestScore = score; best = e; bestAng = ang; bestRad = angR; bestPt = [dx, py - eye.y, dz]; bestPart = part; }
      }
    }
    if (!best) return;
    let visible = true;
    try {
      const tgt = tmpV2.set(eye.x + bestPt[0], eye.y + bestPt[1], eye.z + bestPt[2]);
      const r = G.world?.lineOfSight?.(eye.clone(), tgt);
      if (r === false) visible = false;
    } catch {}
    if (!visible) return;
    if (bestAng < Math.atan(0.3 / Math.hypot(bestPt[0], bestPt[2])) + 0.01) this.aimTarget = { enemy: best, part: bestPart };
    if (!assistOn) return;
    // slowdown: strongest dead-on, fades to nothing at 2.2× cone
    const t = clamp(bestAng / (bestRad * 2.2), 0, 1);
    const slow = lerp(0.42, 1, t * t);
    this._assistSlow = Math.min(this._assistSlow, slow);
    // magnetism: gentle yaw pull while ADS (and only while the player is actively steering or ADS just engaged)
    const ads = G.weapons?.adsT || 0;
    if (ads > 0.5 && bestAng < bestRad * 1.6) {
      const targetYaw = Math.atan2(-bestPt[0], -bestPt[2]);
      const dyaw = angleDiff(this.yaw, targetYaw);
      const steering = Math.abs(look.dx) + Math.abs(look.dy) > 0.5 || this.speed > 0.5;
      const strength = (steering ? 3.2 : 1.6) * ads;
      this.yaw += clamp(dyaw, -0.2, 0.2) * (1 - Math.exp(-strength * dt));
      const targetPitch = Math.atan2(bestPt[1], Math.hypot(bestPt[0], bestPt[2]));
      this.pitch += (targetPitch - this.pitch) * (1 - Math.exp(-strength * 0.35 * dt));
    }
  },
};
