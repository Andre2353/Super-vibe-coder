/**
 * Deterministic 32-bit PRNG (Mulberry32) + FNV-1a 32-bit WorldState Checksum.
 * Used across authoritative combat simulation, AI decisions, and P2P rollback verification
 * so Math.random() is never invoked in gameplay logic.
 */
export class SeededRng {
  private state: number;

  public constructor(seed: number) {
    this.state = (seed >>> 0) || 0x6d2b79f5;
  }

  public next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public nextRange(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  public nextSigned(): number {
    return this.next() * 2 - 1;
  }

  public nextBool(probability = 0.5): boolean {
    return this.next() < probability;
  }

  public nextInt(minInclusive: number, maxInclusive: number): number {
    const span = maxInclusive - minInclusive + 1;
    if (span <= 1) {
      return minInclusive;
    }
    return minInclusive + Math.floor(this.next() * span);
  }

  public clone(): SeededRng {
    const copy = new SeededRng(1);
    copy.setState(this.state);
    return copy;
  }

  public fork(salt: number): SeededRng {
    return new SeededRng((this.state ^ (salt >>> 0)) >>> 0);
  }

  public getState(): number {
    return this.state >>> 0;
  }

  public setState(state: number): void {
    this.state = (state >>> 0) || 0x6d2b79f5;
  }
}

export const FNV1A_32_OFFSET = 0x811c9dc5;
const FNV1A_32_PRIME = 0x01000193;

export function fnv1aMixInt32(hash: number, value: number): number {
  let h = hash >>> 0;
  const v = value | 0;
  h ^= v & 0xff;
  h = Math.imul(h, FNV1A_32_PRIME) >>> 0;
  h ^= (v >>> 8) & 0xff;
  h = Math.imul(h, FNV1A_32_PRIME) >>> 0;
  h ^= (v >>> 16) & 0xff;
  h = Math.imul(h, FNV1A_32_PRIME) >>> 0;
  h ^= (v >>> 24) & 0xff;
  return Math.imul(h, FNV1A_32_PRIME) >>> 0;
}

export function fnv1aMixString(hash: number, text: string): number {
  let h = hash >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i) & 0xff;
    h = Math.imul(h, FNV1A_32_PRIME) >>> 0;
  }
  return h;
}

export interface HashableFighterState {
  readonly slotId: number;
  readonly eliminated: boolean;
  readonly lastHitById?: number | null;
  readonly lastHitByTicksRemaining?: number;
  readonly physics: {
    readonly position: { readonly x: number; readonly y: number };
    readonly velocity: { readonly x: number; readonly y: number };
    readonly grounded: boolean;
    readonly facing: -1 | 1;
    readonly jumpsRemaining: number;
    readonly wallSliding?: boolean;
    readonly wallNormalX?: number;
    readonly grabbedLedgeId?: string | null;
    readonly dropThroughTicks?: number;
    readonly coyoteTicks?: number;
    readonly dashPivotTicks?: number;
    readonly initialDashTicks?: number;
    readonly ledgeRegrabCount?: number;
    readonly ledgeReleaseCooldownTicks?: number;
  };
  readonly combat: {
    readonly damage: number;
    readonly stocks: number;
    readonly hitstunTicks: number;
    readonly hitstopTicks?: number;
    readonly invulnerabilityTicks: number;
    readonly dodgeTicksRemaining: number;
    readonly dodgeCooldownTicks: number;
    readonly specialCooldownTicks?: number;
    readonly landingLagTicks?: number;
    readonly passiveStacks?: number;
    readonly passiveTimerTicks?: number;
    readonly passiveCooldownTicks?: number;
    readonly passiveAnchorX?: number;
    readonly passiveAnchorY?: number;
  };
}

