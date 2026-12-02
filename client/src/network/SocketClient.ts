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
  type TankEmoteEvent,
  type TankEmoteId,
  type VoicePeerState,
  type VoiceSignalPayload,
} from '@action24/shared';

export { lerpAngle };

const MAX_SNAPSHOT_BUFFER = 10;
const INTERPOLATION_DELAY_MS = 35;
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

  private roomStateListeners = new Set<(state: RoomState) => void>();
  private roomLeaveListeners = new Set<() => void>();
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

    this.socket = socket;
    this.setConnected(socket.connected);
  }

  disconnect(): void {
    if (this.getNativeWsUrl() || this.ws) {
      this.disconnectNativeWs();
      return;
    }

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
    if (this.getNativeWsUrl() || this.ws) {
      return this.wsPlayerId;
    }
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

  createRoom(name: string, color?: string): void {
    this.ensureConnected();
    this.emitEvent(SOCKET_EVENTS.ROOM_CREATE, { name, ...(color ? { color } : {}) });
  }

  joinRoom(code: string, name: string, color?: string): void {
    this.ensureConnected();
    this.emitEvent(SOCKET_EVENTS.ROOM_JOIN, { code, name, ...(color ? { color } : {}) });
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

  updateSettings(settings: Partial<RoomSettings>): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_UPDATE_SETTINGS, settings);
  }

  toggleReady(): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_TOGGLE_READY);
  }

  addBot(): void {
    this.emitEvent(SOCKET_EVENTS.ROOM_ADD_BOT);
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
  }

  getLatestSnapshot(): GameSnapshot | null {
    const len = this.snapshotBuffer.length;
    return len > 0 ? this.snapshotBuffer[len - 1] : null;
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
    if (latest.phase === 'gameover') {
      return latest;
    }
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
