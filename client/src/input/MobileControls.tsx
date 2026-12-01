import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { type GameModeId, PLAYER_COLORS } from '@action24/shared';
import { inputManager } from './InputManager';

export type ControlButtonStyle = 'classic' | 'glass' | 'contrast' | 'minimal';

export interface ControlPosition {
  xPct: number;
  yPct: number;
}

export interface MobileControlLayout {
  movePos: ControlPosition;
  shootPos: ControlPosition;
  moveScale: number;
  shootScale: number;
  opacity: number;
  style: ControlButtonStyle;
}

export interface MobileControlsProps {
  mode: GameModeId;
  playerColor?: string;
  reloadPct?: number;
  forceShow?: boolean;
  isCustomizing?: boolean;
  onCloseCustomize?: () => void;
}

const STORAGE_KEY = 'action24_mobile_controls_v1';

const DEFAULT_LAYOUT: MobileControlLayout = {
  movePos: { xPct: 16, yPct: 74 },
  shootPos: { xPct: 86, yPct: 76 },
  moveScale: 1.0,
  shootScale: 1.0,
  opacity: 0.9,
  style: 'classic',
};

const VALID_STYLES: readonly ControlButtonStyle[] = [
  'classic',
  'glass',
  'contrast',
  'minimal',
];

const STYLE_LABELS: Record<ControlButtonStyle, string> = {
  classic: 'Classic',
  glass: 'Glass',
  contrast: 'Contrast',
  minimal: 'Minimal',
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function clampPosition(pos: Partial<ControlPosition> | undefined, fallback: ControlPosition): ControlPosition {
  return {
    xPct: clamp(typeof pos?.xPct === 'number' ? pos.xPct : fallback.xPct, 6, 94),
    yPct: clamp(typeof pos?.yPct === 'number' ? pos.yPct : fallback.yPct, 12, 90),
  };
}

function loadSavedLayout(): MobileControlLayout {
  if (typeof window === 'undefined') {
    return {
      ...DEFAULT_LAYOUT,
      movePos: { ...DEFAULT_LAYOUT.movePos },
      shootPos: { ...DEFAULT_LAYOUT.shootPos },
    };
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_LAYOUT,
        movePos: { ...DEFAULT_LAYOUT.movePos },
        shootPos: { ...DEFAULT_LAYOUT.shootPos },
      };
    }
    const parsed = JSON.parse(raw) as Partial<MobileControlLayout> | null;
    if (!parsed || typeof parsed !== 'object') {
      return {
        ...DEFAULT_LAYOUT,
        movePos: { ...DEFAULT_LAYOUT.movePos },
        shootPos: { ...DEFAULT_LAYOUT.shootPos },
      };
    }

    const style = VALID_STYLES.includes(parsed.style as ControlButtonStyle)
      ? (parsed.style as ControlButtonStyle)
      : DEFAULT_LAYOUT.style;

    return {
      movePos: clampPosition(parsed.movePos, DEFAULT_LAYOUT.movePos),
      shootPos: clampPosition(parsed.shootPos, DEFAULT_LAYOUT.shootPos),
      moveScale: clamp(
        typeof parsed.moveScale === 'number' ? parsed.moveScale : DEFAULT_LAYOUT.moveScale,
        0.7,
        1.5
      ),
      shootScale: clamp(
        typeof parsed.shootScale === 'number' ? parsed.shootScale : DEFAULT_LAYOUT.shootScale,
        0.7,
        1.5
      ),
      opacity: clamp(
        typeof parsed.opacity === 'number' ? parsed.opacity : DEFAULT_LAYOUT.opacity,
        0.35,
        1.0
      ),
      style,
    };
  } catch {
    return {
      ...DEFAULT_LAYOUT,
      movePos: { ...DEFAULT_LAYOUT.movePos },
      shootPos: { ...DEFAULT_LAYOUT.shootPos },
    };
  }
}

function persistLayout(layout: MobileControlLayout): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

interface StyleTokens {
  padBaseClass: string;
  padBaseStyle?: CSSProperties;
  buttonIdleClass: string;
  buttonIdleStyle?: CSSProperties;
  buttonPressedClass: string;
  getButtonPressedStyle: (accentColor: string) => CSSProperties;
  shootIdleClass: string;
  shootIdleStyle?: CSSProperties;
  shootPressedClass: string;
  getShootPressedStyle: (accentColor: string) => CSSProperties;
  iconIdleColor: string;
  iconPressedColor: string;
  hubClass: string;
  diagonalDotClass: string;
}

