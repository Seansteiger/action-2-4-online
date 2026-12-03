import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type RaceTrackId,
  type TankMapId,
  type TankMapTheme,
} from './constants.js';
import type { Vec2 } from './types.js';

export type TankObstacleStyle = 'rock' | 'stone' | 'wood';

export type TankObstacleDef =
  | {
      id: string;
      kind: 'poly';
      points: ReadonlyArray<Vec2>;
      style: TankObstacleStyle;
    }
  | {
      id: string;
      kind: 'capsule';
      ax: number;
      ay: number;
      bx: number;
      by: number;
      rA: number;
      rB: number;
      style: TankObstacleStyle;
    }
  | {
      id: string;
      kind: 'circle';
      x: number;
      y: number;
      radius: number;
      style: TankObstacleStyle;
    };

export interface TankVisualObstacle {
  points: ReadonlyArray<Vec2>;
  holes?: ReadonlyArray<ReadonlyArray<Vec2>>;
  style: TankObstacleStyle;
  isInterior?: boolean;
}

export interface RotatingObstacleDef {
  id: string;
  pivot: Vec2;
  /** Radians per second (positive = clockwise) */
  angularSpeed: number;
  initialAngle: number;
  /** Convex polygons defined in LOCAL space around (0, 0) */
  localPolygons: Vec2[][];
}

export interface ShortcutGateDef {
  id: string;
  polygon: Vec2[];
  center: Vec2;
  /** Unit normal perpendicular to the wall for anti-crush pushout */
  normal: Vec2;
}

export interface ShortcutGateConfig {
  concurrentOpen: number;
  openingTelegraphMs: number;
  openDurationMs: number;
  closingWarningMs: number;
  cooldownBetweenCyclesMs: number;
}

export interface TankMapDef {
  id: TankMapId;
  name: string;
  description: string;
  theme?: TankMapTheme;
  spawns: ReadonlyArray<{ x: number; y: number; angle: number }>;
  obstacles: ReadonlyArray<TankObstacleDef>;
  visualObstacles?: ReadonlyArray<TankVisualObstacle>;
  grassZones?: ReadonlyArray<ReadonlyArray<Vec2>>;
  rotators?: ReadonlyArray<RotatingObstacleDef>;
  shortcutGates?: ReadonlyArray<ShortcutGateDef>;
  shortcutConfig?: ShortcutGateConfig;
}

/**
 * Generates a smooth convex perimeter polygon around two circles (A, rA) and (B, rB).
 * Used for both rounded-end stone beams (rA === rB) and curved teardrop boulders (rA > rB).
 */
export function buildTaperedCapsuleVertices(
  ax: number,
  ay: number,
  rA: number,
  bx: number,
  by: number,
  rB: number,
  arcSteps = 8
): Vec2[] {
  const dx = bx - ax;
  const dy = by - ay;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-3 || dist <= Math.abs(rA - rB)) {
    const cx = rA >= rB ? ax : bx;
    const cy = rA >= rB ? ay : by;
    const r = Math.max(rA, rB);
    const pts: Vec2[] = [];
    for (let i = 0; i < arcSteps * 2; i++) {
      const a = (i / (arcSteps * 2)) * Math.PI * 2;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
    return pts;
  }

  const baseAngle = Math.atan2(dy, dx);
  const sinPhi = Math.max(-0.99, Math.min(0.99, (rA - rB) / dist));
  const tangentOffset = Math.acos(sinPhi); // angle from centerline to outer tangent normal on A and B

  const pts: Vec2[] = [];
  // Arc around B from (baseAngle - tangentOffset) to (baseAngle + tangentOffset)
  const bStart = baseAngle - tangentOffset;
  const bEnd = baseAngle + tangentOffset;
  for (let i = 0; i <= arcSteps; i++) {
    const a = bStart + ((bEnd - bStart) * i) / arcSteps;
    pts.push({ x: bx + Math.cos(a) * rB, y: by + Math.sin(a) * rB });
  }

  // Arc around A from (baseAngle + tangentOffset) to (baseAngle + 2*PI - tangentOffset)
  const aStart = baseAngle + tangentOffset;
  const aEnd = baseAngle + Math.PI * 2 - tangentOffset;
  for (let i = 0; i <= arcSteps; i++) {
    const a = aStart + ((aEnd - aStart) * i) / arcSteps;
    pts.push({ x: ax + Math.cos(a) * rA, y: ay + Math.sin(a) * rA });
  }

  return pts;
}

/**
 * Computes centroid of a polygon.
 */
export function polygonCentroid(pts: ReadonlyArray<Vec2>): Vec2 {
  let sx = 0;
  let sy = 0;
  for (const p of pts) {
    sx += p.x;
    sy += p.y;
  }
  const n = Math.max(1, pts.length);
  return { x: sx / n, y: sy / n };
}

/**
 * Ensures polygon vertices are wound clockwise in Y-down screen coordinates
 * (positive signed shoelace sum).
 */
export function ensureClockwise(verts: ReadonlyArray<Vec2>): Vec2[] {
  let signed = 0;
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % n];
    signed += a.x * b.y - b.x * a.y;
  }
  const copy = verts.map((v) => ({ x: v.x, y: v.y }));
  return signed >= 0 ? copy : copy.reverse();
}

/**
 * Rotates and translates a local-space polygon around a pivot by angle (radians).
 */
export function transformPolygon(
  local: ReadonlyArray<Vec2>,
  pivot: Vec2,
  angle: number
): Vec2[] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return local.map((p) => ({
    x: pivot.x + p.x * cos - p.y * sin,
    y: pivot.y + p.x * sin + p.y * cos,
  }));
}

/**
 * Exact Circle vs. Convex Clockwise Polygon collision (Y-down screen coords).
 * Returns outward pushout normal and positive penetration depth if intersecting, or null.
 */
export function collideCirclePolygon(
  cx: number,
  cy: number,
  radius: number,
  verts: ReadonlyArray<Vec2>
): { nx: number; ny: number; pen: number } | null {
  const n = verts.length;
  if (n < 3) return null;

  let inside = true;
  let maxSignedDist = -Infinity;
  let insideNormal = { x: 0, y: -1 };

  let bestDistSq = Infinity;
  let closestX = 0;
  let closestY = 0;
  let closestEdgeNormal = { x: 0, y: -1 };

  for (let i = 0; i < n; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % n];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const edgeLenSq = ex * ex + ey * ey;
    const edgeLen = Math.sqrt(edgeLenSq) || 1;

    // Outward normal for clockwise polygon in Y-down screen coordinates
    const enx = ey / edgeLen;
    const eny = -ex / edgeLen;

    const signedDist = (cx - a.x) * enx + (cy - a.y) * eny;
    if (signedDist > 0) {
      inside = false;
    }
    if (signedDist > maxSignedDist) {
      maxSignedDist = signedDist;
      insideNormal = { x: enx, y: eny };
    }

    const t = Math.max(
      0,
      Math.min(1, ((cx - a.x) * ex + (cy - a.y) * ey) / (edgeLenSq || 1))
    );
    const px = a.x + ex * t;
    const py = a.y + ey * t;
    const dx = cx - px;
    const dy = cy - py;
    const dSq = dx * dx + dy * dy;

    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      closestX = px;
      closestY = py;
      closestEdgeNormal = { x: enx, y: eny };
    }
  }

  if (inside) {
    return {
      nx: insideNormal.x,
      ny: insideNormal.y,
      pen: radius - maxSignedDist,
    };
  }

  if (bestDistSq < radius * radius) {
    const dist = Math.sqrt(bestDistSq);
    if (dist < 1e-5) {
      return { nx: closestEdgeNormal.x, ny: closestEdgeNormal.y, pen: radius };
    }
    return {
      nx: (cx - closestX) / dist,
      ny: (cy - closestY) / dist,
      pen: radius - dist,
    };
  }

  return null;
}

const TANK_ARENA_BORDER_W = 1280;
const TANK_ARENA_BORDER_H = 720;
const TANK_ARENA_BORDER_T = 24;

function makeOrientedRect(
  cx: number,
  cy: number,
  width: number,
  height: number,
  angleDeg: number
): Vec2[] {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = width / 2;
  const hh = height / 2;
  const corners: Vec2[] = [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ];
  return ensureClockwise(
    corners.map((p) => ({
      x: cx + p.x * cos - p.y * sin,
      y: cy + p.x * sin + p.y * cos,
    }))
  );
}

function makeDiamond(cx: number, cy: number, rx: number, ry: number): Vec2[] {
  return ensureClockwise([
    { x: cx, y: cy - ry },
    { x: cx + rx, y: cy },
    { x: cx, y: cy + ry },
    { x: cx - rx, y: cy },
  ]);
}

