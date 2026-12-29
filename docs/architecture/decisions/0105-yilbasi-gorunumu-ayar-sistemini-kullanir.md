# ADR-0105: Yılbaşı görünümü: ayar sistemini kullanır, elle ya da tarihle kapanır

- **Bağlam:** Vitrine dönemlik bir yılbaşı görünümü istendi; yönetici panelden açıp kapatabilmeli, site bozulmamalı.
- **Seçenekler:** (a) ayrı tablo ve genel bir "tema" sistemi, (b) banner'la yetinmek, (c) bakım modu gibi mevcut site
  ayarına yeni bir anahtar.
- **Karar:** (c), anahtar `newyear`. Yayında = açık. `endsOn` boşsa yönetici kapatana kadar sürer; doluysa o gün
  dahil açık kalır, ertesi gün Türkiye saatiyle kapanır. Süreyi zamanlanmış iş değil, vitrin sorgusu denetler.
  Vitrinin kökü `.yilbasi` sınıfını alır; sınıf yalnızca renk belirteçlerini değiştirir ve süs ekler.
- **Sonuç:** Göç gerekmez; sürüm kilidi, geçmiş ve denetim kaydı hazır gelir. Paneller, giriş sayfaları ve mobil
  uygulama etkilenmez. Kar "hareketi azalt" seçiliyken çizilmez, ziyaretçi süsleri durdurabilir.
- **Yeniden bakma koşulu:** İkinci bir dönem görünümü (ör. bayram) istenirse (a).
