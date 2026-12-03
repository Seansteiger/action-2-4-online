import Matter from 'matter-js';
import {
  DEFAULT_ROOM_SETTINGS,
  getTankBulletSpeed,
  getTankTurnRate,
  PHYSICS_TICK_HZ,
  ROYALE_CONFIG,
  ROYALE_HEIGHT,
  ROYALE_INITIAL_BARRELS,
  ROYALE_INITIAL_CRATES,
  ROYALE_INITIAL_PICKUPS,
  ROYALE_MAX_PLAYERS,
  ROYALE_OBSTACLES,
  ROYALE_RIM_VERTICES,
  ROYALE_ROTATORS,
  ROYALE_WATER_ZONES,
  ROYALE_GATES,
  ROYALE_SPAWNS,
  ROYALE_WIDTH,
  ROYALE_BUSHES,
  ROYALE_BOOST_STRIPS,
  TANK_CONFIG,
  TANK_DEFAULT_SPEED,
  type TankDriftPreset,
  collideCirclePolygon,
  stepTankDriveVelocity,
  type EntityState,
  type GameEvent,
  type GameSnapshot,
  type PlayerInfo,
  type PlayerInput,
  type RoomPhase,
  type RoomSettings,
  type RoyaleBarrelState,
  type RoyaleCrateState,
  type RoyaleDecoyState,
  type RoyaleGadgetKind,
  type RoyaleKillFeedItem,
  type RoyaleMineState,
  type RoyalePickupKind,
  type RoyalePickupState,
  type RoyaleRadarPing,
  type RoyaleZoneState,
  type Vec2,
} from '@action24/shared';
import { buildRimWallPolygons } from '@action24/shared';
import type { IGameMode } from './IGameMode.js';
import { createStaticPolyBody, RotatingObstacleController, ShortcutGateController } from './TankDynamicObstacles.js';

interface RoyaleTank {
  player: PlayerInfo;
  body: Matter.Body;
  angle: number;
  alive: boolean;
  input: PlayerInput;
  lastSeq: number;
  reloadMs: number;
  driveVx: number;
  driveVy: number;
  kills: number;
  shield: boolean;
  sniper: boolean;
  ricochet: boolean;
  gadget: RoyaleGadgetKind | null;
  overheat: number;
  empSlowMs: number;
  empFreezeMs: number;
  overdriveMs: number;
  killBoostMs: number;
  spawnProtectMs: number;
  fireRevealMs: number;
  sniperRevealMs: number;
  stationaryMs: number;
  lastGadget: boolean;
  inBush: boolean;
  spotted: boolean;
}

interface RoyaleBullet {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  bounces: number;
  maxBounces: number;
  segmentDist: number;
  maxSegmentDist: number;
  piercesLeft: number;
  ageMs: number;
  kind: 'normal' | 'sniper' | 'ricochet';
}

interface Crate extends RoyaleCrateState { body: Matter.Body }
interface Barrel extends RoyaleBarrelState { body: Matter.Body; fuseMs: number }
interface Mine extends RoyaleMineState { armMs: number }
interface Decoy extends RoyaleDecoyState { lifeMs: number }
interface Pickup extends RoyalePickupState {}

const EMPTY_INPUT: PlayerInput = { seq: 0, moveX: 0, moveY: 0, action: false };
const GATE_CONFIG = {
  concurrentOpen: 1, openingTelegraphMs: 700, openDurationMs: 4500,
  closingWarningMs: 1000, cooldownBetweenCyclesMs: 1800,
};

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointInPolygon(x: number, y: number, points: ReadonlyArray<Vec2>): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function randomPickup(): RoyalePickupKind {
  const kinds: RoyalePickupKind[] = ['sniper', 'emp_mine', 'decoy_flare', 'shield', 'ricochet', 'overdrive'];
  return kinds[Math.floor(Math.random() * kinds.length)];
}

export class RoyaleMode implements IGameMode {
  private engine!: Matter.Engine;
  private tanks = new Map<string, RoyaleTank>();
  private bullets: RoyaleBullet[] = [];
  private crates: Crate[] = [];
  private barrels: Barrel[] = [];
  private pickups: Pickup[] = [];
  private mines: Mine[] = [];
  private decoys: Decoy[] = [];
  private pings: RoyaleRadarPing[] = [];
  private killFeed: RoyaleKillFeedItem[] = [];
  private wallPolys: Vec2[][] = [];
  private bodies: Matter.Body[] = [];
  private rotators: RotatingObstacleController | null = null;
  private gates: ShortcutGateController | null = null;
  private zone: RoyaleZoneState = {
    currentX: ROYALE_WIDTH / 2, currentY: ROYALE_HEIGHT / 2, currentRadius: 1750,
    nextX: ROYALE_WIDTH / 2, nextY: ROYALE_HEIGHT / 2, nextRadius: 1350,
    phase: 0, shrinking: false, phaseTimeLeftSec: 28,
  };
  private zoneTimerMs = 28000;
  private matchTimeMs = 0;
  private supplyTimerMs = 10000;
  private supplyTelegraph: { id: string; x: number; y: number; remainingMs: number } | null = null;
  private pulseTimerMs = 0;
  private winnerText: string | undefined;
  private killLeaderId: string | null = null;
  private events: GameEvent[] = [];
  private entitySeq = 0;
  private speedMultiplier = TANK_DEFAULT_SPEED;
  private driftPreset: TankDriftPreset = 'classic';
  private readonly reloadMs = ROYALE_CONFIG.reloadDurationMs;

