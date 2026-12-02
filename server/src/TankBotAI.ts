import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  getTankBulletSpeed,
  polygonCentroid,
  TANK_CONFIG,
  TANK_MAPS,
  transformPolygon,
  type EntityState,
  type GameSnapshot,
  type PlayerInfo,
  type PlayerInput,
  type RoomSettings,
  type TankMapId,
  type TankObstacleDef,
  type Vec2,
} from '@action24/shared';

export type TankBotPersonality = 'flanker' | 'brawler' | 'sharpshooter';

interface WallHit {
  cx: number;
  cy: number;
  nx: number;
  ny: number;
}

interface RaySegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  bounced: boolean;
}

interface RayTraceResult {
  segments: RaySegment[];
  totalDist: number;
  bounces: number;
  hitWall: boolean;
}

interface BankShotCache {
  targetId: string;
  aimAngle: number | null;
  validUntilTick: number;
}

interface BotBrain {
  personality: TankBotPersonality;
  strafeDir: -1 | 1;
  strafeTimerTicks: number;
  tickCount: number;
  prevX: number;
  prevY: number;
  lastMoveY: number;
  stuckTicks: number;
  unstuckTicks: number;
  unstuckSide: -1 | 1;
  bankCache: BankShotCache | null;
}

const PERSONALITIES: readonly TankBotPersonality[] = ['flanker', 'brawler', 'sharpshooter'];
const TANK_ARENA_MARGIN = 24;
const FEELER_ANGLES_RAD = [
  (-65 * Math.PI) / 180,
  (-30 * Math.PI) / 180,
  0,
  (30 * Math.PI) / 180,
  (65 * Math.PI) / 180,
] as const;

// 18 candidate offsets (±20° to ±155°) for 1-bounce bank shots
const BANK_CANDIDATE_OFFSETS_DEG = [
  20, -20, 35, -35, 50, -50, 65, -65, 80, -80, 96, -96, 114, -114, 134, -134, 155, -155,
] as const;

const polyCentroidCache = new WeakMap<TankObstacleDef, Vec2>();

function getCachedCentroid(obs: Extract<TankObstacleDef, { kind: 'poly' }>): Vec2 {
  let c = polyCentroidCache.get(obs);
  if (!c) {
    c = polygonCentroid(obs.points);
    polyCentroidCache.set(obs, c);
  }
  return c;
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clampAxis(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(-1, Math.min(1, v));
}

function distToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
  const cx = ax + vx * t;
  const cy = ay + vy * t;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

function isPointInPolygon(px: number, py: number, pts: ReadonlyArray<Vec2>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isPointBlocked(
  px: number,
  py: number,
  padding: number,
  obstacles: ReadonlyArray<TankObstacleDef>
): boolean {
  const minBound = TANK_ARENA_MARGIN + padding;
  if (
    px <= minBound ||
    px >= ARENA_WIDTH - minBound ||
    py <= minBound ||
    py >= ARENA_HEIGHT - minBound
  ) {
    return true;
  }

  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (obs.kind === 'circle') {
      const dx = px - obs.x;
      const dy = py - obs.y;
      const r = obs.radius + padding;
      if (dx * dx + dy * dy <= r * r) return true;
    } else if (obs.kind === 'capsule') {
      const vx = obs.bx - obs.ax;
      const vy = obs.by - obs.ay;
      const lenSq = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((px - obs.ax) * vx + (py - obs.ay) * vy) / lenSq));
      const cx = obs.ax + vx * t;
      const cy = obs.ay + vy * t;
      const r = obs.rA + (obs.rB - obs.rA) * t + padding;
      const dx = px - cx;
      const dy = py - cy;
      if (dx * dx + dy * dy <= r * r) return true;
    } else {
      if (isPointInPolygon(px, py, obs.points)) return true;
      const padSq = padding * padding;
      const pts = obs.points;
      for (let e = 0; e < pts.length; e++) {
        const a = pts[e];
        const b = pts[(e + 1) % pts.length];
        if (distToSegmentSq(px, py, a.x, a.y, b.x, b.y) <= padSq) {
          return true;
        }
      }
    }
  }
  return false;
}

