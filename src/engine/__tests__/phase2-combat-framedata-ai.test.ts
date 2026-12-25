import { describe, expect, it } from 'vitest';
import { getFighterProfile, ROSTER_LIST } from '../../data/roster';
import { CpuController } from '../ai/CpuController';
import { HITSTOP_CONFIG } from '../config/CombatConfig';
import { COLLISION_CONFIG } from '../config/PhysicsConfig';
import { stepWorldTick } from '../core/GameState';
import { buildPresetFighterConfigs } from '../core/TeamConfig';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import {
  applyDirectionalInfluence,
  calculateLaunchSpeed,
} from '../physics/KnockbackSystem';
import type { PlayerInputFrame } from '../types';

describe('Phase 2 Competitive Combat — Non-Linear Knockback, 16-Fighter Frame Data & Tactical AI', () => {
  it('separates combo starters from kill-percent finishers via non-linear weight and move-damage scaling', () => {
    const lightJab0 = calculateLaunchSpeed(210, 10, 2.3, 1.0, 6);
    const lightJab100 = calculateLaunchSpeed(210, 100, 2.3, 1.0, 6);
    const heavySmash0 = calculateLaunchSpeed(360, 16, 6.2, 1.0, 16);
    const heavySmash120LightTarget = calculateLaunchSpeed(360, 120, 6.2, 0.82, 16);
    const heavySmash120HeavyTarget = calculateLaunchSpeed(360, 120, 6.2, 1.32, 16);

    // Light jabs scale gently to preserve true combos
    expect(lightJab100 - lightJab0).toBeLessThan(260);
    // Heavy Smash scales sharply into lethal KO velocity against lighter targets
    expect(heavySmash120LightTarget).toBeGreaterThan(HITSTOP_CONFIG.GLOBAL_KO_LAUNCH_SPEED_THRESHOLD + 400);
    expect(heavySmash120LightTarget).toBeGreaterThan(heavySmash120HeavyTarget);
    expect(heavySmash120HeavyTarget).toBeGreaterThan(heavySmash0);
  });

  it('applies DI rotation in 3v3 hitstun without altering launch speed magnitude and triggers hybrid hitstop', () => {
    const world = new World({
      arenaId: 'ponte_do_abismo',
      fighters: buildPresetFighterConfigs('3v3', 'samurai', 'elfo', 'off'),
    });
    const empty6 = () => Array.from({ length: 6 }, () => createEmptyInputFrame());

    const attacker = world.players[0]!; // Samurai
    const target = world.players[3]!; // Elfo

    // Test perpendicular DI preserves vector norm
    const initial = { x: 640, y: -480 };
    const normBefore = Math.hypot(initial.x, initial.y);
    const steeredUpLeft = applyDirectionalInfluence(
      initial,
      { ...createEmptyInputFrame(), left: true, up: true },
      10
    );
    expect(Math.hypot(steeredUpLeft.x, steeredUpLeft.y)).toBeCloseTo(normBefore, 4);
    expect(steeredUpLeft.x).toBeLessThan(initial.x);

    // Trigger lethal heavy attack in 3v3 at high percentage -> 8f global hitstop
    attacker.physics.position = { x: 650, y: 630 };
    attacker.physics.previousPosition = { x: 650, y: 630 };
    attacker.physics.facing = 1;
    target.physics.position = { x: 698, y: 630 };
    target.physics.previousPosition = { x: 698, y: 630 };
    target.combat.damage = 110;

    const inputs = empty6();
    inputs[0]!.heavyAttackPressed = true;
    stepWorldTick(world, inputs);

    let sawGlobal8f = false;
    for (let t = 0; t < 15; t++) {
      stepWorldTick(world, empty6());
      if (world.hitstopTicksRemaining === HITSTOP_CONFIG.GLOBAL_HEAVY_KO_HITSTOP_TICKS) {
        sawGlobal8f = true;
        break;
      }
    }
    expect(sawGlobal8f).toBe(true);
  });

  it('gives Samurai absolute speed and frame-data supremacy (3/3/5 ground_light, 2f landing lag) and preserves buffed Elfo', () => {
    const samurai = getFighterProfile('samurai');
    const assassino = getFighterProfile('assassino');
    const elfo = getFighterProfile('elfo');
    const elfoNegro = getFighterProfile('elfo_negro');
    const ogro = getFighterProfile('ogro');

    // Samurai is strictly #1 fastest across groundSpeed and airSpeed
    expect(samurai.groundSpeed).toBeGreaterThan(assassino.groundSpeed);
    expect(samurai.groundSpeed).toBeGreaterThan(elfo.groundSpeed);
    expect(samurai.groundSpeed).toBeGreaterThan(elfoNegro.groundSpeed);
    expect(samurai.airSpeed).toBeGreaterThan(assassino.airSpeed);

    // Samurai exact frame data priority
    expect(samurai.attacks.ground_light.startupTicks).toBe(3);
    expect(samurai.attacks.ground_light.activeTicks).toBe(3);
    expect(samurai.attacks.ground_light.recoveryTicks).toBe(5);
    expect(samurai.attacks.air_light.landingLagTicks).toBe(2);
    expect(samurai.attacks.ground_light.attackImpulseX).toBeGreaterThanOrEqual(200);
    expect(samurai.attacks.ground_light.onHitCancelEarlyTicks).toBe(4);

    // Every fighter in the 16-roster has defined landingLagTicks on aerial moves and valid frame data
    expect(ROSTER_LIST).toHaveLength(16);
    for (const fighter of ROSTER_LIST) {
      expect(fighter.attacks.air_light.landingLagTicks).toBeGreaterThanOrEqual(2);
      expect(fighter.attacks.air_heavy.landingLagTicks).toBeGreaterThanOrEqual(4);
      if (fighter.characterId !== 'samurai') {
        expect(fighter.attacks.ground_light.startupTicks).toBeGreaterThan(
          samurai.attacks.ground_light.startupTicks
        );
      }
    }
    expect(ogro.attacks.ground_light.startupTicks).toBeGreaterThanOrEqual(6);

    // Elfo buff preserved
    expect(elfo.groundSpeed).toBeGreaterThanOrEqual(430);
    expect(elfo.jumpVelocity).toBeLessThanOrEqual(-790);
    expect(elfo.special.name).toBe('Disparo Triplo Místico');
    expect(elfo.special.projectile?.count).toBe(3);
  });

  it('applies aerial landingLagTicks upon touching ground mid-air-attack and blocks actions until lag expires', () => {
    const world = new World({
      arenaId: 'ponte_do_abismo',
      p1CharacterId: 'samurai',
      p2CharacterId: 'ogro',
    });
    const samurai = world.players[0];
    samurai.physics.grounded = false;
    samurai.physics.groundedPlatformId = null;
    samurai.physics.position = { x: 600, y: 615 };
    samurai.physics.previousPosition = { x: 600, y: 615 };
    samurai.physics.velocity = { x: 0, y: 400 };

    stepWorldTick(world, [
      { ...createEmptyInputFrame(), quickAttackPressed: true },
      createEmptyInputFrame(),
    ]);
    expect(samurai.combat.activeAttack?.attackId).toBe('air_light');

    // Next ticks land Samurai during air_light -> sets landingLagTicks = 2
    let sawLandingLag = false;
    for (let t = 0; t < 6; t++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
      if (samurai.physics.grounded && samurai.combat.landingLagTicks > 0) {
        sawLandingLag = true;
        expect(samurai.combat.landingLagTicks).toBe(2);
        // Immediate attack during landingLagTicks is blocked until lag clears
        stepWorldTick(world, [
          { ...createEmptyInputFrame(), quickAttackPressed: true },
          createEmptyInputFrame(),
        ]);
        expect(samurai.combat.activeAttack).toBeNull();
        break;
      }
    }
    expect(sawLandingLag).toBe(true);
  });

  it('executes tactical CPU Ledge Climb, Ledge Jump (when camped), Wall-Jump recovery, and Offensive Ledge Trump', () => {
    // 1. Ledge Climb (clear stage) vs Ledge Jump (enemy camping lip)
    const ledgeWorld = new World({
      arenaId: 'bastilha_flutuante',
      p1CharacterId: 'samurai',
      p2CharacterId: 'elfo',
    });
    const cpu = new CpuController();
    const p1 = ledgeWorld.players[0];
    const p2 = ledgeWorld.players[1];
    const leftLedge = ledgeWorld.arena.ledges![0]!;

    p1.physics.grounded = false;
    p1.physics.grabbedLedgeId = leftLedge.id;
    p1.physics.position = { x: leftLedge.position.x - 16, y: leftLedge.position.y + 32 };
    p2.physics.position = { x: 1050, y: 620 }; // far away

    const climbInput = cpu.computeInputFrame(ledgeWorld, 1, 'hard');
    expect(climbInput.right).toBe(true);
    expect(climbInput.jumpPressed).toBe(false);

    // Move enemy right beside the left ledge lip -> CPU performs Ledge Jump!
    p2.physics.grounded = true;
    p2.physics.position = { x: leftLedge.position.x + 40, y: leftLedge.position.y };
    const jumpInput = cpu.computeInputFrame(ledgeWorld, 1, 'hard');
    expect(jumpInput.jumpPressed).toBe(true);
    expect(jumpInput.right).toBe(true);

    // 2. Wall-Slide -> Wall-Jump recovery
    const wallWorld = new World({ arenaId: 'bastilha_flutuante', p1CharacterId: 'samurai' });
    const wp1 = wallWorld.players[0];
    const mainStage = wallWorld.arena.platforms.find((p) => p.id === 'bastilha_main')!;
    const halfFoot = wp1.profile.hurtbox.width * COLLISION_CONFIG.FOOT_HALF_WIDTH_RATIO;
    wp1.physics.grounded = false;
    wp1.physics.wallSliding = true;
    wp1.physics.wallNormalX = -1;
    wp1.physics.position = { x: mainStage.x - halfFoot, y: mainStage.y + 90 };
    const wallCpu = new CpuController();
    const wjInput = wallCpu.computeInputFrame(wallWorld, 1, 'hard');
    expect(wjInput.jumpPressed).toBe(true);
    expect(wjInput.right).toBe(true);

    // 3. Offensive Ledge Trump pursuit on 'hard'
    const trumpWorld = new World({
      seed: 0x00000001,
      arenaId: 'bastilha_flutuante',
      p1CharacterId: 'samurai',
      p2CharacterId: 'elfo',
    });
    const tp1 = trumpWorld.players[0];
    const tp2 = trumpWorld.players[1];
    tp1.physics.grounded = true;
    tp1.physics.position = { x: leftLedge.position.x + 90, y: leftLedge.position.y };
    tp2.physics.grounded = false;
    tp2.physics.grabbedLedgeId = leftLedge.id;
    tp2.physics.position = { x: leftLedge.position.x - 16, y: leftLedge.position.y + 32 };

    const trumpCpu = new CpuController();
    let pursuedLeftLedge = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      const inp = trumpCpu.computeInputFrame(trumpWorld, 1, 'hard');
      if (inp.left) {
        pursuedLeftLedge = true;
        break;
      }
    }
    expect(pursuedLeftLedge).toBe(true);
  });

  it('produces bit-identical 3v3 FNV-1a replay hashes with tactical hard CPUs', () => {
    const runMatch = () => {
      const world = new World({
        seed: 0x20261225,
        arenaId: 'santuario_das_ruinas',
        fighters: buildPresetFighterConfigs('3v3', 'samurai', 'elfo', 'hard'),
        stocks: 3,
      });
      const cpu = new CpuController();

      for (let t = 0; t < 240; t++) {
        const inputs: PlayerInputFrame[] = world.players.map((p, idx) =>
          idx === 0
            ? createEmptyInputFrame()
            : cpu.computeInputFrame(world, p.id, 'hard')
        );
        stepWorldTick(world, inputs);
        world.drainEvents();
      }
      return world.getStateHash();
    };

    expect(runMatch()).toBe(runMatch());
  });
});
