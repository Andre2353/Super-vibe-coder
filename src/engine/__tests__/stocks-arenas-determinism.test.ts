import { describe, expect, it } from 'vitest';
import { BASTILHA_FLUTUANTE, PONTE_DO_ABISMO } from '../../data/arenas';
import { RESPAWN_INVULNERABILITY_TICKS } from '../combat/CombatSystem';
import { stepWorldTick } from '../core/GameState';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import { Camera } from '../rendering/Camera';
import type { PlayerInputFrame } from '../types';

describe('Stocks, Respawn, Arenas, Camera & Determinism (19.5, 19.6, 19.7)', () => {
  it('handles Blast Zone KO, stock removal, 0% damage reset, and 120-tick respawn invulnerability', () => {
    const world = new World({ arenaId: 'bastilha_flutuante', stocks: 3 });
    const p2 = world.players[1];
    p2.combat.damage = 148;
    p2.physics.position.x = world.arena.blastZones.right + 25;

    stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);

    expect(p2.combat.stocks).toBe(2);
    expect(p2.combat.damage).toBe(0);
    expect(p2.combat.invulnerabilityTicks).toBe(RESPAWN_INVULNERABILITY_TICKS);
    expect(RESPAWN_INVULNERABILITY_TICKS).toBe(120);
    expect(p2.combat.respawnPlatformTicks).toBeGreaterThan(0);
    expect(world.phase).toBe('fighting');
  });

  it('declares winner on final stock KO and deterministic DRAW on simultaneous final KO', () => {
    // 1. P1 victory when P2 loses final stock
    const winWorld = new World({ arenaId: 'ponte_do_abismo', stocks: 1 });
    winWorld.players[1].physics.position.y = winWorld.arena.blastZones.bottom + 30;
    stepWorldTick(winWorld, [createEmptyInputFrame(), createEmptyInputFrame()]);

    expect(winWorld.phase).toBe('finished');
    expect(winWorld.outcome).toBe('p1_win');
    expect(winWorld.winnerId).toBe(1);

    // 2. Simultaneous final-stock KO -> DRAW
    const drawWorld = new World({ arenaId: 'ponte_do_abismo', stocks: 1 });
    drawWorld.players[0].physics.position.x = drawWorld.arena.blastZones.left - 20;
    drawWorld.players[1].physics.position.x = drawWorld.arena.blastZones.right + 20;
    stepWorldTick(drawWorld, [createEmptyInputFrame(), createEmptyInputFrame()]);

    expect(drawWorld.phase).toBe('finished');
    expect(drawWorld.outcome).toBe('draw');
    expect(drawWorld.winnerId).toBeNull();
  });

  it('validates Bastilha Flutuante and Ponte do Abismo platform layouts & Camera isolation', () => {
    // Bastilha Flutuante: 1 solid + 3 semisolid
    expect(BASTILHA_FLUTUANTE.platforms.length).toBe(4);
    expect(BASTILHA_FLUTUANTE.platforms.filter((p) => p.kind === 'solid').length).toBe(1);
    expect(BASTILHA_FLUTUANTE.platforms.filter((p) => p.kind === 'semisolid').length).toBe(3);

    // Ponte do Abismo: 1 flat solid bridge + 0 auxiliary platforms
    expect(PONTE_DO_ABISMO.platforms.length).toBe(1);
    expect(PONTE_DO_ABISMO.platforms[0]!.kind).toBe('solid');

    // Camera transforms coordinates without mutating world positions
    const camera = new Camera();
    camera.resetToArena(BASTILHA_FLUTUANTE);
    const p1Pos = { x: 480, y: 560 };
    const p2Pos = { x: 1120, y: 420 };
    camera.updateFraming([p1Pos, p2Pos], BASTILHA_FLUTUANTE);

    expect(p1Pos).toEqual({ x: 480, y: 560 });
    const screenPt = camera.worldToScreen(p1Pos);
    const roundTrip = camera.screenToWorld(screenPt);
    expect(roundTrip.x).toBeCloseTo(p1Pos.x, 4);
    expect(roundTrip.y).toBeCloseTo(p1Pos.y, 4);
  });

  it('produces bit-identical simulation state across two 300-tick runs with identical seed & inputs (19.7)', () => {
    const buildScriptedInputs = (tick: number): [PlayerInputFrame, PlayerInputFrame] => {
      const p1 = createEmptyInputFrame();
      const p2 = createEmptyInputFrame();

      // P1 approaches, jumps, attacks, dodges in deterministic choreography
      if (tick >= 5 && tick < 55) p1.right = true;
      if (tick === 18 || tick === 34) {
        p1.up = true;
        p1.jumpPressed = true;
      }
      if (tick === 42 || tick === 95 || tick === 160) p1.quickAttackPressed = true;
      if (tick === 120 || tick === 210) p1.heavyAttackPressed = true;
      if (tick === 75) p1.dodgePressed = true;
      if (tick >= 140 && tick < 190) p1.left = true;

      // P2 approaches from right, jumps, counters, DI steers
      if (tick >= 8 && tick < 60) p2.left = true;
      if (tick === 24) {
        p2.up = true;
        p2.jumpPressed = true;
      }
      if (tick === 44 || tick === 122) p2.heavyAttackPressed = true;
      if (tick === 88) p2.quickAttackPressed = true;
      if (tick === 155) p2.dodgePressed = true;
      if (tick >= 123 && tick < 145) {
        p2.left = true;
        p2.up = true;
      }

      return [p1, p2];
    };

    const runSimulation = () => {
      const world = new World({
        seed: 0xdecafbad,
        arenaId: 'bastilha_flutuante',
        p1CharacterId: 'elfo',
        p2CharacterId: 'barbaro',
        stocks: 3,
      });

      for (let t = 0; t < 300; t++) {
        stepWorldTick(world, buildScriptedInputs(t));
        world.drainEvents();
      }

      return {
        tick: world.tick,
        rngState: world.rng.getState(),
        hitstop: world.hitstopTicksRemaining,
        phase: world.phase,
        players: world.players.map((p) => ({
          position: p.physics.position,
          velocity: p.physics.velocity,
          grounded: p.physics.grounded,
          facing: p.physics.facing,
          jumpsRemaining: p.physics.jumpsRemaining,
          damage: p.combat.damage,
          stocks: p.combat.stocks,
          hitstunTicks: p.combat.hitstunTicks,
          invulnerabilityTicks: p.combat.invulnerabilityTicks,
          dodgeCooldownTicks: p.combat.dodgeCooldownTicks,
          currentAction: p.currentAction,
        })),
      };
    };

    const runA = runSimulation();
    const runB = runSimulation();

    expect(runA).toEqual(runB);
    expect(runA.tick).toBe(300);
  });
});
