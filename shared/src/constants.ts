export const ARENA_WIDTH = 1280;
export const ARENA_HEIGHT = 720;
export const PHYSICS_TICK_HZ = 60;
export const PHYSICS_TICK_MS = 1000 / PHYSICS_TICK_HZ;
export const SERVER_TICK_HZ = 30;
export const SERVER_TICK_MS = 1000 / SERVER_TICK_HZ;
export const MAX_PLAYERS = 4;
export const MIN_PLAYERS = 2;

export const PLAYER_COLORS = [
  '#DC2626', // Crimson Red
  '#EAB308', // Mustard Gold
  '#2563EB', // Cobalt Blue
  '#16A34A', // Emerald Green
  '#EA580C', // Burnt Orange
  '#9333EA', // Royal Violet
  '#0D9488', // Deep Teal
  '#DB2777', // Berry Rose
  '#0284C7', // Sky Steel
  '#94A3B8', // Titanium Silver
] as const;

export const PLAYER_COLOR_NAMES: Record<string, string> = {
  '#DC2626': 'Red',
  '#EAB308': 'Gold',
  '#2563EB': 'Blue',
  '#16A34A': 'Green',
  '#EA580C': 'Orange',
  '#9333EA': 'Violet',
  '#0D9488': 'Teal',
  '#DB2777': 'Rose',
  '#0284C7': 'Sky',
  '#94A3B8': 'Silver',
};

export const TEAM_COLORS = ['#DC2626', '#2563EB'] as const;

export type TankMapId =
  | 'rocks'
  | 'big_block'
  | 'stony_wood'
  | 'fortress'
  | 'spiral'
  | 'zones'
  | 'edgy'
  | 'octagon'
  | 'prism_pillars'
  | 'prism_ring'
  | 'x_cutter'
  | 'corner_chutes'
  | 'slant_alley'
  | 'hourglass';

export type TankMapTheme = 'desert' | 'slate';

export type TankReloadMs = 2000 | 4000 | 5000;
export const TANK_SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export type TankSpeedMultiplier = (typeof TANK_SPEED_OPTIONS)[number];
export const TANK_REFERENCE_SPEED = 1.5;
export const TANK_DEFAULT_SPEED: TankSpeedMultiplier = 1.5;
export type TankDriftPreset = 'tight' | 'classic' | 'drift';
export type SoccerGoalSize = 'big' | 'small';
export type RaceTrackId = 'speedway' | 'canyon_hairpin' | 'technical_gp' | 'serpent_circuit';
export type RaceHandlingPreset = 'formula' | 'balanced' | 'rally';

export const TANK_DRIFT_CONFIG: Record<
  TankDriftPreset,
  {
    label: string;
    accelBlend: number;
    lateralGrip: number;
    coastDrag: number;
    brakeBlend: number;
  }
> = {
  tight: {
    label: 'Tight',
    accelBlend: 0.24,
    lateralGrip: 0.42,
    coastDrag: 0.84,
    brakeBlend: 0.34,
  },
  classic: {
    label: 'Classic',
    accelBlend: 0.17,
    lateralGrip: 0.28,
    coastDrag: 0.90,
    brakeBlend: 0.28,
  },
  drift: {
    label: 'Drift',
    accelBlend: 0.115,
    lateralGrip: 0.11,
    coastDrag: 0.948,
    brakeBlend: 0.22,
  },
};

export const SOCCER_GOAL_HEIGHTS: Record<SoccerGoalSize, number> = {
  big: 210,
  small: 124,
};

export interface RoomSettings {
  tankMap: TankMapId;
  tankTeamMode: boolean;
  tankWinScore: number;
  tankReloadMs: TankReloadMs;
  tankSpeed: TankSpeedMultiplier;
  tankDrift: TankDriftPreset;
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
  tankSpeed: TANK_DEFAULT_SPEED,
  tankDrift: 'classic',
  soccerWinScore: 7,
  soccerGoalSize: 'big',
  raceTrack: 'speedway',
  raceHandling: 'formula',
  raceTotalLaps: 3,
};

