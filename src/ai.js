// Yapay zekâ sürücüsü (saf matematik; Three.js'e bağlı değil).
// İdeal çizgiyi "saf takip" yöntemiyle izler, viraj hızlarını önceden hesaplanmış
// bir hız profilinden alır. Trafikte: öndekinin rüzgâr altında kalır, yaklaşınca
// yana çıkıp sollar, geniş virajlarda yan yana şeridini korur, dar virajlarda
// burnu geride olan yol verir.
import { clamp, moveToward, wrapAngle } from './util.js';
import { PHYS } from './physics.js';

const tmpPoint = {};
const SIDE_GAP = 2.75; // yan yana giderken eksenler arası hedef açıklık (m)
const TIGHT = 0.018; // "dar viraj" eğrilik eşiği (yarıçap < ~55 m)
const OFFLINE_LOOK = [8, 22, 40, 62];

export class AIDriver {
  // opts: { skill (0.7..1), lineUse (0..1), bias (m), reaction (s), phase, bold (0..1) }
  constructor(car, track, opts) {
    this.car = car;
    this.track = track;
    this.skill = opts.skill;
    this.lineUse = opts.lineUse === undefined ? 1 : opts.lineUse;
    this.bias = opts.bias || 0;
    this.reaction = opts.reaction === undefined ? 0.3 : opts.reaction;
    this.phase = opts.phase || 0;
    this.bold = opts.bold || 0; // ataklık: dar virajda da yan yana kalır, erken sollamaya çıkar
    this.pace = 1; // lastik bant çarpanı (yarış ayarlar)
    this.lane = 0; // ideal çizgiden geçici yanal sapma (m)
    this.passSide = 0;
    this.passCar = null;
    this.clock = 0;
    this.vProf = new Float32Array(track.n);
    this.brakeDecel = PHYS.A_BRAKE * 0.8 * (0.7 + 0.3 * this.skill);
    this.buildProfile();
  }

