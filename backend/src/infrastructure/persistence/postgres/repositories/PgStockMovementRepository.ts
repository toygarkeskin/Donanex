"use strict";

import type { Db } from "../pool";
import type { StockMovementContext, StockMovementRepository } from "../../../../application/shared/contracts";

/**
 * Stok hareketinin NEDENİNİ bildirir. Asıl kaydı veritabanı tetikleyicisi
 * yazar (018_stock_movements.sql); bu ayar yalnızca açık transaction için
 * geçerlidir ve bir sonraki bildirime kadar sürer.
 */
export class PgStockMovementRepository implements StockMovementRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async setContext(ctx: StockMovementContext): Promise<void> {
    await this.db.query("SELECT set_config('donanex.stok_hareketi', $1, true)", [
      JSON.stringify({
        reason: ctx.reason,
        referenceType: ctx.referenceType ?? null,
        reference: ctx.reference ? String(ctx.reference).slice(0, 80) : null,
        actorId: ctx.actorId ?? null
      })
    ]);
  }
}
