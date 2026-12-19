import { io, type Socket } from 'socket.io-client';
import {
  lerpAngle,
  type ChatMessage,
  type ClientToServerEvents,
  type EntityState,
  type GameModeId,
  type GameSnapshot,
  type PlayerInput,
  type RoomSettings,
  type RoomState,
  SOCKET_EVENTS,
  type ServerToClientEvents,
  type TankCustomization,
  type TankEmoteEvent,
  type TankEmoteId,
  type TeamId,
  type VoicePeerState,
  type VoiceSignalPayload,
} from '@action24/shared';

export { lerpAngle };

const MAX_SNAPSHOT_BUFFER = 16;
const BASE_INTERPOLATION_DELAY_MS = 45;
const MAX_INTERPOLATION_DELAY_MS = 95;
const PING_INTERVAL_MS = 2000;
const INITIAL_PING_DELAY_MS = 150;
const TELEPORT_SNAP_DIST_PX = 250;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

interface WireMessage {
  e?: string;
  d?: unknown;
}

export class SocketClient {
  private socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;
  private ws: WebSocket | null = null;
  private wsPlayerId: string | null = null;
  private wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private wsReconnectAttempts = 0;
  private wsManuallyDisconnected = false;
  private wsPendingQueue: string[] = [];
  private connected = false;
  private pingMs: number | null = null;
  private pingListeners = new Set<(pingMs: number | null) => void>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private initialPingTimeout: ReturnType<typeof setTimeout> | null = null;

  private roomStateListeners = new Set<(state: RoomState) => void>();
  private roomLeaveListeners = new Set<() => void>();
  private kickedListeners = new Set<(reason: string) => void>();
  private snapshotListeners = new Set<(snapshot: GameSnapshot) => void>();
  private errorListeners = new Set<(message: string) => void>();
  private connectionListeners = new Set<(connected: boolean) => void>();
  private emoteListeners = new Set<(ev: TankEmoteEvent) => void>();
  private chatListeners = new Set<(msg: ChatMessage) => void>();
  private voicePeersListeners = new Set<(peers: VoicePeerState[]) => void>();
  private voiceSignalListeners = new Set<
    (payload: { fromId: string; signal: VoiceSignalPayload }) => void
  >();

  private snapshotBuffer: GameSnapshot[] = [];
  private lastRoomState: RoomState | null = null;
  private serverClockOffset = 0;
  private hasClockOffset = false;
  private lastSnapshotArrivalMs: number | null = null;
  private snapshotJitterMs = 0;

  private getNativeWsUrl(): string {
    return (import.meta.env.VITE_WS_URL as string | undefined)?.trim() || '';
  }

