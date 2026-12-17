import { useRef } from 'react';
import { ISLANDS, BUILDINGS, PATHS, footprintOutline } from './campusMap';

// The part of the world the map shows (the islands and their buildings).
const BOX = { x: 160, y: 120, w: 1760, h: 610 };
const LAB_COLOR = { gaminglab: '#a78bfa', roadmaplab: '#5eead4' };

const pts = (list) => list.map((p) => `${p[0].toFixed(0)},${p[1].toFixed(0)}`).join(' ');

// A small overview of the campus: islands, the two labs, every player and the
// part you are looking at. Clicking a spot walks you there.
function CampusMinimap({ players, myPlayerId, view, litLab, onPick }) {
  const svgRef = useRef(null);

  const handleClick = (e) => {
    const svg = svgRef.current;
    if (!svg) return;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const world = pt.matrixTransform(svg.getScreenCTM().inverse());
    onPick({ x: world.x, y: world.y });
  };

  const me = players.find((p) => p.id === myPlayerId);
  const others = players.filter((p) => p.id !== myPlayerId);

  return (
    <div className="campus-hud campus-minimap">
      <svg
        ref={svgRef}
        viewBox={`${BOX.x} ${BOX.y} ${BOX.w} ${BOX.h}`}
        onClick={handleClick}
        role="img"
        aria-label="Campus map. Click a spot to walk there."
      >
        {ISLANDS.map((isl, i) => (
          <polygon key={i} points={pts(footprintOutline(isl))} className="mm-island" />
        ))}
        {PATHS.map((p) => (
          <line key={p.lab} x1={p.from[0]} y1={p.from[1]} x2={p.to[0]} y2={p.to[1]} className="mm-path" />
        ))}
        <ellipse cx={1040} cy={480} rx={120} ry={60} className="mm-plaza" />
        {Object.entries(BUILDINGS).map(([lab, b]) => (
          <polygon
            key={lab}
            points={pts(footprintOutline(b))}
            fill={LAB_COLOR[lab]}
            className={`mm-lab ${litLab === lab ? 'is-lit' : ''}`}
            style={{ color: LAB_COLOR[lab] }}
          />
        ))}

        {/* What the screen currently shows */}
        <rect x={view.x} y={view.y} width={view.w} height={view.h} className="mm-view" />

        {others.map((p) => (
          <circle key={p.id} cx={p.x} cy={p.y} r="26" className="mm-other" />
        ))}
        {me && (
          <g>
            <circle cx={me.x} cy={me.y} r="30" className="mm-me-ping" style={{ transformOrigin: `${me.x}px ${me.y}px` }} />
            <circle cx={me.x} cy={me.y} r="30" className="mm-me" />
          </g>
        )}
      </svg>
    </div>
  );
}

export default CampusMinimap;
