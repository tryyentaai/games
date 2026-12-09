// KILLSWITCH — Operation Parallax · campaign data. CAMPAIGN-agent owned.
// Pure data module (no imports) so tests can load it in Node.
//
// Authoring helper: layouts may contain ANCHOR glyphs that are not in the tile legend. mk() converts them
// into entities / pickups / named points and replaces each with the surrounding floor tile, so every
// exported `map` uses the contract legend only.
//   enemies : g guard · h heavy · s sniper · m camera · u turret · d drone · n civilian · a ally · z boss
//   pickups : A armor · H health · G frag grenades · I intel · o ammo (weapon id from def.ammo, in reading order)
//   named   : 0-9 ! @ $ % & * + = ? < > ^   → p('1') returns [c,r]; def.under maps a named anchor onto a prop tile
//             (e.g. a hack target that sits on a terminal 'T' or a rack 'r').
// def.tag['c,r'] merges overrides (id, patrol, facing, weapon, stationary...) into the auto entity at that cell.
// Extra mission fields used by js/missions.js (all optional, ignored by other modules):
//   objective.after (id|[ids])   objective only activates once those are done
//   objective.onStart/onComplete/onFree   action blocks {say, spawn, unlock, alarm, explode, toast, delay}
//   objective.label (interact prompt), model/hp (destroy), item/kind (collect), ally/to/escortText (rescue),
//   waves (survive) [{t, spawn, say}], drop {kind,id,amount} (kill: spawned at the corpse)
//   trigger.after / trigger.unless (objective ids), trigger.noKey ('red'|'blue'), trigger.delay (s)
//   level.ghostEnemies (spawned only on Ghost), level.pars [recruit, operative, ghost]

const ENT = { g: 'guard', h: 'heavy', s: 'sniper', m: 'camera', u: 'turret', d: 'drone', n: 'civilian', a: 'ally', z: 'boss' };
const PICK = { A: 'armor', H: 'health', G: 'grenade', I: 'intel', o: 'ammo' };
const NAMED = '0123456789!@$%&*+=?<>^';
const AMMO = { whisper: 24, vespa: 64, sentinel: 60, mauler: 12, kestrel: 10, hammer: 120, pulse: 2 };
const WALK = new Set(['.', ',', 'S', 'E']);

function mk(def, extra) {
  const H = def.layout.length, W = def.layout[0].length;
  const raw = def.layout.map((r) => [...r]);
  const anchors = [], named = {};
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const ch = raw[r][c];
    if (ch === undefined) continue;
    if (ENT[ch] || PICK[ch] || NAMED.includes(ch)) {
      anchors.push({ ch, c, r });
      if (NAMED.includes(ch)) named[ch] = [c, r];
      raw[r][c] = null;
    }
  }
  for (const a of anchors) {
    let f = def.under?.[a.ch];
    if (!f) {
      let dots = 0, commas = 0;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const t = raw[a.r + dr]?.[a.c + dc];
        if (t === '.') dots++; else if (t === ',') commas++;
      }
      f = commas > dots ? ',' : dots > commas ? '.' : (def.floor || '.');
    }
    raw[a.r][a.c] = f;
  }
  const map = raw.map((r) => r.join(''));
  const walk = (c, r) => r >= 0 && r < H && c >= 0 && c < W && WALK.has(map[r][c]);
  const autoFacing = (c, r) => {
    let best = 0, bestLen = -1;
    for (const [dc, dr, deg] of [[0, -1, 0], [-1, 0, 90], [0, 1, 180], [1, 0, 270]]) {
      let n = 0; while (n < 14 && walk(c + dc * (n + 1), r + dr * (n + 1))) n++;
      if (n > bestLen) { bestLen = n; best = deg; }
    }
    return best;
  };
  const tag = def.tag || {};
  const enemies = [], pickups = [];
  let ammoI = 0, intelI = 0;
  for (const a of anchors) {
    const key = `${a.c},${a.r}`;
    if (ENT[a.ch]) {
      const type = ENT[a.ch];
      const e = { type, at: [a.c, a.r], facing: autoFacing(a.c, a.r) };
      const w = def.arms?.[type]; if (w) e.weapon = w;
      if (type === 'sniper' || type === 'camera' || type === 'turret') e.stationary = true;
      if (type === 'boss') { e.id = 'varga'; e.name = 'Lucien Varga'; }
      enemies.push(Object.assign(e, tag[key] || {}));
    } else if (PICK[a.ch]) {
      const kind = PICK[a.ch];
      const pk = { kind, at: [a.c, a.r] };
      if (kind === 'ammo') { const list = def.ammo || ['whisper']; pk.id = list[Math.min(ammoI++, list.length - 1)]; pk.amount = AMMO[pk.id] || 24; }
      else if (kind === 'armor') pk.amount = 50;
      else if (kind === 'health') pk.amount = 40;
      else if (kind === 'grenade') { pk.id = 'frag'; pk.amount = 2; }
      else if (kind === 'intel') { pk.id = `${def.id}_intel${++intelI}`; pk.amount = 1; pk.label = 'Intel: ' + (def.intel?.[intelI - 1] || 'classified file'); }
      pickups.push(Object.assign(pk, tag[key] || {}));
    }
  }
  const p = (ch) => { if (!named[ch]) throw new Error(`${def.id}: missing anchor '${ch}'`); return [...named[ch]]; };
  const ex = extra ? extra(p) : {};
  const out = {};
  for (const [k, v] of Object.entries(def)) if (!['layout', 'under', 'ammo', 'arms', 'tag', 'intel', 'floor'].includes(k)) out[k] = v;
  out.map = map;
  out.enemies = [...enemies, ...(ex.enemies || [])];
  out.pickups = [...pickups, ...(ex.pickups || [])];
  for (const [k, v] of Object.entries(ex)) if (k !== 'enemies' && k !== 'pickups') out[k] = v;
  return out;
}

const W = (id, at) => ({ kind: 'weapon', id, at, amount: AMMO[id] || 0 });
const g = (at, o = {}) => ({ type: 'guard', at, ...o });

/* =====================================================================================================
   MISSION 1 — COLD STORAGE · Svalbard. Stealth tutorial.
   ===================================================================================================== */
