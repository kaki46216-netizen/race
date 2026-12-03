// Yelkovan — ana dosya: kurulum, oyun durumu ve ana döngü.
// Akış: yükleme → menü → açılış süzülmesi → geri sayım → yarış → bitiş → sonuç.
import * as THREE from 'three';
import { clamp, formatTime } from './util.js';
import { buildTrack } from './track.js';
import { buildWorld } from './world.js';
import { buildTrackMeshes, buildGridMarks } from './trackmesh.js';
import { buildScenery } from './scenery.js';
import { buildCarModel } from './carmodel.js';
import { Race, DIFFICULTIES, PLAYER_COLORS } from './race.js';
import { AIDriver } from './ai.js';
import { Input, applyDriveKeys } from './input.js';
import { CameraRig } from './camera.js';
import { Effects } from './effects.js';
import { NameTags } from './labels.js';
import { AudioEngine } from './audio.js';
import { UI } from './hud.js';
import { ITEMS, SHOP_KINDS, itemById, ownedSet, equippedFor, buyItem, canBuy, raceReward, CURRENCY_NAME, CURRENCY_ICON, itemsForKind } from './shop.js';
import { online } from './online.js';
import { matchmaking } from './matchmaking.js';

const FIXED_DT = 1 / 120; // fizik adımı
const SAVE_KEY = 'yelkovan.kayit.v1';
const DIFF_KEYS = ['kolay', 'orta', 'zor', 'usta'];
const LAP_CHOICES = [2, 3, 5];
const QUALITY = [
  { key: 'low', label: 'Düşük' },
  { key: 'medium', label: 'Orta' },
  { key: 'high', label: 'Yüksek' },
  { key: 'ultra', label: 'Ultra' },
];
const CONTROLS_HINT = '<kbd>W</kbd> gaz · <kbd>S</kbd> fren · <kbd>A</kbd> <kbd>D</kbd> direksiyon · <kbd>Shift</kbd> nitro · ok tuşları da olur';
const PLACE_WORDS = ['', 'BİRİNCİ', 'İKİNCİ', 'ÜÇÜNCÜ', 'DÖRDÜNCÜ', 'BEŞİNCİ', 'ALTINCI', 'YEDİNCİ', 'SEKİZİNCİ'];

const params = new URLSearchParams(location.search);
const TEST = params.has('test');

// ---------------------------------------------------------------- kayıtlı ayarlar
const save = {
  settings: { difficulty: 'orta', laps: 3, color: 0, volume: 8, music: true, quality: 'high', camera: 0, ghostOnline: true, driver: 'Konuk', nitro: true },
  records: { bestLap: null, races: {} },
  credits: 350,
  owned: [],
  equipped: { paint: 'paint_sunset', rim: 'rim_silver', badge: 'badge_cream' },
};
try {
  const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
  if (raw && raw.settings) Object.assign(save.settings, raw.settings);
  if (raw && raw.records) Object.assign(save.records, raw.records);
} catch {
  /* kayıt okunamadıysa varsayılanlarla devam */
}
if (!DIFF_KEYS.includes(save.settings.difficulty)) save.settings.difficulty = 'orta';
if (!LAP_CHOICES.includes(save.settings.laps)) save.settings.laps = 3;
if (!QUALITY.some((q) => q.key === save.settings.quality)) save.settings.quality = 'high';
save.settings.color = clamp(save.settings.color | 0, 0, PLAYER_COLORS.length - 1);
save.settings.volume = clamp(Math.round(Number(save.settings.volume)) || 0, 0, 10);
save.settings.music = !!save.settings.music;
save.settings.camera = clamp(save.settings.camera | 0, 0, 2);
if (save.settings.ghostOnline === undefined) save.settings.ghostOnline = true;
if (typeof save.settings.driver !== 'string' || !save.settings.driver) save.settings.driver = 'Konuk';
save.settings.driver = save.settings.driver.slice(0, 14);
save.credits = clamp(Math.round(Number(save.credits) || 0), 0, 100000000);
save.owned = Array.from(ownedSet(save));
const _eq = equippedFor(save);
save.equipped = { paint: _eq.paint.id, rim: _eq.rim.id, badge: _eq.badge.id };
if (!save.owned.includes(save.equipped.paint)) save.owned.push(save.equipped.paint);
if (!save.owned.includes(save.equipped.rim)) save.owned.push(save.equipped.rim);
if (!save.owned.includes(save.equipped.badge)) save.owned.push(save.equipped.badge);
if (!save.records || typeof save.records !== 'object') save.records = { bestLap: null, races: {} };
if (!save.records.races || typeof save.records.races !== 'object') save.records.races = {};
if (!(save.records.bestLap > 0)) save.records.bestLap = null;
if (params.get('kalite')) {
  const q = QUALITY.find((x) => x.key === params.get('kalite'));
  if (q) save.settings.quality = q.key;
}
function persist() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    /* depolama kapalı olabilir */
  }
}

// ---------------------------------------------------------------- temel nesneler
const ui = new UI();
const input = new Input();
const audio = new AudioEngine();
audio.volume = save.settings.volume / 10;
audio.musicOn = save.settings.music;

