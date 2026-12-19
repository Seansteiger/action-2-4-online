import Matter from 'matter-js';
import {
  ALL_TANK_MAP_IDS,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  buildTaperedCapsuleVertices,
  collideCirclePolygon,
  DEFAULT_ROOM_SETTINGS,
  getTankBulletSpeed,
  getTankSpeedScale,
  getTankTurnRate,
  polygonCentroid,
  sanitizeTankCustomization,
  stepTankDriveVelocity,
  TANK_CONFIG,
  TANK_DEFAULT_SPEED,
  TANK_MAPS,
  TANK_MAX_STAGE_QUEUE,
  TEAM_COLORS,
  TEAM_NAMES,
  type EntityState,
  type GameEvent,
  type GameSnapshot,
  type PlayerInfo,
  type PlayerInput,
  type PlayerMatchStats,
  type RoomPhase,
  type RoomSettings,
  type TankCustomization,
  type TankDriftPreset,
  type TankMapDef,
  type TankMapId,
  type TankStageMode,
  type TankTeamFormat,
  type TeamId,
  type Vec2,
} from '@action24/shared';
import type { IGameMode } from './IGameMode.js';
import {
  RotatingObstacleController,
  ShortcutGateController,
} from './TankDynamicObstacles.js';

type WallCollider =
  | {
      id: string;
      kind: 'aabb';
      x: number;
      y: number;
      width: number;
      height: number;
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
      variant: string;
    }
  | {
      id: string;
      kind: 'circle';
      x: number;
      y: number;
      radius: number;
      variant: string;
    }
  | {
      id: string;
      kind: 'poly';
      x: number;
      y: number;
      points: Vec2[];
      shape: 'poly' | 'capsule';
      ax?: number;
      ay?: number;
      bx?: number;
      by?: number;
      rA?: number;
      rB?: number;
      variant: string;
    };

interface TankState {
  player: PlayerInfo;
  body: Matter.Body;
  bodyInWorld: boolean;
  color: string;
  tankCustomization: TankCustomization;
  angle: number;
  alive: boolean;
  reloadRemainingMs: number;
  driveVx: number;
  driveVy: number;
  knockbackVx: number;
  knockbackVy: number;
  knockbackSpinRemaining: number;
  score: number;
  shotsFired: number;
  hits: number;
  kills: number;
  bankKills: number;
  lastProcessedSeq: number;
  input: PlayerInput;
}

export interface BulletSimState {
  id: string;
  ownerId: string;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  speed: number;
  bounces: number;
  maxBounces: number;
  seamDebounceMs: number;
  ageMs: number;
  maxAgeMs: number;
  trail: Vec2[];
}

const BULLET_SUBSTEPS = 4;
const MAX_TRAIL_VERTICES = 10;
const SELF_HIT_GRACE_MS = 180;
const ROUND_CHECK_GRACE_MS = 220;
const MAX_FIRE_ANGLE_CORRECTION = 0.55;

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

function isPointInsideConvexPolygon(px: number, py: number, pts: ReadonlyArray<Vec2>): boolean {
  let sign = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    if (Math.abs(cross) < 1e-6) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return sign !== 0;
}

interface CollisionHit {
  cx: number;
  cy: number;
  nx: number;
  ny: number;
}

function testCircleVsWall(
  bx: number,
  by: number,
  r: number,
  wall: WallCollider
): CollisionHit | null {
  if (wall.kind === 'aabb') {
    let cx = Math.max(wall.minX, Math.min(wall.maxX, bx));
    let cy = Math.max(wall.minY, Math.min(wall.maxY, by));
    const dx = bx - cx;
    const dy = by - cy;
    const distSq = dx * dx + dy * dy;

    if (distSq >= r * r) return null;

    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      return { cx, cy, nx: dx / dist, ny: dy / dist };
    }

    const penLeft = bx - wall.minX;
    const penRight = wall.maxX - bx;
    const penTop = by - wall.minY;
    const penBottom = wall.maxY - by;
    const minPen = Math.min(penLeft, penRight, penTop, penBottom);
    if (minPen === penLeft) return { cx: wall.minX, cy: by, nx: -1, ny: 0 };
    if (minPen === penRight) return { cx: wall.maxX, cy: by, nx: 1, ny: 0 };
    if (minPen === penTop) return { cx: bx, cy: wall.minY, nx: 0, ny: -1 };
    return { cx: bx, cy: wall.maxY, nx: 0, ny: 1 };
  }

  if (wall.kind === 'circle') {
    const dx = bx - wall.x;
    const dy = by - wall.y;
    const distSq = dx * dx + dy * dy;
    const hitR = wall.radius + r;
    if (distSq >= hitR * hitR) return null;

    const dist = Math.sqrt(distSq);
    const nx = dist > 1e-6 ? dx / dist : 1;
    const ny = dist > 1e-6 ? dy / dist : 0;
    return {
      cx: wall.x + nx * wall.radius,
      cy: wall.y + ny * wall.radius,
      nx,
      ny,
    };
  }

  // Convex polygon (covers irregular rock cliffs, beveled monoliths, and tapered capsules)
  const pts = wall.points;
  const n = pts.length;
  let bestDistSq = Infinity;
  let bestCx = bx;
  let bestCy = by;
  let bestEdgeNx = 0;
  let bestEdgeNy = -1;

  // Determine polygon winding so edge outward normal always points away from centroid
  const center = polygonCentroid(pts);

  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const lenSq = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, ((bx - a.x) * ex + (by - a.y) * ey) / lenSq));
    const qx = a.x + ex * t;
    const qy = a.y + ey * t;
    const dx = bx - qx;
    const dy = by - qy;
    const dSq = dx * dx + dy * dy;

    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestCx = qx;
      bestCy = qy;

      const edgeLen = Math.sqrt(lenSq);
      let enx = -ey / edgeLen;
      let eny = ex / edgeLen;
      // Ensure outward normal points away from polygon interior centroid
      if (enx * (qx - center.x) + eny * (qy - center.y) < 0) {
        enx = -enx;
        eny = -eny;
      }
      bestEdgeNx = enx;
      bestEdgeNy = eny;
    }
  }

  const inside = isPointInsideConvexPolygon(bx, by, pts);
  if (!inside && bestDistSq >= r * r) {
    return null;
  }

  if (!inside && bestDistSq > 1e-8) {
    const dist = Math.sqrt(bestDistSq);
    return {
      cx: bestCx,
      cy: bestCy,
      nx: (bx - bestCx) / dist,
      ny: (by - bestCy) / dist,
    };
  }

  return {
    cx: bestCx,
    cy: bestCy,
    nx: bestEdgeNx,
    ny: bestEdgeNy,
  };
}

