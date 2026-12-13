# ADR-0071: Yayın öncesi güvenlik denetimi: gerçek istemci IP'si ve ikinci kat yetki

**Karar:** Denetimde (bulgular `docs/SECURITY.md` → "Güvenlik denetimi") iki açık kapatıldı. (1) nginx, istemci adresini
Caddy'nin yazdığı `X-Real-IP` başlığından alır (`real_ip_header`, yalnızca Docker özel ağlarından gelen istekte);
böylece üretimde istek sınırları ziyaretçi başına işler. (2) `ListUsers` sorgusu handler içinde de `user:read` ister
(diğer yönetim uçlarındaki ikinci kat deseniyle aynı). Her ikisi regresyon testiyle korunur (`tests/unit/denetim.test.ts`).
**Neden:** Caddy arkasında nginx `$remote_addr` olarak Caddy'nin konteyner adresini görüyordu; API'deki hız sınırları ve
nginx `limit_req` herkes için tek kova olurdu — tek kişi 10 hatalı girişle bütün siteyi girişe kilitleyebilirdi. İkinci
kat yetki, rota korumasının yanlışlıkla kalkması durumunda kullanıcı dökümünün açılmasını önler.
**Sınır:** Geliştirmede web portu doğrudan açık olduğundan `X-Real-IP` orada taklit edilebilir (üretimde port kapalı,
Caddy başlığı kendisi yazar). Hesap başına kilit ve 2FA yok; anahtar yenileme ve üretim ayarları manuel (SECURITY.md).
