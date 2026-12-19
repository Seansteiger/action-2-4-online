import Matter from 'matter-js';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  collideCirclePolygon,
  ensureClockwise,
  polygonCentroid,
  transformPolygon,
  type GatePhase,
  type GateRuntimeState,
  type RotatingObstacleDef,
  type RotatorRuntimeState,
  type ShortcutGateConfig,
  type ShortcutGateDef,
  type Vec2,
} from '@action24/shared';

const ARENA_BORDER = 24;

const DEFAULT_SHORTCUT_CONFIG: ShortcutGateConfig = {
  concurrentOpen: 2,
  openingTelegraphMs: 700,
  openDurationMs: 4500,
  closingWarningMs: 1300,
  cooldownBetweenCyclesMs: 2200,
};

function translateAndClampTank(
  tank: Matter.Body,
  dx: number,
  dy: number,
  tankRadius: number,
  worldBounds: { width: number; height: number; border: number } = {
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    border: ARENA_BORDER,
  }
): void {
  const minX = worldBounds.border + tankRadius;
  const maxX = worldBounds.width - worldBounds.border - tankRadius;
  const minY = worldBounds.border + tankRadius;
  const maxY = worldBounds.height - worldBounds.border - tankRadius;
  const clampedX = Math.max(minX, Math.min(maxX, tank.position.x + dx));
  const clampedY = Math.max(minY, Math.min(maxY, tank.position.y + dy));
  Matter.Body.translate(tank, {
    x: clampedX - tank.position.x,
    y: clampedY - tank.position.y,
  });
}

/**
 * Creates a static Matter.js body aligned to the polygon's exact world vertices.
 */
export function createStaticPolyBody(verts: ReadonlyArray<Vec2>, label = 'wall'): Matter.Body {
  const cw = ensureClockwise(verts);
  const c = polygonCentroid(cw);
  const body = Matter.Bodies.fromVertices(c.x, c.y, [cw], {
    isStatic: true,
    friction: 0,
    frictionStatic: 0,
    restitution: 0,
    label,
  });
  const minX = Math.min(...cw.map((v) => v.x));
  const minY = Math.min(...cw.map((v) => v.y));
  Matter.Body.translate(body, {
    x: minX - body.bounds.min.x,
    y: minY - body.bounds.min.y,
  });
  return body;
}

/**
 * Steps continuously rotating compound obstacle bodies and sweeps overlapping tanks cleanly.
 */
export class RotatingObstacleController {
  private readonly world: Matter.World;
  private items: Array<{
    def: RotatingObstacleDef;
    angle: number;
    body: Matter.Body;
    inWorld: boolean;
    worldPolygons: Vec2[][];
  }> = [];

  constructor(defs: ReadonlyArray<RotatingObstacleDef>, world: Matter.World) {
    this.world = world;

    for (const def of defs) {
      const cwLocalPolys = def.localPolygons.map((poly) => ensureClockwise(poly));
      const parts = cwLocalPolys.map((localVerts) => {
        const c = polygonCentroid(localVerts);
        const part = Matter.Bodies.fromVertices(c.x, c.y, [localVerts], {
          isStatic: true,
          friction: 0,
          frictionStatic: 0,
          restitution: 0,
        });
        const minX = Math.min(...localVerts.map((v) => v.x));
        const minY = Math.min(...localVerts.map((v) => v.y));
        Matter.Body.translate(part, {
          x: minX - part.bounds.min.x,
          y: minY - part.bounds.min.y,
        });
        return part;
      });

      const compound = Matter.Body.create({
        parts,
        isStatic: true,
        friction: 0,
        frictionStatic: 0,
        restitution: 0,
        label: `rotator:${def.id}`,
      });
      Matter.Body.setPosition(compound, { x: def.pivot.x, y: def.pivot.y });
      Matter.Body.setAngle(compound, def.initialAngle);
      Matter.World.add(this.world, compound);

      this.items.push({
        def: {
          ...def,
          localPolygons: cwLocalPolys,
        },
        angle: def.initialAngle,
        body: compound,
        inWorld: true,
        worldPolygons: cwLocalPolys.map((p) =>
          transformPolygon(p, def.pivot, def.initialAngle)
        ),
      });
    }
  }

  /** Advance rotation and gently sweep any overlapping tanks cleanly out of the bars. */
  step(
    dtSec: number,
    tankBodies: ReadonlyArray<Matter.Body>,
    tankRadius: number,
    worldBounds?: { width: number; height: number; border: number }
  ): void {
    for (const item of this.items) {
      const deltaAngle = item.def.angularSpeed * dtSec;
      item.angle = ((item.angle + deltaAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);

      Matter.Body.setAngle(item.body, item.angle);
      Matter.Body.setAngularVelocity(item.body, deltaAngle);

      item.worldPolygons = item.def.localPolygons.map((p) =>
        transformPolygon(p, item.def.pivot, item.angle)
      );

      // Run 2 sweep passes so tanks wedged in a 90° V-notch resolve cleanly out of both arms
      for (let pass = 0; pass < 2; pass++) {
        for (const tank of tankBodies) {
          for (const poly of item.worldPolygons) {
            const hit = collideCirclePolygon(
              tank.position.x,
              tank.position.y,
              tankRadius + 1,
              poly
            );
            if (hit) {
              translateAndClampTank(
                tank,
                hit.nx * (hit.pen + 0.6),
                hit.ny * (hit.pen + 0.6),
                tankRadius,
                worldBounds
              );
              const rx = tank.position.x - item.def.pivot.x;
              const ry = tank.position.y - item.def.pivot.y;
              const armVx = (-item.def.angularSpeed * ry) / 60;
              const armVy = (item.def.angularSpeed * rx) / 60;
              const relVn =
                (tank.velocity.x - armVx) * hit.nx + (tank.velocity.y - armVy) * hit.ny;
              if (relVn < 0) {
                Matter.Body.setVelocity(tank, {
                  x: tank.velocity.x - relVn * hit.nx,
                  y: tank.velocity.y - relVn * hit.ny,
                });
              }
            }
          }
        }
      }
    }
  }

  getActivePolygons(): Vec2[][] {
    return this.items.flatMap((i) => i.worldPolygons);
  }

  getSnapshotState(): RotatorRuntimeState[] {
    return this.items.map((i) => ({
      id: i.def.id,
      pivot: { x: i.def.pivot.x, y: i.def.pivot.y },
      angle: i.angle,
      angularSpeed: i.def.angularSpeed,
      localPolygons: i.def.localPolygons.map((poly) => poly.map((v) => ({ x: v.x, y: v.y }))),
    }));
  }

  destroy(): void {
    for (const item of this.items) {
      if (item.inWorld) {
        Matter.World.remove(this.world, item.body);
        item.inWorld = false;
      }
    }
    this.items = [];
  }
}

/**
 * Manages cycling shortcut gates that telegraph, open, warn, and close with anti-crush pushout.
 */
export class ShortcutGateController {
  private readonly world: Matter.World;
  private readonly cfg: ShortcutGateConfig;
  private gates: Array<{
    def: ShortcutGateDef;
    body: Matter.Body;
    inWorld: boolean;
    phase: GatePhase;
    timerMs: number;
  }> = [];

