import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  distanceToTrackCenterline,
  RACE_TRACKS,
  SOCCER_CONFIG,
  SOCCER_GOAL_HEIGHTS,
  TANK_MAPS,
  ROYALE_OBSTACLES,
  ROYALE_RIM_VERTICES,
  ROYALE_WATER_ZONES,
  type GameModeId,
  type RaceTrackId,
  type SoccerGoalSize,
  type TankMapId,
  type TankMapTheme,
  type TankVisualObstacle,
  type Vec2,
} from '@action24/shared';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeOffscreen(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export class TextureAtlas {
  public readonly sandPattern: CanvasPattern | null;
  public readonly slateFloorPattern: CanvasPattern | null;
  public readonly concretePattern: CanvasPattern | null;
  public readonly rockPattern: CanvasPattern | null;
  public readonly woodPattern: CanvasPattern | null;
  public readonly grassPattern: CanvasPattern | null;
  public readonly asphaltPattern: CanvasPattern | null;

  private readonly tankFloors = new Map<string, HTMLCanvasElement>();
  private readonly soccerFloors = new Map<string, HTMLCanvasElement>();
  private readonly raceFloors = new Map<string, HTMLCanvasElement>();
  private royaleTiles: HTMLCanvasElement[] | null = null;

  constructor(ctx: CanvasRenderingContext2D) {
    this.sandPattern = this.buildSandPattern(ctx);
    this.slateFloorPattern = this.buildSlatePattern(ctx);
    this.concretePattern = this.buildConcretePattern(ctx);
    this.rockPattern = this.buildRockPattern(ctx);
    this.woodPattern = this.buildWoodPattern(ctx);
    this.grassPattern = this.buildGrassPattern(ctx);
    this.asphaltPattern = this.buildAsphaltPattern(ctx);
  }

  public getRoyaleTileCanvases(): HTMLCanvasElement[] {
    if (this.royaleTiles) return this.royaleTiles;
    const tiles: HTMLCanvasElement[] = [];
    for (let tileY = 0; tileY < 2; tileY++) {
      for (let tileX = 0; tileX < 2; tileX++) {
        const canvas = makeOffscreen(1700, 1100);
        const context = canvas?.getContext('2d');
        if (!canvas || !context) continue;
        const worldX = tileX * 1700;
        const worldY = tileY * 1100;
        context.fillStyle = tileY === 0 ? (tileX === 0 ? '#C58D56' : '#59616A') : (tileX === 0 ? '#397450' : '#D8A94F');
        context.fillRect(0, 0, canvas.width, canvas.height);
        if (tileY === 0 && tileX === 1) {
          context.strokeStyle = 'rgba(20,25,30,0.28)';
          context.lineWidth = 2;
          for (let x = 0; x < canvas.width; x += 64) {
            context.beginPath(); context.moveTo(x, 0); context.lineTo(x, canvas.height); context.stroke();
          }
          for (let y = 0; y < canvas.height; y += 64) {
            context.beginPath(); context.moveTo(0, y); context.lineTo(canvas.width, y); context.stroke();
          }
        } else {
          const rng = createSeededRng(711 + tileY * 5 + tileX);
          context.fillStyle = 'rgba(255,235,180,0.12)';
          for (let i = 0; i < 900; i++) {
            context.beginPath();
            context.arc(rng() * 1700, rng() * 1100, 0.6 + rng() * 1.8, 0, Math.PI * 2);
            context.fill();
          }
        }
        if (tileY === 1 && tileX === 0) {
          for (const zone of ROYALE_WATER_ZONES) {
            context.beginPath();
            zone.points.forEach((point, index) => {
              const x = point.x - worldX, y = point.y - worldY;
              if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
            });
            context.closePath();
            context.fillStyle = 'rgba(22,190,190,0.58)';
            context.fill();
            context.strokeStyle = 'rgba(153,246,228,0.7)';
            context.lineWidth = 5;
            context.stroke();
          }
        }
        for (const obstacle of ROYALE_OBSTACLES) {
          if (!obstacle.points.some((point) => point.x >= worldX - 100 && point.x <= worldX + 1800 && point.y >= worldY - 100 && point.y <= worldY + 1200)) continue;
          context.beginPath();
          obstacle.points.forEach((point, index) => {
            const x = point.x - worldX, y = point.y - worldY;
            if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
          });
          context.closePath();
          context.fillStyle = obstacle.style === 'steel' ? '#333B45' : obstacle.style === 'ruin' ? '#6C6655' : obstacle.style === 'crystal' ? '#7554A6' : obstacle.style === 'citadel' ? '#514B46' : '#9A5941';
          context.fill();
          context.strokeStyle = 'rgba(255,238,205,0.42)';
          context.lineWidth = 5;
          context.stroke();
        }
        context.save();
        context.translate(-worldX, -worldY);
        context.beginPath();
        ROYALE_RIM_VERTICES.forEach((point, index) => {
          if (index === 0) context.moveTo(point.x, point.y); else context.lineTo(point.x, point.y);
        });
        context.closePath();
        context.strokeStyle = '#584034';
        context.lineWidth = 26;
        context.stroke();
        context.strokeStyle = '#D5A36B';
        context.lineWidth = 7;
        context.stroke();
        context.restore();
        tiles.push(canvas);
      }
    }
    this.royaleTiles = tiles;
    return tiles;
  }

  private buildSlatePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    const size = 256;
    const c = makeOffscreen(size, size);
    if (!c) return null;
    const pctx = c.getContext('2d');
    if (!pctx) return null;

    // Cool industrial slate tabletop floor (#868F9B)
    pctx.fillStyle = '#868F9B';
    pctx.fillRect(0, 0, size, size);

    const rng = createSeededRng(18457);
    const wrapOffsets = [-size, 0, size] as const;

    // Faint toroidally wrapped stone weathering & mineral mottling
    for (let i = 0; i < 42; i++) {
      const cx = rng() * size;
      const cy = rng() * size;
      const rad = 16 + rng() * 32;
      const dark = rng() > 0.48;
      const alpha = 0.045 + rng() * 0.05;

      for (const dx of wrapOffsets) {
        const wx = cx + dx;
        if (wx + rad < 0 || wx - rad > size) continue;
        for (const dy of wrapOffsets) {
          const wy = cy + dy;
          if (wy + rad < 0 || wy - rad > size) continue;
          const g = pctx.createRadialGradient(wx, wy, 1, wx, wy, rad);
          g.addColorStop(
            0,
            dark ? `rgba(45, 55, 72, ${alpha.toFixed(3)})` : `rgba(226, 232, 240, ${alpha.toFixed(3)})`
          );
          g.addColorStop(1, 'rgba(0, 0, 0, 0)');
          pctx.fillStyle = g;
          pctx.beginPath();
          pctx.arc(wx, wy, rad, 0, Math.PI * 2);
          pctx.fill();
        }
      }
    }

    // Fine stone grain wrapped across tile boundaries
    for (let i = 0; i < 3600; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 0.7 + rng() * 1.5;
      pctx.fillStyle =
        rng() > 0.5 ? 'rgba(51, 65, 85, 0.14)' : 'rgba(226, 232, 240, 0.15)';
      pctx.fillRect(x, y, r, r);
      if (x + r > size) pctx.fillRect(x - size, y, r, r);
      if (y + r > size) pctx.fillRect(x, y - size, r, r);
      if (x + r > size && y + r > size) pctx.fillRect(x - size, y - size, r, r);
    }

    // Subtle architectural slate floor grid seams (64px tiles)
    const tile = 64;
    pctx.lineWidth = 1;
    for (let pos = 0; pos < size; pos += tile) {
      pctx.strokeStyle = 'rgba(45, 55, 72, 0.17)';
      pctx.beginPath();
      pctx.moveTo(pos + 0.5, 0);
      pctx.lineTo(pos + 0.5, size);
      pctx.moveTo(0, pos + 0.5);
      pctx.lineTo(size, pos + 0.5);
      pctx.stroke();

      pctx.strokeStyle = 'rgba(226, 232, 240, 0.11)';
      pctx.beginPath();
      pctx.moveTo(pos + 1.5, 0);
      pctx.lineTo(pos + 1.5, size);
      pctx.moveTo(0, pos + 1.5);
      pctx.lineTo(size, pos + 1.5);
      pctx.stroke();
    }

    // Subtle intersection joint dots
    pctx.fillStyle = 'rgba(30, 41, 59, 0.18)';
    for (let gx = 0; gx < size; gx += tile) {
      for (let gy = 0; gy < size; gy += tile) {
        pctx.fillRect(gx - 1, gy - 1, 2.5, 2.5);
      }
    }

    return ctx.createPattern(c, 'repeat');
  }

  private buildSandPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    const size = 256;
    const c = makeOffscreen(size, size);
    if (!c) return null;
    const pctx = c.getContext('2d');
    if (!pctx) return null;

    // Authentic APK ground texture ('19_1024x1024.png') warm khaki desert earth (#C0B485)
    pctx.fillStyle = '#C0B485';
    pctx.fillRect(0, 0, size, size);

    const rng = createSeededRng(10421);
    const wrapOffsets = [-size, 0, size] as const;

    // Toroidally wrapped organic mottling blobs so large sand plains have zero repeating grid seams
    for (let i = 0; i < 48; i++) {
      const cx = rng() * size;
      const cy = rng() * size;
      const rad = 14 + rng() * 30;
      const dark = rng() > 0.5;
      const alpha = 0.06 + rng() * 0.07;

      for (const dx of wrapOffsets) {
        const wx = cx + dx;
        if (wx + rad < 0 || wx - rad > size) continue;
        for (const dy of wrapOffsets) {
          const wy = cy + dy;
          if (wy + rad < 0 || wy - rad > size) continue;
          const g = pctx.createRadialGradient(wx, wy, 1, wx, wy, rad);
          g.addColorStop(
            0,
            dark ? `rgba(104, 88, 52, ${alpha.toFixed(3)})` : `rgba(232, 222, 184, ${alpha.toFixed(3)})`
          );
          g.addColorStop(1, 'rgba(0, 0, 0, 0)');
          pctx.fillStyle = g;
          pctx.beginPath();
          pctx.arc(wx, wy, rad, 0, Math.PI * 2);
          pctx.fill();
        }
      }
    }

    // Fine sand grains wrapped across edges
    for (let i = 0; i < 4200; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 0.7 + rng() * 1.8;
      pctx.fillStyle =
        rng() > 0.48 ? 'rgba(98, 86, 48, 0.16)' : 'rgba(228, 218, 178, 0.20)';
      pctx.fillRect(x, y, r, r);
      if (x + r > size) pctx.fillRect(x - size, y, r, r);
      if (y + r > size) pctx.fillRect(x, y - size, r, r);
      if (x + r > size && y + r > size) pctx.fillRect(x - size, y - size, r, r);
    }

    return ctx.createPattern(c, 'repeat');
  }

  private buildConcretePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    const c = makeOffscreen(96, 96);
    if (!c) return null;
    const pctx = c.getContext('2d');
    if (!pctx) return null;

    pctx.fillStyle = '#6B7280';
    pctx.fillRect(0, 0, 96, 96);

    const rng = createSeededRng(20917);
    for (let i = 0; i < 520; i++) {
      const x = rng() * 96;
      const y = rng() * 96;
      const s = 1 + rng() * 2;
      pctx.fillStyle =
        rng() > 0.45 ? 'rgba(55, 65, 81, 0.34)' : 'rgba(209, 213, 219, 0.22)';
      pctx.fillRect(x, y, s, s);
    }

    // Subtle concrete fracture lines
    pctx.strokeStyle = 'rgba(31, 41, 55, 0.18)';
    pctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const sx = rng() * 96;
      const sy = rng() * 96;
      pctx.beginPath();
      pctx.moveTo(sx, sy);
      pctx.lineTo(sx + (rng() - 0.5) * 26, sy + (rng() - 0.5) * 22);
      pctx.stroke();
    }

    return ctx.createPattern(c, 'repeat');
  }

  private buildRockPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    const size = 256;
    const c = makeOffscreen(size, size);
    if (!c) return null;
    const pctx = c.getContext('2d');
    if (!pctx) return null;

    // Weathered grey-brown mountain granite (#6E675E) matching Action for 2-4 Players
    pctx.fillStyle = '#6E675E';
    pctx.fillRect(0, 0, size, size);

    const rng = createSeededRng(71821);
    const wrapOffsets = [-size, 0, size] as const;

    // Toroidally wrapped irregular rock mineral mottling
    for (let i = 0; i < 52; i++) {
      const cx = rng() * size;
      const cy = rng() * size;
      const rad = 12 + rng() * 28;
      const dark = rng() > 0.5;
      const alpha = dark ? 0.12 + rng() * 0.08 : 0.09 + rng() * 0.07;

      for (const dx of wrapOffsets) {
        const wx = cx + dx;
        if (wx + rad < 0 || wx - rad > size) continue;
        for (const dy of wrapOffsets) {
          const wy = cy + dy;
          if (wy + rad < 0 || wy - rad > size) continue;
          const g = pctx.createRadialGradient(wx, wy, 1, wx, wy, rad);
          g.addColorStop(
            0,
            dark ? `rgba(40, 35, 30, ${alpha.toFixed(3)})` : `rgba(155, 145, 132, ${alpha.toFixed(3)})`
          );
          g.addColorStop(1, 'rgba(0, 0, 0, 0)');
          pctx.fillStyle = g;
          pctx.beginPath();
          pctx.arc(wx, wy, rad, 0, Math.PI * 2);
          pctx.fill();
        }
      }
    }

    for (let i = 0; i < 3600; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const speck = 1 + rng() * 2.4;
      const pick = rng();
      pctx.fillStyle =
        pick < 0.45
          ? 'rgba(46, 41, 36, 0.25)'
          : pick < 0.8
            ? 'rgba(148, 139, 126, 0.20)'
            : 'rgba(196, 186, 170, 0.13)';
      pctx.fillRect(x, y, speck, speck);
      if (x + speck > size) pctx.fillRect(x - size, y, speck, speck);
      if (y + speck > size) pctx.fillRect(x, y - size, speck, speck);
    }

    // Toroidally wrapped cracked granite fissures
    pctx.strokeStyle = 'rgba(34, 30, 26, 0.30)';
    pctx.lineWidth = 1.2;
    for (let i = 0; i < 32; i++) {
      const pts: Array<{ x: number; y: number }> = [];
      let cx = rng() * size;
      let cy = rng() * size;
      pts.push({ x: cx, y: cy });
      for (let s = 0; s < 3; s++) {
        cx += (rng() - 0.5) * 26;
        cy += (rng() - 0.5) * 22;
        pts.push({ x: cx, y: cy });
      }
      for (const dx of wrapOffsets) {
        for (const dy of wrapOffsets) {
          let visible = false;
          for (const p of pts) {
            if (p.x + dx >= -4 && p.x + dx <= size + 4 && p.y + dy >= -4 && p.y + dy <= size + 4) {
              visible = true;
              break;
            }
          }
          if (!visible) continue;
          pctx.beginPath();
          pctx.moveTo(pts[0].x + dx, pts[0].y + dy);
          for (let k = 1; k < pts.length; k++) {
            pctx.lineTo(pts[k].x + dx, pts[k].y + dy);
          }
          pctx.stroke();
        }
      }
    }

    return ctx.createPattern(c, 'repeat');
  }

  private buildWoodPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    const c = makeOffscreen(128, 64);
    if (!c) return null;
    const pctx = c.getContext('2d');
    if (!pctx) return null;

    pctx.fillStyle = '#7C5230';
    pctx.fillRect(0, 0, 128, 64);

    const rng = createSeededRng(33199);
    for (let y = 0; y < 64; y += 3) {
      pctx.fillStyle =
        rng() > 0.5 ? 'rgba(62, 37, 16, 0.22)' : 'rgba(176, 124, 78, 0.16)';
      pctx.fillRect(0, y, 128, 1 + rng() * 1.5);
    }
    // Plank joint lines
    pctx.strokeStyle = 'rgba(42, 24, 10, 0.38)';
    pctx.lineWidth = 1.5;
    pctx.beginPath();
    pctx.moveTo(0, 32);
    pctx.lineTo(128, 32);
    pctx.moveTo(64, 0);
    pctx.lineTo(64, 32);
    pctx.moveTo(22, 32);
    pctx.lineTo(22, 64);
    pctx.stroke();

    return ctx.createPattern(c, 'repeat');
  }

  private buildGrassPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    const c = makeOffscreen(128, 128);
    if (!c) return null;
    const pctx = c.getContext('2d');
    if (!pctx) return null;

    // Authentic APK grass texture ('grass_texture_repeating_patter_512x256.png') #628E36
    pctx.fillStyle = '#5D8A33';
    pctx.fillRect(0, 0, 128, 128);

    const rng = createSeededRng(44813);
    for (let i = 0; i < 1050; i++) {
      const x = rng() * 128;
      const y = rng() * 128;
      pctx.fillStyle =
        rng() > 0.45 ? 'rgba(38, 72, 18, 0.22)' : 'rgba(146, 194, 78, 0.22)';
      pctx.fillRect(x, y, 1.5, 2.6);
    }

    return ctx.createPattern(c, 'repeat');
  }

  private buildAsphaltPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    const c = makeOffscreen(128, 128);
    if (!c) return null;
    const pctx = c.getContext('2d');
    if (!pctx) return null;

    // Authentic APK asphalt ('asphalt_01_diffuse_1024x1024.png') #30302D
    pctx.fillStyle = '#30302D';
    pctx.fillRect(0, 0, 128, 128);

    const rng = createSeededRng(55211);
    for (let i = 0; i < 1100; i++) {
      const x = rng() * 128;
      const y = rng() * 128;
      pctx.fillStyle =
        rng() > 0.5 ? 'rgba(18, 18, 16, 0.35)' : 'rgba(165, 168, 160, 0.13)';
      pctx.fillRect(x, y, 1.3, 1.3);
    }

    return ctx.createPattern(c, 'repeat');
  }

  private paintFeatheredPolygonZones(
    bctx: CanvasRenderingContext2D,
    pattern: CanvasPattern | string,
    polygons: ReadonlyArray<ReadonlyArray<Vec2>>,
    tintRgba?: string
  ): void {
    if (polygons.length === 0) return;
    const maskCanvas = makeOffscreen(ARENA_WIDTH, ARENA_HEIGHT);
    if (!maskCanvas) return;
    const mctx = maskCanvas.getContext('2d');
    if (!mctx) return;

    mctx.lineJoin = 'round';
    mctx.lineCap = 'round';
    for (const poly of polygons) {
      if (poly.length < 3) continue;
      mctx.beginPath();
      mctx.moveTo(poly[0].x, poly[0].y);
      for (let i = 1; i < poly.length; i++) {
        mctx.lineTo(poly[i].x, poly[i].y);
      }
      mctx.closePath();
      // Multi-pass soft feather rim + opaque core for cross-browser organic turf transition
      mctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
      mctx.lineWidth = 18;
      mctx.stroke();
      mctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      mctx.lineWidth = 8;
      mctx.stroke();
      mctx.fillStyle = 'rgba(0, 0, 0, 0.94)';
      mctx.fill();
    }

    mctx.globalCompositeOperation = 'source-in';
    mctx.fillStyle = pattern;
    mctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    if (tintRgba) {
      mctx.globalCompositeOperation = 'source-atop';
      mctx.fillStyle = tintRgba;
      mctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    }
    mctx.globalCompositeOperation = 'source-over';

    bctx.drawImage(maskCanvas, 0, 0);
  }

  public getTankFloorCanvas(mapId: TankMapId): HTMLCanvasElement | null {
    const cached = this.tankFloors.get(mapId);
    if (cached) return cached;

    const c = makeOffscreen(ARENA_WIDTH, ARENA_HEIGHT);
    if (!c) return null;
    const bctx = c.getContext('2d');
    if (!bctx) return null;

    const theme: TankMapTheme = TANK_MAPS[mapId]?.theme ?? 'desert';
    const isSlate = theme === 'slate';
    const baseFill = isSlate
      ? (this.slateFloorPattern ?? '#868F9B')
      : (this.sandPattern ?? '#C0B485');
    const grassFill = this.grassPattern ?? '#5D8A33';

    // Base desert earth or cool industrial slate floor across arena
    bctx.fillStyle = baseFill;
    bctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Paint exact APK feathered grass pockets from TANK_MAPS
    const zones = TANK_MAPS[mapId]?.grassZones;
    if (zones && zones.length > 0) {
      this.paintFeatheredPolygonZones(bctx, grassFill, zones, 'rgba(34, 92, 24, 0.08)');
    }

    // Subtle seeded pebbles & natural surface variation
    const rng = createSeededRng(mapId.length * 919 + mapId.charCodeAt(0) * 37);
    for (let i = 0; i < 36; i++) {
      const rx = 50 + rng() * (ARENA_WIDTH - 100);
      const ry = 50 + rng() * (ARENA_HEIGHT - 100);
      const rad = 24 + rng() * 52;
      const g = bctx.createRadialGradient(rx, ry, 3, rx, ry, rad);
      if (isSlate) {
        g.addColorStop(0, rng() > 0.5 ? 'rgba(51, 65, 85, 0.07)' : 'rgba(226, 232, 240, 0.07)');
        g.addColorStop(1, 'rgba(51, 65, 85, 0)');
      } else {
        g.addColorStop(0, rng() > 0.5 ? 'rgba(92, 74, 48, 0.08)' : 'rgba(255, 248, 230, 0.08)');
        g.addColorStop(1, 'rgba(92, 74, 48, 0)');
      }
      bctx.fillStyle = g;
      bctx.beginPath();
      bctx.arc(rx, ry, rad, 0, Math.PI * 2);
      bctx.fill();
    }

    // Scatter small natural pebble / stone dust specks
    for (let i = 0; i < 55; i++) {
      const px = 40 + rng() * (ARENA_WIDTH - 80);
      const py = 40 + rng() * (ARENA_HEIGHT - 80);
      const pr = 1.4 + rng() * 2.2;
      bctx.fillStyle = isSlate
        ? rng() > 0.45
          ? 'rgba(55, 65, 81, 0.20)'
          : 'rgba(148, 163, 184, 0.22)'
        : rng() > 0.45
          ? 'rgba(82, 72, 58, 0.22)'
          : 'rgba(130, 118, 98, 0.24)';
      bctx.beginPath();
      bctx.ellipse(px, py, pr * 1.3, pr, rng() * Math.PI, 0, Math.PI * 2);
      bctx.fill();
    }

    // Soft edge vignette for tabletop depth
    const vig = bctx.createRadialGradient(
      ARENA_WIDTH / 2,
      ARENA_HEIGHT / 2,
      ARENA_HEIGHT * 0.36,
      ARENA_WIDTH / 2,
      ARENA_HEIGHT / 2,
      ARENA_WIDTH * 0.68
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, isSlate ? 'rgba(15, 23, 42, 0.22)' : 'rgba(30, 22, 12, 0.22)');
    bctx.fillStyle = vig;
    bctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Bake static 3-layer beveled obstacles once into the cached offscreen floor
    const visualObstacles = TANK_MAPS[mapId]?.visualObstacles;
    if (visualObstacles && visualObstacles.length > 0) {
      drawTankVisualObstacles(bctx, visualObstacles, this);
    }

    this.tankFloors.set(mapId, c);
    return c;
  }

  public getSoccerFloorCanvas(goalSize: SoccerGoalSize = 'big'): HTMLCanvasElement | null {
    const cached = this.soccerFloors.get(goalSize);
    if (cached) return cached;

    const c = makeOffscreen(ARENA_WIDTH, ARENA_HEIGHT);
    if (!c) return null;
    const bctx = c.getContext('2d');
    if (!bctx) return null;

    const mx = SOCCER_CONFIG.pitchMarginX;
    const my = SOCCER_CONFIG.pitchMarginY;
    const pitchW = ARENA_WIDTH - mx * 2;
    const pitchH = ARENA_HEIGHT - my * 2;

    // Warm wood-grain stadium border
    bctx.fillStyle = this.woodPattern ?? '#7C5230';
    bctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Alternating vertical mowed emerald grass stripes (#2E8B3E and #277A35)
    const stripes = 12;
    const stripeW = pitchW / stripes;
    for (let i = 0; i < stripes; i++) {
      bctx.fillStyle = i % 2 === 0 ? '#2E8B3E' : '#277A35';
      bctx.fillRect(mx + i * stripeW, my, stripeW + 0.5, pitchH);
    }

    // Fine procedural grass-blade noise overlay
    if (this.grassPattern) {
      bctx.save();
      bctx.globalAlpha = 0.28;
      bctx.fillStyle = this.grassPattern;
      bctx.fillRect(mx, my, pitchW, pitchH);
      bctx.restore();
    }

    // Crisp 4px chalk-white lines
    bctx.save();
    bctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    bctx.lineWidth = 4;

    bctx.strokeRect(mx, my, pitchW, pitchH);

    // Halfway line
    bctx.beginPath();
    bctx.moveTo(ARENA_WIDTH / 2, my);
    bctx.lineTo(ARENA_WIDTH / 2, ARENA_HEIGHT - my);
    bctx.stroke();

    // Center circle & spot
    bctx.beginPath();
    bctx.arc(ARENA_WIDTH / 2, ARENA_HEIGHT / 2, 88, 0, Math.PI * 2);
    bctx.stroke();

    bctx.fillStyle = '#FFFFFF';
    bctx.beginPath();
    bctx.arc(ARENA_WIDTH / 2, ARENA_HEIGHT / 2, 5.5, 0, Math.PI * 2);
    bctx.fill();

    // Penalty boxes & goal areas
    const penW = 152;
    const penH = 340;
    const penTop = ARENA_HEIGHT / 2 - penH / 2;
    const goalH = SOCCER_GOAL_HEIGHTS[goalSize] ?? SOCCER_CONFIG.goalHeight;
    const goalBoxW = 62;
    const goalBoxH = goalH + 36;
    const goalBoxTop = ARENA_HEIGHT / 2 - goalBoxH / 2;

    bctx.strokeRect(mx, penTop, penW, penH);
    bctx.strokeRect(mx, goalBoxTop, goalBoxW, goalBoxH);
    bctx.strokeRect(ARENA_WIDTH - mx - penW, penTop, penW, penH);
    bctx.strokeRect(ARENA_WIDTH - mx - goalBoxW, goalBoxTop, goalBoxW, goalBoxH);

    // Penalty arcs
    bctx.beginPath();
    bctx.arc(mx + 112, ARENA_HEIGHT / 2, 66, -0.68, 0.68);
    bctx.stroke();
    bctx.beginPath();
    bctx.arc(ARENA_WIDTH - mx - 112, ARENA_HEIGHT / 2, 66, Math.PI - 0.68, Math.PI + 0.68);
    bctx.stroke();

    // Corner arcs
    const cornerR = 26;
    bctx.beginPath();
    bctx.arc(mx, my, cornerR, 0, Math.PI / 2);
    bctx.stroke();
    bctx.beginPath();
    bctx.arc(ARENA_WIDTH - mx, my, cornerR, Math.PI / 2, Math.PI);
    bctx.stroke();
    bctx.beginPath();
    bctx.arc(ARENA_WIDTH - mx, ARENA_HEIGHT - my, cornerR, Math.PI, Math.PI * 1.5);
    bctx.stroke();
    bctx.beginPath();
    bctx.arc(mx, ARENA_HEIGHT - my, cornerR, Math.PI * 1.5, Math.PI * 2);
    bctx.stroke();

    bctx.restore();

    this.soccerFloors.set(goalSize, c);
    return c;
  }

  public getRaceFloorCanvas(trackId: RaceTrackId): HTMLCanvasElement | null {
    const cached = this.raceFloors.get(trackId);
    if (cached) return cached;

    const c = makeOffscreen(ARENA_WIDTH, ARENA_HEIGHT);
    if (!c) return null;
    const bctx = c.getContext('2d');
    if (!bctx) return null;

    const track = RACE_TRACKS[trackId] ?? RACE_TRACKS.speedway;
    const samples = track.samples;
    const n = samples.length;

    const traceCenterline = () => {
      bctx.beginPath();
      bctx.moveTo(samples[0].x, samples[0].y);
      for (let i = 1; i < n; i++) {
        bctx.lineTo(samples[i].x, samples[i].y);
      }
      bctx.closePath();
    };

    // 1. Textured green turf infield & outfield
    bctx.fillStyle = this.grassPattern ?? '#2A8139';
    bctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Subtle mowed stripes on turf
    bctx.fillStyle = 'rgba(20, 80, 30, 0.14)';
    for (let x = 0; x < ARENA_WIDTH; x += 64) {
      bctx.fillRect(x, 0, 32, ARENA_HEIGHT);
    }

    // 2. Red-and-white alternating apex rumble curbs along outer track border
    bctx.save();
    bctx.lineJoin = 'round';
    bctx.lineCap = 'round';
    traceCenterline();
    bctx.strokeStyle = '#F8FAFC';
    bctx.lineWidth = track.roadHalfWidth * 2 + 16;
    bctx.stroke();

    traceCenterline();
    bctx.strokeStyle = '#DC2626';
    bctx.lineWidth = track.roadHalfWidth * 2 + 16;
    bctx.setLineDash([22, 22]);
    bctx.stroke();
    bctx.restore();

    // 3. Dark weathered charcoal asphalt (#2D3138) with gravel grain
    bctx.save();
    bctx.lineJoin = 'round';
    bctx.lineCap = 'round';
    traceCenterline();
    bctx.strokeStyle = this.asphaltPattern ?? '#2D3138';
    bctx.lineWidth = track.roadHalfWidth * 2;
    bctx.stroke();

    // Crisp road shoulder lines
    traceCenterline();
    bctx.strokeStyle = 'rgba(241, 245, 249, 0.65)';
    bctx.lineWidth = track.roadHalfWidth * 2 - 4;
    bctx.stroke();

    traceCenterline();
    bctx.strokeStyle = this.asphaltPattern ?? '#2D3138';
    bctx.lineWidth = track.roadHalfWidth * 2 - 9;
    bctx.stroke();

    // White dashed racing line down center
    traceCenterline();
    bctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    bctx.lineWidth = 2.5;
    bctx.setLineDash([20, 22]);
    bctx.stroke();
    bctx.restore();

    // 4. Checkered black-and-white start/finish strip + 4 starting grid arrows at samples[0]
    const s0 = samples[0];
    bctx.save();
    bctx.translate(s0.x, s0.y);
    bctx.rotate(Math.atan2(s0.ty, s0.tx));

    const stripH = track.roadHalfWidth * 2 - 6;
    const cell = 12;
    const rows = Math.ceil(stripH / cell);
    bctx.save();
    bctx.beginPath();
    bctx.rect(-cell, -stripH / 2, cell * 2, stripH);
    bctx.clip();
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < 2; col++) {
        bctx.fillStyle = (r + col) % 2 === 0 ? '#F8FAFC' : '#111827';
        bctx.fillRect(-cell + col * cell, -stripH / 2 + r * cell, cell, cell);
      }
    }
    bctx.restore();

    // White start arrows behind finish line
    const arrowOffsets = [-38, -13, 13, 38];
    bctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (const ay of arrowOffsets) {
      bctx.beginPath();
      bctx.moveTo(-22, ay);
      bctx.lineTo(-34, ay - 6);
      bctx.lineTo(-34, ay - 2.2);
      bctx.lineTo(-46, ay - 2.2);
      bctx.lineTo(-46, ay + 2.2);
      bctx.lineTo(-34, ay + 2.2);
      bctx.lineTo(-34, ay + 6);
      bctx.closePath();
      bctx.fill();
    }
    bctx.restore();

    // 5. Segmented guard rails around inner & outer barrier offsets
    // Skip any offset segment that folds inward across tight hairpins onto the asphalt road.
    const minRailClearance = track.roadHalfWidth + 10;
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < n; i++) {
        const a = samples[i];
        const b = samples[(i + 1) % n];
        const ax = a.x + a.nx * side * track.barrierOffset;
        const ay = a.y + a.ny * side * track.barrierOffset;
        const bx = b.x + b.nx * side * track.barrierOffset;
        const by = b.y + b.ny * side * track.barrierOffset;

        const segDx = bx - ax;
        const segDy = by - ay;
        const segLen = Math.hypot(segDx, segDy);
        if (segLen < 2) continue;

        const mx = (ax + bx) * 0.5;
        const my = (ay + by) * 0.5;
        if (
          distanceToTrackCenterline(track, ax, ay) < minRailClearance ||
          distanceToTrackCenterline(track, bx, by) < minRailClearance ||
          distanceToTrackCenterline(track, mx, my) < minRailClearance ||
          distanceToTrackCenterline(track, ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25) <
            minRailClearance ||
          distanceToTrackCenterline(track, ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75) <
            minRailClearance
        ) {
          continue;
        }

        const ang = Math.atan2(segDy, segDx);
        const pillW = Math.max(8, segLen * 0.72);
        const pillH = 7;

        bctx.save();
        bctx.translate(mx, my);
        bctx.rotate(ang);

        bctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
        bctx.beginPath();
        bctx.roundRect(-pillW / 2 + 2, -pillH / 2 + 3, pillW, pillH, 3);
        bctx.fill();

        bctx.fillStyle = i % 2 === 0 ? '#F8FAFC' : '#DC2626';
        bctx.strokeStyle = '#1E293B';
        bctx.lineWidth = 1.2;
        bctx.beginPath();
        bctx.roundRect(-pillW / 2, -pillH / 2, pillW, pillH, 3);
        bctx.fill();
        bctx.stroke();

        bctx.restore();
      }
    }

    this.raceFloors.set(trackId, c);
    return c;
  }

  public drawBackdropBleed(
    ctx: CanvasRenderingContext2D,
    mode: GameModeId,
    canvasW: number,
    canvasH: number,
    tankTheme?: TankMapTheme
  ): void {
    let minX = -ARENA_WIDTH;
    let minY = -ARENA_HEIGHT;
    let maxX = ARENA_WIDTH * 2;
    let maxY = ARENA_HEIGHT * 2;

    const transform = ctx.getTransform();
    if (typeof transform.invertSelf === 'function') {
      const inv = transform.invertSelf();
      const corners = [
        inv.transformPoint(new DOMPoint(0, 0)),
        inv.transformPoint(new DOMPoint(canvasW, 0)),
        inv.transformPoint(new DOMPoint(canvasW, canvasH)),
        inv.transformPoint(new DOMPoint(0, canvasH)),
      ];
      minX = Math.min(corners[0].x, corners[1].x, corners[2].x, corners[3].x) - 4;
      maxX = Math.max(corners[0].x, corners[1].x, corners[2].x, corners[3].x) + 4;
      minY = Math.min(corners[0].y, corners[1].y, corners[2].y, corners[3].y) - 4;
      maxY = Math.max(corners[0].y, corners[1].y, corners[2].y, corners[3].y) + 4;
    }

    const w = maxX - minX;
    const h = maxY - minY;

    ctx.save();
    if (mode === 'tank') {
      ctx.fillStyle =
        tankTheme === 'slate'
          ? (this.concretePattern ?? '#6B7280')
          : (this.rockPattern ?? '#6E675E');
      ctx.fillRect(minX, minY, w, h);
    } else if (mode === 'soccer') {
      ctx.fillStyle = this.woodPattern ?? '#7C5230';
      ctx.fillRect(minX, minY, w, h);
    } else {
      ctx.fillStyle = this.grassPattern ?? '#2A8139';
      ctx.fillRect(minX, minY, w, h);

      ctx.fillStyle = 'rgba(20, 80, 30, 0.14)';
      const startStripeX = Math.floor(minX / 64) * 64;
      for (let x = startStripeX; x <= maxX; x += 64) {
        ctx.fillRect(x, minY, 32, h);
      }
    }
    ctx.restore();
  }
}

