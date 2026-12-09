import type { PlayerRuntime } from '../types';

export interface ProceduralPoseTransform {
  scaleX: number;
  scaleY: number;
  rotationRad: number;
  offsetX: number;
  offsetY: number;
  alpha: number;
  whiteFlash: boolean;
}

/**
 * Computes crisp procedural secondary motion (breathing, lean, squash-and-stretch,
 * attack coil/lunge, hurt recoil, and invulnerability blink) around the 5 keyframe states.
 */
export function computeProceduralPose(
  player: PlayerRuntime,
  worldTick: number,
  inHitstop: boolean
): ProceduralPoseTransform {
  const pose: ProceduralPoseTransform = {
    scaleX: 1,
    scaleY: 1,
    rotationRad: 0,
    offsetX: 0,
    offsetY: 0,
    alpha: 1,
    whiteFlash: player.combat.hurtFlashTicks > 0 && player.combat.hurtFlashTicks % 2 === 0,
  };

  // Respawn / dodge invulnerability blink (never hides sprite permanently)
  if (player.combat.invulnerabilityTicks > 0) {
    pose.alpha = Math.floor(worldTick / 3) % 2 === 0 ? 0.42 : 0.96;
  }

  if (player.combat.dodgeTicksRemaining > 0) {
    pose.alpha = 0.62;
    pose.scaleX = 1.08;
    pose.scaleY = 0.92;
    pose.rotationRad = player.physics.facing * 0.12;
    return pose;
  }

  switch (player.animationState) {
    case 'IDLE': {
      const phase = player.stateTicks * 0.11;
      const breath = Math.sin(phase);
      pose.scaleX = 1 - breath * 0.018;
      pose.scaleY = 1 + breath * 0.026;
      pose.offsetY = -Math.abs(breath) * 1.4;
      break;
    }

    case 'RUN': {
      const stride = player.stateTicks * 0.34;
      pose.rotationRad = player.physics.facing * 0.085;
      pose.scaleY = 1 + Math.sin(stride) * 0.035;
      pose.scaleX = 1 - Math.sin(stride) * 0.02;
      pose.offsetY = -Math.abs(Math.sin(stride * 0.5)) * 2.5;
      break;
    }

    case 'JUMP': {
      const vy = player.physics.velocity.y;
      if (vy < -140) {
        pose.scaleX = 0.9;
        pose.scaleY = 1.11;
        pose.rotationRad = player.physics.facing * 0.05;
      } else if (vy > 160) {
        pose.scaleX = 0.94;
        pose.scaleY = 1.07;
        pose.rotationRad = -player.physics.facing * 0.05;
      } else {
        pose.scaleX = 1.05;
        pose.scaleY = 0.96;
      }
      break;
    }

    case 'ATTACK': {
      const active = player.combat.activeAttack;
      if (active) {
        const def = player.profile.attacks[active.attackId];
        const heavy = active.attackId === 'ground_heavy' || active.attackId === 'air_heavy';
        if (active.tickInMove < def.startupTicks) {
          // Anticipation coil (stronger telegraph on heavy strikes)
          pose.scaleX = heavy ? 0.88 : 0.92;
          pose.scaleY = heavy ? 1.09 : 1.05;
          pose.offsetX = -active.facing * (heavy ? 6 : 4);
          pose.rotationRad = -active.facing * (heavy ? 0.08 : 0.04);
        } else if (active.tickInMove < def.startupTicks + def.activeTicks) {
          // Explosive strike lunge synced to active hitbox frames
          pose.scaleX = heavy ? 1.13 : 1.09;
          pose.scaleY = heavy ? 0.91 : 0.94;
          pose.offsetX = active.facing * (heavy ? 8 : 6);
          pose.rotationRad = active.facing * (heavy ? 0.09 : 0.06);
        } else {
          // Smooth follow-through easing back toward neutral during recovery
          const recProgress = Math.min(
            1,
            (active.tickInMove - (def.startupTicks + def.activeTicks)) /
              Math.max(1, def.recoveryTicks)
          );
          pose.scaleX = 1 + (1 - recProgress) * 0.04;
          pose.scaleY = 1 - (1 - recProgress) * 0.04;
          pose.offsetX = active.facing * (1 - recProgress) * 3;
        }
        break;
      }

      const activeSpec = player.combat.activeSpecial;
      if (activeSpec) {
        const spec = player.profile.special;
        if (activeSpec.tickInMove < spec.startupTicks) {
          // Clear special startup windup coil so enemies can react
          pose.scaleX = 0.87;
          pose.scaleY = 1.1;
          pose.offsetX = -activeSpec.facing * 6;
          pose.rotationRad = -activeSpec.facing * 0.07;
        } else if (activeSpec.tickInMove < spec.startupTicks + spec.activeTicks) {
          // Active special release / dash / slam posture
          if (spec.behavior === 'leap_slam') {
            const slamming = player.physics.velocity.y > 180;
            pose.scaleX = slamming ? 0.92 : 1.08;
            pose.scaleY = slamming ? 1.12 : 0.92;
            pose.rotationRad = activeSpec.facing * (slamming ? 0.14 : -0.06);
          } else {
            pose.scaleX = 1.13;
            pose.scaleY = 0.9;
            pose.offsetX = activeSpec.facing * 8;
            pose.rotationRad = activeSpec.facing * 0.09;
          }
        } else {
          // Readable recovery settle
          const recProgress = Math.min(
            1,
            (activeSpec.tickInMove - (spec.startupTicks + spec.activeTicks)) /
              Math.max(1, spec.recoveryTicks)
          );
          pose.scaleX = 1 + (1 - recProgress) * 0.05;
          pose.scaleY = 1 - (1 - recProgress) * 0.05;
          pose.offsetX = activeSpec.facing * (1 - recProgress) * 4;
        }
      }
      break;
    }

    case 'HURT': {
      pose.rotationRad = -player.physics.facing * 0.14;
      pose.scaleX = 1.06;
      pose.scaleY = 0.94;
      if (inHitstop || player.combat.hurtFlashTicks > 0) {
        pose.offsetX = (worldTick % 2 === 0 ? 1 : -1) * 3.5;
      }
      break;
    }
  }

  // Landing squash blends cleanly on top of ground transition
  if (player.combat.landSquashTicks > 0) {
    const ratio = player.combat.landSquashTicks / 6;
    pose.scaleX += 0.14 * ratio;
    pose.scaleY -= 0.13 * ratio;
  }

  return pose;
}