function findWallCollision(
  bx: number,
  by: number,
  radius: number,
  obstacles: ReadonlyArray<TankObstacleDef>
): WallHit | null {
  const minX = TANK_ARENA_MARGIN;
  const maxX = ARENA_WIDTH - TANK_ARENA_MARGIN;
  const minY = TANK_ARENA_MARGIN;
  const maxY = ARENA_HEIGHT - TANK_ARENA_MARGIN;

  if (bx <= minX + radius) return { cx: minX, cy: by, nx: 1, ny: 0 };
  if (bx >= maxX - radius) return { cx: maxX, cy: by, nx: -1, ny: 0 };
  if (by <= minY + radius) return { cx: bx, cy: minY, nx: 0, ny: 1 };
  if (by >= maxY - radius) return { cx: bx, cy: maxY, nx: 0, ny: -1 };

  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (obs.kind === 'circle') {
      const dx = bx - obs.x;
      const dy = by - obs.y;
      const hitR = obs.radius + radius;
      const distSq = dx * dx + dy * dy;
      if (distSq >= hitR * hitR) continue;
      const dist = Math.sqrt(distSq);
      const nx = dist > 1e-6 ? dx / dist : 1;
      const ny = dist > 1e-6 ? dy / dist : 0;
      return {
        cx: obs.x + nx * obs.radius,
        cy: obs.y + ny * obs.radius,
        nx,
        ny,
      };
    }

    if (obs.kind === 'capsule') {
      const vx = obs.bx - obs.ax;
      const vy = obs.by - obs.ay;
      const lenSq = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((bx - obs.ax) * vx + (by - obs.ay) * vy) / lenSq));
      const qx = obs.ax + vx * t;
      const qy = obs.ay + vy * t;
      const r = obs.rA + (obs.rB - obs.rA) * t;
      const dx = bx - qx;
      const dy = by - qy;
      const distSq = dx * dx + dy * dy;
      const hitR = r + radius;
      if (distSq >= hitR * hitR) continue;
      const dist = Math.sqrt(distSq);
      const nx = dist > 1e-6 ? dx / dist : 1;
      const ny = dist > 1e-6 ? dy / dist : 0;
      return {
        cx: qx + nx * r,
        cy: qy + ny * r,
        nx,
        ny,
      };
    }

    // Polygon obstacle
    const pts = obs.points;
    const n = pts.length;
    let bestDistSq = Infinity;
    let bestCx = bx;
    let bestCy = by;
    let bestEdgeNx = 0;
    let bestEdgeNy = -1;
    const center = getCachedCentroid(obs);

    for (let e = 0; e < n; e++) {
      const a = pts[e];
      const b = pts[(e + 1) % n];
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
        if (enx * (qx - center.x) + eny * (qy - center.y) < 0) {
          enx = -enx;
          eny = -eny;
        }
        bestEdgeNx = enx;
        bestEdgeNy = eny;
      }
    }

    const inside = isPointInPolygon(bx, by, pts);
    if (!inside && bestDistSq >= radius * radius) continue;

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

  return null;
}