const game = {
  state: 'loading',
  paused: false,
  race: null,
  models: [],
  time: 0,
  acc: 0,
  timeScale: 1,
  stateT: 0,
  countStage: 0,
  resultsShown: false,
  lightsOffAt: -1,
  hudTick: 0,
  resetCooldown: 0,
  stuckT: 0,
  lastDraftOn: false,
  autopilot: params.has('otopilot'),
  fps: 60,
  racesStarted: 0,
  resultsAt: 0,
  fsToggleAt: 0,
  lastPlace: 0,
  showControlsHint: false,
  ghostModel: null,
  ghost: null,
  ghostSamples: null,
  ghostKey: '',
  ghostArr: [],
  ghostLastT: 0,
  matchmaking: false,
  matchmakingJoining: false,
  matchmakingSequence: 0,
  multiplayer: null,
  matchClockOffset: 0,
  matchNetworkErrorShown: false,
  opponentDisconnectedShown: false,
};

let renderer;
let scene;
let camera;
let track;
let world;
let scenery;
let effects;
let nameTags;
let rig;
let gridMarks = null;
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

// Kare hızı düşerse çözünürlük ölçeği kendiliğinden kısılır (zayıf ekran kartları için emniyet).
const perf = { t: 0, n: 0, good: 0, scale: 1, baseRatio: 1, best: 0 };
function applyRenderScale() {
  renderer.setPixelRatio(perf.baseRatio * perf.scale);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
}
function watchPerformance(rawDt) {
  if (rawDt > 0.25) return; // sekme arka plandaydı
  perf.t += rawDt;
  perf.n++;
  if (perf.t < 2.5) return;
  const fps = perf.n / perf.t;
  perf.t = 0;
  perf.n = 0;
  // Ekranın kendi yenileme hızına göre değerlendir (30 ya da 50 Hz'lik ekranlarda boşuna kısılmasın)
  if (fps > perf.best) perf.best = fps;
  if (fps < Math.min(50, perf.best * 0.78) && perf.scale > 0.6) {
    perf.scale = Math.max(0.6, perf.scale * 0.85);
    perf.good = 0;
    applyRenderScale();
  } else if (fps > Math.min(57, perf.best * 0.95) && perf.scale < 1) {
    if (++perf.good >= 4) {
      perf.scale = Math.min(1, perf.scale / 0.92);
      perf.good = 0;
      applyRenderScale();
    }
  } else {
    perf.good = 0;
  }
}

// ---------------------------------------------------------------- kurulum
async function boot() {
  ui.showLoading(true, 0.06, 'Pist çiziliyor…');
  await nextFrame();
  const canvas = document.getElementById('game');
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    ui.fatal("Tarayıcın WebGL 2'yi desteklemiyor ya da donanım hızlandırma kapalı. Güncel bir Chrome, Edge ya da Firefox ile yeniden dene.");
    return;
  }
  const quality = save.settings.quality;
  const maxRatio = quality === 'high' ? 2 : quality === 'ultra' ? 2.5 : quality === 'medium' ? 1.25 : 1;
  perf.baseRatio = Math.min(window.devicePixelRatio || 1, maxRatio);
  renderer.setPixelRatio(perf.baseRatio);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = quality !== 'low';
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.4, 12000);
  track = buildTrack();

  ui.showLoading(true, 0.28, 'Arazi ve deniz hazırlanıyor…');
  await nextFrame();
  world = buildWorld(scene, track, renderer, quality);

  ui.showLoading(true, 0.52, 'Asfalt dökülüyor…');
  await nextFrame();
  buildTrackMeshes(scene, track, renderer);

  ui.showLoading(true, 0.68, 'Tribünler doluyor…');
  await nextFrame();
  scenery = buildScenery(scene, track, world, renderer, quality);

  ui.showLoading(true, 0.88, 'Motorlar ısınıyor…');
  await nextFrame();
  effects = new Effects(scene);
  nameTags = new NameTags(scene);
  rig = new CameraRig(camera, world.ground);
  rig.mode = clamp(save.settings.camera | 0, 0, 2);
  ui.buildMinimap(track);
  refreshMenuValues();
  enterMenu();
  // Gölgelendiricileri önceden derle ve bir kare çiz: yarış sırasında takılma olmasın
  scenery.setStartLights(5, 'red');
  rig.updateOrbit(0.016, playerPose(), 2.5, 8.2, 2.1, 40);
  rig.snap();
  {
    const pp = playerPose();
    world.setShadowCenter(pp.x, pp.y, pp.z);
  }
  world.update(0, camera);
  renderer.compile(scene, camera);
  renderer.render(scene, camera);
  scenery.setStartLights(0);
  ui.showLoading(true, 1, 'Hazır');
  await nextFrame();
  ui.showLoading(false);
  window.addEventListener('resize', onResize);
  requestAnimationFrame(frame);
  online.check().then(() => {
    if (game.state === 'menu') ui.refreshOnlineBoard(save.settings.difficulty, save.settings.laps);
  });
}

function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}

// ---------------------------------------------------------------- yarış kurma
function buildRace(seed, multiplayer = null) {
  const s = save.settings;
  const eq = equippedFor(save);
  const race = new Race(track, {
    laps: s.laps,
    difficulty: s.difficulty,
    playerColor: {
      color: eq.paint.color,
      trim: eq.paint.trim,
      rim: eq.rim.color,
      badge: eq.badge,
    },
    seed: multiplayer ? multiplayer.seed : seed,
    multiplayer,
  });
  // Eski modelleri kaldır, yenilerini kur
  for (const m of game.models) {
    scene.remove(m.group);
    m.dispose();
  }
  game.models = race.entries.map((e) => {
    const m = buildCarModel({ color: e.color, trim: e.trim, number: e.number, rim: e.rim, badge: e.badge });
    scene.add(m.group);
    m.sync(e.car, 1, 0.016);
    return m;
  });
  if (!gridMarks) {
    gridMarks = buildGridMarks(
      scene,
      track,
      race.entries.map((e) => ({ s: e.car.loc.s, d: e.car.loc.d }))
    );
  }
  nameTags.build(race.entries);
  game.race = race;
  game.acc = 0;
  if (game.autopilot && !multiplayer) {
    const e = race.player;
    e.car.steerQuick = 2.4;
    e.ai = new AIDriver(e.car, track, { skill: Number(params.get('otopilot')) || 0.9, lineUse: 0.95, bias: 0, reaction: 0.2, phase: 0, bold: 1 });
  }
  return race;
}

