import type {
  RaceHandlingPreset,
  RaceTrackId,
  RoomSettings,
  SoccerGoalSize,
  TankMapId,
} from './constants.js';

export type GameModeId = 'tank' | 'soccer' | 'race';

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
  aimAngle?: number;
  aimPower?: number;
  flickAngle?: number;
  flickPower?: number;
  flickSeq?: number;
}

export interface PlayerInfo {
  id: string;
  name: string;
  slot: 0 | 1 | 2 | 3;
  color: string;
  team: 0 | 1;
  ready: boolean;
  score: number;
  connected: boolean;
  isBot?: boolean;
}

export type EntityKind =
  | 'tank'
  | 'bullet'
  | 'soccer_player'
  | 'ball'
  | 'car'
  | 'wall'
  | 'particle';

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
  | 'roundEnd';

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
  mapId?: TankMapId | RaceTrackId | 'pitch';
  winScore?: number;
  soccerGoalSize?: SoccerGoalSize;
  reloadDurationMs?: number;
  tankSpeed?: number;
  totalLaps?: number;
  raceHandling?: RaceHandlingPreset;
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

export const SOCKET_EVENTS = {
  ROOM_CREATE: 'room:create',
  ROOM_JOIN: 'room:join',
  ROOM_LEAVE: 'room:leave',
  ROOM_SELECT_MODE: 'room:selectMode',
  ROOM_SELECT_COLOR: 'room:selectColor',
  ROOM_UPDATE_SETTINGS: 'room:updateSettings',
  ROOM_TOGGLE_READY: 'room:toggleReady',
  ROOM_ADD_BOT: 'room:addBot',
  ROOM_START: 'room:start',
  ROOM_REMATCH: 'room:rematch',
  PLAYER_INPUT: 'player:input',
  ROOM_STATE: 'room:state',
  GAME_SNAPSHOT: 'game:snapshot',
  ROOM_ERROR: 'room:error',
} as const;

export interface ClientToServerEvents {
  [SOCKET_EVENTS.ROOM_CREATE]: (payload: { name: string; color?: string }) => void;
  [SOCKET_EVENTS.ROOM_JOIN]: (payload: { code: string; name: string; color?: string }) => void;
  'room:leave': () => void;
  'room:selectMode': (payload: { mode: GameModeId }) => void;
  [SOCKET_EVENTS.ROOM_SELECT_COLOR]: (payload: { color: string }) => void;
  'room:updateSettings': (payload: Partial<RoomSettings>) => void;
  'room:toggleReady': () => void;
  'room:addBot': () => void;
  'room:start': () => void;
  'room:rematch': () => void;
  'player:input': (input: PlayerInput) => void;
}

export interface ServerToClientEvents {
  'room:state': (state: RoomState) => void;
  'game:snapshot': (snapshot: GameSnapshot) => void;
  'room:error': (payload: { message: string }) => void;
}
