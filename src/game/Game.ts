import * as THREE from 'three';
import { InputController } from '../core/InputController';
import { Loop } from '../core/Loop';
import { PostFX } from '../core/PostFX';
import { createRenderer, resizeRenderer } from '../core/Renderer';
import { Becak } from '../entities/Becak';
import { PassengerMarker } from '../entities/Passenger';
import { Traffic } from '../entities/Traffic';
import { buildCity, ROAD_COORDS, WORLD_BOUND, type City } from './city';
import {
  PASSENGER_TYPES,
  UPGRADES,
  boostTopSpeed,
  coinsForFare,
  duskProgress,
  emptyUpgrades,
  fareFor,
  isNearMiss,
  maxDamage,
  rainIntensity,
  shiftConfig,
  steerAuthority,
  topSpeed,
  type PassengerKind,
  type ShiftConfig,
  type UpgradeId,
  type Upgrades,
} from './scoring';
import { AudioSystem } from '../systems/AudioSystem';
import { BurstPool } from '../systems/BurstPool';
import { DebugTools, type DebugTuning } from '../systems/DebugTools';
import { Hud } from '../systems/Hud';
import { Rain } from '../systems/Rain';
import { createSeededRandom } from '../utils/random';

export type Phase = 'menu' | 'countdown' | 'drive' | 'paused' | 'results' | 'upgrade';

type SkyKey = { t: number; sky: THREE.Color; fog: THREE.Color; sun: THREE.Color; sunI: number; hemiI: number; exposure: number };

const SKY_KEYS: SkyKey[] = [
  { t: 0.0, sky: new THREE.Color('#ff9a5c'), fog: new THREE.Color('#e8836b'), sun: new THREE.Color('#ffb347'), sunI: 2.4, hemiI: 1.15, exposure: 1.05 },
  { t: 0.45, sky: new THREE.Color('#b06a9e'), fog: new THREE.Color('#8a5a8a'), sun: new THREE.Color('#ff7a5c'), sunI: 1.6, hemiI: 0.9, exposure: 1.0 },
  { t: 0.75, sky: new THREE.Color('#3d2f63'), fog: new THREE.Color('#332a55'), sun: new THREE.Color('#ff8a6a'), sunI: 0.7, hemiI: 0.6, exposure: 0.95 },
  { t: 1.0, sky: new THREE.Color('#12142a'), fog: new THREE.Color('#161830'), sun: new THREE.Color('#aab4ff'), sunI: 0.55, hemiI: 0.7, exposure: 0.95 },
];

