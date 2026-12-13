# Yol haritası

Aşamalar ve bitmiş sayılma koşulları. Bilerek tarih yoktur: proje eldeki zamana göre ilerler. Sıra anlamlıdır.
✅ çalışan sürümde yapılabiliyor, ◐ bir kısmı var, ⏳ henüz yok demektir. Ayrıntılar
[açık bulgular](audit/INITIAL-FINDINGS.md) tablosundadır; kısa özet [README](../README.tr.md#ne-çalışıyor-ne-henüz-yok)'dedir.

## Temel pazaryeri

*Birden çok mağaza tek ödemeyle satabiliyor.*

- ✅ Sepet, üyeliksiz sipariş, mağaza paketleri, iade ve garanti
- ✅ Mağaza ve yönetim panelleri, içerik yönetimi
- ✅ Kendi OAuth 2.1 / OIDC sunucusu, passkey
- ✅ Komisyon, hakediş, mutabakat

## Gerçek satışa hazırlık

*Gerçek müşteriye açılabilir.*

- ◐ iyzico pazaryeri: kod ve sahte sunucu testleri var, ⏳ sandbox doğrulaması yok (A3)
- ⏳ Çift tahsilatta otomatik iade (A4)
- ⏳ Yasal bilgiler ([legal-info.md](operations/legal-info.md)) ve [yayın öncesi liste](security/hardening.md)
- ◐ Yük testi: yerelde yapıldı ([sonuçlar](audit/LOAD-AND-SECURITY-CHECK.md)), ⏳ gerçek sunucuda yok
- ⏳ Bağımsız sızma testi

**Bitmiş sayılma koşulu:** sandbox akışı uçtan uca doğrulanmış, yük ve sızma testi bulguları kapatılmış.

## Dayanıklılık

*Bir bileşen düşünce sistem kullanılmaya devam eder.*

- ✅ Kuyruk kapalıyken olaylar kaybolmaz; yeniden deneme ve ölü mektup kuyruğu
- ✅ Redis kapalıyken giriş ([ADR-0103](architecture/decisions/0103-redis-olmadan-giris.md))
- ⏳ E-posta tüketicisine tekilleştirme (A9)
- ⏳ Ölü mektup kuyruklarını yönetim "Sistem" sayfasında göstermek

## Ürün

- ⏳ Platform mutabakatında puanla karşılanan tutar ayrı satır (A10)
- ⏳ İngilizce arayüz

## Bilerek planlanmayanlar

- Sosyal giriş: kendi yetkilendirme sunucusu projenin amacının parçası
  ([ADR-0001](architecture/decisions/0001-kendi-yetkilendirme-sunucumuz-sosyal-giris-degil.md))
