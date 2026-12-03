import Matter from 'matter-js';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DEFAULT_ROOM_SETTINGS,
  SOCCER_CONFIG,
  SOCCER_GOAL_HEIGHTS,
  TEAM_COLORS,
  type EntityState,
  type GameEvent,
  type GameSnapshot,
  type PlayerInfo,
  type PlayerInput,
  type RoomPhase,
  type RoomSettings,
  type SoccerGoalSize,
} from '@action24/shared';
import type { IGameMode } from './IGameMode.js';

interface WallDef {
  id: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  radius?: number;
  angle: number;
  shape: 'rect' | 'circle';
  variant: string;
}

interface PendingFlick {
  seq: number;
  angle?: number;
  power?: number;
}

interface SoccerPlayerState {
  player: PlayerInfo;
  body: Matter.Body;
  color: string;
  angle: number;
  spawnX: number;
  spawnY: number;
  spawnAngle: number;
  aimAngle?: number;
  aimPower: number;
  lastFlickSeq: number;
  flickCooldownMs: number;
  pendingFlick: PendingFlick | null;
  score: number;
  input: PlayerInput;
}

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

export class SoccerMode implements IGameMode {
  private engine!: Matter.Engine;
  private walls: WallDef[] = [];
  private players = new Map<string, SoccerPlayerState>();
  private bodyToPlayer = new Map<number, SoccerPlayerState>();
  private ball!: Matter.Body;
  private teamScores: [number, number] = [0, 0];
  private winScore: number = SOCCER_CONFIG.defaultWinScore;
  private goalSize: SoccerGoalSize = 'big';
  private goalHeight: number = SOCCER_GOAL_HEIGHTS.big;
  private goalPauseTimerMs = 0;
  private roundBanner: string | undefined;
  private lastTouchPlayerId: string | undefined;
  private stepEvents: GameEvent[] = [];
  private lastEvents: GameEvent[] = [];
  private winnerText: string | undefined;

  init(players: PlayerInfo[], settings: RoomSettings = DEFAULT_ROOM_SETTINGS): void {
    this.destroy();

    const resolved: RoomSettings = { ...DEFAULT_ROOM_SETTINGS, ...settings };
    this.winScore = Math.max(1, resolved.soccerWinScore ?? SOCCER_CONFIG.defaultWinScore);
    this.goalSize = resolved.soccerGoalSize === 'small' ? 'small' : 'big';
    this.goalHeight = SOCCER_GOAL_HEIGHTS[this.goalSize];

    this.engine = Matter.Engine.create();
    this.engine.gravity.x = 0;
    this.engine.gravity.y = 0;

    this.walls = [];
    this.players.clear();
    this.bodyToPlayer.clear();
    this.teamScores = [0, 0];
    this.goalPauseTimerMs = 0;
    this.roundBanner = undefined;
    this.lastTouchPlayerId = undefined;
    this.stepEvents = [];
    this.lastEvents = [];
    this.winnerText = undefined;

    this.buildPitchWalls();
    this.spawnBall();
    this.spawnPlayers(players);
    this.registerCollisions();
  }

  private addRectWall(
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
    angle = 0,
    variant = 'border'
  ): void {
    const body = Matter.Bodies.rectangle(x, y, width, height, {
      isStatic: true,
      angle,
      friction: 0.02,
      frictionStatic: 0,
      restitution: 0.78,
      label: 'wall',
    });
    Matter.Composite.add(this.engine.world, body);
    this.walls.push({ id, x, y, width, height, angle, shape: 'rect', variant });
  }

  private addGoalpost(id: string, x: number, y: number, radius = 7): void {
    const body = Matter.Bodies.circle(x, y, radius, {
      isStatic: true,
      friction: 0.02,
      frictionStatic: 0,
      restitution: 0.9,
      label: 'wall',
    });
    Matter.Composite.add(this.engine.world, body);
    this.walls.push({ id, x, y, radius, angle: 0, shape: 'circle', variant: 'post' });
  }

