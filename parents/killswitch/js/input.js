// KILLSWITCH input — keyboard/mouse (pointer lock + drag-look fallback), gamepad, touch overlay.
// PLAYER agent. API per CONTRACT.md:
//   input.move {x,y}, input.consumeLook() -> {dx,dy}, input.fire, input.aim, input.use, input.crouch, input.walk,
//   input.pressed(name) edges: reload swap next prev slot1..slot6 grenade pause (+ melee, fire = trigger pressed this frame), input.endFrame(),
//   input.setVisible(bool).
// Extras: input.source ('kbm'|'pad'|'touch'), input.locked, input.injectLook(dx,dy), input.resetState(),
//         input.rumble(strength, ms).
import { G, bus, clamp } from './core.js';

const KEYS = {
  KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r',
  ShiftLeft: 'walk', ShiftRight: 'walk', KeyE: 'use', KeyF: 'use',
};
const EDGE_KEYS = {
  KeyR: 'reload', KeyQ: 'swap', KeyG: 'grenade', KeyP: 'pause', Escape: 'pause', KeyV: 'melee',
  Digit1: 'slot1', Digit2: 'slot2', Digit3: 'slot3', Digit4: 'slot4', Digit5: 'slot5', Digit6: 'slot6',
  BracketRight: 'next', BracketLeft: 'prev', KeyX: 'next', KeyZ: 'prev',
};
const CROUCH_KEYS = { KeyC: 1, ControlLeft: 1 };
const GAME_CODES = new Set([...Object.keys(KEYS), ...Object.keys(EDGE_KEYS), ...Object.keys(CROUCH_KEYS), 'Space', 'Tab']);

const kb = new Set();            // held logical keys
const edges = new Set();         // edge names for this frame
const mouse = { fire: false, aim: false, down: 0 };
const pad = { connected: false, move: { x: 0, y: 0 }, fire: false, aim: false, use: false, walk: false, prevBtn: [], lastT: 0, boost: 0, lookX: 0, lookY: 0, active: false };
const touch = { fire: 0, aim: false, use: false, move: { x: 0, y: 0 }, ids: new Map() };
let lookDX = 0, lookDY = 0;
let canvasEl = null, lockFailed = false, dragging = false;
let wheelAcc = 0, wheelT = 0;
let root = null, els = {};
let visible = false;

const isPlaying = () => G.state === 'playing';

export const input = {
  move: { x: 0, y: 0 },
  crouch: false,
  source: 'kbm',
  locked: false,
  get fire() { return mouse.fire || pad.fire || touch.fire > 0; },
  get aim() { return mouse.aim || pad.aim || touch.aim; },
  set aim(v) { touch.aim = !!v; if (!v) { mouse.aim = false; pad.aim = false; } },
  get use() { return kb.has('use') || pad.use || touch.use; },
  get walk() { return kb.has('walk') || pad.walk; },

  init(canvas) {
    G.input = this;
    canvasEl = canvas || document.getElementById('view');
    bindKeyboard();
    bindMouse();
    bindGamepad();
    bindPagePrevent();
    if (G.isTouch) { try { buildTouch(); } catch (e) { console.error('[input.touch]', e); } }
  },

  consumeLook() { const r = { dx: lookDX, dy: lookDY }; lookDX = 0; lookDY = 0; return r; },
  injectLook(dx, dy) { lookDX += dx; lookDY += dy; },
  pressed(name) { return edges.has(name); },
  press(name) { edges.add(name); }, // tests / UI can synthesise an edge

  endFrame() {
    edges.clear();
    try { pollPad(); } catch (e) { /* gamepad API can throw in some embeds */ }
    compose();
    syncTouchUI();
  },

  setVisible(v) {
    visible = !!v;
    if (root) root.style.display = v ? 'block' : 'none';
    if (!v) releaseAll();
  },

  resetState() { releaseAll(); this.crouch = false; touch.aim = false; },

  rumble(strength = 0.5, ms = 80) {
    try {
      const gp = getPad(); const a = gp?.vibrationActuator;
      if (a?.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 });
    } catch {}
  },
};

