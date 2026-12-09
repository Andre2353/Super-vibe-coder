import { CpuController } from '../ai/CpuController';
import { AudioEngine } from '../audio/AudioEngine';
import { ParticleSystem } from '../effects/ParticleSystem';
import { ScreenShake } from '../effects/ScreenShake';
import {
  encodeInputMask,
  INPUT_BIT_DODGE,
  INPUT_BIT_DOWN,
  INPUT_BIT_HEAVY,
  INPUT_BIT_LEFT,
  INPUT_BIT_QUICK,
  INPUT_BIT_RIGHT,
  INPUT_BIT_SPECIAL,
  INPUT_BIT_UP,
  InputManager,
} from '../input/InputManager';
import type { NetRole, NetSession } from '../net/NetSession';
import {
  applyWorldSnapshot,
  buildFighterConfigsFromLobby,
  captureWorldSnapshot,
  type NetLobbyState,
  type NetWorldSnapshot,
  type OnlinePlayerSlot,
} from '../net/SnapshotSerializer';
import { Camera } from '../rendering/Camera';
import { CanvasRenderer } from '../rendering/CanvasRenderer';
import { DebugRenderer } from '../rendering/DebugRenderer';
import { SpriteRenderer } from '../rendering/SpriteRenderer';
import {
  FIXED_DT,
  type GameplayEvent,
  type MatchHudSnapshot,
  type PlayerInputFrame,
} from '../types';
import { GameLoop } from './GameLoop';
import { buildMatchHudSnapshot, stepWorldTick } from './GameState';
import { World } from './World';

export interface OnlineGameEngineOptions {
  canvas: HTMLCanvasElement;
  role: Exclude<NetRole, 'none'>;
  session: NetSession;
  lobby: NetLobbyState;
  onHudUpdate?: (snapshot: MatchHudSnapshot) => void;
}

function encodeEdgeMask(frame: PlayerInputFrame): number {
  let edge = 0;
  if (frame.jumpPressed) edge |= INPUT_BIT_UP;
  if (frame.downPressed) edge |= INPUT_BIT_DOWN;
  if (frame.quickAttackPressed) edge |= INPUT_BIT_QUICK;
  if (frame.heavyAttackPressed) edge |= INPUT_BIT_HEAVY;
  if (frame.specialPressed) edge |= INPUT_BIT_SPECIAL;
  if (frame.dodgePressed) edge |= INPUT_BIT_DODGE;
  return edge;
}

function decodeRemoteInput(mask: number, edgeMask: number): PlayerInputFrame {
  return {
    left: (mask & INPUT_BIT_LEFT) !== 0,
    right: (mask & INPUT_BIT_RIGHT) !== 0,
    up: (mask & INPUT_BIT_UP) !== 0,
    down: (mask & INPUT_BIT_DOWN) !== 0,
    jumpPressed: (edgeMask & INPUT_BIT_UP) !== 0,
    downPressed: (edgeMask & INPUT_BIT_DOWN) !== 0,
    quickAttackPressed: (edgeMask & INPUT_BIT_QUICK) !== 0,
    heavyAttackPressed: (edgeMask & INPUT_BIT_HEAVY) !== 0,
    specialPressed: (edgeMask & INPUT_BIT_SPECIAL) !== 0,
    dodgePressed: (edgeMask & INPUT_BIT_DODGE) !== 0,
  };
}

/**
 * Host-Authoritative Canvas 2D Engine facade for `/online` P2P matches (1v1 & 2v2, up to 4 players).
 * - Host runs deterministic 60 Hz simulation (with CPU fill for empty/dropped slots) and streams
 *   30 Hz snapshots with backpressure protection.
 * - Guests send delta-driven input bitmasks + edge latches (never dropping attacks/jumps) and
 *   render smoothly interpolated snapshots at full monitor refresh rate.
 */
export class OnlineGameEngine {
  public readonly world: World;
  public readonly audio: AudioEngine;

  private readonly role: Exclude<NetRole, 'none'>;
  private readonly session: NetSession;
  private readonly loop: GameLoop;
  private readonly input: InputManager;
  private readonly cpu: CpuController;
  private readonly camera: Camera;
  private readonly renderer: CanvasRenderer;
  private readonly spriteRenderer: SpriteRenderer;
  private readonly debugRenderer: DebugRenderer;
  private readonly particles: ParticleSystem;
  private readonly screenShake: ScreenShake;
  private readonly onHudUpdate?: (snapshot: MatchHudSnapshot) => void;