const M1 = mk({
  id: 'm1', name: 'Cold Storage', location: 'Longyearbyen, Svalbard', time: '02:14 local',
  theme: 'arctic', ceiling: false, wallHeight: 4.5, fog: [0x0b1622, 18, 70], sky: 'night', music: 'stealth',
  facing: 0, par: 330, pars: [420, 330, 270],
  briefing: {
    title: 'Cold Storage',
    text: 'Varga Dynamics leases a decommissioned seed-vault annex outside Longyearbyen and calls it cold storage. '
      + 'LANTERN thinks it holds the procurement archive for a project called PARALLAX. Copy three archive racks, '
      + 'leave nothing behind, and be gone before the shift change. Nobody should ever know we were there.',
    intel: [
      'Night shift: about a dozen VDX Security in arctic kit. A camera sweeps the perimeter gate.',
      'Archive racks sit in the west hall, the east hall and the main vault.',
      'The main vault is red-locked. The keycard lives in the security office, east side.',
      'A Black Sea shipment leaves at dawn. Photograph its manifest if you pass the loading dock.',
      'Quill opens the maintenance hatch once the data is out. Extraction on the north ridge.',
    ],
  },
  arms: { guard: 'vespa', heavy: 'mauler' },
  ammo: ['whisper'],
  intel: ['Archive access roster', 'Security office duty log', 'Guard hut shipping slip'],
  under: { 1: 'r', 2: 'r', 3: 'T', 4: 'T', 6: 'C' },
  tag: {
    '18,23': { patrol: [[18, 23], [30, 23], [30, 27], [18, 27]] },
    '11,15': { patrol: [[11, 15], [11, 18], [25, 18], [25, 15]] },
    '14,8': { patrol: [[14, 8], [27, 7], [3, 7]] },
    '13,25': { patrol: [[13, 25], [6, 22], [13, 25], [24, 26]] },
  },
  layout: [
    '########################################',
    '#I......#.............#.......#,,,,,,,,#',
    '#.rr.rr.#.P.rrr.rrr.P.#.rr.rr.#,,C,,,,,#',
    '#...g...#......3......#.......X,,,,,,,,#',
    '#.rr.r1.#.P.rrr.rrr.P.#.2r.rr.#,,,,,,C,#',
    '#.......#..m.....g....#.....g.#,,,,E,,,#',
    '####D##########R##########D####,,,,,,,,#',
    '#.m...........................#,C,,,,,,#',
    '#..c......P...g......c......o.#,,,,,,,,#',
    '####D##########D##########D####,,v,,,,,#',
    '#.c...C.c#P..g......P#.4...k.I#,,,,,C,,#',
    '#........#...kkTkk...#.kg...k.#,,,,,,,,#',
    '#.CC..o.c#P.........P#5...A..o#,,,,,,,,#',
    '####D##########D########################',
    '#,vv,,C6C,,,,,P,,,,,,P,,,,,,,,,#.o..k.I#',
    '#,,,,,c,,,,g,,,,,,,,,,,,,,,,,,,#.......#',
    '#,c,,,,,,,,,,,,,,,,,,,,,,,,,,,,D..A....#',
    '#,,,,C,,,,,,P,,,,,,,,P,,,,,c,,,#k..g..k#',
    '#,,,,,,,,,,,,,,,,g,,,,,,,,,,,,,#########',
    '#,,C,,,,,,,,,,,,,,,,,,,,,,,,,,,,,c,,,,,#',
    '#################,,,###############,####',
    '#,,,,,,,,,,,,,,,m,,,,,,,,,,,,,,,,,,,,,,#',
    '#,,,C,,,,,,,,,,,,,,,,,,,,,,,,,,,,c,,,,,#',
    '#,,,,,,,,vv,,,,,,,g,,,,,,,,,,,,,,,,,,,,#',
    '#,,c,,,,,,,,,,,,,,,,,,,,,C,,,,,,,,,,,,,#',
    '#,,,,,,,,,,,,g,,,,,,,,,,,,,,,,,vv,,,,,,#',
    '#,,,,,,C,,,,,,,,,,,,,,,,,,,,,,,,,,,g,,,#',
    '#,,S,,,,,,,,,,,,c,,,,,,,,,,C,,,,,,,,,,,#',
    '#,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,#',
    '########################################',
  ],
}, (p) => ({
  loadout: { weapons: ['knife', 'whisper'], ammo: { whisper: 48 }, grenades: 0 },
  pickups: [{ kind: 'key', id: 'red', at: p('5'), amount: 1, label: 'Red keycard — main vault' }],
  ghostEnemies: [g([20, 8], { weapon: 'vespa', patrol: [[20, 8], [20, 7], [5, 7]] }), g([24, 16], { weapon: 'vespa' }), { type: 'camera', at: [9, 1], facing: 270, stationary: true }],
  objectives: [
    { id: 'o1', text: 'Copy the archive racks', type: 'hack', at: [p('1'), p('2'), p('3')], hold: 3, label: 'Copy archive rack', minDifficulty: 0,
      onComplete: {
        say: [['QUILL', 'All three copied. Popping the maintenance hatch in the east archive. Go.', 4],
          ['HALE', 'Patrol on the ridge just turned back toward the hatch. Make it clean.', 4]],
        unlock: [[30, 3]],
        spawn: [g([34, 9], { weapon: 'vespa', patrol: [[34, 9], [36, 2]] }), g([37, 11], { weapon: 'vespa', facing: 90 })],
      } },
    { id: 'o2', text: 'Photograph the shipment manifest', type: 'photo', at: [p('6')], hold: 1.2, label: 'Photograph manifest', optional: true, minDifficulty: 0,
      onComplete: { say: [['QUILL', 'Manifest says "climate sensors." Climate sensors don\'t need armed escorts.', 4]] } },
    { id: 'o3', text: 'Wipe the security logs', type: 'hack', at: [p('4')], hold: 2.5, label: 'Wipe security logs', minDifficulty: 1 },
    { id: 'o4', text: 'Tag the supply truck with a tracker', type: 'plant', at: [[2, 14]], hold: 2, label: 'Plant tracker', minDifficulty: 2 },
  ],
  failIf: { civiliansKilled: 0, alarm: true, timer: 0 },
  triggers: [
    { at: [18, 21], radius: 2.5, say: [['QUILL', 'Gate camera sweeps on a loop. Wait for the gap, or put a round through the lens.', 4.5]] },
    { at: [6, 16], radius: 2.5, unless: 'o2', say: [['HALE', 'That container is the dawn shipment. Get a clean photo of the manifest.', 4]] },
    { at: [15, 10], radius: 2, say: [['QUILL', 'You\'re in. Racks are on your HUD. Vault door is red-keyed. Security office, east side.', 5]] },
    { at: [15, 7], radius: 1.6, noKey: 'red', say: [['HALE', 'Red lock. Find the keycard before you touch that door.', 3.5]] },
    { at: [15, 4], radius: 2, say: [['QUILL', 'That is a lot of storage for a company that sells thermostats.', 4]] },
  ],
  dialog: {
    start: [
      ['HALE', 'Ember, Hale. Wind is gusting forty knots. They won\'t hear you. They will still see you.', 5],
      ['QUILL', 'Quill on comms. Three racks, one copy each. Please don\'t set anything on fire. It\'s minus thirty.', 5],
      ['HALE', 'Silenced pistol only. Crouch to move quiet, stay out of the floodlights, use the cover.', 5],
    ],
    complete: [
      ['QUILL', 'Data\'s clean. Every file mentions something called PARALLAX.', 4],
      ['HALE', 'Then PARALLAX is our problem now. Good work, Ember.', 4],
    ],
  },
  outro: 'The archive is a ledger of orbital launch contracts routed through a Varga Dynamics shell company. One word repeats on every page: PARALLAX. Quill is already pulling threads, and one of them leads to a courier in Neo-Kowloon.',
}));

/* =====================================================================================================
   MISSION 2 — NEON STATIC · Neo-Kowloon. Rooftop intercept, market crowds, ambush.
   ===================================================================================================== */
