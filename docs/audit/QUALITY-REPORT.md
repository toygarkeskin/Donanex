# Kalite raporu

12 Aralık 2026. Komutlar ve sonuçlar: [TEST-RESULTS.md](TEST-RESULTS.md).

## Güçlü yanlar

- Katman kuralları testle zorlanıyor; komut ve sorgu ayrı.
- Para tam sayı (kuruş); fiyat ve toplam sunucuda hesaplanıyor; stok ve sipariş akışlarında satır kilidi.
- Uçtan uca testler gerçek PostgreSQL ve Redis ile güvenlik sınırlarını da deniyor.
- TypeScript derlemesi ve arayüz lint'i CI'da; rota denetimi betiği var.
- Kapsayıcılar kök olmayan kullanıcıyla çalışıyor ve healthcheck'leri var; API ve Worker `SIGTERM` ile kapanıyor.
- Veritabanı havuzunda bağlantı ve sorgu zaman aşımı tanımlı.

## İyileştirme alanları

| Konu | Durum |
|---|---|
| Kapsam (coverage) | Bu denetimde ölçülmedi; hedef eşiği yok. |
| Performans | Yük testi ve sorgu profili yok; dizinler tanımlı ama ölçülmedi. |
| Tarayıcı uçtan uca testi | Arayüz testleri bileşen/ekran düzeyinde; gerçek tarayıcıyla akış testi CI'da yok. |
| Erişilebilirlik | Bileşen testleri var; ekran okuyucu ile elle deneme yapılmadı. |
| Büyük test dosyası | `api.test.ts` tek dosyada; alanlara bölmek bakımı kolaylaştırır. |
| Yerel test | Yedek testi `pg_dump` ister; Docker kullanılmıyorsa PostgreSQL istemcisi kurulmalı. |
