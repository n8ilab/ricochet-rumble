// Ricochet Rumble client: rendering, input (touch/mouse/keys/gamepad), rooms, sound, menus.
(function () {
'use strict';
const { Game, TYPES, TYPE_IDX, COLS, ROWS, angDiff } = window.RR;
const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const SERVER = Q.get('server') || 'wss://ricochet-rumble.n8ilab.workers.dev';
const COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ec4899', '#8b5cf6', '#14b8a6', '#ef4444', '#64748b'];
const TAU = Math.PI * 2;

// ---------------- profile ----------------
const P = Object.assign({ name: '', color: COLORS[0], best: 0, cleared: 0, kills: 0, seen: {}, snd: 1, mus: 1, guide: 1, shake: 1, vib: 1, diff: 1, key: '' }, JSON.parse(localStorage.getItem('rr.v1') || '{}'));
if (!P.key) P.key = Math.random().toString(36).slice(2) + Date.now().toString(36);
const save = () => localStorage.setItem('rr.v1', JSON.stringify(P));
save();

// ---------------- canvas / layout ----------------
const cv = $('cv'), ctx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1, S = 30, OX = 0, OY = 0, portrait = false, safe = { t: 0, b: 0, l: 0, r: 0 };
function layout() {
  DPR = Math.min(2.5, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  const pr = $('probe').getBoundingClientRect(); safe = { t: pr.top, b: H - pr.bottom, l: pr.left, r: W - pr.right };
  portrait = H > W * 1.1;
  const top = safe.t + 40, availW = W - safe.l - safe.r - 12, availH = portrait ? (H - top - safe.b) * 0.62 : H - top - safe.b - 8;
  S = Math.max(8, Math.min(availW / (COLS + 0.6), availH / (ROWS + 0.6)));
  OX = safe.l + (W - safe.l - safe.r - COLS * S) / 2; OY = top + (availH - ROWS * S) / 2 + 0.3 * S;
  if (portrait) OY = top + 0.3 * S;
  staticVer = -1; marks = null;
  const mb = $('mineB'); if (portrait) { mb.style.bottom = `calc(${Math.max(18, (H - OY - ROWS * S) * 0.5 - 32)}px + var(--sab))`; } else mb.style.bottom = '';
}
addEventListener('resize', layout); addEventListener('orientationchange', () => setTimeout(layout, 200));

// ---------------- sound ----------------
let AC = null, master = null, musGain = null;
function audio() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); master = AC.createGain(); master.gain.value = 0.55; master.connect(AC.destination); musGain = AC.createGain(); musGain.gain.value = 0.16; musGain.connect(master); } catch (e) { } }
  if (AC && AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(f, d, type, vol, slide, when, dest) {
  if (!AC || !P.snd && dest !== musGain) return; const t = (when || AC.currentTime);
  const o = AC.createOscillator(), g = AC.createGain(); o.type = type || 'square'; o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide), t + d);
  g.gain.setValueAtTime(vol || 0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
  o.connect(g); g.connect(dest || master); o.start(t); o.stop(t + d + 0.02);
}
let noiseBuf = null;
function noise(d, vol, lp, when, dest) {
  if (!AC || !P.snd && dest !== musGain) return; const t = when || AC.currentTime;
  if (!noiseBuf) { noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate); const a = noiseBuf.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1; }
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain(); s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.setValueAtTime(lp || 1200, t);
  f.frequency.exponentialRampToValueAtTime(60, t + d); g.gain.setValueAtTime(vol || 0.4, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
  s.connect(f); f.connect(g); g.connect(dest || master); s.start(t); s.stop(t + d + 0.05);
}
const SFX = {
  fire: fast => { tone(fast ? 900 : 620, 0.09, 'square', 0.09, fast ? 300 : 220); noise(0.06, 0.12, 3000); },
  bounce: () => tone(1500 + Math.random() * 300, 0.05, 'triangle', 0.08, 900),
  puff: () => noise(0.08, 0.08, 1800),
  clash: () => { tone(2200, 0.06, 'triangle', 0.1, 1400); tone(1600, 0.08, 'triangle', 0.06, 900); },
  boom: big => { noise(big ? 0.9 : 0.6, big ? 0.7 : 0.5, big ? 900 : 1400); tone(big ? 90 : 130, big ? 0.6 : 0.4, 'sine', 0.35, 35); },
  mine: () => { tone(520, 0.07, 'square', 0.08); tone(780, 0.07, 'square', 0.08, 0, AC && AC.currentTime + 0.08); },
  beep: () => tone(1100, 0.04, 'square', 0.04),
  hit: () => { tone(300, 0.12, 'square', 0.12, 120); },
  jingle: (notes, sp, type) => { if (!AC) return; const t = AC.currentTime + 0.02; notes.forEach((n, i) => { if (n) tone(mtof(n), sp * 1.6, type || 'square', 0.1, 0, t + i * sp); }); },
};
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
// original little march: lead + bass + snare, 2 bars loop (by N8)
const SONG = {
  bpm: 138,
  lead: [72, 0, 76, 79, 0, 76, 74, 0, 72, 0, 74, 76, 74, 0, 71, 0, 72, 0, 76, 79, 0, 81, 79, 0, 77, 76, 74, 0, 72, 0, 0, 0],
  bass: [48, 0, 55, 0, 48, 0, 55, 0, 43, 0, 50, 0, 43, 0, 50, 0, 45, 0, 52, 0, 45, 0, 52, 0, 41, 0, 48, 0, 43, 0, 47, 0],
  drum: [1, 0, 2, 0, 1, 0, 2, 2, 1, 0, 2, 0, 1, 1, 2, 0, 1, 0, 2, 0, 1, 0, 2, 2, 1, 0, 2, 0, 1, 2, 2, 2],
};
let musOn = false, musStep = 0, musNext = 0, musTimer = null;
function musicTick() {
  if (!AC || !musOn) return; const sp = 60 / SONG.bpm / 2;
  while (musNext < AC.currentTime + 0.25) {
    const i = musStep % 32;
    if (P.mus) {
      if (SONG.lead[i]) tone(mtof(SONG.lead[i]), sp * 0.9, 'square', 0.12, 0, musNext, musGain);
      if (SONG.bass[i]) tone(mtof(SONG.bass[i]), sp * 0.95, 'triangle', 0.35, 0, musNext, musGain);
      if (SONG.drum[i] === 1) tone(110, 0.12, 'sine', 0.45, 50, musNext, musGain);
      if (SONG.drum[i] === 2) noise(0.07, 0.18, 5000, musNext, musGain);
    }
    musStep++; musNext += sp;
  }
}
function music(on) {
  musOn = on && !!audio();
  if (musOn && !musTimer) { musNext = AC.currentTime + 0.1; musStep = 0; musTimer = setInterval(musicTick, 60); }
  if (!musOn && musTimer) { clearInterval(musTimer); musTimer = null; }
}
function vib(ms) { if (P.vib && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { } }

// ---------------- art helpers ----------------
function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function wobRect(c, x, y, w, h, seed, j) { // hand-drawn rectangle path
  j = j || S * 0.03; const p = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  c.beginPath(); p.forEach((q, i) => { const a = q[0] + (hash(seed + i) - 0.5) * j * 2, b = q[1] + (hash(seed + i + 9) - 0.5) * j * 2; i ? c.lineTo(a, b) : c.moveTo(a, b); }); c.closePath();
}
function shade(hex, f) { const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = n >> 8 & 255, b = n & 255; const t = f < 0 ? 0 : 255, p = Math.abs(f); r = Math.round((t - r) * p + r); g = Math.round((t - g) * p + g); b = Math.round((t - b) * p + b); return `rgb(${r},${g},${b})`; }
const INK = '#2a2a35';

// static layer: desk + paper + blocks (redrawn when the grid changes)
let stat = document.createElement('canvas'), sctx = stat.getContext('2d'), staticVer = -1, staticKey = '';
let marks = null, mctx = null;
function ensureMarks() { if (!marks || marks.width !== cv.width) { marks = document.createElement('canvas'); marks.width = cv.width; marks.height = cv.height; mctx = marks.getContext('2d'); } }
function clearMarks() { ensureMarks(); mctx.clearRect(0, 0, marks.width, marks.height); }
function drawStatic(g) {
  stat.width = cv.width; stat.height = cv.height; const c = sctx; c.setTransform(DPR, 0, 0, DPR, 0, 0);
  // desk wood
  c.fillStyle = '#b98a5e'; c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(90,55,25,.18)'; c.lineWidth = 2;
  for (let y = 0; y < H; y += 23) { c.beginPath(); c.moveTo(0, y); for (let x = 0; x <= W; x += 40) c.lineTo(x, y + Math.sin(x * 0.01 + y) * 4); c.stroke(); }
  // paper sheet
  const px = OX - S * 0.3, py = OY - S * 0.3, pw = COLS * S + S * 0.6, ph = ROWS * S + S * 0.6;
  c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(px + 6, py + 8, pw, ph);
  c.fillStyle = '#fdfaf1'; c.fillRect(px, py, pw, ph);
  c.strokeStyle = '#d4e3f6'; c.lineWidth = 1;
  for (let i = 0; i <= COLS * 2; i++) { c.globalAlpha = i % 2 ? 0.45 : 1; c.beginPath(); c.moveTo(OX + i * S / 2, py); c.lineTo(OX + i * S / 2, py + ph); c.stroke(); }
  for (let i = 0; i <= ROWS * 2; i++) { c.globalAlpha = i % 2 ? 0.45 : 1; c.beginPath(); c.moveTo(px, OY + i * S / 2); c.lineTo(px + pw, OY + i * S / 2); c.stroke(); }
  c.globalAlpha = 1; c.strokeStyle = 'rgba(229,72,77,.55)'; c.lineWidth = 2; c.beginPath(); c.moveTo(OX + S * 1.0, py); c.lineTo(OX + S * 1.0, py + ph); c.stroke();
  // frame (pencil border)
  c.strokeStyle = INK; c.lineWidth = Math.max(2, S * 0.12); wobRect(c, OX, OY, COLS * S, ROWS * S, 3, S * 0.05); c.stroke();
  if (!g) return;
  // pits first (flat), then blocks (with depth) top to bottom
  for (let r = 0; r < ROWS; r++) for (let cc = 0; cc < COLS; cc++) if (g[r * COLS + cc] === 3) {
    const x = OX + cc * S + S / 2, y = OY + r * S + S / 2, k = r * COLS + cc;
    c.fillStyle = '#26324d'; c.beginPath();
    for (let a = 0; a < 12; a++) { const ang = a / 12 * TAU, rr = S * (0.43 + hash(k * 13 + a) * 0.07); a ? c.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr) : c.moveTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr); }
    c.closePath(); c.fill(); c.fillStyle = '#3d4d72'; c.beginPath(); c.ellipse(x - S * 0.08, y - S * 0.1, S * 0.18, S * 0.1, -0.5, 0, TAU); c.fill();
  }
  const dep = S * 0.2;
  for (let r = 0; r < ROWS; r++) for (let cc = 0; cc < COLS; cc++) {
    const t = g[r * COLS + cc]; if (t !== 1 && t !== 2) continue;
    const x = OX + cc * S, y = OY + r * S, k = r * COLS + cc;
    const base = t === 1 ? '#7d8aa8' : '#d9a86c';
    // side (front face)
    c.fillStyle = shade(base, -0.35); wobRect(c, x, y + S - dep, S, dep, k + 50, S * 0.02); c.fill();
    // top face
    c.fillStyle = base; wobRect(c, x, y - dep * 0.25, S, S - dep * 0.75, k, S * 0.025); c.fill();
    c.strokeStyle = INK; c.lineWidth = Math.max(1, S * 0.05); c.stroke();
    if (t === 1) { // crayon hatching on blocks
      c.save(); c.beginPath(); c.rect(x, y - dep * 0.25, S, S - dep * 0.75); c.clip(); c.strokeStyle = 'rgba(255,255,255,.22)'; c.lineWidth = Math.max(1, S * 0.04);
      for (let i = -2; i < 6; i++) { c.beginPath(); c.moveTo(x + i * S * 0.22, y + S); c.lineTo(x + i * S * 0.22 + S, y - dep); c.stroke(); }
      c.restore();
    } else { // cardboard: tape + flap lines
      c.fillStyle = 'rgba(255,240,200,.75)'; c.fillRect(x + S * 0.4, y - dep * 0.25, S * 0.2, S - dep * 0.75);
      c.strokeStyle = 'rgba(90,60,30,.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x + S * 0.12, y + S * 0.3); c.lineTo(x + S * 0.3, y + S * 0.45); c.moveTo(x + S * 0.88, y + S * 0.3); c.lineTo(x + S * 0.7, y + S * 0.45); c.stroke();
    }
    c.strokeStyle = INK; c.lineWidth = Math.max(1, S * 0.05); wobRect(c, x, y - dep * 0.25, S, S + dep * 0.25, k + 7, S * 0.02); c.stroke();
  }
}

