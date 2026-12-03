import {
  ROYALE_BUSHES,
  ROYALE_BOOST_STRIPS,
  ROYALE_CONFIG,
  ROYALE_OBSTACLES,
  ROYALE_RIM_VERTICES,
  ROYALE_WIDTH,
  ROYALE_HEIGHT,
  buildRimWallPolygons,
  traceSniperLaser,
  type EntityState,
  type GameSnapshot,
  type PlayerInfo,
  type RoyalePickupKind,
  type Vec2,
} from '@action24/shared';
import type { TextureAtlas } from './TextureAtlas';

const PICKUP_LABELS: Record<RoyalePickupKind, string> = {
  sniper: 'SNP',
  emp_mine: 'EMP',
  decoy_flare: 'DCY',
  shield: 'SHD',
  ricochet: '3×',
  overdrive: 'OVR',
};

function drawPolygon(ctx: CanvasRenderingContext2D, points: ReadonlyArray<Vec2>): void {
  if (points.length < 3) return;
  ctx.beginPath();
  points.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  });
  ctx.closePath();
}

function getSolidPolygons(snapshot: GameSnapshot): Vec2[][] {
  const polygons = [...buildRimWallPolygons(ROYALE_RIM_VERTICES), ...ROYALE_OBSTACLES.map((obstacle) => [...obstacle.points])];
  for (const rotator of snapshot.royaleState?.rotators ?? []) {
    for (const polygon of rotator.localPolygons) {
      polygons.push(polygon.map((point) => ({
        x: rotator.pivot.x + point.x * Math.cos(rotator.angle) - point.y * Math.sin(rotator.angle),
        y: rotator.pivot.y + point.x * Math.sin(rotator.angle) + point.y * Math.cos(rotator.angle),
      })));
    }
  }
  for (const gate of snapshot.royaleState?.gates ?? []) {
    if (gate.phase === 'closed' || gate.phase === 'opening') polygons.push(gate.polygon);
  }
  for (const crate of snapshot.royaleState?.crates ?? []) {
    const half = crate.size / 2;
    polygons.push([
      {x:crate.x-half,y:crate.y-half},{x:crate.x+half,y:crate.y-half},
      {x:crate.x+half,y:crate.y+half},{x:crate.x-half,y:crate.y+half},
    ]);
  }
  return polygons;
}

