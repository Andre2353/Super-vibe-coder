import { ROSTER_IDS } from '../../data/roster';
import { CpuController } from '../ai/CpuController';
import { AudioEngine } from '../audio/AudioEngine';
import { dispatchGameplayEventEffects } from '../effects/GameplayEventDispatcher';
import { ParticleSystem } from '../effects/ParticleSystem';
import { ScreenShake } from '../effects/ScreenShake';
import {
  InputManager,
  createEmptyInputFrame,
  encodeInputMask,
} from '../input/InputManager';
import {
  ReplayPlayer,
  ReplayRecorder,
  type CompactReplayData,
} from '../replay/ReplaySystem';
import { Camera } from '../rendering/Camera';
import { CanvasRenderer } from '../rendering/CanvasRenderer';
import { DebugRenderer } from '../rendering/DebugRenderer';
import { SpriteRenderer } from '../rendering/SpriteRenderer';
import {
  buildTrainingFrameReadout,
  computeTrainingDummyInput,
  createDefaultTrainingLabConfig,
  resetTrainingPositionsAndStocks,
  type TrainingLabConfig,
  type TrainingLabReadout,
} from '../training/TrainingLabController';
import {
  FIXED_DT,
  type ArenaSelectionId,
  type CpuDifficulty,
  type GameplayEvent,
  type MatchHudSnapshot,
} from '../types';
import { GameLoop } from './GameLoop';
import { buildMatchHudSnapshot, stepWorldTick } from './GameState';
import { World, type WorldConfig } from './World';

export interface GameEngineOptions extends WorldConfig {
  canvas: HTMLCanvasElement;
  cpuDifficulty?: CpuDifficulty;
  onHudUpdate?: (snapshot: MatchHudSnapshot) => void;
  onTrainingReadout?: (readout: TrainingLabReadout) => void;
}

/**
 * High-level Canvas 2D Engine facade (Layer B).
 * Completely decoupled from DOM elements outside its target <canvas>; communicates
 * with Layer A HTML/CSS exclusively through throttled MatchHudSnapshots.
 */
export class GameEngine {
  public readonly world: World;
  public readonly audio: AudioEngine;

  private readonly loop: GameLoop;
  private readonly input: InputManager;
  private readonly camera: Camera;
  private readonly renderer: CanvasRenderer;
  private readonly spriteRenderer: SpriteRenderer;
  private readonly debugRenderer: DebugRenderer;
  private readonly particles: ParticleSystem;
  private readonly screenShake: ScreenShake;
  private readonly cpu: CpuController;
  private readonly replayRecorder = new ReplayRecorder();
  private readonly replayPlayer = new ReplayPlayer();

  private readonly onHudUpdate?: (snapshot: MatchHudSnapshot) => void;
  private readonly onTrainingReadout?: (readout: TrainingLabReadout) => void;
  private trainingConfig: TrainingLabConfig = createDefaultTrainingLabConfig();
  private dummyPrevMask = 0;
  private lastP1Mask = 0;
  private lastDummyMask = 0;
  private cpuDifficulty: CpuDifficulty;
  private debugEnabled = false;
  private destroyed = false;
  private lastHudSignature = '';
  private ticksSinceHudPush = 0;

  constructor(options: GameEngineOptions) {
    this.world = new World(options);
    this.audio = new AudioEngine();
    this.input = new InputManager();
    this.camera = new Camera();
    this.renderer = new CanvasRenderer(options.canvas);
    this.spriteRenderer = new SpriteRenderer();
    this.debugRenderer = new DebugRenderer();
    this.particles = new ParticleSystem(this.world.seed ^ 0x10203040);
    this.screenShake = new ScreenShake(this.world.seed ^ 0x50607080);
    this.cpu = new CpuController();
    this.cpuDifficulty = options.cpuDifficulty ?? 'off';
    this.onHudUpdate = options.onHudUpdate;
    this.onTrainingReadout = options.onTrainingReadout;

    this.spriteRenderer.preloadFighters([
      ...ROSTER_IDS,
      ...this.world.players.map((p) => p.characterId),
    ]);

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
    if (this.destroyed) {
      return;
    }
    this.input.attach(window);
    this.world.phase = 'fighting';
    this.processWorldEvents();
    this.loop.start();
    this.pushHudSnapshot(true);
  }

