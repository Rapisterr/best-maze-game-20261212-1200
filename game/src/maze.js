// Lumen Hedge — seeded maze generation, pathfinding and level recipes.
// Everything here is deterministic: the same seed always grows the same hedge.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const LEVELS = [
  { name: 'First Hedge', cols: 23, rows: 15, shards: 3, loops: 6, hue: 145 },
  { name: 'Firefly Rows', cols: 29, rows: 17, shards: 4, loops: 10, hue: 165 },
  { name: 'The Moon Garden', cols: 35, rows: 19, shards: 5, loops: 14, hue: 190 },
  { name: 'Thorn Cathedral', cols: 41, rows: 21, shards: 6, loops: 18, hue: 265 },
  { name: 'The Endless Hedge', cols: 47, rows: 23, shards: 7, loops: 24, hue: 320 },
];

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// Recursive-backtracker maze on an odd grid, then a few walls knocked through
// so the hedge has loops worth exploring instead of one forced corridor.
export function generateMaze(levelIndex, seed) {
  const recipe = LEVELS[Math.min(levelIndex, LEVELS.length - 1)];
  const { cols, rows } = recipe;
  const rand = mulberry32(seed * 2654435761 + levelIndex * 97 + 13);
  const wall = Array.from({ length: rows }, () => new Array(cols).fill(true));
  const stack = [[1, 1]];
  wall[1][1] = false;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const options = DIRS
      .map(([dx, dy]) => [x + dx * 2, y + dy * 2, dx, dy])
      .filter(([nx, ny]) => nx > 0 && ny > 0 && nx < cols - 1 && ny < rows - 1 && wall[ny][nx]);
    if (!options.length) { stack.pop(); continue; }
    const [nx, ny, dx, dy] = options[Math.floor(rand() * options.length)];
    wall[y + dy][x + dx] = false;
    wall[ny][nx] = false;
    stack.push([nx, ny]);
  }
  for (let i = 0; i < recipe.loops; i++) {
    const x = 1 + Math.floor(rand() * (cols - 2));
    const y = 1 + Math.floor(rand() * (rows - 2));
    if (wall[y][x] && ((wall[y][x - 1] !== wall[y][x + 1]) || (wall[y - 1][x] !== wall[y + 1][x]))) {
      wall[y][x] = false;
    }
  }
  const start = { x: 1, y: 1 };
  const exit = { x: cols - 2, y: rows - 2 };
  wall[exit.y][exit.x] = false;
  const dist = distances(wall, cols, rows, start);
  // Shards sit in far dead-ends so collecting them means really exploring.
  const deadEnds = [];
  for (let y = 1; y < rows - 1; y++) for (let x = 1; x < cols - 1; x++) {
    if (wall[y][x] || (x === exit.x && y === exit.y)) continue;
    const open = DIRS.filter(([dx, dy]) => !wall[y + dy][x + dx]).length;
    if (open === 1 && dist[y][x] > 8) deadEnds.push({ x, y, d: dist[y][x] });
  }
  deadEnds.sort((a, b) => b.d - a.d);
  const shards = [];
  for (const cell of deadEnds) {
    if (shards.length >= recipe.shards) break;
    if (shards.every((s) => Math.abs(s.x - cell.x) + Math.abs(s.y - cell.y) > 6)) {
      shards.push({ x: cell.x, y: cell.y, taken: false });
    }
  }
  return { recipe, cols, rows, wall, start, exit, shards, seed, levelIndex };
}

export function distances(wall, cols, rows, from) {
  const dist = Array.from({ length: rows }, () => new Array(cols).fill(-1));
  const queue = [[from.x, from.y]];
  dist[from.y][from.x] = 0;
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (wall[ny][nx] || dist[ny][nx] !== -1) continue;
      dist[ny][nx] = dist[y][x] + 1;
      queue.push([nx, ny]);
    }
  }
  return dist;
}

// Shortest open path between two cells (used for the hint spark and staged shots).
export function findPath(maze, from, to) {
  const { wall, cols, rows } = maze;
  const prev = new Map();
  const seen = new Set([from.x + ',' + from.y]);
  const queue = [[from.x, from.y]];
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    if (x === to.x && y === to.y) break;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy, key = nx + ',' + ny;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || wall[ny][nx] || seen.has(key)) continue;
      seen.add(key);
      prev.set(key, x + ',' + y);
      queue.push([nx, ny]);
    }
  }
  const path = [];
  let key = to.x + ',' + to.y;
  if (!seen.has(key)) return path;
  while (key) {
    const [x, y] = key.split(',').map(Number);
    path.unshift({ x, y });
    key = prev.get(key);
  }
  return path;
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const t = Math.floor((seconds * 10) % 10);
  return m + ':' + String(s).padStart(2, '0') + '.' + t;
}