  private buildPitchWalls(): void {
    const mx = SOCCER_CONFIG.pitchMarginX;
    const my = SOCCER_CONFIG.pitchMarginY;
    const goalDepth = SOCCER_CONFIG.goalDepth;
    const wallThickness = 24;
    const halfT = wallThickness / 2;
    const centerY = ARENA_HEIGHT / 2;
    const goalTop = centerY - this.goalHeight / 2;
    const goalBot = centerY + this.goalHeight / 2;
    const topSideH = goalTop - my;
    const botSideH = ARENA_HEIGHT - my - goalBot;

    this.addRectWall('pitch_top', ARENA_WIDTH / 2, my - halfT, ARENA_WIDTH - mx * 2 + wallThickness * 2, wallThickness, 0, 'border');
    this.addRectWall('pitch_bottom', ARENA_WIDTH / 2, ARENA_HEIGHT - my + halfT, ARENA_WIDTH - mx * 2 + wallThickness * 2, wallThickness, 0, 'border');

    this.addRectWall('pitch_left_top', mx - halfT, my + topSideH / 2, wallThickness, topSideH, 0, 'border');
    this.addRectWall('pitch_left_bottom', mx - halfT, goalBot + botSideH / 2, wallThickness, botSideH, 0, 'border');

    this.addRectWall('pitch_right_top', ARENA_WIDTH - mx + halfT, my + topSideH / 2, wallThickness, topSideH, 0, 'border');
    this.addRectWall('pitch_right_bottom', ARENA_WIDTH - mx + halfT, goalBot + botSideH / 2, wallThickness, botSideH, 0, 'border');

    this.addRectWall('goal_left_back', mx - goalDepth - halfT, centerY, wallThickness, this.goalHeight + wallThickness * 2, 0, 'border');
    this.addRectWall('goal_left_top', mx - goalDepth / 2, goalTop - halfT, goalDepth, wallThickness, 0, 'border');
    this.addRectWall('goal_left_bottom', mx - goalDepth / 2, goalBot + halfT, goalDepth, wallThickness, 0, 'border');

    this.addRectWall('goal_right_back', ARENA_WIDTH - mx + goalDepth + halfT, centerY, wallThickness, this.goalHeight + wallThickness * 2, 0, 'border');
    this.addRectWall('goal_right_top', ARENA_WIDTH - mx + goalDepth / 2, goalTop - halfT, goalDepth, wallThickness, 0, 'border');
    this.addRectWall('goal_right_bottom', ARENA_WIDTH - mx + goalDepth / 2, goalBot + halfT, goalDepth, wallThickness, 0, 'border');

    this.addGoalpost('post_left_top', mx, goalTop);
    this.addGoalpost('post_left_bottom', mx, goalBot);
    this.addGoalpost('post_right_top', ARENA_WIDTH - mx, goalTop);
    this.addGoalpost('post_right_bottom', ARENA_WIDTH - mx, goalBot);

    const bevelOffset = 22;
    this.addRectWall('corner_tl', mx + bevelOffset, my + bevelOffset, 96, 20, -Math.PI / 4, 'corner');
    this.addRectWall('corner_tr', ARENA_WIDTH - mx - bevelOffset, my + bevelOffset, 96, 20, Math.PI / 4, 'corner');
    this.addRectWall('corner_bl', mx + bevelOffset, ARENA_HEIGHT - my - bevelOffset, 96, 20, Math.PI / 4, 'corner');
    this.addRectWall('corner_br', ARENA_WIDTH - mx - bevelOffset, ARENA_HEIGHT - my - bevelOffset, 96, 20, -Math.PI / 4, 'corner');
  }

  private spawnBall(): void {
    this.ball = Matter.Bodies.circle(ARENA_WIDTH / 2, ARENA_HEIGHT / 2, SOCCER_CONFIG.ballRadius, {
      restitution: SOCCER_CONFIG.ballRestitution,
      frictionAir: SOCCER_CONFIG.ballFrictionAir,
      friction: 0.02,
      density: 0.0012,
      inertia: Infinity,
      label: 'ball',
    });
    Matter.Composite.add(this.engine.world, this.ball);
  }

  private spawnPlayers(playerList: PlayerInfo[]): void {
    const team0 = playerList.filter((p) => p.team === 0);
    const team1 = playerList.filter((p) => p.team === 1);

    const placeTeam = (members: PlayerInfo[], team: 0 | 1) => {
      const spawnX = team === 0 ? 310 : ARENA_WIDTH - 310;
      const spawnAngle = team === 0 ? 0 : Math.PI;
      const color = TEAM_COLORS[team] ?? TEAM_COLORS[0];
      const count = members.length;

      members.forEach((player, idx) => {
        const spawnY =
          count === 1
            ? ARENA_HEIGHT / 2
            : count === 2
              ? idx === 0
                ? 240
                : 480
              : 180 + (idx / Math.max(1, count - 1)) * 360;

        const body = Matter.Bodies.circle(spawnX, spawnY, SOCCER_CONFIG.playerRadius, {
          restitution: SOCCER_CONFIG.playerRestitution,
          frictionAir: SOCCER_CONFIG.playerFrictionAir,
          friction: 0.02,
          frictionStatic: 0,
          density: 0.0032,
          inertia: Infinity,
          label: 'soccer_player',
        });
        Matter.Body.setAngle(body, spawnAngle);
        Matter.Composite.add(this.engine.world, body);

        const state: SoccerPlayerState = {
          player,
          body,
          color,
          angle: spawnAngle,
          spawnX,
          spawnY,
          spawnAngle,
          aimAngle: undefined,
          aimPower: 0,
          lastFlickSeq: -1,
          flickCooldownMs: 0,
          pendingFlick: null,
          score: 0,
          input: { seq: 0, moveX: 0, moveY: 0, action: false },
        };
        this.players.set(player.id, state);
        this.bodyToPlayer.set(body.id, state);
      });
    };

    placeTeam(team0, 0);
    placeTeam(team1, 1);
  }

