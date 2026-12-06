import * as Tone from 'tone';
import { pedalStrokesCrossed } from './pedal';

/**
 * Procedural audio via Tone.js (free, no samples): bicycle pedal/chain
 * ticks synced to the driver's crank, a soft rolling whir that follows
 * speed, pickup/coin blips, crash thud, bell ring, UI clicks.
 * A becak is human-powered, so there is deliberately NO motor hum:
 * no sawtooth oscillator, no low engine drone. Boost just means
 * pedalling harder and faster, never a motor rev.
 * Everything is guarded — audio never throws, and it only starts from a
 * user gesture (Enter / click / keydown).
 */
export class AudioSystem {
  private ready = false;
  private starting = false;
  private whirNoise: Tone.Noise | null = null;
  private whirFilter: Tone.Filter | null = null;
  private whirGain: Tone.Gain | null = null;
  private tick: Tone.NoiseSynth | null = null;
  private tickFilter: Tone.Filter | null = null;
  private lastPedalPhase: number | null = null;
  private fallbackPhase = 0;
  private lastTickAt = 0;
  private blip: Tone.Synth | null = null;
  private coin: Tone.Synth | null = null;
  private thud: Tone.NoiseSynth | null = null;
  private bell: Tone.Synth | null = null;

  constructor() {
    const unlock = () => {
      void this.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  async unlock(): Promise<void> {
    if (this.ready || this.starting) return;
    this.starting = true;
    try {
      await Tone.start();
      // Rolling whir: looped white noise through a bandpass, gain at 0
      // until the becak moves. Band-passed noise has no pitched
      // component, so it can never read as a motor drone.
      this.whirNoise = new Tone.Noise('white').start();
      this.whirNoise.volume.value = -14;
      this.whirFilter = new Tone.Filter(700, 'bandpass');
      this.whirGain = new Tone.Gain(0.0);
      this.whirNoise.connect(this.whirFilter);
      this.whirFilter.connect(this.whirGain);
      this.whirGain.toDestination();
      // Pedal tick: one short filtered noise click per pedal stroke.
      this.tick = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.05, sustain: 0 } });
      this.tick.volume.value = -20;
      this.tickFilter = new Tone.Filter(2100, 'bandpass');
      this.tick.connect(this.tickFilter);
      this.tickFilter.toDestination();
      this.blip = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.005, decay: 0.15, sustain: 0, release: 0.1 } }).toDestination();
      this.blip.volume.value = -14;
      this.coin = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.005, decay: 0.25, sustain: 0, release: 0.15 } }).toDestination();
      this.coin.volume.value = -12;
      this.thud = new Tone.NoiseSynth({ noise: { type: 'brown' }, envelope: { attack: 0.005, decay: 0.3, sustain: 0 } }).toDestination();
      this.thud.volume.value = -6;
      this.bell = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.001, decay: 0.5, sustain: 0, release: 0.3 } }).toDestination();
      this.bell.volume.value = -16;
      this.ready = true;
    } catch {
      this.ready = false;
    } finally {
      this.starting = false;
    }
  }

  /**
   * Bicycle pedalling follows speed 0..1 and boost. Call every frame.
   * pedalPhase is the driver's crank angle (Becak.pedalPhase) — ticks land
   * exactly on the visible pedal strokes. When omitted, cadence is
   * derived from speedNorm instead.
   */
  setEngine(speedNorm: number, boosting: boolean, pedalPhase?: number): void {
    if (!this.ready || !this.whirGain || !this.whirFilter || !this.tick || !this.tickFilter) return;
    try {
      const moving = speedNorm > 0.03;
      // Rolling whir: quiet, brighter + louder with speed.
      this.whirGain.gain.rampTo(moving ? (0.008 + speedNorm * 0.016) * (boosting ? 1.5 : 1) : 0, 0.15);
      this.whirFilter.frequency.rampTo(500 + speedNorm * 1300 + (boosting ? 300 : 0), 0.2);

      // One soft chain click per pedal stroke. Track the crank every
      // frame so a standstill never banks up a burst of ticks.
      const phase = pedalPhase !== undefined ? pedalPhase : this.advanceFallbackPhase(speedNorm);
      let strokes = 0;
      if (this.lastPedalPhase === null) {
        this.lastPedalPhase = phase;
      } else {
        strokes = Math.min(pedalStrokesCrossed(this.lastPedalPhase, phase), 2);
        this.lastPedalPhase = phase;
      }
      if (moving && strokes > 0) {
        this.tick.volume.value = boosting ? -17 : -20;
        for (let i = 0; i < strokes; i++) this.pedalTick();
      }
    } catch {
      /* audio is best-effort */
    }
  }

  /** Fallback crank when the caller passes no pedalPhase: ~3 strokes/s at top speed. */
  private advanceFallbackPhase(speedNorm: number): number {
    const now = performance.now();
    if (this.lastTickAt > 0) {
      const dt = Math.min((now - this.lastTickAt) / 1000, 0.25);
      this.fallbackPhase += dt * speedNorm * 3.0 * Math.PI;
    }
    this.lastTickAt = now;
    return this.fallbackPhase;
  }

  private pedalTick(): void {
    try {
      // Vary the click's brightness a little so it never sounds metronomic.
      this.tickFilter?.frequency.rampTo(1800 + Math.random() * 900, 0.01);
      this.tick?.triggerAttackRelease('32n');
    } catch { /* noop */ }
  }

  pickup(index: number): void {
    if (!this.ready || !this.blip) return;
    try {
      this.blip.triggerAttackRelease(520 + index * 40, '16n');
    } catch { /* noop */ }
  }

  deliver(): void {
    if (!this.ready || !this.coin) return;
    try {
      const now = Tone.now();
      this.coin.triggerAttackRelease('E5', '16n', now);
      this.coin.triggerAttackRelease('A5', '16n', now + 0.09);
      this.coin.triggerAttackRelease('E6', '8n', now + 0.18);
    } catch { /* noop */ }
  }

  crash(): void {
    if (!this.ready || !this.thud) return;
    try {
      this.thud.triggerAttackRelease('8n');
    } catch { /* noop */ }
  }

  nearMiss(): void {
    if (!this.ready || !this.bell) return;
    try {
      this.bell.triggerAttackRelease('B5', '32n');
    } catch { /* noop */ }
  }

  click(): void {
    if (!this.ready || !this.blip) return;
    try {
      this.blip.triggerAttackRelease('C5', '32n');
    } catch { /* noop */ }
  }

  dispose(): void {
    try {
      this.whirNoise?.stop().dispose();
      this.whirFilter?.dispose();
      this.whirGain?.dispose();
      this.tick?.dispose();
      this.tickFilter?.dispose();
      this.blip?.dispose();
      this.coin?.dispose();
      this.thud?.dispose();
      this.bell?.dispose();
    } catch { /* noop */ }
  }
}
