import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DEFAULT_TANK_CUSTOMIZATION,
  RACE_CONFIG,
  SOCCER_CONFIG,
  SOCCER_GOAL_HEIGHTS,
  TANK_ACCENT_HEX,
  TANK_CONFIG,
  TANK_MAPS,
  transformPolygon,
  type EntityState,
  type GameEvent,
  type GameModeId,
  type GameSnapshot,
  type GateRuntimeState,
  type PlayerInfo,
  type RaceTrackId,
  type RotatorRuntimeState,
  type SoccerGoalSize,
  type TankCustomization,
  type TankHullStyle,
  type TankMapId,
  type TankMapTheme,
  type Vec2,
} from '@action24/shared';
import {
  getObstaclePalette,
  getPolygonBounds,
  TextureAtlas,
  tracePolyPath,
} from './TextureAtlas';
import { drawRoyale } from './drawRoyale';

export interface SoccerAimPreview {
  active: boolean;
  angle: number;
  power: number;
}

export interface VictoryDanceVisual {
  winnerId: string;
  scale: number;      // e.g. 1.0..1.11 subtle joyful bounce
  crownAlpha: number; // 0..1 smooth fade-in
  crownBobY: number;  // vertical bob in px
  treadSpin: number;  // extra tread scroll speed during dance
}

export interface ActiveTankEmoteVisual {
  spinOffsetRad: number;  // visual hull/turret spin or wiggle overlay
  scale: number;          // visual hop/squash scale
  yOffset: number;        // subtle vertical hop lift (px)
  treadSpin: number;      // extra tread speed during trick
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  drag: number;
  gravity: number;
  shape: 'circle' | 'rect' | 'ring' | 'star';
  angle: number;
  spin: number;
  aspect?: number;
}

const CONFETTI_COLORS = ['#DC2626', '#EAB308', '#2563EB', '#16A34A', '#F8FAFC', '#EA580C'];

export class ParticleSystem {
  private particles: Particle[] = [];
  private readonly maxParticles = 520;

  public clear(): void {
    this.particles.length = 0;
  }

  public spawnFromEvents(events: GameEvent[], mode: GameModeId): void {
    for (const event of events) {
      const x = event.x ?? ARENA_WIDTH / 2;
      const y = event.y ?? ARENA_HEIGHT / 2;

      switch (event.type) {
        case 'explosion':
          this.spawnExplosion(x, y);
          break;
        case 'barrel':
          this.spawnBarrelExplosion(x, y);
          break;
        case 'crate_break':
          this.spawnCrateBreak(x, y);
          break;
        case 'emp':
          this.spawnEmpBlast(x, y);
          break;
        case 'pickup':
          this.spawnPickupBurst(x, y);
          break;
        case 'shield_break':
          this.spawnShieldBreak(x, y);
          break;
        case 'sniper':
          this.spawnSniperFlash(x, y);
          break;
        case 'decoy':
          this.spawnDecoyBurst(x, y);
          break;
        case 'goal':
          this.spawnGoalConfetti(x, y);
          break;
        case 'win':
          // Victory confetti is orchestrated by GameCanvas on gameover transition
          break;
        case 'boost':
          this.spawnBoostSparks(x, y);
          break;
        case 'bounce':
          this.spawnBounceSparks(x, y, mode);
          break;
        case 'shoot':
          this.spawnMuzzleFlash(x, y);
          break;
        case 'kick':
          this.spawnKickBurst(x, y);
          break;
        case 'lap':
          this.spawnLapSparkles(x, y);
          break;
        case 'reload_ready':
        case 'countdown':
        case 'roundEnd':
          break;
      }
    }
  }

  public spawnDriftSmoke(x: number, y: number): void {
    if (Math.random() > 0.45) return;
    this.push({
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 8,
      vx: (Math.random() - 0.5) * 28,
      vy: (Math.random() - 0.5) * 28,
      size: 4 + Math.random() * 4,
      color: '#F1F5F9',
      alpha: 0.42,
      life: 0,
      maxLife: 0.34,
      drag: 0.94,
      gravity: 0,
      shape: 'circle',
      angle: 0,
      spin: 0,
    });
  }

  public updateAndDraw(ctx: CanvasRenderingContext2D, dtSec: number): void {
    if (this.particles.length === 0) return;

    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    const frameFactor = dt * 60;

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }

      const dragScale = Math.pow(p.drag, frameFactor);
      p.vx *= dragScale;
      p.vy = p.vy * dragScale + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;

