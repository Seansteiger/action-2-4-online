import assert from 'node:assert/strict';
import Matter from 'matter-js';
import {
  ALL_TANK_MAP_IDS,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  buildTaperedCapsuleVertices,
  collideCirclePolygon,
  DEFAULT_ROOM_SETTINGS,
  ROYALE_CONFIG,
  ROYALE_BOOST_STRIPS,
  ROYALE_GATES,
  ROYALE_INITIAL_BARRELS,
  ROYALE_INITIAL_CRATES,
  ROYALE_MAX_PLAYERS,
  ROYALE_OBSTACLES,
  ROYALE_RIM_VERTICES,
  ROYALE_ROTATORS,
  ROYALE_SPAWNS,
  buildRimWallPolygons,
  DEFAULT_TANK_CUSTOMIZATION,
  MAX_PLAYERS,
  distanceToTrackCenterline,
  ensureClockwise,
  getTankBulletSpeed,
  getTankTurnRate,
  lerpAngle,
  PHYSICS_TICK_MS,
  PLAYER_COLOR_NAMES,
  PLAYER_COLORS,
  RACE_TRACKS,
  SOCCER_GOAL_HEIGHTS,
  SOCCER_CONFIG,
  SOCKET_EVENTS,
  traceSniperLaser,
  TANK_CONFIG,
  TANK_DEFAULT_SPEED,
  TANK_MAPS,
  type EntityState,
  type GameSnapshot,
  type PlayerInfo,
  type PlayerInput,
  type RaceTrackId,
  type RoomSettings,
  type RoomState,
  type TankCustomization,
  type TankDriftPreset,
  type TankMapId,
  type Vec2,
} from '@action24/shared';
import { GameLoop, type TypedServer } from './GameLoop.js';
import { RoomManager } from './RoomManager.js';
import { TankBotAI } from './TankBotAI.js';
import { RaceMode } from './modes/RaceMode.js';
import { SoccerMode } from './modes/SoccerMode.js';
import { TankMode } from './modes/TankMode.js';
import { RoyaleMode } from './modes/RoyaleMode.js';

function makePlayers(count = 2): PlayerInfo[] {
  const colors = ['#E63946', '#1D4ED8', '#15803D', '#EAB308', '#EA580C', '#9333EA'];
  return Array.from({ length: count }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `Player ${idx + 1}`,
    color: colors[idx % colors.length],
    slot: idx as PlayerInfo['slot'],
    team: idx % 2 === 0 ? 0 : 1,
    isHost: idx === 0,
    isBot: false,
    ready: true,
    connected: true,
    score: 0,
  }));
}

function makeTankSettings(overrides: Partial<RoomSettings> = {}): RoomSettings {
  return {
    ...DEFAULT_ROOM_SETTINGS,
    tankMap: 'rocks',
    tankReloadMs: 4000,
    ...overrides,
  };
}

function shortestAngleDiff(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

function pointInConvexPoly(px: number, py: number, pts: ReadonlyArray<Vec2>): boolean {
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    if (Math.abs(cross) < 1e-6) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return sign !== 0;
}

function circleOverlapsConvexPoly(cx: number, cy: number, r: number, pts: ReadonlyArray<Vec2>): boolean {
  if (pointInConvexPoly(cx, cy, pts)) return true;
  const rSq = r * r;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const lenSq = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, ((cx - a.x) * ex + (cy - a.y) * ey) / lenSq));
    const qx = a.x + ex * t;
    const qy = a.y + ey * t;
    const dx = cx - qx;
    const dy = cy - qy;
    if (dx * dx + dy * dy < rSq) return true;
  }
  return false;
}

function circleOverlapsTankMap(
  mapId: TankMapId,
  cx: number,
  cy: number,
  radius: number
): boolean {
  const border = 24;
  if (
    cx - radius < border ||
    cx + radius > ARENA_WIDTH - border ||
    cy - radius < border ||
    cy + radius > ARENA_HEIGHT - border
  ) {
    return true;
  }
  const mapDef = TANK_MAPS[mapId];
  for (const obs of mapDef.obstacles) {
    if (obs.kind === 'circle') {
      const d = Math.hypot(cx - obs.x, cy - obs.y);
      if (d < obs.radius + radius) return true;
    } else if (obs.kind === 'capsule') {
      const pts = buildTaperedCapsuleVertices(obs.ax, obs.ay, obs.rA, obs.bx, obs.by, obs.rB, 10);
      if (circleOverlapsConvexPoly(cx, cy, radius, pts)) return true;
    } else {
      if (circleOverlapsConvexPoly(cx, cy, radius, obs.points)) return true;
    }
  }
  return false;
}

function rayClearanceOnTankMap(
  mapId: TankMapId,
  x: number,
  y: number,
  angle: number,
  radius: number,
  maxDist = 520,
  step = 10
): number {
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  for (let d = step; d <= maxDist; d += step) {
    if (circleOverlapsTankMap(mapId, x + cosA * d, y + sinA * d, radius)) {
      return d - step;
    }
  }
  return maxDist;
}

function findClearestTankAngle(mapId: TankMapId, x: number, y: number, radius: number): number {
  let bestAngle = 0;
  let bestDist = -1;
  const dirs = 24;
  for (let i = 0; i < dirs; i++) {
    const angle = -Math.PI + (i * Math.PI * 2) / dirs;
    const dist = rayClearanceOnTankMap(mapId, x, y, angle, radius, 520, 10);
    if (dist > bestDist) {
      bestDist = dist;
      bestAngle = angle;
    }
  }
  return bestAngle;
}

function hasClearTankLine(
  mapId: TankMapId,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  radius: number
): boolean {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  if (dist < 1) return true;
  const steps = Math.max(2, Math.ceil(dist / 10));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + (y2 - y1) * t;
    if (circleOverlapsTankMap(mapId, px, py, radius)) return false;
  }
  return true;
}

function rotateTankToAngle(
  tankMode: TankMode,
  playerId: string,
  targetAngle: number,
  seqStart = 1
): number {
  let seq = seqStart;
  for (let i = 0; i < 65; i++) {
    const dbg = tankMode.getTankDebug(playerId);
    if (!dbg) break;
    if (Math.abs(shortestAngleDiff(targetAngle, dbg.angle)) < 0.02) break;
    tankMode.applyInput(playerId, {
      seq: seq++,
      moveX: 0,
      moveY: 0,
      action: false,
      desiredAngle: targetAngle,
    });
    tankMode.step(PHYSICS_TICK_MS);
  }
  tankMode.applyInput(playerId, {
    seq: seq++,
    moveX: 0,
    moveY: 0,
    action: false,
    desiredAngle: undefined,
  });
  tankMode.step(PHYSICS_TICK_MS);
  return seq;
}

function testTankTreadControls(): void {
  const tankMode = new TankMode();
  tankMode.init(makePlayers(2), makeTankSettings({ tankMap: 'rocks' }));

  const initial = tankMode.getTankDebug('p1');
  assert.ok(initial, 'p1 tank should exist');

  // 1. Left/Right (moveX) rotates tank without driving forward/back
  tankMode.applyInput('p1', { seq: 1, moveX: 1, moveY: 0, action: false });
  for (let i = 0; i < 12; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }
  const afterTurn = tankMode.getTankDebug('p1');
  assert.ok(afterTurn);
  const turnDelta = shortestAngleDiff(afterTurn.angle, initial.angle);
  assert.ok(turnDelta > 0.35, `Expected clockwise rotation with moveX=1, got delta=${turnDelta}`);
  assert.ok(
    Math.hypot(afterTurn.x - initial.x, afterTurn.y - initial.y) < 0.5,
    'Rotation-only input must not translate tank'
  );

  // Align toward clearest open direction from actual spawn before forward/reverse drive check
  const clearAngle = findClearestTankAngle('rocks', afterTurn.x, afterTurn.y, TANK_CONFIG.radius + 2);
  let seq = rotateTankToAngle(tankMode, 'p1', clearAngle, 2);
  const beforeFwd = tankMode.getTankDebug('p1')!;

  // 2. Forward (moveY = +1) moves strictly along facing angle
  const angleBeforeFwd = beforeFwd.angle;
  tankMode.applyInput('p1', { seq: seq++, moveX: 0, moveY: 1, action: false });
  for (let i = 0; i < 15; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }
  const afterFwd = tankMode.getTankDebug('p1');
  assert.ok(afterFwd);
  assert.ok(
    Math.abs(shortestAngleDiff(afterFwd.angle, angleBeforeFwd)) < 0.001,
    'Forward-only input must preserve facing angle'
  );
  const fwdDx = afterFwd.x - beforeFwd.x;
  const fwdDy = afterFwd.y - beforeFwd.y;
  const fwdDist = Math.hypot(fwdDx, fwdDy);
  assert.ok(fwdDist > 20, `Expected forward travel, got ${fwdDist}px`);
  const fwdAlign =
    (fwdDx * Math.cos(angleBeforeFwd) + fwdDy * Math.sin(angleBeforeFwd)) / fwdDist;
  assert.ok(fwdAlign > 0.99, `Forward vector must align with facing angle, align=${fwdAlign}`);

  // 3. Reverse (moveY = -1) moves opposite facing angle
  tankMode.applyInput('p1', { seq: seq++, moveX: 0, moveY: -1, action: false });
  for (let i = 0; i < 15; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }
  const afterRev = tankMode.getTankDebug('p1');
  assert.ok(afterRev);
  const revDx = afterRev.x - afterFwd.x;
  const revDy = afterRev.y - afterFwd.y;
  const revDist = Math.hypot(revDx, revDy);
  assert.ok(revDist > 10, `Expected reverse travel, got ${revDist}px`);
  const revAlign =
    (revDx * Math.cos(angleBeforeFwd) + revDy * Math.sin(angleBeforeFwd)) / revDist;
  assert.ok(revAlign < -0.99, `Reverse vector must oppose facing angle, align=${revAlign}`);

  tankMode.destroy();
  console.log('[PASS] Tank-Tread Controls: moveX rotates only, moveY drives forward/reverse along facing angle');
}

function testBulletBounceAndDestroy(): void {
  const tankMode = new TankMode();
  tankMode.init(makePlayers(1), makeTankSettings({ tankMap: 'big_block', tankReloadMs: 4000 }));

  tankMode.setTankPoseForTest('p1', 200, 550, 0);
  const p1Pos = tankMode.getTankDebug('p1')!;
  // Pick an oblique angle toward the nearest arena boundary so bullet ricochets cleanly then hits a second wall
  const edgeAngles: Array<{ dist: number; angle: number }> = [
    { dist: p1Pos.x, angle: Math.PI },
    { dist: ARENA_WIDTH - p1Pos.x, angle: 0 },
    { dist: p1Pos.y, angle: -Math.PI / 2 },
    { dist: ARENA_HEIGHT - p1Pos.y, angle: Math.PI / 2 },
  ];
  edgeAngles.sort((a, b) => a.dist - b.dist);
  const obliqueTarget = edgeAngles[0].angle + 0.48;

  let seq = rotateTankToAngle(tankMode, 'p1', obliqueTarget, 1);
  tankMode.applyInput('p1', { seq: seq++, moveX: 0, moveY: 0, action: true });
  tankMode.step(PHYSICS_TICK_MS);
  tankMode.applyInput('p1', { seq: seq++, moveX: 0, moveY: 0, action: false });

  assert.equal(tankMode.getBulletsDebug().length, 1, 'Expected 1 active bullet after shot');
  const initialSpeed = Math.hypot(
    tankMode.getBulletsDebug()[0].vx,
    tankMode.getBulletsDebug()[0].vy
  );
  assert.ok(Math.abs(initialSpeed - TANK_CONFIG.bulletSpeed) < 1, 'Initial bullet speed should match constant');

  let sawSingleBounce = false;
  let speedAfterBounce = 0;
  let destroyedAfterSecondWall = false;

  for (let tick = 0; tick < 240; tick++) {
    const events = tankMode.step(PHYSICS_TICK_MS);
    const bullets = tankMode.getBulletsDebug();

    if (bullets.length === 1 && bullets[0].bounces === 1) {
      sawSingleBounce = true;
      speedAfterBounce = Math.hypot(bullets[0].vx, bullets[0].vy);
    }

    if (sawSingleBounce && bullets.length === 0 && events.some((e) => e.type === 'explosion')) {
      destroyedAfterSecondWall = true;
      break;
    }
  }

  assert.ok(sawSingleBounce, 'Oblique bullet should bounce off first wall');
  assert.ok(
    Math.abs(speedAfterBounce - TANK_CONFIG.bulletSpeed) < 1,
    `Bounce speed must remain ${TANK_CONFIG.bulletSpeed} px/s, got ${speedAfterBounce}`
  );
  assert.ok(destroyedAfterSecondWall, 'Bullet must be destroyed on second wall hit with explosion spark');

  tankMode.destroy();
  console.log(
    `[PASS] Single-Bounce Bullets: preserved speed (${TANK_CONFIG.bulletSpeed} px/s) after bounce and destroyed on 2nd wall`
  );
}

function testReloadTimer(): void {
  const tankMode = new TankMode();
  tankMode.init(makePlayers(1), makeTankSettings({ tankMap: 'rocks', tankReloadMs: 4000 }));

  // Idle settle tick
  tankMode.step(PHYSICS_TICK_MS);

  // Fire 1st shot
  tankMode.applyInput('p1', { seq: 1, moveX: 0, moveY: 0, action: true });
  const shot1Events = tankMode.step(PHYSICS_TICK_MS);
  assert.ok(shot1Events.some((e) => e.type === 'shoot'), 'Initial shot must fire immediately');

  // Hold action for 500ms -> blocked
  for (let i = 0; i < 30; i++) {
    const events = tankMode.step(PHYSICS_TICK_MS);
    assert.ok(!events.some((e) => e.type === 'shoot'), 'Must not fire during 500ms reload lock');
  }
  const snap500 = tankMode.getSnapshot(32, 'playing', 0);
  const p1At500 = snap500.entities.find((e) => e.id === 'p1');
  assert.ok(p1At500 && typeof p1At500.reloadPct === 'number');
  assert.ok(p1At500.reloadPct > 0 && p1At500.reloadPct < 0.25, `Unexpected reloadPct at 500ms: ${p1At500.reloadPct}`);

  // Advance another 1500ms (total ~2000ms of 4000ms) -> still blocked around 50%
  for (let i = 0; i < 90; i++) {
    const events = tankMode.step(PHYSICS_TICK_MS);
    assert.ok(!events.some((e) => e.type === 'shoot'), 'Must not fire at 2000ms of 4000ms cooldown');
  }
  const snap2000 = tankMode.getSnapshot(122, 'playing', 0);
  const p1At2000 = snap2000.entities.find((e) => e.id === 'p1');
  assert.ok(p1At2000 && typeof p1At2000.reloadPct === 'number');
  assert.ok(
    p1At2000.reloadPct > 0.45 && p1At2000.reloadPct < 0.6,
    `Expected ~0.50 reloadPct at 2000ms, got ${p1At2000.reloadPct}`
  );

  // Release trigger and advance past remaining 2000ms -> expect 'reload_ready'
  tankMode.applyInput('p1', { seq: 2, moveX: 0, moveY: 0, action: false });
  let sawReloadReady = false;
  for (let i = 0; i < 126; i++) {
    const events = tankMode.step(PHYSICS_TICK_MS);
    if (events.some((e) => e.type === 'reload_ready' && e.ownerId === 'p1')) {
      sawReloadReady = true;
    }
  }
  assert.ok(sawReloadReady, "Expected 'reload_ready' event after 4000ms cooldown elapsed");

  const snapReady = tankMode.getSnapshot(248, 'playing', 0);
  const p1Ready = snapReady.entities.find((e) => e.id === 'p1');
  assert.equal(p1Ready?.reloadPct, 1, 'reloadPct must reach 1 after 4000ms reload completes');

  // Next trigger press must succeed
  tankMode.applyInput('p1', { seq: 3, moveX: 0, moveY: 0, action: true });
  const shot2Events = tankMode.step(PHYSICS_TICK_MS);
  assert.ok(shot2Events.some((e) => e.type === 'shoot'), 'Shot after 4000ms reload must succeed');

  tankMode.destroy();
  console.log('[PASS] 4s Reload Timer: blocked at 500ms & 2000ms, reload_ready at 4000ms, shot 2 fired');
}