// tank drawing (used by game + Tank Book icons)
function drawTank(c, x, y, body, turret, r, color, opt) {
  opt = opt || {}; const s = S, R = r * s, lw = Math.max(1.2, s * 0.055);
  c.save(); c.translate(x, y);
  if (opt.alpha != null) c.globalAlpha = opt.alpha;
  // shadow
  c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.ellipse(R * 0.12, R * 0.3, R * 1.15, R * 1.0, 0, 0, TAU); c.fill();
  c.rotate(body);
  const L = R * 1.15, Wd = R * 0.95, tw = R * 0.42;
  // treads
  c.fillStyle = '#3b3b45'; c.strokeStyle = INK; c.lineWidth = lw;
  for (const sy of [-1, 1]) { rr(c, -L, sy * Wd - tw / 2 + (sy > 0 ? -tw * 0.1 : tw * 0.1), L * 2, tw, tw * 0.45); c.fill(); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.25)'; const ph = opt.tread || 0; for (let i = -4; i <= 4; i++) { const tx = ((i * L / 4 + ph) % (L * 2)); c.beginPath(); c.moveTo(tx, sy * Wd - tw * 0.3); c.lineTo(tx, sy * Wd + tw * 0.3); c.stroke(); } c.strokeStyle = INK; }
  // hull
  c.fillStyle = opt.flash ? '#fff' : color; rr(c, -L * 0.9, -Wd * 0.78, L * 1.8, Wd * 1.56, R * 0.3); c.fill(); c.stroke();
  c.fillStyle = 'rgba(255,255,255,.28)'; rr(c, -L * 0.75, -Wd * 0.62, L * 1.5, Wd * 0.45, R * 0.2); c.fill();
  if (opt.boss) { c.fillStyle = '#f5d90a'; for (const p of [[-0.6, -0.5], [0.6, -0.5], [-0.6, 0.5], [0.6, 0.5]]) { c.beginPath(); c.arc(p[0] * L, p[1] * Wd, R * 0.1, 0, TAU); c.fill(); c.stroke(); } }
  c.rotate(turret - body);
  // barrel
  c.fillStyle = opt.flash ? '#fff' : shade(color, -0.25); rr(c, 0, -R * 0.18, R * 1.45, R * 0.36, R * 0.1); c.fill(); c.stroke();
  c.fillStyle = INK; c.fillRect(R * 1.3, -R * 0.2, R * 0.16, R * 0.4);
  // turret dome
  c.fillStyle = opt.flash ? '#fff' : shade(color, 0.15); c.beginPath(); c.arc(0, 0, R * 0.58, 0, TAU); c.fill(); c.stroke();
  // googly eyes looking down the barrel
  if (!opt.noEyes) {
    for (const ey of [-0.24, 0.24]) {
      c.fillStyle = '#fff'; c.beginPath(); c.arc(R * 0.12, ey * R, R * 0.2, 0, TAU); c.fill(); c.lineWidth = lw * 0.7; c.stroke();
      c.fillStyle = INK; c.beginPath(); c.arc(R * 0.2, ey * R, R * 0.1, 0, TAU); c.fill();
    }
    if (opt.angry) { c.strokeStyle = INK; c.lineWidth = lw; c.beginPath(); c.moveTo(R * 0.0, -R * 0.5); c.lineTo(R * 0.3, -R * 0.3); c.moveTo(R * 0.0, R * 0.5); c.lineTo(R * 0.3, R * 0.3); c.stroke(); }
  }
  c.restore();
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function tankIcon(kind, size, color) {
  const c2 = document.createElement('canvas'); c2.width = c2.height = size * 2; const c = c2.getContext('2d');
  const sv = S; S = size * 0.9; c.scale(2, 2); const d = TYPES[kind];
  drawTank(c, size / 2, size / 2, -0.5, -0.3, Math.min(0.42, d.r), color || d.color || '#888', { boss: kind === 'B', angry: 'HVB'.includes(kind) });
  S = sv; return c2;
}

// ---------------- effects ----------------
let fx = [], shakeT = 0, shakeA = 0;
const WORDS = ['POW!', 'BOOM!', 'KA-BLAM!', 'BONK!', 'WHAM!', 'KRUNCH!'];
function addFx(e) {
  const k = e[0];
  if (k === 'f') { SFX.fire(e[3]); fx.push({ k: 'flash', x: e[1], y: e[2], t: 0, d: 0.1 }); }
  else if (k === 'b') { SFX.bounce(); fx.push({ k: 'spark', x: e[1], y: e[2], t: 0, d: 0.18 }); }
  else if (k === 'p') { SFX.puff(); fx.push({ k: 'puff', x: e[1], y: e[2], t: 0, d: 0.35 }); }
  else if (k === 'c') { SFX.clash(); fx.push({ k: 'star', x: e[1], y: e[2], t: 0, d: 0.35 }); }
  else if (k === 'h') { SFX.hit(); fx.push({ k: 'star', x: e[1], y: e[2], t: 0, d: 0.4 }); shake(4); }
  else if (k === 'm') { SFX.mine(); }
  else if (k === 'k') {
    SFX.boom(false); shake(9); vib(60);
    fx.push({ k: 'boom', x: e[1], y: e[2], t: 0, d: 0.7, r: 1.0 + (e[5] || 0.4), w: WORDS[(Math.random() * WORDS.length) | 0] });
    for (let i = 0; i < 12; i++) { const a = Math.random() * TAU, v = 1.5 + Math.random() * 3; fx.push({ k: 'bit', x: e[1], y: e[2], vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, d: 0.6 + Math.random() * 0.4, c: e[4], s: 0.08 + Math.random() * 0.1 }); }
    scorch(e[1], e[2], 0.7, e[4]);
  }
  else if (k === 'x') {
    SFX.boom(true); shake(14); vib(90);
    fx.push({ k: 'boom', x: e[1], y: e[2], t: 0, d: 0.8, r: 1.9, w: 'KABOOM!' }, { k: 'ring', x: e[1], y: e[2], t: 0, d: 0.45 });
    scorch(e[1], e[2], 1.3);
  }
  else if (k === 'w') { const c = e[1] % COLS, r = (e[1] / COLS) | 0; for (let i = 0; i < 8; i++) { const a = Math.random() * TAU, v = 1 + Math.random() * 2.5; fx.push({ k: 'bit', x: c + 0.5, y: r + 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, d: 0.7, c: '#d9a86c', s: 0.15 }); } }
}
function shake(a) { if (!P.shake) return; shakeA = Math.max(shakeA, a); shakeT = 0.3; }
function scorch(x, y, r, col) {
  ensureMarks(); const c = mctx; c.setTransform(DPR, 0, 0, DPR, 0, 0); const X = OX + x * S, Y = OY + y * S;
  c.strokeStyle = 'rgba(40,40,50,.35)'; c.lineWidth = Math.max(1, S * 0.05);
  c.beginPath(); for (let i = 0; i < 26; i++) { const a = i * 2.4, rr = S * r * (0.3 + Math.random() * 0.7); i ? c.lineTo(X + Math.cos(a) * rr, Y + Math.sin(a) * rr) : c.moveTo(X + Math.cos(a) * rr, Y + Math.sin(a) * rr); } c.stroke();
  if (col) { c.fillStyle = col; c.globalAlpha = 0.5; for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(X + (Math.random() - 0.5) * S, Y + (Math.random() - 0.5) * S, S * 0.07, 0, TAU); c.fill(); } c.globalAlpha = 1; }
}
function treadMark(t) {
  ensureMarks(); const c = mctx; c.setTransform(DPR, 0, 0, DPR, 0, 0);
  const X = OX + t.x * S, Y = OY + t.y * S, R = t.r * S, n = [-Math.sin(t.body), Math.cos(t.body)];
  c.fillStyle = t.ghost ? 'rgba(60,60,80,.22)' : 'rgba(60,60,80,.10)';
  for (const sy of [-1, 1]) { c.save(); c.translate(X + n[0] * R * 0.95 * sy, Y + n[1] * R * 0.95 * sy); c.rotate(t.body); c.fillRect(-R * 0.08, -R * 0.2, R * 0.16, R * 0.4); c.restore(); }
}

