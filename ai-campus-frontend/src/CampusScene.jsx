import { memo } from 'react';
import { WORLD_WIDTH, WORLD_HEIGHT, C30, isoPoint, ISLANDS, PATHS } from './campusMap';

// ============================================================================
// CampusScene — the campus world drawn in SVG (isometric, 2:1).
// Replaces the old raster backdrop: crisp at any zoom, no baked-in text,
// and coloured from the app's palette. World size matches CampusWorld:
// 1986 × 890. Lab entrances sit at the positions CampusWorld uses.
// ============================================================================

export const SCENE_W = WORLD_WIDTH;
export const SCENE_H = WORLD_HEIGHT;

const P = isoPoint;
const pts = (list) => list.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');

// Corners of a footprint: back (top of screen), right, front (bottom), left.
function corners(cx, cy, w, d, z) {
  return {
    B: P(cx, cy, -w / 2, -d / 2, z),
    R: P(cx, cy, w / 2, -d / 2, z),
    F: P(cx, cy, w / 2, d / 2, z),
    L: P(cx, cy, -w / 2, d / 2, z),
  };
}

// An iso box: top face plus the two visible side faces.
function Box({ cx, cy, w, d, h, z = 0, top, left, right, stroke, className }) {
  const t = corners(cx, cy, w, d, z + h);
  const b = corners(cx, cy, w, d, z);
  return (
    <g className={className}>
      <polygon points={pts([t.L, t.F, b.F, b.L])} fill={left} />
      <polygon points={pts([t.F, t.R, b.R, b.F])} fill={right} />
      <polygon points={pts([t.B, t.R, t.F, t.L])} fill={top} stroke={stroke} strokeWidth={stroke ? 1 : 0} />
    </g>
  );
}

// A quad on the left (L→F) or right (F→R) face of a box, in face-relative
// units: u runs along the face 0..1, v runs up the face in px from z.
function faceQuad(cx, cy, w, d, z, face, u0, u1, v0, v1) {
  const c = corners(cx, cy, w, d, 0);
  const [A, Bp] = face === 'left' ? [c.L, c.F] : [c.F, c.R];
  const at = (u, v) => [A[0] + (Bp[0] - A[0]) * u, A[1] + (Bp[1] - A[1]) * u - z - v];
  return pts([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]);
}

// Deterministic pseudo-random numbers so the scene is identical every render.
function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const STARS = (() => {
  const r = rng(7);
  return Array.from({ length: 140 }, () => ({
    x: r() * SCENE_W,
    y: r() * SCENE_H,
    r: r() < 0.85 ? 0.7 + r() * 0.7 : 1.4 + r() * 0.8,
    o: 0.25 + r() * 0.6,
    tw: r() < 0.25,
    d: r() * 4,
  }));
})();

// ── Ground pieces ───────────────────────────────────────────────────────────

const GROUND = {
  top: '#1b2a24',
  topLine: 'rgba(255,255,255,0.035)',
  left: '#2c2219',
  right: '#211913',
  rock: '#15100c',
  rockEdge: '#1d1611',
};