  public pause(): void {
    if (this.destroyed || this.world.phase !== 'fighting') {
      return;
    }
    this.world.phase = 'paused';
    this.loop.pause();
    this.input.clearAll();
    this.pushHudSnapshot(true);
  }

  public resume(): void {
    if (this.destroyed || this.world.phase !== 'paused') {
      return;
    }
    this.world.phase = 'fighting';
    this.loop.resume();
    this.pushHudSnapshot(true);
  }

  public stop(): void {
    this.loop.stop();
    this.input.detach();
  }

  public reset(overrides: Partial<WorldConfig> = {}): void {
    if (this.destroyed) {
      return;
    }
    this.world.reset(overrides);
    this.spriteRenderer.preloadFighters(this.world.players.map((p) => p.characterId));
    this.particles.reset(this.world.seed ^ 0x10203040);
    this.screenShake.reset(this.world.seed ^ 0x50607080);
    this.camera.resetToArena(this.world.arena);
    this.cpu.reset();
    this.dummyPrevMask = 0;
    this.lastP1Mask = 0;
    this.lastDummyMask = 0;
    this.replayPlayer.stop();
    if (this.replayRecorder.isRecording()) {
      this.replayRecorder.start(this.world);
    }
    this.input.clearAll();
    this.loop.reset();
    if (this.loop.isPaused()) {
      this.loop.resume();
    }
    this.processWorldEvents();
    this.pushHudSnapshot(true);
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.loop.destroy();
    this.input.setDebugToggleHandler(null);
    this.input.detach();
    this.audio.destroy();
  }

  public setArena(arenaId: ArenaSelectionId): void {
    this.audio.unlock();
    this.audio.play('select_arena');
    this.reset({ arenaId });
  }

  public setMatchConfig(config: Partial<WorldConfig>): void {
    this.audio.unlock();
    this.reset(config);
  }

  public setDebugEnabled(enabled: boolean): void {
    this.debugEnabled = enabled;
    this.pushHudSnapshot(true);
  }

  public isDebugEnabled(): boolean {
    return this.debugEnabled;
  }

  public setCpuDifficulty(difficulty: CpuDifficulty): void {
    this.cpuDifficulty = difficulty;
    this.cpu.reset();
    this.pushHudSnapshot(true);
  }

  public getCpuDifficulty(): CpuDifficulty {
    return this.cpuDifficulty;
  }

  public setTrainingLabConfig(partial: Partial<TrainingLabConfig>): void {
    const wasEnabled = this.trainingConfig.enabled;
    this.trainingConfig = { ...this.trainingConfig, ...partial };
    if (this.trainingConfig.enabled && (!wasEnabled || partial.showHitboxes !== undefined)) {
      this.debugEnabled = this.trainingConfig.showHitboxes;
    }
    if (!this.trainingConfig.enabled && wasEnabled) {
      this.dummyPrevMask = 0;
      this.debugEnabled = false;
    }
    this.pushHudSnapshot(true);
    this.pushTrainingReadout();
  }

  public getTrainingLabConfig(): TrainingLabConfig {
    return { ...this.trainingConfig };
  }

  public resetTrainingState(): void {
    resetTrainingPositionsAndStocks(this.world, this.trainingConfig.dummyResetDamage);
    this.particles.reset(this.world.seed ^ 0x10203040);
    this.screenShake.reset(this.world.seed ^ 0x50607080);
    this.camera.resetToArena(this.world.arena);
    this.cpu.reset();
    this.dummyPrevMask = 0;
    this.lastP1Mask = 0;
    this.lastDummyMask = 0;
    this.pushHudSnapshot(true);
    this.pushTrainingReadout();
  }