function testSelfBulletKnockback(): void {
  const tankMode = new TankMode();
  tankMode.init(makePlayers(1), makeTankSettings({ tankMap: 'fortress', tankReloadMs: 4000 }));

  const spawnPos = tankMode.getTankDebug('p1')!;
  // Find nearest flat cardinal wall from actual spawn position so rebound hits & spins tank
  const cardinalDirs = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  let bestWallAngle = 0;
  let bestWallDist = Infinity;
  for (const dir of cardinalDirs) {
    const d = rayClearanceOnTankMap('fortress', spawnPos.x, spawnPos.y, dir, TANK_CONFIG.bulletRadius + 1, 400, 6);
    if (d < bestWallDist) {
      bestWallDist = d;
      bestWallAngle = dir;
    }
  }
  const shotAngle = bestWallAngle + 0.1;

  let seq = rotateTankToAngle(tankMode, 'p1', shotAngle, 1);
  for (let i = 0; i < 4; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }

  const beforeShot = tankMode.getTankDebug('p1');
  assert.ok(beforeShot);

  // Fire into nearby wall so the bounced bullet returns directly into p1
  tankMode.applyInput('p1', { seq: seq++, moveX: 0, moveY: 0, action: true });
  tankMode.step(PHYSICS_TICK_MS);
  tankMode.applyInput('p1', { seq: seq++, moveX: 0, moveY: 0, action: false });

  let selfHitDetected = false;
  for (let tick = 0; tick < 120; tick++) {
    tankMode.step(PHYSICS_TICK_MS);
    if (tankMode.getBulletsDebug().length === 0) {
      selfHitDetected = true;
      break;
    }
  }
  assert.ok(selfHitDetected, 'Bounced self-shot should collide with shooter and be consumed');

  // Step 15 more ticks to observe knockback push and rotational spin
  for (let i = 0; i < 15; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }

  const afterHit = tankMode.getTankDebug('p1');
  assert.ok(afterHit);
  assert.equal(afterHit.alive, true, 'Returning self-bullet MUST NOT kill shooter');
  const pushDist = Math.hypot(afterHit.x - beforeShot.x, afterHit.y - beforeShot.y);
  const pushAwayFromWall =
    (afterHit.x - beforeShot.x) * (-Math.cos(shotAngle)) +
    (afterHit.y - beforeShot.y) * (-Math.sin(shotAngle));
  assert.ok(
    pushDist > 4 && pushAwayFromWall > 3,
    `Self-bullet knockback should push tank away from wall (before=(${beforeShot.x},${beforeShot.y}), after=(${afterHit.x},${afterHit.y}), pushAway=${pushAwayFromWall.toFixed(1)})`
  );
  const spinMag = Math.abs(shortestAngleDiff(afterHit.angle, beforeShot.angle));
  assert.ok(spinMag > 0.05, `Self-bullet impact should rotate tank, spinMag=${spinMag}`);

  tankMode.destroy();
  console.log('[PASS] Self-Bullet Knockback: tank survived, pushed back, and rotated on returning shot');
}

function testAllTankMapsAndTracks(): void {
  const tankMapIds = Object.keys(TANK_MAPS) as TankMapId[];
  assert.equal(tankMapIds.length, 14, 'Expected all 14 Tank Fight maps');

  for (const mapId of tankMapIds) {
    const mode = new TankMode();
    mode.init(makePlayers(6), makeTankSettings({ tankMap: mapId, tankReloadMs: 4000 }));
    for (let pIdx = 1; pIdx <= 6; pIdx++) {
      const dbg = mode.getTankDebug(`p${pIdx}`);
      assert.ok(dbg && dbg.alive, `${mapId}: player p${pIdx} should spawn alive`);
      assert.ok(
        Number.isFinite(dbg.x) &&
          Number.isFinite(dbg.y) &&
          dbg.x > 0 &&
          dbg.x < ARENA_WIDTH &&
          dbg.y > 0 &&
          dbg.y < ARENA_HEIGHT,
        `${mapId}: player p${pIdx} spawned out of arena (${dbg.x}, ${dbg.y})`
      );
      mode.applyInput(`p${pIdx}`, { seq: 1, moveX: 0.3, moveY: 1, action: true });
    }
    for (let tick = 0; tick < 180; tick++) {
      mode.step(PHYSICS_TICK_MS);
    }
    const snap = mode.getSnapshot(180, 'playing', 0);
    assert.equal(
      snap.entities.some((ent) => ent.kind === 'wall'),
      false,
      `${mapId}: tank snapshot must omit static wall entities`
    );
    assert.ok(snap.tankMapState, `${mapId}: snapshot must include tankMapState`);
    assert.equal(snap.tankMapState.mapId, mapId, `${mapId}: tankMapState.mapId mismatch`);
    for (const ent of snap.entities) {
      assert.ok(Number.isFinite(ent.x) && Number.isFinite(ent.y), `${mapId}: non-finite entity coords`);
    }
    mode.destroy();
  }

  const raceIds = Object.keys(RACE_TRACKS) as RaceTrackId[];
  assert.equal(raceIds.length, 4, 'Expected all 4 original Race tracks');
  for (const raceTrack of raceIds) {
    const mode = new RaceMode();
    mode.init(makePlayers(6), { ...DEFAULT_ROOM_SETTINGS, raceTrack });
    for (let pIdx = 1; pIdx <= 6; pIdx++) {
      mode.applyInput(`p${pIdx}`, { seq: 1, moveX: 0.1, moveY: 1, action: false });
    }
    for (let tick = 0; tick < 90; tick++) {
      mode.step(PHYSICS_TICK_MS);
    }
    const snap = mode.getSnapshot(90, 'playing', 0);
    assert.equal(snap.entities.filter((e) => e.kind === 'car').length, 6, `${raceTrack}: 6 cars active`);
    mode.destroy();
  }

  console.log('[PASS] All 14 Tank Maps & 4 Race Tracks: clean spawns, physics simulation, zero NaNs');
}

function testLerpAngle(): void {
  const a = 1.95 * Math.PI;
  const b = 0.05 * Math.PI;
  const mid = lerpAngle(a, b, 0.5);
  const distFromZero = Math.abs(Math.atan2(Math.sin(mid), Math.cos(mid)));
  assert.ok(distFromZero < 0.01, `Expected shortest-arc lerp near 0, got ${mid}`);
  console.log('[PASS] Shortest-Arc lerpAngle wraps smoothly across 0 / 2*PI');
}

function createMockServer(): {
  io: TypedServer;
  roomStates: RoomState[];
  snapshots: GameSnapshot[];
  errors: string[];
  emissions: Array<{ target: string; event: string; payload: unknown }>;
  joinedRooms: Map<string, Set<string>>;
} {
  const roomStates: RoomState[] = [];
  const snapshots: GameSnapshot[] = [];
  const errors: string[] = [];
  const emissions: Array<{ target: string; event: string; payload: unknown }> = [];
  const joinedRooms = new Map<string, Set<string>>();

  const mockIo = {
    sockets: {
      sockets: {
        get: (id: string) => ({
          emit: (event: string, payload: unknown) => {
            emissions.push({ target: id, event, payload });
          },
          join: (room: string) => {
            if (!joinedRooms.has(id)) joinedRooms.set(id, new Set());
            joinedRooms.get(id)?.add(room);
          },
          leave: (room: string) => {
            joinedRooms.get(id)?.delete(room);
          },
        }),
      },
    },
    to: (_target: string) => ({
      emit: (event: string, payload: unknown) => {
        emissions.push({ target: _target, event, payload });
        if (event === SOCKET_EVENTS.ROOM_STATE) {
          roomStates.push(payload as RoomState);
        } else if (event === SOCKET_EVENTS.GAME_SNAPSHOT) {
          snapshots.push(payload as GameSnapshot);
        } else if (event === SOCKET_EVENTS.ROOM_ERROR) {
          errors.push((payload as { message: string }).message);
        }
      },
    }),
  };

  return {
    io: mockIo as unknown as TypedServer,
    roomStates,
    snapshots,
    errors,
    emissions,
    joinedRooms,
  };
}

function testRoomManagerAddBot(): void {
  const { io, roomStates, errors, emissions, joinedRooms } = createMockServer();
  const manager = new RoomManager(io);

  manager.createRoom('host-1', 'HostPlayer');
  assert.equal(roomStates.length, 1, 'Expected initial room:state after createRoom');

  for (const mode of ['tank', 'soccer', 'race'] as const) {
    manager.selectMode('host-1', mode);
    const latest: RoomState = roomStates[roomStates.length - 1];
    assert.equal(latest.mode, mode);
  }

  manager.updateSettings('host-1', { soccerGoalSize: 'small' });
  assert.equal(roomStates[roomStates.length - 1].settings.soccerGoalSize, 'small');

  for (let i = 0; i < MAX_PLAYERS - 2; i++) manager.addBot('host-1');
  const roomCode = roomStates[roomStates.length - 1].code;
  manager.sendChat('host-1', 'lobby message');
  manager.joinRoom('guest-1', roomCode, 'Guest');
  assert.equal(errors.length, 0, `Unexpected room errors: ${errors.join(', ')}`);

  const stateWith6 = roomStates[roomStates.length - 1];
  assert.equal(stateWith6.players.length, MAX_PLAYERS, 'Expected six players in the room');
  const bots = stateWith6.players.filter((p) => p.isBot);
  assert.equal(bots.length, MAX_PLAYERS - 2, 'Expected four bot players');
  assert.deepEqual(stateWith6.players.map((p) => p.slot), [0, 1, 2, 3, 4, 5]);
  assert.equal(stateWith6.players.filter((p) => p.team === 0).length, 3);
  assert.equal(stateWith6.players.filter((p) => p.team === 1).length, 3);
  for (const bot of bots) {
    assert.equal(bot.ready, true, 'Bots must be marked ready immediately');
    assert.equal(bot.connected, true, 'Bots must be marked connected');
  }

  // A seventh player / bot is rejected without changing room membership.
  manager.addBot('host-1');
  assert.equal(errors.length, 1, 'Expected room full error when adding a seventh player');
  assert.equal(roomStates[roomStates.length - 1].players.length, MAX_PLAYERS);

  assert.ok(
    emissions.some((entry) =>
      entry.event === SOCKET_EVENTS.ROOM_CHAT_MESSAGE &&
      entry.target === roomCode &&
      (entry.payload as { text?: string }).text === 'lobby message'
    ),
    'Lobby chat should broadcast to the room'
  );
  assert.ok(
    emissions.some((entry) =>
      entry.event === SOCKET_EVENTS.ROOM_CHAT_MESSAGE &&
      entry.target === 'guest-1' &&
      (entry.payload as { text?: string }).text === 'lobby message'
    ),
    'Recent lobby chat should be replayed to joining players'
  );
  const kickedBot = stateWith6.players.find((player) => player.isBot)!;
  manager.kickPlayer('guest-1', kickedBot.id);
  assert.equal(roomStates[roomStates.length - 1].players.length, MAX_PLAYERS);
  const beforeSelfKick = roomStates.length;
  manager.kickPlayer('host-1', 'host-1');
  assert.equal(roomStates.length, beforeSelfKick, 'Host cannot kick themselves');
  manager.kickPlayer('host-1', 'guest-1');
  assert.equal(roomStates[roomStates.length - 1].players.length, MAX_PLAYERS - 1);
  assert.ok(
    emissions.some((entry) =>
      entry.target === 'guest-1' &&
      entry.event === SOCKET_EVENTS.ROOM_KICKED &&
      (entry.payload as { reason?: string }).reason === 'You were removed from the room by the host.'
    ),
    'Kicked human should receive the kick notification'
  );
  assert.equal(joinedRooms.get('guest-1')?.has(roomCode), false);

  // Host disconnect cleans up room cleanly
  manager.handleDisconnect('host-1');
  assert.equal(manager.getRoomCount(), 0, 'Room should be cleaned up when host leaves');

  console.log('[PASS] RoomManager addBot & settings: bots added immediately, marked ready, room:state broadcast');
}

function testMidMatchKickPreservesTeams(): void {
  const lobbyMocks = createMockServer();
  const lobbyManager = new RoomManager(lobbyMocks.io);
  lobbyManager.createRoom('host-lobby', 'Host');
  const lobbyCode = lobbyMocks.roomStates.at(-1)!.code;
  lobbyManager.joinRoom('lobby-p2', lobbyCode, 'Player 2');
  lobbyManager.joinRoom('lobby-p3', lobbyCode, 'Player 3');
  lobbyManager.kickPlayer('host-lobby', 'lobby-p2');
  const lobbyPlayers = lobbyMocks.roomStates.at(-1)!.players;
  assert.equal(lobbyPlayers.length, 2);
  assert.equal(lobbyPlayers[0].team, 0);
  assert.equal(lobbyPlayers[1].team, 1, 'Lobby kicks should rebalance remaining teams');
  lobbyManager.handleDisconnect('host-lobby');

  const activeMocks = createMockServer();
  const activeManager = new RoomManager(activeMocks.io);
  activeManager.createRoom('host-active', 'Host');
  const activeCode = activeMocks.roomStates.at(-1)!.code;
  activeManager.joinRoom('active-p2', activeCode, 'Player 2');
  activeManager.joinRoom('active-p3', activeCode, 'Player 3');
  activeManager.joinRoom('active-p4', activeCode, 'Player 4');
  activeManager.updateSettings('host-active', { tankTeamMode: true });
  for (const id of ['active-p2', 'active-p3', 'active-p4']) activeManager.toggleReady(id);
  activeManager.startGame('host-active');

  const initialTeams = new Map(
    activeMocks.roomStates.at(-1)!.players.map((player) => [player.id, player.team])
  );
  const activeRoom = (
    activeManager as unknown as {
      rooms: Map<string, { loop: GameLoop | null; chatMessages: unknown[] }>;
    }
  ).rooms.get(activeCode)!;
  const archivedChatCount = activeRoom.chatMessages.length;
  activeManager.sendChat('host-active', 'active spectator message');
  assert.equal(
    activeRoom.chatMessages.length,
    archivedChatCount,
    'In-match chat must not be added to persistent lobby history'
  );
  assert.ok(
    activeMocks.emissions.some((entry) =>
      entry.event === SOCKET_EVENTS.ROOM_CHAT_MESSAGE &&
      entry.target === activeCode &&
      (entry.payload as { text?: string }).text === 'active spectator message'
    ),
    'In-match chat should still broadcast to the room'
  );

  activeManager.kickPlayer('host-active', 'active-p2');
  const remaining = activeMocks.roomStates.at(-1)!.players;
  assert.deepEqual(
    remaining.map((player) => [player.id, player.team]),
    ['host-active', 'active-p3', 'active-p4'].map((id) => [id, initialTeams.get(id)]),
    'Active-match kicks must preserve the remaining RoomState team assignments'
  );
  const activeSnapshot = activeRoom.loop!.stepHeadlessForTest(1)!;
  for (const id of ['active-p3', 'active-p4']) {
    assert.equal(
      activeSnapshot.entities.find((entity) => entity.id === id)?.team,
      initialTeams.get(id),
      'Active GameSnapshot teams must remain unchanged after a kick'
    );
  }
  activeManager.handleDisconnect('active-p3');
  for (const player of activeMocks.roomStates.at(-1)!.players) {
    assert.equal(
      player.team,
      initialTeams.get(player.id),
      'Active disconnects must preserve remaining RoomState team assignments'
    );
  }

  for (const id of ['host-active', 'active-p3', 'active-p4']) {
    activeManager.handleDisconnect(id);
  }
  console.log('[PASS] Mid-Match Kicks: lobby teams rebalance, active teams remain stable, and chat history stays lobby-only');
}