export function traceBulletRay(
  startX: number,
  startY: number,
  angle: number,
  maxDist: number,
  obstacles: ReadonlyArray<TankObstacleDef>,
  maxBounces: number
): RayTraceResult {
  const segments: RaySegment[] = [];
  const bulletRadius = TANK_CONFIG.bulletRadius;
  const stepSize = 10;

  let dirX = Math.cos(angle);
  let dirY = Math.sin(angle);
  let segStartX = startX;
  let segStartY = startY;
  let curX = startX;
  let curY = startY;
  let traveled = 0;
  let bounces = 0;
  let hitWall = false;

  while (traveled < maxDist) {
    const step = Math.min(stepSize, maxDist - traveled);
    curX += dirX * step;
    curY += dirY * step;
    traveled += step;

    const hit = findWallCollision(curX, curY, bulletRadius, obstacles);
    if (!hit) continue;

    const hitX = hit.cx + hit.nx * (bulletRadius + 0.5);
    const hitY = hit.cy + hit.ny * (bulletRadius + 0.5);
    segments.push({
      ax: segStartX,
      ay: segStartY,
      bx: hitX,
      by: hitY,
      bounced: bounces > 0,
    });

    if (bounces >= maxBounces) {
      hitWall = true;
      return { segments, totalDist: traveled, bounces, hitWall };
    }

    const dot = dirX * hit.nx + dirY * hit.ny;
    if (dot < 0) {
      dirX -= 2 * dot * hit.nx;
      dirY -= 2 * dot * hit.ny;
      const len = Math.hypot(dirX, dirY) || 1;
      dirX /= len;
      dirY /= len;
    }

    bounces += 1;
    curX = hitX;
    curY = hitY;
    segStartX = hitX;
    segStartY = hitY;
  }

  if (Math.hypot(curX - segStartX, curY - segStartY) > 1) {
    segments.push({
      ax: segStartX,
      ay: segStartY,
      bx: curX,
      by: curY,
      bounced: bounces > 0,
    });
  }

  return { segments, totalDist: traveled, bounces, hitWall };
}

export class TankBotAI {
  private readonly brains = new Map<string, BotBrain>();