// A floating island slab: grass top with faint tile lines, soil sides and a
// jagged rock underside.
function IslandSides({ cx, cy, w, d, thick = 28, drop = 1 }) {
  const t = corners(cx, cy, w, d, 0);
  const b = corners(cx, cy, w, d, -thick);
  const lf = (k) => [b.L[0] + (b.F[0] - b.L[0]) * k, b.L[1] + (b.F[1] - b.L[1]) * k];
  const fr = (k) => [b.F[0] + (b.R[0] - b.F[0]) * k, b.F[1] + (b.R[1] - b.F[1]) * k];
  const dn = (p, y) => [p[0], p[1] + y * drop];
  const rock = [
    b.L, dn(lf(0.18), 40), dn(lf(0.4), 95), dn(lf(0.62), 150), dn(lf(0.84), 205), dn(b.F, 250),
    dn(fr(0.18), 205), dn(fr(0.4), 150), dn(fr(0.6), 110), dn(fr(0.82), 55), b.R,
  ];
  // Rock strata: shrunken copies of the underside outline
  const tip = rock[5];
  const strata = [0.3, 0.55, 0.78].map((k) => rock.map((p) => [p[0] + (tip[0] - p[0]) * k * 0.15, p[1] + (tip[1] - p[1]) * k]));
  return (
    <g>
      <polygon points={pts(rock)} fill="url(#rockGrad)" />
      {strata.map((line, i) => (
        <polyline key={i} points={pts(line)} fill="none" stroke="rgba(255,255,255,0.03)" strokeWidth="2" />
      ))}
      <polyline points={pts(rock.slice(0, 6))} fill="none" stroke={GROUND.rockEdge} strokeWidth="2" />
      <polygon points={pts([t.L, t.F, b.F, b.L])} fill={GROUND.left} />
      <polygon points={pts([t.F, t.R, b.R, b.F])} fill={GROUND.right} />
      <polyline points={pts([t.L, t.F, t.R])} fill="none" stroke="#2f4a3d" strokeWidth="2" />
    </g>
  );
}

function IslandTop({ cx, cy, w, d, step = 40 }) {
  const t = corners(cx, cy, w, d, 0);
  const lines = [];
  for (let a = -w / 2 + step; a < w / 2; a += step) {
    lines.push([P(cx, cy, a, -d / 2), P(cx, cy, a, d / 2)]);
  }
  for (let b = -d / 2 + step; b < d / 2; b += step) {
    lines.push([P(cx, cy, -w / 2, b), P(cx, cy, w / 2, b)]);
  }
  return (
    <g>
      <polygon points={pts([t.B, t.R, t.F, t.L])} fill={GROUND.top} />
      {lines.map(([p1, p2], i) => (
        <line key={i} x1={p1[0]} y1={p1[1]} x2={p2[0]} y2={p2[1]} stroke={GROUND.topLine} strokeWidth="1" />
      ))}
    </g>
  );
}

// A paved strip between two ground points.
function Path({ from, to, width = 46 }) {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const len = Math.hypot(dx, dy);
  // perpendicular in screen space, squashed for the iso ground plane
  const nx = (-dy / len) * width * 0.5, ny = (dx / len) * width * 0.5 * 0.55;
  const poly = [[from[0] + nx, from[1] + ny], [to[0] + nx, to[1] + ny], [to[0] - nx, to[1] - ny], [from[0] - nx, from[1] - ny]];
  const n = Math.max(2, Math.round(len / 34));
  return (
    <g>
      <polygon points={pts(poly)} fill="#2b2723" />
      <polygon points={pts(poly)} fill="none" stroke="#3b352e" strokeWidth="2" />
      {Array.from({ length: n - 1 }, (_, i) => {
        const k = (i + 1) / n;
        const x = from[0] + dx * k, y = from[1] + dy * k;
        return <line key={i} x1={x + nx} y1={y + ny} x2={x - nx} y2={y - ny} stroke="rgba(0,0,0,0.25)" strokeWidth="1.5" />;
      })}
    </g>
  );
}

// ── Props ───────────────────────────────────────────────────────────────────

function Tree({ x, y, s = 1, hue = 0 }) {
  const leaf = ['#1f5c46', '#246b52', '#1b5240'][hue % 3];
  const leafL = ['#174636', '#1b513e', '#143e30'][hue % 3];
  const leafR = ['#123829', '#154131', '#103224'][hue % 3];
  return (
    <g>
      <ellipse cx={x} cy={y + 2} rx={20 * s} ry={9 * s} fill="rgba(0,0,0,0.35)" />
      <Box cx={x} cy={y} w={8 * s} d={8 * s} h={18 * s} top="#5a3f2b" left="#4a3322" right="#3a281a" />
      <Box cx={x} cy={y} w={30 * s} d={30 * s} h={24 * s} z={16 * s} top={leaf} left={leafL} right={leafR} />
      <Box cx={x} cy={y} w={18 * s} d={18 * s} h={14 * s} z={40 * s} top={leaf} left={leafL} right={leafR} />
    </g>
  );
}

