import * as THREE from 'three';
import { createSeededRandom } from '../utils/random';
import { ROAD_COORDS, WORLD_BOUND } from '../game/city';

export type VehicleKind = 'car' | 'bajaj';

export interface Vehicle {
  kind: VehicleKind;
  group: THREE.Group;
  axis: 'x' | 'z'; // road direction
  lane: number; // road coordinate
  dir: 1 | -1;
  offset: number; // position along the road
  speed: number;
  baseSpeed: number;
  braking: boolean;
  brakeTimer: number;
  radius: number;
  brakeLightMat: THREE.MeshStandardMaterial;
  passed: boolean; // near-miss already counted for this pass
}

const CAR_COLORS = ['#c0392b', '#2e6fb0', '#d8d3c8', '#3a3f44', '#7a5fb0', '#c98a2e'];
const BAJAJ_COLOR = '#e8892a';

function makeCar(color: string): { group: THREE.Group; brakeMat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: '#1a2530', roughness: 0.1, metalness: 0.7 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.55, 4.2), paint);
  body.position.y = 0.55;
  body.castShadow = true;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 2.1), glass);
  cabin.position.set(0, 1.05, -0.2);
  cabin.castShadow = true;
  group.add(body, cabin);
  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10);
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#141312', roughness: 0.95 });
  for (const [x, z] of [[-0.85, 1.35], [0.85, 1.35], [-0.85, -1.35], [0.85, -1.35]] as const) {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.rotation.z = Math.PI / 2;
    w.position.set(x, 0.34, z);
    group.add(w);
  }
  // headlights (front = +Z local) + brake lights
  const headMat = new THREE.MeshStandardMaterial({ color: '#fff6cf', emissive: '#ffe9a0', emissiveIntensity: 0.4 });
  for (const x of [-0.6, 0.6]) {
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), headMat);
    h.position.set(x, 0.62, 2.12);
    group.add(h);
  }
  const brakeMat = new THREE.MeshStandardMaterial({ color: '#7a1010', emissive: '#ff2211', emissiveIntensity: 0.25 });
  for (const x of [-0.6, 0.6]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.05), brakeMat);
    b.position.set(x, 0.62, -2.12);
    group.add(b);
  }
  return { group, brakeMat };
}

function makeBajaj(): { group: THREE.Group; brakeMat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: BAJAJ_COLOR, roughness: 0.4, metalness: 0.3 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.6, 2.3), paint);
  body.position.y = 0.6;
  body.castShadow = true;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 2.0), new THREE.MeshStandardMaterial({ color: '#22201e', roughness: 0.7 }));
  roof.position.y = 1.45;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.5, 1.2), new THREE.MeshStandardMaterial({ color: '#1a2530', roughness: 0.15, metalness: 0.6 }));
  cabin.position.set(0, 1.1, -0.3);
  group.add(body, roof, cabin);
  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.18, 10);
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#141312', roughness: 0.95 });
  for (const [x, z] of [[-0.55, -0.7], [0.55, -0.7], [0, 0.95]] as const) {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.rotation.z = Math.PI / 2;
    w.position.set(x, 0.28, z);
    group.add(w);
  }
  const headMat = new THREE.MeshStandardMaterial({ color: '#fff6cf', emissive: '#ffe9a0', emissiveIntensity: 0.5 });
  const h = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), headMat);
  h.position.set(0, 0.7, 1.18);
  group.add(h);
  const brakeMat = new THREE.MeshStandardMaterial({ color: '#7a1010', emissive: '#ff2211', emissiveIntensity: 0.25 });
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.05), brakeMat);
  b.position.set(0, 0.7, -1.18);
  group.add(b);
  return { group, brakeMat };
}

export class Traffic {
  readonly group = new THREE.Group();
  vehicles: Vehicle[] = [];
  private rng: () => number;

  constructor(seed: number) {
    this.rng = createSeededRandom(seed);
  }

  spawn(count: number, avoid?: { x: number; z: number }): void {
    for (let i = 0; i < count; i++) this.addVehicle(avoid);
  }

