import { describe, expect, it } from 'vitest';
import { CpuController } from '../ai/CpuController';
import { stepWorldTick } from '../core/GameState';
import { buildPresetFighterConfigs } from '../core/TeamConfig';
import { World } from '../core/World';
import {
  createEmptyInputFrame,
  encodeInputMask,
  INPUT_BIT_DODGE,
  INPUT_BIT_LEFT,
  INPUT_BIT_RIGHT,
  INPUT_BIT_UP,
} from '../input/InputManager';
import {
  deserializeReplay,
  REPLAY_FORMAT_VERSION,
  replayMatchDeterministically,
  ReplayPlayer,
  ReplayRecorder,
  serializeReplay,
} from '../replay/ReplaySystem';
import {
  buildTrainingFrameReadout,
  computeTrainingDummyInput,
  createDefaultTrainingLabConfig,
  resetTrainingPositionsAndStocks,
} from '../training/TrainingLabController';
import { FIXED_DT, type PlayerInputFrame } from '../types';

function makeInput(partial: Partial<PlayerInputFrame> = {}): PlayerInputFrame {
  return {
    ...createEmptyInputFrame(),
    ...partial,
  };
}

describe('Phase 6B — Training Lab Controller', () => {
  it('supports stand, recover, ledge_tech, and evade dummy modes deterministically', () => {
    const world = new World({
      seed: 0x123456,
      arenaId: 'bastilha_flutuante',
      p1CharacterId: 'samurai',
      p2CharacterId: 'elfo',
      stocks: 3,
    });
    const cpu = new CpuController();
    const p1 = world.players[0]!;
    const dummy = world.players[1]!;

    // 1. stand mode stays idle even when offstage
    const standCfg = { ...createDefaultTrainingLabConfig(), enabled: true, dummyMode: 'stand' as const };
    dummy.physics.position.x = 120;
    dummy.physics.position.y = 700;
    dummy.physics.grounded = false;
    const standRes = computeTrainingDummyInput(world, dummy, standCfg, cpu, 0);
    expect(standRes.nextMask).toBe(0);

    // 2. recover mode produces recovery inputs offstage and zero grounded onstage
    const recoverCfg = { ...standCfg, dummyMode: 'recover' as const };
    const recoverOffstage = computeTrainingDummyInput(world, dummy, recoverCfg, cpu, 0);
    expect(recoverOffstage.nextMask).not.toBe(0);

    dummy.physics.position.x = 800;
    dummy.physics.position.y = 640;
    dummy.physics.grounded = true;
    const recoverOnstage = computeTrainingDummyInput(world, dummy, recoverCfg, cpu, 0);
    expect(recoverOnstage.nextMask).toBe(0);

    // 3. ledge_tech reacts immediately on ledge grab and holds inward DI in hitstun
    const ledgeCfg = { ...standCfg, dummyMode: 'ledge_tech' as const };
    dummy.physics.position.x = 300;
    dummy.physics.grabbedLedgeId = 'bastilha_main_ledge_left';
    const ledgeGrabRes = computeTrainingDummyInput(world, dummy, ledgeCfg, cpu, 0);
    expect((ledgeGrabRes.nextMask & INPUT_BIT_UP) !== 0 || (ledgeGrabRes.nextMask & INPUT_BIT_RIGHT) !== 0).toBe(true);
    expect(ledgeGrabRes.nextMask & INPUT_BIT_RIGHT).not.toBe(0);

    dummy.physics.grabbedLedgeId = null;
    dummy.combat.hitstunTicks = 12;
    const ledgeDiRes = computeTrainingDummyInput(world, dummy, ledgeCfg, cpu, 0);
    expect(ledgeDiRes.nextMask & INPUT_BIT_RIGHT).not.toBe(0);
    expect(ledgeDiRes.nextMask & INPUT_BIT_UP).not.toBe(0);

    // 4. evade triggers dodge away from a nearby active attacker
    const evadeCfg = { ...standCfg, dummyMode: 'evade' as const };
    dummy.combat.hitstunTicks = 0;
    dummy.combat.dodgeCooldownTicks = 0;
    dummy.physics.position.x = 820;
    dummy.physics.position.y = 640;
    p1.physics.position.x = 760;
    p1.physics.position.y = 640;
    p1.combat.activeAttack = {
      instanceId: 99,
      attackId: 'ground_light',
      tickInMove: 2,
      facing: 1,
    };
    const evadeRes = computeTrainingDummyInput(world, dummy, evadeCfg, cpu, 0);
    expect(evadeRes.nextMask & INPUT_BIT_DODGE).not.toBe(0);
    expect(evadeRes.nextMask & INPUT_BIT_RIGHT).not.toBe(0);
  });

  it('reports live Samurai 3/3/5 frame data, hitstun, and DI vector accurately', () => {
    const world = new World({
      seed: 0xabcdef,
      arenaId: 'bastilha_flutuante',
      p1CharacterId: 'samurai',
      p2CharacterId: 'cavalheiro',
    });
    const cfg = { ...createDefaultTrainingLabConfig(), enabled: true, dummyResetDamage: 60 };
    const p1 = world.players[0]!;
    const dummy = world.players[1]!;

    p1.combat.activeAttack = {
      instanceId: 1,
      attackId: 'ground_light',
      tickInMove: 3,
      facing: 1,
    };
    dummy.combat.damage = 64;
    dummy.combat.hitstunTicks = 14;

    const readout = buildTrainingFrameReadout(
      world,
      cfg,
      INPUT_BIT_RIGHT,
      INPUT_BIT_LEFT | INPUT_BIT_UP
    );

    expect(readout.p1?.attackId).toBe('ground_light');
    expect(readout.p1?.startup).toBe(3);
    expect(readout.p1?.active).toBe(3);
    expect(readout.p1?.recovery).toBe(5);
    expect(readout.p1?.moveTick).toBe(3);

    expect(readout.dummy?.damage).toBe(64);
    expect(readout.dummy?.hitstunTicks).toBe(14);
    expect(readout.dummy?.diX).toBeLessThan(0);
    expect(readout.dummy?.diY).toBeLessThan(0);
  });

  it('resets positions, stocks, damage presets, and projectiles cleanly', () => {
    const world = new World({
      seed: 0x4444,
      arenaId: 'bastilha_flutuante',
      p1CharacterId: 'samurai',
      p2CharacterId: 'elfo',
      stocks: 3,
    });
    const p1 = world.players[0]!;
    const p2 = world.players[1]!;
    const initialP1X = p1.physics.position.x;

    p1.physics.position.x = 123;
    p1.combat.damage = 88;
    p1.combat.stocks = 1;
    p1.eliminated = true;
    p2.combat.damage = 140;
    p2.combat.hitstunTicks = 18;
    world.projectiles.push({
      id: 1,
      ownerId: 2,
      ownerTeam: 'red',
      archetype: 'linear',
      shape: 'arrow',
      position: { x: 600, y: 500 },
      previousPosition: { x: 580, y: 500 },
      velocity: { x: -400, y: 0 },
      gravity: 0,
      turnRate: 0,
      width: 24,
      height: 10,
      damage: 8,
      baseKB: 120,
      kbScaling: 1,
      launchAngle: 35,
      hitstopTicks: 3,
      lifeTicks: 40,
      maxLifeTicks: 60,
      clashable: true,
      pierce: false,
      tickInterval: 0,
      zoneTickCounter: 0,
      reflected: false,
      color: '#52f09a',
      coreColor: '#ffffff',
      hitTargets: [],
      active: true,
    });

    resetTrainingPositionsAndStocks(world, 90);

    expect(p1.physics.position.x).toBe(initialP1X);
    expect(p1.combat.damage).toBe(0);
    expect(p1.combat.stocks).toBe(3);
    expect(p1.eliminated).toBe(false);
    expect(p2.combat.damage).toBe(90);
    expect(p2.combat.hitstunTicks).toBe(0);
    expect(world.projectiles.length).toBe(0);
    expect(world.phase).toBe('fighting');
  });
});