function Lamp({ x, y, color = '#fbbf24' }) {
  return (
    <g>
      <ellipse cx={x} cy={y} rx="34" ry="15" fill="url(#lampPool)" />
      <rect x={x - 1.5} y={y - 34} width="3" height="34" fill="#3a332c" />
      <rect x={x - 5} y={y - 44} width="10" height="11" rx="2" fill="#4a4038" />
      <rect className="cs-lamp" x={x - 3.5} y={y - 42} width="7" height="7" rx="1.5" fill={color} />
      <circle className="cs-lamp-glow" cx={x} cy={y - 38} r="16" fill="url(#lampGlow)" />
    </g>
  );
}

function FloatingRock({ x, y, s = 1 }) {
  return (
    <g className="cs-float" style={{ animationDelay: `${(x % 7) * 0.4}s` }}>
      <Box cx={x} cy={y} w={34 * s} d={28 * s} h={10 * s} top="#1b2a24" left="#2c2219" right="#211913" />
      <polygon
        points={pts([P(x, y, -17 * s, 14 * s), P(x, y, 17 * s, 14 * s), [x + 2, y + 36 * s], P(x, y, 17 * s, -14 * s)])}
        fill={GROUND.rock}
      />
    </g>
  );
}

// ── Buildings ───────────────────────────────────────────────────────────────

const WALL = { top: '#3a3530', left: '#2c2824', right: '#211e1b' };

function GamingLabBuilding({ cx, cy }) {
  const accent = '#a78bfa';
  const w = 200, d = 150;
  const windows = [];
  for (let i = 0; i < 4; i++) {
    const u0 = 0.1 + i * 0.21;
    windows.push(<polygon key={`l${i}`} className="cs-win" points={faceQuad(cx, cy, w, d, 0, 'left', u0, u0 + 0.13, 16, 34)} fill={accent} opacity="0.75" />);
  }
  for (let i = 0; i < 3; i++) {
    const u0 = 0.12 + i * 0.28;
    windows.push(<polygon key={`r${i}`} points={faceQuad(cx, cy, w, d, 0, 'right', u0, u0 + 0.16, 16, 34)} fill={accent} opacity="0.45" />);
  }
  const roofTop = corners(cx, cy, w - 40, d - 40, 66 + 26);
  const signTx = P(cx, cy, -w / 2, d / 2, 0);
  return (
    <g className="cs-bld cs-bld-gaming">
      <ellipse className="cs-pool" cx={cx} cy={cy + 40} rx="190" ry="90" fill="url(#violetPool)" />
      <Box cx={cx} cy={cy} w={w} d={d} h={66} {...WALL} />
      {windows}
      {/* neon trim along the top edges */}
      <polyline points={pts([P(cx, cy, -w / 2, d / 2, 66), P(cx, cy, w / 2, d / 2, 66), P(cx, cy, w / 2, -d / 2, 66)])} fill="none" stroke={accent} strokeWidth="2.5" className="cs-neon" />
      {/* door */}
      <polygon points={faceQuad(cx, cy, w, d, 0, 'left', 0.78, 0.92, 0, 26)} fill="#120f1c" />
      <polygon points={faceQuad(cx, cy, w, d, 0, 'left', 0.78, 0.92, 0, 26)} fill="none" stroke={accent} strokeWidth="1.5" />
      {/* upper tier */}
      <Box cx={cx} cy={cy} w={w - 40} d={d - 40} h={26} z={66} top="#2f2a3d" left="#26213a" right="#1d192d" />
      <polygon points={pts([roofTop.B, roofTop.R, roofTop.F, roofTop.L])} fill="none" stroke={accent} strokeOpacity="0.6" strokeWidth="1.5" />
      {/* hologram arena ring above the roof */}
      <g className="cs-holo" style={{ transformOrigin: `${cx}px ${cy - 150}px` }}>
        <ellipse cx={cx} cy={cy - 150} rx="64" ry="22" fill="none" stroke={accent} strokeWidth="2" opacity="0.9" />
        <ellipse cx={cx} cy={cy - 150} rx="44" ry="15" fill="none" stroke={accent} strokeWidth="1.5" strokeDasharray="6 6" opacity="0.7" />
      </g>
      <polygon points={pts([[cx - 30, cy - 92], [cx + 30, cy - 92], [cx + 64, cy - 150], [cx - 64, cy - 150]])} fill="url(#violetBeam)" />
      <g className="cs-bob">
        {/* controller glyph */}
        <rect x={cx - 26} y={cy - 182} width="52" height="28" rx="12" fill={accent} opacity="0.95" />
        <rect x={cx - 17} y={cy - 172} width="10" height="3" fill="#1d192d" />
        <rect x={cx - 13.5} y={cy - 175.5} width="3" height="10" fill="#1d192d" />
        <circle cx={cx + 11} cy={cy - 171} r="2.6" fill="#1d192d" />
        <circle cx={cx + 17} cy={cy - 165} r="2.6" fill="#1d192d" />
      </g>
      {/* sign on the left face */}
      <g transform={`matrix(${C30},0.5,0,1,${signTx[0]},${signTx[1]})`}>
        <rect x="14" y="-62" width="118" height="22" rx="4" fill="#15121f" stroke={accent} strokeWidth="1.2" />
        <text x="73" y="-46.5" textAnchor="middle" className="cs-sign" fill="#ede9fe">Gaming Lab</text>
      </g>
    </g>
  );
}

