import type { AudioEventType } from '../types';

/**
 * Procedural Web Audio API sound synthesizer (zero external MP3/WAV files).
 * Lazily initializes a single AudioContext upon user interaction, supports
 * masterVolume, sfxVolume, mute/unmute, and gives distinct sonic identities
 * to all 17 gameplay and UI events.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private masterVolume = 0.75;
  private sfxVolume = 0.85;
  private muted = false;
  private destroyed = false;

  public unlock(): void {
    if (this.destroyed || typeof window === 'undefined') {
      return;
    }

    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioCtx) {
      return;
    }

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.sfxGain = this.ctx.createGain();
        this.sfxGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
        this.syncGains();
      } catch {
        this.ctx = null;
        this.masterGain = null;
        this.sfxGain = null;
        this.noiseBuffer = null;
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public setMasterVolume(value: number): void {
    this.masterVolume = Math.max(0, Math.min(1, value));
    this.syncGains();
  }

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public setSfxVolume(value: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, value));
    this.syncGains();
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  public mute(): void {
    this.muted = true;
    this.syncGains();
  }

  public unmute(): void {
    this.muted = false;
    this.syncGains();
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    this.syncGains();
    return this.muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.sfxGain = null;
      this.noiseBuffer = null;
    }
  }

  public play(event: AudioEventType): void {
    if (this.destroyed || this.muted || !this.ctx || !this.sfxGain) {
      return;
    }
    if (this.ctx.state === 'suspended') {
      return;
    }

    const now = this.ctx.currentTime;

    switch (event) {
      case 'menu_open':
        this.tone(now, 'triangle', 330, 495, 0.09, 0.16);
        this.tone(now + 0.06, 'triangle', 495, 660, 0.11, 0.14);
        break;
      case 'select_arena':
        this.tone(now, 'square', 260, 390, 0.08, 0.13);
        this.tone(now + 0.05, 'triangle', 520, 520, 0.12, 0.15);
        break;
      case 'match_start':
        this.tone(now, 'sawtooth', 220, 220, 0.11, 0.18);
        this.tone(now + 0.11, 'sawtooth', 330, 330, 0.11, 0.18);
        this.tone(now + 0.22, 'sawtooth', 440, 587, 0.24, 0.24);
        break;
      case 'jump':
        this.tone(now, 'triangle', 190, 420, 0.11, 0.18);
        break;
      case 'double_jump':
        this.tone(now, 'sine', 310, 680, 0.13, 0.2);
        this.tone(now + 0.03, 'triangle', 460, 820, 0.09, 0.12);
        break;
      case 'run_step':
        this.noiseBurst(now, 0.035, 700, 'lowpass', 0.08);
        break;
      case 'dodge':
        this.noiseBurst(now, 0.12, 1600, 'bandpass', 0.22);
        this.tone(now, 'sine', 480, 210, 0.12, 0.14);
        break;
      case 'attack_light':
        this.noiseBurst(now, 0.07, 2400, 'bandpass', 0.18);
        this.tone(now, 'triangle', 380, 170, 0.07, 0.14);
        break;
      case 'attack_heavy':
        this.noiseBurst(now, 0.13, 1200, 'bandpass', 0.26);
        this.tone(now, 'sawtooth', 260, 95, 0.14, 0.22);
        break;
      case 'attack_air':
        this.noiseBurst(now, 0.09, 2900, 'highpass', 0.16);
        this.tone(now, 'sine', 520, 240, 0.09, 0.15);
        break;
      case 'hit_light':
        this.tone(now, 'square', 190, 75, 0.08, 0.26);
        this.noiseBurst(now, 0.06, 1500, 'lowpass', 0.22);
        break;
      case 'hit_heavy':
        this.tone(now, 'sawtooth', 145, 42, 0.19, 0.36);
        this.tone(now, 'square', 290, 85, 0.12, 0.24);
        this.noiseBurst(now, 0.16, 1100, 'lowpass', 0.34);
        break;
      case 'hitstop':
        this.tone(now, 'triangle', 920, 440, 0.045, 0.14);
        break;
      case 'landing':
        this.tone(now, 'sine', 120, 48, 0.07, 0.18);
        this.noiseBurst(now, 0.05, 520, 'lowpass', 0.12);
        break;
      case 'ko_blast':
        this.tone(now, 'sawtooth', 180, 34, 0.42, 0.42);
        this.noiseBurst(now, 0.38, 900, 'lowpass', 0.38);
        this.tone(now + 0.06, 'square', 420, 90, 0.28, 0.22);
        break;
      case 'respawn':
        this.tone(now, 'sine', 330, 660, 0.18, 0.16);
        this.tone(now + 0.09, 'triangle', 554, 880, 0.2, 0.16);
        break;
      case 'victory':
        this.tone(now, 'triangle', 293.66, 293.66, 0.14, 0.22);
        this.tone(now + 0.14, 'triangle', 369.99, 369.99, 0.14, 0.22);
        this.tone(now + 0.28, 'triangle', 440, 440, 0.16, 0.22);
        this.tone(now + 0.44, 'sawtooth', 587.33, 587.33, 0.38, 0.26);
        break;
      case 'bow_shot':
        this.tone(now, 'triangle', 620, 220, 0.08, 0.2);
        this.noiseBurst(now, 0.06, 3200, 'highpass', 0.16);
        break;
      case 'arcane_cast':
        this.tone(now, 'sine', 340, 780, 0.14, 0.2);
        this.tone(now + 0.03, 'triangle', 520, 960, 0.12, 0.14);
        break;
      case 'special_burst':
        this.tone(now, 'sawtooth', 240, 520, 0.15, 0.22);
        this.noiseBurst(now, 0.11, 1800, 'bandpass', 0.2);
        break;
      case 'projectile_hit':
        this.tone(now, 'square', 280, 95, 0.11, 0.28);
        this.noiseBurst(now, 0.08, 1900, 'bandpass', 0.22);
        break;
      case 'projectile_clash':
        this.tone(now, 'triangle', 980, 460, 0.07, 0.22);
        this.noiseBurst(now, 0.06, 3600, 'highpass', 0.18);
        break;
      case 'projectile_reflect':
        this.tone(now, 'sine', 540, 1180, 0.11, 0.26);
        this.tone(now + 0.03, 'triangle', 880, 1480, 0.12, 0.22);
        break;
      case 'ledge_trump':
        // Crisp metallic grapple snap + rising trump chord
        this.noiseBurst(now, 0.08, 1800, 'bandpass', 0.24);
        this.tone(now, 'triangle', 320, 640, 0.1, 0.22);
        this.tone(now + 0.04, 'square', 520, 880, 0.09, 0.12);
        break;
      case 'hazard_warning':
        // Short urgent low-mid telegraph pulse
        this.tone(now, 'sawtooth', 220, 180, 0.11, 0.16);
        this.tone(now + 0.13, 'sawtooth', 260, 210, 0.11, 0.16);
        break;
      case 'powerup_pickup':
        // Bright crystalline arpeggio chime
        this.tone(now, 'triangle', 587, 880, 0.09, 0.18);
        this.tone(now + 0.06, 'triangle', 880, 1318, 0.11, 0.2);
        this.tone(now + 0.12, 'sine', 1175, 1760, 0.14, 0.16);
        break;
    }

    if (event === 'ko_blast') {
      this.duckMasterBrief(0.28);
    }
  }

  /**
   * Brief volume ducking after heavy KO blasts so overlapping 3v3 impacts stay clean.
   */
  public duckMasterBrief(durationSec = 0.25): void {
    if (!this.masterGain || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const target = Math.max(0.05, this.masterVolume * 0.65);
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(this.masterVolume, now);
    this.masterGain.gain.linearRampToValueAtTime(target, now + 0.03);
    this.masterGain.gain.linearRampToValueAtTime(this.masterVolume, now + durationSec);
  }

  private syncGains(): void {
    if (!this.masterGain || !this.sfxGain || !this.ctx) {
      return;
    }
    const effectiveMaster = this.muted ? 0 : this.masterVolume;
    this.masterGain.gain.setValueAtTime(effectiveMaster, this.ctx.currentTime);
    this.sfxGain.gain.setValueAtTime(this.sfxVolume, this.ctx.currentTime);
  }

  private tone(
    startTime: number,
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    peakGain: number
  ): void {
    if (!this.ctx || !this.sfxGain) return;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + duration);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(0.012, duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  private noiseBurst(
    startTime: number,
    duration: number,
    cutoffHz: number,
    filterType: BiquadFilterType,
    peakGain: number
  ): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(cutoffHz, startTime);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(peakGain, startTime);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.sfxGain);

    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    // Deterministic LCG white noise buffer so even audio buffer synthesis avoids Math.random()
    let s = 0x13579bdf;
    for (let i = 0; i < length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      channel[i] = (s / 4294967296) * 2 - 1;
    }
    return buffer;
  }
}
