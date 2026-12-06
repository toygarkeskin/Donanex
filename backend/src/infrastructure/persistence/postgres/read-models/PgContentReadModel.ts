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

  async getSetting(key: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT key, data, status, version, published_at AS "publishedAt", updated_at AS "updatedAt" FROM site_settings WHERE key = $1`,
      [key]
    );
    return rows[0] || null;
  }

  async listSettingRevisions(key: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT version, data, status, actor_id AS "actorId", created_at AS "createdAt"
       FROM site_setting_revisions WHERE key = $1 ORDER BY version DESC LIMIT 50`,
      [key]
    );
    return rows;
  }

  /** Yönetilebilir sayfalar: kayıtlı olanların durumu (kayıt yoksa hiç gelmez). */
  async listPages(): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT slug, title, status, version, published_at AS "publishedAt", updated_at AS "updatedAt" FROM site_pages`
    );
    return rows;
  }

  async getPage(slug: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT slug, title, description, body, status, version, published_at AS "publishedAt", updated_at AS "updatedAt"
       FROM site_pages WHERE slug = $1`,
      [slug]
    );
    return rows[0] || null;
  }

  async listPageRevisions(slug: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT version, title, description, body, status, actor_id AS "actorId", created_at AS "createdAt"
       FROM site_page_revisions WHERE slug = $1 ORDER BY version DESC LIMIT 50`,
      [slug]
    );
    return rows;
  }

  /** Yönetim listesi: taslak, duraklatılmış ve arşivlenmiş dahil hepsi. */
  async listBanners(): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT ${COLS} FROM banners ORDER BY (status = 'archived'), placement, priority DESC, sort_order, created_at DESC`
    );
    return rows;
  }

  async listBannerRevisions(id: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT r.version, r.status, r.data, r.created_at AS "createdAt", u.full_name AS "actorName"
       FROM banner_revisions r LEFT JOIN users u ON u.id = r.actor_id
       WHERE r.banner_id = $1 ORDER BY r.id DESC LIMIT 50`,
      [id]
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