function playerPose() {
  const e = game.race.player;
  const m = game.models[e.index];
  const c = e.car;
  return {
    x: m.group.position.x,
    y: m.group.position.y,
    z: m.group.position.z,
    yaw: m.group.rotation.y,
    vx: c.vx,
    vz: c.vz,
    vf: c.vf,
    speed: c.speed,
    latAcc: c.latAcc,
    draft: c.draft,
    slope: c.loc.slope * (Math.sin(c.yaw) * c.loc.tx + Math.cos(c.yaw) * c.loc.tz),
  };
}

// ---------------------------------------------------------------- menü
function refreshMenuValues() {
  const s = save.settings;
  ui.setOption('difficulty', DIFFICULTIES[s.difficulty].label);
  ui.setOption('laps', s.laps + ' tur');
  ui.setOption('color', PLAYER_COLORS[s.color].name, PLAYER_COLORS[s.color].color);
  ui.setOption('volume', s.volume === 0 ? 'Kapalı' : '▮'.repeat(s.volume) + '▯'.repeat(10 - s.volume));
  ui.setOption('music', s.music ? 'Açık' : 'Kapalı');
  ui.setOption('quality', QUALITY.find((q) => q.key === s.quality).label);
  const r = save.records;
  const key = s.difficulty + '-' + s.laps;
  const parts = [];
  if (r.bestLap) parts.push(`En iyi tur: <b>${formatTime(r.bestLap)}</b>`);
  if (r.races[key]) parts.push(`${DIFFICULTIES[s.difficulty].label}, ${s.laps} tur rekoru: <b>${formatTime(r.races[key])}</b>`);
  ui.setRecords(parts.length ? parts.join(' &nbsp;·&nbsp; ') : 'Henüz rekor yok — ilk yarışın seni bekliyor.');
  ui.setCredits(save.credits);
}

function enterMenu() {
  leaveMultiplayer();
  if (game.matchmaking) cancelMatchSearch();
  game.state = 'menu';
  game.paused = false;
  game.stateT = 0;
  game.resultsShown = false;
  buildRace(4242);
  effects.reset();
  scenery.setStartLights(0);
  ui.hideResults();
  ui.showPause(false);
  ui.showHUD(false);
  ui.showSkip(false);
  ui.countdown(null);
  ui.showMenu(true);
  ui.showGarage(false);
  ui.showOnline(false);
  refreshMenuValues();
  rig.snap();
  audio.setRaceAudio(false);
  audio.setMusicMode('menu');
}

function changeOption(key, dir) {
  const s = save.settings;
  const cycle = (arr, cur) => arr[(arr.indexOf(cur) + dir + arr.length) % arr.length];
  if (key === 'difficulty') s.difficulty = cycle(DIFF_KEYS, s.difficulty);
  else if (key === 'laps') s.laps = cycle(LAP_CHOICES, s.laps);
  else if (key === 'color') {
    const items = itemsForKind('paint');
    const it = items[s.color];
    if (it) equipItem(it.id);
  } else if (key === 'volume') {
    s.volume = clamp(s.volume + dir, 0, 10);
    audio.setVolume(s.volume / 10);
  } else if (key === 'music') {
    s.music = !s.music;
    audio.setMusic(s.music);
  } else if (key === 'quality') {
    s.quality = cycle(
      QUALITY.map((q) => q.key),
      s.quality
    );
    persist();
    ui.showLoading(true, 0.5, 'Grafik ayarı uygulanıyor…');
    setTimeout(() => location.reload(), 150);
    return;
  }
  persist();
  refreshMenuValues();
  audio.uiChange();
}

function toggleFullscreen() {
  game.fsToggleAt = performance.now();
  if (document.fullscreenElement) document.exitFullscreen();
  else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
}

// Online hayalet: aç/kapa ve load et.
function toggleGhost() {
  if (game.state === 'race' || game.state === 'countdown' || game.state === 'intro') {
    ui.toast('HAYALET YARIŞTA AÇILAMAZ', 'warn', 'LÜTFEN KURBAN SONRASI DENE');
    return;
  }
  save.settings.ghostOnline = !save.settings.ghostOnline;
  persist();
  if (save.settings.ghostOnline) {
    online.loadGhost(save.settings.difficulty, save.settings.laps).then((ok) => {
      if (ok && online.ghost) {
        game.ghost = online.ghost;
        game.ghostKey = save.settings.difficulty + '-' + save.settings.laps;
        game.ghostSamples = online.ghost.samples;
        buildGhost();
        ui.toast('HAYALET AKTİF', 'good', `${online.ghost.name} · ${formatTime(online.ghost.time)}`);
      } else {
        ui.toast('HAYALET YOK', 'warn', 'Bu yapıda ilk run\'ı sen gönder');
      }
    });
  } else {
    game.ghost = null;
    game.ghostSamples = null;
    game.ghostModel = null;
    ui.toast('HAYALET KAPALI', 'good');
  }
}

