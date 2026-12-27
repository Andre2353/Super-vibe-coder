import { SAMURAI_SPEED_CONFIG } from '../config/CombatConfig';
import type { World } from '../core/World';
import type {
  FighterCombatProfile,
  PlayerInputFrame,
  PlayerRuntime,
  Vector2,
} from '../types';

export interface PassiveDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

/**
 * Unique creative passive ability for each of the 16 canonical fighters in exact 4x4 grid order.
 * Every passive runs deterministically in fixed slotId order (zero Math.random()).
 */
export const PASSIVE_DEFINITIONS: Readonly<Record<string, PassiveDefinition>> = {
  samurai: {
    id: 'samurai_iai_flow',
    name: 'Fluxo Iai',
    description:
      'Acerto ou esquiva ativa fluxo por 90t (+8% velocidade e cancelamento ágil), preservando a supremacia de ritmo.',
  },
  elfo: {
    id: 'elfo_gale_lift',
    name: 'Vento Cortante',
    description:
      '+10% aceleração aérea e acertos aéreos/projéteis concedem sustentação ascendente controlada (recarga 45t).',
  },
  elfo_negro: {
    id: 'elfo_negro_twilight_mark',
    name: 'Marca do Crepúsculo',
    description:
      '+12% dano pelas costas e esquiva concede +2t de i-frames com passo sombrio horizontal extra.',
  },
  assassino: {
    id: 'assassino_phantom_step',
    name: 'Passo Fantasma',
    description:
      'Acertos acumulam até 3 cargas (+6% dano cada); com 3 cargas, reduz 2t de recovery e puxa impulso ofensivo.',
  },
  monge: {
    id: 'monge_chi_redirect',
    name: 'Redireção de Chi',
    description:
      'Pousar após golpe aéreo devolve 14t da recarga do especial e corta 1t do landing lag.',
  },
  barbaro: {
    id: 'barbaro_unstoppable_rage',
    name: 'Fúria Incontrolável',
    description:
      'Acima de 70% de dano: +15% dano, +12% knockback e converte 20% do recuo horizontal em contraimpulso.',
  },
  ogro: {
    id: 'ogro_colossal_inertia',
    name: 'Inércia Colossal',
    description:
      '-18% hitstun recebido e -15% knockback contra golpes leves (<= 9 dano).',
  },
  cavalheiro: {
    id: 'cavalheiro_royal_counter',
    name: 'Contra-Guarda Real',
    description:
      'Esquivar abre janela de 24t (-20% dano recebido); acertar nessa janela aplica +16% knockback de punição.',
  },
  paladino: {
    id: 'paladino_radiant_aegis',
    name: 'Égide Radiante',
    description:
      'A cada 240t regenera -3% de dano e ergue 1 carga de égide que absorve -12% do próximo knockback.',
  },
  necromante: {
    id: 'necromante_soul_harvest',
    name: 'Colheita de Almas',
    description:
      'Acertos drenam -2% do próprio dano (recarga 45t) e corroem 12t de projéteis inimigos próximos.',
  },
  mago: {
    id: 'mago_orb_resonance',
    name: 'Ressonância de Orbe',
    description:
      'Enquanto há orbe ativo, acelera a recarga do especial em 50% e suaviza a queda do air-dodge.',
  },
  cronomante: {
    id: 'cronomante_temporal_echo',
    name: 'Eco Temporal',
    description:
      'Grava posição âncora a cada 18t; ao sofrer golpe pesado (recarga 180t), reduz hitstun em 25% e puxa 35% do recuo para a âncora.',
  },
  ladino: {
    id: 'ladino_opening_ambush',
    name: 'Emboscada de Abertura',
    description:
      '+18% dano contra alvos vulneráveis (hitstun, tumble, landing_lag, special_windup) e devolve 8t de cooldown de esquiva.',
  },
  valkyrie: {
    id: 'valkyrie_winged_vortex',
    name: 'Vórtice Alado',
    description:
      'Segurar cima em queda reduz gravidade em 14%; pousar após ataque aéreo corta o landing lag pela metade.',
  },
  druida: {
    id: 'druida_anchor_roots',
    name: 'Raízes de Ancoragem',
    description:
      '-15% knockback horizontal no chão e amortecimento extra ao ser empurrado perto da borda.',
  },
  golem: {
    id: 'golem_seismic_overload',
    name: 'Sobrecarga Sísmica',
    description:
      'Super-armor contra golpes leves (<= 6 dano, < 60%) acumula até 3 cargas (+8% knockback cada no próximo golpe forte).',
  },
};

