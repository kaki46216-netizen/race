// Dünya: gökyüzü, ışık, sis, arazi, deniz ve uzak dağ silüetleri.
import * as THREE from 'three';
import { clamp, lerp, smoothstep, makeNoise2D, fbm } from './util.js';
import { makeGround } from './terrain.js';

// Güneş batı-güneybatıda, alçakta (altın saat).
export const SUN_DIR = new THREE.Vector3(-0.803, 0.36, 0.467).normalize();

// Altın saat paleti (sRGB onaltılıklar; THREE.Color doğrusal uzaya çevirir).
const PAL = {
  zenith: new THREE.Color(0x2a57a6),
  mid: new THREE.Color(0x6a9cd6),
  horizon: new THREE.Color(0xf0c9a0),
  sunBand: new THREE.Color(0xffa64a),
  sunGlow: new THREE.Color(0xffc37a),
  cloudLit: new THREE.Color(0xfff2e0),
  cloudShade: new THREE.Color(0xa58cb2),
  seaShallow: new THREE.Color(0x2ab5aa),
  seaDeep: new THREE.Color(0x0b4a80),
};
export const FOG_COLOR = PAL.horizon.clone();
export const FOG_DENSITY = 0.00075;

function skyUniforms() {
  return {
    uSunDir: { value: SUN_DIR.clone() },
    uFogColor: { value: FOG_COLOR.clone() },
    uZenith: { value: PAL.zenith.clone() },
    uMid: { value: PAL.mid.clone() },
    uSunBand: { value: PAL.sunBand.clone() },
    uSunGlow: { value: PAL.sunGlow.clone() },
  };
}

// Gökyüzü ve denizin ortak kullandığı GLSL parçası.
const SKY_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uSunBand;
uniform vec3 uSunGlow;
vec3 skyBase(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 col = mix(uFogColor, uMid, smoothstep(0.0, 0.26, h));
  col = mix(col, uZenith, smoothstep(0.16, 0.85, h));
  vec2 dh = normalize(d.xz + vec2(1e-5));
  vec2 sh = normalize(uSunDir.xz);
  float az = max(dot(dh, sh), 0.0);
  float band = pow(az, 2.5) * (1.0 - smoothstep(0.0, 0.42, h));
  col = mix(col, uSunBand, band * 0.85);
  float sunAmt = max(dot(d, uSunDir), 0.0);
  col += uSunGlow * pow(sunAmt, 10.0) * 0.45;
  return col;
}
`;

const NOISE_GLSL = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm5(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.7);
    a *= 0.5;
  }
  return s;
}
`;

