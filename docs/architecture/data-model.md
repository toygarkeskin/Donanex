# Veri modeli

PostgreSQL 16. Şema `backend/src/infrastructure/persistence/postgres/migrations/` altındadır ve
API açılışında otomatik uygulanır (advisory lock ile, tek seferlik).

## Genel kurallar

- **Para her zaman `BIGINT` kuruştur.** `NUMERIC` yuvarlama sürprizi ve kayan nokta hatası olmaz.
  pg sürücüsü BIGINT'i metin döndürdüğü için `pool.js` içinde tek yerde sayıya çevrilir.
- **Kimlikler UUID.** Sıralı sayı olsaydı sipariş ve kullanıcı sayısı dışarıdan tahmin edilebilirdi.
  Kullanıcıya gösterilen numaralar ayrıdır: `PZ-2026-001234`, `DT-001001`.
- **E-posta her zaman küçük harfle yazılır**, benzersizliği `lower(email)` indeksi sağlar.
- **Silme davranışı bilinçlidir** (aşağıdaki tabloda).
- **Gizli hiçbir şey açık saklanmaz:** parola scrypt özeti, jetonlar HMAC özeti.

## İlişkiler

```text
users ──< user_roles >── roles ──< role_permissions >── permissions
  │            │
  │            └── store_id ──► stores        (mağazaya bağlı rol ataması)
  │
  ├──< user_addresses
  ├──< auth_sessions ──< oauth_refresh_tokens
  ├──< verification_tokens
  ├──< carts ──< cart_items ──► products
  └──< orders

stores ──< products ──► categories
  │            │
  │            └──< order_items
  └──< order_packages

orders ──< order_packages ──< order_items
  │              │
  │              └── store_id ──► stores
  ├──< payments
  └──< support_tickets ──< support_messages

outbox_messages        (olay kutusu — kimseye bağlı değil)
audit_log ──► users    (actor)
```

## Siparişin iki seviyesi

Bu modelin can alıcı yeri burasıdır. Çok satıcılı bir sistemde bir sipariş birden çok mağazaya
düşebilir; müşteri tek ödeme yapar ama kargoyu her mağaza kendi yönetir.

```text
orders              müşterinin siparişi ve ödemesi
  └─ order_packages mağaza başına bir paket  ← kargo ve hazırlık durumu BURADA
       └─ order_items  ürün satırları
```

- `orders.status`: `pending_payment` → `paid` → `completed`, ya da `payment_failed` / `cancelled`
- `order_packages.status`: `pending` → `preparing` → `shipped` → `delivered`,
  ya da `cancelled` / `refunded`

Siparişin genel durumu paketlerden **türetilir**: tüm paketler teslim/iptal/iade olduğunda sipariş
tamamlanır, hepsi iptal olduysa sipariş iptal olur.

`order_packages.stock_released` bayrağı stoğun yalnızca bir kez iade edilmesini sağlar. Stoğu iade
edilmiş bir paket yeniden aktif bir duruma alınamaz; aksi halde aynı stok ikinci kez satılabilirdi.

**Varyantlar.** `product_variant_groups` (mağazaya bağlı, `axes` 1–3 eksen) ve `products`
üzerinde `variant_group_id`, `variant_options` (JSON), `variant_key` (karşılaştırma anahtarı).
Bileşik dış anahtar `(variant_group_id, store_id)` ürünün yalnızca kendi mağazasının grubuna
girmesini veritabanında garanti eder. Grupta seçenek ve SKU tekildir (kısmi tekil dizinler). Her
varyant ayrı ürün satırı olduğu için stok, stok defteri, sepet, sipariş, mal kabul, iade ve kupon
değişmeden varyant başına çalışır. `order_items.variant_label` sipariş anındaki açıklamadır.

**Puanlı iade.** `refunds.amount_cents` müşteriye dönen nakit, `refunds.points_cents` puanla karşılanmış kısımdır;
satışın geri alınan tutarı ikisinin toplamıdır (karar 101).

