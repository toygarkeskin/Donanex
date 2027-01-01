<div align="center">

<img src="frontend/public/icon.svg" alt="Donanex logo" width="88">

# Donanex

**A multi-vendor marketplace for computer hardware, built the way a real shop would need it.**

Many stores · one cart · one payment · every package tracked, returned and reconciled per store.

**English** · [Türkçe](README.tr.md)

[![CI](https://github.com/toygarkeskin/Donanex/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/toygarkeskin/Donanex/actions/workflows/ci.yml)
[![CodeQL](https://github.com/toygarkeskin/Donanex/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/toygarkeskin/Donanex/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Status: portfolio](https://img.shields.io/badge/status-portfolio%20project-yellow.svg)](docs/roadmap.md)
[![Node](https://img.shields.io/badge/node-%E2%89%A5%2022-lightgrey.svg)](#building-from-source)

</div>

---

> **Project status: it runs, and nothing is sold.** The shop, the store panel, the
> admin panel and the authorisation server work end to end and are covered by
> tests against real PostgreSQL, Redis and RabbitMQ. Payments are simulated; the
> iyzico marketplace integration exists but has only been exercised against a
> fake server. A basic load and intrusion check has been run locally
> ([results](docs/audit/LOAD-AND-SECURITY-CHECK.md)); there has been no independent penetration test.
> [What works, and what does not](#what-works-today) is the honest table; the
> [roadmap](docs/roadmap.md) is where the rest sits.
>
> Do not put it in front of real customers before working through the
> [hardening list](docs/security/hardening.md).

## What is Donanex?

Donanex is an e-commerce marketplace where several hardware stores sell in one
storefront. A customer fills one cart from different stores and pays once; the
order splits into per-store packages that each store prepares, ships and takes
back on its own. A platform administrator approves stores and reconciles
commission and payouts.

It is built around three commitments:

1. **The rules live on the server.** Permissions, stock, refund amounts and who
   may write a review are all decided by the API. Bypassing the interface does
   not bypass a rule.
2. **No event is lost.** Notifications and e-mails are written to a transactional
   outbox together with the data, then relayed through RabbitMQ. Delivery is
   retried and finally dead-lettered. *It is at-least-once: the same e-mail can
   arrive twice.*
3. **Architecture that tests enforce.** Clean Architecture with CQRS; a layering
   mistake fails the build rather than a code review.

## Screenshots

<p align="center">
  <img src="docs/images/anasayfa.png" alt="The home page with the category slider and product categories" width="100%">
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/urun-detay.png" alt="A product page with the variant picker, price, stock and seller"></td>
    <td width="50%"><img src="docs/images/magazalar.png" alt="The list of approved stores and the site footer"></td>
  </tr>
  <tr>
    <td align="center">A product page: variants, price, stock and who sells it</td>
    <td align="center">Approved stores</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/magaza-analitik.png" alt="Store analytics with net sales, best sellers and categories"></td>
    <td width="50%"><img src="docs/images/hesap-guvenlik.png" alt="The security centre with a score, open sessions and remote sign-out"></td>
  </tr>
  <tr>
    <td align="center">Store panel: analytics</td>
    <td align="center">Security centre: score, open sessions, remote sign-out</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/hesap-siparisler.png" alt="A customer's orders with package count, status and total"></td>
    <td width="50%"><img src="docs/images/koyu-tema-urunler.png" alt="The product list in the dark theme"></td>
  </tr>
  <tr>
    <td align="center">A customer's orders</td>
    <td align="center">Dark theme, available in every role</td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/telefon-anasayfa.png" alt="The home page at phone width" width="260">
</p>

The pictures are taken from the running demo, on invented data, by
[`scripts/readme-ekran-goruntuleri.cjs`](scripts/readme-ekran-goruntuleri.cjs).

## What works today

The middle column is what a user can do in a running build. The right column is
what is still missing.

| Area | Works now | Not built yet |
|---|---|---|
| **Shopping** | Guest checkout with a tracking code, cart merge on sign-up, search and filters, product variants, favourites with price-drop and back-in-stock notices, reviews with photos, product questions | Product comparison |
| **Orders** | One payment split into per-store packages, cancellation, per-item returns within 14 days, warranty claims for 2 years | Exchanges started by the customer |
| **Money** | Integer cents, store coupons, loyalty points, 10% commission, payouts and reconciliation | Automatic refund of a double charge |
| **Payments** | Simulated provider; iyzico checkout form, signed webhook and marketplace split against a fake server | **A verified run against the iyzico sandbox** |
| **Store panel** | Products, CSV import, image upload, order flow, returns, warranty, suppliers, purchase orders, goods receipts, bulk price changes, stock ledger, analytics, staff | — |
| **Platform** | Store approval, roles and permissions, content management, media library, maintenance mode, system dashboard with failed messages, backup status and admin alerts, security dashboard, risk review | — |
| **Identity** | OAuth 2.1 / OIDC with PKCE, RS256 JWT, rotating refresh tokens, e-mail codes, authenticator app (TOTP), passkeys, recovery codes, QR device pairing | — |
| **Privacy** | AES-256-GCM field encryption, encrypted backups, personal data export, account deletion | Independent security review |
| **Interface** | Turkish, light and dark themes, usable at 390 px | English interface |
| **Mobile** | [Donanex Mobil](https://github.com/toygarkeskin/Donanex-Mobil) (Expo / React Native): the whole shopping flow on the same API | Store and admin panels |

## Platform support

Everything runs in containers, so the host only needs Docker. CI builds and tests
on Linux; day-to-day development happens on Windows. Node 22 or later is needed
to generate `.env` and to work on the code outside containers.

## Installing

```bash
node backend/scripts/generate-env.js > .env
docker compose up --build -d
```

The first start creates the schema, roles, a system administrator and demo data.

| What | Address |
|---|---|
| **Shop** | http://localhost:8090 |
| Admin panel | http://localhost:8090/yonetim |
| Store panel | http://localhost:8090/magaza |
| **E-mails (Mailpit)** | http://localhost:8093 |
| Logs (Seq) | http://localhost:8092 |
| Queues (RabbitMQ) | http://localhost:8094 |
| Health | http://localhost:8090/api/health · `/api/ready` |

Demo accounts, all with the password `Donanex2026Demo`: store owners
`teknoloji@`, `oyuncu@`, `komponent@`, `ekran@donanex.test`; staff
`calisan@donanex.test`; customers `musteri@`, `ahmet@donanex.test`. Sign-in asks
for a 6-digit code, which you read in Mailpit. The administrator password is
generated on first start unless `.env` provides one:

```bash
docker compose exec api cat /app/var/bootstrap-admin.txt
```

Tagged releases also publish `donanex-api` and `donanex-web` images to the GitHub
Container Registry.

## Architecture at a glance

```
┌──────────────────────────────────────────────────────────┐
│  web   nginx: the Vue 3 build, /api and /oauth proxy      │
└───────────────────────────┬──────────────────────────────┘
                            │  HTTP + JSON
┌───────────────────────────┴──────────────────────────────┐
│  api   Express 5                                          │
│                                                           │
│  presentation     routes, authentication, rate limits     │
│  application      commands, queries, ports                │
│  domain           money, ordering, stock, access policy   │
│  infrastructure   implements the ports                    │
│    ├─ PostgreSQL  row locks, append-only ledgers, outbox  │
│    ├─ Redis       cache, rate limits, notifications      │
│    ├─ RabbitMQ    events                                  │
│    └─ Seq         structured logs                         │
└───────────────────────────┬──────────────────────────────┘
                            │  outbox
┌───────────────────────────┴──────────────────────────────┐
│  worker   event relay, e-mail, notifications, jobs        │
└──────────────────────────────────────────────────────────┘
```

Dependencies point inward: `domain` knows nothing, `application` knows only the
domain and its ports, and concrete infrastructure is wired in one place,
`backend/src/bootstrap/container.ts`. Read the full design in
[docs/architecture/overview.md](docs/architecture/overview.md).

## Why its own authorisation server?

Because identity was part of what the project set out to learn: PKCE, token
rotation, theft detection and passkeys are easy to use and easy to get wrong.
The reasoning, including what was given up, is recorded in
[ADR-0001](docs/architecture/decisions/0001-kendi-yetkilendirme-sunucumuz-sosyal-giris-degil.md).

## Documentation

The documents in [`docs/`](docs/) are mostly in Turkish. Where a document and the
code disagree about what exists, the code is what you get.

| Document | What it covers |
|---|---|
| [Documentation map](docs/README.md) | Where to start and what is where |
| [Architecture overview](docs/architecture/overview.md) | Layers, CQRS, event flow |
| [Architecture decisions](docs/architecture/decisions/README.md) | ADRs: every significant choice and its trade-offs |
| [Data model](docs/architecture/data-model.md) | Tables and relationships |
| [Threat model](docs/security/threat-model.md) | What is defended against, and what is not |
| [Authentication](docs/security/authentication.md) | OAuth 2.1 flows, token lifetimes, roles |
| [HTTP API](docs/development/api.md) | Endpoints, permissions, errors |
| [Payments](docs/features/payments.md) | iyzico marketplace, commission, payouts |
| [Roadmap](docs/roadmap.md) | What shipped, and what comes next |
| [Getting started](docs/development/getting-started.md) | Setup and development mode |
| [Glossary](docs/glossary.md) | Terms used throughout the docs |

## Building from source

You need **Docker** and **Node 22+**.

```bash
git clone https://github.com/toygarkeskin/Donanex.git
cd Donanex
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d   # infrastructure + API (8095)
cd frontend && npm install && npm run dev                              # http://localhost:5173
```

All settings come from `.env`; see [.env.example](.env.example). The server
refuses to start with missing or weak settings. For HTTPS with Caddy see
[README.tr.md](README.tr.md#kendi-alan-adınızla-yayına-alma-https).

### Checks

```bash
docker compose -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from tests
docker compose -f docker-compose.test.yml down -v
cd backend && npm run typecheck && npm run test:unit
cd frontend && npm run lint && npm test && npm run build
```

The test stack uses a disposable database and never touches a running system or a
real mail server.

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); the
[code of conduct](CODE_OF_CONDUCT.md) applies, and changes are listed in the
[changelog](CHANGELOG.md).

If you believe you have found a security vulnerability, please **do not** open a
public issue. Follow [SECURITY.md](SECURITY.md) instead.

## Licence

Donanex is licensed under the [MIT License](LICENSE) © 2026 Toygar Keskin
([@toygarkeskin](https://github.com/toygarkeskin)).