function releaseAll() {
  kb.clear(); mouse.fire = mouse.aim = false; mouse.down = 0; dragging = false;
  touch.fire = 0; touch.use = false; touch.move.x = touch.move.y = 0;
  for (const [, r] of touch.ids) if (r.el) r.el.classList.remove('tc-press');
  touch.ids.clear();
  if (els.stick) { els.stick.classList.remove('tc-live'); }
  lookDX = lookDY = 0;
  compose();
}

function compose() {
  let x = 0, y = 0;
  if (kb.has('f')) y += 1; if (kb.has('b')) y -= 1; if (kb.has('r')) x += 1; if (kb.has('l')) x -= 1;
  if (x || y) { const m = Math.hypot(x, y); x /= m; y /= m; }
  else if (Math.abs(pad.move.x) + Math.abs(pad.move.y) > 0) { x = pad.move.x; y = pad.move.y; }
  else { x = touch.move.x; y = touch.move.y; }
  input.move.x = x; input.move.y = y;
}

// ---------------------------------------------------------------- keyboard
function bindKeyboard() {
  addEventListener('keydown', (e) => {
    const c = e.code;
    if (isPlaying() && GAME_CODES.has(c)) e.preventDefault();
    input.source = 'kbm';
    if (KEYS[c]) kb.add(KEYS[c]);
    if (!e.repeat) {
      if (EDGE_KEYS[c]) edges.add(EDGE_KEYS[c]);
      if (CROUCH_KEYS[c] && isPlaying()) input.crouch = !input.crouch;
    }
    compose();
  }, { passive: false });
  addEventListener('keyup', (e) => { if (KEYS[e.code]) kb.delete(KEYS[e.code]); compose(); });
  addEventListener('blur', () => releaseAll());
}

// ---------------------------------------------------------------- mouse
function canLock() { return !!(canvasEl && canvasEl.requestPointerLock) && !lockFailed; }
function isUiTarget(t) {
  return !!(t && t.closest && t.closest('button,a,input,select,textarea,label,[data-ui],.ui-click,#touch'));
}
function requestLock() {
  if (!canLock() || document.pointerLockElement === canvasEl) return;
  try {
    let p;
    try { p = canvasEl.requestPointerLock({ unadjustedMovement: true }); } catch { p = null; }
    if (p && p.catch) {
      p.catch(() => {
        // unadjustedMovement unsupported → retry plain; failing that use drag-look
        try {
          const p2 = canvasEl.requestPointerLock();
          if (p2 && p2.catch) p2.catch(() => { lockFailed = true; });
        } catch { lockFailed = true; }
      });
    } else if (!p) { canvasEl.requestPointerLock(); }
  } catch { lockFailed = true; }
}
function bindMouse() {
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || !isPlaying()) return;
    if (isUiTarget(e.target)) return;
    if (document.pointerLockElement !== canvasEl && canLock()) {
      requestLock();
      return; // this click only captures the mouse
    }
  });
  document.addEventListener('mousedown', (e) => {
    if (!isPlaying()) return;
    const locked = document.pointerLockElement === canvasEl;
    if (!locked && canLock()) return;           // still waiting for lock
    if (!locked && isUiTarget(e.target)) return;
    input.source = 'kbm';
    mouse.down |= (1 << e.button);
    if (e.button === 0) { mouse.fire = true; edges.add('fire'); }
    if (e.button === 2) mouse.aim = true;
    if (e.button === 1) { edges.add('melee'); e.preventDefault(); }
    if (e.button === 3) edges.add('prev');
    if (e.button === 4) edges.add('next');
    if (!locked) dragging = true;
  });
  addEventListener('mouseup', (e) => {
    mouse.down &= ~(1 << e.button);
    if (e.button === 0) mouse.fire = false;
    if (e.button === 2) mouse.aim = false;
    if (!mouse.down) dragging = false;
  });
  document.addEventListener('mousemove', (e) => {
    const locked = document.pointerLockElement === canvasEl;
    if (!isPlaying()) return;
    if (locked || (dragging && !canLock())) {
      let mx = e.movementX || 0, my = e.movementY || 0;
      if (Math.abs(mx) > 600 || Math.abs(my) > 600) return; // browser spike filter
      lookDX += mx; lookDY += my;
      input.source = 'kbm';
    }
  });
  document.addEventListener('contextmenu', (e) => { if (isPlaying() || G.state === 'paused') e.preventDefault(); });
  addEventListener('wheel', (e) => {
    if (!isPlaying()) return;
    e.preventDefault();
    const now = performance.now();
    const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    if (now - wheelT > 300) wheelAcc = 0;
    wheelAcc += dy;
    if (Math.abs(wheelAcc) >= 40 && now - wheelT > 110) {
      edges.add(wheelAcc > 0 ? 'next' : 'prev');
      wheelAcc = 0; wheelT = now;
    }
  }, { passive: false });
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvasEl;
    const was = input.locked;
    input.locked = locked;
    if (was && !locked) {
      mouse.fire = mouse.aim = false; mouse.down = 0;
      if (isPlaying()) edges.add('pause'); // Esc released the lock → pause menu
    }
  });
  document.addEventListener('pointerlockerror', () => { lockFailed = true; });
}

