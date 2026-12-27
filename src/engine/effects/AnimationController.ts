import type { PlayerRuntime } from '../types';

export interface ProceduralPoseTransform {
  scaleX: number;
  scaleY: number;
  rotationRad: number;
  offsetX: number;
  offsetY: number;
  alpha: number;
  whiteFlash: boolean;
  afterimageCount: number;
  telegraphGlow: boolean;
  smearArc: boolean;
}

/**
 * Computes subtle complementary secondary motion across ALL 19 PlayerAction states
 * on top of the dedicated 19-frame pixel-art reaction spritesheet so poses read
 * fluid without relying on harsh transforms over `idle`.
 *
 * Hitstop vibration is strictly localized to fighters actually frozen or hurt.
 */
export function computeProceduralPose(
  player: PlayerRuntime,
  worldTick: number,
  inGlobalHitstop: boolean
): ProceduralPoseTransform {
  const isLocallyFrozen = player.combat.hitstopTicks > 0;
  const shouldVibrate =
    isLocallyFrozen ||
    (inGlobalHitstop && (player.combat.hitstunTicks > 0 || player.combat.hurtFlashTicks > 0));

  const pose: ProceduralPoseTransform = {
    scaleX: 1,
    scaleY: 1,
    rotationRad: 0,
    offsetX: 0,
    offsetY: 0,
    alpha: 1,
    whiteFlash: player.combat.hurtFlashTicks > 0 && player.combat.hurtFlashTicks % 2 === 0,
    afterimageCount: 0,
    telegraphGlow: false,
    smearArc: false,
  };

  if (player.combat.invulnerabilityTicks > 0) {
    pose.alpha = Math.floor(worldTick / 3) % 2 === 0 ? 0.44 : 0.96;
  }

  switch (player.currentAction) {
    case 'idle': {
      const phase = player.stateTicks * 0.11;
      const breath = Math.sin(phase);
      pose.scaleX = 1 - breath * 0.012;
      pose.scaleY = 1 + breath * 0.015;
      pose.offsetY = -Math.abs(breath) * 0.9;
      break;
    }

    case 'respawn': {
      const hover = Math.sin(worldTick * 0.14);
      pose.offsetY = -2 + hover * 2.0;
      break;
    }

    case 'dash_start': {
      pose.rotationRad = player.physics.facing * 0.04;
      pose.afterimageCount = 2;
      break;
    }

    case 'dash_pivot': {
      pose.rotationRad = -player.physics.facing * 0.04;
      pose.afterimageCount = 2;
      break;
    }

    case 'run': {
      const stride = player.stateTicks * 0.34;
      pose.offsetY = -Math.abs(Math.sin(stride * 0.5)) * 1.4;
      if (player.combat.passiveTimerTicks > 0 && player.characterId === 'samurai') {
        pose.afterimageCount = 1;
      }
      break;
    }

    case 'jump_up': {
      pose.scaleY = 1.03;
      pose.scaleX = 0.98;
      break;
    }

    case 'fall': {
      pose.scaleY = 1.02;
      break;
    }

    case 'fast_fall': {
      pose.scaleY = 1.04;
      pose.afterimageCount = 1;
      break;
    }

    case 'wall_slide': {
      pose.offsetX = player.physics.wallNormalX * -1.5;
      break;
    }

    case 'ledge_hang': {
      const sway = Math.sin(worldTick * 0.12);
      pose.offsetY = 1.5 + sway * 0.8;
      break;
    }

    case 'dodge': {
      pose.alpha = Math.min(pose.alpha, 0.72);
      pose.afterimageCount = 2;
      break;
    }

    case 'air_dodge': {
      pose.alpha = Math.min(pose.alpha, 0.68);
      pose.afterimageCount = 3;
      break;
    }

    case 'landing_lag': {
      pose.scaleX = 1.04;
      pose.scaleY = 0.96;
      pose.offsetY = 1;
      break;
    }

    case 'special_windup': {
      pose.telegraphGlow = true;
      break;
    }

    case 'special_active': {
      const activeSpecial = player.combat.activeSpecial;
      pose.offsetX = (activeSpecial ? activeSpecial.facing : player.physics.facing) * 4;
      pose.smearArc = true;
      pose.afterimageCount = 2;
      break;
    }

    case 'attack': {
      const active = player.combat.activeAttack;
      if (active) {
        const def = player.profile.attacks[active.attackId];
        if (active.tickInMove < def.startupTicks) {
          pose.offsetX = -active.facing * 2;
        } else if (active.tickInMove < def.startupTicks + def.activeTicks) {
          pose.offsetX = active.facing * 4;
          pose.smearArc = true;
          if (player.characterId === 'samurai') {
            pose.afterimageCount = 2;
          }
        }
      } else if (player.combat.activeSpecial) {
        pose.offsetX = player.combat.activeSpecial.facing * 4;
        pose.smearArc = true;
        pose.afterimageCount = 2;
      }
      break;
    }

    case 'hitstun': {
      pose.offsetX = -player.physics.facing * 2;
      break;
    }

    case 'tumble': {
      pose.rotationRad = Math.sin(player.stateTicks * 0.25) * 0.14 * -player.physics.facing;
      pose.afterimageCount = 2;
      break;
    }

    case 'ko': {
      pose.alpha = 0;
      break;
    }
  }

  // Hitstop micro-vibration restricted ONLY to fighters locally frozen or hit
  if (shouldVibrate) {
    pose.offsetX += (worldTick % 2 === 0 ? 1 : -1) * 3.5;
  }

  if (player.combat.landSquashTicks > 0 && player.currentAction !== 'landing_lag') {
    const ratio = player.combat.landSquashTicks / 6;
    pose.scaleX += 0.14 * ratio;
    pose.scaleY -= 0.13 * ratio;
  }

  return pose;
}