const M2 = mk({
  id: 'm2', name: 'Neon Static', location: 'Neo-Kowloon, Hong Kong', time: '23:40 local',
  theme: 'neon', ceiling: false, wallHeight: 5, fog: [0x140a24, 16, 75], sky: 'night', music: 'tension',
  facing: 0, par: 360, pars: [450, 360, 300],
  briefing: {
    title: 'Neon Static',
    text: 'A Varga courier is carrying PARALLAX drone routing tables across Neo-Kowloon tonight, on a physical cipher key so '
      + 'nothing ever touches a network. Take him on the rooftops, take the key, and use it on the routing server behind '
      + 'the Jade Circuit arcade. When VDX realises what you have, they will come for it. Hold until Quill gets it out.',
    intel: [
      'Courier: grey coat, two VDX minders, working the roofs above the night market.',
      'The cipher key opens the blue-locked server room at the back of the arcade.',
      'Market and arcade are packed with civilians. Disciplined fire only.',
      'Quill has cached a Vespa SMG on the stairwell roof.',
      'Exfil: metro stair at the far west end of the night market.',
    ],
  },
  arms: { guard: 'vespa', heavy: 'mauler' },
  ammo: ['vespa', 'vespa', 'whisper', 'vespa'],
  intel: ['Courier route card', 'Arcade owner\'s ledger', 'VDX duty roster'],
  under: { 3: 'T', 9: 'T' },
  tag: {
    '21,21': { patrol: [[21, 21], [26, 21], [26, 27], [16, 27]] },
    '8,13': { patrol: [[8, 13], [19, 14], [19, 3], [3, 3]] },
    '15,9': { patrol: [[15, 9], [3, 9], [3, 14], [15, 14]] },
    '30,14': { patrol: [[30, 14], [41, 14], [41, 7], [30, 7]] },
  },
  layout: [
    '############################################',
    '#....................#...........#rrr.r.rrr#',
    '#.E..k.k.k...k.k.k...#.9.T.T.T.T.#r.......r#',
    '#....................#...........#r...3...r#',
    '#.P..n.....P....n....D.T.T.T.T.T.#r.......r#',
    '#....kkk......kkk....#...........#..g...A..#',
    '#.......n............#...........####B######',
    '#.P........P.......P.#.......g.............#',
    '#....kkk......kkk.n..#.TT.TT.TT.....TT.TT..#',
    '#.......I......g.....#..........g..........#',
    '#.P..n.....P.........#.TT.TT.TT..P..TT.TT..#',
    '#....kkk......kkk....#.........n...........#',
    '#....................D.TT.TT.TT.....TT.TT..#',
    '#.k.k...g.......k.k..#.....................#',
    '#....................#..k..k..g..k..k..I...#',
    '#..C..........c....o.#..m..................#',
    '#....................#.c..........C......c.#',
    '######D#############################D#######',
    '#~~~~~.~~~~~~~~~~~~~~~~~~~~~~~~~~~~~.~~~~~~#',
    '#~~~~~.~~~~~~~~~~~~~~~~~~~~~~~~~~~~~.~~~~~~#',
    '#............~~..............~~.....g......#',
    '#.vv....C....~~.C....g.....C.~~..C......C..#',
    '#.vv.........~~...#####......~~.........g..#',
    '#........g...~~...#...#..vv..~~.vv..1...vv.#',
    '#' + '.C..........' + '..' + '...D.4.#......' + '~~' + '.vv......vv.' + '#',
    '#.....c......~~...#Io.#......~~......8.....#',
    '#...........o~~...#####...g..~~..g.........#',
    '#..A.....vv..~~.....................C......#',
    '#..S.....vv..~~.vv......C....~~..c.....h...#',
    '#.........H..~~.vv...........~~..........A.#',
    '#............~~.......c......~~.C.......o..#',
    '############################################',
  ],
}, (p) => ({
  loadout: { weapons: ['knife', 'whisper'], ammo: { whisper: 60 }, grenades: 0 },
  enemies: [g(p('1'), { id: 'courier', name: 'Courier', weapon: 'vespa', hp: 140, patrol: [[36, 23], [40, 25], [36, 29], [33, 25]] })],
  pickups: [W('vespa', p('4'))],
  ghostEnemies: [g([12, 7], { weapon: 'vespa' }), g([38, 10], { weapon: 'vespa' }), { type: 'camera', at: [41, 7], facing: 90, stationary: true }],
  objectives: [
    { id: 'o1', text: 'Intercept the courier', type: 'kill', target: 'courier', minDifficulty: 0,
      drop: { kind: 'key', id: 'blue', amount: 1, label: 'Cipher key (blue)' },
      onComplete: { say: [['QUILL', 'Courier\'s down. The cipher key fell near the body. Grab it.', 4]] } },
    { id: 'o2', text: 'Recover the cipher key', type: 'collect', kind: 'key', item: 'blue', after: 'o1', minDifficulty: 0,
      onComplete: { say: [['HALE', 'Server room is behind the arcade, blue lock. Through the crowd, and mind your fire.', 5]] } },
    { id: 'o3', text: 'Download Varga\'s drone routing', type: 'hack', at: [p('3')], hold: 4, label: 'Download drone routing', after: 'o2', minDifficulty: 0 },
    { id: 'o4', text: 'Survive the VDX ambush', type: 'survive', seconds: 45, after: 'o3', minDifficulty: 0,
      onStart: {
        say: [['QUILL', 'Routing tables pulled. Uh-oh. Every VDX phone in the district just lit up.', 4],
          ['HALE', 'Ambush inbound. Dig in and hold until Quill\'s upload clears.', 4]],
        alarm: true,
        spawn: [g([36, 16]), g([41, 13]), g([25, 7]), g([28, 15], { type: 'heavy', weapon: 'mauler' })],
      },
      waves: [
        { t: 15, spawn: [g([22, 9]), g([40, 9]), { type: 'drone', at: [30, 11] }] },
        { t: 30, spawn: [g([24, 16]), { type: 'heavy', at: [33, 7], weapon: 'mauler' }, { type: 'drone', at: [38, 14] }],
          say: [['QUILL', 'Upload at eighty percent. Keep them off the server.', 3]] },
      ],
      onComplete: { say: [['QUILL', 'Upload clear. Metro stair, west end of the market. Run.', 4]] } },
    { id: 'o5', text: 'Destroy the rooftop signal jammer', type: 'destroy', at: [p('8')], model: 'antenna', hp: 120, label: 'Set charge', minDifficulty: 1 },
    { id: 'o6', text: 'Wipe the arcade CCTV hub', type: 'hack', at: [p('9')], hold: 3, label: 'Wipe CCTV', minDifficulty: 2 },
  ],
  failIf: { civiliansKilled: 2, alarm: false, timer: 0 },
  triggers: [
    { at: [34, 22], radius: 3, say: [['HALE', 'That\'s him. Grey coat, two minders. Drop him before he reaches the arcade.', 4.5]] },
    { at: [20, 24], radius: 2, say: [['QUILL', 'Vespa SMG. Louder than your pistol. Much more persuasive.', 3.5]] },
    { at: [6, 16], radius: 2.5, say: [['HALE', 'Night market. Hands in pockets, eyes down, nobody looks at a tourist.', 4]] },
    { at: [37, 7], radius: 1.6, noKey: 'blue', say: [['QUILL', 'Blue lock. That\'s what the courier\'s key is for.', 3]] },
  ],
  dialog: {
    start: [
      ['HALE', 'Rooftops are slick. The courier is two buildings east, moving with a pair of minders.', 5],
      ['QUILL', 'I stashed a Vespa in the stairwell hut on the next roof. Planks bridge the gaps. Don\'t look down.', 5],
    ],
    complete: [
      ['HALE', 'Routing tables show drone crates staging out of a gas rig in the Black Sea.', 4],
      ['QUILL', 'Also found an excellent noodle place. Unrelated.', 3],
    ],
  },
  outro: 'The routing tables map PARALLAX test drones staging through Varga\'s offshore gas rig, Iron Tide. LANTERN\'s informant aboard, codename WREN, has gone dark.',
}));

/* =====================================================================================================
   MISSION 3 — IRON TIDE · Black Sea gas rig. Rescue + escort, plant trackers, sabotage.
   ===================================================================================================== */
