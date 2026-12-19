import type { TankEmoteId } from '@action24/shared';
import { VALID_TANK_EMOTES } from './emoteMeta';

export type ControlButtonStyle = 'classic' | 'glass' | 'contrast' | 'minimal';
export type ControlScheme = 'split' | 'stick' | 'dpad';
export type StickSteeringMode = 'directional' | 'arcade';

export interface ControlPosition {
  xPct: number;
  yPct: number;
}

export type QuickEmoteGroupId = `emote_${TankEmoteId}`;
export type ControlGroupId =
  | 'rotate'
  | 'drive'
  | 'stick'
  | 'dpad'
  | 'shoot'
  | 'quickTurn'
  | 'reverse'
  | 'autoFire'
  | 'emote'
  | QuickEmoteGroupId;

export interface MobileControlLayout {
  scheme: ControlScheme;
  stickSteering: StickSteeringMode;
  floatingStick: boolean;
  stickDeadzone: number;
  haptics: boolean;
  rotatePos: ControlPosition;
  drivePos: ControlPosition;
  stickPos: ControlPosition;
  dpadPos: ControlPosition;
  shootPos: ControlPosition;
  quickTurnPos: ControlPosition;
  reversePos: ControlPosition;
  autoFirePos: ControlPosition;
  emotePos: ControlPosition;
  rotateScale: number;
  driveScale: number;
  stickScale: number;
  dpadScale: number;
  shootScale: number;
  quickTurnScale: number;
  reverseScale: number;
  autoFireScale: number;
  emoteScale: number;
  showQuickTurnButton: boolean;
  showReverseButton: boolean;
  showAutoFireButton: boolean;
  showEmoteMenuButton: boolean;
  quickEmotes: TankEmoteId[];
  quickEmotePositions: Record<TankEmoteId, ControlPosition>;
  quickEmoteScales: Record<TankEmoteId, number>;
  opacity: number;
  style: ControlButtonStyle;
}

export const CONTROL_STORAGE_KEY = 'action24_mobile_controls_v2';
const LEGACY_STORAGE_KEY_V1 = 'action24_mobile_controls_v1';
export const CONTROL_LAYOUT_EVENT = 'action24:control-layout-changed';

export const CONTROL_X_MIN = 6;
export const CONTROL_X_MAX = 94;
export const CONTROL_Y_MIN = 14;
export const CONTROL_Y_MAX = 90;
export const CONTROL_SCALE_MIN = 0.7;
export const CONTROL_SCALE_MAX = 1.5;
export const CONTROL_OPACITY_MIN = 0.35;
export const CONTROL_OPACITY_MAX = 1.0;
export const CONTROL_DEADZONE_MIN = 0.05;
export const CONTROL_DEADZONE_MAX = 0.30;

export const VALID_CONTROL_STYLES: readonly ControlButtonStyle[] = [
  'classic',
  'glass',
  'contrast',
  'minimal',
];

export const VALID_CONTROL_SCHEMES: readonly ControlScheme[] = ['split', 'stick', 'dpad'];

export const VALID_STICK_STEERING_MODES: readonly StickSteeringMode[] = ['directional', 'arcade'];

export const CONTROL_STYLE_LABELS: Record<ControlButtonStyle, string> = {
  classic: 'Classic',
  glass: 'Glass',
  contrast: 'Contrast',
  minimal: 'Minimal',
};

/** Default split-hand layout: Rotate Left/Right on Left, Forward/Reverse + Shoot on Right. */
export const DEFAULT_CONTROL_LAYOUT: MobileControlLayout = {
  scheme: 'split',
  stickSteering: 'directional',
  floatingStick: false,
  stickDeadzone: 0.12,
  haptics: true,
  rotatePos: { xPct: 16, yPct: 76 },
  drivePos: { xPct: 72, yPct: 77 },
  stickPos: { xPct: 16, yPct: 74 },
  dpadPos: { xPct: 16, yPct: 74 },
  shootPos: { xPct: 89, yPct: 74 },
  quickTurnPos: { xPct: 72, yPct: 54 },
  reversePos: { xPct: 72, yPct: 78 },
  autoFirePos: { xPct: 86, yPct: 54 },
  emotePos: { xPct: 92, yPct: 24 },
  rotateScale: 1.0,
  driveScale: 1.0,
  stickScale: 1.0,
  dpadScale: 1.0,
  shootScale: 1.0,
  quickTurnScale: 0.95,
  reverseScale: 0.95,
  autoFireScale: 0.95,
  emoteScale: 1.0,
  showQuickTurnButton: false,
  showReverseButton: false,
  showAutoFireButton: false,
  showEmoteMenuButton: true,
  quickEmotes: [],
  quickEmotePositions: {
    spin: { xPct: 10, yPct: 30 },
    hop: { xPct: 10, yPct: 45 },
    wave: { xPct: 90, yPct: 38 },
    salute: { xPct: 90, yPct: 53 },
  },
  quickEmoteScales: {
    spin: 1.0,
    hop: 1.0,
    wave: 1.0,
    salute: 1.0,
  },
  opacity: 0.88,
  style: 'classic',
};

