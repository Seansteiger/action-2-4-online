import type { GameModeId } from './types.js';

export const ARENA_WIDTH = 1280;
export const ARENA_HEIGHT = 720;
export const PHYSICS_TICK_HZ = 60;
export const PHYSICS_TICK_MS = 1000 / PHYSICS_TICK_HZ;
export const SERVER_TICK_HZ = 30;
export const SERVER_TICK_MS = 1000 / SERVER_TICK_HZ;
export const MAX_PLAYERS = 6;
export const ROYALE_MAX_PLAYERS = 10;
export const ROYALE_WIDTH = 3400;
export const ROYALE_HEIGHT = 2200;
export const MIN_PLAYERS = 2;

export function getMaxPlayersForMode(mode: GameModeId): number {
  return mode === 'royale' ? ROYALE_MAX_PLAYERS : MAX_PLAYERS;
}

export const ROYALE_CONFIG = {
  width: ROYALE_WIDTH,
  height: ROYALE_HEIGHT,
  normalBulletRange: 800,
  sniperBulletRange: 1850,
  sniperSpeedMultiplier: 1.85,
  sniperLaserBouncePreviewPx: 185,
  sniperStationaryLockMs: 1000,
  sniperRadarRevealMs: 4000,
  normalShotRadarRange: 950,
  normalShotRadarMs: 1100,
  reloadDurationMs: 3200,
  killReloadCapMs: 1500,
  killSpeedBoostMs: 1200,
  bushProximityRevealPx: 115,
  bushFireRevealMs: 1500,
  empArmDelayMs: 1200,
  empTriggerRadius: 34,
  empBlastRadius: 110,
  empSlowFactor: 0.4,
  empSlowDurationMs: 3000,
  empReloadFreezeMs: 1000,
  decoyLaunchDist: 420,
  decoyDurationMs: 3500,
  barrelFuseMs: 400,
  barrelBlastRadius: 145,
  overheatKillMs: 3000,
  overheatCoolRate: 1.6,
  supplyDropIntervalMs: 24000,
  supplyDropTelegraphMs: 4000,
  lateGamePulseThreshold: 3,
  lateGamePulseIntervalMs: 10000,
  lateGamePulseDurationMs: 1800,
  spawnProtectionMs: 2500,
} as const;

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
  '#1E293B', // Midnight Obsidian
  '#F8FAFC', // Arctic White
  '#84CC16', // Acid Lime
  '#06B6D4', // Electric Cyan
  '#4F46E5', // Deep Indigo
  '#C026D3', // Neon Magenta
  '#F43F5E', // Coral Punch
  '#B45309', // Desert Bronze
  '#4D7C0F', // Military Olive
  '#7C2D12', // Maroon Rust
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
  '#1E293B': 'Obsidian',
  '#F8FAFC': 'Arctic',
  '#84CC16': 'Lime',
  '#06B6D4': 'Cyan',
  '#4F46E5': 'Indigo',
  '#C026D3': 'Magenta',
  '#F43F5E': 'Coral',
  '#B45309': 'Bronze',
  '#4D7C0F': 'Olive',
  '#7C2D12': 'Rust',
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

export type TankStageMode = 'single' | 'playlist' | 'random';
export const TANK_MAX_STAGE_QUEUE = 20;
export const ALL_TANK_MAP_IDS: readonly TankMapId[] = [
  'rocks',
  'big_block',
  'stony_wood',
  'fortress',
  'spiral',
  'zones',
  'edgy',
  'octagon',
  'prism_pillars',
  'prism_ring',
  'x_cutter',
  'corner_chutes',
  'slant_alley',
  'hourglass',
] as const;

export const TANK_HULL_STYLES = ['standard', 'heavy', 'sleek', 'compact'] as const;
export type TankHullStyle = (typeof TANK_HULL_STYLES)[number];

export const TANK_TURRET_STYLES = ['classic', 'twin', 'sniper', 'hex'] as const;
export type TankTurretStyle = (typeof TANK_TURRET_STYLES)[number];

export const TANK_PATTERN_STYLES = ['solid', 'stripes', 'camo', 'chevron'] as const;
export type TankPatternStyle = (typeof TANK_PATTERN_STYLES)[number];

export const TANK_ACCENT_IDS = ['match', 'gold', 'white', 'obsidian', 'cyan', 'crimson', 'lime'] as const;
export type TankAccentId = (typeof TANK_ACCENT_IDS)[number];

export const TANK_ACCENT_HEX: Record<Exclude<TankAccentId, 'match'>, string> = {
  gold: '#FACC15',
  white: '#F8FAFC',
  obsidian: '#18181B',
  cyan: '#22D3EE',
  crimson: '#F43F5E',
  lime: '#A3E635',
};

export interface TankCustomization {
  hull: TankHullStyle;
  turret: TankTurretStyle;
  pattern: TankPatternStyle;
  accent: TankAccentId;
}

export const DEFAULT_TANK_CUSTOMIZATION: TankCustomization = {
  hull: 'standard',
  turret: 'classic',
  pattern: 'solid',
  accent: 'match',
};

export function sanitizeTankCustomization(raw: unknown): TankCustomization {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const hull = (TANK_HULL_STYLES as readonly string[]).includes(obj.hull as string)
    ? (obj.hull as TankHullStyle)
    : DEFAULT_TANK_CUSTOMIZATION.hull;
  const turret = (TANK_TURRET_STYLES as readonly string[]).includes(obj.turret as string)
    ? (obj.turret as TankTurretStyle)
    : DEFAULT_TANK_CUSTOMIZATION.turret;
  const pattern = (TANK_PATTERN_STYLES as readonly string[]).includes(obj.pattern as string)
    ? (obj.pattern as TankPatternStyle)
    : DEFAULT_TANK_CUSTOMIZATION.pattern;
  const accent = (TANK_ACCENT_IDS as readonly string[]).includes(obj.accent as string)
    ? (obj.accent as TankAccentId)
    : DEFAULT_TANK_CUSTOMIZATION.accent;
  return { hull, turret, pattern, accent };
}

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
  tankStageMode: TankStageMode;
  tankStageQueue: TankMapId[];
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
  royaleReloadMs?: TankReloadMs;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  tankMap: 'rocks',
  tankStageMode: 'single',
  tankStageQueue: ['rocks', 'corner_chutes', 'slant_alley'],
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
  roundEndPauseMs: 3000,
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
