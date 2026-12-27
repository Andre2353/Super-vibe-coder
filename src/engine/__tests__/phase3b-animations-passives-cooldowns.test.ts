import { describe, expect, it } from 'vitest';
import { getFighterProfile, ROSTER_LIST } from '../../data/roster';
import {
  applyPassiveReactiveHit,
  getEffectiveAirSpeed,
  getEffectiveGroundSpeed,
  onPassiveAerialLanded,
  onPassiveDodgeStarted,
  onPassiveHitConfirmed,
  PASSIVE_DEFINITIONS,
  validateSamuraiSpeedSupremacy,
} from '../combat/PassiveSystem';
import { syncPlayerActionAndSpriteStates } from '../combat/StockSystem';
import { SAMURAI_SPEED_CONFIG, SPECIAL_COOLDOWN_CONFIG } from '../config/CombatConfig';
import { stepWorldTick } from '../core/GameState';
import { buildPresetFighterConfigs } from '../core/TeamConfig';
import { World } from '../core/World';
import { computeProceduralPose } from '../effects/AnimationController';
import { createEmptyInputFrame } from '../input/InputManager';
import { applyWorldSnapshot, captureWorldSnapshot } from '../net/SnapshotSerializer';

describe('Phase 3.5 — 19 Animation States, 16 Creative Passives, Cronomante, Samurai Speed Supremacy & Anti-Spam Specials', () => {
  it('transitions deterministically 1:1 across all 19 PlayerAction & SpriteStateName reaction frames', () => {
    const world = new World({
      arenaId: 'bastilha_flutuante',
      p1CharacterId: 'samurai',
      p2CharacterId: 'elfo',
    });
    const [p1, p2] = world.players;

    // 1. idle
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('idle');

    // 2. dash_start
    p1.physics.velocity.x = 220;
    p1.physics.initialDashTicks = 6;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('dash_start');
    expect(computeProceduralPose(p1, 10, false).afterimageCount).toBeGreaterThanOrEqual(2);

    // 3. dash_pivot
    p1.physics.dashPivotTicks = 4;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('dash_pivot');
    expect(computeProceduralPose(p1, 10, false).afterimageCount).toBeGreaterThanOrEqual(2);

    // 4. run
    p1.physics.dashPivotTicks = 0;
    p1.physics.initialDashTicks = 0;
    p1.physics.velocity.x = 340;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('run');

    // 5. jump_up / fall / fast_fall
    p1.physics.grounded = false;
    p1.physics.velocity.y = -400;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('jump_up');

    p1.physics.velocity.y = 300;
    p1.physics.fastFalling = false;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('fall');

    p1.physics.fastFalling = true;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('fast_fall');
    expect(computeProceduralPose(p1, 10, false).afterimageCount).toBeGreaterThanOrEqual(1);

    // 6. wall_slide / ledge_hang
    p1.physics.wallSliding = true;
    p1.physics.wallNormalX = -1;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('wall_slide');

    p1.physics.wallSliding = false;
    p1.physics.grabbedLedgeId = 'bastilha_ledge_left';
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('ledge_hang');

    // 7. dodge / air_dodge
    p1.physics.grabbedLedgeId = null;
    p1.combat.dodgeTicksRemaining = 6;
    p1.physics.grounded = true;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('dodge');

    p1.physics.grounded = false;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('air_dodge');
    expect(computeProceduralPose(p1, 10, false).afterimageCount).toBeGreaterThanOrEqual(3);

    // 8. landing_lag & respawn
    p1.combat.dodgeTicksRemaining = 0;
    p1.physics.grounded = true;
    p1.combat.landingLagTicks = 3;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('landing_lag');

    p1.combat.landingLagTicks = 0;
    p1.combat.respawnPlatformTicks = 60;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('respawn');

    // 9. special_windup telegraph & special_active burst (1:1 spriteState parity)
    p1.combat.respawnPlatformTicks = 0;
    p1.combat.activeSpecial = {
      instanceId: 99,
      tickInMove: 2,
      facing: 1,
      aimY: 0,
      fired: false,
    };
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('special_windup');
    expect(p1.animationState).toBe('special_windup');
    expect(computeProceduralPose(p1, 10, false).telegraphGlow).toBe(true);

    p1.combat.activeSpecial.tickInMove = p1.profile.special.startupTicks + 1;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('special_active');
    expect(p1.animationState).toBe('special_active');
    expect(computeProceduralPose(p1, 10, false).smearArc).toBe(true);

    // 10. hitstun vs tumble vs ko
    p1.combat.activeSpecial = null;
    p1.combat.hitstunTicks = 12;
    p1.combat.lastLaunchVector = { x: 250, y: -150 };
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('hitstun');
    expect(p1.animationState).toBe('hitstun');

    p1.combat.lastLaunchVector = { x: 760, y: -320 };
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('tumble');
    expect(p1.animationState).toBe('tumble');

    const savedStocks = p1.combat.stocks;
    p1.combat.stocks = 0;
    syncPlayerActionAndSpriteStates(world);
    expect(p1.currentAction).toBe('ko');
    expect(p1.animationState).toBe('ko');
    p1.combat.stocks = savedStocks;
    p1.eliminated = false;

    // 11. Local-only hitstop shake: frozen P1 vibrates, uninvolved P2 does NOT
    p1.combat.hitstopTicks = 4;
    p2.combat.hitstopTicks = 0;
    p2.combat.hitstunTicks = 0;
    p2.combat.hurtFlashTicks = 0;
    const poseP1 = computeProceduralPose(p1, 2, true);
    const poseP2 = computeProceduralPose(p2, 2, true);
    expect(poseP1.offsetX).not.toBe(0);
    expect(poseP2.offsetX).toBe(0);
  });

  it('registers 16 unique passives and enforces absolute Samurai speed supremacy across the roster and passive caps', () => {
    expect(ROSTER_LIST).toHaveLength(16);
    const passiveIds = new Set<string>();
    for (const fighter of ROSTER_LIST) {
      const def = PASSIVE_DEFINITIONS[fighter.characterId];
      expect(def, `Missing passive for ${fighter.characterId}`).toBeDefined();
      passiveIds.add(def!.id);
    }
    expect(passiveIds.size).toBe(16);

    // Roster supremacy check (Samurai strictly leads groundSpeed, airSpeed, light total ticks, landing lag)
    const report = validateSamuraiSpeedSupremacy(ROSTER_LIST);
    expect(report.violations).toEqual([]);
    expect(report.valid).toBe(true);

    // Cap enforcement: even if another fighter's profile were buffed past cap, getEffective* clamps strictly below Samurai
    const world = new World({
      arenaId: 'ponte_do_abismo',
      p1CharacterId: 'samurai',
      p2CharacterId: 'assassino',
    });
    const [samurai, assassino] = world.players;
    assassino.profile = { ...assassino.profile, groundSpeed: 999, airSpeed: 999 };
    expect(getEffectiveGroundSpeed(assassino)).toBeLessThanOrEqual(
      SAMURAI_SPEED_CONFIG.NON_SAMURAI_MAX_GROUND_SPEED
    );
    expect(getEffectiveAirSpeed(assassino)).toBeLessThanOrEqual(
      SAMURAI_SPEED_CONFIG.NON_SAMURAI_MAX_AIR_SPEED
    );
    expect(getEffectiveGroundSpeed(samurai)).toBeGreaterThan(getEffectiveGroundSpeed(assassino));
    expect(getEffectiveAirSpeed(samurai)).toBeGreaterThan(getEffectiveAirSpeed(assassino));

    // Measurable passive triggers
    onPassiveDodgeStarted(samurai);
    expect(samurai.combat.passiveTimerTicks).toBe(SAMURAI_SPEED_CONFIG.IAI_FLOW_DURATION_TICKS);
    expect(getEffectiveGroundSpeed(samurai)).toBeCloseTo(
      samurai.profile.groundSpeed * SAMURAI_SPEED_CONFIG.IAI_FLOW_SPEED_MULTIPLIER,
      4
    );

    // Assassino Ritmo Letal stacks up to 3
    onPassiveHitConfirmed(assassino);
    onPassiveHitConfirmed(assassino);
    onPassiveHitConfirmed(assassino);
    onPassiveHitConfirmed(assassino);
    expect(assassino.combat.passiveStacks).toBe(3);

    // Monge Redireção de Chi refunds 14 ticks on aerial landing
    const mongeWorld = new World({ arenaId: 'ponte_do_abismo', p1CharacterId: 'monge' });
    const monge = mongeWorld.players[0];
    monge.combat.specialCooldownTicks = 120;
    monge.combat.landingLagTicks = 4;
    onPassiveAerialLanded(monge);
    expect(monge.combat.specialCooldownTicks).toBe(106);
    expect(monge.combat.landingLagTicks).toBe(3);

    // Cronomante Eco Temporal pulls 35% of heavy hit horizontal launch toward anchor & trims 25% hitstun
    const cronoWorld = new World({ arenaId: 'ponte_do_abismo', p1CharacterId: 'cronomante' });
    const crono = cronoWorld.players[0];
    crono.physics.position = { x: 700, y: 600 };
    crono.combat.passiveAnchorX = 500;
    crono.combat.passiveAnchorY = 600;
    crono.combat.passiveCooldownTicks = 0;
    const echoed = applyPassiveReactiveHit(crono, { x: 600, y: -200 }, 24);
    expect(echoed.hitstunTicks).toBe(18);
    expect(echoed.launchVector.x).toBeLessThan(600);
    expect(crono.combat.passiveCooldownTicks).toBe(180);

    // Ladino Emboscada de Abertura refunds 8 ticks of dodge cooldown on hit
    const ladinoWorld = new World({ arenaId: 'ponte_do_abismo', p1CharacterId: 'ladino' });
    const ladino = ladinoWorld.players[0];
    ladino.combat.dodgeCooldownTicks = 30;
    onPassiveHitConfirmed(ladino, ladinoWorld);
    expect(ladino.combat.dodgeCooldownTicks).toBe(22);

    // Paladino Égide Radiante heals -3% and raises 1 barrier stack every 240 ticks
    const palWorld = new World({ arenaId: 'ponte_do_abismo', p1CharacterId: 'paladino' });
    const pal = palWorld.players[0];
    pal.combat.damage = 40;
    pal.combat.passiveCooldownTicks = 0;
    stepWorldTick(palWorld, [createEmptyInputFrame(), createEmptyInputFrame()]);
    expect(pal.combat.damage).toBe(37);
    expect(pal.combat.passiveStacks).toBe(1);
    expect(pal.combat.passiveCooldownTicks).toBe(240);

    // Golem Sobrecarga Sísmica ignores hitstun on light hits <= 6 dmg below 60% damage and stores stack
    const golemWorld = new World({
      arenaId: 'ponte_do_abismo',
      p1CharacterId: 'elfo_negro',
      p2CharacterId: 'golem',
    });
    const [elfoNegro, golem] = golemWorld.players;
    elfoNegro.physics.position = { x: 600, y: 630 };
    elfoNegro.physics.previousPosition = { x: 600, y: 630 };
    elfoNegro.physics.facing = 1;
    golem.physics.position = { x: 636, y: 630 };
    golem.physics.previousPosition = { x: 636, y: 630 };
    golem.combat.damage = 10;

    stepWorldTick(golemWorld, [
      { ...createEmptyInputFrame(), quickAttackPressed: true },
      createEmptyInputFrame(),
    ]);
    for (let t = 0; t < 12; t++) {
      stepWorldTick(golemWorld, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(golem.combat.damage).toBeGreaterThan(10);
    expect(golem.combat.hitstunTicks).toBe(0);
    expect(golem.combat.passiveStacks).toBeGreaterThanOrEqual(1);
  });

  it('enforces real anti-spam special cooldowns, telegraph windup, PeerJS snapshot sync, and 3v3 determinism', () => {
    for (const fighter of ROSTER_LIST) {
      expect(fighter.special.cooldownTicks).toBeGreaterThanOrEqual(
        SPECIAL_COOLDOWN_CONFIG.MIN_COOLDOWN_TICKS
      );
      expect(fighter.special.cooldownTicks).toBeLessThanOrEqual(
        SPECIAL_COOLDOWN_CONFIG.MAX_COOLDOWN_TICKS
      );
      expect(fighter.special.startupTicks).toBeGreaterThanOrEqual(
        SPECIAL_COOLDOWN_CONFIG.MIN_TELEGRAPH_WINDUP_TICKS
      );
    }

    const world = new World({
      seed: 0x35353535,
      arenaId: 'bastilha_flutuante',
      fighters: buildPresetFighterConfigs('3v3', 'elfo', 'samurai', 'off'),
    });
    const empty6 = () => Array.from({ length: 6 }, () => createEmptyInputFrame());

    // Fire Elfo special once
    const firstPress = empty6();
    firstPress[0]!.specialPressed = true;
    stepWorldTick(world, firstPress);

    const elfo = world.players[0]!;
    expect(elfo.currentAction).toBe('special_windup');
    expect(elfo.combat.specialCooldownTicks).toBe(getFighterProfile('elfo').special.cooldownTicks);

    // Spam special button for 60 ticks during cooldown -> must remain strictly blocked
    for (let t = 0; t < 60; t++) {
      const spam = empty6();
      spam[0]!.specialPressed = true;
      stepWorldTick(world, spam);
      if (t > 20) {
        expect(elfo.combat.activeSpecial).toBeNull();
      }
    }
    expect(elfo.combat.specialCooldownTicks).toBeGreaterThan(70);

    // Snapshot round-trip preserves specialCooldownTicks, passive state & landingLagTicks
    const snap = captureWorldSnapshot(world, []);
    const peerWorld = new World({
      seed: 0x35353535,
      arenaId: 'bastilha_flutuante',
      fighters: buildPresetFighterConfigs('3v3', 'elfo', 'samurai', 'off'),
    });
    applyWorldSnapshot(peerWorld, snap);
    expect(peerWorld.players[0]!.combat.specialCooldownTicks).toBe(elfo.combat.specialCooldownTicks);
    expect(peerWorld.players[0]!.combat.passiveStacks).toBe(elfo.combat.passiveStacks);
    expect(snap.stateHash).toBe(world.getStateHash());
  });
});