// Garaj / mağaza aksiyonu: satın al veya eşleştir.
function garageItemAction(id) {
  const it = itemById(id);
  if (!it) return;
  const owned = ownedSet(save);
  if (!owned.has(id)) {
    if (buyItem(save, id)) {
      persist();
      ui.refreshGarage();
      ui.setCredits(save.credits);
      ui.toast('SATIN ALINDI', 'good', `${it.name} · ${CURRENCY_NAME} ile satın alındı`);
    } else {
      ui.toast('YETERSİZ KREDİ', 'warn', `${it.name} · yarış kazan, ${CURRENCY_NAME} kazan`);
    }
    return;
  }
  equipItem(id);
  ui.refreshGarage();
  ui.setCredits(save.credits);
}

// Eşleştir: araç modeline ve yarış içeriğine uygula.
function equipItem(id) {
  const it = itemById(id);
  if (!it) return;
  const owned = ownedSet(save);
  if (!owned.has(id)) return;
  save.owned = Array.from(owned);
  save.equipped[it.kind] = id;
  persist();
  const eq = equippedFor(save);
  const e = game.race.player;
  e.color = eq.paint.color;
  e.trim = eq.paint.trim;
  e.rim = eq.rim.color;
  e.badge = eq.badge;
  const paints = itemsForKind('paint');
  const pIdx = paints.findIndex((p) => p.id === eq.paint.id);
  if (pIdx >= 0) save.settings.color = pIdx;
  const m = game.models[e.index];
  if (m) {
    m.setColors(eq.paint.color, eq.paint.trim, eq.rim.color, eq.badge);
    m.setBadge(eq.badge);
  }
  refreshMenuValues();
}

// ---------------------------------------------------------------- yarış akışı
function startRace(multiplayer = null) {
  const race = buildRace((Date.now() % 2147483000) + 1, multiplayer);
  game.multiplayer = multiplayer;
  game.matchClockOffset = multiplayer ? multiplayer.serverNow - Date.now() : 0;
  game.matchNetworkErrorShown = false;
  game.opponentDisconnectedShown = false;
  ui.showMatchmaking(false);
  effects.reset();
  scenery.setStartLights(0);
  ui.showMenu(false);
  ui.hideResults();
  ui.showPause(false);
  ui.resetHUD(race.entries.length, race.laps);
  ui.showHUD(true);
  ui.updateTower(race);
  ui.setPlace(race.player.place);
  ui.setLap(1);
  ui.setTimes(0, 0, Infinity);
  ui.countdown(null);
  game.state = 'intro';
  game.paused = false;
  game.stateT = 0;
  game.resultsShown = false;
  game.lightsOffAt = -1;
  game.stuckT = 0;
  game.resetCooldown = 0;
  rig.startIntro(3.6);
  ui.showSkip(true);
  game.showControlsHint = !save.records.bestLap || game.racesStarted === 0;
  game.racesStarted++;
  if (game.showControlsHint) ui.setHint(CONTROLS_HINT);
  audio.setRaceAudio(true);
  audio.setMusicMode('race');
  audio.lastGear = 1;

  // Online hayalet modu: mevcut zorluk/tura göre en iyi run'ı yükler.
  game.ghostKey = race.difficultyKey + '-' + race.laps;
  game.ghostSamples = null;
  game.ghostArr = [];
  game.ghostLastT = 0;
  game.ghostModel = null;
  if (!multiplayer && online.enabled && save.settings.ghostOnline) {
    online.loadGhost(race.difficultyKey, race.laps).then((ok) => {
      if (!ok || !online.ghost) return;
      game.ghost = online.ghost;
      game.ghostKey = race.difficultyKey + '-' + race.laps;
      game.ghostSamples = online.ghost.samples;
      buildGhost();
    });
  }
  if (multiplayer) runMatchNetwork(multiplayer);
}

function leaveMultiplayer() {
  if (!game.multiplayer) return;
  game.multiplayer = null;
  matchmaking.leave().catch((error) => console.warn('Eşleşme oturumu kapatılamadı:', error));
}

function cancelMatchSearch() {
  if (!game.matchmaking) {
    ui.showMatchmaking(false);
    ui.showMenu(true);
    return;
  }
  game.matchmaking = false;
  game.matchmakingSequence++;
  ui.showMatchmaking(false);
  ui.showMenu(true);
  if (!game.matchmakingJoining) {
    matchmaking.leave().catch((error) => console.warn('Eşleşme araması kapatılamadı:', error));
  }
}

async function findMatch() {
  if (game.matchmaking) return;
  if (game.state !== 'menu') enterMenu();
  game.matchmaking = true;
  game.matchmakingJoining = true;
  const sequence = ++game.matchmakingSequence;
  const settings = save.settings;
  settings.driver = ui.getMatchmakingName();
  persist();
  const eq = equippedFor(save);
  ui.setMatchmakingSetup(DIFFICULTIES[settings.difficulty].label, settings.laps);
  ui.setMatchmakingStatus('Eşleştirme veritabanına bağlanılıyor…', 'ARAMAYI İPTAL ET');
  ui.showMenu(false);
  ui.showMatchmaking(true);

  try {
    let result = await matchmaking.join({
      name: settings.driver,
      difficulty: settings.difficulty,
      laps: settings.laps,
      color: eq.paint.color,
      trim: eq.paint.trim,
      rim: eq.rim.color,
      badge: { fg: eq.badge.fg, bg: eq.badge.bg },
    });
    game.matchmakingJoining = false;
    if (!game.matchmaking || sequence !== game.matchmakingSequence) {
      await matchmaking.leave();
      return;
    }

    while (result.status === 'waiting' && game.matchmaking && sequence === game.matchmakingSequence) {
      const seconds = Math.floor((result.waitedMs || 0) / 1000);
      ui.setMatchmakingStatus(`${DIFFICULTIES[settings.difficulty].label} · ${settings.laps} tur için rakip aranıyor… ${seconds} sn`);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      result = await matchmaking.status();
    }
    if (!game.matchmaking || sequence !== game.matchmakingSequence) return;
    if (result.status !== 'matched' || !result.opponent) throw new Error('Eşleşme odası yanıtı geçersiz.');

    game.matchmaking = false;
    ui.setMatchmakingStatus(`${result.opponent.name} bulundu! Yarış hazırlanıyor…`);
    startRace(result);
  } catch (error) {
    game.matchmakingJoining = false;
    if (sequence !== game.matchmakingSequence) return;
    game.matchmaking = false;
    await matchmaking.leave().catch((leaveError) => console.warn('Eşleşme oturumu kapatılamadı:', leaveError));
    ui.setMatchmakingStatus(`Eşleşme yapılamadı: ${error.message}`, 'MENÜYE DÖN');
  }
}

