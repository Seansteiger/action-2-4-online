import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { type GameModeId, PLAYER_COLORS } from '@action24/shared';
import { inputManager } from './InputManager';

export interface MobileControlsProps {
  mode: GameModeId;
  playerColor?: string;
  reloadPct?: number;
  forceShow?: boolean;
}

const JOYSTICK_MAX_RADIUS = 46;

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

interface TouchButtonProps {
  ariaLabel: string;
  pressed: boolean;
  onPressChange: (pressed: boolean) => void;
  playerColor: string;
  className?: string;
  shape?: 'square' | 'circle' | 'dock';
  children: ReactNode;
}

function TouchButton({
  ariaLabel,
  pressed,
  onPressChange,
  playerColor,
  className = '',
  shape = 'square',
  children,
}: TouchButtonProps): JSX.Element {
  const pointerIdRef = useRef<number | null>(null);
  const onPressChangeRef = useRef(onPressChange);
  onPressChangeRef.current = onPressChange;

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
    if (pointerIdRef.current !== null) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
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
    shape === 'circle' ? 'rounded-full' : shape === 'dock' ? 'rounded-2xl' : 'rounded-xl';

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={pressed}
      onPointerDown={handlePointerDown}
      onPointerUp={releasePointer}
      onPointerCancel={releasePointer}
      onLostPointerCapture={releasePointer}
      style={{
        borderColor: pressed ? playerColor : undefined,
        boxShadow: pressed ? `inset 0 0 0 1px ${playerColor}` : undefined,
      }}
      className={`relative flex flex-col items-center justify-center border-2 border-white/25 backdrop-blur-sm pointer-events-auto touch-none select-none transition-transform duration-75 ${radiusClass} ${
        pressed ? 'scale-95 bg-black/75' : 'bg-black/55'
      } ${className}`}
    >
      {children}
    </button>
  );
}

