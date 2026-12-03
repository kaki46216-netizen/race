// Pistin görsel ağları: asfalt, kerbler, çim/çakıl kenarlar, bariyerler,
// start-finiş çizgisi ve grid işaretleri.
import * as THREE from 'three';
import { makeRng } from './util.js';
import { CURB_WIDTH, GRAVEL_INSET } from './track.js';
import { GeoBuilder, canvasTexture } from './geo.js';

const ROAD_LIFT = 0.03;

function roadTexture(maxAniso) {
  return canvasTexture(
    512,
    1024,
    (ctx, w, h) => {
      const rng = makeRng(7);
      ctx.fillStyle = '#5a5c62';
      ctx.fillRect(0, 0, w, h);
      // Asfalt dokusu: ince benekler
      for (let i = 0; i < 26000; i++) {
        const v = 62 + Math.floor(rng() * 62);
        ctx.fillStyle = `rgba(${v},${v},${v + 4},${0.25 + rng() * 0.35})`;
        ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 2, 1 + rng() * 2);
      }
      // Lastik izlerinden koyulaşmış orta bölge
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.3, 'rgba(0,0,0,0.16)');
      g.addColorStop(0.7, 'rgba(0,0,0,0.16)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Uzunlamasına ince çizikler
      for (let i = 0; i < 60; i++) {
        ctx.fillStyle = `rgba(20,20,22,${0.05 + rng() * 0.08})`;
        ctx.fillRect(w * 0.12 + rng() * w * 0.76, 0, 2 + rng() * 5, h);
      }
      // Kenar çizgileri
      ctx.fillStyle = '#e9e7df';
      ctx.fillRect(13, 0, 8, h);
      ctx.fillRect(w - 21, 0, 8, h);
      // Orta kesik çizgi (karoda iki çizgi)
      ctx.fillStyle = 'rgba(233,231,223,0.9)';
      ctx.fillRect(w / 2 - 3, 0, 6, h * 0.22);
      ctx.fillRect(w / 2 - 3, h * 0.5, 6, h * 0.22);
    },
    { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.RepeatWrapping, anisotropy: maxAniso }
  );
}

