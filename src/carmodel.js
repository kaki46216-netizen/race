// Araba modeli: tamamen kodla üretilen, az çokgenli bir spor kupa.
// Gövde, kesitlerin boyuna birleştirilmesiyle (loft) oluşturulur.
import * as THREE from 'three';
import { clamp } from './util.js';
import { GeoBuilder, canvasTexture, FONT_STACK } from './geo.js';

export const WHEEL_RADIUS = 0.34;
const WHEEL_VIS_X = 0.86; // görsel tekerlek merkezi (gövdeden hafif dışarıda)
const AXLE_F = 1.36;
const AXLE_R = -1.3;

// Gövde kesitleri: [z, alt y, omuz y, yarı genişlik, bombe]
const BODY = [
  [-2.2, 0.36, 0.76, 0.76, 0.02],
  [-2.08, 0.22, 0.85, 0.9, 0.03],
  [-1.72, 0.18, 0.9, 0.955, 0.03],
  [-0.9, 0.15, 0.88, 0.96, 0.03],
  [-0.1, 0.15, 0.83, 0.95, 0.035],
  [0.8, 0.15, 0.78, 0.95, 0.05],
  [1.5, 0.17, 0.7, 0.94, 0.06],
  [2.0, 0.2, 0.58, 0.86, 0.05],
  [2.22, 0.31, 0.5, 0.64, 0.03],
];
// Kabin kesitleri: [z, taban y, taban yarı genişlik, tavan y, tavan yarı genişlik]
const CABIN = [
  [-1.58, 0.905, 0.8, 0.93, 0.66],
  [-0.72, 0.875, 0.86, 1.215, 0.6],
  [0.02, 0.83, 0.86, 1.235, 0.62],
  [0.86, 0.775, 0.8, 0.8, 0.7],
];
const STRIPE_OUT = 0.32;
const STRIPE_IN = 0.1;

function bodyRing(st) {
  const [z, yb, yt, hw, cr] = st;
  const so = Math.min(STRIPE_OUT, hw - 0.12);
  const half = [
    [0, yb],
    [hw - 0.1, yb],
    [hw, yb + 0.16],
    [hw, yt - 0.16],
    [hw - 0.07, yt - 0.02],
    [so, yt + cr * 0.55],
    [STRIPE_IN, yt + cr * 0.95],
    [0, yt + cr],
  ];
  const ring = [];
  for (let i = 0; i < half.length; i++) ring.push(new THREE.Vector3(half[i][0], half[i][1], z));
  for (let i = half.length - 2; i >= 1; i--) ring.push(new THREE.Vector3(-half[i][0], half[i][1], z));
  return ring; // 14 nokta
}

// Dışa bakacak biçimde dörtgen ekler (merkeze göre yön denetimi).
const _ab = new THREE.Vector3();
const _ac = new THREE.Vector3();
const _mid = new THREE.Vector3();
function quadOut(gb, a, b, c, d, color, center) {
  _ab.subVectors(b, a);
  _ac.subVectors(c, a);
  _ab.cross(_ac);
  _mid.copy(a).add(b).add(c).add(d).multiplyScalar(0.25).sub(center);
  if (_ab.dot(_mid) >= 0) gb.quad(a, b, c, d, color);
  else gb.quad(a, d, c, b, color);
}