const PALADIN_HEAL_INTERVAL_TICKS = 240;
const PALADIN_HEAL_AMOUNT = 3;
const NECROMANCER_SIPHON_COOLDOWN_TICKS = 45;
const NECROMANCER_SIPHON_AMOUNT = 2;
const NECROMANCER_DRAIN_RADIUS = 240;
const NECROMANCER_PROJ_DRAIN_TICKS = 12;
const ASSASSINO_MAX_STACKS = 3;
const ASSASSINO_DMG_PER_STACK = 0.06;
const BARBARO_FURY_THRESHOLD = 70;
const CAVALHEIRO_COUNTER_TICKS = 24;
const MONGE_LAND_CD_REFUND_TICKS = 14;
const ELFO_LIFT_COOLDOWN_TICKS = 45;
const ELFO_LIFT_VY = -95;
const CRONOMANTE_ANCHOR_INTERVAL_TICKS = 18;
const CRONOMANTE_ECHO_COOLDOWN_TICKS = 180;
const CRONOMANTE_HEAVY_HITSTUN_THRESHOLD = 16;
const LADINO_DODGE_REFUND_TICKS = 8;
const GOLEM_MAX_STACKS = 3;
const GOLEM_KB_PER_STACK = 0.08;

export function getPassiveDefinition(characterId: string): PassiveDefinition {
  return (
    PASSIVE_DEFINITIONS[characterId] ?? {
      id: 'default_passive',
      name: 'Instinto de Arena',
      description: 'Equilíbrio competitivo padrão.',
    }
  );
}

/**
 * Advances periodic passive timers in fixed slotId order.
 */
export function stepPassivesTick(
  world: World,
  _inputs: readonly PlayerInputFrame[]
): void {
  for (let i = 0; i < world.players.length; i++) {
    const player = world.players[i]!;
    if (player.eliminated || player.currentAction === 'ko') {
      continue;
    }

    const combat = player.combat;
    if (combat.hitstopTicks > 0) {
      continue;
    }

    if (combat.passiveTimerTicks > 0) {
      combat.passiveTimerTicks -= 1;
      if (combat.passiveTimerTicks === 0 && player.characterId === 'assassino') {
        combat.passiveStacks = 0;
      }
    }
    if (combat.passiveCooldownTicks > 0) {
      combat.passiveCooldownTicks -= 1;
    }

    // Paladino: Égide Radiante (-3% damage and 1 barrier stack every 240 ticks)
    if (player.characterId === 'paladino') {
      if (combat.passiveCooldownTicks === 0) {
        if (combat.damage > 0) {
          combat.damage = Math.max(0, combat.damage - PALADIN_HEAL_AMOUNT);
        }
        combat.passiveStacks = 1;
        combat.passiveCooldownTicks = PALADIN_HEAL_INTERVAL_TICKS;
      }
    }

    // Mago: Ressonância de Orbe (accelerates special cooldown while an active orb exists)
    if (player.characterId === 'mago' && combat.specialCooldownTicks > 0) {
      const hasActiveOrb = world.projectiles.some(
        (proj) => proj.active && proj.ownerId === player.id
      );
      if (hasActiveOrb && world.tick % 2 === 0) {
        combat.specialCooldownTicks = Math.max(0, combat.specialCooldownTicks - 1);
      }
    }

    // Cronomante: Eco Temporal (records temporal anchor every 18 ticks while stable)
    if (
      player.characterId === 'cronomante' &&
      combat.hitstunTicks === 0 &&
      world.tick % CRONOMANTE_ANCHOR_INTERVAL_TICKS === 0
    ) {
      combat.passiveAnchorX = player.physics.position.x;
      combat.passiveAnchorY = player.physics.position.y;
    }
  }
}

