import { getFighterProfile } from '../../data/roster';
import type { SpriteStateName } from '../../types/manifest';
import type { World } from '../core/World';
import type {
  ArenaId,
  ControlType,
  CpuDifficulty,
  FacingDirection,
  FighterSlotConfig,
  GameplayEvent,
  MatchOutcome,
  MatchPhase,
  PlayerAction,
  PlayerRuntime,
  PlayerSlot,
  ProjectileArchetype,
  ProjectileRuntime,
  ProjectileShape,
  TeamId,
} from '../types';

export type OnlineMatchMode = '1v1' | '2v2';
export type OnlinePlayerSlot = 1 | 2 | 3 | 4;

export interface NetLobbySlot {
  slot: OnlinePlayerSlot;
  team: TeamId;
  controlType: ControlType;
  peerId: string | null;
  connected: boolean;
  characterId: string;
  ready: boolean;
  cpuDifficulty: Exclude<CpuDifficulty, 'off'>;
}

export interface NetLobbyState {
  roomCode: string;
  mode: OnlineMatchMode;
  arenaId: ArenaId;
  stocks: number;
  friendlyFire: boolean;
  slots: NetLobbySlot[];
  matchStarted: boolean;
  seed: number;
}

export interface NetPlayerSnapshot {
  id: PlayerSlot;
  t: TeamId;
  c: string;
  ct: ControlType;
  el: 0 | 1;
  k: number;
  dd: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  f: FacingDirection;
  g: boolean;
  d: number;
  s: number;
  act: PlayerAction;
  anim: SpriteStateName;
  st: number;
  hs: number;
  inv: number;
  sc: number;
  rf: number;
  cf: number;
  hf: number;
  ls: number;
  rp: number;
  rcx: number;
  rcy: number;
}

export interface NetProjectileSnapshot {
  id: number;
  o: PlayerSlot;
  ar: ProjectileArchetype;
  sh: ProjectileShape;
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  ref: boolean;
  col: string;
  core: string;
  lt: number;
  mlt: number;
}

export interface NetWorldSnapshot {
  tick: number;
  phase: MatchPhase;
  outcome: MatchOutcome;
  winnerId: PlayerSlot | null;
  winnerTeam: TeamId | null;
  hitstop: number;
  players: NetPlayerSnapshot[];
  projectiles: NetProjectileSnapshot[];
  events: GameplayEvent[];
}

export type NetMessage =
  | { type: 'lobby_sync'; seq?: number; state: NetLobbyState }
  | { type: 'slot_assign'; seq?: number; slot: OnlinePlayerSlot }
  | { type: 'guest_choice'; seq?: number; characterId?: string; ready?: boolean; team?: TeamId }
  | { type: 'input'; tick: number; mask: number; edgeMask?: number }
  | { type: 'snapshot'; snapshot: NetWorldSnapshot }
  | { type: 'ping'; sentAt: number }
  | { type: 'pong'; sentAt: number }
  | { type: 'ack'; seq: number }
  | { type: 'rematch'; seq?: number }
  | { type: 'return_lobby'; seq?: number };

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function buildFighterConfigsFromLobby(lobby: NetLobbyState): FighterSlotConfig[] {
  return lobby.slots.map((slot, idx) => {
    const isCpu = slot.controlType === 'cpu' || !slot.connected;
    return {
      slotId: idx,
      characterId: slot.characterId,
      team: slot.team,
      controlType: isCpu ? 'cpu' : 'human',
      humanSlot: !isCpu && slot.slot === 1 ? 1 : undefined,
      cpuDifficulty: isCpu ? slot.cpuDifficulty : undefined,
    };
  });
}

export function captureWorldSnapshot(
  world: World,
  events: GameplayEvent[]
): NetWorldSnapshot {
  return {
    tick: world.tick,
    phase: world.phase,
    outcome: world.outcome,
    winnerId: world.winnerId,
    winnerTeam: world.winnerTeam,
    hitstop: world.hitstopTicksRemaining,
    players: world.players.map((p) => capturePlayer(p)),
    projectiles: world.projectiles
      .filter((p) => p.active)
      .map((p) => ({
        id: p.id,
        o: p.ownerId,
        ar: p.archetype,
        sh: p.shape,
        x: round1(p.position.x),
        y: round1(p.position.y),
        vx: round1(p.velocity.x),
        vy: round1(p.velocity.y),
        w: p.width,
        h: p.height,
        ref: p.reflected,
        col: p.color,
        core: p.coreColor,
        lt: p.lifeTicks,
        mlt: p.maxLifeTicks,
      })),
    events,
  };
}

