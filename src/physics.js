// Araç fiziği (saf matematik; Three.js'e bağlı değil).
// Arcade tarzı bir model: hız vektörü + yön açısı, lastik tutunması sınırlı yanal
// sürtünme, yüzeye göre tutunma/sürtünme, bariyer ve araç-araç çarpışmaları.
import { clamp, lerp, moveToward } from './util.js';
import { SURF_CURB, SURF_GRASS, SURF_GRAVEL } from './track.js';

export const CAR_HALF_L = 2.2; // araç yarı boyu (m)
export const CAR_HALF_W = 0.96; // araç yarı eni (m)
export const WHEEL_X = 0.82; // tekerleklerin eksenden yanal uzaklığı
export const AXLE_F = 1.36; // ön aks (merkezden ileri)
export const AXLE_R = -1.3; // arka aks

export const PHYS = {
  A_MAX: 10.5, // düşük hızda en yüksek ivme (m/s²)
  POWER: 215, // özgül güç; ivme = POWER / hız
  CD: 0.00078, // hava direnci; yavaşlama = CD * hız²
  C_ROLL: 0.35, // yuvarlanma direnci (m/s²)
  ENGINE_BRAKE: 1.6, // gaz kesikken motor freni (m/s²)
  A_BRAKE: 15, // fren (m/s²)
  A_REV: 6, // geri vites ivmesi
  REV_MAX: 13, // geri viteste en yüksek hız (m/s)
  A_LAT: 14.5, // asfaltta en yüksek yanal ivme (m/s²)
  DOWNFORCE: 0.38, // hızla artan ek tutunma oranı
  VREF: 62, // başvuru hızı (m/s) ≈ son sürat
  LAT_STIFF: 11, // küçük kaymalarda yanal sertlik (1/s)
  R_MIN: 6.5, // en küçük dönüş yarıçapı (m)
  STEER_GRIP: 1.12, // tam direksiyonun istediği yanal ivme / tutunma
  YAW_RESP: 13, // dönüş hızının direksiyona tepki hızı (1/s)
  ALIGN: 5.5, // kayarken burnun hız yönüne dönme eğilimi
  STEER_IN_LOW: 7, // direksiyon çevirme hızı (düşük süratte)
  STEER_IN_HIGH: 4.5, // direksiyon çevirme hızı (yüksek süratte)
  STEER_OUT: 9, // direksiyonun merkeze dönme hızı
  WALL_REST: 0.22, // bariyerden sekme oranı
  WALL_FRICTION: 0.55, // bariyere çarpınca teğet hız kaybı (itki başına)
  WALL_CRUSH: 30, // dik çarpma hızı (m/s) buna yaklaştıkça kalan hızın büyük kısmı gider
  WALL_SCRAPE: 2.5, // bariyere sürtünerek giderken yavaşlama (m/s²)
  CAR_REST: 0.2, // araç-araç sekme oranı
  DRAFT: 0.5, // rüzgâr altında hava direncindeki en büyük azalma oranı
  NITRO_CAPACITY: 100,
  NITRO_DRAIN: 36, // yaklaşık 2.8 saniye kesintisiz kullanım
  NITRO_RECHARGE: 18, // tam dolum yaklaşık 5.6 saniye
};

// Vites kutusu (yalnızca ses ve gösterge için): her vitesin ulaştığı hız (m/s)
const GEAR_TOP = [17, 27, 37, 46.5, 55.5, 66];
const IDLE_RPM = 1100;
const MAX_RPM = 7600;

const WX = [WHEEL_X, -WHEEL_X, WHEEL_X, -WHEEL_X]; // sol +, sağ -
const WZ = [AXLE_F, AXLE_F, AXLE_R, AXLE_R];