  private guestTickCounter = 0;
  private lastGuestSentMask = -1;
  private ticksSinceGuestSend = 0;
  private lastAppliedSnapshotTick = -1;
  private lastSnapshotArrivedMs = 0;
  private snapshotIntervalMs = 34;

  private queuedHostEvents: GameplayEvent[] = [];
  private debugEnabled = false;
  private destroyed = false;
  private ticksSinceHudPush = 0;

  constructor(options: OnlineGameEngineOptions) {
    this.role = options.role;
    this.session = options.session;
    this.onHudUpdate = options.onHudUpdate;

    const fighters = buildFighterConfigsFromLobby(options.lobby);
    this.world = new World({
      seed: options.lobby.seed,
      arenaId: options.lobby.arenaId,
      fighters,
      friendlyFire: options.lobby.friendlyFire,
      stocks: options.lobby.stocks,
    });
    this.audio = new AudioEngine();
    this.input = new InputManager();
    this.cpu = new CpuController();
    this.camera = new Camera();
    this.renderer = new CanvasRenderer(options.canvas);
    this.spriteRenderer = new SpriteRenderer();
    this.debugRenderer = new DebugRenderer();
    this.particles = new ParticleSystem(this.world.seed ^ 0x10203040);
    this.screenShake = new ScreenShake(this.world.seed ^ 0x50607080);

    // Preload only active match fighters for instant startup over internet links
    this.spriteRenderer.preloadFighters(this.world.players.map((p) => p.characterId));
    this.camera.resetToArena(this.world.arena);
    this.input.setDebugToggleHandler(() => {
      this.setDebugEnabled(!this.debugEnabled);
    });

    this.loop = new GameLoop({
      onFixedUpdate: (dt) => this.handleFixedUpdate(dt),
      onRender: (alpha, fps) => this.handleRender(alpha, fps),
    });
  }

  public start(): void {
    if (this.destroyed) return;
    this.input.attach(window);
    this.world.phase = 'fighting';
    this.lastSnapshotArrivedMs = performance.now();
    this.loop.start();
    this.pushHudSnapshot();
  }

  public promoteSlotToCpu(slot: OnlinePlayerSlot): void {
    if (this.role !== 'host') return;
    const player = this.world.getPlayerById(slot);
    if (!player) return;
    player.controlType = 'cpu';
    player.cpuDifficulty = 'medium';
    player.humanSlot = undefined;
  }

  public resetMatch(lobby: NetLobbyState): void {
    if (this.destroyed) return;
    const fighters = buildFighterConfigsFromLobby(lobby);
    this.world.reset({
      seed: lobby.seed,
      arenaId: lobby.arenaId,
      fighters,
      friendlyFire: lobby.friendlyFire,
      stocks: lobby.stocks,
    });
    this.spriteRenderer.preloadFighters(this.world.players.map((p) => p.characterId));
    this.cpu.reset();
    this.lastGuestSentMask = -1;
    this.ticksSinceGuestSend = 0;
    this.lastAppliedSnapshotTick = -1;
    this.lastSnapshotArrivedMs = performance.now();
    this.snapshotIntervalMs = 34;
    this.queuedHostEvents = [];
    this.particles.reset(this.world.seed ^ 0x10203040);
    this.screenShake.reset(this.world.seed ^ 0x50607080);
    this.camera.resetToArena(this.world.arena);
    this.input.clearAll();
    if (this.role === 'host') {
      const events = this.world.drainEvents();
      this.dispatchEvents(events);
      this.session.sendHostSnapshot(captureWorldSnapshot(this.world, events), false);
    }
    this.pushHudSnapshot();
  }

  public applyRemoteSnapshot(snapshot: NetWorldSnapshot): void {
    if (this.destroyed || this.role !== 'guest') return;
    // Ignore stale out-of-order packets arriving over unreliable WebRTC DataChannel
    // (Allow reset when tick wraps back to <= 2 on rematch)
    if (snapshot.tick <= this.lastAppliedSnapshotTick && snapshot.tick > 2) {
      return;
    }

    const now = performance.now();
    if (this.lastSnapshotArrivedMs > 0 && snapshot.tick > this.lastAppliedSnapshotTick) {
      const deltaMs = now - this.lastSnapshotArrivedMs;
      if (deltaMs >= 10 && deltaMs <= 140) {
        this.snapshotIntervalMs = Math.min(
          110,
          Math.max(18, this.snapshotIntervalMs * 0.78 + deltaMs * 0.22)
        );
      }
    }
    this.lastSnapshotArrivedMs = now;
    this.lastAppliedSnapshotTick = snapshot.tick;

    const prevPhase = this.world.phase;
    applyWorldSnapshot(this.world, snapshot);
    this.dispatchEvents(snapshot.events);

    if (prevPhase !== this.world.phase || snapshot.phase === 'finished') {
      this.pushHudSnapshot();
    }
  }

