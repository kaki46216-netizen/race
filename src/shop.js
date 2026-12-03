// Ekipman kataloğu + kredi ekonomisi. Saf mantık (saf HTML'e değil, save nesnesine dokunur).
import { PLAYER_COLORS, DIFFICULTIES } from './race.js';

export const CURRENCY_NAME = 'Kredi';
export const CURRENCY_ICON = '◆';

export const SHOP_KINDS = ['paint', 'rim', 'badge'];

export const ITEMS = [
  // ---------------- BOYACAKLAR (paints) ----------------
  { id: 'paint_sunset', kind: 'paint', name: 'Gün Batımı', price: 0, color: 0xff7a1a, trim: 0x1a1a1e, desc: 'Fabrika rengi · Fener Burnu' },
  { id: 'paint_nar', kind: 'paint', name: 'Nar', price: 0, color: 0xc8102e, trim: 0xf2f4f8, desc: 'Kırmızı turkuaz' },
  { id: 'paint_limon', kind: 'paint', name: 'Limon', price: 0, color: 0xf4d21f, trim: 0x1a1a1e, desc: 'Sıcak sarı' },
  { id: 'paint_cam', kind: 'paint', name: 'Çam', price: 0, color: 0x1f8f4e, trim: 0xf2f4f8, desc: 'Ağaç yeme' },
  { id: 'paint_ege', kind: 'paint', name: 'Ege', price: 450, color: 0x1c9bd8, trim: 0xf2f4f8, desc: 'Deniz gözleri' },
  { id: 'paint_lacivert', kind: 'paint', name: 'Lacivert', price: 700, color: 0x1b2a6b, trim: 0xf2c230, desc: 'Gece mavisi' },
  { id: 'paint_morsalkim', kind: 'paint', name: 'Mor Salkım', price: 900, color: 0x8b3fd9, trim: 0xf2f4f8, desc: 'Gece moru' },
  { id: 'paint_inci', kind: 'paint', name: 'İnci', price: 1200, color: 0xeef0f3, trim: 0xff7a1a, desc: 'Işık saati' },
  { id: 'paint_komur', kind: 'paint', name: 'Kömür', price: 600, color: 0x26282e, trim: 0xff7a1a, desc: 'Rüzgar kuyruğu' },
  { id: 'paint_alev', kind: 'paint', name: 'Alev', price: 800, color: 0xff3d00, trim: 0x17181c, desc: 'Kırmızı fırtına' },
  { id: 'paint_turkuaz', kind: 'paint', name: 'Turkuaz', price: 850, color: 0x14c8b4, trim: 0x123c3a, desc: 'Rüzgar yüzü' },
  { id: 'paint_zir', kind: 'paint', name: 'Zümrüt', price: 950, color: 0x0e7a4a, trim: 0x0a2e20, desc: 'Doğa yeşili' },
];

// ---------------- JANÇYALAR (rims) ----------------
export const RIMS = [
  { id: 'rim_silver', kind: 'rim', name: 'Gümüş', price: 0, color: 0x9aa0aa, desc: 'Fabrika jant' },
  { id: 'rim_black', kind: 'rim', name: 'Karbon', price: 250, color: 0x17181b, desc: 'Mat koyu' },
  { id: 'rim_white', kind: 'rim', name: 'Friz', price: 300, color: 0xe8e4da, desc: 'Beyaz' },
  { id: 'rim_red', kind: 'rim', name: 'Pas Rengi', price: 350, color: 0xc8102e, desc: 'Turuncu kızıl' },
  { id: 'rim_teal', kind: 'rim', name: 'Rüzgar', price: 450, color: 0x2ec4b6, desc: 'Turkuaz ışık' },
  { id: 'rim_bronze', kind: 'rim', name: 'Bronz', price: 550, color: 0x0b5f46, desc: 'Meşe ışığı' },
  { id: 'rim_gold', kind: 'rim', name: 'Altın', price: 650, color: 0xe8b54a, desc: 'Oro' },
];

