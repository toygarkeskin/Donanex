# Depo envanteri

12 Aralık 2026 tarihli denetim. Temel alınan commit: `7f441d8` (`main`).

## Bileşenler

| Bileşen | Yer | Teknoloji |
|---|---|---|
| API | [`backend/src/main.ts`](../../backend/src/main.ts) | Node ≥ 22, TypeScript, Express 5 |
| Worker (outbox, e-posta, bildirim, bakım) | [`backend/src/worker.ts`](../../backend/src/worker.ts) | RabbitMQ (`amqplib`) |
| Arayüz (vitrin, hesap, mağaza ve yönetim panelleri) | [`frontend/src/`](../../frontend/src) | Vue 3, Pinia, Vite |
| Veritabanı | `backend/src/infrastructure/persistence/postgres/` | PostgreSQL, sıralı migration'lar |
| Önbellek ve hız sınırı | `backend/src/infrastructure/cache/` | Redis |
| Kapsayıcılar | `docker-compose{,.dev,.prod,.test}.yml`, `backend/Dockerfile`, `frontend/Dockerfile` | Kök olmayan kullanıcı, healthcheck |
| CI/CD | [`.github/workflows/`](../../.github/workflows) | CI, CodeQL, sürüm (GHCR imajları) |
| Mobil istemci | [ayrı depo](https://github.com/toygarkeskin/Donanex-Mobil) | Expo / React Native |

## Katmanlar

`domain → application → infrastructure / presentation`, bağlama göre bölünmüş (`catalog`, `identity`, `ordering`,
`stores`, `content`, `support`, `notifications`, `media`, `feedback`, `system`). Komut ve sorgu handler'ları
ayrıdır; kural [`tests/architecture`](../../backend/tests/architecture/architecture.test.ts) ile zorlanır.
Denetim anında 119 `*Command` ve 87 `*Query` sınıfı sayıldı.

## Testler

| Tür | Yer |
|---|---|
| Birim | `backend/tests/unit/` |
| Mimari | `backend/tests/architecture/` |
| Uçtan uca (gerçek PostgreSQL ve Redis, sahte iyzico) | `backend/tests/integration/` |
| Arayüz (Vitest) | `frontend/tests/` |

## Mevcut belgeler

[docs/README.md](../README.md) dizinine bakın. Ayrıca kökte `README`, `CHANGELOG`, `CONTRIBUTING`,
`SECURITY`, `CODE_OF_CONDUCT`, `LICENSE` (MIT) ve [findings.md](history/findings.md) (önceki denetim) vardır.

## GitHub durumu (12 Aralık 2026)

- Depo herkese açık; `main` korumalı, birleşen dal siliniyor, gizli anahtar taraması açık.
- Issue ve PR şablonları, `CODEOWNERS`, Dependabot yapılandırması mevcut.
- `test` ve `uat` dalları `main`in 58 commit gerisinde. Bu denetimde dallara dokunulmadı.

## Referans profillerin incelenmesi

İstenen iki profil yalnızca uygulama örneği olarak incelendi; kod ya da metin alınmadı.

| Profil | Görülen | Donanex'te karşılığı |
|---|---|---|
| [bbesli](https://github.com/bbesli) | Bazı depolarda CHANGELOG, CONTRIBUTING, şablonlar, CI ve sürüm akışı; README'de "bugün ne çalışıyor" bölümü ve ekran görüntüleri | Hepsi var; README'ye "Bilinen sınırlar" bölümü eklendi |
| [abdullahkaragoz](https://github.com/abdullahkaragoz) | İncelenen depolarda README, CHANGELOG, LICENSE; CI ve sürüm görülmedi | Donanex'te karşılığı var |
