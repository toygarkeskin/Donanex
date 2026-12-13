# ADR-0083: Satın alma siparişi (migration 040)

- **Akış:** taslak → verildi → alındı; taslak ya da hiç kabul görmemiş verildi → iptal. Numara `SA-YYYY-######`.
  Taslak serbestçe düzenlenir (`PUT`), "verildi" olunca kalemler kilitlenir; **veritabanı tetikleyicisi** de verilmiş siparişin
  kalemlerine dokunmayı reddeder. Sipariş stoğa dokunmaz: stok yalnız mal kabulle girer (karar 82 ve mal kabul kuralları aynen).
- **Mal kabul bağı:** kabul isteğe bağlı `purchaseOrderId` alır (`goods_receipts.purchase_order_id`; kabul tablosu değiştirilemez
  kalır, yalnız yeni sütun eklendi). Kurallar: sipariş "verildi" olmalı, tedarikçi aynı olmalı, ürün sipariş kaleminde olmalı,
  adet kalan adedi aşamaz (aksi 409/400). Alınan adet ayrı sayaçta tutulmaz, kabullerden hesaplanır; hepsi karşılanınca
  sipariş kendiliğinden "alındı" olur, aksi halde "verildi" kalır (kısmi teslimat).
- **Yetki:** `catalog:product:write` (mal kabulle aynı; alış fiyatı içerir). Her sorgu mağazaya bağlı; müşteri 403, oturumsuz 401.
- **Ekran:** panelde "Satın alma siparişi": liste, taslak formu, detay, "Siparişi ver", "Kalanı mal kabul et", iptal.
- **Yapılmayan:** tedarikçiye e-posta/PDF gönderimi, onay (iki imza) akışı, siparişte KDV/iskonto, teslim süresi raporu
  yoktu; karar 84 ile eklendi.
- **Test:** \`api.test.ts\` "satın alma siparişi".
