// KILLSWITCH audio — fully procedural Web Audio: SFX + adaptive original spy score. UI/AUDIO agent.
// No samples, no speech synthesis. Everything is oscillators, filtered noise and envelopes.
import { G, bus, clamp, angleDiff } from './core.js';

let ctx = null, master, comp, sfxBus, musicBus, musicVol, musicFade, musicLP, reverb, revIn, delayIn;
let noiseBuf = null, unlocked = false, paused = false;
const voices = []; // end times, for voice limiting
const MAX_VOICES = 40;

/* =============================================================================
   graph
   ============================================================================= */
function makeContext() {
  if (ctx) return true;
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ctx = new AC({ latencyHint: 'interactive' });
  } catch (e) { ctx = null; return false; }
  master = ctx.createGain();
  comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
  master.connect(comp); comp.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.connect(master);
  musicVol = ctx.createGain(); musicFade = ctx.createGain(); musicLP = ctx.createBiquadFilter();
  musicLP.type = 'lowpass'; musicLP.frequency.value = 20000; musicLP.Q.value = 0.5;
  musicBus = ctx.createGain(); musicBus.connect(musicLP); musicLP.connect(musicFade); musicFade.connect(musicVol); musicVol.connect(master);
  musicFade.gain.value = 0;
  // shared white noise (3s, reused by every noise voice)
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // reverb: generated stereo impulse
  reverb = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 1.9), ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const ch = ir.getChannelData(c); for (let i = 0; i < len; i++) { const t = i / len; ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.6) * (i < 300 ? i / 300 : 1); } }
  reverb.buffer = ir;
  revIn = ctx.createGain(); revIn.gain.value = 0.55; revIn.connect(reverb);
  const revOut = ctx.createGain(); revOut.gain.value = 0.5; reverb.connect(revOut); revOut.connect(master);
  // music delay (dotted-eighth echo for arps)
  delayIn = ctx.createGain();
  const dl = ctx.createDelay(1.5), fb = ctx.createGain(), dlf = ctx.createBiquadFilter();
  dl.delayTime.value = 0.34; fb.gain.value = 0.38; dlf.type = 'lowpass'; dlf.frequency.value = 2400;
  delayIn.connect(dl); dl.connect(dlf); dlf.connect(fb); fb.connect(dl); dlf.connect(musicBus);
  music_.delay = dl;
  // music layers
  for (const k of LAYERS) { const g = ctx.createGain(); g.gain.value = 0; g.connect(musicBus); music_.layer[k] = g; }
  music_.layer.arp.connect(delayIn);
  setVolumes();
  return true;
}

function setVolumes() {
  if (!ctx) return;
  const s = G.settings || {};
  const t = ctx.currentTime;
  master.gain.setTargetAtTime(clamp(+s.volume || 0, 0, 1) * 0.9, t, 0.05);
  musicVol.gain.setTargetAtTime(clamp(s.music ?? 0.5, 0, 1) * 0.55, t, 0.05);
}

/* =============================================================================
   synthesis primitives
   ============================================================================= */
function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + Math.max(0.005, d));
}
// filtered noise burst
function nz(t, dur, out, o = {}) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.playbackRate.value = o.rate || 1;
  let node = src;
  if (o.type) {
    const f = ctx.createBiquadFilter(); f.type = o.type; f.frequency.setValueAtTime(o.f || 1000, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide ?? dur));
    f.Q.value = o.q ?? 0.7; node.connect(f); node = f;
  }
  if (o.type2) { const f = ctx.createBiquadFilter(); f.type = o.type2; f.frequency.value = o.ff2 || 200; f.Q.value = 0.7; node.connect(f); node = f; }
  const g = ctx.createGain(); env(g, t, o.a ?? 0.001, o.g ?? 1, dur);
  node.connect(g); g.connect(out);
  const a = o.a ?? 0.001; const off = Math.random() * Math.max(0, noiseBuf.duration - dur - a - 0.1);
  src.start(t, off, dur + a + 0.05);
  return dur + a;
}
// oscillator voice
function osc(t, dur, out, o = {}) {
  const v = ctx.createOscillator(); v.type = o.type || 'sine';
  v.frequency.setValueAtTime(o.f || 440, t);
  if (o.f2) v.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide ?? dur));
  if (o.detune) v.detune.value = o.detune;
  let node = v;
  if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(o.lp, t); if (o.lp2) f.frequency.exponentialRampToValueAtTime(o.lp2, t + dur); f.Q.value = o.q ?? 0.8; node.connect(f); node = f; }
  const g = ctx.createGain(); const a = o.a ?? 0.002;
  if (o.hold) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.g ?? 0.5, t + a); g.gain.setValueAtTime(o.g ?? 0.5, t + a + o.hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + o.hold + dur); }
  else env(g, t, a, o.g ?? 0.5, dur);
  node.connect(g); g.connect(out);
  v.start(t); v.stop(t + a + (o.hold || 0) + dur + 0.05);
  return a + (o.hold || 0) + dur;
}
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

/* =============================================================================
   positional voice
   ============================================================================= */
function voiceOut(pos, vol = 1, o = {}) {
  let g = vol, pan = 0, lp = 0, wet = o.wet ?? 0.1;
  const pl = G.player;
  if (pos && pl && pl.pos && typeof pos.x === 'number' && typeof pl.pos.x === 'number') {
    const dx = pos.x - pl.pos.x, dz = pos.z - pl.pos.z, dy = (pos.y || 0) - (pl.pos.y || 0);
    const d = Math.hypot(dx, dz, dy * 0.5);
    const maxD = o.maxD ?? 80;
    if (d > maxD) return null;
    const att = 1 / (1 + Math.pow(d / (o.ref ?? 7), 1.35));
    g *= Math.max(att, o.floor ?? 0);
    if (d > 0.8) {
      const rel = angleDiff(typeof pl.yaw === 'number' ? pl.yaw : 0, Math.atan2(-dx, -dz)); // + = left
      pan = clamp(-Math.sin(rel), -1, 1) * 0.85 * clamp(d / 3, 0, 1);
      const behind = Math.abs(rel) > Math.PI / 2 ? 0.7 : 1;
      lp = clamp(16000 * Math.exp(-d / 32) * behind, 900, 16000);
      wet = Math.min(0.6, wet + d / 90);
    }
  }
  if (!Number.isFinite(g) || g < 0.003) return null;
  if (!Number.isFinite(pan)) pan = 0;
  if (!Number.isFinite(lp)) lp = 0;
  if (!Number.isFinite(wet)) wet = 0.1;
  const out = ctx.createGain(); out.gain.value = g;
  let head = out;
  if (lp && lp < 15000) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 0.5; out.connect(f); head = f; }
  if (ctx.createStereoPanner && pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; head.connect(p); p.connect(sfxBus); }
  else head.connect(sfxBus);
  if (wet > 0.01) { const s = ctx.createGain(); s.gain.value = wet; head.connect(s); s.connect(revIn); }
  return out;
}