export class TankMode implements IGameMode {
  private engine!: Matter.Engine;
  private mapDef: TankMapDef = TANK_MAPS.rocks;
  private stageMode: TankStageMode = 'single';
  private defaultMapId: TankMapId = 'rocks';
  private stageQueue: TankMapId[] = [];
  private randomBag: TankMapId[] = [];
  private roundNumber = 1;
  private plannedNextMapId: TankMapId | undefined = undefined;
  private teamMode = false;
  private tankFormat: TankTeamFormat = 'ffa';
  private teamCount: 2 | 3 = 2;
  private lastRedSide: 0 | 1 | null = null;
  private lastTriZonePerm: [number, number, number] | null = null;
  private winScore: number = TANK_CONFIG.defaultWinScore;
  private reloadDurationMs: number = TANK_CONFIG.reloadDurationMs;
  private speedMultiplier: number = TANK_DEFAULT_SPEED;
  private driftPreset: TankDriftPreset = 'classic';
  private teamScores: [number, number] | [number, number, number] = [0, 0];
  private roundBanner: string | undefined;
  private roundPauseTimerMs = 0;
  private pendingRoundCheckMs: number | null = null;

  private walls: WallCollider[] = [];
  private wallBodies: Matter.Body[] = [];
  private rotatorCtrl: RotatingObstacleController | null = null;
  private shortcutCtrl: ShortcutGateController | null = null;
  private tanks = new Map<string, TankState>();
  private lastSpawnIndices = new Map<string, number>();
  private bullets: BulletSimState[] = [];
  private bulletSeq = 0;
  private stepEvents: GameEvent[] = [];
  private lastEvents: GameEvent[] = [];
  private winnerText: string | undefined;

  private drawNextRandomMap(avoidMapId?: TankMapId): TankMapId {
    if (this.randomBag.length === 0) {
      this.randomBag = [...ALL_TANK_MAP_IDS];
      for (let i = this.randomBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.randomBag[i], this.randomBag[j]] = [this.randomBag[j], this.randomBag[i]];
      }
    }

    if (avoidMapId && this.randomBag[this.randomBag.length - 1] === avoidMapId) {
      const altIdx = this.randomBag.findIndex((id) => id !== avoidMapId);
      if (altIdx >= 0) {
        const lastIdx = this.randomBag.length - 1;
        [this.randomBag[altIdx], this.randomBag[lastIdx]] = [
          this.randomBag[lastIdx],
          this.randomBag[altIdx],
        ];
      } else {
        const fresh = [...ALL_TANK_MAP_IDS];
        for (let i = fresh.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
        }
        const pickedIdx = fresh.findIndex((id) => id !== avoidMapId);
        if (pickedIdx >= 0) {
          const picked = fresh.splice(pickedIdx, 1)[0];
          this.randomBag = fresh;
          return picked;
        }
      }
    }

