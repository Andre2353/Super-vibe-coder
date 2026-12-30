import { ARENA_POWERUP_META } from '../arena/DynamicArenaSystem';
import type { AudioEngine } from '../audio/AudioEngine';
import type { World } from '../core/World';
import type { GameplayEvent } from '../types';
import type { ParticleSystem } from './ParticleSystem';
import type { ScreenShake } from './ScreenShake';

/**
 * Shared VFX & procedural audio dispatcher for both local (`GameEngine`)
 * and networked (`OnlineGameEngine`) engines. Safely guards player lookups
 * without non-null assertions so partial/reconciled snapshots never throw.
 */
export function dispatchGameplayEventEffects(
  ev: GameplayEvent,
  world: World,
  particles: ParticleSystem,
  screenShake: ScreenShake,
  audio: AudioEngine
): void {
  switch (ev.type) {
    case 'match_started':
      audio.play('match_start');
      break;
    case 'jump': {
      const player = world.players[ev.playerId - 1];
      if (player) {
        particles.spawnJumpBurst(ev.position, ev.isDoubleJump, player.profile.accentColor);
      }
      audio.play(ev.isDoubleJump ? 'double_jump' : 'jump');
      break;
    }
    case 'wall_jump': {
      const player = world.players[ev.playerId - 1];
      if (player) {
        particles.spawnJumpBurst(ev.position, true, player.profile.accentColor);
      }
      audio.play('double_jump');
      break;
    }
    case 'ledge_grab': {
      particles.spawnLandDust(ev.position, 220);
      if (ev.trumpedPlayerId !== null) {
        particles.spawnProjectileBurst(ev.position, '#ffd166', 10);
        audio.play('ledge_trump');
      } else {
        audio.play('landing');
      }
      break;
    }
    case 'land':
      if (ev.impactSpeed > 150) {
        particles.spawnLandDust(ev.position, ev.impactSpeed);
        audio.play('landing');
      }
      break;
    case 'dodge': {
      const player = world.players[ev.playerId - 1];
      if (player) {
        particles.spawnDodgeTrail(ev.position, player.profile.accentColor);
      }
      audio.play('dodge');
      break;
    }
    case 'attack_started': {
      const player = world.players[ev.playerId - 1];
      const heavy = ev.attackId === 'ground_heavy' || ev.attackId === 'air_heavy';
      if (player) {
        particles.spawnSlashArc(ev.position, ev.facing, heavy, player.profile.accentColor);
      }
      audio.play(ev.aerial ? 'attack_air' : heavy ? 'attack_heavy' : 'attack_light');
      break;
    }
    case 'special_started': {
      const player = world.players[ev.playerId - 1];
      audio.play(ev.sfx);
      if (player) {
        particles.spawnProjectileBurst(
          { x: ev.position.x + ev.facing * 26, y: ev.position.y - 42 },
          player.profile.accentColor,
          10
        );
        if (player.profile.special.behavior !== 'projectile') {
          particles.spawnSlashArc(ev.position, ev.facing, true, player.profile.accentColor);
          screenShake.trigger(3.5, 5);
        }
      }
      break;
    }
    case 'projectile_spawned':
      particles.spawnProjectileBurst(ev.position, ev.color, 6);
      break;
    case 'projectile_clashed':
      particles.spawnProjectileBurst(ev.position, ev.color, 12);
      audio.play('projectile_clash');
      break;
    case 'projectile_reflected':
      particles.spawnReflectFlash(ev.position);
      screenShake.trigger(4.5, 6);
      audio.play('projectile_reflect');
      break;
    case 'projectile_expired':
      particles.spawnProjectileBurst(ev.position, ev.color, 8);
      break;
    case 'hazard_warning':
      audio.play('hazard_warning');
      break;
    case 'powerup_pickup':
      particles.spawnProjectileBurst(ev.position, ARENA_POWERUP_META[world.arena.id].color, 12);
      audio.play('powerup_pickup');
      break;
    case 'hit_landed': {
      const heavyHit = ev.launchSpeed >= 480;
      particles.spawnHitSparks(ev.contactPoint, ev.launchSpeed);
      screenShake.trigger(
        heavyHit ? Math.min(14, ev.launchSpeed * 0.013) : 3.5,
        heavyHit ? 10 : 5
      );
      audio.play('hitstop');
      audio.play(
        ev.attackId === 'projectile'
          ? 'projectile_hit'
          : heavyHit
            ? 'hit_heavy'
            : 'hit_light'
      );
      break;
    }
    case 'ko': {
      particles.spawnKoExplosion(ev.position, ev.blastDirection);
      if (ev.cause === 'lava' || ev.cause === 'overheat') {
        particles.spawnProjectileBurst(ev.position, '#ff7b36', 12);
      } else if (ev.cause === 'pendulum') {
        particles.spawnProjectileBurst(ev.position, '#ffd166', 12);
      } else if (ev.cause === 'minion') {
        particles.spawnProjectileBurst(ev.position, '#b48cff', 10);
      }
      screenShake.trigger(ev.killerId ? 17 : 16, 16);
      audio.play('ko_blast');
      break;
    }
    case 'respawn':
      audio.play('respawn');
      break;
    case 'match_ended':
      audio.play('victory');
      break;
  }
}