export function buildTrackMeshes(scene, track, renderer) {
  const { n, px, py, pz, nx, nz, limL, limR, curbL, curbR, gravelL, gravelR, halfWidth: hw } = track;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const group = new THREE.Group();
  group.name = 'track';

  // --- Asfalt
  {
    const tiles = Math.max(1, Math.round(track.length / 24));
    const tileLen = track.length / tiles;
    const pos = new Float32Array((n + 1) * 2 * 3);
    const uv = new Float32Array((n + 1) * 2 * 2);
    for (let k = 0; k <= n; k++) {
      const i = k % n;
      const y = py[i] + ROAD_LIFT;
      pos.set([px[i] + nx[i] * hw, y, pz[i] + nz[i] * hw], k * 6);
      pos.set([px[i] - nx[i] * hw, y, pz[i] - nz[i] * hw], k * 6 + 3);
      const v = (k * track.ds) / tileLen;
      uv.set([0, v, 1, v], k * 4);
    }
    const idx = new Uint32Array(n * 6);
    for (let k = 0; k < n; k++) {
      const a = k * 2;
      idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], k * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ map: roadTexture(maxAniso), roughness: 0.86, metalness: 0.0, envMapIntensity: 0.5 });
    const road = new THREE.Mesh(g, mat);
    road.receiveShadow = true;
    group.add(road);
  }

  // --- Kerbler (kırmızı-beyaz), çim/çakıl kenarlar, bariyerler
  const curbs = new GeoBuilder();
  const walls = new GeoBuilder();
  const red = new THREE.Color(0xd1262b);
  const white = new THREE.Color(0xf0efe9);
  const wallWhite = new THREE.Color(0xe4e2dc);
  const wallRed = new THREE.Color(0xc9342f);
  const wallBlue = new THREE.Color(0x2f5d9e);
  const wallTop = new THREE.Color(0xf6f5f0);
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const C = new THREE.Vector3();
  const D = new THREE.Vector3();
  const rng = makeRng(99);

  const vergePos = [];
  const vergeCol = [];
  const vergeIdx = [];
  const grass = new THREE.Color(0x6a9a3e);
  const grassDark = new THREE.Color(0x58853a);
  const gravel = new THREE.Color(0xd7c493);
  const tmpC = new THREE.Color();

  for (const side of [1, -1]) {
    const lim = side > 0 ? limL : limR;
    const curb = side > 0 ? curbL : curbR;
    const grav = side > 0 ? gravelL : gravelR;
    // Çakıl bayrağını boyuna yumuşat
    const gravSm = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = -3; k <= 3; k++) s += grav[(i + k + n) % n];
      gravSm[i] = s / 7;
    }

    // Kenar şeridi: 5 kesit noktası
    const base = vergePos.length / 3;
    for (let k = 0; k <= n; k++) {
      const i = k % n;
      const offs = [hw - 0.05, hw + GRAVEL_INSET, lim[i] - 0.9, lim[i] + 1.6, lim[i] + 9];
      const drop = [-0.01, -0.02, -0.02, -0.06, -1.9];
      for (let c = 0; c < 5; c++) {
        const o = offs[c] * side;
        vergePos.push(px[i] + nx[i] * o, py[i] + drop[c], pz[i] + nz[i] * o);
        const jitter = 0.92 + rng() * 0.16;
        if (c === 1 || c === 2) tmpC.copy(grass).lerp(gravel, gravSm[i]);
        else if (c === 3) tmpC.copy(grassDark);
        else tmpC.copy(grass);
        vergeCol.push(tmpC.r * jitter, tmpC.g * jitter, tmpC.b * jitter);
      }
    }
    for (let k = 0; k < n; k++) {
      for (let c = 0; c < 4; c++) {
        const a = base + k * 5 + c;
        const b = a + 1;
        const d = a + 5;
        const e = d + 1;
        if (side > 0) vergeIdx.push(a, d, b, b, d, e);
        else vergeIdx.push(a, b, d, b, e, d);
      }
    }

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // Kerb
      if (curb[i] && curb[j]) {
        const o0 = hw * side;
        const o1 = (hw + CURB_WIDTH) * side;
        A.set(px[i] + nx[i] * o0, py[i] + 0.035, pz[i] + nz[i] * o0);
        B.set(px[j] + nx[j] * o0, py[j] + 0.035, pz[j] + nz[j] * o0);
        C.set(px[j] + nx[j] * o1, py[j] + 0.1, pz[j] + nz[j] * o1);
        D.set(px[i] + nx[i] * o1, py[i] + 0.1, pz[i] + nz[i] * o1);
        const col = i % 2 === 0 ? red : white;
        if (side > 0) curbs.quad(A, B, C, D, col);
        else curbs.quad(A, D, C, B, col);
      }
      // Bariyer: iç yüz, üst, dış yüz
      const H = 0.95;
      const T = 0.45;
      const oi = lim[i] * side;
      const oj = lim[j] * side;
      const oi2 = (lim[i] + T) * side;
      const oj2 = (lim[j] + T) * side;
      const accent = curb[i] ? wallRed : wallBlue;
      const col = Math.floor(i / 3) % 2 === 0 ? wallWhite : accent;
      const y0i = py[i] - 0.1;
      const y0j = py[j] - 0.1;
      // iç yüz (piste bakan)
      A.set(px[i] + nx[i] * oi, y0i, pz[i] + nz[i] * oi);
      B.set(px[j] + nx[j] * oj, y0j, pz[j] + nz[j] * oj);
      C.set(B.x, py[j] + H, B.z);
      D.set(A.x, py[i] + H, A.z);
      if (side > 0) walls.quad(A, B, C, D, col);
      else walls.quad(A, D, C, B, col);
      // üst
      const A2 = new THREE.Vector3(px[i] + nx[i] * oi2, py[i] + H, pz[i] + nz[i] * oi2);
      const B2 = new THREE.Vector3(px[j] + nx[j] * oj2, py[j] + H, pz[j] + nz[j] * oj2);
      if (side > 0) walls.quad(D, C, B2, A2, wallTop);
      else walls.quad(D, A2, B2, C, wallTop);
      // dış yüz
      const A3 = new THREE.Vector3(A2.x, y0i - 0.6, A2.z);
      const B3 = new THREE.Vector3(B2.x, y0j - 0.6, B2.z);
      if (side > 0) walls.quad(A2, B2, B3, A3, col);
      else walls.quad(A2, A3, B3, B2, col);
    }
  }

  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(vergePos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(vergeCol, 3));
    g.setIndex(vergeIdx);
    g.computeVertexNormals();
    const verge = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
    verge.receiveShadow = true;
    group.add(verge);
  }
  {
    const m = new THREE.Mesh(curbs.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.receiveShadow = true;
    group.add(m);
  }
  {
    const m = new THREE.Mesh(walls.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.receiveShadow = true;
    m.castShadow = true;
    group.add(m);
  }

  // --- Start/finiş çizgisi (damalı)
  {
    const tex = canvasTexture(
      256,
      32,
      (ctx, w, h) => {
        const cells = 24;
        const cw = w / cells;
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < cells; c++) {
            ctx.fillStyle = (r + c) % 2 === 0 ? '#f4f3ee' : '#17181c';
            ctx.fillRect(c * cw, (r * h) / 3, cw + 1, h / 3 + 1);
          }
        }
      },
      { anisotropy: maxAniso }
    );
    const p0 = track.pointAt(-0.9, 0, {});
    const p1 = track.pointAt(0.9, 0, {});
    const pos = [];
    const uv = [];
    const corners = [
      [p0, hw - 0.4, 0, 0],
      [p0, -(hw - 0.4), 1, 0],
      [p1, hw - 0.4, 0, 1],
      [p1, -(hw - 0.4), 1, 1],
    ];
    for (const [p, o, u, v] of corners) {
      pos.push(p.x + p.nx * o, p.y + ROAD_LIFT + 0.012, p.z + p.nz * o);
      uv.push(u, v);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const line = new THREE.Mesh(g, mat);
    line.receiveShadow = true;
    group.add(line);
  }

  group.traverse((o) => {
    o.matrixAutoUpdate = false;
  });
  scene.add(group);
  return group;
}

