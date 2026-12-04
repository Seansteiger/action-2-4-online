import {
  ROYALE_BUSHES,
  ROYALE_BOOST_STRIPS,
  ROYALE_CONFIG,
  ROYALE_OBSTACLES,
  ROYALE_RIM_VERTICES,
  ROYALE_WATER_ZONES,
  ROYALE_WIDTH,
  ROYALE_HEIGHT,
  buildRimWallPolygons,
  traceSniperLaser,
  transformPolygon,
  type EntityState,
  type GameSnapshot,
  type GateRuntimeState,
  type PlayerInfo,
  type RotatorRuntimeState,
  type RoyaleBarrelState,
  type RoyaleCrateState,
  type RoyaleDecoyState,
  type RoyaleMineState,
  type RoyalePickupKind,
  type RoyalePickupState,
  type RoyaleSupplyTelegraph,
  type TankMapTheme,
  type Vec2,
} from '@action24/shared';
import type { TextureAtlas } from './TextureAtlas';

export interface RoyaleDrawHelpers {
  drawTank: (entity: EntityState, player: PlayerInfo | undefined) => void;
  drawBullet: (bullet: EntityState) => void;
  drawRotators: (rotators: ReadonlyArray<RotatorRuntimeState>, theme: TankMapTheme) => void;
  drawShortcutGates: (gates: ReadonlyArray<GateRuntimeState>, nowMs: number) => void;
  drawVictoryCrown: (centerY: number, alpha: number) => void;
  drawScorches?: () => void;
  updateAndDrawParticles: (dtSec: number) => void;
}

const PICKUP_PALETTE: Record<
  RoyalePickupKind,
  { accent: string; glow: string; dark: string; light: string }
> = {
  sniper: {
    accent: '#F87171',
    glow: 'rgba(239, 68, 68, 0.45)',
    dark: '#450A0A',
    light: '#FEE2E2',
  },
  emp_mine: {
    accent: '#22D3EE',
    glow: 'rgba(34, 211, 238, 0.45)',
    dark: '#083344',
    light: '#CFFAFE',
  },
  decoy_flare: {
    accent: '#FB923C',
    glow: 'rgba(249, 115, 22, 0.45)',
    dark: '#431407',
    light: '#FFEDD5',
  },
  shield: {
    accent: '#38BDF8',
    glow: 'rgba(56, 189, 248, 0.45)',
    dark: '#082F49',
    light: '#E0F2FE',
  },
  ricochet: {
    accent: '#60A5FA',
    glow: 'rgba(96, 165, 250, 0.45)',
    dark: '#172554',
    light: '#DBEAFE',
  },
  overdrive: {
    accent: '#A3E635',
    glow: 'rgba(163, 230, 53, 0.45)',
    dark: '#1A2E05',
    light: '#ECFCCB',
  },
};

function getSolidPolygons(snapshot: GameSnapshot): Vec2[][] {
  const polygons = [
    ...buildRimWallPolygons(ROYALE_RIM_VERTICES),
    ...ROYALE_OBSTACLES.map((obstacle) => [...obstacle.points]),
  ];
  for (const rotator of snapshot.royaleState?.rotators ?? []) {
    for (const polygon of rotator.localPolygons) {
      polygons.push(transformPolygon(polygon, rotator.pivot, rotator.angle));
    }
  }
  for (const gate of snapshot.royaleState?.gates ?? []) {
    if (gate.phase === 'closed' || gate.phase === 'opening') {
      polygons.push(gate.polygon);
    }
  }
  for (const crate of snapshot.royaleState?.crates ?? []) {
    const half = crate.size / 2;
    const cos = Math.cos(crate.angle);
    const sin = Math.sin(crate.angle);
    polygons.push(
      [
        { x: -half, y: -half },
        { x: half, y: -half },
        { x: half, y: half },
        { x: -half, y: half },
      ].map((point) => ({
        x: crate.x + point.x * cos - point.y * sin,
        y: crate.y + point.x * sin + point.y * cos,
      }))
    );
  }
  return polygons;
}

// ============================================================================
// PROPS: BOOST STRIPS, CRATES, FUEL BARRELS, EMP MINES, DECOYS, SUPPLY DROPS
// ============================================================================