/**
 * Returns effective ground speed with passive bonuses while strictly capping
 * every non-Samurai fighter below Samurai's speed supremacy threshold.
 */
export function getEffectiveGroundSpeed(player: PlayerRuntime): number {
  let speed = player.profile.groundSpeed;
  if (player.characterId === 'samurai') {
    if (player.combat.passiveTimerTicks > 0) {
      speed *= SAMURAI_SPEED_CONFIG.IAI_FLOW_SPEED_MULTIPLIER;
    }
    return speed;
  }
  return Math.min(speed, SAMURAI_SPEED_CONFIG.NON_SAMURAI_MAX_GROUND_SPEED);
}

/**
 * Returns effective air speed with passive bonuses while strictly capping
 * every non-Samurai fighter below Samurai's speed supremacy threshold.
 */
export function getEffectiveAirSpeed(player: PlayerRuntime): number {
  let speed = player.profile.airSpeed;
  if (player.characterId === 'samurai') {
    if (player.combat.passiveTimerTicks > 0) {
      speed *= SAMURAI_SPEED_CONFIG.IAI_FLOW_SPEED_MULTIPLIER;
    }
    return speed;
  }
  return Math.min(speed, SAMURAI_SPEED_CONFIG.NON_SAMURAI_MAX_AIR_SPEED);
}

export interface PassiveOutgoingModifiers {
  readonly damageMultiplier: number;
  readonly kbMultiplier: number;
}

export function computePassiveOutgoingModifiers(
  attacker: PlayerRuntime | undefined,
  target: PlayerRuntime,
  _travelDistance = 0
): PassiveOutgoingModifiers {
  if (!attacker) {
    return { damageMultiplier: 1, kbMultiplier: 1 };
  }

  let damageMultiplier = 1;
  let kbMultiplier = 1;

  // Assassino: Passo Fantasma (+6% damage per stack, up to 3 stacks)
  if (attacker.characterId === 'assassino' && attacker.combat.passiveStacks > 0) {
    damageMultiplier +=
      Math.min(ASSASSINO_MAX_STACKS, attacker.combat.passiveStacks) * ASSASSINO_DMG_PER_STACK;
  }

  // Elfo Negro: Marca do Crepúsculo (+12% backstab damage)
  if (attacker.characterId === 'elfo_negro') {
    const attackingFromBehind =
      Math.sign(target.physics.position.x - attacker.physics.position.x) === target.physics.facing;
    if (attackingFromBehind) {
      damageMultiplier *= 1.12;
    }
  }

  // Bárbaro: Fúria Incontrolável (+15% dmg / +12% kb above 70% damage)
  if (attacker.characterId === 'barbaro' && attacker.combat.damage >= BARBARO_FURY_THRESHOLD) {
    damageMultiplier *= 1.15;
    kbMultiplier *= 1.12;
  }

  // Cavalheiro: Contra-Guarda Real (+16% punish KB during post-dodge counter window)
  if (attacker.characterId === 'cavalheiro' && attacker.combat.passiveTimerTicks > 0) {
    kbMultiplier *= 1.16;
  }

  // Golem: Sobrecarga Sísmica (stored armor stacks empower heavy attacks)
  if (
    attacker.characterId === 'golem' &&
    attacker.combat.passiveStacks > 0 &&
    attacker.combat.activeAttack &&
    (attacker.combat.activeAttack.attackId === 'ground_heavy' ||
      attacker.combat.activeAttack.attackId === 'air_heavy')
  ) {
    kbMultiplier += Math.min(GOLEM_MAX_STACKS, attacker.combat.passiveStacks) * GOLEM_KB_PER_STACK;
  }

  // Ladino: Emboscada de Abertura (+18% dmg vs vulnerable states)
  if (
    attacker.characterId === 'ladino' &&
    (target.currentAction === 'hitstun' ||
      target.currentAction === 'tumble' ||
      target.currentAction === 'landing_lag' ||
      target.currentAction === 'special_windup')
  ) {
    damageMultiplier *= 1.18;
  }

  return { damageMultiplier, kbMultiplier };
}