function RoadmapLabBuilding({ cx, cy }) {
  const accent = '#5eead4';
  const w = 170, d = 150;
  const windows = [];
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 4; i++) {
      const u0 = 0.1 + i * 0.21;
      windows.push(<polygon key={`l${row}${i}`} className="cs-win" style={{ animationDelay: `${(i + row) * 0.7}s` }} points={faceQuad(cx, cy, w, d, 0, 'left', u0, u0 + 0.12, 14 + row * 26, 30 + row * 26)} fill={accent} opacity={0.55 + ((i + row) % 2) * 0.3} />);
    }
    for (let i = 0; i < 3; i++) {
      const u0 = 0.12 + i * 0.28;
      windows.push(<polygon key={`r${row}${i}`} points={faceQuad(cx, cy, w, d, 0, 'right', u0, u0 + 0.14, 14 + row * 26, 30 + row * 26)} fill={accent} opacity="0.35" />);
    }
  }
  const signTx = P(cx, cy, -w / 2, d / 2, 0);
  const t2 = { w: 96, d: 90 };
  return (
    <g className="cs-bld cs-bld-roadmap">
      <ellipse className="cs-pool" cx={cx} cy={cy + 40} rx="190" ry="90" fill="url(#tealPool)" />
      <Box cx={cx} cy={cy} w={w} d={d} h={72} {...WALL} />
      {windows}
      <polygon points={faceQuad(cx, cy, w, d, 0, 'left', 0.8, 0.93, 0, 24)} fill="#0c1716" />
      <polygon points={faceQuad(cx, cy, w, d, 0, 'left', 0.8, 0.93, 0, 24)} fill="none" stroke={accent} strokeWidth="1.5" />
      {/* tower */}
      <Box cx={cx} cy={cy} w={t2.w} d={t2.d} h={80} z={72} top="#3a3530" left="#2c2824" right="#211e1b" />
      {[0, 1, 2].map((row) => (
        <g key={row}>
          <polygon points={faceQuad(cx, cy, t2.w, t2.d, 72, 'left', 0.2, 0.42, 14 + row * 22, 26 + row * 22)} fill={accent} opacity="0.7" />
          <polygon points={faceQuad(cx, cy, t2.w, t2.d, 72, 'left', 0.58, 0.8, 14 + row * 22, 26 + row * 22)} fill={accent} opacity="0.5" />
          <polygon points={faceQuad(cx, cy, t2.w, t2.d, 72, 'right', 0.3, 0.7, 14 + row * 22, 26 + row * 22)} fill={accent} opacity="0.3" />
        </g>
      ))}
      <polyline points={pts([P(cx, cy, -t2.w / 2, t2.d / 2, 152), P(cx, cy, t2.w / 2, t2.d / 2, 152), P(cx, cy, t2.w / 2, -t2.d / 2, 152)])} fill="none" stroke={accent} strokeWidth="2.5" className="cs-neon" />
      {/* rooftop beacon */}
      <rect x={cx - 2} y={cy - 196} width="4" height="34" fill="#57534e" />
      <circle className="cs-beacon" cx={cx} cy={cy - 200} r="6" fill={accent} />
      <circle className="cs-beacon-ring" cx={cx} cy={cy - 200} r="6" fill="none" stroke={accent} strokeWidth="2" style={{ transformOrigin: `${cx}px ${cy - 200}px` }} />
      {/* sign */}
      <g transform={`matrix(${C30},0.5,0,1,${signTx[0]},${signTx[1]})`}>
        <rect x="12" y="-68" width="124" height="22" rx="4" fill="#0e1918" stroke={accent} strokeWidth="1.2" />
        <text x="74" y="-52.5" textAnchor="middle" className="cs-sign" fill="#ccfbf1">Roadmap Lab</text>
      </g>
    </g>
  );
}

