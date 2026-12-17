import { useState, useEffect, useRef } from 'react';
import { EMOTES } from './campusMap';

// A small voxel robot drawn in SVG: each part has a lit front face and a
// darker side face so it sits naturally in the isometric voxel world.
// The body takes the player's avatar colour.
function RobotSprite({ color, isMoving, isSpeaking }) {
  const shade = `color-mix(in srgb, ${color} 62%, #000)`;
  const light = `color-mix(in srgb, ${color} 70%, #fff)`;
  const swingA = isMoving ? 'pc-swing-a' : '';
  const swingB = isMoving ? 'pc-swing-b' : '';

  return (
    <svg className="pc-sprite" width="52" height="76" viewBox="0 -10 40 64" aria-hidden="true">
      {/* Ground shadow */}
      <ellipse cx="20" cy="50" rx="13" ry="3.6" fill="rgba(0,0,0,0.5)" />

      {/* Back arm + leg */}
      <g className={swingB}>
        <rect x="5" y="26" width="4.5" height="11" rx="1" fill={shade} />
        <rect x="5" y="36" width="4.5" height="3" rx="1" fill="#57534e" />
      </g>
      <g className={swingA}>
        <rect x="12" y="38" width="5" height="9" fill="#3f3a36" />
        <rect x="11" y="46" width="7" height="3" rx="1" fill="#1c1917" />
      </g>

      {/* Torso */}
      <polygon points="10,25 13,22.5 31,22.5 28,25" fill={light} />
      <polygon points="28,25 31,22.5 31,36.5 28,39" fill={shade} />
      <rect x="10" y="25" width="18" height="14" rx="1.2" fill={color} />
      <rect x="16" y="29" width="6" height="4" rx="1" fill="#0c1220" />
      <rect x="17.2" y="30.2" width="1.6" height="1.6" fill="#5eead4" />
      <rect x="19.6" y="30.2" width="1.6" height="1.6" fill="#fbbf24" />

      {/* Front leg + arm */}
      <g className={swingB}>
        <rect x="21" y="38" width="5" height="9" fill="#57534e" />
        <rect x="20" y="46" width="7" height="3" rx="1" fill="#292524" />
      </g>
      <g className={swingA}>
        <rect x="28.5" y="26" width="4.5" height="11" rx="1" fill={color} />
        <rect x="28.5" y="36" width="4.5" height="3" rx="1" fill="#a8a29e" />
      </g>

      {/* Head */}
      <polygon points="8,6 12,2.5 35,2.5 31,6" fill="#f5f5f4" />
      <polygon points="31,6 35,2.5 35,19.5 31,23" fill="#a8a29e" />
      <rect x="8" y="6" width="23" height="17" rx="2" fill="#e7e5e4" />
      {/* Visor */}
      <rect x="11" y="10" width="17" height="9" rx="2.5" fill="#0c1220" />
      <rect className="pc-eye" x="15" y="12.5" width="3" height="4" rx="0.8" fill="#5eead4" />
      <rect className="pc-eye" x="22" y="12.5" width="3" height="4" rx="0.8" fill="#5eead4" />

      {/* Antenna: glows green while speaking */}
      <rect x="20" y="-3" width="1.6" height="6" fill="#a8a29e" />
      <circle
        className={isSpeaking ? 'pc-bulb is-speaking' : 'pc-bulb'}
        cx="20.8"
        cy="-4.5"
        r="2.6"
        fill={isSpeaking ? '#34d399' : color}
      />
    </svg>
  );
}

function PlayerCharacter({ player, isMe, isSpeaking = false, videoStream = null, emote = null }) {
  const [isMoving, setIsMoving] = useState(false);
  const [facingRight, setFacingRight] = useState(true);
  const prevPos = useRef({ x: player.x, y: player.y });
  const videoRef = useRef(null);

  const idleTimerRef = useRef(null);

  // Walk animation follows actual position changes, not just the last input:
  // if the character hasn't moved for a short moment, it goes idle even when
  // no explicit "stopped" update arrives.
  useEffect(() => {
    const movedX = player.x - prevPos.current.x;
    const movedY = player.y - prevPos.current.y;
    const hasMoved = Math.abs(movedX) > 0.1 || Math.abs(movedY) > 0.1;
    const inputStopped = player.dx === 0 && player.dy === 0;

    clearTimeout(idleTimerRef.current);
    if (hasMoved && !inputStopped) {
      setIsMoving(true);
      // Server ticks every 100ms; no new position for ~250ms means we stopped.
      idleTimerRef.current = setTimeout(() => setIsMoving(false), 250);
    } else {
      setIsMoving(false);
    }

    const faceDx = player.dx ? player.dx : movedX;
    if (faceDx > 0) {
      setFacingRight(true);
    } else if (faceDx < 0) {
      setFacingRight(false);
    }

    prevPos.current = { x: player.x, y: player.y };
  }, [player.x, player.y, player.dx, player.dy]);

  useEffect(() => () => clearTimeout(idleTimerRef.current), []);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = videoStream || null;
    }
  }, [videoStream]);

  const bodyColor = player.bodyColor || (isMe ? '#f59e0b' : '#a78bfa');
  const hasVideo = !!videoStream;
  const name = player.displayName || player.id.slice(0, 5);
  const emoteIcon = emote ? EMOTES.find((e) => e.id === emote.id)?.icon : null;

  return (
    <div
      className={`pc-root ${isMe ? 'is-me' : ''} ${isSpeaking ? 'is-speaking' : ''}`}
      style={{
        left: player.x,
        top: player.y,
        zIndex: Math.round(player.y) + 50,
        '--pc-color': bodyColor,
      }}
    >
      {/* Video tile — floats above the name tag when the camera is on */}
      {hasVideo && (
        <div className="pc-video">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={isMe}
            style={{ transform: isMe ? 'scaleX(-1)' : 'none' }}
          />
        </div>
      )}

      {/* Name tag */}
      <div className="pc-tag">
        {isSpeaking && (
          <span className="pc-tag-voice" aria-label="Speaking">
            <i /><i /><i />
          </span>
        )}
        <span className="pc-tag-name">{name}</span>
        {isMe && <span className="pc-tag-you">You</span>}
      </div>

      {/* Reaction bubble; keyed by time so a repeat replays the pop */}
      {emoteIcon && (
        <div key={emote.at} className="pc-emote" role="status" aria-label={`${name} reacted`}>
          <span aria-hidden="true">{emoteIcon}</span>
        </div>
      )}

      {/* Ground marker: a ring in the avatar colour, only under your own robot */}
      {isMe && <div className="pc-ring" aria-hidden="true" />}

      <div className={`pc-body ${isMoving ? 'is-moving' : 'is-idle'}`} style={{ transform: `scaleX(${facingRight ? 1 : -1})` }}>
        <RobotSprite color={bodyColor} isMoving={isMoving} isSpeaking={isSpeaking} />
      </div>
    </div>
  );
}

export default PlayerCharacter;
