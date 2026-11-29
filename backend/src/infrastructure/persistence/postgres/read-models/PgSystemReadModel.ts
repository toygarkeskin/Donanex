"use strict";

import type { Pool } from "pg";
import { binder, paginate } from "./sql";
import type { ListFilters, Row, SystemReadModel } from "../../../../application/shared/contracts";

export class PgSystemReadModel implements SystemReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  /** Gönderilmeyi bekleyen olaylar: worker ya da RabbitMQ duruyorsa birikir. */
  async outboxBacklog(): Promise<Row> {
    const { rows } = await this.db.query(
      `SELECT COUNT(*)::int AS pending,
              COALESCE(EXTRACT(EPOCH FROM (NOW() - MIN(occurred_at)))::int, 0) AS "oldestSeconds",
              COUNT(*) FILTER (WHERE attempts > 0)::int AS failing,
              (SELECT last_error FROM outbox_messages WHERE published_at IS NULL AND last_error IS NOT NULL
                 ORDER BY occurred_at DESC LIMIT 1) AS "lastError"
       FROM outbox_messages WHERE published_at IS NULL`
    );
    return rows[0];
  }

  async errorCounts(): Promise<Row> {
    const { rows } = await this.db.query(
      `SELECT COUNT(*) FILTER (WHERE resolved_at IS NULL)::int AS open,
              COALESCE(SUM(count) FILTER (WHERE last_seen > NOW() - INTERVAL '24 hours'), 0)::int AS "last24h",
              COUNT(*) FILTER (WHERE resolved_at IS NULL AND source = 'api')::int AS "openApi",
              COUNT(*) FILTER (WHERE resolved_at IS NULL AND source = 'web')::int AS "openWeb"
       FROM system_errors`
    );
    return rows[0];
  }

  async listErrors(filters: ListFilters): Promise<Row> {
    const { params, bind } = binder();
    const where: string[] = [];
    if (filters.status === "open") where.push("resolved_at IS NULL");
    if (filters.status === "resolved") where.push("resolved_at IS NOT NULL");
    if (filters.source) where.push(`source = ${bind(filters.source)}`);
    const from = `FROM system_errors ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`;
    const count = await this.db.query(`SELECT COUNT(*)::int AS total ${from}`, params);
    const { rows } = await this.db.query(
      `SELECT fingerprint, source, message, path, status, last_request_id AS "lastRequestId", count,
              first_seen AS "firstSeen", last_seen AS "lastSeen", resolved_at AS "resolvedAt"
       ${from}
       ORDER BY (resolved_at IS NULL) DESC, last_seen DESC
       LIMIT ${bind(filters.limit)} OFFSET ${bind(filters.offset)}`,
      params
    );
    return paginate(rows, count.rows[0].total, filters);
  }
}
