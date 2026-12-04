import {
  type GameModeId,
  type PlayerInput,
  SERVER_TICK_HZ,
} from '@action24/shared';
import { socketClient } from '../network/SocketClient';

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

const SOCCER_KB_MIN_POWER = 0.3;
const SOCCER_KB_MAX_POWER = 1.0;
const SOCCER_KB_CHARGE_MS = 650;
const FLICK_EMIT_COUNT = 3;

export interface SoccerPreview {
  active: boolean;
  angle: number;
  power: number;
}

interface PendingFlick {
  seq: number;
  angle: number;
  power: number;
  remainingEmits: number;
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
 * Collects keyboard, virtual touch, and slingshot drag inputs across Tank,
 * Race, and Soccer modes and emits them to the server at tick cadence.
 */
export class InputManager {
  private running = false;
  private intervalId: number | null = null;
  private seq = 0;
  private mode: GameModeId = 'tank';

  private pressedKeys = new Set<string>();
  private virtualStickX = 0;
  private virtualStickY = 0;
  private virtualTankTurn = 0;
  private virtualTankThrottle = 0;
  private virtualRaceSteer = 0;
  private virtualAction = false;
  private virtualGadget = false;
  private lastSentMoveX = 0;
  private lastSentMoveY = 0;
  private lastSentAction = false;
  private lastSentGadget = false;
  private predictedTankAngle: number | undefined = undefined;

  private soccerAimAngle: number | undefined = undefined;
  private soccerAimPower = 0;
  private flickSeq = 0;
  private pendingFlick: PendingFlick | null = null;

  private defaultKbAimAngle = 0;
  private hasExplicitDefaultAim = false;
  private hasManualKbAim = false;
  private lastKbAimAngle = 0;
  private kbChargeActive = false;
  private kbChargePower = 0;
  private kbChargeStartedAt = 0;

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.lastSentMoveX = 0;
    this.lastSentMoveY = 0;
    this.lastSentAction = false;
    this.syncDefaultAimFromSocket();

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
    this.hasExplicitDefaultAim = false;
    this.defaultKbAimAngle = 0;
    this.lastSentMoveX = 0;
    this.lastSentMoveY = 0;
    this.lastSentAction = false;
    this.predictedTankAngle = undefined;
    this.resetTransientInputs();
  }

  /** Clears any held keyboard or virtual touch inputs without stopping the tick emitter. */
  clearActiveInputs(): void {
    this.pressedKeys.clear();
    this.virtualStickX = 0;
    this.virtualStickY = 0;
    this.virtualTankTurn = 0;
    this.virtualTankThrottle = 0;
    this.virtualRaceSteer = 0;
    this.virtualAction = false;
    this.virtualGadget = false;
    this.soccerAimAngle = undefined;
    this.soccerAimPower = 0;
    this.pendingFlick = null;
    this.kbChargeActive = false;
    this.kbChargePower = 0;
    this.kbChargeStartedAt = 0;
    this.flushIfInputChanged();
  }

  /** Switches the active game mode and clears transient virtual/aim state when it changes. */
  setMode(mode: GameModeId): void {
    if (this.mode === mode) {
      return;
    }
    this.mode = mode;
    this.predictedTankAngle = undefined;
    this.resetTransientInputs();
    this.syncDefaultAimFromSocket();
  }

  /** Sets the fallback keyboard aim angle used in Soccer mode before any direction key is pressed. */
  setDefaultAimAngle(angle: number): void {
    if (!Number.isFinite(angle)) {
      return;
    }
    this.defaultKbAimAngle = angle;
    this.hasExplicitDefaultAim = true;
    this.lastKbAimAngle = angle;
  }

  getMode(): GameModeId {
    return this.mode;
  }

  setVirtualStick(x: number, y: number): void {
    let clampedX = clamp(x, -1, 1);
    let clampedY = clamp(y, -1, 1);
    const mag = Math.hypot(clampedX, clampedY);
    if (mag > 1) {
      clampedX /= mag;
      clampedY /= mag;
    }
    this.virtualStickX = clampedX;
    this.virtualStickY = clampedY;
    this.flushIfInputChanged();
  }

  setTankTurn(val: number): void {
    this.virtualTankTurn = clamp(val, -1, 1);
    this.flushIfInputChanged();
  }

  setTankThrottle(val: number): void {
    this.virtualTankThrottle = clamp(val, -1, 1);
    this.flushIfInputChanged();
  }

