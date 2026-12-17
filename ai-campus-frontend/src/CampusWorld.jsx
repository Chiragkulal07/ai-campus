import { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import PlayerCharacter from './PlayerCharacter';
import LabPortal from './LabPortal';
import MediaDock from './MediaDock';
import CampusScene from './CampusScene';
import CampusMinimap from './CampusMinimap';
import { WORLD_WIDTH, WORLD_HEIGHT, isWalkable, EMOTES } from './campusMap';

// Clickable area over each lab building (world px), used for hover + click.
const BUILDING_HIT = {
  gaminglab: { left: 395, top: 110, width: 330, height: 280, name: 'Gaming Lab' },
  roadmaplab: { left: 1375, top: 160, width: 310, height: 300, name: 'Roadmap Lab' },
};

// Key landmark coordinates on the floating islands diorama
const GAMING_LAB_POS = { x: 550, y: 390 };
const ROADMAP_LAB_POS = { x: 1530, y: 470 };
const SPAWN_POS = { x: 1040, y: 480 };

// The camera only shows the band between these lines (trims empty sky above
// and below the island so the campus fills the screen).
const VIEW_TOP = 40;
const VIEW_BOTTOM = 860;

const ENTER_RADIUS = 260;          // distance at which a lab's entry card appears
const AWARE_RANGE = 900;           // beyond ENTER_RADIUS + this, a lab is at minimum glow
// Matches the colours of the lab buildings in the voxel art (violet / teal).
const LAB_RGB = { gaminglab: '167, 139, 250', roadmaplab: '94, 234, 212' };
const LAB_POS = { gaminglab: GAMING_LAB_POS, roadmaplab: ROADMAP_LAB_POS };

// 0 when far away, 1 at the entry radius — drives the gradual glow.
const proximity = (dist) => Math.max(0, Math.min(1, 1 - (dist - ENTER_RADIUS) / AWARE_RANGE));
// Friendly distance to the entry point, in "metres".
const metresAway = (dist) => Math.max(0, Math.round((dist - ENTER_RADIUS) / 12));

function CampusWorld({
  players = [],
  myPlayerId,
  heldKeys,
  sendMoveInput,
  onEnterBuilding,
  speakingPeerIds = [],
  remoteVideoStreams = {},
  myVideoStream = null,
  isMicOn = false,
  toggleMic = () => {},
  isVideoOn = false,
  toggleVideo = () => {},
  emotes = {},
  sendEmote = () => {}
}) {
  const [viewport, setViewport] = useState({ w: window.innerWidth, h: window.innerHeight });
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const playerOriginsRef = useRef({});
  const clickTargetRef = useRef(null);
  const clickIntervalRef = useRef(null);
  const myPlayerRef = useRef(SPAWN_POS);

  // Track the container size (the area below the app header), so the camera
  // centers the player in the visible area rather than the whole window.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      setViewport((v) => (v.w === width && v.h === height ? v : { w: width, h: height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const [hoveredLab, setHoveredLab] = useState(null); // lab being previewed (hover)
  const [travelLab, setTravelLab] = useState(null);   // lab we are auto-walking to
  const [marker, setMarker] = useState(null);         // where a click sent us: { x, y, ok, key }

  // Stop automated click-move pathing
  const stopClickMove = useCallback(() => {
    clickTargetRef.current = null;
    setTravelLab(null);
    setMarker((m) => (m && m.ok ? null : m));
    if (clickIntervalRef.current) {
      clearInterval(clickIntervalRef.current);
      clickIntervalRef.current = null;
    }
  }, []);

  // Clean up click timer on unmount and release any keys it was holding
  useEffect(() => {
    return () => {
      if (clickIntervalRef.current) {
        clearInterval(clickIntervalRef.current);
        clickIntervalRef.current = null;
        heldKeys.current = { up: false, down: false, left: false, right: false };
        sendMoveInput();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Map player coordinates between legacy backend (centered around 100, 100)
  // and diorama world coordinates (centered at SPAWN_POS: 1040, 480).
  const toWorldPlayer = useCallback((p) => {
    if (!p) return SPAWN_POS;
    const px = typeof p.x === 'number' ? p.x : 100;
    const py = typeof p.y === 'number' ? p.y : 100;

    // Determine initial spawn offset for this player
    if (!playerOriginsRef.current[p.id]) {
      // If spawned in legacy coordinates (near 100, 100)
      if (Math.abs(px - 100) < 250 && Math.abs(py - 100) < 250) {
        playerOriginsRef.current[p.id] = {
          dx: SPAWN_POS.x - 100,
          dy: SPAWN_POS.y - 100,
        };
      } else {
        playerOriginsRef.current[p.id] = { dx: 0, dy: 0 };
      }
    }

    const { dx, dy } = playerOriginsRef.current[p.id];
    return {
      ...p,
      x: px + dx,
      y: py + dy,
    };
  }, []);

  // Clean up origins for disconnected players
  useEffect(() => {
    const activeIds = new Set(players.map((p) => p.id));
    for (const id in playerOriginsRef.current) {
      if (!activeIds.has(id)) {
        delete playerOriginsRef.current[id];
      }
    }
  }, [players]);

  // Find my player mapped to world space
  const rawMyPlayer = players.find((p) => p.id === myPlayerId);
  const myPlayer = useMemo(() => {
    return toWorldPlayer(rawMyPlayer);
  }, [rawMyPlayer, toWorldPlayer]);

  useEffect(() => {
    myPlayerRef.current = myPlayer;
  }, [myPlayer]);

  // Camera: scale the world so it always covers the visible area (no empty
  // bands), then follow the player, clamped to the clean part of the art.
  const scale = useMemo(() => {
    const cover = Math.max(viewport.h / (VIEW_BOTTOM - VIEW_TOP), viewport.w / WORLD_WIDTH);
    return Math.min(1.6, cover);
  }, [viewport.w, viewport.h]);

  const targetOffsetX = Math.min(0, Math.max(viewport.w - WORLD_WIDTH * scale, viewport.w / 2 - myPlayer.x * scale));
  const targetOffsetY = Math.min(-VIEW_TOP * scale, Math.max(viewport.h - VIEW_BOTTOM * scale, viewport.h / 2 - myPlayer.y * scale));

  // Distance checks for interactive terminals
  const distToGaming = Math.hypot(myPlayer.x - GAMING_LAB_POS.x, myPlayer.y - GAMING_LAB_POS.y);
  const distToRoadmap = Math.hypot(myPlayer.x - ROADMAP_LAB_POS.x, myPlayer.y - ROADMAP_LAB_POS.y);
  const isNearGaming = distToGaming < ENTER_RADIUS;
  const isNearRoadmap = distToRoadmap < ENTER_RADIUS;

  // Keyboard shortcut to enter building when near & cancel click-move on key press
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Cancel click-move whenever a movement key or action is pressed
      if (['w', 'a', 's', 'd', 'W', 'A', 'S', 'D', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        stopClickMove();
      }
      if (e.repeat || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) return;
      const emoteIndex = ['1', '2', '3', '4'].indexOf(e.key);
      if (emoteIndex !== -1) {
        sendEmote(EMOTES[emoteIndex].id);
        return;
      }
      if (e.key === 'Enter' || e.key === 'e' || e.key === 'E') {
        if (isNearGaming) {
          onEnterBuilding('gaminglab', 'Gaming Lab');
        } else if (isNearRoadmap) {
          onEnterBuilding('roadmaplab', 'Roadmap Lab');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isNearGaming, isNearRoadmap, onEnterBuilding, stopClickMove, sendEmote]);

  // Ambient Floating Sparks / Particle Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let animId;

    const particles = Array.from({ length: 45 }, () => ({
      x: Math.random() * WORLD_WIDTH,
      y: Math.random() * WORLD_HEIGHT,
      size: Math.random() * 2.2 + 0.8,
      speedY: Math.random() * 0.45 + 0.15,
      speedX: (Math.random() - 0.5) * 0.2,
      opacity: Math.random() * 0.7 + 0.2,
      pulseSpeed: Math.random() * 0.02 + 0.01,
      color: Math.random() > 0.5 ? '#a78bfa' : Math.random() > 0.3 ? '#5eead4' : '#fcd34d'
    }));

    const render = () => {
      ctx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

      particles.forEach((p) => {
        p.y -= p.speedY;
        p.x += p.speedX;
        p.opacity += Math.sin(Date.now() * p.pulseSpeed) * 0.01;

        if (p.y < 0) {
          p.y = WORLD_HEIGHT;
          p.x = Math.random() * WORLD_WIDTH;
        }

        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 8;
        ctx.globalAlpha = Math.max(0.1, Math.min(0.9, p.opacity));
        ctx.fill();
        ctx.restore();
      });

      animId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(animId);
  }, []);

  // Walk the player toward a world-space target by simulating held keys.
  const walkTo = useCallback((target, { stopRadius = 24, labId = null } = {}) => {
    clickTargetRef.current = target;
    setTravelLab(labId);
    if (clickIntervalRef.current) clearInterval(clickIntervalRef.current);
    let last = null;
    let stuckTicks = 0;

    const step = () => {
      const t = clickTargetRef.current;
      if (!t) return;
      const current = myPlayerRef.current;
      const dx = t.x - current.x;
      const dy = t.y - current.y;
      const dist = Math.hypot(dx, dy);

      // Blocked by an edge or a wall for a while: give up instead of pushing forever.
      const moved = !last || Math.hypot(current.x - last.x, current.y - last.y) > 0.5;
      stuckTicks = moved ? 0 : stuckTicks + 1;
      last = { x: current.x, y: current.y };

      if (dist < stopRadius || stuckTicks > 8) {
        stopClickMove();
        heldKeys.current.right = false;
        heldKeys.current.left = false;
        heldKeys.current.down = false;
        heldKeys.current.up = false;
        sendMoveInput();
        return;
      }

      heldKeys.current.right = dx > 15;
      heldKeys.current.left = dx < -15;
      heldKeys.current.down = dy > 15;
      heldKeys.current.up = dy < -15;
      sendMoveInput();
    };

    step();
    clickIntervalRef.current = setInterval(step, 80);
  }, [sendMoveInput, stopClickMove, heldKeys]);

  // Click-to-move support on the world plane
  const handleWorldClick = useCallback((e) => {
    if (e.target.closest('button, .lp-hotspot')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const target = { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale };
    const ok = isWalkable(target.x, target.y);
    setMarker({ ...target, ok, key: Date.now() });
    if (ok) walkTo(target);
  }, [scale, walkTo]);

  // Walk to any world point (used by the mini-map).
  const walkToPoint = useCallback((target) => {
    const ok = isWalkable(target.x, target.y);
    setMarker({ ...target, ok, key: Date.now() });
    if (ok) walkTo(target);
  }, [walkTo]);

  // An off-island marker fades on its own.
  useEffect(() => {
    if (!marker || marker.ok) return undefined;
    const t = setTimeout(() => setMarker(null), 900);
    return () => clearTimeout(t);
  }, [marker]);

  // Walk to a lab's entrance; stops once inside its entry radius.
  const travelToLab = useCallback((labId) => {
    const pos = LAB_POS[labId];
    setHoveredLab(null);
    walkTo({ x: pos.x, y: pos.y + 18 }, { stopRadius: 120, labId });
  }, [walkTo]);

  // D-pad button builder
  const makeBtn = (key, label) => ({
    type: 'button',
    className: 'campus-dpad-btn',
    'aria-label': `Move ${key}`,
    onMouseDown:  () => { stopClickMove(); heldKeys.current[key] = true;  sendMoveInput(); },
    onMouseUp:    () => { heldKeys.current[key] = false; sendMoveInput(); },
    onMouseLeave: () => { heldKeys.current[key] = false; sendMoveInput(); },
    onTouchStart: (e) => { e.preventDefault(); stopClickMove(); heldKeys.current[key] = true;  sendMoveInput(); },
    onTouchEnd:   () => { heldKeys.current[key] = false; sendMoveInput(); },
    onTouchCancel: () => { heldKeys.current[key] = false; sendMoveInput(); },
    children: label,
  });

  const othersOnline = Math.max(0, players.length - (myPlayerId ? 1 : 0));

  // The lab that is "awake": hovered, or the one you are standing at.
  const litLab = hoveredLab || (isNearGaming ? 'gaminglab' : isNearRoadmap ? 'roadmaplab' : null);

  return (
    <div ref={containerRef} className="campus-root">
      {/* Main Diorama World Plane */}
      <div
        className={`campus-world ${litLab ? `lit-${litLab}` : ''}`}
        onClick={handleWorldClick}
        style={{
          width: `${WORLD_WIDTH}px`,
          height: `${WORLD_HEIGHT}px`,
          transform: `translate(${targetOffsetX}px, ${targetOffsetY}px) scale(${scale})`,
          // Buildings wake up (lights, glow) as you walk towards them.
          '--glow-gaming': proximity(distToGaming).toFixed(2),
          '--glow-roadmap': proximity(distToRoadmap).toFixed(2),
        }}
      >
        <CampusScene />

        {/* Lab buildings: hover to light up, click to walk there (or enter when close) */}
        {Object.entries(BUILDING_HIT).map(([lab, box]) => {
          const near = lab === 'gaminglab' ? isNearGaming : isNearRoadmap;
          return (
            <button
              key={lab}
              type="button"
              className="campus-building-hit"
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
              aria-label={near ? `Enter ${box.name}` : `Walk to ${box.name}`}
              onMouseEnter={() => setHoveredLab(lab)}
              onMouseLeave={() => setHoveredLab(null)}
              onFocus={() => setHoveredLab(lab)}
              onBlur={() => setHoveredLab(null)}
              onClick={() => (near ? onEnterBuilding(lab, box.name) : travelToLab(lab))}
            />
          );
        })}

        {/* Where a click sent you (or a cross when that spot is off the islands) */}
        {marker && (
          <div
            key={marker.key}
            className={`campus-marker ${marker.ok ? 'is-ok' : 'is-blocked'}`}
            style={{ left: marker.x, top: marker.y }}
            aria-hidden="true"
          >
            {!marker.ok && <span className="campus-marker-x">✕</span>}
          </div>
        )}

        {/* Ambient particles */}
        <canvas ref={canvasRef} className="campus-particles" width={WORLD_WIDTH} height={WORLD_HEIGHT} />

        {/* Guide route: previews the way to a hovered lab, and shows it while travelling */}
        {(() => {
          const routeLab = travelLab || hoveredLab;
          if (!routeLab) return null;
          const near = routeLab === 'gaminglab' ? isNearGaming : isNearRoadmap;
          if (near) return null;
          const to = LAB_POS[routeLab];
          const fx = myPlayer.x, fy = myPlayer.y + 10;
          const tx = to.x, ty = to.y + 18;
          const cx = (fx + tx) / 2, cy = Math.min(fy, ty) - Math.abs(tx - fx) * 0.12 - 30;
          const d = `M ${fx} ${fy} Q ${cx} ${cy} ${tx} ${ty}`;
          return (
            <svg
              className={`campus-route ${travelLab ? 'is-travelling' : ''}`}
              style={{ '--lp-rgb': LAB_RGB[routeLab] }}
              width={WORLD_WIDTH}
              height={WORLD_HEIGHT}
              viewBox={`0 0 ${WORLD_WIDTH} ${WORLD_HEIGHT}`}
              aria-hidden="true"
            >
              <path className="campus-route-glow" d={d} />
              <path className="campus-route-line" d={d} />
              <circle className="campus-route-comet" r="4">
                <animateMotion dur="1.6s" repeatCount="indefinite" path={d} />
              </circle>
              <circle className="campus-route-end" cx={tx} cy={ty} r="7" />
            </svg>
          );
        })()}

        <LabPortal
          lab="gaminglab"
          x={GAMING_LAB_POS.x}
          y={GAMING_LAB_POS.y}
          active={isNearGaming}
          prox={proximity(distToGaming)}
          metres={metresAway(distToGaming)}
          hovered={hoveredLab === 'gaminglab'}
          travelling={travelLab === 'gaminglab'}
          onHover={(on) => setHoveredLab(on ? 'gaminglab' : null)}
          onTravel={() => travelToLab('gaminglab')}
          onEnter={() => onEnterBuilding('gaminglab', 'Gaming Lab')}
        />
        <LabPortal
          lab="roadmaplab"
          x={ROADMAP_LAB_POS.x}
          y={ROADMAP_LAB_POS.y}
          active={isNearRoadmap && !isNearGaming}
          prox={proximity(distToRoadmap)}
          metres={metresAway(distToRoadmap)}
          hovered={hoveredLab === 'roadmaplab'}
          travelling={travelLab === 'roadmaplab'}
          onHover={(on) => setHoveredLab(on ? 'roadmaplab' : null)}
          onTravel={() => travelToLab('roadmaplab')}
          onEnter={() => onEnterBuilding('roadmaplab', 'Roadmap Lab')}
        />

        {/* Players */}
        {players.map((p) => {
          const effectivePlayer = toWorldPlayer(p);
          return (
            <PlayerCharacter
              key={p.id}
              player={effectivePlayer}
              isMe={p.id === myPlayerId}
              isSpeaking={speakingPeerIds.includes(p.id)}
              emote={emotes[p.id]}
              videoStream={p.id === myPlayerId ? myVideoStream : remoteVideoStreams[p.id]}
            />
          );
        })}

        {/* Mic & camera dock, just under my robot's feet */}
        {myPlayerId && (
          <MediaDock
            x={myPlayer.x}
            y={myPlayer.y + 16}
            isMicOn={isMicOn}
            isVideoOn={isVideoOn}
            toggleMic={toggleMic}
            toggleVideo={toggleVideo}
          />
        )}
      </div>

      {/* Soft fade at the edges so the art blends into the page */}
      <div className="campus-vignette" aria-hidden="true" />

      {/* Who's here */}
      <div className="campus-hud campus-presence">
        <span className={`campus-presence-dot ${othersOnline > 0 ? 'is-live' : ''}`} aria-hidden="true" />
        {othersOnline === 0 ? 'Only you on campus right now' : `${othersOnline} ${othersOnline === 1 ? 'other person' : 'other people'} on campus`}
      </div>

      {/* Mini-map: islands, labs and everyone on campus; click to travel */}
      <CampusMinimap
        players={players.map(toWorldPlayer)}
        myPlayerId={myPlayerId}
        view={{ x: -targetOffsetX / scale, y: -targetOffsetY / scale, w: viewport.w / scale, h: viewport.h / scale }}
        litLab={litLab}
        onPick={walkToPoint}
      />

      {/* Reactions everyone can see */}
      <div className="campus-hud campus-emotes" role="group" aria-label="Reactions">
        {EMOTES.map((em, i) => (
          <button
            key={em.id}
            type="button"
            className="campus-emote-btn"
            onClick={() => sendEmote(em.id)}
            aria-label={`${em.label} (key ${i + 1})`}
            title={`${em.label} · ${i + 1}`}
          >
            <span aria-hidden="true">{em.icon}</span>
            <kbd aria-hidden="true">{i + 1}</kbd>
          </button>
        ))}
      </div>

      {/* Controls hint (keyboard / mouse) */}
      <div className="campus-hud campus-keys" aria-hidden="true">
        <span className="campus-keys-group"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Move</span>
        <span className="campus-keys-group">Click to walk</span>
        <span className="campus-keys-group"><kbd>E</kbd> Enter a lab</span>
      </div>

      {/* On-screen D-pad (touch screens) */}
      <div className="campus-hud campus-dpad">
        <button {...makeBtn('up', <Arrow rotate={0} />)} />
        <div className="campus-dpad-row">
          <button {...makeBtn('left', <Arrow rotate={-90} />)} />
          <button {...makeBtn('down', <Arrow rotate={180} />)} />
          <button {...makeBtn('right', <Arrow rotate={90} />)} />
        </div>
      </div>
    </div>
  );
}

function Arrow({ rotate }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ transform: `rotate(${rotate}deg)` }} aria-hidden="true">
      <path d="M12 19V5" /><path d="m5 12 7-7 7 7" />
    </svg>
  );
}

export default CampusWorld;
