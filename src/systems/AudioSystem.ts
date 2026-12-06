import * as Tone from 'tone';

/**
 * Procedural audio via Tone.js (free, no samples): engine hum whose pitch
 * follows speed, pickup/coin blips, crash thud, bell ring, UI clicks.
 * Everything is guarded — audio never throws, and it only starts from a
 * user gesture (Enter / click / keydown).
 */
export class AudioSystem {
  private ready = false;
  private starting = false;
  private engineOsc: Tone.Oscillator | null = null;
  private engineFilter: Tone.Filter | null = null;
  private engineGain: Tone.Gain | null = null;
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
      this.engineOsc = new Tone.Oscillator(55, 'sawtooth').start();
      this.engineFilter = new Tone.Filter(320, 'lowpass');
      this.engineGain = new Tone.Gain(0.0);
      this.engineOsc.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.toDestination();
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

  /** Engine hum follows speed 0..1 and boost. Call every frame. */
  setEngine(speedNorm: number, boosting: boolean): void {
    if (!this.ready || !this.engineOsc || !this.engineFilter || !this.engineGain) return;
    try {
      const f = 48 + speedNorm * 130 + (boosting ? 40 : 0);
      this.engineOsc.frequency.rampTo(f, 0.08);
      this.engineFilter.frequency.rampTo(280 + speedNorm * 900, 0.1);
      this.engineGain.gain.rampTo(speedNorm > 0.02 ? 0.05 + speedNorm * 0.05 : 0.0, 0.1);
    } catch {
      /* audio is best-effort */
    }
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
      this.engineOsc?.stop().dispose();
      this.engineFilter?.dispose();
      this.engineGain?.dispose();
      this.blip?.dispose();
      this.coin?.dispose();
      this.thud?.dispose();
      this.bell?.dispose();
    } catch { /* noop */ }
  }
}
