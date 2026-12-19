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
  CONTROL_DEADZONE_MAX,
  CONTROL_DEADZONE_MIN,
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
  type ControlScheme,
  type MobileControlLayout,
  type QuickEmoteGroupId,
  type StickSteeringMode,
  VALID_CONTROL_SCHEMES,
  VALID_CONTROL_STYLES,
  VALID_STICK_STEERING_MODES,
  clampControlNumber,
  loadControlLayout,
  mirrorControlLayout,
  resetControlLayout,
  saveControlLayout,
  subscribeControlLayout,
  triggerControlHaptic,
} from './controlLayout';

export type {
  ControlButtonStyle,
  ControlGroupId,
  ControlPosition,
  ControlScheme,
  MobileControlLayout,
  QuickEmoteGroupId,
  StickSteeringMode,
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

type CustomizerTab = 'layout' | 'extras' | 'style';

const EMOTE_COOLDOWN_MS = 1000;
const STICK_MAX_TRAVEL_PX = 36;
const DPAD_DEADZONE_RATIO = 0.18;
const DPAD_AXIS_THRESHOLD = 0.38;

const SCHEME_LABELS: Record<ControlScheme, string> = {
  split: 'Split Buttons',
  stick: 'Analog Stick',
  dpad: '4-Way D-Pad',
};

const STEERING_LABELS: Record<StickSteeringMode, string> = {
  directional: 'Point & Go',
  arcade: 'Classic Tank',
};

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

function getPrimaryGroupForScheme(scheme: ControlScheme): ControlGroupId {
  if (scheme === 'stick') return 'stick';
  if (scheme === 'dpad') return 'dpad';
  return 'rotate';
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
        padBaseClass: 'border border-[#3A3631]',
        padBaseStyle: {
          background: 'linear-gradient(180deg, rgba(34,32,29,0.94) 0%, rgba(24,23,21,0.96) 100%)',
          boxShadow:
            'inset 0 1px 0 rgba(255,255,255,0.08), inset 0 -2px 6px rgba(0,0,0,0.45), 0 8px 20px rgba(0,0,0,0.46)',
        },
        buttonIdleClass: 'border border-[#3A3631]',
        buttonIdleStyle: {
          background: 'linear-gradient(180deg, #332F2A 0%, #22201D 100%)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.09), 0 2px 5px rgba(0,0,0,0.4)',
        },
        buttonPressedClass: 'translate-y-[1px] scale-[0.96]',
        getButtonPressedStyle: (accentColor) => ({
          background: 'linear-gradient(180deg, #22201D 0%, #181715 100%)',
          borderColor: accentColor || '#D97706',
          boxShadow: 'inset 0 2px 5px rgba(0,0,0,0.68)',
        }),
        shootIdleClass: 'border-2 border-[#D97706]/70',
        shootIdleStyle: {
          background: 'radial-gradient(circle at 34% 28%, #36322D 0%, #22201D 72%, #181715 100%)',
          boxShadow:
            'inset 0 1px 0 rgba(255,255,255,0.10), inset 0 -3px 8px rgba(0,0,0,0.5), 0 8px 20px rgba(0,0,0,0.48)',
        },
        shootPressedClass: 'scale-[0.96]',
        getShootPressedStyle: (accentColor) => ({
          background: 'radial-gradient(circle at 50% 50%, #26231F 0%, #181715 100%)',
          borderColor: accentColor || '#D97706',
          boxShadow: 'inset 0 3px 8px rgba(0,0,0,0.72)',
        }),
        iconIdleColor: '#F5F5F4',
        iconPressedColor: '#FDE68A',
      };

    case 'glass':
      return {
        padBaseClass:
          'bg-[#181715]/45 border border-white/25 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_6px_18px_rgba(0,0,0,0.28)]',
        buttonIdleClass:
          'bg-white/10 border border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]',
        buttonPressedClass: 'scale-[0.96] bg-white/24 border-white/75',
        getButtonPressedStyle: (accentColor) => ({
          borderColor: accentColor,
          boxShadow: 'inset 0 1px 4px rgba(0,0,0,0.28)',
        }),
        shootIdleClass:
          'bg-[#181715]/45 border-2 border-white/30 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_6px_18px_rgba(0,0,0,0.3)]',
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
          'bg-[#181715]/95 border-2 border-[#F5F5F4]/80 shadow-[0_6px_18px_rgba(0,0,0,0.55)]',
        buttonIdleClass: 'bg-[#22201D] border-2 border-[#D97706]',
        buttonPressedClass: 'scale-[0.96] bg-[#D97706] border-[#F5F5F4]',
        getButtonPressedStyle: () => ({
          boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.25)',
        }),
        shootIdleClass:
          'bg-[#181715] border-[3px] border-red-500 shadow-[0_6px_18px_rgba(0,0,0,0.55)]',
        shootPressedClass: 'scale-[0.96] bg-red-600 border-[#F5F5F4]',
        getShootPressedStyle: () => ({
          boxShadow: 'inset 0 2px 5px rgba(0,0,0,0.35)',
        }),
        iconIdleColor: '#F5F5F4',
        iconPressedColor: '#181715',
      };

    case 'minimal':
      return {
        padBaseClass: 'bg-[#181715]/20 border border-white/30',
        buttonIdleClass: 'bg-[#181715]/20 border border-white/40',
        buttonPressedClass: 'scale-[0.96] bg-white/20 border-white/85',
        getButtonPressedStyle: (accentColor) => ({
          borderColor: accentColor,
        }),
        shootIdleClass: 'bg-[#181715]/20 border-2 border-white/45',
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

function TankForwardIcon({ color, className = 'w-7 h-7' }: { color: string; className?: string }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`${className} -translate-y-[1px]`}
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

function TankReverseIcon({ color, className = 'w-7 h-7' }: { color: string; className?: string }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`${className} translate-y-[1px]`}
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

function DpadArrowIcon({
  direction,
  color,
}: {
  direction: 'up' | 'down' | 'left' | 'right';
  color: string;
}): JSX.Element {
  const rotationClass =
    direction === 'up'
      ? '-translate-y-[1px]'
      : direction === 'down'
        ? 'rotate-180 translate-y-[1px]'
        : direction === 'left'
          ? '-rotate-90 -translate-x-[1px]'
          : 'rotate-90 translate-x-[1px]';
  return (
    <svg
      viewBox="0 0 24 24"
      className={`w-5 h-5 ${rotationClass}`}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 6L18.5 16H5.5L12 6Z"
        fill={color}
        stroke={color}
        strokeWidth="1.4"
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

function QuickTurnIcon({ color }: { color: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" aria-hidden="true">
      <path
        d="M8 7H14.5C17.538 7 20 9.462 20 12.5C20 15.538 17.538 18 14.5 18H6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M10.5 3.5L6.5 7L10.5 10.5"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ReverseDoubleChevronIcon({ color }: { color: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 translate-y-[1px]" fill="none" aria-hidden="true">
      <path
        d="M6.5 6.5L12 12L17.5 6.5"
        stroke={color}
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M6.5 13L12 18.5L17.5 13"
        stroke={color}
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function AutoFireIcon({ color }: { color: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" aria-hidden="true">
      <path
        d="M17.5 8.5A6.5 6.5 0 1 0 18.2 14"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M18.5 4.5V9H14"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2" fill={color} />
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
      <rect x="18" y="14" width="66" height="14" rx="4" fill="#2C2925" stroke="#57534E" strokeWidth="1.5" />
      <rect x="18" y="56" width="66" height="14" rx="4" fill="#2C2925" stroke="#57534E" strokeWidth="1.5" />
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
      <rect x="64" y="38" width="44" height="8" rx="3" fill="#3A3631" stroke="#A8A29E" strokeOpacity="0.5" strokeWidth="1.4" />
      <circle cx="51" cy="42" r="14" fill="#22201D" stroke="#F5F5F4" strokeOpacity="0.45" strokeWidth="1.5" />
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

interface DpadDirState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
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
  const [activeGroup, setActiveGroup] = useState<ControlGroupId>(() =>
    getPrimaryGroupForScheme(loadControlLayout().scheme)
  );
  const [customizerTab, setCustomizerTab] = useState<CustomizerTab>('layout');

  // Emote menu & quick-tap celebration state
  const [emoteOpen, setEmoteOpen] = useState<boolean>(false);
  const [emoteCooldownProgress, setEmoteCooldownProgress] = useState<number>(1);
  const [pressedQuickEmote, setPressedQuickEmote] = useState<TankEmoteId | null>(null);
  const lastEmoteAtRef = useRef<number>(0);
  const emoteCooldownRafRef = useRef<number | null>(null);
  const emotePressTimerRef = useRef<number | null>(null);
  const emoteMenuClusterRef = useRef<HTMLDivElement | null>(null);

  // Split-hand active state
  const [rotateDir, setRotateDir] = useState<HorizontalPairState>({ left: false, right: false });
  const [driveDir, setDriveDir] = useState<VerticalPairState>({ forward: false, back: false });
  const [tankFire, setTankFire] = useState<boolean>(false);
  const [gadgetPressed, setGadgetPressed] = useState<boolean>(false);

  // Analog stick active state
  const [stickOffset, setStickOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [stickActive, setStickActive] = useState<boolean>(false);
  const [floatingStickCenter, setFloatingStickCenter] = useState<ControlPosition | null>(null);
  const stickPadRef = useRef<HTMLDivElement | null>(null);
  const stickPointerIdRef = useRef<number | null>(null);
  const floatingOriginRef = useRef<{ x: number; y: number } | null>(null);

  // 4-Way D-Pad active state
  const [dpadDir, setDpadDir] = useState<DpadDirState>({
    up: false,
    down: false,
    left: false,
    right: false,
  });
  const dpadPadRef = useRef<HTMLDivElement | null>(null);
  const dpadPointerIdRef = useRef<number | null>(null);

  // Extra controls state
  const [quickTurnPressed, setQuickTurnPressed] = useState<boolean>(false);
  const quickTurnTimerRef = useRef<number | null>(null);
  const [reversePressed, setReversePressed] = useState<boolean>(false);
  const [autoFireOn, setAutoFireOn] = useState<boolean>(() => inputManager.isAutoFire());

  // Independent multi-touch pointer maps for split pads
  const rotatePadRef = useRef<HTMLDivElement | null>(null);
  const rotateLeftBtnRef = useRef<HTMLDivElement | null>(null);
  const rotateRightBtnRef = useRef<HTMLDivElement | null>(null);
  const rotatePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());

  const drivePadRef = useRef<HTMLDivElement | null>(null);
  const driveForwardBtnRef = useRef<HTMLDivElement | null>(null);
  const driveBackBtnRef = useRef<HTMLDivElement | null>(null);
  const drivePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());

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
  const showTankClusters = isTouchDevice || forceShow || customizing;
  const showEmoteClusters =
    (mode === 'tank' || mode === 'royale') &&
    (customizing ||
      (Boolean(canEmote) && (layout.showEmoteMenuButton || layout.quickEmotes.length > 0)));

  useEffect(() => {
    setIsTouchDevice(detectTouchDevice());
  }, []);

  useEffect(() => {
    return subscribeControlLayout((nextLayout) => {
      setLayout(nextLayout);
    });
  }, []);

  useEffect(() => {
    setAutoFireOn(inputManager.isAutoFire());
  }, [customizing, paused, showTankClusters]);

  // Keep activeGroup aligned with visible scheme, extras, and emotes
  useEffect(() => {
    const fallbackGroup = getPrimaryGroupForScheme(layout.scheme);
    if (layout.scheme !== 'split' && (activeGroup === 'rotate' || activeGroup === 'drive')) {
      setActiveGroup(fallbackGroup);
      return;
    }
    if (layout.scheme !== 'stick' && activeGroup === 'stick') {
      setActiveGroup(fallbackGroup);
      return;
    }
    if (layout.scheme !== 'dpad' && activeGroup === 'dpad') {
      setActiveGroup(fallbackGroup);
      return;
    }
    if (activeGroup === 'quickTurn' && !layout.showQuickTurnButton) {
      setActiveGroup(fallbackGroup);
      return;
    }
    if (activeGroup === 'reverse' && !layout.showReverseButton) {
      setActiveGroup(fallbackGroup);
      return;
    }
    if (activeGroup === 'autoFire' && !layout.showAutoFireButton) {
      setActiveGroup(fallbackGroup);
      return;
    }
    if (activeGroup === 'emote' && !layout.showEmoteMenuButton) {
      setActiveGroup(fallbackGroup);
      return;
    }
    const quickId = parseQuickEmoteGroup(activeGroup);
    if (quickId !== null && !layout.quickEmotes.includes(quickId)) {
      setActiveGroup(fallbackGroup);
    }
  }, [
    layout.scheme,
    layout.showQuickTurnButton,
    layout.showReverseButton,
    layout.showAutoFireButton,
    layout.showEmoteMenuButton,
    layout.quickEmotes,
    activeGroup,
  ]);

  // Close emote popover automatically on pause, customize, or !canEmote
  useEffect(() => {
    if (customizing || paused || !canEmote || !layout.showEmoteMenuButton) {
      setEmoteOpen(false);
    }
  }, [customizing, paused, canEmote, layout.showEmoteMenuButton]);

  // Close emote popover on outside pointerdown or Escape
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

  // Clean up timers & rAF on unmount
  useEffect(() => {
    return () => {
      if (emoteCooldownRafRef.current !== null) {
        window.cancelAnimationFrame(emoteCooldownRafRef.current);
      }
      if (emotePressTimerRef.current !== null) {
        window.clearTimeout(emotePressTimerRef.current);
      }
      if (quickTurnTimerRef.current !== null) {
        window.clearTimeout(quickTurnTimerRef.current);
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
      triggerControlHaptic(layout.haptics, 10);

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
    [customizing, paused, canEmote, onTriggerEmote, layout.haptics]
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
    stickPointerIdRef.current = null;
    floatingOriginRef.current = null;
    dpadPointerIdRef.current = null;

    setRotateDir({ left: false, right: false });
    setDriveDir({ forward: false, back: false });
    setTankFire(false);
    setStickOffset({ x: 0, y: 0 });
    setStickActive(false);
    setFloatingStickCenter(null);
    setDpadDir({ up: false, down: false, left: false, right: false });
    setReversePressed(false);
    setQuickTurnPressed(false);
    setGadgetPressed(false);

    inputManager.setAnalogStick(0, 0, layout.stickSteering, layout.stickDeadzone);
    inputManager.setTankTurn(0);
    inputManager.setTankThrottle(0);
    inputManager.setVirtualReverse(false);
    inputManager.setVirtualAction(false);
    inputManager.setVirtualGadget(false);
  }, [layout.stickSteering, layout.stickDeadzone]);

  useEffect(() => {
    clearAllInputs();
  }, [layout.scheme, customizing, paused, clearAllInputs]);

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

  // --- Split-Hand Rotate Cluster Handlers ---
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

  // --- Split-Hand Drive Cluster Handlers ---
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

  // --- Analog Stick Handlers ---
  const applyStickDelta = useCallback(
    (dx: number, dy: number, maxTravelPx: number) => {
      const safeMax = Math.max(12, maxTravelPx);
      const dist = Math.hypot(dx, dy);
      const clampedDist = Math.min(dist, safeMax);
      const nx = dist > 0.001 ? (dx / dist) * (clampedDist / safeMax) : 0;
      const ny = dist > 0.001 ? (dy / dist) * (clampedDist / safeMax) : 0;

      setStickOffset({
        x: nx * STICK_MAX_TRAVEL_PX,
        y: ny * STICK_MAX_TRAVEL_PX,
      });
      inputManager.setAnalogStick(nx, ny, layout.stickSteering, layout.stickDeadzone);
    },
    [layout.stickSteering, layout.stickDeadzone]
  );

  const resetStickState = useCallback(() => {
    stickPointerIdRef.current = null;
    floatingOriginRef.current = null;
    setFloatingStickCenter(null);
    setStickOffset({ x: 0, y: 0 });
    setStickActive(false);
    inputManager.setAnalogStick(0, 0, layout.stickSteering, layout.stickDeadzone);
  }, [layout.stickSteering, layout.stickDeadzone]);

  const handleFixedStickPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (customizing || paused || stickPointerIdRef.current !== null) return;
    const padEl = stickPadRef.current;
    if (!padEl) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
    stickPointerIdRef.current = e.pointerId;
    floatingOriginRef.current = null;
    setStickActive(true);
    const rect = padEl.getBoundingClientRect();
    const maxTravelPx = rect.width * (STICK_MAX_TRAVEL_PX / 124);
    applyStickDelta(
      e.clientX - (rect.left + rect.width / 2),
      e.clientY - (rect.top + rect.height / 2),
      maxTravelPx
    );
  };

  const handleFixedStickPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (customizing || stickPointerIdRef.current !== e.pointerId) return;
    const padEl = stickPadRef.current;
    if (!padEl) return;
    e.preventDefault();
    const rect = padEl.getBoundingClientRect();
    const maxTravelPx = rect.width * (STICK_MAX_TRAVEL_PX / 124);
    applyStickDelta(
      e.clientX - (rect.left + rect.width / 2),
      e.clientY - (rect.top + rect.height / 2),
      maxTravelPx
    );
  };

  const handleStickPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture errors
    }
    resetStickState();
  };

  const handleFloatingStickPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (customizing || paused || stickPointerIdRef.current !== null) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
    const bounds = safeAreaContainerRef.current?.getBoundingClientRect();
    const left = bounds?.left ?? 0;
    const top = bounds?.top ?? 0;
    const width = Math.max(1, bounds?.width ?? window.innerWidth);
    const height = Math.max(1, bounds?.height ?? window.innerHeight);

    const xPct = clampControlNumber(((e.clientX - left) / width) * 100, CONTROL_X_MIN, CONTROL_X_MAX);
    const yPct = clampControlNumber(((e.clientY - top) / height) * 100, CONTROL_Y_MIN, CONTROL_Y_MAX);

    stickPointerIdRef.current = e.pointerId;
    floatingOriginRef.current = { x: e.clientX, y: e.clientY };
    setFloatingStickCenter({ xPct, yPct });
    setStickActive(true);
    setStickOffset({ x: 0, y: 0 });
    inputManager.setAnalogStick(0, 0, layout.stickSteering, layout.stickDeadzone);
  };

  const handleFloatingStickPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (
      customizing ||
      stickPointerIdRef.current !== e.pointerId ||
      !floatingOriginRef.current
    ) {
      return;
    }
    e.preventDefault();
    const maxTravelPx = STICK_MAX_TRAVEL_PX * layout.stickScale;
    applyStickDelta(
      e.clientX - floatingOriginRef.current.x,
      e.clientY - floatingOriginRef.current.y,
      maxTravelPx
    );
  };

  // --- 4-Way D-Pad Handlers ---
  const recomputeDpad = useCallback(
    (clientX: number, clientY: number) => {
      const padEl = dpadPadRef.current;
      if (customizing || !padEl) {
        setDpadDir({ up: false, down: false, left: false, right: false });
        if (!customizing) {
          inputManager.setTankTurn(0);
          inputManager.setTankThrottle(0);
        }
        return;
      }

      const rect = padEl.getBoundingClientRect();
      const dx = clientX - (rect.left + rect.width / 2);
      const dy = clientY - (rect.top + rect.height / 2);
      const dist = Math.hypot(dx, dy);
      const radius = Math.max(1, rect.width / 2);

      if (dist < radius * DPAD_DEADZONE_RATIO) {
        setDpadDir({ up: false, down: false, left: false, right: false });
        inputManager.setTankTurn(0);
        inputManager.setTankThrottle(0);
        return;
      }

      const nx = dx / dist;
      const ny = dy / dist;
      const left = nx <= -DPAD_AXIS_THRESHOLD;
      const right = nx >= DPAD_AXIS_THRESHOLD;
      const up = ny <= -DPAD_AXIS_THRESHOLD;
      const down = ny >= DPAD_AXIS_THRESHOLD;

      setDpadDir({ up, down, left, right });
      inputManager.setTankTurn((right ? 1 : 0) - (left ? 1 : 0));
      inputManager.setTankThrottle((up ? 1 : 0) - (down ? 1 : 0));
    },
    [customizing]
  );

  const handleDpadPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (customizing || paused || dpadPointerIdRef.current !== null) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
    dpadPointerIdRef.current = e.pointerId;
    recomputeDpad(e.clientX, e.clientY);
  };

  const handleDpadPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (customizing || dpadPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    recomputeDpad(e.clientX, e.clientY);
  };

  const handleDpadPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dpadPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture errors
    }
    dpadPointerIdRef.current = null;
    setDpadDir({ up: false, down: false, left: false, right: false });
    inputManager.setTankTurn(0);
    inputManager.setTankThrottle(0);
  };

  // --- Action & Extra Button Callbacks ---
  const handleFireChange = useCallback(
    (active: boolean) => {
      if (active && (customizing || paused || fireDisabled)) return;
      setTankFire(active);
      inputManager.setVirtualAction(active);
      if (active) {
        triggerControlHaptic(layout.haptics, 12);
      }
    },
    [customizing, paused, fireDisabled, layout.haptics]
  );

  const handleGadgetChange = useCallback(
    (active: boolean) => {
      if (active && (!activeGadget || customizing || paused)) return;
      setGadgetPressed(active);
      inputManager.setVirtualGadget(active);
      if (active) {
        triggerControlHaptic(layout.haptics, 12);
      }
    },
    [activeGadget, customizing, paused, layout.haptics]
  );

  const handleReverseChange = useCallback(
    (active: boolean) => {
      if (customizing || paused) return;
      setReversePressed(active);
      inputManager.setVirtualReverse(active);
      if (active) {
        triggerControlHaptic(layout.haptics, 10);
      }
    },
    [customizing, paused, layout.haptics]
  );

  const handleQuickTurnPress = useCallback(() => {
    if (customizing || paused) return;
    inputManager.triggerQuickTurn180();
    triggerControlHaptic(layout.haptics, 14);
    setQuickTurnPressed(true);
    if (quickTurnTimerRef.current !== null) {
      window.clearTimeout(quickTurnTimerRef.current);
    }
    quickTurnTimerRef.current = window.setTimeout(() => {
      quickTurnTimerRef.current = null;
      setQuickTurnPressed(false);
    }, 180);
  }, [customizing, paused, layout.haptics]);

  const handleAutoFireToggle = useCallback(() => {
    if (customizing || paused) return;
    const next = !autoFireOn;
    setAutoFireOn(next);
    inputManager.setAutoFire(next);
    triggerControlHaptic(layout.haptics, 10);
  }, [customizing, paused, autoFireOn, layout.haptics]);

  // --- Customization Drag-to-Move ---
  const getGroupPosition = (current: MobileControlLayout, target: ControlGroupId): ControlPosition => {
    switch (target) {
      case 'rotate':
        return current.rotatePos;
      case 'drive':
        return current.drivePos;
      case 'stick':
        return current.stickPos;
      case 'dpad':
        return current.dpadPos;
      case 'shoot':
        return current.shootPos;
      case 'quickTurn':
        return current.quickTurnPos;
      case 'reverse':
        return current.reversePos;
      case 'autoFire':
        return current.autoFirePos;
      case 'emote':
        return current.emotePos;
      default: {
        const quickId = parseQuickEmoteGroup(target);
        return quickId ? current.quickEmotePositions[quickId] : current.rotatePos;
      }
    }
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
      switch (drag.target) {
        case 'rotate':
          return { ...prev, rotatePos: nextPos };
        case 'drive':
          return { ...prev, drivePos: nextPos };
        case 'stick':
          return { ...prev, stickPos: nextPos };
        case 'dpad':
          return { ...prev, dpadPos: nextPos };
        case 'shoot':
          return { ...prev, shootPos: nextPos };
        case 'quickTurn':
          return { ...prev, quickTurnPos: nextPos };
        case 'reverse':
          return { ...prev, reversePos: nextPos };
        case 'autoFire':
          return { ...prev, autoFirePos: nextPos };
        case 'emote':
          return { ...prev, emotePos: nextPos };
        default: {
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
        }
      }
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
    setActiveGroup(getPrimaryGroupForScheme(fresh.scheme));
  }, []);

  const handleSwapSides = useCallback(() => {
    updateLayout((prev) => mirrorControlLayout(prev));
  }, [updateLayout]);

  if (!showTankClusters && !showEmoteClusters) {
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

  const makeClusterStyle = (pos: ControlPosition, scale: number): CSSProperties => ({
    position: 'absolute',
    left: `${pos.xPct}%`,
    top: `${pos.yPct}%`,
    transform: `translate(-50%, -50%) scale(${scale})`,
    opacity: layout.opacity,
  });

  const activeStickPos =
    layout.floatingStick && !customizing && floatingStickCenter
      ? floatingStickCenter
      : layout.stickPos;

  const stickMag = Math.hypot(stickOffset.x, stickOffset.y) / STICK_MAX_TRAVEL_PX;
  const stickAngleDeg = (Math.atan2(stickOffset.y, stickOffset.x) * 180) / Math.PI;

  const getDragRingClass = (group: ControlGroupId, isRound = false): string => {
    if (!customizing) return '';
    const radius = isRound ? 'rounded-full' : 'rounded-[24px]';
    const ring =
      activeGroup === group
        ? 'ring-2 ring-dashed ring-[#D97706] ring-offset-2 ring-offset-transparent'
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
            ? 'bg-[#D97706] text-[#181715]'
            : 'bg-[#22201D]/95 text-[#F5F5F4] border border-[#3A3631]'
        }`}
      >
        {label}
      </span>
    );
  };

  const activeQuickId = parseQuickEmoteGroup(activeGroup);

  const activeScale = (() => {
    switch (activeGroup) {
      case 'rotate':
        return layout.rotateScale;
      case 'drive':
        return layout.driveScale;
      case 'stick':
        return layout.stickScale;
      case 'dpad':
        return layout.dpadScale;
      case 'shoot':
        return layout.shootScale;
      case 'quickTurn':
        return layout.quickTurnScale;
      case 'reverse':
        return layout.reverseScale;
      case 'autoFire':
        return layout.autoFireScale;
      case 'emote':
        return layout.emoteScale;
      default:
        return activeQuickId ? layout.quickEmoteScales[activeQuickId] : layout.rotateScale;
    }
  })();

  const activeLabel = (() => {
    switch (activeGroup) {
      case 'rotate':
        return 'Rotate';
      case 'drive':
        return 'Drive';
      case 'stick':
        return 'Analog Stick';
      case 'dpad':
        return 'D-Pad';
      case 'shoot':
        return 'Shoot';
      case 'quickTurn':
        return '180° Turn';
      case 'reverse':
        return 'Reverse';
      case 'autoFire':
        return 'Auto-Fire';
      case 'emote':
        return 'Emote';
      default:
        return activeQuickId ? TANK_EMOTE_BY_ID[activeQuickId].shortLabel : 'Rotate';
    }
  })();

  const clusterPills: Array<{ id: ControlGroupId; label: string }> = [
    ...(layout.scheme === 'split'
      ? [
          { id: 'rotate' as ControlGroupId, label: 'Rotate' },
          { id: 'drive' as ControlGroupId, label: 'Drive' },
        ]
      : layout.scheme === 'stick'
        ? [{ id: 'stick' as ControlGroupId, label: 'Analog Stick' }]
        : [{ id: 'dpad' as ControlGroupId, label: 'D-Pad' }]),
    { id: 'shoot', label: 'Shoot' },
    ...(layout.showQuickTurnButton
      ? [{ id: 'quickTurn' as ControlGroupId, label: '180° Turn' }]
      : []),
    ...(layout.showReverseButton
      ? [{ id: 'reverse' as ControlGroupId, label: 'Reverse' }]
      : []),
    ...(layout.showAutoFireButton
      ? [{ id: 'autoFire' as ControlGroupId, label: 'Auto-Fire' }]
      : []),
    ...(layout.showEmoteMenuButton
      ? [{ id: 'emote' as ControlGroupId, label: 'Emote' }]
      : []),
    ...layout.quickEmotes.map((emoteId) => ({
      id: `emote_${emoteId}` as ControlGroupId,
      label: TANK_EMOTE_BY_ID[emoteId].shortLabel,
    })),
  ];

  const isMirrored =
    layout.scheme === 'stick'
      ? layout.stickPos.xPct > 50
      : layout.scheme === 'dpad'
        ? layout.dpadPos.xPct > 50
        : layout.rotatePos.xPct > 50;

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
            backgroundColor: '#181715',
            backgroundImage:
              'linear-gradient(to right, rgba(245,245,244,0.04) 1px, transparent 1px), linear-gradient(to bottom, rgba(245,245,244,0.04) 1px, transparent 1px), radial-gradient(circle at 50% 56%, rgba(44,41,37,0.5) 0%, rgba(24,23,21,0.92) 78%)',
            backgroundSize: '44px 44px, 44px 44px, 100% 100%',
          }}
        >
          <div className="absolute inset-0 flex items-center justify-center pt-16">
            <PreviewTankSilhouette color={playerColor} />
          </div>
        </div>
      )}

      {/* Floating Analog Stick Touch Zone (only while actively playing in stick + floating mode) */}
      {showTankClusters &&
        layout.scheme === 'stick' &&
        layout.floatingStick &&
        !customizing &&
        !paused && (
          <div
            aria-label="Floating Analog Stick Zone"
            onPointerDown={handleFloatingStickPointerDown}
            onPointerMove={handleFloatingStickPointerMove}
            onPointerUp={handleStickPointerEnd}
            onPointerCancel={handleStickPointerEnd}
            onLostPointerCapture={handleStickPointerEnd}
            style={{
              position: 'fixed',
              top: '56px',
              bottom: 0,
              ...(layout.stickPos.xPct <= 50
                ? { left: 0, width: '48%' }
                : { right: 0, width: '48%' }),
            }}
            className="pointer-events-auto touch-none select-none"
          />
        )}

      {/* Compact Top Floating Tabbed Customization Bar */}
      {customizing && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ top: 'max(0.5rem, env(safe-area-inset-top))' }}
          className="pointer-events-auto touch-auto select-none fixed left-1/2 -translate-x-1/2 z-20 w-[min(96vw,496px)] max-h-[46dvh] overflow-y-auto rounded-[18px] border border-[#3A3631] bg-[#181715]/95 p-2.5 text-[#F5F5F4] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_12px_28px_rgba(0,0,0,0.55)] backdrop-blur-md"
        >
          {/* Header Bar */}
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#3A3631]">
            <h2 className="text-xs sm:text-sm font-bold text-[#F5F5F4] tracking-tight leading-none [text-wrap:balance]">
              Customize Controls
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleSwapSides}
                aria-pressed={isMirrored}
                className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                  isMirrored
                    ? 'border-[#D97706] bg-[#D97706]/20 text-[#F5F5F4] hover:bg-[#D97706]/30'
                    : 'border-[#3A3631] bg-[#22201D] text-[#A8A29E] hover:bg-[#2C2925] hover:text-[#F5F5F4]'
                }`}
              >
                Swap Sides
              </button>
              <button
                type="button"
                onClick={handleResetLayout}
                className="rounded-lg border border-[#3A3631] bg-[#22201D] px-2 py-1 text-[11px] font-semibold text-[#A8A29E] transition-[transform,background-color,color] duration-150 ease-out hover:bg-[#2C2925] hover:text-[#F5F5F4] active:scale-[0.98] cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={onCloseCustomize}
                className="rounded-lg bg-[#D97706] px-3 py-1 text-[11px] font-bold text-[#181715] transition-[transform,background-color] duration-150 ease-out hover:bg-[#B45309] active:scale-[0.98] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>

          {/* 3 Compact Tabs */}
          <div
            role="tablist"
            aria-label="Control settings tabs"
            className="mt-2 grid grid-cols-3 gap-1 rounded-[10px] border border-[#3A3631] bg-[#22201D] p-1"
          >
            {(
              [
                { id: 'layout', label: 'Layout' },
                { id: 'extras', label: 'Extras & Emotes' },
                { id: 'style', label: 'Style' },
              ] as const
            ).map((tab) => {
              const active = customizerTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCustomizerTab(tab.id)}
                  className={`rounded-[6px] py-1 text-[11px] font-semibold transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                    active
                      ? 'bg-[#D97706] text-[#181715]'
                      : 'text-[#A8A29E] hover:bg-[#2C2925] hover:text-[#F5F5F4]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* TAB 1: LAYOUT */}
          {customizerTab === 'layout' && (
            <div className="mt-2 space-y-2">
              {/* Control Scheme Pills */}
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-[#A8A29E] shrink-0">
                  Controls
                </span>
                <div
                  role="group"
                  aria-label="Control Scheme"
                  className="grid flex-1 grid-cols-3 gap-1 rounded-[10px] border border-[#3A3631] bg-[#22201D] p-1"
                >
                  {VALID_CONTROL_SCHEMES.map((schemeId) => {
                    const active = layout.scheme === schemeId;
                    return (
                      <button
                        key={schemeId}
                        type="button"
                        onClick={() => {
                          updateLayout((prev) => ({ ...prev, scheme: schemeId }));
                          setActiveGroup(getPrimaryGroupForScheme(schemeId));
                        }}
                        aria-pressed={active}
                        className={`rounded-[6px] px-1.5 py-1 text-[11px] font-semibold transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                          active
                            ? 'bg-[#D97706] text-[#181715]'
                            : 'text-[#A8A29E] hover:bg-[#2C2925] hover:text-[#F5F5F4]'
                        }`}
                      >
                        {SCHEME_LABELS[schemeId]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Inline Analog Stick Tuning */}
              {layout.scheme === 'stick' && (
                <div className="flex flex-wrap items-center gap-2 rounded-[10px] border border-[#3A3631] bg-[#22201D] px-2 py-1.5">
                  <div
                    role="group"
                    aria-label="Stick Steering Mode"
                    className="flex items-center gap-1 rounded-lg border border-[#3A3631] bg-[#181715] p-0.5"
                  >
                    {VALID_STICK_STEERING_MODES.map((steeringId) => {
                      const active = layout.stickSteering === steeringId;
                      return (
                        <button
                          key={steeringId}
                          type="button"
                          onClick={() =>
                            updateLayout((prev) => ({ ...prev, stickSteering: steeringId }))
                          }
                          aria-pressed={active}
                          className={`rounded-[5px] px-2 py-0.5 text-[11px] font-semibold transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                            active
                              ? 'bg-[#D97706] text-[#181715]'
                              : 'text-[#A8A29E] hover:bg-[#2C2925] hover:text-[#F5F5F4]'
                          }`}
                        >
                          {STEERING_LABELS[steeringId]}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    aria-pressed={layout.floatingStick}
                    onClick={() =>
                      updateLayout((prev) => ({
                        ...prev,
                        floatingStick: !prev.floatingStick,
                      }))
                    }
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                      layout.floatingStick
                        ? 'border-[#D97706] bg-[#D97706]/20 text-[#F5F5F4]'
                        : 'border-[#3A3631] bg-[#181715] text-[#A8A29E] hover:bg-[#2C2925] hover:text-[#F5F5F4]'
                    }`}
                  >
                    {layout.floatingStick ? 'Floating' : 'Fixed'}
                  </button>

                  <label className="flex flex-1 min-w-[130px] items-center gap-2">
                    <span className="text-[11px] font-medium text-[#A8A29E] shrink-0">
                      Deadzone
                    </span>
                    <input
                      type="range"
                      min={Math.round(CONTROL_DEADZONE_MIN * 100)}
                      max={Math.round(CONTROL_DEADZONE_MAX * 100)}
                      step={1}
                      value={Math.round(layout.stickDeadzone * 100)}
                      onChange={(e) => {
                        const nextDeadzone = clampControlNumber(
                          Number(e.target.value) / 100,
                          CONTROL_DEADZONE_MIN,
                          CONTROL_DEADZONE_MAX
                        );
                        updateLayout((prev) => ({
                          ...prev,
                          stickDeadzone: nextDeadzone,
                        }));
                      }}
                      className="h-4 w-full accent-[#D97706] cursor-pointer touch-auto"
                    />
                    <span className="w-8 text-right font-mono text-[11px] font-semibold text-[#F5F5F4] tabular-nums">
                      {Math.round(layout.stickDeadzone * 100)}%
                    </span>
                  </label>
                </div>
              )}

              {/* Selected Control Pill Strip + Size Slider */}
              <div className="space-y-1.5">
                <div
                  role="group"
                  aria-label="Selected Control"
                  className="flex flex-wrap items-center gap-1 rounded-[10px] border border-[#3A3631] bg-[#22201D] p-1"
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
                            ? 'bg-[#D97706] text-[#181715]'
                            : 'text-[#A8A29E] hover:bg-[#2C2925] hover:text-[#F5F5F4]'
                        }`}
                      >
                        {pill.label}
                      </button>
                    );
                  })}
                </div>

                <label className="flex items-center gap-2.5 px-0.5">
                  <span className="text-[11px] font-medium text-[#A8A29E] shrink-0">
                    {activeLabel} Size
                  </span>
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
                        switch (activeGroup) {
                          case 'rotate':
                            return { ...prev, rotateScale: nextScale };
                          case 'drive':
                            return { ...prev, driveScale: nextScale };
                          case 'stick':
                            return { ...prev, stickScale: nextScale };
                          case 'dpad':
                            return { ...prev, dpadScale: nextScale };
                          case 'shoot':
                            return { ...prev, shootScale: nextScale };
                          case 'quickTurn':
                            return { ...prev, quickTurnScale: nextScale };
                          case 'reverse':
                            return { ...prev, reverseScale: nextScale };
                          case 'autoFire':
                            return { ...prev, autoFireScale: nextScale };
                          case 'emote':
                            return { ...prev, emoteScale: nextScale };
                          default: {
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
                          }
                        }
                      });
                    }}
                    className="h-4 flex-1 accent-[#D97706] cursor-pointer touch-auto"
                  />
                  <span className="w-10 text-right font-mono text-[11px] font-semibold text-[#F5F5F4] tabular-nums">
                    {Math.round(activeScale * 100)}%
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* TAB 2: EXTRAS & EMOTES */}
          {customizerTab === 'extras' && (
            <div className="mt-2 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-[#A8A29E] mr-0.5">
                  Extra Controls
                </span>
                {(
                  [
                    {
                      key: 'showQuickTurnButton' as const,
                      group: 'quickTurn' as ControlGroupId,
                      label: '+ 180° Turn',
                    },
                    {
                      key: 'showReverseButton' as const,
                      group: 'reverse' as ControlGroupId,
                      label: '+ Reverse',
                    },
                    {
                      key: 'showAutoFireButton' as const,
                      group: 'autoFire' as ControlGroupId,
                      label: '+ Auto-Fire',
                    },
                  ] as const
                ).map((item) => {
                  const enabled = layout[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={enabled}
                      onClick={() => {
                        const nextEnabled = !enabled;
                        updateLayout((prev) => ({
                          ...prev,
                          [item.key]: nextEnabled,
                        }));
                        if (nextEnabled) {
                          setActiveGroup(item.group);
                        } else if (activeGroup === item.group) {
                          setActiveGroup(getPrimaryGroupForScheme(layout.scheme));
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                        enabled
                          ? 'border-[#D97706] bg-[#D97706]/20 text-[#F5F5F4]'
                          : 'border-[#3A3631] bg-[#22201D] text-[#A8A29E] hover:bg-[#2C2925] hover:text-[#F5F5F4]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 border-t border-[#3A3631] pt-2">
                <span className="text-[11px] font-medium text-[#A8A29E] mr-0.5">
                  Emotes
                </span>

                <button
                  type="button"
                  aria-pressed={layout.showEmoteMenuButton}
                  onClick={() => {
                    const nextEnabled = !layout.showEmoteMenuButton;
                    updateLayout((prev) => ({
                      ...prev,
                      showEmoteMenuButton: nextEnabled,
                    }));
                    if (nextEnabled) {
                      setActiveGroup('emote');
                    } else if (activeGroup === 'emote') {
                      setActiveGroup(getPrimaryGroupForScheme(layout.scheme));
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                    layout.showEmoteMenuButton
                      ? 'border-[#D97706] bg-[#D97706]/20 text-[#F5F5F4]'
                      : 'border-[#3A3631] bg-[#22201D] text-[#A8A29E] hover:bg-[#2C2925] hover:text-[#F5F5F4]'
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
                          setActiveGroup(getPrimaryGroupForScheme(layout.scheme));
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                        pinned
                          ? 'border-[#D97706] bg-[#D97706]/20 text-[#F5F5F4]'
                          : 'border-[#3A3631] bg-[#22201D] text-[#A8A29E] hover:bg-[#2C2925] hover:text-[#F5F5F4]'
                      }`}
                    >
                      <EmoteIcon emote={emoteMeta.id} className="w-3.5 h-3.5" />
                      <span>+ {emoteMeta.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: STYLE */}
          {customizerTab === 'style' && (
            <div className="mt-2 space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-[#A8A29E] shrink-0">
                  Button Style
                </span>
                <div
                  role="group"
                  aria-label="Button Style"
                  className="grid flex-1 grid-cols-4 gap-1 rounded-[10px] border border-[#3A3631] bg-[#22201D] p-1"
                >
                  {VALID_CONTROL_STYLES.map((styleId) => {
                    const active = layout.style === styleId;
                    return (
                      <button
                        key={styleId}
                        type="button"
                        onClick={() => updateLayout((prev) => ({ ...prev, style: styleId }))}
                        aria-pressed={active}
                        className={`rounded-[6px] py-1 text-[11px] font-semibold transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                          active
                            ? 'bg-[#D97706] text-[#181715]'
                            : 'text-[#A8A29E] hover:bg-[#2C2925] hover:text-[#F5F5F4]'
                        }`}
                      >
                        {CONTROL_STYLE_LABELS[styleId]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <label className="flex flex-1 items-center gap-2">
                  <span className="text-[11px] font-medium text-[#A8A29E] shrink-0">
                    Opacity
                  </span>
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
                    className="h-4 flex-1 accent-[#D97706] cursor-pointer touch-auto"
                  />
                  <span className="w-10 text-right font-mono text-[11px] font-semibold text-[#F5F5F4] tabular-nums">
                    {Math.round(layout.opacity * 100)}%
                  </span>
                </label>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] font-medium text-[#A8A29E]">
                    Vibration
                  </span>
                  <button
                    type="button"
                    aria-pressed={layout.haptics}
                    onClick={() => {
                      const nextHaptics = !layout.haptics;
                      updateLayout((prev) => ({ ...prev, haptics: nextHaptics }));
                      if (nextHaptics) {
                        triggerControlHaptic(true, 12);
                      }
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.98] cursor-pointer ${
                      layout.haptics
                        ? 'border-[#D97706] bg-[#D97706]/20 text-[#F5F5F4]'
                        : 'border-[#3A3631] bg-[#22201D] text-[#A8A29E] hover:bg-[#2C2925] hover:text-[#F5F5F4]'
                    }`}
                  >
                    {layout.haptics ? 'On' : 'Off'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TANK CONTROLS */}
      {showTankClusters && (
        <>
          {/* SCHEME 1: SPLIT BUTTONS (Rotate + Drive) */}
          {layout.scheme === 'split' && (
            <>
              <div
                data-mobile-control-cluster="true"
                style={makeClusterStyle(layout.rotatePos, layout.rotateScale)}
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

              <div
                data-mobile-control-cluster="true"
                style={makeClusterStyle(layout.drivePos, layout.driveScale)}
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
            </>
          )}

          {/* SCHEME 2: ANALOG STICK */}
          {layout.scheme === 'stick' && (
            <div
              data-mobile-control-cluster="true"
              style={makeClusterStyle(activeStickPos, layout.stickScale)}
              onPointerDown={customizing ? startDrag('stick') : undefined}
              onPointerMove={customizing ? moveDrag : undefined}
              onPointerUp={customizing ? endDrag : undefined}
              onPointerCancel={customizing ? endDrag : undefined}
              onLostPointerCapture={customizing ? endDrag : undefined}
              className={`touch-none select-none p-1 ${
                layout.floatingStick && !customizing ? 'pointer-events-none' : 'pointer-events-auto'
              } ${getDragRingClass('stick', true)}`}
            >
              {renderGroupBadge('stick', 'Analog Stick')}

              <div
                ref={stickPadRef}
                role="slider"
                aria-label="Movement Analog Stick"
                aria-valuetext={stickActive ? 'Active' : 'Centered'}
                onPointerDown={
                  !customizing && !layout.floatingStick ? handleFixedStickPointerDown : undefined
                }
                onPointerMove={
                  !customizing && !layout.floatingStick ? handleFixedStickPointerMove : undefined
                }
                onPointerUp={
                  !customizing && !layout.floatingStick ? handleStickPointerEnd : undefined
                }
                onPointerCancel={
                  !customizing && !layout.floatingStick ? handleStickPointerEnd : undefined
                }
                onLostPointerCapture={
                  !customizing && !layout.floatingStick ? handleStickPointerEnd : undefined
                }
                style={tokens.padBaseStyle}
                className={`relative flex items-center justify-center w-[124px] h-[124px] rounded-full touch-none select-none ${tokens.padBaseClass}`}
              >
                {/* N/E/S/W Directional Tick Marks */}
                <span className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 w-0.5 h-2 rounded-full bg-white/25" />
                <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 w-0.5 h-2 rounded-full bg-white/25" />
                <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 w-2 h-0.5 rounded-full bg-white/25" />
                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-2 h-0.5 rounded-full bg-white/25" />

                {/* Subtle Directional Chevron Highlight While Active */}
                {stickActive && stickMag > 0.14 && (
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{ transform: `rotate(${stickAngleDeg}deg)` }}
                  >
                    <svg
                      viewBox="0 0 16 16"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M5 3L11 8L5 13"
                        stroke={playerColor || '#D97706'}
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>
                )}

                {/* Tactile Inner Thumb Knob */}
                <div
                  style={{
                    ...(stickActive
                      ? tokens.getButtonPressedStyle(playerColor)
                      : tokens.buttonIdleStyle),
                    transform: `translate3d(${stickOffset.x}px, ${stickOffset.y}px, 0)`,
                  }}
                  className={`pointer-events-none flex items-center justify-center w-[48px] h-[48px] rounded-full ${
                    stickActive ? '' : 'transition-transform duration-150 ease-out'
                  } ${stickActive ? tokens.buttonPressedClass : tokens.buttonIdleClass}`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{
                      backgroundColor: stickActive ? tokens.iconPressedColor : tokens.iconIdleColor,
                      opacity: stickActive ? 0.95 : 0.45,
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* SCHEME 3: 4-WAY D-PAD */}
          {layout.scheme === 'dpad' && (
            <div
              data-mobile-control-cluster="true"
              style={makeClusterStyle(layout.dpadPos, layout.dpadScale)}
              onPointerDown={customizing ? startDrag('dpad') : undefined}
              onPointerMove={customizing ? moveDrag : undefined}
              onPointerUp={customizing ? endDrag : undefined}
              onPointerCancel={customizing ? endDrag : undefined}
              onLostPointerCapture={customizing ? endDrag : undefined}
              className={`pointer-events-auto touch-none select-none p-1 ${getDragRingClass('dpad')}`}
            >
              {renderGroupBadge('dpad', 'D-Pad')}

              <div
                ref={dpadPadRef}
                role="group"
                aria-label="4-Way Directional Pad"
                onPointerDown={handleDpadPointerDown}
                onPointerMove={handleDpadPointerMove}
                onPointerUp={handleDpadPointerEnd}
                onPointerCancel={handleDpadPointerEnd}
                onLostPointerCapture={handleDpadPointerEnd}
                style={tokens.padBaseStyle}
                className={`grid grid-cols-3 grid-rows-3 gap-1.5 w-[136px] h-[136px] p-2 rounded-[26px] touch-none select-none ${tokens.padBaseClass}`}
              >
                {/* Up Arm */}
                <div
                  aria-label="Up"
                  aria-pressed={dpadDir.up}
                  style={
                    dpadDir.up ? tokens.getButtonPressedStyle(playerColor) : tokens.buttonIdleStyle
                  }
                  className={`col-start-2 row-start-1 pointer-events-none flex items-center justify-center rounded-lg transition-[transform,background-color,border-color] duration-100 ease-out ${
                    dpadDir.up ? tokens.buttonPressedClass : tokens.buttonIdleClass
                  }`}
                >
                  <DpadArrowIcon
                    direction="up"
                    color={dpadDir.up ? tokens.iconPressedColor : tokens.iconIdleColor}
                  />
                </div>

                {/* Left Arm */}
                <div
                  aria-label="Left"
                  aria-pressed={dpadDir.left}
                  style={
                    dpadDir.left ? tokens.getButtonPressedStyle(playerColor) : tokens.buttonIdleStyle
                  }
                  className={`col-start-1 row-start-2 pointer-events-none flex items-center justify-center rounded-lg transition-[transform,background-color,border-color] duration-100 ease-out ${
                    dpadDir.left ? tokens.buttonPressedClass : tokens.buttonIdleClass
                  }`}
                >
                  <DpadArrowIcon
                    direction="left"
                    color={dpadDir.left ? tokens.iconPressedColor : tokens.iconIdleColor}
                  />
                </div>

                {/* Center Hub */}
                <div className="col-start-2 row-start-2 pointer-events-none flex items-center justify-center">
                  <span className="w-3 h-3 rounded-full bg-white/15 border border-white/15" />
                </div>

                {/* Right Arm */}
                <div
                  aria-label="Right"
                  aria-pressed={dpadDir.right}
                  style={
                    dpadDir.right ? tokens.getButtonPressedStyle(playerColor) : tokens.buttonIdleStyle
                  }
                  className={`col-start-3 row-start-2 pointer-events-none flex items-center justify-center rounded-lg transition-[transform,background-color,border-color] duration-100 ease-out ${
                    dpadDir.right ? tokens.buttonPressedClass : tokens.buttonIdleClass
                  }`}
                >
                  <DpadArrowIcon
                    direction="right"
                    color={dpadDir.right ? tokens.iconPressedColor : tokens.iconIdleColor}
                  />
                </div>

                {/* Down Arm */}
                <div
                  aria-label="Down"
                  aria-pressed={dpadDir.down}
                  style={
                    dpadDir.down ? tokens.getButtonPressedStyle(playerColor) : tokens.buttonIdleStyle
                  }
                  className={`col-start-2 row-start-3 pointer-events-none flex items-center justify-center rounded-lg transition-[transform,background-color,border-color] duration-100 ease-out ${
                    dpadDir.down ? tokens.buttonPressedClass : tokens.buttonIdleClass
                  }`}
                >
                  <DpadArrowIcon
                    direction="down"
                    color={dpadDir.down ? tokens.iconPressedColor : tokens.iconIdleColor}
                  />
                </div>
              </div>
            </div>
          )}

          {/* SHOOT CLUSTER (Tactile FIRE button with radial reload ring) */}
          <div
            data-mobile-control-cluster="true"
            style={makeClusterStyle(layout.shootPos, layout.shootScale)}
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
                  className="absolute inset-2.5 rounded-full bg-[#D97706]/15 pointer-events-none"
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

          {/* EXTRA 1: 180° QUICK TURN BUTTON */}
          {layout.showQuickTurnButton && (
            <div
              data-mobile-control-cluster="true"
              style={makeClusterStyle(layout.quickTurnPos, layout.quickTurnScale)}
              onPointerDown={customizing ? startDrag('quickTurn') : undefined}
              onPointerMove={customizing ? moveDrag : undefined}
              onPointerUp={customizing ? endDrag : undefined}
              onPointerCancel={customizing ? endDrag : undefined}
              onLostPointerCapture={customizing ? endDrag : undefined}
              className={`pointer-events-auto touch-none select-none p-1 ${getDragRingClass('quickTurn', true)}`}
            >
              {renderGroupBadge('quickTurn', '180° Turn')}

              <button
                type="button"
                aria-label="180 Degree Quick Turn"
                disabled={customizing || paused}
                onPointerDown={(e) => {
                  if (customizing || paused) return;
                  e.preventDefault();
                  e.stopPropagation();
                  handleQuickTurnPress();
                }}
                style={
                  quickTurnPressed
                    ? tokens.getButtonPressedStyle(playerColor)
                    : tokens.buttonIdleStyle
                }
                className={`relative flex flex-col items-center justify-center w-[60px] h-[60px] sm:w-[64px] sm:h-[64px] rounded-full touch-none select-none transition-[transform,background-color,border-color] duration-100 ease-out active:scale-[0.95] ${
                  quickTurnPressed ? tokens.buttonPressedClass : tokens.buttonIdleClass
                } ${
                  customizing || paused
                    ? 'pointer-events-none'
                    : 'pointer-events-auto cursor-pointer'
                }`}
              >
                <QuickTurnIcon
                  color={quickTurnPressed ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
                <span
                  className="mt-0.5 text-[10px] font-bold tracking-wide leading-none tabular-nums"
                  style={{
                    color: quickTurnPressed ? tokens.iconPressedColor : '#F5F5F4',
                  }}
                >
                  180°
                </span>
              </button>
            </div>
          )}

          {/* EXTRA 2: HOLD-TO-REVERSE BUTTON */}
          {layout.showReverseButton && (
            <div
              data-mobile-control-cluster="true"
              style={makeClusterStyle(layout.reversePos, layout.reverseScale)}
              onPointerDown={customizing ? startDrag('reverse') : undefined}
              onPointerMove={customizing ? moveDrag : undefined}
              onPointerUp={customizing ? endDrag : undefined}
              onPointerCancel={customizing ? endDrag : undefined}
              onLostPointerCapture={customizing ? endDrag : undefined}
              className={`pointer-events-auto touch-none select-none p-1 ${getDragRingClass('reverse', true)}`}
            >
              {renderGroupBadge('reverse', 'Reverse')}

              <TouchActionButton
                ariaLabel="Hold to Reverse"
                pressed={reversePressed}
                onPressChange={handleReverseChange}
                disabled={customizing || paused}
                accentColor={playerColor}
                styleTokens={tokens}
                variant="pad"
                shape="circle"
                className="w-[60px] h-[60px] sm:w-[64px] sm:h-[64px]"
              >
                <ReverseDoubleChevronIcon
                  color={reversePressed ? tokens.iconPressedColor : tokens.iconIdleColor}
                />
                <span
                  className="mt-0.5 text-[9px] font-bold tracking-wider uppercase leading-none"
                  style={{
                    color: reversePressed ? tokens.iconPressedColor : '#F5F5F4',
                  }}
                >
                  REV
                </span>
              </TouchActionButton>
            </div>
          )}

          {/* EXTRA 3: AUTO-FIRE TOGGLE BUTTON */}
          {layout.showAutoFireButton && (
            <div
              data-mobile-control-cluster="true"
              style={makeClusterStyle(layout.autoFirePos, layout.autoFireScale)}
              onPointerDown={customizing ? startDrag('autoFire') : undefined}
              onPointerMove={customizing ? moveDrag : undefined}
              onPointerUp={customizing ? endDrag : undefined}
              onPointerCancel={customizing ? endDrag : undefined}
              onLostPointerCapture={customizing ? endDrag : undefined}
              className={`pointer-events-auto touch-none select-none p-1 ${getDragRingClass('autoFire', true)}`}
            >
              {renderGroupBadge('autoFire', 'Auto-Fire')}

              <button
                type="button"
                aria-label="Toggle Auto-Fire"
                aria-pressed={autoFireOn}
                disabled={customizing || paused}
                onPointerDown={(e) => {
                  if (customizing || paused) return;
                  e.preventDefault();
                  e.stopPropagation();
                  handleAutoFireToggle();
                }}
                style={
                  autoFireOn
                    ? {
                        background: 'linear-gradient(180deg, rgba(217,119,6,0.34) 0%, rgba(180,83,9,0.26) 100%)',
                        borderColor: '#D97706',
                        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14)',
                      }
                    : tokens.buttonIdleStyle
                }
                className={`relative flex flex-col items-center justify-center w-[60px] h-[60px] sm:w-[64px] sm:h-[64px] rounded-full touch-none select-none transition-[transform,background-color,border-color] duration-150 ease-out active:scale-[0.95] ${
                  autoFireOn
                    ? 'border-2 border-[#D97706] ring-2 ring-[#D97706]/55'
                    : tokens.buttonIdleClass
                } ${
                  customizing || paused
                    ? 'pointer-events-none'
                    : 'pointer-events-auto cursor-pointer'
                }`}
              >
                <AutoFireIcon color={autoFireOn ? '#FDE68A' : tokens.iconIdleColor} />
                <span
                  className="mt-0.5 text-[9px] font-bold tracking-wider uppercase leading-none"
                  style={{
                    color: autoFireOn ? '#FDE68A' : '#F5F5F4',
                  }}
                >
                  AUTO
                </span>
              </button>
            </div>
          )}
        </>
      )}

      {/* TANK EMOTE CLUSTERS */}
      {showEmoteClusters && (
        <>
          {layout.showEmoteMenuButton && (
            <div
              ref={emoteMenuClusterRef}
              data-mobile-control-cluster="true"
              style={makeClusterStyle(layout.emotePos, layout.emoteScale)}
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
                    className={`animate-modal-enter absolute z-50 flex items-center gap-1 rounded-[14px] border border-[#3A3631] bg-[#181715]/95 p-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.55)] backdrop-blur-md ${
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
                        <EmoteIcon emote={opt.id} className="w-4 h-4 text-[#D97706]" />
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

            return (
              <div
                key={emoteId}
                data-mobile-control-cluster="true"
                style={makeClusterStyle(pos, scale)}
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
