import { resolveArenaLedges } from '../../data/arenas/ArenaSchema';
import { SeededRng } from '../core/SeededRng';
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
  LedgeAnchor,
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
  ledgeTrumpChance: number;
}

interface CpuSlotMemory {
  previousMask: number;
  cachedMoveMask: number;
  decisionCooldown: number;
  seed: number;
  rng: SeededRng;
}

const TUNING: Record<Exclude<CpuDifficulty, 'off'>, DifficultyTuning> = {
  easy: {
    decisionInterval: 10,
    reactionChance: 0.4,
    specialChance: 0.22,
    heavyChance: 0.25,
    dodgeChance: 0.2,
    ledgeTrumpChance: 0,
  },
  medium: {
    decisionInterval: 5,
    reactionChance: 0.72,
    specialChance: 0.48,
    heavyChance: 0.42,
    dodgeChance: 0.52,
    ledgeTrumpChance: 0.55,
  },
  hard: {
    decisionInterval: 2,
    reactionChance: 0.94,
    specialChance: 0.68,
    heavyChance: 0.55,
    dodgeChance: 0.82,
    ledgeTrumpChance: 0.9,
  },
};

const LEDGE_CAMP_THREAT_DISTANCE = 95;
const LEDGE_TRUMP_PURSUIT_DISTANCE = 160;
const LEDGE_TRUMP_DROP_PROXIMITY = 28;