const SEA13 = '~~~~~~~~~~~~~', SEA18 = '~~~~~~~~~~~~~~~~~~', DECK_GAP = '~~~~~~~~~~~~,~~~~~~~~~~~';
const M3 = mk({
  id: 'm3', name: 'Iron Tide', location: 'Black Sea, 90 km off Constanța', time: '04:50 local',
  theme: 'rig', ceiling: false, wallHeight: 4, fog: [0x1a2228, 14, 65], sky: 'storm', music: 'action',
  facing: 0, par: 420, pars: [540, 420, 360],
  briefing: {
    title: 'Iron Tide',
    text: 'Varga\'s Iron Tide platform stopped pumping gas eight months ago. Now it stages PARALLAX drones for shipment. '
      + 'Our informant aboard, WREN, was exposed two days ago and is held in the processing module. Get Wren to the helipad, '
      + 'tag the drone crates so we can follow them home, and cut the fuel line so nothing flies tonight.',
    intel: [
      'WREN: Varga Dynamics logistics engineer, held in the red-locked brig. The foreman\'s office has the card.',
      'Drone crates on the west platform and main deck. Hold USE on each to fix a tracker.',
      'Fuel manifold on the east platform. Shoot it or set a charge.',
      'A Sentinel assault rifle and frags are stashed on the boat dock.',
      'The storm has grounded their gunship, for now. Extraction from the helipad.',
    ],
  },
  arms: { guard: 'sentinel', heavy: 'mauler' },
  ammo: ['sentinel', 'vespa', 'sentinel'],
  intel: ['Foreman\'s shipping schedule', 'Crate serial manifest', 'Wren\'s hidden notebook'],
  under: { 3: 'C', 4: 'C', 6: 'C', 8: 'T' },
  tag: {
    '22,10': { patrol: [[22, 10], [31, 10], [31, 23], [22, 23]] },
    '3,28': { patrol: [[3, 28], [16, 28], [16, 31]] },
    '6,14': { patrol: [[6, 14], [6, 10], [4, 12], [6, 19]] },
  },
  layout: [
    '############################################',
    '#' + SEA13 + '................' + SEA13 + '#',
    '#' + SEA13 + '..c..........c..' + SEA13 + '#',
    '#' + SEA13 + '......g.........' + SEA13 + '#',
    '#' + SEA13 + '.......E........' + SEA13 + '#',
    '#' + SEA13 + '.C............C.' + SEA13 + '#',
    '#' + SEA13 + '.........h......' + SEA13 + '#',
    '#' + SEA13 + '................' + SEA13 + '#',
    '#~~~~~~~~~~~~~~~~~~~,,,~~~~~~~~~~~~~~~~~~~~#',
    '#~~~~~~~~~~~~~~~~~~~,,,~~~~~~~~~~~~~~~~~~~~#',
    '#.......~~..C.........g.......C...~~...G...#',
    '#.C.3.C.~~....................g...~~.PP.PP.#',
    '#.......,,..P...c.........c...P...,,.......#',
    '#.vv....~~....################....~~...h...#',
    '#.vv..g.~~....#k..1.I#.T.8.T.#....~~.......#',
    '#.......~~....#k....g#...g...#....~~.P...P.#',
    '#.C.4.C.~~....###D#####D######....~~...5...#',
    '#.......~~....D..............#....~~.P...P.#',
    '#..c....~~....#.........c....D....,,..g....#',
    '#....o..~~....#######R########....~~.c...c.#',
    '#.C.g.C.~~....#..c....g......#....~~...I...#',
    '#.......~~....#......2...c...#....~~..o..A.#',
    '#...g...,,....################....~~.C...C.#',
    '#.c.....~~..c.......g.............~~...m...#',
    '#.......~~.....6.........P....C...~~.......#',
    '#..I....~~' + DECK_GAP + '~~~~~~~~~#',
    '#.......~~' + DECK_GAP + '~~~~~~~~~#',
    '#.......c.......C......g.' + SEA18 + '#',
    '#..g.....................' + SEA18 + '#',
    '#....C.......c.....o.....' + SEA18 + '#',
    '#..S....7................' + SEA18 + '#',
    '#.vv....A............c...' + SEA18 + '#',
    '#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~#',
    '############################################',
  ],
}, (p) => ({
  loadout: { weapons: ['knife', 'whisper', 'vespa'], ammo: { whisper: 48, vespa: 96 }, grenades: 0 },
  pickups: [W('sentinel', p('7')), { kind: 'grenade', id: 'frag', at: [10, 30], amount: 3 }, { kind: 'key', id: 'red', at: p('1'), amount: 1, label: 'Red keycard — brig' }],
  ghostEnemies: [g([15, 11], { weapon: 'sentinel' }), g([40, 20], { weapon: 'sentinel' }), { type: 'heavy', at: [27, 3], weapon: 'mauler' }],
  objectives: [
    { id: 'o1', text: 'Free WREN from the brig', escortText: 'Get WREN to the helipad', type: 'rescue', at: [p('2')], ally: 'wren', allyName: 'Wren', minDifficulty: 0,
      onFree: {
        say: [['WREN', 'LANTERN? Thank god. They made me in a day, Ember. Someone on your side is talking.', 5],
          ['HALE', 'Get Wren to the helipad. Keep yourself between Wren and the guns.', 4]],
        alarm: true,
        spawn: [g([18, 2]), g([26, 6]), { type: 'heavy', at: [22, 1], weapon: 'mauler' }, g([12, 11]), g([31, 22])],
      } },
    { id: 'o2', text: 'Tag the drone crates', type: 'plant', at: [p('3'), p('4'), p('6')], hold: 2.5, label: 'Plant tracker', minDifficulty: 0,
      onComplete: { say: [['QUILL', 'Three trackers live. Wherever those crates go, we go.', 3.5]] } },
    { id: 'o3', text: 'Cut the rig\'s fuel line', type: 'destroy', at: [p('5')], model: 'fuel', hp: 160, label: 'Set charge', minDifficulty: 1,
      onComplete: { say: [['QUILL', 'Fuel line\'s gone. That rig isn\'t launching anything for a month.', 4]] } },
    { id: 'o4', text: 'Download the rig\'s cargo manifest', type: 'hack', at: [p('8')], hold: 3, label: 'Download manifest', minDifficulty: 2 },
  ],
  failIf: { civiliansKilled: 0, alarm: false, timer: 0 },
  triggers: [
    { at: [5, 13], radius: 3, say: [['QUILL', 'Drone crates. Hold USE on each one to fix a tracker.', 3.5]] },
    { at: [21, 18], radius: 1.6, noKey: 'red', say: [['HALE', 'Brig is red-locked. Foreman\'s office, north side of the module.', 4]] },
    { at: [37, 16], radius: 3, unless: 'o3', say: [['QUILL', 'Fuel manifold. Bullets, a frag or a charge. Pick your favourite.', 3.5]] },
    { at: [21, 9], radius: 2, say: [['HALE', 'Helipad\'s above you. Wind\'s brutal up there. So is the cover.', 3.5]] },
  ],
  dialog: {
    start: [
      ['HALE', 'Seas at six metres. Your boat won\'t wait long. Wren first, then the crates.', 4.5],
      ['QUILL', 'Sentinel rifle and frags in the dock locker. Treat the frags like a guest list. Exclusive.', 5],
    ],
    complete: [
      ['WREN', 'Those crates go to an airbase in the Atacama. And Varga hosts investors in Dubai on Friday.', 5],
      ['HALE', 'Then we\'re going to a party.', 3],
    ],
  },
  outro: 'The trackers ping from the Black Sea to Dubai, where Lucien Varga is courting PARALLAX investors at the top of the Glass Harbor tower. Wren\'s parting words stay with you: they knew she was LANTERN within a day.',
}));

/* =====================================================================================================
   MISSION 4 — GLASS HARBOR · Varga Dynamics tower, Dubai. Social stealth among civilians.
   ===================================================================================================== */