function makeSky() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...skyUniforms(),
      uTime: { value: 0 },
      uCloudLit: { value: PAL.cloudLit.clone() },
      uCloudShade: { value: PAL.cloudShade.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * p;
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform float uTime;
      uniform vec3 uCloudLit;
      uniform vec3 uCloudShade;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = skyBase(d);
        float sunAmt = max(dot(d, uSunDir), 0.0);
        // Güneş diski ve halesi
        float disc = smoothstep(0.99925, 0.99965, sunAmt);
        col += vec3(1.0, 0.86, 0.62) * (disc * 8.0 + pow(sunAmt, 900.0) * 2.0 + pow(sunAmt, 70.0) * 0.5);
        // Bulutlar
        if (d.y > 0.01) {
          vec2 uv = d.xz / (d.y + 0.12);
          vec2 wind = vec2(uTime * 0.004, uTime * 0.0015);
          float n = fbm5(uv * 0.55 + wind);
          float n2 = fbm5(uv * 0.55 + wind + uSunDir.xz * 0.12);
          float cover = smoothstep(0.50, 0.72, n);
          float lit = clamp((n - n2) * 3.0 + 0.55, 0.0, 1.0);
          vec3 cc = mix(uCloudShade, uCloudLit, lit);
          cc += uSunBand * pow(sunAmt, 5.0) * 0.55;
          float fade = smoothstep(0.01, 0.16, d.y);
          col = mix(col, cc, cover * fade * 0.92);
        }
        // Ufkun altı: yer pusu (yansımalar için)
        if (d.y < 0.0) {
          vec3 groundCol = vec3(0.13, 0.15, 0.10);
          col = mix(col, groundCol, 1.0 - smoothstep(-0.35, 0.0, d.y));
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 20), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

// Izgara koordinatını (u: -1..1) dünya uzaklığına çevirir: merkezde sık, kenarda seyrek.
function warp(u, inner, u1, outer) {
  const a = Math.abs(u);
  let v;
  if (a <= u1) {
    v = (inner * a) / u1;
  } else {
    const t = (a - u1) / (1 - u1);
    const slope = (inner / u1) * (1 - u1);
    const k = (outer - inner) / slope - 1;
    v = inner + slope * (t + k * t * t * t);
  }
  return u < 0 ? -v : v;
}

function makeTerrain(track, ground, quality) {
  const N = quality === 'low' ? 200 : quality === 'ultra' ? 520 : quality === 'medium' ? 320 : 420;
  const cx = (track.bounds.minX + track.bounds.maxX) / 2;
  const cz = (track.bounds.minZ + track.bounds.maxZ) / 2;
  const INNER = 540;
  const OUTER = 3000;
  const U1 = 0.62;
  const verts = (N + 1) * (N + 1);
  const pos = new Float32Array(verts * 3);
  const col = new Float32Array(verts * 3);
  const meta = new Float32Array(verts * 2); // pist uzaklığı, kıyı uzaklığı
  const info = {};
  let p = 0;
  for (let j = 0; j <= N; j++) {
    const z = cz + warp((j / N) * 2 - 1, INNER, U1, OUTER);
    for (let i = 0; i <= N; i++) {
      const x = cx + warp((i / N) * 2 - 1, INNER, U1, OUTER);
      ground.sample(x, z, info);
      pos[p * 3] = x;
      pos[p * 3 + 1] = info.h;
      pos[p * 3 + 2] = z;
      meta[p * 2] = info.dist;
      meta[p * 2 + 1] = info.inland;
      p++;
    }
  }
  const idx = new Uint32Array(N * N * 6);
  let q = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i;
      const b = a + 1;
      const c = a + N + 1;
      const d = c + 1;
      // Köşegeni dönüşümlü çevir: düşük çokgenli yüzeyler daha doğal görünür
      if ((i + j) & 1) {
        idx[q++] = a;
        idx[q++] = c;
        idx[q++] = b;
        idx[q++] = b;
        idx[q++] = c;
        idx[q++] = d;
      } else {
        idx[q++] = a;
        idx[q++] = c;
        idx[q++] = d;
        idx[q++] = a;
        idx[q++] = d;
        idx[q++] = b;
      }
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setIndex(new THREE.BufferAttribute(idx, 1));
  geom.computeVertexNormals();
  const nor = geom.attributes.normal;

  // Renkler
  const nA = makeNoise2D(51);
  const nB = makeNoise2D(87);
  const grassA = new THREE.Color(0x5c9438);
  const grassB = new THREE.Color(0x86a845);
  const dry = new THREE.Color(0xc2a95a);
  const sand = new THREE.Color(0xecd9a4);
  const wet = new THREE.Color(0xb9a274);
  const rock = new THREE.Color(0x978a76);
  const rockHi = new THREE.Color(0xb0a69c);
  const seabed = new THREE.Color(0x6f8f86);
  const verge = new THREE.Color(0x66a03a);
  const c = new THREE.Color();
  for (let v = 0; v < verts; v++) {
    const x = pos[v * 3];
    const h = pos[v * 3 + 1];
    const z = pos[v * 3 + 2];
    const slope = 1 - nor.getY(v);
    const n1 = fbm(nA, x * 0.006, z * 0.006, 3) * 0.5 + 0.5;
    const n2 = fbm(nB, x * 0.013 + 4.2, z * 0.013 - 1.3, 3) * 0.5 + 0.5;
    const dist = meta[v * 2];
    c.copy(grassA).lerp(grassB, smoothstep(0.3, 0.7, n1));
    // Kuru ot lekeleri: pistten uzakta ve yüksekte daha belirgin
    const dryAmt = smoothstep(0.5, 0.75, n2) * (0.25 + 0.5 * smoothstep(60, 260, dist));
    c.lerp(dry, dryAmt);
    if (dist < 60) c.lerp(verge, 1 - smoothstep(18, 60, dist));
    c.lerp(dry, smoothstep(40, 110, h) * 0.5);
    c.lerp(rock, smoothstep(0.1, 0.24, slope));
    c.lerp(rockHi, smoothstep(110, 210, h) * 0.8);
    // Kumsal
    if (h < 2.6) c.lerp(sand, 1 - smoothstep(1.5, 2.6, h));
    if (h < 0.5) c.lerp(wet, 1 - smoothstep(0.0, 0.5, h));
    if (h < -0.2) c.lerp(seabed, smoothstep(-0.2, -3, h));
    col[v * 3] = c.r;
    col[v * 3 + 1] = c.g;
    col[v * 3 + 2] = c.b;
  }
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function makeSea(track) {
  const cx = (track.bounds.minX + track.bounds.maxX) / 2;
  const cz = (track.bounds.minZ + track.bounds.maxZ) / 2;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...skyUniforms(),
      uTime: { value: 0 },
      uFogDensity: { value: 0.00032 },
      uShallow: { value: PAL.seaShallow.clone() },
      uDeep: { value: PAL.seaDeep.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      uniform float uTime;
      uniform float uFogDensity;
      uniform vec3 uShallow;
      uniform vec3 uDeep;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      // terrain.js içindeki inlandDistance ile aynı formül (ikisi birlikte değişmeli)
      float smin(float a, float b, float k) {
        float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
        return mix(b, a, h) - k * h * (1.0 - h);
      }
      float gauss2(float dx, float dz, float sx, float sz) {
        return exp(-(dx * dx / (2.0 * sx * sx) + dz * dz / (2.0 * sz * sz)));
      }
      float inland(vec2 p) {
        float x = p.x;
        float z = p.y;
        float coastS = 272.0 + 12.0 * sin(x * 0.0105 + 1.3) + 6.0 * sin(x * 0.027 + 0.4);
        float coastW = -392.0 + 22.0 * sin(z * 0.012 + 0.5) + 10.0 * sin(z * 0.031);
        float d = smin(coastS - z, x - coastW, 90.0);
        d += 190.0 * gauss2(x + 462.0, z - 150.0, 80.0, 85.0);
        d -= 60.0 * gauss2(x - 470.0, z - 270.0, 90.0, 60.0);
        return d;
      }
      float waveH(vec2 p, float t) {
        return vnoise(p * 0.22 + vec2(t * 0.35, t * 0.12)) * 0.6
             + vnoise(p * 0.61 - vec2(t * 0.30, -t * 0.42)) * 0.3
             + vnoise(p * 1.7 + vec2(-t * 0.5, t * 0.6)) * 0.1;
      }
      void main() {
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam);
        vec3 V = toCam / dist;
        float d = inland(vWorld.xz);
        float depth = clamp(-d * 0.11, 0.0, 16.0);
        // Dalga normali (uzakta düzleşir)
        float e = 0.6;
        float amp = 1.0 / (1.0 + dist * 0.012);
        float h0 = waveH(vWorld.xz, uTime);
        float hx = waveH(vWorld.xz + vec2(e, 0.0), uTime);
        float hz = waveH(vWorld.xz + vec2(0.0, e), uTime);
        vec3 n = normalize(vec3((h0 - hx) * 1.6 * amp, 1.0, (h0 - hz) * 1.6 * amp));
        vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 8.0, depth));
        // Gökyüzü yansıması
        vec3 R = reflect(-V, n);
        R.y = abs(R.y) + 0.02;
        R = normalize(R);
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
        col = mix(col, skyBase(R), clamp(fres, 0.0, 1.0) * 0.6);
        // Güneş pırıltısı
        float sd = max(dot(R, uSunDir), 0.0);
        float near = 1.0 / (1.0 + dist * 0.01);
        col += uSunGlow * pow(sd, 220.0) * 5.0 * near;
        col += uSunBand * pow(sd, 18.0) * 0.25;
        // Uzakta: dalgasız yansımayla yumuşak "güneş yolu"
        vec3 Rf = reflect(-V, vec3(0.0, 1.0, 0.0));
        float sf = max(dot(normalize(vec3(Rf.x, abs(Rf.y) + 0.02, Rf.z)), uSunDir), 0.0);
        col += uSunGlow * pow(sf, 60.0) * 0.7 * (1.0 - near);
        // Kıyı köpüğü
        float fw = sin(uTime * 0.9 + vWorld.x * 0.045 + vWorld.z * 0.03) * 0.5 + 0.5;
        float foamEdge = 1.0 - smoothstep(0.0, 0.55 + fw * 0.35, depth);
        float foamN = vnoise(vWorld.xz * 0.9 + vec2(uTime * 0.25, 0.0));
        float foam = clamp(foamEdge * (0.55 + foamN * 0.8), 0.0, 1.0);
        float band = (1.0 - smoothstep(0.0, 0.25, abs(depth - 1.1 - fw * 0.5))) * 0.35 * foamN;
        col = mix(col, vec3(0.95, 0.93, 0.88), clamp(foam + band, 0.0, 1.0));
        // Uzakta ufka karış
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        vec3 hd = normalize(vec3(-V.x, 0.0, -V.z));
        col = mix(col, skyBase(hd), fogF);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    fog: false,
  });
  const geom = new THREE.PlaneGeometry(24000, 24000, 1, 1);
  geom.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(cx, 0, cz);
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}

