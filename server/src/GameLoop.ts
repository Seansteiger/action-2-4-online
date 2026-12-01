import type { Server } from 'socket.io';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DEFAULT_ROOM_SETTINGS,
  PHYSICS_TICK_HZ,
  PHYSICS_TICK_MS,
  RACE_TRACKS,
  SOCCER_CONFIG,
  SOCCER_GOAL_HEIGHTS,
  SOCKET_EVENTS,
  TANK_CONFIG,
  TANK_MAPS,
  type ClientToServerEvents,
  type GameEvent,
  type GameModeId,
  type GameSnapshot,
  type PlayerInfo,
  type PlayerInput,
  type RoomPhase,
  type RoomSettings,
  type ServerToClientEvents,
  type TankObstacleDef,
  type Vec2,
} from '@action24/shared';
import type { IGameMode } from './modes/IGameMode.js';
import { RaceMode } from './modes/RaceMode.js';
import { SoccerMode } from './modes/SoccerMode.js';
import { TankMode } from './modes/TankMode.js';

export type TypedServer = Server<ClientToServerEvents, ServerToClientEvents>;

export interface GameLoopCallbacks {
  onPhaseChange?: (phase: RoomPhase) => void;
  onGameOver?: (scores: Record<string, number>, winnerText?: string) => void;
}

const COUNTDOWN_SECONDS = 3;
const MAX_FRAME_DELTA_MS = 100;
const BROADCAST_EVERY_N_TICKS = 2; // 60 Hz physics -> 30 Hz snapshots
const TANK_FEELER_ANGLE_RAD = (35 * Math.PI) / 180;
const TANK_ARENA_MARGIN = 24;

function distToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
  const cx = ax + vx * t;
  const cy = ay + vy * t;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

function isPointInPolygon(px: number, py: number, pts: ReadonlyArray<Vec2>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function isPointBlockedByObstacle(
  px: number,
  py: number,
  padding: number,
  obs: TankObstacleDef
): boolean {
  if (obs.kind === 'circle') {
    const dx = px - obs.x;
    const dy = py - obs.y;
    const r = obs.radius + padding;
    return dx * dx + dy * dy <= r * r;
  }
  if (obs.kind === 'capsule') {
    const vx = obs.bx - obs.ax;
    const vy = obs.by - obs.ay;
    const lenSq = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((px - obs.ax) * vx + (py - obs.ay) * vy) / lenSq));
    const cx = obs.ax + vx * t;
    const cy = obs.ay + vy * t;
    const r = obs.rA + (obs.rB - obs.rA) * t + padding;
    const dx = px - cx;
    const dy = py - cy;
    return dx * dx + dy * dy <= r * r;
  }
  if (isPointInPolygon(px, py, obs.points)) {
    return true;
  }
  const padSq = padding * padding;
  const pts = obs.points;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (distToSegmentSq(px, py, a.x, a.y, b.x, b.y) <= padSq) {
      return true;
    }
  }
  return false;
}