// ---------------- RÖGAR BİRİMLERİ (badges) ----------------
export const BADGES = [
  { id: 'badge_cream', kind: 'badge', name: 'Friz', price: 0, fg: 0x17181c, bg: 0xf4f3ee, desc: 'Krem zemin' },
  { id: 'badge_karbon', kind: 'badge', name: 'Karbon', price: 200, fg: 0x0f1114, bg: 0x2a2c33, desc: 'Karbon' },
  { id: 'badge_altin', kind: 'badge', name: 'Altın', price: 300, fg: 0x17181c, bg: 0xe8b54a, desc: 'Altın rozet' },
  { id: 'badge_neon', kind: 'badge', name: 'Neon', price: 550, fg: 0x062b2b, bg: 0x2ec4b6, desc: 'Neon ışık' },
];

export const CATALOG = [...PAINT_LIST(), ...RIM_LIST(), ...BADGE_LIST()];

function PAINT_LIST() { return ITEMS.filter((i) => i.kind === 'paint'); }
function RIM_LIST() { return RIMS; }
function BADGE_LIST() { return BADGES; }

export function itemById(id) {
  if (!id) return null;
  return CATALOG.find((i) => i.id === id) || null;
}

export function itemsForKind(kind) {
  const list = kind === 'rim' ? RIMS : kind === 'badge' ? BADGES : ITEMS.filter((i) => i.kind === 'paint');
  return list;
}

export function equippedFor(saveObj) {
  const eq = (saveObj && saveObj.equipped) || {};
  const paint = eq.paint || 'paint_sunset';
  const rim = eq.rim || 'rim_silver';
  const badge = eq.badge || 'badge_cream';
  const p = itemById(paint);
  const r = itemById(rim);
  const b = itemById(badge);
  return {
    paint: p && p.kind === 'paint' ? p : itemById('paint_sunset'),
    rim: r && r.kind === 'rim' ? r : itemById('rim_silver'),
    badge: b && b.kind === 'badge' ? b : itemById('badge_cream'),
  };
}

export function defaultOwned(saveObj) {
  const owned = new Set();
  for (const it of CATALOG) if (it.price <= 0) owned.add(it.id);
  const eq = equippedFor(saveObj);
  owned.add(eq.paint.id);
  owned.add(eq.rim.id);
  owned.add(eq.badge.id);
  return owned;
}

export function ownedSet(saveObj) {
  const o = (saveObj && saveObj.owned) || {};
  const arr = Array.isArray(o) ? o : Object.keys(o || {});
  const set = new Set();
  for (const k of arr) if (typeof k === 'string') set.add(k);
  const def = defaultOwned(saveObj);
  for (const k of def) set.add(k);
  return set;
}

export function canBuy(saveObj, id) {
  const it = itemById(id);
  if (!it) return false;
  return ownedSet(saveObj).has(it.id) ? true : (saveObj?.credits || 0) >= it.price;
}

export function buyItem(saveObj, id) {
  const it = itemById(id);
  if (!it || saveObj.credits < it.price) return false;
  saveObj.credits -= it.price;
  const owned = ownedSet(saveObj);
  owned.add(it.id);
  saveObj.owned = Array.from(owned);
  saveObj.equipped[it.kind] = id;
  return true;
}

// Yarış sonrası kredi ödülü (saf fonksiyon; save'e dokunmaz).
export function raceReward({ place, laps, difficulty, bestLap, isRecord }) {
  const diffKey = DIFFICULTIES[difficulty] ? difficulty : 'orta';
  const diffMul = { kolay: 0.8, orta: 1, zor: 1.25, usta: 1.6 }[diffKey] || 1;
  const placeMul = [0, 2, 1.45, 1.2, 1.05, 0.95, 0.85, 0.75, 0.65][Math.max(1, Math.min(place || 1, 8))];
  const base = (50 + laps * 38) * diffMul;
  let credit = Math.max(0, Math.round(base * placeMul));
  if (isFinite(bestLap) && bestLap > 0) credit += 20;
  if (isRecord) credit += 100;
  return credit;
}
