import { computeHitboxRectAt, isAttackHitboxActive } from '../combat/HitboxSystem';
import { DEFAULT_AIM_TILT_DEG, resolveZoneSpawnPosition } from '../combat/ProjectileSystem';
import type { World } from '../core/World';
import type { PlayerRuntime } from '../types';

/**
 * Renders 16-bit pixel-art combat clarity VFX synced 1:1 with authoritative hitboxes:
 * - Startup anticipation telegraphs (heavy glint, projectile aim dots, zone warning brackets)
 * - Active basic attack crescent arcs bounded directly to `computeHitboxRectAt`
 * - Active melee special silhouettes (dash blade, shield barrier, seismic slam, blink X-slash)
 *   sized and positioned directly from `special.hitboxOffset` and `special.hitboxSize`
 */
export function renderPlayerCombatVfx(
  ctx: CanvasRenderingContext2D,
  world: World,
  player: PlayerRuntime
): void {
  renderBasicAttackVfx(ctx, player);
  renderPlayerSpecialVfx(ctx, world, player);
}

function renderBasicAttackVfx(ctx: CanvasRenderingContext2D, player: PlayerRuntime): void {
  const active = player.combat.activeAttack;
  if (!active) {
    return;
  }

  const def = player.profile.attacks[active.attackId];
  const heavy = active.attackId === 'ground_heavy' || active.attackId === 'air_heavy';
  const accent = heavy ? '#e8c776' : player.profile.accentColor;

  // 1. Heavy Startup Telegraph Glint (readable anticipation before active frames)
  if (active.tickInMove < def.startupTicks) {
    if (!heavy) return;
    const prog = active.tickInMove / Math.max(1, def.startupTicks);
    const gx = Math.round(player.physics.position.x - active.facing * 10);
    const gy = Math.round(player.physics.position.y - 48);
    const arm = Math.max(4, Math.round(6 + prog * 8));
    ctx.save();
    ctx.fillStyle = '#120e1a';
    ctx.fillRect(gx - arm - 2, gy - 4, (arm + 2) * 2, 8);
    ctx.fillRect(gx - 4, gy - arm - 2, 8, (arm + 2) * 2);
    ctx.fillStyle = '#e8c776';
    ctx.fillRect(gx - arm, gy - 2, arm * 2, 4);
    ctx.fillRect(gx - 2, gy - arm, 4, arm * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(gx - 2, gy - 2, 4, 4);
    ctx.restore();
    return;
  }

  // 2. Active Hitbox-Aligned Pixel Slash Crescent (exact visual <-> hitbox match)
  if (!isAttackHitboxActive(def, active.tickInMove)) {
    return;
  }

  const rect = computeHitboxRectAt(player.physics.position, active.facing, def);
  const cx = Math.round(rect.x + rect.width * 0.5);
  const cy = Math.round(rect.y + rect.height * 0.5);
  const rx = Math.max(10, Math.round(rect.width * 0.46));
  const ry = Math.max(10, Math.round(rect.height * 0.46));
  const activeProg = (active.tickInMove - def.startupTicks) / Math.max(1, def.activeTicks);

  ctx.save();
  const steps = heavy ? 12 : 9;
  const startA = active.facing === 1 ? -1.15 + activeProg * 0.35 : Math.PI + 1.15 - activeProg * 0.35;
  const endA = active.facing === 1 ? 0.95 + activeProg * 0.25 : Math.PI - 0.95 - activeProg * 0.25;
  const thickness = heavy ? 6 : 4;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = startA + (endA - startA) * t;
    const px = Math.round((cx + Math.cos(a) * rx) * 0.5) * 2;
    const py = Math.round((cy + Math.sin(a) * ry) * 0.5) * 2;
    ctx.fillStyle = '#120e1a';
    ctx.fillRect(px - thickness * 0.5 - 2, py - thickness * 0.5 - 2, thickness + 4, thickness + 4);
  }
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = startA + (endA - startA) * t;
    const px = Math.round((cx + Math.cos(a) * rx) * 0.5) * 2;
    const py = Math.round((cy + Math.sin(a) * ry) * 0.5) * 2;
    ctx.fillStyle = i % 3 === 0 ? '#ffffff' : accent;
    ctx.fillRect(px - thickness * 0.5, py - thickness * 0.5, thickness, thickness);
  }
  ctx.restore();
}

