import { SeededRng } from '../core/SeededRng';
import type { ArenaDefinition, FacingDirection, Vector2 } from '../types';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  layer: 'bg' | 'fg';
}

interface SlashArc {
  active: boolean;
  x: number;
  y: number;
  facing: FacingDirection;
  radius: number;
  heavy: boolean;
  color: string;
  life: number;
  maxLife: number;
}

interface ImpactRing {
  active: boolean;
  x: number;
  y: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
}

const PARTICLE_POOL_SIZE = 260;
const SLASH_POOL_SIZE = 16;
const IMPACT_RING_POOL_SIZE = 12;

/**
 * Pooled cosmetic pixel-art particle & slash-arc system.
 * Uses its own SeededRng so visuals never perturb authoritative combat state.
 */
export class ParticleSystem {
  private readonly rng: SeededRng;
  private readonly pool: Particle[] = [];
  private readonly slashes: SlashArc[] = [];
  private readonly rings: ImpactRing[] = [];
  private ambientTimer = 0;

  constructor(seed = 0x77fa1234) {
    this.rng = new SeededRng(seed);
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.pool.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        gravity: 0,
        size: 4,
        life: 0,
        maxLife: 1,
        color: '#ffffff',
        layer: 'fg',
      });
    }
    for (let i = 0; i < SLASH_POOL_SIZE; i++) {
      this.slashes.push({
        active: false,
        x: 0,
        y: 0,
        facing: 1,
        radius: 36,
        heavy: false,
        color: '#e8c776',
        life: 0,
        maxLife: 1,
      });
    }
    for (let i = 0; i < IMPACT_RING_POOL_SIZE; i++) {
      this.rings.push({
        active: false,
        x: 0,
        y: 0,
        maxRadius: 28,
        color: '#ffffff',
        life: 0,
        maxLife: 1,
      });
    }
  }

  public reset(seed = 0x77fa1234): void {
    this.rng.setState(seed);
    this.ambientTimer = 0;
    for (const p of this.pool) p.active = false;
    for (const s of this.slashes) s.active = false;
    for (const r of this.rings) r.active = false;
  }

  public spawnRunDust(feet: Vector2, facing: FacingDirection): void {
    for (let i = 0; i < 2; i++) {
      this.emit({
        x: feet.x - facing * 10 + this.rng.nextRange(-4, 4),
        y: feet.y - 3,
        vx: -facing * this.rng.nextRange(25, 70),
        vy: this.rng.nextRange(-45, -15),
        gravity: -20,
        size: this.rng.nextInt(3, 5),
        maxLife: this.rng.nextInt(12, 18),
        color: '#9e95ad',
        layer: 'fg',
      });
    }
  }

  public spawnLandDust(feet: Vector2, impactSpeed: number): void {
    const count = impactSpeed > 520 ? 10 : 6;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.emit({
        x: feet.x + side * this.rng.nextRange(4, 18),
        y: feet.y - 3,
        vx: side * this.rng.nextRange(40, 130),
        vy: this.rng.nextRange(-60, -12),
        gravity: 90,
        size: this.rng.nextInt(3, 6),
        maxLife: this.rng.nextInt(14, 22),
        color: i % 3 === 0 ? '#d2c7e0' : '#8b829c',
        layer: 'fg',
      });
    }
  }

  public spawnJumpBurst(feet: Vector2, isDoubleJump: boolean, accent: string): void {
    const count = isDoubleJump ? 10 : 5;
    for (let i = 0; i < count; i++) {
      const t = (i / count) * Math.PI * 2;
      this.emit({
        x: feet.x + Math.cos(t) * 14,
        y: feet.y - 6,
        vx: Math.cos(t) * this.rng.nextRange(35, 95),
        vy: isDoubleJump ? this.rng.nextRange(15, 65) : this.rng.nextRange(-35, 15),
        gravity: 40,
        size: isDoubleJump ? 4 : 3,
        maxLife: this.rng.nextInt(12, 18),
        color: isDoubleJump ? accent : '#cfc5de',
        layer: 'fg',
      });
    }
  }

  public spawnDodgeTrail(feet: Vector2, accent: string): void {
    for (let i = 0; i < 8; i++) {
      this.emit({
        x: feet.x + this.rng.nextRange(-14, 14),
        y: feet.y - this.rng.nextRange(10, 62),
        vx: this.rng.nextRange(-35, 35),
        vy: this.rng.nextRange(-30, 20),
        gravity: 0,
        size: this.rng.nextInt(4, 7),
        maxLife: this.rng.nextInt(10, 16),
        color: i % 2 === 0 ? accent : '#f0e6d2',
        layer: 'fg',
      });
    }
  }

  public spawnSlashArc(
    origin: Vector2,
    facing: FacingDirection,
    heavy: boolean,
    accent: string
  ): void {
    const slot = this.slashes.find((s) => !s.active) ?? this.slashes[0]!;
    slot.active = true;
    slot.x = origin.x + facing * (heavy ? 32 : 24);
    slot.y = origin.y - 42;
    slot.facing = facing;
    slot.radius = heavy ? 52 : 38;
    slot.heavy = heavy;
    slot.color = heavy ? '#e8c776' : accent;
    slot.maxLife = heavy ? 10 : 7;
    slot.life = slot.maxLife;
  }

  public spawnHitSparks(contact: Vector2, launchSpeed: number, accent?: string): void {
    const heavy = launchSpeed >= 440;
    const count = heavy ? 18 : 10;
    for (let i = 0; i < count; i++) {
      const angle = this.rng.nextRange(0, Math.PI * 2);
      const speed = this.rng.nextRange(heavy ? 120 : 70, heavy ? 360 : 210);
      this.emit({
        x: contact.x,
        y: contact.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 260,
        size: heavy ? this.rng.nextInt(4, 8) : this.rng.nextInt(3, 5),
        maxLife: this.rng.nextInt(12, 22),
        color: i % 3 === 0 ? '#ffffff' : heavy ? '#ff6438' : accent ?? '#e8c776',
        layer: 'fg',
      });
    }
    this.spawnImpactRing(contact, heavy, accent ?? (heavy ? '#ff7a45' : '#e8c776'));
  }

  public spawnImpactRing(contact: Vector2, heavy: boolean, color: string): void {
    const slot = this.rings.find((r) => !r.active) ?? this.rings[0]!;
    slot.active = true;
    slot.x = contact.x;
    slot.y = contact.y;
    slot.maxRadius = heavy ? 34 : 20;
    slot.color = color;
    slot.maxLife = heavy ? 9 : 6;
    slot.life = slot.maxLife;
  }

  public spawnBlinkDeparture(feet: Vector2, accent: string): void {
    for (let i = 0; i < 12; i++) {
      this.emit({
        x: feet.x + this.rng.nextRange(-14, 14),
        y: feet.y - this.rng.nextRange(8, 66),
        vx: this.rng.nextRange(-65, 65),
        vy: this.rng.nextRange(-50, 20),
        gravity: 0,
        size: this.rng.nextInt(4, 6),
        maxLife: this.rng.nextInt(12, 18),
        color: i % 3 === 0 ? accent : '#2b1b3d',
        layer: 'fg',
      });
    }
  }

  public spawnKoExplosion(pos: Vector2, inwardDir: Vector2): void {
    const baseAngle = Math.atan2(inwardDir.y, inwardDir.x);
    for (let i = 0; i < 36; i++) {
      const spread = this.rng.nextRange(-0.52, 0.52);
      const angle = baseAngle + spread;
      const speed = this.rng.nextRange(220, 680);
      const palette = ['#ffffff', '#e8c776', '#de4538', '#44d6e8'];
      const color = palette[i % palette.length]!;
      this.emit({
        x: pos.x,
        y: pos.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 120,
        size: this.rng.nextInt(5, 10),
        maxLife: this.rng.nextInt(22, 38),
        color,
        layer: 'fg',
      });
    }
  }

  public spawnProjectileTrail(pos: Vector2, color: string): void {
    this.emit({
      x: pos.x + this.rng.nextRange(-3, 3),
      y: pos.y + this.rng.nextRange(-3, 3),
      vx: this.rng.nextRange(-22, 22),
      vy: this.rng.nextRange(-22, 22),
      gravity: 0,
      size: this.rng.nextInt(3, 5),
      maxLife: this.rng.nextInt(8, 14),
      color,
      layer: 'fg',
    });
  }

  public spawnProjectileBurst(pos: Vector2, color: string, count = 12): void {
    for (let i = 0; i < count; i++) {
      const angle = this.rng.nextRange(0, Math.PI * 2);
      const speed = this.rng.nextRange(65, 240);
      this.emit({
        x: pos.x,
        y: pos.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 140,
        size: this.rng.nextInt(3, 6),
        maxLife: this.rng.nextInt(10, 20),
        color: i % 3 === 0 ? '#ffffff' : color,
        layer: 'fg',
      });
    }
  }

  public spawnReflectFlash(pos: Vector2): void {
    this.spawnProjectileBurst(pos, '#6ce8ff', 16);
  }

  public stepTick(arena: ArenaDefinition, fixedDt: number): void {
    this.ambientTimer += 1;
    const ambientCadence = arena.id === 'forja_vulcanica' ? 4 : 6;
    if (this.ambientTimer >= ambientCadence) {
      this.ambientTimer = 0;
      const risingFromBelow =
        arena.id === 'ponte_do_abismo' || arena.id === 'forja_vulcanica';
      this.emit({
        x: this.rng.nextRange(120, arena.worldWidth - 120),
        y: risingFromBelow ? arena.worldHeight - 40 : this.rng.nextRange(180, 760),
        vx: this.rng.nextRange(-22, 22),
        vy: risingFromBelow ? this.rng.nextRange(-90, -40) : this.rng.nextRange(-26, -8),
        gravity: 0,
        size: this.rng.nextInt(2, 4),
        maxLife: this.rng.nextInt(70, 120),
        color: arena.palette.ambientParticle,
        layer: 'bg',
      });
    }

    for (const p of this.pool) {
      if (!p.active) continue;
      p.vy += p.gravity * fixedDt;
      p.x += p.vx * fixedDt;
      p.y += p.vy * fixedDt;
      p.life -= 1;
      if (p.life <= 0) {
        p.active = false;
      }
    }

    for (const s of this.slashes) {
      if (!s.active) continue;
      s.life -= 1;
      if (s.life <= 0) {
        s.active = false;
      }
    }

    for (const r of this.rings) {
      if (!r.active) continue;
      r.life -= 1;
      if (r.life <= 0) {
        r.active = false;
      }
    }
  }

  public renderLayer(ctx: CanvasRenderingContext2D, layer: 'bg' | 'fg'): void {
    for (const p of this.pool) {
      if (!p.active || p.layer !== layer) continue;
      const alpha = Math.max(0.25, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      // Quantize to 2/4/6 world units -> exact 1x1 / 2x2 / 3x3 pixels on 640x360 buffer
      const rawSize = p.size * (0.6 + 0.4 * alpha);
      const size = rawSize >= 5.5 ? 6 : rawSize >= 3.2 ? 4 : 2;
      const px = Math.round(p.x * 0.5) * 2 - Math.floor(size * 0.5);
      const py = Math.round(p.y * 0.5) * 2 - Math.floor(size * 0.5);
      ctx.fillRect(px, py, size, size);
    }

    if (layer === 'fg') {
      for (const s of this.slashes) {
        if (!s.active) continue;
        const progress = 1 - s.life / s.maxLife;
        ctx.save();
        ctx.globalAlpha = Math.max(0.25, 1 - progress * 0.8);
        // Pixel-stepped crescent slash (zero anti-aliased strokes)
        const steps = s.heavy ? 12 : 9;
        const startA = s.facing === 1 ? -1.1 + progress * 0.4 : Math.PI + 1.1 - progress * 0.4;
        const endA = s.facing === 1 ? 0.85 + progress * 0.35 : Math.PI - 0.85 - progress * 0.35;
        const thickness = s.heavy ? 6 : 4;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const a = startA + (endA - startA) * t;
          const sx = Math.round((s.x + Math.cos(a) * s.radius) * 0.5) * 2;
          const sy = Math.round((s.y + Math.sin(a) * s.radius) * 0.5) * 2;
          ctx.fillStyle = i % 3 === 0 ? '#ffffff' : s.color;
          ctx.fillRect(sx - thickness * 0.5, sy - thickness * 0.5, thickness, thickness);
        }
        ctx.restore();
      }

      for (const r of this.rings) {
        if (!r.active) continue;
        const progress = 1 - r.life / r.maxLife;
        const radius = Math.max(4, Math.round((6 + progress * r.maxRadius) * 0.5) * 2);
        const cx = Math.round(r.x * 0.5) * 2;
        const cy = Math.round(r.y * 0.5) * 2;
        ctx.save();
        ctx.globalAlpha = Math.max(0.25, 1 - progress * 0.85);
        // 8-point pixel diamond shock-ring on hit contact
        const ringPoints = 12;
        for (let i = 0; i < ringPoints; i++) {
          const a = (i / ringPoints) * Math.PI * 2;
          const rx = Math.round((cx + Math.cos(a) * radius) * 0.5) * 2;
          const ry = Math.round((cy + Math.sin(a) * radius) * 0.5) * 2;
          ctx.fillStyle = i % 2 === 0 ? '#ffffff' : r.color;
          ctx.fillRect(rx - 2, ry - 2, 4, 4);
        }
        ctx.restore();
      }
    }

    ctx.globalAlpha = 1;
  }

  private emit(params: Omit<Particle, 'active' | 'life'>): void {
    const slot = this.pool.find((p) => !p.active);
    if (!slot) {
      return;
    }
    slot.active = true;
    slot.x = params.x;
    slot.y = params.y;
    slot.vx = params.vx;
    slot.vy = params.vy;
    slot.gravity = params.gravity;
    slot.size = params.size;
    slot.maxLife = params.maxLife;
    slot.life = params.maxLife;
    slot.color = params.color;
    slot.layer = params.layer;
  }
}
