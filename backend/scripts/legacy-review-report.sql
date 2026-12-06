-- Eski yorum raporu (SALT OKUNUR): hiçbir satırı değiştirmez.
-- Kullanım: psql -f backend/scripts/legacy-review-report.sql <veritabanı>
-- "Eski yorum" = order_item_id NULL (yorum hakkı kuralı gelmeden önce yazılmış).
SELECT COUNT(*)                                                       AS toplam_yorum,
       COUNT(*) FILTER (WHERE order_item_id IS NULL)                  AS eski_yorum,
       COUNT(*) FILTER (WHERE order_item_id IS NOT NULL)              AS siparise_bagli,
       COUNT(*) FILTER (WHERE order_item_id IS NULL AND verified_purchase) AS eski_ve_rozetli,
       COUNT(*) FILTER (WHERE status <> 'published')                  AS yayinda_olmayan
FROM product_reviews;

-- Eski yorumlardan kaçı, yazarın o üründe teslim edilmiş siparişiyle eşleştirilebilir?
SELECT COUNT(*) AS eski_yorum,
       COUNT(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM orders o
         JOIN order_packages op ON op.order_id = o.id
         JOIN order_items oi ON oi.package_id = op.id
         WHERE o.user_id = r.user_id AND oi.product_id = r.product_id AND op.status = 'delivered'
       )) AS eslestirilebilir,
       COUNT(*) FILTER (WHERE r.user_id IS NULL) AS yazari_silinmis
FROM product_reviews r
WHERE r.order_item_id IS NULL;

-- Ortalama etkisi: bu geçiş hiçbir yorumu gizlemez, aşağıdaki iki sütun aynı olmalı.
SELECT ROUND(AVG(rating)::numeric, 2) AS ortalama_tum,
       ROUND(AVG(rating) FILTER (WHERE status = 'published')::numeric, 2) AS ortalama_yayinda
FROM product_reviews;
