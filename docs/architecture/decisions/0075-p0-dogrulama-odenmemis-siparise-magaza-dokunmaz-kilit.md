# ADR-0075: P0 doğrulama: ödenmemiş siparişe mağaza dokunmaz, kilit sırası sipariş → paket

- **Ödenmemiş (`pending_payment`) siparişte mağaza paketi iptal edemez de.** Önceden iptale izin vardı; paket iptal olup stok
  dönüyor, sipariş "ödeme bekliyor" kalıyor, sonradan gelen ödeme siparişi "ödendi" yapıyordu (para alınmış, ürün yok, iade
  kaydı yok). Ödenmeyen sipariş süresi dolunca ya da müşteri iptal edince kapanır.
- **Bütün paketi iptal olan ödenmemiş sipariş de iptal olur** (`deriveOrderStatus`); ödeme artık "zaten işlenmiş" diye reddedilir.
- **Kilit sırası her yerde: sipariş, sonra paket.** Mağaza yolu paketi önce kilitliyordu; müşteri iptali ile eşzamanlı olunca
  `deadlock detected` ile 500 dönüyordu. `lockPackageForStore` artık önce siparişi kilitler.
- "Paket numarası geçersiz" hatası bu dalda yoktu: sipariş numarasıyla durum/kargo `5b5eb5e` ile düzeltilmişti; köşeleri
  `backend/tests/integration/p0.test.ts` ile sabitlendi. Ayrıntı ve kanıt: docs/P0-DOGRULAMA.md.
- **Migration yok.**
- **Durum (2026-12-06):** kullanıcı onayladı, karar kabul edildi.
