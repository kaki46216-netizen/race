# Yelkovan — Fener Burnu Kupası

Oluşturuldu: 2026-12-02 · Kaynak: haptonai-5efor-yaris.netlify.app/max/

Oyunun güncel hali (Three.js, tüm içerik kodla üretilir).

## Çalıştırma (yerel)

```bash
node server.mjs
# → http://localhost:4173
```

## Web sitesi olarak yayınlama

`deploy-ready/` klasörü Netlify/Vercel/GitHub Pages gibi bir statik host'a
atılmak üzere hazır halde.

- **Netlify**: netlify.com/drop → `deploy-ready/` klasörünü sürükle.
- **Vercel**: `vercel deploy` (deploy-ready klasörü) veya repo bağlantısı.
- **GitHub Pages**: repo → `gh-pages` dalı olarak.

Not: `deploy-ready/` içinde `/api/*` endpointleri yok; online mod çevrimdışı
(fallback) çalışır, garaj/ekonomi/kozmetik tamamen yerelde çalışır.

## Son güncellemeler (bu oturum)
- Garaj & Mağaza: boya / jant / rogar kataloğu, kredi ekonomisi.
- Online Lig MVP: leaderboard + hayalet rakipleri.
- Nitro (Shift), çarpma sesi distorsiyonu, araç renk düzeltmesi, araba detayları.
- Ultra kalite preset.
