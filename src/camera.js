// Kamera: arkadan takip (üçüncü şahıs), kaput kamerası, açılış süzülmesi ve yörünge.
import * as THREE from 'three';
import { clamp, lerp, damp, dampAngle, wrapAngle } from './util.js';

export const CAMERA_MODES = [
  { name: 'Yakın takip', dist: 6.3, height: 2.3, look: 1.0 },
  { name: 'Uzak takip', dist: 9.4, height: 3.5, look: 1.1 },
  { name: 'Kaput', hood: true },
];

const _look = new THREE.Vector3();
const _up = new THREE.Vector3();

function easeInOut(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class CameraRig {
  constructor(camera, ground) {
    this.camera = camera;
    this.ground = ground;
    this.mode = 0;
    this.yaw = 0;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.fov = 60;
    this.roll = 0;
    this.shake = 0; // çarpışma sarsıntısı (hızla söner)
    this.rumble = 0; // sürekli titreşim (kerb, çim)
    this.time = 0;
    this.introT = 0;
    this.introDur = 0;
    this.snapNext = true;
    this.kind = ''; // son güncellemenin türü: chase | intro | orbit
    this.orbit = new THREE.Vector3(); // yörünge kamerasının araca göre konumu
  }

  nextMode() {
    this.mode = (this.mode + 1) % CAMERA_MODES.length;
    return CAMERA_MODES[this.mode].name;
  }

  addShake(a) {
    this.shake = Math.min(1, this.shake + a);
  }

  // Bir sonraki güncellemede yumuşatma olmadan hedefe otur.
  snap() {
    this.snapNext = true;
  }

  apply(dt, speedFrac) {
    const cam = this.camera;
    this.time += dt;
    // Zemin altına girme
    const gh = this.ground.height(this.pos.x, this.pos.z) + 0.7;
    if (this.pos.y < gh) this.pos.y = gh;
    const amp = this.shake * 0.35 + this.rumble * 0.035 + speedFrac * speedFrac * speedFrac * 0.018;
    const t = this.time;
    const ox = (Math.sin(t * 61.3) + Math.sin(t * 37.7 + 1.3)) * 0.5 * amp;
    const oy = (Math.sin(t * 53.1 + 0.7) + Math.sin(t * 29.9 + 2.1)) * 0.5 * amp;
    cam.position.set(this.pos.x + ox, this.pos.y + oy, this.pos.z);
    _up.set(Math.sin(this.roll) * Math.cos(this.yaw), Math.cos(this.roll), -Math.sin(this.roll) * Math.sin(this.yaw));
    cam.up.copy(_up);
    _look.copy(this.look);
    _look.y += oy * 0.6;
    cam.lookAt(_look);
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    this.shake = Math.max(0, this.shake - dt * 2.6);
    this.snapNext = false;
  }

  // pose: { x, y, z, yaw, vx, vz, vf, speed, latAcc, draft, slope }
  updateChase(dt, pose) {
    this.kind = 'chase';
    const M = CAMERA_MODES[this.mode];
    const sp = clamp(pose.speed / 62, 0, 1.15);
    const snap = this.snapNext;
    let targetYaw = pose.yaw;
    if (pose.vf > 4) {
      // Kayarken kamera hız yönüne doğru kalsın: araç açılı görünür
      const velYaw = Math.atan2(pose.vx, pose.vz);
      targetYaw = pose.yaw + clamp(wrapAngle(velYaw - pose.yaw), -0.7, 0.7) * 0.55;
    }
    const fx = Math.sin(pose.yaw);
    const fz = Math.cos(pose.yaw);
    if (M.hood) {
      this.yaw = pose.yaw;
      const pitch = pose.slope; // yol eğimi (ileri yönde yükselme oranı)
      // Ön camın hemen önünde, kaputun üstünde
      this.pos.set(pose.x + fx * 0.98, pose.y + 1.12 + pitch * 0.98, pose.z + fz * 0.98);
      this.look.set(pose.x + fx * 30, pose.y + 0.95 + pitch * 30, pose.z + fz * 30);
      this.roll = damp(this.roll, clamp(-pose.latAcc * 0.0016, -0.04, 0.04), 6, dt);
      this.fov = damp(this.fov, 68 + 14 * sp * sp + 4 * pose.draft, snap ? 1000 : 4, dt);
    } else {
      this.yaw = snap ? targetYaw : dampAngle(this.yaw, targetYaw, 6.2, dt);
      const dist = M.dist * (1 + 0.1 * sp);
      const h = M.height * (1 - 0.1 * sp);
      const tx = pose.x - Math.sin(this.yaw) * dist;
      const tz = pose.z - Math.cos(this.yaw) * dist;
      const ty = pose.y + h;
      this.pos.x = tx;
      this.pos.z = tz;
      this.pos.y = snap ? ty : damp(this.pos.y, ty, 9, dt);
      const la = 2.2 + sp * 4.5;
      const lx = pose.x + fx * la;
      const ly = pose.y + M.look;
      const lz = pose.z + fz * la;
      if (snap) this.look.set(lx, ly, lz);
      else {
        this.look.x = damp(this.look.x, lx, 16, dt);
        this.look.y = damp(this.look.y, ly, 12, dt);
        this.look.z = damp(this.look.z, lz, 16, dt);
      }
      // Viraja doğru hafifçe yat
      this.roll = damp(this.roll, clamp(pose.latAcc * 0.0011, -0.03, 0.03), 5, dt);
      this.fov = damp(this.fov, 58 + 17 * sp * sp + 5 * pose.draft, snap ? 1000 : 3.5, dt);
    }
    this.apply(dt, sp);
  }

  startIntro(duration) {
    this.introT = 0;
    this.introDur = duration;
    this.snapNext = true;
  }

  // Açılış süzülmesi: önden başlayıp aracın arkasına yerleşir. Bittiğinde true döner.
  updateIntro(dt, pose) {
    const M = CAMERA_MODES[this.mode].hood ? CAMERA_MODES[0] : CAMERA_MODES[this.mode];
    this.kind = 'intro';
    this.introT += dt;
    const t = clamp(this.introT / this.introDur, 0, 1);
    const e = easeInOut(t);
    const ang = pose.yaw + Math.PI + (1 - e) * 2.75;
    const dist = lerp(17, M.dist, e);
    const h = lerp(5.2, M.height, e);
    this.pos.set(pose.x + Math.sin(ang) * dist, pose.y + h, pose.z + Math.cos(ang) * dist);
    const la = 2.2 * e;
    this.look.set(pose.x + Math.sin(pose.yaw) * la, pose.y + lerp(0.6, M.look, e), pose.z + Math.cos(pose.yaw) * la);
    this.yaw = pose.yaw;
    this.roll = 0;
    this.fov = lerp(42, 58, e);
    this.apply(dt, 0);
    return t >= 1;
  }

  // Aracın çevresinde yörünge (menü ve yarış sonu).
  // shift: aracı kadrajda sağa kaydırmak için bakış noktasının sola ötelenmesi (m).
  updateOrbit(dt, pose, angle, radius, height, fov = 46, shift = 0) {
    // Kamera araca göre bir konumda tutulur (araç hızlı giderken de kadrajdan çıkmaz);
    // yumuşatılan şey bu göreli konumdur.
    const ox = Math.sin(angle) * radius;
    const oz = Math.cos(angle) * radius;
    if (this.snapNext) {
      this.orbit.set(ox, height, oz);
    } else if (this.kind !== 'orbit') {
      // Önceki kameradan yumuşak geçiş: araca göre bulunduğumuz yerden başla
      this.orbit.set(this.pos.x - pose.x, this.pos.y - pose.y, this.pos.z - pose.z);
    }
    this.kind = 'orbit';
    const k = 1 - Math.exp(-2.4 * dt);
    this.orbit.x += (ox - this.orbit.x) * k;
    this.orbit.y += (height - this.orbit.y) * k;
    this.orbit.z += (oz - this.orbit.z) * k;
    this.pos.set(pose.x + this.orbit.x, pose.y + this.orbit.y, pose.z + this.orbit.z);
    this.yaw = Math.atan2(pose.x - this.pos.x, pose.z - this.pos.z);
    // Kameranın solu = (cos yaw, -sin yaw)
    this.look.set(pose.x + Math.cos(this.yaw) * shift, pose.y + 0.75, pose.z - Math.sin(this.yaw) * shift);
    this.roll = 0;
    this.fov = this.snapNext ? fov : damp(this.fov, fov, 3, dt);
    this.apply(dt, 0);
  }
}
