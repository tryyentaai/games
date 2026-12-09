// KILLSWITCH — mission / objective runtime. CAMPAIGN-agent owned.
// Talks to other modules only through G.<module> (optional-chained) and the bus.
//
// Objective types: hack · plant · photo (hold-to-interact) · destroy (target enemies via G.enemies.spawnOne
// {type:'target', model}; also hold-to-interact "Set charge" → fused explosion, so it never soft-locks) ·
// collect (pickup events, key / weapon polling) · reach · rescue / escort (ally follows, delivered to E or `to`) ·
// kill (enemy:killed id match) · survive (timer + waves).
// Extras used by js/levels.js: obj.after, obj.onStart/onComplete/onFree action blocks, trigger conditions,
// level.ghostEnemies, level.pars. Public: start, update, useHeld, objectives, markerPositions, complete, fail, stop.
import { THREE, G, bus, T, cellToWorld, dist2D, angleDiff, yawFromDir } from './core.js';

const COLOR = { main: 0xffb020, optional: 0x53dcff, kill: 0xff4a3a, ally: 0x4aa8ff, extract: 0x45ff8a };
const css = (n) => '#' + n.toString(16).padStart(6, '0');
const WALK = new Set(['.', ',', 'S', 'E']);
const HOLD_TYPES = new Set(['hack', 'plant', 'photo', 'destroy']);
const DEFAULT_LABEL = { hack: 'Hack terminal', plant: 'Plant device', photo: 'Take photo', destroy: 'Set charge' };
const DEFAULT_HOLD = { hack: 3, plant: 2.5, photo: 1.2, destroy: 2.5 };
const FUSE = 3.5;

