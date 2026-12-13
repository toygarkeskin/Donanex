<div align="center">

<img src="frontend/public/icon.svg" alt="Donanex logo" width="88">

# Donanex

**English** · [Türkçe](README.tr.md)

**A multi-vendor e-commerce marketplace for computer hardware.**

Vue 3 frontend · Clean Architecture + CQRS backend · own OAuth 2.1 / OIDC server · starts with one command

[![CI](https://github.com/toygarkeskin/Donanex/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/toygarkeskin/Donanex/actions/workflows/ci.yml)
[![CodeQL](https://github.com/toygarkeskin/Donanex/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/toygarkeskin/Donanex/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

</div>

> **Portfolio project — nothing is actually sold.** Payments are simulated (an iyzico integration exists but
> has only been tested against a fake server), e-mails go to a local Mailpit inbox, and demo data is
> fictional. The user interface and most documentation are in Turkish.

## What it does

Several stores sell in one storefront. A customer buys from different stores with **one cart and one
payment**; the order is split into per-store packages that each store prepares, ships, and handles returns
and warranty claims for. A platform administrator approves stores and reconciles commission and payouts.

| Area | Included |
|---|---|
| **Shopping** | Guest checkout with a tracking code, cart merge on sign-up, product variants, coupons, loyalty points, reviews and questions, favorites |
| **Stores** | Product management, CSV import, image upload, order flow, returns (per item), warranty, suppliers, purchase orders, goods receipts, stock ledger, analytics |
| **Platform** | Store approval, roles and permissions, reconciliation, content management, system and security dashboards |
| **Identity** | OAuth 2.1 / OpenID Connect with PKCE, RS256 JWT, rotating refresh tokens, e-mail codes, passkeys, recovery codes, QR device pairing |
| **Mobile** | [Donanex Mobil](https://github.com/toygarkeskin/Donanex-Mobil) (Expo / React Native) uses the same API |

![Home page](docs/screenshots/anasayfa.png)

## Quick start

```bash
node backend/scripts/generate-env.js > .env
docker compose up --build -d
```

The first start creates the schema, roles, a system administrator and demo data.

| What | Address |
|---|---|
| Site | http://localhost:8090 |
| Admin panel | http://localhost:8090/yonetim |
| Store panel | http://localhost:8090/magaza |
| Logs (Seq) | http://localhost:8092 |
| E-mails (Mailpit) | http://localhost:8093 |
| Queues (RabbitMQ) | http://localhost:8094 |
| Health | http://localhost:8090/api/health · `/api/ready` |

Demo accounts (password `Donanex2026Demo`): store owners `teknoloji@`, `oyuncu@`, `komponent@`,
`ekran@donanex.test`; store staff `calisan@donanex.test`; customers `musteri@`, `ahmet@donanex.test`.
Sign-in asks for a 6-digit code — read it in Mailpit. The administrator password is generated on first
start if `.env` does not provide one:

```bash
docker compose exec api cat /app/var/bootstrap-admin.txt
```

## Architecture

```text
 Browser ──► web (nginx: Vue build + /api, /oauth proxy)
                 │
                 ▼
             api (Express 5)   presentation → application → domain
                 │                               ▲
                 │             infrastructure ───┘ (implements the ports)
      ┌──────────┼──────────┬──────────┐
  PostgreSQL   Redis     RabbitMQ     Seq
      │                     ▲
      └── outbox ──► worker ┘ (event relay, e-mail, notifications, scheduled jobs)
```

- **Dependencies point inward.** `domain` depends on nothing; `application` knows only the domain and port
  interfaces; concrete infrastructure is wired in `backend/src/bootstrap/container.ts`.
- **CQRS:** commands and queries have separate handlers. `tests/architecture` fails when a rule is broken.
- **Money** is integer cents. Stock is deducted under row locks; financial and stock ledgers are append-only.
- **Events** are written to a transactional outbox in the same transaction as the data. Publishing is
  confirmed by the broker; failed messages are retried and then dead-lettered. Delivery is at-least-once.
- **Redis is required:** pending sign-in requests live only there.

More (Turkish): [architecture](docs/ARCHITECTURE.md) · [data model](docs/DATA-MODEL.md) ·
[authentication](docs/AUTH.md) · [API](docs/API.md) · [decisions](docs/DECISIONS.md) ·
[payments](docs/ODEME.md) · [all documents](docs/README.md)

```text
backend/src/    domain/ · application/ · infrastructure/ · presentation/ · bootstrap/ · main.ts · worker.ts
frontend/src/   lib/ · stores/ · components/ · layouts/ · views/
```

## Tests

```bash
# Everything: unit, architecture and end-to-end tests with real PostgreSQL, Redis and RabbitMQ
docker compose -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from tests
docker compose -f docker-compose.test.yml down -v

# No infrastructure: unit and architecture tests
cd backend && npm run test:unit

# Frontend
cd frontend && npm run lint && npm test
```

The test stack uses a disposable database and never touches a running system or a real mail server.

## Development

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d   # infrastructure + API (8095)
cd frontend && npm install && npm run dev                              # http://localhost:5173
```

All settings come from `.env`; see [.env.example](.env.example). The server refuses to start with missing
or weak settings. For HTTPS deployment with Caddy see [README.tr.md](README.tr.md#kendi-alan-adınızla-yayına-alma-https)
and complete the checklist in [docs/SECURITY.md](docs/SECURITY.md) first.

## Known limitations

- No real payments are collected.
- No load test and no independent penetration test have been performed.
- The interface is Turkish only.
- Redis is a hard dependency for sign-in.

Open findings: [docs/audit/INITIAL-FINDINGS.md](docs/audit/INITIAL-FINDINGS.md) ·
Next steps: [docs/ROADMAP.md](docs/ROADMAP.md)

## Contributing and license

[CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CHANGELOG.md](CHANGELOG.md) ·
[MIT](LICENSE) © 2026 Toygar Keskin ([@toygarkeskin](https://github.com/toygarkeskin))
