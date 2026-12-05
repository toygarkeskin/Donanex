"use strict";

/**
 * Kişinin bir ürünü içeren sipariş kalemleri (yorum hakkı adayları).
 * Hakkın olup olmadığına SQL karar vermez: ham durumları döner, karar
 * domain/feedback/ReviewEligibility.ts içinde. Yazma yolu (repo) ve okuma
 * yolu (okuma modeli) aynı sorguyu paylaşır ki "yazabilir miyim" sorusu ile
 * gerçek yazma kararı ayrışmasın.
 */
export const REVIEW_CANDIDATES_SQL = `
  SELECT oi.id AS "orderItemId", o.status AS "orderStatus", op.status AS "packageStatus",
         EXISTS (SELECT 1 FROM product_reviews r WHERE r.order_item_id = oi.id) AS reviewed
  FROM orders o
  JOIN order_packages op ON op.order_id = o.id
  JOIN order_items oi ON oi.package_id = op.id
  WHERE o.user_id = $1 AND oi.product_id = $2
  ORDER BY o.placed_at DESC, oi.id`;
