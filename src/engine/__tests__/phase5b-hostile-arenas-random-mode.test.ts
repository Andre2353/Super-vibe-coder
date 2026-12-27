import { describe, expect, it, vi } from 'vitest';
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
});
