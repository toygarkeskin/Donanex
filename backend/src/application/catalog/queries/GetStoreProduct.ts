"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { CatalogReadModel, Row } from "../../shared/contracts";

export class GetStoreProductQuery extends Query {
  readonly storeId: string;
  readonly productId: string;

  constructor(input?: { storeId?: string; productId?: string }) {
    super();
    this.storeId = input?.storeId as string;
    this.productId = input?.productId as string;
  }
}

/**
 * Mağaza panelinde tek ürün (taslak ve arşivli dahil): düzenleme formu için.
 * Ürün bu mağazaya ait değilse "bulunamadı" döner; başka mağazanın ürünü sızmaz.
 */
export class GetStoreProductHandler implements Handler<GetStoreProductQuery, Row, UseCaseContext> {
  private readonly readModel: CatalogReadModel;

  constructor({ catalogReadModel }: { catalogReadModel: CatalogReadModel }) {
    this.readModel = catalogReadModel;
  }

  async handle({ storeId, productId }: GetStoreProductQuery, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(productId, "Ürün numarası");
    assertCan(context, "catalog:product:read", { storeId });

    const product = await this.readModel.getProductForStore(storeId, productId);
    if (!product) throw new NotFoundError("Ürün bulunamadı.");
    return product;
  }
}