function getStyleTokens(style: ControlButtonStyle): StyleTokens {
  switch (style) {
    case 'classic':
      return {
        padBaseClass: 'border border-amber-500/35 shadow-[0_10px_28px_rgba(0,0,0,0.65)]',
        padBaseStyle: {
          background: 'linear-gradient(155deg, rgba(46,40,36,0.94) 0%, rgba(22,19,17,0.96) 100%)',
          boxShadow:
            'inset 0 1px 0 rgba(255,255,255,0.14), inset 0 -4px 10px rgba(0,0,0,0.65), 0 10px 26px rgba(0,0,0,0.6)',
        },
        buttonIdleClass: 'border border-amber-500/30 shadow-md',
        buttonIdleStyle: {
          background: 'linear-gradient(180deg, #3c352f 0%, #241f1c 100%)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.16), 0 3px 6px rgba(0,0,0,0.55)',
        },
        buttonPressedClass: 'translate-y-[1px] scale-[0.94] border-amber-400',
        getButtonPressedStyle: (accentColor) => ({
          background: 'linear-gradient(180deg, #27211d 0%, #171311 100%)',
          borderColor: accentColor,
          boxShadow: `inset 0 2px 6px rgba(0,0,0,0.8), 0 0 14px ${accentColor}55`,
        }),
        shootIdleClass: 'border-2 border-amber-400/55',
        shootIdleStyle: {
          background: 'radial-gradient(circle at 32% 28%, #4a372a 0%, #241b16 70%, #16110e 100%)',
          boxShadow:
            'inset 0 2px 0 rgba(255,255,255,0.18), inset 0 -5px 10px rgba(0,0,0,0.7), 0 10px 24px rgba(0,0,0,0.65)',
        },
        shootPressedClass: 'scale-95',
        getShootPressedStyle: (accentColor) => ({
          background: 'radial-gradient(circle at 50% 50%, #3a2619 0%, #18110d 100%)',
          borderColor: accentColor,
          boxShadow: `inset 0 3px 10px rgba(0,0,0,0.85), 0 0 20px ${accentColor}66`,
        }),
        iconIdleColor: '#FDE68A',
        iconPressedColor: '#FFFFFF',
        hubClass: 'bg-stone-900/90 border border-amber-500/30',
        diagonalDotClass: 'bg-amber-400/35',
      };

    case 'glass':
      return {
        padBaseClass:
          'bg-neutral-950/35 border border-white/25 backdrop-blur-md shadow-[0_8px_32px_rgba(0,0,0,0.4)]',
        buttonIdleClass:
          'bg-white/10 border border-white/25 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]',
        buttonPressedClass: 'scale-[0.94] bg-white/25 border-white/80',
        getButtonPressedStyle: (accentColor) => ({
          borderColor: accentColor,
          boxShadow: `inset 0 0 14px ${accentColor}45, 0 0 12px ${accentColor}40`,
        }),
        shootIdleClass:
          'bg-white/12 border border-white/30 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_8px_28px_rgba(0,0,0,0.38)]',
        shootPressedClass: 'scale-95 bg-white/25',
        getShootPressedStyle: (accentColor) => ({
          borderColor: accentColor,
          boxShadow: `inset 0 0 18px ${accentColor}55, 0 0 16px ${accentColor}50`,
        }),
        iconIdleColor: 'rgba(255,255,255,0.92)',
        iconPressedColor: '#FFFFFF',
        hubClass: 'bg-white/10 border border-white/20',
        diagonalDotClass: 'bg-white/30',
      };

    case 'contrast':
      return {
        padBaseClass:
          'bg-[#050505]/95 border-2 border-amber-400 shadow-[0_8px_24px_rgba(0,0,0,0.9)]',
        buttonIdleClass: 'bg-[#0b0b0b] border-2 border-amber-400 shadow-none',
        buttonPressedClass: 'scale-[0.94] bg-amber-400 border-white',
        getButtonPressedStyle: () => ({
          boxShadow: '0 0 16px rgba(250,204,21,0.75)',
        }),
        shootIdleClass:
          'bg-[#0a0a0a] border-[3px] border-red-500 shadow-[0_6px_20px_rgba(0,0,0,0.9)]',
        shootPressedClass: 'scale-95 bg-red-600 border-amber-300',
        getShootPressedStyle: () => ({
          boxShadow: '0 0 22px rgba(239,68,68,0.85)',
        }),
        iconIdleColor: '#FACC15',
        iconPressedColor: '#050505',
        hubClass: 'bg-amber-400/20 border-2 border-amber-400/70',
        diagonalDotClass: 'bg-amber-400/80',
      };

    case 'minimal':
      return {
        padBaseClass: 'bg-transparent border border-white/20',
        buttonIdleClass: 'bg-black/15 border-[1.5px] border-white/45',
        buttonPressedClass: 'scale-[0.94] bg-white/15 border-2',
        getButtonPressedStyle: (accentColor) => ({
          borderColor: accentColor,
          boxShadow: `0 0 10px ${accentColor}45`,
        }),
        shootIdleClass: 'bg-black/15 border-2 border-white/55',
        shootPressedClass: 'scale-95 bg-white/20 border-2',
        getShootPressedStyle: (accentColor) => ({
          borderColor: accentColor,
          boxShadow: `0 0 14px ${accentColor}55`,
        }),
        iconIdleColor: 'rgba(255,255,255,0.85)',
        iconPressedColor: '#FFFFFF',
        hubClass: 'bg-transparent border border-white/25',
        diagonalDotClass: 'bg-white/40',
      };
  }
}

interface TouchActionButtonProps {
  ariaLabel: string;
  pressed: boolean;
  onPressChange: (pressed: boolean) => void;
  disabled?: boolean;
  accentColor: string;
  styleTokens: StyleTokens;
  variant?: 'shoot' | 'pad';
  shape?: 'circle' | 'pill' | 'dock';
  className?: string;
  children: ReactNode;
}