function runMatchNetwork(match) {
  const tick = async () => {
    if (game.multiplayer !== match || !game.race) return;
    const car = game.race.player.car;
    try {
      const result = await matchmaking.exchange(match.roomId, {
        x: car.x,
        z: car.z,
        yaw: car.yaw,
        vx: car.vx,
        vz: car.vz,
      });
      if (game.multiplayer !== match) return;
      if (result.opponentFrame) game.race.applyRemoteFrame(result.opponentFrame);
      if (result.opponentDisconnected && !game.opponentDisconnectedShown) {
        game.opponentDisconnectedShown = true;
        ui.toast('RAKİP BAĞLANTISI KESİLDİ', 'warn');
      } else if (!result.opponentDisconnected) {
        game.opponentDisconnectedShown = false;
      }
      game.matchNetworkErrorShown = false;
    } catch (error) {
      if (game.multiplayer !== match) return;
      if (!game.matchNetworkErrorShown) {
        game.matchNetworkErrorShown = true;
        ui.toast('AĞ BAĞLANTISI ZAYIF', 'warn', error.message);
      }
    }
    if (game.multiplayer === match) setTimeout(tick, 100);
  };
  tick();
}

function buildGhost() {
  if (game.ghostModel) scene.remove(game.ghostModel.group);
  const m = buildCarModel({ color: 0x35e0c8, trim: 0x0f3a3a, number: 99, ghost: true });
  scene.add(m.group);
  game.ghostModel = m;
}

function beginCountdown() {
  game.state = 'countdown';
  game.stateT = 0;
  game.countStage = 0;
  ui.showSkip(false);
  rig.snap();
}

function updateCountdown(dt) {
  game.stateT += dt;
  const t = game.stateT;
  if (game.multiplayer) {
    const remaining = (game.multiplayer.startAt - (Date.now() + game.matchClockOffset)) / 1000;
    const thresholds = [3.5, 2.5, 1.5, 0];
    while (game.countStage < thresholds.length && remaining <= thresholds[game.countStage]) {
      const k = game.countStage++;
      if (k < 3) {
        ui.countdown(String(3 - k));
        scenery.setStartLights([1, 3, 5][k], 'red');
        audio.beep(false);
      } else {
        ui.countdown('BAŞLA!', true);
        scenery.setStartLights(5, 'green');
        audio.beep(true);
        game.race.go();
        game.state = 'race';
        game.stateT = 0;
        game.lightsOffAt = game.time + 2.2;
      }
    }
    return;
  }
  const stages = [0.5, 1.5, 2.5, 3.5];
  if (game.countStage < 4 && t >= stages[game.countStage]) {
    const k = game.countStage++;
    if (k < 3) {
      ui.countdown(String(3 - k));
      scenery.setStartLights([1, 3, 5][k], 'red');
      audio.beep(false);
    } else {
      ui.countdown('BAŞLA!', true);
      scenery.setStartLights(5, 'green');
      audio.beep(true);
      game.race.go();
      game.state = 'race';
      game.stateT = 0;
      game.lightsOffAt = game.time + 2.2;
    }
  }
}

function finishRace() {
  const race = game.race;
  const p = race.player;
  game.state = 'finish';
  game.stateT = 0;
  if (game.multiplayer) {
    p.car.throttle = 0;
    p.car.brake = 1;
    p.car.nitro = 0;
    p.car.nitroActive = false;
  } else {
    race.handOverPlayer();
  }
  audio.fanfare(p.place === 1);
  ui.toast('FİNİŞ!', 'good big', `${p.place}. sırada`);
  ui.setWarn(false);
  ui.setHint('');
  // Rekorlar
  const s = save.settings;
  const key = s.difficulty + '-' + s.laps;
  const rec = save.records;
  const notes = [];
  if (!game.autopilot) {
    if (isFinite(p.bestLap) && (!rec.bestLap || p.bestLap < rec.bestLap)) {
      rec.bestLap = p.bestLap;
      notes.push('YENİ TUR REKORU');
    }
    if (!rec.races[key] || p.finishTime < rec.races[key]) {
      rec.races[key] = p.finishTime;
      notes.push('YENİ YARIŞ REKORU');
    }
    persist();
  }
  game.recordNote = notes.join(' · ');

  // Kredi ödülü + online gönderimi
  const reward = raceReward({ place: p.place, laps: s.laps, difficulty: s.difficulty, bestLap: p.bestLap, isRecord: !!game.recordNote });
  save.credits += reward;
  persist();
  if (reward > 0) ui.toast('KAZANIM', 'good', `+${reward} ${CURRENCY_NAME} · yarış sonucu`);
  const onlineGhostOn = !game.multiplayer && online.enabled && save.settings.ghostOnline && game.ghostArr && game.ghostArr.length;
  if (onlineGhostOn) {
    const samples = game.ghostArr.map((g) => [g.t, g.x, g.y, g.z, g.yaw]);
    online.submitRun({ name: save.settings.driver, difficulty: save.settings.difficulty, laps: save.settings.laps, time: p.finishTime, bestLap: p.bestLap, samples }).then((res) => {
      if (res) {
        ui.toast('TABLOYA GÖNDERİLDİ', 'good', `${save.settings.driver} · ${formatTime(p.finishTime)}`);
        online.loadBoard(save.settings.difficulty, save.settings.laps).then((board) => ui.updateOnlineBoard(board));
      }
    });
  }
}

