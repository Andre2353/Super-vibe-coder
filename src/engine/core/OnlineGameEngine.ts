import { ROSTER_IDS } from '../../data/roster';
import { CpuController } from '../ai/CpuController';
import { AudioEngine } from '../audio/AudioEngine';
import { dispatchGameplayEventEffects } from '../effects/GameplayEventDispatcher';
import { ParticleSystem } from '../effects/ParticleSystem';
import { ScreenShake } from '../effects/ScreenShake';
import {
  createEmptyInputFrame,
  decodeInputMask,
  encodeInputMask,
  InputManager,
} from '../input/InputManager';
import type { NetRole, NetSession } from '../net/NetSession';
import { RollbackManager } from '../net/RollbackManager';
import {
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
import { buildPresetFighterConfigs } from './TeamConfig';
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
  private readonly cpu = new CpuController();
  private readonly rollback = new RollbackManager();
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

    const fighters = buildPresetFighterConfigs(
      options.lobby.matchPreset ?? '1v1',
      options.lobby.p1CharacterId,
      options.lobby.p2CharacterId,
      'off'
    );
    const targetArena = options.lobby.resolvedArenaId ?? options.lobby.arenaId;
    this.world = new World({
      seed: options.lobby.seed,
      arenaId: targetArena,
      fighters,
      stocks: options.lobby.stocks,
      dynamicArenas: options.lobby.dynamicArenas ?? false,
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
    const fighters = buildPresetFighterConfigs(
      lobby.matchPreset ?? '1v1',
      lobby.p1CharacterId,
      lobby.p2CharacterId,
      'off'
    );
    const targetArena = lobby.resolvedArenaId ?? lobby.arenaId;
    this.world.reset({
      seed: lobby.seed,
      arenaId: targetArena,
      fighters,
      stocks: lobby.stocks,
      dynamicArenas: lobby.dynamicArenas ?? false,
    });
    this.prevRemoteMask = 0;
    this.guestTickCounter = 0;
    this.queuedHostEvents = [];
    this.cpu.reset();
    this.rollback.reset();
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
    this.rollback.reconcileWithHostSnapshot(
      this.world,
      snapshot,
      2,
      this.guestTickCounter,
      FIXED_DT
    );
    this.dispatchEvents(snapshot.events);
    this.pushHudSnapshot();
  }

  public getRollbackTelemetry() {
    return this.rollback.getTelemetry();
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
    this.cpu.reset();
    this.rollback.reset();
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

      const inputs: PlayerInputFrame[] = this.world.players.map((p) => {
        if (p.controlType === 'human' && p.humanSlot === 1) return localP1;
        if (p.controlType === 'human' && p.humanSlot === 2) return remoteP2;
        if (p.controlType === 'cpu') {
          return this.cpu.computeInputFrame(this.world, p.id, p.cpuDifficulty ?? 'medium');
        }
        return createEmptyInputFrame();
      });

      stepWorldTick(this.world, inputs, fixedDt);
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
    const localInput = this.consumeMergedLocalInput();
    const mask = encodeInputMask(localInput);
    this.guestTickCounter += 1;
    this.rollback.recordLocalInput(this.guestTickCounter, mask);
    this.session.sendGuestInput(this.guestTickCounter, mask);

    if (this.world.phase === 'fighting') {
      const neutral = createEmptyInputFrame();
      const predictedFrames: PlayerInputFrame[] = this.world.players.map((p) => {
        if (p.controlType === 'human' && p.humanSlot === 2) return localInput;
        if (p.controlType === 'cpu') {
          return this.cpu.computeInputFrame(this.world, p.id, p.cpuDifficulty ?? 'medium');
        }
        return neutral;
      });
      stepWorldTick(this.world, predictedFrames, FIXED_DT);
      // Authoritative events arrive on Host snapshot to avoid duplicate hitstop/VFX/audio.
      this.world.drainEvents();
    }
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
      alpha,
      fps,
      this.debugEnabled
    );
  }

  private dispatchEvents(events: readonly GameplayEvent[]): void {
    for (const ev of events) {
      dispatchGameplayEventEffects(ev, this.world, this.particles, this.screenShake, this.audio);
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
