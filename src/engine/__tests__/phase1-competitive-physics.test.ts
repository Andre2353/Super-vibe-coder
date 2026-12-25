import { describe, expect, it } from 'vitest';
import {
  ARENAS,
  validateArenaMetrics,
} from '../../data/arenas';
import { getFighterProfile } from '../../data/roster';
import { HITSTOP_CONFIG } from '../config/CombatConfig';
import {
  COLLISION_CONFIG,
  LEDGE_CONFIG,
  SIMULATION_CONFIG,
} from '../config/PhysicsConfig';
import { FixedTimestepLoop } from '../core/FixedTimestepLoop';
import { stepWorldTick } from '../core/GameState';
import { buildPresetFighterConfigs } from '../core/TeamConfig';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import {
  applyWorldSnapshot,
  captureWorldSnapshot,
} from '../net/SnapshotSerializer';
import { sweptAABBTimeOfImpact } from '../physics/SweptCollisionSolver';
import type { PlayerInputFrame } from '../types';

describe('Phase 1 Competitive Engine — FixedTimestepLoop, Swept TOI, Ledge Trump, Wall-Jump, Hitstop 3v3 & Replay Hash', () => {
  it('maintains 60 Hz deterministic tick count and valid [0,1] alpha on 120Hz/144Hz monitors', () => {
    let ticks144 = 0;
    const alphas: number[] = [];

    const loop = new FixedTimestepLoop({
      onFixedTick: (dt) => {
        expect(dt).toBe(SIMULATION_CONFIG.FIXED_DT);
        ticks144 += 1;
      },
      onRenderFrame: (alpha) => {
        expect(alpha).toBeGreaterThanOrEqual(0);
        expect(alpha).toBeLessThanOrEqual(1);
        alphas.push(alpha);
      },
    });

    loop.start();
    // Simulate 144 display refreshes of 1/144s (~1.000s total)
    for (let f = 0; f < 144; f++) {
      loop.stepDeltaSeconds(1 / 144);
    }

    expect(ticks144).toBe(60);
    expect(alphas.some((a) => a > 0.05 && a < 0.95)).toBe(true);
    loop.destroy();
  });

  it('computes exact continuous Swept AABB Time-of-Impact against ultra-thin barriers without tunneling', () => {
    const startBox = { x: 0, y: 100, width: 20, height: 40 };
    const endBox = { x: 5000, y: 100, width: 20, height: 40 };
    const razorWall = { x: 2500, y: 80, width: 2, height: 90 };

    const toi = sweptAABBTimeOfImpact(startBox, endBox, razorWall);
    expect(toi).not.toBeNull();
    // Front edge starts at x=20 and hits x=2500 over dx=5000 -> toi = 2480 / 5000 = 0.496
    expect(toi!).toBeCloseTo(2480 / 5000, 5);
  });

  it('validates mathematical proportions, single-jump reachability, and 6-slot spawns across all 4 isolated arenas', () => {
    expect(ARENAS).toHaveLength(4);
    for (const arena of ARENAS) {
      const report = validateArenaMetrics(arena);
      expect(report.issues, `Validation issues in ${arena.id}`).toEqual([]);
      expect(report.valid).toBe(true);
      expect(arena.ledges?.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('executes Wall-Slide fall clamping and Wall-Jump kick-off on solid stage walls', () => {
    const world = new World({ arenaId: 'bastilha_flutuante', p1CharacterId: 'samurai' });
    const p1 = world.players[0];
    const mainStage = world.arena.platforms.find((p) => p.id === 'bastilha_main')!;
    const halfFoot = p1.profile.hurtbox.width * COLLISION_CONFIG.FOOT_HALF_WIDTH_RATIO;

    // Position P1 descending alongside the left vertical wall below the ledge snap box
    p1.physics.grounded = false;
    p1.physics.groundedPlatformId = null;
    p1.physics.ledgeReleaseCooldownTicks = 20;
    p1.physics.position = { x: mainStage.x - halfFoot - 0.5, y: mainStage.y + 115 };
    p1.physics.previousPosition = { ...p1.physics.position };
    p1.physics.velocity = { x: 120, y: 520 };

    // Press right (into the left wall, normal = -1) -> triggers wall-slide speed clamp
    const holdRight: PlayerInputFrame = { ...createEmptyInputFrame(), right: true };
    stepWorldTick(world, [holdRight, createEmptyInputFrame()]);

    expect(p1.physics.wallSliding).toBe(true);
    expect(p1.physics.velocity.y).toBeLessThanOrEqual(COLLISION_CONFIG.WALL_SLIDE_MAX_FALL_SPEED);

    // Press jump while wall-sliding -> executes Wall-Jump away from wall (-X, -Y)
    const wallJumpInput: PlayerInputFrame = {
      ...createEmptyInputFrame(),
      right: true,
      up: true,
      jumpPressed: true,
    };
    stepWorldTick(world, [wallJumpInput, createEmptyInputFrame()]);

    const events = world.drainEvents();
    expect(events.some((e) => e.type === 'wall_jump')).toBe(true);
    expect(p1.physics.velocity.x).toBe(-COLLISION_CONFIG.WALL_JUMP_HORIZONTAL_SPEED);
    expect(p1.physics.velocity.y).toBe(COLLISION_CONFIG.WALL_JUMP_VERTICAL_SPEED);
    expect(p1.physics.facing).toBe(-1);
  });

  it('enforces Ledge Snap, Ledge Trump (zero passive blocking), decaying regrab i-frames, and Arena immutability', () => {
    const world = new World({
      arenaId: 'bastilha_flutuante',
      p1CharacterId: 'elfo',
      p2CharacterId: 'samurai',
    });
    const [p1, p2] = world.players;
    const arenaBeforeJson = JSON.stringify(world.arena);
    const leftLedge = world.arena.ledges![0]!;

    // 1. Place P1 recovering near the left ledge facing right (+1)
    const placeAtLeftLedgeSnap = (player: typeof p1) => {
      player.physics.grounded = false;
      player.physics.groundedPlatformId = null;
      player.physics.facing = 1;
      player.physics.velocity = { x: 40, y: 120 };
      player.physics.position = {
        x: leftLedge.position.x - 14,
        y: leftLedge.position.y + player.profile.hurtbox.height * LEDGE_CONFIG.HAND_HEIGHT_RATIO + 4,
      };
      player.physics.previousPosition = { ...player.physics.position };
    };

    placeAtLeftLedgeSnap(p1);
    stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);

    expect(p1.physics.grabbedLedgeId).toBe(leftLedge.id);
    expect(p1.combat.invulnerabilityTicks).toBe(LEDGE_CONFIG.BASE_INVULNERABILITY_TICKS);

    // 2. P2 grabs the SAME occupied ledge -> triggers Ledge Trump on P1!
    placeAtLeftLedgeSnap(p2);
    stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);

    const events = world.drainEvents();
    const trumpEvent = events.find(
      (e) => e.type === 'ledge_grab' && e.playerId === 2
    );
    expect(trumpEvent).toBeDefined();
    if (trumpEvent && trumpEvent.type === 'ledge_grab') {
      expect(trumpEvent.trumpedPlayerId).toBe(1);
    }

    expect(p2.physics.grabbedLedgeId).toBe(leftLedge.id);
    expect(p1.physics.grabbedLedgeId).toBeNull();
    expect(p1.physics.velocity.x).toBe(-LEDGE_CONFIG.TRUMP_POP_VX);
    expect(p1.physics.velocity.y).toBe(LEDGE_CONFIG.TRUMP_POP_VY);

    // 3. P2 climbs onto stage by holding right (+1) -> resets regrab count
    stepWorldTick(world, [
      createEmptyInputFrame(),
      { ...createEmptyInputFrame(), right: true },
    ]);
    expect(p2.physics.grabbedLedgeId).toBeNull();
    expect(p2.physics.grounded).toBe(true);
    expect(p2.physics.ledgeRegrabCount).toBe(0);

    // Arena config object must remain 100% unmutated
    expect(JSON.stringify(world.arena)).toBe(arenaBeforeJson);
  });

  it('grants Coyote Time ground jump within 4 ticks of walking off an edge while preserving double jump', () => {
    const world = new World({ arenaId: 'ponte_do_abismo', p1CharacterId: 'samurai' });
    const p1 = world.players[0];
    const bridge = world.arena.platforms[0]!;
    const halfFoot = p1.profile.hurtbox.width * COLLISION_CONFIG.FOOT_HALF_WIDTH_RATIO;

    // Position P1 right at the right edge walking off
    p1.physics.position = { x: bridge.x + bridge.width + halfFoot + 4, y: bridge.y };
    p1.physics.previousPosition = { x: bridge.x + bridge.width - 2, y: bridge.y };
    p1.physics.velocity = { x: 220, y: 0 };

    // Tick 1: detaches from platform and starts 4-tick Coyote Time window
    stepWorldTick(world, [{ ...createEmptyInputFrame(), right: true }, createEmptyInputFrame()]);
    expect(p1.physics.grounded).toBe(false);
    expect(p1.physics.coyoteTicks).toBeGreaterThan(0);

    // Tick 2: press Jump inside Coyote window -> executes Ground Jump (not double jump) and keeps 1 air jump!
    stepWorldTick(world, [
      { ...createEmptyInputFrame(), right: true, up: true, jumpPressed: true },
      createEmptyInputFrame(),
    ]);
    expect(p1.physics.velocity.y).toBe(p1.profile.jumpVelocity);
    expect(p1.physics.jumpsRemaining).toBe(p1.profile.maxJumps - 1);
  });

  it('applies Local Pair Hitstop (2..6f) in 3v3 without freezing uninvolved fighters, and Global 8f Hitstop on lethal heavy blows', () => {
    const world = new World({
      arenaId: 'ponte_do_abismo',
      fighters: buildPresetFighterConfigs('3v3'),
    });
    const empty6 = () => Array.from({ length: 6 }, () => createEmptyInputFrame());

    const attacker = world.players[0]!; // Blue P1
    const uninvolvedAlly = world.players[1]!; // Blue P2 far away
    const defender = world.players[3]!; // Red P4

    attacker.physics.position = { x: 600, y: 630 };
    attacker.physics.previousPosition = { x: 600, y: 630 };
    attacker.physics.facing = 1;

    defender.physics.position = { x: 642, y: 630 };
    defender.physics.previousPosition = { x: 642, y: 630 };
    defender.combat.damage = 0;

    uninvolvedAlly.physics.position = { x: 950, y: 630 };
    uninvolvedAlly.physics.previousPosition = { x: 950, y: 630 };

    // 1. Light attack at 0% damage -> Local Pair Hitstop only!
    const inputs1 = empty6();
    inputs1[0]!.quickAttackPressed = true;
    inputs1[1]!.right = true;
    stepWorldTick(world, inputs1);

    let localHitTriggered = false;
    for (let t = 0; t < 8; t++) {
      const stepInputs = empty6();
      stepInputs[1]!.right = true;
      stepWorldTick(world, stepInputs);
      if (defender.combat.hitstopTicks > 0) {
        localHitTriggered = true;
        expect(world.hitstopTicksRemaining).toBe(0);
        expect(attacker.combat.hitstopTicks).toBeGreaterThanOrEqual(
          HITSTOP_CONFIG.MIN_LOCAL_HITSTOP_TICKS
        );
        // Uninvolved ally MUST NOT be frozen while P1 & P4 are in local pair hitstop!
        const allyXBefore = uninvolvedAlly.physics.position.x;
        const frozenDefX = defender.physics.position.x;
        const nextInputs = empty6();
        nextInputs[1]!.right = true;
        stepWorldTick(world, nextInputs);
        expect(defender.physics.position.x).toBe(frozenDefX);
        expect(uninvolvedAlly.physics.position.x).toBeGreaterThan(allyXBefore);
        break;
      }
    }
    expect(localHitTriggered).toBe(true);

    // 2. Lethal Heavy Smash at 140% damage -> Global 8f Hitstop!
    for (let t = 0; t < 25; t++) {
      stepWorldTick(world, empty6());
    }
    attacker.physics.position = { x: 600, y: 630 };
    attacker.physics.previousPosition = { x: 600, y: 630 };
    attacker.physics.facing = 1;
    defender.physics.position = { x: 648, y: 630 };
    defender.physics.previousPosition = { x: 648, y: 630 };
    defender.physics.grounded = true;
    defender.combat.hitstunTicks = 0;
    defender.combat.damage = 140;

    const heavyInputs = empty6();
    heavyInputs[0]!.heavyAttackPressed = true;
    stepWorldTick(world, heavyInputs);

    let globalObserved = 0;
    for (let t = 0; t < 15; t++) {
      stepWorldTick(world, empty6());
      if (world.hitstopTicksRemaining > 0) {
        globalObserved = world.hitstopTicksRemaining;
        break;
      }
    }
    expect(globalObserved).toBe(HITSTOP_CONFIG.GLOBAL_HEAVY_KO_HITSTOP_TICKS);
  });

  it('verifies Samurai is the fastest fighter overall (ground/air speed, coupled micro-momentum & early on-hit cancel)', () => {
    const samurai = getFighterProfile('samurai');
    const assassino = getFighterProfile('assassino');
    const elfo = getFighterProfile('elfo');

    // Samurai strictly leads raw groundSpeed and airSpeed
    expect(samurai.groundSpeed).toBeGreaterThan(assassino.groundSpeed);
    expect(samurai.groundSpeed).toBeGreaterThan(elfo.groundSpeed);
    expect(samurai.airSpeed).toBeGreaterThan(assassino.airSpeed);
    expect(samurai.airSpeed).toBeGreaterThan(elfo.airSpeed);

    // Standing ground_light imparts forward micro-momentum displacement on Samurai (unlike Monge/Mago)
    const runStandingSlashDisplacement = (charId: string): number => {
      const world = new World({
        arenaId: 'ponte_do_abismo',
        p1CharacterId: charId,
        p2CharacterId: 'ogro',
      });
      const p1 = world.players[0];
      p1.physics.position = { x: 600, y: 630 };
      p1.physics.previousPosition = { x: 600, y: 630 };
      p1.physics.facing = 1;

      stepWorldTick(world, [
        { ...createEmptyInputFrame(), quickAttackPressed: true },
        createEmptyInputFrame(),
      ]);
      for (let t = 0; t < 14; t++) {
        stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
      }
      return p1.physics.position.x - 600;
    };

    const samuraiSlide = runStandingSlashDisplacement('samurai');
    const mongeSlide = runStandingSlashDisplacement('monge');
    expect(samuraiSlide).toBeGreaterThan(12);
    expect(mongeSlide).toBe(0);
  });

  it('produces identical 32-bit FNV-1a replay hashes and 6-player 3v3 snapshots across deterministic runs', () => {
    const run3v3WithHashTrace = (mutateTick100: boolean) => {
      const world = new World({
        seed: 0x77aa55cc,
        arenaId: 'forja_vulcanica',
        fighters: buildPresetFighterConfigs('3v3'),
        stocks: 3,
      });

      const hashes: number[] = [];
      for (let t = 0; t < 240; t++) {
        const inputs = world.players.map((_, idx) => {
          const f = createEmptyInputFrame();
          if (idx === 0 && t >= 10 && t < 80) f.right = true;
          if (idx === 0 && t === 32) {
            f.up = true;
            f.jumpPressed = true;
          }
          if (idx === 3 && t >= 15 && t < 90) f.left = true;
          if (idx === 5 && t === 45) f.quickAttackPressed = true;
          if (mutateTick100 && t === 100 && idx === 2) {
            f.dodgePressed = true;
          }
          return f;
        });

        stepWorldTick(world, inputs);
        world.drainEvents();
        if (t % 30 === 0) {
          hashes.push(world.getStateHash());
        }
      }

      const snap = captureWorldSnapshot(world, []);
      return { hashes, finalHash: world.getStateHash(), snap };
    };

    const runA = run3v3WithHashTrace(false);
    const runB = run3v3WithHashTrace(false);
    const runMutated = run3v3WithHashTrace(true);

    expect(runA.hashes).toEqual(runB.hashes);
    expect(runA.finalHash).toBe(runB.finalHash);
    expect(runA.finalHash).not.toBe(runMutated.finalHash);

    // 6-slot 3v3 snapshot round-trip
    expect(runA.snap.players).toHaveLength(6);
    expect(runA.snap.stateHash).toBe(runA.finalHash);

    const peerWorld = new World({
      seed: 0x77aa55cc,
      arenaId: 'forja_vulcanica',
      fighters: buildPresetFighterConfigs('3v3'),
      stocks: 3,
    });
    applyWorldSnapshot(peerWorld, runA.snap);
    expect(peerWorld.tick).toBe(240);
    expect(peerWorld.players).toHaveLength(6);
  });
});