  init(players: PlayerInfo[], settings: RoomSettings = DEFAULT_ROOM_SETTINGS): void {
    this.destroy();
    const resolved = { ...DEFAULT_ROOM_SETTINGS, ...settings };
    this.speedMultiplier = Number.isFinite(resolved.tankSpeed)
      ? resolved.tankSpeed
      : TANK_DEFAULT_SPEED;
    this.driftPreset =
      resolved.tankDrift === 'tight' || resolved.tankDrift === 'classic' || resolved.tankDrift === 'drift'
        ? resolved.tankDrift
        : 'classic';
    this.engine = Matter.Engine.create();
    this.engine.gravity.x = 0;
    this.engine.gravity.y = 0;
    this.tanks.clear();
    this.bullets = [];
    this.crates = [];
    this.barrels = [];
    this.pickups = [];
    this.mines = [];
    this.decoys = [];
    this.pings = [];
    this.killFeed = [];
    this.events = [];
    this.winnerText = undefined;
    this.matchTimeMs = 0;
    this.zoneTimerMs = 28000;
    this.zone = {
      currentX: ROYALE_WIDTH / 2, currentY: ROYALE_HEIGHT / 2, currentRadius: 1750,
      nextX: 1550 + Math.random() * 600, nextY: 780 + Math.random() * 640,
      nextRadius: 1350, phase: 0, shrinking: false, phaseTimeLeftSec: 28,
    };
    const rimWalls = buildRimWallPolygons(ROYALE_RIM_VERTICES);
    this.wallPolys = [...rimWalls, ...ROYALE_OBSTACLES.map((o) => [...o.points])];
    for (const polygon of this.wallPolys) {
      const body = createStaticPolyBody(polygon, 'royale-wall');
      Matter.Composite.add(this.engine.world, body);
      this.bodies.push(body);
    }
    this.rotators = new RotatingObstacleController([...ROYALE_ROTATORS], this.engine.world);
    this.gates = new ShortcutGateController([...ROYALE_GATES], GATE_CONFIG, this.engine.world);
    this.crates = ROYALE_INITIAL_CRATES.map((crate) => {
      const body = Matter.Bodies.rectangle(crate.x, crate.y, crate.size, crate.size, {
        isStatic: true, angle: crate.angle, label: 'royale-crate',
      });
      Matter.Composite.add(this.engine.world, body);
      return { ...crate, body };
    });
    this.barrels = ROYALE_INITIAL_BARRELS.map((barrel) => {
      const body = Matter.Bodies.circle(barrel.x, barrel.y, barrel.radius, {
        isStatic: true, label: 'royale-barrel',
      });
      Matter.Composite.add(this.engine.world, body);
      return { ...barrel, fusePct: 0, fuseMs: 0, body };
    });
    this.pickups = ROYALE_INITIAL_PICKUPS.map((pickup) => ({ ...pickup }));
    this.spawnTanks(players);
    this.supplyTimerMs = 10000;
    this.supplyTelegraph = null;
  }

  private spawnTanks(players: PlayerInfo[]): void {
    const ordered = [...players].slice(0, ROYALE_MAX_PLAYERS).sort(() => Math.random() - 0.5);
    const selected: number[] = [];
    while (selected.length < ordered.length) {
      let candidate = -1;
      let bestDistance = -1;
      for (let i = 0; i < ROYALE_SPAWNS.length; i++) {
        if (selected.includes(i)) continue;
        const score = selected.length === 0 ? Math.random() : Math.min(
          ...selected.map((index) => dist(ROYALE_SPAWNS[i], ROYALE_SPAWNS[index]))
        );
        if (score > bestDistance) { bestDistance = score; candidate = i; }
      }
      if (candidate < 0) break;
      selected.push(candidate);
    }
    ordered.forEach((player, index) => {
      const spawn = ROYALE_SPAWNS[selected[index] ?? index % ROYALE_SPAWNS.length];
      const body = Matter.Bodies.circle(spawn.x, spawn.y, TANK_CONFIG.radius, {
        frictionAir: 0, friction: 0, restitution: 0, label: `royale-tank:${player.id}`,
      });
      Matter.Composite.add(this.engine.world, body);
      this.tanks.set(player.id, {
        player, body, angle: spawn.angle, alive: true, input: { ...EMPTY_INPUT }, lastSeq: 0,
        reloadMs: 0, driveVx: 0, driveVy: 0, kills: 0, shield: false, sniper: false,
        ricochet: false, gadget: null, overheat: 0, empSlowMs: 0, empFreezeMs: 0,
        overdriveMs: 0, killBoostMs: 0, spawnProtectMs: ROYALE_CONFIG.spawnProtectionMs,
        fireRevealMs: 0, sniperRevealMs: 0, stationaryMs: 0, lastGadget: false, inBush: false, spotted: false,
      });
    });
  }

