// Arayüz: menüler, yarış göstergeleri, mini harita, devir saati, bildirimler, sonuç tablosu.
import { clamp, formatTime, formatGap } from './util.js';
import { FONT_STACK } from './geo.js';
import { ITEMS, SHOP_KINDS, CURRENCY_NAME } from './shop.js';
import { online } from './online.js';

const $ = (id) => document.getElementById(id);

function hex(c) {
  return '#' + c.toString(16).padStart(6, '0');
}

// Klavye ve fareyle gezilebilen menü listesi.
class MenuList {
  constructor(ul, ui) {
    this.ul = ul;
    this.ui = ui;
    this.items = Array.from(ul.querySelectorAll('li'));
    this.index = 0;
    this.items.forEach((li, i) => {
      li.addEventListener('mouseenter', () => {
        if (this.index !== i) {
          this.select(i);
          ui.emit('nav');
        }
      });
      li.addEventListener('click', (e) => {
        this.select(i);
        if (li.dataset.opt) {
          const ems = li.querySelectorAll('em');
          const dir = e.target === ems[0] ? -1 : 1;
          ui.emit('opt', li.dataset.opt, dir);
        } else {
          ui.emit('act', li.dataset.act);
        }
      });
    });
    this.select(0);
  }

  select(i) {
    this.index = (i + this.items.length) % this.items.length;
    this.items.forEach((li, k) => li.classList.toggle('sel', k === this.index));
  }

  // Tuşu işlediyse true döner.
  key(code) {
    const li = this.items[this.index];
    switch (code) {
      case 'ArrowUp':
      case 'KeyW':
        this.select(this.index - 1);
        this.ui.emit('nav');
        return true;
      case 'ArrowDown':
      case 'KeyS':
        this.select(this.index + 1);
        this.ui.emit('nav');
        return true;
      case 'ArrowLeft':
      case 'KeyA':
        if (li.dataset.opt) this.ui.emit('opt', li.dataset.opt, -1);
        else if (this.ul.classList.contains('row')) {
          this.select(this.index - 1);
          this.ui.emit('nav');
        }
        return true;
      case 'ArrowRight':
      case 'KeyD':
        if (li.dataset.opt) this.ui.emit('opt', li.dataset.opt, 1);
        else if (this.ul.classList.contains('row')) {
          this.select(this.index + 1);
          this.ui.emit('nav');
        }
        return true;
      case 'Enter':
      case 'NumpadEnter':
      case 'Space':
        if (li.dataset.opt) this.ui.emit('opt', li.dataset.opt, 1);
        else this.ui.emit('act', li.dataset.act);
        return true;
      default:
        return false;
    }
  }
}

export class UI {
  constructor() {
    this.handlers = {};
    this.el = {
      loading: $('loading'),
      loadingFill: $('loading-fill'),
      loadingText: $('loading-text'),
      menu: $('menu'),
      records: $('menu-records'),
      hud: $('hud'),
      posNum: $('pos-num'),
      posTotal: $('pos-total'),
      lapNum: $('lap-num'),
      lapTotal: $('lap-total'),
      timeTotal: $('time-total'),
      timeLap: $('time-lap'),
      timeBest: $('time-best'),
      tower: $('tower'),
      minimap: $('minimap'),
      tacho: $('tacho'),
      nitro: $('nitro'),
      nitroFill: $('nitro-fill'),
      draft: $('draft'),
      draftFill: $('draft-fill'),
      toasts: $('toasts'),
      warn: $('warn'),
      hint: $('hint'),
      camLabel: $('cam-label'),
      countdown: $('countdown'),
      skip: $('skip'),
      pause: $('pause'),
      results: $('results'),
      resPlace: $('res-place'),
      resTitle: $('res-title'),
      resSub: $('res-sub'),
      resTotal: $('res-total'),
      resBest: $('res-best'),
      resSetup: $('res-setup'),
      resRecord: $('res-record'),
      resReward: $('res-reward'),
      resBody: document.querySelector('#res-table tbody'),
      fatal: $('fatal'),
      fatalText: $('fatal-text'),
      garage: $('garage'),
      garageList: $('garage-list'),
      garageCredits: $('garage-credits'),
      garageCar: $('garage-car'),
      garageDetail: $('garage-detail'),
      online: $('online'),
      onlineList: $('online-list'),
      onlineBoard: $('online-board'),
      onlineStatus: $('online-status'),
      onlineName: $('online-name'),
      matchmaking: $('matchmaking'),
      matchmakingSetup: $('matchmaking-setup'),
      matchmakingName: $('matchmaking-name'),
      matchmakingStatus: $('matchmaking-status'),
      matchmakingCancel: $('matchmaking-cancel'),
    };
    this.lists = {
      menu: new MenuList($('menu-list'), this),
      pause: new MenuList($('pause-list'), this),
      results: new MenuList($('res-list'), this),
      online: new MenuList($('online-list'), this),
    };
    this.active = null; // etkin menü listesi adı
    this.cache = {};
    this.towerRows = new Map();
    this.mapCtx = this.el.minimap.getContext('2d');
    this.tachoCtx = this.el.tacho.getContext('2d');
    this.mapBase = null;
    this.camLabelTimer = 0;
    // Garaj
    this.garageCategory = 'paint';
    this.garageItems = [];
    this.garageIndex = 0;
    this.garageOwned = new Set();
    this.garageEquipped = null;
    this.onlineBoardCache = '';
  }