function buildPaintGeometry(paint, trim) {
  const gb = new GeoBuilder();
  const dark = 0x15161a;
  const rings = BODY.map(bodyRing);
  const N = rings[0].length;
  const center = new THREE.Vector3();
  for (let s = 0; s < rings.length - 1; s++) {
    const A = rings[s];
    const B = rings[s + 1];
    center.set(0, 0.5, (A[0].z + B[0].z) / 2);
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      // Yüz türü: 0-1 ve 13-0 alt; 5-6 ve 8-9 şerit
      let col = paint;
      if (i === 0 || i === N - 1) col = dark;
      else if (i === 1 || i === N - 2) col = dark;
      else if (i === 5 || i === 8) col = trim;
      quadOut(gb, A[i], A[j], B[j], B[i], col, center);
    }
  }
  // Ön ve arka kapak
  for (const [ring, zc] of [
    [rings[0], -1],
    [rings[rings.length - 1], 1],
  ]) {
    const c = new THREE.Vector3(0, 0, ring[0].z);
    let sy = 0;
    for (const p of ring) sy += p.y;
    c.y = sy / ring.length;
    center.set(0, c.y, ring[0].z - zc);
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      quadOut(gb, c, ring[i], ring[j], ring[j], zc > 0 ? paint : paint, center);
    }
  }
  // Tavan (şeritli) ve arka sütunlar
  const cab = CABIN;
  const top = (k) => {
    const [z, , , yt, ht] = cab[k];
    return [ht, STRIPE_OUT, STRIPE_IN, -STRIPE_IN, -STRIPE_OUT, -ht].map((x) => new THREE.Vector3(x, yt + (Math.abs(x) < ht ? 0.012 : 0), z));
  };
  const t1 = top(1);
  const t2 = top(2);
  center.set(0, 0.6, -0.35);
  for (let i = 0; i < 5; i++) {
    const col = i === 1 || i === 3 ? trim : paint;
    quadOut(gb, t1[i], t1[i + 1], t2[i + 1], t2[i], col, center);
  }
  // Arka sütun yan yüzleri (C sütunu)
  for (const sx of [1, -1]) {
    const a = new THREE.Vector3(sx * cab[0][2], cab[0][1], cab[0][0]);
    const b = new THREE.Vector3(sx * cab[1][2], cab[1][1], cab[1][0]);
    const c = new THREE.Vector3(sx * cab[1][4], cab[1][3], cab[1][0]);
    const d = new THREE.Vector3(sx * cab[0][4], cab[0][3], cab[0][0]);
    center.set(0, 0.9, -1.1);
    quadOut(gb, a, b, c, d, paint, center);
  }
  // Aynalar
  for (const sx of [1, -1]) {
    gb.box(sx * 1.0, 0.9, 0.62, 0.2, 0.11, 0.14, paint);
    gb.box(sx * 0.93, 0.87, 0.62, 0.1, 0.04, 0.06, dark);
  }
  // Arka kanat
  gb.box(0, 1.08, -2.02, 1.74, 0.045, 0.34, trim);
  for (const sx of [1, -1]) {
    gb.box(sx * 0.87, 1.03, -2.02, 0.035, 0.2, 0.4, paint);
    gb.box(sx * 0.5, 0.97, -1.98, 0.05, 0.2, 0.12, dark);
  }
  return gb.build();
}

function buildGlassGeometry() {
  const gb = new GeoBuilder();
  const glass = 0x0d1219;
  const cab = CABIN;
  const P = (k, top, sx) => new THREE.Vector3(sx * (top ? cab[k][4] : cab[k][2]), top ? cab[k][3] : cab[k][1], cab[k][0]);
  const center = new THREE.Vector3(0, 0.7, -0.35);
  // Arka cam
  quadOut(gb, P(0, 1, 1), P(0, 1, -1), P(1, 1, -1), P(1, 1, 1), glass, center);
  // Ön cam
  quadOut(gb, P(2, 1, 1), P(2, 1, -1), P(3, 1, -1), P(3, 1, 1), glass, center);
  for (const sx of [1, -1]) {
    // Yan camlar
    quadOut(gb, P(1, 0, sx), P(2, 0, sx), P(2, 1, sx), P(1, 1, sx), glass, center);
    // Ön üçgen cam
    quadOut(gb, P(2, 0, sx), P(3, 0, sx), P(3, 1, sx), P(2, 1, sx), glass, center);
  }
  // Arka güverte ile kabin arasındaki küçük boşluğu kapat
  quadOut(gb, P(0, 0, 1), P(0, 0, -1), P(0, 1, -1), P(0, 1, 1), glass, center.clone().setZ(-1.2));
  quadOut(gb, P(3, 0, 1), P(3, 0, -1), P(3, 1, -1), P(3, 1, 1), glass, center.clone().setZ(0.4));
  return gb.build();
}

function buildTrimGeometry() {
  const gb = new GeoBuilder();
  const black = 0x15161a;
  const gray = 0x2a2c33;
  // Ön dudak, yan etekler, difüzör, ızgara
  gb.box(0, 0.2, 2.1, 1.66, 0.045, 0.34, black);
  gb.box(0, 0.37, 2.215, 1.0, 0.13, 0.06, black);
  for (const sx of [1, -1]) {
    gb.box(sx * 0.945, 0.2, 0.05, 0.07, 0.1, 2.0, black);
    gb.box(sx * 0.6, 0.33, 2.15, 0.26, 0.1, 0.12, gray);
  }
  gb.box(0, 0.28, -2.14, 1.5, 0.16, 0.22, black);
  for (const x of [-0.45, -0.15, 0.15, 0.45]) gb.box(x, 0.26, -2.2, 0.03, 0.14, 0.18, gray);
  // Egzozlar
  for (const sx of [1, -1]) {
    const g = new THREE.CylinderGeometry(0.06, 0.06, 0.16, 8);
    g.rotateX(Math.PI / 2);
    gb.add(g, new THREE.Matrix4().makeTranslation(sx * 0.3, 0.3, -2.24), 0x8a8d94);
    g.dispose();
  }
  // Tekerlek yuvaları: gövde yanında koyu yarım daireler
  for (const z of [AXLE_F, AXLE_R]) {
    for (const sx of [1, -1]) {
      const g = new THREE.CircleGeometry(0.455, 12, 0, Math.PI);
      g.rotateY(sx * (Math.PI / 2));
      gb.add(g, new THREE.Matrix4().makeTranslation(sx * 0.968, WHEEL_RADIUS - 0.02, z), black);
      g.dispose();
      // Yuvanın içi (tekerleğin arkasındaki boşluk koyu görünsün)
      gb.box(sx * 0.8, 0.36, z, 0.3, 0.6, 0.86, black);
    }
  }
  return gb.build();
}

