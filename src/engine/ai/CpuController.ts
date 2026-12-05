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

interface CpuSlotMemory {
  previousMask: number;
  cachedMoveMask: number;
  decisionCooldown: number;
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
 * Deterministic Multi-Agent CPU AI controller (supports up to 5 simultaneous CPUs
 * with strictly isolated per-slot state). Produces the exact 8-bit InputManager bitmask,
 * targets only living enemies, spreads out from teammates, and executes mandatory Edge Recovery.
 */
export class CpuController {
  private readonly memoryBySlot = new Map<PlayerSlot, CpuSlotMemory>();

  public reset(): void {
    this.memoryBySlot.clear();
  }

  public computeInputFrame(
    world: World,
    slot: PlayerSlot,
    difficulty: CpuDifficulty
  ): PlayerInputFrame {
    const mem = this.getSlotMemory(slot);
    if (difficulty === 'off') {
      mem.previousMask = 0;
      return decodeInputMask(0, 0);
    }

    const mask = this.computeInputMask(world, slot, difficulty, mem);
    const frame = decodeInputMask(mask, mem.previousMask);
    mem.previousMask = mask;
    return frame;
  }

  public selectTargetEnemy(world: World, self: PlayerRuntime): PlayerRuntime | null {
    let best: PlayerRuntime | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;

    for (const candidate of world.players) {
      if (
        candidate.id === self.id ||
        candidate.team === self.team ||
        candidate.eliminated ||
        candidate.currentAction === 'ko'
      ) {
        continue;
      }
      const dist = Math.hypot(
        candidate.physics.position.x - self.physics.position.x,
        candidate.physics.position.y - self.physics.position.y
      );
      // Prioritize closer enemies and high-damage enemies ready to be KO'd
      const damageBonus = candidate.combat.damage >= 75 ? candidate.combat.damage * 1.8 : 0;
      const score = damageBonus - dist;
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }

    return best;
  }

  private computeInputMask(
    world: World,
    slot: PlayerSlot,
    difficulty: Exclude<CpuDifficulty, 'off'>,
    mem: CpuSlotMemory
  ): number {
    const self = world.getPlayerById(slot);
    if (!self || self.eliminated || self.currentAction === 'ko' || world.phase !== 'fighting') {
      return 0;
    }

    const tune = TUNING[difficulty];

    // 1. MANDATORY EDGE RECOVERY — highest priority on every tick
    const recoveryMask = this.evaluateEdgeRecovery(world, self, mem);
    if (recoveryMask !== null) {
      return recoveryMask;
    }

    // 2. ENEMY PROJECTILE REACTION — dodge, jump over, or Cavalheiro shield-reflect
    const projThreat = this.findIncomingEnemyProjectile(world, self);
    if (projThreat && world.rng.next() < tune.reactionChance) {
      return this.reactToProjectile(self, projThreat, tune, mem);
    }

    const target = this.selectTargetEnemy(world, self);
    if (!target) {
      return 0;
    }

    // 3. THROTTLED TACTICAL DECISION (never hold stale action bits across cooldown ticks!)
    if (mem.decisionCooldown > 0) {
      mem.decisionCooldown -= 1;
      return mem.cachedMoveMask;
    }
    mem.decisionCooldown = tune.decisionInterval;

    // Release previously pressed action bits so consecutive attacks always trigger fresh edges
    mem.previousMask &= ~(INPUT_BIT_QUICK | INPUT_BIT_HEAVY | INPUT_BIT_SPECIAL | INPUT_BIT_DODGE);

    let mask = 0;
    const dx = target.physics.position.x - self.physics.position.x;
    const dy = target.physics.position.y - self.physics.position.y;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);
    const isZoner = self.profile.archetype === 'zoner';
    const hasProjectileSpecial = self.profile.special.behavior === 'projectile';

    // Movement & spacing + ally anti-stacking nudge
    const allyBias = this.computeAllySeparationDirection(world, self);
    const idealDist = isZoner ? 265 : 66;
    if (absDx > idealDist + 24) {
      mask |= dx > 0 ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
    } else if (isZoner && absDx < 135) {
      const mainPlat = this.getMainSolidPlatform(world);
      const safeLeft = mainPlat.x + 80;
      const safeRight = mainPlat.x + mainPlat.width - 80;
      if (dx > 0 && self.physics.position.x > safeLeft) {
        mask |= INPUT_BIT_LEFT;
      } else if (dx < 0 && self.physics.position.x < safeRight) {
        mask |= INPUT_BIT_RIGHT;
      }
    } else if (allyBias !== 0) {
      mask |= allyBias > 0 ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
    }

