// Yarış kuralları (saf matematik; Three.js'e bağlı değil):
// grid, start, tur sayımı, sıralama, zaman farkları, bitiş.
import { clamp, smoothstep, makeRng } from './util.js';
import { Car, stepCar, collideCars, updateDraft } from './physics.js';
import { AIDriver } from './ai.js';

// Rakipler: adlarını rüzgârlardan alır.
export const RIVALS = [
  { name: 'Poyraz', number: 7, color: 0x1f6fe0, trim: 0xf2f4f8 },
  { name: 'Lodos', number: 21, color: 0xe2382f, trim: 0x1a1a1e },
  { name: 'Karayel', number: 4, color: 0x23262d, trim: 0xf2c230 },
  { name: 'Meltem', number: 33, color: 0x19b3a6, trim: 0xf2f4f8 },
  { name: 'İmbat', number: 12, color: 0xf2f4f8, trim: 0xe2382f },
  { name: 'Bora', number: 58, color: 0x7a3fd1, trim: 0xf2c230 },
  { name: 'Samyeli', number: 9, color: 0x2fa84a, trim: 0x1a1a1e },
];

export const PLAYER_COLORS = [
  { name: 'Gün Batımı', color: 0xff7a1a, trim: 0x1a1a1e },
  { name: 'Nar', color: 0xc8102e, trim: 0xf2f4f8 },
  { name: 'Limon', color: 0xf4d21f, trim: 0x1a1a1e },
  { name: 'Çam', color: 0x1f8f4e, trim: 0xf2f4f8 },
  { name: 'Ege', color: 0x1c9bd8, trim: 0xf2f4f8 },
  { name: 'Lacivert', color: 0x1b2a6b, trim: 0xf2c230 },
  { name: 'Mor Salkım', color: 0x8b3fd9, trim: 0xf2f4f8 },
  { name: 'İnci', color: 0xeef0f3, trim: 0xff7a1a },
  { name: 'Kömür', color: 0x26282e, trim: 0xff7a1a },
];

// Zorluk: skillTop/skillLow rakiplerin viraj becerisi aralığı; power motor gücü;
// bandAhead/bandBehind oyuncunun çok önünde/arkasında kalanların tempo çarpanı.
export const DIFFICULTIES = {
  kolay: { label: 'Kolay', skillTop: 0.64, skillLow: 0.58, power: 0.84, bandAhead: 0.92, bandBehind: 1.0 },
  orta: { label: 'Orta', skillTop: 0.73, skillLow: 0.66, power: 0.87, bandAhead: 0.94, bandBehind: 1.01 },
  zor: { label: 'Zor', skillTop: 0.83, skillLow: 0.76, power: 0.93, bandAhead: 0.96, bandBehind: 1.02 },
  usta: { label: 'Usta', skillTop: 0.92, skillLow: 0.86, power: 0.97, bandAhead: 0.98, bandBehind: 1.02 },
};

const CHECKPOINT = 25; // zaman farkı ölçüm aralığı (m)
const GRID_FIRST = 9; // pole konumunun çizgiye uzaklığı (m)
const GRID_ROW = 7; // grid sıraları arası (m)
const GRID_SIDE = 2.8; // grid yan açıklığı (m)

