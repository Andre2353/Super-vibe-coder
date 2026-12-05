import type { World } from '../core/World';
import {
  decodeInputMask,
  INPUT_BIT_DODGE,
  INPUT_BIT_DOWN,
  INPUT_BIT_HEAVY,
  INPUT_BIT_LEFT,
  INPUT_BIT_QUICK,
  INPUT_BIT_RIGHT,
  INPUT_BIT_SPECIAL,
  INPUT_BIT_UP,
} from '../input/InputManager';
import type {
  CpuDifficulty,
  PlayerInputFrame,
  PlayerRuntime,
  PlayerSlot,
  ProjectileRuntime,
} from '../types';

interface DifficultyTuning {
  decisionInterval: number;
  reactionChance: number;
  specialChance: number;
  heavyChance: number;
  dodgeChance: number;
}

const TUNING: Record<Exclude<CpuDifficulty, 'off'>, DifficultyTuning> = {
  easy: {
    decisionInterval: 10,
    reactionChance: 0.4,
    specialChance: 0.22,
    heavyChance: 0.25,
    dodgeChance: 0.2,
  },
  medium: {
    decisionInterval: 5,
    reactionChance: 0.72,
    specialChance: 0.48,
    heavyChance: 0.42,
    dodgeChance: 0.52,
  },
  hard: {
    decisionInterval: 2,
    reactionChance: 0.94,
    specialChance: 0.68,
    heavyChance: 0.55,
    dodgeChance: 0.82,
  },
};

/**
 * Deterministic CPU AI controller producing the exact 8-bit InputManager bitmask.
 * Uses only `world.rng` so replays and simulations remain 100% deterministic.
 * Implements mandatory Edge Recovery, projectile reaction/reflection, and archetype spacing.
 */
export class CpuController {
  private previousMask = 0;
  private cachedMoveMask = 0;
  private decisionCooldown = 0;

  public reset(): void {
    this.previousMask = 0;
    this.cachedMoveMask = 0;
    this.decisionCooldown = 0;
  }

  public computeInputFrame(
    world: World,
    slot: PlayerSlot,
    difficulty: CpuDifficulty
  ): PlayerInputFrame {
    if (difficulty === 'off') {
      this.previousMask = 0;
      return decodeInputMask(0, 0);
    }

    const mask = this.computeInputMask(world, slot, difficulty);
    const frame = decodeInputMask(mask, this.previousMask);
    this.previousMask = mask;
    return frame;
  }

  public computeInputMask(
    world: World,
    slot: PlayerSlot,
    difficulty: Exclude<CpuDifficulty, 'off'>
  ): number {
    const self = world.players[slot - 1]!;
    const opponent = world.players[slot === 1 ? 1 : 0]!;

    if (self.currentAction === 'ko' || world.phase !== 'fighting') {
      return 0;
    }

    const tune = TUNING[difficulty];

    // 1. MANDATORY EDGE RECOVERY — highest priority on every tick
    const recoveryMask = this.evaluateEdgeRecovery(world, self);
    if (recoveryMask !== null) {
      return recoveryMask;
    }

    // 2. PROJECTILE REACTION — dodge, jump over, or Cavalheiro shield-reflect
    const projThreat = this.findIncomingProjectile(world, self);
    if (projThreat && world.rng.next() < tune.reactionChance) {
      return this.reactToProjectile(self, projThreat, tune);
    }

    // 3. THROTTLED TACTICAL DECISION (spacing, pursuit, attacks, specials)
    if (this.decisionCooldown > 0) {
      this.decisionCooldown -= 1;
      return this.cachedMoveMask;
    }
    this.decisionCooldown = tune.decisionInterval;

    let mask = 0;
    const dx = opponent.physics.position.x - self.physics.position.x;
    const dy = opponent.physics.position.y - self.physics.position.y;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);
    const isZoner = self.profile.archetype === 'zoner';
    const hasProjectileSpecial = self.profile.special.behavior === 'projectile';

    // Movement & spacing
    const idealDist = isZoner ? 260 : 68;
    if (absDx > idealDist + 24) {
      mask |= dx > 0 ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
    } else if (isZoner && absDx < 135) {
      // Zoner backs up slightly unless near stage edge
      const mainPlat = this.getMainSolidPlatform(world);
      const safeLeft = mainPlat.x + 80;
      const safeRight = mainPlat.x + mainPlat.width - 80;
      if (dx > 0 && self.physics.position.x > safeLeft) {
        mask |= INPUT_BIT_LEFT;
      } else if (dx < 0 && self.physics.position.x < safeRight) {
        mask |= INPUT_BIT_RIGHT;
      }
    }

    // Platform vertical tracking
    if (dy < -90 && self.physics.grounded && world.rng.next() < tune.reactionChance) {
      mask |= INPUT_BIT_UP;
    }

