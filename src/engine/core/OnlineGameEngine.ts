import { ROSTER_IDS } from '../../data/roster';
import { AudioEngine } from '../audio/AudioEngine';
import { ParticleSystem } from '../effects/ParticleSystem';
import { ScreenShake } from '../effects/ScreenShake';
import {
  decodeInputMask,
  encodeInputMask,
  InputManager,
} from '../input/InputManager';
import type { NetRole, NetSession } from '../net/NetSession';
import {
  applyWorldSnapshot,
  captureWorldSnapshot,
  type NetLobbyState,
  type NetWorldSnapshot,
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

/**
 * Host-Authoritative Canvas 2D Engine facade for `/online` P2P matches.
 * Host runs deterministic 60Hz simulation and streams 30Hz snapshots;
 * Guest sends 60Hz input bitmasks and renders interpolated snapshots.
 */
export class OnlineGameEngine {
  public readonly world: World;
  public readonly audio: AudioEngine;

  private readonly role: Exclude<NetRole, 'none'>;
  private readonly session: NetSession;
  private readonly loop: GameLoop;
  private readonly input: InputManager;
  private readonly camera: Camera;
  private readonly renderer: CanvasRenderer;
  private readonly spriteRenderer: SpriteRenderer;
  private readonly debugRenderer: DebugRenderer;
  private readonly particles: ParticleSystem;
  private readonly screenShake: ScreenShake;
  private readonly onHudUpdate?: (snapshot: MatchHudSnapshot) => void;

  private prevRemoteMask = 0;
  private guestTickCounter = 0;
  private queuedHostEvents: GameplayEvent[] = [];
  private debugEnabled = false;
  private destroyed = false;
  private ticksSinceHudPush = 0;

  constructor(options: OnlineGameEngineOptions) {
    this.role = options.role;
    this.session = options.session;
    this.onHudUpdate = options.onHudUpdate;

    this.world = new World({
      seed: options.lobby.seed,
      arenaId: options.lobby.arenaId,
      p1CharacterId: options.lobby.p1CharacterId,
      p2CharacterId: options.lobby.p2CharacterId,
      stocks: options.lobby.stocks,
    });
    this.audio = new AudioEngine();
    this.input = new InputManager();
    this.camera = new Camera();
    this.renderer = new CanvasRenderer(options.canvas);
    this.spriteRenderer = new SpriteRenderer();
    this.debugRenderer = new DebugRenderer();
    this.particles = new ParticleSystem(this.world.seed ^ 0x10203040);
    this.screenShake = new ScreenShake(this.world.seed ^ 0x50607080);

    this.spriteRenderer.preloadFighters([...ROSTER_IDS]);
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
    this.loop.start();
    this.pushHudSnapshot();
  }

  public resetMatch(lobby: NetLobbyState): void {
    if (this.destroyed) return;
    this.world.reset({
      seed: lobby.seed,
      arenaId: lobby.arenaId,
      p1CharacterId: lobby.p1CharacterId,
      p2CharacterId: lobby.p2CharacterId,
      stocks: lobby.stocks,
    });
    this.prevRemoteMask = 0;
    this.queuedHostEvents = [];
    this.particles.reset(this.world.seed ^ 0x10203040);
    this.screenShake.reset(this.world.seed ^ 0x50607080);
    this.camera.resetToArena(this.world.arena);
    this.input.clearAll();
    if (this.role === 'host') {
      const events = this.world.drainEvents();
      this.dispatchEvents(events);
      this.session.sendHostSnapshot(captureWorldSnapshot(this.world, events));
    }
    this.pushHudSnapshot();
  }

  public applyRemoteSnapshot(snapshot: NetWorldSnapshot): void {
    if (this.destroyed || this.role !== 'guest') return;
    applyWorldSnapshot(this.world, snapshot);
    this.dispatchEvents(snapshot.events);
    this.pushHudSnapshot();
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
      const remoteMask = this.session.getLatestRemoteInputMask();
      const remoteP2 = decodeInputMask(remoteMask, this.prevRemoteMask);
      this.prevRemoteMask = remoteMask;

      stepWorldTick(this.world, [localP1, remoteP2], fixedDt);
      const events = this.world.drainEvents();
      this.dispatchEvents(events);
      this.queuedHostEvents.push(...events);
    }

    // Stream compact snapshots to Guest at 30Hz (every 2 ticks) or immediately on important events
    const shouldSend =
      this.world.tick % 2 === 0 ||
      this.queuedHostEvents.length > 0 ||
      this.world.phase === 'finished';

    if (shouldSend) {
      const snap = captureWorldSnapshot(this.world, this.queuedHostEvents);
      this.queuedHostEvents = [];
      this.session.sendHostSnapshot(snap);
    }
  }

  private stepGuestTick(): void {
    this.guestTickCounter += 1;
    const localInput = this.consumeMergedLocalInput();
    const mask = encodeInputMask(localInput);
    this.session.sendGuestInput(this.guestTickCounter, mask);
  }

  /**
   * Allows the local player on `/online` to use either WASD+F/G/H+Shift
   * OR Arrows+J/K/L+Enter seamlessly regardless of being Host or Guest.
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
    this.renderer.renderFrame(
      this.world,
      this.camera,
      this.spriteRenderer,
      this.particles,
      this.debugRenderer,
      this.role === 'guest' ? 1 : alpha,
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
          const p = this.world.players[ev.playerId - 1]!;
          this.particles.spawnJumpBurst(ev.position, ev.isDoubleJump, p.profile.accentColor);
          this.audio.play(ev.isDoubleJump ? 'double_jump' : 'jump');
          break;
        }
        case 'wall_jump': {
          const p = this.world.players[ev.playerId - 1];
          if (p) {
            this.particles.spawnJumpBurst(ev.position, true, p.profile.accentColor);
          }
          this.audio.play('double_jump');
          break;
        }
        case 'ledge_grab': {
          this.particles.spawnLandDust(ev.position, 220);
          this.audio.play('landing');
          break;
        }
        case 'land':
          if (ev.impactSpeed > 150) {
            this.particles.spawnLandDust(ev.position, ev.impactSpeed);
            this.audio.play('landing');
          }
          break;
        case 'dodge': {
          const p = this.world.players[ev.playerId - 1]!;
          this.particles.spawnDodgeTrail(ev.position, p.profile.accentColor);
          this.audio.play('dodge');
          break;
        }
        case 'attack_started': {
          const p = this.world.players[ev.playerId - 1]!;
          const heavy = ev.attackId === 'ground_heavy' || ev.attackId === 'air_heavy';
          this.particles.spawnSlashArc(ev.position, ev.facing, heavy, p.profile.accentColor);
          this.audio.play(ev.aerial ? 'attack_air' : heavy ? 'attack_heavy' : 'attack_light');
          break;
        }
        case 'special_started': {
          const p = this.world.players[ev.playerId - 1];
          this.audio.play(ev.sfx);
          if (p) {
            this.particles.spawnProjectileBurst(
              { x: ev.position.x + ev.facing * 26, y: ev.position.y - 42 },
              p.profile.accentColor,
              10
            );
            if (p.profile.special.behavior !== 'projectile') {
              this.particles.spawnSlashArc(ev.position, ev.facing, true, p.profile.accentColor);
              this.screenShake.trigger(3.5, 5);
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
          const heavy = ev.launchSpeed >= 480;
          this.particles.spawnHitSparks(ev.contactPoint, ev.launchSpeed);
          this.screenShake.trigger(heavy ? Math.min(14, ev.launchSpeed * 0.013) : 3.5, heavy ? 10 : 5);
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