export class Race {
  // opts: { laps, difficulty: 'kolay'|'orta'|'zor', playerColor: {color, trim, rim?, badge?}, seed }
  constructor(track, opts) {
    this.track = track;
    this.laps = opts.laps;
    this.difficultyKey = opts.difficulty;
    this.diff = DIFFICULTIES[opts.difficulty] || DIFFICULTIES.orta;
    this.phase = 'grid'; // grid → racing → over
    this.time = 0; // start ışığından beri geçen süre
    this.events = []; // her adımda dolar; okuyan boşaltır
    this.entries = [];
    this.cars = [];
    this.order = []; // sıralamaya göre entries
    this.player = null;
    this.remotePlayer = null;
    this.playerFinishedAt = -1;
    this.bandTimer = 0;
    const rng = makeRng(opts.seed || 12345);
    this.rng = rng;

    const L = track.length;
    const nRivals = RIVALS.length;
    const multiplayer = opts.multiplayer || null;
    const playerSlot = multiplayer ? 6 + multiplayer.seat : nRivals;
    const remoteSlot = multiplayer ? 6 + (1 - multiplayer.seat) : -1;
    // Rakip becerileri: en hızlısı en önde başlar
    const skills = [];
    for (let k = 0; k < nRivals; k++) {
      const t = nRivals > 1 ? k / (nRivals - 1) : 0;
      const base = this.diff.skillTop + (this.diff.skillLow - this.diff.skillTop) * t;
      skills.push(base + rng.range(-0.006, 0.006));
    }
    const rivalOrder = RIVALS.map((r, i) => i);
    // Rakiplerin kimin hızlı olacağı her yarışta değişsin
    for (let i = rivalOrder.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = rivalOrder[i];
      rivalOrder[i] = rivalOrder[j];
      rivalOrder[j] = t;
    }

    for (let slot = 0; slot < nRivals + 1; slot++) {
      const car = new Car(slot);
      const s = L - GRID_FIRST - slot * GRID_ROW;
      const d = slot % 2 === 0 ? GRID_SIDE : -GRID_SIDE;
      car.place(track, s, d, 0);
      car.frozen = true;
      const isPlayer = slot === playerSlot;
      const isRemotePlayer = slot === remoteSlot;
      let info;
      let ai = null;
      if (isPlayer) {
        info = { name: 'Sen', number: 1, color: opts.playerColor.color, trim: opts.playerColor.trim, rim: opts.playerColor.rim, badge: opts.playerColor.badge };
      } else if (isRemotePlayer) {
        info = {
          name: multiplayer.opponent.name,
          number: 99,
          color: multiplayer.opponent.color,
          trim: multiplayer.opponent.trim,
          rim: multiplayer.opponent.rim,
          badge: multiplayer.opponent.badge,
        };
      } else {
        info = RIVALS[rivalOrder[slot % nRivals]];
        car.power = this.diff.power * (1 + rng.range(-0.012, 0.012));
        car.steerQuick = 2.4;
        ai = new AIDriver(car, track, {
          skill: skills[slot],
          lineUse: rng.range(0.82, 1.0),
          bias: rng.range(-0.5, 0.5),
          reaction: rng.range(0.12, 0.42),
          phase: rng.range(0, 6.28),
        });
      }
      const entry = {
        index: slot,
        name: info.name,
        number: info.number,
        color: info.color,
        trim: info.trim,
        rim: info.rim,
        badge: info.badge,
        isPlayer,
        isRemotePlayer,
        car,
        ai,
        pendingRemoteS: null,
        gridSlot: slot,
        progress: -(GRID_FIRST + slot * GRID_ROW),
        maxProgress: -(GRID_FIRST + slot * GRID_ROW),
        lapsDone: 0,
        lap: 1,
        lapStart: 0,
        lapTimes: [],
        bestLap: Infinity,
        lastLap: 0,
        finished: false,
        finishTime: Infinity,
        place: slot + 1,
        cpTimes: [],
        wrongWay: 0,
        stuck: 0,
        offTrack: 0,
        resets: 0,
      };
      this.entries.push(entry);
      this.cars.push(car);
      if (isPlayer) this.player = entry;
      if (isRemotePlayer) {
        entry.car.remoteControlled = true;
        this.remotePlayer = entry;
      }
    }
    this.order = this.entries.slice();
    this.updateOrder();
  }

  // Start ışıkları söndü.
  go() {
    this.phase = 'racing';
    this.time = 0;
    for (const e of this.entries) {
      e.car.frozen = false;
      e.car.nitro = 0;
    }
  }

  // Oyuncu bitirdikten sonra aracını yapay zekâya devret.
  handOverPlayer() {
    const e = this.player;
    if (e.ai) return;
    e.car.nitro = 0;
    e.car.nitroActive = false;
    e.car.steerQuick = 2.4;
    e.ai = new AIDriver(e.car, this.track, { skill: 0.8, lineUse: 0.9, bias: 0, reaction: 0, phase: 0 });
    e.ai.pace = 0.72;
  }

  applyRemoteFrame(frame) {
    const entry = this.remotePlayer;
    if (!entry || !frame) return;
    const { x, z, yaw, vx, vz } = frame;
    if (![x, z, yaw, vx, vz].every(Number.isFinite)) return;
    const car = entry.car;
    if (this.phase === 'racing' || this.phase === 'over') {
      if (entry.pendingRemoteS === null) entry.pendingRemoteS = car.loc.s;
    }
    car.prevX = car.x;
    car.prevY = car.y;
    car.prevZ = car.z;
    car.prevYaw = car.yaw;
    car.x = x;
    car.z = z;
    car.yaw = yaw;
    car.vx = vx;
    car.vz = vz;
    this.track.locate(car.x, car.z, car.loc.i, car.loc);
    car.y = car.loc.y;
    car.vf = car.vx * Math.sin(car.yaw) + car.vz * Math.cos(car.yaw);
    car.vl = car.vx * Math.cos(car.yaw) - car.vz * Math.sin(car.yaw);
    car.speed = Math.hypot(car.vx, car.vz);
  }