  on(name, fn) {
    this.handlers[name] = fn;
  }

  emit(name, ...args) {
    if (this.handlers[name]) this.handlers[name](...args);
  }

  // Etkin menü varsa tuşu ona iletir.
  handleKey(code) {
    if (this.active === 'garage') return this.garageKey(code);
    if (this.active === 'matchmaking') return false;
    if (!this.active) return false;
    return this.lists[this.active].key(code);
  }

  showMatchmaking(on) {
    this.el.matchmaking.classList.toggle('hidden', !on);
    if (on) this.active = 'matchmaking';
    else if (this.active === 'matchmaking') this.active = null;
  }

  setMatchmakingSetup(difficulty, laps) {
    this.el.matchmakingSetup.textContent = `${difficulty} · ${laps} tur`;
  }

  setMatchmakingStatus(text, cancelLabel) {
    this.el.matchmakingStatus.textContent = text;
    if (cancelLabel) this.el.matchmakingCancel.textContent = cancelLabel;
  }

  getMatchmakingName() {
    return (this.el.matchmakingName.value || 'Konuk').trim().slice(0, 14) || 'Konuk';
  }

  onMatchmakingCancel(fn) {
    this.el.matchmakingCancel.addEventListener('click', fn);
  }

  // ---------------------------------------------------------------- garaj
  setCredits(v) {
    if (this.el.garageCredits) this.el.garageCredits.textContent = String(Math.max(0, Math.round(v || 0)));
  }

  showGarage(on) {
    this.el.garage.classList.toggle('hidden', !on);
    if (on) {
      this.active = 'garage';
      this.openGarage();
    } else if (this.active === 'garage') {
      this.active = null;
    }
  }

  openGarage() {
    this.buildGarageList();
  }

  refreshGarage() {
    this.buildGarageList();
  }

  buildGarageList() {
    const cat = this.garageCategory;
    const items = ITEMS.filter((i) => i.kind === cat);
    this.garageItems = items;
    const ul = this.el.garageList;
    ul.innerHTML = '';
    for (const it of items) {
      const li = document.createElement('li');
      li.className = 'garage-item';
      li.dataset.act = it.id;
      li.dataset.opt = it.kind;
      const isEq = !!(this.garageEquipped && this.garageEquipped[it.kind] && this.garageEquipped[it.kind].id === it.id);
      const owned = it.id in this.garageOwned;
      li.innerHTML = `<span class="k">${it.name}</span><span class="v"><em>${isEq ? 'SEÇİLİ' : owned ? it.price : '???'}</em></span>`;
      li.addEventListener('click', () => this.setGarageSel(ul, items.indexOf(it)));
      ul.appendChild(li);
    }
    this.garageIndex = 0;
    this.setGarageSel(0);
  }

