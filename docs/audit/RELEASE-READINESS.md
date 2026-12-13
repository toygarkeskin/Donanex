# Yayın hazırlığı

12 Aralık 2026.

## Sonuç: Portfolio-ready

Portföy ve gösterim amacıyla yayımlanabilir. **Gerçek satışa hazır değildir** (aşağıdaki engeller).

| Alan | Durum |
|---|---|
| Derleme, lint, testler | VERIFIED ([TEST-RESULTS.md](TEST-RESULTS.md)) |
| Docker imajları | VERIFIED (derleme) |
| Alışveriş, sipariş, iade, garanti akışları | VERIFIED |
| Kimlik ve yetkilendirme | VERIFIED (uyumluluk testi olmadan) |
| Sadakat puanlı iade tutarı | VERIFIED |
| Hesap başına giriş sınırı | VERIFIED |
| iyzico ödeme ve pazaryeri | IMPLEMENTED (yalnız sahte sunucu) |
| Gerçek tahsilat | BLOCKED (sağlayıcı hesabı) |
| CI ve CodeQL akışları | VERIFIED (PR #91) |
| Sürüm akışı (`release.yml`) | IMPLEMENTED (değişiklikten sonra çalışmadı) |
| Yük testi, bağımsız sızma testi | NOT IMPLEMENTED |
| Belgeler | VERIFIED (yerel bağlantılar denetlendi) |

## Gerçek satıştan önce

1. iyzico sandbox ile ödeme, webhook ve iade denemesi (A3).
2. Yasal bilgiler ve metinler ([legal-info.md](../operations/legal-info.md)), [SECURITY.md](../security/hardening.md) listesi.
3. Yük testi ve bağımsız güvenlik testi.

Bulguların ayrıntısı: [INITIAL-FINDINGS.md](INITIAL-FINDINGS.md).
