"use strict";

import type { Db } from "../pool";
import type { BannerRepository, Row } from "../../../../application/shared/contracts";
import type { Banner } from "../../../../domain/content/Banner";

const COLS = `id, placement, eyebrow, title, subtitle, cta_label AS "ctaLabel", target_path AS "targetPath",
  image_url AS "imageUrl", image_mobile_url AS "imageMobileUrl", image_alt AS "imageAlt",
  image_rights AS "imageRights", status, priority, sort_order AS "sortOrder",
  starts_at AS "startsAt", ends_at AS "endsAt", version, created_at AS "createdAt", updated_at AS "updatedAt"`;

export class PgBannerRepository implements BannerRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async create(input: { id: string; actorId: string | null; data: Banner }): Promise<Row> {
    const d = input.data;
    const { rows } = await this.db.query(
      `INSERT INTO banners (id, placement, eyebrow, title, subtitle, cta_label, target_path, image_url,
                            image_mobile_url, image_alt, image_rights, priority, sort_order, starts_at, ends_at,
                            created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16)
       RETURNING ${COLS}`,
      [input.id, d.placement, d.eyebrow, d.title, d.subtitle, d.ctaLabel, d.targetPath, d.imageUrl,
        d.imageMobileUrl, d.imageAlt, d.imageRights, d.priority, d.sortOrder, d.startsAt, d.endsAt, input.actorId]
    );
    return rows[0];
  }

  /** Kilitli okur: durum geçişi ve düzenleme aynı transaction'da güvenle karar verir. */
  async findForUpdate(id: string): Promise<Row | null> {
    const { rows } = await this.db.query(`SELECT ${COLS} FROM banners WHERE id = $1 FOR UPDATE`, [id]);
    return rows[0] || null;
  }

  /** version eşleşmezse (başkası araya girdiyse) null: sessizce ezmez. */
  async update(input: { id: string; actorId: string | null; expectedVersion: number; data: Banner }): Promise<Row | null> {
    const d = input.data;
    const { rows } = await this.db.query(
      `UPDATE banners SET placement=$3, eyebrow=$4, title=$5, subtitle=$6, cta_label=$7, target_path=$8,
              image_url=$9, image_mobile_url=$10, image_alt=$11, image_rights=$12, priority=$13, sort_order=$14,
              starts_at=$15, ends_at=$16, updated_by=$17, version=version+1, updated_at=NOW()
       WHERE id=$1 AND version=$2
       RETURNING ${COLS}`,
      [input.id, input.expectedVersion, d.placement, d.eyebrow, d.title, d.subtitle, d.ctaLabel, d.targetPath,
        d.imageUrl, d.imageMobileUrl, d.imageAlt, d.imageRights, d.priority, d.sortOrder, d.startsAt, d.endsAt,
        input.actorId]
    );
    return rows[0] || null;
  }

  async setStatus(input: { id: string; actorId: string | null; expectedVersion: number; status: string }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `UPDATE banners SET status=$3, updated_by=$4, version=version+1, updated_at=NOW()
       WHERE id=$1 AND version=$2
       RETURNING ${COLS}`,
      [input.id, input.expectedVersion, input.status, input.actorId]
    );
    return rows[0] || null;
  }
}