function TouchActionButton({
  ariaLabel,
  pressed,
  onPressChange,
  disabled = false,
  accentColor,
  styleTokens,
  variant = 'shoot',
  shape = 'circle',
  className = '',
  children,
}: TouchActionButtonProps): JSX.Element {
  const pointerIdRef = useRef<number | null>(null);
  const onPressChangeRef = useRef(onPressChange);
  onPressChangeRef.current = onPressChange;

  useEffect(() => {
    if (disabled && pointerIdRef.current !== null) {
      pointerIdRef.current = null;
      onPressChangeRef.current(false);
    }
  }, [disabled]);

  useEffect(() => {
    const resetOnBlur = () => {
      if (pointerIdRef.current !== null) {
        pointerIdRef.current = null;
        onPressChangeRef.current(false);
      }
    };
    window.addEventListener('blur', resetOnBlur);
    return () => {
      window.removeEventListener('blur', resetOnBlur);
      if (pointerIdRef.current !== null) {
        pointerIdRef.current = null;
        onPressChangeRef.current(false);
      }
    };
  }, []);

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (disabled || pointerIdRef.current !== null) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture errors
    }
    pointerIdRef.current = e.pointerId;
    onPressChangeRef.current(true);
  };

  const releasePointer = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture errors
    }
    pointerIdRef.current = null;
    onPressChangeRef.current(false);
  };

  const radiusClass =
    shape === 'circle' ? 'rounded-full' : shape === 'pill' ? 'rounded-full' : 'rounded-2xl';

  const baseClass =
    variant === 'shoot' ? styleTokens.shootIdleClass : styleTokens.buttonIdleClass;
  const activeClass =
    variant === 'shoot' ? styleTokens.shootPressedClass : styleTokens.buttonPressedClass;
  const activeStyle = pressed
    ? variant === 'shoot'
      ? styleTokens.getShootPressedStyle(accentColor)
      : styleTokens.getButtonPressedStyle(accentColor)
    : variant === 'shoot'
      ? styleTokens.shootIdleStyle
      : styleTokens.buttonIdleStyle;

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={pressed}
      disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerUp={releasePointer}
      onPointerCancel={releasePointer}
      onLostPointerCapture={releasePointer}
      style={activeStyle}
      className={`relative flex flex-col items-center justify-center touch-none select-none transition-transform duration-75 ${radiusClass} ${
        pressed ? activeClass : baseClass
      } ${disabled ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer'} ${className}`}
    >
      {children}
    </button>
  );
}

