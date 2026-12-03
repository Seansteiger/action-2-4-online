import type { Server } from 'socket.io';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DEFAULT_ROOM_SETTINGS,
  PHYSICS_TICK_HZ,
  PHYSICS_TICK_MS,
  MIN_PLAYERS,
  RACE_TRACKS,
  SOCCER_CONFIG,
  SOCCER_GOAL_HEIGHTS,
  SOCKET_EVENTS,
  type ClientToServerEvents,
  type GameEvent,
  type GameModeId,
  type GameSnapshot,
  type PlayerInfo,
  type PlayerInput,
  type RoomPhase,
  type RoomSettings,
  type ServerToClientEvents,
} from '@action24/shared';
import { TankBotAI } from './TankBotAI.js';
import { RoyaleBotAI } from './RoyaleBotAI.js';
import type { IGameMode } from './modes/IGameMode.js';
import { RaceMode } from './modes/RaceMode.js';
import { RoyaleMode } from './modes/RoyaleMode.js';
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
    case 'royale':
      return new RoyaleMode();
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
  private readonly tankBotAI = new TankBotAI();
  private readonly royaleBotAI = new RoyaleBotAI();
  private readonly botFlickSeq = new Map<string, number>();
  private readonly botFlickTimer = new Map<string, number>();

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
    this.players = players.map((p) => ({
      ...p,
      ...(p.tankCustomization ? { tankCustomization: { ...p.tankCustomization } } : {}),
    }));
    this.settings = {
      ...settings,
      tankStageQueue: [...(settings.tankStageQueue ?? DEFAULT_ROOM_SETTINGS.tankStageQueue)],
    };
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
    this.emitSnapshot(initialSnapshot);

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
      fireAngle:
        typeof input.fireAngle === 'number' && Number.isFinite(input.fireAngle)
          ? input.fireAngle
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
      gadget: Boolean(input.gadget),
    });
  }

  removePlayer(playerId: string): void {
    if (this.destroyed) return;
    const index = this.players.findIndex((player) => player.id === playerId);
    if (index < 0) return;
    this.players.splice(index, 1);
    this.botFlickSeq.delete(playerId);
    this.botFlickTimer.delete(playerId);
    this.mode.removePlayer(playerId);

    const remaining = this.players.filter((player) => player.isBot || player.connected);
    if (remaining.length >= MIN_PLAYERS) return;

    this.phase = 'gameover';
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const winnerText =
      remaining.length === 1 ? `${remaining[0].name} Wins!` : 'Match ended.';
    this.broadcastTick += 1;
    const finalSnapshot = this.buildSnapshot([], winnerText);
    this.pendingEvents = [];
    this.lastSnapshot = finalSnapshot;
    this.emitSnapshot(finalSnapshot);
    this.callbacks.onGameOver?.(finalSnapshot.scores, winnerText);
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
      if (this.mode instanceof TankMode) {
        this.mode.stepCountdown(PHYSICS_TICK_MS);
      }
      if (this.mode instanceof RoyaleMode) {
        this.mode.stepCountdown(PHYSICS_TICK_MS);
      }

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
      if (this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      this.pendingEvents.push({ type: 'win' });
      this.broadcastTick += 1;
      const finalSnapshot = this.buildSnapshot(this.pendingEvents, overResult.winnerText);
      this.pendingEvents = [];
      this.lastSnapshot = finalSnapshot;
      this.emitSnapshot(finalSnapshot);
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
    this.emitSnapshot(snapshot);
  }

  private emitSnapshot(snapshot: GameSnapshot): void {
    if (typeof this.mode.getSnapshotForPlayer === 'function') {
      for (const player of this.players) {
        if (!player.isBot && player.connected) {
          this.io.to(player.id).emit(
            SOCKET_EVENTS.GAME_SNAPSHOT,
            this.mode.getSnapshotForPlayer(player.id, snapshot)
          );
        }
      }
      return;
    }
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
        return this.tankBotAI.computeInput(bot, snapshot, this.botSeq, this.settings);
      case 'soccer':
        return this.computeSoccerBotInput(bot, snapshot);
      case 'race':
        return this.computeRaceBotInput(bot, snapshot);
      case 'royale':
        return this.royaleBotAI.computeInput(bot, snapshot, this.botSeq);
    }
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