/* =============================================================================
   sound recipes  (t = start time, o = output node, p = params) → duration
   ============================================================================= */
function gun(t, o, q) {
  let d = 0;
  if (q.crack) d = Math.max(d, nz(t, q.crackD ?? 0.03, o, { type: 'highpass', f: q.crack, g: q.crackG ?? 1 }));
  if (q.body) d = Math.max(d, nz(t, q.bodyD ?? 0.12, o, { type: q.bodyT || 'bandpass', f: q.body, f2: q.body2, q: q.bodyQ ?? 0.9, g: q.bodyG ?? 1 }));
  if (q.sub) d = Math.max(d, osc(t, q.subD ?? 0.12, o, { f: q.sub, f2: q.sub2 ?? 40, g: q.subG ?? 0.9, glide: (q.subD ?? 0.12) * 0.8 }));
  if (q.tail) d = Math.max(d, nz(t + 0.01, q.tailD ?? 0.4, o, { type: 'lowpass', f: q.tail, f2: q.tail2 ?? q.tail * 0.5, g: q.tailG ?? 0.3, a: 0.01 }));
  if (q.mech) nz(t + q.mech, 0.018, o, { type: 'highpass', f: 4500, g: q.mechG ?? 0.25 });
  return d;
}
const clack = (t, o, g = 0.4, f = 2600) => { nz(t, 0.035, o, { type: 'bandpass', f, q: 2, g }); osc(t, 0.03, o, { type: 'square', f: f * 0.24, g: g * 0.25, lp: 2000 }); return 0.05; };
const GUNS = {
  whisper: { body: 650, bodyT: 'lowpass', bodyD: 0.07, bodyG: 0.75, sub: 150, sub2: 55, subD: 0.06, subG: 0.55, tail: 420, tailD: 0.12, tailG: 0.08, mech: 0.012, mechG: 0.3, wet: 0.04 },
  vespa: { crack: 3600, crackG: 0.7, crackD: 0.022, body: 1500, bodyD: 0.065, bodyG: 0.8, sub: 170, sub2: 60, subD: 0.055, subG: 0.6, tail: 1800, tailD: 0.17, tailG: 0.22 },
  sentinel: { crack: 3000, crackG: 1, body: 850, bodyD: 0.12, sub: 125, sub2: 42, subD: 0.13, subG: 1, tail: 1150, tailD: 0.45, tailG: 0.34 },
  mauler: { crack: 2200, crackG: 1, crackD: 0.04, body: 2400, body2: 520, bodyT: 'lowpass', bodyD: 0.26, bodyG: 1.25, sub: 88, sub2: 30, subD: 0.3, subG: 1.3, tail: 900, tailD: 0.75, tailG: 0.45 },
  kestrel: { crack: 2600, crackG: 1.3, crackD: 0.035, body: 620, bodyD: 0.22, bodyG: 1.1, sub: 72, sub2: 28, subD: 0.42, subG: 1.2, tail: 760, tail2: 180, tailD: 1.5, tailG: 0.5 },
  hammer: { crack: 2400, crackG: 1, crackD: 0.035, body: 600, bodyD: 0.16, bodyG: 1.2, sub: 98, sub2: 34, subD: 0.18, subG: 1.2, tail: 950, tailD: 0.55, tailG: 0.4 },
};
const SND = {
  // ----- weapons
  shot(t, o, p) {
    const id = p.weapon || 'sentinel';
    if (id === 'knife') return nz(t, 0.15, o, { type: 'bandpass', f: 800, f2: 3800, q: 2.5, g: 0.6, a: 0.02 });
    if (id === 'frag' || id === 'pulse') return nz(t, 0.25, o, { type: 'bandpass', f: 400, f2: 1600, q: 1.5, g: 0.4, a: 0.04 });
    let q = GUNS[id] || GUNS.sentinel;
    if (p.silenced && id !== 'whisper') {
      if (id === 'kestrel') q = { ...q, crackG: 0.9, subG: 0.5, tailG: 0.28, tailD: 1.1, bodyG: 0.7 };
      else q = { ...GUNS.whisper, body: (q.body || 800) * 0.8 };
    }
    let d = gun(t, o, q);
    if (id === 'kestrel') { nz(t + 0.032, 0.03, o, { type: 'highpass', f: 4200, g: 0.45 }); if (p.by === 'player') { clack(t + 0.62, o, 0.32, 1800); clack(t + 0.82, o, 0.36, 2400); d = Math.max(d, 0.9); } }
    if (id === 'mauler' && p.by === 'player') { nz(t + 0.4, 0.09, o, { type: 'bandpass', f: 1400, q: 1.4, g: 0.35 }); clack(t + 0.47, o, 0.5, 1900); clack(t + 0.6, o, 0.5, 2600); d = Math.max(d, 0.7); }
    if (id === 'whisper' && p.by === 'player') clack(t + 0.045, o, 0.18, 3800);
    return d;
  },
  reload(t, o) { clack(t, o, 0.35, 2000); nz(t + 0.1, 0.12, o, { type: 'bandpass', f: 900, q: 1.2, g: 0.15 }); clack(t + 0.42, o, 0.5, 1500); return 0.5; },
  reload_done(t, o) { clack(t, o, 0.45, 1500); clack(t + 0.14, o, 0.4, 2700); return 0.2; },
  swap(t, o) { nz(t, 0.14, o, { type: 'bandpass', f: 1100, q: 0.8, g: 0.22, a: 0.03 }); clack(t + 0.12, o, 0.32, 2300); return 0.2; },
  empty(t, o) { return clack(t, o, 0.35, 3400); },
  throw(t, o) { return nz(t, 0.28, o, { type: 'bandpass', f: 350, f2: 1500, q: 1.6, g: 0.45, a: 0.05 }); },
  pin(t, o) { osc(t, 0.12, o, { f: 3400, g: 0.12, type: 'triangle' }); return clack(t, o, 0.25, 4200); },
  // ----- weapon handling (names called directly by weapons.js)
  dryfire(t, o) { return clack(t, o, 0.3, 3600); },
  reload_start(t, o) { return nz(t, 0.12, o, { type: 'bandpass', f: 1000, q: 1, g: 0.18, a: 0.02 }); },
  mag_out(t, o) { clack(t, o, 0.38, 1900); return nz(t + 0.02, 0.08, o, { type: 'bandpass', f: 700, q: 1.5, g: 0.15 }); },
  mag_in(t, o) { clack(t, o, 0.5, 1400); return clack(t + 0.05, o, 0.3, 2800); },
  slide(t, o) { nz(t, 0.07, o, { type: 'bandpass', f: 2600, f2: 1600, q: 1.5, g: 0.3 }); return clack(t + 0.08, o, 0.45, 2300); },
  charge(t, o) { nz(t, 0.09, o, { type: 'bandpass', f: 1800, f2: 1200, q: 1.5, g: 0.3 }); return clack(t + 0.11, o, 0.5, 2000); },
  pump(t, o) { nz(t, 0.09, o, { type: 'bandpass', f: 1400, q: 1.4, g: 0.35 }); clack(t + 0.07, o, 0.5, 1900); return clack(t + 0.2, o, 0.5, 2600); },
  bolt(t, o) { clack(t, o, 0.34, 1800); nz(t + 0.06, 0.08, o, { type: 'bandpass', f: 2200, q: 1.2, g: 0.2 }); return clack(t + 0.2, o, 0.4, 2500); },
  shell_in(t, o) { clack(t, o, 0.32, 1700); return osc(t, 0.05, o, { type: 'triangle', f: 600, g: 0.08 }); },
  switch(t, o) { return SND.swap(t, o); },
  knife(t, o) { return nz(t, 0.15, o, { type: 'bandpass', f: 800, f2: 3800, q: 2.5, g: 0.55, a: 0.02 }); },
  knife_hit(t, o) { osc(t, 0.08, o, { f: 140, f2: 70, g: 0.4 }); return nz(t, 0.09, o, { type: 'lowpass', f: 900, g: 0.6 }); },
  knife_metal(t, o) { osc(t, 0.3, o, { f: 2800, g: 0.14, type: 'triangle' }); return nz(t, 0.04, o, { type: 'highpass', f: 3500, g: 0.45 }); },
  knife_wall(t, o) { return nz(t, 0.06, o, { type: 'bandpass', f: 1500, q: 1, g: 0.45 }); },
  bash(t, o) { osc(t, 0.1, o, { f: 120, f2: 60, g: 0.5 }); return nz(t, 0.08, o, { type: 'lowpass', f: 1200, g: 0.55 }); },
  nade_bounce(t, o) { osc(t, 0.06, o, { type: 'triangle', f: 900 + Math.random() * 300, g: 0.12 }); return nz(t, 0.03, o, { type: 'bandpass', f: 2500, q: 2, g: 0.25 }); },
  scope_in(t, o) { nz(t, 0.08, o, { type: 'bandpass', f: 1200, q: 1, g: 0.12, a: 0.02 }); return clack(t + 0.06, o, 0.15, 3000); },
  scope_out(t, o) { return nz(t, 0.07, o, { type: 'bandpass', f: 900, q: 1, g: 0.1, a: 0.01 }); },
  scope_zoom(t, o) { return osc(t, 0.05, o, { type: 'triangle', f: 2400, f2: 2900, g: 0.05 }); },
  // ----- impacts
  hit(t, o, p) {
    const s = p.surface || 'wall';
    if (s === 'metal') { osc(t, 0.22, o, { f: 2300 + Math.random() * 800, g: 0.16, type: 'triangle' }); osc(t, 0.14, o, { f: 3700 + Math.random() * 900, g: 0.09 }); return nz(t, 0.04, o, { type: 'highpass', f: 3000, g: 0.4 }); }
    if (s === 'glass') { for (let i = 0; i < 5; i++) osc(t + Math.random() * 0.12, 0.08, o, { f: 3000 + Math.random() * 4000, g: 0.07, type: 'triangle' }); return nz(t, 0.18, o, { type: 'highpass', f: 5000, g: 0.35 }); }
    if (s === 'flesh') { osc(t, 0.07, o, { f: 120, f2: 60, g: 0.4 }); return nz(t, 0.08, o, { type: 'lowpass', f: 600, g: 0.6 }); }
    if (s === 'snow') return nz(t, 0.07, o, { type: 'lowpass', f: 1400, g: 0.35 });
    nz(t, 0.05, o, { type: 'bandpass', f: 1800 + Math.random() * 900, q: 1.2, g: 0.5 }); return nz(t + 0.01, 0.12, o, { type: 'lowpass', f: 700, g: 0.18 });
  },
  explosion(t, o) {
    osc(t, 1.3, o, { f: 62, f2: 24, g: 1.4, glide: 1.0 });
    nz(t, 0.25, o, { type: 'lowpass', f: 3200, f2: 500, g: 1.3 });
    nz(t + 0.02, 1.7, o, { type: 'lowpass', f: 700, f2: 90, g: 0.9, a: 0.02 });
    for (let i = 0; i < 9; i++) { const dt = 0.25 + Math.random() * 1.2; nz(t + dt, 0.03 + Math.random() * 0.04, o, { type: 'bandpass', f: 1500 + Math.random() * 3500, q: 2, g: 0.08 + Math.random() * 0.12 }); }
    return 1.8;
  },
  door(t, o, p) {
    const open = p.open !== false;
    osc(t, 0.55, o, { type: 'sawtooth', f: open ? 110 : 170, f2: open ? 175 : 105, g: 0.07, lp: 650 });
    nz(t, 0.5, o, { type: 'highpass', f: 2500, g: 0.06, a: 0.08 });
    nz(t + 0.5, 0.12, o, { type: 'lowpass', f: 400, g: 0.5 }); clack(t + 0.5, o, 0.2, 900);
    return 0.7;
  },
  // ----- pickups
  pickup(t, o) { osc(t, 0.12, o, { f: 1046, g: 0.16, type: 'triangle' }); osc(t + 0.07, 0.2, o, { f: 1568, g: 0.14, type: 'triangle' }); return 0.3; },
  pickup_ammo(t, o) { clack(t, o, 0.35, 2200); clack(t + 0.07, o, 0.3, 3000); osc(t + 0.05, 0.12, o, { f: 1318, g: 0.08, type: 'triangle' }); return 0.2; },
  pickup_weapon(t, o) { clack(t, o, 0.5, 1400); clack(t + 0.16, o, 0.45, 2500); osc(t + 0.1, 0.3, o, { f: 784, g: 0.12, type: 'triangle' }); osc(t + 0.18, 0.3, o, { f: 1175, g: 0.1, type: 'triangle' }); return 0.5; },
  pickup_intel(t, o) { [0, 7, 12, 19].forEach((n, i) => osc(t + i * 0.055, 0.1, o, { type: 'square', f: mtof(81 + n), g: 0.045, lp: 3500 })); return 0.35; },
  pickup_health(t, o) { osc(t, 0.35, o, { f: 520, f2: 1040, g: 0.13, type: 'sine', glide: 0.25 }); return 0.36; },
  pickup_armor(t, o) { nz(t, 0.18, o, { type: 'bandpass', f: 900, q: 1.5, g: 0.2, a: 0.02 }); osc(t + 0.05, 0.3, o, { f: 392, f2: 784, g: 0.12, type: 'triangle', glide: 0.2 }); return 0.36; },
  pickup_key(t, o) { osc(t, 0.25, o, { f: 1760, g: 0.08, type: 'triangle' }); osc(t + 0.05, 0.35, o, { f: 2637, g: 0.07, type: 'sine' }); clack(t, o, 0.2, 3500); return 0.4; },
  // ----- enemies / combat
  alert(t, o) {
    nz(t, 0.09, o, { type: 'bandpass', f: 1700, q: 1.4, g: 0.35 });
    osc(t + 0.07, 0.07, o, { type: 'square', f: 1180, g: 0.07, lp: 2600, hold: 0.04 });
    osc(t + 0.19, 0.08, o, { type: 'square', f: 1570, g: 0.07, lp: 2600, hold: 0.05 });
    nz(t + 0.32, 0.05, o, { type: 'bandpass', f: 2100, q: 2, g: 0.2 });
    return 0.4;
  },
  body(t, o) { osc(t + 0.05, 0.14, o, { f: 90, f2: 50, g: 0.5 }); nz(t + 0.05, 0.12, o, { type: 'lowpass', f: 380, g: 0.6 }); nz(t + 0.24, 0.08, o, { type: 'lowpass', f: 600, g: 0.25 }); return 0.35; },
  hitmarker(t, o) { osc(t, 0.03, o, { f: 2900, g: 0.12, type: 'triangle' }); return nz(t, 0.012, o, { type: 'highpass', f: 6000, g: 0.25 }); },
  killconfirm(t, o) { osc(t, 0.04, o, { f: 2400, g: 0.13, type: 'triangle' }); osc(t + 0.055, 0.08, o, { f: 3200, g: 0.11, type: 'triangle' }); return 0.15; },
  hurt(t, o, p) { const g = clamp(0.35 + (p.amount || 10) / 40, 0.3, 1); osc(t, 0.16, o, { f: 95, f2: 45, g: g }); nz(t, 0.1, o, { type: 'lowpass', f: 700, g: g * 0.6 }); return 0.2; },
  heartbeat(t, o) { osc(t, 0.12, o, { f: 58, f2: 40, g: 0.5 }); osc(t + 0.2, 0.14, o, { f: 52, f2: 36, g: 0.38 }); return 0.4; },
  death(t, o) { osc(t, 0.6, o, { f: 70, f2: 30, g: 0.9 }); nz(t, 0.4, o, { type: 'lowpass', f: 500, g: 0.6 }); osc(t + 0.2, 3.2, o, { f: 3800, g: 0.03, a: 0.4 }); return 3.6; },
  step(t, o, p) {
    const s = p.surface || 'hard'; const g = p.vol0 ?? 1;
    if (s === 'snow') { for (let i = 0; i < 3; i++) nz(t + i * 0.022 + Math.random() * 0.01, 0.03, o, { type: 'bandpass', f: 2200 + Math.random() * 1400, q: 1, g: 0.18 * g }); return 0.1; }
    if (s === 'metal') { nz(t, 0.05, o, { type: 'bandpass', f: 900, q: 2, g: 0.3 * g }); osc(t, 0.12, o, { f: 340 + Math.random() * 60, g: 0.035 * g, type: 'triangle' }); return 0.13; }
    if (s === 'soft') return nz(t, 0.07, o, { type: 'lowpass', f: 500, g: 0.3 * g, a: 0.008 });
    if (s === 'grit') { nz(t, 0.06, o, { type: 'bandpass', f: 1600, q: 0.8, g: 0.2 * g }); return nz(t, 0.05, o, { type: 'lowpass', f: 400, g: 0.25 * g }); }
    nz(t, 0.045, o, { type: 'lowpass', f: 1300 + Math.random() * 400, g: 0.32 * g }); return nz(t, 0.012, o, { type: 'highpass', f: 3500, g: 0.07 * g });
  },
  // ----- radio
  radio_in(t, o) { nz(t, 0.07, o, { type: 'bandpass', f: 2000, q: 1.6, g: 0.3 }); osc(t + 0.05, 0.04, o, { type: 'square', f: 1900, f2: 2300, g: 0.05, lp: 3000 }); return 0.12; },
  radio_out(t, o) { osc(t, 0.05, o, { type: 'square', f: 2200, f2: 1500, g: 0.045, lp: 3000 }); nz(t + 0.04, 0.16, o, { type: 'bandpass', f: 1600, q: 1.2, g: 0.22 }); return 0.22; },
  // ----- music stingers
  sting(t, o) {
    const k = music_.cfg ? music_.cfg.key : 50; const r = k + 12;
    [0, 7, 14, 19].forEach((n, i) => { osc(t + i * 0.06, 0.9 - i * 0.1, o, { type: 'sawtooth', f: mtof(r + n), g: 0.05, lp: 3200, lp2: 600 }); osc(t + i * 0.06, 1.2, o, { type: 'sine', f: mtof(r + n + 12), g: 0.035 }); });
    osc(t, 0.6, o, { f: mtof(k - 12), g: 0.25, lp: 300 });
    return 1.3;
  },
  success(t, o) { const k = 50; [0, 3, 7, 10, 14].forEach((n, i) => osc(t + i * 0.09, 1.4, o, { type: 'triangle', f: mtof(k + 12 + n), g: 0.06 })); osc(t, 1.6, o, { type: 'sawtooth', f: mtof(k - 12), g: 0.08, lp: 500 }); return 1.8; },
  fail(t, o) { osc(t, 2.2, o, { type: 'sawtooth', f: mtof(38), f2: mtof(31), g: 0.12, lp: 600, lp2: 120, glide: 2 }); osc(t, 2.2, o, { type: 'sawtooth', f: mtof(41), f2: mtof(34), g: 0.08, lp: 600, lp2: 120, glide: 2 }); nz(t, 1.5, o, { type: 'bandpass', f: 1200, q: 0.8, g: 0.06, a: 0.3 }); return 2.4; },
  // ----- UI
  ui_click(t, o) { osc(t, 0.04, o, { f: 1500, f2: 1200, g: 0.09, type: 'triangle' }); return nz(t, 0.012, o, { type: 'highpass', f: 5000, g: 0.12 }); },
  ui_hover(t, o) { return osc(t, 0.018, o, { f: 2600, g: 0.025, type: 'sine' }); },
  ui_tick(t, o) { return osc(t, 0.02, o, { f: 3200, g: 0.04, type: 'triangle' }); },
  ui_type(t, o) { return nz(t, 0.008, o, { type: 'highpass', f: 4000 + Math.random() * 3000, g: 0.05 }); },
  ui_back(t, o) { return osc(t, 0.07, o, { f: 1100, f2: 650, g: 0.08, type: 'triangle' }); },
  denied(t, o) { osc(t, 0.09, o, { type: 'square', f: 220, g: 0.05, lp: 1200, hold: 0.05 }); return osc(t + 0.16, 0.09, o, { type: 'square', f: 185, g: 0.05, lp: 1200, hold: 0.05 }); },
  deploy(t, o) {
    osc(t, 0.5, o, { f: 90, f2: 45, g: 0.5 }); nz(t, 0.6, o, { type: 'bandpass', f: 300, f2: 3000, q: 1.2, g: 0.18, a: 0.25 });
    osc(t + 0.05, 0.3, o, { type: 'triangle', f: 880, g: 0.07 }); osc(t + 0.12, 0.45, o, { type: 'triangle', f: 1320, g: 0.06 }); return 0.7;
  },
  stamp(t, o) { osc(t, 0.12, o, { f: 140, f2: 60, g: 0.6 }); nz(t, 0.08, o, { type: 'lowpass', f: 1600, g: 0.6 }); return nz(t + 0.01, 0.2, o, { type: 'bandpass', f: 2500, q: 0.6, g: 0.1 }); },
};

