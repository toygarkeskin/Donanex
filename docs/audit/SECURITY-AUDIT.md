# Güvenlik denetimi

12 Aralık 2026. Yöntem: kod incelemesi ve tek kullanımlık veritabanında uçtan uca testler. Sızma testi, dinamik
tarama ve resmi OAuth/OIDC uyumluluk testi **yapılmadı**. Alınan önlemlerin ayrıntılı listesi:
[docs/SECURITY.md](../security/hardening.md). Tehdit modeli: [threat-model.md](../security/threat-model.md).

## İncelenen alanlar

| Alan | Gözlem |
|---|---|
| Kimlik doğrulama | scrypt (N=2^16); e-posta kodu 5 denemede ölür; sıfırlama tek kullanımlık ve hesap varlığını ele vermez |
| Jetonlar | RS256; erişim 15 dk, yenileme 14 gün; döndürme ve aile iptali; eşzamanlılık açığı (D3) kapatıldı |
| Yetkilendirme | Rota ve handler düzeyinde izin; mağaza kapsamı; başkasının kaydı 404 |
| CSRF | `originGuard` yabancı Origin ve cross-site isteği reddeder (testli) |
| Enjeksiyon | Parametreli sorgu; arama joker karakterleri etkisiz (testli) |
| XSS | Arayüzde `v-html` / `innerHTML` kullanımı yok; nginx CSP |
| Yükleme | Tür bayt imzasından doğrulanır; boyut ve sayı sınırı |
| Webhook | HMAC imza, zaman toleransı, tekrar kaydı; tekrar mantığı hatası (D2) kapatıldı |
| Sırlar | Depoda yalnızca örnek `.env` dosyaları; üretimde zayıf ayar açılışta reddedilir |
| Kişisel veri | Telefon ve adres AES-256-GCM ile şifreli; döküm ve silme ucu |
| Bağımlılıklar | `npm audit` (arka uç ve arayüz) 0 açık |
| Tedarik zinciri | Actions SHA ile sabitlendi; CodeQL ve Dependabot açık |

## Sonuç

Bilinen kritik açık kalmadı. İki yüksek önemli iş mantığı hatası (çift iade, webhook kaybı) ve bir orta önemli
jeton yarışı bu denetimde düzeltildi. Açık maddeler: [INITIAL-FINDINGS.md](INITIAL-FINDINGS.md#açık-bulgular).
Gerçek satıştan önce en azından A3 ele alınmalı ve bağımsız bir güvenlik testi yapılmalıdır.