**Para iadesi türleri.** `refunds.kind`: `return` (iade talebi), `warranty` (garanti), `manual` (elle
"iade edildi"), `cancellation` (ödenmiş paketin iptali). Tablo yalnızca eklenir; mutabakat raporu
tahsilat, sipariş ve iade kayıtlarını karşılaştırır.

**Mal kabul.** `suppliers` (mağazaya bağlı), `goods_receipts` (`MK-` numaralı başlık, toplam alış)
ve `goods_receipt_items` (ürün, adet, birim alış). Kabul ve kalemleri yalnızca eklenebilir
(`mal_kabul_degismez` tetikleyicisi). Stok girişi stok defterine `goods_receipt` nedeniyle yazılır.
Ürün tablosunda maliyet sütunu yok; ortalama ve son alış fiyatı kabul kalemlerinden hesaplanır.

**Kupon.** `coupons` mağazaya bağlıdır; kullanım `coupon_redemptions` tablosundadır (sipariş
başına bir kupon, `order_id` tekil). İndirim siparişin anlık görüntüsüne yazılır:
`orders.discount_cents`, `order_packages.discount_cents` + `coupon_code` ve satır payı
`order_items.discount_cents`. `subtotal_cents` indirimsiz kalır; ödenen = ara toplam − indirim.
Kupon sonradan değişse de geçmiş sipariş bozulmaz.

**Stok defteri.** `products.stock` her değiştiğinde `stok_hareketi_yaz` tetikleyicisi
`stock_movements` tablosuna bir satır yazar: fark (`delta`), sonraki stok, neden ve ilgili kayıt.
Nedeni uygulama aynı transaction içinde `set_config('donanex.stok_hareketi', …, true)` ile
bildirir (`order_placed`, `order_cancelled`, `return_restock`, `warranty_replacement`,
`product_created`, `manual_adjustment`, `import`, `seed`); bildirilmezse `unspecified` yazılır.
Tablo yalnızca eklenebilir (güncelleme ve silme tetikleyiciyle reddedilir). Göç anındaki stok
`opening_balance` olarak yazıldığı için her ürünün defter toplamı mevcut stoğa eşittir.

## Tablolar

### Kimlik

