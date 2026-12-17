// Campus geometry shared by the scene, click-to-walk and the mini-map.
// The server enforces the same walkable ground (ai-campus-backend/lib/campusMap.js):
// keep both files in step.

export const WORLD_WIDTH = 1986;
export const WORLD_HEIGHT = 890;

// Quick reactions (keys 1–4); the server relays them to everyone on campus
// and only accepts these ids.
export const EMOTES = [
  { id: 'wave', icon: '👋', label: 'Wave' },
  { id: 'cheer', icon: '🎉', label: 'Cheer' },
  { id: 'fire', icon: '🔥', label: 'Fire' },
  { id: 'idea', icon: '💡', label: 'Idea' },
];

export const C30 = Math.cos(Math.PI / 6);

// Screen point for ground offset (a along the iso x-axis, b along the iso
// y-axis) from (cx, cy), lifted by z.
export const isoPoint = (cx, cy, a, b, z = 0) => [cx + (a - b) * C30, cy + (a + b) * 0.5 - z];

export const ISLANDS = [
  { cx: 540, cy: 430, w: 420, d: 380 },
  { cx: 1040, cy: 520, w: 300, d: 300 },
  { cx: 1530, cy: 500, w: 420, d: 400 },
];

export const BUILDINGS = {
  gaminglab: { cx: 560, cy: 300, w: 200, d: 150 },
  roadmaplab: { cx: 1530, cy: 380, w: 170, d: 150 },
};

export const PATHS = [
  { from: [930, 500], to: [600, 400], halfWidth: 26, lab: 'gaminglab' },
  { from: [1150, 505], to: [1470, 480], halfWidth: 26, lab: 'roadmaplab' },
];

const EDGE_MARGIN = 12;
const BUILDING_MARGIN = 8;

function insideFootprint(x, y, f, margin) {
  const u = (x - f.cx) / C30;
  const v = 2 * (y - f.cy);
  const a = (u + v) / 2, b = (v - u) / 2;
  return Math.abs(a) <= f.w / 2 + margin && Math.abs(b) <= f.d / 2 + margin;
}

function onPath(x, y, { from, to, halfWidth }) {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const t = Math.max(0, Math.min(1, ((x - from[0]) * dx + (y - from[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (from[0] + dx * t), y - (from[1] + dy * t)) <= halfWidth;
}

export function isWalkable(x, y) {
  const onGround = ISLANDS.some((isl) => insideFootprint(x, y, isl, -EDGE_MARGIN))
    || PATHS.some((p) => onPath(x, y, p));
  if (!onGround) return false;
  return !Object.values(BUILDINGS).some((b) => insideFootprint(x, y, b, BUILDING_MARGIN));
}

// Outline of a footprint as screen points: back, right, front, left.
export function footprintOutline({ cx, cy, w, d }) {
  return [
    isoPoint(cx, cy, -w / 2, -d / 2),
    isoPoint(cx, cy, w / 2, -d / 2),
    isoPoint(cx, cy, w / 2, d / 2),
    isoPoint(cx, cy, -w / 2, d / 2),
  ];
}