const M4 = mk({
  id: 'm4', name: 'Glass Harbor', location: 'Glass Harbor Tower, Dubai — 87th floor', time: '21:30 local',
  theme: 'tower', ceiling: true, wallHeight: 4.5, fog: [0x1c1426, 22, 80], sky: 'night', music: 'stealth',
  facing: 0, par: 360, pars: [480, 360, 300],
  briefing: {
    title: 'Glass Harbor',
    text: 'Lucien Varga is hosting PARALLAX investors on the 87th floor of his Glass Harbor tower. You are on the list as a '
      + 'defense attaché. Lift the executive keycard from the security chief\'s office, get into Varga\'s private office '
      + 'and plant a listening bug on his desk. Nobody at this party gets hurt. This one needs a scalpel, not a hammer.',
    intel: [
      'The gala floor is full of investors and press. One civilian casualty scrubs the operation.',
      'Executive keycard: security chief\'s office, off the executive corridor. Cameras watch the corridor.',
      'Varga\'s office: blue-locked, north-east corner, glass on two sides.',
      'Exit: the window-cleaning rig at the north-west corner of the bar.',
    ],
  },
  arms: { guard: 'whisper', heavy: 'vespa' },
  ammo: ['whisper', 'whisper', 'vespa'],
  intel: ['Investor seating plan', 'Varga\'s handwritten note: "H. — Friday"', 'Security chief\'s camera schedule'],
  under: { 1: 'k', 3: 'T', 4: 'T' },
  floor: ',',
  tag: {
    '21,8': { patrol: [[21, 8], [28, 8], [28, 19], [14, 19], [14, 8]] },
    '20,23': { patrol: [[20, 23], [40, 22], [20, 23], [2, 22]] },
    '6,16': { patrol: [[6, 16], [2, 19], [10, 19]] },
    '38,13': { patrol: [[38, 13], [41, 14], [33, 13]] },
  },
  layout: [
    '                                            ',
    ' #WWWWW#WWWWW#WWWWW#WWWWW#WWWWW#WWWWW#WWWWW ',
    '#E,,,,,,,,,4#,,,,,,,,,,,,,,,,,,#m.........W ',
    '#,kk,,n,,kk,#,,P,,,,,,,,,,,,P,,#.C......C.W ',
    '#,,,,,,,,,,,#,,,,,n,,,,,n,,,,,,#..........W ',
    '#kkkkkk,,,n,#,,,,kk,,,,,,kk,,,,#...kk1k...W ',
    '#,,n,,,,,,,,D,,,,,,,,,n,,,,,,,,#..........W ',
    '#,kk,,,,kk,,#,,P,,,,,,,,,,,,P,,#.T......T.W ',
    '#,,,,,g,,,,,#,,,,,,,,g,,,,,,,,,#....g.....W ',
    '#,,,,,,,,,,,#,n,,,,,~~~~,,,,,n,#.P......P.W ',
    '#,kk,,I,,kk,#,,,,kk,~~~~,kk,,,,#....I.....W ',
    '#,,,,,,,,,,,#,,P,,,,~~~~,,,,P,,#..........W ',
    '######D######,,,,,,,,,,,,,,,,,,#####B###### ',
    '#,,,,,,,,,,,#,,,,,,,,,,,,,,,,,,D......g...# ',
    '#,kk,,n,,kk,#,,P,,,,,,,,,,,,P,,#........m.# ',
    '#,,,,,,,,,,,D,,,,kk,,n,,,kk,,,,##D######### ',
    '#,n,,,g,,,n,#,n,,,,,,,,,,,,,,,,#...k2k....# ',
    '#,kk,,,,,kk,#,,,,,,,,g,,,,,,,,,#..........# ',
    '#,,,,,,,,,,,#,,P,,,,,,,,,,,,P,,#.T..g...T.# ',
    '#,,,,,,,,,A,#,,,,,n,,,,,,,,,,,,#.......o..# ',
    '#,,,,,,,,,,,#,,,,,,,,,,,,,,,,,,#..C....C..# ',
    '####D################D##################### ',
    '#..................................g......# ',
    '#...................g.....................# ',
    '######D##############D##############D###### ',
    '#kkkk...kkkk#,,,,,,,,,,,,,,,,,,#TTT....TTT# ',
    '#...........#,P,,,,,,,,,,,,,,P,#.....7....# ',
    '#.kkk.g.kkk.#,,kkk,,,,,,,,,,,,,#.g......3.# ',
    '#...........#,,,,,,,,S,,,,,,,,,#..........# ',
    '#.C..o.H..C.#,P,,,,,,,,,,,,,,P,#.A..o...I.# ',
    '########################################### ',
  ],
}, (p) => ({
  loadout: { weapons: ['knife', 'whisper', 'vespa'], ammo: { whisper: 60, vespa: 64 }, grenades: 1 },
  pickups: [{ kind: 'key', id: 'blue', at: p('2'), amount: 1, label: 'Executive keycard (blue)' }, W('mauler', p('7'))],
  ghostEnemies: [g([25, 13], { weapon: 'whisper' }), g([8, 22], { weapon: 'whisper' }), { type: 'camera', at: [13, 2], facing: 270, stationary: true }],
  objectives: [
    { id: 'o1', text: 'Lift the executive keycard', type: 'collect', kind: 'key', item: 'blue', at: [p('2')], minDifficulty: 0,
      onComplete: { say: [['QUILL', 'Keycard\'s live. Varga\'s office, north-east. Blue door off the executive corridor.', 4]] } },
    { id: 'o2', text: 'Bug Varga\'s desk', type: 'plant', at: [p('1')], hold: 3, label: 'Plant listening bug', minDifficulty: 0,
      onComplete: {
        say: [['QUILL', 'Bug is live. Varga\'s on a call. Patching it through.', 3.5],
          ['VARGA', 'Our friend at LANTERN says their agent is already on my floor. Find them. Quietly.', 5],
          ['HALE', '...We have a leak. Abort to the window rig, Ember. Now.', 4]],
        alarm: true, delay: 0,
        spawn: [g([14, 13]), g([29, 13]), g([3, 9]), g([10, 4]), { type: 'heavy', at: [21, 19], weapon: 'vespa' }],
      } },
    { id: 'o3', text: 'Clone the investor guest list', type: 'hack', at: [p('4')], hold: 2.5, label: 'Clone guest list', minDifficulty: 1 },
    { id: 'o4', text: 'Loop the security cameras', type: 'hack', at: [p('3')], hold: 3, label: 'Loop cameras', minDifficulty: 2,
      onComplete: { say: [['QUILL', 'Cameras are looping last Tuesday. Nobody was interesting last Tuesday.', 4]] } },
  ],
  failIf: { civiliansKilled: 1, alarm: true, timer: 0 },
  triggers: [
    { at: [21, 22], radius: 2.5, say: [['HALE', 'Gala\'s upstairs. Guards are hired for looks, not judgement. Don\'t test that.', 4.5]] },
    { at: [33, 13], radius: 2, say: [['QUILL', 'Executive corridor. Security chief\'s door is the one under the camera.', 4]] },
    { at: [36, 13], radius: 1.4, noKey: 'blue', say: [['QUILL', 'Blue lock. You need the executive keycard.', 3]] },
    { at: [36, 6], radius: 2.5, say: [['HALE', 'Varga\'s desk. Bug goes under the lip, not on top. He\'s paranoid.', 4]] },
  ],
  dialog: {
    start: [
      ['HALE', 'Smile, Ember. You\'re a defense attaché with a dull job and a better tailor.', 4.5],
      ['QUILL', 'One civilian hit and the op is scrubbed. Silenced pistol, short bursts, good manners.', 5],
    ],
    complete: [
      ['QUILL', 'Bug\'s still transmitting. Varga\'s flying to his Atacama airbase. So are we.', 4.5],
      ['HALE', 'Whoever the leak is, I\'ll find them. Stay sharp.', 3.5],
    ],
  },
  outro: 'Varga knew you were coming. Somebody inside LANTERN is selling. The bug\'s first hours point to a PARALLAX launch site in Chile\'s Atacama desert, and Hale orders a strike before the window closes.',
}));

/* =====================================================================================================
   MISSION 5 — DUST PROTOCOL · Atacama airbase. Loud sabotage under sniper fire. The twist.
   ===================================================================================================== */
