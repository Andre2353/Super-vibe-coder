import { applyPercentageDamage } from '../combat/DamageSystem';
import type { World } from '../core/World';
import type {
  ActiveArenaBuff,
  ArenaDefinition,
  ArenaId,
  ArenaPowerUpId,
  DynamicArenaHudSummary,
  DynamicArenaState,
  PlatformDefinition,
  PlayerInputFrame,
  PlayerRuntime,
  Vector2,
} from '../types';

export const DYNAMIC_ARENA_CONFIG = {
  IDLE_TICKS: 240,
  TELEGRAPH_TICKS: 90,
  ACTIVE_TICKS: 180,
  RECOVER_TICKS: 90,
  ABYSS_MINION_KO_THRESHOLD_TICKS: 600,
  ABYSS_MAX_MINIONS: 3,
  MINION_LIFE_TICKS: 300,
  MINION_TELEGRAPH_TICKS: 18,
  MINION_POST_HIT_EXIT_TICKS: 16,
  MINION_MOVE_SPEED: 230,
  MINION_HIT_RANGE: 48,
  MINION_HIT_DAMAGE: 7,
  MINION_HIT_COOLDOWN_TICKS: 36,
  MINION_KNOCKBACK_SPEED: 350,
  LAVA_LOW_Y: 840,
  LAVA_TIER1_Y: 610,
  // Keeps all 3 upper platforms (y=505, y=505, y=365) strictly above peak lava
  LAVA_TIER2_Y: 530,
  LAVA_RISE_SPEED_PER_TICK: 1.15,
  LAVA_BLAST_OFFSET_Y: 18,
  LAVA_DAMAGE: 8,
  LAVA_POP_VY: -520,
  COUNTERWEIGHT_MAX_ANGLE_RAD: 0.42,
  COUNTERWEIGHT_OMEGA: 0.04,
  COUNTERWEIGHT_SLIDE_ACCEL: 740,
  WIND_BASE_X: 520,
  WIND_BASE_Y: 95,
  WIND_STRATA_SPLIT_Y: 480,
  WIND_PROJ_FACTOR: 1.35,
  WIND_GROUNDED_FACTOR: 0.45,
  POWERUP_SPAWN_COOLDOWN_TICKS: 360,
  POWERUP_LIFE_TICKS: 420,
  POWERUP_PICKUP_RADIUS: 42,
  POWERUP_BUFF_DURATION_TICKS: 360,
  PENDULUM_BASE_X: 800,
  PENDULUM_SWING_AMPLITUDE: 340,
  PENDULUM_HIT_RADIUS: 68,
  PENDULUM_DAMAGE: 14,
  PENDULUM_PUSH_VX: 780,
  PENDULUM_PUSH_VY: -440,
  PENDULUM_HITSTUN_TICKS: 22,
  OVERHEAT_COOL_TICKS: 120,
  OVERHEAT_TELEGRAPH_TICKS: 75,
  OVERHEAT_ACTIVE_TICKS: 90,
  OVERHEAT_DAMAGE: 4,
  OVERHEAT_POP_VY: -260,
  OVERHEAT_HITSTUN_TICKS: 8,
  COUNTERWEIGHT_WEIGHT_TORQUE_SCALE: 0.65,
  COUNTERWEIGHT_STIFFNESS: 2.8,
  COUNTERWEIGHT_DAMPING: 2.4,
  COUNTERWEIGHT_MAX_ANGULAR_VEL: 1.8,
  MINION_PARRY_RANGE: 62,
  MINION_PARRY_STUN_TICKS: 18,
  MINION_PARRY_COOLDOWN_TICKS: 90,
  MINION_PARRY_PUSH_VX: 240,
  TIDE_HIGH_TICKS: 90,
  TIDE_LOW_TICKS: 150,
  TIDE_LOW_SCALE: 0.55,
  SOLIDIFIED_MIN_HEIGHT: 28,
  HAZARD_SDI_SHIFT: 8,
} as const;

const FORJA_OVERHEAT_PLATFORMS = [
  'forja_left_low',
  'forja_right_low',
  'forja_center_high',
] as const;

export const ARENA_POWERUP_META: Readonly<
  Record<ArenaId, { kind: ArenaPowerUpId; name: string; color: string; hazardName: string }>
> = {
  bastilha_flutuante: {
    kind: 'wind_banner',
    name: 'Estandarte de Vento',
    color: '#63f5ff',
    hazardName: 'Colapso & Contrapeso',
  },
  ponte_do_abismo: {
    kind: 'void_anchor',
    name: 'Âncora do Vazio',
    color: '#b48cff',
    hazardName: 'Cortejo da Morte',
  },
  santuario_das_ruinas: {
    kind: 'solar_relic',
    name: 'Relíquia Solar',
    color: '#ffe066',
    hazardName: 'Pulso & Polaridade',
  },
  forja_vulcanica: {
    kind: 'slag_core',
    name: 'Núcleo de Escória',
    color: '#ff7b36',
    hazardName: 'Escalada de Lava',
  },
  catedral_do_eclipse: {
    kind: 'creator_prism',
    name: 'Prisma do Criador',
    color: '#f7d774',
    hazardName: 'Janela de Contrapeso',
  },
  relicario_das_mares: {
    kind: 'tide_pearl',
    name: 'Pérola de Maré',
    color: '#6fffe9',
    hazardName: 'Corrente Invertida',
  },
};