/** Mirrored split-hand layout for left-handed players: Drive + Shoot on Left, Rotate on Right. */
export const MIRROR_CONTROL_LAYOUT: MobileControlLayout = {
  scheme: 'split',
  stickSteering: 'directional',
  floatingStick: false,
  stickDeadzone: 0.12,
  haptics: true,
  rotatePos: { xPct: 84, yPct: 76 },
  drivePos: { xPct: 28, yPct: 77 },
  stickPos: { xPct: 84, yPct: 74 },
  dpadPos: { xPct: 84, yPct: 74 },
  shootPos: { xPct: 11, yPct: 74 },
  quickTurnPos: { xPct: 28, yPct: 54 },
  reversePos: { xPct: 28, yPct: 78 },
  autoFirePos: { xPct: 14, yPct: 54 },
  emotePos: { xPct: 8, yPct: 24 },
  rotateScale: 1.0,
  driveScale: 1.0,
  stickScale: 1.0,
  dpadScale: 1.0,
  shootScale: 1.0,
  quickTurnScale: 0.95,
  reverseScale: 0.95,
  autoFireScale: 0.95,
  emoteScale: 1.0,
  showQuickTurnButton: false,
  showReverseButton: false,
  showAutoFireButton: false,
  showEmoteMenuButton: true,
  quickEmotes: [],
  quickEmotePositions: {
    spin: { xPct: 90, yPct: 30 },
    hop: { xPct: 90, yPct: 45 },
    wave: { xPct: 10, yPct: 38 },
    salute: { xPct: 10, yPct: 53 },
  },
  quickEmoteScales: {
    spin: 1.0,
    hop: 1.0,
    wave: 1.0,
    salute: 1.0,
  },
  opacity: 0.88,
  style: 'classic',
};

export function triggerControlHaptic(enabled: boolean, ms = 12): void {
  if (!enabled || typeof navigator === 'undefined') {
    return;
  }
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Ignore vibration permission or unsupported device errors
  }
}

export function clampControlNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function clampControlPosition(
  pos: Partial<ControlPosition> | undefined,
  fallback: ControlPosition
): ControlPosition {
  return {
    xPct: clampControlNumber(
      typeof pos?.xPct === 'number' ? pos.xPct : fallback.xPct,
      CONTROL_X_MIN,
      CONTROL_X_MAX
    ),
    yPct: clampControlNumber(
      typeof pos?.yPct === 'number' ? pos.yPct : fallback.yPct,
      CONTROL_Y_MIN,
      CONTROL_Y_MAX
    ),
  };
}

function mirrorPosition(pos: ControlPosition): ControlPosition {
  return {
    xPct: clampControlNumber(100 - pos.xPct, CONTROL_X_MIN, CONTROL_X_MAX),
    yPct: pos.yPct,
  };
}

/** Mirrors horizontal positions across the screen while preserving selections, scales, opacity, and style. */
export function mirrorControlLayout(layout: MobileControlLayout): MobileControlLayout {
  const mirroredQuickPositions = {} as Record<TankEmoteId, ControlPosition>;
  for (const emoteId of VALID_TANK_EMOTES) {
    mirroredQuickPositions[emoteId] = mirrorPosition(layout.quickEmotePositions[emoteId]);
  }
  return {
    ...cloneControlLayout(layout),
    rotatePos: mirrorPosition(layout.rotatePos),
    drivePos: mirrorPosition(layout.drivePos),
    stickPos: mirrorPosition(layout.stickPos),
    dpadPos: mirrorPosition(layout.dpadPos),
    shootPos: mirrorPosition(layout.shootPos),
    quickTurnPos: mirrorPosition(layout.quickTurnPos),
    reversePos: mirrorPosition(layout.reversePos),
    autoFirePos: mirrorPosition(layout.autoFirePos),
    emotePos: mirrorPosition(layout.emotePos),
    quickEmotePositions: mirroredQuickPositions,
  };
}