      const t = p.life / p.maxLife;
      const alpha = p.alpha * (1 - t);
      if (alpha <= 0.01) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);

      if (p.shape === 'ring') {
        const radius = p.size * (0.4 + t * 2.3);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.5, 5 * (1 - t));
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.shape === 'rect') {
        ctx.rotate(p.angle);
        ctx.fillStyle = p.color;
        const h = p.size * (p.aspect ?? 0.54);
        ctx.fillRect(-p.size * 0.65, -h * 0.5, p.size * 1.3, h);
      } else if (p.shape === 'star') {
        ctx.rotate(p.angle);
        ctx.fillStyle = p.color;
        const rOuter = p.size * (1 - t * 0.3);
        const rInner = rOuter * 0.38;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const rad = k % 2 === 0 ? rOuter : rInner;
          const a = (k * Math.PI) / 4;
          if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(0.8, p.size * (1 - t * 0.35)), 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private push(p: Particle): void {
    if (this.particles.length >= this.maxParticles) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  private spawnExplosion(x: number, y: number): void {
    // Stage 1: White flash core + shockwave ring
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 20,
      color: '#FFFFFF',
      alpha: 0.95,
      life: 0,
      maxLife: 0.14,
      drag: 1,
      gravity: 0,
      shape: 'circle',
      angle: 0,
      spin: 0,
    });
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 28,
      color: '#FDE047',
      alpha: 0.9,
      life: 0,
      maxLife: 0.38,
      drag: 1,
      gravity: 0,
      shape: 'ring',
      angle: 0,
      spin: 0,
    });

    // Stage 2: Orange/red fireball embers
    const firePalette = ['#FEF08A', '#FACC15', '#FB923C', '#EF4444'];
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 80 + Math.random() * 250;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 3.5 + Math.random() * 6,
        color: firePalette[i % firePalette.length],
        alpha: 0.95,
        life: 0,
        maxLife: 0.3 + Math.random() * 0.25,
        drag: 0.92,
        gravity: 0,
        shape: 'circle',
        angle: 0,
        spin: 0,
      });
    }

    // Stage 3: Rising dark smoke puffs
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 22 + Math.random() * 75;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 18,
        size: 9 + Math.random() * 9,
        color: i % 2 === 0 ? '#374151' : '#52525B',
        alpha: 0.62,
        life: 0,
        maxLife: 0.52 + Math.random() * 0.3,
        drag: 0.95,
        gravity: -16,
        shape: 'circle',
        angle: 0,
        spin: 0,
      });
    }
  }

  private spawnMuzzleFlash(x: number, y: number): void {
    // Brief bright orange/white star flash + puff of gun smoke
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 13,
      color: '#FFFFFF',
      alpha: 0.95,
      life: 0,
      maxLife: 0.1,
      drag: 1,
      gravity: 0,
      shape: 'star',
      angle: Math.random() * Math.PI,
      spin: 4,
    });
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 9,
      color: '#FB923C',
      alpha: 0.85,
      life: 0,
      maxLife: 0.14,
      drag: 1,
      gravity: 0,
      shape: 'star',
      angle: Math.random() * Math.PI,
      spin: -4,
    });
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 26 + Math.random() * 64;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 3 + Math.random() * 4,
        color: i < 3 ? '#FDE047' : '#9CA3AF',
        alpha: 0.72,
        life: 0,
        maxLife: 0.22,
        drag: 0.92,
        gravity: 0,
        shape: 'circle',
        angle: 0,
        spin: 0,
      });
    }
  }

  private spawnGoalConfetti(x: number, y: number): void {
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 40,
      color: '#FFFFFF',
      alpha: 0.85,
      life: 0,
      maxLife: 0.45,
      drag: 1,
      gravity: 0,
      shape: 'ring',
      angle: 0,
      spin: 0,
    });

    const dirToCenter = x < ARENA_WIDTH / 2 ? 1 : -1;
    for (let i = 0; i < 52; i++) {
      const a = (Math.random() - 0.5) * Math.PI * 1.1 + (dirToCenter > 0 ? 0 : Math.PI);
      const speed = 130 + Math.random() * 340;
      this.push({
        x,
        y: y + (Math.random() - 0.5) * 80,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 60,
        size: 5 + Math.random() * 5,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        alpha: 1,
        life: 0,
        maxLife: 0.85 + Math.random() * 0.55,
        drag: 0.96,
        gravity: 170,
        shape: 'rect',
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 14,
      });
    }
  }

  public spawnWinConfetti(focusX?: number, focusY?: number, accentColor?: string): void {
    const palette = accentColor
      ? [...CONFETTI_COLORS, accentColor, accentColor]
      : CONFETTI_COLORS;

    // 1. Wide canopy shower across the top of the arena (50 pieces)
    for (let i = 0; i < 50; i++) {
      const startX = ARENA_WIDTH * (0.06 + Math.random() * 0.88);
      const startY = -10 + Math.random() * (ARENA_HEIGHT * 0.14);
      this.push({
        x: startX,
        y: startY,
        vx: (Math.random() - 0.5) * 95,
        vy: 55 + Math.random() * 115,
        size: 5 + Math.random() * 4.5,
        color: palette[i % palette.length],
        alpha: 0.96,
        life: 0,
        maxLife: 1.85 + Math.random() * 1.05,
        drag: 0.975,
        gravity: 115 + Math.random() * 35,
        shape: 'rect',
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 11,
        aspect: 0.38 + Math.random() * 0.45,
      });
    }

    // 2. Localized celebratory burst around the winning focus if provided (28 pieces)
    if (focusX !== undefined && focusY !== undefined) {
      for (let i = 0; i < 28; i++) {
        const a = Math.random() * Math.PI * 2;
        const speed = 80 + Math.random() * 165;
        this.push({
          x: focusX + (Math.random() - 0.5) * 18,
          y: focusY + (Math.random() - 0.5) * 18,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - 48,
          size: 5 + Math.random() * 4,
          color: palette[i % palette.length],
          alpha: 0.98,
          life: 0,
          maxLife: 1.35 + Math.random() * 0.75,
          drag: 0.96,
          gravity: 145,
          shape: 'rect',
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 14,
          aspect: 0.36 + Math.random() * 0.48,
        });
      }
    }
  }

  public spawnMuzzleConfettiPop(
    x: number,
    y: number,
    angle: number,
    accentColor?: string
  ): void {
    const palette = accentColor
      ? [...CONFETTI_COLORS, accentColor, accentColor]
      : CONFETTI_COLORS;

    // 1 subtle expanding ring
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 15,
      color: accentColor ?? '#FEF08A',
      alpha: 0.72,
      life: 0,
      maxLife: 0.34,
      drag: 1,
      gravity: 0,
      shape: 'ring',
      angle: 0,
      spin: 0,
    });

    // 5 soft white puff circles
    for (let i = 0; i < 5; i++) {
      const a = angle + (Math.random() - 0.5) * 0.55;
      const speed = 48 + Math.random() * 72;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 3.5 + Math.random() * 3.5,
        color: '#F8FAFC',
        alpha: 0.65,
        life: 0,
        maxLife: 0.32 + Math.random() * 0.14,
        drag: 0.91,
        gravity: -12,
        shape: 'circle',
        angle: 0,
        spin: 0,
      });
    }

    // 20 colorful paper confetti pieces firing in a cone around angle
    for (let i = 0; i < 20; i++) {
      const a = angle + (Math.random() - 0.5) * 0.72;
      const speed = 130 + Math.random() * 190;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 22,
        size: 4.5 + Math.random() * 3.5,
        color: palette[i % palette.length],
        alpha: 0.98,
        life: 0,
        maxLife: 1.1 + Math.random() * 0.65,
        drag: 0.95,
        gravity: 140,
        shape: 'rect',
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 15,
        aspect: 0.38 + Math.random() * 0.44,
      });
    }
  }

  public spawnAmbientConfetti(
    centerX: number,
    centerY: number,
    spreadX: number,
    spreadY: number
  ): void {
    for (let i = 0; i < 8; i++) {
      const px = centerX + (Math.random() - 0.5) * spreadX;
      const py = centerY - spreadY * 0.48 + Math.random() * (spreadY * 0.25);
      this.push({
        x: px,
        y: py,
        vx: (Math.random() - 0.5) * 38,
        vy: 34 + Math.random() * 52,
        size: 4.5 + Math.random() * 3.5,
        color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
        alpha: 0.88,
        life: 0,
        maxLife: 1.7 + Math.random() * 0.85,
        drag: 0.985,
        gravity: 54,
        shape: 'rect',
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 8,
        aspect: 0.38 + Math.random() * 0.46,
      });
    }
  }

  private spawnBoostSparks(x: number, y: number): void {
    const colors = ['#38BDF8', '#FACC15', '#FB923C', '#FFFFFF'];
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 55 + Math.random() * 145;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 2.5 + Math.random() * 3,
        color: colors[i % colors.length],
        alpha: 0.9,
        life: 0,
        maxLife: 0.24,
        drag: 0.92,
        gravity: 0,
        shape: 'circle',
        angle: 0,
        spin: 0,
      });
    }
  }

  private spawnBounceSparks(x: number, y: number, mode: GameModeId): void {
    const color = mode === 'tank' || mode === 'royale' ? '#FDE047' : '#F8FAFC';
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 65 + Math.random() * 135;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 2 + Math.random() * 2,
        color: i % 2 === 0 ? color : '#FB923C',
        alpha: 0.95,
        life: 0,
        maxLife: 0.17,
        drag: 0.9,
        gravity: 0,
        shape: 'circle',
        angle: 0,
        spin: 0,
      });
    }
  }

  private spawnBarrelExplosion(x: number, y: number): void {
    this.spawnExplosion(x, y);
    // Secondary large fuel-blast shockwave ring
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 56,
      color: '#F97316',
      alpha: 0.88,
      life: 0,
      maxLife: 0.46,
      drag: 1,
      gravity: 0,
      shape: 'ring',
      angle: 0,
      spin: 0,
    });
    // Flying glowing drum shrapnel & billowing dark fuel smoke
    const debrisColors = ['#EF4444', '#FB923C', '#FDE047', '#334155'];
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 120 + Math.random() * 290;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 4 + Math.random() * 5,
        color: debrisColors[i % debrisColors.length],
        alpha: 0.95,
        life: 0,
        maxLife: 0.38 + Math.random() * 0.28,
        drag: 0.92,
        gravity: 0,
        shape: i % 3 === 0 ? 'rect' : 'circle',
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 14,
      });
    }
  }

  private spawnCrateBreak(x: number, y: number): void {
    const woodPalette = ['#A47141', '#8B5E34', '#D6A46C', '#5C3A1E'];
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 75 + Math.random() * 190;
      this.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 4.5 + Math.random() * 5.5,
        color: woodPalette[i % woodPalette.length],
        alpha: 0.95,
        life: 0,
        maxLife: 0.36 + Math.random() * 0.25,
        drag: 0.91,
        gravity: 0,
        shape: 'rect',
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 16,
        aspect: 0.35 + Math.random() * 0.3,
      });
    }
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 25 + Math.random() * 55;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 7 + Math.random() * 6,
        color: '#D6C3A5',
        alpha: 0.45,
        life: 0,
        maxLife: 0.42,
        drag: 0.93,
        gravity: 0,
        shape: 'circle',
        angle: 0,
        spin: 0,
      });
    }
  }

  private spawnEmpBlast(x: number, y: number): void {
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 62,
      color: '#22D3EE',
      alpha: 0.92,
      life: 0,
      maxLife: 0.44,
      drag: 1,
      gravity: 0,
      shape: 'ring',
      angle: 0,
      spin: 0,
    });
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 36,
      color: '#E0F2FE',
      alpha: 0.85,
      life: 0,
      maxLife: 0.32,
      drag: 1,
      gravity: 0,
      shape: 'ring',
      angle: 0,
      spin: 0,
    });
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 95 + Math.random() * 210;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 3.5 + Math.random() * 4,
        color: i % 2 === 0 ? '#67E8F9' : '#FFFFFF',
        alpha: 0.95,
        life: 0,
        maxLife: 0.28 + Math.random() * 0.2,
        drag: 0.92,
        gravity: 0,
        shape: 'star',
        angle: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 14,
      });
    }
  }

  private spawnPickupBurst(x: number, y: number): void {
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 16,
      color: '#FDE047',
      alpha: 0.82,
      life: 0,
      maxLife: 0.28,
      drag: 1,
      gravity: 0,
      shape: 'ring',
      angle: 0,
      spin: 0,
    });
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12 + Math.random() * 0.2;
      const speed = 65 + Math.random() * 95;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 3.5 + Math.random() * 3,
        color: i % 2 === 0 ? '#FEF08A' : '#FFFFFF',
        alpha: 0.95,
        life: 0,
        maxLife: 0.34,
        drag: 0.92,
        gravity: 0,
        shape: 'star',
        angle: Math.random() * Math.PI,
        spin: 8,
      });
    }
  }

  private spawnShieldBreak(x: number, y: number): void {
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 24,
      color: '#38BDF8',
      alpha: 0.9,
      life: 0,
      maxLife: 0.3,
      drag: 1,
      gravity: 0,
      shape: 'ring',
      angle: 0,
      spin: 0,
    });
    const shardColors = ['#E0F2FE', '#67E8F9', '#38BDF8', '#0284C7'];
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 90 + Math.random() * 170;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 4 + Math.random() * 4,
        color: shardColors[i % shardColors.length],
        alpha: 0.95,
        life: 0,
        maxLife: 0.32 + Math.random() * 0.18,
        drag: 0.93,
        gravity: 0,
        shape: 'rect',
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 18,
        aspect: 0.65,
      });
    }
  }

  private spawnSniperFlash(x: number, y: number): void {
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 16,
      color: '#FFFFFF',
      alpha: 0.98,
      life: 0,
      maxLife: 0.12,
      drag: 1,
      gravity: 0,
      shape: 'star',
      angle: Math.random() * Math.PI,
      spin: 5,
    });
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 14,
      color: '#F87171',
      alpha: 0.88,
      life: 0,
      maxLife: 0.22,
      drag: 1,
      gravity: 0,
      shape: 'ring',
      angle: 0,
      spin: 0,
    });
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 45 + Math.random() * 110;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 2.5 + Math.random() * 3,
        color: i % 2 === 0 ? '#FCA5A5' : '#FFFFFF',
        alpha: 0.9,
        life: 0,
        maxLife: 0.22,
        drag: 0.91,
        gravity: 0,
        shape: 'circle',
        angle: 0,
        spin: 0,
      });
    }
  }

  private spawnDecoyBurst(x: number, y: number): void {
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 20,
      color: '#FB923C',
      alpha: 0.85,
      life: 0,
      maxLife: 0.34,
      drag: 1,
      gravity: 0,
      shape: 'ring',
      angle: 0,
      spin: 0,
    });
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 45 + Math.random() * 90;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 3 + Math.random() * 3,
        color: i % 2 === 0 ? '#FEF08A' : '#FB923C',
        alpha: 0.9,
        life: 0,
        maxLife: 0.28,
        drag: 0.92,
        gravity: 0,
        shape: 'circle',
        angle: 0,
        spin: 0,
      });
    }
  }

  private spawnKickBurst(x: number, y: number): void {
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 16,
      color: '#FFFFFF',
      alpha: 0.72,
      life: 0,
      maxLife: 0.2,
      drag: 1,
      gravity: 0,
      shape: 'ring',
      angle: 0,
      spin: 0,
    });
  }

  private spawnLapSparkles(x: number, y: number): void {
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 140;
      this.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 3 + Math.random() * 3.5,
        color: i % 2 === 0 ? '#FACC15' : '#FFFFFF',
        alpha: 0.95,
        life: 0,
        maxLife: 0.42,
        drag: 0.94,
        gravity: 0,
        shape: 'rect',
        angle: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 10,
      });
    }
  }
}

export class SkidMarkSystem {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private prevCarPos = new Map<string, { x: number; y: number; angle: number }>();
  private royaleScorches: Array<{ x: number; y: number; radius: number }> = [];