function makeTriangle(cx: number, cy: number, radius: number, angleDeg: number): Vec2[] {
  const baseRad = (angleDeg * Math.PI) / 180;
  const pts: Vec2[] = [];
  for (let i = 0; i < 3; i++) {
    const a = baseRad + (i * Math.PI * 2) / 3;
    pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return ensureClockwise(pts);
}

function makeCornerWedges(leg: number): Vec2[][] {
  const w = TANK_ARENA_BORDER_W;
  const h = TANK_ARENA_BORDER_H;
  const b = TANK_ARENA_BORDER_T;
  return [
    ensureClockwise([
      { x: b, y: b },
      { x: b + leg, y: b },
      { x: b, y: b + leg },
    ]),
    ensureClockwise([
      { x: w - b, y: b },
      { x: w - b, y: b + leg },
      { x: w - b - leg, y: b },
    ]),
    ensureClockwise([
      { x: w - b, y: h - b },
      { x: w - b - leg, y: h - b },
      { x: w - b, y: h - b - leg },
    ]),
    ensureClockwise([
      { x: b, y: h - b },
      { x: b, y: h - b - leg },
      { x: b + leg, y: h - b },
    ]),
  ];
}

function makeChevronPair(
  tipX: number,
  tipY: number,
  pointAngleDeg: number,
  armLen: number,
  thickness: number
): Vec2[][] {
  const rad = (pointAngleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const vx = -uy;
  const vy = ux;

  const pIn: Vec2 = { x: tipX, y: tipY };
  const pOut: Vec2 = {
    x: tipX - ux * thickness * Math.SQRT2,
    y: tipY - uy * thickness * Math.SQRT2,
  };

  const buildArm = (sign: 1 | -1): Vec2[] => {
    const ax = (-ux + sign * vx) * Math.SQRT1_2;
    const ay = (-uy + sign * vy) * Math.SQRT1_2;
    const nx = (-ux - sign * vx) * Math.SQRT1_2;
    const ny = (-uy - sign * vy) * Math.SQRT1_2;

    const eIn: Vec2 = { x: pIn.x + ax * armLen, y: pIn.y + ay * armLen };
    const eOut: Vec2 = { x: eIn.x + nx * thickness, y: eIn.y + ny * thickness };
    return ensureClockwise([pIn, eIn, eOut, pOut]);
  };

  return [buildArm(-1), buildArm(1)];
}

function makeWallSegment(a: Vec2, b: Vec2, thickness: number): {
  polygon: Vec2[];
  center: Vec2;
  normal: Vec2;
} {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const normal = { x: -dy / len, y: dx / len };
  return {
    polygon: makeOrientedRect(center.x, center.y, len, thickness, angleDeg),
    center,
    normal,
  };
}

function buildSlantAlleyData(): {
  staticPolygons: Vec2[][];
  shortcutGates: ShortcutGateDef[];
} {
  const t = 26;
  const staticPolygons: Vec2[][] = [];
  const shortcutGates: ShortcutGateDef[] = [];

  const addWall = (x1: number, y1: number, x2: number, y2: number) => {
    staticPolygons.push(makeWallSegment({ x: x1, y: y1 }, { x: x2, y: y2 }, t).polygon);
  };

  const addGate = (id: string, x1: number, y1: number, x2: number, y2: number) => {
    const seg = makeWallSegment({ x: x1, y: y1 }, { x: x2, y: y2 }, t);
    shortcutGates.push({ id, ...seg });
  };

  // Line -2 (x + y = 590)
  addWall(130, 460, 315, 275);
  addGate('gate_nw', 315, 275, 385, 205);
  addWall(385, 205, 465, 125);

  // Line -1 (x + y = 795)
  addWall(225, 570, 335, 460);
  addGate('gate_w', 335, 460, 405, 390);
  addWall(405, 390, 565, 230);
  addGate('gate_n', 565, 230, 635, 160);
  addWall(635, 160, 670, 125);

  // Line 0 (x + y = 1000 — Central Diagonal Spine)
  addWall(415, 585, 590, 410);
  addGate('gate_center', 590, 410, 690, 310);
  addWall(690, 310, 865, 135);

  // Line +1 (x + y = 1205)
  addWall(610, 595, 645, 560);
  addGate('gate_s', 645, 560, 715, 490);
  addWall(715, 490, 875, 330);
  addGate('gate_e', 875, 330, 945, 260);
  addWall(945, 260, 1055, 150);

  // Line +2 (x + y = 1410)
  addWall(815, 595, 895, 515);
  addGate('gate_se', 895, 515, 965, 445);
  addWall(965, 445, 1150, 260);

  // Two +45 deg corner baffles matching the zig-zag aesthetic
  staticPolygons.push(makeOrientedRect(215, 195, 110, 24, 45));
  staticPolygons.push(makeOrientedRect(1065, 525, 110, 24, 45));

  return { staticPolygons, shortcutGates };
}

function buildPolygonTankMap(opts: {
  id: TankMapId;
  name: string;
  description: string;
  theme: TankMapTheme;
  spawns: ReadonlyArray<{ x: number; y: number; angle: number }>;
  staticPolygons: ReadonlyArray<ReadonlyArray<Vec2>>;
  rotators?: ReadonlyArray<RotatingObstacleDef>;
  shortcutGates?: ReadonlyArray<ShortcutGateDef>;
  shortcutConfig?: ShortcutGateConfig;
}): TankMapDef {
  const style: TankObstacleStyle = opts.theme === 'slate' ? 'stone' : 'rock';
  const cwPolys = opts.staticPolygons.map((poly) => ensureClockwise(poly));

  const obstacles: TankObstacleDef[] = cwPolys.map((points, i) => ({
    id: `${opts.id}_poly_${i}`,
    kind: 'poly',
    style,
    points,
  }));

  const visualObstacles: TankVisualObstacle[] = [
    {
      style,
      isInterior: false,
      points: [
        { x: -6, y: -6 },
        { x: 1286, y: -6 },
        { x: 1286, y: 726 },
        { x: -6, y: 726 },
      ],
      holes: [
        [
          { x: 24, y: 24 },
          { x: 1256, y: 24 },
          { x: 1256, y: 696 },
          { x: 24, y: 696 },
        ],
      ],
    },
    ...cwPolys.map((points) => ({
      style,
      isInterior: true,
      points,
    })),
  ];

  return {
    id: opts.id,
    name: opts.name,
    description: opts.description,
    theme: opts.theme,
    spawns: opts.spawns,
    obstacles,
    visualObstacles,
    ...(opts.rotators ? { rotators: opts.rotators } : {}),
    ...(opts.shortcutGates ? { shortcutGates: opts.shortcutGates } : {}),
    ...(opts.shortcutConfig ? { shortcutConfig: opts.shortcutConfig } : {}),
  };
}

const slantAlleyData = buildSlantAlleyData();

/**
 * Recreated Tank Fight stages modeled directly on Action for 2-4 Players (apesoup):
 * 1. Rocks  2. Big Block  3. Stony Wood  4. Fortress  5. Spiral  6. Zones  7. Edgy
 */
export const TANK_MAPS: Record<TankMapId, TankMapDef> = {
  rocks: {
    id: 'rocks',
    name: 'Rocks',
    description: 'Organic sand clearings, kidney boulders, and multi-angle perimeter cliffs.',
    grassZones: [
      [{ x: 360.3, y: 23.5 }, { x: 317.9, y: 8.2 }, { x: 277.8, y: 1.5 }, { x: 240.5, y: 1.7 }, { x: 176.1, y: 15.1 }, { x: 128.5, y: 33.5 }, { x: 106.6, y: 46.2 }, { x: 81.3, y: 67.1 }, { x: 56.1, y: 94.5 }, { x: 34.8, y: 126.9 }, { x: 21.1, y: 162.3 }, { x: 18.4, y: 199.3 }, { x: 30.5, y: 236.0 }, { x: 61.0, y: 270.7 }, { x: 106.3, y: 293.9 }, { x: 158.0, y: 299.5 }, { x: 212.6, y: 291.1 }, { x: 266.7, y: 272.6 }, { x: 316.9, y: 247.7 }, { x: 359.7, y: 220.1 }, { x: 391.8, y: 193.7 }, { x: 421.4, y: 156.5 }, { x: 461.3, y: 124.6 }, { x: 465.4, y: 112.9 }, { x: 459.3, y: 97.7 }, { x: 440.1, y: 77.1 }, { x: 404.5, y: 49.5 }],
      [{ x: 1053.2, y: 429.1 }, { x: 1013.9, y: 414.6 }, { x: 978.4, y: 409.2 }, { x: 946.2, y: 410.8 }, { x: 917.3, y: 417.3 }, { x: 848.2, y: 446.4 }, { x: 817.4, y: 466.0 }, { x: 809.0, y: 479.0 }, { x: 806.9, y: 494.9 }, { x: 812.3, y: 513.9 }, { x: 826.4, y: 536.4 }, { x: 850.3, y: 563.0 }, { x: 885.4, y: 593.9 }, { x: 926.9, y: 619.0 }, { x: 968.5, y: 629.4 }, { x: 1009.0, y: 628.1 }, { x: 1046.8, y: 617.5 }, { x: 1080.8, y: 600.6 }, { x: 1109.4, y: 580.1 }, { x: 1131.4, y: 558.5 }, { x: 1155.4, y: 524.9 }, { x: 1175.1, y: 510.6 }, { x: 1096.1, y: 454.7 }],
    ],
    visualObstacles: [
      {
        style: 'rock',
        isInterior: false,
        points: [{ x: 1286.0, y: -6.0 }, { x: -6.0, y: -6.0 }, { x: -6.0, y: 726.0 }, { x: 1286.0, y: 726.0 }],
        holes: [[{ x: 724.2, y: 56.8 }, { x: 775.5, y: 45.3 }, { x: 889.1, y: 47.1 }, { x: 977.7, y: 55.4 }, { x: 1040.8, y: 67.8 }, { x: 1083.3, y: 81.7 }, { x: 1110.3, y: 94.9 }, { x: 1135.4, y: 110.6 }, { x: 1141.5, y: 107.1 }, { x: 1164.8, y: 84.7 }, { x: 1189.8, y: 49.8 }, { x: 1198.8, y: 41.2 }, { x: 1210.3, y: 36.7 }, { x: 1219.6, y: 36.4 }, { x: 1228.6, y: 38.8 }, { x: 1238.8, y: 45.7 }, { x: 1244.3, y: 53.2 }, { x: 1247.8, y: 65.1 }, { x: 1246.8, y: 163.8 }, { x: 1242.7, y: 250.5 }, { x: 1234.1, y: 338.6 }, { x: 1218.7, y: 426.6 }, { x: 1198.8, y: 493.5 }, { x: 1190.5, y: 507.3 }, { x: 1119.5, y: 575.1 }, { x: 977.9, y: 621.4 }, { x: 797.4, y: 646.8 }, { x: 598.9, y: 659.4 }, { x: 404.3, y: 666.9 }, { x: 239.6, y: 676.4 }, { x: 141.9, y: 693.1 }, { x: 129.5, y: 691.5 }, { x: 116.4, y: 683.1 }, { x: 109.7, y: 672.5 }, { x: 107.6, y: 660.2 }, { x: 115.0, y: 625.5 }, { x: 135.8, y: 493.7 }, { x: 137.4, y: 460.3 }, { x: 131.4, y: 410.2 }, { x: 118.7, y: 349.9 }, { x: 100.4, y: 285.4 }, { x: 77.4, y: 223.4 }, { x: 50.7, y: 169.9 }, { x: 38.0, y: 149.2 }, { x: 38.6, y: 130.8 }, { x: 46.8, y: 117.8 }, { x: 54.4, y: 112.4 }, { x: 66.4, y: 109.1 }, { x: 90.8, y: 113.0 }, { x: 466.4, y: 220.3 }, { x: 615.4, y: 109.3 }, { x: 647.7, y: 89.6 }, { x: 684.2, y: 71.6 }]],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 472.2, y: 404.0 }, { x: 460.4, y: 396.4 }, { x: 448.7, y: 392.1 }, { x: 436.1, y: 390.1 }, { x: 385.0, y: 387.9 }, { x: 330.8, y: 380.1 }, { x: 293.2, y: 411.8 }, { x: 236.4, y: 465.1 }, { x: 303.8, y: 497.5 }, { x: 370.2, y: 508.4 }, { x: 435.0, y: 478.8 }, { x: 454.1, y: 466.3 }, { x: 466.4, y: 454.5 }, { x: 472.9, y: 443.0 }, { x: 475.2, y: 431.1 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 1039.2, y: 222.7 }, { x: 1033.2, y: 206.8 }, { x: 1021.1, y: 190.4 }, { x: 1003.9, y: 174.6 }, { x: 982.2, y: 160.5 }, { x: 957.1, y: 149.4 }, { x: 929.6, y: 142.2 }, { x: 900.5, y: 140.3 }, { x: 870.8, y: 144.7 }, { x: 842.0, y: 153.2 }, { x: 789.4, y: 174.7 }, { x: 765.1, y: 188.4 }, { x: 741.8, y: 204.3 }, { x: 719.2, y: 222.8 }, { x: 697.1, y: 244.2 }, { x: 675.2, y: 268.9 }, { x: 714.5, y: 282.1 }, { x: 773.1, y: 298.1 }, { x: 819.6, y: 305.3 }, { x: 904.8, y: 314.1 }, { x: 974.7, y: 286.5 }, { x: 1017.2, y: 266.8 }, { x: 1029.6, y: 257.6 }, { x: 1037.1, y: 247.8 }, { x: 1040.1, y: 236.5 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 966.8, y: 461.2 }, { x: 975.3, y: 434.4 }, { x: 968.6, y: 413.9 }, { x: 950.4, y: 399.4 }, { x: 923.8, y: 390.5 }, { x: 892.2, y: 386.9 }, { x: 858.7, y: 388.3 }, { x: 827.0, y: 394.4 }, { x: 800.0, y: 405.0 }, { x: 779.9, y: 416.6 }, { x: 765.4, y: 427.0 }, { x: 754.7, y: 437.4 }, { x: 745.9, y: 448.8 }, { x: 696.2, y: 526.9 }, { x: 729.7, y: 536.1 }, { x: 771.2, y: 543.7 }, { x: 810.8, y: 543.1 }, { x: 853.9, y: 546.7 }, { x: 879.3, y: 531.2 }, { x: 931.8, y: 509.6 }, { x: 941.1, y: 500.9 }, { x: 952.2, y: 485.7 }],
      },
    ],
    spawns: [
      { x: 596, y: 536, angle: -1.326 },
      { x: 1196, y: 116, angle: 2.728 },
      { x: 96, y: 156, angle: 0.359 },
      { x: 736, y: 96, angle: 1.920 },
      { x: 1056, y: 556, angle: -2.701 },
      { x: 156, y: 656, angle: -0.549 },
    ],
    obstacles: [
      { id: 'rocks_cliff_0', kind: 'poly', style: 'rock', points: [{ x: 38.0, y: 149.2 }, { x: 50.7, y: 169.9 }, { x: 77.4, y: 223.4 }, { x: 100.4, y: 285.4 }, { x: 118.7, y: 349.9 }, { x: 131.4, y: 410.2 }, { x: 137.4, y: 460.3 }, { x: 135.8, y: 493.7 }, { x: 107.6, y: 660.2 }, { x: -6.0, y: 726.0 }] },
      { id: 'rocks_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 141.9, y: 693.1 }, { x: 239.6, y: 676.4 }, { x: 404.3, y: 666.9 }, { x: 598.9, y: 659.4 }] },
      { id: 'rocks_cliff_2', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 141.9, y: 693.1 }, { x: 598.9, y: 659.4 }, { x: 797.4, y: 646.8 }, { x: 1286.0, y: 726.0 }] },
      { id: 'rocks_cliff_3', kind: 'poly', style: 'rock', points: [{ x: 1189.8, y: 49.8 }, { x: 1164.8, y: 84.7 }, { x: 1135.4, y: 110.6 }, { x: 1110.3, y: 94.9 }] },
      { id: 'rocks_cliff_4', kind: 'poly', style: 'rock', points: [{ x: 1189.8, y: 49.8 }, { x: 1110.3, y: 94.9 }, { x: 1083.3, y: 81.7 }] },
      { id: 'rocks_cliff_5', kind: 'poly', style: 'rock', points: [{ x: 1189.8, y: 49.8 }, { x: 1083.3, y: 81.7 }, { x: 1040.8, y: 67.8 }] },
      { id: 'rocks_cliff_6', kind: 'poly', style: 'rock', points: [{ x: 1189.8, y: 49.8 }, { x: 1040.8, y: 67.8 }, { x: 977.7, y: 55.4 }] },
      { id: 'rocks_cliff_7', kind: 'poly', style: 'rock', points: [{ x: 1189.8, y: 49.8 }, { x: 977.7, y: 55.4 }, { x: 889.1, y: 47.1 }] },
      { id: 'rocks_cliff_8', kind: 'poly', style: 'rock', points: [{ x: 1189.8, y: 49.8 }, { x: 889.1, y: 47.1 }, { x: 775.5, y: 45.3 }, { x: 1198.8, y: 41.2 }] },
      { id: 'rocks_cliff_9', kind: 'poly', style: 'rock', points: [{ x: 615.4, y: 109.3 }, { x: 466.4, y: 220.3 }, { x: 90.8, y: 113.0 }] },
      { id: 'rocks_cliff_10', kind: 'poly', style: 'rock', points: [{ x: 615.4, y: 109.3 }, { x: 90.8, y: 113.0 }, { x: 66.4, y: 109.1 }, { x: 647.7, y: 89.6 }] },
      { id: 'rocks_cliff_11', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 38.6, y: 130.8 }, { x: 38.0, y: 149.2 }, { x: -6.0, y: 726.0 }] },
      { id: 'rocks_cliff_12', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 107.6, y: 660.2 }, { x: 109.7, y: 672.5 }] },
      { id: 'rocks_cliff_13', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 109.7, y: 672.5 }, { x: 116.4, y: 683.1 }] },
      { id: 'rocks_cliff_14', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 116.4, y: 683.1 }, { x: 129.5, y: 691.5 }] },
      { id: 'rocks_cliff_15', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 129.5, y: 691.5 }, { x: 141.9, y: 693.1 }] },
      { id: 'rocks_cliff_16', kind: 'poly', style: 'rock', points: [{ x: 46.8, y: 117.8 }, { x: 38.6, y: 130.8 }, { x: -6.0, y: -6.0 }] },
      { id: 'rocks_cliff_17', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 797.4, y: 646.8 }, { x: 977.9, y: 621.4 }] },
      { id: 'rocks_cliff_18', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 977.9, y: 621.4 }, { x: 1119.5, y: 575.1 }] },
      { id: 'rocks_cliff_19', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1119.5, y: 575.1 }, { x: 1190.5, y: 507.3 }] },
      { id: 'rocks_cliff_20', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1190.5, y: 507.3 }, { x: 1198.8, y: 493.5 }] },
      { id: 'rocks_cliff_21', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1198.8, y: 493.5 }, { x: 1218.7, y: 426.6 }] },
      { id: 'rocks_cliff_22', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1218.7, y: 426.6 }, { x: 1234.1, y: 338.6 }] },
      { id: 'rocks_cliff_23', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1234.1, y: 338.6 }, { x: 1242.7, y: 250.5 }] },
      { id: 'rocks_cliff_24', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1242.7, y: 250.5 }, { x: 1246.8, y: 163.8 }] },
      { id: 'rocks_cliff_25', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1246.8, y: 163.8 }, { x: 1247.8, y: 65.1 }, { x: 1286.0, y: -6.0 }] },
      { id: 'rocks_cliff_26', kind: 'poly', style: 'rock', points: [{ x: 1210.3, y: 36.7 }, { x: 1198.8, y: 41.2 }, { x: 775.5, y: 45.3 }, { x: 1286.0, y: -6.0 }] },
      { id: 'rocks_cliff_27', kind: 'poly', style: 'rock', points: [{ x: 684.2, y: 71.6 }, { x: 647.7, y: 89.6 }, { x: 66.4, y: 109.1 }] },
      { id: 'rocks_cliff_28', kind: 'poly', style: 'rock', points: [{ x: 54.4, y: 112.4 }, { x: 46.8, y: 117.8 }, { x: -6.0, y: -6.0 }] },
      { id: 'rocks_cliff_29', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1247.8, y: 65.1 }, { x: 1244.3, y: 53.2 }] },
      { id: 'rocks_cliff_30', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1244.3, y: 53.2 }, { x: 1238.8, y: 45.7 }] },
      { id: 'rocks_cliff_31', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1238.8, y: 45.7 }, { x: 1228.6, y: 38.8 }] },
      { id: 'rocks_cliff_32', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1228.6, y: 38.8 }, { x: 1219.6, y: 36.4 }] },
      { id: 'rocks_cliff_33', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1219.6, y: 36.4 }, { x: 1210.3, y: 36.7 }] },
      { id: 'rocks_cliff_34', kind: 'poly', style: 'rock', points: [{ x: 724.2, y: 56.8 }, { x: 684.2, y: 71.6 }, { x: 66.4, y: 109.1 }] },
      { id: 'rocks_cliff_35', kind: 'poly', style: 'rock', points: [{ x: 66.4, y: 109.1 }, { x: 54.4, y: 112.4 }, { x: -6.0, y: -6.0 }] },
      { id: 'rocks_cliff_36', kind: 'poly', style: 'rock', points: [{ x: 66.4, y: 109.1 }, { x: -6.0, y: -6.0 }, { x: 1286.0, y: -6.0 }, { x: 775.5, y: 45.3 }] },
      { id: 'rocks_cliff_37', kind: 'poly', style: 'rock', points: [{ x: 66.4, y: 109.1 }, { x: 775.5, y: 45.3 }, { x: 724.2, y: 56.8 }] },
      { id: 'rocks_obs_0', kind: 'poly', style: 'rock', points: [{ x: 436.1, y: 390.1 }, { x: 448.7, y: 392.1 }, { x: 460.4, y: 396.4 }, { x: 472.2, y: 404.0 }, { x: 475.2, y: 431.1 }, { x: 472.9, y: 443.0 }, { x: 466.4, y: 454.5 }, { x: 454.1, y: 466.3 }, { x: 435.0, y: 478.8 }, { x: 370.2, y: 508.4 }, { x: 303.8, y: 497.5 }, { x: 236.4, y: 465.1 }, { x: 293.2, y: 411.8 }, { x: 385.0, y: 387.9 }] },
      { id: 'rocks_obs_1', kind: 'poly', style: 'rock', points: [{ x: 293.2, y: 411.8 }, { x: 330.8, y: 380.1 }, { x: 385.0, y: 387.9 }] },
      { id: 'rocks_obs_2', kind: 'poly', style: 'rock', points: [{ x: 1033.2, y: 206.8 }, { x: 1039.2, y: 222.7 }, { x: 1040.1, y: 236.5 }, { x: 1037.1, y: 247.8 }, { x: 1029.6, y: 257.6 }, { x: 1017.2, y: 266.8 }, { x: 974.7, y: 286.5 }, { x: 904.8, y: 314.1 }, { x: 819.6, y: 305.3 }, { x: 773.1, y: 298.1 }, { x: 714.5, y: 282.1 }, { x: 675.2, y: 268.9 }, { x: 697.1, y: 244.2 }, { x: 719.2, y: 222.8 }, { x: 741.8, y: 204.3 }, { x: 765.1, y: 188.4 }, { x: 789.4, y: 174.7 }, { x: 842.0, y: 153.2 }, { x: 870.8, y: 144.7 }, { x: 900.5, y: 140.3 }] },
      { id: 'rocks_obs_3', kind: 'poly', style: 'rock', points: [{ x: 1033.2, y: 206.8 }, { x: 900.5, y: 140.3 }, { x: 929.6, y: 142.2 }, { x: 957.1, y: 149.4 }, { x: 982.2, y: 160.5 }, { x: 1003.9, y: 174.6 }, { x: 1021.1, y: 190.4 }] },
      { id: 'rocks_obs_4', kind: 'poly', style: 'rock', points: [{ x: 975.3, y: 434.4 }, { x: 966.8, y: 461.2 }, { x: 952.2, y: 485.7 }, { x: 941.1, y: 500.9 }, { x: 931.8, y: 509.6 }, { x: 879.3, y: 531.2 }] },
      { id: 'rocks_obs_5', kind: 'poly', style: 'rock', points: [{ x: 975.3, y: 434.4 }, { x: 879.3, y: 531.2 }, { x: 853.9, y: 546.7 }, { x: 810.8, y: 543.1 }] },
      { id: 'rocks_obs_6', kind: 'poly', style: 'rock', points: [{ x: 975.3, y: 434.4 }, { x: 810.8, y: 543.1 }, { x: 771.2, y: 543.7 }, { x: 729.7, y: 536.1 }, { x: 696.2, y: 526.9 }, { x: 745.9, y: 448.8 }, { x: 754.7, y: 437.4 }, { x: 765.4, y: 427.0 }, { x: 779.9, y: 416.6 }, { x: 800.0, y: 405.0 }, { x: 827.0, y: 394.4 }, { x: 858.7, y: 388.3 }, { x: 892.2, y: 386.9 }, { x: 923.8, y: 390.5 }, { x: 950.4, y: 399.4 }, { x: 968.6, y: 413.9 }] },
    ],
  },
  big_block: {
    id: 'big_block',
    name: 'Big Block',
    description: 'Massive off-center canyon monolith overlooking a grassy ambush pocket.',
    grassZones: [
      [{ x: 914.5, y: 235.9 }, { x: 845.4, y: 212.1 }, { x: 772.5, y: 197.1 }, { x: 699.4, y: 189.8 }, { x: 630.3, y: 188.6 }, { x: 569.4, y: 192.3 }, { x: 520.4, y: 199.5 }, { x: 487.6, y: 208.9 }, { x: 466.8, y: 226.4 }, { x: 451.8, y: 257.2 }, { x: 444.0, y: 298.1 }, { x: 444.3, y: 346.1 }, { x: 453.9, y: 397.9 }, { x: 473.9, y: 450.7 }, { x: 505.4, y: 501.2 }, { x: 549.6, y: 546.4 }, { x: 610.8, y: 578.6 }, { x: 688.4, y: 593.9 }, { x: 775.0, y: 595.3 }, { x: 863.9, y: 585.7 }, { x: 947.9, y: 568.2 }, { x: 1020.0, y: 545.6 }, { x: 1073.2, y: 520.9 }, { x: 1100.2, y: 497.0 }, { x: 1110.0, y: 474.5 }, { x: 1114.9, y: 451.2 }, { x: 1113.7, y: 426.9 }, { x: 1105.3, y: 400.9 }, { x: 1088.5, y: 372.7 }, { x: 1062.1, y: 341.9 }, { x: 1024.8, y: 307.8 }, { x: 975.6, y: 270.1 }],
    ],
    visualObstacles: [
      {
        style: 'rock',
        isInterior: false,
        points: [{ x: 1286.0, y: -6.0 }, { x: -6.0, y: -6.0 }, { x: -6.0, y: 726.0 }, { x: 1286.0, y: 726.0 }],
        holes: [[{ x: 714.6, y: 25.2 }, { x: 1235.8, y: 26.1 }, { x: 1252.0, y: 30.6 }, { x: 1253.0, y: 57.2 }, { x: 1251.4, y: 201.0 }, { x: 1251.2, y: 362.5 }, { x: 1253.9, y: 674.8 }, { x: 1253.1, y: 688.6 }, { x: 1239.2, y: 694.4 }, { x: 1208.3, y: 694.7 }, { x: 1204.3, y: 693.9 }, { x: 1165.7, y: 692.6 }, { x: 1006.9, y: 690.7 }, { x: 507.5, y: 688.8 }, { x: 82.3, y: 689.3 }, { x: 96.1, y: 692.5 }, { x: 83.0, y: 693.2 }, { x: 74.3, y: 695.0 }, { x: 31.7, y: 595.6 }, { x: 31.6, y: 254.3 }, { x: 26.1, y: 57.1 }, { x: 28.5, y: 27.4 }, { x: 45.3, y: 26.5 }]],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 679.5, y: 185.6 }, { x: 513.6, y: 187.9 }, { x: 398.6, y: 193.6 }, { x: 390.6, y: 284.8 }, { x: 389.7, y: 348.5 }, { x: 396.7, y: 416.0 }, { x: 404.3, y: 451.4 }, { x: 486.2, y: 455.8 }, { x: 678.0, y: 458.0 }, { x: 877.8, y: 463.5 }, { x: 886.0, y: 376.3 }, { x: 889.1, y: 313.1 }, { x: 884.3, y: 242.1 }, { x: 877.4, y: 202.7 }, { x: 871.2, y: 198.4 }, { x: 857.9, y: 194.8 }, { x: 814.0, y: 189.6 }],
      },
    ],
    spawns: [
      { x: 636, y: 76, angle: 1.557 },
      { x: 1216, y: 656, angle: -2.667 },
      { x: 96, y: 656, angle: -0.498 },
      { x: 1216, y: 76, angle: 2.684 },
      { x: 76, y: 96, angle: 0.438 },
      { x: 656, y: 636, angle: -1.629 },
    ],
    obstacles: [
      { id: 'big_block_cliff_0', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1253.9, y: 674.8 }, { x: 1251.2, y: 362.5 }, { x: 1251.4, y: 201.0 }, { x: 1253.0, y: 57.2 }, { x: 1286.0, y: -6.0 }] },
      { id: 'big_block_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1253.0, y: 57.2 }, { x: 1252.0, y: 30.6 }] },
      { id: 'big_block_cliff_2', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1252.0, y: 30.6 }, { x: 1235.8, y: 26.1 }] },
      { id: 'big_block_cliff_3', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1235.8, y: 26.1 }, { x: 714.6, y: 25.2 }, { x: -6.0, y: -6.0 }] },
      { id: 'big_block_cliff_4', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 714.6, y: 25.2 }, { x: 45.3, y: 26.5 }] },
      { id: 'big_block_cliff_5', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 45.3, y: 26.5 }, { x: 28.5, y: 27.4 }] },
      { id: 'big_block_cliff_6', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 28.5, y: 27.4 }, { x: 26.1, y: 57.1 }] },
      { id: 'big_block_cliff_7', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 26.1, y: 57.1 }, { x: 31.6, y: 254.3 }, { x: 31.7, y: 595.6 }, { x: -6.0, y: 726.0 }] },
      { id: 'big_block_cliff_8', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 31.7, y: 595.6 }, { x: 74.3, y: 695.0 }] },
      { id: 'big_block_cliff_9', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 74.3, y: 695.0 }, { x: 83.0, y: 693.2 }, { x: 96.1, y: 692.5 }, { x: 1286.0, y: 726.0 }] },
      { id: 'big_block_cliff_10', kind: 'poly', style: 'rock', points: [{ x: 96.1, y: 692.5 }, { x: 82.3, y: 689.3 }, { x: 507.5, y: 688.8 }, { x: 1006.9, y: 690.7 }, { x: 1165.7, y: 692.6 }, { x: 1204.3, y: 693.9 }, { x: 1208.3, y: 694.7 }, { x: 1286.0, y: 726.0 }] },
      { id: 'big_block_cliff_11', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1208.3, y: 694.7 }, { x: 1239.2, y: 694.4 }] },
      { id: 'big_block_cliff_12', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1239.2, y: 694.4 }, { x: 1253.1, y: 688.6 }] },
      { id: 'big_block_cliff_13', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1253.1, y: 688.6 }, { x: 1253.9, y: 674.8 }] },
      { id: 'big_block_obs_0', kind: 'poly', style: 'rock', points: [{ x: 814.0, y: 189.6 }, { x: 857.9, y: 194.8 }, { x: 871.2, y: 198.4 }, { x: 877.4, y: 202.7 }, { x: 884.3, y: 242.1 }, { x: 889.1, y: 313.1 }, { x: 886.0, y: 376.3 }, { x: 877.8, y: 463.5 }, { x: 678.0, y: 458.0 }, { x: 679.5, y: 185.6 }] },
      { id: 'big_block_obs_1', kind: 'poly', style: 'rock', points: [{ x: 678.0, y: 458.0 }, { x: 486.2, y: 455.8 }, { x: 404.3, y: 451.4 }, { x: 396.7, y: 416.0 }, { x: 389.7, y: 348.5 }, { x: 390.6, y: 284.8 }, { x: 398.6, y: 193.6 }, { x: 513.6, y: 187.9 }, { x: 679.5, y: 185.6 }] },
    ],
  },
  stony_wood: {
    id: 'stony_wood',
    name: 'Stony Wood',
    description: 'Rounded stone pillars guarding a central lush grass clearing.',
    grassZones: [
      [{ x: 806.3, y: 201.6 }, { x: 755.3, y: 182.0 }, { x: 701.3, y: 169.6 }, { x: 647.3, y: 163.5 }, { x: 596.3, y: 162.6 }, { x: 551.2, y: 165.6 }, { x: 515.1, y: 171.6 }, { x: 490.8, y: 179.3 }, { x: 475.4, y: 193.8 }, { x: 464.3, y: 219.3 }, { x: 458.5, y: 253.0 }, { x: 458.8, y: 292.6 }, { x: 465.9, y: 335.4 }, { x: 480.6, y: 379.0 }, { x: 504.0, y: 420.7 }, { x: 536.6, y: 458.0 }, { x: 581.9, y: 484.6 }, { x: 639.2, y: 497.2 }, { x: 703.2, y: 498.4 }, { x: 768.9, y: 490.5 }, { x: 831.0, y: 476.0 }, { x: 884.3, y: 457.4 }, { x: 923.6, y: 436.9 }, { x: 943.6, y: 417.2 }, { x: 950.8, y: 398.6 }, { x: 954.4, y: 379.4 }, { x: 953.6, y: 359.3 }, { x: 947.4, y: 337.8 }, { x: 935.0, y: 314.6 }, { x: 915.4, y: 289.1 }, { x: 887.9, y: 261.0 }, { x: 851.5, y: 229.9 }],
    ],
    visualObstacles: [
      {
        style: 'rock',
        isInterior: false,
        points: [{ x: 1286.0, y: -6.0 }, { x: -6.0, y: -6.0 }, { x: -6.0, y: 726.0 }, { x: 1286.0, y: 726.0 }],
        holes: [[{ x: 174.3, y: 26.7 }, { x: 790.7, y: 25.5 }, { x: 1227.1, y: 26.8 }, { x: 1244.0, y: 27.5 }, { x: 1250.5, y: 39.1 }, { x: 1251.0, y: 53.6 }, { x: 1249.9, y: 283.7 }, { x: 1251.9, y: 529.6 }, { x: 1254.0, y: 663.4 }, { x: 1252.7, y: 690.4 }, { x: 1236.4, y: 694.3 }, { x: 1219.9, y: 694.7 }, { x: 1189.2, y: 693.3 }, { x: 909.5, y: 690.9 }, { x: 485.0, y: 689.7 }, { x: 125.2, y: 689.8 }, { x: 33.0, y: 688.0 }, { x: 29.5, y: 663.4 }, { x: 28.6, y: 634.4 }, { x: 29.5, y: 520.9 }, { x: 29.9, y: 229.8 }, { x: 27.4, y: 28.2 }, { x: 51.2, y: 25.4 }]],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 716.9, y: 521.2 }, { x: 707.2, y: 516.4 }, { x: 693.6, y: 513.0 }, { x: 660.3, y: 510.1 }, { x: 627.0, y: 513.0 }, { x: 613.6, y: 516.4 }, { x: 603.9, y: 521.2 }, { x: 597.5, y: 528.4 }, { x: 590.4, y: 549.5 }, { x: 590.6, y: 574.0 }, { x: 597.7, y: 595.2 }, { x: 603.9, y: 602.2 }, { x: 613.1, y: 607.3 }, { x: 641.6, y: 613.1 }, { x: 658.6, y: 614.0 }, { x: 691.9, y: 611.3 }, { x: 706.0, y: 607.6 }, { x: 716.9, y: 602.2 }, { x: 724.4, y: 594.7 }, { x: 729.5, y: 584.9 }, { x: 732.9, y: 561.3 }, { x: 728.4, y: 538.0 }, { x: 723.4, y: 528.4 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 299.5, y: 113.6 }, { x: 289.8, y: 108.7 }, { x: 276.2, y: 105.3 }, { x: 242.9, y: 102.5 }, { x: 209.5, y: 105.3 }, { x: 196.2, y: 108.7 }, { x: 186.5, y: 113.6 }, { x: 180.1, y: 120.7 }, { x: 173.0, y: 141.8 }, { x: 173.2, y: 166.3 }, { x: 180.3, y: 187.5 }, { x: 186.5, y: 194.7 }, { x: 195.7, y: 199.6 }, { x: 224.2, y: 205.5 }, { x: 258.3, y: 205.7 }, { x: 274.5, y: 203.5 }, { x: 288.6, y: 199.9 }, { x: 299.5, y: 194.7 }, { x: 307.0, y: 187.1 }, { x: 312.1, y: 177.2 }, { x: 315.5, y: 153.6 }, { x: 311.0, y: 130.2 }, { x: 306.0, y: 120.7 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1158.3, y: 317.7 }, { x: 1148.5, y: 312.8 }, { x: 1135.0, y: 309.3 }, { x: 1101.7, y: 306.5 }, { x: 1068.4, y: 309.4 }, { x: 1055.0, y: 312.8 }, { x: 1045.3, y: 317.7 }, { x: 1039.0, y: 324.8 }, { x: 1031.9, y: 345.8 }, { x: 1032.1, y: 370.4 }, { x: 1039.2, y: 391.5 }, { x: 1045.3, y: 398.7 }, { x: 1054.5, y: 403.7 }, { x: 1083.0, y: 409.5 }, { x: 1099.9, y: 410.4 }, { x: 1133.3, y: 407.5 }, { x: 1147.4, y: 403.9 }, { x: 1158.3, y: 398.7 }, { x: 1165.8, y: 391.1 }, { x: 1170.8, y: 381.2 }, { x: 1174.4, y: 357.6 }, { x: 1169.8, y: 334.4 }, { x: 1164.9, y: 324.8 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 315.2, y: 303.8 }, { x: 292.0, y: 295.5 }, { x: 258.6, y: 292.7 }, { x: 225.3, y: 295.6 }, { x: 211.9, y: 299.0 }, { x: 202.3, y: 303.8 }, { x: 195.9, y: 311.0 }, { x: 188.7, y: 332.1 }, { x: 189.0, y: 356.6 }, { x: 196.1, y: 377.7 }, { x: 202.3, y: 384.8 }, { x: 211.4, y: 389.9 }, { x: 239.9, y: 395.7 }, { x: 256.9, y: 396.6 }, { x: 290.2, y: 393.9 }, { x: 304.3, y: 390.1 }, { x: 315.2, y: 384.8 }, { x: 322.7, y: 377.3 }, { x: 327.8, y: 367.4 }, { x: 331.2, y: 343.8 }, { x: 326.8, y: 320.5 }, { x: 321.8, y: 310.9 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 243.7, y: 488.9 }, { x: 220.5, y: 480.6 }, { x: 187.1, y: 477.8 }, { x: 153.8, y: 480.7 }, { x: 140.4, y: 484.1 }, { x: 130.8, y: 488.9 }, { x: 124.4, y: 496.1 }, { x: 117.2, y: 517.2 }, { x: 117.5, y: 541.7 }, { x: 124.6, y: 562.9 }, { x: 130.8, y: 569.9 }, { x: 139.9, y: 575.0 }, { x: 168.4, y: 580.8 }, { x: 185.4, y: 581.7 }, { x: 218.7, y: 578.9 }, { x: 232.8, y: 575.3 }, { x: 243.7, y: 569.9 }, { x: 251.2, y: 562.4 }, { x: 256.3, y: 552.6 }, { x: 259.7, y: 529.0 }, { x: 255.3, y: 505.6 }, { x: 250.3, y: 496.1 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1121.2, y: 523.0 }, { x: 1111.4, y: 518.1 }, { x: 1097.9, y: 514.7 }, { x: 1064.6, y: 511.8 }, { x: 1031.3, y: 514.7 }, { x: 1017.9, y: 518.1 }, { x: 1008.2, y: 523.0 }, { x: 1001.9, y: 530.1 }, { x: 994.8, y: 551.1 }, { x: 995.0, y: 575.6 }, { x: 1002.1, y: 596.8 }, { x: 1008.2, y: 603.9 }, { x: 1017.4, y: 609.0 }, { x: 1045.9, y: 614.8 }, { x: 1080.0, y: 615.0 }, { x: 1096.2, y: 612.8 }, { x: 1110.3, y: 609.2 }, { x: 1121.2, y: 603.9 }, { x: 1128.7, y: 596.4 }, { x: 1133.7, y: 586.6 }, { x: 1137.3, y: 562.9 }, { x: 1132.7, y: 539.5 }, { x: 1127.8, y: 530.1 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 504.8, y: 430.7 }, { x: 495.0, y: 425.8 }, { x: 481.5, y: 422.4 }, { x: 448.2, y: 419.5 }, { x: 414.9, y: 422.4 }, { x: 401.5, y: 425.8 }, { x: 391.8, y: 430.7 }, { x: 385.5, y: 437.8 }, { x: 378.3, y: 458.9 }, { x: 378.6, y: 483.4 }, { x: 385.7, y: 504.6 }, { x: 391.8, y: 511.6 }, { x: 401.0, y: 516.7 }, { x: 429.5, y: 522.5 }, { x: 446.4, y: 523.4 }, { x: 479.8, y: 520.7 }, { x: 493.8, y: 517.0 }, { x: 504.8, y: 511.6 }, { x: 512.3, y: 504.1 }, { x: 517.3, y: 494.3 }, { x: 520.9, y: 470.7 }, { x: 516.3, y: 447.4 }, { x: 511.4, y: 437.8 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 516.1, y: 191.2 }, { x: 492.9, y: 182.9 }, { x: 459.5, y: 180.1 }, { x: 426.2, y: 182.9 }, { x: 403.2, y: 191.2 }, { x: 396.8, y: 198.3 }, { x: 389.7, y: 219.4 }, { x: 389.9, y: 244.0 }, { x: 397.0, y: 265.1 }, { x: 403.2, y: 272.2 }, { x: 412.3, y: 277.1 }, { x: 440.9, y: 283.1 }, { x: 474.9, y: 283.3 }, { x: 491.2, y: 281.3 }, { x: 516.1, y: 272.2 }, { x: 523.6, y: 264.7 }, { x: 528.7, y: 254.8 }, { x: 532.2, y: 231.2 }, { x: 527.7, y: 207.8 }, { x: 522.7, y: 198.3 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 942.6, y: 205.5 }, { x: 933.0, y: 200.6 }, { x: 919.4, y: 197.2 }, { x: 886.2, y: 194.4 }, { x: 852.8, y: 197.2 }, { x: 829.8, y: 205.5 }, { x: 823.4, y: 212.6 }, { x: 816.3, y: 233.7 }, { x: 816.4, y: 258.2 }, { x: 823.6, y: 279.4 }, { x: 829.8, y: 286.5 }, { x: 839.0, y: 291.5 }, { x: 867.4, y: 297.4 }, { x: 901.5, y: 297.6 }, { x: 917.8, y: 295.4 }, { x: 931.8, y: 291.8 }, { x: 942.6, y: 286.5 }, { x: 950.3, y: 279.0 }, { x: 955.3, y: 269.1 }, { x: 958.8, y: 245.5 }, { x: 954.3, y: 222.1 }, { x: 949.3, y: 212.6 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 920.7, y: 410.1 }, { x: 911.0, y: 405.2 }, { x: 897.4, y: 401.8 }, { x: 864.1, y: 399.0 }, { x: 830.8, y: 401.8 }, { x: 807.7, y: 410.1 }, { x: 801.3, y: 417.2 }, { x: 794.2, y: 438.3 }, { x: 794.3, y: 462.8 }, { x: 801.5, y: 483.9 }, { x: 807.7, y: 491.0 }, { x: 816.9, y: 496.1 }, { x: 845.4, y: 502.0 }, { x: 862.4, y: 502.8 }, { x: 895.7, y: 500.0 }, { x: 909.8, y: 496.4 }, { x: 920.7, y: 491.0 }, { x: 928.2, y: 483.5 }, { x: 933.3, y: 473.7 }, { x: 936.7, y: 450.1 }, { x: 932.2, y: 426.7 }, { x: 927.3, y: 417.2 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1158.3, y: 127.3 }, { x: 1148.6, y: 122.4 }, { x: 1135.0, y: 118.9 }, { x: 1101.7, y: 116.1 }, { x: 1068.4, y: 119.0 }, { x: 1055.0, y: 122.4 }, { x: 1045.4, y: 127.3 }, { x: 1038.9, y: 134.4 }, { x: 1031.8, y: 155.4 }, { x: 1032.1, y: 179.9 }, { x: 1039.1, y: 201.1 }, { x: 1045.4, y: 208.3 }, { x: 1054.5, y: 213.2 }, { x: 1083.0, y: 219.1 }, { x: 1117.1, y: 219.3 }, { x: 1133.3, y: 217.1 }, { x: 1147.4, y: 213.5 }, { x: 1158.3, y: 208.3 }, { x: 1165.8, y: 200.7 }, { x: 1170.8, y: 190.8 }, { x: 1174.3, y: 167.2 }, { x: 1169.8, y: 143.8 }, { x: 1164.8, y: 134.4 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 731.5, y: 112.8 }, { x: 721.7, y: 107.9 }, { x: 708.2, y: 104.5 }, { x: 674.9, y: 101.8 }, { x: 641.6, y: 104.5 }, { x: 628.2, y: 107.9 }, { x: 618.5, y: 112.8 }, { x: 612.2, y: 119.9 }, { x: 605.2, y: 141.0 }, { x: 605.3, y: 165.5 }, { x: 612.4, y: 186.7 }, { x: 618.5, y: 193.9 }, { x: 627.7, y: 198.8 }, { x: 656.2, y: 204.7 }, { x: 690.3, y: 204.9 }, { x: 706.5, y: 202.8 }, { x: 731.5, y: 193.9 }, { x: 739.0, y: 186.3 }, { x: 744.0, y: 176.4 }, { x: 747.7, y: 152.8 }, { x: 743.0, y: 129.5 }, { x: 738.1, y: 119.9 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 715.3, y: 305.9 }, { x: 692.0, y: 297.6 }, { x: 658.8, y: 294.8 }, { x: 625.4, y: 297.6 }, { x: 602.3, y: 305.9 }, { x: 596.0, y: 313.0 }, { x: 588.9, y: 334.0 }, { x: 589.1, y: 358.6 }, { x: 596.2, y: 379.8 }, { x: 602.3, y: 386.9 }, { x: 611.6, y: 392.0 }, { x: 640.0, y: 397.8 }, { x: 674.1, y: 398.0 }, { x: 690.4, y: 395.8 }, { x: 704.4, y: 392.2 }, { x: 715.3, y: 386.9 }, { x: 722.8, y: 379.4 }, { x: 727.9, y: 369.5 }, { x: 731.4, y: 345.9 }, { x: 726.9, y: 322.5 }, { x: 721.9, y: 313.0 }],
      },
    ],
    spawns: [
      { x: 616, y: 76, angle: 1.486 },
      { x: 1216, y: 656, angle: -2.667 },
      { x: 76, y: 656, angle: -0.483 },
      { x: 1196, y: 76, angle: 2.669 },
      { x: 636, y: 656, angle: -1.557 },
      { x: 76, y: 96, angle: 0.438 },
    ],
    obstacles: [
      { id: 'stony_wood_cliff_0', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1254.0, y: 663.4 }, { x: 1251.9, y: 529.6 }, { x: 1249.9, y: 283.7 }, { x: 1251.0, y: 53.6 }, { x: 1286.0, y: -6.0 }] },
      { id: 'stony_wood_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1251.0, y: 53.6 }, { x: 1250.5, y: 39.1 }] },
      { id: 'stony_wood_cliff_2', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1250.5, y: 39.1 }, { x: 1244.0, y: 27.5 }] },
      { id: 'stony_wood_cliff_3', kind: 'poly', style: 'rock', points: [{ x: 1244.0, y: 27.5 }, { x: -6.0, y: -6.0 }, { x: 1286.0, y: -6.0 }] },
      { id: 'stony_wood_cliff_4', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 1227.1, y: 26.8 }, { x: 790.7, y: 25.5 }] },
      { id: 'stony_wood_cliff_5', kind: 'poly', style: 'rock', points: [{ x: 790.7, y: 25.5 }, { x: 174.3, y: 26.7 }, { x: 51.2, y: 25.4 }, { x: -6.0, y: -6.0 }] },
      { id: 'stony_wood_cliff_6', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 51.2, y: 25.4 }, { x: 27.4, y: 28.2 }] },
      { id: 'stony_wood_cliff_7', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 27.4, y: 28.2 }, { x: 29.9, y: 229.8 }, { x: 29.5, y: 520.9 }, { x: 28.6, y: 634.4 }, { x: -6.0, y: 726.0 }] },
      { id: 'stony_wood_cliff_8', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 28.6, y: 634.4 }, { x: 29.5, y: 663.4 }] },
      { id: 'stony_wood_cliff_9', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 29.5, y: 663.4 }, { x: 33.0, y: 688.0 }] },
      { id: 'stony_wood_cliff_10', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 33.0, y: 688.0 }, { x: 125.2, y: 689.8 }, { x: 1286.0, y: 726.0 }] },
      { id: 'stony_wood_cliff_11', kind: 'poly', style: 'rock', points: [{ x: 125.2, y: 689.8 }, { x: 485.0, y: 689.7 }, { x: 909.5, y: 690.9 }, { x: 1189.2, y: 693.3 }, { x: 1219.9, y: 694.7 }, { x: 1286.0, y: 726.0 }] },
      { id: 'stony_wood_cliff_12', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1219.9, y: 694.7 }, { x: 1236.4, y: 694.3 }] },
      { id: 'stony_wood_cliff_13', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1236.4, y: 694.3 }, { x: 1252.7, y: 690.4 }] },
      { id: 'stony_wood_cliff_14', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1252.7, y: 690.4 }, { x: 1254.0, y: 663.4 }] },
      { id: 'stony_wood_obs_0', kind: 'poly', style: 'stone', points: [{ x: 723.4, y: 528.4 }, { x: 728.4, y: 538.0 }, { x: 732.9, y: 561.3 }, { x: 729.5, y: 584.9 }, { x: 724.4, y: 594.7 }, { x: 716.9, y: 602.2 }, { x: 706.0, y: 607.6 }, { x: 691.9, y: 611.3 }, { x: 658.6, y: 614.0 }, { x: 641.6, y: 613.1 }, { x: 613.1, y: 607.3 }, { x: 603.9, y: 602.2 }, { x: 597.7, y: 595.2 }, { x: 590.6, y: 574.0 }, { x: 590.4, y: 549.5 }, { x: 597.5, y: 528.4 }, { x: 603.9, y: 521.2 }, { x: 613.6, y: 516.4 }, { x: 627.0, y: 513.0 }, { x: 660.3, y: 510.1 }, { x: 693.6, y: 513.0 }, { x: 707.2, y: 516.4 }, { x: 716.9, y: 521.2 }] },
      { id: 'stony_wood_obs_1', kind: 'poly', style: 'stone', points: [{ x: 306.0, y: 120.7 }, { x: 311.0, y: 130.2 }, { x: 315.5, y: 153.6 }, { x: 312.1, y: 177.2 }, { x: 307.0, y: 187.1 }, { x: 299.5, y: 194.7 }, { x: 288.6, y: 199.9 }, { x: 274.5, y: 203.5 }, { x: 258.3, y: 205.7 }, { x: 224.2, y: 205.5 }, { x: 195.7, y: 199.6 }, { x: 186.5, y: 194.7 }, { x: 180.3, y: 187.5 }, { x: 173.2, y: 166.3 }, { x: 173.0, y: 141.8 }, { x: 180.1, y: 120.7 }, { x: 186.5, y: 113.6 }, { x: 196.2, y: 108.7 }, { x: 209.5, y: 105.3 }, { x: 242.9, y: 102.5 }, { x: 276.2, y: 105.3 }, { x: 289.8, y: 108.7 }, { x: 299.5, y: 113.6 }] },
      { id: 'stony_wood_obs_2', kind: 'poly', style: 'stone', points: [{ x: 1164.9, y: 324.8 }, { x: 1169.8, y: 334.4 }, { x: 1174.4, y: 357.6 }, { x: 1170.8, y: 381.2 }, { x: 1165.8, y: 391.1 }, { x: 1158.3, y: 398.7 }, { x: 1147.4, y: 403.9 }, { x: 1133.3, y: 407.5 }, { x: 1099.9, y: 410.4 }, { x: 1083.0, y: 409.5 }, { x: 1054.5, y: 403.7 }, { x: 1045.3, y: 398.7 }, { x: 1039.2, y: 391.5 }, { x: 1032.1, y: 370.4 }, { x: 1031.9, y: 345.8 }, { x: 1039.0, y: 324.8 }, { x: 1045.3, y: 317.7 }, { x: 1055.0, y: 312.8 }, { x: 1068.4, y: 309.4 }, { x: 1101.7, y: 306.5 }, { x: 1135.0, y: 309.3 }, { x: 1148.5, y: 312.8 }, { x: 1158.3, y: 317.7 }] },
      { id: 'stony_wood_obs_3', kind: 'poly', style: 'stone', points: [{ x: 321.8, y: 310.9 }, { x: 326.8, y: 320.5 }, { x: 331.2, y: 343.8 }, { x: 327.8, y: 367.4 }, { x: 322.7, y: 377.3 }, { x: 315.2, y: 384.8 }, { x: 304.3, y: 390.1 }, { x: 290.2, y: 393.9 }, { x: 256.9, y: 396.6 }, { x: 239.9, y: 395.7 }, { x: 211.4, y: 389.9 }, { x: 202.3, y: 384.8 }, { x: 196.1, y: 377.7 }, { x: 189.0, y: 356.6 }, { x: 188.7, y: 332.1 }, { x: 195.9, y: 311.0 }, { x: 202.3, y: 303.8 }, { x: 211.9, y: 299.0 }, { x: 225.3, y: 295.6 }, { x: 258.6, y: 292.7 }, { x: 292.0, y: 295.5 }, { x: 315.2, y: 303.8 }] },
      { id: 'stony_wood_obs_4', kind: 'poly', style: 'stone', points: [{ x: 250.3, y: 496.1 }, { x: 255.3, y: 505.6 }, { x: 259.7, y: 529.0 }, { x: 256.3, y: 552.6 }, { x: 251.2, y: 562.4 }, { x: 243.7, y: 569.9 }, { x: 232.8, y: 575.3 }, { x: 218.7, y: 578.9 }, { x: 185.4, y: 581.7 }, { x: 168.4, y: 580.8 }, { x: 139.9, y: 575.0 }, { x: 130.8, y: 569.9 }, { x: 124.6, y: 562.9 }, { x: 117.5, y: 541.7 }, { x: 117.2, y: 517.2 }, { x: 124.4, y: 496.1 }, { x: 130.8, y: 488.9 }, { x: 140.4, y: 484.1 }, { x: 153.8, y: 480.7 }, { x: 187.1, y: 477.8 }, { x: 220.5, y: 480.6 }, { x: 243.7, y: 488.9 }] },
      { id: 'stony_wood_obs_5', kind: 'poly', style: 'stone', points: [{ x: 1127.8, y: 530.1 }, { x: 1132.7, y: 539.5 }, { x: 1137.3, y: 562.9 }, { x: 1133.7, y: 586.6 }, { x: 1128.7, y: 596.4 }, { x: 1121.2, y: 603.9 }, { x: 1110.3, y: 609.2 }, { x: 1096.2, y: 612.8 }, { x: 1080.0, y: 615.0 }, { x: 1045.9, y: 614.8 }, { x: 1017.4, y: 609.0 }, { x: 1008.2, y: 603.9 }, { x: 1002.1, y: 596.8 }, { x: 995.0, y: 575.6 }, { x: 994.8, y: 551.1 }, { x: 1001.9, y: 530.1 }, { x: 1008.2, y: 523.0 }, { x: 1017.9, y: 518.1 }, { x: 1031.3, y: 514.7 }, { x: 1064.6, y: 511.8 }, { x: 1097.9, y: 514.7 }, { x: 1111.4, y: 518.1 }, { x: 1121.2, y: 523.0 }] },
      { id: 'stony_wood_obs_6', kind: 'poly', style: 'stone', points: [{ x: 511.4, y: 437.8 }, { x: 516.3, y: 447.4 }, { x: 520.9, y: 470.7 }, { x: 517.3, y: 494.3 }, { x: 512.3, y: 504.1 }, { x: 504.8, y: 511.6 }, { x: 493.8, y: 517.0 }, { x: 479.8, y: 520.7 }, { x: 446.4, y: 523.4 }, { x: 429.5, y: 522.5 }, { x: 401.0, y: 516.7 }, { x: 391.8, y: 511.6 }, { x: 385.7, y: 504.6 }, { x: 378.6, y: 483.4 }, { x: 378.3, y: 458.9 }, { x: 385.5, y: 437.8 }, { x: 391.8, y: 430.7 }, { x: 401.5, y: 425.8 }, { x: 414.9, y: 422.4 }, { x: 448.2, y: 419.5 }, { x: 481.5, y: 422.4 }, { x: 495.0, y: 425.8 }, { x: 504.8, y: 430.7 }] },
      { id: 'stony_wood_obs_7', kind: 'poly', style: 'stone', points: [{ x: 522.7, y: 198.3 }, { x: 527.7, y: 207.8 }, { x: 532.2, y: 231.2 }, { x: 528.7, y: 254.8 }, { x: 523.6, y: 264.7 }, { x: 516.1, y: 272.2 }, { x: 491.2, y: 281.3 }, { x: 474.9, y: 283.3 }, { x: 440.9, y: 283.1 }, { x: 412.3, y: 277.1 }, { x: 403.2, y: 272.2 }, { x: 397.0, y: 265.1 }, { x: 389.9, y: 244.0 }, { x: 389.7, y: 219.4 }, { x: 396.8, y: 198.3 }, { x: 403.2, y: 191.2 }, { x: 426.2, y: 182.9 }, { x: 459.5, y: 180.1 }, { x: 492.9, y: 182.9 }, { x: 516.1, y: 191.2 }] },
      { id: 'stony_wood_obs_8', kind: 'poly', style: 'stone', points: [{ x: 949.3, y: 212.6 }, { x: 954.3, y: 222.1 }, { x: 958.8, y: 245.5 }, { x: 955.3, y: 269.1 }, { x: 950.3, y: 279.0 }, { x: 942.6, y: 286.5 }, { x: 931.8, y: 291.8 }, { x: 917.8, y: 295.4 }, { x: 901.5, y: 297.6 }, { x: 867.4, y: 297.4 }, { x: 839.0, y: 291.5 }, { x: 829.8, y: 286.5 }, { x: 823.6, y: 279.4 }, { x: 816.4, y: 258.2 }, { x: 816.3, y: 233.7 }, { x: 823.4, y: 212.6 }, { x: 829.8, y: 205.5 }, { x: 852.8, y: 197.2 }, { x: 886.2, y: 194.4 }, { x: 919.4, y: 197.2 }, { x: 933.0, y: 200.6 }, { x: 942.6, y: 205.5 }] },
      { id: 'stony_wood_obs_9', kind: 'poly', style: 'stone', points: [{ x: 927.3, y: 417.2 }, { x: 932.2, y: 426.7 }, { x: 936.7, y: 450.1 }, { x: 933.3, y: 473.7 }, { x: 928.2, y: 483.5 }, { x: 920.7, y: 491.0 }, { x: 909.8, y: 496.4 }, { x: 895.7, y: 500.0 }, { x: 862.4, y: 502.8 }, { x: 845.4, y: 502.0 }, { x: 816.9, y: 496.1 }, { x: 807.7, y: 491.0 }, { x: 801.5, y: 483.9 }, { x: 794.3, y: 462.8 }, { x: 794.2, y: 438.3 }, { x: 801.3, y: 417.2 }, { x: 807.7, y: 410.1 }, { x: 830.8, y: 401.8 }, { x: 864.1, y: 399.0 }, { x: 897.4, y: 401.8 }, { x: 911.0, y: 405.2 }, { x: 920.7, y: 410.1 }] },
      { id: 'stony_wood_obs_10', kind: 'poly', style: 'stone', points: [{ x: 1164.8, y: 134.4 }, { x: 1169.8, y: 143.8 }, { x: 1174.3, y: 167.2 }, { x: 1170.8, y: 190.8 }, { x: 1165.8, y: 200.7 }, { x: 1158.3, y: 208.3 }, { x: 1147.4, y: 213.5 }, { x: 1133.3, y: 217.1 }, { x: 1117.1, y: 219.3 }, { x: 1083.0, y: 219.1 }, { x: 1054.5, y: 213.2 }, { x: 1045.4, y: 208.3 }, { x: 1039.1, y: 201.1 }, { x: 1032.1, y: 179.9 }, { x: 1031.8, y: 155.4 }, { x: 1038.9, y: 134.4 }, { x: 1045.4, y: 127.3 }, { x: 1055.0, y: 122.4 }, { x: 1068.4, y: 119.0 }, { x: 1101.7, y: 116.1 }, { x: 1135.0, y: 118.9 }, { x: 1148.6, y: 122.4 }, { x: 1158.3, y: 127.3 }] },
      { id: 'stony_wood_obs_11', kind: 'poly', style: 'stone', points: [{ x: 738.1, y: 119.9 }, { x: 743.0, y: 129.5 }, { x: 747.7, y: 152.8 }, { x: 744.0, y: 176.4 }, { x: 739.0, y: 186.3 }, { x: 731.5, y: 193.9 }, { x: 706.5, y: 202.8 }, { x: 690.3, y: 204.9 }, { x: 656.2, y: 204.7 }, { x: 627.7, y: 198.8 }, { x: 618.5, y: 193.9 }, { x: 612.4, y: 186.7 }, { x: 605.3, y: 165.5 }, { x: 605.2, y: 141.0 }, { x: 612.2, y: 119.9 }, { x: 618.5, y: 112.8 }, { x: 628.2, y: 107.9 }, { x: 641.6, y: 104.5 }, { x: 674.9, y: 101.8 }, { x: 708.2, y: 104.5 }, { x: 721.7, y: 107.9 }, { x: 731.5, y: 112.8 }] },
      { id: 'stony_wood_obs_12', kind: 'poly', style: 'stone', points: [{ x: 721.9, y: 313.0 }, { x: 726.9, y: 322.5 }, { x: 731.4, y: 345.9 }, { x: 727.9, y: 369.5 }, { x: 722.8, y: 379.4 }, { x: 715.3, y: 386.9 }, { x: 704.4, y: 392.2 }, { x: 690.4, y: 395.8 }, { x: 674.1, y: 398.0 }, { x: 640.0, y: 397.8 }, { x: 611.6, y: 392.0 }, { x: 602.3, y: 386.9 }, { x: 596.2, y: 379.8 }, { x: 589.1, y: 358.6 }, { x: 588.9, y: 334.0 }, { x: 596.0, y: 313.0 }, { x: 602.3, y: 305.9 }, { x: 625.4, y: 297.6 }, { x: 658.8, y: 294.8 }, { x: 692.0, y: 297.6 }, { x: 715.3, y: 305.9 }] },
    ],
  },
  fortress: {
    id: 'fortress',
    name: 'Fortress',
    description: 'Tactical bunker bays and stone corridors across dual grass meadows.',
    grassZones: [
      [{ x: 0.0, y: 266.8 }, { x: 51.8, y: 374.4 }, { x: 95.6, y: 455.5 }, { x: 129.6, y: 505.1 }, { x: 176.0, y: 521.6 }, { x: 253.1, y: 514.6 }, { x: 349.9, y: 490.1 }, { x: 455.0, y: 453.9 }, { x: 557.6, y: 411.9 }, { x: 646.4, y: 369.9 }, { x: 710.3, y: 333.9 }, { x: 738.3, y: 309.8 }, { x: 739.9, y: 283.2 }, { x: 733.0, y: 239.4 }, { x: 718.9, y: 183.6 }, { x: 698.9, y: 121.2 }, { x: 674.3, y: 57.1 }, { x: 648.2, y: 0.0 }, { x: 0.0, y: 0.0 }],
      [{ x: 1128.5, y: 508.5 }, { x: 1082.0, y: 491.9 }, { x: 1029.5, y: 483.3 }, { x: 975.1, y: 482.6 }, { x: 922.9, y: 489.7 }, { x: 876.9, y: 504.6 }, { x: 841.3, y: 527.1 }, { x: 820.1, y: 557.2 }, { x: 810.7, y: 587.5 }, { x: 807.8, y: 612.2 }, { x: 810.8, y: 632.8 }, { x: 819.2, y: 651.3 }, { x: 832.6, y: 669.3 }, { x: 881.3, y: 720.0 }, { x: 1140.2, y: 720.0 }, { x: 1173.7, y: 672.6 }, { x: 1188.8, y: 635.8 }, { x: 1193.9, y: 599.2 }, { x: 1186.8, y: 564.4 }, { x: 1164.9, y: 533.2 }],
    ],
    visualObstacles: [
      {
        style: 'rock',
        isInterior: false,
        points: [{ x: 1286.0, y: -6.0 }, { x: -6.0, y: -6.0 }, { x: -6.0, y: 726.0 }, { x: 1286.0, y: 726.0 }],
        holes: [[{ x: 1203.5, y: 25.6 }, { x: 1247.6, y: 28.0 }, { x: 1249.6, y: 41.0 }, { x: 1248.8, y: 222.9 }, { x: 1250.3, y: 414.7 }, { x: 1253.8, y: 666.2 }, { x: 1252.7, y: 683.3 }, { x: 1247.4, y: 693.3 }, { x: 631.8, y: 694.7 }, { x: 47.3, y: 694.5 }, { x: 27.5, y: 692.4 }, { x: 26.2, y: 665.1 }, { x: 27.7, y: 596.0 }, { x: 28.3, y: 516.3 }, { x: 26.1, y: 57.6 }, { x: 28.6, y: 28.1 }, { x: 44.2, y: 26.7 }]],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 583.0, y: 407.5 }, { x: 566.0, y: 404.6 }, { x: 541.1, y: 407.5 }, { x: 541.1, y: 598.6 }, { x: 564.5, y: 603.1 }, { x: 573.0, y: 602.4 }, { x: 583.0, y: 598.6 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 583.0, y: 121.8 }, { x: 566.0, y: 118.9 }, { x: 541.1, y: 121.8 }, { x: 541.1, y: 312.9 }, { x: 564.5, y: 317.4 }, { x: 573.0, y: 316.7 }, { x: 583.0, y: 312.9 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1076.3, y: 230.2 }, { x: 959.1, y: 227.2 }, { x: 806.4, y: 230.2 }, { x: 802.3, y: 240.9 }, { x: 801.4, y: 249.7 }, { x: 806.4, y: 266.4 }, { x: 945.5, y: 269.9 }, { x: 1076.3, y: 266.4 }, { x: 1079.8, y: 245.8 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 521.3, y: 569.2 }, { x: 345.4, y: 566.3 }, { x: 116.3, y: 569.2 }, { x: 110.3, y: 580.0 }, { x: 108.9, y: 588.8 }, { x: 111.2, y: 596.9 }, { x: 116.3, y: 605.5 }, { x: 325.0, y: 609.0 }, { x: 521.3, y: 605.5 }, { x: 525.5, y: 593.9 }, { x: 526.6, y: 585.0 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1149.8, y: 568.6 }, { x: 974.0, y: 565.6 }, { x: 744.8, y: 568.6 }, { x: 738.7, y: 579.3 }, { x: 737.5, y: 588.2 }, { x: 739.7, y: 596.2 }, { x: 744.8, y: 604.8 }, { x: 953.5, y: 608.3 }, { x: 1149.8, y: 604.8 }, { x: 1155.1, y: 584.2 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 721.5, y: 413.3 }, { x: 704.7, y: 410.4 }, { x: 679.6, y: 413.3 }, { x: 679.6, y: 604.4 }, { x: 703.2, y: 608.9 }, { x: 711.5, y: 608.2 }, { x: 721.5, y: 604.4 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 434.9, y: 239.7 }, { x: 317.7, y: 236.7 }, { x: 165.0, y: 239.7 }, { x: 160.9, y: 250.5 }, { x: 160.0, y: 259.2 }, { x: 165.0, y: 275.9 }, { x: 304.1, y: 279.4 }, { x: 434.9, y: 275.9 }, { x: 438.4, y: 255.5 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 438.5, y: 437.0 }, { x: 321.3, y: 434.1 }, { x: 168.5, y: 437.0 }, { x: 164.5, y: 447.7 }, { x: 163.6, y: 456.6 }, { x: 168.5, y: 473.2 }, { x: 307.7, y: 476.7 }, { x: 438.5, y: 473.2 }, { x: 442.0, y: 452.6 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 721.5, y: 121.8 }, { x: 704.7, y: 118.9 }, { x: 679.6, y: 121.8 }, { x: 679.6, y: 312.9 }, { x: 703.2, y: 317.4 }, { x: 711.5, y: 316.7 }, { x: 721.5, y: 312.9 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1147.6, y: 119.6 }, { x: 971.7, y: 116.7 }, { x: 742.5, y: 119.6 }, { x: 736.5, y: 130.4 }, { x: 735.2, y: 139.2 }, { x: 742.5, y: 155.8 }, { x: 902.6, y: 159.3 }, { x: 1147.6, y: 155.8 }, { x: 1152.9, y: 135.4 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1086.7, y: 448.0 }, { x: 969.5, y: 445.1 }, { x: 816.7, y: 448.0 }, { x: 812.7, y: 458.8 }, { x: 811.8, y: 467.6 }, { x: 816.7, y: 484.2 }, { x: 923.3, y: 487.7 }, { x: 1086.7, y: 484.2 }, { x: 1090.2, y: 463.8 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 519.4, y: 115.3 }, { x: 343.6, y: 112.4 }, { x: 114.4, y: 115.3 }, { x: 108.4, y: 126.1 }, { x: 107.1, y: 134.9 }, { x: 114.4, y: 151.5 }, { x: 323.2, y: 155.1 }, { x: 519.4, y: 151.5 }, { x: 523.6, y: 140.0 }, { x: 524.7, y: 131.1 }],
      },
    ],
    spawns: [
      { x: 636, y: 76, angle: 1.557 },
      { x: 1216, y: 656, angle: -2.667 },
      { x: 76, y: 656, angle: -0.483 },
      { x: 1216, y: 76, angle: 2.684 },
      { x: 656, y: 636, angle: -1.629 },
      { x: 76, y: 76, angle: 0.466 },
    ],
    obstacles: [
      { id: 'fortress_cliff_0', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1253.8, y: 666.2 }, { x: 1250.3, y: 414.7 }, { x: 1248.8, y: 222.9 }, { x: 1249.6, y: 41.0 }, { x: 1286.0, y: -6.0 }] },
      { id: 'fortress_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1249.6, y: 41.0 }, { x: 1247.6, y: 28.0 }] },
      { id: 'fortress_cliff_2', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1247.6, y: 28.0 }, { x: 1203.5, y: 25.6 }] },
      { id: 'fortress_cliff_3', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1203.5, y: 25.6 }, { x: 44.2, y: 26.7 }, { x: -6.0, y: -6.0 }] },
      { id: 'fortress_cliff_4', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 44.2, y: 26.7 }, { x: 28.6, y: 28.1 }] },
      { id: 'fortress_cliff_5', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 28.6, y: 28.1 }, { x: 26.1, y: 57.6 }] },
      { id: 'fortress_cliff_6', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 26.1, y: 57.6 }, { x: 28.3, y: 516.3 }, { x: 27.7, y: 596.0 }, { x: 26.2, y: 665.1 }, { x: -6.0, y: 726.0 }] },
      { id: 'fortress_cliff_7', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 26.2, y: 665.1 }, { x: 27.5, y: 692.4 }] },
      { id: 'fortress_cliff_8', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 27.5, y: 692.4 }, { x: 47.3, y: 694.5 }] },
      { id: 'fortress_cliff_9', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 47.3, y: 694.5 }, { x: 631.8, y: 694.7 }, { x: 1286.0, y: 726.0 }] },
      { id: 'fortress_cliff_10', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 631.8, y: 694.7 }, { x: 1247.4, y: 693.3 }] },
      { id: 'fortress_cliff_11', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1247.4, y: 693.3 }, { x: 1252.7, y: 683.3 }] },
      { id: 'fortress_cliff_12', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1252.7, y: 683.3 }, { x: 1253.8, y: 666.2 }] },
      { id: 'fortress_obs_0', kind: 'poly', style: 'stone', points: [{ x: 583.0, y: 598.6 }, { x: 573.0, y: 602.4 }, { x: 564.5, y: 603.1 }, { x: 541.1, y: 598.6 }, { x: 541.1, y: 407.5 }, { x: 566.0, y: 404.6 }, { x: 583.0, y: 407.5 }] },
      { id: 'fortress_obs_1', kind: 'poly', style: 'stone', points: [{ x: 583.0, y: 312.9 }, { x: 573.0, y: 316.7 }, { x: 564.5, y: 317.4 }, { x: 541.1, y: 312.9 }, { x: 541.1, y: 121.8 }, { x: 566.0, y: 118.9 }, { x: 583.0, y: 121.8 }] },
      { id: 'fortress_obs_2', kind: 'poly', style: 'stone', points: [{ x: 1079.8, y: 245.8 }, { x: 1076.3, y: 266.4 }, { x: 945.5, y: 269.9 }, { x: 806.4, y: 266.4 }, { x: 801.4, y: 249.7 }, { x: 802.3, y: 240.9 }, { x: 806.4, y: 230.2 }, { x: 959.1, y: 227.2 }, { x: 1076.3, y: 230.2 }] },
      { id: 'fortress_obs_3', kind: 'poly', style: 'stone', points: [{ x: 526.6, y: 585.0 }, { x: 525.5, y: 593.9 }, { x: 521.3, y: 605.5 }, { x: 325.0, y: 609.0 }, { x: 116.3, y: 605.5 }, { x: 111.2, y: 596.9 }, { x: 108.9, y: 588.8 }, { x: 110.3, y: 580.0 }, { x: 116.3, y: 569.2 }, { x: 345.4, y: 566.3 }, { x: 521.3, y: 569.2 }] },
      { id: 'fortress_obs_4', kind: 'poly', style: 'stone', points: [{ x: 1155.1, y: 584.2 }, { x: 1149.8, y: 604.8 }, { x: 953.5, y: 608.3 }, { x: 744.8, y: 604.8 }, { x: 739.7, y: 596.2 }, { x: 737.5, y: 588.2 }, { x: 738.7, y: 579.3 }, { x: 744.8, y: 568.6 }, { x: 974.0, y: 565.6 }, { x: 1149.8, y: 568.6 }] },
      { id: 'fortress_obs_5', kind: 'poly', style: 'stone', points: [{ x: 721.5, y: 604.4 }, { x: 711.5, y: 608.2 }, { x: 703.2, y: 608.9 }, { x: 679.6, y: 604.4 }, { x: 679.6, y: 413.3 }, { x: 704.7, y: 410.4 }, { x: 721.5, y: 413.3 }] },
      { id: 'fortress_obs_6', kind: 'poly', style: 'stone', points: [{ x: 438.4, y: 255.5 }, { x: 434.9, y: 275.9 }, { x: 304.1, y: 279.4 }, { x: 165.0, y: 275.9 }, { x: 160.0, y: 259.2 }, { x: 160.9, y: 250.5 }, { x: 165.0, y: 239.7 }, { x: 317.7, y: 236.7 }, { x: 434.9, y: 239.7 }] },
      { id: 'fortress_obs_7', kind: 'poly', style: 'stone', points: [{ x: 442.0, y: 452.6 }, { x: 438.5, y: 473.2 }, { x: 307.7, y: 476.7 }, { x: 168.5, y: 473.2 }, { x: 163.6, y: 456.6 }, { x: 164.5, y: 447.7 }, { x: 168.5, y: 437.0 }, { x: 321.3, y: 434.1 }, { x: 438.5, y: 437.0 }] },
      { id: 'fortress_obs_8', kind: 'poly', style: 'stone', points: [{ x: 721.5, y: 312.9 }, { x: 711.5, y: 316.7 }, { x: 703.2, y: 317.4 }, { x: 679.6, y: 312.9 }, { x: 679.6, y: 121.8 }, { x: 704.7, y: 118.9 }, { x: 721.5, y: 121.8 }] },
      { id: 'fortress_obs_9', kind: 'poly', style: 'stone', points: [{ x: 1152.9, y: 135.4 }, { x: 1147.6, y: 155.8 }, { x: 902.6, y: 159.3 }, { x: 742.5, y: 155.8 }, { x: 735.2, y: 139.2 }, { x: 736.5, y: 130.4 }, { x: 742.5, y: 119.6 }, { x: 971.7, y: 116.7 }, { x: 1147.6, y: 119.6 }] },
      { id: 'fortress_obs_10', kind: 'poly', style: 'stone', points: [{ x: 1090.2, y: 463.8 }, { x: 1086.7, y: 484.2 }, { x: 923.3, y: 487.7 }, { x: 816.7, y: 484.2 }, { x: 811.8, y: 467.6 }, { x: 812.7, y: 458.8 }, { x: 816.7, y: 448.0 }, { x: 969.5, y: 445.1 }, { x: 1086.7, y: 448.0 }] },
      { id: 'fortress_obs_11', kind: 'poly', style: 'stone', points: [{ x: 524.7, y: 131.1 }, { x: 523.6, y: 140.0 }, { x: 519.4, y: 151.5 }, { x: 323.2, y: 155.1 }, { x: 114.4, y: 151.5 }, { x: 107.1, y: 134.9 }, { x: 108.4, y: 126.1 }, { x: 114.4, y: 115.3 }, { x: 343.6, y: 112.4 }, { x: 519.4, y: 115.3 }] },
    ],
  },
  spiral: {
    id: 'spiral',
    name: 'Spiral',
    description: 'Coiled canyon ricochet corridor leading into the central grass pit.',
    grassZones: [
      [{ x: 802.5, y: 300.9 }, { x: 758.3, y: 285.4 }, { x: 711.5, y: 275.6 }, { x: 664.7, y: 270.8 }, { x: 581.5, y: 272.5 }, { x: 529.1, y: 283.3 }, { x: 515.8, y: 294.7 }, { x: 506.2, y: 314.8 }, { x: 501.2, y: 341.5 }, { x: 501.4, y: 372.8 }, { x: 507.5, y: 406.6 }, { x: 520.3, y: 441.0 }, { x: 540.5, y: 474.0 }, { x: 568.8, y: 503.5 }, { x: 608.0, y: 524.4 }, { x: 657.7, y: 534.4 }, { x: 713.2, y: 535.4 }, { x: 770.1, y: 529.1 }, { x: 823.9, y: 517.7 }, { x: 870.1, y: 503.0 }, { x: 904.1, y: 486.8 }, { x: 921.4, y: 471.3 }, { x: 927.7, y: 456.5 }, { x: 930.1, y: 425.5 }, { x: 924.7, y: 408.5 }, { x: 914.0, y: 390.1 }, { x: 897.0, y: 370.0 }, { x: 873.2, y: 347.8 }, { x: 841.6, y: 323.2 }],
    ],
    visualObstacles: [
      {
        style: 'rock',
        isInterior: false,
        points: [{ x: -6.0, y: -6.0 }, { x: -6.0, y: 726.0 }, { x: 1286.0, y: 726.0 }, { x: 1286.0, y: -6.0 }],
        holes: [[{ x: 22.0, y: 698.0 }, { x: 22.0, y: 22.0 }, { x: 1258.0, y: 22.0 }, { x: 1258.0, y: 698.0 }]],
      },
      {
        style: 'rock',
        isInterior: false,
        points: [{ x: 741.8, y: 329.4 }, { x: 770.2, y: 325.2 }, { x: 824.0, y: 333.2 }, { x: 843.6, y: 341.5 }, { x: 858.8, y: 352.0 }, { x: 869.3, y: 365.1 }, { x: 875.4, y: 380.4 }, { x: 876.6, y: 398.3 }, { x: 872.1, y: 419.1 }, { x: 859.6, y: 442.3 }, { x: 837.3, y: 464.8 }, { x: 801.7, y: 481.8 }, { x: 748.9, y: 488.7 }, { x: 685.3, y: 481.7 }, { x: 618.5, y: 464.8 }, { x: 555.5, y: 440.6 }, { x: 503.5, y: 410.6 }, { x: 467.1, y: 382.9 }, { x: 453.0, y: 359.0 }, { x: 460.2, y: 336.4 }, { x: 487.4, y: 308.8 }, { x: 533.7, y: 279.2 }, { x: 595.9, y: 258.0 }, { x: 668.6, y: 241.5 }, { x: 746.6, y: 229.8 }, { x: 825.3, y: 224.2 }, { x: 899.8, y: 230.2 }, { x: 964.4, y: 250.0 }, { x: 1018.5, y: 279.0 }, { x: 1063.7, y: 320.0 }, { x: 1098.4, y: 367.6 }, { x: 1120.9, y: 417.7 }, { x: 1130.2, y: 465.9 }, { x: 1126.0, y: 507.9 }, { x: 1108.3, y: 540.4 }, { x: 1067.5, y: 565.1 }, { x: 998.1, y: 583.9 }, { x: 907.9, y: 596.1 }, { x: 805.3, y: 602.4 }, { x: 698.3, y: 603.5 }, { x: 594.4, y: 598.3 }, { x: 501.8, y: 586.0 }, { x: 428.0, y: 572.5 }, { x: 365.6, y: 552.3 }, { x: 303.9, y: 522.8 }, { x: 246.9, y: 486.1 }, { x: 198.4, y: 444.5 }, { x: 162.4, y: 400.7 }, { x: 142.3, y: 357.5 }, { x: 140.3, y: 317.4 }, { x: 158.8, y: 280.2 }, { x: 210.3, y: 241.9 }, { x: 298.2, y: 203.0 }, { x: 411.9, y: 167.9 }, { x: 541.3, y: 139.9 }, { x: 676.1, y: 122.5 }, { x: 806.2, y: 118.4 }, { x: 921.6, y: 129.2 }, { x: 1013.3, y: 159.3 }, { x: 1076.7, y: 199.0 }, { x: 1117.5, y: 230.6 }, { x: 1138.8, y: 252.7 }, { x: 1139.7, y: 263.2 }, { x: 1138.1, y: 264.3 }, { x: 1126.2, y: 267.6 }, { x: 1104.2, y: 259.5 }, { x: 1040.1, y: 212.1 }, { x: 999.3, y: 187.0 }, { x: 953.7, y: 170.4 }, { x: 905.8, y: 158.5 }, { x: 855.4, y: 154.3 }, { x: 681.6, y: 157.2 }, { x: 611.9, y: 155.1 }, { x: 584.5, y: 161.7 }, { x: 553.5, y: 177.5 }, { x: 516.8, y: 200.0 }, { x: 421.8, y: 230.8 }, { x: 371.3, y: 251.0 }, { x: 325.2, y: 274.4 }, { x: 287.9, y: 302.0 }, { x: 264.1, y: 335.6 }, { x: 261.6, y: 375.1 }, { x: 285.2, y: 415.5 }, { x: 319.3, y: 450.7 }, { x: 350.1, y: 478.5 }, { x: 380.0, y: 501.1 }, { x: 410.1, y: 519.0 }, { x: 441.6, y: 533.2 }, { x: 475.9, y: 544.7 }, { x: 557.0, y: 562.5 }, { x: 610.3, y: 568.6 }, { x: 673.0, y: 571.8 }, { x: 740.9, y: 572.3 }, { x: 809.9, y: 570.5 }, { x: 875.7, y: 565.6 }, { x: 933.8, y: 557.9 }, { x: 980.5, y: 548.4 }, { x: 1011.9, y: 537.2 }, { x: 1030.9, y: 524.4 }, { x: 1044.2, y: 510.3 }, { x: 1052.9, y: 495.0 }, { x: 1057.5, y: 478.9 }, { x: 1059.3, y: 462.7 }, { x: 1059.0, y: 411.7 }, { x: 1055.0, y: 384.4 }, { x: 1042.5, y: 356.7 }, { x: 1022.5, y: 331.3 }, { x: 998.2, y: 307.4 }, { x: 969.1, y: 287.1 }, { x: 936.6, y: 271.7 }, { x: 902.6, y: 260.9 }, { x: 869.0, y: 254.8 }, { x: 829.0, y: 252.6 }, { x: 777.7, y: 255.4 }, { x: 720.0, y: 262.2 }, { x: 660.7, y: 272.7 }, { x: 604.6, y: 286.1 }, { x: 556.7, y: 302.0 }, { x: 521.1, y: 320.0 }, { x: 498.7, y: 341.5 }, { x: 506.2, y: 370.1 }, { x: 532.4, y: 393.3 }, { x: 569.1, y: 413.6 }, { x: 613.1, y: 431.4 }, { x: 660.5, y: 445.9 }, { x: 707.7, y: 455.6 }, { x: 751.0, y: 459.2 }, { x: 787.3, y: 455.0 }, { x: 814.0, y: 443.5 }, { x: 831.6, y: 429.0 }, { x: 842.4, y: 413.2 }, { x: 846.3, y: 395.8 }, { x: 841.8, y: 378.8 }, { x: 828.9, y: 366.1 }, { x: 812.0, y: 358.3 }, { x: 793.1, y: 354.6 }, { x: 774.9, y: 353.2 }, { x: 757.4, y: 354.8 }, { x: 711.0, y: 368.2 }, { x: 699.9, y: 370.1 }, { x: 691.7, y: 366.2 }, { x: 683.5, y: 353.6 }, { x: 682.5, y: 348.0 }, { x: 695.1, y: 341.1 }, { x: 716.0, y: 335.3 }],
      },
    ],
    spawns: [
      { x: 636, y: 56, angle: 1.558 },
      { x: 56, y: 656, angle: -0.469 },
      { x: 1216, y: 656, angle: -2.667 },
      { x: 56, y: 56, angle: 0.480 },
      { x: 1216, y: 56, angle: 2.656 },
      { x: 636, y: 636, angle: -1.556 },
    ],
    obstacles: [
      { id: 'spiral_cliff_0', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 1286.0, y: -6.0 }, { x: 1258.0, y: 22.0 }, { x: 22.0, y: 22.0 }] },
      { id: 'spiral_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1258.0, y: 698.0 }, { x: 1258.0, y: 22.0 }, { x: 1286.0, y: -6.0 }] },
      { id: 'spiral_cliff_2', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: -6.0, y: 726.0 }, { x: 22.0, y: 698.0 }, { x: 1258.0, y: 698.0 }] },
      { id: 'spiral_cliff_3', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 22.0, y: 22.0 }, { x: 22.0, y: 698.0 }, { x: -6.0, y: 726.0 }] },
      { id: 'spiral_wall_0', kind: 'poly', style: 'rock', points: [{ x: 741.8, y: 329.4 }, { x: 770.2, y: 325.2 }, { x: 824.0, y: 333.2 }, { x: 843.6, y: 341.5 }, { x: 858.8, y: 352.0 }, { x: 869.3, y: 365.1 }, { x: 812.0, y: 358.3 }, { x: 793.1, y: 354.6 }, { x: 716.0, y: 335.3 }] },
      { id: 'spiral_wall_1', kind: 'poly', style: 'rock', points: [{ x: 875.4, y: 380.4 }, { x: 876.6, y: 398.3 }, { x: 872.1, y: 419.1 }, { x: 859.6, y: 442.3 }, { x: 837.3, y: 464.8 }, { x: 842.4, y: 413.2 }, { x: 846.3, y: 395.8 }, { x: 869.3, y: 365.1 }] },
      { id: 'spiral_wall_2', kind: 'poly', style: 'rock', points: [{ x: 801.7, y: 481.8 }, { x: 748.9, y: 488.7 }, { x: 685.3, y: 481.7 }, { x: 618.5, y: 464.8 }, { x: 751.0, y: 459.2 }, { x: 837.3, y: 464.8 }] },
      { id: 'spiral_wall_3', kind: 'poly', style: 'rock', points: [{ x: 555.5, y: 440.6 }, { x: 503.5, y: 410.6 }, { x: 467.1, y: 382.9 }, { x: 453.0, y: 359.0 }, { x: 460.2, y: 336.4 }, { x: 532.4, y: 393.3 }, { x: 618.5, y: 464.8 }] },
      { id: 'spiral_wall_4', kind: 'poly', style: 'rock', points: [{ x: 487.4, y: 308.8 }, { x: 533.7, y: 279.2 }, { x: 595.9, y: 258.0 }, { x: 668.6, y: 241.5 }, { x: 746.6, y: 229.8 }, { x: 556.7, y: 302.0 }, { x: 460.2, y: 336.4 }] },
      { id: 'spiral_wall_5', kind: 'poly', style: 'rock', points: [{ x: 825.3, y: 224.2 }, { x: 899.8, y: 230.2 }, { x: 964.4, y: 250.0 }, { x: 1018.5, y: 279.0 }, { x: 902.6, y: 260.9 }, { x: 869.0, y: 254.8 }, { x: 746.6, y: 229.8 }] },
      { id: 'spiral_wall_6', kind: 'poly', style: 'rock', points: [{ x: 1063.7, y: 320.0 }, { x: 1098.4, y: 367.6 }, { x: 1120.9, y: 417.7 }, { x: 1130.2, y: 465.9 }, { x: 1126.0, y: 507.9 }, { x: 1055.0, y: 384.4 }, { x: 1042.5, y: 356.7 }, { x: 1018.5, y: 279.0 }] },
      { id: 'spiral_wall_7', kind: 'poly', style: 'rock', points: [{ x: 1108.3, y: 540.4 }, { x: 1067.5, y: 565.1 }, { x: 998.1, y: 583.9 }, { x: 907.9, y: 596.1 }, { x: 805.3, y: 602.4 }, { x: 980.5, y: 548.4 }, { x: 1126.0, y: 507.9 }] },
      { id: 'spiral_wall_8', kind: 'poly', style: 'rock', points: [{ x: 698.3, y: 603.5 }, { x: 594.4, y: 598.3 }, { x: 501.8, y: 586.0 }, { x: 428.0, y: 572.5 }, { x: 365.6, y: 552.3 }, { x: 303.9, y: 522.8 }, { x: 557.0, y: 562.5 }, { x: 805.3, y: 602.4 }] },
      { id: 'spiral_wall_9', kind: 'poly', style: 'rock', points: [{ x: 246.9, y: 486.1 }, { x: 198.4, y: 444.5 }, { x: 162.4, y: 400.7 }, { x: 142.3, y: 357.5 }, { x: 140.3, y: 317.4 }, { x: 158.8, y: 280.2 }, { x: 210.3, y: 241.9 }, { x: 261.6, y: 375.1 }, { x: 303.9, y: 522.8 }] },
      { id: 'spiral_wall_10', kind: 'poly', style: 'rock', points: [{ x: 298.2, y: 203.0 }, { x: 411.9, y: 167.9 }, { x: 541.3, y: 139.9 }, { x: 676.1, y: 122.5 }, { x: 611.9, y: 155.1 }, { x: 584.5, y: 161.7 }, { x: 210.3, y: 241.9 }] },
      { id: 'spiral_wall_11', kind: 'poly', style: 'rock', points: [{ x: 806.2, y: 118.4 }, { x: 921.6, y: 129.2 }, { x: 1013.3, y: 159.3 }, { x: 905.8, y: 158.5 }, { x: 855.4, y: 154.3 }, { x: 676.1, y: 122.5 }] },
      { id: 'spiral_wall_12', kind: 'poly', style: 'rock', points: [{ x: 1076.7, y: 199.0 }, { x: 1117.5, y: 230.6 }, { x: 1138.8, y: 252.7 }, { x: 1139.7, y: 263.2 }, { x: 1138.1, y: 264.3 }, { x: 1126.2, y: 267.6 }, { x: 1104.2, y: 259.5 }, { x: 1040.1, y: 212.1 }, { x: 1013.3, y: 159.3 }] },
      { id: 'spiral_wall_13', kind: 'poly', style: 'rock', points: [{ x: 1013.3, y: 159.3 }, { x: 1040.1, y: 212.1 }, { x: 999.3, y: 187.0 }] },
      { id: 'spiral_wall_14', kind: 'poly', style: 'rock', points: [{ x: 1013.3, y: 159.3 }, { x: 999.3, y: 187.0 }, { x: 953.7, y: 170.4 }] },
      { id: 'spiral_wall_15', kind: 'poly', style: 'rock', points: [{ x: 1013.3, y: 159.3 }, { x: 953.7, y: 170.4 }, { x: 905.8, y: 158.5 }] },
      { id: 'spiral_wall_16', kind: 'poly', style: 'rock', points: [{ x: 855.4, y: 154.3 }, { x: 681.6, y: 157.2 }, { x: 611.9, y: 155.1 }, { x: 676.1, y: 122.5 }] },
      { id: 'spiral_wall_17', kind: 'poly', style: 'rock', points: [{ x: 210.3, y: 241.9 }, { x: 584.5, y: 161.7 }, { x: 553.5, y: 177.5 }] },
      { id: 'spiral_wall_18', kind: 'poly', style: 'rock', points: [{ x: 553.5, y: 177.5 }, { x: 516.8, y: 200.0 }, { x: 421.8, y: 230.8 }, { x: 210.3, y: 241.9 }] },
      { id: 'spiral_wall_19', kind: 'poly', style: 'rock', points: [{ x: 210.3, y: 241.9 }, { x: 421.8, y: 230.8 }, { x: 371.3, y: 251.0 }] },
      { id: 'spiral_wall_20', kind: 'poly', style: 'rock', points: [{ x: 210.3, y: 241.9 }, { x: 371.3, y: 251.0 }, { x: 325.2, y: 274.4 }] },
      { id: 'spiral_wall_21', kind: 'poly', style: 'rock', points: [{ x: 210.3, y: 241.9 }, { x: 325.2, y: 274.4 }, { x: 287.9, y: 302.0 }] },
      { id: 'spiral_wall_22', kind: 'poly', style: 'rock', points: [{ x: 210.3, y: 241.9 }, { x: 287.9, y: 302.0 }, { x: 264.1, y: 335.6 }] },
      { id: 'spiral_wall_23', kind: 'poly', style: 'rock', points: [{ x: 210.3, y: 241.9 }, { x: 264.1, y: 335.6 }, { x: 261.6, y: 375.1 }] },
      { id: 'spiral_wall_24', kind: 'poly', style: 'rock', points: [{ x: 303.9, y: 522.8 }, { x: 261.6, y: 375.1 }, { x: 285.2, y: 415.5 }] },
      { id: 'spiral_wall_25', kind: 'poly', style: 'rock', points: [{ x: 303.9, y: 522.8 }, { x: 285.2, y: 415.5 }, { x: 319.3, y: 450.7 }] },
      { id: 'spiral_wall_26', kind: 'poly', style: 'rock', points: [{ x: 303.9, y: 522.8 }, { x: 319.3, y: 450.7 }, { x: 350.1, y: 478.5 }] },
      { id: 'spiral_wall_27', kind: 'poly', style: 'rock', points: [{ x: 303.9, y: 522.8 }, { x: 350.1, y: 478.5 }, { x: 380.0, y: 501.1 }] },
      { id: 'spiral_wall_28', kind: 'poly', style: 'rock', points: [{ x: 303.9, y: 522.8 }, { x: 380.0, y: 501.1 }, { x: 410.1, y: 519.0 }] },
      { id: 'spiral_wall_29', kind: 'poly', style: 'rock', points: [{ x: 303.9, y: 522.8 }, { x: 410.1, y: 519.0 }, { x: 441.6, y: 533.2 }] },
      { id: 'spiral_wall_30', kind: 'poly', style: 'rock', points: [{ x: 303.9, y: 522.8 }, { x: 441.6, y: 533.2 }, { x: 475.9, y: 544.7 }] },
      { id: 'spiral_wall_31', kind: 'poly', style: 'rock', points: [{ x: 303.9, y: 522.8 }, { x: 475.9, y: 544.7 }, { x: 557.0, y: 562.5 }] },
      { id: 'spiral_wall_32', kind: 'poly', style: 'rock', points: [{ x: 805.3, y: 602.4 }, { x: 557.0, y: 562.5 }, { x: 610.3, y: 568.6 }] },
      { id: 'spiral_wall_33', kind: 'poly', style: 'rock', points: [{ x: 805.3, y: 602.4 }, { x: 610.3, y: 568.6 }, { x: 673.0, y: 571.8 }] },
      { id: 'spiral_wall_34', kind: 'poly', style: 'rock', points: [{ x: 805.3, y: 602.4 }, { x: 673.0, y: 571.8 }, { x: 740.9, y: 572.3 }] },
      { id: 'spiral_wall_35', kind: 'poly', style: 'rock', points: [{ x: 805.3, y: 602.4 }, { x: 740.9, y: 572.3 }, { x: 809.9, y: 570.5 }] },
      { id: 'spiral_wall_36', kind: 'poly', style: 'rock', points: [{ x: 805.3, y: 602.4 }, { x: 809.9, y: 570.5 }, { x: 875.7, y: 565.6 }] },
      { id: 'spiral_wall_37', kind: 'poly', style: 'rock', points: [{ x: 805.3, y: 602.4 }, { x: 875.7, y: 565.6 }, { x: 933.8, y: 557.9 }] },
      { id: 'spiral_wall_38', kind: 'poly', style: 'rock', points: [{ x: 805.3, y: 602.4 }, { x: 933.8, y: 557.9 }, { x: 980.5, y: 548.4 }] },
      { id: 'spiral_wall_39', kind: 'poly', style: 'rock', points: [{ x: 1126.0, y: 507.9 }, { x: 980.5, y: 548.4 }, { x: 1011.9, y: 537.2 }] },
      { id: 'spiral_wall_40', kind: 'poly', style: 'rock', points: [{ x: 1126.0, y: 507.9 }, { x: 1011.9, y: 537.2 }, { x: 1030.9, y: 524.4 }] },
      { id: 'spiral_wall_41', kind: 'poly', style: 'rock', points: [{ x: 1126.0, y: 507.9 }, { x: 1030.9, y: 524.4 }, { x: 1044.2, y: 510.3 }] },
      { id: 'spiral_wall_42', kind: 'poly', style: 'rock', points: [{ x: 1126.0, y: 507.9 }, { x: 1044.2, y: 510.3 }, { x: 1052.9, y: 495.0 }] },
      { id: 'spiral_wall_43', kind: 'poly', style: 'rock', points: [{ x: 1126.0, y: 507.9 }, { x: 1052.9, y: 495.0 }, { x: 1057.5, y: 478.9 }] },
      { id: 'spiral_wall_44', kind: 'poly', style: 'rock', points: [{ x: 1126.0, y: 507.9 }, { x: 1057.5, y: 478.9 }, { x: 1059.3, y: 462.7 }] },
      { id: 'spiral_wall_45', kind: 'poly', style: 'rock', points: [{ x: 1126.0, y: 507.9 }, { x: 1059.3, y: 462.7 }, { x: 1059.0, y: 411.7 }] },
      { id: 'spiral_wall_46', kind: 'poly', style: 'rock', points: [{ x: 1126.0, y: 507.9 }, { x: 1059.0, y: 411.7 }, { x: 1055.0, y: 384.4 }] },
      { id: 'spiral_wall_47', kind: 'poly', style: 'rock', points: [{ x: 1018.5, y: 279.0 }, { x: 1042.5, y: 356.7 }, { x: 1022.5, y: 331.3 }] },
      { id: 'spiral_wall_48', kind: 'poly', style: 'rock', points: [{ x: 1018.5, y: 279.0 }, { x: 1022.5, y: 331.3 }, { x: 998.2, y: 307.4 }] },
      { id: 'spiral_wall_49', kind: 'poly', style: 'rock', points: [{ x: 1018.5, y: 279.0 }, { x: 998.2, y: 307.4 }, { x: 969.1, y: 287.1 }] },
      { id: 'spiral_wall_50', kind: 'poly', style: 'rock', points: [{ x: 1018.5, y: 279.0 }, { x: 969.1, y: 287.1 }, { x: 936.6, y: 271.7 }] },
      { id: 'spiral_wall_51', kind: 'poly', style: 'rock', points: [{ x: 1018.5, y: 279.0 }, { x: 936.6, y: 271.7 }, { x: 902.6, y: 260.9 }] },
      { id: 'spiral_wall_52', kind: 'poly', style: 'rock', points: [{ x: 746.6, y: 229.8 }, { x: 869.0, y: 254.8 }, { x: 829.0, y: 252.6 }] },
      { id: 'spiral_wall_53', kind: 'poly', style: 'rock', points: [{ x: 746.6, y: 229.8 }, { x: 829.0, y: 252.6 }, { x: 777.7, y: 255.4 }] },
      { id: 'spiral_wall_54', kind: 'poly', style: 'rock', points: [{ x: 746.6, y: 229.8 }, { x: 777.7, y: 255.4 }, { x: 720.0, y: 262.2 }] },
      { id: 'spiral_wall_55', kind: 'poly', style: 'rock', points: [{ x: 746.6, y: 229.8 }, { x: 720.0, y: 262.2 }, { x: 660.7, y: 272.7 }] },
      { id: 'spiral_wall_56', kind: 'poly', style: 'rock', points: [{ x: 746.6, y: 229.8 }, { x: 660.7, y: 272.7 }, { x: 604.6, y: 286.1 }] },
      { id: 'spiral_wall_57', kind: 'poly', style: 'rock', points: [{ x: 746.6, y: 229.8 }, { x: 604.6, y: 286.1 }, { x: 556.7, y: 302.0 }] },
      { id: 'spiral_wall_58', kind: 'poly', style: 'rock', points: [{ x: 460.2, y: 336.4 }, { x: 556.7, y: 302.0 }, { x: 521.1, y: 320.0 }] },
      { id: 'spiral_wall_59', kind: 'poly', style: 'rock', points: [{ x: 460.2, y: 336.4 }, { x: 521.1, y: 320.0 }, { x: 498.7, y: 341.5 }] },
      { id: 'spiral_wall_60', kind: 'poly', style: 'rock', points: [{ x: 460.2, y: 336.4 }, { x: 498.7, y: 341.5 }, { x: 506.2, y: 370.1 }] },
      { id: 'spiral_wall_61', kind: 'poly', style: 'rock', points: [{ x: 460.2, y: 336.4 }, { x: 506.2, y: 370.1 }, { x: 532.4, y: 393.3 }] },
      { id: 'spiral_wall_62', kind: 'poly', style: 'rock', points: [{ x: 618.5, y: 464.8 }, { x: 532.4, y: 393.3 }, { x: 569.1, y: 413.6 }] },
      { id: 'spiral_wall_63', kind: 'poly', style: 'rock', points: [{ x: 618.5, y: 464.8 }, { x: 569.1, y: 413.6 }, { x: 613.1, y: 431.4 }] },
      { id: 'spiral_wall_64', kind: 'poly', style: 'rock', points: [{ x: 618.5, y: 464.8 }, { x: 613.1, y: 431.4 }, { x: 660.5, y: 445.9 }] },
      { id: 'spiral_wall_65', kind: 'poly', style: 'rock', points: [{ x: 618.5, y: 464.8 }, { x: 660.5, y: 445.9 }, { x: 707.7, y: 455.6 }] },
      { id: 'spiral_wall_66', kind: 'poly', style: 'rock', points: [{ x: 618.5, y: 464.8 }, { x: 707.7, y: 455.6 }, { x: 751.0, y: 459.2 }] },
      { id: 'spiral_wall_67', kind: 'poly', style: 'rock', points: [{ x: 837.3, y: 464.8 }, { x: 751.0, y: 459.2 }, { x: 787.3, y: 455.0 }] },
      { id: 'spiral_wall_68', kind: 'poly', style: 'rock', points: [{ x: 837.3, y: 464.8 }, { x: 787.3, y: 455.0 }, { x: 814.0, y: 443.5 }] },
      { id: 'spiral_wall_69', kind: 'poly', style: 'rock', points: [{ x: 837.3, y: 464.8 }, { x: 814.0, y: 443.5 }, { x: 831.6, y: 429.0 }] },
      { id: 'spiral_wall_70', kind: 'poly', style: 'rock', points: [{ x: 837.3, y: 464.8 }, { x: 831.6, y: 429.0 }, { x: 842.4, y: 413.2 }] },
      { id: 'spiral_wall_71', kind: 'poly', style: 'rock', points: [{ x: 869.3, y: 365.1 }, { x: 846.3, y: 395.8 }, { x: 841.8, y: 378.8 }] },
      { id: 'spiral_wall_72', kind: 'poly', style: 'rock', points: [{ x: 869.3, y: 365.1 }, { x: 841.8, y: 378.8 }, { x: 828.9, y: 366.1 }] },
      { id: 'spiral_wall_73', kind: 'poly', style: 'rock', points: [{ x: 869.3, y: 365.1 }, { x: 828.9, y: 366.1 }, { x: 812.0, y: 358.3 }] },
      { id: 'spiral_wall_74', kind: 'poly', style: 'rock', points: [{ x: 716.0, y: 335.3 }, { x: 793.1, y: 354.6 }, { x: 774.9, y: 353.2 }] },
    ],
  },
  zones: {
    id: 'zones',
    name: 'Zones',
    description: 'Four sculpted rock islands splitting two elevated grass zones.',
    grassZones: [
      [{ x: 340.6, y: 6.1 }, { x: 324.2, y: 0.0 }, { x: 172.1, y: 0.0 }, { x: 133.9, y: 15.2 }, { x: 114.4, y: 26.9 }, { x: 91.9, y: 46.0 }, { x: 69.5, y: 71.2 }, { x: 50.5, y: 100.8 }, { x: 38.2, y: 133.4 }, { x: 35.9, y: 167.2 }, { x: 46.6, y: 200.9 }, { x: 73.9, y: 232.8 }, { x: 114.2, y: 254.1 }, { x: 160.3, y: 259.2 }, { x: 209.0, y: 251.5 }, { x: 257.2, y: 234.5 }, { x: 301.9, y: 211.7 }, { x: 340.1, y: 186.4 }, { x: 368.6, y: 162.1 }, { x: 395.1, y: 128.0 }, { x: 430.6, y: 98.8 }, { x: 434.2, y: 88.1 }, { x: 428.8, y: 74.1 }, { x: 411.7, y: 55.3 }, { x: 380.0, y: 29.9 }],
      [{ x: 958.2, y: 378.0 }, { x: 923.2, y: 364.7 }, { x: 891.5, y: 359.7 }, { x: 862.8, y: 361.2 }, { x: 837.0, y: 367.2 }, { x: 775.5, y: 393.9 }, { x: 748.0, y: 411.8 }, { x: 740.5, y: 423.8 }, { x: 738.6, y: 438.3 }, { x: 743.4, y: 455.7 }, { x: 756.0, y: 476.4 }, { x: 777.3, y: 500.7 }, { x: 808.6, y: 529.1 }, { x: 847.1, y: 554.0 }, { x: 888.4, y: 568.5 }, { x: 930.2, y: 574.3 }, { x: 970.7, y: 572.6 }, { x: 1007.7, y: 565.1 }, { x: 1039.0, y: 553.2 }, { x: 1062.7, y: 538.5 }, { x: 1076.7, y: 522.2 }, { x: 1088.6, y: 495.7 }, { x: 1089.3, y: 485.2 }, { x: 1085.0, y: 474.5 }, { x: 1074.7, y: 462.3 }, { x: 1031.5, y: 427.2 }],
    ],
    visualObstacles: [
      {
        style: 'rock',
        isInterior: false,
        points: [{ x: 1286.0, y: -6.0 }, { x: -6.0, y: -6.0 }, { x: -6.0, y: 726.0 }, { x: 1286.0, y: 726.0 }],
        holes: [[{ x: 815.6, y: 25.4 }, { x: 965.2, y: 28.0 }, { x: 1106.3, y: 33.5 }, { x: 1128.1, y: 33.1 }, { x: 1169.7, y: 34.8 }, { x: 1232.7, y: 76.5 }, { x: 1251.4, y: 419.1 }, { x: 1254.0, y: 507.1 }, { x: 1253.5, y: 580.2 }, { x: 1250.8, y: 602.7 }, { x: 1237.6, y: 674.3 }, { x: 1046.6, y: 688.5 }, { x: 668.9, y: 694.8 }, { x: 55.1, y: 689.6 }, { x: 36.1, y: 685.7 }, { x: 34.9, y: 659.5 }, { x: 34.9, y: 567.6 }, { x: 29.5, y: 382.7 }, { x: 29.1, y: 171.8 }, { x: 28.1, y: 128.1 }, { x: 26.1, y: 93.1 }, { x: 27.6, y: 63.7 }, { x: 29.4, y: 50.6 }, { x: 51.8, y: 29.2 }, { x: 258.4, y: 26.6 }, { x: 416.6, y: 25.9 }, { x: 534.0, y: 28.7 }, { x: 599.5, y: 28.1 }, { x: 707.2, y: 25.2 }]],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 527.0, y: 344.6 }, { x: 452.5, y: 326.9 }, { x: 302.5, y: 302.1 }, { x: 205.3, y: 348.3 }, { x: 162.3, y: 372.3 }, { x: 116.2, y: 401.9 }, { x: 141.6, y: 410.4 }, { x: 188.9, y: 421.9 }, { x: 331.9, y: 444.1 }, { x: 414.6, y: 408.7 }, { x: 459.4, y: 387.2 }, { x: 503.3, y: 361.2 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 715.5, y: 180.2 }, { x: 695.9, y: 157.3 }, { x: 675.7, y: 139.7 }, { x: 631.2, y: 113.4 }, { x: 612.3, y: 141.7 }, { x: 598.7, y: 167.2 }, { x: 577.6, y: 224.7 }, { x: 585.1, y: 275.7 }, { x: 589.6, y: 284.1 }, { x: 598.1, y: 288.9 }, { x: 612.2, y: 290.0 }, { x: 634.0, y: 288.0 }, { x: 664.8, y: 283.2 }, { x: 678.9, y: 272.2 }, { x: 690.0, y: 261.4 }, { x: 704.5, y: 239.2 }, { x: 711.7, y: 213.2 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 734.3, y: 454.9 }, { x: 720.8, y: 427.1 }, { x: 703.6, y: 407.8 }, { x: 683.6, y: 396.0 }, { x: 661.7, y: 390.9 }, { x: 639.4, y: 391.8 }, { x: 617.7, y: 397.9 }, { x: 597.6, y: 408.4 }, { x: 580.3, y: 422.4 }, { x: 556.5, y: 451.1 }, { x: 550.0, y: 464.5 }, { x: 546.7, y: 478.0 }, { x: 546.9, y: 492.5 }, { x: 550.4, y: 508.4 }, { x: 567.4, y: 547.8 }, { x: 588.5, y: 583.7 }, { x: 598.4, y: 595.0 }, { x: 608.7, y: 602.7 }, { x: 620.5, y: 607.0 }, { x: 634.0, y: 608.4 }, { x: 670.1, y: 604.4 }, { x: 690.7, y: 598.4 }, { x: 708.7, y: 588.6 }, { x: 723.6, y: 574.9 }, { x: 734.9, y: 557.7 }, { x: 742.1, y: 537.0 }, { x: 744.8, y: 512.8 }, { x: 742.2, y: 485.3 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 930.4, y: 257.7 }, { x: 859.7, y: 289.7 }, { x: 817.4, y: 311.2 }, { x: 781.5, y: 334.7 }, { x: 766.7, y: 347.7 }, { x: 1117.2, y: 342.3 }, { x: 1103.9, y: 304.6 }, { x: 1080.5, y: 262.7 }, { x: 1046.6, y: 255.3 }, { x: 1009.4, y: 251.7 }, { x: 970.3, y: 252.4 }],
      },
    ],
    spawns: [
      { x: 616, y: 76, angle: 1.486 },
      { x: 1196, y: 636, angle: -2.681 },
      { x: 76, y: 656, angle: -0.483 },
      { x: 636, y: 656, angle: -1.557 },
      { x: 76, y: 96, angle: 0.438 },
      { x: 1156, y: 96, angle: 2.669 },
    ],
    obstacles: [
      { id: 'zones_cliff_0', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1254.0, y: 507.1 }, { x: 1251.4, y: 419.1 }, { x: 1286.0, y: -6.0 }] },
      { id: 'zones_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1251.4, y: 419.1 }, { x: 1232.7, y: 76.5 }] },
      { id: 'zones_cliff_2', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1232.7, y: 76.5 }, { x: 1169.7, y: 34.8 }] },
      { id: 'zones_cliff_3', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1169.7, y: 34.8 }, { x: 1128.1, y: 33.1 }] },
      { id: 'zones_cliff_4', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1128.1, y: 33.1 }, { x: 965.2, y: 28.0 }, { x: -6.0, y: -6.0 }] },
      { id: 'zones_cliff_5', kind: 'poly', style: 'rock', points: [{ x: 1128.1, y: 33.1 }, { x: 1106.3, y: 33.5 }, { x: 965.2, y: 28.0 }] },
      { id: 'zones_cliff_6', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 965.2, y: 28.0 }, { x: 815.6, y: 25.4 }] },
      { id: 'zones_cliff_7', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 815.6, y: 25.4 }, { x: 707.2, y: 25.2 }] },
      { id: 'zones_cliff_8', kind: 'poly', style: 'rock', points: [{ x: 707.2, y: 25.2 }, { x: 599.5, y: 28.1 }, { x: 534.0, y: 28.7 }, { x: 416.6, y: 25.9 }, { x: -6.0, y: -6.0 }] },
      { id: 'zones_cliff_9', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 416.6, y: 25.9 }, { x: 258.4, y: 26.6 }] },
      { id: 'zones_cliff_10', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 258.4, y: 26.6 }, { x: 51.8, y: 29.2 }] },
      { id: 'zones_cliff_11', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 51.8, y: 29.2 }, { x: 29.4, y: 50.6 }] },
      { id: 'zones_cliff_12', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 29.4, y: 50.6 }, { x: 27.6, y: 63.7 }] },
      { id: 'zones_cliff_13', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 27.6, y: 63.7 }, { x: 26.1, y: 93.1 }] },
      { id: 'zones_cliff_14', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 26.1, y: 93.1 }, { x: 28.1, y: 128.1 }, { x: 29.1, y: 171.8 }, { x: 29.5, y: 382.7 }, { x: -6.0, y: 726.0 }] },
      { id: 'zones_cliff_15', kind: 'poly', style: 'rock', points: [{ x: 29.5, y: 382.7 }, { x: 34.9, y: 567.6 }, { x: 34.9, y: 659.5 }, { x: -6.0, y: 726.0 }] },
      { id: 'zones_cliff_16', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 34.9, y: 659.5 }, { x: 36.1, y: 685.7 }] },
      { id: 'zones_cliff_17', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 36.1, y: 685.7 }, { x: 55.1, y: 689.6 }] },
      { id: 'zones_cliff_18', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 55.1, y: 689.6 }, { x: 668.9, y: 694.8 }, { x: 1286.0, y: 726.0 }] },
      { id: 'zones_cliff_19', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 668.9, y: 694.8 }, { x: 1046.6, y: 688.5 }] },
      { id: 'zones_cliff_20', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1046.6, y: 688.5 }, { x: 1237.6, y: 674.3 }] },
      { id: 'zones_cliff_21', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1237.6, y: 674.3 }, { x: 1250.8, y: 602.7 }] },
      { id: 'zones_cliff_22', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1250.8, y: 602.7 }, { x: 1253.5, y: 580.2 }] },
      { id: 'zones_cliff_23', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1253.5, y: 580.2 }, { x: 1254.0, y: 507.1 }] },
      { id: 'zones_obs_0', kind: 'poly', style: 'rock', points: [{ x: 503.3, y: 361.2 }, { x: 459.4, y: 387.2 }, { x: 414.6, y: 408.7 }, { x: 331.9, y: 444.1 }, { x: 188.9, y: 421.9 }, { x: 141.6, y: 410.4 }, { x: 116.2, y: 401.9 }, { x: 162.3, y: 372.3 }, { x: 205.3, y: 348.3 }, { x: 302.5, y: 302.1 }, { x: 452.5, y: 326.9 }, { x: 527.0, y: 344.6 }] },
      { id: 'zones_obs_1', kind: 'poly', style: 'rock', points: [{ x: 711.7, y: 213.2 }, { x: 704.5, y: 239.2 }, { x: 690.0, y: 261.4 }, { x: 678.9, y: 272.2 }, { x: 664.8, y: 283.2 }, { x: 634.0, y: 288.0 }, { x: 612.2, y: 290.0 }, { x: 598.1, y: 288.9 }, { x: 589.6, y: 284.1 }, { x: 585.1, y: 275.7 }, { x: 577.6, y: 224.7 }, { x: 598.7, y: 167.2 }, { x: 612.3, y: 141.7 }, { x: 631.2, y: 113.4 }, { x: 675.7, y: 139.7 }, { x: 695.9, y: 157.3 }, { x: 715.5, y: 180.2 }] },
      { id: 'zones_obs_2', kind: 'poly', style: 'rock', points: [{ x: 742.2, y: 485.3 }, { x: 744.8, y: 512.8 }, { x: 742.1, y: 537.0 }, { x: 734.9, y: 557.7 }, { x: 723.6, y: 574.9 }, { x: 708.7, y: 588.6 }, { x: 690.7, y: 598.4 }, { x: 670.1, y: 604.4 }, { x: 634.0, y: 608.4 }, { x: 620.5, y: 607.0 }, { x: 608.7, y: 602.7 }, { x: 598.4, y: 595.0 }, { x: 588.5, y: 583.7 }, { x: 567.4, y: 547.8 }, { x: 550.4, y: 508.4 }, { x: 546.9, y: 492.5 }, { x: 546.7, y: 478.0 }, { x: 550.0, y: 464.5 }, { x: 556.5, y: 451.1 }, { x: 580.3, y: 422.4 }, { x: 597.6, y: 408.4 }, { x: 617.7, y: 397.9 }, { x: 639.4, y: 391.8 }, { x: 661.7, y: 390.9 }, { x: 683.6, y: 396.0 }, { x: 703.6, y: 407.8 }, { x: 720.8, y: 427.1 }, { x: 734.3, y: 454.9 }] },
      { id: 'zones_obs_3', kind: 'poly', style: 'rock', points: [{ x: 970.3, y: 252.4 }, { x: 1009.4, y: 251.7 }, { x: 1046.6, y: 255.3 }, { x: 1080.5, y: 262.7 }, { x: 1103.9, y: 304.6 }, { x: 1117.2, y: 342.3 }, { x: 766.7, y: 347.7 }, { x: 781.5, y: 334.7 }, { x: 817.4, y: 311.2 }, { x: 859.7, y: 289.7 }, { x: 930.4, y: 257.7 }] },
    ],
  },
  edgy: {
    id: 'edgy',
    name: 'Edgy',
    description: 'Sharp angled triangular rock wedges for high-velocity bank shots.',
    grassZones: [
      [{ x: 371.6, y: 338.2 }, { x: 332.5, y: 324.6 }, { x: 295.6, y: 318.7 }, { x: 261.2, y: 318.9 }, { x: 201.8, y: 330.7 }, { x: 157.9, y: 347.1 }, { x: 137.8, y: 358.3 }, { x: 114.5, y: 376.8 }, { x: 91.3, y: 401.1 }, { x: 71.7, y: 429.7 }, { x: 59.0, y: 461.1 }, { x: 56.5, y: 493.8 }, { x: 67.7, y: 526.3 }, { x: 95.8, y: 557.1 }, { x: 137.6, y: 577.7 }, { x: 185.2, y: 582.5 }, { x: 235.5, y: 575.1 }, { x: 285.4, y: 558.7 }, { x: 331.6, y: 536.7 }, { x: 371.0, y: 512.3 }, { x: 400.6, y: 488.9 }, { x: 427.9, y: 455.9 }, { x: 464.7, y: 427.7 }, { x: 468.4, y: 417.3 }, { x: 462.8, y: 403.9 }, { x: 445.1, y: 385.7 }, { x: 412.3, y: 361.2 }],
      [{ x: 792.7, y: 0.4 }, { x: 785.0, y: 11.9 }, { x: 783.0, y: 26.0 }, { x: 788.0, y: 42.8 }, { x: 801.0, y: 62.7 }, { x: 823.1, y: 86.2 }, { x: 855.4, y: 113.6 }, { x: 893.6, y: 135.8 }, { x: 932.0, y: 145.1 }, { x: 969.2, y: 143.9 }, { x: 1004.2, y: 134.6 }, { x: 1035.4, y: 119.6 }, { x: 1061.8, y: 101.4 }, { x: 1082.1, y: 82.3 }, { x: 1104.2, y: 52.5 }, { x: 1122.3, y: 39.9 }, { x: 1063.9, y: 0.0 }],
    ],
    visualObstacles: [
      {
        style: 'rock',
        isInterior: false,
        points: [{ x: 1286.0, y: -6.0 }, { x: -6.0, y: -6.0 }, { x: -6.0, y: 726.0 }, { x: 1286.0, y: 726.0 }],
        holes: [[{ x: 678.6, y: 25.0 }, { x: 1178.7, y: 35.5 }, { x: 1201.9, y: 35.0 }, { x: 1219.6, y: 35.5 }, { x: 1235.0, y: 39.6 }, { x: 1236.2, y: 65.4 }, { x: 1240.0, y: 311.1 }, { x: 1251.9, y: 484.7 }, { x: 1254.0, y: 545.0 }, { x: 1252.8, y: 576.0 }, { x: 1250.7, y: 591.9 }, { x: 1235.7, y: 668.5 }, { x: 1013.2, y: 687.6 }, { x: 709.6, y: 694.8 }, { x: 90.9, y: 689.8 }, { x: 41.3, y: 687.3 }, { x: 39.1, y: 669.5 }, { x: 41.7, y: 582.8 }, { x: 44.4, y: 403.9 }, { x: 40.8, y: 359.6 }, { x: 25.0, y: 215.4 }, { x: 25.0, y: 122.2 }, { x: 26.7, y: 103.0 }, { x: 28.4, y: 93.8 }, { x: 284.6, y: 30.0 }, { x: 533.2, y: 25.0 }]],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 525.4, y: 255.5 }, { x: 479.7, y: 157.5 }, { x: 456.2, y: 112.6 }, { x: 326.7, y: 233.6 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 581.9, y: 607.7 }, { x: 590.9, y: 537.9 }, { x: 615.0, y: 420.2 }, { x: 302.8, y: 586.9 }, { x: 408.6, y: 596.2 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 393.8, y: 439.4 }, { x: 371.1, y: 408.8 }, { x: 249.2, y: 278.4 }, { x: 222.1, y: 382.9 }, { x: 215.2, y: 419.4 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 796.8, y: 286.5 }, { x: 794.0, y: 271.2 }, { x: 779.2, y: 232.8 }, { x: 717.1, y: 112.0 }, { x: 608.1, y: 282.6 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 1029.6, y: 594.7 }, { x: 1048.1, y: 539.8 }, { x: 1083.6, y: 447.9 }, { x: 779.1, y: 567.1 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 1111.8, y: 356.3 }, { x: 947.3, y: 282.5 }, { x: 876.4, y: 337.1 }, { x: 786.7, y: 400.2 }],
      },
    ],
    spawns: [
      { x: 636, y: 76, angle: 1.557 },
      { x: 76, y: 656, angle: -0.483 },
      { x: 1196, y: 636, angle: -2.681 },
      { x: 1196, y: 76, angle: 2.669 },
      { x: 636, y: 636, angle: -1.556 },
      { x: 96, y: 116, angle: 0.422 },
    ],
    obstacles: [
      { id: 'edgy_cliff_0', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1254.0, y: 545.0 }, { x: 1251.9, y: 484.7 }, { x: 1286.0, y: -6.0 }] },
      { id: 'edgy_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 1251.9, y: 484.7 }, { x: 1240.0, y: 311.1 }, { x: 1236.2, y: 65.4 }, { x: 1286.0, y: -6.0 }] },
      { id: 'edgy_cliff_2', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1236.2, y: 65.4 }, { x: 1235.0, y: 39.6 }] },
      { id: 'edgy_cliff_3', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1235.0, y: 39.6 }, { x: 1219.6, y: 35.5 }] },
      { id: 'edgy_cliff_4', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1219.6, y: 35.5 }, { x: -6.0, y: -6.0 }] },
      { id: 'edgy_cliff_5', kind: 'poly', style: 'rock', points: [{ x: 1201.9, y: 35.0 }, { x: 1178.7, y: 35.5 }, { x: 678.6, y: 25.0 }, { x: -6.0, y: -6.0 }] },
      { id: 'edgy_cliff_6', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 678.6, y: 25.0 }, { x: 533.2, y: 25.0 }] },
      { id: 'edgy_cliff_7', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 533.2, y: 25.0 }, { x: 284.6, y: 30.0 }] },
      { id: 'edgy_cliff_8', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 284.6, y: 30.0 }, { x: 28.4, y: 93.8 }] },
      { id: 'edgy_cliff_9', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 28.4, y: 93.8 }, { x: 26.7, y: 103.0 }] },
      { id: 'edgy_cliff_10', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 26.7, y: 103.0 }, { x: 25.0, y: 122.2 }] },
      { id: 'edgy_cliff_11', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 25.0, y: 122.2 }, { x: 25.0, y: 215.4 }, { x: -6.0, y: 726.0 }] },
      { id: 'edgy_cliff_12', kind: 'poly', style: 'rock', points: [{ x: 25.0, y: 215.4 }, { x: 40.8, y: 359.6 }, { x: 44.4, y: 403.9 }, { x: 41.7, y: 582.8 }, { x: 39.1, y: 669.5 }, { x: -6.0, y: 726.0 }] },
      { id: 'edgy_cliff_13', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 39.1, y: 669.5 }, { x: 41.3, y: 687.3 }] },
      { id: 'edgy_cliff_14', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 41.3, y: 687.3 }, { x: 90.9, y: 689.8 }] },
      { id: 'edgy_cliff_15', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 90.9, y: 689.8 }, { x: 709.6, y: 694.8 }, { x: 1286.0, y: 726.0 }] },
      { id: 'edgy_cliff_16', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 709.6, y: 694.8 }, { x: 1013.2, y: 687.6 }] },
      { id: 'edgy_cliff_17', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1013.2, y: 687.6 }, { x: 1235.7, y: 668.5 }] },
      { id: 'edgy_cliff_18', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1235.7, y: 668.5 }, { x: 1250.7, y: 591.9 }] },
      { id: 'edgy_cliff_19', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1250.7, y: 591.9 }, { x: 1252.8, y: 576.0 }] },
      { id: 'edgy_cliff_20', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1252.8, y: 576.0 }, { x: 1254.0, y: 545.0 }] },
      { id: 'edgy_obs_0', kind: 'poly', style: 'rock', points: [{ x: 326.7, y: 233.6 }, { x: 456.2, y: 112.6 }, { x: 479.7, y: 157.5 }, { x: 525.4, y: 255.5 }] },
      { id: 'edgy_obs_1', kind: 'poly', style: 'rock', points: [{ x: 408.6, y: 596.2 }, { x: 302.8, y: 586.9 }, { x: 590.9, y: 537.9 }, { x: 581.9, y: 607.7 }] },
      { id: 'edgy_obs_2', kind: 'poly', style: 'rock', points: [{ x: 302.8, y: 586.9 }, { x: 615.0, y: 420.2 }, { x: 590.9, y: 537.9 }] },
      { id: 'edgy_obs_3', kind: 'poly', style: 'rock', points: [{ x: 215.2, y: 419.4 }, { x: 222.1, y: 382.9 }, { x: 249.2, y: 278.4 }, { x: 371.1, y: 408.8 }, { x: 393.8, y: 439.4 }] },
      { id: 'edgy_obs_4', kind: 'poly', style: 'rock', points: [{ x: 608.1, y: 282.6 }, { x: 717.1, y: 112.0 }, { x: 779.2, y: 232.8 }, { x: 794.0, y: 271.2 }, { x: 796.8, y: 286.5 }] },
      { id: 'edgy_obs_5', kind: 'poly', style: 'rock', points: [{ x: 779.1, y: 567.1 }, { x: 1083.6, y: 447.9 }, { x: 1048.1, y: 539.8 }] },
      { id: 'edgy_obs_6', kind: 'poly', style: 'rock', points: [{ x: 779.1, y: 567.1 }, { x: 1048.1, y: 539.8 }, { x: 1029.6, y: 594.7 }] },
      { id: 'edgy_obs_7', kind: 'poly', style: 'rock', points: [{ x: 1111.8, y: 356.3 }, { x: 786.7, y: 400.2 }, { x: 876.4, y: 337.1 }] },
      { id: 'edgy_obs_8', kind: 'poly', style: 'rock', points: [{ x: 876.4, y: 337.1 }, { x: 947.3, y: 282.5 }, { x: 1111.8, y: 356.3 }] },
    ],
  },
  octagon: buildPolygonTankMap({
    id: 'octagon',
    name: 'Octagon',
    description: 'Chamfered octagonal arena with angled inner deflection bumpers.',
    theme: 'desert',
    spawns: [
      { x: 516, y: 616, angle: -1.120 },
      { x: 1216, y: 256, angle: 2.963 },
      { x: 276, y: 56, angle: 0.696 },
      { x: 776, y: 56, angle: 1.991 },
      { x: 976, y: 656, angle: -2.419 },
      { x: 76, y: 476, angle: -0.203 },
    ],
    staticPolygons: [
      ...makeCornerWedges(220),
      makeOrientedRect(410, 225, 155, 26, -45),
      makeOrientedRect(870, 225, 155, 26, 45),
      makeOrientedRect(410, 495, 155, 26, 45),
      makeOrientedRect(870, 495, 155, 26, -45),
    ],
  }),
  prism_pillars: buildPolygonTankMap({
    id: 'prism_pillars',
    name: 'Prism Pillars',
    description: 'Twin diamond monoliths flanked by six angled prism deflectors.',
    theme: 'desert',
    spawns: [
      { x: 696, y: 76, angle: 1.765 },
      { x: 56, y: 536, angle: -0.293 },
      { x: 1096, y: 656, angle: -2.566 },
      { x: 576, y: 596, angle: -1.306 },
      { x: 1196, y: 156, angle: 2.790 },
      { x: 196, y: 56, angle: 0.600 },
    ],
    staticPolygons: [
      ...makeCornerWedges(140),
      makeDiamond(490, 360, 46, 86),
      makeDiamond(790, 360, 46, 86),
      makeTriangle(350, 185, 50, 25),
      makeTriangle(350, 535, 50, -25),
      makeTriangle(930, 185, 50, 155),
      makeTriangle(930, 535, 50, -155),
      makeTriangle(255, 360, 46, 0),
      makeTriangle(1025, 360, 46, 180),
    ],
  }),
  prism_ring: buildPolygonTankMap({
    id: 'prism_ring',
    name: 'Prism Ring',
    description: 'Open central clearing ringed by ten angled ricochet triangles.',
    theme: 'desert',
    spawns: [
      { x: 636, y: 56, angle: 1.558 },
      { x: 200, y: 620, angle: -0.469 },
      { x: 1080, y: 620, angle: -2.667 },
      { x: 200, y: 100, angle: 0.480 },
      { x: 1080, y: 120, angle: 2.656 },
      { x: 636, y: 636, angle: -1.556 },
    ],
    staticPolygons: Array.from({ length: 10 }, (_, i) => {
      const theta = (i * Math.PI * 2) / 10;
      const cx = 640 + Math.cos(theta) * 375;
      const cy = 360 + Math.sin(theta) * 205;
      const rotDeg = (theta * 180) / Math.PI + 180 + (i % 2 === 0 ? 15 : -15);
      return makeTriangle(cx, cy, 42, rotDeg);
    }),
  }),
  x_cutter: buildPolygonTankMap({
    id: 'x_cutter',
    name: 'X-Cutter',
    description: 'Four inward-pointing chevrons carving a high-speed X-shaped channel.',
    theme: 'desert',
    spawns: [
      { x: 636, y: 56, angle: 1.558 },
      { x: 56, y: 656, angle: -0.469 },
      { x: 1216, y: 656, angle: -2.667 },
      { x: 56, y: 56, angle: 0.480 },
      { x: 1216, y: 56, angle: 2.656 },
      { x: 636, y: 636, angle: -1.556 },
    ],
    staticPolygons: [
      ...makeChevronPair(640, 272, 90, 150, 38),
      ...makeChevronPair(640, 448, -90, 150, 38),
      ...makeChevronPair(552, 360, 0, 150, 38),
      ...makeChevronPair(728, 360, 180, 150, 38),
    ],
  }),
  corner_chutes: buildPolygonTankMap({
    id: 'corner_chutes',
    name: 'Corner Chutes',
    description: 'Corner wedge chutes surrounding a continuously spinning center X-spinner.',
    theme: 'desert',
    spawns: [
      { x: 636, y: 56, angle: 1.558 },
      { x: 200, y: 620, angle: -0.469 },
      { x: 1080, y: 620, angle: -2.667 },
      { x: 200, y: 100, angle: 0.480 },
      { x: 1080, y: 120, angle: 2.656 },
      { x: 636, y: 636, angle: -1.556 },
    ],
    staticPolygons: [...makeCornerWedges(160)],
    rotators: [
      {
        id: 'center_spinner_x',
        pivot: { x: 640, y: 360 },
        angularSpeed: 0.9,
        initialAngle: Math.PI / 4,
        localPolygons: [
          makeOrientedRect(0, 0, 275, 34, 0),
          makeOrientedRect(0, 0, 275, 34, 90),
        ],
      },
    ],
  }),
  slant_alley: buildPolygonTankMap({
    id: 'slant_alley',
    name: 'Slant Alley',
    description: 'Diagonal slate maze with cycling shortcut gates that telegraph and open.',
    theme: 'slate',
    spawns: [
      { x: 95, y: 95, angle: Math.PI / 4 },
      { x: 1185, y: 95, angle: (3 * Math.PI) / 4 },
      { x: 95, y: 625, angle: -Math.PI / 4 },
      { x: 1185, y: 625, angle: (-3 * Math.PI) / 4 },
      { x: 700, y: 80, angle: Math.PI / 2 },
      { x: 640, y: 640, angle: -Math.PI / 2 },
    ],
    staticPolygons: slantAlleyData.staticPolygons,
    shortcutGates: slantAlleyData.shortcutGates,
    shortcutConfig: {
      concurrentOpen: 2,
      openingTelegraphMs: 700,
      openDurationMs: 4500,
      closingWarningMs: 1300,
      cooldownBetweenCyclesMs: 2200,
    },
  }),
  hourglass: buildPolygonTankMap({
    id: 'hourglass',
    name: 'Hourglass',
    description: 'Opposing slate wedges pinching the arena into a tense central choke.',
    theme: 'slate',
    spawns: [
      { x: 536, y: 116, angle: 1.168 },
      { x: 1216, y: 656, angle: -2.667 },
      { x: 56, y: 656, angle: -0.469 },
      { x: 1136, y: 56, angle: 2.592 },
      { x: 736, y: 576, angle: -1.989 },
      { x: 56, y: 56, angle: 0.480 },
    ],
    staticPolygons: [
      ensureClockwise([
        { x: 520, y: TANK_ARENA_BORDER_T },
        { x: 760, y: TANK_ARENA_BORDER_T },
        { x: 640, y: 215 },
      ]),
      ensureClockwise([
        { x: 640, y: 505 },
        { x: 760, y: TANK_ARENA_BORDER_H - TANK_ARENA_BORDER_T },
        { x: 520, y: TANK_ARENA_BORDER_H - TANK_ARENA_BORDER_T },
      ]),
      ensureClockwise([
        { x: TANK_ARENA_BORDER_T, y: 245 },
        { x: 170, y: 360 },
        { x: TANK_ARENA_BORDER_T, y: 475 },
      ]),
      ensureClockwise([
        { x: TANK_ARENA_BORDER_W - TANK_ARENA_BORDER_T, y: 245 },
        { x: TANK_ARENA_BORDER_W - TANK_ARENA_BORDER_T, y: 475 },
        { x: 1110, y: 360 },
      ]),
      ensureClockwise([
        { x: 285, y: 225 },
        { x: 495, y: 360 },
        { x: 285, y: 495 },
      ]),
      ensureClockwise([
        { x: 995, y: 225 },
        { x: 995, y: 495 },
        { x: 785, y: 360 },
      ]),
    ],
  }),
};