  computeInput(
    bot: PlayerInfo,
    snapshot: GameSnapshot,
    seq: number,
    settings: RoomSettings
  ): PlayerInput {
    const self = snapshot.entities.find(
      (e) => e.kind === 'tank' && e.ownerId === bot.id && (e.hp === undefined || e.hp > 0)
    );
    if (!self) {
      return { seq, moveX: 0, moveY: 0, action: false };
    }

    const brain = this.getOrCreateBrain(bot, self);
    brain.tickCount += 1;

    const mapId = ((snapshot.mapId as TankMapId | undefined) ?? settings.tankMap) as TankMapId;
    const mapDef = TANK_MAPS[mapId] ?? TANK_MAPS.rocks;
    let obstacles: ReadonlyArray<TankObstacleDef> = mapDef.obstacles;
    if (
      snapshot.tankMapState &&
      (snapshot.tankMapState.rotators.length > 0 || snapshot.tankMapState.gates.length > 0)
    ) {
      const dynamicObstacles: TankObstacleDef[] = [];
      for (const r of snapshot.tankMapState.rotators) {
        for (let k = 0; k < r.localPolygons.length; k++) {
          dynamicObstacles.push({
            id: `${r.id}_poly_${k}`,
            kind: 'poly',
            style: 'stone',
            points: transformPolygon(r.localPolygons[k], r.pivot, r.angle),
          });
        }
      }
      for (const g of snapshot.tankMapState.gates) {
        if (g.phase === 'closed' || g.phase === 'opening') {
          dynamicObstacles.push({
            id: g.id,
            kind: 'poly',
            style: 'stone',
            points: g.polygon,
          });
        }
      }
      if (dynamicObstacles.length > 0) {
        obstacles = [...mapDef.obstacles, ...dynamicObstacles];
      }
    }
    const teamMode = snapshot.teamMode ?? settings.tankTeamMode;

    // Periodic strafe-direction switch every 2.5-4.5s for organic movement
    brain.strafeTimerTicks -= 1;
    if (brain.strafeTimerTicks <= 0) {
      brain.strafeDir = brain.strafeDir === 1 ? -1 : 1;
      brain.strafeTimerTicks = 150 + ((brain.tickCount * 17 + bot.slot * 53) % 120);
    }

    // Track stall / wedging for unstuck recovery
    const moved = Math.hypot(self.x - brain.prevX, self.y - brain.prevY);
    brain.prevX = self.x;
    brain.prevY = self.y;
    if (brain.unstuckTicks > 0) {
      brain.unstuckTicks -= 1;
      brain.stuckTicks = 0;
    } else if (moved < 0.6 && Math.abs(brain.lastMoveY) > 0.2) {
      brain.stuckTicks += 1;
      if (brain.stuckTicks >= 14) {
        brain.stuckTicks = 0;
        brain.unstuckTicks = 18;
        brain.unstuckSide = brain.strafeDir;
        brain.strafeDir = brain.strafeDir === 1 ? -1 : 1;
        brain.strafeTimerTicks = 165;
      }
    } else {
      brain.stuckTicks = 0;
    }

    // Collect enemies & living teammates
    let nearestEnemy: EntityState | null = null;
    let nearestDist = Infinity;
    const teammates: EntityState[] = [];

    for (let i = 0; i < snapshot.entities.length; i++) {
      const ent = snapshot.entities[i];
      if (ent.kind !== 'tank' || ent.ownerId === bot.id) continue;
      if (ent.hp !== undefined && ent.hp <= 0) continue;

      if (teamMode && ent.team === bot.team) {
        teammates.push(ent);
        continue;
      }

      const d = Math.hypot(ent.x - self.x, ent.y - self.y);
      if (d < nearestDist) {
        nearestDist = d;
        nearestEnemy = ent;
      }
    }

    const feelerPadding = TANK_CONFIG.radius - 1;
    const bulletSpeed = getTankBulletSpeed(snapshot.tankSpeed);
    const evadeMove = this.computeBulletEvasion(
      bot.id,
      self,
      snapshot.entities,
      obstacles,
      feelerPadding,
      bulletSpeed
    );

    if (!nearestEnemy || nearestDist < 1) {
      if (evadeMove) {
        brain.lastMoveY = evadeMove.moveY;
        return { seq, moveX: evadeMove.moveX, moveY: evadeMove.moveY, action: false };
      }
      brain.lastMoveY = 0;
      return { seq, moveX: 0, moveY: 0, action: false };
    }

    // 1. Target leading with slight organic wobble
    const leadT = Math.min(0.65, nearestDist / bulletSpeed) * 0.65;
    const leadX = Math.max(
      TANK_ARENA_MARGIN + 8,
      Math.min(ARENA_WIDTH - TANK_ARENA_MARGIN - 8, nearestEnemy.x + nearestEnemy.vx * 60 * leadT)
    );
    const leadY = Math.max(
      TANK_ARENA_MARGIN + 8,
      Math.min(ARENA_HEIGHT - TANK_ARENA_MARGIN - 8, nearestEnemy.y + nearestEnemy.vy * 60 * leadT)
    );
    const wobbleAmp = brain.personality === 'sharpshooter' ? 0.03 : 0.05;
    const wobble = Math.sin(brain.tickCount * 0.075 + bot.slot * 1.7) * wobbleAmp;
    const directAimAngle = normalizeAngle(Math.atan2(leadY - self.y, leadX - self.x) + wobble);

    const directShotClear = this.hasDirectLineOfSight(
      self.x,
      self.y,
      directAimAngle,
      leadX,
      leadY,
      nearestDist,
      obstacles,
      teammates
    );

    const reloadPct = self.reloadPct ?? 1;

    // 2. 1-bounce ricochet bank shot search (cached for 9 ticks)
    let bankShotAngle: number | null = null;
    if (reloadPct >= 0.8 && !directShotClear) {
      if (
        brain.bankCache &&
        brain.bankCache.targetId === nearestEnemy.id &&
        brain.tickCount <= brain.bankCache.validUntilTick
      ) {
        bankShotAngle = brain.bankCache.aimAngle;
      } else {
        bankShotAngle = this.findBankShotAngle(
          self,
          nearestEnemy,
          obstacles,
          teammates
        );
        brain.bankCache = {
          targetId: nearestEnemy.id,
          aimAngle: bankShotAngle,
          validUntilTick: brain.tickCount + 9,
        };
      }
    } else if (directShotClear) {
      brain.bankCache = null;
    }

    // 3. Evaluate firing trigger safely
    const chosenShotAngle = directShotClear ? directAimAngle : bankShotAngle;
    const isBankShot = !directShotClear && bankShotAngle !== null;
    const fireThreshold = isBankShot ? 0.16 : 0.22;
    const selfAimDiff =
      chosenShotAngle !== null ? normalizeAngle(chosenShotAngle - self.angle) : Infinity;

    const canFireSafely =
      reloadPct >= 1 &&
      chosenShotAngle !== null &&
      Math.abs(selfAimDiff) < fireThreshold &&
      !this.isBarrelBlockedOrTeammateAhead(
        self,
        isBankShot ? 34 : 26,
        obstacles,
        teammates,
        nearestDist
      );

    // 4. Priority 1: Incoming bullet evasion
    if (evadeMove) {
      brain.lastMoveY = evadeMove.moveY;
      // Only fire opportunistically if barrel is already lined up while dodging
      const opportunisticFire =
        reloadPct >= 1 &&
        directShotClear &&
        Math.abs(normalizeAngle(directAimAngle - self.angle)) < 0.15 &&
        !this.isBarrelBlockedOrTeammateAhead(self, 26, obstacles, teammates, nearestDist);
      return {
        seq,
        moveX: evadeMove.moveX,
        moveY: evadeMove.moveY,
        action: opportunisticFire,
      };
    }

    // 5. Priority 2: Unstuck recovery
    if (brain.unstuckTicks > 0) {
      brain.lastMoveY = -0.8;
      return {
        seq,
        moveX: brain.unstuckSide,
        moveY: -0.8,
        action: false,
      };
    }

    // 6. Priority 3: Aim & fire when ready (>= 0.85 reload), otherwise flank/cover during reload
    const readyToEngage = reloadPct >= 0.85 && chosenShotAngle !== null;
    if (readyToEngage && chosenShotAngle !== null) {
      const aimDiff = normalizeAngle(chosenShotAngle - self.angle);
      const centerScore = this.scoreFeelerRay(self.x, self.y, self.angle, feelerPadding, obstacles);
      const moveX = clampAxis(aimDiff * 2.6);
      let moveY = 0;
      if (Math.abs(aimDiff) < 0.35) {
        if (nearestDist < 125) {
          moveY = -0.45;
        } else if (directShotClear && nearestDist > 330 && centerScore === 2) {
          moveY = 0.55;
        } else {
          moveY = 0;
        }
      } else {
        moveY = centerScore === 2 ? 0.25 : 0;
      }
      brain.lastMoveY = moveY;
      return {
        seq,
        moveX,
        moveY,
        action: canFireSafely,
      };
    }

    // 7. Reload-cycle flanking / mid-range spacing + 5-ray fan obstacle avoidance
    const desiredHeading = this.computeFlankHeading(
      self,
      nearestEnemy,
      nearestDist,
      brain
    );
    const nav = this.steerWithFiveRayFan(self, desiredHeading, obstacles, feelerPadding, brain);
    brain.lastMoveY = nav.moveY;
    return {
      seq,
      moveX: nav.moveX,
      moveY: nav.moveY,
      action: canFireSafely,
    };
  }