  private ensureLayer(): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null;
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = ARENA_WIDTH;
      this.canvas.height = ARENA_HEIGHT;
      this.ctx = this.canvas.getContext('2d');
    }
    return this.ctx;
  }

  public clear(): void {
    this.prevCarPos.clear();
    this.royaleScorches.length = 0;
    if (this.ctx) {
      this.ctx.clearRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    }
  }

  public spawnFromEvents(events: GameEvent[], mode?: GameModeId): void {
    for (const ev of events) {
      if (ev.x === undefined || ev.y === undefined) continue;
      if (mode === 'royale') {
        if (ev.type === 'barrel') {
          this.addRoyaleScorch(ev.x, ev.y, 52);
        } else if (ev.type === 'explosion' && ev.ownerId) {
          this.addRoyaleScorch(ev.x, ev.y, 32);
        }
      } else if (ev.type === 'explosion' && ev.ownerId) {
        this.addExplosionScorch(ev.x, ev.y);
      }
    }
  }

  public addRoyaleScorch(x: number, y: number, radius = 32): void {
    if (this.royaleScorches.length >= 64) {
      this.royaleScorches.shift();
    }
    this.royaleScorches.push({ x, y, radius });
  }

  public drawRoyaleScorches(ctx: CanvasRenderingContext2D): void {
    if (this.royaleScorches.length === 0) return;
    ctx.save();
    for (const s of this.royaleScorches) {
      const g = ctx.createRadialGradient(s.x, s.y, 2, s.x, s.y, s.radius);
      g.addColorStop(0, 'rgba(15, 12, 10, 0.52)');
      g.addColorStop(0.55, 'rgba(28, 22, 18, 0.25)');
      g.addColorStop(1, 'rgba(28, 22, 18, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  public addExplosionScorch(x: number, y: number): void {
    const lctx = this.ensureLayer();
    if (!lctx) return;

    lctx.save();
    const g = lctx.createRadialGradient(x, y, 2, x, y, 30);
    g.addColorStop(0, 'rgba(15, 12, 10, 0.48)');
    g.addColorStop(0.55, 'rgba(28, 22, 18, 0.24)');
    g.addColorStop(1, 'rgba(28, 22, 18, 0)');
    lctx.fillStyle = g;
    lctx.beginPath();
    lctx.arc(x, y, 30, 0, Math.PI * 2);
    lctx.fill();
    lctx.restore();
  }

  public recordCars(cars: EntityState[], particles?: ParticleSystem): void {
    const lctx = this.ensureLayer();
    if (!lctx) return;

    for (const car of cars) {
      const prev = this.prevCarPos.get(car.id);
      const curr = { x: car.x, y: car.y, angle: car.angle };
      this.prevCarPos.set(car.id, curr);
      if (!prev) continue;

      const moveDist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
      if (moveDist < 0.4 || moveDist > 120) continue;

      if (car.isDrifting) {
        const rearDist = (car.width ?? RACE_CONFIG.carWidth) * 0.34;
        const halfTrack = (car.height ?? RACE_CONFIG.carHeight) * 0.4;

        lctx.save();
        lctx.strokeStyle = 'rgba(15, 15, 18, 0.35)';
        lctx.lineWidth = 3.2;
        lctx.lineCap = 'round';

        for (const side of [-1, 1]) {
          const pRearX = prev.x - Math.cos(prev.angle) * rearDist - Math.sin(prev.angle) * halfTrack * side;
          const pRearY = prev.y - Math.sin(prev.angle) * rearDist + Math.cos(prev.angle) * halfTrack * side;
          const cRearX = curr.x - Math.cos(curr.angle) * rearDist - Math.sin(curr.angle) * halfTrack * side;
          const cRearY = curr.y - Math.sin(curr.angle) * rearDist + Math.cos(curr.angle) * halfTrack * side;

          lctx.beginPath();
          lctx.moveTo(pRearX, pRearY);
          lctx.lineTo(cRearX, cRearY);
          lctx.stroke();
        }
        lctx.restore();

        if (particles) {
          const smokeX = curr.x - Math.cos(curr.angle) * rearDist;
          const smokeY = curr.y - Math.sin(curr.angle) * rearDist;
          particles.spawnDriftSmoke(smokeX, smokeY);
        }
      }
    }
  }

  public draw(ctx: CanvasRenderingContext2D): void {
    if (this.canvas) {
      ctx.drawImage(this.canvas, 0, 0);
    }
  }
}

let sharedAtlas: TextureAtlas | null = null;
function getAtlas(ctx: CanvasRenderingContext2D): TextureAtlas {
  if (!sharedAtlas) {
    sharedAtlas = new TextureAtlas(ctx);
  }
  return sharedAtlas;
}

// Per-entity client animation trackers (treads, recoil, reload ready flash, ball spin, front steer)
const tankTreadOffsets = new Map<string, number>();
const tankRecoilTimers = new Map<string, number>();
const tankPrevReloadMap = new Map<string, number>();
const tankReadyFlashTimers = new Map<string, number>();
const carPrevAngles = new Map<string, number>();
const carPrevBoostMap = new Map<string, number>();
const carBoostFlameTimers = new Map<string, number>();
let soccerBallSpinAngle = 0;

export function triggerTankRecoil(ownerId: string): void {
  tankRecoilTimers.set(ownerId, 0.14);
}

function lookupPlayer(entity: EntityState, players: PlayerInfo[]): PlayerInfo | undefined {
  const key = entity.ownerId ?? entity.id;
  return players.find((p) => p.id === key);
}

function isLocalEntity(entity: EntityState, localPlayerId: string | null): boolean {
  if (!localPlayerId) return false;
  return entity.ownerId === localPlayerId || entity.id === localPlayerId;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawNameTag(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  isLocal: boolean,
  accentColor?: string
): void {
  if (!text) return;
  ctx.save();
  ctx.font = '700 11px Inter, system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const metrics = ctx.measureText(text);
  const padX = 7;
  const dotSpace = accentColor ? 8 : 0;
  const pillW = Math.min(126, metrics.width + padX * 2 + dotSpace);
  const pillH = 17;
  const clampedY = Math.max(12, y);

  drawRoundedRectPath(ctx, x - pillW / 2, clampedY - pillH / 2, pillW, pillH, 6);
  ctx.fillStyle = isLocal ? 'rgba(15, 15, 18, 0.80)' : 'rgba(15, 15, 18, 0.62)';
  ctx.fill();

  ctx.strokeStyle = isLocal ? 'rgba(255, 255, 255, 0.45)' : 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  if (accentColor) {
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(x - pillW / 2 + 7, clampedY, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(text, x + (accentColor ? 4 : 0), clampedY + 0.5, pillW - padX - dotSpace);
  ctx.restore();
}

// ============================================================================
// MODULE 2.1: TANK FIGHT VISUALS (TABLETOP + 3-LAYER BEVELS + DETAILED TANKS)
// ============================================================================

function drawBeveledWall(
  ctx: CanvasRenderingContext2D,
  wall: EntityState,
  atlas: TextureAtlas
): void {
  if (wall.variant === 'border') return;

  const isCircle = wall.shape === 'circle';
  const pts = wall.points;
  const hasPoly = !isCircle && pts !== undefined && pts.length >= 3;

  const variant = wall.variant ?? 'rock';
  const { fillStyle, borderStroke } = getObstaclePalette(atlas, variant);

  if (isCircle || hasPoly) {
    const r = wall.radius ?? 26;
    const bounds = hasPoly
      ? getPolygonBounds(pts)
      : {
          cx: wall.x,
          cy: wall.y,
          minX: wall.x - r,
          minY: wall.y - r,
          maxX: wall.x + r,
          maxY: wall.y + r,
        };

    const traceShape = (dx = 0, dy = 0) => {
      if (hasPoly) {
        tracePolyPath(ctx, pts, dx, dy);
      } else {
        ctx.beginPath();
        ctx.arc(wall.x + dx, wall.y + dy, r, 0, Math.PI * 2);
      }
    };

    ctx.save();

    // Layer 1: Directional ground drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    traceShape(6, 8);
    ctx.fill();

    // Layer 2: Procedural stone / rock / wood surface
    traceShape(0, 0);
    ctx.fillStyle = fillStyle;
    ctx.fill();

    // Layer 3: Clipped 3D lighting gradient, directional bevels & surface facets
    ctx.save();
    traceShape(0, 0);
    ctx.clip();

    const lightGrad = ctx.createLinearGradient(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY);
    lightGrad.addColorStop(0, 'rgba(255, 250, 240, 0.20)');
    lightGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
    lightGrad.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
    ctx.fillStyle = lightGrad;
    ctx.fillRect(bounds.minX - 2, bounds.minY - 2, bounds.maxX - bounds.minX + 4, bounds.maxY - bounds.minY + 4);

    // Top-left sunlit highlight rim inside clip
    ctx.strokeStyle = 'rgba(255, 248, 232, 0.32)';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    traceShape(2.5, 2.5);
    ctx.stroke();

    // Bottom-right shadow bevel inside clip
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    traceShape(-2.5, -2.5);
    ctx.stroke();

    // Inner ridge/plateau detail for depth
    if (hasPoly && wall.shape !== 'capsule' && variant === 'stone') {
      const plateau = pts.map((p) => ({
        x: bounds.cx + (p.x - bounds.cx) * 0.78,
        y: bounds.cy + (p.y - bounds.cy) * 0.78,
      }));
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
      ctx.lineWidth = 1.5;
      tracePolyPath(ctx, plateau);
      ctx.fill();
      ctx.stroke();
    } else if (hasPoly && wall.shape !== 'capsule' && variant === 'rock') {
      // Top ridge plateau + subtle facet seams from vertices toward offset ridge center
      const ridgeX = bounds.cx - (bounds.maxX - bounds.minX) * 0.06;
      const ridgeY = bounds.cy - (bounds.maxY - bounds.minY) * 0.06;
      const plateau = pts.map((p) => ({
        x: ridgeX + (p.x - ridgeX) * 0.56,
        y: ridgeY + (p.y - ridgeY) * 0.56,
      }));
      ctx.fillStyle = 'rgba(215, 206, 192, 0.12)';
      tracePolyPath(ctx, plateau);
      ctx.fill();
      ctx.strokeStyle = 'rgba(38, 33, 28, 0.32)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < pts.length; i++) {
        ctx.beginPath();
        ctx.moveTo(pts[i].x, pts[i].y);
        ctx.lineTo(plateau[i].x, plateau[i].y);
        ctx.stroke();
      }
    } else if (isCircle) {
      // Domed boulder top highlight & shadow crescent
      const boulderGrad = ctx.createRadialGradient(
        wall.x - r * 0.28,
        wall.y - r * 0.28,
        r * 0.1,
        wall.x,
        wall.y,
        r
      );
      boulderGrad.addColorStop(0, 'rgba(255, 250, 238, 0.22)');
      boulderGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
      boulderGrad.addColorStop(1, 'rgba(0, 0, 0, 0.25)');
      ctx.fillStyle = boulderGrad;
      ctx.beginPath();
      ctx.arc(wall.x, wall.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Crisp outer silhouette stroke
    traceShape(0, 0);
    ctx.strokeStyle = borderStroke;
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.restore();
    return;
  }

  // Fallback rectangle wall path
  const w = wall.width ?? 80;
  const h = wall.height ?? 28;
  const x = -w / 2;
  const y = -h / 2;

  ctx.save();
  ctx.translate(wall.x, wall.y);

  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  drawRoundedRectPath(ctx, x + 6, y + 8, w, h, 4);
  ctx.fill();

  drawRoundedRectPath(ctx, x, y, w, h, 4);
  ctx.fillStyle = fillStyle;
  ctx.fill();

  ctx.strokeStyle = borderStroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, h, 4);
  ctx.clip();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.stroke();

  ctx.restore();
  ctx.restore();
}

// ============================================================================
// MODULE 2.1B: DYNAMIC TANK MAP ELEMENTS (SHORTCUT GATES & ROTATORS)
// ============================================================================

function drawShortcutGates(
  ctx: CanvasRenderingContext2D,
  gates: ReadonlyArray<GateRuntimeState>,
  nowMs: number
): void {
  for (const gate of gates) {
    const pts = gate.polygon;
    if (pts.length < 3) continue;

    const bounds = getPolygonBounds(pts);
    const width = Math.max(1, bounds.maxX - bounds.minX);
    const height = Math.max(1, bounds.maxY - bounds.minY);
    const isHorizontal = width >= height;
    const cx = gate.center.x;
    const cy = gate.center.y;

    ctx.save();

    if (gate.phase === 'closed') {
      // Drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      tracePolyPath(ctx, pts, 4, 6);
      ctx.fill();

      // Metallic-slate gate block fill
      tracePolyPath(ctx, pts);
      const grad = ctx.createLinearGradient(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY);
      grad.addColorStop(0, '#526071');
      grad.addColorStop(0.5, '#3E4A59');
      grad.addColorStop(1, '#27313D');
      ctx.fillStyle = grad;
      ctx.fill();

      // Beveled rims & recessed chevron/hazard bar trim clipped inside gate
      ctx.save();
      tracePolyPath(ctx, pts);
      ctx.clip();

      ctx.strokeStyle = 'rgba(226, 232, 240, 0.30)';
      ctx.lineWidth = 5;
      ctx.lineJoin = 'round';
      tracePolyPath(ctx, pts, 2, 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.lineWidth = 6;
      tracePolyPath(ctx, pts, -2, -2);
      ctx.stroke();

      // Recessed center hazard bar trim
      const barW = isHorizontal ? width * 0.62 : Math.min(width * 0.52, 12);
      const barH = isHorizontal ? Math.min(height * 0.52, 12) : height * 0.62;
      const barX = cx - barW / 2;
      const barY = cy - barH / 2;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.52)';
      drawRoundedRectPath(ctx, barX, barY, barW, barH, 3);
      ctx.fill();

      ctx.save();
      drawRoundedRectPath(ctx, barX + 1, barY + 1, Math.max(1, barW - 2), Math.max(1, barH - 2), 2);
      ctx.clip();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
      ctx.lineWidth = 3.5;
      const span = barW + barH;
      for (let d = -span; d < span; d += 10) {
        ctx.beginPath();
        ctx.moveTo(barX + d, barY - 2);
        ctx.lineTo(barX + d + barH + 4, barY + barH + 2);
        ctx.stroke();
      }
      ctx.restore();

      ctx.restore();

      // Crisp charcoal outline
      tracePolyPath(ctx, pts);
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Corner bolts to distinguish shortcut gate from permanent walls
      for (const p of pts) {
        const bx = p.x + (cx - p.x) * 0.16;
        const by = p.y + (cy - p.y) * 0.16;
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#94A3B8';
        ctx.beginPath();
        ctx.arc(bx - 0.4, by - 0.4, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (gate.phase === 'opening') {
      const p = Math.max(0, Math.min(1, gate.progress));
      const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.015);

      // Pulsing open-slot glow underneath
      tracePolyPath(ctx, pts);
      ctx.fillStyle = `rgba(45, 212, 191, ${(0.12 + 0.12 * pulse + 0.08 * p).toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(45, 212, 191, ${(0.65 + 0.30 * pulse).toFixed(3)})`;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Retracting inner block scaling down smoothly with (1 - gate.progress)
      const scale = Math.max(0.05, 1 - p);
      const blockAlpha = 0.9 - 0.7 * p;
      ctx.save();
      ctx.globalAlpha = blockAlpha;
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      ctx.translate(-cx, -cy);

      tracePolyPath(ctx, pts);
      ctx.fillStyle = '#3E4A59';
      ctx.fill();
      ctx.strokeStyle = '#2DD4BF';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    } else if (gate.phase === 'open') {
      // Recessed open floor pad with soft teal/emerald glow
      tracePolyPath(ctx, pts);
      ctx.fillStyle = 'rgba(45, 212, 191, 0.22)';
      ctx.fill();

      // Subtle inner recessed rim
      ctx.save();
      tracePolyPath(ctx, pts);
      ctx.clip();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
      ctx.lineWidth = 5;
      tracePolyPath(ctx, pts);
      ctx.stroke();

      // Faint bidirectional floor chevrons along the pass-through axis
      const passAngle = isHorizontal ? Math.PI / 2 : 0;
      const halfSpan = (isHorizontal ? width : height) * 0.28;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(passAngle);
      ctx.strokeStyle = 'rgba(94, 234, 212, 0.42)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const step = Math.max(16, Math.min(28, halfSpan));
      for (const offset of [-step * 0.65, 0, step * 0.65]) {
        ctx.beginPath();
        ctx.moveTo(-6, offset - 6);
        ctx.lineTo(0, offset);
        ctx.lineTo(-6, offset + 6);
        ctx.moveTo(6, offset - 6);
        ctx.lineTo(0, offset);
        ctx.lineTo(6, offset + 6);
        ctx.stroke();
      }
      ctx.restore();
      ctx.restore();

      // Dashed pass-through outline
      tracePolyPath(ctx, pts);
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.82)';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // 'closing': rapid amber/crimson warning pulse + diagonal warning stripes + rising shutter preview
      const p = Math.max(0, Math.min(1, gate.progress));
      const pulse = 0.5 + 0.5 * Math.sin(p * Math.PI * 10);

      tracePolyPath(ctx, pts);
      ctx.fillStyle = `rgba(239, 68, 68, ${(0.14 + 0.24 * pulse).toFixed(3)})`;
      ctx.fill();

      // Clipped diagonal warning stripes
      ctx.save();
      tracePolyPath(ctx, pts);
      ctx.clip();
      ctx.strokeStyle =
        pulse > 0.5
          ? 'rgba(245, 158, 11, 0.52)'
          : 'rgba(239, 68, 68, 0.55)';
      ctx.lineWidth = 6;
      const diagSpan = width + height;
      for (let d = -diagSpan; d < diagSpan; d += 16) {
        ctx.beginPath();
        ctx.moveTo(bounds.minX + d, bounds.minY - 4);
        ctx.lineTo(bounds.minX + d + height + 8, bounds.maxY + 4);
        ctx.stroke();
      }
      ctx.restore();

      // Rising shutter preview growing from center as gate approaches closed
      const shutterScale = 0.28 + 0.72 * p;
      ctx.save();
      ctx.globalAlpha = 0.22 + 0.58 * p;
      ctx.translate(cx, cy);
      ctx.scale(shutterScale, shutterScale);
      ctx.translate(-cx, -cy);
      tracePolyPath(ctx, pts);
      ctx.fillStyle = '#334155';
      ctx.fill();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      // Flashing amber/crimson warning outline
      tracePolyPath(ctx, pts);
      ctx.strokeStyle = pulse > 0.5 ? '#F59E0B' : '#EF4444';
      ctx.lineWidth = 2.8;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    ctx.restore();
  }
}

function drawRotators(
  ctx: CanvasRenderingContext2D,
  rotators: ReadonlyArray<RotatorRuntimeState>,
  atlas: TextureAtlas,
  tankTheme: TankMapTheme
): void {
  const isSlate = tankTheme === 'slate';
  const fillStyle = atlas.concretePattern ?? (isSlate ? '#64748B' : '#6B7280');
  const borderStroke = isSlate ? '#1E293B' : '#252A32';

  for (const rotator of rotators) {
    // 1. Subtle circular sweep track ring etched faintly on the ground underneath
    let maxRadius = 0;
    for (const poly of rotator.localPolygons) {
      for (const v of poly) {
        const dist = Math.hypot(v.x, v.y);
        if (dist > maxRadius) maxRadius = dist;
      }
    }

    if (maxRadius > 12) {
      ctx.save();
      ctx.strokeStyle = isSlate
        ? 'rgba(30, 41, 59, 0.20)'
        : 'rgba(92, 74, 48, 0.22)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 10]);
      ctx.beginPath();
      ctx.arc(rotator.pivot.x, rotator.pivot.y, maxRadius * 0.86, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.strokeStyle = isSlate
        ? 'rgba(226, 232, 240, 0.14)'
        : 'rgba(255, 248, 230, 0.14)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(rotator.pivot.x, rotator.pivot.y, maxRadius * 0.86 - 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Transform arm polygons
    const worldPolys: Vec2[][] = [];
    for (const localPoly of rotator.localPolygons) {
      if (localPoly.length < 3) continue;
      worldPolys.push(transformPolygon(localPoly, rotator.pivot, rotator.angle));
    }

    // 3. Ground drop shadow offset (4, 6)
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    for (const poly of worldPolys) {
      tracePolyPath(ctx, poly, 4, 6);
      ctx.fill();
    }
    ctx.restore();

    // 4. Beveled stone/steel rotating arms
    for (const poly of worldPolys) {
      const bounds = getPolygonBounds(poly);
      ctx.save();

      tracePolyPath(ctx, poly);
      ctx.fillStyle = fillStyle;
      ctx.fill();

      ctx.save();
      tracePolyPath(ctx, poly);
      ctx.clip();

      const lightGrad = ctx.createLinearGradient(
        bounds.minX,
        bounds.minY,
        bounds.maxX,
        bounds.maxY
      );
      lightGrad.addColorStop(0, isSlate ? 'rgba(226, 232, 240, 0.24)' : 'rgba(255, 250, 240, 0.20)');
      lightGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
      lightGrad.addColorStop(1, 'rgba(15, 23, 42, 0.28)');
      ctx.fillStyle = lightGrad;
      ctx.fillRect(
        bounds.minX - 2,
        bounds.minY - 2,
        bounds.maxX - bounds.minX + 4,
        bounds.maxY - bounds.minY + 4
      );

      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255, 250, 240, 0.34)';
      ctx.lineWidth = 5;
      tracePolyPath(ctx, poly, 2, 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.lineWidth = 6;
      tracePolyPath(ctx, poly, -2, -2);
      ctx.stroke();

      ctx.restore();

      tracePolyPath(ctx, poly);
      ctx.strokeStyle = borderStroke;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.restore();
    }

    // 5. Circular mechanical center hub/axle at r.pivot
    const px = rotator.pivot.x;
    const py = rotator.pivot.y;
    ctx.save();

    // Hub drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.arc(px + 2, py + 3, 15, 0, Math.PI * 2);
    ctx.fill();

    // Outer dark steel housing ring
    const housingGrad = ctx.createLinearGradient(px - 15, py - 15, px + 15, py + 15);
    housingGrad.addColorStop(0, '#475569');
    housingGrad.addColorStop(0.5, '#1E293B');
    housingGrad.addColorStop(1, '#0F172A');
    ctx.fillStyle = housingGrad;
    ctx.beginPath();
    ctx.arc(px, py, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Inner steel collar with 6 micro rivets
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(px, py, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    for (let i = 0; i < 6; i++) {
      const a = rotator.angle + (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.arc(px + Math.cos(a) * 12.2, py + Math.sin(a) * 12.2, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Brass / amber center axle bolt
    const boltGrad = ctx.createRadialGradient(px - 1.5, py - 1.5, 1, px, py, 5.5);
    boltGrad.addColorStop(0, '#FEF08A');
    boltGrad.addColorStop(0.5, '#D97706');
    boltGrad.addColorStop(1, '#78350F');
    ctx.fillStyle = boltGrad;
    ctx.beginPath();
    ctx.arc(px, py, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#451A03';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.restore();
  }
}

function drawVictoryCrown(
  ctx: CanvasRenderingContext2D,
  centerY: number,
  alpha: number
): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(0, centerY);

  // Clean geometric 3-peak matte gold crown
  ctx.beginPath();
  ctx.moveTo(-9, 5);
  ctx.lineTo(-9.5, -4);
  ctx.lineTo(-4.5, -0.5);
  ctx.lineTo(0, -7.5);
  ctx.lineTo(4.5, -0.5);
  ctx.lineTo(9.5, -4);
  ctx.lineTo(9, 5);
  ctx.closePath();

  ctx.fillStyle = '#EAB308';
  ctx.fill();
  ctx.strokeStyle = '#713F12';
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Subtle matte highlight along base rim and center facet
  ctx.strokeStyle = '#FEF08A';
  ctx.lineWidth = 1.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-6.5, 2.8);
  ctx.lineTo(6.5, 2.8);
  ctx.moveTo(-2.2, -1.5);
  ctx.lineTo(0, -5.4);
  ctx.stroke();

  ctx.restore();
}

function traceTankHullPath(
  ctx: CanvasRenderingContext2D,
  hullW: number,
  hullH: number,
  hullStyle: TankHullStyle,
  dx = 0,
  dy = 0
): void {
  const hw = hullW / 2;
  const hh = hullH / 2;

  switch (hullStyle) {
    case 'heavy':
      drawRoundedRectPath(ctx, -hw - 1 + dx, -hh + 0.5 + dy, hullW + 2, hullH - 1, 3.5);
      return;
    case 'sleek': {
      ctx.beginPath();
      ctx.moveTo(-hw + dx, -hh + 6 + dy);
      ctx.lineTo(-hw + 4 + dx, -hh + 2.5 + dy);
      ctx.lineTo(hullW * 0.16 + dx, -hh + 3 + dy);
      ctx.lineTo(hw + 3.5 + dx, -4 + dy);
      ctx.lineTo(hw + 3.5 + dx, 4 + dy);
      ctx.lineTo(hullW * 0.16 + dx, hh - 3 + dy);
      ctx.lineTo(-hw + 4 + dx, hh - 2.5 + dy);
      ctx.lineTo(-hw + dx, hh - 6 + dy);
      ctx.closePath();
      return;
    }
    case 'compact': {
      const cw = hullW * 0.42;
      const ch = hh - 2;
      const cut = 5.5;
      ctx.beginPath();
      ctx.moveTo(-cw + cut + dx, -ch + dy);
      ctx.lineTo(cw - cut + dx, -ch + dy);
      ctx.lineTo(cw + dx, -ch + cut + dy);
      ctx.lineTo(cw + dx, ch - cut + dy);
      ctx.lineTo(cw - cut + dx, ch + dy);
      ctx.lineTo(-cw + cut + dx, ch + dy);
      ctx.lineTo(-cw + dx, ch - cut + dy);
      ctx.lineTo(-cw + dx, -ch + cut + dy);
      ctx.closePath();
      return;
    }
    case 'standard':
    default:
      drawRoundedRectPath(ctx, -hw + dx, -hh + 3 + dy, hullW, hullH - 6, 5);
  }
}

function traceHexagonPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const px = cx + Math.cos(a) * radius;
    const py = cy + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawTank(
  ctx: CanvasRenderingContext2D,
  tank: EntityState,
  player: PlayerInfo | undefined,
  isLocal: boolean,
  dtSec: number,
  victoryDance?: VictoryDanceVisual,
  emoteVisual?: ActiveTankEmoteVisual
): void {
  if (tank.hp === 0) return;

  const isVictoryWinner = Boolean(
    victoryDance && (tank.id === victoryDance.winnerId || tank.ownerId === victoryDance.winnerId)
  );
  const activeEmote = !isVictoryWinner ? emoteVisual : undefined;
  const r = tank.radius ?? TANK_CONFIG.radius;
  const hullW = tank.width ?? TANK_CONFIG.hullWidth;
  const hullH = tank.height ?? TANK_CONFIG.hullHeight;
  const color = tank.color ?? player?.color ?? '#DC2626';
  const rawCustom = tank.tankCustomization ?? player?.tankCustomization;
  const custom: TankCustomization = {
    hull: rawCustom?.hull ?? DEFAULT_TANK_CUSTOMIZATION.hull,
    turret: rawCustom?.turret ?? DEFAULT_TANK_CUSTOMIZATION.turret,
    pattern: rawCustom?.pattern ?? DEFAULT_TANK_CUSTOMIZATION.pattern,
    accent: rawCustom?.accent ?? DEFAULT_TANK_CUSTOMIZATION.accent,
  };
  const accentHex = custom.accent === 'match' ? null : TANK_ACCENT_HEX[custom.accent];
  const isMatchAccent = accentHex === null;
  const patternAccent = accentHex ?? 'rgba(255, 255, 255, 0.45)';
  const hatchStroke = accentHex ?? 'rgba(255, 255, 255, 0.28)';
  const collarFill = accentHex ?? color;

  const speed = Math.hypot(tank.vx, tank.vy);

  // Track caterpillar tread scrolling proportional to speed (plus victory dance / emote churn)
  const prevTread = tankTreadOffsets.get(tank.id) ?? 0;
  const extraTread =
    isVictoryWinner && victoryDance
      ? victoryDance.treadSpin * dtSec * 36
      : activeEmote
        ? activeEmote.treadSpin * dtSec * 36
        : 0;
  const nextTread = (prevTread + speed * dtSec * 36 + extraTread) % 7;
  tankTreadOffsets.set(tank.id, nextTread);

  // Track barrel recoil decay (140ms)
  let recoilSec = tankRecoilTimers.get(tank.id) ?? 0;
  if (recoilSec > 0) {
    recoilSec = Math.max(0, recoilSec - dtSec);
    tankRecoilTimers.set(tank.id, recoilSec);
  }
  const recoilOffset = (recoilSec / 0.14) * 5;

  // Track reload completion flash (220ms bright flash when hitting 100%)
  const reloadPct = tank.reloadPct ?? 1;
  const prevReload = tankPrevReloadMap.get(tank.id) ?? 1;
  if (prevReload < 1 && reloadPct >= 1) {
    tankReadyFlashTimers.set(tank.id, 0.22);
  }
  tankPrevReloadMap.set(tank.id, reloadPct);

  let flashSec = tankReadyFlashTimers.get(tank.id) ?? 0;
  if (flashSec > 0) {
    flashSec = Math.max(0, flashSec - dtSec);
    tankReadyFlashTimers.set(tank.id, flashSec);
  }

  ctx.save();
  ctx.translate(tank.x, tank.y);

  ctx.save();
  if (isVictoryWinner && victoryDance) {
    if (victoryDance.scale !== 1) {
      ctx.scale(victoryDance.scale, victoryDance.scale);
    }
    ctx.rotate(tank.angle);
  } else if (activeEmote) {
    if (activeEmote.yOffset !== 0) {
      ctx.translate(0, activeEmote.yOffset);
    }
    if (activeEmote.scale !== 1) {
      ctx.scale(activeEmote.scale, activeEmote.scale);
    }
    ctx.rotate(tank.angle + activeEmote.spinOffsetRad);
  } else {
    ctx.rotate(tank.angle);
  }

  // 1. Ground contact shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  drawRoundedRectPath(ctx, -hullW / 2 + 4, -hullH / 2 - 3 + 5, hullW, hullH + 6, 6);
  ctx.fill();

  // 2. Two wide dark charcoal caterpillar treads (#1F2937) with scrolling horizontal ribs
  const isCompact = custom.hull === 'compact';
  const isHeavy = custom.hull === 'heavy';
  const isSleek = custom.hull === 'sleek';
  const treadW = isCompact ? hullW + 5 : isHeavy ? hullW + 2 : isSleek ? hullW : hullW + 4;
  const treadH = isCompact
    ? Math.max(6.5, hullH * 0.27)
    : Math.max(5.5, hullH * 0.24);

  for (const sign of [-1, 1]) {
    const ty = sign * (hullH / 2 + (isCompact ? 1 : 0.5)) - treadH / 2;
    drawRoundedRectPath(ctx, -treadW / 2, ty, treadW, treadH, 2.5);
    ctx.fillStyle = '#1F2937';
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.rect(-treadW / 2 + 2, ty + 1, treadW - 4, treadH - 2);
    ctx.clip();
    ctx.strokeStyle = '#4B5563';
    ctx.lineWidth = 1.6;
    for (let tx = -treadW / 2 - 7 + nextTread; tx < treadW / 2 + 7; tx += 7) {
      ctx.beginPath();
      ctx.moveTo(tx, ty + 1);
      ctx.lineTo(tx, ty + treadH - 1);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3. Custom armored hull with clipped pattern pass & structural details
  traceTankHullPath(ctx, hullW, hullH, custom.hull);
  const hullGrad = ctx.createLinearGradient(0, -hullH / 2 + 1, 0, hullH / 2 - 1);
  hullGrad.addColorStop(0, color);
  hullGrad.addColorStop(0.5, color);
  hullGrad.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
  ctx.fillStyle = hullGrad;
  ctx.fill();

  // Pattern & sheen pass clipped cleanly inside hull path
  ctx.save();
  traceTankHullPath(ctx, hullW, hullH, custom.hull);
  ctx.clip();

  if (custom.pattern === 'solid') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    drawRoundedRectPath(ctx, -hullW / 2 + 3, -hullH / 2 + 5, hullW - 6, (hullH - 10) * 0.45, 3);
    ctx.fill();
  } else if (custom.pattern === 'stripes') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.fillRect(-hullW / 2 - 4, -hullH / 2, hullW + 8, hullH * 0.36);
    ctx.fillStyle = patternAccent;
    ctx.fillRect(-hullW / 2 - 4, -4.8, hullW + 10, 3);
    ctx.fillRect(-hullW / 2 - 4, 1.8, hullW + 10, 3);
  } else if (custom.pattern === 'camo') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
    ctx.beginPath();
    ctx.moveTo(-hullW * 0.52, -hullH * 0.52);
    ctx.lineTo(-hullW * 0.05, -hullH * 0.52);
    ctx.lineTo(-hullW * 0.14, -hullH * 0.05);
    ctx.lineTo(-hullW * 0.44, -hullH * 0.1);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(hullW * 0.05, hullH * 0.06);
    ctx.lineTo(hullW * 0.48, -hullH * 0.06);
    ctx.lineTo(hullW * 0.55, hullH * 0.52);
    ctx.lineTo(hullW * 0.12, hullH * 0.52);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.globalAlpha = isMatchAccent ? 1 : 0.72;
    ctx.fillStyle = patternAccent;
    ctx.beginPath();
    ctx.moveTo(-hullW * 0.32, hullH * 0.12);
    ctx.lineTo(hullW * 0.02, hullH * 0.02);
    ctx.lineTo(-hullW * 0.08, hullH * 0.52);
    ctx.lineTo(-hullW * 0.46, hullH * 0.52);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(hullW * 0.08, -hullH * 0.52);
    ctx.lineTo(hullW * 0.52, -hullH * 0.42);
    ctx.lineTo(hullW * 0.36, -hullH * 0.02);
    ctx.lineTo(0, -hullH * 0.14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (custom.pattern === 'chevron') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(-hullW / 2 - 4, -hullH / 2, hullW + 8, hullH * 0.36);

    ctx.strokeStyle = patternAccent;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const cxOff of [hullW * 0.08, hullW * 0.25]) {
      ctx.beginPath();
      ctx.moveTo(cxOff - 5.5, -6.5);
      ctx.lineTo(cxOff + 1.5, 0);
      ctx.lineTo(cxOff - 5.5, 6.5);
      ctx.stroke();
    }
  }

  if (isHeavy) {
    // Armored side skirt plates
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fillRect(-hullW / 2 - 2, -hullH / 2, hullW + 4, 3.6);
    ctx.fillRect(-hullW / 2 - 2, hullH / 2 - 3.6, hullW + 4, 3.6);
  }
  ctx.restore();

  // Hull outer stroke
  traceTankHullPath(ctx, hullW, hullH, custom.hull);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.stroke();

  if (custom.hull === 'standard') {
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.lineWidth = 1.2;
    drawRoundedRectPath(ctx, -hullW / 2 + 4, -hullH / 2 + 7, hullW - 8, hullH - 14, 3);
    ctx.stroke();

    // Corner rivet dots
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    const rx = hullW / 2 - Math.max(5, hullW * 0.15);
    const ry = hullH / 2 - Math.max(6.5, hullH * 0.27);
    for (const [cx, cy] of [
      [-rx, -ry],
      [rx, -ry],
      [rx, ry],
      [-rx, ry],
    ]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (isHeavy) {
    // Bold front bumper plate + 4 corner bolts
    drawRoundedRectPath(ctx, hullW / 2 - 2.2, -hullH / 2 + 3.5, 3.6, hullH - 7, 1.2);
    ctx.fillStyle = '#3F3F46';
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    for (const [bx, by] of [
      [-hullW / 2 + 3.5, -hullH / 2 + 5],
      [hullW / 2 - 5, -hullH / 2 + 5],
      [hullW / 2 - 5, hullH / 2 - 5],
      [-hullW / 2 + 3.5, hullH / 2 - 5],
    ]) {
      ctx.beginPath();
      ctx.arc(bx, by, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (isSleek) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-hullW * 0.34, -hullH * 0.27);
    ctx.lineTo(hullW * 0.22, -hullH * 0.22);
    ctx.moveTo(-hullW * 0.34, hullH * 0.27);
    ctx.lineTo(hullW * 0.22, hullH * 0.22);
    ctx.stroke();
  }

  // 4. Barrel & Turret variations (with recoil kickback!)
  const barrelStartX = 2 - recoilOffset;

  if (custom.turret === 'twin') {
    const barrelLen = r * 1.38;
    const barrelH = Math.max(3.6, r * 0.23);
    const offsetY = r * 0.24;

    // Twin barrel shadows & barrels
    for (const yOff of [-offsetY, offsetY]) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      drawRoundedRectPath(ctx, barrelStartX + 2, yOff - barrelH / 2 + 2.5, barrelLen, barrelH, 1.6);
      ctx.fill();

      drawRoundedRectPath(ctx, barrelStartX, yOff - barrelH / 2, barrelLen, barrelH, 1.6);
      ctx.fillStyle = '#4B5563';
      ctx.fill();
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Collar accent band
      drawRoundedRectPath(ctx, barrelStartX + r * 0.42, yOff - barrelH * 0.65, 3.6, barrelH * 1.3, 1);
      ctx.fillStyle = collarFill;
      ctx.fill();
      ctx.stroke();

      // Twin muzzle tips
      drawRoundedRectPath(
        ctx,
        barrelStartX + barrelLen - barrelH * 0.72,
        yOff - barrelH * 0.72,
        barrelH * 0.95,
        barrelH * 1.44,
        1.2
      );
      ctx.fillStyle = '#374151';
      ctx.fill();
      ctx.stroke();
    }

    // Broad rounded-box turret
    const tw = r * 1.16;
    const th = r * 1.18;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    drawRoundedRectPath(ctx, -tw / 2 + 2, -th / 2 + 3, tw, th, 5);
    ctx.fill();

    drawRoundedRectPath(ctx, -tw / 2, -th / 2, tw, th, 5);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    drawRoundedRectPath(ctx, -tw / 2 + 2.5, -th / 2 + 2, tw - 5, th * 0.28, 2);
    ctx.fill();

    for (const hy of [-th * 0.2, th * 0.2]) {
      ctx.beginPath();
      ctx.arc(-1, hy, r * 0.17, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
      ctx.fill();
      ctx.strokeStyle = hatchStroke;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  } else if (custom.turret === 'sniper') {
    const barrelLen = r * 1.64;
    const barrelH = Math.max(3.6, r * 0.25);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    drawRoundedRectPath(ctx, barrelStartX + 2, -barrelH / 2 + 3, barrelLen, barrelH, 1.5);
    ctx.fill();

    drawRoundedRectPath(ctx, barrelStartX, -barrelH / 2, barrelLen, barrelH, 1.5);
    ctx.fillStyle = '#4B5563';
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Barrel collar accent band
    drawRoundedRectPath(ctx, barrelStartX + r * 0.44, -barrelH * 0.72, 4.2, barrelH * 1.44, 1.2);
    ctx.fillStyle = collarFill;
    ctx.fill();
    ctx.stroke();

    // Slotted muzzle brake
    const mbX = barrelStartX + barrelLen - barrelH * 0.85;
    const mbW = barrelH * 1.35;
    const mbH = barrelH * 1.56;
    drawRoundedRectPath(ctx, mbX, -mbH / 2, mbW, mbH, 1.3);
    ctx.fillStyle = '#374151';
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(mbX + mbW * 0.36, -mbH * 0.34);
    ctx.lineTo(mbX + mbW * 0.36, mbH * 0.34);
    ctx.moveTo(mbX + mbW * 0.68, -mbH * 0.34);
    ctx.lineTo(mbX + mbW * 0.68, mbH * 0.34);
    ctx.stroke();

    // Compact round turret + side optic scope
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.arc(2, 3, r * 0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Side optical scope
    drawRoundedRectPath(ctx, -r * 0.24, -r * 0.58, r * 0.56, 3.8, 1.2);
    ctx.fillStyle = '#1F2937';
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = accentHex ?? '#38BDF8';
    ctx.beginPath();
    ctx.arc(r * 0.22, -r * 0.58 + 1.9, 1.15, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(-1, 0, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.fill();
    ctx.strokeStyle = hatchStroke;
    ctx.lineWidth = 1.1;
    ctx.stroke();
  } else if (custom.turret === 'hex') {
    const barrelLen = r * 1.42;
    const barrelH = Math.max(4.4, r * 0.32);
    const shroudLen = r * 1.02;

    // Inner barrel tip
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    drawRoundedRectPath(ctx, barrelStartX + 2, -barrelH * 0.42 + 3, barrelLen, barrelH * 0.84, 1.5);
    ctx.fill();

    drawRoundedRectPath(ctx, barrelStartX, -barrelH * 0.42, barrelLen, barrelH * 0.84, 1.5);
    ctx.fillStyle = '#374151';
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Tapered armored barrel shroud
    ctx.beginPath();
    ctx.moveTo(barrelStartX, -barrelH * 0.72);
    ctx.lineTo(barrelStartX + shroudLen, -barrelH * 0.48);
    ctx.lineTo(barrelStartX + shroudLen, barrelH * 0.48);
    ctx.lineTo(barrelStartX, barrelH * 0.72);
    ctx.closePath();
    ctx.fillStyle = '#4B5563';
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.4;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Collar accent strip on shroud
    ctx.fillStyle = collarFill;
    ctx.fillRect(barrelStartX + r * 0.42, -barrelH * 0.5, 3.2, barrelH);

    // Hexagonal stealth turret
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    traceHexagonPath(ctx, 2, 3, r * 0.6);
    ctx.fill();

    traceHexagonPath(ctx, 0, 0, r * 0.6);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-r * 0.28, -r * 0.46);
    ctx.lineTo(r * 0.28, -r * 0.46);
    ctx.stroke();

    traceHexagonPath(ctx, -1, 0, r * 0.26);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.fill();
    ctx.strokeStyle = hatchStroke;
    ctx.lineWidth = 1.1;
    ctx.stroke();
  } else {
    // 'classic' barrel + dome turret
    const barrelLen = r * 1.42;
    const barrelH = Math.max(4.5, r * 0.34);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    drawRoundedRectPath(ctx, barrelStartX + 2, -barrelH / 2 + 3, barrelLen, barrelH, 2);
    ctx.fill();

    drawRoundedRectPath(ctx, barrelStartX, -barrelH / 2, barrelLen, barrelH, 2);
    ctx.fillStyle = '#4B5563';
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Barrel collar accent strip
    drawRoundedRectPath(ctx, barrelStartX + r * 0.42, -barrelH * 0.66, 4, barrelH * 1.32, 1.2);
    ctx.fillStyle = collarFill;
    ctx.fill();
    ctx.stroke();

    // Muzzle brake
    drawRoundedRectPath(
      ctx,
      barrelStartX + barrelLen - barrelH * 0.78,
      -barrelH * 0.72,
      barrelH,
      barrelH * 1.44,
      1.5
    );
    ctx.fillStyle = '#374151';
    ctx.fill();
    ctx.stroke();

    // Circular raised turret dome with top hatch ring & specular crescent
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.arc(2, 3, r * 0.56, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Specular highlight crescent
    ctx.beginPath();
    ctx.arc(-1.5, -1.5, r * 0.42, -Math.PI * 0.85, Math.PI * 0.15);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Top hatch ring
    ctx.beginPath();
    ctx.arc(-1, 0, r * 0.26, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fill();
    ctx.strokeStyle = hatchStroke;
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  ctx.restore();

  // 6. Diegetic Reload Indicator (radial turret arc + slim bar beneath tank)
  if (reloadPct < 1 || flashSec > 0) {
    const isFlash = flashSec > 0 && reloadPct >= 1;
    const pct = isFlash ? 1 : Math.max(0, Math.min(1, reloadPct));

    // Radial arc around turret dome
    ctx.save();
    ctx.strokeStyle = isFlash
      ? `rgba(74, 222, 128, ${Math.min(1, flashSec / 0.22)})`
      : 'rgba(251, 191, 36, 0.92)';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
    ctx.stroke();
    ctx.restore();

    // Crisp slim progress bar directly beneath the tank
    const barW = Math.round(hullW * 0.82);
    const barH = 4;
    const barY = r + 5;
    ctx.save();
    drawRoundedRectPath(ctx, -barW / 2, barY, barW, barH, 2.5);
    ctx.fillStyle = 'rgba(15, 15, 18, 0.78)';
    ctx.fill();

    const fillW = Math.max(0, (barW - 2) * pct);
    if (fillW > 0.5) {
      drawRoundedRectPath(ctx, -barW / 2 + 1, barY + 1, fillW, barH - 2, 1.5);
      ctx.fillStyle = isFlash ? '#4ADE80' : '#FBBF24';
      ctx.fill();
    }
    ctx.restore();
  }

  if (isVictoryWinner && victoryDance && victoryDance.crownAlpha > 0.01) {
    drawVictoryCrown(ctx, -(r + 16) + victoryDance.crownBobY, victoryDance.crownAlpha);
  }

  ctx.restore();

  if (player?.name) {
    const crownLift = isVictoryWinner && victoryDance ? victoryDance.crownAlpha * 20 : 0;
    drawNameTag(ctx, player.name, tank.x, tank.y - r - 15 - crownLift, isLocal, color);
  }
}

function drawBullet(ctx: CanvasRenderingContext2D, bullet: EntityState): void {
  const r = bullet.radius ?? TANK_CONFIG.bulletRadius;
  const angle =
    Math.hypot(bullet.vx, bullet.vy) > 0.1
      ? Math.atan2(bullet.vy, bullet.vx)
      : bullet.angle;
  const kind = bullet.bulletKind ?? 'normal';
  const remaining = bullet.rangePctRemaining;
  const fizzling = remaining !== undefined && remaining < 0.16;
  const flicker = fizzling ? 0.35 + 0.65 * Math.abs(Math.sin(performance.now() / 35)) : 1;

  const isSniper = kind === 'sniper';
  const isRicochet = kind === 'ricochet';
  const tailLen = isSniper ? r * 8.5 : isRicochet ? r * 6.0 : r * 4.5;
  const tailMidColor = isSniper
    ? 'rgba(239, 68, 68, 0.82)'
    : isRicochet
      ? 'rgba(34, 211, 238, 0.78)'
      : 'rgba(251, 146, 60, 0.72)';
  const tailEndColor = isSniper
    ? 'rgba(239, 68, 68, 0)'
    : isRicochet
      ? 'rgba(34, 211, 238, 0)'
      : 'rgba(251, 146, 60, 0)';
  const glowMidColor = isSniper ? '#F87171' : isRicochet ? '#22D3EE' : '#FB923C';
  const glowOuterColor = isSniper
    ? 'rgba(239, 68, 68, 0)'
    : isRicochet
      ? 'rgba(6, 182, 212, 0)'
      : 'rgba(249, 115, 22, 0)';
  const coreFill = isSniper ? '#FEF2F2' : isRicochet ? '#ECFEFF' : '#FFEDD5';
  const coreStroke = isSniper ? '#DC2626' : isRicochet ? '#0284C7' : '#C2410C';

  // Faint ricochet line if trail has bounce vertices
  ctx.save();
  if (fizzling) {
    ctx.globalAlpha = flicker;
  }
  if (bullet.trail && bullet.trail.length > 1) {
    ctx.strokeStyle = isRicochet
      ? 'rgba(103, 232, 249, 0.34)'
      : isSniper
        ? 'rgba(252, 165, 165, 0.34)'
        : 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = isSniper ? 2.6 : 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(bullet.trail[0].x, bullet.trail[0].y);
    for (let i = 1; i < bullet.trail.length; i++) {
      ctx.lineTo(bullet.trail[i].x, bullet.trail[i].y);
    }
    ctx.lineTo(bullet.x, bullet.y);
    ctx.stroke();
  }

  ctx.translate(bullet.x, bullet.y);
  ctx.rotate(angle);

  // Tapered motion trail
  const tailGrad = ctx.createLinearGradient(-tailLen, 0, 0, 0);
  tailGrad.addColorStop(0, tailEndColor);
  tailGrad.addColorStop(0.7, tailMidColor);
  tailGrad.addColorStop(1, 'rgba(255, 255, 255, 0.95)');
  ctx.fillStyle = tailGrad;
  ctx.beginPath();
  ctx.moveTo(-tailLen, 0);
  ctx.lineTo(0, -r * (isSniper ? 0.72 : 0.85));
  ctx.lineTo(0, r * (isSniper ? 0.72 : 0.85));
  ctx.closePath();
  ctx.fill();

  // Glowing shell aura
  const glowR = r * (isSniper ? 2.8 : 2.2);
  const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, glowR);
  glow.addColorStop(0, '#FFFFFF');
  glow.addColorStop(0.4, glowMidColor);
  glow.addColorStop(1, glowOuterColor);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, glowR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = coreFill;
  ctx.strokeStyle = coreStroke;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (isSniper) {
    ctx.ellipse(0, 0, r * 1.45, r * 0.78, 0, 0, Math.PI * 2);
  } else {
    ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();

  if (fizzling) {
    ctx.fillStyle = glowMidColor;
    for (let spark = 0; spark < 3; spark++) {
      const dist = 7 + spark * 5;
      ctx.globalAlpha = flicker * (1 - spark * 0.25);
      ctx.beginPath();
      ctx.arc(-dist, (spark - 1) * 1.4, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

// ============================================================================
// MODULE 2.2: TABLET SOCCER VISUALS (GLOSSY STADIUM PITCH + GOAL PULSE)
// ============================================================================

function drawSoccerGoalsOverlay(
  ctx: CanvasRenderingContext2D,
  goalFlashIntensity: number,
  goalSize: SoccerGoalSize = 'big'
): void {
  const mx = SOCCER_CONFIG.pitchMarginX;
  const goalDepth = SOCCER_CONFIG.goalDepth;
  const goalH = SOCCER_GOAL_HEIGHTS[goalSize] ?? SOCCER_CONFIG.goalHeight;
  const goalTop = ARENA_HEIGHT / 2 - goalH / 2;

  drawSingleGoalNet(ctx, mx - goalDepth, goalTop, goalDepth, goalH, '#DC2626', true, goalFlashIntensity);
  drawSingleGoalNet(
    ctx,
    ARENA_WIDTH - mx,
    goalTop,
    goalDepth,
    goalH,
    '#2563EB',
    false,
    goalFlashIntensity
  );
}

function drawSingleGoalNet(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  teamColor: string,
  isLeft: boolean,
  flash: number
): void {
  ctx.save();

  // Net background tint that pulses bright white on 'goal'
  ctx.fillStyle =
    flash > 0.01
      ? `rgba(255, 255, 255, ${(0.18 + flash * 0.55).toFixed(2)})`
      : 'rgba(15, 23, 42, 0.22)';
  ctx.fillRect(x, y, w, h);

  // Translucent white diamond-mesh goal net
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle =
    flash > 0.01
      ? `rgba(255, 255, 255, ${(0.55 + flash * 0.45).toFixed(2)})`
      : 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 1.25;
  for (let offset = -h; offset < w + h; offset += 11) {
    ctx.beginPath();
    ctx.moveTo(x + offset, y);
    ctx.lineTo(x + offset + h, y + h);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x + offset + h, y);
    ctx.lineTo(x + offset, y + h);
    ctx.stroke();
  }
  ctx.restore();

  // Goal frame bar
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 4.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (isLeft) {
    ctx.moveTo(x + w, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x + w, y + h);
  } else {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
  }
  ctx.stroke();

  // Metallic white goalposts
  const postX = isLeft ? x + w : x;
  for (const py of [y, y + h]) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.arc(postX + 2, py + 2.5, 6.5, 0, Math.PI * 2);
    ctx.fill();

    const postGrad = ctx.createRadialGradient(postX - 2, py - 2, 1, postX, py, 6.5);
    postGrad.addColorStop(0, '#FFFFFF');
    postGrad.addColorStop(1, '#CBD5E1');
    ctx.fillStyle = postGrad;
    ctx.beginPath();
    ctx.arc(postX, py, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  ctx.restore();
}

function drawCornerBumper(ctx: CanvasRenderingContext2D, wall: EntityState): void {
  if (!wall.id.startsWith('corner_') && Math.abs(wall.angle) < 0.01) return;

  const w = wall.width ?? 64;
  const h = wall.height ?? 16;

  ctx.save();
  ctx.translate(wall.x, wall.y);
  ctx.rotate(wall.angle);

  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  drawRoundedRectPath(ctx, -w / 2 + 2, -h / 2 + 4, w, h, 4);
  ctx.fill();

  drawRoundedRectPath(ctx, -w / 2, -h / 2, w, h, 4);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();
}

function drawSoccerAimGuide(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  aimAngle: number,
  aimPower: number,
  teamColor: string,
  isRedTeam: boolean
): void {
  const clampedPower = Math.max(0, Math.min(1, aimPower));
  const arrowLen = r + 32 + clampedPower * 120;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(aimAngle);

  const startX = r * 0.45;
  const shaftEnd = arrowLen - 18;
  ctx.beginPath();
  ctx.moveTo(startX, -6);
  ctx.lineTo(shaftEnd, -4);
  ctx.lineTo(shaftEnd, -12);
  ctx.lineTo(arrowLen, 0);
  ctx.lineTo(shaftEnd, 12);
  ctx.lineTo(shaftEnd, 4);
  ctx.lineTo(startX, 6);
  ctx.closePath();

  ctx.fillStyle = isRedTeam
    ? `rgba(220, 38, 38, ${(0.38 + clampedPower * 0.35).toFixed(2)})`
    : `rgba(37, 99, 235, ${(0.38 + clampedPower * 0.35).toFixed(2)})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Pulled-back kicker figure behind disc
  const figX = -(r + 11 + clampedPower * 11);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(figX + 2, 3, 9, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#F8FAFC';
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  for (const armY of [-9, 9]) {
    ctx.beginPath();
    ctx.moveTo(figX + 1, armY);
    ctx.lineTo(figX + 11, armY * 0.72);
    ctx.stroke();
  }

  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(figX, 0, 7, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(figX + 2, 0, 4.2, -0.9, 0.9);
  ctx.stroke();

  ctx.fillStyle = '#F5C2B0';
  ctx.beginPath();
  ctx.arc(figX, 0, 5.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawSoccerPlayer(
  ctx: CanvasRenderingContext2D,
  entity: EntityState,
  player: PlayerInfo | undefined,
  isLocal: boolean,
  localSoccerAim?: SoccerAimPreview | null
): void {
  const r = entity.radius ?? SOCCER_CONFIG.playerRadius;
  const team: 0 | 1 =
    entity.team !== undefined
      ? entity.team
      : player?.team !== undefined
        ? player.team
        : entity.x < ARENA_WIDTH / 2
          ? 0
          : 1;
  const teamColor = team === 0 ? '#DC2626' : '#2563EB';

  const useLocalAim = Boolean(isLocal && localSoccerAim?.active);
  const aimPower = useLocalAim
    ? (localSoccerAim?.power ?? 0)
    : (entity.aimPower ?? 0);
  const aimAngle = useLocalAim
    ? (localSoccerAim?.angle ?? entity.angle)
    : (entity.aimAngle ?? entity.angle);

  if (aimPower > 0.04 && aimAngle !== undefined) {
    drawSoccerAimGuide(ctx, entity.x, entity.y, r, aimAngle, aimPower, teamColor, team === 0);
  }

  ctx.save();
  ctx.translate(entity.x, entity.y);

  // Soft drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.beginPath();
  ctx.arc(3, 5, r, 0, Math.PI * 2);
  ctx.fill();

  // Glossy beveled circular puck
  const puckGrad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 2, 0, 0, r);
  puckGrad.addColorStop(0, team === 0 ? '#F87171' : '#60A5FA');
  puckGrad.addColorStop(0.55, teamColor);
  puckGrad.addColorStop(1, team === 0 ? '#7F1D1D' : '#1E3A8A');

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = puckGrad;
  ctx.fill();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Crisp white jersey stripe ring
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.86)';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Specular highlight
  ctx.beginPath();
  ctx.ellipse(-r * 0.25, -r * 0.28, r * 0.34, r * 0.2, -0.5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.30)';
  ctx.fill();

  // Clean translucent directional arrow pointing along movement vector
  const speed = Math.hypot(entity.vx, entity.vy);
  const moveAngle = speed > 0.2 ? Math.atan2(entity.vy, entity.vx) : entity.angle;
  ctx.save();
  ctx.rotate(moveAngle);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.beginPath();
  ctx.moveTo(r + 9, 0);
  ctx.lineTo(r - 2, -6);
  ctx.lineTo(r + 0.5, 0);
  ctx.lineTo(r - 2, 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.restore();

  if (player?.name) {
    drawNameTag(ctx, player.name, entity.x, entity.y - r - 15, isLocal, teamColor);
  }
}

function drawPentagon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    const x = cx + Math.cos(a) * radius;
    const y = cy + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawSoccerBall(
  ctx: CanvasRenderingContext2D,
  ball: EntityState,
  dtSec: number
): void {
  const r = ball.radius ?? SOCCER_CONFIG.ballRadius;
  const speed = Math.hypot(ball.vx, ball.vy);
  soccerBallSpinAngle += speed * dtSec * 3.8;

  ctx.save();
  ctx.translate(ball.x, ball.y);

  // Soft drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
  ctx.beginPath();
  ctx.arc(3, 5, r * 0.98, 0, Math.PI * 2);
  ctx.fill();

  // White sphere base
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.clip();

  // Rotating black pentagon patches based on ball velocity
  ctx.save();
  ctx.rotate(soccerBallSpinAngle);
  ctx.fillStyle = '#18181B';
  ctx.strokeStyle = '#3F3F46';
  ctx.lineWidth = 1.2;

  drawPentagon(ctx, 0, 0, r * 0.4);
  ctx.fill();

  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.36, Math.sin(a) * r * 0.36);
    ctx.lineTo(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72);
    ctx.stroke();

    drawPentagon(ctx, Math.cos(a) * r * 0.94, Math.sin(a) * r * 0.94, r * 0.34);
    ctx.fill();
  }
  ctx.restore();

  // Subtle 3D radial shading
  const shade = ctx.createRadialGradient(-r * 0.32, -r * 0.32, r * 0.12, 0, 0, r);
  shade.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
  shade.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
  shade.addColorStop(1, 'rgba(15, 23, 42, 0.38)');
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  ctx.strokeStyle = '#18181B';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

// ============================================================================
// MODULE 2.3: CAR RACE VISUALS (STEERING FRONT WHEELS + BOOST FLAMES)
// ============================================================================

function computeCarLabelYOffsets(cars: EntityState[]): Map<string, number> {
  const offsets = new Map<string, number>();
  if (cars.length <= 1) return offsets;

  const sorted = [...cars].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
  const placed: Array<{ x: number; y: number; labelY: number }> = [];

  for (const car of sorted) {
    const w = car.width ?? RACE_CONFIG.carWidth;
    const h = car.height ?? RACE_CONFIG.carHeight;
    const baseLabelY = car.y - Math.max(w, h) * 0.65 - 8;
    let offset = 0;

    // Stagger upward whenever another nearby car (<= 52px) has a colliding nameplate
    let adjusted = true;
    while (adjusted) {
      adjusted = false;
      const candidateY = baseLabelY + offset;
      for (const other of placed) {
        if (Math.hypot(car.x - other.x, car.y - other.y) <= 52 && Math.abs(candidateY - other.labelY) < 19) {
          offset -= 18;
          adjusted = true;
          break;
        }
      }
    }

    offsets.set(car.id, offset);
    placed.push({ x: car.x, y: car.y, labelY: baseLabelY + offset });
  }

  return offsets;
}

function drawRaceCar(
  ctx: CanvasRenderingContext2D,
  car: EntityState,
  player: PlayerInfo | undefined,
  isLocal: boolean,
  dtSec: number,
  nowMs: number,
  totalLaps: number,
  labelYOffset = 0
): void {
  const w = car.width ?? RACE_CONFIG.carWidth;
  const h = car.height ?? RACE_CONFIG.carHeight;
  const color = car.color ?? player?.color ?? '#DC2626';

  const prevAngle = carPrevAngles.get(car.id) ?? car.angle;
  carPrevAngles.set(car.id, car.angle);
  const angleDelta = Math.atan2(Math.sin(car.angle - prevAngle), Math.cos(car.angle - prevAngle));
  const wheelSteer = Math.max(-0.42, Math.min(0.42, (angleDelta / Math.max(0.008, dtSec)) * 0.08));

  const prevBoost = carPrevBoostMap.get(car.id);
  const currBoost = car.boostPct;
  if (currBoost !== undefined) {
    carPrevBoostMap.set(car.id, currBoost);
  }

  // Smooth 60 FPS flame decay timer so 30 Hz boostPct updates never flicker
  let flameTimer = Math.max(0, (carBoostFlameTimers.get(car.id) ?? 0) - dtSec);
  if (prevBoost !== undefined && currBoost !== undefined) {
    if (prevBoost - currBoost > 0.01) {
      flameTimer = 0.18;
    } else if (currBoost >= 99 && prevBoost < 90) {
      flameTimer = 0;
    } else if (currBoost > prevBoost + 0.5) {
      flameTimer = Math.min(flameTimer, 0.05);
    }
  }
  carBoostFlameTimers.set(car.id, flameTimer);
  const isBoosting = flameTimer > 0;

  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);

  // Drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  drawRoundedRectPath(ctx, -w / 2 + 3, -h / 2 + 4, w, h, 5);
  ctx.fill();

  // Blue/orange twin exhaust flames when boosting
  if (isBoosting) {
    const flicker = 0.8 + 0.4 * Math.sin(nowMs * 0.09);
    const flameLen = (13 + Math.random() * 7) * flicker;
    for (const fy of [-h * 0.24, h * 0.24]) {
      const grad = ctx.createLinearGradient(-w / 2, fy, -w / 2 - flameLen, fy);
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.35, '#38BDF8');
      grad.addColorStop(0.75, '#FB923C');
      grad.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 1, fy - 3);
      ctx.lineTo(-w / 2 - flameLen, fy);
      ctx.lineTo(-w / 2 + 1, fy + 3);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Four black rubber wheels (front wheels visibly turn slightly with steering)
  const tireW = 8.5;
  const tireH = 4;
  ctx.fillStyle = '#111827';
  // Rear tires
  for (const ty of [-h / 2 - 1.5, h / 2 - tireH + 1.5]) {
    drawRoundedRectPath(ctx, -w * 0.34, ty, tireW, tireH, 1.5);
    ctx.fill();
  }
  // Front tires (steered)
  for (const ty of [-h / 2 + 0.5, h / 2 - 0.5]) {
    ctx.save();
    ctx.translate(w * 0.25, ty);
    ctx.rotate(wheelSteer);
    drawRoundedRectPath(ctx, -tireW / 2, -tireH / 2, tireW, tireH, 1.5);
    ctx.fill();
    ctx.restore();
  }

  // Aerodynamic metallic car body gradient
  drawRoundedRectPath(ctx, -w / 2, -h / 2, w, h, 6);
  const bodyGrad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  bodyGrad.addColorStop(0, color);
  bodyGrad.addColorStop(0.5, color);
  bodyGrad.addColorStop(1, 'rgba(0, 0, 0, 0.3)');
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Twin racing stripes down the hood
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.fillRect(-w / 2 + 3, -3.2, w - 6, 1.8);
  ctx.fillRect(-w / 2 + 3, 1.4, w - 6, 1.8);

  // Dark tinted wrap-around windshield with white glass glare stripe
  drawRoundedRectPath(ctx, -w * 0.16, -h * 0.34, w * 0.4, h * 0.68, 3);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.fillRect(w * 0.06, -h * 0.26, 3.5, h * 0.52);

  // Rear spoiler
  drawRoundedRectPath(ctx, -w / 2 - 1, -h * 0.46, 4.5, h * 0.92, 1.5);
  ctx.fillStyle = '#1E293B';
  ctx.fill();

  // Glowing yellow headlights
  ctx.fillStyle = '#FEF08A';
  for (const hy of [-h * 0.28, h * 0.28]) {
    ctx.beginPath();
    ctx.ellipse(w / 2 - 2, hy, 2.2, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  const maxLaps = Math.max(1, totalLaps);
  const lapNum = Math.min(maxLaps, Math.max(1, car.lap ?? 1));
  const label = player?.name ? `${player.name} · L${lapNum}` : `L${lapNum}`;
  drawNameTag(
    ctx,
    label,
    car.x,
    car.y - Math.max(w, h) * 0.65 - 8 + labelYOffset,
    isLocal,
    color
  );
}

// ============================================================================
// MAIN ARENA ENTRYPOINT
// ============================================================================

export function drawArena(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
  localPlayerId: string | null,
  players: PlayerInfo[],
  particles: ParticleSystem,
  dtSec: number,
  localSoccerAim?: SoccerAimPreview | null,
  skidMarks?: SkidMarkSystem,
  goalFlashIntensity = 0,
  victoryDance?: VictoryDanceVisual,
  tankEmotes?: ReadonlyMap<string, ActiveTankEmoteVisual>
): void {
  const nowMs = performance.now();
  const atlas = getAtlas(ctx);

  if (snapshot.mode === 'royale') {
    ctx.save();
    drawRoyale(
      ctx,
      snapshot,
      localPlayerId,
      players,
      atlas,
      {
        drawTank: (entity, player) => {
          const ownerId = entity.ownerId ?? entity.id;
          const emote = tankEmotes?.get(ownerId) ?? tankEmotes?.get(entity.id);
          drawTank(
            ctx,
            entity,
            player,
            ownerId === localPlayerId,
            dtSec,
            victoryDance,
            emote
          );
        },
        drawBullet: (bullet) => drawBullet(ctx, bullet),
        drawRotators: (rotators, theme) => drawRotators(ctx, rotators, atlas, theme),
        drawShortcutGates: (gates, now) => drawShortcutGates(ctx, gates, now),
        drawVictoryCrown: (centerY, alpha) => drawVictoryCrown(ctx, centerY, alpha),
        drawScorches: skidMarks ? () => skidMarks.drawRoyaleScorches(ctx) : undefined,
        updateAndDrawParticles: (dt) => particles.updateAndDraw(ctx, dt),
      },
      dtSec
    );
    ctx.restore();
    return;
  }

  const tankMapId = (snapshot.mapId as TankMapId | undefined) ?? 'rocks';
  const tankTheme: TankMapTheme | undefined =
    snapshot.mode === 'tank'
      ? (snapshot.tankMapState?.theme ?? TANK_MAPS[tankMapId]?.theme ?? 'desert')
      : undefined;

  ctx.save();

  // 0. Seamless world-space perimeter bleed filling full-viewport edges
  atlas.drawBackdropBleed(ctx, snapshot.mode, ctx.canvas.width, ctx.canvas.height, tankTheme);

  // 1. Cached textured floor from TextureAtlas
  const soccerGoalSize: SoccerGoalSize = snapshot.soccerGoalSize ?? 'big';
  if (snapshot.mode === 'tank') {
    const floor = atlas.getTankFloorCanvas(tankMapId);
    if (floor) ctx.drawImage(floor, 0, 0);
  } else if (snapshot.mode === 'soccer') {
    const floor = atlas.getSoccerFloorCanvas(soccerGoalSize);
    if (floor) ctx.drawImage(floor, 0, 0);
  } else {
    const raceTrackId = (snapshot.mapId as RaceTrackId | undefined) ?? 'speedway';
    const floor = atlas.getRaceFloorCanvas(raceTrackId);
    if (floor) ctx.drawImage(floor, 0, 0);
  }

  // 2. Partition entities
  const walls: EntityState[] = [];
  const actors: EntityState[] = [];
  const projectiles: EntityState[] = [];

  for (const entity of snapshot.entities) {
    if (entity.kind === 'wall') {
      walls.push(entity);
    } else if (entity.kind === 'bullet' || entity.kind === 'ball') {
      projectiles.push(entity);
    } else if (entity.kind !== 'particle') {
      actors.push(entity);
    }
  }

  // 3. Persistent scorch craters & drifting tire marks on ground layer
  if (skidMarks) {
    if (snapshot.mode === 'race' && snapshot.phase === 'playing') {
      skidMarks.recordCars(actors, particles);
    }
    skidMarks.draw(ctx);
  }

  // 3.5. Dynamic Tank shortcut gates (before tanks & bullets so tanks drive over open pads)
  if (snapshot.mode === 'tank' && snapshot.tankMapState && snapshot.tankMapState.gates.length > 0) {
    drawShortcutGates(ctx, snapshot.tankMapState.gates, nowMs);
  }

  // 4. Walls / bumpers (Tank visualObstacles are baked once into TextureAtlas.getTankFloorCanvas)
  if (snapshot.mode === 'tank') {
    const visualObstacles = TANK_MAPS[tankMapId]?.visualObstacles;
    if (!visualObstacles || visualObstacles.length === 0) {
      for (const wall of walls) {
        drawBeveledWall(ctx, wall, atlas);
      }
    }
    if (snapshot.tankMapState && snapshot.tankMapState.rotators.length > 0) {
      drawRotators(ctx, snapshot.tankMapState.rotators, atlas, tankTheme ?? 'desert');
    }
  } else {
    for (const wall of walls) {
      if (snapshot.mode === 'soccer') {
        drawCornerBumper(ctx, wall);
      }
    }
  }

  // 5. Soccer goal nets (pulse on goal)
  if (snapshot.mode === 'soccer') {
    drawSoccerGoalsOverlay(ctx, goalFlashIntensity, soccerGoalSize);
  }

  // 6. Actors (tanks, soccer pucks, race cars)
  const raceTotalLaps = snapshot.totalLaps ?? RACE_CONFIG.totalLaps;
  const carLabelOffsets =
    snapshot.mode === 'race'
      ? computeCarLabelYOffsets(actors.filter((a) => a.kind === 'car'))
      : null;

  for (const actor of actors) {
    const player = lookupPlayer(actor, players);
    const local = isLocalEntity(actor, localPlayerId);

    if (actor.kind === 'tank') {
      const emoteVisual =
        tankEmotes?.get(actor.ownerId ?? actor.id) ?? tankEmotes?.get(actor.id);
      drawTank(ctx, actor, player, local, dtSec, victoryDance, emoteVisual);
    } else if (actor.kind === 'soccer_player') {
      drawSoccerPlayer(ctx, actor, player, local, localSoccerAim);
    } else if (actor.kind === 'car') {
      drawRaceCar(
        ctx,
        actor,
        player,
        local,
        dtSec,
        nowMs,
        raceTotalLaps,
        carLabelOffsets?.get(actor.id) ?? 0
      );
    }
  }

  // 7. Bullets & ball
  for (const item of projectiles) {
    if (item.kind === 'bullet') {
      drawBullet(ctx, item);
    } else if (item.kind === 'ball') {
      drawSoccerBall(ctx, item, dtSec);
    }
  }

  // 8. Particle bursts on top
  particles.updateAndDraw(ctx, dtSec);

  ctx.restore();
}