const M5 = mk({
  id: 'm5', name: 'Dust Protocol', location: 'Atacama Desert, Chile', time: '13:05 local',
  theme: 'desert', ceiling: false, wallHeight: 5, fog: [0xd8b98a, 40, 140], sky: 'day', music: 'action',
  facing: 0, par: 480, pars: [600, 480, 420],
  briefing: {
    title: 'Dust Protocol',
    text: 'Varga\'s Atacama airbase launches PARALLAX\'s drone fleet. Destroy all four launch racks, blind the base by '
      + 'sabotaging its comms antenna, and pull the flight data from the control tower. It holds the satellite handshake '
      + 'codes we need to stop PARALLAX for good. This is not a quiet one. Snipers own the runway.',
    intel: [
      'Launch racks: two in Hangar A, one on the apron, one in Hangar B.',
      'Flight data server is red-locked inside the tower. The duty officer keeps the key in the barracks.',
      'Comms antenna stands in the north-east compound, guarded by a turret and a marksman.',
      'A Kestrel sniper rifle is racked in Hangar B. A Mauler shotgun in the barracks.',
      'Extraction: Hale\'s bird at the south-east end of the runway.',
    ],
  },
  arms: { guard: 'sentinel', heavy: 'mauler', sniper: 'kestrel' },
  ammo: ['sentinel', 'vespa', 'sentinel', 'kestrel'],
  intel: ['Duty officer\'s launch schedule', 'Antenna frequency table', 'Encrypted payment ledger'],
  under: { 2: 'T' },
  tag: {
    '24,8': { id: 'brandt', name: 'Commander Brandt', hp: 320 },
    '32,29': { patrol: [[32, 29], [6, 30]] },
    '22,18': { patrol: [[22, 18], [27, 21], [19, 21], [18, 13]] },
    '10,16': { patrol: [[10, 16], [14, 13], [4, 13], [4, 19]] },
  },
  layout: [
    '################################################',
    '#T.k..1#k.k.k.#,,,,,,,,,,,,,,,,,,,#..........g.#',
    '#..I...#......#,,,,###########,,,,#.v....s.....#',
    '#.g....D......#,,,,#rr..2..rr#,,,,#......,.....#',
    '########.k.k.k#,,,,#r.......r#,,,,#...c..3..c..#',
    '#.k.k.k...g...D,,,,#.........#,,,,#............#',
    '#.............#,,,,#####R#####,,,,#.u........v.#',
    '#.k.k.k...o...#,,,,#..k...k..#,,,,#....g.......#',
    '#.9...A.......#,,,,D....h....#,,,,#.C......C...#',
    '#######D#######,,,,#.T.....m.#,,,,#.....I......#',
    '#,,,,,,,,,,,,,,,,,,#....o....D,,,,######,#######',
    '#,,,,,,,,,,,,,,,,,,#####D#####,,,,,,,,,,,,,,,,,#',
    '#,###############.............###############,,#',
    '#,#..........g..#..C...d...C..#..........I..#,,#',
    '#,#..vvv...C.C..#.............#..C.C...vvv..#,,#',
    '#,#..vvv........D.............D........vvv..#,,#',
    '#,#.......g.....#....c...c....#.....h.......#,,#',
    '#,#.4.......c...#......6......#...c.......7.#,,#',
    '#,#.............#.....g.......#.............#,,#',
    '#,#..c...vvv....#.............#....vvv...c..#,,#',
    '#,#......vvv..5.#..C.......C..#.8..vvv......#,,#',
    '#,#.o......g....#......G......#....g.....o..#,,#',
    '#,####......#####.............####......#####,,#',
    '#.....g................................g.......#',
    '#.......c..........vv...........c.............s#',
    '#.........d....................................#',
    '#..c..........g............................c...#',
    '#....................h.........................#',
    '#.....,,,,,,.....,,,,,,.....,,,,,,.....,,,,,,..#',
    '#.........vv....................g..............#',
    '#..............................................#',
    '#...c.........................c..........c.....#',
    '#,,,,,,C,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,C,,,,,#',
    '#,S,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,E,,#',
    '#,,,C,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,#',
    '################################################',
  ],
}, (p) => ({
  loadout: { weapons: ['knife', 'whisper', 'vespa', 'sentinel'], ammo: { whisper: 36, vespa: 96, sentinel: 120 }, grenades: 3 },
  pickups: [W('mauler', p('9')), W('kestrel', p('8')), { kind: 'key', id: 'red', at: p('1'), amount: 1, label: 'Red keycard — flight data' }],
  ghostEnemies: [{ type: 'sniper', at: [1, 24], facing: 270, weapon: 'kestrel', stationary: true }, { type: 'heavy', at: [23, 15], weapon: 'mauler' }, { type: 'drone', at: [38, 27] }],
  objectives: [
    { id: 'o1', text: 'Destroy the drone launch racks', type: 'destroy', at: [p('4'), p('5'), p('6'), p('7')], model: 'drone_rack', hp: 220, label: 'Set charge', minDifficulty: 0,
      onComplete: { say: [['QUILL', 'All four racks are scrap. Their fleet just became a parade float.', 4]] } },
    { id: 'o2', text: 'Sabotage the comms antenna', type: 'destroy', at: [p('3')], model: 'antenna', hp: 260, label: 'Set charge', minDifficulty: 1,
      onComplete: { say: [['HALE', 'Antenna\'s down. They can\'t call for help. Neither can anyone else.', 4]] } },
    { id: 'o3', text: 'Steal the flight data', type: 'hack', at: [p('2')], hold: 4, label: 'Download flight data', minDifficulty: 0,
      onComplete: { say: [['QUILL', 'Flight data\'s mine. ...Huh. There\'s a payment ledger buried in here. Decrypting.', 4.5]] } },
    { id: 'o4', text: 'Eliminate Commander Brandt', type: 'kill', target: 'brandt', minDifficulty: 2 },
  ],
  failIf: { civiliansKilled: 0, alarm: false, timer: 0 },
  triggers: [
    { at: [20, 25], radius: 3, say: [['QUILL', 'Glint on the east end of the taxiway. Sniper. Don\'t sightsee out there.', 4]] },
    { at: [24, 12], radius: 2, noKey: 'red', say: [['HALE', 'Flight data room is red-locked. Duty officer\'s key is in the barracks.', 4]] },
    { at: [9, 17], radius: 3, say: [['QUILL', 'Launch rack. Shoot it, frag it, or hold USE to set a charge.', 3.5]] },
    { at: [40, 11], radius: 2, say: [['HALE', 'Antenna compound. Turret on the left, marksman on the right.', 3.5]] },
    { at: [33, 18], radius: 3, say: [['QUILL', 'Kestrel on the rack. Their snipers are about to have a bad afternoon.', 4]] },
  ],
  dialog: {
    start: [
      ['HALE', 'Daylight, open ground, snipers on the long lines. Use the hangars, Ember.', 4.5],
      ['QUILL', 'Racks are marked. Shoot them or set charges. I\'m not fussy.', 3.5],
    ],
    complete: [
      ['QUILL', 'Ember, the ledger. The payments route to a LANTERN account. Hale\'s account.', 5],
      ['HALE', 'I\'m sorry, Ember. PARALLAX was always going to win. I just picked the side that does.', 5],
    ],
  },
  outro: 'The extraction bird is VDX. Hale sold the route, the timing and you. The last thing Ember sees is the desert tilting sideways as the stun rounds hit.',
}));

/* =====================================================================================================
   MISSION 6 — BLACKWATER · VDX black site. Knife start, gear up, break Quill out.
   ===================================================================================================== */
