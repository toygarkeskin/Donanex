# ADR-0073: Yorum moderasyonu ve mağaza yanıtı

**Karar:** `product_reviews.status` (`published`, `pending`, `rejected`, `hidden`, `reported`; migration 034). Yalnız
`published` herkese açık listede ve ortalamada sayılır. Geçiş tablosu ve gerekçeler tek yerde
(`domain/feedback/ReviewModeration.ts`); geçersiz geçiş 409. `rejected` sondur; `hidden` ve `reported` yayına dönebilir.
Yeni yorumlar şimdilik `published` doğar (davranış değişmedi); `pending` ileride ön onay için hazır.

- **Moderasyon:** `review:moderate` (global; SYSTEM_ADMIN tohumdan, SQL'le değil). Reddet/gizle için tanımlı gerekçe zorunlu:
  `spam`, `personal_data`, `abuse`, `illegal`, `policy`. **Düşük puan gerekçe değildir** (400). Karar `review.moderated`
  olarak denetime yazılır, yorum sahibine bildirim gider.
- **Rapor:** giriş yapmış müşteri, yorum başına bir kez (`review_reports` benzersiz; ikincisi 409), kendi yorumunu değil,
  destek hız sınırıyla. Rapor yorumu `reported` yapar ve listeden çıkarır. **Risk:** tek kişi bir yorumu geçici gizleyebilir;
  bilerek kabul edildi (kural: yayında olmayan sayılmaz). Hafifletme: yalnız giriş yapmış kişi, tek rapor, hız sınırı, öncelikli
  moderasyon kuyruğu. Toplu-rapor eşiği gerekirse sonra.
- **Mağaza yanıtı:** `review:reply` (mağaza kapsamı), ayrı tablo `review_replies`. Tenant denetimi komutta: yorumun ürünü o mağazanın
  değilse 404, başka mağaza yolu 403. Yanıt "Mağaza yanıtı" etiketiyle ayrı alanda gelir; puan, rozet, metin değişmez;
  mağazanın silme ya da durum değiştirme ucu yoktur. Yayında olmayan yoruma yanıt verilmez.
- **Soru-cevap** ayrı tablodur ve ayrı kalır: satın alma istemez, puana girmez; yanıt mağaza adıyla görünür (testle doğrulandı).
- **Eski yorumlar:** migration silmez, hepsi `published` kalır; ortalamalar değişmez. Salt okunur rapor için
  `backend/scripts/legacy-review-report.sql` (toplam, `order_item_id` NULL olanlar, teslim edilmiş siparişle eşleştirilebilenler,
  ortalama etkisi). Rakamlar çalıştırılan veritabanına aittir; üretimde bu betik çalıştırılıp çıktı buraya işlenmeli.
  **Yerel geliştirme veritabanı ölçümü (2026-12-06, salt okunur; üretim değil):** bu veritabanı 028'den önceki şemadaydı
  (`order_item_id` ve `status` yok), betik uyarlanarak çalıştırıldı. 2 yorum (iki ürün, ikisi 5 puan), rozetli 0, yazarı
  silinmiş 0; 0'ı teslim edilmiş siparişle eşleşiyor, 1'i yalnız teslim edilmemiş bir siparişle. İkisi de eski yorum sayılır;
  migration 034 hiçbirini gizlemediğinden ortalama (5,00) değişmez.
  Eski yorumlar otomatik "doğrulanmış" yapılmaz (karar 65).
- **Henüz yok:** yorum sahibine itiraz, toplu moderasyon, rapor eşiği, yeni yorumu `pending` başlatan ayar.
