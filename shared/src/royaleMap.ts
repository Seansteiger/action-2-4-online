import type { RotatingObstacleDef, ShortcutGateDef } from './maps.js';
import { ensureClockwise } from './maps.js';
import type { RoyalePickupKind, Vec2 } from './types.js';

export interface RoyaleObstacleDef {
  id: string;
  points: Vec2[];
  style: 'quarry' | 'steel' | 'ruin' | 'crystal' | 'citadel';
}

export interface RoyaleBushDef {
  id: string;
  x: number;
  y: number;
  radius: number;
}

export interface RoyaleWaterZoneDef {
  id: string;
  points: Vec2[];
}

export interface RoyaleBoostStripDef {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  dirX: number;
  dirY: number;
  boostSpeed: number;
}

export interface RoyaleCrateDef {
  id: string;
  x: number;
  y: number;
  size: number;
  angle: number;
}

export interface RoyaleBarrelDef {
  id: string;
  x: number;
  y: number;
  radius: number;
}

export interface RoyalePickupDef {
  id: string;
  kind: RoyalePickupKind;
  x: number;
  y: number;
}

export const ROYALE_RIM_VERTICES: readonly Vec2[] = [
  { x: 340, y: 120 }, { x: 960, y: 80 }, { x: 1460, y: 175 },
  { x: 1940, y: 85 }, { x: 2660, y: 110 }, { x: 3120, y: 240 },
  { x: 3290, y: 660 }, { x: 3220, y: 1080 }, { x: 3300, y: 1560 },
  { x: 3060, y: 1980 }, { x: 2540, y: 2110 }, { x: 1980, y: 2020 },
  { x: 1520, y: 2115 }, { x: 880, y: 2085 }, { x: 360, y: 1960 },
  { x: 125, y: 1580 }, { x: 205, y: 1120 }, { x: 115, y: 640 },
  { x: 195, y: 270 },
];

function convexHull(points: Vec2[]): Vec2[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Vec2, a: Vec2, b: Vec2) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper: Vec2[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const point = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return ensureClockwise([...lower, ...upper]);
}

export function buildRimWallPolygons(rim: readonly Vec2[], thickness = 160): Vec2[][] {
  if (rim.length < 3 || !Number.isFinite(thickness) || thickness <= 0) return [];
  const walls: Vec2[][] = [];
  const normals = rim.map((a, i) => {
    const b = rim[(i + 1) % rim.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.y - a.y) / length, y: -(b.x - a.x) / length };
  });
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i];
    const b = rim[(i + 1) % rim.length];
    const n = normals[i];
    walls.push(ensureClockwise([
      a, b,
      { x: b.x + n.x * thickness, y: b.y + n.y * thickness },
      { x: a.x + n.x * thickness, y: a.y + n.y * thickness },
    ]));
    const prev = normals[(i + rim.length - 1) % rim.length];
    const v = rim[i];
    walls.push(convexHull([
      v,
      { x: v.x + prev.x * thickness, y: v.y + prev.y * thickness },
      { x: v.x + n.x * thickness, y: v.y + n.y * thickness },
      { x: v.x + (prev.x + n.x) * thickness, y: v.y + (prev.y + n.y) * thickness },
    ]));
  }
  return walls;
}

const poly = (id: string, style: RoyaleObstacleDef['style'], points: Vec2[]): RoyaleObstacleDef => ({
  id, style, points: ensureClockwise(points),
});