export class Car {
  constructor(index) {
    this.index = index;
    // konum ve yön
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.yaw = 0;
    this.prevX = 0;
    this.prevY = 0;
    this.prevZ = 0;
    this.prevYaw = 0;
    // hız
    this.vx = 0;
    this.vz = 0;
    this.yawRate = 0;
    this.vf = 0; // ileri bileşen
    this.vl = 0; // yanal bileşen (sol +)
    this.speed = 0;
    // kumandalar
    this.throttle = 0; // -1..1 (eksi: geri vites)
    this.brake = 0; // 0..1
    this.steerInput = 0; // -1..1 (artı: sol)
    this.handbrake = false;
    this.steer = 0; // yumuşatılmış direksiyon
    this.steerQuick = 1; // direksiyon hız çarpanı (yapay zekâ için)
    this.nitro = 0; // nitro aktif (Shift)
    this.nitroCharge = PHYS.NITRO_CAPACITY;
    this.nitroActive = false;
    // araç özellikleri
    this.power = 1;
    this.grip = 1;
    // pistle ilişki
    this.loc = { i: -1, t: 0, s: 0, d: 0, y: 0, slope: 0, nx: 0, nz: 1, tx: 1, tz: 0, limL: 14, limR: 14, dLimL: 0, dLimR: 0 };
    // türetilmiş durum (efektler, ses, gösterge)
    this.wheelSurf = [0, 0, 0, 0];
    this.grassFrac = 0;
    this.gravelFrac = 0;
    this.curbFrac = 0;
    this.slip = 0;
    this.sliding = false;
    this.latAcc = 0;
    this.longAcc = 0;
    this.wallSide = 0; // bu adımda bariyere değdiyse +1 sol / -1 sağ
    this.wallScrape = 0; // sürtünme şiddeti (0..1), yumuşatılmış
    this.draft = 0; // rüzgâr altı etkisi (0..1)
    this.ghost = 0; // > 0 iken araç-araç çarpışması yok (piste dönüş sonrası)
    this.gear = 1;
    this.rpm = IDLE_RPM;
    this.shiftTimer = 0;
    this.frozen = false; // start öncesi: hareket yok
    this.stun = 0; // sert çarpma sonrası gazın kesik kaldığı süre (s)
  }

  // Aracı pist üzerinde bir noktaya yerleştirir.
  place(track, s, d, speed = 0) {
    const p = track.pointAt(s, d, {});
    this.x = p.x;
    this.z = p.z;
    this.yaw = p.heading;
    this.vx = p.tx * speed;
    this.vz = p.tz * speed;
    this.yawRate = 0;
    this.steer = 0;
    this.loc.i = -1;
    track.locate(this.x, this.z, -1, this.loc);
    this.y = this.loc.y;
    this.vf = speed;
    this.vl = 0;
    this.speed = Math.abs(speed);
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;
    this.prevYaw = this.yaw;
    this.wallScrape = 0;
    this.draft = 0;
    this.slip = 0;
    this.gear = 1;
    this.stun = 0;
  }
}

