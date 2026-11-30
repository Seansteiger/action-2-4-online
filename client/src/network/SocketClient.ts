import { io, type Socket } from 'socket.io-client';
import {
  lerpAngle,
  type ClientToServerEvents,
  type EntityState,
  type GameModeId,
  type GameSnapshot,
  type PlayerInput,
  type RoomSettings,
  type RoomState,
  SOCKET_EVENTS,
  type ServerToClientEvents,
} from '@action24/shared';

export { lerpAngle };

const MAX_SNAPSHOT_BUFFER = 10;
const INTERPOLATION_DELAY_MS = 50;
const TELEPORT_SNAP_DIST_PX = 250;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class SocketClient {
  private socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;
  private connected = false;

  private roomStateListeners = new Set<(state: RoomState) => void>();
  private roomLeaveListeners = new Set<() => void>();
  private snapshotListeners = new Set<(snapshot: GameSnapshot) => void>();
  private errorListeners = new Set<(message: string) => void>();
  private connectionListeners = new Set<(connected: boolean) => void>();

  private snapshotBuffer: GameSnapshot[] = [];
  private lastRoomState: RoomState | null = null;
  private serverClockOffset = 0;
  private hasClockOffset = false;

  connect(): void {
    if (this.socket) {
      if (!this.socket.connected) {
        this.socket.connect();
      }
      return;
    }

    const serverUrl =
      (import.meta.env.VITE_SERVER_URL as string | undefined)?.trim() ||
      window.location.origin;

    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(
      serverUrl,
      {
        transports: ['websocket', 'polling'],
      }
    );

    socket.on('connect', () => {
      this.setConnected(true);
    });

    socket.on('disconnect', () => {
      this.setConnected(false);
    });

    socket.on(SOCKET_EVENTS.ROOM_STATE, (state) => {
      this.lastRoomState = state;
      for (const cb of this.roomStateListeners) {
        cb(state);
      }
    });

    socket.on(SOCKET_EVENTS.GAME_SNAPSHOT, (snapshot) => {
      this.pushSnapshot(snapshot);
      for (const cb of this.snapshotListeners) {
        cb(snapshot);
      }
    });

    socket.on(SOCKET_EVENTS.ROOM_ERROR, ({ message }) => {
      for (const cb of this.errorListeners) {
        cb(message);
      }
    });

    this.socket = socket;
    this.setConnected(socket.connected);
  }

  disconnect(): void {
    if (!this.socket) {
      return;
    }
    this.socket.removeAllListeners();
    this.socket.disconnect();
    this.socket = null;
    this.lastRoomState = null;
    this.setConnected(false);
    this.clearSnapshots();
  }

  getSocketId(): string | null {
    return this.socket?.id ?? null;
  }

  /** Returns the local player's assigned team (0 = Red, 1 = Blue) from room or snapshot state. */
  getLocalTeam(): 0 | 1 | null {
    const id = this.getSocketId();
    if (!id) {
      return null;
    }
    const roomPlayer = this.lastRoomState?.players.find((p) => p.id === id);
    if (roomPlayer) {
      return roomPlayer.team;
    }
    const latest = this.snapshotBuffer[this.snapshotBuffer.length - 1];
    const entity = latest?.entities.find((e) => e.ownerId === id || e.id === id);
    return entity?.team ?? null;
  }

  getConnected(): boolean {
    return this.connected;
  }

  createRoom(name: string): void {
    if (!this.socket) {
      this.connect();
    }
    this.socket?.emit(SOCKET_EVENTS.ROOM_CREATE, { name });
  }

  joinRoom(code: string, name: string): void {
    if (!this.socket) {
      this.connect();
    }
    this.socket?.emit(SOCKET_EVENTS.ROOM_JOIN, { code, name });
  }

  leaveRoom(): void {
    this.socket?.emit(SOCKET_EVENTS.ROOM_LEAVE);
    this.lastRoomState = null;
    this.clearSnapshots();
    for (const cb of this.roomLeaveListeners) {
      cb();
    }
  }

  selectMode(mode: GameModeId): void {
    this.socket?.emit(SOCKET_EVENTS.ROOM_SELECT_MODE, { mode });
  }

  updateSettings(settings: Partial<RoomSettings>): void {
    this.socket?.emit(SOCKET_EVENTS.ROOM_UPDATE_SETTINGS, settings);
  }

  toggleReady(): void {
    this.socket?.emit(SOCKET_EVENTS.ROOM_TOGGLE_READY);
  }

  addBot(): void {
    this.socket?.emit(SOCKET_EVENTS.ROOM_ADD_BOT);
  }

  startGame(): void {
    this.socket?.emit(SOCKET_EVENTS.ROOM_START);
  }

  rematch(): void {
    this.socket?.emit(SOCKET_EVENTS.ROOM_REMATCH);
  }

  sendInput(input: PlayerInput): void {
    if (!this.socket?.connected) {
      return;
    }
    this.socket.emit(SOCKET_EVENTS.PLAYER_INPUT, input);
  }

  onRoomState(cb: (state: RoomState) => void): () => void {
    this.roomStateListeners.add(cb);
    return () => {
      this.roomStateListeners.delete(cb);
    };
  }

  onRoomLeave(cb: () => void): () => void {
    this.roomLeaveListeners.add(cb);
    return () => {
      this.roomLeaveListeners.delete(cb);
    };
  }

  onSnapshot(cb: (snapshot: GameSnapshot) => void): () => void {
    this.snapshotListeners.add(cb);
    return () => {
      this.snapshotListeners.delete(cb);
    };
  }

  onError(cb: (message: string) => void): () => void {
    this.errorListeners.add(cb);
    return () => {
      this.errorListeners.delete(cb);
    };
  }

  onConnectionChange(cb: (connected: boolean) => void): () => void {
    this.connectionListeners.add(cb);
    return () => {
      this.connectionListeners.delete(cb);
    };
  }

  clearSnapshots(): void {
    this.snapshotBuffer.length = 0;
    this.serverClockOffset = 0;
    this.hasClockOffset = false;
  }

  private pushSnapshot(snapshot: GameSnapshot): void {
    const serverTime = snapshot.serverTime ?? snapshot.timestamp;
    const sampleOffset = Date.now() - serverTime;

    if (!this.hasClockOffset || Math.abs(sampleOffset - this.serverClockOffset) > 500) {
      this.serverClockOffset = sampleOffset;
      this.hasClockOffset = true;
    } else {
      this.serverClockOffset = this.serverClockOffset * 0.85 + sampleOffset * 0.15;
    }

    // Reset ring buffer cleanly when mode, map, or tick sequence restarts
    const latest = this.snapshotBuffer[this.snapshotBuffer.length - 1];
    if (
      latest &&
      (latest.mode !== snapshot.mode ||
        latest.mapId !== snapshot.mapId ||
        snapshot.tick < latest.tick)
    ) {
      this.snapshotBuffer.length = 0;
    }

    this.snapshotBuffer.push({
      ...snapshot,
      serverTime,
    });

    if (this.snapshotBuffer.length > MAX_SNAPSHOT_BUFFER) {
      this.snapshotBuffer.shift();
    }
  }

  getInterpolatedSnapshot(nowEpochMs?: number): GameSnapshot | null {
    const len = this.snapshotBuffer.length;
    if (len === 0) {
      return null;
    }

    const latest = this.snapshotBuffer[len - 1];
    if (len === 1) {
      return latest;
    }

    // Convert monotonic performance.now() callers safely to Date.now() wall-clock epoch ms
    const clientNow =
      nowEpochMs !== undefined && nowEpochMs > 1e12 ? nowEpochMs : Date.now();
    const renderTime = clientNow - this.serverClockOffset - INTERPOLATION_DELAY_MS;

    const oldest = this.snapshotBuffer[0];
    const oldestTime = oldest.serverTime ?? oldest.timestamp;
    const latestTime = latest.serverTime ?? latest.timestamp;

    if (renderTime <= oldestTime) {
      return oldest;
    }
    if (renderTime >= latestTime) {
      return latest;
    }

    // Find snapshots S0 and S1 bracketing renderTime
    let s0 = oldest;
    let s1 = latest;
    for (let i = 0; i < len - 1; i++) {
      const a = this.snapshotBuffer[i];
      const b = this.snapshotBuffer[i + 1];
      const aTime = a.serverTime ?? a.timestamp;
      const bTime = b.serverTime ?? b.timestamp;
      if (aTime <= renderTime && renderTime <= bTime) {
        s0 = a;
        s1 = b;
        break;
      }
    }

    if (
      s0.mode !== s1.mode ||
      s0.mapId !== s1.mapId ||
      s1.phase === 'countdown' ||
      s0.phase !== s1.phase
    ) {
      return s1;
    }

    const t0 = s0.serverTime ?? s0.timestamp;
    const t1 = s1.serverTime ?? s1.timestamp;
    const span = Math.max(1, t1 - t0);
    const t = clamp((renderTime - t0) / span, 0, 1);

    const prevById = new Map<string, EntityState>();
    for (const entity of s0.entities) {
      prevById.set(entity.id, entity);
    }

    const interpolatedEntities: EntityState[] = s1.entities.map((entity) => {
      if (entity.kind === 'wall' || entity.hp === 0) {
        return entity;
      }

      const prevEntity = prevById.get(entity.id);
      if (!prevEntity || prevEntity.hp === 0) {
        return entity;
      }

      const dx = entity.x - prevEntity.x;
      const dy = entity.y - prevEntity.y;
      if (dx * dx + dy * dy > TELEPORT_SNAP_DIST_PX * TELEPORT_SNAP_DIST_PX) {
        return entity;
      }

      const reloadPct =
        prevEntity.reloadPct !== undefined && entity.reloadPct !== undefined
          ? prevEntity.reloadPct + (entity.reloadPct - prevEntity.reloadPct) * t
          : entity.reloadPct;

      const boostPct =
        prevEntity.boostPct !== undefined && entity.boostPct !== undefined
          ? prevEntity.boostPct + (entity.boostPct - prevEntity.boostPct) * t
          : entity.boostPct;

      return {
        ...entity,
        x: prevEntity.x + dx * t,
        y: prevEntity.y + dy * t,
        angle: lerpAngle(prevEntity.angle, entity.angle, t),
        reloadPct,
        boostPct,
      };
    });

    return {
      ...s1,
      entities: interpolatedEntities,
    };
  }

  private setConnected(next: boolean): void {
    if (this.connected === next) {
      return;
    }
    this.connected = next;
    for (const cb of this.connectionListeners) {
      cb(next);
    }
  }
}

export const socketClient = new SocketClient();