export interface TrackSample {
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
}

export interface RaceTrackDef {
  id: RaceTrackId;
  name: string;
  description: string;
  roadHalfWidth: number;
  barrierOffset: number;
  samples: ReadonlyArray<TrackSample>;
  checkpointIndices: ReadonlyArray<number>;
}

function catmullRomPoint(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  t: number
): { x: number; y: number } {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

function buildClosedTrackSamples(
  controlPoints: ReadonlyArray<{ x: number; y: number }>,
  totalSamples = 96
): TrackSample[] {
  const n = controlPoints.length;
  const denseCount = n * 24;
  const dense: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < n; i++) {
    const p0 = controlPoints[(i - 1 + n) % n];
    const p1 = controlPoints[i];
    const p2 = controlPoints[(i + 1) % n];
    const p3 = controlPoints[(i + 2) % n];
    const segSteps = 24;
    for (let s = 0; s < segSteps; s++) {
      dense.push(catmullRomPoint(p0, p1, p2, p3, s / segSteps));
    }
  }

  const cumLen = new Float64Array(denseCount + 1);
  for (let i = 0; i < denseCount; i++) {
    const a = dense[i];
    const b = dense[(i + 1) % denseCount];
    cumLen[i + 1] = cumLen[i] + Math.hypot(b.x - a.x, b.y - a.y);
  }
  const totalLength = cumLen[denseCount];

  const points: Array<{ x: number; y: number }> = [];
  let cursor = 0;
  for (let i = 0; i < totalSamples; i++) {
    const targetDist = (i / totalSamples) * totalLength;
    while (cursor < denseCount - 1 && cumLen[cursor + 1] < targetDist) {
      cursor += 1;
    }
    const segStart = cumLen[cursor];
    const segEnd = cumLen[cursor + 1];
    const segFrac = segEnd > segStart ? (targetDist - segStart) / (segEnd - segStart) : 0;
    const a = dense[cursor];
    const b = dense[(cursor + 1) % denseCount];
    points.push({
      x: a.x + (b.x - a.x) * segFrac,
      y: a.y + (b.y - a.y) * segFrac,
    });
  }

  return points.map((pt, idx) => {
    const prev = points[(idx - 1 + totalSamples) % totalSamples];
    const next = points[(idx + 1) % totalSamples];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    return {
      x: pt.x,
      y: pt.y,
      tx,
      ty,
      nx: -ty,
      ny: tx,
    };
  });
}