  setGarageSel(i) {
    const items = this.garageItems;
    this.garageIndex = (i + (items ? items.length : 1)) % (items ? items.length : 1);
    const lis = this.el.garageList.children;
    const n = Math.min(lis.length, items.length);
    for (let k = 0; k < n; k++) lis[k].classList.toggle('sel', k === this.garageIndex);
    this.updateGarageDetail();
  }

  updateGarageDetail() {
    const items = this.garageItems;
    const it = items ? items[this.garageIndex] : null;
    const el = this.el.garageDetail;
    if (!it) {
      el.innerHTML = '<p class="garage-hint">↑ ↓ seç · ← → kategori · Enter onayla</p>';
      return;
    }
    const owned = it.id in this.garageOwned;
    const eqIt = this.garageEquipped ? this.garageEquipped[it.kind] : null;
    const isEq = !!(eqIt && eqIt.id === it.id);
    const action = owned ? (isEq ? 'SEÇİNİ KALDIR' : 'SEÇ / SATIN AL') : 'YETERSİZ KREDİ — YARIŞ KAZAN!';
    el.innerHTML = ''
      + '<div class="garage-detail-name">' + it.name + '</div>'
      + '<div class="garage-detail-kind">' + (it.kind === 'rim' ? 'JANT' : it.kind === 'badge' ? 'ROGAR' : 'BOYACAK') + ' · ' + it.desc + '</div>'
      + '<div class="garage-detail-row"><span>FIYAT</span><b>' + it.price + ' ' + CURRENCY_NAME + '</b></div>'
      + '<div class="garage-detail-row"><span>DURUM</span><b>' + (owned ? (isEq ? 'SEÇİLİ' : 'ENVAZİDE') : 'SATILIYOR') + '</b></div>'
      + '<p class="garage-hint">' + action + '</p>';
  }

  garageKey(code) {
    const items = this.garageItems;
    if (!items || !items.length) return false;
    const n = items.length;
    const catItems = ITEMS.filter((i) => i.kind === this.garageCategory);
    const m = catItems.length;
    if (m === 0) return false;
    switch (code) {
      case 'ArrowUp':
      case 'KeyW':
        this.setGarageSel((this.garageIndex - 1 + m) % m);
        this.emit('nav');
        return true;
      case 'ArrowDown':
      case 'KeyS':
        this.setGarageSel((this.garageIndex + 1) % m);
        this.emit('nav');
        return true;
      case 'ArrowRight':
      case 'KeyD': {
        const ci = SHOP_KINDS.indexOf(this.garageCategory);
        this.garageCategory = SHOP_KINDS[(ci + 1) % SHOP_KINDS.length];
        this.buildGarageList();
        this.emit('nav');
        return true;
      }
      case 'ArrowLeft':
      case 'KeyA': {
        const ci = SHOP_KINDS.indexOf(this.garageCategory);
        this.garageCategory = SHOP_KINDS[(ci - 1 + SHOP_KINDS.length) % SHOP_KINDS.length];
        this.buildGarageList();
        this.emit('nav');
        return true;
      }
      case 'Enter':
      case 'NumpadEnter':
        this.emit('act', catItems[this.garageIndex] && catItems[this.garageIndex].id);
        return true;
      default:
        return false;
    }
  }

  // ---------------------------------------------------------------- online
  showOnline(on) {
    this.el.online.classList.toggle('hidden', !on);
    if (on) {
      this.active = 'online';
      this.lists.online.select(0);
      if (this.el.onlineStatus) this.el.onlineStatus.innerHTML = '<div class="online-head">ÇEVİRİM YÜKLÜ — LİG PANELİ</div>';
      this.refreshOnlineBoard('orta', 3);
      if (this.el.onlineName) this.el.onlineName.focus();
    } else if (this.active === 'online') {
      this.active = null;
    }
  }

  setOnlineName(v) {
    const el = this.el.onlineName;
    if (!el) return;
    el.value = v || 'Konuk';
  }

  refreshOnlineBoard(difficulty, laps) {
    const key = (difficulty || 'orta') + '-' + (laps || 3);
    this.onlineBoardCache = key;
    return online.loadBoard(difficulty, laps).then((board) => this.updateOnlineBoard(board)).catch(() => this.updateOnlineBoard([]));
  }