function testRaceBarriersAndSpawns(): void {
  const raceIds = Object.keys(RACE_TRACKS) as RaceTrackId[];
  for (const raceTrack of raceIds) {
    const track = RACE_TRACKS[raceTrack];
    const mode = new RaceMode();
    mode.init(makePlayers(6), { ...DEFAULT_ROOM_SETTINGS, raceTrack });

    const { wallBodies, carBodies } = mode.getGeometryDebug();
    let checkedTrackWalls = 0;
    for (const wall of wallBodies) {
      // Skip the 4 outer arena safety walls outside arena bounds
      if (
        wall.position.x < 0 ||
        wall.position.x > ARENA_WIDTH ||
        wall.position.y < 0 ||
        wall.position.y > ARENA_HEIGHT
      ) {
        continue;
      }
      checkedTrackWalls += 1;
      const dCenter = distanceToTrackCenterline(track, wall.position.x, wall.position.y);
      assert.ok(
        dCenter >= track.roadHalfWidth,
        `${raceTrack}: barrier center at (${wall.position.x.toFixed(1)}, ${wall.position.y.toFixed(1)}) intrudes road (d=${dCenter.toFixed(1)} < ${track.roadHalfWidth})`
      );
      for (const v of wall.vertices) {
        const dv = distanceToTrackCenterline(track, v.x, v.y);
        assert.ok(
          dv >= track.roadHalfWidth,
          `${raceTrack}: barrier vertex at (${v.x.toFixed(1)}, ${v.y.toFixed(1)}) intrudes road (d=${dv.toFixed(1)} < ${track.roadHalfWidth})`
        );
      }
    }
    assert.ok(checkedTrackWalls > 100, `${raceTrack}: expected track barrier segments`);

    for (const car of carBodies) {
      for (const wall of wallBodies) {
        const hit = Matter.Collision.collides(car.body, wall);
        assert.ok(
          hit === null || !hit.collided,
          `${raceTrack}: car ${car.id} overlaps barrier at spawn`
        );
      }
    }
    assert.equal(carBodies.length, 6, `${raceTrack}: expected six cars on the starting grid`);
    for (let i = 0; i < carBodies.length; i++) {
      for (let j = i + 1; j < carBodies.length; j++) {
        const first = carBodies[i].body;
        const second = carBodies[j].body;
        const collision = Matter.Collision.collides(first, second);
        assert.ok(
          collision === null || !collision.collided,
          `${raceTrack}: starting-grid cars ${carBodies[i].id} and ${carBodies[j].id} overlap`
        );
      }
    }

    // Verify holding reverse (moveY = -1) slows back-row car p5 to 0 and reverses up to -1.6
    for (let tick = 0; tick < 45; tick++) {
      mode.applyInput('p5', { seq: tick + 1, moveX: 0, moveY: -1, action: false });
      mode.step(PHYSICS_TICK_MS);
    }
    const snap = mode.getSnapshot(45, 'playing', 0);
    const car5 = snap.entities.find((e) => e.id === 'p5');
    assert.ok(car5, `${raceTrack}: p5 car should exist`);
    const forwardVel = car5.vx * Math.cos(car5.angle) + car5.vy * Math.sin(car5.angle);
    assert.ok(
      forwardVel < -0.8 && forwardVel >= -1.65,
      `${raceTrack}: expected reverse forwardVel in [-1.65, -0.8], got ${forwardVel}`
    );

    mode.destroy();
  }

  console.log('[PASS] Race Tracks: 0 barrier intrusions, 0 spawn overlaps, smooth reverse across all 4 tracks');
}

function testSoccerGoalSizes(): void {
  for (const goalSize of ['big', 'small'] as const) {
    const mode = new SoccerMode();
    mode.init(makePlayers(2), { ...DEFAULT_ROOM_SETTINGS, soccerGoalSize: goalSize });
    const snap = mode.getSnapshot(1, 'playing', 0);
    assert.equal(snap.soccerGoalSize, goalSize, `Snapshot should report soccerGoalSize=${goalSize}`);

    const postTop = snap.entities.find((e) => e.id === 'post_left_top');
    const postBot = snap.entities.find((e) => e.id === 'post_left_bottom');
    assert.ok(postTop && postBot, 'Goal posts must exist in snapshot');
    const expectedHeight = SOCCER_GOAL_HEIGHTS[goalSize];
    assert.ok(
      Math.abs(postBot.y - postTop.y - expectedHeight) < 0.01,
      `Expected goal opening ${expectedHeight}, got ${postBot.y - postTop.y}`
    );
    mode.destroy();
  }

  const sixPlayerMode = new SoccerMode();
  sixPlayerMode.init(makePlayers(6));
  const kickoff = sixPlayerMode.getSnapshot(1, 'playing', 0);
  const soccerPlayers = kickoff.entities.filter((entity) =>
    makePlayers(6).some((player) => player.id === entity.id)
  );
  assert.equal(soccerPlayers.length, 6, 'Soccer 3v3 kickoff should contain all six players');
  for (let i = 0; i < soccerPlayers.length; i++) {
    for (let j = i + 1; j < soccerPlayers.length; j++) {
      const distance = Math.hypot(
        soccerPlayers[i].x - soccerPlayers[j].x,
        soccerPlayers[i].y - soccerPlayers[j].y
      );
      assert.ok(distance > SOCCER_CONFIG.playerRadius * 2, 'Soccer kickoff players must not overlap');
    }
  }
  sixPlayerMode.destroy();

  console.log('[PASS] Soccer Goal Sizes and 3v3 Kickoff: goal geometry and six separate player spawns verified');
}

function testTank2v2FriendlyFire(): void {
  const players = makePlayers(3);
  players[0].team = 0;
  players[1].team = 0;
  players[2].team = 1;

  const tankMode = new TankMode();
  tankMode.init(players, makeTankSettings({ tankMap: 'big_block', tankTeamMode: true }));

  tankMode.setTankPoseForTest('p1', 200, 550, 0);
  tankMode.setTankPoseForTest('p2', 1100, 550, 0);
  tankMode.setTankPoseForTest('p3', 200, 300, 0);
  let seq = 1;
  const p1Pos = tankMode.getTankDebug('p1');
  const p2Before = tankMode.getTankDebug('p2');
  assert.ok(p1Pos && p2Before);
  assert.ok(
    hasClearTankLine('big_block', p1Pos.x, p1Pos.y, p2Before.x, p2Before.y, TANK_CONFIG.bulletRadius + 4),
    'Friendly-fire test positions should have clear line of sight'
  );

  const aimToMate = Math.atan2(p2Before.y - p1Pos.y, p2Before.x - p1Pos.x);
  seq = rotateTankToAngle(tankMode, 'p1', aimToMate, seq);
  tankMode.applyInput('p1', { seq: seq++, moveX: 0, moveY: 0, action: true });
  tankMode.step(PHYSICS_TICK_MS);
  tankMode.applyInput('p1', { seq: seq++, moveX: 0, moveY: 0, action: false });

  let hitRegistered = false;
  for (let i = 0; i < 140; i++) {
    tankMode.step(PHYSICS_TICK_MS);
    if (tankMode.getBulletsDebug().length === 0) {
      hitRegistered = true;
      break;
    }
  }
  assert.ok(hitRegistered, 'Friendly bullet should collide with teammate and be consumed');

  for (let i = 0; i < 15; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }

  const p2After = tankMode.getTankDebug('p2');
  assert.ok(p2After);
  assert.equal(p2After.alive, true, '2v2 friendly fire MUST NOT kill teammate');
  const knockDist = Math.hypot(p2After.x - p2Before.x, p2After.y - p2Before.y);
  assert.ok(knockDist > 3, `Expected friendly knockback > 3px, got ${knockDist}`);

  tankMode.destroy();
  console.log('[PASS] Tank 2v2 Friendly Fire: teammate survived with non-lethal knockback');
}

function testTankBotNavigation(): void {
  const maps: TankMapId[] = ['rocks', 'fortress', 'spiral'];
  for (const mapId of maps) {
    const { io } = createMockServer();
    const players = makePlayers(2).map((p) => ({ ...p, isBot: true }));
    const loop = new GameLoop(io, 'TEST', 'tank', players, makeTankSettings({ tankMap: mapId, tankReloadMs: 5000 }));

    const initialSnap = loop.stepHeadlessForTest(1);
    assert.ok(initialSnap);
    const startPositions = new Map<string, { x: number; y: number }>();
    for (const p of players) {
      const ent: EntityState | undefined = initialSnap.entities.find(
        (e) => e.kind === 'tank' && e.ownerId === p.id
      );
      assert.ok(ent, `${mapId}: bot ${p.id} should spawn`);
      startPositions.set(p.id, { x: ent.x, y: ent.y });
    }

    const maxDisplacement = new Map<string, number>([
      ['p1', 0],
      ['p2', 0],
    ]);

    for (let t = 0; t < 300; t++) {
      const snap = loop.stepHeadlessForTest(1);
      if (!snap) break;
      for (const p of players) {
        const ent = snap.entities.find((e) => e.kind === 'tank' && e.ownerId === p.id);
        if (!ent || ent.hp === 0) continue;
        const start = startPositions.get(p.id)!;
        const dist = Math.hypot(ent.x - start.x, ent.y - start.y);
        if (dist > (maxDisplacement.get(p.id) ?? 0)) {
          maxDisplacement.set(p.id, dist);
        }
      }
    }

    for (const p of players) {
      const disp = maxDisplacement.get(p.id) ?? 0;
      assert.ok(disp > 80, `${mapId}: bot ${p.id} displacement ${disp.toFixed(1)}px must exceed 80px over 5s`);
    }

    loop.destroy();
  }

  console.log('[PASS] Tank Bot Navigation: > 80px displacement over 5s on rocks, fortress, spiral');
}

function testTankDesiredAngleAndSeq(): void {
  const tankMode = new TankMode();
  tankMode.init(makePlayers(2), makeTankSettings({ tankMap: 'rocks' }));

  const initial = tankMode.getTankDebug('p1');
  assert.ok(initial, 'p1 tank should exist');

  const dtSec = PHYSICS_TICK_MS / 1000;
  const maxStep = TANK_CONFIG.turnRateRadPerSec * dtSec;

  // 1. Anti-cheat: sending desiredAngle 180° away must turn strictly at turnRateRadPerSec (no 1-tick snap)
  const oppositeAngle = Math.atan2(
    Math.sin(initial.angle + Math.PI),
    Math.cos(initial.angle + Math.PI)
  );
  tankMode.applyInput('p1', {
    seq: 42,
    moveX: 1,
    moveY: 0,
    action: false,
    desiredAngle: oppositeAngle,
  });
  tankMode.step(PHYSICS_TICK_MS);

  const afterOneTick = tankMode.getTankDebug('p1');
  assert.ok(afterOneTick);
  const oneTickDelta = Math.abs(shortestAngleDiff(afterOneTick.angle, initial.angle));
  assert.ok(
    oneTickDelta <= maxStep + 1e-6 && oneTickDelta >= maxStep * 0.9,
    `Expected desiredAngle turn capped to maxStep=${maxStep.toFixed(4)}, got ${oneTickDelta.toFixed(4)}`
  );

  // 2. Snapshot emits lastInputSeq on tank entity
  const snap = tankMode.getSnapshot(1, 'playing', 0);
  const p1Entity = snap.entities.find((e) => e.kind === 'tank' && e.id === 'p1');
  assert.equal(p1Entity?.lastInputSeq, 42, 'Tank snapshot entity must include lastInputSeq');

  // 3. Tank stops dead at desiredAngle with 0 overshoot even across multiple ticks with moveX=1
  const targetAngle = Math.atan2(
    Math.sin(afterOneTick.angle + maxStep * 2.5),
    Math.cos(afterOneTick.angle + maxStep * 2.5)
  );
  tankMode.applyInput('p1', {
    seq: 43,
    moveX: 1,
    moveY: 0,
    action: false,
    desiredAngle: targetAngle,
  });

  for (let i = 0; i < 8; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }

  const afterStop = tankMode.getTankDebug('p1');
  assert.ok(afterStop);
  const residualDiff = Math.abs(shortestAngleDiff(afterStop.angle, targetAngle));
  assert.ok(
    residualDiff < 1e-6,
    `Tank must stop dead at desiredAngle with 0 overshoot, got residual=${residualDiff}`
  );

  tankMode.destroy();
  console.log('[PASS] Tank Desired Angle & Seq: anti-cheat turn cap, 0 overshoot stop, lastInputSeq emitted');
}

function testTankMomentum(): void {
  const tankMode = new TankMode();
  tankMode.init(makePlayers(2), makeTankSettings({ tankMap: 'rocks' }));

  const p1Init = tankMode.getTankDebug('p1')!;
  const p1ClearAngle = findClearestTankAngle('rocks', p1Init.x, p1Init.y, TANK_CONFIG.radius + 2);
  let p1Seq = rotateTankToAngle(tankMode, 'p1', p1ClearAngle, 1);

  // 1. Accelerate p1 forward for 30 ticks
  tankMode.applyInput('p1', { seq: p1Seq++, moveX: 0, moveY: 1, action: false });
  for (let i = 0; i < 30; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }

  const snapAtRelease = tankMode.getSnapshot(30, 'playing', 0);
  const p1AtRelease = snapAtRelease.entities.find((e) => e.kind === 'tank' && e.id === 'p1');
  assert.ok(p1AtRelease, 'p1 tank should exist at release');
  const releaseSpeed = Math.hypot(p1AtRelease.vx, p1AtRelease.vy);
  assert.ok(releaseSpeed > 3.0, `Expected forward speed > 3.0 after 30 ticks, got ${releaseSpeed}`);

  // 2. Release throttle and verify smooth coasting momentum (> 10px) then clean full rest (speed === 0)
  tankMode.applyInput('p1', { seq: p1Seq++, moveX: 0, moveY: 0, action: false });
  for (let i = 0; i < 10; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }
  const snapCoast10 = tankMode.getSnapshot(40, 'playing', 0);
  const p1Coast10 = snapCoast10.entities.find((e) => e.kind === 'tank' && e.id === 'p1')!;
  const coastDist10 = Math.hypot(p1Coast10.x - p1AtRelease.x, p1Coast10.y - p1AtRelease.y);
  const coastSpeed10 = Math.hypot(p1Coast10.vx, p1Coast10.vy);
  assert.ok(coastDist10 > 10, `Expected > 10px coast travel after release, got ${coastDist10.toFixed(2)}px`);
  assert.ok(coastSpeed10 > 0.5, `Expected tank still gliding after 10 ticks, speed=${coastSpeed10}`);

  let restTick = -1;
  for (let t = 11; t <= 100; t++) {
    tankMode.step(PHYSICS_TICK_MS);
    const snap = tankMode.getSnapshot(30 + t, 'playing', 0);
    const ent = snap.entities.find((e) => e.kind === 'tank' && e.id === 'p1')!;
    if (Math.hypot(ent.vx, ent.vy) === 0) {
      restTick = t;
      break;
    }
  }
  assert.ok(restTick > 0 && restTick <= 100, `Expected clean full rest (speed === 0) within 100 ticks, restTick=${restTick}`);

  // 3. Verify reverse brakes significantly faster than coasting
  const p2Init = tankMode.getTankDebug('p2')!;
  const p2ClearAngle = findClearestTankAngle('rocks', p2Init.x, p2Init.y, TANK_CONFIG.radius + 2);
  let p2Seq = rotateTankToAngle(tankMode, 'p2', p2ClearAngle, 1);
  tankMode.applyInput('p2', { seq: p2Seq++, moveX: 0, moveY: 1, action: false });
  for (let i = 0; i < 30; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }
  const p2BeforeBrake = tankMode.getSnapshot(200, 'playing', 0).entities.find((e) => e.id === 'p2')!;
  const facingCos = Math.cos(p2BeforeBrake.angle);
  const facingSin = Math.sin(p2BeforeBrake.angle);

  tankMode.applyInput('p2', { seq: p2Seq++, moveX: 0, moveY: -1, action: false });
  let brakeStopTicks = -1;
  for (let t = 1; t <= 15; t++) {
    tankMode.step(PHYSICS_TICK_MS);
    const ent = tankMode.getSnapshot(200 + t, 'playing', 0).entities.find((e) => e.id === 'p2')!;
    const forwardComp = ent.vx * facingCos + ent.vy * facingSin;
    if (forwardComp <= 0) {
      brakeStopTicks = t;
      break;
    }
  }
  assert.ok(
    brakeStopTicks > 0 && brakeStopTicks <= 8 && brakeStopTicks < restTick / 4,
    `Expected reverse braking <= 8 ticks (vs coast restTick=${restTick}), got ${brakeStopTicks}`
  );

  tankMode.destroy();

  // 4. Verify all three tankDrift presets: tight < classic < drift coasting distance
  const coastDistByPreset: Record<TankDriftPreset, number> = {
    tight: 0,
    classic: 0,
    drift: 0,
  };
  const restTickByPreset: Record<TankDriftPreset, number> = {
    tight: 0,
    classic: 0,
    drift: 0,
  };

  for (const preset of ['tight', 'classic', 'drift'] as const) {
    const mode = new TankMode();
    mode.init(makePlayers(1), makeTankSettings({ tankMap: 'rocks', tankDrift: preset }));

    const initSnap = mode.getSnapshot(0, 'playing', 0);
    assert.equal(initSnap.tankDrift, preset, `Snapshot should report tankDrift=${preset}`);

    const startDbg = mode.getTankDebug('p1')!;
    const clearAngle = findClearestTankAngle('rocks', startDbg.x, startDbg.y, TANK_CONFIG.radius + 2);
    let seq = rotateTankToAngle(mode, 'p1', clearAngle, 1);

    mode.applyInput('p1', { seq: seq++, moveX: 0, moveY: 1, action: false });
    for (let i = 0; i < 30; i++) {
      mode.step(PHYSICS_TICK_MS);
    }
    const atRelease = mode.getSnapshot(30, 'playing', 0).entities.find((e) => e.id === 'p1')!;

    mode.applyInput('p1', { seq: seq++, moveX: 0, moveY: 0, action: false });
    let stoppedTick = -1;
    let finalEnt = atRelease;
    for (let t = 1; t <= 120; t++) {
      mode.step(PHYSICS_TICK_MS);
      const ent = mode.getSnapshot(30 + t, 'playing', 0).entities.find((e) => e.id === 'p1')!;
      finalEnt = ent;
      if (Math.hypot(ent.vx, ent.vy) === 0) {
        stoppedTick = t;
        break;
      }
    }
    assert.ok(
      stoppedTick > 0,
      `preset=${preset}: expected full rest within 120 ticks`
    );
    coastDistByPreset[preset] = Math.hypot(finalEnt.x - atRelease.x, finalEnt.y - atRelease.y);
    restTickByPreset[preset] = stoppedTick;
    mode.destroy();
  }

  assert.ok(
    coastDistByPreset.tight > 1 && coastDistByPreset.tight < coastDistByPreset.classic,
    `Expected tight coast (${coastDistByPreset.tight.toFixed(1)}px) < classic (${coastDistByPreset.classic.toFixed(1)}px)`
  );
  assert.ok(
    coastDistByPreset.classic < coastDistByPreset.drift,
    `Expected classic coast (${coastDistByPreset.classic.toFixed(1)}px) < drift (${coastDistByPreset.drift.toFixed(1)}px)`
  );
  assert.ok(
    restTickByPreset.tight < restTickByPreset.classic &&
      restTickByPreset.classic < restTickByPreset.drift,
    `Expected rest ticks tight (${restTickByPreset.tight}) < classic (${restTickByPreset.classic}) < drift (${restTickByPreset.drift})`
  );

  console.log(
    `[PASS] Tank Momentum & Drift Presets: classic coast10=${coastDist10.toFixed(1)}px, brake=${brakeStopTicks}t | total coast: tight=${coastDistByPreset.tight.toFixed(1)}px (${restTickByPreset.tight}t) < classic=${coastDistByPreset.classic.toFixed(1)}px (${restTickByPreset.classic}t) < drift=${coastDistByPreset.drift.toFixed(1)}px (${restTickByPreset.drift}t)`
  );
}