/**
 * Deterministic Multi-Agent CPU AI controller (supports up to 5 simultaneous CPUs
 * with strictly isolated per-slot state). Produces the exact 8-bit InputManager bitmask,
 * targets only living enemies, spreads out from teammates, uses SeededRng exclusively,
 * and executes Ledge Climb, Ledge Jump, Wall-Jump recovery, and Offensive Ledge Trump.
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
    const mem = this.getSlotMemory(slot, world.seed);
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

    // 1. LEDGE HANG TACTICS — Ledge Jump vs Ledge Climb
    if (self.physics.grabbedLedgeId !== null) {
      return this.evaluateLedgeHangAction(world, self, difficulty, mem);
    }

    // 2. WALL-SLIDE -> WALL-JUMP RECOVERY (preserve aerial jumps when below lip)
    if (self.physics.wallSliding) {
      const wallJumpMask = this.evaluateWallSlideRecovery(world, self, mem);
      if (wallJumpMask !== null) {
        return wallJumpMask;
      }
    }

    // 3. MANDATORY EDGE RECOVERY — highest priority when off-stage
    const recoveryMask = this.evaluateEdgeRecovery(world, self, mem);
    if (recoveryMask !== null) {
      return recoveryMask;
    }

    // 4. OFFENSIVE LEDGE TRUMP — drop to steal an occupied enemy ledge on medium/hard
    const trumpMask = this.evaluateOffensiveLedgeTrump(world, self, tune, mem);
    if (trumpMask !== null) {
      return trumpMask;
    }

    // 5. ENEMY PROJECTILE REACTION — dodge, jump over, or Cavalheiro shield-reflect
    const projThreat = this.findIncomingEnemyProjectile(world, self);
    if (projThreat && mem.rng.next() < tune.reactionChance) {
      return this.reactToProjectile(self, projThreat, tune, mem);
    }

    const target = this.selectTargetEnemy(world, self);
    if (!target) {
      return 0;
    }

    // 6. THROTTLED TACTICAL DECISION (never hold stale action bits across cooldown ticks!)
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

    if (dy < -90 && self.physics.grounded && mem.rng.next() < tune.reactionChance) {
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
      mem.rng.next() < tune.specialChance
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
      mem.rng.next() < tune.specialChance * 0.85
    ) {
      mask |= dx >= 0 ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
      mask |= INPUT_BIT_SPECIAL;
      return mask;
    }

    // Close-range & tactical reads: Samurai glass-cannon evasion, whiff punish & ledge trap
    const targetAttacking =
      target.currentAction === 'attack' || target.currentAction === 'special_active';
    const targetVulnerable =
      target.currentAction === 'landing_lag' ||
      target.currentAction === 'special_windup' ||
      (target.combat.activeAttack !== null &&
        target.combat.activeAttack.tickInMove >=
          target.profile.attacks[target.combat.activeAttack.attackId].startupTicks +
            target.profile.attacks[target.combat.activeAttack.attackId].activeTicks);

    // Final-boss Samurai evades sharply at high damage when threatened up close
    if (
      difficulty === 'hard' &&
      self.characterId === 'samurai' &&
      self.combat.damage >= 75 &&
      targetAttacking &&
      absDx < 110 &&
      self.combat.dodgeCooldownTicks === 0
    ) {
      return (dx >= 0 ? INPUT_BIT_LEFT : INPUT_BIT_RIGHT) | INPUT_BIT_DODGE;
    }

    // Hard NPC ledge-trap pressure against hanging opponents
    if (
      difficulty === 'hard' &&
      target.currentAction === 'ledge_hang' &&
      self.physics.grounded &&
      absDx < 165
    ) {
      mask |= dx >= 0 ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
      if (absDx < 96) {
        mask |= specialReady ? INPUT_BIT_SPECIAL : INPUT_BIT_HEAVY;
      }
      return mask;
    }

    // Whiff-punish read on medium/hard
    if (
      (difficulty === 'medium' || difficulty === 'hard') &&
      targetVulnerable &&
      absDx < 130 &&
      absDy < 72
    ) {
      mask |= dx >= 0 ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
      if (difficulty === 'hard' && specialReady && target.combat.damage >= 60) {
        mask |= INPUT_BIT_SPECIAL;
      } else {
        mask |= target.combat.damage >= 65 ? INPUT_BIT_HEAVY : INPUT_BIT_QUICK;
      }
      return mask;
    }

    // Close-range melee combat
    if (absDx < 86 && absDy < 64) {
      if (target.combat.damage >= 75 && mem.rng.next() < tune.heavyChance) {
        mask |= INPUT_BIT_HEAVY;
      } else if (mem.rng.next() < tune.reactionChance) {
        mask |= INPUT_BIT_QUICK;
      }
    }

    return mask;
  }

  private evaluateLedgeHangAction(
    world: World,
    self: PlayerRuntime,
    difficulty: Exclude<CpuDifficulty, 'off'>,
    mem: CpuSlotMemory
  ): number {
    const ledges = resolveArenaLedges(world.arena);
    const ledge = ledges.find((l) => l.id === self.physics.grabbedLedgeId);
    if (!ledge) {
      return 0;
    }

    const stageBit = ledge.side === 'left' ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;

    if (difficulty === 'medium' || difficulty === 'hard') {
      const enemyCampingLip = world.players.some((candidate) => {
        if (
          candidate.id === self.id ||
          candidate.team === self.team ||
          candidate.eliminated ||
          candidate.currentAction === 'ko' ||
          !candidate.physics.grounded
        ) {
          return false;
        }
        const dist = Math.hypot(
          candidate.physics.position.x - ledge.position.x,
          candidate.physics.position.y - ledge.position.y
        );
        return dist < LEDGE_CAMP_THREAT_DISTANCE;
      });

      if (enemyCampingLip) {
        // Ensure a fresh UP edge trigger for Ledge Jump
        mem.previousMask &= ~INPUT_BIT_UP;
        return INPUT_BIT_UP | stageBit;
      }
    }

    return stageBit;
  }

  private evaluateWallSlideRecovery(
    world: World,
    self: PlayerRuntime,
    mem: CpuSlotMemory
  ): number | null {
    const mainPlat = this.getMainSolidPlatform(world);
    const isOffStageBelowLip = self.physics.position.y > mainPlat.y + 12;
    if (!isOffStageBelowLip) {
      return null;
    }

    const stageCenter = mainPlat.x + mainPlat.width * 0.5;
    const towardStageBit =
      self.physics.position.x < stageCenter ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;

    // Ensure fresh UP edge trigger so LocomotionSystem fires a Wall-Jump immediately
    mem.previousMask &= ~INPUT_BIT_UP;
    return INPUT_BIT_UP | towardStageBit;
  }

  private evaluateOffensiveLedgeTrump(
    world: World,
    self: PlayerRuntime,
    tune: DifficultyTuning,
    mem: CpuSlotMemory
  ): number | null {
    if (tune.ledgeTrumpChance <= 0 || !self.physics.grounded) {
      return null;
    }

    const ledges = resolveArenaLedges(world.arena);
    let targetLedge: LedgeAnchor | null = null;
    let bestDist = Number.POSITIVE_INFINITY;

    for (const enemy of world.players) {
      if (
        enemy.id === self.id ||
        enemy.team === self.team ||
        enemy.eliminated ||
        enemy.currentAction === 'ko' ||
        enemy.physics.grabbedLedgeId === null
      ) {
        continue;
      }
      const ledge = ledges.find((l) => l.id === enemy.physics.grabbedLedgeId);
      if (!ledge) continue;

      const dist = Math.hypot(
        ledge.position.x - self.physics.position.x,
        ledge.position.y - self.physics.position.y
      );
      if (dist <= LEDGE_TRUMP_PURSUIT_DISTANCE && dist < bestDist) {
        bestDist = dist;
        targetLedge = ledge;
      }
    }

    if (!targetLedge) {
      return null;
    }

    if (mem.rng.next() >= tune.ledgeTrumpChance) {
      return null;
    }

    const outwardSign = targetLedge.side === 'left' ? -1 : 1;
    const lipRunTargetX = targetLedge.position.x + outwardSign * LEDGE_TRUMP_DROP_PROXIMITY;
    const dx = lipRunTargetX - self.physics.position.x;
    const moveBit = dx >= 0 ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
    mem.cachedMoveMask = moveBit;
    return moveBit;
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

    if (self.combat.dodgeCooldownTicks === 0 && mem.rng.next() < tune.dodgeChance) {
      return INPUT_BIT_DODGE;
    }

    if (self.physics.jumpsRemaining > 0 && (mem.previousMask & INPUT_BIT_UP) === 0) {
      return INPUT_BIT_UP;
    }

    return 0;
  }

  private getSlotMemory(slot: PlayerSlot, worldSeed: number): CpuSlotMemory {
    let mem = this.memoryBySlot.get(slot);
    if (!mem || mem.seed !== worldSeed) {
      const slotSeed = (worldSeed ^ Math.imul(slot, 0x9e3779b9)) >>> 0;
      mem = {
        previousMask: 0,
        cachedMoveMask: 0,
        decisionCooldown: 0,
        seed: worldSeed,
        rng: new SeededRng(slotSeed),
      };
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