function isTankPointBlocked(
  px: number,
  py: number,
  padding: number,
  obstacles: ReadonlyArray<TankObstacleDef>
): boolean {
  const minBound = TANK_ARENA_MARGIN + padding;
  if (
    px <= minBound ||
    px >= ARENA_WIDTH - minBound ||
    py <= minBound ||
    py >= ARENA_HEIGHT - minBound
  ) {
    return true;
  }
  for (const obs of obstacles) {
    if (isPointBlockedByObstacle(px, py, padding, obs)) {
      return true;
    }
  }
  return false;
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clampAxis(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(-1, Math.min(1, v));
}

function clampUnit(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  return Math.max(0, Math.min(1, v));
}

function createModeInstance(modeId: GameModeId): IGameMode {
  switch (modeId) {
    case 'tank':
      return new TankMode();
    case 'soccer':
      return new SoccerMode();
    case 'race':
      return new RaceMode();
  }
}

export class GameLoop {
  private readonly io: TypedServer;
  private readonly roomCode: string;
  private readonly modeId: GameModeId;
  private readonly players: PlayerInfo[];
  private readonly settings: RoomSettings;
  private readonly mode: IGameMode;
  private readonly callbacks: GameLoopCallbacks;

  private timer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private physicsTick = 0;
  private broadcastTick = 0;
  private phase: RoomPhase = 'countdown';
  private countdownSec = COUNTDOWN_SECONDS;
  private countdownTicks = 0;

  private lastLoopAt = 0;
  private accumulatorMs = 0;
  private pendingEvents: GameEvent[] = [];

  private lastSnapshot: GameSnapshot | null = null;
  private botSeq = 0;
  private readonly botFlickSeq = new Map<string, number>();
  private readonly botFlickTimer = new Map<string, number>();
  private readonly botAvoidSide = new Map<string, -1 | 1>();
  private readonly botLastPos = new Map<string, { x: number; y: number; stuckTicks: number }>();

  constructor(
    io: TypedServer,
    roomCode: string,
    modeId: GameModeId,
    players: PlayerInfo[],
    settings: RoomSettings = DEFAULT_ROOM_SETTINGS,
    callbacks: GameLoopCallbacks = {}
  ) {
    this.io = io;
    this.roomCode = roomCode;
    this.modeId = modeId;
    this.players = players.map((p) => ({ ...p }));
    this.settings = { ...settings };
    this.callbacks = callbacks;

    this.mode = createModeInstance(modeId);
    this.mode.init(this.players, this.settings);

    for (const p of this.players) {
      if (p.isBot) {
        this.botFlickSeq.set(p.id, 0);
        this.botFlickTimer.set(p.id, -(p.slot % 2) * 8);
      }
    }
  }

  start(): void {
    if (this.destroyed || this.timer !== null) return;

    this.phase = 'countdown';
    this.countdownSec = COUNTDOWN_SECONDS;
    this.countdownTicks = 0;
    this.physicsTick = 0;
    this.broadcastTick = 0;
    this.accumulatorMs = 0;
    this.pendingEvents = [];
    this.lastLoopAt = performance.now();

    const initialSnapshot = this.buildSnapshot([{ type: 'countdown' }]);
    this.lastSnapshot = initialSnapshot;
    this.io.to(this.roomCode).emit(SOCKET_EVENTS.GAME_SNAPSHOT, initialSnapshot);

    this.scheduleNextWake();
  }

  applyInput(playerId: string, input: PlayerInput): void {
    if (this.destroyed || this.phase !== 'playing') return;

    this.mode.applyInput(playerId, {
      seq: Number.isFinite(input.seq) ? input.seq : 0,
      moveX: clampAxis(input.moveX),
      moveY: clampAxis(input.moveY),
      action: Boolean(input.action),
      desiredAngle:
        typeof input.desiredAngle === 'number' && Number.isFinite(input.desiredAngle)
          ? input.desiredAngle
          : undefined,
      aimAngle:
        typeof input.aimAngle === 'number' && Number.isFinite(input.aimAngle)
          ? input.aimAngle
          : undefined,
      aimPower: clampUnit(input.aimPower),
      flickAngle:
        typeof input.flickAngle === 'number' && Number.isFinite(input.flickAngle)
          ? input.flickAngle
          : undefined,
      flickPower: clampUnit(input.flickPower),
      flickSeq:
        typeof input.flickSeq === 'number' && Number.isFinite(input.flickSeq)
          ? input.flickSeq
          : undefined,
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.mode.destroy();
  }

  private isActive(): boolean {
    return !this.destroyed && this.phase !== 'gameover';
  }

  private scheduleNextWake(): void {
    if (!this.isActive()) return;
    const msUntilStep = Math.max(1, Math.ceil(PHYSICS_TICK_MS - this.accumulatorMs));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pumpAccumulator();
    }, Math.min(8, msUntilStep));
  }

  private pumpAccumulator(): void {
    if (!this.isActive()) return;

    const now = performance.now();
    const elapsed = Math.min(MAX_FRAME_DELTA_MS, Math.max(0, now - this.lastLoopAt));
    this.lastLoopAt = now;
    this.accumulatorMs += elapsed;

    while (this.accumulatorMs >= PHYSICS_TICK_MS && this.isActive()) {
      this.accumulatorMs -= PHYSICS_TICK_MS;
      this.stepPhysicsTick();
    }

    if (this.isActive()) {
      this.scheduleNextWake();
    }
  }

  private stepPhysicsTick(): void {
    this.physicsTick += 1;

    if (this.phase === 'countdown') {
      this.countdownTicks += 1;
      const elapsedSec = Math.floor(this.countdownTicks / PHYSICS_TICK_HZ);
      const nextCountdown = Math.max(0, COUNTDOWN_SECONDS - elapsedSec);

      if (nextCountdown !== this.countdownSec) {
        this.countdownSec = nextCountdown;
        this.pendingEvents.push({ type: 'countdown' });
      }

      if (this.countdownSec <= 0) {
        this.phase = 'playing';
        this.callbacks.onPhaseChange?.('playing');
      }

      if (this.physicsTick % BROADCAST_EVERY_N_TICKS === 0 || this.phase === 'playing') {
        this.broadcastCurrentSnapshot();
      }
      return;
    }

    // Fixed 60 Hz playing step (dt = 16.6667ms)
    this.runBots();

    const stepEvents = this.mode.step(PHYSICS_TICK_MS);
    if (stepEvents.length > 0) {
      this.pendingEvents.push(...stepEvents);
    }

    const overResult = this.mode.isGameOver();
    if (overResult.over) {
      this.phase = 'gameover';
      this.pendingEvents.push({ type: 'win' });
      const finalSnapshot = this.buildSnapshot(this.pendingEvents, overResult.winnerText);
      this.pendingEvents = [];
      this.lastSnapshot = finalSnapshot;
      this.io.to(this.roomCode).emit(SOCKET_EVENTS.GAME_SNAPSHOT, finalSnapshot);
      this.callbacks.onGameOver?.(finalSnapshot.scores, finalSnapshot.winnerText);
      return;
    }

    // Broadcast snapshots at 30 Hz (every 2nd 60 Hz physics tick)
    if (this.physicsTick % BROADCAST_EVERY_N_TICKS === 0) {
      this.broadcastCurrentSnapshot();
    }
  }

  private broadcastCurrentSnapshot(): void {
    this.broadcastTick += 1;
    const eventsToSend = this.pendingEvents;
    this.pendingEvents = [];
    const snapshot = this.buildSnapshot(eventsToSend);
    this.lastSnapshot = snapshot;
    this.io.to(this.roomCode).emit(SOCKET_EVENTS.GAME_SNAPSHOT, snapshot);
  }

  /**
   * Advances physics deterministically without wall-clock timers (used by automated verification).
   */
  stepHeadlessForTest(ticks: number): GameSnapshot | null {
    if (this.destroyed) return this.lastSnapshot;
    if (this.phase === 'countdown') {
      this.phase = 'playing';
      this.countdownSec = 0;
    }
    if (!this.lastSnapshot) {
      this.lastSnapshot = this.buildSnapshot([]);
    }
    for (let i = 0; i < ticks && this.isActive(); i++) {
      this.stepPhysicsTick();
    }
    return this.lastSnapshot;
  }

  private buildSnapshot(events: GameEvent[], winnerText?: string): GameSnapshot {
    const now = Date.now();
    const snapshot = this.mode.getSnapshot(this.broadcastTick, this.phase, this.countdownSec);
    snapshot.serverTime = now;
    snapshot.timestamp = now;

    if (events.length > 0) {
      snapshot.events = [...events];
    } else {
      snapshot.events = [];
    }

    if (winnerText && !snapshot.winnerText) {
      snapshot.winnerText = winnerText;
    }
    return snapshot;
  }

  private runBots(): void {
    if (!this.lastSnapshot) return;
    this.botSeq += 1;

    for (const player of this.players) {
      if (!player.isBot) continue;
      const input = this.computeBotInput(player, this.lastSnapshot);
      this.mode.applyInput(player.id, input);
    }
  }

  private computeBotInput(bot: PlayerInfo, snapshot: GameSnapshot): PlayerInput {
    switch (this.modeId) {
      case 'tank':
        return this.computeTankBotInput(bot, snapshot);
      case 'soccer':
        return this.computeSoccerBotInput(bot, snapshot);
      case 'race':
        return this.computeRaceBotInput(bot, snapshot);
    }
  }

  private computeTankBotInput(bot: PlayerInfo, snapshot: GameSnapshot): PlayerInput {
    const self = snapshot.entities.find(
      (e) => e.kind === 'tank' && e.ownerId === bot.id && (e.hp === undefined || e.hp > 0)
    );
    if (!self) {
      return { seq: this.botSeq, moveX: 0, moveY: 0, action: false };
    }

    let nearest = null as (typeof snapshot.entities)[number] | null;
    let nearestDist = Infinity;

    for (const ent of snapshot.entities) {
      if (ent.kind !== 'tank' || ent.ownerId === bot.id) continue;
      if (ent.hp !== undefined && ent.hp <= 0) continue;
      if (this.settings.tankTeamMode && ent.team === bot.team) continue;

      const d = Math.hypot(ent.x - self.x, ent.y - self.y);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = ent;
      }
    }

    if (!nearest || nearestDist < 1) {
      return { seq: this.botSeq, moveX: 0, moveY: 0, action: false };
    }

    const mapDef = TANK_MAPS[this.settings.tankMap] ?? TANK_MAPS.rocks;
    const obstacles = mapDef.obstacles;
    const feelerPadding = TANK_CONFIG.radius - 1;

    const scoreRay = (angle: number): number => {
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      if (isTankPointBlocked(self.x + cosA * 45, self.y + sinA * 45, feelerPadding, obstacles)) {
        return 0;
      }
      if (isTankPointBlocked(self.x + cosA * 80, self.y + sinA * 80, feelerPadding, obstacles)) {
        return 1;
      }
      return 2;
    };

    const centerScore = scoreRay(self.angle);
    const leftScore = scoreRay(self.angle - TANK_FEELER_ANGLE_RAD);
    const rightScore = scoreRay(self.angle + TANK_FEELER_ANGLE_RAD);

    // Track stall/pinning to break deadlocks cleanly
    const prevPos = this.botLastPos.get(bot.id);
    let stuckTicks = prevPos?.stuckTicks ?? 0;
    if (prevPos) {
      const moved = Math.hypot(self.x - prevPos.x, self.y - prevPos.y);
      stuckTicks = moved < 0.7 ? stuckTicks + 1 : 0;
      if (stuckTicks > 34) {
        stuckTicks = 0;
        const curSide = this.botAvoidSide.get(bot.id) ?? (bot.slot % 2 === 0 ? 1 : -1);
        this.botAvoidSide.set(bot.id, (curSide === 1 ? -1 : 1));
      }
    }
    this.botLastPos.set(bot.id, { x: self.x, y: self.y, stuckTicks });

    const dx = nearest.x - self.x;
    const dy = nearest.y - self.y;
    const targetAngle = Math.atan2(dy, dx);
    const angleDiff = normalizeAngle(targetAngle - self.angle);
    const absAngle = Math.abs(angleDiff);

    let moveX = 0;
    let moveY = 0.35;

    if (stuckTicks >= 18) {
      // Back out and pivot when wedged against geometry
      const side = this.botAvoidSide.get(bot.id) ?? (bot.slot % 2 === 0 ? 1 : -1);
      this.botAvoidSide.set(bot.id, side);
      moveX = side;
      moveY = -0.8;
    } else if (centerScore < 2) {
      // Obstacle ahead on center ray: pick the clearer side feeler (-35 deg vs +35 deg)
      let side = this.botAvoidSide.get(bot.id);
      if (leftScore > rightScore) {
        side = -1;
      } else if (rightScore > leftScore) {
        side = 1;
      } else if (!side) {
        side = angleDiff >= 0 ? 1 : -1;
      }
      this.botAvoidSide.set(bot.id, side);

      if (leftScore === 0 && rightScore === 0 && centerScore === 0) {
        // Boxed in close: reverse while turning toward chosen side
        moveX = side;
        moveY = -0.75;
      } else {
        const steerBoost = centerScore === 0 ? 1.0 : 0.72;
        moveX = clampAxis(side * steerBoost);
        moveY = centerScore === 0 ? 0.55 : 0.88;
      }
    } else {
      // Center ray clear at 45px & 80px: track enemy while nudging away from side walls
      let feelerBias = 0;
      if (leftScore === 0 && rightScore > 0) feelerBias = 0.42;
      else if (rightScore === 0 && leftScore > 0) feelerBias = -0.42;

      // Avoid snapping straight back into a wall we are still rounding
      if (feelerBias === 0) {
        this.botAvoidSide.delete(bot.id);
      }

      moveX = clampAxis(angleDiff * 2.2 + feelerBias);
      if (nearestDist < 95) {
        moveY = -0.7;
      } else if (absAngle < 1.15) {
        moveY = 0.95;
      } else {
        moveY = 0.35;
      }
    }

    // Line-of-sight check before shooting: never blast immediate cover < 110px ahead or a teammate
    const cosF = Math.cos(self.angle);
    const sinF = Math.sin(self.angle);
    const checkMaxDist = Math.min(110, Math.max(28, nearestDist - TANK_CONFIG.radius));
    let immediateCoverBlocked = false;
    for (let dist = 26; dist <= checkMaxDist; dist += 14) {
      if (
        isTankPointBlocked(
          self.x + cosF * dist,
          self.y + sinF * dist,
          TANK_CONFIG.bulletRadius + 1,
          obstacles
        )
      ) {
        immediateCoverBlocked = true;
        break;
      }
    }

    let teammateInLine = false;
    if (this.settings.tankTeamMode) {
      const mateClearance = TANK_CONFIG.radius + TANK_CONFIG.bulletRadius + 10;
      for (const ent of snapshot.entities) {
        if (ent.kind !== 'tank' || ent.ownerId === bot.id) continue;
        if (ent.team !== bot.team) continue;
        if (ent.hp !== undefined && ent.hp <= 0) continue;

        const rx = ent.x - self.x;
        const ry = ent.y - self.y;
        const proj = rx * cosF + ry * sinF;
        if (proj > 0 && proj < nearestDist + 30) {
          const perp = Math.abs(rx * -sinF + ry * cosF);
          if (perp < mateClearance) {
            teammateInLine = true;
            break;
          }
        }
      }
    }

    const reloadReady = (self.reloadPct ?? 1) >= 1;
    const action = reloadReady && absAngle < 0.28 && !immediateCoverBlocked && !teammateInLine;

    return {
      seq: this.botSeq,
      moveX,
      moveY,
      action,
    };
  }

  private computeSoccerBotInput(bot: PlayerInfo, snapshot: GameSnapshot): PlayerInput {
    const self = snapshot.entities.find((e) => e.kind === 'soccer_player' && e.ownerId === bot.id);
    const ball = snapshot.entities.find((e) => e.kind === 'ball');

    if (!self || !ball) {
      return { seq: this.botSeq, moveX: 0, moveY: 0, action: false };
    }

    const oppGoalX =
      bot.team === 0 ? ARENA_WIDTH - SOCCER_CONFIG.pitchMarginX : SOCCER_CONFIG.pitchMarginX;
    const ownGoalX =
      bot.team === 0 ? SOCCER_CONFIG.pitchMarginX : ARENA_WIDTH - SOCCER_CONFIG.pitchMarginX;
    const goalCenterY = ARENA_HEIGHT / 2;
    const goalHeight =
      SOCCER_GOAL_HEIGHTS[snapshot.soccerGoalSize ?? this.settings.soccerGoalSize ?? 'big'];
    const clampedGoalY = Math.max(
      goalCenterY - goalHeight * 0.35,
      Math.min(goalCenterY + goalHeight * 0.35, ball.y)
    );

    const ballToGoalDx = oppGoalX - ball.x;
    const ballToGoalDy = clampedGoalY - ball.y;
    const ballToGoalDist = Math.hypot(ballToGoalDx, ballToGoalDy) || 1;
    const gx = ballToGoalDx / ballToGoalDist;
    const gy = ballToGoalDy / ballToGoalDist;

    const toBallDx = ball.x - self.x;
    const toBallDy = ball.y - self.y;
    const distToBall = Math.hypot(toBallDx, toBallDy) || 1;
    const alignment = (toBallDx * gx + toBallDy * gy) / distToBall;

    // Differentiate roles when 2+ bots share the same team: closest bot is striker, others hold deeper support
    const teamBotEntities = snapshot.entities.filter((e) => {
      if (e.kind !== 'soccer_player' || e.team !== bot.team || !e.ownerId) return false;
      const p = this.players.find((pl) => pl.id === e.ownerId);
      return Boolean(p?.isBot);
    });

    let isStriker = true;
    let strikerPos: { x: number; y: number } | null = null;
    if (teamBotEntities.length >= 2) {
      let bestId = teamBotEntities[0].ownerId;
      let bestDist = Infinity;
      for (const te of teamBotEntities) {
        const d = Math.hypot(ball.x - te.x, ball.y - te.y);
        if (d < bestDist - 1e-3) {
          bestDist = d;
          bestId = te.ownerId;
        }
      }
      isStriker = bestId === bot.id;
      const strikerEnt = teamBotEntities.find((te) => te.ownerId === bestId);
      if (strikerEnt) {
        strikerPos = { x: strikerEnt.x, y: strikerEnt.y };
      }
    }

    let targetX: number;
    let targetY: number;

    const ballNearOwnGoal = Math.abs(ball.x - ownGoalX) < 220;
    if (!isStriker && !ballNearOwnGoal) {
      // Defender/Support holds deeper tactical offset behind the striker toward own goal
      const rawAnchorX = ownGoalX + (ball.x - ownGoalX) * 0.42;
      const midX = ARENA_WIDTH / 2;
      targetX =
        bot.team === 0
          ? Math.min(midX + 20, Math.max(ownGoalX + 80, rawAnchorX))
          : Math.max(midX - 20, Math.min(ownGoalX - 80, rawAnchorX));
      targetY = goalCenterY + (ball.y - goalCenterY) * 0.58;

      if (strikerPos && Math.hypot(targetX - strikerPos.x, targetY - strikerPos.y) < 120) {
        const awayY = targetY >= strikerPos.y ? 1 : -1;
        targetY += awayY * 85;
      }
    } else if (alignment > 0.35 && distToBall < 190) {
      targetX = ball.x + gx * 8;
      targetY = ball.y + gy * 8;
    } else if (alignment < 0.15 && distToBall < 170) {
      const side = self.y - ball.y >= 0 ? 1 : -1;
      targetX = ball.x - gx * 56 - gy * side * 58;
      targetY = ball.y - gy * 56 + gx * side * 58;
    } else {
      targetX = ball.x - gx * 48;
      targetY = ball.y - gy * 48;
    }

    const minX = SOCCER_CONFIG.pitchMarginX + 20;
    const maxX = ARENA_WIDTH - SOCCER_CONFIG.pitchMarginX - 20;
    const minY = SOCCER_CONFIG.pitchMarginY + 20;
    const maxY = ARENA_HEIGHT - SOCCER_CONFIG.pitchMarginY - 20;
    targetX = Math.max(minX, Math.min(maxX, targetX));
    targetY = Math.max(minY, Math.min(maxY, targetY));

    const dx = targetX - self.x;
    const dy = targetY - self.y;
    const dLen = Math.hypot(dx, dy) || 1;
    const moveAngle = Math.atan2(dy, dx);

    const canAttackBall = isStriker || ballNearOwnGoal;
    const alignedForShot = alignment > 0.35 && distToBall < 220;
    const shotDx = ball.x - self.x;
    const shotDy = ball.y - self.y;
    const shotAngle = Math.atan2(shotDy, shotDx);
    const pointsTowardOppGoal = Math.cos(shotAngle) * (oppGoalX - self.x) > 0;

    const timer = (this.botFlickTimer.get(bot.id) ?? 0) + 1;
    if (timer < 0) {
      this.botFlickTimer.set(bot.id, timer);
      return {
        seq: this.botSeq,
        moveX: clampAxis(dx / dLen),
        moveY: clampAxis(dy / dLen),
        action: false,
        flickSeq: this.botFlickSeq.get(bot.id) ?? 0,
      };
    }

    if (timer >= 16 && canAttackBall && alignedForShot && pointsTowardOppGoal) {
      const nextFlickSeq = (this.botFlickSeq.get(bot.id) ?? 0) + 1;
      this.botFlickSeq.set(bot.id, nextFlickSeq);
      this.botFlickTimer.set(bot.id, -48);

      const flickPower = Math.max(0.58, Math.min(0.88, 0.58 + (distToBall / 480) * 0.3));
      return {
        seq: this.botSeq,
        moveX: clampAxis(dx / dLen),
        moveY: clampAxis(dy / dLen),
        action: false,
        aimAngle: shotAngle,
        aimPower: 0,
        flickAngle: shotAngle,
        flickPower,
        flickSeq: nextFlickSeq,
      };
    }

    this.botFlickTimer.set(bot.id, Math.min(timer, 16));
    return {
      seq: this.botSeq,
      moveX: clampAxis(dx / dLen),
      moveY: clampAxis(dy / dLen),
      action: false,
      aimAngle: canAttackBall && alignedForShot ? shotAngle : moveAngle,
      aimPower: canAttackBall && alignedForShot ? 0.65 : 0,
      flickSeq: this.botFlickSeq.get(bot.id) ?? 0,
    };
  }

  private computeRaceBotInput(bot: PlayerInfo, snapshot: GameSnapshot): PlayerInput {
    const self = snapshot.entities.find((e) => e.kind === 'car' && e.ownerId === bot.id);
    if (!self) {
      return { seq: this.botSeq, moveX: 0, moveY: 0, action: false };
    }

    const track = RACE_TRACKS[this.settings.raceTrack] ?? RACE_TRACKS.speedway;
    const samples = track.samples;
    const n = samples.length;

    let closestIdx = 0;
    let closestDistSq = Infinity;
    for (let i = 0; i < n; i++) {
      const dx = samples[i].x - self.x;
      const dy = samples[i].y - self.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < closestDistSq) {
        closestDistSq = dSq;
        closestIdx = i;
      }
    }

    const target = samples[(closestIdx + 5) % n];
    const targetAngle = Math.atan2(target.y - self.y, target.x - self.x);
    const angleDiff = normalizeAngle(targetAngle - self.angle);
    const shouldBoost = (self.boostPct ?? 0) > 65 && Math.abs(angleDiff) < 0.25;

    return {
      seq: this.botSeq,
      moveX: clampAxis(angleDiff * 2.5),
      moveY: 0,
      action: shouldBoost,
    };
  }
}
