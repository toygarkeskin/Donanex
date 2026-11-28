"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { WarrantyStatus, warrantyReference } from "../../../domain/ordering/WarrantyClaim";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Row, WarrantyReadModel } from "../../shared/contracts";

type Sayfa = { status?: unknown; page?: unknown; pageSize?: unknown };

const sayfala = (filters: Sayfa, enFazla: number) => {
  const page = Math.max(1, Number(filters.page) || 1);
  const pageSize = Math.min(enFazla, Math.max(1, Number(filters.pageSize) || 20));
  return { limit: pageSize, offset: (page - 1) * pageSize, page, pageSize };
};

/* ----- mağaza: liste ----- */

export class ListStoreWarrantyClaimsQuery extends Query {
  readonly storeId: string;
  readonly filters: Sayfa;

  constructor(input?: { storeId?: string; filters?: Sayfa }) {
    super();
    this.storeId = input?.storeId as string;
    this.filters = input?.filters ?? {};
  }
}

/** Mağazanın garanti talepleri; açık olanlar önce. */
export class ListStoreWarrantyClaimsHandler implements Handler<ListStoreWarrantyClaimsQuery, Row, UseCaseContext> {
  private readonly readModel: WarrantyReadModel;

  constructor({ warrantyReadModel }: { warrantyReadModel: WarrantyReadModel }) {
    this.readModel = warrantyReadModel;
  }

  handle({ storeId, filters }: ListStoreWarrantyClaimsQuery, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "order:read", { storeId });
    const status = (Object.values(WarrantyStatus) as unknown[]).includes(filters.status) ? filters.status : null;
    return this.readModel.listForStore(storeId, { status, ...sayfala(filters, 100) });
  }
}

/* ----- mağaza: ayrıntı ----- */

export class GetStoreWarrantyClaimQuery extends Query {
  readonly storeId: string;
  readonly claimRef: unknown;

  constructor(input?: { storeId?: string; claimRef?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.claimRef = input?.claimRef;
  }
}

/** Mağaza yalnızca kendi talebini görür: mağaza kimliği sorgunun parçası. */
export class GetStoreWarrantyClaimHandler implements Handler<GetStoreWarrantyClaimQuery, Row, UseCaseContext> {
  private readonly readModel: WarrantyReadModel;

  constructor({ warrantyReadModel }: { warrantyReadModel: WarrantyReadModel }) {
    this.readModel = warrantyReadModel;
  }

  async handle({ storeId, claimRef }: GetStoreWarrantyClaimQuery, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    const ref = warrantyReference(claimRef);
    assertCan(context, "order:read", { storeId });
    const talep = await this.readModel.getForStore(ref, storeId);
    if (!talep) throw new NotFoundError("Garanti talebi bulunamadı.");
    return talep;
  }
}

/* ----- müşteri: liste ----- */

export class ListMyWarrantyClaimsQuery extends Query {
  readonly userId: string;
  readonly filters: Sayfa;

  constructor(input?: { userId?: string; filters?: Sayfa }) {
    super();
    this.userId = input?.userId as string;
    this.filters = input?.filters ?? {};
  }
}

export class ListMyWarrantyClaimsHandler implements Handler<ListMyWarrantyClaimsQuery, Row> {
  private readonly readModel: WarrantyReadModel;

  constructor({ warrantyReadModel }: { warrantyReadModel: WarrantyReadModel }) {
    this.readModel = warrantyReadModel;
  }

  handle({ userId, filters }: ListMyWarrantyClaimsQuery): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    return this.readModel.listForUser(userId, sayfala(filters, 50));
  }
}
