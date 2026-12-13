# Proje yapısı

```text
backend/
  src/domain/           iş kuralları; hiçbir şeye bağımlı değil
  src/application/      komut ve sorgular, port arayüzleri
  src/infrastructure/   PostgreSQL, Redis, RabbitMQ, e-posta, ödeme, depolama
  src/presentation/     HTTP uçları
  src/bootstrap/        bağımlılıkların bağlandığı yer (container.ts)
  src/main.ts           API süreci
  src/worker.ts         olay aktarımı, e-posta ve zamanlanmış işler
  tests/                unit/ · architecture/ · integration/
frontend/
  src/                  lib/ · stores/ · components/ · layouts/ · views/
scripts/                yedekleme ve yardımcı betikler
docs/                   belgeler
```

Alanlar (bounded context): catalog, content, feedback, identity, media, notifications, ordering,
stores, support, system. Katman kuralları: [CONTRIBUTING.md](../../CONTRIBUTING.md).