  applyInput(playerId: string, input: PlayerInput): void {
    const tank = this.tanks.get(playerId);
    if (!tank || !tank.alive || input.seq <= tank.lastSeq) return;
    tank.lastSeq = input.seq;
    tank.input = { ...input, moveX: Number.isFinite(input.moveX) ? Math.max(-1, Math.min(1, input.moveX)) : 0,
      moveY: Number.isFinite(input.moveY) ? Math.max(-1, Math.min(1, input.moveY)) : 0 };
  }

  removePlayer(playerId: string): void {
    const tank = this.tanks.get(playerId);
    if (tank) {
      Matter.Composite.remove(this.engine.world, tank.body);
      this.tanks.delete(playerId);
    }
    this.bullets = this.bullets.filter((bullet) => bullet.ownerId !== playerId);
  }

  stepCountdown(dtMs: number): void {
    this.rotators?.step(dtMs / 1000, [], TANK_CONFIG.radius);
    this.gates?.step(dtMs, [], TANK_CONFIG.radius);
  }

  step(dtMs: number): GameEvent[] {
    this.events = [];
    if (this.winnerText) return this.events;
    this.matchTimeMs += dtMs;
    this.advanceZone(dtMs);
    this.stepSupply(dtMs);
    this.stepObjects(dtMs);
    this.stepTanks(dtMs);
    this.stepBullets(dtMs);
    this.stepMinesAndDecoys(dtMs);
    this.rotators?.step(dtMs / 1000, [], TANK_CONFIG.radius);
    this.gates?.step(dtMs, [], TANK_CONFIG.radius);
    Matter.Engine.update(this.engine, dtMs);
    for (const tank of this.tanks.values()) {
      if (tank.alive) {
        tank.driveVx = tank.body.velocity.x;
        tank.driveVy = tank.body.velocity.y;
        tank.inBush = ROYALE_BUSHES.some((bush) => Math.hypot(tank.body.position.x - bush.x, tank.body.position.y - bush.y) < bush.radius - 6);
      }
    }
    for (const tank of this.tanks.values()) {
      if (!tank.alive) continue;
      tank.spotted = tank.fireRevealMs > 0 || tank.sniperRevealMs > 0 ||
        [...this.tanks.values()].some((enemy) => enemy.alive && enemy.player.id !== tank.player.id &&
          Math.hypot(enemy.body.position.x - tank.body.position.x, enemy.body.position.y - tank.body.position.y) <= ROYALE_CONFIG.bushProximityRevealPx);
    }
    this.pings = this.pings.filter((ping) => {
      ping.ttlMs -= dtMs;
      return ping.ttlMs > 0;
    });
    if (this.aliveCount() <= ROYALE_CONFIG.lateGamePulseThreshold) {
      this.pulseTimerMs -= dtMs;
      if (this.pulseTimerMs <= 0) {
        this.pulseTimerMs = ROYALE_CONFIG.lateGamePulseIntervalMs;
        for (const tank of this.tanks.values()) if (tank.alive) this.addPing('pulse', tank.body.position.x, tank.body.position.y);
      }
    }
    const alive = [...this.tanks.values()].filter((tank) => tank.alive);
    if (alive.length === 1) this.winnerText = `${alive[0].player.name} — Victory Royale!`;
    return this.events;
  }

