// Lumen Hedge — a lantern-lit maze explorer.
// Find every moon shard hidden in the dead-ends, then escape through the
// gate before your lantern burns low. The map on the right fills in as you
// walk; every run is timed and every step is counted.

import { LEVELS, generateMaze, findPath, formatTime, mulberry32 } from './maze.js';
import { playStep, playBump, playShard, playGateOpen, playWin, playClick, setMuted, isMuted } from './audio.js';

const W = 1280, H = 480, FIELD_W = 884, CELL = 46;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = Number(params.get('seed') || 7);

const state = {
  screen: 'title', level: 0, maze: null, player: { x: 1, y: 1 },
  px: 1, py: 1, facing: 1, steps: 0, time: 0, shardsGot: 0,
  explored: new Set(), hintPath: [], hintUntil: 0, hints: 0,
  particles: [], message: '', messageUntil: 0, startedAt: 0,
  totalTime: 0, totalSteps: 0, best: null, shake: 0,
};
try { state.best = JSON.parse(localStorage.getItem('lumen-hedge-best') || 'null'); } catch { state.best = null; }

function key(x, y) { return x + ',' + y; }
function hash2(x, y) { let n = (x * 374761393 + y * 668265263) ^ 0x5bf03635; n = (n ^ (n >> 13)) * 1274126177; return ((n ^ (n >> 16)) >>> 0) / 4294967295; }

function loadLevel(level, seed = SEED + level * 101) {
  state.level = level;
  state.maze = generateMaze(level, seed);
  state.player = { ...state.maze.start };
  state.px = state.player.x; state.py = state.player.y;
  state.steps = 0; state.time = 0; state.shardsGot = 0; state.hints = 0;
  state.explored = new Set(); state.hintPath = []; state.particles = [];
  reveal(state.player.x, state.player.y);
}

function reveal(cx, cy) {
  const { cols, rows } = state.maze;
  for (let y = cy - 3; y <= cy + 3; y++) for (let x = cx - 3; x <= cx + 3; x++) {
    if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
    if (Math.hypot(x - cx, y - cy) <= 3.4) state.explored.add(key(x, y));
  }
}

function gateOpen() { return state.shardsGot >= state.maze.shards.length; }

function burst(x, y, color, n = 22) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 2.4;
    state.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.7, life: 1, color, r: 1.5 + Math.random() * 2.6 });
  }
}

function say(text, seconds = 2.6) { state.message = text; state.messageUntil = performance.now() / 1000 + seconds; }

function tryMove(dx, dy) {
  if (state.screen !== 'play') return;
  const nx = state.player.x + dx, ny = state.player.y + dy;
  if (dx) state.facing = dx;
  if (state.maze.wall[ny]?.[nx]) { playBump(); state.shake = 3; return; }
  state.player = { x: nx, y: ny };
  state.steps++;
  reveal(nx, ny);
  playStep();
  const shard = state.maze.shards.find((s) => !s.taken && s.x === nx && s.y === ny);
  if (shard) {
    shard.taken = true; state.shardsGot++;
    burst(nx, ny, '#7df9ff', 30); playShard(state.shardsGot);
    if (gateOpen()) { say('The gate is open — run for the golden arch!'); playGateOpen(); }
    else say('Moon shard ' + state.shardsGot + ' of ' + state.maze.shards.length + ' — the hedge hums.');
  }
  if (nx === state.maze.exit.x && ny === state.maze.exit.y) {
    if (gateOpen()) finishLevel();
    else { say('Sealed. The gate wants ' + (state.maze.shards.length - state.shardsGot) + ' more shard(s).'); playBump(); }
  }
}

function starsFor() {
  const par = state.maze.cols * state.maze.rows * 0.55;
  if (state.steps <= par && state.hints === 0) return 3;
  if (state.steps <= par * 1.7) return 2;
  return 1;
}