export const ROYALE_OBSTACLES: readonly RoyaleObstacleDef[] = [
  poly('quarry-a', 'quarry', [{x:540,y:280},{x:690,y:315},{x:650,y:455},{x:500,y:420}]),
  poly('quarry-b', 'quarry', [{x:980,y:400},{x:1120,y:365},{x:1160,y:500},{x:1015,y:545}]),
  poly('quarry-c', 'quarry', [{x:720,y:690},{x:855,y:655},{x:900,y:795},{x:760,y:830}]),
  poly('quarry-d', 'quarry', [{x:350,y:830},{x:485,y:790},{x:535,y:930},{x:395,y:965}]),
  poly('foundry-a', 'steel', [{x:2130,y:285},{x:2310,y:330},{x:2270,y:365},{x:2090,y:320}]),
  poly('foundry-b', 'steel', [{x:2930,y:390},{x:3090,y:455},{x:3065,y:495},{x:2905,y:430}]),
  poly('foundry-c', 'steel', [{x:2180,y:825},{x:2340,y:770},{x:2355,y:815},{x:2195,y:870}]),
  poly('foundry-d', 'steel', [{x:2980,y:760},{x:3020,y:620},{x:3060,y:635},{x:3020,y:775}]),
  poly('oasis-ruin-a', 'ruin', [{x:330,y:1290},{x:470,y:1250},{x:490,y:1290},{x:350,y:1330}]),
  poly('oasis-ruin-b', 'ruin', [{x:800,y:1430},{x:950,y:1390},{x:970,y:1430},{x:820,y:1470}]),
  poly('oasis-ruin-c', 'ruin', [{x:420,y:1780},{x:460,y:1640},{x:500,y:1650},{x:460,y:1790}]),
  poly('oasis-ruin-d', 'ruin', [{x:1030,y:1810},{x:1180,y:1760},{x:1195,y:1800},{x:1045,y:1850}]),
  poly('dune-crystal-a', 'crystal', [{x:2200,y:1270},{x:2260,y:1190},{x:2325,y:1280},{x:2260,y:1360}]),
  poly('dune-crystal-b', 'crystal', [{x:2930,y:1390},{x:2995,y:1310},{x:3060,y:1400},{x:2995,y:1480}]),
  poly('dune-crystal-c', 'crystal', [{x:2460,y:1800},{x:2520,y:1720},{x:2585,y:1810},{x:2520,y:1890}]),
  // Eight beveled bunker faces leave four broad diagonal approach chutes.
  poly('citadel-nw', 'citadel', [{x:1515,y:900},{x:1570,y:850},{x:1635,y:875},{x:1585,y:925}]),
  poly('citadel-n', 'citadel', [{x:1635,y:875},{x:1690,y:855},{x:1710,y:900},{x:1660,y:920}]),
  poly('citadel-ne', 'citadel', [{x:1765,y:875},{x:1830,y:850},{x:1885,y:900},{x:1815,y:925}]),
  poly('citadel-e', 'citadel', [{x:1840,y:940},{x:1885,y:900},{x:1905,y:990},{x:1865,y:1020}]),
  poly('citadel-se', 'citadel', [{x:1840,y:1260},{x:1885,y:1300},{x:1820,y:1350},{x:1770,y:1325}]),
  poly('citadel-s', 'citadel', [{x:1660,y:1280},{x:1710,y:1300},{x:1690,y:1345},{x:1635,y:1325}]),
  poly('citadel-sw', 'citadel', [{x:1515,y:1300},{x:1585,y:1275},{x:1635,y:1325},{x:1570,y:1350}]),
  poly('citadel-w', 'citadel', [{x:1495,y:990},{x:1535,y:1020},{x:1515,y:1155},{x:1475,y:1120}]),
];

export const ROYALE_BIOMES = [
  { id: 'quarry', name: 'The Quarry', x: 150, y: 120, width: 1200, height: 900, style: 'quarry' },
  { id: 'foundry', name: 'Ricochet Foundry', x: 1950, y: 120, width: 1300, height: 900, style: 'steel' },
  { id: 'oasis', name: 'Oasis Canopy', x: 150, y: 1120, width: 1200, height: 960, style: 'ruin' },
  { id: 'outpost', name: 'Dune Outpost', x: 1950, y: 1120, width: 1300, height: 960, style: 'crystal' },
  { id: 'citadel', name: 'Central Citadel', x: 1450, y: 820, width: 500, height: 560, style: 'citadel' },
] as const;

