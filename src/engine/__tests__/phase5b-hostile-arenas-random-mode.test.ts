import { describe, expect, it, vi } from 'vitest';
import { CpuController } from '../ai/CpuController';
import { getFighterProfile, ROSTER_LIST } from '../../data/roster';
import { validateSamuraiSpeedSupremacy } from '../combat/PassiveSystem';
import { ARENAS } from '../../data/arenas';
import { DYNAMIC_ARENA_CONFIG, getActiveArenaPlatforms } from '../arena/DynamicArenaSystem';
import { stepWorldTick } from '../core/GameState';
import { buildPresetFighterConfigs } from '../core/TeamConfig';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import { NetSession } from '../net/NetSession';
import type { INetTransport, TransportCallbacks } from '../net/PeerTransport';
import { applyWorldSnapshot, captureWorldSnapshot } from '../net/SnapshotSerializer';

const empty6 = () => Array.from({ length: 6 }, () => createEmptyInputFrame());

function createMockTransport() {
  let cb: TransportCallbacks | null = null;
  const transport: INetTransport = {
    host(roomCode, callbacks) {
      cb = callbacks;
      callbacks.onOpen(roomCode);
    },
    join(_roomCode, callbacks) {
      cb = callbacks;
      callbacks.onOpen('SVC-4321');
    },
    send() {},
    destroy: vi.fn(),
  };
  return { transport, getCb: () => cb! };
}