export interface HashableWorldState {
  readonly tick: number;
  readonly hitstopTicksRemaining: number;
  readonly rng: { readonly getState: () => number };
  readonly dynamicArena?: {
    readonly enabled: boolean;
    readonly resolvedArenaId: string;
    readonly phase: string;
    readonly phaseTicks: number;
    readonly ticksSinceLastKo: number;
    readonly activeTierIndex: number;
    readonly lavaLevelY: number;
    readonly dynamicBlastBottomY: number;
    readonly counterweightAngleRad: number;
    readonly counterweightAngularVel: number;
    readonly windVectorX: number;
    readonly windVectorY: number;
    readonly currentDirectionX: -1 | 1;
    readonly tidePulse?: string;
    readonly glyphPolaritySign?: -1 | 1;
    readonly overheatedPlatformIds?: readonly string[];
    readonly overheatTelegraphPlatformIds?: readonly string[];
    readonly overheatCycleTicks?: number;
    readonly collapsedPlatformIds: readonly string[];
    readonly solidifiedPlatformIds: readonly string[];
    readonly minionParryCooldownBySlot?: Readonly<Record<number, number>>;
    readonly powerUp: {
      readonly id: number;
      readonly kind: string;
      readonly position: { readonly x: number; readonly y: number };
      readonly lifeTicks: number;
    } | null;
    readonly minions: readonly {
      readonly id: number;
      readonly position: { readonly x: number; readonly y: number };
      readonly parriedTicks?: number;
      readonly lifeTicks: number;
    }[];
  };
  readonly players: readonly HashableFighterState[];
  readonly projectiles: readonly {
    readonly id: number;
    readonly active: boolean;
    readonly position: { readonly x: number; readonly y: number };
    readonly velocity: { readonly x: number; readonly y: number };
    readonly lifeTicks: number;
  }[];
}

/**
 * Computes a deterministic 32-bit FNV-1a state hash across tick, PRNG, sorted fighter slots,
 * and active projectiles. Any 1-bit divergence in P2P rollback or replay tests alters this hash.
 */
