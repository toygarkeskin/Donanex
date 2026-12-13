# ADR-0097: Marka logoları kurulumla gelir

- **Sorun:** logo dosyaları depodaydı ama `brands.logo_url` yalnız elle doldurulmuştu; yeni kurulumda markalar harf karosuyla çıkıyordu.
- **Çözüm:** `045_brand_logos.sql` logosu boş olan bilinen markalara paketteki dosyayı bağlar; panelden yüklenmiş logoya dokunmaz.
- **Doğrulama kuralı:** marka kaydı, yüklenen görsellerin yanında yalnız `/images/markalar/<ad>.svg` biçimindeki paket yolunu kabul eder.
- **Excalibur ve Kingston:** dosyaları resmî logo değil, adın düz yazımıdır; resmîsi panelden yüklenebilir.
- **Mobil:** marka sayfası ve ana sayfadaki "Markalar" şeridi logoyu gösterir.