export function createInitialDynamicArenaState(
  enabled = false,
  arena?: ArenaDefinition
): DynamicArenaState {
  return {
    enabled,
    resolvedArenaId: arena?.id ?? 'bastilha_flutuante',
    phase: 'idle',
    phaseTicks: 0,
    ticksSinceLastKo: 0,
    activeTierIndex: 0,
    collapsedPlatformIds: [],
    solidifiedPlatformIds: [],
    overheatedPlatformIds: [],
    overheatTelegraphPlatformIds: [],
    overheatCycleTicks: 0,
    glyphPolaritySign: 1,
    lavaLevelY: DYNAMIC_ARENA_CONFIG.LAVA_LOW_Y,
    dynamicBlastBottomY: arena?.blastZones.bottom ?? 1180,
    counterweightAngleRad: 0,
    counterweightAngularVel: 0,
    windVectorX: 0,
    windVectorY: 0,
    currentDirectionX: 1,
    tidePulse: 'calm',
    pendulumAngleRad: 0,
    pendulumX: DYNAMIC_ARENA_CONFIG.PENDULUM_BASE_X,
    nextEntityId: 1,
    powerUpCooldownTicks: DYNAMIC_ARENA_CONFIG.POWERUP_SPAWN_COOLDOWN_TICKS,
    powerUp: null,
    minions: [],
    minionParryCooldownBySlot: {},
    buffsBySlot: {},
  };
}

/**
 * Returns currently collidable arena platforms, filtering out temporarily
 * collapsed sections and flipping Sanctuary solidified polarity when Dynamic Arenas are ON.
 */
export function getActiveArenaPlatforms(world: World): readonly PlatformDefinition[] {
  const da = world.dynamicArena;
  if (!da.enabled) {
    return world.arena.platforms;
  }
  const hasCollapsed = da.collapsedPlatformIds.length > 0;
  const hasSolidified = da.solidifiedPlatformIds.length > 0;
  if (!hasCollapsed && !hasSolidified) {
    return world.arena.platforms;
  }
  const collapsed = hasCollapsed ? new Set(da.collapsedPlatformIds) : null;
  const solidified = hasSolidified ? new Set(da.solidifiedPlatformIds) : null;

  const result: PlatformDefinition[] = [];
  for (const plat of world.arena.platforms) {
    if (collapsed?.has(plat.id)) continue;
    if (solidified?.has(plat.id)) {
      result.push({
        ...plat,
        kind: 'solid',
        height: Math.max(plat.height, DYNAMIC_ARENA_CONFIG.SOLIDIFIED_MIN_HEIGHT),
        wallJumpable: true,
      });
    } else {
      result.push(plat);
    }
  }
  return result;
}

export function getActiveArenaBuff(world: World, slotId: number): ActiveArenaBuff | null {
  if (!world.dynamicArena.enabled) {
    return null;
  }
  return world.dynamicArena.buffsBySlot[slotId] ?? null;
}

/**
 * Adjusts respawn height strictly onto the active safe tier when lava escalates
 * on Forja Vulcânica so respawns never drop fighters straight into lethal magma.
 */
export function resolveDynamicRespawnPoint(world: World, basePoint: Vector2): Vector2 {
  const da = world.dynamicArena;
  if (!da.enabled || world.arena.id !== 'forja_vulcanica') {
    return basePoint;
  }
  const safeMaxY = Math.max(150, da.lavaLevelY - 170);
  return {
    x: basePoint.x,
    y: Math.min(basePoint.y, safeMaxY),
  };
}

export function onArenaKoOccurred(world: World): void {
  world.dynamicArena.ticksSinceLastKo = 0;
}

/**
 * Hostile, zero-compensation deterministic 60 Hz Dynamic Arena simulation step.
 * Uses `world.rng` exclusively and iterates fighters in canonical `slotId` order.
 * Immediately no-ops when `world.dynamicArena.enabled === false`.
 */
