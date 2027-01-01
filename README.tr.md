<div align="center">

<img src="frontend/public/icon.svg" alt="Donanex logosu" width="88">

# Donanex

**Gerçek bir mağazanın ihtiyaçlarına göre kurulmuş, çok satıcılı teknoloji pazaryeri.**

Çok mağaza · tek sepet · tek ödeme · her paket mağaza bazında izlenir, iade edilir, mutabakata girer.

[English](README.md) · **Türkçe**

[![CI](https://github.com/toygarkeskin/Donanex/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/toygarkeskin/Donanex/actions/workflows/ci.yml)
[![CodeQL](https://github.com/toygarkeskin/Donanex/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/toygarkeskin/Donanex/actions/workflows/codeql.yml)
[![Sürüm](https://img.shields.io/github/v/release/toygarkeskin/Donanex?label=s%C3%BCr%C3%BCm)](https://github.com/toygarkeskin/Donanex/releases)
[![Lisans: MIT](https://img.shields.io/badge/lisans-MIT-blue.svg)](LICENSE)
[![Durum: portföy projesi](https://img.shields.io/badge/durum-portf%C3%B6y%20projesi-yellow.svg)](#proje-durumu)
[![Node](https://img.shields.io/badge/node-%E2%89%A5%2022-lightgrey.svg)](#hızlı-başlangıç)

</div>

---

## Proje durumu

> **Çalışıyor, ama hiçbir şey satılmıyor.** Vitrin, mağaza paneli, yönetim paneli ve yetkilendirme sunucusu
> uçtan uca çalışır ve gerçek PostgreSQL, Redis ve RabbitMQ ile test edilir. Ödemeler benzetimdir; iyzico
> pazaryeri bağlantısı yalnızca sahte sunucuya karşı denendi. Yerelde temel bir yük ve sızma denemesi yapıldı
> ([sonuçlar](docs/audit/LOAD-AND-SECURITY-CHECK.md)); bağımsız sızma testi yapılmadı.
> Neyin çalıştığı, neyin çalışmadığı [aşağıdaki tabloda](#ne-çalışıyor-ne-henüz-yok); sıradakiler
> [yol haritasında](docs/roadmap.md).
>
> [Yayın öncesi listeyi](docs/security/hardening.md) tamamlamadan gerçek müşteriye açmayın. Yasal
> sayfalardaki şirket bilgileri gerçek satışa geçilene kadar boştur
> ([ayrıntı](docs/operations/legal-info.md)).

## Donanex nedir?

Donanex, birden çok mağazanın tek vitrinde satış yaptığı bir teknoloji pazar yeridir. Müşteri farklı
mağazalardan ürün alır ve **bir kez öder**; sipariş mağaza paketlerine bölünür, her mağaza kendi paketini
hazırlar, kargolar, iade ve garanti taleplerini yönetir. Platform yöneticisi mağazaları onaylar, komisyonu
ve hakedişi mutabakatta görür.

Üç ilke üzerine kuruludur:

1. **Kurallar sunucudadır.** Yetki, stok, iade tutarı ve yorum hakkı API'de denetlenir. Arayüz atlansa da
   kural çiğnenemez.
2. **Hiçbir olay kaybolmaz.** Bildirim ve e-postalar veriyle aynı işlemde *outbox*'a yazılır, RabbitMQ
   üzerinden işlenir; işlenemeyen mesaj yeniden denenir, sonra ölü mektup kuyruğuna alınır. *Teslim en az bir
   kezdir: aynı e-posta iki kez gidebilir.*
3. **Mimariyi testler zorlar.** Temiz mimari ve CQRS; katman hatası kod incelemesine kalmaz, derlemede kırılır.

## Ekran görüntüleri

<p align="center">
  <img src="docs/images/anasayfa.png" alt="Ana sayfa: kategori slaytı ve ürün kategorileri" width="100%">
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/urun-detay.png" alt="Ürün sayfası: varyant seçici, fiyat, stok ve satıcı bilgisi"></td>
    <td width="50%"><img src="docs/images/magazalar.png" alt="Onaylı mağazalar ve sayfa altlığı"></td>
  </tr>
  <tr>
    <td align="center">Ürün sayfası: varyant, fiyat, stok, satıcı</td>
    <td align="center">Onaylı mağazalar</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/magaza-analitik.png" alt="Mağaza analitiği: net satış, en çok satanlar ve kategoriler"></td>
    <td width="50%"><img src="docs/images/hesap-guvenlik.png" alt="Güvenlik merkezi: güvenlik puanı, açık oturumlar ve uzaktan kapatma"></td>
  </tr>
  <tr>
    <td align="center">Mağaza paneli: analitik (en çok satanlar, kategoriler)</td>
    <td align="center">Güvenlik merkezi: puan, açık oturumlar, uzaktan kapatma</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/hesap-siparisler.png" alt="Müşterinin siparişleri: paket sayısı, durum ve tutar"></td>
    <td width="50%"><img src="docs/images/koyu-tema-urunler.png" alt="Ürün listesi, koyu tema"></td>
  </tr>
  <tr>
    <td align="center">Müşteri hesabı: siparişler</td>
    <td align="center">Koyu tema (her rolde açık / koyu geçiş)</td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/telefon-anasayfa.png" alt="Telefon genişliğinde ana sayfa" width="260">
</p>
<p align="center"><sub>390 px'te her ekran taşmadan çalışır · mobil uygulama: <a href="https://github.com/toygarkeskin/Donanex-Mobil">Donanex Mobil</a></sub></p>

Görüntüler çalışan demodan, kurgusal demo verisiyle
[`scripts/readme-ekran-goruntuleri.cjs`](scripts/readme-ekran-goruntuleri.cjs) betiğiyle alınır.

## Ne çalışıyor, ne henüz yok

Orta sütun çalışan sürümde yapılabilenler, sağ sütun eksik olanlardır. Ayrıntılı liste
[aşağıda](#neler-çalışıyor).

| Alan | Çalışıyor | Henüz yok |
|---|---|---|
| **Alışveriş** | Üyeliksiz sipariş, sepet taşıma, arama ve filtre, varyant, favoriler (indirim ve stok bildirimli), fotoğraflı yorum, soru | Ürün karşılaştırma |
| **Sipariş** | Tek ödeme, mağaza paketleri, iptal, 14 gün içinde kalem kalem iade, 2 yıl garanti | Müşterinin başlattığı değişim |
| **Para** | Kuruş hesabı, mağaza kuponu, sadakat puanı, %10 komisyon, hakediş, mutabakat | Çift tahsilatta otomatik iade |
| **Ödeme** | Benzetim; iyzico formu, imzalı webhook ve pazaryeri (sahte sunucuya karşı) | **iyzico sandbox doğrulaması** |
| **Mağaza paneli** | Ürün, CSV aktarma, görsel, sipariş, iade, garanti, tedarikçi, satın alma, mal kabul, toplu fiyat, stok defteri, analitik, çalışan | — |
| **Platform** | Mağaza onayı, rol ve izin, içerik, medya, bakım modu, takılan mesaj ve yedek durumunu gösteren sistem panosu, yönetici uyarıları, güvenlik panosu, risk incelemesi | — |
| **Kimlik** | OAuth 2.1 / OIDC, PKCE, e-posta kodu, doğrulama uygulaması (TOTP), passkey, kurtarma kodları, QR ile eşleştirme | — |
| **Gizlilik** | Alan şifreleme, şifreli yedek, veri dökümü, hesap silme | Bağımsız güvenlik incelemesi |
| **Arayüz** | Türkçe, açık ve koyu tema, 390 px'te kullanılabilir | İngilizce arayüz |

## Platform desteği

Her şey konteynerde çalışır; bilgisayarda Docker yeterlidir. CI Linux'ta derler ve test eder, günlük
geliştirme Windows'ta yapılır. `.env` üretmek ve konteyner dışında kod çalıştırmak için Node 22+ gerekir.

---

## Hızlı başlangıç

```bash
node backend/scripts/generate-env.js > .env
docker compose up --build -d
```

İlk açılış şemayı kurar, rolleri eşitler, sistem yöneticisini oluşturur ve demo verisini ekler.

| Ne | Adres |
|---|---|
| **Site** | http://localhost:8090 |
| Yönetim paneli | http://localhost:8090/yonetim |
| Mağaza paneli | http://localhost:8090/magaza |
| Günlükler (Seq) | http://localhost:8092 |
| **E-postalar (Mailpit)** | http://localhost:8093 |
| Kuyruklar (RabbitMQ) | http://localhost:8094 |
| API sağlık | http://localhost:8090/api/health · `/api/ready` |
| OIDC keşif | http://localhost:8090/.well-known/openid-configuration |

### Giriş bilgileri

**Sistem yöneticisi** ilk açılışta oluşturulur. Parola `.env` içinde verilmediyse rastgele üretilir ve
konteyner içindeki bir dosyaya yazılır (konsolda yalnızca e-posta ve dosyanın yeri görünür; günlüklerde parola kalmasın diye):

```bash
docker compose logs api | grep -A6 "SİSTEM YÖNETİCİSİ"
docker compose exec api cat /app/var/bootstrap-admin.txt
```

**Demo hesapları** (hepsinin parolası `Donanex2026Demo`):

| Rol | E-posta |
|---|---|
| Mağaza Sahibi | `teknoloji@donanex.test`, `oyuncu@donanex.test`, `komponent@donanex.test`, `ekran@donanex.test` |
| Mağaza Çalışanı | `calisan@donanex.test` |
| Müşteri | `musteri@donanex.test`, `ahmet@donanex.test` |

Demoyu nasıl göstereceğiniz: [docs/development/demo.md](docs/development/demo.md)

---

## Neler çalışıyor

**Kayıtsız kullanıcı (misafir)**
- Ürünleri gezer, arar, filtreler
- **Sepete ekler** — sepet sunucuda tutulur, çerezde yalnızca kimliği taşınır
- **Kayıt olmadan sipariş verir**, tek kullanımlık takip koduyla siparişini izler
- Destek talebi açar
- Her adımda kayıt olmanın faydası hatırlatılır, ama hiçbir yerde zorunlu tutulmaz

**Kayıt olduğunda sepeti kaybolmaz.** Misafir sepeti hesaba taşınır; aynı ürün iki sepette de
varsa adetler toplanır.

**Müşteri** — **favoriler** (kalp, Hesabım → Favorilerim), ödeme adımında mağaza kuponu, kişisel veri dökümü (Ayarlar → Verilerim, JSON), hesap silme (kişisel veri hemen, mali kayıt 10 yıl), sipariş geçmişi, sipariş iptali, teslimden sonra 14 gün içinde iade talebi, 2 yıl içinde garanti (arıza) bildirimi, adres defteri, Ayarlar (ad ve telefon, e-posta
doğrulama bağlantısını yeniden gönderme, parola, iki adımlı doğrulama, passkey, tek kullanımlık **kurtarma kodları**, **QR ile cihaz eşleştirme** (yeni cihazdaki girişi telefondan sayı eşleştirerek onaylama); telefon ve adresler veritabanında AES-256-GCM ile şifreli, yedekler şifreli ([encryption.md](docs/security/encryption.md)); müşteri, mağaza ve
yönetim panelinde aynı sayfa),
güvenlik merkezi (açık oturumlar ve uzaktan kapatma, güvenlik puanı, son güvenlik olayları,
yeni cihazdan giriş bildirimi),
parola sıfırlama, destek talepleri, fotoğraflı ürün yorumu, ürün sorusu

**Giriş** — parola ve ardından e-postaya gelen 6 haneli kod; "bu cihazı 30 gün hatırla"
seçilirse o cihazda kod bir daha sorulmaz. **Passkey** ile parola ve kod olmadan, parmak izi / yüz
tanıma / cihaz PIN'iyle giriş (her cihaz ayrı passkey; Ayarlar'dan eklenir, adlandırılır, silinir)

**Telefon uygulaması** — [Donanex Mobil](https://github.com/toygarkeskin/Donanex-Mobil)
(Expo / React Native) aynı API'yle alışverişin tamamını yapar: ürünler, sepet, sipariş, ödeme,
siparişlerim, bildirimler. Mağaza ve yönetim panelleri web'de kalır.

**Mağaza Sahibi / Çalışanı** — **satış fiyatı geçmişi** (her değişiklik kaydedilir, anormal düşüş/artış uyarısı), kendi mağazasının panosu, ürün ekleme/düzenleme/arşivleme,
**CSV ile toplu ürün aktarma** (önizlemeli, satır satır doğrulamalı), **panelden görsel yükleme**
(PNG/JPEG/WebP, 2 MB), kendi paketlerinin sipariş akışı, kargo bilgileri, **iadeler** (onay / gerekçeli ret, ürün geri gelince kalem kalem "yeniden satılabilir / hasarlı", yalnızca satılabilir olan stoğa döner, değiştirilemez para iadesi kaydı), **garanti talepleri** (kabul / gerekçeli ret; onarım, stoktan düşen değişim ya da para iadesi), **gerçek ödeme** (iyzico ödeme formu web ve mobilde; sonuç sağlayıcıya sorulur, imzalı webhook, iadeler sağlayıcıya çift iadesiz iletilir; **pazaryeri**: mağaza ödeme hesabı, kalem başına mağaza payı bölünür, hakediş iade süresi dolunca onaylanır; ayrıntı docs/features/payments.md), **analitik** (en çok satanlar, kategoriler, iade oranı, stok tükenme tahmini; müşteri yalnızca sayılır), **ürün varyantları** (her varyant ayrı SKU, stok ve fiyat; vitrinde tek kart ve seçici), **risk incelemesi** (yönetim: açıklanabilir sinyallerle puan, otomatik engelleme yok; mağaza yalnızca seviyeyi görür), **mutabakat** (günlük satış, indirim, iadeler, %10 komisyon ve hakediş; tutarsızlık denetimi), **mal kabul** (tedarikçi, faturalı stok girişi, alış fiyatı geçmişi ve brüt kâr payı), **kuponlar** (yüzde ya da sabit tutar, en az sepet, süre, toplam ve kişi başı sınır; indirimi mağaza karşılar), ürün başına **stok geçmişi** (her değişim nedeniyle, yalnızca eklenen defter ve mutabakat), çalışan yönetimi,
destek talepleri

**Her rolde** — üst menüdeki tek düğmeyle **açık/koyu tema**; tercih tarayıcıda saklanır,
ilk ziyarette işletim sistemi ayarı kullanılır.

**Sistem Yöneticisi** — **bakım modu** (açıkken gezinme sürer, sepet ve sipariş geçici kapanır), genel pano ve 14 günlük grafik, **sistem izleme** (veritabanı/önbellek/worker sağlığı, bekleyen olaylar, uç başına istek süreleri, maskeli ve gruplu sunucu/tarayıcı hataları), **güvenlik panosu** (hatalı giriş sayıları, hedef alınan hesaplar, deneme yapan IP'ler, aranabilir güvenlik olayları, bir hesabın bütün oturumlarını uzaktan kapatma), mağaza başvuru onayı, mağaza askıya alma,
kullanıcı ve rol yönetimi, tüm siparişler, tüm destek talepleri

---

## Mimari

```text
                 ┌──────────────────────────────────────────────┐
 Tarayıcı ──────►│ web (nginx)  Vue derlemesi + /api, /oauth proxy│
                 └───────────────┬──────────────────────────────┘
                                 ▼
                 ┌──────────────────────────────────────────────┐
                 │ api  (Express 5)                             │
                 │   presentation → application → domain        │
                 │                     ▲                        │
                 │   infrastructure ───┘ (portları uygular)     │
                 └──┬────────────┬───────────┬─────────┬────────┘
                    ▼            ▼           ▼         ▼
                 Postgres      Redis      RabbitMQ    Seq
                    ▲                        ▲
                    │   outbox ──────────────┘
                    └───────── worker (olay aktarımı, e-posta, bildirim, bakım)
```

**Bağımlılık yönü içeri doğrudur.** `domain` hiçbir şeye bağımlı değildir; `application` yalnızca
`domain`'e ve port sözleşmelerine bakar; somut altyapı (PostgreSQL, Redis, RabbitMQ, SMTP) yalnızca
`bootstrap/container.js` içinde bağlanır.

**CQRS:** yazma (komut) ve okuma (sorgu) senaryoları ayrı handler'larda.
Komut handler'ı read model'e, sorgu handler'ı unit of work'e dokunamaz.

Bu kuralların hiçbiri yalnızca belgede yazmaz: `tests/architecture` kuralı çiğneyen kodda kırılır.

Ayrıntılar: [docs/architecture/overview.md](docs/architecture/overview.md) · [docs/architecture/data-model.md](docs/architecture/data-model.md) ·
[docs/security/authentication.md](docs/security/authentication.md) · [docs/development/api.md](docs/development/api.md) · [docs/architecture/decisions/](docs/architecture/decisions/README.md) ·
[docs/operations/backup.md](docs/operations/backup.md) ·
[docs/development/mobile-testing.md](docs/development/mobile-testing.md)

### Klasörler

```text
backend/src/
├── domain/              saf iş kuralları — bağımlılığı yok
│   ├── shared/          Money, guards, hatalar, olaylar
│   ├── identity/        AccessPolicy, Role, Permission, User, OAuthClient
│   ├── catalog/  stores/  ordering/  support/
├── application/         kullanım senaryoları (CQRS)
│   ├── shared/          cqrs/bus.js, ports.js, registry.js
│   └── <bağlam>/
│       ├── index.js     bağlamın dışa açık yüzü + handler kaydı
│       ├── commands/<Senaryo>.js
│       └── queries/<Senaryo>.js
├── infrastructure/      portların somut karşılıkları
│   ├── persistence/postgres/   UnitOfWork, repository'ler, read model'ler, migration'lar
│   ├── security/        RS256 jeton, scrypt, PKCE, opak jetonlar
│   ├── cache/  messaging/  logging/  mail/  notifications/  support/
├── presentation/http/   Express uygulaması, rotalar, ara katmanlar
├── bootstrap/           composition root, ilk kurulum, zamanlanmış işler
├── main.js              API süreci
└── worker.js            outbox aktarımı, e-posta ve bildirim tüketicileri, bakım

frontend/src/
├── lib/                 api istemcisi, OAuth/PKCE, biçimlendirme
├── stores/              Pinia (oturum, sepet, bildirim)
├── components/  layouts/
└── views/               shop/ · auth/ · account/ · store/ · admin/
```

---

## Hazır imajlar

Her sürümde (`v*` etiketi) iki imaj GitHub Container Registry'ye gönderilir; gizli değer içermezler,
ayarlar çalışma anında ortam değişkeninden gelir:

```bash
docker pull ghcr.io/toygarkeskin/donanex-api:latest   # API ve Worker (worker: node dist/worker.js)
docker pull ghcr.io/toygarkeskin/donanex-web:latest   # vitrin ve paneller (nginx)
```

---

## Testler

```bash
# Tamamı: birim + mimari + gerçek PostgreSQL/Redis/RabbitMQ ile uçtan uca
docker compose -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from tests
docker compose -f docker-compose.test.yml down -v

# Altyapısız: yalnızca birim ve mimari testleri
cd backend && npm run test:unit
```

**421 arka uç testi** (13 Aralık 2026) ve ayrıca arayüz testleri: gerçek PostgreSQL, Redis ve RabbitMQ ile testler, birim testleri ve mimari testleri.
Tek kullanımlık veritabanı kullanılır; gerçek veriye, çalışan sisteme ve gerçek SMTP'ye dokunulmaz.

Testler yalnızca "mutlu yol"u değil, güvenlik sınırlarını da kontrol eder: eş zamanlı sipariş,
jeton hırsızlığı tespiti, mağazalar arası erişim, CSRF, SQL enjeksiyonu, hız sınırı.

---

## Bilinen sınırlar

- Gerçek tahsilat yapılmaz; iyzico bağlantısı yalnızca sahte sunucuyla test edildi.
- Bağımsız sızma testi yapılmadı; yük yalnızca yerelde denendi. Arayüz yalnızca Türkçedir.
- Redis kapalıyken giriş çalışır; deneme sınırları o sürede süreç başına sayılır.
- Sıradaki işler: [docs/roadmap.md](docs/roadmap.md)

Denetim özeti: [docs/audit/RELEASE-READINESS.md](docs/audit/RELEASE-READINESS.md)

---

## Geliştirme (Docker olmadan arayüz)

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d   # altyapı + API (8095)
cd frontend && npm install && npm run dev                              # Vite → http://localhost:5173
```

`docker-compose.dev.yml` ayrıca PostgreSQL'i 5434, Redis'i 6380 portundan bu bilgisayara açar.

---

## Ayarlar

Tüm ayarlar `.env` dosyasından okunur; örnekler ve açıklamalar
[.env.example](.env.example) içindedir. **Sunucu eksik ya da zayıf ayarlarla başlamayı reddeder** —
yanlış yapılandırılmış bir sistemin sessizce çalışmasındansa durup nedenini söylemesi yeğdir.

Canlı ortam için zorunlu olanlar: `COOKIE_SECURE=true`, `PAYMENTS_MODE` benzetim dışı,
`SEED_DEMO_DATA=false`, `PUBLIC_URL=https://…`.

---

## Kendi alan adınızla yayına alma (HTTPS)

Üretim katmanı önüne **Caddy** koyar; sertifikayı Let's Encrypt'ten kendisi alır ve süresi dolmadan
yeniler. HTTP'den HTTPS'ye yönlendirme ve HSTS otomatiktir — elle sertifika kopyalamazsınız.

**Sizin yapmanız gerekenler:**

1. Alan adı alın, **A kaydını** sunucunuzun IP'sine yöneltin.
2. Sunucuda **80 ve 443** portlarını açın (Caddy doğrulamayı bu portlardan yapar).
3. `.env.production.example` dosyasındaki satırları `.env` içine taşıyın: `DOMAIN`, `ACME_EMAIL`,
   `PUBLIC_URL=https://alanadiniz.com`, `COOKIE_SECURE=true`, `SEED_DEMO_DATA=false`.
4. Tüm gizli değerleri yenileyin: `node backend/scripts/generate-env.js`.

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Bu katmanda web konteynerinin kendi portu kapanır; siteye yalnızca HTTPS üzerinden girilir. Gözlem
arayüzleri (Seq, Mailpit, RabbitMQ) dışarı hiç açılmaz — onlara SSH tüneliyle bağlanılır:

```bash
ssh -L 8092:localhost:8092 kullanici@sunucu
```

> **Ödeme hâlâ benzetimdir.** Gerçek bir sağlayıcı bağlanmadan üretim yapılandırması ödemeyi
> reddeder: sipariş verilir, ödenemez. Ayrıntı: [docs/security/hardening.md](docs/security/hardening.md)

## Belgeler

| Konu | Belge |
|---|---|
| Mimari ve katmanlar | [docs/architecture/overview.md](docs/architecture/overview.md) |
| Veri modeli | [docs/architecture/data-model.md](docs/architecture/data-model.md) |
| Kimlik ve yetkilendirme | [docs/security/authentication.md](docs/security/authentication.md) |
| HTTP API | [docs/development/api.md](docs/development/api.md) |
| Alınan kararlar ve gerekçeleri | [docs/architecture/decisions/](docs/architecture/decisions/README.md) |
| Güvenlik denetimi ve yayın öncesi liste | [docs/security/hardening.md](docs/security/hardening.md) |
| Ödeme ve pazaryeri (iyzico) | [docs/features/payments.md](docs/features/payments.md) |
| Alan şifreleme ve yedekler | [docs/security/encryption.md](docs/security/encryption.md) · [docs/operations/backup.md](docs/operations/backup.md) |
| SEO | [docs/features/seo.md](docs/features/seo.md) |
| İçerik yönetimi | [docs/features/content.md](docs/features/content.md) |
| Demoyu göstermek | [docs/development/demo.md](docs/development/demo.md) |
| Yasal bilgiler (gerçek satış kontrol listesi) | [docs/operations/legal-info.md](docs/operations/legal-info.md) |

## Katkı

Depoda değişiklik yapacaklar için yol gösterici: [CONTRIBUTING.md](CONTRIBUTING.md) —
katman kuralları, yeni kullanım senaryosu nasıl eklenir, sık düşülen tuzaklar. Davranış kuralları:
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Güvenlik açığı bildirimi: [SECURITY.md](SECURITY.md).
Sürüm geçmişi: [CHANGELOG.md](CHANGELOG.md).

## Lisans

[MIT](LICENSE) © 2026 Toygar Keskin

## Geliştirici

**Toygar Keskin** — [@toygarkeskin](https://github.com/toygarkeskin)
