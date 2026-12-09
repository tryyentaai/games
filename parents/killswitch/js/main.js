// KILLSWITCH main — boot, mission lifecycle, game loop. ARCHITECT-OWNED.
import { THREE, G, bus, newStats } from './core.js';
import { world } from './world.js';
import { fx } from './fx.js';
import { input } from './input.js';
import { player } from './player.js';
import { weapons } from './weapons.js';
import { enemies } from './enemies.js';
import { CAMPAIGN } from './levels.js';
import { missions } from './missions.js';
import { ui } from './ui.js';
import { audio } from './audio.js';

const main = {
  campaign: CAMPAIGN,
  startMission(i) { load(i); },
  restart() { load(G.missionIndex); },
  resume() { if (G.state === 'paused') { G.state = 'playing'; G.paused = false; input.setVisible?.(true); audio.resumeAll?.(); ui.screen('hud'); } },
  pause() { if (G.state === 'playing') { G.state = 'paused'; G.paused = true; input.setVisible?.(false); document.exitPointerLock?.(); audio.pauseAll?.(); ui.screen('pause'); } },
  quit() { teardown(); G.state = 'menu'; ui.screen('menu'); audio.music('menu'); },
  next() { const n = G.missionIndex + 1; if (n < CAMPAIGN.missions.length) ui.screen('briefing', { index: n }); else ui.screen('credits'); },
  applySettings() {
    G.camera.fov = G.settings.fov; G.camera.updateProjectionMatrix();
    const pr = Math.min(window.devicePixelRatio || 1, G.settings.quality === 'high' ? 2 : 1.25);
    G.renderer.setPixelRatio(pr); resize();
    G.renderer.shadowMap.enabled = G.settings.quality === 'high';
    audio.setVolumes?.();
  },
};
G.main = main;

function safe(label, fn) { try { return fn(); } catch (e) { console.error(`[${label}]`, e); } }

function boot() {
  G.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (G.isTouch) G.settings.quality = 'low';
  try { const s = JSON.parse(localStorage.getItem('killswitch.settings') || 'null'); if (s) Object.assign(G.settings, s); } catch {}

  const canvas = document.getElementById('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !G.isTouch, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  G.renderer = renderer;
  G.scene = new THREE.Scene();
  G.camera = new THREE.PerspectiveCamera(G.settings.fov, 1, 0.05, 400);
  G.camera.rotation.order = 'YXZ';
  G.scene.add(G.camera);
  G.clock = new THREE.Clock();
  G.stats = newStats();

  for (const [n, m] of [['world', world], ['fx', fx], ['input', input], ['player', player], ['weapons', weapons], ['enemies', enemies], ['missions', missions], ['audio', audio], ['ui', ui]]) {
    safe(n + '.init', () => (n === 'input' ? m.init(canvas) : m.init()));
  }
  main.applySettings();
  addEventListener('resize', resize);
  addEventListener('orientationchange', () => setTimeout(resize, 200));
  document.addEventListener('visibilitychange', () => { if (document.hidden) main.pause(); });

  bus.on('player:died', () => {
    if (G.state !== 'playing') return;
    G.state = 'dead';
    input.setVisible?.(false); document.exitPointerLock?.();
    setTimeout(() => { if (G.state === 'dead') ui.screen('dead'); }, 2200);
  });
  bus.on('mission:failed', ({ reason } = {}) => {
    if (G.state !== 'playing') return;
    G.state = 'dead'; G.failReason = reason;
    input.setVisible?.(false); document.exitPointerLock?.();
    setTimeout(() => ui.screen('dead', { reason }), 1200);
  });
  bus.on('mission:complete', () => {
    if (G.state !== 'playing') return;
    G.state = 'results';
    input.setVisible?.(false); document.exitPointerLock?.();
    G.stats.time = G.time;
    setTimeout(() => { ui.screen('results', { index: G.missionIndex, stats: G.stats, mission: G.mission }); }, 1500);
  });

  ui.screen('menu');
  safe('audio.music', () => audio.music('menu'));
  requestAnimationFrame(loop);
  window.__ksReady = true;
}

function resize() {
  const w = innerWidth, h = innerHeight;
  G.renderer.setSize(w, h, false);
  G.camera.aspect = w / h; G.camera.updateProjectionMatrix();
}

function teardown() {
  safe('audio.resumeAll', () => audio.resumeAll?.()); // restart/quit from the pause menu must not leave SFX muted
  safe('missions.stop', () => missions.stop?.());
  safe('enemies.clear', () => enemies.clear());
  safe('fx.clear', () => fx.clear());
  safe('world.clear', () => world.clear());
}

function load(i) {
  teardown();
  const level = CAMPAIGN.missions[i];
  G.missionIndex = i; G.mission = level;
  G.stats = newStats(); G.time = 0;
  ui.screen('loading');
  safe('ui.loading', () => ui.loading?.(0.1));
  // let the loading screen paint before heavy build
  setTimeout(() => {
    safe('world.build', () => world.build(level));
    safe('ui.loading', () => ui.loading?.(0.6));
    safe('enemies.spawn', () => enemies.spawn(level));
    const spawn = world.spawn || { pos: new THREE.Vector3(6, 0, 6), yaw: 0 };
    safe('player.reset', () => player.reset(spawn, level.loadout || { weapons: ['whisper'], ammo: { whisper: 48 }, grenades: 0 }));
    safe('missions.start', () => missions.start(level, G.difficulty));
    safe('audio.music', () => audio.music(level.music || 'stealth'));
    // warm up shaders
    safe('compile', () => G.renderer.compile(G.scene, G.camera));
    G.state = 'playing'; G.paused = false;
    input.setVisible?.(true);
    ui.screen('hud');
    G.clock.getDelta();
  }, 60);
}

let fpsAcc = 0, fpsN = 0;
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(G.clock.getDelta(), 1 / 20);
  G.dt = dt;
  const playing = G.state === 'playing';
  const live = playing || G.state === 'dead' || G.state === 'results';

  if (input.pressed?.('pause')) { if (G.state === 'playing') main.pause(); else if (G.state === 'paused') main.resume(); }

  if (live && G.mission) {
    G.time += dt;
    if (playing) {
      safe('player', () => player.update(dt));
      safe('weapons', () => weapons.update(dt));
    } else safe('player', () => player.update(dt)); // death cam
    safe('enemies', () => enemies.update(dt));
    safe('world', () => world.update(dt));
    if (playing) safe('missions', () => missions.update(dt));
    safe('fx', () => fx.update(dt));
  }
  if (G.mission && G.state !== 'menu') safe('render', () => G.renderer.render(G.scene, G.camera));
  else safe('menu-bg', () => ui.renderMenuBackground?.(dt));
  safe('ui', () => ui.update(dt));
  input.endFrame?.();

  fpsAcc += dt; fpsN++;
  if (fpsAcc > 1) { G.fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
}

boot();