/* =============================================================================
   play
   ============================================================================= */
function playAt(name, when, opts = {}) {
  if (!ctx || !noiseBuf) return;
  const fn = SND[name] || (name.startsWith('shot_') ? SND.shot : null);
  if (!fn) return;
  const now = ctx.currentTime;
  if (ctx.state !== 'running') return;
  // voice limiting (drop quiet/far sounds when busy)
  for (let i = voices.length - 1; i >= 0; i--) if (voices[i] < now) voices.splice(i, 1);
  if (voices.length >= MAX_VOICES && !opts.priority) return;
  const t = Math.max(now, when ?? now) + 0.005;
  const o = voiceOut(opts.pos, opts.vol ?? 1, opts);
  if (!o) return;
  const p = name.startsWith('shot_') ? { ...opts, weapon: opts.weapon || name.slice(5) } : opts;
  try { const d = fn(t, o, p) || 0.3; voices.push(t + d); } catch (e) { console.error('[audio.play]', name, e); }
}
function play(name, opts = {}) { if (paused && !String(name).startsWith('ui_') && name !== 'deploy') return; playAt(name, null, opts || {}); }

/* =============================================================================
   klaxon (alarm loop)
   ============================================================================= */
let klax = null;
function klaxon(on) {
  if (!ctx) return;
  const t = ctx.currentTime;
  if (on && !klax) {
    const g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(paused ? 0 : 0.055, t, 0.1);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 1.1;
    const a = ctx.createOscillator(), b = ctx.createOscillator(); a.type = 'square'; b.type = 'sawtooth'; a.frequency.value = 720; b.frequency.value = 723;
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.type = 'triangle'; lfo.frequency.value = 0.55; lg.gain.value = 190;
    lfo.connect(lg); lg.connect(a.frequency); lg.connect(b.frequency);
    const am = ctx.createOscillator(), amg = ctx.createGain(), base = ctx.createGain(); am.type = 'square'; am.frequency.value = 0.55; amg.gain.value = 0.25; base.gain.value = 0.75;
    am.connect(amg); amg.connect(base.gain);
    a.connect(bp); b.connect(bp); bp.connect(base); base.connect(g); g.connect(sfxBus);
    const s = ctx.createGain(); s.gain.value = 0.15; g.connect(s); s.connect(revIn);
    [a, b, lfo, am].forEach((x) => x.start(t));
    klax = { g, nodes: [a, b, lfo, am] };
  } else if (!on && klax) {
    const k = klax; klax = null;
    k.g.gain.cancelScheduledValues(t); k.g.gain.setTargetAtTime(0, t, 0.15);
    k.nodes.forEach((x) => { try { x.stop(t + 1); } catch (e) {} });
  }
}

