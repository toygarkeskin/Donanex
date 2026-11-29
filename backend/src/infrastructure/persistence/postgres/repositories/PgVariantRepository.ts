"use strict";

import type { Db } from "../pool";
import type { Row, VariantRepository } from "../../../../application/shared/contracts";
import type { VariantGroupInput } from "../../../../domain/catalog/Variant";

/** Varyant grupları ve ürünün gruptaki yeri. Her sorguda mağaza kimliği var. */
export class PgVariantRepository implements VariantRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async createGroup(input: VariantGroupInput & { id: string; storeId: string }): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO product_variant_groups (id, store_id, name, axes)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, axes`,
      [input.id, input.storeId, input.name, input.axes]
    );
    return rows[0];
  }

  async findGroup(storeId: string, groupId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      "SELECT id, name, axes FROM product_variant_groups WHERE id = $1 AND store_id = $2",
      [groupId, storeId]
    );
    return rows[0] || null;
  }

  /** Ürün satırı kilitlenir: aynı anda iki atama aynı seçeneği kapmasın. */
  async lockProduct(storeId: string, productId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT id, store_id AS "storeId", category_id AS "categoryId", brand_id AS "brandId", slug, sku, name,
              description, price_cents AS "priceCents", stock, image_url AS "imageUrl",
              gallery_urls AS "galleryUrls", status, variant_group_id AS "variantGroupId",
              variant_options AS "variantOptions"
       FROM products WHERE id = $1 AND store_id = $2 FOR UPDATE`,
      [productId, storeId]
    );
    return rows[0] || null;
  }

  /** Grupta bu seçenek ya da mağazada bu stok kodu başka bir varyantta var mı? */
  async conflicts(
    storeId: string,
    input: { groupId: string; key: string; sku: string; exceptProductId: string | null }
  ): Promise<{ option: boolean; sku: boolean }> {
    const { rows } = await this.db.query(
      `SELECT EXISTS (SELECT 1 FROM products WHERE variant_group_id = $1 AND variant_key = $2
                        AND ($4::uuid IS NULL OR id <> $4::uuid)) AS option,
              EXISTS (SELECT 1 FROM products WHERE store_id = $3 AND lower(sku) = lower($5)
                        AND ($4::uuid IS NULL OR id <> $4::uuid)) AS sku`,
      [input.groupId, input.key, storeId, input.exceptProductId, input.sku]
    );
    return rows[0];
  }

  async skuTaken(storeId: string, sku: string, exceptProductId: string): Promise<boolean> {
    const { rows } = await this.db.query(
      "SELECT EXISTS (SELECT 1 FROM products WHERE store_id = $1 AND lower(sku) = lower($2) AND id <> $3) AS taken",
      [storeId, sku, exceptProductId]
    );
    return rows[0].taken;
  }

  async setProductVariant(
    storeId: string,
    productId: string,
    variant: { groupId: string; options: Record<string, string>; key: string } | null
  ): Promise<Row | null> {
    const { rows } = await this.db.query(
      `UPDATE products
       SET variant_group_id = $3, variant_options = $4, variant_key = $5, updated_at = NOW()
       WHERE id = $1 AND store_id = $2
       RETURNING id, variant_group_id AS "variantGroupId", variant_options AS "variantOptions"`,
      [productId, storeId, variant?.groupId ?? null, variant ? JSON.stringify(variant.options) : null, variant?.key ?? null]
    );
    return rows[0] || null;
  }

  /** Grupta ürün kalmadıysa grup silinir (boş grup listede durmasın). */
  async removeGroupIfEmpty(storeId: string, groupId: string): Promise<void> {
    await this.db.query(
      `DELETE FROM product_variant_groups g
       WHERE g.id = $1 AND g.store_id = $2
         AND NOT EXISTS (SELECT 1 FROM products p WHERE p.variant_group_id = g.id)`,
      [groupId, storeId]
    );
  }
}
