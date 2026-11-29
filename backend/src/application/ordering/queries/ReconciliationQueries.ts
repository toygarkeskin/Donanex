"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { requireUuid } from "../../../domain/shared/guards";
import { reportRange } from "../../../domain/ordering/Reconciliation";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Clock, ReconciliationReadModel, Row } from "../../shared/contracts";

/*
 * Mutabakat raporları. Mali bilgi: para iadesi yetkisi (`order:refund`)
 * olan görür — mağazada sahip, platformda yönetici.
 */

type Aralik = { from?: unknown; to?: unknown };

export class GetStoreReconciliationQuery extends Query {
  readonly storeId: string;
  readonly filters: Aralik;

  constructor(input?: { storeId?: string; filters?: Aralik }) {
    super();
    this.storeId = input?.storeId as string;
    this.filters = input?.filters ?? {};
  }
}

export class GetStoreReconciliationHandler implements Handler<GetStoreReconciliationQuery, Row, UseCaseContext> {
  private readonly readModel: ReconciliationReadModel;
  private readonly clock: Clock;

  constructor({ reconciliationReadModel, clock }: { reconciliationReadModel: ReconciliationReadModel; clock: Clock }) {
    this.readModel = reconciliationReadModel;
    this.clock = clock;
  }

  handle({ storeId, filters }: GetStoreReconciliationQuery, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "order:refund", { storeId });
    const { from, to } = reportRange(filters, this.clock.now());
    return this.readModel.storeReport(storeId, from, to);
  }
}

export class GetPlatformReconciliationQuery extends Query {
  readonly filters: Aralik;

  constructor(input?: { filters?: Aralik }) {
    super();
    this.filters = input?.filters ?? {};
  }
}

export class GetPlatformReconciliationHandler implements Handler<GetPlatformReconciliationQuery, Row, UseCaseContext> {
  private readonly readModel: ReconciliationReadModel;
  private readonly clock: Clock;

  constructor({ reconciliationReadModel, clock }: { reconciliationReadModel: ReconciliationReadModel; clock: Clock }) {
    this.readModel = reconciliationReadModel;
    this.clock = clock;
  }

  handle({ filters }: GetPlatformReconciliationQuery, context: UseCaseContext = {}): Promise<Row> {
    // Mağaza kapsamı verilmeden: yalnızca sistem genelinde yetkisi olan geçer.
    assertCan(context, "order:refund");
    const { from, to } = reportRange(filters, this.clock.now());
    return this.readModel.platformReport(from, to);
  }
}