/* =============================================================================
   adaptive music — original spy score, generated live
   Harmony: natural-minor / phrygian colour, m7 & m9 voicings, octave-and-fifth
   bass ostinati in 3+3+2 groupings. Deliberately avoids the m(maj7) "spy chord"
   and the chromatic 5–#5–6 climbing vamp associated with a famous franchise.
   ============================================================================= */
const LAYERS = ['pad', 'bass', 'arp', 'hats', 'drums', 'perc', 'stab'];
const CH = { m: [0, 3, 7, 10, 14], M: [0, 4, 7, 9, 14], s: [0, 5, 7, 10, 14] }; // m9, 6/9, sus
const BASS = {
  calm: [0, null, null, null, null, null, 0, null, null, null, 12, null, null, null, 7, null],
  pulse: [0, null, 0, null, 0, null, 12, null, 0, null, 0, null, 7, null, 10, null],
  stealth: [0, null, null, 0, null, null, 0, null, null, 0, null, null, 7, null, 12, null],
  drive: [0, 0, 12, 0, 0, 12, 0, 10, 0, 0, 12, 0, 7, 0, 10, 12],
  march: [0, null, 0, 0, 0, null, 0, 0, 7, null, 7, 7, 10, null, 12, null],
};
const ARP = {
  slow: [0, null, null, null, 2, null, null, null, 1, null, null, null, 3, null, null, null],
  ripple: [0, 2, 4, 2, 1, 3, 4, 3, 0, 2, 4, 2, 1, 3, 2, 1],
  sparse: [0, null, null, 2, null, null, 4, null, null, 3, null, null, 1, null, null, null],
  run: [0, 1, 2, 3, 4, 3, 2, 1, 0, 2, 4, 2, 3, 1, 4, 2],
};
const DR = {
  none: { k: '', s: '', h: '', r: '' },
  tick: { k: '', s: '', h: '', r: '......x.......x.' },
  stealth: { k: 'x...............', s: '', h: '', r: '......x...x...x.' },
  tension: { k: 'x.......x.......', s: '............x...', h: '..x...x...x...x.', r: '...x.......x....' },
  combat: { k: 'x.....x...x.....', s: '....x.......x...', h: 'x.xxx.xxx.xxx.xx', r: '' },
  finale: { k: 'x..x..x...x..x..', s: '....x.......x..x', h: 'xxxxxxxxxxxxxxxx', r: '' },
};
const MOODS = {
  menu: { bpm: 84, key: 50, prog: [[0, 'm'], [8, 'M'], [5, 'm'], [3, 's']], bars: 2, base: 0.22, bass: 'calm', arp: 'slow', drums: 'none', hi: 'tension' },
  stealth: { bpm: 96, key: 52, prog: [[0, 'm'], [0, 's'], [1, 'M'], [10, 'M']], bars: 2, base: 0.2, bass: 'stealth', arp: 'sparse', drums: 'stealth', hi: 'combat' },
  tension: { bpm: 108, key: 49, prog: [[0, 'm'], [8, 'M'], [1, 'M'], [7, 's']], bars: 2, base: 0.48, bass: 'pulse', arp: 'ripple', drums: 'tension', hi: 'combat' },
  action: { bpm: 132, key: 45, prog: [[0, 'm'], [5, 'm'], [8, 'M'], [7, 's']], bars: 1, base: 0.78, bass: 'drive', arp: 'run', drums: 'tension', hi: 'combat' },
  finale: { bpm: 140, key: 48, prog: [[0, 'm'], [8, 'M'], [3, 'M'], [10, 's'], [0, 'm'], [8, 'M'], [5, 'm'], [7, 's']], bars: 1, base: 0.85, bass: 'march', arp: 'run', drums: 'tension', hi: 'finale' },
};
const music_ = { cfg: null, mood: null, pending: undefined, next: 0, step: 0, bar: 0, layer: {}, delay: null, ext: 0, combat: 0, combatHold: 0, alarm: false, I: 0, timer: 0 };

