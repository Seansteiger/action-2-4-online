export type ControlButtonStyle = 'classic' | 'glass' | 'contrast' | 'minimal';

export interface ControlPosition {
  xPct: number;
  yPct: number;
}

export type ControlGroupId = 'rotate' | 'drive' | 'shoot';

export interface MobileControlLayout {
  rotatePos: ControlPosition;
  drivePos: ControlPosition;
  shootPos: ControlPosition;
  rotateScale: number;
  driveScale: number;
  shootScale: number;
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

export const VALID_CONTROL_STYLES: readonly ControlButtonStyle[] = [
  'classic',
  'glass',
  'contrast',
  'minimal',
];

export const CONTROL_STYLE_LABELS: Record<ControlButtonStyle, string> = {
  classic: 'Classic',
  glass: 'Glass',
  contrast: 'Contrast',
  minimal: 'Minimal',
};

/** Default split-hand layout: Rotate Left/Right on Left, Forward/Reverse + Shoot on Right. */
export const DEFAULT_CONTROL_LAYOUT: MobileControlLayout = {
  rotatePos: { xPct: 16, yPct: 76 },
  drivePos: { xPct: 72, yPct: 77 },
  shootPos: { xPct: 89, yPct: 74 },
  rotateScale: 1.0,
  driveScale: 1.0,
  shootScale: 1.0,
  opacity: 0.88,
  style: 'classic',
};

/** Mirrored split-hand layout for left-handed players: Drive + Shoot on Left, Rotate on Right. */
export const MIRROR_CONTROL_LAYOUT: MobileControlLayout = {
  rotatePos: { xPct: 84, yPct: 76 },
  drivePos: { xPct: 28, yPct: 77 },
  shootPos: { xPct: 11, yPct: 74 },
  rotateScale: 1.0,
  driveScale: 1.0,
  shootScale: 1.0,
  opacity: 0.88,
  style: 'classic',
};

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

export function cloneControlLayout(layout: MobileControlLayout): MobileControlLayout {
  return {
    rotatePos: { ...layout.rotatePos },
    drivePos: { ...layout.drivePos },
    shootPos: { ...layout.shootPos },
    rotateScale: layout.rotateScale,
    driveScale: layout.driveScale,
    shootScale: layout.shootScale,
    opacity: layout.opacity,
    style: layout.style,
  };
}

function sanitizeControlLayout(raw: Partial<MobileControlLayout>): MobileControlLayout {
  const style = VALID_CONTROL_STYLES.includes(raw.style as ControlButtonStyle)
    ? (raw.style as ControlButtonStyle)
    : DEFAULT_CONTROL_LAYOUT.style;

  return {
    rotatePos: clampControlPosition(raw.rotatePos, DEFAULT_CONTROL_LAYOUT.rotatePos),
    drivePos: clampControlPosition(raw.drivePos, DEFAULT_CONTROL_LAYOUT.drivePos),
    shootPos: clampControlPosition(raw.shootPos, DEFAULT_CONTROL_LAYOUT.shootPos),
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
    shootScale: clampControlNumber(
      typeof raw.shootScale === 'number' ? raw.shootScale : DEFAULT_CONTROL_LAYOUT.shootScale,
      CONTROL_SCALE_MIN,
      CONTROL_SCALE_MAX
    ),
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