  setRaceSteer(val: number): void {
    this.virtualRaceSteer = clamp(val, -1, 1);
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
    if (!this.running || this.mode !== 'tank') {
      return;
    }
    this.emitInput();
  }

  /** Stores live slingshot aim preview for 60 FPS rendering and 30 Hz server sync. */
  setSoccerAim(angle: number | undefined, power: number): void {
    if (angle === undefined || !Number.isFinite(angle) || !Number.isFinite(power) || power <= 0) {
      this.soccerAimAngle = undefined;
      this.soccerAimPower = 0;
      return;
    }
    this.soccerAimAngle = angle;
    this.soccerAimPower = clamp(power, 0, 1);
  }

  /** Queues a slingshot flick release and transmits immediately for zero-latency feel. */
  triggerSoccerFlick(angle: number, power: number): void {
    if (!Number.isFinite(angle) || !Number.isFinite(power)) {
      return;
    }
    const clampedPower = clamp(power, 0, 1);
    this.flickSeq += 1;
    this.pendingFlick = {
      seq: this.flickSeq,
      angle,
      power: clampedPower,
      remainingEmits: FLICK_EMIT_COUNT,
    };
    this.soccerAimAngle = undefined;
    this.soccerAimPower = 0;
    this.kbChargeActive = false;
    this.kbChargePower = 0;

    if (this.running) {
      this.emitInput();
    }
  }

  /** Returns the local player's active slingshot aim arrow state for 60 FPS canvas drawing. */
  getSoccerPreview(): SoccerPreview {
    if (this.mode !== 'soccer') {
      return { active: false, angle: 0, power: 0 };
    }
    if (this.soccerAimAngle !== undefined && this.soccerAimPower > 0) {
      return {
        active: true,
        angle: this.soccerAimAngle,
        power: this.soccerAimPower,
      };
    }
    if (this.kbChargeActive) {
      this.updateKbCharge();
      return {
        active: true,
        angle: this.lastKbAimAngle,
        power: this.kbChargePower,
      };
    }
    return { active: false, angle: 0, power: 0 };
  }

  /** Returns current Tank rotation/throttle axes for zero-latency client-side prediction. */
  getCurrentTankInput(): { moveX: number; moveY: number } {
    const kb = this.getKeyboardAxes();
    const kbTurn = clamp(kb.x, -1, 1);
    const kbThrottle = clamp(-kb.y, -1, 1);
    const useVirtualTurn = Math.abs(this.virtualTankTurn) > 0.05;
    const useVirtualThrottle = Math.abs(this.virtualTankThrottle) > 0.05;

    return {
      moveX: clamp(useVirtualTurn ? this.virtualTankTurn : kbTurn, -1, 1),
      moveY: clamp(useVirtualThrottle ? this.virtualTankThrottle : kbThrottle, -1, 1),
    };
  }

