"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import type { UseCaseContext } from "../../shared/authorize";
import type { MediaReadModel, Row } from "../../shared/contracts";
import { assertMediaCan, normalizeScope } from "../scope";

export class ListMediaQuery extends Query {
  readonly storeId: string | null;
  readonly search: string | undefined;
  readonly tag: string | undefined;
  readonly archived: boolean;
  readonly publishable: boolean | undefined;
  readonly page: number;
  readonly pageSize: number;

  constructor(input?: {
    storeId?: string | null;
    search?: string;
    tag?: string;
    archived?: boolean;
    publishable?: boolean;
    page?: number;
    pageSize?: number;
  }) {
    super();
    this.storeId = (input?.storeId ?? null) as string | null;
    this.search = input?.search;
    this.tag = input?.tag;
    this.archived = input?.archived === true;
    this.publishable = input?.publishable;
    this.page = Number.isInteger(input?.page) && (input?.page as number) > 0 ? (input?.page as number) : 1;
    const size = Number(input?.pageSize);
    this.pageSize = Number.isInteger(size) && size > 0 ? Math.min(size, 100) : 24;
  }
}

export interface MediaPage {
  readonly items: Row[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly pages: number;
}

export class ListMediaHandler implements Handler<ListMediaQuery, MediaPage, UseCaseContext> {
  private readonly readModel: MediaReadModel;

  constructor({ mediaReadModel }: { mediaReadModel: MediaReadModel }) {
    this.readModel = mediaReadModel;
  }

  async handle(query: ListMediaQuery, context: UseCaseContext = {}): Promise<MediaPage> {
    const storeId = normalizeScope(query.storeId);
    assertMediaCan(context, "media:read", storeId);
    const { items, total } = await this.readModel.list({
      storeId,
      search: query.search?.trim() || undefined,
      tag: query.tag?.trim().toLocaleLowerCase("tr-TR") || undefined,
      archived: query.archived,
      publishable: query.publishable,
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize
    });
    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
      pages: Math.max(1, Math.ceil(total / query.pageSize))
    };
  }
}
