"use strict";

import type { Pool } from "pg";
import { paginate } from "./sql";
import type { FeedbackReadModel, ListFilters, Row } from "../../../../application/shared/contracts";
import type { ReviewCandidate } from "../../../../domain/feedback/ReviewEligibility";
import { REVIEW_CANDIDATES_SQL } from "../reviewSql";

/*
 * Kullanıcı kimliği (user_id) HİÇBİR yanıtta yok: herkese açık sayfada
 * kişinin hesap numarası görünmemeli. "Bu yorum benim mi" bilgisi istemcide
 * gerekmiyor — yorum gönderimi zaten kişinin kendi yorumunu güncelliyor.
 */
export class PgFeedbackReadModel implements FeedbackReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  async reviewEligibility(userId: string, productId: string): Promise<{ candidates: ReviewCandidate[]; ownReview: { rating: number; body: string } | null }> {
    const { rows } = await this.db.query(REVIEW_CANDIDATES_SQL, [userId, productId]);
    const own = await this.db.query("SELECT rating, body FROM product_reviews WHERE user_id = $1 AND product_id = $2", [userId, productId]);
    return { candidates: rows as ReviewCandidate[], ownReview: own.rows[0] ?? null };
  }

  async listReviews(productId: string, paging: ListFilters): Promise<Row> {
    /*
     * Özet tek sorguda: ortalama, adet ve yıldız dağılımı. Dağılım beş
     * elemanlı bir dizi (5 yıldızdan 1'e) — "4 yıldız: 12" çubukları buradan.
     */
    const ozet = await this.db.query(
      `SELECT COUNT(*)::int AS count,
              COALESCE(ROUND(AVG(rating)::numeric, 1), 0)::float AS average,
              ARRAY[
                COUNT(*) FILTER (WHERE rating = 5), COUNT(*) FILTER (WHERE rating = 4),
                COUNT(*) FILTER (WHERE rating = 3), COUNT(*) FILTER (WHERE rating = 2),
                COUNT(*) FILTER (WHERE rating = 1)
              ]::int[] AS distribution,
              COUNT(*) FILTER (WHERE verified_purchase)::int AS "verifiedCount"
       FROM product_reviews WHERE product_id = $1 AND status = 'published'`,
      [productId]
    );
    const { rows } = await this.db.query(
      `SELECT r.id, r.author_name AS "authorName", r.rating, r.body,
              r.verified_purchase AS "verifiedPurchase",
              r.created_at AS "createdAt", r.updated_at AS "updatedAt",
              COALESCE((
                SELECT json_agg(json_build_object('id', ph.id, 'imageUrl', ph.image_url) ORDER BY ph.created_at)
                FROM product_review_photos ph WHERE ph.review_id = r.id
              ), '[]'::json) AS photos,
              (SELECT json_build_object('label', 'Mağaza yanıtı', 'storeName', s.name, 'body', rr.body, 'createdAt', rr.created_at)
               FROM review_replies rr JOIN stores s ON s.id = rr.store_id WHERE rr.review_id = r.id) AS "storeReply"
       FROM product_reviews r
       WHERE r.product_id = $1 AND r.status = 'published'
       -- Fotoğraflı ve satın almış kişinin yorumu önce: okuyana en çok
       -- bilgi veren yorumlar. Sonra en yeni.
       ORDER BY r.verified_purchase DESC,
                EXISTS (SELECT 1 FROM product_review_photos ph WHERE ph.review_id = r.id) DESC,
                r.created_at DESC
       LIMIT $2 OFFSET $3`,
      [productId, paging.limit, paging.offset]
    );
    return { ...paginate(rows, ozet.rows[0].count, paging), summary: ozet.rows[0] };
  }

  async listReviewsForModeration(filter: { status?: string; productId?: string }, paging: ListFilters): Promise<Row> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.status) {
      params.push(filter.status);
      where.push(`r.status = $${params.length}`);
    }
    if (filter.productId) {
      params.push(filter.productId);
      where.push(`r.product_id = $${params.length}`);
    }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const sayim = await this.db.query(`SELECT COUNT(*)::int AS total FROM product_reviews r ${w}`, params);
    const { rows } = await this.db.query(
      `SELECT r.id, r.product_id AS "productId", p.name AS "productName", s.name AS "storeName",
              r.author_name AS "authorName", r.rating, r.body, r.status,
              r.moderation_reason AS "moderationReason", r.moderated_at AS "moderatedAt",
              r.created_at AS "createdAt",
              (SELECT COUNT(*)::int FROM review_reports rp WHERE rp.review_id = r.id) AS "reportCount",
              (SELECT rp.reason FROM review_reports rp WHERE rp.review_id = r.id ORDER BY rp.created_at DESC LIMIT 1) AS "lastReportReason"
       FROM product_reviews r
       JOIN products p ON p.id = r.product_id
       JOIN stores s ON s.id = p.store_id
       ${w}
       ORDER BY (r.status = 'reported') DESC, r.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, paging.limit, paging.offset]
    );
    return paginate(rows, sayim.rows[0].total, paging);
  }

  async listStoreReviews(storeId: string, filter: { replied?: boolean }, paging: ListFilters): Promise<Row> {
    const extra =
      filter.replied === true
        ? "AND EXISTS (SELECT 1 FROM review_replies x WHERE x.review_id = r.id)"
        : filter.replied === false
          ? "AND NOT EXISTS (SELECT 1 FROM review_replies x WHERE x.review_id = r.id)"
          : "";
    const sayim = await this.db.query(
      `SELECT COUNT(*)::int AS total FROM product_reviews r JOIN products p ON p.id = r.product_id
       WHERE p.store_id = $1 AND r.status = 'published' ${extra}`,
      [storeId]
    );
    const { rows } = await this.db.query(
      `SELECT r.id, r.product_id AS "productId", p.name AS "productName", r.author_name AS "authorName",
              r.rating, r.body, r.verified_purchase AS "verifiedPurchase", r.created_at AS "createdAt",
              (SELECT json_build_object('body', rr.body, 'updatedAt', rr.updated_at)
               FROM review_replies rr WHERE rr.review_id = r.id) AS "storeReply"
       FROM product_reviews r JOIN products p ON p.id = r.product_id
       WHERE p.store_id = $1 AND r.status = 'published' ${extra}
       ORDER BY r.created_at DESC LIMIT $2 OFFSET $3`,
      [storeId, paging.limit, paging.offset]
    );
    return paginate(rows, sayim.rows[0].total, paging);
  }

  async listQuestions(productId: string, paging: ListFilters): Promise<Row> {
    const sayim = await this.db.query("SELECT COUNT(*)::int AS total FROM product_questions WHERE product_id = $1", [
      productId
    ]);
    const { rows } = await this.db.query(
      `SELECT q.id, q.author_name AS "authorName", q.body, q.created_at AS "createdAt",
              COALESCE((
                SELECT json_agg(json_build_object(
                  'id', a.id, 'authorName', a.author_name, 'body', a.body, 'createdAt', a.created_at
                ) ORDER BY a.created_at)
                FROM product_answers a WHERE a.question_id = q.id
              ), '[]'::json) AS answers
       FROM product_questions q
       WHERE q.product_id = $1
       -- Yanıtlanmış sorular önce: okuyan için değeri olan onlar.
       ORDER BY EXISTS (SELECT 1 FROM product_answers a WHERE a.question_id = q.id) DESC, q.created_at DESC
       LIMIT $2 OFFSET $3`,
      [productId, paging.limit, paging.offset]
    );
    return paginate(rows, sayim.rows[0].total, paging);
  }
}
