# HTTP API

Taban adres: `/api`. OAuth uçları kök altındadır (`/oauth`, `/.well-known`).

Gövde ve yanıt **JSON**'dur (`/oauth/token` ayrıca `application/x-www-form-urlencoded` kabul eder).
Para alanları her zaman **kuruş** ve tam sayıdır: `priceCents: 6700000` = 67.000,00 ₺.

## Kimlik doğrulama

```http
Authorization: Bearer <access_token>
```

Jetonun nasıl alındığı: [authentication.md](../security/authentication.md). Yenileme jetonu başlıkla değil, HttpOnly çerezle gider;
`POST /oauth/token` ile `grant_type=refresh_token` çağrısı gövdede jeton istemez.

## Hata biçimi

```json
{ "error": "validation_error", "message": "Adet en az 1 olmalıdır.", "details": { "field": "quantity" } }
```

| Durum | `error` | Ne zaman |
|---|---|---|
| 400 | `validation_error` · `invalid_body` | Girdi kurallara uymuyor |
| 401 | `unauthorized` | Jeton yok, süresi geçmiş ya da oturum düşmüş |
| 403 | `forbidden` | Jeton geçerli ama izin yok |
| 404 | `not_found` | Kayıt yok **ya da** size ait değil (ayrım bilinçli olarak yapılmaz) |
| 409 | `conflict` | Çakışma (e-posta kayıtlı, durum geçişi geçersiz) |
| 413 | `payload_too_large` | Gövde sınırı aşıldı (64 KB; toplu ürün içe aktarmada 1 MB) |
| 429 | `rate_limited` | Hız sınırı aşıldı |
| 429 | `too_many_attempts` | Aynı e-postaya çok hatalı giriş; `Retry-After` saniye sonra denenir |
| 500 | `internal_error` | Ayrıntı **gizlenir**, günlüğe `RequestId` ile yazılır |
| 503 | `service_unavailable` | Yapılandırma eksik |

Her yanıtta `X-Request-Id` başlığı vardır; Seq'te aynı numarayla isteğin tüm izi bulunur.

## Durum değiştiren isteklerde zorunlu koşullar

- `Origin` ya da `Sec-Fetch-Site` denetimi geçilmelidir (CSRF). Tarayıcı bunu kendiliğinden yapar;
  `curl` ile denerken `-H "Origin: http://localhost:8090"` ekleyin.
- Sepet uçları, oturumu olmayan ziyaretçi için **HttpOnly `dnx_cart` çerezi** kullanır; ilk sepet
  isteğinde kendiliğinden verilir. `curl -c` / `-b` ile çerez kavanozu tutun.

## Hız sınırları

Her limitin kendi Redis sayacı vardır; biri dolduğunda diğerleri etkilenmez.

| Grup | Sınır |
|---|---|
| Genel API | geniş, kötüye kullanım koruması |
| Giriş / kayıt | dar; başarılı giriş sayaca yazılmaz |
| Parola sıfırlama | çok dar |
| Sipariş verme | dar (stok kilitleme suistimaline karşı) |

---

## Vitrin (yetki gerekmez)

| Uç | Ne yapar |
|---|---|
| `GET /api/products` | Ürün listesi. `q`, `category`, `store`, `minPrice`, `maxPrice`, `sort`, `page`, `pageSize` |
| `GET /api/products/:storeSlug/:productSlug` | Ürün detayı |
| `GET /api/categories` | Kategori ağacı |
| `GET /api/brands` | Vitrindeki markalar (satışta ürünü olanlar). `?tumu=1`: bütün markalar (ürün formu için) |
| `GET /api/brands/:slug` | Marka ve onu satan mağazalar |
| `GET /api/storefront/stores` | Etkin mağazalar, ada göre. `q`, `page`, `pageSize` (varsayılan 50, en fazla 100); yanıtta `items`, `total`, `page`, `pageSize`, `pages` |
| `GET /api/storefront/stores/:slug` | Mağaza vitrini |
| `GET /api/oneriler` | `urun` (virgüllü ürün kimlikleri, en fazla 50), `adet` (≤30). Tamamlayıcı kategorilerden öneri; `basis`: `tamamlayici` ya da `genel` |
| `GET /api/urunler/:productId/yorumlar` | Yorumlar + özet (ortalama, dağılım, satın alan sayısı). `page`, `pageSize` |
| `GET /api/urunler/:productId/sorular` | Sorular ve yanıtları; yanıtlananlar önce |

### Yorum ve soru-cevap (giriş gerekir)

| Uç | Yetki | Ne yapar |
|---|---|---|
| `GET /api/urunler/:productId/yorum-hakki` | giriş | `{ canReview, hasReview, reason, message, review? }`; `review` yalnızca kişinin kendi yorumu (`{ rating, body }`); yazma ile aynı kural (`ReviewEligibility`). `reason`: `ok`, `no_purchase`, `not_delivered`, `refunded`, `already_reviewed` |
| `POST /api/urunler/:productId/yorumlar` | giriş | `{ rating 1–5, body ≥10 }`. Yeni yorum için ödemesi alınmış, paketi **teslim edilmiş** bir sipariş kalemi şart, yoksa `403`. Sipariş kalemi ve rozet sunucuda bulunur; gövdedeki `userId`, `orderItemId`, `verifiedPurchase` yok sayılır. Kişi başı tek yorum; mevcut yorum yeniden yazınca güncellenir. Kendi mağazanın ürününe 409 |
| `POST /api/urunler/:productId/yorumlar/:reviewId/fotograflar` | yorumun sahibi | Ham görsel gövdesi (PNG/JPEG/WebP, ≤2 MB), en fazla 3 |
| `POST /api/urunler/:productId/yorumlar/:reviewId/rapor` | giriş | `{ reason }` (spam, personal_data, abuse, illegal, policy). Yayındaki yorum `reported` olur ve herkese açık listeden çıkar. Kişi başı yorum başı tek rapor (ikincisi `409`), kendi yorumu `400`, yayında olmayan yorum `404`; destek hız sınırı |
| `GET /api/admin/reviews` | `review:moderate` | Moderasyon listesi: `status`, `productId`, `page`; rapor sayısı ve son gerekçe ile. Raporlananlar önce |
| `POST /api/admin/reviews/:reviewId/moderate` | `review:moderate` | `{ action: reject|hide|publish, reason }`. reject/hide için tanımlı gerekçe zorunlu (`low_rating` yok, `400`); geçersiz geçiş `409`. Denetim kaydı + yorum sahibine bildirim |
| `GET /api/stores/:storeId/reviews` | `review:read` (mağaza) | Yalnız o mağazanın ürünlerinin yayındaki yorumları; `replied=true|false` |
| `POST /api/stores/:storeId/reviews/:reviewId/reply` | `review:reply` (mağaza) | `{ body }`. Yorum başına tek yanıt (yeniden gönderim günceller). Yorum başka mağazanın ya da yayında değilse `404`. Yanıt ayrı alandadır (`storeReply.label = "Mağaza yanıtı"`); puan, rozet ve metni değiştirmez; mağaza yorumu silemez |
| `POST /api/urunler/:productId/sorular` | giriş | `{ body ≥5 }`; mağazaya bildirim |
| `POST /api/urunler/:productId/sorular/:questionId/yanit` | o mağazada `support:respond` ya da yönetim | Yanıt; soru sahibine bildirim + e-posta |

Katalog yanıtları 60 saniye önbelleklenir. Stok ya da ürün değişince önbellek anında temizlenir.

## Sepet (misafir de kullanır)