const M6 = mk({
  id: 'm6', name: 'Undertow', location: 'VDX Black Site, Patagonia', time: '03:30 local',
  theme: 'prison', ceiling: true, wallHeight: 4, fog: [0x101418, 12, 55], sky: 'indoor', music: 'tension',
  facing: 270, par: 420, pars: [540, 420, 360],
  briefing: {
    title: 'Undertow',
    text: 'Hale handed you to Varga. You wake in a VDX black site with a blade sewn into your boot and nothing else. '
      + 'Quill was swept up in the same purge and is two blocks over. Get out of your cell, recover your gear from the armory, '
      + 'break Quill out, and take a truck from the motor pool. Hale thinks you are finished; disagree with her.',
    intel: [
      'Your cell lock runs on a timed relay. Quill has spliced into it with a smuggled pin-radio.',
      'Armory lockers: your kit, plus whatever VDX left lying around.',
      'Quill\'s cell is red-locked on the upper tier. The guard station has the key.',
      'The moment Quill is out, the whole facility wakes up.',
      'Motor pool, south-east. The gate opens for anything with an engine.',
    ],
  },
  arms: { guard: 'vespa', heavy: 'mauler' },
  ammo: ['vespa', 'whisper', 'sentinel', 'sentinel'],
  intel: ['Your own interrogation file', 'Hale\'s transfer order', 'Uplink site coordinates'],
  under: { 3: 'T' },
  tag: {
    '21,17': { patrol: [[21, 17], [29, 19], [21, 23], [13, 19]] },
    '16,8': { patrol: [[16, 8], [29, 9], [12, 9], [12, 5]] },
    '8,7': { patrol: [[8, 7], [8, 13], [6, 1]] },
    '27,28': { patrol: [[27, 28], [13, 25], [27, 28], [40, 30]] },
  },
  layout: [
    '############################################',
    '#...#.....m#...#...#...#...#...#..3..k..I..#',
    '#...D......#.k.#.k.#k1.#.k.#.k.#.k...k..k..#',
    '#####......#...#...#...#...#...#.....g.....#',
    '#.S.X......##D###D###R###D###D######D#######',
    '#...#......#...................#...........#',
    '#####......D.P.....P.....P...g.D.T.T..2..A.#',
    '#...#...g..#.........c.........#.k.k.......#',
    '#.I.D......#.P..g..P.....P.....#.....g.....#',
    '#####......#...................#....G......#',
    '#.A.#......##D###D###D###D###D##kk.....m...#',
    '#...D......#...#...#...#...#...#...........#',
    '#####......#.k.#.o.#.H.#.k.#.k.#..c.....c..#',
    '#.....c....#...#...#...#...#...#...........#',
    '#######D#############################D######',
    '#...........#.................#............#',
    '#.rr.....rr.#.kkkk.kkkk.kkkk..#.vv......vv.#',
    '#.....g.....#........g........#.vv..7...vv.#',
    '#.rr..4..rr.#.kkkk.kkkk.kkkk..#............#',
    '#...........D.................D.....h......#',
    '#.k.5.6.k...#.kkkk.kkkk.kkkk..#.r.r.r.r.r..#',
    '#..A.....o..#...g.............#............#',
    '#...........#.C.............C.#.I......o...#',
    '#...........#.................#............#',
    '####################D################D######',
    '#..........................................#',
    '#..vvv....vvv....C.....g.......vvv...c.....#',
    '#..vvv....vvv...........................h..#',
    '#..........c.......C.......g...............#',
    '#.o...............................c.....E..#',
    '#.....................A....................#',
    '############################################',
  ],
}, (p) => ({
  loadout: { weapons: ['knife'], ammo: {}, grenades: 0 },
  pickups: [W('sentinel', p('4')), W('whisper', p('5')), W('vespa', p('6')), { kind: 'key', id: 'red', at: p('2'), amount: 1, label: 'Red keycard — upper tier' }],
  ghostEnemies: [g([20, 9], { weapon: 'vespa' }), g([6, 22], { weapon: 'vespa' }), { type: 'heavy', at: [35, 21], weapon: 'mauler' }],
  objectives: [
    { id: 'o1', text: 'Recover your gear from the armory', type: 'collect', kind: 'weapon', item: 'sentinel', at: [p('4')], minDifficulty: 0,
      onComplete: { say: [['QUILL', 'That\'s your kit. Now come get me. Red cell, upper tier, main block.', 4]] } },
    { id: 'o2', text: 'Break Quill out', escortText: 'Get Quill to the motor pool', type: 'rescue', at: [p('1')], ally: 'quill', allyName: 'Quill', minDifficulty: 0,
      onFree: {
        say: [['QUILL', 'Took you long enough. Alarm goes in five... four... yeah, it\'s going.', 4],
          ['QUILL', 'Motor pool is south-east. I\'ll stay on your six. Please don\'t shoot your six.', 4.5]],
        alarm: true,
        spawn: [g([20, 5]), g([28, 9]), g([34, 13]), { type: 'heavy', at: [20, 25], weapon: 'mauler' }, g([10, 25]), g([33, 29])],
      } },
    { id: 'o3', text: 'Wipe your biometric records', type: 'hack', at: [p('3')], hold: 3, label: 'Wipe biometrics', minDifficulty: 1,
      onComplete: { say: [['QUILL', 'Biometrics wiped. Officially you never existed. Which, honestly, tracks.', 4]] } },
    { id: 'o4', text: 'Destroy the backup generator', type: 'destroy', at: [p('7')], model: 'generic', hp: 200, label: 'Set charge', minDifficulty: 2 },
  ],
  failIf: { civiliansKilled: 0, alarm: false, timer: 0 },
  triggers: [
    { at: [2, 4], radius: 2, say: [], unlock: [[4, 4]], delay: 9 },
    { at: [8, 9], radius: 2.5, say: [['HALE', 'Ember. No hard feelings. You were always going to be the cost of doing business.', 5],
      ['QUILL', 'Ignore her. Armory\'s through the south door of your block.', 3.5]] },
    { at: [21, 5], radius: 1.6, noKey: 'red', say: [['QUILL', 'Red lock on my cell. Guard station, east side, has the card.', 3.5]] },
    { at: [20, 26], radius: 3, after: 'o2', say: [['QUILL', 'Trucks! Pick one with keys. And seats. Seats would be nice.', 3.5]] },
  ],
  dialog: {
    start: [
      ['QUILL', 'Ember. It\'s Quill. Pin-radio in my boot. They didn\'t search the boot.', 4],
      ['QUILL', 'Popping your cell lock in three... two... Knife only until you find your gear.', 5],
    ],
    complete: [
      ['QUILL', 'Varga\'s uplink is in the Andes. PARALLAX goes live at dawn.', 4],
      ['QUILL', 'No director, no backup. Just us. Let\'s end it.', 3.5],
    ],
  },
  outro: 'Quill pulls the uplink coordinates off a guard\'s tablet: a PARALLAX ground station at 4,800 metres in the Andes. Activation is set for dawn. LANTERN is compromised and there is no backup. There is a stolen truck and a full tank.',
}));

/* =====================================================================================================
   MISSION 7 — PARALLAX · Andes uplink complex. Breach, nodes, boss, KILLSWITCH.
   ===================================================================================================== */
