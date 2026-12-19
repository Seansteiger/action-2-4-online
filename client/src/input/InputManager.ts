import {
  type GameModeId,
  type PlayerInput,
  SERVER_TICK_HZ,
} from '@action24/shared';
import { socketClient } from '../network/SocketClient';
import type { StickSteeringMode } from './controlLayout';

const UP_KEYS = new Set(['KeyW', 'ArrowUp']);
const DOWN_KEYS = new Set(['KeyS', 'ArrowDown']);
const LEFT_KEYS = new Set(['KeyA', 'ArrowLeft']);
const RIGHT_KEYS = new Set(['KeyD', 'ArrowRight']);
const ACTION_KEYS = new Set(['Space', 'Enter', 'NumpadEnter']);
const GADGET_KEYS = new Set(['KeyE', 'ShiftLeft', 'ShiftRight']);
const GAME_KEYS = new Set([
  ...UP_KEYS,
  ...DOWN_KEYS,
  ...LEFT_KEYS,
  ...RIGHT_KEYS,
  ...ACTION_KEYS,
  ...GADGET_KEYS,
]);

export interface DirectionalStickState {
  active: boolean;
  targetAngle: number;
  magnitude: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function isTextInputActive(): boolean {
  const active = document.activeElement;
  if (!active) {
    return false;
  }
  const tagName = active.tagName;
  return (
    tagName === 'INPUT' ||
    tagName === 'TEXTAREA' ||
    (active as HTMLElement).isContentEditable === true
  );
}

/**
 * Collects keyboard and virtual touch inputs for Tank mode and emits them to the server at tick cadence.
 */
export class InputManager {
  private running = false;
  private intervalId: number | null = null;
  private seq = 0;
  private mode: GameModeId = 'tank';

  private pressedKeys = new Set<string>();
  private virtualTankTurn = 0;
  private virtualTankThrottle = 0;
  private virtualAction = false;
  private virtualGadget = false;
  private virtualReverse = false;
  private autoFire = false;

  private analogArcadeTurn = 0;
  private analogArcadeThrottle = 0;
  private directionalStick: DirectionalStickState = {
    active: false,
    targetAngle: 0,
    magnitude: 0,
  };
  private resolvedTankOverride: { moveX: number; moveY: number } | null = null;
  private quickTurn180Pending = false;
  private lastSentMoveX = 0;
  private lastSentMoveY = 0;
  private lastSentAction = false;
  private lastSentGadget = false;
  private predictedTankAngle: number | undefined = undefined;

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.lastSentMoveX = 0;
    this.lastSentMoveY = 0;
    this.lastSentAction = false;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);

