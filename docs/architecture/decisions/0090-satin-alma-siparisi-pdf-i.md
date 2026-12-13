# ADR-0090: Satın alma siparişi PDF'i

- **Karar:** Verilmiş sipariş PDF olarak indirilir (`GET /api/stores/:id/purchase-orders/:orderId/pdf`) ve tedarikçiye giden e-postaya
  ek olarak eklenir. PDF `pdfkit` ile üretilir; Türkçe karakterler için DejaVu Sans (`dejavu-fonts-ttf` paketi) gömülür. Toplam hesabı
  e-posta ve ekranla aynı domain fonksiyonundan (`purchaseOrderTotalsByLines`) gelir. Çok satırlı sipariş sayfaya bölünür.
- **Sınır:** Tek şablon (logo, imza, kaşe yok). Görsel düzen insan gözüyle bir gerçek siparişte denenmeli; testler geçerli PDF üretildiğini
  ve Türkçe karakterli/çok satırlı siparişin çökmediğini doğrular, sayfanın görünümünü doğrulamaz.
- **Test:** `domain.test.ts` (PDF üretimi), `api.test.ts` (indirme, yetki, 404).
