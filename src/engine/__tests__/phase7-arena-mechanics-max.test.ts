import { describe, expect, it } from 'vitest';
import { CpuController } from '../ai/CpuController';
import {
  DYNAMIC_ARENA_CONFIG,
  getActiveArenaPlatforms,
  stepDynamicArenaSystem,
} from '../arena/DynamicArenaSystem';
import { KO_ATTRIBUTION_WINDOW_TICKS } from '../config/CombatConfig';
import { resolveBlastZonesAndMatchOutcome } from '../combat/StockSystem';
import { stepWorldTick } from '../core/GameState';
import { buildPresetFighterConfigs } from '../core/TeamConfig';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import { applyWorldSnapshot, captureWorldSnapshot } from '../net/SnapshotSerializer';
import { Camera } from '../rendering/Camera';
import {
  deserializeReplay,
  replayMatchDeterministically,
  ReplayRecorder,
  serializeReplay,
} from '../replay/ReplaySystem';
import { FIXED_DT, type PlayerInputFrame } from '../types';

function makeInput(partial: Partial<PlayerInputFrame> = {}): PlayerInputFrame {
  return { ...createEmptyInputFrame(), ...partial };
}

describe('Phase 7 — Maximized 6 Arenas & Global Mechanics', () => {
  it('Forja Vulcânica: rotates platform overheat telegraph/active, keeps Golem immune, and enforces expirable lava KO credit', () => {
    const world = new World({
      seed: 0x7001,
      arenaId: 'forja_vulcanica',
      p1CharacterId: 'elfo',
      p2CharacterId: 'golem',
      dynamicArenas: true,
    });
    const [elfo, golem] = world.players;

    // Advance until lava active AND overheat active on forja_left_low
    let sawTelegraph = false;
    let sawOverheat = false;
    for (let t = 0; t < 320; t += 1) {
      stepDynamicArenaSystem(world, FIXED_DT);
      if (world.dynamicArena.overheatTelegraphPlatformIds.length > 0) sawTelegraph = true;
      if (world.dynamicArena.overheatedPlatformIds.length > 0) {
        sawOverheat = true;
        break;
      }
    }
    expect(sawTelegraph).toBe(true);
    expect(sawOverheat).toBe(true);
    expect(getActiveArenaPlatforms(world).length).toBeGreaterThanOrEqual(3);

    const hotPlatId = world.dynamicArena.overheatedPlatformIds[0]!;
    const hotPlat = world.arena.platforms.find((p) => p.id === hotPlatId)!;

    // Elfo takes thermal overheat damage + SDI shift; Golem stays completely immune
    elfo.physics.grounded = true;
    elfo.physics.groundedPlatformId = hotPlatId;
    elfo.physics.position = { x: hotPlat.x + 80, y: hotPlat.y };
    elfo.combat.damage = 0;
    elfo.combat.invulnerabilityTicks = 0;
    elfo.lastHitById = 2;
    elfo.lastHitByTicksRemaining = KO_ATTRIBUTION_WINDOW_TICKS;

    golem.physics.grounded = true;
    golem.physics.groundedPlatformId = hotPlatId;
    golem.physics.position = { x: hotPlat.x + 120, y: hotPlat.y };
    golem.combat.damage = 0;
    golem.combat.invulnerabilityTicks = 0;

    const startX = elfo.physics.position.x;
    stepDynamicArenaSystem(world, FIXED_DT, [makeInput({ right: true }), makeInput()]);
    expect(elfo.combat.damage).toBe(DYNAMIC_ARENA_CONFIG.OVERHEAT_DAMAGE);
    expect(elfo.lastHazardCause).toBe('overheat');
    // Hazard SDI shifted Elfo right deterministically
    expect(elfo.physics.position.x).toBeGreaterThan(startX);
    expect(golem.combat.damage).toBe(0);

    // Expirable KO attribution in lava: credits killer inside window
    elfo.physics.position.y = world.dynamicArena.dynamicBlastBottomY + 20;
    elfo.lastHitById = 2;
    elfo.lastHitByTicksRemaining = 30;
    elfo.lastHazardCause = 'lava';
    resolveBlastZonesAndMatchOutcome(world);
    expect(golem.stats.kos).toBe(1);
    const koEvents = world.drainEvents().filter((e) => e.type === 'ko');
    expect(koEvents[0]?.type === 'ko' && koEvents[0].killerId).toBe(2);
    expect(koEvents[0]?.type === 'ko' && koEvents[0].cause).toBe('lava');

    // Expired attribution window credits NO KO
    elfo.physics.position.y = world.dynamicArena.dynamicBlastBottomY + 20;
    elfo.lastHitById = 2;
    elfo.lastHitByTicksRemaining = 0;
    elfo.lastHazardCause = 'lava';
    resolveBlastZonesAndMatchOutcome(world);
    expect(golem.stats.kos).toBe(1);

    // Golem standing on forja_main below dynamicBlastBottomY MUST survive with 0% damage
    const golemInitialStocks = golem.combat.stocks;
    world.dynamicArena.lavaLevelY = 530;
    world.dynamicArena.dynamicBlastBottomY = 548;
    golem.physics.position = { x: 800, y: 640 };
    golem.physics.grounded = true;
    golem.combat.damage = 0;
    resolveBlastZonesAndMatchOutcome(world);
    expect(golem.combat.stocks).toBe(golemInitialStocks);
    expect(golem.combat.damage).toBe(0);

    // Golem still gets KO'd normally below the real arena blast zone (base bottom = 1180)
    golem.physics.position.y = world.arena.blastZones.bottom + 20;
    resolveBlastZonesAndMatchOutcome(world);
    expect(golem.combat.stocks).toBe(golemInitialStocks - 1);
  });

  it('Bastilha Flutuante: applies damped weight/position torque strictly bounded to 0.42 rad', () => {
    const runWithSide = (x: number) => {
      const world = new World({
        seed: 0x7002,
        arenaId: 'bastilha_flutuante',
        p1CharacterId: 'golem',
        p2CharacterId: 'ogro',
        dynamicArenas: true,
      });
      for (let t = 0; t < 180; t += 1) {
        world.players[0]!.physics.grounded = true;
        world.players[0]!.physics.position.x = x;
        world.players[1]!.physics.grounded = true;
        world.players[1]!.physics.position.x = x;
        stepDynamicArenaSystem(world, FIXED_DT);
        expect(Math.abs(world.dynamicArena.counterweightAngleRad)).toBeLessThanOrEqual(
          DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_MAX_ANGLE_RAD + 1e-6
        );
        expect(Math.abs(world.dynamicArena.counterweightAngularVel)).toBeLessThanOrEqual(
          DYNAMIC_ARENA_CONFIG.COUNTERWEIGHT_MAX_ANGULAR_VEL + 1e-6
        );
      }
      return world.dynamicArena.counterweightAngleRad;
    };

    const leftTilt = runWithSide(450);
    const rightTilt = runWithSide(1150);
    expect(rightTilt).toBeGreaterThan(leftTilt);
  });

  it('Ponte do Abismo: allows clean minion parry with anti-farm cooldown synced via SnapshotSerializer & FNV-1a', () => {
    const world = new World({
      seed: 0x7003,
      arenaId: 'ponte_do_abismo',
      p1CharacterId: 'samurai',
      p2CharacterId: 'elfo',
      dynamicArenas: true,
    });
    const p1 = world.players[0]!;
    p1.physics.position = { x: 600, y: 632 };
    p1.combat.activeAttack = {
      instanceId: 1,
      attackId: 'ground_light',
      tickInMove: 2,
      facing: 1,
    };

    world.dynamicArena.phase = 'active';
    world.dynamicArena.minions.push({
      id: 77,
      teamId: null,
      position: { x: 630, y: 632 },
      previousPosition: { x: 630, y: 632 },
      velocity: { x: -200, y: 0 },
      facing: -1,
      attackCooldownTicks: 10,
      parriedTicks: 0,
      lifeTicks: 200,
      active: true,
    });

    const hashBefore = world.getStateHash();
    stepDynamicArenaSystem(world, FIXED_DT);

    expect(world.dynamicArena.minions[0]?.parriedTicks).toBeGreaterThan(0);
    expect(world.dynamicArena.minionParryCooldownBySlot[p1.slotId]).toBe(
      DYNAMIC_ARENA_CONFIG.MINION_PARRY_COOLDOWN_TICKS
    );
    expect(world.getStateHash()).not.toBe(hashBefore);

    const snap = captureWorldSnapshot(world, []);
    const peer = new World({ seed: 0x1, arenaId: 'ponte_do_abismo', dynamicArenas: false });
    applyWorldSnapshot(peer, snap);
    expect(peer.dynamicArena.minions[0]?.parriedTicks).toBe(
      world.dynamicArena.minions[0]?.parriedTicks
    );
    expect(peer.dynamicArena.minionParryCooldownBySlot[p1.slotId]).toBe(
      world.dynamicArena.minionParryCooldownBySlot[p1.slotId]
    );
  });

  it('Santuário das Ruínas: solidifies side platforms with >= 28u height for predictable wall-jump', () => {
    const world = new World({
      seed: 0x7004,
      arenaId: 'santuario_das_ruinas',
      dynamicArenas: true,
    });
    for (let t = 0; t < 340; t += 1) {
      stepDynamicArenaSystem(world, FIXED_DT);
    }
    const left = getActiveArenaPlatforms(world).find((p) => p.id === 'santuario_left_high');
    expect(left?.kind).toBe('solid');
    expect(left?.wallJumpable).toBe(true);
    expect(left?.height).toBeGreaterThanOrEqual(DYNAMIC_ARENA_CONFIG.SOLIDIFIED_MIN_HEIGHT);
  });

  it('Catedral do Eclipse: attributes KO credit to attacker when launching target into pendulum bell', () => {
    const world = new World({
      seed: 0x7005,
      arenaId: 'catedral_do_eclipse',
      p1CharacterId: 'samurai',
      p2CharacterId: 'elfo',
      dynamicArenas: true,
    });
    world.dynamicArena.phase = 'active';
    const [p1, p2] = world.players;
    p2.combat.damage = 120;
    p2.combat.invulnerabilityTicks = 0;
    p2.lastHitById = p1.id;
    p2.lastHitByTicksRemaining = KO_ATTRIBUTION_WINDOW_TICKS;
    p2.physics.position = { x: world.dynamicArena.pendulumX, y: 576 };

    stepDynamicArenaSystem(world, FIXED_DT);
    expect(p2.lastHazardCause).toBe('pendulum');
    expect(p2.lastHitById).toBe(p1.id);

    p2.physics.position.x = world.arena.blastZones.right + 40;
    resolveBlastZonesAndMatchOutcome(world);
    expect(p1.stats.kos).toBe(1);
    const ko = world.drainEvents().find((e) => e.type === 'ko');
    expect(ko?.type === 'ko' && ko.cause).toBe('pendulum');
    expect(ko?.type === 'ko' && ko.killerId).toBe(p1.id);
  });

  it('Relicário das Marés: transitions deterministically through high -> low -> calm pulses', () => {
    const world = new World({
      seed: 0x7006,
      arenaId: 'relicario_das_mares',
      dynamicArenas: true,
    });
    const seen = new Set<string>();
    for (let t = 0; t < 540; t += 1) {
      stepDynamicArenaSystem(world, FIXED_DT);
      if (world.dynamicArena.phase === 'active') {
        seen.add(world.dynamicArena.tidePulse);
        if (world.dynamicArena.tidePulse === 'calm') {
          expect(world.dynamicArena.windVectorX).toBe(0);
          expect(world.dynamicArena.windVectorY).toBe(0);
        }
      }
    }
    expect(seen.has('high')).toBe(true);
    expect(seen.has('low')).toBe(true);
    expect(seen.has('calm')).toBe(true);
  });

  it('Camera clamps focusBias strictly inside bounds and 3v3 random dynamic replay matches FNV-1a bit-identically', () => {
    const forja = new World({ seed: 0x7007, arenaId: 'forja_vulcanica', dynamicArenas: true });
    const cam = new Camera();
    cam.resetToArena(forja.arena);
    const camNoBias = new Camera();
    camNoBias.resetToArena(forja.arena);

    for (let i = 0; i < 30; i += 1) {
      cam.updateFraming([{ x: 800, y: 600 }], forja.arena, false, { x: 0, y: -55 });
      camNoBias.updateFraming([{ x: 800, y: 600 }], forja.arena, false);
    }
    expect(cam.y).toBeLessThan(camNoBias.y);

    // 3v3 random dynamic replay with hard CPUs
    const fighters = buildPresetFighterConfigs('3v3', 'samurai', 'druida', 'hard');
    const world = new World({
      seed: 0x777999,
      arenaId: 'random',
      fighters,
      dynamicArenas: true,
      stocks: 3,
    });
    const cpu = new CpuController();
    const recorder = new ReplayRecorder();
    recorder.start(world);
    for (let t = 0; t < 240; t += 1) {
      const inputs = world.players.map((p) =>
        cpu.computeInputFrame(world, p.id, p.cpuDifficulty ?? 'hard')
      );
      recorder.recordTick(inputs);
      stepWorldTick(world, inputs, FIXED_DT);
    }
    const replay = recorder.stop(world)!;
    const verification = replayMatchDeterministically(deserializeReplay(serializeReplay(replay))!);
    expect(verification.matchesRecordedHash).toBe(true);
  });
});