function buildWheelGeometry(rimColor) {
  const gb = new GeoBuilder();
  const W = 0.27;
  const tire = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, W, 16, 1);
  tire.rotateZ(Math.PI / 2);
  gb.add(tire, null, 0x17181b);
  tire.dispose();
  // Jant: iki yüzde disk + kollar
  for (const sx of [1, -1]) {
    const disc = new THREE.CircleGeometry(0.235, 10);
    disc.rotateY(sx * (Math.PI / 2));
    gb.add(disc, new THREE.Matrix4().makeTranslation(sx * (W / 2 + 0.004), 0, 0), 0x2b2d33);
    disc.dispose();
    for (let k = 0; k < 5; k++) {
      const a = (k * Math.PI * 2) / 5;
      const m = new THREE.Matrix4().makeRotationX(a).setPosition(sx * (W / 2 + 0.012), 0, 0);
      gb.box(0, 0.115, 0, 0.02, 0.22, 0.06, rimColor, 0, m);
    }
    const hub = new THREE.CircleGeometry(0.06, 8);
    hub.rotateY(sx * (Math.PI / 2));
    gb.add(hub, new THREE.Matrix4().makeTranslation(sx * (W / 2 + 0.024), 0, 0), rimColor);
    hub.dispose();
  }
  const ring = new THREE.TorusGeometry(0.235, 0.022, 4, 14);
  ring.rotateY(Math.PI / 2);
  gb.add(ring, new THREE.Matrix4().makeTranslation(W / 2, 0, 0), rimColor);
  gb.add(ring, new THREE.Matrix4().makeTranslation(-W / 2, 0, 0), rimColor);
  ring.dispose();
  return gb.build();
}

let shared = null;
function getShared() {
  if (shared) return shared;
  const shadowTex = canvasTexture(128, 256, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    const g = c.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w * 0.5);
    g.addColorStop(0, 'rgba(0,0,0,0.85)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.save();
    c.translate(w / 2, h / 2);
    c.scale(1, h / w);
    c.translate(-w / 2, -h / 2);
    c.fillStyle = g;
    c.fillRect(0, -h, w, h * 3);
    c.restore();
  });
  const head = new GeoBuilder();
  for (const sx of [1, -1]) {
    head.box(sx * 0.6, 0.495, 2.07, 0.36, 0.07, 0.16, 0xffffff, sx * -0.35);
  }
  const tail = new GeoBuilder();
  tail.box(0, 0.72, -2.2, 1.5, 0.06, 0.05, 0xffffff);
  for (const sx of [1, -1]) tail.box(sx * 0.58, 0.72, -2.185, 0.36, 0.11, 0.07, 0xffffff);
  const shadowGeom = new THREE.PlaneGeometry(2.7, 5.5);
  shadowGeom.rotateX(-Math.PI / 2);
  shared = {
    glassGeom: buildGlassGeometry(),
    trimGeom: buildTrimGeometry(),
    wheelGeoms: new Map(),
    headGeom: head.build(),
    tailGeom: tail.build(),
    shadowGeom,
    decalGeom: new THREE.PlaneGeometry(0.56, 0.56),
    glassMat: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.9, roughness: 0.08, flatShading: true, envMapIntensity: 1.3 }),
    trimMat: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.2, roughness: 0.75, flatShading: true }),
    wheelMat: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.6, flatShading: true }),
    headMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.5, 1.2) }),
    shadowMat: new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.55, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    numberTex: new Map(),
  };
  return shared;
}

function wheelGeomFor(rimColor) {
  const S = getShared();
  let g = S.wheelGeoms.get(rimColor);
  if (!g) {
    g = buildWheelGeometry(rimColor);
    S.wheelGeoms.set(rimColor, g);
  }
  return g;
}