// ---------------- view state (what the renderer draws) ----------------
// V.g grid, V.info {id->static info}, V.tanks [{id,x,y,body,turret,alive,flash,seen,moving}], V.bullets, V.mines, V.ph, V.pt, V.st, V.lv
let V = null;
let mode = 'menu'; // menu | solo | host | guest
let G = null; // local Game (solo + host)
let myPid = 1, paused = false;
const tankLocal = new Map(); // per-tank render memory (tread stamps, bullet trails)

function viewFromGame() {
  if (!G) return null;
  const info = V && V.sig === G.ver + ':' + G.uid0 ? V.info : null;
  const v = { g: G.g, ph: G.phase, pt: G.pt, st: G.stageNo, lv: G.lives, mode: G.o.mode, ver: G.ver,
    tanks: G.tanks.filter(t => !t.removed).map(t => ({ id: t.id, x: t.x, y: t.y, body: t.body, turret: t.turret, alive: t.alive, flash: t.flash > 0, seen: t.seen > 0, moving: t.moving })),
    bullets: G.bullets.map(b => ({ id: b.id, x: b.x, y: b.y, fast: b.fast })),
    mines: G.mines.map(m => ({ id: m.id, x: m.x, y: m.y, t: m.t })),
    sc: G.o.mode !== 'campaign' ? [...G.players.values()].map(p => [p.id, p.score]) : null };
  v.info = stageMeta.info; v.meta = stageMeta; return v;
}
let stageMeta = { info: new Map(), name: '', st: 1, players: [] };
function setStageMeta(si) {
  stageMeta = { info: new Map(si.tanks.map(t => [t.id, t])), name: si.name || '', st: si.st, players: si.players, mode: si.mode, round: si.round, toWin: si.toWin };
  clearMarks(); tankLocal.clear(); fx = fx.filter(f => f.k === 'boom');
  for (const t of si.tanks) if (t.k !== 'player' && t.k !== 'bot' && !P.seen[t.k]) { P.seen[t.k] = 1; newSeen.push(t.k); }
  save();
}
let newSeen = [];

