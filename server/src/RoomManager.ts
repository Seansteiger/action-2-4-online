import {
  DEFAULT_ROOM_SETTINGS,
  getMaxPlayersForMode,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PLAYER_COLORS,
  RACE_TRACKS,
  sanitizeTankCustomization,
  SOCKET_EVENTS,
  TANK_MAPS,
  TANK_MAX_STAGE_QUEUE,
  TANK_SPEED_OPTIONS,
  type ChatMessage,
  type GameModeId,
  type PlayerInfo,
  type PlayerInput,
  type RaceHandlingPreset,
  type RoomPhase,
  type RoomSettings,
  type RoomState,
  type SoccerGoalSize,
  type TankCustomization,
  type TankDriftPreset,
  type TankEmoteId,
  type TankMapId,
  type TankReloadMs,
  type TankSpeedMultiplier,
  type TankStageMode,
  type VoicePeerState,
  type VoiceSignalPayload,
} from '@action24/shared';
import { GameLoop, type TypedServer } from './GameLoop.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;
const VALID_MODES = new Set<GameModeId>(['tank', 'soccer', 'race', 'royale']);
const VALID_HANDLING = new Set<RaceHandlingPreset>(['formula', 'balanced', 'rally']);
const VALID_RELOAD_MS = new Set<TankReloadMs>([2000, 4000, 5000]);
const VALID_SOCCER_GOAL_SIZES = new Set<SoccerGoalSize>(['big', 'small']);
const VALID_TANK_DRIFT = new Set<TankDriftPreset>(['tight', 'classic', 'drift']);
const VALID_TANK_STAGE_MODES = new Set<TankStageMode>(['single', 'playlist', 'random']);
const VALID_EMOTES = new Set<TankEmoteId>(['spin', 'hop', 'wave', 'salute']);
const VALID_VOICE_SIGNAL_TYPES = new Set<VoiceSignalPayload['type']>(['offer', 'answer', 'ice']);
const EMOTE_COOLDOWN_MS = 1000;
const CHAT_COOLDOWN_MS = 900;
const CHAT_MAX_LENGTH = 80;

const BOT_TANK_CUSTOMIZATIONS: readonly TankCustomization[] = [
  { hull: 'heavy', turret: 'twin', pattern: 'stripes', accent: 'gold' },
  { hull: 'sleek', turret: 'sniper', pattern: 'chevron', accent: 'cyan' },
  { hull: 'compact', turret: 'hex', pattern: 'camo', accent: 'lime' },
  { hull: 'standard', turret: 'classic', pattern: 'solid', accent: 'white' },
  { hull: 'heavy', turret: 'hex', pattern: 'chevron', accent: 'crimson' },
  { hull: 'sleek', turret: 'twin', pattern: 'camo', accent: 'obsidian' },
  { hull: 'compact', turret: 'sniper', pattern: 'stripes', accent: 'lime' },
  { hull: 'standard', turret: 'hex', pattern: 'chevron', accent: 'cyan' },
  { hull: 'heavy', turret: 'classic', pattern: 'camo', accent: 'gold' },
  { hull: 'sleek', turret: 'classic', pattern: 'solid', accent: 'white' },
];

interface RoomRecord {
  code: string;
  hostId: string;
  mode: GameModeId;
  phase: RoomPhase;
  settings: RoomSettings;
  players: PlayerInfo[];
  chatMessages: ChatMessage[];
  loop: GameLoop | null;
  voicePeers: Map<string, VoicePeerState>;
  lastEmoteAt: Map<string, number>;
  lastChatAt: Map<string, number>;
}

