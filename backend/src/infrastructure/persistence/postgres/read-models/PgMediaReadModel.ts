"use strict";

import type { Pool } from "pg";
import { escapeLike, binder } from "./sql";
import type { MediaReadModel, Row } from "../../../../application/shared/contracts";
import { MEDIA_COLUMNS } from "../repositories/PgMediaRepository";
import { queryMediaUsage } from "../mediaSql";

export class PgMediaReadModel implements MediaReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  async list(input: Parameters<MediaReadModel["list"]>[0]): Promise<{ items: Row[]; total: number }> {
    const { params, bind } = binder();
    const where = [`m.scope_key = COALESCE(${bind(input.storeId)}::uuid::text, 'platform')`];
    where.push(input.archived ? "m.archived_at IS NOT NULL" : "m.archived_at IS NULL");
    if (input.search) {
      const term = bind(`%${escapeLike(input.search)}%`);
      where.push(`(m.original_name ILIKE ${term} OR m.alt_text ILIKE ${term} OR m.source ILIKE ${term})`);
    }
    if (input.tag) where.push(`${bind(input.tag)} = ANY(m.tags)`);
    if (input.publishable !== undefined) where.push(`m.publishable = ${bind(input.publishable)}`);

    const whereSql = where.join(" AND ");
    const total = await this.db.query(`SELECT COUNT(*)::int AS n FROM media_assets m WHERE ${whereSql}`, params);
    const { rows } = await this.db.query(
      `SELECT ${MEDIA_COLUMNS} FROM media_assets m WHERE ${whereSql}
        ORDER BY m.created_at DESC, m.id LIMIT ${bind(input.limit)} OFFSET ${bind(input.offset)}`,
      params
    );
    return { items: rows, total: total.rows[0].n };
  }

  async get(id: string, storeId: string | null): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT ${MEDIA_COLUMNS} FROM media_assets m
        WHERE m.id = $1 AND m.scope_key = COALESCE($2::uuid::text, 'platform')`,
      [id, storeId]
    );
    return rows[0] || null;
  }

  usageOf(storageName: string): Promise<Row[]> {
    return queryMediaUsage(this.db, storageName);
  }
}
