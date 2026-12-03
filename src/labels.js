// Rakiplerin üzerinde süzülen ad etiketleri (sıra numarası + ad). Yakındaki araçlarda görünür.
import * as THREE from 'three';
import { clamp } from './util.js';
import { FONT_STACK } from './geo.js';

const W = 256;
const H = 64;

function drawTag(ctx, place, name, color) {
  ctx.clearRect(0, 0, W, H);
  // Eğik koyu şerit
  ctx.fillStyle = 'rgba(11,19,38,0.82)';
  ctx.beginPath();
  ctx.moveTo(16, 6);
  ctx.lineTo(W - 4, 6);
  ctx.lineTo(W - 16, H - 6);
  ctx.lineTo(4, H - 6);
  ctx.closePath();
  ctx.fill();
  // Sıra kutusu
  ctx.fillStyle = '#fff3e0';
  ctx.beginPath();
  ctx.moveTo(16, 6);
  ctx.lineTo(66, 6);
  ctx.lineTo(54, H - 6);
  ctx.lineTo(4, H - 6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#0b1326';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `italic 800 34px ${FONT_STACK}`;
  ctx.fillText(String(place), 34, H / 2 + 2);
  // Renk çipi ve ad
  ctx.fillStyle = '#' + color.toString(16).padStart(6, '0');
  ctx.fillRect(72, 16, 9, H - 32);
  ctx.strokeStyle = 'rgba(255,243,224,0.55)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(72, 16, 9, H - 32);
  ctx.fillStyle = '#fff3e0';
  ctx.textAlign = 'left';
  ctx.font = `700 30px ${FONT_STACK}`;
  ctx.fillText(name, 92, H / 2 + 2, W - 112);
}

export class NameTags {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'nameTags';
    scene.add(this.group);
    this.tags = [];
  }

  // Yeni yarış için etiketleri baştan kurar.
  build(entries) {
    for (const t of this.tags) {
      this.group.remove(t.sprite);
      t.tex.dispose();
      t.sprite.material.dispose();
    }
    this.tags = [];
    for (const e of entries) {
      if (e.isPlayer) continue;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0 });
      const sprite = new THREE.Sprite(mat);
      sprite.renderOrder = 8;
      sprite.visible = false;
      this.group.add(sprite);
      this.tags.push({ entry: e, sprite, ctx, tex, place: -1 });
    }
  }

  // models: yarışçı dizinine göre araba modelleri; show: etiketler gösterilsin mi?
  update(models, camera, show) {
    for (const t of this.tags) {
      const sp = t.sprite;
      if (!show) {
        sp.visible = false;
        continue;
      }
      const p = models[t.entry.index].group.position;
      const dist = Math.hypot(p.x - camera.position.x, p.y - camera.position.y, p.z - camera.position.z);
      const alpha = clamp(1.5 - dist / 34, 0, 1) * clamp((dist - 5) / 4, 0, 1);
      if (alpha <= 0.02) {
        sp.visible = false;
        continue;
      }
      if (t.place !== t.entry.place) {
        t.place = t.entry.place;
        drawTag(t.ctx, t.place, t.entry.name, t.entry.color);
        t.tex.needsUpdate = true;
      }
      sp.visible = true;
      sp.material.opacity = alpha * 0.95;
      const k = clamp(dist / 13, 1, 3.4);
      sp.scale.set(2.5 * k, 0.625 * k, 1);
      sp.position.set(p.x, p.y + 1.75 + 0.22 * k, p.z);
    }
  }
}
