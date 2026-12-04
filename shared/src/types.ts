import type {
  RaceHandlingPreset,
  RaceTrackId,
  RoomSettings,
  SoccerGoalSize,
  TankCustomization,
  TankDriftPreset,
  TankMapId,
  TankMapTheme,
} from './constants.js';

export type GameModeId = 'tank' | 'soccer' | 'race' | 'royale';

export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'gameover';

export interface PlayerInput {
  seq: number;
  /**
   * Tank: -1 (rotate left) .. +1 (rotate right)
   * Race: -1 (steer left) .. +1 (steer right)
   * Soccer: optional nudge X
   */
  moveX: number;
  /**
   * Tank: +1 (forward along facing angle) .. -1 (reverse)
   * Race: optional brake (-1)
   * Soccer: optional nudge Y
   */
  moveY: number;
  action: boolean;
  desiredAngle?: number;
  fireAngle?: number;
  aimAngle?: number;
  aimPower?: number;
  flickAngle?: number;
  flickPower?: number;
  flickSeq?: number;
  gadget?: boolean;
}

export interface PlayerInfo {
  id: string;
  name: string;
  slot: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  color: string;
  team: 0 | 1;
  ready: boolean;
  score: number;
  connected: boolean;
  isBot?: boolean;
  tankCustomization?: TankCustomization;
}

export type EntityKind =
  | 'tank'
  | 'bullet'
  | 'soccer_player'
  | 'ball'
  | 'car'
  | 'wall'
  | 'particle'
  | 'crate'
  | 'barrel'
  | 'pickup'
  | 'mine'
  | 'decoy'
  | 'bush';

export interface Vec2 {
  x: number;
  y: number;
}

export interface EntityState {
  id: string;
  kind: EntityKind;
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  radius?: number;
  width?: number;
  height?: number;
  color?: string;
  ownerId?: string;
  hp?: number;
  reloadPct?: number;
  bounces?: number;
  boostPct?: number;
  isDrifting?: boolean;
  lap?: number;
  team?: 0 | 1;
  shape?: 'rect' | 'boulder' | 'circle' | 'poly' | 'capsule';
  variant?: string;
  /** Convex polygon vertices (world coordinates) for irregular rock walls */
  points?: Vec2[];
  /** Capsule endpoints & radii for rounded stone beams and teardrop boulders */
  ax?: number;
  ay?: number;
  bx?: number;
  by?: number;
  rA?: number;
  rB?: number;
  aimAngle?: number;
  aimPower?: number;
  trail?: Vec2[];
  lastInputSeq?: number;
  tankCustomization?: TankCustomization;
  hasShield?: boolean;
  hasSniper?: boolean;
  hasSuperRicochet?: boolean;
  gadget?: RoyaleGadgetKind | null;
  overheatPct?: number;
  empSlowPct?: number;
  overdrivePct?: number;
  inBush?: boolean;
  spotted?: boolean;
  sniperAimLocked?: boolean;
  bulletKind?: 'normal' | 'sniper' | 'ricochet';
  rangePctRemaining?: number;
}

export type GameEventType =
  | 'shoot'
  | 'reload_ready'
  | 'explosion'
  | 'bounce'
  | 'goal'
  | 'kick'
  | 'boost'
  | 'lap'
  | 'countdown'
  | 'win'
  | 'roundEnd'
  | 'emp'
  | 'barrel'
  | 'pickup'
  | 'decoy'
  | 'sniper'
  | 'shield_break'
  | 'crate_break';

export interface GameEvent {
  type: GameEventType;
  x?: number;
  y?: number;
  ownerId?: string;
}

export interface PlayerMatchStats {
  shotsFired: number;
  hits: number;
  kills: number;
  bankKills: number;
}

export type GatePhase = 'closed' | 'opening' | 'open' | 'closing';

export interface GateRuntimeState {
  id: string;
  phase: GatePhase;
  /** 0..1 progress within current phase */
  progress: number;
  polygon: Vec2[];
  center: Vec2;
}

export interface RotatorRuntimeState {
  id: string;
  pivot: Vec2;
  angle: number;
  angularSpeed: number;
  /** Local-space convex polygons (allows client smooth angle interpolation) */
  localPolygons: Vec2[][];
}

