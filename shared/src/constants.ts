export const ARENA_WIDTH = 1280;
export const ARENA_HEIGHT = 720;
export const PHYSICS_TICK_HZ = 60;
export const PHYSICS_TICK_MS = 1000 / PHYSICS_TICK_HZ;
export const SERVER_TICK_HZ = 30;
export const SERVER_TICK_MS = 1000 / SERVER_TICK_HZ;
export const MAX_PLAYERS = 4;
export const MIN_PLAYERS = 2;

export const PLAYER_COLORS = [
  '#DC2626', // Red
  '#EAB308', // Yellow
  '#2563EB', // Blue
  '#16A34A', // Green
] as const;

export const TEAM_COLORS = ['#DC2626', '#2563EB'] as const;

export type TankMapId =
  | 'rocks'
  | 'big_block'
  | 'stony_wood'
  | 'fortress'
  | 'spiral'
  | 'zones'
  | 'edgy';

export type TankReloadMs = 2000 | 4000 | 5000;
export type SoccerGoalSize = 'big' | 'small';
export type RaceTrackId = 'speedway' | 'canyon_hairpin' | 'technical_gp' | 'serpent_circuit';
export type RaceHandlingPreset = 'formula' | 'balanced' | 'rally';

export const SOCCER_GOAL_HEIGHTS: Record<SoccerGoalSize, number> = {
  big: 210,
  small: 124,
};

export interface RoomSettings {
  tankMap: TankMapId;
  tankTeamMode: boolean;
  tankWinScore: number;
  tankReloadMs: TankReloadMs;
  soccerWinScore: number;
  soccerGoalSize: SoccerGoalSize;
  raceTrack: RaceTrackId;
  raceHandling: RaceHandlingPreset;
  raceTotalLaps: number;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  tankMap: 'rocks',
  tankTeamMode: false,
  tankWinScore: 7,
  tankReloadMs: 4000,
  soccerWinScore: 7,
  soccerGoalSize: 'big',
  raceTrack: 'speedway',
  raceHandling: 'formula',
  raceTotalLaps: 3,
};

export const TANK_CONFIG = {
  radius: 15,
  hullWidth: 34,
  hullHeight: 24,
  forwardSpeed: 3.45,
  reverseSpeed: 2.3,
  turnRateRadPerSec: 3.6,
  velocityBlend: 0.28,
  inputDeadzone: 0.1,
  bulletSpeed: 540, // px/sec
  bulletRadius: 4.5,
  maxBounces: 1,
  bulletMaxAgeMs: 5200,
  reloadDurationMs: 4000,
  roundEndPauseMs: 1800,
  defaultWinScore: 7,
  selfKnockbackSpeed: 7.0,
} as const;

export const SOCCER_CONFIG = {
  pitchMarginX: 44,
  pitchMarginY: 32,
  playerRadius: 26,
  ballRadius: 18,
  ballRestitution: 0.94,
  ballFrictionAir: 0.008,
  playerFrictionAir: 0.06,
  playerRestitution: 0.75,
  playerSpeed: 4.8,
  playerAccelLerp: 0.32,
  flickMinSpeed: 4.2,
  flickMaxSpeed: 13.5,
  flickCooldownMs: 320,
  goalHeight: 210,
  goalDepth: 36,
  goalResetPauseMs: 1400,
  defaultWinScore: 7,
} as const;

export const RACE_HANDLING_CONFIG: Record<
  RaceHandlingPreset,
  {
    label: string;
    description: string;
    maxSpeed: number;
    accel: number;
    turnRate: number;
    gripFactor: number;
    offTrackFactor: number;
  }
> = {
  formula: {
    label: 'F1 Grip',
    description: 'High top speed with razor-sharp cornering rails.',
    maxSpeed: 6.0,
    accel: 0.24,
    turnRate: 0.066,
    gripFactor: 0.22,
    offTrackFactor: 0.56,
  },
  balanced: {
    label: 'Arcade',
    description: 'Balanced speed and responsive turn-in.',
    maxSpeed: 5.7,
    accel: 0.22,
    turnRate: 0.064,
    gripFactor: 0.14,
    offTrackFactor: 0.62,
  },
  rally: {
    label: 'Rally Drift',
    description: 'Wide controlled power slides around sweeping curves.',
    maxSpeed: 5.6,
    accel: 0.21,
    turnRate: 0.074,
    gripFactor: 0.06,
    offTrackFactor: 0.74,
  },
};

export const RACE_CONFIG = {
  carWidth: 36,
  carHeight: 20,
  carRadius: 13,
  driftLateralThreshold: 2.2,
  boostMultiplier: 1.32,
  boostDurationMs: 700,
  boostCooldownMs: 2400,
  totalLaps: 3,
} as const;
