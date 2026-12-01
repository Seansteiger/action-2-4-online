import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  buildTaperedCapsuleVertices,
  lerpAngle,
  polygonCentroid,
  TANK_CONFIG,
  TANK_MAPS,
  type GameModeId,
  type GameSnapshot,
  type PlayerInfo,
  type RoomPhase,
  type TankMapId,
  type Vec2,
} from '@action24/shared';
import { inputManager } from '../input/InputManager';
import { socketClient } from '../network/SocketClient';
import {
  drawArena,
  ParticleSystem,
  SkidMarkSystem,
  triggerTankRecoil,
} from './drawArena';
import { soundEngine } from './SoundEngine';

export interface GameCanvasProps {
  players: PlayerInfo[];
  localPlayerId: string | null;
  onSnapshotUpdate?: (snapshot: GameSnapshot) => void;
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

type ClientTankObstacle =
  | { kind: 'circle'; x: number; y: number; radius: number }
  | { kind: 'poly'; points: ReadonlyArray<Vec2>; centroid: Vec2 };

const TANK_OBSTACLE_CACHE = new Map<TankMapId, ClientTankObstacle[]>();
const TANK_ARENA_WALL_THICKNESS = 24;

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

function resolveTankPositionAndVelocity(
  startX: number,
  startY: number,
  startVx: number,
  startVy: number,
  radius: number,
  obstacles: ReadonlyArray<ClientTankObstacle>
): { x: number; y: number; vx: number; vy: number } {
  let x = startX;
  let y = startY;
  let vx = startVx;
  let vy = startVy;

  const minBoundX = TANK_ARENA_WALL_THICKNESS + radius;
  const maxBoundX = ARENA_WIDTH - TANK_ARENA_WALL_THICKNESS - radius;
  const minBoundY = TANK_ARENA_WALL_THICKNESS + radius;
  const maxBoundY = ARENA_HEIGHT - TANK_ARENA_WALL_THICKNESS - radius;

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
  obstacles: ReadonlyArray<ClientTankObstacle>
): { x: number; y: number; vx: number; vy: number } {
  let targetDriveVx = 0;
  let targetDriveVy = 0;
  if (moveY > TANK_CONFIG.inputDeadzone) {
    const spd = moveY * TANK_CONFIG.forwardSpeed;
    targetDriveVx = Math.cos(angle) * spd;
    targetDriveVy = Math.sin(angle) * spd;
  } else if (moveY < -TANK_CONFIG.inputDeadzone) {
    const spd = moveY * TANK_CONFIG.reverseSpeed;
    targetDriveVx = Math.cos(angle) * spd;
    targetDriveVy = Math.sin(angle) * spd;
  }

  const frameSteps = dtSec * 60;
  const stepBlend = 1 - Math.pow(1 - TANK_CONFIG.velocityBlend, frameSteps);
  const airDamp = Math.pow(0.85, frameSteps);
  const driveVx = (vx + (targetDriveVx - vx) * stepBlend) * airDamp;
  const driveVy = (vy + (targetDriveVy - vy) * stepBlend) * airDamp;

  const nextVx = Math.abs(driveVx) < 0.02 && targetDriveVx === 0 ? 0 : driveVx;
  const nextVy = Math.abs(driveVy) < 0.02 && targetDriveVy === 0 ? 0 : driveVy;
  const nextX = x + nextVx * frameSteps;
  const nextY = y + nextVy * frameSteps;

  return resolveTankPositionAndVelocity(
    nextX,
    nextY,
    nextVx,
    nextVy,
    TANK_CONFIG.radius,
    obstacles
  );
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function computeFittedSize(containerW: number, containerH: number): CanvasViewportSize {
  const safeW = Math.max(1, containerW);
  const safeH = Math.max(1, containerH);
  const scale = Math.min(safeW / ARENA_WIDTH, safeH / ARENA_HEIGHT);
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  return {
    width: Math.max(1, Math.floor(ARENA_WIDTH * scale)),
    height: Math.max(1, Math.floor(ARENA_HEIGHT * scale)),
    dpr,
  };
}

export function GameCanvas({
  players,
  localPlayerId,
  onSnapshotUpdate,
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

  const playersRef = useRef(players);
  playersRef.current = players;

  const localPlayerIdRef = useRef(localPlayerId);
  localPlayerIdRef.current = localPlayerId;

  const onSnapshotUpdateRef = useRef(onSnapshotUpdate);
  onSnapshotUpdateRef.current = onSnapshotUpdate;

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
      const next = computeFittedSize(rect.width, rect.height);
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

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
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
        const scaleX = canvas.width / ARENA_WIDTH;
        const scaleY = canvas.height / ARENA_HEIGHT;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#18181B';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        if (snapshot) {
          const mapKey = snapshot.mapId ?? null;
          if (lastModeRef.current !== snapshot.mode || lastMapIdRef.current !== mapKey) {
            particlesRef.current.clear();
            skidMarksRef.current.clear();
            traumaRef.current = 0;
            goalFlashRef.current = 0;
            lastPhaseRef.current = null;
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

          if (snapshot.tick !== lastEventTickRef.current) {
            const isTickReset = snapshot.tick <= 1 && lastEventTickRef.current > 1;
            const hasRoundEnd = snapshot.events.some((ev) => ev.type === 'roundEnd');
            const bannerCleared = hadRoundBannerRef.current && !snapshot.roundBanner;

            if (isTickReset || hasRoundEnd || bannerCleared) {
              particlesRef.current.clear();
              skidMarksRef.current.clear();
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

            if (snapshot.events.length > 0) {
              soundEngine.playEvents(snapshot.events, localPlayerIdRef.current);
              particlesRef.current.spawnFromEvents(snapshot.events, snapshot.mode);
              skidMarksRef.current.spawnFromEvents(snapshot.events);

              for (const ev of snapshot.events) {
                if (ev.type === 'shoot' && ev.ownerId) {
                  triggerTankRecoil(ev.ownerId);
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

          const isPlaying = snapshot.phase === 'playing' && !snapshot.roundBanner;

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

          // Continuous subtle engine hum for Tank Fight & Car Race while playing
          if (isPlaying && (snapshot.mode === 'tank' || snapshot.mode === 'race') && localPlayerIdRef.current) {
            const targetKind = snapshot.mode === 'tank' ? 'tank' : 'car';
            const localEntity = snapshot.entities.find(
              (e) =>
                e.kind === targetKind &&
                (e.ownerId === localPlayerIdRef.current || e.id === localPlayerIdRef.current)
            );
            if (localEntity && (snapshot.mode !== 'tank' || (localEntity.hp ?? 1) > 0)) {
              const speed = Math.hypot(localEntity.vx, localEntity.vy);
              const maxSpeed = snapshot.mode === 'tank' ? TANK_CONFIG.forwardSpeed : 7.2;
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

          ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
          ctx.save();
          if (shake > 0.001) {
            const offsetX = (Math.random() * 2 - 1) * 10 * shake;
            const offsetY = (Math.random() * 2 - 1) * 10 * shake;
            const rot = (Math.random() * 2 - 1) * 0.006 * shake;
            ctx.translate(ARENA_WIDTH / 2 + offsetX, ARENA_HEIGHT / 2 + offsetY);
            ctx.rotate(rot);
            ctx.translate(-ARENA_WIDTH / 2, -ARENA_HEIGHT / 2);
          }

          const localSoccerAim = isSoccerPlayable ? inputManager.getSoccerPreview() : undefined;

          // Zero-latency client-side prediction for the local Tank during active play
          let renderSnapshot = snapshot;
          const localId = localPlayerIdRef.current;
          const activeLatest = latestSnapshot ?? snapshot;
          const canPredictTank =
            snapshot.mode === 'tank' &&
            snapshot.phase === 'playing' &&
            !snapshot.roundBanner &&
            activeLatest.phase === 'playing' &&
            !activeLatest.roundBanner &&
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
              const targetMapId = activeLatest.mapId ?? mapKey ?? undefined;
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
                const obstacles = getTankObstaclesForMap(targetMapId);
                const { moveX, moveY } = inputManager.getCurrentTankInput();
                const isRotating = Math.abs(moveX) > TANK_CONFIG.inputDeadzone;

                if (isRotating) {
                  pred.angle = normalizeAngle(
                    pred.angle + moveX * TANK_CONFIG.turnRateRadPerSec * dtSec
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
                  obstacles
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
                if (pendingTankInputsRef.current.length > 60) {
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
                        obstacles
                      );
                      reconX = sim.x;
                      reconY = sim.y;
                      reconVx = sim.vx;
                      reconVy = sim.vy;
                    }

                    const errX = reconX - pred.x;
                    const errY = reconY - pred.y;
                    const errDist = Math.hypot(errX, errY);

                    if (errDist > 85) {
                      pred.x = reconX;
                      pred.y = reconY;
                      pred.vx = reconVx;
                      pred.vy = reconVy;
                      pred.angle = serverTank.angle;
                      inputManager.setPredictedTankAngle(pred.angle);
                    } else if (errDist > 1.5) {
                      const posAlpha = 1 - Math.exp(-10 * dtSec);
                      const clamped = resolveTankPositionAndVelocity(
                        pred.x + errX * posAlpha,
                        pred.y + errY * posAlpha,
                        pred.vx,
                        pred.vy,
                        TANK_CONFIG.radius,
                        obstacles
                      );
                      pred.x = clamped.x;
                      pred.y = clamped.y;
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

          drawArena(
            ctx,
            renderSnapshot,
            localPlayerIdRef.current,
            playersRef.current,
            particlesRef.current,
            dtSec,
            localSoccerAim,
            skidMarksRef.current,
            goalFlashRef.current
          );
          ctx.restore();
        } else {
          predictedTankRef.current = null;
          pendingTankInputsRef.current = [];
          lastAckedSeqRef.current = 0;
          lastReconciledTickRef.current = -1;
          wasRotatingRef.current = false;
          knockbackSpinActiveUntilMsRef.current = 0;
          inputManager.setPredictedTankAngle(undefined);
          isSoccerPlayableRef.current = false;
          soundEngine.updateEngineHum('tank', false, 0);
          ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
          ctx.fillStyle = '#18181B';
          ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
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

  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    soundEngine.unlock();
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
      className="relative flex h-full w-full items-center justify-center overflow-hidden bg-neutral-950 touch-none select-none"
    >
      <canvas
        ref={canvasRef}
        width={backingWidth}
        height={backingHeight}
        style={{
          width: `${size.width}px`,
          height: `${size.height}px`,
        }}
        className="block rounded-lg shadow-2xl ring-1 ring-neutral-800/80 touch-none select-none"
      />
    </div>
  );
}