function Plaza({ cx, cy }) {
  return (
    <g>
      <ellipse cx={cx} cy={cy} rx="150" ry="74" fill="#2a2622" />
      <ellipse cx={cx} cy={cy} rx="150" ry="74" fill="none" stroke="#3b352e" strokeWidth="2" />
      <ellipse cx={cx} cy={cy} rx="112" ry="55" fill="none" stroke="rgba(0,0,0,0.25)" strokeWidth="1.5" />
      <ellipse cx={cx} cy={cy} rx="74" ry="36" fill="none" stroke="rgba(0,0,0,0.25)" strokeWidth="1.5" />
      {/* spawn pad */}
      <ellipse cx={cx} cy={cy} rx="42" ry="20" fill="url(#padGlow)" />
      <ellipse className="cs-pad" cx={cx} cy={cy} rx="42" ry="20" fill="none" stroke="#fbbf24" strokeOpacity="0.55" strokeWidth="2" style={{ transformOrigin: `${cx}px ${cy}px` }} />
    </g>
  );
}

// Light flowing along a path from the plaza to a lab, in the lab's colour.
function EnergyFlow({ from, to, color }) {
  const d = `M ${from[0]} ${from[1]} L ${to[0]} ${to[1]}`;
  return (
    <g className="cs-flow" style={{ color }}>
      <path d={d} stroke={color} strokeOpacity="0.18" strokeWidth="6" fill="none" strokeLinecap="round" />
      <path className="cs-flow-dash" d={d} stroke={color} strokeWidth="2.5" fill="none" strokeLinecap="round" />
      {[0, 1, 2].map((i) => (
        <circle key={i} r="3.2" fill={color} className="cs-flow-orb">
          <animateMotion dur="3.6s" begin={`${i * 1.2}s`} repeatCount="indefinite" path={d} />
        </circle>
      ))}
    </g>
  );
}

