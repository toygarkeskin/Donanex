# ADR-0077: Favoriler: hesaba bağlı, en fazla 200, kişisel veri

- **Migration 036** (`favorites`: kullanıcı + ürün, birleşik birincil anahtar). Geri alma: `DROP TABLE favorites`.
- **Yalnız girişli kullanıcı** (misafir favorisi yok; kalbe basınca girişe gider, dönüşte aynı sayfa). Kimlik oturumdan
  gelir: başkasının listesine yazılamaz. Ekleme yinelenebilir (hata değil), çıkarma da. Üst sınır 200, kullanıcı satırı
  kilitlenerek eşzamanlı eklemeyle aşılamaz.
- **Satıştan kalkan ürün** (arşiv/askı) listede görünmez ve eklenemez (404); geri dönerse favori geri gelir.
- **KVKK:** veri dökümünde `favorites` var, hesap silmede satırlar silinir (testle doğrulandı).
- **Uçlar:** `GET /api/me/favorites`, `PUT|DELETE /api/me/favorites/:productId`. Web: kartta ve ürün sayfasında kalp,
  Hesabım → Favorilerim.
- **Henüz yok:** mobil uygulamada kalp, "fiyatı düştü" bildirimi, paylaşılabilir liste.
