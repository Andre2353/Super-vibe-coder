import { describe, expect, it } from 'vitest';
import { ARENAS, validateArenaMetrics } from '../../data/arenas';
import { ROSTER_LIST } from '../../data/roster';
import {
  ARENA_POWERUP_META,
  DYNAMIC_ARENA_CONFIG,
  getActiveArenaPlatforms,
} from '../arena/DynamicArenaSystem';
import { validateSamuraiSpeedSupremacy } from '../combat/PassiveSystem';
import { buildMatchHudSnapshot, stepWorldTick } from '../core/GameState';
import { buildPresetFighterConfigs } from '../core/TeamConfig';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import { applyWorldSnapshot, captureWorldSnapshot } from '../net/SnapshotSerializer';

const empty6 = () => Array.from({ length: 6 }, () => createEmptyInputFrame());

describe('Phase 5 — Dynamic Arenas (ON/OFF), 6 Unique Maps, Neutral Death Knights & Exclusive Power-Ups', () => {
  it('validates all 6 arena layouts and unique exclusive power-ups while preserving Samurai supremacy', () => {
    expect(ARENAS).toHaveLength(6);
    const powerUpIds = new Set<string>();
    for (const arena of ARENAS) {
      const report = validateArenaMetrics(arena);
      expect(report.issues, `${arena.id} metric issues`).toEqual([]);
      expect(report.valid).toBe(true);
      powerUpIds.add(ARENA_POWERUP_META[arena.id].kind);
    }
    expect(powerUpIds.size).toBe(6);

    const supremacy = validateSamuraiSpeedSupremacy(ROSTER_LIST);
    expect(supremacy.violations).toEqual([]);
    expect(supremacy.valid).toBe(true);
  });

  it('keeps pure competitive stability when Dynamic Arenas toggle is OFF (zero hazards, minions, or power-ups)', () => {
    const world = new World({
      seed: 0x50505050,
      arenaId: 'ponte_do_abismo',
      dynamicArenas: false,
      fighters: buildPresetFighterConfigs('3v3', 'samurai', 'cronomante', 'off'),
    });

    for (let t = 0; t < 700; t++) {
      stepWorldTick(world, empty6());
    }

    expect(world.dynamicArena.enabled).toBe(false);
    expect(world.dynamicArena.minions).toHaveLength(0);
    expect(world.dynamicArena.collapsedPlatformIds).toHaveLength(0);
    expect(world.dynamicArena.powerUp).toBeNull();
    expect(world.dynamicArena.lavaLevelY).toBe(DYNAMIC_ARENA_CONFIG.LAVA_LOW_Y);
    expect(buildMatchHudSnapshot(world, false, 60).dynamicArena?.enabled).toBe(false);
  });

  it('triggers Bastilha collapse/recovery, Forge lava tide, Eclipse pendulum, and Relicário current flip when ON', () => {
    // 1. Bastilha collapse & recover
    const bastilha = new World({ arenaId: 'bastilha_flutuante', dynamicArenas: true });
    for (let t = 0; t < 340; t++) {
      stepWorldTick(bastilha, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(bastilha.dynamicArena.phase).toBe('active');
    expect(bastilha.dynamicArena.collapsedPlatformIds).toEqual(['bastilha_left', 'bastilha_right']);
    expect(getActiveArenaPlatforms(bastilha).length).toBeLessThan(bastilha.arena.platforms.length);

    for (let t = 0; t < 260; t++) {
      stepWorldTick(bastilha, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(bastilha.dynamicArena.collapsedPlatformIds).toHaveLength(0);

    // 2. Forja magma tide rises cleanly
    const forja = new World({ arenaId: 'forja_vulcanica', dynamicArenas: true });
    for (let t = 0; t < 400; t++) {
      stepWorldTick(forja, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(forja.dynamicArena.lavaLevelY).toBeLessThan(DYNAMIC_ARENA_CONFIG.LAVA_LOW_Y);

    // 3. Catedral pendulum swings
    const catedral = new World({ arenaId: 'catedral_do_eclipse', dynamicArenas: true });
    const startX = catedral.dynamicArena.pendulumX;
    for (let t = 0; t < 45; t++) {
      stepWorldTick(catedral, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(catedral.dynamicArena.pendulumX).not.toBe(startX);

    // 4. Relicário flips current direction on active transition
    const relicario = new World({ arenaId: 'relicario_das_mares', dynamicArenas: true });
    expect(relicario.dynamicArena.currentDirectionX).toBe(1);
    for (let t = 0; t < 340; t++) {
      stepWorldTick(relicario, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(relicario.dynamicArena.currentDirectionX).toBe(-1);
  });

  it('spawns neutral Mini Cavaleirinhos da Morte (teamId: null) on Ponte do Abismo and syncs 3v3 deterministic snapshots', () => {
    const runAbyss = () => {
      const world = new World({
        seed: 0x99887766,
        arenaId: 'ponte_do_abismo',
        dynamicArenas: true,
        fighters: buildPresetFighterConfigs('3v3', 'samurai', 'elfo', 'off'),
      });
      for (let t = 0; t < 620; t++) {
        stepWorldTick(world, empty6());
      }
      return world;
    };

    const wA = runAbyss();
    const wB = runAbyss();

    expect(wA.dynamicArena.minions.length).toBeGreaterThanOrEqual(2);
    expect(wA.dynamicArena.minions.every((m) => m.teamId === null)).toBe(true);
    expect(wA.getStateHash()).toBe(wB.getStateHash());

    const snap = captureWorldSnapshot(wA, []);
    const peer = new World({
      seed: 0x11111111,
      arenaId: 'ponte_do_abismo',
      dynamicArenas: false,
      fighters: buildPresetFighterConfigs('3v3', 'samurai', 'elfo', 'off'),
    });
    applyWorldSnapshot(peer, snap);
    expect(snap.stateHash).toBe(wA.getStateHash());
    expect(peer.dynamicArena.enabled).toBe(true);
    expect(peer.dynamicArena.phase).toBe(wA.dynamicArena.phase);
    expect(peer.dynamicArena.minions).toHaveLength(wA.dynamicArena.minions.length);
    expect(peer.dynamicArena.minions.every((m) => m.teamId === null)).toBe(true);
    expect(peer.dynamicArena.powerUp?.kind).toBe('void_anchor');
    expect(peer.dynamicArena.lavaLevelY).toBeCloseTo(wA.dynamicArena.lavaLevelY, 1);

    // Exclusive power-up spawns after cooldown
    expect(wA.dynamicArena.powerUp).not.toBeNull();
    expect(wA.dynamicArena.powerUp?.kind).toBe('void_anchor');
  });
});
