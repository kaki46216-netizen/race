// Klavye girdisi. Tuşlar fiziksel konumlarına göre (event.code) okunur; böylece
// Türkçe Q ve F klavyelerde de WASD aynı yerde kalır.

const BINDINGS = {
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  handbrake: ['Space'],
  nitro: ['ShiftLeft', 'ShiftRight'],
};

// Oyun sırasında tarayıcının kendi davranışı (kaydırma vb.) engellenecek tuşlar
const PREVENT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

export class Input {
  constructor(target = window) {
    this.down = new Set();
    this.listeners = [];
    this.enabled = true;
    target.addEventListener('keydown', (e) => {
      // İnput alanlarında oynama yok: harf/rakam girişi normal çalışsın
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (PREVENT.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code);
      for (const fn of this.listeners) fn(e.code, e);
    });
    target.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
    });
    // Pencere odağı kaybedince basılı tuşlar takılı kalmasın
    window.addEventListener('blur', () => this.down.clear());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.down.clear();
    });
  }

  // Tek seferlik tuş basışları için dinleyici ekler: fn(code, event)
  onPress(fn) {
    this.listeners.push(fn);
  }

  is(action) {
    const codes = BINDINGS[action];
    for (let i = 0; i < codes.length; i++) if (this.down.has(codes[i])) return true;
    return false;
  }

  // Sürüş tuşlarının anlık durumu
  state() {
    return {
      up: this.is('up'),
      down: this.is('down'),
      left: this.is('left'),
      right: this.is('right'),
      handbrake: this.is('handbrake'),
      nitro: this.is('nitro'),
    };
  }
}

// Tuş durumunu araç kumandalarına çevirir (saf işlev; simülasyon testlerinde de kullanılır).
// Aşağı tuşu: ileri giderken fren, dururken/geri giderken geri vites.
export function applyDriveKeys(car, keys) {
  let thr = 0;
  let brk = 0;
  if (keys.up && keys.down) {
    brk = 1;
  } else if (keys.up) {
    if (car.vf < -1) brk = 1;
    else thr = 1;
  } else if (keys.down) {
    if (car.vf > 1.5) brk = 1;
    else thr = -1;
  }
  car.throttle = thr;
  car.brake = brk;
  car.steerInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
  car.handbrake = !!keys.handbrake;
  car.nitro = !!keys.nitro;
}