export function cloneControlLayout(layout: MobileControlLayout): MobileControlLayout {
  return {
    scheme: layout.scheme,
    stickSteering: layout.stickSteering,
    floatingStick: layout.floatingStick,
    stickDeadzone: layout.stickDeadzone,
    haptics: layout.haptics,
    rotatePos: { ...layout.rotatePos },
    drivePos: { ...layout.drivePos },
    stickPos: { ...layout.stickPos },
    dpadPos: { ...layout.dpadPos },
    shootPos: { ...layout.shootPos },
    quickTurnPos: { ...layout.quickTurnPos },
    reversePos: { ...layout.reversePos },
    autoFirePos: { ...layout.autoFirePos },
    emotePos: { ...layout.emotePos },
    rotateScale: layout.rotateScale,
    driveScale: layout.driveScale,
    stickScale: layout.stickScale,
    dpadScale: layout.dpadScale,
    shootScale: layout.shootScale,
    quickTurnScale: layout.quickTurnScale,
    reverseScale: layout.reverseScale,
    autoFireScale: layout.autoFireScale,
    emoteScale: layout.emoteScale,
    showQuickTurnButton: layout.showQuickTurnButton,
    showReverseButton: layout.showReverseButton,
    showAutoFireButton: layout.showAutoFireButton,
    showEmoteMenuButton: layout.showEmoteMenuButton,
    quickEmotes: [...layout.quickEmotes],
    quickEmotePositions: {
      spin: { ...layout.quickEmotePositions.spin },
      hop: { ...layout.quickEmotePositions.hop },
      wave: { ...layout.quickEmotePositions.wave },
      salute: { ...layout.quickEmotePositions.salute },
    },
    quickEmoteScales: { ...layout.quickEmoteScales },
    opacity: layout.opacity,
    style: layout.style,
  };
}

