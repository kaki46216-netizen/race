// Pist verisi (saf matematik; Three.js'e bağlı değil).
// Kapalı bir eğriden eşit aralıklı örnekler üretir; konum sorguları, yüzey türü,
// bariyer sınırları ve yapay zekâ için ideal çizgiyi hesaplar.
import { clamp, lerp, wrapAngle, smoothCircular } from './util.js';
import { baseHeight } from './terrain.js';

export const HALF_WIDTH = 7.5; // asfaltın yarı genişliği (m)
export const CURB_WIDTH = 1.4; // kerb genişliği (m)
export const GRAVEL_INSET = 2.4; // çakıl havuzunun asfalttan uzaklığı (m)

// Yüzey türleri
export const SURF_ASPHALT = 0;
export const SURF_CURB = 1;
export const SURF_GRASS = 2;
export const SURF_GRAVEL = 3;

// Kontrol noktaları [x, z]. 0 numaralı nokta start/finiş çizgisidir.
// Haritada saat yönünün tersine dönülür (çoğunlukla sol virajlar).
const CONTROL = [
  [-60, 172], // start / finiş
  [60, 172],
  [176, 171],
  [266, 146], // 1. viraj (Sahil)
  [306, 84],
  [310, 14],
  [300, -52], // tırmanış
  [258, -96], // şikan
  [262, -150],
  [224, -204],
  [140, -228], // tepe düzlüğü
  [50, -214],
  [-28, -176], // Değirmen S'leri
  [-112, -196],
  [-196, -172],
  [-258, -112], // iniş
  [-286, -30],
  [-322, 44],
  [-392, 86],
  [-442, 126], // Fener firketesi
  [-448, 170],
  [-410, 197],
  [-300, 181],
  [-180, 172],
];

function crPoint(p0, p1, p2, p3, t, out) {
  // Merkezcil Catmull-Rom (Barry–Goldman)
  const d01 = Math.sqrt(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]));
  const d12 = Math.sqrt(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]));
  const d23 = Math.sqrt(Math.hypot(p3[0] - p2[0], p3[1] - p2[1]));
  const t1 = d01;
  const t2 = t1 + d12;
  const t3 = t2 + d23;
  const tt = t1 + (t2 - t1) * t;
  for (let k = 0; k < 2; k++) {
    const A1 = ((t1 - tt) / t1) * p0[k] + (tt / t1) * p1[k];
    const A2 = ((t2 - tt) / (t2 - t1)) * p1[k] + ((tt - t1) / (t2 - t1)) * p2[k];
    const A3 = ((t3 - tt) / (t3 - t2)) * p2[k] + ((tt - t2) / (t3 - t2)) * p3[k];
    const B1 = ((t2 - tt) / t2) * A1 + (tt / t2) * A2;
    const B2 = ((t3 - tt) / (t3 - t1)) * A2 + ((tt - t1) / (t3 - t1)) * A3;
    out[k] = ((t2 - tt) / (t2 - t1)) * B1 + ((tt - t1) / (t2 - t1)) * B2;
  }
}