export function stepDynamicArenaSystem(
  world: World,
  fixedDt: number,
  inputs: readonly PlayerInputFrame[] = []
): void {
  const da = world.dynamicArena;
  if (!da.enabled || world.phase !== 'fighting') {
    return;
  }

  da.phaseTicks += 1;
  da.ticksSinceLastKo += 1;

  // 1. Decay active arena power-up buffs & minion parry anti-farm cooldowns in slotId order
  const orderedPlayers = [...world.players].sort((a, b) => a.slotId - b.slotId);
  for (const p of orderedPlayers) {
    const buff = da.buffsBySlot[p.slotId];
    if (buff) {
      buff.ticksRemaining -= 1;
      if (buff.ticksRemaining <= 0) {
        da.buffsBySlot[p.slotId] = null;
      }
    }
    const parryCd = da.minionParryCooldownBySlot[p.slotId] ?? 0;
    if (parryCd > 0) {
      da.minionParryCooldownBySlot[p.slotId] = parryCd - 1;
    }
  }

  // Build input lookup by slotId for deterministic hazard SDI
  const inputBySlot = new Map<number, PlayerInputFrame>();
  for (let i = 0; i < world.players.length; i += 1) {
    const inp = inputs[i];
    if (inp) {
      inputBySlot.set(world.players[i]!.slotId, inp);
    }
  }

  // 2. Hostile arena-specific cyclic mechanics (zero auto-compensation)
  const prevPhase = da.phase;
  switch (world.arena.id) {
    case 'bastilha_flutuante':
      stepBastilhaCollapseAndCounterweight(world, orderedPlayers, fixedDt);
      break;
    case 'ponte_do_abismo':
      stepAbyssMinions(world, orderedPlayers, fixedDt, inputBySlot);
      break;
    case 'santuario_das_ruinas':
      stepSanctuaryPolarity(world, orderedPlayers);
      break;
    case 'forja_vulcanica':
      stepForgeEscalatingLava(world, orderedPlayers, inputBySlot);
      break;
    case 'catedral_do_eclipse':
      stepEclipsePendulum(world, orderedPlayers, inputBySlot);
      break;
    case 'relicario_das_mares':
      stepReliquaryOpposingCurrent(world, orderedPlayers, fixedDt);
      break;
  }
  if (prevPhase !== 'telegraph' && da.phase === 'telegraph') {
    world.emitEvent({ type: 'hazard_warning', tick: world.tick, arenaId: world.arena.id });
  }

  // 3. Exclusive arena power-up spawn / pickup loop
  stepArenaPowerUp(world, orderedPlayers);
}

/**
 * Applies a compact deterministic Smash DI micro-shift when struck by a dynamic hazard,
 * clamped strictly inside the arena's blast zone envelope.
 */
function applyHazardSdi(
  world: World,
  player: PlayerRuntime,
  input: PlayerInputFrame | undefined
): void {
  if (!input) return;
  const dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  if (dx === 0 && dy === 0) return;
  const len = Math.hypot(dx, dy);
  const shift = DYNAMIC_ARENA_CONFIG.HAZARD_SDI_SHIFT;
  const bz = world.arena.blastZones;
  player.physics.position.x = Math.max(
    bz.left + 12,
    Math.min(bz.right - 12, player.physics.position.x + (dx / len) * shift)
  );
  player.physics.position.y = Math.max(
    bz.top + 12,
    Math.min(bz.bottom - 12, player.physics.position.y + (dy / len) * shift)
  );
}

function advanceStandardPhaseCycle(da: DynamicArenaState): void {
  if (da.phase === 'idle' && da.phaseTicks >= DYNAMIC_ARENA_CONFIG.IDLE_TICKS) {
    da.phase = 'telegraph';
    da.phaseTicks = 0;
  } else if (da.phase === 'telegraph' && da.phaseTicks >= DYNAMIC_ARENA_CONFIG.TELEGRAPH_TICKS) {
    da.phase = 'active';
    da.phaseTicks = 0;
  } else if (da.phase === 'active' && da.phaseTicks >= DYNAMIC_ARENA_CONFIG.ACTIVE_TICKS) {
    da.phase = 'recover';
    da.phaseTicks = 0;
  } else if (da.phase === 'recover' && da.phaseTicks >= DYNAMIC_ARENA_CONFIG.RECOVER_TICKS) {
    da.phase = 'idle';
    da.phaseTicks = 0;
  }
}