| Tablo | Not |
|---|---|
| `users` | `session_version` parola değişince artar ve eski jetonları düşürür. `status`: active/suspended |
| `user_addresses` | Kullanıcı silinirse adresler de gider (CASCADE) |
| `roles`, `permissions`, `role_permissions` | Domain'deki katalogdan her açılışta eşitlenir — tek doğru kaynak koddadır |
| `user_roles` | `store_id` NULL ise sistem geneli. `NULL = NULL` olmadığı için benzersizlik `COALESCE` ile kurulur |
| `auth_sessions` | Tarayıcı oturumu; yalnızca jeton özeti saklanır |
| `oauth_clients` | Kayıtlı istemciler, `redirect_uris` tam eşleşmeyle doğrulanır |
| `oauth_authorization_codes` | 2 dk ömür, `DELETE … RETURNING` ile atomik tüketilir |
| `oauth_refresh_tokens` | `family_id` ile zincirlenir; tekrar kullanım tüm zinciri iptal eder |
| `verification_tokens` | Parola sıfırlama ve e-posta doğrulama; `(purpose, token_hash)` birincil anahtar |
| `login_challenges` | Girişteki e-posta kodu: yalnız HMAC özeti, `attempts` (5'te ölür), `sends` (en fazla 5), 10 dk ömür. Kullanıcının aynı anda tek bekleyen kodu olur |
| `trusted_devices` | "Bu cihazı hatırla" jetonlarının özeti, 30 gün. Parola değişimi / sıfırlama / askıya alma kullanıcının hepsini siler |
| `totp_credentials` | Doğrulama uygulaması: kullanıcı başına bir kayıt, sır şifreli. `confirmed_at` boşsa henüz açılmamıştır; `last_used_step` kodun ikinci kez geçmesini önler |
| `push_subscriptions` | Tarayıcı bildirimi abonelikleri. Oturuma bağlıdır; kapanan oturumunki kullanılmaz ve bakım işi siler |

### Mağaza ve katalog

| Tablo | Not |
|---|---|
| `stores` | `status`: pending/active/suspended. Sahibi silinemez (`RESTRICT`) |
| `categories` | Kendine referanslı (`parent_id`), silinirse alt kategori köksüz kalır (`SET NULL`) |
| `products` | `(store_id, slug)` benzersiz — iki mağaza aynı adresi kullanabilir. Mağaza silinirse ürünleri gider (`CASCADE`). `image_url` **kapak** görselidir (kart, sepet, sipariş kaydı onu kullanır); `gallery_urls` kapağın yanındaki en fazla 5 ek görsel — dizi kolonu, çünkü galeri küçük, hep ürünle birlikte okunur ve kendi başına sorgulanmaz. `published_at` ilk etkinleşmede tetikleyiciyle dolar, yeniden yayınlamak değiştirmez ("Son gelenler" buna göre) |
| `product_reviews` | `(product_id, user_id)` benzersiz: kişi başı tek yorum. `order_item_id` yorumun dayandığı sipariş kalemi (benzersiz; NULL = kuraldan önceki eski yorum). `verified_purchase` sunucuda sipariş kanıtından yazılır |
| `product_reviews.status` | `published` (varsayılan) | `pending` | `rejected` | `hidden` | `reported`. Yalnız `published` herkese açık listede ve ortalamada sayılır. Geçişler `domain/feedback/ReviewModeration.ts`'te. `moderation_reason`, `moderated_by`, `moderated_at` son kararı tutar (migration 034) |
| `review_reports` | Müşteri raporu; `(review_id, reporter_id)` benzersiz: çift rapor yok |
| `review_replies` | Mağaza yanıtı; `review_id` benzersiz (yorum başına tek). Müşteri yorumundan ayrı tablo: puanı, rozeti ve metni değiştiremez, ortalamaya girmez |
| `product_review_photos` | Yorum başına en fazla 3; yorum silinirse gider (`CASCADE`) |
| `product_questions`, `product_answers` | Soru-cevap. Yanıtta `author_name` mağaza adıdır, kişi değil |

### Medya

| Tablo | Not |
|---|---|
| `media_assets` | Medya kütüphanesi (032). `store_id` NULL = platform, dolu = mağaza (`RESTRICT`); `scope_key` üretilmiş sütun (`store_id` ya da `'platform'`). `storage_name` sunucuda üretilen dosya adı (benzersiz), adres `/yuklenen/<storage_name>`. `mime_type` baytlardan doğrulanmış gerçek tür (png/jpeg/webp, SVG yok). `sha256` + `(scope_key, sha256) WHERE archived_at IS NULL` benzersiz: çift yükleme tek kayıt. `rights_status` (unknown/owned/licensed/permission) + `source`; `publishable` üretilmiş sütun = hak bilinen **ve** kaynak dolu. Silinmez, `archived_at` ile arşivlenir. Kullanım yerleri tablo değil, sorguyla türetilir (`products.image_url`/`gallery_urls`, `brands.logo_url`, `stores.logo_url`); ayrıca `categories.image_url` ve `banners.image_url/image_mobile_url`; bilgi sayfası bağlandığında `mediaSql.ts`'e bir kol eklenir |

### Sepet ve sipariş

| Tablo | Not |
|---|---|
| `carts` | `user_id` NULL ise misafir sepeti. Kısmi benzersiz indeks: bir kullanıcının aynı anda tek açık sepeti olur |
| `cart_items` | **Fiyat tutulmaz.** Fiyat her görüntülemede güncel üründen okunur; istemci fiyat belirleyemez, eski fiyat sepette donup kalmaz |
| `orders` | `user_id` NULL ise misafir siparişi. Kullanıcı silinse de sipariş kalır (`SET NULL`) |
| `order_items` | Ürün adı, görseli ve birim fiyatı **o anki haliyle kopyalanır**; ürün sonradan değişse de sipariş geçmişi bozulmaz. `product_id` `RESTRICT` — siparişte geçen ürün silinemez, arşivlenir |
| `payments` | Her ödeme denemesi kaydedilir (başarılı/başarısız) |

### Altyapı

| Tablo | Not |
|---|---|
| `outbox_messages` | Olaylar veriyle aynı transaction'da yazılır; worker `SKIP LOCKED` ile aktarır. Kısmi indeks yalnızca yayınlanmamışları tarar. Aktarılan kayıttan kişisel alanlar ve kodlar silinir (`SENSITIVE_PAYLOAD_KEYS`) |
| `audit_log` | Kim, ne zaman, neyi değiştirdi. İş transaction'ının parçasıdır: işlem geri alınırsa kayıt da geri alınır |
| `support_attachments` | Talep ekleri. Dosyanın kendisi diskte (yükleme klasörünün `ekler` alt klasörü), burada kaydı. `file_name` sunucuda üretilir ve istemciye gönderilmez; `original_name` yalnızca gösterim içindir. Talep silinirse ekler de gider (`CASCADE`) |
| `notifications` | Site içi bildirimler. Alıcı tek eksende: `scope` (`user`/`store`/`admin`) + `scope_id`. Polimorfik olduğu için **yabancı anahtar yok** — bedeli bu, karşılığı tek indeks ve tek sorgu biçimi. Metin yazılırken üretilir, görüntülenirken değil: eski bir bildirimin yazısı bugünün koduna göre değişmesin. `(source_event_id, scope, scope_id)` üzerindeki `UNIQUE … NULLS NOT DISTINCT` kısmi indeksi, kuyruğun en-az-bir-kez teslimine karşı tekilleştirir |

## Silme davranışları

| İlişki | Davranış | Neden |
|---|---|---|
| kullanıcı → sipariş | `SET NULL` | Hesap silinse de satış kaydı ve muhasebe bozulmaz |
| mağaza → ürün | `CASCADE` | Mağaza kapanınca kataloğu da kapanır |
| ürün → sipariş satırı | `RESTRICT` | Geçmiş sipariş bir ürünü işaret ediyorsa o ürün silinemez — arşivlenir |
| mağaza → paket | `RESTRICT` | Siparişi olan mağaza silinemez |
| sipariş → paket/satır | `CASCADE` | Sipariş bir bütündür |
| kullanıcı → oturum/jeton | `CASCADE` | Hesap gidince erişim de gider |

## İndeksler

Sorgu desenlerine göre: sipariş listeleri `(user_id, placed_at DESC)` ve
`(store_id, created_at DESC)`, takip `(order_number, tracking_code_hash)` (açık kod ayrıca
`orders.tracking_code_enc` sütununda AES-256-GCM ile şifreli durur; eski siparişlerde NULL), vitrin
`(status, created_at DESC)` ve `price_cents`, süresi dolan siparişler `(status, created_at)`,
outbox için yalnızca yayınlanmamışları kapsayan kısmi indeks, bildirimler için
`(scope, scope_id, created_at DESC)` ve yalnızca okunmamışları kapsayan kısmi indeks — zilin
yanındaki sayaç her sayfada çalışıyor, okunmuşlar biriktikçe o indeks büyümesin.

## Numaralandırma

- Sipariş: `PZ-<yıl>-<6 hane>` — `order_number_seq`
- Destek talebi: `DT-<6 hane>` — `ticket_reference_seq`

Bu numaralar okunabilir olsun diye sıralıdır. Tek başlarına erişim vermezler: sipariş görüntülemek
için ayrıca takip kodu ya da sahiplik gerekir.

## Şifreli telefonda arama ve saklama süresi sonu

`users.phone_bidx` ve `orders.contact_phone_bidx` şifreli telefonun anahtarlı özetidir; yalnızca tam numara eşleşir
(bkz. [encryption.md](../security/encryption.md)).

`payments`, `refunds` ve `order_items` yalnızca eklenir. Tek istisna, `users.purge_after` süresi dolan silinmiş hesabın
siparişlerini silen bakım işidir (göç 057, [ADR-0106](decisions/0106-dogrulama-uygulamasi-tarayici-bildirimi-kor-indeks-imha.md)).
