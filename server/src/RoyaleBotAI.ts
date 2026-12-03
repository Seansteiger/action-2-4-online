import {
  ROYALE_CONFIG,
  TANK_CONFIG,
  type GameSnapshot,
  type PlayerInfo,
  type PlayerInput,
} from '@action24/shared';

function normalizeAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export class RoyaleBotAI {
  computeInput(bot: PlayerInfo, snapshot: GameSnapshot, seq: number): PlayerInput {
    const self = snapshot.entities.find((entity) => entity.kind === 'tank' && entity.ownerId === bot.id);
    if (!self || !snapshot.royaleState) {
      return { seq, moveX: 0, moveY: 0, action: false };
    }

    const aliveTanks = snapshot.entities.filter(
      (entity) => entity.kind === 'tank' && entity.hp !== 0 && entity.ownerId !== bot.id
    );
    const closest = aliveTanks.sort(
      (a, b) => Math.hypot(a.x - self.x, a.y - self.y) - Math.hypot(b.x - self.x, b.y - self.y)
    )[0];
    const zone = snapshot.royaleState.zone;
    const outsideZone = Math.hypot(self.x - zone.currentX, self.y - zone.currentY) > zone.currentRadius - 150;
    let targetX = outsideZone ? zone.nextX : closest?.x ?? zone.nextX;
    let targetY = outsideZone ? zone.nextY : closest?.y ?? zone.nextY;

    if (!outsideZone) {
      const pickup = snapshot.royaleState.pickups
        .filter((item) => Math.hypot(item.x - self.x, item.y - self.y) < 500)
        .sort((a, b) => Math.hypot(a.x - self.x, a.y - self.y) - Math.hypot(b.x - self.x, b.y - self.y))[0];
      if (pickup && !closest) {
        targetX = pickup.x;
        targetY = pickup.y;
      }
    }

    const targetAngle = Math.atan2(targetY - self.y, targetX - self.x);
    const angleDelta = normalizeAngle(targetAngle - self.angle);
    const distance = Math.hypot(targetX - self.x, targetY - self.y);
    const targetInRange = closest
      ? Math.hypot(closest.x - self.x, closest.y - self.y) <= ROYALE_CONFIG.normalBulletRange
      : false;
    const aimAngle = closest ? Math.atan2(closest.y - self.y, closest.x - self.x) : targetAngle;
    const mineNearby = snapshot.royaleState.mines.some(
      (mine) => mine.armed && mine.ownerId !== bot.id && Math.hypot(mine.x - self.x, mine.y - self.y) < 180
    );
    const shouldUseGadget =
      self.gadget !== null &&
      self.gadget !== undefined &&
      (self.gadget === 'emp_mine' ? Boolean(closest && Math.hypot(closest.x - self.x, closest.y - self.y) < 190) : targetInRange);

    return {
      seq,
      moveX: Math.abs(angleDelta) > 0.12 ? Math.sign(angleDelta) : 0,
      moveY: outsideZone || mineNearby ? 1 : distance > 180 ? 1 : 0,
      action: targetInRange && Math.abs(normalizeAngle(aimAngle - self.angle)) < 0.45,
      fireAngle: aimAngle,
      gadget: shouldUseGadget,
    };
  }
}