function numberTexture(num, fg, bg) {
  const S = getShared();
  const key = num + '|' + fg + '|' + bg;
  if (S.numberTex.has(key)) return S.numberTex.get(key);
  const tex = canvasTexture(128, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = bg;
    c.beginPath();
    c.arc(w / 2, h / 2, w * 0.47, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = fg;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `italic 800 ${String(num).length > 1 ? 74 : 88}px ${FONT_STACK}`;
    c.fillText(String(num), w / 2 - 2, h / 2 + 5);
  });
  S.numberTex.set(key, tex);
  return tex;
}

// opts: { color, trim, number, rim, badge, ghost }
export function buildCarModel(opts) {
  opts = opts || {};
  const S = getShared();
  const ghost = !!opts.ghost;
  const group = new THREE.Group(); // konum + yön (yola yapışık)
  const body = new THREE.Group(); // yalpa / yunuslama yapan gövde
  group.add(body);

  const paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.3, flatShading: true, envMapIntensity: 1.15 });
  let paintGeom = buildPaintGeometry(opts.color ?? 0xff7a1a, opts.trim ?? 0x1a1a1e);
  const paint = new THREE.Mesh(paintGeom, paintMat);
  const glass = new THREE.Mesh(S.glassGeom, S.glassMat);
  const trimMesh = new THREE.Mesh(S.trimGeom, S.trimMat);
  const head = new THREE.Mesh(S.headGeom, S.headMat);
  const tailMat = new THREE.MeshBasicMaterial({ color: 0x8a1410 });
  const tail = new THREE.Mesh(S.tailGeom, tailMat);
  paint.castShadow = true;
  trimMesh.castShadow = true;
  body.add(paint, glass, trimMesh, head, tail);
  // Spor detaylar: ön splitter, arka diffuser
  const splitterMat = new THREE.MeshStandardMaterial({ color: 0x101218, metalness: 0.5, roughness: 0.55 });
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.09, 0.1), splitterMat);
  splitter.position.set(0, 0.18, 2.06);
  splitter.castShadow = true;
  body.add(splitter);
  const diffuserMat = new THREE.MeshStandardMaterial({ color: 0x101218, metalness: 0.6, roughness: 0.4 });
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.14, 0.09), diffuserMat);
  diffuser.position.set(0, 0.27, -2.09);
  diffuser.castShadow = true;
  body.add(diffuser);
  const exhaustMat = new THREE.MeshStandardMaterial({ color: 0x2a2c33, metalness: 0.7, roughness: 0.35 });
  for (const sx of [1, -1]) {
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.18, 10), exhaustMat);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(sx * 0.3, 0.28, -2.32);
    body.add(ex);
  }

  // Numara rozetleri (kapılar ve tavan)
  const badge = opts.badge || null;
  const bDark = !!(badge && badge.dark);
  const fg = badge ? badge.fg : (bDark ? '#f4f3ee' : '#17181c');
  const bg = badge ? badge.bg : (bDark ? '#17181c' : '#f4f3ee');
  const numTex = numberTexture(opts.number ?? 1, fg, bg);
  const numMat = new THREE.MeshBasicMaterial({ map: numTex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: true });
  const decal = S.decalGeom;
  const decals = [];
  for (const sx of [1, -1]) {
    const d = new THREE.Mesh(decal, numMat);
    d.position.set(sx * 0.963, 0.56, -0.3);
    d.rotation.y = sx * (Math.PI / 2);
    body.add(d);
    decals.push(d);
  }
  const roofNum = new THREE.Mesh(decal, numMat);
  roofNum.rotation.x = -Math.PI / 2;
  roofNum.rotation.z = Math.PI;
  roofNum.position.set(0, 1.252, -0.35);
  roofNum.scale.setScalar(0.92);
  body.add(roofNum);
  decals.push(roofNum);

  // Tekerlekler: [ön sol, ön sağ, arka sol, arka sağ]
  const wheels = [];
  const layout = [
    [WHEEL_VIS_X, AXLE_F],
    [-WHEEL_VIS_X, AXLE_F],
    [WHEEL_VIS_X, AXLE_R],
    [-WHEEL_VIS_X, AXLE_R],
  ];
  const wheelGeom = wheelGeomFor(opts.rim ?? 0x9aa0aa);
  for (const [x, z] of layout) {
    const pivot = new THREE.Group();
    pivot.position.set(x, WHEEL_RADIUS, z);
    const mesh = new THREE.Mesh(wheelGeom, S.wheelMat);
    mesh.castShadow = true;
    pivot.add(mesh);
    group.add(pivot);
    wheels.push({ pivot, mesh });
  }

  if (ghost) {
    // Hayalet aracı: holo görünüm, gölge yok.
    const ghostMat = new THREE.MeshStandardMaterial({ color: 0x35e0c8, vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false, metalness: 0.2, roughness: 0.35, envMapIntensity: 0.6 });
    group.traverse((o) => {
      if (o.isMesh) {
        o.material = ghostMat;
        o.renderOrder = 3;
      }
    });
  } else {
    const shadow = new THREE.Mesh(S.shadowGeom, S.shadowMat);
    shadow.position.y = 0.045;
    shadow.renderOrder = 2;
    group.add(shadow);
  }

  const TAIL_OFF = new THREE.Color(0x8a1410);
  const TAIL_ON = new THREE.Color(3.2, 0.25, 0.12);
  const TAIL_REV = new THREE.Color(2.2, 2.2, 2.0);
  let spin = 0;
  let roll = 0;
  let pitch = 0;
  let bob = 0;

  return {
    group,
    body,
    wheels,
    setColors(color, trim, rim, badge) {
      const g = buildPaintGeometry(color, trim);
      paint.geometry = g;
      paintGeom.dispose();
      paintGeom = g;
      for (const w of wheels) w.mesh.geometry = wheelGeomFor(rim ?? 0x9aa0aa);
    },
    setBadge(b) {
      const fg2 = b ? b.fg : '#17181c';
      const bg2 = b ? b.bg : '#f4f3ee';
      const tex = numberTexture(opts.number ?? 1, fg2, bg2);
      numMat.map = tex;
      for (const m of decals) m.material = numMat;
    },
    // Hayalet/araba pozisyonu: direkt grup set et (animasyon yok).
    setPose(x, y, z, yaw) {
      group.position.set(x, y, z);
      group.rotation.set(0, yaw, 0, 'YXZ');
    },
    // Aracı fizik durumuna göre konumlandırır. alpha: iki fizik adımı arası ara değer.
    sync(car, alpha, dt) {
      const x = car.prevX + (car.x - car.prevX) * alpha;
      const y = car.prevY + (car.y - car.prevY) * alpha;
      const z = car.prevZ + (car.z - car.prevZ) * alpha;
      let dyaw = car.yaw - car.prevYaw;
      if (dyaw > Math.PI) dyaw -= Math.PI * 2;
      else if (dyaw < -Math.PI) dyaw += Math.PI * 2;
      const yaw = car.prevYaw + dyaw * alpha;
      group.position.set(x, y, z);
      // Yol eğimine göre burun yukarı/aşağı
      const along = Math.sin(yaw) * car.loc.tx + Math.cos(yaw) * car.loc.tz;
      const slopePitch = -Math.atan(car.loc.slope * along);
      group.rotation.set(slopePitch, yaw, 0, 'YXZ');

      // Gövde hareketleri: yalpa, yunuslama, titreşim
      const k = 1 - Math.exp(-9 * dt);
      const rollT = clamp(car.latAcc * 0.0042, -0.075, 0.075);
      const pitchT = clamp(-car.longAcc * 0.0034, -0.05, 0.06);
      roll += (rollT - roll) * k;
      pitch += (pitchT - pitch) * k;
      const rough = car.grassFrac * 0.03 + car.gravelFrac * 0.04 + car.curbFrac * 0.022;
      const shake = rough * Math.min(1, car.speed / 12);
      bob = shake > 0 ? Math.sin(performance.now() * 0.06 + car.index) * shake : bob * 0.8;
      body.rotation.set(pitch + bob * 0.25, 0, roll + bob * 0.4);
      body.position.y = bob;

      // Tekerlekler
      spin += (car.vf / WHEEL_RADIUS) * dt;
      const steerAngle = car.steer * (0.5 - 0.3 * Math.min(1, car.speed / 45));
      for (let i = 0; i < 4; i++) {
        const w = wheels[i];
        w.mesh.rotation.x = car.handbrake && i >= 2 ? w.mesh.rotation.x : spin;
        if (i < 2) w.pivot.rotation.y = steerAngle;
      }

      // Arka lambalar
      if (car.vf < -0.5 && car.throttle < 0) tailMat.color.copy(TAIL_REV);
      else if (car.brake > 0.1 || car.handbrake || car.frozen) tailMat.color.copy(TAIL_ON);
      else tailMat.color.copy(TAIL_OFF);
    },
    dispose() {
      paintGeom.dispose();
      paintMat.dispose();
      tailMat.dispose();
      numMat.dispose();
    },
  };
}
