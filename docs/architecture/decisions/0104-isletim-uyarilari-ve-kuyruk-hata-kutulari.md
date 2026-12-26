# ADR-0104: İşletim uyarıları API'den, kuyruk başına ayrı hata kutusu

- **Bağlam:** Yedek alınamadığında, bakım işi durduğunda ya da mesaj işlenemediğinde bunu yalnızca günlük
  biliyordu. Ayrıca iki hata kutusu aynı ölü mektup değiştiricisine `#` ile bağlıydı: e-posta kuyruğundan düşen
  mesaj bildirim kuyruğunun kutusuna da yazılıyordu, yeniden denemek yanlış tüketiciyi çalıştırırdı.
- **Seçenekler:** (a) Prometheus/Alertmanager kurmak, (b) uyarıyı worker'dan göndermek, (c) uyarıyı API sürecinden,
  kuyruğu kullanmadan göndermek.
- **Karar:** (c). İzlenen şey worker ve kuyruk olduğu için uyarı onlardan geçemez. API beş dakikada bir "Sistem"
  sayfasıyla **aynı** kuralı çalıştırır (`OperationsHealth.ts`), sorunu site içi bildirim ve doğrudan e-postayla
  sistem yöneticilerine bildirir; aynı sorun günde bir kez. İşlerin son durumu `job_runs` tablosundadır; yedek
  servisi de sonucunu buraya yazar. Tükenen mesaj doğrudan kendi kuyruğunun `.failed` kutusuna yazılır.
- **Sonuç:** Ek servis gerekmez. API'nin kendisi ya da veritabanı durursa bu uyarı **gitmez**; bunun için
  `/api/ready` adresini dışarıdan yoklayan bir izleme gerekir. SMTP kapalıysa uyarı yalnızca panelde görünür.
- **Yeniden bakma koşulu:** Birden çok sunucuya geçilirse ya da ölçümlerin geçmişi gerekirse (a).