function stepBastilhaCollapseAndCounterweight(
  world: World,
  orderedPlayers: readonly PlayerRuntime[],
  fixedDt: number
): void {
  const da = world.dynamicArena;
  advanceStandardPhaseCycle(da);

  // Compute subtle weight-driven torque from fighters grounded on the main deck
  let weightTorque = 0;
  for (const p of orderedPlayers) {
    if (p.eliminated || p.currentAction === 'ko' || !p.physics.grounded) continue;
    const leverArm = Math.max(-1, Math.min(1, (p.physics.position.x - 800) / 420));
    weightTorque += leverArm * p.profile.weight;
  }
  const baseTargetAngle =
    Math.sin(world.tick * DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_OMEGA) *
    DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_MAX_ANGLE_RAD *
    (da.phase === 'idle' ? 0.35 : 0.72);
  const torqueTarget = Math.max(
    -DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_MAX_ANGLE_RAD,
    Math.min(
      DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_MAX_ANGLE_RAD,
      baseTargetAngle +
        weightTorque * 0.16 * DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_WEIGHT_TORQUE_SCALE
    )
  );

  // Damped spring-damper integration clamped strictly within [-0.42, +0.42] rad
  const angleErr = torqueTarget - da.counterweightAngleRad;
  const accel =
    angleErr * DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_STIFFNESS -
    da.counterweightAngularVel * DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_DAMPING;
  da.counterweightAngularVel = Math.max(
    -DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_MAX_ANGULAR_VEL,
    Math.min(
      DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_MAX_ANGULAR_VEL,
      da.counterweightAngularVel + accel * fixedDt
    )
  );
  da.counterweightAngleRad = Math.max(
    -DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_MAX_ANGLE_RAD,
    Math.min(
      DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_MAX_ANGLE_RAD,
      da.counterweightAngleRad + da.counterweightAngularVel * fixedDt
    )
  );

  if (da.phase === 'active') {
    if (da.collapsedPlatformIds.length === 0) {
      da.collapsedPlatformIds = ['bastilha_left', 'bastilha_right'];
    }
    da.activeTierIndex = 1;
    // Immediately unground fighters standing on collapsed platforms and slide remaining grounded fighters
    const slopeAccel =
      Math.sin(da.counterweightAngleRad) * DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_SLIDE_ACCEL;
    for (const p of orderedPlayers) {
      if (p.eliminated || p.currentAction === 'ko' || !p.physics.grounded) continue;
      if (
        p.physics.groundedPlatformId !== null &&
        da.collapsedPlatformIds.includes(p.physics.groundedPlatformId)
      ) {
        p.physics.grounded = false;
        p.physics.groundedPlatformId = null;
        continue;
      }
      p.physics.velocity.x += slopeAccel * fixedDt;
    }
  } else {
    da.collapsedPlatformIds = [];
    da.activeTierIndex = 0;
  }
}

