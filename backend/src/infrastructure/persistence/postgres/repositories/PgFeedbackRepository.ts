"use strict";

import type { Db } from "../pool";
import type { FeedbackRepository, Row } from "../../../../application/shared/contracts";
import type { ReviewCandidate } from "../../../../domain/feedback/ReviewEligibility";
import { REVIEW_CANDIDATES_SQL } from "../reviewSql";

const YORUM = `
  r.id, r.product_id AS "productId", r.user_id AS "userId", r.author_name AS "authorName",
  r.rating, r.body, r.verified_purchase AS "verifiedPurchase",
  r.created_at AS "createdAt", r.updated_at AS "updatedAt"`;

/** (kişi, ürün) gönderim kilidinin anahtarı; testler aynı kilidi tutabilsin diye dışarıda. */
export const reviewSlotKey = (userId: string, productId: string): string => `yorum:${userId}:${productId}`;

export class PgFeedbackRepository implements FeedbackRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async findProduct(productId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT p.id, p.name, p.slug, p.status, p.store_id AS "storeId",
              s.slug AS "storeSlug", s.name AS "storeName", s.status AS "storeStatus"
       FROM products p JOIN stores s ON s.id = p.store_id
       WHERE p.id = $1`,
      [productId]
    );
    return rows[0] || null;
  }

  /** Kişinin bu ürünü içeren sipariş kalemleri; hakkı domain kuralı değerlendirir. */
  async findReviewCandidates(userId: string, productId: string): Promise<ReviewCandidate[]> {
    const { rows } = await this.db.query(REVIEW_CANDIDATES_SQL, [userId, productId]);
    return rows as ReviewCandidate[];
  }

  /** İşlem bitince kendiliğinden açılır; aynı (kişi, ürün) için gönderimler sırayla işlenir. */
  async lockReviewSlot(userId: string, productId: string): Promise<void> {
    await this.db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [reviewSlotKey(userId, productId)]);
  }

  /** Kişinin bu üründeki mevcut yorumu (yoksa null); güncelleme yolu için kilitli okunur. */
  async findOwnReview(userId: string, productId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT ${YORUM}, r.order_item_id AS "orderItemId" FROM product_reviews r
       WHERE r.user_id = $1 AND r.product_id = $2 FOR UPDATE`,
      [userId, productId]
    );
    return rows[0] || null;
  }

  /**
   * Kişi başına ürün başına tek yorum.
   *
   * ON CONFLICT ile: ikinci gönderim yeni satır açmıyor, mevcut yorumu
   * güncelliyor. Kimlik değişmiyor (eski yoruma eklenmiş fotoğraflar
   * kaybolmasın) ve "created" yanıtta söyleniyor.
   */
  async upsertReview(review: {
    id: string;
    productId: string;
    userId: string;
    authorName: string;
    rating: number;
    body: string;
    verifiedPurchase: boolean;
    orderItemId: string | null;
  }): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO product_reviews AS r (id, product_id, user_id, author_name, rating, body, verified_purchase, order_item_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (product_id, user_id) DO UPDATE
         SET rating = EXCLUDED.rating, body = EXCLUDED.body, author_name = EXCLUDED.author_name,
             updated_at = NOW()
       RETURNING ${YORUM}, (xmax = 0) AS created`,
      [
        review.id,
        review.productId,
        review.userId,
        review.authorName,
        review.rating,
        review.body,
        review.verifiedPurchase,
        review.orderItemId
      ]
    );
    return rows[0];
  }

  async lockReview(reviewId: string, productId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT ${YORUM} FROM product_reviews r WHERE r.id = $1 AND r.product_id = $2 FOR UPDATE`,
      [reviewId, productId]
    );
    return rows[0] || null;
  }

  async countReviewPhotos(reviewId: string): Promise<number> {
    const { rows } = await this.db.query(
      "SELECT COUNT(*)::int AS n FROM product_review_photos WHERE review_id = $1",
      [reviewId]
    );
    return rows[0].n;
  }

  async addReviewPhoto(photo: { id: string; reviewId: string; imageUrl: string }): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO product_review_photos (id, review_id, image_url) VALUES ($1, $2, $3)
       RETURNING id, image_url AS "imageUrl", created_at AS "createdAt"`,
      [photo.id, photo.reviewId, photo.imageUrl]
    );
    return rows[0];
  }

  async createQuestion(q: { id: string; productId: string; userId: string; authorName: string; body: string }): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO product_questions (id, product_id, user_id, author_name, body) VALUES ($1, $2, $3, $4, $5)
       RETURNING id, product_id AS "productId", user_id AS "userId", author_name AS "authorName", body,
                 created_at AS "createdAt"`,
      [q.id, q.productId, q.userId, q.authorName, q.body]
    );
    return rows[0];
  }

  async findQuestion(questionId: string, productId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT q.id, q.product_id AS "productId", q.user_id AS "userId", q.author_name AS "authorName", q.body,
              u.email, u.full_name AS "fullName"
       FROM product_questions q LEFT JOIN users u ON u.id = q.user_id
       WHERE q.id = $1 AND q.product_id = $2`,
      [questionId, productId]
    );
    return rows[0] || null;
  }

  async addAnswer(a: { id: string; questionId: string; userId: string | null; authorName: string; body: string }): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO product_answers (id, question_id, user_id, author_name, body) VALUES ($1, $2, $3, $4, $5)
       RETURNING id, question_id AS "questionId", author_name AS "authorName", body, created_at AS "createdAt"`,
      [a.id, a.questionId, a.userId, a.authorName, a.body]
    );
    return rows[0];
  }

  async lockReviewForModeration(reviewId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT r.id, r.product_id AS "productId", r.user_id AS "userId", r.status, r.rating,
              p.name AS "productName", p.slug AS "productSlug", p.store_id AS "storeId",
              s.slug AS "storeSlug", s.name AS "storeName"
       FROM product_reviews r
       JOIN products p ON p.id = r.product_id
       JOIN stores s ON s.id = p.store_id
       WHERE r.id = $1 FOR UPDATE OF r`,
      [reviewId]
    );
    return rows[0] || null;
  }

  async setReviewStatus(input: { reviewId: string; status: string; reason: string | null; moderatedBy: string | null }): Promise<void> {
    await this.db.query(
      `UPDATE product_reviews SET status = $2, moderation_reason = $3, moderated_by = $4, moderated_at = NOW()
       WHERE id = $1`,
      [input.reviewId, input.status, input.reason, input.moderatedBy]
    );
  }

  async addReviewReport(input: { id: string; reviewId: string; reporterId: string; reason: string }): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `INSERT INTO review_reports (id, review_id, reporter_id, reason) VALUES ($1, $2, $3, $4)
       ON CONFLICT (review_id, reporter_id) DO NOTHING`,
      [input.id, input.reviewId, input.reporterId, input.reason]
    );
    return rowCount === 1;
  }

  async upsertReviewReply(input: { id: string; reviewId: string; storeId: string; userId: string | null; body: string }): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO review_replies AS rr (id, review_id, store_id, user_id, body) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (review_id) DO UPDATE SET body = EXCLUDED.body, user_id = EXCLUDED.user_id, updated_at = NOW()
       RETURNING rr.id, rr.review_id AS "reviewId", rr.body, rr.created_at AS "createdAt", rr.updated_at AS "updatedAt",
                 (xmax = 0) AS created`,
      [input.id, input.reviewId, input.storeId, input.userId, input.body]
    );
    return rows[0];
  }
}