// ---------------- input ----------------
const inp = { mx: 0, my: 0, a: 0, f: 0, m: 0 };
const keys = new Set();
let joy = null, aimT = null, usingMouse = false, mouse = { x: 0, y: 0, in: false }, aimHeld = false, padAim = false;
function myTank() { if (!V) return null; for (const t of V.tanks) { const i = V.info.get(t.id); if (i && i.pid === myPid) return t; } return null; }
function toArena(px, py) { return { x: (px - OX) / S, y: (py - OY) / S }; }
function aimAt(px, py) { const t = myTank(); if (!t) return; const a = toArena(px, py); inp.a = Math.atan2(a.y - t.y, a.x - t.x); }
cv.addEventListener('touchstart', e => {
  audio(); usingMouse = false;
  for (const tch of e.changedTouches) {
    const x = tch.clientX, y = tch.clientY;
    const left = portrait ? (y > OY + ROWS * S && x < W / 2) || x < W * 0.28 : x < W * 0.4;
    if (left && !joy) { joy = { id: tch.identifier, x0: x, y0: y, x, y }; }
    else if (!left && !aimT) {
      const onArena = y < OY + ROWS * S + S * 0.5;
      aimT = { id: tch.identifier, x0: x, y0: y, x, y, t0: performance.now(), arena: onArena };
      if (onArena) aimAt(x, y); aimHeld = true;
    }
  }
  e.preventDefault();
}, { passive: false });
cv.addEventListener('touchmove', e => {
  for (const tch of e.changedTouches) {
    if (joy && tch.identifier === joy.id) { joy.x = tch.clientX; joy.y = tch.clientY; }
    if (aimT && tch.identifier === aimT.id) {
      aimT.x = tch.clientX; aimT.y = tch.clientY;
      if (aimT.arena) aimAt(aimT.x, aimT.y);
      else { const dx = aimT.x - aimT.x0, dy = aimT.y - aimT.y0; if (Math.hypot(dx, dy) > 12) inp.a = Math.atan2(dy, dx); }
    }
  }
  e.preventDefault();
}, { passive: false });
function touchEnd(e) {
  for (const tch of e.changedTouches) {
    if (joy && tch.identifier === joy.id) joy = null;
    if (aimT && tch.identifier === aimT.id) { if (e.type === 'touchend') inp.f++; aimT = null; aimHeld = false; }
  }
  e.preventDefault();
}
cv.addEventListener('touchend', touchEnd, { passive: false }); cv.addEventListener('touchcancel', touchEnd, { passive: false });
cv.addEventListener('mousemove', e => { usingMouse = true; mouse.x = e.clientX; mouse.y = e.clientY; mouse.in = true; });
cv.addEventListener('mousedown', e => { audio(); usingMouse = true; mouse.x = e.clientX; mouse.y = e.clientY; if (e.button === 2) inp.m++; else inp.f++; });
cv.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (e.target && e.target.tagName === 'INPUT') return;
  keys.add(e.code); audio();
  if (e.code === 'Space' || e.code === 'KeyE' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') { if (!e.repeat) inp.m++; e.preventDefault(); }
  if (e.code === 'KeyF' || e.code === 'Enter') { if (!e.repeat) inp.f++; }
  if (e.code === 'Escape' || e.code === 'KeyP') togglePause();
  if (e.code.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
$('mineB').addEventListener('touchstart', e => { audio(); inp.m++; e.preventDefault(); e.stopPropagation(); }, { passive: false });
$('mineB').addEventListener('click', () => inp.m++);
$('pauseB').addEventListener('click', () => togglePause());
let padPrev = {};
function readInput() {
  let mx = 0, my = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1; if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1; if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
  if (mx || my) { const n = Math.hypot(mx, my); mx /= n; my /= n; }
  if (joy) { const R = Math.min(60, S * 2.2); let dx = joy.x - joy.x0, dy = joy.y - joy.y0; const d = Math.hypot(dx, dy); if (d > R) { joy.x0 += dx * (1 - R / d); joy.y0 += dy * (1 - R / d); dx = joy.x - joy.x0; dy = joy.y - joy.y0; } mx = dx / R; my = dy / R; }
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of pads) {
    if (!gp) continue; const ax = gp.axes;
    if (Math.hypot(ax[0], ax[1]) > 0.2) { mx = ax[0]; my = ax[1]; }
    if (Math.hypot(ax[2] || 0, ax[3] || 0) > 0.35) { inp.a = Math.atan2(ax[3], ax[2]); padAim = true; usingMouse = false; }
    const b = i => gp.buttons[i] && gp.buttons[i].pressed;
    const fire = b(7) || b(5) || b(0), mine = b(6) || b(4) || b(1), start = b(9);
    if (fire && !padPrev.fire) inp.f++; if (mine && !padPrev.mine) inp.m++; if (start && !padPrev.start) togglePause();
    padPrev = { fire, mine, start }; break;
  }
  inp.mx = mx; inp.my = my;
  if (usingMouse && mouse.in) aimAt(mouse.x, mouse.y);
}

// ---------------- local aim guide (works on guests too) ----------------
function gSolid(g, x, y) { const c = Math.floor(x), r = Math.floor(y); if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return true; const t = g[r * COLS + c]; return t === 1 || t === 2; }
function guidePath(t, a, bounces) {
  const pts = []; const R = 0.62; let x = t.x + Math.cos(a) * R, y = t.y + Math.sin(a) * R, dx = Math.cos(a), dy = Math.sin(a), bn = bounces, len = 0, after = 0;
  pts.push([x, y]); if (gSolid(V.g, x, y)) return pts;
  while (len < 40) {
    const s = 0.08; let nx = x + dx * s, ny = y, hit = false;
    if (gSolid(V.g, nx, ny)) { dx = -dx; nx = x; hit = true; } ny = y + dy * s; if (gSolid(V.g, nx, ny)) { dy = -dy; ny = y; hit = true; }
    x = nx; y = ny; len += s;
    if (hit) { pts.push([x, y]); bn--; if (bn < 0) break; }
    if (bn < bounces) { after += s; if (after > 3.5) { pts.push([x, y]); break; } }
  }
  if (pts.length === 1 || bn >= 0 && after <= 3.5) pts.push([x, y]);
  return pts;
}

// ---------------- render ----------------
let lastFrame = performance.now(), treadPh = 0;
function render(dt) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const key = V ? (V.ver + '|' + W + 'x' + H) : 'none|' + W;
  if (key !== staticKey) { drawStatic(V ? V.g : null); staticKey = key; }
  let sx = 0, sy = 0; if (shakeT > 0) { shakeT -= dt; sx = (Math.random() - 0.5) * shakeA; sy = (Math.random() - 0.5) * shakeA; shakeA *= 0.9; }
  ctx.setTransform(1, 0, 0, 1, sx * DPR, sy * DPR); ctx.drawImage(stat, 0, 0); ensureMarks(); ctx.drawImage(marks, 0, 0);
  ctx.setTransform(DPR, 0, 0, DPR, sx * DPR, sy * DPR);
  if (!V) { return; }
  const X = v => OX + v * S;
  // mines
  for (const m of V.mines) {
    const x = X(m.x), y = OY + m.y * S, r = S * 0.24;
    ctx.fillStyle = 'rgba(0,0,0,.2)'; ctx.beginPath(); ctx.ellipse(x + 2, y + 3, r, r * 0.8, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f5d90a'; ctx.strokeStyle = INK; ctx.lineWidth = Math.max(1, S * 0.05); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, r, i * TAU / 4, i * TAU / 4 + TAU / 8); ctx.fill(); }
    const rate = m.t > 8 ? 10 : m.t > 6 ? 5 : 2, on = Math.sin(m.t * rate * TAU / 2) > 0;
    ctx.fillStyle = on ? '#ff2a2a' : '#7a1010'; ctx.beginPath(); ctx.arc(x, y, r * 0.38, 0, TAU); ctx.fill(); ctx.stroke();
    if (m.t > 6) { ctx.strokeStyle = 'rgba(255,40,40,' + (0.25 + 0.25 * Math.sin(m.t * 12)) + ')'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, S * 1.75, 0, TAU); ctx.stroke(); }
    if (m._b !== undefined && on && !m._b) SFX.beep(); m._b = on;
  }
  // tanks
  const me = myTank();
  for (const t of V.tanks) {
    const inf = V.info.get(t.id); if (!inf) continue;
    let L = tankLocal.get(t.id); if (!L) { L = { lx: t.x, ly: t.y, ph: 0 }; tankLocal.set(t.id, L); }
    if (!t.alive) continue;
    const md = Math.hypot(t.x - L.lx, t.y - L.ly);
    if (md > 0.14) { if (md < 1) { L.ph += md * S; treadMark({ x: t.x, y: t.y, body: t.body, r: inf.r, ghost: inf.ghost }); } L.lx = t.x; L.ly = t.y; }
    let alpha = null;
    if (inf.ghost) alpha = t.seen ? 0.55 : (t.flash ? 0.8 : 0.06);
    if (inf.pid && t === me) { // "you" ring
      ctx.strokeStyle = inf.color; ctx.lineWidth = Math.max(2, S * 0.08); ctx.setLineDash([S * 0.15, S * 0.12]); ctx.lineDashOffset = -performance.now() / 40;
      ctx.beginPath(); ctx.arc(X(t.x), OY + t.y * S, S * 0.82, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    }
    let turret = t.turret; if (t === me && mode === 'guest') turret = inp.a;
    drawTank(ctx, X(t.x), OY + t.y * S, t.body, turret, inf.r, inf.color, { alpha, flash: t.flash, tread: L.ph, boss: inf.k === 'B', angry: 'HVB'.includes(inf.k) });
    if (inf.pid) {
      ctx.font = `bold ${Math.max(10, S * 0.42)}px "Comic Sans MS",sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.fillStyle = inf.color;
      const nm = inf.pid === myPid ? (V.mode === 'campaign' && stageMeta.players.length < 2 ? '' : inf.name) : inf.name;
      if (nm) { ctx.strokeText(nm, X(t.x), OY + (t.y - inf.r - 0.45) * S); ctx.fillText(nm, X(t.x), OY + (t.y - inf.r - 0.45) * S); }
    }
  }
  // aim guide
  if (me && me.alive && P.guide && (aimHeld || usingMouse || padAim) && (V.ph === 'play' || V.ph === 'intro')) {
    const a = mode === 'guest' ? inp.a : me.turret;
    const pts = guidePath(me, a, 1);
    ctx.strokeStyle = 'rgba(42,42,53,.55)'; ctx.lineWidth = Math.max(1.5, S * 0.07); ctx.setLineDash([S * 0.12, S * 0.22]); ctx.beginPath();
    pts.forEach((p, i) => i ? ctx.lineTo(X(p[0]), OY + p[1] * S) : ctx.moveTo(X(p[0]), OY + p[1] * S)); ctx.stroke(); ctx.setLineDash([]);
    if (usingMouse && mouse.in) { ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(mouse.x, mouse.y, S * 0.3, 0, TAU); ctx.moveTo(mouse.x - S * 0.45, mouse.y); ctx.lineTo(mouse.x + S * 0.45, mouse.y); ctx.moveTo(mouse.x, mouse.y - S * 0.45); ctx.lineTo(mouse.x, mouse.y + S * 0.45); ctx.stroke(); }
  }
  // bullets with pencil trails
  const seenB = new Set();
  for (const b of V.bullets) {
    seenB.add(b.id); let tr = tankLocal.get('b' + b.id); if (!tr) { tr = { pts: [] }; tankLocal.set('b' + b.id, tr); }
    tr.pts.push([b.x, b.y]); if (tr.pts.length > (b.fast ? 9 : 6)) tr.pts.shift();
    const x = X(b.x), y = OY + b.y * S, p0 = tr.pts[0];
    if (tr.pts.length > 1) { ctx.strokeStyle = b.fast ? 'rgba(240,120,30,.6)' : 'rgba(80,80,100,.35)'; ctx.lineWidth = S * (b.fast ? 0.12 : 0.08); ctx.lineCap = 'round'; ctx.beginPath(); tr.pts.forEach((p, i) => i ? ctx.lineTo(X(p[0]), OY + p[1] * S) : ctx.moveTo(X(p[0]), OY + p[1] * S)); ctx.stroke(); }
    const ang = Math.atan2(b.y - p0[1], b.x - p0[0]);
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.fillStyle = b.fast ? '#f08a24' : '#fff'; ctx.strokeStyle = INK; ctx.lineWidth = Math.max(1, S * 0.05);
    ctx.beginPath(); ctx.ellipse(0, 0, S * 0.16, S * 0.1, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  for (const k of [...tankLocal.keys()]) if (typeof k === 'string' && !seenB.has(+k.slice(1))) tankLocal.delete(k);
  // effects
  for (const f of fx) {
    f.t += dt; const p = f.t / f.d, x = X(f.x), y = OY + f.y * S;
    if (f.k === 'flash') { ctx.fillStyle = 'rgba(255,220,80,' + (1 - p) + ')'; ctx.beginPath(); ctx.arc(x, y, S * 0.5 * (1 - p * 0.5), 0, TAU); ctx.fill(); }
    else if (f.k === 'spark') { ctx.strokeStyle = 'rgba(42,42,53,' + (1 - p) + ')'; ctx.lineWidth = 2; for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + 0.6; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * S * 0.12, y + Math.sin(a) * S * 0.12); ctx.lineTo(x + Math.cos(a) * S * (0.2 + p * 0.3), y + Math.sin(a) * S * (0.2 + p * 0.3)); ctx.stroke(); } }
    else if (f.k === 'puff') { ctx.fillStyle = 'rgba(150,150,160,' + (0.6 * (1 - p)) + ')'; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x + (i - 1) * S * 0.15, y - p * S * 0.3, S * (0.12 + p * 0.2), 0, TAU); ctx.fill(); } }
    else if (f.k === 'star') { star(x, y, S * (0.25 + p * 0.3), 5, '#fff7a0', 1 - p); }
    else if (f.k === 'ring') { ctx.strokeStyle = 'rgba(255,160,40,' + (1 - p) + ')'; ctx.lineWidth = S * 0.2 * (1 - p); ctx.beginPath(); ctx.arc(x, y, S * 1.75 * p, 0, TAU); ctx.stroke(); }
    else if (f.k === 'bit') { f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= 0.93; f.vy *= 0.93; ctx.globalAlpha = 1 - p; ctx.fillStyle = f.c; ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.fillRect(x - S * f.s, y - S * f.s, S * f.s * 2, S * f.s * 2); ctx.strokeRect(x - S * f.s, y - S * f.s, S * f.s * 2, S * f.s * 2); ctx.globalAlpha = 1; }
    else if (f.k === 'boom') {
      const sc = p < 0.25 ? p / 0.25 : 1, al = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
      star(x, y, S * f.r * sc, 11, '#ffb02e', al, '#ff6a00'); star(x, y, S * f.r * 0.55 * sc, 9, '#fff27a', al);
      ctx.globalAlpha = al; ctx.font = `bold ${S * 0.7 * f.r * 0.8}px "Comic Sans MS",sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = S * 0.12; ctx.strokeStyle = INK; ctx.fillStyle = '#e5484d';
      ctx.save(); ctx.translate(x, y - S * (0.3 + p * 0.6)); ctx.rotate(-0.15); ctx.strokeText(f.w, 0, 0); ctx.fillText(f.w, 0, 0); ctx.restore(); ctx.globalAlpha = 1;
    }
  }
  fx = fx.filter(f => f.t < f.d);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawHud();
  drawControls();
  drawBanner();
}
function star(x, y, r, n, fill, alpha, stroke) {
  ctx.globalAlpha = Math.max(0, alpha); ctx.beginPath();
  for (let i = 0; i < n * 2; i++) { const a = i * Math.PI / n - Math.PI / 2, rr = i % 2 ? r * 0.55 : r; i ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = stroke || INK; ctx.lineWidth = Math.max(1.5, S * 0.06); ctx.stroke(); ctx.globalAlpha = 1;
}
const iconCache = new Map();
function icon(k, col, size) { const key = k + col + size; if (!iconCache.has(key)) iconCache.set(key, tankIcon(k, size, col)); return iconCache.get(key); }
function drawHud() {
  const y = safe.t + 6, h = 30; ctx.textBaseline = 'middle';
  ctx.font = `bold ${portrait ? 15 : 18}px "Comic Sans MS",sans-serif`; ctx.textAlign = 'left';
  const label = V.mode === 'campaign' ? `Stage ${V.st}${stageMeta.name ? ' · ' + stageMeta.name : ''}` : `Round ${stageMeta.round || 1}${stageMeta.name ? ' · ' + stageMeta.name : ''}`;
  const lx = safe.l + 10;
  ctx.fillStyle = 'rgba(253,250,241,.92)'; const tw = ctx.measureText(label).width; rr(ctx, lx - 6, y, tw + 12, h, 8); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = INK; ctx.fillText(label, lx, y + h / 2 + 1);
  let x = lx + tw + 18;
  if (V.mode === 'campaign') {
    // lives
    const ic = icon('player', '#e5484d', 22); ctx.fillStyle = 'rgba(253,250,241,.92)'; rr(ctx, x - 4, y, 64, h, 8); ctx.fill(); ctx.stroke();
    ctx.drawImage(ic, x, y + 4, 22, 22); ctx.fillStyle = INK; ctx.fillText('x' + Math.max(0, V.lv), x + 26, y + h / 2 + 1); x += 72;
    // enemies left
    const en = V.tanks.filter(t => { const i = V.info.get(t.id); return i && i.team === 1; });
    const sz = portrait ? 16 : 20; const maxX = W - safe.r - 64;
    for (const t of en) { if (x + sz > maxX) break; const i = V.info.get(t.id); ctx.globalAlpha = t.alive ? 1 : 0.3; ctx.drawImage(icon(i.k, i.color, sz), x, y + (h - sz) / 2, sz, sz); ctx.globalAlpha = 1; if (!t.alive) { ctx.strokeStyle = '#e5484d'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x + 2, y + 6); ctx.lineTo(x + sz - 2, y + h - 6); ctx.moveTo(x + sz - 2, y + 6); ctx.lineTo(x + 2, y + h - 6); ctx.stroke(); } x += sz + 2; }
  } else if (V.sc) {
    for (const [pid, s] of V.sc) {
      const pl = stageMeta.players.find(p => p.id === pid); if (!pl || pl.gone) continue;
      const txt = `${pl.name}: ${s}`; const w = ctx.measureText(txt).width + 16; if (x + w > W - safe.r - 60) break;
      ctx.fillStyle = 'rgba(253,250,241,.92)'; rr(ctx, x - 4, y, w, h, 8); ctx.fill(); ctx.strokeStyle = pl.color; ctx.lineWidth = 3; ctx.stroke(); ctx.fillStyle = INK; ctx.fillText(txt, x + 4, y + h / 2 + 1); x += w + 6;
    }
  }
  if (mode === 'guest' && performance.now() - lastSnapAt > 2500 && V.ph !== 'over') { ctx.textAlign = 'center'; ctx.font = 'bold 20px "Comic Sans MS",sans-serif'; ctx.fillStyle = INK; ctx.fillText('Waiting for the host...', W / 2, OY + ROWS * S / 2); }
}
function drawControls() {
  if (usingMouse) return;
  if (joy) {
    const R = Math.min(60, S * 2.2); ctx.globalAlpha = 0.5; ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.beginPath(); ctx.arc(joy.x0, joy.y0, R, 0, TAU); ctx.fill(); ctx.stroke();
    const dx = joy.x - joy.x0, dy = joy.y - joy.y0, d = Math.min(R, Math.hypot(dx, dy)), a = Math.atan2(dy, dx);
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.beginPath(); ctx.arc(joy.x0 + Math.cos(a) * d, joy.y0 + Math.sin(a) * d, R * 0.45, 0, TAU); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1;
  } else if (V && (V.ph === 'intro' || V.st === 1 && V.ph === 'play' && G && G.time < 12) && 'ontouchstart' in window) {
    ctx.globalAlpha = 0.45; ctx.fillStyle = '#fff'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    const jx = portrait ? W * 0.25 : safe.l + W * 0.12, jy = portrait ? (OY + ROWS * S + H - safe.b) / 2 : H - safe.b - 80;
    ctx.beginPath(); ctx.arc(jx, jy, 46, 0, TAU); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 0.9; ctx.fillStyle = INK; ctx.font = 'bold 14px "Comic Sans MS",sans-serif'; ctx.textAlign = 'center'; ctx.fillText('drive', jx, jy + 4);
    ctx.globalAlpha = 1;
  }
  if (aimT && !aimT.arena) { ctx.globalAlpha = 0.5; ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.fillStyle = 'rgba(255,230,128,.5)'; ctx.beginPath(); ctx.arc(aimT.x0, aimT.y0, 50, 0, TAU); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1; }
}
function drawBanner() {
  const ph = V.ph; if (ph === 'play' || ph === 'over' || ph === 'won') return;
  const cx = OX + COLS * S / 2, cy = OY + ROWS * S / 2;
  let t1 = '', t2 = '', t3 = '';
  if (ph === 'intro') {
    if (V.mode === 'campaign') { t1 = 'Stage ' + V.st; t2 = stageMeta.name || ''; const n = V.tanks.filter(t => { const i = V.info.get(t.id); return i && i.team === 1; }).length; t3 = n + (n === 1 ? ' enemy tank' : ' enemy tanks'); }
    else { t1 = 'Round ' + (stageMeta.round || 1); t2 = stageMeta.name || ''; t3 = 'First to ' + (stageMeta.toWin || 5) + ' wins'; }
  } else if (ph === 'clear') { t1 = 'Stage clear!'; t2 = V.st % 5 === 0 ? '+1 life!' : 'Nice shooting'; }
  else if (ph === 'fail') { t1 = 'Oops!'; t2 = V.lv > 0 ? 'Try again: ' + V.lv + (V.lv === 1 ? ' life left' : ' lives left') : 'Out of lives'; }
  else if (ph === 'roundEnd') {
    const win = V.sc && stageMeta.players.filter(p => V.tanks.some(t => t.alive && V.info.get(t.id) && V.info.get(t.id).pid === p.id));
    t1 = win && win.length ? (win.length === 1 ? win[0].name + ' wins the round!' : 'Team wins the round!') : 'Draw!';
  }
  const w = Math.min(COLS * S * 0.8, 520), h = t3 ? 150 : 115;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.025);
  ctx.fillStyle = 'rgba(0,0,0,.25)'; rr(ctx, -w / 2 + 6, -h / 2 + 7, w, h, 16); ctx.fill();
  ctx.fillStyle = '#fff7d6'; rr(ctx, -w / 2, -h / 2, w, h, 16); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#e5484d'; ctx.font = `bold ${Math.min(44, w / 9)}px "Comic Sans MS",sans-serif`;
  ctx.lineWidth = 4; ctx.strokeText(t1, 0, -h / 2 + 38); ctx.fillText(t1, 0, -h / 2 + 38);
  ctx.fillStyle = INK; ctx.font = `bold ${Math.min(24, w / 16)}px "Comic Sans MS",sans-serif`; ctx.fillText(t2, 0, -h / 2 + 78);
  if (t3) { ctx.font = `${Math.min(19, w / 20)}px "Comic Sans MS",sans-serif`; ctx.fillText(t3, 0, -h / 2 + 112); }
  ctx.restore();
  if (ph === 'intro' && newSeen.length) {
    const k = newSeen[0], d = TYPES[k]; const bw = 290, bh = 74, bx = cx - bw / 2, by = cy + h / 2 + 14;
    if (by + bh < H) { ctx.fillStyle = '#fff'; rr(ctx, bx, by, bw, bh, 12); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke(); ctx.drawImage(icon(k, d.color, 54), bx + 10, by + 10, 54, 54);
      ctx.textAlign = 'left'; ctx.fillStyle = '#e5484d'; ctx.font = 'bold 15px "Comic Sans MS",sans-serif'; ctx.fillText('NEW TANK: ' + d.name, bx + 74, by + 24); ctx.fillStyle = INK; ctx.font = '13px "Comic Sans MS",sans-serif'; wrapText(BOOK[k], bx + 74, by + 44, bw - 82, 15); }
  }
}
function wrapText(s, x, y, w, lh) { const words = s.split(' '); let line = ''; for (const wd of words) { const t = line ? line + ' ' + wd : wd; if (ctx.measureText(t).width > w && line) { ctx.fillText(line, x, y); line = wd; y += lh; } else line = t; } if (line) ctx.fillText(line, x, y); }
const BOOK = {
  P: 'Sits still and lobs slow shots. A good warm-up.', S: 'Rolls around slowly. Its shots bounce once.', Z: 'Barely moves, but its shots are super fast!',
  R: 'Its shots bounce TWICE. Watch the corners.', M: 'Zooms around dropping mines. Keep your distance.', H: 'Fast and angry: fires 3 shots in a row.',
  G: 'Almost invisible! Look for its tread marks.', K: 'Never moves, never misses. Fast 2-bounce sniper.', Y: 'Tiny, quick and slippery. Drops mines.',
  V: 'The elite. Fast, dodgy and fires 5 shots.', B: 'Takes 3 hits. Fires 3 shots at once and lays mines.'
};

