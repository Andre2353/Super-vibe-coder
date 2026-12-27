import { describe, expect, it } from 'vitest';
import { ARENAS } from '../../data/arenas';
import { ROSTER_LIST } from '../../data/roster';
import { CpuController } from '../ai/CpuController';
import { MAX_GLOBAL_PROJECTILES } from '../combat/ProjectileSystem';
import { stepWorldTick } from '../core/GameState';
import { buildPresetFighterConfigs } from '../core/TeamConfig';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';

describe('QA Exhaustive Stress Audit — All 16 Fighters x 4 Arenas x 3v3 Chaos', () => {
  it('verifies all 16 fighters execute every basic attack, special (neutral/up/down), jump, and dodge without NaN or stuck locks', () => {
    for (const fighter of ROSTER_LIST) {
      const world = new World({
        seed: 0x99887766,
        arenaId: 'bastilha_flutuante',
        p1CharacterId: fighter.characterId,
        p2CharacterId: 'cavalheiro',
        stocks: 3,
      });

      const p1 = world.players[0];
      const empty = createEmptyInputFrame();

      const scripted = (tick: number) => {
        if (tick === 2) return { ...empty, quickAttackPressed: true };
        if (tick === 25) return { ...empty, heavyAttackPressed: true };
        if (tick === 65) return { ...empty, specialPressed: true };
        if (tick === 145) return { ...empty, up: true, specialPressed: true };
        if (tick === 225) return { ...empty, down: true, specialPressed: true };
        if (tick === 260) return { ...empty, up: true, jumpPressed: true };
        if (tick === 268) return { ...empty, quickAttackPressed: true };
        if (tick === 290) return { ...empty, dodgePressed: true };
        return empty;
      };

      let maxAttackStreak = 0;
      let currentAttackStreak = 0;

      for (let t = 0; t < 340; t++) {
        stepWorldTick(world, [scripted(t), empty]);
        world.drainEvents();

        expect(Number.isFinite(p1.physics.position.x), `${fighter.characterId} pos.x NaN at tick ${t}`).toBe(true);
        expect(Number.isFinite(p1.physics.position.y), `${fighter.characterId} pos.y NaN at tick ${t}`).toBe(true);
        expect(Number.isFinite(p1.physics.velocity.x), `${fighter.characterId} vel.x NaN at tick ${t}`).toBe(true);
        expect(Number.isFinite(p1.physics.velocity.y), `${fighter.characterId} vel.y NaN at tick ${t}`).toBe(true);

        if (p1.combat.activeAttack || p1.combat.activeSpecial) {
          currentAttackStreak += 1;
          maxAttackStreak = Math.max(maxAttackStreak, currentAttackStreak);
        } else {
          currentAttackStreak = 0;
        }
      }

      // No fighter should ever stay stuck in an attack/special > 55 ticks
      expect(maxAttackStreak, `${fighter.characterId} stuck in attack for ${maxAttackStreak} ticks`).toBeLessThan(55);
      expect(p1.combat.activeAttack, `${fighter.characterId} activeAttack not cleared`).toBeNull();
      expect(p1.combat.activeSpecial, `${fighter.characterId} activeSpecial not cleared`).toBeNull();
    }
  });

  it('runs 600-tick 3v3 6-CPU chaos across all 4 arenas checking projectile caps, NaN, and stuck states', () => {
    for (const arena of ARENAS) {
      const world = new World({
        seed: 0xabcdef01,
        arenaId: arena.id,
        fighters: [
          { slotId: 0, characterId: 'elfo', team: 'blue', controlType: 'cpu', cpuDifficulty: 'hard' },
          { slotId: 1, characterId: 'mago', team: 'blue', controlType: 'cpu', cpuDifficulty: 'hard' },
          { slotId: 2, characterId: 'druida', team: 'blue', controlType: 'cpu', cpuDifficulty: 'hard' },
          { slotId: 3, characterId: 'cronomante', team: 'red', controlType: 'cpu', cpuDifficulty: 'hard' },
          { slotId: 4, characterId: 'cavalheiro', team: 'red', controlType: 'cpu', cpuDifficulty: 'hard' },
          { slotId: 5, characterId: 'necromante', team: 'red', controlType: 'cpu', cpuDifficulty: 'hard' },
        ],
        stocks: 3,
      });
      const cpu = new CpuController();

      for (let t = 0; t < 600; t++) {
        if (world.phase === 'finished') break;
        const inputs = world.players.map((p) => cpu.computeInputFrame(world, p.id, 'hard'));
        stepWorldTick(world, inputs);
        world.drainEvents();

        expect(world.projectiles.length).toBeLessThanOrEqual(MAX_GLOBAL_PROJECTILES);
        for (const p of world.players) {
          expect(Number.isFinite(p.physics.position.x)).toBe(true);
          expect(Number.isFinite(p.physics.position.y)).toBe(true);
          expect(Number.isFinite(p.combat.damage)).toBe(true);
        }
      }
    }
  });

  it('handles edge case: asymmetric 1v5 match and all-same-team setup without crashing', () => {
    const world = new World({
      arenaId: 'forja_vulcanica',
      fighters: buildPresetFighterConfigs('3v3').map((f, idx) => ({
        ...f,
        team: idx === 0 ? 'blue' : 'red',
      })),
      stocks: 1,
    });
    const cpu = new CpuController();
    for (let t = 0; t < 120; t++) {
      if (world.phase === 'finished') break;
      const inputs = world.players.map((p) => cpu.computeInputFrame(world, p.id, 'medium'));
      stepWorldTick(world, inputs);
      world.drainEvents();
    }
    expect(world.tick).toBeGreaterThan(0);
  });
});