function finishLevel() {
  state.screen = 'win';
  state.totalTime += state.time; state.totalSteps += state.steps;
  burst(state.player.x, state.player.y, '#ffd76a', 60);
  playWin();
  const record = { level: state.level, time: Math.round(state.time), steps: state.steps };
  if (!state.best || state.level > state.best.level || (state.level === state.best.level && state.time < state.best.time)) {
    state.best = record;
    try { localStorage.setItem('lumen-hedge-best', JSON.stringify(record)); } catch { /* private mode */ }
  }
}

function useHint() {
  if (state.screen !== 'play') return;
  const targets = gateOpen() ? [state.maze.exit] : state.maze.shards.filter((s) => !s.taken);
  let best = null;
  for (const t of targets) {
    const path = findPath(state.maze, state.player, t);
    if (path.length && (!best || path.length < best.length)) best = path;
  }
  if (best) {
    state.hintPath = best.slice(1, 14);
    state.hintUntil = performance.now() / 1000 + 3.2;
    state.hints++; state.time += 5;
    say('A spark shows the way (+5s).');
    playClick();
  }
}

// ---------- drawing ----------

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function camera() {
  const viewCols = FIELD_W / CELL, viewRows = H / CELL;
  const cx = Math.max(0, Math.min(state.maze.cols - viewCols, state.px + 0.5 - viewCols / 2));
  const cy = Math.max(0, Math.min(state.maze.rows - viewRows, state.py + 0.5 - viewRows / 2));
  return { cx: Math.max(0, cx), cy: Math.max(0, cy) };
}

