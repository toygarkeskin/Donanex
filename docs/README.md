# Donanex belgeleri

Teknik ve işletme belgelerinin tamamı bu klasördedir. Projeyi tanımak için önce
[ana README](../README.md), katkı kuralları için [CONTRIBUTING.md](../CONTRIBUTING.md).

Belge ile kod çelişirse **ne var** sorusunda kod, **neden böyle** sorusunda karar kaydı geçerlidir.

## Buradan başlayın

1. [Mimari genel bakış](architecture/overview.md): sistemin tamamı
2. [Veri modeli](architecture/data-model.md): tablolar ve ilişkiler
3. [Tehdit modeli](security/threat-model.md): neyi neden koruyoruz
4. [Kurulum ve ilk çalıştırma](development/getting-started.md)
5. [Yol haritası](roadmap.md): sıradaki işler

## Harita

### Mimari
| Belge | İçerik |
|---|---|
| [architecture/overview.md](architecture/overview.md) | Katmanlar, CQRS, bağımlılık yönü, outbox |
| [architecture/data-model.md](architecture/data-model.md) | Tablolar, ilişkiler, migration geçmişi |
| [architecture/decisions/](architecture/decisions/README.md) | Numaralı mimari karar kayıtları |

### Özellikler
| Belge | İçerik |
|---|---|
| [features/payments.md](features/payments.md) | iyzico pazaryeri, benzetim, komisyon ve hakediş |
| [features/content.md](features/content.md) | Panelden yönetilen içerik |
| [features/content-inventory.md](features/content-inventory.md) | Hangi metin nerede |
| [features/seo.md](features/seo.md) | sitemap, canonical, yapılandırılmış veri |

### Güvenlik
| Belge | İçerik |
|---|---|
| [security/authentication.md](security/authentication.md) | OAuth 2.1 / OIDC, iki adımlı doğrulama, passkey |
| [security/authorization-evidence.md](security/authorization-evidence.md) | Kimlik ve yetki: kanıt özeti |
| [security/encryption.md](security/encryption.md) | Alan şifreleme, anahtar yönetimi |
| [security/hardening.md](security/hardening.md) | Önlemler ve canlıya almadan önce liste |
| [security/threat-model.md](security/threat-model.md) | Tehdit modeli |

### Geliştirme
| Belge | İçerik |
|---|---|
| [development/getting-started.md](development/getting-started.md) | Kurulum, çalıştırma, demo hesapları |
| [development/project-structure.md](development/project-structure.md) | Hangi kod nerede |
| [development/coding-standards.md](development/coding-standards.md) | Uyulan kurallar |
| [development/testing-strategy.md](development/testing-strategy.md) | Test katmanları ve komutlar |
| [development/api.md](development/api.md) | HTTP uçları, yetkiler, hata biçimi |
| [development/demo.md](development/demo.md) | Demoyu gösterme |
| [development/mobile-testing.md](development/mobile-testing.md) | Mobil uygulamayı yerel API ile denemek |

### İşletme
| Belge | İçerik |
|---|---|
| [operations/backup.md](operations/backup.md) | Şifreli yedek ve geri yükleme |
| [operations/email.md](operations/email.md) | SMTP sağlayıcısı, SPF/DKIM/DMARC, yeniden deneme |
| [operations/legal-info.md](operations/legal-info.md) | Gerçek satıştan önce doldurulacak şirket bilgileri |

### Denetim (12 Aralık 2026)
| Belge | İçerik |
|---|---|
| [audit/RELEASE-READINESS.md](audit/RELEASE-READINESS.md) | Yayın hazırlığı ve kalan işler |
| [audit/INITIAL-FINDINGS.md](audit/INITIAL-FINDINGS.md) | Düzeltilen ve açık bulgular |
| [audit/FEATURE-VERIFICATION.md](audit/FEATURE-VERIFICATION.md) | Özellik bazında doğrulama |
| [audit/SECURITY-AUDIT.md](audit/SECURITY-AUDIT.md) | Güvenlik denetimi |
| [audit/LOAD-AND-SECURITY-CHECK.md](audit/LOAD-AND-SECURITY-CHECK.md) | Yerel yük ve sızma denemesi |
| [audit/FULL-AUDIT-2026-12.md](audit/FULL-AUDIT-2026-12.md) | Test geçmişi, altyapı ve açık bulgular |
| [audit/TEST-RESULTS.md](audit/TEST-RESULTS.md) · [audit/QUALITY-REPORT.md](audit/QUALITY-REPORT.md) | Komutlar ve kalite |
| [audit/REPOSITORY-INVENTORY.md](audit/REPOSITORY-INVENTORY.md) | Depo envanteri |
| [audit/history/](audit/history/) | Eski ilerleme ve doğrulama kayıtları |

Sözlük: [glossary.md](glossary.md)
