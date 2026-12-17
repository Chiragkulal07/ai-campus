import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { ReactFlow, Background, Panel, useNodesState, useReactFlow, useNodesInitialized, Handle, Position } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './roadmap.css';
import { API_URL } from './config';
import { readJson } from './utils';

const NODE_WIDTH = 230;

// Assigns each node an (x, y) position based on its depth in the
// dependency graph (longest path from any root), so prerequisites
// always sit above what depends on them — the path reads top to bottom.
function computeLayout(nodes, edges) {
  const level = {};
  nodes.forEach((n) => { level[n.id] = 0; });
  for (let i = 0; i < nodes.length; i++) {
    edges.forEach((e) => {
      if (level[e.target] < level[e.source] + 1) level[e.target] = level[e.source] + 1;
    });
  }
  const rows = {};
  nodes.forEach((n) => {
    const lvl = level[n.id];
    if (!rows[lvl]) rows[lvl] = [];
    rows[lvl].push(n.id);
  });

  const xGap = NODE_WIDTH + 56, yGap = 200;
  const positions = {};
  Object.keys(rows).forEach((lvl) => {
    const ids = rows[lvl];
    ids.forEach((id, i) => {
      positions[id] = { x: i * xGap - ((ids.length - 1) * xGap) / 2, y: Number(lvl) * yGap };
    });
  });
  return positions;
}

// Computes passed vs selected vs ahead based on graph dependencies and the
// currently selected step ("you are here" on the route).
function computeNodeStatuses(nodes, edges, selectedNodeId) {
  const level = {};
  nodes.forEach((n) => { level[n.id] = 0; });
  for (let i = 0; i < nodes.length; i++) {
    edges.forEach((e) => {
      if (level[e.target] < level[e.source] + 1) {
        level[e.target] = level[e.source] + 1;
      }
    });
  }

  // If nothing is selected yet, starting nodes (level 0) are 'current', deeper ones 'locked'
  if (!selectedNodeId) {
    const statuses = {};
    nodes.forEach((n) => {
      statuses[n.id] = level[n.id] === 0 ? 'current' : 'locked';
    });
    return { statuses, level };
  }

  // Find all upstream ancestors of selectedNodeId (backward BFS)
  const ancestors = new Set();
  const bwdQueue = [selectedNodeId];
  while (bwdQueue.length > 0) {
    const curr = bwdQueue.shift();
    edges.forEach((e) => {
      if (e.target === curr && !ancestors.has(e.source)) {
        ancestors.add(e.source);
        bwdQueue.push(e.source);
      }
    });
  }

  // Find all downstream descendants of selectedNodeId (forward BFS)
  const descendants = new Set();
  const fwdQueue = [selectedNodeId];
  while (fwdQueue.length > 0) {
    const curr = fwdQueue.shift();
    edges.forEach((e) => {
      if (e.source === curr && !descendants.has(e.target)) {
        descendants.add(e.target);
        fwdQueue.push(e.target);
      }
    });
  }

  const selectedLevel = level[selectedNodeId] ?? 0;
  const statuses = {};

  nodes.forEach((n) => {
    if (n.id === selectedNodeId) {
      statuses[n.id] = 'current';
    } else if (ancestors.has(n.id) || level[n.id] < selectedLevel) {
      statuses[n.id] = 'completed';
    } else if (descendants.has(n.id) || level[n.id] > selectedLevel) {
      statuses[n.id] = 'locked';
    } else {
      statuses[n.id] = 'available';
    }
  });

  return { statuses, level };
}

function getCleanDomain(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return 'resource';
  }
}

const SUGGESTED_TOPICS = ['Machine Learning', 'Full-Stack Web Dev', 'System Design', 'UI/UX Design', 'Data Engineering', 'DevOps & Cloud'];