// ---------------------------------------------------------------- gamepad
function bindGamepad() {
  addEventListener('gamepadconnected', () => { pad.connected = true; });
  addEventListener('gamepaddisconnected', () => {
    const any = getPad(); pad.connected = !!any;
    pad.fire = pad.aim = pad.use = false; pad.move.x = pad.move.y = 0;
  });
}
function getPad() {
  if (!navigator.getGamepads) return null;
  const list = navigator.getGamepads();
  for (const gp of list) if (gp && gp.connected) return gp;
  return null;
}
function stick(ax, ay, dz) {
  const m = Math.hypot(ax, ay);
  if (m < dz) return [0, 0, 0];
  const n = clamp((m - dz) / (0.96 - dz), 0, 1);
  return [ax / m, ay / m, n];
}
const PAD_EDGE = { 2: 'reload', 3: 'swap', 5: 'grenade', 4: 'melee', 9: 'pause', 8: 'pause', 15: 'next', 14: 'prev', 12: 'next', 13: 'prev' };
function pollPad() {
  if (!pad.connected) return;
  const gp = getPad();
  if (!gp) return;
  const now = performance.now();
  const dt = clamp((now - (pad.lastT || now)) / 1000, 0, 0.05);
  pad.lastT = now;
  const b = (i) => { const x = gp.buttons[i]; return !!x && (x.pressed || x.value > 0.35); };
  const ax = gp.axes;
  // left stick → move (radial deadzone, gentle curve)
  const [lx, ly, lm] = stick(ax[0] || 0, ax[1] || 0, 0.16);
  const lmc = Math.pow(lm, 1.25);
  pad.move.x = lx * lmc; pad.move.y = -ly * lmc;
  // right stick → look (deadzone + response curve + outer-ring turn boost)
  const [rx, ry, rm] = stick(ax[2] || 0, ax[3] || 0, 0.13);
  const curve = 0.25 * rm + 0.75 * rm * rm * rm;
  if (rm > 0.92 && Math.abs(rx) > 0.8) pad.boost = Math.min(1, pad.boost + dt / 0.35); else pad.boost = Math.max(0, pad.boost - dt * 4);
  const speed = 1350 * (1 + 0.65 * pad.boost); // px-equivalent per second
  const dx = rx * curve * speed * dt, dy = ry * curve * speed * 0.72 * dt;
  if (isPlaying()) { lookDX += dx; lookDY += dy; }
  pad.fire = b(7); pad.aim = b(6); pad.use = b(0); pad.walk = b(10);
  let active = lm > 0 || rm > 0 || pad.fire || pad.aim;
  for (let i = 0; i < gp.buttons.length; i++) {
    const now_ = b(i), was = !!pad.prevBtn[i];
    if (now_ && !was) {
      active = true;
      if (PAD_EDGE[i]) edges.add(PAD_EDGE[i]);
      if (i === 1 && isPlaying()) input.crouch = !input.crouch;
      if (i === 7) edges.add('fire');
      if (i === 11) edges.add('melee');
    }
    pad.prevBtn[i] = now_;
  }
  if (active) input.source = 'pad';
}