export const TANK_CONFIG = {
  radius: 18.5,
  hullWidth: 42,
  hullHeight: 30,
  forwardSpeed: 3.45,
  reverseSpeed: 2.3,
  turnRateRadPerSec: 3.6,
  velocityBlend: 0.28,
  accelBlend: 0.115,
  coastDrag: 0.945,
  brakeBlend: 0.22,
  stopSpeedThreshold: 0.03,
  inputDeadzone: 0.1,
  bulletSpeed: 540, // px/sec
  bulletRadius: 5.5,
  maxBounces: 1,
  bulletMaxAgeMs: 5200,
  reloadDurationMs: 4000,
  roundEndPauseMs: 1800,
  defaultWinScore: 7,
  selfKnockbackSpeed: 7.0,
} as const;

export function getTankSpeedScale(speedMultiplier: number = TANK_DEFAULT_SPEED): number {
  const safe = Number.isFinite(speedMultiplier) ? speedMultiplier : TANK_DEFAULT_SPEED;
  const clamped = Math.max(0.5, Math.min(2.5, safe));
  return clamped / TANK_REFERENCE_SPEED;
}

export function getTankTurnRate(speedMultiplier: number = TANK_DEFAULT_SPEED): number {
  return TANK_CONFIG.turnRateRadPerSec * getTankSpeedScale(speedMultiplier);
}

export function getTankBulletSpeed(speedMultiplier: number = TANK_DEFAULT_SPEED): number {
  return TANK_CONFIG.bulletSpeed * getTankSpeedScale(speedMultiplier);
}

export function stepTankDriveVelocity(
  curVx: number,
  curVy: number,
  angle: number,
  throttle: number,
  dtSec: number,
  speedMultiplier: number = TANK_DEFAULT_SPEED,
  driftPreset: TankDriftPreset = 'classic'
): { vx: number; vy: number } {
  const cfg = TANK_DRIFT_CONFIG[driftPreset] ?? TANK_DRIFT_CONFIG.classic;
  const frameSteps = Math.max(0.01, dtSec * PHYSICS_TICK_HZ);
  const deadzone = TANK_CONFIG.inputDeadzone;

  const fwdX = Math.cos(angle);
  const fwdY = Math.sin(angle);
  const rightX = -fwdY;
  const rightY = fwdX;

  const curFwd = curVx * fwdX + curVy * fwdY;
  const curLat = curVx * rightX + curVy * rightY;

  if (Math.abs(throttle) <= deadzone) {
    // Coasting on built-up momentum: forward glides smoothly, lateral slip settles cleanly
    const fwdDrag = Math.pow(cfg.coastDrag, frameSteps);
    const latDrag = Math.pow(Math.max(0.65, cfg.coastDrag - 0.08), frameSteps);
    const nextFwd = curFwd * fwdDrag;
    const nextLat = curLat * latDrag;
    const nextVx = fwdX * nextFwd + rightX * nextLat;
    const nextVy = fwdY * nextFwd + rightY * nextLat;
    if (Math.hypot(nextVx, nextVy) < TANK_CONFIG.stopSpeedThreshold) {
      return { vx: 0, vy: 0 };
    }
    return { vx: nextVx, vy: nextVy };
  }

  const speedScale = getTankSpeedScale(speedMultiplier);
  const targetFwd =
    throttle > 0
      ? throttle * TANK_CONFIG.forwardSpeed * speedScale
      : throttle * TANK_CONFIG.reverseSpeed * speedScale;

  // Use stronger brake blend when actively reversing against forward momentum
  const isBraking = curFwd * targetFwd < -0.15;
  const fwdRate = isBraking ? cfg.brakeBlend : cfg.accelBlend;
  const fwdBlend = 1 - Math.pow(1 - fwdRate, frameSteps);
  const latBlend = 1 - Math.pow(1 - cfg.lateralGrip, frameSteps);

  const nextFwd = curFwd + (targetFwd - curFwd) * fwdBlend;
  const nextLat = curLat * (1 - latBlend);

  return {
    vx: fwdX * nextFwd + rightX * nextLat,
    vy: fwdY * nextFwd + rightY * nextLat,
  };
}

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