function drawField(t) {
  const { maze } = state;
  const hue = maze.recipe.hue;
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, `hsl(${hue} 45% 9%)`); bg.addColorStop(1, `hsl(${hue} 55% 5%)`);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, FIELD_W, H);
  const { cx, cy } = camera();
  const shakeX = state.shake ? (Math.random() - 0.5) * state.shake : 0;
  const ox = -cx * CELL + shakeX, oy = -cy * CELL;
  const x0 = Math.max(0, Math.floor(cx) - 1), x1 = Math.min(maze.cols - 1, Math.ceil(cx + FIELD_W / CELL) + 1);
  const y0 = Math.max(0, Math.floor(cy) - 1), y1 = Math.min(maze.rows - 1, Math.ceil(cy + H / CELL) + 1);

  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const sx = ox + x * CELL, sy = oy + y * CELL;
    const seen = state.explored.has(key(x, y));
    if (!maze.wall[y][x]) {
      ctx.fillStyle = (x + y) % 2 ? `hsl(${hue} 32% ${seen ? 17 : 12}%)` : `hsl(${hue} 36% ${seen ? 20 : 14}%)`;
      ctx.fillRect(sx, sy, CELL, CELL);
      // stepping stones + tiny flowers on the path
      const h1 = hash2(x, y);
      ctx.fillStyle = 'rgba(255,255,240,0.10)';
      ctx.beginPath(); ctx.ellipse(sx + 10 + h1 * 26, sy + 12 + hash2(y, x) * 22, 7, 4.5, h1, 0, 7); ctx.fill();
      if (h1 > 0.82) {
        ctx.fillStyle = h1 > 0.91 ? '#ffb7d5' : '#ffe28a';
        for (let p = 0; p < 5; p++) {
          const a = p / 5 * Math.PI * 2;
          ctx.beginPath(); ctx.arc(sx + 23 + Math.cos(a) * 3.4, sy + 23 + Math.sin(a) * 3.4, 2.1, 0, 7); ctx.fill();
        }
      }
    }
  }
  // hint spark trail
  if (performance.now() / 1000 < state.hintUntil || SHOT) {
    state.hintPath.forEach((c, i) => {
      const pulse = 0.55 + 0.45 * Math.sin(t * 6 - i * 0.7);
      ctx.fillStyle = `rgba(255,214,106,${0.35 + pulse * 0.55})`;
      ctx.beginPath(); ctx.arc(ox + (c.x + 0.5) * CELL, oy + (c.y + 0.5) * CELL, 4.5, 0, 7); ctx.fill();
    });
  }
  drawGate(ox, oy, t);
  for (const s of maze.shards) if (!s.taken && state.explored.has(key(s.x, s.y))) drawShard(s, ox, oy, t);
  // hedge walls on top, with leafy speckles and a lit rim
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (!maze.wall[y][x]) continue;
    const sx = ox + x * CELL, sy = oy + y * CELL;
    const seen = state.explored.has(key(x, y));
    const g = ctx.createLinearGradient(sx, sy, sx, sy + CELL);
    g.addColorStop(0, `hsl(${hue} 52% ${seen ? 30 : 20}%)`);
    g.addColorStop(1, `hsl(${hue} 58% ${seen ? 17 : 11}%)`);
    ctx.fillStyle = g;
    roundRect(sx + 1.5, sy + 1.5, CELL - 3, CELL - 3, 11); ctx.fill();
    ctx.strokeStyle = `hsla(${hue} 80% 72% / ${seen ? 0.35 : 0.14})`;
    ctx.lineWidth = 1.4; ctx.stroke();
    for (let i = 0; i < 7; i++) {
      const lx = sx + 6 + hash2(x * 9 + i, y) * (CELL - 12);
      const ly = sy + 6 + hash2(x, y * 9 + i) * (CELL - 12);
      ctx.fillStyle = `hsla(${hue + 24} 75% ${seen ? 55 : 38}% / 0.55)`;
      ctx.beginPath(); ctx.ellipse(lx, ly, 3.6, 2.1, hash2(i, x + y) * 3, 0, 7); ctx.fill();
    }
    if (hash2(x * 3, y * 7) > 0.9) { // glow-berries
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath(); ctx.arc(sx + 12 + hash2(y, x) * 22, sy + 12 + hash2(x, y) * 22, 2.4, 0, 7); ctx.fill();
    }
  }
  drawPlayer(ox, oy, t);
  drawParticles(ox, oy);
  // lantern darkness: bright pool around the keeper, deep hedge-shadow beyond
  const px = ox + (state.px + 0.5) * CELL, py = oy + (state.py + 0.5) * CELL;
  const dark = ctx.createRadialGradient(px, py, 70, px, py, 430);
  dark.addColorStop(0, 'rgba(2,6,14,0)');
  dark.addColorStop(0.55, 'rgba(2,6,14,0.34)');
  dark.addColorStop(1, 'rgba(1,4,10,0.78)');
  ctx.fillStyle = dark; ctx.fillRect(0, 0, FIELD_W, H);
  // fireflies drifting in the dark
  const rand = mulberry32(SEED * 31 + state.level);
  for (let i = 0; i < 26; i++) {
    const fx = rand() * FIELD_W + Math.sin(t * 0.7 + i * 1.7) * 16;
    const fy = rand() * H + Math.cos(t * 0.55 + i * 2.3) * 12;
    const glow = 0.25 + 0.75 * Math.abs(Math.sin(t * 1.6 + i * 2.9));
    ctx.fillStyle = `rgba(255,232,150,${glow * 0.85})`;
    ctx.beginPath(); ctx.arc(fx, fy, 1.9, 0, 7); ctx.fill();
  }
}