    const intervalMs = 1000 / SERVER_TICK_HZ;
    this.intervalId = window.setInterval(() => {
      this.emitInput();
    }, intervalMs);
  }

  stop(): void {
    if (!this.running) {
      return;
    }
    this.running = false;

    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);

    this.pressedKeys.clear();
    this.autoFire = false;
    this.lastSentMoveX = 0;
    this.lastSentMoveY = 0;
    this.lastSentAction = false;
    this.predictedTankAngle = undefined;
    this.resetTransientInputs();
  }

  /** Clears held keyboard and transient virtual touch inputs without stopping the tick emitter or disarming auto-fire. */
  clearActiveInputs(): void {
    this.pressedKeys.clear();
    this.virtualTankTurn = 0;
    this.virtualTankThrottle = 0;
    this.virtualAction = false;
    this.virtualGadget = false;
    this.virtualReverse = false;
    this.analogArcadeTurn = 0;
    this.analogArcadeThrottle = 0;
    this.directionalStick = { active: false, targetAngle: 0, magnitude: 0 };
    this.resolvedTankOverride = null;
    this.quickTurn180Pending = false;
    this.flushIfInputChanged();
  }

  /** Sets the active game mode ('tank' | 'royale') and resets transient virtual/aim state if changed. */
  setMode(mode: GameModeId): void {
    if (this.mode === mode) {
      return;
    }
    this.mode = mode;
    this.predictedTankAngle = undefined;
    this.resetTransientInputs();
  }

  getMode(): GameModeId {
    return this.mode;
  }

  setTankTurn(val: number): void {
    this.virtualTankTurn = clamp(val, -1, 1);
    this.flushIfInputChanged();
  }

  setTankThrottle(val: number): void {
    this.virtualTankThrottle = clamp(val, -1, 1);
    this.flushIfInputChanged();
  }

  setVirtualAction(active: boolean): void {
    this.virtualAction = Boolean(active);
    this.flushIfInputChanged();
  }

  setVirtualGadget(active: boolean): void {
    this.virtualGadget = Boolean(active);
    this.flushIfInputChanged();
  }

  setAnalogStick(
    x: number,
    y: number,
    steeringMode: StickSteeringMode,
    deadzone = 0.12
  ): void {
    const safeX = Number.isFinite(x) ? x : 0;
    const safeY = Number.isFinite(y) ? y : 0;
    const dz = clamp(deadzone, 0, 0.9);
    const rawMag = Math.hypot(safeX, safeY);

    if (rawMag <= dz) {
      this.analogArcadeTurn = 0;
      this.analogArcadeThrottle = 0;
      this.directionalStick = { active: false, targetAngle: 0, magnitude: 0 };
      this.flushIfInputChanged();
      return;
    }

    const normMag = Math.min(1, (rawMag - dz) / Math.max(0.01, 1 - dz));
    const nx = (safeX / rawMag) * normMag;
    const ny = (safeY / rawMag) * normMag;

    if (steeringMode === 'arcade') {
      this.analogArcadeTurn = clamp(nx, -1, 1);
      this.analogArcadeThrottle = clamp(-ny, -1, 1);
      this.directionalStick = { active: false, targetAngle: 0, magnitude: 0 };
    } else {
      this.analogArcadeTurn = 0;
      this.analogArcadeThrottle = 0;
      this.directionalStick = {
        active: true,
        targetAngle: Math.atan2(ny, nx),
        magnitude: normMag,
      };
    }

    this.flushIfInputChanged();
  }

  getDirectionalStick(): DirectionalStickState {
    return { ...this.directionalStick };
  }

  setResolvedTankOverride(override: { moveX: number; moveY: number } | null): void {
    if (!override) {
      this.resolvedTankOverride = null;
      return;
    }
    this.resolvedTankOverride = {
      moveX: clamp(override.moveX, -1, 1),
      moveY: clamp(override.moveY, -1, 1),
    };
  }

  setVirtualReverse(active: boolean): void {
    this.virtualReverse = Boolean(active);
    this.flushIfInputChanged();
  }

  isVirtualReverse(): boolean {
    return this.virtualReverse;
  }

  setAutoFire(enabled: boolean): void {
    this.autoFire = Boolean(enabled);
    this.flushIfInputChanged();
  }

  isAutoFire(): boolean {
    return this.autoFire;
  }

  triggerQuickTurn180(): void {
    this.quickTurn180Pending = true;
  }

  consumeQuickTurn180(): boolean {
    if (!this.quickTurn180Pending) {
      return false;
    }
    this.quickTurn180Pending = false;
    return true;
  }
  setPredictedTankAngle(angle: number | undefined): void {
    if (angle === undefined || !Number.isFinite(angle)) {
      this.predictedTankAngle = undefined;
      return;
    }
    this.predictedTankAngle = normalizeAngle(angle);
  }

  getCurrentSeq(): number {
    return this.seq;
  }

  flushTankAngle(): void {
    if (!this.running || (this.mode !== 'tank' && this.mode !== 'royale')) {
      return;
    }
    this.emitInput();
  }

  /** Returns current Tank rotation/throttle axes for zero-latency client-side prediction. */
  getCurrentTankInput(): { moveX: number; moveY: number } {
    const kb = this.getKeyboardAxes();
    const kbTurn = clamp(kb.x, -1, 1);
    const kbThrottle = clamp(-kb.y, -1, 1);

    const turn =
      Math.abs(this.virtualTankTurn) > 0.05
        ? this.virtualTankTurn
        : Math.abs(this.analogArcadeTurn) > 0.05
          ? this.analogArcadeTurn
          : kbTurn;

    const throttle =
      this.virtualReverse && kbThrottle <= 0.05
        ? -1
        : Math.abs(this.virtualTankThrottle) > 0.05
          ? this.virtualTankThrottle
          : Math.abs(this.analogArcadeThrottle) > 0.05
            ? this.analogArcadeThrottle
            : kbThrottle;

    return {
      moveX: clamp(turn, -1, 1),
      moveY: clamp(throttle, -1, 1),
    };
  }

  getCurrentInput(): Omit<PlayerInput, 'seq'> {
    const kb = this.getKeyboardAxes();
    const { moveX, moveY } = this.resolvedTankOverride ?? this.getCurrentTankInput();
    const action = kb.action || this.virtualAction || this.autoFire;

    return {
      moveX,
      moveY,
      action,
      ...(this.mode === 'royale'
        ? { gadget: this.virtualGadget || [...GADGET_KEYS].some((key) => this.pressedKeys.has(key)) }
        : {}),
      ...(this.predictedTankAngle !== undefined
        ? {
            desiredAngle: this.predictedTankAngle,
            ...(action ? { fireAngle: this.predictedTankAngle } : {}),
          }
        : {}),
    };
  }

  private getKeyboardAxes(): { x: number; y: number; action: boolean } {
    let x = 0;
    let y = 0;

    for (const code of this.pressedKeys) {
      if (LEFT_KEYS.has(code)) x -= 1;
      if (RIGHT_KEYS.has(code)) x += 1;
      if (UP_KEYS.has(code)) y -= 1;
      if (DOWN_KEYS.has(code)) y += 1;
    }

    let action = false;
    for (const code of ACTION_KEYS) {
      if (this.pressedKeys.has(code)) {
        action = true;
        break;
      }
    }

    return { x, y, action };
  }

  private resetTransientInputs(): void {
    this.virtualTankTurn = 0;
    this.virtualTankThrottle = 0;
    this.virtualAction = false;
    this.virtualGadget = false;
    this.virtualReverse = false;
    this.analogArcadeTurn = 0;
    this.analogArcadeThrottle = 0;
    this.directionalStick = { active: false, targetAngle: 0, magnitude: 0 };
    this.resolvedTankOverride = null;
    this.quickTurn180Pending = false;
    this.predictedTankAngle = undefined;
  }

  private flushIfInputChanged(): void {
    if (!this.running) {
      return;
    }
    const current = this.getCurrentInput();
    const actionTriggered = current.action && !this.lastSentAction;
    if (
      actionTriggered ||
      current.moveX !== this.lastSentMoveX ||
      current.moveY !== this.lastSentMoveY ||
      current.action !== this.lastSentAction ||
      Boolean(current.gadget) !== this.lastSentGadget
    ) {
      this.emitInput(current);
    }
  }

  private emitInput(precomputed?: Omit<PlayerInput, 'seq'>): void {
    const current = precomputed ?? this.getCurrentInput();
    this.lastSentMoveX = current.moveX;
    this.lastSentMoveY = current.moveY;
    this.lastSentAction = current.action;
    this.lastSentGadget = Boolean(current.gadget);
    this.seq += 1;
    socketClient.sendInput({
      seq: this.seq,
      ...current,
    });
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (isTextInputActive()) {
      return;
    }

    const code = e.code;
    if (!GAME_KEYS.has(code)) {
      return;
    }

    e.preventDefault();
    this.pressedKeys.add(code);
    this.flushIfInputChanged();
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.pressedKeys.delete(e.code);
    this.flushIfInputChanged();
  };

  private handleBlur = (): void => {
    this.pressedKeys.clear();
    this.resetTransientInputs();
    this.flushIfInputChanged();
  };
}

export const inputManager = new InputManager();
