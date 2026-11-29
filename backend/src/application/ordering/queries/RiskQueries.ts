"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { orderReference } from "../../../domain/ordering/orderReference";
import { assessRisk, type RiskLevel } from "../../../domain/ordering/RiskScore";
import { optionalEnum } from "../../../domain/shared/guards";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { RiskReadModel, Row } from "../../shared/contracts";

/*
 * Risk sorguları (yönetim). Sinyaller müşterinin hesap güvenliğiyle ilgili
 * bilgi içerir (başarısız giriş, parola sıfırlama): yalnızca sistem genelinde
 * sipariş yetkisi olan görür. Mağaza yalnızca seviyeyi ve inceleme kararını
 * görür (GetStoreOrder).
 */

const GUN = 30;
const TARANAN = 500;

/** Olgulardan dışarı verilecek görünüm: puan, seviye, gerekçeler, inceleme. */
export function riskGorunumu(f: Row): Row {
  const r = assessRisk(f as never);
  return {
    orderId: f.orderId,
    orderNumber: f.orderNumber,
    placedAt: f.placedAt,
    status: f.status,
    totalCents: f.totalCents,
    contactFullName: f.contactFullName,
    isGuest: f.isGuest,
    score: r.score,
    level: r.level,
    reasons: r.reasons,
    review: f.reviewDecision
      ? { decision: f.reviewDecision, note: f.reviewNote, reviewedAt: f.reviewedAt, reviewerName: f.reviewerName }
      : null
  };
}

export class ListRiskOrdersQuery extends Query {
  readonly filters: { level?: unknown; reviewed?: unknown };

  constructor(input?: { filters?: { level?: unknown; reviewed?: unknown } }) {
    super();
    this.filters = input?.filters ?? {};
  }
}

/**
 * Son 30 günün (en yeni 500) siparişleri puanlanır; varsayılan olarak orta ve
 * yüksek riskliler, puana göre sıralı. `?level=high|medium|low`,
 * `?reviewed=false` (yalnızca incelenmemiş).
 */
export class ListRiskOrdersHandler implements Handler<ListRiskOrdersQuery, Row, UseCaseContext> {
  private readonly readModel: RiskReadModel;

  constructor({ riskReadModel }: { riskReadModel: RiskReadModel }) {
    this.readModel = riskReadModel;
  }

  async handle({ filters }: ListRiskOrdersQuery, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "order:read");
    const level = optionalEnum(filters.level, ["low", "medium", "high"] as const, "Risk seviyesi") as RiskLevel | null;
    const yalnizIncelenmemis = filters.reviewed === "false";
    const hepsi = (await this.readModel.recentFacts(GUN, TARANAN)).map(riskGorunumu);
    const items = hepsi
      .filter((r) => (level ? r.level === level : r.level !== "low"))
      .filter((r) => !yalnizIncelenmemis || !r.review)
      .sort((a, b) => (b.score as number) - (a.score as number));
    return {
      items,
      scanned: hepsi.length,
      days: GUN,
      counts: {
        high: hepsi.filter((r) => r.level === "high").length,
        medium: hepsi.filter((r) => r.level === "medium").length,
        unreviewed: hepsi.filter((r) => r.level !== "low" && !r.review).length
      }
    };
  }
}

export class GetOrderRiskQuery extends Query {
  readonly orderRef: unknown;

  constructor(input?: { orderRef?: unknown }) {
    super();
    this.orderRef = input?.orderRef;
  }
}

export class GetOrderRiskHandler implements Handler<GetOrderRiskQuery, Row, UseCaseContext> {
  private readonly readModel: RiskReadModel;

  constructor({ riskReadModel }: { riskReadModel: RiskReadModel }) {
    this.readModel = riskReadModel;
  }

  async handle({ orderRef }: GetOrderRiskQuery, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "order:read");
    const f = await this.readModel.factsByReference(orderReference(orderRef));
    if (!f) throw new NotFoundError("Sipariş bulunamadı.");
    return riskGorunumu(f);
  }
}
