# Kurulum ve ilk çalıştırma

Gereken: Docker (Compose ile) ve Node.js 22 ya da üstü.

## Tek komutla

```bash
node backend/scripts/generate-env.js > .env
docker compose up --build -d
```

İlk açılışta şema, roller, sistem yöneticisi ve demo verisi oluşturulur. Site
http://localhost:8090, gelen e-postalar http://localhost:8093 adresindedir.

Demo parolası `Donanex2026Demo`; hesaplar: `teknoloji@`, `oyuncu@`, `komponent@`, `ekran@donanex.test`
(mağaza), `calisan@donanex.test` (çalışan), `musteri@`, `ahmet@donanex.test` (müşteri). Yönetici parolası
`.env` içinde verilmediyse:

```bash
docker compose exec api cat /app/var/bootstrap-admin.txt
```

## Geliştirme kipi

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d   # altyapı + API (8095)
cd frontend && npm install && npm run dev                              # http://localhost:5173
```

Ayarların tamamı `.env` dosyasındadır ([.env.example](../../.env.example)). Eksik ya da zayıf ayarla
sunucu açılmaz. Demo akışı için [demo.md](demo.md).
