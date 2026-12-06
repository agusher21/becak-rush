import * as THREE from 'three';

/**
 * The becak: three wheels, canopy bench, and a driver whose legs genuinely
 * pedal — thigh/shin solved with analytic 2-bone IK against a rotating crank.
 * Local forward is +Z; heading is rotation.y = atan2(vx, vz).
 */
export class Becak {
  readonly group = new THREE.Group();
  readonly velocity = new THREE.Vector3();
  heading = 0;
  speed = 0; // signed forward speed (m/s)
  steer = 0;

  private crankAngle = 0;
  private readonly legL: { thigh: THREE.Group; shin: THREE.Group };
  private readonly legR: { thigh: THREE.Group; shin: THREE.Group };
  private readonly torso: THREE.Group;
  private readonly headlamp: THREE.SpotLight;
  private readonly headlampMesh: THREE.Mesh;
  private readonly coneMat: THREE.MeshBasicMaterial;
  private readonly poolMat: THREE.MeshBasicMaterial;
  private readonly brakeMat: THREE.MeshStandardMaterial;
  private readonly passengerFigure: THREE.Group;
  private readonly passengerTorsoMat: THREE.MeshStandardMaterial;
  private bobPhase = 0;

  private static readonly HIP_Y = 0.98;
  private static readonly HIP_Z = 0.12;
  private static readonly CRANK_Y = 0.55;
  private static readonly CRANK_Z = 0.42;
  private static readonly CRANK_R = 0.17;
  private static readonly THIGH = 0.44;
  private static readonly SHIN = 0.44;

