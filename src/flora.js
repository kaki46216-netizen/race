// Bitki örtüsü ve kayalar: az çokgenli, kodla üretilen, InstancedMesh ile çizilen modeller.
import * as THREE from 'three';
import { makeRng, makeNoise2D, fbm, smoothstep } from './util.js';
import { GeoBuilder } from './geo.js';

function coneAt(gb, y, r, h, color, segs = 7) {
  const g = new THREE.ConeGeometry(r, h, segs, 1);
  gb.add(g, new THREE.Matrix4().makeTranslation(0, y + h / 2, 0), color);
  g.dispose();
}

function blobAt(gb, x, y, z, sx, sy, sz, color, detail = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const m = new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(x, y, z);
  gb.add(g, m, color);
  g.dispose();
}

function pineGeometry() {
  const gb = new GeoBuilder();
  gb.cyl(0, -0.3, 0, 0.18, 0.3, 2.6, 0x5a4030, 6);
  coneAt(gb, 1.5, 2.4, 3.6, 0x2c5a36);
  coneAt(gb, 3.5, 1.9, 3.1, 0x346a3b);
  coneAt(gb, 5.4, 1.25, 2.8, 0x3f7a41);
  return gb.build();
}

function umbrellaPineGeometry() {
  const gb = new GeoBuilder();
  gb.cyl(0, -0.3, 0, 0.2, 0.34, 6.4, 0x6b4a36, 6);
  blobAt(gb, 0, 6.9, 0, 3.7, 1.35, 3.7, 0x45803a);
  blobAt(gb, 1.3, 7.7, 0.6, 2.3, 0.95, 2.3, 0x578f3e);
  blobAt(gb, -1.5, 7.3, -0.9, 1.9, 0.8, 1.9, 0x3c7334, 0);
  return gb.build();
}

function cypressGeometry() {
  const gb = new GeoBuilder();
  gb.cyl(0, -0.3, 0, 0.14, 0.2, 1.4, 0x4a3a2c, 5);
  const g = new THREE.CylinderGeometry(0.06, 0.95, 9.6, 6, 3);
  // Gövdeyi biraz şişir
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const t = (y + 4.8) / 9.6;
    const bulge = 1 + 0.35 * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) * (1 - t);
    p.setX(i, p.getX(i) * bulge);
    p.setZ(i, p.getZ(i) * bulge);
  }
  g.computeVertexNormals();
  gb.add(g, new THREE.Matrix4().makeTranslation(0, 0.9 + 4.8, 0), 0x24512f);
  g.dispose();
  return gb.build();
}

function bushGeometry() {
  const gb = new GeoBuilder();
  gb.cyl(0, -0.3, 0, 0.16, 0.24, 1.8, 0x6a5540, 5);
  blobAt(gb, 0, 2.5, 0, 2.0, 1.45, 2.0, 0x7d9462);
  blobAt(gb, 1.1, 2.0, 0.5, 1.3, 1.0, 1.3, 0x6c8556, 0);
  blobAt(gb, -0.9, 2.2, -0.7, 1.2, 0.95, 1.2, 0x8aa06c, 0);
  return gb.build();
}

function rockGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 0);
  const p = g.attributes.position;
  const rng = makeRng(5);
  // Köşeleri hafifçe boz
  const seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = p.getX(i).toFixed(3) + ',' + p.getY(i).toFixed(3) + ',' + p.getZ(i).toFixed(3);
    let s = seen.get(key);
    if (!s) {
      s = 0.8 + rng() * 0.45;
      seen.set(key, s);
    }
    p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * 0.75, p.getZ(i) * s);
  }
  g.computeVertexNormals();
  const gb = new GeoBuilder();
  gb.add(g, null, 0x9a948a);
  g.dispose();
  return gb.build();
}