  public setDebugEnabled(enabled: boolean): void {
    this.debugEnabled = enabled;
    this.pushHudSnapshot();
  }

  public isDebugEnabled(): boolean {
    return this.debugEnabled;
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.loop.destroy();
    this.input.setDebugToggleHandler(null);
    this.input.detach();
    this.audio.destroy();
  }

  private handleFixedUpdate(fixedDt: number): void {
    if (this.role === 'host') {
      this.stepHostTick(fixedDt);
    } else {
      this.stepGuestTick();
    }

    this.particles.stepTick(this.world.arena, FIXED_DT);
    this.screenShake.stepTick();
    const shake = this.screenShake.getOffset();
    this.camera.setOffset(shake.x, shake.y);

    if (this.world.tick % 2 === 0 && this.world.hitstopTicksRemaining === 0) {
      for (const proj of this.world.projectiles) {
        if (proj.active) this.particles.spawnProjectileTrail(proj.position, proj.color);
      }
    }

    this.ticksSinceHudPush += 1;
    if (this.ticksSinceHudPush >= 4) {
      this.pushHudSnapshot();
    }
  }

  private stepHostTick(fixedDt: number): void {
    if (this.world.phase === 'fighting') {
      const localP1 = this.consumeMergedLocalInput();
      const inputs = this.world.players.map((player) => {
        if (player.id === 1) {
          return localP1;
        }
        if (player.controlType === 'cpu') {
          return this.cpu.computeInputFrame(
            this.world,
            player.id,
            player.cpuDifficulty ?? 'medium'
          );
        }
        const remote = this.session.consumeRemoteInput(player.id as OnlinePlayerSlot);
        return decodeRemoteInput(remote.mask, remote.edgeMask);
      });

      stepWorldTick(this.world, inputs, fixedDt);
      const events = this.world.drainEvents();
      this.dispatchEvents(events);
      this.queuedHostEvents.push(...events);
    }

    const hasImportantEvents =
      this.queuedHostEvents.length > 0 || this.world.phase === 'finished';
    const shouldSend = this.world.tick % 2 === 0 || hasImportantEvents;

    if (shouldSend) {
      const snap = captureWorldSnapshot(this.world, this.queuedHostEvents);
      this.queuedHostEvents = [];
      // Routine snapshots without events are droppable under WebRTC buffer congestion
      this.session.sendHostSnapshot(snap, !hasImportantEvents);
    }
  }

  private stepGuestTick(): void {
    this.guestTickCounter += 1;
    this.ticksSinceGuestSend += 1;
    const localInput = this.consumeMergedLocalInput();
    const mask = encodeInputMask(localInput);
    const edgeMask = encodeEdgeMask(localInput);

    // Delta-driven dispatch: send immediately on any change/press, otherwise 15 Hz keepalive
    if (mask !== this.lastGuestSentMask || edgeMask !== 0 || this.ticksSinceGuestSend >= 4) {
      this.lastGuestSentMask = mask;
      this.ticksSinceGuestSend = 0;
      this.session.sendGuestInput(this.guestTickCounter, mask, edgeMask);
    }
  }

  /**
   * Allows the local player on `/online` to use either WASD+F/G/H+Shift
   * OR Arrows+J/K/L+Enter seamlessly regardless of slot (P1..P4).
   */
  private consumeMergedLocalInput(): PlayerInputFrame {
    const a = this.input.consumePlayerFrame(1);
    const b = this.input.consumePlayerFrame(2);
    return {
      left: a.left || b.left,
      right: a.right || b.right,
      up: a.up || b.up,
      down: a.down || b.down,
      jumpPressed: a.jumpPressed || b.jumpPressed,
      downPressed: a.downPressed || b.downPressed,
      quickAttackPressed: a.quickAttackPressed || b.quickAttackPressed,
      heavyAttackPressed: a.heavyAttackPressed || b.heavyAttackPressed,
      specialPressed: a.specialPressed || b.specialPressed,
      dodgePressed: a.dodgePressed || b.dodgePressed,
    };
  }

