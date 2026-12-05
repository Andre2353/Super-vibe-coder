import type { World } from '../core/World';
import type { PlayerRuntime, ProjectileRuntime, Vector2 } from '../types';

/**
 * Renders distinct pixel-art silhouettes for all ranged projectiles,
 * cast muzzle flashes, and active shield-reflection auras.
 */
export function renderProjectilesAndSpecialVfx(
  ctx: CanvasRenderingContext2D,
  world: World,
  alpha: number
): void {
  // 1. Cast muzzle flash & shield reflect aura on players
  for (const player of world.players) {
    if (player.currentAction === 'ko') continue;
    renderPlayerSpecialAuras(ctx, player, world.tick);
  }

  // 2. Active projectiles with interpolated positions
  for (const proj of world.projectiles) {
    if (!proj.active) continue;
    const pos: Vector2 = {
      x: proj.previousPosition.x + (proj.position.x - proj.previousPosition.x) * alpha,
      y: proj.previousPosition.y + (proj.position.y - proj.previousPosition.y) * alpha,
    };
    renderSingleProjectile(ctx, proj, pos, world.tick);
  }
}

function renderPlayerSpecialAuras(
  ctx: CanvasRenderingContext2D,
  player: PlayerRuntime,
  tick: number
): void {
  const pos = player.physics.position;
  const facing = player.physics.facing;

  // Cast/Muzzle flash during startup
  if (player.combat.castFlashTicks > 0) {
    const mx = Math.round(pos.x + facing * 30);
    const my = Math.round(pos.y - 44);
    const radius = 10 + (player.combat.castFlashTicks % 3) * 4;
    ctx.save();
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = player.profile.accentColor;
    ctx.fillRect(mx - radius, my - radius, radius * 2, radius * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(mx - Math.round(radius * 0.45), my - Math.round(radius * 0.45), Math.round(radius * 0.9), Math.round(radius * 0.9));
    ctx.restore();
  }

  // Shield Reflector Aura (Cavalheiro)
  if (player.combat.reflectActiveTicks > 0) {
    const sx = Math.round(pos.x + facing * 22);
    const sy = Math.round(pos.y - 42);
    const pulse = 0.65 + Math.sin(tick * 0.45) * 0.25;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = '#6ce8ff';
    ctx.lineWidth = 4;
    ctx.strokeRect(sx - 14, sy - 34, 28, 68);
    ctx.fillStyle = 'rgba(108, 232, 255, 0.24)';
    ctx.fillRect(sx - 12, sy - 32, 24, 64);
    ctx.restore();
  }
}

function renderSingleProjectile(
  ctx: CanvasRenderingContext2D,
  proj: ProjectileRuntime,
  pos: Vector2,
  tick: number
): void {
  ctx.save();
  ctx.translate(Math.round(pos.x), Math.round(pos.y));

  // Reflected golden shimmer ring
  if (proj.reflected) {
    ctx.strokeStyle = '#ffe066';
    ctx.lineWidth = 2;
    ctx.strokeRect(-proj.width * 0.65, -proj.height * 0.65, proj.width * 1.3, proj.height * 1.3);
  }

  const angle = Math.atan2(proj.velocity.y, proj.velocity.x);

  switch (proj.shape) {
    case 'arrow':
    case 'spear': {
      ctx.rotate(angle);
      const len = proj.shape === 'spear' ? 38 : 28;
      // Shaft
      ctx.fillStyle = proj.shape === 'spear' ? '#d8c59e' : '#b88a5a';
      ctx.fillRect(-len * 0.5, -2, len - 6, 4);
      // Glowing arrowhead
      ctx.fillStyle = proj.color;
      ctx.fillRect(len * 0.5 - 10, -5, 10, 10);
      ctx.fillStyle = proj.coreColor;
      ctx.fillRect(len * 0.5 - 6, -3, 7, 6);
      // Feathered fletching
      ctx.fillStyle = proj.coreColor;
      ctx.fillRect(-len * 0.5 - 4, -5, 7, 3);
      ctx.fillRect(-len * 0.5 - 4, 2, 7, 3);
      break;
    }

    case 'dagger': {
      ctx.rotate(angle);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-10, -4, 18, 8);
      ctx.fillStyle = proj.coreColor;
      ctx.fillRect(2, -2, 10, 4);
      ctx.fillStyle = '#241c2e';
      ctx.fillRect(-14, -3, 5, 6);
      break;
    }

    case 'orb':
    case 'flame': {
      const pulse = 1 + Math.sin(tick * 0.35 + proj.id) * 0.14;
      const r = Math.round(proj.width * 0.5 * pulse);
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = proj.color;
      ctx.fillRect(-r - 4, -r - 4, (r + 4) * 2, (r + 4) * 2);
      ctx.globalAlpha = 1;
      ctx.fillStyle = proj.color;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.fillStyle = proj.coreColor;
      const inner = Math.max(4, Math.round(r * 0.52));
      ctx.fillRect(-inner, -inner, inner * 2, inner * 2);
      break;
    }

    case 'wave': {
      ctx.rotate(angle);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-8, -proj.height * 0.5, 12, proj.height);
      ctx.fillRect(4, -proj.height * 0.38, 8, proj.height * 0.76);
      ctx.fillStyle = proj.coreColor;
      ctx.fillRect(2, -proj.height * 0.3, 6, proj.height * 0.6);
      break;
    }

    case 'bolt': {
      ctx.rotate(angle);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-18, -5, 36, 10);
      ctx.fillStyle = proj.coreColor;
      ctx.fillRect(-14, -2, 30, 4);
      break;
    }

    case 'skull': {
      const bob = Math.round(Math.sin(tick * 0.3 + proj.id) * 2);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-12, -12 + bob, 24, 20);
      ctx.fillRect(-8, 6 + bob, 16, 6);
      // Hollow glowing eyes
      ctx.fillStyle = '#120a1c';
      ctx.fillRect(-7, -5 + bob, 5, 5);
      ctx.fillRect(2, -5 + bob, 5, 5);
      ctx.fillStyle = proj.coreColor;
      ctx.fillRect(-6, -4 + bob, 3, 3);
      ctx.fillRect(3, -4 + bob, 3, 3);
      break;
    }

    case 'roots': {
      const sway = Math.round(Math.sin(tick * 0.2 + proj.id) * 2);
      ctx.fillStyle = '#2d4f32';
      ctx.fillRect(-proj.width * 0.5, 8, proj.width, 14);
      ctx.fillStyle = proj.color;
      for (let i = -2; i <= 2; i++) {
        const rx = i * 12;
        const rh = 28 + ((i + 3) % 2) * 10;
        ctx.fillRect(rx - 4 + sway, 16 - rh, 8, rh);
        ctx.fillStyle = proj.coreColor;
        ctx.fillRect(rx - 2 + sway, 14 - rh, 4, 6);
        ctx.fillStyle = proj.color;
      }
      break;
    }

    case 'pillar': {
      const flicker = 0.75 + Math.sin(tick * 0.4 + proj.id) * 0.2;
      ctx.globalAlpha = flicker * 0.45;
      ctx.fillStyle = proj.color;
      ctx.fillRect(-proj.width * 0.6, -proj.height * 0.5, proj.width * 1.2, proj.height);
      ctx.globalAlpha = flicker;
      ctx.fillStyle = proj.color;
      ctx.fillRect(-proj.width * 0.42, -proj.height * 0.5, proj.width * 0.84, proj.height);
      ctx.fillStyle = proj.coreColor;
      ctx.fillRect(-proj.width * 0.18, -proj.height * 0.5, proj.width * 0.36, proj.height);
      break;
    }
  }

  ctx.restore();
}