export const ROYALE_BUSHES: readonly RoyaleBushDef[] = [
  {id:'bush-1',x:250,y:1450,radius:90},{id:'bush-2',x:600,y:1190,radius:105},
  {id:'bush-3',x:750,y:1630,radius:120},{id:'bush-4',x:1110,y:1310,radius:90},
  {id:'bush-5',x:1160,y:1910,radius:100},{id:'bush-6',x:920,y:1970,radius:80},
  {id:'bush-7',x:1320,y:1050,radius:75},{id:'bush-8',x:1370,y:1460,radius:85},
  {id:'bush-9',x:1380,y:750,radius:75},{id:'bush-10',x:740,y:1000,radius:80},
  {id:'bush-11',x:310,y:1030,radius:75},{id:'bush-12',x:1870,y:1480,radius:80},
  {id:'bush-13',x:1900,y:650,radius:80},{id:'bush-14',x:1420,y:1860,radius:90},
];

export const ROYALE_WATER_ZONES: readonly RoyaleWaterZoneDef[] = [
  { id: 'oasis-pool-a', points: [{x:470,y:1490},{x:560,y:1430},{x:690,y:1450},{x:755,y:1525},{x:700,y:1600},{x:555,y:1610},{x:460,y:1550}] },
  { id: 'oasis-pool-b', points: [{x:930,y:1690},{x:1010,y:1630},{x:1140,y:1660},{x:1200,y:1730},{x:1150,y:1810},{x:1020,y:1830},{x:925,y:1770}] },
];

export const ROYALE_BOOST_STRIPS: readonly RoyaleBoostStripDef[] = [
  {id:'boost-east-a',x:3150,y:700,width:230,height:72,angle:Math.PI/2,dirX:0,dirY:1,boostSpeed:1.45},
  {id:'boost-east-b',x:3150,y:1500,width:230,height:72,angle:Math.PI/2,dirX:0,dirY:1,boostSpeed:1.45},
  {id:'boost-south-a',x:2200,y:2050,width:250,height:72,angle:0,dirX:1,dirY:0,boostSpeed:1.45},
  {id:'boost-south-b',x:2920,y:2020,width:250,height:72,angle:0,dirX:1,dirY:0,boostSpeed:1.45},
];

const gearArms = (length: number, width: number): Vec2[] => [
  {x:-length/2,y:-width/2},{x:length/2,y:-width/2},
  {x:length/2,y:width/2},{x:-length/2,y:width/2},
];
export const ROYALE_ROTATORS: readonly RotatingObstacleDef[] = [
  { id:'foundry-gear', pivot:{x:2640,y:540}, angularSpeed:0.45, initialAngle:0,
    localPolygons:[gearArms(260,34), gearArms(260,34).map(p=>({x:-p.y,y:p.x}))] },
];

export const ROYALE_GATES: readonly ShortcutGateDef[] = [
  {id:'citadel-ne-door',polygon:ensureClockwise([{x:1720,y:960},{x:1805,y:1000},{x:1785,y:1040},{x:1700,y:1000}]),center:{x:1752,y:1000},normal:{x:0.43,y:-0.9}},
  {id:'citadel-sw-door',polygon:ensureClockwise([{x:1595,y:1180},{x:1680,y:1220},{x:1660,y:1260},{x:1575,y:1220}]),center:{x:1627,y:1220},normal:{x:-0.43,y:0.9}},
];

export const ROYALE_SPAWNS = [
  {x:700,y:180,angle:Math.PI/2},{x:1250,y:380,angle:Math.PI},
  {x:2700,y:190,angle:Math.PI/2},{x:3170,y:500,angle:Math.PI},
  {x:3090,y:1770,angle:-Math.PI/2},{x:2700,y:2020,angle:-Math.PI/2},
  {x:1200,y:2020,angle:-Math.PI/2},  {x:300,y:1700,angle:0},
  {x:260,y:750,angle:0},{x:2050,y:195,angle:Math.PI/2},
] as const;

export const ROYALE_INITIAL_CRATES: readonly RoyaleCrateDef[] = [
  [1340,520],[1430,680],[1940,500],[2050,950],[2200,1060],[1250,1120],
  [1450,1450],[1710,1470],[1940,1450],[2300,1600],[2800,1100],[3040,1080],
  [520,1050],[900,1080],[640,1350],[870,1880],[1210,1560],[2350,950],
  [2780,900],[2170,1840],[2880,1780],[1530,760],[1870,820],[1600,1510],
].map(([x,y],i)=>({id:`crate-${i+1}`,x,y,size:52,angle:(i%4)*Math.PI/4}));

