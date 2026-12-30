import { describe, expect, it } from 'vitest';
import {
  FIGHTER_ALT_SKINS,
  resolveFighterSkin,
  SAMURAI_FINAL_BOSS_SKIN,
} from '../../data/fighters/skins';
import { ROSTER_LIST } from '../../data/roster';
import { AudioEngine } from '../audio/AudioEngine';
import { World } from '../core/World';
import { Camera } from '../rendering/Camera';

describe('Phase 6A — Alternate Skins, Samurai Boss Aura, New Audio Cues & Last-Stock Camera', () => {
  it('defines alternate skins for all 16 fighters and resolves Samurai Final Boss & mirror skins cleanly', () => {
    expect(ROSTER_LIST).toHaveLength(16);
    for (const fighter of ROSTER_LIST) {
      const skin = FIGHTER_ALT_SKINS[fighter.characterId];
      expect(skin, `Missing alternate skin for ${fighter.characterId}`).toBeDefined();
      expect(skin!.rimColor).toMatch(/^#/);
      expect(skin!.auraColor).toMatch(/^#/);
    }

    const world = new World({
      arenaId: 'bastilha_flutuante',
      fighters: [
        { slotId: 0, characterId: 'samurai', team: 'blue', controlType: 'cpu', cpuDifficulty: 'hard' },
        { slotId: 1, characterId: 'elfo', team: 'red', controlType: 'human', humanSlot: 1 },
      ],
    });
    const [samuraiBoss, elfo] = world.players;

    expect(resolveFighterSkin(samuraiBoss, false)).toBe(SAMURAI_FINAL_BOSS_SKIN);
    expect(resolveFighterSkin(samuraiBoss, false)?.isBossVariant).toBe(true);
    expect(resolveFighterSkin(elfo, false)).toBeNull();
    expect(resolveFighterSkin(elfo, true)).toBe(FIGHTER_ALT_SKINS.elfo);
  });

  it('applies subtle last-stock zoom bias in Camera.updateFraming while respecting arena limits', () => {
    const world = new World({ arenaId: 'bastilha_flutuante' });
    const camNormal = new Camera();
    const camDrama = new Camera();
    camNormal.resetToArena(world.arena);
    camDrama.resetToArena(world.arena);

    const targets = [
      { x: 360, y: 580 },
      { x: 1240, y: 580 },
    ];
    for (let i = 0; i < 15; i++) {
      camNormal.updateFraming(targets, world.arena, false);
      camDrama.updateFraming(targets, world.arena, true);
    }

    const maxZoom = world.arena.cameraZoomLimits?.max ?? 1.16;
    expect(camDrama.zoom).toBeGreaterThan(camNormal.zoom);
    expect(camDrama.zoom).toBeLessThanOrEqual(maxZoom);
  });

  it('handles ledge_trump, hazard_warning, powerup_pickup, and duckMasterBrief safely headless', () => {
    const audio = new AudioEngine();
    expect(() => {
      audio.play('ledge_trump');
      audio.play('hazard_warning');
      audio.play('powerup_pickup');
      audio.duckMasterBrief(0.25);
    }).not.toThrow();
    audio.destroy();
  });
});