  private registerCollisions(): void {
    Matter.Events.on(this.engine, 'collisionStart', (event) => {
      for (const pair of event.pairs) {
        const isBallA = pair.bodyA.id === this.ball.id;
        const isBallB = pair.bodyB.id === this.ball.id;
        if (!isBallA && !isBallB) continue;

        const other = isBallA ? pair.bodyB : pair.bodyA;
        const p = this.bodyToPlayer.get(other.id);
        if (p) {
          this.lastTouchPlayerId = p.player.id;
          const relSpeed = Math.hypot(
            this.ball.velocity.x - p.body.velocity.x,
            this.ball.velocity.y - p.body.velocity.y
          );
          if (relSpeed > 3.2) {
            this.stepEvents.push({
              type: 'kick',
              x: this.ball.position.x,
              y: this.ball.position.y,
              ownerId: p.player.id,
            });
          }
        } else if (other.label === 'wall') {
          const ballSpeed = Math.hypot(this.ball.velocity.x, this.ball.velocity.y);
          if (ballSpeed > 3.0) {
            this.stepEvents.push({
              type: 'bounce',
              x: this.ball.position.x,
              y: this.ball.position.y,
            });
          }
        }
      }
    });
  }

  private resetPositionsForKickoff(): void {
    Matter.Body.setPosition(this.ball, { x: ARENA_WIDTH / 2, y: ARENA_HEIGHT / 2 });
    Matter.Body.setVelocity(this.ball, { x: 0, y: 0 });
    this.lastTouchPlayerId = undefined;
    this.roundBanner = undefined;

    for (const p of this.players.values()) {
      p.angle = p.spawnAngle;
      p.aimPower = 0;
      p.aimAngle = undefined;
      p.pendingFlick = null;
      p.flickCooldownMs = 0;
      p.input = { seq: 0, moveX: 0, moveY: 0, action: false };
      Matter.Body.setPosition(p.body, { x: p.spawnX, y: p.spawnY });
      Matter.Body.setVelocity(p.body, { x: 0, y: 0 });
      Matter.Body.setAngle(p.body, p.spawnAngle);
    }
  }

  applyInput(playerId: string, input: PlayerInput): void {
    const player = this.players.get(playerId);
    if (!player) return;

    const aimAngle =
      typeof input.aimAngle === 'number' && Number.isFinite(input.aimAngle)
        ? input.aimAngle
        : undefined;
    const aimPower =
      typeof input.aimPower === 'number' && Number.isFinite(input.aimPower)
        ? Math.max(0, Math.min(1, input.aimPower))
        : 0;
    const flickAngle =
      typeof input.flickAngle === 'number' && Number.isFinite(input.flickAngle)
        ? input.flickAngle
        : undefined;
    const flickPower =
      typeof input.flickPower === 'number' && Number.isFinite(input.flickPower)
        ? Math.max(0, Math.min(1, input.flickPower))
        : undefined;
    const flickSeq =
      typeof input.flickSeq === 'number' && Number.isFinite(input.flickSeq)
        ? input.flickSeq
        : undefined;

    player.input = {
      seq: Number.isFinite(input.seq) ? input.seq : 0,
      moveX: clampInput(input.moveX),
      moveY: clampInput(input.moveY),
      action: Boolean(input.action),
      aimAngle,
      aimPower,
      flickAngle,
      flickPower,
      flickSeq,
    };

    if (
      flickSeq !== undefined &&
      flickSeq !== player.lastFlickSeq &&
      (flickSeq > 0 || flickAngle !== undefined || flickPower !== undefined)
    ) {
      if (this.goalPauseTimerMs > 0 || this.winnerText) {
        player.lastFlickSeq = flickSeq;
      } else {
        player.pendingFlick = {
          seq: flickSeq,
          angle: flickAngle,
          power: flickPower,
        };
      }

    }
  }