| Uç | Ne yapar |
|---|---|
| `GET /api/cart` | Sepeti döndürür; fiyatlar **her istekte güncel üründen** okunur |
| `POST /api/cart/items` | `{ productId, quantity }` — stok ve mağaza durumu denetlenir |
| `PUT /api/cart/items/:productId` | `{ quantity }`; 0 satırı siler |
| `DELETE /api/cart/items/:productId` | Satırı siler |
| `DELETE /api/cart` | Sepeti boşaltır |
| `GET /api/cart/coupon?code=` | Kupon önizlemesi: bu sepette geçerli mi, indirim ne kadar (`{ code, storeName, storeSubtotal, discount }`). Bağlayıcı değil; sipariş anında yeniden denetlenir. Bilinmeyen kod `404`, geçersiz `409` (`reason: "coupon_invalid"`) |

Misafir sepetinin kimliği tarayıcıda HttpOnly `dnx_cart` çerezinde, telefon uygulamasında `X-Sepet` başlığında taşınır (yeni sepet açılınca yanıt da aynı başlığı taşır).

Sepet **sunucuda** durur. Giriş ya da kayıt olunduğunda misafir sepeti kullanıcının sepetiyle
birleştirilir: aynı ürün varsa adetler toplanır, stok sınırı aşılmaz.

## Sipariş

| Uç | Yetki | Ne yapar |
|---|---|---|
| `POST /api/orders` | — | Sipariş verir. Misafir ise `contact` + `shippingAddress` zorunlu; yanıtta **takip kodu** döner (bir kez) |
| `POST /api/orders/:orderId/payment` | — ya da sahiplik | Ödemeyi işler. Misafir için `trackingCode` zorunlu |
| `POST /api/me/orders/:orderId/cancel` | sahiplik | Hazırlığa alınmamış paketleri iptal eder (ödenmişse iade kaydı, stok bir kez iade); kargodaki paket için 409 |
| `POST /api/orders/track` | — | `{ orderNumber, trackingCode }` ile misafir siparişi sorgular. Numara büyük harfe, kod boşluksuz küçük harfe normalleştirilir; yanıtta kod dönmez |

Tutar **sunucuda** hesaplanır; gövdede gönderilen fiyat ve toplam yok sayılır.

## Kimlik

| Uç | Ne yapar |
|---|---|
| `POST /api/auth/register` | Kayıt; misafir sepetini taşır. Bekleyen OAuth isteği varsa `redirectTo` döner |
| `POST /api/auth/sign-in` | Parola adımı. Doğruysa e-postaya kod gider ve `{ verificationRequired, challengeId, maskedEmail }` döner; tarayıcıda geçerli "bu cihazı hatırla" çerezi varsa doğrudan oturum açar (sistem yöneticisinde kod yine istenir) |
| `POST /api/auth/sign-in/verify` | `{ challengeId, code, rememberDevice?, authRequestId? }` — kod doğruysa SSO oturumu açar. 5 yanlışta kod ölür; bir hesapta toplam 15 yanlıştan sonra bir saat 429 (doğru kod ve parola sıfırlama sayacı siler) |
| `POST /api/auth/sign-in/resend` | `{ challengeId }` — yeni kod; 30 sn aralık, en fazla 5 gönderim (aşılırsa 409) |
| `POST /api/auth/sign-out` | Oturumu ve yenileme jetonunu sunucuda iptal eder |
| `POST /api/auth/password/forgot` | Sıfırlama bağlantısı. Adresin kayıtlı olup olmadığını **ele vermez** |
| `POST /api/auth/password/reset` | `{ token, password }`; tüm oturumları düşürür ve hesabın passkey'lerini siler (`passkeysRemoved`). Parola değiştirme (`PUT /api/me/password`) passkey'lere dokunmaz |
| `POST /api/auth/email/verify` | E-posta doğrulama |

## Hesap (giriş gerekir)

| Uç | Ne yapar |
|---|---|
| `GET /api/me` | Profil, roller, mağazalar |
| `PUT /api/me/profile` · `PUT /api/me/password` | Profil ve parola |
| `POST /api/me/delete-account` | `{ currentPassword, confirm: "HESABIMI SİL" }`. Mağaza sahibi, tamamlanmamış sipariş ya da açık iade/garanti varken `409`. Kişisel veri silinir/anonimleşir, sipariş tutarları 10 yıl saklanır (`purgeAfter`); oturum çerezleri silinir, eski erişim jetonu anında geçersiz olur, özgün adrese bilgi e-postası gider |
| `GET /api/stores/:storeId/products/:productId/price-history` | Satış fiyatı geçmişi, yeni önce; satırda `oldPrice`, `newPrice`, `changePercent`, `anomaly`. `catalog:product:write` |
| `GET /api/me/favorites` | Favori ürünler (vitrin kartı biçimi, yeni eklenen önce). Giriş şart |
| `PUT /api/me/favorites/:productId` | Ekler (`{ added }`; zaten varsa `false`). Satıştan kalkan ürün `404`, 200'den fazlası `409` |
| `DELETE /api/me/favorites/:productId` | Çıkarır (`{ removed }`) |
| `GET /api/me/data-export` | Kişisel veri dökümü (JSON, `attachment`, `Cache-Control: no-store`, 15 dakikada en fazla 5). Hesap ve roller, adresler, siparişler (teslimat bilgisi çözülmüş), iade, garanti, yorum, soru-cevap, destek talepleri, bildirimler, aktif sepet, oturumlar, passkey adları ve güvenlik olayları. Parola özeti, belirteç özetleri, passkey açık anahtarları ve kurtarma kodu özetleri **yer almaz**. Her indirme `user.data_exported` olarak denetime yazılır |
| `GET/POST /api/me/addresses` · `PUT/DELETE /api/me/addresses/:addressId` | Adres defteri |
| `GET /api/me/orders` · `GET /api/me/orders/:siparis` | Sipariş geçmişi (sahiplik sorgunun parçası). `:siparis` ya iç kimlik ya da sipariş numarasıdır (`PZ-2026-001005`, büyük/küçük harf farketmez); aynı kural mağaza ve yönetim sipariş uçlarında da geçerli. Başka biçim 400 döner — serbest metin sorguya hiç ulaşmaz. Hem liste hem detay satırında sahibine özel `trackingCode` döner (şifreli sütundan çözülür; kodu açık saklanmamış eski siparişlerde `null`) |
| `GET /api/me/tickets` · `GET /api/me/tickets/:ticketId` | Destek talepleri (ayrıntı ekleri de listeler) |
| `POST /api/me/tickets/:ticketId/ekler` · `GET …/ekler/:ekId` | Talep eki: ham gövde (PNG/JPEG/WebP/PDF, en fazla 5 MB, talep başına 5), dosya adı `X-Dosya-Adi` başlığında URL kodlu. Tür baytlardan doğrulanır. İndirme `attachment` olarak, yalnızca talebi görebilene. Mağaza (`/api/stores/:storeId/tickets/:id/ekler`) ve yönetim (`/api/admin/tickets/:id/ekler`) için aynı uçlar var |
| `GET /api/me/returns` · `POST /api/me/returns` | İade talepleri (aşağıda **İade**) |
| `GET /api/me/warranty-claims` · `POST /api/me/warranty-claims` | Garanti talepleri (aşağıda **Garanti**) |
| `POST /api/me/store-application` | Mağaza açma başvurusu (onaya düşer) |
| `POST /api/support/tickets` | Destek talebi; misafir de açabilir |
| `GET /api/me/notifications` · `…/unread-count` | Bildirimler; liste okunmamış sayısını da döndürür |
| `POST /api/me/notifications/:notificationId/read` · `…/read-all` | Okundu işareti (başkasınınki 404) |
| `GET /api/me/notifications/stream` | Gerçek zamanlı akış (SSE). Kişinin görebildiği **bütün** kutuları tek bağlantıda taşır: kendi bildirimleri, mağazalarının, yöneticiyse yönetimin. Kanal kurulamazsa 503 — istemci yoklamaya düşsün diye |