const smooth = (x, a, b) => clamp((x - a) / (b - a), 0, 1);
function layerTargets(I) {
  return {
    pad: 0.5 + 0.15 * I,
    bass: 0.3 + 0.7 * smooth(I, 0.05, 0.45),
    arp: 0.15 + 0.85 * smooth(I, 0.2, 0.6),
    hats: smooth(I, 0.35, 0.65),
    drums: 0.4 + 0.6 * smooth(I, 0.5, 0.85),
    perc: 1 - 0.7 * smooth(I, 0.6, 0.9),
    stab: smooth(I, 0.78, 1),
  };
}

function kick(t, o, g = 1) { osc(t, 0.22, o, { f: 140, f2: 42, g: 0.9 * g, glide: 0.09 }); nz(t, 0.012, o, { type: 'highpass', f: 2500, g: 0.15 * g }); }
function snare(t, o, g = 1) { nz(t, 0.14, o, { type: 'bandpass', f: 1900, q: 0.7, g: 0.42 * g }); osc(t, 0.08, o, { type: 'triangle', f: 200, f2: 150, g: 0.28 * g }); }
function hat(t, o, g = 1, open = false) { nz(t, open ? 0.12 : 0.03, o, { type: 'highpass', f: 7500, g: 0.16 * g }); }
function rim(t, o, g = 1) { osc(t, 0.03, o, { type: 'triangle', f: 1750, g: 0.12 * g }); nz(t, 0.015, o, { type: 'bandpass', f: 3200, q: 3, g: 0.12 * g }); }