function stepAbyssMinions(
  world: World,
  orderedPlayers: readonly PlayerRuntime[],
  fixedDt: number,
  inputBySlot: ReadonlyMap<number, PlayerInputFrame>
): void {
  const da = world.dynamicArena;
  const threshold = DYNAMIC_ARENA_CONFIG.ABYSS_MINION_KO_THRESHOLD_TICKS;

  if (
    da.phase === 'idle' &&
    da.ticksSinceLastKo >= threshold - DYNAMIC_ARENA_CONFIG.TELEGRAPH_TICKS &&
    da.minions.length === 0
  ) {
    da.phase = 'telegraph';
    da.phaseTicks = 0;
  } else if (da.phase === 'telegraph' && da.ticksSinceLastKo >= threshold) {
    da.phase = 'active';
    da.phaseTicks = 0;
    const count = Math.min(DYNAMIC_ARENA_CONFIG.ABYSS_MAX_MINIONS, 2);
    for (let i = 0; i < count; i++) {
      const spawnX = i === 0 ? 440 : 1160;
      da.minions.push({
        id: da.nextEntityId++,
        teamId: null,
        position: { x: spawnX, y: 632 },
        previousPosition: { x: spawnX, y: 632 },
        velocity: { x: 0, y: 0 },
        facing: i === 0 ? 1 : -1,
        attackCooldownTicks: DYNAMIC_ARENA_CONFIG.MINION_TELEGRAPH_TICKS,
        parriedTicks: 0,
        lifeTicks: DYNAMIC_ARENA_CONFIG.MINION_LIFE_TICKS,
        active: true,
      });
    }
  }

  for (const m of da.minions) {
    if (!m.active) continue;
    m.previousPosition.x = m.position.x;
    m.previousPosition.y = m.position.y;
    m.lifeTicks -= 1;
    if (m.attackCooldownTicks > 0) m.attackCooldownTicks -= 1;
    if (m.lifeTicks <= 0) {
      m.active = false;
      continue;
    }

    // Parried/interrupted neutral knight slides harmlessly away before exiting cleanly
    if (m.parriedTicks > 0) {
      m.parriedTicks -= 1;
      m.position.x = Math.max(360, Math.min(1240, m.position.x + m.velocity.x * fixedDt));
      m.velocity.x *= 0.9;
      continue;
    }

    // Check clean fighter parry/interrupt with anti-farm per-slot cooldown
    let parriedBy: PlayerRuntime | null = null;
    for (const p of orderedPlayers) {
      if (p.eliminated || p.currentAction === 'ko') continue;
      if ((da.minionParryCooldownBySlot[p.slotId] ?? 0) > 0) continue;
      const activelyParrying =
        p.combat.activeAttack !== null ||
        p.combat.activeSpecial !== null ||
        p.combat.reflectActiveTicks > 0;
      if (!activelyParrying) continue;
      const dist = Math.hypot(p.physics.position.x - m.position.x, p.physics.position.y - m.position.y);
      if (dist <= DYNAMIC_ARENA_CONFIG.MINION_PARRY_RANGE) {
        parriedBy = p;
        break;
      }
    }
    if (parriedBy) {
      const pushDir = m.position.x >= parriedBy.physics.position.x ? 1 : -1;
      m.parriedTicks = DYNAMIC_ARENA_CONFIG.MINION_PARRY_STUN_TICKS;
      m.velocity.x = pushDir * DYNAMIC_ARENA_CONFIG.MINION_PARRY_PUSH_VX;
      m.lifeTicks = Math.min(m.lifeTicks, DYNAMIC_ARENA_CONFIG.MINION_PARRY_STUN_TICKS);
      da.minionParryCooldownBySlot[parriedBy.slotId] =
        DYNAMIC_ARENA_CONFIG.MINION_PARRY_COOLDOWN_TICKS;
      parriedBy.combat.invulnerabilityTicks = Math.max(parriedBy.combat.invulnerabilityTicks, 8);
      world.emitEvent({
        type: 'projectile_reflected',
        tick: world.tick,
        projectileId: m.id,
        newOwnerId: parriedBy.id,
        position: { x: m.position.x, y: m.position.y - 24 },
      });
      continue;
    }

    let nearest: PlayerRuntime | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const p of orderedPlayers) {
      if (p.eliminated || p.currentAction === 'ko') continue;
      const dist = Math.hypot(p.physics.position.x - m.position.x, p.physics.position.y - m.position.y);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = p;
      }
    }

    if (nearest) {
      const dx = nearest.physics.position.x - m.position.x;
      m.facing = dx >= 0 ? 1 : -1;
      // Hold stance briefly during short telegraph before charging
      const isTelegraphing =
        m.lifeTicks >
        DYNAMIC_ARENA_CONFIG.MINION_LIFE_TICKS - DYNAMIC_ARENA_CONFIG.MINION_TELEGRAPH_TICKS;
      if (isTelegraphing) {
        m.velocity.x = 0;
        continue;
      }
      m.velocity.x = m.facing * DYNAMIC_ARENA_CONFIG.MINION_MOVE_SPEED;
      m.position.x = Math.max(360, Math.min(1240, m.position.x + m.velocity.x * fixedDt));

      if (
        bestDist <= DYNAMIC_ARENA_CONFIG.MINION_HIT_RANGE &&
        m.attackCooldownTicks === 0 &&
        nearest.combat.invulnerabilityTicks === 0
      ) {
        nearest.combat.damage = applyPercentageDamage(
          nearest.combat.damage,
          DYNAMIC_ARENA_CONFIG.MINION_HIT_DAMAGE
        );
        nearest.physics.velocity.x = m.facing * DYNAMIC_ARENA_CONFIG.MINION_KNOCKBACK_SPEED;
        nearest.physics.velocity.y = -220;
        nearest.physics.grounded = false;
        nearest.combat.hitstunTicks = Math.max(nearest.combat.hitstunTicks, 12);
        nearest.combat.hurtFlashTicks = 6;
        nearest.lastHazardCause = 'minion';
        applyHazardSdi(world, nearest, inputBySlot.get(nearest.slotId));
        m.attackCooldownTicks = DYNAMIC_ARENA_CONFIG.MINION_HIT_COOLDOWN_TICKS;
        // Clean exit shortly after landing an anti-stall strike
        m.lifeTicks = Math.min(m.lifeTicks, DYNAMIC_ARENA_CONFIG.MINION_POST_HIT_EXIT_TICKS);
      }
    }
  }

  da.minions = da.minions.filter((m) => m.active);
  if (da.phase === 'active' && da.minions.length === 0) {
    da.phase = 'idle';
    da.phaseTicks = 0;
    da.ticksSinceLastKo = 0;
  }
}

function stepSanctuaryPolarity(
  world: World,
  orderedPlayers: readonly PlayerRuntime[]
): void {
  const da = world.dynamicArena;
  const prevPhase = da.phase;
  advanceStandardPhaseCycle(da);

  if (prevPhase === 'telegraph' && da.phase === 'active') {
    da.glyphPolaritySign = da.glyphPolaritySign === 1 ? -1 : 1;
  }

  if (da.phase === 'active') {
    da.solidifiedPlatformIds = ['santuario_left_high', 'santuario_right_high'];
    da.activeTierIndex = 1;
    for (const p of orderedPlayers) {
      if (p.eliminated || !p.physics.grounded) continue;
      if (
        p.physics.groundedPlatformId !== null &&
        p.physics.groundedPlatformId !== 'santuario_main' &&
        p.combat.specialCooldownTicks > 0 &&
        world.tick % 2 === 0
      ) {
        p.combat.specialCooldownTicks = Math.max(0, p.combat.specialCooldownTicks - 1);
      }
    }
  } else {
    da.solidifiedPlatformIds = [];
    da.activeTierIndex = 0;
  }
}