  step(dt) {
    const track = this.track;
    const L = track.length;
    const racing = this.phase === 'racing' || this.phase === 'over';
    if (racing) this.time += dt;

    // Yapay zekâ kumandaları
    if (racing) {
      for (const e of this.entries) {
        if (e.ai) e.ai.update(dt, this.cars, this.time);
      }
    }

    // Fizik
    for (const e of this.entries) {
      const c = e.car;
      const prevS = e.isRemotePlayer ? (e.pendingRemoteS === null ? c.loc.s : e.pendingRemoteS) : c.loc.s;
      if (e.isRemotePlayer) e.pendingRemoteS = null;
      else stepCar(c, track, dt, this.events);
      if (!racing) continue;
      const dS = track.deltaS(prevS, c.loc.s);
      e.progress += dS;
      if (e.progress > e.maxProgress) {
        // Zaman farkı için ara noktalar
        const k0 = Math.floor(Math.max(0, e.maxProgress) / CHECKPOINT);
        const k1 = Math.floor(e.progress / CHECKPOINT);
        if (e.progress >= 0 && k1 >= e.cpTimes.length) {
          for (let k = Math.max(k0, e.cpTimes.length); k <= k1; k++) e.cpTimes[k] = this.time;
        }
        e.maxProgress = e.progress;
        // Tur tamamlama
        const done = Math.floor(e.progress / L);
        if (done > e.lapsDone && !e.finished) {
          const over = e.progress - done * L;
          const tCross = this.time - (dS > 1e-6 ? (over / dS) * dt : 0);
          const lapTime = tCross - e.lapStart;
          e.lapTimes.push(lapTime);
          e.lastLap = lapTime;
          const best = lapTime < e.bestLap;
          if (best) e.bestLap = lapTime;
          e.lapStart = tCross;
          e.lapsDone = done;
          if (done >= this.laps) {
            e.finished = true;
            e.finishTime = tCross;
            this.events.push({ type: 'finish', entry: e, time: tCross });
            if (e.isPlayer) this.playerFinishedAt = this.time;
            else if (e.ai) e.ai.pace = 0.7;
          } else {
            this.events.push({ type: 'lap', entry: e, lapTime, best, lap: done + 1 });
          }
        }
        e.lap = clamp(e.lapsDone + 1, 1, this.laps);
      }

      // Ters yön ve takılma takibi
      const along = c.vx * c.loc.tx + c.vz * c.loc.tz;
      const facing = Math.sin(c.yaw) * c.loc.tx + Math.cos(c.yaw) * c.loc.tz;
      if ((along < -3 && facing < 0) || (facing < -0.5 && c.speed < 3 && c.throttle > 0)) e.wrongWay = Math.min(e.wrongWay + dt, 3.5);
      else e.wrongWay = Math.max(0, e.wrongWay - dt * 3);
      if (c.grassFrac + c.gravelFrac >= 1) e.offTrack += dt;
      else e.offTrack = 0;
      if (e.ai && this.time > 3 && !e.finished) {
        if (c.speed < 1.5) e.stuck += dt;
        else e.stuck = Math.max(0, e.stuck - dt * 2);
        if (e.stuck > 2.4 || e.wrongWay > 2.5) this.resetToTrack(e);
      }
    }

    collideCars(this.cars, this.events);
    if (racing) {
      updateDraft(this.cars, dt);
      this.updateOrder();
      this.bandTimer -= dt;
      if (this.bandTimer <= 0) {
        this.bandTimer = 0.25;
        this.updateRubberBand();
      }
      if (this.phase === 'racing' && this.entries.every((e) => e.finished)) this.phase = 'over';
    }
  }

  // Oyuncuya göre rakip temposu (lastik bant).
  updateRubberBand() {
    const p = this.player;
    if (p.finished) return;
    for (const e of this.entries) {
      if (!e.ai || e.isPlayer || e.finished) continue;
      const delta = e.progress - p.progress;
      let pace = 1;
      if (delta > 30) pace = 1 + (this.diff.bandAhead - 1) * smoothstep(30, 200, delta);
      else if (delta < -30) pace = 1 + (this.diff.bandBehind - 1) * smoothstep(30, 200, -delta);
      e.ai.pace = pace;
    }
  }

  updateOrder() {
    this.order.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    for (let i = 0; i < this.order.length; i++) this.order[i].place = i + 1;
  }

  // Aracı bulunduğu yerde pistin ortasına, doğru yöne bakar biçimde bırakır.
  resetToTrack(e) {
    const track = this.track;
    const c = e.car;
    const s = c.loc.s;
    let d = 0;
    // Yakında başka araç varsa yana kay
    const tryOffsets = [0, 3.4, -3.4, 5.5, -5.5];
    const p = {};
    for (const off of tryOffsets) {
      track.pointAt(s, off, p);
      let clear = true;
      for (const o of this.cars) {
        if (o === c) continue;
        if (Math.hypot(o.x - p.x, o.z - p.z) < 6) {
          clear = false;
          break;
        }
      }
      if (clear) {
        d = off;
        break;
      }
    }
    c.place(track, s, d, 0);
    c.ghost = 2.5;
    e.stuck = 0;
    e.wrongWay = 0;
    e.resets++;
    this.events.push({ type: 'reset', entry: e });
  }

  // İki yarışçı arasındaki zaman farkı (s): behind, ahead'in ne kadar gerisinde?
  gapBetween(ahead, behind) {
    if (ahead === behind) return 0;
    if (ahead.finished && behind.finished) return behind.finishTime - ahead.finishTime;
    const k = Math.min(behind.cpTimes.length, ahead.cpTimes.length) - 1;
    if (k < 0) {
      // Henüz ölçüm yok: mesafeden tahmin
      return (ahead.progress - behind.progress) / Math.max(12, behind.car.speed);
    }
    const kb = behind.cpTimes.length - 1;
    if (kb <= k) return behind.cpTimes[kb] - ahead.cpTimes[kb];
    return behind.cpTimes[k] - ahead.cpTimes[k];
  }
}