function makeTrack(
  id: RaceTrackId,
  name: string,
  description: string,
  controlPoints: ReadonlyArray<{ x: number; y: number }>,
  roadHalfWidth: number
): RaceTrackDef {
  const totalSamples = 96;
  const samples = buildClosedTrackSamples(controlPoints, totalSamples);
  const checkpointIndices = [16, 32, 48, 64, 80, 0];
  return {
    id,
    name,
    description,
    roadHalfWidth,
    barrierOffset: roadHalfWidth + 14,
    samples,
    checkpointIndices,
  };
}

export const RACE_TRACKS:Record<RaceTrackId, RaceTrackDef> = {
  speedway: makeTrack(
    'speedway',
    'Coastal Bend',
    'Sweeping outer curves with a flowing south chicane.',
    [{ x: 295.0, y: 422.0 }, { x: 316.0, y: 300.0 }, { x: 355.4, y: 198.2 }, { x: 462.7, y: 165.0 }, { x: 577.0, y: 160.8 }, { x: 691.2, y: 168.7 }, { x: 803.5, y: 189.8 }, { x: 902.7, y: 244.0 }, { x: 951.1, y: 344.6 }, { x: 940.4, y: 457.7 }, { x: 875.5, y: 542.8 }, { x: 764.4, y: 530.1 }, { x: 659.3, y: 485.1 }, { x: 554.8, y: 452.0 }, { x: 456.0, y: 528.0 }, { x: 326.0, y: 530.0 }],
    54
  ),
  canyon_hairpin: makeTrack(
    'canyon_hairpin',
    'Classic Oval',
    'High-speed arcade speedway loop built for slipstreaming.',
    [{ x: 328.9, y: 401.1 }, { x: 331.5, y: 289.3 }, { x: 376.4, y: 189.7 }, { x: 479.0, y: 148.6 }, { x: 590.5, y: 139.1 }, { x: 702.4, y: 142.8 }, { x: 813.9, y: 152.4 }, { x: 909.8, y: 202.2 }, { x: 926.9, y: 311.8 }, { x: 920.4, y: 423.6 }, { x: 882.4, y: 523.6 }, { x: 775.4, y: 554.7 }, { x: 664.5, y: 570.1 }, { x: 552.7, y: 575.0 }, { x: 441.0, y: 568.2 }, { x: 352.0, y: 509.5 }],
    58
  ),
  technical_gp: makeTrack(
    'technical_gp',
    'Twin Switchback',
    'Technical back-to-back hairpins demanding crisp drift control.',
    [{ x: 684.3, y: 590.8 }, { x: 552.0, y: 598.0 }, { x: 400.0, y: 608.0 }, { x: 280.0, y: 534.0 }, { x: 356.0, y: 444.0 }, { x: 510.0, y: 392.0 }, { x: 520.0, y: 274.0 }, { x: 354.0, y: 230.0 }, { x: 374.0, y: 120.0 }, { x: 532.0, y: 120.0 }, { x: 686.1, y: 134.5 }, { x: 806.3, y: 159.4 }, { x: 851.3, y: 264.2 }, { x: 860.0, y: 382.2 }, { x: 901.2, y: 494.8 }, { x: 804.0, y: 562.6 }],
    50
  ),
  serpent_circuit: makeTrack(
    'serpent_circuit',
    'Serpent Championship',
    'Extended undulating Grand Prix circuit with multi-apex bends.',
    [{ x: 881.4, y: 312.8 }, { x: 916.0, y: 406.0 }, { x: 1020.0, y: 472.0 }, { x: 1018.0, y: 584.0 }, { x: 900.0, y: 596.0 }, { x: 798.0, y: 516.0 }, { x: 729.1, y: 435.0 }, { x: 624.8, y: 476.9 }, { x: 522.4, y: 530.7 }, { x: 409.6, y: 518.1 }, { x: 390.7, y: 407.2 }, { x: 336.0, y: 304.0 }, { x: 244.0, y: 214.0 }, { x: 332.0, y: 134.0 }, { x: 445.2, y: 148.8 }, { x: 561.5, y: 157.5 }, { x: 629.5, y: 238.9 }, { x: 711.4, y: 255.6 }, { x: 782.8, y: 164.3 }, { x: 862.6, y: 197.5 }],
    42
  ),
};

export function distanceToTrackCenterline(
  track: RaceTrackDef,
  px: number,
  py: number
): number {
  let minSq = Infinity;
  const pts = track.samples;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abLenSq = abx * abx + aby * aby || 1;
    const t = Math.max(0, Math.min(1, ((px - a.x) * abx + (py - a.y) * aby) / abLenSq));
    const cx = a.x + abx * t;
    const cy = a.y + aby * t;
    const dx = px - cx;
    const dy = py - cy;
    const dSq = dx * dx + dy * dy;
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}