  public startReplayRecording(): void {
    if (this.destroyed || this.replayPlayer.isPlaying()) {
      return;
    }
    this.replayRecorder.start(this.world);
  }

  public stopReplayRecording(): CompactReplayData | null {
    return this.replayRecorder.stop(this.world);
  }

  public isRecordingReplay(): boolean {
    return this.replayRecorder.isRecording();
  }

  public getRecordedReplayTicks(): number {
    return this.replayRecorder.getRecordedTicks();
  }

  public getLastReplay(): CompactReplayData | null {
    return this.replayRecorder.getLastReplay();
  }

  public playReplay(replay: CompactReplayData): boolean {
    if (this.destroyed || replay.ticks.length === 0) {
      return false;
    }
    if (this.replayRecorder.isRecording()) {
      this.replayRecorder.cancel();
    }
    this.reset({
      seed: replay.seed,
      arenaId: replay.arenaSelection,
      fighters: replay.fighters.map((f) => ({ ...f })),
      friendlyFire: replay.friendlyFire,
      dynamicArenas: replay.dynamicArenas,
      stocks: replay.stocks,
    });
    this.replayPlayer.load(replay);
    this.world.phase = 'fighting';
    this.pushHudSnapshot(true);
    return true;
  }

  public stopReplayPlayback(): void {
    this.replayPlayer.stop();
    this.pushHudSnapshot(true);
  }

  public isPlayingReplay(): boolean {
    return this.replayPlayer.isPlaying();
  }

  public getReplayPlaybackProgress(): { tick: number; total: number } {
    return this.replayPlayer.getProgress();
  }

  public getSnapshot(): MatchHudSnapshot {
    return buildMatchHudSnapshot(
      this.world,
      this.debugEnabled,
      this.loop.getFps(),
      this.cpuDifficulty
    );
  }