function testTankFireAngleWhileRotating(): void {
  const tankMode = new TankMode();
  tankMode.init(makePlayers(2), makeTankSettings({ tankMap: 'rocks', tankReloadMs: 4000 }));

  // 1. Mobile client rotated 0.35 rad ahead of server during RTT while turning & firing
  const p1Start = tankMode.getTankDebug('p1')!;
  const targetFireAngle = p1Start.angle + 0.35;
  tankMode.applyInput('p1', {
    seq: 1,
    moveX: 1,
    moveY: 0,
    action: true,
    fireAngle: targetFireAngle,
  });
  tankMode.step(PHYSICS_TICK_MS);

  const p1Bullet = tankMode.getBulletsDebug().find((b) => b.ownerId === 'p1');
  assert.ok(p1Bullet, 'Expected p1 bullet to spawn on fire tick');
  const p1BulletDir = Math.atan2(p1Bullet.vy, p1Bullet.vx);
  const p1DirErr = Math.abs(shortestAngleDiff(p1BulletDir, targetFireAngle));
  assert.ok(
    p1DirErr < 0.01,
    `Expected bullet direction to match fireAngle (startAngle+0.35) within 0.01 rad, got err=${p1DirErr.toFixed(5)}`
  );

  // 2. Cheat clamping: sending fireAngle = startAngle + Math.PI clamps correction to <= 0.55 rad
  const p2Start = tankMode.getTankDebug('p2')!;
  const cheatAngle = p2Start.angle + Math.PI;
  tankMode.applyInput('p2', {
    seq: 1,
    moveX: 0,
    moveY: 0,
    action: true,
    fireAngle: cheatAngle,
  });
  tankMode.step(PHYSICS_TICK_MS);

  const p2Bullet = tankMode.getBulletsDebug().find((b) => b.ownerId === 'p2');
  assert.ok(p2Bullet, 'Expected p2 bullet to spawn');
  const p2BulletDir = Math.atan2(p2Bullet.vy, p2Bullet.vx);
  const clampedDelta = Math.abs(shortestAngleDiff(p2BulletDir, p2Start.angle));
  assert.ok(
    clampedDelta <= 0.55 + 1e-6 && clampedDelta >= 0.54,
    `Expected cheat fireAngle (+PI) to clamp correction to <= 0.55 rad, got ${clampedDelta.toFixed(5)}`
  );

  tankMode.destroy();

  // 3. GameLoop.applyInput forwards fireAngle end-to-end
  const { io } = createMockServer();
  const loop = new GameLoop(io, 'AIM1', 'tank', makePlayers(2), makeTankSettings({ tankMap: 'rocks' }));
  const initSnap = loop.stepHeadlessForTest(1)!;
  const p1Ent = initSnap.entities.find((e) => e.kind === 'tank' && e.id === 'p1')!;
  const loopFireAngle = p1Ent.angle + 0.35;
  loop.applyInput('p1', {
    seq: 10,
    moveX: 1,
    moveY: 0,
    action: true,
    fireAngle: loopFireAngle,
  });
  const afterSnap = loop.stepHeadlessForTest(1)!;
  assert.equal(afterSnap.tankDrift, 'classic', 'GameLoop snapshot must include tankDrift');
  const loopBullet = afterSnap.entities.find((e) => e.kind === 'bullet' && e.ownerId === 'p1');
  assert.ok(loopBullet, 'Expected bullet in GameLoop snapshot after forwarded fireAngle input');
  const loopBulletDir = Math.atan2(loopBullet.vy, loopBullet.vx);
  const loopDirErr = Math.abs(shortestAngleDiff(loopBulletDir, loopFireAngle));
  assert.ok(
    loopDirErr < 0.01,
    `GameLoop forwarded fireAngle err must be < 0.01 rad, got ${loopDirErr.toFixed(5)}`
  );
  loop.destroy();

  console.log(
    `[PASS] Tank FireAngle Aim & Anti-Cheat: RTT fireAngle err=${p1DirErr.toFixed(5)} rad (<0.01), +PI clamped to ${clampedDelta.toFixed(3)} rad (<=0.55), GameLoop forwarding verified`
  );
}

function testTankWinGameOverTick(): void {
  const { io, snapshots } = createMockServer();
  const players = makePlayers(2);
  players[0].isBot = true; // Bot hunts idle p2 on rocks
  players[1].isBot = false;

  let gameOverCalls = 0;
  let capturedWinner: string | undefined;
  let capturedScores: Record<string, number> = {};

  const loop = new GameLoop(
    io,
    'WIN1',
    'tank',
    players,
    makeTankSettings({ tankMap: 'rocks', tankWinScore: 1, tankReloadMs: 2000 }),
    {
      onGameOver: (scores, winnerText) => {
        gameOverCalls += 1;
        capturedScores = scores;
        capturedWinner = winnerText;
      },
    }
  );

  loop.stepHeadlessForTest(1);
  let reachedGameOver = false;
  for (let t = 0; t < 1200; t++) {
    const snap = loop.stepHeadlessForTest(1);
    if (snap?.phase === 'gameover') {
      reachedGameOver = true;
      break;
    }
  }

  assert.ok(reachedGameOver, 'Expected match with winScore=1 to reach gameover');
  assert.equal(gameOverCalls, 1, 'Expected onGameOver callback to fire once');
  assert.ok(snapshots.length >= 2, 'Expected broadcast snapshots before and at gameover');

  const finalSnapshot = snapshots[snapshots.length - 1];
  const prevSnapshot = snapshots[snapshots.length - 2];
  assert.equal(finalSnapshot.phase, 'gameover', 'Final snapshot phase must be gameover');
  assert.ok(
    finalSnapshot.tick > prevSnapshot.tick,
    `Final gameover snapshot tick (${finalSnapshot.tick}) must strictly exceed previous tick (${prevSnapshot.tick})`
  );
  assert.ok(
    typeof finalSnapshot.winnerText === 'string' && finalSnapshot.winnerText.length > 0,
    'Final gameover snapshot must include non-empty winnerText'
  );
  assert.equal(capturedWinner, finalSnapshot.winnerText);
  assert.ok((capturedScores.p1 ?? 0) >= 1, 'Winner p1 score must be >= 1');
  const p1Stats = finalSnapshot.matchStats?.p1;
  assert.ok(p1Stats, 'Final gameover snapshot must include matchStats for p1');
  assert.ok(p1Stats.shotsFired >= 1, `Expected p1 shotsFired >= 1, got ${p1Stats.shotsFired}`);
  assert.ok(p1Stats.hits >= 1, `Expected p1 hits >= 1, got ${p1Stats.hits}`);
  assert.ok(p1Stats.kills >= 1, `Expected p1 kills >= 1, got ${p1Stats.kills}`);
  assert.ok(p1Stats.bankKills >= 0, `Expected p1 bankKills >= 0, got ${p1Stats.bankKills}`);
  const p2Stats = finalSnapshot.matchStats?.p2;
  assert.ok(p2Stats, 'Final gameover snapshot must include matchStats for p2');

  loop.destroy();
  console.log(
    `[PASS] Tank Win / GameOver Tick: phase=gameover, tick ${prevSnapshot.tick} -> ${finalSnapshot.tick}, winner="${finalSnapshot.winnerText}"`
  );
}

function testCreativeTankBotAI(): void {
  const ai = new TankBotAI();
  const players = makePlayers(2);
  players[0].isBot = true;
  const bot = players[0];

  // Case 1: Incoming bullet aimed straight at bot -> immediate perpendicular evasion
  const evadeSnap: GameSnapshot = {
    tick: 10,
    timestamp: 1000,
    serverTime: 1000,
    mode: 'tank',
    phase: 'playing',
    countdownSec: 0,
    timeRemainingSec: 0,
    mapId: 'rocks',
    scores: { p1: 0, p2: 0 },
    events: [],
    entities: [
      {
        id: 'p1',
        kind: 'tank',
        x: 500,
        y: 360,
        angle: 0,
        vx: 0,
        vy: 0,
        radius: TANK_CONFIG.radius,
        ownerId: 'p1',
        team: 0,
        hp: 1,
        reloadPct: 0.4,
      },
      {
        id: 'p2',
        kind: 'tank',
        x: 900,
        y: 360,
        angle: Math.PI,
        vx: 0,
        vy: 0,
        radius: TANK_CONFIG.radius,
        ownerId: 'p2',
        team: 1,
        hp: 1,
        reloadPct: 1,
      },
      {
        id: 'bullet_1',
        kind: 'bullet',
        x: 340,
        y: 360,
        angle: 0,
        vx: TANK_CONFIG.bulletSpeed,
        vy: 0,
        radius: TANK_CONFIG.bulletRadius,
        ownerId: 'p2',
        bounces: 0,
      },
    ],
  };

  const evadeInput = ai.computeInput(bot, evadeSnap, 1, makeTankSettings({ tankMap: 'rocks' }));
  assert.ok(
    Number.isFinite(evadeInput.moveX) && Number.isFinite(evadeInput.moveY),
    'Evade input must be finite'
  );
  assert.ok(
    Math.abs(evadeInput.moveX) > 0.3 || Math.abs(evadeInput.moveY) > 0.3,
    `Bot must actively evade incoming bullet, got moveX=${evadeInput.moveX}, moveY=${evadeInput.moveY}`
  );

  // Case 2: Enemy behind Big Block monolith (direct LOS blocked) -> bank-shot / flank search without throwing
  const coverSnap: GameSnapshot = {
    tick: 20,
    timestamp: 2000,
    serverTime: 2000,
    mode: 'tank',
    phase: 'playing',
    countdownSec: 0,
    timeRemainingSec: 0,
    mapId: 'big_block',
    scores: { p1: 0, p2: 0 },
    events: [],
    entities: [
      {
        id: 'p1',
        kind: 'tank',
        x: 320,
        y: 260,
        angle: -0.4,
        vx: 0,
        vy: 0,
        radius: TANK_CONFIG.radius,
        ownerId: 'p1',
        team: 0,
        hp: 1,
        reloadPct: 1,
      },
      {
        id: 'p2',
        kind: 'tank',
        x: 600,
        y: 140,
        angle: Math.PI,
        vx: 1.5,
        vy: 0,
        radius: TANK_CONFIG.radius,
        ownerId: 'p2',
        team: 1,
        hp: 1,
        reloadPct: 0.2,
      },
    ],
  };

  const bankOrEngageInput = ai.computeInput(
    bot,
    coverSnap,
    2,
    makeTankSettings({ tankMap: 'big_block' })
  );
  assert.ok(
    Number.isFinite(bankOrEngageInput.moveX) &&
      Number.isFinite(bankOrEngageInput.moveY) &&
      typeof bankOrEngageInput.action === 'boolean',
    'Cover/bank-shot input must be valid and finite'
  );

  // Reloading cycle should flank/maneuver instead of sitting idle
  coverSnap.entities[0].reloadPct = 0.25;
  const flankInput = ai.computeInput(bot, coverSnap, 3, makeTankSettings({ tankMap: 'big_block' }));
  assert.ok(
    Number.isFinite(flankInput.moveX) && Number.isFinite(flankInput.moveY),
    'Reload-cycle flanking input must be finite'
  );
  assert.equal(flankInput.action, false, 'Bot must not trigger action while reloading');

  console.log('[PASS] Creative TankBotAI: bullet evasion, cover bank-shot scan, and reload-cycle flanking verified');
}

function testTankSpeedSettingAndScaling(): void {
  const { io, roomStates } = createMockServer();
  const manager = new RoomManager(io);
  manager.createRoom('host-1', 'HostPlayer');
  assert.equal(
    roomStates[roomStates.length - 1].settings.tankSpeed,
    TANK_DEFAULT_SPEED,
    'Default room settings must include tankSpeed = 1.5'
  );

  manager.updateSettings('host-1', { tankSpeed: 2 });
  assert.equal(roomStates[roomStates.length - 1].settings.tankSpeed, 2);

  // Near-match within 0.001 snaps cleanly; invalid speed is ignored
  manager.updateSettings('host-1', { tankSpeed: 0.7502 as never });
  assert.equal(roomStates[roomStates.length - 1].settings.tankSpeed, 0.75);
  manager.updateSettings('host-1', { tankSpeed: 99 as never });
  assert.equal(roomStates[roomStates.length - 1].settings.tankSpeed, 0.75);
  manager.handleDisconnect('host-1');

  for (const speed of [0.75, 1.5, 2] as const) {
    const mode = new TankMode();
    mode.init(makePlayers(2), makeTankSettings({ tankMap: 'rocks', tankSpeed: speed }));
    const snap = mode.getSnapshot(1, 'playing', 0);
    assert.equal(snap.tankSpeed, speed, `Snapshot must report tankSpeed=${speed}`);

    // Verify turn rate and bullet speed scale linearly from 1.5x baseline
    const before = mode.getTankDebug('p1')!;
    mode.applyInput('p1', { seq: 1, moveX: 1, moveY: 0, action: true });
    mode.step(PHYSICS_TICK_MS);
    const after = mode.getTankDebug('p1')!;
    const expectedTurn = getTankTurnRate(speed) * (PHYSICS_TICK_MS / 1000);
    const actualTurn = Math.abs(shortestAngleDiff(after.angle, before.angle));
    assert.ok(
      Math.abs(actualTurn - expectedTurn) < 1e-4,
      `speed=${speed}: expected turn ${expectedTurn.toFixed(5)}, got ${actualTurn.toFixed(5)}`
    );

    const bullets = mode.getBulletsDebug();
    assert.equal(bullets.length, 1);
    const bulletSpeed = Math.hypot(bullets[0].vx, bullets[0].vy);
    assert.ok(
      Math.abs(bulletSpeed - getTankBulletSpeed(speed)) < 1e-3,
      `speed=${speed}: expected bulletSpeed=${getTankBulletSpeed(speed)}, got ${bulletSpeed}`
    );
    mode.destroy();
  }

  console.log('[PASS] Tank Speed Setting & Scaling: RoomManager validation, snapshot tankSpeed, turn & bullet scaling verified');
}

function maxAchievableMinPairDist(
  spawns: ReadonlyArray<{ x: number; y: number }>,
  count: number
): number {
  if (count <= 1 || spawns.length < count) return Infinity;
  let best = 0;
  const chosen: number[] = [];
  const search = (start: number) => {
    if (chosen.length === count) {
      let minD = Infinity;
      for (let i = 0; i < chosen.length; i++) {
        for (let j = i + 1; j < chosen.length; j++) {
          const d = Math.hypot(
            spawns[chosen[i]].x - spawns[chosen[j]].x,
            spawns[chosen[i]].y - spawns[chosen[j]].y
          );
          if (d < minD) minD = d;
        }
      }
      if (minD > best) best = minD;
      return;
    }
    for (let i = start; i <= spawns.length - (count - chosen.length); i++) {
      chosen.push(i);
      search(i + 1);
      chosen.pop();
    }
  };
  search(0);
  return best;
}

