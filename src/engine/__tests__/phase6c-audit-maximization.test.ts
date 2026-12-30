import { describe, expect, it, vi } from 'vitest';
import { CpuController } from '../ai/CpuController';
import {
  DYNAMIC_ARENA_CONFIG,
  stepDynamicArenaSystem,
} from '../arena/DynamicArenaSystem';
import { AudioEngine } from '../audio/AudioEngine';
import { stepWorldTick } from '../core/GameState';
import { buildPresetFighterConfigs } from '../core/TeamConfig';
import { World } from '../core/World';
import { dispatchGameplayEventEffects } from '../effects/GameplayEventDispatcher';
import { ParticleSystem } from '../effects/ParticleSystem';
import { ScreenShake } from '../effects/ScreenShake';
import { Camera } from '../rendering/Camera';
import {
  deserializeReplay,
  replayMatchDeterministically,
  ReplayRecorder,
  serializeReplay,
} from '../replay/ReplaySystem';
import { resetTrainingPositionsAndStocks } from '../training/TrainingLabController';
import { FIXED_DT, type GameplayEvent } from '../types';

describe('Phase 6C — Audit Maximization & Edge Cases', () => {
  it('emits hazard_warning on telegraph transition and powerup_pickup on collect (and none when OFF)', () => {
    // OFF: zero events
    const offWorld = new World({
      seed: 0x1010,
      arenaId: 'bastilha_flutuante',
      dynamicArenas: false,
    });
    offWorld.drainEvents();
    for (let t = 0; t < DYNAMIC_ARENA_CONFIG.IDLE_TICKS + 10; t += 1) {
      stepDynamicArenaSystem(offWorld, FIXED_DT);
    }
    expect(offWorld.drainEvents()).toHaveLength(0);

    // ON: emits hazard_warning exactly when crossing into telegraph
    const onWorld = new World({
      seed: 0x2020,
      arenaId: 'bastilha_flutuante',
      dynamicArenas: true,
    });
    onWorld.drainEvents();
    for (let t = 0; t < DYNAMIC_ARENA_CONFIG.IDLE_TICKS + 5; t += 1) {
      stepDynamicArenaSystem(onWorld, FIXED_DT);
    }
    const telegraphEvents = onWorld.drainEvents();
    expect(telegraphEvents.some((e) => e.type === 'hazard_warning')).toBe(true);

    // ON: emits powerup_pickup when a fighter overlaps the active arena power-up
    const p1 = onWorld.players[0]!;
    onWorld.dynamicArena.powerUp = {
      id: 1,
      kind: 'wind_banner',
      position: { x: p1.physics.position.x, y: p1.physics.position.y - 38 },
      lifeTicks: 120,
      active: true,
    };
    stepDynamicArenaSystem(onWorld, FIXED_DT);
    const pickupEvents = onWorld.drainEvents();
    const pickup = pickupEvents.find((e) => e.type === 'powerup_pickup');
    expect(pickup).toBeDefined();
    expect(onWorld.dynamicArena.powerUp).toBeNull();
  });

  it('dispatches unified VFX/audio events safely headless without throwing', () => {
    const world = new World({
      seed: 0x3030,
      arenaId: 'forja_vulcanica',
      dynamicArenas: true,
    });
    const particles = new ParticleSystem(123);
    const screenShake = new ScreenShake(456);
    const audio = new AudioEngine();

    const sampleEvents: GameplayEvent[] = [
      {
        type: 'ledge_grab',
        tick: 10,
        playerId: 1,
        ledgeId: 'forja_main_ledge_left',
        trumpedPlayerId: 2,
        position: { x: 400, y: 600 },
      },
      { type: 'hazard_warning', tick: 11, arenaId: 'forja_vulcanica' },
      {
        type: 'powerup_pickup',
        tick: 12,
        playerId: 1,
        kind: 'slag_core',
        position: { x: 800, y: 500 },
      },
      {
        type: 'wall_jump',
        tick: 13,
        playerId: 2,
        wallNormalX: 1,
        position: { x: 420, y: 640 },
      },
      {
        type: 'ko',
        tick: 14,
        playerId: 2,
        stocksRemaining: 2,
        position: { x: 1800, y: 400 },
        blastDirection: { x: 1, y: 0 },
      },
      {
        type: 'jump',
        tick: 15,
        // Out-of-range slot guard must not throw
        playerId: 6,
        isDoubleJump: true,
        position: { x: 700, y: 500 },
      },
    ];

    expect(() => {
      for (const ev of sampleEvents) {
        dispatchGameplayEventEffects(ev, world, particles, screenShake, audio);
      }
    }).not.toThrow();
    audio.destroy();
  });

  it('degrades AudioEngine gracefully if AudioContext constructor throws', () => {
    const prevWindow = globalThis.window;
    class ThrowingAudioCtx {
      constructor() {
        throw new Error('Blocked by browser policy');
      }
    }
    vi.stubGlobal('window', { AudioContext: ThrowingAudioCtx });

    try {
      const audio = new AudioEngine();
      expect(() => audio.unlock()).not.toThrow();
      expect(() => audio.play('hazard_warning')).not.toThrow();
      expect(() => audio.play('powerup_pickup')).not.toThrow();
      expect(() => audio.destroy()).not.toThrow();
    } finally {
      vi.stubGlobal('window', prevWindow);
    }
  });

  it('replays a 240-tick 3v3 random dynamic-arena CPU match bit-identically', () => {
    const fighters = buildPresetFighterConfigs('3v3', 'samurai', 'druida', 'hard');
    const world = new World({
      seed: 0x55aa33,
      arenaId: 'random',
      fighters,
      dynamicArenas: true,
      friendlyFire: false,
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
    const parsed = deserializeReplay(serializeReplay(replay))!;
    const verification = replayMatchDeterministically(parsed);

    expect(verification.ticksExecuted).toBe(240);
    expect(verification.world.arena.id).toBe(replay.resolvedArenaId);
    expect(verification.matchesRecordedHash).toBe(true);
  });

  it('preserves arena id and maxStocks on 3v3 TrainingLab reset', () => {
    const fighters = buildPresetFighterConfigs('3v3', 'samurai', 'cronomante', 'medium');
    const world = new World({
      seed: 0x7788,
      arenaId: 'catedral_do_eclipse',
      fighters,
      stocks: 4,
      dynamicArenas: false,
    });
    const originalArenaId = world.arena.id;

    world.players[0]!.combat.stocks = 1;
    world.players[3]!.combat.damage = 180;
    world.players[5]!.eliminated = true;

    resetTrainingPositionsAndStocks(world, 60);

    expect(world.arena.id).toBe(originalArenaId);
    expect(world.maxStocks).toBe(4);
    expect(world.players[0]!.combat.damage).toBe(0);
    expect(world.players[0]!.combat.stocks).toBe(4);
    for (let i = 1; i < world.players.length; i += 1) {
      expect(world.players[i]!.combat.stocks).toBe(4);
      expect(world.players[i]!.combat.damage).toBe(60);
      expect(world.players[i]!.eliminated).toBe(false);
    }
  });

  it('clamps Camera zoom within maxZoom/minZoom even during last-stock drama', () => {
    const world = new World({ seed: 0x42, arenaId: 'bastilha_flutuante' });
    const cam = new Camera();
    cam.resetToArena(world.arena);

    const maxZoom = world.arena.cameraZoomLimits?.max ?? 1.16;
    const minZoom = world.arena.cameraZoomLimits?.min ?? 0.68;

    // Very close fighters with lastStockDrama = true must never exceed maxZoom
    for (let i = 0; i < 60; i += 1) {
      cam.updateFraming(
        [
          { x: 800, y: 620 },
          { x: 808, y: 620 },
        ],
        world.arena,
        true
      );
    }
    expect(cam.zoom).toBeLessThanOrEqual(maxZoom + 1e-6);

    // Very distant fighters must stay >= minZoom
    for (let i = 0; i < 60; i += 1) {
      cam.updateFraming(
        [
          { x: 100, y: 200 },
          { x: 1500, y: 900 },
        ],
        world.arena,
        true
      );
    }
    expect(cam.zoom).toBeGreaterThanOrEqual(minZoom - 1e-6);
  });
});
