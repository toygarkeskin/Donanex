# ADR-0082: Satın alma önerisi ve tedarikçi performansı (salt okunur)

- **Karar:** Yeni tablo yok; mevcut mal kabul, tedarikçi ve sipariş verisinden iki rapor türetilir. Sipariş vermez, yalnız öneri sunar.
- **Öneri:** `GET /api/stores/:id/reorder-suggestions?esik=5` (0–1000 tam sayı, aksi 400): stoğu eşik ya da altında olan **aktif** ürünler,
  en az stoklu önce. Önerilen adet = en büyüğü (eşik×2 − stok, son 30 gün satışı − stok, 1). Satış sayarken iptal ve iade
  edilen paketler dışarıda. Son tedarikçi ve son alış fiyatı son mal kabul kaleminden gelir.
- **Performans:** `GET /api/stores/:id/supplier-performance`: tedarikçi başına kabul sayısı, adet, ürün çeşidi, toplam alış, son kabul
  ve ortalama kabul aralığı (gün; tek kabulde boş). Teslim süresi ölçülmez: sipariş verme akışı olmadığı için "söz verilen tarih" yok.
- **Yetki:** alış fiyatı içerdiği için `catalog:product:write` (mal kabulle aynı); müşteri 403, oturumsuz 401, her sorgu mağazaya bağlı.
- **Ekran:** mağaza panelinde "Satın alma önerisi".
- **Yapılmayan:** satın alma siparişi (taslak, onay, kısmi kabul) ayrı bir akış; ihtiyaç doğarsa ayrı karar.
- **Test:** `api.test.ts` "satın alma önerisi ve tedarikçi performansı".