function TankForwardIcon({ color }: { color: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="w-7 h-7" fill="none" aria-hidden="true">
      <path
        d="M12 4.5L19.5 16.5H4.5L12 4.5Z"
        fill={color}
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TankReverseIcon({ color }: { color: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="w-7 h-7" fill="none" aria-hidden="true">
      <path
        d="M12 19.5L4.5 7.5H19.5L12 19.5Z"
        fill={color}
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TankRotateIcon({
  direction,
  color,
}: {
  direction: 'left' | 'right';
  color: string;
}): JSX.Element {
  return (
    <svg
      viewBox="0 0 28 28"
      className={`w-7 h-7 ${direction === 'right' ? '-scale-x-100' : ''}`}
      fill="none"
      aria-hidden="true"
    >
      {/* Directional left triangle + curved rotation tail */}
      <path
        d="M4.5 13L11.5 7.5V18.5L4.5 13Z"
        fill={color}
        stroke={color}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M11.5 13H17C20.3 13 23 15.7 23 19C23 20.9 22.1 22.6 20.7 23.7"
        stroke={color}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CrosshairIcon({ color }: { color: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="w-8 h-8" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="6.5" stroke={color} strokeWidth="2.2" />
      <circle cx="12" cy="12" r="1.7" fill={color} />
      <path
        d="M12 2.5V5.8M12 18.2V21.5M2.5 12H5.8M18.2 12H21.5"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function BoostFlameIcon({ color }: { color: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="w-7 h-7" fill="none" aria-hidden="true">
      <path
        d="M13.5 2.5L5.5 13.5H12L10.5 21.5L18.5 10.5H12L13.5 2.5Z"
        fill={color}
        stroke={color}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SteerArrowIcon({
  direction,
  color,
}: {
  direction: 'left' | 'right';
  color: string;
}): JSX.Element {
  return (
    <svg
      viewBox="0 0 28 28"
      className={`w-9 h-9 ${direction === 'right' ? '-scale-x-100' : ''}`}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M16.5 6.5L8 14L16.5 21.5"
        stroke={color}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9.5 14H21"
        stroke={color}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface TankDirections {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
}

interface RaceSteerState {
  left: boolean;
  right: boolean;
}

function hitTestTankPad(
  clientX: number,
  clientY: number,
  padRect: DOMRect,
  btnRects: {
    forward: DOMRect | null;
    back: DOMRect | null;
    left: DOMRect | null;
    right: DOMRect | null;
  }
): TankDirections {
  const isInside = (r: DOMRect | null): boolean =>
    Boolean(r && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom);

  if (isInside(btnRects.forward)) {
    return { forward: true, back: false, left: false, right: false };
  }
  if (isInside(btnRects.back)) {
    return { forward: false, back: true, left: false, right: false };
  }
  if (isInside(btnRects.left)) {
    return { forward: false, back: false, left: true, right: false };
  }
  if (isInside(btnRects.right)) {
    return { forward: false, back: false, left: false, right: true };
  }

  // Diagonal corner roll zones + slide-outside tracking relative to pad center
  const cx = padRect.left + padRect.width / 2;
  const cy = padRect.top + padRect.height / 2;
  const dx = clientX - cx;
  const dy = clientY - cy;
  const halfSize = Math.max(1, Math.min(padRect.width, padRect.height) / 2);
  const dist = Math.hypot(dx, dy);

  if (dist < halfSize * 0.14) {
    return { forward: false, back: false, left: false, right: false };
  }

  const cos = dx / dist;
  const sin = dy / dist;
  const diagThreshold = 0.30;

  return {
    right: cos > diagThreshold,
    left: cos < -diagThreshold,
    back: sin > diagThreshold,
    forward: sin < -diagThreshold,
  };
}

function hitTestRaceSteerPad(clientX: number, padRect: DOMRect): RaceSteerState {
  const midX = padRect.left + padRect.width / 2;
  const deadzone = Math.min(8, padRect.width * 0.04);
  if (clientX < midX - deadzone) {
    return { left: true, right: false };
  }
  if (clientX > midX + deadzone) {
    return { left: false, right: true };
  }
  // Right near center seam: pick side closest to pointer
  return clientX <= midX ? { left: true, right: false } : { left: false, right: true };
}

export function MobileControls({
  mode,
  playerColor = PLAYER_COLORS[0],
  reloadPct = 1,
  forceShow = false,
  isCustomizing = false,
  onCloseCustomize,
}: MobileControlsProps): JSX.Element | null {
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(detectTouchDevice);
  const [layout, setLayout] = useState<MobileControlLayout>(loadSavedLayout);

  const [tankDir, setTankDir] = useState<TankDirections>({
    forward: false,
    back: false,
    left: false,
    right: false,
  });
  const [tankFire, setTankFire] = useState<boolean>(false);

  const [raceSteer, setRaceSteer] = useState<RaceSteerState>({ left: false, right: false });
  const [raceBoost, setRaceBoost] = useState<boolean>(false);
  const [raceBrake, setRaceBrake] = useState<boolean>(false);
  const raceStateRef = useRef({ left: false, right: false, boost: false, brake: false });

  // Multi-touch pointer maps for pad containers (enables multi-touch + slide-across!)
  const tankPadRef = useRef<HTMLDivElement | null>(null);
  const tankForwardBtnRef = useRef<HTMLDivElement | null>(null);
  const tankBackBtnRef = useRef<HTMLDivElement | null>(null);
  const tankLeftBtnRef = useRef<HTMLDivElement | null>(null);
  const tankRightBtnRef = useRef<HTMLDivElement | null>(null);
  const tankPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());

  const racePadRef = useRef<HTMLDivElement | null>(null);
  const racePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());

  // Drag-to-move state during customization
  const dragRef = useRef<{
    target: 'move' | 'shoot';
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startXPct: number;
    startYPct: number;
  } | null>(null);

  useEffect(() => {
    setIsTouchDevice(detectTouchDevice());
  }, []);

  const updateLayout = useCallback(
    (updater: (prev: MobileControlLayout) => MobileControlLayout) => {
      setLayout((prev) => {
        const next = updater(prev);
        persistLayout(next);
        return next;
      });
    },
    []
  );

  const clearAllInputs = useCallback(() => {
    tankPointersRef.current.clear();
    racePointersRef.current.clear();
    setTankDir({ forward: false, back: false, left: false, right: false });
    setTankFire(false);
    setRaceSteer({ left: false, right: false });
    setRaceBoost(false);
    setRaceBrake(false);
    raceStateRef.current = { left: false, right: false, boost: false, brake: false };

    inputManager.setVirtualStick(0, 0);
    inputManager.setTankTurn(0);
    inputManager.setTankThrottle(0);
    inputManager.setRaceSteer(0);
    inputManager.setVirtualAction(false);
  }, []);

  useEffect(() => {
    clearAllInputs();
  }, [mode, isCustomizing, clearAllInputs]);

  useEffect(() => {
    const handleWindowBlur = () => {
      dragRef.current = null;
      clearAllInputs();
    };
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      clearAllInputs();
    };
  }, [clearAllInputs]);

  const recomputeTankDirections = useCallback(() => {
    const padEl = tankPadRef.current;
    if (!padEl || tankPointersRef.current.size === 0) {
      setTankDir({ forward: false, back: false, left: false, right: false });
      inputManager.setTankTurn(0);
      inputManager.setTankThrottle(0);
      return;
    }

    const padRect = padEl.getBoundingClientRect();
    const btnRects = {
      forward: tankForwardBtnRef.current?.getBoundingClientRect() ?? null,
      back: tankBackBtnRef.current?.getBoundingClientRect() ?? null,
      left: tankLeftBtnRef.current?.getBoundingClientRect() ?? null,
      right: tankRightBtnRef.current?.getBoundingClientRect() ?? null,
    };

    const combined: TankDirections = {
      forward: false,
      back: false,
      left: false,
      right: false,
    };

    for (const pt of tankPointersRef.current.values()) {
      const hit = hitTestTankPad(pt.x, pt.y, padRect, btnRects);
      if (hit.forward) combined.forward = true;
      if (hit.back) combined.back = true;
      if (hit.left) combined.left = true;
      if (hit.right) combined.right = true;
    }

    setTankDir(combined);
    inputManager.setTankTurn((combined.right ? 1 : 0) - (combined.left ? 1 : 0));
    inputManager.setTankThrottle((combined.forward ? 1 : 0) - (combined.back ? 1 : 0));
  }, []);

  const syncRaceInputs = useCallback(() => {
    const s = raceStateRef.current;
    const steer = (s.right ? 1 : 0) - (s.left ? 1 : 0);
    if (s.brake) {
      inputManager.setRaceSteer(0);
      inputManager.setVirtualStick(steer, 1);
    } else {
      inputManager.setVirtualStick(0, 0);
      inputManager.setRaceSteer(steer);
    }
    inputManager.setVirtualAction(s.boost);
  }, []);

  const recomputeRaceSteer = useCallback(() => {
    const padEl = racePadRef.current;
    if (!padEl || racePointersRef.current.size === 0) {
      raceStateRef.current.left = false;
      raceStateRef.current.right = false;
      setRaceSteer({ left: false, right: false });
      syncRaceInputs();
      return;
    }

    const padRect = padEl.getBoundingClientRect();
    let left = false;
    let right = false;
    for (const pt of racePointersRef.current.values()) {
      const hit = hitTestRaceSteerPad(pt.x, padRect);
      if (hit.left) left = true;
      if (hit.right) right = true;
    }

    raceStateRef.current.left = left;
    raceStateRef.current.right = right;
    setRaceSteer({ left, right });
    syncRaceInputs();
  }, [syncRaceInputs]);

  const handleTankPadPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isCustomizing) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
    tankPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    recomputeTankDirections();
  };

  const handleTankPadPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isCustomizing || !tankPointersRef.current.has(e.pointerId)) return;
    e.preventDefault();
    tankPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    recomputeTankDirections();
  };

  const handleTankPadPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!tankPointersRef.current.has(e.pointerId)) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture errors
    }
    tankPointersRef.current.delete(e.pointerId);
    recomputeTankDirections();
  };

  const handleRacePadPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isCustomizing) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
    racePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    recomputeRaceSteer();
  };

  const handleRacePadPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isCustomizing || !racePointersRef.current.has(e.pointerId)) return;
    e.preventDefault();
    racePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    recomputeRaceSteer();
  };

  const handleRacePadPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!racePointersRef.current.has(e.pointerId)) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture errors
    }
    racePointersRef.current.delete(e.pointerId);
    recomputeRaceSteer();
  };

  const handleFireChange = useCallback(
    (active: boolean) => {
      if (isCustomizing) return;
      setTankFire(active);
      inputManager.setVirtualAction(active);
    },
    [isCustomizing]
  );

  const handleRaceBoostChange = useCallback(
    (active: boolean) => {
      if (isCustomizing) return;
      raceStateRef.current.boost = active;
      setRaceBoost(active);
      syncRaceInputs();
    },
    [isCustomizing, syncRaceInputs]
  );

  const handleRaceBrakeChange = useCallback(
    (active: boolean) => {
      if (isCustomizing) return;
      raceStateRef.current.brake = active;
      setRaceBrake(active);
      syncRaceInputs();
    },
    [isCustomizing, syncRaceInputs]
  );

  const startDrag = (target: 'move' | 'shoot') => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isCustomizing) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
    const startPos = target === 'move' ? layout.movePos : layout.shootPos;
    dragRef.current = {
      target,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startXPct: startPos.xPct,
      startYPct: startPos.yPct,
    };
  };

  const moveDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!isCustomizing || !drag || drag.pointerId !== e.pointerId) return;
    e.preventDefault();
    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);
    const dxPct = ((e.clientX - drag.startClientX) / vw) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / vh) * 100;
    const nextPos: ControlPosition = {
      xPct: clamp(drag.startXPct + dxPct, 6, 94),
      yPct: clamp(drag.startYPct + dyPct, 12, 90),
    };
    updateLayout((prev) =>
      drag.target === 'move'
        ? { ...prev, movePos: nextPos }
        : { ...prev, shootPos: nextPos }
    );
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture errors
    }
    dragRef.current = null;
  };

  const handleResetLayout = useCallback(() => {
    const fresh: MobileControlLayout = {
      ...DEFAULT_LAYOUT,
      movePos: { ...DEFAULT_LAYOUT.movePos },
      shootPos: { ...DEFAULT_LAYOUT.shootPos },
    };
    setLayout(fresh);
    persistLayout(fresh);
  }, []);

  if ((!isTouchDevice && !forceShow && !isCustomizing) || mode === 'soccer') {
    return null;
  }

  const tokens = getStyleTokens(layout.style);
  const clampedReload = Math.max(0, Math.min(1, reloadPct));
  const isReloaded = clampedReload >= 0.999;
  const ringRadius = 38;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - clampedReload);

  const moveClusterStyle: CSSProperties = {
    position: 'fixed',
    left: `${layout.movePos.xPct}%`,
    top: `${layout.movePos.yPct}%`,
    transform: `translate(-50%, -50%) scale(${layout.moveScale})`,
    opacity: layout.opacity,
  };

  const shootClusterStyle: CSSProperties = {
    position: 'fixed',
    left: `${layout.shootPos.xPct}%`,
    top: `${layout.shootPos.yPct}%`,
    transform: `translate(-50%, -50%) scale(${layout.shootScale})`,
    opacity: layout.opacity,
  };

  const dragOutlineClass = isCustomizing
    ? 'ring-2 ring-dashed ring-amber-400 ring-offset-4 ring-offset-transparent rounded-3xl cursor-grab active:cursor-grabbing'
    : '';

  return (
    <div
      className={`fixed inset-0 pointer-events-none touch-none select-none ${
        isCustomizing ? 'z-[45]' : 'z-30'
      }`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Floating Customize Controls Panel */}
      {isCustomizing && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto touch-auto select-none fixed top-14 sm:top-16 left-1/2 -translate-x-1/2 w-[min(92vw,360px)] rounded-2xl border border-amber-500/45 bg-neutral-950/92 p-3 sm:p-3.5 text-stone-100 shadow-2xl backdrop-blur-md"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
            <div>
              <h2 className="text-xs sm:text-sm font-black tracking-wide text-amber-300 uppercase leading-tight">
                Customize Controls
              </h2>
              <p className="text-[11px] text-stone-400">
                Drag pad &amp; button anywhere on screen
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetLayout}
                className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-bold text-stone-300 hover:bg-white/10 hover:text-white active:scale-95 cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={onCloseCustomize}
                className="rounded-lg bg-amber-500 px-3 py-1 text-[11px] font-black text-stone-950 hover:bg-amber-400 active:scale-95 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>

          {/* Style selector pills */}
          <div className="mt-2.5">
            <span className="block text-[10px] font-bold tracking-wider text-stone-400 uppercase mb-1.5">
              Button Style
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {VALID_STYLES.map((styleId) => {
                const active = layout.style === styleId;
                return (
                  <button
                    key={styleId}
                    type="button"
                    onClick={() => updateLayout((prev) => ({ ...prev, style: styleId }))}
                    aria-pressed={active}
                    className={`rounded-lg py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-500 text-stone-950 shadow-sm'
                        : 'border border-white/15 bg-white/5 text-stone-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {STYLE_LABELS[styleId]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sliders */}
          <div className="mt-3 space-y-2">
            <label className="block">
              <div className="flex items-center justify-between text-[11px] font-semibold text-stone-300 mb-0.5">
                <span>Move Pad Size</span>
                <span className="font-mono font-bold text-amber-300 tabular-nums">
                  {Math.round(layout.moveScale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={70}
                max={150}
                step={5}
                value={Math.round(layout.moveScale * 100)}
                onChange={(e) => {
                  const pct = Number(e.target.value);
                  updateLayout((prev) => ({
                    ...prev,
                    moveScale: clamp(pct / 100, 0.7, 1.5),
                  }));
                }}
                className="w-full accent-amber-400 cursor-pointer touch-auto"
              />
            </label>

            <label className="block">
              <div className="flex items-center justify-between text-[11px] font-semibold text-stone-300 mb-0.5">
                <span>Shoot Button Size</span>
                <span className="font-mono font-bold text-amber-300 tabular-nums">
                  {Math.round(layout.shootScale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={70}
                max={150}
                step={5}
                value={Math.round(layout.shootScale * 100)}
                onChange={(e) => {
                  const pct = Number(e.target.value);
                  updateLayout((prev) => ({
                    ...prev,
                    shootScale: clamp(pct / 100, 0.7, 1.5),
                  }));
                }}
                className="w-full accent-amber-400 cursor-pointer touch-auto"
              />
            </label>

            <label className="block">
              <div className="flex items-center justify-between text-[11px] font-semibold text-stone-300 mb-0.5">
                <span>Opacity</span>
                <span className="font-mono font-bold text-amber-300 tabular-nums">
                  {Math.round(layout.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={35}
                max={100}
                step={5}
                value={Math.round(layout.opacity * 100)}
                onChange={(e) => {
                  const pct = Number(e.target.value);
                  updateLayout((prev) => ({
                    ...prev,
                    opacity: clamp(pct / 100, 0.35, 1.0),
                  }));
                }}
                className="w-full accent-amber-400 cursor-pointer touch-auto"
              />
            </label>
          </div>
        </div>
      )}

      {/* TANK MODE CONTROLS */}
      {mode === 'tank' && (
        <>
          {/* LEFT: Classic 4-button directional tank cross pad with multi-touch & diagonal slide */}
          <div
            style={moveClusterStyle}
            onPointerDown={isCustomizing ? startDrag('move') : undefined}
            onPointerMove={isCustomizing ? moveDrag : undefined}
            onPointerUp={isCustomizing ? endDrag : undefined}
            onPointerCancel={isCustomizing ? endDrag : undefined}
            onLostPointerCapture={isCustomizing ? endDrag : undefined}
            className={`pointer-events-auto touch-none select-none p-1.5 ${dragOutlineClass}`}
          >
            {isCustomizing && (
              <span className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-stone-950 uppercase shadow">
                Drag
              </span>
            )}

            <div
              ref={tankPadRef}
              role="group"
              aria-label="Tank Directional Pad"
              onPointerDown={handleTankPadPointerDown}
              onPointerMove={handleTankPadPointerMove}
              onPointerUp={handleTankPadPointerEnd}
              onPointerCancel={handleTankPadPointerEnd}
              onLostPointerCapture={handleTankPadPointerEnd}
              style={tokens.padBaseStyle}
              className={`relative grid grid-cols-3 grid-rows-3 gap-1.5 w-[166px] h-[166px] sm:w-[178px] sm:h-[178px] p-2 rounded-[2rem] touch-none select-none ${tokens.padBaseClass}`}
            >
              {/* Top-left corner diagonal roll indicator */}
              <div className="flex items-center justify-center pointer-events-none">
                <span
                  className={`h-1.5 w-1.5 rounded-full transition-transform ${
                    tankDir.forward && tankDir.left
                      ? 'scale-150 bg-amber-300'
                      : tokens.diagonalDotClass
                  }`}
                />
              </div>

              {/* TOP: Forward (▲) */}
              <div
                ref={tankForwardBtnRef}
                role="button"
                aria-label="Drive Forward"
                aria-pressed={tankDir.forward}
                style={
                  tankDir.forward
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`pointer-events-none flex items-center justify-center rounded-xl transition-transform duration-75 ${
                  tankDir.forward ? tokens.buttonPressedClass : tokens.buttonIdleClass
                }`}
              >
                <TankForwardIcon
                  color={tankDir.forward ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
              </div>

              {/* Top-right corner diagonal roll indicator */}
              <div className="flex items-center justify-center pointer-events-none">
                <span
                  className={`h-1.5 w-1.5 rounded-full transition-transform ${
                    tankDir.forward && tankDir.right
                      ? 'scale-150 bg-amber-300'
                      : tokens.diagonalDotClass
                  }`}
                />
              </div>

              {/* LEFT: Rotate Left (◄ / ↺) */}
              <div
                ref={tankLeftBtnRef}
                role="button"
                aria-label="Rotate Left"
                aria-pressed={tankDir.left}
                style={
                  tankDir.left
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`pointer-events-none flex items-center justify-center rounded-xl transition-transform duration-75 ${
                  tankDir.left ? tokens.buttonPressedClass : tokens.buttonIdleClass
                }`}
              >
                <TankRotateIcon
                  direction="left"
                  color={tankDir.left ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
              </div>

              {/* CENTER HUB */}
              <div className="flex items-center justify-center pointer-events-none">
                <div
                  className={`h-7 w-7 rounded-full flex items-center justify-center ${tokens.hubClass}`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full transition-colors"
                    style={{
                      backgroundColor:
                        tankDir.forward || tankDir.back || tankDir.left || tankDir.right
                          ? playerColor
                          : 'rgba(255,255,255,0.22)',
                    }}
                  />
                </div>
              </div>

              {/* RIGHT: Rotate Right (► / ↻) */}
              <div
                ref={tankRightBtnRef}
                role="button"
                aria-label="Rotate Right"
                aria-pressed={tankDir.right}
                style={
                  tankDir.right
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`pointer-events-none flex items-center justify-center rounded-xl transition-transform duration-75 ${
                  tankDir.right ? tokens.buttonPressedClass : tokens.buttonIdleClass
                }`}
              >
                <TankRotateIcon
                  direction="right"
                  color={tankDir.right ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
              </div>

              {/* Bottom-left corner diagonal roll indicator */}
              <div className="flex items-center justify-center pointer-events-none">
                <span
                  className={`h-1.5 w-1.5 rounded-full transition-transform ${
                    tankDir.back && tankDir.left
                      ? 'scale-150 bg-amber-300'
                      : tokens.diagonalDotClass
                  }`}
                />
              </div>

              {/* BOTTOM: Reverse (▼) */}
              <div
                ref={tankBackBtnRef}
                role="button"
                aria-label="Reverse"
                aria-pressed={tankDir.back}
                style={
                  tankDir.back
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`pointer-events-none flex items-center justify-center rounded-xl transition-transform duration-75 ${
                  tankDir.back ? tokens.buttonPressedClass : tokens.buttonIdleClass
                }`}
              >
                <TankReverseIcon
                  color={tankDir.back ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
              </div>

              {/* Bottom-right corner diagonal roll indicator */}
              <div className="flex items-center justify-center pointer-events-none">
                <span
                  className={`h-1.5 w-1.5 rounded-full transition-transform ${
                    tankDir.back && tankDir.right
                      ? 'scale-150 bg-amber-300'
                      : tokens.diagonalDotClass
                  }`}
                />
              </div>
            </div>
          </div>

          {/* RIGHT: Large tactile FIRE / SHOOT button with radial reload progress */}
          <div
            style={shootClusterStyle}
            onPointerDown={isCustomizing ? startDrag('shoot') : undefined}
            onPointerMove={isCustomizing ? moveDrag : undefined}
            onPointerUp={isCustomizing ? endDrag : undefined}
            onPointerCancel={isCustomizing ? endDrag : undefined}
            onLostPointerCapture={isCustomizing ? endDrag : undefined}
            className={`pointer-events-auto touch-none select-none p-1.5 ${dragOutlineClass}`}
          >
            {isCustomizing && (
              <span className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-stone-950 uppercase shadow">
                Drag
              </span>
            )}

            <TouchActionButton
              ariaLabel="Fire Cannon"
              pressed={tankFire}
              onPressChange={handleFireChange}
              disabled={isCustomizing}
              accentColor={playerColor}
              styleTokens={tokens}
              variant="shoot"
              shape="circle"
              className={`w-[88px] h-[88px] sm:w-[96px] sm:h-[96px] transition-opacity ${
                isReloaded ? 'opacity-100' : 'opacity-80'
              }`}
            >
              {/* Radial reload progress ring */}
              <svg
                viewBox="0 0 88 88"
                className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
                aria-hidden="true"
              >
                <circle
                  cx="44"
                  cy="44"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="5"
                />
                <circle
                  cx="44"
                  cy="44"
                  r={ringRadius}
                  fill="none"
                  stroke={isReloaded ? playerColor : '#FBBF24'}
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringDashOffset}
                />
              </svg>

              {!isReloaded && (
                <div
                  className="absolute inset-2.5 rounded-full bg-amber-400/15 pointer-events-none"
                  style={{
                    transform: `scale(${0.25 + clampedReload * 0.75})`,
                  }}
                />
              )}

              <CrosshairIcon
                color={
                  tankFire
                    ? tokens.iconPressedColor
                    : isReloaded
                      ? tokens.iconIdleColor
                      : '#FCD34D'
                }
              />
              <span
                className="mt-0.5 text-[10px] font-black tracking-wider leading-none uppercase"
                style={{
                  color: tankFire ? tokens.iconPressedColor : '#FFFFFF',
                }}
              >
                {isReloaded ? 'FIRE' : `${Math.round(clampedReload * 100)}%`}
              </span>
            </TouchActionButton>
          </div>
        </>
      )}

      {/* RACE MODE CONTROLS */}
      {mode === 'race' && (
        <>
          {/* LEFT: Steer Left / Steer Right pad with pointer-slide & multi-touch */}
          <div
            style={moveClusterStyle}
            onPointerDown={isCustomizing ? startDrag('move') : undefined}
            onPointerMove={isCustomizing ? moveDrag : undefined}
            onPointerUp={isCustomizing ? endDrag : undefined}
            onPointerCancel={isCustomizing ? endDrag : undefined}
            onLostPointerCapture={isCustomizing ? endDrag : undefined}
            className={`pointer-events-auto touch-none select-none p-1.5 ${dragOutlineClass}`}
          >
            {isCustomizing && (
              <span className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-stone-950 uppercase shadow">
                Drag
              </span>
            )}

            <div
              ref={racePadRef}
              role="group"
              aria-label="Steering Pad"
              onPointerDown={handleRacePadPointerDown}
              onPointerMove={handleRacePadPointerMove}
              onPointerUp={handleRacePadPointerEnd}
              onPointerCancel={handleRacePadPointerEnd}
              onLostPointerCapture={handleRacePadPointerEnd}
              style={tokens.padBaseStyle}
              className={`grid grid-cols-2 gap-2 w-[166px] h-[84px] sm:w-[178px] sm:h-[92px] p-2 rounded-2xl touch-none select-none ${tokens.padBaseClass}`}
            >
              <div
                role="button"
                aria-label="Steer Left"
                aria-pressed={raceSteer.left}
                style={
                  raceSteer.left
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`pointer-events-none flex items-center justify-center rounded-xl transition-transform duration-75 ${
                  raceSteer.left ? tokens.buttonPressedClass : tokens.buttonIdleClass
                }`}
              >
                <SteerArrowIcon
                  direction="left"
                  color={raceSteer.left ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
              </div>

              <div
                role="button"
                aria-label="Steer Right"
                aria-pressed={raceSteer.right}
                style={
                  raceSteer.right
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`pointer-events-none flex items-center justify-center rounded-xl transition-transform duration-75 ${
                  raceSteer.right ? tokens.buttonPressedClass : tokens.buttonIdleClass
                }`}
              >
                <SteerArrowIcon
                  direction="right"
                  color={raceSteer.right ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
              </div>
            </div>
          </div>

          {/* RIGHT: Nitro Boost + Brake cluster */}
          <div
            style={shootClusterStyle}
            onPointerDown={isCustomizing ? startDrag('shoot') : undefined}
            onPointerMove={isCustomizing ? moveDrag : undefined}
            onPointerUp={isCustomizing ? endDrag : undefined}
            onPointerCancel={isCustomizing ? endDrag : undefined}
            onLostPointerCapture={isCustomizing ? endDrag : undefined}
            className={`pointer-events-auto touch-none select-none flex flex-col items-center gap-2 p-1.5 ${dragOutlineClass}`}
          >
            {isCustomizing && (
              <span className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-stone-950 uppercase shadow">
                Drag
              </span>
            )}

            <TouchActionButton
              ariaLabel="Nitro Boost"
              pressed={raceBoost}
              onPressChange={handleRaceBoostChange}
              disabled={isCustomizing}
              accentColor="#38BDF8"
              styleTokens={tokens}
              variant="shoot"
              shape="circle"
              className="w-[82px] h-[82px] sm:w-[90px] sm:h-[90px]"
            >
              <BoostFlameIcon
                color={raceBoost ? tokens.iconPressedColor : '#38BDF8'}
              />
              <span
                className="mt-0.5 text-[10px] font-black tracking-wider uppercase leading-none"
                style={{ color: raceBoost ? tokens.iconPressedColor : '#BAE6FD' }}
              >
                BOOST
              </span>
            </TouchActionButton>

            <TouchActionButton
              ariaLabel="Brake"
              pressed={raceBrake}
              onPressChange={handleRaceBrakeChange}
              disabled={isCustomizing}
              accentColor="#F87171"
              styleTokens={tokens}
              variant="pad"
              shape="pill"
              className="w-[74px] h-[32px]"
            >
              <span
                className="text-[10px] font-black tracking-wider uppercase leading-none"
                style={{ color: raceBrake ? tokens.iconPressedColor : '#FCA5A5' }}
              >
                BRAKE
              </span>
            </TouchActionButton>
          </div>
        </>
      )}
    </div>
  );
}
