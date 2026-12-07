"use strict";

import type { Db } from "../pool";
import type { SitePageRepository, Row } from "../../../../application/shared/contracts";
import type { SitePageDetails } from "../../../../domain/content/SitePage";

const COLS = `slug, title, description, body, status, version, published_at AS "publishedAt", updated_at AS "updatedAt"`;

export class PgSitePageRepository implements SitePageRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async findForUpdate(slug: string): Promise<Row | null> {
    const { rows } = await this.db.query(`SELECT ${COLS} FROM site_pages WHERE slug = $1 FOR UPDATE`, [slug]);
    return rows[0] || null;
  }

  async listSlugs(): Promise<string[]> {
    const { rows } = await this.db.query(`SELECT slug FROM site_pages`);
    return rows.map((r: Row) => String(r.slug));
  }

  /**
   * Kayıt yoksa 1. sürüm olarak açar (expectedVersion 0); varsa yalnızca
   * sürüm eşleşirse günceller. Eşleşmezse null: sessizce ezmez. Her başarılı
   * kayıt değişmez geçmişe de yazılır.
   */
  async save(input: { slug: string; actorId: string | null; expectedVersion: number; data: SitePageDetails }): Promise<Row | null> {
    const d = input.data;
    const yayinda = d.status === "published";
    let row: Row | undefined;
    if (input.expectedVersion === 0) {
      const res = await this.db.query(
        `INSERT INTO site_pages (slug, title, description, body, status, published_at, updated_by)
         VALUES ($1,$2,$3,$4,$5, CASE WHEN $7::boolean THEN NOW() END, $6)
         ON CONFLICT (slug) DO NOTHING
         RETURNING ${COLS}`,
        [input.slug, d.title, d.description, d.body, d.status, input.actorId, yayinda]
      );
      row = res.rows[0];
    } else {
      const res = await this.db.query(
        `UPDATE site_pages SET title=$3, description=$4, body=$5, status=$6,
                published_at = CASE WHEN $8::boolean THEN COALESCE(published_at, NOW()) ELSE NULL END,
                updated_by=$7, version=version+1, updated_at=NOW()
         WHERE slug=$1 AND version=$2
         RETURNING ${COLS}`,
        [input.slug, input.expectedVersion, d.title, d.description, d.body, d.status, input.actorId, yayinda]
      );
      row = res.rows[0];
    }
    if (!row) return null;
    await this.db.query(
      `INSERT INTO site_page_revisions (slug, version, title, description, body, status, actor_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [input.slug, row.version, d.title, d.description, d.body, d.status, input.actorId]
    );
    return row;
  }
}
