"use strict";

import type { Db } from "../pool";
import type { JobRunRepository } from "../../../../application/shared/contracts";

/** Bakım işlerinin son durumu. Yedek servisi aynı tabloya kendisi yazar (scripts/yedek-servisi.js). */
export class PgJobRunRepository implements JobRunRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async succeeded(name: string, everyMinutes: number): Promise<void> {
    await this.db.query(
      `INSERT INTO job_runs (name, every_minutes, last_success_at) VALUES ($1, $2, NOW())
       ON CONFLICT (name) DO UPDATE
         SET every_minutes = EXCLUDED.every_minutes, last_success_at = NOW(), last_error = NULL, consecutive_failures = 0`,
      [name, everyMinutes]
    );
  }

  async failed(name: string, everyMinutes: number, error: string): Promise<void> {
    await this.db.query(
      `INSERT INTO job_runs (name, every_minutes, last_failure_at, last_error, consecutive_failures) VALUES ($1, $2, NOW(), $3, 1)
       ON CONFLICT (name) DO UPDATE
         SET every_minutes = EXCLUDED.every_minutes, last_failure_at = NOW(), last_error = EXCLUDED.last_error,
             consecutive_failures = job_runs.consecutive_failures + 1`,
      [name, everyMinutes, error.slice(0, 500)]
    );
  }
}