const PASSENGER_KINDS: PassengerKind[] = ['office', 'tourist', 'nightowl'];

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly postFx: PostFX | null;
  private readonly bursts = new BurstPool();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(58, 1, 0.1, 400);
  private readonly input: InputController;
  private readonly becak = new Becak();
  private readonly traffic: Traffic;
  private readonly city: City;
  private readonly rain = new Rain();
  private readonly audio = new AudioSystem();
  private readonly hud = new Hud();
  private readonly loop: Loop;
  private readonly debugTools: DebugTools;

  private readonly sun = new THREE.DirectionalLight('#ffb347', 2.4);
  private readonly hemi = new THREE.HemisphereLight('#ffd9a0', '#3a2f4a', 1.15);
  private readonly sunDisc: THREE.Mesh;
  private readonly crashParticles: THREE.Points;
  private readonly crashVelocities: Float32Array;
  private crashLife = 0;

  private readonly tuning: DebugTuning = {
    speed: 13,
    dashMultiplier: 1.55,
    acceleration: 10,
    cameraLag: 0.12,
    exposure: 1.05,
    maxDpr: 2,
  };

  private phase: Phase = 'menu';
  private phaseBeforePause: Phase = 'drive';
  private frame = 0;
  private elapsed = 0; // total wall-ish game time
  private shiftElapsed = 0;
  private countdownT = 0;
  private countdownShown = -1;

  // run state
  private shift = 1;
  private cfg: ShiftConfig = shiftConfig(1);
  private upgrades: Upgrades = emptyUpgrades();
  private score = 0;
  private shiftScore = 0;
  private coins = 0;
  private combo = 0;
  private bestCombo = 0;
  private deliveries = 0;
  private timeLeft = 150;
  private damage = 0;
  private boost = 1;
  private invuln = 0;
  private potholeCooldown = 0;
  private shake = 0;
  private shiftWon = false;
  // storm round: lightning flash (wall-clock 250ms window, so the test-only
  // timeScale game-time accelerator can never squash it to one frame),
  // game-time countdown to the next strike, and the passing-whoosh tracker
  private lightningFlash = 0;
  private lightningFlashUntil = 0;
  private lightningTimer = 12;
  private lightningStrikes = 0;
  private lastNearestD = Infinity;
  private lastWhooshAt = -10;

  // passenger flow
  private readonly pickupMarker = new PassengerMarker();
  private readonly destMarker = new PassengerMarker();
  private carrying = false;
  private currentKind: PassengerKind = 'office';
  private pickupAt = 0;
  private passengerSpawnAt = 0;
  private target: { x: number; z: number; color: string; label: string } | null = null;

  private rng = createSeededRandom(20261206);
  private autopilot = false;
  private autoWaypoints: { x: number; z: number }[] = [];
  private autoTargetKey = '';
  private menuOrbit = 0;
  private cameraMode: 'chase' | 'side' = 'chase';
  /** Test-only game-time multiplier (default 1). Lets headless SwiftShader
   *  playtests run faster than wall time; never changes normal play. */
  private timeScale = 1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = createRenderer(canvas);
    // PostFX renders through the composer (several internal passes), so the
    // per-render auto-reset would leave diagnostics showing only the last
    // fullscreen quad — reset manually once per frame in render() instead.
    // ?nobloom (like ?noaa / ?noshadow) renders direct for weak machines / A-B.
    this.renderer.info.autoReset = false;
    this.postFx = new URLSearchParams(window.location.search).has('nobloom')
      ? null
      : new PostFX(this.renderer, this.scene, this.camera);
    this.scene.add(this.bursts.points);
    if (new URLSearchParams(window.location.search).has('noshadow')) {
      this.renderer.shadowMap.enabled = false;
    }
    this.renderer.toneMappingExposure = this.tuning.exposure;

    const stick = this.getElement('#touch-stick');
    const knob = this.getElement('#touch-knob');
    const dashButton = this.getElement('#dash-button');
    this.input = new InputController(stick, knob, dashButton);

    this.debugTools = new DebugTools(this.tuning, () => {
      this.renderer.toneMappingExposure = this.tuning.exposure;
      resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr);
      this.postFx?.setSize(this.canvas.clientWidth, this.canvas.clientHeight);
    });

    this.city = buildCity(20261206, 20);
    this.scene.add(this.city.group);
    this.traffic = new Traffic(7);
    this.traffic.spawn(this.cfg.trafficCount, { x: 0, z: 48 });
    this.scene.add(this.traffic.group);
    this.scene.add(this.becak.group);
    this.scene.add(this.pickupMarker.group, this.destMarker.group);
    this.scene.add(this.rain.group);

    // lights + sun disc
    this.sun.position.set(-40, 55, 30);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 220;
    this.sun.shadow.camera.left = -90;
    this.sun.shadow.camera.right = 90;
    this.sun.shadow.camera.top = 90;
    this.sun.shadow.camera.bottom = -90;
    this.scene.add(this.sun, this.hemi);
    this.sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(9, 16, 12),
      new THREE.MeshBasicMaterial({ color: '#ffcf7a', fog: false }),
    );
    this.sunDisc.position.set(-120, 38, -190);
    this.scene.add(this.sunDisc);

    // crash particle burst pool
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(90 * 3);
    this.crashVelocities = new Float32Array(90 * 3);
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    this.crashParticles = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: '#ffcf5e', size: 0.22, transparent: true, opacity: 0 }),
    );
    this.crashParticles.frustumCulled = false;
    this.scene.add(this.crashParticles);

    this.scene.background = new THREE.Color('#ff9a5c');
    this.scene.fog = new THREE.Fog('#e8836b', 40, 190);

    this.becak.reset(0, 48, Math.PI);
    this.camera.position.set(0, 6, 62);
    this.camera.lookAt(0, 1, 40);
    resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr);
    // The composer was built on the canvas's default 300x150 buffer; size it
    // to the real canvas now (updateOnce only resizes on *change*).
    this.postFx?.setSize(this.canvas.clientWidth, this.canvas.clientHeight);
    this.wireButtons();
    this.installTestHooks();
    this.hud.showOverlay('menu');
    this.publishDiagnostics();

    this.loop = new Loop(
      (delta, elapsed) => this.update(delta, elapsed),
      () => this.render(),
    );
  }

  start(): void {
    this.loop.start();
  }

  dispose(): void {
    this.loop.stop();
    this.input.dispose();
    this.audio.dispose();
    this.debugTools.dispose();
    this.becak.dispose();
    this.pickupMarker.dispose();
    this.destMarker.dispose();
    this.bursts.dispose();
    this.postFx?.dispose();
    this.renderer.dispose();
    window.__THREE_GAME_DIAGNOSTICS__ = undefined;
    window.__THREE_GAME_TEST_HOOKS__ = undefined;
    window.__becakDebug = undefined;
  }

  // ------------------------------------------------------------------ flow

  private startShift(shift: number): void {
    this.shift = shift;
    this.cfg = shiftConfig(shift);
    this.shiftElapsed = 0;
    this.timeLeft = this.cfg.timeLimit;
    this.shiftScore = 0;
    this.deliveries = 0;
    this.combo = 0;
    this.damage = 0;
    this.boost = 1;
    this.invuln = 0;
    this.carrying = false;
    this.becak.reset(0, 48, Math.PI);
    this.becak.setCarrying(false);
    this.becak.setBrake(false);
    this.traffic.reset(100 + shift * 17);
    this.traffic.spawn(this.cfg.trafficCount, { x: this.becak.group.position.x, z: this.becak.group.position.z });
    this.city.setPotholes(this.cfg.potholes);
    this.spawnPassenger();
    this.phase = 'countdown';
    this.countdownT = 3.2;
    this.countdownShown = -1;
    this.hud.showOverlay(null);
    this.hud.setCountdown(3);
  }

  private spawnPassenger(): void {
    const kinds = PASSENGER_KINDS;
    this.currentKind = kinds[Math.floor(this.rng() * kinds.length)];
    // keep the first pickup close: a fare within ~40s of starting
    const pt = this.boundedSpawnPoint(this.becak.group.position, 15, 55);
    this.pickupMarker.setAsPassenger(this.currentKind, pt.x, pt.z);
    this.destMarker.hide();
    this.passengerSpawnAt = this.shiftElapsed;
    this.target = { x: pt.x, z: pt.z, color: PASSENGER_TYPES[this.currentKind].color, label: `Pick up · ${PASSENGER_TYPES[this.currentKind].label}` };
  }

  private spawnDestination(): void {
    const pt = this.boundedSpawnPoint(this.pickupMarker.group.position, 25, 75);
    this.destMarker.setAsDestination(pt.x, pt.z);
    this.target = { x: pt.x, z: pt.z, color: '#7bd389', label: 'Drop off your passenger' };
  }

  /** A spawn point within [minDist, maxDist] of `from` (falls back to any point). */
  private boundedSpawnPoint(from: THREE.Vector3, minDist: number, maxDist: number): { x: number; z: number } {
    const pts = this.city.spawnPoints;
    const inRange = pts.filter((pt) => {
      const d = Math.hypot(pt.x - from.x, pt.z - from.z);
      return d >= minDist && d <= maxDist;
    });
    const pool = inRange.length > 0 ? inRange : pts;
    return pool[Math.floor(this.rng() * pool.length)];
  }

  private endShift(won: boolean): void {
    this.shiftWon = won;
    this.phase = 'results';
    this.becak.setCarrying(false);
    this.pickupMarker.hide();
    this.destMarker.hide();
    this.target = null;
    const earned = this.shiftScore;
    const title = won ? 'SHIFT COMPLETE!' : this.damage >= maxDamage(this.upgrades) ? 'BECAK TOTALLED!' : 'SHIFT OVER — QUOTA MISSED';
    const next = won
      ? `<p class="results-sub">You delivered ${this.deliveries}/${this.cfg.quota} passengers before nightfall.</p>`
      : `<p class="results-sub">You delivered ${this.deliveries}/${this.cfg.quota} passengers. The night rush waits for no one.</p>`;
    this.hud.showResults(`
      <h2>${title}</h2>
      ${next}
      <div class="results-grid">
        <div><span>Shift fare</span><strong>Rp ${earned.toLocaleString('id-ID')}</strong></div>
        <div><span>Total score</span><strong>${this.score.toLocaleString('id-ID')}</strong></div>
        <div><span>Deliveries</span><strong>${this.deliveries} / ${this.cfg.quota}</strong></div>
        <div><span>Best combo</span><strong>x${this.bestCombo}</strong></div>
        <div><span>Coins</span><strong>🪙 ${this.coins}</strong></div>
        <div><span>Damage</span><strong>${this.damage} / ${maxDamage(this.upgrades)}</strong></div>
      </div>
      <p class="results-hint">${won ? 'Spend your coins on upgrades, then take the next shift — traffic gets thicker and the rain gets heavier.' : 'Press R or tap Retry to run the shift again.'}</p>
      <div class="results-actions">
        ${won ? '<button id="btn-upgrade" type="button">UPGRADES →</button>' : ''}
        <button id="btn-retry" type="button">${won ? 'NEXT SHIFT' : 'RETRY SHIFT'}</button>
      </div>`);
    this.wireResultsButtons();
    this.publishDiagnostics();
  }

  private showUpgradeScreen(): void {
    this.phase = 'upgrade';
    const cards = (Object.keys(UPGRADES) as UpgradeId[]).map((id) => {
      const u = UPGRADES[id];
      const level = this.upgrades[id];
      const cost = u.cost(level);
      const maxed = level >= u.max;
      return `<div class="upgrade-card">
        <h3>${u.name} <span class="lvl">${'●'.repeat(level)}${'○'.repeat(u.max - level)}</span></h3>
        <p>${u.desc}</p>
        <button type="button" data-upgrade="${id}" ${maxed || this.coins < cost ? 'disabled' : ''}>${maxed ? 'MAXED' : `BUY · 🪙 ${cost}`}</button>
      </div>`;
    }).join('');
    this.hud.showUpgrade(`
      <h2>UPGRADE YOUR BECAK</h2>
      <p class="results-sub">Coins: <strong>🪙 ${this.coins}</strong> — next shift: quota ${shiftConfig(this.shift + 1).quota}, ${shiftConfig(this.shift + 1).trafficCount} vehicles on the road.</p>
      <div class="upgrade-grid">${cards}</div>
      <div class="results-actions"><button id="btn-next-shift" type="button">START SHIFT ${this.shift + 1} →</button></div>`);
    this.wireUpgradeButtons();
  }

  // ------------------------------------------------------------------ input

  private wireButtons(): void {
    document.querySelector('#btn-start')?.addEventListener('click', () => {
      void this.audio.unlock();
      this.audio.click();
      this.startShift(1);
    });
    document.querySelector('#btn-resume')?.addEventListener('click', () => this.togglePause());
    document.querySelector('#btn-restart')?.addEventListener('click', () => {
      void this.audio.unlock();
      this.startShift(this.shift);
    });
    document.querySelector('#btn-menu')?.addEventListener('click', () => {
      this.phase = 'menu';
      this.hud.showOverlay('menu');
    });
  }

  private wireResultsButtons(): void {
    document.querySelector('#btn-upgrade')?.addEventListener('click', () => {
      this.audio.click();
      this.showUpgradeScreen();
    });
    document.querySelector('#btn-retry')?.addEventListener('click', () => {
      this.audio.click();
      this.startShift(this.shiftWon ? this.shift + 1 : this.shift);
    });
  }

  private wireUpgradeButtons(): void {
    for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-upgrade]')) {
      btn.addEventListener('click', () => {
        const id = btn.dataset.upgrade as UpgradeId;
        const cost = UPGRADES[id].cost(this.upgrades[id]);
        if (this.coins >= cost && this.upgrades[id] < UPGRADES[id].max) {
          this.coins -= cost;
          this.upgrades[id] += 1;
          this.audio.deliver();
          this.showUpgradeScreen();
        }
      });
    }
    document.querySelector('#btn-next-shift')?.addEventListener('click', () => {
      this.audio.click();
      this.startShift(this.shift + 1);
    });
  }

  private togglePause(): void {
    if (this.phase === 'drive') {
      this.phaseBeforePause = 'drive';
      this.phase = 'paused';
      this.hud.showOverlay('pause');
    } else if (this.phase === 'paused') {
      this.phase = this.phaseBeforePause;
      this.hud.showOverlay(null);
    }
  }

  // ------------------------------------------------------------------ update

  private update(delta: number, elapsed: number): void {
    // Time-scale runs the whole simulation N times per rendered frame so a
    // slow headless renderer still advances game time for bot playtests.
    for (let i = 0; i < this.timeScale; i++) {
      this.updateOnce(delta, elapsed);
    }
  }

  private updateOnce(delta: number, elapsed: number): void {
    this.frame += 1;
    this.elapsed = elapsed;
    if (resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr)) {
      this.postFx?.setSize(this.canvas.clientWidth, this.canvas.clientHeight);
    }

    const pressed = this.input.consumeJustPressed();
    if (pressed.has('Enter')) {
      void this.audio.unlock();
      if (this.phase === 'menu') this.startShift(1);
      else if (this.phase === 'results') this.startShift(this.shiftWon ? this.shift + 1 : this.shift);
      else if (this.phase === 'upgrade') this.startShift(this.shift + 1);
    }
    if (pressed.has('KeyR') && (this.phase === 'drive' || this.phase === 'results' || this.phase === 'paused')) {
      this.startShift(this.shift);
    }
    if (pressed.has('KeyP') && (this.phase === 'drive' || this.phase === 'paused')) {
      this.togglePause();
    }

    // ambient world always animates
    const duskT = this.phase === 'menu' ? 0.12 : duskProgress(this.shiftElapsed, this.cfg.timeLimit);
    // wind bed only runs while driving; outside the drive phase it fades out
    if (this.phase !== 'drive') this.audio.setWind(0, 0);
    this.applyDusk(duskT);
    this.traffic.update(delta, duskT);
    this.city.sway(elapsed);
    this.rain.update(delta, this.becak.group.position.x, this.becak.group.position.z);
    this.bursts.update(delta);
    this.pickupMarker.update(delta, elapsed);
    this.destMarker.update(delta, elapsed);
    this.updateCrashParticles(delta);

    if (this.phase === 'menu') {
      this.menuOrbit += delta * 0.08;
      const px = this.becak.group.position.x;
      const pz = this.becak.group.position.z;
      this.camera.position.set(px + Math.sin(this.menuOrbit) * 9, 4.5, pz + Math.cos(this.menuOrbit) * 9);
      this.camera.lookAt(px, 1.2, pz);
      this.becak.update(delta, elapsed);
      this.publishDiagnostics();
      return;
    }

    if (this.phase === 'countdown') {
      this.countdownT -= delta;
      const n = Math.ceil(this.countdownT - 0.2);
      if (n !== this.countdownShown && n >= 0) {
        this.countdownShown = n;
        this.hud.setCountdown(n);
      }
      if (this.countdownT <= 0.2) {
        this.hud.hideCountdown();
        this.phase = 'drive';
      }
      this.becak.update(delta, elapsed);
      this.updateCamera(delta, 0);
      this.publishDiagnostics();
      return;
    }

    if (this.phase !== 'drive') {
      this.publishDiagnostics();
      return;
    }

    // ---- drive ----
    this.shiftElapsed += delta;
    this.timeLeft = Math.max(0, this.cfg.timeLimit - this.shiftElapsed);
    this.invuln = Math.max(0, this.invuln - delta);
    this.potholeCooldown = Math.max(0, this.potholeCooldown - delta);

    const rain = rainIntensity(this.shiftElapsed, this.cfg);
    this.rain.setIntensity(rain);
    this.city.setWet(rain);
    // storm: occasional lightning + thunder during rain only
    this.updateLightning(delta, rain);

    // --- controls (autopilot overrides) ---
    let throttle = 0;
    let steerInput = 0;
    let brake = false;
    let boosting = false;
    if (this.autopilot) {
      const tgt = this.target;
      if (tgt) {
        // Road-aware routing: passengers wait at intersection corners, so
        // route Manhattan-style along the grid instead of straight-lining
        // through buildings like the first autopilot did.
        const key = `${tgt.x},${tgt.z}`;
        if (key !== this.autoTargetKey) {
          this.autoTargetKey = key;
          const nearestRoad = (v: number) =>
            ROAD_COORDS.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
          const p = this.becak.group.position;
          const rx = nearestRoad(p.x);
          const rz = nearestRoad(p.z);
          const txr = nearestRoad(tgt.x);
          const tzr = nearestRoad(tgt.z);
          const wps = [
            { x: rx, z: rz },
            { x: txr, z: rz },
            { x: txr, z: tzr },
            { x: tgt.x, z: tgt.z },
          ];
          this.autoWaypoints = wps.filter(
            (w, i) => i === 0 || Math.hypot(w.x - wps[i - 1].x, w.z - wps[i - 1].z) > 2,
          );
        }
        let dest: { x: number; z: number } = tgt;
        while (this.autoWaypoints.length > 0) {
          const wp = this.autoWaypoints[0];
          if (Math.hypot(wp.x - this.becak.group.position.x, wp.z - this.becak.group.position.z) < 4) {
            this.autoWaypoints.shift();
          } else {
            dest = wp;
            break;
          }
        }
        if (this.autoWaypoints.length === 0) dest = tgt;
        const dx = dest.x - this.becak.group.position.x;
        const dz = dest.z - this.becak.group.position.z;
        const desired = Math.atan2(dx, dz);
        const diff = wrapAngle(desired - this.becak.heading);
        steerInput = THREE.MathUtils.clamp(diff * 1.6, -1, 1);
        throttle = Math.abs(diff) < 1.1 ? 1 : 0.35;
        if (Math.abs(diff) > 2.4) brake = true;
        // crude avoidance: swerve away from a vehicle directly ahead
        const near = this.traffic.nearest(this.becak.group.position.x, this.becak.group.position.z);
        if (near && near.d < 10) {
          const vx = near.v.group.position.x - this.becak.group.position.x;
          const vz = near.v.group.position.z - this.becak.group.position.z;
          const ahead = vx * Math.sin(this.becak.heading) + vz * Math.cos(this.becak.heading);
          if (ahead > 0 && near.d < 9) {
            const side = vx * Math.cos(this.becak.heading) - vz * Math.sin(this.becak.heading);
            steerInput = side > 0 ? -1 : 1;
          }
        }
        boosting = Math.abs(diff) < 0.3 && Math.hypot(dx, dz) > 25 && this.boost > 0.3;
      }
    } else {
      const move = this.input.readMovement(new THREE.Vector2());
      // Keyboard right is +x, but the chase camera sits behind the becak
      // looking along forward = (sin h, cos h), so screen-right is
      // DECREASING heading — flip the sign. The autopilot already steers
      // in heading space (desired = atan2(dx, dz)), so it needs no flip.
      steerInput = -move.x;
      throttle = Math.max(0, -move.y);
      brake = move.y > 0.1;
      boosting = this.input.isDashHeld() && this.boost > 0;
    }

    // --- arcade physics ---
    const top = boosting ? boostTopSpeed(this.upgrades) : topSpeed(this.upgrades);
    const accel = this.tuning.acceleration + this.upgrades.engine * 1.6;
    const grip = 1 - rain * 0.35;
    if (throttle > 0) this.becak.speed += accel * throttle * delta * (boosting ? 1.5 : 1);
    if (brake) this.becak.speed -= 18 * delta;
    // drag + rolling resistance
    this.becak.speed -= this.becak.speed * 0.55 * delta;
    if (throttle <= 0 && !brake) this.becak.speed -= this.becak.speed * 0.9 * delta;
    // reverse cap / forward cap
    this.becak.speed = THREE.MathUtils.clamp(this.becak.speed, -4.5, top);
    if (Math.abs(this.becak.speed) < 0.05 && throttle <= 0) this.becak.speed = 0;

    const speedFactor = THREE.MathUtils.clamp(Math.abs(this.becak.speed) / 7, 0.25, 1);
    this.becak.heading += steerInput * steerAuthority(this.upgrades) * speedFactor * grip * delta * Math.sign(this.becak.speed || 1);
    const fx = Math.sin(this.becak.heading);
    const fz = Math.cos(this.becak.heading);
    this.becak.group.position.x += fx * this.becak.speed * delta;
    this.becak.group.position.z += fz * this.becak.speed * delta;
    this.becak.group.rotation.y = this.becak.heading;
    this.becak.velocity.set(fx * this.becak.speed, 0, fz * this.becak.speed);

    // boost meter
    if (boosting) this.boost = Math.max(0, this.boost - delta * 0.45);
    else this.boost = Math.min(1, this.boost + delta * 0.14);
    this.becak.setBrake(brake);

    // world bounds
    const p = this.becak.group.position;
    if (Math.abs(p.x) > WORLD_BOUND) { p.x = Math.sign(p.x) * WORLD_BOUND; this.becak.speed *= 0.6; }
    if (Math.abs(p.z) > WORLD_BOUND) { p.z = Math.sign(p.z) * WORLD_BOUND; this.becak.speed *= 0.6; }

    // block collisions (circle vs AABB, push out)
    for (const b of this.city.blockAabbs) {
      const cx = THREE.MathUtils.clamp(p.x, b.minX, b.maxX);
      const cz = THREE.MathUtils.clamp(p.z, b.minZ, b.maxZ);
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      const r = 1.0;
      if (d2 < r * r) {
        const d = Math.sqrt(d2) || 0.001;
        const push = r - d;
        p.x += (dx / d) * push;
        p.z += (dz / d) * push;
        this.becak.speed *= 0.82;
      }
    }

    // potholes (only the first cfg.potholes are active this shift)
    if (this.potholeCooldown <= 0) {
      for (let i = 0; i < this.cfg.potholes; i++) {
        const hole = this.city.potholes[i];
        if (Math.hypot(p.x - hole.x, p.z - hole.z) < hole.r + 0.4 && Math.abs(this.becak.speed) > 3) {
          this.becak.speed *= 0.55;
          this.shake = Math.max(this.shake, 0.35);
          this.potholeCooldown = 0.9;
          this.hud.floatText('POTHOLE!', 'bad');
          this.audio.crash();
          break;
        }
      }
    }

    // traffic collisions + near misses
    for (const v of this.traffic.vehicles) {
      const d = Math.hypot(v.group.position.x - p.x, v.group.position.z - p.z);
      const hitR = v.kind === 'car' ? 2.5 : 1.9;
      if (d < hitR && this.invuln <= 0) {
        this.damage += 1;
        this.combo = 0;
        this.invuln = 1.6;
        this.becak.speed *= -0.3;
        this.shake = 0.85;
        this.spawnCrashBurst(p.x, p.z);
        this.audio.crash();
        this.hud.flashDamage();
        this.hud.floatText('CRASH! -1 ♥', 'bad');
        if (this.damage >= maxDamage(this.upgrades)) {
          this.endShift(false);
          return;
        }
      } else if (!v.passed && isNearMiss(d, Math.abs(this.becak.speed), this.upgrades)) {
        v.passed = true;
        this.combo += 1;
        this.bestCombo = Math.max(this.bestCombo, this.combo);
        this.audio.nearMiss();
        this.bursts.spawn(v.group.position.x, 1.0, v.group.position.z, { color: '#ffd166', count: 20, speed: 5, life: 0.5 });
        this.hud.floatText(`NEAR MISS +COMBO x${this.combo}`, 'combo');
      } else if (d > 9) {
        v.passed = false;
      }
    }

    // passing whoosh: audio only — collision and near-miss above are untouched
    this.updateWhoosh();

    // passenger pickup / delivery
    if (!this.carrying && this.pickupMarker.active) {
      const d = Math.hypot(this.pickupMarker.group.position.x - p.x, this.pickupMarker.group.position.z - p.z);
      if (d < 3.2) {
        this.carrying = true;
        this.pickupMarker.hide();
        this.pickupAt = this.shiftElapsed;
        this.becak.setCarrying(true);
        this.becak.setPassengerColor(PASSENGER_TYPES[this.currentKind].color);
        this.audio.pickup(1);
        this.bursts.spawn(p.x, 1.4, p.z, { color: '#7bd389', count: 28, speed: 4, up: 5, life: 0.8 });
        this.hud.floatText('PICKED UP!', 'info');
        this.spawnDestination();
      } else if (this.shiftElapsed - this.passengerSpawnAt > PASSENGER_TYPES[this.currentKind].patience) {
        this.hud.floatText('Passenger gave up…', 'bad');
        this.spawnPassenger();
      }
    } else if (this.carrying && this.destMarker.active) {
      const d = Math.hypot(this.destMarker.group.position.x - p.x, this.destMarker.group.position.z - p.z);
      if (d < 3.2) {
        const fare = fareFor(this.currentKind, this.shiftElapsed - this.pickupAt, this.combo);
        const coins = coinsForFare(fare);
        this.score += fare;
        this.shiftScore += fare;
        this.coins += coins;
        this.deliveries += 1;
        this.combo += 1;
        this.bestCombo = Math.max(this.bestCombo, this.combo);
        this.carrying = false;
        this.becak.setCarrying(false);
        this.destMarker.hide();
        this.audio.deliver();
        this.bursts.spawn(p.x, 1.4, p.z, { color: '#ffd166', count: 28, speed: 4.5, up: 5.5, life: 0.9 });
        this.hud.floatText(`+Rp ${fare.toLocaleString('id-ID')} · +${coins} 🪙`, 'fare');
        if (this.deliveries >= this.cfg.quota) {
          this.endShift(true);
          return;
        }
        this.spawnPassenger();
      }
    }

    // audio: pedal/chain sound, ticks synced to the driver's crank
    this.audio.setEngine(Math.abs(this.becak.speed) / boostTopSpeed(this.upgrades), boosting, this.becak.pedalPhase);
    // wind bed follows speed + rain, sitting under the pedal ticks and SFX
    this.audio.setWind(Math.abs(this.becak.speed) / boostTopSpeed(this.upgrades), rain);

    // camera + HUD
    this.becak.update(delta, elapsed);
    this.updateCamera(delta, Math.abs(this.becak.speed) / boostTopSpeed(this.upgrades));
    this.updateHud(rain, duskT);

    if (this.timeLeft <= 0) {
      this.endShift(this.deliveries >= this.cfg.quota);
      return;
    }
    this.publishDiagnostics();
  }

  /** Lightning: occasional flash during rain only, drive phase only. */
  private updateLightning(dt: number, rain: number): void {
    if (rain < 0.35) return; // rain only — no strikes on a dry dusk
    this.lightningTimer -= dt;
    if (this.lightningTimer <= 0) {
      this.triggerLightning();
      // next strike in 8–25s of game time — never constant, never a strobe
      this.lightningTimer = 8 + this.rng() * 17;
    }
  }

  private triggerLightning(): void {
    this.lightningFlashUntil = performance.now() + 250;
    this.lightningFlash = 1;
    this.lightningStrikes += 1;
    // thunder follows the flash after a short random delay — distance feel
    this.audio.thunder(0.5 + this.rng() * 1.5);
  }

  /** Passing whoosh: nearest vehicle closing in fast. Audio only. */
  private updateWhoosh(): void {
    const p = this.becak.group.position;
    const near = this.traffic.nearest(p.x, p.z);
    const d = near ? near.d : Infinity;
    const closing = this.lastNearestD - d; // > 0 while the nearest vehicle approaches
    this.lastNearestD = d;
    if (!near || d > 7 || closing <= 0) return;
    if (this.elapsed - this.lastWhooshAt < 1) return; // ~1s cooldown, never spams
    this.lastWhooshAt = this.elapsed;
    this.audio.whoosh(near.v.speed + Math.abs(this.becak.speed));
  }

  private updateHud(rain: number, night: number): void {
    const p = this.becak.group.position;
    const speedKmh = Math.abs(this.becak.speed) * 3.6;
    const targetDist = this.target ? Math.hypot(this.target.x - p.x, this.target.z - p.z) : 0;
    this.hud.update({
      speedKmh,
      score: this.score,
      fare: this.shiftScore,
      coins: this.coins,
      combo: this.combo,
      bestCombo: this.bestCombo,
      deliveries: this.deliveries,
      quota: this.cfg.quota,
      timeLeft: this.timeLeft,
      damage: this.damage,
      maxDamage: maxDamage(this.upgrades),
      boost: this.boost,
      targetLabel: this.target?.label ?? '',
      targetDistance: targetDist,
      carrying: this.carrying,
      shift: this.shift,
      rain,
      night,
    });
    // minimap
    this.hud.drawMinimap(
      p.x, p.z, this.becak.heading,
      this.target,
      this.traffic.vehicles.map((v) => ({ x: v.group.position.x, z: v.group.position.z })),
      ROAD_COORDS,
      WORLD_BOUND,
    );
    // passenger arrow: bearing of target relative to camera forward
    if (this.target) {
      const camDir = new THREE.Vector3();
      this.camera.getWorldDirection(camDir);
      const camBearing = Math.atan2(camDir.x, camDir.z);
      const tgtBearing = Math.atan2(this.target.x - p.x, this.target.z - p.z);
      const rel = wrapAngle(tgtBearing - camBearing);
      this.hud.updateArrow(rel, true);
    } else {
      this.hud.updateArrow(0, false);
    }
  }

  private updateCamera(delta: number, speedNorm: number): void {
    const fx = Math.sin(this.becak.heading);
    const fz = Math.cos(this.becak.heading);
    const p = this.becak.group.position;
    if (this.cameraMode === 'side') {
      // debug/test view: profile shot of the driver so pedalling is visible
      const rx = -fz;
      const rz = fx;
      const desired = new THREE.Vector3(p.x + rx * 6.5, 1.9, p.z + rz * 6.5);
      this.camera.position.lerp(desired, 1 - Math.exp(-delta * 6));
      this.camera.lookAt(p.x, 1.0, p.z);
      this.camera.fov = 50;
      this.camera.updateProjectionMatrix();
      return;
    }
    const desired = new THREE.Vector3(p.x - fx * 8.2, 4.1, p.z - fz * 8.2);
    const lag = 1 - Math.exp(-delta / this.tuning.cameraLag);
    this.camera.position.lerp(desired, lag);
    // crash shake
    if (this.shake > 0.001) {
      this.shake = Math.max(0, this.shake - delta * 1.8);
      const s = this.shake * 0.35;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
    }
    this.camera.lookAt(p.x + fx * 4, 1.1, p.z + fz * 4);
    const targetFov = 58 + speedNorm * 16;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, delta * 4);
    this.camera.updateProjectionMatrix();
  }

  private applyDusk(t: number): void {
    let a = SKY_KEYS[0];
    let b = SKY_KEYS[SKY_KEYS.length - 1];
    for (let i = 0; i < SKY_KEYS.length - 1; i++) {
      if (t >= SKY_KEYS[i].t && t <= SKY_KEYS[i + 1].t) {
        a = SKY_KEYS[i];
        b = SKY_KEYS[i + 1];
        break;
      }
    }
    const f = THREE.MathUtils.clamp((t - a.t) / Math.max(0.001, b.t - a.t), 0, 1);
    const sky = a.sky.clone().lerp(b.sky, f);
    const fog = a.fog.clone().lerp(b.fog, f);
    (this.scene.background as THREE.Color).copy(sky);
    (this.scene.fog as THREE.Fog).color.copy(fog);
    this.sun.color.copy(a.sun.clone().lerp(b.sun, f));
    // lightning flash is a wall-clock 250ms pulse, derived here every frame
    // (not decayed per game sub-step) so it reads the same in real play
    // and under the timeScale test accelerator — and fades in every phase,
    // so a strike mid-shift never freezes the sky bright on the results screen
    this.lightningFlash = THREE.MathUtils.clamp((this.lightningFlashUntil - performance.now()) / 250, 0, 1);
    this.sun.intensity = THREE.MathUtils.lerp(a.sunI, b.sunI, f) + this.lightningFlash * 2.8;
    this.hemi.intensity = THREE.MathUtils.lerp(a.hemiI, b.hemiI, f) + this.lightningFlash * 0.8;
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(a.exposure, b.exposure, f);
    // sun sinks as night falls
    this.sunDisc.position.y = 38 - t * 34;
    (this.sunDisc.material as THREE.MeshBasicMaterial).color.setHSL(0.08 + t * 0.04, 0.9, 0.65 - t * 0.25);
    this.city.setNight(t);
    this.becak.setNight(t);
    // standing rules: night lights shimmer, fog drifts (subtle, no new objects)
    const shimmer = 1 + 0.05 * Math.sin(this.elapsed * 7);
    for (const m of this.city.lampHeads) m.emissiveIntensity *= shimmer;
    (this.scene.fog as THREE.Fog).far = 190 + Math.sin(this.elapsed * 0.12) * 5;
  }

  private spawnCrashBurst(x: number, z: number): void {
    const pos = this.crashParticles.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < 90; i++) {
      pos.setXYZ(i, x, 0.8, z);
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 6;
      this.crashVelocities[i * 3] = Math.cos(a) * sp;
      this.crashVelocities[i * 3 + 1] = 2 + Math.random() * 5;
      this.crashVelocities[i * 3 + 2] = Math.sin(a) * sp;
    }
    pos.needsUpdate = true;
    (this.crashParticles.material as THREE.PointsMaterial).opacity = 1;
    this.crashLife = 0.7;
  }

  private updateCrashParticles(dt: number): void {
    if (this.crashLife <= 0) return;
    this.crashLife -= dt;
    const pos = this.crashParticles.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < 90; i++) {
      pos.setX(i, pos.getX(i) + this.crashVelocities[i * 3] * dt);
      pos.setY(i, Math.max(0.05, pos.getY(i) + this.crashVelocities[i * 3 + 1] * dt));
      pos.setZ(i, pos.getZ(i) + this.crashVelocities[i * 3 + 2] * dt);
      this.crashVelocities[i * 3 + 1] -= 12 * dt;
    }
    pos.needsUpdate = true;
    (this.crashParticles.material as THREE.PointsMaterial).opacity = Math.max(0, this.crashLife / 0.7);
  }

  private render(): void {
    // info.autoReset is off (see constructor): reset once per frame so the
    // diagnostics count the scene + bloom passes of this frame, not just the
    // last fullscreen quad.
    this.renderer.info.reset();
    if (this.postFx) this.postFx.render();
    else this.renderer.render(this.scene, this.camera);
  }

  // ------------------------------------------------------------------ hooks

  private installTestHooks(): void {
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (value: number) => {
        this.rng = createSeededRandom(value);
      },
      setState: (name: string) => {
        if (name === 'active-play') {
          this.startShift(1);
          return { state: name };
        }
        if (name === 'complete') {
          this.startShift(1);
          this.endShift(true);
          return { state: name };
        }
        if (name === 'menu') {
          this.phase = 'menu';
          this.hud.showOverlay('menu');
          return { state: name };
        }
        throw new Error(`Unknown test state: ${name}`);
      },
      setPausedForScreenshot: (paused: boolean) => {
        if (paused && this.phase === 'drive') this.togglePause();
        else if (!paused && this.phase === 'paused') this.togglePause();
      },
      setReducedMotion: (enabled: boolean) => {
        if (enabled) this.becak.update(0, 0);
        this.render();
        this.publishDiagnostics();
      },
      hideDebugUi: (hidden: boolean) => {
        this.debugTools.setHidden(hidden);
      },
    };

    window.__becakDebug = {
      state: () => ({
        phase: this.phase,
        shift: this.shift,
        score: this.score,
        shiftScore: this.shiftScore,
        coins: this.coins,
        combo: this.combo,
        bestCombo: this.bestCombo,
        deliveries: this.deliveries,
        quota: this.cfg.quota,
        timeLeft: this.timeLeft,
        damage: this.damage,
        speed: this.becak.speed,
        carrying: this.carrying,
        pedalPhase: this.becak.pedalPhase,
        target: this.target,
        player: { x: this.becak.group.position.x, z: this.becak.group.position.z, heading: this.becak.heading },
        traffic: this.traffic.vehicles.length,
        nearestTraffic: this.traffic.nearest(this.becak.group.position.x, this.becak.group.position.z)?.d ?? -1,
        rain: this.rain.getIntensity(),
        lightning: this.lightningFlash,
        lightningStrikes: this.lightningStrikes,
      }),
      start: () => this.startShift(1),
      forceLightning: () => {
        this.triggerLightning();
        return { strikes: this.lightningStrikes };
      },
      autopilot: (on: boolean) => {
        this.autopilot = on;
      },
      setTimeLeft: (s: number) => {
        this.timeLeft = s;
        this.shiftElapsed = this.cfg.timeLimit - s;
      },
      setTimeScale: (n: number) => {
        this.timeScale = Math.max(1, Math.min(8, Math.floor(n)));
      },
      camera: (mode: 'chase' | 'side') => {
        this.cameraMode = mode;
      },
      addCoins: (n: number) => {
        this.coins += n;
      },
      teleportToTarget: () => {
        if (!this.target) return;
        this.becak.group.position.set(this.target.x - 4, 0, this.target.z);
        this.becak.heading = Math.atan2(this.target.x - this.becak.group.position.x, this.target.z - this.becak.group.position.z);
        this.becak.group.rotation.y = this.becak.heading;
        this.becak.speed = 0;
      },
      seed: (n: number) => {
        this.rng = createSeededRandom(n);
      },
    };
  }

  private publishDiagnostics(): void {
    const info = this.renderer.info;
    window.__THREE_GAME_DIAGNOSTICS__ = {
      frame: this.frame,
      elapsed: this.elapsed,
      score: this.score,
      targetScore: this.cfg.quota,
      complete: this.phase === 'results',
      player: {
        position: {
          x: this.becak.group.position.x,
          y: this.becak.group.position.y,
          z: this.becak.group.position.z,
        },
        speed: Math.abs(this.becak.speed),
      },
      renderer: {
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      },
      canvas: {
        clientWidth: this.canvas.clientWidth,
        clientHeight: this.canvas.clientHeight,
        width: this.canvas.width,
        height: this.canvas.height,
        dpr: Math.min(window.devicePixelRatio || 1, this.tuning.maxDpr),
      },
    };
  }

  private getElement(selector: string): HTMLElement {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing element: ${selector}`);
    return element;
  }
}
