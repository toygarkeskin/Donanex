# ADR-0079: Mali kayıtlar veritabanı düzeyinde yalnızca eklenir

- **Migration 038:** `payments`, `refunds` ve `order_items` için `BEFORE UPDATE OR DELETE` tetikleyicisi (`mali_kayit_degismez`) hata verir.
  Sipariş anındaki ad, SKU, varyant, birim fiyat ve indirim ile tahsilat ve iade tutarları sonradan sessizce değiştirilemez;
  düzeltme yeni bir telafi kaydıdır. Uygulama kodu bu tablolara zaten yalnızca ekliyordu (tarandı); bu ikinci katmandır.
- **Sipariş silinemez:** zincirleme silme de bu korumaya takılır. Hesap silme siparişi silmez, anonimleştirir (karar 63), etkilenmez.
- **Önemli:** 10 yıl sonra imha için ileride yazılacak zamanlanmış iş (bkz. SECURITY.md, KVKK) bu tetikleyicileri
  bilinçli ve denetim kaydıyla geçici olarak devre dışı bırakmak zorunda; o iş yazılırken ayrıca karar verilmeli.
- **Test:** `backend/tests/integration/p0.test.ts` "mali kayıtlar değişmez".
