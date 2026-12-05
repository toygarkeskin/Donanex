"use strict";

import type { Db } from "../pool";
import type { ContentReadModel, Row } from "../../../../application/shared/contracts";

const COLS = `id, placement, eyebrow, title, subtitle, cta_label AS "ctaLabel", target_path AS "targetPath",
  image_url AS "imageUrl", image_mobile_url AS "imageMobileUrl", image_alt AS "imageAlt",
  image_rights AS "imageRights", status, priority, sort_order AS "sortOrder",
  starts_at AS "startsAt", ends_at AS "endsAt", version, created_at AS "createdAt", updated_at AS "updatedAt"`;

export class PgContentReadModel implements ContentReadModel {
  private readonly db: Db;

  constructor(pool: Db) {
    this.db = pool;
  }

  /** Yönetim listesi: taslak, duraklatılmış ve arşivlenmiş dahil hepsi. */
  async listBanners(): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT ${COLS} FROM banners ORDER BY (status = 'archived'), placement, priority DESC, sort_order, created_at DESC`
    );
    return rows;
  }

  async getBanner(id: string): Promise<Row | null> {
    const { rows } = await this.db.query(`SELECT ${COLS} FROM banners WHERE id = $1`, [id]);
    return rows[0] || null;
  }

  /**
   * Vitrinde gösterilecek adaylar: yayında olanlar. Zaman penceresi
   * (başlangıç/bitiş) okuma anında uygulayıcıda (isBannerLive) süzülür; böylece
   * saat gelince zamanlayıcı işi olmadan başlar/biter. Sıra: öncelik yüksek
   * olan önce, eşitse sıra numarası küçük olan.
   */
  async listPublished(placement: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT ${COLS} FROM banners WHERE placement = $1 AND status = 'published'
       ORDER BY priority DESC, sort_order, created_at`,
      [placement]
    );
    return rows;
  }
}