  getCurrentInput(): Omit<PlayerInput, 'seq'> {
    if (this.mode === 'tank' || this.mode === 'royale') {
      const kb = this.getKeyboardAxes();
      const { moveX, moveY } = this.getCurrentTankInput();
      const action = kb.action || this.virtualAction;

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

    const kb = this.getKeyboardAxes();

    if (this.mode === 'race') {
      const kbSteer = clamp(kb.x, -1, 1);
      const kbBrake = kb.y > 0 ? -1 : 0;
      const useVirtualSteer = Math.abs(this.virtualRaceSteer) > 0.05;
      const useLegacyStick =
        !useVirtualSteer && Math.hypot(this.virtualStickX, this.virtualStickY) > 0.05;

      const moveX = clamp(
        useVirtualSteer ? this.virtualRaceSteer : useLegacyStick ? this.virtualStickX : kbSteer,
        -1,
        1
      );
      const moveY = clamp(
        useLegacyStick && this.virtualStickY > 0.25 ? -1 : kbBrake,
        -1,
        1
      );

      return {
        moveX,
        moveY,
        action: kb.action || this.virtualAction,
      };
    }

    // Soccer mode: WASD/Arrows provide slow nudge + aim angle; drag/Space provides slingshot aim & flick
    let nudgeX = kb.x;
    let nudgeY = kb.y;
    const kbMag = Math.hypot(nudgeX, nudgeY);
    if (kbMag > 1) {
      nudgeX /= kbMag;
      nudgeY /= kbMag;
    }
    if (kbMag > 0) {
      this.hasManualKbAim = true;
      this.lastKbAimAngle = Math.atan2(nudgeY, nudgeX);
    }

    const preview = this.getSoccerPreview();
    return {
      moveX: clamp(nudgeX, -1, 1),
      moveY: clamp(nudgeY, -1, 1),
      action: kb.action || this.virtualAction,
      ...(preview.active
        ? {
            aimAngle: preview.angle,
            aimPower: preview.power,
          }
        : {}),
      ...(this.pendingFlick
        ? {
            flickAngle: this.pendingFlick.angle,
            flickPower: this.pendingFlick.power,
            flickSeq: this.pendingFlick.seq,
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

  private syncDefaultAimFromSocket(): void {
    if (this.hasExplicitDefaultAim) {
      return;
    }
    const team = socketClient.getLocalTeam?.() ?? null;
    if (team === 1) {
      this.defaultKbAimAngle = Math.PI;
    } else if (team === 0) {
      this.defaultKbAimAngle = 0;
    }
    if (!this.hasManualKbAim) {
      this.lastKbAimAngle = this.defaultKbAimAngle;
    }
  }

  private updateLastKbAimAngleFromKeys(): void {
    const { x, y } = this.getKeyboardAxes();
    if (x !== 0 || y !== 0) {
      this.hasManualKbAim = true;
      this.lastKbAimAngle = Math.atan2(y, x);
    }
  }

  private updateKbCharge(): void {
    if (!this.kbChargeActive) {
      return;
    }
    const elapsed = Math.max(0, performance.now() - this.kbChargeStartedAt);
    const ratio = Math.min(1, elapsed / SOCCER_KB_CHARGE_MS);
    this.kbChargePower = clamp(
      SOCCER_KB_MIN_POWER + ratio * (SOCCER_KB_MAX_POWER - SOCCER_KB_MIN_POWER),
      SOCCER_KB_MIN_POWER,
      SOCCER_KB_MAX_POWER
    );
  }

  private hasAnyActionKeyPressed(): boolean {
    for (const code of ACTION_KEYS) {
      if (this.pressedKeys.has(code)) {
        return true;
      }
    }
    return false;
  }

  private resetTransientInputs(): void {
    this.virtualStickX = 0;
    this.virtualStickY = 0;
    this.virtualTankTurn = 0;
    this.virtualTankThrottle = 0;
    this.virtualRaceSteer = 0;
    this.virtualAction = false;
    this.virtualGadget = false;
    this.soccerAimAngle = undefined;
    this.soccerAimPower = 0;
    this.pendingFlick = null;
    this.kbChargeActive = false;
    this.kbChargePower = 0;
    this.kbChargeStartedAt = 0;
    this.hasManualKbAim = false;
    this.lastKbAimAngle = this.defaultKbAimAngle;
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
    if (this.pendingFlick) {
      this.pendingFlick.remainingEmits -= 1;
      if (this.pendingFlick.remainingEmits <= 0) {
        this.pendingFlick = null;
      }
    }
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
    const wasDown = this.pressedKeys.has(code);
    this.pressedKeys.add(code);

    if (this.mode === 'soccer') {
      this.syncDefaultAimFromSocket();
      this.updateLastKbAimAngleFromKeys();
      if (!wasDown && ACTION_KEYS.has(code) && !this.kbChargeActive) {
        this.kbChargeActive = true;
        this.kbChargeStartedAt = performance.now();
        this.kbChargePower = SOCCER_KB_MIN_POWER;
        if (this.running) {
          this.emitInput();
        }
        return;
      }
      this.flushIfInputChanged();
      return;
    }

    this.flushIfInputChanged();
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    this.pressedKeys.delete(code);

    if (this.mode === 'soccer') {
      this.syncDefaultAimFromSocket();
      this.updateLastKbAimAngleFromKeys();
      if (ACTION_KEYS.has(code) && this.kbChargeActive && !this.hasAnyActionKeyPressed()) {
        this.updateKbCharge();
        this.triggerSoccerFlick(this.lastKbAimAngle, this.kbChargePower);
        return;
      }
    }

    this.flushIfInputChanged();
  };

  private handleBlur = (): void => {
    this.pressedKeys.clear();
    this.resetTransientInputs();
    this.flushIfInputChanged();
  };
}

export const inputManager = new InputManager();