function showResults() {
  const race = game.race;
  const p = race.player;
  const s = save.settings;
  const subs = {
    1: 'Rüzgârı yakaladın — kupa senin!',
    2: 'Kıl payı! Zafer bir sollama uzaktaydı.',
    3: 'Podyumdasın. Bir dahaki sefere daha yukarı!',
  };
  game.resultsShown = true;
  game.resultsAt = performance.now();
  ui.showResults({
    place: p.place,
    title: p.place === 1 ? 'KAZANDIN!' : `${PLACE_WORDS[p.place] || p.place + '.'} OLDUN`,
    sub: subs[p.place] || 'Bu sefer olmadı. Fren noktalarını öğren, rüzgâr altını kullan.',
    totalTime: p.finishTime,
    bestLap: p.bestLap,
    setup: `${DIFFICULTIES[s.difficulty].label} · ${s.laps} tur`,
    record: game.recordNote,
    reward: raceReward({ place: p.place, laps: s.laps, difficulty: s.difficulty, bestLap: p.bestLap, isRecord: !!game.recordNote }),
  });
  ui.updateResultsTable(race);
  audio.setMusicMode('results');
}

function setPaused(on) {
  if (game.state === 'menu' || game.state === 'loading') return;
  if (game.resultsShown) return;
  game.paused = on;
  ui.showPause(on);
  // Sürekli sesler (motor, rüzgâr…) hemen sussun: sekme gizliyken kare döngüsü çalışmaz
  if (on) audio.update(0, game.race.player.car, [], true);
}

function handleRaceEvents() {
  const race = game.race;
  const ev = race.events;
  const p = race.player;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    if (e.type === 'wall') {
      effects.wallHit(e.car, e.strength);
      if (e.car === p.car) {
        audio.impact(e.strength, e.strength > 7);
        rig.addShake(clamp(e.strength / 16, 0.08, 0.8));
      } else if (Math.hypot(e.car.x - p.car.x, e.car.z - p.car.z) < 45) {
        audio.impact(e.strength * 0.35, false);
      }
    } else if (e.type === 'car') {
      effects.carHit(e.x, (e.a.y + e.b.y) * 0.5, e.z, e.strength);
      if (e.a === p.car || e.b === p.car) {
        audio.impact(e.strength * 0.9, true);
        rig.addShake(clamp(e.strength / 20, 0.06, 0.6));
      } else if (Math.hypot(e.x - p.car.x, e.z - p.car.z) < 40) {
        audio.impact(e.strength * 0.3, true);
      }
    } else if (e.type === 'lap' && e.entry === p) {
      const last = e.lap === race.laps;
      ui.toast(last ? 'SON TUR!' : `TUR ${e.lap}/${race.laps}`, last ? 'warn big' : '', `${formatTime(e.lapTime)}${e.best && p.lapTimes.length > 1 ? ' · en iyi turun' : ''}`);
      if (last) audio.finalLap();
      else audio.lapChime(e.best && p.lapTimes.length > 1);
      if (e.best) ui.flashBest();
    } else if (e.type === 'finish' && e.entry === p) {
      finishRace();
    }
  }
  ev.length = 0;
}

// ---------------------------------------------------------------- girdi
input.onPress((code) => {
  if (game.state === 'loading') return;
  audio.init();
  audio.setVolume(save.settings.volume / 10);
  audio.applyMusic();
  if (code === 'KeyM') {
    audio.setMuted(!audio.muted);
    if (game.state !== 'menu') ui.toast(audio.muted ? 'SES KAPALI' : 'SES AÇIK');
    return;
  }
  if (code === 'KeyF') {
    toggleFullscreen();
    return;
  }
  // Etkin menü
  if (ui.active) {
    if (code === 'Escape' || code === 'KeyP') {
      if (ui.active === 'matchmaking') {
        cancelMatchSearch();
      } else if (ui.active === 'pause') {
        setPaused(false);
        audio.uiNav();
      } else if (ui.active === 'results') {
        audio.uiSelect();
        enterMenu();
      } else if (ui.active === 'garage') {
        audio.uiNav();
        ui.showGarage(false);
      }
      return;
    }
    ui.handleKey(code);
    return;
  }
  switch (game.state) {
    case 'intro':
      if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') beginCountdown();
      else if (code === 'Escape' || code === 'KeyP') setPaused(true);
      break;
    case 'countdown':
    case 'race':
    case 'finish':
      if (code === 'Escape' || code === 'KeyP') {
        setPaused(true);
        audio.uiNav();
      } else if (code === 'KeyC') {
        const name = rig.nextMode();
        save.settings.camera = rig.mode;
        persist();
        ui.camLabel(name);
        rig.snap();
      } else if (code === 'KeyR' && game.state === 'race' && game.resetCooldown <= 0 && !game.race.player.finished) {
        game.race.resetToTrack(game.race.player);
        game.resetCooldown = 1.2;
        game.stuckT = 0;
        rig.snap();
        audio.whoosh();
      } else if ((code === 'Enter' || code === 'NumpadEnter') && game.state === 'finish' && !game.resultsShown) {
        showResults();
      }
      break;
    default:
      break;
  }
});

