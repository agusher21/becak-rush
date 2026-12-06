import * as THREE from 'three';

/** Fixed-pool rain: one THREE.Points, draw-range scales with intensity. */
export class Rain {
  readonly group = new THREE.Group();
  private readonly poolSize = 1400;
  private readonly positions: Float32Array;
  private readonly speeds: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private intensity = 0;
  private readonly area = { w: 90, h: 30, d: 90 };

  constructor() {
    this.positions = new Float32Array(this.poolSize * 3);
    this.speeds = new Float32Array(this.poolSize);
    for (let i = 0; i < this.poolSize; i++) {
      this.positions[i * 3] = (Math.random() - 0.5) * this.area.w;
      this.positions[i * 3 + 1] = Math.random() * this.area.h;
      this.positions[i * 3 + 2] = (Math.random() - 0.5) * this.area.d;
      this.speeds[i] = 22 + Math.random() * 10;
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setDrawRange(0, 0);
    const material = new THREE.PointsMaterial({
      color: '#a8c8e8', size: 0.22, transparent: true, opacity: 0.7, sizeAttenuation: true,
    });
    const points = new THREE.Points(this.geometry, material);
    points.frustumCulled = false;
    this.group.add(points);
  }

  setIntensity(v: number): void {
    this.intensity = THREE.MathUtils.clamp(v, 0, 1);
    this.geometry.setDrawRange(0, Math.floor(this.poolSize * this.intensity));
  }

  getIntensity(): number {
    return this.intensity;
  }

  update(dt: number, centerX: number, centerZ: number): void {
    if (this.intensity <= 0) return;
    const count = Math.floor(this.poolSize * this.intensity);
    const fall = dt;
    for (let i = 0; i < count; i++) {
      let y = this.positions[i * 3 + 1] - this.speeds[i] * fall;
      if (y < 0) {
        y = this.area.h;
        this.positions[i * 3] = centerX + (Math.random() - 0.5) * this.area.w;
        this.positions[i * 3 + 2] = centerZ + (Math.random() - 0.5) * this.area.d;
      }
      this.positions[i * 3 + 1] = y;
      // slight wind slant
      this.positions[i * 3] += dt * 2.5;
    }
    this.geometry.attributes.position.needsUpdate = true;
  }
}
