import * as THREE from 'three';
import { createSeededRandom } from '../utils/random';

// Jakarta street grid: roads every 24 units, 7 x 7, road half-width 4.
export const GRID_SPACING = 24;
export const ROAD_COORDS = [-72, -48, -24, 0, 24, 48, 72];
export const ROAD_HALF = 4;
export const WORLD_BOUND = 88;
export const BLOCK_INSET = 1.4; // sidewalk ring width between road edge and solid block

export type SpawnPoint = { x: number; z: number };

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function groundTexture(): THREE.CanvasTexture {
  // One tile = one grid cell (24 units). Drawn once, repeated across the world.
  const tex = canvasTexture(512, (ctx, s) => {
    // sidewalk base
    ctx.fillStyle = '#3a3630';
    ctx.fillRect(0, 0, s, s);
    // sidewalk tile lines
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= s; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, s); ctx.moveTo(0, i); ctx.lineTo(s, i); ctx.stroke();
    }
    // roads: vertical + horizontal bands (road half-width 4 of 24 => 1/6 of tile each edge)
    const road = (s * ROAD_HALF * 2) / GRID_SPACING; // 170px
    ctx.fillStyle = '#23211f';
    ctx.fillRect(0, 0, s, road / 2);
    ctx.fillRect(0, s - road / 2, s, road / 2);
    ctx.fillRect(0, 0, road / 2, s);
    ctx.fillRect(s - road / 2, 0, road / 2, s);
    // asphalt speckle
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.02 + Math.random() * 0.05})`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    // asphalt patch variation: darker/lighter blotches inside the road bands
    for (let i = 0; i < 70; i++) {
      const band = Math.floor(Math.random() * 4);
      const w = 12 + Math.random() * 46;
      const h = 8 + Math.random() * 26;
      const light = Math.random() < 0.5;
      ctx.fillStyle = light
        ? `rgba(255,255,255,${0.03 + Math.random() * 0.05})`
        : `rgba(0,0,0,${0.08 + Math.random() * 0.12})`;
      let bx = 0;
      let by = 0;
      if (band === 0) { bx = Math.random() * s; by = Math.random() * (road / 2); }
      else if (band === 1) { bx = Math.random() * s; by = s - road / 2 + Math.random() * (road / 2); }
      else if (band === 2) { bx = Math.random() * (road / 2); by = Math.random() * s; }
      else { bx = s - road / 2 + Math.random() * (road / 2); by = Math.random() * s; }
      ctx.beginPath();
      ctx.ellipse(bx, by, w / 2, h / 2, Math.random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    // lane lines along road centres (tile edges are road centres)
    ctx.fillStyle = '#f2cd6b';
    ctx.fillRect(0, road / 4 - 4, s, 8);
    ctx.fillRect(0, s - road / 4 - 4, s, 8);
    ctx.fillRect(road / 4 - 4, 0, 8, s);
    ctx.fillRect(s - road / 4 - 4, 0, 8, s);
    // zebra crossing at the corner
    ctx.fillStyle = 'rgba(240,240,230,0.75)';
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(road / 2 + 8 + i * 14, 6, 8, road / 2 - 12);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 7);
  return tex;
}

function buildingTexture(rng: () => number): THREE.CanvasTexture {
  return canvasTexture(256, (ctx, s) => {
    const base = ['#4a3b52', '#54422f', '#3d4a55', '#5a3a3a', '#414e42'][Math.floor(rng() * 5)];
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, s, s);
    // lit windows — warm dusk glow, some floors dark, warm/cool mix
    for (let y = 16; y < s - 16; y += 28) {
      if (rng() < 0.16) continue; // whole floor dark
      for (let x = 14; x < s - 14; x += 26) {
        if (rng() < 0.5) {
          const roll = rng();
          ctx.fillStyle = roll < 0.7 ? '#ffd27a' : roll < 0.88 ? '#9fd8ff' : '#ff9d5c';
          ctx.globalAlpha = 0.45 + rng() * 0.55;
          ctx.fillRect(x, y, 14, 18);
        }
      }
    }
    ctx.globalAlpha = 1;
    // roof line + grime
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, 0, s, 10);
    ctx.fillRect(0, s - 8, s, 8);
  });
}

function neonSignTexture(text: string, fg: string, bg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = fg;
  ctx.font = 'bold 34px "Avenir Next", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface City {
  group: THREE.Group;
  spawnPoints: SpawnPoint[];
  potholes: { x: number; z: number; r: number }[];
  lampHeads: THREE.MeshStandardMaterial[];
  neonMaterials: THREE.MeshBasicMaterial[];
  /** Solid block AABBs (player slides around them). */
  blockAabbs: { minX: number; maxX: number; minZ: number; maxZ: number }[];
  setNight(night: number): void;
  /** Wet sheen: 0 = dry asphalt, 1 = rain-soaked (lower roughness, darker). */
  setWet(wet: number): void;
  /** Gentle tree sway (foliage moves with the wind, never falls). */
  sway(elapsed: number): void;
  /** Show only the first n potholes (difficulty ramp per shift). */
  setPotholes(n: number): void;
}

export function buildCity(seed: number, potholeCount: number): City {
  const rng = createSeededRandom(seed);
  const group = new THREE.Group();
  const lampHeads: THREE.MeshStandardMaterial[] = [];
  const neonMaterials: THREE.MeshBasicMaterial[] = [];
  const spawnPoints: SpawnPoint[] = [];
  const potholes: { x: number; z: number; r: number }[] = [];
  const blockAabbs: City['blockAabbs'] = [];

  // --- ground ---
  const groundMat = new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 0.85, metalness: 0.05 });
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD_BOUND * 2 + 48, WORLD_BOUND * 2 + 48),
    groundMat,
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, 12);
  ground.receiveShadow = true;
  group.add(ground);

  // --- buildings: one InstancedMesh per texture variant, boxes on each block ---
  const cells = 6; // blocks between 7 roads, centres -60..60
  const placements: { x: number; z: number; w: number; d: number; h: number; tex: number }[] = [];
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      const cx = -72 + i * GRID_SPACING + GRID_SPACING / 2;
      const cz = -72 + j * GRID_SPACING + GRID_SPACING / 2;
      // skip the central plaza block (Monas view corridor) — keep it a park
      if (i === 3 && j === 3) continue;
      const w = 10 + rng() * 3;
      const d = 10 + rng() * 3;
      const h = 5 + rng() * rng() * 16;
      placements.push({ x: cx, z: cz, w, d, h, tex: Math.floor(rng() * 5) });
      blockAabbs.push({
        minX: cx - w / 2 - BLOCK_INSET,
        maxX: cx + w / 2 + BLOCK_INSET,
        minZ: cz - d / 2 - BLOCK_INSET,
        maxZ: cz + d / 2 + BLOCK_INSET,
      });
    }
  }
  const texVariants = [
    buildingTexture(rng), buildingTexture(rng), buildingTexture(rng),
    buildingTexture(rng), buildingTexture(rng),
  ];
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  boxGeo.translate(0, 0.5, 0);
  const dummy = new THREE.Object3D();
  for (let v = 0; v < 5; v++) {
    const list = placements.filter((p) => p.tex === v);
    const mat = new THREE.MeshStandardMaterial({ map: texVariants[v], roughness: 0.9, metalness: 0.02 });
    const inst = new THREE.InstancedMesh(boxGeo, mat, list.length);
    list.forEach((p, k) => {
      dummy.position.set(p.x, 0, p.z);
      dummy.scale.set(p.w, p.h, p.d);
      dummy.rotation.y = 0;
      dummy.updateMatrix();
      inst.setMatrixAt(k, dummy.matrix);
    });
    inst.castShadow = true;
    inst.receiveShadow = true;
    group.add(inst);
  }

  // --- lane centre lines: unlit instanced strips so they stay readable at night ---
  const stripDay = new THREE.Color('#d9b45e');
  const stripNight = new THREE.Color('#f5cd68');
  const stripMat = new THREE.MeshBasicMaterial({ color: stripDay.clone() });
  const strips = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), stripMat, ROAD_COORDS.length * 2);
  ROAD_COORDS.forEach((rc, i) => {
    dummy.position.set(0, 0.015, rc);
    dummy.scale.set(176, 0.32, 1);
    dummy.rotation.set(-Math.PI / 2, 0, 0);
    dummy.updateMatrix();
    strips.setMatrixAt(i * 2, dummy.matrix);
    dummy.position.set(rc, 0.018, 0);
    dummy.scale.set(176, 0.32, 1);
    dummy.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    dummy.updateMatrix();
    strips.setMatrixAt(i * 2 + 1, dummy.matrix);
  });
  group.add(strips);

  // --- rooftop water tanks on some roofs (one instanced draw call) ---
  const tankSpots = placements.filter(() => rng() < 0.45);
  const tanks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: '#2e2822', roughness: 0.9 }),
    tankSpots.length,
  );
  tankSpots.forEach((p, k) => {
    dummy.position.set(p.x + (rng() - 0.5) * p.w * 0.4, p.h + 0.55, p.z + (rng() - 0.5) * p.d * 0.4);
    dummy.scale.set(1.1, 1.1, 1.1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    tanks.setMatrixAt(k, dummy.matrix);
  });
  group.add(tanks);

  // --- street-level shopfronts on two low buildings (awning + neon sign) ---
  const shopDefs = [
    { text: 'TOKO KELONTONG', fg: '#ff9f43', awning: '#d94f35' },
    { text: 'WARTEG 24', fg: '#7bd389', awning: '#2f7d5b' },
  ];
  const shopCandidates = placements.filter((p) => p.h < 11).slice(0, 2);
  for (const [i, p] of shopCandidates.entries()) {
    const shop = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 2.2, 0.5),
      new THREE.MeshStandardMaterial({ color: '#4a3a2c', roughness: 0.9 }),
    );
    base.position.y = 1.1;
    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(4.0, 0.14, 1.5),
      new THREE.MeshStandardMaterial({ color: shopDefs[i].awning, roughness: 0.8 }),
    );
    awning.position.set(0, 2.55, 0.45);
    awning.rotation.x = 0.18;
    const signTex = neonSignTexture(shopDefs[i].text, shopDefs[i].fg, '#140f0a');
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });
    neonMaterials.push(signMat);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.1), signMat);
    sign.position.set(0, 3.2, 0.3);
    shop.add(base, awning, sign);
    shop.position.set(p.x, 0, p.z + p.d / 2 + 0.25);
    group.add(shop);
  }

  // --- central park plaza (block 3,3): trees + pond, no buildings ---
  const treeMat = new THREE.MeshStandardMaterial({ color: '#2e5d33', roughness: 0.9 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3220', roughness: 0.95 });
  const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 2.2, 6);
  const crownGeo = new THREE.ConeGeometry(2.2, 4.5, 8);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, 9);
  const crowns = new THREE.InstancedMesh(crownGeo, treeMat, 9);
  const treeSpots: { x: number; z: number }[] = [];
  for (let i = 0; i < 9; i++) {
    const tx = -12 + (i % 3) * 12 + (rng() - 0.5) * 4;
    const tz = -12 + Math.floor(i / 3) * 12 + (rng() - 0.5) * 4;
    treeSpots.push({ x: tx, z: tz });
    dummy.position.set(tx, 1.1, tz);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.set(tx, 4.2, tz);
    dummy.updateMatrix();
    crowns.setMatrixAt(i, dummy.matrix);
  }
  crowns.castShadow = true;
  group.add(trunks, crowns);

  // --- Monas-like landmark silhouette far to the north (-z) ---
  const monas = new THREE.Group();
  const obeliskMat = new THREE.MeshStandardMaterial({ color: '#8a7f6a', roughness: 0.85 });
  const obelisk = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 4.5, 42, 8), obeliskMat);
  obelisk.position.y = 21;
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ffd166' });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(3.2, 6, 8), flameMat);
  flame.position.y = 45;
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 2.6, 2.5, 8), obeliskMat);
  cup.position.y = 41.5;
  monas.add(obelisk, cup, flame);
  monas.position.set(0, 0, -150);
  group.add(monas);

  // --- warung stalls with neon signs (on block corners facing roads) ---
  const warungDefs = [
    { text: 'WARUNG KOPI', fg: '#ff5d8f', bg: '#1c0f1e', x: -18, z: -30 },
    { text: 'SATE AYAM', fg: '#ffd166', bg: '#241a08', x: 30, z: -18 },
    { text: 'NASI GORENG', fg: '#7bd389', bg: '#0a1f12', x: 18, z: 30 },
    { text: 'BAKSO 88', fg: '#6ec6ff', bg: '#0a1626', x: -30, z: 18 },
    { text: 'ES TEH', fg: '#ff9f43', bg: '#221206', x: 54, z: -54 },
    { text: 'MARTABAK', fg: '#e58bff', bg: '#1e0f26', x: -54, z: 54 },
  ];
  const stallMat = new THREE.MeshStandardMaterial({ color: '#5a4632', roughness: 0.9 });
  const awningColors = ['#d94f35', '#2f7d5b', '#c98a2e', '#375a8a'];
  for (const [i, w] of warungDefs.entries()) {
    const stall = new THREE.Group();
    const counter = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.1, 2.2), stallMat);
    counter.position.y = 0.55;
    counter.castShadow = true;
    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(5, 0.15, 3),
      new THREE.MeshStandardMaterial({ color: awningColors[i % awningColors.length], roughness: 0.8 }),
    );
    awning.position.y = 2.6;
    awning.rotation.z = 0.08;
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#33302c', roughness: 0.9 });
    for (const px of [-2.3, 2.3]) {
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(px, 1.3, 1.2);
      stall.add(pole);
    }
    const signTex = neonSignTexture(w.text, w.fg, w.bg);
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });
    neonMaterials.push(signMat);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.7), signMat);
    sign.position.set(0, 3.6, 0);
    stall.add(counter, awning, sign);
    stall.position.set(w.x, 0, w.z);
    stall.rotation.y = (i % 2 === 0 ? 0 : Math.PI / 2) + (rng() - 0.5) * 0.4;
    group.add(stall);
  }

  // --- street lamps along every road (instanced: 3 draw calls, not 250) ---
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: '#22201e', roughness: 0.7, metalness: 0.4 });
  const lampHeadMat = new THREE.MeshStandardMaterial({
    color: '#fff2c4',
    emissive: '#ffd166',
    emissiveIntensity: 0.15,
  });
  lampHeads.push(lampHeadMat);
  const lampPositions: { x: number; z: number }[] = [];
  for (const rc of ROAD_COORDS) {
    for (const along of [-60, -36, -12, 12, 36, 60]) {
      lampPositions.push({ x: rc + ROAD_HALF + 0.7, z: along });
      lampPositions.push({ x: along, z: rc + ROAD_HALF + 0.7 });
    }
  }
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, 5.4, 6);
  const armGeo = new THREE.BoxGeometry(1.6, 0.09, 0.09);
  const headGeo = new THREE.SphereGeometry(0.28, 10, 8);
  const poles = new THREE.InstancedMesh(poleGeo, lampPoleMat, lampPositions.length);
  const arms = new THREE.InstancedMesh(armGeo, lampPoleMat, lampPositions.length);
  const heads = new THREE.InstancedMesh(headGeo, lampHeadMat, lampPositions.length);
  lampPositions.forEach((lp, i) => {
    dummy.position.set(lp.x, 2.7, lp.z);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    dummy.position.set(lp.x - 0.7, 5.35, lp.z);
    dummy.updateMatrix();
    arms.setMatrixAt(i, dummy.matrix);
    dummy.position.set(lp.x - 1.5, 5.3, lp.z);
    dummy.updateMatrix();
    heads.setMatrixAt(i, dummy.matrix);
  });
  group.add(poles, arms, heads);

  // --- warm light pools on the road under each lamp (one instanced draw call) ---
  const poolMat = new THREE.MeshBasicMaterial({
    color: '#ffca6a', transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const pools = new THREE.InstancedMesh(new THREE.CircleGeometry(2.1, 14), poolMat, lampPositions.length);
  lampPositions.forEach((lp, i) => {
    dummy.position.set(lp.x - 1.5, 0.02, lp.z);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(-Math.PI / 2, 0, 0);
    dummy.updateMatrix();
    pools.setMatrixAt(i, dummy.matrix);
  });
  group.add(pools);

  // --- potholes: dark patches on roads ---
  const potholeMat = new THREE.MeshStandardMaterial({ color: '#0d0c0b', roughness: 0.35, metalness: 0.25 });
  const potholeMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < potholeCount; i++) {
    const horizontal = rng() < 0.5;
    const road = ROAD_COORDS[Math.floor(rng() * ROAD_COORDS.length)];
    const along = -72 + rng() * 144;
    const x = horizontal ? along : road + (rng() - 0.5) * 4;
    const z = horizontal ? road + (rng() - 0.5) * 4 : along;
    const r = 1.1 + rng() * 0.9;
    const patch = new THREE.Mesh(new THREE.CircleGeometry(r, 14), potholeMat);
    patch.rotation.x = -Math.PI / 2;
    patch.position.set(x, 0.02, z);
    group.add(patch);
    potholeMeshes.push(patch);
    potholes.push({ x, z, r });
  }

  // --- passenger spawn points: at the curb, just off the road edge ---
  for (const rx of ROAD_COORDS) {
    for (const rz of ROAD_COORDS) {
      spawnPoints.push({ x: rx + ROAD_HALF + 0.4, z: rz + ROAD_HALF + 0.4 });
      spawnPoints.push({ x: rx - ROAD_HALF - 0.4, z: rz - ROAD_HALF - 0.4 });
    }
  }

  function setNight(night: number): void {
    for (const m of lampHeads) m.emissiveIntensity = 0.15 + night * 2.4;
    // push neon past 1.0 at night so it clears the bloom threshold and glows
    for (const m of neonMaterials) m.color.setScalar(0.6 + night * 0.8);
    stripMat.color.copy(stripDay).lerp(stripNight, night);
    poolMat.opacity = night * 0.14;
  }

  function setWet(wet: number): void {
    const w = THREE.MathUtils.clamp(wet, 0, 1);
    groundMat.roughness = 0.85 - w * 0.45;
    groundMat.metalness = 0.05 + w * 0.12;
    groundMat.color.setScalar(1 - w * 0.12);
  }

  function sway(elapsed: number): void {
    for (let i = 0; i < treeSpots.length; i++) {
      dummy.position.set(treeSpots[i].x, 4.2, treeSpots[i].z);
      dummy.scale.set(1, 1, 1);
      dummy.rotation.set(0, 0, Math.sin(elapsed * 0.8 + i * 1.7) * 0.03);
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);
    }
    crowns.instanceMatrix.needsUpdate = true;
  }

  function setPotholes(n: number): void {
    potholeMeshes.forEach((m, i) => {
      m.visible = i < n;
    });
  }

  return { group, spawnPoints, potholes, lampHeads, neonMaterials, blockAabbs, setNight, setWet, sway, setPotholes };
}