  updateOnlineBoard(board) {
    const list = Array.isArray(board) ? board : [];
    const el = this.el.onlineBoard;
    if (el) {
      el.innerHTML = list.map((r, i) => '<div class="online-row"><span class="n">' + (i + 1) + '.</span> <span class="nm">' + r.name + '</span> <span class="tm mono">' + formatTime(r.time) + '</span></div>').join('');
    }
    if (this.el.onlineStatus) {
      const lines = list.map((r, i) => '<div class="online-line"><span>' + (i + 1) + '. ' + r.name + '</span><span class="mono">' + formatTime(r.time) + '</span></div>');
      const head = list.length ? '<div class="online-head">SON 10 · ' + formatTime(list[0].time) + '</div>' : '';
      this.el.onlineStatus.innerHTML = head + lines.join('');
    }
  }


  setText(key, el, text) {
    if (this.cache[key] !== text) {
      this.cache[key] = text;
      el.textContent = text;
    }
  }

  // ---------------------------------------------------------------- ekranlar
  showLoading(on, progress, text) {
    this.el.loading.classList.toggle('hidden', !on);
    if (progress !== undefined) this.el.loadingFill.style.width = Math.round(progress * 100) + '%';
    if (text) this.el.loadingText.textContent = text;
  }

  showMenu(on) {
    this.el.menu.classList.toggle('hidden', !on);
    if (on) {
      this.active = 'menu';
      this.lists.menu.select(0);
    } else if (this.active === 'menu') this.active = null;
  }

  showHUD(on) {
    this.el.hud.classList.toggle('hidden', !on);
  }

  showPause(on) {
    this.el.pause.classList.toggle('hidden', !on);
    if (on) {
      this.active = 'pause';
      this.lists.pause.select(0);
    } else if (this.active === 'pause') this.active = null;
  }

  showSkip(on) {
    this.el.skip.classList.toggle('hidden', !on);
  }

  fatal(text) {
    this.el.fatal.classList.remove('hidden');
    this.el.fatalText.textContent = text;
    this.el.loading.classList.add('hidden');
  }

  // Menü seçeneğinin görünen değerini yazar.
  setOption(key, text, swatchColor) {
    const li = this.lists.menu.items.find((x) => x.dataset.opt === key);
    if (!li) return;
    li.querySelector('b').textContent = text;
    const sw = li.querySelector('.swatch');
    if (sw && swatchColor !== undefined) sw.style.background = hex(swatchColor);
  }

  setRecords(html) {
    this.el.records.innerHTML = html;
  }

  // ---------------------------------------------------------------- geri sayım ve bildirimler
  countdown(text, go = false) {
    const el = this.el.countdown;
    if (text === null) {
      el.classList.add('hidden');
      return;
    }
    el.textContent = text;
    el.classList.remove('hidden', 'pop', 'go');
    void el.offsetWidth; // animasyonu yeniden başlat
    el.classList.add('pop');
    if (go) el.classList.add('go');
  }

  toast(text, kind = '', small = '') {
    const div = document.createElement('div');
    div.className = 'toast ' + kind;
    div.textContent = text;
    if (small) {
      const s = document.createElement('small');
      s.textContent = small;
      div.appendChild(s);
    }
    this.el.toasts.appendChild(div);
    while (this.el.toasts.children.length > 3) this.el.toasts.firstChild.remove();
    setTimeout(() => div.remove(), 2700);
  }

  clearToasts() {
    this.el.toasts.innerHTML = '';
  }

  setWarn(on) {
    if (this.cache.warn !== on) {
      this.cache.warn = on;
      this.el.warn.classList.toggle('hidden', !on);
    }
  }

  setHint(text) {
    if (this.cache.hint !== text) {
      this.cache.hint = text;
      this.el.hint.classList.toggle('hidden', !text);
      if (text) this.el.hint.innerHTML = text;
    }
  }

  camLabel(text) {
    this.el.camLabel.textContent = 'KAMERA · ' + text.toLocaleUpperCase('tr');
    this.el.camLabel.classList.add('on');
    clearTimeout(this.camLabelTimer);
    this.camLabelTimer = setTimeout(() => this.el.camLabel.classList.remove('on'), 1600);
  }