  private getOrCreateBrain(bot: PlayerInfo, self: EntityState): BotBrain {
    let brain = this.brains.get(bot.id);
    if (!brain) {
      brain = {
        personality: PERSONALITIES[bot.slot % PERSONALITIES.length],
        strafeDir: bot.slot % 2 === 0 ? 1 : -1,
        strafeTimerTicks: 150 + ((bot.slot * 37) % 90),
        tickCount: 0,
        prevX: self.x,
        prevY: self.y,
        lastMoveY: 0,
        stuckTicks: 0,
        unstuckTicks: 0,
        unstuckSide: bot.slot % 2 === 0 ? 1 : -1,
        bankCache: null,
      };
      this.brains.set(bot.id, brain);
    }
    return brain;
  }

  private scoreFeelerRay(
    x: number,
    y: number,
    angle: number,
    padding: number,
    obstacles: ReadonlyArray<TankObstacleDef>
  ): number {
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    if (isPointBlocked(x + cosA * 48, y + sinA * 48, padding, obstacles)) return 0;
    if (isPointBlocked(x + cosA * 96, y + sinA * 96, padding, obstacles)) return 1;
    return 2;
  }

  private computeBulletEvasion(
    botId: string,
    self: EntityState,
    entities: ReadonlyArray<EntityState>,
    obstacles: ReadonlyArray<TankObstacleDef>,
    feelerPadding: number,
    bulletSpeed: number
  ): { moveX: number; moveY: number } | null {
    const evadeRadius = TANK_CONFIG.radius + 26;
    const evadeRadiusSq = evadeRadius * evadeRadius;
    const lookaheadDist = bulletSpeed * 0.65;

    let bestThreatDistSq = Infinity;
    let threatVx = 0;
    let threatVy = 0;

    for (let i = 0; i < entities.length; i++) {
      const b = entities[i];
      if (b.kind !== 'bullet') continue;
      if (b.ownerId === botId && (b.bounces ?? 0) === 0) continue;

      const distToBot = Math.hypot(b.x - self.x, b.y - self.y);
      if (distToBot > 380) continue;

      const bounces = b.bounces ?? 0;
      if (bounces >= 1) {
        // Already bounced once: simple linear check if moving toward bot
        const dot = b.vx * (self.x - b.x) + b.vy * (self.y - b.y);
        if (dot <= 0) continue;
      }

      const bAngle = Math.atan2(b.vy, b.vx);
      const maxBounces = bounces >= 1 ? 0 : 1;
      const ray = traceBulletRay(b.x, b.y, bAngle, lookaheadDist, obstacles, maxBounces);

      for (let s = 0; s < ray.segments.length; s++) {
        const seg = ray.segments[s];
        const dSq = distToSegmentSq(self.x, self.y, seg.ax, seg.ay, seg.bx, seg.by);
        if (dSq < evadeRadiusSq && dSq < bestThreatDistSq) {
          bestThreatDistSq = dSq;
          threatVx = seg.bx - seg.ax;
          threatVy = seg.by - seg.ay;
        }
      }
    }

    if (bestThreatDistSq === Infinity) return null;

    const bulletAngle = Math.atan2(threatVy, threatVx);
    const escPlus = normalizeAngle(bulletAngle + Math.PI / 2);
    const escMinus = normalizeAngle(bulletAngle - Math.PI / 2);

    const plusScore = this.scoreFeelerRay(self.x, self.y, escPlus, feelerPadding, obstacles);
    const minusScore = this.scoreFeelerRay(self.x, self.y, escMinus, feelerPadding, obstacles);

    let escAngle = escPlus;
    if (minusScore > plusScore) {
      escAngle = escMinus;
    } else if (plusScore === minusScore) {
      const dPlus = Math.abs(normalizeAngle(escPlus - self.angle));
      const dMinus = Math.abs(normalizeAngle(escMinus - self.angle));
      escAngle = dMinus < dPlus ? escMinus : escPlus;
    }

    const fwdDiff = normalizeAngle(escAngle - self.angle);
    const revAngle = normalizeAngle(escAngle + Math.PI);
    const revDiff = normalizeAngle(revAngle - self.angle);
    const revBlocked = isPointBlocked(
      self.x - Math.cos(self.angle) * 42,
      self.y - Math.sin(self.angle) * 42,
      feelerPadding,
      obstacles
    );

    if (Math.abs(fwdDiff) <= Math.PI * 0.55) {
      return {
        moveX: clampAxis(fwdDiff * 3.0),
        moveY: 1,
      };
    }

    if (!revBlocked && Math.abs(revDiff) <= Math.PI * 0.55) {
      return {
        moveX: clampAxis(revDiff * 2.8),
        moveY: -1,
      };
    }

    return {
      moveX: fwdDiff >= 0 ? 1 : -1,
      moveY: 0.45,
    };
  }

