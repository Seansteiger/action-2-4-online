import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { type GameModeId, PLAYER_COLORS, type RoyaleGadgetKind, type TankEmoteId } from '@action24/shared';
import { inputManager } from './InputManager';
import { EmoteIcon, TANK_EMOTE_BY_ID, TANK_EMOTE_LIST } from './emoteMeta';
import {
  CONTROL_OPACITY_MAX,
  CONTROL_OPACITY_MIN,
  CONTROL_SCALE_MAX,
  CONTROL_SCALE_MIN,
  CONTROL_STYLE_LABELS,
  CONTROL_X_MAX,
  CONTROL_X_MIN,
  CONTROL_Y_MAX,
  CONTROL_Y_MIN,
  type ControlButtonStyle,
  type ControlGroupId,
  type ControlPosition,
  type MobileControlLayout,
  type QuickEmoteGroupId,
  VALID_CONTROL_STYLES,
  clampControlNumber,
  loadControlLayout,
  mirrorControlLayout,
  resetControlLayout,
  saveControlLayout,
  subscribeControlLayout,
} from './controlLayout';

export type {
  ControlButtonStyle,
  ControlGroupId,
  ControlPosition,
  MobileControlLayout,
  QuickEmoteGroupId,
} from './controlLayout';

export interface MobileControlsProps {
  mode: GameModeId;
  playerColor?: string;
  reloadPct?: number;
  forceShow?: boolean;
  isCustomizing?: boolean;
  previewMode?: boolean;
  paused?: boolean;
  fireDisabled?: boolean;
  activeGadget?: RoyaleGadgetKind | null;
  canEmote?: boolean;
  onTriggerEmote?: (emote: TankEmoteId) => void;
  onCloseCustomize?: () => void;
}

const EMOTE_COOLDOWN_MS = 1000;

function parseQuickEmoteGroup(group: ControlGroupId): TankEmoteId | null {
  if (group.startsWith('emote_')) {
    return group.slice(6) as TankEmoteId;
  }
  return null;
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
}

function getStyleTokens(style: ControlButtonStyle): StyleTokens {
  switch (style) {
    case 'classic':
      return {
        padBaseClass: 'border border-stone-500/35',
        padBaseStyle: {
          background: 'linear-gradient(180deg, rgba(38,35,32,0.94) 0%, rgba(30,27,24,0.96) 100%)',
          boxShadow:
            'inset 0 1px 0 rgba(255,255,255,0.10), inset 0 -2px 6px rgba(0,0,0,0.45), 0 8px 20px rgba(0,0,0,0.46)',
        },
        buttonIdleClass: 'border border-stone-500/30',
        buttonIdleStyle: {
          background: 'linear-gradient(180deg, #332E2A 0%, #24211E 100%)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.11), 0 2px 5px rgba(0,0,0,0.4)',
        },
        buttonPressedClass: 'translate-y-[1px] scale-[0.96]',
        getButtonPressedStyle: (accentColor) => ({
          background: 'linear-gradient(180deg, #211E1B 0%, #191614 100%)',
          borderColor: accentColor || '#D97706',
          boxShadow: 'inset 0 2px 5px rgba(0,0,0,0.68)',
        }),
        shootIdleClass: 'border-2 border-[#D97706]/65',
        shootIdleStyle: {
          background: 'radial-gradient(circle at 34% 28%, #38322C 0%, #25211D 72%, #1C1916 100%)',
          boxShadow:
            'inset 0 1px 0 rgba(255,255,255,0.12), inset 0 -3px 8px rgba(0,0,0,0.5), 0 8px 20px rgba(0,0,0,0.48)',
        },
        shootPressedClass: 'scale-[0.96]',
        getShootPressedStyle: (accentColor) => ({
          background: 'radial-gradient(circle at 50% 50%, #27221D 0%, #171412 100%)',
          borderColor: accentColor || '#D97706',
          boxShadow: 'inset 0 3px 8px rgba(0,0,0,0.72)',
        }),
        iconIdleColor: '#E7E5E4',
        iconPressedColor: '#FDE68A',
      };

    case 'glass':
      return {
        padBaseClass:
          'bg-stone-950/40 border border-white/25 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_6px_18px_rgba(0,0,0,0.28)]',
        buttonIdleClass:
          'bg-white/10 border border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]',
        buttonPressedClass: 'scale-[0.96] bg-white/24 border-white/75',
        getButtonPressedStyle: (accentColor) => ({
          borderColor: accentColor,
          boxShadow: 'inset 0 1px 4px rgba(0,0,0,0.28)',
        }),
        shootIdleClass:
          'bg-stone-950/40 border-2 border-white/30 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_6px_18px_rgba(0,0,0,0.3)]',
        shootPressedClass: 'scale-[0.96] bg-white/24',
        getShootPressedStyle: (accentColor) => ({
          borderColor: accentColor,
          boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.35)',
        }),
        iconIdleColor: 'rgba(255,255,255,0.92)',
        iconPressedColor: '#FFFFFF',
      };

    case 'contrast':
      return {
        padBaseClass:
          'bg-[#141312]/95 border-2 border-stone-200/80 shadow-[0_6px_18px_rgba(0,0,0,0.55)]',
        buttonIdleClass: 'bg-[#1D1B19] border-2 border-amber-400',
        buttonPressedClass: 'scale-[0.96] bg-amber-400 border-stone-100',
        getButtonPressedStyle: () => ({
          boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.25)',
        }),
        shootIdleClass:
          'bg-[#181514] border-[3px] border-red-500 shadow-[0_6px_18px_rgba(0,0,0,0.55)]',
        shootPressedClass: 'scale-[0.96] bg-red-600 border-stone-100',
        getShootPressedStyle: () => ({
          boxShadow: 'inset 0 2px 5px rgba(0,0,0,0.35)',
        }),
        iconIdleColor: '#F5F5F4',
        iconPressedColor: '#141312',
      };

    case 'minimal':
      return {
        padBaseClass: 'bg-stone-950/20 border border-white/30',
        buttonIdleClass: 'bg-stone-950/20 border border-white/40',
        buttonPressedClass: 'scale-[0.96] bg-white/20 border-white/85',
        getButtonPressedStyle: (accentColor) => ({
          borderColor: accentColor,
        }),
        shootIdleClass: 'bg-stone-950/20 border-2 border-white/45',
        shootPressedClass: 'scale-[0.96] bg-white/22 border-white/90',
        getShootPressedStyle: (accentColor) => ({
          borderColor: accentColor,
        }),
        iconIdleColor: 'rgba(255,255,255,0.88)',
        iconPressedColor: '#FFFFFF',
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
    shape === 'circle' ? 'rounded-full' : shape === 'pill' ? 'rounded-full' : 'rounded-xl';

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
      className={`relative flex flex-col items-center justify-center touch-none select-none transition-[transform,background-color,border-color] duration-100 ease-out active:scale-[0.98] ${radiusClass} ${
        pressed ? activeClass : baseClass
      } ${disabled ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer'} ${className}`}
    >
      {children}
    </button>
  );
}

