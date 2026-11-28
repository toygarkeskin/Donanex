"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { ValidationError } from "../../../domain/shared/errors";
import { isUuid } from "../../../domain/shared/guards";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Clock, Row, SecurityReadModel } from "../../shared/contracts";

/* ----- yönetici güvenlik panosu ----- */

export class GetAdminSecurityOverviewQuery extends Query {}

/** Sistem geneli güvenlik özeti. Yalnızca denetim kaydını görme izni olan. */
export class GetAdminSecurityOverviewHandler implements Handler<GetAdminSecurityOverviewQuery, Row, UseCaseContext> {
  private readonly readModel: SecurityReadModel;
  private readonly clock: Clock;

  constructor({ securityReadModel, clock }: { securityReadModel: SecurityReadModel; clock: Clock }) {
    this.readModel = securityReadModel;
    this.clock = clock;
  }

  handle(_query: GetAdminSecurityOverviewQuery, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "system:audit");
    return this.readModel.overview(this.clock.now());
  }
}

/* ----- güvenlik olayları (denetim kaydı) ----- */

export interface SecurityEventFilters {
  q?: unknown;
  action?: unknown;
  ip?: unknown;
  userId?: unknown;
  failures?: unknown;
  page?: unknown;
  pageSize?: unknown;
}

export class ListSecurityEventsQuery extends Query {
  readonly filters: SecurityEventFilters;

  constructor(input?: { filters?: SecurityEventFilters }) {
    super();
    this.filters = input?.filters ?? {};
  }
}

const EYLEM = /^(user|role)\.[a-z_]{2,60}$/;
// IPv4 ya da IPv6 karakterleri; serbest metin sorguya ulaşmasın.
const IP = /^[0-9a-fA-F:.]{2,45}$/;

/** Aranabilir güvenlik olayları; tanınmayan süzgeç 400. */
export class ListSecurityEventsHandler implements Handler<ListSecurityEventsQuery, Row, UseCaseContext> {
  private readonly readModel: SecurityReadModel;

  constructor({ securityReadModel }: { securityReadModel: SecurityReadModel }) {
    this.readModel = securityReadModel;
  }

  handle({ filters }: ListSecurityEventsQuery, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "system:audit");
    const dolu = (v: unknown) => typeof v === "string" && v.trim() !== "";
    if (dolu(filters.action) && !EYLEM.test(String(filters.action))) throw new ValidationError("Olay türü geçersiz.");
    if (dolu(filters.ip) && !IP.test(String(filters.ip))) throw new ValidationError("IP adresi geçersiz.");
    if (dolu(filters.userId) && !isUuid(filters.userId)) throw new ValidationError("Kullanıcı numarası geçersiz.");

    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(filters.pageSize) || 30));
    return this.readModel.listEvents({
      search: dolu(filters.q) ? String(filters.q).trim().slice(0, 100) : "",
      action: dolu(filters.action) ? String(filters.action) : null,
      ip: dolu(filters.ip) ? String(filters.ip) : null,
      userId: dolu(filters.userId) ? String(filters.userId) : null,
      failuresOnly: filters.failures === "1" || filters.failures === true,
      limit: pageSize,
      offset: (page - 1) * pageSize,
      page,
      pageSize
    });
  }
}