  private cycleCooldownMs = 1500;
  private lastPickedIds = new Set<string>();

  constructor(
    defs: ReadonlyArray<ShortcutGateDef>,
    cfg: ShortcutGateConfig | undefined,
    world: Matter.World
  ) {
    this.world = world;
    this.cfg = cfg ?? DEFAULT_SHORTCUT_CONFIG;

    for (const def of defs) {
      const cwPoly = ensureClockwise(def.polygon);
      const body = createStaticPolyBody(cwPoly, `gate:${def.id}`);
      Matter.World.add(this.world, body);
      this.gates.push({
        def: {
          ...def,
          polygon: cwPoly,
        },
        body,
        inWorld: true,
        phase: 'closed',
        timerMs: 0,
      });
    }
  }

  step(
    dtMs: number,
    tankBodies: ReadonlyArray<Matter.Body>,
    tankRadius: number,
    worldBounds?: { width: number; height: number; border: number }
  ): void {
    if (this.gates.length === 0) return;

    let anyActive = false;

    for (const g of this.gates) {
      if (g.phase === 'closed') continue;
      anyActive = true;
      g.timerMs -= dtMs;

      if (g.phase === 'opening' && g.timerMs <= 0) {
        g.phase = 'open';
        g.timerMs = this.cfg.openDurationMs;
        if (g.inWorld) {
          Matter.World.remove(this.world, g.body);
          g.inWorld = false;
        }
      } else if (g.phase === 'open' && g.timerMs <= 0) {
        g.phase = 'closing';
        g.timerMs = this.cfg.closingWarningMs;
      } else if (g.phase === 'closing' && g.timerMs <= 0) {
        g.phase = 'closed';
        g.timerMs = 0;

        for (const tank of tankBodies) {
          const hit = collideCirclePolygon(
            tank.position.x,
            tank.position.y,
            tankRadius + 4,
            g.def.polygon
          );
          if (hit) {
            translateAndClampTank(
              tank,
              hit.nx * (hit.pen + 6),
              hit.ny * (hit.pen + 6),
              tankRadius,
              worldBounds
            );
          }
        }

        if (!g.inWorld) {
          Matter.World.add(this.world, g.body);
          g.inWorld = true;
        }
      }
    }

    if (!anyActive) {
      this.cycleCooldownMs -= dtMs;
      if (this.cycleCooldownMs <= 0) {
        this.openRandomShortcuts();
        this.cycleCooldownMs = this.cfg.cooldownBetweenCyclesMs;
      }
    }
  }

  private openRandomShortcuts(): void {
    const preferred = this.gates.filter((g) => !this.lastPickedIds.has(g.def.id));
    const pool = preferred.length >= this.cfg.concurrentOpen ? preferred : [...this.gates];

    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    const picked = pool.slice(0, Math.min(this.cfg.concurrentOpen, pool.length));
    this.lastPickedIds = new Set(picked.map((g) => g.def.id));

    for (const g of picked) {
      g.phase = 'opening';
      g.timerMs = this.cfg.openingTelegraphMs;
    }
  }

  /** Only solid gates (closed or opening) block bullets; open & closing-warning let shots pass. */
  getSolidPolygons(): Vec2[][] {
    return this.gates
      .filter((g) => g.phase === 'closed' || g.phase === 'opening')
      .map((g) => g.def.polygon);
  }

  getSnapshotState(): GateRuntimeState[] {
    return this.gates.map((g) => {
      const total =
        g.phase === 'opening'
          ? this.cfg.openingTelegraphMs
          : g.phase === 'open'
            ? this.cfg.openDurationMs
            : g.phase === 'closing'
              ? this.cfg.closingWarningMs
              : 1;
      const progress =
        g.phase === 'closed'
          ? 0
          : Math.max(0, Math.min(1, 1 - Math.max(0, g.timerMs) / Math.max(1, total)));
      return {
        id: g.def.id,
        phase: g.phase,
        progress,
        polygon: g.def.polygon.map((v) => ({ x: v.x, y: v.y })),
        center: { x: g.def.center.x, y: g.def.center.y },
      };
    });
  }

  destroy(): void {
    for (const g of this.gates) {
      if (g.inWorld) {
        Matter.World.remove(this.world, g.body);
        g.inWorld = false;
      }
    }
    this.gates = [];
  }
}
