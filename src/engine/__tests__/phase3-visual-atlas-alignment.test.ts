import { describe, expect, it } from 'vitest';
import {
  FIGHTER_VISUAL_MODELS,
  getFighterVisualModel,
  STANDARD_FEET_ANCHOR,
  STANDARD_FRAME_SIZE,
} from '../../data/fighters/visualModels';
import { getFighterProfile, ROSTER_LIST } from '../../data/roster';
import manifestJson from '../../data/sprites-manifest.json';
import type { SpritesManifest } from '../../types/manifest';
import { CpuController } from '../ai/CpuController';
import { stepWorldTick } from '../core/GameState';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import {
  applyWorldSnapshot,
  captureWorldSnapshot,
} from '../net/SnapshotSerializer';

const manifest = manifestJson as SpritesManifest;

const EXPECTED_4X4_ORDER = [
  'samurai',
  'elfo',
  'elfo_negro',
  'assassino',
  'monge',
  'barbaro',
  'ogro',
  'cavalheiro',
  'paladino',
  'necromante',
  'mago',
  'cronomante',
  'ladino',
  'valkyrie',
  'druida',
  'golem',
] as const;

const EXPECTED_19_STATES = [
  'idle',
  'run',
  'dash_start',
  'dash_pivot',
  'jump_up',
  'fall',
  'fast_fall',
  'wall_slide',
  'ledge_hang',
  'dodge',
  'air_dodge',
  'hitstun',
  'tumble',
  'landing_lag',
  'attack',
  'special_windup',
  'special_active',
  'ko',
  'respawn',
] as const;