// Grid kutucukları: her start konumu için beyaz köşeli işaret.
export function buildGridMarks(scene, track, slots) {
  const gb = new GeoBuilder();
  const white = 0xf0efe9;
  const p = {};
  const q = {};
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const C = new THREE.Vector3();
  const D = new THREE.Vector3();
  const lift = ROAD_LIFT + 0.012;
  const strip = (s0, d0, s1, d1, width) => {
    // (s0,d0)-(s1,d1) arası ince şerit
    track.pointAt(s0, d0, p);
    track.pointAt(s1, d1, q);
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const l = Math.hypot(dx, dz) || 1;
    const ox = (-dz / l) * width * 0.5;
    const oz = (dx / l) * width * 0.5;
    A.set(p.x + ox, p.y + lift, p.z + oz);
    B.set(q.x + ox, q.y + lift, q.z + oz);
    C.set(q.x - ox, q.y + lift, q.z - oz);
    D.set(p.x - ox, p.y + lift, p.z - oz);
    gb.quad(A, B, C, D, white);
  };
  for (const slot of slots) {
    const front = slot.s + 2.6;
    strip(front, slot.d - 1.35, front, slot.d + 1.35, 0.16);
    strip(front, slot.d - 1.35, front - 1.6, slot.d - 1.35, 0.16);
    strip(front, slot.d + 1.35, front - 1.6, slot.d + 1.35, 0.16);
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(gb.build(), mat);
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);
  return mesh;
}