function stepForgeEscalatingLava(
  world: World,
  orderedPlayers: readonly PlayerRuntime[],
  inputBySlot: ReadonlyMap<number, PlayerInputFrame>
): void {
  const da = world.dynamicArena;
  const lowY = DYNAMIC_ARENA_CONFIG.LAVA_LOW_Y;
  const tier1Y = DYNAMIC_ARENA_CONFIG.LAVA_TIER1_Y;
  const tier2Y = DYNAMIC_ARENA_CONFIG.LAVA_TIER2_Y;

  // Hostile escalating lava climbs continuously across tiers without mercy
  if (da.phase === 'idle' && da.phaseTicks >= 120) {
    da.phase = 'telegraph';
    da.phaseTicks = 0;
  } else if (da.phase === 'telegraph' && da.phaseTicks >= DYNAMIC_ARENA_CONFIG.TELEGRAPH_TICKS) {
    da.phase = 'active';
    da.phaseTicks = 0;
  }

  if (da.phase === 'telegraph') {
    const progress = Math.min(1, da.phaseTicks / DYNAMIC_ARENA_CONFIG.TELEGRAPH_TICKS);
    da.lavaLevelY = lowY - (lowY - (tier1Y + 70)) * progress;
  } else if (da.phase === 'active') {
    da.lavaLevelY = Math.max(tier2Y, da.lavaLevelY - DYNAMIC_ARENA_CONFIG.LAVA_RISE_SPEED_PER_TICK);
  }

  da.activeTierIndex = da.lavaLevelY <= tier2Y + 30 ? 2 : da.lavaLevelY <= tier1Y + 25 ? 1 : 0;
  // Moving lower blast zone strictly follows rising lava (chain KOs if nobody climbs!)
  da.dynamicBlastBottomY = Math.min(
    world.arena.blastZones.bottom,
    Math.round(da.lavaLevelY + DYNAMIC_ARENA_CONFIG.LAVA_BLAST_OFFSET_Y)
  );

  // Rotating platform overheat telegraph/active cycle (always leaves >= 2 safe platforms)
  const overheatTotal =
    DYNAMIC_ARENA_CONFIG.OVERHEAT_COOL_TICKS +
    DYNAMIC_ARENA_CONFIG.OVERHEAT_TELEGRAPH_TICKS +
    DYNAMIC_ARENA_CONFIG.OVERHEAT_ACTIVE_TICKS;
  const prevCycle = da.overheatCycleTicks;
  da.overheatCycleTicks += 1;
  const phasePos = da.overheatCycleTicks % overheatTotal;
  const targetIdx = Math.floor(da.overheatCycleTicks / overheatTotal) % FORJA_OVERHEAT_PLATFORMS.length;
  const targetPlatId = FORJA_OVERHEAT_PLATFORMS[targetIdx]!;
  const telegraphStart = DYNAMIC_ARENA_CONFIG.OVERHEAT_COOL_TICKS;
  const activeStart = telegraphStart + DYNAMIC_ARENA_CONFIG.OVERHEAT_TELEGRAPH_TICKS;

  if (phasePos >= telegraphStart && phasePos < activeStart) {
    da.overheatTelegraphPlatformIds = [targetPlatId];
    da.overheatedPlatformIds = [];
    if ((prevCycle % overheatTotal) < telegraphStart) {
      world.emitEvent({ type: 'hazard_warning', tick: world.tick, arenaId: world.arena.id });
    }
  } else if (phasePos >= activeStart) {
    da.overheatTelegraphPlatformIds = [];
    da.overheatedPlatformIds = [targetPlatId];
  } else {
    da.overheatTelegraphPlatformIds = [];
    da.overheatedPlatformIds = [];
  }

  for (const p of orderedPlayers) {
    if (p.eliminated || p.currentAction === 'ko' || p.combat.invulnerabilityTicks > 0) continue;
    // Golem is immune to thermal lava and platform overheat damage (still KO'd normally at blast zones)
    if (p.characterId === 'golem') continue;
    if (
      da.phase === 'active' &&
      p.physics.position.y >= da.lavaLevelY &&
      p.physics.position.y < da.dynamicBlastBottomY
    ) {
      p.combat.damage = applyPercentageDamage(p.combat.damage, DYNAMIC_ARENA_CONFIG.LAVA_DAMAGE);
      p.physics.velocity.y = DYNAMIC_ARENA_CONFIG.LAVA_POP_VY;
      p.physics.grounded = false;
      p.combat.invulnerabilityTicks = 12;
      p.combat.hurtFlashTicks = 8;
      p.combat.hitstunTicks = Math.max(p.combat.hitstunTicks, 10);
      p.lastHazardCause = 'lava';
      applyHazardSdi(world, p, inputBySlot.get(p.slotId));
      continue;
    }
    if (
      p.physics.grounded &&
      p.physics.groundedPlatformId !== null &&
      da.overheatedPlatformIds.includes(p.physics.groundedPlatformId)
    ) {
      p.combat.damage = applyPercentageDamage(
        p.combat.damage,
        DYNAMIC_ARENA_CONFIG.OVERHEAT_DAMAGE
      );
      p.physics.velocity.y = DYNAMIC_ARENA_CONFIG.OVERHEAT_POP_VY;
      p.physics.grounded = false;
      p.combat.invulnerabilityTicks = 10;
      p.combat.hurtFlashTicks = 6;
      p.combat.hitstunTicks = Math.max(
        p.combat.hitstunTicks,
        DYNAMIC_ARENA_CONFIG.OVERHEAT_HITSTUN_TICKS
      );
      p.lastHazardCause = 'overheat';
      applyHazardSdi(world, p, inputBySlot.get(p.slotId));
    }
  }
}