export interface PassiveIncomingModifiers {
  readonly damageMultiplier: number;
  readonly kbMultiplier: number;
  readonly horizontalKbMultiplier: number;
  readonly hitstunMultiplier: number;
  readonly ignoreHitstun: boolean;
}

export function computePassiveIncomingModifiers(
  target: PlayerRuntime,
  incomingDamage: number,
  isGrounded: boolean
): PassiveIncomingModifiers {
  let damageMultiplier = 1;
  let kbMultiplier = 1;
  let horizontalKbMultiplier = 1;
  let hitstunMultiplier = 1;
  let ignoreHitstun = false;

  // Cavalheiro: Contra-Guarda Real (-20% damage while active after dodge)
  if (target.characterId === 'cavalheiro' && target.combat.passiveTimerTicks > 0) {
    damageMultiplier *= 0.8;
  }

  // Paladino: Égide Radiante (consumes barrier stack to absorb -12% KB)
  if (target.characterId === 'paladino' && target.combat.passiveStacks > 0) {
    kbMultiplier *= 0.88;
    target.combat.passiveStacks = 0;
  }

  // Ogro: Inércia Colossal (-18% hitstun, -15% KB on light hits)
  if (target.characterId === 'ogro') {
    hitstunMultiplier *= 0.82;
    if (incomingDamage <= 9) {
      kbMultiplier *= 0.85;
    }
  }

  // Druida: Raízes de Ancoragem (-15% horizontal KB while grounded)
  if (target.characterId === 'druida' && isGrounded) {
    horizontalKbMultiplier *= 0.85;
  }

  // Golem: Sobrecarga Sísmica (super-armor against light hits <= 6 dmg below 60% damage)
  if (
    target.characterId === 'golem' &&
    incomingDamage <= 6 &&
    target.combat.damage < 60
  ) {
    ignoreHitstun = true;
    target.combat.passiveStacks = Math.min(GOLEM_MAX_STACKS, target.combat.passiveStacks + 1);
    target.combat.passiveTimerTicks = 240;
  }

  return {
    damageMultiplier,
    kbMultiplier,
    horizontalKbMultiplier,
    hitstunMultiplier,
    ignoreHitstun,
  };
}

/**
 * Applies reactive post-hitstun knockback redirection (Cronomante Temporal Echo
 * and Bárbaro rage counter-momentum) deterministically without touching PRNG.
 */
export function applyPassiveReactiveHit(
  target: PlayerRuntime,
  launchVector: Vector2,
  hitstunTicks: number
): { launchVector: Vector2; hitstunTicks: number } {
  let vx = launchVector.x;
  let vy = launchVector.y;
  let nextHitstun = hitstunTicks;

  // Cronomante: Eco Temporal (heavy hit pulls 35% horizontal launch toward anchor & trims 25% hitstun)
  if (
    target.characterId === 'cronomante' &&
    hitstunTicks >= CRONOMANTE_HEAVY_HITSTUN_THRESHOLD &&
    target.combat.passiveCooldownTicks === 0
  ) {
    const towardAnchor = Math.sign(target.combat.passiveAnchorX - target.physics.position.x);
    if (towardAnchor !== 0) {
      vx = vx * 0.65 + towardAnchor * Math.abs(vx) * 0.35;
    } else {
      vx *= 0.65;
    }
    nextHitstun = Math.max(1, Math.round(hitstunTicks * 0.75));
    target.combat.passiveCooldownTicks = CRONOMANTE_ECHO_COOLDOWN_TICKS;
    target.combat.passiveTimerTicks = 24;
  }

  // Bárbaro: Fúria Incontrolável converts 20% horizontal launch into counter-momentum
  if (target.characterId === 'barbaro' && target.combat.damage >= BARBARO_FURY_THRESHOLD) {
    vx *= 0.8;
  }

  return { launchVector: { x: vx, y: vy }, hitstunTicks: nextHitstun };
}