    this.cachedMoveMask = mask & (INPUT_BIT_LEFT | INPUT_BIT_RIGHT);

    // Ranged Special with Aim Tilt
    const specialReady = self.combat.specialCooldownTicks === 0;
    if (
      specialReady &&
      hasProjectileSpecial &&
      absDx >= 115 &&
      absDx <= 540 &&
      world.rng.next() < tune.specialChance
    ) {
      // Face target before firing
      mask &= ~(INPUT_BIT_LEFT | INPUT_BIT_RIGHT);
      mask |= dx >= 0 ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
      if (dy < -45) mask |= INPUT_BIT_UP;
      else if (dy > 45) mask |= INPUT_BIT_DOWN;
      mask |= INPUT_BIT_SPECIAL;
      return mask;
    }

    // Melee Special (dash/shield/leap/blink)
    if (
      specialReady &&
      !hasProjectileSpecial &&
      absDx >= 75 &&
      absDx <= 230 &&
      absDy < 75 &&
      world.rng.next() < tune.specialChance * 0.85
    ) {
      mask |= dx >= 0 ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
      mask |= INPUT_BIT_SPECIAL;
      return mask;
    }

    // Close-range melee combat
    if (absDx < 86 && absDy < 64) {
      if (opponent.combat.damage >= 75 && world.rng.next() < tune.heavyChance) {
        mask |= INPUT_BIT_HEAVY;
      } else if (world.rng.next() < tune.reactionChance) {
        mask |= INPUT_BIT_QUICK;
      }
    }

    return mask;
  }

  private evaluateEdgeRecovery(world: World, self: PlayerRuntime): number | null {
    const mainPlat = this.getMainSolidPlatform(world);
    const leftEdge = mainPlat.x + 24;
    const rightEdge = mainPlat.x + mainPlat.width - 24;
    const pos = self.physics.position;

    const offLeft = pos.x < leftEdge;
    const offRight = pos.x > rightEdge;
    const belowStage = pos.y > mainPlat.y + 12;

    if (!offLeft && !offRight && !belowStage) {
      return null;
    }

    let mask = 0;
    const stageCenter = mainPlat.x + mainPlat.width * 0.5;
    mask |= pos.x < stageCenter ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;

    // Trigger jump when falling or below platform surface (pulse UP cleanly)
    const shouldJump =
      self.physics.jumpsRemaining > 0 &&
      (pos.y > mainPlat.y - 30 || self.physics.velocity.y > 120);

    if (shouldJump && (this.previousMask & INPUT_BIT_UP) === 0) {
      mask |= INPUT_BIT_UP;
    } else if (
      self.physics.jumpsRemaining === 0 &&
      self.combat.dodgeCooldownTicks === 0 &&
      pos.y > mainPlat.y - 40
    ) {
      mask |= INPUT_BIT_UP | INPUT_BIT_DODGE;
    }

    return mask;
  }

  private findIncomingProjectile(
    world: World,
    self: PlayerRuntime
  ): ProjectileRuntime | null {
    for (const proj of world.projectiles) {
      if (!proj.active || proj.ownerId === self.id) continue;
      const dx = self.physics.position.x - proj.position.x;
      const dy = Math.abs(self.physics.position.y - 40 - proj.position.y);
      if (Math.abs(dx) > 210 || dy > 72) continue;

      const movingToward =
        proj.archetype === 'zone' ||
        (dx > 0 && proj.velocity.x > 0) ||
        (dx < 0 && proj.velocity.x < 0);
      if (movingToward) {
        return proj;
      }
    }
    return null;
  }

  private reactToProjectile(
    self: PlayerRuntime,
    proj: ProjectileRuntime,
    tune: DifficultyTuning
  ): number {
    // Cavalheiro prioritizes Shield Reflect!
    if (
      self.profile.special.reflectsProjectiles &&
      self.combat.specialCooldownTicks === 0 &&
      proj.archetype !== 'zone'
    ) {
      const faceBit = proj.position.x >= self.physics.position.x ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
      return faceBit | INPUT_BIT_SPECIAL;
    }

    if (self.combat.dodgeCooldownTicks === 0 && worldRoll(self, tune.dodgeChance)) {
      return INPUT_BIT_DODGE;
    }

    if (self.physics.jumpsRemaining > 0 && (this.previousMask & INPUT_BIT_UP) === 0) {
      return INPUT_BIT_UP;
    }

    return 0;
  }

  private getMainSolidPlatform(world: World) {
    return (
      world.arena.platforms.find((p) => p.kind === 'solid') ??
      world.arena.platforms[0]!
    );
  }
}

function worldRoll(self: PlayerRuntime, threshold: number): boolean {
  // Deterministic lightweight check without perturbing RNG unnecessarily
  return ((self.stateTicks * 37 + Math.round(self.physics.position.x)) % 100) / 100 < threshold;
}
