/**
 * Deterministic 32-bit PRNG (Mulberry32).
 * Used across authoritative combat simulation and seeded procedural effects
 * so Math.random() is never invoked in gameplay logic.
 */
export class SeededRng {
  private state: number;

  constructor(seed: number) {
    this.state = (seed >>> 0) || 0x6d2b79f5;
  }

  public next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public nextRange(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  public nextSigned(): number {
    return this.next() * 2 - 1;
  }

  public nextInt(minInclusive: number, maxInclusive: number): number {
    const span = maxInclusive - minInclusive + 1;
    if (span <= 1) {
      return minInclusive;
    }
    return minInclusive + Math.floor(this.next() * span);
  }

  public getState(): number {
    return this.state >>> 0;
  }

  public setState(state: number): void {
    this.state = (state >>> 0) || 0x6d2b79f5;
  }
}
