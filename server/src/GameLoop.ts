import type { Server } from 'socket.io';
import {
  DEFAULT_ROOM_SETTINGS,
  MIN_PLAYERS,
  PHYSICS_TICK_HZ,
  PHYSICS_TICK_MS,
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
import { RoyaleMode } from './modes/RoyaleMode.js';
import { TankMode } from './modes/TankMode.js';

export type TypedServer = Server<ClientToServerEvents, ServerToClientEvents>;

export interface GameLoopCallbacks {
  onPhaseChange?: (phase: RoomPhase) => void;
  onGameOver?: (scores: Record<string, number>, winnerText?: string) => void;
}

const COUNTDOWN_SECONDS = 3;
const MAX_FRAME_DELTA_MS = 100;
const BROADCAST_EVERY_N_TICKS = 2; // 60 Hz physics -> 30 Hz snapshots

function clampAxis(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(-1, Math.min(1, v));
}

function createModeInstance(modeId: GameModeId): IGameMode {
  switch (modeId) {
    case 'tank':
      return new TankMode();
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
      gadget: Boolean(input.gadget),
    });
  }

  removePlayer(playerId: string): void {
    if (this.destroyed) return;
    const index = this.players.findIndex((player) => player.id === playerId);
    if (index < 0) return;
    this.players.splice(index, 1);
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
      case 'royale':
        return this.royaleBotAI.computeInput(bot, snapshot, this.botSeq);
    }
  }
}