// A little hover drone on a looping patrol, with its shadow on the ground.
function Drone({ cx, cy, rx, ry, dur, color, delay = 0, alt = 70 }) {
  const loop = `M ${cx + rx} ${cy} A ${rx} ${ry} 0 1 1 ${cx - rx} ${cy} A ${rx} ${ry} 0 1 1 ${cx + rx} ${cy} Z`;
  return (
    <g>
      <ellipse rx="11" ry="4" fill="rgba(0,0,0,0.4)">
        <animateMotion dur={`${dur}s`} begin={`${delay}s`} repeatCount="indefinite" path={loop} />
      </ellipse>
      <g>
        <animateMotion dur={`${dur}s`} begin={`${delay}s`} repeatCount="indefinite" path={loop} />
        <g transform={`translate(0 ${-alt})`}>
          <g className="cs-drone-bob">
            <line x1="-14" y1="-4" x2="14" y2="-4" stroke="#57534e" strokeWidth="2" />
            <ellipse className="cs-rotor" cx="-14" cy="-6" rx="7" ry="1.6" fill="#a8a29e" opacity="0.7" />
            <ellipse className="cs-rotor" cx="14" cy="-6" rx="7" ry="1.6" fill="#a8a29e" opacity="0.7" />
            <rect x="-8" y="-4" width="16" height="8" rx="3" fill="#e7e5e4" />
            <rect x="-5" y="-1.5" width="10" height="3.5" rx="1.5" fill="#0c1220" />
            <circle className="cs-drone-light" cx="0" cy="7" r="2.4" fill={color} style={{ color }} />
          </g>
          <polygon points="-5,8 5,8 13,40 -13,40" fill={color} opacity="0.07" />
        </g>
      </g>
    </g>
  );
}

// ── Scene ───────────────────────────────────────────────────────────────────

// Island slabs (ISLANDS in campusMap.js) are drawn sides-first, then tops,
// so they merge into one landmass.

const TREES = [
  [300, 420, 1.1, 0], [360, 500, 0.9, 1], [420, 560, 1, 2], [760, 360, 0.95, 1], [800, 430, 1.05, 0],
  [690, 560, 0.9, 2], [520, 610, 1, 0], [250, 500, 0.8, 2],
  [1290, 450, 1, 1], [1330, 560, 0.9, 0], [1460, 650, 1.05, 2], [1760, 420, 1.1, 0], [1800, 520, 0.95, 1],
  [1700, 600, 1, 2], [1620, 300, 0.9, 1], [1880, 470, 0.8, 0],
  [930, 600, 0.75, 2], [1160, 600, 0.75, 1],
];

const LAMPS = [
  [860, 470], [920, 520], [1150, 520], [1230, 520], [700, 440], [1370, 510], [600, 500], [1500, 560],
];

const ROCKS = [
  [140, 230, 1], [1890, 230, 0.8], [260, 760, 0.7], [1780, 790, 1.1], [980, 160, 0.6], [1180, 820, 0.7], [640, 130, 0.55],
];

