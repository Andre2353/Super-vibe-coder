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
 * Computes crisp procedural secondary motion across ALL 18 PlayerAction states
 * (idle, run, dash_start, dash_pivot, jump_up, fall, fast_fall, wall_slide,
 * ledge_hang, dodge, air_dodge, hitstun, tumble, landing_lag, special_windup,
 * attack, respawn, ko), ensuring fighters always read lively and responsive.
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
      const phase = player.stateTicks * 0.12;
      const breath = Math.sin(phase);
      pose.scaleX = 1 - breath * 0.022;
      pose.scaleY = 1 + breath * 0.03;
      pose.offsetY = -Math.abs(breath) * 1.6;
      break;
    }

    case 'respawn': {
      const hover = Math.sin(worldTick * 0.16);
      pose.offsetY = -2 + hover * 2.5;
      pose.scaleY = 1 + hover * 0.02;
      break;
    }

    case 'dash_start': {
      pose.rotationRad = player.physics.facing * 0.18;
      pose.scaleX = 1.14;
      pose.scaleY = 0.88;
      pose.afterimageCount = 2;
      break;
    }

    case 'dash_pivot': {
      pose.rotationRad = -player.physics.facing * 0.14;
      pose.scaleX = 1.1;
      pose.scaleY = 0.9;
      pose.afterimageCount = 2;
      break;
    }

    case 'run': {
      const stride = player.stateTicks * 0.36;
      const speedTilt = Math.max(-0.14, Math.min(0.14, player.physics.velocity.x * 0.00028));
      pose.rotationRad = speedTilt;
      pose.scaleY = 1 + Math.sin(stride) * 0.04;
      pose.scaleX = 1 - Math.sin(stride) * 0.025;
      pose.offsetY = -Math.abs(Math.sin(stride * 0.5)) * 3.0;
      if (player.combat.passiveTimerTicks > 0 && player.characterId === 'samurai') {
        pose.afterimageCount = 1;
      }
      break;
    }

    case 'jump_up': {
      const riseFactor = Math.min(1, Math.abs(player.physics.velocity.y) / 760);
      pose.scaleX = 0.9 - riseFactor * 0.04;
      pose.scaleY = 1.08 + riseFactor * 0.06;
      pose.rotationRad = player.physics.facing * 0.06;
      break;
    }

    case 'fall': {
      const fallFactor = Math.min(1, Math.max(0, player.physics.velocity.y) / 780);
      pose.scaleX = 0.94;
      pose.scaleY = 1.05 + fallFactor * 0.05;
      pose.rotationRad = -player.physics.facing * (0.04 + fallFactor * 0.04);
      break;
    }

    case 'fast_fall': {
      pose.scaleX = 0.86;
      pose.scaleY = 1.16;
      pose.rotationRad = -player.physics.facing * 0.08;
      pose.afterimageCount = 1;
      break;
    }

    case 'wall_slide': {
      pose.rotationRad = -player.physics.wallNormalX * 0.1;
      pose.scaleX = 0.92;
      pose.scaleY = 1.06;
      pose.offsetX = player.physics.wallNormalX * -2;
      break;
    }

    case 'ledge_hang': {
      const sway = Math.sin(worldTick * 0.14);
      pose.rotationRad = player.physics.facing * (0.06 + sway * 0.025);
      pose.offsetY = 3 + sway * 1.2;
      break;
    }

    case 'dodge': {
      pose.alpha = Math.min(pose.alpha, 0.62);
      pose.scaleX = 1.1;
      pose.scaleY = 0.9;
      pose.rotationRad = player.physics.facing * 0.14;
      pose.afterimageCount = 2;
      break;
    }

    case 'air_dodge': {
      pose.alpha = Math.min(pose.alpha, 0.58);
      pose.scaleX = 1.12;
      pose.scaleY = 0.88;
      pose.rotationRad = player.physics.facing * 0.22;
      pose.afterimageCount = 3;
      break;
    }

    case 'landing_lag': {
      pose.scaleX = 1.16;
      pose.scaleY = 0.84;
      pose.offsetY = 2;
      break;
    }

    case 'special_windup': {
      const pulse = Math.sin(worldTick * 0.7) * 0.03;
      pose.scaleX = 0.92 - pulse;
      pose.scaleY = 1.08 + pulse;
      pose.offsetX = -player.physics.facing * 4;
      pose.telegraphGlow = true;
      break;
    }

    case 'attack': {
      const active = player.combat.activeAttack;
      if (active) {
        const def = player.profile.attacks[active.attackId];
        if (active.tickInMove < def.startupTicks) {
          pose.scaleX = 0.92;
          pose.scaleY = 1.06;
          pose.offsetX = -active.facing * 4;
        } else if (active.tickInMove < def.startupTicks + def.activeTicks) {
          pose.scaleX = 1.12;
          pose.scaleY = 0.92;
          pose.offsetX = active.facing * 7;
          pose.rotationRad = active.facing * 0.08;
          pose.smearArc = true;
          if (player.characterId === 'samurai') {
            pose.afterimageCount = 2;
          }
        } else {
          pose.scaleX = 1.03;
          pose.scaleY = 0.97;
        }
      } else if (player.combat.activeSpecial) {
        pose.scaleX = 1.12;
        pose.scaleY = 0.92;
        pose.offsetX = player.combat.activeSpecial.facing * 6;
        pose.smearArc = true;
        pose.afterimageCount = 2;
      }
      break;
    }

    case 'hitstun': {
      pose.rotationRad = -player.physics.facing * 0.16;
      pose.scaleX = 1.08;
      pose.scaleY = 0.92;
      break;
    }

    case 'tumble': {
      pose.rotationRad = (player.stateTicks * 0.42) * -player.physics.facing;
      pose.scaleX = 1.1;
      pose.scaleY = 0.9;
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
