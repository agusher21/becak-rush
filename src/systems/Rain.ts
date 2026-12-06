import * as THREE from 'three';

/** Fixed-pool rain: one THREE.Points, draw-range scales with intensity. */
export class Rain {
  readonly group = new THREE.Group();
  private readonly poolSize = 2200;
  private readonly positions: Float32Array;
  private readonly speeds: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private intensity = 0;
  private readonly area = { w: 90, h: 30, d: 90 };
  /** Road splashes: fixed pool, one point per droplet impact. */
  private readonly splashSize = 360;
  private readonly splashPos: Float32Array;
  private readonly splashVel: Float32Array;
  private readonly splashLife: Float32Array;
  private readonly splashGeo: THREE.BufferGeometry;
  private splashNext = 0;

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

    this.splashPos = new Float32Array(this.splashSize * 3);
    this.splashVel = new Float32Array(this.splashSize * 3);
    this.splashLife = new Float32Array(this.splashSize);
    for (let i = 0; i < this.splashSize; i++) this.splashPos[i * 3 + 1] = -10;
    this.splashGeo = new THREE.BufferGeometry();
    this.splashGeo.setAttribute('position', new THREE.BufferAttribute(this.splashPos, 3));
    const splashMat = new THREE.PointsMaterial({
      color: '#cfe4ff', size: 0.16, transparent: true, opacity: 0.85,
      depthWrite: false, sizeAttenuation: true,
    });
    const splashes = new THREE.Points(this.splashGeo, splashMat);
    splashes.frustumCulled = false;
    this.group.add(splashes);
  }

  setIntensity(v: number): void {
    this.intensity = THREE.MathUtils.clamp(v, 0, 1);
    this.geometry.setDrawRange(0, Math.floor(this.poolSize * this.intensity));
  }

  getIntensity(): number {
    return this.intensity;
  }

  update(dt: number, centerX: number, centerZ: number): void {
    // splashes always decay, even after the rain itself stops
    let splashDirty = false;
    for (let i = 0; i < this.splashSize; i++) {
      if (this.splashLife[i] <= 0) continue;
      splashDirty = true;
      this.splashLife[i] -= dt;
      if (this.splashLife[i] <= 0) {
        this.splashPos[i * 3 + 1] = -10;
        continue;
      }
      this.splashVel[i * 3 + 1] -= 9 * dt;
      this.splashPos[i * 3] += this.splashVel[i * 3] * dt;
      this.splashPos[i * 3 + 1] = Math.max(0.04, this.splashPos[i * 3 + 1] + this.splashVel[i * 3 + 1] * dt);
      this.splashPos[i * 3 + 2] += this.splashVel[i * 3 + 2] * dt;
    }
    if (splashDirty) this.splashGeo.attributes.position.needsUpdate = true;

    if (this.intensity <= 0) return;
    const count = Math.floor(this.poolSize * this.intensity);
    const fall = dt;
    for (let i = 0; i < count; i++) {
      let y = this.positions[i * 3 + 1] - this.speeds[i] * fall;
      if (y < 0) {
        // droplet hits the road: recycle to the top, and sometimes leave a splash
        if (this.intensity > 0.2 && Math.random() < 0.45) this.spawnSplash(this.positions[i * 3], this.positions[i * 3 + 2]);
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

  private spawnSplash(x: number, z: number): void {
    for (let k = 0; k < 3; k++) {
      const i = this.splashNext;
      this.splashNext = (this.splashNext + 1) % this.splashSize;
      const a = Math.random() * Math.PI * 2;
      const sp = 0.6 + Math.random() * 1.1;
      this.splashPos[i * 3] = x;
      this.splashPos[i * 3 + 1] = 0.05;
      this.splashPos[i * 3 + 2] = z;
      this.splashVel[i * 3] = Math.cos(a) * sp;
      this.splashVel[i * 3 + 1] = 1.2 + Math.random() * 1.6;
      this.splashVel[i * 3 + 2] = Math.sin(a) * sp;
      this.splashLife[i] = 0.28;
    }
    this.splashGeo.attributes.position.needsUpdate = true;
  }
}