## Mağaza paneli — `/api/stores/:storeId/...`

`POST /api/stores/:storeId/categories` — `{ name }`: kategori **bul-ya-da-oluştur** (varsa 200, yeni ise 201). Ürün yazma yetkisi gerekir.

`POST /api/stores/:storeId/brands` — `{ name }`: marka **bul-ya-da-oluştur**, aynı kurallar. Yeni marka onaysız (`verified: false`) açılır.

Her uç izni **`{ storeId }` kapsamıyla** sorar: başka mağazanın kimliği 403 döner.

| Uç | İzin |
|---|---|
| `GET /api/stores/:storeId` · `GET …/dashboard` | `store:read` — pano, son 14 günün günlük serisini de verir (`last14Days`); boş günler dahil, gün sınırı Europe/Istanbul |
| `PUT /api/stores/:storeId` | `store:write` |
| `POST /api/stores/:storeId/payout-account` | `store:write`. Ödeme hesabı (iyzico alt üye işyeri), yalnızca `PAYMENTS_MODE=iyzico`. `{ subMerchantType: PERSONAL\|PRIVATE_COMPANY\|LIMITED_OR_JOINT_STOCK_COMPANY, email, gsmNumber, address, iban, contactName, contactSurname, identityNumber, taxOffice, taxNumber, legalCompanyTitle }` → 201 `{ registered, type, ibanLast4 }`. Kayıtlıysa 409. IBAN/TCKN/VKN saklanmaz; `GET /api/stores/:storeId` `payoutAccountRegistered`, `payoutAccountType`, `payoutIbanLast4` döner, paket ayrıntısı `payoutStatus` (`held`/`approved`/`failed`) |
| `GET …/products` | `catalog:product:read` |
| `GET …/products/:productId` | `catalog:product:read`. Tek ürün (taslak/arşivli dahil, galeri ile); başka mağazanın ürünü `404`. Düzenleme formu bunu kullanır: liste en çok 100 kayıt verdiği için eski ürünler oradan bulunamıyordu |
| `PUT …/products/:productId` · `expectedStock` | `catalog:product:write`. İsteğe bağlı: formun açıldığı andaki stok. `stock` buna eşitse güncel stok korunur; farklıysa ve stok arada değiştiyse 409, `details: { reason: "stock_changed", currentStock }`. Gönderilmezse eski davranış |
| `POST …/products/bulk-price` | `catalog:product:write`. `{ productIds (en fazla 200), percent }`; oran -90 ile 200 arası, en çok iki ondalık, sıfır değil. Hepsi ya da hiçbiri: başka mağazanın ürünü 404, arşivdeki ürün 409 |
| `GET …/products/:productId/stock-movements` | `catalog:product:read`. Stok hareket defteri, en yenisi önce, `?page=&pageSize=` (en fazla 100). Her satır `{ delta, stockAfter, reason, referenceType, reference, actorName, createdAt }`. Yanıtta mutabakat için `ledgerTotal` ve `currentStock` (eşit olmalı) |
| `POST …/products` · `PUT …/products/:productId` · `PATCH …/products/:productId/status` | `catalog:product:write` |
| `POST …/products/bulk` | `catalog:product:write` (CSV ile toplu içe aktarma, en fazla 500 satır; `brand` sütunu varsa marka bulunur ya da açılır) |
| `POST …/gorseller` | `catalog:product:write` (ürün görseli yükleme) |
| `DELETE …/products/:productId` | `catalog:product:delete` (siparişte geçen ürün arşivlenir, silinmez) |
| `GET …/orders` · `GET …/orders/:packageId` | `order:read` |
| `PATCH …/orders/:packageId/status` · `…/shipping` | `order:fulfil`; `refunded` için ayrıca `order:refund`. Kargo bilgisi ödenmemiş siparişte ve teslim, iptal ya da iade edilmiş pakette değişmez (409) |
| `GET …/reconciliation` | `order:refund` (mağaza sahibi). Aşağıda **Mutabakat** |
| `GET/POST …/suppliers` · `PATCH …/suppliers/:supplierId` · `GET/POST …/goods-receipts` · `GET …/goods-receipts/:kabul` · `GET …/products/:productId/cost-history` | `catalog:product:write`. Ayrıntı aşağıda **Mal kabul** |
| `GET …/coupons` · `POST …/coupons` · `PATCH …/coupons/:couponId` | Liste `store:read`; açma ve `{ active }` ile açıp kapatma `store:write` (mağaza sahibi). Ayrıntı aşağıda **Kupon** |
| `GET …/returns` · `GET …/returns/:iade` | `order:read`. Liste `?status=requested\|approved\|rejected\|completed`; açık talepler önce. `:iade` kimlik ya da `IA-2026-001000` |
| `POST …/returns/:iade/decision` · `…/complete` | `order:refund` |
| `GET …/warranty-claims` · `GET …/warranty-claims/:garanti` | `order:read`. `:garanti` kimlik ya da `GT-2026-001000`; ayrıntı ürünün güncel stoğunu da verir |
| `POST …/warranty-claims/:garanti/decision` · `…/resolve` | `order:refund` |
| `GET/POST …/members` | `store:member:manage`. Eklenecek kişinin e-postası doğrulanmış olmalı (değilse 409); çıkarmada şart yok |
| `GET …/tickets` · `PUT …/tickets/:ticketId` | `support:read` / `support:respond`. Liste `?q=` (konu ve mesajda Türkçe tam metin; `DT-000123` yazılırsa doğrudan o talep), `?status=`, `?priority=` (`urgent`/`high`/`normal`/`low`) alır; tanınmayan süzgeç 400. Sıra: durum, öncelik, tarih. `PUT` gövdesinde `priority` verilmezse mevcut öncelik korunur |
| `GET …/notifications` · `…/unread-count` · `POST …/notifications/:id/read` · `…/read-all` | `notification:read` (mağazanın ORTAK kutusu: okundu işareti de ortak) |

