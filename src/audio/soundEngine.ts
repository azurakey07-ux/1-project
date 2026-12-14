import type { AudioEvent } from '../types/game';

export interface AudioSettings {
  muted: boolean;
  master: number; // 0..1
  sfx: number; // 0..1
  ambient: number; // 0..1
  ambientEnabled: boolean;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambientOscs: OscillatorNode[] = [];
  private ambientRunning = false;
  private lastEventTime: Record<string, number> = {};

  private settings: AudioSettings = {
    muted: false,
    master: 0.7,
    sfx: 0.75,
    ambient: 0.35,
    ambientEnabled: true,
  };

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public updateSettings(partial: Partial<AudioSettings>): AudioSettings {
    this.settings = { ...this.settings, ...partial };
    this.applyGains();
    if (this.settings.ambientEnabled && !this.settings.muted && this.ctx) {
      this.startAmbient();
    } else if (!this.settings.ambientEnabled || this.settings.muted) {
      this.stopAmbient();
    }
    return this.getSettings();
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.ambientGain = this.ctx.createGain();
      this.sfxGain.connect(this.masterGain);
      this.ambientGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.applyGains();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.settings.ambientEnabled && !this.settings.muted) {
      this.startAmbient();
    }
  }

  private applyGains(): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.settings.muted ? 0 : this.settings.master, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(this.settings.sfx, now, 0.04);
    this.ambientGain.gain.setTargetAtTime(this.settings.ambientEnabled ? this.settings.ambient * 0.16 : 0, now, 0.12);
  }

  public startAmbient(): void {
    if (!this.ctx || !this.ambientGain || this.ambientRunning) return;
    this.ambientRunning = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 310;
    filter.connect(this.ambientGain);

    // Warm medieval-steampunk fifth drone (D2 + A2 + soft D3)
    const freqs = [73.42, 110.0, 146.83];
    this.ambientOscs = freqs.map((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = idx === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.value = f;
      g.gain.value = idx === 0 ? 0.25 : idx === 1 ? 0.35 : 0.2;
      osc.connect(g);
      g.connect(filter);
      osc.start();
      return osc;
    });
  }

  public stopAmbient(): void {
    if (!this.ambientRunning) return;
    this.ambientRunning = false;
    for (const osc of this.ambientOscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore stopped oscillator errors
      }
    }
    this.ambientOscs = [];
  }

  public play(ev: AudioEvent): void {
    if (this.settings.muted || !this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    const now = performance.now();
    const minGap = ev.type === 'chop' || ev.type === 'mine' ? 180 : 55;
    if (now - (this.lastEventTime[ev.type] ?? 0) < minGap) return;
    this.lastEventTime[ev.type] = now;

    const t = this.ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;

    switch (ev.type) {
      case 'click':
        this.tone(520 * jitter, 320, 0.045, 'triangle', 0.16, t);
        break;
      case 'chop':
        this.noiseBurst(0.07, 480 * jitter, 0.2, t);
        this.tone(160 * jitter, 85, 0.08, 'square', 0.15, t);
        break;
      case 'mine':
        this.tone(920 * jitter, 1340 * jitter, 0.09, 'triangle', 0.18, t);
        this.noiseBurst(0.05, 1800, 0.12, t);
        break;
      case 'build':
        this.tone(240 * jitter, 140, 0.09, 'triangle', 0.22, t);
        this.tone(420 * jitter, 300, 0.07, 'sine', 0.14, t + 0.04);
        break;
      case 'steam':
        this.noiseBurst(0.32, 1200, 0.18, t);
        break;
      case 'musket':
        this.noiseBurst(0.14, 900 * jitter, 0.34, t);
        this.tone(190 * jitter, 52, 0.12, 'sawtooth', 0.24, t);
        break;
      case 'arcane':
        this.tone(680 * jitter, 1280 * jitter, 0.16, 'sine', 0.2, t);
        this.tone(340 * jitter, 880 * jitter, 0.18, 'triangle', 0.14, t + 0.02);
        break;
      case 'slash':
        this.noiseBurst(0.08, 1600 * jitter, 0.22, t);
        this.tone(360 * jitter, 140, 0.08, 'sawtooth', 0.15, t);
        break;
      case 'raid_horn':
        this.tone(146.8, 144, 0.55, 'sawtooth', 0.24, t);
        this.tone(220.0, 218, 0.55, 'sawtooth', 0.18, t + 0.05);
        this.tone(185.0, 178, 0.6, 'sawtooth', 0.2, t + 0.32);
        break;
      case 'trade_chime':
        this.tone(587.3, 587.3, 0.16, 'triangle', 0.2, t);
        this.tone(880.0, 880.0, 0.24, 'triangle', 0.22, t + 0.1);
        this.tone(1174.6, 1174.6, 0.28, 'sine', 0.16, t + 0.2);
        break;
      case 'letter':
        this.noiseBurst(0.09, 2100, 0.1, t);
        this.tone(440, 520, 0.1, 'sine', 0.1, t + 0.03);
        break;
      case 'victory':
        this.tone(293.66, 293.66, 0.25, 'triangle', 0.22, t);
        this.tone(440.0, 440.0, 0.25, 'triangle', 0.22, t + 0.18);
        this.tone(587.33, 587.33, 0.48, 'triangle', 0.25, t + 0.36);
        break;
    }
  }

  private tone(
    fStart: number,
    fEnd: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    startTime: number
  ): void {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(fStart, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), startTime + dur);
    g.gain.setValueAtTime(0.001, startTime);
    g.gain.linearRampToValueAtTime(vol, startTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  }

  private noiseBurst(dur: number, cutoffHz: number, vol: number, startTime: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const frames = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, frames, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < frames; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = cutoffHz;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, startTime);
    g.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    src.start(startTime);
  }
}

export const soundEngine = new SoundEngine();