    if (dy < -90 && self.physics.grounded && world.rng.next() < tune.reactionChance) {
      mask |= INPUT_BIT_UP;
    }

    mem.cachedMoveMask = mask & (INPUT_BIT_LEFT | INPUT_BIT_RIGHT);

    // Ranged Special with Aim Tilt
    const specialReady = self.combat.specialCooldownTicks === 0;
    if (
      specialReady &&
      hasProjectileSpecial &&
      absDx >= 115 &&
      absDx <= 540 &&
      world.rng.next() < tune.specialChance
    ) {
      mask &= ~(INPUT_BIT_LEFT | INPUT_BIT_RIGHT);
      mask |= dx >= 0 ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
      if (dy < -45) mask |= INPUT_BIT_UP;
      else if (dy > 45) mask |= INPUT_BIT_DOWN;
      mask |= INPUT_BIT_SPECIAL;
      return mask;
    }

    // Melee Special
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
      if (target.combat.damage >= 75 && world.rng.next() < tune.heavyChance) {
        mask |= INPUT_BIT_HEAVY;
      } else if (world.rng.next() < tune.reactionChance) {
        mask |= INPUT_BIT_QUICK;
      }
    }

    return mask;
  }

  private computeAllySeparationDirection(world: World, self: PlayerRuntime): -1 | 0 | 1 {
    for (const ally of world.players) {
      if (ally.id === self.id || ally.team !== self.team || ally.eliminated || ally.currentAction === 'ko') {
        continue;
      }
      const dx = self.physics.position.x - ally.physics.position.x;
      const dy = Math.abs(self.physics.position.y - ally.physics.position.y);
      if (Math.abs(dx) < 56 && dy < 52) {
        return dx >= 0 ? 1 : -1;
      }
    }
    return 0;
  }

  private evaluateEdgeRecovery(
    world: World,
    self: PlayerRuntime,
    mem: CpuSlotMemory
  ): number | null {
    const mainPlat = this.getMainSolidPlatform(world);
    const leftEdge = mainPlat.x + 24;
    const rightEdge = mainPlat.x + mainPlat.width - 24;
    const pos = self.physics.position;

    if (pos.x >= leftEdge && pos.x <= rightEdge && pos.y <= mainPlat.y + 12) {
      return null;
    }

    let mask = 0;
    const stageCenter = mainPlat.x + mainPlat.width * 0.5;
    mask |= pos.x < stageCenter ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;

    const shouldJump =
      self.physics.jumpsRemaining > 0 &&
      (pos.y > mainPlat.y - 30 || self.physics.velocity.y > 120);

    if (shouldJump && (mem.previousMask & INPUT_BIT_UP) === 0) {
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

  private findIncomingEnemyProjectile(
    world: World,
    self: PlayerRuntime
  ): ProjectileRuntime | null {
    for (const proj of world.projectiles) {
      if (!proj.active || proj.ownerId === self.id || proj.ownerTeam === self.team) continue;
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
    tune: DifficultyTuning,
    mem: CpuSlotMemory
  ): number {
    if (
      self.profile.special.reflectsProjectiles &&
      self.combat.specialCooldownTicks === 0 &&
      proj.archetype !== 'zone'
    ) {
      const faceBit = proj.position.x >= self.physics.position.x ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
      return faceBit | INPUT_BIT_SPECIAL;
    }

    if (self.combat.dodgeCooldownTicks === 0 && deterministicRoll(self, tune.dodgeChance)) {
      return INPUT_BIT_DODGE;
    }

    if (self.physics.jumpsRemaining > 0 && (mem.previousMask & INPUT_BIT_UP) === 0) {
      return INPUT_BIT_UP;
    }

    return 0;
  }

  private getSlotMemory(slot: PlayerSlot): CpuSlotMemory {
    let mem = this.memoryBySlot.get(slot);
    if (!mem) {
      mem = { previousMask: 0, cachedMoveMask: 0, decisionCooldown: 0 };
      this.memoryBySlot.set(slot, mem);
    }
    return mem;
  }

  private getMainSolidPlatform(world: World) {
    return (
      world.arena.platforms.find((p) => p.kind === 'solid') ??
      world.arena.platforms[0]!
    );
  }
}

function deterministicRoll(self: PlayerRuntime, threshold: number): boolean {
  return ((self.stateTicks * 37 + self.id * 19 + Math.round(self.physics.position.x)) % 100) / 100 < threshold;
}
