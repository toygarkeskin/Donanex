"use strict";

import type { Db } from "../pool";
import type { SiteSettingRepository, Row } from "../../../../application/shared/contracts";
import type { FooterDocument, SiteSettingStatus } from "../../../../domain/content/SiteSettings";

const COLS = `key, data, status, version, published_at AS "publishedAt", updated_at AS "updatedAt"`;

export class PgSiteSettingRepository implements SiteSettingRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async findForUpdate(key: string): Promise<Row | null> {
    const { rows } = await this.db.query(`SELECT ${COLS} FROM site_settings WHERE key = $1 FOR UPDATE`, [key]);
    return rows[0] || null;
  }

  /** Sayfa deposuyla aynı kalıp: kayıt yoksa 1. sürüm; varsa yalnız sürüm eşleşirse. Eşleşmezse null. */
  async save(input: {
    key: string;
    actorId: string | null;
    expectedVersion: number;
    data: FooterDocument;
    status: SiteSettingStatus;
  }): Promise<Row | null> {
    const yayinda = input.status === "published";
    const json = JSON.stringify(input.data);
    let row: Row | undefined;
    if (input.expectedVersion === 0) {
      const res = await this.db.query(
        `INSERT INTO site_settings (key, data, status, published_at, updated_by)
         VALUES ($1,$2::jsonb,$3, CASE WHEN $5::boolean THEN NOW() END, $4)
         ON CONFLICT (key) DO NOTHING
         RETURNING ${COLS}`,
        [input.key, json, input.status, input.actorId, yayinda]
      );
      row = res.rows[0];
    } else {
      const res = await this.db.query(
        `UPDATE site_settings SET data=$3::jsonb, status=$4,
                published_at = CASE WHEN $6::boolean THEN COALESCE(published_at, NOW()) ELSE NULL END,
                updated_by=$5, version=version+1, updated_at=NOW()
         WHERE key=$1 AND version=$2
         RETURNING ${COLS}`,
        [input.key, input.expectedVersion, json, input.status, input.actorId, yayinda]
      );
      row = res.rows[0];
    }
    if (!row) return null;
    await this.db.query(
      `INSERT INTO site_setting_revisions (key, version, data, status, actor_id) VALUES ($1,$2,$3::jsonb,$4,$5)`,
      [input.key, row.version, json, input.status, input.actorId]
    );
    return row;
  }
}