export function sanitizeControlLayout(raw: Partial<MobileControlLayout>): MobileControlLayout {
  const style = VALID_CONTROL_STYLES.includes(raw.style as ControlButtonStyle)
    ? (raw.style as ControlButtonStyle)
    : DEFAULT_CONTROL_LAYOUT.style;

  const scheme = VALID_CONTROL_SCHEMES.includes(raw.scheme as ControlScheme)
    ? (raw.scheme as ControlScheme)
    : DEFAULT_CONTROL_LAYOUT.scheme;

  const stickSteering = VALID_STICK_STEERING_MODES.includes(
    raw.stickSteering as StickSteeringMode
  )
    ? (raw.stickSteering as StickSteeringMode)
    : DEFAULT_CONTROL_LAYOUT.stickSteering;

  const quickEmotes: TankEmoteId[] = [];
  if (Array.isArray(raw.quickEmotes)) {
    for (const item of raw.quickEmotes) {
      if (
        VALID_TANK_EMOTES.includes(item as TankEmoteId) &&
        !quickEmotes.includes(item as TankEmoteId)
      ) {
        quickEmotes.push(item as TankEmoteId);
      }
    }
  }

  const quickEmotePositions = {} as Record<TankEmoteId, ControlPosition>;
  const quickEmoteScales = {} as Record<TankEmoteId, number>;
  for (const emoteId of VALID_TANK_EMOTES) {
    quickEmotePositions[emoteId] = clampControlPosition(
      raw.quickEmotePositions?.[emoteId],
      DEFAULT_CONTROL_LAYOUT.quickEmotePositions[emoteId]
    );
    const rawScale = raw.quickEmoteScales?.[emoteId];
    quickEmoteScales[emoteId] = clampControlNumber(
      typeof rawScale === 'number' ? rawScale : DEFAULT_CONTROL_LAYOUT.quickEmoteScales[emoteId],
      CONTROL_SCALE_MIN,
      CONTROL_SCALE_MAX
    );
  }

  return {
    scheme,
    stickSteering,
    floatingStick:
      typeof raw.floatingStick === 'boolean'
        ? raw.floatingStick
        : DEFAULT_CONTROL_LAYOUT.floatingStick,
    stickDeadzone: clampControlNumber(
      typeof raw.stickDeadzone === 'number'
        ? raw.stickDeadzone
        : DEFAULT_CONTROL_LAYOUT.stickDeadzone,
      CONTROL_DEADZONE_MIN,
      CONTROL_DEADZONE_MAX
    ),
    haptics: typeof raw.haptics === 'boolean' ? raw.haptics : DEFAULT_CONTROL_LAYOUT.haptics,
    rotatePos: clampControlPosition(raw.rotatePos, DEFAULT_CONTROL_LAYOUT.rotatePos),
    drivePos: clampControlPosition(raw.drivePos, DEFAULT_CONTROL_LAYOUT.drivePos),
    stickPos: clampControlPosition(raw.stickPos, DEFAULT_CONTROL_LAYOUT.stickPos),
    dpadPos: clampControlPosition(raw.dpadPos, DEFAULT_CONTROL_LAYOUT.dpadPos),
    shootPos: clampControlPosition(raw.shootPos, DEFAULT_CONTROL_LAYOUT.shootPos),
    quickTurnPos: clampControlPosition(raw.quickTurnPos, DEFAULT_CONTROL_LAYOUT.quickTurnPos),
    reversePos: clampControlPosition(raw.reversePos, DEFAULT_CONTROL_LAYOUT.reversePos),
    autoFirePos: clampControlPosition(raw.autoFirePos, DEFAULT_CONTROL_LAYOUT.autoFirePos),
    emotePos: clampControlPosition(raw.emotePos, DEFAULT_CONTROL_LAYOUT.emotePos),
    rotateScale: clampControlNumber(
      typeof raw.rotateScale === 'number' ? raw.rotateScale : DEFAULT_CONTROL_LAYOUT.rotateScale,
      CONTROL_SCALE_MIN,
      CONTROL_SCALE_MAX
    ),
    driveScale: clampControlNumber(
      typeof raw.driveScale === 'number' ? raw.driveScale : DEFAULT_CONTROL_LAYOUT.driveScale,
      CONTROL_SCALE_MIN,
      CONTROL_SCALE_MAX
    ),
    stickScale: clampControlNumber(
      typeof raw.stickScale === 'number' ? raw.stickScale : DEFAULT_CONTROL_LAYOUT.stickScale,
      CONTROL_SCALE_MIN,
      CONTROL_SCALE_MAX
    ),
    dpadScale: clampControlNumber(
      typeof raw.dpadScale === 'number' ? raw.dpadScale : DEFAULT_CONTROL_LAYOUT.dpadScale,
      CONTROL_SCALE_MIN,
      CONTROL_SCALE_MAX
    ),
    shootScale: clampControlNumber(
      typeof raw.shootScale === 'number' ? raw.shootScale : DEFAULT_CONTROL_LAYOUT.shootScale,
      CONTROL_SCALE_MIN,
      CONTROL_SCALE_MAX
    ),
    quickTurnScale: clampControlNumber(
      typeof raw.quickTurnScale === 'number'
        ? raw.quickTurnScale
        : DEFAULT_CONTROL_LAYOUT.quickTurnScale,
      CONTROL_SCALE_MIN,
      CONTROL_SCALE_MAX
    ),
    reverseScale: clampControlNumber(
      typeof raw.reverseScale === 'number' ? raw.reverseScale : DEFAULT_CONTROL_LAYOUT.reverseScale,
      CONTROL_SCALE_MIN,
      CONTROL_SCALE_MAX
    ),
    autoFireScale: clampControlNumber(
      typeof raw.autoFireScale === 'number'
        ? raw.autoFireScale
        : DEFAULT_CONTROL_LAYOUT.autoFireScale,
      CONTROL_SCALE_MIN,
      CONTROL_SCALE_MAX
    ),
    emoteScale: clampControlNumber(
      typeof raw.emoteScale === 'number' ? raw.emoteScale : DEFAULT_CONTROL_LAYOUT.emoteScale,
      CONTROL_SCALE_MIN,
      CONTROL_SCALE_MAX
    ),
    showQuickTurnButton:
      typeof raw.showQuickTurnButton === 'boolean'
        ? raw.showQuickTurnButton
        : DEFAULT_CONTROL_LAYOUT.showQuickTurnButton,
    showReverseButton:
      typeof raw.showReverseButton === 'boolean'
        ? raw.showReverseButton
        : DEFAULT_CONTROL_LAYOUT.showReverseButton,
    showAutoFireButton:
      typeof raw.showAutoFireButton === 'boolean'
        ? raw.showAutoFireButton
        : DEFAULT_CONTROL_LAYOUT.showAutoFireButton,
    showEmoteMenuButton:
      typeof raw.showEmoteMenuButton === 'boolean'
        ? raw.showEmoteMenuButton
        : DEFAULT_CONTROL_LAYOUT.showEmoteMenuButton,
    quickEmotes,
    quickEmotePositions,
    quickEmoteScales,
    opacity: clampControlNumber(
      typeof raw.opacity === 'number' ? raw.opacity : DEFAULT_CONTROL_LAYOUT.opacity,
      CONTROL_OPACITY_MIN,
      CONTROL_OPACITY_MAX
    ),
    style,
  };
}

