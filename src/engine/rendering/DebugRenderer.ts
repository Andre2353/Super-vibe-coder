import { evaluatePlayerActiveHitbox } from '../combat/HitboxSystem';
import { evaluatePlayerHurtbox } from '../combat/HurtboxSystem';
import { getProjectileAABB } from '../combat/ProjectileSystem';
import { evaluateActiveSpecialHitbox } from '../combat/SpecialSystem';
import type { World } from '../core/World';
import { getPlayerCenter } from '../physics/CollisionSystem';
import { getRespawnPlatformForPlayer } from '../physics/PlatformSystem';
import type { Camera } from './Camera';

/**
 * Renders non-intrusive F3 inspection overlays on top of the Canvas:
 * - Green hurtboxes (cyan dashed when invulnerable)
 * - Red active hitboxes
 * - Platform collision boxes (amber solid, cyan semisolid)
 * - Blast Zone boundary
 * - Player centers, facing vectors, knockback launch vectors
 * - Top-left telemetry panel (FPS, tick, physics & combat states)
 */
export class DebugRenderer {
  public renderWorldDebug(ctx: CanvasRenderingContext2D, world: World): void {
    ctx.save();

    // 1. Blast Zone frame
    const bz = world.arena.blastZones;
    ctx.strokeStyle = 'rgba(222, 69, 56, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 6]);
    ctx.strokeRect(bz.left, bz.top, bz.right - bz.left, bz.bottom - bz.top);
    ctx.setLineDash([]);

    // 2. Platforms & Ledge Anchors
    for (const plat of world.arena.platforms) {
      ctx.strokeStyle = plat.kind === 'solid' ? '#e8c776' : '#44d6e8';
      ctx.lineWidth = 2;
      ctx.strokeRect(plat.x, plat.y, plat.width, plat.height);
    }

    if (world.arena.ledges) {
      for (const ledge of world.arena.ledges) {
        ctx.fillStyle = '#ff66d9';
        ctx.fillRect(ledge.position.x - 5, ledge.position.y - 5, 10, 10);
      }
    }

    for (const player of world.players) {
      const respawnPlat = getRespawnPlatformForPlayer(player);
      if (respawnPlat) {
        ctx.strokeStyle = '#9be870';
        ctx.lineWidth = 2;
        ctx.strokeRect(
          respawnPlat.x,
          respawnPlat.y,
          respawnPlat.width,
          respawnPlat.height
        );
      }

      if (player.currentAction === 'ko') {
        continue;
      }

      // 3. Hurtbox (green; cyan outline if invulnerable)
      const hurt = evaluatePlayerHurtbox(player);
      ctx.fillStyle = hurt.invulnerable
        ? 'rgba(68, 214, 232, 0.20)'
        : 'rgba(64, 224, 112, 0.22)';
      ctx.strokeStyle = hurt.invulnerable ? '#44d6e8' : '#3ee06c';
      ctx.lineWidth = 2;
      ctx.fillRect(hurt.current.x, hurt.current.y, hurt.current.width, hurt.current.height);
      ctx.strokeRect(hurt.current.x, hurt.current.y, hurt.current.width, hurt.current.height);

      // 4. Active Hitbox (red) + Special Melee Hitbox (orange)
      const hitbox = evaluatePlayerActiveHitbox(player);
      if (hitbox) {
        ctx.fillStyle = 'rgba(255, 56, 56, 0.34)';
        ctx.strokeStyle = '#ff3838';
        ctx.lineWidth = 2;
        ctx.fillRect(
          hitbox.current.x,
          hitbox.current.y,
          hitbox.current.width,
          hitbox.current.height
        );
        ctx.strokeRect(
          hitbox.current.x,
          hitbox.current.y,
          hitbox.current.width,
          hitbox.current.height
        );
      }

      const specBox = evaluateActiveSpecialHitbox(player);
      if (specBox) {
        ctx.fillStyle = 'rgba(255, 166, 43, 0.32)';
        ctx.strokeStyle = '#ffa62b';
        ctx.lineWidth = 2;
        ctx.fillRect(
          specBox.current.x,
          specBox.current.y,
          specBox.current.width,
          specBox.current.height
        );
        ctx.strokeRect(
          specBox.current.x,
          specBox.current.y,
          specBox.current.width,
          specBox.current.height
        );
      }

      // 5. Center cross + facing vector
      const center = getPlayerCenter(player);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(center.x - 3, center.y - 3, 6, 6);

      ctx.strokeStyle = '#f0e6d2';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      ctx.lineTo(center.x + player.physics.facing * 26, center.y);
      ctx.stroke();

      // 6. Knockback vector when in hitstun or recently launched
      const kb = player.combat.lastLaunchVector;
      if (player.combat.hitstunTicks > 0 && (kb.x !== 0 || kb.y !== 0)) {
        ctx.strokeStyle = '#ff9d2e';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(center.x, center.y);
        ctx.lineTo(center.x + kb.x * 0.12, center.y + kb.y * 0.12);
        ctx.stroke();
      }
    }

    // 7. Projectile Hitboxes & Swept Segment Trails
    for (const proj of world.projectiles) {
      if (!proj.active) continue;
      const box = getProjectileAABB(proj);
      ctx.fillStyle = proj.reflected
        ? 'rgba(255, 224, 102, 0.32)'
        : 'rgba(224, 64, 251, 0.28)';
      ctx.strokeStyle = proj.reflected ? '#ffe066' : '#e040fb';
      ctx.lineWidth = 2;
      ctx.fillRect(box.x, box.y, box.width, box.height);
      ctx.strokeRect(box.x, box.y, box.width, box.height);

      // Swept previous -> current anti-tunneling segment
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(proj.previousPosition.x, proj.previousPosition.y);
      ctx.lineTo(proj.position.x, proj.position.y);
      ctx.stroke();
    }

    ctx.restore();
  }