export function stepCar(c, track, dt, events) {
  const P = PHYS;
  const loc = c.loc;
  c.prevX = c.x;
  c.prevY = c.y;
  c.prevZ = c.z;
  c.prevYaw = c.yaw;
  if (c.ghost > 0) c.ghost -= dt;

  const sinY = Math.sin(c.yaw);
  const cosY = Math.cos(c.yaw);
  const vf = c.vx * sinY + c.vz * cosY;
  const vl = c.vx * cosY - c.vz * sinY;
  const speed = Math.hypot(vf, vl);

  // --- Tekerleklerin altındaki yüzey
  const ln = cosY * loc.nx - sinY * loc.nz; // araç solu · pist normali
  const fnn = sinY * loc.nx + cosY * loc.nz; // araç ilerisi · pist normali
  let grip = 0;
  let dragLin = 0;
  let dragConst = 0;
  let nGrass = 0;
  let nCurb = 0;
  let nGravel = 0;
  for (let w = 0; w < 4; w++) {
    const dw = loc.d + WX[w] * ln + WZ[w] * fnn;
    const sf = track.surfaceAt(loc.i, dw);
    c.wheelSurf[w] = sf;
    if (sf === SURF_GRASS) {
      grip += 0.68;
      dragLin += 0.2;
      dragConst += 1.2;
      nGrass++;
    } else if (sf === SURF_GRAVEL) {
      grip += 0.58;
      dragLin += 0.28;
      dragConst += 2.4;
      nGravel++;
    } else if (sf === SURF_CURB) {
      grip += 0.94;
      nCurb++;
    } else {
      grip += 1;
    }
  }
  grip *= 0.25;
  dragLin *= 0.25;
  dragConst *= 0.25;
  c.grassFrac = nGrass * 0.25;
  c.gravelFrac = nGravel * 0.25;
  c.curbFrac = nCurb * 0.25;

  // --- Direksiyon yumuşatma
  const sIn = c.frozen ? 0 : clamp(c.steerInput, -1, 1);
  const returning = sIn === 0 || sIn * c.steer < 0 || Math.abs(sIn) < Math.abs(c.steer);
  const rate = returning ? P.STEER_OUT : lerp(P.STEER_IN_LOW, P.STEER_IN_HIGH, clamp(speed / P.VREF, 0, 1));
  c.steer = moveToward(c.steer, sIn, rate * c.steerQuick * dt);

  // --- Boyuna kuvvetler
  let thr = clamp(c.throttle, -1, 1);
  let brk = clamp(c.brake, 0, 1);
  if (c.frozen) {
    thr = 0;
    brk = 1;
  }
  if (c.stun > 0) {
    c.stun -= dt;
    if (thr > 0) thr = 0;
  }
  c.nitroActive = !!c.nitro && !c.frozen && thr > 0.05 && c.nitroCharge > 0;
  if (c.nitroActive) {
    c.nitroCharge = Math.max(0, c.nitroCharge - P.NITRO_DRAIN * dt);
  } else {
    c.nitroCharge = Math.min(P.NITRO_CAPACITY, c.nitroCharge + P.NITRO_RECHARGE * dt);
  }
  if (c.shiftTimer > 0) c.shiftTimer -= dt;
  const traction = 0.4 + 0.6 * grip;
  let a = 0;
  if (thr > 0) {
    if (vf > -0.5) {
      const shiftCut = c.shiftTimer > 0 ? 0.35 : 1;
      const nitroMul = c.nitroActive ? 1.55 : 1; // nitro: ~+%50 güç
      a += thr * c.power * Math.min(P.A_MAX, P.POWER / Math.max(vf, 1)) * traction * shiftCut * nitroMul;
    } else {
      brk = Math.max(brk, thr * 0.7);
    }
  } else if (thr < 0) {
    if (vf < 0.5) {
      if (vf > -P.REV_MAX) a += thr * P.A_REV * traction;
    } else {
      brk = Math.max(brk, -thr * 0.7);
    }
  }
  a -= P.CD * (1 - P.DRAFT * c.draft) * vf * Math.abs(vf);
  // Çim/çakıl direnci hızla artar ama sınırlıdır (çakıl aracı gömer, yine de çıkılabilir)
  a -= dragLin * clamp(vf, -30, 30);
  a -= 9.81 * loc.slope * (sinY * loc.tx + cosY * loc.tz);
  let vfN = vf + a * dt;
  const lowFade = clamp(Math.abs(vfN) / 2, 0.35, 1);
  const fr =
    (P.C_ROLL + dragConst * lowFade + P.ENGINE_BRAKE * (1 - Math.abs(thr)) + brk * P.A_BRAKE * (0.35 + 0.65 * grip) + (c.handbrake ? 6 : 0)) * dt;
  if (Math.abs(vfN) <= fr) vfN = 0;
  else vfN -= Math.sign(vfN) * fr;

  // --- Yanal tutunma
  const sr = speed / P.VREF;
  const df = 1 + P.DOWNFORCE * sr * sr;
  let aLatMax = P.A_LAT * c.grip * grip * df;
  if (c.handbrake) aLatMax *= 0.5;
  else if (brk > 0.3) aLatMax *= 0.94;
  let aLat = -vl * P.LAT_STIFF;
  let sliding = false;
  if (aLat > aLatMax) {
    aLat = aLatMax;
    sliding = true;
  } else if (aLat < -aLatMax) {
    aLat = -aLatMax;
    sliding = true;
  }
  const vlN = vl + aLat * dt;

  // --- Dönüş
  const av = Math.abs(vfN);
  const dir = vfN >= 0 ? 1 : -1;
  const surfaceSteer = lerp(1, 1.2, clamp(1 - grip, 0, 1));
  const lowSpeedSteer = lerp(1, 1.18, clamp((12 - av) / 12, 0, 1));
  const yawMax = Math.min(
    (av / P.R_MIN) * surfaceSteer * lowSpeedSteer,
    ((P.STEER_GRIP * P.A_LAT * c.grip * df) / Math.max(av, 4)) * surfaceSteer * lowSpeedSteer
  );
  let yawT = c.steer * yawMax * dir;
  if (c.handbrake) yawT *= 1.35;
  c.yawRate += (yawT - c.yawRate) * (1 - Math.exp(-P.YAW_RESP * dt));
  if (speed > 2.5) {
    const slipAng = Math.atan2(vlN, av + 2);
    c.yawRate += slipAng * P.ALIGN * (c.handbrake ? 0.25 : 1) * dir * dt;
  } else {
    c.yawRate *= Math.max(0, 1 - 6 * dt);
  }
  c.yaw += c.yawRate * dt;

  // --- Konumu ilerlet
  c.vx = vfN * sinY + vlN * cosY;
  c.vz = vfN * cosY - vlN * sinY;
  c.x += c.vx * dt;
  c.z += c.vz * dt;
  track.locate(c.x, c.z, loc.i, loc);

  // --- Bariyerler
  // Bariyer, pist ekseninden lim kadar uzaktadır; kaçış alanlarının uçlarında lim değiştiği
  // için bariyer eksene paralel değildir. Tepki, bariyerin gerçek doğrultusuna göre hesaplanır.
  const sinN = Math.sin(c.yaw);
  const cosN = Math.cos(c.yaw);
  const cosRel = sinN * loc.tx + cosN * loc.tz; // araç yönü · pist teğeti
  const sinRel = sinN * loc.nx + cosN * loc.nz; // araç yönü · pist normali
  // Burun bariyerden uzağa dönükken boy payı küçültülür: kuyruk bariyere sürtse de araç sıkışmaz
  const extW = CAR_HALF_W * Math.abs(cosRel);
  const extLen = CAR_HALF_L * Math.abs(sinRel);
  const extL = extW + extLen * (sinRel < 0 ? 0.4 : 1);
  const extR = extW + extLen * (sinRel > 0 ? 0.4 : 1);
  c.wallSide = 0;
  let side = 0;
  let pen = 0;
  if (loc.d > loc.limL - extL) {
    side = 1;
    pen = loc.d - (loc.limL - extL);
  } else if (loc.d < -(loc.limR - extR)) {
    side = -1;
    pen = -(loc.limR - extR) - loc.d;
  }
  let scrape = 0;
  if (side !== 0) {
    c.wallSide = side;
    c.x -= loc.nx * pen * side;
    c.z -= loc.nz * pen * side;
    loc.d -= pen * side;
    // Bariyerin dışa bakan normali (N) ve yarış yönündeki teğeti (T)
    const dLim = side > 0 ? loc.dLimL : loc.dLimR;
    const inv = 1 / Math.hypot(1, dLim);
    const Nx = (side * loc.nx - dLim * loc.tx) * inv;
    const Nz = (side * loc.nz - dLim * loc.tz) * inv;
    const Tx = (loc.tx + side * dLim * loc.nx) * inv;
    const Tz = (loc.tz + side * dLim * loc.nz) * inv;
    const vn = c.vx * Nx + c.vz * Nz; // bariyere doğru hız
    if (vn > 0) {
      const j = (1 + P.WALL_REST) * vn;
      c.vx -= j * Nx;
      c.vz -= j * Nz;
      // Teğet hız kaybı: sürtünme + çarpmanın sertliğiyle orantılı ezilme
      const vt = c.vx * Tx + c.vz * Tz;
      const f = Math.min(Math.abs(vt), P.WALL_FRICTION * j);
      const keep = 1 - clamp(vn / P.WALL_CRUSH, 0, 0.8);
      // Sert çarpmada motor kısa süre toparlanamaz ("duvarla fren" kârlı olmasın)
      if (vn > 9) c.stun = Math.max(c.stun, clamp((vn - 9) * 0.05, 0, 0.9));
      const vtN = (vt - Math.sign(vt) * f) * keep;
      c.vx += (vtN - vt) * Tx;
      c.vz += (vtN - vt) * Tz;
      // Burnu bariyere paralel olmaya zorla
      const into = sinN * Nx + cosN * Nz;
      if (into > 0) {
        const turn = Math.min(2.4, vn * 0.3) * into;
        c.yawRate -= side * (sinN * Tx + cosN * Tz >= 0 ? 1 : -1) * turn;
      }
      if (events && vn > 1.2) {
        events.push({ type: 'wall', car: c, strength: vn, side });
      }
    }
    // Bariyere yaslanmış giderken sürtünme (düşük hızda söner: araç yerinden kalkabilsin)
    {
      const vt = c.vx * Tx + c.vz * Tz;
      const drop = Math.min(Math.abs(vt), P.WALL_SCRAPE * dt) * clamp(Math.abs(vt) / 6, 0, 1);
      c.vx -= Math.sign(vt) * drop * Tx;
      c.vz -= Math.sign(vt) * drop * Tz;
    }
    scrape = clamp(Math.hypot(c.vx, c.vz) / 30, 0, 1);
  }
  c.wallScrape += (scrape - c.wallScrape) * Math.min(1, 14 * dt);

  // Burnu bariyere dönükken (bariyerin dibinde, düşük hızda) gaza basılırsa araç bariyer
  // boyunca, paralelin biraz ötesine kadar döner: oyuncu duvara saplanıp kalmaz,
  // geri vitese mecbur olmaz, gazla kendiliğinden ayrılır.
  if (thr > 0.1) {
    const nearSide = loc.limL - extL - loc.d < 0.7 ? 1 : loc.limR - extR + loc.d < 0.7 ? -1 : 0;
    if (nearSide !== 0 && c.vx * c.vx + c.vz * c.vz < 196) {
      const dLim = nearSide > 0 ? loc.dLimL : loc.dLimR;
      const inv = 1 / Math.hypot(1, dLim);
      // Aracın burnunun bariyere doğru (N) ve bariyer boyunca (T) bileşenleri
      const nose = (nearSide * sinRel - dLim * cosRel) * inv;
      const along = (cosRel + nearSide * dLim * sinRel) * inv;
      if (nose > -0.07) {
        const toward = along >= -0.35 ? 1 : -1; // mümkünse yarış yönüne doğru
        c.yaw -= nearSide * toward * (0.6 + Math.max(0, nose)) * 2.2 * thr * dt;
      }
    }
  }

  // --- Türetilmiş değerler
  c.y = loc.y;
  const s2 = Math.sin(c.yaw);
  const c2 = Math.cos(c.yaw);
  c.vf = c.vx * s2 + c.vz * c2;
  c.vl = c.vx * c2 - c.vz * s2;
  c.speed = Math.hypot(c.vx, c.vz);
  c.slip = Math.abs(c.vl);
  c.sliding = sliding;
  c.latAcc = aLat;
  c.longAcc = (vfN - vf) / dt;
  updateGearbox(c, c.frozen ? clamp(c.throttle, 0, 1) : thr, dt);
}

