import { getFighterProfile } from '../../data/roster';
import type { SpriteStateName } from '../../types/manifest';
import type { World } from '../core/World';
import type {
  ArenaId,
  FacingDirection,
  GameplayEvent,
  MatchOutcome,
  MatchPhase,
  MatchPreset,
  PlayerAction,
  PlayerRuntime,
  PlayerSlot,
  ProjectileArchetype,
  ProjectileRuntime,
  ProjectileShape,
} from '../types';

export interface NetLobbyState {
  roomCode: string;
  arenaId: ArenaId;
  stocks: number;
  p1CharacterId: string;
  p2CharacterId: string;
  hostReady: boolean;
  guestReady: boolean;
  matchStarted: boolean;
  seed: number;
  matchPreset?: MatchPreset;
}

export interface NetPlayerSnapshot {
  id: PlayerSlot;
  slot: number;
  c: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  f: FacingDirection;
  g: boolean;
  ws: boolean;
  wn?: -1 | 0 | 1;
  ldg: string | null;
  dt?: number;
  ct?: number;
  dp?: number;
  idash?: number;
  lrc?: number;
  lrcd?: number;
  jmp?: number;
  d: number;
  s: number;
  act: PlayerAction;
  anim: SpriteStateName;
  st: number;
  hs: number;
  hsl: number;
  inv: number;
  ddg?: number;
  dcd?: number;
  sc: number;
  ll: number;
  ps: number;
  pt: number;
  pc?: number;
  pax?: number;
  pay?: number;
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

/**
 * Star Host-Authoritative World Snapshot supporting 1v1 up to 3v3 (2..6 ordered slots)
 * plus a deterministic 32-bit FNV-1a stateHash for P2P rollback desync verification.
 */
export interface NetWorldSnapshot {
  tick: number;
  stateHash: number;
  rng?: number;
  phase: MatchPhase;
  outcome: MatchOutcome;
  winnerId: PlayerSlot | null;
  hitstop: number;
  players: NetPlayerSnapshot[];
  projectiles: NetProjectileSnapshot[];
  events: GameplayEvent[];
}

export type NetMessage =
  | { type: 'lobby_sync'; state: NetLobbyState }
  | { type: 'guest_choice'; characterId: string; ready: boolean }
  | { type: 'input'; tick: number; mask: number; slotId?: number }
  | { type: 'snapshot'; snapshot: NetWorldSnapshot }
  | { type: 'ping'; sentAt: number }
  | { type: 'pong'; sentAt: number }
  | { type: 'rematch' }
  | { type: 'return_lobby' };

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function captureWorldSnapshot(
  world: World,
  events: GameplayEvent[]
): NetWorldSnapshot {
  const orderedPlayers = [...world.players].sort((a, b) => a.slotId - b.slotId);
  return {
    tick: world.tick,
    stateHash: world.getStateHash(),
    rng: world.rng.getState(),
    phase: world.phase,
    outcome: world.outcome,
    winnerId: world.winnerId,
    hitstop: world.hitstopTicksRemaining,
    players: orderedPlayers.map((p) => capturePlayer(p)),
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
    slot: p.slotId,
    c: p.characterId,
    x: round1(p.physics.position.x),
    y: round1(p.physics.position.y),
    vx: round1(p.physics.velocity.x),
    vy: round1(p.physics.velocity.y),
    f: p.physics.facing,
    g: p.physics.grounded,
    ws: p.physics.wallSliding,
    wn: p.physics.wallNormalX,
    ldg: p.physics.grabbedLedgeId,
    dt: p.physics.dropThroughTicks,
    ct: p.physics.coyoteTicks,
    dp: p.physics.dashPivotTicks,
    idash: p.physics.initialDashTicks,
    lrc: p.physics.ledgeRegrabCount,
    lrcd: p.physics.ledgeReleaseCooldownTicks,
    jmp: p.physics.jumpsRemaining,
    d: round1(p.combat.damage),
    s: p.combat.stocks,
    act: p.currentAction,
    anim: p.animationState,
    st: p.stateTicks,
    hs: p.combat.hitstunTicks,
    hsl: p.combat.hitstopTicks,
    inv: p.combat.invulnerabilityTicks,
    ddg: p.combat.dodgeTicksRemaining,
    dcd: p.combat.dodgeCooldownTicks,
    sc: p.combat.specialCooldownTicks,
    ll: p.combat.landingLagTicks,
    ps: p.combat.passiveStacks,
    pt: p.combat.passiveTimerTicks,
    pc: p.combat.passiveCooldownTicks,
    pax: round1(p.combat.passiveAnchorX),
    pay: round1(p.combat.passiveAnchorY),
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
 * Applies a Host-authoritative snapshot onto a Peer's local World across 2..6 fighters
 * while preserving previous positions for smooth high-refresh-rate interpolation.
 */
export function applyWorldSnapshot(world: World, snap: NetWorldSnapshot): void {
  world.tick = snap.tick;
  if (snap.rng !== undefined) {
    world.rng.setState(snap.rng);
  }
  world.phase = snap.phase;
  world.outcome = snap.outcome;
  world.winnerId = snap.winnerId;
  world.hitstopTicksRemaining = snap.hitstop;

  const count = Math.min(world.players.length, snap.players.length);
  for (let i = 0; i < count; i++) {
    const src = snap.players[i]!;
    const dst = world.players.find((p) => p.slotId === src.slot) ?? world.players[i]!;

    if (dst.characterId !== src.c) {
      const profile = getFighterProfile(src.c);
      dst.characterId = profile.characterId;
      dst.displayName = profile.displayName;
      dst.profile = profile;
    }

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
    dst.physics.wallSliding = src.ws ?? false;
    dst.physics.wallNormalX = src.wn ?? 0;
    dst.physics.grabbedLedgeId = src.ldg ?? null;
    dst.physics.dropThroughTicks = src.dt ?? 0;
    dst.physics.coyoteTicks = src.ct ?? 0;
    dst.physics.dashPivotTicks = src.dp ?? 0;
    dst.physics.initialDashTicks = src.idash ?? 0;
    dst.physics.ledgeRegrabCount = src.lrc ?? 0;
    dst.physics.ledgeReleaseCooldownTicks = src.lrcd ?? 0;
    dst.physics.jumpsRemaining = src.jmp ?? dst.physics.jumpsRemaining;

    dst.combat.damage = src.d;
    dst.combat.stocks = src.s;
    dst.combat.hitstunTicks = src.hs;
    dst.combat.hitstopTicks = src.hsl ?? 0;
    dst.combat.invulnerabilityTicks = src.inv;
    dst.combat.dodgeTicksRemaining = src.ddg ?? 0;
    dst.combat.dodgeCooldownTicks = src.dcd ?? 0;
    dst.combat.specialCooldownTicks = src.sc;
    dst.combat.landingLagTicks = src.ll ?? 0;
    dst.combat.passiveStacks = src.ps ?? 0;
    dst.combat.passiveTimerTicks = src.pt ?? 0;
    dst.combat.passiveCooldownTicks = src.pc ?? 0;
    dst.combat.passiveAnchorX = src.pax ?? dst.physics.position.x;
    dst.combat.passiveAnchorY = src.pay ?? dst.physics.position.y;
    dst.combat.reflectActiveTicks = src.rf;
    dst.combat.castFlashTicks = src.cf;
    dst.combat.hurtFlashTicks = src.hf;
    dst.combat.landSquashTicks = src.ls;
    dst.combat.respawnPlatformTicks = src.rp;
    dst.combat.respawnCenter.x = src.rcx;
    dst.combat.respawnCenter.y = src.rcy;
    dst.eliminated = src.s <= 0;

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
  'guest_choice',
  'input',
  'snapshot',
  'ping',
  'pong',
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
