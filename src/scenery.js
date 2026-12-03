// Çevre: start köprüsü, tribünler, pit binası, köy, deniz feneri, rüzgâr türbinleri,
// yel değirmenleri, yelkenliler, balonlar, bayraklar ve reklam panoları.
// Hepsi kodla üretilir; durağan parçalar birkaç ağda birleştirilir.
import * as THREE from 'three';
import { makeRng } from './util.js';
import { GeoBuilder, canvasTexture, FONT_STACK } from './geo.js';
import { buildFlora } from './flora.js';

const SPONSORS = [
  { title: 'POYRAZ LASTİK', sub: 'yol tutuşunun adı', bg: ['#0e4fb3', '#0a2f73'], fg: '#ffffff', accent: '#ffd23a' },
  { title: 'LODOS KARGO', sub: 'rüzgârdan hızlı', bg: ['#d92b23', '#8f1512'], fg: '#fff3d6', accent: '#ffd23a' },
  { title: 'KARAYEL ENERJİ', sub: 'gücünü rüzgârdan alır', bg: ['#17181c', '#2b2e36'], fg: '#f4c21a', accent: '#f4c21a' },
  { title: 'MELTEM GAZOZ', sub: 'serin serin', bg: ['#12a89c', '#0b6f78'], fg: '#ffffff', accent: '#ffe9a8' },
  { title: 'İMBAT DONDURMA', sub: 'kordon lezzeti', bg: ['#f6e7c8', '#f2c9a0'], fg: '#b02a52', accent: '#b02a52' },
  { title: 'SAMYELİ KLİMA', sub: 'sıcağa meydan okur', bg: ['#2f9a4a', '#1b5e33'], fg: '#ffffff', accent: '#d9f26a' },
  { title: 'BORA SİGORTA', sub: 'fırtınada yanınızda', bg: ['#6a35c2', '#3b1a7a'], fg: '#ffffff', accent: '#ffb347' },
  { title: 'FENER BURNU', sub: "Yelkovan GP'nin resmî pisti", bg: ['#14213d', '#0b1326'], fg: '#ff8a3d', accent: '#ffffff' },
  { title: 'RÜZGÂRGÜLÜ OTEL', sub: 'sekiz yönden esinti', bg: ['#f2f4f8', '#cfd6e2'], fg: '#14213d', accent: '#ff8a3d' },
  { title: 'YELKOVAN', sub: 'rüzgârı kovala', bg: ['#ff8a3d', '#e2541b'], fg: '#14213d', accent: '#ffffff' },
];

function fitText(ctx, text, maxW, size, weight = '800', italic = true) {
  let s = size;
  do {
    ctx.font = `${italic ? 'italic ' : ''}${weight} ${s}px ${FONT_STACK}`;
    if (ctx.measureText(text).width <= maxW) break;
    s -= 4;
  } while (s > 12);
  return s;
}

function makeAtlas(maxAniso) {
  const W = 2048;
  const H = 2048;
  const slots = {};
  const tex = canvasTexture(
    W,
    H,
    (ctx) => {
      ctx.fillStyle = '#15171c';
      ctx.fillRect(0, 0, W, H);
      const reg = (name, x, y, w, h, draw) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        ctx.translate(x, y);
        draw(ctx, w, h);
        ctx.restore();
        const pad = 3;
        slots[name] = { u0: (x + pad) / W, u1: (x + w - pad) / W, v0: 1 - (y + h - pad) / H, v1: 1 - (y + pad) / H };
      };
      // Start köprüsü afişi
      reg('banner', 0, 0, 2048, 160, (c, w, h) => {
        c.fillStyle = '#14213d';
        c.fillRect(0, 0, w, h);
        const cell = h / 4;
        for (let r = 0; r < 4; r++) {
          for (let k = 0; k < 7; k++) {
            c.fillStyle = (r + k) % 2 === 0 ? '#f4f3ee' : '#17181c';
            c.fillRect(k * cell, r * cell, cell, cell);
            c.fillRect(w - (k + 1) * cell, r * cell, cell, cell);
          }
        }
        c.fillStyle = '#ff8a3d';
        c.fillRect(7 * cell, h - 14, w - 14 * cell, 14);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        fitText(c, 'YELKOVAN GP', w * 0.5, 118);
        c.fillStyle = '#ffffff';
        c.fillText('YELKOVAN GP', w * 0.5, h * 0.46);
        c.font = `italic 700 34px ${FONT_STACK}`;
        c.fillStyle = '#ff8a3d';
        c.textAlign = 'left';
        c.fillText('FENER BURNU PİSTİ', 7 * cell + 30, h * 0.46);
        c.textAlign = 'right';
        c.fillText('RÜZGÂRI KOVALA', w - 7 * cell - 30, h * 0.46);
      });
      // Reklam panoları
      SPONSORS.forEach((sp, i) => {
        reg('sp' + i, (i % 2) * 1024, 160 + Math.floor(i / 2) * 256, 1024, 256, (c, w, h) => {
          const g = c.createLinearGradient(0, 0, w, h);
          g.addColorStop(0, sp.bg[0]);
          g.addColorStop(1, sp.bg[1]);
          c.fillStyle = g;
          c.fillRect(0, 0, w, h);
          // Çapraz vurgu şeritleri
          c.fillStyle = sp.accent;
          c.globalAlpha = 0.9;
          c.beginPath();
          c.moveTo(w - 150, 0);
          c.lineTo(w - 100, 0);
          c.lineTo(w - 190, h);
          c.lineTo(w - 240, h);
          c.fill();
          c.globalAlpha = 0.45;
          c.beginPath();
          c.moveTo(w - 80, 0);
          c.lineTo(w - 50, 0);
          c.lineTo(w - 140, h);
          c.lineTo(w - 170, h);
          c.fill();
          c.globalAlpha = 1;
          c.textAlign = 'left';
          c.textBaseline = 'middle';
          fitText(c, sp.title, w - 320, 128);
          c.fillStyle = sp.fg;
          c.fillText(sp.title, 48, h * 0.42);
          c.font = `italic 600 44px ${FONT_STACK}`;
          c.globalAlpha = 0.9;
          c.fillText(sp.sub, 52, h * 0.78);
          c.globalAlpha = 1;
        });
      });
      // Viraj okları
      reg('chevron', 0, 1440, 512, 160, (c, w, h) => {
        c.fillStyle = '#f4c21a';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#17181c';
        for (let k = 0; k < 3; k++) {
          const x = 40 + k * 160;
          c.beginPath();
          c.moveTo(x, 14);
          c.lineTo(x + 70, 14);
          c.lineTo(x + 130, h / 2);
          c.lineTo(x + 70, h - 14);
          c.lineTo(x, h - 14);
          c.lineTo(x + 60, h / 2);
          c.fill();
        }
      });
      reg('dark', 520, 1440, 64, 64, (c, w, h) => {
        c.fillStyle = '#1b1d23';
        c.fillRect(0, 0, w, h);
      });
      // Pit binası tabelası
      reg('pit', 0, 1610, 2048, 128, (c, w, h) => {
        c.fillStyle = '#14213d';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#ff8a3d';
        c.fillRect(0, h - 12, w, 12);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        // Yazı tipi genişliği sistemden sisteme değişir: sığacak boyutu ölç
        fitText(c, 'FENER BURNU PİSTİ  ·  YELKOVAN GP  ·  HOŞ GELDİNİZ', w - 80, 84);
        c.fillStyle = '#ffffff';
        c.fillText('FENER BURNU PİSTİ  ·  YELKOVAN GP  ·  HOŞ GELDİNİZ', w / 2, h * 0.46);
      });
    },
    { anisotropy: maxAniso }
  );
  return { tex, slots };
}

