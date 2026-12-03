// Ses motoru: bütün sesler WebAudio ile anında sentezlenir (hiç ses dosyası yok).
// Motor, rakip motorları, lastik, zemin, rüzgâr, çarpışmalar, arayüz ve müzik.
import { clamp } from './util.js';

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI numarasından frekans

function tanhCurve(amount) {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.volume = 0.8;
    this.muted = false;
    this.musicOn = true;
    this.musicMode = 'off'; // off | menu | race | results
    this.rivalVoices = [];
    this.musicTimer = null;
    this.step = 0;
    this.nextStepTime = 0;
    this.lastThrottle = 0;
    this.popCooldown = 0;
    this.lastGear = 1;
  }

  // Kullanıcı etkileşiminden sonra çağrılmalı (tarayıcı kuralı). ctx verilirse o kullanılır (test için).
  init(ctx) {
    if (this.ready) {
      if (this.ctx.state === 'suspended' && this.ctx.resume) this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!ctx && !AC) return;
    this.ctx = ctx || new AC({ latencyHint: 'interactive' });
    const c = this.ctx;

    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.knee.value = 12;
    this.comp.ratio.value = 6;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.18;
    this.analyser = c.createAnalyser();
    this.analyser.fftSize = 2048;
    this.master.connect(this.comp);
    this.comp.connect(this.analyser);
    this.analyser.connect(c.destination);

    this.sfx = c.createGain();
    this.sfx.gain.value = 0;
    this.sfx.connect(this.master);
    this.ui = c.createGain();
    this.ui.gain.value = 0.55;
    this.ui.connect(this.master);
    this.music = c.createGain();
    this.music.gain.value = 0;
    this.music.connect(this.master);

    // Paylaşılan beyaz gürültü
    const len = c.sampleRate * 2;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647;
      d[i] = (seed / 2147483647) * 2 - 1;
    }

    this.engine = this.makeEngine(this.sfx, false);
    for (let k = 0; k < 3; k++) this.rivalVoices.push({ voice: this.makeEngine(this.sfx, true), car: null, gain: 0 });
    this.makeContinuous();
    this.makeMusicBus();
    this.ready = true;
    if (c.state === 'suspended' && c.resume) c.resume();
  }

  noiseSource() {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    s.start(0, Math.random() * 1.5);
    return s;
  }

  // Motor sesi: iki testere dişi + alt oktav kare dalga -> yumuşak kırpma -> alçak geçiren süzgeç.
  makeEngine(out, positional) {
    const c = this.ctx;
    const o1 = c.createOscillator();
    const o2 = c.createOscillator();
    const o3 = c.createOscillator();
    o1.type = 'sawtooth';
    o2.type = 'sawtooth';
    o3.type = 'square';
    const g1 = c.createGain();
    const g2 = c.createGain();
    const g3 = c.createGain();
    g1.gain.value = 0.5;
    g2.gain.value = 0.32;
    g3.gain.value = 0.42;
    const shaper = c.createWaveShaper();
    shaper.curve = tanhCurve(2.2);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    lp.Q.value = 1.1;
    const body = c.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 170;
    body.Q.value = 1.0;
    body.gain.value = 7;
    const rasp = c.createBiquadFilter();
    rasp.type = 'peaking';
    rasp.frequency.value = 950;
    rasp.Q.value = 1.4;
    rasp.gain.value = 5;
    const amp = c.createGain();
    amp.gain.value = 0;
    o1.connect(g1).connect(shaper);
    o2.connect(g2).connect(shaper);
    o3.connect(g3).connect(shaper);
    shaper.connect(lp).connect(body).connect(rasp).connect(amp);
    // Emiş/egzoz hışırtısı
    const ns = this.noiseSource();
    const nbp = c.createBiquadFilter();
    nbp.type = 'bandpass';
    nbp.frequency.value = 900;
    nbp.Q.value = 0.9;
    const ng = c.createGain();
    ng.gain.value = 0;
    ns.connect(nbp).connect(ng).connect(amp);
    let pan = null;
    if (positional && c.createStereoPanner) {
      pan = c.createStereoPanner();
      amp.connect(pan).connect(out);
    } else {
      amp.connect(out);
    }
    o1.start();
    o2.start();
    o3.start();
    const T = 0.035;
    return {
      // f0: ateşleme frekansı (Hz); load: 0..1 gaz; rf: devir oranı 0..1; gain; panV: -1..1
      set: (f0, load, rf, gain, panV) => {
        const t = c.currentTime;
        o1.frequency.setTargetAtTime(f0, t, T);
        o2.frequency.setTargetAtTime(f0 * 1.007 + 0.6, t, T);
        o3.frequency.setTargetAtTime(f0 * 0.5, t, T);
        lp.frequency.setTargetAtTime(320 + rf * 2300 + load * 1500, t, T);
        nbp.frequency.setTargetAtTime(500 + rf * 2600, t, T);
        ng.gain.setTargetAtTime(0.05 + load * rf * 0.3, t, T);
        amp.gain.setTargetAtTime(gain, t, 0.05);
        if (pan) pan.pan.setTargetAtTime(clamp(panV, -1, 1), t, 0.06);
      },
    };
  }

  // Sürekli sesler: lastik çığlığı, zemin hışırtısı, çakıl, kerb, rüzgâr, bariyer sürtünmesi.
  makeContinuous() {
    const c = this.ctx;
    const band = (type, f, q) => {
      const b = c.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };
    const gain0 = () => {
      const g = c.createGain();
      g.gain.value = 0;
      return g;
    };
    // Lastik çığlığı: iki rezonanslı bant
    this.squealA = band('bandpass', 980, 9);
    this.squealB = band('bandpass', 1480, 7);
    this.squealG = gain0();
    const n1 = this.noiseSource();
    n1.connect(this.squealA).connect(this.squealG);
    n1.connect(this.squealB).connect(this.squealG);
    this.squealG.connect(this.sfx);
    // Çim / toprak
    this.dirtF = band('lowpass', 420, 0.6);
    this.dirtG = gain0();
    this.noiseSource().connect(this.dirtF).connect(this.dirtG).connect(this.sfx);
    // Çakıl
    this.gravelF = band('bandpass', 2600, 0.7);
    this.gravelG = gain0();
    this.noiseSource().connect(this.gravelF).connect(this.gravelG).connect(this.sfx);
    // Rüzgâr
    this.windF = band('bandpass', 700, 0.45);
    this.windG = gain0();
    this.noiseSource().connect(this.windF).connect(this.windG).connect(this.sfx);
    // Bariyer sürtünmesi
    this.scrapeF = band('bandpass', 2100, 2.2);
    this.scrapeG = gain0();
    this.noiseSource().connect(this.scrapeF).connect(this.scrapeG).connect(this.sfx);
    // Kerb: alçak ton, şerit geçiş sıklığıyla kesilir
    const co = c.createOscillator();
    co.type = 'triangle';
    co.frequency.value = 68;
    const cn = band('lowpass', 260, 0.7);
    this.noiseSource().connect(cn);
    const vca = c.createGain();
    vca.gain.value = 0.5;
    this.curbLfo = c.createOscillator();
    this.curbLfo.type = 'square';
    this.curbLfo.frequency.value = 12;
    const depth = c.createGain();
    depth.gain.value = 0.5;
    this.curbLfo.connect(depth).connect(vca.gain);
    this.curbG = gain0();
    co.connect(vca);
    cn.connect(vca);
    vca.connect(this.curbG).connect(this.sfx);
    co.start();
    this.curbLfo.start();
  }

  setVolume(v) {
    this.volume = clamp(v, 0, 1);
    this.applyMaster();
  }

  setMuted(m) {
    this.muted = m;
    this.applyMaster();
  }

  applyMaster() {
    if (!this.ready) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
  }

  // Yarış sesi açık/kapalı (menüde motor duyulmasın).
  setRaceAudio(on) {
    if (!this.ready) return;
    this.sfx.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, on ? 0.15 : 0.08);
  }

  // Her karede çağrılır. p: oyuncu aracı; rivals: [{car, dist, pan, closing}] en yakından uzağa.
  update(dt, p, rivals, paused) {
    if (!this.ready) return;
    const c = this.ctx;
    const t = c.currentTime;
    const T = 0.05;
    if (paused || !p) {
      this.engine.set(40, 0, 0, 0, 0);
      for (const g of [this.squealG, this.dirtG, this.gravelG, this.windG, this.scrapeG, this.curbG]) g.gain.setTargetAtTime(0, t, T);
      for (const v of this.rivalVoices) v.voice.set(60, 0, 0, 0, 0);
      return;
    }
    const rf = clamp((p.rpm - 1100) / (7600 - 1100), 0, 1);
    const load = p.frozen ? clamp(p.throttle, 0, 1) : Math.max(0, p.throttle);
    const f0 = p.rpm / 30;
    const nitroGain = p.nitro > 0 ? 0.28 : 0;
    this.engine.set(f0, load, rf, 0.032 + 0.045 * rf + 0.055 * load + nitroGain, 0);

    // Vites değişimi ve gaz kesince egzoz patlaması
    this.popCooldown -= dt;
    if (p.gear !== this.lastGear) {
      if (p.gear > this.lastGear && this.lastGear >= 1) this.shiftSound();
      this.lastGear = p.gear;
    }
    if (this.lastThrottle > 0.6 && load < 0.1 && rf > 0.55 && this.popCooldown <= 0) {
      this.pop(0.5 + rf * 0.5);
      this.popCooldown = 0.5;
    }
    this.lastThrottle = load;

    const sp = p.speed;
    const onRoad = 1 - clamp(p.grassFrac + p.gravelFrac, 0, 1);
    const slip = clamp((p.slip - 2.0) / 5.5, 0, 1) * onRoad * clamp(sp / 12, 0, 1);
    const lock = p.handbrake && sp > 5 ? 0.6 * onRoad : 0;
    const sq = Math.max(slip, lock);
    this.squealG.gain.setTargetAtTime(sq * 0.11, t, 0.04);
    this.squealA.frequency.setTargetAtTime(860 + sp * 5 + sq * 160, t, 0.08);
    this.squealB.frequency.setTargetAtTime(1320 + sp * 7 + sq * 220, t, 0.08);
    const rough = clamp(sp / 28, 0, 1);
    this.dirtG.gain.setTargetAtTime((p.grassFrac * 0.36 + p.gravelFrac * 0.3) * rough, t, T);
    this.gravelG.gain.setTargetAtTime(p.gravelFrac * 0.26 * rough, t, T);
    const sr = clamp(sp / 62, 0, 1.1);
    this.windG.gain.setTargetAtTime(sr * sr * 0.13 + p.draft * 0.08 * sr, t, 0.1);
    this.windF.frequency.setTargetAtTime(500 + sp * 14 - p.draft * 180, t, 0.1);
    this.scrapeG.gain.setTargetAtTime(p.wallScrape * 0.3, t, 0.03);
    this.curbG.gain.setTargetAtTime(p.curbFrac > 0 ? clamp(p.curbFrac * 1.6, 0, 1) * 0.42 * clamp(sp / 15, 0, 1) : 0, t, 0.03);
    this.curbLfo.frequency.setTargetAtTime(clamp(sp / 2.0, 3, 34), t, 0.05);

    // Rakip motorları: en yakın üç araç
    for (const v of this.rivalVoices) {
      if (v.car && !rivals.some((r) => r.car === v.car)) v.car = null;
    }
    for (const r of rivals) {
      if (this.rivalVoices.some((v) => v.car === r.car)) continue;
      const free = this.rivalVoices.find((v) => !v.car);
      if (free) free.car = r.car;
    }
    for (const v of this.rivalVoices) {
      const r = v.car ? rivals.find((x) => x.car === v.car) : null;
      if (!r) {
        v.voice.set(60, 0, 0, 0, 0);
        continue;
      }
      const k = clamp(1 - r.dist / 75, 0, 1);
      const rrf = clamp((r.car.rpm - 1100) / 6500, 0, 1);
      const dop = clamp(1 + r.closing / 340, 0.85, 1.18);
      v.voice.set((r.car.rpm / 30) * dop * 1.06, Math.max(0, r.car.throttle), rrf, k * k * (0.025 + 0.06 * rrf), r.pan);
    }
  }

  // ---------------------------------------------------------------- tek seferlik sesler
  env(g, t, a, peak, d) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  tone(out, type, f, t, a, peak, d, f2) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + a + d);
    const g = c.createGain();
    this.env(g, t, a, peak, d);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + a + d + 0.05);
  }

  burst(out, t, type, f, q, a, peak, d) {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const b = c.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    const g = c.createGain();
    this.env(g, t, a, peak, d);
    s.connect(b).connect(g).connect(out);
    s.start(t, Math.random() * 1.5);
    s.stop(t + a + d + 0.05);
  }

  shiftSound() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.burst(this.sfx, t, 'bandpass', 1900, 1.2, 0.004, 0.09, 0.07);
    this.tone(this.sfx, 'square', 150, t, 0.003, 0.05, 0.05, 90);
  }

  pop(strength) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const n = 1 + Math.floor(Math.random() * 2.4);
    for (let k = 0; k < n; k++) {
      this.burst(this.sfx, t + k * (0.07 + Math.random() * 0.05), 'lowpass', 900, 0.8, 0.002, 0.22 * strength, 0.07);
    }
  }

  // Çarpma: güçlü vuruş + ezilme. strength: m/s. Hafif distorsiyon (çarpma "kızgınışınca").
  impact(strength, metal) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const s = clamp(strength / 14, 0.12, 1);
    const dist = this.ctx.createWaveShaper();
    dist.curve = tanhCurve(2.6);
    const ig = this.ctx.createGain();
    ig.gain.value = 1;
    this.sfx.connect(dist);
    dist.connect(ig);
    ig.connect(this.master);
    this.tone(dist, 'sine', 120, t, 0.003, 0.55 * s, 0.22, 42);
    this.burst(dist, t, 'lowpass', 900, 0.7, 0.002, 0.5 * s, 0.16);
    if (metal || s > 0.45) {
      this.burst(dist, t, 'bandpass', 2300, 1.4, 0.002, 0.3 * s, 0.24);
      for (const f of [523, 811, 1240]) this.tone(dist, 'triangle', f * (0.95 + Math.random() * 0.1), t, 0.002, 0.06 * s, 0.14);
    }
  }

  uiNav() {
    if (!this.ready) return;
    this.tone(this.ui, 'triangle', 720, this.ctx.currentTime, 0.003, 0.12, 0.05);
  }

  uiChange() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.tone(this.ui, 'triangle', 880, t, 0.003, 0.14, 0.06);
  }

  uiSelect() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.tone(this.ui, 'triangle', 660, t, 0.003, 0.2, 0.08);
    this.tone(this.ui, 'triangle', 990, t + 0.07, 0.003, 0.2, 0.14);
  }

  // Geri sayım: go=false kısa bip, go=true uzun yüksek bip.
  beep(go) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    if (go) {
      this.tone(this.ui, 'square', 880, t, 0.005, 0.22, 0.75);
      this.tone(this.ui, 'triangle', 1320, t, 0.005, 0.2, 0.75);
      this.tone(this.ui, 'sine', 440, t, 0.005, 0.25, 0.75);
    } else {
      this.tone(this.ui, 'square', 440, t, 0.005, 0.2, 0.2);
      this.tone(this.ui, 'triangle', 660, t, 0.005, 0.12, 0.2);
    }
  }

  // Tur tamamlandı; best: en iyi tur mu?
  lapChime(best) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const notes = best ? [76, 81, 88] : [76, 81];
    notes.forEach((n, i) => {
      this.tone(this.ui, 'triangle', NOTE(n), t + i * 0.11, 0.004, 0.2, 0.35);
      this.tone(this.ui, 'sine', NOTE(n + 12), t + i * 0.11, 0.004, 0.07, 0.3);
    });
  }

  finalLap() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    for (let k = 0; k < 2; k++) {
      this.tone(this.ui, 'triangle', NOTE(84), t + k * 0.22, 0.004, 0.24, 0.2);
      this.tone(this.ui, 'triangle', NOTE(79), t + k * 0.22, 0.004, 0.16, 0.2);
    }
  }

  // Yarış bitti. win: birinci mi?
  fanfare(win) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const seq = win ? [72, 76, 79, 84, 79, 84, 88] : [72, 76, 79, 76, 79];
    const dur = win ? 0.13 : 0.15;
    seq.forEach((n, i) => {
      const last = i === seq.length - 1;
      this.tone(this.ui, 'triangle', NOTE(n), t + i * dur, 0.006, 0.24, last ? 1.0 : 0.22);
      this.tone(this.ui, 'square', NOTE(n - 12), t + i * dur, 0.006, 0.06, last ? 0.9 : 0.2);
    });
    if (win) {
      const end = t + seq.length * dur;
      for (const n of [60, 64, 67, 72]) this.tone(this.ui, 'sawtooth', NOTE(n), end - dur, 0.02, 0.05, 1.3);
    }
  }

  whoosh() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.burst(this.sfx, t, 'bandpass', 700, 0.8, 0.12, 0.14, 0.35);
  }

  // ---------------------------------------------------------------- müzik
  makeMusicBus() {
    const c = this.ctx;
    this.mDry = c.createGain();
    this.mDry.gain.value = 1;
    this.mDry.connect(this.music);
    // Basit yankı
    const delay = c.createDelay(1);
    delay.delayTime.value = 0.375;
    const fb = c.createGain();
    fb.gain.value = 0.32;
    const wet = c.createGain();
    wet.gain.value = 0.3;
    const damp = c.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 2600;
    this.mSend = c.createGain();
    this.mSend.gain.value = 1;
    this.mSend.connect(delay);
    delay.connect(damp).connect(fb).connect(delay);
    damp.connect(wet).connect(this.music);
  }

  setMusic(on) {
    this.musicOn = on;
    this.applyMusic();
  }

  // mode: 'off' | 'menu' | 'race' | 'results'
  setMusicMode(mode) {
    this.musicMode = mode;
    this.applyMusic();
  }

  applyMusic() {
    if (!this.ready) return;
    const c = this.ctx;
    const active = this.musicOn && this.musicMode !== 'off';
    const level = !active ? 0 : this.musicMode === 'race' ? 0.42 : this.musicMode === 'results' ? 0.62 : 0.78;
    this.music.gain.setTargetAtTime(level, c.currentTime, 0.4);
    if (active && !this.musicTimer) {
      this.step = 0;
      this.nextStepTime = c.currentTime + 0.08;
      this.musicTimer = setInterval(() => this.schedule(), 30);
    } else if (!active && this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  schedule() {
    const c = this.ctx;
    if (c.state !== 'running') return;
    const stepDur = 60 / 116 / 4; // 16'lık nota
    if (this.nextStepTime < c.currentTime - 0.3) this.nextStepTime = c.currentTime + 0.05;
    while (this.nextStepTime < c.currentTime + 0.14) {
      this.playStep(this.step, this.nextStepTime, stepDur);
      this.step = (this.step + 1) % 128;
      this.nextStepTime += stepDur;
    }
  }

  playStep(step, t, sd) {
    // 8 ölçülük döngü: Am Am F F C C G Em
    const CH = [
      [57, 60, 64],
      [57, 60, 64],
      [53, 57, 60],
      [53, 57, 60],
      [48, 52, 55],
      [48, 52, 55],
      [55, 59, 62],
      [52, 55, 59],
    ];
    // Ezgi (8'lik notalar; 0 = sus, -1 = uzat)
    const MEL = [
      [76, 0, 74, 76, -1, 0, 69, 0],
      [72, -1, 71, 69, -1, -1, 0, 0],
      [69, 0, 72, 77, -1, 0, 76, 0],
      [74, -1, 72, 69, -1, -1, 0, 0],
      [67, 0, 72, 76, -1, 0, 74, 0],
      [76, -1, 79, 76, -1, -1, 0, 0],
      [74, 0, 71, 74, -1, 0, 79, 0],
      [76, -1, 74, 71, -1, -1, 0, 0],
    ];
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const ch = CH[bar];
    const mode = this.musicMode;
    const race = mode === 'race';
    const out = this.mDry;

    // Bas: 8'lik vuruşlar
    if (s % 2 === 0) {
      const root = ch[0] - 24 + (s === 14 ? 7 : 0);
      this.pluck(out, 'sawtooth', NOTE(root), t, race ? 0.3 : 0.22, sd * 1.7, 420 + (race ? 500 : 200));
    }
    // Arpej: 16'lıklar
    const arpN = [0, 1, 2, 1, 0, 2, 1, 2];
    if (mode !== 'results' || s % 2 === 0) {
      const n = ch[arpN[s % 8]] + 12 + (s % 8 === 5 ? 12 : 0);
      this.pluck(this.mSend, 'square', NOTE(n), t, 0.055, sd * 0.9, 1900);
      this.pluck(out, 'square', NOTE(n), t, 0.05, sd * 0.9, 1900);
    }
    // Yastık akoru: ölçü başında
    if (s === 0) {
      for (const n of ch) this.pad(out, NOTE(n + 12), t, sd * 16, 0.035);
    }
    // Ezgi: menüde ve sonuç ekranında; yarışta ikinci turda
    if (s % 2 === 0 && (!race || bar >= 4)) {
      const m = MEL[bar][s / 2];
      if (m > 0) {
        let len = 1;
        for (let k = s / 2 + 1; k < 8 && MEL[bar][k] === -1; k++) len++;
        this.lead(this.mSend, NOTE(m), t, sd * 2 * len, race ? 0.07 : 0.1);
        this.lead(out, NOTE(m), t, sd * 2 * len, race ? 0.07 : 0.1);
      }
    }
    // Davul
    if (race || mode === 'menu') {
      const full = race;
      if (s % 4 === 0 && (full || s % 8 === 0)) this.kick(t, full ? 0.5 : 0.3);
      if (full && (s === 4 || s === 12)) this.snare(t);
      if (s % 2 === 0) this.hat(t, s % 4 === 2 ? 0.07 : 0.035);
      if (full && s % 2 === 1 && bar % 2 === 1) this.hat(t, 0.02);
    }
  }

  pluck(out, type, f, t, peak, dur, cutoff) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2;
    lp.frequency.setValueAtTime(cutoff * 2.2, t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(120, cutoff * 0.4), t + dur);
    const g = c.createGain();
    this.env(g, t, 0.004, peak, dur);
    o.connect(lp).connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  pad(out, f, t, dur, peak) {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + dur * 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + dur * 1.05);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1500;
    for (const det of [-6, 5]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = det;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur * 1.1);
    }
    lp.connect(g).connect(out);
  }

  lead(out, f, t, dur, peak) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const vib = c.createOscillator();
    vib.frequency.value = 5.5;
    const vg = c.createGain();
    vg.gain.value = f * 0.006;
    vib.connect(vg).connect(o.frequency);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.02);
    g.gain.setValueAtTime(peak, t + Math.max(0.03, dur - 0.06));
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.08);
    o.connect(g).connect(out);
    o.start(t);
    vib.start(t);
    o.stop(t + dur + 0.12);
    vib.stop(t + dur + 0.12);
  }

  kick(t, peak) {
    this.tone(this.mDry, 'sine', 140, t, 0.002, peak, 0.2, 44);
  }

  snare(t) {
    this.burst(this.mDry, t, 'bandpass', 1900, 0.9, 0.002, 0.2, 0.13);
    this.tone(this.mDry, 'triangle', 210, t, 0.002, 0.12, 0.08, 150);
  }

  hat(t, peak) {
    this.burst(this.mDry, t, 'highpass', 7500, 0.6, 0.001, peak, 0.04);
  }

  // Test/tanı: çıkışın anlık RMS ve tepe düzeyi.
  level() {
    if (!this.ready) return { rms: 0, peak: 0, state: 'yok' };
    const buf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < buf.length; i++) {
      sum += buf[i] * buf[i];
      peak = Math.max(peak, Math.abs(buf[i]));
    }
    return { rms: Math.sqrt(sum / buf.length), peak, state: this.ctx.state };
  }
}