export function tracePolyPath(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<Vec2>,
  dx = 0,
  dy = 0
): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x + dx, pts[0].y + dy);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x + dx, pts[i].y + dy);
  }
  ctx.closePath();
}

export function getPolygonBounds(pts: ReadonlyArray<Vec2>): {
  cx: number;
  cy: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let sx = 0;
  let sy = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    sx += p.x;
    sy += p.y;
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const n = Math.max(1, pts.length);
  return { cx: sx / n, cy: sy / n, minX, minY, maxX, maxY };
}

function traceRingPoints(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<Vec2>,
  offsetX = 0,
  offsetY = 0
): void {
  if (pts.length === 0) return;
  ctx.moveTo(pts[0].x + offsetX, pts[0].y + offsetY);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x + offsetX, pts[i].y + offsetY);
  }
  ctx.closePath();
}

export function getObstaclePalette(
  atlas: TextureAtlas,
  variant: string
): { fillStyle: string | CanvasPattern; borderStroke: string } {
  if (variant === 'wood') {
    return { fillStyle: atlas.woodPattern ?? '#7C5230', borderStroke: '#3B2310' };
  }
  if (variant === 'stone') {
    return { fillStyle: atlas.concretePattern ?? '#6B7280', borderStroke: '#252A32' };
  }
  return { fillStyle: atlas.rockPattern ?? '#68625C', borderStroke: '#24201C' };
}