  connect(): void {
    const wsUrl = this.getNativeWsUrl();
    if (wsUrl) {
      this.connectNativeWs(wsUrl);
      return;
    }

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
      this.handleRoomState(state);
    });

    socket.on(SOCKET_EVENTS.GAME_SNAPSHOT, (snapshot) => {
      this.handleSnapshot(snapshot);
    });

    socket.on(SOCKET_EVENTS.ROOM_ERROR, ({ message }) => {
      this.handleError(message);
    });

    socket.on(SOCKET_EVENTS.ROOM_KICKED, (payload) => {
      this.handleKicked(payload?.reason || 'You were removed by the host.');
    });

    socket.on(SOCKET_EVENTS.ROOM_EMOTE_EVENT, (ev) => {
      this.handleEmoteEvent(ev);
    });

    socket.on(SOCKET_EVENTS.ROOM_CHAT_MESSAGE, (msg) => {
      this.handleChatMessage(msg);
    });

    socket.on(SOCKET_EVENTS.VOICE_PEERS, (payload) => {
      this.handleVoicePeers(Array.isArray(payload?.peers) ? payload.peers : []);
    });

    socket.on(SOCKET_EVENTS.VOICE_SIGNAL, (payload) => {
      this.handleVoiceSignal(payload);
    });

    socket.on(SOCKET_EVENTS.NET_PONG, (payload) => {
      this.handlePong(payload);
    });

    this.socket = socket;
    this.setConnected(socket.connected);
  }

  disconnect(): void {
    if (this.getNativeWsUrl() || this.ws) {
      this.disconnectNativeWs();
      return;
    }

    if (!this.socket) {
      this.stopPingLoop();
      return;
    }
    this.socket.removeAllListeners();
    this.socket.disconnect();
    this.socket = null;
    this.lastRoomState = null;
    this.setConnected(false);
    this.stopPingLoop();
    this.clearSnapshots();
  }

  getSocketId(): string | null {
    if (this.getNativeWsUrl() || this.ws) {
      return this.wsPlayerId;
    }
    return this.socket?.id ?? null;
  }

  /** Returns the local player's assigned team (0 = Red, 1 = Blue, 2 = Green) from room or snapshot state. */
  getLocalTeam(): TeamId | null {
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

  getPingMs(): number | null {
    return this.pingMs;
  }

  onPingChange(cb: (pingMs: number | null) => void): () => void {
    this.pingListeners.add(cb);
    return () => {
      this.pingListeners.delete(cb);
    };
  }

  createRoom(
    name: string,
    color?: string,
    tankCustomization?: Partial<TankCustomization>
  ): void {
    this.ensureConnected();
    this.emitEvent(SOCKET_EVENTS.ROOM_CREATE, {
      name,
      ...(color ? { color } : {}),
      ...(tankCustomization ? { tankCustomization } : {}),
    });
  }

  joinRoom(
    code: string,
    name: string,
    color?: string,
    tankCustomization?: Partial<TankCustomization>
  ): void {
    this.ensureConnected();
    this.emitEvent(SOCKET_EVENTS.ROOM_JOIN, {
      code,
      name,
      ...(color ? { color } : {}),
      ...(tankCustomization ? { tankCustomization } : {}),
    });
  }

  leaveRoom(): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_LEAVE);
    this.lastRoomState = null;
    this.clearSnapshots();
    for (const cb of this.roomLeaveListeners) {
      cb();
    }
  }

  selectMode(mode: GameModeId): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_SELECT_MODE, { mode });
  }

  selectColor(color: string): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_SELECT_COLOR, { color });
  }

  selectTankCustomization(customization: Partial<TankCustomization>): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_SELECT_TANK_CUSTOMIZATION, { customization });
  }

  updateSettings(settings: Partial<RoomSettings>): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_UPDATE_SETTINGS, settings);
  }

  toggleReady(): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_TOGGLE_READY);
  }

  switchTeam(playerId?: string, team?: TeamId): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_SWITCH_TEAM, {
      ...(playerId ? { playerId } : {}),
      ...(team === 0 || team === 1 || team === 2 ? { team } : {}),
    });
  }

  toggleTeamLock(playerId: string, locked?: boolean): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_TOGGLE_TEAM_LOCK, {
      playerId,
      ...(typeof locked === 'boolean' ? { locked } : {}),
    });
  }

  addBot(): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_ADD_BOT);
  }

  kickPlayer(playerId: string): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_KICK, { playerId });
  }

  startGame(): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_START);
  }

  rematch(): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_REMATCH);
  }

  sendEmote(emote: TankEmoteId): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_EMOTE, { emote });
  }

  sendChat(text: string): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_CHAT, { text });
  }

  setVoiceState(joined: boolean, muted: boolean): void {
    this.emitEvent(SOCKET_EVENTS.VOICE_STATE, { joined, muted });
  }

  sendVoiceSignal(targetId: string, signal: VoiceSignalPayload): void {
    this.emitEvent(SOCKET_EVENTS.VOICE_SIGNAL, { targetId, signal });
  }

  sendInput(input: PlayerInput): void {
    if (this.getNativeWsUrl() || this.ws) {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.connected) {
        return;
      }
      this.ws.send(JSON.stringify({ e: SOCKET_EVENTS.PLAYER_INPUT, d: input }));
      return;
    }

    if (!this.socket?.connected) {
      return;
    }
    this.socket.emit(SOCKET_EVENTS.PLAYER_INPUT, input);
  }

  private ensureConnected(): void {
    if (this.getNativeWsUrl()) {
      if (!this.ws || (this.ws.readyState !== WebSocket.OPEN && this.ws.readyState !== WebSocket.CONNECTING)) {
        this.connect();
      }
      return;
    }
    if (!this.socket) {
      this.connect();
    }
  }

  private emitEvent<E extends keyof ClientToServerEvents>(
    event: E,
    ...args: Parameters<ClientToServerEvents[E]>
  ): void {
    const payload = args[0];
    if (this.getNativeWsUrl() || this.ws) {
      const encoded = JSON.stringify({ e: event, d: payload });
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(encoded);
      } else {
        this.wsPendingQueue.push(encoded);
      }
      return;
    }

    this.socket?.emit(event, ...args);
  }

  private connectNativeWs(wsUrl: string): void {
    this.wsManuallyDisconnected = false;
    if (this.wsReconnectTimer !== null) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }

    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.wsReconnectAttempts = 0;
      if (this.wsPendingQueue.length > 0) {
        const queued = this.wsPendingQueue.splice(0);
        for (const msg of queued) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(msg);
          }
        }
      }
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws || typeof event.data !== 'string') return;
      let msg: WireMessage;
      try {
        msg = JSON.parse(event.data) as WireMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.e !== 'string') return;

      switch (msg.e) {
        case 'hello': {
          const payload = msg.d as { id?: string } | undefined;
          this.wsPlayerId = typeof payload?.id === 'string' ? payload.id : null;
          this.setConnected(true);
          break;
        }
        case SOCKET_EVENTS.ROOM_STATE:
          this.handleRoomState(msg.d as RoomState);
          break;
        case SOCKET_EVENTS.GAME_SNAPSHOT:
          this.handleSnapshot(msg.d as GameSnapshot);
          break;
        case SOCKET_EVENTS.ROOM_ERROR: {
          const payload = msg.d as { message?: string } | undefined;
          this.handleError(payload?.message ?? 'Unknown server error.');
          break;
        }
        case SOCKET_EVENTS.ROOM_KICKED: {
          const payload = msg.d as { reason?: string } | undefined;
          this.handleKicked(payload?.reason || 'You were removed by the host.');
          break;
        }
        case SOCKET_EVENTS.ROOM_EMOTE_EVENT:
          this.handleEmoteEvent(msg.d as TankEmoteEvent);
          break;
        case SOCKET_EVENTS.ROOM_CHAT_MESSAGE:
          this.handleChatMessage(msg.d as ChatMessage);
          break;
        case SOCKET_EVENTS.VOICE_PEERS: {
          const payload = msg.d as { peers?: VoicePeerState[] } | undefined;
          this.handleVoicePeers(Array.isArray(payload?.peers) ? payload.peers : []);
          break;
        }
        case SOCKET_EVENTS.VOICE_SIGNAL:
          this.handleVoiceSignal(msg.d as { fromId: string; signal: VoiceSignalPayload });
          break;
        case SOCKET_EVENTS.NET_PONG:
          this.handlePong(msg.d as { t?: number } | undefined);
          break;
        default:
          break;
      }
    };

    ws.onerror = () => {
      // Browser fires close immediately after error; reconnect is scheduled in onclose.
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.wsPlayerId = null;
      this.setConnected(false);
      if (!this.wsManuallyDisconnected) {
        this.scheduleNativeWsReconnect();
      }
    };

    this.ws = ws;
  }

  private scheduleNativeWsReconnect(): void {
    if (this.wsManuallyDisconnected || this.wsReconnectTimer !== null) {
      return;
    }
    const delayMs = Math.min(5000, Math.round(500 * Math.pow(1.5, this.wsReconnectAttempts)));
    this.wsReconnectAttempts += 1;
    this.wsReconnectTimer = setTimeout(() => {
      this.wsReconnectTimer = null;
      if (!this.wsManuallyDisconnected) {
        this.connect();
      }
    }, delayMs);
  }

  private disconnectNativeWs(): void {
    this.wsManuallyDisconnected = true;
    if (this.wsReconnectTimer !== null) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }
    this.wsPendingQueue.length = 0;

    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000, 'Client disconnect');
      }
    }

    this.wsPlayerId = null;
    this.lastRoomState = null;
    this.setConnected(false);
    this.stopPingLoop();
    this.clearSnapshots();
  }

  private handleRoomState(state: RoomState): void {
    this.lastRoomState = state;
    for (const cb of this.roomStateListeners) {
      cb(state);
    }
  }

  private handleSnapshot(snapshot: GameSnapshot): void {
    this.pushSnapshot(snapshot);
    for (const cb of this.snapshotListeners) {
      cb(snapshot);
    }
  }

  private handleError(message: string): void {
    for (const cb of this.errorListeners) {
      cb(message);
    }
  }

  private handleKicked(reason: string): void {
    this.lastRoomState = null;
    this.clearSnapshots();
    for (const cb of this.kickedListeners) {
      cb(reason);
    }
  }

  private handleEmoteEvent(ev: TankEmoteEvent): void {
    if (!ev) return;
    for (const cb of this.emoteListeners) {
      cb(ev);
    }
  }

  private handleChatMessage(msg: ChatMessage): void {
    if (!msg) return;
    for (const cb of this.chatListeners) {
      cb(msg);
    }
  }

  private handleVoicePeers(peers: VoicePeerState[]): void {
    for (const cb of this.voicePeersListeners) {
      cb(peers);
    }
  }

  private handleVoiceSignal(payload: { fromId: string; signal: VoiceSignalPayload }): void {
    if (!payload) return;
    for (const cb of this.voiceSignalListeners) {
      cb(payload);
    }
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

  onKicked(cb: (reason: string) => void): () => void {
    this.kickedListeners.add(cb);
    return () => {
      this.kickedListeners.delete(cb);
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

  onEmote(cb: (ev: TankEmoteEvent) => void): () => void {
    this.emoteListeners.add(cb);
    return () => {
      this.emoteListeners.delete(cb);
    };
  }

  onChat(cb: (msg: ChatMessage) => void): () => void {
    this.chatListeners.add(cb);
    return () => {
      this.chatListeners.delete(cb);
    };
  }

  onVoicePeers(cb: (peers: VoicePeerState[]) => void): () => void {
    this.voicePeersListeners.add(cb);
    return () => {
      this.voicePeersListeners.delete(cb);
    };
  }

  onVoiceSignal(
    cb: (payload: { fromId: string; signal: VoiceSignalPayload }) => void
  ): () => void {
    this.voiceSignalListeners.add(cb);
    return () => {
      this.voiceSignalListeners.delete(cb);
    };
  }

  clearSnapshots(): void {
    this.snapshotBuffer.length = 0;
    this.serverClockOffset = 0;
    this.hasClockOffset = false;
    this.lastSnapshotArrivalMs = null;
    this.snapshotJitterMs = 0;
  }

  getLatestSnapshot(): GameSnapshot | null {
    const len = this.snapshotBuffer.length;
    return len > 0 ? this.snapshotBuffer[len - 1] : null;
  }

  private pushSnapshot(snapshot: GameSnapshot): void {
    const arrivalNow = performance.now();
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
    const isSequenceReset =
      latest !== undefined &&
      (latest.mode !== snapshot.mode ||
        latest.mapId !== snapshot.mapId ||
        snapshot.tick < latest.tick);

    if (isSequenceReset) {
      this.snapshotBuffer.length = 0;
      this.snapshotJitterMs = 0;
    } else if (latest && this.lastSnapshotArrivalMs !== null) {
      const arrivalDelta = arrivalNow - this.lastSnapshotArrivalMs;
      const expectedDelta = Math.max(10, serverTime - (latest.serverTime ?? latest.timestamp));
      const jitterSample = clamp(Math.abs(arrivalDelta - expectedDelta), 0, 45);
      this.snapshotJitterMs = clamp(this.snapshotJitterMs * 0.85 + jitterSample * 0.15, 0, 45);
    }
    this.lastSnapshotArrivalMs = arrivalNow;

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
    if (latest.phase === 'gameover') {
      return latest;
    }
    if (len === 1) {
      return latest;
    }

    // Convert monotonic performance.now() callers safely to Date.now() wall-clock epoch ms
    const clientNow =
      nowEpochMs !== undefined && nowEpochMs > 1e12 ? nowEpochMs : Date.now();
    const interpDelayMs = clamp(
      BASE_INTERPOLATION_DELAY_MS + this.snapshotJitterMs * 1.6,
      BASE_INTERPOLATION_DELAY_MS,
      MAX_INTERPOLATION_DELAY_MS
    );
    const renderTime = clientNow - this.serverClockOffset - interpDelayMs;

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

      return {
        ...entity,
        x: prevEntity.x + dx * t,
        y: prevEntity.y + dy * t,
        angle: lerpAngle(prevEntity.angle, entity.angle, t),
        reloadPct,
      };
    });

    let tankMapState = s1.tankMapState;
    if (
      s0.tankMapState &&
      s1.tankMapState &&
      s0.tankMapState.mapId === s1.tankMapState.mapId
    ) {
      const prevRotatorById = new Map(
        s0.tankMapState.rotators.map((rotator) => [rotator.id, rotator])
      );
      const rotators = s1.tankMapState.rotators.map((nextRotator) => {
        const prevRotator = prevRotatorById.get(nextRotator.id);
        if (!prevRotator) {
          return nextRotator;
        }
        const angularDiff = Math.abs(
          Math.atan2(
            Math.sin(nextRotator.angle - prevRotator.angle),
            Math.cos(nextRotator.angle - prevRotator.angle)
          )
        );
        if (angularDiff > 0.5) {
          return nextRotator;
        }
        return {
          ...nextRotator,
          angle: lerpAngle(prevRotator.angle, nextRotator.angle, t),
        };
      });

      const prevGateById = new Map(
        s0.tankMapState.gates.map((gate) => [gate.id, gate])
      );
      const gates = s1.tankMapState.gates.map((nextGate) => {
        const prevGate = prevGateById.get(nextGate.id);
        if (!prevGate || prevGate.phase !== nextGate.phase) {
          return nextGate;
        }
        return {
          ...nextGate,
          progress: prevGate.progress + (nextGate.progress - prevGate.progress) * t,
        };
      });

      tankMapState = {
        ...s1.tankMapState,
        rotators,
        gates,
      };
    }

    let royaleState = s1.royaleState;
    if (s0.royaleState && s1.royaleState) {
      const previousRotators = new Map(
        s0.royaleState.rotators.map((rotator) => [rotator.id, rotator])
      );
      const rotators = s1.royaleState.rotators.map((nextRotator) => {
        const previous = previousRotators.get(nextRotator.id);
        if (!previous) return nextRotator;
        const angularDiff = Math.abs(
          Math.atan2(
            Math.sin(nextRotator.angle - previous.angle),
            Math.cos(nextRotator.angle - previous.angle)
          )
        );
        if (angularDiff > 0.5) return nextRotator;
        return { ...nextRotator, angle: lerpAngle(previous.angle, nextRotator.angle, t) };
      });
      const previousGates = new Map(s0.royaleState.gates.map((gate) => [gate.id, gate]));
      const gates = s1.royaleState.gates.map((nextGate) => {
        const previous = previousGates.get(nextGate.id);
        if (!previous || previous.phase !== nextGate.phase) return nextGate;
        return {
          ...nextGate,
          progress: previous.progress + (nextGate.progress - previous.progress) * t,
        };
      });
      royaleState = { ...s1.royaleState, rotators, gates };
    }

    return {
      ...s1,
      entities: interpolatedEntities,
      ...(tankMapState !== undefined ? { tankMapState } : {}),
      ...(royaleState !== undefined ? { royaleState } : {}),
    };
  }

  private setConnected(next: boolean): void {
    if (this.connected === next) {
      return;
    }
    this.connected = next;
    if (next) {
      this.startPingLoop();
    } else {
      this.stopPingLoop();
    }
    for (const cb of this.connectionListeners) {
      cb(next);
    }
  }

  private startPingLoop(): void {
    this.clearPingTimers();
    this.initialPingTimeout = setTimeout(() => {
      this.initialPingTimeout = null;
      if (this.connected) {
        this.sendPing();
      }
    }, INITIAL_PING_DELAY_MS);
    this.pingTimer = setInterval(() => {
      if (this.connected) {
        this.sendPing();
      }
    }, PING_INTERVAL_MS);
  }

  private stopPingLoop(): void {
    this.clearPingTimers();
    if (this.pingMs !== null) {
      this.pingMs = null;
      this.notifyPingListeners();
    }
  }

  private clearPingTimers(): void {
    if (this.initialPingTimeout !== null) {
      clearTimeout(this.initialPingTimeout);
      this.initialPingTimeout = null;
    }
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private sendPing(): void {
    if (!this.connected) {
      return;
    }
    const payload = { t: performance.now() };
    if (this.getNativeWsUrl() || this.ws) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ e: SOCKET_EVENTS.NET_PING, d: payload }));
      }
      return;
    }
    if (this.socket?.connected) {
      this.socket.emit(SOCKET_EVENTS.NET_PING, payload);
    }
  }

  private handlePong(payload?: { t?: number }): void {
    if (!payload || typeof payload.t !== 'number' || !Number.isFinite(payload.t)) {
      return;
    }
    const sample = Math.max(1, Math.round(performance.now() - payload.t));
    this.pingMs =
      this.pingMs === null
        ? sample
        : Math.round(this.pingMs * 0.55 + sample * 0.45);
    this.notifyPingListeners();
  }

  private notifyPingListeners(): void {
    for (const cb of this.pingListeners) {
      cb(this.pingMs);
    }
  }
}

export const socketClient = new SocketClient();