const ROCK16 = '################';
const M7 = mk({
  id: 'm7', name: 'Parallax', location: 'Andes uplink complex, 4,800 m', time: '05:12 local',
  theme: 'andes', ceiling: false, wallHeight: 5.5, fog: [0x2a3040, 18, 85], sky: 'storm', music: 'finale',
  facing: 0, par: 600, pars: [720, 600, 540],
  briefing: {
    title: 'Parallax',
    text: 'PARALLAX goes live at sunrise. Varga\'s ground station sits at 4,800 metres: three uplink nodes feed a core that '
      + 'speaks to every satellite in the constellation. Breach the gate, destroy the nodes to drop the core\'s shielding, '
      + 'and put Lucien Varga down. Then trigger the KILLSWITCH Quill built into the core, and get to the north helipad.',
    intel: [
      'The outer gate is reinforced. Plant a breaching charge.',
      'Uplink nodes: west server hall, east cooling plant (red-keyed), courtyard dish array.',
      'Varga is in the core chamber in a combat exo-rig. Its battery pack on the back is exposed.',
      'A Hammer LMG sits in the east armory. Pulse charges in the west wing fry drones and turrets.',
      'The KILLSWITCH needs five uninterrupted seconds on the core terminal.',
    ],
  },
  arms: { guard: 'sentinel', heavy: 'hammer', sniper: 'kestrel' },
  ammo: ['sentinel', 'mauler', 'hammer', 'sentinel', 'sentinel'],
  intel: ['Varga\'s buyer shortlist', 'Hale\'s last transfer receipt', 'Constellation failsafe map'],
  under: { 3: 'T', 7: 'T' },
  tag: {
    '3,22': { id: 'sn1' }, '45,22': { id: 'sn2' },
    '18,34': { facing: 0, stationary: true }, '31,34': { facing: 0, stationary: true },
    '10,25': { patrol: [[10, 25], [20, 25], [20, 30], [4, 30]] },
    '37,25': { patrol: [[37, 25], [28, 25], [28, 30], [44, 30]] },
  },
  layout: [
    '################################################',
    '#' + ROCK16 + '..............' + ROCK16 + '#',
    '#' + ROCK16 + '.C..........C.' + ROCK16 + '#',
    '#' + ROCK16 + '......E.......' + ROCK16 + '#',
    '#' + ROCK16 + '..............' + ROCK16 + '#',
    '#' + ROCK16 + '.c..........c.' + ROCK16 + '#',
    '#' + ROCK16 + '..............' + ROCK16 + '#',
    '#' + ROCK16 + '..............' + ROCK16 + '#',
    '########################X#######################',
    '#..........g..H#................#H.............#',
    '#.rr.rr..rr.rr.#.P.....T3T....P.#.vv..vv..vv...#',
    '#......1.......#................#.......4......#',
    '#.rr.rr..rr.rr.#...P........P...#.vv..vv..vv...#',
    '#..g.........I.#................#........g.....#',
    '#####D#####D####.P....c..c....P.####R###########',
    '#..G.......g...#.......z........#.........I....#',
    '#.C..k..k..k.C.#................#7C..........C.#',
    '#......g.......#...P........P...#....h.........#',
    '#.2......c..8..#................#.k..9.....k...#',
    '#..............#.P............P.#..g.......G...#',
    '#.A...o....o...#................#..o...A....o..#',
    '#######D################X###############D#######',
    '#..s......................m..................s.#',
    '#......d.....c............c......d.........c...#',
    '#.....CC.........c...P.P...c.........CC........#',
    '#.........g..........................g.........#',
    '#...vv....,5,...........u.......c..........vv..#',
    '#...vv....,,,......h......C.......h........vv..#',
    '#.......g....c.......d...........g......c......#',
    '#.......c.........C.......C..........c.........#',
    '#...g...C..........d......P.........C.......g..#',
    '#.............h..........................I.....#',
    '########################X#######################',
    '#,,,,,,,,,,,,,,,,,,,,,,,6,,,,,,,,,,,,,,,,,,,,,,#',
    '#,,,C,,,,,,,,,,,,,g,,,,,,,,,,,,g,,,,,,,,,,,C,,,#',
    '#,,,,,,,,,vv,,,,,,,,,,,,,,,,,,,,,,,,,,,,vv,,,,,#',
    '#,,,,,c,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,c,,,,#',
    '#,,,,,,,,,,,,,,,,,,,,,,,S,,,,,,,,,,,,,,,,,,,,,,#',
    '#,,A,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,o,,,#',
    '################################################',
  ],
}, (p) => ({
  loadout: { weapons: ['knife', 'whisper', 'sentinel', 'mauler', 'kestrel'], ammo: { whisper: 36, sentinel: 150, mauler: 18, kestrel: 15 }, grenades: 4 },
  pickups: [W('pulse', p('8')), W('hammer', p('9')), { kind: 'key', id: 'red', at: p('2'), amount: 1, label: 'Red keycard — cooling plant' }],
  ghostEnemies: [{ type: 'turret', at: [10, 30], facing: 0, stationary: true }, { type: 'drone', at: [30, 28] }, g([24, 13], { type: 'heavy', weapon: 'hammer' })],
  objectives: [
    { id: 'o1', text: 'Breach the outer gate', type: 'plant', at: [p('6')], hold: 2.5, label: 'Plant breaching charge', minDifficulty: 0,
      onComplete: {
        say: [['QUILL', 'Charge set. Back up. Further. Further than that.', 3]],
        explode: [[24, 32]], unlock: [[24, 32]], alarm: true, delay: 3,
        spawn: [g([12, 31]), g([36, 31]), { type: 'drone', at: [24, 27] }],
      } },
    { id: 'o2', text: 'Destroy the uplink nodes', type: 'destroy', at: [p('1'), p('4'), p('5')], model: 'uplink', hp: 300, label: 'Set charge', after: 'o1', minDifficulty: 0,
      onStart: { say: [['QUILL', 'Courtyard\'s full. Turrets, marksmen, drones. Three nodes, all marked.', 4]] },
      onComplete: {
        say: [['QUILL', 'Shielding\'s down. Core chamber is open. So is Varga\'s mood.', 4],
          ['VARGA', 'Ember. Mara said you were stubborn. She undersold it.', 4]],
        unlock: [[24, 21]],
        spawn: [g([12, 23]), g([36, 23]), { type: 'heavy', at: [24, 29], weapon: 'hammer' }],
      } },
    { id: 'o3', text: 'Take down Lucien Varga', type: 'kill', target: 'varga', after: 'o2', minDifficulty: 0,
      onComplete: { say: [['QUILL', 'Varga\'s down. Core terminal. Hold it five seconds and do not let go.', 4]] } },
    { id: 'o4', text: 'Trigger the KILLSWITCH', type: 'hack', at: [p('3')], hold: 5, label: 'Trigger KILLSWITCH', after: 'o3', minDifficulty: 0,
      onComplete: {
        say: [['QUILL', 'KILLSWITCH is live. PARALLAX is talking to itself and nobody\'s listening.', 4.5],
          ['QUILL', 'Helipad\'s north. Sun\'s coming up. Go and see it.', 3.5]],
        unlock: [[24, 8]],
      } },
    { id: 'o5', text: 'Download Varga\'s buyer list', type: 'hack', at: [p('7')], hold: 3, label: 'Download buyer list', minDifficulty: 1 },
    { id: 'o6', text: 'Eliminate the VDX marksmen', type: 'kill', target: ['sn1', 'sn2'], minDifficulty: 2 },
  ],
  failIf: { civiliansKilled: 0, alarm: false, timer: 0 },
  triggers: [
    { at: [24, 36], radius: 3, say: [['HALE', 'Ember. You can still walk away. Varga pays better than LANTERN ever did.', 4.5],
      ['QUILL', 'Cutting her off. Permanently. Gate charge is marked.', 3.5]] },
    { at: [36, 15], radius: 1.6, noKey: 'red', say: [['QUILL', 'Cooling plant is red-keyed. West wing should have a card.', 3.5]] },
    { at: [12, 17], radius: 2.5, say: [['QUILL', 'Pulse charges. Throw one at a drone and watch it forget how to fly.', 4]] },
    { at: [37, 17], radius: 2.5, say: [['QUILL', 'Hammer LMG. Subtlety left the building a while ago.', 3.5]] },
    { at: [24, 19], radius: 3, after: 'o2', unless: 'o3', say: [['VARGA', 'Every drone on Earth, Ember. And you brought a rifle.', 4]] },
  ],
  dialog: {
    start: [
      ['QUILL', 'Storm\'s covering you. Dawn in twenty minutes. After that, PARALLAX owns the sky.', 4.5],
      ['QUILL', 'Set the charge on the gate. Then it\'s loud the rest of the way.', 3.5],
    ],
    complete: [
      ['QUILL', 'Constellation\'s dark. Every drone it touched is just a very expensive kite now.', 4.5],
    ],
  },
  outro: 'At 05:58 the PARALLAX constellation goes silent. Varga Dynamics stock is halted before the market opens, and the sun comes up over the Andes on a world that never knew how close it came.',
}));

export const CAMPAIGN = {
  title: 'KILLSWITCH',
  subtitle: 'Operation Parallax',
  missions: [M1, M2, M3, M4, M5, M6, M7],
  epilogue: {
    title: 'Epilogue',
    text: [
      'Mara Hale was arrested in Lisbon nine days later, carrying three passports and a Varga Dynamics retainer. She asked to see Ember. Ember did not come.',
      'LANTERN was rebuilt from the ground up. Quill runs its new signals desk, and has never once been asked to wear a tie.',
      'Quill\'s last line on the open channel that morning: "Directors come and go, Ember. Good tech support is forever."',
      'Six weeks later a sealed dossier landed on Ember\'s desk. One word on the cover: HALCYON.',
    ],
  },
};
