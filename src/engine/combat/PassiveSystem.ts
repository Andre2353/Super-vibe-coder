import { SAMURAI_SPEED_CONFIG } from '../config/CombatConfig';
import type { World } from '../core/World';
import type {
  FighterCombatProfile,
  PlayerInputFrame,
  PlayerRuntime,
} from '../types';

export interface PassiveDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

/**
 * Unique passive ability for each of the 16 canonical fighters in exact 4x4 grid order.
 * Every passive runs deterministically in fixed slotId order (zero Math.random()).
 */
export const PASSIVE_DEFINITIONS: Readonly<Record<string, PassiveDefinition>> = {
  samurai: {
    id: 'samurai_iai_flow',
    name: 'Fluxo Iai',
    description: 'Acerto ou esquiva concede +8% velocidade de deslocamento por 90 ticks.',
  },
  elfo: {
    id: 'elfo_gale_stride',
    name: 'Passo dos Ventos',
    description: '+10% de aceleração aérea contínua para controle e zoner.',
  },
  elfo_negro: {
    id: 'elfo_negro_shadow_ambush',
    name: 'Emboscada Sombria',
    description: '+12% dano nas costas do alvo e +2 ticks de i-frames na esquiva.',
  },
  assassino: {
    id: 'assassino_lethal_tempo',
    name: 'Ritmo Letal',
    description: 'Acertos acumulam até 3 cargas (+6% dano por carga).',
  },
  monge: {
    id: 'monge_chi_flow',
    name: 'Fluxo de Chi',
    description: 'Pousar após golpe aéreo reduz 12 ticks da recarga do especial.',
  },
  barbaro: {
    id: 'barbaro_berserker',
    name: 'Fúria Berserker',
    description: 'Acima de 70% de dano: +15% dano causado e +10% knockback.',
  },
  ogro: {
    id: 'ogro_titan_hide',
    name: 'Couro Titânico',
    description: '-15% hitstun recebido e -12% knockback em golpes leves.',
  },
  cavalheiro: {
    id: 'cavalheiro_steel_bastion',
    name: 'Bastião de Aço',
    description: 'Esquivar ativa guarda por 20 ticks (-20% dano recebido).',
  },
  paladino: {
    id: 'paladino_divine_grace',
    name: 'Graça Divina',
    description: 'Regenera -3% de dano acumulado a cada 240 ticks.',
  },
  necromante: {
    id: 'necromante_soul_siphon',
    name: 'Sifão de Almas',
    description: 'Acertos drenam -2% do próprio dano (recarga de 45 ticks).',
  },
  mago: {
    id: 'mago_arcane_resonance',
    name: 'Ressonância Arcana',
    description: 'Acelera a recarga do especial enquanto há orbe arcano ativo.',
  },
  arqueiro: {
    id: 'arqueiro_sniper_focus',
    name: 'Foco de Franco-Atirador',
    description: 'Acertos acima de 260u causam +20% dano e +12% knockback.',
  },
  ladino: {
    id: 'ladino_opportunist',
    name: 'Oportunista',
    description: '+18% dano contra alvos em hitstun, tumble, landing_lag ou special_windup.',
  },
  valkyrie: {
    id: 'valkyrie_wing_glide',
    name: 'Planar Valquíria',
    description: 'Segurar cima em queda reduz gravidade em 12% para domínio aéreo.',
  },
  druida: {
    id: 'druida_rooted',
    name: 'Raízes Firmes',
    description: '-12% knockback horizontal recebido enquanto estiver no chão.',
  },
  golem: {
    id: 'golem_basalt_armor',
    name: 'Couraça de Basalto',
    description: 'Super-armor contra golpes leves (<= 6 dano) enquanto abaixo de 60% dano.',
  },
};