describe('Phase 3 — 4x4 Reference Atlas, 128x128 Visual Model Alignment & Roster Replacement', () => {
  it('matches the exact 4x4 canonical grid order across roster, manifest v3.1.0, and visual models', () => {
    expect(manifest.version).toBe('3.1.0');
    expect(manifest.source).toBe('/assets/roster-4x4-ref.jpg');
    expect(manifest.atlas).toBe('/assets/roster-4x4-atlas.png');
    expect(manifest.frameWidth).toBe(STANDARD_FRAME_SIZE);
    expect(manifest.frameHeight).toBe(STANDARD_FRAME_SIZE);
    expect(manifest.states).toEqual([...EXPECTED_19_STATES]);

    expect(ROSTER_LIST.map((f) => f.characterId)).toEqual([...EXPECTED_4X4_ORDER]);
    expect(manifest.fighters.map((f) => f.id)).toEqual([...EXPECTED_4X4_ORDER]);
    expect(FIGHTER_VISUAL_MODELS.map((m) => m.id)).toEqual([...EXPECTED_4X4_ORDER]);

    // Legacy replaced fighters are cleanly gone from canonical roster
    expect(ROSTER_LIST.some((f) => f.characterId === 'demonio')).toBe(false);
    expect(ROSTER_LIST.some((f) => f.characterId === 'bruxo')).toBe(false);
    expect(ROSTER_LIST.some((f) => f.characterId === 'arqueiro')).toBe(false);
    expect(getFighterProfile('ladino').special.id).toBe('ladino_crossbow_bolt');
    expect(getFighterProfile('golem').special.id).toBe('golem_magma_slam');
    expect(getFighterProfile('cronomante').special.id).toBe('cronomante_time_rift');
  });

  it('standardizes feetAnchor, weaponPivot, hurtboxRatio, and hitbox sockets with zero drift', () => {
    for (let idx = 0; idx < FIGHTER_VISUAL_MODELS.length; idx++) {
      const model = FIGHTER_VISUAL_MODELS[idx]!;
      const profile = getFighterProfile(model.id);
      const entry = manifest.fighters[idx]!;

      const expectedRow = Math.floor(idx / 4);
      const expectedCol = idx % 4;
      expect(model.gridCell).toEqual({ row: expectedRow, col: expectedCol });
      expect(entry.gridCell).toEqual({ row: expectedRow, col: expectedCol });
      expect(entry.frameWidth).toBe(STANDARD_FRAME_SIZE);
      expect(entry.frameHeight).toBe(STANDARD_FRAME_SIZE);
      expect(entry.stateCount).toBe(19);
      expect(entry.uniquePoseCount).toBe(19);
      expect(entry.sheetWidth).toBe(STANDARD_FRAME_SIZE * 19);
      expect(entry.sheetHeight).toBe(STANDARD_FRAME_SIZE);
      for (const stateName of EXPECTED_19_STATES) {
        expect(entry.states[stateName]).toBeDefined();
      }
      if (model.id !== 'mago' && model.id !== 'druida') {
        expect(entry.multiPoseSheet, `${model.id} should use real 6x4 multi-pose sheet`).toBe(true);
      }

      expect(model.feetAnchor).toEqual(STANDARD_FEET_ANCHOR);
      expect(entry.anchor).toEqual(STANDARD_FEET_ANCHOR);
      expect(model.weaponPivot.x).toBeGreaterThan(0);
      expect(model.weaponPivot.x).toBeLessThan(1);
      expect(model.weaponPivot.y).toBeGreaterThan(0);
      expect(model.weaponPivot.y).toBeLessThan(1);

      // Hurtbox ratio must match fighter physical hurtbox dimensions cleanly
      expect(model.hurtboxRatio.widthRatio * model.frameSize).toBeCloseTo(profile.hurtbox.width, 4);
      expect(model.hurtboxRatio.heightRatio * model.frameSize).toBeCloseTo(profile.hurtbox.height, 4);

      // Hitbox sockets must match attack definition offsets (zero drift between visual model and combat)
      expect(model.hitboxSockets.ground_light.x).toBeCloseTo(profile.attacks.ground_light.hitboxOffset.x, 4);
      expect(model.hitboxSockets.ground_heavy.x).toBeCloseTo(profile.attacks.ground_heavy.hitboxOffset.x, 4);
      expect(model.hitboxSockets.air_light.x).toBeCloseTo(profile.attacks.air_light.hitboxOffset.x, 4);
      expect(model.hitboxSockets.air_heavy.x).toBeCloseTo(profile.attacks.air_heavy.hitboxOffset.x, 4);

      expect(getFighterVisualModel(model.id)).toBe(model);
    }
  });

  it('preserves Samurai competitive frame data and Elfo buff unchanged after visual rework', () => {
    const samurai = getFighterProfile('samurai');
    const assassino = getFighterProfile('assassino');
    const elfo = getFighterProfile('elfo');
    const elfoNegro = getFighterProfile('elfo_negro');

    expect(samurai.attacks.ground_light.startupTicks).toBe(3);
    expect(samurai.attacks.ground_light.activeTicks).toBe(3);
    expect(samurai.attacks.ground_light.recoveryTicks).toBe(5);
    expect(samurai.attacks.air_light.landingLagTicks).toBe(2);
    expect(samurai.attacks.ground_light.attackImpulseX).toBeGreaterThanOrEqual(200);
    expect(samurai.groundSpeed).toBeGreaterThan(assassino.groundSpeed);
    expect(samurai.groundSpeed).toBeGreaterThan(elfo.groundSpeed);
    expect(samurai.groundSpeed).toBeGreaterThan(elfoNegro.groundSpeed);
    expect(samurai.airSpeed).toBeGreaterThan(assassino.airSpeed);

    expect(elfo.groundSpeed).toBeGreaterThanOrEqual(430);
    expect(elfo.jumpVelocity).toBeLessThanOrEqual(-790);
    expect(elfo.special.name).toBe('Disparo Triplo Místico');
    expect(elfo.special.projectile?.count).toBe(3);
  });

  it('maintains deterministic 3v3 FNV-1a replay hash and snapshot round-trip with Ladino and Golem', () => {
    const runMatch = () => {
      const world = new World({
        seed: 0x44556677,
        arenaId: 'forja_vulcanica',
        fighters: [
          { slotId: 0, characterId: 'samurai', team: 'blue', controlType: 'cpu', cpuDifficulty: 'hard' },
          { slotId: 1, characterId: 'elfo', team: 'blue', controlType: 'cpu', cpuDifficulty: 'hard' },
          { slotId: 2, characterId: 'ladino', team: 'blue', controlType: 'cpu', cpuDifficulty: 'hard' },
          { slotId: 3, characterId: 'golem', team: 'red', controlType: 'cpu', cpuDifficulty: 'hard' },
          { slotId: 4, characterId: 'valkyrie', team: 'red', controlType: 'cpu', cpuDifficulty: 'hard' },
          { slotId: 5, characterId: 'paladino', team: 'red', controlType: 'cpu', cpuDifficulty: 'hard' },
        ],
        stocks: 3,
      });
      const cpu = new CpuController();

      for (let t = 0; t < 180; t++) {
        const inputs = world.players.map((p) =>
          t === 15 && p.characterId === 'ladino'
            ? { ...createEmptyInputFrame(), specialPressed: true }
            : cpu.computeInputFrame(world, p.id, 'hard')
        );
        stepWorldTick(world, inputs);
        world.drainEvents();
      }
      return { hash: world.getStateHash(), snap: captureWorldSnapshot(world, []) };
    };

    const runA = runMatch();
    const runB = runMatch();
    expect(runA.hash).toBe(runB.hash);
    expect(runA.snap.players).toHaveLength(6);

    const peerWorld = new World({
      seed: 0x44556677,
      arenaId: 'forja_vulcanica',
      fighters: [
        { slotId: 0, characterId: 'samurai', team: 'blue', controlType: 'human', humanSlot: 1 },
        { slotId: 1, characterId: 'elfo', team: 'blue', controlType: 'cpu', cpuDifficulty: 'medium' },
        { slotId: 2, characterId: 'ladino', team: 'blue', controlType: 'cpu', cpuDifficulty: 'medium' },
        { slotId: 3, characterId: 'golem', team: 'red', controlType: 'cpu', cpuDifficulty: 'medium' },
        { slotId: 4, characterId: 'valkyrie', team: 'red', controlType: 'cpu', cpuDifficulty: 'medium' },
        { slotId: 5, characterId: 'paladino', team: 'red', controlType: 'cpu', cpuDifficulty: 'medium' },
      ],
      stocks: 3,
    });
    applyWorldSnapshot(peerWorld, runA.snap);
    expect(peerWorld.tick).toBe(180);
    expect(peerWorld.players[2]!.characterId).toBe('ladino');
    expect(peerWorld.players[3]!.characterId).toBe('golem');
  });
});