  private handleRender(alpha: number, fps: number): void {
    let renderAlpha = alpha;
    if (this.role === 'guest') {
      const elapsed = performance.now() - this.lastSnapshotArrivedMs;
      renderAlpha = Math.min(1, Math.max(0, elapsed / this.snapshotIntervalMs));
    }

    this.renderer.renderFrame(
      this.world,
      this.camera,
      this.spriteRenderer,
      this.particles,
      this.debugRenderer,
      renderAlpha,
      fps,
      this.debugEnabled
    );
  }

  private dispatchEvents(events: readonly GameplayEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'match_started':
          this.audio.play('match_start');
          break;
        case 'jump': {
          const p = this.world.getPlayerById(ev.playerId);
          if (p) {
            this.particles.spawnJumpBurst(ev.position, ev.isDoubleJump, p.profile.accentColor);
          }
          this.audio.play(ev.isDoubleJump ? 'double_jump' : 'jump');
          break;
        }
        case 'land':
          if (ev.impactSpeed > 150) {
            this.particles.spawnLandDust(ev.position, ev.impactSpeed);
            this.audio.play('landing');
          }
          break;
        case 'dodge': {
          const p = this.world.getPlayerById(ev.playerId);
          if (p) {
            this.particles.spawnDodgeTrail(ev.position, p.profile.accentColor);
          }
          this.audio.play('dodge');
          break;
        }
        case 'attack_started': {
          const p = this.world.getPlayerById(ev.playerId);
          const heavy = ev.attackId === 'ground_heavy' || ev.attackId === 'air_heavy';
          if (p) {
            this.particles.spawnProjectileBurst(
              { x: ev.position.x - ev.facing * 8, y: ev.position.y - 44 },
              heavy ? '#e8c776' : p.profile.accentColor,
              heavy ? 5 : 3
            );
          }
          this.audio.play(ev.aerial ? 'attack_air' : heavy ? 'attack_heavy' : 'attack_light');
          break;
        }
        case 'special_started': {
          const p = this.world.getPlayerById(ev.playerId);
          this.audio.play(ev.sfx);
          if (p) {
            if (p.profile.special.behavior === 'blink_strike') {
              this.particles.spawnBlinkDeparture(ev.position, p.profile.accentColor);
            } else {
              this.particles.spawnProjectileBurst(
                { x: ev.position.x + ev.facing * 26, y: ev.position.y - 42 },
                p.profile.accentColor,
                9
              );
            }
            if (p.profile.special.behavior !== 'projectile') {
              this.screenShake.trigger(2.6, 4);
            }
          }
          break;
        }
        case 'projectile_spawned':
          this.particles.spawnProjectileBurst(ev.position, ev.color, 6);
          break;
        case 'projectile_clashed':
          this.particles.spawnProjectileBurst(ev.position, ev.color, 12);
          this.audio.play('projectile_clash');
          break;
        case 'projectile_reflected':
          this.particles.spawnReflectFlash(ev.position);
          this.screenShake.trigger(4.5, 6);
          this.audio.play('projectile_reflect');
          break;
        case 'projectile_expired':
          this.particles.spawnProjectileBurst(ev.position, ev.color, 8);
          break;
        case 'hit_landed': {
          const attacker = this.world.getPlayerById(ev.attackerId);
          const heavy = ev.launchSpeed >= 440;
          this.particles.spawnHitSparks(ev.contactPoint, ev.launchSpeed, attacker?.profile.accentColor);
          this.screenShake.trigger(heavy ? Math.min(11, ev.launchSpeed * 0.012) : 2.8, heavy ? 8 : 4);
          this.audio.play('hitstop');
          this.audio.play(ev.attackId === 'projectile' ? 'projectile_hit' : heavy ? 'hit_heavy' : 'hit_light');
          break;
        }
        case 'ko':
          this.particles.spawnKoExplosion(ev.position, ev.blastDirection);
          this.screenShake.trigger(16, 16);
          this.audio.play('ko_blast');
          break;
        case 'respawn':
          this.audio.play('respawn');
          break;
        case 'match_ended':
          this.audio.play('victory');
          break;
      }
    }
  }

  private pushHudSnapshot(): void {
    if (!this.onHudUpdate) return;
    this.ticksSinceHudPush = 0;
    this.onHudUpdate(
      buildMatchHudSnapshot(this.world, this.debugEnabled, this.loop.getFps(), 'off')
    );
  }
}