export function onPassiveHitConfirmed(
  attacker: PlayerRuntime | undefined,
  world?: World
): void {
  if (!attacker) {
    return;
  }

  // Samurai: Fluxo Iai (speed burst on hit)
  if (attacker.characterId === 'samurai') {
    attacker.combat.passiveTimerTicks = SAMURAI_SPEED_CONFIG.IAI_FLOW_DURATION_TICKS;
  }

  // Elfo: Vento Cortante (controlled upward recovery lift on aerial/ranged hit)
  if (
    attacker.characterId === 'elfo' &&
    !attacker.physics.grounded &&
    attacker.combat.passiveCooldownTicks === 0
  ) {
    attacker.physics.velocity.y = Math.min(attacker.physics.velocity.y, ELFO_LIFT_VY);
    attacker.combat.passiveCooldownTicks = ELFO_LIFT_COOLDOWN_TICKS;
  }

  // Assassino: accumulate up to 3 tempo stacks; at max stacks apply offensive momentum
  if (attacker.characterId === 'assassino') {
    attacker.combat.passiveStacks = Math.min(
      ASSASSINO_MAX_STACKS,
      attacker.combat.passiveStacks + 1
    );
    attacker.combat.passiveTimerTicks = 150;
    if (attacker.combat.passiveStacks >= ASSASSINO_MAX_STACKS) {
      attacker.physics.velocity.x += attacker.physics.facing * 24;
    }
  }

  // Cavalheiro: consume Royal Counter-Guard window after landing punish
  if (attacker.characterId === 'cavalheiro' && attacker.combat.passiveTimerTicks > 0) {
    attacker.combat.passiveTimerTicks = 0;
  }

  // Ladino: Emboscada de Abertura refunds 8t of dodge cooldown on hit
  if (attacker.characterId === 'ladino' && attacker.combat.dodgeCooldownTicks > 0) {
    attacker.combat.dodgeCooldownTicks = Math.max(
      0,
      attacker.combat.dodgeCooldownTicks - LADINO_DODGE_REFUND_TICKS
    );
  }

  // Golem: consume seismic stacks after heavy hit lands
  if (
    attacker.characterId === 'golem' &&
    attacker.combat.passiveStacks > 0 &&
    attacker.combat.activeAttack &&
    (attacker.combat.activeAttack.attackId === 'ground_heavy' ||
      attacker.combat.activeAttack.attackId === 'air_heavy')
  ) {
    attacker.combat.passiveStacks = 0;
  }

  // Necromante: Colheita de Almas (-2% self damage + corrode nearby enemy projectiles)
  if (attacker.characterId === 'necromante') {
    if (attacker.combat.passiveCooldownTicks === 0 && attacker.combat.damage > 0) {
      attacker.combat.damage = Math.max(0, attacker.combat.damage - NECROMANCER_SIPHON_AMOUNT);
      attacker.combat.passiveCooldownTicks = NECROMANCER_SIPHON_COOLDOWN_TICKS;
    }
    if (world) {
      for (const proj of world.projectiles) {
        if (!proj.active || proj.ownerId === attacker.id || proj.ownerTeam === attacker.team) {
          continue;
        }
        const dist = Math.hypot(
          proj.position.x - attacker.physics.position.x,
          proj.position.y - attacker.physics.position.y
        );
        if (dist <= NECROMANCER_DRAIN_RADIUS) {
          proj.lifeTicks = Math.max(1, proj.lifeTicks - NECROMANCER_PROJ_DRAIN_TICKS);
        }
      }
    }
  }
}

