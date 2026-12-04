import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  ROYALE_HEIGHT,
  ROYALE_WIDTH,
  buildTaperedCapsuleVertices,
  collideCirclePolygon,
  getTankSpeedScale,
  getTankTurnRate,
  lerpAngle,
  PHYSICS_TICK_HZ,
  ROYALE_OBSTACLES,
  ROYALE_RIM_VERTICES,
  polygonCentroid,
  buildRimWallPolygons,
  stepTankDriveVelocity,
  TANK_CONFIG,
  TANK_DEFAULT_SPEED,
  TANK_MAPS,
  transformPolygon,
  type GameModeId,
  type GameSnapshot,
  type PlayerInfo,
  type RoomPhase,
  type TankDriftPreset,
  type TankEmoteId,
  type TankMapId,
  type Vec2,
} from '@action24/shared';
import { inputManager } from '../input/InputManager';
import { socketClient } from '../network/SocketClient';
import {
  type ActiveTankEmoteVisual,
  drawArena,
  ParticleSystem,
  SkidMarkSystem,
  triggerTankRecoil,
  type VictoryDanceVisual,
} from './drawArena';
import { soundEngine } from './SoundEngine';

export interface GameCanvasProps {
  players: PlayerInfo[];
  localPlayerId: string | null;
  onSnapshotUpdate?: (snapshot: GameSnapshot) => void;
  onSpectatorTargetChange?: (targetId: string | null) => void;
}

interface CanvasViewportSize {
  width: number;
  height: number;
  dpr: number;
}

interface SoccerDragState {
  pointerId: number;
  startX: number;
  startY: number;
  angle: number;
  power: number;
}

const SOCCER_DRAG_MIN_PX = 10;
const SOCCER_DRAG_MAX_PX = 110;
const SOCCER_FLICK_MIN_POWER = 0.08;
const EMOTE_DURATION_MS = 850;
const EMOTE_KEY_MAP: Record<string, TankEmoteId> = {
  Digit1: 'spin',
  Digit2: 'hop',
  Digit3: 'wave',
  Digit4: 'salute',
};

interface ActiveEmoteState {
  emote: TankEmoteId;
  startedAtMs: number;
  popped: boolean;
}

interface PredictedTankState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  mapId: string | undefined;
}

interface PendingTankInput {
  seq: number;
  moveX: number;
  moveY: number;
  angle: number;
  dtSec: number;
}

interface VictorySequenceState {
  active: boolean;
  startedAtMs: number;
  mode: GameModeId;
  winnerId: string | null;
  winnerX: number;
  winnerY: number;
  baseAngle: number;
  winnerColor: string;
  wave2Fired: boolean;
  muzzlePopFired: boolean;
  lastAmbientMs: number;
}

function createInitialVictoryState(): VictorySequenceState {
  return {
    active: false,
    startedAtMs: 0,
    mode: 'tank',
    winnerId: null,
    winnerX: ARENA_WIDTH / 2,
    winnerY: ARENA_HEIGHT / 2,
    baseAngle: 0,
    winnerColor: '#EAB308',
    wave2Fired: false,
    muzzlePopFired: false,
    lastAmbientMs: 0,
  };
}

function selectWinningTank(
  snapshot: GameSnapshot,
  players: PlayerInfo[]
): GameSnapshot['entities'][number] | null {
  const tanks = snapshot.entities.filter((e) => e.kind === 'tank');
  if (tanks.length === 0) return null;

  const aliveTanks = tanks.filter((e) => e.hp === undefined || e.hp > 0);
  const candidates = aliveTanks.length > 0 ? aliveTanks : tanks;

  let winningTeam: 0 | 1 | null = null;
  if (snapshot.teamMode && snapshot.teamScores) {
    if (snapshot.teamScores[0] > snapshot.teamScores[1]) winningTeam = 0;
    else if (snapshot.teamScores[1] > snapshot.teamScores[0]) winningTeam = 1;
  }

  let best = candidates[0];
  let bestScore = -Infinity;
  let bestTeamMatch = -1;

  for (const tank of candidates) {
    const ownerKey = tank.ownerId ?? tank.id;
    const score = snapshot.scores[ownerKey] ?? 0;
    const playerTeam = tank.team ?? players.find((p) => p.id === ownerKey)?.team;
    const teamMatch = winningTeam !== null && playerTeam === winningTeam ? 1 : 0;

    if (teamMatch > bestTeamMatch || (teamMatch === bestTeamMatch && score > bestScore)) {
      best = tank;
      bestScore = score;
      bestTeamMatch = teamMatch;
    }
  }

  return best;
}

type ClientTankObstacle =
  | { kind: 'circle'; x: number; y: number; radius: number }
  | { kind: 'poly'; points: ReadonlyArray<Vec2>; centroid: Vec2 };

const TANK_OBSTACLE_CACHE = new Map<TankMapId, ClientTankObstacle[]>();
const TANK_ARENA_WALL_THICKNESS = 24;
const ROYALE_OBSTACLES_CACHE: ClientTankObstacle[] = [
  ...buildRimWallPolygons(ROYALE_RIM_VERTICES),
  ...ROYALE_OBSTACLES.map((obstacle) => [...obstacle.points]),
].map((points) => ({ kind: 'poly', points, centroid: polygonCentroid(points) }));

function getTankObstaclesForMap(mapId: string | undefined): ReadonlyArray<ClientTankObstacle> {
  if (!mapId || !(mapId in TANK_MAPS)) {
    return [];
  }
  const typedId = mapId as TankMapId;
  const cached = TANK_OBSTACLE_CACHE.get(typedId);
  if (cached) {
    return cached;
  }

  const mapDef = TANK_MAPS[typedId];
  const colliders: ClientTankObstacle[] = [];
  for (const obs of mapDef.obstacles) {
    if (obs.kind === 'circle') {
      colliders.push({ kind: 'circle', x: obs.x, y: obs.y, radius: obs.radius });
    } else if (obs.kind === 'capsule') {
      const pts = buildTaperedCapsuleVertices(
        obs.ax,
        obs.ay,
        obs.rA,
        obs.bx,
        obs.by,
        obs.rB,
        10
      );
      colliders.push({ kind: 'poly', points: pts, centroid: polygonCentroid(pts) });
    } else {
      colliders.push({
        kind: 'poly',
        points: obs.points,
        centroid: polygonCentroid(obs.points),
      });
    }
  }
  TANK_OBSTACLE_CACHE.set(typedId, colliders);
  return colliders;
}

function isPointInConvexPolygon(px: number, py: number, pts: ReadonlyArray<Vec2>): boolean {
  let sign = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    if (Math.abs(cross) < 1e-6) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return sign !== 0;
}