  // Her örnek için güvenli hız: önce viraj sınırı, sonra geriye doğru fren mesafesi.
  buildProfile() {
    const tr = this.track;
    const n = tr.n;
    const P = PHYS;
    const car = this.car;
    const use = this.skill * this.skill; // hız ~ sqrt(ivme)
    const v = this.vProf;
    const VCAP = 72;
    for (let i = 0; i < n; i++) {
      const kLine = Math.abs(tr.lineCurv[i]);
      const kMid = Math.abs(tr.curv[i]);
      const k = Math.max(1e-5, kMid + (kLine - kMid) * this.lineUse);
      let s = 40;
      for (let it = 0; it < 5; it++) {
        const sr = s / P.VREF;
        const a = P.A_LAT * car.grip * (1 + P.DOWNFORCE * sr * sr) * use * 0.94;
        s = Math.min(VCAP, Math.sqrt(a / k));
      }
      v[i] = s;
    }
    const aB = this.brakeDecel;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const nxt = v[(i + 1) % n];
        const lim = Math.sqrt(nxt * nxt + 2 * aB * tr.ds);
        if (v[i] > lim) v[i] = lim;
      }
    }
  }

  // [s, s+dist] aralığındaki en büyük mutlak eğrilik.
  curvAhead(s, dist) {
    const tr = this.track;
    let m = 0;
    for (let d = 0; d <= dist; d += 8) {
      const k = Math.abs(tr.sampleArray(tr.curv, s + d));
      if (k > m) m = k;
    }
    return m;
  }

  // Kumandaları ayarlar. raceTime: start ışığından beri geçen süre (s).
  update(dt, cars, raceTime) {
    const c = this.car;
    const tr = this.track;
    const loc = c.loc;
    const P = PHYS;
    this.clock += dt;

    if (raceTime < this.reaction) {
      c.throttle = 0;
      c.brake = 1;
      c.steerInput = 0;
      return;
    }

    const v = c.speed;
    const s = loc.s;
    const maxOff = tr.halfWidth - 1.25;
    const tightSoon = this.curvAhead(s - 6, 46) > TIGHT;

    // --- Trafik: şeridimdeki en yakın araç ve yan yana gidilenler
    let blocker = null;
    let blockerGap = Infinity;
    let blockerSpeed = 0;
    let blockerLat = 0;
    let lo = -maxOff;
    let hi = maxOff;
    let speedCap = Infinity;
    for (let k = 0; k < cars.length; k++) {
      const o = cars[k];
      if (o === c || o.ghost > 0) continue;
      const gap = tr.deltaS(s, o.loc.s);
      if (gap < -7.5 || gap > 115) continue;
      const dl = o.loc.d - loc.d;
      const lateral = Math.abs(dl);
      const oAlong = o.vx * loc.tx + o.vz * loc.tz;
      if (gap > 5.0) {
        // Uzaktaki araçlardan yalnızca tehlikeli olanlara (duran, çok yavaş, hızla yaklaşılan) bak
        if (gap > 60 && oAlong >= 12 && v - oAlong < 12) continue;
        // Yakınsa şimdiki, uzaksa oraya vardığımda izleyeceğim çizgideki yanal konumla karşılaştır
        const there = clamp(tr.sampleArray(tr.lineOff, o.loc.s) * this.lineUse + this.bias + this.lane, -maxOff, maxOff);
        const far = clamp((gap - 8) / 25, 0, 1);
        const pathLat = Math.abs(o.loc.d - (loc.d + (there - loc.d) * far));
        if (pathLat < 2.5 && gap < blockerGap) {
          blocker = o;
          blockerGap = gap;
          blockerSpeed = oAlong;
          blockerLat = pathLat;
        }
      } else if (lateral < 2.1) {
        // Tampon tampona: arkadaysak hemen yavaşla
        if (gap > 2.2) speedCap = Math.min(speedCap, Math.max(2, oAlong - 2.5));
      } else if (lateral < 6) {
        // Yan yanayız: onun alanına girme
        if (dl > 0) hi = Math.min(hi, o.loc.d - SIDE_GAP);
        else lo = Math.max(lo, o.loc.d + SIDE_GAP);
        // Dar virajda burnu geride olan, ya da pist kenarına sıkışan yol verir
        const squeezed = hi < -maxOff + 0.2 || lo > maxOff - 0.2;
        if ((gap > 0.3 + this.bold * 3.4 && tightSoon) || (gap > 0.3 && squeezed)) {
          speedCap = Math.min(speedCap, Math.max(4, oAlong - 1.2));
        }
      }
    }

    const Ld = clamp(5 + v * 0.24, 7, 22);
    const sT = s + Ld;
    const wobble = 0.3 * Math.sin(this.clock * 0.45 + this.phase);
    const base = tr.sampleArray(tr.lineOff, sT) * this.lineUse + this.bias + wobble;
    let laneGoal = 0;

    if (blocker) {
      const closing = v - blockerSpeed;
      const slow = blockerSpeed < 12;
      // Aynı şeritteyken tampona binme
      if (blockerLat < 2.25) {
        const minGap = tightSoon ? 8 : 6;
        if (slow || closing > 12) {
          // Duran ya da çok yavaş araç: aradaki mesafede onun hızına inebileceğim en yüksek hız
          const vb = Math.max(0, blockerSpeed);
          let safeV;
          if (blockerGap > minGap) safeV = Math.sqrt(vb * vb + 2 * this.brakeDecel * 0.75 * (blockerGap - minGap));
          else safeV = vb - (minGap - blockerGap) * 1.2;
          speedCap = Math.min(speedCap, Math.max(3, safeV));
        } else {
          // Yarış temposundaki araç: yakın takip (rüzgâr altı)
          const safe = minGap + Math.max(0, closing) * 0.45;
          if (blockerGap < safe + 9) speedCap = Math.min(speedCap, Math.max(3, blockerSpeed + (blockerGap - safe) * 0.9));
        }
      }
      if (this.passCar !== blocker) {
        this.passCar = blocker;
        this.passSide = 0;
      }
      // Yana çıkma mesafesi: yavaş araçlara erken, hızlılara rüzgâr altından son anda
      const pullOut = slow ? Math.min(105, 18 + Math.max(0, closing) * 1.7) : 7.5 + Math.max(0, closing) * 0.9 + this.bold * 6;
      if (this.passSide === 0) {
        const open = slow || (!tightSoon && (closing > 2.5 - this.bold * 2.5 || this.curvAhead(s, 75) < TIGHT));
        if (blockerGap < pullOut && closing > -1 && open) {
          const bd = blocker.loc.d;
          const roomL = maxOff - (bd + SIDE_GAP);
          const roomR = bd - SIDE_GAP + maxOff;
          if (roomL > 0 || roomR > 0) {
            const kAhead = tr.sampleArray(tr.curv, s + 110);
            let scoreL = roomL + (loc.d - bd > 0.4 ? 2.5 : 0) + (kAhead > 0.004 ? 1.5 : 0);
            let scoreR = roomR + (loc.d - bd < -0.4 ? 2.5 : 0) + (kAhead < -0.004 ? 1.5 : 0);
            if (roomL <= 0) scoreL = -1e9;
            if (roomR <= 0) scoreR = -1e9;
            this.passSide = scoreL >= scoreR ? 1 : -1;
          }
        }
      } else if (this.bold < 0.5 && blockerGap > 10 && closing < 1 && this.curvAhead(s, 50) > TIGHT) {
        // Dar viraja kadar yetişemeyeceğiz: sollamadan vazgeç
        this.passSide = 0;
      }
      if (this.passSide !== 0) {
        const bd = blocker.loc.d;
        let target = clamp(bd + this.passSide * (SIDE_GAP + 0.1), -maxOff, maxOff);
        if (Math.abs(target - bd) < 2.4) {
          // Seçilen tarafta yer kalmadı: diğer tarafı dene, orada da yoksa vazgeç
          const other = clamp(bd - this.passSide * (SIDE_GAP + 0.1), -maxOff, maxOff);
          if (Math.abs(other - bd) >= 2.4 && !tightSoon) {
            this.passSide = -this.passSide;
            target = other;
          } else {
            this.passSide = 0;
          }
        }
        if (this.passSide !== 0) laneGoal = target - base;
      }
    } else if (this.passCar) {
      const gap = tr.deltaS(s, this.passCar.loc.s);
      if (this.passSide === 0 || gap < -7.5 || gap > 40) {
        this.passCar = null;
        this.passSide = 0;
      } else {
        // Sollama sürerken şeridi koru
        laneGoal = clamp(this.passCar.loc.d + this.passSide * (SIDE_GAP + 0.1), -maxOff, maxOff) - base;
      }
    }
    // Virajda şerit değiştirmek tutunma ister: eğrilik arttıkça yavaşlat
    const laneRate = 4.2 / (1 + 170 * this.curvAhead(s, 24));
    this.lane = moveToward(this.lane, laneGoal, laneRate * dt);

    // --- Hedef yanal konum (yan yana araç kısıtlarıyla)
    let off = clamp(base + this.lane, -maxOff, maxOff);
    if (lo > hi) off = clamp((lo + hi) * 0.5, -maxOff, maxOff);
    else off = clamp(off, lo, hi);

    // --- Direksiyon (saf takip)
    tr.pointAt(sT, off, tmpPoint);
    const dx = tmpPoint.x - c.x;
    const dz = tmpPoint.z - c.z;
    const alpha = wrapAngle(Math.atan2(dx, dz) - c.yaw);
    const dist = Math.hypot(dx, dz) || 1;
    const sr = v / P.VREF;
    const df = 1 + P.DOWNFORCE * sr * sr;
    let steer;
    if (v < 3) {
      steer = clamp(alpha * 2.2, -1, 1);
    } else {
      const yawMax = Math.min(v / P.R_MIN, (P.STEER_GRIP * P.A_LAT * c.grip * df) / Math.max(v, 4));
      const yawDes = (2 * v * Math.sin(alpha)) / dist;
      steer = clamp((yawDes / yawMax) * 1.12, -1, 1);
    }
    c.steerInput = steer;

    // --- Hedef hız
    const look = 6 + v * 0.25;
    let vA = tr.sampleArray(this.vProf, s + look) * this.pace;
    // İdeal çizginin dışındaysak (sollama, yan yana) virajı kendi şeridimize göre hesapla
    const offLine = Math.abs(off - base);
    if (offLine > 0.8) {
      const aLat = P.A_LAT * c.grip * df * this.skill * this.skill * 0.88;
      let cap = Infinity;
      for (let q = 0; q < OFFLINE_LOOK.length; q++) {
        const Lq = OFFLINE_LOOK[q];
        const kc = tr.sampleArray(tr.curv, s + Lq);
        const kPath = Math.abs(kc / Math.max(0.35, 1 - kc * off));
        const vOff = Math.sqrt(aLat / Math.max(kPath, 1e-4));
        const allowed = Math.sqrt(vOff * vOff + 2 * this.brakeDecel * Lq);
        if (allowed < cap) cap = allowed;
      }
      cap *= this.pace;
      if (cap < vA) vA += (cap - vA) * clamp(offLine / 2.5, 0, 1);
    }
    if (c.grassFrac + c.gravelFrac > 0.4) vA = Math.min(vA, 26);
    vA = Math.min(vA, speedCap);

    // --- Gaz / fren
    const aReq = (v * v - vA * vA) / (2 * look);
    if (aReq > 2.2) {
      c.throttle = 0;
      c.brake = clamp(aReq / (P.A_BRAKE * 0.8), 0.05, 1);
    } else if (aReq > 0.4) {
      c.throttle = 0;
      c.brake = 0;
    } else {
      c.throttle = clamp((vA - v) * 0.7 + 0.35, 0.15, 1);
      c.brake = 0;
    }
    // Yön çok bozuksa (spin, ters dönme) yavaşla
    if (Math.abs(alpha) > 1.2 && v > 8) {
      c.throttle = 0;
      c.brake = 0.6;
    }
    c.handbrake = false;
  }
}