// ---------------------------------------------------------------- page scroll/zoom prevention
function bindPagePrevent() {
  const stopIfPlaying = (e) => { if (isPlaying()) e.preventDefault(); };
  document.addEventListener('gesturestart', stopIfPlaying, { passive: false });
  document.addEventListener('gesturechange', stopIfPlaying, { passive: false });
  document.addEventListener('dblclick', stopIfPlaying, { passive: false });
  document.addEventListener('touchmove', (e) => { if (isPlaying() && e.cancelable) e.preventDefault(); }, { passive: false });
}

// ---------------------------------------------------------------- touch overlay
const ICON = {
  fire: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="13" fill="none" stroke="currentColor" stroke-width="3"/><path d="M24 4v10M24 34v10M4 24h10M34 24h10" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="24" cy="24" r="3" fill="currentColor"/></svg>',
  aim: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="16" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="24" cy="24" r="7" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="24" cy="24" r="2" fill="currentColor"/></svg>',
  reload: '<svg viewBox="0 0 48 48"><path d="M36 17a14 14 0 1 0 2 12" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/><path d="M38 7v11H27" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  use: '<svg viewBox="0 0 48 48"><path d="M18 26V11a3 3 0 0 1 6 0v12V8a3 3 0 0 1 6 0v15V11a3 3 0 0 1 6 0v18c0 8-5 13-12 13-5 0-8-2-11-6l-6-8a3 3 0 0 1 5-4z" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/></svg>',
  swap: '<svg viewBox="0 0 48 48"><path d="M8 17h28l-7-7M40 31H12l7 7" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  crouch: '<svg viewBox="0 0 48 48"><circle cx="24" cy="10" r="5" fill="currentColor"/><path d="M24 17l-6 10 9 4-3 11M18 27l-8 4" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 44h32" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
  nade: '<svg viewBox="0 0 48 48"><ellipse cx="22" cy="29" rx="11" ry="13" fill="none" stroke="currentColor" stroke-width="3"/><path d="M17 15h10v-5h-10zM27 12l9-4" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="38" cy="7" r="3.5" fill="none" stroke="currentColor" stroke-width="2.5"/></svg>',
  pause: '<svg viewBox="0 0 48 48"><rect x="13" y="11" width="7" height="26" rx="2" fill="currentColor"/><rect x="28" y="11" width="7" height="26" rx="2" fill="currentColor"/></svg>',
};
const BTN = [
  ['fire', 'FIRE'], ['aim', 'AIM'], ['reload', 'RELOAD'], ['use', 'USE'], ['swap', 'SWAP'], ['crouch', 'CROUCH'], ['nade', 'NADE'], ['pause', ''],
];
const CSS = `
#touch.tc-root{position:fixed;inset:0;z-index:30;display:none;touch-action:none;-webkit-user-select:none;user-select:none;
  -webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;pointer-events:auto;--s:1;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
@media (orientation:portrait){#touch.tc-root{--s:.84}}
@media (max-height:340px){#touch.tc-root{--s:.86}}
#touch .tc-btn{position:absolute;box-sizing:border-box;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;
  color:rgba(235,244,255,.92);background:radial-gradient(circle at 50% 38%,rgba(40,52,70,.42),rgba(10,14,22,.38));
  border:1.5px solid rgba(190,215,255,.32);box-shadow:0 2px 10px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.08);
  backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);transition:transform .06s ease,background .1s,border-color .1s;
  font-size:calc(var(--s)*9px);font-weight:700;letter-spacing:.12em}
#touch .tc-btn svg{width:46%;height:46%;pointer-events:none}
#touch .tc-btn span{margin-top:2px;opacity:.85;pointer-events:none}
#touch .tc-btn.tc-press{transform:scale(.92);background:radial-gradient(circle at 50% 40%,rgba(120,180,255,.5),rgba(30,60,110,.45));border-color:rgba(160,210,255,.85)}
#touch .tc-btn.tc-on{border-color:#5fd0ff;color:#bfeeff;background:radial-gradient(circle at 50% 40%,rgba(40,150,220,.45),rgba(10,40,70,.45));box-shadow:0 0 14px rgba(70,190,255,.45)}
#touch .tc-btn.tc-hint{animation:tc-pulse 1s ease-in-out infinite;border-color:#ffc35c;color:#ffe2a8}
#touch .tc-btn.tc-dim{opacity:.38}
@keyframes tc-pulse{50%{box-shadow:0 0 18px rgba(255,190,80,.65)}}
#touch .tc-fire{width:calc(var(--s)*104px);height:calc(var(--s)*104px);right:calc(env(safe-area-inset-right,0px) + 22px);bottom:calc(env(safe-area-inset-bottom,0px) + 40px);
  border:2px solid rgba(255,120,100,.55);background:radial-gradient(circle at 50% 38%,rgba(120,30,25,.42),rgba(40,8,8,.38));color:#ffd9d2;font-size:calc(var(--s)*10px)}
#touch .tc-fire.tc-press{background:radial-gradient(circle at 50% 40%,rgba(255,90,60,.55),rgba(120,20,10,.45));border-color:rgba(255,170,150,.95)}
#touch .tc-aim{width:calc(var(--s)*70px);height:calc(var(--s)*70px);right:calc(env(safe-area-inset-right,0px) + 136px);bottom:calc(env(safe-area-inset-bottom,0px) + 26px)}
#touch .tc-reload{width:calc(var(--s)*58px);height:calc(var(--s)*58px);right:calc(env(safe-area-inset-right,0px) + 132px);bottom:calc(env(safe-area-inset-bottom,0px) + 112px)}
#touch .tc-swap{width:calc(var(--s)*58px);height:calc(var(--s)*58px);right:calc(env(safe-area-inset-right,0px) + 44px);bottom:calc(env(safe-area-inset-bottom,0px) + 158px)}
#touch .tc-nade{width:calc(var(--s)*54px);height:calc(var(--s)*54px);right:calc(env(safe-area-inset-right,0px) + 112px);bottom:calc(env(safe-area-inset-bottom,0px) + 186px)}
#touch .tc-crouch{width:calc(var(--s)*56px);height:calc(var(--s)*56px);right:calc(env(safe-area-inset-right,0px) + 220px);bottom:calc(env(safe-area-inset-bottom,0px) + 18px)}
#touch .tc-use{width:calc(var(--s)*64px);height:calc(var(--s)*64px);right:calc(env(safe-area-inset-right,0px) + 214px);bottom:calc(env(safe-area-inset-bottom,0px) + 96px)}
#touch .tc-pause{width:46px;height:46px;left:calc(env(safe-area-inset-left,0px) + 12px);top:calc(env(safe-area-inset-top,0px) + 10px);border-radius:12px}
#touch .tc-pause svg{width:56%;height:56%}
#touch .tc-badge{position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;border-radius:9px;background:#e9edf5;color:#0b1220;font-size:11px;
  letter-spacing:0;display:flex;align-items:center;justify-content:center;padding:0 4px;box-sizing:border-box}
#touch .tc-stick{position:absolute;width:calc(var(--s)*124px);height:calc(var(--s)*124px);margin:calc(var(--s)*-62px) 0 0 calc(var(--s)*-62px);border-radius:50%;
  left:calc(env(safe-area-inset-left,0px) + 110px);top:calc(100% - env(safe-area-inset-bottom,0px) - 110px);pointer-events:none;opacity:.32;
  border:2px solid rgba(200,225,255,.45);background:radial-gradient(circle,rgba(20,30,45,.15),rgba(10,16,26,.38));transition:opacity .15s}
#touch .tc-stick.tc-live{opacity:.95;transition:none}
#touch .tc-knob{position:absolute;left:50%;top:50%;width:calc(var(--s)*54px);height:calc(var(--s)*54px);margin:calc(var(--s)*-27px) 0 0 calc(var(--s)*-27px);border-radius:50%;
  background:radial-gradient(circle at 45% 35%,rgba(230,240,255,.75),rgba(140,170,210,.45));box-shadow:0 2px 8px rgba(0,0,0,.4)}
/* portrait: width is scarce, height is plentiful → stack the action cluster up the right edge so nothing
   reaches into the left-stick zone (left 45% of the screen) */
@media (orientation:portrait){
  #touch .tc-fire{right:calc(env(safe-area-inset-right,0px) + 16px);bottom:calc(env(safe-area-inset-bottom,0px) + 40px)}
  #touch .tc-aim{right:calc(env(safe-area-inset-right,0px) + 114px);bottom:calc(env(safe-area-inset-bottom,0px) + 28px)}
  #touch .tc-reload{right:calc(env(safe-area-inset-right,0px) + 120px);bottom:calc(env(safe-area-inset-bottom,0px) + 104px)}
  #touch .tc-swap{right:calc(env(safe-area-inset-right,0px) + 30px);bottom:calc(env(safe-area-inset-bottom,0px) + 146px)}
  #touch .tc-nade{right:calc(env(safe-area-inset-right,0px) + 100px);bottom:calc(env(safe-area-inset-bottom,0px) + 176px)}
  #touch .tc-use{right:calc(env(safe-area-inset-right,0px) + 24px);bottom:calc(env(safe-area-inset-bottom,0px) + 214px)}
  #touch .tc-crouch{right:calc(env(safe-area-inset-right,0px) + 104px);bottom:calc(env(safe-area-inset-bottom,0px) + 244px)}
  #touch .tc-stick{left:calc(env(safe-area-inset-left,0px) + 92px);top:calc(100% - env(safe-area-inset-bottom,0px) - 130px)}
}
#touch .tc-lookhint{position:absolute;right:calc(env(safe-area-inset-right,0px) + 40%);top:38%;color:rgba(220,235,255,.0);font-size:11px}
`;