function updateGearbox(c, thr, dt) {
  const v = Math.abs(c.vf);
  if (c.vf < -0.5) {
    c.gear = 0; // geri
    c.rpm = IDLE_RPM + (MAX_RPM - IDLE_RPM) * clamp(v / 16, 0, 1) * 0.8;
    return;
  }
  if (c.gear < 1) c.gear = 1;
  const g = c.gear;
  if (g < GEAR_TOP.length && v > GEAR_TOP[g - 1] * 0.955) {
    c.gear = g + 1;
    c.shiftTimer = 0.14;
  } else if (g > 1 && v < GEAR_TOP[g - 2] * 0.74) {
    c.gear = g - 1;
  }
  const top = GEAR_TOP[c.gear - 1];
  const low = c.gear > 1 ? GEAR_TOP[c.gear - 2] * 0.52 : 0;
  const frac = clamp((v - low) / (top - low), 0, 1.05);
  let target = IDLE_RPM + (MAX_RPM - IDLE_RPM) * (0.12 + 0.88 * frac);
  if (v < 1.5 && thr > 0.1 && c.frozen) target = 2600 + 3200 * thr; // startta gaza basınca devir yükselsin
  if (v < 0.5 && thr <= 0.1) target = IDLE_RPM;
  c.rpm += (target - c.rpm) * Math.min(1, 12 * dt);
}