function stepEclipsePendulum(
  world: World,
  orderedPlayers: readonly PlayerRuntime[],
  inputBySlot: ReadonlyMap<number, PlayerInputFrame>
): void {
  const da = world.dynamicArena;
  advanceStandardPhaseCycle(da);

  const angle = Math.sin(world.tick * 0.038) * 0.82;
  da.pendulumAngleRad = angle;
  da.pendulumX = Math.round(
    DYNAMIC_ARENA_CONFIG.PENDULUM_BASE_X + Math.sin(angle) * DYNAMIC_ARENA_CONFIG.PENDULUM_SWING_AMPLITUDE
  );

  if (da.phase !== 'active') return;
  const bellY = 540;
  for (const p of orderedPlayers) {
    if (p.eliminated || p.currentAction === 'ko' || p.combat.invulnerabilityTicks > 0) continue;
    const dist = Math.hypot(p.physics.position.x - da.pendulumX, p.physics.position.y - 36 - bellY);
    if (dist <= DYNAMIC_ARENA_CONFIG.PENDULUM_HIT_RADIUS) {
      const pushDir = Math.cos(world.tick * 0.038) >= 0 ? 1 : -1;
      const newDamage = applyPercentageDamage(
        p.combat.damage,
        DYNAMIC_ARENA_CONFIG.PENDULUM_DAMAGE
      );
      const damageBoost = 1 + newDamage * 0.006;
      p.combat.damage = newDamage;
      p.physics.velocity.x = pushDir * DYNAMIC_ARENA_CONFIG.PENDULUM_PUSH_VX * damageBoost;
      p.physics.velocity.y = DYNAMIC_ARENA_CONFIG.PENDULUM_PUSH_VY * Math.min(1.4, damageBoost);
      p.physics.grounded = false;
      p.combat.hurtFlashTicks = 8;
      p.combat.invulnerabilityTicks = 18;
      p.combat.hitstunTicks = Math.max(
        p.combat.hitstunTicks,
        DYNAMIC_ARENA_CONFIG.PENDULUM_HITSTUN_TICKS
      );
      p.lastHazardCause = 'pendulum';
      applyHazardSdi(world, p, inputBySlot.get(p.slotId));
    }
  }
}

function stepReliquaryOpposingCurrent(
  world: World,
  orderedPlayers: readonly PlayerRuntime[],
  fixedDt: number
): void {
  const da = world.dynamicArena;
  const prevPhase = da.phase;
  advanceStandardPhaseCycle(da);

  if (prevPhase === 'telegraph' && da.phase === 'active') {
    da.currentDirectionX = da.currentDirectionX === 1 ? -1 : 1;
  }

  if (da.phase !== 'active') {
    da.tidePulse = 'calm';
    da.windVectorX = 0;
    da.windVectorY = 0;
    return;
  }

  // Deterministic tidal pulses inside active phase: high -> low -> calm window
  let pulseScale = 1;
  if (da.phaseTicks < DYNAMIC_ARENA_CONFIG.TIDE_HIGH_TICKS) {
    da.tidePulse = 'high';
    pulseScale = 1;
  } else if (da.phaseTicks < DYNAMIC_ARENA_CONFIG.TIDE_LOW_TICKS) {
    da.tidePulse = 'low';
    pulseScale = DYNAMIC_ARENA_CONFIG.TIDE_LOW_SCALE;
  } else {
    da.tidePulse = 'calm';
    da.windVectorX = 0;
    da.windVectorY = 0;
    return;
  }

  da.windVectorX = da.currentDirectionX * DYNAMIC_ARENA_CONFIG.WIND_BASE_X * pulseScale;
  da.windVectorY = da.currentDirectionX * DYNAMIC_ARENA_CONFIG.WIND_BASE_Y * pulseScale;

  // Dual-band opposing hostile currents (upper vs lower strata) — zero drift compensation
  for (const p of orderedPlayers) {
    if (p.eliminated || p.currentAction === 'ko') continue;
    if (da.buffsBySlot[p.slotId]?.kind === 'tide_pearl') continue;
    const bandSign = p.physics.position.y < DYNAMIC_ARENA_CONFIG.WIND_STRATA_SPLIT_Y ? 1 : -1;
    const groundScale = p.physics.grounded ? DYNAMIC_ARENA_CONFIG.WIND_GROUNDED_FACTOR : 1;
    p.physics.velocity.x += da.windVectorX * bandSign * groundScale * fixedDt;
    if (!p.physics.grounded) {
      p.physics.velocity.y += da.windVectorY * 0.35 * fixedDt;
    }
  }
  for (const proj of world.projectiles) {
    if (!proj.active) continue;
    const bandSign = proj.position.y < DYNAMIC_ARENA_CONFIG.WIND_STRATA_SPLIT_Y ? 1 : -1;
    proj.velocity.x += da.windVectorX * bandSign * DYNAMIC_ARENA_CONFIG.WIND_PROJ_FACTOR * fixedDt;
  }
}