// ---------------- game loop ----------------
let acc = 0, snapAcc = 0, pendingEv = [];
function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000); lastFrame = now;
  readInput();
  if ((mode === 'solo' || mode === 'host') && G) {
    G.input(myPid, inp);
    if (!paused || mode === 'host') {
      acc += dt; let steps = 0;
      while (acc >= 1 / 60 && steps < 4) { G.step(1 / 60); acc -= 1 / 60; steps++; drainEvents(); }
      if (steps === 4) acc = 0;
    }
    if (mode === 'host' && net) { snapAcc += dt; if (snapAcc >= 1 / 20) { snapAcc = 0; const s = G.snap(); s.ev = pendingEv; pendingEv = []; net.send(JSON.stringify(s)); } }
    V = viewFromGame();
    checkGameOver();
  } else if (mode === 'guest') {
    V = guestView(now);
    sendGuestInput(now);
  }
  render(dt);
  requestAnimationFrame(frame);
}
function drainEvents() {
  const ev = G.ev; G.ev = [];
  for (const e of ev) {
    if (e[0] === 'stage') { const si = G.stageInfo(); setStageMeta(si); staticKey = ''; if (mode === 'host') netSend(si); onStage(); }
    else if (e[0] === 'w') { staticKey = ''; addFx(e); }
    else if (e[0] === 'go' || e[0] === 'clear' || e[0] === 'fail' || e[0] === 'life' || e[0] === 'round' || e[0] === 'won' || e[0] === 'over' || e[0] === 'msg') phaseSound(e);
    else addFx(e);
    if (mode === 'host' && e[0] !== 'stage') pendingEv.push(e);
  }
}
function phaseSound(e) {
  const k = e[0];
  if (k === 'go') { SFX.jingle([72, 76, 79, 84], 0.09); newSeen = []; }
  else if (k === 'clear') SFX.jingle([72, 74, 76, 79, 0, 76, 79, 84], 0.11);
  else if (k === 'fail') SFX.jingle([67, 66, 65, 64, 0, 60], 0.15, 'triangle');
  else if (k === 'life') setTimeout(() => SFX.jingle([84, 88, 91, 96], 0.07), 600);
  else if (k === 'round') SFX.jingle([67, 72, 76, 79], 0.1);
  else if (k === 'won') SFX.jingle([72, 76, 79, 84, 0, 79, 84, 88, 91], 0.13);
  else if (k === 'msg') toast(e[1]);
}
function onStage() { staticKey = ''; }
let overShown = false;
function checkGameOver() {
  if (!G || overShown) return;
  if (G.phase === 'over' || G.phase === 'won') {
    overShown = true; const res = G.results();
    if (mode === 'host') { netSend({ t: 'end', res }); netSend({ t: 'status', status: 'lobby' }); }
    setTimeout(() => showResults(res), 900);
  }
}

