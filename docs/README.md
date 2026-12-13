# Belgeler

Donanex'in teknik ve işletme belgeleri. Başlamak için [ana README](../README.md), katkı için
[CONTRIBUTING.md](../CONTRIBUTING.md).

## Mimari ve veri

| Belge | Ne anlatır |
|---|---|
| [ROADMAP.md](ROADMAP.md) | Sıradaki işler |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Katmanlar, CQRS, bağımlılık yönü, olay akışı (outbox) |
| [DATA-MODEL.md](DATA-MODEL.md) | Tablolar, ilişkiler, migration geçmişi |
| [API.md](API.md) | HTTP uçları, yetkiler, hata biçimi |
| [DECISIONS.md](DECISIONS.md) | Alınan kararlar ve gerekçeleri (numaralı kayıt) |

## Güvenlik ve veri koruma

| Belge | Ne anlatır |
|---|---|
| [AUTH.md](AUTH.md) | OAuth 2.1 / OIDC, iki adımlı doğrulama, passkey, oturumlar |
| [SECURITY.md](SECURITY.md) | Güvenlik denetimi bulguları ve canlıya almadan önce liste |
| [SIFRELEME.md](SIFRELEME.md) | Alan şifreleme (AES-256-GCM), anahtar yönetimi |
| [YEDEKLEME.md](YEDEKLEME.md) | Şifreli yedek, geri yükleme, doğrulama |

## Denetim (12 Aralık 2026)

| Belge | Ne anlatır |
|---|---|
| [RELEASE-READINESS.md](audit/RELEASE-READINESS.md) | Yayın hazırlığı durumu ve kalan işler |
| [INITIAL-FINDINGS.md](audit/INITIAL-FINDINGS.md) | Düzeltilen ve açık bulgular |
| [FEATURE-VERIFICATION.md](audit/FEATURE-VERIFICATION.md) | Özellik bazında doğrulama durumu |
| [SECURITY-AUDIT.md](audit/SECURITY-AUDIT.md) · [THREAT-MODEL.md](security/THREAT-MODEL.md) | Güvenlik denetimi ve tehdit modeli |
| [AUTHENTICATION-AND-AUTHORIZATION.md](security/AUTHENTICATION-AND-AUTHORIZATION.md) | Kimlik ve yetki: kanıt özeti |
| [TEST-RESULTS.md](audit/TEST-RESULTS.md) · [QUALITY-REPORT.md](audit/QUALITY-REPORT.md) | Çalıştırılan komutlar ve kalite |
| [REPOSITORY-INVENTORY.md](audit/REPOSITORY-INVENTORY.md) | Depo envanteri |

## İş akışları

| Belge | Ne anlatır |
|---|---|
| [ODEME.md](ODEME.md) | iyzico pazaryeri, benzetim, komisyon ve hakediş |
| [ICERIK.md](ICERIK.md) · [ICERIK-ENVANTERI.md](ICERIK-ENVANTERI.md) | Panelden yönetilen içerik ve hangi metin nerede |
| [SEO.md](SEO.md) | sitemap, canonical, yapılandırılmış veri |
| [P0-DOGRULAMA.md](P0-DOGRULAMA.md) | Kargo ve iptal akışlarının doğrulama raporu |

## Çalıştırma ve gösterim

| Belge | Ne anlatır |
|---|---|
| [DEMO.md](DEMO.md) | Demoyu nasıl göstereceğiniz |
| [TELEFONDA-DENEME.md](TELEFONDA-DENEME.md) | Mobil uygulamayı yerel API ile denemek |
| [YASAL-BILGILER.md](YASAL-BILGILER.md) | Gerçek satışa geçerken doldurulacak şirket bilgileri |