export function onPassiveDodgeStarted(player: PlayerRuntime): void {
  // Samurai: Fluxo Iai on dodge
  if (player.characterId === 'samurai') {
    player.combat.passiveTimerTicks = SAMURAI_SPEED_CONFIG.IAI_FLOW_DURATION_TICKS;
  }
  // Elfo Negro: +2 extra i-frames + slight shadow-step velocity burst
  if (player.characterId === 'elfo_negro') {
    player.combat.invulnerabilityTicks = Math.max(
      player.combat.invulnerabilityTicks,
      player.profile.dodgeInvulnEndTick + 2
    );
    player.physics.velocity.x += player.physics.facing * 28;
  }
  // Cavalheiro: Contra-Guarda Real window
  if (player.characterId === 'cavalheiro') {
    player.combat.passiveTimerTicks = CAVALHEIRO_COUNTER_TICKS;
  }
}

export function onPassiveAerialLanded(player: PlayerRuntime): void {
  // Monge: Redireção de Chi (-14t special cooldown and -1t landing lag)
  if (player.characterId === 'monge') {
    if (player.combat.specialCooldownTicks > 0) {
      player.combat.specialCooldownTicks = Math.max(
        0,
        player.combat.specialCooldownTicks - MONGE_LAND_CD_REFUND_TICKS
      );
    }
    if (player.combat.landingLagTicks > 0) {
      player.combat.landingLagTicks = Math.max(0, player.combat.landingLagTicks - 1);
    }
  }

  // Valquíria: Vórtice Alado halves landing lag after aerial play
  if (player.characterId === 'valkyrie' && player.combat.landingLagTicks > 0) {
    player.combat.landingLagTicks = Math.max(1, Math.floor(player.combat.landingLagTicks * 0.5));
  }
}

export interface SamuraiSupremacyReport {
  readonly valid: boolean;
  readonly violations: readonly string[];
}

/**
 * Roster invariant guard ensuring Samurai strictly leads ALL 15 other fighters
 * in raw groundSpeed, airSpeed, ground_light total ticks, and air_light landing lag.
 */
export function validateSamuraiSpeedSupremacy(
  roster: readonly FighterCombatProfile[]
): SamuraiSupremacyReport {
  const samurai = roster.find((f) => f.characterId === 'samurai');
  if (!samurai) {
    return { valid: false, violations: ['Samurai missing from roster.'] };
  }

  const violations: string[] = [];
  const samLightTotal =
    samurai.attacks.ground_light.startupTicks +
    samurai.attacks.ground_light.activeTicks +
    samurai.attacks.ground_light.recoveryTicks;
  const samAirLag = samurai.attacks.air_light.landingLagTicks ?? 0;

  for (const fighter of roster) {
    if (fighter.characterId === 'samurai') continue;
    if (fighter.groundSpeed >= samurai.groundSpeed) {
      violations.push(
        `${fighter.characterId} groundSpeed (${fighter.groundSpeed}) >= samurai (${samurai.groundSpeed})`
      );
    }
    if (fighter.airSpeed >= samurai.airSpeed) {
      violations.push(
        `${fighter.characterId} airSpeed (${fighter.airSpeed}) >= samurai (${samurai.airSpeed})`
      );
    }
    const otherLightTotal =
      fighter.attacks.ground_light.startupTicks +
      fighter.attacks.ground_light.activeTicks +
      fighter.attacks.ground_light.recoveryTicks;
    if (otherLightTotal <= samLightTotal) {
      violations.push(
        `${fighter.characterId} ground_light total (${otherLightTotal}f) <= samurai (${samLightTotal}f)`
      );
    }
    const otherAirLag = fighter.attacks.air_light.landingLagTicks ?? 0;
    if (otherAirLag <= samAirLag) {
      violations.push(
        `${fighter.characterId} air_light landingLag (${otherAirLag}f) <= samurai (${samAirLag}f)`
      );
    }
  }

  return { valid: violations.length === 0, violations };
}