describe('Phase 6B — Compact Deterministic Replays (1v1 & 3v3)', () => {
  it('records, serializes, deserializes, and replays a 1v1 match with identical FNV-1a hash', () => {
    const world = new World({
      seed: 0x998877,
      arenaId: 'bastilha_flutuante',
      p1CharacterId: 'samurai',
      p2CharacterId: 'elfo',
      stocks: 3,
    });
    const recorder = new ReplayRecorder();
    recorder.start(world);

    for (let t = 0; t < 120; t += 1) {
      const inputs: PlayerInputFrame[] = [
        makeInput({
          right: t < 50,
          jumpPressed: t === 12,
          quickAttackPressed: t === 30 || t === 55,
          specialPressed: t === 70,
        }),
        makeInput({
          left: t < 40,
          dodgePressed: t === 32,
          specialPressed: t === 60,
        }),
      ];
      recorder.recordTick(inputs);
      stepWorldTick(world, inputs, FIXED_DT);
    }

    const replay = recorder.stop(world);
    expect(replay).not.toBeNull();
    expect(replay?.totalTicks).toBe(120);

    const json = serializeReplay(replay!);
    const parsed = deserializeReplay(json);
    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBe(REPLAY_FORMAT_VERSION);

    const verification = replayMatchDeterministically(parsed!);
    expect(verification.ticksExecuted).toBe(120);
    expect(verification.matchesRecordedHash).toBe(true);
    expect(verification.finalHash).toBe(replay!.finalHash);
  });

  it('replays a 3v3 (6-slot) random-arena dynamic-arena match bit-identically', () => {
    const fighters = buildPresetFighterConfigs('3v3', 'samurai', 'cronomante', 'medium');
    const world = new World({
      seed: 0xbeef42,
      arenaId: 'random',
      fighters,
      friendlyFire: false,
      dynamicArenas: true,
      stocks: 3,
    });
    const cpu = new CpuController();
    const recorder = new ReplayRecorder();
    recorder.start(world);

    for (let t = 0; t < 180; t += 1) {
      const inputs = world.players.map((p) => {
        if (p.controlType === 'cpu') {
          return cpu.computeInputFrame(world, p.id, p.cpuDifficulty ?? 'medium');
        }
        return makeInput({
          right: p.team === 'blue' && t % 40 < 20,
          left: p.team === 'red' && t % 40 < 20,
          quickAttackPressed: t % 25 === 0,
        });
      });
      recorder.recordTick(inputs);
      stepWorldTick(world, inputs, FIXED_DT);
    }

    const replay = recorder.stop(world)!;
    expect(replay.arenaSelection).toBe('random');
    expect(replay.resolvedArenaId).toBe(world.arena.id);
    expect(replay.dynamicArenas).toBe(true);
    expect(replay.fighters.length).toBe(6);

    const roundTrip = deserializeReplay(serializeReplay(replay))!;
    const verification = replayMatchDeterministically(roundTrip);
    expect(verification.world.arena.id).toBe(replay.resolvedArenaId);
    expect(verification.matchesRecordedHash).toBe(true);

    // ReplayPlayer cursor decodes edge-triggered inputs cleanly and terminates
    const player = new ReplayPlayer();
    player.load(roundTrip);
    let consumed = 0;
    while (player.isPlaying()) {
      const frames = player.consumeNextTickInputs();
      expect(frames).not.toBeNull();
      expect(frames!.length).toBe(6);
      consumed += 1;
    }
    expect(consumed).toBe(180);
    expect(player.consumeNextTickInputs()).toBeNull();
  });

  it('rejects malformed replay JSON safely', () => {
    expect(deserializeReplay('{broken json')).toBeNull();
    expect(deserializeReplay(JSON.stringify({ version: '0.0.1' }))).toBeNull();
    expect(
      deserializeReplay(
        JSON.stringify({
          version: REPLAY_FORMAT_VERSION,
          seed: 1,
          arenaSelection: 'bastilha_flutuante',
          resolvedArenaId: 'bastilha_flutuante',
          dynamicArenas: false,
          friendlyFire: false,
          stocks: 3,
          fighters: [{ slotId: 0, characterId: 'samurai', team: 'blue', controlType: 'human' }],
          ticks: [],
          finalHash: 0,
        })
      )
    ).toBeNull();

    // Ensure encodeInputMask round-trips cleanly inside replay bounds (0..255)
    const fullMask = encodeInputMask(
      makeInput({
        left: true,
        up: true,
        quickAttackPressed: true,
        dodgePressed: true,
      })
    );
    expect(fullMask).toBeGreaterThanOrEqual(0);
    expect(fullMask).toBeLessThanOrEqual(255);
  });
});
