import { describe, expect, it } from 'vitest';
import { ARENAS } from '../../data/arenas';
import { CpuController } from '../ai/CpuController';
import { stepWorldTick } from '../core/GameState';
import { buildPresetFighterConfigs } from '../core/TeamConfig';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';

describe('Stage 1 (Team Battles) — 3v3 (6 Fighters), Friendly Fire, Team Victory, AI & Determinism', () => {
  it('spawns 6 fighters (3 Blue vs 3 Red) with staggered non-overlapping spawns across all 4 arenas', () => {
    for (const arena of ARENAS) {
      const world = new World({
        arenaId: arena.id,
        fighters: buildPresetFighterConfigs('3v3'),
        stocks: 3,
      });

      expect(world.fighters).toHaveLength(6);
      expect(world.fighters.filter((f) => f.team === 'blue')).toHaveLength(3);
      expect(world.fighters.filter((f) => f.team === 'red')).toHaveLength(3);

      // Every fighter spawns at a distinct position
      const coordKeys = new Set(
        world.fighters.map((f) => `${f.physics.position.x},${f.physics.position.y}`)
      );
      expect(coordKeys.size).toBe(6);
    }
  });

  it('enforces friendlyFire OFF vs ON for both melee attacks and ranged projectiles', () => {
    const runMeleeTest = (friendlyFire: boolean) => {
      const world = new World({
        arenaId: 'ponte_do_abismo',
        friendlyFire,
        fighters: [
          { slotId: 0, characterId: 'barbaro', team: 'blue', controlType: 'human', humanSlot: 1 },
          { slotId: 1, characterId: 'elfo', team: 'blue', controlType: 'cpu', cpuDifficulty: 'easy' },
          { slotId: 2, characterId: 'ogro', team: 'red', controlType: 'cpu', cpuDifficulty: 'easy' },
        ],
      });
      // Place Blue ally right in front of Blue attacker
      world.players[0]!.physics.position = { x: 700, y: 630 };
      world.players[0]!.physics.facing = 1;
      world.players[1]!.physics.position = { x: 740, y: 630 };
      world.players[2]!.physics.position = { x: 1100, y: 630 };

      const p1Attack = { ...createEmptyInputFrame(), quickAttackPressed: true };
      stepWorldTick(world, [p1Attack, createEmptyInputFrame(), createEmptyInputFrame()]);
      for (let t = 0; t < 12; t++) {
        stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame(), createEmptyInputFrame()]);
      }
      return world.players[1]!.combat.damage;
    };

    expect(runMeleeTest(false)).toBe(0);
    expect(runMeleeTest(true)).toBeGreaterThan(0);

    // Projectile friendlyFire check
    const runProjTest = (friendlyFire: boolean) => {
      const world = new World({
        arenaId: 'ponte_do_abismo',
        friendlyFire,
        fighters: [
          { slotId: 0, characterId: 'elfo', team: 'blue', controlType: 'human', humanSlot: 1 },
          { slotId: 1, characterId: 'mago', team: 'blue', controlType: 'cpu', cpuDifficulty: 'easy' },
          { slotId: 2, characterId: 'ogro', team: 'red', controlType: 'cpu', cpuDifficulty: 'easy' },
        ],
      });
      world.players[0]!.physics.position = { x: 600, y: 630 };
      world.players[0]!.physics.facing = 1;
      world.players[1]!.physics.position = { x: 700, y: 630 };
      world.players[2]!.physics.position = { x: 1150, y: 630 };

      const p1Special = { ...createEmptyInputFrame(), specialPressed: true };
      stepWorldTick(world, [p1Special, createEmptyInputFrame(), createEmptyInputFrame()]);
      for (let t = 0; t < 25; t++) {
        stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame(), createEmptyInputFrame()]);
      }
      return world.players[1]!.combat.damage;
    };

    expect(runProjTest(false)).toBe(0);
    expect(runProjTest(true)).toBeGreaterThan(0);
  });

  it('ends a 3v3 match ONLY when all fighters of one team reach 0 stocks', () => {
    const world = new World({
      arenaId: 'bastilha_flutuante',
      fighters: buildPresetFighterConfigs('3v3'),
      stocks: 1,
    });
    const empty6 = Array.from({ length: 6 }, () => createEmptyInputFrame());

    // Eliminate first 2 Red fighters (slots 3 and 4) -> match MUST continue
    world.players[3]!.physics.position.x = world.arena.blastZones.right + 40;
    world.players[4]!.physics.position.x = world.arena.blastZones.right + 40;
    stepWorldTick(world, empty6);

    expect(world.players[3]!.eliminated).toBe(true);
    expect(world.players[4]!.eliminated).toBe(true);
    expect(world.phase).toBe('fighting');

    // Eliminate final Red fighter (slot 5) -> Blue Team wins!
    world.players[5]!.physics.position.x = world.arena.blastZones.right + 40;
    stepWorldTick(world, empty6);

    expect(world.players[5]!.eliminated).toBe(true);
    expect(world.phase).toBe('finished');
    expect(world.outcome).toBe('blue_win');
    expect(world.winnerTeam).toBe('blue');
  });

  it('targets only living enemies in multi-target CpuController and runs 3v3 deterministically', () => {
    const run3v3 = () => {
      const world = new World({
        seed: 0x336699aa,
        arenaId: 'forja_vulcanica',
        fighters: buildPresetFighterConfigs('3v3', 'elfo', 'barbaro', 'medium'),
        friendlyFire: false,
        stocks: 3,
      });
      const cpu = new CpuController();

      // Verify CPU target selection ignores allies
      const blueCpu = world.players[1]!;
      const chosenTarget = cpu.selectTargetEnemy(world, blueCpu);
      expect(chosenTarget?.team).toBe('red');

      for (let t = 0; t < 240; t++) {
        const inputs = world.players.map((p, idx) => {
          if (idx === 0) {
            const f = createEmptyInputFrame();
            if (t >= 10 && t < 50) f.right = true;
            if (t === 20 || t === 110) f.specialPressed = true;
            return f;
          }
          return cpu.computeInputFrame(world, p.id, 'medium');
        });
        stepWorldTick(world, inputs);
        world.drainEvents();
      }

      return {
        tick: world.tick,
        rng: world.rng.getState(),
        projCount: world.projectiles.length,
        players: world.players.map((p) => ({
          id: p.id,
          x: p.physics.position.x,
          y: p.physics.position.y,
          dmg: p.combat.damage,
          stocks: p.combat.stocks,
          eliminated: p.eliminated,
        })),
      };
    };

    const runA = run3v3();
    const runB = run3v3();

    expect(runA).toEqual(runB);
    expect(runA.tick).toBe(240);
  });
});