function TankForwardIcon({ color }: { color: string }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      className="w-7 h-7 -translate-y-[1px]"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 5L19 16.5H5L12 5Z"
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
    <svg
      viewBox="0 0 24 24"
      className="w-7 h-7 translate-y-[1px]"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 19L5 7.5H19L12 19Z"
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
      className={`w-7 h-7 ${
        direction === 'right' ? '-scale-x-100 translate-x-[0.5px]' : '-translate-x-[0.5px]'
      }`}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4.5 12.5L11.5 7V18L4.5 12.5Z"
        fill={color}
        stroke={color}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M11.5 12.5H17C20.3 12.5 23 15.2 23 18.5C23 20.4 22.1 22.1 20.7 23.2"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CrosshairIcon({ color }: { color: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="w-8 h-8" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="6.5" stroke={color} strokeWidth="2.1" />
      <circle cx="12" cy="12" r="1.6" fill={color} />
      <path
        d="M12 2.5V5.8M12 18.2V21.5M2.5 12H5.8M18.2 12H21.5"
        stroke={color}
        strokeWidth="2.1"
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
      className={`w-8 h-8 ${
        direction === 'right' ? '-scale-x-100 translate-x-[0.5px]' : '-translate-x-[0.5px]'
      }`}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M16.5 6.5L8 14L16.5 21.5"
        stroke={color}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M9.5 14H21" stroke={color} strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function EmoteMenuIcon({ color }: { color: string }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="w-5 h-5"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8" />
      <line x1="9" x2="9.01" y1="9.5" y2="9.5" strokeWidth="2.4" />
      <line x1="15" x2="15.01" y1="9.5" y2="9.5" strokeWidth="2.4" />
    </svg>
  );
}

function PreviewTankSilhouette({ color }: { color: string }): JSX.Element {
  return (
    <svg
      viewBox="0 0 120 84"
      className="w-28 h-20 opacity-45"
      fill="none"
      aria-hidden="true"
    >
      {/* Left & right tracks */}
      <rect x="18" y="14" width="66" height="14" rx="4" fill="#2B2723" stroke="#57534E" strokeWidth="1.5" />
      <rect x="18" y="56" width="66" height="14" rx="4" fill="#2B2723" stroke="#57534E" strokeWidth="1.5" />
      {/* Hull */}
      <rect
        x="22"
        y="22"
        width="58"
        height="40"
        rx="8"
        fill={color}
        fillOpacity="0.45"
        stroke="#D6D3D1"
        strokeOpacity="0.45"
        strokeWidth="1.5"
      />
      {/* Cannon barrel */}
      <rect x="64" y="38" width="44" height="8" rx="3" fill="#44403C" stroke="#A8A29E" strokeOpacity="0.5" strokeWidth="1.4" />
      {/* Turret dome */}
      <circle cx="51" cy="42" r="14" fill="#292524" stroke="#E7E5E4" strokeOpacity="0.45" strokeWidth="1.5" />
      <circle cx="51" cy="42" r="5" fill={color} fillOpacity="0.7" />
    </svg>
  );
}

interface HorizontalPairState {
  left: boolean;
  right: boolean;
}

interface VerticalPairState {
  forward: boolean;
  back: boolean;
}

function hitTestHorizontalPair(
  clientX: number,
  padRect: DOMRect,
  leftRect: DOMRect | null,
  rightRect: DOMRect | null
): HorizontalPairState {
  if (leftRect && clientX <= leftRect.right) {
    return { left: true, right: false };
  }
  if (rightRect && clientX >= rightRect.left) {
    return { left: false, right: true };
  }
  const midX = padRect.left + padRect.width / 2;
  const deadzone = Math.min(3, padRect.width * 0.02);
  if (clientX < midX - deadzone) return { left: true, right: false };
  if (clientX > midX + deadzone) return { left: false, right: true };
  return clientX <= midX ? { left: true, right: false } : { left: false, right: true };
}

function hitTestVerticalPair(
  clientY: number,
  padRect: DOMRect,
  forwardRect: DOMRect | null,
  backRect: DOMRect | null
): VerticalPairState {
  if (forwardRect && clientY <= forwardRect.bottom) {
    return { forward: true, back: false };
  }
  if (backRect && clientY >= backRect.top) {
    return { forward: false, back: true };
  }
  const midY = padRect.top + padRect.height / 2;
  const deadzone = Math.min(3, padRect.height * 0.02);
  if (clientY < midY - deadzone) return { forward: true, back: false };
  if (clientY > midY + deadzone) return { forward: false, back: true };
  return clientY <= midY ? { forward: true, back: false } : { forward: false, back: true };
}