  setCount(count: number, avoid?: { x: number; z: number }): void {
    while (this.vehicles.length < count) this.addVehicle(avoid);
    while (this.vehicles.length > count) {
      const v = this.vehicles.pop();
      if (v) this.group.remove(v.group);
    }
  }

  private addVehicle(avoid?: { x: number; z: number }): void {
    const kind: VehicleKind = this.rng() < 0.3 ? 'bajaj' : 'car';
    const { group, brakeMat } = kind === 'car'
      ? makeCar(CAR_COLORS[Math.floor(this.rng() * CAR_COLORS.length)])
      : makeBajaj();
    const axis: 'x' | 'z' = this.rng() < 0.5 ? 'x' : 'z';
    const lane = ROAD_COORDS[Math.floor(this.rng() * ROAD_COORDS.length)];
    const dir: 1 | -1 = this.rng() < 0.5 ? 1 : -1;
    const baseSpeed = kind === 'bajaj' ? 5 + this.rng() * 2 : 7 + this.rng() * 4;
    const v: Vehicle = {
      kind, group, axis, lane, dir,
      offset: 0,
      speed: baseSpeed, baseSpeed,
      braking: false, brakeTimer: 0,
      radius: kind === 'car' ? 2.2 : 1.5,
      brakeLightMat: brakeMat, passed: false,
    };
    // Spawn safety: never land on top of the player — re-roll the
    // along-road offset if the spot falls within ~12m of `avoid`.
    for (let tries = 0; tries < 6; tries++) {
      v.offset = -WORLD_BOUND + this.rng() * WORLD_BOUND * 2;
      this.place(v);
      if (!avoid) break;
      if (Math.hypot(v.group.position.x - avoid.x, v.group.position.z - avoid.z) >= 12) break;
    }
    this.vehicles.push(v);
    this.group.add(group);
  }

  private place(v: Vehicle): void {
    const laneOffset = v.dir === 1 ? 2 : -2; // keep right
    if (v.axis === 'x') {
      v.group.position.set(v.offset, 0, v.lane + laneOffset);
      v.group.rotation.y = v.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
    } else {
      v.group.position.set(v.lane + laneOffset, 0, v.offset);
      v.group.rotation.y = v.dir === 1 ? 0 : Math.PI;
    }
  }

  update(dt: number, night: number): void {
    for (const v of this.vehicles) {
      // random braking near intersections
      const nearIntersection = Math.abs(((v.offset % 24) + 24) % 24 - 12) > 9.5;
      if (!v.braking && nearIntersection && this.rng() < dt * 0.25) {
        v.braking = true;
        v.brakeTimer = 0.8 + this.rng() * 1.4;
      }
      if (v.braking) {
        v.brakeTimer -= dt;
        v.speed = Math.max(0, v.speed - dt * 14);
        if (v.brakeTimer <= 0) v.braking = false;
      } else {
        v.speed = Math.min(v.baseSpeed, v.speed + dt * 6);
      }
      v.brakeLightMat.emissiveIntensity = v.braking ? 2.6 : 0.25 + night * 0.8;
      v.offset += v.speed * v.dir * dt;
      if (v.offset > WORLD_BOUND + 8) v.offset = -WORLD_BOUND - 8;
      if (v.offset < -WORLD_BOUND - 8) v.offset = WORLD_BOUND + 8;
      this.place(v);
    }
  }

  /** Distance in the XZ plane from a point to the nearest vehicle, with the vehicle. */
  nearest(x: number, z: number): { v: Vehicle; d: number } | null {
    let best: { v: Vehicle; d: number } | null = null;
    for (const v of this.vehicles) {
      const dx = v.group.position.x - x;
      const dz = v.group.position.z - z;
      const d = Math.hypot(dx, dz);
      if (!best || d < best.d) best = { v, d };
    }
    return best;
  }

  reset(seed: number): void {
    this.rng = createSeededRandom(seed);
    for (const v of this.vehicles) this.group.remove(v.group);
    this.vehicles = [];
  }
}