function getDynamicTankPolygons(snapshot: GameSnapshot): Vec2[][] {
  const mapState = snapshot.tankMapState;
  if (!mapState) {
    return [];
  }
  const polys: Vec2[][] = [];
  for (const r of mapState.rotators) {
    for (const localPoly of r.localPolygons) {
      if (localPoly.length >= 3) {
        polys.push(transformPolygon(localPoly, r.pivot, r.angle));
      }
    }
  }
  for (const gate of mapState.gates) {
    if ((gate.phase === 'closed' || gate.phase === 'opening') && gate.polygon.length >= 3) {
      polys.push(gate.polygon);
    }
  }
  return polys;
}

function getDynamicRoyalePolygons(snapshot: GameSnapshot): Vec2[][] {
  const state = snapshot.royaleState;
  if (!state) return [];
  const polygons: Vec2[][] = [];
  for (const rotator of state.rotators) {
    for (const localPolygon of rotator.localPolygons) {
      polygons.push(localPolygon.map((point) => ({
        x: rotator.pivot.x + point.x * Math.cos(rotator.angle) - point.y * Math.sin(rotator.angle),
        y: rotator.pivot.y + point.x * Math.sin(rotator.angle) + point.y * Math.cos(rotator.angle),
      })));
    }
  }
  for (const gate of state.gates) {
    if (gate.phase === 'closed' || gate.phase === 'opening') polygons.push(gate.polygon);
  }
  for (const crate of state.crates) {
    const half = crate.size / 2;
    const cos = Math.cos(crate.angle);
    const sin = Math.sin(crate.angle);
    polygons.push([
      { x: -half, y: -half }, { x: half, y: -half },
      { x: half, y: half }, { x: -half, y: half },
    ].map((point) => ({
      x: crate.x + point.x * cos - point.y * sin,
      y: crate.y + point.x * sin + point.y * cos,
    })));
  }
  return polygons;
}

function resolveTankPositionAndVelocity(
  startX: number,
  startY: number,
  startVx: number,
  startVy: number,
  radius: number,
  obstacles: ReadonlyArray<ClientTankObstacle>,
  dynamicPolygons?: ReadonlyArray<ReadonlyArray<Vec2>>,
  worldBounds?: { width: number; height: number; border: number }
): { x: number; y: number; vx: number; vy: number } {
  let x = startX;
  let y = startY;
  let vx = startVx;
  let vy = startVy;

  const width = worldBounds?.width ?? ARENA_WIDTH;
  const height = worldBounds?.height ?? ARENA_HEIGHT;
  const border = worldBounds?.border ?? TANK_ARENA_WALL_THICKNESS;
  const minBoundX = border + radius;
  const maxBoundX = width - border - radius;
  const minBoundY = border + radius;
  const maxBoundY = height - border - radius;

  const clampBounds = () => {
    if (x < minBoundX) {
      x = minBoundX;
      if (vx < 0) vx = 0;
    } else if (x > maxBoundX) {
      x = maxBoundX;
      if (vx > 0) vx = 0;
    }
    if (y < minBoundY) {
      y = minBoundY;
      if (vy < 0) vy = 0;
    } else if (y > maxBoundY) {
      y = maxBoundY;
      if (vy > 0) vy = 0;
    }
  };

  for (let iter = 0; iter < 2; iter++) {
    clampBounds();

    for (const obs of obstacles) {
      if (obs.kind === 'circle') {
        const dx = x - obs.x;
        const dy = y - obs.y;
        const minDist = radius + obs.radius;
        const distSq = dx * dx + dy * dy;
        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-6 ? dx / dist : 1;
          const ny = dist > 1e-6 ? dy / dist : 0;
          x = obs.x + nx * minDist;
          y = obs.y + ny * minDist;
          const vn = vx * nx + vy * ny;
          if (vn < 0) {
            vx -= vn * nx;
            vy -= vn * ny;
          }
        }
        continue;
      }

      const pts = obs.points;
      const n = pts.length;
      if (n < 3) continue;

      let bestDistSq = Infinity;
      let bestCx = x;
      let bestCy = y;
      let bestEdgeNx = 0;
      let bestEdgeNy = -1;

      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % n];
        const ex = b.x - a.x;
        const ey = b.y - a.y;
        const lenSq = ex * ex + ey * ey || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / lenSq));
        const qx = a.x + ex * t;
        const qy = a.y + ey * t;
        const dx = x - qx;
        const dy = y - qy;
        const dSq = dx * dx + dy * dy;

        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestCx = qx;
          bestCy = qy;

          const edgeLen = Math.sqrt(lenSq);
          let enx = -ey / edgeLen;
          let eny = ex / edgeLen;
          if (enx * (qx - obs.centroid.x) + eny * (qy - obs.centroid.y) < 0) {
            enx = -enx;
            eny = -eny;
          }
          bestEdgeNx = enx;
          bestEdgeNy = eny;
        }
      }

      const inside = isPointInConvexPolygon(x, y, pts);
      if (!inside && bestDistSq >= radius * radius) {
        continue;
      }

      let nx = bestEdgeNx;
      let ny = bestEdgeNy;
      if (!inside && bestDistSq > 1e-8) {
        const dist = Math.sqrt(bestDistSq);
        nx = (x - bestCx) / dist;
        ny = (y - bestCy) / dist;
      }

      x = bestCx + nx * radius;
      y = bestCy + ny * radius;
      const vn = vx * nx + vy * ny;
      if (vn < 0) {
        vx -= vn * nx;
        vy -= vn * ny;
      }
    }

    if (dynamicPolygons && dynamicPolygons.length > 0) {
      for (const poly of dynamicPolygons) {
        const hit = collideCirclePolygon(x, y, radius, poly);
        if (hit) {
          x += hit.nx * hit.pen;
          y += hit.ny * hit.pen;
          const vn = vx * hit.nx + vy * hit.ny;
          if (vn < 0) {
            vx -= vn * hit.nx;
            vy -= vn * hit.ny;
          }
        }
      }
    }
  }

  clampBounds();
  return { x, y, vx, vy };
}