function stepArenaPowerUp(
  world: World,
  orderedPlayers: readonly PlayerRuntime[]
): void {
  const da = world.dynamicArena;
  const meta = ARENA_POWERUP_META[world.arena.id];

  if (!da.powerUp) {
    if (da.powerUpCooldownTicks > 0) {
      da.powerUpCooldownTicks -= 1;
      return;
    }
    const solids = world.arena.platforms.filter((p) => p.kind === 'solid');
    const main = solids[0]!;
    const spawnX = Math.round(main.x + 140 + world.rng.next() * Math.max(40, main.width - 280));
    const spawnY = Math.min(main.y - 34, Math.max(220, da.lavaLevelY - 80));
    da.powerUp = {
      id: da.nextEntityId++,
      kind: meta.kind,
      position: { x: spawnX, y: spawnY },
      lifeTicks: DYNAMIC_ARENA_CONFIG.POWERUP_LIFE_TICKS,
      active: true,
    };
    return;
  }

  const pu = da.powerUp;
  pu.lifeTicks -= 1;
  if (pu.lifeTicks <= 0) {
    da.powerUp = null;
    da.powerUpCooldownTicks = DYNAMIC_ARENA_CONFIG.POWERUP_SPAWN_COOLDOWN_TICKS;
    return;
  }

  for (const p of orderedPlayers) {
    if (p.eliminated || p.currentAction === 'ko') continue;
    const dist = Math.hypot(
      p.physics.position.x - pu.position.x,
      p.physics.position.y - 38 - pu.position.y
    );
    if (dist <= DYNAMIC_ARENA_CONFIG.POWERUP_PICKUP_RADIUS) {
      applyPowerUpPickup(p, pu.kind, da);
      world.emitEvent({
        type: 'powerup_pickup',
        tick: world.tick,
        playerId: p.id,
        kind: pu.kind,
        position: { x: pu.position.x, y: pu.position.y },
      });
      da.powerUp = null;
      da.powerUpCooldownTicks = DYNAMIC_ARENA_CONFIG.POWERUP_SPAWN_COOLDOWN_TICKS;
      return;
    }
  }
}

function applyPowerUpPickup(
  player: PlayerRuntime,
  kind: ArenaPowerUpId,
  da: DynamicArenaState
): void {
  da.buffsBySlot[player.slotId] = {
    kind,
    ticksRemaining: DYNAMIC_ARENA_CONFIG.POWERUP_BUFF_DURATION_TICKS,
  };
  if (kind === 'solar_relic') {
    player.combat.damage = Math.max(0, player.combat.damage - 10);
  } else if (kind === 'creator_prism') {
    player.combat.specialCooldownTicks = Math.max(0, player.combat.specialCooldownTicks - 30);
    player.combat.reflectActiveTicks = Math.max(player.combat.reflectActiveTicks, 45);
  } else if (kind === 'tide_pearl') {
    player.physics.jumpsRemaining = Math.max(player.physics.jumpsRemaining, player.profile.maxJumps + 1);
  }
}

export function buildDynamicArenaHudSummary(world: World): DynamicArenaHudSummary {
  const da = world.dynamicArena;
  const meta = ARENA_POWERUP_META[world.arena.id];
  const lavaRange = DYNAMIC_ARENA_CONFIG.LAVA_LOW_Y - DYNAMIC_ARENA_CONFIG.LAVA_TIER2_Y;
  const lavaPercent = Math.max(
    0,
    Math.min(100, Math.round(((DYNAMIC_ARENA_CONFIG.LAVA_LOW_Y - da.lavaLevelY) / lavaRange) * 100))
  );
  const remainingMinionTicks = Math.max(
    0,
    DYNAMIC_ARENA_CONFIG.ABYSS_MINION_KO_THRESHOLD_TICKS - da.ticksSinceLastKo
  );
  const minionCountdownSec = Math.ceil(remainingMinionTicks / 60);

  let label = meta.hazardName;
  if (da.phase === 'telegraph') {
    label = `ALERTA: ${meta.hazardName}`;
  } else if (da.phase === 'active') {
    label = `ATIVO: ${meta.hazardName}`;
  } else if (world.arena.id === 'ponte_do_abismo' && da.minions.length > 0) {
    label = `Cavaleirinhos: ${da.minions.length}`;
  } else if (world.arena.id === 'forja_vulcanica' && lavaPercent > 0) {
    label = `Lava T${da.activeTierIndex + 1}: ${lavaPercent}%`;
  }

  return {
    enabled: da.enabled,
    hazardName: meta.hazardName,
    phase: da.phase,
    label,
    lavaPercent,
    minionCount: da.minions.length,
    minionCountdownSec,
    activePowerUpName: da.powerUp ? meta.name : null,
  };
}
