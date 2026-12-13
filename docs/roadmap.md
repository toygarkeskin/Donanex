# Yol haritası

Tarih ya da sürüm sözü yoktur; sıra önem sırasıdır. Ayrıntılar
[açık bulgular](audit/INITIAL-FINDINGS.md) tablosundadır.

## Gerçek satıştan önce

- iyzico sandbox ile ödeme, webhook ve pazaryeri akışını doğrulamak (A3).
- Çift tahsilatta otomatik iade (A4).
- Yasal bilgiler ([legal-info.md](operations/legal-info.md)) ve [SECURITY.md](security/hardening.md) kontrol listesi.
- Yük testi ve bağımsız sızma testi.

## Dayanıklılık

- Bekleyen giriş isteğini PostgreSQL'e taşıyıp Redis'i giriş için zorunlu olmaktan çıkarmak (A8).
- E-posta tüketicisine tekilleştirme (A9).
- Ölü mektup kuyruklarını (`*.failed`) yönetim "Sistem" sayfasında göstermek.

## Ürün

- Platform mutabakatında puanla karşılanan tutarı ayrı satır göstermek (A10).
- Arayüz için İngilizce dil seçeneği.
