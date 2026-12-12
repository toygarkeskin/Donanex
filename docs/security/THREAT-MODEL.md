# Tehdit modeli

## Korunan varlıklar

Hesaplar ve oturumlar · kişisel veri (ad, e-posta, telefon, adres) · sipariş, stok, fiyat ve iade kayıtları ·
mağaza hakedişi · imzalama ve şifreleme anahtarları · yedekler.

## Güven sınırları

1. Tarayıcı ve mobil uygulama → nginx → API (güvenilmeyen girdi)
2. iyzico → webhook ve geri dönüş ucu (imzalı ama doğruluğu sağlayıcıya sorulur)
3. API / Worker → PostgreSQL, Redis, RabbitMQ, SMTP (iç ağ)
4. Mağaza kullanıcısı → başka mağazanın verisi (kiracı sınırı)
5. GitHub Actions → GHCR (tedarik zinciri)

## Tehditler

| Tehdit | Önlem | Kalan risk |
|---|---|---|
| Parola deneme / doldurma | IP hız sınırı, hesap başına artan bekleme, e-posta kodu, passkey | Saldırgan sahibini bekletebilir (güvenilen cihaz, passkey ve parola sıfırlama açık kalır); önbellek yoksa hesap sınırı uygulanmaz |
| Yenileme jetonu hırsızlığı | Döndürme, yeniden kullanımda aile iptali, koşullu güncelleme | Çalınan jeton ilk kullanan olursa sahibi yenileyene kadar geçerlidir |
| Yetkisiz kayda erişim (IDOR) | Sahiplik sorgunun parçası, mağaza kapsamlı izin | Yeni uç eklerken izin ve test unutulabilir |
| Fiyat / toplam oynama | Sunucuda hesap, fiyat değişiminde onay | |
| Aşırı satış, çift sipariş | Satır kilidi, koşullu stok düşümü, Idempotency-Key | |
| Çift iade | İade ve garanti adetleri birlikte sayılır, paket tutarı tavanı | Sadakat puanlı iade tutarı (A1) |
| Sahte ya da tekrarlanan webhook | HMAC, zaman toleransı, tekrar kaydı, sonucu sağlayıcıya sorma | Gerçek sağlayıcıyla doğrulanmadı |
| XSS ile jeton çalma | `v-html` yok, CSP | Erişim jetonu tarayıcıda; XSS olursa kısa süre kullanılabilir |
| CSRF | SameSite çerez, `originGuard` | |
| Zararlı dosya | Bayt imzası, boyut sınırı, ayrı sunum | İçerik antivirüs taramasından geçmez |
| Sır sızması | `.env` depoda yok, gizli anahtar taraması, üretim ayar denetimi | Sunucu erişimi ele geçirilirse anahtarlar okunur (KMS yok) |
| Bağımlılık / Actions ele geçirilmesi | SHA sabitleme, Dependabot, CodeQL, `npm audit` | İmajlar imzalanmıyor |
| Hizmet engelleme | nginx `limit_req`, gövde sınırları, sorgu zaman aşımı | Yük testi yapılmadı |

## Kapsam dışı

Barındırma sunucusunun sertleştirilmesi, ağ güvenlik duvarı, KVKK hukuki uyumu.