// reserved: [{x, z, r}] — bitki dikilmeyecek daireler.
export function buildFlora(scene, track, ground, reserved, quality) {
  const rng = makeRng(20240);
  const forest = makeNoise2D(333);
  const info = {};
  const density = quality === 'low' ? 0.55 : quality === 'ultra' ? 1.35 : 1;

  const types = {
    pine: { geom: pineGeometry(), near: [], far: [] },
    umbrella: { geom: umbrellaPineGeometry(), near: [], far: [] },
    cypress: { geom: cypressGeometry(), near: [], far: [] },
    bush: { geom: bushGeometry(), near: [], far: [] },
    rock: { geom: rockGeometry(), near: [], far: [] },
  };

  const isReserved = (x, z, pad) => {
    for (const r of reserved) {
      const dx = x - r.x;
      const dz = z - r.z;
      const rr = r.r + pad;
      if (dx * dx + dz * dz < rr * rr) return true;
    }
    return false;
  };

  // Bir noktaya bitki koymayı dener.
  const tryPlace = (kind, x, z, scale, minClear, tint) => {
    ground.sample(x, z, info);
    if (kind !== 'rock' && info.h < 2.7) return false;
    if (kind === 'rock' && info.h < -0.6) return false;
    if (info.dist < 96) {
      const i = track.nearestSample(x, z);
      if (i >= 0 && track.queryDist < Math.max(track.limL[i], track.limR[i]) + minClear) return false;
    }
    if (isReserved(x, z, kind === 'rock' ? 0 : 2)) return false;
    const list = info.dist < 150 ? types[kind].near : types[kind].far;
    list.push({ x, y: info.h, z, s: scale, r: rng() * Math.PI * 2, tint });
    return true;
  };

  const cx = (track.bounds.minX + track.bounds.maxX) / 2;
  const cz = (track.bounds.minZ + track.bounds.maxZ) / 2;

  // 1) Pist kenarı boyunca: hız hissi veren sıra ağaçlar
  for (let s = 0; s < track.length; s += 9) {
    for (const side of [1, -1]) {
      if (rng() > 0.62 * density) continue;
      const i = Math.round(s / track.ds) % track.n;
      const lim = side > 0 ? track.limL[i] : track.limR[i];
      const d = (lim + 5.5 + rng() * 15) * side;
      const x = track.px[i] + track.nx[i] * d;
      const z = track.pz[i] + track.nz[i] * d;
      const h = track.py[i];
      // Ana düzlükte deniz tarafını açık bırak
      const onMain = s > track.length - 330 || s < 300;
      if (onMain && side < 0 && rng() < 0.8) continue;
      let kind;
      const r = rng();
      if (h > 20) kind = r < 0.7 ? 'pine' : r < 0.85 ? 'cypress' : 'bush';
      else if (h > 10) kind = r < 0.4 ? 'pine' : r < 0.65 ? 'umbrella' : r < 0.85 ? 'cypress' : 'bush';
      else kind = r < 0.5 ? 'umbrella' : r < 0.75 ? 'cypress' : 'bush';
      tryPlace(kind, x, z, 0.85 + rng() * 0.5, 4.5, 0.85 + rng() * 0.3);
    }
  }

  // 2) Geniş alana serpiştirme: tepelerde çam ormanı, kıyıda fıstık çamı, yamaçlarda zeytin/çalı
  const AREA = 1500;
  const tries = Math.round(15000 * density);
  for (let t = 0; t < tries; t++) {
    const x = cx + (rng() * 2 - 1) * AREA;
    const z = cz + (rng() * 2 - 1) * AREA;
    const dc = Math.hypot(x - cx, z - cz);
    // Uzaklaştıkça seyrelt
    if (rng() < smoothstep(500, 1500, dc) * 0.85) continue;
    const f = fbm(forest, x * 0.0045, z * 0.0045, 3) * 0.5 + 0.5;
    ground.sample(x, z, info);
    const h = info.h;
    if (h < 2.7 || h > 150) continue;
    let kind;
    const r = rng();
    if (h > 16) {
      if (f < 0.42 && r > 0.25) continue;
      kind = r < 0.78 ? 'pine' : r < 0.9 ? 'bush' : 'cypress';
    } else if (h > 7) {
      if (f < 0.5 && r > 0.3) continue;
      kind = r < 0.35 ? 'pine' : r < 0.6 ? 'umbrella' : r < 0.8 ? 'bush' : 'cypress';
    } else {
      if (f < 0.55 && r > 0.22) continue;
      kind = r < 0.5 ? 'umbrella' : r < 0.8 ? 'bush' : 'cypress';
    }
    tryPlace(kind, x, z, 0.8 + rng() * 0.7, 5, 0.8 + rng() * 0.35);
  }

  // 3) Kayalar: kıyı boyunca ve yamaçlarda
  for (let t = 0; t < 1500 * density; t++) {
    const x = cx + (rng() * 2 - 1) * 1100;
    const z = cz + (rng() * 2 - 1) * 1100;
    ground.sample(x, z, info);
    const shore = info.h > -0.5 && info.h < 2.2;
    const hill = info.h > 30 && rng() < 0.12;
    if (!shore && !hill) continue;
    if (shore && rng() > 0.3) continue;
    tryPlace('rock', x, z, 0.6 + rng() * rng() * 3.2, 4, 0.85 + rng() * 0.3);
  }

  // InstancedMesh'leri kur
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const group = new THREE.Group();
  group.name = 'flora';
  let total = 0;
  for (const key of Object.keys(types)) {
    const T = types[key];
    for (const [list, shadow] of [
      [T.near, true],
      [T.far, false],
    ]) {
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(T.geom, mat, list.length);
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        dummy.position.set(it.x, it.y - (key === 'rock' ? 0.25 * it.s : 0.15), it.z);
        dummy.rotation.set(0, it.r, 0);
        const sy = key === 'rock' ? it.s : it.s * (0.9 + (i % 7) * 0.035);
        dummy.scale.set(it.s, sy, it.s);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        color.setRGB(it.tint, it.tint * (0.96 + (i % 5) * 0.02), it.tint * 0.95);
        mesh.setColorAt(i, color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = shadow && quality !== 'low';
      mesh.receiveShadow = false;
      mesh.matrixAutoUpdate = false;
      mesh.computeBoundingSphere();
      group.add(mesh);
      total += list.length;
    }
  }
  scene.add(group);
  return { group, count: total };
}