describe('Phase 5B — Hostile Dynamic Arenas, Random Mode & Full 3v3 Determinism', () => {
  it('escalates Forja Vulcânica lava continuously, moves dynamicBlastBottomY, triggers chain KO, and respawns safely above lava', () => {
    const world = new World({
      seed: 0x12341234,
      arenaId: 'forja_vulcanica',
      dynamicArenas: true,
      stocks: 3,
      fighters: buildPresetFighterConfigs('1v1', 'samurai', 'elfo', 'off'),
    });

    const initialBottom = world.arena.blastZones.bottom;
    expect(world.dynamicArena.dynamicBlastBottomY).toBe(initialBottom);

    // Advance past idle (120) + telegraph (90) + escalation so lava climbs past tier 1
    for (let t = 0; t < 440; t++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }

    expect(world.dynamicArena.lavaLevelY).toBeLessThan(DYNAMIC_ARENA_CONFIG.LAVA_TIER1_Y);
    expect(world.dynamicArena.dynamicBlastBottomY).toBeLessThan(initialBottom);
    expect(world.dynamicArena.activeTierIndex).toBeGreaterThanOrEqual(1);

    // At peak lava escalation, >= 3 upper platforms MUST remain strictly above lavaLevelY
    const safePlatforms = getActiveArenaPlatforms(world).filter(
      (p) => p.y < world.dynamicArena.lavaLevelY
    );
    expect(safePlatforms.length).toBeGreaterThanOrEqual(3);

    // Any surviving/respawning fighter dropped below dynamicBlastBottomY loses a stock and respawns safely above lava
    const p1 = world.players[0]!;
    const stocksBefore = p1.combat.stocks;
    p1.physics.position.y = world.dynamicArena.dynamicBlastBottomY + 40;
    stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);

    expect(p1.combat.stocks).toBe(stocksBefore - 1);
    expect(p1.physics.position.y).toBeLessThan(world.dynamicArena.lavaLevelY);
  });

  it('runs Bastilha counterweight alternation, Santuário polarity swap, and Relicário opposing dual-band wind without drift compensation', () => {
    // 1. Bastilha counterweight alternates left/right and slides grounded fighters
    const bastilha = new World({ arenaId: 'bastilha_flutuante', dynamicArenas: true });
    for (let t = 0; t < 350; t++) {
      stepWorldTick(bastilha, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(bastilha.dynamicArena.collapsedPlatformIds).toEqual(['bastilha_left', 'bastilha_right']);
    expect(Math.abs(bastilha.dynamicArena.counterweightAngleRad)).toBeGreaterThan(0);
    expect(bastilha.dynamicArena.counterweightAngularVel).not.toBe(0);

    // 2. Santuário alternates semisolid -> solid polarity
    const santuario = new World({ arenaId: 'santuario_das_ruinas', dynamicArenas: true });
    for (let t = 0; t < 340; t++) {
      stepWorldTick(santuario, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(santuario.dynamicArena.solidifiedPlatformIds).toEqual([
      'santuario_left_high',
      'santuario_right_high',
    ]);
    const solidSide = getActiveArenaPlatforms(santuario).find((p) => p.id === 'santuario_left_high');
    expect(solidSide?.kind).toBe('solid');
    expect(santuario.dynamicArena.glyphPolaritySign).toBe(-1);

    // 3. Relicário opposing dual-band wind affects upper vs lower airborne entities oppositely
    const relicario = new World({ arenaId: 'relicario_das_mares', dynamicArenas: true });
    for (let t = 0; t < 335; t++) {
      stepWorldTick(relicario, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(relicario.dynamicArena.windVectorX).not.toBe(0);
    const [upperP, lowerP] = relicario.players;
    upperP.physics.grounded = false;
    upperP.physics.position = { x: 700, y: 380 };
    upperP.physics.velocity = { x: 0, y: 0 };
    lowerP.physics.grounded = false;
    lowerP.physics.position = { x: 900, y: 540 };
    lowerP.physics.velocity = { x: 0, y: 0 };
    stepWorldTick(relicario, [createEmptyInputFrame(), createEmptyInputFrame()]);
    expect(Math.sign(upperP.physics.velocity.x)).toBe(-Math.sign(lowerP.physics.velocity.x));
  });

  it('resolves random arena deterministically via SeededRng across 3v3 & NetSession lobby sync', () => {
    const worldA = new World({
      seed: 0xabcdef12,
      arenaId: 'random',
      dynamicArenas: true,
      fighters: buildPresetFighterConfigs('3v3', 'samurai', 'cronomante', 'off'),
    });
    const worldB = new World({
      seed: 0xabcdef12,
      arenaId: 'random',
      dynamicArenas: true,
      fighters: buildPresetFighterConfigs('3v3', 'samurai', 'cronomante', 'off'),
    });

    expect(ARENAS.some((a) => a.id === worldA.arena.id)).toBe(true);
    expect(worldA.arena.id).toBe(worldB.arena.id);
    expect(worldA.dynamicArena.resolvedArenaId).toBe(worldA.arena.id);

    for (let t = 0; t < 180; t++) {
      stepWorldTick(worldA, empty6());
      stepWorldTick(worldB, empty6());
    }
    expect(worldA.getStateHash()).toBe(worldB.getStateHash());

    // Snapshot preserves all new hostile fields
    const snap = captureWorldSnapshot(worldA, []);
    const peer = new World({
      seed: 0x11111111,
      arenaId: 'bastilha_flutuante',
      dynamicArenas: false,
      fighters: buildPresetFighterConfigs('3v3', 'samurai', 'cronomante', 'off'),
    });
    applyWorldSnapshot(peer, snap);
    expect(peer.dynamicArena.resolvedArenaId).toBe(worldA.dynamicArena.resolvedArenaId);
    expect(peer.dynamicArena.activeTierIndex).toBe(worldA.dynamicArena.activeTierIndex);
    expect(peer.dynamicArena.dynamicBlastBottomY).toBeCloseTo(
      worldA.dynamicArena.dynamicBlastBottomY,
      1
    );

    // Host NetSession resolves random arena deterministically on startMatch
    const mock = createMockTransport();
    const session = new NetSession({}, mock.transport);
    session.createRoom('SVC-4321');
    mock.getCb().onPeerConnected();
    session.setHostLobbyConfig({ arenaId: 'random', dynamicArenas: true });
    expect(session.startMatch()).toBe(true);
    const resolved = session.getState().lobby.resolvedArenaId;
    expect(ARENAS.some((a) => a.id === resolved)).toBe(true);
  });

  it('keeps Dynamic Arenas OFF strictly neutral (zero wind, counterweight, lava rise, minions, or power-ups)', () => {
    const world = new World({ arenaId: 'forja_vulcanica', dynamicArenas: false });
    for (let t = 0; t < 600; t++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(world.dynamicArena.enabled).toBe(false);
    expect(world.dynamicArena.lavaLevelY).toBe(DYNAMIC_ARENA_CONFIG.LAVA_LOW_Y);
    expect(world.dynamicArena.dynamicBlastBottomY).toBe(world.arena.blastZones.bottom);
    expect(world.dynamicArena.counterweightAngleRad).toBe(0);
    expect(world.dynamicArena.windVectorX).toBe(0);
    expect(world.dynamicArena.minions).toHaveLength(0);
    expect(world.dynamicArena.powerUp).toBeNull();
  });

  it('grants Golem thermal lava immunity (still KO at blast zones), mini knights telegraph & exit, and Samurai glass-cannon hard AI', () => {
    // 1. Golem immune to thermal lava damage/pop while non-Golem takes lava damage
    const forgeWorld = new World({
      arenaId: 'forja_vulcanica',
      dynamicArenas: true,
      fighters: buildPresetFighterConfigs('1v1', 'golem', 'elfo', 'off'),
    });
    for (let t = 0; t < 260; t++) {
      stepWorldTick(forgeWorld, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    const [golem, elfo] = forgeWorld.players;
    golem.combat.damage = 0;
    elfo.combat.damage = 0;
    golem.physics.position.y = forgeWorld.dynamicArena.lavaLevelY + 4;
    golem.combat.invulnerabilityTicks = 0;
    elfo.physics.position.y = forgeWorld.dynamicArena.lavaLevelY + 4;
    elfo.combat.invulnerabilityTicks = 0;
    stepWorldTick(forgeWorld, [createEmptyInputFrame(), createEmptyInputFrame()]);
    expect(golem.combat.damage).toBe(0);
    expect(elfo.combat.damage).toBe(DYNAMIC_ARENA_CONFIG.LAVA_DAMAGE);

    // 2. Neutral mini knight telegraphs briefly then exits cleanly after landing anti-stall hit
    const abyss = new World({
      arenaId: 'ponte_do_abismo',
      dynamicArenas: true,
      fighters: buildPresetFighterConfigs('1v1', 'samurai', 'elfo', 'off'),
    });
    abyss.dynamicArena.phase = 'active';
    abyss.dynamicArena.ticksSinceLastKo = DYNAMIC_ARENA_CONFIG.ABYSS_MINION_KO_THRESHOLD_TICKS;
    abyss.dynamicArena.minions.push({
      id: 99,
      teamId: null,
      position: { x: 600, y: 632 },
      previousPosition: { x: 600, y: 632 },
      velocity: { x: 0, y: 0 },
      facing: 1,
      attackCooldownTicks: 0,
      parriedTicks: 0,
      lifeTicks: 200,
      active: true,
    });
    abyss.players[0]!.physics.position = { x: 620, y: 632 };
    abyss.players[0]!.combat.invulnerabilityTicks = 0;
    stepWorldTick(abyss, [createEmptyInputFrame(), createEmptyInputFrame()]);
    expect(abyss.players[0]!.combat.damage).toBe(DYNAMIC_ARENA_CONFIG.MINION_HIT_DAMAGE);
    expect(abyss.dynamicArena.minions[0]!.lifeTicks).toBeLessThanOrEqual(
      DYNAMIC_ARENA_CONFIG.MINION_POST_HIT_EXIT_TICKS
    );

    // 3. Samurai glass-cannon weight + supremacy + hard evasive AI at high damage
    const samuraiProfile = getFighterProfile('samurai');
    expect(samuraiProfile.weight).toBe(0.82);
    expect(validateSamuraiSpeedSupremacy(ROSTER_LIST).valid).toBe(true);

    const bossWorld = new World({
      arenaId: 'ponte_do_abismo',
      fighters: [
        { slotId: 0, characterId: 'samurai', team: 'blue', controlType: 'cpu', cpuDifficulty: 'hard' },
        { slotId: 1, characterId: 'cavalheiro', team: 'red', controlType: 'human', humanSlot: 1 },
      ],
    });
    const [sam, knight] = bossWorld.players;
    sam.combat.damage = 85;
    sam.combat.dodgeCooldownTicks = 0;
    sam.physics.position = { x: 700, y: 632 };
    knight.physics.position = { x: 760, y: 632 };
    knight.currentAction = 'attack';
    const cpu = new CpuController();
    const aiInput = cpu.computeInputFrame(bossWorld, 1, 'hard');
    expect(aiInput.dodgePressed).toBe(true);
  });
});