function testTankRandomizedSpawns(): void {
  const tankMapIds = Object.keys(TANK_MAPS) as TankMapId[];
  assert.equal(tankMapIds.length, 14, 'Expected all 14 Tank maps for spawn verification');

  // 1. Validate every map's six spawns against static and dynamic obstacles.
  for (const mapId of tankMapIds) {
    const mapDef = TANK_MAPS[mapId];
    assert.equal(
      mapDef.spawns.length,
      6,
      `${mapId}: expected exactly 6 spawns, got ${mapDef.spawns.length}`
    );

    for (let idx = 0; idx < mapDef.spawns.length; idx++) {
      const sp = mapDef.spawns[idx];
      for (let otherIdx = 0; otherIdx < idx; otherIdx++) {
        const other = mapDef.spawns[otherIdx];
        assert.ok(
          Math.hypot(sp.x - other.x, sp.y - other.y) > 32,
          `${mapId}: spawn[${idx}] duplicates or crowds spawn[${otherIdx}]`
        );
      }
      assert.equal(
        circleOverlapsTankMap(mapId, sp.x, sp.y, TANK_CONFIG.radius),
        false,
        `${mapId}: spawn[${idx}] at (${sp.x}, ${sp.y}) overlaps static wall at TANK_CONFIG.radius`
      );
      assert.equal(
        circleOverlapsTankMap(mapId, sp.x, sp.y, 32),
        false,
        `${mapId}: spawn[${idx}] at (${sp.x}, ${sp.y}) has < 32px clearance from obstacle or arena border`
      );
      for (const gate of mapDef.shortcutGates ?? []) {
        assert.equal(
          circleOverlapsConvexPoly(sp.x, sp.y, 32, gate.polygon),
          false,
          `${mapId}: spawn[${idx}] is too close to dynamic gate ${gate.id}`
        );
      }
      for (const rotator of mapDef.rotators ?? []) {
        const sweepRadius = Math.max(
          ...rotator.localPolygons.flat().map((point) => Math.hypot(point.x, point.y))
        );
        assert.ok(
          Math.hypot(sp.x - rotator.pivot.x, sp.y - rotator.pivot.y) >= sweepRadius + 32,
          `${mapId}: spawn[${idx}] is too close to dynamic rotator ${rotator.id}`
        );
      }
    }

    const maxMapPairDist = maxAchievableMinPairDist(mapDef.spawns, 2);
    const expected2pMinSep = maxMapPairDist * 0.85;

    // Check 2-player and 4-player spawns across multiple restarts
    const seenP1Positions = new Set<string>();
    for (let restart = 0; restart < 12; restart++) {
      const mode2 = new TankMode();
      mode2.init(makePlayers(2), makeTankSettings({ tankMap: mapId }));
      const p1 = mode2.getTankDebug('p1')!;
      const p2 = mode2.getTankDebug('p2')!;
      assert.ok(p1 && p2 && p1.alive && p2.alive, `${mapId}: 2p spawn failed`);
      const sep2 = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      assert.ok(
        sep2 >= expected2pMinSep,
        `${mapId}: 2p spawns too close (${sep2.toFixed(1)}px < ${expected2pMinSep.toFixed(1)}px)`
      );
      assert.equal(circleOverlapsTankMap(mapId, p1.x, p1.y, 32), false);
      assert.equal(circleOverlapsTankMap(mapId, p2.x, p2.y, 32), false);
      seenP1Positions.add(`${Math.round(p1.x)},${Math.round(p1.y)}`);
      mode2.destroy();
    }

    for (const count of [3, 4, 5, 6]) {
      const mode = new TankMode();
      mode.init(makePlayers(count), makeTankSettings({ tankMap: mapId }));
      const coords = Array.from({ length: count }, (_, idx) =>
        mode.getTankDebug(`p${idx + 1}`)
      );
      const expectedSeparation = maxAchievableMinPairDist(mapDef.spawns, count) * 0.85;
      for (let i = 0; i < coords.length; i++) {
        assert.ok(coords[i]?.alive, `${mapId}: ${count}p tank ${i + 1} should spawn alive`);
        assert.equal(
          circleOverlapsTankMap(mapId, coords[i]!.x, coords[i]!.y, 32),
          false,
          `${mapId}: ${count}p spawned tank has less than 32px obstacle clearance`
        );
        for (let j = i + 1; j < coords.length; j++) {
          const d = Math.hypot(coords[i]!.x - coords[j]!.x, coords[i]!.y - coords[j]!.y);
          assert.ok(
            d >= expectedSeparation - 1e-6,
            `${mapId}: ${count}p spawns (${i},${j}) too close (${d.toFixed(1)}px < ${expectedSeparation.toFixed(1)}px)`
          );
        }
      }
      mode.destroy();
    }

    assert.ok(
      seenP1Positions.size >= 2,
      `${mapId}: expected randomized initial spawns across restarts (observed ${seenP1Positions.size} distinct positions)`
    );
  }

  // 2. Trigger real round resets via kills over 4 consecutive rounds on rocks
  const rocksMaxPairDist = maxAchievableMinPairDist(TANK_MAPS.rocks.spawns, 2);
  const rocksMinExpectedSep = rocksMaxPairDist * 0.85;
  const { io } = createMockServer();
  const players = makePlayers(2);
  players[0].isBot = true;
  players[1].isBot = false;

  const loop = new GameLoop(
    io,
    'RAND1',
    'tank',
    players,
    makeTankSettings({ tankMap: 'rocks', tankWinScore: 5, tankReloadMs: 2000, tankSpeed: 2 })
  );

  const roundSpawns: Array<{ p1: { x: number; y: number }; p2: { x: number; y: number } }> = [];
  const initSnap = loop.stepHeadlessForTest(1)!;
  const initP1 = initSnap.entities.find((e) => e.kind === 'tank' && e.id === 'p1')!;
  const initP2 = initSnap.entities.find((e) => e.kind === 'tank' && e.id === 'p2')!;
  roundSpawns.push({ p1: { x: initP1.x, y: initP1.y }, p2: { x: initP2.x, y: initP2.y } });

  let sawRoundBanner = false;
  for (let t = 0; t < 3600 && roundSpawns.length < 4; t++) {
    const snap = loop.stepHeadlessForTest(1);
    if (!snap) break;
    if (snap.roundBanner) {
      sawRoundBanner = true;
      continue;
    }
    if (sawRoundBanner && !snap.roundBanner) {
      const p1Ent = snap.entities.find((e) => e.kind === 'tank' && e.id === 'p1')!;
      const p2Ent = snap.entities.find((e) => e.kind === 'tank' && e.id === 'p2')!;
      if (p1Ent.hp === 1 && p2Ent.hp === 1) {
        sawRoundBanner = false;
        roundSpawns.push({ p1: { x: p1Ent.x, y: p1Ent.y }, p2: { x: p2Ent.x, y: p2Ent.y } });
      }
    }
  }
  loop.destroy();

  assert.equal(roundSpawns.length, 4, `Expected 4 rounds to start, got ${roundSpawns.length}`);

  const p1Distinct = new Set<string>();
  const p2Distinct = new Set<string>();
  for (let r = 0; r < roundSpawns.length; r++) {
    const { p1, p2 } = roundSpawns[r];
    const sep = Math.hypot(p1.x - p2.x, p1.y - p2.y);
    assert.ok(
      sep >= rocksMinExpectedSep,
      `Round ${r + 1}: players spawned too close (${sep.toFixed(1)}px < ${rocksMinExpectedSep.toFixed(1)}px)`
    );
    p1Distinct.add(`${Math.round(p1.x)},${Math.round(p1.y)}`);
    p2Distinct.add(`${Math.round(p2.x)},${Math.round(p2.y)}`);

    if (r > 0) {
      const prev = roundSpawns[r - 1];
      const p1Move = Math.hypot(p1.x - prev.p1.x, p1.y - prev.p1.y);
      const p2Move = Math.hypot(p2.x - prev.p2.x, p2.y - prev.p2.y);
      assert.ok(p1Move > 1, `Round ${r + 1}: p1 repeated exact spawn from round ${r}`);
      assert.ok(p2Move > 1, `Round ${r + 1}: p2 repeated exact spawn from round ${r}`);
    }
  }

  assert.ok(
    p1Distinct.size >= 2 && p2Distinct.size >= 2,
    `Expected >= 2 distinct corner spawns across 4 rounds (p1=${p1Distinct.size}, p2=${p2Distinct.size})`
  );

  console.log(
    `[PASS] Tank Randomized Spawns: all 14 maps clean for 2–6 players (six clear spawns, >=85% max separation), 4-round resets varied`
  );
}

function testPolygonMathHelpers(): void {
  // 1. ensureClockwise reverses CCW and preserves CW in Y-down coordinates
  const ccwSquare: Vec2[] = [
    { x: 0, y: 0 },
    { x: 0, y: 100 },
    { x: 100, y: 100 },
    { x: 100, y: 0 },
  ];
  const cwSquare = ensureClockwise(ccwSquare);
  let signed = 0;
  for (let i = 0; i < cwSquare.length; i++) {
    const a = cwSquare[i];
    const b = cwSquare[(i + 1) % cwSquare.length];
    signed += a.x * b.y - b.x * a.y;
  }
  assert.ok(signed > 0, `Expected positive signed shoelace area for CW, got ${signed}`);

  // Already CW stays unchanged in winding
  const alreadyCw = ensureClockwise(cwSquare);
  assert.deepEqual(alreadyCw, cwSquare, 'ensureClockwise should preserve already-CW vertices');

  // 2. collideCirclePolygon outward normals & penetration (exterior + interior containment)
  const box = ensureClockwise([
    { x: 100, y: 100 },
    { x: 200, y: 100 },
    { x: 200, y: 200 },
    { x: 100, y: 200 },
  ]);

  const topHit = collideCirclePolygon(150, 95, 10, box)!;
  assert.ok(topHit && Math.abs(topHit.nx) < 1e-6 && Math.abs(topHit.ny + 1) < 1e-6);
  assert.ok(Math.abs(topHit.pen - 5) < 1e-6, `Expected top pen=5, got ${topHit.pen}`);

  const rightHit = collideCirclePolygon(205, 150, 10, box)!;
  assert.ok(rightHit && Math.abs(rightHit.nx - 1) < 1e-6 && Math.abs(rightHit.ny) < 1e-6);
  assert.ok(Math.abs(rightHit.pen - 5) < 1e-6);

  const bottomHit = collideCirclePolygon(150, 205, 10, box)!;
  assert.ok(bottomHit && Math.abs(bottomHit.nx) < 1e-6 && Math.abs(bottomHit.ny - 1) < 1e-6);
  assert.ok(Math.abs(bottomHit.pen - 5) < 1e-6);

  const leftHit = collideCirclePolygon(95, 150, 10, box)!;
  assert.ok(leftHit && Math.abs(leftHit.nx + 1) < 1e-6 && Math.abs(leftHit.ny) < 1e-6);
  assert.ok(Math.abs(leftHit.pen - 5) < 1e-6);

  // Interior containment near top edge (y=120 -> 20px inside top edge, r=10 -> pen=30, ny=-1)
  const insideHit = collideCirclePolygon(150, 120, 10, box)!;
  assert.ok(insideHit && Math.abs(insideHit.nx) < 1e-6 && Math.abs(insideHit.ny + 1) < 1e-6);
  assert.ok(Math.abs(insideHit.pen - 30) < 1e-6, `Expected interior pen=30, got ${insideHit.pen}`);

  assert.equal(collideCirclePolygon(250, 150, 10, box), null, 'Non-overlapping circle should return null');

  console.log('[PASS] Polygon Math Helpers: ensureClockwise & collideCirclePolygon outward normals + penetration verified');
}

function testCornerChutesRotator(): void {
  const mode = new TankMode();
  mode.init(makePlayers(2), makeTankSettings({ tankMap: 'corner_chutes', tankReloadMs: 2000 }));

  const initSnap = mode.getSnapshot(0, 'countdown', 3);
  const initRotator = initSnap.tankMapState?.rotators[0];
  assert.ok(initRotator, 'corner_chutes must expose center_spinner_x rotator');
  const countdownStartAngle = initRotator.angle;

  // 1. stepCountdown rotates center_spinner_x cleanly during countdown (~0.9 rad in 1s)
  for (let i = 0; i < 60; i++) {
    mode.stepCountdown(PHYSICS_TICK_MS);
  }
  const afterCountdown1s = mode.getSnapshot(60, 'countdown', 2).tankMapState!.rotators[0];
  const countdownDelta = shortestAngleDiff(afterCountdown1s.angle, countdownStartAngle);
  assert.ok(
    Math.abs(countdownDelta - 0.9) < 0.03,
    `Expected ~0.9 rad rotator advance during 1s countdown, got ${countdownDelta.toFixed(4)}`
  );

  // 2. Active step continues advancing ~0.9 rad in 1s
  const playStartAngle = afterCountdown1s.angle;
  for (let i = 0; i < 60; i++) {
    mode.step(PHYSICS_TICK_MS);
  }
  const after1s = mode.getSnapshot(120, 'playing', 0).tankMapState!.rotators[0];
  const deltaAngle = shortestAngleDiff(after1s.angle, playStartAngle);
  assert.ok(
    Math.abs(deltaAngle - 0.9) < 0.03,
    `Expected ~0.9 rad rotator advance in 1s, got ${deltaAngle.toFixed(4)}`
  );

  // 3. V-pocket bullet shot at (450, 360) toward (640, 360) bounces cleanly out of 90-degree pocket
  const vPocketMode = new TankMode();
  vPocketMode.init(makePlayers(2), makeTankSettings({ tankMap: 'corner_chutes', tankReloadMs: 2000 }));
  vPocketMode.setTankPoseForTest('p2', 1075, 565, (-3 * Math.PI) / 4);
  vPocketMode.setTankPoseForTest('p1', 450, 360, 0);
  vPocketMode.applyInput('p1', { seq: 1, moveX: 0, moveY: 0, action: true });
  vPocketMode.step(PHYSICS_TICK_MS);
  vPocketMode.applyInput('p1', { seq: 2, moveX: 0, moveY: 0, action: false });
  // Move p1 out of the return path so we purely test V-pocket bounce survival
  vPocketMode.setTankPoseForTest('p1', 205, 155, 0);

  let vPocketBounced = false;
  let ticksSurvivedAfterBounce = 0;
  let vPocketPrematureExplosion = false;
  for (let tick = 0; tick < 45; tick++) {
    const events = vPocketMode.step(PHYSICS_TICK_MS);
    const bullets = vPocketMode.getBulletsDebug().filter((b) => b.ownerId === 'p1');
    if (bullets.length === 1 && bullets[0].bounces === 1) {
      vPocketBounced = true;
      ticksSurvivedAfterBounce += 1;
      if (ticksSurvivedAfterBounce >= 6) break;
    } else if (vPocketBounced && bullets.length === 0 && events.some((e) => e.type === 'explosion')) {
      vPocketPrematureExplosion = true;
      break;
    }
  }
  assert.ok(vPocketBounced, 'V-pocket shot at (450,360)->(640,360) must bounce cleanly');
  assert.ok(
    !vPocketPrematureExplosion && ticksSurvivedAfterBounce >= 6,
    `V-pocket bullet must survive >=6 ticks after bounce without exploding on inner arm (survived=${ticksSurvivedAfterBounce})`
  );
  vPocketMode.destroy();

  // 4. Tank in the arm's sweep path gets smoothly pushed with 0 overlap and stays in bounds
  const sweepMode = new TankMode();
  sweepMode.init(makePlayers(2), makeTankSettings({ tankMap: 'corner_chutes', tankReloadMs: 2000 }));
  sweepMode.setTankPoseForTest('p2', 1075, 565, (-3 * Math.PI) / 4);
  // Place p1 directly in the arm sweep path (initialAngle = PI/4 -> arm extends along PI/4 and 3PI/4;
  // at radius 95 ahead of clockwise sweep at angle PI/4 + 0.14)
  const initSweepRot = sweepMode.getSnapshot(0, 'playing', 0).tankMapState!.rotators[0];
  const armSweepAngle = initSweepRot.angle + 0.14;
  const startSweepX = initSweepRot.pivot.x + Math.cos(armSweepAngle) * 95;
  const startSweepY = initSweepRot.pivot.y + Math.sin(armSweepAngle) * 95;
  sweepMode.setTankPoseForTest('p1', startSweepX, startSweepY, 0);

  for (let i = 0; i < 24; i++) {
    sweepMode.step(PHYSICS_TICK_MS);
  }
  const p1After = sweepMode.getTankDebug('p1')!;
  const rotAfter = sweepMode.getSnapshot(24, 'playing', 0).tankMapState!.rotators[0];
  assert.ok(
    p1After.x >= 24 + TANK_CONFIG.radius - 1e-3 &&
      p1After.x <= ARENA_WIDTH - 24 - TANK_CONFIG.radius + 1e-3 &&
      p1After.y >= 24 + TANK_CONFIG.radius - 1e-3 &&
      p1After.y <= ARENA_HEIGHT - 24 - TANK_CONFIG.radius + 1e-3,
    `Tank pushed by rotator must stay inside arena bounds, got (${p1After.x}, ${p1After.y})`
  );
  const pushedDist = Math.hypot(p1After.x - startSweepX, p1After.y - startSweepY);
  assert.ok(pushedDist > 5, `Expected tank in sweep path to be smoothly pushed (>5px), moved ${pushedDist.toFixed(2)}px`);

  // Verify 0 overlap with every transformed rotator polygon
  for (const localPoly of rotAfter.localPolygons) {
    const cos = Math.cos(rotAfter.angle);
    const sin = Math.sin(rotAfter.angle);
    const worldPoly = localPoly.map((v) => ({
      x: rotAfter.pivot.x + v.x * cos - v.y * sin,
      y: rotAfter.pivot.y + v.x * sin + v.y * cos,
    }));
    const overlap = collideCirclePolygon(p1After.x, p1After.y, TANK_CONFIG.radius, worldPoly);
    assert.equal(
      overlap,
      null,
      `Tank swept by rotator must have 0 overlap after step, got pen=${overlap?.pen}`
    );
  }
  sweepMode.destroy();

  mode.destroy();
  console.log('[PASS] Corner Chutes Rotator: countdown spin, 0.9 rad/s, V-pocket bounce, and 0-overlap tangential sweep verified');
}