export function computeWorldStateHash(world: HashableWorldState): number {
  let h = FNV1A_32_OFFSET;
  h = fnv1aMixInt32(h, world.tick);
  h = fnv1aMixInt32(h, world.hitstopTicksRemaining);
  h = fnv1aMixInt32(h, world.rng.getState());

  const orderedPlayers = [...world.players].sort((a, b) => a.slotId - b.slotId);
  for (const p of orderedPlayers) {
    h = fnv1aMixInt32(h, p.slotId);
    h = fnv1aMixInt32(h, p.eliminated ? 1 : 0);
    h = fnv1aMixInt32(h, p.lastHitById ?? 0);
    h = fnv1aMixInt32(h, p.lastHitByTicksRemaining ?? 0);
    h = fnv1aMixInt32(h, Math.round(p.physics.position.x * 100));
    h = fnv1aMixInt32(h, Math.round(p.physics.position.y * 100));
    h = fnv1aMixInt32(h, Math.round(p.physics.velocity.x * 100));
    h = fnv1aMixInt32(h, Math.round(p.physics.velocity.y * 100));
    h = fnv1aMixInt32(h, p.physics.grounded ? 1 : 0);
    h = fnv1aMixInt32(h, p.physics.facing);
    h = fnv1aMixInt32(h, p.physics.jumpsRemaining);
    h = fnv1aMixInt32(h, p.physics.wallSliding ? 1 : 0);
    h = fnv1aMixInt32(h, p.physics.wallNormalX ?? 0);
    if (p.physics.grabbedLedgeId) {
      h = fnv1aMixString(h, p.physics.grabbedLedgeId);
    }
    h = fnv1aMixInt32(h, p.physics.dropThroughTicks ?? 0);
    h = fnv1aMixInt32(h, p.physics.coyoteTicks ?? 0);
    h = fnv1aMixInt32(h, p.physics.dashPivotTicks ?? 0);
    h = fnv1aMixInt32(h, p.physics.initialDashTicks ?? 0);
    h = fnv1aMixInt32(h, p.physics.ledgeRegrabCount ?? 0);
    h = fnv1aMixInt32(h, p.physics.ledgeReleaseCooldownTicks ?? 0);
    h = fnv1aMixInt32(h, Math.round(p.combat.damage * 100));
    h = fnv1aMixInt32(h, p.combat.stocks);
    h = fnv1aMixInt32(h, p.combat.hitstunTicks);
    h = fnv1aMixInt32(h, p.combat.hitstopTicks ?? 0);
    h = fnv1aMixInt32(h, p.combat.invulnerabilityTicks);
    h = fnv1aMixInt32(h, p.combat.dodgeTicksRemaining);
    h = fnv1aMixInt32(h, p.combat.dodgeCooldownTicks);
    h = fnv1aMixInt32(h, p.combat.specialCooldownTicks ?? 0);
    h = fnv1aMixInt32(h, p.combat.landingLagTicks ?? 0);
    h = fnv1aMixInt32(h, p.combat.passiveStacks ?? 0);
    h = fnv1aMixInt32(h, p.combat.passiveTimerTicks ?? 0);
    h = fnv1aMixInt32(h, p.combat.passiveCooldownTicks ?? 0);
    h = fnv1aMixInt32(h, Math.round((p.combat.passiveAnchorX ?? 0) * 10));
    h = fnv1aMixInt32(h, Math.round((p.combat.passiveAnchorY ?? 0) * 10));
  }

  for (const proj of world.projectiles) {
    if (!proj.active) continue;
    h = fnv1aMixInt32(h, proj.id);
    h = fnv1aMixInt32(h, Math.round(proj.position.x * 100));
    h = fnv1aMixInt32(h, Math.round(proj.position.y * 100));
    h = fnv1aMixInt32(h, Math.round(proj.velocity.x * 100));
    h = fnv1aMixInt32(h, Math.round(proj.velocity.y * 100));
    h = fnv1aMixInt32(h, proj.lifeTicks);
  }

  if (world.dynamicArena) {
    const da = world.dynamicArena;
    h = fnv1aMixInt32(h, da.enabled ? 1 : 0);
    h = fnv1aMixString(h, da.resolvedArenaId);
    if (da.enabled) {
      h = fnv1aMixString(h, da.phase);
      h = fnv1aMixInt32(h, da.phaseTicks);
      h = fnv1aMixInt32(h, da.ticksSinceLastKo);
      h = fnv1aMixInt32(h, da.activeTierIndex);
      h = fnv1aMixInt32(h, Math.round(da.lavaLevelY * 10));
      h = fnv1aMixInt32(h, Math.round(da.dynamicBlastBottomY * 10));
      h = fnv1aMixInt32(h, Math.round(da.counterweightAngleRad * 1000));
      h = fnv1aMixInt32(h, Math.round(da.counterweightAngularVel * 100));
      h = fnv1aMixInt32(h, Math.round(da.windVectorX * 10));
      h = fnv1aMixInt32(h, Math.round(da.windVectorY * 10));
      h = fnv1aMixInt32(h, da.currentDirectionX);
      if (da.tidePulse) {
        h = fnv1aMixString(h, da.tidePulse);
      }
      h = fnv1aMixInt32(h, da.glyphPolaritySign ?? 1);
      h = fnv1aMixInt32(h, da.overheatCycleTicks ?? 0);
      for (const pid of da.collapsedPlatformIds) {
        h = fnv1aMixString(h, pid);
      }
      for (const pid of da.solidifiedPlatformIds) {
        h = fnv1aMixString(h, pid);
      }
      if (da.overheatedPlatformIds) {
        for (const pid of da.overheatedPlatformIds) {
          h = fnv1aMixString(h, pid);
        }
      }
      if (da.overheatTelegraphPlatformIds) {
        for (const pid of da.overheatTelegraphPlatformIds) {
          h = fnv1aMixString(h, pid);
        }
      }
      if (da.minionParryCooldownBySlot) {
        const slots = Object.keys(da.minionParryCooldownBySlot)
          .map(Number)
          .sort((a, b) => a - b);
        for (const slot of slots) {
          h = fnv1aMixInt32(h, slot);
          h = fnv1aMixInt32(h, da.minionParryCooldownBySlot[slot] ?? 0);
        }
      }
      if (da.powerUp) {
        h = fnv1aMixInt32(h, da.powerUp.id);
        h = fnv1aMixString(h, da.powerUp.kind);
        h = fnv1aMixInt32(h, Math.round(da.powerUp.position.x * 10));
        h = fnv1aMixInt32(h, da.powerUp.lifeTicks);
      }
      for (const m of da.minions) {
        h = fnv1aMixInt32(h, m.id);
        h = fnv1aMixInt32(h, Math.round(m.position.x * 10));
        h = fnv1aMixInt32(h, m.parriedTicks ?? 0);
        h = fnv1aMixInt32(h, m.lifeTicks);
      }
    }
  }

  return h >>> 0;
}