function scheduleStep(step, t) {
  const c = music_.cfg; if (!c) return;
  const L = music_.layer; const spb = 60 / c.bpm / 4; const I = music_.I;
  const chordIdx = Math.floor(music_.bar / c.bars) % c.prog.length;
  const [cr, cq] = c.prog[chordIdx]; const tones = CH[cq];
  const root = c.key + cr; // MIDI
  // PAD — low strings: detuned saws through a lowpass, re-voiced at each chord change
  if (step === 0 && music_.bar % c.bars === 0) {
    const dur = spb * 16 * c.bars;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.6;
    f.frequency.setValueAtTime(380 + I * 500, t); f.frequency.linearRampToValueAtTime(700 + I * 900, t + dur * 0.6); f.frequency.linearRampToValueAtTime(420 + I * 400, t + dur + 1);
    f.connect(L.pad);
    const notes = [root - 12, root - 12 + tones[1], root - 12 + tones[2], root + (cq === 'm' ? tones[3] - 12 : tones[2])];
    for (const n of notes) for (const det of [-9, 8]) osc(t, 1.4, f, { type: 'sawtooth', f: mtof(n), detune: det, g: 0.045, a: Math.min(1.2, dur * 0.3), hold: Math.max(0.1, dur - 0.9) });
  }
  // BASS ostinato
  const bp = BASS[c.bass][step];
  if (bp != null) {
    const n = root - 12 + bp; const len = spb * (c.bpm > 120 ? 0.9 : 1.6);
    const accent = step % 8 === 0 ? 1 : 0.8;
    osc(t, len, L.bass, { type: 'sawtooth', f: mtof(n), g: 0.16 * accent, lp: 260 + I * 700, lp2: 120, q: 4 });
    osc(t, len, L.bass, { type: 'sine', f: mtof(n - 12), g: 0.22 * accent });
  }
  // ARP — filtered, echoing
  const ap = ARP[c.arp][step];
  if (ap != null && L.arp.gain.value > 0.02) {
    const n = root + 12 + tones[ap % tones.length] + (ap >= 4 && step > 7 ? 12 : 0);
    const sweep = 900 + 1800 * (0.5 + 0.5 * Math.sin((music_.bar * 16 + step) / 64 * Math.PI * 2));
    osc(t, spb * 1.4, L.arp, { type: I > 0.6 ? 'square' : 'triangle', f: mtof(n), g: 0.05, lp: sweep, q: 5 });
  }
  // DRUMS
  const pat = I > 0.62 ? DR[c.hi] : DR[c.drums];
  if (pat.k[step] === 'x') kick(t, L.drums, I > 0.62 ? 1 : 0.7);
  if (pat.s[step] === 'x') snare(t, L.drums, step === 15 ? 0.6 : 1);
  if (pat.h[step] === 'x') hat(t, L.hats, step % 4 === 2 ? 1 : 0.6, step === 14 && I > 0.8);
  if (pat.r[step] === 'x') rim(t, L.perc, 1);
  if (c.drums === 'none' && step % 8 === 6) rim(t, L.perc, 0.35);
  // STABS — brassy filtered chord hits on the push beats when fully engaged
  if (L.stab.gain.value > 0.05 && (step === 0 || step === 6 || step === 10) && music_.bar % 2 === 0) {
    for (const k of [0, 1, 2]) osc(t, spb * 1.6, L.stab, { type: 'sawtooth', f: mtof(root + tones[k]), g: 0.04, lp: 2600, lp2: 500, q: 1.5 });
  }
}