function buildTouch() {
  const style = document.createElement('style');
  style.id = 'tc-style'; style.textContent = CSS;
  document.head.appendChild(style);
  const game = document.getElementById('game') || document.body;
  root = document.createElement('div');
  root.id = 'touch'; root.className = 'tc-root';
  root.innerHTML = `<div class="tc-stick"><div class="tc-knob"></div></div>` +
    BTN.map(([k, label]) => `<div class="tc-btn tc-${k}" data-b="${k}">${ICON[k]}${label ? `<span>${label}</span>` : ''}</div>`).join('');
  game.appendChild(root);
  for (const [k] of BTN) els[k] = root.querySelector(`.tc-${k}`);
  els.stick = root.querySelector('.tc-stick'); els.knob = root.querySelector('.tc-knob');
  const badge = document.createElement('div'); badge.className = 'tc-badge'; badge.textContent = '0'; els.nade.appendChild(badge); els.nadeBadge = badge;

  root.addEventListener('touchstart', onTouchStart, { passive: false });
  root.addEventListener('touchmove', onTouchMove, { passive: false });
  root.addEventListener('touchend', onTouchEnd, { passive: false });
  root.addEventListener('touchcancel', onTouchEnd, { passive: false });
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  // mouse fallback on the overlay (desktop devtools touch emulation without touch events)
  bus.on('interact', (d) => { if (els.use) els.use.classList.toggle('tc-hint', !!d); });
  bus.on('ammo', (d) => {
    if (!d) return;
    const g = (d.grenades | 0) + (d.pulses | 0);
    if (els.nadeBadge) els.nadeBadge.textContent = String(g);
    els.nade?.classList.toggle('tc-dim', g <= 0);
    const low = d.magSize ? d.mag <= Math.max(1, Math.floor(d.magSize * 0.25)) && d.reserve > 0 : false;
    els.reload?.classList.toggle('tc-hint', low);
  });
  root.style.display = visible ? 'block' : 'none';
}