ui.onMatchmakingCancel(cancelMatchSearch);
ui.el.matchmakingName.value = save.settings.driver;
ui.el.matchmakingName.addEventListener('change', () => {
  save.settings.driver = ui.getMatchmakingName();
  ui.el.matchmakingName.value = save.settings.driver;
  persist();
});

ui.on('nav', () => audio.uiNav());
ui.on('opt', (key, dir) => {
  audio.init();
  changeOption(key, dir);
});
ui.on('act', (name) => {
  // Sonuç ekranı açılır açılmaz gelen (yarıştan kalma) tuş basışı yeni yarış başlatmasın
  if ((name === 'again' || name === 'menu') && game.resultsShown && performance.now() - game.resultsAt < 700) return;
  audio.init();
  audio.setVolume(save.settings.volume / 10);
  audio.uiSelect();
  if (name === 'start' || name === 'again' || name === 'restart') findMatch();
  else if (name === 'garage') ui.showGarage(true);
  else if (name === 'online') {
    ui.showOnline(true);
    ui.setOnlineName(save.settings.driver);
    online.check().then(() => ui.refreshOnlineBoard(save.settings.difficulty, save.settings.laps));
  }
  else if (name === 'board') {
    online.loadBoard(save.settings.difficulty, save.settings.laps).then((board) => ui.updateOnlineBoard(board));
  }
  else if (name === 'ghost') {
    toggleGhost();
  }
  else if (name === 'fullscreen') toggleFullscreen();
  else if (name === 'resume') setPaused(false);
  else if (name === 'menu') enterMenu();
  else if (itemById(name)) garageItemAction(name);
});

// Pencere arka plana geçince yarışı duraklat ve sesi tümüyle durdur
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (game.state === 'race' || game.state === 'countdown' || game.state === 'intro')) setPaused(true);
  if (audio.ready && audio.ctx.suspend) {
    if (document.hidden) audio.ctx.suspend();
    else audio.ctx.resume();
  }
});
// Tam ekrandan Esc ile çıkılınca tarayıcı tuşu oyuna iletmez: yarışı duraklat
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && performance.now() - game.fsToggleAt > 600 && (game.state === 'race' || game.state === 'countdown')) setPaused(true);
});
window.addEventListener('blur', () => {
  if (!TEST && game.state === 'race') setPaused(true);
});
// İlk fare tıklaması da sesi başlatabilsin
window.addEventListener('pointerdown', () => {
  if (game.state !== 'loading') {
    audio.init();
    audio.setVolume(save.settings.volume / 10);
    audio.applyMusic();
  }
});

// ---------------------------------------------------------------- ana döngü
let lastNow = 0;
const camRight = new THREE.Vector3();

