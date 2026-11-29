"use strict";

import type { Db } from "../pool";
import type { DevicePairingRepository, Row } from "../../../../application/shared/contracts";

const ALANLAR = `
  id, poll_hash AS "pollHash", scan_hash AS "scanHash", code, status, user_id AS "userId",
  requester_ip AS "requesterIp", requester_user_agent AS "requesterUserAgent", attempts,
  created_at AS "createdAt", expires_at AS "expiresAt"`;

export class PgDevicePairingRepository implements DevicePairingRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async create(input: Row): Promise<void> {
    await this.db.query(
      `INSERT INTO device_pairings (id, poll_hash, scan_hash, code, requester_ip, requester_user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        input.id,
        input.pollHash,
        input.scanHash,
        input.code,
        input.requesterIp ?? null,
        input.requesterUserAgent ? String(input.requesterUserAgent).slice(0, 300) : null,
        input.expiresAt
      ]
    );
  }

  async lockById(id: string): Promise<Row | null> {
    const { rows } = await this.db.query(`SELECT ${ALANLAR} FROM device_pairings WHERE id = $1 FOR UPDATE`, [id]);
    return rows[0] || null;
  }

  async lockByScanHash(scanHash: string): Promise<Row | null> {
    const { rows } = await this.db.query(`SELECT ${ALANLAR} FROM device_pairings WHERE scan_hash = $1 FOR UPDATE`, [
      scanHash
    ]);
    return rows[0] || null;
  }

  async approve(id: string, userId: string): Promise<void> {
    await this.db.query("UPDATE device_pairings SET status = 'approved', user_id = $2, approved_at = NOW() WHERE id = $1", [
      id,
      userId
    ]);
  }

  async deny(id: string): Promise<void> {
    await this.db.query("UPDATE device_pairings SET status = 'denied' WHERE id = $1", [id]);
  }

  async recordFailure(id: string): Promise<number> {
    const { rows } = await this.db.query(
      "UPDATE device_pairings SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts",
      [id]
    );
    return rows[0].attempts;
  }

  async complete(id: string): Promise<void> {
    await this.db.query("UPDATE device_pairings SET status = 'completed', completed_at = NOW() WHERE id = $1", [id]);
  }

  async purgeExpired(now: Date): Promise<void> {
    // Bir gün geriye kadar tutuluyor (sorun incelemesi için), sonra siliniyor.
    await this.db.query("DELETE FROM device_pairings WHERE expires_at < $1::timestamptz - INTERVAL '1 day'", [now]);
  }
}
