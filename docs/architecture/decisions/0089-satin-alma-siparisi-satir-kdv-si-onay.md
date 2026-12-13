# ADR-0089: Satın alma siparişi: satır KDV'si, onay eşiği, tedarikçiye e-posta

- **Satır KDV'si:** Her satırın KDV oranı (0, 1, 10, 20) olabilir; boşsa siparişin oranı geçerli (karar 88 bozulmaz). KDV oran grubuna göre,
  iskontolu tutar üzerinden hesaplanır; formül domain (`purchaseOrderTotalsByLines`) ve SQL (`PURCHASE_ORDER_TOTAL_SQL`) için tek ve aynı.
- **Çift onay:** Mağaza bir onay eşiği (TL) tanımlarsa (`PUT /api/stores/:id/purchase-order-approval-threshold`, `store:write`; boş = kapalı),
  o tutar ve üstündeki sipariş verilmeden önce siparişi OLUŞTURANDAN FARKLI, `store:write` yetkili biri onaylar. Farklı kişi kuralı
  uygulamada (403) ve veritabanında (CHECK) vardır. Taslak değişirse onay düşer. Onay zorunluluğu uygulama katmanında denetlenir
  (toplam kalemlerden hesaplandığı için tetikleyiciye taşınmadı). Tek kişilik mağaza eşiği açarsa kendi siparişini veremez: eşiği
  kapatmak gerekir; bilinçli sınır.
- **E-posta:** `POST .../purchase-orders/:id/send` verilmiş siparişi düz metin olarak tedarikçiye gönderir (kalemler, iskonto, KDV, toplam,
  tarih, not). Adres istekte ya da tedarikçi kaydında (`suppliers.email`, isteğe bağlı) olmalı. Gönderim başarısızsa 409; "gönderildi"
  işareti yalnız başarıda yazılır. **PDF yok** (kütüphane/sunucu yazı tipi bağımlılığı eklenmedi); Test ortamındaki (mailpit) SMTP ile doğrulandı; canlı SMTP ayrıca denenmeli.
  ortamında NullMailer olduğu için başarılı gönderim yalnız metin düzeyinde (birim testi) doğrulandı.
- **Test:** `domain.test.ts` (satır KDV'si, e-posta metni), `api.test.ts` "satır KDV'si, onay eşiği, e-posta kuralları".
