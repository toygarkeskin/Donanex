"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { CatalogReadModel, Row } from "../../shared/contracts";

/** Yönetim: gizli ve ürünsüz kategoriler dahil bütün kategoriler. */
export class ListCategoriesAdminQuery extends Query {}

export class ListCategoriesAdminHandler implements Handler<ListCategoriesAdminQuery, Row[], UseCaseContext> {
  private readonly readModel: CatalogReadModel;

  constructor({ catalogReadModel }: { catalogReadModel: CatalogReadModel }) {
    this.readModel = catalogReadModel;
  }

  async handle(_query: ListCategoriesAdminQuery, context: UseCaseContext = {}): Promise<Row[]> {
    assertCan(context, "catalog:category:manage");
    return this.readModel.listCategoriesForAdmin();
  }
}