function lineSecs(text, secs) { return secs > 0 ? secs : Math.min(9, Math.max(2.5, 1.6 + String(text).length / 15)); }
function fmtClock(s) { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

export const missions = {
  objectives: [],
  running: false,
  level: null,
  diff: 1,
  list: [],

  init() {
    G.missions = this;
    bus.on('enemy:killed', (d) => { try { this._onKilled(d); } catch (e) { console.error('[missions.killed]', e); } });
    bus.on('pickup', (d) => { try { this._onPickup(d); } catch (e) { console.error('[missions.pickup]', e); } });
    bus.on('alarm', (d) => { try { this._onAlarm(d); } catch (e) { console.error('[missions.alarm]', e); } });
    bus.on('enemy:alert', () => { if (this.running && G.stats) G.stats.stealth = false; });
  },

  /* ------------------------------------------------------------------ lifecycle */
  start(level, difficulty) {
    this.stop();
    this.level = level || {};
    this.diff = difficulty ?? G.difficulty ?? 1;
    this.running = true; this.ended = false; this.token = (this.token || 0) + 1;
    this.list = []; this.objectives = [];
    this.markers = new Set(); this.markerAt = {}; this.killed = new Set(); this.dropPos = {};
    this.sched = []; this.dq = []; this.dT = 0.6;
    this.focus = null; this.lastInteract = null; this.heldAt = -1;
    this.civilians = 0; this.intel = 0; this.scriptedAlarm = false; this.markerT = 0;
    this.extraction = null;
    if (Array.isArray(level?.pars) && level.pars[this.diff] != null) level.par = level.pars[this.diff];

    const map = this.level.map || [];
    this.map = map;
    this.eCell = null;
    for (let r = 0; r < map.length && !this.eCell; r++) { const c = map[r].indexOf('E'); if (c >= 0) this.eCell = [c, r]; }

    if (G.stats) {
      G.stats.intel = 0;
      G.stats.intelTotal = (this.level.pickups || []).filter((p) => p.kind === 'intel').length;
    }

    // Ghost-only reinforcements baked into the level
    if (this.diff >= 2) for (const e of this.level.ghostEnemies || []) this._spawn(e);

    // objectives filtered by difficulty
    for (const def of this.level.objectives || []) {
      if ((def.minDifficulty || 0) > this.diff) continue;
      if (def.maxDifficulty != null && def.maxDifficulty < this.diff) continue;
      this.list.push(this._makeObjective(def));
    }
    this.triggers = (this.level.triggers || []).map((t) => ({ def: t, fired: false, pos: cellToWorld(t.at[0], t.at[1]) }));

    // allies for rescue/escort exist from the start
    for (const o of this.list) if (o.type === 'rescue' || o.type === 'escort') this._spawnAlly(o);

    this._say(this.level.dialog?.start);
    this._activateReady();
    this._emitUpdate();
  },

  stop() {
    this.running = false;
    for (const id of this.markers || []) { try { G.world?.removeMarker?.(id); } catch (e) { /* ignore */ } }
    this.markers = new Set();
    if (this.lastInteract) { this.lastInteract = null; bus.emit('interact', null); }
    this.focus = null; this.sched = []; this.dq = [];
    this.token = (this.token || 0) + 1;
  },

  complete() {
    if (!this.running || this.ended) return;
    this.ended = true;
    this._clearInteract();
    const lines = (this.level.dialog?.complete || []).slice();
    const tok = this.token;
    const play = (i) => {
      if (i >= lines.length || tok !== this.token) return;
      const [who, text, secs] = lines[i];
      bus.emit('dialog', { who, text, secs: lineSecs(text, secs) });
      setTimeout(() => play(i + 1), lineSecs(text, secs) * 1000 + 250);
    };
    play(0);
    for (const id of this.markers) { try { G.world?.removeMarker?.(id); } catch (e) { /* ignore */ } }
    this.markers.clear(); this.markerAt = {};
    bus.emit('mission:complete', {});
  },

  fail(reason = 'Mission failed.') {
    if (!this.running || this.ended) return;
    this.ended = true;
    this._clearInteract();
    bus.emit('mission:failed', { reason });
  },

  /* ------------------------------------------------------------------ per frame */
  update(dt) {
    if (!this.running || this.ended) return;
    try {
      const now = G.time;
      // scheduled actions
      if (this.sched.length) {
        const due = this.sched.filter((s) => s.t <= now);
        if (due.length) { this.sched = this.sched.filter((s) => s.t > now); for (const s of due) { try { s.fn(); } catch (e) { console.error('[missions.sched]', e); } } }
      }
      // dialog queue (one line at a time)
      this.dT -= dt;
      if (this.dT <= 0 && this.dq.length) {
        const [who, text, secs] = this.dq.shift();
        const s = lineSecs(text, secs);
        bus.emit('dialog', { who, text, secs: s });
        this.dT = s + 0.35;
      }
      const pl = G.player;
      const ppos = pl?.pos;
      if (ppos && pl.alive !== false) this._checkTriggers(ppos);
      let dirty = false;
      for (const o of this.list) if (o.active && !o.done && !o.failed) dirty = this._updateObjective(o, dt, ppos) || dirty;
      if (this.extraction && !this.extraction.done && ppos) {
        const e = this.extraction.targets[0];
        if (dist2D(ppos, e.pos) < T * 0.65) { this.extraction.done = true; this._emitUpdate(); bus.emit('objective:complete', { id: 'extract', text: this.extraction.baseText }); this.complete(); return; }
      }
      if (dirty) this._emitUpdate();
      this._updateFocus(ppos);
      // hold decay when USE released
      if (this.focus && now - this.heldAt > 0.25 && this.focus.t.progress > 0) {
        this.focus.t.progress = Math.max(0, this.focus.t.progress - dt * 0.6);
      }
      this._emitInteract();
      // moving markers (kill targets, allies)
      this.markerT -= dt;
      if (this.markerT <= 0) { this.markerT = 0.5; this._refreshMovingMarkers(); }
      // fail conditions
      const f = this.level.failIf || {};
      if (f.timer > 0 && G.time > f.timer) this.fail('Out of time. The window has closed.');
    } catch (e) { console.error('[missions.update]', e); }
  },

  useHeld(dt) {
    if (!this.running || this.ended) return;
    if (!this.focus) this._updateFocus(G.player?.pos);
    const f = this.focus; if (!f) return;
    const t = f.t, o = f.o;
    if (t.done || t.armed) return;
    this.heldAt = G.time;
    t.progress = Math.min(1, t.progress + (dt || 0) / (o.hold || 1));
    if (t.progress >= 1) this._interactDone(o, t);
    this._emitInteract();
  },

  markerPositions() {
    if (!this.running) return [];
    const out = [];
    for (const o of this.list) {
      if (!o.active || o.done || o.failed) continue;
      const col = css(o.optional ? COLOR.optional : o.type === 'kill' ? COLOR.kill : COLOR.main);
      if (o.type === 'kill') { for (const id of o.killIds) { if (this.killed.has(id)) continue; const e = this._enemy(id); if (e?.pos) out.push({ x: e.pos.x, z: e.pos.z, color: col }); } continue; }
      if (o.type === 'rescue' || o.type === 'escort') {
        if (!o.freed) { const p = o.ally?.pos || o.targets[0]?.pos; if (p) out.push({ x: p.x, z: p.z, color: css(COLOR.ally) }); }
        else if (o.dest) out.push({ x: o.dest.x, z: o.dest.z, color: css(COLOR.extract) });
        continue;
      }
      if (o.type === 'survive') continue;
      if (o.type === 'collect' && !o.targets.length && o.item && this.dropPos[o.item]) { const p = this.dropPos[o.item]; out.push({ x: p.x, z: p.z, color: col }); continue; }
      for (const t of o.targets) if (!t.done) out.push({ x: t.pos.x, z: t.pos.z, color: col });
    }
    if (this.extraction && !this.extraction.done) { const p = this.extraction.targets[0].pos; out.push({ x: p.x, z: p.z, color: css(COLOR.extract) }); }
    return out;
  },

  /* ------------------------------------------------------------------ objectives */
  _makeObjective(def) {
    const targets = (def.at || []).map(([c, r], i) => {
      const ch = this.map[Math.round(r)]?.[Math.round(c)];
      return { c, r, i, pos: cellToWorld(c, r), solid: !WALK.has(ch), done: false, progress: 0, armed: false, fuse: 0 };
    });
    const o = {
      def, id: def.id, type: def.type, baseText: def.text || def.id, optional: !!def.optional,
      active: false, done: false, failed: false, targets, got: 0,
      hold: def.hold || DEFAULT_HOLD[def.type] || 2,
      label: def.label || DEFAULT_LABEL[def.type] || 'Use',
      killIds: def.type === 'kill' ? [].concat(def.target || []) : [],
      need: def.count || (def.type === 'kill' ? [].concat(def.target || []).length : Math.max(1, targets.length)),
      item: def.item, kind: def.kind,
      remaining: def.seconds || 0, elapsed: 0, wavesFired: 0, lastShown: '',
      freed: def.type === 'escort', ally: null, dest: null, missingT: 0,
    };
    if (o.type === 'rescue' || o.type === 'escort') {
      const to = def.to || this.eCell;
      o.dest = to ? cellToWorld(to[0], to[1]) : null;
    }
    return o;
  },

  _text(o) {
    let t = o.baseText;
    if ((o.type === 'rescue' || o.type === 'escort') && o.freed && o.def.escortText) t = o.def.escortText;
    if (o.type === 'survive' && !o.done) t += ` (${fmtClock(o.remaining)})`;
    else if (o.need > 1) t += ` (${Math.min(o.got, o.need)}/${o.need})`;
    return t;
  },

  _emitUpdate() {
    const list = this.list.filter((o) => o.active || o.done || o.failed).map((o) => ({ id: o.id, text: this._text(o), done: o.done, failed: o.failed, optional: o.optional }));
    if (this.extraction) list.push({ id: 'extract', text: this.extraction.baseText, done: this.extraction.done, failed: false, optional: false });
    this.objectives = list;
    bus.emit('objective:update', { list });
  },

  _depsDone(o) {
    const after = [].concat(o.def.after || []);
    return after.every((id) => { const d = this.list.find((x) => x.id === id); return !d || d.done; });
  },

  _activateReady() {
    let any = true;
    while (any) {
      any = false;
      for (const o of this.list) if (!o.active && !o.done && this._depsDone(o)) { this._activate(o); any = true; }
    }
  },

  _activate(o) {
    o.active = true;
    this._run(o.def.onStart);
    if (o.type === 'destroy') {
      o.targets.forEach((t, i) => {
        t.enemyId = `${o.id}_t${i}`;
        const e = this._spawn({ type: 'target', model: o.def.model || 'generic', at: [t.c, t.r], id: t.enemyId, hp: o.def.hp || 150, name: o.baseText, facing: 0 });
        t.enemy = e || this._enemy(t.enemyId);
      });
    }
    if (o.type === 'kill') { o.got = o.killIds.filter((id) => this.killed.has(id)).length; }
    this._placeMarkers(o);
    if (o.type === 'kill' && o.got >= o.need) this._complete(o);
  },

  _placeMarkers(o) {
    const col = o.optional ? COLOR.optional : COLOR.main;
    if (o.type === 'kill' || o.type === 'survive' || o.type === 'rescue' || o.type === 'escort') { this._refreshMovingMarkers(); return; }
    for (const t of o.targets) if (!t.done) this._marker(`${o.id}:${t.i}`, t.pos, col);
  },

  _marker(id, pos, color) {
    const last = this.markerAt[id];
    if (this.markers.has(id) && last && Math.hypot(last.x - pos.x, last.z - pos.z) < 0.75) return;
    this.markerAt[id] = { x: pos.x, z: pos.z };
    try { if (this.markers.has(id)) G.world?.removeMarker?.(id); G.world?.marker?.(id, pos.clone ? pos.clone() : new THREE.Vector3(pos.x, 0, pos.z), color); this.markers.add(id); } catch (e) { console.error('[missions.marker]', e); }
  },
  _unmark(id) { delete this.markerAt?.[id]; if (!this.markers.has(id)) return; try { G.world?.removeMarker?.(id); } catch (e) { /* ignore */ } this.markers.delete(id); },

  _refreshMovingMarkers() {
    for (const o of this.list) {
      if (!o.active) continue;
      if (o.type === 'kill') {
        o.killIds.forEach((id, i) => {
          const mid = `${o.id}:k${i}`;
          const e = this._enemy(id);
          if (o.done || this.killed.has(id) || !e?.pos) this._unmark(mid);
          else this._marker(mid, new THREE.Vector3(e.pos.x, 0, e.pos.z), o.optional ? COLOR.optional : COLOR.kill);
        });
      } else if (o.type === 'rescue' || o.type === 'escort') {
        const mid = `${o.id}:ally`, did = `${o.id}:dest`;
        if (o.done || o.failed) { this._unmark(mid); this._unmark(did); continue; }
        if (!o.freed) { const p = o.ally?.pos || o.targets[0]?.pos; if (p) this._marker(mid, new THREE.Vector3(p.x, 0, p.z), COLOR.ally); }
        else { this._unmark(mid); if (o.dest && !this.markers.has(did)) this._marker(did, o.dest, COLOR.extract); }
      } else if (o.type === 'collect' && !o.targets.length && o.item && this.dropPos[o.item] && !o.done) {
        const mid = `${o.id}:drop`; if (!this.markers.has(mid)) this._marker(mid, this.dropPos[o.item], COLOR.main);
      }
    }
  },

  _updateObjective(o, dt, ppos) {
    switch (o.type) {
      case 'destroy': {
        for (const t of o.targets) {
          if (t.done) continue;
          if (t.armed) { t.fuse -= dt; if (t.fuse <= 0) this._detonate(o, t); continue; }
          const e = t.enemy || this._enemy(t.enemyId);
          if (e && (e.alive === false || e.hp <= 0)) this._targetDone(o, t);
        }
        return false;
      }
      case 'reach': {
        if (!ppos) return false;
        for (const t of o.targets) if (!t.done && dist2D(ppos, t.pos) < T * 0.6) this._targetDone(o, t);
        return false;
      }
      case 'collect': {
        if (o.kind === 'key' && o.item && G.player?.keys?.has?.(o.item)) { o.got = o.need; this._complete(o); return true; }
        if (o.kind === 'weapon' && o.item && Array.isArray(G.weapons?.owned) && G.weapons.owned.includes(o.item)) { o.got = o.need; this._complete(o); return true; }
        return false;
      }
      case 'kill': {
        let changed = false;
        for (const id of o.killIds) {
          if (this.killed.has(id)) continue;
          const e = this._enemy(id);
          if (e && (e.alive === false)) { this.killed.add(id); if (o.def.drop) this._drop(o, e); changed = true; continue; }
          if (!e) {
            // fallback: target missing (enemies module failed to spawn it) → try to spawn, then concede
            o.missingT += dt;
            if (o.missingT > 2 && !o.respawned) {
              o.respawned = true;
              const def = [...(this.level.enemies || []), ...(this.level.ghostEnemies || [])].find((x) => x.id === id);
              if (def) this._spawn(def);
            } else if (o.missingT > 6) { console.warn(`[missions] kill target '${id}' not present; auto-resolving`); this.killed.add(id); if (o.def.drop) this._drop(o, { pos: G.player?.pos }); changed = true; }
          } else o.missingT = 0;
        }
        if (changed) { o.got = o.killIds.filter((id) => this.killed.has(id)).length; if (o.got >= o.need) this._complete(o); }
        return changed;
      }
      case 'survive': {
        o.elapsed += dt; o.remaining = Math.max(0, (o.def.seconds || 0) - o.elapsed);
        const waves = o.def.waves || [];
        while (o.wavesFired < waves.length && o.elapsed >= waves[o.wavesFired].t) { this._run(waves[o.wavesFired]); o.wavesFired++; }
        if (o.remaining <= 0) { this._complete(o); return true; }
        const shown = fmtClock(o.remaining);
        if (shown !== o.lastShown) { o.lastShown = shown; return true; }
        return false;
      }
      case 'rescue': case 'escort': {
        const ally = o.ally || (o.ally = this._enemy(o.def.ally));
        if (ally && (ally.alive === false || ally.hp <= 0)) { o.failed = true; this._emitUpdate(); this.fail(`${o.def.allyName || 'The asset'} is dead. Mission failed.`); return false; }
        if (!o.freed) {
          const p = ally?.pos || o.targets[0]?.pos;
          if (ppos && p && dist2D(ppos, p) < 2.8) {
            o.freed = true;
            if (ally) { ally.following = true; ally.captive = false; }
            this._run(o.def.onFree);
            this._refreshMovingMarkers();
            if (!o.dest) this._complete(o);
            return true;
          }
          return false;
        }
        if (ally && !ally.following) ally.following = true;
        if (o.dest && ppos) {
          const allyNear = ally?.pos ? dist2D(ally.pos, o.dest) < 4.5 : false;
          const playerNear = dist2D(ppos, o.dest) < 3.2;
          const allyClose = !ally?.pos || dist2D(ally.pos, ppos) < 14;
          if (allyNear || (playerNear && allyClose)) { this._complete(o); return true; }
        }
        return false;
      }
      default: return false;
    }
  },

  _targetDone(o, t) {
    if (t.done || o.done) return;
    t.done = true; t.progress = 1;
    this._unmark(`${o.id}:${t.i}`);
    o.got = o.targets.filter((x) => x.done).length;
    if (this.focus?.t === t) this.focus = null;
    if (o.got >= o.need) this._complete(o);
    else { bus.emit('toast', { text: `${o.baseText} (${o.got}/${o.need})` }); this._emitUpdate(); }
  },

  _complete(o) {
    if (o.done || o.failed || this.ended) return;
    o.done = true;
    for (const t of o.targets) { t.done = true; this._unmark(`${o.id}:${t.i}`); }
    for (const id of [...this.markers]) if (id.startsWith(o.id + ':')) this._unmark(id);
    bus.emit('objective:complete', { id: o.id, text: this._text(o) });
    this._run(o.def.onComplete);
    this._activateReady();
    this._checkAllDone();
    this._emitUpdate();
  },

  _checkAllDone() {
    if (this.ended || this.extraction) return;
    const req = this.list.filter((o) => !o.optional);
    if (!req.every((o) => o.done)) return;
    if (this.eCell) {
      const pos = cellToWorld(this.eCell[0], this.eCell[1]);
      this.extraction = { baseText: 'Reach extraction', done: false, targets: [{ pos }] };
      this._marker('extract', pos, COLOR.extract);
      if (this.level.dialog?.extract) this._say(this.level.dialog.extract);
      this._emitUpdate();
    } else {
      this.complete();
    }
  },

  /* ------------------------------------------------------------------ interaction */
  _updateFocus(ppos) {
    this.focus = null;
    if (!ppos || G.player?.alive === false) return;
    const yaw = G.player?.yaw ?? 0;
    let best = null, bestD = Infinity;
    for (const o of this.list) {
      if (!o.active || o.done || !HOLD_TYPES.has(o.type)) continue;
      for (const t of o.targets) {
        if (t.done || t.armed) continue;
        const d = dist2D(ppos, t.pos);
        const photo = o.type === 'photo';
        const range = photo ? 14 : t.solid ? 3.3 : 2.5;
        if (d > range) continue;
        if (d > 1.2) {
          const a = yawFromDir(t.pos.x - ppos.x, t.pos.z - ppos.z);
          if (Math.abs(angleDiff(yaw, a)) > (photo ? 0.35 : 1.2)) continue;
        }
        if (photo && !t.solid && G.world?.lineOfSight) {
          try { const eye = G.player.eye || new THREE.Vector3(ppos.x, 1.6, ppos.z); if (!G.world.lineOfSight(eye, new THREE.Vector3(t.pos.x, 1, t.pos.z))) continue; } catch (e) { /* ignore */ }
        }
        if (d < bestD) { bestD = d; best = { o, t }; }
      }
    }
    this.focus = best;
  },

  _interactDone(o, t) {
    if (o.type === 'destroy') {
      t.armed = true; t.fuse = FUSE; t.progress = 1;
      bus.emit('toast', { text: 'Charge set. Move!' });
      try { G.audio?.play?.('beep', { pos: t.pos }); } catch (e) { /* optional */ }
      this.focus = null;
      return;
    }
    if (o.type === 'photo') { try { G.audio?.play?.('shutter', { pos: t.pos }); } catch (e) { /* optional */ } }
    this._targetDone(o, t);
  },

  _detonate(o, t) {
    const pos = new THREE.Vector3(t.pos.x, 0.8, t.pos.z);
    bus.emit('explosion', { pos, radius: 3, damage: 120, by: 'player' });
    const e = t.enemy || this._enemy(t.enemyId);
    if (e && e.alive !== false) { try { G.enemies?.damage?.(e, 1e6, 'body', new THREE.Vector3(0, 1, 0)); } catch (err) { /* ignore */ } }
    this._targetDone(o, t);
  },

  _emitInteract() {
    const f = this.focus;
    if (!f) { this._clearInteract(); return; }
    const progress = Math.round(f.t.progress * 100) / 100;
    const label = f.o.label;
    const li = this.lastInteract;
    if (!li || li.label !== label || li.progress !== progress) {
      this.lastInteract = { label, progress };
      bus.emit('interact', { label, progress });
    }
  },
  _clearInteract() { if (this.lastInteract) { this.lastInteract = null; bus.emit('interact', null); } },

  /* ------------------------------------------------------------------ triggers & actions */
  _checkTriggers(ppos) {
    for (const tr of this.triggers) {
      const d = tr.def;
      if (tr.fired && d.once !== false) continue;
      if (d.once === false && tr.cool > G.time) continue;
      if (dist2D(ppos, tr.pos) > (d.radius ?? 1.5) * T) continue;
      if (d.after && [].concat(d.after).some((id) => { const o = this.list.find((x) => x.id === id); return o && !o.done; })) continue;
      if (d.unless && [].concat(d.unless).some((id) => this.list.find((x) => x.id === id)?.done)) continue;
      if (d.noKey && G.player?.keys?.has?.(d.noKey)) continue;
      tr.fired = true; tr.cool = G.time + 8;
      this._run(d);
    }
  },

  _run(a) {
    if (!a) return;
    this._say(a.say);
    if (a.toast) bus.emit('toast', { text: a.toast });
    const rest = () => {
      for (const [c, r] of a.unlock || []) bus.emit('door:unlock', { cell: [c, r] });
      for (const [c, r] of a.explode || []) bus.emit('explosion', { pos: cellToWorld(c, r, 1), radius: 4, damage: 90, by: 'mission' });
      if (a.alarm) this._raiseAlarm();
      for (const s of a.spawn || []) this._spawn(s);
    };
    if (a.delay > 0) { const tok = this.token; this.sched.push({ t: G.time + a.delay, fn: () => { if (tok === this.token) rest(); } }); } else rest();
  },

  _raiseAlarm() {
    this.scriptedAlarm = true;
    if (typeof G.enemies?.raiseAlarm === 'function') { try { G.enemies.raiseAlarm(); } catch (e) { console.error('[missions.raiseAlarm]', e); } }
    else bus.emit('alarm', { on: true });
  },

  _say(lines) { for (const l of lines || []) if (Array.isArray(l) && l[1]) this.dq.push(l); },

  _spawn(def) {
    if (!def) return null;
    const d = { type: 'guard', ...def, at: [...def.at] };
    if (d.patrol) d.patrol = d.patrol.map((p) => [...p]);
    try {
      const e = G.enemies?.spawnOne?.(d);
      return (e && typeof e === 'object') ? e : (d.id ? this._enemy(d.id) : null);
    } catch (e) { console.error('[missions.spawn]', e); return null; }
  },

  _spawnAlly(o) {
    const id = o.def.ally || `${o.id}_ally`;
    o.def.ally = id;
    let e = this._enemy(id);
    if (!e) {
      const [c, r] = o.def.at?.[0] || [0, 0];
      e = this._spawn({ type: 'ally', at: [c, r], id, name: o.def.allyName || 'Asset', facing: 180 });
    }
    o.ally = e || null;
    if (e) { e.following = o.type === 'escort'; if (o.type === 'escort') e.captive = false; }
  },

  _enemy(id) {
    if (!id) return null;
    const l = G.enemies?.list;
    return Array.isArray(l) ? l.find((e) => e && e.id === id) || null : null;
  },

  /* ------------------------------------------------------------------ bus handlers */
  _onKilled(d) {
    if (!this.running || this.ended) return;
    const e = d?.enemy; if (!e) return;
    if (e.id) this.killed.add(e.id);
    // civilians
    if (e.type === 'civilian' && (!d.by || d.by === 'player')) {
      this.civilians++; if (G.stats) G.stats.civilians = this.civilians;
      const lim = this.level.failIf?.civiliansKilled || 0;
      if (lim > 0 && this.civilians >= lim) { this.fail('Civilian casualty. The operation is burned.'); return; }
      else bus.emit('toast', { text: 'Civilian casualty' });
    }
    // allies / protected
    for (const o of this.list) {
      if ((o.type === 'rescue' || o.type === 'escort') && !o.done && (e === o.ally || (e.id && e.id === o.def.ally))) {
        o.failed = true; this._emitUpdate(); this.fail(`${o.def.allyName || 'The asset'} is dead. Mission failed.`); return;
      }
      if (o.def.protect && [].concat(o.def.protect).includes(e.id)) { o.failed = true; this._emitUpdate(); this.fail('A protected target was destroyed.'); return; }
    }
    let dirty = false;
    for (const o of this.list) {
      if (!o.active || o.done) continue;
      if (o.type === 'destroy') { for (const t of o.targets) if (!t.done && (t.enemyId === e.id || t.enemy === e)) this._targetDone(o, t); }
      if (o.type === 'kill' && o.killIds.includes(e.id)) {
        if (o.def.drop) this._drop(o, e);
        o.got = o.killIds.filter((id) => this.killed.has(id)).length; dirty = true;
        if (o.got >= o.need) this._complete(o);
      }
    }
    // drops for kill objectives not yet active (e.g. killed before activation)
    for (const o of this.list) if (!o.active && o.type === 'kill' && o.def.drop && o.killIds.includes(e.id)) this._drop(o, e);
    if (dirty) this._emitUpdate();
  },

  _drop(o, e) {
    if (o.dropped) return;
    o.dropped = true;
    const drop = o.def.drop;
    const pos = e.pos ? new THREE.Vector3(e.pos.x, 0, e.pos.z) : G.player?.pos?.clone?.();
    if (drop.id && pos) this.dropPos[drop.id] = pos;
    if (typeof G.world?.spawnPickup === 'function') {
      try { G.world.spawnPickup(drop.kind, drop.id, drop.amount || 1, pos); return; } catch (err) { console.error('[missions.drop]', err); }
    }
    bus.emit('pickup', { kind: drop.kind, id: drop.id, amount: drop.amount || 1, label: drop.label });
  },

  _onPickup(d) {
    if (!this.running || this.ended || !d) return;
    if (d.kind === 'intel') { this.intel++; if (G.stats) G.stats.intel = this.intel; }
    for (const o of this.list) {
      if (!o.active || o.done || o.type !== 'collect') continue;
      const kindOk = o.kind ? d.kind === o.kind : (d.kind === 'intel' || d.kind === 'key');
      if (!kindOk || (o.item && d.id !== o.item)) continue;
      const ppos = G.player?.pos;
      const open = o.targets.filter((t) => !t.done);
      if (open.length) {
        let t = open[0];
        if (ppos) t = open.reduce((a, b) => (dist2D(ppos, a.pos) <= dist2D(ppos, b.pos) ? a : b));
        this._targetDone(o, t);
      } else { o.got++; if (o.got >= o.need) this._complete(o); else this._emitUpdate(); }
    }
  },

  _onAlarm(d) {
    if (!this.running || this.ended || !d?.on) return;
    if (G.stats) G.stats.stealth = false; // alarm count is kept by enemies.raiseAlarm
    const f = this.level.failIf || {};
    if (f.alarm && this.diff >= 2 && !this.scriptedAlarm) this.fail('Alarm raised. Ghost protocol broken.');
  },
};