function testSlantAlleyShortcutGates(): void {
  const mode = new TankMode();
  mode.init(makePlayers(2), makeTankSettings({ tankMap: 'slant_alley', tankReloadMs: 2000 }));

  const initSnap = mode.getSnapshot(0, 'playing', 0);
  const initGates = initSnap.tankMapState?.gates ?? [];
  assert.equal(initGates.length, 7, 'slant_alley must expose 7 shortcut gates');
  assert.ok(
    initGates.every((g) => g.phase === 'closed'),
    'All shortcut gates must start closed'
  );

  // 1. Closed gate reflects bullets
  const targetGate = initGates.find((g) => g.id === 'gate_center')!;
  const gateDef = TANK_MAPS.slant_alley.shortcutGates!.find((g) => g.id === 'gate_center')!;
  const shootStartX = targetGate.center.x - gateDef.normal.x * 65;
  const shootStartY = targetGate.center.y - gateDef.normal.y * 65;
  const aimThroughGate = Math.atan2(
    targetGate.center.y - shootStartY,
    targetGate.center.x - shootStartX
  );

  mode.setTankPoseForTest('p1', shootStartX, shootStartY, aimThroughGate);
  mode.applyInput('p1', { seq: 1, moveX: 0, moveY: 0, action: true });
  mode.step(PHYSICS_TICK_MS);
  mode.applyInput('p1', { seq: 2, moveX: 0, moveY: 0, action: false });

  let closedBounced = false;
  for (let i = 0; i < 20; i++) {
    const events = mode.step(PHYSICS_TICK_MS);
    if (events.some((e) => e.type === 'bounce')) {
      closedBounced = true;
      break;
    }
  }
  assert.ok(closedBounced, 'Bullet fired at closed shortcut gate must bounce');

  // 2. Step through a full cycle (~520 ticks = 8.67s) and verify closed -> opening -> open -> closing -> closed
  const seenPhases = new Map<string, Set<string>>();
  for (const g of initGates) seenPhases.set(g.id, new Set(['closed']));

  let openedGateId: string | null = null;
  let testedOpenPassThrough = false;

  for (let t = 0; t < 540; t++) {
    mode.step(PHYSICS_TICK_MS);
    const snap = mode.getSnapshot(t + 100, 'playing', 0);
    const gates = snap.tankMapState?.gates ?? [];

    for (const g of gates) {
      seenPhases.get(g.id)?.add(g.phase);
    }

    if (!testedOpenPassThrough) {
      const openGate = gates.find((g) => g.phase === 'open');
      if (openGate) {
        openedGateId = openGate.id;
        const gDef = TANK_MAPS.slant_alley.shortcutGates!.find((g) => g.id === openGate.id)!;
        const sx = openGate.center.x - gDef.normal.x * 65;
        const sy = openGate.center.y - gDef.normal.y * 65;
        const targetX = openGate.center.x + gDef.normal.x * 65;
        const targetY = openGate.center.y + gDef.normal.y * 65;
        const angle = Math.atan2(targetY - sy, targetX - sx);

        // Use p2 (fresh reload) to fire cleanly through the open gate
        mode.setTankPoseForTest('p2', sx, sy, angle);
        mode.applyInput('p2', { seq: 100 + t, moveX: 0, moveY: 0, action: true });
        mode.step(PHYSICS_TICK_MS);
        mode.applyInput('p2', { seq: 101 + t, moveX: 0, moveY: 0, action: false });

        let crossedGateSide = false;
        for (let s = 0; s < 25; s++) {
          mode.step(PHYSICS_TICK_MS);
          const b = mode.getBulletsDebug().find((bul) => bul.ownerId === 'p2');
          if (b) {
            const side =
              (b.x - openGate.center.x) * gDef.normal.x +
              (b.y - openGate.center.y) * gDef.normal.y;
            if (side > 25 && b.bounces === 0) {
              crossedGateSide = true;
              break;
            }
          }
        }
        assert.ok(crossedGateSide, `Bullet must pass straight through open gate ${openGate.id} without bouncing`);
        testedOpenPassThrough = true;
      }
    }
  }

  assert.ok(testedOpenPassThrough && openedGateId, 'Expected at least one shortcut gate to open');
  const phasesForOpened = seenPhases.get(openedGateId!)!;
  for (const required of ['closed', 'opening', 'open', 'closing']) {
    assert.ok(
      phasesForOpened.has(required),
      `Gate ${openedGateId} missing phase '${required}' (saw: ${Array.from(phasesForOpened).join(', ')})`
    );
  }

  // Verify the opened gate returned to closed by end of cycle
  const endSnap = mode.getSnapshot(700, 'playing', 0);
  const endGate = endSnap.tankMapState?.gates.find((g) => g.id === openedGateId);
  assert.equal(endGate?.phase, 'closed', `Gate ${openedGateId} should return to closed after closing phase`);

  mode.destroy();
  console.log('[PASS] Slant Alley Shortcut Gates: closed->opening->open->closing->closed & bullet pass-through verified');
}

function testXCutterSeamDebounce(): void {
  const mode = new TankMode();
  mode.init(makePlayers(2), makeTankSettings({ tankMap: 'x_cutter', tankReloadMs: 2000 }));

  // Aim straight up from arena center (640, 360) directly into the top chevron tip seam at (640, 272)
  mode.setTankPoseForTest('p1', 640, 340, -Math.PI / 2);
  mode.applyInput('p1', { seq: 1, moveX: 0, moveY: 0, action: true });
  mode.step(PHYSICS_TICK_MS);
  mode.applyInput('p1', { seq: 2, moveX: 0, moveY: 0, action: false });

  let sawSingleBounceSurvival = false;
  for (let tick = 0; tick < 20; tick++) {
    mode.step(PHYSICS_TICK_MS);
    const bullets = mode.getBulletsDebug().filter((b) => b.ownerId === 'p1');
    if (bullets.length === 1 && bullets[0].bounces === 1) {
      sawSingleBounceSurvival = true;
      break;
    }
  }

  assert.ok(
    sawSingleBounceSurvival,
    'Bullet hitting X-Cutter chevron seam must bounce cleanly (bounces=1) instead of double-counting & exploding'
  );

  mode.destroy();
  console.log('[PASS] X-Cutter Seam Debounce: bullet survived chevron miter seam with 1 bounce');
}

function triggerDeterministicTankRoundWin(
  mode: TankMode,
  mapId: TankMapId,
  seqBase: number
): { bannerSnap: GameSnapshot; nextRoundSnap: GameSnapshot; nextSeq: number } {
  const sp = TANK_MAPS[mapId].spawns[0];
  const clearAngle = findClearestTankAngle(mapId, sp.x, sp.y, TANK_CONFIG.radius + 4);
  const targetX = sp.x + Math.cos(clearAngle) * 58;
  const targetY = sp.y + Math.sin(clearAngle) * 58;

  mode.setTankPoseForTest('p1', sp.x, sp.y, clearAngle);
  mode.setTankPoseForTest('p2', targetX, targetY, clearAngle + Math.PI);

  let seq = seqBase;
  mode.applyInput('p1', { seq: seq++, moveX: 0, moveY: 0, action: true });
  mode.step(PHYSICS_TICK_MS);
  mode.applyInput('p1', { seq: seq++, moveX: 0, moveY: 0, action: false });

  let bannerSnap: GameSnapshot | null = null;
  for (let i = 0; i < 60; i++) {
    mode.step(PHYSICS_TICK_MS);
    const snap = mode.getSnapshot(1000 + i, 'playing', 0);
    if (snap.roundBanner) {
      bannerSnap = snap;
      break;
    }
  }
  assert.ok(bannerSnap, `${mapId}: expected roundBanner after eliminating p2`);

  const survivingBefore = mode.getTankDebug('p1')!;
  mode.applyInput('p1', {
    seq: seq++,
    moveX: 1,
    moveY: 1,
    action: true,
  });
  for (let i = 0; i < 12; i++) mode.step(PHYSICS_TICK_MS);
  const survivingDuringBanner = mode.getTankDebug('p1')!;
  assert.ok(survivingDuringBanner.alive, `${mapId}: surviving tank must remain alive during round banner`);
  assert.ok(
    Math.abs(shortestAngleDiff(survivingDuringBanner.angle, survivingBefore.angle)) > 0.05,
    `${mapId}: surviving tank should be able to turn during round banner`
  );
  assert.ok(
    Math.hypot(
      survivingDuringBanner.x - survivingBefore.x,
      survivingDuringBanner.y - survivingBefore.y
    ) > 1,
    `${mapId}: surviving tank should be able to move during round banner`
  );
  assert.equal(mode.getBulletsDebug().length, 0, `${mapId}: firing must be disabled during round banner`);
  assert.ok(
    mode.getSnapshot(1012, 'playing', 0).roundBanner,
    `${mapId}: 3-second round banner should still be active after 12 ticks`
  );

  let nextRoundSnap: GameSnapshot | null = null;
  for (let i = 0; i < Math.ceil(TANK_CONFIG.roundEndPauseMs / PHYSICS_TICK_MS) + 10; i++) {
    mode.step(PHYSICS_TICK_MS);
    const snap = mode.getSnapshot(2000 + i, 'playing', 0);
    if (!snap.roundBanner) {
      nextRoundSnap = snap;
      break;
    }
  }
  assert.ok(nextRoundSnap, `${mapId}: expected next round to start after pause`);

  return { bannerSnap, nextRoundSnap, nextSeq: seq };
}

function testTankKickDuringRoundEnd(): void {
  const mode = new TankMode();
  mode.init(makePlayers(3), makeTankSettings({ tankMap: 'rocks', tankWinScore: 5 }));
  mode.setTankAliveForTest('p2', false);
  mode.setTankAliveForTest('p3', false);
  mode.removePlayer('p2');
  mode.step(PHYSICS_TICK_MS);

  const banner = mode.getSnapshot(1, 'playing', 0);
  assert.ok(banner.roundBanner, 'Two eliminated players should leave a one-survivor round banner');
  const scoreBeforeKick = banner.scores.p1;
  mode.removePlayer('p3');

  for (let tick = 0; tick < 179; tick++) mode.step(PHYSICS_TICK_MS);
  const beforeTimerExpiry = mode.getSnapshot(180, 'playing', 0);
  assert.ok(beforeTimerExpiry.roundBanner, 'A kick must not reset or prematurely end the 3000ms banner');
  assert.equal(
    beforeTimerExpiry.scores.p1,
    scoreBeforeKick,
    'Removing a player during the banner must not award a duplicate point'
  );

  mode.step(PHYSICS_TICK_MS);
  if (mode.getSnapshot(181, 'playing', 0).roundBanner) {
    mode.step(PHYSICS_TICK_MS);
  }
  assert.equal(
    mode.getSnapshot(181, 'playing', 0).roundBanner,
    undefined,
    'The next round should begin when the original 3000ms pause expires'
  );
  mode.destroy();
  console.log('[PASS] Tank Kick During Round End: no duplicate score or pause reset during the 3000ms banner');
}

function testTankPlaylistStageRotation(): void {
  const playlist: TankMapId[] = ['octagon', 'corner_chutes', 'slant_alley'];
  const players = makePlayers(2);
  const mode = new TankMode();
  mode.init(
    players,
    makeTankSettings({
      tankMap: 'rocks',
      tankStageMode: 'playlist',
      tankStageQueue: playlist,
      tankWinScore: 7,
      tankReloadMs: 2000,
    })
  );

  const r1 = mode.getSnapshot(0, 'playing', 0);
  assert.equal(r1.roundNumber, 1, 'Round 1 should report roundNumber=1');
  assert.equal(r1.mapId, 'octagon', 'Round 1 mapId should be octagon');
  assert.equal(r1.tankMapState?.mapId, 'octagon');
  assert.equal(r1.nextMapId, undefined, 'nextMapId must be undefined mid-round');

  // Round 1 -> Round 2 (corner_chutes)
  const t1 = triggerDeterministicTankRoundWin(mode, 'octagon', 1);
  assert.equal(
    t1.bannerSnap.nextMapId,
    'corner_chutes',
    'Round 1 banner should announce nextMapId=corner_chutes'
  );
  assert.equal(t1.nextRoundSnap.roundNumber, 2);
  assert.equal(t1.nextRoundSnap.mapId, 'corner_chutes');
  assert.equal(t1.nextRoundSnap.tankMapState?.mapId, 'corner_chutes');
  assert.equal(t1.nextRoundSnap.nextMapId, undefined);
  assert.ok(
    (t1.nextRoundSnap.tankMapState?.rotators.length ?? 0) > 0,
    'corner_chutes must have active rotator after stage switch'
  );

  const freshCorner = new TankMode();
  freshCorner.init(players, makeTankSettings({ tankMap: 'corner_chutes' }));
  assert.equal(
    mode.getWallBodyCountDebug(),
    freshCorner.getWallBodyCountDebug(),
    'Switched corner_chutes wallBody count must match fresh arena (zero leaked walls)'
  );
  assert.equal(
    mode.getWorldBodyCountDebug(),
    freshCorner.getWorldBodyCountDebug(),
    'Switched corner_chutes total world body count must match fresh arena'
  );
  freshCorner.destroy();

  // Round 2 -> Round 3 (slant_alley)
  const t2 = triggerDeterministicTankRoundWin(mode, 'corner_chutes', t1.nextSeq);
  assert.equal(t2.bannerSnap.nextMapId, 'slant_alley');
  assert.equal(t2.nextRoundSnap.roundNumber, 3);
  assert.equal(t2.nextRoundSnap.mapId, 'slant_alley');
  assert.equal(t2.nextRoundSnap.tankMapState?.mapId, 'slant_alley');
  assert.equal(
    t2.nextRoundSnap.tankMapState?.gates.length,
    7,
    'slant_alley must have 7 active shortcut gates after stage switch'
  );

  const freshSlant = new TankMode();
  freshSlant.init(players, makeTankSettings({ tankMap: 'slant_alley' }));
  assert.equal(
    mode.getWallBodyCountDebug(),
    freshSlant.getWallBodyCountDebug(),
    'Switched slant_alley wallBody count must match fresh arena (zero leaked walls)'
  );
  assert.equal(
    mode.getWorldBodyCountDebug(),
    freshSlant.getWorldBodyCountDebug(),
    'Switched slant_alley total world body count must match fresh arena'
  );
  freshSlant.destroy();

  // Round 3 -> Round 4 (loops back to octagon)
  const t3 = triggerDeterministicTankRoundWin(mode, 'slant_alley', t2.nextSeq);
  assert.equal(t3.bannerSnap.nextMapId, 'octagon');
  assert.equal(t3.nextRoundSnap.roundNumber, 4);
  assert.equal(t3.nextRoundSnap.mapId, 'octagon');
  assert.equal(t3.nextRoundSnap.tankMapState?.mapId, 'octagon');

  const freshOctagon = new TankMode();
  freshOctagon.init(players, makeTankSettings({ tankMap: 'octagon' }));
  assert.equal(mode.getWallBodyCountDebug(), freshOctagon.getWallBodyCountDebug());
  assert.equal(mode.getWorldBodyCountDebug(), freshOctagon.getWorldBodyCountDebug());
  freshOctagon.destroy();

  mode.destroy();
  console.log(
    '[PASS] Playlist Stage Rotation: octagon -> corner_chutes (rotator) -> slant_alley (gates) -> octagon with zero leaked bodies'
  );
}