// Araç-araç çarpışmaları: her araç boyuna dizili üç daireyle temsil edilir.
const CIRCLE_R = 1.0;
const CIRCLE_OFF = [-1.2, 0, 1.2];

export function collideCars(cars, events) {
  const P = PHYS;
  const n = cars.length;
  const reach = (CAR_HALF_L + CIRCLE_R + 0.5) * 2;
  for (let i = 0; i < n; i++) {
    const A = cars[i];
    if (A.ghost > 0) continue;
    const sa = Math.sin(A.yaw);
    const ca = Math.cos(A.yaw);
    for (let j = i + 1; j < n; j++) {
      const B = cars[j];
      if (B.ghost > 0) continue;
      const dx = B.x - A.x;
      const dz = B.z - A.z;
      if (dx * dx + dz * dz > reach * reach) continue;
      const sb = Math.sin(B.yaw);
      const cb = Math.cos(B.yaw);
      // En derin örtüşmeyi bul
      let bestPen = 0;
      let bnx = 0;
      let bnz = 0;
      let boa = 0;
      let bob = 0;
      for (let p = 0; p < 3; p++) {
        const ax = A.x + sa * CIRCLE_OFF[p];
        const az = A.z + ca * CIRCLE_OFF[p];
        for (let q = 0; q < 3; q++) {
          const ex = B.x + sb * CIRCLE_OFF[q] - ax;
          const ez = B.z + cb * CIRCLE_OFF[q] - az;
          const d2 = ex * ex + ez * ez;
          if (d2 < 4 * CIRCLE_R * CIRCLE_R) {
            const d = Math.sqrt(d2) || 1e-4;
            const pen = 2 * CIRCLE_R - d;
            if (pen > bestPen) {
              bestPen = pen;
              bnx = ex / d;
              bnz = ez / d;
              boa = CIRCLE_OFF[p];
              bob = CIRCLE_OFF[q];
            }
          }
        }
      }
      if (bestPen <= 0) continue;
      // Ayır
      const half = bestPen * 0.5;
      A.x -= bnx * half;
      A.z -= bnz * half;
      B.x += bnx * half;
      B.z += bnz * half;
      // Normal doğrultuda itki (eşit kütle)
      const vrel = (B.vx - A.vx) * bnx + (B.vz - A.vz) * bnz;
      if (vrel < 0) {
        const jn = (-(1 + P.CAR_REST) * vrel) / 2;
        A.vx -= jn * bnx;
        A.vz -= jn * bnz;
        B.vx += jn * bnx;
        B.vz += jn * bnz;
        // Temas noktasının merkeze uzaklığına göre hafif dönme
        const k = 0.045;
        A.yawRate += (ca * boa * -bnx - sa * boa * -bnz) * jn * k;
        B.yawRate += (cb * bob * bnx - sb * bob * bnz) * jn * k;
        if (events && -vrel > 1.0) {
          events.push({ type: 'car', a: A, b: B, strength: -vrel, x: (A.x + B.x) * 0.5, z: (A.z + B.z) * 0.5 });
        }
      }
    }
  }
}

// Rüzgâr altı (slipstream): öndeki aracın arkasında hava direnci azalır.
export function updateDraft(cars, dt) {
  const n = cars.length;
  for (let i = 0; i < n; i++) {
    const A = cars[i];
    let target = 0;
    if (A.vf > 24) {
      const sa = Math.sin(A.yaw);
      const ca = Math.cos(A.yaw);
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const B = cars[j];
        if (B.speed < 20) continue;
        const dx = B.x - A.x;
        const dz = B.z - A.z;
        const ahead = dx * sa + dz * ca;
        if (ahead < 3.5 || ahead > 32) continue;
        const side = Math.abs(dx * ca - dz * sa);
        const w = 2.1 + ahead * 0.05;
        if (side > w) continue;
        // Aynı yöne gidiyor olmalılar
        if (B.vx * sa + B.vz * ca < 15) continue;
        const k = Math.min(1, (1 - side / w) * 1.6) * clamp((32 - ahead) / 16, 0, 1);
        if (k > target) target = k;
      }
    }
    const rate = target > A.draft ? 1.6 : 2.6;
    A.draft += clamp(target - A.draft, -rate * dt, rate * dt);
  }
}

export const GEARBOX = { IDLE_RPM, MAX_RPM, GEAR_TOP };
