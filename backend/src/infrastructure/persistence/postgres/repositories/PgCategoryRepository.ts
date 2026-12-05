"use strict";

import type { Db } from "../pool";
import type { CategoryRepository, Row } from "../../../../application/shared/contracts";

export class PgCategoryRepository implements CategoryRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async create({
    id,
    name,
    slug,
    parentId
  }: {
    id: string;
    name: string;
    slug: string;
    parentId: string | null;
  }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `INSERT INTO categories (id, slug, name, parent_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (slug) DO NOTHING
       RETURNING id, slug, name, parent_id AS "parentId"`,
      [id, slug, name, parentId]
    );
    return rows[0] || null;
  }

  async findById(id: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT id, slug, name, parent_id AS "parentId", description, image_url AS "imageUrl", position, status,
              seo_title AS "seoTitle", seo_description AS "seoDescription", version
       FROM categories WHERE id = $1`,
      [id]
    );
    return rows[0] || null;
  }

  async createManaged(input: {
    id: string;
    slug: string;
    name: string;
    parentId: string | null;
    description: string;
    imageUrl: string | null;
    position: number;
    status: string;
    seoTitle: string;
    seoDescription: string;
  }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `INSERT INTO categories (id, slug, name, parent_id, description, image_url, position, status, seo_title, seo_description)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (slug) DO NOTHING
       RETURNING id, slug, name, parent_id AS "parentId", description, image_url AS "imageUrl", position, status,
                 seo_title AS "seoTitle", seo_description AS "seoDescription", version`,
      [input.id, input.slug, input.name, input.parentId, input.description, input.imageUrl, input.position, input.status, input.seoTitle, input.seoDescription]
    );
    return rows[0] || null;
  }

  async update(input: {
    id: string;
    expectedVersion: number;
    name: string;
    parentId: string | null;
    description: string;
    imageUrl: string | null;
    position: number;
    status: string;
    seoTitle: string;
    seoDescription: string;
  }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `UPDATE categories SET name = $3, parent_id = $4, description = $5, image_url = $6, position = $7, status = $8,
              seo_title = $9, seo_description = $10, version = version + 1, updated_at = NOW()
       WHERE id = $1 AND version = $2
       RETURNING id, slug, name, parent_id AS "parentId", description, image_url AS "imageUrl", position, status,
                 seo_title AS "seoTitle", seo_description AS "seoDescription", version`,
      [input.id, input.expectedVersion, input.name, input.parentId, input.description, input.imageUrl, input.position, input.status, input.seoTitle, input.seoDescription]
    );
    return rows[0] || null;
  }

  async descendantIds(id: string): Promise<string[]> {
    const { rows } = await this.db.query(
      `WITH RECURSIVE alt AS (
         SELECT id FROM categories WHERE parent_id = $1
         UNION
         SELECT c.id FROM categories c JOIN alt a ON c.parent_id = a.id
       )
       SELECT id FROM alt`,
      [id]
    );
    return rows.map((r) => String(r.id));
  }

  async countProducts(id: string): Promise<number> {
    const { rows } = await this.db.query("SELECT COUNT(*)::int AS n FROM products WHERE category_id = $1", [id]);
    return rows[0].n;
  }

  async countChildren(id: string): Promise<number> {
    const { rows } = await this.db.query("SELECT COUNT(*)::int AS n FROM categories WHERE parent_id = $1", [id]);
    return rows[0].n;
  }

  async delete(id: string): Promise<void> {
    await this.db.query("DELETE FROM categories WHERE id = $1", [id]);
  }

  async findBySlug(slug: string): Promise<Row | null> {
    const { rows } = await this.db.query("SELECT id, slug, name FROM categories WHERE slug = $1", [slug]);
    return rows[0] || null;
  }
}
