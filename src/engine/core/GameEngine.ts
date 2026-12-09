import { ROSTER_IDS } from '../../data/roster';
import { CpuController } from '../ai/CpuController';
import { AudioEngine } from '../audio/AudioEngine';
import { ParticleSystem } from '../effects/ParticleSystem';
import { ScreenShake } from '../effects/ScreenShake';
import { InputManager, createEmptyInputFrame } from '../input/InputManager';
import { Camera } from '../rendering/Camera';
import { CanvasRenderer } from '../rendering/CanvasRenderer';
import { DebugRenderer } from '../rendering/DebugRenderer';
import { SpriteRenderer } from '../rendering/SpriteRenderer';
import {
  FIXED_DT,
  type ArenaDefinition,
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

  private readonly onHudUpdate?: (snapshot: MatchHudSnapshot) => void;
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

  public setArena(arenaId: ArenaDefinition['id']): void {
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
      const p1Raw = this.input.consumePlayerFrame(1);
      const p2Raw = this.input.consumePlayerFrame(2);
      const hasHumanP2 = this.world.players.some(
        (p) =>
          p.controlType === 'human' &&
          p.humanSlot === 2 &&
          !(this.world.players.length === 2 && p.id === 2 && this.cpuDifficulty !== 'off')
      );
      // In solo / vs-CPU matches, merge WASD and Arrow keys for P1 so ArrowDown works seamlessly
      const p1Effective = hasHumanP2
        ? p1Raw
        : {
            left: p1Raw.left || p2Raw.left,
            right: p1Raw.right || p2Raw.right,
            up: p1Raw.up || p2Raw.up,
            down: p1Raw.down || p2Raw.down,
            jumpPressed: p1Raw.jumpPressed || p2Raw.jumpPressed,
            downPressed: p1Raw.downPressed || p2Raw.downPressed,
            quickAttackPressed: p1Raw.quickAttackPressed || p2Raw.quickAttackPressed,
            heavyAttackPressed: p1Raw.heavyAttackPressed || p2Raw.heavyAttackPressed,
            specialPressed: p1Raw.specialPressed || p2Raw.specialPressed,
            dodgePressed: p1Raw.dodgePressed || p2Raw.dodgePressed,
          };
      const inputs = this.world.players.map((player) => {
        if (player.controlType === 'cpu') {
          const level = player.cpuDifficulty ?? (this.cpuDifficulty === 'off' ? 'medium' : this.cpuDifficulty);
          return this.cpu.computeInputFrame(this.world, player.id, level);
        }
        if (this.world.players.length === 2 && player.id === 2 && this.cpuDifficulty !== 'off') {
          return this.cpu.computeInputFrame(this.world, player.id, this.cpuDifficulty);
        }
        if (player.humanSlot === 1) return p1Effective;
        if (player.humanSlot === 2) return p2Raw;
        return createEmptyInputFrame();
      });

      stepWorldTick(this.world, inputs, fixedDt);
      this.processWorldEvents();
      this.emitRunningEffects();
      this.emitProjectileTrails();
    } else {
      this.input.clearAll();
    }

    this.particles.stepTick(this.world.arena, FIXED_DT);
    this.screenShake.stepTick();
    const shake = this.screenShake.getOffset();
    this.camera.setOffset(shake.x, shake.y);

    this.ticksSinceHudPush += 1;
    this.pushHudSnapshot(this.ticksSinceHudPush >= 4);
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
    switch (ev.type) {
      case 'match_started':
        this.audio.play('match_start');
        break;
      case 'jump': {
        const player = this.world.players[ev.playerId - 1]!;
        this.particles.spawnJumpBurst(ev.position, ev.isDoubleJump, player.profile.accentColor);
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
        const player = this.world.players[ev.playerId - 1]!;
        this.particles.spawnDodgeTrail(ev.position, player.profile.accentColor);
        this.audio.play('dodge');
        break;
      }
      case 'attack_started': {
        const player = this.world.players[ev.playerId - 1]!;
        const heavy = ev.attackId === 'ground_heavy' || ev.attackId === 'air_heavy';
        this.particles.spawnProjectileBurst(
          { x: ev.position.x - ev.facing * 8, y: ev.position.y - 44 },
          heavy ? '#e8c776' : player.profile.accentColor,
          heavy ? 5 : 3
        );
        if (ev.aerial) {
          this.audio.play('attack_air');
        } else {
          this.audio.play(heavy ? 'attack_heavy' : 'attack_light');
        }
        break;
      }
      case 'hit_landed': {
        const attacker = this.world.getPlayerById(ev.attackerId);
        const heavyHit = ev.launchSpeed >= 440;
        this.particles.spawnHitSparks(ev.contactPoint, ev.launchSpeed, attacker?.profile.accentColor);
        this.screenShake.trigger(
          heavyHit ? Math.min(11, ev.launchSpeed * 0.012) : 2.8,
          heavyHit ? 8 : 4
        );
        this.audio.play('hitstop');
        if (ev.attackId === 'projectile') {
          this.audio.play('projectile_hit');
        } else {
          this.audio.play(heavyHit ? 'hit_heavy' : 'hit_light');
        }
        break;
      }
      case 'special_started': {
        const player = this.world.players[ev.playerId - 1];
        this.audio.play(ev.sfx);
        if (player) {
          if (player.profile.special.behavior === 'blink_strike') {
            this.particles.spawnBlinkDeparture(ev.position, player.profile.accentColor);
          } else {
            this.particles.spawnProjectileBurst(
              { x: ev.position.x + ev.facing * 26, y: ev.position.y - 42 },
              player.profile.accentColor,
              9
            );
          }
          if (player.profile.special.behavior !== 'projectile') {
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
        this.pushHudSnapshot(true);
        break;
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
}