export const ROYALE_INITIAL_BARRELS: readonly RoyaleBarrelDef[] = [
  {id:'barrel-1',x:1440,y:960,radius:18},{id:'barrel-2',x:1900,y:1120,radius:18},
  {id:'barrel-3',x:1320,y:700,radius:18},{id:'barrel-4',x:2040,y:650,radius:18},
  {id:'barrel-5',x:2470,y:740,radius:18},{id:'barrel-6',x:2990,y:570,radius:18},
  {id:'barrel-7',x:1140,y:1210,radius:18},{id:'barrel-8',x:1260,y:1900,radius:18},
  {id:'barrel-9',x:2080,y:1550,radius:18},{id:'barrel-10',x:3060,y:1690,radius:18},
  {id:'barrel-11',x:2260,y:1130,radius:18},{id:'barrel-12',x:1760,y:1440,radius:18},
];

export const ROYALE_INITIAL_PICKUPS: readonly RoyalePickupDef[] = [
  {id:'loot-1',kind:'sniper',x:460,y:570},{id:'loot-2',kind:'emp_mine',x:880,y:900},
  {id:'loot-3',kind:'decoy_flare',x:700,y:1740},{id:'loot-4',kind:'shield',x:1170,y:1550},
  {id:'loot-5',kind:'ricochet',x:2460,y:340},{id:'loot-6',kind:'overdrive',x:3000,y:950},
  {id:'loot-7',kind:'emp_mine',x:2390,y:1770},{id:'loot-8',kind:'shield',x:2820,y:1510},
];

export interface SniperLaserTrace {
  segments: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  hitPoint: Vec2 | null;
}

function rayPolygonHit(
  ox: number, oy: number, dx: number, dy: number, maxDist: number, polygon: ReadonlyArray<Vec2>
): { distance: number; point: Vec2; nx: number; ny: number } | null {
  let best: { distance: number; point: Vec2; nx: number; ny: number } | null = null;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const denominator = dx * ey - dy * ex;
    if (Math.abs(denominator) < 1e-9) continue;
    const ax = a.x - ox;
    const ay = a.y - oy;
    const t = (ax * ey - ay * ex) / denominator;
    const u = (ax * dy - ay * dx) / denominator;
    if (t <= 0.1 || t > maxDist || u < 0 || u > 1 || (best && t >= best.distance)) continue;
    const length = Math.hypot(ex, ey) || 1;
    best = {distance:t,point:{x:ox+dx*t,y:oy+dy*t},nx:ey/length,ny:-ex/length};
  }
  return best;
}

export function traceSniperLaser(
  startX: number,
  startY: number,
  angle: number,
  maxDist: number,
  bounceStubPx: number,
  solidPolys: ReadonlyArray<ReadonlyArray<Vec2>>
): SniperLaserTrace {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let nearest: ReturnType<typeof rayPolygonHit> = null;
  for (const polygon of solidPolys) {
    const hit = rayPolygonHit(startX,startY,dx,dy,maxDist,polygon);
    if (hit && (!nearest || hit.distance < nearest.distance)) nearest = hit;
  }
  const end = nearest?.point ?? {x:startX+dx*maxDist,y:startY+dy*maxDist};
  const segments = [{x1:startX,y1:startY,x2:end.x,y2:end.y}];
  if (!nearest) return {segments,hitPoint:null};
  const dot = dx*nearest.nx + dy*nearest.ny;
  const rx = dx - 2*dot*nearest.nx;
  const ry = dy - 2*dot*nearest.ny;
  const stub = Math.max(0,bounceStubPx);
  let reflectedDist = stub;
  for (const polygon of solidPolys) {
    const hit = rayPolygonHit(end.x+rx*0.1,end.y+ry*0.1,rx,ry,stub,polygon);
    if (hit) reflectedDist = Math.min(reflectedDist,hit.distance);
  }
  segments.push({x1:end.x,y1:end.y,x2:end.x+rx*reflectedDist,y2:end.y+ry*reflectedDist});
  return {segments,hitPoint:end};
}
