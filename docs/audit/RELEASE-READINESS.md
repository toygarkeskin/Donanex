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
| Sadakat puanlı iade tutarı | NEEDS IMPROVEMENT |
| Hesap başına giriş sınırı | NOT IMPLEMENTED |
| iyzico ödeme ve pazaryeri | IMPLEMENTED (yalnız sahte sunucu) |
| Gerçek tahsilat | BLOCKED (sağlayıcı hesabı) |
| CI ve CodeQL akışları | VERIFIED (PR #91) |
| Sürüm akışı (`release.yml`) | IMPLEMENTED (değişiklikten sonra çalışmadı) |
| Yük testi, bağımsız sızma testi | NOT IMPLEMENTED |
| Belgeler | VERIFIED (yerel bağlantılar denetlendi) |

## Gerçek satıştan önce

1. iyzico sandbox ile ödeme, webhook ve iade denemesi (A3).
2. Sadakat puanlı iade için muhasebe kararı ve düzeltme (A1).
3. Hesap başına giriş denemesi sınırı (A2).
4. Yasal bilgiler ve metinler ([YASAL-BILGILER.md](../YASAL-BILGILER.md)), [SECURITY.md](../SECURITY.md) listesi.
5. Yük testi ve bağımsız güvenlik testi.

Bulguların ayrıntısı: [INITIAL-FINDINGS.md](INITIAL-FINDINGS.md).
