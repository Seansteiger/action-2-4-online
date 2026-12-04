import {
  buildRimWallPolygons,
  collideCirclePolygon,
  ROYALE_OBSTACLES,
  ROYALE_RIM_VERTICES,
  ROYALE_CONFIG,
  TANK_CONFIG,
  type GameSnapshot,
  type PlayerInfo,
  type PlayerInput,
} from '@action24/shared';

const STATIC_POLYGONS = [
  ...buildRimWallPolygons(ROYALE_RIM_VERTICES),
  ...ROYALE_OBSTACLES.map((obstacle) => [...obstacle.points]),
];
const FEELER_ANGLES = [0, -Math.PI / 5.15, Math.PI / 5.15];

function normalizeAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export class RoyaleBotAI {
  private readonly sniperAimSince = new Map<string, { startedAt: number; targetId: string }>();

  computeInput(bot: PlayerInfo, snapshot: GameSnapshot, seq: number): PlayerInput {
    const self = snapshot.entities.find((entity) => entity.kind === 'tank' && entity.ownerId === bot.id);
    if (!self || !snapshot.royaleState) {
      return { seq, moveX: 0, moveY: 0, action: false };
    }

    const aliveTanks = snapshot.entities.filter(
      (entity) => entity.kind === 'tank' && entity.hp !== 0 && entity.ownerId !== bot.id
    );
    const closest = aliveTanks.sort(
      (a, b) => Math.hypot(a.x - self.x, a.y - self.y) - Math.hypot(b.x - self.x, b.y - self.y)
    )[0];
    const state = snapshot.royaleState;
    const zone = state.zone;
    const outsideZone = Math.hypot(self.x - zone.currentX, self.y - zone.currentY) > zone.currentRadius - 150;
    let targetX = outsideZone ? zone.nextX : closest?.x ?? zone.nextX;
    let targetY = outsideZone ? zone.nextY : closest?.y ?? zone.nextY;

    if (!outsideZone) {
      const pickup = state.pickups
        .filter((item) => Math.hypot(item.x - self.x, item.y - self.y) < 240)
        .sort((a, b) => Math.hypot(a.x - self.x, a.y - self.y) - Math.hypot(b.x - self.x, b.y - self.y))[0];
      if (pickup) {
        targetX = pickup.x;
        targetY = pickup.y;
      }
    }

    const threats = [
      ...state.mines
        .filter((mine) => mine.armed && mine.ownerId !== bot.id)
        .map((mine) => ({ x: mine.x, y: mine.y, radius: 150 })),
      ...state.barrels
        .filter((barrel) => barrel.fusePct > 0)
        .map((barrel) => ({ x: barrel.x, y: barrel.y, radius: barrel.radius + 100 })),
    ];
    const immediateThreat = threats
      .filter((threat) => Math.hypot(threat.x - self.x, threat.y - self.y) < threat.radius + 70)
      .sort((a, b) => Math.hypot(a.x - self.x, a.y - self.y) - Math.hypot(b.x - self.x, b.y - self.y))[0];
    if (immediateThreat) {
      const away = Math.atan2(self.y - immediateThreat.y, self.x - immediateThreat.x);
      targetX = self.x + Math.cos(away) * 300;
      targetY = self.y + Math.sin(away) * 300;
    }

    let targetAngle = Math.atan2(targetY - self.y, targetX - self.x);
    const distance = Math.hypot(targetX - self.x, targetY - self.y);
    const now = snapshot.serverTime ?? snapshot.timestamp;
    const solids = [...STATIC_POLYGONS, ...state.gates.filter((gate) => gate.phase === 'closed' || gate.phase === 'opening').map((gate) => gate.polygon)];
    const feelerClearance = (angle: number): number => {
      for (let distance = 28; distance <= 300; distance += 14) {
        const x = self.x + Math.cos(angle) * distance;
        const y = self.y + Math.sin(angle) * distance;
        if (solids.some((polygon) => collideCirclePolygon(x, y, TANK_CONFIG.radius + 4, polygon))) return distance;
        if (state.barrels.some((barrel) => Math.hypot(x - barrel.x, y - barrel.y) < barrel.radius + 28)) return distance;
        if (!isInsideRim(x, y)) return distance;
      }
      return 300;
    };
    const feelers = FEELER_ANGLES.map((offset) => {
      const angle = targetAngle + offset;
      return { angle, clearance: feelerClearance(angle) };
    });
    const bestFeeler = feelers.reduce((best, candidate) =>
      candidate.clearance > best.clearance + 18 ? candidate : best
    );
    if (bestFeeler.clearance < 230) targetAngle = bestFeeler.angle;
    const angleDelta = normalizeAngle(targetAngle - self.angle);

    const targetInRange = closest
      ? Math.hypot(closest.x - self.x, closest.y - self.y) <= ROYALE_CONFIG.normalBulletRange
      : false;
    let aimAngle = closest ? Math.atan2(closest.y - self.y, closest.x - self.x) : targetAngle;
    const blocker = closest && state.crates
      .map((crate) => {
        const dx = closest.x - self.x;
        const dy = closest.y - self.y;
        const lengthSq = dx * dx + dy * dy || 1;
        const t = ((crate.x - self.x) * dx + (crate.y - self.y) * dy) / lengthSq;
        const projectionX = self.x + dx * t;
        const projectionY = self.y + dy * t;
        return { crate, t, distance: Math.hypot(crate.x - projectionX, crate.y - projectionY) };
      })
      .filter((entry) => entry.t > 0 && entry.t < 1 && entry.distance < entry.crate.size / 2 + TANK_CONFIG.radius)
      .sort((a, b) => a.t - b.t)[0];
    const crateInRange = blocker && Math.hypot(blocker.crate.x - self.x, blocker.crate.y - self.y) <= ROYALE_CONFIG.normalBulletRange;
    if (crateInRange) aimAngle = Math.atan2(blocker.crate.y - self.y, blocker.crate.x - self.x);
    const hasLineOfSight = closest
      ? !solids.some((polygon) => rayIntersectsPolygon(self.x, self.y, closest.x, closest.y, polygon))
      : false;
    const sniperTarget = Boolean(self.hasSniper && closest && hasLineOfSight && Math.hypot(closest.x - self.x, closest.y - self.y) > 400);
    let holdingSniperAim = false;
    if (sniperTarget && closest) {
      const current = this.sniperAimSince.get(bot.id);
      if (!current || current.targetId !== closest.id) {
        this.sniperAimSince.set(bot.id, { startedAt: now, targetId: closest.id });
      } else {
        holdingSniperAim = now - current.startedAt < 1100;
      }
      aimAngle = Math.atan2(closest.y - self.y, closest.x - self.x);
      targetAngle = aimAngle;
    } else {
      this.sniperAimSince.delete(bot.id);
    }
    const shouldUseGadget =
      self.gadget !== null &&
      self.gadget !== undefined &&
      (self.gadget === 'emp_mine' ? Boolean(closest && Math.hypot(closest.x - self.x, closest.y - self.y) < 190) : targetInRange);

    return {
      seq,
      moveX: holdingSniperAim ? 0 : Math.abs(normalizeAngle(targetAngle - self.angle)) > 0.12 ? Math.sign(normalizeAngle(targetAngle - self.angle)) : 0,
      moveY: holdingSniperAim ? 0 : immediateThreat || outsideZone ? 1 : distance > 110 ? 1 : 0,
      action: crateInRange
        ? Math.abs(normalizeAngle(aimAngle - self.angle)) < 0.45
        : (targetInRange || (sniperTarget && !holdingSniperAim)) && Math.abs(normalizeAngle(aimAngle - self.angle)) < 0.45,
      fireAngle: aimAngle,
      desiredAngle: sniperTarget ? aimAngle : undefined,
      gadget: shouldUseGadget,
    };
  }
}

function isInsideRim(x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ROYALE_RIM_VERTICES.length - 1; i < ROYALE_RIM_VERTICES.length; j = i++) {
    const a = ROYALE_RIM_VERTICES[i];
    const b = ROYALE_RIM_VERTICES[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function rayIntersectsPolygon(x1: number, y1: number, x2: number, y2: number, polygon: ReadonlyArray<{ x: number; y: number }>): boolean {
  const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 18);
  for (let step = 1; step < steps; step++) {
    const t = step / steps;
    if (collideCirclePolygon(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 3, polygon)) return true;
  }
  return false;
}
