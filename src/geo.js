// Geometri yardımcıları: köşe renkli parçaları tek bir ağda birleştirir.
import * as THREE from 'three';

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();
const _c = new THREE.Color();

// Birim küpün (1×1×1) indekssiz köşe ve normal verisi; kutular bundan türetilir.
const UNIT_BOX = (() => {
  const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  const out = { pos: Array.from(g.attributes.position.array), nor: Array.from(g.attributes.normal.array) };
  g.dispose();
  return out;
})();

// Birçok küçük parçayı (kutu, silindir, koni…) tek BufferGeometry'de toplar.
// Her parça kendi dönüşüm matrisi ve rengiyle eklenir; sonuç tek çizim çağrısıdır.
export class GeoBuilder {
  constructor(withUV = false) {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uv = withUV ? [] : null;
  }

  // geom: herhangi bir BufferGeometry. color: sayı ya da THREE.Color; verilmezse
  // geometrinin kendi köşe renkleri (varsa) kullanılır.
  add(geom, matrix, color) {
    const g = geom.index ? geom.toNonIndexed() : geom;
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const c = g.attributes.color;
    const u = g.attributes.uv;
    if (matrix) _nm.getNormalMatrix(matrix);
    if (color !== undefined) _c.set(color);
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i);
      if (matrix) _v.applyMatrix4(matrix);
      this.pos.push(_v.x, _v.y, _v.z);
      if (n) {
        _n.fromBufferAttribute(n, i);
        if (matrix) _n.applyMatrix3(_nm).normalize();
        this.nor.push(_n.x, _n.y, _n.z);
      } else {
        this.nor.push(0, 1, 0);
      }
      if (color !== undefined) this.col.push(_c.r, _c.g, _c.b);
      else if (c) this.col.push(c.getX(i), c.getY(i), c.getZ(i));
      else this.col.push(1, 1, 1);
      if (this.uv) {
        if (u) this.uv.push(u.getX(i), u.getY(i));
        else this.uv.push(0, 0);
      }
    }
    if (g !== geom) g.dispose();
    return this;
  }

  // Kutu: merkez (x, y, z), boyut (w, h, d), y ekseni etrafında dönüş.
  // Çok sayıda kutu eklendiği için geometri nesnesi üretmeden doğrudan yazar.
  box(x, y, z, w, h, d, color, rotY = 0, parent) {
    _c.set(color);
    const cs = Math.cos(rotY);
    const sn = Math.sin(rotY);
    const e = parent ? parent.elements : null;
    for (let i = 0; i < 36; i++) {
      const ux = UNIT_BOX.pos[i * 3] * w;
      const uy = UNIT_BOX.pos[i * 3 + 1] * h;
      const uz = UNIT_BOX.pos[i * 3 + 2] * d;
      let vx = ux * cs + uz * sn + x;
      let vy = uy + y;
      let vz = -ux * sn + uz * cs + z;
      const mx = UNIT_BOX.nor[i * 3];
      const my = UNIT_BOX.nor[i * 3 + 1];
      const mz = UNIT_BOX.nor[i * 3 + 2];
      let qx = mx * cs + mz * sn;
      let qy = my;
      let qz = -mx * sn + mz * cs;
      if (e) {
        const tx = e[0] * vx + e[4] * vy + e[8] * vz + e[12];
        const ty = e[1] * vx + e[5] * vy + e[9] * vz + e[13];
        const tz = e[2] * vx + e[6] * vy + e[10] * vz + e[14];
        vx = tx;
        vy = ty;
        vz = tz;
        const rx = e[0] * qx + e[4] * qy + e[8] * qz;
        const ry = e[1] * qx + e[5] * qy + e[9] * qz;
        const rz = e[2] * qx + e[6] * qy + e[10] * qz;
        qx = rx;
        qy = ry;
        qz = rz;
      }
      this.pos.push(vx, vy, vz);
      this.nor.push(qx, qy, qz);
      this.col.push(_c.r, _c.g, _c.b);
      if (this.uv) this.uv.push(0, 0);
    }
    return this;
  }

  // Silindir / kesik koni: taban merkezi (x, y, z), yukarı doğru h.
  cyl(x, y, z, rTop, rBottom, h, color, segs = 8, parent) {
    const g = new THREE.CylinderGeometry(rTop, rBottom, h, segs);
    const m = new THREE.Matrix4().setPosition(x, y + h / 2, z);
    if (parent) m.premultiply(parent);
    this.add(g, m, color);
    g.dispose();
    return this;
  }

  // Tek üçgen/dörtgen eklemek için (düz normal hesaplanır).
  quad(a, b, c, d, color) {
    _c.set(color);
    const ab = new THREE.Vector3().subVectors(b, a);
    const ac = new THREE.Vector3().subVectors(c, a);
    const nn = ab.cross(ac).normalize();
    const pts = [a, b, c, a, c, d];
    for (const p of pts) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(nn.x, nn.y, nn.z);
      this.col.push(_c.r, _c.g, _c.b);
      if (this.uv) this.uv.push(0, 0);
    }
    return this;
  }

  get vertexCount() {
    return this.pos.length / 3;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// Kanvastan doku üretir (sRGB).
export function canvasTexture(width, height, draw, opts = {}) {
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = height;
  const ctx = cv.getContext('2d');
  draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = opts.wrapS || THREE.ClampToEdgeWrapping;
  tex.wrapT = opts.wrapT || THREE.ClampToEdgeWrapping;
  tex.anisotropy = opts.anisotropy || 4;
  if (opts.nearest) {
    tex.magFilter = THREE.NearestFilter;
  }
  tex.needsUpdate = true;
  return tex;
}

// Oyun genelinde kullanılan yazı tipi yığını (yalnızca sistem yazı tipleri).
export const FONT_STACK = '"Bahnschrift", "DIN Alternate", "Segoe UI", "Helvetica Neue", Arial, sans-serif';