  removePlayer(playerId: string): void {
    const player = this.players.get(playerId);
    if (!player) return;
    Matter.Composite.remove(this.engine.world, player.body);
    this.bodyToPlayer.delete(player.body.id);
    this.players.delete(playerId);
  }

  private executeFlick(p: SoccerPlayerState, angle: number, rawPower: number): void {
    p.flickCooldownMs = SOCCER_CONFIG.flickCooldownMs;
    const power = Math.max(0.05, Math.min(1, rawPower));
    const speed =
      SOCCER_CONFIG.flickMinSpeed +
      (SOCCER_CONFIG.flickMaxSpeed - SOCCER_CONFIG.flickMinSpeed) * power;

    p.angle = angle;
    Matter.Body.setAngle(p.body, angle);
    Matter.Body.setVelocity(p.body, {
      x: Math.cos(angle) * speed,
      y: Math.sin(angle) * speed,
    });

    this.stepEvents.push({
      type: 'kick',
      x: p.body.position.x,
      y: p.body.position.y,
      ownerId: p.player.id,
    });
  }

  private checkGoals(): void {
    if (this.goalPauseTimerMs > 0 || this.winnerText) return;

    const mx = SOCCER_CONFIG.pitchMarginX;
    const goalTop = ARENA_HEIGHT / 2 - this.goalHeight / 2;
    const goalBot = ARENA_HEIGHT / 2 + this.goalHeight / 2;
    const bx = this.ball.position.x;
    const by = this.ball.position.y;

    if (by < goalTop || by > goalBot) return;

    let scoringTeam: 0 | 1 | null = null;
    if (bx < mx - 8) {
      scoringTeam = 1; // Left (Red) goal -> Blue scores
    } else if (bx > ARENA_WIDTH - mx + 8) {
      scoringTeam = 0; // Right (Blue) goal -> Red scores
    }

    if (scoringTeam === null) return;

    this.teamScores[scoringTeam] += 1;
    this.roundBanner = scoringTeam === 0 ? 'RED SCORES!' : 'BLUE SCORES!';

    if (this.lastTouchPlayerId) {
      const scorer = this.players.get(this.lastTouchPlayerId);
      if (scorer && scorer.player.team === scoringTeam) {
        scorer.score += 1;
        scorer.player.score = scorer.score;
      }
    }

    this.stepEvents.push({ type: 'goal', x: bx, y: by });

    if (this.teamScores[scoringTeam] >= this.winScore) {
      this.winnerText = scoringTeam === 0 ? 'Red Team Wins!' : 'Blue Team Wins!';
      this.stepEvents.push({ type: 'win', x: bx, y: by });
    } else {
      this.goalPauseTimerMs = SOCCER_CONFIG.goalResetPauseMs;
    }
  }

  private clampBodiesToArena(): void {
    const mx = SOCCER_CONFIG.pitchMarginX;
    const my = SOCCER_CONFIG.pitchMarginY;
    const goalDepth = SOCCER_CONFIG.goalDepth;
    const goalTop = ARENA_HEIGHT / 2 - this.goalHeight / 2;
    const goalBot = ARENA_HEIGHT / 2 + this.goalHeight / 2;

    const clampBody = (body: Matter.Body, radius: number) => {
      const inGoalBand = body.position.y >= goalTop && body.position.y <= goalBot;
      const minX = (inGoalBand ? mx - goalDepth : mx) + radius * 0.5;
      const maxX = (inGoalBand ? ARENA_WIDTH - mx + goalDepth : ARENA_WIDTH - mx) - radius * 0.5;
      const minY = my + radius * 0.5;
      const maxY = ARENA_HEIGHT - my - radius * 0.5;

      const cx = Math.max(minX, Math.min(maxX, body.position.x));
      const cy = Math.max(minY, Math.min(maxY, body.position.y));
      if (cx !== body.position.x || cy !== body.position.y) {
        Matter.Body.setPosition(body, { x: cx, y: cy });
      }
    };

    clampBody(this.ball, SOCCER_CONFIG.ballRadius);
    for (const p of this.players.values()) {
      clampBody(p.body, SOCCER_CONFIG.playerRadius);
    }
  }

