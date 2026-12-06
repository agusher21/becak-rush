import * as THREE from 'three';

export interface BurstOptions {
  color?: number | string;
  /** Points in this burst (max 28). */
  count?: number;
  /** Horizontal launch speed. */
  speed?: number;
  /** Upward launch speed. */
  up?: number;
  /** Seconds before the burst hides. */
  life?: number;
}

/**
 * Pooled spark / celebration bursts: a single THREE.Points, zero per-frame
 * allocation. Bursts are fixed slots; a slot's points fly out with gravity
 * and park below the road (y = -10) when the slot expires. Additive
 * blending makes the pop-out at expiry near-invisible.
 */
export class BurstPool {
  readonly points: THREE.Points;
  private readonly maxBursts = 6;
  private readonly perBurst = 28;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly velocities: Float32Array;
  private readonly life: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private next = 0;

  constructor() {
    const total = this.maxBursts * this.perBurst;
    this.positions = new Float32Array(total * 3);
    this.colors = new Float32Array(total * 3);
    this.velocities = new Float32Array(total * 3);
    this.life = new Float32Array(this.maxBursts);
    for (let i = 0; i < total; i++) this.positions[i * 3 + 1] = -10;
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    const material = new THREE.PointsMaterial({
      size: 0.22,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(this.geometry, material);
    this.points.frustumCulled = false;
  }

  spawn(x: number, y: number, z: number, opts: BurstOptions = {}): void {
    const slot = this.next;
    this.next = (this.next + 1) % this.maxBursts;
    const count = Math.min(opts.count ?? 24, this.perBurst);
    const speed = opts.speed ?? 5;
    const up = opts.up ?? 4;
    const color = new THREE.Color(opts.color ?? '#ffd166');
    const base = slot * this.perBurst;
    for (let i = 0; i < this.perBurst; i++) {
      const idx = base + i;
      if (i < count) {
        const a = Math.random() * Math.PI * 2;
        const sp = speed * (0.4 + Math.random() * 0.8);
        this.positions[idx * 3] = x + (Math.random() - 0.5) * 0.6;
        this.positions[idx * 3 + 1] = y + Math.random() * 0.4;
        this.positions[idx * 3 + 2] = z + (Math.random() - 0.5) * 0.6;
        this.velocities[idx * 3] = Math.cos(a) * sp;
        this.velocities[idx * 3 + 1] = up * (0.5 + Math.random() * 0.8);
        this.velocities[idx * 3 + 2] = Math.sin(a) * sp;
        this.colors[idx * 3] = color.r;
        this.colors[idx * 3 + 1] = color.g;
        this.colors[idx * 3 + 2] = color.b;
      } else {
        this.positions[idx * 3 + 1] = -10;
        this.velocities[idx * 3] = 0;
        this.velocities[idx * 3 + 1] = 0;
        this.velocities[idx * 3 + 2] = 0;
      }
    }
    this.life[slot] = opts.life ?? 0.6;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }

  update(dt: number): void {
    let any = false;
    for (let s = 0; s < this.maxBursts; s++) {
      if (this.life[s] <= 0) continue;
      any = true;
      this.life[s] -= dt;
      const base = s * this.perBurst;
      for (let i = 0; i < this.perBurst; i++) {
        const idx = base + i;
        if (this.life[s] <= 0) {
          this.positions[idx * 3 + 1] = -10;
          continue;
        }
        this.velocities[idx * 3 + 1] -= 9 * dt;
        this.positions[idx * 3] += this.velocities[idx * 3] * dt;
        this.positions[idx * 3 + 1] = Math.max(0.05, this.positions[idx * 3 + 1] + this.velocities[idx * 3 + 1] * dt);
        this.positions[idx * 3 + 2] += this.velocities[idx * 3 + 2] * dt;
      }
    }
    if (any) this.geometry.attributes.position.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