// ---------------- results ----------------
function showResults(res) {
  music(false);
  hud(false);
  const mine = res.players.find(p => p.id === myPid);
  if (res.mode === 'campaign') {
    const reached = res.won ? res.stage : res.stage;
    $('rTitle').textContent = res.won ? 'You beat all ' + (window.RR_LEVELS || []).length + ' stages!' : 'Game over';
    $('rSub').textContent = res.won ? 'Champions of the graph paper!' : 'You made it to stage ' + reached + '. Total tanks destroyed: ' + res.kills;
    const cleared = res.won ? res.stage : res.stage - 1;
    if (cleared > P.cleared) P.cleared = cleared; if (reached > P.best) P.best = reached;
  } else {
    const best = res.players.slice().sort((a, b) => b.score - a.score)[0];
    $('rTitle').textContent = best ? best.name + ' wins!' : 'Match over'; $('rSub').textContent = 'Battle results';
  }
  if (mine) { P.kills += Object.values(mine.kills).reduce((a, b) => a + b, 0); }
  save();
  let h = '<table class="res"><tr><th>Player</th>' + (res.mode !== 'campaign' ? '<th>Wins</th>' : '') + '<th>Tanks destroyed</th></tr>';
  for (const p of res.players) {
    if (p.bot && res.mode === 'campaign') continue;
    const total = Object.values(p.kills).reduce((a, b) => a + b, 0);
    h += `<tr><td><span style="color:${p.color};font-weight:bold">&#x25CF;</span> ${esc(p.name)}</td>` + (res.mode !== 'campaign' ? `<td><b>${p.score}</b></td>` : '') + `<td><b>${total}</b><div class="icons" id="ic${p.id}"></div></td></tr>`;
  }
  h += '</table>';
  $('rBody').innerHTML = h;
  for (const p of res.players) {
    const box = $('ic' + p.id); if (!box) continue;
    for (const [k, n] of Object.entries(p.kills)) { const s = document.createElement('span'); const d = TYPES[k]; s.appendChild(tankIcon(k, 22, k === 'player' || k === 'bot' ? '#94a3b8' : d.color)); s.appendChild(document.createTextNode('x' + n)); box.appendChild(s); }
  }
  $('bAgain').textContent = mode === 'solo' ? 'Play again' : (isHost ? 'Back to the room' : 'Back to the room');
  show('sResults');
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------- screens ----------------
function show(id) { document.querySelectorAll('.scr').forEach(s => s.classList.toggle('on', s.id === id)); }
function hud(on) { $('hud').classList.toggle('on', on); $('mineB').style.display = on && !usingMouse && ('ontouchstart' in window) ? 'flex' : 'none'; }
let screenStack = [];
function go(id) { screenStack.push(document.querySelector('.scr.on') ? document.querySelector('.scr.on').id : null); show(id); }
document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => { const prev = screenStack.pop(); if (prev) show(prev); else show('sHome'); }));
function toast(m, ms) { const t = $('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(t._h); t._h = setTimeout(() => t.style.display = 'none', ms || 2600); }

function stageButtons(el, sel, onPick) {
  el.innerHTML = ''; const max = Math.min((window.RR_LEVELS || []).length, P.cleared + 1);
  for (let s = 1; s <= Math.max(1, max); s += 5) {
    const b = document.createElement('button'); b.className = 'btn small' + (s === sel ? ' yellow' : ''); b.textContent = s; b.onclick = () => onPick(s); el.appendChild(b);
  }
  if (max < 6) { const n = document.createElement('div'); n.className = 'note'; n.style.width = '100%'; n.textContent = 'Clear stage 5 to unlock a new starting point.'; el.appendChild(n); }
}
function seg(el, val, onPick) { el.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.v === String(val)); b.onclick = () => onPick(b.dataset.v); }); }