let syncAim = null, syncCrouch = null;
function syncTouchUI() {
  if (!root) return;
  const a = input.aim, c = input.crouch;
  if (a !== syncAim) { els.aim?.classList.toggle('tc-on', a); syncAim = a; }
  if (c !== syncCrouch) { els.crouch?.classList.toggle('tc-on', c); syncCrouch = c; }
}

function stickRadius() { const s = parseFloat(getComputedStyle(root).getPropertyValue('--s')) || 1; return 56 * s; }

function onTouchStart(e) {
  if (e.cancelable) e.preventDefault();
  input.source = 'touch';
  for (const t of e.changedTouches) {
    const btn = t.target?.closest?.('.tc-btn');
    const now = performance.now();
    if (btn) {
      const b = btn.dataset.b;
      const rec = { kind: 'btn', b, el: btn, x: t.clientX, y: t.clientY, t: now };
      btn.classList.add('tc-press');
      switch (b) {
        case 'fire': touch.fire++; rec.look = true; edges.add('fire'); break;
        case 'aim': touch.aim = !touch.aim; break;
        case 'reload': edges.add('reload'); break;
        case 'use': touch.use = true; break;
        case 'swap': edges.add('swap'); break;
        case 'crouch': if (isPlaying()) input.crouch = !input.crouch; break;
        case 'nade': edges.add('grenade'); break;
        case 'pause': edges.add('pause'); break;
      }
      touch.ids.set(t.identifier, rec);
      continue;
    }
    const hasStick = [...touch.ids.values()].some((r) => r.kind === 'stick');
    if (t.clientX < innerWidth * 0.45 && !hasStick) {
      const R = stickRadius();
      const cx = clamp(t.clientX, R + 8, innerWidth * 0.45);
      const cy = clamp(t.clientY, R + 8, innerHeight - R - 8);
      touch.ids.set(t.identifier, { kind: 'stick', cx, cy, x: t.clientX, y: t.clientY, R });
      els.stick.style.left = cx + 'px'; els.stick.style.top = cy + 'px';
      els.stick.classList.add('tc-live');
      updateStick(touch.ids.get(t.identifier), t.clientX, t.clientY);
    } else {
      touch.ids.set(t.identifier, { kind: 'look', x: t.clientX, y: t.clientY, t: now, look: true });
    }
  }
  compose();
}