function CampusScene() {
  return (
    <svg className="campus-scene" width={SCENE_W} height={SCENE_H} viewBox={`0 0 ${SCENE_W} ${SCENE_H}`} aria-hidden="true">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0a0d1a" />
          <stop offset="0.6" stopColor="#080a14" />
          <stop offset="1" stopColor="#06070d" />
        </linearGradient>
        <radialGradient id="violetPool"><stop offset="0" stopColor="#a78bfa" stopOpacity="0.22" /><stop offset="1" stopColor="#a78bfa" stopOpacity="0" /></radialGradient>
        <radialGradient id="tealPool"><stop offset="0" stopColor="#5eead4" stopOpacity="0.2" /><stop offset="1" stopColor="#5eead4" stopOpacity="0" /></radialGradient>
        <radialGradient id="lampPool"><stop offset="0" stopColor="#fbbf24" stopOpacity="0.22" /><stop offset="1" stopColor="#fbbf24" stopOpacity="0" /></radialGradient>
        <radialGradient id="lampGlow"><stop offset="0" stopColor="#fde68a" stopOpacity="0.55" /><stop offset="1" stopColor="#fbbf24" stopOpacity="0" /></radialGradient>
        <radialGradient id="padGlow"><stop offset="0" stopColor="#fbbf24" stopOpacity="0.28" /><stop offset="1" stopColor="#fbbf24" stopOpacity="0" /></radialGradient>
        <linearGradient id="violetBeam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#a78bfa" stopOpacity="0.35" /><stop offset="1" stopColor="#a78bfa" stopOpacity="0" /></linearGradient>
        <linearGradient id="rockGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e1711" />
          <stop offset="0.55" stopColor="#120e0b" />
          <stop offset="1" stopColor="#080a12" stopOpacity="0.2" />
        </linearGradient>
        <radialGradient id="aurora" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stopColor="#5eead4" stopOpacity="0.07" /><stop offset="1" stopColor="#5eead4" stopOpacity="0" /></radialGradient>
        <radialGradient id="aurora2" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stopColor="#a78bfa" stopOpacity="0.08" /><stop offset="1" stopColor="#a78bfa" stopOpacity="0" /></radialGradient>
      </defs>

      {/* Sky */}
      <rect width={SCENE_W} height={SCENE_H} fill="url(#sky)" />
      <ellipse cx="1500" cy="150" rx="620" ry="220" fill="url(#aurora)" />
      <ellipse cx="420" cy="180" rx="560" ry="210" fill="url(#aurora2)" />
      {STARS.map((s, i) => (
        <circle key={i} className={s.tw ? 'cs-star' : undefined} style={s.tw ? { animationDelay: `${s.d}s` } : undefined} cx={s.x} cy={s.y} r={s.r} fill="#e7e5e4" opacity={s.o} />
      ))}

      {/* Shooting stars */}
      <g className="cs-shooting">
        <line className="cs-shoot cs-shoot-1" x1="0" y1="0" x2="90" y2="30" />
        <line className="cs-shoot cs-shoot-2" x1="0" y1="0" x2="90" y2="30" />
      </g>
      <defs>
        <linearGradient id="shootGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.9" />
        </linearGradient>
      </defs>

      {/* Distant rocks */}
      {ROCKS.map(([x, y, s], i) => <FloatingRock key={i} x={x} y={y} s={s} />)}

      {/* Landmass */}
      {ISLANDS.map((isl, i) => <IslandSides key={`s${i}`} {...isl} />)}
      {ISLANDS.map((isl, i) => <IslandTop key={`t${i}`} {...isl} />)}

      {/* Paths: plaza → each lab entrance */}
      {PATHS.map((p) => <Path key={p.lab} from={p.from} to={p.to} />)}
      {PATHS.map((p) => (
        <EnergyFlow key={`f${p.lab}`} from={p.from} to={p.to} color={p.lab === 'gaminglab' ? '#a78bfa' : '#5eead4'} />
      ))}

      <Plaza cx={1040} cy={480} />

      {/* Buildings (behind their entrance points) */}
      <GamingLabBuilding cx={560} cy={300} />
      <RoadmapLabBuilding cx={1530} cy={380} />

      {/* Trees and lamps, back to front */}
      {[...TREES.map(([x, y, s, h]) => ({ y, el: <Tree key={`tr${x}-${y}`} x={x} y={y} s={s} hue={h} /> })),
        ...LAMPS.map(([x, y]) => ({ y, el: <Lamp key={`l${x}-${y}`} x={x} y={y} /> }))]
        .sort((a, b) => a.y - b.y)
        .map((o) => o.el)}

      {/* Patrol drones */}
      <g className="cs-drones">
        <Drone cx={560} cy={420} rx={170} ry={80} dur={22} color="#a78bfa" />
        <Drone cx={1040} cy={500} rx={110} ry={50} dur={16} color="#fbbf24" delay={-5} alt={90} />
        <Drone cx={1560} cy={520} rx={180} ry={90} dur={26} color="#5eead4" delay={-9} />
      </g>
    </svg>
  );
}

export default memo(CampusScene);
