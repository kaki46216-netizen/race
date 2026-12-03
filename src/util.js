// Genel yardımcılar: matematik, tohumlu rastgele sayı, gürültü, biçimlendirme.
// Bu dosya Three.js'e bağlı değildir; Node altında da çalışır.

export const TAU = Math.PI * 2;

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

// Açıyı (-PI, PI] aralığına sarar.
export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

// v değerini hedefe en fazla maxDelta kadar yaklaştırır.
export function moveToward(v, target, maxDelta) {
  if (v < target) return Math.min(target, v + maxDelta);
  return Math.max(target, v - maxDelta);
}

// Kare hızından bağımsız üstel yumuşatma.
export function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

// Açılar için en kısa yoldan üstel yumuşatma.
export function dampAngle(current, target, lambda, dt) {
  return current + wrapAngle(target - current) * (1 - Math.exp(-lambda * dt));
}

// Tohumlu, hızlı rastgele sayı üreteci (mulberry32). 0..1 döndürür.
export function makeRng(seed) {
  let a = seed >>> 0;
  const rng = function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (lo, hi) => lo + (hi - lo) * rng();
  rng.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * rng());
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  rng.sign = () => (rng() < 0.5 ? -1 : 1);
  return rng;
}

// 2B değer gürültüsü (tohumlu). Sonuç yaklaşık [-1, 1].
export function makeNoise2D(seed) {
  const rng = makeRng(seed);
  const SIZE = 256;
  const perm = new Uint8Array(SIZE * 2);
  const vals = new Float32Array(SIZE);
  for (let i = 0; i < SIZE; i++) {
    perm[i] = i;
    vals[i] = rng() * 2 - 1;
  }
  for (let i = SIZE - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = perm[i];
    perm[i] = perm[j];
    perm[j] = t;
  }
  for (let i = 0; i < SIZE; i++) perm[SIZE + i] = perm[i];

  return function noise(x, y) {
    const xf = Math.floor(x);
    const yf = Math.floor(y);
    const xi = xf & 255;
    const yi = yf & 255;
    const fx = x - xf;
    const fy = y - yf;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = vals[perm[perm[xi] + yi]];
    const b = vals[perm[perm[xi + 1] + yi]];
    const c = vals[perm[perm[xi] + yi + 1]];
    const d = vals[perm[perm[xi + 1] + yi + 1]];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

// Kesirli Brown hareketi: birkaç oktav gürültünün toplamı. Sonuç yaklaşık [-1, 1].
export function fbm(noise, x, y, octaves = 4, lacunarity = 2, gain = 0.5) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x * freq + i * 17.3, y * freq - i * 9.1);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

// Süreyi "d:ss.bbb" biçiminde yazar (ör. 1:07.342).
export function formatTime(seconds) {
  if (!isFinite(seconds) || seconds < 0) return '-:--.---';
  const ms = Math.round(seconds * 1000);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return m + ':' + String(s).padStart(2, '0') + '.' + String(r).padStart(3, '0');
}

// Fark gösterimi: "+1.234" (saniye).
export function formatGap(seconds) {
  if (!isFinite(seconds)) return '';
  const sign = seconds < 0 ? '-' : '+';
  const a = Math.abs(seconds);
  if (a >= 60) return sign + formatTime(a);
  return sign + a.toFixed(a >= 10 ? 1 : 2);
}

// Dairesel (kapalı) dizide kutu filtresiyle yumuşatma; yerinde değil, yeni dizi döndürür.
export function smoothCircular(arr, radius, passes = 1) {
  const n = arr.length;
  let src = Float32Array.from(arr);
  let dst = new Float32Array(n);
  const win = radius * 2 + 1;
  for (let p = 0; p < passes; p++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[(k + n * 8) % n];
    for (let i = 0; i < n; i++) {
      dst[i] = acc / win;
      acc += src[(i + radius + 1) % n] - src[(i - radius + n * 8) % n];
    }
    const t = src;
    src = dst;
    dst = t;
  }
  return src;
}