function sanitizeName(raw: string, fallback: string): string {
  const trimmed = (raw ?? '').trim().slice(0, 16);
  return trimmed.length > 0 ? trimmed : fallback;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function isValidPlayerColor(color: unknown): color is string {
  return typeof color === 'string' && (PLAYER_COLORS as readonly string[]).includes(color);
}

function findFirstFreeColor(room: RoomRecord, excludePlayerId?: string): string {
  const used = new Set(
    room.players.filter((p) => p.id !== excludePlayerId).map((p) => p.color)
  );
  for (const color of PLAYER_COLORS) {
    if (!used.has(color)) return color;
  }
  return PLAYER_COLORS[0];
}

export class RoomManager {
  private readonly io: TypedServer;
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly socketToRoom = new Map<string, string>();
  private botSeq = 0;

  constructor(io: TypedServer) {
    this.io = io;
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  createRoom(
    socketId: string,
    name: string,
    preferredColor?: string,
    preferredCustomization?: Partial<TankCustomization>
  ): void {
    if (this.socketToRoom.has(socketId)) {
      this.handleDisconnect(socketId);
    }

    const code = this.generateUniqueCode();
    const color = isValidPlayerColor(preferredColor) ? preferredColor : PLAYER_COLORS[0];
    const hostPlayer: PlayerInfo = {
      id: socketId,
      name: sanitizeName(name, 'Player 1'),
      slot: 0,
      color,
      team: 0,
      ready: true,
      score: 0,
      connected: true,
      tankCustomization: sanitizeTankCustomization(preferredCustomization),
    };

    const room: RoomRecord = {
      code,
      hostId: socketId,
      mode: 'tank',
      phase: 'lobby',
      settings: {
        ...DEFAULT_ROOM_SETTINGS,
        tankStageQueue: [...DEFAULT_ROOM_SETTINGS.tankStageQueue],
      },
      players: [hostPlayer],
      chatMessages: [],
      loop: null,
      voicePeers: new Map(),
      lastEmoteAt: new Map(),
      lastChatAt: new Map(),
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(socketId, code);
    this.io.sockets?.sockets?.get(socketId)?.join(code);
    this.emitRoomState(room);
  }

  joinRoom(
    socketId: string,
    code: string,
    name: string,
    preferredColor?: string,
    preferredCustomization?: Partial<TankCustomization>
  ): void {
    const normalizedCode = (code ?? '').trim().toUpperCase();
    const room = this.rooms.get(normalizedCode);

    if (!room) {
      this.emitError(socketId, `Room "${normalizedCode}" was not found.`);
      return;
    }

    if (room.phase !== 'lobby') {
      this.emitError(socketId, 'That match has already started.');
      return;
    }

    if (this.socketToRoom.get(socketId) === normalizedCode) {
      this.emitRoomState(room);
      return;
    }

    const maxPlayers = getMaxPlayersForMode(room.mode);
    if (room.players.length >= maxPlayers) {
      this.emitError(socketId, `Room is full (maximum ${maxPlayers} players).`);
      return;
    }

    if (this.socketToRoom.has(socketId)) {
      this.handleDisconnect(socketId);
    }

    const slot = this.findLowestFreeSlot(room);
    if (slot === null) {
      this.emitError(socketId, `Room is full (maximum ${maxPlayers} players).`);
      return;
    }

    let color: string;
    if (isValidPlayerColor(preferredColor)) {
      const takenByHuman = room.players.some((p) => !p.isBot && p.color === preferredColor);
      if (!takenByHuman) {
        for (const p of room.players) {
          if (p.isBot && p.color === preferredColor) {
            p.color = findFirstFreeColor(room);
          }
        }
        color = preferredColor;
      } else {
        color = findFirstFreeColor(room);
      }
    } else {
      const usedColors = new Set(room.players.map((p) => p.color));
      color = usedColors.has(PLAYER_COLORS[slot])
        ? findFirstFreeColor(room)
        : PLAYER_COLORS[slot];
    }

    const player: PlayerInfo = {
      id: socketId,
      name: sanitizeName(name, `Player ${slot + 1}`),
      slot,
      color,
      team: 0,
      ready: false,
      score: 0,
      connected: true,
      tankCustomization: sanitizeTankCustomization(preferredCustomization),
    };

    room.players.push(player);
    room.players.sort((a, b) => a.slot - b.slot);
    this.assignBalancedTeams(room);
    this.socketToRoom.set(socketId, normalizedCode);
    this.io.sockets?.sockets?.get(socketId)?.join(normalizedCode);
    this.emitRoomState(room);
    this.io.to(socketId).emit(SOCKET_EVENTS.VOICE_PEERS, {
      peers: Array.from(room.voicePeers.values()),
    });
    for (const message of room.chatMessages) {
      this.io.to(socketId).emit(SOCKET_EVENTS.ROOM_CHAT_MESSAGE, message);
    }
  }

  leaveRoom(socketId: string): void {
    this.handleDisconnect(socketId);
  }

  selectMode(socketId: string, mode: GameModeId): void {
    const room = this.getRoomForSocket(socketId);
    if (!room) return;

    if (room.hostId !== socketId) {
      this.emitError(socketId, 'Only the host can change the game mode.');
      return;
    }

    if (room.phase !== 'lobby') {
      this.emitError(socketId, 'Cannot change mode while a match is running.');
      return;
    }

    if (!VALID_MODES.has(mode)) {
      this.emitError(socketId, 'Invalid game mode.');
      return;
    }

    if (room.mode === 'royale' && mode !== 'royale' && room.players.length > MAX_PLAYERS) {
      const excess = room.players.length - MAX_PLAYERS;
      const bots = room.players
        .filter((player) => player.isBot)
        .sort((a, b) => b.slot - a.slot)
        .slice(0, excess);
      const removedIds = new Set(bots.map((bot) => bot.id));
      room.players = room.players.filter((player) => !removedIds.has(player.id));
      if (room.players.length > MAX_PLAYERS) {
        this.emitError(socketId, 'Remove extra players before switching to a 6-player mode (max 6).');
        this.emitRoomState(room);
        return;
      }
    }

    room.mode = mode;
    this.emitRoomState(room);
  }

  selectColor(socketId: string, color: string): void {
    const room = this.getRoomForSocket(socketId);
    if (!room) return;

    if (room.phase !== 'lobby') {
      this.emitError(socketId, 'Cannot change color while a match is running.');
      return;
    }

    if (!isValidPlayerColor(color)) {
      this.emitError(socketId, 'Invalid player color.');
      return;
    }

    const player = room.players.find((p) => p.id === socketId);
    if (!player) return;

    if (player.color === color) return;

    const takenByHuman = room.players.some(
      (p) => !p.isBot && p.id !== socketId && p.color === color
    );
    if (takenByHuman) {
      this.emitError(socketId, 'That color is already taken by another player.');
      return;
    }

    for (const p of room.players) {
      if (p.isBot && p.color === color) {
        p.color = findFirstFreeColor(room, player.id);
      }
    }

    player.color = color;
    this.emitRoomState(room);
  }

  selectTankCustomization(socketId: string, partial: Partial<TankCustomization>): void {
    const room = this.getRoomForSocket(socketId);
    if (!room) return;

    if (room.phase !== 'lobby') {
      this.emitError(socketId, 'Cannot customize tank while a match is running.');
      return;
    }

    const player = room.players.find((p) => p.id === socketId);
    if (!player) return;

    const merged = {
      ...(player.tankCustomization ?? {}),
      ...(partial && typeof partial === 'object' ? partial : {}),
    };
    player.tankCustomization = sanitizeTankCustomization(merged);
    this.emitRoomState(room);
  }

  updateSettings(socketId: string, partial: Partial<RoomSettings>): void {
    const room = this.getRoomForSocket(socketId);
    if (!room) return;

    if (room.hostId !== socketId) {
      this.emitError(socketId, 'Only the host can change match settings.');
      return;
    }

    if (room.phase !== 'lobby') {
      this.emitError(socketId, 'Cannot change settings while a match is running.');
      return;
    }

    if (!partial || typeof partial !== 'object') return;

    const next: RoomSettings = {
      ...room.settings,
      tankStageQueue: [...room.settings.tankStageQueue],
    };

    if (
      typeof partial.tankMap === 'string' &&
      Object.prototype.hasOwnProperty.call(TANK_MAPS, partial.tankMap)
    ) {
      next.tankMap = partial.tankMap;
    }
    if (
      typeof partial.tankStageMode === 'string' &&
      VALID_TANK_STAGE_MODES.has(partial.tankStageMode as TankStageMode)
    ) {
      next.tankStageMode = partial.tankStageMode as TankStageMode;
    }
    if (Array.isArray(partial.tankStageQueue)) {
      const validQueue = partial.tankStageQueue
        .filter(
          (id): id is TankMapId =>
            typeof id === 'string' && Object.prototype.hasOwnProperty.call(TANK_MAPS, id)
        )
        .slice(0, TANK_MAX_STAGE_QUEUE);
      next.tankStageQueue = validQueue.length > 0 ? validQueue : [next.tankMap];
    }
    if (typeof partial.tankTeamMode === 'boolean') {
      next.tankTeamMode = partial.tankTeamMode;
    }
    if (partial.tankWinScore !== undefined) {
      next.tankWinScore = clampInt(partial.tankWinScore, 3, 15, next.tankWinScore);
    }
    if (
      typeof partial.tankReloadMs === 'number' &&
      VALID_RELOAD_MS.has(partial.tankReloadMs as TankReloadMs)
    ) {
      next.tankReloadMs = partial.tankReloadMs as TankReloadMs;
    }
    if (typeof partial.tankSpeed === 'number' && Number.isFinite(partial.tankSpeed)) {
      const matchedSpeed = TANK_SPEED_OPTIONS.find(
        (opt) => Math.abs(opt - (partial.tankSpeed as number)) < 0.001
      );
      if (matchedSpeed !== undefined) {
        next.tankSpeed = matchedSpeed as TankSpeedMultiplier;
      }
    }
    if (
      typeof partial.tankDrift === 'string' &&
      VALID_TANK_DRIFT.has(partial.tankDrift as TankDriftPreset)
    ) {
      next.tankDrift = partial.tankDrift as TankDriftPreset;
    }
    if (partial.soccerWinScore !== undefined) {
      next.soccerWinScore = clampInt(partial.soccerWinScore, 3, 15, next.soccerWinScore);
    }
    if (
      typeof partial.soccerGoalSize === 'string' &&
      VALID_SOCCER_GOAL_SIZES.has(partial.soccerGoalSize as SoccerGoalSize)
    ) {
      next.soccerGoalSize = partial.soccerGoalSize as SoccerGoalSize;
    }
    if (
      typeof partial.raceTrack === 'string' &&
      Object.prototype.hasOwnProperty.call(RACE_TRACKS, partial.raceTrack)
    ) {
      next.raceTrack = partial.raceTrack;
    }
    if (
      typeof partial.raceHandling === 'string' &&
      VALID_HANDLING.has(partial.raceHandling)
    ) {
      next.raceHandling = partial.raceHandling;
    }
    if (partial.raceTotalLaps !== undefined) {
      next.raceTotalLaps = clampInt(partial.raceTotalLaps, 1, 10, next.raceTotalLaps);
    }

    room.settings = next;
    this.emitRoomState(room);
  }

  toggleReady(socketId: string): void {
    const room = this.getRoomForSocket(socketId);
    if (!room || room.phase !== 'lobby') return;

    const player = room.players.find((p) => p.id === socketId);
    if (!player) return;

    player.ready = !player.ready;
    this.emitRoomState(room);
  }

  addBot(socketId: string): void {
    const room = this.getRoomForSocket(socketId);
    if (!room) {
      this.emitError(socketId, 'Room not found. Please create or join a room.');
      return;
    }

    if (room.hostId !== socketId) {
      this.emitError(socketId, 'Only the host can add bots.');
      return;
    }

    if (room.phase !== 'lobby') {
      this.emitError(socketId, 'Bots can only be added in the lobby.');
      return;
    }

    const maxPlayers = getMaxPlayersForMode(room.mode);
    if (room.players.length >= maxPlayers) {
      this.emitError(socketId, `Room is full (maximum ${maxPlayers} players).`);
      return;
    }

    const slot = this.findLowestFreeSlot(room);
    if (slot === null) {
      this.emitError(socketId, `Room is full (maximum ${maxPlayers} players).`);
      return;
    }

    const usedColors = new Set(room.players.map((p) => p.color));
    const botColor = usedColors.has(PLAYER_COLORS[slot])
      ? findFirstFreeColor(room)
      : PLAYER_COLORS[slot];

    this.botSeq += 1;
    const botPreset = BOT_TANK_CUSTOMIZATIONS[slot % BOT_TANK_CUSTOMIZATIONS.length];
    const bot: PlayerInfo = {
      id: `bot-${slot}-${this.botSeq}-${Date.now()}`,
      name: `Bot ${slot + 1}`,
      slot,
      color: botColor,
      team: 0,
      ready: true,
      score: 0,
      connected: true,
      isBot: true,
      tankCustomization: { ...botPreset },
    };

    room.players.push(bot);
    room.players.sort((a, b) => a.slot - b.slot);
    this.assignBalancedTeams(room);
    this.io.sockets?.sockets?.get(socketId)?.join(room.code);
    this.emitRoomState(room);
  }

  startGame(socketId: string): void {
    const room = this.getRoomForSocket(socketId);
    if (!room) return;

    if (room.hostId !== socketId) {
      this.emitError(socketId, 'Only the host can start the match.');
      return;
    }

    if (room.phase !== 'lobby') return;

    if (room.players.length < MIN_PLAYERS) {
      this.emitError(socketId, 'Need at least 2 players — add a bot or invite a friend!');
      return;
    }

    const host = room.players.find((p) => p.id === room.hostId);
    if (host) {
      host.ready = true;
    }
    this.assignBalancedTeams(room);

    const unreadyHumans = room.players.filter(
      (p) => !p.isBot && p.id !== room.hostId && p.connected && !p.ready
    );
    if (unreadyHumans.length > 0) {
      this.emitError(socketId, 'All players must be ready before starting.');
      return;
    }

    for (const p of room.players) {
      p.score = 0;
    }

    room.loop?.destroy();
    room.phase = 'countdown';
    room.loop = new GameLoop(
      this.io,
      room.code,
      room.mode,
      room.players,
      {
        ...room.settings,
        tankStageQueue: [...room.settings.tankStageQueue],
      },
      {
      onPhaseChange: (phase) => {
        room.phase = phase;
        this.emitRoomState(room);
      },
      onGameOver: (scores) => {
        room.phase = 'gameover';
        for (const player of room.players) {
          if (scores[player.id] !== undefined) {
            player.score = scores[player.id];
          }
        }
        this.emitRoomState(room);
      },
    });

    this.emitRoomState(room);
    room.loop.start();
  }

  rematch(socketId: string): void {
    const room = this.getRoomForSocket(socketId);
    if (!room) return;

    if (room.hostId !== socketId) {
      this.emitError(socketId, 'Only the host can trigger a rematch.');
      return;
    }

    if (room.phase !== 'gameover' && room.phase !== 'playing') return;

    room.loop?.destroy();
    room.loop = null;

    room.players = room.players.filter((p) => p.isBot || p.connected);
    for (const player of room.players) {
      player.score = 0;
      player.ready = true;
    }
    this.assignBalancedTeams(room);

    room.phase = 'lobby';
    this.emitRoomState(room);
  }

  kickPlayer(hostSocketId: string, targetPlayerId: string): void {
    const room = this.getRoomForSocket(hostSocketId);
    if (!room || room.hostId !== hostSocketId || targetPlayerId === hostSocketId) return;

    const target = room.players.find((player) => player.id === targetPlayerId);
    if (!target) return;

    if (!target.isBot) {
      this.io.to(targetPlayerId).emit(SOCKET_EVENTS.ROOM_KICKED, {
        reason: 'You were removed from the room by the host.',
      });
    }

    this.socketToRoom.delete(targetPlayerId);
    this.io.sockets?.sockets?.get(targetPlayerId)?.leave(room.code);
    room.loop?.removePlayer(targetPlayerId);
    room.players = room.players.filter((player) => player.id !== targetPlayerId);
    room.voicePeers.delete(targetPlayerId);
    room.lastEmoteAt.delete(targetPlayerId);
    room.lastChatAt.delete(targetPlayerId);
    if (room.phase === 'lobby') {
      this.assignBalancedTeams(room);
    }

    this.emitRoomState(room);
    this.io.to(room.code).emit(SOCKET_EVENTS.VOICE_PEERS, {
      peers: Array.from(room.voicePeers.values()),
    });
  }

  handleDisconnect(socketId: string): void {
    const code = this.socketToRoom.get(socketId);
    if (!code) return;

    this.socketToRoom.delete(socketId);
    this.io.sockets?.sockets?.get(socketId)?.leave(code);

    const room = this.rooms.get(code);
    if (!room) return;

    const player = room.players.find((p) => p.id === socketId);
    if (!player) return;

    const voiceRemoved = room.voicePeers.delete(socketId);
    room.lastEmoteAt.delete(socketId);
    room.lastChatAt.delete(socketId);

    if (room.phase === 'lobby') {
      room.players = room.players.filter((p) => p.id !== socketId);
    } else {
      player.connected = false;
    }
    if (room.phase === 'lobby') {
      this.assignBalancedTeams(room);
    }

    const connectedHumans = room.players.filter((p) => !p.isBot && p.connected);
    if (connectedHumans.length === 0) {
      room.loop?.destroy();
      room.loop = null;
      this.rooms.delete(code);
      return;
    }

    if (room.hostId === socketId) {
      room.hostId = connectedHumans[0].id;
      if (room.phase === 'lobby') {
        connectedHumans[0].ready = true;
      }
    }

    this.emitRoomState(room);

    if (voiceRemoved) {
      this.io.to(room.code).emit(SOCKET_EVENTS.VOICE_PEERS, {
        peers: Array.from(room.voicePeers.values()),
      });
    }
  }

  applyInput(socketId: string, input: PlayerInput): void {
    const room = this.getRoomForSocket(socketId);
    if (!room || !room.loop) return;
    room.loop.applyInput(socketId, input);
  }

  triggerEmote(socketId: string, emote: unknown): void {
    const room = this.getRoomForSocket(socketId);
    if (!room) return;

    if (typeof emote !== 'string' || !VALID_EMOTES.has(emote as TankEmoteId)) {
      return;
    }

    const now = Date.now();
    const last = room.lastEmoteAt.get(socketId) ?? 0;
    if (now - last < EMOTE_COOLDOWN_MS) return;
    room.lastEmoteAt.set(socketId, now);

    this.io.to(room.code).emit(SOCKET_EVENTS.ROOM_EMOTE_EVENT, {
      playerId: socketId,
      emote: emote as TankEmoteId,
      timestamp: now,
    });
  }

  sendChat(socketId: string, rawText: unknown): void {
    const room = this.getRoomForSocket(socketId);
    if (!room) return;

    const player = room.players.find((p) => p.id === socketId);
    if (!player) return;

    if (typeof rawText !== 'string') return;
    const text = rawText
      .replace(/[\r\n\t\x00-\x1F\x7F]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, CHAT_MAX_LENGTH)
      .trim();
    if (!text) return;

    const now = Date.now();
    const last = room.lastChatAt.get(socketId) ?? 0;
    if (now - last < CHAT_COOLDOWN_MS) return;
    room.lastChatAt.set(socketId, now);

    const message: ChatMessage = {
      id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
      playerId: player.id,
      playerName: player.name,
      playerColor: player.color,
      text,
      timestamp: now,
    };

    if (room.phase === 'lobby') {
      room.chatMessages.push(message);
      if (room.chatMessages.length > 40) {
        room.chatMessages.splice(0, room.chatMessages.length - 40);
      }
    }
    this.io.to(room.code).emit(SOCKET_EVENTS.ROOM_CHAT_MESSAGE, message);
  }

  setVoiceState(socketId: string, joined: boolean, muted: boolean): void {
    const room = this.getRoomForSocket(socketId);
    if (!room) return;

    if (joined) {
      room.voicePeers.set(socketId, {
        playerId: socketId,
        joined: true,
        muted: Boolean(muted),
      });
    } else {
      room.voicePeers.delete(socketId);
    }

    this.io.to(room.code).emit(SOCKET_EVENTS.VOICE_PEERS, {
      peers: Array.from(room.voicePeers.values()),
    });
  }

  relayVoiceSignal(socketId: string, targetId: string, signal: VoiceSignalPayload): void {
    const room = this.getRoomForSocket(socketId);
    if (!room) return;

    if (
      typeof targetId !== 'string' ||
      targetId === socketId ||
      this.socketToRoom.get(targetId) !== room.code
    ) {
      return;
    }

    if (!signal || typeof signal !== 'object' || !VALID_VOICE_SIGNAL_TYPES.has(signal.type)) {
      return;
    }

    this.io.to(targetId).emit(SOCKET_EVENTS.VOICE_SIGNAL, {
      fromId: socketId,
      signal,
    });
  }

  private getRoomForSocket(socketId: string): RoomRecord | undefined {
    const code = this.socketToRoom.get(socketId);
    if (!code) return undefined;
    return this.rooms.get(code);
  }

  private assignBalancedTeams(room: RoomRecord): void {
    const counts: [number, number] = [0, 0];
    for (const player of [...room.players].sort((a, b) => a.slot - b.slot)) {
      const team = counts[0] < counts[1] ? 0 : counts[1] < counts[0] ? 1 : player.slot % 2;
      player.team = team as 0 | 1;
      counts[team] += 1;
    }
  }

  private findLowestFreeSlot(room: RoomRecord): PlayerInfo['slot'] | null {
    const used = new Set(room.players.map((p) => p.slot));
    const maxPlayers = getMaxPlayersForMode(room.mode);
    for (let slot = 0; slot < maxPlayers; slot++) {
      const typedSlot = slot as PlayerInfo['slot'];
      if (!used.has(typedSlot)) return typedSlot;
    }
    return null;
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 200; attempt++) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) {
        const idx = Math.floor(Math.random() * CODE_ALPHABET.length);
        code += CODE_ALPHABET[idx];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    throw new Error('Unable to generate unique room code');
  }

  private toRoomState(room: RoomRecord): RoomState {
    return {
      code: room.code,
      hostId: room.hostId,
      mode: room.mode,
      phase: room.phase,
      settings: {
        ...room.settings,
        tankStageQueue: [...room.settings.tankStageQueue],
      },
      players: room.players.map((p) => ({
        ...p,
        ...(p.tankCustomization ? { tankCustomization: { ...p.tankCustomization } } : {}),
      })),
    };
  }

  private emitRoomState(room: RoomRecord): void {
    this.io.to(room.code).emit(SOCKET_EVENTS.ROOM_STATE, this.toRoomState(room));
  }

  private emitError(socketId: string, message: string): void {
    this.io.to(socketId).emit(SOCKET_EVENTS.ROOM_ERROR, { message });
  }
}