export function loadControlLayout(): MobileControlLayout {
  if (typeof window === 'undefined') {
    return cloneControlLayout(DEFAULT_CONTROL_LAYOUT);
  }

  try {
    const rawV2 = window.localStorage.getItem(CONTROL_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<MobileControlLayout> | null;
      if (parsed && typeof parsed === 'object') {
        return sanitizeControlLayout(parsed);
      }
    }
  } catch {
    // Ignore storage / parse errors and fall back
  }

  // Gracefully inherit style & opacity from v1 while adopting v2 split-hand positions
  try {
    const rawV1 = window.localStorage.getItem(LEGACY_STORAGE_KEY_V1);
    if (rawV1) {
      const parsedV1 = JSON.parse(rawV1) as { style?: unknown; opacity?: unknown } | null;
      if (parsedV1 && typeof parsedV1 === 'object') {
        const inherited = cloneControlLayout(DEFAULT_CONTROL_LAYOUT);
        if (VALID_CONTROL_STYLES.includes(parsedV1.style as ControlButtonStyle)) {
          inherited.style = parsedV1.style as ControlButtonStyle;
        }
        if (typeof parsedV1.opacity === 'number' && Number.isFinite(parsedV1.opacity)) {
          inherited.opacity = clampControlNumber(
            parsedV1.opacity,
            CONTROL_OPACITY_MIN,
            CONTROL_OPACITY_MAX
          );
        }
        return inherited;
      }
    }
  } catch {
    // Ignore legacy parse errors
  }

  return cloneControlLayout(DEFAULT_CONTROL_LAYOUT);
}

export function saveControlLayout(layout: MobileControlLayout): void {
  if (typeof window === 'undefined') return;
  const normalized = sanitizeControlLayout(layout);

  try {
    window.localStorage.setItem(CONTROL_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota / privacy mode errors
  }

  window.dispatchEvent(
    new CustomEvent<MobileControlLayout>(CONTROL_LAYOUT_EVENT, {
      detail: normalized,
    })
  );
}

export function resetControlLayout(): MobileControlLayout {
  const fresh = cloneControlLayout(DEFAULT_CONTROL_LAYOUT);
  saveControlLayout(fresh);
  return fresh;
}

export function subscribeControlLayout(
  listener: (layout: MobileControlLayout) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const handleCustomEvent = (event: Event) => {
    const detail = (event as CustomEvent<MobileControlLayout | undefined>).detail;
    if (detail && typeof detail === 'object') {
      listener(sanitizeControlLayout(detail));
    } else {
      listener(loadControlLayout());
    }
  };

  const handleStorageEvent = (event: StorageEvent) => {
    if (event.key === CONTROL_STORAGE_KEY || event.key === null) {
      listener(loadControlLayout());
    }
  };

  window.addEventListener(CONTROL_LAYOUT_EVENT, handleCustomEvent);
  window.addEventListener('storage', handleStorageEvent);

  return () => {
    window.removeEventListener(CONTROL_LAYOUT_EVENT, handleCustomEvent);
    window.removeEventListener('storage', handleStorageEvent);
  };
}