function renderPlayerSpecialVfx(
  ctx: CanvasRenderingContext2D,
  world: World,
  player: PlayerRuntime
): void {
  const pos = player.physics.position;
  const active = player.combat.activeSpecial;
  const special = player.profile.special;
  const facing = active?.facing ?? player.physics.facing;
  const accent = player.profile.accentColor;
  const tick = world.tick;

  // 1. Special Startup Telegraph (charge star + aim indicator + zone landing preview)
  const inStartup = active !== null && active.tickInMove < special.startupTicks;
  if (inStartup || player.combat.castFlashTicks > 0) {
    const mx = Math.round(pos.x + facing * 30);
    const my = Math.round(pos.y - 44);
    const prog = active
      ? active.tickInMove / Math.max(1, special.startupTicks)
      : 1 - player.combat.castFlashTicks / Math.max(1, special.startupTicks);
    const arm = Math.round(6 + prog * 10);

    ctx.save();
    ctx.fillStyle = '#120e1a';
    ctx.fillRect(mx - arm - 2, my - 4, (arm + 2) * 2, 8);
    ctx.fillRect(mx - 4, my - arm - 2, 8, (arm + 2) * 2);
    ctx.fillStyle = accent;
    ctx.fillRect(mx - arm, my - 2, arm * 2, 4);
    ctx.fillRect(mx - 2, my - arm, 4, arm * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(mx - 2, my - 2, 4, 4);

    if (active && special.behavior === 'projectile' && special.projectile) {
      const spec = special.projectile;
      if (spec.archetype === 'zone') {
        // Ground danger brackets marking exact active zone width before eruption
        const target = resolveZoneSpawnPosition(world, player, facing, active.aimY);
        const halfW = Math.round(spec.width * 0.5);
        const floorY = Math.round(target.y + 20);
        const blink = tick % 2 === 0;
        ctx.fillStyle = '#120e1a';
        ctx.fillRect(Math.round(target.x) - halfW - 2, floorY - 2, spec.width + 4, 8);
        ctx.fillStyle = blink ? '#ffffff' : spec.color;
        ctx.fillRect(Math.round(target.x) - halfW, floorY, 12, 4);
        ctx.fillRect(Math.round(target.x) + halfW - 12, floorY, 12, 4);
        ctx.fillRect(Math.round(target.x) - halfW, floorY - 8, 4, 10);
        ctx.fillRect(Math.round(target.x) + halfW - 4, floorY - 8, 4, 10);
      } else {
        // Subtle directional aim-tilt dots before firing
        const tiltDeg = active.aimY * (spec.aimTiltDeg || DEFAULT_AIM_TILT_DEG);
        const rad = facing === 1 ? (tiltDeg * Math.PI) / 180 : Math.PI - (tiltDeg * Math.PI) / 180;
        for (let step = 1; step <= 3; step++) {
          const dx = Math.round(mx + Math.cos(rad) * (step * 18));
          const dy = Math.round(my + Math.sin(rad) * (step * 18));
          ctx.fillStyle = step === 3 ? '#ffffff' : accent;
          ctx.fillRect(dx - 2, dy - 2, 4, 4);
        }
      }
    }
    ctx.restore();
  }

  // 2. Active Melee Special VFX aligned 1:1 with authoritative hitboxOffset & hitboxSize
  if (
    active &&
    special.behavior !== 'projectile' &&
    special.hitboxOffset &&
    special.hitboxSize &&
    active.tickInMove >= special.startupTicks &&
    active.tickInMove < special.startupTicks + special.activeTicks
  ) {
    const hcx = Math.round(pos.x + special.hitboxOffset.x * facing);
    const hcy = Math.round(pos.y + special.hitboxOffset.y);
    const hw = Math.round(special.hitboxSize.width);
    const hh = Math.round(special.hitboxSize.height);
    const halfW = Math.round(hw * 0.5);
    const halfH = Math.round(hh * 0.5);

    ctx.save();
    if (special.behavior === 'dash_attack') {
      // Speed streaks trailing behind + blazing blade matching hitbox bounds
      for (let i = 0; i < 3; i++) {
        const sy = hcy - 14 + i * 14;
        const len = 30 + ((tick + i * 3) % 3) * 10;
        ctx.fillStyle = i === 1 ? '#ffffff' : accent;
        ctx.fillRect(Math.round(pos.x) - facing * (len + 8), sy, len, 4);
      }
      const bladeW = Math.max(20, Math.round(hw * 0.52));
      const bladeX = hcx + facing * Math.round(halfW - bladeW * 0.5);
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(bladeX - Math.round(bladeW * 0.5) - 2, hcy - halfH - 2, bladeW + 4, hh + 4);
      ctx.fillStyle = accent;
      ctx.fillRect(bladeX - Math.round(bladeW * 0.5), hcy - halfH, bladeW, hh);
      ctx.fillStyle = '#ffffff';
      const coreW = Math.max(6, Math.round(bladeW * 0.35));
      ctx.fillRect(bladeX - Math.round(coreW * 0.5), hcy - Math.round(halfH * 0.8), coreW, Math.round(hh * 0.8));
    } else if (special.behavior === 'leap_slam') {
      // Expanding golden seismic shockwave matching exact hitbox width
      const prog = (active.tickInMove - special.startupTicks) / Math.max(1, special.activeTicks);
      const r = Math.round(halfW * (0.55 + prog * 0.45));
      const shockY = Math.round(pos.y);
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(hcx - r - 2, shockY - 16, (r + 2) * 2, 20);
      ctx.fillStyle = accent;
      ctx.fillRect(hcx - r, shockY - 12, r * 2, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(hcx - Math.round(r * 0.72), shockY - 8, Math.round(r * 1.44), 4);
    } else if (special.behavior === 'blink_strike') {
      // Crimson ambush X-slash spanning the exact active hitbox
      const span = Math.max(16, Math.min(halfW, halfH));
      for (let k = -span; k <= span; k += 4) {
        ctx.fillStyle = '#120e1a';
        ctx.fillRect(hcx + k - 4, hcy + k - 4, 8, 8);
        ctx.fillRect(hcx + k - 4, hcy - k - 4, 8, 8);
        ctx.fillStyle = accent;
        ctx.fillRect(hcx + k - 3, hcy + k - 3, 6, 6);
        ctx.fillRect(hcx + k - 3, hcy - k - 3, 6, 6);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(hcx + k - 1, hcy + k - 1, 2, 2);
        ctx.fillRect(hcx + k - 1, hcy - k - 1, 2, 2);
      }
    }
    ctx.restore();
  }

  // 3. Shield Reflector Energy Barrier (Cavalheiro) synced to shield hitbox dimensions
  if (player.combat.reflectActiveTicks > 0) {
    const offX = special.hitboxOffset?.x ?? 28;
    const offY = special.hitboxOffset?.y ?? -40;
    const barH = special.hitboxSize?.height ?? 58;
    const sx = Math.round(pos.x + facing * offX);
    const sy = Math.round(pos.y + offY);
    const halfBarH = Math.round(barH * 0.5);
    const pulse = (tick >> 1) % 2 === 0;
    ctx.save();
    ctx.fillStyle = '#120e1a';
    ctx.fillRect(sx - 12, sy - halfBarH - 2, 24, barH + 4);
    ctx.fillStyle = pulse ? '#8ef5ff' : '#44d6e8';
    ctx.fillRect(sx - 10, sy - halfBarH, 20, barH);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx - 4, sy - Math.round(halfBarH * 0.8), 8, Math.round(barH * 0.8));
    ctx.restore();
  }
}