// Yerel XY düzleminde, +z'ye bakan dokulu dörtgen ekler.
const _p = new THREE.Vector3();
const _nq = new THREE.Vector3();
function quadUV(gb, m, w, h, slot) {
  const hw = w / 2;
  const hh = h / 2;
  const pts = [
    [-hw, -hh, slot.u0, slot.v0],
    [hw, -hh, slot.u1, slot.v0],
    [hw, hh, slot.u1, slot.v1],
    [-hw, hh, slot.u0, slot.v1],
  ];
  _nq.set(0, 0, 1).transformDirection(m);
  for (const k of [0, 1, 2, 0, 2, 3]) {
    const q = pts[k];
    _p.set(q[0], q[1], 0).applyMatrix4(m);
    gb.pos.push(_p.x, _p.y, _p.z);
    gb.nor.push(_nq.x, _nq.y, _nq.z);
    gb.col.push(1, 1, 1);
    gb.uv.push(q[2], q[3]);
  }
}

// Dünya uzayında verilen dört köşeden dokulu dörtgen (a-b alt kenar, d-c üst kenar).
function quadWorldUV(gb, a, b, c, d, slot, faceToward) {
  const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
  let order = [a, b, c, a, c, d];
  let uvs = [
    [slot.u0, slot.v0],
    [slot.u1, slot.v0],
    [slot.u1, slot.v1],
    [slot.u0, slot.v0],
    [slot.u1, slot.v1],
    [slot.u0, slot.v1],
  ];
  if (faceToward && n.dot(new THREE.Vector3().subVectors(faceToward, a)) < 0) {
    n.negate();
    order = [a, c, b, a, d, c];
    uvs = [uvs[0], uvs[2], uvs[1], uvs[3], uvs[5], uvs[4]];
  }
  for (let k = 0; k < 6; k++) {
    gb.pos.push(order[k].x, order[k].y, order[k].z);
    gb.nor.push(n.x, n.y, n.z);
    gb.col.push(1, 1, 1);
    gb.uv.push(uvs[k][0], uvs[k][1]);
  }
}

const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const RY = (a) => new THREE.Matrix4().makeRotationY(a);