export function buildTrack() {
  const hw = HALF_WIDTH;

  // 1) Eğriyi ince bir çokgene aç
  const SUB = 160;
  const m = CONTROL.length;
  const fx = [];
  const fz = [];
  const tmp = [0, 0];
  for (let c = 0; c < m; c++) {
    const p0 = CONTROL[(c - 1 + m) % m];
    const p1 = CONTROL[c];
    const p2 = CONTROL[(c + 1) % m];
    const p3 = CONTROL[(c + 2) % m];
    for (let k = 0; k < SUB; k++) {
      crPoint(p0, p1, p2, p3, k / SUB, tmp);
      fx.push(tmp[0]);
      fz.push(tmp[1]);
    }
  }
  const fn = fx.length;
  const cum = new Float64Array(fn + 1);
  for (let i = 0; i < fn; i++) {
    const j = (i + 1) % fn;
    cum[i + 1] = cum[i] + Math.hypot(fx[j] - fx[i], fz[j] - fz[i]);
  }
  const length = cum[fn];

  // 2) Eşit yay uzunluğuyla yeniden örnekle
  const n = Math.round(length / 2);
  const ds = length / n;
  const px = new Float32Array(n);
  const py = new Float32Array(n);
  const pz = new Float32Array(n);
  let seg = 0;
  for (let i = 0; i < n; i++) {
    const target = i * ds;
    while (seg < fn - 1 && cum[seg + 1] < target) seg++;
    const t = (target - cum[seg]) / Math.max(1e-9, cum[seg + 1] - cum[seg]);
    const j = (seg + 1) % fn;
    px[i] = fx[seg] + (fx[j] - fx[seg]) * t;
    pz[i] = fz[seg] + (fz[j] - fz[seg]) * t;
  }

  // 3) Teğet, sol normal, yön açısı, eğrilik
  const tx = new Float32Array(n);
  const tz = new Float32Array(n);
  const nx = new Float32Array(n);
  const nz = new Float32Array(n);
  const heading = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n;
    const b = (i + 1) % n;
    let dx = px[b] - px[a];
    let dz = pz[b] - pz[a];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    tx[i] = dx;
    tz[i] = dz;
    nx[i] = dz; // sol = yukarı × ileri
    nz[i] = -dx;
    heading[i] = Math.atan2(dx, dz);
  }
  let curv = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n;
    const b = (i + 1) % n;
    curv[i] = wrapAngle(heading[b] - heading[a]) / (2 * ds);
  }
  curv = smoothCircular(curv, 2, 2);

  // 4) Yükseklik: ana araziden alınır, eğimler yumuşasın diye süzülür
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) raw[i] = Math.max(4.2, baseHeight(px[i], pz[i]));
  const elev = smoothCircular(raw, Math.round(42 / ds), 3);
  for (let i = 0; i < n; i++) py[i] = Math.max(3.8, elev[i]);
  const slope = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    slope[i] = (py[(i + 1) % n] - py[(i - 1 + n) % n]) / (2 * ds);
  }

  // 5) Bariyer sınırları, kerbler, çakıl havuzları
  const absCurv = smoothCircular(Float32Array.from(curv, Math.abs), 6, 2);
  const signedSm = smoothCircular(curv, 6, 2);
  const BASE_LIM = hw + 6.5;
  const extL = new Float32Array(n);
  const extR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = signedSm[i];
    const strength = clamp((Math.abs(k) - 1 / 130) / (1 / 55 - 1 / 130), 0, 1);
    if (k > 0) extR[i] = 8.5 * strength; // sol viraj: dış taraf sağ
    else extL[i] = 8.5 * strength;
  }
  // Kaçış alanını virajın çıkışına doğru biraz kaydırıp yumuşat
  const spread = (arr) => {
    const out = new Float32Array(n);
    const R = Math.round(26 / ds);
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let k = -R; k <= R; k++) v = Math.max(v, arr[(i - k + n * 4) % n]);
      out[i] = v;
    }
    return smoothCircular(out, Math.round(14 / ds), 2);
  };
  const sL = spread(extL);
  const sR = spread(extR);
  const limL = new Float32Array(n);
  const limR = new Float32Array(n);
  const curbL = new Uint8Array(n);
  const curbR = new Uint8Array(n);
  const gravelL = new Uint8Array(n);
  const gravelR = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    limL[i] = BASE_LIM + sL[i];
    limR[i] = BASE_LIM + sR[i];
    gravelL[i] = sL[i] > 3.2 ? 1 : 0;
    gravelR[i] = sR[i] > 3.2 ? 1 : 0;
  }
  {
    const R = Math.round(14 / ds);
    for (let i = 0; i < n; i++) {
      if (absCurv[i] > 1 / 210) {
        for (let k = -R; k <= R; k++) {
          const j = (i + k + n) % n;
          curbL[j] = 1;
          curbR[j] = 1;
        }
      }
    }
  }

  // 6) En yakın örnek sorguları için uzamsal ızgara
  const CELL = 96;
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, px[i]);
    maxX = Math.max(maxX, px[i]);
    minZ = Math.min(minZ, pz[i]);
    maxZ = Math.max(maxZ, pz[i]);
  }
  const gx0 = minX - CELL * 1.5;
  const gz0 = minZ - CELL * 1.5;
  const gw = Math.ceil((maxX - minX) / CELL) + 3;
  const gh = Math.ceil((maxZ - minZ) / CELL) + 3;
  const cells = new Array(gw * gh);
  for (let i = 0; i < n; i++) {
    const cx = Math.floor((px[i] - gx0) / CELL);
    const cz = Math.floor((pz[i] - gz0) / CELL);
    const key = cz * gw + cx;
    (cells[key] || (cells[key] = [])).push(i);
  }

  const track = {
    n,
    ds,
    length,
    halfWidth: hw,
    px,
    py,
    pz,
    tx,
    tz,
    nx,
    nz,
    heading,
    curv,
    slope,
    limL,
    limR,
    curbL,
    curbR,
    gravelL,
    gravelR,
    lineOff: new Float32Array(n),
    lineCurv: new Float32Array(n),
    bounds: { minX, maxX, minZ, maxZ },
    controlPoints: CONTROL,
    queryDist: Infinity,

    // (x, z) noktasına en yakın örneğin dizinini döndürür; ~96 m içinde yoksa -1.
    // Uzaklık track.queryDist içine yazılır.
    nearestSample(x, z) {
      const cx = Math.floor((x - gx0) / CELL);
      const cz = Math.floor((z - gz0) / CELL);
      let best = Infinity;
      let bi = -1;
      for (let dz = -1; dz <= 1; dz++) {
        const zz = cz + dz;
        if (zz < 0 || zz >= gh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = cx + dx;
          if (xx < 0 || xx >= gw) continue;
          const list = cells[zz * gw + xx];
          if (!list) continue;
          for (let k = 0; k < list.length; k++) {
            const i = list[k];
            const ex = px[i] - x;
            const ez = pz[i] - z;
            const d2 = ex * ex + ez * ez;
            if (d2 < best) {
              best = d2;
              bi = i;
            }
          }
        }
      }
      this.queryDist = bi < 0 ? Infinity : Math.sqrt(best);
      return bi;
    },

    // Tam arama (ızgara dışındaki noktalar için).
    nearestSampleGlobal(x, z) {
      let best = Infinity;
      let bi = 0;
      for (let i = 0; i < n; i++) {
        const ex = px[i] - x;
        const ez = pz[i] - z;
        const d2 = ex * ex + ez * ez;
        if (d2 < best) {
          best = d2;
          bi = i;
        }
      }
      this.queryDist = Math.sqrt(best);
      return bi;
    },

    // Bir aracın pist üzerindeki yerini bulur. hint: önceki örnek dizini (yoksa -1).
    // out: {i, t, s, d, y, slope, tx, tz, nx, nz, limL, limR, dLimL, dLimR}
    locate(x, z, hint, out) {
      let i = hint;
      if (!(i >= 0 && i < n)) i = this.nearestSampleGlobal(x, z);
      let ex = px[i] - x;
      let ez = pz[i] - z;
      let best = ex * ex + ez * ez;
      let moved = false;
      for (let k = 0; k < 48; k++) {
        const j = i + 1 === n ? 0 : i + 1;
        ex = px[j] - x;
        ez = pz[j] - z;
        const d2 = ex * ex + ez * ez;
        if (d2 < best) {
          best = d2;
          i = j;
          moved = true;
        } else break;
      }
      if (!moved) {
        for (let k = 0; k < 48; k++) {
          const j = i === 0 ? n - 1 : i - 1;
          ex = px[j] - x;
          ez = pz[j] - z;
          const d2 = ex * ex + ez * ez;
          if (d2 < best) {
            best = d2;
            i = j;
          } else break;
        }
      }
      if (best > 40 * 40) {
        // Yerel arama koptu (ışınlanma vb.): tam arama
        i = this.nearestSampleGlobal(x, z);
      }
      let a = i;
      let b = i + 1 === n ? 0 : i + 1;
      let sx = px[b] - px[a];
      let sz = pz[b] - pz[a];
      let t = ((x - px[a]) * sx + (z - pz[a]) * sz) / (sx * sx + sz * sz);
      if (t < 0) {
        b = a;
        a = a === 0 ? n - 1 : a - 1;
        sx = px[b] - px[a];
        sz = pz[b] - pz[a];
        t = ((x - px[a]) * sx + (z - pz[a]) * sz) / (sx * sx + sz * sz);
      }
      t = clamp(t, 0, 1);
      let nxi = nx[a] + (nx[b] - nx[a]) * t;
      let nzi = nz[a] + (nz[b] - nz[a]) * t;
      const nl = Math.hypot(nxi, nzi) || 1;
      nxi /= nl;
      nzi /= nl;
      const cx = px[a] + sx * t;
      const cz = pz[a] + sz * t;
      out.i = a;
      out.t = t;
      out.s = (a + t) * ds;
      out.d = (x - cx) * nxi + (z - cz) * nzi;
      out.y = py[a] + (py[b] - py[a]) * t;
      out.slope = slope[a] + (slope[b] - slope[a]) * t;
      out.nx = nxi;
      out.nz = nzi;
      out.tx = -nzi;
      out.tz = nxi;
      out.limL = limL[a] + (limL[b] - limL[a]) * t;
      out.limR = limR[a] + (limR[b] - limR[a]) * t;
      // Bariyerin pist eksenine göre açılma/daralma oranı (m/m): kaçış alanı uçlarında sıfır değildir
      out.dLimL = (limL[b] - limL[a]) / ds;
      out.dLimR = (limR[b] - limR[a]) / ds;
      return out;
    },

    // Pist boyunca s, yana d konumundaki dünya noktasını verir.
    pointAt(s, d, out) {
      s = ((s % length) + length) % length;
      const f = s / ds;
      let a = Math.floor(f);
      if (a >= n) a = n - 1;
      const t = f - a;
      const b = a + 1 === n ? 0 : a + 1;
      let nxi = nx[a] + (nx[b] - nx[a]) * t;
      let nzi = nz[a] + (nz[b] - nz[a]) * t;
      const nl = Math.hypot(nxi, nzi) || 1;
      nxi /= nl;
      nzi /= nl;
      out.x = px[a] + (px[b] - px[a]) * t + nxi * d;
      out.z = pz[a] + (pz[b] - pz[a]) * t + nzi * d;
      out.y = py[a] + (py[b] - py[a]) * t;
      out.nx = nxi;
      out.nz = nzi;
      out.tx = -nzi;
      out.tz = nxi;
      out.heading = Math.atan2(-nzi, nxi);
      out.i = a;
      return out;
    },

    // Örnek dizini ve yanal uzaklığa göre yüzey türü.
    surfaceAt(i, d) {
      const ad = d < 0 ? -d : d;
      if (ad <= hw) return SURF_ASPHALT;
      const left = d > 0;
      if (ad <= hw + CURB_WIDTH && (left ? curbL[i] : curbR[i])) return SURF_CURB;
      if ((left ? gravelL[i] : gravelR[i]) && ad > hw + GRAVEL_INSET) return SURF_GRAVEL;
      return SURF_GRASS;
    },

    // s değerini [0, length) aralığına sarar.
    wrapS(s) {
      return ((s % length) + length) % length;
    },

    // b - a farkını (-length/2, length/2] aralığında verir.
    deltaS(a, b) {
      let d = (b - a) % length;
      if (d > length / 2) d -= length;
      else if (d < -length / 2) d += length;
      return d;
    },

    // Örnek dizisinden s konumunda doğrusal ara değer.
    sampleArray(arr, s) {
      s = ((s % length) + length) % length;
      const f = s / ds;
      let a = Math.floor(f);
      if (a >= n) a = n - 1;
      const b = a + 1 === n ? 0 : a + 1;
      return arr[a] + (arr[b] - arr[a]) * (f - a);
    },
  };

  computeRacingLine(track);
  return track;
}

