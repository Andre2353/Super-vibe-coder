import { describe, expect, it } from 'vitest';
import {
  ARENAS,
  FORJA_VULCANICA,
  SANTUARIO_DAS_RUINAS,
} from '../../data/arenas';
import { getFighterProfile, ROSTER_LIST } from '../../data/roster';
import manifestJson from '../../data/sprites-manifest.json';
import type { SpritesManifest } from '../../types/manifest';
import { CpuController } from '../ai/CpuController';
import {
  REFLECT_SPEED_MULTIPLIER,
  segmentIntersectsAABB,
} from '../combat/ProjectileSystem';
import { stepWorldTick } from '../core/GameState';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import type { PlayerInputFrame } from '../types';

const manifest = manifestJson as SpritesManifest;

describe('Stage 1 — 4 Maps, Ranged Projectiles, 16-Fighter Roster & CPU AI', () => {
  it('defines all 4 playable arenas with distinct tactical platform layouts', () => {
    expect(ARENAS.map((a) => a.id)).toEqual([
      'bastilha_flutuante',
      'ponte_do_abismo',
      'santuario_das_ruinas',
      'forja_vulcanica',
      'catedral_do_eclipse',
      'relicario_das_mares',
    ]);

    // Santuário das Ruínas: 1 solid base + 2 elevated lateral semisolids
    expect(SANTUARIO_DAS_RUINAS.platforms.filter((p) => p.kind === 'solid')).toHaveLength(1);
    expect(SANTUARIO_DAS_RUINAS.platforms.filter((p) => p.kind === 'semisolid')).toHaveLength(2);

    // Forja Vulcânica: 1 wide solid + 2 low symmetric + 1 high narrow center
    expect(FORJA_VULCANICA.platforms.filter((p) => p.kind === 'solid')).toHaveLength(1);
    expect(FORJA_VULCANICA.platforms.filter((p) => p.kind === 'semisolid')).toHaveLength(3);
  });

  it('prevents fast projectile tunneling via swept segment vs hurtbox collision', () => {
    expect(
      segmentIntersectsAABB(
        { x: 100, y: 500 },
        { x: 400, y: 500 },
        { x: 240, y: 470, width: 44, height: 74 }
      )
    ).toBe(true);

    const world = new World({
      arenaId: 'ponte_do_abismo',
      p1CharacterId: 'ladino',
      p2CharacterId: 'barbaro',
    });
    const p2 = world.players[1];
    p2.physics.position.x = 800;
    p2.physics.position.y = 630;

    // Inject an ultra-fast projectile that crosses p2's hurtbox in a single tick
    world.projectiles.push({
      id: world.allocateProjectileId(),
      ownerId: 1,
      ownerTeam: 'blue',
      archetype: 'linear',
      shape: 'bolt',
      position: { x: 740, y: 590 },
      previousPosition: { x: 740, y: 590 },
      velocity: { x: 7200, y: 0 }, // 120 px/tick -> jumps completely past 52px hurtbox
      width: 16,
      height: 10,
      damage: 11,
      baseKB: 260,
      kbScaling: 3.2,
      launchAngle: 35,
      hitstopTicks: 3,
      gravity: 0,
      turnRate: 0,
      lifeTicks: 30,
      maxLifeTicks: 30,
      clashable: false,
      pierce: false,
      tickInterval: 18,
      zoneTickCounter: 0,
      reflected: false,
      color: '#b24cff',
      coreColor: '#ffffff',
      hitTargets: [],
      active: true,
    });

    stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);

    expect(p2.combat.damage).toBe(11);
    expect(p2.combat.hitstunTicks).toBeGreaterThan(0);
  });

  it('applies directional Aim Tilt (±22°) when firing specials while holding Up or Down', () => {
    const fireWithTilt = (holdUp: boolean, holdDown: boolean) => {
      const world = new World({
        arenaId: 'ponte_do_abismo',
        p1CharacterId: 'ladino',
        p2CharacterId: 'ogro',
      });
      const trigger: PlayerInputFrame = {
        ...createEmptyInputFrame(),
        up: holdUp,
        down: holdDown,
        specialPressed: true,
      };
      stepWorldTick(world, [trigger, createEmptyInputFrame()]);
      for (let t = 0; t < 12 && world.projectiles.length === 0; t++) {
        stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
      }
      return world.projectiles[0]!;
    };

    const upProj = fireWithTilt(true, false);
    const downProj = fireWithTilt(false, true);

    expect(upProj).toBeDefined();
    expect(downProj).toBeDefined();
    // Upward tilt -> negative vy; downward tilt -> positive vy
    expect(upProj.velocity.y).toBeLessThan(-200);
    expect(downProj.velocity.y).toBeGreaterThan(200);
  });

  it('reflects enemy projectiles with Cavalheiro shield dash (owner flip + 1.25x speed)', () => {
    const world = new World({
      arenaId: 'ponte_do_abismo',
      p1CharacterId: 'mago',
      p2CharacterId: 'cavalheiro',
    });
    const p2 = world.players[1];
    p2.physics.position.x = 760;
    p2.physics.position.y = 630;
    p2.physics.facing = -1;

    // Activate Cavalheiro shield dash
    const p2Special: PlayerInputFrame = {
      ...createEmptyInputFrame(),
      specialPressed: true,
    };
    stepWorldTick(world, [createEmptyInputFrame(), p2Special]);
    expect(p2.combat.reflectActiveTicks).toBeGreaterThan(0);

    // Spawn enemy projectile approaching Cavalheiro from left
    const initialVx = 400;
    world.projectiles.push({
      id: world.allocateProjectileId(),
      ownerId: 1,
      ownerTeam: 'blue',
      archetype: 'linear',
      shape: 'orb',
      position: { x: p2.physics.position.x - 16, y: p2.physics.position.y - 40 },
      previousPosition: { x: p2.physics.position.x - 30, y: p2.physics.position.y - 40 },
      velocity: { x: initialVx, y: 0 },
      width: 22,
      height: 22,
      damage: 11,
      baseKB: 260,
      kbScaling: 3.2,
      launchAngle: 40,
      hitstopTicks: 3,
      gravity: 0,
      turnRate: 0,
      lifeTicks: 60,
      maxLifeTicks: 60,
      clashable: true,
      pierce: false,
      tickInterval: 18,
      zoneTickCounter: 0,
      reflected: false,
      color: '#5f8dff',
      coreColor: '#ffffff',
      hitTargets: [],
      active: true,
    });

    stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);

    const proj = world.projectiles[0]!;
    expect(proj.ownerId).toBe(2);
    expect(proj.reflected).toBe(true);
    expect(proj.velocity.x).toBeCloseTo(-initialVx * REFLECT_SPEED_MULTIPLIER, 2);
    expect(world.pendingEvents.some((e) => e.type === 'projectile_reflected')).toBe(true);
  });

  it('registers all 16 fighters in canonical manifest order with distinct specials', () => {
    expect(ROSTER_LIST).toHaveLength(16);
    expect(ROSTER_LIST.map((f) => f.characterId)).toEqual(
      manifest.fighters.map((m) => m.id)
    );

    const specialIds = new Set(ROSTER_LIST.map((f) => f.special.id));
    expect(specialIds.size).toBe(16);

    for (const fighter of ROSTER_LIST) {
      expect(getFighterProfile(fighter.characterId).displayName).toBe(fighter.displayName);
      expect(fighter.weight).toBeGreaterThan(0.5);
      expect(fighter.special.cooldownTicks).toBeGreaterThan(0);
    }
  });

  it('executes mandatory CPU Edge Recovery when off-stage and preserves determinism', () => {
    const runCpuMatch = () => {
      const world = new World({
        seed: 0x1234abcd,
        arenaId: 'santuario_das_ruinas',
        p1CharacterId: 'elfo',
        p2CharacterId: 'cronomante',
      });
      const cpu = new CpuController();

      // Place P2 off the right ledge and falling
      const p2 = world.players[1];
      p2.physics.position.x = 1280;
      p2.physics.position.y = 700;
      p2.physics.velocity.y = 220;
      p2.physics.grounded = false;
      p2.physics.jumpsRemaining = 2;

      let steeredLeft = false;
      let jumped = false;

      for (let t = 0; t < 180; t++) {
        const p1In = createEmptyInputFrame();
        if (t === 10) p1In.specialPressed = true;
        const p2In = cpu.computeInputFrame(world, 2, 'hard');
        if (t < 30 && p2In.left) steeredLeft = true;
        if (t < 30 && p2In.jumpPressed) jumped = true;
        stepWorldTick(world, [p1In, p2In]);
        world.drainEvents();
      }

      return {
        steeredLeft,
        jumped,
        p2Stocks: world.players[1].combat.stocks,
        p2Pos: { ...world.players[1].physics.position },
        p1Pos: { ...world.players[0].physics.position },
        rng: world.rng.getState(),
      };
    };

    const runA = runCpuMatch();
    const runB = runCpuMatch();

    expect(runA.steeredLeft).toBe(true);
    expect(runA.jumped).toBe(true);
    expect(runA.p2Stocks).toBe(3); // Successfully recovered without losing a stock
    expect(runA).toEqual(runB); // 100% bit-identical determinism with CPU + projectiles
  });
});
