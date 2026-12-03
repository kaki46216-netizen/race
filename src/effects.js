// Görsel efektler: parçacıklar (lastik dumanı, toz, kıvılcım), fren/kayma izleri
// ve hız/rüzgâr çizgileri.
import * as THREE from 'three';
import { clamp } from './util.js';
import { SURF_ASPHALT, SURF_CURB } from './track.js';
import { AXLE_F, AXLE_R, WHEEL_X } from './physics.js';

const MAX_P = 1000;

class Particles {
  constructor(scene) {
    this.pos = new Float32Array(MAX_P * 3);
    this.vel = new Float32Array(MAX_P * 3);
    this.col = new Float32Array(MAX_P * 4);
    this.size = new Float32Array(MAX_P);
    this.add = new Float32Array(MAX_P);
    this.life = new Float32Array(MAX_P);
    this.maxLife = new Float32Array(MAX_P);
    this.grow = new Float32Array(MAX_P);
    this.alpha0 = new Float32Array(MAX_P);
    this.grav = new Float32Array(MAX_P);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3);
    this.aCol = new THREE.BufferAttribute(this.col, 4);
    this.aSize = new THREE.BufferAttribute(this.size, 1);
    this.aAdd = new THREE.BufferAttribute(this.add, 1);
    for (const a of [this.aPos, this.aCol, this.aSize, this.aAdd]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('aColor', this.aCol);
    g.setAttribute('aSize', this.aSize);
    g.setAttribute('aAdd', this.aAdd);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: /* glsl */ `
        attribute vec4 aColor;
        attribute float aSize;
        attribute float aAdd;
        uniform float uScale;
        varying vec4 vColor;
        varying float vAdd;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min(aSize * uScale / max(0.1, -mv.z), 420.0);
          vColor = aColor;
          vAdd = aAdd;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec4 vColor;
        varying float vAdd;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float m = 1.0 - smoothstep(0.12, 0.5, d);
          float a = vColor.a * m;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vColor.rgb, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vAdd));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  spawn(x, y, z, vx, vy, vz, life, size, r, g, b, a, grow, additive, grav) {
    const i = this.cursor;
    this.cursor = (i + 1) % MAX_P;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.col[i * 4] = r;
    this.col[i * 4 + 1] = g;
    this.col[i * 4 + 2] = b;
    this.col[i * 4 + 3] = a;
    this.alpha0[i] = a;
    this.size[i] = size;
    this.grow[i] = grow;
    this.add[i] = additive;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grav[i] = grav;
  }

  update(dt, camera, viewportHeight) {
    const { pos, vel, col, size, life, maxLife, grow, alpha0, grav } = this;
    for (let i = 0; i < MAX_P; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) {
        col[i * 4 + 3] = 0;
        size[i] = 0;
        continue;
      }
      const k = i * 3;
      vel[k + 1] -= grav[i] * dt;
      const dampV = 1 - Math.min(1, 1.6 * dt);
      vel[k] *= dampV;
      vel[k + 2] *= dampV;
      pos[k] += vel[k] * dt;
      pos[k + 1] += vel[k + 1] * dt;
      pos[k + 2] += vel[k + 2] * dt;
      size[i] += grow[i] * dt;
      const t = life[i] / maxLife[i];
      col[i * 4 + 3] = alpha0[i] * Math.min(1, t * 1.6) * Math.min(1, (1 - t) * 8 + 0.2);
    }
    this.aPos.needsUpdate = true;
    this.aCol.needsUpdate = true;
    this.aSize.needsUpdate = true;
    this.aAdd.needsUpdate = true;
    this.mat.uniforms.uScale.value = viewportHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }
}

const MAX_SKID = 2600;

class SkidMarks {
  constructor(scene) {
    this.pos = new Float32Array(MAX_SKID * 4 * 3);
    this.col = new Float32Array(MAX_SKID * 4 * 4);
    const idx = new Uint32Array(MAX_SKID * 6);
    for (let q = 0; q < MAX_SKID; q++) {
      const v = q * 4;
      idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], q * 6);
    }
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3);
    this.aCol = new THREE.BufferAttribute(this.col, 4);
    this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aCol.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('color', this.aCol);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.cursor = 0;
    this.last = new Map(); // anahtar -> {x, y, z, lx, lz, a}
    this.dirty = false;
  }

  // key: tekerlek kimliği; (lx, lz): aracın sol yönü; a: koyuluk (0..1)
  mark(key, x, y, z, lx, lz, a) {
    const prev = this.last.get(key);
    if (!prev) {
      this.last.set(key, { x, y, z, lx, lz, a });
      return;
    }
    const dx = x - prev.x;
    const dz = z - prev.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < 0.36) return;
    if (d2 > 36) {
      // Kopukluk (ışınlanma vb.)
      prev.x = x;
      prev.y = y;
      prev.z = z;
      prev.lx = lx;
      prev.lz = lz;
      prev.a = a;
      return;
    }
    const W = 0.13;
    const q = this.cursor;
    this.cursor = (q + 1) % MAX_SKID;
    const p = this.pos;
    const c = this.col;
    const v = q * 12;
    p[v] = prev.x + prev.lx * W;
    p[v + 1] = prev.y;
    p[v + 2] = prev.z + prev.lz * W;
    p[v + 3] = prev.x - prev.lx * W;
    p[v + 4] = prev.y;
    p[v + 5] = prev.z - prev.lz * W;
    p[v + 6] = x + lx * W;
    p[v + 7] = y;
    p[v + 8] = z + lz * W;
    p[v + 9] = x - lx * W;
    p[v + 10] = y;
    p[v + 11] = z - lz * W;
    const k = q * 16;
    for (let n = 0; n < 4; n++) {
      c[k + n * 4] = 0.02;
      c[k + n * 4 + 1] = 0.02;
      c[k + n * 4 + 2] = 0.025;
      c[k + n * 4 + 3] = (n < 2 ? prev.a : a) * 0.62;
    }
    prev.x = x;
    prev.y = y;
    prev.z = z;
    prev.lx = lx;
    prev.lz = lz;
    prev.a = a;
    this.dirty = true;
  }

  stop(key) {
    this.last.delete(key);
  }

  clear() {
    this.col.fill(0);
    this.last.clear();
    this.cursor = 0;
    this.dirty = true;
  }

  flush() {
    if (!this.dirty) return;
    this.aPos.needsUpdate = true;
    this.aCol.needsUpdate = true;
    this.dirty = false;
  }
}

const MAX_LINES = 90;

class SpeedLines {
  constructor(scene) {
    this.pos = new Float32Array(MAX_LINES * 4 * 3);
    this.col = new Float32Array(MAX_LINES * 4 * 4);
    this.px = new Float32Array(MAX_LINES * 3);
    this.life = new Float32Array(MAX_LINES);
    const idx = new Uint16Array(MAX_LINES * 6);
    for (let q = 0; q < MAX_LINES; q++) {
      const v = q * 4;
      idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], q * 6);
    }
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3);
    this.aCol = new THREE.BufferAttribute(this.col, 4);
    this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aCol.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('color', this.aCol);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
    this.seed = 1;
  }

  rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  // intensity: 0..1; car: fizik aracı; cam: THREE kamerası
  update(dt, cam, car, intensity) {
    const sp = car.speed;
    const dirx = sp > 1 ? car.vx / sp : Math.sin(car.yaw);
    const dirz = sp > 1 ? car.vz / sp : Math.cos(car.yaw);
    const lx = dirz;
    const lz = -dirx;
    const len = clamp(sp * 0.055, 0.5, 4.5);
    const cx = cam.position.x;
    const cy = cam.position.y;
    const cz = cam.position.z;
    for (let i = 0; i < MAX_LINES; i++) {
      if (this.life[i] <= 0) {
        if (intensity > 0.02 && this.rnd() < intensity * dt * 14) {
          const ahead = 22 + this.rnd() * 60;
          let lat = (this.rnd() * 2 - 1) * 11;
          const up = 0.3 + this.rnd() * 5.5;
          if (Math.abs(lat) < 2.2 && up < 2.6) lat = lat < 0 ? lat - 2.4 : lat + 2.4;
          this.px[i * 3] = car.x + dirx * ahead + lx * lat;
          this.px[i * 3 + 1] = car.y + up;
          this.px[i * 3 + 2] = car.z + dirz * ahead + lz * lat;
          this.life[i] = 1;
        } else {
          continue;
        }
      }
      this.life[i] -= dt * 1.15;
      const x = this.px[i * 3];
      const y = this.px[i * 3 + 1];
      const z = this.px[i * 3 + 2];
      // Kameraya dönük ince şerit
      let tx = cx - x;
      let ty = cy - y;
      let tz = cz - z;
      // genişlik yönü = yön × kameraya
      let wx = -dirz * ty;
      let wy = dirz * tx - dirx * tz;
      let wz = dirx * ty;
      const wl = Math.hypot(wx, wy, wz) || 1;
      const dist = Math.hypot(tx, ty, tz);
      const w = 0.012 + dist * 0.0011;
      wx = (wx / wl) * w;
      wy = (wy / wl) * w;
      wz = (wz / wl) * w;
      const v = i * 12;
      const p = this.pos;
      p[v] = x + wx;
      p[v + 1] = y + wy;
      p[v + 2] = z + wz;
      p[v + 3] = x - wx;
      p[v + 4] = y - wy;
      p[v + 5] = z - wz;
      p[v + 6] = x + dirx * len + wx;
      p[v + 7] = y + wy;
      p[v + 8] = z + dirz * len + wz;
      p[v + 9] = x + dirx * len - wx;
      p[v + 10] = y - wy;
      p[v + 11] = z + dirz * len - wz;
      const t = Math.max(0, this.life[i]);
      const a = Math.sin(t * Math.PI) * 0.34 * Math.min(1, intensity * 1.6);
      const k = i * 16;
      const c = this.col;
      for (let n = 0; n < 4; n++) {
        c[k + n * 4] = 1.0;
        c[k + n * 4 + 1] = 0.96;
        c[k + n * 4 + 2] = 0.88;
        c[k + n * 4 + 3] = n < 2 ? a : 0;
      }
    }
    this.aPos.needsUpdate = true;
    this.aCol.needsUpdate = true;
  }
}

export class Effects {
  constructor(scene) {
    this.particles = new Particles(scene);
    this.skids = new SkidMarks(scene);
    this.lines = new SpeedLines(scene);
    this.acc = new Float32Array(64); // araç başına parçacık birikimi
    this.seed = 7;
  }

  rnd() {
    this.seed = (this.seed * 48271) % 2147483647;
    return this.seed / 2147483647;
  }

  // Yeni yarış / menü: bütün parçacıkları, hız çizgilerini ve lastik izlerini temizler.
  reset() {
    const P = this.particles;
    P.life.fill(0);
    P.size.fill(0);
    for (let i = 3; i < P.col.length; i += 4) P.col[i] = 0;
    P.aCol.needsUpdate = true;
    P.aSize.needsUpdate = true;
    const L = this.lines;
    L.life.fill(0);
    L.col.fill(0);
    L.aCol.needsUpdate = true;
    this.acc.fill(0);
    this.skids.clear();
    this.skids.flush();
  }

  // Bariyere çarpma: kıvılcım saç.
  wallHit(car, strength) {
    const P = this.particles;
    const n = Math.min(26, Math.floor(4 + strength * 2));
    const side = car.wallSide || 1;
    const px = car.x + car.loc.nx * 0.9 * side;
    const pz = car.z + car.loc.nz * 0.9 * side;
    for (let i = 0; i < n; i++) {
      const sp = 2 + this.rnd() * (4 + strength * 0.5);
      const a = this.rnd() * Math.PI * 2;
      P.spawn(
        px + (this.rnd() - 0.5) * 1.6,
        car.y + 0.3 + this.rnd() * 0.5,
        pz + (this.rnd() - 0.5) * 1.6,
        car.vx * 0.5 - car.loc.nx * side * sp + Math.cos(a) * 2,
        1.5 + this.rnd() * 3.5,
        car.vz * 0.5 - car.loc.nz * side * sp + Math.sin(a) * 2,
        0.35 + this.rnd() * 0.4,
        0.09 + this.rnd() * 0.07,
        3.2,
        1.5 + this.rnd(),
        0.3,
        1,
        -0.05,
        1,
        9
      );
    }
  }

  // Araç-araç teması: birkaç kıvılcım ve parça.
  carHit(x, y, z, strength) {
    const P = this.particles;
    const n = Math.min(16, Math.floor(3 + strength * 1.5));
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * Math.PI * 2;
      const sp = 1 + this.rnd() * 5;
      P.spawn(x, y + 0.5 + this.rnd() * 0.3, z, Math.cos(a) * sp, 1 + this.rnd() * 3, Math.sin(a) * sp, 0.3 + this.rnd() * 0.3, 0.08 + this.rnd() * 0.06, 3.0, 1.8, 0.5, 1, -0.05, 1, 9);
    }
  }

  // cars: fizik araçları; player: oyuncunun aracı
  update(dt, cars, player, camera, viewportHeight) {
    const P = this.particles;
    const S = this.skids;
    for (let ci = 0; ci < cars.length; ci++) {
      const c = cars[ci];
      const sin = Math.sin(c.yaw);
      const cos = Math.cos(c.yaw);
      const lx = cos;
      const lz = -sin;
      const isPlayer = c === player;
      const rate = isPlayer ? 1 : 0.5;
      // Arka tekerleklerde kayma izi ve duman
      const slipAmt = clamp((c.slip - 2.2) / 5, 0, 1);
      const lock = c.handbrake && c.speed > 6 ? 0.8 : 0;
      const hard = c.brake > 0.85 && c.speed > 18 && c.grassFrac < 0.5 ? 0.25 : 0;
      const mark = Math.max(slipAmt, lock, hard);
      for (let w = 2; w < 4; w++) {
        const key = ci * 4 + w;
        const sf = c.wheelSurf[w];
        const wx = c.x + lx * (w === 2 ? WHEEL_X : -WHEEL_X) + sin * AXLE_R;
        const wz = c.z + lz * (w === 2 ? WHEEL_X : -WHEEL_X) + cos * AXLE_R;
        if (mark > 0.05 && (sf === SURF_ASPHALT || sf === SURF_CURB) && c.speed > 4) {
          S.mark(key, wx, c.y + 0.045, wz, lx, lz, mark);
        } else {
          S.stop(key);
        }
      }
      // Parçacıklar
      let emit = 0;
      let kind = 0;
      if (c.gravelFrac > 0.2 && c.speed > 4) {
        emit = (10 + c.speed * 1.4) * c.gravelFrac;
        kind = 2;
      } else if (c.grassFrac > 0.2 && c.speed > 5) {
        emit = (6 + c.speed * 0.9) * c.grassFrac;
        kind = 1;
      } else if (mark > 0.25 && c.speed > 8) {
        emit = 34 * mark;
        kind = 0;
      }
      if (emit > 0) {
        this.acc[ci] += emit * rate * dt;
        while (this.acc[ci] >= 1) {
          this.acc[ci] -= 1;
          const side = this.rnd() < 0.5 ? 1 : -1;
          const ax = this.rnd() < 0.75 ? AXLE_R : AXLE_F;
          const x = c.x + lx * WHEEL_X * side + sin * ax + (this.rnd() - 0.5) * 0.3;
          const z = c.z + lz * WHEEL_X * side + cos * ax + (this.rnd() - 0.5) * 0.3;
          const y = c.y + 0.15;
          if (kind === 0) {
            P.spawn(x, y, z, c.vx * 0.25, 0.6 + this.rnd() * 0.8, c.vz * 0.25, 0.7 + this.rnd() * 0.5, 0.7, 0.86, 0.86, 0.9, 0.2, 2.4, 0, -0.4);
          } else if (kind === 1) {
            const g = this.rnd();
            P.spawn(x, y, z, c.vx * 0.3 + (this.rnd() - 0.5) * 3, 1 + this.rnd() * 2.5, c.vz * 0.3 + (this.rnd() - 0.5) * 3, 0.5 + this.rnd() * 0.5, 0.35 + this.rnd() * 0.3, 0.28 + g * 0.1, 0.3 + g * 0.2, 0.1, 0.5, 1.2, 0, 5);
          } else {
            P.spawn(x, y, z, c.vx * 0.3 + (this.rnd() - 0.5) * 3, 0.8 + this.rnd() * 2.2, c.vz * 0.3 + (this.rnd() - 0.5) * 3, 0.8 + this.rnd() * 0.7, 0.6 + this.rnd() * 0.4, 0.78, 0.68, 0.48, 0.36, 2.6, 0, 1.2);
          }
        }
      }
      // Bariyere sürtünürken sürekli kıvılcım
      if (c.wallSide !== 0 && c.speed > 8 && this.rnd() < dt * 40 * rate) {
        const side = c.wallSide;
        P.spawn(
          c.x + c.loc.nx * 0.95 * side + sin * (this.rnd() * 3 - 1.5),
          c.y + 0.35,
          c.z + c.loc.nz * 0.95 * side + cos * (this.rnd() * 3 - 1.5),
          c.vx * 0.6 - c.loc.nx * side * 2,
          1 + this.rnd() * 2.5,
          c.vz * 0.6 - c.loc.nz * side * 2,
          0.3 + this.rnd() * 0.3,
          0.08,
          3.2,
          1.6,
          0.3,
          1,
          -0.05,
          1,
          9
        );
      }
    }
    S.flush();
    P.update(dt, camera, viewportHeight);
    const intensity = player ? clamp((player.speed - 40) / 22, 0, 1) * 0.45 + player.draft * 0.9 : 0;
    this.lines.update(dt, camera, player || cars[0], intensity);
  }
}
