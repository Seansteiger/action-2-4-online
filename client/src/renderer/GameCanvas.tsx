import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  lerpAngle,
  TANK_CONFIG,
  type GameModeId,
  type GameSnapshot,
  type PlayerInfo,
  type RoomPhase,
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
          const canPredictTank =
            snapshot.mode === 'tank' &&
            snapshot.phase === 'playing' &&
            !snapshot.roundBanner &&
            Boolean(localId);

          if (!canPredictTank) {
            predictedTankRef.current = null;
          } else {
            const serverTank = snapshot.entities.find(
              (e) => e.kind === 'tank' && (e.id === localId || e.ownerId === localId)
            );

            if (!serverTank || serverTank.hp === 0) {
              predictedTankRef.current = null;
            } else {
              const targetMapId = mapKey ?? undefined;
              if (!predictedTankRef.current || predictedTankRef.current.mapId !== targetMapId) {
                predictedTankRef.current = {
                  x: serverTank.x,
                  y: serverTank.y,
                  vx: serverTank.vx,
                  vy: serverTank.vy,
                  angle: serverTank.angle,
                  mapId: targetMapId,
                };
              } else {
                const pred = predictedTankRef.current;
                const { moveX, moveY } = inputManager.getCurrentTankInput();

                if (Math.abs(moveX) > TANK_CONFIG.inputDeadzone) {
                  pred.angle = normalizeAngle(
                    pred.angle + moveX * TANK_CONFIG.turnRateRadPerSec * dtSec
                  );
                }

                let targetDriveVx = 0;
                let targetDriveVy = 0;
                if (moveY > TANK_CONFIG.inputDeadzone) {
                  const spd = moveY * TANK_CONFIG.forwardSpeed;
                  targetDriveVx = Math.cos(pred.angle) * spd;
                  targetDriveVy = Math.sin(pred.angle) * spd;
                } else if (moveY < -TANK_CONFIG.inputDeadzone) {
                  const spd = moveY * TANK_CONFIG.reverseSpeed;
                  targetDriveVx = Math.cos(pred.angle) * spd;
                  targetDriveVy = Math.sin(pred.angle) * spd;
                }

                const frameSteps = dtSec * 60;
                const stepBlend = 1 - Math.pow(1 - TANK_CONFIG.velocityBlend, frameSteps);
                const airDamp = Math.pow(0.85, frameSteps);
                const driveVx = (pred.vx + (targetDriveVx - pred.vx) * stepBlend) * airDamp;
                const driveVy = (pred.vy + (targetDriveVy - pred.vy) * stepBlend) * airDamp;

                pred.vx = Math.abs(driveVx) < 0.02 && targetDriveVx === 0 ? 0 : driveVx;
                pred.vy = Math.abs(driveVy) < 0.02 && targetDriveVy === 0 ? 0 : driveVy;
                pred.x += pred.vx * frameSteps;
                pred.y += pred.vy * frameSteps;

                const errX = serverTank.x - pred.x;
                const errY = serverTank.y - pred.y;
                const errDist = Math.hypot(errX, errY);

                if (errDist > 55) {
                  pred.x = serverTank.x;
                  pred.y = serverTank.y;
                  pred.vx = serverTank.vx;
                  pred.vy = serverTank.vy;
                  pred.angle = serverTank.angle;
                } else {
                  const angleRate = Math.abs(moveX) > 0.1 ? 3.5 : 12;
                  const angleAlpha = 1 - Math.exp(-angleRate * dtSec);
                  pred.angle = normalizeAngle(lerpAngle(pred.angle, serverTank.angle, angleAlpha));

                  const posRate = Math.abs(moveY) > TANK_CONFIG.inputDeadzone ? 8 : 14;
                  const posAlpha = 1 - Math.exp(-posRate * dtSec);
                  pred.x += errX * posAlpha;
                  pred.y += errY * posAlpha;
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