    return this.randomBag.pop() ?? this.defaultMapId;
  }

  private pickMapForRound(roundNum: number, currentMapId?: TankMapId): TankMapId {
    if (this.stageMode === 'playlist') {
      return this.stageQueue.length > 0
        ? this.stageQueue[(roundNum - 1) % this.stageQueue.length]
        : this.defaultMapId;
    }
    if (this.stageMode === 'random') {
      return this.drawNextRandomMap(currentMapId);
    }
    return this.defaultMapId;
  }

  init(players: PlayerInfo[], settings: RoomSettings = DEFAULT_ROOM_SETTINGS): void {
    this.destroy();

    const resolved: RoomSettings = { ...DEFAULT_ROOM_SETTINGS, ...settings };
    this.defaultMapId = Object.prototype.hasOwnProperty.call(TANK_MAPS, resolved.tankMap)
      ? resolved.tankMap
      : 'rocks';
    this.stageMode =
      resolved.tankStageMode === 'single' ||
      resolved.tankStageMode === 'playlist' ||
      resolved.tankStageMode === 'random'
        ? resolved.tankStageMode
        : 'single';
    const rawQueue = Array.isArray(resolved.tankStageQueue) ? resolved.tankStageQueue : [];
    this.stageQueue = rawQueue
      .filter((id): id is TankMapId => Object.prototype.hasOwnProperty.call(TANK_MAPS, id))
      .slice(0, TANK_MAX_STAGE_QUEUE);
    this.randomBag = [];
    this.roundNumber = 1;
    this.plannedNextMapId = undefined;

    const round1Map = this.pickMapForRound(1);
    this.mapDef = TANK_MAPS[round1Map] ?? TANK_MAPS.rocks;
    if (
      resolved.tankFormat === '2v2' ||
      resolved.tankFormat === '3v3' ||
      resolved.tankFormat === '2v2v2'
    ) {
      this.tankFormat = resolved.tankFormat;
      this.teamMode = true;
    } else if (resolved.tankTeamMode) {
      this.tankFormat = players.length > 4 ? '3v3' : '2v2';
      this.teamMode = true;
    } else {
      this.tankFormat = 'ffa';
      this.teamMode = false;
    }
    this.teamCount = this.tankFormat === '2v2v2' ? 3 : 2;
    this.lastRedSide = null;
    this.lastTriZonePerm = null;
    this.winScore = Math.max(1, resolved.tankWinScore ?? TANK_CONFIG.defaultWinScore);
    this.reloadDurationMs = Math.max(250, resolved.tankReloadMs ?? TANK_CONFIG.reloadDurationMs);
    this.speedMultiplier = Number.isFinite(resolved.tankSpeed)
      ? resolved.tankSpeed
      : TANK_DEFAULT_SPEED;
    this.driftPreset =
      resolved.tankDrift === 'tight' ||
      resolved.tankDrift === 'classic' ||
      resolved.tankDrift === 'drift'
        ? resolved.tankDrift
        : 'classic';

    this.engine = Matter.Engine.create();
    this.engine.gravity.x = 0;
    this.engine.gravity.y = 0;

    this.walls = [];
    this.wallBodies = [];
    this.tanks.clear();
    this.lastSpawnIndices.clear();
    this.lastRedSide = null;
    this.lastTriZonePerm = null;
    this.bullets = [];
    this.bulletSeq = 0;
    this.teamScores = this.teamCount === 3 ? [0, 0, 0] : [0, 0];
    this.roundBanner = undefined;
    this.roundPauseTimerMs = 0;
    this.pendingRoundCheckMs = null;
    this.stepEvents = [];
    this.lastEvents = [];
    this.winnerText = undefined;

    this.buildArenaWalls();
    this.rotatorCtrl = new RotatingObstacleController(
      this.mapDef.rotators ?? [],
      this.engine.world
    );
    this.shortcutCtrl = new ShortcutGateController(
      this.mapDef.shortcutGates ?? [],
      this.mapDef.shortcutConfig,
      this.engine.world
    );
    this.spawnTanks(players);
  }

  private addBoundaryWall(
    id: string,
    x: number,
    y: number,
    width: number,
    height: number
  ): void {
    const body = Matter.Bodies.rectangle(x, y, width, height, {
      isStatic: true,
      friction: 0,
      frictionStatic: 0,
      restitution: 0,
      label: 'wall',
    });
    Matter.Composite.add(this.engine.world, body);
    this.wallBodies.push(body);
    this.walls.push({
      id,
      kind: 'aabb',
      x,
      y,
      width,
      height,
      minX: x - width / 2,
      minY: y - height / 2,
      maxX: x + width / 2,
      maxY: y + height / 2,
      variant: 'border',
    });
  }

  private addConvexPolyBody(pts: ReadonlyArray<Vec2>): void {
    const centroid = polygonCentroid(pts);
    const localVerts = pts.map((p) => ({ x: p.x, y: p.y }));
    const body = Matter.Bodies.fromVertices(
      centroid.x,
      centroid.y,
      [localVerts],
      {
        isStatic: true,
        friction: 0,
        frictionStatic: 0,
        restitution: 0,
        label: 'wall',
      },
      false,
      0,
      0,
      0
    );
    // Align body centroid exactly with the polygon's Matter vertex center
    const boundsCenter = {
      x: (body.bounds.min.x + body.bounds.max.x) / 2,
      y: (body.bounds.min.y + body.bounds.max.y) / 2,
    };
    const origMinX = Math.min(...pts.map((p) => p.x));
    const origMaxX = Math.max(...pts.map((p) => p.x));
    const origMinY = Math.min(...pts.map((p) => p.y));
    const origMaxY = Math.max(...pts.map((p) => p.y));
    const origMidX = (origMinX + origMaxX) / 2;
    const origMidY = (origMinY + origMaxY) / 2;

    Matter.Body.translate(body, {
      x: origMidX - boundsCenter.x,
      y: origMidY - boundsCenter.y,
    });
    Matter.Composite.add(this.engine.world, body);
    this.wallBodies.push(body);
  }

  private buildArenaWalls(): void {
    const t = 24;
    const halfT = t / 2;

    this.addBoundaryWall('wall_top', ARENA_WIDTH / 2, halfT, ARENA_WIDTH, t);
    this.addBoundaryWall('wall_bottom', ARENA_WIDTH / 2, ARENA_HEIGHT - halfT, ARENA_WIDTH, t);
    this.addBoundaryWall('wall_left', halfT, ARENA_HEIGHT / 2, t, ARENA_HEIGHT - t * 2);
    this.addBoundaryWall('wall_right', ARENA_WIDTH - halfT, ARENA_HEIGHT / 2, t, ARENA_HEIGHT - t * 2);

    for (const obs of this.mapDef.obstacles) {
      if (obs.kind === 'circle') {
        const body = Matter.Bodies.circle(obs.x, obs.y, obs.radius, {
          isStatic: true,
          friction: 0,
          frictionStatic: 0,
          restitution: 0,
          label: 'wall',
        });
        Matter.Composite.add(this.engine.world, body);
        this.wallBodies.push(body);
        this.walls.push({
          id: obs.id,
          kind: 'circle',
          x: obs.x,
          y: obs.y,
          radius: obs.radius,
          variant: obs.style,
        });
      } else if (obs.kind === 'capsule') {
        const pts = buildTaperedCapsuleVertices(
          obs.ax,
          obs.ay,
          obs.rA,
          obs.bx,
          obs.by,
          obs.rB,
          10
        );
        const c = polygonCentroid(pts);
        this.addConvexPolyBody(pts);
        this.walls.push({
          id: obs.id,
          kind: 'poly',
          x: c.x,
          y: c.y,
          points: pts,
          shape: 'capsule',
          ax: obs.ax,
          ay: obs.ay,
          bx: obs.bx,
          by: obs.by,
          rA: obs.rA,
          rB: obs.rB,
          variant: obs.style,
        });
      } else {
        const pts = obs.points.map((p) => ({ x: p.x, y: p.y }));
        const c = polygonCentroid(pts);
        this.addConvexPolyBody(pts);
        this.walls.push({
          id: obs.id,
          kind: 'poly',
          x: c.x,
          y: c.y,
          points: pts,
          shape: 'poly',
          variant: obs.style,
        });
      }
    }
  }

  private assignRandomizedSpawns(
    playerIds: string[],
    teamById?: ReadonlyMap<string, TeamId>
  ): Map<string, { x: number; y: number; angle: number; index: number }> {
    const result = new Map<string, { x: number; y: number; angle: number; index: number }>();
    const spawns = this.mapDef.spawns;
    const totalSpawns = spawns.length;
    const count = playerIds.length;
    if (count === 0 || totalSpawns === 0) return result;

    const useAllSix = this.teamMode && this.tankFormat === '2v2v2';
    const activeIndices =
      !useAllSix && count <= 4 && totalSpawns >= 4
        ? [0, 1, 2, 3]
        : Array.from({ length: Math.min(6, totalSpawns) }, (_, idx) => idx);

    if (this.teamMode) {
      const usedSpawnIndices = new Set<number>();

      const assignSide = (teamIds: string[], sidePool: number[]): string[] => {
        const takeCount = Math.min(teamIds.length, sidePool.length);
        if (takeCount === 0) return [...teamIds];

        // Evaluate permutations of sidePool (size <= 3, at most 6 perms) to avoid back-to-back repeats while staying random
        const perms: number[][] = [];
        const cur: number[] = [];
        const used = new Array<boolean>(sidePool.length).fill(false);
        const buildSidePerms = () => {
          if (cur.length === takeCount) {
            perms.push([...cur]);
            return;
          }
          for (let i = 0; i < sidePool.length; i++) {
            if (used[i]) continue;
            used[i] = true;
            cur.push(sidePool[i]);
            buildSidePerms();
            cur.pop();
            used[i] = false;
          }
        };
        buildSidePerms();

        let minRepeats = Infinity;
        const repeatCounts = perms.map((perm) => {
          let repeats = 0;
          for (let i = 0; i < takeCount; i++) {
            if (this.lastSpawnIndices.get(teamIds[i]) === perm[i]) repeats += 1;
          }
          if (repeats < minRepeats) minRepeats = repeats;
          return repeats;
        });

        const bestPerms = perms.filter((_, i) => repeatCounts[i] === minRepeats);
        const chosen = bestPerms[Math.floor(Math.random() * bestPerms.length)];

        for (let i = 0; i < takeCount; i++) {
          const idx = chosen[i];
          const spawn = spawns[idx];
          const id = teamIds[i];
          usedSpawnIndices.add(idx);
          this.lastSpawnIndices.set(id, idx);
          result.set(id, { x: spawn.x, y: spawn.y, angle: spawn.angle, index: idx });
        }

        return teamIds.slice(takeCount);
      };

      let overflow: string[] = [];

      if (this.tankFormat === '2v2v2') {
        const spawnDist = (a: number, b: number): number =>
          Math.hypot(spawns[a].x - spawns[b].x, spawns[a].y - spawns[b].y);

        let bestZones: [number[], number[], number[]] | null = null;
        if (activeIndices.length >= 6) {
          let bestZoneDist = Infinity;
          const n = activeIndices.length;
          for (let j0 = 1; j0 < n; j0++) {
            const rem1: number[] = [];
            for (let k = 1; k < n; k++) {
              if (k !== j0) rem1.push(activeIndices[k]);
            }
            const pair0 = [activeIndices[0], activeIndices[j0]];
            const d0 = spawnDist(pair0[0], pair0[1]);

            for (let j1 = 1; j1 < rem1.length; j1++) {
              const pair1 = [rem1[0], rem1[j1]];
              const pair2 = rem1.filter((_, idx) => idx !== 0 && idx !== j1);
              const totalDist =
                d0 +
                spawnDist(pair1[0], pair1[1]) +
                (pair2.length >= 2 ? spawnDist(pair2[0], pair2[1]) : 0);
              if (totalDist < bestZoneDist) {
                bestZoneDist = totalDist;
                bestZones = [pair0, pair1, pair2];
              }
            }
          }
        }

        const zones: [number[], number[], number[]] = bestZones ?? [
          activeIndices.slice(0, 2),
          activeIndices.slice(2, 4),
          activeIndices.slice(4, 6),
        ];

        const allTriPerms: readonly [number, number, number][] = [
          [0, 1, 2],
          [0, 2, 1],
          [1, 0, 2],
          [1, 2, 0],
          [2, 0, 1],
          [2, 1, 0],
        ];
        const prevPerm = this.lastTriZonePerm;
        const validPerms =
          prevPerm === null
            ? allTriPerms
            : allTriPerms.filter(
                (p) => p[0] !== prevPerm[0] && p[1] !== prevPerm[1] && p[2] !== prevPerm[2]
              );
        const chosenPerm = validPerms[Math.floor(Math.random() * validPerms.length)];
        this.lastTriZonePerm = chosenPerm;

        const teamGroups: [string[], string[], string[]] = [[], [], []];
        for (const id of playerIds) {
          const rawTeam = teamById?.get(id) ?? this.tanks.get(id)?.player.team ?? 0;
          const team: TeamId = rawTeam === 1 || rawTeam === 2 ? rawTeam : 0;
          teamGroups[team].push(id);
        }

        overflow = [
          ...assignSide(teamGroups[0], zones[chosenPerm[0]]),
          ...assignSide(teamGroups[1], zones[chosenPerm[1]]),
          ...assignSide(teamGroups[2], zones[chosenPerm[2]]),
        ];
      } else {
        const sorted = [...activeIndices].sort((a, b) => {
          const dx = spawns[a].x - spawns[b].x;
          if (Math.abs(dx) > 1e-6) return dx;
          return spawns[a].y - spawns[b].y;
        });
        const half = Math.ceil(sorted.length / 2);
        const leftSide = sorted.slice(0, half);
        const rightSide = sorted.slice(half);

        const redSide: 0 | 1 =
          this.lastRedSide === null
            ? Math.random() < 0.5
              ? 0
              : 1
            : this.lastRedSide === 0
              ? 1
              : 0;
        this.lastRedSide = redSide;

        const redPool = redSide === 0 ? leftSide : rightSide;
        const bluePool = redSide === 0 ? rightSide : leftSide;

        const redPlayers: string[] = [];
        const bluePlayers: string[] = [];
        for (const id of playerIds) {
          const team = teamById?.get(id) ?? this.tanks.get(id)?.player.team ?? 0;
          if (team === 0) redPlayers.push(id);
          else bluePlayers.push(id);
        }

        overflow = [...assignSide(redPlayers, redPool), ...assignSide(bluePlayers, bluePool)];
      }

      if (overflow.length > 0) {
        const remaining = activeIndices.filter((idx) => !usedSpawnIndices.has(idx));
        const fallbackPool = remaining.length > 0 ? remaining : [...activeIndices];
        for (let i = fallbackPool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [fallbackPool[i], fallbackPool[j]] = [fallbackPool[j], fallbackPool[i]];
        }
        for (let i = 0; i < overflow.length; i++) {
          const idx = fallbackPool[i % fallbackPool.length];
          const spawn = spawns[idx];
          const id = overflow[i];
          this.lastSpawnIndices.set(id, idx);
          result.set(id, { x: spawn.x, y: spawn.y, angle: spawn.angle, index: idx });
        }
      }

      return result;
    }

    if (count > activeIndices.length) {
      const pool = [...activeIndices];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = pool[i];
        pool[i] = pool[j];
        pool[j] = tmp;
      }
      for (let i = 0; i < count; i++) {
        const idx = pool[i % pool.length];
        const spawn = spawns[idx];
        const id = playerIds[i];
        this.lastSpawnIndices.set(id, idx);
        result.set(id, { x: spawn.x, y: spawn.y, angle: spawn.angle, index: idx });
      }
      return result;
    }

    // Enumerate all exact ordered permutations of `count` distinct spawn indices
    // (e.g. for 4 classic corners: P(4,2)=12, P(4,3)=24, P(4,4)=24; for 6 spawns: P(6,5)=720, P(6,6)=720).
    const permutations: number[][] = [];
    const current: number[] = [];
    const used = new Array<boolean>(activeIndices.length).fill(false);

    const buildPerms = () => {
      if (current.length === count) {
        permutations.push([...current]);
        return;
      }
      for (let i = 0; i < activeIndices.length; i++) {
        if (used[i]) continue;
        used[i] = true;
        current.push(activeIndices[i]);
        buildPerms();
        current.pop();
        used[i] = false;
      }
    };
    buildPerms();

    const evaluated = permutations.map((assigned) => {
      let minPairDist = count <= 1 ? 0 : Infinity;
      for (let i = 0; i < count; i++) {
        const si = spawns[assigned[i]];
        for (let j = i + 1; j < count; j++) {
          const sj = spawns[assigned[j]];
          const d = Math.hypot(si.x - sj.x, si.y - sj.y);
          if (d < minPairDist) minPairDist = d;
        }
      }

      let repeatCount = 0;
      for (let i = 0; i < count; i++) {
        if (this.lastSpawnIndices.get(playerIds[i]) === assigned[i]) {
          repeatCount += 1;
        }
      }

      return { assigned, minPairDist, repeatCount };
    });

    const globalMaxMinPairDist = Math.max(...evaluated.map((c) => c.minPairDist));
    const farthestApart = evaluated.filter(
      (c) => c.minPairDist >= globalMaxMinPairDist * 0.88
    );

    const minRepeats = Math.min(...farthestApart.map((c) => c.repeatCount));
    const bestPool = farthestApart.filter((c) => c.repeatCount === minRepeats);
    const chosenCandidate = bestPool[Math.floor(Math.random() * bestPool.length)];

    for (let i = 0; i < count; i++) {
      const idx = chosenCandidate.assigned[i];
      const spawn = spawns[idx];
      const id = playerIds[i];
      this.lastSpawnIndices.set(id, idx);
      result.set(id, { x: spawn.x, y: spawn.y, angle: spawn.angle, index: idx });
    }

    return result;
  }

  private spawnTanks(players: PlayerInfo[]): void {
    const spawns = this.mapDef.spawns;
    const teamById = new Map<string, TeamId>(players.map((p) => [p.id, p.team]));
    const assignedSpawns = this.assignRandomizedSpawns(
      players.map((p) => p.id),
      teamById
    );
    for (const player of players) {
      const spawn = assignedSpawns.get(player.id) ?? spawns[player.slot % spawns.length];
      const color = this.teamMode ? TEAM_COLORS[player.team % TEAM_COLORS.length] : player.color;

      const body = Matter.Bodies.circle(spawn.x, spawn.y, TANK_CONFIG.radius, {
        friction: 0,
        frictionStatic: 0,
        frictionAir: 0,
        restitution: 0.05,
        inertia: Infinity,
        label: 'tank',
      });
      Matter.Body.setAngle(body, spawn.angle);
      Matter.Composite.add(this.engine.world, body);

      this.tanks.set(player.id, {
        player,
        body,
        bodyInWorld: true,
        color,
        tankCustomization: sanitizeTankCustomization(player.tankCustomization),
        angle: spawn.angle,
        alive: true,
        reloadRemainingMs: 0,
        driveVx: 0,
        driveVy: 0,
        knockbackVx: 0,
        knockbackVy: 0,
        knockbackSpinRemaining: 0,
        score: 0,
        shotsFired: 0,
        hits: 0,
        kills: 0,
        bankKills: 0,
        lastProcessedSeq: 0,
        input: { seq: 0, moveX: 0, moveY: 0, action: false },
      });
    }
  }

  private resetRound(): void {
    this.bullets = [];
    this.roundBanner = undefined;
    this.pendingRoundCheckMs = null;
    this.roundNumber += 1;

    const prevMapId = this.mapDef.id;
    const nextMapId =
      this.plannedNextMapId ?? this.pickMapForRound(this.roundNumber, this.mapDef.id);
    this.plannedNextMapId = undefined;

    if (nextMapId !== this.mapDef.id) {
      for (const body of this.wallBodies) {
        Matter.Composite.remove(this.engine.world, body);
      }
      this.wallBodies = [];
      this.walls = [];
      this.lastSpawnIndices.clear();
      this.mapDef = TANK_MAPS[nextMapId] ?? TANK_MAPS.rocks;
      this.buildArenaWalls();
    }

    if (this.mapDef.id !== prevMapId || !this.rotatorCtrl) {
      this.rotatorCtrl?.destroy();
      this.rotatorCtrl = new RotatingObstacleController(
        this.mapDef.rotators ?? [],
        this.engine.world
      );
    }
    this.shortcutCtrl?.destroy();
    this.shortcutCtrl = new ShortcutGateController(
      this.mapDef.shortcutGates ?? [],
      this.mapDef.shortcutConfig,
      this.engine.world
    );

    const spawns = this.mapDef.spawns;
    const teamById = new Map<string, TeamId>(
      Array.from(this.tanks.values()).map((t) => [t.player.id, t.player.team])
    );
    const assignedSpawns = this.assignRandomizedSpawns(Array.from(this.tanks.keys()), teamById);
    for (const tank of this.tanks.values()) {
      const spawn =
        assignedSpawns.get(tank.player.id) ?? spawns[tank.player.slot % spawns.length];
      tank.alive = true;
      tank.reloadRemainingMs = 0;
      tank.driveVx = 0;
      tank.driveVy = 0;
      tank.knockbackVx = 0;
      tank.knockbackVy = 0;
      tank.knockbackSpinRemaining = 0;
      tank.angle = spawn.angle;
      tank.input = {
        seq: tank.lastProcessedSeq,
        moveX: 0,
        moveY: 0,
        action: false,
        desiredAngle: undefined,
        fireAngle: undefined,
      };
      Matter.Body.setPosition(tank.body, { x: spawn.x, y: spawn.y });
      Matter.Body.setVelocity(tank.body, { x: 0, y: 0 });
      Matter.Body.setAngle(tank.body, spawn.angle);
      if (!tank.bodyInWorld) {
        Matter.Composite.add(this.engine.world, tank.body);
        tank.bodyInWorld = true;
      }
    }
  }

  private killTank(tank: TankState): void {
    if (!tank.alive) return;
    tank.alive = false;
    if (tank.bodyInWorld) {
      Matter.Composite.remove(this.engine.world, tank.body);
      tank.bodyInWorld = false;
    }
    this.stepEvents.push({
      type: 'explosion',
      x: tank.body.position.x,
      y: tank.body.position.y,
      ownerId: tank.player.id,
    });
    if (this.pendingRoundCheckMs === null) {
      this.pendingRoundCheckMs = ROUND_CHECK_GRACE_MS;
    }
  }

  private applySelfBulletKnockback(tank: TankState, bullet: BulletSimState): void {
    const dirX = bullet.vx / bullet.speed;
    const dirY = bullet.vy / bullet.speed;

    // Push tank back along the bullet's travel direction
    tank.knockbackVx += dirX * TANK_CONFIG.selfKnockbackSpeed;
    tank.knockbackVy += dirY * TANK_CONFIG.selfKnockbackSpeed;

    // Rotate tank based on impact angle / off-center hit offset
    const rx = bullet.x - tank.body.position.x;
    const ry = bullet.y - tank.body.position.y;
    const cross = rx * dirY - ry * dirX;
    const relAngle = normalizeAngle(Math.atan2(dirY, dirX) - tank.angle);
    const spinDir =
      Math.abs(cross) > 2.0 ? Math.sign(cross) : Math.sin(relAngle) >= 0 ? 1 : -1;
    const spinAmount = 0.24 + Math.min(0.22, Math.abs(cross) * 0.012);
    tank.knockbackSpinRemaining += spinDir * spinAmount;
    tank.input.desiredAngle = undefined;

    this.stepEvents.push({
      type: 'bounce',
      x: bullet.x,
      y: bullet.y,
      ownerId: tank.player.id,
    });
  }

  private evaluateRoundEnd(): void {
    if (this.roundPauseTimerMs > 0 || this.winnerText) return;

    const aliveTanks: TankState[] = [];
    for (const tank of this.tanks.values()) {
      if (tank.alive) aliveTanks.push(tank);
    }

    if (this.teamMode) {
      const aliveTeams = new Set<TeamId>();
      for (const tank of aliveTanks) {
        aliveTeams.add(tank.player.team);
      }
      if (aliveTeams.size > 1) return;

      if (aliveTeams.size === 1) {
        const winnerTeam = aliveTeams.values().next().value as TeamId;
        const nextScore = (this.teamScores[winnerTeam] ?? 0) + 1;
        this.teamScores[winnerTeam] = nextScore;
        for (const tank of this.tanks.values()) {
          if (tank.player.team === winnerTeam) {
            tank.score = nextScore;
            tank.player.score = nextScore;
          }
        }
        const teamName = TEAM_NAMES[winnerTeam] ?? 'Red';
        this.roundBanner = `${teamName} Team Scores!`;
        this.stepEvents.push({ type: 'roundEnd' });

        if (nextScore >= this.winScore) {
          this.winnerText = `${teamName} Team Wins!`;
          this.stepEvents.push({ type: 'win' });
          return;
        }
      } else {
        this.roundBanner = 'DRAW ROUND!';
        this.stepEvents.push({ type: 'roundEnd' });
      }

      this.plannedNextMapId = this.pickMapForRound(this.roundNumber + 1, this.mapDef.id);
      this.bullets = [];
      this.roundPauseTimerMs = TANK_CONFIG.roundEndPauseMs;
      return;
    }

    if (aliveTanks.length > 1) return;

    if (aliveTanks.length === 1) {
      const survivor = aliveTanks[0];
      survivor.score += 1;
      survivor.player.score = survivor.score;
      this.roundBanner = `${survivor.player.name.toUpperCase()} SURVIVED!`;
      this.stepEvents.push({ type: 'roundEnd' });

      if (survivor.score >= this.winScore) {
        this.winnerText = `${survivor.player.name} Wins!`;
        this.stepEvents.push({ type: 'win' });
        return;
      }
    } else {
      this.roundBanner = 'DRAW ROUND!';
      this.stepEvents.push({ type: 'roundEnd' });
    }

    this.plannedNextMapId = this.pickMapForRound(this.roundNumber + 1, this.mapDef.id);
    this.bullets = [];
    this.roundPauseTimerMs = TANK_CONFIG.roundEndPauseMs;
  }

  applyInput(playerId: string, input: PlayerInput): void {
    const tank = this.tanks.get(playerId);
    if (!tank) return;
    const seq = Number.isFinite(input.seq) ? input.seq : 0;
    if (seq >= tank.lastProcessedSeq) {
      tank.lastProcessedSeq = seq;
    }

    tank.input = {
      seq,
      moveX: clampInput(input.moveX),
      moveY: clampInput(input.moveY),
      action: Boolean(input.action),
      desiredAngle:
        typeof input.desiredAngle === 'number' && Number.isFinite(input.desiredAngle)
          ? normalizeAngle(input.desiredAngle)
          : undefined,
      fireAngle:
        typeof input.fireAngle === 'number' && Number.isFinite(input.fireAngle)
          ? normalizeAngle(input.fireAngle)
          : undefined,
    };
  }

  removePlayer(playerId: string): void {
    const tank = this.tanks.get(playerId);
    if (!tank) return;
    if (tank.bodyInWorld) {
      Matter.Composite.remove(this.engine.world, tank.body);
      tank.bodyInWorld = false;
    }
    this.tanks.delete(playerId);
    this.lastSpawnIndices.delete(playerId);
    this.bullets = this.bullets.filter((bullet) => bullet.ownerId !== playerId);
    if (!this.winnerText && this.roundPauseTimerMs <= 0 && !this.roundBanner) {
      this.evaluateRoundEnd();
    }
  }

  private spawnBullet(tank: TankState): void {
    const radius = TANK_CONFIG.bulletRadius;
    const speed = getTankBulletSpeed(this.speedMultiplier);
    const scale = getTankSpeedScale(this.speedMultiplier);
    const maxAgeMs = Math.round(
      Math.min(9500, Math.max(3600, TANK_CONFIG.bulletMaxAgeMs / scale))
    );
    const offset = TANK_CONFIG.radius + radius + 4;

    const cosA = Math.cos(tank.angle);
    const sinA = Math.sin(tank.angle);
    let bx = tank.body.position.x + cosA * offset;
    let by = tank.body.position.y + sinA * offset;

    let muzzleBlocked = false;
    for (const wall of this.walls) {
      if (testCircleVsWall(bx, by, radius + 0.5, wall) !== null) {
        muzzleBlocked = true;
        break;
      }
    }
    if (!muzzleBlocked) {
      const dynamicPolys = [
        ...(this.rotatorCtrl?.getActivePolygons() ?? []),
        ...(this.shortcutCtrl?.getSolidPolygons() ?? []),
      ];
      for (const poly of dynamicPolys) {
        if (collideCirclePolygon(bx, by, radius + 0.5, poly) !== null) {
          muzzleBlocked = true;
          break;
        }
      }
    }
    if (muzzleBlocked) {
      bx = tank.body.position.x;
      by = tank.body.position.y;
    }

    this.bulletSeq += 1;
    tank.shotsFired += 1;
    this.bullets.push({
      id: `bullet_${this.bulletSeq}`,
      ownerId: tank.player.id,
      color: tank.color,
      x: bx,
      y: by,
      vx: cosA * speed,
      vy: sinA * speed,
      radius,
      speed,
      bounces: 0,
      maxBounces: TANK_CONFIG.maxBounces,
      seamDebounceMs: 0,
      ageMs: 0,
      maxAgeMs,
      trail: [{ x: bx, y: by }],
    });

    this.stepEvents.push({
      type: 'shoot',
      x: bx,
      y: by,
      ownerId: tank.player.id,
    });
  }

  private resolveBulletWallHit(
    b: BulletSimState,
    nx: number,
    ny: number
  ): 'ignore' | 'bounced' | 'destroyed' {
    const dot = b.vx * nx + b.vy * ny;
    if (dot >= 0) return 'ignore';

    // Ignore duplicate seam hit within 36ms of a bounce (prevents miter/90-degree V-pocket seams from double-counting)
    if (b.seamDebounceMs <= 0) {
      b.bounces += 1;
      b.seamDebounceMs = 36;
    }

    if (b.bounces > b.maxBounces) {
      this.stepEvents.push({ type: 'explosion', x: b.x, y: b.y });
      return 'destroyed';
    }

    b.vx = b.vx - 2 * dot * nx;
    b.vy = b.vy - 2 * dot * ny;
    const len = Math.hypot(b.vx, b.vy) || 1;
    b.vx = (b.vx / len) * b.speed;
    b.vy = (b.vy / len) * b.speed;

    b.trail.push({ x: b.x, y: b.y });
    if (b.trail.length > MAX_TRAIL_VERTICES) {
      b.trail.shift();
    }
    this.stepEvents.push({ type: 'bounce', x: b.x, y: b.y });
    return 'bounced';
  }

  /**
   * Swept circle solver against AABB borders, circles, capsules, irregular rock polygons,
   * and dynamic rotating/shortcut polygons.
   */
  private stepBullets(dtMs: number): void {
    if (this.bullets.length === 0) return;

    const substeps = Math.max(
      BULLET_SUBSTEPS,
      Math.ceil(BULLET_SUBSTEPS * getTankSpeedScale(this.speedMultiplier))
    );
    const dtSec = dtMs / 1000;
    const subDtSec = dtSec / substeps;
    const subDtMs = dtMs / substeps;
    const tankRadius = TANK_CONFIG.radius;
    const dynamicPolys: Vec2[][] = [
      ...(this.rotatorCtrl?.getActivePolygons() ?? []),
      ...(this.shortcutCtrl?.getSolidPolygons() ?? []),
    ];

    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      let destroyed = false;

      for (let s = 0; s < substeps; s++) {
        b.ageMs += subDtMs;
        if (b.seamDebounceMs > 0) {
          b.seamDebounceMs = Math.max(0, b.seamDebounceMs - subDtMs);
        }
        if (b.ageMs >= b.maxAgeMs) {
          destroyed = true;
          break;
        }

        b.x += b.vx * subDtSec;
        b.y += b.vy * subDtSec;

        let hitResolved = false;

        for (const wall of this.walls) {
          const hit = testCircleVsWall(b.x, b.y, b.radius, wall);
          if (!hit) continue;

          b.x = hit.cx + hit.nx * (b.radius + 0.5);
          b.y = hit.cy + hit.ny * (b.radius + 0.5);
          const outcome = this.resolveBulletWallHit(b, hit.nx, hit.ny);
          if (outcome === 'ignore') continue;
          if (outcome === 'destroyed') destroyed = true;
          hitResolved = true;
          break;
        }

        if (!destroyed && !hitResolved) {
          for (const poly of dynamicPolys) {
            const hit = collideCirclePolygon(b.x, b.y, b.radius, poly);
            if (!hit) continue;

            b.x += hit.nx * (hit.pen + 0.5);
            b.y += hit.ny * (hit.pen + 0.5);
            const outcome = this.resolveBulletWallHit(b, hit.nx, hit.ny);
            if (outcome === 'ignore') continue;
            if (outcome === 'destroyed') destroyed = true;
            break;
          }
        }

        if (destroyed) {
          break;
        }

        const hitDistSq = (b.radius + tankRadius) * (b.radius + tankRadius);
        for (const tank of this.tanks.values()) {
          if (!tank.alive) continue;

          const isOwner = b.ownerId === tank.player.id;
          if (isOwner && b.bounces === 0 && b.ageMs < SELF_HIT_GRACE_MS) {
            continue;
          }

          const dx = b.x - tank.body.position.x;
          const dy = b.y - tank.body.position.y;
          if (dx * dx + dy * dy < hitDistSq) {
            destroyed = true;
            const ownerTank = this.tanks.get(b.ownerId);
            const isTeammate =
              this.teamMode &&
              !isOwner &&
              ownerTank !== undefined &&
              ownerTank.player.team === tank.player.team;
            if (isOwner || isTeammate) {
              // Returning self-shot or friendly team shot pushes tank back & rotates slightly instead of killing
              this.applySelfBulletKnockback(tank, b);
            } else {
              if (ownerTank) {
                ownerTank.hits += 1;
                ownerTank.kills += 1;
                if (b.bounces > 0) {
                  ownerTank.bankKills += 1;
                }
              }
              this.killTank(tank);
            }
            break;
          }
        }

        if (destroyed) {
          break;
        }
      }

      if (destroyed) {
        this.bullets.splice(i, 1);
      }
    }
  }

  getBulletsDebug(): ReadonlyArray<BulletSimState> {
    return this.bullets;
  }

  getWallBodyCountDebug(): number {
    return this.wallBodies.length;
  }

  getWorldBodyCountDebug(): number {
    return this.engine ? Matter.Composite.allBodies(this.engine.world).length : 0;
  }

  getTankDebug(playerId: string): { x: number; y: number; angle: number; alive: boolean } | undefined {
    const t = this.tanks.get(playerId);
    if (!t) return undefined;
    return {
      x: t.body.position.x,
      y: t.body.position.y,
      angle: t.angle,
      alive: t.alive,
    };
  }

  setTankPoseForTest(playerId: string, x: number, y: number, angle: number): void {
    const t = this.tanks.get(playerId);
    if (!t) return;
    t.angle = normalizeAngle(angle);
    t.driveVx = 0;
    t.driveVy = 0;
    t.knockbackVx = 0;
    t.knockbackVy = 0;
    t.knockbackSpinRemaining = 0;
    Matter.Body.setPosition(t.body, { x, y });
    Matter.Body.setVelocity(t.body, { x: 0, y: 0 });
    Matter.Body.setAngle(t.body, t.angle);
  }

  setTankAliveForTest(playerId: string, alive: boolean): void {
    const tank = this.tanks.get(playerId);
    if (tank) {
      tank.alive = alive;
    }
  }

  stepCountdown(dtMs: number): void {
    this.rotatorCtrl?.step(dtMs / 1000, [], TANK_CONFIG.radius);
  }

  step(dtMs: number): GameEvent[] {
    this.stepEvents = [];

    if (this.winnerText) {
      this.lastEvents = [];
      return [];
    }

    let roundEndWindow = false;
    if (this.roundPauseTimerMs > 0) {
      this.roundPauseTimerMs = Math.max(0, this.roundPauseTimerMs - dtMs);
      if (this.roundPauseTimerMs <= 0) {
        this.resetRound();
        this.lastEvents = [...this.stepEvents];
        return this.stepEvents;
      }
      roundEndWindow = !this.winnerText;
    }

    const dtSec = dtMs / 1000;

    for (const tank of this.tanks.values()) {
      const prevReload = tank.reloadRemainingMs;
      if (prevReload > 0) {
        tank.reloadRemainingMs = Math.max(0, prevReload - dtMs);
        if (tank.alive && prevReload > 0 && tank.reloadRemainingMs === 0) {
          this.stepEvents.push({
            type: 'reload_ready',
            x: tank.body.position.x,
            y: tank.body.position.y,
            ownerId: tank.player.id,
          });
        }
      }

      if (!tank.alive) continue;

      // Tank-tread controls:
      // moveX = rotation only (-1 left, +1 right)
      // moveY = drive forward (+1) or reverse (-1) along facing angle
      const turn = clampInput(tank.input.moveX);
      const throttle = clampInput(tank.input.moveY);
      const turnRate = getTankTurnRate(this.speedMultiplier);

      if (Math.abs(tank.knockbackSpinRemaining) <= 0.002 && tank.input.desiredAngle !== undefined) {
        const diff = normalizeAngle(tank.input.desiredAngle - tank.angle);
        const maxStep = turnRate * dtSec;
        if (Math.abs(diff) <= maxStep) {
          tank.angle = tank.input.desiredAngle;
        } else {
          tank.angle = normalizeAngle(tank.angle + Math.sign(diff) * maxStep);
        }
      } else if (Math.abs(turn) > TANK_CONFIG.inputDeadzone) {
        tank.angle = normalizeAngle(tank.angle + turn * turnRate * dtSec);
      }

      // Apply smooth rotational twist from self-bullet impact
      if (Math.abs(tank.knockbackSpinRemaining) > 0.002) {
        const spinStep = tank.knockbackSpinRemaining * 0.35;
        tank.knockbackSpinRemaining -= spinStep;
        tank.angle = normalizeAngle(tank.angle + spinStep);
      } else {
        tank.knockbackSpinRemaining = 0;
      }

      Matter.Body.setAngle(tank.body, tank.angle);

      const { vx: driveVx, vy: driveVy } = stepTankDriveVelocity(
        tank.driveVx,
        tank.driveVy,
        tank.angle,
        throttle,
        dtSec,
        this.speedMultiplier,
        this.driftPreset
      );
      tank.driveVx = driveVx;
      tank.driveVy = driveVy;

      // Decay knockback impulse cleanly
      tank.knockbackVx *= 0.87;
      tank.knockbackVy *= 0.87;
      if (Math.abs(tank.knockbackVx) < 0.04) tank.knockbackVx = 0;
      if (Math.abs(tank.knockbackVy) < 0.04) tank.knockbackVy = 0;

      Matter.Body.setVelocity(tank.body, {
        x: driveVx + tank.knockbackVx,
        y: driveVy + tank.knockbackVy,
      });

      if (!roundEndWindow && tank.input.action && tank.reloadRemainingMs <= 0) {
        if (tank.input.fireAngle !== undefined && Math.abs(tank.knockbackSpinRemaining) <= 0.002) {
          const fireDiff = normalizeAngle(tank.input.fireAngle - tank.angle);
          const appliedDiff = Math.max(
            -MAX_FIRE_ANGLE_CORRECTION,
            Math.min(MAX_FIRE_ANGLE_CORRECTION, fireDiff)
          );
          tank.angle = normalizeAngle(tank.angle + appliedDiff);
          Matter.Body.setAngle(tank.body, tank.angle);
        }
        tank.reloadRemainingMs = this.reloadDurationMs;
        this.spawnBullet(tank);
        tank.input.fireAngle = undefined;
      }
    }

    if (!this.roundBanner || roundEndWindow) {
      const aliveBodies: Matter.Body[] = [];
      for (const tank of this.tanks.values()) {
        if (tank.alive) aliveBodies.push(tank.body);
      }
      this.rotatorCtrl?.step(dtSec, aliveBodies, TANK_CONFIG.radius);
      this.shortcutCtrl?.step(dtMs, aliveBodies, TANK_CONFIG.radius);
    }

    Matter.Engine.update(this.engine, dtMs);

    // Sync drive velocity to post-collision body velocity (preserving wall slide & stop)
    // whenever no transient knockback impulse is overriding body.velocity.
    for (const tank of this.tanks.values()) {
      if (!tank.alive) continue;
      if (tank.knockbackVx === 0 && tank.knockbackVy === 0) {
        tank.driveVx = tank.body.velocity.x;
        tank.driveVy = tank.body.velocity.y;
      }
    }

    if (!roundEndWindow) {
      this.stepBullets(dtMs);
    }

    if (!roundEndWindow && this.pendingRoundCheckMs !== null) {
      this.pendingRoundCheckMs -= dtMs;
      if (this.pendingRoundCheckMs <= 0) {
        this.pendingRoundCheckMs = null;
        this.evaluateRoundEnd();
      }
    }

    this.lastEvents = [...this.stepEvents];
    return this.stepEvents;
  }

  getSnapshot(tick: number, phase: RoomPhase, countdownSec: number): GameSnapshot {
    const entities: EntityState[] = [];
    const scores: Record<string, number> = {};
    const matchStats: Record<string, PlayerMatchStats> = {};
    const now = Date.now();

    for (const tank of this.tanks.values()) {
      scores[tank.player.id] = tank.score;
      matchStats[tank.player.id] = {
        shotsFired: tank.shotsFired,
        hits: tank.hits,
        kills: tank.kills,
        bankKills: tank.bankKills,
      };
      const reloadPct =
        this.reloadDurationMs > 0
          ? Math.max(0, Math.min(1, 1 - tank.reloadRemainingMs / this.reloadDurationMs))
          : 1;

      entities.push({
        id: tank.player.id,
        kind: 'tank',
        x: tank.body.position.x,
        y: tank.body.position.y,
        angle: tank.angle,
        vx: tank.body.velocity.x,
        vy: tank.body.velocity.y,
        radius: TANK_CONFIG.radius,
        width: TANK_CONFIG.hullWidth,
        height: TANK_CONFIG.hullHeight,
        color: tank.color,
        ownerId: tank.player.id,
        team: tank.player.team,
        hp: tank.alive ? 1 : 0,
        reloadPct,
        lastInputSeq: tank.lastProcessedSeq,
        tankCustomization: tank.tankCustomization,
      });
    }

    for (const bullet of this.bullets) {
      entities.push({
        id: bullet.id,
        kind: 'bullet',
        x: bullet.x,
        y: bullet.y,
        angle: Math.atan2(bullet.vy, bullet.vx),
        vx: bullet.vx,
        vy: bullet.vy,
        radius: bullet.radius,
        color: bullet.color,
        ownerId: bullet.ownerId,
        bounces: bullet.bounces,
        trail: bullet.trail.map((pt) => ({ x: pt.x, y: pt.y })),
      });
    }

    return {
      tick,
      timestamp: now,
      serverTime: now,
      mode: 'tank',
      phase,
      countdownSec,
      timeRemainingSec: 0,
      entities,
      scores,
      matchStats,
      ...(this.teamMode
        ? {
            teamScores:
              this.teamCount === 3
                ? ([
                    this.teamScores[0],
                    this.teamScores[1],
                    this.teamScores[2] ?? 0,
                  ] as [number, number, number])
                : ([this.teamScores[0], this.teamScores[1]] as [number, number]),
          }
        : {}),
      winnerText: this.winnerText,
      roundBanner: this.roundBanner,
      roundNumber: this.roundNumber,
      nextMapId:
        this.roundBanner &&
        !this.winnerText &&
        this.plannedNextMapId &&
        this.plannedNextMapId !== this.mapDef.id
          ? this.plannedNextMapId
          : undefined,
      mapId: this.mapDef.id,
      tankMapState: {
        mapId: this.mapDef.id,
        theme: this.mapDef.theme ?? 'desert',
        rotators: this.rotatorCtrl?.getSnapshotState() ?? [],
        gates: this.shortcutCtrl?.getSnapshotState() ?? [],
      },
      winScore: this.winScore,
      reloadDurationMs: this.reloadDurationMs,
      tankSpeed: this.speedMultiplier,
      tankDrift: this.driftPreset,
      teamMode: this.teamMode,
      tankFormat: this.tankFormat,
      events: [...this.lastEvents],
    };
  }

  isGameOver(): { over: boolean; winnerText?: string } {
    if (this.winnerText) {
      return { over: true, winnerText: this.winnerText };
    }
    return { over: false };
  }

  destroy(): void {
    this.rotatorCtrl?.destroy();
    this.rotatorCtrl = null;
    this.shortcutCtrl?.destroy();
    this.shortcutCtrl = null;
    if (this.engine) {
      Matter.Composite.clear(this.engine.world, false);
      Matter.Engine.clear(this.engine);
    }
    this.walls = [];
    this.wallBodies = [];
    this.tanks.clear();
    this.lastSpawnIndices.clear();
    this.lastRedSide = null;
    this.lastTriZonePerm = null;
    this.bullets = [];
    this.randomBag = [];
    this.plannedNextMapId = undefined;
    this.roundNumber = 1;
  }
}