function testTankRandomStageRotation(): void {
  const mode = new TankMode();
  mode.init(
    makePlayers(2),
    makeTankSettings({
      tankStageMode: 'random',
      tankWinScore: 15,
      tankReloadMs: 2000,
    })
  );

  const visitedMaps: TankMapId[] = [];
  let seq = 1;
  let currentSnap = mode.getSnapshot(0, 'playing', 0);
  assert.equal(currentSnap.roundNumber, 1);
  let currentMap = currentSnap.mapId as TankMapId;
  assert.ok(ALL_TANK_MAP_IDS.includes(currentMap), `Invalid random Round 1 map: ${currentMap}`);
  visitedMaps.push(currentMap);

  for (let resetIdx = 0; resetIdx < 6; resetIdx++) {
    const res = triggerDeterministicTankRoundWin(mode, currentMap, seq);
    seq = res.nextSeq;
    const nextMap = res.nextRoundSnap.mapId as TankMapId;
    assert.ok(ALL_TANK_MAP_IDS.includes(nextMap), `Invalid random map: ${nextMap}`);
    assert.notEqual(
      nextMap,
      currentMap,
      `Random stage rotation must not repeat back-to-back (${currentMap} -> ${nextMap})`
    );
    assert.equal(res.nextRoundSnap.roundNumber, resetIdx + 2);

    const p1 = mode.getTankDebug('p1')!;
    const p2 = mode.getTankDebug('p2')!;
    assert.ok(p1.alive && p2.alive, `Round ${resetIdx + 2}: both players must spawn alive`);
    assert.equal(
      circleOverlapsTankMap(nextMap, p1.x, p1.y, TANK_CONFIG.radius),
      false,
      `${nextMap}: p1 spawn overlaps wall`
    );
    assert.equal(
      circleOverlapsTankMap(nextMap, p2.x, p2.y, TANK_CONFIG.radius),
      false,
      `${nextMap}: p2 spawn overlaps wall`
    );

    currentMap = nextMap;
    visitedMaps.push(nextMap);
  }

  mode.destroy();
  console.log(
    `[PASS] Random Stage Rotation: 6 round resets with zero back-to-back repeats & valid spawns (${visitedMaps.join(' -> ')})`
  );
}

function testColorsAndTankCustomization(): void {
  assert.equal(PLAYER_COLORS.length, 20, 'Expected 20 player colors');
  for (const hex of PLAYER_COLORS) {
    assert.ok(
      typeof PLAYER_COLOR_NAMES[hex] === 'string' && PLAYER_COLOR_NAMES[hex].length > 0,
      `Missing color name for ${hex}`
    );
  }

  const { io, roomStates, errors } = createMockServer();
  const manager = new RoomManager(io);

  // Create room using 11th color & custom tank parts
  manager.createRoom('host-1', 'Alpha', PLAYER_COLORS[10], {
    hull: 'sleek',
    accent: 'cyan',
  });
  let state = roomStates[roomStates.length - 1];
  const host = state.players.find((p) => p.id === 'host-1')!;
  assert.equal(host.color, PLAYER_COLORS[10]);
  assert.deepEqual(host.tankCustomization, {
    hull: 'sleek',
    turret: DEFAULT_TANK_CUSTOMIZATION.turret,
    pattern: DEFAULT_TANK_CUSTOMIZATION.pattern,
    accent: 'cyan',
  });

  // Join with 20th color & mix of valid/invalid customization fields
  manager.joinRoom('p-2', state.code, 'Bravo', PLAYER_COLORS[19], {
    hull: 'bogus_hull' as TankCustomization['hull'],
    turret: 'twin',
  });
  state = roomStates[roomStates.length - 1];
  const p2 = state.players.find((p) => p.id === 'p-2')!;
  assert.equal(p2.color, PLAYER_COLORS[19]);
  assert.deepEqual(p2.tankCustomization, {
    hull: 'standard',
    turret: 'twin',
    pattern: 'solid',
    accent: 'match',
  });

  // Update color to another new palette color & partially update customization
  manager.selectColor('p-2', PLAYER_COLORS[13]);
  manager.selectTankCustomization('p-2', { pattern: 'chevron', accent: 'gold' });
  state = roomStates[roomStates.length - 1];
  const p2Updated = state.players.find((p) => p.id === 'p-2')!;
  assert.equal(p2Updated.color, PLAYER_COLORS[13]);
  assert.deepEqual(p2Updated.tankCustomization, {
    hull: 'standard',
    turret: 'twin',
    pattern: 'chevron',
    accent: 'gold',
  });

  // Add bot & check distinct customization + stage settings validation
  manager.addBot('host-1');
  state = roomStates[roomStates.length - 1];
  const bot = state.players.find((p) => p.isBot)!;
  assert.ok(bot.tankCustomization, 'Bot should receive preset tankCustomization');

  manager.updateSettings('host-1', {
    tankStageMode: 'playlist',
    tankStageQueue: ['octagon', 'not_a_real_map' as TankMapId, 'corner_chutes'],
  });
  state = roomStates[roomStates.length - 1];
  assert.equal(state.settings.tankStageMode, 'playlist');
  assert.deepEqual(state.settings.tankStageQueue, ['octagon', 'corner_chutes']);

  manager.updateSettings('host-1', {
    tankStageQueue: [],
  });
  state = roomStates[roomStates.length - 1];
  assert.deepEqual(state.settings.tankStageQueue, [state.settings.tankMap]);
  assert.equal(errors.length, 0, `Unexpected errors: ${errors.join(', ')}`);

  // Verify TankMode snapshot preserves tankCustomization on tank entities
  const mode = new TankMode();
  mode.init(state.players, state.settings);
  const snap = mode.getSnapshot(0, 'playing', 0);
  const snapP2 = snap.entities.find((e) => e.kind === 'tank' && e.id === 'p-2');
  assert.deepEqual(snapP2?.tankCustomization, p2Updated.tankCustomization);
  mode.destroy();

  manager.handleDisconnect('p-2');
  manager.handleDisconnect('host-1');
  console.log('[PASS] 20 Colors & Tank Customization: RoomManager validation, partial merge, bot presets & snapshot propagation verified');
}

function testRoyaleRoomCapacity(): void {
  const mocks = createMockServer();
  const manager = new RoomManager(mocks.io);
  manager.createRoom('royale-host', 'Host');
  manager.selectMode('royale-host', 'royale');
  const code = mocks.roomStates.at(-1)!.code;
  for (let i = 0; i < ROYALE_MAX_PLAYERS - 1; i++) manager.addBot('royale-host');
  assert.equal(mocks.roomStates.at(-1)!.players.length, 10);
  manager.joinRoom('royale-guest', code, 'Guest');
  assert.equal(mocks.roomStates.at(-1)!.players.length, 10);
  assert.match(mocks.errors.at(-1) ?? '', /maximum 10/);
  manager.selectMode('royale-host', 'tank');
  assert.equal(mocks.roomStates.at(-1)!.mode, 'tank');
  assert.equal(mocks.roomStates.at(-1)!.players.length, MAX_PLAYERS);

  const humanMocks = createMockServer();
  const humanManager = new RoomManager(humanMocks.io);
  humanManager.createRoom('human-host', 'Host');
  humanManager.selectMode('human-host', 'royale');
  const humanCode = humanMocks.roomStates.at(-1)!.code;
  for (let i = 0; i < 6; i++) humanManager.joinRoom(`human-${i}`, humanCode, `Human ${i}`);
  for (let i = 0; i < 3; i++) humanManager.addBot('human-host');
  humanManager.selectMode('human-host', 'tank');
  assert.equal(humanMocks.roomStates.at(-1)!.mode, 'royale');
  assert.match(humanMocks.errors.at(-1) ?? '', /Remove extra players/);
  console.log('[PASS] Royale room capacity: ten-player cap, bot trimming, and human overflow rejection');
}

function testRoyaleMapAndSniperTrace(): void {
  const inside = (point: Vec2): boolean => {
    let contained = false;
    for (let i = 0, j = ROYALE_RIM_VERTICES.length - 1; i < ROYALE_RIM_VERTICES.length; j = i++) {
      const a = ROYALE_RIM_VERTICES[i], b = ROYALE_RIM_VERTICES[j];
      if ((a.y > point.y) !== (b.y > point.y) &&
        point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) contained = !contained;
    }
    return contained;
  };
  const segmentDistance = (point: Vec2, a: Vec2, b: Vec2): number => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((point.x-a.x)*dx+(point.y-a.y)*dy)/(dx*dx+dy*dy)));
    return Math.hypot(point.x-a.x-dx*t,point.y-a.y-dy*t);
  };
  const polygonDistance = (point: Vec2, polygon: ReadonlyArray<Vec2>): number => {
    if (pointInConvexPoly(point.x,point.y,polygon)) return 0;
    return Math.min(...polygon.map((a,i)=>segmentDistance(point,a,polygon[(i+1)%polygon.length])));
  };
  assert.equal(ROYALE_SPAWNS.length, 10);
  assert.ok(ROYALE_SPAWNS.every(inside), 'Every Royale spawn must be within the rim');
  const rimWalls = buildRimWallPolygons(ROYALE_RIM_VERTICES);
  const gear = ROYALE_ROTATORS[0];
  const gearRadius = Math.hypot(130, 130) + 18;
  for (const spawn of ROYALE_SPAWNS) {
    const staticClearance = [...rimWalls, ...ROYALE_OBSTACLES.map((obstacle) => obstacle.points)]
      .reduce((clearance, polygon) => Math.min(clearance, polygonDistance(spawn, polygon)), Infinity);
    assert.ok(staticClearance >= 42, `Spawn clearance from walls below 42px: ${JSON.stringify(spawn)} (${staticClearance})`);
    assert.ok(Math.hypot(spawn.x-gear.pivot.x,spawn.y-gear.pivot.y)-gearRadius >= 42, 'Spawn overlaps Foundry Gear');
    for (const gate of ROYALE_GATES) assert.ok(polygonDistance(spawn,gate.polygon)>=42,'Spawn overlaps a Citadel gate');
    for (const crate of ROYALE_INITIAL_CRATES) assert.ok(Math.hypot(spawn.x-crate.x,spawn.y-crate.y)-crate.size/Math.SQRT2>=42,'Spawn overlaps a crate');
    for (const barrel of ROYALE_INITIAL_BARRELS) assert.ok(Math.hypot(spawn.x-barrel.x,spawn.y-barrel.y)-barrel.radius>=42,'Spawn overlaps a barrel');
  }
  const trace = traceSniperLaser(0,0,0,ROYALE_CONFIG.sniperBulletRange,ROYALE_CONFIG.sniperLaserBouncePreviewPx,[
    [{x:100,y:-100},{x:120,y:-100},{x:120,y:100},{x:100,y:100}],
  ]);
  assert.equal(trace.segments.length,2,'A reflected sniper ray should include its preview stub');
  assert.equal(trace.hitPoint?.x,100);
  assert.ok(Math.abs(Math.hypot(trace.segments[1].x2-trace.segments[1].x1,trace.segments[1].y2-trace.segments[1].y1)-185)<0.01);
  console.log('[PASS] Scorched Basin geometry: rim, 10 clear spawns, and shared reflected sniper laser');
}

function testRoyaleBotSimulation(): void {
  const { io } = createMockServer();
  const bots = makePlayers(ROYALE_MAX_PLAYERS).map((player) => ({ ...player, isBot: true }));
  const loop = new GameLoop(io, 'ROY', 'royale', bots, makeTankSettings());
  const initial = loop.stepHeadlessForTest(1)!;
  const final = loop.stepHeadlessForTest(400)!;
  assert.equal(final.mode, 'royale');
  assert.equal(final.entities.filter((entity) => entity.kind === 'tank').length, ROYALE_MAX_PLAYERS);
  assert.ok(final.royaleState);
  assert.ok(final.royaleState!.zone.phaseTimeLeftSec < initial.royaleState!.zone.phaseTimeLeftSec);
  for (const entity of final.entities) {
    assert.ok(Number.isFinite(entity.x) && Number.isFinite(entity.y));
    assert.ok(Number.isFinite(entity.vx) && Number.isFinite(entity.vy));
  }
  const telegraph = loop.stepHeadlessForTest(250)!.royaleState!.supplyTelegraphs[0];
  assert.ok(telegraph, 'The first supply drop should telegraph before landing');
  assert.equal(telegraph.x, 1700);
  assert.equal(telegraph.y, 1100);
  const landed = loop.stepHeadlessForTest(250)!.royaleState!;
  assert.ok(landed.pickups.some((pickup) => pickup.isSupplyDrop), 'The telegraphed supply drop should land');
  loop.destroy();
  console.log('[PASS] Royale headless simulation: ten bots, storm progression, supply telegraph, and finite snapshots');
}

interface RoyaleDebugTank {
  player: PlayerInfo;
  body: Matter.Body;
  alive: boolean;
  angle: number;
  input: PlayerInput;
  reloadMs: number;
  driveVx: number;
  driveVy: number;
  kills: number;
  shotsFired: number;
  hits: number;
  bankKills: number;
  bodyInWorld: boolean;
  sniper: boolean;
  ricochet: boolean;
  gadget: 'emp_mine' | 'decoy_flare' | null;
  stationaryMs: number;
  fireRevealMs: number;
  empSlowMs: number;
  empFreezeMs: number;
  spawnProtectMs: number;
  overheat: number;
}

interface RoyaleDebugBullet {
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
  seamDebounceMs: number;
  kind: 'normal' | 'sniper' | 'ricochet';
}

interface RoyaleDebugInternals {
  engine: Matter.Engine;
  tanks: Map<string, RoyaleDebugTank>;
  bullets: RoyaleDebugBullet[];
  crates: Array<{ id: string; x: number; y: number; size: number; angle: number; body: Matter.Body }>;
  barrels: Array<{ id: string; x: number; y: number; radius: number; fuseMs: number; fusePct: number; body: Matter.Body }>;
  mines: Array<{ id: string; ownerId: string; x: number; y: number; armed: boolean; armPct: number; armMs: number }>;
  pings: Array<{ id: string; x: number; y: number; kind: string; ttlMs: number; maxTtlMs: number; ownerId?: string }>;
  wallPolys: Vec2[][];
  zone: { currentX: number; currentY: number; currentRadius: number; nextX: number; nextY: number; nextRadius: number; phase: number; shrinking: boolean; phaseTimeLeftSec: number };
  phaseStartX: number;
  phaseStartY: number;
  phaseStartRadius: number;
  zoneTimerMs: number;
  rotators: { step(dtSec: number, bodies: Matter.Body[], radius: number, bounds: { width: number; height: number; border: number }): void } | null;
  useGadget(tank: RoyaleDebugTank): void;
  fire(tank: RoyaleDebugTank): void;
  stepBullets(dtMs: number): void;
  stepObjects(dtMs: number): void;
  stepTanks(dtMs: number): void;
  stepMinesAndDecoys(dtMs: number): void;
  advanceZone(dtMs: number): void;
  eliminate(tank: RoyaleDebugTank, shooterId: string | null, cause?: string, bullet?: RoyaleDebugBullet): void;
}

function makeRoyaleMode(count = 3): { mode: RoyaleMode; debug: RoyaleDebugInternals } {
  const mode = new RoyaleMode();
  mode.init(makePlayers(count));
  const debug = mode as unknown as RoyaleDebugInternals;
  for (const [index, tank] of [...debug.tanks.values()].entries()) {
    Matter.Body.setPosition(tank.body, { x: 900 + index * 400, y: 1700 });
    Matter.Body.setVelocity(tank.body, { x: 0, y: 0 });
    tank.driveVx = 0;
    tank.driveVy = 0;
    tank.spawnProtectMs = 0;
  }
  return { mode, debug };
}