  public renderScreenTelemetry(
    ctx: CanvasRenderingContext2D,
    world: World,
    camera: Camera,
    fps: number
  ): void {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    const panelX = 14;
    const panelY = 14;
    const panelW = 435;
    const panelH = 38 + world.players.length * 46;

    ctx.fillStyle = 'rgba(11, 10, 14, 0.86)';
    ctx.fillRect(panelX, panelY, panelW, panelH);
    ctx.strokeStyle = '#44d6e8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(panelX, panelY, panelW, panelH);

    ctx.font = '12px Consolas, monospace';
    ctx.fillStyle = '#44d6e8';
    ctx.fillText(
      `[F3 DEBUG] FPS: ${fps} | Tick: ${world.tick} | Hitstop: ${world.hitstopTicksRemaining} | Cam: (${Math.round(camera.x)},${Math.round(camera.y)}) z=${camera.zoom.toFixed(2)}`,
      panelX + 10,
      panelY + 20
    );

    world.players.forEach((p, idx) => {
      const baseY = panelY + 42 + idx * 46;
      ctx.fillStyle = p.team === 'blue' ? '#8be9fd' : '#ff8a80';
      ctx.fillText(
        `P${p.id} [${p.characterId}] pos=(${p.physics.position.x.toFixed(0)},${p.physics.position.y.toFixed(0)}) vel=(${p.physics.velocity.x.toFixed(0)},${p.physics.velocity.y.toFixed(0)}) gnd=${p.physics.grounded ? 'Y' : 'N'} jmp=${p.physics.jumpsRemaining}`,
        panelX + 10,
        baseY
      );
      ctx.fillStyle = '#f0e6d2';
      const atkLabel = p.combat.activeAttack
        ? `${p.combat.activeAttack.attackId}@t${p.combat.activeAttack.tickInMove}`
        : 'none';
      ctx.fillText(
        `   act=${p.currentAction} anim=${p.animationState} dmg=${p.combat.damage.toFixed(0)}% stk=${p.combat.stocks} stun=${p.combat.hitstunTicks} inv=${p.combat.invulnerabilityTicks} atk=${atkLabel}`,
        panelX + 10,
        baseY + 18
      );
    });

    ctx.restore();
  }
}
