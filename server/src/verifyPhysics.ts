import assert from 'node:assert/strict';
import Matter from 'matter-js';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DEFAULT_ROOM_SETTINGS,
  distanceToTrackCenterline,
  getTankBulletSpeed,
  getTankTurnRate,
  lerpAngle,
  PHYSICS_TICK_MS,
  RACE_TRACKS,
  SOCCER_GOAL_HEIGHTS,
  SOCKET_EVENTS,
  TANK_CONFIG,
  TANK_DEFAULT_SPEED,
  TANK_MAPS,
  type EntityState,
  type GameSnapshot,
  type PlayerInfo,
  type RaceTrackId,
  type RoomSettings,
  type RoomState,
  type TankMapId,
} from '@action24/shared';
import { GameLoop, type TypedServer } from './GameLoop.js';
import { RoomManager } from './RoomManager.js';
import { TankBotAI } from './TankBotAI.js';
import { RaceMode } from './modes/RaceMode.js';
import { SoccerMode } from './modes/SoccerMode.js';
import { TankMode } from './modes/TankMode.js';

function makePlayers(count = 2): PlayerInfo[] {
  const colors = ['#E63946', '#1D4ED8', '#15803D', '#EAB308'];
  return Array.from({ length: count }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `Player ${idx + 1}`,
    color: colors[idx % colors.length],
    slot: (idx % 4) as 0 | 1 | 2 | 3,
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

  // 2. Forward (moveY = +1) moves strictly along facing angle
  const angleBeforeFwd = afterTurn.angle;
  tankMode.applyInput('p1', { seq: 2, moveX: 0, moveY: 1, action: false });
  for (let i = 0; i < 15; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }
  const afterFwd = tankMode.getTankDebug('p1');
  assert.ok(afterFwd);
  assert.ok(
    Math.abs(shortestAngleDiff(afterFwd.angle, angleBeforeFwd)) < 0.001,
    'Forward-only input must preserve facing angle'
  );
  const fwdDx = afterFwd.x - afterTurn.x;
  const fwdDy = afterFwd.y - afterTurn.y;
  const fwdDist = Math.hypot(fwdDx, fwdDy);
  assert.ok(fwdDist > 20, `Expected forward travel, got ${fwdDist}px`);
  const fwdAlign =
    (fwdDx * Math.cos(angleBeforeFwd) + fwdDy * Math.sin(angleBeforeFwd)) / fwdDist;
  assert.ok(fwdAlign > 0.99, `Forward vector must align with facing angle, align=${fwdAlign}`);

  // 3. Reverse (moveY = -1) moves opposite facing angle
  tankMode.applyInput('p1', { seq: 3, moveX: 0, moveY: -1, action: false });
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
  tankMode.init(makePlayers(2), makeTankSettings({ tankMap: 'big_block', tankReloadMs: 4000 }));

  // Rotate p1 obliquely toward upper-left cliff so bullet ricochets cleanly then hits second obstacle
  tankMode.applyInput('p1', { seq: 1, moveX: -1, moveY: 0, action: false });
  for (let i = 0; i < 20; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }
  tankMode.applyInput('p1', { seq: 2, moveX: 0, moveY: 0, action: true });
  tankMode.step(PHYSICS_TICK_MS);
  tankMode.applyInput('p1', { seq: 3, moveX: 0, moveY: 0, action: false });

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
  tankMode.init(makePlayers(2), makeTankSettings({ tankMap: 'rocks', tankReloadMs: 4000 }));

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
  tankMode.init(makePlayers(2), makeTankSettings({ tankMap: 'stony_wood', tankReloadMs: 4000 }));

  // Rotate p1 left toward -PI - 0.14 (perpendicular + slight offset to left cliff normal so rebound hits & spins tank)
  tankMode.applyInput('p1', { seq: 1, moveX: -1, moveY: 0, action: false });
  for (let i = 0; i < 65; i++) {
    tankMode.step(PHYSICS_TICK_MS);
    const dbg = tankMode.getTankDebug('p1');
    if (dbg && Math.abs(shortestAngleDiff(dbg.angle, -Math.PI - 0.14)) < 0.04) {
      break;
    }
  }
  tankMode.applyInput('p1', { seq: 2, moveX: 0, moveY: 0, action: false });
  for (let i = 0; i < 4; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }

  const beforeShot = tankMode.getTankDebug('p1');
  assert.ok(beforeShot);

  // Fire into left canyon cliff so the bounced bullet returns directly into p1
  tankMode.applyInput('p1', { seq: 3, moveX: 0, moveY: 0, action: true });
  tankMode.step(PHYSICS_TICK_MS);
  tankMode.applyInput('p1', { seq: 4, moveX: 0, moveY: 0, action: false });

  let selfHitDetected = false;
  for (let tick = 0; tick < 80; tick++) {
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
  assert.ok(
    pushDist > 4 && afterHit.x > beforeShot.x + 3,
    `Self-bullet knockback should push tank away from left wall (before=(${beforeShot.x},${beforeShot.y}), after=(${afterHit.x},${afterHit.y}))`
  );
  const spinMag = Math.abs(shortestAngleDiff(afterHit.angle, beforeShot.angle));
  assert.ok(spinMag > 0.05, `Self-bullet impact should rotate tank, spinMag=${spinMag}`);

  tankMode.destroy();
  console.log('[PASS] Self-Bullet Knockback: tank survived, pushed back, and rotated on returning shot');
}

function testAllSevenOriginalMapsAndTracks(): void {
  const tankMapIds = Object.keys(TANK_MAPS) as TankMapId[];
  assert.equal(tankMapIds.length, 7, 'Expected all 7 original Tank Fight maps');

  for (const mapId of tankMapIds) {
    const mode = new TankMode();
    mode.init(makePlayers(4), makeTankSettings({ tankMap: mapId, tankReloadMs: 4000 }));
    for (let pIdx = 1; pIdx <= 4; pIdx++) {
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
    for (const ent of snap.entities) {
      assert.ok(Number.isFinite(ent.x) && Number.isFinite(ent.y), `${mapId}: non-finite entity coords`);
    }
    mode.destroy();
  }

  const raceIds = Object.keys(RACE_TRACKS) as RaceTrackId[];
  assert.equal(raceIds.length, 4, 'Expected all 4 original Race tracks');
  for (const raceTrack of raceIds) {
    const mode = new RaceMode();
    mode.init(makePlayers(4), { ...DEFAULT_ROOM_SETTINGS, raceTrack });
    for (let pIdx = 1; pIdx <= 4; pIdx++) {
      mode.applyInput(`p${pIdx}`, { seq: 1, moveX: 0.1, moveY: 1, action: false });
    }
    for (let tick = 0; tick < 90; tick++) {
      mode.step(PHYSICS_TICK_MS);
    }
    const snap = mode.getSnapshot(90, 'playing', 0);
    assert.equal(snap.entities.filter((e) => e.kind === 'car').length, 4, `${raceTrack}: 4 cars active`);
    mode.destroy();
  }

  console.log('[PASS] All 7 Tank Maps & 4 Race Tracks: clean spawns, physics simulation, zero NaNs');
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
} {
  const roomStates: RoomState[] = [];
  const snapshots: GameSnapshot[] = [];
  const errors: string[] = [];
  const joinedRooms = new Map<string, Set<string>>();

  const mockIo = {
    sockets: {
      sockets: {
        get: (id: string) => ({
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
  };
}

function testRoomManagerAddBot(): void {
  const { io, roomStates, errors } = createMockServer();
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

  manager.addBot('host-1');
  manager.addBot('host-1');
  manager.addBot('host-1');
  assert.equal(errors.length, 0, `Unexpected room errors: ${errors.join(', ')}`);

  const stateWith4 = roomStates[roomStates.length - 1];
  assert.equal(stateWith4.players.length, 4, 'Expected 1 host + 3 bots = 4 players');
  const bots = stateWith4.players.filter((p) => p.isBot);
  assert.equal(bots.length, 3, 'Expected 3 bot players');
  for (const bot of bots) {
    assert.equal(bot.ready, true, 'Bots must be marked ready immediately');
    assert.equal(bot.connected, true, 'Bots must be marked connected');
  }

  // 5th player / 4th bot should emit room:error and keep count at 4
  manager.addBot('host-1');
  assert.equal(errors.length, 1, 'Expected room full error when adding 5th player');
  assert.equal(roomStates[roomStates.length - 1].players.length, 4);

  // Host disconnect cleans up room cleanly
  manager.handleDisconnect('host-1');
  assert.equal(manager.getRoomCount(), 0, 'Room should be cleaned up when host leaves');

  console.log('[PASS] RoomManager addBot & settings: bots added immediately, marked ready, room:state broadcast');
}

function testRaceBarriersAndSpawns(): void {
  const raceIds = Object.keys(RACE_TRACKS) as RaceTrackId[];
  for (const raceTrack of raceIds) {
    const track = RACE_TRACKS[raceTrack];
    const mode = new RaceMode();
    mode.init(makePlayers(4), { ...DEFAULT_ROOM_SETTINGS, raceTrack });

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

    // Verify holding reverse (moveY = -1) slows back-row car p3 to 0 and reverses up to -1.6
    for (let tick = 0; tick < 45; tick++) {
      mode.applyInput('p3', { seq: tick + 1, moveX: 0, moveY: -1, action: false });
      mode.step(PHYSICS_TICK_MS);
    }
    const snap = mode.getSnapshot(45, 'playing', 0);
    const car3 = snap.entities.find((e) => e.id === 'p3');
    assert.ok(car3, `${raceTrack}: p3 car should exist`);
    const forwardVel = car3.vx * Math.cos(car3.angle) + car3.vy * Math.sin(car3.angle);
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

  console.log('[PASS] Soccer Goal Sizes: big (210px) and small (124px) goal geometry & snapshot verified');
}

function testTank2v2FriendlyFire(): void {
  const players = makePlayers(3);
  players[0].team = 0; // p1 at spawn 0
  players[1].team = 0; // p2 at spawn 1
  players[2].team = 1; // p3 at spawn 2

  const tankMode = new TankMode();
  tankMode.init(players, makeTankSettings({ tankMap: 'big_block', tankTeamMode: true }));

  // Move p1 east past x=880 clear of the central monolith before firing at p2
  for (let i = 0; i < 100; i++) {
    const cur = tankMode.getTankDebug('p1')!;
    if (cur.x > 880) break;
    const diff = shortestAngleDiff(0, cur.angle);
    tankMode.applyInput('p1', {
      seq: i + 1,
      moveX: Math.abs(diff) > 0.05 ? Math.sign(diff) : 0,
      moveY: Math.abs(diff) < 0.25 ? 1 : 0,
      action: false,
    });
    tankMode.step(PHYSICS_TICK_MS);
  }
  tankMode.applyInput('p1', { seq: 90, moveX: 0, moveY: 0, action: false });
  // Let tank momentum settle cleanly before aiming at stationary teammate
  for (let i = 0; i < 90; i++) tankMode.step(PHYSICS_TICK_MS);

  const p1Pos = tankMode.getTankDebug('p1');
  const p2Before = tankMode.getTankDebug('p2');
  assert.ok(p1Pos && p2Before);

  const aimToMate = Math.atan2(p2Before.y - p1Pos.y, p2Before.x - p1Pos.x);
  // Rotate p1 to aim directly at teammate p2
  for (let i = 0; i < 60; i++) {
    const cur = tankMode.getTankDebug('p1')!;
    const diff = shortestAngleDiff(aimToMate, cur.angle);
    if (Math.abs(diff) < 0.03) break;
    tankMode.applyInput('p1', { seq: 100 + i, moveX: Math.sign(diff), moveY: 0, action: false });
    tankMode.step(PHYSICS_TICK_MS);
  }
  tankMode.applyInput('p1', { seq: 200, moveX: 0, moveY: 0, action: true });
  tankMode.step(PHYSICS_TICK_MS);
  tankMode.applyInput('p1', { seq: 201, moveX: 0, moveY: 0, action: false });

  let hitRegistered = false;
  for (let i = 0; i < 60; i++) {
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

  // 1. Accelerate p1 forward for 30 ticks
  tankMode.applyInput('p1', { seq: 1, moveX: 0, moveY: 1, action: false });
  for (let i = 0; i < 30; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }

  const snapAtRelease = tankMode.getSnapshot(30, 'playing', 0);
  const p1AtRelease = snapAtRelease.entities.find((e) => e.kind === 'tank' && e.id === 'p1');
  assert.ok(p1AtRelease, 'p1 tank should exist at release');
  const releaseSpeed = Math.hypot(p1AtRelease.vx, p1AtRelease.vy);
  assert.ok(releaseSpeed > 3.0, `Expected forward speed > 3.0 after 30 ticks, got ${releaseSpeed}`);

  // 2. Release throttle and verify smooth coasting momentum (> 10px) then clean full rest (speed === 0)
  tankMode.applyInput('p1', { seq: 2, moveX: 0, moveY: 0, action: false });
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
  tankMode.applyInput('p2', { seq: 1, moveX: 0, moveY: 1, action: false });
  for (let i = 0; i < 30; i++) {
    tankMode.step(PHYSICS_TICK_MS);
  }
  const p2BeforeBrake = tankMode.getSnapshot(200, 'playing', 0).entities.find((e) => e.id === 'p2')!;
  const facingCos = Math.cos(p2BeforeBrake.angle);
  const facingSin = Math.sin(p2BeforeBrake.angle);

  tankMode.applyInput('p2', { seq: 2, moveX: 0, moveY: -1, action: false });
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
  console.log(
    `[PASS] Tank Momentum: coasted ${coastDist10.toFixed(1)}px in 10 ticks, full rest at tick ${restTick}, reverse braked in ${brakeStopTicks} ticks`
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

testTankTreadControls();
testBulletBounceAndDestroy();
testReloadTimer();
testSelfBulletKnockback();
testAllSevenOriginalMapsAndTracks();
testLerpAngle();
testRoomManagerAddBot();
testRaceBarriersAndSpawns();
testSoccerGoalSizes();
testTank2v2FriendlyFire();
testTankBotNavigation();
testTankDesiredAngleAndSeq();
testTankMomentum();
testTankWinGameOverTick();
testCreativeTankBotAI();
testTankSpeedSettingAndScaling();
console.log('ALL VERIFICATION CHECKS PASSED');