function drawGate(ox, oy, t) {
  const { exit } = state.maze;
  const sx = ox + exit.x * CELL, sy = oy + exit.y * CELL;
  const open = gateOpen();
  const pulse = 0.6 + 0.4 * Math.sin(t * 3.2);
  const glow = ctx.createRadialGradient(sx + 23, sy + 23, 2, sx + 23, sy + 23, 58);
  glow.addColorStop(0, open ? `rgba(255,205,84,${0.55 * pulse})` : 'rgba(150,90,255,0.30)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow; ctx.fillRect(sx - 36, sy - 36, CELL + 72, CELL + 72);
  // stone arch
  ctx.fillStyle = open ? '#8a6a2f' : '#4b4460';
  roundRect(sx + 3, sy + 2, 9, CELL - 4, 4); ctx.fill();
  roundRect(sx + CELL - 12, sy + 2, 9, CELL - 4, 4); ctx.fill();
  ctx.beginPath(); ctx.arc(sx + 23, sy + 13, 17, Math.PI, 0); ctx.lineWidth = 8;
  ctx.strokeStyle = open ? '#c79a3d' : '#5d5478'; ctx.stroke();
  // swirling portal / sealed runes
  const portal = ctx.createLinearGradient(sx, sy, sx, sy + CELL);
  portal.addColorStop(0, open ? '#ffe9a8' : '#2a2145');
  portal.addColorStop(1, open ? '#ff9d3c' : '#17112b');
  ctx.fillStyle = portal;
  roundRect(sx + 12, sy + 10, CELL - 24, CELL - 12, 9); ctx.fill();
  ctx.fillStyle = open ? 'rgba(255,255,255,0.9)' : '#b79cff';
  ctx.font = 'bold 15px Georgia, serif'; ctx.textAlign = 'center';
  ctx.fillText(open ? 'EXIT' : '✦'.repeat(Math.max(1, state.maze.shards.length - state.shardsGot)), sx + 23, sy + 31);
}

function drawShard(s, ox, oy, t) {
  const cx = ox + (s.x + 0.5) * CELL, cy = oy + (s.y + 0.5) * CELL + Math.sin(t * 2.6 + s.x) * 3;
  const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, 30);
  glow.addColorStop(0, 'rgba(125,249,255,0.65)'); glow.addColorStop(1, 'rgba(125,249,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(cx - 30, cy - 30, 60, 60);
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.sin(t * 2 + s.y) * 0.35);
  ctx.fillStyle = '#aef7ff';
  ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(8, 0); ctx.lineTo(0, 13); ctx.lineTo(-8, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#2fb9d8';
  ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(8, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawPlayer(ox, oy, t) {
  const cx = ox + (state.px + 0.5) * CELL, cy = oy + (state.py + 0.5) * CELL;
  const bob = Math.sin(t * 7) * (Math.abs(state.px - state.player.x) + Math.abs(state.py - state.player.y) > 0.03 ? 1.6 : 0.5);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(cx, cy + 15, 13, 5, 0, 0, 7); ctx.fill();
  // cloak
  const cloak = ctx.createLinearGradient(cx, cy - 16, cx, cy + 16);
  cloak.addColorStop(0, '#ff8a5c'); cloak.addColorStop(1, '#c2432b');
  ctx.fillStyle = cloak;
  ctx.beginPath(); ctx.moveTo(cx, cy - 17 + bob);
  ctx.quadraticCurveTo(cx + 14, cy - 4 + bob, cx + 11, cy + 15);
  ctx.quadraticCurveTo(cx, cy + 19, cx - 11, cy + 15);
  ctx.quadraticCurveTo(cx - 14, cy - 4 + bob, cx, cy - 17 + bob); ctx.fill();
  // hood + face
  ctx.fillStyle = '#ffe3c2';
  ctx.beginPath(); ctx.arc(cx + state.facing * 2, cy - 8 + bob, 7.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#5b2d1e';
  ctx.beginPath(); ctx.arc(cx + state.facing * 4.5 - 2.6, cy - 9 + bob, 1.5, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + state.facing * 4.5 + 2.6, cy - 9 + bob, 1.5, 0, 7); ctx.fill();
  ctx.strokeStyle = '#7a3b1d'; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.arc(cx, cy - 9 + bob, 9.5, Math.PI * 0.95, Math.PI * 2.05); ctx.stroke();
  // lantern on a stick, swinging with the walk
  const lx = cx + state.facing * 17, ly = cy + 3 + Math.sin(t * 7) * 2 + bob;
  ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(cx + state.facing * 7, cy - 2 + bob); ctx.lineTo(lx, ly - 9); ctx.stroke();
  const lamp = ctx.createRadialGradient(lx, ly, 1, lx, ly, 34);
  lamp.addColorStop(0, 'rgba(255,214,106,0.85)'); lamp.addColorStop(1, 'rgba(255,160,60,0)');
  ctx.fillStyle = lamp; ctx.fillRect(lx - 34, ly - 34, 68, 68);
  ctx.fillStyle = '#3d2c17'; roundRect(lx - 5.5, ly - 8, 11, 15, 3); ctx.fill();
  ctx.fillStyle = '#ffd76a'; roundRect(lx - 3.5, ly - 5.5, 7, 10, 2); ctx.fill();
}

function drawParticles(ox, oy) {
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(ox + (p.x + 0.5) * CELL, oy + (p.y + 0.5) * CELL, p.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

const buttons = [];
function drawButton(x, y, w, h, label, action, primary = false) {
  buttons.push({ x, y, w, h, action });
  const g = ctx.createLinearGradient(x, y, x, y + h);
  if (primary) { g.addColorStop(0, '#ffd76a'); g.addColorStop(1, '#f39c2c'); }
  else { g.addColorStop(0, 'rgba(255,255,255,0.14)'); g.addColorStop(1, 'rgba(255,255,255,0.05)'); }
  ctx.fillStyle = g; roundRect(x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = primary ? '#ffe9a8' : 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.fillStyle = primary ? '#4a2c05' : '#eaf6ee';
  ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 5.5);
}

function drawPanel(t) {
  const x = FIELD_W;
  const g = ctx.createLinearGradient(x, 0, W, H);
  g.addColorStop(0, '#12271d'); g.addColorStop(1, '#0a1712');
  ctx.fillStyle = g; ctx.fillRect(x, 0, W - x, H);
  ctx.fillStyle = 'rgba(255,215,106,0.5)'; ctx.fillRect(x, 0, 2, H);
  const px = x + 22;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd76a'; ctx.font = 'bold 25px Georgia, serif';
  ctx.fillText('LUMEN HEDGE', px, 38);
  ctx.fillStyle = '#9fd8b4'; ctx.font = '600 13.5px system-ui, sans-serif';
  ctx.fillText('Level ' + (state.level + 1) + ' · ' + state.maze.recipe.name + ' · ' + state.maze.cols + '×' + state.maze.rows, px, 60);

  // run counters: time, steps, shards
  const stat = (sx, label, value, color) => {
    ctx.fillStyle = 'rgba(255,255,255,0.06)'; roundRect(sx, 74, 104, 56, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.stroke();
    ctx.fillStyle = '#8fb8a0'; ctx.font = 'bold 10.5px system-ui, sans-serif'; ctx.fillText(label, sx + 12, 93);
    ctx.fillStyle = color; ctx.font = 'bold 24px system-ui, sans-serif'; ctx.fillText(value, sx + 12, 121);
  };
  stat(px, '⏱ TIME', formatTime(state.time), '#ffffff');
  stat(px + 114, '👣 STEPS', String(state.steps), '#ffffff');
  stat(px + 228, '◆ SHARDS', state.shardsGot + '/' + state.maze.shards.length, '#7df9ff');

  // minimap — fills in as you explore
  const mapY = 146, mapW = W - x - 44, mapH = 196;
  ctx.fillStyle = '#8fb8a0'; ctx.font = 'bold 11px system-ui, sans-serif';
  const total = state.maze.cols * state.maze.rows;
  const pct = Math.round(state.explored.size / total * 100);
  ctx.fillText('MAP — FILLS AS YOU WALK', px, mapY - 8);
  ctx.textAlign = 'right'; ctx.fillStyle = '#ffd76a';
  ctx.fillText(pct + '% charted', px + mapW, mapY - 8); ctx.textAlign = 'left';
  ctx.fillStyle = '#06110c'; roundRect(px, mapY, mapW, mapH, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,106,0.35)'; ctx.stroke();
  const cw = mapW / state.maze.cols, ch = mapH / state.maze.rows;
  for (let yy = 0; yy < state.maze.rows; yy++) for (let xx = 0; xx < state.maze.cols; xx++) {
    if (!state.explored.has(key(xx, yy))) continue;
    ctx.fillStyle = state.maze.wall[yy][xx] ? '#2e7d4f' : '#cfe8c9';
    ctx.fillRect(px + xx * cw + 0.5, mapY + yy * ch + 0.5, cw - 1, ch - 1);
  }
  for (const s of state.maze.shards) {
    if (s.taken || !state.explored.has(key(s.x, s.y))) continue;
    ctx.fillStyle = '#35d5f2';
    ctx.beginPath(); ctx.arc(px + (s.x + 0.5) * cw, mapY + (s.y + 0.5) * ch, 3.4, 0, 7); ctx.fill();
  }
  // the gate is always marked — the way out is worth finding
  const ex = px + (state.maze.exit.x + 0.5) * cw, ey = mapY + (state.maze.exit.y + 0.5) * ch;
  ctx.fillStyle = gateOpen() ? '#ffd76a' : '#b79cff';
  ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('⚑', ex, ey + 5);
  const pulse = 3 + Math.sin(t * 5) * 1.1;
  ctx.fillStyle = '#ff8a5c';
  ctx.beginPath(); ctx.arc(px + (state.px + 0.5) * cw, mapY + (state.py + 0.5) * ch, pulse + 1.6, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(px + (state.px + 0.5) * cw, mapY + (state.py + 0.5) * ch, 2.2, 0, 7); ctx.fill();
  ctx.textAlign = 'left';
  // charted bar
  ctx.fillStyle = 'rgba(255,255,255,0.10)'; roundRect(px, mapY + mapH + 10, mapW, 8, 4); ctx.fill();
  ctx.fillStyle = '#ffd76a'; roundRect(px, mapY + mapH + 10, mapW * pct / 100, 8, 4); ctx.fill();

  ctx.fillStyle = gateOpen() ? '#ffd76a' : '#c9b8ff';
  ctx.font = 'bold 14.5px system-ui, sans-serif';
  ctx.fillText(gateOpen() ? '⚑ Gate open — escape!' : '⚑ Gate sealed · ' + (state.maze.shards.length - state.shardsGot) + ' shard(s) to find', px, mapY + mapH + 42);
  ctx.fillStyle = '#9fd8b4'; ctx.font = '13px system-ui, sans-serif';
  ctx.fillText('WASD / arrows / click · H hint (+5s) · R restart', px, mapY + mapH + 64);
  if (state.best) ctx.fillText('Best: level ' + (state.best.level + 1) + ' in ' + formatTime(state.best.time) + ' · ' + state.best.steps + ' steps', px, mapY + mapH + 84);
}

function drawOverlay(t) {
  if (state.screen === 'title') {
    ctx.fillStyle = 'rgba(4,12,9,0.55)'; ctx.fillRect(0, 0, FIELD_W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd76a'; ctx.font = 'bold 64px Georgia, serif';
    ctx.shadowColor = 'rgba(255,180,60,0.65)'; ctx.shadowBlur = 26;
    ctx.fillText('LUMEN HEDGE', FIELD_W / 2, 128);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#eaf6ee'; ctx.font = 'italic 19px Georgia, serif';
    ctx.fillText('A lantern, a living maze, and the way out is worth finding.', FIELD_W / 2, 162);
    const cards = [
      ['◆', 'Gather shards', 'hidden in dead-ends'],
      ['🗺', 'Chart the map', 'it fills as you walk'],
      ['⚑', 'Escape the gate', 'timed · steps counted'],
    ];
    cards.forEach(([icon, head, sub], i) => {
      const cx = FIELD_W / 2 - 252 + i * 176;
      ctx.fillStyle = 'rgba(10,26,18,0.88)'; roundRect(cx - 80, 196, 160, 104, 14); ctx.fill();
      ctx.strokeStyle = 'rgba(255,215,106,0.45)'; ctx.stroke();
      ctx.fillStyle = '#7df9ff'; ctx.font = '30px system-ui, sans-serif'; ctx.fillText(icon, cx, 238);
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 15.5px system-ui, sans-serif'; ctx.fillText(head, cx, 266);
      ctx.fillStyle = '#9fd8b4'; ctx.font = '12.5px system-ui, sans-serif'; ctx.fillText(sub, cx, 286);
    });
    drawButton(FIELD_W / 2 - 110, 330, 220, 52, '▶  ENTER THE HEDGE', 'start', true);
    ctx.fillStyle = '#cfe8c9'; ctx.font = '14px system-ui, sans-serif';
    ctx.fillText('WASD / arrow keys / click to walk · H for a hint spark · M mute', FIELD_W / 2, 424);
  }
  if (state.screen === 'win') {
    ctx.fillStyle = 'rgba(4,12,9,0.62)'; ctx.fillRect(0, 0, FIELD_W, H);
    const bw = 470, bx = FIELD_W / 2 - bw / 2, by = 48;
    ctx.fillStyle = 'rgba(12,30,20,0.96)'; roundRect(bx, by, bw, 384, 18); ctx.fill();
    ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd76a'; ctx.font = 'bold 40px Georgia, serif';
    ctx.fillText('YOU ESCAPED!', FIELD_W / 2, by + 58);
    ctx.fillStyle = '#9fd8b4'; ctx.font = 'italic 16px Georgia, serif';
    ctx.fillText(state.maze.recipe.name + ' · level ' + (state.level + 1) + ' complete', FIELD_W / 2, by + 86);
    const stars = starsFor();
    ctx.font = '44px system-ui, sans-serif';
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < stars ? '#ffd76a' : 'rgba(255,255,255,0.18)';
      ctx.fillText('★', FIELD_W / 2 - 56 + i * 56, by + 140);
    }
    const rows = [
      ['⏱ Time', formatTime(state.time)], ['👣 Steps', String(state.steps)],
      ['◆ Shards', state.shardsGot + ' / ' + state.maze.shards.length],
      ['🗺 Map charted', Math.round(state.explored.size / (state.maze.cols * state.maze.rows) * 100) + '%'],
      ['✨ Hints used', String(state.hints)],
    ];
    rows.forEach(([label, value], i) => {
      const ry = by + 176 + i * 30;
      ctx.textAlign = 'left'; ctx.fillStyle = '#9fd8b4'; ctx.font = '15px system-ui, sans-serif';
      ctx.fillText(label, bx + 70, ry);
      ctx.textAlign = 'right'; ctx.fillStyle = '#ffffff'; ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillText(value, bx + bw - 70, ry);
    });
    ctx.textAlign = 'center';
    const last = state.level >= LEVELS.length - 1;
    drawButton(FIELD_W / 2 - 120, by + 322, 240, 48, last ? '↻  NEW RUN (BIGGER)' : '▶  NEXT HEDGE — LEVEL ' + (state.level + 2), 'next', true);
  }
  if (state.message && performance.now() / 1000 < state.messageUntil) {
    ctx.font = 'bold 16px system-ui, sans-serif';
    const w = ctx.measureText(state.message).width + 36;
    ctx.fillStyle = 'rgba(8,20,14,0.92)'; roundRect(FIELD_W / 2 - w / 2, 16, w, 38, 19); ctx.fill();
    ctx.strokeStyle = 'rgba(255,215,106,0.6)'; ctx.stroke();
    ctx.fillStyle = '#ffe9a8'; ctx.textAlign = 'center';
    ctx.fillText(state.message, FIELD_W / 2, 40);
  }
}

function draw(t) {
  buttons.length = 0;
  drawField(t);
  drawPanel(t);
  drawOverlay(t);
  if (state.screen === 'play') {
    drawButton(FIELD_W + 22, H - 44, 104, 32, '✨ Hint (H)', 'hint');
    drawButton(FIELD_W + 136, H - 44, 104, 32, '↻ Restart', 'restart');
    drawButton(FIELD_W + 250, H - 44, 104, 32, isMuted() ? '🔇 Muted' : '🔊 Sound', 'mute');
  }
}

// ---------- staged screenshot scenes (real game state, deterministic) ----------

function walkPathTo(target, fraction) {
  const path = findPath(state.maze, state.player, target);
  const n = Math.max(1, Math.floor(path.length * fraction));
  for (let i = 1; i < n && i < path.length; i++) {
    state.player = path[i]; state.steps++; reveal(path[i].x, path[i].y);
  }
  state.px = state.player.x; state.py = state.player.y;
}

function stageShot() {
  if (SHOT === 'title') {
    loadLevel(0); state.screen = 'title';
    walkPathTo(state.maze.shards[0], 0.55);
    state.time = 0; state.steps = 0;
  } else if (SHOT === 'play') {
    loadLevel(0); state.screen = 'play';
    walkPathTo(state.maze.shards[0], 1);
    state.maze.shards[0].taken = true; state.shardsGot = 1;
    walkPathTo(state.maze.shards[1], 0.45);
    state.time = 47.3; say('Moon shard 1 of 3 — the hedge hums.', 999);
  } else if (SHOT === 'deep') {
    loadLevel(2); state.screen = 'play';
    for (let i = 0; i < 3; i++) {
      walkPathTo(state.maze.shards[i], 1);
      state.maze.shards[i].taken = true; state.shardsGot++;
    }
    walkPathTo(state.maze.exit, 0.35);
    const path = findPath(state.maze, state.player, state.maze.shards[3]);
    state.hintPath = path.slice(1, 14); state.hintUntil = 1e12;
    state.time = 138.6; say('A spark shows the way (+5s).', 999);
  } else if (SHOT === 'win') {
    loadLevel(1); state.screen = 'play';
    for (const s of state.maze.shards) { walkPathTo(s, 1); s.taken = true; state.shardsGot++; }
    walkPathTo(state.maze.exit, 1);
    state.time = 96.4; state.hints = 1;
    finishLevel();
  }
}

// ---------- input & loop ----------

function startGame() { loadLevel(0); state.totalTime = 0; state.totalSteps = 0; state.screen = 'play'; say('Find ' + state.maze.shards.length + ' moon shards, then the gate.'); playClick(); }
function nextLevel() {
  const next = state.level >= LEVELS.length - 1 ? 0 : state.level + 1;
  loadLevel(next); state.screen = 'play';
  say('Level ' + (next + 1) + ': ' + state.maze.recipe.name + ' — ' + state.maze.shards.length + ' shards.');
  playClick();
}

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  const moves = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
  if (moves[k]) { e.preventDefault(); tryMove(...moves[k]); }
  else if (k === 'enter' || k === ' ') {
    if (state.screen === 'title') startGame();
    else if (state.screen === 'win') nextLevel();
  } else if (k === 'h') useHint();
  else if (k === 'r' && state.screen === 'play') { loadLevel(state.level); say('The hedge regrows…'); }
  else if (k === 'm') setMuted(!isMuted());
});

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  const src = e.touches ? e.touches[0] : e;
  return { x: (src.clientX - r.left) * W / r.width, y: (src.clientY - r.top) * H / r.height };
}

canvas.addEventListener('pointerdown', (e) => {
  const p = canvasPos(e);
  for (const b of buttons) {
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
      if (b.action === 'start') startGame();
      else if (b.action === 'next') nextLevel();
      else if (b.action === 'hint') useHint();
      else if (b.action === 'restart') { loadLevel(state.level); say('The hedge regrows…'); }
      else if (b.action === 'mute') setMuted(!isMuted());
      return;
    }
  }
  if (state.screen === 'play' && p.x < FIELD_W) {
    const { cx, cy } = camera();
    const tx = Math.floor(p.x / CELL + cx), ty = Math.floor(p.y / CELL + cy);
    const dx = tx - state.player.x, dy = ty - state.player.y;
    if (Math.abs(dx) + Math.abs(dy) === 1) tryMove(dx, dy);
    else if (dx || dy) tryMove(Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : 0, Math.abs(dx) >= Math.abs(dy) ? 0 : Math.sign(dy));
  }
});

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state.screen === 'play' && !SHOT) state.time += dt;
  const speed = 9 * dt;
  state.px += Math.max(-speed, Math.min(speed, state.player.x - state.px));
  state.py += Math.max(-speed, Math.min(speed, state.player.y - state.py));
  state.shake = Math.max(0, state.shake - dt * 14);
  for (const p of state.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 2.2 * dt; p.life -= dt * 1.1; }
  state.particles = state.particles.filter((p) => p.life > 0);
  draw(SHOT ? 2.4 : now / 1000);
  if (SHOT) window.__shotReady = true;
  requestAnimationFrame(frame);
}

loadLevel(0);
if (SHOT) stageShot();
requestAnimationFrame(frame);