const PALADIN_HEAL_INTERVAL_TICKS = 240;
const PALADIN_HEAL_AMOUNT = 3;
const NECROMANCER_SIPHON_COOLDOWN_TICKS = 45;
const NECROMANCER_SIPHON_AMOUNT = 2;
const ASSASSINO_MAX_STACKS = 3;
const ASSASSINO_DMG_PER_STACK = 0.06;
const BARBARO_FURY_THRESHOLD = 70;
const CAVALHEIRO_BASTION_TICKS = 20;
const MONGE_LAND_CD_REFUND_TICKS = 12;
const ARQUEIRO_LONG_RANGE_UNITS = 260;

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

    // Paladino: Graça Divina (-3% damage every 240 ticks)
    if (player.characterId === 'paladino') {
      if (combat.damage > 0 && combat.passiveCooldownTicks === 0) {
        combat.damage = Math.max(0, combat.damage - PALADIN_HEAL_AMOUNT);
        combat.passiveCooldownTicks = PALADIN_HEAL_INTERVAL_TICKS;
      }
    }

    // Mago: Ressonância Arcana (accelerates special cooldown while an active orb exists)
    if (player.characterId === 'mago' && combat.specialCooldownTicks > 0) {
      const hasActiveOrb = world.projectiles.some(
        (proj) => proj.active && proj.ownerId === player.id
      );
      if (hasActiveOrb && world.tick % 2 === 0) {
        combat.specialCooldownTicks = Math.max(0, combat.specialCooldownTicks - 1);
      }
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
  travelDistance = 0
): PassiveOutgoingModifiers {
  if (!attacker) {
    return { damageMultiplier: 1, kbMultiplier: 1 };
  }

  let damageMultiplier = 1;
  let kbMultiplier = 1;

  // Assassino: Ritmo Letal (+6% damage per stack, up to 3 stacks)
  if (attacker.characterId === 'assassino' && attacker.combat.passiveStacks > 0) {
    damageMultiplier +=
      Math.min(ASSASSINO_MAX_STACKS, attacker.combat.passiveStacks) * ASSASSINO_DMG_PER_STACK;
  }

  // Elfo Negro: Emboscada Sombria (+12% backstab damage)
  if (attacker.characterId === 'elfo_negro') {
    const attackingFromBehind =
      Math.sign(target.physics.position.x - attacker.physics.position.x) === target.physics.facing;
    if (attackingFromBehind) {
      damageMultiplier *= 1.12;
    }
  }

  // Bárbaro: Fúria Berserker (+15% dmg / +10% kb above 70% damage)
  if (attacker.characterId === 'barbaro' && attacker.combat.damage >= BARBARO_FURY_THRESHOLD) {
    damageMultiplier *= 1.15;
    kbMultiplier *= 1.1;
  }

  // Arqueiro: Foco de Franco-Atirador (+20% dmg / +12% kb above 260u)
  if (attacker.characterId === 'arqueiro' && travelDistance > ARQUEIRO_LONG_RANGE_UNITS) {
    damageMultiplier *= 1.2;
    kbMultiplier *= 1.12;
  }

  // Ladino: Oportunista (+18% dmg vs vulnerable states)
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

  // Cavalheiro: Bastião de Aço (-20% damage while active after dodge)
  if (target.characterId === 'cavalheiro' && target.combat.passiveTimerTicks > 0) {
    damageMultiplier *= 0.8;
  }

  // Ogro: Couro Titânico (-15% hitstun, -12% KB on light hits)
  if (target.characterId === 'ogro') {
    hitstunMultiplier *= 0.85;
    if (incomingDamage <= 9) {
      kbMultiplier *= 0.88;
    }
  }

  // Druida: Raízes Firmes (-12% horizontal KB while grounded)
  if (target.characterId === 'druida' && isGrounded) {
    horizontalKbMultiplier *= 0.88;
  }

  // Golem: Couraça de Basalto (super-armor against light hits <= 6 dmg below 60% damage)
  if (
    target.characterId === 'golem' &&
    incomingDamage <= 6 &&
    target.combat.damage < 60
  ) {
    ignoreHitstun = true;
  }

  return {
    damageMultiplier,
    kbMultiplier,
    horizontalKbMultiplier,
    hitstunMultiplier,
    ignoreHitstun,
  };
}

export function onPassiveHitConfirmed(attacker: PlayerRuntime | undefined): void {
  if (!attacker) {
    return;
  }

  // Samurai: Fluxo Iai (speed burst on hit)
  if (attacker.characterId === 'samurai') {
    attacker.combat.passiveTimerTicks = SAMURAI_SPEED_CONFIG.IAI_FLOW_DURATION_TICKS;
  }

  // Assassino: accumulate up to 3 tempo stacks (refreshes timer)
  if (attacker.characterId === 'assassino') {
    attacker.combat.passiveStacks = Math.min(
      ASSASSINO_MAX_STACKS,
      attacker.combat.passiveStacks + 1
    );
    attacker.combat.passiveTimerTicks = 150;
  }

  // Necromante: Sifão de Almas (-2% self damage with 45-tick cooldown)
  if (
    attacker.characterId === 'necromante' &&
    attacker.combat.passiveCooldownTicks === 0 &&
    attacker.combat.damage > 0
  ) {
    attacker.combat.damage = Math.max(0, attacker.combat.damage - NECROMANCER_SIPHON_AMOUNT);
    attacker.combat.passiveCooldownTicks = NECROMANCER_SIPHON_COOLDOWN_TICKS;
  }
}

export function onPassiveDodgeStarted(player: PlayerRuntime): void {
  // Samurai: Fluxo Iai on dodge
  if (player.characterId === 'samurai') {
    player.combat.passiveTimerTicks = SAMURAI_SPEED_CONFIG.IAI_FLOW_DURATION_TICKS;
  }
  // Elfo Negro: +2 extra i-frames on dodge
  if (player.characterId === 'elfo_negro') {
    player.combat.invulnerabilityTicks = Math.max(
      player.combat.invulnerabilityTicks,
      player.profile.dodgeInvulnEndTick + 2
    );
  }
  // Cavalheiro: Bastião de Aço guard window
  if (player.characterId === 'cavalheiro') {
    player.combat.passiveTimerTicks = CAVALHEIRO_BASTION_TICKS;
  }
}

export function onPassiveAerialLanded(player: PlayerRuntime): void {
  // Monge: Fluxo de Chi (-12 ticks off special cooldown on aerial landing)
  if (player.characterId === 'monge' && player.combat.specialCooldownTicks > 0) {
    player.combat.specialCooldownTicks = Math.max(
      0,
      player.combat.specialCooldownTicks - MONGE_LAND_CD_REFUND_TICKS
    );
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