function musicTick() {
  if (!ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  // intensity
  const dt = 0.05;
  if (music_.combatHold > 0) music_.combatHold -= dt; else music_.combat = Math.max(0, music_.combat - dt * 0.035);
  const base = music_.cfg ? music_.cfg.base : 0;
  const I = clamp(Math.max(base, music_.ext, music_.combat, music_.alarm ? 1 : 0), 0, 1);
  music_.I += (I - music_.I) * 0.06;
  const tg = layerTargets(music_.I);
  for (const k of LAYERS) music_.layer[k].gain.setTargetAtTime(tg[k], now, 0.6);
  if (!music_.cfg) return;
  if (music_.next < now - 0.05) { music_.next = now + 0.06; }
  const ahead = now + 0.15;
  while (music_.next < ahead) {
    try { scheduleStep(music_.step, music_.next); } catch (e) { console.error('[audio.music]', e); }
    music_.next += 60 / music_.cfg.bpm / 4;
    music_.step = (music_.step + 1) % 16;
    if (music_.step === 0) {
      music_.bar++;
      if (music_.pending !== undefined) { const p = music_.pending; music_.pending = undefined; applyMood(p); if (!music_.cfg) break; }
    }
  }
}
function applyMood(mood) {
  const cfg = MOODS[mood];
  music_.mood = mood; music_.cfg = cfg || null; music_.bar = 0; music_.step = 0;
  if (cfg && music_.delay) music_.delay.delayTime.setTargetAtTime((60 / cfg.bpm) * 0.75, ctx.currentTime, 0.05);
}
function music(mood) {
  if (!ctx) { music_.mood = mood; return; }
  const t = ctx.currentTime;
  if (!mood || !MOODS[mood]) {
    music_.pending = undefined;
    musicFade.gain.cancelScheduledValues(t); musicFade.gain.setTargetAtTime(0, t, 0.5);
    const tok = (music_.stopTok = (music_.stopTok || 0) + 1);
    setTimeout(() => { if (music_.stopTok === tok) { music_.cfg = null; music_.mood = null; } }, 2200);
    return;
  }
  music_.stopTok = (music_.stopTok || 0) + 1;
  musicFade.gain.cancelScheduledValues(t); musicFade.gain.setTargetAtTime(1, t, 0.8);
  if (music_.cfg && music_.mood === mood) { music_.pending = undefined; return; }
  if (!music_.cfg) { applyMood(mood); music_.next = t + 0.08; }
  else music_.pending = mood; // switch on next bar line
  if (mood !== 'action' && mood !== 'finale') { music_.combat = 0; }
}

/* =============================================================================
   bus listeners
   ============================================================================= */
const lastAmmo = { id: null, mag: -1, reserve: -1 };
let lastStep = 0, hitBudget = 0, hitT = 0, gotFootstep = false;
const SURF_MAP = { concrete: 'hard', tile: 'hard', wood: 'soft', carpet: 'soft', grass: 'soft', grate: 'metal', grating: 'metal', sand: 'grit', gravel: 'grit', dirt: 'grit', ice: 'snow' };
function stepSurface(pos) {
  const th = G.mission?.theme; let ch = '.';
  try { ch = G.world?.cellAt?.(pos.x, pos.z) || '.'; } catch (e) {}
  if (typeof ch !== 'string') ch = '.';
  if (th === 'arctic') return G.mission?.ceiling ? (ch === ',' ? 'metal' : 'hard') : 'snow';
  if (th === 'andes') return ch === ',' ? 'snow' : 'grit';
  if (th === 'rig') return ch === ',' ? 'metal' : 'hard';
  if (th === 'desert') return ch === ',' ? 'soft' : 'grit';
  if (th === 'tower' || th === 'neon') return ch === ',' ? 'soft' : 'hard';
  return ch === ',' ? 'soft' : 'hard';
}
function bumpCombat(v, hold = 6) { music_.combat = Math.max(music_.combat, v); music_.combatHold = Math.max(music_.combatHold, hold); }

function listen() {
  bus.on('shot', (d) => {
    if (!d) return;
    const w = typeof d.weapon === 'object' && d.weapon ? d.weapon.id : d.weapon;
    const byPlayer = d.by !== 'enemy' && d.by !== 'ally';
    play('shot', { weapon: w || (byPlayer ? 'whisper' : 'vespa'), silenced: !!d.silenced, by: d.by, pos: byPlayer ? null : d.pos, vol: byPlayer ? 0.85 : 0.75, wet: GUNS[w]?.wet ?? 0.14, priority: byPlayer, ref: 9, maxD: 110 });
    if (!d.silenced) bumpCombat(byPlayer ? 0.6 : 0.75, 7);
  });
  bus.on('hit', (d) => {
    if (!d) return;
    const now = performance.now();
    if (now - hitT > 60) { hitT = now; hitBudget = 3; }
    if (hitBudget-- <= 0) return;
    play('hit', { surface: d.surface, pos: d.point, vol: 0.6, maxD: 45 });
  });
  bus.on('explosion', (d) => { play('explosion', { pos: d?.pos, vol: 1.1, wet: 0.35, ref: 12, maxD: 200, priority: true }); bumpCombat(0.9, 8); });
  bus.on('door', (d) => play('door', { open: d?.open, pos: d?.pos, vol: 0.8, maxD: 30 }));
  bus.on('pickup', (d) => {
    const k = d?.kind;
    play(k === 'ammo' ? 'pickup_ammo' : k === 'weapon' ? 'pickup_weapon' : k === 'intel' ? 'pickup_intel' : k === 'health' ? 'pickup_health' : k === 'armor' ? 'pickup_armor' : k === 'key' ? 'pickup_key' : 'pickup', { vol: 0.8 });
  });
  bus.on('enemy:alert', (d) => { play('alert', { pos: d?.enemy?.pos, vol: 0.8, floor: 0.3, maxD: 60 }); bumpCombat(0.8, 8); });
  bus.on('enemy:killed', (d) => { play('body', { pos: d?.enemy?.pos, vol: 0.8, maxD: 40 }); if (!d?.by || d.by === 'player') play('killconfirm', { vol: d?.headshot ? 1 : 0.8, priority: true }); });
  bus.on('enemy:hit', () => play('hitmarker', { vol: 0.7, priority: true }));
  bus.on('player:damaged', (d) => { play('hurt', { amount: d?.amount, vol: 0.9, priority: true }); bumpCombat(0.8, 8); });
  bus.on('player:died', () => { play('death', { vol: 0.9, priority: true }); klaxon(false); });
  bus.on('alarm', (d) => { music_.alarm = !!d?.on; klaxon(!!d?.on); if (d?.on) bumpCombat(1, 12); });
  bus.on('dialog', (d) => {
    if (!d || !ctx) return;
    playAt('radio_in', null, { vol: 0.7, priority: true });
    const secs = typeof d.secs === 'number' ? d.secs : clamp(1.6 + String(d.text || '').length / 15, 2.5, 9);
    playAt('radio_out', ctx.currentTime + secs, { vol: 0.6 });
  });
  bus.on('objective:complete', () => play('sting', { vol: 0.9, priority: true }));
  bus.on('weapon:changed', (d) => { play('swap', { vol: 0.8 }); lastAmmo.id = d?.id; lastAmmo.mag = d?.mag ?? -1; lastAmmo.reserve = d?.reserve ?? -1; });
  bus.on('ammo', (d) => {
    if (!d) return;
    if (typeof d.mag === 'number' && lastAmmo.mag >= 0 && d.mag > lastAmmo.mag + 0 && typeof d.reserve === 'number' && d.reserve < lastAmmo.reserve) play('reload_done', { vol: 0.8 });
    if (typeof d.mag === 'number') lastAmmo.mag = d.mag; if (typeof d.reserve === 'number') lastAmmo.reserve = d.reserve;
  });
  bus.on('footstep', (d) => {
    gotFootstep = true; if (!d) return;
    const pos = d.pos || G.player?.pos; const surf = d.surface && ['snow', 'metal', 'soft', 'grit', 'hard'].includes(d.surface) ? d.surface : SURF_MAP[d.surface] || (pos ? stepSurface(pos) : 'hard');
    play('step', { surface: surf, vol: clamp((d.volume ?? 0.6) * (d.crouch ? 0.6 : 1), 0.15, 1) });
  });
  bus.on('noise', (d) => {
    if (gotFootstep || (d && d.kind && d.kind !== 'step' && d.kind !== 'footstep')) return;
    const pl = G.player; if (!d?.pos || !pl?.pos || typeof pl.pos.x !== 'number') return;
    const r = d.radius ?? 5; if (r > 10) return;
    const dd = Math.hypot(d.pos.x - pl.pos.x, d.pos.z - pl.pos.z); if (dd > 0.75) return;
    const now = performance.now(); if (now - lastStep < 190) return; lastStep = now;
    play('step', { surface: stepSurface(d.pos), vol: clamp(0.35 + r / 12, 0.3, 0.95) });
  });
  bus.on('mission:complete', () => { klaxon(false); music_.alarm = false; });
  bus.on('mission:failed', () => { klaxon(false); music_.alarm = false; });
}

/* =============================================================================
   lifecycle
   ============================================================================= */
function unlock() {
  if (!ctx) makeContext();
  if (!ctx) return;
  if (ctx.state !== 'running') { try { ctx.resume().then(() => { unlocked = true; }).catch(() => {}); } catch (e) {} }
  else unlocked = true;
  if (music_.mood && !music_.cfg) music(music_.mood);
}
function pauseAll() {
  paused = true; if (!ctx) return; const t = ctx.currentTime;
  sfxBus.gain.setTargetAtTime(0, t, 0.05);
  musicLP.frequency.setTargetAtTime(650, t, 0.15);
  musicBus.gain.setTargetAtTime(0.6, t, 0.2);
  if (klax) klax.g.gain.setTargetAtTime(0, t, 0.05);
}
function resumeAll() {
  paused = false; if (!ctx) return; const t = ctx.currentTime;
  sfxBus.gain.setTargetAtTime(1, t, 0.05);
  musicLP.frequency.setTargetAtTime(20000, t, 0.2);
  musicBus.gain.setTargetAtTime(1, t, 0.2);
  if (klax) klax.g.gain.setTargetAtTime(0.055, t, 0.1);
}

export const audio = {
  init() {
    G.audio = audio;
    makeContext();
    listen();
    const auto = () => { unlock(); if (ctx && ctx.state === 'running') { removeEventListener('pointerdown', auto, true); removeEventListener('keydown', auto, true); removeEventListener('touchend', auto, true); } };
    addEventListener('pointerdown', auto, true); addEventListener('keydown', auto, true); addEventListener('touchend', auto, true);
    music_.timer = setInterval(() => { try { musicTick(); } catch (e) { console.error('[audio.tick]', e); } }, 50);
  },
  unlock,
  play,
  music,
  intensity(x) { music_.ext = clamp(+x || 0, 0, 1); },
  setVolumes,
  pauseAll, resumeAll,
  get ctx() { return ctx; },
  get state() { return { mood: music_.mood, I: +music_.I.toFixed(2), running: ctx?.state, alarm: music_.alarm, voices: voices.length }; },
};
