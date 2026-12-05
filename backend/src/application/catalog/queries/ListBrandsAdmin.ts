"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { CatalogReadModel, Row } from "../../shared/contracts";

/** Yönetim: gizli ve ürünsüz markalar dahil bütün markalar. */
export class ListBrandsAdminQuery extends Query {}

export class ListBrandsAdminHandler implements Handler<ListBrandsAdminQuery, Row[], UseCaseContext> {
  private readonly readModel: CatalogReadModel;

  constructor({ catalogReadModel }: { catalogReadModel: CatalogReadModel }) {
    this.readModel = catalogReadModel;
  }

  async handle(_query: ListBrandsAdminQuery, context: UseCaseContext = {}): Promise<Row[]> {
    assertCan(context, "content:manage");
    return this.readModel.listBrandsForAdmin();
  }
}
