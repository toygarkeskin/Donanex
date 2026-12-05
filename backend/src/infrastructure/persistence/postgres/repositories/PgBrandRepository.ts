"use strict";

import type { Db } from "../pool";
import type { BrandRepository, Row } from "../../../../application/shared/contracts";

export class PgBrandRepository implements BrandRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  /** Aynı kısa adla marka varsa hiçbir şey yapmaz ve null döner. */
  async create({ id, name, slug }: { id: string; name: string; slug: string }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `INSERT INTO brands (id, slug, name)
       VALUES ($1, $2, $3)
       ON CONFLICT (slug) DO NOTHING
       RETURNING id, slug, name, verified`,
      [id, slug, name]
    );
    return rows[0] || null;
  }

  async findBySlug(slug: string): Promise<Row | null> {
    const { rows } = await this.db.query("SELECT id, slug, name, verified FROM brands WHERE slug = $1", [slug]);
    return rows[0] || null;
  }

  async findById(id: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT id, slug, name, description, logo_url AS "logoUrl", verified, status, version FROM brands WHERE id = $1`,
      [id]
    );
    return rows[0] || null;
  }

  async createManaged(input: {
    id: string;
    slug: string;
    name: string;
    description: string;
    logoUrl: string | null;
    verified: boolean;
    status: string;
  }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `INSERT INTO brands (id, slug, name, description, logo_url, verified, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (slug) DO NOTHING
       RETURNING id, slug, name, description, logo_url AS "logoUrl", verified, status, version`,
      [input.id, input.slug, input.name, input.description, input.logoUrl, input.verified, input.status]
    );
    return rows[0] || null;
  }

  async update(input: {
    id: string;
    expectedVersion: number;
    name: string;
    description: string;
    logoUrl: string | null;
    verified: boolean;
    status: string;
  }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `UPDATE brands SET name = $3, description = $4, logo_url = $5, verified = $6, status = $7,
              version = version + 1, updated_at = NOW()
       WHERE id = $1 AND version = $2
       RETURNING id, slug, name, description, logo_url AS "logoUrl", verified, status, version`,
      [input.id, input.expectedVersion, input.name, input.description, input.logoUrl, input.verified, input.status]
    );
    return rows[0] || null;
  }
}