  private hasDirectLineOfSight(
    selfX: number,
    selfY: number,
    aimAngle: number,
    targetX: number,
    targetY: number,
    targetDist: number,
    obstacles: ReadonlyArray<TankObstacleDef>,
    teammates: ReadonlyArray<EntityState>
  ): boolean {
    const ray = traceBulletRay(selfX, selfY, aimAngle, targetDist + 18, obstacles, 0);
    if (ray.segments.length === 0) return false;
    const seg = ray.segments[0];

    const hitRadius = TANK_CONFIG.radius + 8;
    if (distToSegmentSq(targetX, targetY, seg.ax, seg.ay, seg.bx, seg.by) > hitRadius * hitRadius) {
      return false;
    }

    const mateHitR = TANK_CONFIG.radius + TANK_CONFIG.bulletRadius + 8;
    const mateHitRSq = mateHitR * mateHitR;
    for (let i = 0; i < teammates.length; i++) {
      const mate = teammates[i];
      if (distToSegmentSq(mate.x, mate.y, seg.ax, seg.ay, seg.bx, seg.by) <= mateHitRSq) {
        const dMate = Math.hypot(mate.x - selfX, mate.y - selfY);
        if (dMate < targetDist) return false;
      }
    }

    return true;
  }

  private findBankShotAngle(
    self: EntityState,
    enemy: EntityState,
    obstacles: ReadonlyArray<TankObstacleDef>,
    teammates: ReadonlyArray<EntityState>
  ): number | null {
    const enemyAngle = Math.atan2(enemy.y - self.y, enemy.x - self.x);
    const hitR = TANK_CONFIG.radius + 14;
    const hitRSq = hitR * hitR;
    const mateR = TANK_CONFIG.radius + TANK_CONFIG.bulletRadius + 8;
    const mateRSq = mateR * mateR;
    const selfDangerR = TANK_CONFIG.radius + 24;
    const selfDangerRSq = selfDangerR * selfDangerR;

    let bestAngle: number | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < BANK_CANDIDATE_OFFSETS_DEG.length; i++) {
      const candAngle = normalizeAngle(
        enemyAngle + (BANK_CANDIDATE_OFFSETS_DEG[i] * Math.PI) / 180
      );
      const ray = traceBulletRay(self.x, self.y, candAngle, 860, obstacles, 1);
      if (ray.segments.length < 2) continue;

      const seg0 = ray.segments[0];
      const seg1 = ray.segments[1];
      const bounceDist = Math.hypot(seg0.bx - seg0.ax, seg0.by - seg0.ay);
      // Avoid shooting point-blank into immediate cover
      if (bounceDist < 42) continue;

      const dEnemySq = distToSegmentSq(enemy.x, enemy.y, seg1.ax, seg1.ay, seg1.bx, seg1.by);
      if (dEnemySq > hitRSq) continue;

      // Reject shots that bounce back through ourselves
      if (distToSegmentSq(self.x, self.y, seg1.ax, seg1.ay, seg1.bx, seg1.by) <= selfDangerRSq) {
        continue;
      }

      // Reject shots that clip a teammate
      let hitsTeammate = false;
      for (let m = 0; m < teammates.length; m++) {
        const mate = teammates[m];
        if (
          distToSegmentSq(mate.x, mate.y, seg0.ax, seg0.ay, seg0.bx, seg0.by) <= mateRSq ||
          distToSegmentSq(mate.x, mate.y, seg1.ax, seg1.ay, seg1.bx, seg1.by) <= mateRSq
        ) {
          hitsTeammate = true;
          break;
        }
      }
      if (hitsTeammate) continue;

      const turnCost = Math.abs(normalizeAngle(candAngle - self.angle)) * 45;
      const score = Math.sqrt(dEnemySq) * 2.5 + ray.totalDist * 0.25 + turnCost;
      if (score < bestScore) {
        bestScore = score;
        bestAngle = candAngle;
      }
    }

