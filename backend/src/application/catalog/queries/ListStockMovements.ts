"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { requireUuid } from "../../../domain/shared/guards";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Row, StockMovementReadModel } from "../../shared/contracts";

export class ListStockMovementsQuery extends Query {
  readonly storeId: string;
  readonly productId: string;
  readonly filters: { page?: unknown; pageSize?: unknown };

  constructor(input?: { storeId?: string; productId?: string; filters?: { page?: unknown; pageSize?: unknown } }) {
    super();
    this.storeId = input?.storeId as string;
    this.productId = input?.productId as string;
    this.filters = input?.filters ?? {};
  }
}

/**
 * Ürünün stok hareketleri (en yenisi önce) ve mutabakat: defter toplamı
 * mevcut stoğa eşit olmalı (\`ledgerTotal\` = \`currentStock\`).
 */
export class ListStockMovementsHandler implements Handler<ListStockMovementsQuery, Row, UseCaseContext> {
  private readonly readModel: StockMovementReadModel;

  constructor({ stockMovementReadModel }: { stockMovementReadModel: StockMovementReadModel }) {
    this.readModel = stockMovementReadModel;
  }

  handle({ storeId, productId, filters }: ListStockMovementsQuery, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(productId, "Ürün numarası");
    assertCan(context, "catalog:product:read", { storeId });
    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(filters.pageSize) || 20));
    return this.readModel.listForProduct(storeId, productId, { limit: pageSize, offset: (page - 1) * pageSize, page, pageSize });
  }
}