function drawBoostStrips(ctx: CanvasRenderingContext2D, nowMs: number): void {
  const scroll = (nowMs * 0.09) % 36;

  for (const strip of ROYALE_BOOST_STRIPS) {
    const hw = strip.width / 2;
    const hh = strip.height / 2;

    ctx.save();
    ctx.translate(strip.x, strip.y);
    ctx.rotate(strip.angle);

    // Recessed industrial steel pad shadow & casing
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.beginPath();
    ctx.roundRect(-hw - 3, -hh - 2, strip.width + 8, strip.height + 8, 9);
    ctx.fill();

    const frameGrad = ctx.createLinearGradient(0, -hh, 0, hh);
    frameGrad.addColorStop(0, '#475569');
    frameGrad.addColorStop(0.5, '#27313D');
    frameGrad.addColorStop(1, '#1E293B');
    ctx.fillStyle = frameGrad;
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(-hw - 3, -hh - 3, strip.width + 6, strip.height + 6, 8);
    ctx.fill();
    ctx.stroke();

    // Dark recessed glowing track bed
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(-hw + 3, -hh + 5, strip.width - 6, strip.height - 10, 5);
    ctx.fillStyle = '#181A1F';
    ctx.fill();
    ctx.clip();

    // Subtle warm energy underglow
    const bedGlow = ctx.createLinearGradient(0, -hh, 0, hh);
    bedGlow.addColorStop(0, 'rgba(245, 158, 11, 0.14)');
    bedGlow.addColorStop(0.5, 'rgba(251, 191, 36, 0.28)');
    bedGlow.addColorStop(1, 'rgba(245, 158, 11, 0.14)');
    ctx.fillStyle = bedGlow;
    ctx.fillRect(-hw, -hh, strip.width, strip.height);

    // Animated bright golden chevrons sliding forward
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let x = -hw - 36 + scroll; x < hw + 36; x += 36) {
      const normalizedX = (x + hw) / Math.max(1, strip.width);
      const waveAlpha = 0.55 + 0.45 * Math.sin(normalizedX * Math.PI);

      // Soft outer glow stroke
      ctx.strokeStyle = `rgba(245, 158, 11, ${(waveAlpha * 0.55).toFixed(3)})`;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(x - 10, -hh + 13);
      ctx.lineTo(x + 8, 0);
      ctx.lineTo(x - 10, hh - 13);
      ctx.stroke();

      // Crisp hot core chevron
      ctx.strokeStyle = `rgba(254, 243, 199, ${(0.45 + waveAlpha * 0.55).toFixed(3)})`;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(x - 10, -hh + 13);
      ctx.lineTo(x + 8, 0);
      ctx.lineTo(x - 10, hh - 13);
      ctx.stroke();
    }
    ctx.restore();

    // Side caution rails with corner rivets
    ctx.fillStyle = '#D97706';
    ctx.fillRect(-hw + 6, -hh + 1, strip.width - 12, 3);
    ctx.fillRect(-hw + 6, hh - 4, strip.width - 12, 3);

    ctx.fillStyle = '#94A3B8';
    for (const rx of [-hw + 2, hw - 2]) {
      for (const ry of [-hh + 2, hh - 2]) {
        ctx.beginPath();
        ctx.arc(rx, ry, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }
}

function drawCrate(
  ctx: CanvasRenderingContext2D,
  crate: RoyaleCrateState,
  atlas: TextureAtlas
): void {
  const half = crate.size / 2;

  ctx.save();
  ctx.translate(crate.x, crate.y);
  ctx.rotate(crate.angle);

  // Directional tabletop drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.beginPath();
  ctx.roundRect(-half + 4, -half + 6, crate.size, crate.size, 4);
  ctx.fill();

  // Textured wooden plank base using Tank Fight's woodPattern
  ctx.beginPath();
  ctx.roundRect(-half, -half, crate.size, crate.size, 4);
  ctx.fillStyle = atlas.woodPattern ?? '#8B5E34';
  ctx.fill();

  // Warm 3D top-left lighting gradient clipped inside crate
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-half, -half, crate.size, crate.size, 4);
  ctx.clip();

  const shadeGrad = ctx.createLinearGradient(-half, -half, half, half);
  shadeGrad.addColorStop(0, 'rgba(255, 238, 204, 0.22)');
  shadeGrad.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  shadeGrad.addColorStop(1, 'rgba(30, 14, 4, 0.36)');
  ctx.fillStyle = shadeGrad;
  ctx.fillRect(-half, -half, crate.size, crate.size);

  // Recessed inner crate panel
  const inset = 7;
  ctx.fillStyle = 'rgba(42, 22, 8, 0.24)';
  ctx.fillRect(-half + inset, -half + inset, crate.size - inset * 2, crate.size - inset * 2);

  // Diagonal wooden cross-braces
  ctx.strokeStyle = '#A47141';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-half + inset, -half + inset);
  ctx.lineTo(half - inset, half - inset);
  ctx.moveTo(half - inset, -half + inset);
  ctx.lineTo(-half + inset, half - inset);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(45, 24, 10, 0.55)';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(-half + inset, -half + inset, crate.size - inset * 2, crate.size - inset * 2);

  // Outer timber frame highlight & shadow bevels
  ctx.strokeStyle = 'rgba(255, 240, 210, 0.32)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-half + 1.5, half - 1.5);
  ctx.lineTo(-half + 1.5, -half + 1.5);
  ctx.lineTo(half - 1.5, -half + 1.5);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(25, 12, 4, 0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(half - 1.5, -half + 1.5);
  ctx.lineTo(half - 1.5, half - 1.5);
  ctx.lineTo(-half + 1.5, half - 1.5);
  ctx.stroke();

  // Dark forged-iron corner brackets with steel rivets
  const bracket = 9;
  ctx.fillStyle = '#334155';
  const corners = [
    [-half, -half],
    [half - bracket, -half],
    [half - bracket, half - bracket],
    [-half, half - bracket],
  ];
  for (const [bx, by] of corners) {
    ctx.fillRect(bx, by, bracket, bracket);
    ctx.fillStyle = '#94A3B8';
    ctx.beginPath();
    ctx.arc(bx + bracket / 2, by + bracket / 2, 1.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#334155';
  }
  ctx.restore();

  // Crisp outer charcoal outline
  ctx.beginPath();
  ctx.roundRect(-half, -half, crate.size, crate.size, 4);
  ctx.strokeStyle = '#2B180A';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.restore();
}

function drawBarrel(
  ctx: CanvasRenderingContext2D,
  barrel: RoyaleBarrelState,
  nowMs: number
): void {
  const r = barrel.radius;
  const burning = barrel.fusePct > 0;
  const pulse = 0.5 + 0.5 * Math.sin(nowMs * (0.018 + barrel.fusePct * 0.03));

  ctx.save();
  ctx.translate(barrel.x, barrel.y);

  // Danger blast-radius telegraph when fuse is lit
  if (burning) {
    const blastR = ROYALE_CONFIG.barrelBlastRadius;
    ctx.save();
    ctx.fillStyle = `rgba(239, 68, 68, ${(0.06 + 0.10 * pulse).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, blastR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `rgba(251, 146, 60, ${(0.45 + 0.45 * pulse).toFixed(3)})`;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, blastR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Ground drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
  ctx.beginPath();
  ctx.arc(3.5, 5, r + 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Outer steel drum rim
  const drumGrad = ctx.createRadialGradient(-r * 0.35, -r * 0.35, 2, 0, 0, r);
  if (burning) {
    drumGrad.addColorStop(0, '#FEF08A');
    drumGrad.addColorStop(0.45, pulse > 0.5 ? '#F97316' : '#EF4444');
    drumGrad.addColorStop(1, '#7F1D1D');
  } else {
    drumGrad.addColorStop(0, '#EF4444');
    drumGrad.addColorStop(0.55, '#B91C1C');
    drumGrad.addColorStop(1, '#650F0F');
  }

  ctx.fillStyle = drumGrad;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // Clipped hazard warning stripe across the lid
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r - 2.5, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = '#FACC15';
  ctx.fillRect(-r, -4, r * 2, 8);
  ctx.strokeStyle = '#18181B';
  ctx.lineWidth = 3.2;
  for (let d = -r - 8; d < r + 8; d += 9) {
    ctx.beginPath();
    ctx.moveTo(d, -5);
    ctx.lineTo(d + 6, 5);
    ctx.stroke();
  }
  ctx.restore();

  // Recessed lid rim + metallic highlight ring
  ctx.strokeStyle = '#1F2937';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(254, 226, 226, 0.45)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, r - 2.4, -Math.PI * 0.85, Math.PI * 0.15);
  ctx.stroke();

  // Offset steel bung cap
  ctx.fillStyle = '#334155';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(r * 0.34, -r * 0.34, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Sizzling fuse spark when triggered
  if (burning) {
    const sparkR = 4.5 + pulse * 4;
    const sparkGrad = ctx.createRadialGradient(r * 0.34, -r * 0.34, 1, r * 0.34, -r * 0.34, sparkR);
    sparkGrad.addColorStop(0, '#FFFFFF');
    sparkGrad.addColorStop(0.5, '#FDE047');
    sparkGrad.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = sparkGrad;
    ctx.beginPath();
    ctx.arc(r * 0.34, -r * 0.34, sparkR, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawEmpMine(
  ctx: CanvasRenderingContext2D,
  mine: RoyaleMineState,
  nowMs: number
): void {
  const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.01);

  ctx.save();
  ctx.translate(mine.x, mine.y);

  // Subtle trigger perimeter ring
  if (mine.armed) {
    ctx.strokeStyle = `rgba(34, 211, 238, ${(0.18 + 0.22 * pulse).toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    // Arming progress ring
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, 17, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * mine.armPct);
    ctx.stroke();
  }

  // Drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.beginPath();
  ctx.arc(2, 3, 13, 0, Math.PI * 2);
  ctx.fill();

  // Dark metallic octagonal mine housing
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const px = Math.cos(a) * 12.5;
    const py = Math.sin(a) * 12.5;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#1E293B';
  ctx.fill();
  ctx.strokeStyle = mine.armed ? '#22D3EE' : '#FACC15';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 4 glowing capacitor prongs
  ctx.strokeStyle = mine.armed ? '#67E8F9' : '#FDE047';
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 5.5, Math.sin(a) * 5.5);
    ctx.lineTo(Math.cos(a) * 10.5, Math.sin(a) * 10.5);
    ctx.stroke();
  }

  // Glowing center core LED
  const ledR = mine.armed ? 4.2 + pulse * 1.1 : 3.5;
  const ledGrad = ctx.createRadialGradient(0, 0, 0.5, 0, 0, ledR * 2.2);
  ledGrad.addColorStop(0, '#FFFFFF');
  ledGrad.addColorStop(0.45, mine.armed ? '#22D3EE' : '#FACC15');
  ledGrad.addColorStop(1, 'rgba(34, 211, 238, 0)');
  ctx.fillStyle = ledGrad;
  ctx.beginPath();
  ctx.arc(0, 0, ledR * 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawDecoyFlare(
  ctx: CanvasRenderingContext2D,
  decoy: RoyaleDecoyState,
  nowMs: number
): void {
  const pulse = (nowMs * 0.0022) % 1;
  const pulse2 = (pulse + 0.5) % 1;

  ctx.save();
  ctx.translate(decoy.x, decoy.y);

  // Double expanding acoustic sonar rings
  for (const p of [pulse, pulse2]) {
    ctx.strokeStyle = `rgba(251, 146, 60, ${((1 - p) * decoy.lifePct * 0.78).toFixed(3)})`;
    ctx.lineWidth = 3 * (1 - p * 0.5);
    ctx.beginPath();
    ctx.arc(0, 0, 14 + p * 86, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Warm flare illumination pool
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 32);
  glow.addColorStop(0, `rgba(254, 240, 138, ${(decoy.lifePct * 0.85).toFixed(3)})`);
  glow.addColorStop(0.45, `rgba(249, 115, 22, ${(decoy.lifePct * 0.45).toFixed(3)})`);
  glow.addColorStop(1, 'rgba(249, 115, 22, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 32, 0, Math.PI * 2);
  ctx.fill();

  // Red/amber flare canister resting on ground
  ctx.save();
  ctx.rotate(-0.45);
  ctx.fillStyle = '#B91C1C';
  ctx.strokeStyle = '#18181B';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(-8, -3.2, 14, 6.4, 2);
  ctx.fill();
  ctx.stroke();

  // Bright sputtering tip
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(7, 0, 3.6 + Math.sin(nowMs * 0.04) * 0.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

function drawSupplyTelegraph(
  ctx: CanvasRenderingContext2D,
  telegraph: RoyaleSupplyTelegraph,
  nowMs: number,
  atlas: TextureAtlas
): void {
  const p = Math.max(0, Math.min(1, telegraph.progress));
  const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.012);

  ctx.save();
  ctx.translate(telegraph.x, telegraph.y);

  // Tactical landing zone beacon rings on the ground
  const outerR = 46 - p * 10;
  ctx.fillStyle = `rgba(239, 68, 68, ${(0.08 + pulse * 0.12).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(0, 0, outerR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = `rgba(248, 113, 113, ${(0.55 + pulse * 0.4).toFixed(3)})`;
  ctx.lineWidth = 2.6;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, outerR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Ground landing crosshairs
  ctx.strokeStyle = 'rgba(254, 202, 202, 0.72)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-16, 0);
  ctx.lineTo(-6, 0);
  ctx.moveTo(6, 0);
  ctx.lineTo(16, 0);
  ctx.moveTo(0, -16);
  ctx.lineTo(0, -6);
  ctx.moveTo(0, 6);
  ctx.lineTo(0, 16);
  ctx.stroke();

  // Shrinking ground shadow beneath descending crate
  const shadowR = 10 + p * 16;
  ctx.fillStyle = `rgba(0, 0, 0, ${(0.12 + p * 0.30).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(0, 4, shadowR, shadowR * 0.7, 0, 0, Math.PI * 2);
  ctx.fill();

  // Descending supply crate + military canvas parachute canopy
  const altitude = (1 - p) * 145;
  const sway = Math.sin(nowMs * 0.005) * (1 - p) * 10;
  const crateScale = 0.72 + p * 0.28;

  ctx.save();
  ctx.translate(sway, -altitude);
  ctx.scale(crateScale, crateScale);

  // Shroud cords connecting crate to canopy
  const canopyY = -30;
  ctx.strokeStyle = 'rgba(245, 245, 244, 0.72)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-9, -6);
  ctx.lineTo(-22, canopyY + 4);
  ctx.moveTo(9, -6);
  ctx.lineTo(22, canopyY + 4);
  ctx.moveTo(-4, -6);
  ctx.lineTo(-8, canopyY + 2);
  ctx.moveTo(4, -6);
  ctx.lineTo(8, canopyY + 2);
  ctx.stroke();

  // Supply crate body
  ctx.fillStyle = atlas.woodPattern ?? '#92400E';
  ctx.strokeStyle = '#FACC15';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-12, -12, 24, 24, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FACC15';
  ctx.fillRect(-10, -2.5, 20, 5);

  // Parachute canopy dome (shrinks away right as crate touches down)
  const canopyAlpha = Math.max(0, Math.min(1, (1 - p) * 4));
  if (canopyAlpha > 0.02) {
    ctx.save();
    ctx.globalAlpha = canopyAlpha;
    const chuteGrad = ctx.createLinearGradient(0, canopyY - 18, 0, canopyY + 6);
    chuteGrad.addColorStop(0, '#F5F5F4');
    chuteGrad.addColorStop(0.6, '#E7D7B5');
    chuteGrad.addColorStop(1, '#B45309');
    ctx.fillStyle = chuteGrad;
    ctx.strokeStyle = '#451A03';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, canopyY + 4, 24, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Canopy panel ribs
    ctx.strokeStyle = 'rgba(120, 53, 15, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-8, canopyY + 4);
    ctx.quadraticCurveTo(-9, canopyY - 12, 0, canopyY - 20);
    ctx.moveTo(8, canopyY + 4);
    ctx.quadraticCurveTo(9, canopyY - 12, 0, canopyY - 20);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
  ctx.restore();
}

// ============================================================================
// CUSTOM ILLUSTRATED POWERUP EMBLEMS (NO GENERIC TEXT CIRCLES)
// ============================================================================

function drawPickupEmblem(
  ctx: CanvasRenderingContext2D,
  kind: RoyalePickupKind,
  accent: string,
  light: string
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (kind) {
    case 'sniper': {
      // Precision optical scope reticle + rangefinder ticks + glowing crimson laser dot
      ctx.strokeStyle = light;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(-4.5, 0);
      ctx.moveTo(4.5, 0);
      ctx.lineTo(14, 0);
      ctx.moveTo(0, -14);
      ctx.lineTo(0, -4.5);
      ctx.moveTo(0, 4.5);
      ctx.lineTo(0, 14);
      ctx.stroke();

      // Fine mil-dot ticks
      ctx.strokeStyle = light;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-7.5, -2);
      ctx.lineTo(-7.5, 2);
      ctx.moveTo(7.5, -2);
      ctx.lineTo(7.5, 2);
      ctx.stroke();

      // Glowing red laser dot center
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, 1.3, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'emp_mine': {
      // Bolted octagonal EMP mine disc with bright central lightning bolt
      ctx.fillStyle = 'rgba(34, 211, 238, 0.16)';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 4 perimeter sensor studs
      ctx.fillStyle = light;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 11.5, Math.sin(a) * 11.5, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp lightning bolt icon
      ctx.fillStyle = light;
      ctx.beginPath();
      ctx.moveTo(2, -8.5);
      ctx.lineTo(-5.5, 1);
      ctx.lineTo(-0.5, 1);
      ctx.lineTo(-2.5, 8.5);
      ctx.lineTo(5.5, -1);
      ctx.lineTo(0.5, -1);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'decoy_flare': {
      // Angled burning signal flare canister + bright flame + radiating sonar waves
      ctx.save();
      ctx.translate(-2, 2);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = accent;
      ctx.strokeStyle = light;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(-8, -3, 12, 6, 1.6);
      ctx.fill();
      ctx.stroke();

      // Glowing flame tip
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.moveTo(4, -3);
      ctx.quadraticCurveTo(10, -4, 12, 0);
      ctx.quadraticCurveTo(10, 4, 4, 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Radiating radar wave arcs at top-right
      ctx.strokeStyle = light;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(5, -5, 5, -Math.PI * 0.65, Math.PI * 0.15);
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(5, -5, 9, -Math.PI * 0.65, Math.PI * 0.15);
      ctx.stroke();
      break;
    }

    case 'shield': {
      // Sculpted 3D kite energy shield crest with metallic specular facet
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(10, -7.5);
      ctx.lineTo(9, 1.5);
      ctx.quadraticCurveTo(8, 8.5, 0, 12.5);
      ctx.quadraticCurveTo(-8, 8.5, -9, 1.5);
      ctx.lineTo(-10, -7.5);
      ctx.closePath();

      const shieldGrad = ctx.createLinearGradient(-10, -12, 10, 12);
      shieldGrad.addColorStop(0, light);
      shieldGrad.addColorStop(0.45, accent);
      shieldGrad.addColorStop(1, '#0284C7');
      ctx.fillStyle = shieldGrad;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Left sunlit facet sheen
      ctx.beginPath();
      ctx.moveTo(0, -9.5);
      ctx.lineTo(-7.5, -6);
      ctx.lineTo(-6.8, 1);
      ctx.quadraticCurveTo(-6, 6, 0, 9.5);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fill();
      break;
    }

    case 'ricochet': {
      // Multi-bounce ricochet trajectory rebounding off twin wall bumper bars
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-11, -10);
      ctx.lineTo(11, -10);
      ctx.moveTo(-11, 10);
      ctx.lineTo(11, 10);
      ctx.stroke();

      // Zig-zag bounce laser path
      ctx.strokeStyle = light;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-10, 4);
      ctx.lineTo(-3, -7.5);
      ctx.lineTo(4, 7.5);
      ctx.lineTo(10, -2.5);
      ctx.stroke();

      // Arrowhead at end
      ctx.fillStyle = light;
      ctx.beginPath();
      ctx.moveTo(12, -5.5);
      ctx.lineTo(6.5, -3);
      ctx.lineTo(11, 0.5);
      ctx.closePath();
      ctx.fill();

      // Bright impact sparks at bounce points
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.arc(-3, -7.5, 2.4, 0, Math.PI * 2);
      ctx.arc(4, 7.5, 2.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'overdrive': {
      // Twin stacked turbo speed chevrons pointing right with electric lime shine
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-9, -8);
      ctx.lineTo(-1.5, 0);
      ctx.lineTo(-9, 8);
      ctx.stroke();

      ctx.strokeStyle = light;
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(-0.5, -9);
      ctx.lineTo(8.5, 0);
      ctx.lineTo(-0.5, 9);
      ctx.stroke();

      // Speed trail spark lines
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-12.5, -3);
      ctx.lineTo(-9.5, -3);
      ctx.moveTo(-12.5, 3);
      ctx.lineTo(-9.5, 3);
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

function drawPickup(
  ctx: CanvasRenderingContext2D,
  pickup: RoyalePickupState,
  nowMs: number
): void {
  const palette = PICKUP_PALETTE[pickup.kind];
  const phase = (pickup.x * 0.017 + pickup.y * 0.013) % (Math.PI * 2);
  const bobY = Math.sin(nowMs * 0.0048 + phase) * 3.2;
  const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.0065 + phase);
  const r = pickup.isSupplyDrop ? 24 : 21;

  ctx.save();
  ctx.translate(pickup.x, pickup.y);

  // 1. Soft pulsing ground glow pad
  const padGrad = ctx.createRadialGradient(0, 2, 4, 0, 2, r + 14);
  padGrad.addColorStop(0, palette.glow);
  padGrad.addColorStop(0.65, pickup.isSupplyDrop ? 'rgba(250, 204, 21, 0.22)' : 'rgba(0, 0, 0, 0)');
  padGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = padGrad;
  ctx.beginPath();
  ctx.arc(0, 2, r + 14, 0, Math.PI * 2);
  ctx.fill();

  // Animated expanding pulse ring on the ground
  ctx.strokeStyle = pickup.isSupplyDrop ? '#FACC15' : palette.accent;
  ctx.globalAlpha = 0.25 + 0.35 * (1 - pulse);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 2, r + 2 + pulse * 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Ground drop shadow (shrinks slightly as medallion floats up)
  const shadowScale = 1 - bobY * 0.025;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
  ctx.beginPath();
  ctx.ellipse(2, 9, r * 0.85 * shadowScale, r * 0.52 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Floating beveled armored tactical medallion
  ctx.save();
  ctx.translate(0, bobY);

  // Supply drop rotating golden halo ring
  if (pickup.isSupplyDrop) {
    ctx.save();
    ctx.rotate(nowMs * 0.0018);
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.arc(0, 0, r + 4.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Outer beveled titanium octagon/circle base
  const outerGrad = ctx.createLinearGradient(-r, -r, r, r);
  outerGrad.addColorStop(0, '#334155');
  outerGrad.addColorStop(0.5, '#1C1917');
  outerGrad.addColorStop(1, '#0C0A09');
  ctx.fillStyle = outerGrad;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // Colored inner energy recess
  const innerGrad = ctx.createRadialGradient(-4, -5, 2, 0, 0, r - 4);
  innerGrad.addColorStop(0, palette.dark);
  innerGrad.addColorStop(1, '#111317');
  ctx.fillStyle = innerGrad;
  ctx.beginPath();
  ctx.arc(0, 0, r - 3.5, 0, Math.PI * 2);
  ctx.fill();

  // Crisp colored accent ring + top-left metallic sheen
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, r - 1.5, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, r - 4.5, -Math.PI * 0.85, -Math.PI * 0.15);
  ctx.stroke();

  // Crisp outer silhouette stroke
  ctx.strokeStyle = '#09090B';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  // 3. Illustrated vector emblem inside
  drawPickupEmblem(ctx, pickup.kind, palette.accent, palette.light);

  ctx.restore();
  ctx.restore();
}

// ============================================================================
// TANK COMBAT OVERLAYS (SHIELD, EMP ARCS, OVERDRIVE, SNIPER GLINT)
// ============================================================================

function drawLensFlare(ctx: CanvasRenderingContext2D, x: number, y: number, nowMs: number): void {
  const pulse = 0.8 + 0.25 * Math.sin(nowMs * 0.02);
  ctx.save();
  ctx.translate(x, y);

  // Outer crimson optical halo
  const halo = ctx.createRadialGradient(0, 0, 1, 0, 0, 18 * pulse);
  halo.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
  halo.addColorStop(0.28, 'rgba(248, 113, 113, 0.85)');
  halo.addColorStop(0.65, 'rgba(239, 68, 68, 0.28)');
  halo.addColorStop(1, 'rgba(239, 68, 68, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, 18 * pulse, 0, Math.PI * 2);
  ctx.fill();

  // Crisp 4-point anamorphic lens glint spikes
  ctx.fillStyle = '#FFFFFF';
  for (const [rx, ry] of [
    [16 * pulse, 2.2],
    [2.2, 11 * pulse],
  ]) {
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.lineTo(0, -ry);
    ctx.lineTo(rx, 0);
    ctx.lineTo(0, ry);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawTankOverlays(
  ctx: CanvasRenderingContext2D,
  entity: EntityState,
  isLocal: boolean,
  isKillLeader: boolean,
  solidPolys: ReadonlyArray<ReadonlyArray<Vec2>>,
  nowMs: number,
  helpers: RoyaleDrawHelpers
): void {
  const r = entity.radius ?? 19;

  // Kill Leader sculpted matte-gold crown (reuses Tank Fight's drawVictoryCrown)
  if (isKillLeader) {
    ctx.save();
    ctx.translate(entity.x, entity.y);
    const bobY = Math.sin(nowMs * 0.0045) * 2.2;
    helpers.drawVictoryCrown(-(r + 22) + bobY, 1);
    ctx.restore();
  }

  // Translucent hexagonal energy shield bubble
  if (entity.hasShield) {
    const shieldR = r + 10;
    const spin = nowMs * 0.0014;
    ctx.save();
    ctx.translate(entity.x, entity.y);

    const bubbleGrad = ctx.createRadialGradient(-4, -5, 4, 0, 0, shieldR);
    bubbleGrad.addColorStop(0, 'rgba(186, 230, 253, 0.05)');
    bubbleGrad.addColorStop(0.75, 'rgba(56, 189, 248, 0.16)');
    bubbleGrad.addColorStop(1, 'rgba(103, 232, 249, 0.42)');
    ctx.fillStyle = bubbleGrad;
    ctx.beginPath();
    ctx.arc(0, 0, shieldR, 0, Math.PI * 2);
    ctx.fill();

    // Rotating outer energy segments
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.9)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const a0 = spin + (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(0, 0, shieldR, a0, a0 + 1.35);
      ctx.stroke();
    }

    // Specular bubble glint
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, shieldR - 2.5, -Math.PI * 0.78, -Math.PI * 0.42);
    ctx.stroke();
    ctx.restore();
  }

  // Overdrive volt-lime speed aura
  if ((entity.overdrivePct ?? 0) > 0) {
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.02);
    ctx.save();
    ctx.translate(entity.x, entity.y);
    ctx.strokeStyle = `rgba(163, 230, 53, ${(0.45 + 0.35 * pulse).toFixed(3)})`;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Crackling EMP electric arcs when slowed
  if ((entity.empSlowPct ?? 0) > 0) {
    ctx.save();
    ctx.translate(entity.x, entity.y);
    ctx.strokeStyle = '#67E8F9';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.65 + 0.35 * Math.sin(nowMs * 0.022);

    const baseSpin = nowMs * 0.004;
    for (let arc = 0; arc < 3; arc++) {
      const a0 = baseSpin + (arc * Math.PI * 2) / 3;
      const arcR = r + 8;
      ctx.beginPath();
      for (let step = 0; step <= 4; step++) {
        const a = a0 + step * 0.24;
        const jitter = step === 0 || step === 4 ? 0 : (step % 2 === 0 ? 4 : -4);
        const px = Math.cos(a) * (arcR + jitter);
        const py = Math.sin(a) * (arcR + jitter);
        if (step === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // Overheat radial warning arc
  if (entity.overheatPct && entity.overheatPct > 0) {
    ctx.save();
    const hot = entity.overheatPct > 0.65;
    ctx.strokeStyle = hot ? '#EF4444' : '#FB923C';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(
      entity.x,
      entity.y,
      r + 12,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * Math.min(1, entity.overheatPct)
    );
    ctx.stroke();
    ctx.restore();
  }

  // Spotted indicator badge when revealed inside a bush
  if (entity.inBush && entity.spotted && isLocal) {
    ctx.save();
    ctx.font = '700 10px Inter, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(69, 26, 3, 0.90)';
    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(entity.x - 34, entity.y - r - 38, 68, 18, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FDE68A';
    ctx.fillText('! SPOTTED', entity.x, entity.y - r - 29);
    ctx.restore();
  }

  // Sniper stationary lock laser (local player) or optical scope glint (enemies)
  if (entity.sniperAimLocked) {
    const muzzleX = entity.x + Math.cos(entity.angle) * (r + 8);
    const muzzleY = entity.y + Math.sin(entity.angle) * (r + 8);
    if (isLocal) {
      const trace = traceSniperLaser(
        muzzleX,
        muzzleY,
        entity.angle,
        ROYALE_CONFIG.sniperBulletRange,
        ROYALE_CONFIG.sniperLaserBouncePreviewPx,
        solidPolys
      );
      trace.segments.forEach((segment, index) => {
        ctx.save();
        ctx.lineCap = 'round';
        if (index === 0) {
          // Outer crimson laser glow
          ctx.strokeStyle = 'rgba(239, 68, 68, 0.35)';
          ctx.lineWidth = 7;
          ctx.beginPath();
          ctx.moveTo(segment.x1, segment.y1);
          ctx.lineTo(segment.x2, segment.y2);
          ctx.stroke();

          // Sharp hot white-red laser core
          ctx.strokeStyle = '#FCA5A5';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(segment.x1, segment.y1);
          ctx.lineTo(segment.x2, segment.y2);
          ctx.stroke();
        } else {
          // Dashed bounce preview stub
          ctx.strokeStyle = 'rgba(248, 113, 113, 0.65)';
          ctx.lineWidth = 2.2;
          ctx.setLineDash([7, 5]);
          ctx.beginPath();
          ctx.moveTo(segment.x1, segment.y1);
          ctx.lineTo(segment.x2, segment.y2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      });

      if (trace.hitPoint) {
        ctx.save();
        const dotGrad = ctx.createRadialGradient(
          trace.hitPoint.x,
          trace.hitPoint.y,
          0.5,
          trace.hitPoint.x,
          trace.hitPoint.y,
          9
        );
        dotGrad.addColorStop(0, '#FFFFFF');
        dotGrad.addColorStop(0.4, '#EF4444');
        dotGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = dotGrad;
        ctx.beginPath();
        ctx.arc(trace.hitPoint.x, trace.hitPoint.y, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else {
      drawLensFlare(ctx, muzzleX, muzzleY, nowMs);
    }
  }
}

// ============================================================================
// LAYERED ORGANIC BUSHES (TACTILE TABLETOP FOLIAGE CANOPIES)
// ============================================================================

function drawBushes(
  ctx: CanvasRenderingContext2D,
  localTank: EntityState | undefined,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): void {
  for (let bIdx = 0; bIdx < ROYALE_BUSHES.length; bIdx++) {
    const bush = ROYALE_BUSHES[bIdx];
    const r = bush.radius;
    if (
      bush.x + r + 20 < minX ||
      bush.x - r - 20 > maxX ||
      bush.y + r + 20 < minY ||
      bush.y - r - 20 > maxY
    ) {
      continue;
    }

    const localInside = Boolean(
      localTank &&
        localTank.hp !== 0 &&
        Math.hypot(localTank.x - bush.x, localTank.y - bush.y) < r + 28
    );

    ctx.save();
    ctx.translate(bush.x, bush.y);
    ctx.globalAlpha = localInside ? 0.44 : 0.92;

    // 1. Soft tabletop drop shadow under canopy
    ctx.fillStyle = 'rgba(12, 24, 10, 0.30)';
    ctx.beginPath();
    ctx.arc(5, 7, r * 0.94, 0, Math.PI * 2);
    ctx.fill();

    // 2. Deep shadow foliage ring (7 overlapping outer lobes)
    const baseRot = (bIdx * 1.13) % (Math.PI * 2);
    ctx.fillStyle = '#14532D';
    for (let i = 0; i < 7; i++) {
      const a = baseRot + (i * Math.PI * 2) / 7;
      const dist = r * (0.42 + (i % 2) * 0.08);
      ctx.beginPath();
      ctx.ellipse(
        Math.cos(a) * dist,
        Math.sin(a) * dist,
        r * 0.46,
        r * 0.37,
        a,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // 3. Mid-tone emerald leafy clusters (6 lobes)
    ctx.fillStyle = '#2E6F2D';
    for (let i = 0; i < 6; i++) {
      const a = baseRot + 0.35 + (i * Math.PI * 2) / 6;
      const dist = r * 0.34;
      ctx.beginPath();
      ctx.ellipse(
        Math.cos(a) * dist - 2,
        Math.sin(a) * dist - 2,
        r * 0.41,
        r * 0.32,
        a + 0.4,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // 4. Center lush crown + sunlit top-left leaf highlights
    ctx.fillStyle = '#3F8632';
    ctx.beginPath();
    ctx.arc(-3, -3, r * 0.46, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(146, 206, 86, 0.46)';
    for (let i = 0; i < 4; i++) {
      const a = -Math.PI * 0.9 + i * 0.55;
      ctx.beginPath();
      ctx.ellipse(
        Math.cos(a) * r * 0.36 - 4,
        Math.sin(a) * r * 0.36 - 4,
        r * 0.24,
        r * 0.16,
        a,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // Crisp subtle dark botanical edge definition
    ctx.strokeStyle = 'rgba(10, 32, 16, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }
}

// ============================================================================
// FIERY STORM ZONE OVERLAY
// ============================================================================

function drawStormZone(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
  nowMs: number
): void {
  const zone = snapshot.royaleState?.zone;
  if (!zone) return;

  const curR = Math.max(0, zone.currentRadius);
  const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.006);

  ctx.save();
  // Oversized exterior mask so storm tint always covers off-edge viewports
  ctx.fillStyle = 'rgba(180, 42, 12, 0.22)';
  ctx.beginPath();
  ctx.rect(-1200, -1200, ROYALE_WIDTH + 2400, ROYALE_HEIGHT + 2400);
  ctx.arc(zone.currentX, zone.currentY, curR, 0, Math.PI * 2, true);
  ctx.fill('evenodd');

  if (curR > 2) {
    // Wide molten firestorm haze band along the boundary
    ctx.strokeStyle = `rgba(234, 88, 12, ${(0.24 + 0.12 * pulse).toFixed(3)})`;
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(zone.currentX, zone.currentY, curR + 10, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp glowing orange-red energy wall
    ctx.strokeStyle = zone.shrinking ? '#FB923C' : '#F97316';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(zone.currentX, zone.currentY, curR, 0, Math.PI * 2);
    ctx.stroke();

    // Animated swirling heat-wave embers orbiting the firewall
    ctx.save();
    ctx.translate(zone.currentX, zone.currentY);
    ctx.rotate(nowMs * 0.00025);
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.65)';
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 28]);
    ctx.beginPath();
    ctx.arc(0, 0, curR + 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Next safe zone preview ring
  if (!zone.shrinking && zone.phaseTimeLeftSec > 0 && zone.nextRadius > 0) {
    ctx.beginPath();
    ctx.arc(zone.nextX, zone.nextY, zone.nextRadius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.82)';
    ctx.setLineDash([14, 10]);
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.restore();
}

// ============================================================================
// SCREEN-SPACE TABLETOP MINIMAP & ACOUSTIC INDICATORS
// ============================================================================

function drawMinimap(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
  localId: string | null,
  viewHeight: number
): void {
  const state = snapshot.royaleState;
  if (!state) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const compact = viewHeight < 480;
  const width = compact ? 124 : 154;
  const height = compact ? 80 : 100;
  const x = 12;
  const y = 48;

  // Tabletop dark frame matching HudOverlay (#181715 / #3A3631)
  ctx.fillStyle = 'rgba(24, 23, 21, 0.84)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 11);
  ctx.fill();
  ctx.stroke();

  const pad = 4;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const sx = innerW / state.worldWidth;
  const sy = innerH / state.worldHeight;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + pad, y + pad, innerW, innerH, 7);
  ctx.clip();

  ctx.translate(x + pad, y + pad);
  ctx.scale(sx, sy);

  // Canyon floor silhouette
  ctx.beginPath();
  ROYALE_RIM_VERTICES.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  });
  ctx.closePath();
  ctx.fillStyle = '#B8A878';
  ctx.fill();

  // Subtle biome tints clipped inside rim
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(93, 138, 51, 0.50)';
  ctx.fillRect(100, 1100, 1320, 1060);
  ctx.fillStyle = 'rgba(100, 116, 139, 0.55)';
  ctx.fillRect(1920, 80, 1420, 960);

  // Oasis water pools
  ctx.fillStyle = '#0891B2';
  for (const pool of ROYALE_WATER_ZONES) {
    ctx.beginPath();
    pool.points.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fill();
  }

  // Major cover obstacles for tactical minimap reading
  ctx.fillStyle = 'rgba(42, 36, 30, 0.72)';
  for (const obs of ROYALE_OBSTACLES) {
    ctx.beginPath();
    obs.points.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fill();
  }

  // Storm exterior shading on minimap
  ctx.fillStyle = 'rgba(220, 38, 38, 0.28)';
  ctx.beginPath();
  ctx.rect(0, 0, state.worldWidth, state.worldHeight);
  ctx.arc(
    state.zone.currentX,
    state.zone.currentY,
    Math.max(0, state.zone.currentRadius),
    0,
    Math.PI * 2,
    true
  );
  ctx.fill('evenodd');
  ctx.restore();

  // Canyon rim outline
  ctx.beginPath();
  ROYALE_RIM_VERTICES.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  });
  ctx.closePath();
  ctx.strokeStyle = 'rgba(231, 215, 181, 0.85)';
  ctx.lineWidth = 2.2 / sx;
  ctx.stroke();

  // Safe zone circles
  ctx.beginPath();
  ctx.arc(state.zone.currentX, state.zone.currentY, Math.max(0, state.zone.currentRadius), 0, Math.PI * 2);
  ctx.strokeStyle = '#FB923C';
  ctx.lineWidth = 2.6 / sx;
  ctx.stroke();

  if (state.zone.nextRadius > 0) {
    ctx.beginPath();
    ctx.arc(state.zone.nextX, state.zone.nextY, state.zone.nextRadius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
    ctx.lineWidth = 2 / sx;
    ctx.setLineDash([7 / sx, 6 / sx]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Color-coded pickup pips
  for (const pickup of state.pickups) {
    ctx.fillStyle = pickup.isSupplyDrop ? '#FACC15' : PICKUP_PALETTE[pickup.kind].accent;
    ctx.beginPath();
    ctx.arc(pickup.x, pickup.y, pickup.isSupplyDrop ? 42 : 28, 0, Math.PI * 2);
    ctx.fill();
  }

  // Radar pings (gunshots, sniper reveals, supply drops, sonar pulse)
  for (const ping of state.radarPings) {
    const life = Math.max(0.2, ping.ttlMs / Math.max(1, ping.maxTtlMs));
    ctx.save();
    ctx.globalAlpha = life;
    ctx.fillStyle =
      ping.kind === 'supply' ? '#FACC15' : ping.kind === 'decoy' ? '#FB923C' : '#F43F5E';
    ctx.beginPath();
    ctx.arc(ping.x, ping.y, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 2.2 / sx;
    ctx.beginPath();
    ctx.arc(ping.x, ping.y, 44 + (1 - life) * 110, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Local tank directional arrow
  const local = snapshot.entities.find(
    (entity) => entity.kind === 'tank' && entity.ownerId === localId
  );
  if (local && local.hp !== 0) {
    ctx.save();
    ctx.translate(local.x, local.y);
    ctx.rotate(local.angle);
    ctx.fillStyle = '#4ADE80';
    ctx.strokeStyle = '#052E16';
    ctx.lineWidth = 2.2 / sx;
    ctx.beginPath();
    ctx.moveTo(82, 0);
    ctx.lineTo(-56, -54);
    ctx.lineTo(-28, 0);
    ctx.lineTo(-56, 54);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
  ctx.restore();
}

function drawAcousticIndicators(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = ctx.canvas.width / dpr;
  const height = ctx.canvas.height / dpr;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const visible = snapshot.royaleState?.radarPings ?? [];

  for (const ping of visible) {
    if (ping.kind !== 'shot' && ping.kind !== 'sniper' && ping.kind !== 'decoy') continue;
    if (ping.x >= minX && ping.x <= maxX && ping.y >= minY && ping.y <= maxY) continue;

    const dx = ping.x - centerX;
    const dy = ping.y - centerY;
    const worldScaleX = width / Math.max(1, maxX - minX);
    const worldScaleY = height / Math.max(1, maxY - minY);
    let sx = dx * worldScaleX;
    let sy = dy * worldScaleY;
    const magnitude = Math.hypot(sx, sy) || 1;
    sx /= magnitude;
    sy /= magnitude;
    const edgeX = Math.min((width / 2 - 22) / Math.max(0.001, Math.abs(sx)), Infinity);
    const edgeY = Math.min((height / 2 - 22) / Math.max(0.001, Math.abs(sy)), Infinity);
    const distance = Math.min(edgeX, edgeY);
    const x = width / 2 + sx * distance;
    const y = height / 2 + sy * distance;
    const angle = Math.atan2(sy, sx);
    const alpha = Math.max(0.22, ping.ttlMs / Math.max(1, ping.maxTtlMs));
    const color =
      ping.kind === 'decoy' ? '#FB923C' : ping.kind === 'sniper' ? '#EF4444' : '#F87171';

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalAlpha = alpha;

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, 11, -0.72, 0.72);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(4, -5.5);
    ctx.lineTo(4, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// ============================================================================
// MAIN ROYALE RENDERER
// ============================================================================

export function drawRoyale(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
  localPlayerId: string | null,
  players: PlayerInfo[],
  atlas: TextureAtlas,
  helpers: RoyaleDrawHelpers,
  dtSec: number
): void {
  const state = snapshot.royaleState;
  if (!state) return;

  const nowMs = performance.now();
  const transform = ctx.getTransform();
  const scale = Math.max(0.001, Math.abs(transform.a));
  const minX = -transform.e / scale;
  const minY = -transform.f / scale;
  const worldWidth = ctx.canvas.width / scale;
  const worldHeight = ctx.canvas.height / scale;
  const maxX = minX + worldWidth;
  const maxY = minY + worldHeight;

  // 0. Seamless canyon rock perimeter bleed
  atlas.drawBackdropBleed(ctx, 'royale', ctx.canvas.width, ctx.canvas.height);

  // 1. Baked 4-tile Tank Fight tabletop terrain + biomes + 3D cliffs & cover
  const tiles = atlas.getRoyaleTileCanvases();
  tiles.forEach((tile, index) => {
    const tileX = (index % 2) * 1700;
    const tileY = Math.floor(index / 2) * 1100;
    if (tileX + 1700 >= minX && tileX <= maxX && tileY + 1100 >= minY && tileY <= maxY) {
      ctx.drawImage(tile, tileX, tileY);
    }
  });

  // 2. Persistent world-space blast scorch craters
  helpers.drawScorches?.();

  // 3. Recessed industrial boost strips
  drawBoostStrips(ctx, nowMs);

  // 4. Dynamic Citadel shortcut gates (Tank Fight renderer)
  if (state.gates.length > 0) {
    helpers.drawShortcutGates(state.gates, nowMs);
  }

  // 5. Dynamic Foundry rotating gear (Tank Fight renderer)
  if (state.rotators.length > 0) {
    helpers.drawRotators(state.rotators, 'slate');
  }

  // 6. Ground tactical objects (wooden crates, fuel barrels, EMP mines, decoy flares, pickups)
  for (const crate of state.crates) {
    if (
      crate.x + crate.size < minX ||
      crate.x - crate.size > maxX ||
      crate.y + crate.size < minY ||
      crate.y - crate.size > maxY
    ) {
      continue;
    }
    drawCrate(ctx, crate, atlas);
  }

  for (const barrel of state.barrels) {
    drawBarrel(ctx, barrel, nowMs);
  }

  for (const mine of state.mines) {
    drawEmpMine(ctx, mine, nowMs);
  }

  for (const decoy of state.decoys) {
    drawDecoyFlare(ctx, decoy, nowMs);
  }

  for (const pickup of state.pickups) {
    if (
      pickup.x + 50 < minX ||
      pickup.x - 50 > maxX ||
      pickup.y + 50 < minY ||
      pickup.y - 50 > maxY
    ) {
      continue;
    }
    drawPickup(ctx, pickup, nowMs);
  }

  // 7. Tanks & Tank Fight projectiles
  const solidPolys = getSolidPolygons(snapshot);
  const localTank = snapshot.entities.find(
    (entity) =>
      entity.kind === 'tank' &&
      (entity.ownerId === localPlayerId || entity.id === localPlayerId)
  );

  for (const entity of snapshot.entities) {
    if (entity.kind !== 'tank' || entity.hp === 0) continue;
    const ownerId = entity.ownerId ?? entity.id;
    const isLocal = ownerId === localPlayerId;
    ctx.save();
    if (entity.inBush && isLocal) {
      ctx.globalAlpha = 0.72;
    }
    helpers.drawTank(
      entity,
      players.find((player) => player.id === ownerId)
    );
    ctx.restore();

    drawTankOverlays(
      ctx,
      entity,
      isLocal,
      state.killLeaderId === ownerId,
      solidPolys,
      nowMs,
      helpers
    );
  }

  for (const entity of snapshot.entities) {
    if (entity.kind !== 'bullet') continue;
    helpers.drawBullet(entity);
  }

  // 8. Layered organic stealth bushes (fade cleanly when local tank is inside)
  drawBushes(ctx, localTank, minX, minY, maxX, maxY);

  // 9. Descending supply-drop parachutes (rendered above bushes & tanks)
  for (const telegraph of state.supplyTelegraphs) {
    drawSupplyTelegraph(ctx, telegraph, nowMs, atlas);
  }

  // 10. World-space particle bursts (explosions, splinters, EMP rings, shield shatters)
  helpers.updateAndDrawParticles(dtSec);

  // 11. Fiery storm zone boundary & exterior haze
  drawStormZone(ctx, snapshot, nowMs);

  // 12. Screen-space acoustic indicators & tabletop minimap
  drawAcousticIndicators(ctx, snapshot, minX, minY, maxX, maxY);
  drawMinimap(
    ctx,
    snapshot,
    localPlayerId,
    ctx.canvas.height / Math.min(window.devicePixelRatio || 1, 2)
  );
}
