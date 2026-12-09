import type { World } from '../core/World';
import type { ProjectileRuntime, Vector2 } from '../types';
import { renderPlayerCombatVfx } from './CombatVfxRenderer';

/**
 * Renders high-impact 16-bit pixel-art silhouettes for all ranged projectiles,
 * zone area indicators, and player combat/special VFX.
 */
export function renderProjectilesAndSpecialVfx(
  ctx: CanvasRenderingContext2D,
  world: World,
  alpha: number
): void {
  for (const player of world.players) {
    if (player.currentAction === 'ko' || player.eliminated) continue;
    renderPlayerCombatVfx(ctx, world, player);
  }

  for (const proj of world.projectiles) {
    if (!proj.active) continue;
    const pos: Vector2 = {
      x: proj.previousPosition.x + (proj.position.x - proj.previousPosition.x) * alpha,
      y: proj.previousPosition.y + (proj.position.y - proj.previousPosition.y) * alpha,
    };
    renderSingleProjectile(ctx, proj, pos, world.tick);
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
      const len = proj.shape === 'spear' ? 46 : 36;
      // Luminous energy wake tail
      ctx.fillStyle = proj.color;
      ctx.fillRect(-len * 0.5 - 16, -2, 18, 4);
      // Dark 1px pixel outline + glowing shaft
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(-len * 0.5 - 2, -4, len + 4, 8);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-len * 0.5, -2, len - 8, 4);
      ctx.fillStyle = proj.coreColor;
      ctx.fillRect(-len * 0.5 + 4, -1, len - 12, 2);
      // Prominent barbed energy arrowhead
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(len * 0.5 - 14, -8, 16, 16);
      ctx.fillStyle = proj.color;
      ctx.fillRect(len * 0.5 - 12, -6, 12, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(len * 0.5 - 8, -3, 8, 6);
      break;
    }

    case 'dagger': {
      ctx.rotate(angle);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-24, -2, 14, 4);
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(-14, -6, 28, 12);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-12, -4, 24, 8);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-2, -2, 14, 4);
      break;
    }

    case 'orb':
    case 'flame': {
      const pulse = 1 + Math.sin(tick * 0.4 + proj.id) * 0.16;
      const r = Math.max(10, Math.round((proj.width * 0.56 * pulse) * 0.5) * 2);
      // Fiery / arcane wake tail
      ctx.save();
      ctx.rotate(angle);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-r - 18, -Math.round(r * 0.5), 18, r);
      ctx.fillStyle = proj.coreColor;
      ctx.fillRect(-r - 10, -Math.round(r * 0.25), 12, Math.round(r * 0.5));
      ctx.restore();
      // Multi-layered pulsing energy sphere
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(-r - 2, -r - 2, (r + 2) * 2, (r + 2) * 2);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.fillStyle = proj.coreColor;
      const mid = Math.max(6, Math.round(r * 0.62));
      ctx.fillRect(-mid, -mid, mid * 2, mid * 2);
      ctx.fillStyle = '#ffffff';
      const core = Math.max(4, Math.round(r * 0.34));
      ctx.fillRect(-core, -core, core * 2, core * 2);
      break;
    }

    case 'wave': {
      ctx.rotate(angle);
      const halfH = Math.round(proj.height * 0.55);
      // Towering 3-layer crescent energy wave
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(-14, -halfH - 2, 28, (halfH + 2) * 2);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-12, -halfH, 16, halfH * 2);
      ctx.fillRect(4, -Math.round(halfH * 0.8), 10, Math.round(halfH * 1.6));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-2, -Math.round(halfH * 0.7), 10, Math.round(halfH * 1.4));
      break;
    }

    case 'bolt': {
      ctx.rotate(angle);
      const jitter = (tick % 2 === 0 ? 1 : -1) * 3;
      // Crackling void-lightning lance
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(-26, -8, 52, 16);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-24, -6, 48, 12);
      ctx.fillStyle = proj.coreColor;
      ctx.fillRect(-20, -3 + jitter * 0.5, 22, 6);
      ctx.fillRect(0, -3 - jitter * 0.5, 22, 6);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-18, -2, 36, 4);
      break;
    }

    case 'skull': {
      const bob = Math.round(Math.sin(tick * 0.35 + proj.id) * 3);
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(-16, -16 + bob, 32, 26);
      ctx.fillRect(-10, 8 + bob, 20, 8);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-14, -14 + bob, 28, 22);
      ctx.fillRect(-8, 8 + bob, 16, 6);
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(-8, -6 + bob, 6, 6);
      ctx.fillRect(2, -6 + bob, 6, 6);
      ctx.fillStyle = proj.coreColor;
      ctx.fillRect(-7, -5 + bob, 4, 4);
      ctx.fillRect(3, -5 + bob, 4, 4);
      break;
    }

    case 'roots': {
      const sway = Math.round(Math.sin(tick * 0.25 + proj.id) * 2);
      const halfW = Math.round(proj.width * 0.5);
      const halfH = Math.round(proj.height * 0.5);
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(-halfW - 2, halfH - 16, proj.width + 4, 18);
      ctx.fillStyle = '#244f2c';
      ctx.fillRect(-halfW, halfH - 14, proj.width, 14);
      const spikeCount = Math.max(4, Math.floor(proj.width / 12));
      for (let i = 0; i < spikeCount; i++) {
        const frac = spikeCount > 1 ? i / (spikeCount - 1) - 0.5 : 0;
        const rx = Math.round(frac * (proj.width - 10));
        const rh = Math.round(proj.height * (i % 2 === 0 ? 0.92 : 0.7));
        ctx.fillStyle = '#120e1a';
        ctx.fillRect(rx - 5 + sway, halfH - rh - 2, 10, rh + 2);
        ctx.fillStyle = proj.color;
        ctx.fillRect(rx - 3 + sway, halfH - rh, 6, rh);
        ctx.fillStyle = proj.coreColor;
        ctx.fillRect(rx - 1 + sway, halfH - rh, 2, 8);
      }
      // Clear zone boundary ticks matching exact collision width
      ctx.fillStyle = proj.coreColor;
      ctx.fillRect(-halfW, halfH - 2, 6, 4);
      ctx.fillRect(halfW - 6, halfH - 2, 6, 4);
      break;
    }

    case 'pillar': {
      const pulse = (tick >> 1) % 2 === 0;
      const w = Math.round(proj.width);
      const h = Math.round(proj.height);
      const halfW = Math.round(w * 0.5);
      const halfH = Math.round(h * 0.5);
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(-halfW - 4, -halfH, w + 8, h);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-halfW, -halfH, w, h);
      ctx.fillStyle = pulse ? '#ffffff' : proj.coreColor;
      ctx.fillRect(-Math.round(w * 0.28), -halfH, Math.round(w * 0.56), h);
      // Base judgment boundary matching exact hitbox width
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-halfW - 4, halfH - 6, w + 8, 6);
      break;
    }
  }

  ctx.restore();
}
