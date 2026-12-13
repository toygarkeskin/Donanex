# ADR-0078: Satış fiyatı geçmişi: veritabanı tetikleyicisi, anormal değişim uyarısı

- **Migration 037** (`product_price_history` + `trg_fiyat_gecmisi`). Fiyat her değiştiğinde (oluşturma, düzenleme, toplu
  aktarma, varyant) satır kendiliğinden yazılır: uygulama kodundaki bir yol atlanamaz. Aynı fiyatla kaydetmek satır açmaz.
  Geri alma: tetikleyici, işlev ve tablo düşürülür (başlıkta komutlar).
- **Eski geçmiş uydurulmaz:** mevcut ürünler için ilk satır bugünkü fiyattır; önceki değişiklikler bilinmiyor.
- **Anormal değişim:** tek seferde %50 ve üstü düşüş ya da %100 ve üstü artış "Kontrol edin" diye işaretlenir (yanlış fiyat
  girişinin ilk sinyali). Engellemez, uyarır; eşikler `PgInventoryReadModel.productPriceHistory` içinde.
- **Kim:** değiştiren kişi stok hareketiyle aynı oturum bağlamından okunur; bağlam yoksa boş kalır (denetim kaydı tamamlar).
- **Uç:** `GET /api/stores/:storeId/products/:productId/price-history` (`catalog:product:write`, mağaza yalıtımlı).
  Mağaza paneli ürün formunda "Satış fiyatı geçmişi".
- **Henüz yok:** vitrinde "son 30 günün en düşük fiyatı" göstergesi, kampanya çakışması ve kâr marjı uyarısı.
