import Matter from 'matter-js';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DEFAULT_ROOM_SETTINGS,
  distanceToTrackCenterline,
  RACE_CONFIG,
  RACE_HANDLING_CONFIG,
  RACE_TRACKS,
  type EntityState,
  type GameEvent,
  type GameSnapshot,
  type PlayerInfo,
  type PlayerInput,
  type RaceHandlingPreset,
  type RaceTrackDef,
  type RoomPhase,
  type RoomSettings,
} from '@action24/shared';
import type { IGameMode } from './IGameMode.js';

interface CarState {
  player: PlayerInfo;
  body: Matter.Body;
  angle: number;
  boostPct: number;
  boostActiveTimerMs: number;
  boostCooldownTimerMs: number;
  isDrifting: boolean;
  nextCheckpoint: number;
  completedLaps: number;
  bounceEventCooldownMs: number;
  input: PlayerInput;
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clampInput(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

export class RaceMode implements IGameMode {
  private engine!: Matter.Engine;
  private track: RaceTrackDef = RACE_TRACKS.speedway;
  private handlingId: RaceHandlingPreset = 'formula';
  private handling = RACE_HANDLING_CONFIG.formula;
  private totalLaps: number = RACE_CONFIG.totalLaps;

  private cars = new Map<string, CarState>();
  private bodyToCar = new Map<number, CarState>();
  private wallBodies: Matter.Body[] = [];
  private stepEvents: GameEvent[] = [];
  private lastEvents: GameEvent[] = [];
  private winnerText: string | undefined;

  init(players: PlayerInfo[], settings: RoomSettings = DEFAULT_ROOM_SETTINGS): void {
    this.destroy();

    const resolved: RoomSettings = { ...DEFAULT_ROOM_SETTINGS, ...settings };
    this.track = RACE_TRACKS[resolved.raceTrack] ?? RACE_TRACKS.speedway;
    this.handlingId =
      resolved.raceHandling in RACE_HANDLING_CONFIG ? resolved.raceHandling : 'formula';
    this.handling = RACE_HANDLING_CONFIG[this.handlingId];
    this.totalLaps = Math.max(1, resolved.raceTotalLaps ?? RACE_CONFIG.totalLaps);

    this.engine = Matter.Engine.create();
    this.engine.gravity.x = 0;
    this.engine.gravity.y = 0;

    this.cars.clear();
    this.bodyToCar.clear();
    this.wallBodies = [];
    this.stepEvents = [];
    this.lastEvents = [];
    this.winnerText = undefined;

    this.buildTrackBarriers();
    this.spawnCars(players);
    this.registerCollisions();
  }

  private buildTrackBarriers(): void {
    const samples = this.track.samples;
    const count = samples.length;
    const wallThickness = 12;
    const centerOffset = this.track.barrierOffset + wallThickness / 2;
    const minClearance = this.track.roadHalfWidth + 6;

    for (let i = 0; i < count; i++) {
      const a = samples[i];
      const b = samples[(i + 1) % count];

      for (const side of [-1, 1] as const) {
        const ax = a.x + a.nx * side * centerOffset;
        const ay = a.y + a.ny * side * centerOffset;
        const bx = b.x + b.nx * side * centerOffset;
        const by = b.y + b.ny * side * centerOffset;
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;

        if (
          distanceToTrackCenterline(this.track, ax, ay) < minClearance ||
          distanceToTrackCenterline(this.track, bx, by) < minClearance ||
          distanceToTrackCenterline(this.track, mx, my) < minClearance
        ) {
          continue;
        }

        const dx = bx - ax;
        const dy = by - ay;
        const segLen = Math.hypot(dx, dy);
        if (segLen < 1) continue;

        const width = Math.max(8, segLen + 3);
        const body = Matter.Bodies.rectangle(mx, my, width, wallThickness, {
          isStatic: true,
          angle: Math.atan2(dy, dx),
          chamfer: { radius: 3 },
          friction: 0,
          frictionStatic: 0,
          restitution: 0.15,
          label: 'wall',
        });
        Matter.Composite.add(this.engine.world, body);
        this.wallBodies.push(body);
      }
    }

    const safety = 40;
    const safetyWalls = [
      Matter.Bodies.rectangle(ARENA_WIDTH / 2, -safety / 2, ARENA_WIDTH + safety * 2, safety, {
        isStatic: true,
        friction: 0,
        restitution: 0.15,
        label: 'wall',
      }),
      Matter.Bodies.rectangle(ARENA_WIDTH / 2, ARENA_HEIGHT + safety / 2, ARENA_WIDTH + safety * 2, safety, {
        isStatic: true,
        friction: 0,
        restitution: 0.15,
        label: 'wall',
      }),
      Matter.Bodies.rectangle(-safety / 2, ARENA_HEIGHT / 2, safety, ARENA_HEIGHT, {
        isStatic: true,
        friction: 0,
        restitution: 0.15,
        label: 'wall',
      }),
      Matter.Bodies.rectangle(ARENA_WIDTH + safety / 2, ARENA_HEIGHT / 2, safety, ARENA_HEIGHT, {
        isStatic: true,
        friction: 0,
        restitution: 0.15,
        label: 'wall',
      }),
    ];
    Matter.Composite.add(this.engine.world, safetyWalls);
    this.wallBodies.push(...safetyWalls);
  }

  private spawnCars(players: PlayerInfo[]): void {
    const samples = this.track.samples;
    const count = samples.length;

    const gridDefs: ReadonlyArray<{ sampleIdx: number; lateral: number }> = [
      { sampleIdx: count - 2, lateral: -22 },
      { sampleIdx: count - 2, lateral: 22 },
      { sampleIdx: count - 12, lateral: -22 },
      { sampleIdx: count - 12, lateral: 22 },
      { sampleIdx: count - 22, lateral: -22 },
      { sampleIdx: count - 22, lateral: 22 },
    ];

    for (const player of players) {
      const slotDef = gridDefs[player.slot % gridDefs.length];
      const sample = samples[slotDef.sampleIdx];
      const spawnX = sample.x + sample.nx * slotDef.lateral;
      const spawnY = sample.y + sample.ny * slotDef.lateral;
      const angle = Math.atan2(sample.ty, sample.tx);

      const body = Matter.Bodies.circle(spawnX, spawnY, RACE_CONFIG.carRadius, {
        friction: 0.02,
        frictionStatic: 0,
        frictionAir: 0,
        restitution: 0.25,
        inertia: Infinity,
        label: 'car',
      });
      Matter.Body.setAngle(body, angle);
      Matter.Composite.add(this.engine.world, body);

      const state: CarState = {
        player,
        body,
        angle,
        boostPct: 100,
        boostActiveTimerMs: 0,
        boostCooldownTimerMs: 0,
        isDrifting: false,
        nextCheckpoint: 0,
        completedLaps: 0,
        bounceEventCooldownMs: 0,
        input: { seq: 0, moveX: 0, moveY: 0, action: false },
      };
      this.cars.set(player.id, state);
      this.bodyToCar.set(body.id, state);
    }
  }

  private registerCollisions(): void {
    Matter.Events.on(this.engine, 'collisionStart', (event) => {
      for (const pair of event.pairs) {
        const carA = this.bodyToCar.get(pair.bodyA.id);
        const carB = this.bodyToCar.get(pair.bodyB.id);

        if (carA && pair.bodyB.label === 'wall') {
          this.maybeEmitWallBump(carA);
        } else if (carB && pair.bodyA.label === 'wall') {
          this.maybeEmitWallBump(carB);
        }
      }
    });
  }

  private maybeEmitWallBump(car: CarState): void {
    if (car.bounceEventCooldownMs > 0) return;
    const speed = Math.hypot(car.body.velocity.x, car.body.velocity.y);
    if (speed > 2.6) {
      car.bounceEventCooldownMs = 220;
      this.stepEvents.push({
        type: 'bounce',
        x: car.body.position.x,
        y: car.body.position.y,
        ownerId: car.player.id,
      });
    }
  }

  applyInput(playerId: string, input: PlayerInput): void {
    const car = this.cars.get(playerId);
    if (!car) return;
    car.input = {
      seq: Number.isFinite(input.seq) ? input.seq : 0,
      moveX: clampInput(input.moveX),
      moveY: clampInput(input.moveY),
      action: Boolean(input.action),
    };
  }

  removePlayer(playerId: string): void {
    const car = this.cars.get(playerId);
    if (!car) return;
    Matter.Composite.remove(this.engine.world, car.body);
    this.bodyToCar.delete(car.body.id);
    this.cars.delete(playerId);
  }

  private checkCheckpoints(car: CarState): void {
    if (this.winnerText) return;

    const cpIndices = this.track.checkpointIndices;
    const cpSampleIdx = cpIndices[car.nextCheckpoint];
    const samples = this.track.samples;
    const cpSample = samples[cpSampleIdx];
    const { x, y } = car.body.position;
    const dist = Math.hypot(x - cpSample.x, y - cpSample.y);

    const n = samples.length;
    let nearestIdx = 0;
    let minDistSq = Infinity;
    for (let i = 0; i < n; i++) {
      const sdx = x - samples[i].x;
      const sdy = y - samples[i].y;
      const dSq = sdx * sdx + sdy * sdy;
      if (dSq < minDistSq) {
        minDistSq = dSq;
        nearestIdx = i;
      }
    }
    const rawDiff = Math.abs(nearestIdx - cpSampleIdx);
    const cyclicDiff = Math.min(rawDiff, n - rawDiff);

    if (dist < this.track.roadHalfWidth + 22 && cyclicDiff <= 12) {
      if (car.nextCheckpoint === cpIndices.length - 1) {
        car.completedLaps += 1;
        car.player.score = Math.min(this.totalLaps, car.completedLaps);
        car.nextCheckpoint = 0;
        this.stepEvents.push({ type: 'lap', x, y, ownerId: car.player.id });

        if (car.completedLaps >= this.totalLaps) {
          this.winnerText = `${car.player.name} Wins!`;
          this.stepEvents.push({ type: 'win', x, y, ownerId: car.player.id });
        }
      } else {
        car.nextCheckpoint += 1;
      }
    }
  }

  step(dtMs: number): GameEvent[] {
    this.stepEvents = [];

    if (this.winnerText) {
      this.lastEvents = [];
      return [];
    }

    for (const car of this.cars.values()) {
      if (car.bounceEventCooldownMs > 0) {
        car.bounceEventCooldownMs = Math.max(0, car.bounceEventCooldownMs - dtMs);
      }
      if (car.boostCooldownTimerMs > 0) {
        car.boostCooldownTimerMs = Math.max(0, car.boostCooldownTimerMs - dtMs);
      }

      if (
        car.input.action &&
        car.boostActiveTimerMs <= 0 &&
        car.boostCooldownTimerMs <= 0 &&
        car.boostPct >= 25
      ) {
        car.boostActiveTimerMs = RACE_CONFIG.boostDurationMs;
        car.boostCooldownTimerMs = RACE_CONFIG.boostCooldownMs;
        this.stepEvents.push({
          type: 'boost',
          x: car.body.position.x,
          y: car.body.position.y,
          ownerId: car.player.id,
        });
      }

      if (car.boostActiveTimerMs > 0) {
        car.boostActiveTimerMs = Math.max(0, car.boostActiveTimerMs - dtMs);
        car.boostPct = Math.max(0, car.boostPct - (dtMs / RACE_CONFIG.boostDurationMs) * 65);
      } else {
        car.boostPct = Math.min(100, car.boostPct + (dtMs / 1000) * 28);
      }

      const isBoosting = car.boostActiveTimerMs > 0;
      const steer = clampInput(car.input.moveX);
      const brakeOrReverse = car.input.moveY < -0.1;
      const { x, y } = car.body.position;

      const onRoad = distanceToTrackCenterline(this.track, x, y) <= this.track.roadHalfWidth;
      const boostMul = isBoosting ? RACE_CONFIG.boostMultiplier : 1;
      const maxSpd = this.handling.maxSpeed * boostMul * (onRoad ? 1 : this.handling.offTrackFactor);
      const accel = this.handling.accel * (isBoosting ? 1.4 : 1) * (onRoad ? 1 : 0.72);

      const vx = car.body.velocity.x;
      const vy = car.body.velocity.y;
      const curForward = vx * Math.cos(car.angle) + vy * Math.sin(car.angle);

      const speedFactor = 0.45 + 0.55 * Math.min(1, Math.abs(curForward) / this.handling.maxSpeed);
      car.angle = normalizeAngle(car.angle + steer * this.handling.turnRate * speedFactor);
      Matter.Body.setAngle(car.body, car.angle);

      // Decompose velocity into forwardDir and rightDir at 60 Hz
      const fx = Math.cos(car.angle);
      const fy = Math.sin(car.angle);
      const rx = -fy;
      const ry = fx;

      let forwardVel = vx * fx + vy * fy;
      let lateralVel = vx * rx + vy * ry;

      if (brakeOrReverse) {
        forwardVel = Math.max(-1.6, forwardVel - accel * 1.5);
      } else if (forwardVel > maxSpd) {
        forwardVel = Math.max(maxSpd, forwardVel - accel * 1.6);
      } else {
        forwardVel = Math.min(maxSpd, forwardVel + accel);
      }

      // Lateral grip damping: F1 = 0.22 (rails), Rally Drift = 0.06 (controlled slides)
      lateralVel *= 1 - this.handling.gripFactor;
      if (Math.abs(lateralVel) < 0.02) lateralVel = 0;

      car.isDrifting = Math.abs(lateralVel) > RACE_CONFIG.driftLateralThreshold;

      let newVx = fx * forwardVel + rx * lateralVel;
      let newVy = fy * forwardVel + ry * lateralVel;
      const totalCap = Math.max(maxSpd, this.handling.maxSpeed * boostMul);
      const totalSpeed = Math.hypot(newVx, newVy);
      if (totalSpeed > totalCap) {
        const scale = totalCap / totalSpeed;
        newVx *= scale;
        newVy *= scale;
      }

      Matter.Body.setVelocity(car.body, { x: newVx, y: newVy });
    }

    Matter.Engine.update(this.engine, dtMs);
    for (const car of this.cars.values()) {
      this.checkCheckpoints(car);
      if (this.winnerText) break;
    }

    this.lastEvents = [...this.stepEvents];
    return this.stepEvents;
  }

  getSnapshot(tick: number, phase: RoomPhase, countdownSec: number): GameSnapshot {
    const entities: EntityState[] = [];
    const scores: Record<string, number> = {};
    const now = Date.now();

    for (const car of this.cars.values()) {
      scores[car.player.id] = car.completedLaps;
      entities.push({
        id: car.player.id,
        kind: 'car',
        x: car.body.position.x,
        y: car.body.position.y,
        angle: car.angle,
        vx: car.body.velocity.x,
        vy: car.body.velocity.y,
        width: RACE_CONFIG.carWidth,
        height: RACE_CONFIG.carHeight,
        color: car.player.color,
        ownerId: car.player.id,
        boostPct: Math.round(car.boostPct),
        isDrifting: car.isDrifting,
        lap: Math.min(this.totalLaps, car.completedLaps + 1),
      });
    }

    return {
      tick,
      timestamp: now,
      serverTime: now,
      mode: 'race',
      phase,
      countdownSec,
      timeRemainingSec: 0,
      entities,
      scores,
      winnerText: this.winnerText,
      mapId: this.track.id,
      totalLaps: this.totalLaps,
      raceHandling: this.handlingId,
      events: [...this.lastEvents],
    };
  }

  isGameOver(): { over: boolean; winnerText?: string } {
    if (this.winnerText) {
      return { over: true, winnerText: this.winnerText };
    }
    return { over: false };
  }

  getGeometryDebug(): {
    wallBodies: ReadonlyArray<Matter.Body>;
    carBodies: ReadonlyArray<{ id: string; body: Matter.Body }>;
  } {
    return {
      wallBodies: this.wallBodies,
      carBodies: Array.from(this.cars.values()).map((c) => ({ id: c.player.id, body: c.body })),
    };
  }

  destroy(): void {
    if (this.engine) {
      Matter.Events.off(this.engine, 'collisionStart');
      Matter.Composite.clear(this.engine.world, false);
      Matter.Engine.clear(this.engine);
    }
    this.cars.clear();
    this.bodyToCar.clear();
    this.wallBodies = [];
  }
}
