// Ricochet Rumble engine (no DOM). Runs on the host (solo or room host). Original game by N8 for the Flory family.
(function () {
'use strict';
const COLS = 22, ROWS = 15, TAU = Math.PI * 2;
const FLOOR = 0, WALL = 1, BOX = 2, PIT = 3;

// ---- tank types -----------------------------------------------------------------------------
// speed tiles/s, tt turret turn rad/s, nb max live bullets, bs bullet speed, bn bounces, rl reload s,
// mines max live mines, me seconds between mines, think aim replan s, bank sweep angles (0 = direct only),
// err aim error rad, lead target leading 0..1, dodge 0..1, keep preferred distance (0 = wander), fc fire chance
const TYPES = {
  player: { name: 'You', r: 0.4, speed: 2.7, turn: 11, nb: 5, bs: 6.2, bn: 1, rl: 0.14, mines: 2 },
  P: { name: 'Pip', color: '#d4b07a', r: 0.4, speed: 0, turn: 0, tt: 1.3, nb: 1, bs: 3.8, bn: 1, rl: 2.6, mines: 0, think: 0.8, bank: 0, err: 0.16, lead: 0, dodge: 0, keep: 0, fc: 0.55 },
  S: { name: 'Scoot', color: '#5b8def', r: 0.4, speed: 1.0, turn: 4, tt: 1.8, nb: 1, bs: 4.6, bn: 1, rl: 1.9, mines: 0, think: 0.6, bank: 16, err: 0.09, lead: 0.2, dodge: 0.2, keep: 0, fc: 0.8 },
  Z: { name: 'Zip', color: '#f08a24', r: 0.4, speed: 0.45, turn: 3, tt: 2.3, nb: 1, bs: 9.5, bn: 0, rl: 1.7, mines: 0, think: 0.4, bank: 0, err: 0.05, lead: 0.5, dodge: 0.1, keep: 0, fc: 1 },
  R: { name: 'Boing', color: '#f472b6', r: 0.4, speed: 0.9, turn: 4, tt: 2.0, nb: 1, bs: 4.8, bn: 2, rl: 1.6, mines: 0, think: 0.5, bank: 64, err: 0.03, lead: 0.2, dodge: 0.3, keep: 0, fc: 1 },
  M: { name: 'Digger', color: '#9a6b3f', r: 0.4, speed: 2.3, turn: 7, tt: 2.5, nb: 1, bs: 4.8, bn: 1, rl: 2.2, mines: 4, me: 3, think: 0.6, bank: 0, err: 0.1, lead: 0.2, dodge: 0.5, keep: 4, fc: 0.35 },
  H: { name: 'Buzz', color: '#e5484d', r: 0.4, speed: 2.0, turn: 7, tt: 3.5, nb: 3, bs: 5.6, bn: 1, rl: 0.45, mines: 0, think: 0.35, bank: 24, err: 0.06, lead: 0.4, dodge: 0.6, keep: 5, fc: 1 },
  G: { name: 'Ghost', color: '#f4f4f0', r: 0.4, speed: 1.4, turn: 5, tt: 2.6, nb: 2, bs: 5.2, bn: 1, rl: 1.0, mines: 0, think: 0.45, bank: 32, err: 0.05, lead: 0.3, dodge: 0.4, keep: 0, fc: 1, ghost: 1 },
  K: { name: 'Hawk', color: '#2f7d4f', r: 0.4, speed: 0, turn: 0, tt: 1.9, nb: 2, bs: 8.5, bn: 2, rl: 1.4, mines: 0, think: 0.35, bank: 72, err: 0, lead: 0.8, dodge: 0, keep: 0, fc: 1 },
  Y: { name: 'Gnat', color: '#f5d90a', r: 0.3, speed: 3.2, turn: 10, tt: 4, nb: 2, bs: 6, bn: 1, rl: 0.8, mines: 3, me: 4, think: 0.35, bank: 24, err: 0.05, lead: 0.5, dodge: 0.9, keep: 6, fc: 1 },
  V: { name: 'Viper', color: '#8e4ec6', r: 0.4, speed: 2.4, turn: 8, tt: 4.5, nb: 5, bs: 6.5, bn: 1, rl: 0.25, mines: 1, me: 7, think: 0.25, bank: 48, err: 0.03, lead: 0.6, dodge: 0.85, keep: 5, fc: 1 },
  B: { name: 'Big Boss', color: '#3a3f47', r: 0.62, hp: 3, speed: 0.9, turn: 2.5, tt: 2.2, nb: 6, bs: 5.5, bn: 1, rl: 1.1, spread: 3, mines: 3, me: 5, think: 0.4, bank: 48, err: 0.04, lead: 0.3, dodge: 0.2, keep: 6, fc: 1 },
  bot: { name: 'Bot', r: 0.4, speed: 2.5, turn: 9, tt: 4, nb: 5, bs: 6.2, bn: 1, rl: 0.35, mines: 2, me: 7, think: 0.3, bank: 48, err: 0.07, lead: 0.5, dodge: 0.7, keep: 5, fc: 1 },
};
const ENEMY_KEYS = 'PSZRMHGKYVB';
const TYPE_IDX = ['player', 'bot', ...ENEMY_KEYS.split('')];

function easyDef(d) { // kid mode: slower shots, slower reloads, worse aim
  return Object.assign({}, d, { bs: d.bs * 0.8, rl: d.rl * 1.45, err: d.err + 0.07, dodge: d.dodge * 0.6, think: d.think * 1.3, speed: d.speed * 0.85 });
}
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const rnd = (a, b) => a + Math.random() * (b - a);

function parseMap(rows) {
  const g = new Uint8Array(COLS * ROWS), spawns = {}, enemies = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const ch = (rows[r] || '')[c] || '.'; const i = r * COLS + c;
    if (ch === '#') g[i] = WALL; else if (ch === 'x') g[i] = BOX; else if (ch === 'o') g[i] = PIT;
    else if (ch >= '1' && ch <= '8') spawns[ch] = { x: c + 0.5, y: r + 0.5 };
    else if (TYPES[ch] && ch !== ch.toLowerCase()) enemies.push({ k: ch, x: c + 0.5, y: r + 0.5 });
  }
  return { g, spawns, enemies };
}

class Game {
  // opts: {mode:'campaign'|'versus', players:[{id,name,color}], stage, ff, easy, bots, toWin, teams, arena}
  constructor(opts) {
    this.o = Object.assign({ mode: 'campaign', stage: 1, ff: false, easy: false, bots: 0, toWin: 5, teams: false }, opts);
    this.players = new Map(); // pid -> {id,name,color,kills:{},deaths,score,team,in:{}}
    for (const p of opts.players) this.addPlayer(p, true);
    this.ev = []; this.uid = 1; this.time = 0; this.stageNo = this.o.stage; this.round = 0;
    this.lives = this.o.mode === 'campaign' ? 2 + this.players.size + (this.o.easy ? 2 : 0) : 0;
    this.totalKills = 0; this.ver = 0;
    if (this.o.mode === 'campaign') this.loadStage(this.stageNo); else this.loadArena();
  }
  addPlayer(p, initial) {
    if (this.players.has(p.id)) { const q = this.players.get(p.id); q.name = p.name; q.color = p.color; q.gone = false; return; }
    this.players.set(p.id, { id: p.id, name: p.name, color: p.color, kills: {}, deaths: 0, score: 0, team: 0, in: { mx: 0, my: 0, a: 0, f: 0, m: 0 }, lf: null, lm: null, bot: !!p.bot });
    if (!initial) this.ev.push(['msg', p.name + ' joined - they drop in next stage']);
  }
  removePlayer(id) { const p = this.players.get(id); if (!p) return; p.gone = true; const t = this.tanks.find(t => t.pid === id); if (t && t.alive && this.o.mode !== 'campaign') this.kill(t, null); else if (t) { t.alive = false; t.removed = true; } }
  input(id, m) {
    const p = this.players.get(id); if (!p) return;
    const i = p.in;
    if (p.lf === null) { p.lf = +m.f || 0; p.lm = +m.m || 0; } // counters from an earlier game don't fire now
    i.mx = Math.max(-1, Math.min(1, +m.mx || 0)); i.my = Math.max(-1, Math.min(1, +m.my || 0));
    if (isFinite(m.a)) i.a = +m.a; if (m.f > p.lf) { i.fire = (i.fire || 0) + Math.min(3, m.f - p.lf); p.lf = m.f; }
    if (m.m > p.lm) { i.mine = 1; p.lm = m.m; }
  }

  // ---- level setup ----
  get level() { return (window.RR_LEVELS || [])[this.stageNo - 1]; }
  resetField(map) {
    const P = parseMap(map); this.g = P.g; this.spawns = P.spawns; this.tanks = []; this.bullets = []; this.mines = [];
    this.ver++; return P;
  }
  makeTank(kind, x, y, extra) {
    let def = TYPES[kind]; if (this.o.easy && kind !== 'player' && kind !== 'bot') def = easyDef(def);
    const t = Object.assign({ id: this.uid++, kind, def, x, y, vx: 0, vy: 0, body: 0, turret: 0, alive: true, hp: def.hp || 1, cool: rnd(0.6, 1.4), team: 1, flash: 0, seen: 0, ai: null, pid: 0 }, extra || {});
    if (kind !== 'player') t.ai = { tt: 0, pt: rnd(0.3, 1), plan: null, path: null, rp: 0, mt: rnd(2, 4), scan: rnd(-1, 1), stuck: 0, lx: x, ly: y, dodgeT: 0, dx: 0, dy: 0, fleeT: 0 };
    this.tanks.push(t); return t;
  }
  spawnPlayers(spots) {
    let i = 0; const list = [...this.players.values()].filter(p => !p.gone);
    for (const p of list) {
      const s = spots[i] || this.freeSpot(); i++;
      const t = this.makeTank(p.bot ? 'bot' : 'player', s.x, s.y, { pid: p.id, team: this.o.mode === 'campaign' ? 0 : p.team, color: p.color, name: p.name, cool: 0.2 });
      t.turret = t.body = Math.atan2(ROWS / 2 - s.y, COLS / 2 - s.x);
    }
  }
  freeSpot() {
    for (let k = 0; k < 400; k++) {
      const c = (Math.random() * COLS) | 0, r = (Math.random() * ROWS) | 0;
      if (this.g[r * COLS + c] !== FLOOR) continue; const x = c + 0.5, y = r + 0.5;
      if (this.tanks.every(t => Math.hypot(t.x - x, t.y - y) > 4)) return { x, y };
    }
    return { x: 1.5, y: 1.5 };
  }
  loadStage(n) {
    const L = (window.RR_LEVELS || [])[n - 1]; if (!L) { this.phase = 'won'; this.pt = 0; return; }
    const P = this.resetField(L.map);
    const sp = ['1', '2', '3', '4', '5', '6', '7', '8'].map(k => P.spawns[k]).filter(Boolean);
    this.spawnPlayers(sp);
    for (const e of P.enemies) {
      const t = this.makeTank(e.k, e.x, e.y, { team: 1 });
      const pl = this.tanks.find(q => q.team === 0); if (pl) t.turret = t.body = Math.atan2(pl.y - e.y, pl.x - e.x);
    }
    this.enemyStart = P.enemies.length; this.phase = 'intro'; this.pt = 3.0; this.stageKills = 0;
    this.ev.push(['stage']);
  }
  loadArena() {
    const A = window.RR_ARENAS || []; const ar = A[this.o.arena != null ? this.o.arena % A.length : (Math.random() * A.length) | 0] || A[0];
    this.arenaName = ar.name; const P = this.resetField(ar.map);
    // teams
    const ps = [...this.players.values()].filter(p => !p.gone);
    let need = Math.max(0, Math.min(8, this.o.bots | 0) - [...this.players.values()].filter(p => p.bot).length);
    let bi = 1; while (need-- > 0 && this.players.size < 8) { const id = 1000 + bi; this.addPlayer({ id, name: 'Bot ' + bi, color: ['#94a3b8', '#a3a3a3', '#78716c', '#71717a'][bi % 4], bot: true }, true); bi++; }
    let k = 0; for (const p of [...this.players.values()].filter(p => !p.gone)) { p.team = this.o.teams ? 10 + (k % 2) : 100 + p.id; k++; }
    const sp = ['1', '2', '3', '4', '5', '6', '7', '8'].map(k => P.spawns[k]).filter(Boolean);
    sp.sort(() => Math.random() - 0.5);
    this.spawnPlayers(sp); this.phase = 'intro'; this.pt = 2.5; this.round++; this.ev.push(['stage']);
  }

  // ---- grid helpers ----
  tile(c, r) { return (c < 0 || r < 0 || c >= COLS || r >= ROWS) ? WALL : this.g[r * COLS + c]; }
  bSolid(x, y) { const t = this.tile(Math.floor(x), Math.floor(y)); return t === WALL || t === BOX; }
  tSolid(c, r) { return this.tile(c, r) !== FLOOR; }

  // ---- main step ----
  step(dt) {
    this.time += dt;
    if (this.phase === 'intro') { this.pt -= dt; for (const t of this.tanks) if (t.kind === 'player' || t.kind === 'bot') this.aimOnly(t, dt); if (this.pt <= 0) { this.phase = 'play'; this.ev.push(['go']); } return; }
    if (this.phase === 'clear' || this.phase === 'fail' || this.phase === 'roundEnd') {
      this.pt -= dt; this.simulate(dt, true);
      if (this.pt <= 0) this.advance(); return;
    }
    if (this.phase !== 'play') return;
    this.simulate(dt, false);
    this.checkEnd();
  }
  aimOnly(t, dt) { const p = this.players.get(t.pid); if (p && !p.bot) t.turret = p.in.a; }
  simulate(dt, frozenInput) {
    for (const t of this.tanks) {
      if (!t.alive) continue;
      t.cool -= dt; if (t.flash > 0) t.flash -= dt; if (t.seen > 0) t.seen -= dt;
      const px = t.x, py = t.y;
      if (t.kind === 'player') {
        const p = this.players.get(t.pid);
        if (p && !frozenInput) {
          const i = p.in; this.drive(t, i.mx, i.my, dt); t.turret = i.a;
          if (i.fire) { this.fire(t, t.turret); i.fire--; if (i.fire > 2) i.fire = 2; }
          if (i.mine) { this.layMine(t); i.mine = 0; }
        } else this.drive(t, 0, 0, dt);
      } else if (!frozenInput) this.think(t, dt); else this.drive(t, 0, 0, dt);
      this.collideWalls(t);
      t.vx = (t.x - px) / dt; t.vy = (t.y - py) / dt;
    }
    this.collideTanks();
    this.stepBullets(dt);
    this.stepMines(dt);
  }
  checkEnd() {
    if (this.o.mode === 'campaign') {
      const enemies = this.tanks.filter(t => t.team === 1 && t.alive).length;
      const players = this.tanks.filter(t => t.team === 0 && t.alive).length;
      if (enemies === 0) { this.phase = 'clear'; this.pt = 3.2; this.ev.push(['clear']); }
      else if (players === 0) { this.phase = 'fail'; this.pt = 3.2; this.lives--; this.ev.push(['fail']); }
    } else {
      const teams = new Set(this.tanks.filter(t => t.alive).map(t => t.team));
      if (teams.size <= 1) {
        const win = [...teams][0]; this.roundWinner = win;
        for (const p of this.players.values()) if (p.team === win && !p.gone) p.score++;
        const best = Math.max(...[...this.players.values()].map(p => p.score));
        this.phase = 'roundEnd'; this.pt = 3.2; this.ev.push(['round', win == null ? -1 : win]);
        if (best >= this.o.toWin) this.matchOver = true;
      }
    }
  }
  advance() {
    if (this.o.mode === 'campaign') {
      if (this.phase === 'clear') {
        if (this.stageNo % 5 === 0) { this.lives++; this.ev.push(['life']); }
        this.stageNo++; if (!(window.RR_LEVELS || [])[this.stageNo - 1]) { this.phase = 'won'; this.ev.push(['won']); return; }
        this.loadStage(this.stageNo);
      } else if (this.phase === 'fail') {
        if (this.lives <= 0) { this.phase = 'over'; this.ev.push(['over']); return; }
        this.loadStage(this.stageNo);
      }
    } else {
      if (this.matchOver) { this.phase = 'over'; this.ev.push(['over']); return; }
      this.loadArena();
    }
  }

  // ---- movement ----
  drive(t, mx, my, dt) {
    const d = t.def, mag = Math.min(1, Math.hypot(mx, my));
    if (mag < 0.12 || d.speed <= 0) { t.moving = 0; return; }
    const want = Math.atan2(my, mx);
    let df = angDiff(want, t.body), dir = 1;
    // treads work both ways: use reverse when the stick points behind us
    if (Math.abs(df) > Math.PI / 2 + (t.rev ? -0.25 : 0.25)) { df = angDiff(want + Math.PI, t.body); dir = -1; t.rev = 1; } else t.rev = 0;
    const turn = d.turn * dt;
    t.body += Math.abs(df) <= turn ? df : Math.sign(df) * turn;
    const rem = Math.abs(angDiff(dir > 0 ? want : want + Math.PI, t.body));
    const f = rem > 0.9 ? 0 : Math.cos(rem);
    const sp = d.speed * mag * f * f * dt * dir;
    t.x += Math.cos(t.body) * sp; t.y += Math.sin(t.body) * sp; t.moving = f > 0 ? 1 : 0;
  }
  collideWalls(t) {
    const R = t.def.r;
    for (let it = 0; it < 2; it++) {
      const c0 = Math.floor(t.x - R), c1 = Math.floor(t.x + R), r0 = Math.floor(t.y - R), r1 = Math.floor(t.y + R);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        if (!this.tSolid(c, r)) continue;
        const qx = Math.max(c, Math.min(c + 1, t.x)), qy = Math.max(r, Math.min(r + 1, t.y));
        let dx = t.x - qx, dy = t.y - qy; const d2 = dx * dx + dy * dy;
        if (d2 >= R * R) continue;
        if (d2 < 1e-9) { // centre inside a tile: push to nearest edge
          const ex = [t.x - c, c + 1 - t.x, t.y - r, r + 1 - t.y], m = Math.min(...ex), k = ex.indexOf(m);
          if (k === 0) t.x = c - R; else if (k === 1) t.x = c + 1 + R; else if (k === 2) t.y = r - R; else t.y = r + 1 + R; continue;
        }
        const d = Math.sqrt(d2); t.x += dx / d * (R - d); t.y += dy / d * (R - d);
      }
    }
  }
  collideTanks() {
    const L = this.tanks.filter(t => t.alive);
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j]; const dx = b.x - a.x, dy = b.y - a.y, R = a.def.r + b.def.r, d2 = dx * dx + dy * dy;
      if (d2 >= R * R || d2 < 1e-9) continue;
      const d = Math.sqrt(d2), o = (R - d), nx = dx / d, ny = dy / d;
      const am = a.def.speed > 0 ? 1 : 0, bm = b.def.speed > 0 ? 1 : 0, s = am + bm || 1;
      a.x -= nx * o * am / s; a.y -= ny * o * am / s; b.x += nx * o * bm / s; b.y += ny * o * bm / s;
      if (am) this.collideWalls(a); if (bm) this.collideWalls(b);
    }
  }

  // ---- shooting ----
  liveBullets(t) { let n = 0; for (const b of this.bullets) if (b.owner === t.id) n++; return n; }
  fire(t, ang) {
    const d = t.def; if (t.cool > 0 || this.liveBullets(t) >= d.nb) return false;
    const shots = d.spread ? [-0.22, 0, 0.22].slice(0, d.spread) : [0];
    if (d.spread === 3) shots.splice(0, 3, -0.22, 0, 0.22);
    let any = false;
    for (const s of shots) {
      const a = ang + s, L = t.def.r + 0.22, x = t.x + Math.cos(a) * L, y = t.y + Math.sin(a) * L;
      if (this.bSolid(x, y) || this.blockedBetween(t.x, t.y, x, y)) { this.ev.push(['p', +x.toFixed(2), +y.toFixed(2)]); continue; }
      this.bullets.push({ id: this.uid++, owner: t.id, team: t.team, x, y, dx: Math.cos(a), dy: Math.sin(a), sp: d.bs, bn: d.bn, age: 0, fast: d.bs > 7.5 ? 1 : 0 });
      any = true;
    }
    t.cool = d.rl; t.seen = 0.9;
    this.ev.push(['f', +t.x.toFixed(2), +t.y.toFixed(2), d.bs > 7.5 ? 1 : 0]);
    return any;
  }
  blockedBetween(x0, y0, x1, y1) { for (let k = 1; k <= 4; k++) { const f = k / 4; if (this.bSolid(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f)) return true; } return false; }
  // move a bullet-like object; returns 0 ok, 1 bounced, 2 died
  moveB(b, dist) {
    let res = 0; const n = Math.max(1, Math.ceil(dist / 0.08)), s = dist / n;
    for (let i = 0; i < n; i++) {
      let nx = b.x + b.dx * s, ny = b.y, hit = false;
      if (this.bSolid(nx, ny)) { b.dx = -b.dx; nx = b.x; hit = true; }
      ny = b.y + b.dy * s;
      if (this.bSolid(nx, ny)) { b.dy = -b.dy; ny = b.y; hit = true; }
      b.x = nx; b.y = ny;
      if (hit) { b.bn--; res = 1; if (b.bn < 0) return 2; }
    }
    return res;
  }
  stepBullets(dt) {
    const dead = new Set();
    for (const b of this.bullets) {
      b.age += dt;
      const r = this.moveB(b, b.sp * dt);
      if (r === 2) { dead.add(b); this.ev.push(['p', +b.x.toFixed(2), +b.y.toFixed(2)]); continue; }
      if (r === 1) { b.bounced = 1; this.ev.push(['b', +b.x.toFixed(2), +b.y.toFixed(2)]); }
      // tanks
      for (const t of this.tanks) {
        if (!t.alive) continue;
        if (t.id === b.owner && b.age < 0.2 && !b.bounced) continue;
        const R = t.def.r + 0.08;
        if ((t.x - b.x) ** 2 + (t.y - b.y) ** 2 > R * R) continue;
        if (t.team === b.team && t.id !== b.owner && (!this.o.ff || t.team === 1)) continue; // teammates: bullets pass (enemy tanks always)
        dead.add(b); this.hit(t, b.owner); break;
      }
      if (dead.has(b)) continue;
      for (const m of this.mines) if (!m.boom && (m.x - b.x) ** 2 + (m.y - b.y) ** 2 < 0.3 * 0.3) { m.boom = 1; dead.add(b); break; }
    }
    // bullet vs bullet
    const L = this.bullets;
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], c = L[j]; if (dead.has(a) || dead.has(c)) continue;
      if ((a.x - c.x) ** 2 + (a.y - c.y) ** 2 < 0.22 * 0.22) { dead.add(a); dead.add(c); this.ev.push(['c', +((a.x + c.x) / 2).toFixed(2), +((a.y + c.y) / 2).toFixed(2)]); }
    }
    if (dead.size) this.bullets = this.bullets.filter(b => !dead.has(b));
  }
  hit(t, byId) {
    t.hp--; t.flash = 0.35; t.seen = 1.2;
    if (t.hp > 0) { this.ev.push(['h', +t.x.toFixed(2), +t.y.toFixed(2)]); return; }
    this.kill(t, byId);
  }
  kill(t, byId) {
    if (!t.alive) return; t.alive = false;
    this.ev.push(['k', +t.x.toFixed(2), +t.y.toFixed(2), TYPE_IDX.indexOf(t.kind), t.color || t.def.color || '#888', t.def.r]);
    const killer = this.tanks.find(q => q.id === byId);
    if (t.pid) { const p = this.players.get(t.pid); if (p) p.deaths++; }
    if (killer && killer.pid && killer.id !== t.id) {
      const p = this.players.get(killer.pid);
      if (p && t.team !== killer.team) { p.kills[t.kind] = (p.kills[t.kind] || 0) + 1; this.totalKills++; }
    }
    if (t.team === 1) this.stageKills++;
  }

  // ---- mines ----
  layMine(t) {
    const d = t.def; if (!d.mines) return false;
    let mine = 0; for (const m of this.mines) { if (m.owner === t.id) mine++; if ((m.x - t.x) ** 2 + (m.y - t.y) ** 2 < 0.8) return false; }
    if (mine >= d.mines) return false;
    this.mines.push({ id: this.uid++, owner: t.id, team: t.team, x: t.x, y: t.y, t: 0, boom: 0 });
    this.ev.push(['m', +t.x.toFixed(2), +t.y.toFixed(2)]); return true;
  }
  stepMines(dt) {
    for (const m of this.mines) {
      m.t += dt; if (m.t >= 10) m.boom = 1;
      if (m.t > 0.6 && !m.boom) for (const t of this.tanks) {
        if (!t.alive || t.team === m.team) continue;
        if ((t.x - m.x) ** 2 + (t.y - m.y) ** 2 < (0.75 + t.def.r) ** 2) { m.boom = 1; break; }
      }
    }
    let guard = 0;
    while (this.mines.some(m => m.boom) && guard++ < 20) {
      const m = this.mines.find(m => m.boom); this.mines.splice(this.mines.indexOf(m), 1); this.explode(m);
    }
  }
  explode(m) {
    const R = 1.75; this.ev.push(['x', +m.x.toFixed(2), +m.y.toFixed(2)]);
    for (const t of this.tanks) {
      if (!t.alive) continue;
      if ((t.x - m.x) ** 2 + (t.y - m.y) ** 2 > (R + t.def.r * 0.5) ** 2) continue;
      if (t.team === m.team && t.id !== m.owner && !this.o.ff && t.team !== 1) continue;
      t.hp = Math.min(t.hp, 2); this.hit(t, m.owner); // a mine = 2 hits (Big Boss survives one)
    }
    for (let r = Math.floor(m.y - R); r <= Math.floor(m.y + R); r++) for (let c = Math.floor(m.x - R); c <= Math.floor(m.x + R); c++) {
      if (this.tile(c, r) !== BOX) continue;
      if ((c + 0.5 - m.x) ** 2 + (r + 0.5 - m.y) ** 2 > (R + 0.35) ** 2) continue;
      this.g[r * COLS + c] = FLOOR; this.ev.push(['w', r * COLS + c]); this.ver++;
    }
    this.bullets = this.bullets.filter(b => (b.x - m.x) ** 2 + (b.y - m.y) ** 2 > R * R);
    for (const o of this.mines) if ((o.x - m.x) ** 2 + (o.y - m.y) ** 2 < R * R) o.boom = 1;
  }

  // ---- AI ----
  foes(t) { return this.tanks.filter(q => q.alive && q.team !== t.team); }
  // trace a shot; returns {hit: tank|null, len, close: min distance to `target`}
  trace(t, ang, target, bounces) {
    const b = { x: t.x + Math.cos(ang) * (t.def.r + 0.22), y: t.y + Math.sin(ang) * (t.def.r + 0.22), dx: Math.cos(ang), dy: Math.sin(ang), bn: bounces };
    if (this.bSolid(b.x, b.y)) return { hit: null, len: 0, close: 99 };
    let len = 0, close = 99, bounced = false; const step = 0.14, maxLen = 34;
    const L = this.tanks.filter(q => q.alive);
    while (len < maxLen) {
      const r = this.moveB(b, step); len += step;
      if (r === 2) break; if (r === 1) bounced = true;
      for (const q of L) {
        if (q === t && !bounced && len < 1) continue;
        const R = q.def.r + 0.1, d2 = (q.x - b.x) ** 2 + (q.y - b.y) ** 2;
        if (q === target) { const d = Math.sqrt(d2); if (d < close) close = d; }
        if (d2 < R * R) return { hit: q, len, close: q === target ? 0 : close };
      }
    }
    return { hit: null, len, close };
  }
  planShot(t, tg) {
    const d = t.def;
    const dist = Math.hypot(tg.x - t.x, tg.y - t.y), tt = dist / d.bs, L = d.lead || 0;
    const px = tg.x + (tg.vx || 0) * tt * L, py = tg.y + (tg.vy || 0) * tt * L;
    const save = { x: tg.x, y: tg.y }; tg.x = px; tg.y = py; // aim at the predicted spot
    let best = null, bestLen = 1e9; const cand = [];
    const tryA = a => { const r = this.trace(t, a, tg, d.bn); if (r.hit === tg && r.len < bestLen) { best = a; bestLen = r.len; } else if (!r.hit || r.hit.team !== t.team) cand.push([r.close, a]); return r; };
    tryA(Math.atan2(py - t.y, px - t.x));
    if (best == null && d.bank > 0 && d.bn > 0) {
      const N = d.bank, step = TAU / N, off = Math.random() * step;
      for (let i = 0; i < N; i++) tryA(off + i * step);
      if (best == null) { // refine the closest misses
        cand.sort((a, b) => a[0] - b[0]);
        for (const [c, a0] of cand.slice(0, 3)) {
          if (c > 2.5) break; let lo = a0 - step / 2, hi = a0 + step / 2;
          for (let k = 0; k < 9 && best == null; k++) {
            const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3, r1 = tryA(m1), r2 = tryA(m2);
            if (r1.close < r2.close) hi = m2; else lo = m1;
          }
          if (best != null) break;
        }
      }
    }
    tg.x = save.x; tg.y = save.y;
    if (best != null) best += (Math.random() - 0.5) * 2 * d.err;
    return best;
  }
  think(t, dt) {
    const d = t.def, ai = t.ai;
    ai.tt -= dt;
    if (ai.tt <= 0 || !ai.target || !ai.target.alive) {
      ai.tt = 0.5; let best = null, bd = 1e9;
      for (const q of this.foes(t)) { const dd = Math.hypot(q.x - t.x, q.y - t.y); if (dd < bd) { bd = dd; best = q; } }
      ai.target = best;
    }
    const tg = ai.target;
    ai.pt -= dt;
    if (ai.pt <= 0) { ai.pt = d.think * rnd(0.8, 1.25); ai.plan = tg ? this.planShot(t, tg) : null; }
    // turret
    let want;
    if (ai.plan != null) want = ai.plan;
    else { ai.scan += dt * 0.5; want = tg ? Math.atan2(tg.y - t.y, tg.x - t.x) + Math.sin(ai.scan) * 0.6 : t.turret + 0.3; }
    const df = angDiff(want, t.turret), tr = d.tt * dt;
    t.turret += Math.abs(df) <= tr ? df : Math.sign(df) * tr;
    // fire
    if (ai.plan != null && tg && t.cool <= 0 && Math.abs(angDiff(ai.plan, t.turret)) < 0.07 && this.liveBullets(t) < d.nb) {
      if (Math.random() < d.fc) {
        const r = this.trace(t, t.turret, tg, d.bn);
        if (!r.hit || r.hit.team !== t.team) { this.fire(t, t.turret); ai.plan = null; ai.pt = Math.min(ai.pt, 0.15); }
        else ai.plan = null;
      } else t.cool = d.rl * 0.5;
    }
    // mines
    if (d.mines && this.phase === 'play') {
      ai.mt -= dt;
      if (ai.mt <= 0) {
        ai.mt = (d.me || 5) * rnd(0.6, 1.4);
        const friendNear = this.tanks.some(q => q.alive && q !== t && q.team === t.team && Math.hypot(q.x - t.x, q.y - t.y) < 2.6);
        if (!friendNear && this.layMine(t)) { ai.fleeT = 1.6; ai.fx = t.x; ai.fy = t.y; ai.path = null; }
      }
    }
    if (d.speed <= 0) return;
    // movement: dodge > flee mines > path
    let mx = 0, my = 0;
    if (ai.dodgeT > 0) { ai.dodgeT -= dt; mx = ai.dx; my = ai.dy; }
    else if (d.dodge > 0) {
      for (const b of this.bullets) {
        if (b.owner === t.id && !b.bounced) continue;
        const vx = b.dx, vy = b.dy, rx = t.x - b.x, ry = t.y - b.y, tca = (rx * vx + ry * vy) / b.sp;
        if (tca <= 0 || tca > 0.75) continue;
        const cx = rx - vx * b.sp * tca, cy = ry - vy * b.sp * tca, cd = Math.hypot(cx, cy);
        if (cd > t.def.r + 0.45) continue;
        b.looked = b.looked || {}; if (b.looked[t.id] != null) { if (!b.looked[t.id]) continue; }
        else if (!(b.looked[t.id] = Math.random() < d.dodge)) continue;
        let nx = -vy, ny = vx; if (nx * cx + ny * cy < 0) { nx = -nx; ny = -ny; }
        ai.dx = nx; ai.dy = ny; ai.dodgeT = 0.3; mx = nx; my = ny; break;
      }
    }
    if (!mx && !my) {
      let fx = 0, fy = 0;
      for (const m of this.mines) { const dx = t.x - m.x, dy = t.y - m.y, dd = Math.hypot(dx, dy); if (dd < 2.4 && dd > 0.01) { fx += dx / dd * (2.4 - dd); fy += dy / dd * (2.4 - dd); } }
      if (ai.fleeT > 0) { ai.fleeT -= dt; }
      if (fx || fy) { const n = Math.hypot(fx, fy); mx = fx / n; my = fy / n; ai.path = null; }
      else {
        ai.rp -= dt;
        if (!ai.path || !ai.path.length || ai.rp <= 0) { ai.rp = rnd(1.2, 2.4); ai.path = this.pickPath(t, tg); }
        if (ai.path && ai.path.length) {
          const n = ai.path[0], cx = n % COLS + 0.5, cy = ((n / COLS) | 0) + 0.5;
          const dx = cx - t.x, dy = cy - t.y, dd = Math.hypot(dx, dy);
          if (dd < 0.25) ai.path.shift(); else { mx = dx / dd; my = dy / dd; }
        }
      }
    }
    // stuck check
    ai.stuck += dt;
    if (ai.stuck > 1) { if (Math.hypot(t.x - ai.lx, t.y - ai.ly) < 0.15 && (mx || my)) { ai.path = null; ai.rp = 0; ai.dx = rnd(-1, 1); ai.dy = rnd(-1, 1); ai.dodgeT = 0.4; } ai.stuck = 0; ai.lx = t.x; ai.ly = t.y; }
    this.drive(t, mx, my, dt);
  }
  pickPath(t, tg) {
    const d = t.def, start = Math.floor(t.y) * COLS + Math.floor(t.x);
    const bad = new Uint8Array(COLS * ROWS);
    for (const m of this.mines) for (let r = Math.floor(m.y - 2); r <= Math.floor(m.y + 2); r++) for (let c = Math.floor(m.x - 2); c <= Math.floor(m.x + 2); c++)
      if (c >= 0 && r >= 0 && c < COLS && r < ROWS && (c + 0.5 - m.x) ** 2 + (r + 0.5 - m.y) ** 2 < 2.6 * 2.6) bad[r * COLS + c] = 1;
    const prev = new Int32Array(COLS * ROWS).fill(-2), dist = new Int16Array(COLS * ROWS).fill(-1);
    const q = [start]; prev[start] = -1; dist[start] = 0; const maxD = 9; const reach = [];
    for (let h = 0; h < q.length; h++) {
      const i = q[h], c = i % COLS, r = (i / COLS) | 0; reach.push(i); if (dist[i] >= maxD) continue;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc, nr = r + dr; if (this.tSolid(nc, nr)) continue; const ni = nr * COLS + nc;
        if (prev[ni] !== -2 || bad[ni]) continue; prev[ni] = i; dist[ni] = dist[i] + 1; q.push(ni);
      }
    }
    if (reach.length < 2) return null;
    let goal = -1, bs = -1e9;
    for (const i of reach) {
      if (i === start) continue;
      const cx = i % COLS + 0.5, cy = ((i / COLS) | 0) + 0.5; let s = Math.random() * 3;
      if (ai_flee(t)) s += Math.hypot(cx - t.ai.fx, cy - t.ai.fy) * 2;
      else if (tg && d.keep) s -= Math.abs(Math.hypot(cx - tg.x, cy - tg.y) - d.keep) * 1.2;
      else s += Math.min(dist[i], 5) * 0.4;
      if (s > bs) { bs = s; goal = i; }
    }
    const path = []; for (let i = goal; i !== start && i >= 0; i = prev[i]) path.unshift(i);
    return path;
  }

  // ---- network snapshot (host -> guests) ----
  snap() {
    const r2 = v => Math.round(v * 100) / 100;
    const s = {
      t: 's', ph: this.phase, pt: r2(this.pt || 0), st: this.stageNo, lv: this.lives, v: this.ver,
      tk: this.tanks.filter(t => !t.removed).map(t => [t.id, r2(t.x), r2(t.y), r2(t.body), r2(t.turret), (t.alive ? 1 : 0) | (t.flash > 0 ? 2 : 0) | (t.seen > 0 ? 4 : 0) | (t.moving ? 8 : 0)]),
      bl: this.bullets.map(b => [b.id, r2(b.x), r2(b.y), b.fast]),
      mn: this.mines.map(m => [m.id, r2(m.x), r2(m.y), r2(m.t)]),
      ev: this.ev
    };
    if (this.o.mode !== 'campaign') s.sc = [...this.players.values()].map(p => [p.id, p.score]);
    return s;
  }
  // static info sent at stage start / late join
  stageInfo() {
    return {
      t: 'stage', mode: this.o.mode, st: this.stageNo, name: this.o.mode === 'campaign' ? (this.level || {}).name : this.arenaName, round: this.round,
      g: Array.from(this.g).join(''), toWin: this.o.toWin,
      tanks: this.tanks.filter(t => !t.removed).map(t => ({ id: t.id, k: t.kind, pid: t.pid, team: t.team, color: t.color || t.def.color, name: t.name || t.def.name, r: t.def.r, ghost: t.def.ghost ? 1 : 0 })),
      players: [...this.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, team: p.team, bot: p.bot, gone: p.gone }))
    };
  }
  results() {
    return { mode: this.o.mode, stage: this.stageNo, kills: this.totalKills, won: this.phase === 'won',
      players: [...this.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, kills: p.kills, deaths: p.deaths, score: p.score, bot: p.bot })) };
  }
}
function ai_flee(t) { return t.ai.fleeT > 0; }

window.RR = { Game, TYPES, ENEMY_KEYS, TYPE_IDX, COLS, ROWS, parseMap, FLOOR, WALL, BOX, PIT, angDiff };
})();