  step(dtMs: number): GameEvent[] {
    this.stepEvents = [];

    if (this.winnerText) {
      this.lastEvents = [];
      return [];
    }

    if (this.goalPauseTimerMs > 0) {
      this.goalPauseTimerMs = Math.max(0, this.goalPauseTimerMs - dtMs);
      if (this.goalPauseTimerMs <= 0) {
        this.resetPositionsForKickoff();
      }
    }

    for (const p of this.players.values()) {
      if (p.flickCooldownMs > 0) {
        p.flickCooldownMs = Math.max(0, p.flickCooldownMs - dtMs);
      }

      if (this.goalPauseTimerMs > 0) {
        p.aimPower = 0;
        p.aimAngle = undefined;
        continue;
      }

      const { moveX, moveY, aimAngle, aimPower } = p.input;
      p.aimAngle = aimAngle;
      p.aimPower = aimPower ?? 0;

      if (p.pendingFlick !== null && p.flickCooldownMs <= 0) {
        const flick = p.pendingFlick;
        p.pendingFlick = null;
        p.lastFlickSeq = flick.seq;
        const launchAngle = flick.angle ?? aimAngle ?? p.angle;
        const launchPower = flick.power ?? 0.7;
        this.executeFlick(p, launchAngle, launchPower);
      } else if (p.aimPower <= 0.02) {
        const mag = Math.hypot(moveX, moveY);
        if (mag > 0.1) {
          const targetAngle = Math.atan2(moveY, moveX);
          const diff = normalizeAngle(targetAngle - p.angle);
          p.angle = normalizeAngle(p.angle + Math.max(-0.22, Math.min(0.22, diff)));
          Matter.Body.setAngle(p.body, p.angle);

          const targetVx = (moveX / mag) * Math.min(1, mag) * SOCCER_CONFIG.playerSpeed;
          const targetVy = (moveY / mag) * Math.min(1, mag) * SOCCER_CONFIG.playerSpeed;
          const curSpeed = Math.hypot(p.body.velocity.x, p.body.velocity.y);
          // Only apply gentle skating acceleration when not mid-high-speed slingshot launch
          if (curSpeed <= SOCCER_CONFIG.playerSpeed + 0.6) {
            Matter.Body.setVelocity(p.body, {
              x: p.body.velocity.x + (targetVx - p.body.velocity.x) * SOCCER_CONFIG.playerAccelLerp,
              y: p.body.velocity.y + (targetVy - p.body.velocity.y) * SOCCER_CONFIG.playerAccelLerp,
            });
          }
        }
      }
    }

    Matter.Engine.update(this.engine, dtMs);
    this.clampBodiesToArena();
    this.checkGoals();

    this.lastEvents = [...this.stepEvents];
    return this.stepEvents;
  }

  getSnapshot(tick: number, phase: RoomPhase, countdownSec: number): GameSnapshot {
    const entities: EntityState[] = [];
    const scores: Record<string, number> = {};
    const now = Date.now();

    for (const wall of this.walls) {
      entities.push({
        id: wall.id,
        kind: 'wall',
        x: wall.x,
        y: wall.y,
        angle: wall.angle,
        vx: 0,
        vy: 0,
        width: wall.width,
        height: wall.height,
        radius: wall.radius,
        shape: wall.shape,
        variant: wall.variant,
      });
    }

    entities.push({
      id: 'ball',
      kind: 'ball',
      x: this.ball.position.x,
      y: this.ball.position.y,
      angle: this.ball.angle,
      vx: this.ball.velocity.x,
      vy: this.ball.velocity.y,
      radius: SOCCER_CONFIG.ballRadius,
      color: '#FFFFFF',
    });

    for (const p of this.players.values()) {
      scores[p.player.id] = p.score;
      entities.push({
        id: p.player.id,
        kind: 'soccer_player',
        x: p.body.position.x,
        y: p.body.position.y,
        angle: p.angle,
        vx: p.body.velocity.x,
        vy: p.body.velocity.y,
        radius: SOCCER_CONFIG.playerRadius,
        color: p.color,
        ownerId: p.player.id,
        team: p.player.team,
        aimAngle: p.aimAngle,
        aimPower: p.aimPower,
      });
    }

    return {
      tick,
      timestamp: now,
      serverTime: now,
      mode: 'soccer',
      phase,
      countdownSec,
      timeRemainingSec: 0,
      entities,
      scores,
      teamScores: [this.teamScores[0], this.teamScores[1]],
      winnerText: this.winnerText,
      roundBanner: this.roundBanner,
      mapId: 'pitch',
      winScore: this.winScore,
      soccerGoalSize: this.goalSize,
      teamMode: true,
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
    if (this.engine) {
      Matter.Events.off(this.engine, 'collisionStart');
      Matter.Composite.clear(this.engine.world, false);
      Matter.Engine.clear(this.engine);
    }
    this.walls = [];
    this.players.clear();
    this.bodyToPlayer.clear();
  }
}