// İdeal çizgi: yanal kaymaları, yolun eğriliğini en aza indirecek biçimde gevşetir.
function computeRacingLine(track) {
  const { n, ds, px, pz, nx, nz, halfWidth } = track;
  const maxOff = halfWidth - 1.7;
  const full = new Float32Array(n);
  const SHORT = 0.004; // çok az 'en kısa yol' eğilimi (düzlüklerde çizgiyi sabitler)

  const relax = (step, iters) => {
    const cnt = Math.floor(n / step);
    const idx = new Int32Array(cnt);
    for (let k = 0; k < cnt; k++) idx[k] = Math.round((k * n) / cnt) % n;
    const off = new Float32Array(cnt);
    for (let k = 0; k < cnt; k++) off[k] = full[idx[k]];
    const qx = new Float64Array(cnt);
    const qz = new Float64Array(cnt);
    for (let k = 0; k < cnt; k++) {
      qx[k] = px[idx[k]] + nx[idx[k]] * off[k];
      qz[k] = pz[idx[k]] + nz[idx[k]] * off[k];
    }
    for (let it = 0; it < iters; it++) {
      for (let k = 0; k < cnt; k++) {
        const a1 = (k - 1 + cnt) % cnt;
        const a2 = (k - 2 + cnt) % cnt;
        const b1 = (k + 1) % cnt;
        const b2 = (k + 2) % cnt;
        // Eğilme enerjisini en aza indiren konum (komşular sabitken)
        let gx = (4 * (qx[a1] + qx[b1]) - (qx[a2] + qx[b2])) / 6;
        let gz = (4 * (qz[a1] + qz[b1]) - (qz[a2] + qz[b2])) / 6;
        // Bir miktar "en kısa yol" eğilimi kat
        gx = gx * (1 - SHORT) + 0.5 * SHORT * (qx[a1] + qx[b1]);
        gz = gz * (1 - SHORT) + 0.5 * SHORT * (qz[a1] + qz[b1]);
        const i = idx[k];
        let o = (gx - px[i]) * nx[i] + (gz - pz[i]) * nz[i];
        o = clamp(o, -maxOff, maxOff);
        off[k] = o;
        qx[k] = px[i] + nx[i] * o;
        qz[k] = pz[i] + nz[i] * o;
      }
    }
    // Tam çözünürlüğe doğrusal ara değerle yay
    for (let k = 0; k < cnt; k++) {
      const i0 = idx[k];
      const i1 = idx[(k + 1) % cnt];
      const span = (i1 - i0 + n) % n || n;
      for (let j = 0; j < span; j++) {
        full[(i0 + j) % n] = lerp(off[k], off[(k + 1) % cnt], j / span);
      }
    }
  };

  relax(8, 2500);
  relax(4, 1500);
  const sm = smoothCircular(full, 4, 3);
  for (let i = 0; i < n; i++) track.lineOff[i] = clamp(sm[i], -maxOff, maxOff);

  // İdeal çizginin eğriliği
  const hx = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - 2 + n) % n;
    const b = (i + 2) % n;
    const ax = px[a] + nx[a] * track.lineOff[a];
    const az = pz[a] + nz[a] * track.lineOff[a];
    const bx = px[b] + nx[b] * track.lineOff[b];
    const bz = pz[b] + nz[b] * track.lineOff[b];
    hx[i] = Math.atan2(bx - ax, bz - az);
  }
  const lc = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - 2 + n) % n;
    const b = (i + 2) % n;
    lc[i] = wrapAngle(hx[b] - hx[a]) / (4 * ds);
  }
  track.lineCurv.set(smoothCircular(lc, 3, 2));
}