// Uzak dağ ve ada silüetleri (pus renkli, sis uygulanmaz).
function makeBackdrop() {
  const group = new THREE.Group();
  const noise = makeNoise2D(909);
  const layers = [
    { r: 7600, hMax: 900, tint: 0.26, seed: 0 },
    { r: 5600, hMax: 620, tint: 0.46, seed: 40 },
  ];
  const fog = FOG_COLOR;
  for (const L of layers) {
    const SEG = 220;
    const pos = [];
    const col = [];
    const dark = new THREE.Color(0x5a5f96);
    const base = new THREE.Color().copy(fog).lerp(dark, L.tint);
    const top = new THREE.Color().copy(base).lerp(new THREE.Color(0xc79bb0), 0.3);
    const hAt = (k) => {
      const ang = (k / SEG) * Math.PI * 2;
      const x = Math.sin(ang);
      const z = Math.cos(ang);
      // Kara kuzeyde ve doğuda yüksek; deniz tarafında yalnızca seyrek adalar
      const landW = smoothstep(-0.15, 0.55, -z * 0.8 + x * 0.6);
      const ridge = 0.45 + 0.55 * (fbm(noise, x * 3.1 + L.seed, z * 3.1 - L.seed, 4) * 0.5 + 0.5);
      const isl = smoothstep(0.62, 0.9, fbm(noise, x * 5.3 + 11 + L.seed, z * 5.3 + 3, 2) * 0.5 + 0.5) * 0.3;
      return L.hMax * Math.max(landW * ridge, (1 - landW) * isl);
    };
    for (let k = 0; k < SEG; k++) {
      const a0 = (k / SEG) * Math.PI * 2;
      const a1 = ((k + 1) / SEG) * Math.PI * 2;
      const h0 = hAt(k);
      const h1 = hAt(k + 1);
      const x0 = Math.sin(a0) * L.r;
      const z0 = Math.cos(a0) * L.r;
      const x1 = Math.sin(a1) * L.r;
      const z1 = Math.cos(a1) * L.r;
      pos.push(x0, -40, z0, x1, -40, z1, x1, h1, z1, x0, -40, z0, x1, h1, z1, x0, h0, z0);
      for (const yy of [0, 0, h1, 0, h1, h0]) {
        const t = clamp(yy / L.hMax, 0, 1);
        col.push(lerp(base.r, top.r, t), lerp(base.g, top.g, t), lerp(base.b, top.b, t));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    m.frustumCulled = false;
    group.add(m);
  }
  return group;
}

// Dünyanın tamamını kurar. quality: 'low' | 'medium' | 'high'
export function buildWorld(scene, track, renderer, quality) {
  const ground = makeGround(track);

  scene.fog = new THREE.FogExp2(FOG_COLOR.clone(), FOG_DENSITY);

  const sky = makeSky();
  scene.add(sky);

  // Çevre haritası (araba boyası ve camlardaki yansımalar için) gökyüzünden üretilir
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = makeSky();
  envScene.add(envSky);
  const envRT = pmrem.fromScene(envScene, 0, 0.1, 500);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.85;
  envSky.geometry.dispose();
  envSky.material.dispose();
  pmrem.dispose();

  // Işıklar: sıcak güneş + serin gök ışığı
  const hemi = new THREE.HemisphereLight(new THREE.Color(0xb4ccff), new THREE.Color(0x8a7654), 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(new THREE.Color(0xffd9a6), 4.0);
  sun.castShadow = quality !== 'low';
  const SH = quality === 'high' || quality === 'ultra' ? 8192 : quality === 'high' ? 4096 : 2048;
  sun.shadow.mapSize.set(SH, SH);
  const R = 72;
  sun.shadow.camera.left = -R;
  sun.shadow.camera.right = R;
  sun.shadow.camera.top = R;
  sun.shadow.camera.bottom = -R;
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 620;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 2.5;
  scene.add(sun);
  scene.add(sun.target);

  const terrain = makeTerrain(track, ground, quality);
  scene.add(terrain);
  const sea = makeSea(track);
  scene.add(sea);
  const backdrop = makeBackdrop();
  scene.add(backdrop);

  const texel = (2 * R) / SH;
  const lightRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
  const lightUp = new THREE.Vector3().crossVectors(SUN_DIR, lightRight).normalize();
  const tmp = new THREE.Vector3();

  return {
    ground,
    sky,
    sea,
    sun,
    hemi,
    terrain,
    // Gölge kamerasını verilen noktanın çevresine oturtur (titremeyi önlemek için piksele yuvarlar).
    setShadowCenter(x, y, z) {
      tmp.set(x, y, z);
      const a = Math.round(tmp.dot(lightRight) / texel) * texel;
      const b = Math.round(tmp.dot(lightUp) / texel) * texel;
      const c = tmp.dot(SUN_DIR);
      tmp.set(0, 0, 0).addScaledVector(lightRight, a).addScaledVector(lightUp, b).addScaledVector(SUN_DIR, c);
      sun.target.position.copy(tmp);
      sun.position.copy(tmp).addScaledVector(SUN_DIR, 320);
      sun.target.updateMatrixWorld();
    },
    update(time, camera) {
      sky.position.copy(camera.position);
      sky.material.uniforms.uTime.value = time;
      sea.material.uniforms.uTime.value = time;
      backdrop.position.set(camera.position.x * 0.9, 0, camera.position.z * 0.9);
    },
  };
}