Mağaza panelinde görülen sipariş birimi **pakettir** (`order_packages`), sipariş değil: kargo ve
hazırlık durumu paket üzerindedir. Neden: [data-model.md](../architecture/data-model.md#siparişin-iki-seviyesi).

## Yönetim paneli — `/api/admin/...`

Bu izinlerin kapsamı `global`'dir: mağazaya bağlı bir rol bunları **asla** vermez.

| Uç | İzin |
|---|---|
| `GET /api/admin/dashboard` | `store:read` + `user:read` |
| `GET /api/admin/users` | `user:read` |
| `POST /api/admin/users/:userId/roles` | `role:assign` |
| `PATCH /api/admin/users/:userId/status` | `user:write` (son yönetici askıya alınamaz) |
| `GET /api/admin/system` | `system:settings`. Veritabanı, önbellek, kuyruk ve worker nabzı (`checks`), açık sorunlar (`problems`), kuyruk başına bekleyen, dinleyici ve işlenemeyen mesaj (`queues`; sunucuya ulaşılamazsa `null`), yedek ve bakım işlerinin son durumu (`jobs`), bekleyen olaylar (`outbox`: sayı, en eskisinin yaşı, son hata), açık hata sayıları ve bu API kopyasının son 15 dakikalık istek ölçümleri (`metrics.routes`: rota deseni başına sayı, 5xx/4xx, p50/p95 ms; en yavaş 30 uç) |
| `POST /api/admin/system/queues/:queue/requeue` | `system:settings`. İşlenemeyen mesajları yeniden kuyruğa alır, `{ requeued, message }`. Bilinmeyen kuyruk 404, kuyruk sunucusu kapalıysa 409; denetim kaydına yazılır |
| `GET /api/admin/system/errors` · `POST …/errors/:fingerprint/resolve` | `system:settings`. Gruplanmış hatalar (`?status=open|resolved|all`, `?source=api|web|worker`). Çözüldü işaretlenen hata tekrar olursa yeniden açılır |
| `POST /api/admin/users/:userId/sessions/revoke` | `user:write`. Hesabın bütün oturumlarını kapatır (erişim jetonu hemen 401), yenileme jetonlarını ve hatırlanan cihazları iptal eder; hesabı askıya ALMAZ. Kendi hesabı 409 |
| `GET /api/admin/security` | `system:audit`. 24 saat / 7 günlük hatalı parola, kilitlenen kod, passkey hatası, engellenen deneme sayıları; açık oturum, askıdaki, doğrulanmamış ve passkey kullanan hesap sayıları; son 24 saatte en çok hedef alınan 10 hesap (`targetedAccounts`) ve en çok deneme yapan 10 IP (`sourceIps`, denenen hesap sayısıyla) |
| `GET /api/admin/security/events` | `system:audit`. Güvenlik olayları; `?q=` (e-posta, ad, IP), `?action=`, `?ip=`, `?userId=`, `?failures=1`. Geçersiz süzgeç 400. Hatalı parola denemeleri de kayıtta (kayıtsız adresler maskeli: `yo*****@ornek.com`) |
| `GET /api/admin/stores` · `PATCH /api/admin/stores/:storeId/status` | `store:read` / `store:approve`. Askıya alınca mağaza sahibine e-posta ve bildirim gider |
| `GET · POST /api/admin/categories` · `PUT · DELETE /api/admin/categories/:id` | `catalog:category:manage` (yalnız platform). Kategoriye `description`, `imageUrl` (yalnız yüklenmiş görsel), `position`, `status` (`active` / `hidden`), `seoTitle` (≤70), `seoDescription` (≤160), `parentId` yazılır. `PUT` gövdesinde `version` zorunlu (çakışma `409`); kısa ad (slug) değişmez; üst kategori kendisi ya da alt dalı olamaz (`400`). `DELETE`: ürünü ya da alt kategorisi olan kategori `409`, boş kategori silinir |
| `GET /api/pages/:slug` · `GET /api/admin/pages` · `GET · PUT /api/admin/pages/:slug` | Vitrin: herkese açık; yalnız **yayındaki** sayfa döner (kayıt yok ya da taslaksa `404`, istemci koddaki metne döner). Yönetim: `content:manage` (yalnız platform); yayınlamak ve yayındaki sayfayı değiştirmek `content:publish` ister. `slug` sabit listeden (hakkimizda, kvkk, gizlilik, cerez-politikasi, mesafeli-satis, iptal-iade, garanti, odeme-guvenlik, sss), başkası `400`. `PUT` gövdesi `{version, title, description, body, status}`: kayıt yokken `version` verilmez, varsa zorunlu (çakışma `409`). `body` düz yazıdır (≤30000), HTML değil; her kayıt değişmez geçmişe yazılır (`GET` yanıtında `revisions`) |
| `GET /api/site-settings/:key` · `GET · PUT /api/admin/site-settings/:key` | Footer, güven şeridi, iletişim, sosyal medya. `key` sabit listeden (`footer`, `header`, `maintenance`, `newyear`), başkası `400`. `newyear` verisi: `{message[≤120], snow, endsOn}`; `endsOn` `YYYY-MM-DD` ya da `null`, o gün dahil açık kalır, geçmiş tarihle yayın `400`. `header` verisi: `{links[1–8]{label,href,icon}}`, `href` yalnız site içi yol. Vitrin: herkese açık, yalnız **yayındaki** ayar `{ key, data, updatedAt }` (yok ya da taslaksa `200` ve `data: null`, istemci koddaki varsayılana döner; her sayfa açılışında konsola 404 düşmesin diye). Yönetim: `content:manage` (yalnız platform; mağaza/müşteri `403`, oturumsuz `401`); yayınlamak ve yayındaki ayarı değiştirmek `content:publish`, `maintenance` kaydı `system:settings` ister. `PUT` gövdesi `{version, status, data}`; kayıt yokken `version` verilmez, varsa zorunlu (çakışma `409`). `data`: `{tagline, contact{phone,email,hours}, trust[≤6]{icon,title,text}, groups[≤6]{title, links[≤10]{label,href}}, social[≤8]{label,url}}`. Bağlantı: site içi yol ya da izinli sitede `https`; `javascript:`, `data:`, `http:` ve izin dışı adres `400`. Her kayıt geçmişe (`revisions`) ve denetim kaydına (`content.setting_saved`) yazılır, yayın/taslak sonrası vitrin önbelleği hemen temizlenir |
| `GET /api/banners?alan=home_hero` | Herkese açık. Yayında ve zaman penceresi içindeki banner'lar (öncelik yüksek olan önde). Yönetim alanları (hak notu, sürüm, durum) dönmez |
| `GET · POST /api/admin/brands` · `PUT /api/admin/brands/:id` | `content:manage` (yalnız platform). `PUT` gövdesinde `version` zorunlu; eski sürümle gelen ikinci düzenleme `409`. Logo yalnızca panelden yüklenmiş görsel adresi; `status`: `active` / `hidden` (gizli marka vitrinde ve marka sayfasında görünmez) |
| `POST /api/admin/gorseller` | `content:manage`. Ham PNG / JPEG / WebP gövde, en fazla 2 MB; tür baytlardan doğrulanır (SVG kabul edilmez). `{ imageUrl }` döner |
| `GET · POST /api/admin/banners` · `GET · PUT /api/admin/banners/:id` · `POST …/:id/status` | `content:manage`. Durum: `draft → published ⇄ paused → archived → draft` (başka geçiş `400`). `published` kaydın `startsAt`/`endsAt` penceresi okuma anında uygulanır. Bağlantı yalnız site içi yol, görsel yalnız yüklenmiş dosya, `imageRights` (kullanım hakkı notu) zorunlu. Düzenleme ve durum geçişi `version` ister, çakışma `409` |
| `POST /api/admin/gorseller` | `content:manage`. Ham PNG/JPEG/WebP (2 MB); yanıttaki adres WebP, en çok 1920 px, üst veri temizlenmiş |
| `GET /api/stores/:id/reorder-suggestions?esik=5` · `GET …/supplier-performance` | `catalog:product:write`. Kritik stok için satın alma önerisi (son 30 gün satışı, son tedarikçi ve alış fiyatı) ve tedarikçi performansı; yalnız okur |
| `GET · POST /api/stores/:id/purchase-orders` · `GET · PUT …/:ref` · `POST …/:id/status` | `catalog:product:write`. Satın alma siparişi: taslak, `ordered` (verildi), `cancelled`; `received` mal kabulle kendiliğinden olur; en az bir kabulü olan sipariş elle de `received` yapılıp eksik kapatılabilir (kabul yoksa 409). Oluşturan ya da son düzenleyen onaylayamaz (403). Mal kabul `purchaseOrderId` ile siparişe bağlanır, kalan adet aşılamaz. `POST …/:id/send` siparişi e-postayla yollar; mağaza başına saatte 20 istek (429) |
| `GET /api/me/loyalty` | Oturum. Sadakat puanı bakiyesi, kural (`pointValueCents`, `maxRedeemPercent`) ve son 50 hareket (`earned`/`reversed`/`spent`/`restored`). Puan teslimde yazılır, ödemede `POST /api/orders` gövdesindeki `loyaltyPoints` ile harcanır |
| `GET /api/admin/banners/:id/revisions` | `content:manage`. Bannerın sürüm geçmişi (en yeni önce, en çok 50); her kayıt veya durum geçişi tetikleyiciyle yazılır, değiştirilemez. Eski sürüm forma yüklenip kaydedilerek geri alınır |
| `GET /api/admin/orders` · `/:orderId` | `order:read` |
| `GET /api/admin/tickets` · `PUT /api/admin/tickets/:ticketId` | `support:read` / `support:respond` |
| `GET /api/admin/notifications` · `…/unread-count` · `POST …/notifications/:id/read` · `…/read-all` | `notification:read` |

## OAuth 2.1 / OIDC

| Uç | Ne yapar |
|---|---|
| `GET /.well-known/openid-configuration` | Keşif belgesi |
| `GET /oauth/jwks` · `/oauth/jwks.json` | Açık anahtar seti |
| `GET /oauth/authorize` | Yetkilendirme — yalnızca `response_type=code`, **PKCE S256 zorunlu**. Giriş gerekiyorsa **göreli** `/giris?auth=…` adresine yönlendirir. `Accept: application/json` gönderen 302 yerine `{ redirectTo }` alır (telefon uygulaması). `prompt=login` açık oturumu yok sayar |
| `GET /oauth/authorize/request/:id` | Giriş ekranının bekleyen isteği okuması için |
| `POST /oauth/token` | `authorization_code` · `refresh_token` · `client_credentials`. Yenileme jetonu web istemcisine yalnız HttpOnly çerezle, `donanex-mobil` istemcisine gövdede verilir |
| `POST /oauth/revoke` | RFC 7009 — geçersiz jetona da `200` döner |
| `GET /oauth/userinfo` | OIDC kullanıcı bilgisi (Bearer) |

## Sağlık

| Uç | Ne yapar |
|---|---|
| `GET /api/health` | Süreç ayakta mı (hız sınırı ve oturum çözümü uygulanmaz) |
| `GET /api/ready` | Veritabanı erişilebilir mi (değilse 503); Redis'in durumu `checks.cache` alanında, kapalıysa uygulama çalışmayı sürdürür |

## Görsel yükleme

`POST /api/stores/:storeId/gorseller`

Gövde **multipart değil, ham ikili veridir**: dosyanın kendisi. `Content-Type` başlığı
`image/png`, `image/jpeg` ya da `image/webp` olmalıdır.

```js
await fetch(`/api/stores/${storeId}/gorseller`, {
  method: "POST",
  headers: { "Content-Type": file.type, Authorization: `Bearer ${token}` },
  body: file
});
```

Yanıt: `{ imageUrl: "/yuklenen/<32 onaltılık>.png", contentType, size }`

| Kural | Değer |
|---|---|
| En büyük boyut | 2 MB |
| Kabul edilen türler | PNG, JPEG, WebP |
| Tür denetimi | Dosyanın **ilk baytlarından**; `Content-Type` başlığı tek başına yetmez |
| Dosya adı | **Sunucu üretir** — istemciden gelen ad hiç kullanılmaz |
| SVG | Kabul edilmez (içinde script çalışabilir) |

Dönen adres `GET /yuklenen/<ad>` ile herkese açık olarak sunulur ve ürün kaydında
`imageUrl` alanına yazılabilir.

## Medya kütüphanesi

Marka, banner, bilgi sayfası ve ürün görselleri için ortak, kapsamlı kütüphane. İki kapsam, aynı uçlar:

| Kapsam | Yol | İzin |
|---|---|---|
| Platform | `/api/admin/media` | `media:*`, **bağlamsız** (yalnız global rol; mağaza sahibi platform medyasına giremez) |
| Mağaza | `/api/stores/:storeId/media` | `media:*`, **o mağaza** kapsamında |

| Uç | İzin | Not |
|---|---|---|
| `GET …/media` | `media:read` | `?q=` (ad, alt metin, kaynak), `?etiket=`, `?arsiv=1`, `?yayinlanabilir=1|0`, `?sayfa=`, `?adet=` (en çok 100). Yanıt `{ items, total, page, pageSize, pages }` |
| `POST …/media` | `media:upload` | Gövde **ham ikili** (PNG/JPEG/WebP). Açıklayıcı alanlar URL kodlu başlıklarda: `X-Dosya-Adi`, `X-Alt-Metin`, `X-Etiketler` (virgüllü), `X-Kaynak`, `X-Hak-Durumu` (`unknown|owned|licensed|permission`). 201; aynı içerik aynı kapsamda varsa **200** + `duplicate: true` ve mevcut kayıt |
| `PATCH …/media/:mediaId` | `media:update` | `altText`, `tags`, `source`, `rightsStatus`; gönderilmeyen alan kalır. Arşivli kayıt 409 |
| `POST …/media/:mediaId/archive` | `media:archive` | Silmez, arşivler. Bir ürün/marka/mağaza kullanıyorsa **409**. Tekrarı sessizce başarılı |
| `GET …/media/:mediaId/usage` | `media:read` | `{ media, usage: [{ kind: product|brand|store|category|banner, id, name, field }] }` |

Kayıt: `id, storeId (null=platform), url (/yuklenen/<ad>), originalName, mimeType, sizeBytes, width, height, altText, tags, source, rightsStatus, publishable, createdAt, archivedAt`.

| Kural | Değer |
|---|---|
| En büyük boyut / ölçü | 5 MB · en az 16 px, en çok 6000 px kenar ve 24 milyon piksel |
| Tür denetimi | Dosya imzasından (PNG/JPEG/WebP); `Content-Type` yalnız kapı. **SVG kabul edilmez** |
| Dosya adı | Diske yazılan sunucuda üretilir; `originalName` yalnız gösterim, temizlenmiş saklanır |
| `publishable` | `rightsStatus ≠ unknown` **ve** kaynak notu dolu. Değilse ürün, marka, kategori ya da banner bu görselle yayına alınamaz (400). Zaten yayında olan görsel yeniden sorulmaz |
| Başka kapsamın kaydı | 404 (varlığı sızdırılmaz); başka mağaza numarası 403 |
| Hız sınırı | Yükleme 15 dakikada 60 |

Hatalı yüklemede (sahte imza, büyük dosya, kayıt hatası) hiçbir kayıt açılmaz ve yarım dosya bırakılmaz; yayındaki mevcut görsele dokunulmaz.

## Sipariş verme: tekrar koruması ve fiyat onayı

`POST /api/orders`

- **`Idempotency-Key` başlığı** (isteğe bağlı, 16–100 karakter: harf, rakam, `-`, `_`): aynı
  deneme 15 dakika içinde tekrarlanırsa yeni sipariş açılmaz, ilk siparişin yanıtı döner. Anahtar
  alıcıya bağlı (giriş yapmışsa kullanıcı, misafirse iletişim e-postası).
- **`expectedTotalCents`** (gövdede, isteğe bağlı): istemcinin ekranda gösterdiği toplam. Sunucunun
  o an hesapladığı toplam farklıysa sipariş açılmaz: `409`,
  `details: { reason: "price_changed", expectedTotalCents, totalCents }`. Kullanıcı yeni toplamı
  görüp yeniden onaylar.
- Aynı sepetten eşzamanlı iki istek tek sipariş açar (sepet satırı kilitlenir); ikinci istek `409`.
- **`couponCode`** (gövdede, isteğe bağlı): mağaza kuponu. Geçersizse sipariş açılmaz: `409`,
  `details: { reason: "coupon_invalid", code }`. `expectedTotalCents` indirimli toplamdır.

## Ödeme (iyzico)

| İstek | Not |
|---|---|
| `GET /api/payments/methods` | `{ mode: "simulated" \| "iyzico" }` |
| `POST /api/orders/:orderId/checkout-form` | `{ trackingCode? }`. Sahiplik: hesap ya da takip kodu. `{ paymentPageUrl }`; benzetim modunda `409` |
| `POST /api/payments/iyzico/callback` | iyzico'nun form gönderimi (`token`); `303` ile `/odeme/:orderId?sonuc=…` |
| `GET /api/admin/provider-refunds?status=` · `POST …/:refundId/retry` · `POST …/:refundId/resolve` | Sistem genelinde `order:refund`. Yeniden deneme yalnızca `failed`; elle tamamlama `failed`/`needs_review` ve `note` zorunlu |
| `POST /api/payments/iyzico/webhook` | `X-IYZ-SIGNATURE-V3` zorunlu; imzasız, eski ya da tekrar eden olay işlenmez |

Ayrıntı ve kurulum: [payments.md](../features/payments.md). Benzetim ucu (`POST /api/orders/:orderId/payment`) yalnızca
`PAYMENTS_MODE=simulated` iken açık; üretimde benzetim açılamaz.

## Analitik

`GET /api/stores/:storeId/analytics?days=7|30|90` (mağaza, `order:read`; çalışan dahil) ve
`GET /api/admin/analytics?days=…` (sistem genelinde `order:read`). Varsayılan 30 gün; başka değer
`400`. Satış = ödemesi alınmış siparişin iptal edilmemiş paketleri; tutar satırın kupon
indirimi düşülmüş hâli, komisyon öncesi, kuruş.

- Mağaza: `summary` (`revenue`, `units`, `productsSold`, `customers`, `returningCustomers`),
  `topProducts` (10), `categories`, `returnRates` (en az 3 satılan, tamamlanmış iade / satılan),
  `stockForecast` (son 30 günün satış hızına göre 14 gün içinde tükenebilecekler: `dailySales`,
  `daysLeft`).
- Platform: `summary` (`orders`, `collected`, `averageOrder`, `newUsers`), `topStores`, `categories`.

Yanıtlarda müşteri kişisel verisi yoktur; müşteriler yalnızca sayılır (hesap ya da misafir e-postası
sayımda ayırt edici olarak kullanılır, yanıta girmez).

## Ürün varyantları

Her varyant, kendi stok kodu (SKU), stoğu ve fiyatı olan ayrı bir ürün satırıdır; varyant grubu
bunları bağlar ve seçenek eksenlerini (1–3, ör. `Kapasite`, `Renk`) tanımlar. Varyantta SKU
zorunlu ve mağaza içinde tekildir.

| İstek | Not |
|---|---|
| `GET /api/stores/:storeId/products/:productId/variants` | `catalog:product:read`. `{ group, options, siblings, storeGroups }` |
| `POST …/products/:productId/variant-group` | `catalog:product:write`. `{ name, axes: ["Kapasite"], options: { Kapasite: "16 GB" } }`: ürünü ilk varyant yapar. SKU'suz ürün `400`, zaten grupta `409` |
| `POST …/products/:productId/variants` | `{ options, sku, price?, stock? }`: gruptaki üründen yeni varyant (açıklama, görsel, kategori, marka kopyalanır). Aynı seçenek ya da kullanılan SKU `409` |
| `PUT …/products/:productId/variant` | `{ groupId, options }` gruba al / seçeneği değiştir; `{ groupId: null }` gruptan çıkar (boşalan grup silinir). Başka mağazanın grubu `404` |

Vitrin: `GET /api/products` grubu **tek kart** döndürür; temsilci, filtrelere uyan varyantlar
arasından stokta olan en ucuzudur, kartta `variantCount` var. `GET /api/products/:magaza/:urun`
`variantAxes`, `variantOptions` ve satıştaki `variants[]` (`{ id, slug, sku, options, stock, price }`)
döndürür; seçim kardeş ürünün adresine gider. Sepet satırı ve sipariş kalemi `variantLabel`
taşır (`"Kapasite: 32 GB · Renk: Siyah"`); sipariş kalemindeki, sipariş anının kaydıdır.

## Risk puanı (yalnızca inceleme desteği)

Sipariş, verildiği ana göre kayıtlardan açıklanabilir sinyallerle puanlanır (0–100; 25+ orta, 50+
yüksek). Puan **hiçbir işlemi otomatik engellemez**; sipariş iptal edilmez, ödeme durdurulmaz.

| İstek | Not |
|---|---|
| `GET /api/admin/risk` | Sistem genelinde `order:read`. Son 30 günün (en yeni 500) siparişleri; varsayılan orta ve yüksek, puana göre. `?level=low\|medium\|high`, `?reviewed=false`. Her satır `{ orderNumber, score, level, reasons: [{ code, weight, label }], review }` |
| `GET /api/admin/orders/:siparis/risk` | Tek siparişin puanı ve gerekçeleri |
| `POST /api/admin/orders/:siparis/risk-review` | Sistem genelinde `order:refund`. `{ decision: "legit" \| "suspicious", note? }`; şüphelide not zorunlu. Yalnızca kayıt; en son karar geçerli |

Sinyaller: `very_high_value` / `high_value`, `guest_high_value`, `new_account`, `bulk_quantity`,
`velocity` (aynı e-postayla 24 saatte 3+ sipariş), `failed_payments`, `failed_signins`,
`account_recovery` (24 saatte parola sıfırlama / kurtarma kodu / cihaz eşleştirme),
`contact_mismatch`, `unusual_amount`; güvenilir geçmiş (`trusted_history`) puanı düşürür.
Mağaza paket ayrıntısında (`GET …/orders/:paket`) yalnızca `risk: { level, review: { decision } }`
görünür: gerekçeler müşterinin hesap güvenliği bilgisidir, satıcıyla paylaşılmaz.

## Mutabakat

`GET /api/stores/:storeId/reconciliation` (mağaza, `order:refund`) ve `GET /api/admin/reconciliation`
(platform, sistem genelinde `order:refund`). `?from=YYYY-AA-GG&to=YYYY-AA-GG` (varsayılan bugün dahil
son 30 gün, en fazla 366 gün; gün sınırı Europe/Istanbul). Yanıt `{ from, to, days[], totals, issues[] }`,
tutarlar kuruş.

- Komisyon: sipariş anında pakete yazılan oran (`commission_bps`, şu an 1000 = %10) üzerinden; iade edilen
  tutarın komisyonu geri döner. Mağaza: `commission`, `payout` (hakediş = net satış − iadeler − net komisyon);
  platform: `commission` (komisyon geliri), `payout` (mağazalara hakediş). Mağaza paket ayrıntısında
  `commissionBps`, `commission`, `payout`.
- Mağaza günü: satışın günü başarılı ödemenin günüdür. `packages`, `gross`, `discount`, `sales` (net
  satış), iadeler türüne göre `cancellations` / `returns` / `warranty` / `manual`, `refunds`, `net`.
- Platform günü: `payments`, `collected` (tahsilat), `orderTotal`, `discount`, `refunds`, `net`.
- `issues` tarih aralığından bağımsızdır (en yeni 200): `missing_refund` (ödenmiş paket iptal, iade
  ödenenden az), `excess_refund`; yalnızca platformda `missing_payment`, `amount_mismatch`,
  `duplicate_payment`, `paid_but_unsettled`, `provider_refund_pending`, `payment_review_unresolved`,
  `package_total_mismatch`. Otomatik iade edilen fazla ödeme satış sayılmaz. Her biri `{ code, orderNumber,
  storeName, expected, actual, at }`.

Ödenmiş siparişte iptal edilen paket için ödenen tutarın kalanı `refunds` tablosuna `kind:
"cancellation"` olarak aynı transaction'da yazılır.

## Mal kabul

Tedarikçiden gelen ürünün stoğa girişi ve alış fiyatı. Ürünü düzenleyebilen (`catalog:product:write`,
mağaza çalışanı dahil) kullanır. Alış fiyatı yalnızca kabul kalemlerinde durur; vitrin yanıtlarında yok.

| İstek | Not |
|---|---|
| `POST /api/stores/:storeId/suppliers` | `{ name, taxNumber?, note? }`. Ad mağazada tekil (büyük/küçük harf duyarsız), vergi no 10–11 hane. Aynı ad `409` |
| `PATCH /api/stores/:storeId/suppliers/:supplierId` | `{ active }`. Tedarikçi silinmez; pasif tedarikçiye kabul yapılamaz (`409`) |
| `POST /api/stores/:storeId/goods-receipts` | `{ supplierId, invoiceNumber?, invoiceDate? (YYYY-AA-GG, ileri tarih olamaz), note?, items: [{ productId, quantity, unitCost }] }` (en fazla 100 satır, ürün tekrarı yok). Her satırın adedi stoğa eklenir; stok defterine `goods_receipt` nedeni ve `MK-2026-001000` numarasıyla yazılır. Başka mağazanın ürünü ya da tedarikçisi `404`, arşivlenmiş ürün `409`. Yanıt `{ id, reference, totalCostCents, unitCount }` |
| `GET …/goods-receipts` | `?q=` (kabul no, fatura no, tedarikçi), `?supplierId=` |
| `GET …/goods-receipts/:kabul` | Kimlik ya da `MK-…`; kalemler ve toplam |
| `GET …/products/:productId/cost-history` | Alış geçmişi (en yenisi önce) ve `lastCost`, `averageCost` (adet ağırlıklı), `totalQuantity`, güncel satış `price` |

Kabul değiştirilemez (veritabanı tetikleyicisi). Hatalı kabul ürün formundaki stokla düzeltilir.
Siparişte ya da kabulde geçen ürün silinmez, arşivlenir.

## Kupon

Mağaza kuponu: indirimi kuponu açan mağaza karşılar ve yalnızca o mağazanın paketine uygulanır;
siparişte tek kupon. Kod platform genelinde tekildir (büyük harf, `A-Z 0-9 -`, 4–30).

| İstek | Not |
|---|---|
| `POST /api/stores/:storeId/coupons` | `{ code, kind: "percent" \| "fixed", percent?, amount?, minSubtotal?, maxDiscount?, startsAt?, endsAt?, usageLimit?, perUserLimit? }`. Yüzde 1–90 (aşağı yuvarlanır, `maxDiscount` ile kesilir). Sabit tutarda `minSubtotal` indirimden büyük olmalı. Tutarlar TL. Kod kullanılıyorsa `409` |
| `PATCH /api/stores/:storeId/coupons/:couponId` | `{ active: true \| false }`. Kupon silinmez; kapatılır |
| `GET /api/stores/:storeId/coupons` | Kullanım sayısı (`used`) ve verilen toplam indirim (`totalDiscount`) ile |

Kurallar sipariş anında kupon satırı kilitlenerek denetlenir (süre, en az tutar, toplam ve kişi
başı sınır); eşzamanlı siparişler sınırı birlikte aşamaz. Kişi başı sınır hesaba, misafirde
sipariş e-postasına bağlıdır (özet olarak saklanır). Paketi iptal edilen ya da ödemesi başarısız
siparişteki kullanım sayılmaz. İndirim satırlara orantılı dağıtılır; iade ve garanti para
iadesi satırın **ödenen** birim fiyatından yapılır. Sipariş ve paket yanıtları `discount`,
`couponCode` ve paketin net tutarını (`total`) taşır.

## Demo girişi

Yalnızca `DEMO_LOGIN=true` iken çalışır.

| Uç | Açıklama |
|---|---|
| `GET /api/auth/demo` | `{ enabled }`. Giriş ekranı düğmeleri buna göre gösterir. |
| `POST /api/auth/demo` | `{ account: "customer" \| "store", authRequestId }`. Parola girişiyle aynı yanıt (`redirectTo`, oturum çerezi). Kapalıysa `404`. |

Demo hesabıyla gelen her yazma isteği ve `GET /api/me/data-export` `403 demo_read_only` döner. `GET /api/me`
yanıtındaki `isDemo` arayüzdeki şeridi açar.

## Passkey (WebAuthn)

Bütün tören istekleri tarayıcının `Origin` başlığıyla gelmeli ve bu adres sitenin kendi adreslerinden
biri olmalı (PUBLIC_URL ve geliştirmedeki yerel adresler).

| Uç | Açıklama |
|---|---|
| `POST /api/auth/passkey/options` | Giriş seçenekleri: `{ ceremonyId, options }` (`options` → `startAuthentication`). Kullanıcı adı sorulmaz. |
| `POST /api/auth/passkey/verify` | `{ ceremonyId, response, authRequestId }`. Başarılıysa parola girişiyle aynı yanıt (`redirectTo`, oturum çerezi); e-posta kodu yok. Başarısızlıkta hep `401` ve aynı mesaj. |
| `GET /api/me/passkeys` | Kendi passkey'leri (ad, tür, eşitleniyor mu, eklenme, son kullanım). Açık anahtar verilmez. |
| `POST /api/me/passkeys/options` | Kayıt seçenekleri (`startRegistration`). En fazla 10 passkey. |
| `POST /api/me/passkeys` | `{ response, name? }` → `201`. Hesap sahibine e-posta ve bildirim. |
| `PATCH /api/me/passkeys/:id` | `{ name }`. Başkasının passkey'i `404`. |
| `DELETE /api/me/passkeys/:id` | Siler; hesap sahibine e-posta ve bildirim. Başkasının passkey'i `404`. |

## Güvenlik merkezi

| Uç | Açıklama |
|---|---|
| `GET /api/me/security` | `{ score, level, checks[], sessions[], passkeyCount, trustedDeviceCount, events[] }`. Oturumlarda `current: true` bu cihaz. |
| `DELETE /api/me/sessions/:id` | Oturumu uzaktan kapatır; o oturumun erişim jetonu hemen `401` alır, yenileme jetonları iptal. Başkasının oturumu `404`. |
| `POST /api/me/sessions/revoke-others` | Bu cihaz dışındaki bütün oturumları kapatır: `{ revoked }`. |
| `DELETE /api/me/trusted-devices` | "Bu cihazı hatırla" ile kod sorulmayan cihazları unutturur. |
| `POST /api/me/recovery-codes` | `{ currentPassword }` → `{ codes: ["ABCD-EFGH", …10], remaining }`. Eski kodların hepsi geçersiz olur; açık kodlar yalnızca bu yanıtta (`Cache-Control: no-store`), sunucuda HMAC özetleri. Kalan sayı `GET /api/me/security` → `recoveryCodesRemaining` |
| `POST /api/me/totp/setup` | `{ currentPassword }` → doğrulama uygulaması için sır ve karekod adresi; kod girilene kadar açılmaz |
| `POST /api/me/totp/enable` | `{ code }` — ilk kod doğruysa açar. Girişte `POST /api/auth/sign-in` artık `method: "totp"` döner ve e-posta göndermez; e-posta isteyene `/api/auth/sign-in/resend` ile gider |
| `POST /api/me/totp/disable` | `{ currentPassword }` — kapatır |
| `GET /api/me/push` | `{ publicKey }` — tarayıcı bildirimi anahtarı; `null` ise özellik kapalı |
| `PUT /api/me/push` | `{ subscription }` (`PushSubscription.toJSON()`). Yalnızca bilinen tarayıcı servisleri kabul edilir (400); oturuma bağlıdır |
| `DELETE /api/me/push` | `{ endpoint }` — bu tarayıcının aboneliğini siler |
| `POST /api/me/email/verification` | Yeni e-posta doğrulama bağlantısı gönderir (3 gün geçerli; önceki bağlantı geçersiz olur). Adres zaten doğrulanmışsa göndermez: `{ sent: false, alreadyVerified: true }`. 15 dakikada 5 istek. |

## İade (cayma)

Müşteri teslim edilen paket için **teslimden itibaren 14 gün** içinde talep açar; mağaza onaylar ya
da gerekçeyle reddeder; ürün geri gelince her kalemi işaretleyip tamamlar.

| Uç | Açıklama |
|---|---|
| `POST /api/me/returns` | `{ packageId, reason, note?, items: [{ productId, quantity }] }`. Sebepler: `defective`, `wrong_item`, `not_as_described`, `damaged_in_shipping`, `changed_mind`, `other` (`other` için `note` zorunlu). Paket teslim edilmemişse, süre dolduysa, pakette açık talep varsa ya da adet satın alınandan (önceki reddedilmemiş talepler düşülür) fazlaysa `409`. Başkasının paketi `404`. Yanıt `{ id, reference: "IA-2026-001000" }` |
| `GET /api/me/returns` | Müşterinin talepleri. Sipariş detayında her paket ayrıca `deliveredAt`, `returnableUntil`, `refunded` ve `returns[]` taşır (misafir takibinde bunlar yok) |
| `POST /api/stores/:storeId/returns/:iade/decision` | `{ decision: "approve" \| "reject", note? }`; ret için `note` zorunlu (müşteriye e-postayla gider) |
| `POST /api/stores/:storeId/returns/:iade/complete` | `{ items: [{ productId, condition: "resaleable" \| "damaged" }] }`, talepteki her ürün tam bir kez. Yalnızca `resaleable` stoğa döner. Para iadesi (`refunds`, yalnızca eklenen kayıt) kalemlerin satın alındığı fiyattan yazılır. Paketteki her şey iade edildiyse paket `refunded` olur. Yanıt `{ refundCents, restocked, packageStatus }` |

Paketi elle `refunded` yapmak (`PATCH …/orders/:packageId/status`) paketin kalan tutarı için `manual`
para iadesi kaydı yazar ve **stoğu geri vermez**; açık iade talebi varken `409`. İptal (`cancelled`)
eskisi gibi stoğu geri verir.

Olaylar: `return.requested` (mağazaya bildirim, müşteriye e-posta), `return.approved`,
`return.rejected`, `return.completed` (müşteriye e-posta ve bildirim).

## Garanti

Teslim edilen paketteki ürün için **teslimden itibaren 2 yıl** içinde arıza bildirilir. Tek talep tek
ürün içindir; aynı üründe açık talep varken yenisi açılamaz. Tamamlanmış iadeyle geri verilen adet düşülür.

| Uç | Açıklama |
|---|---|
| `POST /api/me/warranty-claims` | `{ packageId, productId, quantity?, description }` (açıklama 10–2000 karakter). Teslim edilmemiş paket, süre dolması, fazla adet ya da açık talep `409`; başkasının paketi `404` |
| `POST /api/stores/:storeId/warranty-claims/:garanti/decision` | `{ decision: "approve" \| "reject", note? }`; ret için `note` zorunlu |
| `POST /api/stores/:storeId/warranty-claims/:garanti/resolve` | `{ resolution: "repaired" \| "replaced" \| "refunded", note? }`. Onarımda `note` zorunlu. Değişimde yeni ürün stoktan düşer (stok yetmezse `409`). Para iadesinde satın alma fiyatından `refunds` kaydı (`kind: "warranty"`) yazılır. Arızalı ürün hiçbir sonuçta stoğa dönmez |

Sipariş detayında her paket `warrantyUntil` ve `warrantyClaims[]` taşır (misafir takibinde yok).
Olaylar: `warranty.requested` (mağazaya bildirim), `warranty.approved`, `warranty.rejected`,
`warranty.resolved` (müşteriye e-posta ve bildirim).

## Hesap kurtarma kodları

E-postasına erişemeyen kullanıcı girişin ikinci adımında e-posta kodu yerine kurtarma kodu verir:
`POST /api/auth/sign-in/verify` `{ challengeId, recoveryCode: "ABCD-EFGH", authRequestId }`. Parola adımı yine
zorunlu; yanlış kod e-posta koduyla aynı deneme sayacını (5) harcar. Kod tek kullanımlıktır (atomik
tüketim). Başarılı girişte diğer bütün oturumlar ve hatırlanan cihazlar kapatılır, cihaz hatırlanmaz,
hesap sahibine e-posta ve bildirim gider (`user.recovery_code_used`). Denetim kaydında kodların kendisi tutulmaz.

## QR ile cihaz eşleştirme

Girişli bir cihaz (telefon), yeni bir cihazdaki girişi QR okutarak onaylar. QR tek başına giriş sağlamaz.

| Uç | Açıklama |
|---|---|
| `POST /api/auth/qr/start` | Girişsiz. `{ pairingId, pollToken, scanUrl, code, expiresAt }`: 2 dakikalık, tek kullanımlık. `scanUrl` = `<PUBLIC_URL>/eslestir#t=<belirteç>` (QR'ın içeriği); `pollToken` yalnızca yeni cihazda kalır. `code` 2 haneli sayıdır. 15 dakikada 30 istek |
| `POST /api/auth/qr/poll` | `{ pairingId, pollToken, authRequestId? }` → `pending` / `denied` / `expired`; onaylandıysa istek tamamlanır ve oturum BU cihaza açılır (giriş yanıtıyla aynı: `user`, `redirectTo`). Yanlış belirteç ya da ikinci kullanım `401` |
| `POST /api/me/qr/inspect` | Girişli. `{ scanToken }` → isteyen cihaz, IP, zaman. Sayı gösterilmez |
| `POST /api/me/qr/approve` | Girişli. `{ scanToken, code, approve? }`: yeni cihazdaki sayı yazılmalı; 3 yanlışta istek reddedilir. `approve: false` reddeder |

Belirteçlerin yalnızca HMAC özetleri tutulur (`device_pairings`). Onay ve ret, onaylayanın güvenlik geçmişine;
giriş, `yontem: "qr"` ile `user.signed_in` olarak yazılır ve yeni cihaz bildirimi her zamanki gibi gider.

## Tarayıcı hata bildirimi

`POST /api/telemetry/errors` `{ message, path }` — giriş gerekmez, 15 dakikada 60 istek, her zaman `204`. Web arayüzü
yakalanmamış hataları buraya bildirir (sayfa başına aynı hata bir kez, en fazla 10). Sunucu e-posta, uzun sayı ve
belirteçleri maskeler; yolun sorgu dizesi ve `#` kısmı atılır, kimlikler yer tutucuya çevrilir. API'deki beklenmeyen
hatalar (500) da aynı kayda (`source: "api"`, istek numarasıyla) düşer.
