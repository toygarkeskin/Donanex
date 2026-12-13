# ADR-0068: İçerik yönetimi 2. dilim: kategori yönetimi

**Karar:** Kategori ad, üst kategori, açıklama, görsel, sıra, görünürlük ve SEO alanlarıyla panelden yönetilir
(`catalog:category:manage`, global). Slug açılışta sabitlenir: adres kırılmaz, yönlendirme tablosu gerekmez.
Silme yalnız kullanılmayan kategoride; ürünü ya da alt kategorisi olan kategori silinmez, gizlenir (ürünler
kategorisiz kalmasın). Üst kategori döngüsü sunucuda engellenir. İyimser sürüm kilidi, denetim kaydı ve vitrin
önbelleği temizliği 66–67. kararlardaki gibi. Görsel verilmezse eski davranış (en yeni ürünün fotoğrafı) sürer.