    return bestAngle;
  }

  private isBarrelBlockedOrTeammateAhead(
    self: EntityState,
    wallCheckDist: number,
    obstacles: ReadonlyArray<TankObstacleDef>,
    teammates: ReadonlyArray<EntityState>,
    enemyDist: number
  ): boolean {
    const cosF = Math.cos(self.angle);
    const sinF = Math.sin(self.angle);
    if (
      isPointBlocked(
        self.x + cosF * wallCheckDist,
        self.y + sinF * wallCheckDist,
        TANK_CONFIG.bulletRadius + 1,
        obstacles
      )
    ) {
      return true;
    }

    const mateClearance = TANK_CONFIG.radius + TANK_CONFIG.bulletRadius + 10;
    for (let i = 0; i < teammates.length; i++) {
      const mate = teammates[i];
      const rx = mate.x - self.x;
      const ry = mate.y - self.y;
      const proj = rx * cosF + ry * sinF;
      if (proj > 0 && proj < enemyDist + 30) {
        const perp = Math.abs(rx * -sinF + ry * cosF);
        if (perp < mateClearance) return true;
      }
    }
    return false;
  }

  private computeFlankHeading(
    self: EntityState,
    enemy: EntityState,
    dist: number,
    brain: BotBrain
  ): number {
    const enemyAngle = Math.atan2(enemy.y - self.y, enemy.x - self.x);
    let minRange = 210;
    let maxRange = 340;
    let orbitOffset = 0.84; // ~48 deg

    if (brain.personality === 'brawler') {
      minRange = 165;
      maxRange = 260;
      orbitOffset = 0.7;
    } else if (brain.personality === 'sharpshooter') {
      minRange = 245;
      maxRange = 365;
      orbitOffset = 0.92;
    }

    if (dist < minRange) {
      // Back/peel away smoothly instead of driving into the enemy's barrel
      return normalizeAngle(enemyAngle + brain.strafeDir * 1.48);
    }
    if (dist > maxRange) {
      // Close distance along a curved flank
      return normalizeAngle(enemyAngle + brain.strafeDir * 0.62);
    }
    return normalizeAngle(enemyAngle + brain.strafeDir * orbitOffset);
  }

  private steerWithFiveRayFan(
    self: EntityState,
    desiredHeading: number,
    obstacles: ReadonlyArray<TankObstacleDef>,
    feelerPadding: number,
    brain: BotBrain
  ): { moveX: number; moveY: number } {
    const sNeg65 = this.scoreFeelerRay(
      self.x,
      self.y,
      self.angle + FEELER_ANGLES_RAD[0],
      feelerPadding,
      obstacles
    );
    const sNeg30 = this.scoreFeelerRay(
      self.x,
      self.y,
      self.angle + FEELER_ANGLES_RAD[1],
      feelerPadding,
      obstacles
    );
    const sZero = this.scoreFeelerRay(
      self.x,
      self.y,
      self.angle + FEELER_ANGLES_RAD[2],
      feelerPadding,
      obstacles
    );
    const sPos30 = this.scoreFeelerRay(
      self.x,
      self.y,
      self.angle + FEELER_ANGLES_RAD[3],
      feelerPadding,
      obstacles
    );
    const sPos65 = this.scoreFeelerRay(
      self.x,
      self.y,
      self.angle + FEELER_ANGLES_RAD[4],
      feelerPadding,
      obstacles
    );

    const turnDiff = normalizeAngle(desiredHeading - self.angle);

    if (sZero < 2 || sNeg30 === 0 || sPos30 === 0) {
      const leftOpen = sNeg30 * 2 + sNeg65;
      const rightOpen = sPos30 * 2 + sPos65;
      let side: -1 | 1 = brain.strafeDir;
      if (leftOpen > rightOpen) side = -1;
      else if (rightOpen > leftOpen) side = 1;
      else side = turnDiff >= 0 ? 1 : -1;

      if (sZero === 0 && sNeg30 === 0 && sPos30 === 0) {
        return { moveX: side, moveY: -0.75 };
      }

      const steerBoost = sZero === 0 ? 1.0 : 0.74;
      return {
        moveX: clampAxis(side * steerBoost),
        moveY: sZero === 0 ? 0.5 : 0.86,
      };
    }

    let edgeNudge = 0;
    if (sNeg65 === 0 && sPos65 > 0) edgeNudge = 0.36;
    else if (sPos65 === 0 && sNeg65 > 0) edgeNudge = -0.36;

    return {
      moveX: clampAxis(turnDiff * 2.15 + edgeNudge),
      moveY: Math.abs(turnDiff) < 1.1 ? 0.95 : 0.38,
    };
  }
}