// A step on the route: station marker, step number, title and a short description.
function RoadmapNode({ data }) {
  const { label, description, stepNumber, status = 'locked', isSelected, level = 0 } = data;

  return (
    <div
      className={`rm-node status-${status} ${isSelected ? 'is-selected' : ''}`}
      style={{ '--enter-delay': `${120 + level * 90}ms`, width: NODE_WIDTH }}
    >
      <Handle type="target" position={Position.Top} className="rm-node-handle" />
      <div className="rm-node-head">
        <span className="rm-node-station" aria-hidden="true" />
        <span className="rm-node-step">Step {stepNumber}</span>
        {isSelected && <span className="rm-node-here">You are here</span>}
      </div>
      <h4 className="rm-node-title">{label}</h4>
      {description && <p className="rm-node-desc">{description}</p>}
      <Handle type="source" position={Position.Bottom} className="rm-node-handle" />
    </div>
  );
}

const nodeTypes = {
  roadmapNode: RoadmapNode,
  default: RoadmapNode,
};

// Readable zoom for the step cards; the whole route never shrinks below this on load.
const READ_ZOOM = 0.95;

function RoadmapCanvasControls({ selectedNodeId }) {
  const { getNode, getNodes, getZoom, setCenter, fitView } = useReactFlow();
  const nodesReady = useNodesInitialized();
  const openedRef = useRef(false);
  const followedRef = useRef(selectedNodeId);

  // Opening view: frame the first few steps at a readable size instead of
  // squeezing the whole (often very tall) route onto one screen.
  useEffect(() => {
    if (!nodesReady || openedRef.current) return;
    openedRef.current = true;
    const all = getNodes();
    const top = Math.min(...all.map((n) => n.position.y));
    const firstRows = all.filter((n) => n.position.y <= top + 400);
    fitView({ nodes: firstRows, padding: 0.35, minZoom: 0.6, maxZoom: READ_ZOOM });
  }, [nodesReady, getNodes, fitView]);

  // Keep the selected step in view when it changes (card click or prev/next).
  useEffect(() => {
    if (!nodesReady || !openedRef.current || !selectedNodeId) return;
    if (followedRef.current === selectedNodeId) return; // first step is already framed by the opening view
    followedRef.current = selectedNodeId;
    const node = getNode(selectedNodeId);
    if (!node) return;
    const width = node.measured?.width || NODE_WIDTH;
    const height = node.measured?.height || 120;
    setCenter(node.position.x + width / 2, node.position.y + height / 2, {
      zoom: Math.max(getZoom(), 0.6),
      duration: 450,
    });
  }, [selectedNodeId, nodesReady, getNode, getZoom, setCenter]);

  const zoomAroundSelected = (direction) => {
    const node = selectedNodeId ? getNode(selectedNodeId) : null;
    if (!node) {
      fitView({ duration: 400, padding: 0.12 });
      return;
    }

    const width = node.measured?.width || NODE_WIDTH;
    const height = node.measured?.height || 110;
    const centerX = (node.positionAbsolute?.x ?? node.position.x) + width / 2;
    const centerY = (node.positionAbsolute?.y ?? node.position.y) + height / 2;
    const zoom = Math.min(2, Math.max(0.25, getZoom() + direction * 0.2));

    setCenter(centerX, centerY, { zoom, duration: 350 });
  };

  return (
    <Panel position="bottom-left" className="rm-canvas-controls">
      <button type="button" aria-label="Zoom in on selected step" title="Zoom in" onClick={() => zoomAroundSelected(1)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
      </button>
      <button type="button" aria-label="Zoom out from selected step" title="Zoom out" onClick={() => zoomAroundSelected(-1)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12" /></svg>
      </button>
      <button type="button" aria-label="Show the whole roadmap" title="Show the whole roadmap" onClick={() => fitView({ duration: 400, padding: 0.12 })}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 3H5a2 2 0 0 0-2 2v3" />
          <path d="M16 3h3a2 2 0 0 1 2 2v3" />
          <path d="M8 21H5a2 2 0 0 1-2-2v-3" />
          <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
        </svg>
      </button>
    </Panel>
  );
}

// The three stages of the lab drawn as stops on a line.
function StageRoute({ stage }) {
  const stops = ['Topic', 'Questions', 'Roadmap'];
  return (
    <ol className="rm-stages" aria-label="Progress">
      {stops.map((label, i) => {
        const state = i < stage ? 'is-passed' : i === stage ? 'is-current' : '';
        return (
          <li key={label} className={`rm-stage ${state}`} aria-current={i === stage ? 'step' : undefined}>
            <span className="rm-stage-dot" aria-hidden="true" />
            <span className="rm-stage-label">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

// Cycles through status messages while the LLM/resource fetch is running.
const LOADING_MESSAGES_QUESTIONS = [
  'Reading your topic…',
  'Writing a few questions about where you are starting from…'
];
const LOADING_MESSAGES_ROADMAP = [
  'Laying out your steps…',
  'Ordering them from first principles to your goal…',
  'Checking prerequisites between steps…'
];

function InteractiveLoader({ messages, title }) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setIndex((i) => (i + 1) % messages.length);
    }, 2600);
    return () => clearInterval(interval);
  }, [messages]);

  const points = [[20, 70], [80, 30], [140, 62], [200, 24], [260, 50]];

  return (
    <div className="rm-loader" role="status" aria-live="polite">
      <svg className="rm-loader-svg" viewBox="0 0 280 96" aria-hidden="true">
        <path className="rm-loader-track" d="M20 70 C 50 70, 50 30, 80 30 S 110 62, 140 62 S 170 24, 200 24 S 230 50, 260 50" />
        <path className="rm-loader-path" d="M20 70 C 50 70, 50 30, 80 30 S 110 62, 140 62 S 170 24, 200 24 S 230 50, 260 50" pathLength="100" />
        {points.map(([cx, cy], i) => (
          <g key={i} className="rm-loader-node" style={{ '--i': i }}>
            <circle className="rm-loader-halo" cx={cx} cy={cy} r="9" />
            <circle className="rm-loader-dot" cx={cx} cy={cy} r="4.5" />
          </g>
        ))}
      </svg>
      <h3 className="rm-loader-title">{title}</h3>
      <p key={index} className="rm-loader-text">{messages[index]}</p>
    </div>
  );
}

function ArrowRight() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </svg>
  );
}

function ResourceList({ title, items, kind }) {
  return (
    <section className="rm-res-group">
      <h4 className="rm-res-heading">
        {title}
        <span className="rm-res-count">{items.length}</span>
      </h4>
      <ul className="rm-res-list">
        {items.map((item, i) => (
          <li key={i}>
            <a href={item.url} target="_blank" rel="noreferrer" className={`rm-res-item is-${kind}`}>
              <span className="rm-res-icon" aria-hidden="true">
                {kind === 'video' ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="7 4 20 12 7 20 7 4" /></svg>
                ) : (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                    <line x1="16" y1="13" x2="8" y2="13" />
                    <line x1="16" y1="17" x2="8" y2="17" />
                  </svg>
                )}
              </span>
              <span className="rm-res-body">
                <span className="rm-res-title">{item.title}</span>
                <span className="rm-res-domain">{kind === 'video' ? 'youtube.com' : getCleanDomain(item.url)}</span>
              </span>
              <svg className="rm-res-out" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="7" y1="17" x2="17" y2="7" />
                <polyline points="7 7 17 7 17 17" />
              </svg>
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RoadmapLab({ token, onExit, backLabel = 'Back' }) {
  const [phase, setPhase] = useState('topic'); // topic | questions | loading | result | error
  const [loadingKind, setLoadingKind] = useState('questions'); // 'questions' | 'roadmap'
  const [topic, setTopic] = useState('');
  const [sessionId, setSessionId] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState([]);
  const [roadmap, setRoadmap] = useState(null);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [resources, setResources] = useState([]);
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [resourcesDone, setResourcesDone] = useState(false);

  const resetSession = () => {
    setPhase('topic');
    setRoadmap(null);
    setSelectedNodeId(null);
    setSessionId(null);
    setQuestions([]);
    setAnswers([]);
    setNodes([]);
    setResources([]);
    setResourcesDone(false);
    setErrorMsg('');
  };

  const requestIdRef = useRef(0);
  const abortRef = useRef(null);

  const beginRequest = () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    requestIdRef.current += 1;
    return { id: requestIdRef.current, signal: controller.signal };
  };

  const cancelLoading = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    requestIdRef.current += 1; // invalidate any in-flight response
    setPhase(loadingKind === 'roadmap' ? 'questions' : 'topic');
  };

  // Abort any in-flight request if the user leaves the lab.
  useEffect(() => () => abortRef.current?.abort(), []);

  const friendlyError = (err) => {
    const msg = err?.message || 'Something went wrong.';
    if (msg === 'Failed to fetch') return 'The server could not be reached. Check your connection and try again.';
    return msg.charAt(0).toUpperCase() + msg.slice(1);
  };

  const handleStart = async (e) => {
    e.preventDefault();
    if (!topic.trim()) return;
    setLoadingKind('questions');
    setPhase('loading');
    setErrorMsg('');
    const { id, signal } = beginRequest();
    try {
      const res = await fetch(`${API_URL}/roadmap/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ topic: topic.trim() }),
        signal,
      });
      const data = await readJson(res);
      if (id !== requestIdRef.current) return;
      if (!res.ok || !Array.isArray(data.questions)) throw new Error(data.error || 'Could not start a roadmap for this topic.');
      setSessionId(data.sessionId);
      setQuestions(data.questions);
      setAnswers(new Array(data.questions.length).fill(''));
      setPhase('questions');
    } catch (err) {
      if (id !== requestIdRef.current || err.name === 'AbortError') return;
      setErrorMsg(friendlyError(err));
      setPhase('error');
    }
  };

  const handleSubmitAnswers = async (e) => {
    e.preventDefault();
    setLoadingKind('roadmap');
    setPhase('loading');
    setErrorMsg('');
    const { id, signal } = beginRequest();
    try {
      const res = await fetch(`${API_URL}/roadmap/${sessionId}/answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ answers }),
        signal,
      });
      const data = await readJson(res);
      if (id !== requestIdRef.current) return;
      if (!res.ok || !data.roadmap?.nodes) throw new Error(data.error || 'Could not generate the roadmap. Please try again.');
      setRoadmap(data.roadmap);
      setSelectedNodeId(data.roadmap.nodes[0]?.id || null);
      const positions = computeLayout(data.roadmap.nodes, data.roadmap.edges);
      setNodes(data.roadmap.nodes.map((node) => ({
        id: node.id,
        position: positions[node.id] || { x: 0, y: 0 },
        data: { label: node.label }
      })));
      setResources(data.resources || []);
      setResourcesDone(false);
      setPhase('result');
    } catch (err) {
      if (id !== requestIdRef.current || err.name === 'AbortError') return;
      setErrorMsg(friendlyError(err));
      setPhase('error');
    }
  };

  // Poll for resources after the roadmap is shown — they're generated in the
  // background on the server and arrive a few seconds after the initial response.
  useEffect(() => {
    if (phase !== 'result' || !sessionId) return;
    if (resources.length > 0) return; // already have them, stop polling

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 15; // ~45s total at 3s intervals, then give up

    const poll = async () => {
      if (cancelled) return;
      if (attempts >= maxAttempts) { setResourcesDone(true); return; }
      attempts += 1;
      try {
        const res = await fetch(`${API_URL}/roadmap/${sessionId}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await readJson(res);
        if (!cancelled && data.resources && data.resources.length > 0) {
          setResources(data.resources);
          return; // stop polling, we got them
        }
      } catch (err) {
        console.error('resource poll failed:', err.message);
      }
      if (!cancelled) setTimeout(poll, 3000);
    };

    const timer = setTimeout(poll, 3000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [phase, sessionId, resources.length, token]);

  const nodeStatusInfo = useMemo(() => {
    if (!roadmap?.nodes || !roadmap?.edges) return { statuses: {}, level: {} };
    return computeNodeStatuses(roadmap.nodes, roadmap.edges, selectedNodeId);
  }, [roadmap, selectedNodeId]);

  // Panning limits: the roadmap's own bounds plus a margin, so scrolling can
  // never push every step off screen and leave an empty canvas.
  const panBounds = useMemo(() => {
    if (!nodes.length) return undefined;
    const xs = nodes.map((n) => n.position.x);
    const ys = nodes.map((n) => n.position.y);
    const marginX = 360, marginY = 220;
    return [
      [Math.min(...xs) - marginX, Math.min(...ys) - 120],
      [Math.max(...xs) + NODE_WIDTH + marginX, Math.max(...ys) + 160 + marginY],
    ];
  }, [nodes]);

  const flowNodes = useMemo(() => {
    return nodes.map((node, idx) => {
      const fullNode = roadmap?.nodes.find((n) => n.id === node.id);
      const isSelected = selectedNodeId === node.id;
      const status = nodeStatusInfo.statuses[node.id] || (isSelected ? 'current' : 'locked');

      return {
        ...node,
        type: 'roadmapNode',
        ariaLabel: `Step ${idx + 1}: ${node.data?.label || fullNode?.label || node.id}`,
        data: {
          label: node.data?.label || fullNode?.label || node.id,
          description: fullNode?.description || '',
          stepNumber: idx + 1,
          status,
          isSelected,
          level: nodeStatusInfo.level[node.id] ?? 0,
        },
      };
    });
  }, [nodes, selectedNodeId, roadmap, nodeStatusInfo]);

  const flowEdges = useMemo(() => {
    if (!roadmap) return [];
    return roadmap.edges.map((e, i) => {
      const sourceStatus = nodeStatusInfo.statuses[e.source];
      const targetStatus = nodeStatusInfo.statuses[e.target];
      let kind = 'next';
      if (sourceStatus === 'completed' && (targetStatus === 'completed' || targetStatus === 'current')) kind = 'done';
      else if (sourceStatus === 'current') kind = 'active';
      else if (sourceStatus === 'locked') kind = 'locked';

      const sourceLevel = nodeStatusInfo.level[e.source] ?? 0;
      return {
        id: `e-${i}`,
        source: e.source,
        target: e.target,
        type: 'smoothstep',
        pathOptions: { borderRadius: 14 },
        className: `rm-edge rm-edge-${kind}`,
        // Two delays: edge draw-in, then (active edges only) the dash flow after it finishes.
        style: { animationDelay: `${260 + sourceLevel * 90}ms, ${1060 + sourceLevel * 90}ms` },
      };
    });
  }, [roadmap, nodeStatusInfo]);

  const onNodeClick = useCallback((_, node) => setSelectedNodeId(node.id), []);

  const selectedNode = roadmap?.nodes.find((n) => n.id === selectedNodeId);
  const selectedResources = resources.find((r) => r.nodeId === selectedNodeId);
  const selectedStepIndex = roadmap?.nodes.findIndex((n) => n.id === selectedNodeId) ?? -1;
  const totalSteps = roadmap?.nodes?.length || 0;
  const goToStep = (index) => {
    const target = roadmap?.nodes[index];
    if (target) setSelectedNodeId(target.id);
  };

  const stage = phase === 'result' ? 2
    : phase === 'questions' ? 1
    : phase === 'loading' || phase === 'error' ? (loadingKind === 'roadmap' ? 1 : 0)
    : 0;
  const answeredCount = answers.filter((a) => a.trim()).length;

  return (
    <div className={`roadmap-container ${phase === 'result' ? 'phase-result' : 'phase-form'}`}>
      {/* Top bar */}
      <header className="rm-topbar">
        <div className="rm-topbar-main">
          {phase === 'result' && roadmap ? (
            <>
              <p className="rm-kicker">Roadmap Lab</p>
              <h2 className="rm-title">{topic}</h2>
            </>
          ) : (
            <h2 className="rm-title rm-title-sm">Roadmap Lab</h2>
          )}
        </div>
        <StageRoute stage={stage} />
        <div className="rm-topbar-actions">
          {phase === 'result' && (
            <button type="button" onClick={resetSession} className="rm-btn rm-btn-ghost">
              New topic
            </button>
          )}
          <button type="button" onClick={onExit} className="rm-btn rm-btn-ghost">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
            {backLabel}
          </button>
        </div>
      </header>

      {/* Phase 1: Topic */}
      {phase === 'topic' && (
        <div className="rm-scroll">
          <form onSubmit={handleStart} className="rm-topic">
            <label htmlFor="rm-topic-input" className="rm-topic-lead">I want to learn</label>
            <input
              id="rm-topic-input"
              className="rm-topic-input"
              placeholder="a skill or subject"
              maxLength={80}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              autoComplete="off"
              autoFocus
            />
            <div className="rm-suggest">
              <span className="rm-suggest-label" id="rm-suggest-label">Or start with</span>
              <div className="rm-suggest-list" role="group" aria-labelledby="rm-suggest-label">
                {SUGGESTED_TOPICS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className={`rm-chip ${topic === suggestion ? 'is-active' : ''}`}
                    aria-pressed={topic === suggestion}
                    onClick={() => setTopic(suggestion)}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
            <div className="rm-topic-actions">
              <button type="submit" disabled={!topic.trim()} className="rm-btn rm-btn-primary rm-btn-lg">
                Continue
                <ArrowRight />
              </button>
              <p className="rm-hint">Next, you’ll answer a few short questions so the roadmap fits your level and goals.</p>
            </div>
          </form>
        </div>
      )}

      {/* Phase 2: Questions */}
      {phase === 'questions' && (
        <div className="rm-scroll">
          <form onSubmit={handleSubmitAnswers} className="rm-questions">
            <div className="rm-questions-intro">
              <p className="rm-questions-topic">{topic}</p>
              <h3 className="rm-heading">Tell us where you’re starting from</h3>
              <p className="rm-body">
                Answer what you can. Blank answers are fine; the roadmap just becomes more general.
              </p>
              <p className="rm-answered" aria-live="polite">
                {answeredCount} of {questions.length} answered
              </p>
            </div>

            <div className="rm-questions-main">
              <ol className="rm-qlist">
                {questions.map((q, i) => (
                  <li key={i} className={`rm-q ${answers[i]?.trim() ? 'is-answered' : ''}`}>
                    <span className="rm-q-num" aria-hidden="true">{i + 1}</span>
                    <div className="rm-q-body">
                      <label htmlFor={`rm-q-${i}`} className="rm-q-text">{q}</label>
                      <textarea
                        id={`rm-q-${i}`}
                        rows={1}
                        className="rm-q-input"
                        placeholder="Type your answer"
                        value={answers[i]}
                        onChange={(e) => {
                          const next = [...answers];
                          next[i] = e.target.value;
                          setAnswers(next);
                          e.target.style.height = 'auto';
                          e.target.style.height = `${e.target.scrollHeight}px`;
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            const nextField = document.getElementById(`rm-q-${i + 1}`);
                            if (nextField) nextField.focus();
                            else e.currentTarget.form.requestSubmit();
                          }
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ol>

              <div className="rm-questions-actions">
                <button type="button" onClick={() => setPhase('topic')} className="rm-btn rm-btn-ghost">
                  Change topic
                </button>
                <button type="submit" className="rm-btn rm-btn-primary rm-btn-lg">
                  Build my roadmap
                  <ArrowRight />
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Phase 3: Loading */}
      {phase === 'loading' && (
        <div className="rm-center">
          <InteractiveLoader
            key={loadingKind}
            title={loadingKind === 'questions' ? `Getting ready for ${topic}` : `Building your ${topic} roadmap`}
            messages={loadingKind === 'questions' ? LOADING_MESSAGES_QUESTIONS : LOADING_MESSAGES_ROADMAP}
          />
          <button type="button" onClick={cancelLoading} className="rm-btn rm-btn-ghost rm-loader-cancel">
            Cancel
          </button>
        </div>
      )}

      {/* Phase 4: Error */}
      {phase === 'error' && (
        <div className="rm-center">
          <div className="rm-error" role="alert">
            <h3 className="rm-heading">
              {loadingKind === 'roadmap' ? 'Your roadmap couldn’t be built' : 'Questions for this topic couldn’t be prepared'}
            </h3>
            <p className="rm-body">{errorMsg}</p>
            <div className="rm-error-actions">
              <button type="button" onClick={() => setPhase(loadingKind === 'roadmap' ? 'questions' : 'topic')} className="rm-btn rm-btn-primary">
                Try again
              </button>
              <button type="button" onClick={onExit} className="rm-btn rm-btn-ghost">
                {backLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Phase 5: Result */}
      {phase === 'result' && roadmap && (
        <div className="rm-result">
          <div className="rm-canvas">
            <div className="rm-flow">
              <ReactFlow
                nodes={flowNodes}
                edges={flowEdges}
                nodeTypes={nodeTypes}
                onNodeClick={onNodeClick}
                onNodesChange={onNodesChange}
                nodesDraggable
                minZoom={0.25}
                maxZoom={2}
                panOnScroll
                translateExtent={panBounds}
                panOnScrollSpeed={0.8}
                zoomOnPinch
                colorMode="dark"
                proOptions={{ hideAttribution: true }}
              >
                <Background color="rgba(231, 229, 228, 0.06)" gap={24} size={1.1} />
                <Panel position="top-left" className="rm-legend">
                  <span className="rm-legend-item"><span className="rm-legend-dot is-passed" />Before this step</span>
                  <span className="rm-legend-item"><span className="rm-legend-dot is-here" />Selected</span>
                  <span className="rm-legend-item"><span className="rm-legend-dot is-ahead" />Comes later</span>
                </Panel>
                <RoadmapCanvasControls selectedNodeId={selectedNodeId} />
              </ReactFlow>
            </div>
          </div>

          <aside className="rm-detail" aria-label="Step details">
            {!selectedNode && (
              <div className="rm-detail-empty">
                <h3 className="rm-heading">Pick a step</h3>
                <p className="rm-body">Select any step on the roadmap to see what it covers and where to learn it.</p>
              </div>
            )}

            {selectedNode && (
              <div key={selectedNode.id} className="rm-detail-inner">
                <div className="rm-detail-nav">
                  <span className="rm-detail-count">
                    Step {selectedStepIndex + 1} <span className="rm-detail-of">of {totalSteps}</span>
                  </span>
                  <div className="rm-detail-arrows">
                    <button
                      type="button"
                      className="rm-icon-btn"
                      aria-label="Previous step"
                      disabled={selectedStepIndex <= 0}
                      onClick={() => goToStep(selectedStepIndex - 1)}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg>
                    </button>
                    <button
                      type="button"
                      className="rm-icon-btn"
                      aria-label="Next step"
                      disabled={selectedStepIndex >= totalSteps - 1}
                      onClick={() => goToStep(selectedStepIndex + 1)}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>
                    </button>
                  </div>
                </div>

                <div className="rm-track" aria-hidden="true">
                  {roadmap.nodes.map((n, i) => (
                    <span
                      key={n.id}
                      className={`rm-track-seg ${i === selectedStepIndex ? 'is-here' : nodeStatusInfo.statuses[n.id] === 'completed' ? 'is-passed' : ''}`}
                    />
                  ))}
                </div>

                <h3 className="rm-detail-title">{selectedNode.label}</h3>
                {selectedNode.description && <p className="rm-detail-desc">{selectedNode.description}</p>}

                <div className="rm-resources">
                  {!selectedResources?.youtube?.length && !selectedResources?.articles?.length ? (
                    // Resources arrive as one batch: once any exist (or polling gave up),
                    // an empty step means there is nothing for it, not that it's still loading.
                    resourcesDone || resources.length > 0 ? (
                      <p className="rm-res-empty">No videos or articles were found for this step. Try searching for “{selectedNode.label}” directly.</p>
                    ) : (
                      <div className="rm-res-loading" role="status">
                        <p className="rm-res-loading-text">
                          <span className="rm-spin" aria-hidden="true" />
                          Finding videos and articles for this step…
                        </p>
                        <div className="rm-skeleton" />
                        <div className="rm-skeleton" />
                        <div className="rm-skeleton" />
                      </div>
                    )
                  ) : (
                    <>
                      {selectedResources?.youtube?.length > 0 && (
                        <ResourceList title="Watch" items={selectedResources.youtube} kind="video" />
                      )}
                      {selectedResources?.articles?.length > 0 && (
                        <ResourceList title="Read" items={selectedResources.articles} kind="article" />
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

export default RoadmapLab;