export function drawTankVisualObstacles(
  ctx: CanvasRenderingContext2D,
  obstacles: ReadonlyArray<TankVisualObstacle>,
  atlas: TextureAtlas
): void {
  for (const obs of obstacles) {
    if (obs.points.length < 3) continue;
    const { fillStyle, borderStroke } = getObstaclePalette(atlas, obs.style);
    const bounds = getPolygonBounds(obs.points);

    const traceObstaclePath = (dx = 0, dy = 0) => {
      ctx.beginPath();
      traceRingPoints(ctx, obs.points, dx, dy);
      if (obs.holes) {
        for (const hole of obs.holes) {
          traceRingPoints(ctx, hole, dx, dy);
        }
      }
    };

    ctx.save();

    // Layer 1: Directional ground drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    traceObstaclePath(6, 8);
    ctx.fill('evenodd');

    // Layer 2: Stratified procedural rock / stone fill (zero internal seams across convex decompositions)
    traceObstaclePath(0, 0);
    ctx.fillStyle = fillStyle;
    ctx.fill('evenodd');

    // Layer 3: Clipped 3D lighting gradient, directional bevels & surface facets
    ctx.save();
    traceObstaclePath(0, 0);
    ctx.clip('evenodd');

    if (obs.isInterior !== false) {
      const lightGrad = ctx.createLinearGradient(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY);
      lightGrad.addColorStop(0, 'rgba(255, 250, 240, 0.18)');
      lightGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
      lightGrad.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
      ctx.fillStyle = lightGrad;
      ctx.fillRect(
        bounds.minX - 2,
        bounds.minY - 2,
        bounds.maxX - bounds.minX + 4,
        bounds.maxY - bounds.minY + 4
      );
    }

    // Top-left sunlit highlight rim & bottom-right shadow bevel
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 248, 232, 0.30)';
    ctx.lineWidth = 6;
    traceObstaclePath(2.5, 2.5);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.44)';
    ctx.lineWidth = 7;
    traceObstaclePath(-2.5, -2.5);
    ctx.stroke();

    // Inner ridge/plateau facets ONLY for standalone interior obstacles
    if (obs.isInterior && obs.style === 'stone') {
      const plateau = obs.points.map((p) => ({
        x: bounds.cx + (p.x - bounds.cx) * 0.78,
        y: bounds.cy + (p.y - bounds.cy) * 0.78,
      }));
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
      ctx.lineWidth = 1.5;
      tracePolyPath(ctx, plateau);
      ctx.fill();
      ctx.stroke();
    } else if (obs.isInterior && obs.style === 'rock') {
      const ridgeX = bounds.cx - (bounds.maxX - bounds.minX) * 0.05;
      const ridgeY = bounds.cy - (bounds.maxY - bounds.minY) * 0.05;
      const plateau = obs.points.map((p) => ({
        x: ridgeX + (p.x - ridgeX) * 0.56,
        y: ridgeY + (p.y - ridgeY) * 0.56,
      }));
      ctx.fillStyle = 'rgba(215, 206, 192, 0.11)';
      tracePolyPath(ctx, plateau);
      ctx.fill();
      ctx.strokeStyle = 'rgba(38, 33, 28, 0.28)';
      ctx.lineWidth = 1.3;
      const step = Math.max(1, Math.floor(obs.points.length / 8));
      for (let i = 0; i < obs.points.length; i += step) {
        ctx.beginPath();
        ctx.moveTo(obs.points[i].x, obs.points[i].y);
        ctx.lineTo(plateau[i].x, plateau[i].y);
        ctx.stroke();
      }
    }

    ctx.restore();

    // Layer 4: Crisp charcoal silhouette outline around exterior & inner cliff contours
    traceObstaclePath(0, 0);
    ctx.strokeStyle = borderStroke;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.restore();
  }
}