function capturePlayer(p: PlayerRuntime): NetPlayerSnapshot {
  return {
    id: p.id,
    t: p.team,
    c: p.characterId,
    ct: p.controlType,
    el: p.eliminated ? 1 : 0,
    k: p.stats.kos,
    dd: Math.round(p.stats.damageDealt),
    x: round1(p.physics.position.x),
    y: round1(p.physics.position.y),
    vx: round1(p.physics.velocity.x),
    vy: round1(p.physics.velocity.y),
    f: p.physics.facing,
    g: p.physics.grounded,
    d: round1(p.combat.damage),
    s: p.combat.stocks,
    act: p.currentAction,
    anim: p.animationState,
    st: p.stateTicks,
    hs: p.combat.hitstunTicks,
    inv: p.combat.invulnerabilityTicks,
    sc: p.combat.specialCooldownTicks,
    rf: p.combat.reflectActiveTicks,
    cf: p.combat.castFlashTicks,
    hf: p.combat.hurtFlashTicks,
    ls: p.combat.landSquashTicks,
    rp: p.combat.respawnPlatformTicks,
    rcx: round1(p.combat.respawnCenter.x),
    rcy: round1(p.combat.respawnCenter.y),
  };
}

/**
 * Applies a Host-authoritative snapshot onto the Guest's local World while
 * preserving previous positions so CanvasRenderer interpolates smoothly at 60+ fps.
 */
export function applyWorldSnapshot(world: World, snap: NetWorldSnapshot): void {
  world.tick = snap.tick;
  world.phase = snap.phase;
  world.outcome = snap.outcome;
  world.winnerId = snap.winnerId;
  world.winnerTeam = snap.winnerTeam ?? null;
  world.hitstopTicksRemaining = snap.hitstop;

  const count = Math.min(snap.players.length, world.players.length);
  for (let i = 0; i < count; i++) {
    const src = snap.players[i]!;
    const dst = world.players[i]!;

    dst.team = src.t;
    dst.controlType = src.ct;
    dst.eliminated = src.el === 1;
    dst.stats.kos = src.k;
    dst.stats.damageDealt = src.dd;

    if (dst.characterId !== src.c) {
      const profile = getFighterProfile(src.c);
      dst.characterId = profile.characterId;
      dst.displayName = profile.displayName;
      dst.profile = profile;
    }

    // Snap previousPosition on large teleports (respawn/blink) to avoid smear
    const jumpDist = Math.hypot(src.x - dst.physics.position.x, src.y - dst.physics.position.y);
    if (jumpDist > 260) {
      dst.physics.previousPosition.x = src.x;
      dst.physics.previousPosition.y = src.y;
    } else {
      dst.physics.previousPosition.x = dst.physics.position.x;
      dst.physics.previousPosition.y = dst.physics.position.y;
    }

    dst.physics.position.x = src.x;
    dst.physics.position.y = src.y;
    dst.physics.velocity.x = src.vx;
    dst.physics.velocity.y = src.vy;
    dst.physics.facing = src.f;
    dst.physics.grounded = src.g;

    dst.combat.damage = src.d;
    dst.combat.stocks = src.s;
    dst.combat.hitstunTicks = src.hs;
    dst.combat.invulnerabilityTicks = src.inv;
    dst.combat.specialCooldownTicks = src.sc;
    dst.combat.reflectActiveTicks = src.rf;
    dst.combat.castFlashTicks = src.cf;
    dst.combat.hurtFlashTicks = src.hf;
    dst.combat.landSquashTicks = src.ls;
    dst.combat.respawnPlatformTicks = src.rp;
    dst.combat.respawnCenter.x = src.rcx;
    dst.combat.respawnCenter.y = src.rcy;

    dst.currentAction = src.act;
    dst.animationState = src.anim;
    dst.stateTicks = src.st;
  }

  const prevProjMap = new Map<number, ProjectileRuntime>(
    world.projectiles.map((p) => [p.id, p])
  );

  world.projectiles = snap.projectiles.map((ps) => {
    const existing = prevProjMap.get(ps.id);
    const prevX = existing ? existing.position.x : ps.x;
    const prevY = existing ? existing.position.y : ps.y;
    return {
      id: ps.id,
      ownerId: ps.o,
      ownerTeam: world.getPlayerById(ps.o)?.team ?? (ps.o === 1 ? 'blue' : 'red'),
      archetype: ps.ar,
      shape: ps.sh,
      position: { x: ps.x, y: ps.y },
      previousPosition: { x: prevX, y: prevY },
      velocity: { x: ps.vx, y: ps.vy },
      width: ps.w,
      height: ps.h,
      damage: 0,
      baseKB: 0,
      kbScaling: 0,
      launchAngle: 0,
      hitstopTicks: 0,
      gravity: 0,
      turnRate: 0,
      lifeTicks: ps.lt,
      maxLifeTicks: ps.mlt,
      clashable: false,
      pierce: false,
      tickInterval: 18,
      zoneTickCounter: 0,
      reflected: ps.ref,
      color: ps.col,
      coreColor: ps.core,
      hitTargets: [],
      active: true,
    };
  });
}

export function serializeNetMessage(msg: NetMessage): string {
  return JSON.stringify(msg);
}

const VALID_MSG_TYPES = new Set<NetMessage['type']>([
  'lobby_sync',
  'slot_assign',
  'guest_choice',
  'input',
  'snapshot',
  'ping',
  'pong',
  'ack',
  'rematch',
  'return_lobby',
]);

export function deserializeNetMessage(raw: unknown): NetMessage | null {
  try {
    const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (typeof record.type !== 'string' || !VALID_MSG_TYPES.has(record.type as NetMessage['type'])) {
      return null;
    }
    return parsed as NetMessage;
  } catch {
    return null;
  }
}