export function buildScenery(scene, track, world, renderer, quality) {
  const ground = world.ground;
  const rng = makeRng(77);
  const L = track.length;
  const props = new GeoBuilder();
  const boards = new GeoBuilder(true);
  const reserved = [];
  const animated = [];
  const atlas = makeAtlas(renderer.capabilities.getMaxAnisotropy());
  const group = new THREE.Group();
  group.name = 'scenery';

  // Pist üzerinde (s, d) noktasında yerel çerçeve: +z ileri, +x sol. flip: 180° çevir.
  const frame = (s, d, flip = false, yOff = 0) => {
    const p = track.pointAt(s, d, {});
    const m = new THREE.Matrix4().makeRotationY(p.heading + (flip ? Math.PI : 0));
    m.setPosition(p.x, p.y + yOff, p.z);
    return { m, p };
  };
  const reserveLine = (m, x, z0, z1, r) => {
    for (let z = z0; z <= z1; z += r * 0.8) {
      const v = new THREE.Vector3(x, 0, z).applyMatrix4(m);
      reserved.push({ x: v.x, z: v.z, r });
    }
  };
  const limAt = (s, side) => {
    const i = Math.round((((s % L) + L) % L) / track.ds) % track.n;
    return side > 0 ? track.limL[i] : track.limR[i];
  };

  // ---------------------------------------------------------------- Start köprüsü
  const startLights = [];
  {
    const { m } = frame(0, 0);
    const half = track.limL[0] + 1.1;
    for (const sx of [-1, 1]) {
      props.box(sx * half, 4.3, 0, 1.0, 9.6, 1.0, 0x2a2e36, 0, m);
      props.box(sx * half, 0.4, 0, 1.9, 1.8, 1.9, 0xd9d6cf, 0, m);
    }
    props.box(0, 8.4, 0, half * 2 + 1, 1.1, 1.1, 0x2a2e36, 0, m);
    props.box(0, 10.1, 0, half * 2 - 2.6, 2.4, 0.3, 0x1c1f26, 0, m);
    quadUV(boards, m.clone().multiply(T(0, 10.1, -0.17)).multiply(RY(Math.PI)), half * 2 - 3, 2.15, atlas.slots.banner);
    quadUV(boards, m.clone().multiply(T(0, 10.1, 0.17)), half * 2 - 3, 2.15, atlas.slots.banner);
    // Işık kutusu (yaklaşan araçlara bakar)
    props.box(0, 7.25, -0.1, 8.2, 1.3, 0.5, 0x15171c, 0, m);
    const sg = new THREE.SphereGeometry(0.34, 14, 10);
    const glowTex = canvasTexture(64, 64, (c) => {
      const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 64, 64);
    });
    for (let k = 0; k < 5; k++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x2a0c0c });
      const bulb = new THREE.Mesh(sg, mat);
      // Sürücünün gözünden soldan sağa yansınlar (yerel +x pistin solu)
      const lx = 3.0 - k * 1.5;
      const v = new THREE.Vector3(lx, 7.25, -0.42).applyMatrix4(m);
      bulb.position.copy(v);
      group.add(bulb);
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glowTex, color: 0xff2a1a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })
      );
      glow.scale.set(3.2, 3.2, 1);
      glow.position.copy(new THREE.Vector3(lx, 7.25, -0.7).applyMatrix4(m));
      glow.visible = false;
      group.add(glow);
      startLights.push({ bulb, glow });
    }
  }

  // ---------------------------------------------------------------- Tribün
  const crowdPalette = [0xe2382f, 0x1f6fe0, 0xf2c230, 0xf2f4f8, 0x19b3a6, 0xff7a1a, 0x7a3fd1, 0x2fa84a, 0x23262d, 0xf08fb0, 0x9ad0f0];
  const skin = [0xf0c8a0, 0xd9a577, 0xb07a52, 0xf5d6b8];
  function grandstand(m, length, rows, accent) {
    const tierD = 0.9;
    const tierH = 0.55;
    const baseH = 1.3;
    const depth = rows * tierD;
    props.box(depth / 2 + 0.2, baseH / 2 - 1.5, 0, depth + 0.4, baseH + 3, length, 0xbdb8ae, 0, m);
    for (let r = 0; r < rows; r++) {
      const x = 0.2 + r * tierD + tierD / 2;
      const topY = baseH + (r + 1) * tierH;
      props.box(x, baseH + ((r + 1) * tierH) / 2, 0, tierD, (r + 1) * tierH, length, 0xc9c5bb, 0, m);
      props.box(x + 0.12, topY + 0.1, 0, tierD * 0.55, 0.2, length - 0.6, r % 2 ? accent : 0xe9e6de, 0, m);
      for (let z = -length / 2 + 0.6; z < length / 2 - 0.6; z += 0.68) {
        if (rng() > 0.84) continue;
        const jz = z + rng.range(-0.08, 0.08);
        const up = rng() < 0.12 ? 0.25 : 0; // ayağa kalkmış seyirciler
        props.box(x + 0.08, topY + 0.5 + up, jz, 0.3, 0.62, 0.44, rng.pick(crowdPalette), 0, m);
        props.box(x + 0.08, topY + 0.94 + up, jz, 0.21, 0.23, 0.21, rng.pick(skin), 0, m);
      }
    }
    const backX = 0.2 + depth + 0.3;
    const roofY = baseH + rows * tierH + 3.4;
    props.box(backX, roofY / 2 - 0.8, 0, 0.5, roofY + 1.6, length, 0x8f9aa8, 0, m);
    props.box(backX - depth * 0.56, roofY + 0.2, 0, depth * 1.3, 0.35, length + 2, 0xe9e6de, 0, m);
    props.box(backX - depth * 1.21, roofY + 0.05, 0, 0.3, 0.9, length + 2, accent, 0, m);
    for (let z = -length / 2 + 2; z <= length / 2 - 2; z += 12) {
      props.box(backX - 0.7, roofY / 2, z, 0.35, roofY, 0.35, 0x8f9aa8, 0, m);
    }
    reserveLine(m, depth / 2, -length / 2 - 4, length / 2 + 4, 11);
  }
  {
    // Ana tribün: start öncesi, pistin sol (kuzey) yanında
    const f = frame(L - 118, track.limL[0] + 4.5);
    grandstand(f.m, 124, 10, 0xff7a1a);
    // 1. viraj dışı
    const s1 = 352;
    const f2 = frame(s1, -(limAt(s1, -1) + 6), true);
    grandstand(f2.m, 58, 7, 0x1f6fe0);
    // Firkete girişi (iç taraf)
    const s3 = 1478;
    const f3 = frame(s3, -(limAt(s3, -1) + 6), true);
    grandstand(f3.m, 44, 6, 0xe2382f);
  }

  // ---------------------------------------------------------------- Pit binası
  {
    const length = 118;
    const { m } = frame(92, track.limL[0] + 7.5);
    const D = 12;
    const H = 7.6;
    props.box(D / 2, H / 2 - 1.5, 0, D, H + 3, length, 0xe9e6de, 0, m);
    const lint = [0xff7a1a, 0x1f6fe0, 0xe2382f, 0x19b3a6, 0xf2c230, 0x7a3fd1, 0x2fa84a, 0x23262d];
    let gi = 0;
    for (let z = -length / 2 + 6; z < length / 2 - 12; z += 8) {
      props.box(-0.05, 1.9, z, 0.2, 3.5, 5.8, 0x23262d, 0, m);
      props.box(-0.1, 3.95, z, 0.24, 0.5, 5.8, lint[gi++ % lint.length], 0, m);
    }
    props.box(-0.06, 5.85, -4, 0.2, 1.6, length - 22, 0x27405e, 0, m);
    props.box(D / 2 - 0.9, H + 0.2, 0, D + 3.4, 0.4, length + 1.5, 0x3a3f49, 0, m);
    // Yarış kontrol kulesi
    const tz = length / 2 - 6;
    props.box(D / 2, H + 4, tz, 9, 8, 9, 0xe9e6de, 0, m);
    props.box(D / 2, H + 6.3, tz, 9.3, 2.2, 9.3, 0x27405e, 0, m);
    props.box(D / 2, H + 8.3, tz, 10.6, 0.5, 10.6, 0x3a3f49, 0, m);
    props.cyl(D / 2, H + 8.5, tz, 0.06, 0.1, 5, 0xd9d6cf, 5, m);
    // Çatı tabelası
    props.box(-0.2, H + 1.5, -6, 0.3, 2.2, 60, 0x1c1f26, 0, m);
    quadUV(boards, m.clone().multiply(T(-0.37, H + 1.5, -6)).multiply(RY(-Math.PI / 2)), 59.4, 2.0, atlas.slots.pit);
    reserveLine(m, D / 2, -length / 2 - 4, length / 2 + 4, 12);
  }

  // ---------------------------------------------------------------- Köy (pistin ortasındaki yamaçta)
  const VILLAGE = { x: 28, z: -42 };
  {
    const wallCols = [0xf4efe4, 0xefe6d2, 0xf7f3ea, 0xe9dfc8, 0xf2e8da];
    const roofCols = [0xb5532f, 0xc0603a, 0xa84a2a, 0xba6a45];
    const shutter = [0x2b6cb0, 0x1f7a8c, 0x2b6cb0, 0x3d5a80, 0x7a3b2e];
    const placed = [];
    const house = (x, z, rot, w, d, h) => {
      const y = ground.height(x, z);
      const m = RY(rot).setPosition(x, y, z);
      props.box(0, h / 2 - 1.2, 0, w, h + 2.4, d, rng.pick(wallCols), 0, m);
      const roofH = 1.5 + rng() * 0.7;
      const cg = new THREE.ConeGeometry(1, roofH, 4, 1);
      const sx = (w / 2 + 0.45) / Math.SQRT1_2;
      const sz = (d / 2 + 0.45) / Math.SQRT1_2;
      const rm = m.clone().multiply(T(0, h + roofH / 2, 0)).multiply(new THREE.Matrix4().makeScale(sx, 1, sz)).multiply(RY(Math.PI / 4));
      props.add(cg, rm, rng.pick(roofCols));
      cg.dispose();
      const sc = rng.pick(shutter);
      props.box(-w * 0.18, 1.0, d / 2 + 0.05, 1.0, 2.0, 0.12, sc, 0, m);
      props.box(w * 0.22, 1.7, d / 2 + 0.05, 0.9, 1.0, 0.1, sc, 0, m);
      if (h > 4.2) {
        props.box(-w * 0.2, 4.0, d / 2 + 0.05, 0.9, 1.0, 0.1, sc, 0, m);
        props.box(w * 0.22, 4.0, d / 2 + 0.05, 0.9, 1.0, 0.1, sc, 0, m);
      }
      props.box(w / 2 + 0.05, 1.8, 0, 0.1, 1.0, 0.9, sc, 0, m);
      props.box(-w / 2 - 0.05, 1.8, 0, 0.1, 1.0, 0.9, sc, 0, m);
      props.box(w * 0.25, h + roofH * 0.6, -d * 0.2, 0.5, 1.4, 0.5, 0xd9cfc0, 0, m);
      reserved.push({ x, z, r: Math.max(w, d) * 0.75 });
    };
    // Cami
    {
      const x = VILLAGE.x - 6;
      const z = VILLAGE.z - 24;
      const y = ground.height(x, z);
      const m = RY(0.35).setPosition(x, y, z);
      props.box(0, 2.6, 0, 11, 8.2, 11, 0xf1ece0, 0, m);
      props.cyl(0, 6.6, 0, 5.2, 5.2, 1.2, 0xe4dece, 12, m);
      const dome = new THREE.SphereGeometry(4.9, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      props.add(dome, m.clone().multiply(T(0, 7.7, 0)).multiply(new THREE.Matrix4().makeScale(1, 0.82, 1)), 0x7f97a6);
      dome.dispose();
      props.cyl(0, 11.6, 0, 0.05, 0.12, 1.6, 0xd4af37, 5, m);
      // Minare
      props.cyl(7.2, -1, 4.6, 0.8, 0.95, 16, 0xf1ece0, 8, m);
      props.cyl(7.2, 12.6, 4.6, 1.35, 1.2, 0.5, 0xe4dece, 8, m);
      props.cyl(7.2, 13.1, 4.6, 0.7, 0.75, 4.2, 0xf1ece0, 8, m);
      const cap = new THREE.ConeGeometry(0.85, 3.6, 8);
      props.add(cap, m.clone().multiply(T(7.2, 17.3 + 1.8, 4.6)), 0x7f97a6);
      cap.dispose();
      props.box(0, 1.2, 5.55, 1.6, 2.6, 0.15, 0x3d5a80, 0, m);
      reserved.push({ x, z, r: 12 });
      placed.push({ x, z, r: 12 });
    }
    let made = 0;
    for (let t = 0; t < 400 && made < 26; t++) {
      const x = VILLAGE.x + rng.range(-95, 95);
      const z = VILLAGE.z + rng.range(-52, 58);
      const w = rng.range(6, 9.5);
      const d = rng.range(5.5, 8);
      const r = Math.max(w, d) * 0.5 + 4;
      if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r)) continue;
      const i = track.nearestSample(x, z);
      if (i >= 0 && track.queryDist < 60) continue;
      const h = rng() < 0.4 ? rng.range(5.4, 6.2) : rng.range(3.2, 3.9);
      house(x, z, rng.range(-0.5, 0.5) + (rng() < 0.5 ? 0 : Math.PI / 2), w, d, h);
      placed.push({ x, z, r });
      made++;
    }
  }

  // ---------------------------------------------------------------- Deniz feneri
  const LIGHTHOUSE = { x: -512, z: 150 };
  {
    const { x, z } = LIGHTHOUSE;
    const y = ground.height(x, z);
    const m = T(x, y, z);
    const rock = new THREE.IcosahedronGeometry(1, 1);
    props.add(rock, m.clone().multiply(new THREE.Matrix4().makeScale(8, 2.6, 8)), 0x9a948a);
    rock.dispose();
    props.cyl(0, 1.2, 0, 3.3, 3.6, 1.6, 0xd9d6cf, 12, m);
    const bands = 6;
    const bh = 3.6;
    for (let k = 0; k < bands; k++) {
      const r0 = 2.7 - k * 0.14;
      const r1 = 2.7 - (k + 1) * 0.14;
      props.cyl(0, 2.8 + k * bh, 0, r1, r0, bh, k % 2 ? 0xd1262b : 0xf4f2ec, 12, m);
    }
    const topY = 2.8 + bands * bh;
    props.cyl(0, topY, 0, 2.7, 2.7, 0.4, 0x2a2e36, 12, m);
    props.cyl(0, topY + 0.4, 0, 1.5, 1.5, 0.5, 0xf4f2ec, 10, m);
    const cap = new THREE.ConeGeometry(1.9, 1.9, 10);
    props.add(cap, m.clone().multiply(T(0, topY + 3.5 + 0.95, 0)), 0xd1262b);
    cap.dispose();
    // Fener odası (ışıklı) ve dönen huzme
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, 2.6, 10), new THREE.MeshBasicMaterial({ color: 0xffe2a0 }));
    lamp.position.set(x, y + topY + 0.9 + 1.3, z);
    group.add(lamp);
    const beamG = new THREE.ConeGeometry(2.4, 90, 10, 1, true);
    beamG.rotateX(-Math.PI / 2);
    beamG.translate(0, 0, 45);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xffe9b8, transparent: true, opacity: 0.04, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beam = new THREE.Group();
    const b1 = new THREE.Mesh(beamG, beamMat);
    const b2 = new THREE.Mesh(beamG, beamMat);
    b2.rotation.y = Math.PI;
    beam.add(b1, b2);
    beam.position.set(x, y + topY + 2.2, z);
    group.add(beam);
    animated.push((time) => {
      beam.rotation.y = time * 0.55;
    });
    reserved.push({ x, z, r: 11 });
  }

  // ---------------------------------------------------------------- Rüzgâr türbinleri
  {
    const spots = [
      [-262, -332],
      [-150, -322],
      [-40, -338],
      [80, -348],
      [192, -336],
      [302, -324],
      [432, -150],
      [448, -24],
    ];
    const bladeG = new GeoBuilder();
    {
      const b = new THREE.BoxGeometry(1.5, 23, 0.3, 1, 4, 1);
      const p = b.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const t = (p.getY(i) + 11.5) / 23; // 0 kök, 1 uç
        p.setX(i, p.getX(i) * (1 - 0.72 * t) + 0.25 * (1 - t));
        p.setZ(i, p.getZ(i) * (1 - 0.6 * t));
      }
      b.computeVertexNormals();
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Matrix4().makeRotationZ((k * Math.PI * 2) / 3).multiply(T(0, 12.4, 0));
        bladeG.add(b, m, 0xf4f4f0);
      }
      b.dispose();
      const hub = new THREE.SphereGeometry(1.2, 8, 6);
      bladeG.add(hub, new THREE.Matrix4().makeScale(1, 1, 1.5), 0xe2e2de);
      hub.dispose();
    }
    const rotorGeom = bladeG.build();
    const rotorMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const rotors = [];
    spots.forEach(([x, z], k) => {
      const y = ground.height(x, z);
      const m = T(x, y, z);
      const hgt = 46 + (k % 3) * 4;
      props.cyl(0, -1, 0, 0.95, 1.7, hgt + 1, 0xf0f0ec, 10, m);
      const face = 0.5 + (k % 2) * 0.12; // güneybatıya (denize) dönük
      const nm = m.clone().multiply(T(0, hgt, 0)).multiply(RY(face));
      props.box(0, 0.4, -1.4, 1.9, 1.8, 5.2, 0xe6e6e2, 0, nm);
      const rotor = new THREE.Mesh(rotorGeom, rotorMat);
      rotor.position.copy(new THREE.Vector3(0, 0.4, 1.9).applyMatrix4(nm));
      rotor.rotation.order = 'YXZ';
      rotor.rotation.y = face;
      group.add(rotor);
      rotors.push({ rotor, speed: 0.9 + (k % 4) * 0.12, phase: k * 1.3 });
      reserved.push({ x, z, r: 6 });
    });
    animated.push((time) => {
      for (const r of rotors) r.rotor.rotation.z = time * r.speed + r.phase;
    });
  }

  // ---------------------------------------------------------------- Yel değirmenleri (taş, yelkenli)
  {
    const sailG = new GeoBuilder();
    {
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI * 2) / 8;
        const m = new THREE.Matrix4().makeRotationZ(a);
        sailG.box(0, 3.3, 0, 0.14, 6.6, 0.14, 0x5a4030, 0, m);
        // Üçgen yelken bezi
        const A = new THREE.Vector3(0.1, 1.2, 0.05).applyMatrix4(m);
        const B = new THREE.Vector3(0.1, 6.3, 0.05).applyMatrix4(m);
        const C = new THREE.Vector3(2.3, 5.2, 0.05).applyMatrix4(m);
        sailG.quad(A, B, C, C, 0xf7f2e6);
      }
      sailG.cyl(0, 0, 0, 0.3, 0.3, 0.1, 0x5a4030, 6, new THREE.Matrix4().makeRotationX(Math.PI / 2));
    }
    const sailGeom = sailG.build();
    const sailMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    const mills = [];
    const place = (x, z, face) => {
      const y = ground.height(x, z);
      const m = T(x, y, z);
      props.cyl(0, -1.5, 0, 2.7, 3.3, 8.5, 0xf4efe4, 10, m);
      const roof = new THREE.ConeGeometry(3.3, 3.2, 10);
      props.add(roof, m.clone().multiply(T(0, 7 + 1.6, 0)), 0x8a6a4a);
      roof.dispose();
      props.box(0, 1.1, 0, 1.1, 2.2, 6.2, 0x3d5a80, face, m);
      const rotor = new THREE.Mesh(sailGeom, sailMat);
      rotor.rotation.order = 'YXZ';
      rotor.rotation.y = face;
      rotor.position.set(x + Math.sin(face) * 3.3, y + 6.2, z + Math.cos(face) * 3.3);
      rotor.castShadow = true;
      group.add(rotor);
      mills.push({ rotor, speed: 0.5 + rng() * 0.25, phase: rng() * 6 });
      reserved.push({ x, z, r: 9 });
    };
    const spots = [
      [918, -1, 15],
      [1002, 1, 17],
      [1105, -1, 16],
    ];
    for (const [s, side, back] of spots) {
      const p = track.pointAt(s, side * (limAt(s, side) + back), {});
      // Piste dönük dursun
      const face = Math.atan2(-p.nx * side, -p.nz * side);
      place(p.x, p.z, face);
    }
    place(VILLAGE.x + 70, VILLAGE.z - 66, 0.4);
    animated.push((time) => {
      for (const r of mills) r.rotor.rotation.z = time * r.speed + r.phase;
    });
  }

  // ---------------------------------------------------------------- Reklam panoları ve kemerler
  {
    const billboards = [
      [248, -1, 5, 0],
      [468, 1, 5, 1],
      [548, -1, 6, 2],
      [742, -1, 6, 3],
      [868, 1, 5, 4],
      [1012, 1, 6, 5],
      [1182, -1, 5, 6],
      [1336, -1, 5, 9],
      [1462, 1, 6, 8],
      [1748, 1, 5, 7],
      [1905, -1, 7, 0],
      [650, 1, 6, 7],
    ];
    for (const [s, side, back, slot] of billboards) {
      const p = track.pointAt(s, side * (limAt(s, side) + back), {});
      const y = ground.height(p.x, p.z);
      const rot = p.heading + Math.PI + side * 0.75;
      const m = RY(rot).setPosition(p.x, y, p.z);
      const w = 11;
      const h = 2.75;
      const cy = 3.4 + h / 2;
      props.box(0, cy, -0.12, w + 0.4, h + 0.4, 0.2, 0x2a2e36, 0, m);
      props.box(-w * 0.32, cy / 2 - 1, -0.3, 0.3, cy + 2, 0.3, 0x3a3f49, 0, m);
      props.box(w * 0.32, cy / 2 - 1, -0.3, 0.3, cy + 2, 0.3, 0x3a3f49, 0, m);
      quadUV(boards, m.clone().multiply(T(0, cy, 0.0)), w, h, atlas.slots['sp' + slot]);
      reserved.push({ x: p.x, z: p.z, r: 7 });
    }
    // Pisti aşan reklam kemerleri
    for (const [s, slot] of [
      [846, 9],
      [1292, 7],
    ]) {
      const { m } = frame(s, 0);
      const hl = limAt(s, 1) + 0.9;
      const hr = limAt(s, -1) + 0.9;
      const mid = (hl - hr) / 2;
      const span = hl + hr;
      props.box(hl, 3.6, 0, 1.0, 9.2, 1.0, 0x2a2e36, 0, m);
      props.box(-hr, 3.6, 0, 1.0, 9.2, 1.0, 0x2a2e36, 0, m);
      props.box(mid, 8.2, 0, span + 1, 2.6, 0.9, 0x1c1f26, 0, m);
      const bw = Math.min(span - 2, 2.3 * 4 * 2.6);
      quadUV(boards, m.clone().multiply(T(mid, 8.2, -0.47)).multiply(RY(Math.PI)), bw, 2.3, atlas.slots['sp' + slot]);
      quadUV(boards, m.clone().multiply(T(mid, 8.2, 0.47)), bw, 2.3, atlas.slots['sp' + slot]);
    }
  }

  // ---------------------------------------------------------------- Viraj okları (dış bariyerin üstünde)
  {
    const { n, px, py, pz, nx, nz, curv, limL, limR } = track;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const d = new THREE.Vector3();
    const center = new THREE.Vector3();
    for (let i = 0; i < n; i += 4) {
      const k = curv[i];
      if (Math.abs(k) < 0.0125) continue;
      const side = k > 0 ? -1 : 1; // dış taraf
      const j = (i + 2) % n;
      const oi = (side > 0 ? limL[i] : limR[i]) + 0.22;
      const oj = (side > 0 ? limL[j] : limR[j]) + 0.22;
      a.set(px[i] + nx[i] * oi * side, py[i] + 0.98, pz[i] + nz[i] * oi * side);
      b.set(px[j] + nx[j] * oj * side, py[j] + 0.98, pz[j] + nz[j] * oj * side);
      c.set(b.x, b.y + 1.05, b.z);
      d.set(a.x, a.y + 1.05, a.z);
      center.set(px[i], py[i] + 1, pz[i]);
      quadWorldUV(boards, a, b, c, d, atlas.slots.chevron, center);
    }
  }

  // ---------------------------------------------------------------- Bayraklar (ana düzlük, deniz tarafı)
  {
    const pos = [];
    const col = [];
    const wave = [];
    const flagCols = [0xff7a1a, 0xf2f4f8, 0x1f6fe0, 0xe2382f, 0xf2c230, 0x19b3a6];
    const cc = new THREE.Color();
    const dir = new THREE.Vector2(0.26, -0.966); // bayrakların uzandığı yön (deniz meltemi)
    const nrm = new THREE.Vector2(0.966, 0.26);
    let fi = 0;
    for (let s = L - 170; s <= L + 210; s += 19) {
      if (Math.abs(s - L) < 6) continue;
      const p = track.pointAt(s, -(limAt(s, -1) + 2.4), {});
      const y = p.y;
      props.cyl(p.x, y - 1, p.z, 0.06, 0.09, 8.6, 0xd9d6cf, 5);
      const W = 2.7;
      const Hh = 1.6;
      const SEG = 6;
      cc.set(flagCols[fi % flagCols.length]);
      const phase = fi * 1.7;
      fi++;
      for (let k = 0; k < SEG; k++) {
        const u0 = k / SEG;
        const u1 = (k + 1) / SEG;
        const quad = [
          [u0, 0],
          [u1, 0],
          [u1, 1],
          [u0, 0],
          [u1, 1],
          [u0, 1],
        ];
        for (const [u, v] of quad) {
          pos.push(p.x + dir.x * u * W, y + 5.9 + v * Hh, p.z + dir.y * u * W);
          const shade = v > 0.66 || v < 0.33 ? 1 : 0.86;
          col.push(cc.r * shade, cc.g * shade, cc.b * shade);
          wave.push(nrm.x, nrm.y, u, phase);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aWave', new THREE.Float32BufferAttribute(wave, 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 aWave;
        attribute vec3 color;
        uniform float uTime;
        varying vec3 vColor;
        void main() {
          float ph = aWave.z * 7.0 - uTime * 6.0 + aWave.w;
          float amp = aWave.z * 0.32;
          vec3 p = position;
          p.xz += aWave.xy * sin(ph) * amp;
          p.y += cos(ph * 0.7) * amp * 0.35 - aWave.z * aWave.z * 0.25;
          vColor = color * (0.82 + 0.25 * cos(ph));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          gl_FragColor = vec4(vColor, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      side: THREE.DoubleSide,
    });
    const flags = new THREE.Mesh(g, mat);
    flags.frustumCulled = false;
    group.add(flags);
    animated.push((time) => {
      mat.uniforms.uTime.value = time;
    });
  }

  // ---------------------------------------------------------------- Yelkenliler
  {
    const makeBoat = (sailColor, stripe) => {
      const gb = new GeoBuilder();
      const hull = new THREE.BoxGeometry(2.4, 1.1, 7.5, 1, 1, 3);
      const p = hull.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const z = p.getZ(i);
        const t = Math.max(0, z / 3.75);
        p.setX(i, p.getX(i) * (1 - 0.9 * t * t));
        if (p.getY(i) < 0) p.setX(i, p.getX(i) * 0.6);
      }
      hull.computeVertexNormals();
      gb.add(hull, T(0, 0.35, 0), 0xf4f4f0);
      hull.dispose();
      gb.box(0, 0.86, -0.4, 2.3, 0.14, 6.2, stripe);
      gb.box(0, 1.3, -1.2, 1.3, 0.8, 2.4, 0xe9e6de);
      gb.cyl(0, 0.9, 0.4, 0.06, 0.08, 10, 0x8a8a86, 5);
      const A = new THREE.Vector3(0, 10.6, 0.4);
      const B = new THREE.Vector3(0, 2.0, 0.4);
      const C = new THREE.Vector3(0.5, 2.0, -3.4);
      gb.quad(A, B, C, C, sailColor);
      const D = new THREE.Vector3(0, 9.4, 0.5);
      const E = new THREE.Vector3(0.35, 1.6, 3.5);
      const F = new THREE.Vector3(0, 1.6, 0.6);
      gb.quad(D, E, F, F, 0xf7f2e6);
      return gb.build();
    };
    const variants = [makeBoat(0xf7f2e6, 0x1f6fe0), makeBoat(0xe2382f, 0x23262d), makeBoat(0xffb347, 0x19b3a6)];
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    const boats = [];
    const spots = [
      [-140, 420, 170],
      [160, 470, 120],
      [420, 430, 90],
      [-640, 120, 110],
      [-720, 330, 160],
      [-380, 520, 140],
      [40, 760, 260],
      [-980, 520, 300],
    ];
    spots.forEach(([x, z, r], k) => {
      const mesh = new THREE.Mesh(variants[k % variants.length], mat);
      mesh.scale.setScalar(1.25);
      group.add(mesh);
      boats.push({ mesh, cx: x, cz: z, r, speed: (1.6 + (k % 3) * 0.5) * (k % 2 ? 1 : -1), phase: k * 2.1 });
    });
    animated.push((time) => {
      for (const b of boats) {
        const a = b.phase + (time * b.speed) / b.r;
        b.mesh.position.set(b.cx + Math.sin(a) * b.r, -0.15 + Math.sin(time * 0.9 + b.phase) * 0.12, b.cz + Math.cos(a) * b.r);
        b.mesh.rotation.set(Math.sin(time * 0.7 + b.phase) * 0.04, a + (b.speed > 0 ? Math.PI / 2 : -Math.PI / 2), 0.1 + Math.sin(time * 0.5 + b.phase) * 0.05, 'YXZ');
      }
    });
  }

  // ---------------------------------------------------------------- Sıcak hava balonları
  {
    const makeBalloon = (c1, c2) => {
      const gb = new GeoBuilder();
      const SEG = 12;
      const sph = new THREE.SphereGeometry(1, SEG, 9).toNonIndexed();
      const p = sph.attributes.position;
      const colors = [];
      const ca = new THREE.Color(c1);
      const cb = new THREE.Color(c2);
      for (let i = 0; i < p.count; i += 3) {
        // Yüzün ortasına göre boyuna şerit
        const mx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
        const mz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
        const a = Math.atan2(mz, mx) + Math.PI;
        const stripe = Math.floor((a / (Math.PI * 2)) * SEG + 0.001) % 2;
        const c = stripe ? ca : cb;
        for (let k = 0; k < 3; k++) colors.push(c.r, c.g, c.b);
      }
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        if (y < -0.15) {
          const t = (-0.15 - y) / 0.85;
          const s = 1 - 0.78 * t;
          p.setXYZ(i, p.getX(i) * s, y - t * 0.35, p.getZ(i) * s);
        }
      }
      sph.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      sph.computeVertexNormals();
      gb.add(sph, new THREE.Matrix4().makeScale(8, 9, 8));
      sph.dispose();
      gb.box(0, -14.6, 0, 1.7, 1.4, 1.7, 0x8a6a4a);
      for (const [dx, dz] of [
        [-0.75, -0.75],
        [0.75, -0.75],
        [-0.75, 0.75],
        [0.75, 0.75],
      ]) {
        gb.box(dx, -12.6, dz, 0.05, 2.8, 0.05, 0x4a3a2c);
      }
      return gb.build();
    };
    const variants = [makeBalloon(0xe2382f, 0xf7f2e6), makeBalloon(0xff8a3d, 0xf2c230), makeBalloon(0x19b3a6, 0xf7f2e6), makeBalloon(0x7a3fd1, 0xf2c230), makeBalloon(0x1f6fe0, 0xff8a3d)];
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const balloons = [];
    const spots = [
      [150, 95, -330],
      [-90, 78, -80],
      [390, 130, -210],
      [-330, 105, -270],
      [60, 60, 40],
      [520, 170, 60],
      [-160, 150, -520],
    ];
    spots.forEach(([x, y, z], k) => {
      const mesh = new THREE.Mesh(variants[k % variants.length], mat);
      group.add(mesh);
      balloons.push({ mesh, x, y, z, phase: k * 1.9 });
    });
    animated.push((time) => {
      for (const b of balloons) {
        b.mesh.position.set(b.x + Math.sin(time * 0.03 + b.phase) * 40, b.y + Math.sin(time * 0.21 + b.phase) * 4, b.z + Math.cos(time * 0.025 + b.phase) * 40);
        b.mesh.rotation.y = time * 0.05 + b.phase;
      }
    });
  }

  // ---------------------------------------------------------------- Ağları oluştur
  const propMesh = new THREE.Mesh(props.build(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  propMesh.castShadow = true;
  propMesh.receiveShadow = true;
  propMesh.matrixAutoUpdate = false;
  group.add(propMesh);
  const boardMesh = new THREE.Mesh(boards.build(), new THREE.MeshLambertMaterial({ map: atlas.tex }));
  boardMesh.matrixAutoUpdate = false;
  group.add(boardMesh);
  scene.add(group);

  const flora = buildFlora(scene, track, ground, reserved, quality);

  const RED_ON = new THREE.Color(0xff2a1a);
  const RED_OFF = new THREE.Color(0x2a0c0c);
  const GREEN_ON = new THREE.Color(0x38ff5a);

  return {
    group,
    flora,
    // n: yanan ışık sayısı (0..5); mode: 'red' | 'green'
    setStartLights(n, mode = 'red') {
      for (let k = 0; k < startLights.length; k++) {
        const on = k < n;
        const L1 = startLights[k];
        L1.bulb.material.color.copy(on ? (mode === 'green' ? GREEN_ON : RED_ON) : RED_OFF);
        L1.glow.visible = on;
        L1.glow.material.color.copy(mode === 'green' ? GREEN_ON : RED_ON);
      }
    },
    update(time) {
      for (const fn of animated) fn(time);
    },
  };
}
