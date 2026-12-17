// Walkable ground of the campus world, in the same world coordinates the
// frontend draws with (src/CampusScene.jsx, 1986 × 890). The campus is three
// isometric island slabs; lab buildings stand on them and can't be walked
// through. Keep these numbers in step with ISLANDS and the building
// footprints in CampusScene.jsx.

const C30 = Math.cos(Math.PI / 6);

const SPAWN = { x: 1040, y: 480 };

const ISLANDS = [
  { cx: 540, cy: 430, w: 420, d: 380 },
  { cx: 1040, cy: 520, w: 300, d: 300 },
  { cx: 1530, cy: 500, w: 420, d: 400 },
];

const BUILDINGS = [
  { cx: 560, cy: 300, w: 200, d: 150 },  // Gaming Lab
  { cx: 1530, cy: 380, w: 170, d: 150 }, // Roadmap Lab
];

// Paved paths from the plaza to each lab (same as the <Path>s in
// CampusScene.jsx). They count as ground, like bridges between islands.
const PATHS = [
  { from: [930, 500], to: [600, 400], halfWidth: 26 },
  { from: [1150, 505], to: [1470, 480], halfWidth: 26 },
];

const EDGE_MARGIN = 12;     // keep feet this far inside an island's edge
const BUILDING_MARGIN = 8;  // and this far from a building wall

// Screen point → isometric ground offsets (a, b) from a footprint's centre.
function toIso(x, y, cx, cy) {
  const u = (x - cx) / C30; // a - b
  const v = 2 * (y - cy);   // a + b
  return { a: (u + v) / 2, b: (v - u) / 2 };
}

function insideFootprint(x, y, f, margin) {
  const { a, b } = toIso(x, y, f.cx, f.cy);
  return Math.abs(a) <= f.w / 2 + margin && Math.abs(b) <= f.d / 2 + margin;
}

function onPath(x, y, { from, to, halfWidth }) {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const t = Math.max(0, Math.min(1, ((x - from[0]) * dx + (y - from[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (from[0] + dx * t), y - (from[1] + dy * t)) <= halfWidth;
}

function isWalkable(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const onGround = ISLANDS.some((isl) => insideFootprint(x, y, isl, -EDGE_MARGIN))
    || PATHS.some((path) => onPath(x, y, path));
  if (!onGround) return false;
  return !BUILDINGS.some((bld) => insideFootprint(x, y, bld, BUILDING_MARGIN));
}

// Applies one movement step, sliding along edges: tries the full step, then
// each axis on its own, and keeps the player in place if none is walkable.
function stepPlayer(player, speed) {
  if (!isWalkable(player.x, player.y)) {
    // Stranded (old position from before the map had edges): back to spawn.
    player.x = SPAWN.x;
    player.y = SPAWN.y;
    return true;
  }
  const nx = player.x + player.dx * speed;
  const ny = player.y + player.dy * speed;
  if (isWalkable(nx, ny)) { player.x = nx; player.y = ny; return true; }
  if (player.dx && isWalkable(nx, player.y)) { player.x = nx; return true; }
  if (player.dy && isWalkable(player.x, ny)) { player.y = ny; return true; }
  return false;
}

module.exports = { SPAWN, isWalkable, stepPlayer };
