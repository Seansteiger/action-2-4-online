import type { GameEvent, GameEventType, GameModeId } from '@action24/shared';

type WebAudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

const MUTE_STORAGE_KEY = 'action24_muted';

/**
 * Studio-grade procedural Web Audio API synthesizer routed through a DynamicsCompressor
 * and MasterGainNode with pre-generated White & Pink noise buffers and ±8% pitch variation.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private muted = this.loadMutedPreference();
  private lastPlayedAt = new Map<string, number>();

  private humGain: GainNode | null = null;
  private humFilter: BiquadFilterNode | null = null;
  private humOscPrimary: OscillatorNode | null = null;
  private humOscSub: OscillatorNode | null = null;
  private humMode: GameModeId | null = null;

  private loadMutedPreference(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
      } catch {
        // Ignore storage quota or privacy-mode errors
      }
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.015);
    }
    if (muted) {
      this.silenceEngineHum();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public playEvents(events: GameEvent[], localPlayerId?: string | null): void {
    for (const event of events) {
      this.playEvent(event.type, event.ownerId, localPlayerId);
    }
  }

  public playWhistle(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const nowMs = performance.now();
    const prevMs = this.lastPlayedAt.get('whistle') ?? -Infinity;
    if (nowMs - prevMs < 220) return;
    this.lastPlayedAt.set('whistle', nowMs);

    this.playWhistleNodes(ctx, this.compressor, ctx.currentTime);
  }

  public updateEngineHum(mode: GameModeId, active: boolean, speedNorm: number): void {
    if (!active || this.muted || (mode !== 'tank' && mode !== 'race' && mode !== 'royale')) {
      this.silenceEngineHum();
      return;
    }

    const ctx = this.ctx;
    if (!ctx || !this.compressor || ctx.state !== 'running') {
      return;
    }

    const t = ctx.currentTime;
    if (!this.humGain || !this.humFilter || !this.humOscPrimary || !this.humOscSub) {
      const oscPrimary = ctx.createOscillator();
      const oscSub = ctx.createOscillator();
      const primaryGain = ctx.createGain();
      const subGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      oscPrimary.type = 'sawtooth';
      oscSub.type = 'triangle';
      primaryGain.gain.setValueAtTime(0.55, t);
      subGain.gain.setValueAtTime(0.45, t);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(180, t);
      filter.Q.setValueAtTime(1.5, t);

      gain.gain.setValueAtTime(0, t);

      oscPrimary.connect(primaryGain);
      oscSub.connect(subGain);
      primaryGain.connect(filter);
      subGain.connect(filter);
      filter.connect(gain);
      gain.connect(this.compressor);

      oscPrimary.start(t);
      oscSub.start(t);

      this.humOscPrimary = oscPrimary;
      this.humOscSub = oscSub;
      this.humFilter = filter;
      this.humGain = gain;
      this.humMode = null;
    }

    if (this.humMode !== mode) {
      this.humFilter.Q.setTargetAtTime(mode === 'tank' || mode === 'royale' ? 1.4 : 2.2, t, 0.05);
      this.humMode = mode;
    }

    const s = Math.max(0, Math.min(1, Number.isFinite(speedNorm) ? speedNorm : 0));
    if (mode === 'tank' || mode === 'royale') {
      const primaryFreq = 44 + s * 28;
      this.humOscPrimary.frequency.setTargetAtTime(primaryFreq, t, 0.05);
      this.humOscSub.frequency.setTargetAtTime(primaryFreq * 0.5, t, 0.05);
      this.humFilter.frequency.setTargetAtTime(155 + s * 170, t, 0.05);
      this.humGain.gain.setTargetAtTime(0.022 + s * 0.024, t, 0.06);
    } else {
      const primaryFreq = 68 + s * 98;
      this.humOscPrimary.frequency.setTargetAtTime(primaryFreq, t, 0.04);
      this.humOscSub.frequency.setTargetAtTime(primaryFreq * 1.5, t, 0.04);
      this.humFilter.frequency.setTargetAtTime(260 + s * 520, t, 0.05);
      this.humGain.gain.setTargetAtTime(0.018 + s * 0.026, t, 0.05);
    }
  }

  private silenceEngineHum(): void {
    if (this.humGain && this.ctx) {
      this.humGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.035);
    }
  }

  public playSkidPulse(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor) return;

    const nowMs = performance.now();
    const prevMs = this.lastPlayedAt.get('skid') ?? -Infinity;
    if (nowMs - prevMs < 110) return;
    this.lastPlayedAt.set('skid', nowMs);

    const noise = this.getWhiteNoiseBuffer(ctx);
    if (!noise) return;

    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1350 * this.randPitch(), t);
    bp.Q.setValueAtTime(8, t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.06, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.compressor);
    src.start(t, Math.random() * 0.5, 0.12);
    src.stop(t + 0.12);
  }

  public playEvent(
    type: GameEventType,
    ownerId?: string,
    localPlayerId?: string | null
  ): void {
    if (this.muted) return;

    // Reload ready click plays exclusively for the local player's tank
    if (type === 'reload_ready' && localPlayerId && ownerId && ownerId !== localPlayerId) {
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.compressor) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const nowMs = performance.now();
    const minIntervalMs = type === 'bounce' || type === 'shoot' ? 28 : 18;
    const prevMs = this.lastPlayedAt.get(type) ?? -Infinity;
    if (nowMs - prevMs < minIntervalMs) return;
    this.lastPlayedAt.set(type, nowMs);

    const t = ctx.currentTime;
    switch (type) {
      case 'shoot':
        this.playShoot(ctx, this.compressor, t);
        break;
      case 'reload_ready':
        this.playReloadReady(ctx, this.compressor, t);
        break;
      case 'bounce':
        this.playBounce(ctx, this.compressor, t);
        break;
      case 'explosion':
        this.playExplosion(ctx, this.compressor, t);
        break;
      case 'kick':
        this.playKick(ctx, this.compressor, t);
        break;
      case 'goal':
        this.playGoal(ctx, this.compressor, t);
        break;
      case 'boost':
        this.playBoost(ctx, this.compressor, t);
        break;
      case 'lap':
        this.playBellChime(ctx, this.compressor, t, [587.33, 880, 1174.66], 0.08);
        break;
      case 'countdown':
        this.playBellChime(ctx, this.compressor, t, [523.25], 0.0);
        break;
      case 'roundEnd':
        this.playBellChime(ctx, this.compressor, t, [523.25, 659.25, 783.99], 0.09);
        break;
      case 'win':
        this.playWin(ctx, this.compressor, t);
        break;
      case 'sniper':
        this.playBattleEventSound(ctx, t, 1900, 320, 0.16, 0.42, 'sawtooth');
        break;
      case 'emp':
        this.playBattleEventSound(ctx, t, 1200, 130, 0.32, 0.32, 'sawtooth');
        break;
      case 'barrel':
        this.playBattleEventSound(ctx, t, 110, 42, 0.42, 0.62, 'sine');
        break;
      case 'pickup':
        this.playBellChime(ctx, this.compressor, t, [659.25, 880, 1318.5], 0.08);
        break;
      case 'decoy':
        this.playBattleEventSound(ctx, t, 460, 110, 0.18, 0.28, 'triangle');
        break;
      case 'shield_break':
        this.playBellChime(ctx, this.compressor, t, [1174.66, 880, 587.33], 0.12);
        break;
      case 'crate_break':
        this.playBattleEventSound(ctx, t, 520, 90, 0.13, 0.26, 'square');
        break;
    }
  }

  private playBattleEventSound(
    ctx: AudioContext,
    t: number,
    startHz: number,
    endHz: number,
    duration: number,
    level: number,
    type: OscillatorType
  ): void {
    if (!this.compressor) return;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(startHz * this.randPitch(), t);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    oscillator.connect(gain);
    gain.connect(this.compressor);
    oscillator.start(t);
    oscillator.stop(t + duration + 0.01);
  }

  private randPitch(): number {
    return 0.92 + Math.random() * 0.16;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtor = window.AudioContext || (window as WebAudioWindow).webkitAudioContext;
      if (!AudioCtor) return null;

      try {
        const ctx = new AudioCtor();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-16, ctx.currentTime);
        compressor.knee.setValueAtTime(14, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);
        compressor.attack.setValueAtTime(0.003, ctx.currentTime);
        compressor.release.setValueAtTime(0.18, ctx.currentTime);

        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(this.muted ? 0 : 0.72, ctx.currentTime);

        compressor.connect(masterGain);
        masterGain.connect(ctx.destination);

        this.ctx = ctx;
        this.compressor = compressor;
        this.masterGain = masterGain;
        this.whiteNoiseBuffer = this.buildWhiteNoiseBuffer(ctx);
        this.pinkNoiseBuffer = this.buildPinkNoiseBuffer(ctx);
      } catch {
        return null;
      }
    }

    return this.ctx;
  }

  private buildWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 1.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private buildPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 1.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  private getWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (!this.whiteNoiseBuffer) {
      this.whiteNoiseBuffer = this.buildWhiteNoiseBuffer(ctx);
    }
    return this.whiteNoiseBuffer;
  }

  private getPinkNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (!this.pinkNoiseBuffer) {
      this.pinkNoiseBuffer = this.buildPinkNoiseBuffer(ctx);
    }
    return this.pinkNoiseBuffer;
  }

  /** 1. Tank Cannon: sub-bass sine pitch-drop (150Hz -> 38Hz, 130ms) + bandpass white-noise snap (900Hz, Q 1.5, 70ms) */
  private playShoot(ctx: AudioContext, dest: AudioNode, t: number): void {
    const pitch = this.randPitch();

    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(38 * pitch, t + 0.13);

    oscGain.gain.setValueAtTime(0.001, t);
    oscGain.gain.linearRampToValueAtTime(0.38, t + 0.005);
    oscGain.gain.exponentialRampToValueAtTime(0.001, t + 0.135);

    osc.connect(oscGain);
    oscGain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.14);

    const white = this.getWhiteNoiseBuffer(ctx);
    if (white) {
      const src = ctx.createBufferSource();
      src.buffer = white;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(900 * pitch, t);
      bp.Q.setValueAtTime(1.5, t);

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, t);
      ng.gain.linearRampToValueAtTime(0.28, t + 0.003);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.072);

      src.connect(bp);
      bp.connect(ng);
      ng.connect(dest);
      src.start(t, Math.random() * 0.4, 0.08);
      src.stop(t + 0.08);
    }
  }

  /** 2. Breech Lock Click: two 18ms highpass noise transients (2200Hz & 3100Hz) spaced 45ms apart */
  private playReloadReady(ctx: AudioContext, dest: AudioNode, t: number): void {
    const white = this.getWhiteNoiseBuffer(ctx);
    if (!white) return;

    const clicks: ReadonlyArray<{ delay: number; freq: number }> = [
      { delay: 0, freq: 2200 },
      { delay: 0.045, freq: 3100 },
    ];

    for (const click of clicks) {
      const start = t + click.delay;
      const src = ctx.createBufferSource();
      src.buffer = white;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(click.freq, start);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.11, start + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.018);

      src.connect(hp);
      hp.connect(g);
      g.connect(dest);
      src.start(start, Math.random() * 0.3, 0.022);
      src.stop(start + 0.022);
    }
  }

  /** 3. Shell Ricochet: dual detuned triangle oscillators (1050->1650 & 1580->2100) with 85ms decay */
  private playBounce(ctx: AudioContext, dest: AudioNode, t: number): void {
    const pitch = this.randPitch();
    const pairs: ReadonlyArray<{ f0: number; f1: number; gain: number }> = [
      { f0: 1050 * pitch, f1: 1650 * pitch, gain: 0.14 },
      { f0: 1580 * pitch, f1: 2100 * pitch, gain: 0.11 },
    ];

    for (const p of pairs) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(p.f0, t);
      osc.frequency.exponentialRampToValueAtTime(p.f1, t + 0.045);

      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(p.gain, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.085);

      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.09);
    }
  }

  /** 4. Tank Destroyed: sine rumble (90->24Hz, 450ms) + lowpass-swept pink noise (1200->80Hz, 550ms) + crackle */
  private playExplosion(ctx: AudioContext, dest: AudioNode, t: number): void {
    const pitch = this.randPitch();

    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(90 * pitch, t);
    sub.frequency.exponentialRampToValueAtTime(24, t + 0.45);

    subGain.gain.setValueAtTime(0.001, t);
    subGain.gain.linearRampToValueAtTime(0.42, t + 0.008);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.46);

    sub.connect(subGain);
    subGain.connect(dest);
    sub.start(t);
    sub.stop(t + 0.47);

    const pink = this.getPinkNoiseBuffer(ctx);
    if (pink) {
      const src = ctx.createBufferSource();
      src.buffer = pink;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1200 * pitch, t);
      lp.frequency.exponentialRampToValueAtTime(80, t + 0.55);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.55, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.56);

      src.connect(lp);
      lp.connect(g);
      g.connect(dest);
      src.start(t, 0, 0.58);
      src.stop(t + 0.58);
    }

    const white = this.getWhiteNoiseBuffer(ctx);
    if (white) {
      const crackle = ctx.createBufferSource();
      crackle.buffer = white;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2400, t);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.001, t);
      cg.gain.linearRampToValueAtTime(0.22, t + 0.004);
      cg.gain.exponentialRampToValueAtTime(0.001, t + 0.11);

      crackle.connect(hp);
      hp.connect(cg);
      cg.connect(dest);
      crackle.start(t, Math.random() * 0.4, 0.12);
      crackle.stop(t + 0.12);
    }
  }

  /** 5. Soccer Strike: soft leather thud — triangle (190->55Hz, 80ms) + lowpass noise (400Hz, 45ms) */
  private playKick(ctx: AudioContext, dest: AudioNode, t: number): void {
    const pitch = this.randPitch();

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.08);

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);

    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.09);

    const white = this.getWhiteNoiseBuffer(ctx);
    if (white) {
      const src = ctx.createBufferSource();
      src.buffer = white;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(400, t);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, t);
      ng.gain.linearRampToValueAtTime(0.22, t + 0.003);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      src.connect(lp);
      lp.connect(ng);
      ng.connect(dest);
      src.start(t, Math.random() * 0.3, 0.05);
      src.stop(t + 0.05);
    }
  }

  /** 6. Stadium Goal: referee whistle + warm brassy major triad fanfare (sawtooth->1200Hz LP) + crowd cheer */
  private playGoal(ctx: AudioContext, dest: AudioNode, t: number): void {
    this.playWhistleNodes(ctx, dest, t);

    const notes = [261.63, 329.63, 392.0, 523.25];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.055;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1200, start);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.11, start + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.45);

      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.start(start);
      osc.stop(start + 0.47);
    });

    const pink = this.getPinkNoiseBuffer(ctx);
    if (pink) {
      const src = ctx.createBufferSource();
      src.buffer = pink;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(850, t);
      bp.Q.setValueAtTime(0.9, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.18);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.72);

      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.start(t, 0, 0.74);
      src.stop(t + 0.74);
    }
  }

  /** 7. Car Nitro Boost: swept bandpass noise whoosh (300->1800->600Hz) + rising sawtooth turbine hum */
  private playBoost(ctx: AudioContext, dest: AudioNode, t: number): void {
    const pitch = this.randPitch();
    const white = this.getWhiteNoiseBuffer(ctx);
    if (white) {
      const src = ctx.createBufferSource();
      src.buffer = white;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(300, t);
      bp.frequency.exponentialRampToValueAtTime(1800, t + 0.12);
      bp.frequency.exponentialRampToValueAtTime(600, t + 0.34);
      bp.Q.setValueAtTime(2.0, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);

      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.start(t, Math.random() * 0.3, 0.36);
      src.stop(t + 0.36);
    }

    const turbine = ctx.createOscillator();
    turbine.type = 'sawtooth';
    turbine.frequency.setValueAtTime(110 * pitch, t);
    turbine.frequency.exponentialRampToValueAtTime(320 * pitch, t + 0.28);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1100, t);

    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.001, t);
    tg.gain.linearRampToValueAtTime(0.09, t + 0.04);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.32);

    turbine.connect(lp);
    lp.connect(tg);
    tg.connect(dest);
    turbine.start(t);
    turbine.stop(t + 0.33);
  }

  /** 9. Warm Bell Chimes (sine + 2nd harmonic with gentle attack/release) */
  private playBellChime(
    ctx: AudioContext,
    dest: AudioNode,
    t: number,
    freqs: number[],
    stepSec: number
  ): void {
    freqs.forEach((f, idx) => {
      const start = t + idx * stepSec;
      for (const harm of [1, 2]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f * harm, start);

        const amp = harm === 1 ? 0.16 : 0.05;
        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(amp, start + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);

        osc.connect(g);
        g.connect(dest);
        osc.start(start);
        osc.stop(start + 0.29);
      }
    });
  }

  /** Dual-oscillator referee pea-whistle with LFO trill and light air breath */
  private playWhistleNodes(ctx: AudioContext, dest: AudioNode, t: number): void {
    const pitch = 0.97 + Math.random() * 0.06;
    const dur = 0.30;

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(38, t);
    lfoGain.gain.setValueAtTime(82, t);
    lfo.connect(lfoGain);

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    oscA.type = 'triangle';
    oscB.type = 'sine';
    oscA.frequency.setValueAtTime(2680 * pitch, t);
    oscB.frequency.setValueAtTime(2815 * pitch, t);
    lfoGain.connect(oscA.frequency);
    lfoGain.connect(oscB.frequency);

    const whistleGain = ctx.createGain();
    whistleGain.gain.setValueAtTime(0.0001, t);
    whistleGain.gain.linearRampToValueAtTime(0.095, t + 0.014);
    whistleGain.gain.setValueAtTime(0.088, t + dur * 0.65);
    whistleGain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    oscA.connect(whistleGain);
    oscB.connect(whistleGain);
    whistleGain.connect(dest);

    lfo.start(t);
    oscA.start(t);
    oscB.start(t);
    lfo.stop(t + dur + 0.02);
    oscA.stop(t + dur + 0.02);
    oscB.stop(t + dur + 0.02);

    const white = this.getWhiteNoiseBuffer(ctx);
    if (white) {
      const breath = ctx.createBufferSource();
      breath.buffer = white;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2400, t);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, t);
      bg.gain.linearRampToValueAtTime(0.03, t + 0.012);
      bg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      breath.connect(hp);
      hp.connect(bg);
      bg.connect(dest);
      breath.start(t, Math.random() * 0.3, dur + 0.02);
      breath.stop(t + dur + 0.02);
    }
  }

  private playWin(ctx: AudioContext, dest: AudioNode, t: number): void {
    this.playBellChime(ctx, dest, t, [523.25, 659.25, 783.99, 1046.5], 0.09);
  }
}

export const soundEngine = new SoundEngine();