export type RoyalePickupKind =
  | 'sniper'
  | 'emp_mine'
  | 'decoy_flare'
  | 'shield'
  | 'ricochet'
  | 'overdrive';

export type RoyaleGadgetKind = 'emp_mine' | 'decoy_flare';

export interface RoyaleZoneState {
  currentX: number;
  currentY: number;
  currentRadius: number;
  nextX: number;
  nextY: number;
  nextRadius: number;
  phase: number;
  shrinking: boolean;
  phaseTimeLeftSec: number;
}

export interface RoyaleCrateState {
  id: string;
  x: number;
  y: number;
  size: number;
  angle: number;
}

export interface RoyaleBarrelState {
  id: string;
  x: number;
  y: number;
  radius: number;
  fusePct: number;
}

export interface RoyalePickupState {
  id: string;
  kind: RoyalePickupKind;
  x: number;
  y: number;
  isSupplyDrop?: boolean;
}

export interface RoyaleMineState {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  armed: boolean;
  armPct: number;
}

export interface RoyaleDecoyState {
  id: string;
  x: number;
  y: number;
  lifePct: number;
}

export interface RoyaleSupplyTelegraph {
  id: string;
  x: number;
  y: number;
  progress: number;
}

export interface RoyaleRadarPing {
  id: string;
  x: number;
  y: number;
  kind: 'shot' | 'sniper' | 'decoy' | 'pulse' | 'supply';
  ttlMs: number;
  maxTtlMs: number;
  ownerId?: string;
}

export interface RoyaleKillFeedItem {
  id: string;
  text: string;
  accentColor: string;
  timestamp: number;
}

export interface RoyaleRuntimeState {
  worldWidth: number;
  worldHeight: number;
  aliveCount: number;
  totalPlayers: number;
  killLeaderId: string | null;
  zone: RoyaleZoneState;
  rotators: RotatorRuntimeState[];
  gates: GateRuntimeState[];
  crates: RoyaleCrateState[];
  barrels: RoyaleBarrelState[];
  pickups: RoyalePickupState[];
  mines: RoyaleMineState[];
  decoys: RoyaleDecoyState[];
  supplyTelegraphs: RoyaleSupplyTelegraph[];
  radarPings: RoyaleRadarPing[];
  killFeed: RoyaleKillFeedItem[];
}

export interface TankMapRuntimeState {
  mapId: TankMapId;
  theme: TankMapTheme;
  rotators: RotatorRuntimeState[];
  gates: GateRuntimeState[];
}

export interface GameSnapshot {
  tick: number;
  timestamp: number;
  serverTime: number;
  mode: GameModeId;
  phase: RoomPhase;
  countdownSec: number;
  timeRemainingSec: number;
  entities: EntityState[];
  scores: Record<string, number>;
  matchStats?: Record<string, PlayerMatchStats>;
  teamScores?: [number, number];
  winnerText?: string;
  roundBanner?: string;
  roundNumber?: number;
  nextMapId?: TankMapId;
  mapId?: TankMapId | RaceTrackId | 'pitch';
  tankMapState?: TankMapRuntimeState;
  winScore?: number;
  soccerGoalSize?: SoccerGoalSize;
  reloadDurationMs?: number;
  tankSpeed?: number;
  tankDrift?: TankDriftPreset;
  totalLaps?: number;
  raceHandling?: RaceHandlingPreset;
  royaleState?: RoyaleRuntimeState;
  teamMode?: boolean;
  events: GameEvent[];
}

export interface RoomState {
  code: string;
  hostId: string;
  mode: GameModeId;
  phase: RoomPhase;
  settings: RoomSettings;
  players: PlayerInfo[];
}

export type TankEmoteId = 'spin' | 'hop' | 'wave' | 'salute';

export interface TankEmoteEvent {
  playerId: string;
  emote: TankEmoteId;
  timestamp: number;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  playerColor: string;
  text: string;
  timestamp: number;
}

export interface VoicePeerState {
  playerId: string;
  joined: boolean;
  muted: boolean;
}

export interface VoiceSignalPayload {
  type: 'offer' | 'answer' | 'ice';
  sdp?: string;
  candidate?: {
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
  };
}