function drawMinimap(ctx: CanvasRenderingContext2D, snapshot: GameSnapshot, localId: string | null): void {
  const state = snapshot.royaleState;
  if (!state) return;
  const transform = ctx.getTransform();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const width = 150;
  const height = 98;
  const x = ctx.canvas.width - width - 18;
  const y = 18;
  ctx.fillStyle = 'rgba(20,18,16,0.78)';
  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 10);
  ctx.fill();
  ctx.stroke();
  const sx = width / state.worldWidth;
  const sy = height / state.worldHeight;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx, sy);
  ctx.beginPath();
  ROYALE_RIM_VERTICES.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y); else ctx.lineTo(point.x, point.y);
  });
  ctx.closePath();
  ctx.fillStyle = 'rgba(197,145,78,0.55)';
  ctx.fill();
  ctx.strokeStyle = '#E7D7B5';
  ctx.lineWidth = 3 / sx;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(state.zone.currentX, state.zone.currentY, state.zone.currentRadius, 0, Math.PI * 2);
  ctx.strokeStyle = '#F8FAFC';
  ctx.lineWidth = 4 / sx;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(state.zone.nextX, state.zone.nextY, state.zone.nextRadius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(251,146,60,0.85)';
  ctx.setLineDash([12 / sx, 10 / sx]);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const pickup of state.pickups) {
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(pickup.x - 12, pickup.y - 12, 24, 24);
  }
  for (const ping of state.radarPings) {
    ctx.fillStyle = ping.kind === 'pulse' ? '#F43F5E' : ping.kind === 'supply' ? '#FACC15' : '#FB7185';
    ctx.globalAlpha = Math.max(0.25, ping.ttlMs / ping.maxTtlMs);
    ctx.beginPath();
    ctx.arc(ping.x, ping.y, 14, 0, Math.PI * 2);
    ctx.fill();
  }
  const local = snapshot.entities.find((entity) => entity.kind === 'tank' && entity.ownerId === localId);
  if (local) {
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#4ADE80';
    ctx.beginPath();
    ctx.arc(local.x, local.y, 25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();
  void transform;
}

export function drawRoyale(
  ctx: CanvasRenderingContext2D,
  snapshot: GameSnapshot,
  localPlayerId: string | null,
  players: PlayerInfo[],
  atlas: TextureAtlas,
  drawTank: (entity: EntityState, player: PlayerInfo | undefined) => void,
  dtSec: number
): void {
  const state = snapshot.royaleState;
  if (!state) return;
  const transform = ctx.getTransform();
  const scale = Math.max(0.001, Math.abs(transform.a));
  const minX = Math.max(0, -transform.e / scale);
  const minY = Math.max(0, -transform.f / scale);
  const maxX = minX + ctx.canvas.width / scale;
  const maxY = minY + ctx.canvas.height / scale;
  const tiles = atlas.getRoyaleTileCanvases();
  tiles.forEach((tile, index) => {
    const tileX = (index % 2) * 1700;
    const tileY = Math.floor(index / 2) * 1100;
    if (tileX + 1700 >= minX && tileX <= maxX && tileY + 1100 >= minY && tileY <= maxY) {
      ctx.drawImage(tile, tileX, tileY);
    }
  });

  for (const strip of ROYALE_BOOST_STRIPS) {
    ctx.save();
    ctx.translate(strip.x, strip.y);
    ctx.rotate(strip.angle);
    ctx.fillStyle = 'rgba(234,179,8,0.42)';
    ctx.fillRect(-strip.width / 2, -strip.height / 2, strip.width, strip.height);
    ctx.fillStyle = '#FDE68A';
    for (let x = -strip.width / 2 + 20; x < strip.width / 2 - 20; x += 42) {
      ctx.beginPath();
      ctx.moveTo(x, -18); ctx.lineTo(x + 18, 0); ctx.lineTo(x, 18);
      ctx.lineWidth = 5; ctx.strokeStyle = '#FFF7C2'; ctx.stroke();
    }
    ctx.restore();
  }

  for (const rotator of state.rotators) {
    for (const localPolygon of rotator.localPolygons) {
      const polygon = localPolygon.map((point) => ({
        x: rotator.pivot.x + point.x * Math.cos(rotator.angle) - point.y * Math.sin(rotator.angle),
        y: rotator.pivot.y + point.x * Math.sin(rotator.angle) + point.y * Math.cos(rotator.angle),
      }));
      drawPolygon(ctx, polygon);
      ctx.fillStyle = '#475569';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }
  for (const gate of state.gates) {
    drawPolygon(ctx, gate.polygon);
    ctx.fillStyle = gate.phase === 'open' ? 'rgba(45,212,191,0.12)' : 'rgba(14,116,144,0.82)';
    ctx.fill();
    ctx.strokeStyle = gate.phase === 'closing' ? '#FB923C' : '#67E8F9';
    ctx.lineWidth = 5;
    if (gate.phase === 'opening') ctx.setLineDash([12, 8]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  for (const crate of state.crates) {
    ctx.save(); ctx.translate(crate.x, crate.y); ctx.rotate(crate.angle);
    ctx.fillStyle = '#8B5E34'; ctx.fillRect(-crate.size / 2, -crate.size / 2, crate.size, crate.size);
    ctx.strokeStyle = '#D6A46C'; ctx.lineWidth = 5; ctx.strokeRect(-crate.size / 2 + 2, -crate.size / 2 + 2, crate.size - 4, crate.size - 4);
    ctx.beginPath(); ctx.moveTo(-crate.size / 2 + 8, -crate.size / 2 + 8); ctx.lineTo(crate.size / 2 - 8, crate.size / 2 - 8);
    ctx.moveTo(crate.size / 2 - 8, -crate.size / 2 + 8); ctx.lineTo(-crate.size / 2 + 8, crate.size / 2 - 8); ctx.stroke();
    ctx.restore();
  }
  for (const telegraph of state.supplyTelegraphs) {
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 120);
    ctx.save();
    ctx.globalAlpha = 0.45 + pulse * 0.45;
    ctx.strokeStyle = '#F87171';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(telegraph.x, telegraph.y, 26 + telegraph.progress * 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(248,113,113,${0.12 + pulse * 0.16})`;
    ctx.beginPath();
    ctx.arc(telegraph.x, telegraph.y, 20 + telegraph.progress * 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FCA5A5';
    ctx.beginPath();
    ctx.arc(telegraph.x, telegraph.y - 115 * (1 - telegraph.progress), 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (const barrel of state.barrels) {
    ctx.save(); ctx.translate(barrel.x, barrel.y);
    ctx.fillStyle = barrel.fusePct > 0 ? `rgba(255,${Math.floor(120 + 100 * Math.sin(performance.now()/70))},40,1)` : '#B91C1C';
    ctx.beginPath(); ctx.ellipse(0, 0, barrel.radius, barrel.radius * 1.25, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#FECACA'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#FEE2E2'; ctx.fillRect(-barrel.radius, -4, barrel.radius * 2, 8);
    ctx.restore();
  }
  for (const pickup of state.pickups) {
    ctx.save(); ctx.translate(pickup.x, pickup.y);
    const colors: Record<RoyalePickupKind, string> = { sniper:'#F87171',emp_mine:'#22D3EE',decoy_flare:'#FB923C',shield:'#67E8F9',ricochet:'#38BDF8',overdrive:'#A3E635' };
    ctx.shadowColor = colors[pickup.kind]; ctx.shadowBlur = 18;
    ctx.fillStyle = '#1C1917'; ctx.strokeStyle = colors[pickup.kind]; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, 23, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0; ctx.fillStyle = '#FFF'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(PICKUP_LABELS[pickup.kind], 0, 1); ctx.restore();
  }
  for (const mine of state.mines) {
    ctx.save(); ctx.translate(mine.x, mine.y);
    ctx.fillStyle = 'rgba(34,211,238,0.4)'; ctx.strokeStyle = '#67E8F9'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, mine.armed ? 12 : 12 + mine.armPct * 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  for (const decoy of state.decoys) {
    ctx.save(); ctx.globalAlpha = decoy.lifePct; ctx.strokeStyle = '#FB923C'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(decoy.x, decoy.y, 20 + (1 - decoy.lifePct) * 95, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }

  const solidPolys = getSolidPolygons(snapshot);
  for (const entity of snapshot.entities) {
    if (entity.kind === 'tank') {
      const ownerId = entity.ownerId ?? entity.id;
      ctx.save();
      if (entity.inBush && ownerId === localPlayerId) ctx.globalAlpha = 0.42;
      drawTank(entity, players.find((player) => player.id === ownerId));
      if (state.killLeaderId === ownerId) {
        ctx.fillStyle = '#FACC15'; ctx.font = 'bold 25px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('♛', entity.x, entity.y - 30);
      }
      if (entity.hasShield) {
        ctx.strokeStyle = 'rgba(34,211,238,0.9)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(entity.x, entity.y, (entity.radius ?? 19) + 10, 0, Math.PI * 2); ctx.stroke();
      }
      if (entity.overheatPct && entity.overheatPct > 0) {
        ctx.strokeStyle = '#FB923C'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(entity.x, entity.y, 29, -Math.PI/2, -Math.PI/2 + Math.PI*2*entity.overheatPct); ctx.stroke();
      }
      if (entity.sniperAimLocked) {
        if (ownerId === localPlayerId) {
          const x = entity.x + Math.cos(entity.angle) * 25;
          const y = entity.y + Math.sin(entity.angle) * 25;
          const trace = traceSniperLaser(x, y, entity.angle, ROYALE_CONFIG.sniperBulletRange, ROYALE_CONFIG.sniperLaserBouncePreviewPx, solidPolys);
          trace.segments.forEach((segment, index) => {
            ctx.save(); ctx.globalAlpha = index === 0 ? 0.9 : 0.55; ctx.strokeStyle = '#F87171'; ctx.lineWidth = index === 0 ? 2 : 3;
            ctx.shadowColor = '#EF4444'; ctx.shadowBlur = 12; ctx.beginPath(); ctx.moveTo(segment.x1,segment.y1); ctx.lineTo(segment.x2,segment.y2); ctx.stroke(); ctx.restore();
          });
        } else {
          ctx.save(); ctx.fillStyle = '#FECACA'; ctx.shadowColor = '#EF4444'; ctx.shadowBlur = 14; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center';
          ctx.fillText('✦', entity.x + Math.cos(entity.angle) * 28, entity.y + Math.sin(entity.angle) * 28); ctx.restore();
        }
      }
      ctx.restore();
    } else if (entity.kind === 'bullet') {
      ctx.save(); ctx.fillStyle = entity.color ?? '#FBBF24'; ctx.shadowColor = entity.color ?? '#FBBF24'; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(entity.x, entity.y, entity.radius ?? 5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
  }
  for (const bush of ROYALE_BUSHES) {
    ctx.save(); ctx.globalAlpha = 0.78;
    for (let i=0;i<6;i++) {
      const angle=(Math.PI*2*i)/6;
      ctx.fillStyle=i%2?'#166534':'#15803D';
      ctx.beginPath(); ctx.ellipse(bush.x+Math.cos(angle)*bush.radius*0.32,bush.y+Math.sin(angle)*bush.radius*0.27,bush.radius*0.48,bush.radius*0.36,angle,0,Math.PI*2); ctx.fill();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.fillStyle = 'rgba(234,88,12,0.16)';
  ctx.beginPath();
  ctx.rect(0, 0, ROYALE_WIDTH, ROYALE_HEIGHT);
  ctx.arc(state.zone.currentX, state.zone.currentY, Math.max(0,state.zone.currentRadius), 0, Math.PI * 2, true);
  ctx.fill('evenodd');
  if (!state.zone.shrinking && state.zone.phaseTimeLeftSec > 0) {
    ctx.beginPath(); ctx.arc(state.zone.nextX,state.zone.nextY,state.zone.nextRadius,0,Math.PI*2);
    ctx.strokeStyle='rgba(255,255,255,0.8)'; ctx.setLineDash([12,10]); ctx.lineWidth=3; ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.restore();
  drawMinimap(ctx,snapshot,localPlayerId);
  void dtSec;
}