function CrosshairIcon({ color }: { color: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="w-7 h-7 sm:w-8 sm:h-8" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="6.5" stroke={color} strokeWidth="2.2" />
      <circle cx="12" cy="12" r="1.5" fill={color} />
      <path
        d="M12 2.5V5.5M12 18.5V21.5M2.5 12H5.5M18.5 12H21.5"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CurvedSteerIcon({
  direction,
  color,
}: {
  direction: 'left' | 'right';
  color: string;
}): JSX.Element {
  return (
    <svg
      viewBox="0 0 32 32"
      className={`w-11 h-11 sm:w-12 sm:h-12 ${direction === 'right' ? '-scale-x-100' : ''}`}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 9L6.5 14.5L12 20"
        stroke={color}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7.5 14.5H17C21.7 14.5 25.5 18.3 25.5 23V25"
        stroke={color}
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function RotateIcon({
  direction,
  color,
}: {
  direction: 'ccw' | 'cw';
  color: string;
}): JSX.Element {
  return (
    <svg
      viewBox="0 0 32 32"
      className={`w-8 h-8 sm:w-10 sm:h-10 ${direction === 'cw' ? '-scale-x-100' : ''}`}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M11 8.5L6.5 13L11 17.5"
        stroke={color}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7.5 13H17.5C21.9 13 25.5 16.6 25.5 21C25.5 23.4 24.4 25.6 22.6 27"
        stroke={color}
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function DoubleChevronIcon({
  direction,
  color,
}: {
  direction: 'back' | 'forward';
  color: string;
}): JSX.Element {
  return (
    <svg
      viewBox="0 0 32 32"
      className={`w-7 h-7 sm:w-9 sm:h-9 ${direction === 'forward' ? '-scale-x-100' : ''}`}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M15.5 8.5L8 16L15.5 23.5"
        stroke={color}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M23.5 8.5L16 16L23.5 23.5"
        stroke={color}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function MobileControls({
  mode,
  playerColor = PLAYER_COLORS[0],
  reloadPct = 1,
  forceShow = false,
}: MobileControlsProps): JSX.Element | null {
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(detectTouchDevice);

  const [tankPressed, setTankPressed] = useState({
    left: false,
    right: false,
    back: false,
    forward: false,
    fire: false,
  });
  const tankPressedRef = useRef(tankPressed);
  const [racePressed, setRacePressed] = useState({ left: false, right: false, boost: false });
  const racePressedRef = useRef(racePressed);

  useEffect(() => {
    setIsTouchDevice(detectTouchDevice());
  }, []);

  useEffect(() => {
    const resetTank = { left: false, right: false, back: false, forward: false, fire: false };
    tankPressedRef.current = resetTank;
    setTankPressed(resetTank);

    const resetRace = { left: false, right: false, boost: false };
    racePressedRef.current = resetRace;
    setRacePressed(resetRace);

    inputManager.setVirtualStick(0, 0);
    inputManager.setTankTurn(0);
    inputManager.setTankThrottle(0);
    inputManager.setRaceSteer(0);
    inputManager.setVirtualAction(false);
  }, [mode]);

  const handleTankButton = useCallback(
    (key: keyof typeof tankPressedRef.current, active: boolean) => {
      const next = { ...tankPressedRef.current, [key]: active };
      tankPressedRef.current = next;
      setTankPressed(next);
      if (key === 'fire') {
        inputManager.setVirtualAction(next.fire);
      } else if (key === 'left' || key === 'right') {
        inputManager.setTankTurn((next.right ? 1 : 0) - (next.left ? 1 : 0));
      } else {
        inputManager.setTankThrottle((next.forward ? 1 : 0) - (next.back ? 1 : 0));
      }
    },
    []
  );

  const handleRaceButton = useCallback(
    (key: keyof typeof racePressedRef.current, active: boolean) => {
      const next = { ...racePressedRef.current, [key]: active };
      racePressedRef.current = next;
      setRacePressed(next);
      if (key === 'boost') {
        inputManager.setVirtualAction(next.boost);
      } else {
        inputManager.setRaceSteer((next.right ? 1 : 0) - (next.left ? 1 : 0));
      }
    },
    []
  );

  if ((!isTouchDevice && !forceShow) || mode === 'soccer') {
    return null;
  }

  const clampedReload = Math.max(0, Math.min(1, reloadPct));
  const isReloaded = clampedReload >= 0.999;
  const ringRadius = 38;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - clampedReload);

  return (
    <div
      className="fixed inset-0 z-30 pointer-events-none touch-none select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {mode === 'tank' && (
        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between px-3 pb-16 sm:px-6 sm:pb-16 lg:px-7 lg:pb-16">
          {/* Bottom-left: Rotate CCW / CW */}
          <div className="flex items-end gap-2 sm:gap-2.5">
            <TouchButton
              ariaLabel="Rotate Left"
              pressed={tankPressed.left}
              onPressChange={(active) => handleTankButton('left', active)}
              playerColor={playerColor}
              shape="dock"
              className="w-14 h-14 sm:w-16 sm:h-16 lg:w-20 lg:h-20"
            >
              <RotateIcon direction="ccw" color="#FFFFFF" />
            </TouchButton>

            <TouchButton
              ariaLabel="Rotate Right"
              pressed={tankPressed.right}
              onPressChange={(active) => handleTankButton('right', active)}
              playerColor={playerColor}
              shape="dock"
              className="w-14 h-14 sm:w-16 sm:h-16 lg:w-20 lg:h-20"
            >
              <RotateIcon direction="cw" color="#FFFFFF" />
            </TouchButton>
          </div>

          {/* Bottom-right: Reverse [ << ], Forward [ >> ], and FIRE with radial 4s reload */}
          <div className="flex items-end gap-2 sm:gap-2.5">
            <TouchButton
              ariaLabel="Reverse"
              pressed={tankPressed.back}
              onPressChange={(active) => handleTankButton('back', active)}
              playerColor={playerColor}
              shape="dock"
              className="w-14 h-14 sm:w-16 sm:h-16 lg:w-18 lg:h-20"
            >
              <DoubleChevronIcon direction="back" color="#FFFFFF" />
            </TouchButton>

            <TouchButton
              ariaLabel="Drive Forward"
              pressed={tankPressed.forward}
              onPressChange={(active) => handleTankButton('forward', active)}
              playerColor={playerColor}
              shape="dock"
              className="w-14 h-14 sm:w-16 sm:h-16 lg:w-18 lg:h-20"
            >
              <DoubleChevronIcon direction="forward" color="#FFFFFF" />
            </TouchButton>

            <TouchButton
              ariaLabel="Fire"
              pressed={tankPressed.fire}
              onPressChange={(active) => handleTankButton('fire', active)}
              playerColor={playerColor}
              shape="circle"
              className={`w-18 h-18 sm:w-20 sm:h-20 lg:w-24 lg:h-24 transition-opacity ${
                isReloaded ? 'opacity-100' : 'opacity-70'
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

              {/* Dimmed fill cooldown overlay while reloading */}
              {!isReloaded && (
                <div
                  className="absolute inset-2 rounded-full bg-amber-400/15 pointer-events-none"
                  style={{
                    transform: `scale(${0.25 + clampedReload * 0.75})`,
                  }}
                />
              )}

              <CrosshairIcon color={isReloaded ? '#FFFFFF' : '#FCD34D'} />
              <span className="mt-0.5 text-[10px] font-black tracking-wider text-white/95 leading-none">
                {isReloaded ? 'FIRE' : `${Math.round(clampedReload * 100)}%`}
              </span>
            </TouchButton>
          </div>
        </div>
      )}

      {mode === 'race' && (
        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between px-4 pb-16 sm:px-7 sm:pb-16 lg:pb-16">
          <TouchButton
            ariaLabel="Turn Left"
            pressed={racePressed.left}
            onPressChange={(active) => handleRaceButton('left', active)}
            playerColor={playerColor}
            shape="dock"
            className="w-22 h-22 sm:w-26 sm:h-26"
          >
            <CurvedSteerIcon direction="left" color={playerColor} />
          </TouchButton>

          <div className="flex items-end gap-3">
            <TouchButton
              ariaLabel="Nitro Boost"
              pressed={racePressed.boost}
              onPressChange={(active) => handleRaceButton('boost', active)}
              playerColor="#38BDF8"
              shape="circle"
              className="w-16 h-16 sm:w-18 sm:h-18"
            >
              <span className="text-xs font-black tracking-wider text-sky-300 uppercase">
                BOOST
              </span>
            </TouchButton>

            <TouchButton
              ariaLabel="Turn Right"
              pressed={racePressed.right}
              onPressChange={(active) => handleRaceButton('right', active)}
              playerColor={playerColor}
              shape="dock"
              className="w-22 h-22 sm:w-26 sm:h-26"
            >
              <CurvedSteerIcon direction="right" color={playerColor} />
            </TouchButton>
          </div>
        </div>
      )}
    </div>
  );
}
