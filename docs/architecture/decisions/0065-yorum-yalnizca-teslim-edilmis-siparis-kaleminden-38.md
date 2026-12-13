# ADR-0065: Yorum yalnızca teslim edilmiş sipariş kaleminden (38. kararı değiştirir)

**Karar (kullanıcı, 2026-12-05):** sipariş vermeden yorum yazılamaz. Kural tek yerde:
`domain/feedback/ReviewEligibility.ts`; yazma ucu, "yorum-hakki" sorgusu, web ve mobil aynı kuralı kullanır.

- Hak: kişinin kendi siparişi, ödemesi alınmış (`paid`/`completed`), paketi `delivered`; her kalem bir hak,
  hak yorumla tüketilir (`product_reviews.order_item_id` benzersiz). Süre sınırı yok.
- Ödeme bekleyen, başarısız, iptal, hazırlanan/kargodaki paket hak vermez. Paketin tamamı iade edilmişse
  (`refunded`) yeni hak doğmaz; kısmi iade hakkı korur. Yazılmış yorum iadeyle silinmez.
- Kimlikler (kullanıcı, sipariş kalemi, rozet) istemciden alınmaz. Rozet yalnızca bu kanıttan türer.
- Kişinin zaten yazdığı yorum hak koşulu aranmadan güncellenebilir (eski yorumların sahipleri dahil).
- **Eski yorumlar:** silinmedi, `order_item_id` NULL, `verified_purchase` olduğu gibi kaldı; otomatik
  "doğrulanmış" yapılmadı. Ortalama puan değişmedi. Geri alma: indeks ve sütun düşürülür (028 başlığı).
- Henüz yok: moderasyon durumları (bekliyor/reddedildi/gizli), düzenleme geçmişi, mağaza yanıtı, mağaza
  değerlendirmesi, ürün sorusunun ayrı etiketi. Sonraki dilimler.
