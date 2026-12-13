# Test stratejisi

| Katman | Yer | Altyapı |
|---|---|---|
| Birim | `backend/tests/unit` | yok |
| Mimari | `backend/tests/architecture` | yok |
| Uçtan uca | `backend/tests/integration` | PostgreSQL, Redis, RabbitMQ |
| Arayüz | `frontend` (Vitest) | yok |

```bash
# Arka uç: tamamı, tek kullanımlık veritabanıyla
docker compose -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from tests
docker compose -f docker-compose.test.yml down -v

# Altyapısız
cd backend && npm run test:unit

# Arayüz
cd frontend && npm run lint && npm test
```

Test yığını çalışan bir sisteme ya da gerçek e-posta sunucusuna dokunmaz. Ödeme testleri sahte bir
sunucuya karşı koşar; yük testi ve bağımsız sızma testi yapılmamıştır.