export const SOCKET_EVENTS = {
  ROOM_CREATE: 'room:create',
  ROOM_JOIN: 'room:join',
  ROOM_LEAVE: 'room:leave',
  ROOM_SELECT_MODE: 'room:selectMode',
  ROOM_SELECT_COLOR: 'room:selectColor',
  ROOM_SELECT_TANK_CUSTOMIZATION: 'room:selectTankCustomization',
  ROOM_UPDATE_SETTINGS: 'room:updateSettings',
  ROOM_TOGGLE_READY: 'room:toggleReady',
  ROOM_ADD_BOT: 'room:addBot',
  ROOM_KICK_PLAYER: 'room:kickPlayer',
  ROOM_KICKED: 'room:kicked',
  ROOM_START: 'room:start',
  ROOM_REMATCH: 'room:rematch',
  PLAYER_INPUT: 'player:input',
  ROOM_STATE: 'room:state',
  GAME_SNAPSHOT: 'game:snapshot',
  ROOM_ERROR: 'room:error',
  ROOM_EMOTE: 'room:emote',
  ROOM_EMOTE_EVENT: 'room:emoteEvent',
  ROOM_CHAT: 'room:chat',
  ROOM_CHAT_MESSAGE: 'room:chatMessage',
  VOICE_STATE: 'voice:state',
  VOICE_PEERS: 'voice:peers',
  VOICE_SIGNAL: 'voice:signal',
  NET_PING: 'net:ping',
  NET_PONG: 'net:pong',
} as const;

export interface ClientToServerEvents {
  [SOCKET_EVENTS.ROOM_CREATE]: (payload: {
    name: string;
    color?: string;
    tankCustomization?: Partial<TankCustomization>;
  }) => void;
  [SOCKET_EVENTS.ROOM_JOIN]: (payload: {
    code: string;
    name: string;
    color?: string;
    tankCustomization?: Partial<TankCustomization>;
  }) => void;
  'room:leave': () => void;
  'room:selectMode': (payload: { mode: GameModeId }) => void;
  [SOCKET_EVENTS.ROOM_SELECT_COLOR]: (payload: { color: string }) => void;
  [SOCKET_EVENTS.ROOM_SELECT_TANK_CUSTOMIZATION]: (payload: {
    customization: Partial<TankCustomization>;
  }) => void;
  'room:updateSettings': (payload: Partial<RoomSettings>) => void;
  'room:toggleReady': () => void;
  'room:addBot': () => void;
  [SOCKET_EVENTS.ROOM_KICK_PLAYER]: (payload: { playerId: string }) => void;
  'room:start': () => void;
  'room:rematch': () => void;
  'player:input': (input: PlayerInput) => void;
  [SOCKET_EVENTS.ROOM_EMOTE]: (payload: { emote: TankEmoteId }) => void;
  [SOCKET_EVENTS.ROOM_CHAT]: (payload: { text: string }) => void;
  [SOCKET_EVENTS.VOICE_STATE]: (payload: { joined: boolean; muted: boolean }) => void;
  [SOCKET_EVENTS.VOICE_SIGNAL]: (payload: { targetId: string; signal: VoiceSignalPayload }) => void;
  [SOCKET_EVENTS.NET_PING]: (payload: { t: number }) => void;
}

export interface ServerToClientEvents {
  'room:state': (state: RoomState) => void;
  'game:snapshot': (snapshot: GameSnapshot) => void;
  'room:error': (payload: { message: string }) => void;
  [SOCKET_EVENTS.ROOM_KICKED]: (payload: { reason: string }) => void;
  [SOCKET_EVENTS.ROOM_EMOTE_EVENT]: (payload: TankEmoteEvent) => void;
  [SOCKET_EVENTS.ROOM_CHAT_MESSAGE]: (payload: ChatMessage) => void;
  [SOCKET_EVENTS.VOICE_PEERS]: (payload: { peers: VoicePeerState[] }) => void;
  [SOCKET_EVENTS.VOICE_SIGNAL]: (payload: { fromId: string; signal: VoiceSignalPayload }) => void;
  [SOCKET_EVENTS.NET_PONG]: (payload: { t: number }) => void;
}