function testRoyaleCombatAndCleanup(): void {
  const { mode, debug } = makeRoyaleMode();
  const shooter = debug.tanks.get('p1')!;
  const victim = debug.tanks.get('p2')!;
  shooter.reloadMs = 3000;
  shooter.ricochet = true;
  debug.fire(shooter);
  assert.equal(shooter.ricochet, false, 'Super Ricochet must be consumed by its shot');
  assert.equal(debug.bullets.at(-1)?.maxBounces, 3);

  const bodyCount = Matter.Composite.allBodies(debug.engine.world).length;
  debug.eliminate(victim, shooter.player.id, undefined, debug.bullets.at(-1));
  assert.equal(victim.bodyInWorld, false);
  assert.equal(Matter.Composite.allBodies(debug.engine.world).length, bodyCount - 1);
  assert.ok(shooter.reloadMs <= ROYALE_CONFIG.killReloadCapMs);
  assert.ok(shooter.kills === 1 && shooter.bankKills === 0);
  assert.ok(mode.getSnapshot(1, 'playing', 0).events.some((event) => event.type === 'explosion'));
  const stats = mode.getSnapshot(1, 'playing', 0).matchStats?.[shooter.player.id];
  assert.equal(stats?.shotsFired, 1);
  assert.equal(stats?.kills, 1);
  mode.destroy();

  const range = makeRoyaleMode();
  for (const tank of range.debug.tanks.values()) Matter.Body.setPosition(tank.body, { x: tank.body.position.x, y: 1200 });
  range.debug.bullets.push({
    id: 'open-range', ownerId: 'p1', x: 1000, y: 1700, vx: 800, vy: 0,
    bounces: 0, maxBounces: 1, segmentDist: 0, maxSegmentDist: 800,
    piercesLeft: 0, ageMs: 0, seamDebounceMs: 0, kind: 'normal',
  });
  for (let i = 0; i < 19; i++) range.debug.stepBullets(50);
  assert.ok(range.debug.bullets[0]?.segmentDist > 740 && range.debug.bullets[0]?.segmentDist < 800);
  range.debug.stepBullets(50);
  assert.equal(range.debug.bullets.length, 0, 'Open-space normal shot should expire at 800px');
  range.mode.destroy();

  const bounce = makeRoyaleMode();
  for (const tank of bounce.debug.tanks.values()) Matter.Body.setPosition(tank.body, { x: tank.body.position.x, y: 1200 });
  bounce.debug.bullets.push({
    id: 'bounce-range', ownerId: 'p1', x: 450, y: 350, vx: 800, vy: 0,
    bounces: 0, maxBounces: 1, segmentDist: 0, maxSegmentDist: 800,
    piercesLeft: 0, ageMs: 0, seamDebounceMs: 0, kind: 'normal',
  });
  for (let i = 0; i < 2; i++) bounce.debug.stepBullets(50);
  assert.ok(bounce.debug.bullets[0]?.bounces === 1, JSON.stringify(bounce.debug.bullets[0] ?? null));
  bounce.debug.bullets[0].x = 1000;
  bounce.debug.bullets[0].y = 1700;
  bounce.debug.bullets[0].vx = 800;
  bounce.debug.bullets[0].vy = 0;
  assert.ok(bounce.debug.bullets[0].segmentDist < 800, 'Bounce should reset segment range');
  for (let i = 0; i < 19 && bounce.debug.bullets.length > 0; i++) bounce.debug.stepBullets(50);
  bounce.debug.stepBullets(50);
  assert.equal(bounce.debug.bullets.length, 0, `Bounced shot should expire after its reset segment: ${JSON.stringify(bounce.debug.bullets[0] ?? null)}`);
  bounce.mode.destroy();
  console.log('[PASS] Royale combat: ricochet single-use, bounce-reset range, kill reload cap, stats, and body cleanup');
}

function testRoyaleSniperAndGadgets(): void {
  const { mode, debug } = makeRoyaleMode();
  const sniper = debug.tanks.get('p1')!;
  const nearby = debug.tanks.get('p2')!;
  const distant = debug.tanks.get('p3')!;
  Matter.Body.setPosition(sniper.body, { x: 700, y: 1600 });
  Matter.Body.setPosition(nearby.body, { x: 1700, y: 1600 });
  Matter.Body.setPosition(distant.body, { x: 2700, y: 1600 });
  sniper.sniper = true;
  debug.stepTanks(1000);
  assert.equal(mode.getSnapshot(1, 'playing', 0).entities.find((entity) => entity.ownerId === sniper.player.id)?.sniperAimLocked, true);
  sniper.input.moveY = 1;
  debug.stepTanks(16);
  assert.equal(mode.getSnapshot(1, 'playing', 0).entities.find((entity) => entity.ownerId === sniper.player.id)?.sniperAimLocked, false);
  sniper.input.moveY = 0;
  debug.stepTanks(1000);
  debug.fire(sniper);
  const snapshot = mode.getSnapshot(2, 'playing', 0);
  assert.equal(snapshot.royaleState?.radarPings.some((ping) => ping.kind === 'sniper' && ping.ttlMs === 4000), true);
  assert.equal(mode.getSnapshotForPlayer(nearby.player.id, snapshot).royaleState?.radarPings.some((ping) => ping.kind === 'sniper'), true);
  assert.equal(mode.getSnapshotForPlayer(distant.player.id, snapshot).royaleState?.radarPings.some((ping) => ping.kind === 'sniper'), false);

  sniper.gadget = 'emp_mine';
  debug.useGadget(sniper);
  debug.stepMinesAndDecoys(ROYALE_CONFIG.empArmDelayMs);
  assert.equal(debug.mines[0]?.armed, true);
  Matter.Body.setPosition(nearby.body, { x: debug.mines[0].x + 20, y: debug.mines[0].y });
  debug.stepMinesAndDecoys(16);
  assert.ok(nearby.empSlowMs > 0 && nearby.empFreezeMs > 0);
  nearby.reloadMs = 2000;
  debug.stepTanks(500);
  assert.equal(nearby.reloadMs, 2000, 'EMP should freeze reload');

  sniper.gadget = 'decoy_flare';
  debug.useGadget(sniper);
  assert.ok(debug.pings.some((ping) => ping.kind === 'decoy'));
  mode.destroy();
  console.log('[PASS] Royale sniper and gadgets: stationary lock, radar range, mine arming/slow/reload freeze, and decoy ping');
}

function testRoyaleWorldMechanics(): void {
  const { mode, debug } = makeRoyaleMode();
  for (const tank of debug.tanks.values()) Matter.Body.setPosition(tank.body, { x: tank.body.position.x, y: 1200 });
  const crate = debug.crates[0];
  crate.x = 1060;
  crate.y = 1700;
  Matter.Body.setPosition(crate.body, { x: crate.x, y: crate.y });
  debug.bullets.push({
    id: 'sniper-pierce', ownerId: 'p1', x: 1000, y: 1700, vx: 1850, vy: 0,
    bounces: 0, maxBounces: 1, segmentDist: 0, maxSegmentDist: ROYALE_CONFIG.sniperBulletRange,
    piercesLeft: 1, ageMs: 0, seamDebounceMs: 0, kind: 'sniper',
  });
  debug.stepBullets(50);
  assert.equal(debug.crates.includes(crate), false, 'Sniper rounds must break crates');
  assert.equal(debug.bullets.some((bullet) => bullet.id === 'sniper-pierce'), true, 'Sniper rounds must pierce one crate');
  mode.destroy();

  const mineMode = makeRoyaleMode();
  const { mode: mineGame, debug: mines } = mineMode;
  const mineOwner = mines.tanks.get('p1')!;
  Matter.Body.setPosition(mineOwner.body, { x: 700, y: 1700 });
  mineOwner.angle = 0;
  mineOwner.gadget = 'emp_mine';
  mines.useGadget(mineOwner);
  mines.stepMinesAndDecoys(ROYALE_CONFIG.empArmDelayMs);
  const armedMine = mines.mines[0];
  assert.ok(armedMine?.armed);
  for (const tank of mines.tanks.values()) Matter.Body.setPosition(tank.body, { x: tank.body.position.x, y: 1200 });
  mines.bullets.push({
    id: 'shoot-armed-mine', ownerId: 'p2', x: 600, y: 1700, vx: 800, vy: 0,
    bounces: 0, maxBounces: 1, segmentDist: 0, maxSegmentDist: 800,
    piercesLeft: 0, ageMs: 0, seamDebounceMs: 0, kind: 'normal',
  });
  mines.stepBullets(100);
  assert.equal(mines.mines.includes(armedMine), false, 'A shot should detonate an armed mine early');
  mineGame.destroy();

  const barrelGame = makeRoyaleMode();
  const barrel = barrelGame.debug.barrels[0];
  const blastCrate = barrelGame.debug.crates.find((item) => item.x === 1340 && item.y === 520)!;
  barrel.x = 1380;
  barrel.y = 480;
  Matter.Body.setPosition(barrel.body, { x: barrel.x, y: barrel.y });
  for (const tank of barrelGame.debug.tanks.values()) Matter.Body.setPosition(tank.body, { x: tank.body.position.x, y: 1200 });
  barrelGame.debug.bullets.push({
    id: 'ignite-barrel', ownerId: 'p1', x: 1300, y: 480, vx: 800, vy: 0,
    bounces: 0, maxBounces: 1, segmentDist: 0, maxSegmentDist: 800,
    piercesLeft: 0, ageMs: 0, seamDebounceMs: 0, kind: 'normal',
  });
  barrelGame.debug.stepBullets(100);
  assert.equal(barrel.fuseMs, ROYALE_CONFIG.barrelFuseMs);
  barrelGame.debug.stepObjects(ROYALE_CONFIG.barrelFuseMs - 1);
  assert.equal(barrelGame.debug.barrels.includes(barrel), true);
  barrelGame.debug.stepObjects(1);
  assert.equal(barrelGame.debug.barrels.includes(barrel), false);
  assert.equal(barrelGame.debug.crates.includes(blastCrate), false, 'Barrel blast should shatter nearby crates');
  assert.equal(barrelGame.mode.getSnapshot(1, 'playing', 0).events.some((event) => event.type === 'explosion'), true);
  barrelGame.mode.destroy();

  const stealth = makeRoyaleMode();
  const viewer = stealth.debug.tanks.get('p1')!;
  const bushTank = stealth.debug.tanks.get('p2')!;
  Matter.Body.setPosition(viewer.body, { x: 2700, y: 1600 });
  Matter.Body.setPosition(bushTank.body, { x: 750, y: 1630 });
  stealth.mode.step(16);
  let base = stealth.mode.getSnapshot(1, 'playing', 0);
  assert.equal(base.entities.some((entity) => entity.ownerId === bushTank.player.id && entity.inBush), true);
  assert.equal(stealth.mode.getSnapshotForPlayer(viewer.player.id, base).entities.some((entity) => entity.ownerId === bushTank.player.id), false);
  Matter.Body.setPosition(viewer.body, { x: 850, y: 1630 });
  base = stealth.mode.getSnapshot(2, 'playing', 0);
  assert.equal(stealth.mode.getSnapshotForPlayer(viewer.player.id, base).entities.some((entity) => entity.ownerId === bushTank.player.id), true);
  Matter.Body.setPosition(viewer.body, { x: 2700, y: 1600 });
  stealth.debug.fire(bushTank);
  stealth.mode.step(16);
  base = stealth.mode.getSnapshot(3, 'playing', 0);
  assert.equal(base.entities.find((entity) => entity.ownerId === bushTank.player.id)?.spotted, true);
  assert.equal(stealth.mode.getSnapshotForPlayer(viewer.player.id, base).entities.some((entity) => entity.ownerId === bushTank.player.id), true);
  stealth.mode.destroy();
  console.log('[PASS] Royale world mechanics: sniper crate piercing, early mine detonation, barrel fuse/blast, and bush stealth/reveal');
}

function testRoyaleStormAndGear(): void {
  const { mode, debug } = makeRoyaleMode();
  debug.phaseStartX = 1600;
  debug.phaseStartY = 1000;
  debug.phaseStartRadius = 1300;
  debug.zone.currentX = 1600;
  debug.zone.currentY = 1000;
  debug.zone.currentRadius = 1300;
  debug.zone.nextX = 1800;
  debug.zone.nextY = 1200;
  debug.zone.nextRadius = 900;
  debug.zoneTimerMs = 16000;
  debug.advanceZone(8000);
  assert.equal(debug.zone.currentX, 1700);
  assert.equal(debug.zone.currentY, 1100);
  assert.equal(debug.zone.currentRadius, 1100);

  const tank = debug.tanks.get('p1')!;
  Matter.Body.setPosition(tank.body, { x: ROYALE_ROTATORS[0].pivot.x, y: ROYALE_ROTATORS[0].pivot.y });
  debug.rotators?.step(0.1, [tank.body], TANK_CONFIG.radius, { width: 3400, height: 2200, border: 0 });
  assert.ok(tank.body.position.x > ARENA_WIDTH, 'Foundry sweep must use Royale world bounds, not Tank arena bounds');

  debug.zone.currentX = tank.body.position.x;
  debug.zone.currentY = tank.body.position.y;
  debug.zone.currentRadius = 400;
  tank.overheat = 0.5;
  Matter.Body.setPosition(debug.tanks.get('p2')!.body, { x: tank.body.position.x, y: tank.body.position.y });
  debug.stepTanks(500);
  assert.ok(tank.overheat < 0.5, 'Overheat should cool inside the safe zone');
  debug.zone.currentX = 0;
  debug.zone.currentY = 0;
  debug.zone.currentRadius = 1;
  Matter.Body.setPosition(tank.body, { x: 900, y: 1700 });
  debug.stepTanks(ROYALE_CONFIG.overheatKillMs);
  assert.equal(tank.alive, false, 'Storm overheat should eliminate tanks after three seconds');
  assert.equal(tank.bodyInWorld, false);
  mode.destroy();
  console.log('[PASS] Royale storm and gear: linear zone midpoint, Royale-bound gear sweep, safe-zone cooling, and overheat elimination');
}

function testRoyaleBulletSeamAndBoost(): void {
  const bulletTest = makeRoyaleMode();
  for (const tank of bulletTest.debug.tanks.values()) Matter.Body.setPosition(tank.body, { x: tank.body.position.x, y: 1200 });
  bulletTest.debug.wallPolys.push(
    ensureClockwise([{ x: 1050, y: 900 }, { x: 1084, y: 900 }, { x: 1084, y: 1100 }, { x: 1050, y: 1100 }]),
    ensureClockwise([{ x: 1000, y: 900 }, { x: 1034, y: 900 }, { x: 1034, y: 1100 }, { x: 1000, y: 1100 }])
  );
  bulletTest.debug.bullets.push({
    id: 'seam-wall-tunnel', ownerId: 'p1', x: 1040, y: 1000, vx: 1330, vy: 0,
    bounces: 0, maxBounces: 3, segmentDist: 0, maxSegmentDist: ROYALE_CONFIG.sniperBulletRange,
    piercesLeft: 0, ageMs: 0, seamDebounceMs: 0, kind: 'sniper',
  });
  bulletTest.debug.stepBullets(36);
  const bullet = bulletTest.debug.bullets[0];
  assert.ok(bullet, 'Bullet should remain alive after a debounced seam contact');
  assert.equal(bullet.bounces, 1, 'Closely spaced wall contacts should count as one bounce');
  assert.ok(bullet.x > 1037, `Bullet should be pushed out of the adjacent 34px wall (x=${bullet.x})`);
  assert.ok(bullet.vx > 0, 'Bullet should reflect again when it contacts the adjacent wall during debounce');
  assert.equal(
    collideCirclePolygon(bullet.x, bullet.y, 3, bulletTest.debug.wallPolys[1]),
    null,
    'Bullet must not tunnel through or remain embedded in the adjacent wall'
  );
  bulletTest.mode.destroy();

  const boostTest = makeRoyaleMode();
  const groundTank = boostTest.debug.tanks.get('p1')!;
  const boostedTank = boostTest.debug.tanks.get('p2')!;
  const strip = ROYALE_BOOST_STRIPS[2];
  Matter.Body.setPosition(groundTank.body, { x: 1800, y: 1800 });
  Matter.Body.setPosition(boostedTank.body, { x: strip.x, y: strip.y });
  for (const tank of [groundTank, boostedTank]) {
    tank.angle = 0;
    tank.input.moveY = 1;
    tank.driveVx = 0;
    tank.driveVy = 0;
  }
  boostTest.debug.stepTanks(16);
  const groundSpeed = Math.hypot(groundTank.driveVx, groundTank.driveVy);
  const boostSpeed = Math.hypot(boostedTank.driveVx, boostedTank.driveVy);
  assert.ok(boostSpeed > groundSpeed * 2, `Boost strip should accelerate significantly faster (ground=${groundSpeed}, boost=${boostSpeed})`);
  boostTest.mode.destroy();
  console.log('[PASS] Royale bullet seam and boost: close wall collision stays debounced without tunneling, boost pad accelerates');
}

testTankTreadControls();
testBulletBounceAndDestroy();
testReloadTimer();
testSelfBulletKnockback();
testAllTankMapsAndTracks();
testLerpAngle();
testRoomManagerAddBot();
testMidMatchKickPreservesTeams();
testRaceBarriersAndSpawns();
testSoccerGoalSizes();
testTank2v2FriendlyFire();
testTankBotNavigation();
testTankDesiredAngleAndSeq();
testTankMomentum();
testTankFireAngleWhileRotating();
testTankWinGameOverTick();
testCreativeTankBotAI();
testTankSpeedSettingAndScaling();
testTankRandomizedSpawns();
testTankKickDuringRoundEnd();
testPolygonMathHelpers();
testCornerChutesRotator();
testSlantAlleyShortcutGates();
testXCutterSeamDebounce();
testTankPlaylistStageRotation();
testTankRandomStageRotation();
testColorsAndTankCustomization();
testRoyaleRoomCapacity();
testRoyaleMapAndSniperTrace();
testRoyaleBotSimulation();
testRoyaleCombatAndCleanup();
testRoyaleSniperAndGadgets();
testRoyaleWorldMechanics();
testRoyaleStormAndGear();
testRoyaleBulletSeamAndBoost();
console.log('ALL VERIFICATION CHECKS PASSED');