  private stepTanks(dtMs: number): void {
    const dtSec = dtMs / 1000;
    for (const tank of this.tanks.values()) {
      if (!tank.alive) continue;
      tank.spawnProtectMs = Math.max(0, tank.spawnProtectMs - dtMs);
      tank.empSlowMs = Math.max(0, tank.empSlowMs - dtMs);
      tank.empFreezeMs = Math.max(0, tank.empFreezeMs - dtMs);
      tank.overdriveMs = Math.max(0, tank.overdriveMs - dtMs);
      tank.killBoostMs = Math.max(0, tank.killBoostMs - dtMs);
      tank.fireRevealMs = Math.max(0, tank.fireRevealMs - dtMs);
      tank.sniperRevealMs = Math.max(0, tank.sniperRevealMs - dtMs);
      if (tank.empFreezeMs <= 0) tank.reloadMs = Math.max(0, tank.reloadMs - dtMs);
      const turn = tank.input.moveX;
      const throttle = tank.input.moveY;
      const slow = tank.empSlowMs > 0 ? ROYALE_CONFIG.empSlowFactor : 1;
      const speedBoost = tank.overdriveMs > 0 || tank.killBoostMs > 0 ? 1.38 : 1;
      const { x, y } = tank.body.position;
      const inWater = ROYALE_WATER_ZONES.some((zone) => pointInPolygon(x, y, zone.points));
      const onBoost = ROYALE_BOOST_STRIPS.find((strip) => {
        const dx = x - strip.x, dy = y - strip.y;
        const localX = dx * Math.cos(strip.angle) + dy * Math.sin(strip.angle);
        const localY = -dx * Math.sin(strip.angle) + dy * Math.cos(strip.angle);
        return Math.abs(localX) <= strip.width / 2 && Math.abs(localY) <= strip.height / 2;
      });
      tank.angle = (tank.angle + turn * getTankTurnRate(this.speedMultiplier) * slow * dtSec + Math.PI * 4) % (Math.PI * 2);
      const drive = stepTankDriveVelocity(tank.driveVx, tank.driveVy, tank.angle, throttle, dtSec,
        this.speedMultiplier * slow * speedBoost * (inWater ? 0.75 : 1), this.driftPreset);
      tank.driveVx = drive.vx + (onBoost ? onBoost.dirX * 0.06 : 0);
      tank.driveVy = drive.vy + (onBoost ? onBoost.dirY * 0.06 : 0);
      Matter.Body.setVelocity(tank.body, { x: tank.driveVx, y: tank.driveVy });
      const speed = Math.hypot(drive.vx, drive.vy);
      if (tank.sniper && speed < 0.12 && Math.abs(turn) <= TANK_CONFIG.inputDeadzone && Math.abs(throttle) <= TANK_CONFIG.inputDeadzone) {
        tank.stationaryMs += dtMs;
      } else {
        tank.stationaryMs = 0;
      }
      if (tank.input.gadget && !tank.lastGadget && tank.gadget) this.useGadget(tank);
      tank.lastGadget = Boolean(tank.input.gadget);
      if (tank.input.action && tank.reloadMs <= 0) this.fire(tank);
      this.collectPickup(tank);
      const outside = Math.hypot(tank.body.position.x - this.zone.currentX, tank.body.position.y - this.zone.currentY) > this.zone.currentRadius;
      tank.overheat = outside
        ? Math.min(1, tank.overheat + dtMs / ROYALE_CONFIG.overheatKillMs)
        : Math.max(0, tank.overheat - (dtMs / ROYALE_CONFIG.overheatKillMs) * ROYALE_CONFIG.overheatCoolRate);
      if (tank.overheat >= 1) this.eliminate(tank, null, 'overheated in the storm');
    }
  }

  private fire(tank: RoyaleTank): void {
    tank.reloadMs = this.reloadMs;
    tank.stationaryMs = 0;
    const kind = tank.sniper ? 'sniper' : tank.ricochet ? 'ricochet' : 'normal';
    const angle = tank.input.fireAngle ?? tank.angle;
    const speed = getTankBulletSpeed(this.speedMultiplier) * (kind === 'sniper' ? ROYALE_CONFIG.sniperSpeedMultiplier : 1);
    const x = tank.body.position.x + Math.cos(angle) * (TANK_CONFIG.radius + 7);
    const y = tank.body.position.y + Math.sin(angle) * (TANK_CONFIG.radius + 7);
    this.bullets.push({
      id: `royale-bullet-${++this.entitySeq}`, ownerId: tank.player.id, x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      bounces: 0, maxBounces: kind === 'ricochet' ? 3 : 1,
      segmentDist: 0, maxSegmentDist: kind === 'sniper' ? ROYALE_CONFIG.sniperBulletRange : ROYALE_CONFIG.normalBulletRange,
      piercesLeft: kind === 'sniper' ? 1 : 0, ageMs: 0, kind,
    });
    if (kind === 'sniper') {
      tank.sniper = false;
      tank.sniperRevealMs = ROYALE_CONFIG.sniperRadarRevealMs;
      this.addPing('sniper', tank.body.position.x, tank.body.position.y, tank.player.id, ROYALE_CONFIG.sniperRadarRevealMs);
      this.events.push({ type: 'sniper', x, y, ownerId: tank.player.id });
    } else {
      tank.fireRevealMs = ROYALE_CONFIG.bushFireRevealMs;
      this.addPing('shot', x, y, tank.player.id, ROYALE_CONFIG.normalShotRadarMs);
      this.events.push({ type: 'shoot', x, y, ownerId: tank.player.id });
    }
  }

