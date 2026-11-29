"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Row, VariantReadModel } from "../../shared/contracts";

export class GetProductVariantsQuery extends Query {
  readonly storeId: string;
  readonly productId: string;

  constructor(input?: { storeId?: string; productId?: string }) {
    super();
    this.storeId = input?.storeId as string;
    this.productId = input?.productId as string;
  }
}

/** Ürün düzenleme sayfasının varyant bölümü: grup, kardeşler, mağazanın grupları. */
export class GetProductVariantsHandler implements Handler<GetProductVariantsQuery, Row, UseCaseContext> {
  private readonly readModel: VariantReadModel;

  constructor({ variantReadModel }: { variantReadModel: VariantReadModel }) {
    this.readModel = variantReadModel;
  }

  async handle({ storeId, productId }: GetProductVariantsQuery, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(productId, "Ürün numarası");
    assertCan(context, "catalog:product:read", { storeId });
    const sonuc = await this.readModel.forProduct(storeId, productId);
    if (!sonuc) throw new NotFoundError("Ürün bulunamadı.");
    return sonuc;
  }
}