function homeInit() {
  $('name').value = P.name;
  const sw = $('swatches'); sw.innerHTML = '';
  for (const c of COLORS) { const d = document.createElement('div'); d.className = 'sw' + (c === P.color ? ' sel' : ''); d.style.background = c; d.onclick = () => { P.color = c; save(); homeInit(); }; sw.appendChild(d); }
  $('bestNote').textContent = P.best ? `Best: stage ${P.best} · ${P.kills} tanks destroyed all-time` : 'Tip: turn your phone sideways for a bigger battlefield.';
  const rc = (Q.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  if (rc.length === 4) { $('joinBanner').style.display = 'flex'; $('bJoinLink').textContent = 'Join room ' + rc; $('bJoinLink').onclick = () => { if (needName()) return; joinRoom(rc, false); }; }
}
function needName() {
  const n = $('name').value.trim(); if (!n) { $('name').focus(); toast('Type your name first!'); return true; }
  P.name = n.slice(0, 12); save(); return false;
}
$('name').addEventListener('change', () => { P.name = $('name').value.trim().slice(0, 12); save(); });
let soloStage = 1;
$('bSolo').onclick = () => { if (needName()) return; audio(); soloStage = Math.min(soloStage, P.cleared + 1); renderSolo(); go('sSolo'); };
function renderSolo() { stageButtons($('soloStages'), soloStage, s => { soloStage = s; renderSolo(); }); seg($('soloDiff'), P.diff, v => { P.diff = +v; save(); renderSolo(); }); }
$('bSoloGo').onclick = () => startSolo();
$('bFriends').onclick = () => { if (needName()) return; audio(); go('sFriends'); };
$('bHow').onclick = () => go('sHow'); $('bHow2').onclick = () => go('sHow');
$('bBook').onclick = () => { renderBook(); go('sBook'); };
$('bSet').onclick = () => { for (const [id, k] of [['oSnd', 'snd'], ['oMus', 'mus'], ['oGuide', 'guide'], ['oShake', 'shake'], ['oVib', 'vib']]) { $(id).checked = !!P[k]; $(id).onchange = () => { P[k] = $(id).checked ? 1 : 0; save(); }; } go('sSet'); };
function renderBook() {
  const el = $('bookList'); el.innerHTML = '';
  for (const k of RR.ENEMY_KEYS) {
    const d = TYPES[k], seen = P.seen[k]; const div = document.createElement('div'); div.className = 'bk';
    const ic = tankIcon(k, 64, seen ? d.color : '#cfcfcf'); ic.style.width = '64px'; ic.style.height = '64px'; div.appendChild(ic);
    div.insertAdjacentHTML('beforeend', seen ? `<b>${d.name}</b>${BOOK[k]}` : `<b>???</b>Not met yet`); el.appendChild(div);
  }
}

function startSolo() {
  if (!(window.RR_LEVELS || []).length) { toast('Levels did not load'); return; }
  mode = 'solo'; myPid = 1; overShown = false; paused = false;
  G = new Game({ mode: 'campaign', players: [{ id: 1, name: P.name || 'You', color: P.color }], stage: soloStage, easy: P.diff === 0 });
  G.uid0 = 0; drainEvents(); show(null); hud(true); music(true); wake(true);
}
function togglePause() {
  if (mode === 'menu' || mode === 'lobby' || mode === 'results' || overShown || $('sResults').classList.contains('on')) return;
  screenStack = [];
  const on =!$('sPause').classList.contains('on');
  if (on) { paused = true; $('pNote').textContent = mode === 'solo' ? '' : 'The game keeps going for everyone else!'; $('bInvite2').style.display = mode === 'solo' ? 'none' : ''; syncPauseBtns(); show('sPause'); }
  else { paused = false; show(null); }
}
function syncPauseBtns() { $('bSnd').textContent = 'Sound: ' + (P.snd ? 'on' : 'off'); $('bMus').textContent = 'Music: ' + (P.mus ? 'on' : 'off'); $('bGuide').textContent = 'Aim line: ' + (P.guide ? 'on' : 'off'); }
$('bSnd').onclick = () => { P.snd ^= 1; save(); syncPauseBtns(); };
$('bMus').onclick = () => { P.mus ^= 1; save(); syncPauseBtns(); };
$('bGuide').onclick = () => { P.guide ^= 1; save(); syncPauseBtns(); };
$('bResume').onclick = () => togglePause();
$('bQuit').onclick = () => { quitGame(); };
function quitGame() {
  screenStack = [];
  paused = false; music(false); wake(false); hud(false);
  if (mode === 'solo') { G = null; V = null; mode = 'menu'; staticKey = ''; homeInit(); show('sHome'); }
  else if (mode === 'host') { G = null; V = null; netSend({ t: 'lobbyback' }); netSend({ t: 'status', status: 'lobby' }); mode = 'lobby'; staticKey = ''; showLobby(); }
  else { leaveRoom(); }
}
$('bAgain').onclick = () => {
  if (mode === 'solo') { startSolo(); }
  else { if (mode === 'host') netSend({ t: 'lobbyback' }); G = null; V = null; staticKey = ''; mode = 'lobby'; showLobby(); }
};
$('bHome').onclick = () => { if (net) leaveRoom(); else { mode = 'menu'; G = null; V = null; staticKey = ''; homeInit(); show('sHome'); } };
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'solo' && !paused) togglePause(); if (document.hidden) music(false); else if ((mode === 'solo' || mode === 'host' || mode === 'guest') && G || mode === 'guest') music(true); });
let wl = null;
async function wake(on) { try { if (on && navigator.wakeLock && !wl) wl = await navigator.wakeLock.request('screen'); if (!on && wl) { wl.release(); wl = null; } } catch (e) { } }

