"use strict";

import type { Db } from "../pool";
import type { Row, SystemErrorRepository } from "../../../../application/shared/contracts";

export class PgSystemErrorRepository implements SystemErrorRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  /** Aynı hata tekrar gelirse sayı artar; çözüldü işaretliyse yeniden açılır. */
  async record(input: Row): Promise<void> {
    await this.db.query(
      `INSERT INTO system_errors (fingerprint, source, message, path, status, last_request_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (fingerprint) DO UPDATE
         SET count = system_errors.count + 1, last_seen = NOW(), resolved_at = NULL,
             status = EXCLUDED.status, last_request_id = EXCLUDED.last_request_id`,
      [input.fingerprint, input.source, input.message, input.path, input.status, input.requestId ?? null]
    );
  }

  async resolve(fingerprint: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      "UPDATE system_errors SET resolved_at = NOW() WHERE fingerprint = $1 AND resolved_at IS NULL",
      [fingerprint]
    );
    return (rowCount ?? 0) > 0;
  }
}
