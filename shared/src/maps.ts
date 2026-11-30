import { ARENA_HEIGHT, ARENA_WIDTH, type RaceTrackId, type TankMapId } from './constants.js';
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

export interface TankMapDef {
  id: TankMapId;
  name: string;
  description: string;
  spawns: ReadonlyArray<{ x: number; y: number; angle: number }>;
  obstacles: ReadonlyArray<TankObstacleDef>;
  visualObstacles?: ReadonlyArray<TankVisualObstacle>;
  grassZones?: ReadonlyArray<ReadonlyArray<Vec2>>;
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
      { x: 213.9, y: 227.6, angle: 0.301 },
      { x: 996.8, y: 113.6, angle: 2.537 },
      { x: 1053.4, y: 434.2, angle: -2.964 },
      { x: 281.3, y: 553.9, angle: -0.496 },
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
        points: [{ x: 1286.0, y: 726.0 }, { x: 1286.0, y: -6.0 }, { x: -6.0, y: -6.0 }, { x: -6.0, y: 726.0 }],
        holes: [[{ x: 714.4, y: 26.3 }, { x: 1212.1, y: 29.2 }, { x: 1223.8, y: 32.8 }, { x: 1233.3, y: 40.6 }, { x: 1239.1, y: 51.3 }, { x: 1240.5, y: 63.4 }, { x: 1241.9, y: 45.7 }, { x: 1229.5, y: 206.7 }, { x: 1228.0, y: 362.4 }, { x: 1234.6, y: 510.6 }, { x: 1252.5, y: 698.0 }, { x: 1247.9, y: 658.9 }, { x: 1246.9, y: 671.2 }, { x: 1241.4, y: 682.3 }, { x: 1232.1, y: 690.4 }, { x: 1217.3, y: 694.7 }, { x: 1205.1, y: 692.8 }, { x: 1192.5, y: 686.9 }, { x: 1142.9, y: 678.2 }, { x: 977.7, y: 664.4 }, { x: 757.7, y: 655.2 }, { x: 523.0, y: 650.4 }, { x: 282.4, y: 649.9 }, { x: 141.3, y: 654.5 }, { x: 121.6, y: 676.9 }, { x: 113.3, y: 681.0 }, { x: 101.1, y: 682.4 }, { x: 89.3, y: 679.2 }, { x: 79.5, y: 671.8 }, { x: 73.3, y: 661.2 }, { x: 71.5, y: 649.0 }, { x: 69.2, y: 698.0 }, { x: 72.9, y: 579.6 }, { x: 75.6, y: 309.8 }, { x: 71.9, y: 261.3 }, { x: 63.5, y: 205.2 }, { x: 48.9, y: 137.0 }, { x: 32.3, y: 72.8 }, { x: 32.7, y: 60.4 }, { x: 39.9, y: 46.6 }, { x: 49.8, y: 39.0 }, { x: 61.9, y: 35.8 }]],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 674.1, y: 204.6 }, { x: 531.1, y: 206.6 }, { x: 432.0, y: 211.5 }, { x: 425.1, y: 290.1 }, { x: 424.3, y: 345.0 }, { x: 430.3, y: 403.2 }, { x: 436.9, y: 433.7 }, { x: 507.5, y: 437.5 }, { x: 672.8, y: 439.4 }, { x: 845.1, y: 444.2 }, { x: 852.1, y: 369.0 }, { x: 854.8, y: 314.5 }, { x: 850.7, y: 253.3 }, { x: 844.7, y: 219.3 }, { x: 839.4, y: 215.6 }, { x: 827.9, y: 212.5 }, { x: 790.1, y: 208.0 }],
      },
    ],
    spawns: [
      { x: 722.0, y: 151.7, angle: 1.946 },
      { x: 939.5, y: 364.0, angle: -3.128 },
      { x: 603.2, y: 494.3, angle: -1.303 },
      { x: 329.9, y: 363.7, angle: -0.012 },
    ],
    obstacles: [
      { id: 'big_block_cliff_0', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 32.3, y: 72.8 }, { x: 63.5, y: 205.2 }, { x: 71.9, y: 261.3 }, { x: 75.6, y: 309.8 }, { x: 72.9, y: 579.6 }, { x: 69.2, y: 698.0 }, { x: -6.0, y: 726.0 }] },
      { id: 'big_block_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 69.2, y: 698.0 }, { x: 71.5, y: 649.0 }, { x: 73.3, y: 661.2 }] },
      { id: 'big_block_cliff_2', kind: 'poly', style: 'rock', points: [{ x: 69.2, y: 698.0 }, { x: 73.3, y: 661.2 }, { x: 79.5, y: 671.8 }] },
      { id: 'big_block_cliff_3', kind: 'poly', style: 'rock', points: [{ x: 69.2, y: 698.0 }, { x: 79.5, y: 671.8 }, { x: 89.3, y: 679.2 }] },
      { id: 'big_block_cliff_4', kind: 'poly', style: 'rock', points: [{ x: 69.2, y: 698.0 }, { x: 89.3, y: 679.2 }, { x: 101.1, y: 682.4 }] },
      { id: 'big_block_cliff_5', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 69.2, y: 698.0 }, { x: 101.1, y: 682.4 }, { x: 113.3, y: 681.0 }, { x: 1217.3, y: 694.7 }] },
      { id: 'big_block_cliff_6', kind: 'poly', style: 'rock', points: [{ x: 121.6, y: 676.9 }, { x: 141.3, y: 654.5 }, { x: 282.4, y: 649.9 }, { x: 523.0, y: 650.4 }, { x: 757.7, y: 655.2 }, { x: 977.7, y: 664.4 }, { x: 1142.9, y: 678.2 }, { x: 1192.5, y: 686.9 }, { x: 1205.1, y: 692.8 }] },
      { id: 'big_block_cliff_7', kind: 'poly', style: 'rock', points: [{ x: 121.6, y: 676.9 }, { x: 1205.1, y: 692.8 }, { x: 1217.3, y: 694.7 }, { x: 113.3, y: 681.0 }] },
      { id: 'big_block_cliff_8', kind: 'poly', style: 'rock', points: [{ x: 1246.9, y: 671.2 }, { x: 1247.9, y: 658.9 }, { x: 1252.5, y: 698.0 }] },
      { id: 'big_block_cliff_9', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1252.5, y: 698.0 }, { x: 1234.6, y: 510.6 }, { x: 1228.0, y: 362.4 }, { x: 1229.5, y: 206.7 }, { x: 1241.9, y: 45.7 }, { x: 1286.0, y: -6.0 }] },
      { id: 'big_block_cliff_10', kind: 'poly', style: 'rock', points: [{ x: 1241.9, y: 45.7 }, { x: 1240.5, y: 63.4 }, { x: 1239.1, y: 51.3 }] },
      { id: 'big_block_cliff_11', kind: 'poly', style: 'rock', points: [{ x: 1241.9, y: 45.7 }, { x: 1239.1, y: 51.3 }, { x: 1233.3, y: 40.6 }] },
      { id: 'big_block_cliff_12', kind: 'poly', style: 'rock', points: [{ x: 1241.9, y: 45.7 }, { x: 1233.3, y: 40.6 }, { x: 1223.8, y: 32.8 }, { x: 1286.0, y: -6.0 }] },
      { id: 'big_block_cliff_13', kind: 'poly', style: 'rock', points: [{ x: 32.7, y: 60.4 }, { x: 32.3, y: 72.8 }, { x: -6.0, y: -6.0 }] },
      { id: 'big_block_cliff_14', kind: 'poly', style: 'rock', points: [{ x: 1241.4, y: 682.3 }, { x: 1246.9, y: 671.2 }, { x: 1252.5, y: 698.0 }] },
      { id: 'big_block_cliff_15', kind: 'poly', style: 'rock', points: [{ x: 39.9, y: 46.6 }, { x: 32.7, y: 60.4 }, { x: -6.0, y: -6.0 }] },
      { id: 'big_block_cliff_16', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: -6.0, y: 726.0 }, { x: 69.2, y: 698.0 }] },
      { id: 'big_block_cliff_17', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1217.3, y: 694.7 }, { x: 1232.1, y: 690.4 }, { x: 1252.5, y: 698.0 }] },
      { id: 'big_block_cliff_18', kind: 'poly', style: 'rock', points: [{ x: 1232.1, y: 690.4 }, { x: 1241.4, y: 682.3 }, { x: 1252.5, y: 698.0 }] },
      { id: 'big_block_cliff_19', kind: 'poly', style: 'rock', points: [{ x: 49.8, y: 39.0 }, { x: 39.9, y: 46.6 }, { x: -6.0, y: -6.0 }] },
      { id: 'big_block_cliff_20', kind: 'poly', style: 'rock', points: [{ x: 61.9, y: 35.8 }, { x: 49.8, y: 39.0 }, { x: -6.0, y: -6.0 }] },
      { id: 'big_block_cliff_21', kind: 'poly', style: 'rock', points: [{ x: 61.9, y: 35.8 }, { x: -6.0, y: -6.0 }, { x: 1286.0, y: -6.0 }, { x: 714.4, y: 26.3 }] },
      { id: 'big_block_cliff_22', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1223.8, y: 32.8 }, { x: 1212.1, y: 29.2 }] },
      { id: 'big_block_cliff_23', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1212.1, y: 29.2 }, { x: 714.4, y: 26.3 }] },
      { id: 'big_block_obs_0', kind: 'poly', style: 'rock', points: [{ x: 790.1, y: 208.0 }, { x: 827.9, y: 212.5 }, { x: 839.4, y: 215.6 }, { x: 844.7, y: 219.3 }, { x: 850.7, y: 253.3 }, { x: 854.8, y: 314.5 }, { x: 852.1, y: 369.0 }, { x: 845.1, y: 444.2 }, { x: 507.5, y: 437.5 }, { x: 436.9, y: 433.7 }, { x: 430.3, y: 403.2 }, { x: 424.3, y: 345.0 }, { x: 425.1, y: 290.1 }, { x: 432.0, y: 211.5 }, { x: 531.1, y: 206.6 }, { x: 674.1, y: 204.6 }] },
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
        points: [{ x: -6.0, y: 726.0 }, { x: 1286.0, y: 726.0 }, { x: 1286.0, y: -6.0 }, { x: -6.0, y: -6.0 }],
        holes: [[{ x: 71.0, y: 27.0 }, { x: 132.9, y: 33.9 }, { x: 188.6, y: 36.9 }, { x: 515.8, y: 30.0 }, { x: 789.4, y: 28.3 }, { x: 1024.4, y: 30.8 }, { x: 1132.1, y: 33.2 }, { x: 1228.4, y: 36.0 }, { x: 1195.1, y: 35.0 }, { x: 1207.6, y: 37.9 }, { x: 1215.6, y: 43.2 }, { x: 1223.2, y: 53.5 }, { x: 1226.2, y: 66.0 }, { x: 1220.0, y: 159.0 }, { x: 1218.8, y: 287.6 }, { x: 1223.6, y: 409.9 }, { x: 1232.7, y: 524.3 }, { x: 1247.6, y: 660.3 }, { x: 1244.2, y: 675.3 }, { x: 1238.9, y: 682.9 }, { x: 1228.9, y: 690.1 }, { x: 1216.9, y: 693.0 }, { x: 1207.7, y: 692.0 }, { x: 1221.7, y: 695.6 }, { x: 1172.2, y: 683.0 }, { x: 1054.2, y: 673.0 }, { x: 888.8, y: 665.4 }, { x: 500.3, y: 657.2 }, { x: 175.4, y: 657.6 }, { x: 82.0, y: 661.5 }, { x: 69.8, y: 659.0 }, { x: 57.3, y: 649.6 }, { x: 51.5, y: 638.6 }, { x: 50.3, y: 626.1 }, { x: 44.4, y: 681.7 }, { x: 50.5, y: 624.6 }, { x: 56.9, y: 513.7 }, { x: 59.8, y: 236.2 }, { x: 50.8, y: 149.8 }, { x: 23.7, y: 23.7 }, { x: 33.6, y: 65.8 }, { x: 33.9, y: 49.9 }, { x: 41.9, y: 36.1 }, { x: 55.6, y: 27.9 }]],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 699.9, y: 526.1 }, { x: 691.4, y: 521.9 }, { x: 679.5, y: 518.9 }, { x: 650.3, y: 516.4 }, { x: 621.1, y: 518.9 }, { x: 609.3, y: 521.9 }, { x: 600.8, y: 526.1 }, { x: 595.2, y: 532.4 }, { x: 589.0, y: 550.9 }, { x: 589.1, y: 572.4 }, { x: 595.4, y: 591.0 }, { x: 600.8, y: 597.2 }, { x: 608.9, y: 601.6 }, { x: 633.9, y: 606.7 }, { x: 648.8, y: 607.5 }, { x: 678.0, y: 605.1 }, { x: 690.4, y: 601.9 }, { x: 699.9, y: 597.2 }, { x: 706.5, y: 590.6 }, { x: 711.0, y: 582.0 }, { x: 714.0, y: 561.3 }, { x: 710.0, y: 540.8 }, { x: 705.6, y: 532.4 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 311.1, y: 139.7 }, { x: 302.6, y: 135.4 }, { x: 290.7, y: 132.4 }, { x: 261.5, y: 130.0 }, { x: 232.2, y: 132.4 }, { x: 220.5, y: 135.4 }, { x: 212.0, y: 139.7 }, { x: 206.4, y: 145.9 }, { x: 200.2, y: 164.4 }, { x: 200.3, y: 185.9 }, { x: 206.6, y: 204.5 }, { x: 212.0, y: 210.8 }, { x: 220.1, y: 215.1 }, { x: 245.1, y: 220.3 }, { x: 275.0, y: 220.5 }, { x: 289.2, y: 218.6 }, { x: 301.6, y: 215.4 }, { x: 311.1, y: 210.8 }, { x: 317.7, y: 204.2 }, { x: 322.2, y: 195.5 }, { x: 325.2, y: 174.8 }, { x: 321.2, y: 154.3 }, { x: 316.8, y: 145.9 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1153.5, y: 311.2 }, { x: 1144.9, y: 306.9 }, { x: 1133.1, y: 303.8 }, { x: 1103.9, y: 301.4 }, { x: 1074.7, y: 303.9 }, { x: 1062.9, y: 306.9 }, { x: 1054.4, y: 311.2 }, { x: 1048.9, y: 317.4 }, { x: 1042.7, y: 335.8 }, { x: 1042.8, y: 357.4 }, { x: 1049.1, y: 375.9 }, { x: 1054.4, y: 382.2 }, { x: 1062.5, y: 386.6 }, { x: 1087.5, y: 391.7 }, { x: 1102.3, y: 392.5 }, { x: 1131.6, y: 390.0 }, { x: 1144.0, y: 386.8 }, { x: 1153.5, y: 382.2 }, { x: 1160.1, y: 375.6 }, { x: 1164.5, y: 366.9 }, { x: 1167.7, y: 346.2 }, { x: 1163.6, y: 325.8 }, { x: 1159.3, y: 317.4 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 363.7, y: 316.9 }, { x: 343.4, y: 309.6 }, { x: 314.1, y: 307.2 }, { x: 284.9, y: 309.7 }, { x: 273.1, y: 312.7 }, { x: 264.7, y: 316.9 }, { x: 259.1, y: 323.2 }, { x: 252.8, y: 341.7 }, { x: 253.0, y: 363.2 }, { x: 259.3, y: 381.7 }, { x: 264.7, y: 388.0 }, { x: 272.7, y: 392.4 }, { x: 297.7, y: 397.5 }, { x: 312.6, y: 398.3 }, { x: 341.8, y: 395.9 }, { x: 354.2, y: 392.6 }, { x: 363.7, y: 388.0 }, { x: 370.3, y: 381.4 }, { x: 374.8, y: 372.7 }, { x: 377.8, y: 352.0 }, { x: 373.9, y: 331.6 }, { x: 369.5, y: 323.1 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 266.5, y: 473.8 }, { x: 246.2, y: 466.5 }, { x: 216.9, y: 464.1 }, { x: 187.7, y: 466.6 }, { x: 175.9, y: 469.6 }, { x: 167.5, y: 473.8 }, { x: 161.9, y: 480.1 }, { x: 155.6, y: 498.6 }, { x: 155.8, y: 520.1 }, { x: 162.1, y: 538.7 }, { x: 167.5, y: 544.9 }, { x: 175.5, y: 549.3 }, { x: 200.5, y: 554.4 }, { x: 215.4, y: 555.2 }, { x: 244.6, y: 552.8 }, { x: 257.0, y: 549.6 }, { x: 266.5, y: 544.9 }, { x: 273.1, y: 538.3 }, { x: 277.6, y: 529.7 }, { x: 280.6, y: 509.0 }, { x: 276.7, y: 488.5 }, { x: 272.3, y: 480.1 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1080.6, y: 511.7 }, { x: 1072.0, y: 507.4 }, { x: 1060.2, y: 504.4 }, { x: 1031.0, y: 501.9 }, { x: 1001.8, y: 504.4 }, { x: 990.0, y: 507.4 }, { x: 981.5, y: 511.7 }, { x: 976.0, y: 517.9 }, { x: 969.8, y: 536.3 }, { x: 969.9, y: 557.8 }, { x: 976.2, y: 576.4 }, { x: 981.5, y: 582.7 }, { x: 989.6, y: 587.1 }, { x: 1014.6, y: 592.2 }, { x: 1044.5, y: 592.4 }, { x: 1058.7, y: 590.5 }, { x: 1071.1, y: 587.3 }, { x: 1080.6, y: 582.7 }, { x: 1087.2, y: 576.1 }, { x: 1091.6, y: 567.5 }, { x: 1094.8, y: 546.7 }, { x: 1090.7, y: 526.2 }, { x: 1086.4, y: 517.9 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 521.7, y: 430.3 }, { x: 513.1, y: 426.0 }, { x: 501.3, y: 423.0 }, { x: 472.1, y: 420.5 }, { x: 442.9, y: 423.0 }, { x: 431.1, y: 426.0 }, { x: 422.6, y: 430.3 }, { x: 417.1, y: 436.5 }, { x: 410.8, y: 455.0 }, { x: 411.0, y: 476.5 }, { x: 417.3, y: 495.1 }, { x: 422.6, y: 501.3 }, { x: 430.7, y: 505.7 }, { x: 455.7, y: 510.8 }, { x: 470.5, y: 511.6 }, { x: 499.8, y: 509.2 }, { x: 512.1, y: 506.0 }, { x: 521.7, y: 501.3 }, { x: 528.3, y: 494.7 }, { x: 532.7, y: 486.1 }, { x: 535.9, y: 465.4 }, { x: 531.8, y: 444.9 }, { x: 527.5, y: 436.5 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 517.6, y: 200.7 }, { x: 497.3, y: 193.4 }, { x: 468.0, y: 191.0 }, { x: 438.8, y: 193.4 }, { x: 418.6, y: 200.7 }, { x: 413.0, y: 206.9 }, { x: 406.8, y: 225.4 }, { x: 406.9, y: 247.0 }, { x: 413.2, y: 265.5 }, { x: 418.6, y: 271.8 }, { x: 426.6, y: 276.1 }, { x: 451.7, y: 281.3 }, { x: 481.5, y: 281.5 }, { x: 495.8, y: 279.7 }, { x: 517.6, y: 271.8 }, { x: 524.2, y: 265.2 }, { x: 528.7, y: 256.5 }, { x: 531.8, y: 235.8 }, { x: 527.8, y: 215.3 }, { x: 523.4, y: 206.9 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 914.5, y: 192.0 }, { x: 906.0, y: 187.7 }, { x: 894.1, y: 184.7 }, { x: 865.0, y: 182.3 }, { x: 835.7, y: 184.7 }, { x: 815.5, y: 192.0 }, { x: 809.9, y: 198.2 }, { x: 803.7, y: 216.7 }, { x: 803.8, y: 238.2 }, { x: 810.1, y: 256.8 }, { x: 815.5, y: 263.1 }, { x: 823.6, y: 267.4 }, { x: 848.5, y: 272.6 }, { x: 878.4, y: 272.8 }, { x: 892.7, y: 270.9 }, { x: 905.0, y: 267.7 }, { x: 914.5, y: 263.1 }, { x: 921.2, y: 256.5 }, { x: 925.6, y: 247.8 }, { x: 928.7, y: 227.1 }, { x: 924.7, y: 206.6 }, { x: 920.3, y: 198.2 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 870.0, y: 427.4 }, { x: 861.5, y: 423.1 }, { x: 849.6, y: 420.1 }, { x: 820.4, y: 417.7 }, { x: 791.2, y: 420.1 }, { x: 770.9, y: 427.4 }, { x: 765.3, y: 433.6 }, { x: 759.1, y: 452.1 }, { x: 759.2, y: 473.6 }, { x: 765.5, y: 492.1 }, { x: 770.9, y: 498.4 }, { x: 779.0, y: 502.8 }, { x: 804.0, y: 508.0 }, { x: 818.9, y: 508.7 }, { x: 848.1, y: 506.3 }, { x: 860.5, y: 503.1 }, { x: 870.0, y: 498.4 }, { x: 876.6, y: 491.8 }, { x: 881.1, y: 483.2 }, { x: 884.1, y: 462.5 }, { x: 880.1, y: 442.0 }, { x: 875.8, y: 433.6 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1121.1, y: 154.3 }, { x: 1112.6, y: 150.0 }, { x: 1100.7, y: 146.9 }, { x: 1071.5, y: 144.5 }, { x: 1042.3, y: 147.0 }, { x: 1030.5, y: 150.0 }, { x: 1022.1, y: 154.3 }, { x: 1016.4, y: 160.5 }, { x: 1010.2, y: 178.9 }, { x: 1010.4, y: 200.4 }, { x: 1016.6, y: 219.0 }, { x: 1022.1, y: 225.3 }, { x: 1030.1, y: 229.6 }, { x: 1055.1, y: 234.8 }, { x: 1085.0, y: 235.0 }, { x: 1099.2, y: 233.1 }, { x: 1111.6, y: 229.9 }, { x: 1121.1, y: 225.3 }, { x: 1127.7, y: 218.7 }, { x: 1132.1, y: 210.0 }, { x: 1135.2, y: 189.3 }, { x: 1131.2, y: 168.8 }, { x: 1126.8, y: 160.5 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 740.4, y: 78.7 }, { x: 731.8, y: 74.4 }, { x: 720.0, y: 71.4 }, { x: 690.8, y: 69.0 }, { x: 661.6, y: 71.4 }, { x: 649.8, y: 74.4 }, { x: 641.3, y: 78.7 }, { x: 635.8, y: 84.9 }, { x: 629.6, y: 103.4 }, { x: 629.7, y: 124.9 }, { x: 636.0, y: 143.5 }, { x: 641.3, y: 149.8 }, { x: 649.4, y: 154.1 }, { x: 674.4, y: 159.3 }, { x: 704.3, y: 159.5 }, { x: 718.5, y: 157.6 }, { x: 740.4, y: 149.8 }, { x: 747.0, y: 143.2 }, { x: 751.4, y: 134.5 }, { x: 754.6, y: 113.8 }, { x: 750.5, y: 93.3 }, { x: 746.2, y: 84.9 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 695.8, y: 302.4 }, { x: 675.4, y: 295.1 }, { x: 646.3, y: 292.7 }, { x: 617.0, y: 295.1 }, { x: 596.7, y: 302.4 }, { x: 591.2, y: 308.6 }, { x: 585.0, y: 327.1 }, { x: 585.1, y: 348.6 }, { x: 591.4, y: 367.2 }, { x: 596.7, y: 373.5 }, { x: 604.9, y: 377.9 }, { x: 629.8, y: 383.0 }, { x: 659.7, y: 383.2 }, { x: 674.0, y: 381.3 }, { x: 686.3, y: 378.1 }, { x: 695.8, y: 373.5 }, { x: 702.4, y: 366.9 }, { x: 706.9, y: 358.2 }, { x: 710.0, y: 337.5 }, { x: 706.0, y: 317.0 }, { x: 701.6, y: 308.6 }],
      },
    ],
    spawns: [
      { x: 137.8, y: 210.0, angle: 0.290 },
      { x: 989.1, y: 96.3, angle: 2.495 },
      { x: 1151.2, y: 474.9, angle: -2.921 },
      { x: 235.0, y: 608.7, angle: -0.551 },
    ],
    obstacles: [
      { id: 'stony_wood_cliff_0', kind: 'poly', style: 'rock', points: [{ x: 23.7, y: 23.7 }, { x: 50.8, y: 149.8 }, { x: 59.8, y: 236.2 }, { x: 56.9, y: 513.7 }, { x: 50.5, y: 624.6 }, { x: 44.4, y: 681.7 }, { x: -6.0, y: 726.0 }, { x: -6.0, y: -6.0 }] },
      { id: 'stony_wood_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 44.4, y: 681.7 }, { x: 50.3, y: 626.1 }, { x: 51.5, y: 638.6 }] },
      { id: 'stony_wood_cliff_2', kind: 'poly', style: 'rock', points: [{ x: 44.4, y: 681.7 }, { x: 51.5, y: 638.6 }, { x: 57.3, y: 649.6 }] },
      { id: 'stony_wood_cliff_3', kind: 'poly', style: 'rock', points: [{ x: 44.4, y: 681.7 }, { x: 57.3, y: 649.6 }, { x: 69.8, y: 659.0 }] },
      { id: 'stony_wood_cliff_4', kind: 'poly', style: 'rock', points: [{ x: 44.4, y: 681.7 }, { x: 69.8, y: 659.0 }, { x: 82.0, y: 661.5 }] },
      { id: 'stony_wood_cliff_5', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 44.4, y: 681.7 }, { x: 82.0, y: 661.5 }, { x: 175.4, y: 657.6 }, { x: 500.3, y: 657.2 }, { x: 888.8, y: 665.4 }, { x: 1054.2, y: 673.0 }, { x: 1172.2, y: 683.0 }, { x: 1221.7, y: 695.6 }, { x: 1286.0, y: 726.0 }] },
      { id: 'stony_wood_cliff_6', kind: 'poly', style: 'rock', points: [{ x: 1221.7, y: 695.6 }, { x: 1207.7, y: 692.0 }, { x: 1216.9, y: 693.0 }] },
      { id: 'stony_wood_cliff_7', kind: 'poly', style: 'rock', points: [{ x: 1221.7, y: 695.6 }, { x: 1216.9, y: 693.0 }, { x: 1228.9, y: 690.1 }] },
      { id: 'stony_wood_cliff_8', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1247.6, y: 660.3 }, { x: 1232.7, y: 524.3 }, { x: 1223.6, y: 409.9 }, { x: 1218.8, y: 287.6 }, { x: 1220.0, y: 159.0 }, { x: 1226.2, y: 66.0 }, { x: 1286.0, y: -6.0 }] },
      { id: 'stony_wood_cliff_9', kind: 'poly', style: 'rock', points: [{ x: 1207.6, y: 37.9 }, { x: 1195.1, y: 35.0 }, { x: 1228.4, y: 36.0 }] },
      { id: 'stony_wood_cliff_10', kind: 'poly', style: 'rock', points: [{ x: 515.8, y: 30.0 }, { x: 188.6, y: 36.9 }, { x: 132.9, y: 33.9 }, { x: 71.0, y: 27.0 }] },
      { id: 'stony_wood_cliff_11', kind: 'poly', style: 'rock', points: [{ x: 33.9, y: 49.9 }, { x: 33.6, y: 65.8 }, { x: 23.7, y: 23.7 }] },
      { id: 'stony_wood_cliff_12', kind: 'poly', style: 'rock', points: [{ x: 71.0, y: 27.0 }, { x: 23.7, y: 23.7 }, { x: -6.0, y: -6.0 }, { x: 1286.0, y: -6.0 }, { x: 789.4, y: 28.3 }, { x: 515.8, y: 30.0 }] },
      { id: 'stony_wood_cliff_13', kind: 'poly', style: 'rock', points: [{ x: 1215.6, y: 43.2 }, { x: 1207.6, y: 37.9 }, { x: 1228.4, y: 36.0 }] },
      { id: 'stony_wood_cliff_14', kind: 'poly', style: 'rock', points: [{ x: 41.9, y: 36.1 }, { x: 33.9, y: 49.9 }, { x: 23.7, y: 23.7 }] },
      { id: 'stony_wood_cliff_15', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1221.7, y: 695.6 }, { x: 1238.9, y: 682.9 }] },
      { id: 'stony_wood_cliff_16', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1238.9, y: 682.9 }, { x: 1244.2, y: 675.3 }] },
      { id: 'stony_wood_cliff_17', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1244.2, y: 675.3 }, { x: 1247.6, y: 660.3 }] },
      { id: 'stony_wood_cliff_18', kind: 'poly', style: 'rock', points: [{ x: 1223.2, y: 53.5 }, { x: 1215.6, y: 43.2 }, { x: 1228.4, y: 36.0 }] },
      { id: 'stony_wood_cliff_19', kind: 'poly', style: 'rock', points: [{ x: 55.6, y: 27.9 }, { x: 41.9, y: 36.1 }, { x: 23.7, y: 23.7 }] },
      { id: 'stony_wood_cliff_20', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1226.2, y: 66.0 }, { x: 1223.2, y: 53.5 }, { x: 1228.4, y: 36.0 }] },
      { id: 'stony_wood_cliff_21', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1228.4, y: 36.0 }, { x: 1132.1, y: 33.2 }] },
      { id: 'stony_wood_cliff_22', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1132.1, y: 33.2 }, { x: 1024.4, y: 30.8 }] },
      { id: 'stony_wood_cliff_23', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1024.4, y: 30.8 }, { x: 789.4, y: 28.3 }] },
      { id: 'stony_wood_cliff_24', kind: 'poly', style: 'rock', points: [{ x: 71.0, y: 27.0 }, { x: 55.6, y: 27.9 }, { x: 23.7, y: 23.7 }] },
      { id: 'stony_wood_obs_0', kind: 'poly', style: 'stone', points: [{ x: 691.4, y: 521.9 }, { x: 699.9, y: 526.1 }, { x: 705.6, y: 532.4 }, { x: 710.0, y: 540.8 }, { x: 714.0, y: 561.3 }, { x: 711.0, y: 582.0 }, { x: 706.5, y: 590.6 }, { x: 699.9, y: 597.2 }, { x: 690.4, y: 601.9 }, { x: 678.0, y: 605.1 }, { x: 648.8, y: 607.5 }, { x: 633.9, y: 606.7 }, { x: 608.9, y: 601.6 }, { x: 600.8, y: 597.2 }, { x: 595.4, y: 591.0 }, { x: 589.1, y: 572.4 }, { x: 589.0, y: 550.9 }, { x: 595.2, y: 532.4 }, { x: 600.8, y: 526.1 }, { x: 609.3, y: 521.9 }] },
      { id: 'stony_wood_obs_1', kind: 'poly', style: 'stone', points: [{ x: 691.4, y: 521.9 }, { x: 609.3, y: 521.9 }, { x: 621.1, y: 518.9 }, { x: 650.3, y: 516.4 }, { x: 679.5, y: 518.9 }] },
      { id: 'stony_wood_obs_2', kind: 'poly', style: 'stone', points: [{ x: 302.6, y: 135.4 }, { x: 311.1, y: 139.7 }, { x: 316.8, y: 145.9 }, { x: 321.2, y: 154.3 }, { x: 325.2, y: 174.8 }, { x: 322.2, y: 195.5 }, { x: 317.7, y: 204.2 }, { x: 311.1, y: 210.8 }, { x: 301.6, y: 215.4 }, { x: 289.2, y: 218.6 }, { x: 275.0, y: 220.5 }, { x: 245.1, y: 220.3 }, { x: 220.1, y: 215.1 }, { x: 212.0, y: 210.8 }, { x: 206.6, y: 204.5 }, { x: 200.3, y: 185.9 }, { x: 200.2, y: 164.4 }, { x: 206.4, y: 145.9 }, { x: 212.0, y: 139.7 }, { x: 220.5, y: 135.4 }] },
      { id: 'stony_wood_obs_3', kind: 'poly', style: 'stone', points: [{ x: 302.6, y: 135.4 }, { x: 220.5, y: 135.4 }, { x: 232.2, y: 132.4 }, { x: 261.5, y: 130.0 }, { x: 290.7, y: 132.4 }] },
      { id: 'stony_wood_obs_4', kind: 'poly', style: 'stone', points: [{ x: 1144.9, y: 306.9 }, { x: 1153.5, y: 311.2 }, { x: 1159.3, y: 317.4 }, { x: 1163.6, y: 325.8 }, { x: 1167.7, y: 346.2 }, { x: 1164.5, y: 366.9 }, { x: 1160.1, y: 375.6 }, { x: 1153.5, y: 382.2 }, { x: 1144.0, y: 386.8 }, { x: 1131.6, y: 390.0 }, { x: 1102.3, y: 392.5 }, { x: 1087.5, y: 391.7 }, { x: 1062.5, y: 386.6 }, { x: 1054.4, y: 382.2 }, { x: 1049.1, y: 375.9 }, { x: 1042.8, y: 357.4 }, { x: 1042.7, y: 335.8 }, { x: 1048.9, y: 317.4 }, { x: 1054.4, y: 311.2 }, { x: 1062.9, y: 306.9 }] },
      { id: 'stony_wood_obs_5', kind: 'poly', style: 'stone', points: [{ x: 1144.9, y: 306.9 }, { x: 1062.9, y: 306.9 }, { x: 1074.7, y: 303.9 }, { x: 1103.9, y: 301.4 }, { x: 1133.1, y: 303.8 }] },
      { id: 'stony_wood_obs_6', kind: 'poly', style: 'stone', points: [{ x: 343.4, y: 309.6 }, { x: 363.7, y: 316.9 }, { x: 369.5, y: 323.1 }, { x: 373.9, y: 331.6 }, { x: 377.8, y: 352.0 }, { x: 374.8, y: 372.7 }, { x: 370.3, y: 381.4 }, { x: 363.7, y: 388.0 }, { x: 354.2, y: 392.6 }, { x: 341.8, y: 395.9 }, { x: 312.6, y: 398.3 }, { x: 297.7, y: 397.5 }, { x: 272.7, y: 392.4 }, { x: 264.7, y: 388.0 }, { x: 259.3, y: 381.7 }, { x: 253.0, y: 363.2 }, { x: 252.8, y: 341.7 }, { x: 259.1, y: 323.2 }, { x: 264.7, y: 316.9 }, { x: 273.1, y: 312.7 }] },
      { id: 'stony_wood_obs_7', kind: 'poly', style: 'stone', points: [{ x: 343.4, y: 309.6 }, { x: 273.1, y: 312.7 }, { x: 284.9, y: 309.7 }, { x: 314.1, y: 307.2 }] },
      { id: 'stony_wood_obs_8', kind: 'poly', style: 'stone', points: [{ x: 246.2, y: 466.5 }, { x: 266.5, y: 473.8 }, { x: 272.3, y: 480.1 }, { x: 276.7, y: 488.5 }, { x: 280.6, y: 509.0 }, { x: 277.6, y: 529.7 }, { x: 273.1, y: 538.3 }, { x: 266.5, y: 544.9 }, { x: 257.0, y: 549.6 }, { x: 244.6, y: 552.8 }, { x: 215.4, y: 555.2 }, { x: 200.5, y: 554.4 }, { x: 175.5, y: 549.3 }, { x: 167.5, y: 544.9 }, { x: 162.1, y: 538.7 }, { x: 155.8, y: 520.1 }, { x: 155.6, y: 498.6 }, { x: 161.9, y: 480.1 }, { x: 167.5, y: 473.8 }, { x: 175.9, y: 469.6 }] },
      { id: 'stony_wood_obs_9', kind: 'poly', style: 'stone', points: [{ x: 246.2, y: 466.5 }, { x: 175.9, y: 469.6 }, { x: 187.7, y: 466.6 }, { x: 216.9, y: 464.1 }] },
      { id: 'stony_wood_obs_10', kind: 'poly', style: 'stone', points: [{ x: 1072.0, y: 507.4 }, { x: 1080.6, y: 511.7 }, { x: 1086.4, y: 517.9 }, { x: 1090.7, y: 526.2 }, { x: 1094.8, y: 546.7 }, { x: 1091.6, y: 567.5 }, { x: 1087.2, y: 576.1 }, { x: 1080.6, y: 582.7 }, { x: 1071.1, y: 587.3 }, { x: 1058.7, y: 590.5 }, { x: 1044.5, y: 592.4 }, { x: 1014.6, y: 592.2 }, { x: 989.6, y: 587.1 }, { x: 981.5, y: 582.7 }, { x: 976.2, y: 576.4 }, { x: 969.9, y: 557.8 }, { x: 969.8, y: 536.3 }, { x: 976.0, y: 517.9 }, { x: 981.5, y: 511.7 }, { x: 990.0, y: 507.4 }] },
      { id: 'stony_wood_obs_11', kind: 'poly', style: 'stone', points: [{ x: 1072.0, y: 507.4 }, { x: 990.0, y: 507.4 }, { x: 1001.8, y: 504.4 }, { x: 1031.0, y: 501.9 }, { x: 1060.2, y: 504.4 }] },
      { id: 'stony_wood_obs_12', kind: 'poly', style: 'stone', points: [{ x: 513.1, y: 426.0 }, { x: 521.7, y: 430.3 }, { x: 527.5, y: 436.5 }, { x: 531.8, y: 444.9 }, { x: 535.9, y: 465.4 }, { x: 532.7, y: 486.1 }, { x: 528.3, y: 494.7 }, { x: 521.7, y: 501.3 }, { x: 512.1, y: 506.0 }, { x: 499.8, y: 509.2 }, { x: 470.5, y: 511.6 }, { x: 455.7, y: 510.8 }, { x: 430.7, y: 505.7 }, { x: 422.6, y: 501.3 }, { x: 417.3, y: 495.1 }, { x: 411.0, y: 476.5 }, { x: 410.8, y: 455.0 }, { x: 417.1, y: 436.5 }, { x: 422.6, y: 430.3 }, { x: 431.1, y: 426.0 }] },
      { id: 'stony_wood_obs_13', kind: 'poly', style: 'stone', points: [{ x: 513.1, y: 426.0 }, { x: 431.1, y: 426.0 }, { x: 442.9, y: 423.0 }, { x: 472.1, y: 420.5 }, { x: 501.3, y: 423.0 }] },
      { id: 'stony_wood_obs_14', kind: 'poly', style: 'stone', points: [{ x: 523.4, y: 206.9 }, { x: 527.8, y: 215.3 }, { x: 531.8, y: 235.8 }, { x: 528.7, y: 256.5 }, { x: 524.2, y: 265.2 }, { x: 517.6, y: 271.8 }, { x: 495.8, y: 279.7 }, { x: 481.5, y: 281.5 }, { x: 451.7, y: 281.3 }, { x: 426.6, y: 276.1 }, { x: 418.6, y: 271.8 }, { x: 413.2, y: 265.5 }, { x: 406.9, y: 247.0 }, { x: 406.8, y: 225.4 }, { x: 413.0, y: 206.9 }, { x: 418.6, y: 200.7 }, { x: 438.8, y: 193.4 }, { x: 468.0, y: 191.0 }, { x: 497.3, y: 193.4 }, { x: 517.6, y: 200.7 }] },
      { id: 'stony_wood_obs_15', kind: 'poly', style: 'stone', points: [{ x: 906.0, y: 187.7 }, { x: 914.5, y: 192.0 }, { x: 920.3, y: 198.2 }, { x: 924.7, y: 206.6 }, { x: 928.7, y: 227.1 }, { x: 925.6, y: 247.8 }, { x: 921.2, y: 256.5 }, { x: 914.5, y: 263.1 }, { x: 905.0, y: 267.7 }, { x: 892.7, y: 270.9 }, { x: 878.4, y: 272.8 }, { x: 848.5, y: 272.6 }, { x: 823.6, y: 267.4 }, { x: 815.5, y: 263.1 }, { x: 810.1, y: 256.8 }, { x: 803.8, y: 238.2 }, { x: 803.7, y: 216.7 }, { x: 809.9, y: 198.2 }, { x: 815.5, y: 192.0 }, { x: 835.7, y: 184.7 }] },
      { id: 'stony_wood_obs_16', kind: 'poly', style: 'stone', points: [{ x: 906.0, y: 187.7 }, { x: 835.7, y: 184.7 }, { x: 865.0, y: 182.3 }, { x: 894.1, y: 184.7 }] },
      { id: 'stony_wood_obs_17', kind: 'poly', style: 'stone', points: [{ x: 861.5, y: 423.1 }, { x: 870.0, y: 427.4 }, { x: 875.8, y: 433.6 }, { x: 880.1, y: 442.0 }, { x: 884.1, y: 462.5 }, { x: 881.1, y: 483.2 }, { x: 876.6, y: 491.8 }, { x: 870.0, y: 498.4 }, { x: 860.5, y: 503.1 }, { x: 848.1, y: 506.3 }, { x: 818.9, y: 508.7 }, { x: 804.0, y: 508.0 }, { x: 779.0, y: 502.8 }, { x: 770.9, y: 498.4 }, { x: 765.5, y: 492.1 }, { x: 759.2, y: 473.6 }, { x: 759.1, y: 452.1 }, { x: 765.3, y: 433.6 }, { x: 770.9, y: 427.4 }, { x: 791.2, y: 420.1 }] },
      { id: 'stony_wood_obs_18', kind: 'poly', style: 'stone', points: [{ x: 861.5, y: 423.1 }, { x: 791.2, y: 420.1 }, { x: 820.4, y: 417.7 }, { x: 849.6, y: 420.1 }] },
      { id: 'stony_wood_obs_19', kind: 'poly', style: 'stone', points: [{ x: 1112.6, y: 150.0 }, { x: 1121.1, y: 154.3 }, { x: 1126.8, y: 160.5 }, { x: 1131.2, y: 168.8 }, { x: 1135.2, y: 189.3 }, { x: 1132.1, y: 210.0 }, { x: 1127.7, y: 218.7 }, { x: 1121.1, y: 225.3 }, { x: 1111.6, y: 229.9 }, { x: 1099.2, y: 233.1 }, { x: 1085.0, y: 235.0 }, { x: 1055.1, y: 234.8 }, { x: 1030.1, y: 229.6 }, { x: 1022.1, y: 225.3 }, { x: 1016.6, y: 219.0 }, { x: 1010.4, y: 200.4 }, { x: 1010.2, y: 178.9 }, { x: 1016.4, y: 160.5 }, { x: 1022.1, y: 154.3 }, { x: 1030.5, y: 150.0 }] },
      { id: 'stony_wood_obs_20', kind: 'poly', style: 'stone', points: [{ x: 1112.6, y: 150.0 }, { x: 1030.5, y: 150.0 }, { x: 1042.3, y: 147.0 }, { x: 1071.5, y: 144.5 }, { x: 1100.7, y: 146.9 }] },
      { id: 'stony_wood_obs_21', kind: 'poly', style: 'stone', points: [{ x: 731.8, y: 74.4 }, { x: 740.4, y: 78.7 }, { x: 746.2, y: 84.9 }, { x: 750.5, y: 93.3 }, { x: 754.6, y: 113.8 }, { x: 751.4, y: 134.5 }, { x: 747.0, y: 143.2 }, { x: 740.4, y: 149.8 }, { x: 718.5, y: 157.6 }, { x: 704.3, y: 159.5 }, { x: 674.4, y: 159.3 }, { x: 649.4, y: 154.1 }, { x: 641.3, y: 149.8 }, { x: 636.0, y: 143.5 }, { x: 629.7, y: 124.9 }, { x: 629.6, y: 103.4 }, { x: 635.8, y: 84.9 }, { x: 641.3, y: 78.7 }, { x: 649.8, y: 74.4 }, { x: 661.6, y: 71.4 }] },
      { id: 'stony_wood_obs_22', kind: 'poly', style: 'stone', points: [{ x: 731.8, y: 74.4 }, { x: 661.6, y: 71.4 }, { x: 690.8, y: 69.0 }, { x: 720.0, y: 71.4 }] },
      { id: 'stony_wood_obs_23', kind: 'poly', style: 'stone', points: [{ x: 675.4, y: 295.1 }, { x: 695.8, y: 302.4 }, { x: 701.6, y: 308.6 }, { x: 706.0, y: 317.0 }, { x: 710.0, y: 337.5 }, { x: 706.9, y: 358.2 }, { x: 702.4, y: 366.9 }, { x: 695.8, y: 373.5 }, { x: 686.3, y: 378.1 }, { x: 674.0, y: 381.3 }, { x: 659.7, y: 383.2 }, { x: 629.8, y: 383.0 }, { x: 604.9, y: 377.9 }, { x: 596.7, y: 373.5 }, { x: 591.4, y: 367.2 }, { x: 585.1, y: 348.6 }, { x: 585.0, y: 327.1 }, { x: 591.2, y: 308.6 }, { x: 596.7, y: 302.4 }, { x: 617.0, y: 295.1 }] },
      { id: 'stony_wood_obs_24', kind: 'poly', style: 'stone', points: [{ x: 675.4, y: 295.1 }, { x: 617.0, y: 295.1 }, { x: 646.3, y: 292.7 }] },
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
        points: [{ x: 1286.0, y: 726.0 }, { x: 1286.0, y: -6.0 }, { x: -6.0, y: -6.0 }, { x: -6.0, y: 726.0 }],
        holes: [[{ x: 530.9, y: 27.5 }, { x: 1184.8, y: 27.2 }, { x: 1196.8, y: 29.6 }, { x: 1207.0, y: 36.4 }, { x: 1213.9, y: 46.4 }, { x: 1216.5, y: 58.3 }, { x: 1211.6, y: 134.1 }, { x: 1210.9, y: 231.4 }, { x: 1214.6, y: 324.6 }, { x: 1221.3, y: 412.1 }, { x: 1247.6, y: 650.2 }, { x: 1246.3, y: 662.5 }, { x: 1238.4, y: 675.8 }, { x: 1228.1, y: 682.7 }, { x: 1216.0, y: 685.1 }, { x: 631.8, y: 692.7 }, { x: 65.4, y: 693.6 }, { x: 53.2, y: 691.1 }, { x: 42.8, y: 684.1 }, { x: 35.9, y: 673.7 }, { x: 33.5, y: 661.5 }, { x: 44.6, y: 589.5 }, { x: 48.4, y: 511.2 }, { x: 32.1, y: 70.4 }, { x: 33.1, y: 61.0 }, { x: 38.6, y: 49.8 }, { x: 50.7, y: 40.1 }, { x: 62.8, y: 37.1 }, { x: 165.8, y: 33.5 }]],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 584.5, y: 401.3 }, { x: 569.9, y: 398.4 }, { x: 548.4, y: 401.3 }, { x: 548.4, y: 588.6 }, { x: 568.6, y: 593.0 }, { x: 575.9, y: 592.4 }, { x: 584.5, y: 588.6 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 584.5, y: 131.7 }, { x: 569.9, y: 128.8 }, { x: 548.4, y: 131.7 }, { x: 548.4, y: 319.0 }, { x: 568.6, y: 323.4 }, { x: 575.9, y: 322.8 }, { x: 584.5, y: 319.0 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1056.6, y: 239.0 }, { x: 941.7, y: 236.4 }, { x: 792.0, y: 239.0 }, { x: 788.0, y: 248.2 }, { x: 787.1, y: 255.8 }, { x: 792.0, y: 270.2 }, { x: 928.4, y: 273.2 }, { x: 1056.6, y: 270.2 }, { x: 1060.1, y: 252.5 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 535.5, y: 558.8 }, { x: 363.1, y: 556.3 }, { x: 138.5, y: 558.8 }, { x: 132.6, y: 568.1 }, { x: 131.2, y: 575.7 }, { x: 133.5, y: 582.7 }, { x: 138.5, y: 590.1 }, { x: 343.1, y: 593.1 }, { x: 535.5, y: 590.1 }, { x: 539.6, y: 580.1 }, { x: 540.7, y: 572.4 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1128.4, y: 558.3 }, { x: 956.1, y: 555.7 }, { x: 731.4, y: 558.3 }, { x: 725.4, y: 567.5 }, { x: 724.2, y: 575.2 }, { x: 726.4, y: 582.1 }, { x: 731.4, y: 589.5 }, { x: 936.0, y: 592.5 }, { x: 1128.4, y: 589.5 }, { x: 1133.6, y: 571.8 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 715.2, y: 406.7 }, { x: 700.7, y: 403.8 }, { x: 679.1, y: 406.7 }, { x: 679.1, y: 594.0 }, { x: 699.4, y: 598.4 }, { x: 706.6, y: 597.8 }, { x: 715.2, y: 594.0 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 451.5, y: 248.0 }, { x: 336.6, y: 245.4 }, { x: 186.9, y: 248.0 }, { x: 182.9, y: 257.3 }, { x: 182.0, y: 264.8 }, { x: 186.9, y: 279.2 }, { x: 323.3, y: 282.2 }, { x: 451.5, y: 279.2 }, { x: 455.0, y: 261.6 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 454.9, y: 434.1 }, { x: 340.0, y: 431.6 }, { x: 190.2, y: 434.1 }, { x: 186.3, y: 443.3 }, { x: 185.4, y: 451.0 }, { x: 190.2, y: 465.3 }, { x: 326.7, y: 468.3 }, { x: 454.9, y: 465.3 }, { x: 458.4, y: 447.6 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 715.2, y: 131.7 }, { x: 700.7, y: 128.8 }, { x: 679.1, y: 131.7 }, { x: 679.1, y: 319.0 }, { x: 699.4, y: 323.4 }, { x: 706.6, y: 322.8 }, { x: 715.2, y: 319.0 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1126.4, y: 134.7 }, { x: 954.0, y: 132.2 }, { x: 729.3, y: 134.7 }, { x: 723.4, y: 144.0 }, { x: 722.1, y: 151.6 }, { x: 729.3, y: 165.9 }, { x: 886.2, y: 168.9 }, { x: 1126.4, y: 165.9 }, { x: 1131.6, y: 148.3 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 1066.4, y: 444.5 }, { x: 951.5, y: 442.0 }, { x: 801.7, y: 444.5 }, { x: 797.8, y: 453.8 }, { x: 796.9, y: 461.4 }, { x: 801.7, y: 475.7 }, { x: 906.2, y: 478.7 }, { x: 1066.4, y: 475.7 }, { x: 1069.9, y: 458.1 }],
      },
      {
        style: 'stone',
        isInterior: true,
        points: [{ x: 533.7, y: 130.6 }, { x: 361.4, y: 128.1 }, { x: 136.7, y: 130.6 }, { x: 130.8, y: 139.9 }, { x: 129.5, y: 147.5 }, { x: 136.7, y: 161.8 }, { x: 341.4, y: 164.9 }, { x: 533.7, y: 161.8 }, { x: 537.8, y: 151.9 }, { x: 538.9, y: 144.2 }],
      },
    ],
    spawns: [
      { x: 990.0, y: 199.7, angle: 2.712 },
      { x: 277.8, y: 511.4, angle: -0.396 },
      { x: 870.9, y: 517.6, angle: -2.543 },
      { x: 295.7, y: 199.0, angle: 0.437 },
    ],
    obstacles: [
      { id: 'fortress_cliff_0', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 32.1, y: 70.4 }, { x: 48.4, y: 511.2 }, { x: 44.6, y: 589.5 }, { x: 33.5, y: 661.5 }, { x: -6.0, y: 726.0 }] },
      { id: 'fortress_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1247.6, y: 650.2 }, { x: 1221.3, y: 412.1 }, { x: 1214.6, y: 324.6 }, { x: 1210.9, y: 231.4 }, { x: 1211.6, y: 134.1 }, { x: 1216.5, y: 58.3 }, { x: 1286.0, y: -6.0 }] },
      { id: 'fortress_cliff_2', kind: 'poly', style: 'rock', points: [{ x: 33.1, y: 61.0 }, { x: 32.1, y: 70.4 }, { x: -6.0, y: -6.0 }] },
      { id: 'fortress_cliff_3', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 33.5, y: 661.5 }, { x: 35.9, y: 673.7 }] },
      { id: 'fortress_cliff_4', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 35.9, y: 673.7 }, { x: 42.8, y: 684.1 }] },
      { id: 'fortress_cliff_5', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 42.8, y: 684.1 }, { x: 53.2, y: 691.1 }] },
      { id: 'fortress_cliff_6', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 53.2, y: 691.1 }, { x: 65.4, y: 693.6 }] },
      { id: 'fortress_cliff_7', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 65.4, y: 693.6 }, { x: 631.8, y: 692.7 }] },
      { id: 'fortress_cliff_8', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 631.8, y: 692.7 }, { x: 1216.0, y: 685.1 }, { x: 1286.0, y: 726.0 }] },
      { id: 'fortress_cliff_9', kind: 'poly', style: 'rock', points: [{ x: 38.6, y: 49.8 }, { x: 33.1, y: 61.0 }, { x: -6.0, y: -6.0 }] },
      { id: 'fortress_cliff_10', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1216.0, y: 685.1 }, { x: 1228.1, y: 682.7 }] },
      { id: 'fortress_cliff_11', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1228.1, y: 682.7 }, { x: 1238.4, y: 675.8 }] },
      { id: 'fortress_cliff_12', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1238.4, y: 675.8 }, { x: 1246.3, y: 662.5 }] },
      { id: 'fortress_cliff_13', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1246.3, y: 662.5 }, { x: 1247.6, y: 650.2 }] },
      { id: 'fortress_cliff_14', kind: 'poly', style: 'rock', points: [{ x: 50.7, y: 40.1 }, { x: 38.6, y: 49.8 }, { x: -6.0, y: -6.0 }] },
      { id: 'fortress_cliff_15', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1216.5, y: 58.3 }, { x: 1213.9, y: 46.4 }] },
      { id: 'fortress_cliff_16', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1213.9, y: 46.4 }, { x: 1207.0, y: 36.4 }] },
      { id: 'fortress_cliff_17', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1207.0, y: 36.4 }, { x: 1196.8, y: 29.6 }] },
      { id: 'fortress_cliff_18', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1196.8, y: 29.6 }, { x: 1184.8, y: 27.2 }] },
      { id: 'fortress_cliff_19', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1184.8, y: 27.2 }, { x: 530.9, y: 27.5 }] },
      { id: 'fortress_cliff_20', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 530.9, y: 27.5 }, { x: 165.8, y: 33.5 }] },
      { id: 'fortress_cliff_21', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 62.8, y: 37.1 }, { x: -6.0, y: -6.0 }] },
      { id: 'fortress_cliff_22', kind: 'poly', style: 'rock', points: [{ x: 62.8, y: 37.1 }, { x: 50.7, y: 40.1 }, { x: -6.0, y: -6.0 }] },
      { id: 'fortress_obs_0', kind: 'poly', style: 'stone', points: [{ x: 584.5, y: 588.6 }, { x: 575.9, y: 592.4 }, { x: 568.6, y: 593.0 }, { x: 548.4, y: 588.6 }, { x: 548.4, y: 401.3 }, { x: 569.9, y: 398.4 }, { x: 584.5, y: 401.3 }] },
      { id: 'fortress_obs_1', kind: 'poly', style: 'stone', points: [{ x: 584.5, y: 319.0 }, { x: 575.9, y: 322.8 }, { x: 568.6, y: 323.4 }, { x: 548.4, y: 319.0 }, { x: 548.4, y: 131.7 }, { x: 569.9, y: 128.8 }, { x: 584.5, y: 131.7 }] },
      { id: 'fortress_obs_2', kind: 'poly', style: 'stone', points: [{ x: 1060.1, y: 252.5 }, { x: 1056.6, y: 270.2 }, { x: 928.4, y: 273.2 }, { x: 792.0, y: 270.2 }, { x: 787.1, y: 255.8 }, { x: 788.0, y: 248.2 }, { x: 792.0, y: 239.0 }, { x: 941.7, y: 236.4 }, { x: 1056.6, y: 239.0 }] },
      { id: 'fortress_obs_3', kind: 'poly', style: 'stone', points: [{ x: 540.7, y: 572.4 }, { x: 539.6, y: 580.1 }, { x: 535.5, y: 590.1 }, { x: 343.1, y: 593.1 }, { x: 138.5, y: 590.1 }, { x: 133.5, y: 582.7 }, { x: 131.2, y: 575.7 }, { x: 132.6, y: 568.1 }, { x: 138.5, y: 558.8 }, { x: 363.1, y: 556.3 }, { x: 535.5, y: 558.8 }] },
      { id: 'fortress_obs_4', kind: 'poly', style: 'stone', points: [{ x: 1133.6, y: 571.8 }, { x: 1128.4, y: 589.5 }, { x: 936.0, y: 592.5 }, { x: 731.4, y: 589.5 }, { x: 726.4, y: 582.1 }, { x: 724.2, y: 575.2 }, { x: 725.4, y: 567.5 }, { x: 731.4, y: 558.3 }, { x: 956.1, y: 555.7 }, { x: 1128.4, y: 558.3 }] },
      { id: 'fortress_obs_5', kind: 'poly', style: 'stone', points: [{ x: 715.2, y: 594.0 }, { x: 706.6, y: 597.8 }, { x: 699.4, y: 598.4 }, { x: 679.1, y: 594.0 }, { x: 679.1, y: 406.7 }, { x: 700.7, y: 403.8 }, { x: 715.2, y: 406.7 }] },
      { id: 'fortress_obs_6', kind: 'poly', style: 'stone', points: [{ x: 455.0, y: 261.6 }, { x: 451.5, y: 279.2 }, { x: 323.3, y: 282.2 }, { x: 186.9, y: 279.2 }, { x: 182.0, y: 264.8 }, { x: 182.9, y: 257.3 }, { x: 186.9, y: 248.0 }, { x: 336.6, y: 245.4 }, { x: 451.5, y: 248.0 }] },
      { id: 'fortress_obs_7', kind: 'poly', style: 'stone', points: [{ x: 458.4, y: 447.6 }, { x: 454.9, y: 465.3 }, { x: 326.7, y: 468.3 }, { x: 190.2, y: 465.3 }, { x: 185.4, y: 451.0 }, { x: 186.3, y: 443.3 }, { x: 190.2, y: 434.1 }, { x: 340.0, y: 431.6 }, { x: 454.9, y: 434.1 }] },
      { id: 'fortress_obs_8', kind: 'poly', style: 'stone', points: [{ x: 715.2, y: 319.0 }, { x: 706.6, y: 322.8 }, { x: 699.4, y: 323.4 }, { x: 679.1, y: 319.0 }, { x: 679.1, y: 131.7 }, { x: 700.7, y: 128.8 }, { x: 715.2, y: 131.7 }] },
      { id: 'fortress_obs_9', kind: 'poly', style: 'stone', points: [{ x: 1131.6, y: 148.3 }, { x: 1126.4, y: 165.9 }, { x: 886.2, y: 168.9 }, { x: 729.3, y: 165.9 }, { x: 722.1, y: 151.6 }, { x: 723.4, y: 144.0 }, { x: 729.3, y: 134.7 }, { x: 954.0, y: 132.2 }, { x: 1126.4, y: 134.7 }] },
      { id: 'fortress_obs_10', kind: 'poly', style: 'stone', points: [{ x: 1069.9, y: 458.1 }, { x: 1066.4, y: 475.7 }, { x: 906.2, y: 478.7 }, { x: 801.7, y: 475.7 }, { x: 796.9, y: 461.4 }, { x: 797.8, y: 453.8 }, { x: 801.7, y: 444.5 }, { x: 951.5, y: 442.0 }, { x: 1066.4, y: 444.5 }] },
      { id: 'fortress_obs_11', kind: 'poly', style: 'stone', points: [{ x: 538.9, y: 144.2 }, { x: 537.8, y: 151.9 }, { x: 533.7, y: 161.8 }, { x: 341.4, y: 164.9 }, { x: 136.7, y: 161.8 }, { x: 129.5, y: 147.5 }, { x: 130.8, y: 139.9 }, { x: 136.7, y: 130.6 }, { x: 361.4, y: 128.1 }, { x: 533.7, y: 130.6 }] },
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
        holes: [[{ x: 14.0, y: 706.0 }, { x: 14.0, y: 14.0 }, { x: 1266.0, y: 14.0 }, { x: 1266.0, y: 706.0 }]],
      },
      {
        style: 'rock',
        isInterior: false,
        points: [{ x: 727.9, y: 319.1 }, { x: 701.7, y: 326.3 }, { x: 683.5, y: 336.6 }, { x: 675.9, y: 350.0 }, { x: 681.7, y: 366.8 }, { x: 695.6, y: 379.7 }, { x: 710.3, y: 383.3 }, { x: 726.0, y: 380.0 }, { x: 779.0, y: 356.4 }, { x: 798.7, y: 352.5 }, { x: 819.6, y: 355.1 }, { x: 839.4, y: 363.8 }, { x: 855.3, y: 376.0 }, { x: 866.1, y: 391.0 }, { x: 870.9, y: 407.7 }, { x: 868.8, y: 425.4 }, { x: 858.8, y: 443.1 }, { x: 839.8, y: 459.9 }, { x: 810.9, y: 475.1 }, { x: 770.3, y: 482.6 }, { x: 720.4, y: 478.4 }, { x: 665.8, y: 464.9 }, { x: 611.3, y: 444.4 }, { x: 561.5, y: 419.3 }, { x: 521.4, y: 391.9 }, { x: 495.6, y: 364.4 }, { x: 488.8, y: 339.3 }, { x: 506.0, y: 315.8 }, { x: 545.1, y: 292.5 }, { x: 600.2, y: 270.6 }, { x: 665.3, y: 251.4 }, { x: 734.6, y: 236.1 }, { x: 802.2, y: 226.0 }, { x: 862.3, y: 222.4 }, { x: 908.9, y: 226.4 }, { x: 946.8, y: 238.0 }, { x: 984.3, y: 255.6 }, { x: 1019.6, y: 278.1 }, { x: 1051.5, y: 304.5 }, { x: 1078.5, y: 333.8 }, { x: 1099.3, y: 364.9 }, { x: 1112.4, y: 396.8 }, { x: 1116.5, y: 428.5 }, { x: 1116.8, y: 492.5 }, { x: 1115.0, y: 511.0 }, { x: 1110.6, y: 528.3 }, { x: 1102.3, y: 544.4 }, { x: 1089.2, y: 559.6 }, { x: 1070.1, y: 573.9 }, { x: 1036.2, y: 587.2 }, { x: 982.9, y: 599.1 }, { x: 915.5, y: 608.9 }, { x: 838.9, y: 616.2 }, { x: 758.4, y: 620.2 }, { x: 679.1, y: 620.5 }, { x: 606.2, y: 616.5 }, { x: 544.9, y: 607.6 }, { x: 451.1, y: 583.6 }, { x: 412.2, y: 569.2 }, { x: 376.6, y: 551.5 }, { x: 342.6, y: 529.2 }, { x: 308.7, y: 500.9 }, { x: 273.3, y: 465.6 }, { x: 234.7, y: 421.8 }, { x: 209.7, y: 375.7 }, { x: 212.2, y: 334.0 }, { x: 236.6, y: 296.5 }, { x: 277.7, y: 263.2 }, { x: 330.2, y: 233.8 }, { x: 388.5, y: 208.1 }, { x: 501.5, y: 167.5 }, { x: 545.9, y: 154.9 }, { x: 580.8, y: 149.5 }, { x: 608.3, y: 149.5 }, { x: 688.3, y: 166.8 }, { x: 893.0, y: 165.8 }, { x: 950.7, y: 167.3 }, { x: 1005.5, y: 172.1 }, { x: 1056.5, y: 181.8 }, { x: 1102.7, y: 198.1 }, { x: 1179.4, y: 244.6 }, { x: 1210.9, y: 254.2 }, { x: 1233.6, y: 251.9 }, { x: 1244.0, y: 238.3 }, { x: 1238.2, y: 214.1 }, { x: 1212.2, y: 180.1 }, { x: 1162.5, y: 137.0 }, { x: 1085.0, y: 85.5 }, { x: 974.5, y: 44.1 }, { x: 836.1, y: 28.0 }, { x: 681.1, y: 33.4 }, { x: 521.1, y: 56.3 }, { x: 367.5, y: 92.9 }, { x: 232.1, y: 139.1 }, { x: 126.1, y: 191.0 }, { x: 61.2, y: 244.7 }, { x: 36.0, y: 300.9 }, { x: 38.5, y: 361.1 }, { x: 64.2, y: 422.5 }, { x: 108.7, y: 482.5 }, { x: 167.7, y: 538.3 }, { x: 236.6, y: 587.3 }, { x: 311.1, y: 626.6 }, { x: 386.6, y: 653.6 }, { x: 475.1, y: 671.5 }, { x: 585.3, y: 684.5 }, { x: 708.2, y: 691.6 }, { x: 834.9, y: 692.0 }, { x: 956.7, y: 684.7 }, { x: 1064.6, y: 668.6 }, { x: 1149.5, y: 643.0 }, { x: 1202.9, y: 606.8 }, { x: 1227.5, y: 557.5 }, { x: 1233.2, y: 496.7 }, { x: 1221.5, y: 429.4 }, { x: 1193.5, y: 360.8 }, { x: 1150.7, y: 295.9 }, { x: 1094.5, y: 239.7 }, { x: 1025.9, y: 197.3 }, { x: 946.4, y: 173.8 }, { x: 858.0, y: 168.0 }, { x: 765.1, y: 174.1 }, { x: 672.9, y: 190.3 }, { x: 586.6, y: 214.8 }, { x: 511.5, y: 245.9 }, { x: 452.7, y: 281.7 }, { x: 415.4, y: 320.5 }, { x: 404.8, y: 360.5 }, { x: 425.0, y: 400.8 }, { x: 471.4, y: 440.0 }, { x: 536.4, y: 475.6 }, { x: 612.5, y: 504.8 }, { x: 692.3, y: 525.0 }, { x: 768.1, y: 533.6 }, { x: 832.5, y: 527.9 }, { x: 878.0, y: 505.3 }, { x: 905.9, y: 473.3 }, { x: 923.3, y: 441.6 }, { x: 930.9, y: 411.3 }, { x: 929.9, y: 383.4 }, { x: 921.0, y: 359.0 }, { x: 905.4, y: 339.1 }, { x: 884.0, y: 324.7 }, { x: 857.7, y: 316.8 }, { x: 793.2, y: 312.9 }, { x: 759.3, y: 314.7 }],
      },
    ],
    spawns: [
      { x: 617.9, y: 547.0, angle: -1.453 },
      { x: 971.8, y: 365.1, angle: -3.126 },
      { x: 480.2, y: 222.0, angle: 0.712 },
      { x: 736.1, y: 439.4, angle: -2.451 },
    ],
    obstacles: [
      { id: 'spiral_cliff_0', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 14.0, y: 14.0 }, { x: 14.0, y: 706.0 }, { x: -6.0, y: 726.0 }] },
      { id: 'spiral_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 1266.0, y: 14.0 }, { x: 14.0, y: 14.0 }, { x: -6.0, y: -6.0 }, { x: 1286.0, y: -6.0 }] },
      { id: 'spiral_cliff_2', kind: 'poly', style: 'rock', points: [{ x: 1266.0, y: 14.0 }, { x: 1286.0, y: -6.0 }, { x: 1286.0, y: 726.0 }, { x: 1266.0, y: 706.0 }] },
      { id: 'spiral_cliff_3', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 14.0, y: 706.0 }, { x: 1266.0, y: 706.0 }, { x: 1286.0, y: 726.0 }] },
      { id: 'spiral_cliff_4', kind: 'poly', style: 'rock', points: [{ x: 798.7, y: 352.5 }, { x: 701.7, y: 326.3 }, { x: 727.9, y: 319.1 }, { x: 793.2, y: 312.9 }, { x: 857.7, y: 316.8 }, { x: 884.0, y: 324.7 }, { x: 905.4, y: 339.1 }, { x: 921.0, y: 359.0 }, { x: 819.6, y: 355.1 }] },
      { id: 'spiral_cliff_5', kind: 'poly', style: 'rock', points: [{ x: 868.8, y: 425.4 }, { x: 921.0, y: 359.0 }, { x: 929.9, y: 383.4 }, { x: 930.9, y: 411.3 }, { x: 923.3, y: 441.6 }, { x: 905.9, y: 473.3 }, { x: 878.0, y: 505.3 }, { x: 832.5, y: 527.9 }, { x: 858.8, y: 443.1 }] },
      { id: 'spiral_cliff_6', kind: 'poly', style: 'rock', points: [{ x: 665.8, y: 464.9 }, { x: 832.5, y: 527.9 }, { x: 768.1, y: 533.6 }, { x: 692.3, y: 525.0 }, { x: 612.5, y: 504.8 }, { x: 536.4, y: 475.6 }, { x: 471.4, y: 440.0 }, { x: 425.0, y: 400.8 }, { x: 611.3, y: 444.4 }] },
      { id: 'spiral_cliff_7', kind: 'poly', style: 'rock', points: [{ x: 425.0, y: 400.8 }, { x: 404.8, y: 360.5 }, { x: 415.4, y: 320.5 }, { x: 452.7, y: 281.7 }, { x: 511.5, y: 245.9 }, { x: 586.6, y: 214.8 }, { x: 506.0, y: 315.8 }] },
      { id: 'spiral_cliff_8', kind: 'poly', style: 'rock', points: [{ x: 802.2, y: 226.0 }, { x: 586.6, y: 214.8 }, { x: 672.9, y: 190.3 }, { x: 765.1, y: 174.1 }, { x: 858.0, y: 168.0 }, { x: 946.4, y: 173.8 }, { x: 1025.9, y: 197.3 }, { x: 862.3, y: 222.4 }] },
      { id: 'spiral_cliff_9', kind: 'poly', style: 'rock', points: [{ x: 1025.9, y: 197.3 }, { x: 1094.5, y: 239.7 }, { x: 1150.7, y: 295.9 }, { x: 1193.5, y: 360.8 }, { x: 1221.5, y: 429.4 }, { x: 1233.2, y: 496.7 }, { x: 1227.5, y: 557.5 }, { x: 1099.3, y: 364.9 }] },
      { id: 'spiral_cliff_10', kind: 'poly', style: 'rock', points: [{ x: 1227.5, y: 557.5 }, { x: 1202.9, y: 606.8 }, { x: 1149.5, y: 643.0 }, { x: 1064.6, y: 668.6 }, { x: 956.7, y: 684.7 }, { x: 834.9, y: 692.0 }, { x: 708.2, y: 691.6 }, { x: 585.3, y: 684.5 }, { x: 982.9, y: 599.1 }] },
      { id: 'spiral_cliff_11', kind: 'poly', style: 'rock', points: [{ x: 585.3, y: 684.5 }, { x: 475.1, y: 671.5 }, { x: 386.6, y: 653.6 }, { x: 311.1, y: 626.6 }, { x: 236.6, y: 587.3 }, { x: 167.7, y: 538.3 }, { x: 108.7, y: 482.5 }, { x: 64.2, y: 422.5 }, { x: 38.5, y: 361.1 }, { x: 376.6, y: 551.5 }] },
      { id: 'spiral_cliff_12', kind: 'poly', style: 'rock', points: [{ x: 277.7, y: 263.2 }, { x: 38.5, y: 361.1 }, { x: 36.0, y: 300.9 }, { x: 61.2, y: 244.7 }, { x: 126.1, y: 191.0 }, { x: 232.1, y: 139.1 }, { x: 367.5, y: 92.9 }, { x: 521.1, y: 56.3 }, { x: 681.1, y: 33.4 }, { x: 330.2, y: 233.8 }] },
      { id: 'spiral_cliff_13', kind: 'poly', style: 'rock', points: [{ x: 1056.5, y: 181.8 }, { x: 681.1, y: 33.4 }, { x: 836.1, y: 28.0 }, { x: 974.5, y: 44.1 }, { x: 1085.0, y: 85.5 }, { x: 1162.5, y: 137.0 }, { x: 1212.2, y: 180.1 }, { x: 1238.2, y: 214.1 }, { x: 1244.0, y: 238.3 }, { x: 1102.7, y: 198.1 }] },
      { id: 'spiral_cliff_14', kind: 'poly', style: 'rock', points: [{ x: 1244.0, y: 238.3 }, { x: 1233.6, y: 251.9 }, { x: 1210.9, y: 254.2 }, { x: 1179.4, y: 244.6 }, { x: 1102.7, y: 198.1 }] },
      { id: 'spiral_cliff_15', kind: 'poly', style: 'rock', points: [{ x: 893.0, y: 165.8 }, { x: 688.3, y: 166.8 }, { x: 608.3, y: 149.5 }, { x: 681.1, y: 33.4 }] },
      { id: 'spiral_cliff_16', kind: 'poly', style: 'rock', points: [{ x: 779.0, y: 356.4 }, { x: 726.0, y: 380.0 }, { x: 710.3, y: 383.3 }, { x: 695.6, y: 379.7 }, { x: 681.7, y: 366.8 }, { x: 675.9, y: 350.0 }, { x: 683.5, y: 336.6 }, { x: 701.7, y: 326.3 }] },
      { id: 'spiral_cliff_17', kind: 'poly', style: 'rock', points: [{ x: 681.1, y: 33.4 }, { x: 1056.5, y: 181.8 }, { x: 1005.5, y: 172.1 }] },
      { id: 'spiral_cliff_18', kind: 'poly', style: 'rock', points: [{ x: 681.1, y: 33.4 }, { x: 1005.5, y: 172.1 }, { x: 950.7, y: 167.3 }] },
      { id: 'spiral_cliff_19', kind: 'poly', style: 'rock', points: [{ x: 681.1, y: 33.4 }, { x: 950.7, y: 167.3 }, { x: 893.0, y: 165.8 }] },
      { id: 'spiral_cliff_20', kind: 'poly', style: 'rock', points: [{ x: 681.1, y: 33.4 }, { x: 608.3, y: 149.5 }, { x: 580.8, y: 149.5 }] },
      { id: 'spiral_cliff_21', kind: 'poly', style: 'rock', points: [{ x: 681.1, y: 33.4 }, { x: 580.8, y: 149.5 }, { x: 545.9, y: 154.9 }] },
      { id: 'spiral_cliff_22', kind: 'poly', style: 'rock', points: [{ x: 681.1, y: 33.4 }, { x: 545.9, y: 154.9 }, { x: 501.5, y: 167.5 }] },
      { id: 'spiral_cliff_23', kind: 'poly', style: 'rock', points: [{ x: 681.1, y: 33.4 }, { x: 501.5, y: 167.5 }, { x: 388.5, y: 208.1 }] },
      { id: 'spiral_cliff_24', kind: 'poly', style: 'rock', points: [{ x: 681.1, y: 33.4 }, { x: 388.5, y: 208.1 }, { x: 330.2, y: 233.8 }] },
      { id: 'spiral_cliff_25', kind: 'poly', style: 'rock', points: [{ x: 798.7, y: 352.5 }, { x: 779.0, y: 356.4 }, { x: 701.7, y: 326.3 }] },
      { id: 'spiral_cliff_26', kind: 'poly', style: 'rock', points: [{ x: 38.5, y: 361.1 }, { x: 277.7, y: 263.2 }, { x: 236.6, y: 296.5 }] },
      { id: 'spiral_cliff_27', kind: 'poly', style: 'rock', points: [{ x: 38.5, y: 361.1 }, { x: 236.6, y: 296.5 }, { x: 212.2, y: 334.0 }] },
      { id: 'spiral_cliff_28', kind: 'poly', style: 'rock', points: [{ x: 38.5, y: 361.1 }, { x: 212.2, y: 334.0 }, { x: 209.7, y: 375.7 }] },
      { id: 'spiral_cliff_29', kind: 'poly', style: 'rock', points: [{ x: 38.5, y: 361.1 }, { x: 209.7, y: 375.7 }, { x: 234.7, y: 421.8 }] },
      { id: 'spiral_cliff_30', kind: 'poly', style: 'rock', points: [{ x: 38.5, y: 361.1 }, { x: 234.7, y: 421.8 }, { x: 273.3, y: 465.6 }] },
      { id: 'spiral_cliff_31', kind: 'poly', style: 'rock', points: [{ x: 38.5, y: 361.1 }, { x: 273.3, y: 465.6 }, { x: 308.7, y: 500.9 }] },
      { id: 'spiral_cliff_32', kind: 'poly', style: 'rock', points: [{ x: 38.5, y: 361.1 }, { x: 308.7, y: 500.9 }, { x: 342.6, y: 529.2 }] },
      { id: 'spiral_cliff_33', kind: 'poly', style: 'rock', points: [{ x: 38.5, y: 361.1 }, { x: 342.6, y: 529.2 }, { x: 376.6, y: 551.5 }] },
      { id: 'spiral_cliff_34', kind: 'poly', style: 'rock', points: [{ x: 585.3, y: 684.5 }, { x: 376.6, y: 551.5 }, { x: 412.2, y: 569.2 }] },
      { id: 'spiral_cliff_35', kind: 'poly', style: 'rock', points: [{ x: 585.3, y: 684.5 }, { x: 412.2, y: 569.2 }, { x: 451.1, y: 583.6 }] },
      { id: 'spiral_cliff_36', kind: 'poly', style: 'rock', points: [{ x: 585.3, y: 684.5 }, { x: 451.1, y: 583.6 }, { x: 544.9, y: 607.6 }] },
      { id: 'spiral_cliff_37', kind: 'poly', style: 'rock', points: [{ x: 585.3, y: 684.5 }, { x: 544.9, y: 607.6 }, { x: 606.2, y: 616.5 }] },
      { id: 'spiral_cliff_38', kind: 'poly', style: 'rock', points: [{ x: 585.3, y: 684.5 }, { x: 606.2, y: 616.5 }, { x: 679.1, y: 620.5 }] },
      { id: 'spiral_cliff_39', kind: 'poly', style: 'rock', points: [{ x: 585.3, y: 684.5 }, { x: 679.1, y: 620.5 }, { x: 758.4, y: 620.2 }] },
      { id: 'spiral_cliff_40', kind: 'poly', style: 'rock', points: [{ x: 585.3, y: 684.5 }, { x: 758.4, y: 620.2 }, { x: 838.9, y: 616.2 }] },
      { id: 'spiral_cliff_41', kind: 'poly', style: 'rock', points: [{ x: 585.3, y: 684.5 }, { x: 838.9, y: 616.2 }, { x: 915.5, y: 608.9 }] },
      { id: 'spiral_cliff_42', kind: 'poly', style: 'rock', points: [{ x: 585.3, y: 684.5 }, { x: 915.5, y: 608.9 }, { x: 982.9, y: 599.1 }] },
      { id: 'spiral_cliff_43', kind: 'poly', style: 'rock', points: [{ x: 839.4, y: 363.8 }, { x: 819.6, y: 355.1 }, { x: 921.0, y: 359.0 }] },
      { id: 'spiral_cliff_44', kind: 'poly', style: 'rock', points: [{ x: 1227.5, y: 557.5 }, { x: 982.9, y: 599.1 }, { x: 1036.2, y: 587.2 }] },
      { id: 'spiral_cliff_45', kind: 'poly', style: 'rock', points: [{ x: 1227.5, y: 557.5 }, { x: 1036.2, y: 587.2 }, { x: 1070.1, y: 573.9 }] },
      { id: 'spiral_cliff_46', kind: 'poly', style: 'rock', points: [{ x: 1227.5, y: 557.5 }, { x: 1070.1, y: 573.9 }, { x: 1089.2, y: 559.6 }] },
      { id: 'spiral_cliff_47', kind: 'poly', style: 'rock', points: [{ x: 1227.5, y: 557.5 }, { x: 1089.2, y: 559.6 }, { x: 1102.3, y: 544.4 }] },
      { id: 'spiral_cliff_48', kind: 'poly', style: 'rock', points: [{ x: 1227.5, y: 557.5 }, { x: 1102.3, y: 544.4 }, { x: 1110.6, y: 528.3 }] },
      { id: 'spiral_cliff_49', kind: 'poly', style: 'rock', points: [{ x: 1227.5, y: 557.5 }, { x: 1110.6, y: 528.3 }, { x: 1115.0, y: 511.0 }] },
      { id: 'spiral_cliff_50', kind: 'poly', style: 'rock', points: [{ x: 1227.5, y: 557.5 }, { x: 1115.0, y: 511.0 }, { x: 1116.5, y: 428.5 }] },
      { id: 'spiral_cliff_51', kind: 'poly', style: 'rock', points: [{ x: 1227.5, y: 557.5 }, { x: 1116.5, y: 428.5 }, { x: 1112.4, y: 396.8 }] },
      { id: 'spiral_cliff_52', kind: 'poly', style: 'rock', points: [{ x: 1227.5, y: 557.5 }, { x: 1112.4, y: 396.8 }, { x: 1099.3, y: 364.9 }] },
      { id: 'spiral_cliff_53', kind: 'poly', style: 'rock', points: [{ x: 855.3, y: 376.0 }, { x: 839.4, y: 363.8 }, { x: 921.0, y: 359.0 }] },
      { id: 'spiral_cliff_54', kind: 'poly', style: 'rock', points: [{ x: 1025.9, y: 197.3 }, { x: 1099.3, y: 364.9 }, { x: 1078.5, y: 333.8 }] },
      { id: 'spiral_cliff_55', kind: 'poly', style: 'rock', points: [{ x: 1025.9, y: 197.3 }, { x: 1078.5, y: 333.8 }, { x: 1051.5, y: 304.5 }] },
      { id: 'spiral_cliff_56', kind: 'poly', style: 'rock', points: [{ x: 1025.9, y: 197.3 }, { x: 1051.5, y: 304.5 }, { x: 1019.6, y: 278.1 }] },
      { id: 'spiral_cliff_57', kind: 'poly', style: 'rock', points: [{ x: 1025.9, y: 197.3 }, { x: 1019.6, y: 278.1 }, { x: 984.3, y: 255.6 }] },
      { id: 'spiral_cliff_58', kind: 'poly', style: 'rock', points: [{ x: 1025.9, y: 197.3 }, { x: 984.3, y: 255.6 }, { x: 946.8, y: 238.0 }] },
      { id: 'spiral_cliff_59', kind: 'poly', style: 'rock', points: [{ x: 1025.9, y: 197.3 }, { x: 946.8, y: 238.0 }, { x: 908.9, y: 226.4 }] },
      { id: 'spiral_cliff_60', kind: 'poly', style: 'rock', points: [{ x: 1025.9, y: 197.3 }, { x: 908.9, y: 226.4 }, { x: 862.3, y: 222.4 }] },
      { id: 'spiral_cliff_61', kind: 'poly', style: 'rock', points: [{ x: 866.1, y: 391.0 }, { x: 855.3, y: 376.0 }, { x: 921.0, y: 359.0 }] },
      { id: 'spiral_cliff_62', kind: 'poly', style: 'rock', points: [{ x: 586.6, y: 214.8 }, { x: 802.2, y: 226.0 }, { x: 734.6, y: 236.1 }] },
      { id: 'spiral_cliff_63', kind: 'poly', style: 'rock', points: [{ x: 586.6, y: 214.8 }, { x: 734.6, y: 236.1 }, { x: 665.3, y: 251.4 }] },
      { id: 'spiral_cliff_64', kind: 'poly', style: 'rock', points: [{ x: 586.6, y: 214.8 }, { x: 665.3, y: 251.4 }, { x: 600.2, y: 270.6 }] },
      { id: 'spiral_cliff_65', kind: 'poly', style: 'rock', points: [{ x: 586.6, y: 214.8 }, { x: 600.2, y: 270.6 }, { x: 545.1, y: 292.5 }] },
      { id: 'spiral_cliff_66', kind: 'poly', style: 'rock', points: [{ x: 586.6, y: 214.8 }, { x: 545.1, y: 292.5 }, { x: 506.0, y: 315.8 }] },
      { id: 'spiral_cliff_67', kind: 'poly', style: 'rock', points: [{ x: 870.9, y: 407.7 }, { x: 866.1, y: 391.0 }, { x: 921.0, y: 359.0 }] },
      { id: 'spiral_cliff_68', kind: 'poly', style: 'rock', points: [{ x: 425.0, y: 400.8 }, { x: 506.0, y: 315.8 }, { x: 488.8, y: 339.3 }] },
      { id: 'spiral_cliff_69', kind: 'poly', style: 'rock', points: [{ x: 425.0, y: 400.8 }, { x: 488.8, y: 339.3 }, { x: 495.6, y: 364.4 }] },
      { id: 'spiral_cliff_70', kind: 'poly', style: 'rock', points: [{ x: 425.0, y: 400.8 }, { x: 495.6, y: 364.4 }, { x: 521.4, y: 391.9 }] },
      { id: 'spiral_cliff_71', kind: 'poly', style: 'rock', points: [{ x: 425.0, y: 400.8 }, { x: 521.4, y: 391.9 }, { x: 561.5, y: 419.3 }] },
      { id: 'spiral_cliff_72', kind: 'poly', style: 'rock', points: [{ x: 425.0, y: 400.8 }, { x: 561.5, y: 419.3 }, { x: 611.3, y: 444.4 }] },
      { id: 'spiral_cliff_73', kind: 'poly', style: 'rock', points: [{ x: 868.8, y: 425.4 }, { x: 870.9, y: 407.7 }, { x: 921.0, y: 359.0 }] },
      { id: 'spiral_cliff_74', kind: 'poly', style: 'rock', points: [{ x: 832.5, y: 527.9 }, { x: 665.8, y: 464.9 }, { x: 720.4, y: 478.4 }] },
      { id: 'spiral_cliff_75', kind: 'poly', style: 'rock', points: [{ x: 832.5, y: 527.9 }, { x: 720.4, y: 478.4 }, { x: 770.3, y: 482.6 }] },
      { id: 'spiral_cliff_76', kind: 'poly', style: 'rock', points: [{ x: 832.5, y: 527.9 }, { x: 770.3, y: 482.6 }, { x: 810.9, y: 475.1 }] },
      { id: 'spiral_cliff_77', kind: 'poly', style: 'rock', points: [{ x: 832.5, y: 527.9 }, { x: 810.9, y: 475.1 }, { x: 839.8, y: 459.9 }] },
      { id: 'spiral_cliff_78', kind: 'poly', style: 'rock', points: [{ x: 832.5, y: 527.9 }, { x: 839.8, y: 459.9 }, { x: 858.8, y: 443.1 }] },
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
        points: [{ x: 1286.0, y: 726.0 }, { x: 1286.0, y: -6.0 }, { x: -6.0, y: -6.0 }, { x: -6.0, y: 726.0 }],
        holes: [[{ x: 814.3, y: 27.9 }, { x: 890.7, y: 35.4 }, { x: 946.9, y: 46.7 }, { x: 989.1, y: 61.2 }, { x: 1031.5, y: 85.9 }, { x: 1040.9, y: 82.6 }, { x: 1053.6, y: 83.0 }, { x: 1065.1, y: 88.2 }, { x: 1071.9, y: 94.8 }, { x: 1095.5, y: 142.1 }, { x: 1164.2, y: 264.9 }, { x: 1200.6, y: 340.3 }, { x: 1229.4, y: 417.0 }, { x: 1248.0, y: 505.7 }, { x: 1247.8, y: 564.8 }, { x: 1244.0, y: 576.8 }, { x: 1236.0, y: 586.5 }, { x: 1224.7, y: 592.3 }, { x: 1130.6, y: 618.0 }, { x: 997.0, y: 648.4 }, { x: 843.9, y: 674.4 }, { x: 668.8, y: 693.8 }, { x: 382.4, y: 673.2 }, { x: 126.2, y: 659.3 }, { x: 114.2, y: 656.3 }, { x: 104.2, y: 649.0 }, { x: 97.8, y: 638.4 }, { x: 95.9, y: 629.3 }, { x: 98.9, y: 584.4 }, { x: 95.8, y: 546.7 }, { x: 89.1, y: 508.1 }, { x: 80.3, y: 470.9 }, { x: 61.8, y: 410.5 }, { x: 56.8, y: 381.7 }, { x: 55.2, y: 335.2 }, { x: 56.3, y: 230.9 }, { x: 54.2, y: 179.5 }, { x: 47.4, y: 135.4 }, { x: 34.5, y: 105.2 }, { x: 33.0, y: 96.1 }, { x: 35.0, y: 84.1 }, { x: 43.7, y: 71.5 }, { x: 56.7, y: 64.4 }, { x: 97.7, y: 55.0 }, { x: 145.9, y: 47.6 }, { x: 269.7, y: 36.5 }, { x: 420.1, y: 31.1 }, { x: 507.3, y: 48.6 }, { x: 541.2, y: 51.2 }, { x: 571.9, y: 50.4 }, { x: 601.8, y: 46.8 }, { x: 707.0, y: 26.1 }]],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 520.4, y: 333.0 }, { x: 455.6, y: 317.6 }, { x: 325.2, y: 296.0 }, { x: 240.7, y: 336.2 }, { x: 203.3, y: 357.1 }, { x: 163.2, y: 382.8 }, { x: 185.3, y: 390.2 }, { x: 226.4, y: 400.2 }, { x: 350.8, y: 419.5 }, { x: 422.7, y: 388.7 }, { x: 461.6, y: 370.0 }, { x: 499.8, y: 347.4 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 677.4, y: 168.3 }, { x: 660.4, y: 148.4 }, { x: 642.8, y: 133.1 }, { x: 604.1, y: 110.2 }, { x: 587.7, y: 134.8 }, { x: 575.8, y: 157.0 }, { x: 557.5, y: 207.0 }, { x: 564.0, y: 251.4 }, { x: 567.9, y: 258.7 }, { x: 575.3, y: 262.8 }, { x: 587.6, y: 263.8 }, { x: 606.5, y: 262.1 }, { x: 633.3, y: 257.9 }, { x: 645.6, y: 248.3 }, { x: 655.2, y: 238.9 }, { x: 667.8, y: 219.6 }, { x: 674.1, y: 197.0 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 727.9, y: 473.4 }, { x: 716.2, y: 449.3 }, { x: 701.2, y: 432.5 }, { x: 683.8, y: 422.2 }, { x: 664.8, y: 417.8 }, { x: 645.4, y: 418.6 }, { x: 626.5, y: 423.9 }, { x: 609.0, y: 433.0 }, { x: 594.0, y: 445.2 }, { x: 573.3, y: 470.1 }, { x: 567.6, y: 481.8 }, { x: 564.8, y: 493.5 }, { x: 564.9, y: 506.1 }, { x: 568.0, y: 520.0 }, { x: 582.8, y: 554.2 }, { x: 601.1, y: 585.4 }, { x: 609.7, y: 595.3 }, { x: 618.7, y: 602.0 }, { x: 628.9, y: 605.7 }, { x: 640.7, y: 606.9 }, { x: 672.1, y: 603.4 }, { x: 690.0, y: 598.2 }, { x: 705.6, y: 589.7 }, { x: 718.6, y: 577.8 }, { x: 728.4, y: 562.8 }, { x: 734.7, y: 544.8 }, { x: 737.0, y: 523.8 }, { x: 734.8, y: 499.9 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 931.3, y: 266.2 }, { x: 869.8, y: 294.0 }, { x: 833.0, y: 312.7 }, { x: 801.8, y: 333.2 }, { x: 788.9, y: 344.5 }, { x: 1093.7, y: 339.8 }, { x: 1082.1, y: 307.0 }, { x: 1061.8, y: 270.6 }, { x: 1032.3, y: 264.1 }, { x: 1000.0, y: 261.0 }, { x: 966.0, y: 261.6 }],
      },
    ],
    spawns: [
      { x: 237.7, y: 280.8, angle: 0.194 },
      { x: 751.6, y: 214.0, angle: 2.223 },
      { x: 980.1, y: 396.9, angle: -3.034 },
      { x: 534.2, y: 584.7, angle: -1.131 },
    ],
    obstacles: [
      { id: 'zones_cliff_0', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: -6.0, y: -6.0 }, { x: 33.0, y: 96.1 }, { x: 34.5, y: 105.2 }, { x: 56.8, y: 381.7 }] },
      { id: 'zones_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 34.5, y: 105.2 }, { x: 47.4, y: 135.4 }, { x: 54.2, y: 179.5 }, { x: 56.8, y: 381.7 }] },
      { id: 'zones_cliff_2', kind: 'poly', style: 'rock', points: [{ x: 61.8, y: 410.5 }, { x: 80.3, y: 470.9 }, { x: 89.1, y: 508.1 }, { x: 95.8, y: 546.7 }, { x: 98.9, y: 584.4 }, { x: 95.9, y: 629.3 }, { x: -6.0, y: 726.0 }] },
      { id: 'zones_cliff_3', kind: 'poly', style: 'rock', points: [{ x: 126.2, y: 659.3 }, { x: 382.4, y: 673.2 }, { x: 668.8, y: 693.8 }, { x: -6.0, y: 726.0 }] },
      { id: 'zones_cliff_4', kind: 'poly', style: 'rock', points: [{ x: 1164.2, y: 264.9 }, { x: 1095.5, y: 142.1 }, { x: 1071.9, y: 94.8 }, { x: 1286.0, y: -6.0 }] },
      { id: 'zones_cliff_5', kind: 'poly', style: 'rock', points: [{ x: 1040.9, y: 82.6 }, { x: 1031.5, y: 85.9 }, { x: 989.1, y: 61.2 }] },
      { id: 'zones_cliff_6', kind: 'poly', style: 'rock', points: [{ x: 707.0, y: 26.1 }, { x: 601.8, y: 46.8 }, { x: 541.2, y: 51.2 }, { x: 507.3, y: 48.6 }, { x: 420.1, y: 31.1 }] },
      { id: 'zones_cliff_7', kind: 'poly', style: 'rock', points: [{ x: 35.0, y: 84.1 }, { x: 33.0, y: 96.1 }, { x: -6.0, y: -6.0 }] },
      { id: 'zones_cliff_8', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 56.8, y: 381.7 }, { x: 61.8, y: 410.5 }] },
      { id: 'zones_cliff_9', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 95.9, y: 629.3 }, { x: 97.8, y: 638.4 }] },
      { id: 'zones_cliff_10', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 97.8, y: 638.4 }, { x: 104.2, y: 649.0 }] },
      { id: 'zones_cliff_11', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 104.2, y: 649.0 }, { x: 114.2, y: 656.3 }] },
      { id: 'zones_cliff_12', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 114.2, y: 656.3 }, { x: 126.2, y: 659.3 }] },
      { id: 'zones_cliff_13', kind: 'poly', style: 'rock', points: [{ x: 1053.6, y: 83.0 }, { x: 1040.9, y: 82.6 }, { x: 989.1, y: 61.2 }] },
      { id: 'zones_cliff_14', kind: 'poly', style: 'rock', points: [{ x: 1053.6, y: 83.0 }, { x: 989.1, y: 61.2 }, { x: 946.9, y: 46.7 }, { x: 1286.0, y: -6.0 }] },
      { id: 'zones_cliff_15', kind: 'poly', style: 'rock', points: [{ x: 43.7, y: 71.5 }, { x: 35.0, y: 84.1 }, { x: -6.0, y: -6.0 }] },
      { id: 'zones_cliff_16', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: -6.0, y: 726.0 }, { x: 668.8, y: 693.8 }] },
      { id: 'zones_cliff_17', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 668.8, y: 693.8 }, { x: 843.9, y: 674.4 }] },
      { id: 'zones_cliff_18', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 843.9, y: 674.4 }, { x: 997.0, y: 648.4 }] },
      { id: 'zones_cliff_19', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 997.0, y: 648.4 }, { x: 1130.6, y: 618.0 }] },
      { id: 'zones_cliff_20', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1130.6, y: 618.0 }, { x: 1224.7, y: 592.3 }] },
      { id: 'zones_cliff_21', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1224.7, y: 592.3 }, { x: 1236.0, y: 586.5 }] },
      { id: 'zones_cliff_22', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1236.0, y: 586.5 }, { x: 1244.0, y: 576.8 }] },
      { id: 'zones_cliff_23', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1244.0, y: 576.8 }, { x: 1247.8, y: 564.8 }] },
      { id: 'zones_cliff_24', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1247.8, y: 564.8 }, { x: 1248.0, y: 505.7 }, { x: 1286.0, y: -6.0 }] },
      { id: 'zones_cliff_25', kind: 'poly', style: 'rock', points: [{ x: 56.7, y: 64.4 }, { x: 43.7, y: 71.5 }, { x: -6.0, y: -6.0 }] },
      { id: 'zones_cliff_26', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1248.0, y: 505.7 }, { x: 1229.4, y: 417.0 }] },
      { id: 'zones_cliff_27', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1229.4, y: 417.0 }, { x: 1200.6, y: 340.3 }] },
      { id: 'zones_cliff_28', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1200.6, y: 340.3 }, { x: 1164.2, y: 264.9 }] },
      { id: 'zones_cliff_29', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1071.9, y: 94.8 }, { x: 1065.1, y: 88.2 }] },
      { id: 'zones_cliff_30', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1065.1, y: 88.2 }, { x: 1053.6, y: 83.0 }] },
      { id: 'zones_cliff_31', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 946.9, y: 46.7 }, { x: 890.7, y: 35.4 }] },
      { id: 'zones_cliff_32', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 890.7, y: 35.4 }, { x: 814.3, y: 27.9 }] },
      { id: 'zones_cliff_33', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 814.3, y: 27.9 }, { x: 707.0, y: 26.1 }] },
      { id: 'zones_cliff_34', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 707.0, y: 26.1 }, { x: 420.1, y: 31.1 }] },
      { id: 'zones_cliff_35', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 420.1, y: 31.1 }, { x: 269.7, y: 36.5 }, { x: -6.0, y: -6.0 }] },
      { id: 'zones_cliff_36', kind: 'poly', style: 'rock', points: [{ x: 97.7, y: 55.0 }, { x: 56.7, y: 64.4 }, { x: -6.0, y: -6.0 }] },
      { id: 'zones_cliff_37', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 269.7, y: 36.5 }, { x: 145.9, y: 47.6 }] },
      { id: 'zones_cliff_38', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 145.9, y: 47.6 }, { x: 97.7, y: 55.0 }] },
      { id: 'zones_obs_0', kind: 'poly', style: 'rock', points: [{ x: 499.8, y: 347.4 }, { x: 461.6, y: 370.0 }, { x: 422.7, y: 388.7 }, { x: 350.8, y: 419.5 }, { x: 226.4, y: 400.2 }, { x: 185.3, y: 390.2 }, { x: 163.2, y: 382.8 }, { x: 203.3, y: 357.1 }, { x: 240.7, y: 336.2 }, { x: 325.2, y: 296.0 }, { x: 455.6, y: 317.6 }, { x: 520.4, y: 333.0 }] },
      { id: 'zones_obs_1', kind: 'poly', style: 'rock', points: [{ x: 674.1, y: 197.0 }, { x: 667.8, y: 219.6 }, { x: 655.2, y: 238.9 }, { x: 645.6, y: 248.3 }, { x: 633.3, y: 257.9 }, { x: 606.5, y: 262.1 }, { x: 587.6, y: 263.8 }, { x: 575.3, y: 262.8 }, { x: 567.9, y: 258.7 }, { x: 564.0, y: 251.4 }, { x: 557.5, y: 207.0 }, { x: 575.8, y: 157.0 }, { x: 587.7, y: 134.8 }, { x: 604.1, y: 110.2 }, { x: 642.8, y: 133.1 }, { x: 660.4, y: 148.4 }, { x: 677.4, y: 168.3 }] },
      { id: 'zones_obs_2', kind: 'poly', style: 'rock', points: [{ x: 716.2, y: 449.3 }, { x: 727.9, y: 473.4 }, { x: 734.8, y: 499.9 }, { x: 737.0, y: 523.8 }, { x: 734.7, y: 544.8 }, { x: 728.4, y: 562.8 }, { x: 718.6, y: 577.8 }, { x: 705.6, y: 589.7 }, { x: 690.0, y: 598.2 }, { x: 672.1, y: 603.4 }, { x: 640.7, y: 606.9 }, { x: 628.9, y: 605.7 }, { x: 618.7, y: 602.0 }, { x: 609.7, y: 595.3 }, { x: 601.1, y: 585.4 }, { x: 582.8, y: 554.2 }, { x: 568.0, y: 520.0 }, { x: 564.9, y: 506.1 }, { x: 564.8, y: 493.5 }, { x: 567.6, y: 481.8 }] },
      { id: 'zones_obs_3', kind: 'poly', style: 'rock', points: [{ x: 716.2, y: 449.3 }, { x: 567.6, y: 481.8 }, { x: 573.3, y: 470.1 }, { x: 594.0, y: 445.2 }, { x: 609.0, y: 433.0 }, { x: 626.5, y: 423.9 }, { x: 645.4, y: 418.6 }, { x: 664.8, y: 417.8 }, { x: 683.8, y: 422.2 }, { x: 701.2, y: 432.5 }] },
      { id: 'zones_obs_4', kind: 'poly', style: 'rock', points: [{ x: 966.0, y: 261.6 }, { x: 1000.0, y: 261.0 }, { x: 1032.3, y: 264.1 }, { x: 1061.8, y: 270.6 }, { x: 1082.1, y: 307.0 }, { x: 1093.7, y: 339.8 }, { x: 788.9, y: 344.5 }, { x: 801.8, y: 333.2 }, { x: 833.0, y: 312.7 }, { x: 869.8, y: 294.0 }, { x: 931.3, y: 266.2 }] },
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
        points: [{ x: 1286.0, y: 726.0 }, { x: 1286.0, y: -6.0 }, { x: -6.0, y: -6.0 }, { x: -6.0, y: 726.0 }],
        holes: [[{ x: 678.8, y: 23.1 }, { x: 1072.1, y: 99.7 }, { x: 1083.2, y: 96.0 }, { x: 1095.9, y: 96.3 }, { x: 1104.7, y: 99.8 }, { x: 1112.2, y: 105.7 }, { x: 1117.6, y: 113.5 }, { x: 1120.4, y: 122.6 }, { x: 1147.7, y: 318.6 }, { x: 1193.8, y: 398.5 }, { x: 1232.5, y: 480.8 }, { x: 1243.7, y: 515.5 }, { x: 1247.8, y: 543.1 }, { x: 1245.3, y: 560.2 }, { x: 1239.3, y: 571.2 }, { x: 1224.0, y: 581.8 }, { x: 1117.1, y: 607.1 }, { x: 961.1, y: 641.8 }, { x: 709.4, y: 693.8 }, { x: 414.8, y: 674.0 }, { x: 155.9, y: 660.9 }, { x: 143.9, y: 658.0 }, { x: 136.2, y: 652.8 }, { x: 127.5, y: 640.2 }, { x: 125.7, y: 624.9 }, { x: 137.1, y: 584.1 }, { x: 144.4, y: 544.6 }, { x: 163.7, y: 395.1 }, { x: 138.2, y: 359.7 }, { x: 24.8, y: 215.4 }, { x: 22.0, y: 202.2 }, { x: 22.0, y: 134.6 }, { x: 24.6, y: 122.0 }, { x: 29.7, y: 113.7 }, { x: 37.1, y: 107.4 }, { x: 49.2, y: 102.9 }, { x: 317.8, y: 60.8 }, { x: 532.4, y: 22.5 }]],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 458.0, y: 231.6 }, { x: 418.3, y: 146.4 }, { x: 397.8, y: 107.3 }, { x: 285.2, y: 212.6 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 558.2, y: 592.3 }, { x: 566.0, y: 531.6 }, { x: 587.0, y: 429.3 }, { x: 315.5, y: 574.2 }, { x: 407.5, y: 582.3 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 406.5, y: 407.9 }, { x: 386.7, y: 381.3 }, { x: 280.7, y: 267.9 }, { x: 257.2, y: 358.8 }, { x: 251.2, y: 390.5 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 796.3, y: 267.0 }, { x: 793.9, y: 253.7 }, { x: 781.0, y: 220.3 }, { x: 727.0, y: 115.2 }, { x: 632.2, y: 263.6 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 1018.4, y: 569.9 }, { x: 1034.5, y: 522.2 }, { x: 1065.3, y: 442.3 }, { x: 800.6, y: 545.9 }],
      },
      {
        style: 'rock',
        isInterior: true,
        points: [{ x: 1069.7, y: 359.6 }, { x: 926.6, y: 295.4 }, { x: 865.0, y: 342.9 }, { x: 787.0, y: 397.8 }],
      },
    ],
    spawns: [
      { x: 114.4, y: 169.1, angle: 0.348 },
      { x: 949.1, y: 165.7, angle: 2.580 },
      { x: 1141.6, y: 509.1, angle: -2.853 },
      { x: 434.8, y: 622.4, angle: -0.907 },
    ],
    obstacles: [
      { id: 'edgy_cliff_0', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: -6.0 }, { x: 22.0, y: 134.6 }, { x: 22.0, y: 202.2 }, { x: -6.0, y: 726.0 }] },
      { id: 'edgy_cliff_1', kind: 'poly', style: 'rock', points: [{ x: 24.8, y: 215.4 }, { x: 163.7, y: 395.1 }, { x: 144.4, y: 544.6 }, { x: 137.1, y: 584.1 }, { x: 125.7, y: 624.9 }] },
      { id: 'edgy_cliff_2', kind: 'poly', style: 'rock', points: [{ x: 24.8, y: 215.4 }, { x: 125.7, y: 624.9 }, { x: 127.5, y: 640.2 }, { x: -6.0, y: 726.0 }] },
      { id: 'edgy_cliff_3', kind: 'poly', style: 'rock', points: [{ x: 155.9, y: 660.9 }, { x: 414.8, y: 674.0 }, { x: 709.4, y: 693.8 }, { x: -6.0, y: 726.0 }] },
      { id: 'edgy_cliff_4', kind: 'poly', style: 'rock', points: [{ x: 1193.8, y: 398.5 }, { x: 1147.7, y: 318.6 }, { x: 1120.4, y: 122.6 }] },
      { id: 'edgy_cliff_5', kind: 'poly', style: 'rock', points: [{ x: 1083.2, y: 96.0 }, { x: 1072.1, y: 99.7 }, { x: 678.8, y: 23.1 }] },
      { id: 'edgy_cliff_6', kind: 'poly', style: 'rock', points: [{ x: 532.4, y: 22.5 }, { x: 317.8, y: 60.8 }, { x: 49.2, y: 102.9 }, { x: -6.0, y: -6.0 }] },
      { id: 'edgy_cliff_7', kind: 'poly', style: 'rock', points: [{ x: 24.6, y: 122.0 }, { x: 22.0, y: 134.6 }, { x: -6.0, y: -6.0 }] },
      { id: 'edgy_cliff_8', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 22.0, y: 202.2 }, { x: 24.8, y: 215.4 }] },
      { id: 'edgy_cliff_9', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 127.5, y: 640.2 }, { x: 136.2, y: 652.8 }] },
      { id: 'edgy_cliff_10', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 136.2, y: 652.8 }, { x: 143.9, y: 658.0 }] },
      { id: 'edgy_cliff_11', kind: 'poly', style: 'rock', points: [{ x: -6.0, y: 726.0 }, { x: 143.9, y: 658.0 }, { x: 155.9, y: 660.9 }] },
      { id: 'edgy_cliff_12', kind: 'poly', style: 'rock', points: [{ x: 1232.5, y: 480.8 }, { x: 1193.8, y: 398.5 }, { x: 1120.4, y: 122.6 }] },
      { id: 'edgy_cliff_13', kind: 'poly', style: 'rock', points: [{ x: 1095.9, y: 96.3 }, { x: 1083.2, y: 96.0 }, { x: 678.8, y: 23.1 }, { x: 1286.0, y: -6.0 }] },
      { id: 'edgy_cliff_14', kind: 'poly', style: 'rock', points: [{ x: 29.7, y: 113.7 }, { x: 24.6, y: 122.0 }, { x: -6.0, y: -6.0 }] },
      { id: 'edgy_cliff_15', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: -6.0, y: 726.0 }, { x: 709.4, y: 693.8 }] },
      { id: 'edgy_cliff_16', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 709.4, y: 693.8 }, { x: 961.1, y: 641.8 }] },
      { id: 'edgy_cliff_17', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 961.1, y: 641.8 }, { x: 1117.1, y: 607.1 }] },
      { id: 'edgy_cliff_18', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1117.1, y: 607.1 }, { x: 1224.0, y: 581.8 }] },
      { id: 'edgy_cliff_19', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1224.0, y: 581.8 }, { x: 1239.3, y: 571.2 }] },
      { id: 'edgy_cliff_20', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1239.3, y: 571.2 }, { x: 1245.3, y: 560.2 }] },
      { id: 'edgy_cliff_21', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1245.3, y: 560.2 }, { x: 1247.8, y: 543.1 }] },
      { id: 'edgy_cliff_22', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: 726.0 }, { x: 1247.8, y: 543.1 }, { x: 1243.7, y: 515.5 }, { x: 1286.0, y: -6.0 }] },
      { id: 'edgy_cliff_23', kind: 'poly', style: 'rock', points: [{ x: 1243.7, y: 515.5 }, { x: 1232.5, y: 480.8 }, { x: 1120.4, y: 122.6 }, { x: 1286.0, y: -6.0 }] },
      { id: 'edgy_cliff_24', kind: 'poly', style: 'rock', points: [{ x: 37.1, y: 107.4 }, { x: 29.7, y: 113.7 }, { x: -6.0, y: -6.0 }] },
      { id: 'edgy_cliff_25', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1120.4, y: 122.6 }, { x: 1112.2, y: 105.7 }] },
      { id: 'edgy_cliff_26', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 1112.2, y: 105.7 }, { x: 1095.9, y: 96.3 }] },
      { id: 'edgy_cliff_27', kind: 'poly', style: 'rock', points: [{ x: 1286.0, y: -6.0 }, { x: 678.8, y: 23.1 }, { x: 532.4, y: 22.5 }, { x: -6.0, y: -6.0 }] },
      { id: 'edgy_cliff_28', kind: 'poly', style: 'rock', points: [{ x: 49.2, y: 102.9 }, { x: 37.1, y: 107.4 }, { x: -6.0, y: -6.0 }] },
      { id: 'edgy_obs_0', kind: 'poly', style: 'rock', points: [{ x: 285.2, y: 212.6 }, { x: 397.8, y: 107.3 }, { x: 418.3, y: 146.4 }, { x: 458.0, y: 231.6 }] },
      { id: 'edgy_obs_1', kind: 'poly', style: 'rock', points: [{ x: 566.0, y: 531.6 }, { x: 558.2, y: 592.3 }, { x: 407.5, y: 582.3 }, { x: 315.5, y: 574.2 }] },
      { id: 'edgy_obs_2', kind: 'poly', style: 'rock', points: [{ x: 566.0, y: 531.6 }, { x: 315.5, y: 574.2 }, { x: 587.0, y: 429.3 }] },
      { id: 'edgy_obs_3', kind: 'poly', style: 'rock', points: [{ x: 251.2, y: 390.5 }, { x: 257.2, y: 358.8 }, { x: 280.7, y: 267.9 }, { x: 386.7, y: 381.3 }, { x: 406.5, y: 407.9 }] },
      { id: 'edgy_obs_4', kind: 'poly', style: 'rock', points: [{ x: 632.2, y: 263.6 }, { x: 727.0, y: 115.2 }, { x: 781.0, y: 220.3 }, { x: 793.9, y: 253.7 }, { x: 796.3, y: 267.0 }] },
      { id: 'edgy_obs_5', kind: 'poly', style: 'rock', points: [{ x: 1018.4, y: 569.9 }, { x: 800.6, y: 545.9 }, { x: 1065.3, y: 442.3 }] },
      { id: 'edgy_obs_6', kind: 'poly', style: 'rock', points: [{ x: 1069.7, y: 359.6 }, { x: 787.0, y: 397.8 }, { x: 865.0, y: 342.9 }] },
      { id: 'edgy_obs_7', kind: 'poly', style: 'rock', points: [{ x: 1069.7, y: 359.6 }, { x: 865.0, y: 342.9 }, { x: 926.6, y: 295.4 }] },
    ],
  },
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