// ---------------- rooms (online) ----------------
let net = null, isHost = false, roomCode = '', roster = [], hostId = 0, roomStatus = 'lobby', reconnectT = null, wantRoom = false;
let cfg = { mode: 'campaign', stage: 1, diff: 1, ff: false, bots: 1, toWin: 5, teams: false };
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode() { let s = ''; for (let i = 0; i < 4; i++) s += LETTERS[(Math.random() * LETTERS.length) | 0]; return s; }
$('bCreate').onclick = () => { joinRoom(newCode(), true); };
$('bJoin').onclick = () => { const c = $('codeIn').value.toUpperCase().replace(/[^A-Z]/g, ''); if (c.length !== 4) { toast('Room codes are 4 letters'); return; } joinRoom(c, false); };
$('codeIn').addEventListener('keydown', e => { if (e.key === 'Enter') $('bJoin').click(); });
function netSend(o) { if (net && net.readyState === 1) net.send(typeof o === 'string' ? o : JSON.stringify(o)); }
function joinRoom(code, create, attempt) {
  attempt = attempt || 0; roomCode = code; wantRoom = true;
  if (net) { try { net.onclose = null; net.close(); } catch (e) { } }
  const ws = new WebSocket(SERVER.replace(/\/$/, '') + '/ws?room=' + code + (create ? '&create=1' : '')); net = ws;
  if (!attempt) toast(create ? 'Making room...' : 'Joining ' + code + '...', 1500);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', key: P.key, name: P.name || 'Player', color: P.color }));
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (er) { return; } onNet(m, create); };
  ws.onclose = () => {
    if (net !== ws) return; net = null;
    if (!wantRoom) return;
    if (attempt < 8) { toast('Reconnecting...', 1500); reconnectT = setTimeout(() => joinRoom(roomCode, false, attempt + 1), 800 + attempt * 600); }
    else { toast('Lost the connection to the room.'); leaveRoom(); }
  };
}
function onNet(m, create) {
  if (m.t === 'err') {
    if (m.m === 'taken') { joinRoom(newCode(), true); return; }
    const inGame = mode !== 'menu'; leaveRoom(); toast(m.m, 4000); if (!inGame) show('sFriends'); return;
  }
  if (m.t === 'welcome') {
    myPid = m.id; const was = isHost; isHost = !!m.host; roomCode = m.code; P.color = m.color || P.color;
    if (was !== isHost && (mode === 'host' || mode === 'guest')) { // role changed mid-game: back to the lobby, no ghost games
      G = null; V = null; staticKey = ''; mode = 'lobby'; hud(false); music(false); wake(false);
      if (!m.promoted) toast('You were away too long, so the game moved on. Back in the room.', 4000);
    }
    history.replaceState(null, '', location.pathname + '?room=' + roomCode + (Q.get('server') ? '&server=' + encodeURIComponent(Q.get('server')) : ''));
    if (m.promoted) { toast('The host left. You are the host now!', 4000); if (mode === 'guest') { mode = 'lobby'; V = null; hud(false); music(false); } }
    if (mode === 'menu' || mode === 'lobby' || (m.promoted)) { mode = mode === 'host' ? 'host' : 'lobby'; showLobby(); }
    if (isHost && mode === 'host' && G) { /* reconnected host: resend state */ netSend(G.stageInfo()); }
    return;
  }
  if (m.t === 'roster') {
    const oldHost = hostId; roster = m.players; hostId = m.hostId; roomStatus = m.status;
    if (mode === 'guest' && oldHost && hostId !== oldHost) { mode = 'lobby'; V = null; staticKey = ''; hud(false); music(false); toast('The host left. Back to the room.', 3500); }
    if (isHost) netSend({ t: 'cfg', cfg });
    if (mode === 'lobby') showLobby();
    if (isHost && G) { for (const p of roster) if (p.on && !G.players.has(p.id)) G.addPlayer({ id: p.id, name: p.name, color: p.color }); }
    return;
  }
  if (isHost) {
    const live = G && G.phase !== 'over' && G.phase !== 'won';
    if (m.t === 'g') { if (G && m.m.t === 'in') G.input(m.from, m.m); else if (m.m.t === 'hello' && live) sendLate(m.from); return; }
    if (m.t === 'joined') { if (live) { const p = roster.find(q => q.id === m.id); G.addPlayer({ id: m.id, name: p ? p.name : 'Player', color: p ? p.color : '#888' }); sendLate(m.id); } return; }
    if (m.t === 'left') { if (G) { if (m.soft) { const p = G.players.get(m.id); if (p) { p.in.mx = 0; p.in.my = 0; p.in.fire = 0; p.in.mine = 0; } } else G.removePlayer(m.id); } return; }
    return;
  }
  // guest
  if (m.t === 'cfg') { cfg = m.cfg; if (mode === 'lobby') showLobby(); return; }
  if (m.t === 'start') { if (mode !== 'guest') startGuest(); return; }
  if (m.t === 'stage') { if (mode !== 'guest') startGuest(true); setStageMeta(m); guestG = Uint8Array.from(m.g, ch => +ch); snaps = []; staticKey = ''; return; }
  if (m.t === 's') { if (mode !== 'guest') return; lastSnapAt = performance.now(); m.rt = performance.now(); snaps.push(m); if (snaps.length > 8) snaps.shift(); for (const e of m.ev) guestEvent(e); return; }
  if (m.t === 'end') { if (mode === 'guest') { overShown = true; mode = 'results'; setTimeout(() => showResults(m.res), 900); } return; }
  if (m.t === 'lobbyback') { if (mode === 'guest') { mode = 'lobby'; V = null; hud(false); music(false); toast('The host ended the game.'); showLobby(); } return; }
}
function sendLate(id) { netSend({ to: id, m: { t: 'start' } }); netSend({ to: id, m: G.stageInfo() }); }
function leaveRoom() {
  screenStack = [];
  wantRoom = false; clearTimeout(reconnectT); if (net) { try { net.onclose = null; net.close(); } catch (e) { } } net = null; isHost = false;
  mode = 'menu'; G = null; V = null; staticKey = ''; hud(false); music(false); wake(false);
  history.replaceState(null, '', location.pathname + (Q.get('server') ? '?server=' + encodeURIComponent(Q.get('server')) : '')); Q.delete('room');
  $('joinBanner').style.display = 'none'; homeInit(); show('sHome');
}
$('bLeave').onclick = () => leaveRoom();
function inviteUrl() { return location.origin + location.pathname + '?room=' + roomCode + (Q.get('server') ? '&server=' + encodeURIComponent(Q.get('server')) : ''); }
async function invite() {
  const url = inviteUrl(), text = `Come play Ricochet Rumble with me! Room ${roomCode}`;
  if (navigator.share) { try { await navigator.share({ title: 'Ricochet Rumble', text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  copyLink();
}
async function copyLink() { const url = inviteUrl(); try { await navigator.clipboard.writeText(url); toast('Link copied! Paste it in a text.'); } catch (e) { prompt('Copy this link:', url); } }
$('bInvite').onclick = invite; $('bInvite2').onclick = invite; $('bCopy').onclick = copyLink;
function showLobby() {
  if (mode !== 'lobby') return;
  hud(false); show('sLobby'); $('lCode').textContent = roomCode;
  const pl = $('lPlayers'); pl.innerHTML = '';
  for (const p of roster) pl.insertAdjacentHTML('beforeend', `<div class="pl"><div class="dot" style="background:${p.color}"></div>${esc(p.name)}${p.id === myPid ? ' (you)' : ''}<span class="tag">${p.id === hostId ? 'host' : ''}${p.on ? '' : ' · reconnecting'}</span></div>`);
  if (roster.length < 2) pl.insertAdjacentHTML('beforeend', '<div class="note">Waiting for friends... send them the invite!</div>');
  $('hostCfg').style.display = isHost ? '' : 'none'; $('guestNote').style.display = isHost ? 'none' : '';
  if (roomStatus === 'play' && !isHost) $('guestNote').textContent = 'Game in progress, you will jump in next stage...'; else $('guestNote').textContent = 'Waiting for the host to start...';
  if (isHost) {
    seg($('cMode'), cfg.mode, v => { cfg.mode = v; pushCfg(); });
    $('cfgCamp').style.display = cfg.mode === 'campaign' ? '' : 'none'; $('cfgVs').style.display = cfg.mode === 'versus' ? '' : 'none';
    stageButtons($('lobStages'), cfg.stage, s => { cfg.stage = s; pushCfg(); });
    seg($('cDiff'), cfg.diff, v => { cfg.diff = +v; pushCfg(); });
    seg($('cBots'), cfg.bots, v => { cfg.bots = +v; pushCfg(); });
    seg($('cWin'), cfg.toWin, v => { cfg.toWin = +v; pushCfg(); });
    $('cTeams').checked = cfg.teams; $('cTeams').onchange = () => { cfg.teams = $('cTeams').checked; pushCfg(); };
    $('cFF').checked = cfg.ff; $('cFF').onchange = () => { cfg.ff = $('cFF').checked; pushCfg(); };
    const humans = roster.filter(p => p.on).length;
    $('bStart').disabled = cfg.mode === 'versus' && humans + cfg.bots < 2;
    $('lCfgNote').textContent = cfg.mode === 'versus' && humans + cfg.bots < 2 ? 'Battle needs 2 tanks: add a bot or invite a friend.' : '';
  } else {
    $('lCfgNote').textContent = cfg.mode === 'campaign' ? `Team up vs tanks · start stage ${cfg.stage} · ${cfg.diff ? 'Normal' : 'Kid (easy)'}` : `Battle · ${cfg.bots} bots · first to ${cfg.toWin}${cfg.teams ? ' · teams' : ''}`;
  }
}
function pushCfg() { netSend({ t: 'cfg', cfg }); showLobby(); }
$('bStart').onclick = () => {
  if (!isHost) return; audio();
  const players = roster.filter(p => p.on).map(p => ({ id: p.id, name: p.name, color: p.color }));
  G = new Game({ mode: cfg.mode, players, stage: cfg.stage, easy: cfg.mode === 'campaign' && !cfg.diff, ff: cfg.ff, bots: cfg.mode === 'versus' ? cfg.bots : 0, toWin: cfg.toWin, teams: cfg.teams });
  G.uid0 = 0; mode = 'host'; overShown = false; paused = false; pendingEv = [];
  netSend({ t: 'status', status: 'play' }); netSend({ t: 'start' });
  drainEvents(); show(null); hud(true); music(true); wake(true);
};

// guest side
let snaps = [], guestG = null, lastSnapAt = 0, lastInSent = 0, lastInStr = '';
// the host sends 'start' + 'stage' at game start; a guest who reconnects or joins late says hello to get them
function startGuest(haveStage) { if (!haveStage) guestG = null; mode = 'guest'; overShown = false; paused = false; snaps = []; show(null); hud(true); music(true); wake(true); lastSnapAt = performance.now(); if (!haveStage) setTimeout(() => { if (mode === 'guest' && !guestG) netSend({ t: 'hello' }); }, 700); }
function guestEvent(e) {
  if (e[0] === 'w') { if (guestG) guestG[e[1]] = 0; staticKey = ''; addFx(e); return; }
  if (['go', 'clear', 'fail', 'life', 'round', 'won', 'over', 'msg'].includes(e[0])) { phaseSound(e); return; }
  if (e[0] === 'stage') return;
  addFx(e);
}
let guestVer = 0;
function guestView(now) {
  if (!snaps.length || !guestG) return V && V.g ? V : null;
  const rt = now - 110; // render 110 ms in the past for smooth motion
  let a = snaps[0], b = snaps[snaps.length - 1];
  for (let i = snaps.length - 1; i > 0; i--) if (snaps[i - 1].rt <= rt) { a = snaps[i - 1]; b = snaps[i]; break; }
  const span = Math.max(1, b.rt - a.rt), f = Math.max(0, Math.min(1, (rt - a.rt) / span));
  const lerp = (x, y) => x + (y - x) * f, lerpA = (x, y) => x + angDiff(y, x) * f;
  const am = new Map(a.tk.map(t => [t[0], t]));
  const tanks = b.tk.map(t => { const o = am.get(t[0]) || t; return { id: t[0], x: lerp(o[1], t[1]), y: lerp(o[2], t[2]), body: lerpA(o[3], t[3]), turret: lerpA(o[4], t[4]), alive: !!(t[5] & 1), flash: !!(t[5] & 2), seen: !!(t[5] & 4), moving: !!(t[5] & 8) }; });
  const ab = new Map(a.bl.map(q => [q[0], q]));
  const bullets = b.bl.map(q => { const o = ab.get(q[0]); return o ? { id: q[0], x: lerp(o[1], q[1]), y: lerp(o[2], q[2]), fast: q[3] } : { id: q[0], x: q[1], y: q[2], fast: q[3] }; });
  const mines = b.mn.map(q => ({ id: q[0], x: q[1], y: q[2], t: q[3] }));
  guestVer = b.v;
  const v = { g: guestG, ph: b.ph, pt: b.pt, st: b.st, lv: b.lv, mode: stageMeta.mode || 'campaign', ver: b.v + '|' + guestG.reduce((s, x, i) => s + (x ? i : 0), 0), tanks, bullets, mines, sc: b.sc, info: stageMeta.info };
  // keep mine beep memory across frames
  if (V && V.mines) { const old = new Map(V.mines.map(m => [m.id, m])); for (const m of v.mines) { const o = old.get(m.id); if (o) m._b = o._b; } }
  return v;
}
function sendGuestInput(now) {
  if (!net) return; const s = JSON.stringify({ t: 'in', mx: +inp.mx.toFixed(2), my: +inp.my.toFixed(2), a: +inp.a.toFixed(3), f: inp.f, m: inp.m });
  if (s !== lastInStr ? now - lastInSent > 33 : now - lastInSent > 250) { netSend(s); lastInSent = now; lastInStr = s; }
}

// keep mine-beep memory in host/solo too
const _vfg = viewFromGame;

// ---------------- boot ----------------
layout(); homeInit(); show('sHome');
requestAnimationFrame(t => { lastFrame = t; requestAnimationFrame(frame); });
function appIcon(size) { // used once to render icon-192/512.png
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'), k = size / 192;
  x.fillStyle = '#fdfaf1'; x.fillRect(0, 0, size, size); x.strokeStyle = '#d4e3f6'; x.lineWidth = 1.5 * k;
  for (let i = 0; i <= 12; i++) { x.beginPath(); x.moveTo(i * 16 * k, 0); x.lineTo(i * 16 * k, size); x.stroke(); x.beginPath(); x.moveTo(0, i * 16 * k); x.lineTo(size, i * 16 * k); x.stroke(); }
  x.fillStyle = '#7d8aa8'; x.strokeStyle = INK; x.lineWidth = 4 * k; x.fillRect(118 * k, 14 * k, 60 * k, 26 * k); x.strokeRect(118 * k, 14 * k, 60 * k, 26 * k);
  x.setLineDash([9 * k, 8 * k]); x.lineWidth = 5 * k; x.beginPath(); x.moveTo(92 * k, 104 * k); x.lineTo(140 * k, 44 * k); x.lineTo(178 * k, 120 * k); x.stroke(); x.setLineDash([]);
  x.fillStyle = '#fff'; x.beginPath(); x.ellipse(178 * k, 120 * k, 9 * k, 6 * k, 1.1, 0, TAU); x.fill(); x.lineWidth = 3 * k; x.stroke();
  const sv = S; S = 120 * k; drawTank(x, 70 * k, 124 * k, -0.25, -0.9, 0.42, '#3b82f6', {}); S = sv;
  return c.toDataURL('image/png');
}
window.__rr = { appIcon, get G() { return G; }, get V() { return V; }, get mode() { return mode; }, inp, P, get myPid() { return myPid; }, get roster() { return roster; }, start: startSolo };
})();
