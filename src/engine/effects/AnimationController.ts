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
        if (active.tickInMove < def.startupTicks) {
          pose.scaleX = 0.93;
          pose.scaleY = 1.05;
          pose.offsetX = -active.facing * 4;
        } else if (active.tickInMove < def.startupTicks + def.activeTicks) {
          pose.scaleX = 1.09;
          pose.scaleY = 0.94;
          pose.offsetX = active.facing * 6;
          pose.rotationRad = active.facing * 0.06;
        } else {
          pose.scaleX = 1.02;
          pose.scaleY = 0.98;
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