  private handleFixedUpdate(fixedDt: number): void {
    if (this.world.phase === 'fighting') {
      if (this.replayPlayer.isPlaying()) {
        this.input.clearAll();
        const replayInputs = this.replayPlayer.consumeNextTickInputs();
        if (!replayInputs) {
          this.pushHudSnapshot(true);
        } else {
          this.lastP1Mask = replayInputs[0] ? encodeInputMask(replayInputs[0]) & 0xff : 0;
          this.lastDummyMask = replayInputs[1] ? encodeInputMask(replayInputs[1]) & 0xff : 0;
          stepWorldTick(this.world, replayInputs, fixedDt);
          this.processWorldEvents();
          this.emitRunningEffects();
          this.emitProjectileTrails();
        }
      } else {
        const p1Raw = this.input.consumePlayerFrame(1);
        const p2Raw = this.input.consumePlayerFrame(2);
        const inputs = this.world.players.map((player) => {
          if (this.trainingConfig.enabled && player.id !== 1) {
            const res = computeTrainingDummyInput(
              this.world,
              player,
              this.trainingConfig,
              this.cpu,
              this.dummyPrevMask
            );
            if (player.id === 2) {
              this.dummyPrevMask = res.nextMask;
            }
            return res.frame;
          }
          if (player.controlType === 'cpu') {
            const level =
              player.cpuDifficulty ??
              (this.cpuDifficulty === 'off' ? 'medium' : this.cpuDifficulty);
            return this.cpu.computeInputFrame(this.world, player.id, level);
          }
          if (this.world.players.length === 2 && player.id === 2 && this.cpuDifficulty !== 'off') {
            return this.cpu.computeInputFrame(this.world, player.id, this.cpuDifficulty);
          }
          if (player.humanSlot === 1) return p1Raw;
          if (player.humanSlot === 2) return p2Raw;
          return createEmptyInputFrame();
        });

        this.lastP1Mask = inputs[0] ? encodeInputMask(inputs[0]) & 0xff : 0;
        this.lastDummyMask = inputs[1] ? encodeInputMask(inputs[1]) & 0xff : 0;

        if (this.replayRecorder.isRecording()) {
          this.replayRecorder.recordTick(inputs);
        }

        stepWorldTick(this.world, inputs, fixedDt);

        if (this.trainingConfig.enabled) {
          if (this.trainingConfig.autoResetDummyDamage) {
            for (const p of this.world.players) {
              if (
                p.id !== 1 &&
                p.combat.hitstunTicks === 0 &&
                p.physics.grounded &&
                p.combat.damage !== this.trainingConfig.dummyResetDamage
              ) {
                p.combat.damage = this.trainingConfig.dummyResetDamage;
              }
            }
          }
          const anyOut = this.world.players.some(
            (p) => p.eliminated || p.combat.stocks <= 0
          );
          if (anyOut) {
            resetTrainingPositionsAndStocks(this.world, this.trainingConfig.dummyResetDamage);
            this.cpu.reset();
            this.dummyPrevMask = 0;
          }
        }

        this.processWorldEvents();
        this.emitRunningEffects();
        this.emitProjectileTrails();
      }
    } else {
      this.input.clearAll();
    }

    this.particles.stepTick(this.world.arena, FIXED_DT);
    this.screenShake.stepTick();
    const shake = this.screenShake.getOffset();
    this.camera.setOffset(shake.x, shake.y);

    this.ticksSinceHudPush += 1;
    const cadenceHit = this.ticksSinceHudPush >= 4;
    this.pushHudSnapshot(cadenceHit);
    if (cadenceHit && this.trainingConfig.enabled) {
      this.pushTrainingReadout();
    }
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

  private emitRunningEffects(): void {
    if (this.world.hitstopTicksRemaining > 0) {
      return;
    }
    for (const player of this.world.players) {
      if (player.currentAction === 'run' && player.stateTicks > 0 && player.stateTicks % 11 === 0) {
        this.particles.spawnRunDust(player.physics.position, player.physics.facing);
        this.audio.play('run_step');
      }
    }
  }

  private emitProjectileTrails(): void {
    if (this.world.hitstopTicksRemaining > 0 || this.world.tick % 2 !== 0) {
      return;
    }
    for (const proj of this.world.projectiles) {
      if (!proj.active) continue;
      this.particles.spawnProjectileTrail(proj.position, proj.color);
    }
  }

  private processWorldEvents(): void {
    const events = this.world.drainEvents();
    for (const ev of events) {
      this.dispatchEventEffects(ev);
    }
  }

  private dispatchEventEffects(ev: GameplayEvent): void {
    dispatchGameplayEventEffects(ev, this.world, this.particles, this.screenShake, this.audio);
    if (ev.type === 'match_ended') {
      this.pushHudSnapshot(true);
    }
  }

  private pushHudSnapshot(forceByCadence: boolean): void {
    if (!this.onHudUpdate) {
      return;
    }

    const pSig = this.world.players
      .map(
        (p) =>
          `${p.id}:${p.team}:${p.characterId}:${Math.round(p.combat.damage)}:${p.combat.stocks}:${p.eliminated ? 1 : 0}:${p.combat.specialCooldownTicks > 0 ? 1 : 0}:${p.combat.invulnerabilityTicks > 0 ? 1 : 0}`
      )
      .join(',');
    const sig = `${this.world.phase}|${this.world.outcome ?? ''}|${this.world.arena.id}|${this.world.friendlyFire ? 1 : 0}|${this.debugEnabled}|${this.cpuDifficulty}|${pSig}`;

    if (sig === this.lastHudSignature && !forceByCadence) {
      return;
    }

    this.lastHudSignature = sig;
    this.ticksSinceHudPush = 0;
    this.onHudUpdate(this.getSnapshot());
  }

  private pushTrainingReadout(): void {
    if (!this.onTrainingReadout) {
      return;
    }
    this.onTrainingReadout(
      buildTrainingFrameReadout(
        this.world,
        this.trainingConfig,
        this.lastP1Mask,
        this.lastDummyMask
      )
    );
  }
}