  // ---------------------------------------------------------------- yarış göstergeleri
  resetHUD(total, laps) {
    this.cache = {};
    this.el.posTotal.textContent = '/ ' + total;
    this.el.lapTotal.textContent = '/ ' + laps;
    this.el.tower.innerHTML = '';
    this.towerRows.clear();
    this.clearToasts();
    this.setWarn(false);
    this.setHint('');
    this.el.draft.classList.remove('on');
    this.lastPlace = 0;
  }

  setPlace(place) {
    if (this.cache.place === place) return;
    const prev = this.cache.place;
    this.cache.place = place;
    const el = this.el.posNum;
    el.textContent = String(place);
    if (prev !== undefined) {
      el.classList.remove('gain', 'loss');
      void el.offsetWidth;
      el.classList.add(place < prev ? 'gain' : 'loss');
    }
  }

  setLap(lap) {
    this.setText('lap', this.el.lapNum, String(lap));
  }

  setTimes(total, lap, best) {
    this.setText('tt', this.el.timeTotal, formatTime(total));
    this.setText('tl', this.el.timeLap, formatTime(lap));
    this.setText('tb', this.el.timeBest, isFinite(best) ? formatTime(best) : '-:--.---');
  }

  flashBest() {
    const el = this.el.timeBest;
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }

  setDraft(v) {
    const on = v > 0.12;
    if (this.cache.draftOn !== on) {
      this.cache.draftOn = on;
      this.el.draft.classList.toggle('on', on);
    }
    const w = Math.round(clamp(v, 0, 1) * 20) * 5;
    if (this.cache.draftW !== w) {
      this.cache.draftW = w;
      this.el.draftFill.style.width = w + '%';
    }
  }

  setNitro(charge, active) {
    const percent = Math.round(clamp(charge, 0, 1) * 100);
    if (this.cache.nitroPercent !== percent) {
      this.cache.nitroPercent = percent;
      this.el.nitroFill.style.width = percent + '%';
    }
    const isActive = !!active;
    if (this.cache.nitroActive !== isActive) {
      this.cache.nitroActive = isActive;
      this.el.nitro.classList.toggle('active', isActive);
    }
    const isEmpty = percent === 0;
    if (this.cache.nitroEmpty !== isEmpty) {
      this.cache.nitroEmpty = isEmpty;
      this.el.nitro.classList.toggle('empty', isEmpty);
    }
  }

  // Sıralama kulesi. order: sıralı yarışçılar; race: zaman farkları için.
  updateTower(race) {
    const order = race.order;
    const leader = order[0];
    for (const e of order) {
      let row = this.towerRows.get(e.index);
      if (!row) {
        const li = document.createElement('li');
        li.innerHTML = '<span class="n"><b></b></span><i class="chip"></i><span class="name"></span><span class="gap"></span>';
        if (e.isPlayer) li.classList.add('me');
        li.querySelector('.chip').style.background = hex(e.color);
        li.querySelector('.name').textContent = e.isPlayer ? 'SEN' : e.name;
        this.el.tower.appendChild(li);
        row = { li, n: li.querySelector('.n b'), gap: li.querySelector('.gap'), place: 0, gapText: '', done: false };
        this.towerRows.set(e.index, row);
      }
      if (row.place !== e.place) {
        row.place = e.place;
        row.n.textContent = String(e.place);
        row.li.style.top = `calc(var(--u) * ${(e.place - 1) * 3.55})`;
      }
      let gapText;
      if (e === leader) gapText = e.finished ? formatTime(e.finishTime) : 'LİDER';
      else if (race.phase === 'grid') gapText = '';
      else {
        const raceDist = race.laps * race.track.length;
        const lapsBehind = Math.floor((Math.min(leader.progress, raceDist) - e.progress) / race.track.length);
        if (!e.finished && lapsBehind >= 1) gapText = `+${lapsBehind} tur`;
        else gapText = formatGap(Math.max(0, race.gapBetween(leader, e)));
      }
      if (row.gapText !== gapText) {
        row.gapText = gapText;
        row.gap.textContent = gapText;
      }
      if (row.done !== e.finished) {
        row.done = e.finished;
        row.li.classList.toggle('done', e.finished);
      }
    }
  }