  constructor() {
    const paint = new THREE.MeshStandardMaterial({ color: '#d94f35', roughness: 0.35, metalness: 0.25 });
    const chrome = new THREE.MeshStandardMaterial({ color: '#b8bcc0', roughness: 0.25, metalness: 0.85 });
    const rubber = new THREE.MeshStandardMaterial({ color: '#17161a', roughness: 0.95 });
    const seatMat = new THREE.MeshStandardMaterial({ color: '#7a2e1f', roughness: 0.8 });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: '#f2e3c6', roughness: 0.85, side: THREE.DoubleSide,
    });

    // --- wheels: torus + hub + spokes ---
    const wheelGeo = new THREE.TorusGeometry(0.34, 0.045, 8, 20);
    const hubGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8);
    const spokeGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.62, 4);
    const makeWheel = (x: number, z: number): THREE.Group => {
      const w = new THREE.Group();
      const tyre = new THREE.Mesh(wheelGeo, rubber);
      tyre.castShadow = true;
      const hub = new THREE.Mesh(hubGeo, chrome);
      hub.rotation.z = Math.PI / 2;
      const s1 = new THREE.Mesh(spokeGeo, chrome);
      const s2 = new THREE.Mesh(spokeGeo, chrome);
      s2.rotation.z = Math.PI / 2;
      w.add(tyre, hub, s1, s2);
      w.position.set(x, 0.34, z);
      w.rotation.y = Math.PI / 2; // torus plane -> YZ (rolls around X)
      return w;
    };
    this.group.add(makeWheel(-0.58, -0.55), makeWheel(0.58, -0.55), makeWheel(0, 0.95));

    // --- rear axle + frame ---
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 8), chrome);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, 0.34, -0.55);
    const frameBar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 8), paint);
    frameBar.rotation.x = Math.PI / 2 - 0.12;
    frameBar.position.set(0, 0.5, 0.2);
    this.group.add(axle, frameBar);

    // --- passenger bench + backrest ---
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 0.55), seatMat);
    bench.position.set(0, 0.72, -0.55);
    bench.castShadow = true;
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.55, 0.1), seatMat);
    backrest.position.set(0, 1.05, -0.82);
    backrest.rotation.x = -0.12;
    this.group.add(bench, backrest);

    // --- canopy: curved roof over the bench (half-pipe, axis along Z, opening down) ---
    const canopyGeo = new THREE.CylinderGeometry(0.75, 0.75, 1.05, 16, 1, true, Math.PI / 2, Math.PI);
    const canopy = new THREE.Mesh(canopyGeo, canopyMat);
    canopy.rotation.x = Math.PI / 2;
    canopy.position.set(0, 1.32, -0.55);
    canopy.castShadow = true;
    this.group.add(canopy);
    // ribs across the shell so the curve reads from every angle, not just head-on
    const ribMat = new THREE.MeshStandardMaterial({ color: '#d9c49a', roughness: 0.8, side: THREE.DoubleSide });
    const ribGeo = new THREE.TorusGeometry(0.76, 0.032, 8, 24, Math.PI);
    for (const rz of [-1.0, -0.72, -0.38, -0.1]) {
      const rib = new THREE.Mesh(ribGeo, ribMat);
      rib.position.set(0, 1.32, rz);
      this.group.add(rib);
    }
    // thicker edge trim along the front/back rims + side valance strips below the rim
    const trimMat = new THREE.MeshStandardMaterial({ color: '#a8854f', roughness: 0.7, side: THREE.DoubleSide });
    const trimGeo = new THREE.TorusGeometry(0.77, 0.05, 8, 24, Math.PI);
    for (const tz of [-0.03, -1.07]) {
      const trim = new THREE.Mesh(trimGeo, trimMat);
      trim.position.set(0, 1.32, tz);
      this.group.add(trim);
    }
    const valanceMat = new THREE.MeshStandardMaterial({ color: '#e2cda1', roughness: 0.85, side: THREE.DoubleSide });
    const valanceGeo = new THREE.BoxGeometry(0.04, 0.2, 1.02);
    for (const vx of [-0.75, 0.75]) {
      const valance = new THREE.Mesh(valanceGeo, valanceMat);
      valance.position.set(vx, 1.22, -0.55);
      this.group.add(valance);
    }
    const poleGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.85, 6);
    for (const [px, pz] of [[-0.55, -0.85], [0.55, -0.85]] as const) {
      const pole = new THREE.Mesh(poleGeo, chrome);
      pole.position.set(px, 1.0, pz);
      this.group.add(pole);
    }

    // --- driver saddle + handlebar ---
    const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.34), seatMat);
    saddle.position.set(0, 0.98, 0.12);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.62, 8), chrome);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 1.08, 0.78);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 8), chrome);
    stem.position.set(0, 0.9, 0.78);
    stem.rotation.x = 0.25;
    this.group.add(saddle, bar, stem);

    // --- bell + headlamp ---
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshStandardMaterial({
      color: '#ffd166', roughness: 0.2, metalness: 0.9,
    }));
    bell.position.set(0.2, 1.12, 0.78);
    this.group.add(bell);
    this.headlampMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 10, 8),
      new THREE.MeshStandardMaterial({ color: '#fff6cf', emissive: '#ffe9a0', emissiveIntensity: 0.2 }),
    );
    this.headlampMesh.position.set(0, 0.95, 0.98);
    this.headlamp = new THREE.SpotLight('#ffe9a0', 0, 26, 0.5, 0.5, 1.2);
    this.headlamp.position.set(0, 0.95, 0.98);
    this.headlamp.target.position.set(0, 0, 9);
    this.group.add(this.headlampMesh, this.headlamp, this.headlamp.target);
    // headlamp beam cone + warm pool on the road ahead (opacity driven by setNight)
    this.coneMat = new THREE.MeshBasicMaterial({
      color: '#ffe9a0', transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.6, 7, 20, 1, true), this.coneMat);
    cone.rotation.x = -Math.PI / 2; // apex at the lamp, opening forward
    cone.position.set(0, 0.95, 4.48);
    this.poolMat = new THREE.MeshBasicMaterial({
      color: '#ffdf9e', transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const pool = new THREE.Mesh(new THREE.CircleGeometry(2.2, 20), this.poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(0, 0.03, 4.6);
    pool.scale.set(1, 1.7, 1);
    this.group.add(cone, pool);
    // rear brake light on the backrest
    this.brakeMat = new THREE.MeshStandardMaterial({ color: '#7a1010', emissive: '#ff2211', emissiveIntensity: 0.3 });
    const brakeLight = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.05), this.brakeMat);
    brakeLight.position.set(0, 0.95, -0.885);
    this.group.add(brakeLight);

    // --- driver: torso group (bobs + leans), head, arms, IK legs ---
    this.torso = new THREE.Group();
    this.torso.position.set(0, 1.0, 0.12);
    const shirt = new THREE.MeshStandardMaterial({ color: '#e8b93e', roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: '#8a5a3b', roughness: 0.75 });
    const torsoMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.34, 4, 10), shirt);
    torsoMesh.position.y = 0.28;
    torsoMesh.rotation.x = 0.35;
    torsoMesh.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), skin);
    head.position.set(0, 0.62, 0.14);
    head.castShadow = true;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#2f7d6b', roughness: 0.7 }));
    cap.position.set(0, 0.65, 0.14);
    // arms: upper + forearm reaching to handlebar
    const armGeo = new THREE.CylinderGeometry(0.045, 0.04, 0.52, 8);
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(armGeo, shirt);
      arm.position.set(side * 0.2, 0.32, 0.3);
      arm.rotation.x = -1.05;
      arm.rotation.z = side * 0.18;
      this.torso.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), skin);
      hand.position.set(side * 0.24, 0.1, 0.62);
      this.torso.add(hand);
    }
    this.torso.add(torsoMesh, head, cap);
    this.group.add(this.torso);

    // legs: hip pivots at (±0.13, HIP_Y, HIP_Z); thigh cylinder points down from pivot
    const thighGeo = new THREE.CylinderGeometry(0.06, 0.05, Becak.THIGH, 8);
    thighGeo.translate(0, -Becak.THIGH / 2, 0);
    const shinGeo = new THREE.CylinderGeometry(0.045, 0.038, Becak.SHIN, 8);
    shinGeo.translate(0, -Becak.SHIN / 2, 0);
    const shorts = new THREE.MeshStandardMaterial({ color: '#37415c', roughness: 0.85 });
    const makeLeg = (side: number): { thigh: THREE.Group; shin: THREE.Group } => {
      const thigh = new THREE.Group();
      thigh.position.set(side * 0.13, Becak.HIP_Y, Becak.HIP_Z);
      const thighMesh = new THREE.Mesh(thighGeo, shorts);
      thighMesh.castShadow = true;
      const shin = new THREE.Group();
      shin.position.set(0, -Becak.THIGH, 0);
      const shinMesh = new THREE.Mesh(shinGeo, skin);
      shinMesh.castShadow = true;
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.2), rubber);
      foot.position.set(0, -Becak.SHIN, 0.04);
      shin.add(shinMesh, foot);
      thigh.add(thighMesh, shin);
      this.group.add(thigh);
      return { thigh, shin };
    };
    this.legL = makeLeg(-1);
    this.legR = makeLeg(1);

    // --- passenger figure (hidden until a pickup) ---
    this.passengerFigure = new THREE.Group();
    this.passengerTorsoMat = new THREE.MeshStandardMaterial({ color: '#ffd166', roughness: 0.8 });
    const pTorso = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.3, 4, 10), this.passengerTorsoMat);
    pTorso.position.y = 0.3;
    const pHead = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), skin);
    pHead.position.y = 0.66;
    this.passengerFigure.add(pTorso, pHead);
    this.passengerFigure.position.set(0, 0.78, -0.55);
    this.passengerFigure.visible = false;
    this.group.add(this.passengerFigure);

    // crank visual: small disc + pedal arms
    const crankDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 12), chrome);
    crankDisc.rotation.z = Math.PI / 2;
    crankDisc.position.set(0, Becak.CRANK_Y, Becak.CRANK_Z);
    this.group.add(crankDisc);

    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = o.castShadow || false;
    });
  }

  /** Crank angle (radians) — drives the pedalling pose; exposed for tests. */
  get pedalPhase(): number {
    return this.crankAngle;
  }

  setPassengerColor(color: string): void {
    this.passengerTorsoMat.color.set(color);
  }

  setCarrying(carrying: boolean): void {
    this.passengerFigure.visible = carrying;
  }

  setNight(night: number): void {
    this.headlamp.intensity = night * 35;
    (this.headlampMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.2 + night * 2.2;
    this.coneMat.opacity = night * 0.1;
    this.poolMat.opacity = night * 0.3;
  }

  /** Brake light: bright red while braking, dim idle glow otherwise. */
  setBrake(braking: boolean): void {
    this.brakeMat.emissiveIntensity = braking ? 2.8 : 0.3;
  }

  /** Advance pedalling + bob. Call every frame with current speed. */
  update(dt: number, elapsed: number): void {
    const pedalRate = 1.2 + Math.abs(this.speed) * 0.85; // crank rad/s grows with speed
    this.crankAngle += pedalRate * dt * (this.speed >= 0 ? 1 : -1);
    this.bobPhase += dt * (2 + Math.abs(this.speed) * 1.4);

    // 2-bone IK per leg against its crank pedal
    this.solveLeg(this.legL, this.crankAngle);
    this.solveLeg(this.legR, this.crankAngle + Math.PI);

    const moving = Math.abs(this.speed) > 0.3;
    const bob = moving ? Math.sin(this.bobPhase * 2) * 0.025 : Math.sin(elapsed * 1.6) * 0.012;
    this.torso.position.y = 1.0 + bob;
    this.torso.rotation.x = moving ? 0.06 + Math.min(Math.abs(this.speed) * 0.008, 0.12) : 0.02;
    this.group.position.y = Math.abs(this.speed) > 0.3 ? Math.abs(Math.sin(this.bobPhase)) * 0.015 : 0;
  }

  private solveLeg(leg: { thigh: THREE.Group; shin: THREE.Group }, crank: number): void {
    const px = 0; // pedal lateral offset handled by leg x; IK in the YZ plane
    const py = Becak.CRANK_Y + Becak.CRANK_R * Math.sin(crank);
    const pz = Becak.CRANK_Z + Becak.CRANK_R * Math.cos(crank);
    void px;
    const dy = py - Becak.HIP_Y;
    const dz = pz - Becak.HIP_Z;
    const dist = THREE.MathUtils.clamp(Math.hypot(dy, dz), 0.1, Becak.THIGH + Becak.SHIN - 0.01);
    // direction hip->pedal, angle from straight-down (-Y) toward +Z
    const alpha = Math.atan2(dz, -dy);
    const cosA = THREE.MathUtils.clamp(
      (Becak.THIGH * Becak.THIGH + dist * dist - Becak.SHIN * Becak.SHIN) / (2 * Becak.THIGH * dist),
      -1, 1,
    );
    const a1 = Math.acos(cosA);
    const alphaThigh = alpha + a1; // knee forward
    // knee position
    const kx = Becak.HIP_Y - Becak.THIGH * Math.cos(alphaThigh);
    const kz = Becak.HIP_Z + Becak.THIGH * Math.sin(alphaThigh);
    const sdy = py - kx;
    const sdz = pz - kz;
    const alphaShin = Math.atan2(sdz, -sdy);
    // thigh cylinder points -Y; rotation.x = -angle maps -Y toward +Z
    leg.thigh.rotation.x = -alphaThigh;
    leg.shin.rotation.x = -(alphaShin - alphaThigh);
  }

  reset(x: number, z: number, heading: number): void {
    this.group.position.set(x, 0, z);
    this.heading = heading;
    this.group.rotation.y = heading;
    this.velocity.set(0, 0, 0);
    this.speed = 0;
    this.steer = 0;
    this.crankAngle = 0;
    this.setCarrying(false);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const m = o.material as THREE.Material | THREE.Material[];
        if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
        else m.dispose();
      }
    });
  }
}
