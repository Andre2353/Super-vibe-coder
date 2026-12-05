import type { World } from '../core/World';
import type { PlayerRuntime, ProjectileRuntime, Vector2 } from '../types';

/**
 * Renders high-impact 16-bit pixel-art silhouettes for all ranged projectiles,
 * melee special energy slashes/shockwaves, cast starbursts, and shield barriers.
 */
export function renderProjectilesAndSpecialVfx(
  ctx: CanvasRenderingContext2D,
  world: World,
  alpha: number
): void {
  for (const player of world.players) {
    if (player.currentAction === 'ko' || player.eliminated) continue;
    renderPlayerSpecialVfx(ctx, player, world.tick);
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

function renderPlayerSpecialVfx(
  ctx: CanvasRenderingContext2D,
  player: PlayerRuntime,
  tick: number
): void {
  const pos = player.physics.position;
  const facing = player.combat.activeSpecial?.facing ?? player.physics.facing;
  const accent = player.profile.accentColor;

  // 1. Crisp 4-point pixel starburst on special startup
  if (player.combat.castFlashTicks > 0) {
    const mx = Math.round(pos.x + facing * 34);
    const my = Math.round(pos.y - 44);
    const arm = 8 + (player.combat.castFlashTicks % 3) * 2;
    ctx.save();
    ctx.fillStyle = '#120e1a';
    ctx.fillRect(mx - arm - 2, my - 4, (arm + 2) * 2, 8);
    ctx.fillRect(mx - 4, my - arm - 2, 8, (arm + 2) * 2);
    ctx.fillStyle = accent;
    ctx.fillRect(mx - arm, my - 2, arm * 2, 4);
    ctx.fillRect(mx - 2, my - arm, 4, arm * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(mx - 2, my - 2, 4, 4);
    ctx.restore();
  }

  // 2. Active Melee Special VFX (Dash Slash, Leap Slam Shockwave, Blink X-Slash)
  const active = player.combat.activeSpecial;
  const special = player.profile.special;
  if (
    active &&
    special.behavior !== 'projectile' &&
    active.tickInMove >= special.startupTicks &&
    active.tickInMove < special.startupTicks + special.activeTicks
  ) {
    const cx = Math.round(pos.x);
    const cy = Math.round(pos.y - 40);
    ctx.save();

    if (special.behavior === 'dash_attack') {
      // Speed streaks trailing behind + blazing forward crescent blade
      for (let i = 0; i < 3; i++) {
        const sy = cy - 18 + i * 16;
        const len = 36 + ((tick + i * 3) % 3) * 12;
        ctx.fillStyle = i === 1 ? '#ffffff' : accent;
        ctx.fillRect(cx - facing * (len + 8), sy, len, 4);
      }
      const bx = cx + facing * 38;
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(bx - 16, cy - 26, 32, 52);
      ctx.fillStyle = accent;
      ctx.fillRect(bx - 12, cy - 22, 24, 44);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(bx - 4, cy - 18, 10, 36);
    } else if (special.behavior === 'leap_slam') {
      // Expanding golden seismic shockwave ring
      const prog = (active.tickInMove - special.startupTicks) / Math.max(1, special.activeTicks);
      const r = Math.round(28 + prog * 48);
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(cx - r - 2, Math.round(pos.y) - 18, (r + 2) * 2, 22);
      ctx.fillStyle = accent;
      ctx.fillRect(cx - r, Math.round(pos.y) - 14, r * 2, 14);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx - Math.round(r * 0.7), Math.round(pos.y) - 10, Math.round(r * 1.4), 6);
    } else if (special.behavior === 'blink_strike') {
      // Dramatic crimson ambush X-slash
      const sx = cx + facing * 26;
      for (let k = -24; k <= 24; k += 4) {
        ctx.fillStyle = accent;
        ctx.fillRect(sx + k - 3, cy + k - 3, 6, 6);
        ctx.fillRect(sx + k - 3, cy - k - 3, 6, 6);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx + k - 1, cy + k - 1, 2, 2);
        ctx.fillRect(sx + k - 1, cy - k - 1, 2, 2);
      }
    }
    ctx.restore();
  }

  // 3. Shield Reflector Energy Barrier (Cavalheiro)
  if (player.combat.reflectActiveTicks > 0) {
    const sx = Math.round(pos.x + facing * 26);
    const sy = Math.round(pos.y - 42);
    const pulse = (tick >> 1) % 2 === 0;
    ctx.save();
    ctx.fillStyle = '#120e1a';
    ctx.fillRect(sx - 12, sy - 38, 24, 76);
    ctx.fillStyle = pulse ? '#8ef5ff' : '#44d6e8';
    ctx.fillRect(sx - 10, sy - 36, 20, 72);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx - 4, sy - 30, 8, 60);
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
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(-proj.width * 0.5 - 2, 4, proj.width + 4, 20);
      ctx.fillStyle = '#244f2c';
      ctx.fillRect(-proj.width * 0.5, 6, proj.width, 16);
      for (let i = -3; i <= 3; i++) {
        const rx = i * 11;
        const rh = 34 + ((i + 4) % 2) * 14;
        ctx.fillStyle = '#120e1a';
        ctx.fillRect(rx - 6 + sway, 16 - rh - 2, 12, rh + 2);
        ctx.fillStyle = proj.color;
        ctx.fillRect(rx - 4 + sway, 16 - rh, 8, rh);
        ctx.fillStyle = proj.coreColor;
        ctx.fillRect(rx - 2 + sway, 14 - rh, 4, 8);
      }
      break;
    }

    case 'pillar': {
      const pulse = (tick >> 1) % 2 === 0;
      const w = Math.round(proj.width);
      const h = Math.round(proj.height);
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(-w * 0.5 - 4, -h * 0.5, w + 8, h);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
      ctx.fillStyle = pulse ? '#ffffff' : proj.coreColor;
      ctx.fillRect(-Math.round(w * 0.28), -h * 0.5, Math.round(w * 0.56), h);
      // Base judgment shockwave
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-w * 0.7, h * 0.5 - 8, w * 1.4, 8);
      break;
    }
  }

  ctx.restore();
}