  // Mini harita: pistin kuşbakışı çizimi + araç noktaları.
  buildMinimap(track) {
    const cv = this.el.minimap;
    const W = cv.width;
    const pad = 22;
    const b = track.bounds;
    const sx = (W - pad * 2) / (b.maxX - b.minX);
    const sz = (W - pad * 2) / (b.maxZ - b.minZ);
    const s = Math.min(sx, sz);
    const ox = (W - (b.maxX - b.minX) * s) / 2 - b.minX * s;
    const oz = (W - (b.maxZ - b.minZ) * s) / 2 - b.minZ * s;
    this.mapT = { s, ox, oz };
    const base = document.createElement('canvas');
    base.width = W;
    base.height = W;
    const c = base.getContext('2d');
    c.lineJoin = 'round';
    c.lineCap = 'round';
    const path = () => {
      c.beginPath();
      for (let i = 0; i <= track.n; i += 2) {
        const k = i % track.n;
        const x = track.px[k] * s + ox;
        const y = track.pz[k] * s + oz;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
    };
    path();
    c.strokeStyle = 'rgba(11,19,38,0.9)';
    c.lineWidth = 11;
    c.stroke();
    path();
    c.strokeStyle = 'rgba(255,243,224,0.95)';
    c.lineWidth = 5.5;
    c.stroke();
    // Start çizgisi
    const x0 = track.px[0] * s + ox;
    const y0 = track.pz[0] * s + oz;
    c.strokeStyle = '#ff8a3d';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(x0 + track.nx[0] * 9, y0 + track.nz[0] * 9);
    c.lineTo(x0 - track.nx[0] * 9, y0 - track.nz[0] * 9);
    c.stroke();
    this.mapBase = base;
  }

  drawMinimap(entries, player) {
    const c = this.mapCtx;
    const W = this.el.minimap.width;
    const { s, ox, oz } = this.mapT;
    c.clearRect(0, 0, W, W);
    c.drawImage(this.mapBase, 0, 0);
    for (const e of entries) {
      if (e === player) continue;
      const x = e.car.x * s + ox;
      const y = e.car.z * s + oz;
      c.beginPath();
      c.arc(x, y, 4.3, 0, Math.PI * 2);
      c.fillStyle = hex(e.color);
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = 'rgba(11,19,38,0.95)';
      c.stroke();
    }
    if (player) {
      const x = player.car.x * s + ox;
      const y = player.car.z * s + oz;
      const a = player.car.yaw;
      const fx = Math.sin(a);
      const fz = Math.cos(a);
      c.beginPath();
      c.moveTo(x + fx * 9, y + fz * 9);
      c.lineTo(x - fx * 5 + fz * 6, y - fz * 5 - fx * 6);
      c.lineTo(x - fx * 5 - fz * 6, y - fz * 5 + fx * 6);
      c.closePath();
      c.fillStyle = '#ff8a3d';
      c.fill();
      c.lineWidth = 2.2;
      c.strokeStyle = '#fff3e0';
      c.stroke();
    }
  }

  // Devir saati + hız + vites.
  drawTacho(kmh, rpmFrac, gear, draft) {
    const c = this.tachoCtx;
    const S = this.el.tacho.width;
    const cx = S / 2;
    const cy = S / 2;
    const R = S * 0.44;
    c.clearRect(0, 0, S, S);
    c.beginPath();
    c.arc(cx, cy, R + 8, 0, Math.PI * 2);
    c.fillStyle = 'rgba(11,19,38,0.66)';
    c.fill();
    const a0 = Math.PI * 0.78;
    const a1 = Math.PI * 2.22;
    const span = a1 - a0;
    c.lineCap = 'butt';
    c.lineWidth = 16;
    c.strokeStyle = 'rgba(255,243,224,0.14)';
    c.beginPath();
    c.arc(cx, cy, R - 10, a0, a1);
    c.stroke();
    // Kırmızı bölge
    c.strokeStyle = 'rgba(255,77,61,0.5)';
    c.beginPath();
    c.arc(cx, cy, R - 10, a0 + span * 0.88, a1);
    c.stroke();
    const f = clamp(rpmFrac, 0, 1);
    const hot = f > 0.88;
    const g = c.createLinearGradient(cx - R, 0, cx + R, 0);
    g.addColorStop(0, '#fff3e0');
    g.addColorStop(0.7, '#ffb347');
    g.addColorStop(1, '#ff4d3d');
    c.strokeStyle = hot ? '#ff4d3d' : g;
    c.beginPath();
    c.arc(cx, cy, R - 10, a0, a0 + span * f);
    c.stroke();
    // Çentikler
    c.lineWidth = 2;
    c.strokeStyle = 'rgba(11,19,38,0.9)';
    for (let k = 1; k < 8; k++) {
      const a = a0 + (span * k) / 8;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * (R - 19), cy + Math.sin(a) * (R - 19));
      c.lineTo(cx + Math.cos(a) * (R - 1), cy + Math.sin(a) * (R - 1));
      c.stroke();
    }
    // Hız
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.fillStyle = '#fff3e0';
    c.font = `italic 800 ${Math.round(S * 0.3)}px ${FONT_STACK}`;
    c.fillText(String(Math.round(kmh)), cx - 2, cy + S * 0.075);
    c.font = `700 ${Math.round(S * 0.06)}px ${FONT_STACK}`;
    c.fillStyle = 'rgba(255,243,224,0.65)';
    c.fillText('km/sa', cx, cy + S * 0.155);
    // Vites
    const gw = S * 0.17;
    const gy = cy + S * 0.205;
    c.fillStyle = draft > 0.12 ? '#2ec4b6' : '#ff8a3d';
    c.beginPath();
    c.moveTo(cx - gw / 2 + 6, gy);
    c.lineTo(cx + gw / 2 + 6, gy);
    c.lineTo(cx + gw / 2 - 6, gy + S * 0.13);
    c.lineTo(cx - gw / 2 - 6, gy + S * 0.13);
    c.closePath();
    c.fill();
    c.fillStyle = '#0b1326';
    c.font = `italic 800 ${Math.round(S * 0.115)}px ${FONT_STACK}`;
    c.fillText(gear === 0 ? 'R' : String(gear), cx, gy + S * 0.105);
  }