export function MobileControls({
  mode,
  playerColor = PLAYER_COLORS[0],
  reloadPct = 1,
  forceShow = false,
  isCustomizing = false,
  previewMode = false,
  paused = false,
  fireDisabled = false,
  activeGadget = null,
  canEmote = false,
  onTriggerEmote,
  onCloseCustomize,
}: MobileControlsProps): JSX.Element | null {
  const safeAreaContainerRef = useRef<HTMLDivElement | null>(null);
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(detectTouchDevice);
  const [layout, setLayout] = useState<MobileControlLayout>(loadControlLayout);
  const [activeGroup, setActiveGroup] = useState<ControlGroupId>('rotate');

  // Emote menu & quick-tap celebration state
  const [emoteOpen, setEmoteOpen] = useState<boolean>(false);
  const [emoteCooldownProgress, setEmoteCooldownProgress] = useState<number>(1);
  const [pressedQuickEmote, setPressedQuickEmote] = useState<TankEmoteId | null>(null);
  const lastEmoteAtRef = useRef<number>(0);
  const emoteCooldownRafRef = useRef<number | null>(null);
  const emotePressTimerRef = useRef<number | null>(null);
  const emoteMenuClusterRef = useRef<HTMLDivElement | null>(null);

  // Tank split-hand active state
  const [rotateDir, setRotateDir] = useState<HorizontalPairState>({ left: false, right: false });
  const [driveDir, setDriveDir] = useState<VerticalPairState>({ forward: false, back: false });
  const [tankFire, setTankFire] = useState<boolean>(false);
  const [gadgetPressed, setGadgetPressed] = useState<boolean>(false);

  // Race active state
  const [raceSteer, setRaceSteer] = useState<HorizontalPairState>({ left: false, right: false });
  const [raceBoost, setRaceBoost] = useState<boolean>(false);
  const [raceBrake, setRaceBrake] = useState<boolean>(false);
  const raceStateRef = useRef({ left: false, right: false, boost: false, brake: false });

  // Independent multi-touch pointer maps per cluster (zero shared pointer state)
  const rotatePadRef = useRef<HTMLDivElement | null>(null);
  const rotateLeftBtnRef = useRef<HTMLDivElement | null>(null);
  const rotateRightBtnRef = useRef<HTMLDivElement | null>(null);
  const rotatePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());

  const drivePadRef = useRef<HTMLDivElement | null>(null);
  const driveForwardBtnRef = useRef<HTMLDivElement | null>(null);
  const driveBackBtnRef = useRef<HTMLDivElement | null>(null);
  const drivePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());

  const racePadRef = useRef<HTMLDivElement | null>(null);
  const raceLeftBtnRef = useRef<HTMLDivElement | null>(null);
  const raceRightBtnRef = useRef<HTMLDivElement | null>(null);
  const racePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());

  // Drag-to-move state during customization / preview
  const dragRef = useRef<{
    target: ControlGroupId;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startXPct: number;
    startYPct: number;
  } | null>(null);

  const customizing = isCustomizing || previewMode;
  const showDrivingClusters =
    (isTouchDevice || forceShow || customizing) && (previewMode || mode !== 'soccer');
  const showTankClusters = showDrivingClusters && (previewMode || mode === 'tank' || mode === 'royale');
  const showRaceClusters = showDrivingClusters && !previewMode && mode === 'race';
  const showEmoteClusters =
    (mode === 'tank' || mode === 'royale') &&
    (customizing ||
      (Boolean(canEmote) && (layout.showEmoteMenuButton || layout.quickEmotes.length > 0)));
  const showEmoteCustomizer = customizing && mode === 'tank';

  useEffect(() => {
    setIsTouchDevice(detectTouchDevice());
  }, []);

  useEffect(() => {
    return subscribeControlLayout((nextLayout) => {
      setLayout(nextLayout);
    });
  }, []);

  // Ensure activeGroup stays valid across modes and toggled emote buttons
  useEffect(() => {
    if (showRaceClusters && activeGroup === 'drive') {
      setActiveGroup('rotate');
      return;
    }
    const quickId = parseQuickEmoteGroup(activeGroup);
    if (mode !== 'tank' && (activeGroup === 'emote' || quickId !== null)) {
      setActiveGroup('rotate');
      return;
    }
    if (activeGroup === 'emote' && !layout.showEmoteMenuButton) {
      setActiveGroup('rotate');
      return;
    }
    if (quickId !== null && !layout.quickEmotes.includes(quickId)) {
      setActiveGroup('rotate');
    }
  }, [showRaceClusters, mode, activeGroup, layout.showEmoteMenuButton, layout.quickEmotes]);

  // Close emote popover automatically on mode change, pause, customize, or !canEmote
  useEffect(() => {
    if (customizing || paused || !canEmote || mode !== 'tank' || !layout.showEmoteMenuButton) {
      setEmoteOpen(false);
    }
  }, [customizing, paused, canEmote, mode, layout.showEmoteMenuButton]);

  // Close emote popover on outside pointerdown (ignoring touches inside other MobileControls clusters) or Escape
  useEffect(() => {
    if (!emoteOpen) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.('[data-mobile-control-cluster="true"]')) {
        return;
      }
      if (
        emoteMenuClusterRef.current &&
        !emoteMenuClusterRef.current.contains(target)
      ) {
        setEmoteOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEmoteOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsidePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handleOutsidePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [emoteOpen]);

  // Clean up emote cooldown rAF & press feedback timer on unmount
  useEffect(() => {
    return () => {
      if (emoteCooldownRafRef.current !== null) {
        window.cancelAnimationFrame(emoteCooldownRafRef.current);
      }
      if (emotePressTimerRef.current !== null) {
        window.clearTimeout(emotePressTimerRef.current);
      }
    };
  }, []);

  const triggerEmote = useCallback(
    (emoteId: TankEmoteId): boolean => {
      if (customizing || paused || !canEmote || !onTriggerEmote) return false;
      const now = performance.now();
      if (now - lastEmoteAtRef.current < EMOTE_COOLDOWN_MS) {
        return false;
      }
      lastEmoteAtRef.current = now;
      setEmoteCooldownProgress(0);
      setPressedQuickEmote(emoteId);
      onTriggerEmote(emoteId);

      if (emotePressTimerRef.current !== null) {
        window.clearTimeout(emotePressTimerRef.current);
      }
      emotePressTimerRef.current = window.setTimeout(() => {
        emotePressTimerRef.current = null;
        setPressedQuickEmote(null);
      }, 180);

      if (emoteCooldownRafRef.current !== null) {
        window.cancelAnimationFrame(emoteCooldownRafRef.current);
      }
      const tickCooldown = () => {
        const elapsed = performance.now() - lastEmoteAtRef.current;
        const progress = Math.min(1, elapsed / EMOTE_COOLDOWN_MS);
        setEmoteCooldownProgress(progress);
        if (progress < 1) {
          emoteCooldownRafRef.current = window.requestAnimationFrame(tickCooldown);
        } else {
          emoteCooldownRafRef.current = null;
        }
      };
      emoteCooldownRafRef.current = window.requestAnimationFrame(tickCooldown);
      return true;
    },
    [customizing, paused, canEmote, onTriggerEmote]
  );

  const updateLayout = useCallback(
    (updater: (prev: MobileControlLayout) => MobileControlLayout) => {
      setLayout((prev) => {
        const next = updater(prev);
        saveControlLayout(next);
        return next;
      });
    },
    []
  );

  const clearAllInputs = useCallback(() => {
    rotatePointersRef.current.clear();
    drivePointersRef.current.clear();
    racePointersRef.current.clear();

    setRotateDir({ left: false, right: false });
    setDriveDir({ forward: false, back: false });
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
    inputManager.setVirtualGadget(false);
  }, []);

  useEffect(() => {
    clearAllInputs();
  }, [mode, customizing, paused, clearAllInputs]);

  useEffect(() => {
    if (!activeGadget || customizing || paused) {
      setGadgetPressed(false);
      inputManager.setVirtualGadget(false);
    }
  }, [activeGadget, customizing, paused]);

  useEffect(() => {
    if (!fireDisabled) return;
    setTankFire(false);
    inputManager.setVirtualAction(false);
  }, [fireDisabled]);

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

  useEffect(() => {
    if (!customizing || !onCloseCustomize) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseCustomize();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [customizing, onCloseCustomize]);

  // --- Tank Rotate Cluster Handlers ---
  const recomputeRotate = useCallback(() => {
    const padEl = rotatePadRef.current;
    if (customizing || !padEl || rotatePointersRef.current.size === 0) {
      setRotateDir({ left: false, right: false });
      if (!customizing) {
        inputManager.setTankTurn(0);
      }
      return;
    }

    const padRect = padEl.getBoundingClientRect();
    const leftRect = rotateLeftBtnRef.current?.getBoundingClientRect() ?? null;
    const rightRect = rotateRightBtnRef.current?.getBoundingClientRect() ?? null;

    let left = false;
    let right = false;
    for (const pt of rotatePointersRef.current.values()) {
      const hit = hitTestHorizontalPair(pt.x, padRect, leftRect, rightRect);
      if (hit.left) left = true;
      if (hit.right) right = true;
    }

    setRotateDir({ left, right });
    inputManager.setTankTurn((right ? 1 : 0) - (left ? 1 : 0));
  }, [customizing]);

  const handleRotatePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (customizing || paused) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
    rotatePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    recomputeRotate();
  };

  const handleRotatePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (customizing || !rotatePointersRef.current.has(e.pointerId)) return;
    e.preventDefault();
    rotatePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    recomputeRotate();
  };

  const handleRotatePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!rotatePointersRef.current.has(e.pointerId)) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture errors
    }
    rotatePointersRef.current.delete(e.pointerId);
    recomputeRotate();
  };

  // --- Tank Drive Cluster Handlers ---
  const recomputeDrive = useCallback(() => {
    const padEl = drivePadRef.current;
    if (customizing || !padEl || drivePointersRef.current.size === 0) {
      setDriveDir({ forward: false, back: false });
      if (!customizing) {
        inputManager.setTankThrottle(0);
      }
      return;
    }

    const padRect = padEl.getBoundingClientRect();
    const forwardRect = driveForwardBtnRef.current?.getBoundingClientRect() ?? null;
    const backRect = driveBackBtnRef.current?.getBoundingClientRect() ?? null;

    let forward = false;
    let back = false;
    for (const pt of drivePointersRef.current.values()) {
      const hit = hitTestVerticalPair(pt.y, padRect, forwardRect, backRect);
      if (hit.forward) forward = true;
      if (hit.back) back = true;
    }

    setDriveDir({ forward, back });
    inputManager.setTankThrottle((forward ? 1 : 0) - (back ? 1 : 0));
  }, [customizing]);

  const handleDrivePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (customizing || paused) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
    drivePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    recomputeDrive();
  };

  const handleDrivePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (customizing || !drivePointersRef.current.has(e.pointerId)) return;
    e.preventDefault();
    drivePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    recomputeDrive();
  };

  const handleDrivePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drivePointersRef.current.has(e.pointerId)) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture errors
    }
    drivePointersRef.current.delete(e.pointerId);
    recomputeDrive();
  };

  // --- Race Mode Handlers ---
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
    if (customizing || !padEl || racePointersRef.current.size === 0) {
      raceStateRef.current.left = false;
      raceStateRef.current.right = false;
      setRaceSteer({ left: false, right: false });
      if (!customizing) {
        syncRaceInputs();
      }
      return;
    }

    const padRect = padEl.getBoundingClientRect();
    const leftRect = raceLeftBtnRef.current?.getBoundingClientRect() ?? null;
    const rightRect = raceRightBtnRef.current?.getBoundingClientRect() ?? null;

    let left = false;
    let right = false;
    for (const pt of racePointersRef.current.values()) {
      const hit = hitTestHorizontalPair(pt.x, padRect, leftRect, rightRect);
      if (hit.left) left = true;
      if (hit.right) right = true;
    }

    raceStateRef.current.left = left;
    raceStateRef.current.right = right;
    setRaceSteer({ left, right });
    syncRaceInputs();
  }, [customizing, syncRaceInputs]);

  const handleRacePadPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (customizing || paused) return;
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
    if (customizing || !racePointersRef.current.has(e.pointerId)) return;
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

  // --- Action Button Callbacks ---
  const handleFireChange = useCallback(
    (active: boolean) => {
      if (active && (customizing || paused || fireDisabled)) return;
      setTankFire(active);
      inputManager.setVirtualAction(active);
    },
    [customizing, paused, fireDisabled]
  );

  const handleGadgetChange = useCallback(
    (active: boolean) => {
      if (active && (!activeGadget || customizing || paused)) return;
      setGadgetPressed(active);
      inputManager.setVirtualGadget(active);
    },
    [activeGadget, customizing, paused]
  );

  const handleRaceBoostChange = useCallback(
    (active: boolean) => {
      if (customizing || paused) return;
      raceStateRef.current.boost = active;
      setRaceBoost(active);
      syncRaceInputs();
    },
    [customizing, paused, syncRaceInputs]
  );

  const handleRaceBrakeChange = useCallback(
    (active: boolean) => {
      if (customizing || paused) return;
      raceStateRef.current.brake = active;
      setRaceBrake(active);
      syncRaceInputs();
    },
    [customizing, paused, syncRaceInputs]
  );

  // --- Customization Drag-to-Move ---
  const getGroupPosition = (current: MobileControlLayout, target: ControlGroupId): ControlPosition => {
    if (target === 'rotate') return current.rotatePos;
    if (target === 'drive') return current.drivePos;
    if (target === 'shoot') return current.shootPos;
    if (target === 'emote') return current.emotePos;
    const quickId = parseQuickEmoteGroup(target);
    if (quickId) return current.quickEmotePositions[quickId];
    return current.rotatePos;
  };

  const startDrag = (target: ControlGroupId) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!customizing) return;
    e.preventDefault();
    e.stopPropagation();
    setActiveGroup(target);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
    const startPos = getGroupPosition(layout, target);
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
    if (!customizing || !drag || drag.pointerId !== e.pointerId) return;
    e.preventDefault();
    const bounds = safeAreaContainerRef.current?.getBoundingClientRect();
    const vw = Math.max(1, bounds?.width ?? window.innerWidth);
    const vh = Math.max(1, bounds?.height ?? window.innerHeight);
    const dxPct = ((e.clientX - drag.startClientX) / vw) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / vh) * 100;
    const nextPos: ControlPosition = {
      xPct: clampControlNumber(drag.startXPct + dxPct, CONTROL_X_MIN, CONTROL_X_MAX),
      yPct: clampControlNumber(drag.startYPct + dyPct, CONTROL_Y_MIN, CONTROL_Y_MAX),
    };
    updateLayout((prev) => {
      if (drag.target === 'rotate') return { ...prev, rotatePos: nextPos };
      if (drag.target === 'drive') return { ...prev, drivePos: nextPos };
      if (drag.target === 'shoot') return { ...prev, shootPos: nextPos };
      if (drag.target === 'emote') return { ...prev, emotePos: nextPos };
      const quickId = parseQuickEmoteGroup(drag.target);
      if (quickId) {
        return {
          ...prev,
          quickEmotePositions: {
            ...prev.quickEmotePositions,
            [quickId]: nextPos,
          },
        };
      }
      return prev;
    });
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
    const fresh = resetControlLayout();
    setLayout(fresh);
  }, []);

  const handleSwapSides = useCallback(() => {
    updateLayout((prev) => mirrorControlLayout(prev));
  }, [updateLayout]);

  if (!showDrivingClusters && !showEmoteClusters) {
    return null;
  }

  const tokens = getStyleTokens(layout.style);
  const clampedReload = Math.max(0, Math.min(1, reloadPct));
  const isReloaded = clampedReload >= 0.999;
  const ringRadius = 38;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - clampedReload);

  const isEmoteCoolingDown = emoteCooldownProgress < 0.999;
  const quickRingRadius = 26;
  const quickRingCircumference = 2 * Math.PI * quickRingRadius;
  const quickRingDashOffset = quickRingCircumference * (1 - emoteCooldownProgress);

  const rotateClusterStyle: CSSProperties = {
    position: 'absolute',
    left: `${layout.rotatePos.xPct}%`,
    top: `${layout.rotatePos.yPct}%`,
    transform: `translate(-50%, -50%) scale(${layout.rotateScale})`,
    opacity: layout.opacity,
  };

  const driveClusterStyle: CSSProperties = {
    position: 'absolute',
    left: `${layout.drivePos.xPct}%`,
    top: `${layout.drivePos.yPct}%`,
    transform: `translate(-50%, -50%) scale(${layout.driveScale})`,
    opacity: layout.opacity,
  };

  const shootClusterStyle: CSSProperties = {
    position: 'absolute',
    left: `${layout.shootPos.xPct}%`,
    top: `${layout.shootPos.yPct}%`,
    transform: `translate(-50%, -50%) scale(${layout.shootScale})`,
    opacity: layout.opacity,
  };

  const emoteClusterStyle: CSSProperties = {
    position: 'absolute',
    left: `${layout.emotePos.xPct}%`,
    top: `${layout.emotePos.yPct}%`,
    transform: `translate(-50%, -50%) scale(${layout.emoteScale})`,
    opacity: layout.opacity,
  };

  const getDragRingClass = (group: ControlGroupId, isRound = false): string => {
    if (!customizing) return '';
    const radius = isRound ? 'rounded-full' : 'rounded-[24px]';
    const ring =
      activeGroup === group
        ? 'ring-2 ring-dashed ring-amber-400 ring-offset-2 ring-offset-transparent'
        : 'ring-1 ring-dashed ring-white/30 ring-offset-2 ring-offset-transparent';
    return `${ring} ${radius} cursor-grab active:cursor-grabbing`;
  };

  const renderGroupBadge = (group: ControlGroupId, label: string) => {
    if (!customizing) return null;
    const isActive = activeGroup === group;
    return (
      <span
        className={`pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide shadow-sm ${
          isActive
            ? 'bg-amber-500 text-stone-950'
            : 'bg-stone-900/90 text-stone-200 border border-white/15'
        }`}
      >
        {label}
      </span>
    );
  };

  const activeQuickId = parseQuickEmoteGroup(activeGroup);

  const activeScale =
    activeGroup === 'rotate'
      ? layout.rotateScale
      : activeGroup === 'drive'
        ? layout.driveScale
        : activeGroup === 'shoot'
          ? layout.shootScale
          : activeGroup === 'emote'
            ? layout.emoteScale
            : activeQuickId
              ? layout.quickEmoteScales[activeQuickId]
              : layout.rotateScale;

  const activeLabel =
    showRaceClusters && activeGroup === 'rotate'
      ? 'Steer'
      : showRaceClusters && activeGroup === 'shoot'
        ? 'Boost'
        : activeGroup === 'rotate'
          ? 'Rotate'
          : activeGroup === 'drive'
            ? 'Drive'
            : activeGroup === 'shoot'
              ? 'Shoot'
              : activeGroup === 'emote'
                ? 'Emote'
                : activeQuickId
                  ? TANK_EMOTE_BY_ID[activeQuickId].shortLabel
                  : 'Rotate';

  const clusterPills: Array<{ id: ControlGroupId; label: string }> = showRaceClusters
    ? [
        { id: 'rotate', label: 'Steer' },
        { id: 'shoot', label: 'Boost' },
      ]
    : [
        { id: 'rotate', label: 'Rotate' },
        { id: 'drive', label: 'Drive' },
        { id: 'shoot', label: 'Shoot' },
        ...(showEmoteCustomizer && layout.showEmoteMenuButton
          ? [{ id: 'emote' as ControlGroupId, label: 'Emote' }]
          : []),
        ...(showEmoteCustomizer
          ? layout.quickEmotes.map((emoteId) => ({
              id: `emote_${emoteId}` as ControlGroupId,
              label: TANK_EMOTE_BY_ID[emoteId].shortLabel,
            }))
          : []),
      ];

  const isMirrored = layout.rotatePos.xPct > 50;

  return (
    <div
      ref={safeAreaContainerRef}
      style={{
        top: 'env(safe-area-inset-top, 0px)',
        right: 'env(safe-area-inset-right, 0px)',
        bottom: 'env(safe-area-inset-bottom, 0px)',
        left: 'env(safe-area-inset-left, 0px)',
      }}
      className={`fixed touch-none select-none ${
        previewMode ? 'z-50 pointer-events-auto' : isCustomizing ? 'z-[45] pointer-events-none' : 'z-30 pointer-events-none'
      }`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Pre-game Interactive Preview Backdrop */}
      {previewMode && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            backgroundColor: '#1A1815',
            backgroundImage:
              'linear-gradient(to right, rgba(214,211,209,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(214,211,209,0.05) 1px, transparent 1px), radial-gradient(circle at 50% 56%, rgba(46,41,35,0.55) 0%, rgba(18,16,14,0.85) 75%)',
            backgroundSize: '44px 44px, 44px 44px, 100% 100%',
          }}
        >
          {/* Decorative center tank silhouette for spatial reference */}
          <div className="absolute inset-0 flex items-center justify-center pt-12">
            <PreviewTankSilhouette color={playerColor} />
          </div>
        </div>
      )}

      {/* Compact Top Floating Customization Bar */}
      {customizing && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ top: 'max(0.5rem, env(safe-area-inset-top))' }}
          className="pointer-events-auto touch-auto select-none fixed left-1/2 -translate-x-1/2 w-[min(95vw,480px)] max-h-[48dvh] overflow-y-auto rounded-[18px] border border-stone-500/35 bg-[#181614]/94 p-2 text-stone-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_10px_28px_rgba(0,0,0,0.5)] backdrop-blur-md"
        >
          {/* Row 1: Title + Actions */}
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
            <h2 className="text-xs sm:text-sm font-bold text-stone-100 tracking-tight leading-none">
              Controls{showEmoteCustomizer ? ' & Emotes' : ''}
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleSwapSides}
                aria-pressed={isMirrored}
                className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition-[transform,background-color,border-color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                  isMirrored
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-white/15 bg-white/5 text-stone-200 hover:bg-white/10'
                }`}
              >
                Swap Sides
              </button>
              <button
                type="button"
                onClick={handleResetLayout}
                className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-semibold text-stone-300 transition-[transform,background-color] duration-150 ease-out hover:bg-white/10 hover:text-white active:scale-[0.98] cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={onCloseCustomize}
                className="rounded-lg bg-amber-500 px-3 py-1 text-[11px] font-bold text-stone-950 transition-[transform,background-color] duration-150 ease-out hover:bg-amber-400 active:scale-[0.98] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>

          {/* Row 2: Style Pills & Target Cluster Selector */}
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
            <div
              role="group"
              aria-label="Control Style"
              className="flex flex-1 min-w-[200px] items-center gap-0.5 rounded-[10px] border border-white/10 bg-stone-950/60 p-1"
            >
              {VALID_CONTROL_STYLES.map((styleId) => {
                const active = layout.style === styleId;
                return (
                  <button
                    key={styleId}
                    type="button"
                    onClick={() => updateLayout((prev) => ({ ...prev, style: styleId }))}
                    aria-pressed={active}
                    className={`flex-1 rounded-[6px] py-1 text-[11px] font-semibold transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                      active
                        ? 'bg-stone-100 text-stone-950'
                        : 'text-stone-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {CONTROL_STYLE_LABELS[styleId]}
                  </button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label="Selected Control"
              className="flex flex-wrap items-center gap-0.5 rounded-[10px] border border-white/10 bg-stone-950/60 p-1"
            >
              {clusterPills.map((pill) => {
                const active = activeGroup === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setActiveGroup(pill.id)}
                    aria-pressed={active}
                    className={`rounded-[6px] px-2 py-1 text-[11px] font-semibold transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                      active
                        ? 'bg-amber-500 text-stone-950'
                        : 'text-stone-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 3: Size (for selected cluster) + Opacity */}
          <div className="mt-1.5 grid grid-cols-2 gap-3">
            <label className="block">
              <div className="flex items-center justify-between text-[11px] font-medium text-stone-300">
                <span>{activeLabel} Size</span>
                <span className="font-mono font-semibold text-amber-300 tabular-nums">
                  {Math.round(activeScale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={Math.round(CONTROL_SCALE_MIN * 100)}
                max={Math.round(CONTROL_SCALE_MAX * 100)}
                step={5}
                value={Math.round(activeScale * 100)}
                onChange={(e) => {
                  const nextScale = clampControlNumber(
                    Number(e.target.value) / 100,
                    CONTROL_SCALE_MIN,
                    CONTROL_SCALE_MAX
                  );
                  updateLayout((prev) => {
                    if (activeGroup === 'rotate') return { ...prev, rotateScale: nextScale };
                    if (activeGroup === 'drive') return { ...prev, driveScale: nextScale };
                    if (activeGroup === 'shoot') return { ...prev, shootScale: nextScale };
                    if (activeGroup === 'emote') return { ...prev, emoteScale: nextScale };
                    const quickId = parseQuickEmoteGroup(activeGroup);
                    if (quickId) {
                      return {
                        ...prev,
                        quickEmoteScales: {
                          ...prev.quickEmoteScales,
                          [quickId]: nextScale,
                        },
                      };
                    }
                    return prev;
                  });
                }}
                className="h-4 w-full accent-amber-500 cursor-pointer touch-auto"
              />
            </label>

            <label className="block">
              <div className="flex items-center justify-between text-[11px] font-medium text-stone-300">
                <span>Opacity</span>
                <span className="font-mono font-semibold text-amber-300 tabular-nums">
                  {Math.round(layout.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={Math.round(CONTROL_OPACITY_MIN * 100)}
                max={Math.round(CONTROL_OPACITY_MAX * 100)}
                step={5}
                value={Math.round(layout.opacity * 100)}
                onChange={(e) => {
                  const nextOpacity = clampControlNumber(
                    Number(e.target.value) / 100,
                    CONTROL_OPACITY_MIN,
                    CONTROL_OPACITY_MAX
                  );
                  updateLayout((prev) => ({
                    ...prev,
                    opacity: nextOpacity,
                  }));
                }}
                className="h-4 w-full accent-amber-500 cursor-pointer touch-auto"
              />
            </label>
          </div>

          {/* Row 4: Main Screen Emotes Toggle Strip (Tank Mode / Tank Preview) */}
          {showEmoteCustomizer && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-1.5">
              <span className="text-[10px] font-bold tracking-wide text-stone-400 uppercase mr-0.5">
                Main Screen Emotes
              </span>

              <button
                type="button"
                aria-pressed={layout.showEmoteMenuButton}
                onClick={() => {
                  const nextEnabled = !layout.showEmoteMenuButton;
                  updateLayout((prev) => ({
                    ...prev,
                    showEmoteMenuButton: !prev.showEmoteMenuButton,
                  }));
                  if (nextEnabled) {
                    setActiveGroup('emote');
                  } else if (activeGroup === 'emote') {
                    setActiveGroup('rotate');
                  }
                }}
                className={`inline-flex items-center gap-1 rounded-[8px] border px-2 py-1 text-[11px] font-semibold transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                  layout.showEmoteMenuButton
                    ? 'border-amber-500/70 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                    : 'border-white/15 bg-white/5 text-stone-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span>Emote Menu</span>
              </button>

              {TANK_EMOTE_LIST.map((emoteMeta) => {
                const pinned = layout.quickEmotes.includes(emoteMeta.id);
                const groupId: QuickEmoteGroupId = `emote_${emoteMeta.id}`;
                return (
                  <button
                    key={emoteMeta.id}
                    type="button"
                    aria-pressed={pinned}
                    onClick={() => {
                      const nextPinned = !pinned;
                      updateLayout((prev) => {
                        const exists = prev.quickEmotes.includes(emoteMeta.id);
                        return {
                          ...prev,
                          quickEmotes: exists
                            ? prev.quickEmotes.filter((id) => id !== emoteMeta.id)
                            : [...prev.quickEmotes, emoteMeta.id],
                        };
                      });
                      if (nextPinned) {
                        setActiveGroup(groupId);
                      } else if (activeGroup === groupId) {
                        setActiveGroup('rotate');
                      }
                    }}
                    className={`inline-flex items-center gap-1 rounded-[8px] border px-2 py-1 text-[11px] font-semibold transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                      pinned
                        ? 'border-amber-500/70 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                        : 'border-white/15 bg-white/5 text-stone-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <EmoteIcon emote={emoteMeta.id} className="w-3.5 h-3.5" />
                    <span>+ {emoteMeta.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TANK MODE & PREVIEW MODE: 3 INDEPENDENT SPLIT-HAND CLUSTERS */}
      {showTankClusters && (
        <>
          {/* 1. ROTATE CLUSTER (Default Left: Rotate Left / Rotate Right) */}
          <div
            data-mobile-control-cluster="true"
            style={rotateClusterStyle}
            onPointerDown={customizing ? startDrag('rotate') : undefined}
            onPointerMove={customizing ? moveDrag : undefined}
            onPointerUp={customizing ? endDrag : undefined}
            onPointerCancel={customizing ? endDrag : undefined}
            onLostPointerCapture={customizing ? endDrag : undefined}
            className={`pointer-events-auto touch-none select-none p-1 ${getDragRingClass('rotate')}`}
          >
            {renderGroupBadge('rotate', 'Rotate')}

            <div
              ref={rotatePadRef}
              role="group"
              aria-label="Rotate Controls"
              onPointerDown={handleRotatePointerDown}
              onPointerMove={handleRotatePointerMove}
              onPointerUp={handleRotatePointerEnd}
              onPointerCancel={handleRotatePointerEnd}
              onLostPointerCapture={handleRotatePointerEnd}
              style={tokens.padBaseStyle}
              className={`grid grid-cols-2 gap-2 w-[148px] h-[74px] sm:w-[158px] sm:h-[78px] p-2 rounded-[20px] touch-none select-none ${tokens.padBaseClass}`}
            >
              <div
                ref={rotateLeftBtnRef}
                role="button"
                aria-label="Rotate Left"
                aria-pressed={rotateDir.left}
                style={
                  rotateDir.left
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`pointer-events-none flex items-center justify-center rounded-xl transition-[transform,background-color,border-color] duration-100 ease-out ${
                  rotateDir.left ? tokens.buttonPressedClass : tokens.buttonIdleClass
                }`}
              >
                <TankRotateIcon
                  direction="left"
                  color={rotateDir.left ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
              </div>

              <div
                ref={rotateRightBtnRef}
                role="button"
                aria-label="Rotate Right"
                aria-pressed={rotateDir.right}
                style={
                  rotateDir.right
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`pointer-events-none flex items-center justify-center rounded-xl transition-[transform,background-color,border-color] duration-100 ease-out ${
                  rotateDir.right ? tokens.buttonPressedClass : tokens.buttonIdleClass
                }`}
              >
                <TankRotateIcon
                  direction="right"
                  color={rotateDir.right ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
              </div>
            </div>
          </div>

          {/* 2. DRIVE CLUSTER (Default Right-Inner: Forward / Reverse) */}
          <div
            data-mobile-control-cluster="true"
            style={driveClusterStyle}
            onPointerDown={customizing ? startDrag('drive') : undefined}
            onPointerMove={customizing ? moveDrag : undefined}
            onPointerUp={customizing ? endDrag : undefined}
            onPointerCancel={customizing ? endDrag : undefined}
            onLostPointerCapture={customizing ? endDrag : undefined}
            className={`pointer-events-auto touch-none select-none p-1 ${getDragRingClass('drive')}`}
          >
            {renderGroupBadge('drive', 'Drive')}

            <div
              ref={drivePadRef}
              role="group"
              aria-label="Drive Controls"
              onPointerDown={handleDrivePointerDown}
              onPointerMove={handleDrivePointerMove}
              onPointerUp={handleDrivePointerEnd}
              onPointerCancel={handleDrivePointerEnd}
              onLostPointerCapture={handleDrivePointerEnd}
              style={tokens.padBaseStyle}
              className={`grid grid-rows-2 gap-2 w-[80px] h-[146px] sm:w-[86px] sm:h-[156px] p-2 rounded-[20px] touch-none select-none ${tokens.padBaseClass}`}
            >
              <div
                ref={driveForwardBtnRef}
                role="button"
                aria-label="Drive Forward"
                aria-pressed={driveDir.forward}
                style={
                  driveDir.forward
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`pointer-events-none flex items-center justify-center rounded-xl transition-[transform,background-color,border-color] duration-100 ease-out ${
                  driveDir.forward ? tokens.buttonPressedClass : tokens.buttonIdleClass
                }`}
              >
                <TankForwardIcon
                  color={driveDir.forward ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
              </div>

              <div
                ref={driveBackBtnRef}
                role="button"
                aria-label="Reverse"
                aria-pressed={driveDir.back}
                style={
                  driveDir.back
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`pointer-events-none flex items-center justify-center rounded-xl transition-[transform,background-color,border-color] duration-100 ease-out ${
                  driveDir.back ? tokens.buttonPressedClass : tokens.buttonIdleClass
                }`}
              >
                <TankReverseIcon
                  color={driveDir.back ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
              </div>
            </div>
          </div>

          {/* 3. SHOOT CLUSTER (Default Right-Outer: Tactile FIRE button with radial reload ring) */}
          <div
            data-mobile-control-cluster="true"
            style={shootClusterStyle}
            onPointerDown={customizing ? startDrag('shoot') : undefined}
            onPointerMove={customizing ? moveDrag : undefined}
            onPointerUp={customizing ? endDrag : undefined}
            onPointerCancel={customizing ? endDrag : undefined}
            onLostPointerCapture={customizing ? endDrag : undefined}
            className={`pointer-events-auto touch-none select-none p-1 ${getDragRingClass('shoot', true)}`}
          >
            {renderGroupBadge('shoot', 'Shoot')}

            <TouchActionButton
              ariaLabel="Fire Cannon"
              pressed={tankFire}
              onPressChange={handleFireChange}
              disabled={customizing || paused || fireDisabled}
              accentColor={playerColor}
              styleTokens={tokens}
              variant="shoot"
              shape="circle"
              className={`w-[84px] h-[84px] sm:w-[92px] sm:h-[92px] transition-opacity duration-150 ${
                fireDisabled && !customizing
                  ? 'opacity-45'
                  : isReloaded
                    ? 'opacity-100'
                    : 'opacity-85'
              }`}
            >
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
                  strokeWidth="4.5"
                />
                <circle
                  cx="44"
                  cy="44"
                  r={ringRadius}
                  fill="none"
                  stroke={isReloaded ? playerColor : '#D97706'}
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringDashOffset}
                />
              </svg>

              {!isReloaded && (
                <div
                  className="absolute inset-2.5 rounded-full bg-amber-500/12 pointer-events-none"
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
                className="mt-0.5 text-[10px] font-bold tracking-wider leading-none uppercase tabular-nums"
                style={{
                  color: tankFire ? tokens.iconPressedColor : '#F5F5F4',
                }}
              >
                {isReloaded ? 'FIRE' : `${Math.round(clampedReload * 100)}%`}
              </span>
            </TouchActionButton>
            {mode === 'royale' && activeGadget && (
              <TouchActionButton
                ariaLabel={activeGadget === 'emp_mine' ? 'Deploy EMP mine' : 'Launch decoy flare'}
                pressed={gadgetPressed}
                onPressChange={handleGadgetChange}
                disabled={customizing || paused}
                accentColor="#22D3EE"
                styleTokens={tokens}
                shape="circle"
                className="mt-1 h-12 w-12 self-end border border-cyan-300/70 bg-cyan-950/85 text-[9px] font-black tracking-wide text-cyan-100"
              >
                {activeGadget === 'emp_mine' ? 'EMP' : 'DECOY'}
              </TouchActionButton>
            )}
          </div>
        </>
      )}

      {/* RACE MODE CONTROLS (Uses rotatePos/rotateScale for Steer & shootPos/shootScale for Boost) */}
      {showRaceClusters && (
        <>
          <div
            data-mobile-control-cluster="true"
            style={rotateClusterStyle}
            onPointerDown={customizing ? startDrag('rotate') : undefined}
            onPointerMove={customizing ? moveDrag : undefined}
            onPointerUp={customizing ? endDrag : undefined}
            onPointerCancel={customizing ? endDrag : undefined}
            onLostPointerCapture={customizing ? endDrag : undefined}
            className={`pointer-events-auto touch-none select-none p-1 ${getDragRingClass('rotate')}`}
          >
            {renderGroupBadge('rotate', 'Steer')}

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
              className={`grid grid-cols-2 gap-2 w-[156px] h-[78px] sm:w-[168px] sm:h-[84px] p-2 rounded-[20px] touch-none select-none ${tokens.padBaseClass}`}
            >
              <div
                ref={raceLeftBtnRef}
                role="button"
                aria-label="Steer Left"
                aria-pressed={raceSteer.left}
                style={
                  raceSteer.left
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`pointer-events-none flex items-center justify-center rounded-xl transition-[transform,background-color,border-color] duration-100 ease-out ${
                  raceSteer.left ? tokens.buttonPressedClass : tokens.buttonIdleClass
                }`}
              >
                <SteerArrowIcon
                  direction="left"
                  color={raceSteer.left ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
              </div>

              <div
                ref={raceRightBtnRef}
                role="button"
                aria-label="Steer Right"
                aria-pressed={raceSteer.right}
                style={
                  raceSteer.right
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`pointer-events-none flex items-center justify-center rounded-xl transition-[transform,background-color,border-color] duration-100 ease-out ${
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

          <div
            data-mobile-control-cluster="true"
            style={shootClusterStyle}
            onPointerDown={customizing ? startDrag('shoot') : undefined}
            onPointerMove={customizing ? moveDrag : undefined}
            onPointerUp={customizing ? endDrag : undefined}
            onPointerCancel={customizing ? endDrag : undefined}
            onLostPointerCapture={customizing ? endDrag : undefined}
            className={`pointer-events-auto touch-none select-none flex flex-col items-center gap-2 p-1 ${getDragRingClass('shoot')}`}
          >
            {renderGroupBadge('shoot', 'Boost')}

            <TouchActionButton
              ariaLabel="Boost"
              pressed={raceBoost}
              onPressChange={handleRaceBoostChange}
              disabled={customizing || paused}
              accentColor="#F59E0B"
              styleTokens={tokens}
              variant="shoot"
              shape="circle"
              className="w-[82px] h-[82px] sm:w-[90px] sm:h-[90px]"
            >
              <BoostFlameIcon color={raceBoost ? tokens.iconPressedColor : '#F59E0B'} />
              <span
                className="mt-0.5 text-[10px] font-bold tracking-wider uppercase leading-none"
                style={{ color: raceBoost ? tokens.iconPressedColor : '#FDE68A' }}
              >
                BOOST
              </span>
            </TouchActionButton>

            <TouchActionButton
              ariaLabel="Brake"
              pressed={raceBrake}
              onPressChange={handleRaceBrakeChange}
              disabled={customizing || paused}
              accentColor="#F87171"
              styleTokens={tokens}
              variant="pad"
              shape="pill"
              className="w-[74px] h-[32px]"
            >
              <span
                className="text-[10px] font-bold tracking-wider uppercase leading-none"
                style={{ color: raceBrake ? tokens.iconPressedColor : '#FCA5A5' }}
              >
                BRAKE
              </span>
            </TouchActionButton>
          </div>
        </>
      )}

      {/* TANK EMOTE CLUSTERS (Desktop & Mobile): Emote Menu Button + Quick-Tap Celebration Buttons */}
      {showEmoteClusters && (
        <>
          {layout.showEmoteMenuButton && (
            <div
              ref={emoteMenuClusterRef}
              data-mobile-control-cluster="true"
              style={emoteClusterStyle}
              onPointerDown={customizing ? startDrag('emote') : undefined}
              onPointerMove={customizing ? moveDrag : undefined}
              onPointerUp={customizing ? endDrag : undefined}
              onPointerCancel={customizing ? endDrag : undefined}
              onLostPointerCapture={customizing ? endDrag : undefined}
              className={`pointer-events-auto touch-none select-none p-1 ${getDragRingClass('emote', true)}`}
            >
              {renderGroupBadge('emote', 'Emote')}

              <div className="relative">
                <button
                  type="button"
                  aria-label="Emotes"
                  aria-expanded={!customizing ? emoteOpen : undefined}
                  disabled={customizing || paused || !canEmote}
                  onPointerDown={(e) => {
                    if (customizing || paused || !canEmote) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setEmoteOpen((prev) => !prev);
                  }}
                  onKeyDown={(e) => {
                    if (customizing || paused || !canEmote || e.repeat) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      setEmoteOpen((prev) => !prev);
                    }
                  }}
                  style={
                    emoteOpen
                      ? tokens.getButtonPressedStyle(playerColor)
                      : tokens.buttonIdleStyle
                  }
                  className={`relative flex flex-col items-center justify-center w-[52px] h-[52px] sm:w-[56px] sm:h-[56px] rounded-full touch-none select-none transition-[transform,background-color,border-color,opacity] duration-100 ease-out active:scale-[0.95] ${
                    emoteOpen ? tokens.buttonPressedClass : tokens.buttonIdleClass
                  } ${
                    customizing || paused || !canEmote
                      ? 'pointer-events-none'
                      : 'pointer-events-auto cursor-pointer'
                  }`}
                >
                  <EmoteMenuIcon
                    color={emoteOpen ? tokens.iconPressedColor : tokens.iconIdleColor}
                  />
                  <span
                    className="mt-0.5 text-[9px] font-bold tracking-wider uppercase leading-none"
                    style={{
                      color: emoteOpen ? tokens.iconPressedColor : '#F5F5F4',
                    }}
                  >
                    EMOTE
                  </span>
                </button>

                {emoteOpen && !customizing && !paused && canEmote && (
                  <div
                    role="menu"
                    aria-label="Tank Emotes"
                    onPointerDown={(e) => e.stopPropagation()}
                    className={`animate-modal-enter absolute z-50 flex items-center gap-1 rounded-[14px] border border-stone-500/40 bg-[#181614]/94 p-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.55)] backdrop-blur-md ${
                      layout.emotePos.yPct > 55 ? 'bottom-full mb-2' : 'top-full mt-2'
                    } ${layout.emotePos.xPct > 55 ? 'right-0' : 'left-0'}`}
                  >
                    {TANK_EMOTE_LIST.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitem"
                        disabled={isEmoteCoolingDown}
                        onPointerDown={(e) => {
                          if (customizing || paused || !canEmote || isEmoteCoolingDown) return;
                          e.preventDefault();
                          e.stopPropagation();
                          if (triggerEmote(opt.id)) {
                            setEmoteOpen(false);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (customizing || paused || !canEmote || isEmoteCoolingDown || e.repeat) {
                            return;
                          }
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            if (triggerEmote(opt.id)) {
                              setEmoteOpen(false);
                            }
                          }
                        }}
                        className={`flex items-center gap-1.5 whitespace-nowrap rounded-[9px] px-2.5 py-1.5 text-xs font-semibold text-[#F5F5F4] transition-[transform,background-color,opacity] duration-150 active:scale-[0.96] ${
                          isEmoteCoolingDown
                            ? 'opacity-50 cursor-not-allowed'
                            : 'cursor-pointer hover:bg-[#2C2925]'
                        }`}
                      >
                        <EmoteIcon emote={opt.id} className="w-4 h-4 text-amber-400" />
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {layout.quickEmotes.map((emoteId) => {
            const meta = TANK_EMOTE_BY_ID[emoteId];
            const groupId: QuickEmoteGroupId = `emote_${emoteId}`;
            const pos = layout.quickEmotePositions[emoteId];
            const scale = layout.quickEmoteScales[emoteId];
            const isPressed = pressedQuickEmote === emoteId;
            const quickClusterStyle: CSSProperties = {
              position: 'absolute',
              left: `${pos.xPct}%`,
              top: `${pos.yPct}%`,
              transform: `translate(-50%, -50%) scale(${scale})`,
              opacity: layout.opacity,
            };

            return (
              <div
                key={emoteId}
                data-mobile-control-cluster="true"
                style={quickClusterStyle}
                onPointerDown={customizing ? startDrag(groupId) : undefined}
                onPointerMove={customizing ? moveDrag : undefined}
                onPointerUp={customizing ? endDrag : undefined}
                onPointerCancel={customizing ? endDrag : undefined}
                onLostPointerCapture={customizing ? endDrag : undefined}
                className={`pointer-events-auto touch-none select-none p-1 ${getDragRingClass(groupId, true)}`}
              >
                {renderGroupBadge(groupId, meta.shortLabel)}

                <button
                  type="button"
                  aria-label={`${meta.label} Emote`}
                  disabled={customizing || paused || !canEmote}
                  onPointerDown={(e) => {
                    if (customizing || paused || !canEmote) return;
                    e.preventDefault();
                    e.stopPropagation();
                    triggerEmote(emoteId);
                  }}
                  style={
                    isPressed
                      ? tokens.getButtonPressedStyle(playerColor)
                      : tokens.buttonIdleStyle
                  }
                  className={`relative flex flex-col items-center justify-center w-[56px] h-[56px] sm:w-[60px] sm:h-[60px] rounded-full touch-none select-none transition-[transform,background-color,border-color,opacity] duration-100 ease-out active:scale-[0.94] ${
                    isPressed ? tokens.buttonPressedClass : tokens.buttonIdleClass
                  } ${
                    customizing || paused || !canEmote
                      ? 'pointer-events-none'
                      : isEmoteCoolingDown
                        ? 'pointer-events-auto cursor-not-allowed opacity-75'
                        : 'pointer-events-auto cursor-pointer'
                  }`}
                >
                  {isEmoteCoolingDown && !customizing && (
                    <svg
                      viewBox="0 0 60 60"
                      className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
                      aria-hidden="true"
                    >
                      <circle
                        cx="30"
                        cy="30"
                        r={quickRingRadius}
                        fill="none"
                        stroke="rgba(255,255,255,0.14)"
                        strokeWidth="3.5"
                      />
                      <circle
                        cx="30"
                        cy="30"
                        r={quickRingRadius}
                        fill="none"
                        stroke={playerColor || '#D97706'}
                        strokeWidth="3.5"
                        strokeLinecap="round"
                        strokeDasharray={quickRingCircumference}
                        strokeDashoffset={quickRingDashOffset}
                      />
                    </svg>
                  )}

                  <EmoteIcon
                    emote={emoteId}
                    className="w-5 h-5"
                    color={
                      isPressed
                        ? tokens.iconPressedColor
                        : isEmoteCoolingDown && !customizing
                          ? '#FCD34D'
                          : tokens.iconIdleColor
                    }
                  />
                  <span
                    className="mt-0.5 text-[9px] font-bold tracking-wider uppercase leading-none"
                    style={{
                      color: isPressed ? tokens.iconPressedColor : '#F5F5F4',
                    }}
                  >
                    {meta.shortLabel}
                  </span>
                </button>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
