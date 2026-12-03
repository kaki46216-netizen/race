// Arazi yükseklik işlevleri (saf matematik; Three.js'e bağlı değil).
// Koordinatlar: x doğu, z güney, y yukarı. Deniz seviyesi y = 0.
import { clamp, lerp, smoothstep, makeNoise2D, fbm } from './util.js';

const noiseLow = makeNoise2D(4127);
const noiseDetail = makeNoise2D(977);
const noiseMount = makeNoise2D(31337);

export const SEA_LEVEL = 0;

// Yumuşak minimum (iki kıyı çizgisini birleştirmek için).
function smin(a, b, k) {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return lerp(b, a, h) - k * h * (1 - h);
}

function gauss2(dx, dz, sx, sz) {
  return Math.exp(-((dx * dx) / (2 * sx * sx) + (dz * dz) / (2 * sz * sz)));
}

// Kıyıdan içeri doğru yaklaşık uzaklık (m). Artı: kara, eksi: deniz.
// Deniz güneyde ve batıda; batıda Fener Burnu denize doğru uzanır.
export function inlandDistance(x, z) {
  const coastS = 272 + 12 * Math.sin(x * 0.0105 + 1.3) + 6 * Math.sin(x * 0.027 + 0.4);
  const coastW = -392 + 22 * Math.sin(z * 0.012 + 0.5) + 10 * Math.sin(z * 0.031);
  const dS = coastS - z;
  const dW = x - coastW;
  let d = smin(dS, dW, 90);
  // Fener Burnu: firkete virajının oturduğu çıkıntı
  d += 190 * gauss2(x + 462, z - 150, 80, 85);
  // Güneydoğuda küçük bir koy
  d -= 60 * gauss2(x - 470, z - 270, 90, 60);
  return d;
}

// Pistten bağımsız "ana" arazi: kıyı düzlüğü, Rüzgâr Tepesi, uzak dağlar.
export function baseHeight(x, z) {
  const d = inlandDistance(x, z);
  let h;
  if (d < 0) {
    h = Math.max(-16, d * 0.11);
  } else {
    h = 5.6 * smoothstep(0, 34, d) + 0.0035 * Math.min(d, 900);
  }
  const land = smoothstep(10, 130, d);
  // Rüzgâr Tepesi: pistin kuzey bölümünün tırmandığı tepe
  h += 27 * gauss2(x - 40, z + 225, 250, 160) * land;
  // Doğuda ikinci, alçak bir sırt
  h += 9 * gauss2(x - 420, z + 60, 120, 200) * land;
  // Geniş dalgalanmalar
  h += 2.2 * noiseLow(x * 0.0042 + 3.1, z * 0.0042 - 1.7) * land;
  // Uzak dağlar (kuzey ve doğu)
  const north = smoothstep(330, 1050, -z + 0.25 * Math.abs(x));
  const east = smoothstep(520, 1250, x);
  const m = Math.max(north, east);
  if (m > 0) {
    const ridge = 0.62 + 0.38 * fbm(noiseMount, x * 0.0016, z * 0.0016, 4);
    h += 210 * m * m * ridge * land;
  }
  return h;
}

// Pist çevresinde araziyi pist kotuna oturtan nihai zemin işlevini üretir.
export function makeGround(track) {
  const SINK = 0.7; // pist koridorunda arazi, yol yüzeyinin bu kadar altında kalır

  // Ayrıntı gürültüsü: pistten uzaklaştıkça güçlenir.
  function detail(x, z, mask, d) {
    if (mask <= 0 || d <= 0) return 0;
    const shore = smoothstep(4, 60, d);
    const a = 5.5 * fbm(noiseDetail, x * 0.0085, z * 0.0085, 4);
    const b = 0.8 * noiseDetail(x * 0.045 + 9.2, z * 0.045 + 4.4);
    return (a + b) * mask * shore;
  }

  // out: {h, dist, inland} — dist: pist eksenine uzaklık (uzaksa Infinity)
  function sample(x, z, out) {
    const inland = inlandDistance(x, z);
    const i = track.nearestSample(x, z);
    let h;
    let dist = Infinity;
    if (i < 0) {
      h = baseHeight(x, z) + detail(x, z, 1, inland);
    } else {
      dist = track.queryDist;
      const e = track.py[i] - SINK;
      const d0 = Math.max(track.limL[i], track.limR[i]) + 7;
      const d1 = d0 + 48;
      const w = smoothstep(d0, d1, dist);
      if (w <= 0) {
        h = e;
      } else {
        const b = baseHeight(x, z) + detail(x, z, smoothstep(d0 + 10, d1 + 40, dist), inland);
        h = lerp(e, b, w);
      }
    }
    if (out) {
      out.h = h;
      out.dist = dist;
      out.inland = inland;
    }
    return h;
  }

  function height(x, z) {
    return sample(x, z, null);
  }

  return { height, sample, SINK };
}