function stepPredictedTankMotion(
  x: number,
  y: number,
  vx: number,
  vy: number,
  angle: number,
  moveY: number,
  dtSec: number,
  obstacles: ReadonlyArray<ClientTankObstacle>,
  speedMultiplier: number,
  tankDrift: TankDriftPreset,
  dynamicPolygons?: ReadonlyArray<ReadonlyArray<Vec2>>,
  worldBounds?: { width: number; height: number; border: number }
): { x: number; y: number; vx: number; vy: number } {
  const { vx: nextVx, vy: nextVy } = stepTankDriveVelocity(
    vx,
    vy,
    angle,
    moveY,
    dtSec,
    speedMultiplier,
    tankDrift
  );
  const frameSteps = dtSec * PHYSICS_TICK_HZ;
  const nextX = x + nextVx * frameSteps;
  const nextY = y + nextVy * frameSteps;

  return resolveTankPositionAndVelocity(
    nextX,
    nextY,
    nextVx,
    nextVy,
    TANK_CONFIG.radius,
    obstacles,
    dynamicPolygons,
    worldBounds
  );
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

interface WorldViewBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface RoyaleCameraState {
  x: number;
  y: number;
  targetId: string | null;
}

const FULL_ARENA_VIEW: WorldViewBounds = { x: 0, y: 0, w: ARENA_WIDTH, h: ARENA_HEIGHT };
const TANK_VIEW_BOUNDS_CACHE = new Map<TankMapId, WorldViewBounds>();

function getArenaViewBounds(snapshot: GameSnapshot): WorldViewBounds {
  if (snapshot.mode !== 'tank') {
    return FULL_ARENA_VIEW;
  }
  const mapId = snapshot.mapId;
  if (!mapId || !(mapId in TANK_MAPS)) {
    return FULL_ARENA_VIEW;
  }
  const typedId = mapId as TankMapId;
  const cached = TANK_VIEW_BOUNDS_CACHE.get(typedId);
  if (cached) {
    return cached;
  }

  const hole = TANK_MAPS[typedId].visualObstacles?.[0]?.holes?.[0];
  if (!hole || hole.length < 3) {
    TANK_VIEW_BOUNDS_CACHE.set(typedId, FULL_ARENA_VIEW);
    return FULL_ARENA_VIEW;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of hole) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  const pad = 14;
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(ARENA_WIDTH, maxX + pad);
  const y1 = Math.min(ARENA_HEIGHT, maxY + pad);

  const bounds: WorldViewBounds = {
    x: x0,
    y: y0,
    w: Math.max(1, x1 - x0),
    h: Math.max(1, y1 - y0),
  };
  TANK_VIEW_BOUNDS_CACHE.set(typedId, bounds);
  return bounds;
}

function computeViewportSize(containerW: number, containerH: number): CanvasViewportSize {
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  return {
    width: Math.max(1, Math.round(containerW)),
    height: Math.max(1, Math.round(containerH)),
    dpr,
  };
}

export function GameCanvas({
  players,
  localPlayerId,
  onSnapshotUpdate,
  onSpectatorTargetChange,
}: GameCanvasProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<ParticleSystem>(new ParticleSystem());
  const skidMarksRef = useRef<SkidMarkSystem>(new SkidMarkSystem());
  const soccerDragRef = useRef<SoccerDragState | null>(null);
  const predictedTankRef = useRef<PredictedTankState | null>(null);
  const pendingTankInputsRef = useRef<PendingTankInput[]>([]);
  const lastAckedSeqRef = useRef<number>(0);
  const lastReconciledTickRef = useRef<number>(-1);
  const lastRotateActiveMsRef = useRef<number>(0);
  const wasRotatingRef = useRef<boolean>(false);
  const knockbackSpinActiveUntilMsRef = useRef<number>(0);

  const lastEventTickRef = useRef<number>(-1);
  const lastModeRef = useRef<GameModeId | null>(null);
  const lastMapIdRef = useRef<string | null>(null);
  const lastPhaseRef = useRef<RoomPhase | null>(null);
  const hadRoundBannerRef = useRef<boolean>(false);
  const isSoccerPlayableRef = useRef<boolean>(false);
  const traumaRef = useRef<number>(0);
  const goalFlashRef = useRef<number>(0);
  const victoryRef = useRef<VictorySequenceState>(createInitialVictoryState());
  const activeEmotesRef = useRef<Map<string, ActiveEmoteState>>(new Map());
  const royaleCameraRef = useRef<RoyaleCameraState | null>(null);
  const reportedSpectatorTargetRef = useRef<string | null>(null);
  const playersRef = useRef(players);
  playersRef.current = players;

  const localPlayerIdRef = useRef(localPlayerId);
  localPlayerIdRef.current = localPlayerId;

  const onSnapshotUpdateRef = useRef(onSnapshotUpdate);
  const onSpectatorTargetChangeRef = useRef(onSpectatorTargetChange);
  onSnapshotUpdateRef.current = onSnapshotUpdate;
  onSpectatorTargetChangeRef.current = onSpectatorTargetChange;

  const [size, setSize] = useState<CanvasViewportSize>(() => ({
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    dpr: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const next = computeViewportSize(rect.width, rect.height);
      setSize((prev) =>
        prev.width === next.width && prev.height === next.height && prev.dpr === next.dpr
          ? prev
          : next
      );
    };

    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    window.addEventListener('resize', updateSize);
    window.addEventListener('orientationchange', updateSize);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateSize);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
      window.removeEventListener('orientationchange', updateSize);
      vv?.removeEventListener('resize', updateSize);
    };
  }, []);

  useEffect(() => {
    const unsubscribeEmote = socketClient.onEmote((ev) => {
      activeEmotesRef.current.set(ev.playerId, {
        emote: ev.emote,
        startedAtMs: performance.now(),
        popped: false,
      });
    });

    const handleEmoteKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) {
        return;
      }
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          (active as HTMLElement).isContentEditable === true)
      ) {
        return;
      }
      const emote = EMOTE_KEY_MAP[e.code];
      if (!emote) {
        return;
      }
      const snap = socketClient.getLatestSnapshot();
      if ((snap?.mode !== 'tank' && snap?.mode !== 'royale') || snap.phase !== 'playing') {
        return;
      }
      soundEngine.unlock();
      socketClient.sendEmote(emote);
    };

    window.addEventListener('keydown', handleEmoteKeyDown);
    return () => {
      unsubscribeEmote();
      window.removeEventListener('keydown', handleEmoteKeyDown);
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTimeMs = performance.now();

    const unlockOnKey = () => {
      soundEngine.unlock();
    };
    window.addEventListener('keydown', unlockOnKey, { passive: true });

    const renderFrame = (nowMs: number) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
      lastTimeMs = nowMs;

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');

      if (canvas && ctx) {
        const snapshot = socketClient.getInterpolatedSnapshot(Date.now());
        const latestSnapshot = socketClient.getLatestSnapshot() ?? snapshot;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#181715';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        if (snapshot) {
          const tankSpeed = latestSnapshot?.tankSpeed ?? snapshot.tankSpeed ?? TANK_DEFAULT_SPEED;
          const tankDrift: TankDriftPreset =
            latestSnapshot?.tankDrift ?? snapshot.tankDrift ?? 'classic';
          let view = getArenaViewBounds(snapshot);
          if (snapshot.mode === 'royale') {
            const tanks = snapshot.entities.filter((entity) => entity.kind === 'tank' && entity.hp !== 0);
            const localTank = tanks.find((entity) => entity.ownerId === localPlayerIdRef.current);
            const selectedTank = tanks.find(
              (entity) => (entity.ownerId ?? entity.id) === royaleCameraRef.current?.targetId
            );
            const target = localTank ?? selectedTank ?? tanks[0];
            const targetX = target ? target.x + Math.cos(target.angle) * 55 : ROYALE_WIDTH / 2;
            const targetY = target ? target.y + Math.sin(target.angle) * 55 : ROYALE_HEIGHT / 2;
            const camera = royaleCameraRef.current ?? {
              x: targetX,
              y: targetY,
              targetId: target ? target.ownerId ?? target.id : null,
            };
            camera.x += (targetX - camera.x) * 0.12;
            camera.y += (targetY - camera.y) * 0.12;
            camera.targetId = target ? target.ownerId ?? target.id : null;
            royaleCameraRef.current = camera;
            if (reportedSpectatorTargetRef.current !== camera.targetId) {
              reportedSpectatorTargetRef.current = camera.targetId;
              onSpectatorTargetChangeRef.current?.(camera.targetId);
            }
            const height = Math.min(765, ROYALE_HEIGHT);
            const width = Math.min(ROYALE_WIDTH, height * (canvas.width / canvas.height));
            view = {
              x: Math.max(0, Math.min(ROYALE_WIDTH - width, camera.x - width / 2)),
              y: Math.max(0, Math.min(ROYALE_HEIGHT - height, camera.y - height / 2)),
              w: width,
              h: height,
            };
          } else {
            royaleCameraRef.current = null;
            if (reportedSpectatorTargetRef.current !== null) {
              reportedSpectatorTargetRef.current = null;
              onSpectatorTargetChangeRef.current?.(null);
            }
          }
          const scale = Math.min(canvas.width / view.w, canvas.height / view.h);
          const offsetX = (canvas.width - view.w * scale) / 2 - view.x * scale;
          const offsetY = (canvas.height - view.h * scale) / 2 - view.y * scale;
          const viewCenterX = view.x + view.w / 2;
          const viewCenterY = view.y + view.h / 2;
          const mapKey = snapshot.mapId ?? null;
          if (lastModeRef.current !== snapshot.mode || lastMapIdRef.current !== mapKey) {
            particlesRef.current.clear();
            skidMarksRef.current.clear();
            activeEmotesRef.current.clear();
            traumaRef.current = 0;
            goalFlashRef.current = 0;
            lastPhaseRef.current = null;
            victoryRef.current.active = false;
            if (snapshot.mode !== 'soccer') {
              soccerDragRef.current = null;
              inputManager.setSoccerAim(undefined, 0);
            }
            lastModeRef.current = snapshot.mode;
            lastMapIdRef.current = mapKey;
          }

          const isSoccerPlayable =
            snapshot.mode === 'soccer' &&
            snapshot.phase === 'playing' &&
            !snapshot.roundBanner;
          isSoccerPlayableRef.current = isSoccerPlayable;

          if (!isSoccerPlayable && soccerDragRef.current !== null) {
            soccerDragRef.current = null;
            inputManager.setSoccerAim(undefined, 0);
          }

          if (snapshot.tick !== lastEventTickRef.current || snapshot.phase !== lastPhaseRef.current) {
            const isNewTick = snapshot.tick !== lastEventTickRef.current;
            const isTickReset = snapshot.tick <= 1 && lastEventTickRef.current > 1;
            const hasRoundEnd = isNewTick && snapshot.events.some((ev) => ev.type === 'roundEnd');
            const bannerCleared = hadRoundBannerRef.current && !snapshot.roundBanner;

            if (isTickReset || hasRoundEnd || bannerCleared) {
              particlesRef.current.clear();
              skidMarksRef.current.clear();
            }

            if (isTickReset || bannerCleared || snapshot.phase === 'gameover') {
              predictedTankRef.current = null;
              pendingTankInputsRef.current = [];
              lastAckedSeqRef.current = 0;
              lastReconciledTickRef.current = -1;
              wasRotatingRef.current = false;
              knockbackSpinActiveUntilMsRef.current = 0;
              inputManager.setPredictedTankAngle(undefined);
            }

            if (
              snapshot.mode === 'soccer' &&
              snapshot.phase === 'playing' &&
              !snapshot.roundBanner &&
              (lastPhaseRef.current === 'countdown' || bannerCleared)
            ) {
              soundEngine.playWhistle();
            }

            lastEventTickRef.current = snapshot.tick;
            lastPhaseRef.current = snapshot.phase;
            hadRoundBannerRef.current = Boolean(snapshot.roundBanner);

            if (isNewTick && snapshot.events.length > 0) {
              soundEngine.playEvents(snapshot.events, localPlayerIdRef.current);
              particlesRef.current.spawnFromEvents(snapshot.events, snapshot.mode);
              skidMarksRef.current.spawnFromEvents(snapshot.events, snapshot.mode);

              for (const ev of snapshot.events) {
                if ((ev.type === 'shoot' || ev.type === 'sniper') && ev.ownerId) {
                  triggerTankRecoil(ev.ownerId);
                  if (ev.type === 'sniper' && ev.ownerId === localPlayerIdRef.current) {
                    traumaRef.current = Math.min(1, traumaRef.current + 0.22);
                  }
                } else if (ev.type === 'barrel') {
                  traumaRef.current = Math.min(1, traumaRef.current + 0.52);
                } else if (ev.type === 'emp') {
                  traumaRef.current = Math.min(1, traumaRef.current + 0.28);
                } else if (ev.type === 'explosion' && ev.ownerId) {
                  traumaRef.current = Math.min(1, traumaRef.current + 0.42);
                } else if (ev.type === 'goal') {
                  traumaRef.current = Math.min(1, traumaRef.current + 0.55);
                  goalFlashRef.current = 1;
                }
              }
            }
            onSnapshotUpdateRef.current?.(snapshot);
          }

          // Victory sequence lifecycle: trigger immediately on gameover, reset on any other phase
          if (snapshot.phase !== 'gameover') {
            victoryRef.current.active = false;
          } else if (!victoryRef.current.active) {
            if (snapshot.mode === 'tank' || snapshot.mode === 'royale') {
              const winnerTank = selectWinningTank(snapshot, playersRef.current);
              const worldWidth = snapshot.mode === 'royale' ? ROYALE_WIDTH : ARENA_WIDTH;
              const worldHeight = snapshot.mode === 'royale' ? ROYALE_HEIGHT : ARENA_HEIGHT;
              const winnerX = winnerTank ? winnerTank.x : worldWidth / 2;
              const winnerY = winnerTank ? winnerTank.y : worldHeight * 0.4;
              const baseAngle = winnerTank ? winnerTank.angle : 0;
              const ownerKey = winnerTank ? (winnerTank.ownerId ?? winnerTank.id) : null;
              const winnerColor =
                winnerTank?.color ??
                (ownerKey ? playersRef.current.find((p) => p.id === ownerKey)?.color : undefined) ??
                '#EAB308';

              victoryRef.current = {
                active: true,
                startedAtMs: nowMs,
                mode: snapshot.mode,
                winnerId: winnerTank ? winnerTank.id : null,
                winnerX,
                winnerY,
                baseAngle,
                winnerColor,
                wave2Fired: false,
                muzzlePopFired: false,
                lastAmbientMs: nowMs,
              };
              particlesRef.current.spawnWinConfetti(winnerX, winnerY, winnerColor);
            } else {
              const focusX = ARENA_WIDTH / 2;
              const focusY = ARENA_HEIGHT * 0.4;
              victoryRef.current = {
                active: true,
                startedAtMs: nowMs,
                mode: snapshot.mode,
                winnerId: null,
                winnerX: focusX,
                winnerY: focusY,
                baseAngle: 0,
                winnerColor: '#EAB308',
                wave2Fired: false,
                muzzlePopFired: false,
                lastAmbientMs: nowMs,
              };
              particlesRef.current.spawnWinConfetti(focusX, focusY);
            }
          }

          const isPlaying = snapshot.phase === 'playing';

          // Local drift skid audio pulse
          if (snapshot.mode === 'race' && isPlaying && localPlayerIdRef.current) {
            const localCar = snapshot.entities.find(
              (e) =>
                e.kind === 'car' &&
                (e.ownerId === localPlayerIdRef.current || e.id === localPlayerIdRef.current)
            );
            if (localCar?.isDrifting) {
              soundEngine.playSkidPulse();
            }
          }

          // Continuous subtle engine hum for Tank Fight, Battle Royale & Car Race while playing
          if (
            isPlaying &&
            (snapshot.mode === 'tank' || snapshot.mode === 'royale' || snapshot.mode === 'race') &&
            localPlayerIdRef.current
          ) {
            const isTankMode = snapshot.mode === 'tank' || snapshot.mode === 'royale';
            const targetKind = isTankMode ? 'tank' : 'car';
            const localEntity = snapshot.entities.find(
              (e) =>
                e.kind === targetKind &&
                (e.ownerId === localPlayerIdRef.current || e.id === localPlayerIdRef.current)
            );
            if (localEntity && (!isTankMode || (localEntity.hp ?? 1) > 0)) {
              const speed = Math.hypot(localEntity.vx, localEntity.vy);
              const maxSpeed = isTankMode
                ? TANK_CONFIG.forwardSpeed * getTankSpeedScale(tankSpeed)
                : 7.2;
              soundEngine.updateEngineHum(snapshot.mode, true, Math.min(1, speed / maxSpeed));
            } else {
              soundEngine.updateEngineHum(snapshot.mode, false, 0);
            }
          } else {
            soundEngine.updateEngineHum(snapshot.mode, false, 0);
          }

          traumaRef.current = Math.max(0, traumaRef.current - dtSec * 2.4);
          goalFlashRef.current = Math.max(0, goalFlashRef.current - dtSec * 1.8);
          const shake = traumaRef.current * traumaRef.current;

          ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);
          ctx.save();
          if (shake > 0.001) {
            const shakeX = (Math.random() * 2 - 1) * 10 * shake;
            const shakeY = (Math.random() * 2 - 1) * 10 * shake;
            const rot = (Math.random() * 2 - 1) * 0.006 * shake;
            ctx.translate(viewCenterX + shakeX, viewCenterY + shakeY);
            ctx.rotate(rot);
            ctx.translate(-viewCenterX, -viewCenterY);
          }

          const localSoccerAim = isSoccerPlayable ? inputManager.getSoccerPreview() : undefined;

          // Zero-latency client-side prediction for the local Tank during active play
          let renderSnapshot = snapshot;
          const localId = localPlayerIdRef.current;
          const activeLatest = latestSnapshot ?? snapshot;
          const canPredictTank =
            (snapshot.mode === 'tank' || snapshot.mode === 'royale') &&
            snapshot.phase === 'playing' &&
            activeLatest.phase === 'playing' &&
            Boolean(localId);

          const clearTankPrediction = () => {
            predictedTankRef.current = null;
            pendingTankInputsRef.current = [];
            lastAckedSeqRef.current = 0;
            lastReconciledTickRef.current = -1;
            wasRotatingRef.current = false;
            knockbackSpinActiveUntilMsRef.current = 0;
            inputManager.setPredictedTankAngle(undefined);
          };

          if (!canPredictTank) {
            clearTankPrediction();
          } else {
            const serverTank = activeLatest.entities.find(
              (e) => e.kind === 'tank' && (e.id === localId || e.ownerId === localId)
            );

            if (!serverTank || serverTank.hp === 0) {
              clearTankPrediction();
            } else {
              const targetMapId = activeLatest.mode === 'royale'
                ? 'royale'
                : activeLatest.mapId ?? mapKey ?? undefined;
              if (!predictedTankRef.current || predictedTankRef.current.mapId !== targetMapId) {
                predictedTankRef.current = {
                  x: serverTank.x,
                  y: serverTank.y,
                  vx: serverTank.vx,
                  vy: serverTank.vy,
                  angle: serverTank.angle,
                  mapId: targetMapId,
                };
                pendingTankInputsRef.current = [];
                lastAckedSeqRef.current = serverTank.lastInputSeq ?? 0;
                lastReconciledTickRef.current = activeLatest.tick;
                lastRotateActiveMsRef.current = nowMs;
                wasRotatingRef.current = false;
                knockbackSpinActiveUntilMsRef.current = 0;
                inputManager.setPredictedTankAngle(serverTank.angle);
              } else {
                const pred = predictedTankRef.current;
                const royalePrediction = snapshot.mode === 'royale';
                const worldBounds = royalePrediction
                  ? { width: ROYALE_WIDTH, height: ROYALE_HEIGHT, border: 0 }
                  : undefined;
                const obstacles = royalePrediction
                  ? ROYALE_OBSTACLES_CACHE
                  : getTankObstaclesForMap(targetMapId);
                const getDynamicPolygons = royalePrediction
                  ? getDynamicRoyalePolygons
                  : getDynamicTankPolygons;
                const renderedDynamicPolygons = getDynamicPolygons(snapshot);
                const latestDynamicPolygons = getDynamicPolygons(activeLatest);
                const { moveX, moveY } = inputManager.getCurrentTankInput();
                const isRotating = Math.abs(moveX) > TANK_CONFIG.inputDeadzone;

                if (isRotating) {
                  pred.angle = normalizeAngle(
                    pred.angle + moveX * getTankTurnRate(tankSpeed) * dtSec
                  );
                  lastRotateActiveMsRef.current = nowMs;
                }

                const latestTickAdvanced = activeLatest.tick !== lastReconciledTickRef.current;
                const hasBounceKnockback =
                  latestTickAdvanced &&
                  activeLatest.events.some(
                    (ev) => ev.type === 'bounce' && ev.ownerId === localId
                  );
                if (hasBounceKnockback) {
                  knockbackSpinActiveUntilMsRef.current = nowMs + 220;
                }

                if (!isRotating && nowMs < knockbackSpinActiveUntilMsRef.current) {
                  const kbAlpha = 1 - Math.exp(-14 * dtSec);
                  pred.angle = normalizeAngle(lerpAngle(pred.angle, serverTank.angle, kbAlpha));
                } else if (
                  !isRotating &&
                  nowMs - lastRotateActiveMsRef.current > 450 &&
                  (serverTank.lastInputSeq ?? 0) >= inputManager.getCurrentSeq()
                ) {
                  const angleDiff = normalizeAngle(serverTank.angle - pred.angle);
                  if (Math.abs(angleDiff) > 0.12) {
                    const settleAlpha = 1 - Math.exp(-5 * dtSec);
                    pred.angle = normalizeAngle(
                      lerpAngle(pred.angle, serverTank.angle, settleAlpha)
                    );
                  }
                }

                inputManager.setPredictedTankAngle(pred.angle);
                if (wasRotatingRef.current && !isRotating) {
                  inputManager.flushTankAngle();
                }
                wasRotatingRef.current = isRotating;

                const stepped = stepPredictedTankMotion(
                  pred.x,
                  pred.y,
                  pred.vx,
                  pred.vy,
                  pred.angle,
                  moveY,
                  dtSec,
                  obstacles,
                  tankSpeed,
                  tankDrift,
                  renderedDynamicPolygons,
                  worldBounds
                );
                pred.x = stepped.x;
                pred.y = stepped.y;
                pred.vx = stepped.vx;
                pred.vy = stepped.vy;

                const currentSeq = inputManager.getCurrentSeq();
                pendingTankInputsRef.current.push({
                  seq: currentSeq,
                  moveX,
                  moveY,
                  angle: pred.angle,
                  dtSec,
                });
                if (pendingTankInputsRef.current.length > 90) {
                  pendingTankInputsRef.current.shift();
                }

                if (latestTickAdvanced) {
                  lastReconciledTickRef.current = activeLatest.tick;
                  if (serverTank.lastInputSeq !== undefined) {
                    const ackSeq = serverTank.lastInputSeq;
                    lastAckedSeqRef.current = ackSeq;
                    pendingTankInputsRef.current = pendingTankInputsRef.current.filter(
                      (entry) => entry.seq > ackSeq
                    );

                    let reconX = serverTank.x;
                    let reconY = serverTank.y;
                    let reconVx = serverTank.vx;
                    let reconVy = serverTank.vy;
                    for (const entry of pendingTankInputsRef.current) {
                      const sim = stepPredictedTankMotion(
                        reconX,
                        reconY,
                        reconVx,
                        reconVy,
                        entry.angle,
                        entry.moveY,
                        entry.dtSec,
                        obstacles,
                        tankSpeed,
                        tankDrift,
                        latestDynamicPolygons,
                        worldBounds
                      );
                      reconX = sim.x;
                      reconY = sim.y;
                      reconVx = sim.vx;
                      reconVy = sim.vy;
                    }

                    const errX = reconX - pred.x;
                    const errY = reconY - pred.y;
                    const errDist = Math.hypot(errX, errY);

                    const isNearDynamic =
                      renderedDynamicPolygons.length > 0 &&
                      renderedDynamicPolygons.some(
                        (poly) =>
                          collideCirclePolygon(pred.x, pred.y, TANK_CONFIG.radius + 12, poly) !==
                          null
                      );
                    const minErrDist = isNearDynamic ? 0.5 : 2.5;

                    if (errDist > 110) {
                      pred.x = reconX;
                      pred.y = reconY;
                      pred.vx = reconVx;
                      pred.vy = reconVy;
                      pred.angle = serverTank.angle;
                      inputManager.setPredictedTankAngle(pred.angle);
                    } else if (errDist >= minErrDist) {
                      const blendT = Math.min(1, Math.max(0, (errDist - 30) / (110 - 30)));
                      const baseRate = errDist <= 30 ? 6 : 6 + (11 - 6) * blendT;
                      const rate = isNearDynamic ? Math.max(15, baseRate * 2) : baseRate;
                      const posAlpha = 1 - Math.exp(-rate * dtSec);
                      pred.x += errX * posAlpha;
                      pred.y += errY * posAlpha;
                      if (isNearDynamic) {
                        pred.vx += (reconVx - pred.vx) * posAlpha;
                        pred.vy += (reconVy - pred.vy) * posAlpha;
                      }
                    }

                    if (errDist >= minErrDist || renderedDynamicPolygons.length > 0) {
                      const clamped = resolveTankPositionAndVelocity(
                        pred.x,
                        pred.y,
                        pred.vx,
                        pred.vy,
                        TANK_CONFIG.radius,
                        obstacles,
                        renderedDynamicPolygons,
                        worldBounds
                      );
                      pred.x = clamped.x;
                      pred.y = clamped.y;
                      pred.vx = clamped.vx;
                      pred.vy = clamped.vy;
                    }
                  }
                }
              }

              const pred = predictedTankRef.current;
              renderSnapshot = {
                ...snapshot,
                entities: snapshot.entities.map((ent) =>
                  ent.kind === 'tank' && (ent.id === localId || ent.ownerId === localId)
                    ? { ...ent, x: pred.x, y: pred.y, vx: pred.vx, vy: pred.vy, angle: pred.angle }
                    : ent
                ),
              };
            }
          }

          // Per-frame victory confetti waves, smooth camera zoom, and Tank victory dance
          let victoryDance: VictoryDanceVisual | undefined;
          let hasVictoryZoom = false;
          let easedZoom = 0;
          let camZoom = 1;
          let camX = viewCenterX;
          let camY = viewCenterY;

          if (victoryRef.current.active) {
            const victory = victoryRef.current;
            const elapsedSec = Math.max(0, (nowMs - victory.startedAtMs) / 1000);

            if (elapsedSec >= 0.65 && !victory.wave2Fired) {
              victory.wave2Fired = true;
              particlesRef.current.spawnWinConfetti(
                victory.winnerX,
                victory.winnerY,
                victory.winnerColor
              );
            }

            if ((victory.mode === 'tank' || victory.mode === 'royale') && victory.winnerId) {
              hasVictoryZoom = true;
              const zoomT = Math.min(1, elapsedSec / 0.95);
              easedZoom = 1 - Math.pow(1 - zoomT, 3);
              camZoom = 1 + (2.35 - 1) * easedZoom;

              const halfW = view.w / (2 * camZoom);
              const halfH = view.h / (2 * camZoom);
              const clampedWinnerX = Math.max(
                view.x + halfW,
                Math.min(view.x + view.w - halfW, victory.winnerX)
              );
              const clampedWinnerY = Math.max(
                view.y + halfH,
                Math.min(view.y + view.h - halfH, victory.winnerY)
              );
              camX = viewCenterX + (clampedWinnerX - viewCenterX) * easedZoom;
              camY = viewCenterY + (clampedWinnerY - viewCenterY) * easedZoom;

              // Choreography: settle -> 360° celebratory spin -> cannon pop + wiggle-nod -> calm idle
              let danceAngle = victory.baseAngle;
              let danceScale = 1;
              let treadSpin = 0;

              if (elapsedSec < 0.68) {
                danceAngle = victory.baseAngle;
                danceScale = 1;
                treadSpin = 0;
              } else if (elapsedSec < 1.48) {
                const u = (elapsedSec - 0.68) / 0.80;
                const eased =
                  u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
                danceAngle = victory.baseAngle + eased * Math.PI * 2;
                danceScale = 1 + 0.10 * Math.sin(u * Math.PI);
                treadSpin = 4.5;
              } else if (elapsedSec < 2.45) {
                const u = (elapsedSec - 1.48) / 0.97;
                danceAngle =
                  victory.baseAngle + Math.sin(u * Math.PI * 4) * 0.24 * (1 - u * 0.35);
                danceScale = 1 + 0.04 * Math.abs(Math.sin(u * Math.PI * 2));
                treadSpin = 1.8 * Math.abs(Math.cos(u * Math.PI * 4));
              } else {
                danceAngle =
                  victory.baseAngle + Math.sin((elapsedSec - 2.45) * 2.1) * 0.08;
                danceScale = 1;
                treadSpin = 0;
              }

              if (elapsedSec >= 1.45 && !victory.muzzlePopFired) {
                victory.muzzlePopFired = true;
                triggerTankRecoil(victory.winnerId);
                const muzzleOffset = TANK_CONFIG.radius * 1.65;
                const muzzleX = victory.winnerX + Math.cos(victory.baseAngle) * muzzleOffset;
                const muzzleY = victory.winnerY + Math.sin(victory.baseAngle) * muzzleOffset;
                particlesRef.current.spawnMuzzleConfettiPop(
                  muzzleX,
                  muzzleY,
                  victory.baseAngle,
                  victory.winnerColor
                );
              }

              const crownAlpha = Math.min(1, Math.max(0, (elapsedSec - 1.15) / 0.45));
              const crownBobY = Math.sin(elapsedSec * 3.4) * 2.5;

              victoryDance = {
                winnerId: victory.winnerId,
                scale: danceScale,
                crownAlpha,
                crownBobY,
                treadSpin,
              };

              renderSnapshot = {
                ...renderSnapshot,
                entities: renderSnapshot.entities.map((ent) =>
                  ent.kind === 'tank' && ent.id === victory.winnerId
                    ? {
                        ...ent,
                        x: victory.winnerX,
                        y: victory.winnerY,
                        vx: 0,
                        vy: 0,
                        angle: danceAngle,
                        hp: ent.hp === 0 ? 1 : ent.hp,
                      }
                    : ent
                ),
              };
            }

            if (elapsedSec >= 1.1 && nowMs - victory.lastAmbientMs >= 750) {
              victory.lastAmbientMs = nowMs;
              particlesRef.current.spawnAmbientConfetti(
                camX,
                camY,
                view.w / camZoom,
                view.h / camZoom
              );
            }
          }

          if (hasVictoryZoom) {
            ctx.translate(viewCenterX, viewCenterY);
            ctx.scale(camZoom, camZoom);
            ctx.translate(-camX, -camY);
          }

          const tankEmotesMap = new Map<string, ActiveTankEmoteVisual>();
          if ((renderSnapshot.mode === 'tank' || renderSnapshot.mode === 'royale') && activeEmotesRef.current.size > 0) {
            for (const [playerId, entry] of activeEmotesRef.current) {
              const elapsed = Math.max(0, nowMs - entry.startedAtMs);
              if (elapsed >= EMOTE_DURATION_MS) {
                activeEmotesRef.current.delete(playerId);
                continue;
              }
              const u = Math.min(1, elapsed / EMOTE_DURATION_MS);

              if (entry.emote === 'spin') {
                const eased =
                  u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
                tankEmotesMap.set(playerId, {
                  spinOffsetRad: eased * Math.PI * 2,
                  scale: 1 + 0.06 * Math.sin(u * Math.PI),
                  yOffset: 0,
                  treadSpin: 5,
                });
              } else if (entry.emote === 'hop') {
                const bounce = Math.abs(Math.sin(u * Math.PI * 2));
                tankEmotesMap.set(playerId, {
                  spinOffsetRad: 0,
                  scale: 1 + bounce * 0.12,
                  yOffset: -bounce * 9,
                  treadSpin: 0,
                });
              } else if (entry.emote === 'wave') {
                tankEmotesMap.set(playerId, {
                  spinOffsetRad: Math.sin(u * Math.PI * 4) * 0.36 * (1 - u * 0.2),
                  scale: 1,
                  yOffset: 0,
                  treadSpin: 0,
                });
              } else if (entry.emote === 'salute') {
                if (u >= 0.12 && !entry.popped) {
                  entry.popped = true;
                  const tank = renderSnapshot.entities.find(
                    (e) =>
                      e.kind === 'tank' &&
                      (e.ownerId === playerId || e.id === playerId) &&
                      e.hp !== 0
                  );
                  if (tank) {
                    triggerTankRecoil(tank.id);
                    const muzzleOffset = (tank.radius ?? TANK_CONFIG.radius) * 1.65;
                    const muzzleX = tank.x + Math.cos(tank.angle) * muzzleOffset;
                    const muzzleY = tank.y + Math.sin(tank.angle) * muzzleOffset;
                    const accentColor =
                      tank.color ??
                      playersRef.current.find((p) => p.id === playerId)?.color;
                    particlesRef.current.spawnMuzzleConfettiPop(
                      muzzleX,
                      muzzleY,
                      tank.angle,
                      accentColor
                    );
                  }
                }
                tankEmotesMap.set(playerId, {
                  spinOffsetRad: 0,
                  scale: 1 + 0.08 * Math.sin(u * Math.PI),
                  yOffset: 0,
                  treadSpin: 0,
                });
              }
            }
          }

          drawArena(
            ctx,
            renderSnapshot,
            localPlayerIdRef.current,
            playersRef.current,
            particlesRef.current,
            dtSec,
            localSoccerAim,
            skidMarksRef.current,
            goalFlashRef.current,
            victoryDance,
            tankEmotesMap.size > 0 ? tankEmotesMap : undefined
          );
          ctx.restore();

          if (hasVictoryZoom && easedZoom > 0.005) {
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            const cx = canvas.width / 2;
            const cy = canvas.height / 2;
            const innerR = Math.min(canvas.width, canvas.height) * 0.24;
            const outerR = Math.hypot(cx, cy);
            const vignette = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
            vignette.addColorStop(0, 'rgba(16, 15, 13, 0)');
            vignette.addColorStop(1, `rgba(16, 15, 13, ${(0.34 * easedZoom).toFixed(3)})`);
            ctx.fillStyle = vignette;
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.restore();
          } else if (snapshot.mode === 'tank' || snapshot.mode === 'royale') {
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            const cx = canvas.width / 2;
            const cy = canvas.height / 2;
            const innerR = Math.min(view.w, view.h) * scale * 0.48;
            const outerR = Math.hypot(cx, cy);
            if (outerR > innerR + 8) {
              const rockDepth = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
              rockDepth.addColorStop(0, 'rgba(16, 14, 12, 0)');
              rockDepth.addColorStop(1, 'rgba(16, 14, 12, 0.22)');
              ctx.fillStyle = rockDepth;
              ctx.fillRect(0, 0, canvas.width, canvas.height);
            }
            ctx.restore();
          }
        } else {
          victoryRef.current.active = false;
          predictedTankRef.current = null;
          pendingTankInputsRef.current = [];
          lastAckedSeqRef.current = 0;
          lastReconciledTickRef.current = -1;
          wasRotatingRef.current = false;
          knockbackSpinActiveUntilMsRef.current = 0;
          inputManager.setPredictedTankAngle(undefined);
          isSoccerPlayableRef.current = false;
          soundEngine.updateEngineHum('tank', false, 0);
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillStyle = '#181715';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', unlockOnKey);
      inputManager.setSoccerAim(undefined, 0);
      soundEngine.updateEngineHum('tank', false, 0);
    };
  }, []);

  const cycleRoyaleSpectator = (direction: number): boolean => {
    const snapshot = socketClient.getLatestSnapshot();
    if (snapshot?.mode !== 'royale') return false;
    const localTank = snapshot.entities.find(
      (entity) => entity.kind === 'tank' && entity.ownerId === localPlayerIdRef.current
    );
    if (localTank && localTank.hp !== 0) return false;
    const livingTanks = snapshot.entities.filter(
      (entity) => entity.kind === 'tank' && entity.hp !== 0
    );
    if (livingTanks.length < 2) return false;
    const currentId = royaleCameraRef.current?.targetId;
    const currentIndex = livingTanks.findIndex(
      (entity) => (entity.ownerId ?? entity.id) === currentId
    );
    const nextIndex =
      currentIndex < 0
        ? direction > 0 ? 0 : livingTanks.length - 1
        : (currentIndex + direction + livingTanks.length) % livingTanks.length;
    const target = livingTanks[nextIndex];
    const camera = royaleCameraRef.current;
    royaleCameraRef.current = {
      x: camera?.x ?? target.x,
      y: camera?.y ?? target.y,
      targetId: target.ownerId ?? target.id,
    };
    return true;
  };

  useEffect(() => {
    const handleSpectatorKeyDown = (event: KeyboardEvent) => {
      const activeElement = document.activeElement;
      if (
        activeElement?.tagName === 'INPUT' ||
        activeElement?.tagName === 'TEXTAREA' ||
        (activeElement instanceof HTMLElement && activeElement.isContentEditable)
      ) return;
      if (event.repeat) return;
      const direction =
        event.code === 'ArrowLeft' || event.code === 'KeyA'
          ? -1
          : event.code === 'ArrowRight' || event.code === 'KeyD'
            ? 1
            : 0;
      if (direction && cycleRoyaleSpectator(direction)) event.preventDefault();
    };
    window.addEventListener('keydown', handleSpectatorKeyDown);
    return () => window.removeEventListener('keydown', handleSpectatorKeyDown);
  }, []);

  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    soundEngine.unlock();
    if (cycleRoyaleSpectator(1)) {
      e.preventDefault();
      return;
    }
    const snapshot = socketClient.getInterpolatedSnapshot(Date.now());
    if (
      !snapshot ||
      snapshot.mode !== 'soccer' ||
      snapshot.phase !== 'playing' ||
      snapshot.roundBanner ||
      soccerDragRef.current !== null
    ) {
      return;
    }

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    soccerDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      angle: 0,
      power: 0,
    };
    inputManager.setSoccerAim(undefined, 0);
  };

  const handleCanvasPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = soccerDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      return;
    }

    if (!isSoccerPlayableRef.current) {
      soccerDragRef.current = null;
      inputManager.setSoccerAim(undefined, 0);
      return;
    }

    e.preventDefault();
    const dx = drag.startX - e.clientX;
    const dy = drag.startY - e.clientY;
    const dist = Math.hypot(dx, dy);

    if (dist > SOCCER_DRAG_MIN_PX) {
      const angle = Math.atan2(dy, dx);
      const power = Math.min(1, dist / SOCCER_DRAG_MAX_PX);
      drag.angle = angle;
      drag.power = power;
      inputManager.setSoccerAim(angle, power);
    } else {
      drag.power = 0;
      inputManager.setSoccerAim(undefined, 0);
    }
  };

  const handleCanvasPointerEnd = (
    e: ReactPointerEvent<HTMLDivElement>,
    commitFlick: boolean
  ) => {
    const drag = soccerDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      return;
    }

    e.preventDefault();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (
      commitFlick &&
      isSoccerPlayableRef.current &&
      drag.power > SOCCER_FLICK_MIN_POWER
    ) {
      inputManager.triggerSoccerFlick(drag.angle, drag.power);
    } else {
      inputManager.setSoccerAim(undefined, 0);
    }

    soccerDragRef.current = null;
  };

  const backingWidth = Math.max(1, Math.round(size.width * size.dpr));
  const backingHeight = Math.max(1, Math.round(size.height * size.dpr));

  return (
    <div
      ref={containerRef}
      onPointerDown={handleCanvasPointerDown}
      onPointerMove={handleCanvasPointerMove}
      onPointerUp={(e) => handleCanvasPointerEnd(e, true)}
      onPointerCancel={(e) => handleCanvasPointerEnd(e, false)}
      className="relative h-full w-full overflow-hidden bg-[#181715] touch-none select-none"
    >
      <canvas
        ref={canvasRef}
        width={backingWidth}
        height={backingHeight}
        className="block h-full w-full touch-none select-none"
      />
    </div>
  );
}
