import * as THREE from 'three';
import { PASSENGER_TYPES, type PassengerKind } from '../game/scoring';

function labelTexture(text: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  ctx.fillStyle = 'rgba(12,10,16,0.82)';
  ctx.beginPath();
  ctx.roundRect(4, 8, 248, 80, 14);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = 'bold 30px "Avenir Next", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A waiting passenger: pulsing ring + person figure + floating label + light pillar. */
export class PassengerMarker {
  readonly group = new THREE.Group();
  kind: PassengerKind = 'office';
  active = false;
  waiting = false; // waiting to be picked up (vs destination marker)
  private ring: THREE.Mesh;
  private ringMat: THREE.MeshBasicMaterial;
  private label: THREE.Sprite;
  private labelMat: THREE.SpriteMaterial;
  private pillar: THREE.Mesh;
  private pillarMat: THREE.MeshBasicMaterial;
  private figure: THREE.Group;
  private phase = 0;

  constructor() {
    this.ringMat = new THREE.MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.9, side: THREE.DoubleSide });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.85, 40), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.03;

    this.pillarMat = new THREE.MeshBasicMaterial({
      color: '#ffd166', transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false,
    });
    this.pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 9, 20, 1, true), this.pillarMat);
    this.pillar.position.y = 4.5;

    // person figure
    this.figure = new THREE.Group();
    const shirt = new THREE.MeshStandardMaterial({ color: '#ffd166', roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: '#8a5a3b', roughness: 0.75 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 4, 10), shirt);
    body.position.y = 0.75;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), skin);
    head.position.y = 1.35;
    // waving arm
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.55, 8), shirt);
    arm.position.set(0.3, 1.05, 0);
    arm.rotation.z = -2.4;
    this.figure.add(body, head, arm);

    this.labelMat = new THREE.SpriteMaterial({ map: labelTexture('PICK UP', '#ffd166'), transparent: true, depthWrite: false });
    this.label = new THREE.Sprite(this.labelMat);
    this.label.scale.set(3.4, 1.28, 1);
    this.label.position.y = 2.6;

    this.group.add(this.ring, this.pillar, this.figure, this.label);
    this.group.visible = false;
  }

  setAsPassenger(kind: PassengerKind, x: number, z: number): void {
    this.kind = kind;
    this.waiting = true;
    const t = PASSENGER_TYPES[kind];
    this.ringMat.color.set(t.color);
    this.pillarMat.color.set(t.color);
    this.labelMat.map = labelTexture(`PICK UP · ${t.label.toUpperCase()}`, t.color);
    this.labelMat.needsUpdate = true;
    (this.figure.children[0] as THREE.Mesh).material = new THREE.MeshStandardMaterial({ color: t.color, roughness: 0.8 });
    this.group.position.set(x, 0, z);
    this.group.visible = true;
    this.active = true;
  }

  setAsDestination(x: number, z: number): void {
    this.waiting = false;
    this.ringMat.color.set('#7bd389');
    this.pillarMat.color.set('#7bd389');
    this.labelMat.map = labelTexture('DROP OFF', '#7bd389');
    this.labelMat.needsUpdate = true;
    this.figure.visible = false;
    this.group.position.set(x, 0, z);
    this.group.visible = true;
    this.active = true;
  }

  hide(): void {
    this.active = false;
    this.group.visible = false;
    this.figure.visible = true;
  }

  update(dt: number, elapsed: number): void {
    if (!this.active) return;
    this.phase += dt;
    const pulse = 1 + Math.sin(elapsed * 3.2) * 0.08;
    this.ring.scale.set(pulse, pulse, 1);
    this.ringMat.opacity = 0.65 + Math.sin(elapsed * 3.2) * 0.25;
    this.label.position.y = 2.6 + Math.sin(elapsed * 2.2) * 0.12;
    if (this.waiting) {
      // wave: bob the figure's arm via whole-figure sway
      this.figure.rotation.z = Math.sin(elapsed * 4) * 0.06;
      this.figure.position.y = Math.abs(Math.sin(elapsed * 2.4)) * 0.06;
    }
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
        o.geometry?.dispose?.();
        const m = o.material as THREE.Material | THREE.Material[];
        if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
        else m.dispose();
      }
    });
  }
}