  // ---------------------------------------------------------------- sonuç ekranı
  // data: { place, total, title, sub, totalTime, bestLap, setup, record, reward }
  showResults(data) {
    const el = this.el;
    el.results.classList.remove('hidden');
    el.resPlace.textContent = data.place + '.';
    el.resPlace.classList.toggle('win', data.place === 1);
    el.resTitle.textContent = data.title;
    el.resSub.textContent = data.sub;
    el.resTotal.textContent = formatTime(data.totalTime);
    el.resBest.textContent = formatTime(data.bestLap);
    el.resSetup.textContent = data.setup;
    el.resRecord.classList.toggle('hidden', !data.record);
    if (data.record) el.resRecord.textContent = data.record;
    if (el.resReward) {
      if (data.reward) {
        el.resReward.textContent = '+' + data.reward + ' ' + CURRENCY_NAME;
        el.resReward.classList.remove('hidden');
      } else {
        el.resReward.classList.add('hidden');
      }
    }
    this.active = 'results';
    this.lists.results.select(0);
  }

  hideResults() {
    this.el.results.classList.add('hidden');
    if (this.active === 'results') this.active = null;
  }

  // Sonuç tablosu: yarış sürerken de güncellenir.
  updateResultsTable(race) {
    const rows = race.order
      .map((e) => {
        const leader = race.order[0];
        let time;
        if (e.finished) time = e === leader ? formatTime(e.finishTime) : formatGap(e.finishTime - leader.finishTime);
        else time = 'yarışıyor…';
        const best = isFinite(e.bestLap) ? formatTime(e.bestLap) : '—';
        return `<tr class="${e.isPlayer ? 'me' : ''}"><td>${e.place}.</td><td><i class="chip" style="background:${hex(e.color)}"></i>${e.isPlayer ? 'Sen' : e.name}</td><td class="${e.finished ? '' : 'pending'}">${time}</td><td>${best}</td></tr>`;
      })
      .join('');
    if (this.cache.resRows !== rows) {
      this.cache.resRows = rows;
      this.el.resBody.innerHTML = rows;
    }
  }
}