function frame(now) {
  requestAnimationFrame(frame);
  if (!lastNow) lastNow = now;
  let dt = (now - lastNow) / 1000;
  lastNow = now;
  if (dt <= 0) return;
  game.fps += (1 / dt - game.fps) * 0.05;
  if (game.state === 'race' && !game.paused) watchPerformance(dt);
  if (dt > 0.1) dt = 0.1;
  game.time += dt;

  const race = game.race;
  const p = race.player;
  const running = !game.paused && game.state !== 'menu';

  // --- Simülasyon
  if (running) {
    if (game.state === 'intro') {
      game.stateT += dt;
    } else if (game.state === 'countdown') {
      updateCountdown(dt);
    } else {
      game.stateT += dt;
    }
    game.acc += dt * game.timeScale;
    let n = 0;
    const maxSteps = 10 * Math.max(1, Math.ceil(game.timeScale));
    while (game.acc >= FIXED_DT && n < maxSteps) {
      if (!p.ai) {
        if (game.state === 'race') applyDriveKeys(p.car, input.state());
        else if (game.state === 'countdown' || game.state === 'intro') {
          // Startı beklerken gaza basınca motor devirlensin
          p.car.throttle = input.is('up') ? 1 : 0;
          p.car.steerInput = 0;
        }
      }
      race.step(FIXED_DT);
      handleRaceEvents();
      game.acc -= FIXED_DT;
      n++;
    }
    if (n === maxSteps) game.acc = 0;
    if (game.resetCooldown > 0) game.resetCooldown -= dt;
    if (game.lightsOffAt > 0 && game.time > game.lightsOffAt) {
      scenery.setStartLights(0);
      game.lightsOffAt = -1;
    }
  }
  const alpha = clamp(game.acc / FIXED_DT, 0, 1);

  // --- Modeller
  for (let i = 0; i < race.entries.length; i++) {
    const car = race.entries[i].car;
    game.models[i].sync(car, alpha, running ? dt : 0);
    // Piste yeni bırakılan araç bir süre çarpışmaz; bunu yanıp sönerek gösterir
    game.models[i].group.visible = !(car.ghost > 0 && Math.floor(game.time * 11) % 2 === 0);
  }

  // --- Online hayaleti
  if (game.ghostModel && game.ghostSamples && game.ghostKey) {
    const inRace = game.state === 'intro' || game.state === 'countdown' || game.state === 'race' || game.state === 'finish';
    if (inRace && !game.paused) {
      const g = online.ghostAt(game.ghostSamples, game.race.time);
      if (g) game.ghostModel.setPose(g.x, g.y, g.z, g.yaw);
    }
  }
  const ghostOn = online.enabled && save.settings.ghostOnline;
  if (ghostOn && !game.autopilot && (game.state === 'countdown' || game.state === 'race') && !game.paused) {
    if (game.race.time - game.ghostLastT > 0.1) {
      const po = playerPose();
      game.ghostArr.push({ t: game.race.time, x: po.x, y: po.y, z: po.z, yaw: po.yaw });
      game.ghostLastT = game.race.time;
    }
  }

  // --- Kamera
  const pose = playerPose();
  if (game.state === 'menu') {
    rig.updateOrbit(dt, pose, pose.yaw + 2.5 + game.time * 0.13, 8.6, 2.1, 40, 1.1);
  } else if (game.paused) {
    /* kamera sabit */
  } else if (game.state === 'intro') {
    if (rig.updateIntro(dt, pose)) beginCountdown();
  } else if (game.state === 'finish') {
    const a = pose.yaw + Math.PI + Math.sin(game.stateT * 0.32) * 2.4 + 0.5;
    rig.updateOrbit(dt, pose, a, 8.6, 2.5, 48);
    if (!game.resultsShown && game.stateT > 3.2) showResults();
  } else {
    rig.updateChase(dt, pose);
  }
  rig.rumble = running && game.state === 'race' ? (p.car.grassFrac * 0.7 + p.car.gravelFrac + p.car.curbFrac * 0.8) * clamp(p.car.speed / 20, 0, 1) : 0;

  nameTags.update(game.models, camera, game.state === 'countdown' || game.state === 'race');

  // --- Dünya
  const fx = Math.sin(pose.yaw);
  const fz = Math.cos(pose.yaw);
  world.setShadowCenter(pose.x + fx * 26, pose.y, pose.z + fz * 26);
  world.update(game.time, camera);
  scenery.update(game.time);
  if (running) effects.update(dt, race.cars, p.car, camera, renderer.domElement.height);

  // --- Ses
  if (audio.ready) {
    const rivals = [];
    if (game.state !== 'menu') {
      camRight.setFromMatrixColumn(camera.matrixWorld, 0);
      for (const e of race.entries) {
        if (e === p) continue;
        const dx = e.car.x - camera.position.x;
        const dz = e.car.z - camera.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 75) continue;
        const inv = 1 / Math.max(1, dist);
        const closing = -((e.car.vx - p.car.vx) * dx + (e.car.vz - p.car.vz) * dz) * inv;
        rivals.push({ car: e.car, dist, pan: (dx * camRight.x + dz * camRight.z) * inv, closing });
      }
      rivals.sort((a, b) => a.dist - b.dist);
      rivals.length = Math.min(3, rivals.length);
    }
    audio.update(dt, game.state === 'menu' ? null : p.car, rivals, game.paused);
  }

  // --- Göstergeler
  if (game.state !== 'menu') updateHUD(dt);

  renderer.render(scene, camera);
}

function updateHUD(dt) {
  const race = game.race;
  const p = race.player;
  const c = p.car;
  if (game.lastPlace && p.place < game.lastPlace && game.state === 'race' && race.time > 1.5) audio.uiChange();
  game.lastPlace = p.place;
  ui.setPlace(p.place);
  ui.setLap(p.lap);
  const total = p.finished ? p.finishTime : race.phase === 'grid' ? 0 : race.time;
  const lapT = p.finished ? p.lastLap : race.phase === 'grid' ? 0 : race.time - p.lapStart;
  ui.setTimes(total, lapT, p.bestLap);
  const rpmFrac = (c.rpm - 800) / (7600 - 800);
  ui.drawTacho(Math.abs(c.vf) * 3.6, rpmFrac, c.gear, c.draft);
  ui.setDraft(c.draft);
  ui.setNitro(c.nitroCharge / 100, c.nitroActive);
  const draftOn = c.draft > 0.45;
  if (draftOn && !game.lastDraftOn) audio.whoosh();
  game.lastDraftOn = draftOn;

  game.hudTick -= dt;
  if (game.hudTick <= 0) {
    game.hudTick = 0.2;
    ui.updateTower(race);
    if (game.resultsShown) ui.updateResultsTable(race);
  }
  ui.drawMinimap(race.entries, p);

  if (game.state === 'race' && !game.paused) {
    ui.setWarn(p.wrongWay > 0.9);
    // Takılma / pist dışı ipucu
    if (race.time > 4 && c.speed < 2.5) game.stuckT += dt;
    else game.stuckT = Math.max(0, game.stuckT - dt * 2);
    if (game.stuckT > 2.5 || p.offTrack > 5 || p.wrongWay > 3) ui.setHint('Piste dönmek için <kbd>R</kbd>');
    else if (game.showControlsHint && race.time < 5) ui.setHint(CONTROLS_HINT);
    else ui.setHint('');
  }
}

// Test ve hata ayıklama için küçük bir pencere
window.yelkovan = {
  game,
  save,
  audio,
  ui,
  input,
  startRace,
  enterMenu,
  setPaused,
  equipItem,
  garageItemAction,
  buildGhost,
  get renderer() {
    return renderer;
  },
  get effects() {
    return effects;
  },
};

boot().catch((err) => {
  console.error(err);
  ui.fatal('Beklenmeyen bir hata oluştu: ' + (err && err.message ? err.message : err));
});