  private stepBullets(dtMs: number): void {
    const substeps = 4;
    const solidPolygons = [
      ...this.wallPolys,
      ...(this.rotators?.getActivePolygons() ?? []),
      ...(this.gates?.getSolidPolygons() ?? []),
    ];
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const bullet = this.bullets[i];
      bullet.ageMs += dtMs;
      let destroyed = false;
      for (let sub = 0; sub < substeps && !destroyed; sub++) {
        const stepX = bullet.vx * (dtMs / 1000 / substeps);
        const stepY = bullet.vy * (dtMs / 1000 / substeps);
        const stepDist = Math.hypot(stepX, stepY);
        bullet.x += stepX;
        bullet.y += stepY;
        bullet.segmentDist += stepDist;
        if (bullet.segmentDist >= bullet.maxSegmentDist || bullet.ageMs > 8000) { destroyed = true; break; }
        for (const crate of this.crates) {
          if (Math.hypot(bullet.x - crate.x, bullet.y - crate.y) < crate.size * 0.7) {
            this.breakCrate(crate);
            if (bullet.piercesLeft > 0) bullet.piercesLeft--;
            else destroyed = true;
            break;
          }
        }
        if (destroyed) break;
        for (const barrel of this.barrels) {
          if (Math.hypot(bullet.x - barrel.x, bullet.y - barrel.y) < barrel.radius + 5) {
            if (barrel.fuseMs > 0) this.explodeBarrel(barrel);
            else barrel.fuseMs = ROYALE_CONFIG.barrelFuseMs;
            destroyed = true;
            break;
          }
        }
        if (destroyed) break;
        for (const mine of this.mines) {
          if (mine.armed && Math.hypot(bullet.x - mine.x, bullet.y - mine.y) < 14) {
            this.detonateMine(mine);
            destroyed = true;
            break;
          }
        }
        if (destroyed) break;
        for (const tank of this.tanks.values()) {
          if (!tank.alive || tank.player.id === bullet.ownerId && bullet.bounces === 0 && bullet.ageMs < 180 || tank.spawnProtectMs > 0) continue;
          if (Math.hypot(bullet.x - tank.body.position.x, bullet.y - tank.body.position.y) > TANK_CONFIG.radius + 6) continue;
          if (tank.player.id !== bullet.ownerId && tank.shield) {
            tank.shield = false;
            this.events.push({ type: 'shield_break', x: tank.body.position.x, y: tank.body.position.y, ownerId: tank.player.id });
          } else if (tank.player.id !== bullet.ownerId) {
            this.eliminate(tank, bullet.ownerId);
          }
          destroyed = true;
          break;
        }
        if (destroyed) break;
        const wall = solidPolygons.find((polygon) => collideCirclePolygon(bullet.x, bullet.y, 3, polygon));
        if (wall) {
          const hit = collideCirclePolygon(bullet.x, bullet.y, 3, wall);
          if (hit && bullet.bounces < bullet.maxBounces) {
            const dot = bullet.vx * hit.nx + bullet.vy * hit.ny;
            bullet.vx -= 2 * dot * hit.nx;
            bullet.vy -= 2 * dot * hit.ny;
            bullet.x += hit.nx * (hit.pen + 1);
            bullet.y += hit.ny * (hit.pen + 1);
            bullet.bounces++;
            bullet.segmentDist = 0;
            this.events.push({ type: 'bounce', x: bullet.x, y: bullet.y, ownerId: bullet.ownerId });
          } else destroyed = true;
          break;
        }
      }
      if (destroyed) this.bullets.splice(i, 1);
    }
  }

  private stepObjects(dtMs: number): void {
    for (const barrel of [...this.barrels]) {
      if (barrel.fuseMs <= 0) continue;
      barrel.fuseMs -= dtMs;
      barrel.fusePct = Math.max(0, 1 - barrel.fuseMs / ROYALE_CONFIG.barrelFuseMs);
      if (barrel.fuseMs <= 0) this.explodeBarrel(barrel);
    }
  }

  private breakCrate(crate: Crate): void {
    Matter.Composite.remove(this.engine.world, crate.body);
    this.crates = this.crates.filter((item) => item !== crate);
    this.events.push({ type: 'crate_break', x: crate.x, y: crate.y });
    if (Math.random() < 0.35) this.pickups.push({ id: `loot-${++this.entitySeq}`, kind: randomPickup(), x: crate.x, y: crate.y });
  }

  private collectPickup(tank: RoyaleTank): void {
    const index = this.pickups.findIndex(
      (pickup) => Math.hypot(pickup.x - tank.body.position.x, pickup.y - tank.body.position.y) < TANK_CONFIG.radius + 22
    );
    if (index < 0) return;
    const [pickup] = this.pickups.splice(index, 1);
    switch (pickup.kind) {
      case 'sniper': tank.sniper = true; break;
      case 'emp_mine': tank.gadget = 'emp_mine'; break;
      case 'decoy_flare': tank.gadget = 'decoy_flare'; break;
      case 'shield': tank.shield = true; break;
      case 'ricochet': tank.ricochet = true; break;
      case 'overdrive': tank.overdriveMs = 5000; break;
    }
    this.events.push({ type: 'pickup', x: pickup.x, y: pickup.y, ownerId: tank.player.id });
  }

  private explodeBarrel(barrel: Barrel): void {
    if (!this.barrels.includes(barrel)) return;
    Matter.Composite.remove(this.engine.world, barrel.body);
    this.barrels = this.barrels.filter((item) => item !== barrel);
    this.events.push({ type: 'barrel', x: barrel.x, y: barrel.y });
    this.events.push({ type: 'explosion', x: barrel.x, y: barrel.y });
    for (const crate of [...this.crates]) if (Math.hypot(crate.x - barrel.x, crate.y - barrel.y) <= ROYALE_CONFIG.barrelBlastRadius) this.breakCrate(crate);
    for (const next of this.barrels) if (Math.hypot(next.x - barrel.x, next.y - barrel.y) <= ROYALE_CONFIG.barrelBlastRadius) {
      if (next.fuseMs <= 0) next.fuseMs = 1;
    }
    for (const tank of this.tanks.values()) {
      if (!tank.alive || Math.hypot(tank.body.position.x - barrel.x, tank.body.position.y - barrel.y) > ROYALE_CONFIG.barrelBlastRadius) continue;
      if (tank.shield) {
        tank.shield = false;
        this.events.push({ type: 'shield_break', x: tank.body.position.x, y: tank.body.position.y, ownerId: tank.player.id });
        Matter.Body.setVelocity(tank.body, { x: 8, y: -8 });
      } else this.eliminate(tank, null, 'caught in a barrel blast');
    }
  }

  private useGadget(tank: RoyaleTank): void {
    if (tank.gadget === 'emp_mine') {
      const x = tank.body.position.x - Math.cos(tank.angle) * (TANK_CONFIG.radius + 16);
      const y = tank.body.position.y - Math.sin(tank.angle) * (TANK_CONFIG.radius + 16);
      this.mines.push({ id:`mine-${++this.entitySeq}`, ownerId:tank.player.id, x,y,armed:false,armPct:0,armMs:ROYALE_CONFIG.empArmDelayMs });
    } else if (tank.gadget === 'decoy_flare') {
      let x = tank.body.position.x;
      let y = tank.body.position.y;
      for (let d=0; d<ROYALE_CONFIG.decoyLaunchDist; d+=8) {
        const nx=x+Math.cos(tank.angle)*8, ny=y+Math.sin(tank.angle)*8;
        if (this.wallPolys.some((p)=>collideCirclePolygon(nx,ny,8,p))) break;
        x=nx; y=ny;
      }
      this.decoys.push({id:`decoy-${++this.entitySeq}`,x,y,lifePct:1,lifeMs:ROYALE_CONFIG.decoyDurationMs});
      this.addPing('decoy',x,y,tank.player.id,ROYALE_CONFIG.decoyDurationMs);
      this.events.push({type:'decoy',x,y,ownerId:tank.player.id});
    }
    tank.gadget = null;
  }

  private stepMinesAndDecoys(dtMs: number): void {
    for (const mine of [...this.mines]) {
      if (!mine.armed) {
        mine.armMs -= dtMs;
        mine.armPct = Math.max(0, 1 - mine.armMs / ROYALE_CONFIG.empArmDelayMs);
        mine.armed = mine.armMs <= 0;
        continue;
      }
      for (const tank of this.tanks.values()) {
        if (tank.alive && tank.player.id !== mine.ownerId && Math.hypot(tank.body.position.x-mine.x,tank.body.position.y-mine.y) <= ROYALE_CONFIG.empTriggerRadius) {
          this.detonateMine(mine);
          break;
        }
      }
    }
    for (const decoy of [...this.decoys]) {
      decoy.lifeMs -= dtMs;
      decoy.lifePct = Math.max(0, decoy.lifeMs / ROYALE_CONFIG.decoyDurationMs);
      if (decoy.lifeMs <= 0) this.decoys = this.decoys.filter((d)=>d!==decoy);
    }
  }

  private detonateMine(mine: Mine): void {
    this.mines = this.mines.filter((item)=>item!==mine);
    for (const tank of this.tanks.values()) {
      if (tank.alive && Math.hypot(tank.body.position.x-mine.x,tank.body.position.y-mine.y) <= ROYALE_CONFIG.empBlastRadius) {
        tank.empSlowMs = ROYALE_CONFIG.empSlowDurationMs;
        tank.empFreezeMs = ROYALE_CONFIG.empReloadFreezeMs;
        this.events.push({type:'emp',x:tank.body.position.x,y:tank.body.position.y,ownerId:tank.player.id});
      }
    }
  }

  private advanceZone(dtMs: number): void {
    this.zoneTimerMs -= dtMs;
    this.zone.phaseTimeLeftSec = Math.max(0,this.zoneTimerMs/1000);
    this.zone.shrinking = this.zoneTimerMs <= 16000 && this.zoneTimerMs > 0;
    if (this.zone.shrinking) {
      const progress = Math.min(1,(16000-this.zoneTimerMs)/16000);
      this.zone.currentX += (this.zone.nextX-this.zone.currentX) * progress * 0.02;
      this.zone.currentY += (this.zone.nextY-this.zone.currentY) * progress * 0.02;
      this.zone.currentRadius = Math.max(this.zone.nextRadius,this.zone.currentRadius-(350/16000)*dtMs);
    }
    if (this.zoneTimerMs <= 0) {
      this.zone.phase = Math.min(4,this.zone.phase+1);
      this.zone.currentX = this.zone.nextX;
      this.zone.currentY = this.zone.nextY;
      this.zone.currentRadius = this.zone.nextRadius;
      this.zone.nextX = 1450 + Math.random()*500;
      this.zone.nextY = 850 + Math.random()*500;
      this.zone.nextRadius = Math.max(0,this.zone.currentRadius-420);
      this.zoneTimerMs = 28000;
      this.zone.phaseTimeLeftSec = 28;
      this.zone.shrinking = false;
    }
  }

  private stepSupply(dtMs: number): void {
    if (this.supplyTelegraph) {
      this.supplyTelegraph.remainingMs -= dtMs;
      if (this.supplyTelegraph.remainingMs <= 0) {
        const kinds: RoyalePickupKind[] = ['sniper', 'shield', 'ricochet', 'emp_mine'];
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        this.pickups.push({
          id: this.supplyTelegraph.id,
          kind,
          x: this.supplyTelegraph.x,
          y: this.supplyTelegraph.y,
          isSupplyDrop: true,
        });
        this.supplyTelegraph = null;
        this.supplyTimerMs = ROYALE_CONFIG.supplyDropIntervalMs - ROYALE_CONFIG.supplyDropTelegraphMs;
      }
      return;
    }
    this.supplyTimerMs -= dtMs;
    if (this.supplyTimerMs > 0) return;
    const firstDrop = this.matchTimeMs < 15000;
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.sqrt(Math.random()) * Math.max(0, this.zone.currentRadius - 80);
    const x = firstDrop ? ROYALE_WIDTH / 2 : this.zone.currentX + Math.cos(angle) * radius;
    const y = firstDrop ? ROYALE_HEIGHT / 2 : this.zone.currentY + Math.sin(angle) * radius;
    const id = `supply-${++this.entitySeq}`;
    this.supplyTelegraph = { id, x, y, remainingMs: ROYALE_CONFIG.supplyDropTelegraphMs };
    this.addPing('supply', x, y, undefined, ROYALE_CONFIG.supplyDropTelegraphMs);
  }

  private eliminate(tank: RoyaleTank, shooterId: string | null, cause?: string): void {
    if (!tank.alive) return;
    tank.alive = false;
    Matter.Body.setVelocity(tank.body,{x:0,y:0});
    if (shooterId && shooterId !== tank.player.id) {
      const shooter = this.tanks.get(shooterId);
      if (shooter) {
        shooter.kills++;
        shooter.player.score++;
        shooter.reloadMs = Math.min(shooter.reloadMs,ROYALE_CONFIG.killReloadCapMs);
        shooter.killBoostMs = ROYALE_CONFIG.killSpeedBoostMs;
        this.killLeaderId = [...this.tanks.values()].sort((a,b)=>b.kills-a.kills)[0]?.player.id ?? shooterId;
        this.killFeed.unshift({id:`kill-${++this.entitySeq}`,text:`${shooter.player.name} eliminated ${tank.player.name} — ${Math.max(0,this.aliveCount())} left`,accentColor:shooter.player.color,timestamp:Date.now()});
        this.killFeed = this.killFeed.slice(0,8);
      }
    }
    if (cause) this.killFeed.unshift({id:`kill-${++this.entitySeq}`,text:`${tank.player.name} ${cause} — ${this.aliveCount()} left`,accentColor:'#F97316',timestamp:Date.now()});
  }

  private addPing(kind: RoyaleRadarPing['kind'], x: number, y: number, ownerId?: string, ttlMs = 1100): void {
    this.pings.push({id:`ping-${++this.entitySeq}`,x,y,kind,ttlMs,maxTtlMs:ttlMs,...(ownerId?{ownerId}:{})});
  }

  private aliveCount(): number {
    let count=0;
    for(const tank of this.tanks.values()) if(tank.alive) count++;
    return count;
  }

  getSnapshot(tick: number, phase: RoomPhase, countdownSec: number): GameSnapshot {
    const entities: EntityState[]=[];
    const scores: Record<string,number>={};
    for(const tank of this.tanks.values()) {
      scores[tank.player.id]=tank.kills;
      entities.push({
        id:tank.player.id,kind:'tank',x:tank.body.position.x,y:tank.body.position.y,
        angle:tank.angle,vx:tank.body.velocity.x,vy:tank.body.velocity.y,radius:TANK_CONFIG.radius,
        width:TANK_CONFIG.hullWidth,height:TANK_CONFIG.hullHeight,color:tank.player.color,
        ownerId:tank.player.id,team:tank.player.team,hp:tank.alive?1:0,
        reloadPct:Math.max(0,1-tank.reloadMs/this.reloadMs),lastInputSeq:tank.lastSeq,
        tankCustomization:tank.player.tankCustomization,hasShield:tank.shield,hasSniper:tank.sniper,
        hasSuperRicochet:tank.ricochet,gadget:tank.gadget,overheatPct:tank.overheat,
        empSlowPct:tank.empSlowMs/ROYALE_CONFIG.empSlowDurationMs,
        overdrivePct:Math.max(tank.overdriveMs,tank.killBoostMs)/2000,inBush:tank.inBush,
        spotted:tank.spotted,
        sniperAimLocked:tank.sniper&&tank.stationaryMs>=ROYALE_CONFIG.sniperStationaryLockMs,
      });
    }
    for(const bullet of this.bullets) entities.push({
      id:bullet.id,kind:'bullet',x:bullet.x,y:bullet.y,angle:Math.atan2(bullet.vy,bullet.vx),
      vx:bullet.vx,vy:bullet.vy,radius:bullet.kind==='sniper'?4:5,
      color:bullet.kind==='sniper'?'#FCA5A5':bullet.kind==='ricochet'?'#22D3EE':'#F59E0B',
      ownerId:bullet.ownerId,bounces:bullet.bounces,bulletKind:bullet.kind,
      rangePctRemaining:Math.max(0,1-bullet.segmentDist/bullet.maxSegmentDist),
    });
    return {
      tick,timestamp:Date.now(),serverTime:Date.now(),mode:'royale',phase,countdownSec,
      tankSpeed:this.speedMultiplier,tankDrift:this.driftPreset,
      timeRemainingSec:0,entities,scores,winnerText:this.winnerText,events:[...this.events],
      royaleState:{
        worldWidth:ROYALE_WIDTH,worldHeight:ROYALE_HEIGHT,aliveCount:this.aliveCount(),
        totalPlayers:this.tanks.size,killLeaderId:this.killLeaderId,zone:{...this.zone},
        rotators:this.rotators?.getSnapshotState()??[],gates:this.gates?.getSnapshotState()??[],
        crates:this.crates.map(({body:_,...crate})=>({...crate})),
        barrels:this.barrels.map(({body:_,fuseMs:__,...barrel})=>({...barrel,fusePct:barrel.fusePct})),
        pickups:this.pickups.map((pickup)=>({...pickup})),
        mines:this.mines.map(({armMs:_,...mine})=>({...mine})),
        decoys:this.decoys.map(({lifeMs:_,...decoy})=>({...decoy})),
        supplyTelegraphs:this.supplyTelegraph?[{
          id:this.supplyTelegraph.id,x:this.supplyTelegraph.x,y:this.supplyTelegraph.y,
          progress:1-this.supplyTelegraph.remainingMs/ROYALE_CONFIG.supplyDropTelegraphMs,
        }]:[],radarPings:this.pings.map((ping)=>({...ping})),killFeed:[...this.killFeed],
      },
    };
  }

  getSnapshotForPlayer(viewerId: string, baseSnapshot: GameSnapshot): GameSnapshot {
    const viewer=this.tanks.get(viewerId);
    if(!viewer||!viewer.alive) return baseSnapshot;
    const vx=viewer.body.position.x,vy=viewer.body.position.y;
    const entities=baseSnapshot.entities.filter((entity)=>{
      if(entity.kind!=='tank'||entity.ownerId===viewerId||!entity.inBush||entity.spotted) return true;
      return Math.hypot(entity.x-vx,entity.y-vy)<=ROYALE_CONFIG.bushProximityRevealPx;
    });
    const royaleState=baseSnapshot.royaleState;
    if(!royaleState) return {...baseSnapshot,entities};
    const mines=royaleState.mines.filter((mine)=>mine.ownerId===viewerId||
      (!mine.armed&&Math.hypot(mine.x-vx,mine.y-vy)<=350)||
      (mine.armed&&Math.hypot(mine.x-vx,mine.y-vy)<=140));
    const radarPings=royaleState.radarPings.filter((ping)=>{
      if(ping.kind==='supply'||ping.kind==='pulse') return true;
      if(ping.kind==='sniper') return ping.ownerId===viewerId||Math.hypot(ping.x-vx,ping.y-vy)<=ROYALE_CONFIG.sniperBulletRange;
      return Math.hypot(ping.x-vx,ping.y-vy)<=ROYALE_CONFIG.normalShotRadarRange;
    });
    return {...baseSnapshot,entities,royaleState:{...royaleState,mines,radarPings}};
  }

  isGameOver(): {over:boolean;winnerText?:string} {
    return this.winnerText?{over:true,winnerText:this.winnerText}:{over:false};
  }

  destroy(): void {
    if(this.rotators) this.rotators.destroy();
    if(this.gates) this.gates.destroy();
    this.rotators=null;
    this.gates=null;
    if(this.engine) {
      Matter.Composite.clear(this.engine.world,false);
      Matter.Engine.clear(this.engine);
    }
    this.tanks.clear();
    this.bullets=[];
    this.crates=[];
    this.barrels=[];
    this.wallPolys=[];
    this.bodies=[];
  }
}