function updateStick(rec, x, y) {
  let dx = x - rec.cx, dy = y - rec.cy;
  const R = rec.R; let d = Math.hypot(dx, dy);
  // floating base: follow the thumb if it drags far past the rim
  if (d > R * 1.35) {
    const k = (d - R * 1.35) / d;
    rec.cx += dx * k; rec.cy += dy * k;
    els.stick.style.left = rec.cx + 'px'; els.stick.style.top = rec.cy + 'px';
    dx = x - rec.cx; dy = y - rec.cy; d = Math.hypot(dx, dy);
  }
  const kd = Math.min(d, R);
  const ux = d > 0 ? dx / d : 0, uy = d > 0 ? dy / d : 0;
  els.knob.style.transform = `translate(${ux * kd}px,${uy * kd}px)`;
  let m = d / R; m = m < 0.12 ? 0 : clamp((m - 0.12) / (0.82 - 0.12), 0, 1);
  touch.move.x = ux * m; touch.move.y = -uy * m;
}

function onTouchMove(e) {
  if (e.cancelable) e.preventDefault();
  for (const t of e.changedTouches) {
    const rec = touch.ids.get(t.identifier);
    if (!rec) continue;
    if (rec.kind === 'stick') { updateStick(rec, t.clientX, t.clientY); continue; }
    if (rec.look) {
      const now = performance.now();
      const dx = t.clientX - rec.x, dy = t.clientY - rec.y;
      const dtm = Math.max(4, now - (rec.t || now));
      const v = Math.hypot(dx, dy) / dtm;           // px per ms
      const accel = 1 + clamp((v - 0.35) * 0.75, 0, 1.25); // fast flicks turn further
      const k = 1.85 * accel;                        // touch → mouse-pixel equivalence
      if (isPlaying()) { lookDX += dx * k; lookDY += dy * k; }
      rec.x = t.clientX; rec.y = t.clientY; rec.t = now;
    }
  }
  compose();
}

function onTouchEnd(e) {
  if (e.cancelable) e.preventDefault();
  for (const t of e.changedTouches) {
    const rec = touch.ids.get(t.identifier);
    if (!rec) continue;
    touch.ids.delete(t.identifier);
    if (rec.kind === 'stick') {
      touch.move.x = touch.move.y = 0;
      els.stick.classList.remove('tc-live');
      els.knob.style.transform = '';
      els.stick.style.left = ''; els.stick.style.top = '';
    } else if (rec.kind === 'btn') {
      rec.el.classList.remove('tc-press');
      if (rec.b === 'fire') touch.fire = Math.max(0, touch.fire - 1);
      if (rec.b === 'use') touch.use = [...touch.ids.values()].some((r) => r.b === 'use');
    }
  }
  compose();
}
