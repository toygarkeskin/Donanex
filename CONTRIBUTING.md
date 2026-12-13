# Donanex'e katkı

İlginiz için teşekkürler. Donanex para, stok ve kişisel veri kurallarını ciddiye alan bir proje olduğu için
çekirdekteki değişikliklerde çıta yüksektir; çekirdek dışında da yapılacak çok iş vardır.

## Proje durumu

Çalışan bir portföy projesi. Neyin çalışıp neyin eksik olduğu
[README](README.tr.md#ne-çalışıyor-ne-henüz-yok)'de, sıradakiler [yol haritasında](docs/roadmap.md).

## Katkı yolları

| | Ne demek |
|---|---|
| **Tasarım incelemesi** | Belgeleri ve [karar kayıtlarını](docs/architecture/decisions/README.md) okuyup tartışmak |
| **Kod** | [Yol haritasındaki](docs/roadmap.md) açık maddeler |
| **Deneme** | Kurup kullanmak, kırılan yeri bildirmek |
| **Belge** | Açıklık, doğruluk, örnek |
| **Çeviri** | Arayüz henüz yalnızca Türkçe |

## Başlamadan önce

**Küçük düzeltmeler dışında önce issue açın.** Özellikle yetki, ödeme, stok ya da kimlik doğrulamaya
dokunan işlerde tasarımı kodlamadan konuşmak, reddedilen bir PR'dan iyidir.

## Pazarlığa açık olmayan kurallar

1. **Gizli değer günlüğe yazılmaz.** Parola, jeton, anahtar ve kart bilgisi hiçbir günlükte, hata
   mesajında ya da test verisinde görünmez.
2. **Bir şey çalışsın diye güvenlik gevşetilmez.** Bir önlem engel oluyorsa bunu tasarım sorusu olarak açın.
3. **Testler geçsin diye doğrulama gevşetilmez, test silinmez.**
4. **Para tam sayı kuruştur**; mali ve stok defterlerine yalnızca ekleme yapılır.
5. **Gerçek kimlik bilgisi ya da gerçek kişisel veri depoya girmez**, test için bile.

## Pull request

Açmadan önce:

```bash
cd backend && npm run typecheck && npm run test:unit
cd frontend && npm run lint && npm test && npm run build
```

Açıklamada şunları yazın:

- Hangi sorunu çözüyor, neden bu yol
- Ne denediniz
- **Ne yapmadınız**: eksik test, denenmemiş durum, bilinen sınır. Söylemek, incelemede bulunmasından iyidir.

Her PR tek konu olsun; yeniden düzenleme ile davranış değişikliğini aynı PR'a koymayın.

## Önce bunu çalıştırın

```bash
cd backend && npm run test:unit          # hızlı: birim + mimari testleri, altyapı gerektirmez
```

Değişiklik bittiğinde tamamını çalıştırın:

```bash
docker compose -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from tests
docker compose -f docker-compose.test.yml down -v
```

## Katman kuralları (testler zorlar)

`backend/tests/architecture/architecture.test.ts` şunları kırılma noktası yapar:

| Kural | Neden |
|---|---|
| `domain` yalnızca `domain`'e bakar | İş kuralları çerçeveden ve veritabanından bağımsız kalsın |
| `application` yalnızca `application` + `domain` | Kullanım senaryoları altyapı tanımasın |
| `infrastructure` → `application`/`presentation` yasak | Bağımlılık yönü içeri doğrudur |
| `presentation` → `infrastructure` yasak, `pg` yasak | Rotalar somut altyapı bilmez |
| `presentation` yalnızca `application/<bağlam>` index'ini kullanır | Bağlamın iç yapısı dışarı sızmasın |
| Komut handler'ında `ReadModel` yok | CQRS yazma tarafı |
| Sorgu handler'ında `unitOfWork` yok | CQRS okuma tarafı |
| SQL yalnızca `infrastructure/persistence` altında | Sorgular tek yerde |

Bir kuralı çiğnemek gerekiyorsa testi değiştirmeden önce nedenini
[docs/architecture/decisions/](docs/architecture/decisions/README.md) dosyasına yazın.

## Yeni kullanım senaryosu eklemek

1. Dosyayı açın: `backend/src/application/<bağlam>/commands/<Senaryo>.ts`
   (ya da `queries/<Senaryo>.ts`).
2. İçinde iki şey dışa açılır: `<Senaryo>Command` + `<Senaryo>Handler`
   (sorgu için `<Senaryo>Query`). Mesaj `Command` ya da `Query` sınıfından türemeli.
3. `backend/src/application/<bağlam>/index.ts` içindeki listeye ekleyin. Başka kayıt yeri yoktur;
   `container.ts` değişmez.
4. Rotayı `backend/src/presentation/http/routes/` altına yazın ve yetkiyi
   `requirePermission(...)` ile belirtin.
5. Test yazın: iş kuralı için `tests/unit/`, uçtan uca davranış için `tests/integration/api.test.ts`.

## Yeni bağlam (bounded context) eklemek

`application/<ad>/index.ts` dosyasını `defineContext({ name, commands, queries })` ile oluşturun ve
`bootstrap/container.ts` içindeki `MODULES` listesine ekleyin. Başka dokunulacak yer yoktur.

## Yeni dış bağımlılık (port) eklemek

1. Sözleşmeyi `application/shared/ports.ts` içine yazın.
2. Somut sınıfı `infrastructure/` altına koyun.
3. `bootstrap/container.ts` içinde bağlayın.

`assertPorts` açılışta doğrular: eksik bir metot ilk istekte değil, sunucu kalkarken yakalanır.

## Sık düşülen tuzaklar

- **Transaction, istekler arasında paylaşılmaz.** `PgUnitOfWork` açık transaction'ı
  `AsyncLocalStorage`'da tutar. Burayı bir alana (`this.active` gibi) taşımayın; eş zamanlı istekler
  birbirinin transaction'ına yazar ve stok kilidi gibi kurallar sessizce bozulur.
- **Güvenlik etkisi olan adımı, hata fırlatacağınız transaction'a koymayın.** Yetkilendirme kodunu
  tüketmek ve çalınan jeton ailesini iptal etmek KENDİ transaction'larındadır
  (`application/identity/commands/ExchangeToken.ts`); aynı işleme konsaydı geri alma bu etkiyi de
  silerdi.
- **Stok değiştiren her komut katalog önbelleğini temizlemeli:**
  `await this.cache.deleteByPrefix("catalog:")`. Yoksa satılmış ürün bir süre "stokta" görünür.
- **Hız sınırlarının Redis öneki ayrı olmalı.** Ortak önek tüm limitleri tek sayaca bağlar ve en dar
  limit bütün siteyi kilitler.
- **Para her yerde kuruş (tam sayı).** `domain/shared/Money` dışında aritmetik yapmayın.
  PostgreSQL BIGINT'i metin döndürdüğü için `pool.ts` içinde sayıya çevrilir.
- **Kullanıcı girdisinden gelen her kimlik UUID doğrulamasından geçer** (`requireUuid`).
- **Kapsamlı yetki:** mağazaya bağlı izinler `{ storeId }` ile sorulur. Kapsamsız sorulursa
  mağaza rolü izni vermez — bu kasıtlıdır.
- **Tema bileşenlerde değil, belirteçte durur.** Bileşenler ham renk ya da `bg-white` yazmaz;
  `bg-surface` ve `ink-*` kullanır. Koyu tema yalnızca `style.css` içindeki
  `:root[data-theme="dark"]` bloğunda belirteçleri yeniden tanımlar. Yeni bir ekranda ham renk
  kullanırsanız o ekran koyu temada bozulur.
- **Yüklenen dosyanın adı kullanıcıdan gelmez.** `LocalFileStorage` adı kendisi üretir ve türü
  dosyanın ilk baytlarından doğrular; `Content-Type` başlığı tek başına kanıt değildir. SVG
  bilerek kabul edilmez. Okurken de ad kalıbı yeniden denetlenir.
- **Olaylar kendi kendine yeterli olmalı.** E-posta tüketicisi alıcıyı yalnızca olay içeriğinden
  bulur; veritabanına geri dönmez. Yeni olay eklerken `email` ve `fullName` koymayı unutmayın.

## Arayüz tarafı

- Erişim jetonu **yalnızca bellekte** (Pinia) tutulur; yenileme jetonu HttpOnly çerezdedir.
  `localStorage`'a jeton yazmayın.
- Tüm HTTP çağrıları `src/lib/api.js` üzerinden geçer; 401'de jeton bir kez sessizce yenilenir.
- Rotalardaki korumalar kullanım kolaylığı içindir, **güvenlik değildir**. Asıl denetim sunucudadır.
- Yeni bir ekran rol gerektiriyorsa hem `router/index.ts` meta alanını hem sunucudaki izni ayarlayın.

## Demo ortamı

Demo verisi yalnızca `SEED_DEMO_DATA=true` iken ve veritabanı boşken eklenir. Üretim ayarlarında
config doğrulaması bu bayrağı reddeder. Demo hesapları ve senaryolar: [docs/development/demo.md](docs/development/demo.md).

## Değiştirmeden önce okunacaklar

| Dosya | Ne anlatır |
|---|---|
| [docs/architecture/overview.md](docs/architecture/overview.md) | Katmanlar, CQRS, veri akışı |
| [docs/security/authentication.md](docs/security/authentication.md) | OAuth 2.1 akışları, jeton ömürleri, rol/izin modeli |
| [docs/architecture/data-model.md](docs/architecture/data-model.md) | Tablolar ve ilişkiler, silme davranışları |
| [docs/security/hardening.md](docs/security/hardening.md) | Alınan önlemler ve bilinen sınırlar |
| [docs/architecture/decisions/](docs/architecture/decisions/README.md) | Neden böyle yapıldı (ve neden öbür türlü yapılmadı) |
