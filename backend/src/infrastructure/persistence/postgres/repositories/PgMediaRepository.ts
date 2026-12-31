"use strict";

import type { Db } from "../pool";
import type { MediaRepository, Row } from "../../../../application/shared/contracts";
import { queryMediaUsage } from "../mediaSql";

/** Dışarı verilen sütunlar (sha256 ve depolama ayrıntısı arayüze gerekmez; ad ve adres gerekir). */
export const MEDIA_COLUMNS = `
  m.id, m.store_id AS "storeId", m.storage_name AS "storageName", '/yuklenen/' || m.storage_name AS url,
  m.original_name AS "originalName", m.mime_type AS "mimeType", m.size_bytes AS "sizeBytes",
  m.width, m.height, m.alt_text AS "altText", m.tags, m.source, m.rights_status AS "rightsStatus",
  m.publishable, m.uploaded_by AS "uploadedBy", m.created_at AS "createdAt", m.updated_at AS "updatedAt",
  m.archived_at AS "archivedAt"`;

export class PgMediaRepository implements MediaRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async create(input: Parameters<MediaRepository["create"]>[0]): Promise<{ row: Row; created: boolean }> {
    const { rows } = await this.db.query(
      `INSERT INTO media_assets
         (id, store_id, storage_name, original_name, mime_type, size_bytes, width, height, sha256,
          alt_text, tags, source, rights_status, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (scope_key, sha256) WHERE archived_at IS NULL DO NOTHING
       RETURNING id`,
      [
        input.id, input.storeId, input.storageName, input.originalName, input.mimeType, input.sizeBytes,
        input.width, input.height, input.sha256, input.altText, [...input.tags], input.source,
        input.rightsStatus, input.uploadedBy
      ]
    );
    if (rows[0]) {
      const row = await this.findInScope(input.id, input.storeId);
      return { row: row as Row, created: true };
    }
    const existing = await this.db.query(
      `SELECT ${MEDIA_COLUMNS} FROM media_assets m
        WHERE m.scope_key = COALESCE($1::uuid::text, 'platform') AND m.sha256 = $2 AND m.archived_at IS NULL`,
      [input.storeId, input.sha256]
    );
    return { row: existing.rows[0], created: false };
  }

  async findInScope(id: string, storeId: string | null): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT ${MEDIA_COLUMNS} FROM media_assets m
        WHERE m.id = $1 AND m.scope_key = COALESCE($2::uuid::text, 'platform')`,
      [id, storeId]
    );
    return rows[0] || null;
  }

  async updateMeta(
    id: string,
    meta: { altText: string; tags: readonly string[]; source: string; rightsStatus: string }
  ): Promise<Row> {
    await this.db.query(
      `UPDATE media_assets
          SET alt_text = $2, tags = $3, source = $4, rights_status = $5, updated_at = NOW()
        WHERE id = $1`,
      [id, meta.altText, [...meta.tags], meta.source, meta.rightsStatus]
    );
    const { rows } = await this.db.query(`SELECT ${MEDIA_COLUMNS} FROM media_assets m WHERE m.id = $1`, [id]);
    return rows[0];
  }

  usageOf(storageName: string): Promise<Row[]> {
    return queryMediaUsage(this.db, storageName);
  }

  async findUnpublishable(storageNames: readonly string[]): Promise<string[]> {
    const { rows } = await this.db.query(
      `SELECT original_name AS "originalName" FROM media_assets
        WHERE storage_name = ANY($1::text[]) AND NOT publishable ORDER BY original_name`,
      [[...storageNames]]
    );
    return rows.map((row) => row.originalName as string);
  }

  async archive(id: string, actorId: string): Promise<Row> {
    await this.db.query(
      `UPDATE media_assets SET archived_at = COALESCE(archived_at, NOW()), archived_by = $2, updated_at = NOW()
        WHERE id = $1`,
      [id, actorId]
    );
    const { rows } = await this.db.query(`SELECT ${MEDIA_COLUMNS} FROM media_assets m WHERE m.id = $1`, [id]);
    return rows[0];
  }
}
